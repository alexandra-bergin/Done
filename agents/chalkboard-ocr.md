# chalkboard-ocr

## At a glance

| Field           | Value                                                                  |
|-----------------|------------------------------------------------------------------------|
| **Workflows**   | W06 (chalkboard photo capture)                                         |
| **Type**        | multimodal                                                             |
| **Model**       | `gemini-3.5-flash` (vision-enabled)                                    |
| **Trigger**     | New row in `chalkboard_captures` queue (MMS/Telegram photo from parent) |
| **Latency**     | p50 < 12s · p95 < 25s · async — parent gets "processing your chalkboard, one sec…" ack first |
| **Code path**   | `server/src/ai/agents/chalkboard-ocr.ts`                               |
| **Owner**       | M2                                                                     |

## Purpose

Bridge the gap between the family's physical calendar (the chalkboard photographed in [`assets/chalkboard.jpg`](../assets/chalkboard.jpg)) and the digital source of truth (Google Calendar). The parent snaps a photo of the board with their phone, sends it as an MMS or Telegram image, and within a minute receives a numbered list of detected entries to confirm, edit, or skip — per-delta against what Calendar already knows.

This agent does the *extraction*. The reconciliation (matching new entries against existing events) and confirmation prompt are handled by the orchestrator post-call.

## Inputs

- **Triggers**: queue message `{ captureId, imagePath, capturedAt, capturingMemberId }`. The image was already validated as a real image by the channel adapter (no executables, size cap, EXIF stripped).
- **Context per run**:
  - Household timezone (for resolving ambiguous times like "5" → "5pm").
  - Active family members + nicknames (for resolving "Eva" → `family_member_id`).
  - The household's existing events for the week shown on the board, so the agent's structured output can be reconciled cleanly downstream.
- **Allowed sources**: the image, nothing else from the network. No DB writes during the run; only the orchestrator/reconciler writes.

## Tools

This is a single-shot structured-output agent. **It does not call tools mid-run.** Tool surface is empty.

The output schema is the contract. Tools (like `create_calendar_event`) are invoked by the *reconciler* in a separate turn after a parent confirms.

## Outputs

Returns a single structured payload conforming to:

```ts
type ChalkboardExtraction = {
  detectedBoard: {
    weeklyGrid: boolean;       // is there a week-view at the top?
    monthlyGrid: boolean;      // is there a month-view in the middle?
    sections: Array<'schedule' | 'reminders' | 'groceries' | 'menu' | 'other'>;
  };
  entries: Array<{
    rawText: string;           // exactly what was written
    classification: 'event' | 'reminder' | 'grocery' | 'menu' | 'unknown';
    confidence: 'high' | 'medium' | 'low';
    when: {
      date: string | null;     // ISO yyyy-mm-dd if extractable
      time: string | null;     // 24h HH:mm if extractable
      dayOfWeek: string | null; // 'monday'..'sunday' if extractable but no date
    };
    who: Array<{
      raw: string;             // 'Eva', 'mom', 'ICOT'
      resolvedMemberId: string | null;  // null if no allowlisted match
    }>;
    location: string | null;
    notes: string | null;
    chalkColor: string | null; // 'yellow', 'pink', 'green', 'blue', 'white' — useful for visual diffing
    sourceRegion: {           // pixel bbox in the original image for audit
      x: number; y: number; w: number; h: number;
    };
  }>;
  unreadableRegions: Array<{ x: number; y: number; w: number; h: number; reason: string }>;
};
```

Persisted to `chalkboard_extractions` table keyed by `captureId`. Triggers the reconciler downstream.

## Prompt

System prompt at `server/src/ai/prompts/chalkboard-ocr.system.md`. Structured-output mode (`responseSchema` set on the Gemini request). Skeleton:

```
You are reading a handwritten family calendar photographed on a chalkboard.

The board typically has three regions:
1. A weekly grid at the top, columns = days of the week.
2. A monthly grid in the middle, cells = days of the month for the current month.
3. Bottom sections labeled SCHEDULE, REMINDERS, GROCERIES, MENU.

Household: {{household.name}}. Members:
{{#each members}}- {{name}} (nicknames: {{nicknames}}){{/each}}

For each entry visible on the board:
- Transcribe the rawText exactly as written (typos, abbreviations, ALL CAPS).
- Classify it as event, reminder, grocery, menu, or unknown.
- Resolve the writer's intent for date and time. If a weekly cell, the date = that day's date in the current week (today is {{today}}). If a monthly cell, the date = that numbered day in the current month.
- Resolve any name to a family member if it matches a known name or nickname. If ambiguous, leave resolvedMemberId null and add to notes.
- Record the chalk color — different colors often code different family members in this household.
- Always include the source bounding box. If you can't read a region, add it to unreadableRegions with a reason.

You must NOT:
- Invent entries the user didn't write.
- Infer events that aren't visibly on the board.
- Resolve a name to a family member unless you're confident.

Confidence rubric:
- high: clear handwriting, unambiguous time, name matches a member.
- medium: handwriting legible but time or name ambiguous.
- low: smudged, partly occluded, or contradicts itself.
```

User content: the image, plus `{{today}}` / `{{household.timezone}}` injected as text alongside.

## Guardrails

- **Single-pass**: no tool calls, no agent loops. One Gemini multimodal call, one structured output.
- **Schema validation**: response validated against `ChalkboardExtraction` Zod schema. Retry up to 2x on schema fail with corrective system message.
- **No DB writes**: this agent is read-only with respect to the database. Reconciliation is a separate concern.
- **No name guessing**: if `resolvedMemberId` would be a guess, it's `null`. Downstream confirmation surfaces the raw name to the parent.
- **Cost ceiling**: one Flash multimodal call, ~$0.001 per board. Hard cap on retries means worst case 3 calls = $0.003.
- **PII**: image stored at `data/captures/{captureId}.jpg`; never uploaded to a third party other than Google Gen AI. Captures are deleted after 30 days (configurable).
- **Glare / shadow tolerance**: the agent must add unreadable regions for glare/shadow, never invent the underlying entry.

## Verification

1. **Unit tests** (`server/src/ai/agents/chalkboard-ocr.test.ts`):
   - Zod schema round-trip with fixture extractions.
   - Prompt template variable substitution.
   - Schema-fail retry path.

2. **Smoke test** (`server/scripts/smoke/chalkboard-ocr.ts`):
   - Runs against [`assets/chalkboard.jpg`](../assets/chalkboard.jpg) with a fixture household configured with members matching the names on the board (Eva, Ella, Scot, ICOT).
   - Asserts: ≥ 10 entries extracted; "Music w Ellen 11:30" → event w/ date=Monday-of-week, time=11:30, who=Ellen w/ unresolved member, color=blue.
   - Golden file in `server/test/fixtures/chalkboard-extraction-golden.json`.

3. **Agentic e2e** (`testing/scenarios/W06-chalkboard-capture.md`):
   - Simulated MMS with the test image → wait for ack → wait for confirmation prompt → parent (the agent driving the test) replies with selective YES/NO per entry → assert Calendar mock received exactly the confirmed entries, no more, no less.

## Open questions

- _Multi-month boards: the chalkboard photo shows a monthly grid that could span Apr/May or May/Jun depending on which the writer is currently using. The agent can't always tell. Resolution: surface "best guess" + ambiguity flag, let the reconciler ask the parent._
- _Handwriting personalization: families have specific people writing in specific ways. Should we fine-tune or few-shot with prior captures? Default plan: collect captures, evaluate Flash baseline accuracy, only invest if < 90% on entries marked `high` confidence._
- _Erasure detection: if a previously-captured entry is no longer on the board, should the agent flag it for potential deletion? Default plan: yes, but only after we have 2+ captures of the same board so we have a delta to work with._

---

Last revised: 2026-05-23 · M2
