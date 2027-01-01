/**
 * Agina POS - Tamper-Evident Audit Log Service
 *
 * Records every sensitive business action with a SHA-256 hash chain.
 * Never swallows write errors: if audit logging fails, the enclosing transaction rolls back.
 */

import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { cairoDisplay, cairoNowIso } from '../util/cairo';
import { logger } from './logger';

export interface AuditEntry {
  id: string;
  user_id: string | null;
  user_name?: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details_json: string | null;
  created_at: string;
  seq?: number | null;
  prev_hash?: string | null;
  row_hash?: string | null;
  device_id?: string | null;
  severity?: string | null;
}

export interface AuditChainVerification {
  ok: boolean;
  checkedCount: number;
  brokenSeq?: number;
  reason?: string;
}

export function computeAuditRowHash(params: {
  prevHash: string;
  seq: number;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  detailsJson: string | null;
  createdAt: string;
}): string {
  const payload = [
    params.prevHash,
    String(params.seq),
    params.userId ?? '',
    params.action,
    params.entity,
    params.entityId ?? '',
    params.detailsJson ?? '',
    params.createdAt,
  ].join('|');
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

export class AuditService {
  log(
    userId: string | null,
    action: string,
    entity: string,
    entityId: string | null = null,
    details: Record<string, unknown> | null = null,
    options?: { deviceId?: string | null; severity?: 'low' | 'normal' | 'high' }
  ): void {
    const db = getDb();
    const id = uuidv4();
    const detailsJson = details ? JSON.stringify(details) : null;
    const createdAt = cairoNowIso();
    const severity =
      options?.severity ??
      (details && typeof details.severity === 'string' ? details.severity : 'normal');
    const deviceId = options?.deviceId ?? null;

    const last = db
      .prepare('SELECT seq, row_hash FROM audit_log WHERE seq IS NOT NULL ORDER BY seq DESC LIMIT 1')
      .get() as { seq: number; row_hash: string } | undefined;

    const seq = (last?.seq ?? 0) + 1;
    const prevHash = last?.row_hash ?? 'GENESIS';
    const rowHash = computeAuditRowHash({
      prevHash,
      seq,
      userId,
      action,
      entity,
      entityId,
      detailsJson,
      createdAt,
    });

    db.prepare(`
      INSERT INTO audit_log (
        id, user_id, action, entity, entity_id, details_json, created_at,
        seq, prev_hash, row_hash, device_id, severity
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      userId,
      action,
      entity,
      entityId,
      detailsJson,
      createdAt,
      seq,
      prevHash,
      rowHash,
      deviceId,
      severity
    );

    logger.info(`Audit: [${action}] on [${entity}:${entityId || '-'}] by user [${userId || 'system'}]`);
  }

  getRecent(limit: number = 50): AuditEntry[] {
    const db = getDb();
    return db
      .prepare(`
        SELECT a.*, u.name AS user_name
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ?
      `)
      .all(limit) as AuditEntry[];
  }

  verifyAuditChain(): AuditChainVerification {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, user_id, action, entity, entity_id, details_json, created_at, seq, prev_hash, row_hash
         FROM audit_log
         WHERE seq IS NOT NULL
         ORDER BY seq ASC`
      )
      .all() as Array<{
      id: string;
      user_id: string | null;
      action: string;
      entity: string;
      entity_id: string | null;
      details_json: string | null;
      created_at: string;
      seq: number;
      prev_hash: string;
      row_hash: string;
    }>;

    let expectedPrevHash = 'GENESIS';
    let expectedSeq = 1;

    for (const row of rows) {
      if (row.seq !== expectedSeq) {
        return {
          ok: false,
          checkedCount: rows.length,
          brokenSeq: row.seq,
          reason: `تسلسل سجل التدقيق مكسور عند رقم ${row.seq} (المتوقع ${expectedSeq})`,
        };
      }
      if (row.prev_hash !== expectedPrevHash) {
        return {
          ok: false,
          checkedCount: rows.length,
          brokenSeq: row.seq,
          reason: `ترابط الهاش مكسور عند رقم ${row.seq}`,
        };
      }
      const computed = computeAuditRowHash({
        prevHash: row.prev_hash,
        seq: row.seq,
        userId: row.user_id,
        action: row.action,
        entity: row.entity,
        entityId: row.entity_id,
        detailsJson: row.details_json,
        createdAt: row.created_at,
      });
      if (row.row_hash !== computed) {
        return {
          ok: false,
          checkedCount: rows.length,
          brokenSeq: row.seq,
          reason: `تم تعديل صف التدقيق رقم ${row.seq}`,
        };
      }
      expectedPrevHash = row.row_hash;
      expectedSeq += 1;
    }

    return { ok: true, checkedCount: rows.length };
  }

  exportToCsv(limit: number = 5000): string {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT a.*, u.name AS user_name
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.user_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ?
      `)
      .all(limit) as AuditEntry[];

    const csvEsc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };

    const header = [
      'seq',
      'created_at_utc',
      'created_at_cairo',
      'user_name',
      'action',
      'entity',
      'entity_id',
      'severity',
      'details_json',
      'row_hash',
    ].join(',');

    const lines = rows.map((r) =>
      [
        csvEsc(r.seq ?? ''),
        csvEsc(r.created_at),
        csvEsc(cairoDisplay(r.created_at)),
        csvEsc(r.user_name ?? 'system'),
        csvEsc(r.action),
        csvEsc(r.entity),
        csvEsc(r.entity_id ?? ''),
        csvEsc(r.severity ?? 'normal'),
        csvEsc(r.details_json ?? ''),
        csvEsc(r.row_hash ?? ''),
      ].join(',')
    );

    return '\uFEFF' + [header, ...lines].join('\r\n');
  }
}
