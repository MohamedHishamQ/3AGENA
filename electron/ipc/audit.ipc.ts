/**
 * Agina POS - Audit IPC Handlers
 */

import fs from 'fs';
import { dialog } from 'electron';
import { AuditService } from '../services/audit.service';
import { SessionService } from '../services/session.service';
import { cairoDayKey } from '../util/cairo';
import { guardedHandle } from './permissions';

export function registerAuditHandlers(): void {
  const auditService = new AuditService();

  guardedHandle('audit:list', (_event, limit: number) => {
    return auditService.getRecent(limit);
  });

  guardedHandle('audit:verifyChain', () => {
    return auditService.verifyAuditChain();
  });

  guardedHandle('audit:exportCsv', async (_event, limit?: number) => {
    const owner = SessionService.getSession()!;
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
