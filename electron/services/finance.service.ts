/**
 * Agina POS - Finance & Money In/Out Service (SOP Section 7.11)
 * 
 * Manages accounts (drawer, safe, bank, wallet), expense recording with
 * drawer limit checks, other income, internal account transfers, and cash flow.
 * All amounts strictly in integer piasters.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { logger } from './logger';
import { SettingsService } from './settings.service';

export interface ExpenseInput {
  category_id: string;
  amount: number; // piasters
  account_id: string;
  payee?: string;
  supplier_id?: string;
  note?: string;
}

export interface IncomeInput {
  category: string; // 'catering', 'scrap', 'capital', 'loan', 'other'
  amount: number; // piasters
  account_id: string;
  note?: string;
}

export interface TransferInput {
  from_account_id: string;
  to_account_id: string;
  amount: number; // piasters
  reason?: string;
}

export class FinanceService {
  private settingsService: SettingsService;

  constructor() {
    this.settingsService = new SettingsService();
  }

  /**
   * List all accounts with balances
   */
  listAccounts() {
    const db = getDb();
    return db.prepare(`
      SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY created_at ASC
    `).all() as any[];
  }

  /**
   * List expense categories
   */
  listExpenseCategories() {
    const db = getDb();
    return db.prepare(`
      SELECT * FROM expense_categories WHERE deleted_at IS NULL ORDER BY sort_order ASC
    `).all() as any[];
  }

  /**
   * Record a new expense
   */
  recordExpense(userId: string, data: ExpenseInput) {
    if (data.amount <= 0) {
      throw new Error('يجب أن يكون مبلغ المصروف أكبر من صفر');
    }

    const db = getDb();
    const id = uuidv4();
    const transId = uuidv4();

    // Check drawer max expense policy if paying from drawer
    if (data.account_id === 'acct_drawer') {
      const maxDrawerExpense = Number(this.settingsService.get('max_drawer_expense') || 50000);
      if (data.amount > maxDrawerExpense) {
        logger.warn(`Drawer expense ${data.amount} exceeds configured limit ${maxDrawerExpense}`);
      }
    }

    const execute = db.transaction(() => {
      // 1. Insert into expenses
      db.prepare(`
        INSERT INTO expenses (
          id, category_id, amount, account_id, payee, supplier_id, note, user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        data.category_id,
        data.amount,
        data.account_id,
        data.payee || null,
        data.supplier_id || null,
        data.note || null,
        userId
      );

      // 2. Insert into account_transactions (direction: out)
      db.prepare(`
        INSERT INTO account_transactions (
          id, account_id, direction, amount, category_id, ref_type, ref_id, note, user_id
        ) VALUES (?, ?, 'out', ?, ?, 'expense', ?, ?, ?)
      `).run(
        transId,
        data.account_id,
        data.amount,
        data.category_id,
        id,
        data.note || null,
        userId
      );

      // 3. Decrement account cached balance
      db.prepare(`
        UPDATE accounts
        SET current_balance = current_balance - ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(data.amount, data.account_id);
    });

    execute();
    logger.info(`Expense recorded: ${data.amount} piasters from ${data.account_id} (${id})`);
    return { id, success: true };
  }

  /**
   * Record other income
   */
  recordIncome(userId: string, data: IncomeInput) {
    if (data.amount <= 0) {
      throw new Error('يجب أن يكون مبلغ الإيراد أكبر من صفر');
    }

    const db = getDb();
    const id = uuidv4();
    const transId = uuidv4();

    const execute = db.transaction(() => {
      db.prepare(`
        INSERT INTO income_entries (
          id, category, amount, account_id, note, user_id
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, data.category, data.amount, data.account_id, data.note || null, userId);

      db.prepare(`
        INSERT INTO account_transactions (
          id, account_id, direction, amount, ref_type, ref_id, note, user_id
        ) VALUES (?, ?, 'in', ?, 'income', ?, ?, ?)
      `).run(transId, data.account_id, data.amount, id, data.note || null, userId);

      db.prepare(`
        UPDATE accounts
        SET current_balance = current_balance + ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(data.amount, data.account_id);
    });

    execute();
    logger.info(`Income recorded: ${data.amount} piasters to ${data.account_id} (${id})`);
    return { id, success: true };
  }

  /**
   * Internal transfer between accounts (e.g. drawer drop to safe)
   */
  recordTransfer(userId: string, data: TransferInput) {
    if (data.amount <= 0) {
      throw new Error('يجب أن يكون مبلغ التحويل أكبر من صفر');
    }
    if (data.from_account_id === data.to_account_id) {
      throw new Error('لا يمكن التحويل لنفس الحساب');
    }

    const db = getDb();
    const transferId = uuidv4();
    const outTransId = uuidv4();
    const inTransId = uuidv4();

    const execute = db.transaction(() => {
      // Insert transfer record
      db.prepare(`
        INSERT INTO account_transfers (
          id, from_account_id, to_account_id, amount, reason, user_id
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        transferId,
        data.from_account_id,
        data.to_account_id,
        data.amount,
        data.reason || null,
        userId
      );

      // Out transaction
      db.prepare(`
        INSERT INTO account_transactions (
          id, account_id, direction, amount, ref_type, ref_id, note, user_id
        ) VALUES (?, ?, 'out', ?, 'transfer', ?, ?, ?)
      `).run(outTransId, data.from_account_id, data.amount, transferId, data.reason || null, userId);

      // In transaction
      db.prepare(`
        INSERT INTO account_transactions (
          id, account_id, direction, amount, ref_type, ref_id, note, user_id
        ) VALUES (?, ?, 'in', ?, 'transfer', ?, ?, ?)
      `).run(inTransId, data.to_account_id, data.amount, transferId, data.reason || null, userId);

      // Adjust balances
      db.prepare(`
        UPDATE accounts SET current_balance = current_balance - ?, updated_at = datetime('now') WHERE id = ?
      `).run(data.amount, data.from_account_id);

      db.prepare(`
        UPDATE accounts SET current_balance = current_balance + ?, updated_at = datetime('now') WHERE id = ?
      `).run(data.amount, data.to_account_id);
    });

    execute();
    logger.info(`Transfer completed: ${data.amount} piasters from ${data.from_account_id} to ${data.to_account_id}`);
    return { success: true, transferId };
  }

  /**
   * List expenses with filters
   */
  listExpenses(filter?: { startDate?: string; endDate?: string; categoryId?: string; accountId?: string }) {
    const db = getDb();
    let query = `
      SELECT
        e.*,
        ec.name_ar as category_name,
        a.name_ar as account_name,
        u.name as user_name
      FROM expenses e
      JOIN expense_categories ec ON ec.id = e.category_id
      JOIN accounts a ON a.id = e.account_id
      JOIN users u ON u.id = e.user_id
      WHERE e.deleted_at IS NULL
    `;
    const params: unknown[] = [];

    if (filter?.startDate) {
      query += ` AND e.date >= ?`;
      params.push(filter.startDate);
    }
    if (filter?.endDate) {
      query += ` AND e.date <= ?`;
      params.push(filter.endDate);
    }
    if (filter?.categoryId) {
      query += ` AND e.category_id = ?`;
      params.push(filter.categoryId);
    }
    if (filter?.accountId) {
      query += ` AND e.account_id = ?`;
      params.push(filter.accountId);
    }

    query += ` ORDER BY e.created_at DESC, e.id DESC`;
    return db.prepare(query).all(...params) as any[];
  }
}
