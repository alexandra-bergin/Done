import { randomUUID } from 'node:crypto';
import { getDb } from '../db/client.js';
import { familyMembers, memberChannels, households } from '../db/schema.js';
import { twilioSmsChannel } from '../integrations/channels/twilio/TwilioSmsChannel.js';
import { logger } from '../lib/logger.js';

async function main() {
  const db = getDb();
  const now = new Date();

  logger.info('Starting database seeding for Michael...');

  // 1. Ensure Household exists
  let householdId: string = randomUUID();
  const existingHouseholds = await db.select().from(households).limit(1);
  if (existingHouseholds.length > 0) {
    householdId = existingHouseholds[0]!.id;
    logger.info({ householdId }, 'Found existing household');
  } else {
    await db.insert(households).values({
      id: householdId,
      name: 'Bergin Household',
      timezone: 'America/New_York',
      createdAt: now,
    });
    logger.info({ householdId }, 'Created new household');
  }

  // 2. Ensure Michael exists in family_members
  let memberId: string = randomUUID();
  const existingMembers = await db.select().from(familyMembers).limit(1);
  const michaelMember = existingMembers.find((m) => m.name === 'Michael');

  if (michaelMember) {
    memberId = michaelMember.id;
    logger.info({ memberId }, 'Michael already exists in family_members');
  } else {
    await db.insert(familyMembers).values({
      id: memberId,
      name: 'Michael',
      role: 'parent',
      color: '#4f46e5',
      createdAt: now,
    });
    logger.info({ memberId }, 'Inserted Michael into family_members');
  }

  // 3. Ensure Michael's phone number +14159611212 is in member_channels
  const phone = '+14159611212';
  const existingChannels = await db.select().from(memberChannels).limit(5);
  const smsChannel = existingChannels.find((c) => c.externalId === phone && c.channel === 'sms');

  if (smsChannel) {
    logger.info({ phone }, 'Phone number already registered in member_channels.');
  } else {
    await db.insert(memberChannels).values({
      id: randomUUID(),
      familyMemberId: memberId,
      channel: 'sms',
      externalId: phone,
      displayName: 'Michael Mobile',
      allowlistedAt: now,
    });
    logger.info({ phone }, 'Registered phone number in member_channels.');
  }

  // 4. Send or log the setup SMS
  const publicBaseUrl = process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000';
  const passphrase = process.env.HOUSEHOLD_PASSPHRASE ?? 'family-secret';
  const smsBody = `Welcome to done! Log in to your family space at ${publicBaseUrl} using household passphrase "${passphrase}" to approve access for your Google account and invite others.`;

  logger.info('--- Sending Setup SMS ---');
  try {
    // Authenticate and send
    await twilioSmsChannel.authenticate({
      integrationId: 'sms-system',
      ownerMemberId: memberId,
      config: {},
      getCredentials: async () => ({}),
      setCredentials: async () => {},
    });

    await twilioSmsChannel.send(phone, smsBody);
    logger.info({ phone }, 'SMS successfully sent via Twilio');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn({ err: message }, '[Twilio Warning] Could not send SMS via Twilio');
    logger.info({ to: phone, message: smsBody }, '[SMS MOCK OUTPUT]');
  }
}

main()
  .then(() => {
    logger.info('Seeding completed successfully.');
    process.exit(0);
  })
  .catch((err) => {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Seeding failed');
    process.exit(1);
  });
