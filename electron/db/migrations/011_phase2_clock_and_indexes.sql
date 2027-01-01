-- Migration 011 - Phase 2.3 & 2.4: app_state for clock tamper detection + supporting indexes
-- Version: 011

CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value_json TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at, id);
CREATE INDEX IF NOT EXISTS idx_shifts_opened_at ON shifts(opened_at, id);
CREATE INDEX IF NOT EXISTS idx_expenses_created_at ON expenses(created_at, id);
CREATE INDEX IF NOT EXISTS idx_payments_shift_method ON payments(shift_id, method);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
