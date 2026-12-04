import path from "node:path";
import type { HookCallbackMatcher, HookEvent, HookJSONOutput } from "@anthropic-ai/claude-agent-sdk";
import type { Emit } from "./types.js";

/**
 * Python patterns the sandbox guard refuses. This is a demo-level guard, not a real
 * security boundary: it shows how a PreToolUse hook can inspect and veto a tool call.
 */
const BLOCKED_PY: [RegExp, string][] = [
  [/\bpip\b|\bsubprocess\b|os\.system|os\.popen|\bshutil\.rmtree\b/, "shell access and package installs are not allowed"],
  [/\b(requests|urllib|http\.client|socket|httpx|aiohttp)\b/, "network access is not allowed"],
  [/(['"])(\/|~)(?!\1)/, "absolute or home paths are not allowed; use paths relative to the sandbox"],
  [/\.\.\//, "paths may not leave the sandbox"],
];

const deny = (reason: string): HookJSONOutput => ({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
});

export function buildHooks(workspace: string, emit: Emit): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  const agentName = (input: { agent_type?: string }) => input.agent_type ?? "detective";

  return {
    PreToolUse: [
      {
        // Keep file tools inside the sandbox folder.
        matcher: "Read|Glob",
        hooks: [
          async (input) => {
            if (input.hook_event_name !== "PreToolUse") return {};
            const toolInput = input.tool_input as { file_path?: string; path?: string; pattern?: string };
            const p = toolInput.file_path ?? toolInput.path ?? toolInput.pattern;
            if (!p) return {};
            const abs = path.resolve(workspace, p);
            if (abs === workspace || abs.startsWith(workspace + path.sep)) return {};
            const reason = `Blocked by sandbox hook: ${input.tool_name} on "${p}" is outside this session's workspace.`;
            emit({ type: "blocked", agent: agentName(input), tool: input.tool_name, reason });
            return deny(reason);
          },
        ],
      },
      {
        // Inspect Python before it runs.
        matcher: "mcp__detective__run_python",
        hooks: [
          async (input) => {
            if (input.hook_event_name !== "PreToolUse") return {};
            const code = String((input.tool_input as { code?: string }).code ?? "");
            for (const [re, why] of BLOCKED_PY) {
              if (re.test(code)) {
                const reason = `Blocked by sandbox hook: ${why}.`;
                emit({ type: "blocked", agent: agentName(input), tool: "run_python", reason });
                return deny(reason);
              }
            }
            return {};
          },
        ],
      },
    ],
    PostToolUse: [
      {
        // Trace every tool call with its timing and the agent that made it.
        hooks: [
          async (input) => {
            if (input.hook_event_name !== "PostToolUse") return {};
            emit({
              type: "trace",
              agent: agentName(input),
              tool: input.tool_name.replace("mcp__detective__", ""),
              ms: Math.round(input.duration_ms ?? 0),
            });
            return {};
          },
        ],
      },
    ],
  };
}
