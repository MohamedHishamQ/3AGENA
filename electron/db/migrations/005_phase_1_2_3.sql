-- ============================================================
-- Migration 005: Phases 1, 2, 3 (Cumulative & Non-Destructive)
-- Preserves all existing data untouched. Adds nullable/defaulted
-- columns and partial unique idempotency indexes only.
-- ============================================================

-- Phase 1: Attach refunds to the shift in which they are recorded
-- so refunding a closed-shift order never mutates closed shift totals.
ALTER TABLE refunds ADD COLUMN shift_id TEXT REFERENCES shifts(id);
CREATE INDEX IF NOT EXISTS idx_refunds_shift ON refunds(shift_id);

-- Phase 1 & 2: Track order idempotency, held timestamp, stock deduction,
-- kitchen print flag, payment collection difference, and original shift.
ALTER TABLE orders ADD COLUMN idempotency_key TEXT;
ALTER TABLE orders ADD COLUMN held_at TEXT;
ALTER TABLE orders ADD COLUMN stock_deducted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN kitchen_printed_at TEXT;
ALTER TABLE orders ADD COLUMN payment_difference INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN collected_amount INTEGER;
ALTER TABLE orders ADD COLUMN created_shift_id TEXT REFERENCES shifts(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency
  ON orders(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_paid_at ON orders(paid_at);

-- Phase 1 & 2: Payment idempotency and type ('order' | 'difference')
ALTER TABLE payments ADD COLUMN idempotency_key TEXT;
ALTER TABLE payments ADD COLUMN payment_type TEXT NOT NULL DEFAULT 'order';

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency
  ON payments(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Phase 3: Support multiple phone numbers per customer (JSON array)
ALTER TABLE customers ADD COLUMN extra_phones TEXT;
