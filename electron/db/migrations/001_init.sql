-- ============================================================
-- Agina POS - Initial Database Schema
-- Version: 001
-- 
-- Rules:
--   • UUIDs (TEXT) as primary keys for future sync
--   • created_at, updated_at, deleted_at on all main tables
--   • Money stored as INTEGER piasters (1 EGP = 100 piasters)
--   • Quantities in base stock units as REAL
--   • Soft delete via deleted_at
--   • branch_id for future multi-branch support
-- ============================================================

-- -----------------------------------------------------------
-- Settings (key-value store for all configuration)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Users and authentication
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier')),
  pin_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  max_discount_percent REAL NOT NULL DEFAULT 10,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Menu: Categories
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  color TEXT DEFAULT '#FFC20E',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Menu: Items
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  name_ar TEXT NOT NULL,
  name_en TEXT,
  description TEXT,
  base_price INTEGER, -- piasters, NULL if item uses variants
  image_path TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  available INTEGER NOT NULL DEFAULT 1,
  available_online INTEGER NOT NULL DEFAULT 1,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id);
CREATE INDEX IF NOT EXISTS idx_items_favorite ON items(is_favorite) WHERE is_favorite = 1;

-- -----------------------------------------------------------
-- Menu: Item Variants (sizes)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS item_variants (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id),
  name_ar TEXT NOT NULL,
  name_en TEXT,
  price INTEGER NOT NULL, -- piasters
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_variants_item ON item_variants(item_id);

-- -----------------------------------------------------------
-- Menu: Modifier Groups
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS modifier_groups (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  required INTEGER NOT NULL DEFAULT 0,
  min_select INTEGER NOT NULL DEFAULT 0,
  max_select INTEGER NOT NULL DEFAULT 99,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Menu: Modifier Options
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS modifier_options (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES modifier_groups(id),
  name_ar TEXT NOT NULL,
  name_en TEXT,
  price_delta INTEGER NOT NULL DEFAULT 0, -- piasters (can be 0 for free modifiers)
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_mod_options_group ON modifier_options(group_id);

-- -----------------------------------------------------------
-- Menu: Item ↔ Modifier Group link
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS item_modifier_groups (
  item_id TEXT NOT NULL REFERENCES items(id),
  group_id TEXT NOT NULL REFERENCES modifier_groups(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, group_id)
);

-- -----------------------------------------------------------
-- Menu: Combos
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS combos (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  price INTEGER NOT NULL, -- piasters
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS combo_items (
  id TEXT PRIMARY KEY,
  combo_id TEXT NOT NULL REFERENCES combos(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  variant_id TEXT REFERENCES item_variants(id),
  qty INTEGER NOT NULL DEFAULT 1
);

-- -----------------------------------------------------------
-- Customers
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  order_count INTEGER NOT NULL DEFAULT 0,
  last_order_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  address TEXT NOT NULL,
  area TEXT,
  label TEXT, -- e.g., "المنزل", "العمل"
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Drivers
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Delivery Zones
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS delivery_zones (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  fee INTEGER NOT NULL DEFAULT 0, -- piasters
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Tables (Dine-in)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS tables (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  zone TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'occupied')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Shifts
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT,
  opening_cash INTEGER NOT NULL DEFAULT 0, -- piasters
  counted_cash INTEGER, -- piasters, set at close
  expected_cash INTEGER, -- piasters, calculated at close
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_shifts_user ON shifts(user_id);
CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status);

-- -----------------------------------------------------------
-- Cash Movements (within a shift)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  type TEXT NOT NULL CHECK (type IN ('in', 'out')),
  amount INTEGER NOT NULL, -- piasters
  reason TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Orders
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  branch_id TEXT DEFAULT 'main',
  daily_number INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'pos' CHECK (source IN ('pos', 'website', 'whatsapp')),
  type TEXT NOT NULL CHECK (type IN ('dine_in', 'takeaway', 'delivery')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'held', 'voided', 'refunded', 'partially_refunded')),
  kitchen_status TEXT NOT NULL DEFAULT 'new' CHECK (kitchen_status IN ('new', 'preparing', 'ready', 'delivered')),
  table_id TEXT REFERENCES tables(id),
  customer_id TEXT REFERENCES customers(id),
  driver_id TEXT REFERENCES drivers(id),
  delivery_address TEXT,
  delivery_area TEXT,
  delivery_fee INTEGER NOT NULL DEFAULT 0, -- piasters
  subtotal INTEGER NOT NULL DEFAULT 0, -- piasters
  discount_type TEXT CHECK (discount_type IN ('percent', 'fixed')),
  discount_value REAL, -- percent value or fixed piasters
  discount_amount INTEGER NOT NULL DEFAULT 0, -- calculated piasters
  discount_reason TEXT,
  service_charge INTEGER NOT NULL DEFAULT 0, -- piasters
  tax INTEGER NOT NULL DEFAULT 0, -- piasters
  total INTEGER NOT NULL DEFAULT 0, -- piasters
  note TEXT,
  shift_id TEXT REFERENCES shifts(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  external_ref TEXT, -- for future online orders
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT,
  voided_at TEXT,
  void_reason TEXT,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_daily ON orders(daily_number, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders(shift_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(created_at);

-- -----------------------------------------------------------
-- Order Lines (snapshots of items at time of sale)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  item_id TEXT REFERENCES items(id),
  variant_id TEXT REFERENCES item_variants(id),
  name_snapshot TEXT NOT NULL, -- item name at time of order
  variant_name_snapshot TEXT, -- variant name at time of order
  unit_price_snapshot INTEGER NOT NULL, -- piasters at time of order
  qty INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  line_total INTEGER NOT NULL, -- piasters: unit_price * qty + modifiers
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_lines_order ON order_lines(order_id);

-- -----------------------------------------------------------
-- Order Line Modifiers (snapshots)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_line_modifiers (
  id TEXT PRIMARY KEY,
  order_line_id TEXT NOT NULL REFERENCES order_lines(id),
  option_id TEXT REFERENCES modifier_options(id),
  name_snapshot TEXT NOT NULL,
  price_delta_snapshot INTEGER NOT NULL DEFAULT 0 -- piasters
);

CREATE INDEX IF NOT EXISTS idx_olm_line ON order_line_modifiers(order_line_id);

-- -----------------------------------------------------------
-- Payments
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'wallet')),
  amount INTEGER NOT NULL, -- piasters
  received INTEGER NOT NULL DEFAULT 0, -- piasters (for cash: what the customer gave)
  change_amount INTEGER NOT NULL DEFAULT 0, -- piasters
  shift_id TEXT REFERENCES shifts(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);

-- -----------------------------------------------------------
-- Refunds
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  amount INTEGER NOT NULL, -- piasters
  reason TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  lines_json TEXT, -- JSON array of refunded line details
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Audit Log
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_date ON audit_log(created_at);

-- -----------------------------------------------------------
-- Print Jobs (retry queue)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS print_jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('receipt', 'kitchen', 'delivery_slip', 'shift_report', 'test')),
  order_id TEXT REFERENCES orders(id),
  data_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printing', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Sync Outbox (created now, unused in Phase 1)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS sync_outbox (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  payload_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT
);

-- -----------------------------------------------------------
-- Stock: Suppliers (must be before materials for FK)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  balance INTEGER NOT NULL DEFAULT 0, -- piasters owed
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Stock: Material Categories
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS material_categories (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Stock: Materials
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  category_id TEXT REFERENCES material_categories(id),
  type TEXT NOT NULL DEFAULT 'raw' CHECK (type IN ('raw', 'semi', 'packaging', 'resale')),
  stock_unit TEXT NOT NULL DEFAULT 'g', -- base unit: g, ml, piece
  purchase_unit TEXT, -- e.g., 'bag', 'carton'
  purchase_factor REAL NOT NULL DEFAULT 1, -- 1 purchase_unit = X stock_units
  min_level REAL NOT NULL DEFAULT 0,
  current_qty REAL NOT NULL DEFAULT 0, -- cached, derived from movements
  avg_cost INTEGER NOT NULL DEFAULT 0, -- piasters per base unit
  last_cost INTEGER NOT NULL DEFAULT 0, -- piasters per base unit
  supplier_id TEXT REFERENCES suppliers(id),
  expiry_tracking INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Stock: Recipes
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY,
  item_id TEXT REFERENCES items(id),
  variant_id TEXT REFERENCES item_variants(id),
  modifier_option_id TEXT REFERENCES modifier_options(id),
  order_type TEXT, -- null = all types, or 'delivery' for packaging
  name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recipe_lines (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id),
  material_id TEXT NOT NULL REFERENCES materials(id),
  qty REAL NOT NULL, -- in material's base stock unit
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Stock: Production Batches
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS production_batches (
  id TEXT PRIMARY KEY,
  output_material_id TEXT NOT NULL REFERENCES materials(id),
  output_qty REAL NOT NULL,
  waste_qty REAL NOT NULL DEFAULT 0,
  notes TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS production_lines (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES production_batches(id),
  material_id TEXT NOT NULL REFERENCES materials(id),
  qty REAL NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0 -- piasters per unit at time of production
);

-- -----------------------------------------------------------
-- Stock: Movements (append-only ledger)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  material_id TEXT NOT NULL REFERENCES materials(id),
  type TEXT NOT NULL CHECK (type IN ('purchase', 'sale', 'production_in', 'production_out', 'waste', 'adjustment', 'staff_meal', 'return_supplier')),
  qty REAL NOT NULL, -- positive for in, negative for out
  unit_cost INTEGER NOT NULL DEFAULT 0, -- piasters per base unit
  ref_type TEXT, -- 'order', 'purchase', 'production', 'stocktake', etc.
  ref_id TEXT,
  reason TEXT,
  user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_stock_mov_material ON stock_movements(material_id);
CREATE INDEX IF NOT EXISTS idx_stock_mov_type ON stock_movements(type);
CREATE INDEX IF NOT EXISTS idx_stock_mov_date ON stock_movements(created_at);

-- -----------------------------------------------------------
-- Stock: Purchases
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  supplier_id TEXT REFERENCES suppliers(id),
  date TEXT NOT NULL DEFAULT (date('now')),
  total INTEGER NOT NULL DEFAULT 0, -- piasters
  paid INTEGER NOT NULL DEFAULT 0, -- piasters
  payment_source TEXT, -- 'drawer', 'safe', 'bank', 'wallet', 'credit'
  invoice_photo TEXT,
  notes TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id),
  material_id TEXT NOT NULL REFERENCES materials(id),
  qty REAL NOT NULL,
  unit TEXT NOT NULL,
  unit_price INTEGER NOT NULL, -- piasters per purchase unit
  line_total INTEGER NOT NULL -- piasters
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  amount INTEGER NOT NULL, -- piasters
  payment_source TEXT NOT NULL,
  notes TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Stock: Stocktakes
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS stocktakes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'full' CHECK (type IN ('quick', 'full')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  notes TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stocktake_lines (
  id TEXT PRIMARY KEY,
  stocktake_id TEXT NOT NULL REFERENCES stocktakes(id),
  material_id TEXT NOT NULL REFERENCES materials(id),
  system_qty REAL NOT NULL,
  counted_qty REAL NOT NULL,
  variance_qty REAL NOT NULL, -- counted - system
  variance_value INTEGER NOT NULL DEFAULT 0 -- piasters
);

-- -----------------------------------------------------------
-- Finance: Accounts
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  type TEXT NOT NULL CHECK (type IN ('drawer', 'safe', 'bank', 'wallet')),
  opening_balance INTEGER NOT NULL DEFAULT 0, -- piasters
  current_balance INTEGER NOT NULL DEFAULT 0, -- piasters (cached)
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Finance: Expense Categories
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS expense_categories (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0, -- system categories can't be deleted
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Finance: Account Transactions
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount INTEGER NOT NULL, -- piasters
  category_id TEXT REFERENCES expense_categories(id),
  ref_type TEXT, -- 'order', 'expense', 'purchase', 'transfer', etc.
  ref_id TEXT,
  note TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_acct_trans_account ON account_transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_acct_trans_date ON account_transactions(created_at);

-- -----------------------------------------------------------
-- Finance: Expenses
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL DEFAULT (date('now')),
  category_id TEXT NOT NULL REFERENCES expense_categories(id),
  amount INTEGER NOT NULL, -- piasters
  account_id TEXT NOT NULL REFERENCES accounts(id),
  payee TEXT,
  supplier_id TEXT REFERENCES suppliers(id),
  note TEXT,
  receipt_photo TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Finance: Other Income
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS income_entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL DEFAULT (date('now')),
  category TEXT NOT NULL, -- 'catering', 'scrap', 'capital', 'loan', 'other'
  amount INTEGER NOT NULL, -- piasters
  account_id TEXT NOT NULL REFERENCES accounts(id),
  note TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Finance: Account Transfers
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_transfers (
  id TEXT PRIMARY KEY,
  from_account_id TEXT NOT NULL REFERENCES accounts(id),
  to_account_id TEXT NOT NULL REFERENCES accounts(id),
  amount INTEGER NOT NULL, -- piasters
  reason TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Finance: Recurring Expenses
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS recurring_expenses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES expense_categories(id),
  amount INTEGER NOT NULL, -- piasters
  frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly', 'monthly', 'yearly')),
  due_day INTEGER, -- day of month (1-31) or day of week (0-6)
  account_id TEXT REFERENCES accounts(id),
  active INTEGER NOT NULL DEFAULT 1,
  last_paid_at TEXT,
  next_due_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Finance: Staff Members (lightweight, for salary tracking only)
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT,
  phone TEXT,
  salary INTEGER DEFAULT 0, -- piasters
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- -----------------------------------------------------------
-- Finance: Period Locks
-- -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS period_locks (
  month TEXT PRIMARY KEY, -- 'YYYY-MM'
  locked_by TEXT NOT NULL REFERENCES users(id),
  locked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------------------
-- Insert default settings
-- -----------------------------------------------------------
INSERT OR IGNORE INTO settings (key, value_json) VALUES
  ('restaurant_name', '"عجينة"'),
  ('restaurant_address', '""'),
  ('restaurant_phone', '""'),
  ('tax_number', '""'),
  ('receipt_header', '""'),
  ('receipt_footer', '"شكراً لزيارتكم 🙏"'),
  ('tax_enabled', 'false'),
  ('tax_percent', '14'),
  ('tax_inclusive', 'false'),
  ('service_charge_enabled', 'false'),
  ('service_charge_percent', '12'),
  ('service_charge_dine_in_only', 'true'),
  ('default_delivery_fee', '0'),
  ('rounding_rule', '"none"'),
  ('currency_code', '"EGP"'),
  ('currency_symbol', '"ج.م"'),
  ('receipt_digits', '"western"'),
  ('language', '"ar"'),
  ('idle_lock_minutes', '10'),
  ('sound_enabled', 'true'),
  ('auto_backup_enabled', 'true'),
  ('backup_folder', '""'),
  ('backup_keep_count', '30'),
  ('receipt_printer_name', '""'),
  ('kitchen_printer_name', '""'),
  ('printer_paper_width', '80'),
  ('auto_print_receipt', 'true'),
  ('auto_print_kitchen', 'true'),
  ('kitchen_copies', '1'),
  ('cash_drawer_enabled', 'false'),
  ('inventory_enabled', 'true'),
  ('allow_negative_stock', 'true'),
  ('deduct_stock_on', '"payment"'),
  ('local_api_enabled', 'false'),
  ('setup_complete', 'false'),
  ('max_drawer_expense', '50000'),
  ('branch_id', '"main"');

-- -----------------------------------------------------------
-- Insert default expense categories
-- -----------------------------------------------------------
INSERT OR IGNORE INTO expense_categories (id, name_ar, name_en, sort_order, is_system) VALUES
  ('exp_materials', 'مواد خام ومستلزمات', 'Raw Materials & Supplies', 1, 1),
  ('exp_salaries', 'رواتب وأجور', 'Salaries & Wages', 2, 1),
  ('exp_advances', 'سلف', 'Salary Advances', 3, 1),
  ('exp_rent', 'إيجار', 'Rent', 4, 1),
  ('exp_utilities', 'كهرباء / مياه / غاز', 'Utilities', 5, 1),
  ('exp_internet', 'إنترنت وهاتف', 'Internet & Phone', 6, 1),
  ('exp_maintenance', 'صيانة', 'Maintenance', 7, 1),
  ('exp_marketing', 'تسويق', 'Marketing', 8, 1),
  ('exp_delivery', 'توصيل ووقود', 'Delivery & Fuel', 9, 1),
  ('exp_packaging', 'تعبئة وتغليف', 'Packaging', 10, 1),
  ('exp_cleaning', 'نظافة', 'Cleaning', 11, 1),
  ('exp_taxes', 'ضرائب ورسوم', 'Taxes & Fees', 12, 1),
  ('exp_owner', 'سحب المالك', 'Owner Withdrawals', 13, 1),
  ('exp_misc', 'متنوع', 'Miscellaneous', 14, 1);

-- -----------------------------------------------------------
-- Insert default accounts
-- -----------------------------------------------------------
INSERT OR IGNORE INTO accounts (id, name_ar, name_en, type, opening_balance) VALUES
  ('acct_drawer', 'درج الكاشير', 'Cash Drawer', 'drawer', 0),
  ('acct_safe', 'الخزنة', 'Safe', 'safe', 0),
  ('acct_bank', 'البنك', 'Bank', 'bank', 0),
  ('acct_wallet', 'المحفظة / انستاباي', 'Wallet / InstaPay', 'wallet', 0);

-- -----------------------------------------------------------
-- Insert default material categories
-- -----------------------------------------------------------
INSERT OR IGNORE INTO material_categories (id, name_ar, sort_order) VALUES
  ('mcat_flour', 'دقيق وعجين', 1),
  ('mcat_cheese', 'جبن', 2),
  ('mcat_meat', 'لحوم', 3),
  ('mcat_veg', 'خضار', 4),
  ('mcat_oil', 'زيوت', 5),
  ('mcat_packaging', 'تعبئة وتغليف', 6),
  ('mcat_drinks', 'مشروبات', 7),
  ('mcat_cleaning', 'منظفات', 8),
  ('mcat_other', 'أخرى', 9);
