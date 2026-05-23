import type { ZodTypeAny } from 'zod';

export type ToolKind = 'read' | 'write';

export interface ToolContext {
  familyMemberId: string | null;
  channel: 'web' | 'chat' | 'mcp' | 'system';
  requestId: string;
}

export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  kind: ToolKind;
  requiresConfirmation: boolean;
  /**
   * Tools that mutate persistent state. The MCP server refuses to invoke these
   * without an attributable `familyMemberId` in the context, so writes never
   * land as orphan rows.
   */
  mutating?: boolean;
  inputSchema: ZodTypeAny;
  handler: (input: TInput, ctx: ToolContext) => Promise<TOutput>;
}

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResult {
  toolUseId: string;
  output: unknown;
  isError: boolean;
}
