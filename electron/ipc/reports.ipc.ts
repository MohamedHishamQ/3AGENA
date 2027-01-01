/**
 * Agina POS - Reports IPC Handlers (Owner only via CHANNEL_ROLES)
 */

import { dialog } from 'electron';
import fs from 'fs';
import { ReportService, ReportFilter } from '../services/report.service';
import { ShiftService } from '../services/shift.service';
import { PrintService } from '../printing/print.service';
import { buildShiftReportData } from '../printing/documents';
import { logger } from '../services/logger';
import { guardedHandle } from './permissions';

export function registerReportsIPC(): void {
  const reportService = new ReportService();
  const shiftService = new ShiftService();
  const printService = new PrintService();

  guardedHandle('reports:getSalesSummary', (_event, filter?: ReportFilter) => {
    return reportService.getSalesSummary(filter);
  });

  guardedHandle('reports:getHourlySales', (_event, filter?: ReportFilter) => {
    return reportService.getHourlySales(filter);
  });

  guardedHandle('reports:getTopSellingItems', (_event, filter?: ReportFilter, limit?: number) => {
    return reportService.getTopSellingItems(filter, limit);
  });

  guardedHandle('reports:getSalesByCategory', (_event, filter?: ReportFilter) => {
    return reportService.getSalesByCategory(filter);
  });

  guardedHandle('reports:getCashierPerformance', (_event, filter?: ReportFilter) => {
    return reportService.getCashierPerformance(filter);
  });

  guardedHandle('reports:getShiftHistory', (_event, limit?: number) => {
    return reportService.getShiftHistory(limit);
  });

  guardedHandle('reports:printShiftReport', (_event, shiftId: string) => {
    const summary = shiftService.getShiftSummary(shiftId) as unknown as Record<string, unknown>;
    const data = buildShiftReportData(summary);
    return printService.enqueue('shift_report', null, data);
  });

  guardedHandle('reports:exportCsv', async (_event, filter?: ReportFilter) => {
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
