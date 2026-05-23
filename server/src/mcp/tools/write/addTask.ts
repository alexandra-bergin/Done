import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ToolContext, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { tasks } from '../../../db/schema.js';

/**
 * `add_task` — Wave 1 inserts directly into the local `tasks` table. Wave 2
 * stream 2.4 (Todoist) will REPLACE this handler body with a Todoist-first
 * write that mirrors back into the local DB. The tool name + schema must
 * stay stable so the chat agent doesn't need to learn a new one.
 *
 * `requiresConfirmation: true` — the chat agent surfaces a YES prompt before
 * actually invoking the handler.
 */

const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'must be ISO 8601' });

export const addTaskInputSchema = z
  .object({
    title: z.string().min(1, 'title is required').describe('Short summary of the task.'),
    due_iso: isoDate
      .optional()
      .describe('Optional ISO 8601 due timestamp. Omit for tasks without a deadline.'),
    member_id: z
      .string()
      .optional()
      .describe('Optional family member id to assign the task to. Defaults to the caller.'),
    description: z
      .string()
      .optional()
      .describe('Optional longer description / notes.'),
  })
  .strict();

export type AddTaskInput = z.infer<typeof addTaskInputSchema>;

export interface AddTaskOutput {
  id: string;
  title: string;
  description: string | null;
  dueTs: string | null;
  assigneeMemberId: string | null;
  status: 'open' | 'done' | 'snoozed';
}

async function handleAddTask(input: AddTaskInput, ctx: ToolContext): Promise<AddTaskOutput> {
  const parsed = addTaskInputSchema.parse(input);
  const now = new Date();
  const dueTs = parsed.due_iso ? new Date(parsed.due_iso) : null;
  const assignee = parsed.member_id ?? ctx.familyMemberId ?? null;

  const row = {
    id: randomUUID(),
    title: parsed.title,
    description: parsed.description ?? null,
    dueTs,
    assigneeMemberId: assignee,
    status: 'open' as const,
    sourceIntegrationId: null,
    sourceExternalId: null,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  await db.insert(tasks).values(row);

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    dueTs: row.dueTs ? row.dueTs.toISOString() : null,
    assigneeMemberId: row.assigneeMemberId,
    status: row.status,
  };
}

export const addTaskTool: ToolDefinition<AddTaskInput, AddTaskOutput> = {
  name: 'add_task',
  description:
    "Add a new to-do item to the family task list. Provide a short `title`; optionally a due timestamp (`due_iso`), an `assignee` `member_id`, and a longer `description`. Requires confirmation.",
  kind: 'write',
  requiresConfirmation: true,
  inputSchema: addTaskInputSchema,
  handler: handleAddTask,
};
