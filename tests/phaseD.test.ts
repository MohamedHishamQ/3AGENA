import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { MenuService } from '../electron/services/menu.service';
import { OrderService } from '../electron/services/order.service';
import { CustomersService } from '../electron/services/customers.service';
import { TablesService } from '../electron/services/tables.service';
import { DeliveryService } from '../electron/services/delivery.service';
import { SettingsService } from '../electron/services/settings.service';
import { normalizeArabic, arabicIncludes } from '../src/utils/arabic';

describe('Phase D: POS & Orders Core', () => {
  let testDbPath: string;
  let ownerId: string;
  let shiftId: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-d-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();
    const userService = new UserService();
    const owner = userService.setupOwner('المالك', '1234');
    ownerId = owner.id;
    const db = getDb();
    shiftId = 'shift_test_1';
    db.prepare(
      "INSERT INTO shifts (id, user_id, opening_cash, status, created_at, updated_at) VALUES (?, ?, 0, 'open', datetime('now'), datetime('now'))"
    ).run(shiftId, ownerId);
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      const wal = `${testDbPath}-wal`;
      const shm = `${testDbPath}-shm`;
      if (fs.existsSync(wal)) fs.unlinkSync(wal);
      if (fs.existsSync(shm)) fs.unlinkSync(shm);
    } catch {
      // Ignore cleanup error on windows
    }
  });

  // ---------- A) Totals engine (single source of truth) ----------
  describe('Totals Engine', () => {
    const order = new OrderService();

    const line = (price: number, qty = 1, mods: number[] = []) => ({
      item_id: 'x',
      name_snapshot: 'صنف',
      unit_price_snapshot: price,
      qty,
      modifiers: mods.map((m) => ({ name_snapshot: 'إضافة', price_delta_snapshot: m })),
    });

    it('computes line totals as (unit + modifiers) * qty', () => {
      const t = order.calculateTotals({ lines: [line(1000, 2, [500])], type: 'takeaway' });
      expect(t.subtotal).toBe(3000);
      expect(t.lines[0].line_total).toBe(3000);
      expect(t.total).toBe(3000);
    });

    it('applies percent discount and caps it at the subtotal', () => {
      const t = order.calculateTotals({
        lines: [line(2000)],
        type: 'takeaway',
        discount_type: 'percent',
        discount_value: 10,
      });
      expect(t.discount_amount).toBe(200);
      expect(t.total).toBe(1800);

      const t2 = order.calculateTotals({
        lines: [line(2000)],
        type: 'takeaway',
        discount_type: 'percent',
        discount_value: 300,
      });
      expect(t2.total).toBe(0);
    });

    it('applies fixed discount (piasters)', () => {
      const t = order.calculateTotals({
        lines: [line(2000)],
        type: 'takeaway',
        discount_type: 'fixed',
        discount_value: 150,
      });
      expect(t.discount_amount).toBe(150);
      expect(t.total).toBe(1850);
    });

    it('computes exclusive tax on (subtotal - discount + service)', () => {
      const t = order.calculateTotals({
        lines: [line(2000)],
        type: 'takeaway',
        discount_type: 'percent',
        discount_value: 10,
        tax_enabled: true,
        tax_percent: 14,
        tax_inclusive: false,
      });
      // base 1800 * 0.14 = 252
      expect(t.tax).toBe(252);
      expect(t.total).toBe(2052);
    });

    it('computes inclusive tax correctly (net stays the same)', () => {
      const t = order.calculateTotals({
        lines: [line(2000)],
        type: 'takeaway',
        tax_enabled: true,
        tax_percent: 14,
        tax_inclusive: true,
      });
      // base 2000, net = 2000, tax = 2000 - 2000/1.14 = 246.15 -> 246 (rounded)
      expect(t.total).toBe(2000);
      expect(t.tax).toBe(246);
    });

    it('service charge applies to dine-in only when configured', () => {
      const base = { lines: [line(2000)], service_charge_enabled: true, service_charge_percent: 12, service_charge_dine_in_only: true };
      const dineIn = order.calculateTotals({ ...base, type: 'dine_in' });
      const takeaway = order.calculateTotals({ ...base, type: 'takeaway' });
      expect(dineIn.service_charge).toBe(240);
      expect(takeaway.service_charge).toBe(0);
    });

    it('adds delivery fee only for delivery orders', () => {
      const t = order.calculateTotals({ lines: [line(2000)], type: 'delivery', delivery_fee: 2000 });
      const t2 = order.calculateTotals({ lines: [line(2000)], type: 'takeaway', delivery_fee: 2000 });
      expect(t.delivery_fee).toBe(2000);
      expect(t.total).toBe(4000);
      expect(t2.delivery_fee).toBe(0);
      expect(t2.total).toBe(2000);
    });

    it('rounds to the nearest 50 or 100 piasters', () => {
      const t = order.calculateTotals({ lines: [line(2017)], type: 'takeaway', rounding_rule: 'nearest_50' });
      const t2 = order.calculateTotals({ lines: [line(2017)], type: 'takeaway', rounding_rule: 'nearest_100' });
      expect(t.total).toBe(2000);
      expect(t2.total).toBe(2000);
    });

    it('respects pricing defaults loaded from settings', () => {
      const settings = new SettingsService();
      settings.set('tax_enabled', true);
      settings.set('tax_percent', 14);
      settings.set('service_charge_enabled', false);
      const defaults = order.getPricingDefaults();
      expect(defaults.tax_enabled).toBe(true);
      expect(defaults.tax_percent).toBe(14);
      const t = order.calculateTotalsWithSettings({ lines: [line(1000)], type: 'delivery', delivery_fee: 0 });
      expect(t.tax).toBe(140);
      expect(t.total).toBe(1140);
    });
  });

  // ---------- B) Order persistence with snapshots ----------
  describe('Order Persistence', () => {
    const svc = new OrderService();
    const menu = new MenuService();

    const createMenuItem = () => {
      const cat = menu.createCategory(ownerId, { name_ar: 'بيتزا' });
      return menu.createItem(ownerId, { category_id: cat.id, name_ar: 'بيتزا مارجريتا', base_price: 12000 });
    };

    it('creates a paid order with line snapshots and increments daily numbers', () => {
      const item = createMenuItem();
      const res1 = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [
          {
            item_id: item.id,
            variant_id: null,
            name_snapshot: 'بيتزا مارجريتا',
            unit_price_snapshot: 12000,
            qty: 2,
            modifiers: [{ option_id: null, name_snapshot: 'إضافة جبنة', price_delta_snapshot: 1500 }],
          },
        ],
        payments: [{ method: 'cash', amount: 27000, received: 30000, change: 3000 }],
      });

      expect(res1.dailyNumber).toBe(1);
      expect(res1.totals.total).toBe(27000);

      const res2 = svc.createOrder({
        type: 'takeaway',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: item.id, name_snapshot: 'صنف 2', unit_price_snapshot: 500, qty: 1 }],
        payments: [{ method: 'card', amount: 500, received: 500, change: 0 }],
      });
      expect(res2.dailyNumber).toBe(2);

      const db = getDb();
      const lineRow = db.prepare('SELECT * FROM order_lines WHERE order_id = ?').get(res1.orderId) as Record<string, unknown>;
      expect(lineRow.name_snapshot).toBe('بيتزا مارجريتا');
      expect(lineRow.unit_price_snapshot).toBe(12000);
      const payRow = db.prepare('SELECT * FROM payments WHERE order_id = ?').get(res1.orderId) as Record<string, unknown>;
      expect(payRow.change_amount).toBe(3000);
    });

    it('occupies a table on dine-in create and frees it on payment', () => {
      const tables = new TablesService();
      const t = tables.create('طاولة 1');
      const svc2 = new OrderService();
      const o = svc2.createOrder({
        type: 'dine_in',
        table_id: t.id,
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      });

      let table = tables.list().find((x) => x.id === t.id)!;
      expect(table.status).toBe('occupied');

      svc2.payOrder(o.orderId, shiftId, ownerId, [{ method: 'cash', amount: o.total, received: o.total, change: 0 }]);
      table = tables.list().find((x) => x.id === t.id)!;
      expect(table.status).toBe('free');
    });

    it('rejects paying an already-paid order', () => {
      const svc3 = new OrderService();
      const o = svc3.createOrder({
        type: 'takeaway',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 1000, qty: 1 }],
        payments: [{ method: 'cash', amount: 1000, received: 1000, change: 0 }],
      });
      expect(() => svc3.payOrder(o.orderId, shiftId, ownerId, [{ method: 'cash', amount: 1000 }])).toThrow();
    });

    it('full held-order lifecycle: hold → list → resume → update → pay', () => {
      const tables = new TablesService();
      const t = tables.create('طاولة 5');
      const svc4 = new OrderService();

      // 1. Hold
      const held = svc4.createOrder({
        type: 'dine_in',
        table_id: t.id,
        status: 'held',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'فطير سادة', unit_price_snapshot: 3000, qty: 1 }],
      });

      const heldList = svc4.getHeldOrders();
      expect(heldList.length).toBe(1);
      expect((heldList[0] as Record<string, unknown>).status).toBe('held');

      // 2. Resume
      const resumed = svc4.resumeHeldOrder(held.orderId) as { order: Record<string, unknown>; lines: Record<string, unknown>[] };
      expect(resumed.order.id).toBe(held.orderId);
      expect(resumed.lines[0].name_snapshot).toBe('فطير سادة');

      // 3. Update: add a line and change the table
      const t2 = tables.create('طاولة 6');
      svc4.updateOrder(held.orderId, {
        type: 'dine_in',
        table_id: t2.id,
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'فطير سادة', unit_price_snapshot: 3000, qty: 2 }],
      });

      const afterUpdate = tables.list().find((x) => x.id === t.id)!;
      const afterUpdate2 = tables.list().find((x) => x.id === t2.id)!;
      expect(afterUpdate.status).toBe('free');
      expect(afterUpdate2.status).toBe('occupied');

      // 4. Pay the resumed order
      svc4.payOrder(held.orderId, shiftId, ownerId, [{ method: 'cash', amount: 6000, received: 6000, change: 0 }]);
      const db = getDb();
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(held.orderId) as Record<string, unknown>;
      expect(row.status).toBe('paid');
      expect(row.total).toBe(6000);
    });

    it('updates totals from settings in updateOrder (tax applied on refresh)', () => {
      const settings = new SettingsService();
      settings.set('tax_enabled', true);
      settings.set('tax_percent', 14);
      const svc5 = new OrderService();

      const held = svc5.createOrder({
        type: 'takeaway',
        status: 'held',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 10000, qty: 1 }],
      });

      const updated = svc5.updateOrder(held.orderId, {
        type: 'takeaway',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'صنف', unit_price_snapshot: 10000, qty: 1 }],
      });

      expect(updated.totals.tax).toBe(1400);
      expect(updated.totals.total).toBe(11400);
    });
  });

  // ---------- C) Delivery & Customers ----------
  describe('Delivery & Customers', () => {
    it('upserts a customer from a paid delivery order and counts the order', () => {
      const svc = new OrderService();
      const zones = new DeliveryService();
      const zone = zones.createZone('المعادي', 2000);

      const o = svc.createOrder({
        type: 'delivery',
        customer_name: 'أحمد السيد',
        customer_phone: '01011112222',
        delivery_address: '5 شارع 9 المعادي',
        delivery_area: zone.name,
        delivery_fee: zone.fee,
        shift_id: shiftId,
        user_id: ownerId,
        lines: [{ item_id: null, name_snapshot: 'بيتزا', unit_price_snapshot: 12000, qty: 1 }],
        payments: [{ method: 'cash', amount: 0, received: 0, change: 0 }],
      });

      // Delivery fee applied from zone + item
      expect(o.totals.delivery_fee).toBe(2000);
      expect(o.totals.total).toBe(14000);

      const customers = new CustomersService();
      const found = customers.findByPhone('01011112222');
      expect(found).not.toBeNull();
      expect(found!.name).toBe('أحمد السيد');

      const list = getDb().prepare('SELECT * FROM orders WHERE id = ?').get(o.orderId) as Record<string, unknown>;
      expect(list.customer_name).toBe('أحمد السيد');

      // Stats recorded exactly once at creation (order was paid)
      const after1 = customers.findByPhone('01011112222')!;
      expect(after1.order_count).toBe(1);
    });

    it('matches phone and autofills (search + default address)', () => {
      const customers = new CustomersService();
      const userId = ownerId;
      const c = customers.upsertFromDelivery(
        { name: 'منى علي', phone: '01055556666', address: '٧ ميدان المحطة', area: 'المعادي' },
        userId
      );
      // Second order from the same phone
      const c2 = customers.upsertFromDelivery(
        { name: 'منى علي مرتباً', phone: '01055556666', address: '٧ ميدان المحطة', area: 'المعادي' },
        userId
      );
      expect(c2.id).toBe(c.id);
      const addrs = customers.getAddresses(c.id);
      expect(addrs.length).toBe(1); // same address not duplicated
      expect(addrs[0].is_default).toBe(1);

      // Address changed -> new address saved
      customers.upsertFromDelivery({ name: 'منى', phone: '01055556666', address: 'شارع جديد', area: 'التجمع' }, userId);
      expect(customers.getAddresses(c.id).length).toBe(2);
    });
  });

  // ---------- D) Arabic search normalization ----------
  describe('Arabic Search Normalization', () => {
    it('normalizes hamza, tashkeel, ta marbuta and alef maqsura', () => {
      expect(normalizeArabic('فَطِير حَادِّق')).toBe('فطير حادق');
      expect(normalizeArabic('أحمد إبراهيم')).toBe('احمد ابراهيم');
      expect(normalizeArabic('شِيبسَة')).toBe('شيبسه');
      expect(normalizeArabic('عصاير')).toBe('عصاير');
    });

    it('search matches across variations', () => {
      expect(arabicIncludes('فطير جبنة', 'جبنه')).toBe(true);
      expect(arabicIncludes('بيتزا بيبرونى', 'بيبروني')).toBe(true); // ى→ي
      expect(arabicIncludes('عصير برتقال', 'عصير')).toBe(true);
      expect(arabicIncludes('فطير سادة', 'sugar')).toBe(false);
    });
  });
});
