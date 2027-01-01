/**
 * Agina POS - System Clock Tamper Detection Service
 *
 * Tracks max_seen_utc in app_state. Flags backward jumps (> 5 min) or
 * forward jumps (> 12 hours) and blocks new orders until the owner confirms.
 */

import { getDb } from '../db/connection';
import { AuditService } from './audit.service';
import { cairoNowIso } from '../util/cairo';

const BACKWARD_TOLERANCE_MS = 5 * 60 * 1000;
const FORWARD_TOLERANCE_MS = 12 * 60 * 60 * 1000;

export interface ClockCheckResult {
  ok: boolean;
  flagged: boolean;
  reason?: string;
}

function getAppState<T = unknown>(key: string): T | null {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM app_state WHERE key = ?').get(key) as
    | { value_json: string | null }
    | undefined;
  if (!row || row.value_json == null) return null;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return null;
  }
}

function setAppState(key: string, value: unknown): void {
  const db = getDb();
  const now = cairoNowIso();
  db.prepare(`
    INSERT INTO app_state (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), now);
}

export const ClockService = {
  isClockFlagged(): boolean {
    return getAppState<number>('clock_flag') === 1;
  },

  getStatus(): { flagged: boolean; maxSeenUtc: string | null; flaggedAt: string | null } {
    return {
      flagged: this.isClockFlagged(),
      maxSeenUtc: getAppState<string>('max_seen_utc'),
      flaggedAt: getAppState<string>('clock_flag_at'),
    };
  },

  checkClock(now: Date = new Date()): ClockCheckResult {
    const db = getDb();
    const audit = new AuditService();

    if (this.isClockFlagged()) {
      return {
        ok: false,
        flagged: true,
        reason: 'ساعة الجهاز غير سليمة. نادي المالك',
      };
    }

    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const maxSeen = getAppState<string>('max_seen_utc');

    if (maxSeen) {
      const maxMs = new Date(maxSeen).getTime();
      if (!Number.isNaN(maxMs)) {
        let anomalyReason: string | null = null;
        if (nowMs < maxMs - BACKWARD_TOLERANCE_MS) {
          anomalyReason = `رجوع الساعة للخلف (${nowIso} < ${maxSeen})`;
        } else if (nowMs > maxMs + FORWARD_TOLERANCE_MS) {
          anomalyReason = `قفزة الساعة للأمام أكثر من ١٢ ساعة (${nowIso} > ${maxSeen})`;
        }

        if (anomalyReason) {
          const tx = db.transaction(() => {
            setAppState('clock_flag', 1);
            setAppState('clock_flag_at', nowIso);
            audit.log(null, 'clock_anomaly', 'app_state', 'clock_flag', {
              max_seen_utc: maxSeen,
              observed_utc: nowIso,
              reason: anomalyReason,
              severity: 'high',
            });
          });
          tx();
          return {
            ok: false,
            flagged: true,
            reason: anomalyReason,
          };
        }
      }
    }

    if (!maxSeen || nowMs > new Date(maxSeen).getTime()) {
      setAppState('max_seen_utc', nowIso);
    }

    return { ok: true, flagged: false };
  },

  confirmClockByOwner(ownerId: string, reason: string, now: Date = new Date()): void {
    const trimmed = (reason || '').trim();
    if (trimmed.length < 5) {
      throw new Error('لازم تكتب سبب تأكيد الساعة (٥ حروف على الأقل)');
    }
    const db = getDb();
    const audit = new AuditService();
    const nowIso = now.toISOString();

    const tx = db.transaction(() => {
      setAppState('clock_flag', 0);
      setAppState('clock_flag_at', null);
      setAppState('max_seen_utc', nowIso);
      audit.log(ownerId, 'clock_confirmed', 'app_state', 'clock_flag', {
        reason: trimmed,
        confirmed_utc: nowIso,
      });
    });
    tx();
  },
};
