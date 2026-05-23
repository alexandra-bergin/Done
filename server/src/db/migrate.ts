import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { logger } from '../lib/logger.js';
import { getDb } from './client.js';

const db = getDb();
migrate(db, { migrationsFolder: './drizzle' });
logger.info('Migrations applied.');
