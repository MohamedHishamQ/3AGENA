-- Migration 006 - Phase 1.1: Blind Count & Denomination Tracking
-- Additive migration: adds shift_cash_counts table and handover/reopen columns on shifts.
-- Version: 006

CREATE TABLE IF NOT EXISTS shift_cash_counts (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'closing')),
  denomination_piasters INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id TEXT NOT NULL REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_shift_cash_counts_shift ON shift_cash_counts(shift_id, kind);

ALTER TABLE shifts ADD COLUMN opening_counted_total INTEGER;
ALTER TABLE shifts ADD COLUMN closing_counted_total INTEGER;
ALTER TABLE shifts ADD COLUMN handover_difference INTEGER;
ALTER TABLE shifts ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0;
