/**
 * Agina POS - Audit IPC Handlers
 */

import fs from 'fs';
import { ipcMain, dialog } from 'electron';
import { AuditService } from '../services/audit.service';
import { cairoDayKey } from '../util/cairo';
import { requireManagerOrOwner, requireOwner, requireSession } from './auth-guard';

export function registerAuditHandlers(): void {
  const auditService = new AuditService();

  ipcMain.handle('audit:list', (_event, limit: number) => {
    requireManagerOrOwner();
    return auditService.getRecent(limit);
  });

  ipcMain.handle('audit:verifyChain', () => {
    requireSession();
    return auditService.verifyAuditChain();
  });

  ipcMain.handle('audit:exportCsv', async (_event, limit?: number) => {
    const owner = requireOwner();
    const csvData = auditService.exportToCsv(limit ?? 5000);
    const defaultFileName = `agina-audit-${cairoDayKey()}.csv`;

    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'تصدير سجل التدقيق (CSV)',
      defaultPath: defaultFileName,
      filters: [{ name: 'CSV File', extensions: ['csv'] }],
    });

    if (canceled || !filePath) {
      return { success: false, canceled: true };
    }

    fs.writeFileSync(filePath, csvData, 'utf8');
    auditService.log(owner.id, 'audit_exported', 'audit_log', null, { filePath });
    return { success: true, filePath };
  });
}
