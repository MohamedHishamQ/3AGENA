import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { MenuService } from '../electron/services/menu.service';
import { runSeed } from '../electron/db/seed';

describe('Phase C: Menu Management & Seed Data', () => {
  let testDbPath: string;
  let ownerId: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-c-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();
    const userService = new UserService();
    const owner = userService.setupOwner('المالك', '1234');
    ownerId = owner.id;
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

  describe('Categories Management', () => {
    it('should create, list, update and soft-delete categories', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'فطير حادق', color: '#E67E22', sort_order: 1 });
      expect(cat.name_ar).toBe('فطير حادق');
      expect(cat.color).toBe('#E67E22');

      const list = menu.getCategories();
      expect(list.length).toBe(1);

      const updated = menu.updateCategory(ownerId, cat.id, { name_ar: 'فطائر حادقة' });
      expect(updated.name_ar).toBe('فطائر حادقة');

      menu.deleteCategory(ownerId, cat.id);
      expect(menu.getCategories().length).toBe(0);
    });
  });

  describe('Items & Variants (Sizes)', () => {
    it('should create an item with base price', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'مشروبات' });
      const item = menu.createItem(ownerId, {
        category_id: cat.id,
        name_ar: 'بيبسي كانز',
        base_price: 2500, // 25 EGP
      });

      expect(item.name_ar).toBe('بيبسي كانز');
      expect(item.base_price).toBe(2500);
      expect(item.variants?.length).toBe(0);
    });

    it('should create an item with multiple size variants (صغير، وسط، كبير)', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'بيتزا' });
      const item = menu.createItem(ownerId, {
        category_id: cat.id,
        name_ar: 'بيتزا مارجريتا',
        variants: [
          { name_ar: 'صغير', price: 8000 },
          { name_ar: 'وسط', price: 11500 },
          { name_ar: 'كبير', price: 15000 },
        ],
      });

      expect(item.base_price).toBeNull();
      expect(item.variants?.length).toBe(3);
      expect(item.variants?.[0].name_ar).toBe('صغير');
      expect(item.variants?.[0].price).toBe(8000);
      expect(item.variants?.[2].price).toBe(15000);
    });

    it('should toggle item availability (86 toggle) and favorite', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'فطير' });
      const item = menu.createItem(ownerId, {
        category_id: cat.id,
        name_ar: 'فطير كاسترد',
        base_price: 7000,
      });

      expect(item.available).toBe(1);
      const toggled = menu.toggleAvailability(ownerId, item.id);
      expect(toggled.available).toBe(0);

      const favToggled = menu.toggleFavorite(ownerId, item.id);
      expect(favToggled.is_favorite).toBe(1);
    });

    it('should record an audit log entry on price change', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'مشروبات' });
      const item = menu.createItem(ownerId, {
        category_id: cat.id,
        name_ar: 'عصير برتقال',
        base_price: 3000,
      });

      menu.updateItem(ownerId, item.id, { base_price: 3500 });
      const db = getDb();
      const auditLog = db.prepare(
        "SELECT * FROM audit_log WHERE entity = 'items' AND action = 'price_changed' AND entity_id = ?"
      ).get(item.id) as { details_json: string } | undefined;

      expect(auditLog).toBeDefined();
      const details = JSON.parse(auditLog!.details_json);
      expect(details.old_price).toBe(3000);
      expect(details.new_price).toBe(3500);
    });
  });

  describe('Modifier Groups & Combos', () => {
    it('should create modifier groups and link them to items', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'بيتزا' });
      const group = menu.createModifierGroup(ownerId, {
        name_ar: 'إضافات البيتزا',
        options: [
          { name_ar: 'موزاريلا إضافية', price_delta: 3000 },
          { name_ar: 'مشروم', price_delta: 2000 },
        ],
      });

      const item = menu.createItem(ownerId, {
        category_id: cat.id,
        name_ar: 'بيتزا خضار',
        base_price: 9000,
        modifier_group_ids: [group.id],
      });

      expect(item.modifier_group_ids).toContain(group.id);
      const groups = menu.getModifierGroups();
      expect(groups.length).toBe(1);
      expect(groups[0].options?.length).toBe(2);
    });

    it('should create a combo bundle with fixed price', () => {
      const menu = new MenuService();
      const cat = menu.createCategory(ownerId, { name_ar: 'عروض' });
      const feteer = menu.createItem(ownerId, { category_id: cat.id, name_ar: 'فطير سكر', base_price: 7000 });
      const drink = menu.createItem(ownerId, { category_id: cat.id, name_ar: 'بيبسي', base_price: 2500 });

      const combo = menu.createCombo(ownerId, {
        name_ar: 'عرض الفطير والمشروب',
        price: 8500, // 85 EGP instead of 95 EGP
        items: [
          { item_id: feteer.id, qty: 1 },
          { item_id: drink.id, qty: 1 },
        ],
      });

      expect(combo.name_ar).toBe('عرض الفطير والمشروب');
      expect(combo.price).toBe(8500);
      expect(combo.items?.length).toBe(2);
    });
  });

  describe('Seed Data Verification', () => {
    it('should seed realistic menu items and tables, but NOT delivery zones (owner defines their own)', () => {
      runSeed(true);
      const menu = new MenuService();
      const categories = menu.getCategories();
      const items = menu.getItems();
      const modGroups = menu.getModifierGroups();

      expect(categories.length).toBe(5);
      expect(items.length).toBeGreaterThanOrEqual(13);
      expect(modGroups.length).toBe(3);

      const db = getDb();
      const tablesCount = (db.prepare('SELECT count(*) as count FROM tables').get() as { count: number }).count;
      expect(tablesCount).toBe(10);

      // Hard-coded zones are intentionally NOT seeded; the owner creates their own
      const zonesCount = (db.prepare('SELECT count(*) as count FROM delivery_zones').get() as { count: number }).count;
      expect(zonesCount).toBe(0);
    });
  });
});
