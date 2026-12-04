export type Question = {
  question: string;
  header: string;
  multiSelect?: boolean;
  options: { label: string; description: string }[];
};

export type Finding = { title: string; detail: string; evidence: string; severity: "high" | "medium" | "low" };
export type Chart = { path: string; caption: string };
export type Trace = { agent: string; tool: string; ms: number };

export type FeedItem =
  | { kind: "user"; text: string }
  | { kind: "text"; agent: string; text: string }
  | { kind: "tool"; id: string; agent: string; name: string; input: Record<string, unknown>; output?: string; isError?: boolean }
  | { kind: "subagent"; id: string; agent: string; task: string; done?: boolean; isError?: boolean; report?: string }
  | { kind: "question"; id: string; questions: Question[]; timeoutMs: number; askedAt: number; answers?: Record<string, string>; auto?: boolean }
  | { kind: "blocked"; agent: string; tool: string; reason: string }
  | { kind: "done"; costUsd: number; turns: number; ms: number }
  | { kind: "error"; message: string };

export const AGENT_STYLE: Record<string, { label: string; dot: string; chip: string }> = {
  detective: { label: "Detective", dot: "bg-stone-800", chip: "bg-stone-800 text-white" },
  "data-cleaner": { label: "Cleaner", dot: "bg-amber-500", chip: "bg-amber-100 text-amber-900 ring-1 ring-amber-300" },
  analyst: { label: "Analyst", dot: "bg-sky-500", chip: "bg-sky-100 text-sky-900 ring-1 ring-sky-300" },
  "chart-maker": { label: "Chart maker", dot: "bg-fuchsia-500", chip: "bg-fuchsia-100 text-fuchsia-900 ring-1 ring-fuchsia-300" },
};

export const agentStyle = (a: string) =>
  AGENT_STYLE[a] ?? { label: a, dot: "bg-stone-400", chip: "bg-stone-200 text-stone-800" };
