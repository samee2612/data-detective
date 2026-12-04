import { useEffect, useState } from "react";
import type { FeedItem, Question } from "../types";

/** Renders an AskUserQuestion call from the agent as clickable options, with the auto-answer countdown. */
export function QuestionCard({
  item,
  onSubmit,
}: {
  item: Extract<FeedItem, { kind: "question" }>;
  onSubmit: (answers: Record<string, string>) => void;
}) {
  const { questions, answers } = item;
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [now, setNow] = useState(Date.now());
  const done = Boolean(answers);
  const secondsLeft = Math.max(0, Math.ceil((item.askedAt + item.timeoutMs - now) / 1000));

  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [done]);

  const toggle = (q: Question, label: string) =>
    setPicked((p) => {
      const cur = p[q.question] ?? [];
      if (!q.multiSelect) return { ...p, [q.question]: [label] };
      return { ...p, [q.question]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] };
    });

  const valueFor = (q: Question) => {
    const parts = [...(picked[q.question] ?? [])];
    const o = other[q.question]?.trim();
    if (o) parts.push(o);
    return parts.join(", ");
  };
  const ready = questions.every((q) => valueFor(q));

  return (
    <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-800">
        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-500" />
        {item.auto ? "No reply, so the recommended option was used" : done ? "You answered" : "The detective needs your call"}
        {!done && (
          <span className="ml-auto font-normal normal-case tracking-normal text-amber-700">
            Picks the recommended option in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
          </span>
        )}
      </div>
      <div className="space-y-4">
        {questions.map((q) => (
          <div key={q.question}>
            <div className="mb-2 flex items-baseline gap-2">
              <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-900">{q.header}</span>
              <span className="text-sm font-medium">{q.question}</span>
            </div>
            {done ? (
              <div className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-stone-800 ring-1 ring-amber-200">
                {answers![q.question]}
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {q.options.map((o) => {
                  const on = picked[q.question]?.includes(o.label);
                  return (
                    <button
                      key={o.label}
                      onClick={() => toggle(q, o.label)}
                      className={`rounded-lg border px-3 py-2 text-left transition ${
                        on ? "border-amber-500 bg-white ring-2 ring-amber-400" : "border-amber-200 bg-white/70 hover:border-amber-400"
                      }`}
                    >
                      <div className="text-sm font-semibold">{o.label}</div>
                      <div className="text-xs text-stone-600">{o.description}</div>
                    </button>
                  );
                })}
                <input
                  value={other[q.question] ?? ""}
                  onChange={(e) => setOther((x) => ({ ...x, [q.question]: e.target.value }))}
                  placeholder="Other…"
                  className="rounded-lg border border-amber-200 bg-white/70 px-3 py-2 text-sm outline-none focus:border-amber-500 sm:col-span-2"
                />
              </div>
            )}
          </div>
        ))}
      </div>
      {!done && (
        <button
          disabled={!ready}
          onClick={() => onSubmit(Object.fromEntries(questions.map((q) => [q.question, valueFor(q)])))}
          className="mt-4 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
        >
          Send answer
        </button>
      )}
    </div>
  );
}
