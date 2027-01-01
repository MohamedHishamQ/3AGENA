-- Migration 008 - Phase 1.2: Integer discount columns & approver tracking on orders
-- Version: 008

ALTER TABLE orders ADD COLUMN discount_percent_bp INTEGER;
ALTER TABLE orders ADD COLUMN discount_value_piasters INTEGER;
ALTER TABLE orders ADD COLUMN discount_approved_by TEXT REFERENCES users(id);

UPDATE orders
SET
  discount_percent_bp = CASE
    WHEN discount_type = 'percent' AND discount_value IS NOT NULL THEN CAST(ROUND(discount_value * 100) AS INTEGER)
    ELSE NULL
  END,
  discount_value_piasters = CASE
    WHEN discount_type = 'fixed' AND discount_value IS NOT NULL THEN CAST(ROUND(discount_value) AS INTEGER)
    WHEN discount_amount IS NOT NULL AND discount_amount > 0 THEN discount_amount
    ELSE NULL
  END
WHERE discount_percent_bp IS NULL
  AND discount_value_piasters IS NULL
  AND (discount_type IS NOT NULL OR discount_amount > 0);
