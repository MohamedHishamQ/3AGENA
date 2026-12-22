/**
 * Agina POS - Database IPC Handlers
 */

import { ipcMain } from 'electron';
import { getDb } from '../db/connection';

export function registerDbHandlers(): void {
  ipcMain.handle('db:healthCheck', () => {
    try {
      const db = getDb();
      const version = db.prepare(
        'SELECT COALESCE(MAX(version), 0) as version FROM migrations'
      ).get() as { version: number };
      const tables = db.prepare(
        "SELECT count(*) as count FROM sqlite_master WHERE type='table'"
      ).get() as { count: number };
      return { ok: true, version: version.version, tables: tables.count };
    } catch (error) {
      return { ok: false, version: 0, tables: 0, error: String(error) };
    }
  });
}
