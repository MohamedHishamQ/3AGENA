import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { InventoryService } from '../electron/services/inventory.service';
import { MenuService } from '../electron/services/menu.service';
import { OrderService } from '../electron/services/order.service';
import { ShiftService } from '../electron/services/shift.service';

describe('Phase F2: Inventory, Recipes & Stock Tracking', () => {
  let testDbPath: string;
  let userService: UserService;
  let inventoryService: InventoryService;
  let menuService: MenuService;
  let orderService: OrderService;
  let shiftService: ShiftService;
  let ownerId: string;
  let shiftId: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-f2-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();

    userService = new UserService();
    inventoryService = new InventoryService();
    menuService = new MenuService();
    orderService = new OrderService();
    shiftService = new ShiftService();

    const owner = userService.setupOwner('المالك', '1234');
    ownerId = owner.id;

    const shift = shiftService.openShift(ownerId, 10000);
    shiftId = shift.id;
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

  describe('Materials Management', () => {
    it('creates a raw material with initial quantity and records movement', () => {
      const flour = inventoryService.createMaterial(ownerId, {
        name_ar: 'دقيق فاخر 72%',
        name_en: 'Flour 72%',
        type: 'raw',
        stock_unit: 'g',
        current_qty: 50000, // 50 kg
        min_level: 10000,   // 10 kg
        avg_cost: 2,        // 2 piasters / gram
      });

      expect(flour.id).toBeDefined();
      expect(flour.name_ar).toBe('دقيق فاخر 72%');
      expect(flour.current_qty).toBe(50000);

      const db = getDb();
      const movements = db.prepare('SELECT * FROM stock_movements WHERE material_id = ?').all(flour.id);
      expect(movements.length).toBe(1);
    });

    it('identifies materials with low stock alert', () => {
      inventoryService.createMaterial(ownerId, {
        name_ar: 'جبن موزاريلا',
        stock_unit: 'g',
        current_qty: 3000,
        min_level: 5000, // current < min
      });

      inventoryService.createMaterial(ownerId, {
        name_ar: 'زيت ذرة',
        stock_unit: 'ml',
        current_qty: 20000,
        min_level: 5000, // current > min
      });

      const lowStock = inventoryService.listMaterials({ lowStockOnly: true });
      expect(lowStock.length).toBe(1);
      expect(lowStock[0].name_ar).toBe('جبن موزاريلا');
    });

    it('records waste and decrements current stock correctly', () => {
      const mat = inventoryService.createMaterial(ownerId, {
        name_ar: 'صلصة طماطم',
        stock_unit: 'g',
        current_qty: 10000,
        min_level: 2000,
      });

      inventoryService.recordWaste(ownerId, mat.id, 1500, 'علبة تالفة عند الفتح');

      const updated = inventoryService.getMaterial(mat.id);
      expect(updated.current_qty).toBe(8500); // 10000 - 1500
    });

    it('records stock adjustment with variance tracking', () => {
      const mat = inventoryService.createMaterial(ownerId, {
        name_ar: 'سمن بلدي',
        stock_unit: 'g',
        current_qty: 5000,
        min_level: 1000,
      });

      // Count showed 4800 (-200 variance)
      const res = inventoryService.recordStockAdjustment(ownerId, mat.id, 4800, 'جرد أسبوعي');
      expect(res.variance).toBe(-200);

      const updated = inventoryService.getMaterial(mat.id);
      expect(updated.current_qty).toBe(4800);
    });
  });

  describe('Recipes & Order Stock Deductions', () => {
    it('deducts recipe materials automatically from stock when order is processed', () => {
      // 1. Create materials
      const flour = inventoryService.createMaterial(ownerId, {
        name_ar: 'دقيق',
        stock_unit: 'g',
        current_qty: 100000, // 100 kg
        min_level: 5000,
      });

      const butter = inventoryService.createMaterial(ownerId, {
        name_ar: 'سمن',
        stock_unit: 'g',
        current_qty: 20000, // 20 kg
        min_level: 2000,
      });

      // 2. Create menu item
      const cat = menuService.createCategory(ownerId, { name_ar: 'فطير' });
      const item = menuService.createItem(ownerId, {
        category_id: cat.id,
        name_ar: 'فطير مشلتت سادة كبير',
        base_price: 12000,
      });

      // 3. Link recipe: 1 feteer = 500g flour + 150g butter
      inventoryService.saveRecipe({
        item_id: item.id,
        lines: [
          { material_id: flour.id, qty: 500 },
          { material_id: butter.id, qty: 150 },
        ],
      });

      // 4. Create order with 2 feteers
      const orderRes = orderService.createOrder({
        type: 'takeaway',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [
          {
            item_id: item.id,
            name_snapshot: item.name_ar,
            unit_price_snapshot: 12000,
            qty: 2,
          },
        ],
        payments: [{ method: 'cash', amount: 24000, received: 24000, change: 0 }],
      });

      // 5. Re-triggering stock deduction must be idempotent (already deducted inside createOrder)
      const deductionRes = inventoryService.deductOrderStock(orderRes.orderId, ownerId);
      expect(deductionRes.alreadyDeducted).toBe(true);
      expect(deductionRes.deductionsCount).toBe(0);

      // 6. Verify material quantities were deducted ONCE
      const updatedFlour = inventoryService.getMaterial(flour.id);
      const updatedButter = inventoryService.getMaterial(butter.id);

      expect(updatedFlour.current_qty).toBe(99000); // 100,000 - (500 * 2) = 99,000
      expect(updatedButter.current_qty).toBe(19700); // 20,000 - (150 * 2) = 19,700
    });
  });

  describe('Suppliers', () => {
    it('creates and lists suppliers', () => {
      inventoryService.createSupplier({
        name: 'مطاحن ومخابز القاهرة',
        phone: '01000000000',
        notes: 'مورد الدقيق الأساسي',
      });

      const list = inventoryService.listSuppliers();
      expect(list.length).toBe(1);
      expect(list[0].name).toBe('مطاحن ومخابز القاهرة');
    });
  });

  describe('Purchases & Stock Movements Review', () => {
    it('records a purchase invoice, updates stock quantity and logs movement', () => {
      const flour = inventoryService.createMaterial(ownerId, {
        name_ar: 'دقيق فاخر',
        stock_unit: 'kg',
        current_qty: 20,
        min_level: 10,
        avg_cost: 2000, // 20 EGP
      });

      const supplier = inventoryService.createSupplier({
        name: 'شركة مطاحن السلام',
        phone: '01011122233',
      });

      // Buy 50 kg of flour at 25 EGP (2500 piasters) per kg
      const purchaseRes = inventoryService.recordPurchase(ownerId, {
        supplier_id: supplier.id,
        payment_source: 'safe',
        notes: 'توريد شيكارة دقيق أسبوعية',
        items: [
          {
            material_id: flour.id,
            qty: 50,
            unit: 'kg',
            unit_price: 2500,
            line_total: 125000,
          },
        ],
      });

      expect(purchaseRes.success).toBe(true);
      expect(purchaseRes.total).toBe(125000); // 1,250 EGP

      // Check stock updated: 20 + 50 = 70 kg
      const updatedFlour = inventoryService.getMaterial(flour.id);
      expect(updatedFlour.current_qty).toBe(70);
      expect(updatedFlour.last_cost).toBe(2500);

      // Check purchases list
      const purchases = inventoryService.listPurchases();
      expect(purchases.length).toBe(1);
      expect(purchases[0].supplier_name).toBe('شركة مطاحن السلام');
      expect(purchases[0].lines.length).toBe(1);
      expect(purchases[0].lines[0].qty).toBe(50);

      // Check stock movement review log
      const movements = inventoryService.listStockMovements({ materialId: flour.id, type: 'purchase' });
      expect(movements.length).toBe(1);
      expect(movements[0].qty).toBe(50);
      expect(movements[0].type).toBe('purchase');
    });

    it('seeds default restaurant materials and soft deletes material', () => {
      const seedRes = inventoryService.seedDefaultMaterials(ownerId);
      expect(seedRes.seeded).toBe(true);
      expect(seedRes.count).toBeGreaterThan(10);

      const materials = inventoryService.listMaterials();
      expect(materials.length).toBeGreaterThan(10);

      // Soft delete one
      const firstMat = materials[0];
      const delRes = inventoryService.deleteMaterial(firstMat.id);
      expect(delRes.success).toBe(true);

      const refreshed = inventoryService.listMaterials();
      expect(refreshed.find((m) => m.id === firstMat.id)).toBeUndefined();
    });
  });
});
