import type { ToolDefinition } from '@family-center/shared';

class ToolRegistryImpl {
  private tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool ${tool.name} already registered`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  listRead(): ToolDefinition[] {
    return this.list().filter((t) => t.kind === 'read');
  }

  listWrite(): ToolDefinition[] {
    return this.list().filter((t) => t.kind === 'write');
  }
}

export const toolRegistry = new ToolRegistryImpl();
