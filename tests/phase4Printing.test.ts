/**
 * Agina POS - Phase 4 Thermal Printing Tests (X-Printer XP80 / 80mm ESC/POS)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDatabase, closeDatabase } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { SettingsService } from '../electron/services/settings.service';
import { UserService } from '../electron/services/user.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';
import { PrintService } from '../electron/printing/print.service';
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
});
