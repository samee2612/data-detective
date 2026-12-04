import { useState } from "react";
import { agentStyle, type Chart, type Finding, type Trace } from "../types";

const SEVERITY = {
  high: "border-l-red-500",
  medium: "border-l-amber-500",
  low: "border-l-stone-300",
} as const;
const ORDER = { high: 0, medium: 1, low: 2 } as const;

async function toDataUrl(src: string) {
  const blob = await (await fetch(src)).blob();
  return new Promise<string>((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.readAsDataURL(blob);
  });
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Self-contained HTML report with charts embedded, so it opens offline. */
async function exportReport(findings: Finding[], charts: Chart[], chartUrl: (p: string) => string) {
  const imgs = await Promise.all(charts.map((c) => toDataUrl(chartUrl(c.path))));
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Data Detective report</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;color:#1c1917}
h1{font-size:26px}.f{border-left:4px solid #a8a29e;background:#fafaf9;padding:12px 16px;margin:12px 0;border-radius:6px}
.high{border-color:#ef4444}.medium{border-color:#f59e0b}.ev{font-family:ui-monospace,monospace;font-size:13px;color:#57534e}
figure{margin:24px 0}img{max-width:100%;border:1px solid #e7e5e4;border-radius:8px}figcaption{color:#57534e;font-size:14px}</style>
</head><body><h1>🕵️ Data Detective report</h1><p style="color:#78716c">Generated ${new Date().toLocaleString()}</p>
<h2>Findings</h2>${findings
    .map((f) => `<div class="f ${f.severity}"><b>${esc(f.title)}</b><p>${esc(f.detail)}</p><div class="ev">${esc(f.evidence)}</div></div>`)
    .join("")}
<h2>Charts</h2>${charts.map((c, i) => `<figure><img src="${imgs[i]}"><figcaption>${esc(c.caption)}</figcaption></figure>`).join("")}
</body></html>`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  a.download = "report.html";
  a.click();
}

export function Dashboard({
  findings,
  charts,
  trace,
  workspaceId,
}: {
  findings: Finding[];
  charts: Chart[];
  trace: Trace[];
  workspaceId?: string;
}) {
  const [tab, setTab] = useState<"insights" | "trace">("insights");
  const [zoom, setZoom] = useState<string>();
  const chartUrl = (p: string) => `/files/${workspaceId}/${p}`;
  const sorted = [...findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);

  const byAgent = trace.reduce<Record<string, { n: number; ms: number }>>((acc, t) => {
    acc[t.agent] ??= { n: 0, ms: 0 };
    acc[t.agent].n += 1;
    acc[t.agent].ms += t.ms;
    return acc;
  }, {});

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-stone-200 px-4 py-2">
        {(["insights", "trace"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1 text-sm font-medium capitalize ${tab === t ? "bg-stone-800 text-white" : "text-stone-600 hover:bg-stone-200"}`}
          >
            {t}
            {t === "insights" && findings.length + charts.length > 0 && <span className="ml-1 opacity-60">{findings.length + charts.length}</span>}
            {t === "trace" && trace.length > 0 && <span className="ml-1 opacity-60">{trace.length}</span>}
          </button>
        ))}
        <button
          disabled={!findings.length && !charts.length}
          onClick={() => exportReport(sorted, charts, chartUrl)}
          className="ml-auto rounded-md px-3 py-1 text-sm font-medium text-stone-700 ring-1 ring-stone-300 hover:bg-white disabled:opacity-30"
        >
          Export report
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {tab === "insights" ? (
          !findings.length && !charts.length ? (
            <div className="mt-20 text-center text-sm text-stone-400">Findings and charts will appear here as the team publishes them.</div>
          ) : (
            <div className="space-y-4">
              {sorted.map((f, i) => (
                <div key={i} className={`rounded-lg border-l-4 bg-white p-4 shadow-sm ${SEVERITY[f.severity]}`}>
                  <div className="flex items-start gap-2">
                    <h3 className="flex-1 font-semibold leading-snug">{f.title}</h3>
                    <span className="text-[10px] font-bold uppercase text-stone-400">{f.severity}</span>
                  </div>
                  <p className="mt-1 text-sm text-stone-600">{f.detail}</p>
                  <p className="mt-2 rounded bg-stone-50 px-2 py-1 font-mono text-xs text-stone-700">{f.evidence}</p>
                </div>
              ))}
              {charts.map((c) => (
                <figure key={c.path} className="overflow-hidden rounded-lg bg-white shadow-sm">
                  <img src={chartUrl(c.path)} alt={c.caption} className="w-full cursor-zoom-in" onClick={() => setZoom(c.path)} />
                  <figcaption className="px-4 py-2 text-sm text-stone-600">{c.caption}</figcaption>
                </figure>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(byAgent).map(([a, v]) => (
                <div key={a} className="rounded-lg bg-white p-3 ring-1 ring-stone-200">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span className={`h-2 w-2 rounded-full ${agentStyle(a).dot}`} />
                    {agentStyle(a).label}
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">{v.n} <span className="text-xs font-normal text-stone-500">tool calls</span></div>
                  <div className="text-xs text-stone-500 tabular-nums">{(v.ms / 1000).toFixed(1)}s in tools</div>
                </div>
              ))}
            </div>
            <p className="text-xs text-stone-500">Logged by a <code>PostToolUse</code> hook on every tool call.</p>
            <table className="w-full text-xs">
              <tbody>
                {trace.map((t, i) => (
                  <tr key={i} className="border-b border-stone-200">
                    <td className="py-1 pr-2 text-stone-400 tabular-nums">{i + 1}</td>
                    <td className="py-1 pr-2">{agentStyle(t.agent).label}</td>
                    <td className="py-1 pr-2 font-mono">{t.tool}</td>
                    <td className="py-1 text-right tabular-nums text-stone-500">{t.ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {zoom && (
        <div className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/70 p-8" onClick={() => setZoom(undefined)}>
          <img src={chartUrl(zoom)} className="max-h-full max-w-full rounded-lg bg-white" />
        </div>
      )}
    </div>
  );
}
