import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { SettingsService } from '../electron/services/settings.service';
import { BackupService } from '../electron/services/backup.service';

describe('Phase H: Settings, Backup & System Configuration', () => {
  let testDbPath: string;
  let testBackupDir: string;
  let settingsService: SettingsService;
  let backupService: BackupService;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-h-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    testBackupDir = path.join(os.tmpdir(), `agina-test-h-backups-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(testBackupDir, { recursive: true });

    initDatabase(testDbPath);
    runMigrations();

    settingsService = new SettingsService();
    backupService = new BackupService(testBackupDir);
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      const wal = `${testDbPath}-wal`;
      const shm = `${testDbPath}-shm`;
      if (fs.existsSync(wal)) fs.unlinkSync(wal);
      if (fs.existsSync(shm)) fs.unlinkSync(shm);
      if (fs.existsSync(testBackupDir)) {
        fs.rmSync(testBackupDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup error on windows
    }
  });

  describe('Settings Storage & Defaults', () => {
    it('reads initial default restaurant settings from migration 001', () => {
      const name = settingsService.get('restaurant_name');
      expect(name).toBe('عجينة');

      const footer = settingsService.get('receipt_footer');
      expect(footer).toContain('شكراً لزيارتكم');

      const taxPercent = settingsService.get('tax_percent');
      expect(Number(taxPercent)).toBe(14);
    });

    it('persists and updates key-value settings cleanly', () => {
      settingsService.set('tax_enabled', true);
      expect(settingsService.get('tax_enabled')).toBe(true);

      settingsService.set('receipt_printer_name', 'EPSON TM-T20III');
      expect(settingsService.get('receipt_printer_name')).toBe('EPSON TM-T20III');

      settingsService.set('custom_json_obj', { branch: 'Maadi', active: 1 });
      expect(settingsService.get('custom_json_obj')).toEqual({ branch: 'Maadi', active: 1 });
    });

    it('retrieves all settings as an object map', () => {
      const all = settingsService.getAll();
      expect(all.restaurant_name).toBe('عجينة');
      expect(Number(all.tax_percent)).toBe(14);
    });
  });

  describe('Database Backup & Restore (Section 13)', () => {
    it('creates an atomic SQLite backup via VACUUM INTO', () => {
      const res = backupService.createBackup(testBackupDir);
      expect(res.success).toBe(true);
      expect(fs.existsSync(res.filePath)).toBe(true);
      expect(res.sizeBytes).toBeGreaterThan(0);
    });

    it('lists existing backup files sorted by creation date', () => {
      backupService.createBackup(testBackupDir);
      const list = backupService.listBackups(testBackupDir);

      expect(list.length).toBe(1);
      expect(list[0].filename).toContain('agina-backup');
      expect(list[0].sizeBytes).toBeGreaterThan(0);
      expect(list[0].sizeFormatted).toContain('KB');
    });

    it('verifies integrity of backup database using PRAGMA integrity_check', () => {
      const res = backupService.createBackup(testBackupDir);
      const check = backupService.verifyIntegrity(res.filePath);

      expect(check.valid).toBe(true);
      expect(check.tablesCount).toBeGreaterThanOrEqual(15);
      expect(check.version).toBeGreaterThanOrEqual(1);
    });

    it('rejects corrupt or invalid backup files during integrity check', () => {
      const fakePath = path.join(testBackupDir, 'corrupt.db');
      fs.writeFileSync(fakePath, 'not a valid sqlite database header');

      const check = backupService.verifyIntegrity(fakePath);
      expect(check.valid).toBe(false);
      expect(check.error).toBeDefined();
    });

    it('restores backup database cleanly and safely', () => {
      // 1. Set a setting
      settingsService.set('restaurant_name', 'عجينة فرع المعادي');
      expect(settingsService.get('restaurant_name')).toBe('عجينة فرع المعادي');

      // 2. Create backup with this setting
      const res = backupService.createBackup(testBackupDir);

      // 3. Mutate live setting
      settingsService.set('restaurant_name', 'مطعم آخر تماماً');
      expect(settingsService.get('restaurant_name')).toBe('مطعم آخر تماماً');

      // 4. Restore the backup
      const restoreRes = backupService.restoreBackup(res.filePath, testDbPath);
      expect(restoreRes.success).toBe(true);

      // 5. Verify restored state
      const reloadedName = settingsService.get('restaurant_name');
      expect(reloadedName).toBe('عجينة فرع المعادي');
    });
  });
});
