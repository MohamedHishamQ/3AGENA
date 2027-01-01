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
import { CHANNEL_ROLES, guard, requireApprover } from '../electron/ipc/permissions';
import { UserService, resetPinLockouts, validatePinStrength } from '../electron/services/user.service';
import { SessionService } from '../electron/services/session.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';

describe('Phase 3: Role Separation, Two-Person Approval, Zod & PIN Policy', () => {
  let tmpDir: string;
  let dbPath: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let orderService: OrderService;

  beforeEach(() => {
    registeredHandlers.clear();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-phase3-'));
    dbPath = path.join(tmpDir, 'test.db');
    initDatabase(dbPath);
    runMigrations();
    resetPinLockouts();
    SessionService.clearSession();

    userService = new UserService();
    shiftService = new ShiftService();
    orderService = new OrderService();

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
    const manager = userService.createUser(owner.id, {
      name: 'مدير الصالة',
      role: 'manager',
      pin: '749201',
    });
    const cashier = userService.createUser(owner.id, {
      name: 'الكاشير',
      role: 'cashier',
      pin: '5839',
    });
    return { owner, manager, cashier };
  }

  it('registers EVERY ipcMain.handle channel inside CHANNEL_ROLES', () => {
    expect(registeredHandlers.size).toBeGreaterThan(50);
    for (const channel of registeredHandlers.keys()) {
      expect(CHANNEL_ROLES[channel], `Missing channel in CHANNEL_ROLES: ${channel}`).toBeDefined();
    }
  });

  it('enforces CHANNEL_ROLES for owner, manager, cashier, and partner across restricted channels', () => {
    const { owner, manager, cashier } = setupActors();
    const partner = { ...cashier, id: 'partner-1', role: 'partner' as any };

    const ownerOnlyChannels = [
      'reports:getSalesSummary',
      'reports:exportCsv',
      'audit:list',
      'audit:exportCsv',
      'backup:create',
      'backup:restore',
      'shifts:getSummary',
      'shifts:reopen',
      'menu:createItem',
      'menu:updateItem',
      'users:create',
    ];

    for (const ch of ownerOnlyChannels) {
      SessionService.setSession(owner);
      expect(() => guard(ch)).not.toThrow();

      for (const nonOwner of [manager, cashier, partner]) {
        SessionService.setSession(nonOwner as any);
        expect(() => guard(ch), `${nonOwner.role} should be denied ${ch}`).toThrow(/صلاحية/);
      }
    }

    // Manager & Owner allowed on menu:toggleAvailability; Cashier & Partner denied
    SessionService.setSession(manager);
    expect(() => guard('menu:toggleAvailability')).not.toThrow();
    SessionService.setSession(cashier);
    expect(() => guard('menu:toggleAvailability')).toThrow(/صلاحية/);
    SessionService.setSession(partner as any);
    expect(() => guard('menu:toggleAvailability')).toThrow(/صلاحية/);
  });

  it('blocks manager from calling reports:*, audit:list, and settings:set via IPC', () => {
    const { manager } = setupActors();
    SessionService.setSession(manager);

    expect(() => invoke('reports:getSalesSummary')).toThrow(/صلاحية/);
    expect(() => invoke('audit:list', 20)).toThrow(/صلاحية/);
    expect(() => invoke('settings:set', 'tax_percent', 14)).toThrow(/صلاحية/);
  });

  it('rejects manager voiding their own order without another person approval', () => {
    const { manager } = setupActors();
    SessionService.setSession(manager);
    const shift = shiftService.openShift(manager.id, 10000);

    const created = orderService.createOrder({
      type: 'takeaway',
      shift_id: shift.id,
      user_id: manager.id,
      lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 10000, qty: 1 }],
    });

    // Manager voiding their own order without token -> rejected
    expect(() =>
      invoke('orders:void', manager.id, created.orderId, 'خطأ في الإدخال')
    ).toThrow(/لازم موافقة شخص تاني/);

    // Self-issued token -> also rejected by requireApprover
    const selfToken = SessionService.issueApprovalToken(manager);
    expect(() =>
      invoke('orders:void', manager.id, created.orderId, 'خطأ في الإدخال', undefined, selfToken)
    ).toThrow(/لازم موافقة شخص تاني/);
  });

  it('allows cashier refund with manager token under 500 EGP limit, and rejects above limit unless owner approves', () => {
    const { owner, manager, cashier } = setupActors();
    SessionService.setSession(cashier);
    const shift = shiftService.openShift(cashier.id, 10000);

    const order = orderService.createOrder({
      type: 'takeaway',
      shift_id: shift.id,
      user_id: cashier.id,
      lines: [{ name_snapshot: 'عزومة', unit_price_snapshot: 80000, qty: 1 }],
      payments: [{ method: 'cash', amount: 80000 }],
    });

    // 300 EGP (<= 500 EGP limit) with manager token -> succeeds
    const mgrToken1 = SessionService.issueApprovalToken(manager);
    const okRes = invoke('orders:refund', cashier.id, order.orderId, 30000, 'استرداد جزئي', undefined, mgrToken1);
    expect(okRes.refunded_amount).toBe(30000);

    // 600 EGP (> 500 EGP limit) with manager token -> rejected
    const order2 = orderService.createOrder({
      type: 'takeaway',
      shift_id: shift.id,
      user_id: cashier.id,
      lines: [{ name_snapshot: 'عزومة 2', unit_price_snapshot: 80000, qty: 1 }],
      payments: [{ method: 'cash', amount: 80000 }],
    });
    const mgrToken2 = SessionService.issueApprovalToken(manager);
    expect(() =>
      invoke('orders:refund', cashier.id, order2.orderId, 60000, 'استرداد كبير', undefined, mgrToken2)
    ).toThrow(/موافقة شخص تاني|صلاحية/);

    // 600 EGP with owner token -> succeeds
    const ownerToken = SessionService.issueApprovalToken(owner);
    const okOwner = invoke('orders:refund', cashier.id, order2.orderId, 60000, 'استرداد بموافقة المالك', undefined, ownerToken);
    expect(okOwner.refunded_amount).toBe(60000);
  });

  it('validates IPC inputs with Zod before reaching service layer', async () => {
    const { owner } = setupActors();
    SessionService.setSession(owner);

    expect(() => invoke('orders:refund', owner.id, 'bad-id', -100, 'سبب')).toThrow(/بيانات غير صالحة/);
    expect(() => invoke('orders:void', owner.id, 'ord-1', '')).toThrow(/بيانات غير صالحة/);
    await expect(invoke('print:openCashDrawer', 'قص')).rejects.toThrow(/بيانات غير صالحة/);
  });

  it('persists PIN lockout in SQLite across database close/reopen', () => {
    const { owner } = setupActors();

    for (let i = 0; i < 5; i++) {
      userService.authenticate(owner.id, '000000');
    }
    const blockedBeforeRestart = userService.authenticate(owner.id, '839201');
    expect(blockedBeforeRestart.success).toBe(false);
    expect(blockedBeforeRestart.error).toContain('مقفل');

    // Simulate app restart
    closeDatabase();
    initDatabase(dbPath);

    const blockedAfterRestart = userService.authenticate(owner.id, '839201');
    expect(blockedAfterRestart.success).toBe(false);
    expect(blockedAfterRestart.error).toContain('مقفل');
  });

  it('rejects weak/repeated/sequential PINs and supports owner PIN change with current PIN check', () => {
    expect(() => validatePinStrength('1111', 'cashier')).toThrow();
    expect(() => validatePinStrength('1234', 'cashier')).toThrow();
    expect(() => validatePinStrength('4321', 'cashier')).toThrow();
    expect(() => validatePinStrength('5839', 'owner')).toThrow(); // < 6 digits
    expect(() => validatePinStrength('123456', 'owner')).toThrow(); // sequential
    expect(() => validatePinStrength('839201', 'owner')).not.toThrow();

    const { owner } = setupActors();
    SessionService.setSession(owner);

    expect(() => invoke('users:changeOwnerPin', '000000', '948271')).toThrow(/الحالي غير صحيح/);
    invoke('users:changeOwnerPin', '839201', '948271');

    expect(userService.authenticate(owner.id, '839201').success).toBe(false);
    expect(userService.authenticate(owner.id, '948271').success).toBe(true);
  });

  it('enforces requireApprover helper against self-approval', () => {
    expect(() =>
      requireApprover('u1', { approverId: 'u1', role: 'owner' }, ['owner'])
    ).toThrow(/لازم موافقة شخص تاني/);
  });
});
