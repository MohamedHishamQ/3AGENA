/**
 * Agina POS - Phase 2 Deferred / Held Delivery Orders Tests
 *
 * Verifies:
 * 1. Held delivery order sets held_at & created_shift_id, deducts stock ONCE,
 *    and is excluded from paid sales until collected.
 * 2. ShiftService.getShiftSummary() reports unpaid_held_count & unpaid_held_total.
 * 3. Paying a held order on return (in a different shift) attributes revenue to
 *    the PAYMENT shift, preserves created_shift_id, tracks payment_difference,
 *    never double-deducts stock, and prevents duplicate payment via idempotencyKey.
 * 4. voidOrder() blocks voiding once kitchen_status !== 'new'.
 * 5. createOrder() with duplicate idempotency_key returns existing order without
 *    duplicating the order or stock deduction.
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
import { InventoryService } from '../electron/services/inventory.service';
import { MenuService } from '../electron/services/menu.service';

describe('Phase 2: Held / Deferred Delivery Orders', () => {
  let tmpDir: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let orderService: OrderService;
  let inventoryService: InventoryService;
  let menuService: MenuService;
  let ownerId: string;
  let cashierId: string;
  let itemId: string;
  let flourId: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-p2-'));
    initDatabase(path.join(tmpDir, 'test.db'));
    runMigrations();
    userService = new UserService();
    shiftService = new ShiftService();
    orderService = new OrderService();
    inventoryService = new InventoryService();
    menuService = new MenuService();

    ownerId = userService.setupOwner('المالك', '1234').id;
    cashierId = userService.createUser(ownerId, {
      name: 'كاشير 1',
      role: 'cashier',
      pin: '5678',
    }).id;

    // Seed category, menu item, raw material & recipe via services
    const cat = menuService.createCategory(ownerId, { name_ar: 'فطير' });
    const item = menuService.createItem(ownerId, {
      category_id: cat.id,
      name_ar: 'فطير مشلتت',
      base_price: 10000,
    });
    itemId = item.id;

    const flour = inventoryService.createMaterial(ownerId, {
      name_ar: 'دقيق',
      stock_unit: 'g',
      current_qty: 1000,
    });
    flourId = flour.id;

    inventoryService.saveRecipe({
      item_id: itemId,
      lines: [{ material_id: flourId, qty: 250 }],
    });
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates a held delivery order, deducts stock once, excludes it from paid sales, and warns on shift summary', () => {
    const shift = shiftService.openShift(ownerId, 10000);

    const created = orderService.createOrder({
      type: 'delivery',
      status: 'held',
      shift_id: shift.id,
      user_id: ownerId,
      customer_name: 'أحمد علي',
      customer_phone: '01011112222',
      delivery_address: 'شارع النصر 10',
      delivery_area: 'المعادي',
      delivery_fee: 1500,
      idempotency_key: 'held-ord-1',
      lines: [{ item_id: itemId, name_snapshot: 'فطير مشلتت', unit_price_snapshot: 10000, qty: 2 }],
    });

    const row = getDb().prepare(`SELECT * FROM orders WHERE id = ?`).get(created.orderId) as any;
    expect(row.status).toBe('held');
    expect(row.held_at).toBeTruthy();
    expect(row.created_shift_id).toBe(shift.id);
    expect(row.stock_deducted).toBe(1);

    // Stock deducted once: 1000 - (2 * 250) = 500
    expect(inventoryService.getMaterial(flourId).current_qty).toBe(500);

    // Duplicate create with same idempotency_key returns existing order & does NOT deduct again
    const dup = orderService.createOrder({
      type: 'delivery',
      status: 'held',
      shift_id: shift.id,
      user_id: ownerId,
      customer_name: 'أحمد علي',
      customer_phone: '01011112222',
      delivery_address: 'شارع النصر 10',
      delivery_area: 'المعادي',
      delivery_fee: 1500,
      idempotency_key: 'held-ord-1',
      lines: [{ item_id: itemId, name_snapshot: 'فطير مشلتت', unit_price_snapshot: 10000, qty: 2 }],
    });
    expect(dup.orderId).toBe(created.orderId);
    expect(inventoryService.getMaterial(flourId).current_qty).toBe(500);

    // Excluded from paid sales and history
    const summary = shiftService.getShiftSummary(shift.id);
    expect(summary.total_sales).toBe(0);
    expect(summary.orders_count).toBe(0);
    expect(summary.unpaid_held_count).toBe(1);
    expect(summary.unpaid_held_total).toBe(row.total);

    const history = orderService.listOrderHistory({ actorRole: 'owner' }) as any[];
    expect(history).toHaveLength(0);

    // Appears in active orders with delivery info
    const active = orderService.getActiveOrders() as any[];
    expect(active).toHaveLength(1);
    expect(active[0].delivery_area).toBe('المعادي');
    expect(active[0].order_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('pays held order in a later shift, attributes revenue to payment shift, records difference, and blocks duplicate payment', () => {
    const s1 = shiftService.openShift(ownerId, 10000);
    const created = orderService.createOrder({
      type: 'delivery',
      status: 'held',
      shift_id: s1.id,
      user_id: ownerId,
      customer_name: 'محمود حسن',
      customer_phone: '01099998888',
      delivery_address: 'مدينة نصر',
      delivery_fee: 2000,
      lines: [{ item_id: itemId, name_snapshot: 'فطير مشلتت', unit_price_snapshot: 10000, qty: 1 }],
    });
    const orderTotal = created.total; // 12000
    shiftService.closeShift(s1.id, ownerId, 10000);

    const s2 = shiftService.openShift(cashierId, 5000);

    // Mark kitchen ticket printed before payment
    orderService.markKitchenPrinted(created.orderId);

    // Driver returns with 11500 (500 shortage)
    const pay1 = orderService.payOrder(
      created.orderId,
      s2.id,
      cashierId,
      [{ method: 'cash', amount: orderTotal, received: 11500, change: 0 }],
      { idempotencyKey: 'pay-held-1', collectedAmount: 11500 }
    );
    expect(pay1.success).toBe(true);
    expect(pay1.paymentDifference).toBe(-500);
    expect(pay1.kitchenAlreadyPrinted).toBe(true);

    // Retry with same idempotencyKey -> duplicate: true, no second payment row
    const pay2 = orderService.payOrder(
      created.orderId,
      s2.id,
      cashierId,
      [{ method: 'cash', amount: orderTotal, received: 11500, change: 0 }],
      { idempotencyKey: 'pay-held-1', collectedAmount: 11500 }
    );
    expect(pay2.duplicate).toBe(true);

    const payments = getDb().prepare(`SELECT * FROM payments WHERE order_id = ?`).all(created.orderId) as any[];
    expect(payments).toHaveLength(1);
    expect(payments[0].shift_id).toBe(s2.id);

    // Order shift_id updated to payment shift; created_shift_id preserved for audit
    const updatedOrder = getDb().prepare(`SELECT * FROM orders WHERE id = ?`).get(created.orderId) as any;
    expect(updatedOrder.status).toBe('paid');
    expect(updatedOrder.shift_id).toBe(s2.id);
    expect(updatedOrder.created_shift_id).toBe(s1.id);
    expect(updatedOrder.collected_amount).toBe(11500);
    expect(updatedOrder.payment_difference).toBe(-500);

    // Stock NOT double-deducted (still 1000 - 250 = 750)
    expect(inventoryService.getMaterial(flourId).current_qty).toBe(750);

    // Shift 1 remains zero sales; Shift 2 receives revenue
    expect(shiftService.getShiftSummary(s1.id).total_sales).toBe(0);
    expect(shiftService.getShiftSummary(s2.id).cash_sales).toBe(orderTotal);
    expect(shiftService.getShiftSummary(s2.id).unpaid_held_count).toBe(0);
  });

  it('blocks voiding a held order once kitchen has started preparing it', () => {
    const s1 = shiftService.openShift(ownerId, 10000);
    const created = orderService.createOrder({
      type: 'delivery',
      status: 'held',
      shift_id: s1.id,
      user_id: ownerId,
      customer_name: 'سارة',
      customer_phone: '01233334444',
      delivery_address: 'الدقي',
      lines: [{ item_id: itemId, name_snapshot: 'فطير مشلتت', unit_price_snapshot: 10000, qty: 1 }],
    });

    // While kitchen_status = 'new', void is allowed
    const canVoidOrder = orderService.createOrder({
      type: 'delivery',
      status: 'held',
      shift_id: s1.id,
      user_id: ownerId,
      customer_name: 'خالد',
      customer_phone: '01255556666',
      delivery_address: 'الجيزة',
      lines: [{ item_id: itemId, name_snapshot: 'فطير مشلتت', unit_price_snapshot: 10000, qty: 1 }],
    });
    expect(() => orderService.voidOrder(ownerId, canVoidOrder.orderId, 'تراجع العميل')).not.toThrow();

    // Once kitchen starts preparing, void MUST fail
    orderService.updateKitchenStatus(created.orderId, 'preparing');
    expect(() => orderService.voidOrder(ownerId, created.orderId, 'متأخر')).toThrow();
  });
});
