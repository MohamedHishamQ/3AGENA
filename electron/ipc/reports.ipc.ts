/**
 * Agina POS - Reports IPC Handlers
 */

import { ipcMain, dialog } from 'electron';
import fs from 'fs';
import { ReportService, ReportFilter } from '../services/report.service';
import { ShiftService } from '../services/shift.service';
import { PrintService } from '../printing/print.service';
import { buildShiftReportData } from '../printing/documents';
import { logger } from '../services/logger';
import { requireManagerOrOwner, requireOwner } from './auth-guard';

export function registerReportsIPC(): void {
  const reportService = new ReportService();
  const shiftService = new ShiftService();
  const printService = new PrintService();

  ipcMain.handle('reports:getSalesSummary', (_event, filter?: ReportFilter) => {
    requireManagerOrOwner();
    return reportService.getSalesSummary(filter);
  });

  ipcMain.handle('reports:getHourlySales', (_event, filter?: ReportFilter) => {
    requireManagerOrOwner();
    return reportService.getHourlySales(filter);
  });

  ipcMain.handle('reports:getTopSellingItems', (_event, filter?: ReportFilter, limit?: number) => {
    requireManagerOrOwner();
    return reportService.getTopSellingItems(filter, limit);
  });

  ipcMain.handle('reports:getSalesByCategory', (_event, filter?: ReportFilter) => {
    requireManagerOrOwner();
    return reportService.getSalesByCategory(filter);
  });

  ipcMain.handle('reports:getCashierPerformance', (_event, filter?: ReportFilter) => {
    requireManagerOrOwner();
    return reportService.getCashierPerformance(filter);
  });

  ipcMain.handle('reports:getShiftHistory', (_event, limit?: number) => {
    requireManagerOrOwner();
    return reportService.getShiftHistory(limit);
  });

  ipcMain.handle('reports:printShiftReport', (_event, shiftId: string) => {
    requireOwner();
    const summary = shiftService.getShiftSummary(shiftId) as unknown as Record<string, unknown>;
    const data = buildShiftReportData(summary);
    return printService.enqueue('shift_report', null, data);
  });

  ipcMain.handle('reports:exportCsv', async (_event, filter?: ReportFilter) => {
    requireManagerOrOwner();
    try {
      const csvData = reportService.exportToCsv(filter);
      const defaultFileName = `agina-report-${new Date().toISOString().slice(0, 10)}.csv`;
      
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'تصدير تقرير المبيعات (CSV / Excel)',
        defaultPath: defaultFileName,
        filters: [{ name: 'CSV File', extensions: ['csv'] }],
      });

      if (canceled || !filePath) {
        return { success: false, canceled: true };
      }

      fs.writeFileSync(filePath, csvData, 'utf8');
      logger.info(`Report exported to: ${filePath}`);
      return { success: true, filePath };
    } catch (err: any) {
      logger.error('Failed to export report CSV:', err);
      return { success: false, error: err.message };
    }
  });
}
