import { randomUUID } from 'node:crypto';
import express from 'express';
import { getDb } from '../db/client.js';
import { familyMembers, memberChannels, events as eventsTable, integrations, chatSessions } from '../db/schema.js';
import { twilioSmsChannel } from '../integrations/channels/twilio/TwilioSmsChannel.js';
import { bootstrap } from '../bootstrap.js';
import { dispatch } from '../chat/dispatcher.js';
import { runWithMetrics, type AgentMetrics } from '../ai/chatAgent.js';
import * as confirmations from '../chat/confirmations.js';
import { logger } from '../lib/logger.js';
import { eq, and } from 'drizzle-orm';

async function main() {
  logger.info('--- STARTING SMS WORKFLOW SIMULATION ---');

  const db = getDb();

  // 1. Resolve Michael
  const members = await db.select().from(familyMembers).where(eq(familyMembers.name, 'Michael')).limit(1);
  const michael = members[0];
  if (!michael) {
    logger.error('Error: Michael not found in the database. Please run the seed script first.');
    process.exit(1);
  }
  const michaelId = michael.id;
  logger.info({ michaelId }, 'Resolved Michael member ID');

  // 2. Ensure mock integration row exists to satisfy foreign key constraint
  const existingInteg = await db
    .select()
    .from(integrations)
    .where(eq(integrations.id, 'mock_google_calendar_integration'))
    .limit(1);

  if (existingInteg.length === 0) {
    await db.insert(integrations).values({
      id: 'mock_google_calendar_integration',
      adapterId: 'google-calendar',
      ownerMemberId: michaelId,
      status: 'active',
      config: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    logger.info('Inserted mock_google_calendar_integration row.');
  }

  // 3. Initialize express app and run bootstrap to register tools and channels
  const app = express();
  const bootResult = await bootstrap(app);
  logger.info({ adapters: bootResult.registeredAdapters.length, tools: bootResult.registeredTools.length }, 'Bootstrap completed');

  // 4. Override twilioSmsChannel.send to log to console
  twilioSmsChannel.send = async (to: string, message: string) => {
    logger.info({ to }, '>>> [OUTBOUND SMS] >>>');
    logger.info({ message }, 'sms body');
    logger.info('<<< [END OUTBOUND SMS] <<<');
  };

  // 5. Define Custom Mock Agent
  async function* mockTextChunks(text: string): AsyncIterable<string> {
    yield text;
  }

  const customAgent: typeof runWithMetrics = (turn, opts) => {
    const text = turn.text.toLowerCase();
    if (text.includes('google hackathon') && text.includes('sf')) {
      const now = new Date();
      
      // Determine timezone-appropriate dates (today between 8pm and 10pm)
      const start = new Date(now);
      start.setHours(20, 0, 0, 0);
      const end = new Date(now);
      end.setHours(22, 0, 0, 0);

      const startIso = start.toISOString();
      const endIso = end.toISOString();

      const toolInput = {
        title: 'Google Hackathon',
        start_iso: startIso,
        end_iso: endIso,
        location: 'SF',
        member_ids: [turn.familyMemberId ?? michaelId],
      };

      const finalize = async (): Promise<AgentMetrics> => {
        // Stash the pending confirmation
        if (opts?.sessionId) {
          await confirmations.create(opts.sessionId, 'create_event', toolInput);
        }
        return {
          inputTokens: 120,
          outputTokens: 60,
          toolCalls: [
            {
              id: 'call_mock_create_event',
              name: 'create_event',
              input: toolInput,
            },
          ],
          toolResults: [
            {
              toolUseId: 'call_mock_create_event',
              output: { staged: true, toolName: 'create_event' },
              isError: false,
            },
          ],
          pendingConfirmation: true,
          finishedAt: new Date(),
        };
      };

      return {
        textChunks: mockTextChunks(`Confirm: create calendar event "Google Hackathon" starting ${startIso}? Reply YES.`),
        finalize,
      };
    }

    // If real key is present, fallback to real execution
    if (process.env.GEMINI_API_KEY) {
      return runWithMetrics(turn, opts);
    }

    // Default mock response
    return {
      textChunks: mockTextChunks("I'm sorry, I didn't understand that command in mock mode."),
      finalize: async () => ({
        inputTokens: 0,
        outputTokens: 0,
        toolCalls: [],
        toolResults: [],
        pendingConfirmation: false,
        finishedAt: new Date(),
      }),
    };
  };

  // 6. Turn 1: Texting "google hackathon michael in sf from 8 to 10pm"
  const turn1 = {
    channel: 'sms' as const,
    channelMessageId: 'sim_msg_001',
    fromExternalId: '+14159611212',
    familyMemberId: null,
    text: 'google hackathon michael in sf from 8 to 10pm',
    receivedAt: new Date(),
  };

  logger.info('=== TURN 1: Inbound SMS from +14159611212 ===');
  logger.info({ text: turn1.text }, 'turn1 text');
  
  await dispatch(turn1, { agent: customAgent });

  // Verify that the confirmation is in the database
  const sessionRow = await db
    .select()
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.channel, 'sms'),
        eq(chatSessions.externalId, turn1.fromExternalId)
      )
    )
    .limit(1);
  const activeConfirmation = sessionRow[0] ? await confirmations.findActive(sessionRow[0].id) : null;
  if (activeConfirmation) {
    logger.info({ toolName: activeConfirmation.toolName }, '[Database Verify] Active confirmation stashed');
    logger.info({ toolInput: activeConfirmation.toolInput }, '[Database Verify] Tool input');
  } else {
    logger.error('[Database Verify Error] No active confirmation stashed!');
  }

  // 7. Turn 2: Texting "YES"
  const turn2 = {
    channel: 'sms' as const,
    channelMessageId: 'sim_msg_002',
    fromExternalId: '+14159611212',
    familyMemberId: null,
    text: 'YES',
    receivedAt: new Date(),
  };

  logger.info('=== TURN 2: Inbound SMS from +14159611212 ===');
  logger.info({ text: turn2.text }, 'turn2 text');

  await dispatch(turn2, { agent: customAgent });

  // 8. Verify Event was written to the SQLite database
  const events = await db.select().from(eventsTable);
  logger.info('=== DATABASE VERIFICATION ===');
  logger.info({ count: events.length }, 'Total events in SQLite');
  for (const e of events) {
    logger.info({ id: e.id, title: e.title, start: e.startTs.toISOString(), end: e.endTs?.toISOString(), location: e.location, owners: e.ownerMemberIds }, 'event');
    
    
    
    
    
  }
  logger.info('=============================');

  logger.info('--- SIMULATION COMPLETED ---');
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Simulation script failed');
    process.exit(1);
  });
