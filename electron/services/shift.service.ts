/**
 * Agina POS - Shift Management Service
 * 
 * Manages open/close shifts, drawer cash in/out movements, and shift reconciliation (Z-report).
 * All money values are handled as integer piasters (1 EGP = 100 piasters).
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { AuditService } from './audit.service';
import { logger } from './logger';

export const ALLOWED_DENOMINATIONS_PIASTERS = [
  20000, // 200 EGP
  10000, // 100 EGP
  5000,  // 50 EGP
  2000,  // 20 EGP
  1000,  // 10 EGP
  500,   // 5 EGP
  100,   // 1 EGP
  50,    // 0.5 EGP
  25,    // 0.25 EGP
] as const;

export interface DenominationCount {
  denomination_piasters: number;
  qty: number;
}

export interface CashierShiftView {
  shift_id: string;
  opened_at: string;
  cashier_name: string;
  orders_count: number;
  held_count: number;
  allowed_denominations: number[];
}

export interface Shift {
  id: string;
  user_id: string;
  user_name?: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number; // piasters
  counted_cash: number | null; // piasters
  expected_cash: number | null; // piasters
  opening_counted_total?: number | null;
  closing_counted_total?: number | null;
  handover_difference?: number | null;
  reopen_count?: number;
  notes: string | null;
  status: 'open' | 'closed';
  created_at: string;
  updated_at: string;
}

function validateAndSumDenominations(denominations: DenominationCount[]): {
  totalPiasters: number;
  normalized: DenominationCount[];
} {
  if (!Array.isArray(denominations)) {
    throw new Error('لازم تدخل عدد الفئات النقدية');
  }
  const allowedSet = new Set<number>(ALLOWED_DENOMINATIONS_PIASTERS);
  let totalPiasters = 0;
  const normalized: DenominationCount[] = [];

  for (const item of denominations) {
    if (
      !item ||
      typeof item.denomination_piasters !== 'number' ||
      !allowedSet.has(item.denomination_piasters)
    ) {
      throw new Error(`فئة نقدية غير مسموح بها: ${item?.denomination_piasters}`);
    }
    if (typeof item.qty !== 'number' || !Number.isInteger(item.qty) || item.qty < 0) {
      throw new Error('عدد الأوراق النقدية لازم يكون رقم صحيح أكبر من أو يساوي صفر');
    }
    totalPiasters += item.denomination_piasters * item.qty;
    if (item.qty > 0) {
      normalized.push({
        denomination_piasters: item.denomination_piasters,
        qty: item.qty,
      });
    }
  }

  return { totalPiasters, normalized };
}

export interface CashMovement {
  id: string;
  shift_id: string;
  type: 'in' | 'out';
  amount: number; // piasters
  reason: string;
  user_id: string;
  user_name?: string;
  created_at: string;
}

export interface ShiftSummary {
  shift: Shift;
  opening_cash: number;
  cash_sales: number;
  card_sales: number;
  wallet_sales: number;
  total_sales: number;
  cash_in: number;
  cash_out: number;
  cash_refunds: number;
  expected_cash: number;
  counted_cash: number | null;
  difference: number | null;
  orders_count: number;
  movements: CashMovement[];
  unpaid_held_count?: number;
  unpaid_held_total?: number;
}

export class ShiftService {
  private audit = new AuditService();

  /**
   * Get the current open shift if one exists
   */
  getCurrentShift(): Shift | null {
    const db = getDb();
    const row = db.prepare(`
      SELECT s.*, u.name as user_name
      FROM shifts s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.status = 'open'
      ORDER BY s.opened_at DESC, s.id DESC
      LIMIT 1
    `).get() as (Shift & { user_name: string }) | undefined;

    return row || null;
  }

  /**
   * Get the last closed shift's counted total for cashier handover suggestion (no sales/expected leaked)
   */
  getLastClosedHandover(): { shift_id: string; closed_at: string | null; closing_counted_total: number } | null {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT id as shift_id, closed_at, COALESCE(closing_counted_total, counted_cash) as closing_counted_total
         FROM shifts
         WHERE status = 'closed' AND COALESCE(closing_counted_total, counted_cash) IS NOT NULL
         ORDER BY closed_at DESC, created_at DESC
         LIMIT 1`
      )
      .get() as { shift_id: string; closed_at: string | null; closing_counted_total: number } | undefined;
    return row || null;
  }

  /**
   * Blind cashier view for the currently open shift (zero financial/expected totals)
   */
  getCashierView(shiftId: string): CashierShiftView {
    const db = getDb();
    const shift = db
      .prepare(
        `SELECT s.id, s.opened_at, u.name as cashier_name
         FROM shifts s
         LEFT JOIN users u ON s.user_id = u.id
         WHERE s.id = ?`
      )
      .get(shiftId) as { id: string; opened_at: string; cashier_name: string | null } | undefined;

    if (!shift) {
      throw new Error('الوردية غير موجودة');
    }

    const counts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status IN ('open', 'paid', 'partially_refunded', 'refunded') THEN 1 ELSE 0 END) as orders_count,
           SUM(CASE WHEN status = 'held' THEN 1 ELSE 0 END) as held_count
         FROM orders
         WHERE shift_id = ? AND deleted_at IS NULL`
      )
      .get(shiftId) as { orders_count: number | null; held_count: number | null };

    return {
      shift_id: shift.id,
      opened_at: shift.opened_at,
      cashier_name: shift.cashier_name || 'كاشير',
      orders_count: counts.orders_count || 0,
      held_count: counts.held_count || 0,
      allowed_denominations: [...ALLOWED_DENOMINATIONS_PIASTERS],
    };
  }

  /**
   * Open a new shift for the authenticated user (supports denomination array or legacy piaster amount)
   */
  openShift(userId: string, openingInput: DenominationCount[] | number, notes?: string): Shift {
    const db = getDb();

    // Enforce only one open shift rule
    const current = this.getCurrentShift();
    if (current) {
      throw new Error('فيه وردية مفتوحة بالفعل (already an open shift). اقفلها الأول.');
    }

    let openingCashPiasters: number;
    let normalizedCounts: DenominationCount[] = [];

    if (Array.isArray(openingInput)) {
      const parsed = validateAndSumDenominations(openingInput);
      openingCashPiasters = parsed.totalPiasters;
      normalizedCounts = parsed.normalized;
    } else {
      if (typeof openingInput !== 'number' || openingInput < 0) {
        throw new Error('العهدة الافتتاحية لازم تكون رقم أكبر من أو يساوي صفر');
      }
      openingCashPiasters = Math.round(openingInput);
    }

    const prevClosed = this.getLastClosedHandover();
    const handoverDifference =
      prevClosed !== null ? openingCashPiasters - prevClosed.closing_counted_total : null;

    const id = uuidv4();
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO shifts (
          id, user_id, opened_at, opening_cash, opening_counted_total, handover_difference,
          notes, status, created_at, updated_at
        )
        VALUES (?, ?, datetime('now'), ?, ?, ?, ?, 'open', datetime('now'), datetime('now'))
      `).run(
        id,
        userId,
        openingCashPiasters,
        openingCashPiasters,
        handoverDifference,
        notes || null
      );

      if (normalizedCounts.length > 0) {
        const insertCount = db.prepare(`
          INSERT INTO shift_cash_counts (id, shift_id, kind, denomination_piasters, qty, user_id)
          VALUES (?, ?, 'opening', ?, ?, ?)
        `);
        for (const item of normalizedCounts) {
          insertCount.run(uuidv4(), id, item.denomination_piasters, item.qty, userId);
        }
      }

      this.audit.log(userId, 'shift_opened', 'shifts', id, {
        opening_cash: openingCashPiasters,
        opening_counted_total: openingCashPiasters,
        handover_difference: handoverDifference,
        notes,
      });
    });

    tx();

    logger.info(`Shift opened: ${id} by user ${userId} with ${openingCashPiasters} piasters`);

    return {
      id,
      user_id: userId,
      opened_at: now,
      closed_at: null,
      opening_cash: openingCashPiasters,
      counted_cash: null,
      expected_cash: null,
      opening_counted_total: openingCashPiasters,
      closing_counted_total: null,
      handover_difference: handoverDifference,
      reopen_count: 0,
      notes: notes || null,
      status: 'open',
      created_at: now,
      updated_at: now,
    };
  }

  /**
   * Record a Cash In / Cash Out drawer event
   */
  addCashMovement(
    shiftId: string,
    userId: string,
    type: 'in' | 'out',
    amountPiasters: number,
    reason: string
  ): CashMovement {
    const db = getDb();

    if (amountPiasters <= 0) {
      throw new Error('Movement amount must be greater than zero');
    }

    if (!reason || reason.trim().length === 0) {
      throw new Error('Reason is required for cash movements');
    }

    const shift = db.prepare('SELECT status FROM shifts WHERE id = ?').get(shiftId) as { status: string } | undefined;
    if (!shift || shift.status !== 'open') {
      throw new Error('Cannot add movement to a closed or non-existent shift');
    }

    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO cash_movements (id, shift_id, type, amount, reason, user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    `).run(id, shiftId, type, amountPiasters, reason.trim(), userId);

    this.audit.log(userId, `cash_${type}`, 'cash_movements', id, {
      shift_id: shiftId,
      amount: amountPiasters,
      reason,
    });

    return {
      id,
      shift_id: shiftId,
      type,
      amount: amountPiasters,
      reason: reason.trim(),
      user_id: userId,
      created_at: now,
    };
  }

  /**
   * List all cash movements for a given shift
   */
  getCashMovements(shiftId: string): CashMovement[] {
    const db = getDb();
    return db.prepare(`
      SELECT cm.*, u.name as user_name
      FROM cash_movements cm
      LEFT JOIN users u ON cm.user_id = u.id
      WHERE cm.shift_id = ?
      ORDER BY cm.created_at ASC
    `).all(shiftId) as CashMovement[];
  }

  /**
   * Calculate live or final summary for a shift
   */
  getShiftSummary(shiftId: string): ShiftSummary {
    const db = getDb();
    const shift = db.prepare(`
      SELECT s.*, u.name as user_name
      FROM shifts s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.id = ?
    `).get(shiftId) as (Shift & { user_name: string }) | undefined;

    if (!shift) {
      throw new Error('Shift not found');
    }

    // Cash sales from payments table
    const paymentSums = db.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN method = 'cash' THEN amount ELSE 0 END), 0) as cash_sales,
        COALESCE(SUM(CASE WHEN method = 'card' THEN amount ELSE 0 END), 0) as card_sales,
        COALESCE(SUM(CASE WHEN method = 'wallet' THEN amount ELSE 0 END), 0) as wallet_sales,
        COUNT(DISTINCT order_id) as orders_count
      FROM payments
      WHERE shift_id = ?
    `).get(shiftId) as {
      cash_sales: number;
      card_sales: number;
      wallet_sales: number;
      orders_count: number;
    };

    // Cash In / Cash Out movements
    const movements = this.getCashMovements(shiftId);
    let cashIn = 0;
    let cashOut = 0;
    for (const m of movements) {
      if (m.type === 'in') cashIn += m.amount;
      if (m.type === 'out') cashOut += m.amount;
    }

    // Cash refunds: attribute to the shift where the refund was recorded (r.shift_id).
    // Legacy rows created before migration 005 fall back to o.shift_id so old data stays consistent.
    const refundsSum = db.prepare(`
      SELECT COALESCE(SUM(r.amount), 0) as cash_refunds
      FROM refunds r
      JOIN orders o ON r.order_id = o.id
      WHERE COALESCE(r.shift_id, o.shift_id) = ?
    `).get(shiftId) as { cash_refunds: number };

    const expectedCash =
      shift.opening_cash +
      paymentSums.cash_sales +
      cashIn -
      cashOut -
      refundsSum.cash_refunds;

    const countedCash = shift.counted_cash;
    const difference = countedCash !== null ? countedCash - expectedCash : null;

    const heldStats = db.prepare(`
      SELECT COUNT(*) as cnt, COALESCE(SUM(total), 0) as total
      FROM orders
      WHERE status = 'held' AND deleted_at IS NULL
    `).get() as { cnt: number; total: number };

    return {
      shift,
      opening_cash: shift.opening_cash,
      cash_sales: paymentSums.cash_sales,
      card_sales: paymentSums.card_sales,
      wallet_sales: paymentSums.wallet_sales,
      total_sales: paymentSums.cash_sales + paymentSums.card_sales + paymentSums.wallet_sales,
      cash_in: cashIn,
      cash_out: cashOut,
      cash_refunds: refundsSum.cash_refunds,
      expected_cash: expectedCash,
      counted_cash: countedCash,
      difference,
      orders_count: paymentSums.orders_count,
      movements,
      unpaid_held_count: heldStats.cnt,
      unpaid_held_total: heldStats.total,
    };
  }

  /**
   * Close an open shift: validate no open orders, count denominations, calculate difference, mark closed
   */
  closeShift(
    shiftId: string,
    userId: string,
    closingInput: DenominationCount[] | number,
    notes?: string
  ): ShiftSummary {
    const db = getDb();
    const summaryBefore = this.getShiftSummary(shiftId);

    if (summaryBefore.shift.status !== 'open') {
      throw new Error('الوردية مقفولة بالفعل');
    }

    // Block closing if there are any open (non-held) orders in this shift
    const openOrders = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM orders WHERE shift_id = ? AND status = 'open' AND deleted_at IS NULL`
      )
      .get(shiftId) as { cnt: number };
    if (openOrders.cnt > 0) {
      throw new Error(`فيه ${openOrders.cnt} أوردرات مفتوحة. حوّلها لمعلقة أو ألغيها الأول.`);
    }

    let countedCashPiasters: number;
    let normalizedCounts: DenominationCount[] = [];

    if (Array.isArray(closingInput)) {
      const parsed = validateAndSumDenominations(closingInput);
      countedCashPiasters = parsed.totalPiasters;
      normalizedCounts = parsed.normalized;
    } else {
      if (typeof closingInput !== 'number' || closingInput < 0) {
        throw new Error('المبلغ المعدود لازم يكون رقم أكبر من أو يساوي صفر');
      }
      countedCashPiasters = Math.round(closingInput);
    }

    const expectedCash = summaryBefore.expected_cash;
    const difference = countedCashPiasters - expectedCash;

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE shifts 
        SET 
          closed_at = datetime('now'),
          counted_cash = ?,
          closing_counted_total = ?,
          expected_cash = ?,
          notes = COALESCE(?, notes),
          status = 'closed',
          updated_at = datetime('now')
        WHERE id = ?
      `).run(countedCashPiasters, countedCashPiasters, expectedCash, notes || null, shiftId);

      if (normalizedCounts.length > 0) {
        const insertCount = db.prepare(`
          INSERT INTO shift_cash_counts (id, shift_id, kind, denomination_piasters, qty, user_id)
          VALUES (?, ?, 'closing', ?, ?, ?)
        `);
        for (const item of normalizedCounts) {
          insertCount.run(uuidv4(), shiftId, item.denomination_piasters, item.qty, userId);
        }
      }

      this.audit.log(userId, 'shift_closed', 'shifts', shiftId, {
        expected_cash: expectedCash,
        counted_cash: countedCashPiasters,
        closing_counted_total: countedCashPiasters,
        difference,
        notes,
      });
    });

    tx();

    logger.info(
      `Shift closed: ${shiftId} by user ${userId}. Counted: ${countedCashPiasters}, Expected: ${expectedCash}, Diff: ${difference}`
    );

    return this.getShiftSummary(shiftId);
  }

  /**
   * Reopen a closed shift (Owner only, max 3 times, requires reason)
   */
  reopenShift(shiftId: string, ownerId: string, reason: string): Shift {
    const db = getDb();

    if (!reason || reason.trim().length < 5) {
      throw new Error('لازم تكتب سبب إعادة فتح الوردية (٥ حروف على الأقل)');
    }

    const currentOpen = this.getCurrentShift();
    if (currentOpen && currentOpen.id !== shiftId) {
      throw new Error('فيه وردية تانية مفتوحة حالياً. اقفلها الأول قبل إعادة الفتح.');
    }

    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId) as Shift | undefined;
    if (!shift) {
      throw new Error('الوردية غير موجودة');
    }
    if (shift.status !== 'closed') {
      throw new Error('الوردية مفتوحة بالفعل');
    }
    const reopenCount = shift.reopen_count ?? 0;
    if (reopenCount >= 3) {
      throw new Error('تم الوصول للحد الأقصى لإعادة فتح الوردية (٣ مرات)');
    }

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE shifts
        SET status = 'open', closed_at = NULL, reopen_count = reopen_count + 1, updated_at = datetime('now')
        WHERE id = ?
      `).run(shiftId);

      this.audit.log(ownerId, 'shift_reopened', 'shifts', shiftId, {
        reason: reason.trim(),
        reopen_count: reopenCount + 1,
      });
    });

    tx();

    return db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId) as Shift;
  }
}
