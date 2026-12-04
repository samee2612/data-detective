import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { Emit } from "./types.js";

const PYTHON = process.env.PYTHON_BIN || "python3";
const PY_TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 12_000;
/** A script that prints more than this is stopped: nobody will read it and it only burns the timeout. */
const KILL_OUTPUT_BYTES = 1_000_000;

/** Keeps only the first MAX_OUTPUT chars of a stream but counts all of it, so a huge print can't flood memory. */
function collector() {
  let kept = "";
  let total = 0;
  return {
    add(chunk: Buffer) {
      total += chunk.length;
      if (kept.length < MAX_OUTPUT) kept += chunk.toString().slice(0, MAX_OUTPUT - kept.length);
    },
    text() {
      return total > kept.length
        ? `${kept}\n…[output cut: showing ${kept.length.toLocaleString()} of ${total.toLocaleString()} chars. Print summaries, not whole tables.]`
        : kept;
    },
  };
}

async function listFiles(dir: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  async function walk(d: string) {
    for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith(".")) await walk(p);
      } else {
        out.set(p, (await fs.stat(p)).mtimeMs);
      }
    }
  }
  await walk(dir);
  return out;
}

function runPython(file: string, cwd: string): Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(PYTHON, [file], {
      cwd,
      env: { PATH: process.env.PATH ?? "", HOME: cwd, MPLBACKEND: "Agg", PYTHONDONTWRITEBYTECODE: "1" },
    });
    const stdout = collector();
    const stderr = collector();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, PY_TIMEOUT_MS);
    let floodKilled = false;
    let bytes = 0;
    const onData = (c: ReturnType<typeof collector>) => (d: Buffer) => {
      c.add(d);
      bytes += d.length;
      if (bytes > KILL_OUTPUT_BYTES && !floodKilled) {
        floodKilled = true;
        child.kill("SIGKILL");
      }
    };
    child.stdout.on("data", onData(stdout));
    child.stderr.on("data", onData(stderr));
    child.on("close", (code) => {
      clearTimeout(timer);
      const note = floodKilled ? "\n[script stopped: it printed more than 1 MB. Print summaries instead.]" : "";
      resolve({ stdout: stdout.text() + note, stderr: stderr.text(), code, timedOut });
    });
  });
}

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });

/** In-process MCP server. One per session, so every tool is bound to that session's sandbox folder. */
export function createDetectiveTools(workspace: string, emit: Emit) {
  let scriptCounter = 0;

  const runPythonTool = tool(
    "run_python",
    "Run a Python 3 script inside the session sandbox. pandas, numpy, matplotlib (Agg backend) and openpyxl are installed. " +
      "The working directory is the sandbox root: data files are in data/, save charts to charts/, save cleaned data to data/. " +
      "Print what you want to see (summaries, not whole tables); stdout and stderr are returned, cut at 12,000 characters. No network access, no package installs. Timeout 60s.",
    {
      code: z.string().describe("Complete Python source to execute"),
      purpose: z.string().optional().describe("One short line saying what this script does, shown to the user"),
    },
    async ({ code }) => {
      scriptCounter += 1;
      const name = `step_${String(scriptCounter).padStart(2, "0")}.py`;
      const file = path.join(workspace, "scripts", name);
      await fs.writeFile(file, code);
      const before = await listFiles(workspace);
      const r = await runPython(file, workspace);
      const after = await listFiles(workspace);
      const changed = [...after.entries()]
        .filter(([p, m]) => !p.includes(`${path.sep}scripts${path.sep}`) && before.get(p) !== m)
        .map(([p]) => path.relative(workspace, p));
      const parts = [
        `script: scripts/${name}`,
        `exit code: ${r.timedOut ? "TIMEOUT" : r.code}`,
        r.stdout && `--- stdout ---\n${r.stdout}`,
        r.stderr && `--- stderr ---\n${r.stderr}`,
        changed.length ? `--- files written ---\n${changed.join("\n")}` : "",
      ].filter(Boolean);
      return text(parts.join("\n"), r.code !== 0);
    },
  );

  const profileTool = tool(
    "profile_dataset",
    "Quick profile of a CSV or Excel file in the sandbox: shape, column types, null counts, sample rows and numeric summary. Use this first on any new file.",
    { path: z.string().describe("Path relative to the sandbox root, e.g. data/sales.csv") },
    async ({ path: rel }) => {
      const abs = path.resolve(workspace, rel);
      if (!abs.startsWith(workspace + path.sep)) return text("Path must be inside the sandbox.", true);
      const code = `
import pandas as pd
p = ${JSON.stringify(rel)}
df = pd.read_excel(p) if p.lower().endswith(('.xlsx', '.xls')) else pd.read_csv(p)
pd.set_option('display.width', 200); pd.set_option('display.max_columns', 50)
print(f"shape: {df.shape[0]} rows x {df.shape[1]} columns\\n")
info = pd.DataFrame({'dtype': df.dtypes.astype(str), 'nulls': df.isna().sum(), 'unique': df.nunique()})
print(info.to_string(), "\\n")
print("duplicate rows:", int(df.duplicated().sum()), "\\n")
print("sample:\\n", df.head(5).to_string(), "\\n")
num = df.select_dtypes('number')
if not num.empty: print("numeric summary:\\n", num.describe().T.round(2).to_string())
`;
      const file = path.join(workspace, "scripts", `_profile.py`);
      await fs.writeFile(file, code);
      const r = await runPython(file, workspace);
      return text(r.stdout + (r.stderr ? `\n${r.stderr}` : ""), r.code !== 0);
    },
  );

  const findingTool = tool(
    "publish_finding",
    "Publish one insight card to the user's dashboard. Call once per distinct, evidence-backed finding.",
    {
      title: z.string().describe("Headline, under 70 characters, states the finding (not the method)"),
      detail: z.string().describe("2-3 sentences explaining the finding in plain language"),
      evidence: z.string().describe("The key numbers that back it up, e.g. 'West Q3 revenue $412k vs $571k in Q2 (-28%)'"),
      severity: z.enum(["high", "medium", "low"]).describe("How much this matters to the user's question"),
    },
    async (f) => {
      emit({ type: "finding", ...f });
      return text(`Published finding: ${f.title}`);
    },
  );

  const chartTool = tool(
    "publish_chart",
    "Show a chart image (already saved by run_python under charts/) on the user's dashboard.",
    {
      path: z.string().describe("Path relative to the sandbox root, e.g. charts/revenue_by_region.png"),
      caption: z.string().describe("One sentence telling the reader what to notice"),
    },
    async ({ path: rel, caption }) => {
      const abs = path.resolve(workspace, rel);
      if (!abs.startsWith(workspace + path.sep)) return text("Path must be inside the sandbox.", true);
      try {
        await fs.access(abs);
      } catch {
        return text(`No file at ${rel}. Save it with run_python first.`, true);
      }
      emit({ type: "chart", path: rel, caption });
      return text(`Published chart: ${rel}`);
    },
  );

  return createSdkMcpServer({
    name: "detective",
    version: "1.0.0",
    tools: [runPythonTool, profileTool, findingTool, chartTool],
  });
}

export const DETECTIVE_TOOL_NAMES = [
  "mcp__detective__run_python",
  "mcp__detective__profile_dataset",
  "mcp__detective__publish_finding",
  "mcp__detective__publish_chart",
];
