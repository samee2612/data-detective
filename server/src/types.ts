/** Events the server pushes to the browser over the WebSocket. */
export type ServerEvent =
  | { type: "ready"; workspaceId: string; files: string[]; maxUploadMb: number }
  | { type: "status"; state: "running" | "idle" }
  | { type: "user"; text: string }
  | { type: "text"; agent: string; text: string }
  | { type: "tool_use"; id: string; agent: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; output: string; isError: boolean }
  | { type: "subagent_start"; id: string; agent: string; task: string }
  | { type: "question"; id: string; questions: Question[]; askedAt: number; timeoutMs: number }
  | { type: "answered"; id: string; answers: Record<string, string>; auto: boolean }
  | { type: "finding"; title: string; detail: string; evidence: string; severity: "high" | "medium" | "low" }
  | { type: "chart"; path: string; caption: string }
  | { type: "trace"; agent: string; tool: string; ms: number }
  | { type: "blocked"; agent: string; tool: string; reason: string }
  | { type: "done"; costUsd: number; turns: number; ms: number }
  | { type: "error"; message: string };

export type Question = {
  question: string;
  header: string;
  multiSelect?: boolean;
  options: { label: string; description: string }[];
};

/** Messages the browser sends. */
export type ClientMessage =
  | { type: "hello"; workspaceId?: string }
  | { type: "ask"; text: string }
  | { type: "answer"; id: string; answers: Record<string, string> }
  | { type: "stop" };

export type Emit = (e: ServerEvent) => void;
