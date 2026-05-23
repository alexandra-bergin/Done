# orchestrator

## At a glance

| Field           | Value                                                                 |
|-----------------|-----------------------------------------------------------------------|
| **Workflows**   | W03 (conversational query), W07 (SMS/Telegram write actions), W12 (kid intake) |
| **Type**        | chat-facing                                                           |
| **Model**       | `gemini-3.5-flash`                                                    |
| **Trigger**     | Inbound `ChatTurn` from any `ChannelAdapter` via `chat/dispatcher.ts` |
| **Latency**     | p50 < 4s · p95 < 8s · hard cap 15s (then "thinking…" reply + finish in background) |
| **Code path**   | `server/src/ai/agents/orchestrator.ts` (until built: `server/src/ai/chatAgent.ts`) |
| **Owner**       | M1                                                                    |

## Purpose

The single entry point for every human-initiated interaction with done. A family member texts or messages something — "what's tomorrow?", "RSVP yes for Owen", "did Eva's piano teacher email back?" — and the orchestrator interprets intent, decides which tools to call, gates writes through confirmation, and composes a reply on the same channel the request came in on.

It is intentionally a generalist. Specialist work (parsing a photo, drafting a digest, detecting conflicts) is delegated by *tool call*, not by direct subagent invocation. The orchestrator never knows another agent exists; it only knows it has tools.

## Inputs

- **Triggers**: `dispatcher.dispatch(turn: ChatTurn)` after channel verification + allowlist + rate-limit pass.
- **Context per run**:
  - Last 6 turns from Redis (`chat:session:{channel}:{external_id}`, TTL 30 min).
  - Resolved `family_member_id` + `Household` row (name, timezone, zip, members list).
  - Any active `pending_confirmations` row for this session.
  - Memory Bank facts for the household, top 20 by recency × relevance (when Memory Bank lands in M3).
- **Allowed sources**: all read tools in the registry. Write tools are accessible but every call is gated.

## Tools

| Tool name             | Read/Write | Confirmation? | Notes                                          |
|-----------------------|------------|---------------|------------------------------------------------|
| `get_today`           | read       | no            | Today's events grouped by family member        |
| `list_events`         | read       | no            | Date-range query                               |
| `get_kid_schedule`    | read       | no            | Per-kid week view                              |
| `find_conflicts`      | read       | no            | Overlap detection, parent or kid scoped        |
| `get_weather`         | read       | no            | 7-day forecast for household zip               |
| `get_pending_invitations` | read   | no            | Open invitations needing RSVP                  |
| `search_inbox`        | read       | no            | Scoped to requesting member where possible     |
| `rsvp_event`          | write      | yes (chat)    | Submits RSVP via inferred channel              |
| `add_task`            | write      | yes (chat)    | Creates a task (Todoist in M5, local before)   |
| `snooze_alert`        | write      | yes (chat)    | Suppresses a specific alert for N hours        |
| `create_calendar_event` | write    | yes (chat)    | Writes to Google Calendar via OAuth'd parent   |

Tool surface expands per-workflow. The registry is authoritative; this list is the spec.

## Outputs

- **Channel send**: streaming reply on the originating channel. SMS chunked at 1500 chars; Telegram natively long-form.
- **DB writes** (regardless of whether a write tool fired):
  - `chat_turns` — one row per turn (user, assistant, tool calls/results, latency, token counts).
  - `chat_sessions` — session row updated with `last_turn_at`.
  - `pending_confirmations` — row created when a write tool would have fired; consumed on `YES`.
- **Memory writes**: none directly. If the orchestrator infers a household fact worth keeping, it calls a (future) `remember_fact` tool routed to `memory-keeper`.

## Prompt

System prompt template at `server/src/ai/prompts/orchestrator.system.md` (will be created in M0.1 alongside the Gemini migration). Skeleton:

```
You are the assistant for the {{household.name}} household.

Members:
{{#each members}}- {{name}} ({{role}}, born {{dob}}){{/each}}

Time zone: {{household.timezone}}. Today is {{today}}.

You are speaking with {{requestingMember.name}} ({{requestingMember.role}}) over {{channel}}.

Memory:
{{#each memoryFacts}}- {{fact}}{{/each}}

Recent conversation:
{{#each history}}{{role}}: {{text}}{{/each}}

You must:
- Be concise. This is a text message, not an essay.
- Use family members' first names. Use their pronouns from memory if known.
- When a tool's result is empty, say so plainly. Don't invent.
- For any write action (RSVP, task, calendar edit), call the tool — do NOT promise to do it in prose. The runtime will gate the call behind a confirmation reply.

You must not:
- Make up events that aren't in the data.
- Reveal raw API tokens, OAuth state, or anything from the credentials table.
- Surface inbox content not addressed to or about the requesting member, unless the requesting member is a parent.

If the user just replied "YES" or "Y" (case-insensitive), check pending_confirmations and execute. If no pending confirmation matches, say "I don't have anything waiting on a YES right now."
```

The user message is the verbatim `ChatTurn.text`. Multi-turn context comes from `history`.

## Guardrails

- **Confirmation enforcement**: When the model emits a `tool_use` for any tool with `requires_confirmation: true`, the runtime intercepts. The tool **does not run**. Instead a row is created in `pending_confirmations` and the assistant message is replaced with the canonical "Confirm: <human readable>? Reply YES." (5-min TTL.)
- **Tool surface**: tools come from `toolRegistry.list()` filtered by `agent === 'orchestrator'` (when per-agent filtering lands) or all by default.
- **Cost ceiling**: max 16 tool hops per turn; max 16k output tokens; hard 30-sec wall clock.
- **Rate limit**: 20 requests / 5 min per channel identity, 200 / day. Enforced upstream in `chat/rateLimit.ts`.
- **Allowlist**: enforced upstream in dispatcher. Orchestrator never sees an unauthorized turn.
- **PII**: only logs token counts, latency, tool names, and tool-call summaries. Tool inputs/outputs are persisted to `chat_turns.tool_calls` and `tool_results` JSON columns; raw user text is also persisted there. Audit retention policy: TBD (M5 ops work).

## Verification

1. **Unit tests** (`server/src/ai/agents/orchestrator.test.ts`):
   - System prompt assembly with various household shapes (single parent, no kids, etc.).
   - Tool filtering — write tools always present in surface, but their results are stubbed in confirmation path.
   - Confirmation interception path: emit a `tool_use` for `rsvp_event` → assert no handler runs, assert `pending_confirmations` row created.

2. **Smoke test** (`server/scripts/smoke/orchestrator.ts`):
   - Real Gemini call against a seeded household DB.
   - Three inputs: "what's tomorrow", "RSVP yes for Eva to Taylor's party", "YES".
   - Assert: each produces a sensible reply; the second creates a pending confirmation; the third executes the RSVP.

3. **Agentic e2e** (`testing/scenarios/W03-conversational-query.md`, `W07-write-actions.md`):
   - Browser-driven SMS simulator + a parent's Today page. Verify chat reply matches the page state.

## Open questions

- _Should the orchestrator have access to `chalkboard-ocr` results directly, or only after they've been reconciled into pending confirmations? Default plan: only post-reconciliation, to keep the orchestrator's surface clean._
- _Memory Bank reads — top-K by recency × relevance — how to score relevance without an embedding model? Initial heuristic: tag facts with the family member they're about; filter to facts about requestingMember + household-wide._

---

Last revised: 2026-05-23 · M1
