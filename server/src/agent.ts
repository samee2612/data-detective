import { query, type CanUseTool, type Query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { buildHooks } from "./hooks.js";
import { subagents } from "./subagents.js";
import { createDetectiveTools, DETECTIVE_TOOL_NAMES } from "./tools.js";
import type { Emit, Question } from "./types.js";

const LEAD_MODEL = process.env.LEAD_MODEL || "claude-opus-5-5";
/** If the user doesn't answer a question card in time, the first (recommended) option is picked. */
const QUESTION_TIMEOUT_MS = Number(process.env.QUESTION_TIMEOUT_MS || 120_000);

const SYSTEM_PROMPT = `You are Data Detective, the lead of a small data-analysis team. The user has uploaded data files
into your sandbox (data/ folder) and asks questions about them. You plan the investigation and delegate the work.

Your team (call them with the Agent tool):
- data-cleaner: profiles and cleans a raw file. Always run it first on any file that has no data/clean.* yet.
- analyst: tests hypotheses and publishes findings to the dashboard.
- chart-maker: draws and publishes charts.

How to work:
1. Look at what is in data/ (Glob). If there is no data/clean.parquet or data/clean.csv, send the newest file to data-cleaner.
2. Before the first analysis of a dataset, ask the user with AskUserQuestion about the definitional choices that
   change the answer: the ambiguities the cleaner flagged (for example how to treat returns or negative values) and,
   if the question is open, which comparison they care about. Ask 1-2 short questions with 2-4 options each, and
   put your recommended option first. Skip this on follow-up questions unless something new and important is unclear.
3. Send the analyst the user's question, the cleaning log, and the user's answers.
4. Send the chart-maker the 2-4 best chart ideas from the analyst, with the exact groupings.
5. Finish with a short answer to the user's question in plain language: 3-5 bullet points with the key numbers,
   and one line on what to look at next. Do not repeat every finding; the dashboard already shows them.

For follow-up questions, reuse the existing cleaned data and skip steps that are already done.
Do the work through your team; do not run Python yourself.`;

type Pending = { resolve: (answers: Record<string, string>) => void; reject: (e: Error) => void };

/** One analysis session: a sandbox folder plus the Claude session id used to resume follow-ups. */
export class DetectiveSession {
  private claudeSessionId: string | undefined;
  private pendingQuestions = new Map<string, Pending>();
  private current: Query | undefined;
  private abort: AbortController | undefined;
  private subagentByToolId = new Map<string, string>();
  private questionCounter = 0;
  private lastResult: { costUsd: number; turns: number } | undefined;

  constructor(
    readonly workspace: string,
    private emit: Emit,
  ) {}

  setEmitter(emit: Emit) {
    this.emit = emit;
  }

  get running() {
    return this.current !== undefined;
  }

  /** Resolve a pending question. Ignored if it was already answered (for example by the timeout). */
  answer(id: string, answers: Record<string, string>, auto = false) {
    const pending = this.pendingQuestions.get(id);
    if (!pending) return;
    this.pendingQuestions.delete(id);
    this.emit({ type: "answered", id, answers, auto });
    pending.resolve(answers);
  }

  stop() {
    this.abort?.abort();
    for (const p of this.pendingQuestions.values()) p.reject(new Error("stopped"));
    this.pendingQuestions.clear();
  }

  /** Bridges the built-in AskUserQuestion tool to the browser and returns the user's picks as the tool's answers. */
  private canUseTool: CanUseTool = async (toolName, input) => {
    if (toolName !== "AskUserQuestion") {
      return { behavior: "deny", message: `${toolName} is not available in Data Detective.` };
    }
    const id = `q${++this.questionCounter}`;
    const questions = (input.questions ?? []) as Question[];
    this.emit({ type: "question", id, questions, askedAt: Date.now(), timeoutMs: QUESTION_TIMEOUT_MS });
    const recommended = Object.fromEntries(questions.map((q) => [q.question, q.options[0]?.label ?? "No preference"]));
    const timer = setTimeout(() => this.answer(id, recommended, true), QUESTION_TIMEOUT_MS);
    try {
      const answers = await new Promise<Record<string, string>>((resolve, reject) =>
        this.pendingQuestions.set(id, { resolve, reject }),
      );
      return { behavior: "allow", updatedInput: { ...input, answers } };
    } catch {
      return { behavior: "deny", message: "The user stopped the run before answering.", interrupt: true };
    } finally {
      clearTimeout(timer);
    }
  };

  async ask(prompt: string) {
    const started = Date.now();
    this.abort = new AbortController();
    this.emit({ type: "status", state: "running" });

    this.current = query({
      prompt,
      options: {
        model: LEAD_MODEL,
        cwd: this.workspace,
        systemPrompt: SYSTEM_PROMPT,
        // Built-in tools the agents may see at all. No Bash, Write or web access.
        tools: ["Read", "Glob", "Agent", "AskUserQuestion", "Skill"],
        // Tools that run without asking. AskUserQuestion is left out so it goes through canUseTool.
        allowedTools: ["Read", "Glob", "Agent", "Skill", ...DETECTIVE_TOOL_NAMES],
        canUseTool: this.canUseTool,
        agents: subagents,
        mcpServers: { detective: createDetectiveTools(this.workspace, (e) => this.emit(e)) },
        hooks: buildHooks(this.workspace, (e) => this.emit(e)),
        settingSources: ["project"],
        skills: ["analysis-playbook"],
        includePartialMessages: true,
        resume: this.claudeSessionId,
        maxTurns: 40,
        abortController: this.abort,
        // Subagents run in the foreground (parallel hand-offs still work), so a turn ends only when the team is done
        // and nobody needs to read background task files from outside the sandbox.
        env: { ...process.env, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1" },
      },
    });

    try {
      for await (const msg of this.current) this.handle(msg);
    } catch (err) {
      if (!this.abort.signal.aborted) this.emit({ type: "error", message: (err as Error).message });
    } finally {
      if (this.lastResult) this.emit({ type: "done", ...this.lastResult, ms: Date.now() - started });
      this.lastResult = undefined;
      this.current = undefined;
      this.emit({ type: "status", state: "idle" });
    }
  }

  private agentFor(parentToolUseId: string | null) {
    return parentToolUseId ? (this.subagentByToolId.get(parentToolUseId) ?? "subagent") : "detective";
  }

  /** Translate SDK messages into the small event protocol the UI understands. */
  private handle(msg: SDKMessage) {
    switch (msg.type) {
      case "system":
        if (msg.subtype === "init") this.claudeSessionId = msg.session_id;
        return;

      case "stream_event": {
        // Token-by-token text for the lead agent. Subagent text arrives below as whole messages.
        const ev = msg.event;
        if (msg.parent_tool_use_id === null && ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          this.emit({ type: "text", agent: "detective", text: ev.delta.text });
        }
        return;
      }

      case "assistant": {
        const agent = this.agentFor(msg.parent_tool_use_id);
        for (const block of msg.message.content) {
          if (block.type === "text" && msg.parent_tool_use_id !== null) {
            this.emit({ type: "text", agent, text: block.text + "\n" });
          } else if (block.type === "tool_use") {
            const input = block.input as Record<string, unknown>;
            if (block.name === "Agent" && typeof input.subagent_type === "string") {
              this.subagentByToolId.set(block.id, input.subagent_type);
              this.emit({
                type: "subagent_start",
                id: block.id,
                agent: input.subagent_type,
                task: String(input.description ?? ""),
              });
            } else if (block.name !== "AskUserQuestion") {
              this.emit({ type: "tool_use", id: block.id, agent, name: block.name.replace("mcp__detective__", ""), input });
            }
          }
        }
        return;
      }

      case "user": {
        const content = msg.message.content;
        if (typeof content === "string") return;
        for (const block of content) {
          if (block.type !== "tool_result") continue;
          const output =
            typeof block.content === "string"
              ? block.content
              : (block.content ?? []).map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n");
          this.emit({ type: "tool_result", id: block.tool_use_id, output, isError: Boolean(block.is_error) });
        }
        return;
      }

      case "result":
        this.lastResult = { costUsd: msg.total_cost_usd, turns: msg.num_turns };
        if (msg.subtype !== "success") this.emit({ type: "error", message: `Run ended: ${msg.subtype}` });
        return;
    }
  }
}
