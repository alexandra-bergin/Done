import { randomUUID } from 'node:crypto';
import { getDb } from '../db/client.js';
import { familyMembers, memberChannels, households } from '../db/schema.js';
import { twilioSmsChannel } from '../integrations/channels/twilio/TwilioSmsChannel.js';

async function main() {
  const db = getDb();
  const now = new Date();

  console.log('Starting database seeding for Michael...');

  // 1. Ensure Household exists
  let householdId: string = randomUUID();
  const existingHouseholds = await db.select().from(households).limit(1);
  if (existingHouseholds.length > 0) {
    householdId = existingHouseholds[0]!.id;
    console.log(`Found existing household: ${householdId}`);
  } else {
    await db.insert(households).values({
      id: householdId,
      name: 'Bergin Household',
      timezone: 'America/New_York',
      createdAt: now,
    });
    console.log(`Created new household: ${householdId}`);
  }

  // 2. Ensure Michael exists in family_members
  let memberId: string = randomUUID();
  const existingMembers = await db.select().from(familyMembers).limit(1);
  const michaelMember = existingMembers.find((m) => m.name === 'Michael');

  if (michaelMember) {
    memberId = michaelMember.id;
    console.log(`Michael already exists in family_members with ID: ${memberId}`);
  } else {
    await db.insert(familyMembers).values({
      id: memberId,
      name: 'Michael',
      role: 'parent',
      color: '#4f46e5',
      createdAt: now,
    });
    console.log(`Inserted Michael into family_members with ID: ${memberId}`);
  }

  // 3. Ensure Michael's phone number +14159611212 is in member_channels
  const phone = '+14159611212';
  const existingChannels = await db.select().from(memberChannels).limit(5);
  const smsChannel = existingChannels.find((c) => c.externalId === phone && c.channel === 'sms');

  if (smsChannel) {
    console.log(`Phone number ${phone} is already registered in member_channels.`);
  } else {
    await db.insert(memberChannels).values({
      id: randomUUID(),
      familyMemberId: memberId,
      channel: 'sms',
      externalId: phone,
      displayName: 'Michael Mobile',
      allowlistedAt: now,
    });
    console.log(`Registered phone number ${phone} in member_channels.`);
  }

  // 4. Send or log the setup SMS
  const publicBaseUrl = process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000';
  const passphrase = process.env.HOUSEHOLD_PASSPHRASE ?? 'family-secret';
  const smsBody = `Welcome to done! Log in to your family space at ${publicBaseUrl} using household passphrase "${passphrase}" to approve access for your Google account and invite others.`;

  console.log('\n--- Sending Setup SMS ---');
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
    console.log(`SMS successfully sent via Twilio to ${phone}.`);
  } catch (err: any) {
    console.warn(`[Twilio Warning] Could not send SMS via Twilio: ${err.message}`);
    console.log(`[SMS MOCK OUTPUT]`);
    console.log(`To: ${phone}`);
    console.log(`Message: "${smsBody}"`);
  }
  console.log('-------------------------\n');
}

main()
  .then(() => {
    console.log('Seeding completed successfully.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Seeding failed:', err);
    process.exit(1);
  });
