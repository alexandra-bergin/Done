import { getDb } from '../db/client.js';
import { familyMembers, memberChannels } from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger.js';

async function main() {
  logger.info('--- STARTING TELEGRAM CHANNEL SETUP ---');

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const baseUrl = process.env.PUBLIC_BASE_URL;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (!token) {
    logger.error('Error: TELEGRAM_BOT_TOKEN is not configured in .env file.');
    process.exit(1);
  }
  if (!baseUrl) {
    logger.error('Error: PUBLIC_BASE_URL is not configured in .env file.');
    process.exit(1);
  }
  if (!secret) {
    logger.error('Error: TELEGRAM_WEBHOOK_SECRET is not configured in .env file.');
    process.exit(1);
  }

  const webhookUrl = `${baseUrl}/webhooks/telegram/${secret}`;
  logger.info({ webhookUrl }, 'Registering Telegram Webhook URL');

  // 1. Call Telegram API to set the Webhook
  const telegramApiUrl = `https://api.telegram.org/bot${token}/setWebhook?url=${encodeURIComponent(webhookUrl)}`;
  try {
    const response = await fetch(telegramApiUrl);
    const result = (await response.json()) as { ok: boolean; description?: string };
    if (result.ok) {
      logger.info('Successfully registered Telegram webhook with Telegram API!');
    } else {
      logger.error({ description: result.description }, 'Failed to register Telegram webhook');
      process.exit(1);
    }
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Failed to connect to Telegram API');
    process.exit(1);
  }

  // 2. Associate a Chat ID if passed as argument
  const args = process.argv.slice(2);
  const chatIdArg = args[0];

  if (!chatIdArg) {
    logger.info('No Telegram Chat ID argument provided. Webhook set up successfully. To link a member, run:');
    logger.info('  tsx src/scripts/setupTelegram.ts <CHAT_ID>');
    process.exit(0);
  }

  const db = getDb();
  // Find Michael's member record
  const members = await db.select().from(familyMembers).where(eq(familyMembers.name, 'Michael')).limit(1);
  const michael = members[0];

  if (!michael) {
    logger.error('Michael not found in the database. Run the seeding script first.');
    process.exit(1);
  }

  const chatId = chatIdArg.trim();

  // Check if channel mapping already exists
  const existingMapping = await db
    .select()
    .from(memberChannels)
    .where(
      and(
        eq(memberChannels.channel, 'telegram'),
        eq(memberChannels.externalId, chatId)
      )
    )
    .limit(1);

  const existing = existingMapping[0];
  if (existing) {
    logger.info({ chatId, memberId: existing.familyMemberId }, 'Telegram Chat ID already mapped to a family member.');
    process.exit(0);
  }

  // Insert Telegram channel mapping
  await db.insert(memberChannels).values({
    id: randomUUID(),
    familyMemberId: michael.id,
    channel: 'telegram',
    externalId: chatId,
    displayName: 'Michael Telegram',
    allowlistedAt: new Date(),
    allowlistedBy: michael.id,
  });

  logger.info({ chatId, memberName: michael.name }, 'Successfully mapped Telegram Chat ID to family member!');
  logger.info('--- TELEGRAM SETUP COMPLETED ---');
  process.exit(0);
}

main().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Telegram setup script failed');
  process.exit(1);
});
