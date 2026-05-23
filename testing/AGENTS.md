# testing/AGENTS.md

> Agentic browser e2e testing framework for done.
> Read [top-level `AGENTS.md`](../AGENTS.md) first for project context.

## Philosophy

done ships behaviors, not pages. A workflow like "chalkboard photo → confirmed events on Google Calendar" passes through SMS, a queue, a multimodal model, a reconciler, a confirmation prompt, and a Calendar API call before the parent sees the result. Selector-based UI tests can't tell you whether that whole path works. **An agent driving a real browser, watching for the user-visible outcome, can.**

The framework is layered. Each layer covers what the layer above can't:

```
┌─────────────────────────────────────────────────────────────┐
│  layer 3 · agentic browser e2e                              │  ← this doc
│  Gemini Flash + Playwright, scenario-driven                 │
│  validates workflow-level user journeys                     │
├─────────────────────────────────────────────────────────────┤
│  layer 2 · smoke tests                                      │
│  scripts under server/scripts/smoke/                        │
│  validate real integrations against sandbox accounts        │
├─────────────────────────────────────────────────────────────┤
│  layer 1 · unit + contract tests                            │
│  vitest, per-package                                        │
│  validate pure functions, schemas, prompt assembly          │
└─────────────────────────────────────────────────────────────┘
```

This doc covers **layer 3**. The other layers are conventional and live alongside their code.

## Why agentic, not script-only

A traditional Playwright test:

```ts
await page.goto('/login');
await page.fill('input[name=passphrase]', 'test');
await page.click('button[type=submit]');
await expect(page).toHaveURL('/today');
```

This breaks the day a designer renames a CSS class. It says nothing about whether the user can actually do the workflow — only whether the specific path-of-clicks the author imagined still works.

An agentic test:

```markdown
## Scenario: parent logs in and confirms an RSVP
A parent with passphrase "test" should be able to log in, find a pending
invitation for "Taylor's birthday party", and RSVP yes for Eva.

## Verify
- After confirmation, Eva's name appears on the event card.
- The mock Google Calendar received exactly one event-create call.
```

The agent figures out the clicks. If the designer renames a class, the agent still finds the button. If the parent's flow needs to change (the invitation now lives on a different page), the agent adapts — and that adaptation itself becomes the signal: the test still passed, but the trace shows the agent took 3 extra steps. That diff is the regression alert.

## Stack

| Layer        | Choice                                | Why                                          |
|--------------|---------------------------------------|----------------------------------------------|
| Browser      | **Playwright** (Chromium headless)   | Mature, fast, deterministic primitives.      |
| Agent brain  | **Gemini 3.5 Flash** (vision)        | Reads the page as text + screenshot; matches our stack. |
| Agent harness | **Stagehand-style** (in-house)       | Thin wrapper exposing `act`, `observe`, `extract`, `screenshot` tools to Gemini. Forkable, no SDK lock-in. |
| Scenarios    | Markdown files w/ frontmatter        | Diffable, reviewable, runnable.              |
| Fixtures     | seeded SQLite + mocked external APIs (Google Calendar, Twilio, Telegram) | Tests run hermetically, no flake from upstream. |
| Verifier     | second Gemini call w/ trace          | Reads the agent's action trace + final state, returns pass/fail with reasoning. |
| Reports      | self-contained HTML per run          | Screenshots + reasoning trace + verdict embedded; archive-friendly. |

We do **not** use a third-party hosted runner (Browserbase, Stagehand SaaS) — done is self-hosted, so are its tests.

## Layout

```
testing/
├── AGENTS.md                  ← this doc
├── runner/                    ← TypeScript runner that drives Playwright + Gemini
│   ├── index.ts               ← CLI entry: `pnpm test:e2e`
│   ├── agent.ts               ← the test agent: tools, loop, output schema
│   ├── verifier.ts            ← post-run verdict agent
│   ├── fixtures.ts            ← seed DB, start mock servers
│   └── report.ts              ← HTML report writer
├── scenarios/                 ← one .md per scenario
│   ├── W03-conversational-query.md
│   ├── W06-chalkboard-capture.md
│   ├── W07-write-actions.md
│   └── ...
├── fixtures/                  ← seed data + mock responses
│   ├── households/            ← seed household JSON
│   ├── google-calendar/       ← request → response fixtures
│   ├── gmail/                 ← message fixtures
│   └── twilio/                ← webhook fixtures
└── reports/                   ← gitignored; HTML run output
```

## The scenario format

Every scenario is a markdown file with frontmatter and four required sections.

```markdown
---
id: W07-write-actions
workflows: [W07]
agents_involved: [orchestrator]
fixtures: [household-smith, calendar-empty, twilio-mock]
expected_duration_sec: 60
tags: [smoke, m2]
---

## Scenario
A parent with passphrase "test" texts the system "RSVP yes for Eva to
Taylor's party". The system replies with a confirmation prompt. The
parent replies "YES". The system completes the RSVP.

## Setup
- A pending invitation exists for "Taylor's birthday party" from
  invitations.fixture#taylor-party with Eva listed as invited.
- The household's preferred channel is SMS via the Twilio mock.

## Goal
Drive the parent's browser as a fallback (when SMS isn't a channel the
runner controls): open /inbox, find Taylor's party, RSVP yes for Eva,
and verify the confirmation flow on the page.

## Verify
- The invitation card for "Taylor's party" shows "Eva: yes" after the flow.
- The mock Google Calendar API received exactly one POST to /events with
  the party's date and Eva's family_member_id in attendees.
- An audit row exists in chat_turns with tool_name=rsvp_event and a
  confirmation_at timestamp.
- No console errors during the flow.
```

### Frontmatter fields

| Field                  | Type     | Required | Meaning                                                                 |
|------------------------|----------|----------|-------------------------------------------------------------------------|
| `id`                   | string   | yes      | Stable identifier. Matches the file name without extension.             |
| `workflows`            | string[] | yes      | `W##` IDs from ROADMAP.md. Tests can cover multiple.                    |
| `agents_involved`      | string[] | yes      | Names matching files in `agents/`. Used for coverage tracking.          |
| `fixtures`             | string[] | yes      | Names of fixture bundles to load before the run.                        |
| `expected_duration_sec`| number   | yes      | Hard timeout. Run is killed if exceeded.                                |
| `tags`                 | string[] | no       | Free-form. Conventional tags: `smoke`, `m1`..`m5`, `flaky`, `slow`.     |

### Body sections

- **Scenario** — what's happening, in human language. The test agent reads this.
- **Setup** — preconditions; the runner asserts these before handing off to the agent.
- **Goal** — what the agent should accomplish. Can be terse; the agent has scenario context too.
- **Verify** — what the verifier checks. Side-effects, UI state, audit rows. **This is the actual assertion.**

## How a run works

```
┌─────────────────────────────────────────────────────────────────┐
│  pnpm test:e2e [--scenario W07] [--tag m2] [--headed]           │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
  ┌───────────────────────────────────────────────────────────┐
  │  fixtures.ts: load household, seed SQLite, start mocks    │
  └───────────────────────────────────────────────────────────┘
                              │
                              ▼
  ┌───────────────────────────────────────────────────────────┐
  │  Playwright: launch browser, fresh context                │
  └───────────────────────────────────────────────────────────┘
                              │
                              ▼
  ┌───────────────────────────────────────────────────────────┐
  │  agent.ts: Gemini Flash loop                              │
  │  tools: act, observe, extract, screenshot, navigate,      │
  │         wait_for, read_dom, read_console                  │
  │  records: every tool call + result → trace               │
  └───────────────────────────────────────────────────────────┘
                              │
                              ▼
  ┌───────────────────────────────────────────────────────────┐
  │  verifier.ts: second Gemini Flash call                    │
  │  inputs: scenario.verify section + trace + final DB state │
  │  output: { passed: bool, reasoning: string, evidence: [] }│
  └───────────────────────────────────────────────────────────┘
                              │
                              ▼
  ┌───────────────────────────────────────────────────────────┐
  │  report.ts: write testing/reports/<id>-<timestamp>.html   │
  │  embedded: screenshots, action trace, verifier reasoning  │
  └───────────────────────────────────────────────────────────┘
```

## The agent tool surface

A narrow, deliberate set of browser actions. Adding tools is a serious change; they get more powerful, but the agent gets harder to reason about.

```ts
type BrowserTools = {
  // Navigation
  navigate: (url: string) => Promise<{ status: number }>;

  // Acting on the page
  act: (instruction: string) => Promise<{ summary: string }>;
    // e.g. act("click the Confirm button on the Taylor's party card")
    // Internally: take a screenshot + DOM snapshot, ask Gemini Flash
    // to emit a selector, execute via Playwright. If no match, return
    // the failure verbatim — don't auto-retry blindly.

  // Reading state
  observe: () => Promise<{ visible_text: string; interactive_elements: Array<{role: string; text: string; selector: string}> }>;
  extract: (instruction: string) => Promise<{ value: unknown }>;
    // e.g. extract("the date on the Taylor's party card")
    // Returns structured JSON. Useful for verifier.
  read_console: () => Promise<Array<{ level: string; text: string; ts: number }>>;
  read_dom: (selector?: string) => Promise<string>;

  // Visual
  screenshot: (opts?: { fullPage?: boolean }) => Promise<{ path: string }>;

  // Waiting
  wait_for: (instruction: string, timeoutMs?: number) => Promise<{ found: boolean }>;
    // e.g. wait_for("the page to show 'Eva: yes' on Taylor's party")
};
```

**Anti-patterns we explicitly disallow at the tool level**:

- No `evaluate(js)` — too easy for the agent to ad-hoc its way around a real bug.
- No direct DB read tools — that's the verifier's job, post-run, not the agent's job during execution.
- No `sleep(ms)` — use `wait_for(instruction)` instead. Sleeps cause flake.

## Fixtures

Each fixture bundle is a directory:

```
testing/fixtures/household-smith/
├── household.json         ← members, channels, integration rows
├── events.seed.sql        ← starting calendar state
├── invitations.seed.sql   ← pending invitations
└── mocks.yaml             ← which mock servers to start, with what fixtures
```

Mocks are tiny standalone servers (`mock-google-calendar/`, `mock-twilio/`, `mock-telegram/`) that:

- Listen on configurable ports.
- Return fixture responses for matched request shapes.
- **Record every request** to a per-run trace file the verifier consumes.

When the verifier asserts "Google Calendar received exactly one event-create call", it's reading that recorded trace.

## The verifier

Second Gemini Flash call, structured output, runs after the test agent finishes. Receives:

1. The scenario's `## Verify` section, verbatim.
2. The complete action trace from the test agent.
3. Final DB state diff (what changed in SQLite during the run).
4. Recorded mock-server requests.
5. Final screenshot.

Returns:

```ts
type Verdict = {
  passed: boolean;
  reasoning: string;       // 1-3 sentences
  evidence: Array<{
    claim: string;         // e.g. "Mock Calendar received one POST to /events"
    supported_by: string;  // pointer into trace / DB diff / mock log
    sufficient: boolean;
  }>;
  needs_human_review: boolean;  // edge-case escape hatch
};
```

`needs_human_review` triggers a yellow status in CI rather than red, and the report links the relevant trace artifacts for a human to glance at.

## Determinism + drift detection

LLM-driven tests are non-deterministic by definition. We manage that two ways:

1. **Snapshot the action trace** on first successful pass. Subsequent runs are compared against the snapshot. The trace itself is a noisy diff target; instead we hash a normalized form (tool sequence, not exact arguments). A normalized-hash change is a *signal*, not a failure — it gets surfaced in the report so a human can decide if the UI drift is expected.

2. **Temperature 0 for the test agent and verifier**, with `top_k: 1`. Cuts most run-to-run variance.

Repeated `flaky` tag → quarantine list → must be either fixed or deleted within a sprint. Quarantined tests don't gate merges.

## CI integration

- `pnpm test:e2e` is the entry point. CI runs it after `pnpm test` (layer 1) and `pnpm test:smoke` (layer 2).
- Parallelism: scenarios run in their own Playwright contexts. Workers configurable; default 4.
- Reports: uploaded as CI artifacts. PR comments include the verifier verdict per scenario + a link to the HTML report.
- Cost: each scenario is ~5–15 Gemini Flash calls (agent loop + verifier). Budget alert if total run cost exceeds $5.

## Adding a new scenario

1. Identify the workflow (`W##`) being tested. If no workflow matches, write the workflow into ROADMAP.md first.
2. `cp testing/scenarios/_template.md testing/scenarios/W##-short-name.md`.
3. Fill out frontmatter and the four sections.
4. Identify the fixtures you need. If a fixture doesn't exist, add it under `testing/fixtures/`.
5. Run locally: `pnpm test:e2e --scenario W##-short-name --headed` (watch the agent work).
6. Iterate on the scenario language until the agent + verifier both behave reliably.
7. PR: include the scenario file, fixture additions, and a screenshot of the passing report.

## When to write a scenario vs. a unit test

| Question                                       | Where it lives                |
|------------------------------------------------|-------------------------------|
| Does this pure function return the right shape? | Unit test (layer 1)          |
| Does this prompt assemble the right string?    | Unit test (layer 1)           |
| Does this real Gmail account sync correctly?   | Smoke test (layer 2)          |
| Can a parent walk the workflow end-to-end and see the right outcome? | Scenario (layer 3) |
| Is this UI flow accessible on a phone-sized viewport? | Scenario (layer 3, w/ viewport setup) |

Default to lower layers when possible. Scenarios are expensive and slower. Keep scenarios for behaviors that *require* the whole stack to validate.

## Open questions

- _Visual regression: should we snapshot screenshots for visual diffing in addition to the verifier? Decision pending — the verifier covers most user-visible regressions, but a logo-flip-on-wrong-page bug might slip past it._
- _Authenticated sessions across scenarios: we currently re-login per scenario. Fast enough for now, but if we hit 100+ scenarios we may need a shared auth fixture._
- _Mobile flows: kid SMS doesn't involve a browser. We'll need a separate scenario type for chat-only flows (driven against the Twilio mock + the chat dispatcher API). Probably arrives in M4._

---

Last revised: 2026-05-23 · M0 (framework spec'd, not yet built)
