import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { OrderService } from '../electron/services/order.service';

describe('Phase F: Orders board, history, void & refund', () => {
  let testDbPath: string;
  let ownerId: string;
  let managerId: string;
  let cashierId: string;
  let svc: OrderService;

  const insertTable = (id: string, name: string) => {
    getDb()
      .prepare(
        "INSERT OR IGNORE INTO tables (id, name, zone, status, created_at, updated_at) VALUES (?, ?, 'قاعة', 'free', datetime('now'), datetime('now'))"
      )
      .run(id, name);
  };

  const makePaidOrder = (opts: { userId?: string; total?: number } = {}) => {
    return svc.createOrder({
      type: 'takeaway',
      shift_id: shiftId(),
      user_id: ownerId,
      lines: [
        { item_id: null, name_snapshot: 'بيتزا', unit_price_snapshot: opts.total ?? 10000, qty: 1 },
      ],
      payments: [{ method: 'cash', amount: opts.total ?? 10000, received: opts.total ?? 10000, change: 0 }],
    });
  };

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-f-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();
    userService = new UserService();
    ownerId = userService.setupOwner('المالك', '1111').id;
    managerId = userService.createUser(ownerId, { name: 'مدير', role: 'manager', pin: '2222' }).id;
    cashierId = userService.createUser(ownerId, { name: 'كاشير', role: 'cashier', pin: '3333' }).id;
    svc = new OrderService();
  });

  let userService: UserService;

  const shiftId = () => {
    const db = getDb();
    const row = db.prepare("SELECT id FROM shifts WHERE status='open' LIMIT 1").get() as { id: string } | undefined;
    if (row) return row.id;
    const id = 'shift-f-1';
    db.prepare(
      "INSERT INTO shifts (id, user_id, opening_cash, status, created_at, updated_at) VALUES (?, ?, 0, 'open', datetime('now'), datetime('now'))"
    ).run(id, ownerId);
    return id;
  };

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      for (const suffix of ['-wal', '-shm']) {
        const f = `${testDbPath}${suffix}`;
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    } catch {
      // cleanup best-effort on windows
    }
  });

  describe('Active orders board', () => {
    it('lists open and held orders only (not paid/voided), with lines count', () => {
      const open = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف 1', unit_price_snapshot: 5000, qty: 2 }],
      });
      const held = svc.createOrder({
        type: 'takeaway',
        status: 'held',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف 2', unit_price_snapshot: 3000, qty: 1 }],
      });
      makePaidOrder();

      const active = svc.getActiveOrders() as { id: string; lines_count: number }[];
      const ids = active.map((o) => o.id);
      expect(ids).toContain(open.orderId);
      expect(ids).toContain(held.orderId);
      expect(active.length).toBe(2);
      const openRow = active.find((o) => o.id === open.orderId)!;
      expect(openRow.lines_count).toBe(1);
    });
  });

  describe('Order history', () => {
    it('lists paid orders with refund counters and date filter works', () => {
      makePaidOrder();
      makePaidOrder({});

      const yester = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'قديم', unit_price_snapshot: 2000, qty: 1 }],
        payments: [{ method: 'card', amount: 2000, received: 2000, change: 0 }],
      });
      getDb()
        .prepare("UPDATE orders SET paid_at = datetime('now', '-3 days') WHERE id = ?")
        .run(yester.orderId);

      const today = svc.listOrderHistory({ date: new Date().toISOString().slice(0, 10) }) as any[];
      expect(today.length).toBe(2);
      expect(today[0].refunds_count).toBe(0);
      expect(today[0].cashier_name).toBe('المالك');

      const all = svc.listOrderHistory({ limit: 10 }) as any[];
      expect(all.length).toBe(3);
    });
  });

  describe('Order details', () => {
    it('returns lines with modifier arrays plus payments and refunds', () => {
      const res = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [
          {
            item_id: null,
            name_snapshot: 'فطير',
            unit_price_snapshot: 5000,
            qty: 1,
            modifiers: [{ name_snapshot: 'جبنة', price_delta_snapshot: 1500 }],
          },
        ],
        payments: [{ method: 'cash', amount: 6500, received: 7000, change: 500 }],
      });
      const d = svc.getOrderDetails(res.orderId) as any;
      expect(d.daily_number).toBe(res.dailyNumber);
      expect(d.lines.length).toBe(1);
      expect(d.lines[0].modifiers[0].name).toBe('جبنة');
      expect(d.payments.length).toBe(1);
      expect(d.payments[0].change_amount).toBe(500);
      expect(d.refunds).toEqual([]);
    });

    it('returns null for missing order', () => {
      expect(svc.getOrderDetails('nope')).toBe(null);
    });
  });

  describe('Void an order', () => {
    it('owner voids an open order and frees the table', () => {
      insertTable('tbl-1', 'طاولة 5');
      const o = svc.createOrder({
        type: 'dine_in',
        table_id: 'tbl-1',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 5000, qty: 1 }],
      });
      getDb().prepare("UPDATE tables SET status = 'occupied' WHERE id = 'tbl-1'").run();

      svc.voidOrder(ownerId, o.orderId, 'خطأ في الطلب');
      const row = getDb().prepare('SELECT status, void_reason FROM orders WHERE id = ?').get(o.orderId) as any;
      expect(row.status).toBe('voided');
      expect(row.void_reason).toBe('خطأ في الطلب');
      const table = getDb().prepare('SELECT status FROM tables WHERE id = ?').get('tbl-1') as any;
      expect(table.status).toBe('free');
    });

    it('refuses to void a paid order (use refund instead)', () => {
      const p = makePaidOrder();
      expect(() => svc.voidOrder(ownerId, p.orderId, 'سبب')).toThrow();
    });

    it('reason is required', () => {
      const o = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 1000, qty: 1 }],
      });
      expect(() => svc.voidOrder(ownerId, o.orderId, '  ')).toThrow();
    });

    it('cashier needs a valid manager approver', () => {
      const o = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: cashierId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 1000, qty: 1 }],
      });
      expect(() => svc.voidOrder(cashierId, o.orderId, 'سبب')).toThrow();
      expect(() => svc.voidOrder(cashierId, o.orderId, 'سبب', cashierId)).toThrow();
      svc.voidOrder(cashierId, o.orderId, 'سبب', managerId);
      const row = getDb().prepare('SELECT status FROM orders WHERE id = ?').get(o.orderId) as any;
      expect(row.status).toBe('voided');
    });
  });

  describe('Refunds', () => {
    it('manager full refund -> refunded', () => {
      const p = makePaidOrder({ total: 10000 });
      const r = svc.refundOrder(ownerId, p.orderId, 10000, 'منتج معيب');
      expect(r.status).toBe('refunded');
      const d = svc.getOrderDetails(p.orderId) as any;
      expect(d.refunds.length).toBe(1);
      expect(d.refunds[0].amount).toBe(10000);
      expect(d.refunds[0].reason).toBe('منتج معيب');
    });

    it('partial refund -> partially_refunded and blocks over-refund', () => {
      const p = makePaidOrder({ total: 10000 });
      const r = svc.refundOrder(ownerId, p.orderId, 3000, 'بند ناقص');
      expect(r.status).toBe('partially_refunded');
      expect(() => svc.refundOrder(ownerId, p.orderId, 8000, 'مطالبة')).toThrow();
      const r2 = svc.refundOrder(ownerId, p.orderId, 7000, 'باقي المطالبة');
      expect(r2.status).toBe('refunded');
    });

    it('invalid amounts are rejected', () => {
      const p = makePaidOrder({ total: 10000 });
      expect(() => svc.refundOrder(ownerId, p.orderId, 0, 'سبب')).toThrow();
      expect(() => svc.refundOrder(ownerId, p.orderId, -500, 'سبب')).toThrow();
      expect(() => svc.refundOrder(ownerId, p.orderId, 20000, 'سبب')).toThrow();
    });

    it('cashier requires an authenticated manager approval', () => {
      const p = makePaidOrder({ total: 10000 });
      expect(() => svc.refundOrder(cashierId, p.orderId, 5000, 'سبب')).toThrow();
      expect(() => svc.refundOrder(cashierId, p.orderId, 5000, 'سبب', ownerId)).not.toThrow();
      const d = svc.getOrderDetails(p.orderId) as any;
      expect(d.refunds[0].user_id).toBe(ownerId);
    });

    it('unpaid/open orders cannot be refunded', () => {
      const o = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 1000, qty: 1 }],
      });
      expect(() => svc.refundOrder(ownerId, o.orderId, 500, 'سبب')).toThrow();
    });
  });

  describe('Audit integration', () => {
    it('void and refund are audit-logged with actor', () => {
      const p = makePaidOrder({ total: 5000 });
      svc.refundOrder(ownerId, p.orderId, 5000, 'خلط اصناف');
      const logs = getDb()
        .prepare("SELECT action FROM audit_log WHERE entity = 'orders' ORDER BY created_at DESC LIMIT 5")
        .all() as { action: string }[];
      expect(logs.some((l) => l.action === 'order_refunded')).toBe(true);

      const o = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId(),
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 1000, qty: 1 }],
      });
      svc.voidOrder(ownerId, o.orderId, 'خطأ');
      const logs2 = getDb()
        .prepare("SELECT action FROM audit_log WHERE action = 'order_voided'")
        .all() as { action: string }[];
      expect(logs2.length).toBe(1);
    });
  });
});
