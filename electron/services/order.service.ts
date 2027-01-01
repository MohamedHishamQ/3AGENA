/**
 * Agina POS - Order Management & Totals Engine Service
 * 
 * Single source of truth for all pricing, discounts, tax, service charges,
 * delivery fees, rounding, daily order numbers, order persistence with snapshots,
 * and payment processing.
 * 
 * All money calculations operate on integer piasters (1 EGP = 100 piasters).
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { AuditService } from './audit.service';
import { SettingsService } from './settings.service';
import { CustomersService } from './customers.service';
import { InventoryService } from './inventory.service';
import { ClockService } from './clock.service';
import { PartnerService } from './partner.service';
import { cairoDayKey, cairoNowIso } from '../util/cairo';
import { logger } from './logger';

export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type OrderStatus = 'open' | 'paid' | 'held' | 'voided' | 'refunded' | 'partially_refunded';
export type KitchenStatus = 'new' | 'preparing' | 'ready' | 'delivered';
export type PaymentMethod = 'cash' | 'card' | 'wallet' | 'partner_account';

export interface OrderLineInput {
  item_id?: string | null;
  variant_id?: string | null;
  name_snapshot: string;
  variant_name_snapshot?: string | null;
  unit_price_snapshot: number; // piasters
  qty: number;
  note?: string | null;
  modifiers?: {
    option_id?: string | null;
    name_snapshot: string;
    price_delta_snapshot: number; // piasters
  }[];
}

export interface TotalsInput {
  lines: OrderLineInput[];
  type: OrderType;
  discount_type?: 'percent' | 'fixed' | null;
  discount_value?: number | null; // percent (0-100) or fixed piasters
  delivery_fee?: number; // piasters
  tax_enabled?: boolean;
  tax_percent?: number;
  tax_inclusive?: boolean;
  service_charge_enabled?: boolean;
  service_charge_percent?: number;
  service_charge_dine_in_only?: boolean;
  rounding_rule?: 'none' | 'nearest_50' | 'nearest_100';
}

export interface CalculatedTotals {
  subtotal: number; // piasters
  discount_amount: number; // piasters
  service_charge: number; // piasters
  tax: number; // piasters
  delivery_fee: number; // piasters
  total: number; // piasters
  lines: {
    line_total: number;
  }[];
}

export interface PaymentInput {
  method: PaymentMethod;
  amount: number; // piasters
  received?: number; // piasters (for cash)
  change?: number; // piasters
}

export interface CreateOrderInput {
  id?: string;
  branch_id?: string;
  type: OrderType;
  status?: OrderStatus;
  table_id?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  delivery_address?: string | null;
  delivery_area?: string | null;
  delivery_fee?: number;
  driver_id?: string | null;
  discount_type?: 'percent' | 'fixed' | null;
  discount_value?: number | null;
  discount_percent_bp?: number | null;
  discount_value_piasters?: number | null;
  discount_reason?: string | null;
  discount_approval?: { approverId: string; role: string } | null;
  approval_token?: string | null;
  on_partner_account?: boolean;
  partner_user_id?: string | null;
  partner_pin?: string | null;
  note?: string | null;
  shift_id: string;
  user_id: string;
  lines: OrderLineInput[];
  payments?: PaymentInput[];
  /** Optional idempotency key to prevent duplicate order creation on double-click/retry */
  idempotency_key?: string;
  /** Explicit total overrides are never trusted: totals are always recomputed */
}

export class OrderService {
  private audit = new AuditService();
  private settings = new SettingsService();
  private customers = new CustomersService();
  private inventory = new InventoryService();

  /**
   * Load pricing settings (tax, service, rounding) as defaults for the totals engine.
   * These settings are the single source of truth set by the owner in Settings.
   */
  getPricingDefaults(): {
    tax_enabled: boolean;
    tax_percent: number;
    tax_inclusive: boolean;
    service_charge_enabled: boolean;
    service_charge_percent: number;
    service_charge_dine_in_only: boolean;
    rounding_rule: 'none' | 'nearest_50' | 'nearest_100';
    default_delivery_fee: number;
  } {
    return {
      tax_enabled: Boolean(this.settings.get('tax_enabled') ?? false),
      tax_percent: Number(this.settings.get('tax_percent') ?? 0),
      tax_inclusive: Boolean(this.settings.get('tax_inclusive') ?? false),
      service_charge_enabled: Boolean(this.settings.get('service_charge_enabled') ?? false),
      service_charge_percent: Number(this.settings.get('service_charge_percent') ?? 0),
      service_charge_dine_in_only: Boolean(this.settings.get('service_charge_dine_in_only') ?? true),
      rounding_rule: (this.settings.get('rounding_rule') as 'none' | 'nearest_50' | 'nearest_100') || 'none',
      default_delivery_fee: Number(this.settings.get('default_delivery_fee') ?? 0),
    };
  }

  /**
   * Compute totals for a draft input using the stored pricing defaults
   */
  calculateTotalsWithSettings(
    input: Omit<TotalsInput, 'tax_enabled' | 'tax_percent' | 'tax_inclusive' | 'service_charge_enabled' | 'service_charge_percent' | 'service_charge_dine_in_only' | 'rounding_rule'>
  ): CalculatedTotals {
    const defaults = this.getPricingDefaults();
    return this.calculateTotals({
      ...input,
      tax_enabled: defaults.tax_enabled,
      tax_percent: defaults.tax_percent,
      tax_inclusive: defaults.tax_inclusive,
      service_charge_enabled: defaults.service_charge_enabled,
      service_charge_percent: defaults.service_charge_percent,
      service_charge_dine_in_only: defaults.service_charge_dine_in_only,
      rounding_rule: defaults.rounding_rule,
    });
  }

  /**
   * Single authoritative backend discount validator (called by createOrder and updateOrder).
   */
  validateDiscount(params: {
    actor: { id: string; role: string; max_discount_percent: number };
    subtotal: number;
    percentBp?: number | null;
    amountPiasters?: number | null;
    reason?: string | null;
    approval?: { approverId: string; role: string } | null;
  }): {
    hasDiscount: boolean;
    discountType: 'percent' | 'fixed' | null;
    percentBp: number | null;
    valuePiasters: number | null;
    discountAmount: number;
    approvedBy: string | null;
    reason: string | null;
  } {
    const { actor, subtotal, percentBp, amountPiasters, reason, approval } = params;
    const rawPercentBp = percentBp != null ? Math.round(percentBp) : 0;
    const rawAmountPiasters = amountPiasters != null ? Math.round(amountPiasters) : 0;

    if (rawPercentBp < 0 || rawAmountPiasters < 0) {
      throw new Error('قيمة الخصم لا يمكن أن تكون سالبة');
    }

    if (rawPercentBp === 0 && rawAmountPiasters === 0) {
      return {
        hasDiscount: false,
        discountType: null,
        percentBp: null,
        valuePiasters: null,
        discountAmount: 0,
        approvedBy: null,
        reason: null,
      };
    }

    const trimmedReason = (reason || '').trim();
    if (trimmedReason.length < 5) {
      throw new Error('سبب الخصم إجباري (٥ حروف على الأقل)');
    }

    let discountAmount = 0;
    let discountType: 'percent' | 'fixed' = 'fixed';
    let finalPercentBp: number | null = null;
    let finalValuePiasters: number | null = null;

    if (rawPercentBp > 0) {
      if (rawPercentBp > 10000) {
        throw new Error('الخصم أكبر من قيمة الطلب');
      }
      discountType = 'percent';
      finalPercentBp = rawPercentBp;
      discountAmount = Math.round((subtotal * rawPercentBp) / 10000);
      finalValuePiasters = discountAmount;
    } else {
      discountType = 'fixed';
      discountAmount = rawAmountPiasters;
      finalValuePiasters = discountAmount;
      finalPercentBp = subtotal > 0 ? Math.round((discountAmount * 10000) / subtotal) : 0;
    }

    if (discountAmount > subtotal) {
      throw new Error('الخصم أكبر من قيمة الطلب');
    }

    const actorMaxBp = Math.round((actor.max_discount_percent ?? 0) * 100);
    const effectivePercentBp = finalPercentBp ?? 0;
    let approvedBy: string | null = null;

    if (actor.role === 'cashier') {
      if (effectivePercentBp > actorMaxBp) {
        if (!approval || !['owner', 'manager'].includes(approval.role)) {
          throw new Error('الخصم أكبر من الحد المسموح لك — مطلوب موافقة مدير أو مالك');
        }
        if (approval.approverId === actor.id) {
          throw new Error('لا يمكن الموافقة على خصم لنفسك');
        }
        approvedBy = approval.approverId;
      }
    } else if (actor.role === 'manager') {
      if (effectivePercentBp > actorMaxBp) {
        if (!approval || approval.role !== 'owner') {
          throw new Error('الخصم أكبر من حد المدير — مطلوب موافقة المالك');
        }
        if (approval.approverId === actor.id) {
          throw new Error('لا يمكن الموافقة على خصم لنفسك');
        }
        approvedBy = approval.approverId;
      }
    } else if (actor.role === 'owner') {
      approvedBy = approval?.approverId ?? null;
    } else {
      throw new Error('دور المستخدم غير مصرح له بإجراء خصم');
    }

    return {
      hasDiscount: true,
      discountType,
      percentBp: finalPercentBp,
      valuePiasters: finalValuePiasters,
      discountAmount,
      approvedBy,
      reason: trimmedReason,
    };
  }

  private resolveDiscountInputs(input: CreateOrderInput): {
    percentBp: number | null;
    amountPiasters: number | null;
  } {
    if (input.discount_percent_bp != null && input.discount_percent_bp > 0) {
      return { percentBp: Math.round(input.discount_percent_bp), amountPiasters: null };
    }
    if (input.discount_value_piasters != null && input.discount_value_piasters > 0) {
      return { percentBp: null, amountPiasters: Math.round(input.discount_value_piasters) };
    }
    if (input.discount_type === 'percent' && input.discount_value && input.discount_value > 0) {
      return { percentBp: Math.round(input.discount_value * 100), amountPiasters: null };
    }
    if (input.discount_type === 'fixed' && input.discount_value && input.discount_value > 0) {
      return { percentBp: null, amountPiasters: Math.round(input.discount_value) };
    }
    return { percentBp: null, amountPiasters: null };
  }

  /**
   * Pure calculation engine for order totals
   */
  calculateTotals(input: TotalsInput): CalculatedTotals {
    let subtotal = 0;
    const computedLines: { line_total: number }[] = [];

    // 1. Calculate each line total: (unit_price + sum(modifiers)) * qty
    for (const line of input.lines) {
      const modifiersSum = (line.modifiers || []).reduce(
        (sum, m) => sum + (m.price_delta_snapshot || 0),
        0
      );
      const singleUnitPrice = line.unit_price_snapshot + modifiersSum;
      const lineTotal = singleUnitPrice * line.qty;
      computedLines.push({ line_total: lineTotal });
      subtotal += lineTotal;
    }

    // 2. Discount
    let discountAmount = 0;
    if (input.discount_type === 'percent' && input.discount_value && input.discount_value > 0) {
      discountAmount = Math.round(subtotal * (input.discount_value / 100));
    } else if (input.discount_type === 'fixed' && input.discount_value && input.discount_value > 0) {
      discountAmount = Math.round(input.discount_value);
    }
    // Cap discount at subtotal
    if (discountAmount > subtotal) {
      discountAmount = subtotal;
    }

    const netAfterDiscount = subtotal - discountAmount;

    // 3. Service charge (dine-in only if configured)
    let serviceCharge = 0;
    const isServiceApplicable =
      input.service_charge_enabled &&
      (!input.service_charge_dine_in_only || input.type === 'dine_in');

    if (isServiceApplicable && input.service_charge_percent && input.service_charge_percent > 0) {
      serviceCharge = Math.round(netAfterDiscount * (input.service_charge_percent / 100));
    }

    // 4. Tax / VAT
    let tax = 0;
    if (input.tax_enabled && input.tax_percent && input.tax_percent > 0) {
      const taxableBase = netAfterDiscount + serviceCharge;
      if (input.tax_inclusive) {
        // Tax is already inside the price: tax = taxableBase - (taxableBase / (1 + rate))
        tax = Math.round(taxableBase - taxableBase / (1 + input.tax_percent / 100));
      } else {
        tax = Math.round(taxableBase * (input.tax_percent / 100));
      }
    }

    // 5. Delivery fee
    const deliveryFee = input.type === 'delivery' ? (input.delivery_fee || 0) : 0;

    // 6. Total
    let total = netAfterDiscount + serviceCharge + (input.tax_inclusive ? 0 : tax) + deliveryFee;

    // 7. Rounding rule
    if (input.rounding_rule === 'nearest_50') {
      // 50 piasters = 0.5 EGP
      total = Math.round(total / 50) * 50;
    } else if (input.rounding_rule === 'nearest_100') {
      // 100 piasters = 1.0 EGP
      total = Math.round(total / 100) * 100;
    }

    return {
      subtotal,
      discount_amount: discountAmount,
      service_charge: serviceCharge,
      tax,
      delivery_fee: deliveryFee,
      total,
      lines: computedLines,
    };
  }

  /**
   * Atomically allocate the next daily order number for the given Cairo dayKey
   * inside the active order transaction (so a rollback never burns a number).
   */
  allocateDailyNumber(dayKey: string): number {
    const db = getDb();
    const row = db
      .prepare(
        `INSERT INTO invoice_sequences(day_key, next_number) VALUES(?, 1)
         ON CONFLICT(day_key) DO UPDATE SET next_number = next_number + 1
         RETURNING next_number`
      )
      .get(dayKey) as { next_number: number };
    return row.next_number;
  }

  /**
   * Create and persist an order (open, paid, or held)
   */
  createOrder(
    input: CreateOrderInput
  ): { orderId: string; dailyNumber: number; total: number; totals: CalculatedTotals; duplicate?: boolean } {
    const db = getDb();

    if (ClockService.isClockFlagged()) {
      throw new Error('ساعة الجهاز غير سليمة. نادي المالك');
    }

    // Idempotency guard: if the same key already created an order, return it safely
    if (input.idempotency_key) {
      const existingOrder = db
        .prepare('SELECT id, daily_number, subtotal, discount_amount, service_charge, tax, delivery_fee, total FROM orders WHERE idempotency_key = ?')
        .get(input.idempotency_key) as
        | {
            id: string;
            daily_number: number;
            subtotal: number;
            discount_amount: number;
            service_charge: number;
            tax: number;
            delivery_fee: number;
            total: number;
          }
        | undefined;
      if (existingOrder) {
        return {
          orderId: existingOrder.id,
          dailyNumber: existingOrder.daily_number,
          total: existingOrder.total,
          totals: {
            subtotal: existingOrder.subtotal,
            discount_amount: existingOrder.discount_amount,
            service_charge: existingOrder.service_charge,
            tax: existingOrder.tax,
            delivery_fee: existingOrder.delivery_fee,
            total: existingOrder.total,
            lines: [],
          },
          duplicate: true,
        };
      }
    }

    const orderId = input.id || uuidv4();
    const nowIso = cairoNowIso();
    const dayKey = cairoDayKey(new Date(nowIso));
    let dailyNumber = 0;

    // Phase 4: Order on partner account requires partner_user_id + valid partner_pin verified in main process
    const isPartnerOrder = Boolean(input.on_partner_account);
    let verifiedPartnerId: string | null = null;
    if (isPartnerOrder) {
      if (!input.partner_user_id || !input.partner_pin) {
        throw new Error('مطلوب اختيار الشريك وإدخال الرقم السري للشريك');
      }
      const partner = new PartnerService().verifyPartnerPin(input.partner_user_id, input.partner_pin);
      verifiedPartnerId = partner.id;
    }

    const orderStatus = isPartnerOrder
      ? 'paid'
      : input.status || (input.payments && input.payments.length > 0 ? 'paid' : 'open');
    const kitchenStatus = 'new';
    const defaults = this.getPricingDefaults();

    // Delivery fee: explicit value wins; otherwise default from settings
    const deliveryFee = input.type === 'delivery'
      ? (input.delivery_fee !== undefined && input.delivery_fee !== null ? input.delivery_fee : defaults.default_delivery_fee)
      : 0;

    // Backend validation: delivery orders REQUIRE customer name, phone (>= 7 digits), and address
    if (input.type === 'delivery') {
      const cleanName = (input.customer_name || '').trim();
      const cleanPhone = (input.customer_phone || '')
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[\s\-()+.]/g, '');
      const cleanAddr = (input.delivery_address || '').trim();
      if (!cleanName) throw new Error('اسم العميل إجباري لطلبات الدليفري');
      if (cleanPhone.length < 7) throw new Error('رقم هاتف العميل إجباري لطلبات الدليفري (7 أرقام على الأقل)');
      if (!cleanAddr) throw new Error('عنوان التوصيل إجباري لطلبات الدليفري');
    }

    // Resolve customer: required for delivery, optional for takeaway/dine-in
    let resolvedCustomerId = input.customer_id || null;
    const hasCustomerData =
      (input.customer_name && input.customer_name.trim()) ||
      (input.customer_phone && input.customer_phone.trim());
    if (!resolvedCustomerId && hasCustomerData) {
      try {
        const customer = this.customers.upsertFromDelivery(
          {
            name: (input.customer_name || '').trim() || (input.customer_phone || '').trim(),
            phone: input.customer_phone,
            address: input.type === 'delivery' ? input.delivery_address : null,
            area: input.type === 'delivery' ? input.delivery_area : null,
          },
          input.user_id
        );
        resolvedCustomerId = customer.id;
      } catch (err) {
        logger.warn('Failed to upsert customer, storing manually', err);
      }
    } else if (resolvedCustomerId && input.type === 'delivery' && input.delivery_address?.trim()) {
      try {
        this.customers.upsertFromDelivery(
          {
            name: input.customer_name || '',
            phone: input.customer_phone,
            address: input.delivery_address,
            area: input.delivery_area,
          },
          input.user_id
        );
      } catch (err) {
        logger.warn('Failed to update delivery customer address', err);
      }
    }

    // Validate discount in backend before creating order
    const rawSubtotal = input.lines.reduce((sum, line) => {
      const mods = (line.modifiers || []).reduce((m, x) => m + (x.price_delta_snapshot || 0), 0);
      return sum + (line.unit_price_snapshot + mods) * line.qty;
    }, 0);
    const actorRow = db
      .prepare('SELECT id, role, max_discount_percent FROM users WHERE id = ?')
      .get(input.user_id) as { id: string; role: string; max_discount_percent: number } | undefined;
    if (!actorRow) {
      throw new Error('المستخدم غير موجود');
    }
    const { percentBp, amountPiasters } = this.resolveDiscountInputs(input);
    const validatedDiscount = this.validateDiscount({
      actor: actorRow,
      subtotal: rawSubtotal,
      percentBp,
      amountPiasters,
      reason: input.discount_reason,
      approval: input.discount_approval,
    });

    // Calculate totals with pricing defaults from settings
    const totals = this.calculateTotals({
      lines: input.lines,
      type: input.type,
      discount_type: validatedDiscount.discountType,
      discount_value:
        validatedDiscount.discountType === 'percent' && validatedDiscount.percentBp != null
          ? validatedDiscount.percentBp / 100
          : validatedDiscount.valuePiasters,
      delivery_fee: deliveryFee,
      tax_enabled: defaults.tax_enabled,
      tax_percent: defaults.tax_percent,
      tax_inclusive: defaults.tax_inclusive,
      service_charge_enabled: defaults.service_charge_enabled,
      service_charge_percent: defaults.service_charge_percent,
      service_charge_dine_in_only: defaults.service_charge_dine_in_only,
      rounding_rule: defaults.rounding_rule,
    });

    const createTransaction = db.transaction(() => {
      dailyNumber = this.allocateDailyNumber(dayKey);

      // 1. Insert order record (do NOT write legacy discount_value)
      db.prepare(`
        INSERT INTO orders (
          id, branch_id, daily_number, day_key, source, type, status, kitchen_status,
          table_id, customer_id, customer_name, customer_phone,
          delivery_address, delivery_area, delivery_fee, driver_id,
          subtotal, discount_type, discount_value, discount_percent_bp, discount_value_piasters,
          discount_amount, discount_reason, discount_approved_by,
          service_charge, tax, total, note, shift_id, created_shift_id, user_id,
          idempotency_key, held_at, stock_deducted,
          on_partner_account, partner_user_id,
          created_at, updated_at, paid_at
        ) VALUES (
          ?, ?, ?, ?, 'pos', ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, NULL, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, 0,
          ?, ?,
          ?, ?, ?
        )
      `).run(
        orderId,
        input.branch_id || 'main',
        dailyNumber,
        dayKey,
        input.type,
        orderStatus,
        kitchenStatus,
        input.table_id || null,
        resolvedCustomerId,
        input.customer_name || null,
        input.customer_phone || null,
        input.delivery_address || null,
        input.delivery_area || null,
        totals.delivery_fee,
        input.driver_id || null,
        totals.subtotal,
        validatedDiscount.discountType,
        validatedDiscount.percentBp,
        validatedDiscount.valuePiasters,
        validatedDiscount.discountAmount,
        validatedDiscount.reason,
        validatedDiscount.approvedBy,
        totals.service_charge,
        totals.tax,
        totals.total,
        input.note || null,
        input.shift_id,
        input.shift_id,
        input.user_id,
        input.idempotency_key || null,
        orderStatus === 'held' ? nowIso : null,
        isPartnerOrder ? 1 : 0,
        verifiedPartnerId,
        nowIso,
        nowIso,
        orderStatus === 'paid' ? nowIso : null
      );

      if (validatedDiscount.hasDiscount) {
        this.audit.log(input.user_id, 'applied_discount', 'orders', orderId, {
          percent_bp: validatedDiscount.percentBp,
          amount_piasters: validatedDiscount.discountAmount,
          reason: validatedDiscount.reason,
          approved_by: validatedDiscount.approvedBy,
        });
      }

      // 2. Insert order lines & modifiers
      const insertLine = db.prepare(`
        INSERT INTO order_lines (
          id, order_id, item_id, variant_id, name_snapshot, variant_name_snapshot,
          unit_price_snapshot, qty, note, line_total, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `);

      const insertLineMod = db.prepare(`
        INSERT INTO order_line_modifiers (
          id, order_line_id, option_id, name_snapshot, price_delta_snapshot
        ) VALUES (?, ?, ?, ?, ?)
      `);

      input.lines.forEach((line, idx) => {
        const lineId = uuidv4();
        const lineTotal = totals.lines[idx].line_total;

        insertLine.run(
          lineId,
          orderId,
          line.item_id || null,
          line.variant_id || null,
          line.name_snapshot,
          line.variant_name_snapshot || null,
          line.unit_price_snapshot,
          line.qty,
          line.note || null,
          lineTotal
        );

        if (line.modifiers) {
          line.modifiers.forEach((m) => {
            insertLineMod.run(
              uuidv4(),
              lineId,
              m.option_id || null,
              m.name_snapshot,
              m.price_delta_snapshot
            );
          });
        }
      });

      // 3. Insert payments if paid (or partner_account for partner orders)
      if (isPartnerOrder && verifiedPartnerId) {
        const pKey = input.idempotency_key ? `${input.idempotency_key}:p:0` : null;
        db.prepare(`
          INSERT INTO payments (
            id, order_id, method, amount, received, change_amount, shift_id, idempotency_key, payment_type, created_at
          ) VALUES (?, ?, 'partner_account', ?, ?, 0, ?, ?, 'order', ?)
        `).run(uuidv4(), orderId, totals.total, totals.total, input.shift_id, pKey, nowIso);

        if (totals.total > 0) {
          db.prepare(`
            INSERT INTO partner_transactions (
              id, partner_user_id, type, amount, order_id, shift_id,
              reason, created_by, approved_by, created_at
            ) VALUES (?, ?, 'items', ?, ?, ?, ?, ?, ?, ?)
          `).run(
            uuidv4(),
            verifiedPartnerId,
            totals.total,
            orderId,
            input.shift_id,
            `أوردر على حساب الشريك #${dailyNumber}`,
            input.user_id,
            verifiedPartnerId,
            nowIso
          );
        }
      } else if (input.payments && input.payments.length > 0) {
        const insertPayment = db.prepare(`
          INSERT INTO payments (
            id, order_id, method, amount, received, change_amount, shift_id, idempotency_key, payment_type, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'order', datetime('now'))
        `);

        input.payments.forEach((p, idx) => {
          const pKey = input.idempotency_key ? `${input.idempotency_key}:p:${idx}` : null;
          insertPayment.run(
            uuidv4(),
            orderId,
            p.method,
            p.amount,
            p.received ?? p.amount,
            p.change ?? 0,
            input.shift_id,
            pKey
          );
        });
      }

      // 4. Deduct inventory stock inside the same transaction for held AND paid orders
      //    (held delivery orders go to the kitchen immediately and consume raw materials).
      if (orderStatus === 'held' || orderStatus === 'paid') {
        this.inventory.deductOrderStock(orderId, input.user_id);
        db.prepare('UPDATE orders SET stock_deducted = 1 WHERE id = ?').run(orderId);
      }

      // 5. Update table status if dine-in
      if (input.type === 'dine_in' && input.table_id) {
        db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(input.table_id);
      }
    });

    createTransaction();

    this.audit.log(input.user_id, orderStatus === 'held' ? 'order_held' : 'order_created', 'orders', orderId, {
      daily_number: dailyNumber,
      total: totals.total,
      type: input.type,
      status: orderStatus,
    });

    // Count the order on the customer record the moment it becomes paid
    if (orderStatus === 'paid' && resolvedCustomerId) {
      this.customers.recordOrderPaid(resolvedCustomerId);
    }

    logger.info(`Order #${dailyNumber} created (${orderId}) — Total: ${totals.total / 100} EGP — Status: ${orderStatus}`);

    return { orderId, dailyNumber, total: totals.total, totals };
  }

  /**
   * Update an existing open/held order (resume and re-save a held order).
   * Replaces lines and modifiers, recalculates totals from settings,
   * and keeps table occupancy in sync when the type/table changes.
   */
  updateOrder(
    orderId: string,
    input: CreateOrderInput,
    approvedBy?: string
  ): { orderId: string; dailyNumber: number; total: number; totals: CalculatedTotals } {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL').get(orderId) as
      | (Record<string, unknown> & { status: string; table_id: string | null; shift_id: string | null })
      | undefined;
    if (!existing) throw new Error('Order not found');
    if (existing.status !== 'held' && existing.status !== 'open') {
      throw new Error('Only open or held orders can be updated');
    }

    // Closed-shift protection: editing an order from a closed shift requires manager/owner
    const shiftRow = existing.shift_id
      ? (db.prepare('SELECT status FROM shifts WHERE id = ?').get(existing.shift_id) as { status: string } | undefined)
      : undefined;
    const isClosedShift = shiftRow?.status === 'closed';
    if (isClosedShift) {
      const actor = db.prepare('SELECT role FROM users WHERE id = ?').get(input.user_id) as { role: string } | undefined;
      if (!actor || !this.isManager(actor.role)) {
        if (!approvedBy) {
          throw new Error('تعديل أوردر من وردية مقفولة يتطلب صلاحية مدير أو مالك');
        }
        const approver = db
          .prepare('SELECT role FROM users WHERE id = ? AND active = 1')
          .get(approvedBy) as { role: string } | undefined;
        if (!approver || !this.isManager(approver.role)) {
          throw new Error('الموافق ليس مديراً أو مالكاً');
        }
      }
    }

    // Backend validation: delivery orders REQUIRE customer name, phone, and address
    if (input.type === 'delivery') {
      const cleanName = (input.customer_name || '').trim();
      const cleanPhone = (input.customer_phone || '')
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[\s\-()+.]/g, '');
      const cleanAddr = (input.delivery_address || '').trim();
      if (!cleanName) throw new Error('اسم العميل إجباري لطلبات الدليفري');
      if (cleanPhone.length < 7) throw new Error('رقم هاتف العميل إجباري لطلبات الدليفري (7 أرقام على الأقل)');
      if (!cleanAddr) throw new Error('عنوان التوصيل إجباري لطلبات الدليفري');
    }

    const defaults = this.getPricingDefaults();
    const deliveryFee = input.type === 'delivery'
      ? (input.delivery_fee !== undefined && input.delivery_fee !== null ? input.delivery_fee : defaults.default_delivery_fee)
      : 0;

    let resolvedCustomerId = input.customer_id || (existing.customer_id as string | null) || null;
    if (!resolvedCustomerId && ((input.customer_name && input.customer_name.trim()) || (input.customer_phone && input.customer_phone.trim()))) {
      try {
        const customer = this.customers.upsertFromDelivery(
          {
            name: (input.customer_name || '').trim() || (input.customer_phone || '').trim(),
            phone: input.customer_phone,
            address: input.type === 'delivery' ? input.delivery_address : null,
            area: input.type === 'delivery' ? input.delivery_area : null,
          },
          input.user_id
        );
        resolvedCustomerId = customer.id;
      } catch (err) {
        logger.warn('Failed to upsert customer on order update', err);
      }
    }

    const rawSubtotal = input.lines.reduce((sum, line) => {
      const mods = (line.modifiers || []).reduce((m, x) => m + (x.price_delta_snapshot || 0), 0);
      return sum + (line.unit_price_snapshot + mods) * line.qty;
    }, 0);
    const actorRow = db
      .prepare('SELECT id, role, max_discount_percent FROM users WHERE id = ?')
      .get(input.user_id) as { id: string; role: string; max_discount_percent: number } | undefined;
    if (!actorRow) {
      throw new Error('المستخدم غير موجود');
    }
    const { percentBp, amountPiasters } = this.resolveDiscountInputs(input);
    const validatedDiscount = this.validateDiscount({
      actor: actorRow,
      subtotal: rawSubtotal,
      percentBp,
      amountPiasters,
      reason: input.discount_reason,
      approval: input.discount_approval,
    });

    const totals = this.calculateTotals({
      lines: input.lines,
      type: input.type,
      discount_type: validatedDiscount.discountType,
      discount_value:
        validatedDiscount.discountType === 'percent' && validatedDiscount.percentBp != null
          ? validatedDiscount.percentBp / 100
          : validatedDiscount.valuePiasters,
      delivery_fee: deliveryFee,
      tax_enabled: defaults.tax_enabled,
      tax_percent: defaults.tax_percent,
      tax_inclusive: defaults.tax_inclusive,
      service_charge_enabled: defaults.service_charge_enabled,
      service_charge_percent: defaults.service_charge_percent,
      service_charge_dine_in_only: defaults.service_charge_dine_in_only,
      rounding_rule: defaults.rounding_rule,
    });

    const updateTransaction = db.transaction(() => {
      // 1. Update order header (do NOT write legacy discount_value)
      db.prepare(`
        UPDATE orders SET
          type = ?, status = ?, table_id = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
          delivery_address = ?, delivery_area = ?, delivery_fee = ?, driver_id = ?,
          subtotal = ?, discount_type = ?, discount_value = NULL, discount_percent_bp = ?, discount_value_piasters = ?,
          discount_amount = ?, discount_reason = ?, discount_approved_by = ?,
          service_charge = ?, tax = ?, total = ?, note = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        input.type,
        input.status || existing.status,
        input.table_id || null,
        resolvedCustomerId,
        input.customer_name || null,
        input.customer_phone || null,
        input.delivery_address || null,
        input.delivery_area || null,
        totals.delivery_fee,
        input.driver_id || null,
        totals.subtotal,
        validatedDiscount.discountType,
        validatedDiscount.percentBp,
        validatedDiscount.valuePiasters,
        validatedDiscount.discountAmount,
        validatedDiscount.reason,
        validatedDiscount.approvedBy,
        totals.service_charge,
        totals.tax,
        totals.total,
        input.note || null,
        orderId
      );

      if (validatedDiscount.hasDiscount) {
        this.audit.log(input.user_id, 'applied_discount', 'orders', orderId, {
          percent_bp: validatedDiscount.percentBp,
          amount_piasters: validatedDiscount.discountAmount,
          reason: validatedDiscount.reason,
          approved_by: validatedDiscount.approvedBy,
        });
      }

      // 2. Replace lines and modifiers
      db.prepare('DELETE FROM order_line_modifiers WHERE order_line_id IN (SELECT id FROM order_lines WHERE order_id = ?)').run(orderId);
      db.prepare('DELETE FROM order_lines WHERE order_id = ?').run(orderId);

      const insertLine = db.prepare(`
        INSERT INTO order_lines (
          id, order_id, item_id, variant_id, name_snapshot, variant_name_snapshot,
          unit_price_snapshot, qty, note, line_total, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `);
      const insertLineMod = db.prepare(`
        INSERT INTO order_line_modifiers (
          id, order_line_id, option_id, name_snapshot, price_delta_snapshot
        ) VALUES (?, ?, ?, ?, ?)
      `);

      input.lines.forEach((line, idx) => {
        const lineId = uuidv4();
        insertLine.run(
          lineId,
          orderId,
          line.item_id || null,
          line.variant_id || null,
          line.name_snapshot,
          line.variant_name_snapshot || null,
          line.unit_price_snapshot,
          line.qty,
          line.note || null,
          totals.lines[idx].line_total
        );
        if (line.modifiers) {
          for (const m of line.modifiers) {
            insertLineMod.run(uuidv4(), lineId, m.option_id || null, m.name_snapshot, m.price_delta_snapshot);
          }
        }
      });

      // 3. Sync table occupancy
      const oldTableId = existing.table_id;
      const newTableId = input.type === 'dine_in' ? (input.table_id || null) : null;
      if (oldTableId && oldTableId !== newTableId) {
        db.prepare("UPDATE tables SET status = 'free', updated_at = datetime('now') WHERE id = ?").run(oldTableId);
      }
      if (newTableId) {
        db.prepare("UPDATE tables SET status = 'occupied', updated_at = datetime('now') WHERE id = ?").run(newTableId);
      }
    });

    updateTransaction();

    this.audit.log(input.user_id, isClosedShift ? 'closed_shift_order_edited' : 'order_updated', 'orders', orderId, {
      total: totals.total,
      shift_id: existing.shift_id,
      approved_by: approvedBy ?? null,
    });

    return { orderId, dailyNumber: existing.daily_number as number, total: totals.total, totals };
  }

  /**
   * Process payment for an existing open or held order.
   *
   * DECISION (Phase 2 — Shift Attribution):
   * Deferred/held order revenue is ALWAYS attributed to the shift in which
   * payment is actually collected (`payments.shift_id` = `shiftId`, `orders.shift_id` = `shiftId`).
   * The original creation shift remains preserved in `orders.created_shift_id` for auditability.
   *
   * Idempotency & Stock safety:
   * - If `idempotencyKey` was already processed, returns `{ duplicate: true }` without double charging.
   * - Stock is only deducted if `stock_deducted === 0` (held orders already deducted stock at creation).
   * - Records `collected_amount` and `payment_difference` when collected != order.total.
   */
  payOrder(
    orderId: string,
    shiftId: string,
    userId: string,
    payments: PaymentInput[],
    options?: { idempotencyKey?: string; collectedAmount?: number }
  ): { success: boolean; duplicate?: boolean; paymentDifference: number; kitchenAlreadyPrinted: boolean } {
    const db = getDb();
    const idempotencyKey = options?.idempotencyKey;

    if (idempotencyKey) {
      const existingPay = db
        .prepare('SELECT order_id FROM payments WHERE idempotency_key = ? OR idempotency_key LIKE ? LIMIT 1')
        .get(idempotencyKey, `${idempotencyKey}:p:%`) as { order_id: string } | undefined;
      if (existingPay) {
        return {
          success: true,
          duplicate: true,
          paymentDifference: 0,
          kitchenAlreadyPrinted: true,
        };
      }
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL').get(orderId) as
      | {
          id: string;
          total: number;
          status: string;
          table_id: string | null;
          customer_id: string | null;
          daily_number: number;
          stock_deducted?: number;
          kitchen_printed_at?: string | null;
          shift_id?: string | null;
          created_shift_id?: string | null;
        }
      | undefined;

    if (!order) throw new Error('Order not found');
    if (order.status === 'paid') {
      throw new Error('Order is already paid');
    }
    if (order.status === 'voided') {
      throw new Error('Cannot pay a voided order');
    }
    if (!payments || payments.length === 0) {
      throw new Error('يجب تحديد طريقة دفع واحدة على الأقل');
    }

    const paidTotal = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const collectedAmount =
      options?.collectedAmount !== undefined && Number.isFinite(options.collectedAmount)
        ? Math.round(options.collectedAmount)
        : paidTotal;
    const paymentDifference = collectedAmount - order.total;
    const kitchenAlreadyPrinted = Boolean(order.kitchen_printed_at);

    const payTransaction = db.transaction(() => {
      // Atomic guard: UPDATE only if status is still open/held
      const upd = db
        .prepare(`
          UPDATE orders
          SET status = 'paid',
              paid_at = datetime('now'),
              created_shift_id = COALESCE(created_shift_id, shift_id),
              shift_id = ?,
              collected_amount = ?,
              payment_difference = ?,
              updated_at = datetime('now')
          WHERE id = ? AND status IN ('open', 'held')
        `)
        .run(shiftId, collectedAmount, paymentDifference, orderId);

      if (upd.changes === 0) {
        throw new Error('Order is already paid');
      }

      // Record payments under the payment shift (revenue attribution shift)
      const insertPayment = db.prepare(`
        INSERT INTO payments (
          id, order_id, method, amount, received, change_amount, shift_id, idempotency_key, payment_type, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'order', datetime('now'))
      `);

      payments.forEach((p, idx) => {
        const pKey = idempotencyKey ? `${idempotencyKey}:p:${idx}` : null;
        insertPayment.run(
          uuidv4(),
          orderId,
          p.method,
          p.amount,
          p.received ?? p.amount,
          p.change ?? 0,
          shiftId,
          pKey
        );
      });

      // Deduct stock ONLY if not already deducted when the order was held
      if (!order.stock_deducted) {
        this.inventory.deductOrderStock(orderId, userId);
        db.prepare('UPDATE orders SET stock_deducted = 1 WHERE id = ?').run(orderId);
      }

      // Free table if dine-in
      if (order.table_id) {
        db.prepare("UPDATE tables SET status = 'free' WHERE id = ?").run(order.table_id);
      }
    });

    payTransaction();

    // Count the order on the customer record on first payment
    if (order.customer_id) {
      this.customers.recordOrderPaid(order.customer_id);
    }

    this.audit.log(userId, 'order_paid', 'orders', orderId, {
      payments,
      daily_number: order.daily_number,
      payment_shift_id: shiftId,
      created_shift_id: order.created_shift_id ?? order.shift_id ?? null,
      collected_amount: collectedAmount,
      payment_difference: paymentDifference,
    });
    logger.info(`Order ${orderId} marked as PAID (shift ${shiftId}, diff ${paymentDifference})`);

    return { success: true, paymentDifference, kitchenAlreadyPrinted };
  }

  /**
   * Mark an order's kitchen ticket as printed so paying a held order later
   * won't duplicate the ticket in the kitchen.
   */
  markKitchenPrinted(orderId: string): void {
    const db = getDb();
    db.prepare("UPDATE orders SET kitchen_printed_at = COALESCE(kitchen_printed_at, datetime('now')) WHERE id = ?").run(orderId);
  }

  /**
   * Update kitchen status ('new' | 'preparing' | 'ready' | 'delivered').
   */
  updateKitchenStatus(orderId: string, status: KitchenStatus): void {
    const db = getDb();
    db.prepare("UPDATE orders SET kitchen_status = ?, updated_at = datetime('now') WHERE id = ?").run(status, orderId);
  }

  /**
   * Get all held orders to resume
   */
  getHeldOrders(): unknown[] {
    const db = getDb();
    const orders = db.prepare(`
      SELECT o.*, u.name as cashier_name, t.name as table_name
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.status = 'held' AND o.deleted_at IS NULL
      ORDER BY o.created_at DESC, o.id DESC
    `).all();

    return orders;
  }

  /**
   * Resume a held order (delete or update status back to open)
   */
  resumeHeldOrder(orderId: string): unknown {
    const db = getDb();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
    if (!order) throw new Error('Order not found');

    const lines = db.prepare(`
      SELECT ol.*, 
        (SELECT json_group_array(json_object('name_snapshot', olm.name_snapshot, 'price_delta_snapshot', olm.price_delta_snapshot))
         FROM order_line_modifiers olm WHERE olm.order_line_id = ol.id) as modifiers_json
      FROM order_lines ol
      WHERE ol.order_id = ?
    `).all(orderId) as (Record<string, unknown> & { modifiers_json: string })[];

    const parsedLines = lines.map((l) => ({
      ...l,
      modifiers: JSON.parse(l.modifiers_json || '[]'),
    }));

    return { order, lines: parsedLines };
  }

  /**
   * Delete / discard a held order
   */
  discardHeldOrder(userId: string, orderId: string): void {
    const db = getDb();
    db.prepare("UPDATE orders SET status = 'voided', void_reason = 'discarded_held', deleted_at = datetime('now') WHERE id = ?").run(orderId);
    this.audit.log(userId, 'held_order_discarded', 'orders', orderId);
  }

  // ==================== Phase F: Orders board, history, void/refund ====================

  /**
   * Active orders board: every open or held (not paid, not voided) order.
   */
  getActiveOrders(): unknown[] {
    const db = getDb();
    return db
      .prepare(
        `SELECT o.id, o.daily_number, o.type, o.status, o.kitchen_status, o.total, o.created_at,
                COALESCE(o.held_at, o.created_at) AS held_at,
                substr(o.created_at, 1, 10) AS order_date,
                o.customer_name, o.customer_phone, o.delivery_address, o.delivery_area,
                o.stock_deducted, o.kitchen_printed_at,
                u.name AS cashier_name, t.name AS table_name,
                (SELECT COUNT(*) FROM order_lines ol WHERE ol.order_id = o.id) AS lines_count
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
         LEFT JOIN tables t ON t.id = o.table_id
         WHERE o.status IN ('open', 'held') AND o.deleted_at IS NULL
         ORDER BY o.created_at DESC, o.id DESC`
      )
      .all();
  }

  /**
   * Paid-orders history with backend shift isolation.
   * - Default: current open shift only.
   * - Cashier: strictly restricted to the current open shift (cannot query allShifts/other dates/other shifts).
   * - Manager/Owner: may filter by allShifts, date, shiftId, or orderNumber.
   */
  listOrderHistory(
    filter: {
      date?: string;
      shiftId?: string;
      allShifts?: boolean;
      orderNumber?: number | string;
      limit?: number;
      actorRole?: string;
    } = {}
  ): unknown[] {
    const db = getDb();
    const parsedLimit = Number(filter.limit);
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(Math.floor(parsedLimit), 500)) : 200;
    const conditions = ["o.status IN ('paid', 'refunded', 'partially_refunded')", 'o.deleted_at IS NULL'];
    const params: unknown[] = [];

    const currentOpenShift = db
      .prepare("SELECT id FROM shifts WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1")
      .get() as { id: string } | undefined;

    const isCashier = filter.actorRole === 'cashier';

    if (isCashier) {
      // Backend rule: cashiers only ever see the current open shift's orders.
      if (!currentOpenShift) {
        return [];
      }
      conditions.push('o.shift_id = ?');
      params.push(currentOpenShift.id);
    } else if (filter.shiftId) {
      conditions.push('o.shift_id = ?');
      params.push(filter.shiftId);
    } else if (filter.allShifts || filter.date || (filter.orderNumber !== undefined && String(filter.orderNumber).trim() !== '')) {
      if (filter.date) {
        conditions.push('date(COALESCE(o.paid_at, o.created_at)) = date(?)');
        params.push(filter.date);
      }
      if (filter.orderNumber !== undefined && String(filter.orderNumber).trim() !== '') {
        const cleaned = parseInt(String(filter.orderNumber).replace(/[#\s]/g, ''), 10);
        if (Number.isFinite(cleaned) && cleaned > 0) {
          conditions.push('o.daily_number = ?');
          params.push(cleaned);
        } else {
          return [];
        }
      }
    } else if (currentOpenShift) {
      // Default view: current open shift only
      conditions.push('o.shift_id = ?');
      params.push(currentOpenShift.id);
    }

    return db
      .prepare(
        `SELECT o.id, o.daily_number, o.type, o.status, o.total, o.created_at, o.paid_at, o.shift_id,
                o.created_shift_id, o.discount_amount, o.customer_name, o.customer_phone,
                o.payment_difference, o.collected_amount,
                substr(COALESCE(o.paid_at, o.created_at), 1, 10) AS order_date,
                s.status AS shift_status,
                su.name AS shift_user_name,
                u.name AS cashier_name, t.name AS table_name,
                (SELECT COUNT(*) FROM refunds r WHERE r.order_id = o.id) AS refunds_count,
                (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r WHERE r.order_id = o.id) AS refunded_amount
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
         LEFT JOIN tables t ON t.id = o.table_id
         LEFT JOIN shifts s ON s.id = o.shift_id
         LEFT JOIN users su ON su.id = s.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY COALESCE(o.paid_at, o.created_at) DESC, o.id DESC
         LIMIT ?`
      )
      .all(...params, limit);
  }

  /**
   * Full order details for the history detail modal / reprint.
   */
  getOrderDetails(orderId: string): Record<string, unknown> | null {
    const db = getDb();
    const order = db
      .prepare(
        `SELECT o.*, u.name AS cashier_name, t.name AS table_name,
                s.status AS shift_status, su.name AS shift_user_name,
                substr(COALESCE(o.paid_at, o.created_at), 1, 10) AS order_date
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
         LEFT JOIN tables t ON t.id = o.table_id
         LEFT JOIN shifts s ON s.id = o.shift_id
         LEFT JOIN users su ON su.id = s.user_id
         WHERE o.id = ? AND o.deleted_at IS NULL`
      )
      .get(orderId) as Record<string, unknown> | undefined;
    if (!order) return null;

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
      return { ...l, modifiers: mods };
    });

    const payments = db.prepare('SELECT * FROM payments WHERE order_id = ?').all(orderId);
    const refunds = db.prepare('SELECT * FROM refunds WHERE order_id = ?').all(orderId);
    return { ...order, lines, payments, refunds };
  }

  private isManager(role: string | null | undefined): boolean {
    return role === 'owner' || role === 'manager';
  }

  /**
   * Void an order. Owner/manager may void directly; a cashier must get
   * manager/owner approval inside the modal (approved_by authenticated).
   */
  voidOrder(userId: string, orderId: string, reason: string, approvedBy?: string): void {
    const db = getDb();
    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL')
      .get(orderId) as Record<string, unknown> | undefined;
    if (!order) throw new Error('Order not found');
    if ((order.status as string) === 'paid') {
      throw new Error('الطلب مدفوع — استخدم الاسترداد بدل الإلغاء');
    }
    if ((order.status as string) === 'voided') throw new Error('Order is already voided');
    // Phase 2 rule: block voiding after kitchen has started preparing the order
    const kStatus = (order.kitchen_status as string) || 'new';
    if (kStatus !== 'new') {
      throw new Error('لا يمكن إلغاء الأوردر بعد بدء تحضيره في المطبخ');
    }
    if (!reason || !reason.trim()) throw new Error('سبب الإلغاء مطلوب');

    const shiftRow = order.shift_id
      ? (db.prepare('SELECT status FROM shifts WHERE id = ?').get(order.shift_id) as { status: string } | undefined)
      : undefined;
    const isClosedShift = shiftRow?.status === 'closed';

    const actor = db
      .prepare('SELECT role FROM users WHERE id = ?')
      .get(userId) as { role: string } | undefined;
    if (!actor) throw new Error('Unknown user');
    if (!this.isManager(actor.role)) {
      if (!approvedBy) {
        throw new Error(
          isClosedShift
            ? 'إلغاء أوردر من وردية مقفولة يتطلب موافقة المدير'
            : 'الإلغاء يتطلب موافقة المدير'
        );
      }
      const approver = db
        .prepare("SELECT role FROM users WHERE id = ? AND active = 1")
        .get(approvedBy) as { role: string } | undefined;
      if (!approver || !this.isManager(approver.role)) {
        throw new Error('الموافق ليس مديراً أو مالكاً');
      }
    }

    db.prepare(
      "UPDATE orders SET status = 'voided', voided_at = datetime('now'), void_reason = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(reason.trim(), orderId);

    // Free the table if occupied by this order
    if (order.table_id) {
      const stillOccupied = db
        .prepare("SELECT COUNT(*) AS c FROM orders WHERE table_id = ? AND status IN ('open','held') AND id != ?")
        .get(order.table_id, orderId) as { c: number };
      if (stillOccupied.c === 0) {
        db.prepare("UPDATE tables SET status = 'free' WHERE id = ?").run(order.table_id);
      }
    }

    this.audit.log(
      userId,
      isClosedShift ? 'closed_shift_order_voided' : 'order_voided',
      'orders',
      orderId,
      {
        reason: reason.trim(),
        approved_by: approvedBy ?? null,
        daily_number: order.daily_number,
        total: order.total,
        shift_id: order.shift_id ?? null,
        closed_shift: isClosedShift,
      }
    );
    logger.warn(`Order voided: ${orderId} by ${userId} (${reason.trim()})`);
  }

  /**
   * Refund a paid order (full or partial amount). Manager/owner only;
   * a cashier must supply an authenticated manager/owner approver.
   */
  refundOrder(
    userId: string,
    orderId: string,
    amount: number,
    reason: string,
    approvedBy?: string
  ): { refunded_amount: number; status: string } {
    const db = getDb();
    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL')
      .get(orderId) as Record<string, unknown> | undefined;
    if (!order) throw new Error('Order not found');
    if (order.status !== 'paid' && order.status !== 'partially_refunded') {
      throw new Error('فقط الطلبات المدفوعة يمكن استردادها');
    }
    if (!reason || !reason.trim()) throw new Error('سبب الاسترداد مطلوب');
    if (!Number.isFinite(amount) || amount <= 0 || amount > (order.total as number)) {
      throw new Error('مبلغ الاسترداد غير صالح');
    }

    const actor = db.prepare('SELECT role FROM users WHERE id = ?').get(userId) as { role: string } | undefined;
    if (!actor) throw new Error('Unknown user');
    if (!this.isManager(actor.role)) {
      if (!approvedBy) throw new Error('الاسترداد يتطلب موافقة المدير');
      const approver = db
        .prepare('SELECT role FROM users WHERE id = ? AND active = 1')
        .get(approvedBy) as { role: string } | undefined;
      if (!approver || !this.isManager(approver.role)) {
        throw new Error('الموافق ليس مديراً أو مالكاً');
      }
    }

    // Determine which shift absorbs this refund:
    // ALWAYS record against the currently open shift when one exists, so
    // refunding an order from a closed shift never modifies closed-shift totals.
    const currentOpenShift = db
      .prepare("SELECT id FROM shifts WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1")
      .get() as { id: string } | undefined;
    const originalShift = order.shift_id
      ? (db.prepare('SELECT id, status FROM shifts WHERE id = ?').get(order.shift_id) as { id: string; status: string } | undefined)
      : undefined;
    const isClosedShiftOrder = originalShift?.status === 'closed';
    if (isClosedShiftOrder && !currentOpenShift) {
      throw new Error('لا يمكن تنفيذ استرداد على وردية مقفولة بدون فتح وردية حالية');
    }
    const refundShiftId = currentOpenShift?.id ?? (order.shift_id as string | null) ?? null;

    const alreadyRefunded = db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM refunds WHERE order_id = ?')
      .get(orderId) as { s: number };
    if (alreadyRefunded.s + amount > (order.total as number)) {
      throw new Error('الاسترداد السابق يفوق هذا المبلغ');
    }

    const tx = db.transaction(() => {
      db.prepare(
        "INSERT INTO refunds (id, order_id, shift_id, amount, reason, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))"
      ).run(uuidv4(), orderId, refundShiftId, amount, reason.trim(), approvedBy ?? userId);

      const refundedTotal = alreadyRefunded.s + amount;
      const newStatus = refundedTotal >= (order.total as number) ? 'refunded' : 'partially_refunded';
      db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(newStatus, orderId);
      return newStatus;
    });
    const status = tx();

    this.audit.log(
      userId,
      isClosedShiftOrder ? 'closed_shift_order_refunded' : 'order_refunded',
      'orders',
      orderId,
      {
        amount,
        reason: reason.trim(),
        approved_by: approvedBy ?? null,
        new_status: status,
        original_shift_id: order.shift_id ?? null,
        refund_shift_id: refundShiftId,
      }
    );
    logger.warn(`Refund recorded: ${orderId} amount ${amount} by ${userId} (shift ${refundShiftId})`);

    return { refunded_amount: alreadyRefunded.s + amount, status };
  }

  /**
   * Collect a payment difference on a paid order (including closed-shift orders).
   * Always records on the CURRENT open shift inside a transaction with idempotency,
   * leaving the closed shift's historical numbers completely untouched.
   */
  collectDifference(
    userId: string,
    orderId: string,
    amountPiasters: number,
    method: PaymentMethod,
    reason: string,
    approvedBy?: string,
    idempotencyKey?: string
  ): { success: boolean; paymentId: string; shiftId: string; duplicate?: boolean } {
    const db = getDb();

    if (idempotencyKey) {
      const existingPayment = db
        .prepare('SELECT id, shift_id FROM payments WHERE idempotency_key = ?')
        .get(idempotencyKey) as { id: string; shift_id: string } | undefined;
      if (existingPayment) {
        return { success: true, paymentId: existingPayment.id, shiftId: existingPayment.shift_id, duplicate: true };
      }
    }

    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND deleted_at IS NULL')
      .get(orderId) as Record<string, unknown> | undefined;
    if (!order) throw new Error('Order not found');
    if (order.status !== 'paid' && order.status !== 'partially_refunded') {
      throw new Error('يمكن تحصيل الفرق للطلبات المدفوعة فقط');
    }
    if (!Number.isFinite(amountPiasters) || amountPiasters <= 0) {
      throw new Error('مبلغ الفرق غير صالح');
    }
    if (!reason || !reason.trim()) {
      throw new Error('سبب تحصيل الفرق مطلوب');
    }

    const actor = db.prepare('SELECT role FROM users WHERE id = ?').get(userId) as { role: string } | undefined;
    if (!actor) throw new Error('Unknown user');
    if (!this.isManager(actor.role)) {
      if (!approvedBy) throw new Error('تحصيل فرق على أوردر يتطلب موافقة المدير');
      const approver = db
        .prepare('SELECT role FROM users WHERE id = ? AND active = 1')
        .get(approvedBy) as { role: string } | undefined;
      if (!approver || !this.isManager(approver.role)) {
        throw new Error('الموافق ليس مديراً أو مالكاً');
      }
    }

    const currentOpenShift = db
      .prepare("SELECT id FROM shifts WHERE status = 'open' ORDER BY opened_at DESC LIMIT 1")
      .get() as { id: string } | undefined;
    if (!currentOpenShift) {
      throw new Error('يجب فتح وردية حالية لتسجيل تحصيل الفرق');
    }

    const paymentId = uuidv4();
    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO payments (
          id, order_id, method, amount, received, change_amount, shift_id, idempotency_key, payment_type, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'difference', datetime('now'))
      `).run(
        paymentId,
        orderId,
        method,
        Math.round(amountPiasters),
        Math.round(amountPiasters),
        currentOpenShift.id,
        idempotencyKey || null
      );

      db.prepare(`
        UPDATE orders
        SET payment_difference = COALESCE(payment_difference, 0) + ?,
            collected_amount = COALESCE(collected_amount, total) + ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(Math.round(amountPiasters), Math.round(amountPiasters), orderId);
    });
    tx();

    this.audit.log(userId, 'order_difference_collected', 'orders', orderId, {
      amount: Math.round(amountPiasters),
      method,
      reason: reason.trim(),
      approved_by: approvedBy ?? null,
      original_shift_id: order.shift_id ?? null,
      recorded_shift_id: currentOpenShift.id,
    });

    return { success: true, paymentId, shiftId: currentOpenShift.id };
  }
}
