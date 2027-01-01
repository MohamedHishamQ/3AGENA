/**
 * Agina POS - Shared Frontend API Types
 */

export interface SafeUser {
  id: string;
  name: string;
  role: 'owner' | 'manager' | 'cashier' | 'partner';
  active: number;
  max_discount_percent: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ShiftInfo {
  id: string;
  user_id: string;
  user_name?: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number; // piasters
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

// Order Types for POS
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type OrderStatus = 'open' | 'paid' | 'held' | 'voided' | 'refunded' | 'partially_refunded';
export type PaymentMethod = 'cash' | 'card' | 'wallet';

export interface OrderLineItem {
  id?: string;
  item_id: string | null; // null for combo/offer lines
  variant_id?: string | null;
  name_snapshot: string;
  variant_name_snapshot?: string | null;
  unit_price_snapshot: number; // piasters
  qty: number;
  note?: string | null;
  modifiers?: {
    option_id?: string | null;
    name_snapshot: string;
    price_delta_snapshot: number; // piasters
  }[];
}

export interface CalculatedOrderTotals {
  subtotal: number;
  discount_amount: number;
  service_charge: number;
  tax: number;
  delivery_fee: number;
  total: number;
  lines: { line_total: number }[];
}

export interface PaymentItem {
  method: PaymentMethod;
  amount: number; // piasters
  received?: number;
  change?: number;
}

// ---------- Dining & Delivery (Phase D) ----------

export interface TableRowInfo {
  id: string;
  name: string;
  zone: string | null;
  sort_order: number;
  status: 'free' | 'occupied';
}

export interface DeliveryZoneInfo {
  id: string;
  name: string;
  fee: number; // piasters
  active: number;
}

export interface DriverInfo {
  id: string;
  name: string;
  phone: string | null;
  active: number;
}

export interface CustomerInfo {
  id: string;
  name: string;
  phone: string | null;
  extra_phones?: string[];
  notes: string | null;
  order_count: number;
  last_order_at: string | null;
  default_address?: string | null;
  default_area?: string | null;
}

export interface CustomerAddressInfo {
  id: string;
  customer_id: string;
  address: string;
  area: string | null;
  is_default: number;
}

export interface CreateOrderPayload {
  id?: string;
  type: OrderType;
  status?: OrderStatus;
  table_id?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  delivery_address?: string | null;
  delivery_area?: string | null;
  delivery_fee?: number;
  driver_id?: string | null;
  discount_type?: 'percent' | 'fixed' | null;
  discount_value?: number | null;
  discount_percent_bp?: number | null;
  discount_value_piasters?: number | null;
  discount_reason?: string | null;
  approval_token?: string | null;
  on_partner_account?: boolean;
  partner_user_id?: string | null;
  partner_pin?: string | null;
  note?: string | null;
  shift_id: string;
  user_id: string;
  lines: OrderLineItem[];
  payments?: PaymentItem[];
  idempotency_key?: string;
}

export interface ElectronAPI {
  app: {
    getVersion(): Promise<string>;
    getPlatform(): Promise<string>;
    getDbPath(): Promise<string>;
    getClockStatus(): Promise<{ flagged: boolean; maxSeenUtc: string | null; flaggedAt: string | null }>;
    confirmClockByOwner(reason: string): Promise<{ flagged: boolean; maxSeenUtc: string | null; flaggedAt: string | null }>;
  };
  settings: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    getAll(): Promise<Record<string, unknown>>;
  };
  db: {
    healthCheck(): Promise<{ ok: boolean; version: number; tables: number }>;
  };
  auth?: {
    logout(): Promise<{ success: boolean }>;
    getSession(): Promise<SafeUser | null>;
  };
  users: {
    hasOwner(): Promise<boolean>;
    list(): Promise<SafeUser[]>;
    authenticate(
      userId: string,
      pin: string,
      purpose?: 'login' | 'approval'
    ): Promise<{ success: boolean; user?: SafeUser; approvalToken?: string; error?: string }>;
    setupOwner(name: string, pin: string): Promise<SafeUser>;
    create(
      creatorUserId: string,
      data: { name: string; role: 'owner' | 'manager' | 'cashier' | 'partner'; pin: string; max_discount_percent?: number }
    ): Promise<SafeUser>;
    update(
      editorUserId: string,
      id: string,
      updates: { name?: string; role?: 'owner' | 'manager' | 'cashier' | 'partner'; pin?: string; active?: number; max_discount_percent?: number }
    ): Promise<{ success: boolean }>;
    delete(deleterUserId: string, id: string): Promise<{ success: boolean }>;
    changeOwnerPin(currentPin: string, newPin: string): Promise<{ success: boolean }>;
  };
  shifts: {
    getCurrent(): Promise<ShiftInfo | null>;
    getLastClosedHandover(): Promise<{ shift_id: string; closed_at: string | null; closing_counted_total: number } | null>;
    getCashierView(shiftId: string): Promise<{
      shift_id: string;
      opened_at: string;
      cashier_name: string;
      orders_count: number;
      held_count: number;
      allowed_denominations: number[];
    }>;
    open(
      denominations: Array<{ denomination_piasters: number; qty: number }>,
      notes?: string
    ): Promise<ShiftInfo>;
    addCashMovement(
      shiftId: string,
      userId: string,
      type: 'in' | 'out',
      amountPiasters: number,
      reason: string
    ): Promise<CashMovementInfo>;
    getMovements(shiftId: string): Promise<CashMovementInfo[]>;
    getSummary(shiftId: string): Promise<ShiftSummaryInfo>;
    close(
      shiftId: string,
      denominations: Array<{ denomination_piasters: number; qty: number }>,
      notes?: string
    ): Promise<{
      shift_id: string;
      closed_at: string | null;
      closing_counted_total: number;
      status: 'closed';
      message: string;
    }>;
    reopen(shiftId: string, reason: string): Promise<ShiftInfo>;
  };
  menu: {
    getCategories(activeOnly?: boolean): Promise<CategoryInfo[]>;
    createCategory(userId: string, data: any): Promise<CategoryInfo>;
    updateCategory(userId: string, id: string, data: any): Promise<CategoryInfo>;
    deleteCategory(userId: string, id: string): Promise<{ success: boolean }>;

    getItems(categoryId?: string, activeOnly?: boolean): Promise<MenuItemInfo[]>;
    getItem(id: string): Promise<MenuItemInfo | null>;
    createItem(userId: string, data: any): Promise<MenuItemInfo>;
    updateItem(userId: string, id: string, data: any): Promise<MenuItemInfo>;
    deleteItem(userId: string, id: string): Promise<{ success: boolean }>;
    duplicateItem(userId: string, id: string): Promise<MenuItemInfo>;
    toggleAvailability(userId: string, id: string): Promise<MenuItemInfo>;
    toggleFavorite(userId: string, id: string): Promise<MenuItemInfo>;

    getModifierGroups(): Promise<ModifierGroupInfo[]>;
    createModifierGroup(userId: string, data: any): Promise<ModifierGroupInfo>;
    deleteModifierGroup(userId: string, id: string): Promise<{ success: boolean }>;

    getCombos(): Promise<ComboInfo[]>;
    createCombo(userId: string, data: any): Promise<ComboInfo>;
    deleteCombo(userId: string, id: string): Promise<{ success: boolean }>;

    export(): Promise<{
      categories: CategoryInfo[];
      items: MenuItemInfo[];
      modifier_groups: ModifierGroupInfo[];
      combos: ComboInfo[];
    }>;
    import(userId: string, data: any): Promise<{ success: boolean }>;
    runSeed(force?: boolean): Promise<{ success: boolean }>;
  };
  orders: {
    calculateTotals(input: any): Promise<CalculatedOrderTotals>;
    getPricingDefaults(): Promise<{
      tax_enabled: boolean;
      tax_percent: number;
      tax_inclusive: boolean;
      service_charge_enabled: boolean;
      service_charge_percent: number;
      service_charge_dine_in_only: boolean;
      rounding_rule: 'none' | 'nearest_50' | 'nearest_100';
      default_delivery_fee: number;
    }>;
    create(input: CreateOrderPayload): Promise<{ orderId: string; dailyNumber: number; total: number }>;
    update(
      orderId: string,
      input: CreateOrderPayload,
      approvalToken?: string
    ): Promise<{ orderId: string; dailyNumber: number; total: number }>;
    pay(
      orderId: string,
      shiftId: string,
      userId: string,
      payments: PaymentItem[],
      options?: { idempotencyKey?: string; collectedAmount?: number }
    ): Promise<{ success: boolean; duplicate?: boolean; paymentDifference?: number }>;
    getHeld(): Promise<any[]>;
    resumeHeld(orderId: string): Promise<any>;
    discardHeld(userId: string, orderId: string): Promise<{ success: boolean }>;
    saveDraft(draftJson: string): Promise<{ success: boolean }>;
    getDraft(): Promise<string | null>;
    clearDraft(): Promise<{ success: boolean }>;
    listActive(): Promise<any[]>;
    listHistory(filter?: {
      date?: string;
      shiftId?: string;
      allShifts?: boolean;
      orderNumber?: string | number;
      limit?: number;
    }): Promise<any[]>;
    getDetails(orderId: string): Promise<any | null>;
    voidOrder(
      userId: string,
      orderId: string,
      reason: string,
      approvedBy?: string,
      approvalToken?: string
    ): Promise<{ success: boolean }>;
    refundOrder(
      userId: string,
      orderId: string,
      amount: number,
      reason: string,
      approvedBy?: string,
      approvalToken?: string
    ): Promise<{ refunded_amount: number; status: string }>;
    collectDifference(
      orderId: string,
      amountPiasters: number,
      method: PaymentMethod,
      reason: string,
      approvalToken?: string,
      idempotencyKey?: string
    ): Promise<{ success: boolean; paymentId: string; shiftId: string; duplicate?: boolean }>;
  };
  audit: {
    list(limit?: number): Promise<unknown[]>;
    verifyChain(): Promise<{ ok: boolean; checkedCount: number; brokenSeq?: number; reason?: string }>;
    exportCsv(limit?: number): Promise<{ success: boolean; filePath?: string; canceled?: boolean }>;
  };
  print: {
    getConfig(): Promise<{
      receipt_printer: string;
      kitchen_printer: string;
      paper_width: '80mm' | '58mm';
      print_method: 'thermal_raster' | 'windows_driver' | 'escpos_raw';
      auto_print_receipt: boolean;
      auto_print_kitchen: boolean;
      cash_drawer_on_cash: boolean;
      receipt_digits: 'western' | 'arabic_indic';
    }>;
    setConfig(updates: Record<string, unknown>): Promise<{ success: boolean }>;
    listPrinters(): Promise<string[]>;
    test(): Promise<{
      success: boolean;
      jobId?: string;
      status?: 'done' | 'failed';
      error?: string | null;
      errorAr?: string | null;
      deviceName?: string;
      method?: string;
      durationMs?: number;
    }>;
    getDiagnostics(limit?: number): Promise<{
      config: {
        receipt_printer: string;
        kitchen_printer: string;
        paper_width: '80mm' | '58mm';
        print_method: 'thermal_raster' | 'windows_driver' | 'escpos_raw';
        auto_print_receipt: boolean;
        auto_print_kitchen: boolean;
        cash_drawer_on_cash: boolean;
        receipt_digits: 'western' | 'arabic_indic';
      };
      availablePrinters: Array<{ name: string; displayName: string; isDefault: boolean; status: number }>;
      savedReceiptPrinterFound: boolean;
      savedKitchenPrinterFound: boolean;
      failedCount: number;
      totalFailedAllTime: number;
      pendingCount: number;
      ignoredBefore: string | null;
      lastError: string | null;
      lastErrorAr: string | null;
      recentJobs: Array<{
        id: string;
        type: string;
        order_id: string | null;
        status: 'pending' | 'printing' | 'done' | 'failed';
        attempts: number;
        last_error: string | null;
        error_ar?: string | null;
        created_at: string;
      }>;
    }>;
    clearFailed(): Promise<{ ignoredBefore: string; clearedCount: number }>;
    listJobs(limit?: number): Promise<unknown[]>;
    failedCount(): Promise<number>;
    retryJob(jobId: string): Promise<{ success: boolean; error?: string | null; errorAr?: string | null }>;
    openCashDrawer(reason: string, approvalToken?: string): Promise<any>;
    reprintReceipt(orderId: string): Promise<unknown>;
    reprintLastReceipt(): Promise<unknown>;
    enqueueShiftReport(shiftId: string): Promise<unknown>;
  };
  dining: {
    tables: {
      list(): Promise<TableRowInfo[]>;
      create(name: string, zone?: string): Promise<TableRowInfo>;
      update(id: string, updates: any): Promise<{ success: boolean }>;
      delete(id: string): Promise<{ success: boolean }>;
    };
    zones: {
      list(activeOnly?: boolean): Promise<DeliveryZoneInfo[]>;
      create(name: string, fee: number): Promise<DeliveryZoneInfo>;
      update(id: string, updates: any): Promise<{ success: boolean }>;
    };
    drivers: {
      list(activeOnly?: boolean): Promise<DriverInfo[]>;
      create(name: string, phone?: string): Promise<DriverInfo>;
      update(id: string, updates: any): Promise<{ success: boolean }>;
    };
    customers: {
      findByPhone(phone: string): Promise<CustomerInfo | null>;
      search(query: string): Promise<CustomerInfo[]>;
      list(): Promise<CustomerInfo[]>;
      getAddresses(customerId: string): Promise<CustomerAddressInfo[]>;
      create(data: {
        name: string;
        phone?: string | null;
        extra_phones?: string[] | string | null;
        address?: string | null;
        area?: string | null;
        notes?: string | null;
      }): Promise<CustomerInfo>;
      update(userId: string, id: string, updates: {
        name?: string;
        phone?: string | null;
        extra_phones?: string[] | string | null;
        notes?: string | null;
        address?: string | null;
        area?: string | null;
      }): Promise<CustomerInfo>;
      getOrderHistory(customerId: string): Promise<Array<{
        id: string;
        daily_number: number;
        order_date: string;
        type: string;
        status: string;
        total: number;
        delivery_area: string | null;
        delivery_address: string | null;
        created_at: string;
        paid_at: string | null;
      }>>;
    };
  };
  reports: {
    getSalesSummary(filter?: any): Promise<{
      totalOrders: number;
      grossSales: number;
      netSales: number;
      subtotal: number;
      discountTotal: number;
      taxTotal: number;
      serviceChargeTotal: number;
      deliveryFeeTotal: number;
      orderTypeBreakdown: {
        dineIn: { count: number; total: number };
        takeaway: { count: number; total: number };
        delivery: { count: number; total: number };
      };
      paymentMethodBreakdown: {
        cash: number;
        card: number;
        wallet: number;
      };
      refundsSummary: {
        count: number;
        totalAmount: number;
      };
    }>;
    getHourlySales(filter?: any): Promise<Array<{
      hour: number;
      label: string;
      orderCount: number;
      totalSales: number;
    }>>;
    getTopSellingItems(filter?: any, limit?: number): Promise<Array<{
      name: string;
      qty: number;
      revenue: number;
    }>>;
    getSalesByCategory(filter?: any): Promise<Array<{
      categoryId: string;
      categoryName: string;
      color: string;
      qty: number;
      revenue: number;
      percentage: number;
    }>>;
    getCashierPerformance(filter?: any): Promise<Array<{
      userId: string;
      userName: string;
      role: string;
      orderCount: number;
      totalSales: number;
      avgOrderValue: number;
    }>>;
    getShiftHistory(limit?: number): Promise<Array<{
      id: string;
      userName: string;
      status: 'open' | 'closed';
      openedAt: string;
      closedAt: string | null;
      openingCash: number;
      countedCash: number | null;
      expectedCash: number | null;
      difference: number | null;
      ordersCount: number;
      totalSales: number;
    }>>;
    exportCsv(filter?: any): Promise<{ success: boolean; filePath?: string; error?: string; canceled?: boolean }>;
    printShiftReport(shiftId: string): Promise<unknown>;
  };
  backup: {
    create(customDir?: string): Promise<{ success: boolean; filePath?: string; sizeBytes?: number; error?: string }>;
    list(targetDir?: string): Promise<Array<{
      filename: string;
      fullPath: string;
      sizeBytes: number;
      sizeFormatted: string;
      createdAt: string;
    }>>;
    verify(filePath: string): Promise<{ valid: boolean; tablesCount: number; version: number; error?: string }>;
    restore(backupFilePath: string): Promise<{ success: boolean; error?: string }>;
    selectDirectory(): Promise<string | null>;
    selectFile(): Promise<string | null>;
  };
  inventory: {
    listMaterials(filter?: { categoryId?: string; lowStockOnly?: boolean }): Promise<any[]>;
    createMaterial(userId: string, data: any): Promise<any>;
    updateMaterial(id: string, updates: any): Promise<{ success: boolean }>;
    deleteMaterial(id: string): Promise<{ success: boolean }>;
    recordPurchase(userId: string, data: {
      supplier_id?: string;
      items: Array<{
        material_id: string;
        qty: number;
        unit?: string;
        unit_price: number;
        line_total?: number;
      }>;
      payment_source?: string;
      notes?: string;
      paid?: number;
    }): Promise<{ id: string; total: number; success: boolean }>;
    listPurchases(filter?: { supplierId?: string; limit?: number }): Promise<any[]>;
    listStockMovements(filter?: { materialId?: string; type?: string; limit?: number }): Promise<any[]>;
    seedDefaultMaterials(userId: string): Promise<{ seeded: boolean; count: number; message: string }>;
    recordWaste(userId: string, materialId: string, qty: number, reason: string): Promise<any>;
    recordAdjustment(userId: string, materialId: string, countedQty: number, reason: string): Promise<any>;
    saveRecipe(data: any): Promise<{ success: boolean; recipeId?: string }>;
    listSuppliers(): Promise<any[]>;
    createSupplier(data: any): Promise<any>;
    listMaterialCategories(): Promise<any[]>;
  };
  finance: {
    listAccounts(): Promise<any[]>;
    listExpenseCategories(): Promise<any[]>;
    recordExpense(userId: string, data: any): Promise<{ id?: string; success: boolean }>;
    recordIncome(userId: string, data: any): Promise<{ id?: string; success: boolean }>;
    recordTransfer(userId: string, data: any): Promise<{ success: boolean; transferId?: string }>;
    listExpenses(filter?: any): Promise<any[]>;
  };
  partners: {
    list(): Promise<Array<{ id: string; name: string; active: number; balance: number }>>;
    withdraw(
      amountPiasters: number,
      reason: string,
      partnerPin: string,
      partnerUserId?: string,
      shiftId?: string
    ): Promise<any>;
    recordExpense(
      partnerUserId: string,
      amountPiasters: number,
      categoryId: string,
      reason: string,
      partnerPin: string
    ): Promise<any>;
    statement(partnerId?: string, from?: string, to?: string): Promise<any>;
    compare(from?: string, to?: string): Promise<any[]>;
    settle(
      partnerId: string,
      period: { start: string; end: string },
      signedName: string,
      ownerPin: string
    ): Promise<any>;
    reverse(transactionId: string, reason: string): Promise<any>;
    printStatement(partnerId: string, from?: string, to?: string): Promise<any>;
  };
  on(channel: string, callback: (...args: unknown[]) => void): () => void;
}

declare global {
  interface Window {
    api?: ElectronAPI;
  }
}
