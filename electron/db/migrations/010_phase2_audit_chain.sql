-- Migration 010 - Phase 2.2: Tamper-evident hash-chained audit_log
-- Version: 010

ALTER TABLE audit_log ADD COLUMN seq INTEGER;
ALTER TABLE audit_log ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN row_hash TEXT;
ALTER TABLE audit_log ADD COLUMN device_id TEXT;
ALTER TABLE audit_log ADD COLUMN severity TEXT DEFAULT 'normal';

CREATE INDEX IF NOT EXISTS idx_audit_log_seq ON audit_log(seq);

CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'سجل التدقيق غير قابل للتعديل');
END;

CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'سجل التدقيق غير قابل للحذف');
END;
