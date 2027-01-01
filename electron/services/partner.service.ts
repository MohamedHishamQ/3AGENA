/**
 * Agina POS - Partner Accounts, Withdrawals, Expenses & Monthly Settlements
 *
 * Immutable partner_transactions ledger (UPDATE/DELETE blocked by DB triggers).
 * Corrections are recorded as explicit 'reversal' entries approved by the owner.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { verifyPin } from './crypto.util';
import { AuditService } from './audit.service';
import { cairoDisplay, cairoNowIso } from '../util/cairo';
import { logger } from './logger';

export type PartnerTxType = 'withdrawal' | 'items' | 'expense' | 'settlement' | 'reversal';

export interface PartnerTransaction {
  id: string;
  partner_user_id: string;
  type: PartnerTxType;
  amount: number; // piasters, always > 0
  order_id: string | null;
  expense_id: string | null;
  cash_movement_id: string | null;
  shift_id: string | null;
  reason: string;
  created_by: string;
  approved_by: string | null;
  reversal_of: string | null;
  created_at: string;
  device_id: string | null;
}

export interface PartnerStatement {
  partner: { id: string; name: string; active: number };
  transactions: PartnerTransaction[];
  totals: {
    total_cash: number;
    total_items: number;
    total_expenses: number;
    total_reversals: number;
    total_settled: number;
    balance: number;
  };
  settlements: Array<{
    id: string;
    period_start: string;
    period_end: string;
    total_cash: number;
    total_items: number;
    total_expenses: number;
    balance_after: number;
    signed_name: string;
    created_at: string;
  }>;
}

export class PartnerService {
  private audit = new AuditService();

  /**
   * Verify a partner's PIN in the main process. Throws on mismatch or inactive user.
   */
  verifyPartnerPin(partnerUserId: string, partnerPin: string): { id: string; name: string } {
    const db = getDb();
    const user = db
      .prepare(
        "SELECT id, name, role, pin_hash, active FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1"
      )
      .get(partnerUserId) as
      | { id: string; name: string; role: string; pin_hash: string; active: number }
      | undefined;

    if (!user || user.role !== 'partner') {
      throw new Error('حساب الشريك غير موجود أو غير نشط');
    }
    if (!partnerPin || !verifyPin(partnerPin, user.pin_hash)) {
      throw new Error('الرقم السري للشريك غير صحيح');
    }
    return { id: user.id, name: user.name };
  }

  listPartners(): Array<{ id: string; name: string; active: number; balance: number }> {
    const db = getDb();
    const partners = db
      .prepare(
        "SELECT id, name, active FROM users WHERE role = 'partner' AND deleted_at IS NULL ORDER BY active DESC, name ASC"
      )
      .all() as Array<{ id: string; name: string; active: number }>;

    return partners.map((p) => ({
      ...p,
      balance: this.getBalance(p.id),
    }));
  }

  getBalance(partnerUserId: string, from?: string, to?: string): number {
    const totals = this.computeTotals(partnerUserId, from, to);
    return totals.balance;
  }

  private computeTotals(partnerUserId: string, from?: string, to?: string) {
    const db = getDb();
    const conds = ['partner_user_id = ?'];
    const params: unknown[] = [partnerUserId];
    if (from) {
      conds.push('created_at >= ?');
      params.push(from);
    }
    if (to) {
      conds.push('created_at <= ?');
      params.push(to);
    }

    const rows = db
      .prepare(
        `SELECT id, type, amount, reversal_of FROM partner_transactions WHERE ${conds.join(' AND ')}`
      )
      .all(...params) as Array<{ id: string; type: PartnerTxType; amount: number; reversal_of: string | null }>;

    let total_cash = 0;
    let total_items = 0;
    let total_expenses = 0;
    let total_reversals = 0;
    let total_settled = 0;

    // Track reversals by original transaction type
    const byId = new Map<string, { type: PartnerTxType; amount: number }>();
    for (const r of rows) {
      byId.set(r.id, { type: r.type, amount: r.amount });
    }

    for (const r of rows) {
      if (r.type === 'withdrawal') total_cash += r.amount;
      else if (r.type === 'items') total_items += r.amount;
      else if (r.type === 'expense') total_expenses += r.amount;
      else if (r.type === 'settlement') total_settled += r.amount;
      else if (r.type === 'reversal') total_reversals += r.amount;
    }

    // Withdrawals + items owed by partner, minus expenses paid by partner, minus reversals/settlements
    const balance = total_cash + total_items - total_expenses - total_reversals - total_settled;
    return {
      total_cash,
      total_items,
      total_expenses,
      total_reversals,
      total_settled,
      balance,
    };
  }

  /**
   * Cash withdrawal by a partner from the open cash drawer.
   */
  withdrawCash(params: {
    actorId: string;
    partnerUserId: string;
    amountPiasters: number;
    reason: string;
    partnerPin: string;
    shiftId?: string;
  }): PartnerTransaction {
    const db = getDb();
    const amount = Math.round(params.amountPiasters);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('مبلغ السحب لازم يكون أكبر من صفر');
    }
    const reason = (params.reason || '').trim();
    if (reason.length < 3) {
      throw new Error('سبب السحب إجباري');
    }

    const partner = this.verifyPartnerPin(params.partnerUserId, params.partnerPin);

    const openShift = params.shiftId
      ? (db.prepare("SELECT id, status FROM shifts WHERE id = ?").get(params.shiftId) as
          | { id: string; status: string }
          | undefined)
      : (db
          .prepare("SELECT id, status FROM shifts WHERE status = 'open' ORDER BY opened_at DESC, id DESC LIMIT 1")
          .get() as { id: string; status: string } | undefined);

    if (!openShift || openShift.status !== 'open') {
      throw new Error('لازم تكون فيه وردية مفتوحة لسحب نقدية من الدرج');
    }

    const movementId = uuidv4();
    const txId = uuidv4();
    const now = cairoNowIso();

    const run = db.transaction(() => {
      db.prepare(`
        INSERT INTO cash_movements (id, shift_id, type, amount, reason, user_id, created_at)
        VALUES (?, ?, 'out', ?, ?, ?, ?)
      `).run(movementId, openShift.id, amount, `سحب شريك (${partner.name}): ${reason}`, params.actorId, now);

      db.prepare(`
        INSERT INTO partner_transactions (
          id, partner_user_id, type, amount, cash_movement_id, shift_id,
          reason, created_by, approved_by, created_at
        ) VALUES (?, ?, 'withdrawal', ?, ?, ?, ?, ?, ?, ?)
      `).run(txId, partner.id, amount, movementId, openShift.id, reason, params.actorId, partner.id, now);

      this.audit.log(params.actorId, 'partner_withdrawal', 'partner_transactions', txId, {
        partner_user_id: partner.id,
        partner_name: partner.name,
        amount,
        shift_id: openShift.id,
        reason,
      });
    });

    run();
    logger.info(`Partner withdrawal: ${partner.name} ${amount} piasters`);

    return db.prepare('SELECT * FROM partner_transactions WHERE id = ?').get(txId) as PartnerTransaction;
  }

  /**
   * Expense paid by a partner out of pocket (credits partner's account).
   */
  recordPartnerExpense(params: {
    actorId: string;
    partnerUserId: string;
    amountPiasters: number;
    categoryId: string;
    reason: string;
    partnerPin: string;
  }): PartnerTransaction {
    const db = getDb();
    const amount = Math.round(params.amountPiasters);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('مبلغ المصروف لازم يكون أكبر من صفر');
    }
    const reason = (params.reason || '').trim();
    if (reason.length < 3) {
      throw new Error('وصف المصروف إجباري');
    }
    const partner = this.verifyPartnerPin(params.partnerUserId, params.partnerPin);

    const expenseId = uuidv4();
    const txId = uuidv4();
    const now = cairoNowIso();
    const safeAcct = db.prepare("SELECT id FROM accounts WHERE id = 'acct_safe'").get() as { id: string } | undefined;
    const accountId = safeAcct?.id || (db.prepare('SELECT id FROM accounts LIMIT 1').get() as { id: string }).id;

    const run = db.transaction(() => {
      db.prepare(`
        INSERT INTO expenses (id, category_id, account_id, amount, description, user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(expenseId, params.categoryId, accountId, amount, `مصروف شريك (${partner.name}): ${reason}`, params.actorId, now);

      db.prepare(`
        INSERT INTO partner_transactions (
          id, partner_user_id, type, amount, expense_id, reason, created_by, approved_by, created_at
        ) VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?)
      `).run(txId, partner.id, amount, expenseId, reason, params.actorId, partner.id, now);

      this.audit.log(params.actorId, 'partner_expense', 'partner_transactions', txId, {
        partner_user_id: partner.id,
        amount,
        expense_id: expenseId,
        reason,
      });
    });

    run();
    return db.prepare('SELECT * FROM partner_transactions WHERE id = ?').get(txId) as PartnerTransaction;
  }

  /**
   * Reverse a partner transaction (Owner only, immutable ledger).
   */
  reverseTransaction(ownerId: string, transactionId: string, reason: string): PartnerTransaction {
    const db = getDb();
    const trimmed = (reason || '').trim();
    if (trimmed.length < 5) {
      throw new Error('سبب الحركة العكسية إجباري (٥ حروف على الأقل)');
    }

    const orig = db
      .prepare('SELECT * FROM partner_transactions WHERE id = ?')
      .get(transactionId) as PartnerTransaction | undefined;
    if (!orig) {
      throw new Error('حركة الشريك غير موجودة');
    }
    if (orig.type === 'reversal') {
      throw new Error('لا يمكن عكس حركة عكسية');
    }

    const alreadyReversed = db
      .prepare('SELECT id FROM partner_transactions WHERE reversal_of = ?')
      .get(transactionId);
    if (alreadyReversed) {
      throw new Error('تم عكس هذه الحركة بالفعل');
    }

    const revId = uuidv4();
    const now = cairoNowIso();

    const run = db.transaction(() => {
      db.prepare(`
        INSERT INTO partner_transactions (
          id, partner_user_id, type, amount, order_id, expense_id, cash_movement_id, shift_id,
          reason, created_by, approved_by, reversal_of, created_at
        ) VALUES (?, ?, 'reversal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        revId,
        orig.partner_user_id,
        orig.amount,
        orig.order_id,
        orig.expense_id,
        orig.cash_movement_id,
        orig.shift_id,
        trimmed,
        ownerId,
        ownerId,
        orig.id,
        now
      );

      this.audit.log(ownerId, 'partner_tx_reversed', 'partner_transactions', revId, {
        reversal_of: orig.id,
        partner_user_id: orig.partner_user_id,
        amount: orig.amount,
        reason: trimmed,
      });
    });

    run();
    return db.prepare('SELECT * FROM partner_transactions WHERE id = ?').get(revId) as PartnerTransaction;
  }

  getStatement(partnerId: string, from?: string, to?: string): PartnerStatement {
    const db = getDb();
    const partner = db
      .prepare("SELECT id, name, active FROM users WHERE id = ? AND role = 'partner' AND deleted_at IS NULL")
      .get(partnerId) as { id: string; name: string; active: number } | undefined;

    if (!partner) {
      throw new Error('الشريك غير موجود');
    }

    const conds = ['partner_user_id = ?'];
    const params: unknown[] = [partnerId];
    if (from) {
      conds.push('created_at >= ?');
      params.push(from);
    }
    if (to) {
      conds.push('created_at <= ?');
      params.push(to);
    }

    const transactions = db
      .prepare(
        `SELECT * FROM partner_transactions WHERE ${conds.join(' AND ')} ORDER BY created_at DESC, id DESC`
      )
      .all(...params) as PartnerTransaction[];

    const totals = this.computeTotals(partnerId, from, to);

    const settlements = db
      .prepare(
        `SELECT id, period_start, period_end, total_cash, total_items, total_expenses, balance_after, signed_name, created_at
         FROM partner_settlements
         WHERE partner_user_id = ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(partnerId) as PartnerStatement['settlements'];

    return {
      partner,
      transactions,
      totals,
      settlements,
    };
  }

  comparePartners(from?: string, to?: string) {
    return this.listPartners().map((p) => ({
      partner: { id: p.id, name: p.name, active: p.active },
      ...this.computeTotals(p.id, from, to),
    }));
  }

  /**
   * Monthly settlement: zeroes out the partner's unsettled balance and records a signed settlement.
   */
  settlePartner(params: {
    ownerId: string;
    partnerId: string;
    periodStart: string;
    periodEnd: string;
    signedName: string;
    ownerPin: string;
  }) {
    const db = getDb();
    const owner = db
      .prepare("SELECT id, pin_hash FROM users WHERE id = ? AND role = 'owner' AND deleted_at IS NULL AND active = 1")
      .get(params.ownerId) as { id: string; pin_hash: string } | undefined;
    if (!owner || !verifyPin(params.ownerPin, owner.pin_hash)) {
      throw new Error('الرقم السري للمالك غير صحيح');
    }

    const signedName = (params.signedName || '').trim();
    if (signedName.length < 2) {
      throw new Error('اسم التوقيع إجباري للتسوية');
    }

    const totals = this.computeTotals(params.partnerId);
    const settlementId = uuidv4();
    const now = cairoNowIso();

    const run = db.transaction(() => {
      if (totals.balance > 0) {
        db.prepare(`
          INSERT INTO partner_transactions (
            id, partner_user_id, type, amount, reason, created_by, approved_by, created_at
          ) VALUES (?, ?, 'settlement', ?, ?, ?, ?, ?)
        `).run(
          uuidv4(),
          params.partnerId,
          totals.balance,
          `تسوية فترة (${params.periodStart} - ${params.periodEnd}) بتوقيع: ${signedName}`,
          params.ownerId,
          params.ownerId,
          now
        );
      }

      db.prepare(`
        INSERT INTO partner_settlements (
          id, partner_user_id, period_start, period_end,
          total_cash, total_items, total_expenses, balance_after, signed_name,
          created_by, approved_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      `).run(
        settlementId,
        params.partnerId,
        params.periodStart,
        params.periodEnd,
        totals.total_cash,
        totals.total_items,
        totals.total_expenses,
        signedName,
        params.ownerId,
        params.ownerId,
        now
      );

      this.audit.log(params.ownerId, 'partner_settled', 'partner_settlements', settlementId, {
        partner_user_id: params.partnerId,
        period_start: params.periodStart,
        period_end: params.periodEnd,
        settled_amount: totals.balance,
        signed_name: signedName,
      });
    });

    run();
    return {
      settlementId,
      settledAmount: totals.balance,
      balanceAfter: 0,
      createdAtCairo: cairoDisplay(now),
    };
  }
}
