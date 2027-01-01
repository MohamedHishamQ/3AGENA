-- Migration 013 - Phase 4: Partner ledger, settlements, and orders partner columns
-- Version: 013

CREATE TABLE IF NOT EXISTS partner_transactions (
  id TEXT PRIMARY KEY,
  partner_user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('withdrawal', 'items', 'expense', 'settlement', 'reversal')),
  amount INTEGER NOT NULL CHECK (amount > 0), -- piasters, always positive
  order_id TEXT REFERENCES orders(id),
  expense_id TEXT REFERENCES expenses(id),
  cash_movement_id TEXT REFERENCES cash_movements(id),
  shift_id TEXT REFERENCES shifts(id),
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  reversal_of TEXT REFERENCES partner_transactions(id),
  created_at TEXT NOT NULL,
  device_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_partner_tx_partner ON partner_transactions(partner_user_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS partner_tx_no_update BEFORE UPDATE ON partner_transactions
BEGIN
  SELECT RAISE(ABORT, 'حركات الشريك غير قابلة للتعديل — استخدم حركة عكسية');
END;

CREATE TRIGGER IF NOT EXISTS partner_tx_no_delete BEFORE DELETE ON partner_transactions
BEGIN
  SELECT RAISE(ABORT, 'حركات الشريك غير قابلة للحذف — استخدم حركة عكسية');
END;

CREATE TABLE IF NOT EXISTS partner_settlements (
  id TEXT PRIMARY KEY,
  partner_user_id TEXT NOT NULL REFERENCES users(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_cash INTEGER NOT NULL,
  total_items INTEGER NOT NULL,
  total_expenses INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  signed_name TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  approved_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

ALTER TABLE orders ADD COLUMN on_partner_account INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN partner_user_id TEXT REFERENCES users(id);
