/**
 * Agina POS - Tables Service (Dine-in)
 *
 * Phase D (list) and Phase F (management) support for dining tables.
 */

import { getDb } from '../db/connection';
import { logger } from './logger';

export interface TableRow {
  id: string;
  name: string;
  zone: string | null;
  sort_order: number;
  status: 'free' | 'occupied';
}

export class TablesService {
  /**
   * List all active tables ordered by zone then sort_order
   */
  list(): TableRow[] {
    const db = getDb();
    return db.prepare(`
      SELECT id, name, zone, sort_order, status
      FROM tables
      WHERE deleted_at IS NULL
      ORDER BY zone, sort_order
    `).all() as TableRow[];
  }

  /**
   * Create a new table
   */
  create(name: string, zone?: string): TableRow {
    const db = getDb();
    const id = `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const row = db.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) + 1 as next FROM tables WHERE deleted_at IS NULL
    `).get() as { next: number };
    db.prepare(`
      INSERT INTO tables (id, name, zone, sort_order, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'free', datetime('now'), datetime('now'))
    `).run(id, name, zone || null, row.next);
    logger.info(`Table created: ${name}`);
    return db.prepare('SELECT * FROM tables WHERE id = ? AND deleted_at IS NULL').get(id) as TableRow;
  }

  /**
   * Update a table
   */
  update(id: string, updates: { name?: string; zone?: string; sort_order?: number }): void {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM tables WHERE id = ?').get(id) as TableRow | undefined;
    if (!existing) throw new Error('Table not found');
    db.prepare(`
      UPDATE tables
      SET name = ?, zone = ?, sort_order = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      updates.name ?? existing.name,
      updates.zone ?? existing.zone,
      updates.sort_order ?? existing.sort_order,
      id
    );
  }

  /**
   * Soft delete a table
   */
  delete(id: string): void {
    const db = getDb();
    db.prepare("UPDATE tables SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(id);
  }
}
