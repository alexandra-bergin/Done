import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

let _db: BetterSQLite3Database<typeof schema> | undefined;
let _sqlite: Database.Database | undefined;

function resolveDbPath(): string {
  const url = process.env.DATABASE_URL ?? 'file:./data/family.db';
  return url.replace(/^file:/, '');
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  if (!_db) {
    _sqlite = new Database(resolveDbPath());
    _sqlite.pragma('journal_mode = WAL');
    _sqlite.pragma('wal_autocheckpoint = 1000');
    _sqlite.pragma('foreign_keys = ON');
    _db = drizzle(_sqlite, { schema });
  }
  return _db;
}

export function closeDb(): void {
  _sqlite?.close();
  _sqlite = undefined;
  _db = undefined;
}

export { schema };
