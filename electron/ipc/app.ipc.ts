/**
 * Agina POS - App IPC Handlers
 */

import { ipcMain, app } from 'electron';
import path from 'path';
import { ClockService } from '../services/clock.service';
import { requireManagerOrOwner, requireOwner, requireSession } from './auth-guard';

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

  ipcMain.handle('clock:status', () => {
    requireSession();
    return ClockService.getStatus();
  });

  ipcMain.handle('clock:confirmByOwner', (_event, reason: string) => {
    const owner = requireOwner();
    ClockService.confirmClockByOwner(owner.id, reason);
    return ClockService.getStatus();
  });
}
