/**
 * Agina POS - Print templates (HTML for 80mm thermal paper)
 *
 * All templates are Arabic RTL with Western digits by default
 * (Section 10.4 of the SOP). Kept plain CSS so they render instantly
 * inside a hidden window for driver printing and raster rendering.
 */

import { esc, escMoney, formatMoney } from './digits';

export type PrintDocType =
  | 'receipt'
  | 'kitchen'
  | 'delivery_slip'
  | 'shift_report'
  | 'test'
  | 'drawer_slip'
  | 'expense_voucher'
  | 'safe_drop_slip'
  | 'cancel_slip'
  | 'edit_slip'
  | 'partner_statement'
  | 'courier_report';

export interface RestaurantInfo {
  name: string;
  address: string;
  phone: string;
  tax_number: string;
  header_text: string;
  footer_text: string;
}

export interface ReceiptData {
  restaurant: RestaurantInfo;
  type: 'receipt' | 'reprint';
  daily_number: number;
  created_at: string;
  cashier_name: string;
  order_type_label: string;
  table_name?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  delivery_address?: string | null;
  lines: {
    qty: number;
    name: string;
    variant?: string | null;
    modifiers?: string | null;
    note?: string | null;
    line_total: number;
  }[];
  subtotal: number;
  discount_amount: number;
  discount_label?: string | null;
  service_charge: number;
  tax: number;
  delivery_fee: number;
  total: number;
  payments: { method_label: string; amount: number; received?: number; change?: number }[];
  digits: 'western' | 'arabic_indic';
  logo_path?: string | null;
}

const TYPE_LABELS: Record<string, string> = {
  dine_in: 'صالة',
  takeaway: 'تيك أواي',
  delivery: 'دليفري',
};

const METHOD_LABELS: Record<string, string> = {
  cash: 'نقدي',
  card: 'بطاقة/فيزا',
  wallet: 'محفظة/انستاباي',
};

export function receiptTypeLabel(type: string): string {
  return TYPE_LABELS[type] || type;
}

export function methodLabel(method: string): string {
  return METHOD_LABELS[method] || method;
}

function baseCss(): string {
  return `
    <style>
      @font-face { font-family: 'Cairo'; src: url('Cairo-Regular.ttf'); }
      @font-face { font-family: 'Cairo'; font-weight: 700; src: url('Cairo-Bold.ttf'); }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 100%; max-width: 100%; background: #fff; color: #000; }
      body { direction: rtl; text-align: right; font-family: 'Cairo', 'Segoe UI', Arial, sans-serif;
             color: #000; background: #fff; padding: 8px 10px; line-height: 1.35; font-size: 13px; }
      .center { text-align: center; }
      .big { font-size: 18px; font-weight: 700; }
      .huge { font-size: 22px; font-weight: 700; }
      .muted { color: #222; }
      .rule { border-top: 1.5px dashed #000; margin: 7px 0; }
      table { width: 100%; border-collapse: collapse; font-size: 13px; }
      td { padding: 3px 0; vertical-align: top; }
      .tot-row td:last-child, .line-price { white-space: nowrap; text-align: left; font-weight: 700; }
      .mono { font-family: 'Courier New', monospace; }
      .logo { max-width: 150px; max-height: 70px; margin: 4px auto 4px; display: block; image-rendering: pixelated; }
    </style>`;
}

function restaurantHeader(r: RestaurantInfo, logo?: string | null): string {
  return `
    ${logo ? `<img class="logo" src="${esc(logo)}" />` : ''}
    <div class="center big">${esc(r.name)}</div>
    ${r.address ? `<div class="center muted" style="font-size:11px">${esc(r.address)}</div>` : ''}
    ${r.phone ? `<div class="center muted" style="font-size:11px">هاتف: ${esc(r.phone)}</div>` : ''}
    ${r.tax_number ? `<div class="center muted" style="font-size:11px">رقم ضريبي: ${esc(r.tax_number)}</div>` : ''}
    ${r.header_text ? `<div class="center" style="font-size:11px">${esc(r.header_text)}</div>` : ''}
    <div class="rule"></div>`;
}

/**
 * ============================ Receipt ============================
 */
export function renderReceiptHtml(d: ReceiptData): string {
  const lines = d.lines
    .map(
      (l) => `
      <tr>
        <td>${l.qty}×</td>
        <td>${esc(l.name)}${l.variant ? ` <span style="font-size:10px">(${esc(l.variant)})</span>` : ''}
          ${l.modifiers ? `<div style="font-size:10px">${esc(l.modifiers)}</div>` : ''}
          ${l.note ? `<div style="font-size:10px; color:#000; font-weight:700">📝 ${esc(l.note)}</div>` : ''}
        </td>
        <td class="line-price">${escMoney(l.line_total, d.digits)}</td>
      </tr>`
    )
    .join('');

  const payments = d.payments
    .map(
      (p) => `
      <tr class="tot-row">
        <td>${esc(p.method_label)}</td>
        <td class="line-price">${escMoney(p.amount, d.digits)}</td>
      </tr>
      ${p.received !== undefined && p.change !== undefined && p.change > 0
        ? `<tr><td style="font-size:10px">مبلغ مستلم</td><td class="line-price">${escMoney(p.received, d.digits)}</td></tr>
           <tr><td style="font-size:10px; font-weight:700">الباقي للعميل</td><td class="line-price" style="font-weight:700">${escMoney(p.change, d.digits)}</td></tr>`
        : ''}
    `
    )
    .join('');

  const totalRow: Record<string, [string, number][]> = {}; // reserved for future grouped totals
  void totalRow;

  return `<!DOCTYPE html>
  <html dir="rtl" lang="ar"><head><meta charset="utf-8" />${baseCss()}</head>
  <body>
    ${restaurantHeader(d.restaurant, d.logo_path)}

    <div class="center huge">
      ${d.type === 'reprint' ? 'نسخة إعادة طبع — ' : ''}طلب #<span class="mono">${String(d.daily_number).padStart(3, '0')}</span>
    </div>
    <div class="center muted mono" style="font-size:11px">
      التاريخ: ${esc(String(d.created_at).slice(0, 10))}
    </div>
    <div class="center" style="font-size:11px">
      ${esc(d.order_type_label)}${d.table_name ? ` — طاولة ${esc(d.table_name)}` : ''}
      ${d.customer_name ? ` — ${esc(d.customer_name)}` : ''}
    </div>
    ${d.customer_phone ? `<div class="center" style="font-size:11px">${esc(d.customer_phone)}</div>` : ''}
    ${d.delivery_address ? `<div class="center" style="font-size:11px">${esc(d.delivery_address)}</div>` : ''}
    <div class="center muted" style="font-size:11px">
      ${esc(new Date(d.created_at).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' }))} • كاشير: ${esc(d.cashier_name)}
    </div>
    <div class="rule"></div>

    <table>${lines}</table>
    <div class="rule"></div>

    <table class="tot-row" style="font-size:12px">
      <tr><td>المجموع الفرعي</td><td class="line-price">${escMoney(d.subtotal, d.digits)}</td></tr>
      ${d.discount_amount > 0 ? `<tr><td>الخصم${d.discount_label ? ` (${esc(d.discount_label)})` : ''}</td><td class="line-price">−${escMoney(d.discount_amount, d.digits)}</td></tr>` : ''}
      ${d.service_charge > 0 ? `<tr><td>رسوم الخدمة</td><td class="line-price">${escMoney(d.service_charge, d.digits)}</td></tr>` : ''}
      ${d.tax > 0 ? `<tr><td>الضريبة</td><td class="line-price">${escMoney(d.tax, d.digits)}</td></tr>` : ''}
      ${d.delivery_fee > 0 ? `<tr><td>رسوم التوصيل</td><td class="line-price">${escMoney(d.delivery_fee, d.digits)}</td></tr>` : ''}
      <tr class="huge"><td colspan="2" style="padding-top:4px; border-top:1px solid #000"></td></tr>
      <tr class="huge"><td>الإجمالي</td><td class="line-price">${escMoney(d.total, d.digits)}</td></tr>
      ${payments}
    </table>

    <div class="rule"></div>
    <div class="center" style="font-size:10px">
      [QR — رابط القائمة/الموقع (قريباً)]
    </div>
    ${d.restaurant.footer_text ? `<div class="center big" style="margin-top:4px">${esc(d.restaurant.footer_text)}</div>` : ''}
    <div class="center muted" style="font-size:10px; margin-top:6px">عجينة POS</div>
  </body></html>`;
}

/**
 * ========================== Kitchen ticket ==========================
 * Large font, no prices (Section 10.2)
 */
export function renderKitchenHtml(d: {
  daily_number: number;
  order_type: string;
  table_name?: string | null;
  created_at: string;
  lines: { qty: number; name: string; variant?: string | null; modifiers?: string | null; note?: string | null }[];
  order_note?: string | null;
}): string {
  const lines = d.lines
    .map(
      (l) => `
      <tr>
        <td style="width:16mm; font-size:22px; font-weight:700">${l.qty}×</td>
        <td>
          <div style="font-size:18px; font-weight:700">${esc(l.name)}${l.variant ? ` (${esc(l.variant)})` : ''}</div>
          ${l.modifiers ? `<div style="font-size:13px">» ${esc(l.modifiers)}</div>` : ''}
          ${l.note ? `<div style="font-size:14px; font-weight:700">📝 ${esc(l.note)}</div>` : ''}
        </td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
  <html dir="rtl" lang="ar"><head><meta charset="utf-8" />${baseCss()}</head>
  <body>
    <div class="center huge">
      مطبخ — طلب #<span class="mono">${String(d.daily_number).padStart(3, '0')}</span>
    </div>
    <div class="center big">${esc(receiptTypeLabel(d.order_type))}${d.table_name ? ` — طاولة ${esc(d.table_name)}` : ''}</div>
    <div class="center" style="font-size:12px">
      <span class="mono">${esc(String(d.created_at).slice(0, 10))}</span> • ${esc(new Date(d.created_at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }))}
    </div>
    <div class="rule"></div>
    <table>${lines}</table>
    ${d.order_note ? `<div class="rule"></div><div style="font-size:15px; font-weight:700">ملاحظة الطلب: ${esc(d.order_note)}</div>` : ''}
  </body></html>`;
}

/**
 * ========================= Delivery slip =========================
 */
export function renderDeliverySlipHtml(d: {
  daily_number: number;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  delivery_area?: string | null;
  total: number;
  created_at: string;
  digits: 'western' | 'arabic_indic';
  is_unpaid?: boolean;
}): string {
  return `<!DOCTYPE html>
  <html dir="rtl" lang="ar"><head><meta charset="utf-8" />${baseCss()}</head>
  <body>
    <div class="center huge">وصل توصيل</div>
    ${d.is_unpaid ? `<div class="center big" style="border:2px solid #000; padding:3px; margin:4px 0;">غير مدفوع — معلّق</div>` : ''}
    <div class="center big">طلب #<span class="mono">${String(d.daily_number).padStart(3, '0')}</span> • <span class="mono">${esc(String(d.created_at).slice(0, 10))}</span></div>
    <div class="rule"></div>
    <table style="font-size:13px">
      <tr><td style="width:20mm">العميل</td><td style="font-weight:700">${esc(d.customer_name)}</td></tr>
      <tr><td>الهاتف</td><td class="mono" style="font-weight:700">${esc(d.customer_phone)}</td></tr>
      <tr><td>المنطقة</td><td>${esc(d.delivery_area || '—')}</td></tr>
      <tr><td>العنوان</td><td style="font-weight:700">${esc(d.delivery_address)}</td></tr>
      <tr><td>التاريخ والوقت</td><td>${esc(String(d.created_at).slice(0, 10))} — ${esc(new Date(d.created_at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }))}</td></tr>
    </table>
    <div class="rule"></div>
    <div class="center huge">${d.is_unpaid ? 'المطلوب تحصيله' : 'المبلغ المحصل'}: ${escMoney(d.total, d.digits)} ج.م</div>
    <div class="rule"></div>
  </body></html>`;
}

/**
 * ========================== Z-report ==========================
 */
export function renderShiftReportHtml(d: {
  restaurant: RestaurantInfo;
  shift_id: string;
  cashier_name: string;
  opened_at: string;
  closed_at: string;
  opening_cash: number;
  cash_sales: number;
  card_sales: number;
  wallet_sales: number;
  total_sales: number;
  orders_count: number;
  cash_in: number;
  cash_out: number;
  cash_refunds: number;
  expected_cash: number;
  counted_cash: number | null;
  difference: number | null;
  digits: 'western' | 'arabic_indic';
}): string {
  return `<!DOCTYPE html>
  <html dir="rtl" lang="ar"><head><meta charset="utf-8" />${baseCss()}</head>
  <body>
    ${restaurantHeader(d.restaurant, null)}
    <div class="center big">تقرير إقفال الوردية (Z)</div>
    <div class="center muted" style="font-size:11px">
      كاشير: ${esc(d.cashier_name)} • من ${esc(d.opened_at)} إلى ${esc(d.closed_at)}
    </div>
    <div class="rule"></div>
    <table style="font-size:12px">
      <tr><td>عدد الطلبات</td><td class="line-price"><span class="mono">${d.orders_count}</span></td></tr>
      <tr><td>المبيعات النقدية</td><td class="line-price">${escMoney(d.cash_sales, d.digits)}</td></tr>
      <tr><td>مبيعات الفيزا</td><td class="line-price">${escMoney(d.card_sales, d.digits)}</td></tr>
      <tr><td>مبيعات المحفظة</td><td class="line-price">${escMoney(d.wallet_sales, d.digits)}</td></tr>
      <tr class="big"><td>إجمالي المبيعات</td><td class="line-price">${escMoney(d.total_sales, d.digits)}</td></tr>
      <tr><td>عهدة افتتاحية</td><td class="line-price">${escMoney(d.opening_cash, d.digits)}</td></tr>
      <tr><td>حركة نقدية داخلة</td><td class="line-price">${escMoney(d.cash_in, d.digits)}</td></tr>
      <tr><td>حركة نقدية خارجة</td><td class="line-price">−${escMoney(d.cash_out, d.digits)}</td></tr>
      <tr><td>استردادات نقدية</td><td class="line-price">−${escMoney(d.cash_refunds, d.digits)}</td></tr>
      <tr class="big"><td>النقد المتوقع بالدرج</td><td class="line-price">${escMoney(d.expected_cash, d.digits)}</td></tr>
      <tr><td>النقد المعدود فعلياً</td><td class="line-price">${d.counted_cash === null ? '—' : escMoney(d.counted_cash, d.digits)}</td></tr>
      <tr class="huge"><td>الفرق ${(d.difference || 0) < 0 ? '(نقص)' : '(زيادة)'}</td><td class="line-price">${d.difference === null ? '—' : escMoney(Math.abs(d.difference), d.digits)}</td></tr>
    </table>
    <div class="rule"></div>
    <div class="center muted" style="font-size:10px">عجينة POS • ${esc(new Date().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' }))}</div>
  </body></html>`;
}

/**
 * ========================== Drawer Slip (No-Sale Open) ==========================
 */
export interface DrawerSlipData {
  opened_at: string;
  cashier_name: string;
  approver_name: string;
  reason: string;
}

export function renderDrawerSlipHtml(d: DrawerSlipData): string {
  return `<!DOCTYPE html>
  <html dir="rtl" lang="ar"><head><meta charset="utf-8" />${baseCss()}</head>
  <body>
    <div class="center huge">بون فتح درج بدون بيع</div>
    <div class="rule"></div>
    <table style="font-size:12px">
      <tr><td>الوقت</td><td>${esc(d.opened_at)}</td></tr>
      <tr><td>الكاشير</td><td>${esc(d.cashier_name)}</td></tr>
      <tr><td>الموافق (المالك)</td><td>${esc(d.approver_name)}</td></tr>
      <tr><td>السبب</td><td>${esc(d.reason)}</td></tr>
    </table>
    <div class="rule"></div>
  </body></html>`;
}

/**
 * ========================== Test print ==========================
 */
export function renderTestHtml(restaurant: RestaurantInfo, logo?: string | null): string {
  return `<!DOCTYPE html>
  <html dir="rtl" lang="ar"><head><meta charset="utf-8" />${baseCss()}</head>
  <body>
    ${restaurantHeader(restaurant, logo)}
    <div class="center big">صفحة تجربة الطباعة</div>
    <div class="rule"></div>
    <table style="font-size:13px">
      <tr><td>نص عربي متصل</td><td>فطير مشلتت بالسمن البلدي</td></tr>
      <tr><td>أرقام 0123456789</td><td>المبلغ: ${escMoney(12345, 'western')} ج.م</td></tr>
      <tr><td>حروف إنجليزية ورموز</td><td class="mono">AGINA-POS XP80</td></tr>
    </table>
    <div class="rule"></div>
    <div class="center" style="font-size:11px">إذا ظهر النص العربي متصلاً وواضحاً بدون تقطيع فالطابعة جاهزة للعمل.</div>
  </body></html>`;
}
