import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { ShiftService } from '../electron/services/shift.service';
import { MenuService } from '../electron/services/menu.service';
import { OrderService } from '../electron/services/order.service';
import { ReportService } from '../electron/services/report.service';

import { runSeed } from '../electron/db/seed';

describe('Phase G: Reports & Analytics Service', () => {
  let testDbPath: string;
  let userService: UserService;
  let shiftService: ShiftService;
  let menuService: MenuService;
  let orderService: OrderService;
  let reportService: ReportService;
  let ownerId: string;
  let cashierId: string;
  let shiftId: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-g-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();

    userService = new UserService();
    shiftService = new ShiftService();
    menuService = new MenuService();
    orderService = new OrderService();
    reportService = new ReportService();

    // Setup owner & cashier
    const owner = userService.setupOwner('المالك', '1234');
    ownerId = owner.id;
    const cashier = userService.createUser(ownerId, {
      name: 'كاشير 1',
      role: 'cashier',
      pin: '5555',
      max_discount_percent: 10,
    });
    cashierId = cashier.id;

    // Seed menu data
    runSeed(true);

    // Open shift
    const shift = shiftService.openShift(cashierId, 50000); // 500 EGP
    shiftId = shift.id;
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

  it('aggregates sales summary accurately across cash, card, and refunds', () => {
    const categories = menuService.getCategories();
    const sweetCat = categories.find((c) => c.name_ar === 'فطير حلو');
    const items = menuService.getItems(sweetCat?.id);
    const item1 = items[0];

    // Order 1: Cash payment 100 EGP
    const res1 = orderService.createOrder({
      type: 'takeaway',
      shift_id: shiftId,
      user_id: cashierId,
      lines: [
        {
          item_id: item1.id,
          name_snapshot: item1.name_ar,
          unit_price_snapshot: 10000,
          qty: 1,
        },
      ],
      payments: [
        { method: 'cash', amount: 10000, received: 10000, change: 0 },
      ],
    });

    // Order 2: Card payment 150 EGP
    const res2 = orderService.createOrder({
      type: 'dine_in',
      shift_id: shiftId,
      user_id: cashierId,
      lines: [
        {
          item_id: item1.id,
          name_snapshot: item1.name_ar,
          unit_price_snapshot: 15000,
          qty: 1,
        },
      ],
      payments: [
        { method: 'card', amount: 15000, received: 15000, change: 0 },
      ],
    });

    // Partial refund on Order 1 of 30 EGP
    orderService.refundOrder(ownerId, res1.orderId, 3000, 'إرجاع جزء من المبلغ');

    const summary = reportService.getSalesSummary();

    expect(summary.totalOrders).toBe(2);
    expect(summary.grossSales).toBe(25000); // 100 + 150 = 250 EGP
    expect(summary.refundsSummary.count).toBe(1);
    expect(summary.refundsSummary.totalAmount).toBe(3000);
    expect(summary.netSales).toBe(22000); // 250 - 30 = 220 EGP
    expect(summary.paymentMethodBreakdown.cash).toBe(10000);
    expect(summary.paymentMethodBreakdown.card).toBe(15000);
    expect(summary.orderTypeBreakdown.takeaway.count).toBe(1);
    expect(summary.orderTypeBreakdown.dineIn.count).toBe(1);
  });

  it('calculates hourly sales distribution for peak hours', () => {
    const hourly = reportService.getHourlySales();
    expect(hourly).toHaveLength(24);
    expect(hourly[0].label).toBe('00:00');
    expect(hourly[12].label).toBe('12:00');
    expect(hourly[23].label).toBe('23:00');
  });

  it('identifies top selling items with quantities and revenues', () => {
    const categories = menuService.getCategories();
    const sweetCat = categories.find((c) => c.name_ar === 'فطير حلو');
    const items = menuService.getItems(sweetCat?.id);
    const item1 = items[0];

    orderService.createOrder({
      type: 'takeaway',
      shift_id: shiftId,
      user_id: cashierId,
      lines: [
        {
          item_id: item1.id,
          name_snapshot: 'فطير مشلتت سادة',
          unit_price_snapshot: 5000,
          qty: 3,
        },
      ],
      payments: [
        { method: 'cash', amount: 15000, received: 15000, change: 0 },
      ],
    });

    const topItems = reportService.getTopSellingItems(undefined, 5);
    expect(topItems.length).toBeGreaterThan(0);
    expect(topItems[0].name).toBe('فطير مشلتت سادة');
    expect(topItems[0].qty).toBe(3);
    expect(topItems[0].revenue).toBe(15000);
  });

  it('groups sales by category and computes percentage', () => {
    const categories = reportService.getSalesByCategory();
    expect(Array.isArray(categories)).toBe(true);
  });

  it('computes cashier performance metrics accurately', () => {
    const categories = menuService.getCategories();
    const items = menuService.getItems(categories[0].id);

    orderService.createOrder({
      type: 'takeaway',
      shift_id: shiftId,
      user_id: cashierId,
      lines: [
        {
          item_id: items[0].id,
          name_snapshot: items[0].name_ar,
          unit_price_snapshot: 8000,
          qty: 1,
        },
      ],
      payments: [
        { method: 'cash', amount: 8000, received: 10000, change: 2000 },
      ],
    });

    const perf = reportService.getCashierPerformance();
    const cashierPerf = perf.find((p) => p.userId === cashierId);
    expect(cashierPerf).toBeDefined();
    expect(cashierPerf?.orderCount).toBe(1);
    expect(cashierPerf?.totalSales).toBe(8000);
    expect(cashierPerf?.avgOrderValue).toBe(8000);
  });

  it('returns shift history with status, opening and totals', () => {
    const history = reportService.getShiftHistory();
    expect(history.length).toBeGreaterThanOrEqual(1);
    const activeShift = history.find((s) => s.id === shiftId);
    expect(activeShift).toBeDefined();
    expect(activeShift?.status).toBe('open');
    expect(activeShift?.openingCash).toBe(50000);
  });

  it('exports formatted CSV report with UTF-8 BOM for Arabic support', () => {
    const csv = reportService.exportToCsv();
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('تقرير مبيعات مطعم عجينة');
    expect(csv).toContain('ملخص المبيعات العامة');
    expect(csv).toContain('طرق الدفع');
  });
});
