/**
 * Agina POS - App IPC Handlers
 */

import { ipcMain, app } from 'electron';
import path from 'path';
import { requireManagerOrOwner } from './auth-guard';

export function registerAppHandlers(): void {
  ipcMain.handle('app:getVersion', () => {
    return app.getVersion();
  });

  ipcMain.handle('app:getPlatform', () => {
    return process.platform;
  });

  ipcMain.handle('app:getDbPath', () => {
    requireManagerOrOwner();
    return path.join(app.getPath('userData'), 'agina-pos.db');
  });
}
