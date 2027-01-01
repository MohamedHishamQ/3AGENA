/**
 * Agina POS - Backup & Restore IPC Handlers
 */

import { dialog, app } from 'electron';
import path from 'path';
import { BackupService } from '../services/backup.service';
import { logger } from '../services/logger';
import { guardedHandle } from './permissions';

export function registerBackupIPC(): void {
  const backupService = new BackupService();

  const getLiveDbPath = () => {
    return path.join(app.getPath('userData'), 'agina-pos.db');
  };

  guardedHandle('backup:create', (_event, customDir?: string) => {
    try {
      return backupService.createBackup(customDir);
    } catch (err: any) {
      logger.error('backup:create failed:', err);
      return { success: false, error: err.message };
    }
  });

  guardedHandle('backup:list', (_event, targetDir?: string) => {
    try {
      return backupService.listBackups(targetDir);
    } catch (err: any) {
      logger.error('backup:list failed:', err);
      return [];
    }
  });

  guardedHandle('backup:verify', (_event, filePath: string) => {
    try {
      return backupService.verifyIntegrity(filePath);
    } catch (err: any) {
      logger.error('backup:verify failed:', err);
      return { valid: false, tablesCount: 0, version: 0, error: err.message };
    }
  });

  guardedHandle('backup:restore', (_event, backupFilePath: string) => {
    try {
      const livePath = getLiveDbPath();
      return backupService.restoreBackup(backupFilePath, livePath);
    } catch (err: any) {
      logger.error('backup:restore failed:', err);
      return { success: false, error: err.message };
    }
  });

  guardedHandle('backup:selectDirectory', async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'اختر مجلد حفظ النسخ الاحتياطية',
      properties: ['openDirectory', 'createDirectory'],
    });

    if (canceled || filePaths.length === 0) {
      return null;
    }
    return filePaths[0];
  });

  guardedHandle('backup:selectFile', async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'اختر ملف النسخة الاحتياطية (.db)',
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }],
      properties: ['openFile'],
    });

    if (canceled || filePaths.length === 0) {
      return null;
    }
    return filePaths[0];
  });
}
