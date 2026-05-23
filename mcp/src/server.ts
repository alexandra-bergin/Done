import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { ZodError } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ToolContext, ToolDefinition } from '@family-center/shared';
import { toolRegistry } from '@family-center/server/src/mcp/tools/registry.js';
import { register as registerReadTools } from '@family-center/server/src/mcp/tools/read/index.js';
import { register as registerWriteTools } from '@family-center/server/src/mcp/tools/write/index.js';
import { registerCalendarTools } from '@family-center/server/src/integrations/google/calendar/tools.js';
import { registerWeatherTools } from '@family-center/server/src/integrations/weather/tools.js';

/**
 * family-center MCP server.
 *
 * Exposes every tool registered into the shared `toolRegistry` over MCP's
 * stdio transport. Wave 1 stream 1.4 owns this entry point.
 *
 * IMPORTANT: stdout is the MCP wire protocol — NEVER write logs to stdout.
 * All diagnostics go to stderr.
 */

function logErr(msg: string, ...rest: unknown[]): void {
  process.stderr.write(`[mcp] ${msg}${rest.length ? ' ' + rest.map((r) => safeStr(r)).join(' ') : ''}\n`);
}

function safeStr(v: unknown): string {
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function registerAllTools(): void {
  // The MCP process has its own per-process registry, so each stream's
  // tools must be registered explicitly here (the api server's bootstrap
  // does not run in this process).
  const steps: Array<[string, () => void]> = [
    ['read tools (1.4)', registerReadTools],
    ['write tools (1.7)', registerWriteTools],
    ['calendar tools (1.1)', registerCalendarTools],
    ['weather tools (1.3)', registerWeatherTools],
  ];
  for (const [label, fn] of steps) {
    try {
      fn();
    } catch (err) {
      logErr(`failed to register ${label}`, err);
      throw err;
    }
  }
}

function buildToolList(): Array<{
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}> {
  return toolRegistry.list().map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: zodToJsonSchema(tool.inputSchema, {
      $refStrategy: 'none',
      target: 'jsonSchema7',
    }) as Record<string, unknown>,
  }));
}

const FAMILY_MEMBER_ID = process.env.MCP_FAMILY_MEMBER_ID?.trim() || null;

function makeContext(): ToolContext {
  return {
    familyMemberId: FAMILY_MEMBER_ID,
    channel: 'mcp',
    requestId: randomUUID(),
  };
}

function isMutating(tool: ToolDefinition): boolean {
  return tool.mutating === true || tool.kind === 'write';
}

async function callTool(name: string, rawInput: unknown): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  const tool = toolRegistry.get(name) as ToolDefinition | undefined;
  if (!tool) {
    return {
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
      isError: true,
    };
  }

  let parsed: unknown;
  try {
    parsed = tool.inputSchema.parse(rawInput ?? {});
  } catch (err) {
    if (err instanceof ZodError) {
      return {
        content: [
          {
            type: 'text',
            text: `Invalid input for ${name}: ${JSON.stringify(err.issues, null, 2)}`,
          },
        ],
        isError: true,
      };
    }
    throw err;
  }

  const ctx = makeContext();
  if (isMutating(tool) && ctx.familyMemberId === null) {
    return {
      content: [
        {
          type: 'text',
          text: `Refusing to run mutating tool "${name}" without a caller identity. Set the MCP_FAMILY_MEMBER_ID env var to attribute writes.`,
        },
      ],
      isError: true,
    };
  }

  try {
    const result = await tool.handler(parsed, ctx);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logErr(`tool ${name} failed`, message);
    return {
      content: [{ type: 'text', text: `Tool ${name} failed: ${message}` }],
      isError: true,
    };
  }
}

async function main(): Promise<void> {
  registerAllTools();

  const tools = toolRegistry.list();
  logErr(`starting family-center MCP server with ${tools.length} tools: ${tools.map((t) => t.name).join(', ')}`);

  const server = new Server(
    {
      name: 'family-center',
      version: '0.1.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: buildToolList(),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    return callTool(name, args);
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  logErr('connected to stdio transport');
}

main().catch((err) => {
  logErr('fatal', err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
