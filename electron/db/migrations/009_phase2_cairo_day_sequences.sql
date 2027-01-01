-- Migration 009 - Phase 2.1: Cairo day_key, invoice_sequences, and supporting indexes
-- Backfill of day_key & invoice_sequences is performed in JS inside migrations.ts using Africa/Cairo.
-- Version: 009

ALTER TABLE orders ADD COLUMN day_key TEXT;

CREATE TABLE IF NOT EXISTS invoice_sequences (
  day_key TEXT PRIMARY KEY,
  next_number INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_day_key ON orders(day_key, daily_number);
