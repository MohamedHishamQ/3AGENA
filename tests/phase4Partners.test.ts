import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const registeredHandlers = new Map<string, (...args: any[]) => any>();
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '1.0.0',
    getPath: () => os.tmpdir(),
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => {
      registeredHandlers.set(channel, handler);
    },
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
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
import { registerAllIPC } from '../electron/ipc';
import { UserService, resetPinLockouts } from '../electron/services/user.service';
import { SessionService } from '../electron/services/session.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';
import { PartnerService } from '../electron/services/partner.service';
import { ReportService } from '../electron/services/report.service';

describe('Phase 4: Partner Role, Withdrawals, Orders, Immutability & Settlements', () => {
  let tmpDir: string;
  let dbPath: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let orderService: OrderService;
  let partnerService: PartnerService;
  let reportService: ReportService;

  beforeEach(() => {
    registeredHandlers.clear();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-phase4-'));
    dbPath = path.join(tmpDir, 'test.db');
    initDatabase(dbPath);
    runMigrations();
    resetPinLockouts();
    SessionService.clearSession();

    userService = new UserService();
    shiftService = new ShiftService();
    orderService = new OrderService();
    partnerService = new PartnerService();
    reportService = new ReportService();

    registerAllIPC();
  });

  afterEach(() => {
    SessionService.clearSession();
    resetPinLockouts();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function invoke(channel: string, ...args: any[]) {
    const handler = registeredHandlers.get(channel);
    if (!handler) throw new Error(`Handler not found: ${channel}`);
    return handler({}, ...args);
  }

  function setupActors() {
    const owner = userService.setupOwner('المالك', '839201');
    const partner1 = userService.createUser(owner.id, {
      name: 'شريك أول',
      role: 'partner',
      pin: '749201',
    });
    const partner2 = userService.createUser(owner.id, {
      name: 'شريك تاني',
      role: 'partner',
      pin: '638291',
    });
    return { owner, partner1, partner2 };
  }

  it('accepts partner role and rejects invalid roles like admin in users CHECK constraint', () => {
    const { partner1 } = setupActors();
    expect(partner1.role).toBe('partner');
    expect(() =>
      getDb()
        .prepare("INSERT INTO users (id, name, role, pin_hash) VALUES ('bad-u', 'Bad', 'admin', 'h')")
        .run()
    ).toThrow();
  });

  it('rejects partner cash withdrawal with wrong PIN and creates no cash_movement', () => {
    const { owner, partner1 } = setupActors();
    shiftService.openShift(owner.id, 50000);

    expect(() =>
      partnerService.withdrawCash({
        actorId: owner.id,
        partnerUserId: partner1.id,
        amountPiasters: 20000,
        reason: 'سحب مصاريف شخصية',
        partnerPin: '000000',
      })
    ).toThrow(/الرقم السري للشريك غير صحيح/);

    const movements = getDb().prepare('SELECT COUNT(*) as cnt FROM cash_movements').get() as { cnt: number };
    expect(movements.cnt).toBe(0);
  });

  it('records order on partner account in partner statement and excludes it from sales reports', () => {
    const { owner, partner1 } = setupActors();
    const shift = shiftService.openShift(owner.id, 50000);

    // Regular cash order (100 EGP)
    orderService.createOrder({
      type: 'takeaway',
      shift_id: shift.id,
      user_id: owner.id,
      lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 10000, qty: 1 }],
      payments: [{ method: 'cash', amount: 10000 }],
    });

    // Partner account order (150 EGP)
    orderService.createOrder({
      type: 'takeaway',
      shift_id: shift.id,
      user_id: owner.id,
      on_partner_account: true,
      partner_user_id: partner1.id,
      partner_pin: '749201',
      lines: [{ name_snapshot: 'فطير مشلتت', unit_price_snapshot: 15000, qty: 1 }],
    });

    const summary = reportService.getSalesSummary();
    expect(summary.totalOrders).toBe(1);
    expect(summary.grossSales).toBe(10000);

    const stmt = partnerService.getStatement(partner1.id);
    expect(stmt.totals.total_items).toBe(15000);
    expect(stmt.totals.balance).toBe(15000);
  });

  it('blocks UPDATE and DELETE on partner_transactions via DB triggers', () => {
    const { owner, partner1 } = setupActors();
    shiftService.openShift(owner.id, 50000);

    const tx = partnerService.withdrawCash({
      actorId: owner.id,
      partnerUserId: partner1.id,
      amountPiasters: 20000,
      reason: 'سحب نقدي',
      partnerPin: '749201',
    });

    expect(() =>
      getDb().prepare('UPDATE partner_transactions SET amount = 100 WHERE id = ?').run(tx.id)
    ).toThrow(/غير قابلة للتعديل/);

    expect(() =>
      getDb().prepare('DELETE FROM partner_transactions WHERE id = ?').run(tx.id)
    ).toThrow(/غير قابلة للحذف/);
  });

  it('blocks a partner from viewing another partner statement or creating orders/shifts', () => {
    const { partner1, partner2 } = setupActors();
    SessionService.setSession(partner1);

    // Own statement succeeds
    expect(invoke('partners:statement', partner1.id).partner.id).toBe(partner1.id);
    // Another partner's statement -> rejected
    expect(() => invoke('partners:statement', partner2.id)).toThrow(/صلاحية/);
    // Creating orders or opening shifts -> rejected
    expect(() => invoke('orders:create', {})).toThrow(/صلاحية/);
    expect(() => invoke('shifts:open', [])).toThrow(/صلاحية/);
  });

  it('settles partner balance to zero and opens a clean period', () => {
    const { owner, partner1 } = setupActors();
    const shift = shiftService.openShift(owner.id, 50000);

    partnerService.withdrawCash({
      actorId: owner.id,
      partnerUserId: partner1.id,
      amountPiasters: 20000,
      reason: 'سحب أول',
      partnerPin: '749201',
    });
    orderService.createOrder({
      type: 'takeaway',
      shift_id: shift.id,
      user_id: owner.id,
      on_partner_account: true,
      partner_user_id: partner1.id,
      partner_pin: '749201',
      lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 10000, qty: 1 }],
    });

    expect(partnerService.getBalance(partner1.id)).toBe(30000);

    const settled = partnerService.settlePartner({
      ownerId: owner.id,
      partnerId: partner1.id,
      periodStart: '2027-01-01',
      periodEnd: '2027-01-31',
      signedName: 'محمد الشريك',
      ownerPin: '839201',
    });
    expect(settled.settledAmount).toBe(30000);
    expect(settled.balanceAfter).toBe(0);
    expect(partnerService.getBalance(partner1.id)).toBe(0);
  });
});
