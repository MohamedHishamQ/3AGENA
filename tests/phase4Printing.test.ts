/**
 * Agina POS - Phase 4 Thermal Printing Tests (X-Printer XP80 / 80mm ESC/POS)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { SettingsService } from '../electron/services/settings.service';
import { UserService } from '../electron/services/user.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';
import { PrintService, translatePrintError } from '../electron/printing/print.service';
import { paperWidthMicrons, computePageHeightMicrons } from '../electron/printing/renderer';
import {
  buildReceiptDataForOrder,
  buildKitchenDataForOrder,
  buildDeliverySlipDataForOrder,
} from '../electron/printing/documents';
import {
  renderReceiptHtml,
  renderKitchenHtml,
  renderDeliverySlipHtml,
  renderTestHtml,
} from '../electron/printing/templates';

describe('Phase 4: Thermal Printing (X-Printer XP80)', () => {
  let tmpDir: string;
  let ownerId: string;
  let shiftId: string;
  let settings: SettingsService;
  let orders: OrderService;
  let printService: PrintService;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-p4-'));
    initDatabase(path.join(tmpDir, 'test.db'));
    runMigrations();
    settings = new SettingsService();
    const users = new UserService();
    const shifts = new ShiftService();
    orders = new OrderService();
    printService = new PrintService();

    ownerId = users.setupOwner('المالك', '1234').id;
    shiftId = shifts.openShift(ownerId, 10000).id;
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('normalizes legacy print config values (80/58 and raster) cleanly', () => {
    settings.set('paper_width', 80);
    settings.set('print_method', 'raster');
    let cfg = printService.getConfig();
    expect(cfg.paper_width).toBe('80mm');
    expect(cfg.print_method).toBe('thermal_raster');

    settings.set('paper_width', 58);
    settings.set('print_method', 'windows_driver');
    cfg = printService.getConfig();
    expect(cfg.paper_width).toBe('58mm');
    expect(cfg.print_method).toBe('windows_driver');
  });

  it('reads tax_number correctly and renders date + order number + unpaid delivery banner + clean Arabic test page', () => {
    settings.set('restaurant_name', 'مطعم عجينة');
    settings.set('tax_number', '123-456-789');

    const held = orders.createOrder({
      type: 'delivery',
      status: 'held',
      shift_id: shiftId,
      user_id: ownerId,
      customer_name: "أحمد 'علي' <test>",
      customer_phone: '01012345678',
      delivery_address: 'شارع النصر',
      delivery_area: 'المعادي',
      delivery_fee: 1500,
      lines: [{ name_snapshot: 'فطير شرقي', unit_price_snapshot: 10000, qty: 1 }],
    });

    const receiptData = buildReceiptDataForOrder(held.orderId, 'receipt');
    expect(receiptData.restaurant.tax_number).toBe('123-456-789');

    const receiptHtml = renderReceiptHtml(receiptData);
    expect(receiptHtml).toContain('123-456-789');
    expect(receiptHtml).toContain('التاريخ:');
    expect(receiptHtml).toContain(`#${String(held.dailyNumber).padStart(3, '0')}`.replace('#', '#<span class="mono">'));
    expect(receiptHtml).toContain('&#39;علي&#39;');
    expect(receiptHtml).not.toContain('<test>');

    const kitchenHtml = renderKitchenHtml(buildKitchenDataForOrder(held.orderId));
    expect(kitchenHtml).toMatch(/\d{4}-\d{2}-\d{2}/);

    const slipData = buildDeliverySlipDataForOrder(held.orderId);
    expect(slipData.is_unpaid).toBe(true);
    const slipHtml = renderDeliverySlipHtml(slipData);
    expect(slipHtml).toContain('غير مدفوع — معلّق');
    expect(slipHtml).toContain('المطلوب تحصيله');

    const testHtml = renderTestHtml(printService.getRestaurantInfo(), null);
    expect(testHtml).toContain('فطير مشلتت بالسمن البلدي');
    expect(testHtml).not.toContain('النطو');
  });

  it('keeps order intact on print failure and succeeds on manual retry/reprint', async () => {
    settings.set('receipt_printer', 'XP-80');
    const created = orders.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: shiftId,
      user_id: ownerId,
      lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      payments: [{ method: 'cash', amount: 5000, received: 5000, change: 0 }],
    });

    let shouldFail = true;
    printService.executeJob = async () => {
      if (shouldFail) throw new Error('XP-80 offline');
    };

    const job = printService.enqueue('receipt', created.orderId, buildReceiptDataForOrder(created.orderId, 'receipt'));
    await printService.processQueue();

    const failedJob = printService.getJob(job.id)!;
    expect(failedJob.status).toBe('failed');
    expect(failedJob.attempts).toBe(1);

    // Order is still intact and NOT duplicated
    expect(orders.listOrderHistory({ actorRole: 'owner' })).toHaveLength(1);

    // Retry succeeds when printer comes back online
    shouldFail = false;
    await printService.retryJob(job.id);
    const doneJob = printService.getJob(job.id)!;
    expect(doneJob.status).toBe('done');
  });

  it('normalizes escpos_raw and raw print methods', () => {
    settings.set('print_method', 'escpos_raw');
    expect(printService.getConfig().print_method).toBe('escpos_raw');

    settings.set('print_method', 'raw');
    expect(printService.getConfig().print_method).toBe('escpos_raw');
  });

  it('returns truthful failure/success results from testPrint()', async () => {
    settings.set('receipt_printer', 'XP-80');

    printService.executeJob = async () => {
      throw new Error('print job canceled');
    };
    const failRes = await printService.testPrint();
    expect(failRes.success).toBe(false);
    expect(failRes.status).toBe('failed');
    expect(failRes.error).toContain('print job canceled');
    expect(failRes.errorAr).toContain('إلغاء أمر الطباعة');
    expect(printService.getJob(failRes.jobId)?.status).toBe('failed');

    printService.executeJob = async () => {
      // simulated success
    };
    const okRes = await printService.testPrint();
    expect(okRes.success).toBe(true);
    expect(okRes.status).toBe('done');
    expect(okRes.error).toBeNull();
    expect(printService.getJob(okRes.jobId)?.status).toBe('done');
  });

  it('ignores old failed/pending jobs non-destructively without deleting rows or burst-printing them', async () => {
    settings.set('receipt_printer', 'XP-80');
    const db = getDb();

    // Seed old failed and old pending jobs with past timestamps
    db.prepare(
      "INSERT INTO print_jobs (id, type, order_id, data_json, status, attempts, last_error, created_at, updated_at) VALUES (?, 'test', NULL, '{}', 'failed', 1, 'No driver set!', '2026-01-01 10:00:00', '2026-01-01 10:00:00')"
    ).run('old-failed-1');
    db.prepare(
      "INSERT INTO print_jobs (id, type, order_id, data_json, status, attempts, last_error, created_at, updated_at) VALUES (?, 'test', NULL, '{}', 'pending', 0, NULL, '2026-01-01 10:01:00', '2026-01-01 10:01:00')"
    ).run('old-pending-1');

    expect(printService.countFailed()).toBe(2);

    const cleared = printService.clearFailedJobs();
    expect(cleared.clearedCount).toBe(2);
    expect(printService.countFailed()).toBe(0);

    // Zero rows deleted from DB
    const totalRows = db.prepare('SELECT COUNT(*) as c FROM print_jobs').get() as { c: number };
    expect(totalRows.c).toBe(2);

    // processQueue() must skip old pending job so it doesn't burst-print
    const executedIds: string[] = [];
    printService.executeJob = async (job) => {
      executedIds.push(job.id);
    };
    await printService.processQueue();
    expect(executedIds).toEqual([]);
    expect(printService.getJob('old-pending-1')?.status).toBe('pending');

    // A brand-new testPrint still runs immediately even though old jobs are ignored
    const testRes = await printService.testPrint();
    expect(testRes.success).toBe(true);
    expect(executedIds).toEqual([testRes.jobId]);

    // Manual retry of an old job still works when explicitly requested
    const retried = await printService.retryJob('old-failed-1');
    expect(retried?.status).toBe('done');
    expect(executedIds).toEqual([testRes.jobId, 'old-failed-1']);

    // Diagnostics tracks active vs all-time failed counts
    const diag = await printService.getDiagnostics();
    expect(diag.failedCount).toBe(0);
    expect(diag.totalFailedAllTime).toBe(0);
    expect(diag.ignoredBefore).toBe(cleared.ignoredBefore);
    expect(diag.recentJobs.length).toBeGreaterThanOrEqual(3);
  });

  it('translates common print errors into Arabic and clamps thermal page dimensions safely', () => {
    expect(translatePrintError('No driver set!')).toContain('No driver set');
    expect(translatePrintError('print job canceled')).toContain('إلغاء أمر الطباعة');
    expect(translatePrintError('OpenPrinter failed (code 1801)')).toContain('تعذّر فتح الطابعة');
    expect(translatePrintError('custom raw error')).toBe('custom raw error');

    expect(paperWidthMicrons('80mm')).toBe(80000);
    expect(paperWidthMicrons('58mm')).toBe(58000);
    expect(computePageHeightMicrons(0, 576, 80000)).toBe(100000);
    expect(computePageHeightMicrons(50000, 576, 80000)).toBe(3000000);
    expect(computePageHeightMicrons(900, 576, 80000)).toBeGreaterThanOrEqual(100000);
    expect(computePageHeightMicrons(900, 576, 80000)).toBeLessThanOrEqual(3000000);
  });
});
