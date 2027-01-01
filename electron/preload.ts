/**
 * Agina POS - Preload Script
 * 
 * Exposes a minimal, typed API bridge to the renderer through contextBridge.
 * Follows security requirements: contextIsolation: true, nodeIntegration: false.
 */

import { contextBridge, ipcRenderer } from 'electron';

export interface SafeUser {
  id: string;
  name: string;
  role: 'owner' | 'manager' | 'cashier' | 'partner';
  active: number;
  max_discount_percent: number;
  created_at: string;
  updated_at: string;
}

export interface ShiftInfo {
  id: string;
  user_id: string;
  user_name?: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  counted_cash: number | null;
  expected_cash: number | null;
  notes: string | null;
  status: 'open' | 'closed';
  created_at: string;
  updated_at: string;
}

export interface CashMovementInfo {
  id: string;
  shift_id: string;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  user_id: string;
  user_name?: string;
  created_at: string;
}

export interface ShiftSummaryInfo {
  shift: ShiftInfo;
  opening_cash: number;
  cash_sales: number;
  card_sales: number;
  wallet_sales: number;
  total_sales: number;
  cash_in: number;
  cash_out: number;
  cash_refunds: number;
  expected_cash: number;
  counted_cash: number | null;
  difference: number | null;
  orders_count: number;
  movements: CashMovementInfo[];
  unpaid_held_count?: number;
  unpaid_held_total?: number;
}

export interface CategoryInfo {
  id: string;
  name_ar: string;
  name_en: string | null;
  color: string;
  sort_order: number;
  active: number;
}

export interface ItemVariantInfo {
  id: string;
  item_id: string;
  name_ar: string;
  name_en?: string | null;
  price: number;
  sort_order: number;
}

export interface ModifierOptionInfo {
  id: string;
  group_id: string;
  name_ar: string;
  name_en?: string | null;
  price_delta: number;
  sort_order: number;
  active: number;
}

export interface ModifierGroupInfo {
  id: string;
  name_ar: string;
  name_en?: string | null;
  required: number;
  min_select: number;
  max_select: number;
  sort_order: number;
  options?: ModifierOptionInfo[];
}

export interface MenuItemInfo {
  id: string;
  category_id: string;
  category_name_ar?: string;
  name_ar: string;
  name_en: string | null;
  description: string | null;
  base_price: number | null;
  image_path: string | null;
  active: number;
  available: number;
  available_online: number;
  is_favorite: number;
  sort_order: number;
  variants?: ItemVariantInfo[];
  modifier_group_ids?: string[];
}

export interface ComboItemInfo {
  id: string;
  combo_id: string;
  item_id: string;
  variant_id: string | null;
  qty: number;
  item_name_ar?: string;
  variant_name_ar?: string;
}

export interface ComboInfo {
  id: string;
  name_ar: string;
  name_en: string | null;
  price: number;
  description: string | null;
  active: number;
  sort_order: number;
  items?: ComboItemInfo[];
}

const api = {
  app: {
    getVersion: (): Promise<string> => ipcRenderer.invoke('app:getVersion'),
    getPlatform: (): Promise<string> => ipcRenderer.invoke('app:getPlatform'),
    getDbPath: (): Promise<string> => ipcRenderer.invoke('app:getDbPath'),
    getClockStatus: (): Promise<{ flagged: boolean; maxSeenUtc: string | null; flaggedAt: string | null }> =>
      ipcRenderer.invoke('clock:status'),
    confirmClockByOwner: (reason: string): Promise<{ flagged: boolean; maxSeenUtc: string | null; flaggedAt: string | null }> =>
      ipcRenderer.invoke('clock:confirmByOwner', reason),
  },

  settings: {
    get: (key: string): Promise<unknown> => ipcRenderer.invoke('settings:get', key),
    set: (key: string, value: unknown): Promise<void> => ipcRenderer.invoke('settings:set', key, value),
    getAll: (): Promise<Record<string, unknown>> => ipcRenderer.invoke('settings:getAll'),
  },

  db: {
    healthCheck: (): Promise<{ ok: boolean; version: number; tables: number }> =>
      ipcRenderer.invoke('db:healthCheck'),
  },

  auth: {
    logout: (): Promise<{ success: boolean }> => ipcRenderer.invoke('auth:logout'),
    getSession: (): Promise<SafeUser | null> => ipcRenderer.invoke('auth:getSession'),
  },

  users: {
    hasOwner: (): Promise<boolean> => ipcRenderer.invoke('users:hasOwner'),
    list: (): Promise<SafeUser[]> => ipcRenderer.invoke('users:list'),
    authenticate: (userId: string, pin: string, purpose: 'login' | 'approval' = 'login') =>
      ipcRenderer.invoke('users:authenticate', userId, pin, purpose),
    setupOwner: (name: string, pin: string): Promise<SafeUser> => ipcRenderer.invoke('users:setupOwner', name, pin),
    create: (creatorUserId: string, data: any): Promise<SafeUser> =>
      ipcRenderer.invoke('users:create', creatorUserId, data),
    update: (editorUserId: string, id: string, updates: any): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('users:update', editorUserId, id, updates),
    delete: (deleterUserId: string, id: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('users:delete', deleterUserId, id),
    changeOwnerPin: (currentPin: string, newPin: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('users:changeOwnerPin', currentPin, newPin),
  },

  shifts: {
    getCurrent: (): Promise<ShiftInfo | null> => ipcRenderer.invoke('shifts:getCurrent'),
    getLastClosedHandover: (): Promise<{ shift_id: string; closed_at: string | null; closing_counted_total: number } | null> =>
      ipcRenderer.invoke('shifts:getLastClosedHandover'),
    getCashierView: (shiftId: string): Promise<{
      shift_id: string;
      opened_at: string;
      cashier_name: string;
      orders_count: number;
      held_count: number;
      allowed_denominations: number[];
    }> => ipcRenderer.invoke('shifts:getCashierView', shiftId),
    open: (
      denominations: Array<{ denomination_piasters: number; qty: number }>,
      notes?: string
    ): Promise<ShiftInfo> => ipcRenderer.invoke('shifts:open', denominations, notes),
    addCashMovement: (
      shiftId: string,
      userId: string,
      type: 'in' | 'out',
      amountPiasters: number,
      reason: string
    ): Promise<CashMovementInfo> =>
      ipcRenderer.invoke('shifts:addCashMovement', shiftId, userId, type, amountPiasters, reason),
    getMovements: (shiftId: string): Promise<CashMovementInfo[]> =>
      ipcRenderer.invoke('shifts:getMovements', shiftId),
    getSummary: (shiftId: string): Promise<ShiftSummaryInfo> =>
      ipcRenderer.invoke('shifts:getSummary', shiftId),
    close: (
      shiftId: string,
      denominations: Array<{ denomination_piasters: number; qty: number }>,
      notes?: string
    ): Promise<{
      shift_id: string;
      closed_at: string | null;
      closing_counted_total: number;
      status: 'closed';
      message: string;
    }> => ipcRenderer.invoke('shifts:close', shiftId, denominations, notes),
    reopen: (shiftId: string, reason: string): Promise<ShiftInfo> =>
      ipcRenderer.invoke('shifts:reopen', shiftId, reason),
  },

  menu: {
    getCategories: (activeOnly = false): Promise<CategoryInfo[]> =>
      ipcRenderer.invoke('menu:getCategories', activeOnly),
    createCategory: (userId: string, data: any): Promise<CategoryInfo> =>
      ipcRenderer.invoke('menu:createCategory', userId, data),
    updateCategory: (userId: string, id: string, data: any): Promise<CategoryInfo> =>
      ipcRenderer.invoke('menu:updateCategory', userId, id, data),
    deleteCategory: (userId: string, id: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('menu:deleteCategory', userId, id),

    getItems: (categoryId?: string, activeOnly = false): Promise<MenuItemInfo[]> =>
      ipcRenderer.invoke('menu:getItems', categoryId, activeOnly),
    getItem: (id: string): Promise<MenuItemInfo | null> =>
      ipcRenderer.invoke('menu:getItem', id),
    createItem: (userId: string, data: any): Promise<MenuItemInfo> =>
      ipcRenderer.invoke('menu:createItem', userId, data),
    updateItem: (userId: string, id: string, data: any): Promise<MenuItemInfo> =>
      ipcRenderer.invoke('menu:updateItem', userId, id, data),
    deleteItem: (userId: string, id: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('menu:deleteItem', userId, id),
    duplicateItem: (userId: string, id: string): Promise<MenuItemInfo> =>
      ipcRenderer.invoke('menu:duplicateItem', userId, id),
    toggleAvailability: (userId: string, id: string): Promise<MenuItemInfo> =>
      ipcRenderer.invoke('menu:toggleAvailability', userId, id),
    toggleFavorite: (userId: string, id: string): Promise<MenuItemInfo> =>
      ipcRenderer.invoke('menu:toggleFavorite', userId, id),

    getModifierGroups: (): Promise<ModifierGroupInfo[]> =>
      ipcRenderer.invoke('menu:getModifierGroups'),
    createModifierGroup: (userId: string, data: any): Promise<ModifierGroupInfo> =>
      ipcRenderer.invoke('menu:createModifierGroup', userId, data),
    deleteModifierGroup: (userId: string, id: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('menu:deleteModifierGroup', userId, id),

    getCombos: (): Promise<ComboInfo[]> => ipcRenderer.invoke('menu:getCombos'),
    createCombo: (userId: string, data: any): Promise<ComboInfo> =>
      ipcRenderer.invoke('menu:createCombo', userId, data),
    deleteCombo: (userId: string, id: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('menu:deleteCombo', userId, id),

    export: (): Promise<{ categories: CategoryInfo[]; items: MenuItemInfo[]; modifier_groups: ModifierGroupInfo[]; combos: ComboInfo[] }> =>
      ipcRenderer.invoke('menu:export'),
    import: (userId: string, data: any): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('menu:import', userId, data),
    runSeed: (force = false): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('menu:runSeed', force),
  },

  orders: {
    calculateTotals: (input: any): Promise<any> =>
      ipcRenderer.invoke('orders:calculateTotals', input),
    getPricingDefaults: (): Promise<any> => ipcRenderer.invoke('orders:getPricingDefaults'),
    create: (input: any): Promise<{ orderId: string; dailyNumber: number; total: number }> =>
      ipcRenderer.invoke('orders:create', input),
    update: (
      orderId: string,
      input: any,
      approvalToken?: string
    ): Promise<{ orderId: string; dailyNumber: number; total: number }> =>
      ipcRenderer.invoke('orders:update', orderId, input, approvalToken),
    pay: (
      orderId: string,
      shiftId: string,
      userId: string,
      payments: any[],
      options?: { idempotencyKey?: string; collectedAmount?: number }
    ): Promise<{ success: boolean; duplicate?: boolean; paymentDifference?: number }> =>
      ipcRenderer.invoke('orders:pay', orderId, shiftId, userId, payments, options),
    getHeld: (): Promise<any[]> => ipcRenderer.invoke('orders:getHeld'),
    resumeHeld: (orderId: string): Promise<any> =>
      ipcRenderer.invoke('orders:resumeHeld', orderId),
    discardHeld: (userId: string, orderId: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('orders:discardHeld', userId, orderId),
    saveDraft: (draftJson: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('orders:saveDraft', draftJson),
    getDraft: (): Promise<string | null> => ipcRenderer.invoke('orders:getDraft'),
    clearDraft: (): Promise<{ success: boolean }> => ipcRenderer.invoke('orders:clearDraft'),

    // Phase F: board, history, void/refund
    listActive: (): Promise<unknown[]> => ipcRenderer.invoke('orders:listActive'),
    listHistory: (
      filter?: { date?: string; shiftId?: string; allShifts?: boolean; orderNumber?: string | number; limit?: number }
    ): Promise<unknown[]> => ipcRenderer.invoke('orders:listHistory', filter),
    getDetails: (orderId: string): Promise<unknown> => ipcRenderer.invoke('orders:getDetails', orderId),
    voidOrder: (
      userId: string,
      orderId: string,
      reason: string,
      approvedBy?: string,
      approvalToken?: string
    ): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('orders:void', userId, orderId, reason, approvedBy, approvalToken),
    refundOrder: (
      userId: string,
      orderId: string,
      amount: number,
      reason: string,
      approvedBy?: string,
      approvalToken?: string
    ): Promise<{ refunded_amount: number; status: string }> =>
      ipcRenderer.invoke('orders:refund', userId, orderId, amount, reason, approvedBy, approvalToken),
    collectDifference: (
      orderId: string,
      amountPiasters: number,
      method: 'cash' | 'card' | 'wallet',
      reason: string,
      approvalToken?: string,
      idempotencyKey?: string
    ): Promise<{ success: boolean; paymentId: string; shiftId: string; duplicate?: boolean }> =>
      ipcRenderer.invoke('orders:collectDifference', orderId, amountPiasters, method, reason, approvalToken, idempotencyKey),
  },

  print: {
    getConfig: (): Promise<any> => ipcRenderer.invoke('print:getConfig'),
    setConfig: (updates: Record<string, unknown>): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('print:setConfig', updates),
    listPrinters: (): Promise<string[]> => ipcRenderer.invoke('print:listPrinters'),
    test: (): Promise<{
      success: boolean;
      jobId?: string;
      status?: 'done' | 'failed';
      error?: string | null;
      errorAr?: string | null;
      deviceName?: string;
      method?: string;
      durationMs?: number;
    }> => ipcRenderer.invoke('print:test'),
    getDiagnostics: (limit?: number): Promise<any> => ipcRenderer.invoke('print:getDiagnostics', limit),
    clearFailed: (): Promise<{ ignoredBefore: string; clearedCount: number }> =>
      ipcRenderer.invoke('print:clearFailed'),
    listJobs: (limit?: number): Promise<any[]> => ipcRenderer.invoke('print:listJobs', limit),
    failedCount: (): Promise<number> => ipcRenderer.invoke('print:failedCount'),
    retryJob: (jobId: string): Promise<{ success: boolean; error?: string | null; errorAr?: string | null }> =>
      ipcRenderer.invoke('print:retryJob', jobId),
    openCashDrawer: (reason: string, approvalToken?: string): Promise<any> =>
      ipcRenderer.invoke('print:openCashDrawer', reason, approvalToken),
    reprintReceipt: (orderId: string): Promise<any> => ipcRenderer.invoke('print:reprintReceipt', orderId),
    reprintLastReceipt: (): Promise<any> => ipcRenderer.invoke('print:reprintLastReceipt'),
    enqueueShiftReport: (shiftId: string): Promise<any> => ipcRenderer.invoke('print:enqueueShiftReport', shiftId),
  },

  dining: {
    tables: {
      list: (): Promise<any[]> => ipcRenderer.invoke('tables:list'),
      create: (name: string, zone?: string): Promise<any> => ipcRenderer.invoke('tables:create', name, zone),
      update: (id: string, updates: any): Promise<{ success: boolean }> => ipcRenderer.invoke('tables:update', id, updates),
      delete: (id: string): Promise<{ success: boolean }> => ipcRenderer.invoke('tables:delete', id),
    },
    zones: {
      list: (activeOnly = true): Promise<any[]> => ipcRenderer.invoke('delivery:listZones', activeOnly),
      create: (name: string, fee: number): Promise<any> => ipcRenderer.invoke('delivery:createZone', name, fee),
      update: (id: string, updates: any): Promise<{ success: boolean }> => ipcRenderer.invoke('delivery:updateZone', id, updates),
    },
    drivers: {
      list: (activeOnly = true): Promise<any[]> => ipcRenderer.invoke('delivery:listDrivers', activeOnly),
      create: (name: string, phone?: string): Promise<any> => ipcRenderer.invoke('delivery:createDriver', name, phone),
      update: (id: string, updates: any): Promise<{ success: boolean }> => ipcRenderer.invoke('delivery:updateDriver', id, updates),
    },
    customers: {
      findByPhone: (phone: string): Promise<any> => ipcRenderer.invoke('customers:findByPhone', phone),
      search: (query: string): Promise<any[]> => ipcRenderer.invoke('customers:search', query),
      list: (): Promise<any[]> => ipcRenderer.invoke('customers:list'),
      getAddresses: (customerId: string): Promise<any[]> => ipcRenderer.invoke('customers:getAddresses', customerId),
      create: (data: any): Promise<any> => ipcRenderer.invoke('customers:create', data),
      update: (userId: string, id: string, updates: any): Promise<any> =>
        ipcRenderer.invoke('customers:update', userId, id, updates),
      getOrderHistory: (customerId: string): Promise<any[]> => ipcRenderer.invoke('customers:getOrderHistory', customerId),
    },
  },

  audit: {
    list: (limit = 50): Promise<unknown[]> => ipcRenderer.invoke('audit:list', limit),
    verifyChain: (): Promise<{ ok: boolean; checkedCount: number; brokenSeq?: number; reason?: string }> =>
      ipcRenderer.invoke('audit:verifyChain'),
    exportCsv: (limit?: number): Promise<{ success: boolean; filePath?: string; canceled?: boolean }> =>
      ipcRenderer.invoke('audit:exportCsv', limit),
  },

  reports: {
    getSalesSummary: (filter?: any): Promise<any> => ipcRenderer.invoke('reports:getSalesSummary', filter),
    getHourlySales: (filter?: any): Promise<any[]> => ipcRenderer.invoke('reports:getHourlySales', filter),
    getTopSellingItems: (filter?: any, limit?: number): Promise<any[]> => ipcRenderer.invoke('reports:getTopSellingItems', filter, limit),
    getSalesByCategory: (filter?: any): Promise<any[]> => ipcRenderer.invoke('reports:getSalesByCategory', filter),
    getCashierPerformance: (filter?: any): Promise<any[]> => ipcRenderer.invoke('reports:getCashierPerformance', filter),
    getShiftHistory: (limit?: number): Promise<any[]> => ipcRenderer.invoke('reports:getShiftHistory', limit),
    exportCsv: (filter?: any): Promise<{ success: boolean; filePath?: string; error?: string; canceled?: boolean }> =>
      ipcRenderer.invoke('reports:exportCsv', filter),
    printShiftReport: (shiftId: string): Promise<unknown> =>
      ipcRenderer.invoke('reports:printShiftReport', shiftId),
  },

  backup: {
    create: (customDir?: string): Promise<{ success: boolean; filePath?: string; sizeBytes?: number; error?: string }> =>
      ipcRenderer.invoke('backup:create', customDir),
    list: (targetDir?: string): Promise<any[]> => ipcRenderer.invoke('backup:list', targetDir),
    verify: (filePath: string): Promise<{ valid: boolean; tablesCount: number; version: number; error?: string }> =>
      ipcRenderer.invoke('backup:verify', filePath),
    restore: (backupFilePath: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('backup:restore', backupFilePath),
    selectDirectory: (): Promise<string | null> => ipcRenderer.invoke('backup:selectDirectory'),
    selectFile: (): Promise<string | null> => ipcRenderer.invoke('backup:selectFile'),
  },

  inventory: {
    listMaterials: (filter?: any): Promise<any[]> => ipcRenderer.invoke('inventory:listMaterials', filter),
    createMaterial: (userId: string, data: any): Promise<any> => ipcRenderer.invoke('inventory:createMaterial', userId, data),
    updateMaterial: (id: string, updates: any): Promise<{ success: boolean }> => ipcRenderer.invoke('inventory:updateMaterial', id, updates),
    deleteMaterial: (id: string): Promise<{ success: boolean }> => ipcRenderer.invoke('inventory:deleteMaterial', id),
    recordPurchase: (userId: string, data: any): Promise<{ id: string; total: number; success: boolean }> =>
      ipcRenderer.invoke('inventory:recordPurchase', userId, data),
    listPurchases: (filter?: any): Promise<any[]> => ipcRenderer.invoke('inventory:listPurchases', filter),
    listStockMovements: (filter?: any): Promise<any[]> => ipcRenderer.invoke('inventory:listStockMovements', filter),
    seedDefaultMaterials: (userId: string): Promise<any> => ipcRenderer.invoke('inventory:seedDefaultMaterials', userId),
    recordWaste: (userId: string, materialId: string, qty: number, reason: string): Promise<any> =>
      ipcRenderer.invoke('inventory:recordWaste', userId, materialId, qty, reason),
    recordAdjustment: (userId: string, materialId: string, countedQty: number, reason: string): Promise<any> =>
      ipcRenderer.invoke('inventory:recordAdjustment', userId, materialId, countedQty, reason),
    saveRecipe: (data: any): Promise<{ success: boolean; recipeId?: string }> => ipcRenderer.invoke('inventory:saveRecipe', data),
    listSuppliers: (): Promise<any[]> => ipcRenderer.invoke('inventory:listSuppliers'),
    createSupplier: (data: any): Promise<any> => ipcRenderer.invoke('inventory:createSupplier', data),
    listMaterialCategories: (): Promise<any[]> => ipcRenderer.invoke('inventory:listMaterialCategories'),
  },

  finance: {
    listAccounts: (): Promise<any[]> => ipcRenderer.invoke('finance:listAccounts'),
    listExpenseCategories: (): Promise<any[]> => ipcRenderer.invoke('finance:listExpenseCategories'),
    recordExpense: (userId: string, data: any): Promise<{ id?: string; success: boolean }> =>
      ipcRenderer.invoke('finance:recordExpense', userId, data),
    recordIncome: (userId: string, data: any): Promise<{ id?: string; success: boolean }> =>
      ipcRenderer.invoke('finance:recordIncome', userId, data),
    recordTransfer: (userId: string, data: any): Promise<{ success: boolean; transferId?: string }> =>
      ipcRenderer.invoke('finance:recordTransfer', userId, data),
    listExpenses: (filter?: any): Promise<any[]> => ipcRenderer.invoke('finance:listExpenses', filter),
  },

  partners: {
    list: (): Promise<Array<{ id: string; name: string; active: number; balance: number }>> =>
      ipcRenderer.invoke('partners:list'),
    withdraw: (
      amountPiasters: number,
      reason: string,
      partnerPin: string,
      partnerUserId?: string,
      shiftId?: string
    ): Promise<any> => ipcRenderer.invoke('partners:withdraw', amountPiasters, reason, partnerPin, partnerUserId, shiftId),
    recordExpense: (
      partnerUserId: string,
      amountPiasters: number,
      categoryId: string,
      reason: string,
      partnerPin: string
    ): Promise<any> => ipcRenderer.invoke('partners:recordExpense', partnerUserId, amountPiasters, categoryId, reason, partnerPin),
    statement: (partnerId?: string, from?: string, to?: string): Promise<any> =>
      ipcRenderer.invoke('partners:statement', partnerId, from, to),
    compare: (from?: string, to?: string): Promise<any[]> =>
      ipcRenderer.invoke('partners:compare', from, to),
    settle: (
      partnerId: string,
      period: { start: string; end: string },
      signedName: string,
      ownerPin: string
    ): Promise<any> => ipcRenderer.invoke('partners:settle', partnerId, period, signedName, ownerPin),
    reverse: (transactionId: string, reason: string): Promise<any> =>
      ipcRenderer.invoke('partners:reverse', transactionId, reason),
    printStatement: (partnerId: string, from?: string, to?: string): Promise<any> =>
      ipcRenderer.invoke('partners:printStatement', partnerId, from, to),
  },

  on: (channel: string, callback: (...args: unknown[]) => void): (() => void) => {
    const subscription = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args);
    ipcRenderer.on(channel, subscription);
    return () => {
      ipcRenderer.removeListener(channel, subscription);
    };
  },
};

contextBridge.exposeInMainWorld('api', api);

export type ElectronAPI = typeof api;
