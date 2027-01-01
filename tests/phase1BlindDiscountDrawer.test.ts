import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Capture IPC handlers registered via ipcMain.handle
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
import { UserService, resetPinLockouts } from '../electron/services/user.service';
import { SessionService } from '../electron/services/session.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';
import { registerShiftsHandlers } from '../electron/ipc/shifts.ipc';
import { registerOrdersHandlers } from '../electron/ipc/orders.ipc';
import { registerPrintHandlers } from '../electron/ipc/print.ipc';
import { registerReportsIPC } from '../electron/ipc/reports.ipc';

describe('Phase 1: Blind Count, Backend Discount Limit & Drawer No-Sale', () => {
  let tmpDir: string;
  let dbPath: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let orderService: OrderService;

  beforeEach(() => {
    ipcHandlers.clear();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-phase1-'));
    dbPath = path.join(tmpDir, 'test.db');
    initDatabase(dbPath);
    runMigrations();
    resetPinLockouts();
    SessionService.clearSession();

    userService = new UserService();
    shiftService = new ShiftService();
    orderService = new OrderService();

    registerShiftsHandlers();
    registerOrdersHandlers();
    registerPrintHandlers();
    registerReportsIPC();
  });

  afterEach(() => {
    SessionService.clearSession();
    resetPinLockouts();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function setupUsers() {
    const owner = userService.setupOwner('المالك', '123456');
    const manager = userService.createUser(owner.id, {
      name: 'المدير',
      role: 'manager',
      pin: '223344',
      max_discount_percent: 10,
    });
    const cashier = userService.createUser(owner.id, {
      name: 'الكاشير',
      role: 'cashier',
      pin: '5678',
      max_discount_percent: 10,
    });
    return { owner, manager, cashier };
  }

  function invoke(channel: string, ...args: any[]) {
    const handler = ipcHandlers.get(channel);
    if (!handler) throw new Error(`Missing IPC handler: ${channel}`);
    return handler({}, ...args);
  }

  describe('1.1 Blind Count', () => {
    it('blocks cashier from calling shifts:getSummary', () => {
      const { cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, [{ denomination_piasters: 10000, qty: 2 }]);
      expect(() => invoke('shifts:getSummary', shift.id)).toThrow(/صلاحية/);
    });

    it('rejects shifts:close with counted_cash without denominations', () => {
      const { cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, [{ denomination_piasters: 10000, qty: 2 }]);
      expect(() => invoke('shifts:close', shift.id, { counted_cash: 20000 })).toThrow();
      expect(() => invoke('shifts:close', shift.id, cashier.id, 20000)).toThrow();
    });

    it('returns no expected_cash, difference, or cash_sales in shifts:close response and does not enqueue print_jobs', () => {
      const { cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, [{ denomination_piasters: 10000, qty: 2 }]);

      const res = invoke('shifts:close', shift.id, [
        { denomination_piasters: 20000, qty: 3 },
        { denomination_piasters: 5000, qty: 4 },
      ]);

      expect(res.closing_counted_total).toBe(80000);
      expect('expected_cash' in res).toBe(false);
      expect('difference' in res).toBe(false);
      expect('cash_sales' in res).toBe(false);

      const db = getDb();
      const printJobs = db.prepare('SELECT COUNT(*) as cnt FROM print_jobs').get() as { cnt: number };
      expect(printJobs.cnt).toBe(0);
    });

    it('stores sum(qty*value) and computes owner difference = closing_counted_total - expected_cash', () => {
      const { owner, cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, [{ denomination_piasters: 10000, qty: 5 }]); // 500 EGP

      invoke('shifts:close', shift.id, [
        { denomination_piasters: 20000, qty: 3 }, // 600 EGP
        { denomination_piasters: 5000, qty: 4 },  // 200 EGP -> total 800 EGP
      ]);

      SessionService.setSession(owner);
      const summary = invoke('shifts:getSummary', shift.id);
      expect(summary.shift.closing_counted_total).toBe(80000);
      expect(summary.difference).toBe(80000 - summary.expected_cash);
    });

    it('fails close if an open order exists, and succeeds if the order is held', () => {
      const { cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, [{ denomination_piasters: 10000, qty: 1 }]);

      const { orderId } = orderService.createOrder({
        type: 'takeaway',
        status: 'open',
        shift_id: shift.id,
        user_id: cashier.id,
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      });

      expect(() =>
        invoke('shifts:close', shift.id, [{ denomination_piasters: 10000, qty: 1 }])
      ).toThrow(/أوردرات مفتوحة/);

      // Move order to held -> close should succeed
      getDb().prepare("UPDATE orders SET status = 'held' WHERE id = ?").run(orderId);
      const res = invoke('shifts:close', shift.id, [{ denomination_piasters: 10000, qty: 1 }]);
      expect(res.status).toBe('closed');
    });
  });

  describe('1.2 Backend Discount Limit', () => {
    it('rejects cashier 50% discount without approval token', () => {
      const { cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, 10000);

      expect(() =>
        invoke('orders:create', {
          type: 'takeaway',
          shift_id: shift.id,
          user_id: cashier.id,
          discount_type: 'percent',
          discount_value: 50,
          discount_reason: 'عميل دائم في المطعم',
          lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 10000, qty: 1 }],
        })
      ).toThrow(/موافقة/);
    });

    it('accepts cashier 50% discount with valid owner token and records new integer columns without writing old discount_value', () => {
      const { owner, cashier } = setupUsers();
      const token = SessionService.issueApprovalToken(owner);
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, 10000);

      const res = invoke(
        'orders:create',
        {
          type: 'takeaway',
          shift_id: shift.id,
          user_id: cashier.id,
          discount_type: 'percent',
          discount_percent_bp: 5000,
          discount_reason: 'خصم بموافقة المالك',
          lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 10000, qty: 1 }],
        },
        token
      );

      const row = getDb()
        .prepare(
          'SELECT discount_value, discount_percent_bp, discount_value_piasters, discount_approved_by, discount_reason FROM orders WHERE id = ?'
        )
        .get(res.orderId) as any;

      expect(row.discount_value).toBeNull();
      expect(row.discount_percent_bp).toBe(5000);
      expect(row.discount_value_piasters).toBe(5000);
      expect(row.discount_approved_by).toBe(owner.id);
      expect(row.discount_reason).toBe('خصم بموافقة المالك');

      const audit = getDb()
        .prepare("SELECT details_json FROM audit_log WHERE action = 'applied_discount' AND entity_id = ?")
        .get(res.orderId) as { details_json: string } | undefined;
      expect(audit).toBeDefined();
      const parsed = JSON.parse(audit!.details_json);
      expect(parsed.percent_bp).toBe(5000);
      expect(parsed.amount_piasters).toBe(5000);
      expect(parsed.approved_by).toBe(owner.id);
      expect(parsed.reason).toBe('خصم بموافقة المالك');
    });

    it('rejects discount greater than order subtotal and writes no order', () => {
      const { owner } = setupUsers();
      SessionService.setSession(owner);
      const shift = shiftService.openShift(owner.id, 10000);

      expect(() =>
        invoke('orders:create', {
          type: 'takeaway',
          shift_id: shift.id,
          user_id: owner.id,
          discount_type: 'fixed',
          discount_value_piasters: 15000,
          discount_reason: 'خصم أكبر من الطلب',
          lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 10000, qty: 1 }],
        })
      ).toThrow(/أكبر من قيمة الطلب/);

      const count = (getDb().prepare('SELECT COUNT(*) as cnt FROM orders').get() as { cnt: number }).cnt;
      expect(count).toBe(0);
    });

    it('rejects discount without reason even for owner', () => {
      const { owner } = setupUsers();
      SessionService.setSession(owner);
      const shift = shiftService.openShift(owner.id, 10000);

      expect(() =>
        invoke('orders:create', {
          type: 'takeaway',
          shift_id: shift.id,
          user_id: owner.id,
          discount_type: 'percent',
          discount_percent_bp: 1000,
          discount_reason: '',
          lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 10000, qty: 1 }],
        })
      ).toThrow(/سبب الخصم/);
    });
  });

  describe('1.3 Open Cash Drawer Without Sale', () => {
    it('rejects cashier without token and rejects cashier with manager token', async () => {
      const { manager, cashier } = setupUsers();
      const managerToken = SessionService.issueApprovalToken(manager);
      SessionService.setSession(cashier);

      await expect(invoke('print:openCashDrawer', 'تجهيز فكة للدرج')).rejects.toThrow(/المالك/);
      await expect(
        invoke('print:openCashDrawer', 'تجهيز فكة للدرج', managerToken)
      ).rejects.toThrow(/المالك/);
    });

    it('rejects missing reason even for owner', async () => {
      const { owner } = setupUsers();
      SessionService.setSession(owner);
      await expect(invoke('print:openCashDrawer', '')).rejects.toThrow(/سبب/);
    });

    it('succeeds for cashier with owner token + reason, writes audit_log and drawer_slip, and flags severity=high after 3 opens', async () => {
      const { owner, cashier } = setupUsers();
      SessionService.setSession(cashier);
      shiftService.openShift(cashier.id, 10000);

      for (let i = 1; i <= 4; i++) {
        const ownerToken = SessionService.issueApprovalToken(owner);
        const res = await invoke('print:openCashDrawer', `تجهيز فكة رقم ${i}`, ownerToken);
        expect(res.success).toBe(true);
        if (i <= 3) {
          expect(res.severity).toBe('normal');
        } else {
          expect(res.severity).toBe('high');
        }
      }

      const slips = getDb()
        .prepare("SELECT COUNT(*) as cnt FROM print_jobs WHERE type = 'drawer_slip'")
        .get() as { cnt: number };
      expect(slips.cnt).toBe(4);

      const highAudit = getDb()
        .prepare(
          "SELECT COUNT(*) as cnt FROM audit_log WHERE action = 'drawer_no_sale' AND json_extract(details_json, '$.severity') = 'high'"
        )
        .get() as { cnt: number };
      expect(highAudit.cnt).toBe(1);
    });

    it('does not require approval token for normal cash sale order creation', () => {
      const { cashier } = setupUsers();
      SessionService.setSession(cashier);
      const shift = shiftService.openShift(cashier.id, 10000);

      const res = invoke('orders:create', {
        type: 'takeaway',
        shift_id: shift.id,
        user_id: cashier.id,
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
        payments: [{ method: 'cash', amount: 5000 }],
      });
      expect(res.orderId).toBeTruthy();
    });
  });
});
