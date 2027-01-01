-- Migration 007 - Phase 1.3: Rebuild print_jobs with new document types
-- SQLite cannot ALTER a CHECK constraint, so the table is rebuilt (same pattern as 003_phase_e.sql).
-- Version: 007

CREATE TABLE print_jobs_new (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN (
    'receipt', 'kitchen', 'delivery_slip', 'shift_report', 'test',
    'drawer_slip', 'expense_voucher', 'safe_drop_slip',
    'cancel_slip', 'edit_slip', 'partner_statement', 'courier_report'
  )),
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
