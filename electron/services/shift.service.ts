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

export interface Shift {
  id: string;
  user_id: string;
  user_name?: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number; // piasters
  counted_cash: number | null; // piasters
  expected_cash: number | null; // piasters
  notes: string | null;
  status: 'open' | 'closed';
  created_at: string;
  updated_at: string;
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
      ORDER BY s.opened_at DESC
      LIMIT 1
    `).get() as (Shift & { user_name: string }) | undefined;

    return row || null;
  }

  /**
   * Open a new shift for the authenticated user
   */
  openShift(userId: string, openingCashPiasters: number, notes?: string): Shift {
    const db = getDb();

    // Enforce only one open shift rule
    const current = this.getCurrentShift();
    if (current) {
      throw new Error('There is already an open shift. Please close it first.');
    }

    if (openingCashPiasters < 0) {
      throw new Error('Opening cash amount cannot be negative');
    }

    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO shifts (id, user_id, opened_at, opening_cash, notes, status, created_at, updated_at)
      VALUES (?, ?, datetime('now'), ?, ?, 'open', datetime('now'), datetime('now'))
    `).run(id, userId, openingCashPiasters, notes || null);

    this.audit.log(userId, 'shift_opened', 'shifts', id, {
      opening_cash: openingCashPiasters,
      notes,
    });

    logger.info(`Shift opened: ${id} by user ${userId} with ${openingCashPiasters} piasters`);

    return {
      id,
      user_id: userId,
      opened_at: now,
      closed_at: null,
      opening_cash: openingCashPiasters,
      counted_cash: null,
      expected_cash: null,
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
   * Close an open shift: count cash, calculate difference, mark closed
   */
  closeShift(
    shiftId: string,
    userId: string,
    countedCashPiasters: number,
    notes?: string
  ): ShiftSummary {
    const db = getDb();
    const summaryBefore = this.getShiftSummary(shiftId);

    if (summaryBefore.shift.status !== 'open') {
      throw new Error('Shift is already closed');
    }

    const expectedCash = summaryBefore.expected_cash;
    const difference = countedCashPiasters - expectedCash;

    db.prepare(`
      UPDATE shifts 
      SET 
        closed_at = datetime('now'),
        counted_cash = ?,
        expected_cash = ?,
        notes = COALESCE(?, notes),
        status = 'closed',
        updated_at = datetime('now')
      WHERE id = ?
    `).run(countedCashPiasters, expectedCash, notes || null, shiftId);

    this.audit.log(userId, 'shift_closed', 'shifts', shiftId, {
      expected_cash: expectedCash,
      counted_cash: countedCashPiasters,
      difference,
      notes,
    });

    logger.info(
      `Shift closed: ${shiftId} by user ${userId}. Counted: ${countedCashPiasters}, Expected: ${expectedCash}, Diff: ${difference}`
    );

    return this.getShiftSummary(shiftId);
  }
}
