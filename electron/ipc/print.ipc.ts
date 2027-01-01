/**
 * Agina POS - Printing IPC Handlers
 */

import { ipcMain } from 'electron';
import { PrintService } from '../printing/print.service';
import { listPrinters } from '../printing/renderer';
import { buildReceiptDataForOrder, buildShiftReportData } from '../printing/documents';
import { ShiftService } from '../services/shift.service';
import { AuditService } from '../services/audit.service';
import { SessionService } from '../services/session.service';
import { getDb } from '../db/connection';
import { SettingsService } from '../services/settings.service';
import { requireSession, requireManagerOrOwner, requireOwner } from './auth-guard';

/**
 * Open cash drawer without a sale.
 * Requires owner session OR a valid owner approvalToken + mandatory reason (>= 5 chars).
 */
export async function handleOpenCashDrawerNoSale(params: {
  reason: string;
  approvalToken?: string;
  printService?: PrintService;
  shiftService?: ShiftService;
  auditService?: AuditService;
}) {
  const session = requireSession();
  const reason = (params.reason || '').trim();
  if (reason.length < 5) {
    throw new Error('سبب فتح الدرج إجباري (٥ حروف على الأقل)');
  }

  let approverId = session.id;
  let approverName = session.name;

  if (session.role !== 'owner') {
    if (!params.approvalToken) {
      throw new Error('فتح الدرج بدون بيع يحتاج موافقة المالك');
    }
    // Owner-only approval: manager token is NOT sufficient
    const grant = SessionService.consumeApprovalToken(params.approvalToken, ['owner']);
    if (!grant) {
      throw new Error('تصريح المالك غير صالح أو منتهي الصلاحية');
    }
    approverId = grant.approverId;
    approverName = grant.approverName;
  }

  const shiftService = params.shiftService ?? new ShiftService();
  const printService = params.printService ?? new PrintService();
  const auditService = params.auditService ?? new AuditService();
  const db = getDb();

  const currentShift = shiftService.getCurrentShift();
  const shiftId = currentShift?.id ?? null;

  // Trigger hardware drawer pulse; hardware failure never rolls back audit/slip
  try {
    await printService.openCashDrawer();
  } catch {
    // Hardware error logged inside PrintService; operation still audited
  }

  let priorCount = 0;
  if (shiftId) {
    const row = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM audit_log
         WHERE action = 'drawer_no_sale' AND json_extract(details_json, '$.shift_id') = ?`
      )
      .get(shiftId) as { cnt: number };
    priorCount = row?.cnt ?? 0;
  }
  const severity = priorCount >= 3 ? 'high' : 'normal';

  auditService.log(session.id, 'drawer_no_sale', 'cash_drawer', shiftId || session.id, {
    shift_id: shiftId,
    cashier_id: session.id,
    cashier_name: session.name,
    approved_by: approverId,
    approver_name: approverName,
    reason,
    open_count_in_shift: priorCount + 1,
    severity,
  });

  const openedAt = new Date().toISOString();
  try {
    printService.enqueue('drawer_slip', null, {
      opened_at: openedAt,
      cashier_name: session.name,
      approver_name: approverName,
      reason,
    });
  } catch {
    // Print queue failure never rolls back the operation
  }

  return {
    success: true,
    shift_id: shiftId,
    approved_by: approverId,
    severity,
  };
}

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

  ipcMain.handle('print:openCashDrawer', (_e, reason: string, approvalToken?: string) => {
    return handleOpenCashDrawerNoSale({
      reason,
      approvalToken,
      printService,
      shiftService,
    });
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
    requireOwner();
    const summary = shiftService.getShiftSummary(shiftId) as unknown as Record<string, unknown>;
    const data = buildShiftReportData(summary);
    return printService.enqueue('shift_report', null, data);
  });
}
