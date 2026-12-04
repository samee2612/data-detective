import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { agentStyle, type FeedItem } from "../types";
import { QuestionCard } from "./QuestionCard";

function AgentChip({ agent }: { agent: string }) {
  const s = agentStyle(agent);
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.chip}`}>{s.label}</span>;
}

/** A label for a script with no stated purpose: its first comment, else its first line that isn't an import. */
function describeCode(code: string) {
  const lines = code.split("\n").map((l) => l.trim()).filter(Boolean);
  const comment = lines.find((l) => l.startsWith("#"));
  return comment?.replace(/^#+\s*/, "") ?? lines.find((l) => !/^(import|from)\s/.test(l)) ?? "Run Python";
}

function ToolRow({ item }: { item: Extract<FeedItem, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const pending = item.output === undefined;
  const summary =
    item.name === "run_python"
      ? String(item.input.purpose ?? describeCode(String(item.input.code ?? "")))
      : item.name === "publish_finding"
        ? `Finding: ${item.input.title}`
        : item.name === "publish_chart"
          ? `Chart: ${item.input.path}`
          : item.name === "Skill"
            ? `Load skill: ${item.input.skill}`
            : `${item.name} ${String(item.input.file_path ?? item.input.pattern ?? "")}`;
  return (
    <div className="ml-6 border-l-2 border-stone-200 pl-3">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 py-1 text-left text-xs text-stone-600 hover:text-stone-900">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${agentStyle(item.agent).dot}`} />
        <span className="font-mono text-[11px] text-stone-400">{item.name}</span>
        <span className="truncate">{summary}</span>
        <span className="ml-auto shrink-0">
          {pending ? <span className="animate-pulse text-stone-400">running…</span> : item.isError ? <span className="text-red-600">error</span> : <span className="text-emerald-600">✓</span>}
        </span>
      </button>
      {open && (
        <div className="mb-2 space-y-2">
          {item.name === "run_python" ? (
            <pre className="max-h-72 overflow-auto rounded-lg bg-stone-900 p-3 font-mono text-[11px] leading-relaxed text-stone-100">{String(item.input.code)}</pre>
          ) : (
            <pre className="max-h-40 overflow-auto rounded-lg bg-stone-100 p-2 font-mono text-[11px]">{JSON.stringify(item.input, null, 2)}</pre>
          )}
          {item.output && (
            <pre className={`max-h-72 overflow-auto rounded-lg p-3 font-mono text-[11px] ${item.isError ? "bg-red-50 text-red-800" : "bg-white text-stone-700 ring-1 ring-stone-200"}`}>
              {item.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function SubagentRow({ item }: { item: Extract<FeedItem, { kind: "subagent" }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg bg-white ring-1 ring-stone-200">
      <button onClick={() => item.report && setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
        <span className="text-stone-400">{open ? "↓" : "→"}</span>
        <AgentChip agent={item.agent} />
        <span className="truncate text-stone-700">{item.task}</span>
        <span className="ml-auto shrink-0 text-xs">
          {item.done ? (
            <span className={item.isError ? "text-red-600" : "text-emerald-600"}>{item.isError ? "failed" : "report ▾"}</span>
          ) : (
            <span className="animate-pulse text-stone-400">working…</span>
          )}
        </span>
      </button>
      {open && item.report && (
        <div className="prose-feed max-h-96 overflow-auto border-t border-stone-100 px-4 py-2 text-xs text-stone-700">
          <Markdown>{item.report}</Markdown>
        </div>
      )}
    </div>
  );
}

export function AgentFeed({
  feed,
  running,
  onAnswer,
}: {
  feed: FeedItem[];
  running: boolean;
  onAnswer: (id: string, answers: Record<string, string>) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [feed]);

  if (!feed.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-10 text-center text-stone-500">
        <div className="mb-3 text-5xl">🕵️</div>
        <p className="max-w-sm text-sm">
          Load a dataset on the left and ask a question. A lead detective will plan the case and hand work to a cleaner, an analyst and a chart maker.
          You'll see every step here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-5">
      {feed.map((item, i) => {
        switch (item.kind) {
          case "user":
            return (
              <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-stone-800 px-4 py-2.5 text-sm text-white">
                {item.text}
              </div>
            );
          case "text":
            return (
              <div key={i} className="flex gap-2">
                <div className="pt-0.5"><AgentChip agent={item.agent} /></div>
                <div className={`prose-feed min-w-0 flex-1 text-sm ${item.agent === "detective" ? "" : "text-stone-600"}`}>
                  <Markdown>{item.text}</Markdown>
                </div>
              </div>
            );
          case "subagent":
            return <SubagentRow key={i} item={item} />;
          case "tool":
            return <ToolRow key={i} item={item} />;
          case "question":
            return <QuestionCard key={i} item={item} onSubmit={(a) => onAnswer(item.id, a)} />;
          case "blocked":
            return (
              <div key={i} className="ml-6 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <span>🛡️</span>
                <span><b>Hook:</b> {item.reason}</span>
              </div>
            );
          case "done":
            return (
              <div key={i} className="text-center text-[11px] text-stone-400">
                Case closed · {item.turns} turns · {(item.ms / 1000).toFixed(0)}s · case total ${item.costUsd.toFixed(2)}
              </div>
            );
          case "error":
            return (
              <div key={i} className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
                {item.message}
              </div>
            );
        }
      })}
      {running && <div className="ml-1 text-xs text-stone-400 animate-pulse">Detective is working…</div>}
      <div ref={end} />
    </div>
  );
}
