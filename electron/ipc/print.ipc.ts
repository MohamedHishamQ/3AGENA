/**
 * Agina POS - Printing IPC Handlers
 */

import { ipcMain } from 'electron';
import { PrintService } from '../printing/print.service';
import { listPrinters } from '../printing/renderer';
import { buildReceiptDataForOrder, buildShiftReportData } from '../printing/documents';
import { ShiftService } from '../services/shift.service';
import { getDb } from '../db/connection';
import { SettingsService } from '../services/settings.service';
import { requireSession, requireManagerOrOwner } from './auth-guard';

/** Settings keys that belong to the printing domain */
const PRINT_SETTINGS_KEYS = [
  'receipt_printer',
  'kitchen_printer',
  'paper_width',
  'print_method',
  'auto_print_receipt',
  'auto_print_kitchen',
  'cash_drawer_on_cash',
  'receipt_digits',
];

export function registerPrintHandlers(): void {
  const printService = new PrintService();
  const shiftService = new ShiftService();
  const settings = new SettingsService();

  ipcMain.handle('print:getConfig', () => {
    requireSession();
    return printService.getConfig();
  });

  ipcMain.handle('print:setConfig', (_e, updates: Record<string, unknown>) => {
    requireManagerOrOwner();
    for (const [key, value] of Object.entries(updates || {})) {
      if (PRINT_SETTINGS_KEYS.includes(key)) {
        settings.set(key, value);
      }
    }
    return { success: true };
  });

  ipcMain.handle('print:listPrinters', () => {
    requireSession();
    return listPrinters();
  });

  ipcMain.handle('print:test', () => {
    requireSession();
    return printService.testPrint();
  });

  ipcMain.handle('print:getDiagnostics', (_e, limit?: number) => {
    requireSession();
    return printService.getDiagnostics(limit ?? 15);
  });

  ipcMain.handle('print:clearFailed', () => {
    requireManagerOrOwner();
    return printService.clearFailedJobs();
  });

  ipcMain.handle('print:listJobs', (_e, limit?: number) => {
    requireSession();
    return printService.listJobs(limit ?? 30);
  });

  ipcMain.handle('print:failedCount', () => {
    requireSession();
    return printService.countFailed();
  });

  ipcMain.handle('print:retryJob', async (_e, jobId: string) => {
    requireSession();
    const job = await printService.retryJob(jobId);
    const success = job?.status === 'done';
    return {
      success,
      error: success ? null : job?.last_error ?? 'فشلت إعادة المحاولة',
      errorAr: success ? null : job?.error_ar ?? 'فشلت إعادة المحاولة',
    };
  });

  ipcMain.handle('print:openCashDrawer', () => {
    requireSession();
    return printService.openCashDrawer();
  });

  ipcMain.handle('print:reprintReceipt', (_e, orderId: string) => {
    requireSession();
    const data = buildReceiptDataForOrder(orderId, 'reprint');
    return printService.enqueue('receipt', orderId, data);
  });

  ipcMain.handle('print:reprintLastReceipt', () => {
    requireSession();
    const db = getDb();
    const row = db
      .prepare("SELECT id FROM orders WHERE status = 'paid' ORDER BY paid_at DESC LIMIT 1")
      .get() as { id: string } | undefined;
    if (!row) {
      return null;
    }
    const data = buildReceiptDataForOrder(row.id, 'reprint');
    return printService.enqueue('receipt', row.id, data);
  });

  ipcMain.handle('print:enqueueShiftReport', (_e, shiftId: string) => {
    requireSession();
    const summary = shiftService.getShiftSummary(shiftId) as unknown as Record<string, unknown>;
    const data = buildShiftReportData(summary);
    return printService.enqueue('shift_report', null, data);
  });
}
