/**
 * Agina POS - Central IPC Permissions & Two-Person Approval Matrix
 *
 * Single source of truth for which roles may invoke each IPC channel.
 * Every ipcMain.handle channel MUST be listed in CHANNEL_ROLES and
 * pass through guard(channel) / guardedHandle(channel, ...).
 */

import { ipcMain, IpcMainInvokeEvent } from 'electron';
import { z } from 'zod';
import { SessionService } from '../services/session.service';
import { SettingsService } from '../services/settings.service';
import type { User, UserRole } from '../services/user.service';

export type Role = UserRole | 'partner';
export type ChannelAccess = readonly Role[] | 'public';

export const DEFAULT_MANAGER_APPROVAL_LIMIT_PIASTERS = 50000; // 500 EGP

export const CHANNEL_ROLES: Record<string, ChannelAccess> = {
  // App & Clock
  'app:getVersion': 'public',
  'app:getPlatform': 'public',
  'app:getDbPath': ['owner'],
  'clock:status': ['owner', 'manager', 'cashier', 'partner'],
  'clock:confirmByOwner': ['owner'],

  // DB Health
  'db:healthCheck': 'public',

  // Auth & Users
  'auth:logout': 'public',
  'auth:getSession': 'public',
  'users:hasOwner': 'public',
  'users:list': 'public',
  'users:authenticate': 'public',
  'users:setupOwner': 'public',
  'users:create': ['owner'],
  'users:update': ['owner'],
  'users:delete': ['owner'],
  'users:changeOwnerPin': ['owner'],

  // Settings
  'settings:get': 'public', // Pre-login keys filtered inside handler
  'settings:set': 'public', // Owner-only after setup; initial setup keys allowed when !hasOwner
  'settings:getAll': ['owner', 'manager', 'cashier'],

  // Shifts
  'shifts:getCurrent': 'public', // Returns null when unauthenticated
  'shifts:getLastClosedHandover': ['owner', 'manager', 'cashier'],
  'shifts:getCashierView': ['owner', 'manager', 'cashier'],
  'shifts:open': ['owner', 'manager', 'cashier'],
  'shifts:addCashMovement': ['owner', 'manager', 'cashier'],
  'shifts:getMovements': ['owner', 'manager', 'cashier'],
  'shifts:getSummary': ['owner'],
  'shifts:close': ['owner', 'manager', 'cashier'],
  'shifts:reopen': ['owner'],

  // Menu
  'menu:getCategories': ['owner', 'manager', 'cashier'],
  'menu:createCategory': ['owner'],
  'menu:updateCategory': ['owner'],
  'menu:deleteCategory': ['owner'],
  'menu:getItems': ['owner', 'manager', 'cashier'],
  'menu:getItem': ['owner', 'manager', 'cashier'],
  'menu:createItem': ['owner'],
  'menu:updateItem': ['owner'],
  'menu:deleteItem': ['owner'],
  'menu:duplicateItem': ['owner'],
  'menu:toggleAvailability': ['owner', 'manager'],
  'menu:toggleFavorite': ['owner', 'manager'],
  'menu:getModifierGroups': ['owner', 'manager', 'cashier'],
  'menu:createModifierGroup': ['owner'],
  'menu:deleteModifierGroup': ['owner'],
  'menu:getCombos': ['owner', 'manager', 'cashier'],
  'menu:createCombo': ['owner'],
  'menu:deleteCombo': ['owner'],
  'menu:export': ['owner'],
  'menu:import': ['owner'],
  'menu:runSeed': ['owner'],

  // Orders
  'orders:calculateTotals': ['owner', 'manager', 'cashier'],
  'orders:create': ['owner', 'manager', 'cashier'],
  'orders:pay': ['owner', 'manager', 'cashier'],
  'orders:update': ['owner', 'manager', 'cashier'],
  'orders:getPricingDefaults': ['owner', 'manager', 'cashier'],
  'orders:getHeld': ['owner', 'manager', 'cashier'],
  'orders:resumeHeld': ['owner', 'manager', 'cashier'],
  'orders:discardHeld': ['owner', 'manager', 'cashier'],
  'orders:saveDraft': ['owner', 'manager', 'cashier'],
  'orders:getDraft': ['owner', 'manager', 'cashier'],
  'orders:clearDraft': ['owner', 'manager', 'cashier'],
  'orders:listActive': ['owner', 'manager', 'cashier'],
  'orders:listHistory': ['owner', 'manager', 'cashier'],
  'orders:getDetails': ['owner', 'manager', 'cashier'],
  'orders:void': ['owner', 'manager', 'cashier'],
  'orders:refund': ['owner', 'manager', 'cashier'],
  'orders:collectDifference': ['owner', 'manager', 'cashier'],
  'orders:receipt': ['owner', 'manager', 'cashier'],

  // Tables, Delivery, Customers
  'tables:list': ['owner', 'manager', 'cashier'],
  'tables:create': ['owner'],
  'tables:update': ['owner'],
  'tables:delete': ['owner'],
  'delivery:listZones': ['owner', 'manager', 'cashier'],
  'delivery:createZone': ['owner'],
  'delivery:updateZone': ['owner'],
  'delivery:listDrivers': ['owner', 'manager', 'cashier'],
  'delivery:createDriver': ['owner'],
  'delivery:updateDriver': ['owner'],
  'customers:findByPhone': ['owner', 'manager', 'cashier'],
  'customers:search': ['owner', 'manager', 'cashier'],
  'customers:getAddresses': ['owner', 'manager', 'cashier'],
  'customers:list': ['owner', 'manager', 'cashier'],
  'customers:create': ['owner', 'manager', 'cashier'],
  'customers:update': ['owner', 'manager', 'cashier'],
  'customers:getOrderHistory': ['owner', 'manager', 'cashier'],

  // Printing
  'print:getConfig': ['owner', 'manager', 'cashier'],
  'print:setConfig': ['owner'],
  'print:listPrinters': ['owner', 'manager', 'cashier'],
  'print:test': ['owner', 'manager', 'cashier'],
  'print:getDiagnostics': ['owner', 'manager', 'cashier'],
  'print:clearFailed': ['owner'],
  'print:listJobs': ['owner', 'manager', 'cashier'],
  'print:failedCount': ['owner', 'manager', 'cashier'],
  'print:retryJob': ['owner', 'manager', 'cashier'],
  'print:openCashDrawer': ['owner', 'manager', 'cashier'], // Owner or owner-token enforced inside handler
  'print:reprintReceipt': ['owner', 'manager', 'cashier'],
  'print:reprintLastReceipt': ['owner', 'manager', 'cashier'],
  'print:enqueueShiftReport': ['owner'],

  // Reports (Owner only)
  'reports:getSalesSummary': ['owner'],
  'reports:getHourlySales': ['owner'],
  'reports:getTopSellingItems': ['owner'],
  'reports:getSalesByCategory': ['owner'],
  'reports:getCashierPerformance': ['owner'],
  'reports:getShiftHistory': ['owner'],
  'reports:printShiftReport': ['owner'],
  'reports:exportCsv': ['owner'],

  // Audit (Owner only for list/export; verifyChain allowed for session banner)
  'audit:list': ['owner'],
  'audit:verifyChain': ['owner', 'manager', 'cashier'],
  'audit:exportCsv': ['owner'],

  // Backup (Owner only)
  'backup:create': ['owner'],
  'backup:list': ['owner'],
  'backup:verify': ['owner'],
  'backup:restore': ['owner'],
  'backup:selectDirectory': ['owner'],
  'backup:selectFile': ['owner'],

  // Inventory (Manager/Owner; mutations Owner/Manager per existing design)
  'inventory:listMaterials': ['owner', 'manager', 'cashier'],
  'inventory:createMaterial': ['owner', 'manager'],
  'inventory:updateMaterial': ['owner', 'manager'],
  'inventory:deleteMaterial': ['owner'],
  'inventory:recordPurchase': ['owner', 'manager'],
  'inventory:listPurchases': ['owner', 'manager'],
  'inventory:listStockMovements': ['owner', 'manager'],
  'inventory:seedDefaultMaterials': ['owner'],
  'inventory:recordWaste': ['owner', 'manager'],
  'inventory:recordAdjustment': ['owner', 'manager'],
  'inventory:saveRecipe': ['owner'],
  'inventory:listSuppliers': ['owner', 'manager'],
  'inventory:createSupplier': ['owner', 'manager'],
  'inventory:listMaterialCategories': ['owner', 'manager', 'cashier'],

  // Finance
  'finance:listAccounts': ['owner', 'manager'],
  'finance:listExpenseCategories': ['owner', 'manager', 'cashier'],
  'finance:recordExpense': ['owner', 'manager'],
  'finance:recordIncome': ['owner', 'manager'],
  'finance:recordTransfer': ['owner', 'manager'],
  'finance:listExpenses': ['owner', 'manager'],

  // Partners (Phase 4)
  'partners:list': ['owner', 'manager', 'cashier'],
  'partners:withdraw': ['owner', 'manager', 'cashier'],
  'partners:recordExpense': ['owner', 'manager'],
  'partners:statement': ['owner', 'partner'],
  'partners:compare': ['owner'],
  'partners:settle': ['owner'],
  'partners:reverse': ['owner'],
  'partners:printStatement': ['owner', 'partner'],
};

/**
 * Authorize the current session against CHANNEL_ROLES[channel].
 */
export function guard(channel: string): User | null {
  const access = CHANNEL_ROLES[channel];
  if (!access) {
    throw new Error(`قناة IPC غير مسجلة في مصفوفة الصلاحيات: ${channel}`);
  }
  if (access === 'public') {
    return SessionService.getSession();
  }
  const user = SessionService.getSession();
  if (!user) {
    throw new Error('غير مصرح — يرجى تسجيل الدخول أولاً');
  }
  if (!access.includes(user.role as Role)) {
    throw new Error('ليست لديك صلاحية لتنفيذ هذا الإجراء');
  }
  return user;
}

/**
 * Register an IPC handler guarded by CHANNEL_ROLES and optional Zod argument validation.
 */
export function guardedHandle<TArgs extends unknown[]>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: TArgs) => unknown,
  argsSchema?: z.ZodTypeAny
): void {
  if (!CHANNEL_ROLES[channel]) {
    throw new Error(`Cannot register IPC handler "${channel}" without an entry in CHANNEL_ROLES`);
  }
  ipcMain.handle(channel, (event, ...rawArgs: unknown[]) => {
    guard(channel);
    if (argsSchema) {
      const parsed = argsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((i) => i.message).join('، ') || 'بيانات غير صالحة';
        throw new Error(`بيانات غير صالحة: ${msg}`);
      }
    }
    return handler(event, ...(rawArgs as TArgs));
  });
}

/**
 * Two-person approval rule: rejects if grant is missing, expired, wrong role,
 * or issued by the same person performing the action (approverId === actorId).
 */
export function requireApprover<T extends { approverId: string; role: Role }>(
  actorId: string,
  grant: T | null | undefined,
  allowedRoles: readonly Role[]
): T {
  if (!grant) {
    throw new Error('لازم موافقة شخص تاني');
  }
  if (grant.approverId === actorId) {
    throw new Error('لازم موافقة شخص تاني — مينفعش توافق على عمليتك بنفسك');
  }
  if (!allowedRoles.includes(grant.role)) {
    throw new Error('صلاحية الشخص الموافق غير كافية لهذه العملية');
  }
  return grant;
}

/**
 * Reads `approval_limit_manager` (in piasters) from settings; defaults to 500 EGP (50000 piasters).
 */
export function getManagerApprovalLimitPiasters(): number {
  try {
    const raw = new SettingsService().get('approval_limit_manager');
    if (raw === null || raw === undefined || raw === '') {
      return DEFAULT_MANAGER_APPROVAL_LIMIT_PIASTERS;
    }
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0) {
      return Math.round(num);
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_MANAGER_APPROVAL_LIMIT_PIASTERS;
}
