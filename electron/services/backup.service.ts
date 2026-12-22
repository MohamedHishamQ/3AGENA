/**
 * Agina POS - Database Backup & Restore Service (SOP Section 13)
 * 
 * Provides atomic SQLite backups via VACUUM INTO, backup listing,
 * pre-restore integrity checks via PRAGMA integrity_check,
 * and automatic retention management.
 */

import path from 'path';
import fs from 'fs';
import Database from 'better-sqlite3';
import { getDb, closeDatabase, initDatabase } from '../db/connection';
import { logger } from './logger';
import { SettingsService } from './settings.service';

export interface BackupInfo {
  filename: string;
  fullPath: string;
  sizeBytes: number;
  sizeFormatted: string;
  createdAt: string;
}

export interface IntegrityCheckResult {
  valid: boolean;
  tablesCount: number;
  version: number;
  error?: string;
}

export class BackupService {
  private settingsService: SettingsService;
  private defaultBackupDir: string;

  constructor(defaultBackupDir?: string) {
    this.settingsService = new SettingsService();
    this.defaultBackupDir = defaultBackupDir || path.join(process.env.APPDATA || process.cwd(), 'agina-pos', 'backups');
  }

  /**
   * Resolve current backup directory (from settings or fallback)
   */
  getBackupDirectory(): string {
    const configured = this.settingsService.get('backup_folder') as string | undefined;
    const dir = configured && configured.trim() !== '' ? configured : this.defaultBackupDir;
    if (!fs.existsSync(dir)) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (err) {
        logger.warn(`Could not create configured backup dir ${dir}, falling back to default`);
        if (!fs.existsSync(this.defaultBackupDir)) {
          fs.mkdirSync(this.defaultBackupDir, { recursive: true });
        }
        return this.defaultBackupDir;
      }
    }
    return dir;
  }

  /**
   * Create an atomic online backup using SQLite VACUUM INTO
   */
  createBackup(customDestinationDir?: string): { success: boolean; filePath: string; sizeBytes: number } {
    const db = getDb();
    const backupDir = customDestinationDir || this.getBackupDirectory();

    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `agina-backup-${timestamp}.db`;
    const targetPath = path.join(backupDir, filename);

    try {
      // SQLite VACUUM INTO creates a clean, consistent snapshot even with active WAL
      db.prepare(`VACUUM INTO ?`).run(targetPath);

      const stats = fs.statSync(targetPath);
      logger.info(`Backup created successfully: ${targetPath} (${stats.size} bytes)`);

      // Prune older backups according to retention setting
      const keepCount = (this.settingsService.get('backup_keep_count') as number) || 30;
      this.pruneOldBackups(backupDir, keepCount);

      return {
        success: true,
        filePath: targetPath,
        sizeBytes: stats.size,
      };
    } catch (err: any) {
      logger.error('Failed to create backup:', err);
      throw new Error(`فشل إنشاء النسخة الاحتياطية: ${err.message}`);
    }
  }

  /**
   * List all backup files in the backup directory
   */
  listBackups(targetDir?: string): BackupInfo[] {
    const backupDir = targetDir || this.getBackupDirectory();
    if (!fs.existsSync(backupDir)) return [];

    const files = fs.readdirSync(backupDir);
    const backups: BackupInfo[] = [];

    for (const file of files) {
      if (!file.endsWith('.db') || !file.startsWith('agina-backup')) continue;
      const fullPath = path.join(backupDir, file);
      try {
        const stats = fs.statSync(fullPath);
        const kb = (stats.size / 1024).toFixed(1);
        backups.push({
          filename: file,
          fullPath,
          sizeBytes: stats.size,
          sizeFormatted: `${kb} KB`,
          createdAt: stats.mtime.toISOString(),
        });
      } catch {
        // Skip unreadable files
      }
    }

    return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Verify backup database integrity
   */
  verifyIntegrity(backupFilePath: string): IntegrityCheckResult {
    if (!fs.existsSync(backupFilePath)) {
      return { valid: false, tablesCount: 0, version: 0, error: 'الملف غير موجود' };
    }

    let tempDb: Database.Database | null = null;
    try {
      tempDb = new Database(backupFilePath, { readonly: true });
      const integrity = tempDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
      const isOk = Array.isArray(integrity) && integrity.length > 0 && integrity[0].integrity_check === 'ok';

      if (!isOk) {
        return { valid: false, tablesCount: 0, version: 0, error: 'فحص تكامل قاعدة البيانات أظهر أخطاء' };
      }

      const tablesCountRow = tempDb.prepare(
        "SELECT count(*) as count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      ).get() as { count: number };

      const versionRow = tempDb.prepare(
        "SELECT COALESCE(MAX(version), 0) as version FROM migrations"
      ).get() as { version: number };

      return {
        valid: true,
        tablesCount: tablesCountRow.count,
        version: versionRow.version,
      };
    } catch (err: any) {
      logger.error(`Backup integrity check failed for ${backupFilePath}:`, err);
      return { valid: false, tablesCount: 0, version: 0, error: err.message };
    } finally {
      if (tempDb) {
        try {
          tempDb.close();
        } catch {}
      }
    }
  }

  /**
   * Restore a backup file
   */
  restoreBackup(backupFilePath: string, currentLiveDbPath: string): { success: boolean } {
    // 1. Verify integrity before attempting restore
    const check = this.verifyIntegrity(backupFilePath);
    if (!check.valid) {
      throw new Error(`النسخة الاحتياطية غير صالحة للاستعادة: ${check.error}`);
    }

    // 2. Create safety pre-restore copy of the live database
    const safetyDir = this.getBackupDirectory();
    const safetyPath = path.join(safetyDir, `agina-safety-pre-restore-${Date.now()}.db`);
    try {
      getDb().prepare('VACUUM INTO ?').run(safetyPath);
      logger.info(`Safety copy created at ${safetyPath}`);
    } catch (err) {
      logger.warn('Could not create pre-restore safety copy via VACUUM INTO, continuing:', err);
    }

    // 3. Close live connection
    closeDatabase();

    // 4. Overwrite live DB with backup file
    try {
      fs.copyFileSync(backupFilePath, currentLiveDbPath);

      // Remove stale WAL and SHM files
      const walPath = `${currentLiveDbPath}-wal`;
      const shmPath = `${currentLiveDbPath}-shm`;
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

      // 5. Reopen connection
      initDatabase(currentLiveDbPath);
      logger.info(`Database successfully restored from ${backupFilePath}`);

      return { success: true };
    } catch (err: any) {
      logger.error('Failed to restore backup file:', err);
      // Attempt to reopen database anyway
      try {
        initDatabase(currentLiveDbPath);
      } catch {}
      throw new Error(`فشل استعادة قاعدة البيانات: ${err.message}`);
    }
  }

  /**
   * Remove backups exceeding retention count
   */
  private pruneOldBackups(backupDir: string, keepCount: number): void {
    try {
      const backups = this.listBackups(backupDir);
      if (backups.length <= keepCount) return;

      const toDelete = backups.slice(keepCount);
      for (const b of toDelete) {
        if (fs.existsSync(b.fullPath)) {
          fs.unlinkSync(b.fullPath);
          logger.info(`Pruned old backup: ${b.filename}`);
        }
      }
    } catch (err) {
      logger.warn('Failed to prune old backups:', err);
    }
  }
}
