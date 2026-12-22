/**
 * Agina POS - Browser Preview Bridge (AI Studio Web Preview ONLY)
 *
 * IMPORTANT:
 * - On Electron (Windows desktop devices), `window.api` is provided by `electron/preload.ts`
 *   BEFORE the renderer script runs. This module checks `if (window.api) return false;`
 *   so it NEVER activates inside Electron and NEVER touches real SQLite data.
 * - Inside a standalone web browser preview (where Electron IPC does not exist),
 *   this installs a self-contained localStorage-backed bridge so the UI can be
 *   signed into and previewed end-to-end.
 */

import type {
  ElectronAPI,
  SafeUser,
  ShiftInfo,
  ShiftSummaryInfo,
  CashMovementInfo,
  OrderStatus,
  CategoryInfo,
  MenuItemInfo,
  DeliveryZoneInfo,
  TableRowInfo,
  CustomerInfo,
  PaymentItem,
  CreateOrderPayload,
  CalculatedOrderTotals,
} from '@/types/api';

const STORAGE_KEY = 'agina_pos_browser_preview_v1';
let previewActive = false;

export function isBrowserPreviewMode(): boolean {
  return previewActive;
}

interface StoredUser extends SafeUser {
  pin: string;
}

interface StoredOrder {
  id: string;
  daily_number: number;
  order_date: string;
  type: 'dine_in' | 'takeaway' | 'delivery';
  status: OrderStatus;
  kitchen_status: 'new' | 'preparing' | 'ready' | 'done';
  table_id: string | null;
  table_name: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  delivery_area: string | null;
  delivery_fee: number;
  subtotal: number;
  discount_type: 'percent' | 'fixed' | null;
  discount_value: number | null;
  discount_amount: number;
  discount_reason: string | null;
  service_charge: number;
  tax: number;
  total: number;
  refunded_amount: number;
  collected_amount: number | null;
  payment_difference: number | null;
  note: string | null;
  shift_id: string;
  created_shift_id: string;
  user_id: string;
  cashier_name: string;
  idempotency_key?: string;
  held_at: string | null;
  paid_at: string | null;
  created_at: string;
  lines: any[];
  payments: Array<{ id: string; method: 'cash' | 'card' | 'wallet'; amount: number; received?: number; change_amount: number; shift_id: string; idempotency_key?: string; payment_type?: string }>;
  refunds: Array<{ id: string; amount: number; reason: string; shift_id: string; created_at: string }>;
}

interface StoredCustomer extends CustomerInfo {
  addresses: Array<{ id: string; customer_id: string; address: string; area: string | null; is_default: number }>;
}

interface PreviewState {
  users: StoredUser[];
  sessionUserId: string | null;
  shifts: Array<ShiftInfo & { cash_in: number; cash_out: number; user_name: string; movements?: CashMovementInfo[] }>;
  categories: CategoryInfo[];
  items: MenuItemInfo[];
  tables: TableRowInfo[];
  zones: DeliveryZoneInfo[];
  drivers: Array<{ id: string; name: string; phone: string | null; active: number }>;
  customers: StoredCustomer[];
  orders: StoredOrder[];
  audit: Array<{ id: string; action: string; entity: string; entity_id: string; user_name: string; created_at: string }>;
  settings: Record<string, unknown>;
  draft: string | null;
}

const uid = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const todayIso = () => new Date().toISOString().slice(0, 10);

const normalizePhone = (raw?: string | null): string =>
  (raw || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-()+.]/g, '')
    .trim();

function seedState(): PreviewState {
  const now = new Date().toISOString();
  const cat1 = 'cat-feteer';
  const cat2 = 'cat-pizza';
  const cat3 = 'cat-crepe';
  const cust1Id = 'cust-1';

  return {
    users: [
      { id: 'u-owner', name: 'المالك (معاينة)', role: 'owner', pin: '1234', active: 1, max_discount_percent: 100, created_at: now, updated_at: now, deleted_at: null },
      { id: 'u-manager', name: 'المدير (معاينة)', role: 'manager', pin: '2222', active: 1, max_discount_percent: 25, created_at: now, updated_at: now, deleted_at: null },
      { id: 'u-cashier', name: 'كاشير (معاينة)', role: 'cashier', pin: '5678', active: 1, max_discount_percent: 10, created_at: now, updated_at: now, deleted_at: null },
    ],
    sessionUserId: null,
    shifts: [],
    categories: [
      { id: cat1, name_ar: 'فطير شرقي ومشلتت', name_en: 'Feteer', color: '#B21F24', sort_order: 1, active: 1 },
      { id: cat2, name_ar: 'بيتزا', name_en: 'Pizza', color: '#71330F', sort_order: 2, active: 1 },
      { id: cat3, name_ar: 'كريب', name_en: 'Crepe', color: '#D97706', sort_order: 3, active: 1 },
    ],
    items: [
      { id: 'it-1', category_id: cat1, name_ar: 'فطير مشلتت سادة', name_en: 'Plain Feteer', description: null, base_price: 12000, image_path: null, active: 1, available: 1, available_online: 1, is_favorite: 1, sort_order: 1, variants: [], modifier_group_ids: [] },
      { id: 'it-2', category_id: cat1, name_ar: 'فطير شرقي سجق', name_en: 'Sausage Feteer', description: null, base_price: 14500, image_path: null, active: 1, available: 1, available_online: 1, is_favorite: 1, sort_order: 2, variants: [], modifier_group_ids: [] },
      { id: 'it-3', category_id: cat1, name_ar: 'فطير فراخ بالجبن', name_en: 'Chicken Cheese Feteer', description: null, base_price: 15500, image_path: null, active: 1, available: 1, available_online: 1, is_favorite: 1, sort_order: 3, variants: [], modifier_group_ids: [] },
      { id: 'it-4', category_id: cat2, name_ar: 'بيتزا مارجريتا', name_en: 'Margherita', description: null, base_price: 11000, image_path: null, active: 1, available: 1, available_online: 1, is_favorite: 1, sort_order: 4, variants: [], modifier_group_ids: [] },
      { id: 'it-5', category_id: cat2, name_ar: 'بيتزا سوبر سوبريم', name_en: 'Super Supreme', description: null, base_price: 16500, image_path: null, active: 1, available: 1, available_online: 1, is_favorite: 0, sort_order: 5, variants: [], modifier_group_ids: [] },
      { id: 'it-6', category_id: cat3, name_ar: 'كريب شاورما فراخ', name_en: 'Chicken Shawarma Crepe', description: null, base_price: 9500, image_path: null, active: 1, available: 1, available_online: 1, is_favorite: 1, sort_order: 6, variants: [], modifier_group_ids: [] },
    ],
    tables: [
      { id: 't-1', name: 'طاولة 1', zone: 'الصالة الرئيسية', sort_order: 1, status: 'free' },
      { id: 't-2', name: 'طاولة 2', zone: 'الصالة الرئيسية', sort_order: 2, status: 'free' },
      { id: 't-3', name: 'طاولة 3', zone: 'خارجي', sort_order: 3, status: 'free' },
    ],
    zones: [
      { id: 'z-1', name: 'المعادي', fee: 2000, active: 1 },
      { id: 'z-2', name: 'مدينة نصر', fee: 2500, active: 1 },
      { id: 'z-3', name: 'الهرم', fee: 3000, active: 1 },
    ],
    drivers: [{ id: 'd-1', name: 'أحمد مندوب', phone: '01000000001', active: 1 }],
    customers: [
      {
        id: cust1Id,
        name: 'أحمد علي',
        phone: '01011112222',
        extra_phones: ['01133334444'],
        notes: 'بدون شطة',
        order_count: 2,
        last_order_at: now,
        default_address: '10 شارع النصر',
        default_area: 'المعادي',
        addresses: [{ id: 'addr-1', customer_id: cust1Id, address: '10 شارع النصر', area: 'المعادي', is_default: 1 }],
      },
    ],
    orders: [],
    audit: [{ id: 'a-1', action: 'preview_initialized', entity: 'system', entity_id: 'preview', user_name: 'النظام', created_at: now }],
    settings: {
      restaurant_name: 'مطعم عجينة',
      restaurant_phone: '01012345678',
      restaurant_address: 'المعادي، القاهرة',
      tax_number: '123-456-789',
      receipt_header: 'أشهى الفطير المشلتت والبيتزا الشرقية',
      receipt_footer: 'شكراً لزيارتكم!',
      paper_width: '80mm',
      print_method: 'thermal_raster',
      auto_print_receipt: true,
      auto_print_kitchen: true,
      cash_drawer_on_cash: false,
      receipt_digits: 'western',
      idle_lock_minutes: 10,
      tax_enabled: false,
      tax_percent: 14,
      tax_inclusive: false,
      service_charge_enabled: false,
      service_charge_percent: 12,
      service_charge_dine_in_only: true,
      rounding_rule: 'none',
      default_delivery_fee: 0,
    },
    draft: null,
  };
}

function loadState(): PreviewState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as PreviewState;
  } catch {
    // ignore corrupt preview storage
  }
  const fresh = seedState();
  saveState(fresh);
  return fresh;
}

function saveState(s: PreviewState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore quota issues
  }
}

const toSafeUser = (u: StoredUser): SafeUser => {
  const { pin: _pin, ...safe } = u;
  return safe;
};

function calcTotals(input: any): CalculatedOrderTotals {
  const lines = (input?.lines || []).map((l: any) => {
    const modsSum = (l.modifiers || []).reduce((s: number, m: any) => s + (m.price_delta_snapshot || 0), 0);
    const unit = (l.unit_price_snapshot || 0) + modsSum;
    return { ...l, line_total: unit * (l.qty || 1) };
  });
  const subtotal = lines.reduce((s: number, l: any) => s + l.line_total, 0);
  let discount_amount = 0;
  if (input?.discount_type === 'percent' && input?.discount_value) {
    discount_amount = Math.round(subtotal * (Number(input.discount_value) / 100));
  } else if (input?.discount_type === 'fixed' && input?.discount_value) {
    discount_amount = Math.round(Number(input.discount_value));
  }
  discount_amount = Math.min(discount_amount, subtotal);
  const delivery_fee = input?.type === 'delivery' ? Number(input?.delivery_fee || 0) : 0;
  const total = Math.max(0, subtotal - discount_amount + delivery_fee);
  return { subtotal, discount_amount, service_charge: 0, tax: 0, delivery_fee, total, lines };
}

function buildShiftSummary(s: PreviewState, shiftId: string): ShiftSummaryInfo {
  const sh = s.shifts.find((x) => x.id === shiftId);
  if (!sh) throw new Error('الوردية غير موجودة');
  let cash_sales = 0, card_sales = 0, wallet_sales = 0, cash_refunds = 0;
  const paidOrderIds = new Set<string>();
  for (const o of s.orders) {
    for (const p of o.payments) {
      if (p.shift_id === shiftId) {
        if (p.method === 'cash') cash_sales += p.amount;
        else if (p.method === 'card') card_sales += p.amount;
        else wallet_sales += p.amount;
        if (o.status === 'paid' || o.status === 'refunded') paidOrderIds.add(o.id);
      }
    }
    for (const r of o.refunds) {
      if (r.shift_id === shiftId) cash_refunds += r.amount;
    }
  }
  const unpaidHeld = s.orders.filter((o) => o.status === 'held');
  const expected_cash = sh.opening_cash + cash_sales + (sh.cash_in || 0) - (sh.cash_out || 0) - cash_refunds;
  const difference = sh.counted_cash !== null ? sh.counted_cash - expected_cash : null;
  return {
    shift: {
      id: sh.id,
      user_id: sh.user_id,
      user_name: sh.user_name,
      opened_at: sh.opened_at,
      closed_at: sh.closed_at,
      opening_cash: sh.opening_cash,
      counted_cash: sh.counted_cash ?? null,
      expected_cash,
      notes: sh.notes,
      status: sh.status,
      created_at: sh.created_at,
      updated_at: sh.updated_at,
    },
    opening_cash: sh.opening_cash,
    cash_sales,
    card_sales,
    wallet_sales,
    total_sales: cash_sales + card_sales + wallet_sales,
    orders_count: paidOrderIds.size,
    cash_in: sh.cash_in || 0,
    cash_out: sh.cash_out || 0,
    cash_refunds,
    expected_cash,
    counted_cash: sh.counted_cash ?? null,
    difference,
    movements: sh.movements || [],
    unpaid_held_count: unpaidHeld.length,
    unpaid_held_total: unpaidHeld.reduce((sum, o) => sum + o.total, 0),
  };
}

export function installBrowserApiFallbackIfNeeded(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.api) return false; // Real Electron preload is present — never interfere!

  previewActive = true;
  const api: ElectronAPI = {
    app: {
      getVersion: async () => '1.0.0-preview',
      getPlatform: async () => 'browser',
      getDbPath: async () => 'localStorage://agina-preview',
    },
    settings: {
      get: async (key) => loadState().settings[key],
      set: async (key, val) => {
        const s = loadState();
        s.settings[key] = val;
        saveState(s);
      },
      getAll: async () => ({ ...loadState().settings }),
    },
    db: {
      healthCheck: async () => ({ ok: true, version: 5, tables: 12 }),
    },
    auth: {
      logout: async () => {
        const s = loadState();
        s.sessionUserId = null;
        saveState(s);
        return { success: true };
      },
      getSession: async () => {
        const s = loadState();
        const u = s.users.find((x) => x.id === s.sessionUserId);
        return u ? toSafeUser(u) : null;
      },
    },
    users: {
      hasOwner: async () => loadState().users.some((u) => u.role === 'owner' && u.active === 1),
      list: async () => loadState().users.filter((u) => u.active === 1).map(toSafeUser),
      authenticate: async (userId, pin, purpose = 'login') => {
        const s = loadState();
        const u = s.users.find((x) => x.id === userId && x.active === 1);
        if (!u || u.pin !== pin) return { success: false, error: 'الرقم السري غير صحيح' };
        if (purpose === 'approval') {
          if (u.role !== 'owner' && u.role !== 'manager') return { success: false, error: 'يتطلب مدير أو مالك' };
          return { success: true, user: toSafeUser(u), approvalToken: `prev-${uid()}` };
        }
        s.sessionUserId = u.id;
        saveState(s);
        return { success: true, user: toSafeUser(u) };
      },
      setupOwner: async (name, pin) => {
        const s = loadState();
        const now = new Date().toISOString();
        const u: StoredUser = { id: uid(), name, role: 'owner', pin, active: 1, max_discount_percent: 100, created_at: now, updated_at: now, deleted_at: null };
        s.users.push(u);
        s.sessionUserId = u.id;
        saveState(s);
        return toSafeUser(u);
      },
      create: async (_c, data) => {
        const s = loadState();
        const now = new Date().toISOString();
        const u: StoredUser = { id: uid(), name: data.name, role: data.role, pin: data.pin, active: 1, max_discount_percent: data.max_discount_percent ?? 10, created_at: now, updated_at: now, deleted_at: null };
        s.users.push(u);
        saveState(s);
        return toSafeUser(u);
      },
      update: async (_e, id, updates) => {
        const s = loadState();
        const u = s.users.find((x) => x.id === id);
        if (u) Object.assign(u, updates);
        saveState(s);
        return { success: true };
      },
      delete: async (_d, id) => {
        const s = loadState();
        const u = s.users.find((x) => x.id === id);
        if (u) u.active = 0;
        saveState(s);
        return { success: true };
      },
    },
    shifts: {
      getCurrent: async () => loadState().shifts.find((sh) => sh.status === 'open') || null,
      open: async (userId, openingCash, notes) => {
        const s = loadState();
        const u = s.users.find((x) => x.id === userId);
        const now = new Date().toISOString();
        const sh = {
          id: uid(),
          user_id: userId,
          user_name: u?.name || 'مستخدم',
          opened_at: now,
          closed_at: null,
          opening_cash: openingCash,
          expected_cash: openingCash,
          counted_cash: null,
          status: 'open' as const,
          notes: notes || null,
          created_at: now,
          updated_at: now,
          cash_in: 0,
          cash_out: 0,
        };
        s.shifts.push(sh);
        saveState(s);
        return sh;
      },
      addCashMovement: async (shiftId, userId, type, amount, reason) => {
        const s = loadState();
        const sh = s.shifts.find((x) => x.id === shiftId);
        const u = s.users.find((x) => x.id === userId);
        const movement: CashMovementInfo = {
          id: uid(),
          shift_id: shiftId,
          type,
          amount,
          reason: reason || '',
          user_id: userId,
          user_name: u?.name || 'مستخدم',
          created_at: new Date().toISOString(),
        };
        if (sh) {
          if (type === 'in') sh.cash_in = (sh.cash_in || 0) + amount;
          else sh.cash_out = (sh.cash_out || 0) + amount;
          sh.movements = [...(sh.movements || []), movement];
          sh.updated_at = movement.created_at;
        }
        saveState(s);
        return movement;
      },
      getMovements: async (shiftId) => {
        const sh = loadState().shifts.find((x) => x.id === shiftId);
        return sh?.movements || [];
      },
      getSummary: async (shiftId) => buildShiftSummary(loadState(), shiftId),
      close: async (shiftId, _u, countedCash) => {
        const s = loadState();
        const summary = buildShiftSummary(s, shiftId);
        const sh = s.shifts.find((x) => x.id === shiftId);
        if (sh) {
          sh.status = 'closed';
          sh.closed_at = new Date().toISOString();
          sh.counted_cash = countedCash;
          sh.expected_cash = summary.expected_cash;
          sh.updated_at = new Date().toISOString();
        }
        saveState(s);
        return buildShiftSummary(s, shiftId);
      },
    },
    menu: {
      getCategories: async (activeOnly = true) => loadState().categories.filter((c) => !activeOnly || c.active === 1),
      createCategory: async (_u, data) => {
        const s = loadState();
        const c = { id: uid(), name_ar: data.name_ar, name_en: data.name_en || null, color: data.color || '#B21F24', sort_order: s.categories.length + 1, active: 1 };
        s.categories.push(c);
        saveState(s);
        return c;
      },
      updateCategory: async (_u, id, data) => {
        const s = loadState();
        const c = s.categories.find((x) => x.id === id);
        if (c) Object.assign(c, data);
        saveState(s);
        return c!;
      },
      deleteCategory: async (_u, id) => {
        const s = loadState();
        s.categories = s.categories.filter((x) => x.id !== id);
        saveState(s);
        return { success: true };
      },
      getItems: async (categoryId, activeOnly = true) =>
        loadState().items.filter((i) => (!categoryId || i.category_id === categoryId) && (!activeOnly || i.active === 1)),
      getItem: async (id) => loadState().items.find((i) => i.id === id) || null,
      createItem: async (_u, data) => {
        const s = loadState();
        const it: MenuItemInfo = {
          id: uid(),
          category_id: data.category_id,
          name_ar: data.name_ar,
          name_en: data.name_en || null,
          description: data.description || null,
          base_price: data.base_price || 0,
          image_path: null,
          active: 1,
          available: 1,
          available_online: 1,
          is_favorite: data.is_favorite ? 1 : 0,
          sort_order: s.items.length + 1,
          variants: data.variants || [],
          modifier_group_ids: data.modifier_group_ids || [],
        };
        s.items.push(it);
        saveState(s);
        return it;
      },
      updateItem: async (_u, id, data) => {
        const s = loadState();
        const it = s.items.find((x) => x.id === id);
        if (it) Object.assign(it, data);
        saveState(s);
        return it!;
      },
      deleteItem: async (_u, id) => {
        const s = loadState();
        s.items = s.items.filter((x) => x.id !== id);
        saveState(s);
        return { success: true };
      },
      duplicateItem: async (_u, id) => {
        const s = loadState();
        const it = s.items.find((x) => x.id === id)!;
        const copy = { ...it, id: uid(), name_ar: `${it.name_ar} (نسخة)` };
        s.items.push(copy);
        saveState(s);
        return copy;
      },
      toggleAvailability: async (_u, id) => {
        const s = loadState();
        const it = s.items.find((x) => x.id === id)!;
        it.available = it.available === 1 ? 0 : 1;
        saveState(s);
        return it;
      },
      toggleFavorite: async (_u, id) => {
        const s = loadState();
        const it = s.items.find((x) => x.id === id)!;
        it.is_favorite = it.is_favorite === 1 ? 0 : 1;
        saveState(s);
        return it;
      },
      getModifierGroups: async () => [],
      createModifierGroup: async (_u, data) => ({ id: uid(), ...data }),
      deleteModifierGroup: async () => ({ success: true }),
      getCombos: async () => [],
      createCombo: async (_u, data) => ({ id: uid(), ...data }),
      deleteCombo: async () => ({ success: true }),
      export: async () => {
        const s = loadState();
        return { categories: s.categories, items: s.items, modifier_groups: [], combos: [] };
      },
      import: async () => ({ success: true }),
      runSeed: async () => ({ success: true }),
    },
    orders: {
      calculateTotals: async (input) => calcTotals(input),
      getPricingDefaults: async () => ({
        tax_enabled: false,
        tax_percent: 14,
        tax_inclusive: false,
        service_charge_enabled: false,
        service_charge_percent: 12,
        service_charge_dine_in_only: true,
        rounding_rule: 'none',
        default_delivery_fee: 0,
      }),
      create: async (input: CreateOrderPayload) => {
        const s = loadState();
        if (input.idempotency_key) {
          const dup = s.orders.find((o) => o.idempotency_key === input.idempotency_key);
          if (dup) return { orderId: dup.id, dailyNumber: dup.daily_number, total: dup.total };
        }
        if (input.type === 'delivery') {
          if (!input.customer_name?.trim()) throw new Error('اسم العميل إجباري لطلبات الدليفري');
          if (normalizePhone(input.customer_phone).length < 7) throw new Error('رقم هاتف العميل إجباري لطلبات الدليفري');
          if (!input.delivery_address?.trim()) throw new Error('عنوان التوصيل إجباري لطلبات الدليفري');
        }
        const totals = calcTotals(input);
        const date = todayIso();
        const dailyNumber = s.orders.filter((o) => o.order_date === date).length + 1;
        const user = s.users.find((u) => u.id === input.user_id);
        const table = s.tables.find((t) => t.id === input.table_id);
        const status = input.status || (input.payments?.length ? 'paid' : 'open');
        const now = new Date().toISOString();
        const ord: StoredOrder = {
          id: uid(),
          daily_number: dailyNumber,
          order_date: date,
          type: input.type,
          status,
          kitchen_status: 'new',
          table_id: input.table_id || null,
          table_name: table?.name || null,
          customer_id: input.customer_id || null,
          customer_name: input.customer_name || null,
          customer_phone: input.customer_phone || null,
          delivery_address: input.delivery_address || null,
          delivery_area: input.delivery_area || null,
          delivery_fee: totals.delivery_fee,
          subtotal: totals.subtotal,
          discount_type: input.discount_type || null,
          discount_value: input.discount_value || null,
          discount_amount: totals.discount_amount,
          discount_reason: input.discount_reason || null,
          service_charge: 0,
          tax: 0,
          total: totals.total,
          refunded_amount: 0,
          collected_amount: status === 'paid' ? totals.total : null,
          payment_difference: 0,
          note: input.note || null,
          shift_id: input.shift_id,
          created_shift_id: input.shift_id,
          user_id: input.user_id,
          cashier_name: user?.name || 'مستخدم',
          idempotency_key: input.idempotency_key,
          held_at: status === 'held' ? now : null,
          paid_at: status === 'paid' ? now : null,
          created_at: now,
          lines: totals.lines,
          payments: (input.payments || []).map((p) => ({
            id: uid(),
            method: p.method,
            amount: p.amount || totals.total,
            received: p.received,
            change_amount: p.change || 0,
            shift_id: input.shift_id,
          })),
          refunds: [],
        };
        s.orders.unshift(ord);
        s.audit.unshift({ id: uid(), action: status === 'held' ? 'order_held' : 'order_created', entity: 'orders', entity_id: ord.id, user_name: ord.cashier_name, created_at: now });
        saveState(s);
        return { orderId: ord.id, dailyNumber: ord.daily_number, total: ord.total };
      },
      update: async (orderId, input) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        if (!o) throw new Error('الطلب غير موجود');
        const totals = calcTotals(input);
        Object.assign(o, {
          type: input.type,
          lines: totals.lines,
          subtotal: totals.subtotal,
          discount_amount: totals.discount_amount,
          delivery_fee: totals.delivery_fee,
          total: totals.total,
          customer_name: input.customer_name || null,
          customer_phone: input.customer_phone || null,
          delivery_address: input.delivery_address || null,
          delivery_area: input.delivery_area || null,
        });
        saveState(s);
        return { orderId: o.id, dailyNumber: o.daily_number, total: o.total };
      },
      pay: async (orderId, shiftId, _u, payments: PaymentItem[], options) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        if (!o) throw new Error('الطلب غير موجود');
        if (options?.idempotencyKey && o.payments.some((p) => p.idempotency_key === options.idempotencyKey)) {
          return { success: true, duplicate: true, paymentDifference: o.payment_difference || 0 };
        }
        if (o.status === 'paid') return { success: true, duplicate: true, paymentDifference: o.payment_difference || 0 };
        const collected = options?.collectedAmount ?? payments.reduce((sum, p) => sum + (p.received ?? p.amount), 0);
        const diff = collected - o.total;
        o.status = 'paid';
        o.shift_id = shiftId;
        o.paid_at = new Date().toISOString();
        o.collected_amount = collected;
        o.payment_difference = diff;
        o.payments = payments.map((p) => ({
          id: uid(),
          method: p.method,
          amount: p.amount,
          received: p.received,
          change_amount: p.change || 0,
          shift_id: shiftId,
          idempotency_key: options?.idempotencyKey,
        }));
        saveState(s);
        return { success: true, duplicate: false, paymentDifference: diff };
      },
      getHeld: async () => loadState().orders.filter((o) => o.status === 'held'),
      resumeHeld: async (orderId) => {
        const o = loadState().orders.find((x) => x.id === orderId);
        return o ? { order: o, lines: o.lines } : null;
      },
      discardHeld: async (_u, orderId) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        if (o) o.status = 'voided';
        saveState(s);
        return { success: true };
      },
      saveDraft: async (draftJson) => {
        const s = loadState();
        s.draft = draftJson;
        saveState(s);
        return { success: true };
      },
      getDraft: async () => loadState().draft,
      clearDraft: async () => {
        const s = loadState();
        s.draft = null;
        saveState(s);
        return { success: true };
      },
      listActive: async () => loadState().orders.filter((o) => o.status === 'open' || o.status === 'held'),
      listHistory: async (filter) => {
        const s = loadState();
        const current = s.shifts.find((sh) => sh.status === 'open');
        const user = s.users.find((u) => u.id === s.sessionUserId);
        const isMgr = user?.role === 'owner' || user?.role === 'manager';
        let list = s.orders.filter((o) => o.status !== 'open' && o.status !== 'held');
        if (!isMgr || !filter?.allShifts) {
          const targetShift = filter?.shiftId && isMgr ? filter.shiftId : current?.id;
          if (targetShift) list = list.filter((o) => o.shift_id === targetShift);
        }
        if (filter?.date && isMgr) list = list.filter((o) => o.order_date === filter.date);
        if (filter?.orderNumber && isMgr) list = list.filter((o) => String(o.daily_number) === String(filter.orderNumber));
        return list.map((o) => ({
          ...o,
          shift_status: s.shifts.find((sh) => sh.id === o.shift_id)?.status || 'closed',
        }));
      },
      getDetails: async (orderId) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        if (!o) return null;
        return { order: o, lines: o.lines, payments: o.payments, refunds: o.refunds };
      },
      voidOrder: async (_u, orderId) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        if (!o) throw new Error('الطلب غير موجود');
        if (o.kitchen_status !== 'new') throw new Error('لا يمكن إلغاء الطلب بعد بدء تحضيره في المطبخ');
        o.status = 'voided';
        saveState(s);
        return { success: true };
      },
      refundOrder: async (_u, orderId, amount, reason) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        const cur = s.shifts.find((sh) => sh.status === 'open');
        if (!o || !cur) throw new Error('تأكد من فتح وردية حالية');
        o.refunds.push({ id: uid(), amount, reason, shift_id: cur.id, created_at: new Date().toISOString() });
        o.refunded_amount = (o.refunded_amount || 0) + amount;
        o.status = 'refunded';
        saveState(s);
        return { refunded_amount: o.refunded_amount, status: o.status };
      },
      collectDifference: async (orderId, amount, method) => {
        const s = loadState();
        const o = s.orders.find((x) => x.id === orderId);
        const cur = s.shifts.find((sh) => sh.status === 'open');
        if (!o || !cur) throw new Error('تأكد من فتح وردية حالية');
        const pid = uid();
        o.payments.push({ id: pid, method, amount, change_amount: 0, shift_id: cur.id, payment_type: 'difference' });
        saveState(s);
        return { success: true, paymentId: pid, shiftId: cur.id };
      },
    },
    audit: {
      list: async () => loadState().audit,
    },
    print: {
      getConfig: async () => ({
        receipt_printer: 'XP-80 (معاينة)',
        kitchen_printer: 'XP-80 (معاينة)',
        paper_width: '80mm',
        print_method: 'thermal_raster',
        auto_print_receipt: true,
        auto_print_kitchen: true,
        cash_drawer_on_cash: false,
        receipt_digits: 'western',
      }),
      setConfig: async (updates) => {
        const s = loadState();
        Object.assign(s.settings, updates);
        saveState(s);
        return { success: true };
      },
      listPrinters: async () => ['XP-80 (معاينة)'],
      test: async () => ({
        success: true,
        status: 'done',
        error: null,
        errorAr: null,
        deviceName: 'XP-80 (معاينة)',
        method: 'thermal_raster',
        durationMs: 12,
      }),
      getDiagnostics: async () => ({
        config: {
          receipt_printer: 'XP-80 (معاينة)',
          kitchen_printer: 'XP-80 (معاينة)',
          paper_width: '80mm',
          print_method: 'thermal_raster',
          auto_print_receipt: true,
          auto_print_kitchen: true,
          cash_drawer_on_cash: false,
          receipt_digits: 'western',
        },
        availablePrinters: [{ name: 'XP-80 (معاينة)', displayName: 'XP-80 (معاينة)', isDefault: true, status: 0 }],
        savedReceiptPrinterFound: true,
        savedKitchenPrinterFound: true,
        failedCount: 0,
        totalFailedAllTime: 0,
        pendingCount: 0,
        ignoredBefore: null,
        lastError: null,
        lastErrorAr: null,
        recentJobs: [],
      }),
      clearFailed: async () => ({ ignoredBefore: new Date().toISOString(), clearedCount: 0 }),
      listJobs: async () => [],
      failedCount: async () => 0,
      retryJob: async () => ({ success: true, error: null, errorAr: null }),
      openCashDrawer: async () => undefined,
      reprintReceipt: async () => ({ success: true }),
      reprintLastReceipt: async () => ({ success: true }),
      enqueueShiftReport: async () => ({ success: true }),
    },
    dining: {
      tables: {
        list: async () => loadState().tables,
        create: async (name, zone) => {
          const s = loadState();
          const t: TableRowInfo = { id: uid(), name, zone: zone || null, sort_order: s.tables.length + 1, status: 'free' };
          s.tables.push(t);
          saveState(s);
          return t;
        },
        update: async (id, updates) => {
          const s = loadState();
          const t = s.tables.find((x) => x.id === id);
          if (t) Object.assign(t, updates);
          saveState(s);
          return { success: true };
        },
        delete: async (id) => {
          const s = loadState();
          s.tables = s.tables.filter((x) => x.id !== id);
          saveState(s);
          return { success: true };
        },
      },
      zones: {
        list: async (activeOnly = true) => loadState().zones.filter((z) => !activeOnly || z.active === 1),
        create: async (name, fee) => {
          const s = loadState();
          const z = { id: uid(), name, fee, active: 1 };
          s.zones.push(z);
          saveState(s);
          return z;
        },
        update: async (id, updates) => {
          const s = loadState();
          const z = s.zones.find((x) => x.id === id);
          if (z) Object.assign(z, updates);
          saveState(s);
          return { success: true };
        },
      },
      drivers: {
        list: async (activeOnly = true) => loadState().drivers.filter((d) => !activeOnly || d.active === 1),
        create: async (name, phone) => {
          const s = loadState();
          const d = { id: uid(), name, phone: phone || null, active: 1 };
          s.drivers.push(d);
          saveState(s);
          return d;
        },
        update: async (id, updates) => {
          const s = loadState();
          const d = s.drivers.find((x) => x.id === id);
          if (d) Object.assign(d, updates);
          saveState(s);
          return { success: true };
        },
      },
      customers: {
        findByPhone: async (phone) => {
          const n = normalizePhone(phone);
          return loadState().customers.find((c) => normalizePhone(c.phone) === n || (c.extra_phones || []).includes(n)) || null;
        },
        search: async (query) => {
          const q = query.trim().toLowerCase();
          const n = normalizePhone(query);
          return loadState().customers.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              (n && (normalizePhone(c.phone).includes(n) || (c.extra_phones || []).some((e) => e.includes(n))))
          );
        },
        list: async () => loadState().customers,
        getAddresses: async (customerId) => loadState().customers.find((c) => c.id === customerId)?.addresses || [],
        create: async (data) => {
          const s = loadState();
          const phone = normalizePhone(data.phone) || null;
          const extras = (Array.isArray(data.extra_phones) ? data.extra_phones : (data.extra_phones || '').split(/[,،;\n]+/))
            .map((p) => normalizePhone(p))
            .filter((p) => p && p !== phone);
          const targets = [phone, ...extras].filter(Boolean) as string[];
          const dup = s.customers.find(
            (c) => targets.includes(normalizePhone(c.phone)) || (c.extra_phones || []).some((e) => targets.includes(e))
          );
          if (dup) throw new Error(`رقم الهاتف مسجل بالفعل للعميل: ${dup.name}`);
          const id = uid();
          const c: StoredCustomer = {
            id,
            name: data.name,
            phone,
            extra_phones: extras,
            notes: data.notes || null,
            order_count: 0,
            last_order_at: null,
            default_address: data.address || null,
            default_area: data.area || null,
            addresses: data.address ? [{ id: uid(), customer_id: id, address: data.address, area: data.area || null, is_default: 1 }] : [],
          };
          s.customers.unshift(c);
          saveState(s);
          return c;
        },
        update: async (_u, id, updates) => {
          const s = loadState();
          const c = s.customers.find((x) => x.id === id);
          if (!c) throw new Error('العميل غير موجود');
          if (updates.name !== undefined) c.name = updates.name;
          if (updates.phone !== undefined) c.phone = normalizePhone(updates.phone) || null;
          if (updates.extra_phones !== undefined) {
            c.extra_phones = (Array.isArray(updates.extra_phones) ? updates.extra_phones : (updates.extra_phones || '').split(/[,،;\n]+/))
              .map((p) => normalizePhone(p))
              .filter((p) => p && p !== c.phone);
          }
          if (updates.notes !== undefined) c.notes = updates.notes;
          if (updates.address !== undefined) c.default_address = updates.address;
          if (updates.area !== undefined) c.default_area = updates.area;
          saveState(s);
          return c;
        },
        getOrderHistory: async (customerId) =>
          loadState()
            .orders.filter((o) => o.customer_id === customerId)
            .map((o) => ({
              id: o.id,
              daily_number: o.daily_number,
              order_date: o.order_date,
              type: o.type,
              status: o.status,
              total: o.total,
              delivery_area: o.delivery_area,
              delivery_address: o.delivery_address,
              created_at: o.created_at,
              paid_at: o.paid_at,
            })),
      },
    },
    reports: {
      getSalesSummary: async () => ({
        totalOrders: 0, grossSales: 0, netSales: 0, subtotal: 0, discountTotal: 0, taxTotal: 0, serviceChargeTotal: 0, deliveryFeeTotal: 0,
        orderTypeBreakdown: { dineIn: { count: 0, total: 0 }, takeaway: { count: 0, total: 0 }, delivery: { count: 0, total: 0 } },
        paymentMethodBreakdown: { cash: 0, card: 0, wallet: 0 },
        refundsSummary: { count: 0, totalAmount: 0 },
      }),
      getHourlySales: async () => [],
      getTopSellingItems: async () => [],
      getSalesByCategory: async () => [],
      getCashierPerformance: async () => [],
      getShiftHistory: async () => [],
      exportCsv: async () => ({ success: false, canceled: true }),
    },
    backup: {
      create: async () => ({ success: true, filePath: 'browser-preview' }),
      list: async () => [],
      verify: async () => ({ valid: true, tablesCount: 12, version: 5 }),
      restore: async () => ({ success: false, error: 'النسخ الاحتياطي يعمل في نسخة سطح المكتب فقط' }),
      selectDirectory: async () => null,
      selectFile: async () => null,
    },
    inventory: {
      listMaterials: async () => [],
      createMaterial: async (_u, data) => ({ id: uid(), ...data }),
      updateMaterial: async () => ({ success: true }),
      deleteMaterial: async () => ({ success: true }),
      recordPurchase: async () => ({ id: uid(), total: 0, success: true }),
      listPurchases: async () => [],
      listStockMovements: async () => [],
      seedDefaultMaterials: async () => ({ seeded: false, count: 0, message: 'متاح في نسخة سطح المكتب' }),
      recordWaste: async () => ({ success: true }),
      recordAdjustment: async () => ({ success: true }),
      saveRecipe: async () => ({ success: true }),
      listSuppliers: async () => [],
      createSupplier: async (_d) => ({ id: uid() }),
      listMaterialCategories: async () => [],
    },
    finance: {
      listAccounts: async () => [],
      listExpenseCategories: async () => [],
      recordExpense: async () => ({ success: true }),
      recordIncome: async () => ({ success: true }),
      recordTransfer: async () => ({ success: true }),
      listExpenses: async () => [],
    },
    on: () => () => undefined,
  };

  window.api = api;
  return true;
}
