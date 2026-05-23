import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { ToolContext, ToolDefinition } from '@family-center/shared';
import { getDb } from '../../../db/client.js';
import { alerts } from '../../../db/schema.js';

/**
 * `snooze_alert` — push an alert's `snoozed_until` forward.
 *
 * Low-stakes, easily reversible — `requiresConfirmation: false`. The chat
 * agent can call this without a YES round-trip.
 */

const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'must be ISO 8601' });

export const snoozeAlertInputSchema = z
  .object({
    alert_id: z.string().min(1).describe('Local id of the alert row to snooze.'),
    until_iso: isoDate.describe('ISO 8601 timestamp until which the alert should be hidden.'),
  })
  .strict();

export type SnoozeAlertInput = z.infer<typeof snoozeAlertInputSchema>;

export interface SnoozeAlertOutput {
  id: string;
  snoozedUntil: string;
  kind: string;
  title: string;
}

async function handleSnoozeAlert(
  input: SnoozeAlertInput,
  _ctx: ToolContext,
): Promise<SnoozeAlertOutput> {
  const parsed = snoozeAlertInputSchema.parse(input);
  const until = new Date(parsed.until_iso);
  if (Number.isNaN(until.getTime())) {
    throw new Error('until_iso must be a valid ISO 8601 timestamp');
  }

  const db = getDb();
  const existing = await db
    .select()
    .from(alerts)
    .where(eq(alerts.id, parsed.alert_id))
    .limit(1);
  const row = existing[0];
  if (!row) {
    throw new Error(`alert_id ${parsed.alert_id} not found`);
  }

  await db
    .update(alerts)
    .set({ snoozedUntil: until })
    .where(eq(alerts.id, parsed.alert_id));

  return {
    id: row.id,
    snoozedUntil: until.toISOString(),
    kind: row.kind,
    title: row.title,
  };
}

export const snoozeAlertTool: ToolDefinition<SnoozeAlertInput, SnoozeAlertOutput> = {
  name: 'snooze_alert',
  description:
    "Snooze an alert until a future ISO 8601 timestamp. Low-stakes; does not require confirmation. Identify the alert by its `alert_id`.",
  kind: 'write',
  requiresConfirmation: false,
  inputSchema: snoozeAlertInputSchema,
  handler: handleSnoozeAlert,
};
