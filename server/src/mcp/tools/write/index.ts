import type { ToolDefinition } from '@family-center/shared';
import { toolRegistry } from '../registry.js';
import { addTaskTool } from './addTask.js';
import { rsvpEventTool } from './rsvpEvent.js';
import { snoozeAlertTool } from './snoozeAlert.js';

/**
 * Wave 1 stream 1.7 write-tool bundle.
 *
 * Tools live here:
 *   - `add_task`     (requires confirmation)
 *   - `rsvp_event`   (requires confirmation)
 *   - `snooze_alert` (no confirmation — low stakes)
 *
 * `create_event` (and any other Calendar write) is owned by stream 1.1
 * (`server/src/integrations/google/calendar/tools.ts`); we intentionally do
 * NOT register it here. Registry will throw on duplicate registration.
 */
export const writeTools: ToolDefinition[] = [
  addTaskTool as unknown as ToolDefinition,
  rsvpEventTool as unknown as ToolDefinition,
  snoozeAlertTool as unknown as ToolDefinition,
];

export function register(): void {
  for (const tool of writeTools) {
    toolRegistry.register(tool);
  }
}

export { addTaskTool, rsvpEventTool, snoozeAlertTool };
export type { AddTaskInput, AddTaskOutput } from './addTask.js';
export type { RsvpEventInput, RsvpEventOutput } from './rsvpEvent.js';
export type { SnoozeAlertInput, SnoozeAlertOutput } from './snoozeAlert.js';
