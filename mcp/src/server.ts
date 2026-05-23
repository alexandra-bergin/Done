import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { ZodError, type ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ToolContext, ToolDefinition } from '@family-center/shared';
import { toolRegistry } from '@family-center/server/src/mcp/tools/registry.js';
import { register as registerReadTools } from '@family-center/server/src/mcp/tools/read/index.js';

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
  // Stream 1.4 read tools.
  try {
    registerReadTools();
  } catch (err) {
    logErr('failed to register read tools', err);
    throw err;
  }

  // Other Wave 1 streams' tools (write tools from 1.7, calendar create_event
  // from 1.1, weather from 1.3) are registered by the api server's bootstrap.
  // The MCP process gets a separate registry instance per-process; for now,
  // only the read tools listed above are exposed. The orchestrator will add
  // calls here for the other streams once they land.
}

function buildToolList(): Array<{
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}> {
  return toolRegistry.list().map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: zodToJsonSchema(tool.inputSchema as ZodTypeAny, {
      $refStrategy: 'none',
      target: 'jsonSchema7',
    }) as Record<string, unknown>,
  }));
}

function makeContext(): ToolContext {
  return {
    familyMemberId: null,
    channel: 'mcp',
    requestId: randomUUID(),
  };
}

async function callTool(name: string, rawInput: unknown): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  const tool = toolRegistry.get(name) as ToolDefinition | undefined;
  if (!tool) {
    return {
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
      isError: true,
    };
  }

  const schema = tool.inputSchema as ZodTypeAny;
  let parsed: unknown;
  try {
    parsed = schema.parse(rawInput ?? {});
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

  try {
    const ctx = makeContext();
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
