/**
 * Agina POS - Database Migration System
 * 
 * Runs versioned SQL migration files in order at startup.
 * Each migration runs inside a transaction for safety.
 * The current version is tracked in a migrations table.
 */

import fs from 'fs';
import path from 'path';
import { getDb } from './connection';
import { logger } from '../services/logger';
import { cairoDayKey, parseUtcDate } from '../util/cairo';

function resolveMigrationsDir(): string | null {
  const candidates = [
    path.join(__dirname, 'migrations'),
    path.join(__dirname, '../../electron/db/migrations'),
    path.join(process.cwd(), 'electron/db/migrations'),
    path.join(process.cwd(), 'dist-electron/db/migrations'),
    typeof process.resourcesPath !== 'undefined' ? path.join(process.resourcesPath, 'migrations') : '',
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      const sqlFiles = fs.readdirSync(dir).filter(f => f.endsWith('.sql'));
      if (sqlFiles.length > 0) {
        return dir;
      }
    }
  }
  return null;
}

/**
 * Run all pending migrations in order
 */
export function runMigrations(): void {
  const db = getDb();

  // Create the migrations tracking table if it doesn't exist
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Get current version
  const currentVersion = db.prepare(
    'SELECT COALESCE(MAX(version), 0) as version FROM migrations'
  ).get() as { version: number };

  const migrationsDir = resolveMigrationsDir();
  
  if (!migrationsDir) {
    logger.warn('No migrations directory with SQL files found, skipping');
    return;
  }

  logger.info(`Loading migrations from: ${migrationsDir}`);

  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    // Extract version number from filename (e.g., "001_init.sql" -> 1)
    const match = file.match(/^(\d+)_/);
    if (!match) {
      logger.warn(`Skipping migration file with invalid name: ${file}`);
      continue;
    }

    const version = parseInt(match[1], 10);
    if (version <= currentVersion.version) {
      continue; // Already applied
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    const requiresFkOff = /^--\s*requires:\s*foreign_keys_off\b/im.test(sql) || version === 13;

    logger.info(`Running migration ${version}: ${file}${requiresFkOff ? ' (foreign_keys=OFF)' : ''}`);

    if (requiresFkOff) {
      db.pragma('foreign_keys = OFF');
    }

    // Run migration in a transaction
    const runMigration = db.transaction(() => {
      db.exec(sql);
      if (version === 9) {
        // Backfill orders.day_key and invoice_sequences using JS Africa/Cairo timezone
        const orders = db
          .prepare('SELECT id, created_at, daily_number FROM orders WHERE day_key IS NULL')
          .all() as Array<{ id: string; created_at: string; daily_number: number }>;
        const updateOrderDayKey = db.prepare('UPDATE orders SET day_key = ? WHERE id = ?');
        const maxPerDay = new Map<string, number>();

        for (const o of orders) {
          const dk = cairoDayKey(parseUtcDate(o.created_at));
          updateOrderDayKey.run(dk, o.id);
          const prev = maxPerDay.get(dk) ?? 0;
          if (o.daily_number > prev) {
            maxPerDay.set(dk, o.daily_number);
          }
        }

        const upsertSeq = db.prepare(`
          INSERT INTO invoice_sequences(day_key, next_number) VALUES(?, ?)
          ON CONFLICT(day_key) DO UPDATE SET next_number = MAX(next_number, excluded.next_number)
        `);
        for (const [dk, maxNum] of maxPerDay.entries()) {
          upsertSeq.run(dk, maxNum);
        }
      }
      if (version === 13) {
        // Safely rebuild payments to allow 'partner_account' regardless of whether 005_phase_1_2_3 ran
        const cols = (db.pragma('table_info(payments)') as Array<{ name: string }>).map((c) => c.name);
        const hasIdempotency = cols.includes('idempotency_key');
        const hasPaymentType = cols.includes('payment_type');
        db.exec(`
          CREATE TABLE payments_new (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL REFERENCES orders(id),
            method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'wallet', 'partner_account')),
            amount INTEGER NOT NULL,
            received INTEGER NOT NULL DEFAULT 0,
            change_amount INTEGER NOT NULL DEFAULT 0,
            shift_id TEXT REFERENCES shifts(id),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            idempotency_key TEXT,
            payment_type TEXT NOT NULL DEFAULT 'order'
          );
          INSERT INTO payments_new (
            id, order_id, method, amount, received, change_amount, shift_id, created_at, idempotency_key, payment_type
          )
          SELECT
            id, order_id, method, amount, received, change_amount, shift_id, created_at,
            ${hasIdempotency ? 'idempotency_key' : 'NULL'},
            ${hasPaymentType ? 'payment_type' : "'order'"}
          FROM payments;
          DROP TABLE payments;
          ALTER TABLE payments_new RENAME TO payments;
          CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
          CREATE INDEX IF NOT EXISTS idx_payments_shift_method ON payments(shift_id, method);
          CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency
            ON payments(idempotency_key)
            WHERE idempotency_key IS NOT NULL;
        `);
      }
      if (requiresFkOff) {
        const fkViolations = db.pragma('foreign_key_check') as unknown[];
        if (Array.isArray(fkViolations) && fkViolations.length > 0) {
          throw new Error(`Foreign key check failed in ${file}: ${JSON.stringify(fkViolations)}`);
        }
      }
      db.prepare(
        'INSERT INTO migrations (version, name) VALUES (?, ?)'
      ).run(version, file);
    });

    try {
      runMigration();
      logger.info(`Migration ${version} applied successfully`);
    } catch (error) {
      logger.error(`Migration ${version} failed:`, error);
      throw error; // Stop startup on migration failure
    } finally {
      if (requiresFkOff) {
        db.pragma('foreign_keys = ON');
      }
    }
  }
}
