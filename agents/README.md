# agents/

One markdown file per subagent in the swarm. Each file specifies an agent's purpose, model, tools, prompt, and verification contract.

This directory is documentation, not code. The runtime definitions live in `server/src/ai/agents/` when the code lands. The doc and the code must stay in sync — the doc is the contract; the code is the implementation.

## Naming convention

- File names are kebab-case: `chalkboard-ocr.md`, `email-triage.md`, `digest-writer.md`.
- The name appears verbatim as the agent's identifier in code (`registerAgent('chalkboard-ocr', ...)`) and in logs.
- File names match the agent's runtime ID. **Renaming an agent means renaming the file in the same commit.**

## Index

| Agent ID            | Doc                                  | Type        | Workflows  | Status   |
|---------------------|--------------------------------------|-------------|------------|----------|
| `orchestrator`      | [orchestrator.md](orchestrator.md)   | chat-facing | W03, W07, W12 | spec'd   |
| `chalkboard-ocr`    | [chalkboard-ocr.md](chalkboard-ocr.md) | multimodal | W06        | spec'd   |
| `email-triage`      | _todo_                               | classifier  | W04        | planned  |
| `invitation-parser` | _todo_                               | extractor   | W05        | planned  |
| `conflict-detector` | _todo_                               | scheduled   | W08        | planned  |
| `digest-writer`     | _todo_                               | scheduled   | W09        | planned  |
| `memory-keeper`     | _todo_                               | persistent  | (cross)    | planned  |

**Status values**: `planned` (in roadmap only) · `spec'd` (this doc filled out) · `built` (code merged) · `verified` (passing all three test layers).

## Types

- **chat-facing** — runs in response to an inbound `ChatTurn`. Latency budget: under 8 sec p95. Streams output.
- **classifier** — runs over a queue of inputs; produces a label + reason. No streaming.
- **extractor** — runs over a queue of inputs; produces structured JSON via response schema. No streaming.
- **multimodal** — accepts image/audio in addition to text. Often longer-running, asynchronous.
- **scheduled** — fires on cron, not in response to user input. Runtime in Agent Engine (M3+).
- **persistent** — long-running or stateful; backed by Memory Bank.

## Adding a new agent

1. Copy `_template.md` to `<your-agent-id>.md`.
2. Fill out every section. Empty sections imply unbounded behavior — bad for an agent doc.
3. Add the row to the index above.
4. If the agent has a corresponding workflow in `ROADMAP.md`, cross-reference both directions.
5. Update top-level `AGENTS.md` if the new agent introduces a new agent *type* (e.g. first cross-household federated agent).

## Anti-patterns

- ❌ One "do-everything" agent. The swarm's value is depth — narrow, composable specialists.
- ❌ Subagents that call other subagents directly. All inter-agent traffic goes through the orchestrator or a shared queue.
- ❌ Subagent docs without a verification section. If you can't say how to know it's working, you can't ship it.
- ❌ Prompts in code without a pointer back to the doc. Prompts are part of the spec; they belong in version-controlled prose first.
