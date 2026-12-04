import { useEffect, useState } from "react";
import { AgentFeed } from "./components/AgentFeed";
import { Dashboard } from "./components/Dashboard";
import { FileDrop } from "./components/FileDrop";
import { AGENT_STYLE } from "./types";
import { useDetective } from "./useDetective";

const SUGGESTIONS = [
  "Why did revenue drop in Q3?",
  "Which products and regions are growing fastest?",
  "Are discounts actually driving more units sold?",
];

export default function App() {
  const d = useDetective();
  const [q, setQ] = useState("");
  const [samples, setSamples] = useState<string[]>([]);

  useEffect(() => {
    if (d.connected) fetch("/api/samples").then((r) => r.json()).then(setSamples).catch(() => {});
  }, [d.connected]);

  const submit = (text: string) => {
    if (!text.trim() || d.running || !d.files.length) return;
    d.ask(text.trim());
    setQ("");
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-stone-200 bg-white px-5 py-3">
        <span className="text-xl">🕵️</span>
        <h1 className="whitespace-nowrap font-semibold tracking-tight">Data Detective</h1>
        <span className="hidden text-xs text-stone-400 sm:inline">Claude Agent SDK demo</span>
        <div className="ml-6 hidden items-center gap-3 md:flex">
          {Object.entries(AGENT_STYLE).map(([k, s]) => (
            <span key={k} className="flex items-center gap-1 text-xs text-stone-500">
              <span className={`h-2 w-2 rounded-full ${s.dot}`} />
              {s.label}
            </span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs">
          <span className={`flex items-center gap-1 ${d.connected ? "text-emerald-600" : "text-red-500"}`}>
            <span className={`h-2 w-2 rounded-full ${d.connected ? "bg-emerald-500" : "bg-red-500"}`} />
            {d.connected ? "connected" : "reconnecting"}
          </span>
          <button onClick={d.newSession} disabled={d.running} className="rounded-md px-2 py-1 text-stone-600 ring-1 ring-stone-300 hover:bg-stone-100 disabled:opacity-40">
            New case
          </button>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[280px_minmax(0,1fr)_minmax(0,1fr)] lg:overflow-hidden">
        <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto border-r border-stone-200 bg-white p-4">
          <FileDrop files={d.files} samples={samples} maxUploadMb={d.maxUploadMb} onUpload={d.uploadFile} onSample={d.loadSample} disabled={!d.workspaceId} />

          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">2 · Ask a question</h2>
            <textarea
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(q);
                }
              }}
              rows={3}
              placeholder={d.files.length ? "e.g. Why did revenue drop in Q3?" : "Load a dataset first"}
              disabled={!d.files.length}
              className="w-full resize-none rounded-lg border border-stone-300 p-2.5 text-sm outline-none focus:border-stone-500 disabled:bg-stone-50"
            />
            <div className="mt-2 flex gap-2">
              {d.running ? (
                <button onClick={d.stop} className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700">
                  Stop
                </button>
              ) : (
                <button
                  onClick={() => submit(q)}
                  disabled={!q.trim() || !d.files.length}
                  className="flex-1 rounded-lg bg-stone-800 px-3 py-2 text-sm font-semibold text-white hover:bg-stone-900 disabled:opacity-30"
                >
                  Investigate
                </button>
              )}
            </div>
            {d.files.length > 0 && !d.running && (
              <div className="mt-3 space-y-1">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => submit(s)} className="block w-full rounded-md px-2 py-1 text-left text-xs text-stone-600 hover:bg-stone-100">
                    → {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        <section className="min-h-[60vh] overflow-y-auto border-r border-stone-200 lg:min-h-0">
          <AgentFeed feed={d.feed} running={d.running} onAnswer={d.answer} />
        </section>

        <section className="min-h-[60vh] bg-stone-50 lg:min-h-0">
          <Dashboard findings={d.findings} charts={d.charts} trace={d.trace} workspaceId={d.workspaceId} />
        </section>
      </main>
    </div>
  );
}
