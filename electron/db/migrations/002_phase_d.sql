-- ============================================================
-- Migration 002: Phase D (POS & Orders Core)
-- Adds customer contact snapshots on orders so delivery orders
-- keep name/phone even before a customer record is saved.
-- ============================================================

ALTER TABLE orders ADD COLUMN customer_name TEXT;
ALTER TABLE orders ADD COLUMN customer_phone TEXT;
