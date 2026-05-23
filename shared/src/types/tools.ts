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
  inputSchema: unknown;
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
