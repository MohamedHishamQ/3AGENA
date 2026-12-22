/**
 * Agina POS - Inventory & Stock Management Service (SOP Section 7.8 & 7.9)
 * 
 * Manages raw materials, recipes, append-only stock movement ledger,
 * automated sales deductions, supplier purchases, and waste tracking.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { logger } from './logger';

export interface MaterialInput {
  name_ar: string;
  name_en?: string;
  category_id?: string;
  type?: 'raw' | 'semi' | 'packaging' | 'resale';
  stock_unit: string; // 'g', 'ml', 'piece'
  purchase_unit?: string;
  purchase_factor?: number;
  min_level?: number;
  current_qty?: number;
  avg_cost?: number; // piasters
  supplier_id?: string;
}

export interface StockMovementInput {
  material_id: string;
  type: 'purchase' | 'sale' | 'production_in' | 'production_out' | 'waste' | 'adjustment' | 'staff_meal' | 'return_supplier';
  qty: number; // positive for IN, negative for OUT
  unit_cost?: number; // piasters
  ref_type?: string;
  ref_id?: string;
  reason?: string;
  user_id: string;
}

export class InventoryService {
  /**
   * List all materials with category names and low stock status
   */
  listMaterials(filter?: { categoryId?: string; lowStockOnly?: boolean }) {
    const db = getDb();
    let query = `
      SELECT
        m.*,
        mc.name_ar as category_name
      FROM materials m
      LEFT JOIN material_categories mc ON mc.id = m.category_id
      WHERE m.deleted_at IS NULL
    `;
    const params: unknown[] = [];

    if (filter?.categoryId) {
      query += ` AND m.category_id = ?`;
      params.push(filter.categoryId);
    }
    if (filter?.lowStockOnly) {
      query += ` AND m.current_qty <= m.min_level`;
    }

    query += ` ORDER BY m.name_ar ASC`;
    return db.prepare(query).all(...params) as any[];
  }

  /**
   * Create a new raw material
   */
  createMaterial(userId: string, data: MaterialInput) {
    const db = getDb();
    const id = uuidv4();

    db.prepare(`
      INSERT INTO materials (
        id, name_ar, name_en, category_id, type,
        stock_unit, purchase_unit, purchase_factor, min_level,
        current_qty, avg_cost, supplier_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      data.name_ar,
      data.name_en || null,
      data.category_id || null,
      data.type || 'raw',
      data.stock_unit || 'g',
      data.purchase_unit || null,
      data.purchase_factor || 1,
      data.min_level || 0,
      data.avg_cost || 0,
      data.supplier_id || null
    );

    // Initial stock movement if starting quantity > 0
    if (data.current_qty && data.current_qty > 0) {
      this.recordStockMovement({
        material_id: id,
        type: 'adjustment',
        qty: data.current_qty,
        unit_cost: data.avg_cost || 0,
        reason: 'الرصيد الافتتاحي للمادة',
        user_id: userId,
      });
    }

    logger.info(`Material created: ${data.name_ar} (${id})`);
    return this.getMaterial(id);
  }

  /**
   * Get single material by ID
   */
  getMaterial(id: string) {
    const db = getDb();
    return db.prepare(`
      SELECT m.*, mc.name_ar as category_name
      FROM materials m
      LEFT JOIN material_categories mc ON mc.id = m.category_id
      WHERE m.id = ? AND m.deleted_at IS NULL
    `).get(id) as any;
  }

  /**
   * Update material details
   */
  updateMaterial(id: string, updates: Partial<MaterialInput>) {
    const db = getDb();
    const sets: string[] = ['updated_at = datetime(\'now\')'];
    const params: unknown[] = [];

    for (const [key, val] of Object.entries(updates)) {
      if (['name_ar', 'name_en', 'category_id', 'type', 'stock_unit', 'purchase_unit', 'purchase_factor', 'min_level', 'avg_cost', 'supplier_id', 'active'].includes(key)) {
        sets.push(`${key} = ?`);
        params.push(val);
      }
    }

    params.push(id);
    db.prepare(`UPDATE materials SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return { success: true };
  }

  /**
   * Record a stock movement in the append-only ledger and update material cached quantity
   */
  recordStockMovement(mov: StockMovementInput) {
    const db = getDb();
    const id = uuidv4();

    const execute = db.transaction(() => {
      // 1. Insert into movement ledger
      db.prepare(`
        INSERT INTO stock_movements (
          id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        mov.material_id,
        mov.type,
        mov.qty,
        mov.unit_cost || 0,
        mov.ref_type || null,
        mov.ref_id || null,
        mov.reason || null,
        mov.user_id
      );

      // 2. Update cached current_qty in materials
      db.prepare(`
        UPDATE materials
        SET current_qty = current_qty + ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(mov.qty, mov.material_id);
    });

    execute();
    return { id, success: true };
  }

  /**
   * Record stock waste
   */
  recordWaste(userId: string, materialId: string, qty: number, reason: string) {
    if (qty <= 0) throw new Error('يجب أن تكون كمية الهالك أكبر من صفر');
    return this.recordStockMovement({
      material_id: materialId,
      type: 'waste',
      qty: -Math.abs(qty),
      reason,
      user_id: userId,
    });
  }

  /**
   * Record inventory stocktake adjustment
   */
  recordStockAdjustment(userId: string, materialId: string, countedQty: number, reason: string) {
    const mat = this.getMaterial(materialId);
    if (!mat) throw new Error('المادة غير موجودة');

    const variance = countedQty - mat.current_qty;
    if (variance === 0) return { success: true, variance: 0 };

    this.recordStockMovement({
      material_id: materialId,
      type: 'adjustment',
      qty: variance,
      reason: `تسوية جردية: فعلي ${countedQty} vs سابق ${mat.current_qty} - ${reason}`,
      user_id: userId,
    });

    return { success: true, variance };
  }

  /**
   * Link or update a recipe for a menu item / variant
   */
  saveRecipe(data: {
    item_id?: string;
    variant_id?: string;
    name?: string;
    lines: Array<{ material_id: string; qty: number }>;
  }) {
    const db = getDb();
    const recipeId = uuidv4();

    const execute = db.transaction(() => {
      // Remove previous recipe for this item/variant if exists
      if (data.variant_id) {
        db.prepare('DELETE FROM recipes WHERE variant_id = ?').run(data.variant_id);
      } else if (data.item_id) {
        db.prepare('DELETE FROM recipes WHERE item_id = ? AND variant_id IS NULL').run(data.item_id);
      }

      // Insert header
      db.prepare(`
        INSERT INTO recipes (id, item_id, variant_id, name)
        VALUES (?, ?, ?, ?)
      `).run(recipeId, data.item_id || null, data.variant_id || null, data.name || null);

      // Insert lines
      const insertLine = db.prepare(`
        INSERT INTO recipe_lines (id, recipe_id, material_id, qty)
        VALUES (?, ?, ?, ?)
      `);

      for (const line of data.lines) {
        insertLine.run(uuidv4(), recipeId, line.material_id, line.qty);
      }
    });

    execute();
    return { success: true, recipeId };
  }

  /**
   * Deduct inventory based on recipes when an order is completed
   */
  deductOrderStock(orderId: string, userId: string) {
    const db = getDb();

    // Idempotency guard: never deduct stock twice for the same order
    const orderRow = db.prepare(`SELECT stock_deducted FROM orders WHERE id = ?`).get(orderId) as
      | { stock_deducted?: number }
      | undefined;
    if (orderRow?.stock_deducted === 1) {
      logger.info(`Stock already deducted for order ${orderId}; skipping duplicate deduction`);
      return { deductionsCount: 0, alreadyDeducted: true };
    }
    const existingSale = db
      .prepare(`SELECT COUNT(*) as c FROM stock_movements WHERE type = 'sale' AND ref_type = 'order' AND ref_id = ?`)
      .get(orderId) as { c: number };
    if (existingSale.c > 0) {
      db.prepare(`UPDATE orders SET stock_deducted = 1 WHERE id = ?`).run(orderId);
      logger.info(`Stock movements already exist for order ${orderId}; skipping duplicate deduction`);
      return { deductionsCount: 0, alreadyDeducted: true };
    }

    // Get order lines
    const lines = db.prepare(`
      SELECT item_id, variant_id, qty
      FROM order_lines
      WHERE order_id = ?
    `).all(orderId) as Array<{ item_id: string | null; variant_id: string | null; qty: number }>;

    let deductionsCount = 0;

    for (const line of lines) {
      // Find matching recipe: prefer variant-level recipe, fallback to item-level
      let recipe: any = null;
      if (line.variant_id) {
        recipe = db.prepare('SELECT id FROM recipes WHERE variant_id = ?').get(line.variant_id);
      }
      if (!recipe && line.item_id) {
        recipe = db.prepare('SELECT id FROM recipes WHERE item_id = ? AND variant_id IS NULL').get(line.item_id);
      }

      if (!recipe) continue;

      // Get recipe lines
      const recipeLines = db.prepare(`
        SELECT material_id, qty
        FROM recipe_lines
        WHERE recipe_id = ?
      `).all(recipe.id) as Array<{ material_id: string; qty: number }>;

      for (const rl of recipeLines) {
        const totalQtyToDeduct = rl.qty * line.qty;
        this.recordStockMovement({
          material_id: rl.material_id,
          type: 'sale',
          qty: -Math.abs(totalQtyToDeduct),
          ref_type: 'order',
          ref_id: orderId,
          reason: `خصم بيع فاتورة طلب`,
          user_id: userId,
        });
        deductionsCount++;
      }
    }

    if (orderRow) {
      db.prepare(`UPDATE orders SET stock_deducted = 1 WHERE id = ?`).run(orderId);
    }

    logger.info(`Stock deducted for order ${orderId}: ${deductionsCount} movements recorded`);
    return { deductionsCount, alreadyDeducted: false };
  }

  /**
   * Delete material (soft-delete)
   */
  deleteMaterial(id: string) {
    const db = getDb();
    db.prepare(`UPDATE materials SET deleted_at = datetime('now') WHERE id = ?`).run(id);
    logger.info(`Material soft-deleted: ${id}`);
    return { success: true };
  }

  /**
   * Record a complete purchase invoice (receipt of raw materials from supplier)
   */
  recordPurchase(userId: string, data: {
    supplier_id?: string;
    items: Array<{
      material_id: string;
      qty: number;
      unit?: string;
      unit_price: number; // in piasters
      line_total?: number; // in piasters
    }>;
    payment_source?: string;
    notes?: string;
    paid?: number; // in piasters
  }) {
    const db = getDb();
    if (!data.items || data.items.length === 0) {
      throw new Error('يجب تحديد مادة واحدة على الأقل في فاتورة المشتريات');
    }

    const purchaseId = uuidv4();
    let totalPiasters = 0;

    const execute = db.transaction(() => {
      // 1. Calculate totals and validate lines
      for (const item of data.items) {
        const lineTotal = item.line_total ?? Math.round(item.qty * item.unit_price);
        totalPiasters += lineTotal;
      }

      const paidPiasters = data.paid !== undefined ? data.paid : totalPiasters;
      const paymentSource = data.payment_source || 'safe';

      // 2. Insert into purchases header table
      db.prepare(`
        INSERT INTO purchases (
          id, supplier_id, date, total, paid, payment_source, notes, user_id
        ) VALUES (?, ?, date('now'), ?, ?, ?, ?, ?)
      `).run(
        purchaseId,
        data.supplier_id || null,
        totalPiasters,
        paidPiasters,
        paymentSource,
        data.notes || null,
        userId
      );

      // 3. Insert lines and update stock
      const insertLine = db.prepare(`
        INSERT INTO purchase_lines (
          id, purchase_id, material_id, qty, unit, unit_price, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const item of data.items) {
        const lineId = uuidv4();
        const lineTotal = item.line_total ?? Math.round(item.qty * item.unit_price);
        const unit = item.unit || 'g';

        insertLine.run(
          lineId,
          purchaseId,
          item.material_id,
          item.qty,
          unit,
          item.unit_price,
          lineTotal
        );

        // Record stock movement (ledger)
        this.recordStockMovement({
          material_id: item.material_id,
          type: 'purchase',
          qty: item.qty,
          unit_cost: item.unit_price,
          ref_type: 'purchase',
          ref_id: purchaseId,
          reason: data.notes || 'فاتورة شراء خامات ومستلزمات',
          user_id: userId,
        });

        // Update last_cost and avg_cost on material
        db.prepare(`
          UPDATE materials
          SET last_cost = ?,
              avg_cost = CASE WHEN current_qty > 0 THEN CAST(((avg_cost * (current_qty - ?) + (? * ?)) / current_qty) AS INTEGER) ELSE ? END,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(
          item.unit_price,
          item.qty,
          item.unit_price,
          item.qty,
          item.unit_price,
          item.material_id
        );
      }
    });

    execute();
    logger.info(`Purchase recorded: ${purchaseId} - Total: ${totalPiasters} piasters (${totalPiasters / 100} EGP)`);
    return { id: purchaseId, total: totalPiasters, success: true };
  }

  /**
   * List purchase invoices with supplier and lines details
   */
  listPurchases(filter?: { supplierId?: string; limit?: number }) {
    const db = getDb();
    let query = `
      SELECT
        p.*,
        s.name as supplier_name,
        s.phone as supplier_phone,
        u.name as user_name,
        (SELECT COUNT(*) FROM purchase_lines pl WHERE pl.purchase_id = p.id) as lines_count
      FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN users u ON u.id = p.user_id
      WHERE p.deleted_at IS NULL
    `;
    const params: unknown[] = [];

    if (filter?.supplierId) {
      query += ` AND p.supplier_id = ?`;
      params.push(filter.supplierId);
    }

    query += ` ORDER BY p.created_at DESC`;

    if (filter?.limit) {
      query += ` LIMIT ?`;
      params.push(filter.limit);
    } else {
      query += ` LIMIT 50`;
    }

    const purchases = db.prepare(query).all(...params) as any[];

    // Fetch lines for each
    const getLines = db.prepare(`
      SELECT
        pl.*,
        m.name_ar as material_name,
        m.stock_unit
      FROM purchase_lines pl
      JOIN materials m ON m.id = pl.material_id
      WHERE pl.purchase_id = ?
    `);

    for (const pur of purchases) {
      pur.lines = getLines.all(pur.id);
    }

    return purchases;
  }

  /**
   * List recent stock movements (purchases, sales deductions, waste, adjustments)
   */
  listStockMovements(filter?: { materialId?: string; type?: string; limit?: number }) {
    const db = getDb();
    let query = `
      SELECT
        sm.*,
        m.name_ar as material_name,
        m.stock_unit,
        u.name as user_name
      FROM stock_movements sm
      JOIN materials m ON m.id = sm.material_id
      LEFT JOIN users u ON u.id = sm.user_id
      WHERE 1=1
    `;
    const params: unknown[] = [];

    if (filter?.materialId) {
      query += ` AND sm.material_id = ?`;
      params.push(filter.materialId);
    }
    if (filter?.type) {
      query += ` AND sm.type = ?`;
      params.push(filter.type);
    }

    query += ` ORDER BY sm.created_at DESC`;

    if (filter?.limit) {
      query += ` LIMIT ?`;
      params.push(filter.limit);
    } else {
      query += ` LIMIT 100`;
    }

    return db.prepare(query).all(...params) as any[];
  }

  /**
   * Seed standard restaurant raw materials if none exist
   */
  seedDefaultMaterials(userId: string) {
    const existing = this.listMaterials();
    if (existing.length > 0) {
      return { seeded: false, count: existing.length, message: 'الخامات موجودة بالفعل' };
    }

    const defaultItems = [
      { name_ar: 'دقيق فاخر 72%', category_id: 'mcat_flour', type: 'raw' as const, stock_unit: 'كجم', min_level: 25, current_qty: 100, avg_cost: 2200 },
      { name_ar: 'سمن بلدي بقري طبيعي', category_id: 'mcat_oil', type: 'raw' as const, stock_unit: 'كجم', min_level: 10, current_qty: 30, avg_cost: 32000 },
      { name_ar: 'زيت ذرة نقي', category_id: 'mcat_oil', type: 'raw' as const, stock_unit: 'لتر', min_level: 15, current_qty: 50, avg_cost: 8500 },
      { name_ar: 'جبنة موزاريلا طبيعي مبشورة', category_id: 'mcat_cheese', type: 'raw' as const, stock_unit: 'كجم', min_level: 15, current_qty: 40, avg_cost: 21000 },
      { name_ar: 'جبنة رومي قديمة مبشورة', category_id: 'mcat_cheese', type: 'raw' as const, stock_unit: 'كجم', min_level: 10, current_qty: 25, avg_cost: 26000 },
      { name_ar: 'جبنة كيري / كريمة كاسترد', category_id: 'mcat_cheese', type: 'raw' as const, stock_unit: 'كجم', min_level: 5, current_qty: 15, avg_cost: 16000 },
      { name_ar: 'سجق بلدي متبل', category_id: 'mcat_meat', type: 'raw' as const, stock_unit: 'كجم', min_level: 10, current_qty: 25, avg_cost: 28000 },
      { name_ar: 'لحمة مفرومة بلدي معصجة', category_id: 'mcat_meat', type: 'raw' as const, stock_unit: 'كجم', min_level: 8, current_qty: 20, avg_cost: 34000 },
      { name_ar: 'بسطرمة بلدي ممتازة', category_id: 'mcat_meat', type: 'raw' as const, stock_unit: 'كجم', min_level: 5, current_qty: 12, avg_cost: 45000 },
      { name_ar: 'شاورما دجاج متبلة', category_id: 'mcat_meat', type: 'raw' as const, stock_unit: 'كجم', min_level: 8, current_qty: 20, avg_cost: 22000 },
      { name_ar: 'فلفل رومي أخضر طازج', category_id: 'mcat_veg', type: 'raw' as const, stock_unit: 'كجم', min_level: 5, current_qty: 15, avg_cost: 2500 },
      { name_ar: 'طماطم طازجة صلبة', category_id: 'mcat_veg', type: 'raw' as const, stock_unit: 'كجم', min_level: 10, current_qty: 30, avg_cost: 1800 },
      { name_ar: 'زيتون أسود مخلي شرائح', category_id: 'mcat_veg', type: 'raw' as const, stock_unit: 'كجم', min_level: 5, current_qty: 18, avg_cost: 6500 },
      { name_ar: 'مشروم شرائح معلب', category_id: 'mcat_veg', type: 'raw' as const, stock_unit: 'علبة', min_level: 6, current_qty: 24, avg_cost: 4500 },
      { name_ar: 'كرتونة فطير عائلي مطبوعة', category_id: 'mcat_packaging', type: 'packaging' as const, stock_unit: 'قطعة', min_level: 50, current_qty: 200, avg_cost: 750 },
      { name_ar: 'كرتونة بيتزا وسط مطبوعة', category_id: 'mcat_packaging', type: 'packaging' as const, stock_unit: 'قطعة', min_level: 50, current_qty: 250, avg_cost: 600 },
      { name_ar: 'أكياس مطبوعة عجينة كرافت', category_id: 'mcat_packaging', type: 'packaging' as const, stock_unit: 'قطعة', min_level: 100, current_qty: 500, avg_cost: 150 },
    ];

    let count = 0;
    for (const item of defaultItems) {
      this.createMaterial(userId, item);
      count++;
    }

    // Seed default suppliers if none exist
    const suppliers = this.listSuppliers();
    if (suppliers.length === 0) {
      this.createSupplier({ name: 'شركة مطاحن الدقيق الفاخر', phone: '01011122233', notes: 'توريد دقيق وشيكائر' });
      this.createSupplier({ name: 'مزارع الخير للأجبان واللحوم', phone: '01122233344', notes: 'موزاريلا ورومي ولحوم متبلة' });
      this.createSupplier({ name: 'الأهرام للكرتون والتغليف', phone: '01233344455', notes: 'علب بيتزا وفطير وأكياس' });
    }

    logger.info(`Seeded ${count} default restaurant raw materials`);
    return { seeded: true, count, message: `تم تجهيز ${count} مادة خام قياسية لمطعم الفطير والبيتزا بنجاح` };
  }

  /**
   * Suppliers management
   */
  listSuppliers() {
    const db = getDb();
    return db.prepare('SELECT * FROM suppliers WHERE deleted_at IS NULL ORDER BY name ASC').all() as any[];
  }

  createSupplier(data: { name: string; phone?: string; notes?: string }) {
    const db = getDb();
    const id = uuidv4();
    db.prepare(`
      INSERT INTO suppliers (id, name, phone, notes) VALUES (?, ?, ?, ?)
    `).run(id, data.name, data.phone || null, data.notes || null);
    return { id, ...data };
  }

  /**
   * List material categories
   */
  listMaterialCategories() {
    const db = getDb();
    return db.prepare('SELECT * FROM material_categories WHERE deleted_at IS NULL ORDER BY sort_order ASC').all() as any[];
  }
}
