# <agent-id>

> Copy this file to `<kebab-case-name>.md` and fill in every section.
> Delete this banner block when done.

## At a glance

| Field           | Value                                             |
|-----------------|---------------------------------------------------|
| **Workflows**   | `W##`, `W##` — list every roadmap workflow this agent participates in |
| **Type**        | `chat-facing` / `classifier` / `extractor` / `multimodal` / `scheduled` / `persistent` |
| **Model**       | e.g. `gemini-3.5-flash` (or `gemini-3.5-flash-multimodal`, `gemini-3.5-pro` if justified) |
| **Trigger**     | What causes this agent to run? (inbound ChatTurn, cron expression, queue message, etc.) |
| **Latency**     | p50 / p95 budget. Be specific.                    |
| **Code path**   | `server/src/ai/agents/<name>.ts` (once built)     |
| **Owner**       | Workflow milestone (e.g. M2)                      |

## Purpose

One paragraph. What does this agent do that no other agent does? What problem in the household goes away when this agent is healthy?

## Inputs

- **Triggers**: exact mechanism that causes a run. If queue-based, name the queue and the message shape.
- **Context**: what data the agent reads at the start of a run (DB tables, memory keys, recent turns).
- **Allowed sources**: explicit list. Anything not on this list is out of scope.

## Tools

The tools available to this agent. Each tool is a Zod schema + a handler in `server/src/mcp/tools/`. Both reads and writes here, with confirmation requirements noted.

| Tool name          | Read/Write | Confirmation? | Notes                          |
|--------------------|------------|---------------|--------------------------------|
| `<tool_name>`      | read       | no            | what it does in one sentence   |
| `<tool_name>`      | write      | yes           | who confirms and how           |

## Outputs

What the agent writes when it's done.

- **DB writes**: which tables, which columns.
- **Channel sends**: which channels, which message shapes.
- **Memory writes**: what facts get committed to Memory Bank (if `persistent` type).
- **Return value**: the structured shape returned to the caller (orchestrator, scheduler, queue worker).

## Prompt

The system prompt (or pointer to where it lives in code). For agents using structured-output mode, include the response schema.

```
You are <…>. Your job is to <…>.

You must:
- <constraint>
- <constraint>

You must not:
- <anti-behavior>

Inputs you'll receive: <…>
Output format: <…>
```

If the prompt is templated (Mustache, JS template literal), document the template variables and their sources.

## Guardrails

Specific behaviors this agent should not exhibit and how the runtime enforces them.

- **Confirmation enforcement**: agent cannot bypass `requires_confirmation`. Enforced at registry level.
- **Tool surface**: agent has access only to tools listed above. Enforced by per-agent tool filtering in the orchestrator.
- **Output validation**: structured outputs validated against schema; on schema fail, retry with corrected prompt, max 2 retries.
- **Cost ceiling**: max tokens per run, max tool hops, max runtime in seconds.
- **PII handling**: what the agent is and isn't allowed to log.

## Verification

How we know this agent is working. Three layers.

1. **Unit tests**: name the test file. Verify prompt construction, schema validation, tool filtering.
2. **Smoke test**: a `server/scripts/smoke/<name>.ts` script that runs the agent against a fixture and asserts the structured output.
3. **Agentic e2e**: which scenarios under `testing/scenarios/` exercise this agent end-to-end. Reference scenario file names.

## Open questions

Anything unresolved. Bullet list. When resolved, move to the relevant section above and delete the bullet.

- _e.g. should this agent share Memory Bank with `digest-writer`?_

---

Last revised: YYYY-MM-DD · M? (which milestone is this agent's owning milestone)
