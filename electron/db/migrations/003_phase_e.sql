-- Migration 003 - Phase E: printing
-- Adds 'test' to the print_jobs.type CHECK constraint.
-- SQLite cannot ALTER a CHECK constraint, so the table is rebuilt.
-- Version: 003

CREATE TABLE print_jobs_new (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('receipt', 'kitchen', 'delivery_slip', 'shift_report', 'test')),
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  data_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printing', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO print_jobs_new (id, type, order_id, data_json, status, attempts, last_error, created_at, updated_at)
SELECT id, type, order_id, data_json, status, attempts, last_error, created_at, updated_at FROM print_jobs;

DROP TABLE print_jobs;
ALTER TABLE print_jobs_new RENAME TO print_jobs;

CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_print_jobs_order ON print_jobs(order_id);
