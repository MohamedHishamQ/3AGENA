-- requires: foreign_keys_off
-- Migration 012 - Phase 4: Rebuild users table to add 'partner' role
-- Version: 012

CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier', 'partner')),
  pin_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  max_discount_percent REAL NOT NULL DEFAULT 10,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

INSERT INTO users_new (id, name, role, pin_hash, active, max_discount_percent, created_at, updated_at, deleted_at)
SELECT id, name, role, pin_hash, active, max_discount_percent, created_at, updated_at, deleted_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
