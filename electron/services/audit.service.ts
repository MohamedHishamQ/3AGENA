/**
 * Agina POS - Audit Log Service
 * 
 * Records every sensitive business action (voids, refunds, price changes, discounts, user updates).
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { logger } from './logger';

export interface AuditEntry {
  id: string;
  user_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details_json: string | null;
  created_at: string;
}

export class AuditService {
  log(
    userId: string | null,
    action: string,
    entity: string,
    entityId: string | null = null,
    details: Record<string, unknown> | null = null
  ): void {
    try {
      const db = getDb();
      const id = uuidv4();
      const detailsJson = details ? JSON.stringify(details) : null;
      db.prepare(`
        INSERT INTO audit_log (id, user_id, action, entity, entity_id, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(id, userId, action, entity, entityId, detailsJson);
      logger.info(`Audit: [${action}] on [${entity}:${entityId || '-'}] by user [${userId || 'system'}]`);
    } catch (error) {
      logger.error('Failed to write audit log:', error);
    }
  }

  getRecent(limit: number = 50): AuditEntry[] {
    const db = getDb();
    return db.prepare(`
      SELECT a.*, u.name AS user_name
      FROM audit_log a
      LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.created_at DESC
      LIMIT ?
    `).all(limit) as AuditEntry[];
  }
}
