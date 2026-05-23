# AGENTS.md

> Canonical context for any AI agent working in this repository.
> Read this first. Other AGENTS.md files exist in subdirectories with narrower scope.

## What this project is

**done** is open-source infrastructure for managing the complexity of family life. A swarm of small specialized agents — running on Google's Gemini 3.5 Flash with the `@google/genai` SDK — continuously reconciles a family's calendars, inboxes, school portals, chat threads, and chalkboards into one trustworthy source of truth (Google Calendar), and acts on the household's behalf with human confirmation.

If you've just been spawned to work on this repo, you should also read:

- [`vision.html`](vision.html) — the product narrative. Why this exists, who it's for.
- [`ROADMAP.md`](ROADMAP.md) — the 17 workflows (W01–W17) across 5 milestones (M0–M5). Every change should map to a workflow.
- [`kanban.html`](kanban.html) — live execution snapshot.

## Repository layout

This repo (`done/`) is the unified monorepo: vision, roadmap, agent specifications, testing framework, and the full implementation scaffold (server, web, mcp, shared). The previous sibling `family-center/` was consolidated into this directory in commit `b5f4f9b` (2026-05-23); the canonical working tree is `/Users/alexandrabergin/Documents/GitHub/done/`.

```
done/
├── AGENTS.md                  ← you are here
├── vision.html                ← product manifesto
├── ROADMAP.md                 ← workflow-organized plan
├── kanban.html                ← execution board
├── assets/                    ← images referenced by vision/docs
│
├── agents/                    ← one .md per subagent in the swarm
│   ├── README.md              ← index + naming convention
│   ├── _template.md           ← copy this when adding a new subagent
│   ├── orchestrator.md        ← the chat-facing agent
│   └── chalkboard-ocr.md      ← multimodal photo → events
│
└── testing/                   ← agentic browser e2e framework
    └── AGENTS.md              ← test philosophy + how to add scenarios
```

When the code lands, expect additional AGENTS.md files at:

```
server/AGENTS.md     ← Express + Drizzle + adapter + tool registry conventions
web/AGENTS.md        ← React + Tanstack Query + shadcn conventions
shared/AGENTS.md     ← type contract, additions process
mcp/AGENTS.md        ← MCP server, tool exposure rules
```

Each subdirectory AGENTS.md narrows the top-level conventions to its layer. **More specific overrides less specific.**

## Stack (intended use)

| Layer       | Choice                              | Why                                                       |
|-------------|-------------------------------------|-----------------------------------------------------------|
| Brain       | **Gemini 3.5 Flash**                | Fast, cheap, agentic; parallel tool calls; multimodal in. |
| SDK         | **`@google/genai`** (Google Gen AI) | Officially maintained; supersedes `google-generativeai`.  |
| Runtime     | **Agent Engine** (Gemini Enterprise) | Managed deployment + Sessions + Memory Bank for cron agents. |
| API         | Node + Express + TypeScript         | Familiar; mature; not the bottleneck.                     |
| DB          | Drizzle ORM on SQLite               | Local-first; portable; one file per household.            |
| Queues      | BullMQ + Redis                      | Scheduled syncs + parse jobs.                             |
| Cron        | node-cron in-process                | Promotes to BullMQ enqueue if scale demands.              |
| Web         | Vite + React + Tanstack Query       | Tight bundle, fast dev loop.                              |
| Channels    | Telegram (telegraf), Twilio (SMS/MMS) | Bidirectional chat surfaces.                            |
| Deployment  | Docker Compose behind Caddy         | `docker compose up -d` runs the whole household.          |
| MCP         | `@modelcontextprotocol/sdk` stdio + SSE | Same tool registry feeds the chat agent and external MCP clients. |

**Anti-stack**: do not introduce a different LLM provider, a different ORM, a different deploy target, or a different framework without an issue + roadmap update first.

## Core conventions

### 1. Workflow ID on every change

Every PR, every commit, every subagent doc references a `W##` from the roadmap. If you're touching code that doesn't map to a workflow, either the workflow is missing (add it to ROADMAP.md in the same PR) or the change is scope creep (don't make it).

### 2. Confirmation before write

Any tool that mutates the outside world (Google Calendar, Gmail, Todoist, SMS reply, etc.) must:

- Have `requires_confirmation: true` on its `ToolDefinition`.
- Route through `chat/confirmations.ts` (5-min TTL, one-shot, idempotent).
- Be expressible in a sentence a parent reads on their phone in 3 seconds.

Reads are unconfirmed by default. Sensitive reads (`searchInbox`, full-body Gmail) are scoped to the requesting family member.

### 3. Source of truth is Google Calendar

The chalkboard, the SignupGenius email, the EVite — these are *inputs*. The Calendar is the answer. Never write a "done shadow calendar" — always reconcile back.

### 4. The household is the unit

There is no per-user account model. One household passphrase, one allowlist of `member_channels`. Per-member identity is derived from the channel (Telegram chat ID, phone number). When in doubt: design for the household, not the individual.

### 5. Local-first, federated-when-needed

Data lives on the family's hardware. Cloud is for compute, never for memory. The only outbound HTTP calls are:

- Google APIs (Calendar, Gmail, Drive, Gen AI)
- Channel APIs (Telegram, Twilio)
- Optional: Agent Engine endpoints (M3+)

If you find yourself wanting to add a third-party SaaS, justify it in writing on the PR.

### 6. Styling and Theme Conventions (Added 2026-05-23)

- **Centralized Control**: Always use CSS variables mapped to Tailwind CSS utility classes. Never introduce inline `style={...}` overrides in React TSX/JSX components.
- **Theme Adaptability**: Any new component must be checked for theme compliance. It should function seamlessly when variables like `--primary`, `--secondary`, `--background`, or `--foreground` change (e.g. toggled between the custom Tide-inspired theme and standard shadcn themes).
- **Style Overrides Prohibited**: Strictly avoid hardcoding style values (colors, margins, borders, radii). Pull them from Tailwind's extending configurations or utility variables.


## Extension recipes

### Add a new workflow

1. Open `ROADMAP.md`. Add a new row to the workflow inventory table with the next free `W##`.
2. Write the section: user story, components, agents involved, verification.
3. Update the kanban (`kanban.html`) with a card in the appropriate milestone column.
4. If the workflow requires a new subagent: copy `agents/_template.md` to `agents/<name>.md` and fill it in.
5. If the workflow requires browser flows: add a scenario under `testing/scenarios/`.

### Add a new subagent

1. Copy `agents/_template.md` → `agents/<kebab-case-name>.md`.
2. Fill out: purpose, model, inputs, tools, outputs, prompt (or pointer), guardrails, verification.
3. Add an entry to `agents/README.md`'s index table mapping workflow → agent.
4. The agent's code lives at `server/src/ai/agents/<name>.ts` once the code lands.
5. Wire it into the orchestrator (or scheduler if cron-triggered) via the registry.

### Add a new tool (function declaration)

1. Decide: is this a read or a write? Writes need confirmation.
2. Add a Zod schema + handler under `server/src/mcp/tools/{read,write}/<name>.ts`.
3. Register it in `server/src/mcp/tools/{read,write}/index.ts`.
4. The registry will auto-convert the Zod schema to a Gemini `FunctionDeclaration` at agent boot.
5. If the tool needs a UI surface (e.g. an inbox action button), add it to `web/`.

### Add a new channel

1. Implement `ChannelAdapter` at `server/src/integrations/channels/<channel>/`.
2. Add a webhook route at `server/src/routes/webhooks/<channel>.ts`.
3. Validate inbound (signatures, secrets, allowlist).
4. Register in `bootstrap.ts`.
5. Add to `member_channels` enum if a new channel type.

### Add a new integration (read-only data source)

1. Implement `IntegrationAdapter` at `server/src/integrations/<vendor>/`.
2. If OAuth: reuse `auth/tokenStore.ts` (AES-GCM).
3. Wire a sync job into `jobs/scheduler.ts`.
4. Choose a `pollIntervalSec` proportional to how often the upstream changes.
5. Update `.env.example` with any required keys.

## Verification framework

Everything that ships passes through three layers:

1. **Unit / contract tests** — `pnpm test`. Type-level guarantees, pure-function logic, prompt-output schema validation.
2. **Smoke tests** — runnable scripts under `server/scripts/smoke/`. Verify a real integration end-to-end against a sandbox account.
3. **Agentic browser e2e** — see [`testing/AGENTS.md`](testing/AGENTS.md). Gemini Flash drives Playwright against the running stack to validate workflow-level user journeys.

A change is "done" when all three layers pass for the workflows it touches.

## How this document evolves

`AGENTS.md` is **living infrastructure**, not a write-once readme. The convention is:

- **When `ROADMAP.md` changes** (new workflow, milestone shifts, scope change): update the relevant section here in the same PR.
- **When the stack changes**: update the Stack table and any extension recipes that reference the changed tech.
- **When a convention changes**: update Core Conventions. Bump the "last revised" date in the section.
- **When a new layer of the codebase appears**: add a new `<layer>/AGENTS.md` and link it from the Repository Layout section.
- **When something surprised an agent** (you found yourself reasoning around an unwritten rule): write the rule down here.

The discipline is: **if a future agent (or you in two weeks) would have to ask the same question, the answer belongs in an AGENTS.md.**

---

Last revised: 2026-05-23 · M0 (foundation pass)
