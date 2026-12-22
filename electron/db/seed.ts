/**
 * Agina POS - Demo Seed Data
 * 
 * Populates authentic, editable sample menu data for عجينة (feteer & pizza).
 * All sample prices live in SQLite and can be edited or deleted by the owner.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from './connection';
import { logger } from '../services/logger';

export function runSeed(force = false): void {
  const db = getDb();

  // Check if categories already seeded
  const existingCount = (db.prepare('SELECT count(*) as count FROM categories').get() as { count: number }).count;
  if (existingCount > 0 && !force) {
    logger.info('Categories already exist, skipping seed');
    return;
  }

    logger.info('Seeding demo menu and tables for عجينة...');

  const seedTransaction = db.transaction(() => {
    // ------------------------------------------------------------------------
    // 1. Categories
    // ------------------------------------------------------------------------
    const categories = [
      { id: 'cat_sweet', name_ar: 'فطير حلو', name_en: 'Sweet Feteer', color: '#FFC20E', sort_order: 1 },
      { id: 'cat_savory', name_ar: 'فطير حادق', name_en: 'Savory Feteer', color: '#E67E22', sort_order: 2 },
      { id: 'cat_pizza', name_ar: 'بيتزا', name_en: 'Pizza', color: '#B21F24', sort_order: 3 },
      { id: 'cat_drinks', name_ar: 'مشروبات', name_en: 'Drinks', color: '#2980B9', sort_order: 4 },
      { id: 'cat_extras', name_ar: 'إضافات ومقبلات', name_en: 'Sides & Extras', color: '#27AE60', sort_order: 5 },
    ];

    const insertCat = db.prepare(`
      INSERT OR REPLACE INTO categories (id, name_ar, name_en, color, sort_order, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `);
    for (const c of categories) {
      insertCat.run(c.id, c.name_ar, c.name_en, c.color, c.sort_order);
    }

    // ------------------------------------------------------------------------
    // 2. Modifier Groups & Options
    // ------------------------------------------------------------------------
    const modifierGroups = [
      {
        id: 'mod_feteer',
        name_ar: 'إضافات الفطير',
        name_en: 'Feteer Extras',
        required: 0,
        min: 0,
        max: 5,
        options: [
          { name_ar: 'إضافة جبنة كيري', price: 2500 },
          { name_ar: 'إضافة لحمة مفرومة', price: 3000 },
          { name_ar: 'إضافة بسطرمة بلدي', price: 3500 },
          { name_ar: 'إضافة زيتون مخلي', price: 1000 },
          { name_ar: 'إضافة قشطة فلاحي', price: 2500 },
          { name_ar: 'إضافة نوتيلا', price: 3000 },
        ],
      },
      {
        id: 'mod_pizza',
        name_ar: 'إضافات البيتزا',
        name_en: 'Pizza Extras',
        required: 0,
        min: 0,
        max: 5,
        options: [
          { name_ar: 'جبنة موزاريلا دبل', price: 3000 },
          { name_ar: 'بيبروني إضافي', price: 3500 },
          { name_ar: 'مشروم طازج', price: 2000 },
          { name_ar: 'هالبينو مخلل حار', price: 1500 },
          { name_ar: 'رشة زعتر بري', price: 500 },
        ],
      },
      {
        id: 'mod_notes',
        name_ar: 'ملاحظات التحضير (بدون)',
        name_en: 'Preparation Notes',
        required: 0,
        min: 0,
        max: 5,
        options: [
          { name_ar: 'بدون زيتون', price: 0 },
          { name_ar: 'بدون فلفل', price: 0 },
          { name_ar: 'بدون بصل', price: 0 },
          { name_ar: 'تسوية خفيفة', price: 0 },
          { name_ar: 'سبايسي حار جداً', price: 0 },
        ],
      },
    ];

    const insertGroup = db.prepare(`
      INSERT OR REPLACE INTO modifier_groups (id, name_ar, name_en, required, min_select, max_select, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `);
    const insertOpt = db.prepare(`
      INSERT OR REPLACE INTO modifier_options (id, group_id, name_ar, name_en, price_delta, sort_order, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'))
    `);

    modifierGroups.forEach((g, gIdx) => {
      insertGroup.run(g.id, g.name_ar, g.name_en, g.required, g.min, g.max, gIdx + 1);
      g.options.forEach((opt, oIdx) => {
        insertOpt.run(uuidv4(), g.id, opt.name_ar, null, opt.price, oIdx + 1);
      });
    });

    // ------------------------------------------------------------------------
    // 3. Menu Items & Variants
    // ------------------------------------------------------------------------
    const insertItem = db.prepare(`
      INSERT OR REPLACE INTO items (
        id, category_id, name_ar, name_en, description, base_price,
        image_path, active, available, available_online, is_favorite, sort_order,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, null, 1, 1, 1, ?, ?, datetime('now'), datetime('now'))
    `);
    const insertVar = db.prepare(`
      INSERT OR REPLACE INTO item_variants (id, item_id, name_ar, name_en, price, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `);
    const linkMod = db.prepare(`
      INSERT OR IGNORE INTO item_modifier_groups (item_id, group_id, sort_order)
      VALUES (?, ?, ?)
    `);

    // Sample Items List
    const items = [
      // فطير حلو
      {
        id: 'item_feteer_sada',
        cat: 'cat_sweet',
        name_ar: 'فطير مشلتت سادة (فلاحي بالسمن البلدي)',
        desc: 'فطير مورق مخبوز على الطريقة الفلاحية مع العسل والقشطة',
        fav: 1,
        order: 1,
        modGroups: ['mod_feteer'],
        variants: [
          { name: 'صغير', price: 6000 },
          { name: 'وسط', price: 9000 },
          { name: 'كبير', price: 12000 },
        ],
      },
      {
        id: 'item_feteer_sugar',
        cat: 'cat_sweet',
        name_ar: 'فطير بالسكر واللبن والبودرة',
        desc: 'فطير حلو ساخن مسقي باللبن ومغطى بالسكر البودرة',
        fav: 1,
        order: 2,
        modGroups: ['mod_feteer'],
        variants: [
          { name: 'صغير', price: 7000 },
          { name: 'وسط', price: 10000 },
          { name: 'كبير', price: 14000 },
        ],
      },
      {
        id: 'item_feteer_honey_cream',
        cat: 'cat_sweet',
        name_ar: 'فطير عسل وقشطة ومكسرات',
        desc: 'محشو بالقشطة الفلاحي ومسقي بعسل النحل والمكسرات',
        fav: 1,
        order: 3,
        modGroups: ['mod_feteer'],
        variants: [
          { name: 'صغير', price: 8500 },
          { name: 'وسط', price: 12500 },
          { name: 'كبير', price: 16500 },
        ],
      },
      {
        id: 'item_feteer_nutella',
        cat: 'cat_sweet',
        name_ar: 'فطير شوكولاتة نوتيلا وموز',
        desc: 'نوتيلا غنية مع قطع الموز الطازجة',
        fav: 0,
        order: 4,
        modGroups: ['mod_feteer'],
        variants: [
          { name: 'صغير', price: 9500 },
          { name: 'وسط', price: 13500 },
          { name: 'كبير', price: 18000 },
        ],
      },

      // فطير حادق
      {
        id: 'item_feteer_mix_cheese',
        cat: 'cat_savory',
        name_ar: 'فطير مشكل جبن (رومي وموزاريلا وكيري)',
        desc: 'مزيج الجبن الغني مع الفلفل والزيتون والطماطم',
        fav: 1,
        order: 5,
        modGroups: ['mod_feteer', 'mod_notes'],
        variants: [
          { name: 'صغير', price: 9500 },
          { name: 'وسط', price: 14000 },
          { name: 'كبير', price: 19000 },
        ],
      },
      {
        id: 'item_feteer_mix_meat',
        cat: 'cat_savory',
        name_ar: 'فطير مشكل لحوم (سجق، بسطرمة، مفروم)',
        desc: 'فطير محشو بأجود اللحوم البلدي والجبنة الموزاريلا',
        fav: 1,
        order: 6,
        modGroups: ['mod_feteer', 'mod_notes'],
        variants: [
          { name: 'صغير', price: 12000 },
          { name: 'وسط', price: 17500 },
          { name: 'كبير', price: 23000 },
        ],
      },
      {
        id: 'item_feteer_sojok_kiri',
        cat: 'cat_savory',
        name_ar: 'فطير سجق إسكندراني كيري',
        desc: 'سجق بلدي متبل مع جبنة كيري كريمية وخضار',
        fav: 0,
        order: 7,
        modGroups: ['mod_feteer', 'mod_notes'],
        variants: [
          { name: 'صغير', price: 11500 },
          { name: 'وسط', price: 16500 },
          { name: 'كبير', price: 22000 },
        ],
      },

      // بيتزا
      {
        id: 'item_pizza_margherita',
        cat: 'cat_pizza',
        name_ar: 'بيتزا مارجريتا كلاسيك',
        desc: 'صلصة الطماطم الإيطالية مع جبنة الموزاريلا والريحان',
        fav: 1,
        order: 8,
        modGroups: ['mod_pizza', 'mod_notes'],
        variants: [
          { name: 'صغير (22 سم)', price: 8000 },
          { name: 'وسط (28 سم)', price: 11500 },
          { name: 'كبير (35 سم)', price: 15000 },
        ],
      },
      {
        id: 'item_pizza_pepperoni',
        cat: 'cat_pizza',
        name_ar: 'بيتزا بيبروني لحم بقري',
        desc: 'شرائح البيبروني المقرمشة مع جبنة الموزاريلا الذائبة',
        fav: 1,
        order: 9,
        modGroups: ['mod_pizza', 'mod_notes'],
        variants: [
          { name: 'صغير (22 سم)', price: 10500 },
          { name: 'وسط (28 سم)', price: 15000 },
          { name: 'كبير (35 سم)', price: 19500 },
        ],
      },
      {
        id: 'item_pizza_veg',
        cat: 'cat_pizza',
        name_ar: 'بيتزا سوبر خضروات ومشروم',
        desc: 'فلفل ألوان، زيتون، بصل، طماطم، ومشروم طازج',
        fav: 0,
        order: 10,
        modGroups: ['mod_pizza', 'mod_notes'],
        variants: [
          { name: 'صغير (22 سم)', price: 8500 },
          { name: 'وسط (28 سم)', price: 12000 },
          { name: 'كبير (35 سم)', price: 16000 },
        ],
      },

      // مشروبات (Single base price, no variants)
      {
        id: 'item_drink_pepsi',
        cat: 'cat_drinks',
        name_ar: 'بيبسي كانز (330 مل)',
        desc: 'مشروب غازي بارد',
        fav: 1,
        order: 11,
        basePrice: 2500,
      },
      {
        id: 'item_drink_water',
        cat: 'cat_drinks',
        name_ar: 'مياه معدنية صغيرة (600 مل)',
        desc: 'مياه طبيعية نقية',
        fav: 0,
        order: 12,
        basePrice: 1500,
      },
      {
        id: 'item_drink_orange',
        cat: 'cat_drinks',
        name_ar: 'عصير برتقال فريش طازج',
        desc: 'برتقال بلدي معصور طازج بدون سكر مضاف',
        fav: 0,
        order: 13,
        basePrice: 3500,
      },
    ];

    for (const it of items) {
      insertItem.run(it.id, it.cat, it.name_ar, null, it.desc, it.basePrice || null, it.fav, it.order);

      if (it.variants) {
        it.variants.forEach((v, vIdx) => {
          insertVar.run(uuidv4(), it.id, v.name, null, v.price, vIdx + 1);
        });
      }

      if (it.modGroups) {
        it.modGroups.forEach((gid, gIdx) => {
          linkMod.run(it.id, gid, gIdx + 1);
        });
      }
    }

    // ------------------------------------------------------------------------
    // 4. Tables 1 to 10 (Dine-in)
    // ------------------------------------------------------------------------
    const insertTable = db.prepare(`
      INSERT OR REPLACE INTO tables (id, name, zone, sort_order, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'free', datetime('now'), datetime('now'))
    `);
    for (let i = 1; i <= 10; i++) {
      const zone = i <= 5 ? 'الصالة الرئيسية' : 'التراس الخارجي';
      insertTable.run(`table_${i}`, `طاولة ${i}`, zone, i);
    }

    // Delivery zones are NOT seeded: the owner defines their own areas
    // (no hard-coded zones) from the Settings > Delivery screen.
  });

  seedTransaction();
  logger.info('Menu seed completed successfully');
}
