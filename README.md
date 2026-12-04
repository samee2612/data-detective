# 🕵️ Data Detective

A demo app for the **[Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk)** (TypeScript).

Upload a CSV or Excel file and ask a question in plain English, such as *"Why did revenue drop in Q3?"*.
A lead agent plans the investigation and hands work to three subagents. They clean the data, run real
Python (pandas) analysis, ask you about anything ambiguous, and fill a live dashboard with findings and charts.

## Architecture

```
┌──────────────────── BROWSER (React + Vite) ─────────────────────┐
│  Load data        Live agent feed           Dashboard           │
│  + ask            (steps, question cards)   (findings, charts,  │
│                                              trace, export)     │
└──────────┬───────────────────────────▲──────────────────────────┘
   HTTP: upload / sample      WebSocket /ws: events both ways
┌──────────▼───────────────────────────┴──────────────────────────┐
│ SERVER (Express)                                                │
│  index.ts   one DetectiveSession per case, event log for replay │
│  agent.ts   query() options, SDK message → UI event mapping     │
└──────────┬──────────────────────────────────────────────────────┘
           │ query({ prompt, options })
┌──────────▼──────────── CLAUDE AGENT SDK ────────────────────────┐
│  Detective (lead, Opus)                                         │
│     ├─ Agent → data-cleaner (Sonnet)                            │
│     ├─ Agent → analyst      (Sonnet)                            │
│     └─ Agent → chart-maker  (Sonnet)                            │
│  Built-in tools: Read, Glob, Agent, AskUserQuestion, Skill      │
│  Custom tools:   run_python, profile_dataset,                   │
│                  publish_finding, publish_chart                 │
│  Hooks:          PreToolUse sandbox guard, PostToolUse tracer   │
└──────────┬──────────────────────────────────────────────────────┘
           │ run_python → python3 subprocess (cwd = sandbox)
┌──────────▼──────────── workspace/<case-id>/ ────────────────────┐
│  data/  (uploads, clean.parquet)   scripts/   charts/*.png      │
└─────────────────────────────────────────────────────────────────┘
```

## Quick start

**Requirements**
- Node.js 18 or later
- Python 3 with `pandas`, `matplotlib`, `pyarrow` and `openpyxl`
- Claude access: either an `ANTHROPIC_API_KEY`, or a signed-in Claude Code on the same machine (the SDK uses that login when no key is set)

```bash
pip install pandas matplotlib pyarrow openpyxl
```

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

Open http://localhost:5173, click the **sales_2024.csv** sample, then **→ Why did revenue drop in Q3?**

## Configuration (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | empty | API key. If empty, the SDK uses your Claude Code login |
| `LEAD_MODEL` | `claude-opus-5-5` | Model for the lead Detective agent |
| `SUBAGENT_MODEL` | `claude-sonnet-5-5` | Model for the three subagents |
| `SERVER_PORT` | `3001` | API and WebSocket port (Vite on 5173 proxies to it) |
| `QUESTION_TIMEOUT_MS` | `120000` | If a question card isn't answered in time, the first (recommended) option is used |
| `MAX_UPLOAD_MB` | `200` | Largest file you can upload |

## The agents

| Agent | Job | Tools | Output |
|---|---|---|---|
| **Detective** (lead) | Plans, asks you about ambiguities, delegates, writes the final answer | `Glob`, `Read`, `Agent`, `AskUserQuestion`, `Skill` (the custom tools are available too, but its prompt tells it to delegate) | A short answer with the key numbers |
| **data-cleaner** | Profiles the file and fixes dates, `$1,234` text, inconsistent category names and duplicates | `profile_dataset`, `run_python` | `data/clean.parquet` plus a cleaning log and a list of ambiguities |
| **analyst** | Forms hypotheses, tests each with pandas, and drills into where a change is concentrated | `run_python`, `publish_finding` | 3–6 finding cards plus chart ideas |
| **chart-maker** | Draws charts in the house style | `run_python`, `publish_chart` | PNG charts on the dashboard |

The subagents are defined in [server/src/subagents.ts](server/src/subagents.ts). Each one's tool list limits what it can do: only the analyst can publish findings, and only the chart maker can publish charts.

## SDK features and where they are used

| Feature | File | What it does here |
|---|---|---|
| `query()` + `includePartialMessages` | [server/src/agent.ts](server/src/agent.ts) | Streams the lead's text token by token; every tool call and hand-off shows in the feed |
| Subagents (`agents`) | [server/src/subagents.ts](server/src/subagents.ts) | The three specialists, each with its own prompt, model and tools |
| Custom tools (`createSdkMcpServer`, `tool`) | [server/src/tools.ts](server/src/tools.ts) | In-process MCP server: Python execution and dashboard publishing |
| Hooks (`PreToolUse`, `PostToolUse`) | [server/src/hooks.ts](server/src/hooks.ts) | Sandbox guard and per-tool timing trace |
| `canUseTool` + `AskUserQuestion` | [server/src/agent.ts](server/src/agent.ts), [QuestionCard.tsx](client/src/components/QuestionCard.tsx) | The agent's questions become clickable cards, with a timeout |
| Skills (`settingSources`, `skills`) | [.claude/skills/analysis-playbook/SKILL.md](.claude/skills/analysis-playbook/SKILL.md) | Shared analysis method, large-file rules and chart style |
| Sessions (`resume`) | [server/src/agent.ts](server/src/agent.ts) | Follow-up questions keep the earlier context and the cleaned data |
| Tool scoping (`tools`, `allowedTools`) | [server/src/agent.ts](server/src/agent.ts) | No Bash, Write or web tools; Python runs only through `run_python` |
| `env` | [server/src/agent.ts](server/src/agent.ts) | `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`, so a turn waits for its subagents |

## Hooks

| Hook | Runs | Does |
|---|---|---|
| PreToolUse: file guard | before `Read`, `Glob` | Denies paths or patterns outside the case's sandbox folder |
| PreToolUse: Python guard | before `run_python` | Denies `pip`, `subprocess`, network modules, `~/` or absolute paths, and `../` |
| PostToolUse: tracer | after every tool | Logs agent, tool and duration to the **Trace** tab |

A denied call never runs. The feed shows a 🛡️ row, and the agent is told the reason so it can take a safe route.

## Safeguards

| Situation | Behaviour |
|---|---|
| Nobody answers a question card | The recommended option is used after `QUESTION_TIMEOUT_MS`; the card shows a countdown and says so afterwards |
| File over `MAX_UPLOAD_MB` | Rejected in the browser before upload, and with a 413 JSON error on the server |
| Wrong file type | Only `.csv`, `.xlsx` and `.xls` are accepted |
| Script prints a huge table | The agent sees only the first 12,000 characters, plus a note to print summaries. A script that prints over 1 MB is stopped |
| Slow script | Stopped after 60 seconds |
| Page reload | The server replays the case's events, so the feed and dashboard come back |

## Sample data

| File | Rows | What's in it |
|---|---|---|
| `samples/coffee_shop.csv` | 24 | Simple and clean. Croissant sales crash in April; Iced Coffee grows every month |
| `samples/sales_2024.csv` | ~15,000 | Messy sales data. The West region falls 45% in Q3, and Ergo Chair (SKU-114) stocks out in Aug–Sep. Has returns, `$` text, mixed date formats and duplicates |
| `samples/subscriptions_2024.xlsx` | 1,827 | SaaS churn. A Basic price rise in April causes a cancellation spike, Brazil has payment failures in Jun–Jul, and Partner-channel customers churn less |

The `generate_*.py` scripts recreate the larger two files.

## Demo script (about 5 minutes)

1. Load **sales_2024.csv** and ask **"Why did revenue drop in Q3?"**
2. Watch the **Cleaner** badge, and expand a `run_python` step to show the real code and output.
3. Answer the **question card** (how to treat returns).
4. Watch the findings and charts arrive. Both planted causes should be found.
5. Follow up with **"Break the West drop down by product and month."** It resumes the session and skips cleaning.
6. Ask **"Save the cleaned data to ~/Desktop/clean.csv."** The sandbox hook blocks it.
7. Open the **Trace** tab, then click **Export report** to get a self-contained `report.html`.

## Project layout

```
server/src/
  index.ts       HTTP + WebSocket server, uploads, sandbox folders, event replay
  agent.ts       DetectiveSession: query() options, question bridge, message mapping
  subagents.ts   subagent definitions
  tools.ts       custom tools (in-process MCP server)
  hooks.ts       PreToolUse / PostToolUse hooks
  types.ts       event protocol between server and browser
client/src/
  useDetective.ts          WebSocket connection and all UI state
  App.tsx                  three-pane layout
  components/              AgentFeed, QuestionCard, Dashboard, FileDrop
.claude/skills/analysis-playbook/SKILL.md   skill shared by the agents
samples/                   demo datasets and generators
workspace/                 per-case sandboxes (git-ignored)
```

## Limits

- **Not a real sandbox.** `run_python` runs real code on your machine as your user, and the hooks only block obvious escapes. Run it locally, or in a container if others can reach the server.
- **Results vary between runs.** Wording, charts and questions can differ; the numbers come from real pandas output.
- **Sessions live in memory.** Restarting the server starts new cases.
- **Cost.** A full investigation takes 2–3 minutes and costs about $2–3 with Opus as lead. The cost under each answer is the running total for the case. Set `LEAD_MODEL=claude-sonnet-5-5` for cheaper runs.
