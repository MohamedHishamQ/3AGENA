import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const ipcHandlers = new Map<string, (...args: any[]) => any>();
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => os.tmpdir(),
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => {
      ipcHandlers.set(channel, handler);
    },
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
  },
  BrowserWindow: class {},
}));

vi.mock('../electron/printing/documents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../electron/printing/documents')>();
  return {
    ...actual,
    scheduleAutoPrint: vi.fn(),
    scheduleHeldOrderPrint: vi.fn(),
  };
});

import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { cairoDayKey } from '../electron/util/cairo';
import { UserService, resetPinLockouts } from '../electron/services/user.service';
import { SessionService } from '../electron/services/session.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';
import { AuditService } from '../electron/services/audit.service';
import { ClockService } from '../electron/services/clock.service';
import { registerOrdersHandlers } from '../electron/ipc/orders.ipc';
import { registerAuditHandlers } from '../electron/ipc/audit.ipc';

describe('Phase 2: Cairo Time, Invoice Sequences, Tamper-Evident Audit & Clock Check', () => {
  let tmpDir: string;
  let dbPath: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let orderService: OrderService;
  let auditService: AuditService;

  beforeEach(() => {
    ipcHandlers.clear();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-phase2-'));
    dbPath = path.join(tmpDir, 'test.db');
    initDatabase(dbPath);
    runMigrations();
    resetPinLockouts();
    SessionService.clearSession();

    userService = new UserService();
    shiftService = new ShiftService();
    orderService = new OrderService();
    auditService = new AuditService();

    registerOrdersHandlers();
    registerAuditHandlers();
  });

  afterEach(() => {
    SessionService.clearSession();
    resetPinLockouts();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('2.1 Cairo Time & Invoice Sequences', () => {
    it('computes cairoDayKey accurately across summer (+3) and winter (+2) DST', () => {
      // 2027-07-01T21:30:00Z -> 2027-07-02 00:30 Cairo (UTC+3)
      expect(cairoDayKey(new Date('2027-07-01T21:30:00Z'))).toBe('2027-07-02');
      // 2027-01-15T22:30:00Z -> 2027-01-16 00:30 Cairo (UTC+2)
      expect(cairoDayKey(new Date('2027-01-15T22:30:00Z'))).toBe('2027-01-16');
      // 23:30 Cairo on July 5 -> 2027-07-05T20:30:00Z -> day_key = 2027-07-05
      expect(cairoDayKey(new Date('2027-07-05T20:30:00Z'))).toBe('2027-07-05');
    });

    it('allocates 50 sequential numbers on the same day with no duplicates or gaps', () => {
      const owner = userService.setupOwner('المالك', '123456');
      const shift = shiftService.openShift(owner.id, 10000);

      const numbers: number[] = [];
      for (let i = 0; i < 50; i++) {
        const res = orderService.createOrder({
          type: 'takeaway',
          shift_id: shift.id,
          user_id: owner.id,
          lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
        });
        numbers.push(res.dailyNumber);
      }
      expect(numbers).toEqual(Array.from({ length: 50 }, (_, idx) => idx + 1));
    });

    it('does not burn a sequence number when an order transaction rolls back', () => {
      const owner = userService.setupOwner('المالك', '123456');
      const shift = shiftService.openShift(owner.id, 10000);

      const first = orderService.createOrder({
        type: 'takeaway',
        shift_id: shift.id,
        user_id: owner.id,
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      });
      expect(first.dailyNumber).toBe(1);

      const db = getDb();
      const dayKey = cairoDayKey();
      expect(() => {
        db.transaction(() => {
          orderService.allocateDailyNumber(dayKey);
          throw new Error('simulated rollback');
        })();
      }).toThrow('simulated rollback');

      const second = orderService.createOrder({
        type: 'takeaway',
        shift_id: shift.id,
        user_id: owner.id,
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      });
      expect(second.dailyNumber).toBe(2);
    });

    it('sets PRAGMA synchronous = FULL (2) on connection', () => {
      const sync = getDb().pragma('synchronous') as Array<{ synchronous: number }>;
      expect(sync[0].synchronous).toBe(2);
    });
  });

  describe('2.2 Tamper-Evident Audit Chain', () => {
    it('blocks UPDATE and DELETE on audit_log via triggers', () => {
      const owner = userService.setupOwner('المالك', '123456');
      expect(owner.id).toBeTruthy();

      const db = getDb();
      expect(() => db.prepare("UPDATE audit_log SET action = 'x'").run()).toThrow(
        /غير قابل للتعديل/
      );
      expect(() => db.prepare('DELETE FROM audit_log').run()).toThrow(/غير قابل للحذف/);
    });

    it('detects tampering via verifyAuditChain() when a row is altered bypassing triggers', () => {
      userService.setupOwner('المالك', '123456');
      expect(auditService.verifyAuditChain().ok).toBe(true);

      // Copy DB, drop trigger on copy, modify row 1, and verify
      const copyPath = path.join(tmpDir, 'tampered.db');
      closeDatabase();
      fs.copyFileSync(dbPath, copyPath);

      const rawDb = new Database(copyPath);
      rawDb.exec('DROP TRIGGER audit_no_update');
      rawDb.prepare("UPDATE audit_log SET action = 'tampered' WHERE seq = 1").run();
      rawDb.close();

      initDatabase(copyPath);
      const check = auditService.verifyAuditChain();
      expect(check.ok).toBe(false);
      expect(check.brokenSeq).toBe(1);
    });

    it('rolls back the entire sale if writing to audit_log fails', () => {
      const owner = userService.setupOwner('المالك', '123456');
      const shift = shiftService.openShift(owner.id, 10000);

      // Force audit_log insert to fail via a temporary trigger
      const db = getDb();
      db.exec(`
        CREATE TRIGGER test_fail_audit BEFORE INSERT ON audit_log
        WHEN NEW.action = 'applied_discount'
        BEGIN SELECT RAISE(ABORT, 'simulated audit lock'); END;
      `);

      expect(() =>
        orderService.createOrder({
          type: 'takeaway',
          shift_id: shift.id,
          user_id: owner.id,
          discount_type: 'percent',
          discount_percent_bp: 1000,
          discount_reason: 'خصم تجربة الرولباك',
          lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
        })
      ).toThrow(/simulated audit lock/);

      const ordersCount = (db.prepare('SELECT COUNT(*) as cnt FROM orders').get() as { cnt: number }).cnt;
      expect(ordersCount).toBe(0);
    });

    it('exports audit CSV with UTC and Cairo timestamps for owner', () => {
      userService.setupOwner('المالك', '123456');
      const csv = auditService.exportToCsv(50);
      expect(csv).toContain('created_at_utc');
      expect(csv).toContain('created_at_cairo');
      expect(csv).toContain('setup_owner_created');
    });
  });

  describe('2.3 Clock Tamper Detection', () => {
    it('flags backward clock jump, blocks orders:create, and unlocks on owner confirmation', () => {
      const owner = userService.setupOwner('المالك', '123456');
      const shift = shiftService.openShift(owner.id, 10000);
      SessionService.setSession(owner);

      // Set max_seen_utc to 1 hour in the future, then checkClock at current time
      const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      getDb()
        .prepare("INSERT INTO app_state(key, value_json, updated_at) VALUES('max_seen_utc', ?, ?)")
        .run(JSON.stringify(future), future);

      const res = ClockService.checkClock(new Date());
      expect(res.ok).toBe(false);
      expect(res.flagged).toBe(true);

      const createHandler = ipcHandlers.get('orders:create')!;
      expect(() =>
        createHandler(
          {},
          {
            type: 'takeaway',
            shift_id: shift.id,
            user_id: owner.id,
            lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
          }
        )
      ).toThrow(/ساعة الجهاز غير سليمة/);

      ClockService.confirmClockByOwner(owner.id, 'تم ضبط ساعة الويندوز');
      expect(ClockService.isClockFlagged()).toBe(false);

      const created = createHandler(
        {},
        {
          type: 'takeaway',
          shift_id: shift.id,
          user_id: owner.id,
          lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
        }
      );
      expect(created.orderId).toBeTruthy();
    });

    it('does not flag a 2-hour forward jump (within 12-hour tolerance)', () => {
      const base = new Date('2027-01-01T10:00:00Z');
      expect(ClockService.checkClock(base).flagged).toBe(false);
      const twoHoursLater = new Date('2027-01-01T12:00:00Z');
      expect(ClockService.checkClock(twoHoursLater).flagged).toBe(false);
    });
  });

  describe('2.4 Deterministic List Ordering', () => {
    it('orders newest first and breaks created_at ties deterministically by id DESC', () => {
      const owner = userService.setupOwner('المالك', '123456');
      const shift = shiftService.openShift(owner.id, 10000);
      const db = getDb();

      const o1 = orderService.createOrder({
        id: '00000000-0000-4000-8000-000000000001',
        type: 'takeaway',
        status: 'held',
        shift_id: shift.id,
        user_id: owner.id,
        lines: [{ name_snapshot: 'أول', unit_price_snapshot: 5000, qty: 1 }],
      });
      const o2 = orderService.createOrder({
        id: '00000000-0000-4000-8000-000000000002',
        type: 'takeaway',
        status: 'held',
        shift_id: shift.id,
        user_id: owner.id,
        lines: [{ name_snapshot: 'تاني', unit_price_snapshot: 5000, qty: 1 }],
      });
      // Force identical created_at
      db.prepare("UPDATE orders SET created_at = '2027-01-01T12:00:00.000Z' WHERE id IN (?, ?)").run(
        o1.orderId,
        o2.orderId
      );

      const held = orderService.getHeldOrders() as Array<{ id: string }>;
      expect(held[0].id).toBe(o2.orderId);
      expect(held[1].id).toBe(o1.orderId);
    });
  });
});
