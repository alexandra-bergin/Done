import type { ToolDefinition } from '@family-center/shared';
import { toolRegistry } from '../registry.js';
import { findConflictsTool } from './findConflicts.js';
import { getKidScheduleTool } from './getKidSchedule.js';
import { getPendingInvitationsTool } from './getPendingInvitations.js';
import { getTodayTool } from './getToday.js';
import { listEventsTool } from './listEvents.js';
import { searchInboxTool } from './searchInbox.js';

/**
 * Wave 1 stream 1.4 read-tool bundle: queries against the local SQLite DB.
 *
 * Naming note for orchestrator: this stream owns `list_events` (against the
 * aggregated local DB across all integrations). The Calendar adapter (stream
 * 1.1) MUST NOT register a separate `list_events`; it owns the write tool
 * `create_event` only. If both are registered the registry will throw on the
 * second `register()` call.
 */
export const readTools: ToolDefinition[] = [
  getTodayTool as unknown as ToolDefinition,
  listEventsTool as unknown as ToolDefinition,
  getKidScheduleTool as unknown as ToolDefinition,
  findConflictsTool as unknown as ToolDefinition,
  getPendingInvitationsTool as unknown as ToolDefinition,
  searchInboxTool as unknown as ToolDefinition,
];

export function register(): void {
  for (const tool of readTools) {
    toolRegistry.register(tool);
  }
}

export {
  findConflictsTool,
  getKidScheduleTool,
  getPendingInvitationsTool,
  getTodayTool,
  listEventsTool,
  searchInboxTool,
};
