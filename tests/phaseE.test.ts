import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { MenuService } from '../electron/services/menu.service';
import { OrderService } from '../electron/services/order.service';
import { SettingsService } from '../electron/services/settings.service';
import { PrintService, PrintJobRow, PrintConfig } from '../electron/printing/print.service';
import {
  renderReceiptHtml,
  renderKitchenHtml,
  renderShiftReportHtml,
  renderTestHtml,
  ReceiptData,
} from '../electron/printing/templates';
import { formatMoney, toArabicIndic, esc } from '../electron/printing/digits';
import { buildReceiptDataForOrder, buildKitchenDataForOrder, buildShiftReportData } from '../electron/printing/documents';
import type { ReceiptLine } from '../electron/printing/templates';

const RESTAURANT = {
  name: 'مطعم عجينة',
  address: 'شارع الجمهورية',
  phone: '01000000000',
  tax_number: '123-456-789',
  header_text: 'اهلا وسهلا',
  footer_text: 'شكراً لزيارتكم',
};

const receiptData = (digits: 'western' | 'arabic_indic', type: 'receipt' | 'reprint' = 'receipt'): ReceiptData => ({
  restaurant: RESTAURANT,
  type,
  daily_number: 7,
  created_at: '2025-01-01T10:00:00Z',
  cashier_name: 'المالك',
  order_type_label: 'تيك أواي',
  table_name: null,
  customer_name: null,
  customer_phone: null,
  delivery_address: null,
  lines: [
    {
      qty: 2,
      name: 'فطيرة مشمش',
      variant: 'وسط',
      modifiers: 'جبنة (+5.00)',
      note: 'بدون سكر',
      line_total: 12500,
    },
  ] as unknown as ReceiptLine[],
  subtotal: 12500,
  discount_amount: 1250,
  discount_label: '10%',
  service_charge: 0,
  tax: 707,
  delivery_fee: 0,
  total: 12027,
  payments: [{ method_label: 'نقدي', amount: 100000, received: 100000, change: 87973 }],
  digits,
  logo_path: null,
});

describe('Phase E: Printing & Receipts', () => {
  let testDbPath: string;
  let ownerId: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-e-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();
    const userService = new UserService();
    const owner = userService.setupOwner('المالك', '1234');
    ownerId = owner.id;
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      const wal = `${testDbPath}-wal`;
      const shm = `${testDbPath}-shm`;
      if (fs.existsSync(wal)) fs.unlinkSync(wal);
      if (fs.existsSync(shm)) fs.unlinkSync(shm);
    } catch {
      // Ignore cleanup error on windows
    }
  });

  describe('Digits helpers', () => {
    it('formats money as EGP string from piasters', () => {
      expect(formatMoney(12500)).toBe('125');
      expect(formatMoney(707)).toBe('7.07');
      expect(formatMoney(120270)).toBe('1202.70');
    });

    it('converts to Arabic-Indic digits', () => {
      expect(toArabicIndic('125')).toBe('١٢٥');
      expect(toArabicIndic('7.07')).toBe('٧.٠٧');
      expect(formatMoney(707, 'arabic_indic')).toBe('٧.٠٧');
    });

    it('escapes html in esc()', () => {
      expect(esc('<b>&"')).toBe('&lt;b&gt;&amp;&quot;');
      expect(esc(null)).toBe('');
    });
  });

  describe('Receipt template', () => {
    it('renders restaurant header, lines, totals and payment', () => {
      const html = renderReceiptHtml(receiptData('western'));
      expect(html).toContain('مطعم عجينة');
      expect(html).toContain('شارع الجمهورية');
      expect(html).toContain('123-456-789');
      expect(html).toContain('اهلا وسهلا');
      expect(html).toContain('شكراً لزيارتكم');
      expect(html).toContain('فطيرة مشمش');
      expect(html).toContain('جبنة');
      expect(html).toContain('بدون سكر');
      expect(html).toContain('879.73');
      expect(html).toContain('10%');
      expect(html).toContain('نقدي');
      expect(html).not.toContain('undefined');
      expect(html).not.toContain('NaN');
    });

    it('renders Arabic-Indic digits when configured', () => {
      const html = renderReceiptHtml(receiptData('arabic_indic'));
      expect(html).toContain('٧.٠٧');
      expect(html).toContain('١٢٠.٢٧');
    });

    it('labels reprints clearly and hides discount rows when zero', () => {
      const reprint = renderReceiptHtml(receiptData('western', 'reprint'));
      expect(reprint).toContain('نسخة إعادة طبع');

      const base = receiptData('western');
      const noDiscount = renderReceiptHtml({ ...base, discount_amount: 0, discount_label: null });
      expect(noDiscount).not.toContain('10%');
    });

    it('kitchen template shows items but never prices', () => {
      const html = renderKitchenHtml({
        daily_number: 3,
        order_type: 'dine_in',
        table_name: 'طاولة 2',
        created_at: '2025-01-01T10:00:00Z',
        order_note: 'زبون عجول',
        lines: [{ qty: 2, name: 'فطيرة مشمش', variant: 'وسط', modifiers: 'جبنة', note: 'بدون سكر' }],
      });
      expect(html).toContain('فطيرة مشمش');
      expect(html).toContain('طاولة 2');
      expect(html).toContain('2×');
      expect(html).toContain('زبون عجول');
      expect(html).not.toContain('125');
      expect(html).not.toContain('ج.م');
    });

    it('shift report shows sales and reconciliation', () => {
      const html = renderShiftReportHtml(
        buildShiftReportData({
          cashier_name: 'المالك',
          opened_at: '2025-01-01T08:00:00Z',
          closed_at: '2025-01-01T16:00:00Z',
          opening_cash: 50000,
          cash_sales: 150000,
          card_sales: 60000,
          wallet_sales: 10000,
          total_sales: 220000,
          cash_in: 25000,
          cash_out: 12500,
          cash_refunds: 0,
          expected_cash: 262500,
          counted_cash: 262500,
          difference: 0,
          orders_count: 12,
        }) as never
      );
      expect(html).toContain('المالك');
      expect(html).toContain('2200');
      expect(html).toContain('تقرير إقفال الوردية (Z)');
    });

    it('test page includes restaurant header and printer checks', () => {
      const html = renderTestHtml(RESTAURANT, null);
      expect(html).toContain('مطعم عجينة');
      expect(html).toContain('طابعة');
    });
  });

  describe('Print queue (injected executeJob stub)', () => {
    const cfg: PrintConfig = {
      receipt_printer: 'POS-80',
      kitchen_printer: 'KITCHEN-1',
      paper_width: '80mm',
      print_method: 'thermal_raster',
      auto_print_receipt: true,
      auto_print_kitchen: true,
      cash_drawer_on_cash: false,
      receipt_digits: 'western',
    };

    it('pending job completes to done and device routing matches config', async () => {
      const sent: { device: string; type: PrintJobRow['type']; html: string }[] = [];
      const svc = new PrintService();
      svc.executeJob = async (job, html, device, config: PrintConfig) => {
        sent.push({ device, type: job.type, html });
        if (!device || !config.paper_width) throw new Error('bad config');
      };
      const settings = new SettingsService();
      settings.set('receipt_printer', 'POS-80');
      settings.set('kitchen_printer', 'KITCHEN-1');

      const r = svc.enqueue('receipt', null, receiptData('western'));
      const k = svc.enqueue('kitchen', null, { lines: [] });

      await svc.processQueue();

      const receiptJob = svc.getJob(r.id)!;
      const kitchenJob = svc.getJob(k.id)!;
      expect(receiptJob.status).toBe('done');
      expect(kitchenJob.status).toBe('done');
      expect(sent.find((s) => s.type === 'receipt')!.device).toBe('POS-80');
      expect(sent.find((s) => s.type === 'kitchen')!.device).toBe('KITCHEN-1');
    });

    it('no printer configured -> job fails with Arabic error and stays failed', async () => {
      const svc = new PrintService();
      svc.executeJob = async () => undefined;
      const r = svc.enqueue('receipt', null, receiptData('western'));
      await svc.processQueue();
      const job = svc.getJob(r.id)!;
      expect(job.status).toBe('failed');
      expect(job.attempts).toBe(1);
      expect(job.last_error).toContain('طابعة');
      expect(svc.countFailed()).toBe(1);
    });

    it('executeJob failure marks failed; retry succeeds after repair', async () => {
      const svc = new PrintService();
      const settings = new SettingsService();
      settings.set('receipt_printer', 'POS-80');

      let fail = true;
      svc.executeJob = async () => {
        if (fail) throw new Error('printer offline');
      };
      const r = svc.enqueue('receipt', null, receiptData('western'));
      await svc.processQueue();
      expect(svc.getJob(r.id)!.status).toBe('failed');

      fail = false;
      await svc.retryJob(r.id);
      const job = svc.getJob(r.id)!;
      expect(job.status).toBe('done');
      expect(job.attempts).toBe(1);
      expect(svc.countFailed()).toBe(0);
    });

    it('enqueue persists a row and processing preserves FIFO order', async () => {
      const svc = new PrintService();
      const settings = new SettingsService();
      settings.set('receipt_printer', 'POS-80');
      const order: string[] = [];
      svc.executeJob = async (job, html, device, config) => {
        order.push(job.type);
        void html;
        void device;
        void config;
      };
      svc.enqueue('receipt', null, receiptData('western'));
      svc.enqueue('test', null, {});
      svc.enqueue('receipt', null, receiptData('western'));
      await svc.processQueue();
      expect(order).toEqual(['receipt', 'test', 'receipt']);
      void cfg;
    });
  });

  describe('Documents built from DB rows', () => {
    it('builds receipt data from a paid order including modifier snapshots', () => {
      const menu = new MenuService();
      const orderSvc = new OrderService();
      const settings = new SettingsService();

      const cat = menu.createCategory(ownerId, { name_ar: 'عصائر' });
      const item = menu.createItem(ownerId, { category_id: cat.id, name_ar: 'مياه', base_price: 1000 });
      const shiftId = shiftIdOrCreate();

      settings.set('restaurant_name', 'مطعم عجينة');
      const created = orderSvc.createOrder({
        type: 'takeaway',
        shift_id: shiftId,
        user_id: ownerId,
        lines: [
          {
            item_id: item.id,
            name_snapshot: item.name_ar,
            variant_id: null,
            unit_price_snapshot: item.base_price,
            qty: 2,
            modifiers: [{ name_snapshot: 'ثلج', price_delta_snapshot: 0 }],
            note: 'سريع',
          },
        ],
        payments: [{ method: 'cash', amount: 2000, received: 3500, change: 1500 }],
      });
      const orderId = created.orderId;

      const data = buildReceiptDataForOrder(orderId);
      expect(data.customer_name).toBe(null);
      expect(data.lines[0].name).toBe('مياه');
      expect(data.lines[0].modifiers).toContain('ثلج');
      expect(data.lines[0].note).toBe('سريع');
      expect(data.total).toBeGreaterThan(0);
      expect(data.payments.length).toBe(1);
      expect(data.payments[0].method_label).toBe('نقدي');

      const kitchen = buildKitchenDataForOrder(orderId);
      expect(kitchen.lines.length).toBe(1);
      expect(JSON.stringify(kitchen)).not.toContain('line_total');
    });

    it('buildShiftReportData maps summary fields with restaurant info', () => {
      const settings = new SettingsService();
      settings.set('restaurant_name', 'مطعم عجينة');
      const data = buildShiftReportData({ cashier_name: 'المالك', total_sales: 1000, orders_count: 3 } as never);
      expect(data.restaurant.name).toBe('مطعم عجينة');
      expect(data.total_sales).toBe(1000);
      expect(data.orders_count).toBe(3);
    });
  });

  // ---------- helpers ----------
  function shiftIdOrCreate(): string {
    const db = getDb();
    let row = db.prepare("SELECT id FROM shifts WHERE status='open' LIMIT 1").get() as { id: string } | undefined;
    if (!row) {
      const id = 'shift-e-1';
      db.prepare(
        "INSERT INTO shifts (id, user_id, opening_cash, status, created_at, updated_at) VALUES (?, ?, 0, 'open', datetime('now'), datetime('now'))"
      ).run(id, ownerId);
      row = { id };
    }
    return row.id;
  }
});
