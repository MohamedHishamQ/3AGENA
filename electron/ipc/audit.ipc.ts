/**
 * Agina POS - Audit IPC Handlers
 */

import { ipcMain } from 'electron';
import { AuditService } from '../services/audit.service';
import { requireManagerOrOwner } from './auth-guard';

export function registerAuditHandlers(): void {
  const auditService = new AuditService();

  ipcMain.handle('audit:list', (_event, limit: number) => {
    requireManagerOrOwner();
    return auditService.getRecent(limit);
  });
}
