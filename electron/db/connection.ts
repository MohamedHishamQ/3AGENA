/**
 * Agina POS - Database Connection
 * 
 * Manages the SQLite database connection using better-sqlite3.
 * Uses WAL mode for crash safety and better concurrent read performance.
 * All money values are stored as integer piasters (1 EGP = 100 piasters).
 */

import Database from 'better-sqlite3';
import { logger } from '../services/logger';

let db: Database.Database | null = null;

/**
 * Initialize the SQLite database connection
 * @param dbPath - Full path to the database file
 */
export function initDatabase(dbPath: string): void {
  if (db) {
    logger.warn('Database already initialized');
    return;
  }

  db = new Database(dbPath);

  // Enable WAL mode for crash safety and performance
  db.pragma('journal_mode = WAL');

  // Ensure durability on power loss
  db.pragma('synchronous = FULL');

  // Enable foreign keys
  db.pragma('foreign_keys = ON');

  // Reasonable busy timeout (5 seconds)
  db.pragma('busy_timeout = 5000');

  // Run startup integrity check and log result
  try {
    const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const status = integrity?.[0]?.integrity_check ?? 'unknown';
    logger.info(`Database integrity_check: ${status}`);
  } catch (err) {
    logger.error('Database integrity_check failed:', err);
  }

  logger.info('Database initialized with WAL mode (synchronous=FULL)');
}

/**
 * Get the database instance. Throws if not initialized.
 */
export function getDb(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

/**
 * Close the database connection gracefully
 */
export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
    logger.info('Database connection closed');
  }
}
