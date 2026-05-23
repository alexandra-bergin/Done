import { GoogleGenAI } from '@google/genai';
import type { ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type {
  ChatTurn,
  ChatTurnRecord,
  ToolCall,
  ToolContext,
  ToolResult,
} from '@family-center/shared';
import { getDb } from '../db/client.js';
import { familyMembers } from '../db/schema.js';
import { toolRegistry } from '../mcp/tools/registry.js';
import * as confirmations from '../chat/confirmations.js';

/**
 * Chat agent (Wave 1 stream 1.7).
 *
 * Replaces the foundation stub. The agent is a streaming Google Gemini message
 * loop driven by the shared `toolRegistry`:
 *
 *   1. Build the system prompt from the family roster.
 *   2. Convert each registered tool's Zod schema → Google Gen AI schema for the API.
 *   3. Call `ai.models.generateContentStream({...})`. Yield text deltas to the caller as they
 *      arrive.
 *   4. On a `functionCall` block:
 *        - If the tool is a write that `requiresConfirmation`, persist a
 *          pending confirmation row and yield a "Reply YES." prompt; STOP.
 *          The dispatcher will pick up the user's YES on the next inbound.
 *        - Otherwise dispatch the handler in-process, append a `functionResponse`
 *          message to the running thread, and continue the loop.
 *
 * The agent exposes two entry points:
 *
 *   - `run(turn, opts)` — the existing `AsyncIterable<string>` shape from the
 *     foundation stub. Delegates to `runWithMetrics`.
 *   - `runWithMetrics(turn, opts)` — returns the same async iterable PLUS a
 *     `finalize()` that resolves to token / tool / latency metrics once the
 *     stream is exhausted. The dispatcher uses this so it can persist the
 *     assistant turn with full accounting.
 */

const DEFAULT_MODEL = 'gemini-3.5-flash';
const MAX_TOOL_HOPS = 8;

export interface ChatAgentRunOptions {
  history?: ChatTurnRecord[];
  ctx?: ToolContext;
  signal?: AbortSignal;
  /**
   * Optional override of the chat session id. The agent uses this to write
   * a pending-confirmation row when a write tool needs YES confirmation.
   */
  sessionId?: string;
  /**
   * Inject a Google Gen AI client. Defaults to a fresh `new GoogleGenAI()` which
   * reads `GEMINI_API_KEY` from the environment. Tests stub this.
   */
  client?: GoogleGenAI;
  /**
   * Optional override for the model id. Defaults to `process.env.CHAT_MODEL`
   * or the documented default.
   */
  model?: string;
}

export interface AgentMetrics {
  inputTokens: number;
  outputTokens: number;
  toolCalls: ToolCall[];
  toolResults: ToolResult[];
  /** True if the run yielded a confirmation prompt and stopped early. */
  pendingConfirmation: boolean;
  finishedAt: Date;
}

export interface RunWithMetricsResult {
  textChunks: AsyncIterable<string>;
  /** Resolves once the iterator has been fully consumed. */
  finalize: () => Promise<AgentMetrics>;
}

/**
 * Public API — yields assistant text deltas. Caller forwards them to the
 * channel. See `runWithMetrics` for the metrics-aware variant.
 */
export async function* run(
  turn: ChatTurn,
  opts: ChatAgentRunOptions = {},
): AsyncIterable<string> {
  const { textChunks } = runWithMetrics(turn, opts);
  for await (const chunk of textChunks) {
    yield chunk;
  }
}

export function runWithMetrics(
  turn: ChatTurn,
  opts: ChatAgentRunOptions = {},
): RunWithMetricsResult {
  const metrics: AgentMetrics = {
    inputTokens: 0,
    outputTokens: 0,
    toolCalls: [],
    toolResults: [],
    pendingConfirmation: false,
    finishedAt: new Date(0),
  };
  let exhausted = false;
  let finalizeError: Error | null = null;

  async function* generator(): AsyncIterable<string> {
    try {
      for await (const chunk of streamLoop(turn, opts, metrics)) {
        yield chunk;
      }
    } catch (err) {
      finalizeError = err instanceof Error ? err : new Error(String(err));
      throw err;
    } finally {
      metrics.finishedAt = new Date();
      exhausted = true;
    }
  }

  // Eagerly create the iterator so the generator's `finally` runs even if
  // the caller never starts iterating. We still return the same iterable
  // shape — the wrapper just keeps a single-iteration handle alive.
  const iter = generator();

  return {
    textChunks: {
      [Symbol.asyncIterator]: () => iter[Symbol.asyncIterator](),
    },
    finalize: async () => {
      if (!exhausted) {
        // Drain any remaining chunks the caller didn't consume so finalize()
        // is always safe to call.
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        for await (const _chunk of iter) {
          // discarded
        }
      }
      if (finalizeError) throw finalizeError;
      return metrics;
    },
  };
}

interface GeminiPart {
  text?: string;
  functionCall?: {
    name: string;
    args: Record<string, any>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, any>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

async function* streamLoop(
  turn: ChatTurn,
  opts: ChatAgentRunOptions,
  metrics: AgentMetrics,
): AsyncIterable<string> {
  const client = opts.client ?? new GoogleGenAI({});
  const model = opts.model ?? process.env.CHAT_MODEL ?? DEFAULT_MODEL;
  const ctx = opts.ctx ?? makeFallbackCtx(turn);

  const tools = buildGeminiTools();
  const systemInstruction = await buildSystemPrompt(turn);
  
  const contents: GeminiContent[] = [
    ...historyToContents(opts.history ?? []),
    { role: 'user', parts: [{ text: turn.text }] },
  ];

  for (let hop = 0; hop < MAX_TOOL_HOPS; hop++) {
    if (opts.signal?.aborted) {
      throw new Error('chat agent aborted');
    }

    const responseStream = await client.models.generateContentStream({
      model,
      contents: contents as any,
      config: {
        systemInstruction,
        tools: tools.length ? [{ functionDeclarations: tools }] : undefined,
      },
    });

    let streamText = '';
    const functionCalls: Array<{ name: string; args: Record<string, any> }> = [];

    for await (const chunk of responseStream) {
      if (opts.signal?.aborted) {
        throw new Error('chat agent aborted');
      }

      if (chunk.text) {
        streamText += chunk.text;
        yield chunk.text;
      }

      if (chunk.functionCalls) {
        for (const call of chunk.functionCalls) {
          if (call.name) {
            functionCalls.push({
              name: call.name,
              args: (call.args as Record<string, any>) ?? {},
            });
          }
        }
      }
    }

    // Collect usage metrics from responseStream metadata
    const usage = (responseStream as any).usageMetadata || {};
    const inputCount = usage.promptTokenCount ?? usage.inputTokenCount ?? 0;
    const outputCount = usage.candidatesTokenCount ?? usage.outputTokenCount ?? 0;
    metrics.inputTokens += inputCount;
    metrics.outputTokens = outputCount || metrics.outputTokens;

    // Append model parts to contents history
    const modelParts: GeminiPart[] = [];
    if (streamText) {
      modelParts.push({ text: streamText });
    }
    for (const fc of functionCalls) {
      modelParts.push({
        functionCall: {
          name: fc.name,
          args: fc.args,
        },
      });
    }

    if (modelParts.length > 0) {
      contents.push({ role: 'model', parts: modelParts });
    }

    // If no tool calls requested, we are done
    if (functionCalls.length === 0) {
      return;
    }

    const userParts: GeminiPart[] = [];
    for (const fc of functionCalls) {
      const fakeId = `call_${fc.name}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      metrics.toolCalls.push({ id: fakeId, name: fc.name, input: fc.args });

      const tool = toolRegistry.get(fc.name);
      if (!tool) {
        const errMsg = `Tool ${fc.name} is not registered.`;
        userParts.push({
          functionResponse: {
            name: fc.name,
            response: { error: errMsg },
          },
        });
        metrics.toolResults.push({ toolUseId: fakeId, output: errMsg, isError: true });
        continue;
      }

      // Write tools requiring confirmation: stash + bail.
      if (tool.kind === 'write' && tool.requiresConfirmation) {
        if (!opts.sessionId) {
          const errMsg = 'Cannot stage a write confirmation without a session context.';
          userParts.push({
            functionResponse: {
              name: fc.name,
              response: { error: errMsg },
            },
          });
          metrics.toolResults.push({ toolUseId: fakeId, output: errMsg, isError: true });
          continue;
        }

        await confirmations.create(opts.sessionId, fc.name, fc.args);
        const prompt = humanReadableConfirmation(fc.name, fc.args);
        metrics.pendingConfirmation = true;
        metrics.toolResults.push({
          toolUseId: fakeId,
          output: { staged: true, toolName: fc.name },
          isError: false,
        });
        yield `Confirm: ${prompt}? Reply YES.`;
        return;
      }

      // Non-confirmation: execute in-process.
      try {
        const output = await tool.handler(fc.args, ctx);
        userParts.push({
          functionResponse: {
            name: fc.name,
            response: (output && typeof output === 'object') ? output : { result: output },
          },
        });
        metrics.toolResults.push({ toolUseId: fakeId, output, isError: false });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        userParts.push({
          functionResponse: {
            name: fc.name,
            response: { error: message },
          },
        });
        metrics.toolResults.push({ toolUseId: fakeId, output: message, isError: true });
      }
    }

    contents.push({ role: 'user', parts: userParts });
  }

  yield "\n\n(Agent stopped after reaching the maximum number of tool calls.)";
}

function makeFallbackCtx(turn: ChatTurn): ToolContext {
  return {
    familyMemberId: turn.familyMemberId ?? null,
    channel: 'chat',
    requestId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

function buildGeminiTools(): any[] {
  return toolRegistry.list().map((tool) => {
    const jsonSchema = zodToJsonSchema(tool.inputSchema as ZodTypeAny, {
      $refStrategy: 'none',
      target: 'jsonSchema7',
    }) as any;

    const formatSchemaTypes = (schema: any): any => {
      if (!schema || typeof schema !== 'object') return schema;
      const result = { ...schema };
      if (typeof result.type === 'string') {
        result.type = result.type.toUpperCase();
      }
      if (result.properties) {
        const formattedProps: Record<string, any> = {};
        for (const [key, prop] of Object.entries(result.properties)) {
          formattedProps[key] = formatSchemaTypes(prop);
        }
        result.properties = formattedProps;
      }
      if (result.items) {
        result.items = formatSchemaTypes(result.items);
      }
      delete result.$schema;
      delete result.additionalProperties;
      return result;
    };

    return {
      name: tool.name,
      description: tool.description,
      parameters: formatSchemaTypes(jsonSchema),
    };
  });
}

/**
 * Build a compact system prompt scoped to the resolved family member's
 * context. We deliberately keep it under ~600 tokens so prompt caching has
 * room to work and to keep cost per turn low.
 */
async function buildSystemPrompt(turn: ChatTurn): Promise<string> {
  const db = getDb();
  const rows = await db
    .select({
      id: familyMembers.id,
      name: familyMembers.name,
      role: familyMembers.role,
      dob: familyMembers.dob,
    })
    .from(familyMembers);

  const speaker = turn.familyMemberId
    ? rows.find((r) => r.id === turn.familyMemberId)
    : undefined;
  const kids = rows.filter((r) => r.role === 'kid');
  const parents = rows.filter((r) => r.role === 'parent');

  const speakerLine = speaker
    ? `You are speaking to ${speaker.name} (id ${speaker.id}, role ${speaker.role}).`
    : 'The speaker has not been resolved to a family member yet — answer cautiously and avoid taking write actions on a specific member without clarification.';

  const kidsLine = kids.length
    ? `Kids in the household:\n${kids
        .map(
          (k) =>
            `  - ${k.name} (id ${k.id}${k.dob ? `, dob ${k.dob}` : ''})`,
        )
        .join('\n')}`
    : 'No kids registered yet.';

  const parentsLine = parents.length
    ? `Parents:\n${parents.map((p) => `  - ${p.name} (id ${p.id})`).join('\n')}`
    : '';

  const channel = turn.channel.toUpperCase();

  return [
    `You are family-center, the household's AI assistant. The user reaches you over the ${channel} channel.`,
    channel === 'TELEGRAM'
      ? 'Format list outputs using rich Markdown for Telegram, employing bold headers (e.g. *Today\'s Schedule*) and clean bulleted lists.'
      : 'Format list outputs as extremely compact, plain-text sentences for SMS. Keep it simple and direct with no markdown bolding or styling, fitting replies under 160 characters when listing events where possible.',
    'Use the available tools whenever a question depends on family data — do not guess.',
    'For write actions (add_task, rsvp_event, create_event, update_event, delete_event), pass clear, structured arguments. The dispatcher will surface a YES/NO confirmation to the user before it runs; respond with the tool call and trust the harness.',
    'snooze_alert is low-stakes and does not require confirmation.',
    speakerLine,
    parentsLine,
    kidsLine,
    'When uncertain, ask a brief clarifying question rather than executing a write.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function historyToContents(history: ChatTurnRecord[]): GeminiContent[] {
  return history
    .filter((t) => t.role === 'user' || t.role === 'assistant')
    .map((t) => ({
      role: (t.role === 'user' ? 'user' : 'model') as 'user' | 'model',
      parts: [{ text: t.text ?? '' }],
    }))
    .filter((c) => c.parts[0]?.text !== '');
}

/**
 * Render a tool_use input as a short human sentence for the YES prompt.
 * Bespoke per tool name; falls back to a generic JSON dump.
 */
export function humanReadableConfirmation(
  toolName: string,
  input: Record<string, unknown>,
): string {
  switch (toolName) {
    case 'add_task': {
      const title = String(input['title'] ?? '');
      const due = input['due_iso'] ? ` (due ${String(input['due_iso'])})` : '';
      return `add task "${title}"${due}`;
    }
    case 'rsvp_event': {
      const id = String(input['invitation_id'] ?? '');
      const resp = String(input['response'] ?? '');
      return `RSVP ${resp.toUpperCase()} to invitation ${id}`;
    }
    case 'create_event': {
      const title = String(input['title'] ?? '');
      const start = String(input['start_iso'] ?? '');
      return `create calendar event "${title}" starting ${start}`;
    }
    default:
      return `run ${toolName} with ${safeJson(input)}`;
  }
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return '[unserializable]';
  }
}

/**
 * Test helpers: pinned for the Wave 1 integration test — exposes the
 * pure functions the agent uses internally.
 */
export const __test = {
  buildSystemPrompt,
  buildGeminiTools,
  historyToContents,
  humanReadableConfirmation,
};
