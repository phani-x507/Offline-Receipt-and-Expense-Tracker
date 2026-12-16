import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from './schema';

export const DATABASE_NAME = 'receipt-tracker.db';

/**
 * Change listener must be enabled for drizzle's `useLiveQuery` to push updates
 * to screens whenever the data changes.
 */
export const sqliteDb = openDatabaseSync(DATABASE_NAME, {
  enableChangeListener: true,
});

sqliteDb.execSync('PRAGMA journal_mode = WAL;');
sqliteDb.execSync('PRAGMA foreign_keys = ON;');

export const db = drizzle(sqliteDb, { schema });
