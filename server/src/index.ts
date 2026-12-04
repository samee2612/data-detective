import express from "express";
import multer from "multer";
import { WebSocketServer, type WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DetectiveSession } from "./agent.js";
import type { ClientMessage, ServerEvent } from "./types.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WORKSPACES = path.join(ROOT, "workspace");
const SAMPLES = path.join(ROOT, "samples");
const SKILLS = path.join(ROOT, ".claude", "skills");
const PORT = Number(process.env.SERVER_PORT || 3001);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 200);

const sessions = new Map<string, DetectiveSession>();
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s);

/** Create the sandbox folder. The project skills are copied in so the agent (whose cwd is the sandbox) can load them. */
async function createWorkspace(id: string) {
  const ws = path.join(WORKSPACES, id);
  await fs.mkdir(path.join(ws, "data"), { recursive: true });
  await fs.mkdir(path.join(ws, "scripts"), { recursive: true });
  await fs.mkdir(path.join(ws, "charts"), { recursive: true });
  await fs.cp(SKILLS, path.join(ws, ".claude", "skills"), { recursive: true });
  return ws;
}

async function dataFiles(ws: string) {
  return (await fs.readdir(path.join(ws, "data")).catch(() => [])).filter((f) => !f.startsWith("clean.")).sort();
}

const app = express();
app.use(express.json());

// Chart images and scripts, served from the sandbox.
app.use("/files", express.static(WORKSPACES, { dotfiles: "deny" }));

app.get("/api/samples", async (_req, res) => {
  res.json((await fs.readdir(SAMPLES)).filter((f) => /\.(csv|xlsx?)$/i.test(f)));
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => cb(null, path.join(WORKSPACES, String(req.params.id), "data")),
    filename: (_req, file, cb) => cb(null, path.basename(file.originalname).replace(/[^\w.-]/g, "_")),
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /\.(csv|xlsx?)$/i.test(file.originalname)),
});

app.post("/api/:id/upload", (req, res) => {
  const s = sessions.get(String(req.params.id));
  if (!s) return res.status(404).json({ error: "Unknown session. Reload the page." });
  upload.single("file")(req, res, async (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: `File is larger than ${MAX_UPLOAD_MB} MB.` });
    }
    if (err) return res.status(400).json({ error: "Upload failed." });
    if (!req.file) return res.status(400).json({ error: "Only CSV and Excel files are supported." });
    res.json({ files: await dataFiles(s.workspace) });
  });
});

app.post("/api/:id/sample", async (req, res) => {
  const s = sessions.get(String(req.params.id));
  const name = path.basename(String(req.body?.name ?? ""));
  if (!s || !name) return res.sendStatus(404);
  await fs.copyFile(path.join(SAMPLES, name), path.join(s.workspace, "data", name));
  res.json({ files: await dataFiles(s.workspace) });
});

const server = app.listen(PORT, () => console.log(`Data Detective server on http://localhost:${PORT}`));

const wss = new WebSocketServer({ server, path: "/ws" });

/** Events worth replaying when a browser reconnects to an existing session. */
const REPLAY = new Set<ServerEvent["type"]>(["user", "text", "tool_use", "tool_result", "subagent_start", "question", "answered", "finding", "chart", "trace", "blocked", "done", "error"]);
const logs = new Map<string, ServerEvent[]>();

wss.on("connection", (socket: WebSocket) => {
  let session: DetectiveSession | undefined;
  let log: ServerEvent[] = [];
  const send = (e: ServerEvent) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(e));
  const emit = (e: ServerEvent) => {
    if (REPLAY.has(e.type)) log.push(e);
    send(e);
  };

  socket.on("message", async (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    if (msg.type === "hello") {
      // Reattach to an existing session (page reload) or start a new one.
      let id = isId(msg.workspaceId) && sessions.has(msg.workspaceId) ? msg.workspaceId : undefined;
      if (id) {
        session = sessions.get(id)!;
        log = logs.get(id)!;
        session.setEmitter(emit);
      } else {
        id = randomUUID();
        session = new DetectiveSession(await createWorkspace(id), emit);
        sessions.set(id, session);
        logs.set(id, log);
      }
      send({ type: "ready", workspaceId: id, files: await dataFiles(session.workspace), maxUploadMb: MAX_UPLOAD_MB });
      for (const e of log) send(e);
      send({ type: "status", state: session.running ? "running" : "idle" });
      return;
    }

    if (!session) return;
    if (msg.type === "ask") {
      const text = String(msg.text ?? "").trim();
      if (!text) return;
      if (session.running) return send({ type: "error", message: "Still working on the last question." });
      emit({ type: "user", text });
      session.ask(text).catch((e) => emit({ type: "error", message: String(e) }));
    } else if (msg.type === "answer") {
      session.answer(msg.id, msg.answers);
    } else if (msg.type === "stop") {
      session.stop();
    }
  });
});
