/**
 * Agina POS - Reports & Analytics Service
 * 
 * Provides comprehensive sales reporting, hourly distributions, category analytics,
 * best-selling items, cashier metrics, and shift history.
 * All financial aggregates are strictly calculated in integer piasters.
 */

import { getDb } from '../db/connection';
import { logger } from './logger';

export interface ReportFilter {
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  shiftId?: string;
  cashierId?: string;
}

export interface SalesSummaryResult {
  totalOrders: number;
  grossSales: number; // in piasters
  netSales: number;   // gross - refunds
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  serviceChargeTotal: number;
  deliveryFeeTotal: number;
  orderTypeBreakdown: {
    dineIn: { count: number; total: number };
    takeaway: { count: number; total: number };
    delivery: { count: number; total: number };
  };
  paymentMethodBreakdown: {
    cash: number;
    card: number;
    wallet: number;
  };
  refundsSummary: {
    count: number;
    totalAmount: number;
  };
}

export interface HourlySalesResult {
  hour: number;
  label: string; // e.g., "14:00"
  orderCount: number;
  totalSales: number; // in piasters
}

export interface TopItemResult {
  name: string;
  qty: number;
  revenue: number; // in piasters
}

export interface CategorySalesResult {
  categoryId: string;
  categoryName: string;
  color: string;
  qty: number;
  revenue: number; // in piasters
  percentage: number;
}

export interface CashierPerformanceResult {
  userId: string;
  userName: string;
  role: string;
  orderCount: number;
  totalSales: number; // in piasters
  avgOrderValue: number; // in piasters
}

export interface ShiftHistoryRow {
  id: string;
  userName: string;
  status: 'open' | 'closed';
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  countedCash: number | null;
  expectedCash: number | null;
  difference: number | null;
  ordersCount: number;
  totalSales: number;
}

export class ReportService {
  /**
   * Helper to build date/filter WHERE clauses for orders
   */
  private buildOrderFilter(filter?: ReportFilter, prefix = 'o'): { whereClause: string; params: unknown[] } {
    const conditions: string[] = [
      `${prefix}.deleted_at IS NULL`,
      `${prefix}.status IN ('paid', 'partially_refunded', 'refunded')`,
      `COALESCE(${prefix}.on_partner_account, 0) = 0`,
    ];
    const params: unknown[] = [];

    if (filter?.startDate) {
      conditions.push(`date(${prefix}.paid_at) >= ?`);
      params.push(filter.startDate);
    }
    if (filter?.endDate) {
      conditions.push(`date(${prefix}.paid_at) <= ?`);
      params.push(filter.endDate);
    }
    if (filter?.shiftId) {
      conditions.push(`${prefix}.shift_id = ?`);
      params.push(filter.shiftId);
    }
    if (filter?.cashierId) {
      conditions.push(`${prefix}.user_id = ?`);
      params.push(filter.cashierId);
    }

    return {
      whereClause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
      params,
    };
  }

  /**
   * Get high level Sales Summary
   */
  getSalesSummary(filter?: ReportFilter): SalesSummaryResult {
    const db = getDb();
    const { whereClause, params } = this.buildOrderFilter(filter, 'o');

    // Orders aggregate
    const summaryRow = db.prepare(`
      SELECT
        COUNT(o.id) as total_orders,
        COALESCE(SUM(o.total), 0) as gross_sales,
        COALESCE(SUM(o.subtotal), 0) as subtotal,
        COALESCE(SUM(o.discount_amount), 0) as discount_total,
        COALESCE(SUM(o.tax), 0) as tax_total,
        COALESCE(SUM(o.service_charge), 0) as service_charge_total,
        COALESCE(SUM(o.delivery_fee), 0) as delivery_fee_total
      FROM orders o
      ${whereClause}
    `).get(...params) as any;

    // By order type
    const typeRows = db.prepare(`
      SELECT
        o.type,
        COUNT(o.id) as count,
        COALESCE(SUM(o.total), 0) as total
      FROM orders o
      ${whereClause}
      GROUP BY o.type
    `).all(...params) as { type: string; count: number; total: number }[];

    const orderTypeBreakdown = {
      dineIn: { count: 0, total: 0 },
      takeaway: { count: 0, total: 0 },
      delivery: { count: 0, total: 0 },
    };

    for (const row of typeRows) {
      if (row.type === 'dine_in') orderTypeBreakdown.dineIn = { count: row.count, total: row.total };
      else if (row.type === 'takeaway') orderTypeBreakdown.takeaway = { count: row.count, total: row.total };
      else if (row.type === 'delivery') orderTypeBreakdown.delivery = { count: row.count, total: row.total };
    }

    // Payments by method
    const paymentRows = db.prepare(`
      SELECT
        p.method,
        COALESCE(SUM(p.amount), 0) as total_amount
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      ${whereClause}
      GROUP BY p.method
    `).all(...params) as { method: string; total_amount: number }[];

    const paymentMethodBreakdown = {
      cash: 0,
      card: 0,
      wallet: 0,
    };

    for (const row of paymentRows) {
      if (row.method === 'cash') paymentMethodBreakdown.cash = row.total_amount;
      else if (row.method === 'card') paymentMethodBreakdown.card = row.total_amount;
      else if (row.method === 'wallet') paymentMethodBreakdown.wallet = row.total_amount;
    }

    // Refunds summary
    const refundRows = db.prepare(`
      SELECT
        COUNT(r.id) as count,
        COALESCE(SUM(r.amount), 0) as total_amount
      FROM refunds r
      JOIN orders o ON o.id = r.order_id
      ${whereClause}
    `).get(...params) as { count: number; total_amount: number };

    const grossSales = summaryRow?.gross_sales || 0;
    const refundsTotal = refundRows?.total_amount || 0;

    return {
      totalOrders: summaryRow?.total_orders || 0,
      grossSales,
      netSales: Math.max(0, grossSales - refundsTotal),
      subtotal: summaryRow?.subtotal || 0,
      discountTotal: summaryRow?.discount_total || 0,
      taxTotal: summaryRow?.tax_total || 0,
      serviceChargeTotal: summaryRow?.service_charge_total || 0,
      deliveryFeeTotal: summaryRow?.delivery_fee_total || 0,
      orderTypeBreakdown,
      paymentMethodBreakdown,
      refundsSummary: {
        count: refundRows?.count || 0,
        totalAmount: refundsTotal,
      },
    };
  }

  /**
   * Hourly distribution of sales (for peak-hours chart)
   */
  getHourlySales(filter?: ReportFilter): HourlySalesResult[] {
    const db = getDb();
    const { whereClause, params } = this.buildOrderFilter(filter, 'o');

    const rows = db.prepare(`
      SELECT
        CAST(strftime('%H', o.paid_at) AS INTEGER) as hour,
        COUNT(o.id) as order_count,
        COALESCE(SUM(o.total), 0) as total_sales
      FROM orders o
      ${whereClause}
      GROUP BY hour
      ORDER BY hour ASC
    `).all(...params) as { hour: number; order_count: number; total_sales: number }[];

    const hourMap = new Map<number, { count: number; total: number }>();
    for (const r of rows) {
      if (r.hour != null) {
        hourMap.set(r.hour, { count: r.order_count, total: r.total_sales });
      }
    }

    const result: HourlySalesResult[] = [];
    for (let h = 0; h < 24; h++) {
      const data = hourMap.get(h) || { count: 0, total: 0 };
      const label = `${h.toString().padStart(2, '0')}:00`;
      result.push({
        hour: h,
        label,
        orderCount: data.count,
        totalSales: data.total,
      });
    }

    return result;
  }

  /**
   * Top selling items by quantity and revenue
   */
  getTopSellingItems(filter?: ReportFilter, limit = 10): TopItemResult[] {
    const db = getDb();
    const { whereClause, params } = this.buildOrderFilter(filter, 'o');

    const rows = db.prepare(`
      SELECT
        ol.name_snapshot as name,
        COALESCE(SUM(ol.qty), 0) as qty,
        COALESCE(SUM(ol.line_total), 0) as revenue
      FROM order_lines ol
      JOIN orders o ON o.id = ol.order_id
      ${whereClause}
      GROUP BY ol.name_snapshot
      ORDER BY qty DESC, revenue DESC
      LIMIT ?
    `).all(...params, limit) as { name: string; qty: number; revenue: number }[];

    return rows.map((r) => ({
      name: r.name,
      qty: r.qty,
      revenue: r.revenue,
    }));
  }

  /**
   * Category breakdown of sales
   */
  getSalesByCategory(filter?: ReportFilter): CategorySalesResult[] {
    const db = getDb();
    const { whereClause, params } = this.buildOrderFilter(filter, 'o');

    const rows = db.prepare(`
      SELECT
        COALESCE(c.id, 'other') as category_id,
        COALESCE(c.name_ar, 'أصناف متنوعة') as category_name,
        COALESCE(c.color, '#B21F24') as color,
        COALESCE(SUM(ol.qty), 0) as qty,
        COALESCE(SUM(ol.line_total), 0) as revenue
      FROM order_lines ol
      JOIN orders o ON o.id = ol.order_id
      LEFT JOIN items i ON i.id = ol.item_id
      LEFT JOIN categories c ON c.id = i.category_id
      ${whereClause}
      GROUP BY category_id
      ORDER BY revenue DESC
    `).all(...params) as {
      category_id: string;
      category_name: string;
      color: string;
      qty: number;
      revenue: number;
    }[];

    const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);

    return rows.map((r) => ({
      categoryId: r.category_id,
      categoryName: r.category_name,
      color: r.color,
      qty: r.qty,
      revenue: r.revenue,
      percentage: totalRevenue > 0 ? Math.round((r.revenue / totalRevenue) * 100) : 0,
    }));
  }

  /**
   * Cashier performance metrics
   */
  getCashierPerformance(filter?: ReportFilter): CashierPerformanceResult[] {
    const db = getDb();
    const { whereClause, params } = this.buildOrderFilter(filter, 'o');

    const rows = db.prepare(`
      SELECT
        u.id as user_id,
        u.name as user_name,
        u.role,
        COUNT(o.id) as order_count,
        COALESCE(SUM(o.total), 0) as total_sales
      FROM orders o
      JOIN users u ON u.id = o.user_id
      ${whereClause}
      GROUP BY u.id
      ORDER BY total_sales DESC
    `).all(...params) as {
      user_id: string;
      user_name: string;
      role: string;
      order_count: number;
      total_sales: number;
    }[];

    return rows.map((r) => ({
      userId: r.user_id,
      userName: r.user_name,
      role: r.role,
      orderCount: r.order_count,
      totalSales: r.total_sales,
      avgOrderValue: r.order_count > 0 ? Math.round(r.total_sales / r.order_count) : 0,
    }));
  }

  /**
   * Shift history and reconciliation report
   */
  getShiftHistory(limit = 30): ShiftHistoryRow[] {
    const db = getDb();

    const rows = db.prepare(`
      SELECT
        s.id,
        u.name as user_name,
        s.status,
        s.opened_at,
        s.closed_at,
        s.opening_cash,
        s.counted_cash,
        s.expected_cash,
        (s.counted_cash - s.expected_cash) as difference,
        (
          SELECT COUNT(o.id) FROM orders o
          WHERE o.shift_id = s.id AND o.status IN ('paid', 'partially_refunded', 'refunded')
            AND COALESCE(o.on_partner_account, 0) = 0
        ) as orders_count,
        (
          SELECT COALESCE(SUM(o.total), 0) FROM orders o
          WHERE o.shift_id = s.id AND o.status IN ('paid', 'partially_refunded', 'refunded')
            AND COALESCE(o.on_partner_account, 0) = 0
        ) as total_sales
      FROM shifts s
      JOIN users u ON u.id = s.user_id
      ORDER BY s.opened_at DESC, s.id DESC
      LIMIT ?
    `).all(limit) as any[];

    return rows.map((r) => ({
      id: r.id,
      userName: r.user_name,
      status: r.status,
      openedAt: r.opened_at,
      closedAt: r.closed_at,
      openingCash: r.opening_cash,
      countedCash: r.counted_cash,
      expectedCash: r.expected_cash,
      difference: r.difference,
      ordersCount: r.orders_count || 0,
      totalSales: r.total_sales || 0,
    }));
  }

  /**
   * Export summary report to Arabic CSV format with BOM for Excel compatibility
   */
  exportToCsv(filter?: ReportFilter): string {
    const summary = this.getSalesSummary(filter);
    const topItems = this.getTopSellingItems(filter, 20);
    const categories = this.getSalesByCategory(filter);
    const cashiers = this.getCashierPerformance(filter);

    const formatPiasters = (p: number) => (p / 100).toFixed(2);

    let csv = '\uFEFF'; // UTF-8 BOM for Microsoft Excel
    csv += 'تقرير مبيعات مطعم عجينة (Agina POS)\n';
    csv += `تاريخ التقرير: ${new Date().toLocaleString('ar-EG')}\n\n`;

    // 1. General Summary
    csv += '--- ملخص المبيعات العامة ---\n';
    csv += 'البند,القيمة (ج.م)\n';
    csv += `إجمالي الطلبات,${summary.totalOrders}\n`;
    csv += `إجمالي المبيعات الإجمالية,${formatPiasters(summary.grossSales)}\n`;
    csv += `إجمالي المستردات,${formatPiasters(summary.refundsSummary.totalAmount)}\n`;
    csv += `صافي المبيعات,${formatPiasters(summary.netSales)}\n`;
    csv += `إجمالي الخصومات,${formatPiasters(summary.discountTotal)}\n`;
    csv += `ضريبة القيمة المضافة,${formatPiasters(summary.taxTotal)}\n`;
    csv += `رسوم الخدمة,${formatPiasters(summary.serviceChargeTotal)}\n`;
    csv += `رسوم التوصيل,${formatPiasters(summary.deliveryFeeTotal)}\n\n`;

    // 2. Payments Breakdown
    csv += '--- طرق الدفع ---\n';
    csv += 'طريقة الدفع,المبلغ (ج.م)\n';
    csv += `نقدي,${formatPiasters(summary.paymentMethodBreakdown.cash)}\n`;
    csv += `بطاقة (فيزا),${formatPiasters(summary.paymentMethodBreakdown.card)}\n`;
    csv += `محفظة / انستاباي,${formatPiasters(summary.paymentMethodBreakdown.wallet)}\n\n`;

    // 3. Top Items
    csv += '--- الأصناف الأكثر مبيعاً ---\n';
    csv += 'اسم الصنف,الكمية المباعة,إجمالي الإيراد (ج.م)\n';
    for (const item of topItems) {
      csv += `"${item.name.replace(/"/g, '""')}",${item.qty},${formatPiasters(item.revenue)}\n`;
    }
    csv += '\n';

    // 4. Categories
    csv += '--- المبيعات حسب القسم ---\n';
    csv += 'اسم القسم,الكمية المباعة,الإيراد (ج.م),النسبة المئوية\n';
    for (const cat of categories) {
      csv += `"${cat.categoryName.replace(/"/g, '""')}",${cat.qty},${formatPiasters(cat.revenue)},${cat.percentage}%\n`;
    }
    csv += '\n';

    // 5. Cashiers
    csv += '--- أداء الكاشير ---\n';
    csv += 'اسم الموظف,الدور,عدد الطلبات,إجمالي المبيعات (ج.م),متوسط الطلب (ج.م)\n';
    for (const c of cashiers) {
      csv += `"${c.userName.replace(/"/g, '""')}",${c.role},${c.orderCount},${formatPiasters(c.totalSales)},${formatPiasters(c.avgOrderValue)}\n`;
    }

    return csv;
  }
}
