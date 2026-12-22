/**
 * Agina POS - Settings Service
 * 
 * Manages application settings stored in the settings table.
 * Settings are stored as JSON values with string keys.
 */

import { getDb } from '../db/connection';
import { logger } from './logger';

export class SettingsService {
  /**
   * Get a single setting value by key
   */
  get(key: string): unknown {
    const db = getDb();
    const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as { value_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return null;
    }
  }

  /**
   * Set a single setting value
   */
  set(key: string, value: unknown): void {
    const db = getDb();
    const json = JSON.stringify(value);
    db.prepare(
      'INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, datetime(\'now\')) ON CONFLICT(key) DO UPDATE SET value_json = ?, updated_at = datetime(\'now\')'
    ).run(key, json, json);
    logger.info(`Setting updated: ${key}`);
  }

  /**
   * Get all settings as a key-value object
   */
  getAll(): Record<string, unknown> {
    const db = getDb();
    const rows = db.prepare('SELECT key, value_json FROM settings').all() as { key: string; value_json: string }[];
    const result: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        result[row.key] = JSON.parse(row.value_json);
      } catch {
        result[row.key] = null;
      }
    }
    return result;
  }
}
