/**
 * Agina POS - Phase 1 Shift Isolation & Closed-Shift Protection Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';

describe('Phase 1: Shifts in Order History & Closed-Shift Protection', () => {
  let tmpDir: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let orderService: OrderService;
  let ownerId: string;
  let cashierId: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-p1-'));
    initDatabase(path.join(tmpDir, 'test.db'));
    runMigrations();
    userService = new UserService();
    shiftService = new ShiftService();
    orderService = new OrderService();

    const owner = userService.setupOwner('المالك', '1234');
    ownerId = owner.id;
    const cashier = userService.createUser(ownerId, {
      name: 'كاشير 1',
      role: 'cashier',
      pin: '5678',
    });
    cashierId = cashier.id;
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults history to current open shift and restricts cashier in backend', () => {
    const s1 = shiftService.openShift(ownerId, 10000);
    const o1 = orderService.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: s1.id,
      user_id: ownerId,
      lines: [{ name_snapshot: 'فطير شرقي', unit_price_snapshot: 10000, qty: 1 }],
      payments: [{ method: 'cash', amount: 10000, received: 10000, change: 0 }],
    });
    shiftService.closeShift(s1.id, ownerId, 20000);

    const s2 = shiftService.openShift(cashierId, 5000);
    const o2 = orderService.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: s2.id,
      user_id: cashierId,
      lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 8000, qty: 1 }],
      payments: [{ method: 'cash', amount: 8000, received: 8000, change: 0 }],
    });

    // Default history returns ONLY shift 2's order
    const defaultHist = orderService.listOrderHistory({}) as any[];
    expect(defaultHist).toHaveLength(1);
    expect(defaultHist[0].id).toBe(o2.orderId);
    expect(defaultHist[0].order_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Cashier trying to pass allShifts: true is still restricted to shift 2
    const cashierHist = orderService.listOrderHistory({ allShifts: true, actorRole: 'cashier' }) as any[];
    expect(cashierHist).toHaveLength(1);
    expect(cashierHist[0].id).toBe(o2.orderId);

    // Manager can query allShifts and filter by order number
    const managerAll = orderService.listOrderHistory({ allShifts: true, actorRole: 'owner' }) as any[];
    expect(managerAll).toHaveLength(2);
    expect(managerAll.some((r) => r.id === o1.orderId && r.shift_status === 'closed')).toBe(true);

    const byNum = orderService.listOrderHistory({ orderNumber: 1, actorRole: 'owner' }) as any[];
    expect(byNum.length).toBeGreaterThanOrEqual(1);
    expect(byNum[0].order_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('records refunds on a closed-shift order against the CURRENT open shift without mutating the closed shift', () => {
    const s1 = shiftService.openShift(ownerId, 10000);
    const o1 = orderService.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: s1.id,
      user_id: ownerId,
      lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 15000, qty: 1 }],
      payments: [{ method: 'cash', amount: 15000, received: 15000, change: 0 }],
    });
    const closedBefore = shiftService.closeShift(s1.id, ownerId, 25000);

    const s2 = shiftService.openShift(cashierId, 10000);
    orderService.refundOrder(cashierId, o1.orderId, 5000, 'شكوى عميل', ownerId);

    // Closed shift 1 MUST remain completely unchanged!
    const closedAfter = shiftService.getShiftSummary(s1.id);
    expect(closedAfter.cash_refunds).toBe(0);
    expect(closedAfter.expected_cash).toBe(closedBefore.expected_cash);

    // Current shift 2 absorbs the refund
    const s2Summary = shiftService.getShiftSummary(s2.id);
    expect(s2Summary.cash_refunds).toBe(5000);
    expect(s2Summary.expected_cash).toBe(10000 - 5000);

    const auditRow = getDb()
      .prepare("SELECT * FROM audit_log WHERE action = 'closed_shift_order_refunded' AND entity_id = ?")
      .get(o1.orderId) as any;
    expect(auditRow).toBeTruthy();
  });

  it('collects a payment difference on a closed-shift order against the current shift with idempotency', () => {
    const s1 = shiftService.openShift(ownerId, 10000);
    const o1 = orderService.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: s1.id,
      user_id: ownerId,
      lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 10000, qty: 1 }],
      payments: [{ method: 'cash', amount: 10000, received: 10000, change: 0 }],
    });
    const closedBefore = shiftService.closeShift(s1.id, ownerId, 20000);

    const s2 = shiftService.openShift(cashierId, 5000);
    // Cashier without approval must fail
    expect(() =>
      orderService.collectDifference(cashierId, o1.orderId, 2000, 'cash', 'فرق توصيل')
    ).toThrow();

    // Idempotent collection with manager approval
    const r1 = orderService.collectDifference(
      cashierId,
      o1.orderId,
      2000,
      'cash',
      'فرق توصيل',
      ownerId,
      'idem-diff-1'
    );
    const r2 = orderService.collectDifference(
      cashierId,
      o1.orderId,
      2000,
      'cash',
      'فرق توصيل',
      ownerId,
      'idem-diff-1'
    );
    expect(r1.paymentId).toBe(r2.paymentId);
    expect(r2.duplicate).toBe(true);

    // Closed shift 1 untouched
    expect(shiftService.getShiftSummary(s1.id).cash_sales).toBe(closedBefore.cash_sales);
    // Current shift 2 received the difference once
    expect(shiftService.getShiftSummary(s2.id).cash_sales).toBe(2000);
  });

  it('blocks cashier void/edit of a closed-shift order without manager approval and audits manager override', () => {
    const s1 = shiftService.openShift(ownerId, 10000);
    const o1 = orderService.createOrder({
      type: 'takeaway',
      status: 'held',
      shift_id: s1.id,
      user_id: ownerId,
      lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 10000, qty: 1 }],
    });
    shiftService.closeShift(s1.id, ownerId, 10000);
    shiftService.openShift(cashierId, 5000);

    expect(() =>
      orderService.updateOrder(o1.orderId, {
        type: 'takeaway',
        status: 'held',
        shift_id: s1.id,
        user_id: cashierId,
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 12000, qty: 1 }],
      })
    ).toThrow();

    orderService.voidOrder(cashierId, o1.orderId, 'خطأ إدخال', ownerId);
    const audit = getDb()
      .prepare("SELECT * FROM audit_log WHERE action = 'closed_shift_order_voided' AND entity_id = ?")
      .get(o1.orderId);
    expect(audit).toBeTruthy();
  });
});
