/**
 * Agina POS - Print data builders
 *
 * Turn database rows (orders/payments/tables/...) into payload objects for the
 * print templates. Snapshots on order_lines make receipts stable: they never
 * change when the menu changes later.
 */

import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { SettingsService } from '../services/settings.service';
import { logger } from '../services/logger';
import { receiptTypeLabel, methodLabel } from './templates';
import type { ReceiptData, RestaurantInfo } from './templates';
import type { PrintDocType } from './templates';

function restaurantInfoFromSettings(): RestaurantInfo {
  const s = new SettingsService();
  return {
    name: String(s.get('restaurant_name') ?? 'عجينة'),
    address: String(s.get('restaurant_address') ?? ''),
    phone: String(s.get('restaurant_phone') ?? ''),
    tax_number: String(s.get('tax_number') ?? s.get('restaurant_tax_number') ?? ''),
    header_text: String(s.get('receipt_header') ?? ''),
    footer_text: String(s.get('receipt_footer') ?? 'شكراً لزيارتكم!'),
  };
}

function digitsSetting(): 'western' | 'arabic_indic' {
  return ((new SettingsService().get('receipt_digits') as 'western' | 'arabic_indic') || 'western');
}

function resolveLogo(): string | null {
  const candidates = [
    path.join(process.cwd(), 'assets', 'images', 'logo.jpg'),
    path.join(__dirname, '..', '..', 'assets', 'images', 'logo.jpg'),
    typeof process.resourcesPath === 'string'
      ? path.join(process.resourcesPath, 'assets', 'images', 'logo.jpg')
      : '',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // try next
    }
  }
  return null;
}

export function orderTypeLabelOf(t: string): string {
  return receiptTypeLabel(t);
}

/**
 * Full customer receipt payload for an order id.
 */
export function buildReceiptDataForOrder(orderId: string, type: 'receipt' | 'reprint' = 'receipt'): ReceiptData {
  const db = getDb();
  const order = db
    .prepare(
      `SELECT o.*, u.name AS cashier_name, t.name AS table_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN tables t ON t.id = o.table_id
       WHERE o.id = ?`
    )
    .get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw new Error('Order not found');

  const lines = (
    db
      .prepare(
        `SELECT ol.*,
          (SELECT json_group_array(json_object('name', olm.name_snapshot, 'delta', olm.price_delta_snapshot))
            FROM order_line_modifiers olm WHERE olm.order_line_id = ol.id) AS mods_json
         FROM order_lines ol WHERE ol.order_id = ? ORDER BY ol.created_at`
      )
      .all(orderId) as (Record<string, unknown> & { mods_json: string })[]
  ).map((l) => {
    let mods: { name: string; delta: number }[] = [];
    try {
      mods = JSON.parse(l.mods_json || '[]');
    } catch {
      mods = [];
    }
    const modsText = mods.map((m) => `${m.name}${m.delta > 0 ? ` (+${(m.delta / 100).toFixed(2)})` : ''}`).join(', ');
    return {
      qty: l.qty as number,
      name: l.name_snapshot as string,
      variant: (l.variant_name_snapshot as string) || null,
      modifiers: modsText || null,
      note: (l.note as string) || null,
      line_total: l.line_total as number,
    };
  });

  const payments = (
    db.prepare('SELECT * FROM payments WHERE order_id = ?').all(orderId) as Record<string, unknown>[]
  ).map((p) => ({
    method_label: methodLabel(p.method as string),
    amount: p.amount as number,
    received: (p.received as number) || (p.amount as number),
    change: p.change_amount as number,
  }));

  const discountType = order.discount_type as string | null;
  const discountValue = order.discount_value as number | null;
  const discountLabel = discountType
    ? discountType === 'percent'
      ? `${discountValue}%`
      : `${(discountValue || 0) / 100} ج.م`
    : null;

  return {
    restaurant: restaurantInfoFromSettings(),
    type,
    daily_number: order.daily_number as number,
    created_at: String(order.created_at),
    cashier_name: (order.cashier_name as string) || '',
    order_type_label: orderTypeLabelOf(order.type as string),
    table_name: (order.table_name as string) || null,
    customer_name: (order.customer_name as string) || null,
    customer_phone: (order.customer_phone as string) || null,
    delivery_address: (order.delivery_address as string) || null,
    lines,
    subtotal: order.subtotal as number,
    discount_amount: order.discount_amount as number,
    discount_label: discountLabel,
    service_charge: order.service_charge as number,
    tax: order.tax as number,
    delivery_fee: order.delivery_fee as number,
    total: order.total as number,
    payments,
    digits: digitsSetting(),
    logo_path: resolveLogo(),
  };
}

/**
 * Kitchen ticket payload (no prices).
 */
export function buildKitchenDataForOrder(orderId: string): {
  daily_number: number;
  order_type: string;
  table_name?: string | null;
  created_at: string;
  order_note?: string | null;
  lines: { qty: number; name: string; variant?: string | null; modifiers?: string | null; note?: string | null }[];
} {
  const db = getDb();
  const order = db
    .prepare(
      `SELECT o.*, t.name AS table_name FROM orders o LEFT JOIN tables t ON t.id = o.table_id WHERE o.id = ?`
    )
    .get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw new Error('Order not found');

  const lines = (
    db
      .prepare(
        `SELECT ol.*,
          (SELECT json_group_array(json_object('name', olm.name_snapshot)) FROM order_line_modifiers olm WHERE olm.order_line_id = ol.id) AS mods_json
         FROM order_lines ol WHERE ol.order_id = ? ORDER BY ol.created_at`
      )
      .all(orderId) as (Record<string, unknown> & { mods_json: string })[]
  ).map((l) => {
    let mods: { name: string }[] = [];
    try {
      mods = JSON.parse(l.mods_json || '[]');
    } catch {
      mods = [];
    }
    return {
      qty: l.qty as number,
      name: l.name_snapshot as string,
      variant: (l.variant_name_snapshot as string) || null,
      modifiers: mods.map((m) => m.name).join(', ') || null,
      note: (l.note as string) || null,
    };
  });

  return {
    daily_number: order.daily_number as number,
    order_type: order.type as string,
    table_name: (order.table_name as string) || null,
    created_at: String(order.created_at),
    order_note: (order.note as string) || null,
    lines,
  };
}

/**
 * Delivery slip for the driver: address + phone + amount to collect.
 */
export function buildDeliverySlipDataForOrder(orderId: string) {
  const db = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
  if (!order) throw new Error('Order not found');
  return {
    daily_number: order.daily_number as number,
    customer_name: String(order.customer_name ?? 'عميل'),
    customer_phone: String(order.customer_phone ?? ''),
    delivery_address: String(order.delivery_address ?? ''),
    delivery_area: (order.delivery_area as string) || null,
    total: order.total as number,
    created_at: String(order.created_at),
    is_unpaid: order.status === 'held' || order.status === 'open',
    digits: digitsSetting(),
  };
}

/**
 * Z-report payload from the shift summary object returned by ShiftService.
 */
export function buildShiftReportData(summary: Record<string, unknown>) {
  return {
    restaurant: restaurantInfoFromSettings(),
    cashier_name: summary.cashier_name ?? '',
    opened_at: String(summary.opened_at ?? ''),
    closed_at: String(summary.closed_at ?? ''),
    opening_cash: summary.opening_cash as number,
    cash_sales: summary.cash_sales as number,
    card_sales: summary.card_sales as number,
    wallet_sales: summary.wallet_sales as number,
    total_sales: summary.total_sales as number,
    orders_count: summary.orders_count as number,
    cash_in: summary.cash_in as number,
    cash_out: summary.cash_out as number,
    cash_refunds: summary.cash_refunds as number,
    expected_cash: summary.expected_cash as number,
    counted_cash: (summary.counted_cash as number | null) ?? null,
    difference: (summary.difference as number | null) ?? null,
    digits: digitsSetting(),
  };
}

/**
 * Queue a printer job dispatch. Direct interface used by IPC + tests.
 */
export interface AutoPrintHooks {
  /** Row ids queued; failure to build data is logged and skipped */
  enqueueRow(row: { id: string; type: PrintDocType; data: unknown }): void;
}

/**
 * After a successful payment: auto-print receipt + kitchen ticket + delivery
 * slip (per configured toggles) and pulse the cash drawer for cash payments.
 * Fully fire-and-forget: never blocks or fails the payment flow.
 */
export function scheduleHeldOrderPrint(
  orderId: string,
  enqueue: AutoPrintHooks['enqueueRow'],
  onKitchenQueued?: () => void
): void {
  setTimeout(() => {
    const s = new SettingsService();
    const autoKitchen = Boolean(s.get('auto_print_kitchen') ?? true);

    try {
      if (autoKitchen) {
        enqueue({ id: uuidv4() + ':kitchen', type: 'kitchen', data: buildKitchenDataForOrder(orderId) });
        onKitchenQueued?.();
      }
    } catch (err) {
      logger.error(`Held order kitchen print failed: ${err}`);
    }

    try {
      const db = getDb();
      const row = db.prepare('SELECT type FROM orders WHERE id = ?').get(orderId) as { type: string } | undefined;
      if (row?.type === 'delivery') {
        enqueue({ id: uuidv4() + ':slip', type: 'delivery_slip', data: buildDeliverySlipDataForOrder(orderId) });
      }
    } catch (err) {
      logger.error(`Held order delivery slip build failed: ${err}`);
    }
  }, 50);
}

/**
 * After a successful payment: auto-print receipt + kitchen ticket + delivery
 * slip (per configured toggles) and pulse the cash drawer for cash payments.
 * Fully fire-and-forget: never blocks or fails the payment flow.
 */
export function scheduleAutoPrint(
  orderId: string,
  hasCashPayment: boolean,
  enqueue: AutoPrintHooks['enqueueRow'],
  options?: { skipKitchen?: boolean; onKitchenQueued?: () => void }
): void {
  setTimeout(() => {
    const s = new SettingsService();
    const autoReceipt = Boolean(s.get('auto_print_receipt') ?? true);
    const autoKitchen = Boolean(s.get('auto_print_kitchen') ?? true);

    try {
      if (autoReceipt) {
        enqueue({ id: uuidv4() + ':receipt', type: 'receipt', data: buildReceiptDataForOrder(orderId) });
      }
    } catch (err) {
      logger.error(`Auto-print receipt data build failed: ${err}`);
    }
    try {
      if (autoKitchen && !options?.skipKitchen) {
        enqueue({ id: uuidv4() + ':kitchen', type: 'kitchen', data: buildKitchenDataForOrder(orderId) });
        options?.onKitchenQueued?.();
      }
    } catch (err) {
      logger.error(`Auto-print kitchen data build failed: ${err}`);
    }

    try {
      const db = getDb();
      const row = db.prepare('SELECT type FROM orders WHERE id = ?').get(orderId) as { type: string } | undefined;
      if (row?.type === 'delivery' && !options?.skipKitchen) {
        enqueue({ id: uuidv4() + ':slip', type: 'delivery_slip', data: buildDeliverySlipDataForOrder(orderId) });
      }
    } catch (err) {
      logger.error(`Auto-print delivery slip build failed: ${err}`);
    }

    try {
      if (hasCashPayment && Boolean(s.get('cash_drawer_on_cash') ?? false)) {
        logger.info('Cash drawer pulse scheduled (cash payment)');
        // Drawer pulse handled by print.ipc after queue bootstrap; only logged here
      }
    } catch {
      // settings unavailable
    }
  }, 50);
}
