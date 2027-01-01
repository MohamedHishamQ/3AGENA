import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error ESM script without .d.ts
import { backupBeforePhase } from '../scripts/backup-before-phase.mjs';

describe('Phase 0: backup-before-phase.mjs', () => {
  let tmpRoot: string;
  let dbDir: string;
  let backupsDir: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-backup-test-'));
    dbDir = path.join(tmpRoot, 'userData');
    backupsDir = path.join(tmpRoot, 'backups');
    fs.mkdirSync(dbDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('copies all 3 SQLite files (db, -wal, -shm) into backups/pre-phase-XX-<timestamp>/', () => {
    fs.writeFileSync(path.join(dbDir, 'agina-pos.db'), 'main-db');
    fs.writeFileSync(path.join(dbDir, 'agina-pos.db-wal'), 'wal-data');
    fs.writeFileSync(path.join(dbDir, 'agina-pos.db-shm'), 'shm-data');

    const res = backupBeforePhase({
      phase: '00',
      dbDir,
      backupsDir,
      timestamp: '2027-01-01T00-00-00-000Z',
    });

    expect(res.targetDir).toBe(path.join(backupsDir, 'pre-phase-00-2027-01-01T00-00-00-000Z'));
    expect(res.files).toHaveLength(3);
    expect(fs.readFileSync(path.join(res.targetDir, 'agina-pos.db'), 'utf8')).toBe('main-db');
    expect(fs.readFileSync(path.join(res.targetDir, 'agina-pos.db-wal'), 'utf8')).toBe('wal-data');
    expect(fs.readFileSync(path.join(res.targetDir, 'agina-pos.db-shm'), 'utf8')).toBe('shm-data');
  });

  it('throws loudly if -wal file is missing', () => {
    fs.writeFileSync(path.join(dbDir, 'agina-pos.db'), 'main-db');
    fs.writeFileSync(path.join(dbDir, 'agina-pos.db-shm'), 'shm-data');

    expect(() =>
      backupBeforePhase({
        phase: '01',
        dbDir,
        backupsDir,
      })
    ).toThrow(/agina-pos\.db-wal/);
  });
});
