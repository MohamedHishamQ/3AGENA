/**
 * Agina POS - Menu Management Service
 * 
 * Handles categories, items, variants (sizes), modifier groups, combos, and import/export.
 * All prices stored as integer piasters (1 EGP = 100 piasters).
 * Price modifications are recorded in the audit log.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { AuditService } from './audit.service';
import { logger } from './logger';

export interface Category {
  id: string;
  name_ar: string;
  name_en: string | null;
  color: string;
  sort_order: number;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface ItemVariant {
  id: string;
  item_id: string;
  name_ar: string;
  name_en?: string | null;
  price: number; // piasters
  sort_order: number;
}

export interface ModifierOption {
  id: string;
  group_id: string;
  name_ar: string;
  name_en?: string | null;
  price_delta: number; // piasters (can be 0)
  sort_order: number;
  active: number;
}

export interface ModifierGroup {
  id: string;
  name_ar: string;
  name_en?: string | null;
  required: number;
  min_select: number;
  max_select: number;
  sort_order: number;
  options?: ModifierOption[];
}

export interface MenuItem {
  id: string;
  category_id: string;
  category_name_ar?: string;
  name_ar: string;
  name_en: string | null;
  description: string | null;
  base_price: number | null; // piasters, null if using variants
  image_path: string | null;
  active: number;
  available: number;
  available_online: number;
  is_favorite: number;
  sort_order: number;
  variants?: ItemVariant[];
  modifier_group_ids?: string[];
  created_at: string;
  updated_at: string;
}

export interface ComboItem {
  id: string;
  combo_id: string;
  item_id: string;
  variant_id: string | null;
  qty: number;
  item_name_ar?: string;
  variant_name_ar?: string;
}

export interface Combo {
  id: string;
  name_ar: string;
  name_en: string | null;
  price: number; // piasters
  description: string | null;
  active: number;
  sort_order: number;
  items?: ComboItem[];
}

export class MenuService {
  private audit = new AuditService();

  // --------------------------------------------------------------------------
  // Categories
  // --------------------------------------------------------------------------
  getCategories(activeOnly = false): Category[] {
    const db = getDb();
    const query = activeOnly
      ? 'SELECT * FROM categories WHERE deleted_at IS NULL AND active = 1 ORDER BY sort_order ASC, name_ar ASC'
      : 'SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, name_ar ASC';
    return db.prepare(query).all() as Category[];
  }

  createCategory(userId: string, data: { name_ar: string; name_en?: string; color?: string; sort_order?: number }): Category {
    const db = getDb();
    const id = uuidv4();
    const color = data.color || '#FFC20E';
    const sortOrder = data.sort_order ?? 0;

    db.prepare(`
      INSERT INTO categories (id, name_ar, name_en, color, sort_order, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `).run(id, data.name_ar.trim(), data.name_en?.trim() || null, color, sortOrder);

    this.audit.log(userId, 'category_created', 'categories', id, { name_ar: data.name_ar });
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Category;
  }

  updateCategory(
    userId: string,
    id: string,
    data: { name_ar?: string; name_en?: string; color?: string; sort_order?: number; active?: number }
  ): Category {
    const db = getDb();
    const fields: string[] = ["updated_at = datetime('now')"];
    const values: unknown[] = [];

    if (data.name_ar !== undefined) {
      fields.push('name_ar = ?');
      values.push(data.name_ar.trim());
    }
    if (data.name_en !== undefined) {
      fields.push('name_en = ?');
      values.push(data.name_en?.trim() || null);
    }
    if (data.color !== undefined) {
      fields.push('color = ?');
      values.push(data.color);
    }
    if (data.sort_order !== undefined) {
      fields.push('sort_order = ?');
      values.push(data.sort_order);
    }
    if (data.active !== undefined) {
      fields.push('active = ?');
      values.push(data.active);
    }

    values.push(id);
    db.prepare(`UPDATE categories SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    this.audit.log(userId, 'category_updated', 'categories', id, data);
    return db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Category;
  }

  deleteCategory(userId: string, id: string): void {
    const db = getDb();
    db.prepare("UPDATE categories SET deleted_at = datetime('now'), active = 0 WHERE id = ?").run(id);
    this.audit.log(userId, 'category_deleted', 'categories', id);
  }

  // --------------------------------------------------------------------------
  // Items & Variants
  // --------------------------------------------------------------------------
  getItems(categoryId?: string, activeOnly = false): MenuItem[] {
    const db = getDb();
    let query = `
      SELECT i.*, c.name_ar as category_name_ar
      FROM items i
      JOIN categories c ON i.category_id = c.id
      WHERE i.deleted_at IS NULL
    `;
    const params: unknown[] = [];

    if (categoryId) {
      query += ' AND i.category_id = ?';
      params.push(categoryId);
    }
    if (activeOnly) {
      query += ' AND i.active = 1';
    }

    query += ' ORDER BY i.sort_order ASC, i.name_ar ASC';
    const items = db.prepare(query).all(...params) as MenuItem[];

    // Attach variants and modifier groups for each item
    for (const item of items) {
      item.variants = db.prepare(
        'SELECT * FROM item_variants WHERE item_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, price ASC'
      ).all(item.id) as ItemVariant[];

      const modRows = db.prepare(
        'SELECT group_id FROM item_modifier_groups WHERE item_id = ? ORDER BY sort_order ASC'
      ).all(item.id) as { group_id: string }[];
      item.modifier_group_ids = modRows.map((r) => r.group_id);
    }

    return items;
  }

  getItem(id: string): MenuItem | null {
    const db = getDb();
    const item = db.prepare(`
      SELECT i.*, c.name_ar as category_name_ar
      FROM items i
      JOIN categories c ON i.category_id = c.id
      WHERE i.id = ? AND i.deleted_at IS NULL
    `).get(id) as MenuItem | undefined;

    if (!item) return null;

    item.variants = db.prepare(
      'SELECT * FROM item_variants WHERE item_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, price ASC'
    ).all(item.id) as ItemVariant[];

    const modRows = db.prepare(
      'SELECT group_id FROM item_modifier_groups WHERE item_id = ? ORDER BY sort_order ASC'
    ).all(item.id) as { group_id: string }[];
    item.modifier_group_ids = modRows.map((r) => r.group_id);

    return item;
  }

  createItem(
    userId: string,
    data: {
      category_id: string;
      name_ar: string;
      name_en?: string;
      description?: string;
      base_price?: number | null; // piasters
      image_path?: string;
      active?: number;
      available?: number;
      available_online?: number;
      is_favorite?: number;
      sort_order?: number;
      variants?: { name_ar: string; name_en?: string; price: number; sort_order?: number }[];
      modifier_group_ids?: string[];
    }
  ): MenuItem {
    const db = getDb();
    const id = uuidv4();

    const insertTransaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO items (
          id, category_id, name_ar, name_en, description, base_price,
          image_path, active, available, available_online, is_favorite, sort_order,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      `).run(
        id,
        data.category_id,
        data.name_ar.trim(),
        data.name_en?.trim() || null,
        data.description?.trim() || null,
        data.variants && data.variants.length > 0 ? null : (data.base_price ?? 0),
        data.image_path || null,
        data.active ?? 1,
        data.available ?? 1,
        data.available_online ?? 1,
        data.is_favorite ?? 0,
        data.sort_order ?? 0
      );

      // Insert variants if provided
      if (data.variants && data.variants.length > 0) {
        const insertVar = db.prepare(`
          INSERT INTO item_variants (id, item_id, name_ar, name_en, price, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        `);
        data.variants.forEach((v, idx) => {
          insertVar.run(uuidv4(), id, v.name_ar.trim(), v.name_en?.trim() || null, v.price, v.sort_order ?? idx);
        });
      }

      // Link modifier groups
      if (data.modifier_group_ids && data.modifier_group_ids.length > 0) {
        const linkMod = db.prepare(`
          INSERT INTO item_modifier_groups (item_id, group_id, sort_order)
          VALUES (?, ?, ?)
        `);
        data.modifier_group_ids.forEach((gid, idx) => {
          linkMod.run(id, gid, idx);
        });
      }
    });

    insertTransaction();
    this.audit.log(userId, 'item_created', 'items', id, { name_ar: data.name_ar, price: data.base_price });
    return this.getItem(id)!;
  }

  updateItem(
    userId: string,
    id: string,
    data: {
      category_id?: string;
      name_ar?: string;
      name_en?: string;
      description?: string;
      base_price?: number | null;
      image_path?: string;
      active?: number;
      available?: number;
      available_online?: number;
      is_favorite?: number;
      sort_order?: number;
      variants?: { id?: string; name_ar: string; name_en?: string; price: number; sort_order?: number }[];
      modifier_group_ids?: string[];
    }
  ): MenuItem {
    const db = getDb();
    const existing = this.getItem(id);
    if (!existing) throw new Error('Item not found');

    const updateTransaction = db.transaction(() => {
      const fields: string[] = ["updated_at = datetime('now')"];
      const values: unknown[] = [];

      if (data.category_id !== undefined) {
        fields.push('category_id = ?');
        values.push(data.category_id);
      }
      if (data.name_ar !== undefined) {
        fields.push('name_ar = ?');
        values.push(data.name_ar.trim());
      }
      if (data.name_en !== undefined) {
        fields.push('name_en = ?');
        values.push(data.name_en?.trim() || null);
      }
      if (data.description !== undefined) {
        fields.push('description = ?');
        values.push(data.description?.trim() || null);
      }
      if (data.base_price !== undefined) {
        fields.push('base_price = ?');
        values.push(data.variants && data.variants.length > 0 ? null : data.base_price);
        if (existing.base_price !== data.base_price) {
          this.audit.log(userId, 'price_changed', 'items', id, {
            old_price: existing.base_price,
            new_price: data.base_price,
          });
        }
      }
      if (data.image_path !== undefined) {
        fields.push('image_path = ?');
        values.push(data.image_path);
      }
      if (data.active !== undefined) {
        fields.push('active = ?');
        values.push(data.active);
      }
      if (data.available !== undefined) {
        fields.push('available = ?');
        values.push(data.available);
      }
      if (data.available_online !== undefined) {
        fields.push('available_online = ?');
        values.push(data.available_online);
      }
      if (data.is_favorite !== undefined) {
        fields.push('is_favorite = ?');
        values.push(data.is_favorite);
      }
      if (data.sort_order !== undefined) {
        fields.push('sort_order = ?');
        values.push(data.sort_order);
      }

      values.push(id);
      db.prepare(`UPDATE items SET ${fields.join(', ')} WHERE id = ?`).run(...values);

      // Replace variants if provided
      if (data.variants !== undefined) {
        db.prepare('DELETE FROM item_variants WHERE item_id = ?').run(id);
        const insertVar = db.prepare(`
          INSERT INTO item_variants (id, item_id, name_ar, name_en, price, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        `);
        data.variants.forEach((v, idx) => {
          insertVar.run(uuidv4(), id, v.name_ar.trim(), v.name_en?.trim() || null, v.price, v.sort_order ?? idx);
        });
      }

      // Replace modifier groups if provided
      if (data.modifier_group_ids !== undefined) {
        db.prepare('DELETE FROM item_modifier_groups WHERE item_id = ?').run(id);
        const linkMod = db.prepare(`
          INSERT INTO item_modifier_groups (item_id, group_id, sort_order)
          VALUES (?, ?, ?)
        `);
        data.modifier_group_ids.forEach((gid, idx) => {
          linkMod.run(id, gid, idx);
        });
      }
    });

    updateTransaction();
    this.audit.log(userId, 'item_updated', 'items', id, { updates: Object.keys(data) });
    return this.getItem(id)!;
  }

  toggleAvailability(userId: string, id: string): MenuItem {
    const item = this.getItem(id);
    if (!item) throw new Error('Item not found');
    const newAvail = item.available === 1 ? 0 : 1;
    return this.updateItem(userId, id, { available: newAvail });
  }

  toggleFavorite(userId: string, id: string): MenuItem {
    const item = this.getItem(id);
    if (!item) throw new Error('Item not found');
    const newFav = item.is_favorite === 1 ? 0 : 1;
    return this.updateItem(userId, id, { is_favorite: newFav });
  }

  deleteItem(userId: string, id: string): void {
    const db = getDb();
    db.prepare("UPDATE items SET deleted_at = datetime('now'), active = 0 WHERE id = ?").run(id);
    this.audit.log(userId, 'item_deleted', 'items', id);
  }

  duplicateItem(userId: string, id: string): MenuItem {
    const original = this.getItem(id);
    if (!original) throw new Error('Item not found');

    const duplicateData = {
      category_id: original.category_id,
      name_ar: `${original.name_ar} (نسخة)`,
      name_en: original.name_en ? `${original.name_en} (Copy)` : undefined,
      description: original.description || undefined,
      base_price: original.base_price,
      image_path: original.image_path || undefined,
      active: 1,
      available: 1,
      available_online: original.available_online,
      is_favorite: 0,
      variants: original.variants?.map((v) => ({
        name_ar: v.name_ar,
        name_en: v.name_en || undefined,
        price: v.price,
        sort_order: v.sort_order,
      })),
      modifier_group_ids: original.modifier_group_ids,
    };

    return this.createItem(userId, duplicateData);
  }

  // --------------------------------------------------------------------------
  // Modifier Groups & Options
  // --------------------------------------------------------------------------
  getModifierGroups(): ModifierGroup[] {
    const db = getDb();
    const groups = db.prepare(
      'SELECT * FROM modifier_groups WHERE deleted_at IS NULL ORDER BY sort_order ASC, name_ar ASC'
    ).all() as ModifierGroup[];

    for (const g of groups) {
      g.options = db.prepare(
        'SELECT * FROM modifier_options WHERE group_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, price_delta ASC'
      ).all(g.id) as ModifierOption[];
    }

    return groups;
  }

  createModifierGroup(
    userId: string,
    data: {
      name_ar: string;
      name_en?: string;
      required?: boolean;
      min_select?: number;
      max_select?: number;
      sort_order?: number;
      options?: { name_ar: string; name_en?: string; price_delta: number }[];
    }
  ): ModifierGroup {
    const db = getDb();
    const id = uuidv4();

    const insertTransaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO modifier_groups (id, name_ar, name_en, required, min_select, max_select, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      `).run(
        id,
        data.name_ar.trim(),
        data.name_en?.trim() || null,
        data.required ? 1 : 0,
        data.min_select ?? 0,
        data.max_select ?? 99,
        data.sort_order ?? 0
      );

      if (data.options && data.options.length > 0) {
        const insertOpt = db.prepare(`
          INSERT INTO modifier_options (id, group_id, name_ar, name_en, price_delta, sort_order, active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
        `);
        data.options.forEach((opt, idx) => {
          insertOpt.run(uuidv4(), id, opt.name_ar.trim(), opt.name_en?.trim() || null, opt.price_delta, idx);
        });
      }
    });

    insertTransaction();
    this.audit.log(userId, 'modifier_group_created', 'modifier_groups', id, { name_ar: data.name_ar });
    return this.getModifierGroups().find((g) => g.id === id)!;
  }

  deleteModifierGroup(userId: string, id: string): void {
    const db = getDb();
    db.prepare("UPDATE modifier_groups SET deleted_at = datetime('now') WHERE id = ?").run(id);
    db.prepare('DELETE FROM item_modifier_groups WHERE group_id = ?').run(id);
    this.audit.log(userId, 'modifier_group_deleted', 'modifier_groups', id);
  }

  // --------------------------------------------------------------------------
  // Combos / Offers
  // --------------------------------------------------------------------------
  getCombos(): Combo[] {
    const db = getDb();
    const combos = db.prepare(
      'SELECT * FROM combos WHERE deleted_at IS NULL ORDER BY sort_order ASC, name_ar ASC'
    ).all() as Combo[];

    for (const c of combos) {
      c.items = db.prepare(`
        SELECT ci.*, i.name_ar as item_name_ar, v.name_ar as variant_name_ar
        FROM combo_items ci
        JOIN items i ON ci.item_id = i.id
        LEFT JOIN item_variants v ON ci.variant_id = v.id
        WHERE ci.combo_id = ?
      `).all(c.id) as ComboItem[];
    }

    return combos;
  }

  createCombo(
    userId: string,
    data: {
      name_ar: string;
      name_en?: string;
      price: number; // piasters
      description?: string;
      sort_order?: number;
      items: { item_id: string; variant_id?: string; qty: number }[];
    }
  ): Combo {
    const db = getDb();
    const id = uuidv4();

    const insertTransaction = db.transaction(() => {
      db.prepare(`
        INSERT INTO combos (id, name_ar, name_en, price, description, active, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, ?, datetime('now'), datetime('now'))
      `).run(
        id,
        data.name_ar.trim(),
        data.name_en?.trim() || null,
        data.price,
        data.description?.trim() || null,
        data.sort_order ?? 0
      );

      const insertItem = db.prepare(`
        INSERT INTO combo_items (id, combo_id, item_id, variant_id, qty)
        VALUES (?, ?, ?, ?, ?)
      `);
      data.items.forEach((it) => {
        insertItem.run(uuidv4(), id, it.item_id, it.variant_id || null, it.qty || 1);
      });
    });

    insertTransaction();
    this.audit.log(userId, 'combo_created', 'combos', id, { name_ar: data.name_ar, price: data.price });
    return this.getCombos().find((c) => c.id === id)!;
  }

  deleteCombo(userId: string, id: string): void {
    const db = getDb();
    db.prepare("UPDATE combos SET deleted_at = datetime('now'), active = 0 WHERE id = ?").run(id);
    this.audit.log(userId, 'combo_deleted', 'combos', id);
  }

  // --------------------------------------------------------------------------
  // JSON Import & Export
  // --------------------------------------------------------------------------
  exportMenu(): { categories: Category[]; items: MenuItem[]; modifier_groups: ModifierGroup[]; combos: Combo[] } {
    return {
      categories: this.getCategories(),
      items: this.getItems(),
      modifier_groups: this.getModifierGroups(),
      combos: this.getCombos(),
    };
  }

  importMenu(
    userId: string,
    data: { categories: Category[]; items: MenuItem[]; modifier_groups?: ModifierGroup[]; combos?: Combo[] }
  ): void {
    const db = getDb();

    const importTransaction = db.transaction(() => {
      // Import categories
      const insertCat = db.prepare(`
        INSERT INTO categories (id, name_ar, name_en, color, sort_order, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
          name_ar = excluded.name_ar,
          name_en = excluded.name_en,
          color = excluded.color,
          sort_order = excluded.sort_order,
          updated_at = datetime('now')
      `);

      for (const cat of data.categories) {
        insertCat.run(cat.id, cat.name_ar, cat.name_en || null, cat.color || '#FFC20E', cat.sort_order || 0);
      }

      // Import modifier groups if any
      if (data.modifier_groups) {
        const insertGroup = db.prepare(`
          INSERT INTO modifier_groups (id, name_ar, name_en, required, min_select, max_select, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
          ON CONFLICT(id) DO UPDATE SET
            name_ar = excluded.name_ar,
            name_en = excluded.name_en,
            required = excluded.required,
            min_select = excluded.min_select,
            max_select = excluded.max_select,
            updated_at = datetime('now')
        `);
        const insertOpt = db.prepare(`
          INSERT INTO modifier_options (id, group_id, name_ar, name_en, price_delta, sort_order, active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
          ON CONFLICT(id) DO UPDATE SET
            name_ar = excluded.name_ar,
            price_delta = excluded.price_delta,
            updated_at = datetime('now')
        `);

        for (const g of data.modifier_groups) {
          insertGroup.run(g.id, g.name_ar, g.name_en || null, g.required || 0, g.min_select || 0, g.max_select || 99, g.sort_order || 0);
          if (g.options) {
            for (const opt of g.options) {
              insertOpt.run(opt.id, g.id, opt.name_ar, opt.name_en || null, opt.price_delta, opt.sort_order || 0);
            }
          }
        }
      }

      // Import items & variants
      const insertItem = db.prepare(`
        INSERT INTO items (
          id, category_id, name_ar, name_en, description, base_price,
          image_path, active, available, available_online, is_favorite, sort_order,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
          category_id = excluded.category_id,
          name_ar = excluded.name_ar,
          name_en = excluded.name_en,
          description = excluded.description,
          base_price = excluded.base_price,
          sort_order = excluded.sort_order,
          updated_at = datetime('now')
      `);

      for (const it of data.items) {
        insertItem.run(
          it.id,
          it.category_id,
          it.name_ar,
          it.name_en || null,
          it.description || null,
          it.base_price,
          it.image_path || null,
          it.active ?? 1,
          it.available ?? 1,
          it.available_online ?? 1,
          it.is_favorite ?? 0,
          it.sort_order ?? 0
        );

        if (it.variants && it.variants.length > 0) {
          db.prepare('DELETE FROM item_variants WHERE item_id = ?').run(it.id);
          const insertVar = db.prepare(`
            INSERT INTO item_variants (id, item_id, name_ar, name_en, price, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
          `);
          for (const v of it.variants) {
            insertVar.run(v.id || uuidv4(), it.id, v.name_ar, v.name_en || null, v.price, v.sort_order || 0);
          }
        }
      }
    });

    importTransaction();
    this.audit.log(userId, 'menu_imported', 'menu', null, {
      categories_count: data.categories.length,
      items_count: data.items.length,
    });
  }
}
