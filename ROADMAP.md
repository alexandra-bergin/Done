# done — workflow roadmap

> Open-source infrastructure for the work of family.
> See [`vision.html`](vision.html) for the product narrative. This file is the execution plan.

## Orientation

The old plan (`~/.claude/plans/we-are-creating-a-silly-sketch.md`) was organized by file ownership — eight parallel streams cutting through `server/`, `web/`, `mcp/`, etc. That layout is great for parallel implementation but bad for asking the question that matters: *what does a family actually get when we ship M1?*

This roadmap reorganizes the same work around **end-to-end workflows**. Each workflow is a slice that a real family member experiences. Workflows depend on shared substrate (adapters, schema, agent runtime), but the unit of progress is the workflow, not the file.

## Stack alignment

The vision specifies:

- **Brain**: Gemini 3.5 Flash via the `@google/genai` SDK (Google Gen AI SDK).
- **Runtime**: Gemini Enterprise Agent Engine for managed agent deployment; Sessions for per-family state; Memory Bank for long-term household memory.
- **Source of truth**: Google Calendar. Everything reconciles to it.
- **Surfaces**: Web console (parents), read-only weekly view (grandparents), SMS/Telegram (kids + parents).
- **Hosting**: self-hosted Docker stack. Bring-your-own Google API key.

The existing scaffold at `../family-center/` was built against Anthropic's SDK. **Stack migration is M0.1** below — first material work before any new workflow lands.

## Workflow inventory

Each workflow has a stable ID (`W##`) used in the kanban and PRs.

| ID  | Workflow                             | Milestone | Who triggers     | Confirmation? |
|-----|--------------------------------------|-----------|------------------|---------------|
| W01 | Google Calendar bidirectional sync   | M1        | system / parent  | reads: no, writes: yes |
| W02 | Family identity & channel allowlist  | M1        | parent (setup)   | n/a |
| W03 | Conversational query (read-only)     | M1        | any family member | no |
| W04 | Gmail intake + email triage          | M2        | system           | no |
| W05 | Invitation parser (EVite / Paperless / SignupGenius) | M2 | system | yes (to RSVP) |
| W06 | Chalkboard photo capture             | M2        | parent           | yes |
| W07 | SMS / Telegram write actions (RSVP, task, event) | M2 | parent / kid | yes |
| W08 | Conflict detection + smart alerts    | M3        | system (cron)    | n/a (alert only) |
| W09 | Weekly digest                        | M3        | system (Sun 6pm) | n/a |
| W10 | Parent console — Today + Week        | M4        | parent           | n/a |
| W11 | Grandparent read-only weekly view    | M4        | grandparent      | n/a |
| W12 | Kid SMS / voice intake               | M4        | kid              | reads: no, writes: yes |
| W13 | TeamSnap adapter (sports rosters)    | M5        | system           | n/a |
| W14 | Todoist two-way sync                 | M5        | parent           | yes (writes) |
| W15 | Drive document surfacing             | M5        | system           | n/a |
| W16 | WhatsApp channel                     | M5        | parent / kid     | yes (writes) |
| W17 | Backups + observability              | M5        | system           | n/a |

---

## M0 — Foundation (substrate, no end-user workflow)

This is the work that has to land before any workflow runs end-to-end.

### M0.1 Stack migration (Anthropic → Google Gen AI)

**Why**: Vision specifies Gemini 3.5 Flash + Agent Engine. The scaffold at `../family-center/` uses `@anthropic-ai/sdk`. We unify on Google before building out workflows.

**Touch points**:
- `server/src/ai/chatAgent.ts` — rewrite against `@google/genai` `ai.models.generateContentStream` with function-calling.
- Tool definitions in `server/src/mcp/tools/**` — Zod schemas stay; convert to Gemini's `FunctionDeclaration` shape at registry export time.
- `server/package.json` — drop `@anthropic-ai/sdk`, add `@google/genai`.
- `.env.example` — replace `ANTHROPIC_API_KEY` with `GOOGLE_API_KEY` (or `GOOGLE_APPLICATION_CREDENTIALS` for Vertex/Agent Engine path).
- README + vision references.

**Out of scope here**: full Agent Engine deployment. That comes in M3 when scheduled agents start running. M0.1 just gets the in-process chat agent on Gemini.

**Done when**: existing chat smoke test (a single inbound SMS → tool call → reply) runs against Gemini 3.5 Flash with no Anthropic dependency in the lockfile.

### M0.2 Fix the three init blockers

From the [kanban](kanban.html) "Blocked" column:

1. Generate and commit Drizzle migrations (`server/drizzle/`).
2. Call `startScheduler()` from `server/src/index.ts` after `bootstrap()` resolves.
3. Delete unreferenced `docker/nginx.conf`.

**Done when**: `pnpm db:migrate && docker compose up -d` brings up a clean stack and cron logs show the calendar/weather schedules registered.

### M0.3 Repo identity

Decide canonical project name (`done` vs `family-center`). Vision and kanban both say `done`; codebase says `family-center`. Recommend renaming the workspace to `done` and keeping `family-center` as a historical reference in commit messages.

---

## M1 — The source of truth

**Theme**: A family can ask the system what's happening, and the system already knows because Google Calendar is wired in.

### W01 — Google Calendar bidirectional sync

**User story**: As a parent, I want the system to know everything that's on our shared Google Calendar without me copying anything over, and I want changes I make through done to land back on Google Calendar so the rest of the household sees them.

**Components**:
- OAuth flow per parent (offline access, refresh token storage in `credentials` table, AES-GCM at rest).
- Pull: incremental sync on `*/15 * * * *` cron. `events.list` with `syncToken`. Upsert by `(integration_id, external_id)`.
- Push: `create_event`, `update_event`, `delete_event` tools. Always confirmation-gated for write actions originating from chat.
- Webhook channel for push notifications (Calendar's `watch` endpoint) — eliminates polling lag once a household scales past ~50 events/week.

**Agents involved**: orchestrator (Gemini Flash) routes events; no specialist required.

**Verification**:
1. Connect a real Google account via OAuth.
2. Add an event in Google Calendar → within 15 min, row appears in `events` table.
3. From chat: "Create event 'dentist' Tuesday 4pm" → confirmation prompt → YES → event appears in Google Calendar.
4. Restart compose stack → tokens decrypt → sync resumes.

### W02 — Family identity & channel allowlist

**User story**: As a parent, I want to register each family member once with their phone number, Telegram ID, and (optionally) a kid-friendly nickname, so the system knows whose schedule a message belongs to.

**Components**:
- `family_members` table (already in schema).
- `member_channels` mapping `(channel, external_id) → family_member_id`.
- Settings UI page for parents to add/revoke channel identities.
- Unmapped inbound messages get a single bounce reply: *"I don't know who this is. A parent can add you in Settings."*

**Agents**: none. Pure CRUD + middleware.

**Verification**: a phone number not in `member_channels` texts the system → receives bounce → row in `auth_audit` log. A parent adds the row in Settings → next text routes successfully.

### W03 — Conversational query (read-only)

**User story**: As any family member, I want to text or message "what's on tomorrow?" or "when's Eva's next game?" and get a useful plain-English answer.

**Components**:
- Read tool registry: `list_events`, `get_today`, `get_kid_schedule`, `find_conflicts`, `get_weather`.
- Chat agent: load last 6 turns from Redis, build Gemini Flash messages with `tools` parameter, stream response back to the channel.
- No confirmation needed — reads are free.

**Agents**: orchestrator with read-only tool surface.

**Verification**: parent texts "what does Owen have Saturday?" → reply within 8 seconds → reply correctly references Owen's actual Saturday events. Latency p95 under 12 sec on a warm path.

---

## M2 — Inputs that converge

**Theme**: Other systems start feeding the calendar. The chalkboard, the email inbox, the party invitation, the SMS — all of them become inputs that propose changes, which a parent confirms.

### W04 — Gmail intake + email triage

**User story**: As a parent, I want the system to watch the family Gmail for school, sports, and event emails and tell me which ones I need to act on.

**Components**:
- Gmail adapter: pull last 30 days of message metadata + plaintext bodies into `email_messages`. Idempotent on `gmail_message_id`.
- Triage subagent (Gemini Flash): classify each new email into `{actionable, FYI, ignore}` with a one-sentence reason. Writes to `inbox_items`.
- Sender allowlist for senders we always promote to actionable (school domain, TeamSnap, EVite, Paperless Post, SignupGenius).

**Agents**: triage subagent. Narrow tool surface: read `email_messages`, write `inbox_items`.

**Verification**: a real EVite + a real school newsletter both land in Gmail → triage subagent labels the EVite "actionable" and the newsletter "FYI" within 5 min.

### W05 — Invitation parser

**User story**: As a parent, I want an EVite or Paperless Post email to automatically appear in my Inbox as a structured invitation with the date, host, RSVP link, and a suggested RSVP I can confirm with one tap.

**Components**:
- Email-derived adapter: consumes `email_messages` rows from W04 where sender matches an invitation pattern.
- Invitation parser subagent (Gemini Flash structured output): extracts `{host, eventTitle, date, time, location, rsvpUrl, kidsInvited[]}` → writes `invitations`.
- RSVP suggestion: based on conflict check against current Calendar, agent proposes `yes / no / maybe` with rationale.

**Agents**: invitation parser subagent. Confirmation required to submit RSVP.

**Verification**: send a fixture EVite to the test Gmail → within one sync cycle, `invitations` row exists with parsed fields → Inbox UI shows the card → parent taps "Confirm RSVP yes" → system either follows the rsvpUrl or sends an email reply (depending on host system).

### W06 — Chalkboard photo capture

**User story**: As a parent, I want to take a picture of the chalkboard calendar with my phone, send it to the system over SMS, and have everything written on it appear (with my confirmation) in Google Calendar.

**Components**:
- Inbound multimedia message handler (MMS / Telegram photo) → store image, enqueue parse job.
- Chalkboard OCR subagent (Gemini Flash multimodal): grid detection (week/month structure), per-cell handwriting OCR, classify each entry into `{event, reminder, grocery, menu}`.
- Reconciliation step: for each extracted event, check if a matching event already exists in Calendar. Surface only the deltas: *new on chalkboard*, *changed time*, *missing from chalkboard*.
- Per-delta confirmation: "Add Eva piano Tuesday 5pm? Reply YES, or send a number 1–6 to fix the time."

**Agents**: chalkboard OCR subagent (multimodal) + reconciler subagent. Heavy confirmation gating.

**Verification**: photo of the [actual chalkboard](assets/chalkboard.jpg) sent over MMS → within 30 seconds parent receives a numbered list of detected entries → parent confirms or edits → Calendar updates reflect only the confirmed deltas.

### W07 — SMS / Telegram write actions

**User story**: As a parent, I want to text the system "RSVP yes for Owen to the Smith party" or "add pick up cleats to my list" and have it confirm and execute.

**Components**:
- Write tool surface: `rsvp_event`, `add_task`, `create_calendar_event`, `snooze_alert`.
- Confirmation flow: every write tool is `requires_confirmation: true` → system replies with the proposed action and "Reply YES to confirm" → 5-min TTL row in `pending_confirmations`.
- Channel chunking: SMS replies chunked at 1500 chars; Telegram natively handles longer.

**Agents**: orchestrator with read + write tools. Confirmation gate enforced before any write executes.

**Verification**: parent texts "RSVP yes for Owen to Taylor's party" → reply: "Confirm: RSVP yes for Owen to Taylor's party on Saturday June 7? Reply YES." → YES → action runs → reply: "Done." Audit row in `chat_turns` shows tool_use + tool_result with confirmation timestamp.

---

## M3 — Proactive intelligence

**Theme**: The system stops waiting to be asked.

### W08 — Conflict detection + smart alerts

**User story**: As a parent, I want the system to tell me — before it becomes a problem — when two of my kids have overlapping practices, when travel time between two events is too tight, or when an RSVP deadline is in 24 hours.

**Components**:
- Deterministic conflict detector: SQL pass over `events` table for overlapping intervals per parent or per kid. Runs on every sync cycle.
- LLM soft-alert subagent (Gemini Flash): runs hourly; looks at the next 72 hours; produces narrative alerts ("tight travel time", "RSVP deadline tomorrow", "dinner-hour scheduling").
- Alert delivery: parent's preferred channel (SMS / Telegram / email).

**Agents**: soft-alert subagent. Reads `events`, `tasks`, `invitations`. Writes `alerts`.

**Verification**: seed two overlapping events for the same parent → within next cron cycle, `alerts` row exists and parent receives the alert on their preferred channel. Snoozing an alert via chat (W07 `snooze_alert`) prevents repeat delivery for the snooze window.

### W09 — Weekly digest

**User story**: As a parent, I want a Sunday evening digest of the upcoming week with kids' events, RSVPs due, weather, and anything the system isn't sure about. As a grandparent, I want the same digest as a text on Sunday morning.

**Components**:
- Sunday 6pm cron (parents) + Sunday 9am cron (grandparents).
- Digest agent (Gemini Pro or Flash, prompt-cached household roster): markdown grouped by day and by kid.
- Distribution: per-parent preferred channel; grandparents get an SMS link to the read-only week view.

**Agents**: digest writer subagent.

**Verification**: on Sunday at the cron time, each parent gets a digest in their preferred channel. Each grandparent gets a text with a one-click link to W11.

### W10 (foundation continuation) — Memory bank

**User story**: The system should remember "Owen plays the trumpet, Eva is allergic to peanuts, grandma always drives Tuesdays" without being told twice.

**Components**:
- Agent Engine Memory Bank (managed) or local equivalent: persists household facts across sessions.
- Memory keeper subagent: when a parent confirms a piece of family context, the keeper writes it.
- All other agents read memory at the start of any run.

**Agents**: memory keeper. Tools: `remember_fact`, `forget_fact`, `recall(query)`.

**Verification**: parent says in chat "Grandma drives on Tuesdays" → memory keeper writes the fact → next time scheduling logic runs for a Tuesday event, the alert references grandma as transport. (Not a UI feature — it's how every other subagent gets smarter.)

---

## M4 — Multi-generational interfaces

**Theme**: One household, three interfaces, same data.

### W10 — Parent console (Today + Week)

**User story**: As a parent, I want a single web page that shows today and the upcoming week color-coded by family member, with quick actions for the items I haven't dealt with.

**Components**:
- Web routes: `/today`, `/week`, `/inbox`, `/alerts`.
- Auth: household passphrase (already implemented).
- Tanstack Query against `/api/events/*`, `/api/inbox/*`, `/api/alerts/*`.

**Verification**: parent logs in → Today view loads in under 2 sec on a warm cache → events render grouped by member with member color → inbox count badge accurate.

### W11 — Grandparent read-only weekly view

**User story**: As a grandparent, I want to open a link from my phone home screen and see the grandkids' week. No login. Large type.

**Components**:
- Public route `/share/:token` — token-scoped, read-only, no household passphrase required.
- Token issued from Settings; can be revoked.
- Large-type, no-interaction view: day → kid → event lines.
- Optional Sunday morning SMS with the link.

**Verification**: parent issues a share token for grandma → grandma opens the link → sees the week → revokes the token → next open shows "this link has expired."

### W12 — Kid SMS / voice intake

**User story**: As a kid, I want to text the family number "what am I doing tomorrow?" and get an answer, and I want to leave a voice memo that gets turned into a reminder.

**Components**:
- Kids are allowlisted in `member_channels` like any other identity.
- Read-only by default for kids; writes (e.g. "add cleats to my list") still go through parent confirmation if a household policy flag is set.
- Voice memo: Twilio MMS / Telegram voice → Whisper-equivalent (or Gemini Flash audio) transcription → intent extraction → action.

**Verification**: kid's number texts "what's tomorrow" → reply within 8 sec. Kid sends a 10-sec voice memo "remind me to bring my project Friday" → confirmation prompt to the parent if policy is "kid writes need parent OK" → reminder created.

---

## M5 — Ecosystem expansion

**Theme**: Cover the remaining systems families actually use, without becoming bloated.

### W13 — TeamSnap adapter
Sync sports rosters and schedules per kid. OAuth or API key. Maps team → kid via a Settings UI flow.

### W14 — Todoist two-way sync
Replaces the in-house `tasks` table as the backing store for task tools. Two-way sync every 10 min. Tasks created via chat appear in Todoist.

### W15 — Drive document surfacing
School folders → `documents` table. Tool `find_document(query)` (e.g. "find the field trip permission slip").

### W16 — WhatsApp channel
Third `ChannelAdapter` via Twilio Sandbox or 360dialog. Reuses dispatcher + chat agent — no new agent code.

### W17 — Backups + observability
Nightly SQLite dump, Pino structured logs, `/health` and `/metrics`. LLM cost dashboard at `/usage`.

---

## Cross-cutting concerns

These touch every workflow and are owned by no single milestone.

### Agent runtime

In M0.1 the chat agent runs in-process. In M3 (when proactive cron agents start running) we move at least the cron-fired agents to **Gemini Enterprise Agent Engine** so they can:
- Be deployed and scaled independently from the API process.
- Persist Sessions per household.
- Use Memory Bank as the long-term store.

Open question: do we move the chat agent to Agent Engine too, or keep it in-process to minimize latency? Default plan: cron agents on Agent Engine, chat agent stays in-process behind a thin SDK call.

### Confirmation policy

Every workflow that writes to the world must pass through human confirmation. Three patterns:
1. **Reply YES** (5-min TTL `pending_confirmations` row) — used in chat.
2. **One-tap confirm** in the parent console — used for inbox items, RSVP suggestions.
3. **Per-delta confirm** for batch operations (chalkboard import) — used in W06.

Reads never require confirmation. Sensitive reads (e.g. `searchInbox` over Gmail bodies) are scoped to the requesting family member where possible.

### Open-source model

- **License**: TBD (lean MIT for max adoption; AGPL if we want to keep hosted commercial forks contributing back).
- **Distribution**: Docker Compose stack. One `docker compose up -d` to run the whole household.
- **Customization**: agents, prompts, schema, tool registry — all in-repo, all readable, all editable.
- **Telemetry**: opt-in. Default off. No outbound calls except to the Google AI endpoints the user explicitly configures.

---

## Status snapshot (2026-05-23)

- **M0 substrate**: ~85% — scaffold exists, three blockers + stack migration remain.
- **M1**: not started end-to-end; some pieces (OAuth, calendar adapter shape) scaffolded but Anthropic-bound.
- **M2 / M3 / M4 / M5**: not started.

The kanban at [`kanban.html`](kanban.html) is the live view of where individual streams sit. This roadmap should be updated whenever a workflow milestone shifts.
