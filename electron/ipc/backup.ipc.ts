/**
 * Agina POS - Backup & Restore IPC Handlers
 */

import { ipcMain, dialog, app } from 'electron';
import path from 'path';
import { BackupService } from '../services/backup.service';
import { logger } from '../services/logger';
import { requireOwner } from './auth-guard';

export function registerBackupIPC(): void {
  const backupService = new BackupService();

  const getLiveDbPath = () => {
    return path.join(app.getPath('userData'), 'agina-pos.db');
  };

  ipcMain.handle('backup:create', (_event, customDir?: string) => {
    requireOwner();
    try {
      return backupService.createBackup(customDir);
    } catch (err: any) {
      logger.error('backup:create failed:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('backup:list', (_event, targetDir?: string) => {
    requireOwner();
    try {
      return backupService.listBackups(targetDir);
    } catch (err: any) {
      logger.error('backup:list failed:', err);
      return [];
    }
  });

  ipcMain.handle('backup:verify', (_event, filePath: string) => {
    requireOwner();
    try {
      return backupService.verifyIntegrity(filePath);
    } catch (err: any) {
      logger.error('backup:verify failed:', err);
      return { valid: false, tablesCount: 0, version: 0, error: err.message };
    }
  });

  ipcMain.handle('backup:restore', (_event, backupFilePath: string) => {
    requireOwner();
    try {
      const livePath = getLiveDbPath();
      return backupService.restoreBackup(backupFilePath, livePath);
    } catch (err: any) {
      logger.error('backup:restore failed:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('backup:selectDirectory', async () => {
    requireOwner();
    const { filePaths, canceled } = await dialog.showOpenDialog({
      title: 'اختر مجلد حفظ النسخ الاحتياطية',
      properties: ['openDirectory', 'createDirectory'],
    });

    if (canceled || filePaths.length === 0) {
      return null;
    }
    return filePaths[0];
  });

  ipcMain.handle('backup:selectFile', async () => {
    requireOwner();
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
