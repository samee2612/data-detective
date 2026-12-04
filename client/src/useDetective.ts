import { useEffect, useRef, useState } from "react";
import type { Chart, FeedItem, Finding, Trace } from "./types";

const STORAGE_KEY = "data-detective:workspace";

/** WebSocket connection to the server plus all UI state derived from its events. */
export function useDetective() {
  const ws = useRef<WebSocket | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string>();
  const [connected, setConnected] = useState(false);
  const [running, setRunning] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [maxUploadMb, setMaxUploadMb] = useState(200);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [charts, setCharts] = useState<Chart[]>([]);
  const [trace, setTrace] = useState<Trace[]>([]);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const sock = new WebSocket(`${proto}://${location.host}/ws`);
      ws.current = sock;
      sock.onopen = () => {
        setConnected(true);
        sock.send(JSON.stringify({ type: "hello", workspaceId: localStorage.getItem(STORAGE_KEY) ?? undefined }));
      };
      sock.onclose = () => {
        setConnected(false);
        if (!closed) retry = setTimeout(connect, 1500);
      };
      sock.onmessage = (raw) => {
        const e = JSON.parse(raw.data);
        switch (e.type) {
          case "ready":
            // The server replays this session's history right after "ready", so start clean.
            setFeed([]);
            setFindings([]);
            setCharts([]);
            setTrace([]);
            localStorage.setItem(STORAGE_KEY, e.workspaceId);
            setWorkspaceId(e.workspaceId);
            setFiles(e.files);
            setMaxUploadMb(e.maxUploadMb);
            break;
          case "status":
            setRunning(e.state === "running");
            break;
          case "user":
            setFeed((f) => [...f, { kind: "user", text: e.text }]);
            break;
          case "text":
            setFeed((f) => {
              const last = f[f.length - 1];
              if (last?.kind === "text" && last.agent === e.agent) {
                return [...f.slice(0, -1), { ...last, text: last.text + e.text }];
              }
              return [...f, { kind: "text", agent: e.agent, text: e.text }];
            });
            break;
          case "tool_use":
            setFeed((f) => [...f, { kind: "tool", id: e.id, agent: e.agent, name: e.name, input: e.input }]);
            break;
          case "subagent_start":
            setFeed((f) => [...f, { kind: "subagent", id: e.id, agent: e.agent, task: e.task }]);
            break;
          case "tool_result":
            setFeed((f) =>
              f.map((it) =>
                it.kind === "tool" && it.id === e.id
                  ? { ...it, output: e.output, isError: e.isError }
                  : it.kind === "subagent" && it.id === e.id
                    ? { ...it, done: true, isError: e.isError, report: e.output }
                    : it,
              ),
            );
            break;
          case "question":
            setFeed((f) => [...f, { kind: "question", id: e.id, questions: e.questions, timeoutMs: e.timeoutMs, askedAt: e.askedAt }]);
            break;
          case "answered":
            setFeed((f) => f.map((it) => (it.kind === "question" && it.id === e.id ? { ...it, answers: e.answers, auto: e.auto } : it)));
            break;
          case "blocked":
            setFeed((f) => [...f, { kind: "blocked", agent: e.agent, tool: e.tool, reason: e.reason }]);
            break;
          case "finding":
            setFindings((x) => [...x, { title: e.title, detail: e.detail, evidence: e.evidence, severity: e.severity }]);
            break;
          case "chart":
            setCharts((x) => [...x.filter((c) => c.path !== e.path), { path: e.path, caption: e.caption }]);
            break;
          case "trace":
            setTrace((x) => [...x, { agent: e.agent, tool: e.tool, ms: e.ms }]);
            break;
          case "done":
            setFeed((f) => [...f, { kind: "done", costUsd: e.costUsd, turns: e.turns, ms: e.ms }]);
            break;
          case "error":
            setFeed((f) => [...f, { kind: "error", message: e.message }]);
            break;
        }
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      ws.current?.close();
    };
  }, []);

  const send = (msg: object) => ws.current?.send(JSON.stringify(msg));

  const ask = (text: string) => send({ type: "ask", text });
  const answer = (id: string, answers: Record<string, string>) => send({ type: "answer", id, answers });
  const stop = () => send({ type: "stop" });

  const newSession = () => {
    localStorage.removeItem(STORAGE_KEY);
    ws.current?.close();
  };

  /** Returns an error message, or undefined on success. */
  const uploadFile = async (file: File): Promise<string | undefined> => {
    if (file.size > maxUploadMb * 1024 * 1024) {
      return `${file.name} is ${(file.size / 1024 / 1024).toFixed(0)} MB. The limit is ${maxUploadMb} MB.`;
    }
    const body = new FormData();
    body.append("file", file);
    const r = await fetch(`/api/${workspaceId}/upload`, { method: "POST", body });
    const data = await r.json().catch(() => ({ error: "Upload failed." }));
    if (!r.ok) return `${file.name}: ${data.error}`;
    setFiles(data.files);
  };

  const loadSample = async (name: string) => {
    const r = await fetch(`/api/${workspaceId}/sample`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (r.ok) setFiles((await r.json()).files);
  };

  return {
    workspaceId, connected, running, files, maxUploadMb, feed, findings, charts, trace,
    ask, answer, stop, newSession, uploadFile, loadSample,
  };
}
