import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { FinanceService } from '../electron/services/finance.service';

describe('Phase F3: Finance & Money In/Out Tracking', () => {
  let testDbPath: string;
  let userService: UserService;
  let financeService: FinanceService;
  let ownerId: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-f3-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();

    userService = new UserService();
    financeService = new FinanceService();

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

  describe('Accounts & Balances', () => {
    it('initializes default system accounts (drawer, safe, bank, wallet)', () => {
      const accounts = financeService.listAccounts();
      expect(accounts.length).toBeGreaterThanOrEqual(4);

      const drawer = accounts.find((a) => a.id === 'acct_drawer');
      const safe = accounts.find((a) => a.id === 'acct_safe');
      const bank = accounts.find((a) => a.id === 'acct_bank');

      expect(drawer).toBeDefined();
      expect(safe).toBeDefined();
      expect(bank).toBeDefined();
    });

    it('loads standard system expense categories', () => {
      const categories = financeService.listExpenseCategories();
      expect(categories.length).toBeGreaterThanOrEqual(10);
      expect(categories.some((c) => c.name_ar.includes('مواد خام'))).toBe(true);
      expect(categories.some((c) => c.name_ar.includes('رواتب'))).toBe(true);
    });
  });

  describe('Expenses Recording', () => {
    it('records an expense, updates balance, and logs transaction', () => {
      const cats = financeService.listExpenseCategories();
      const cat = cats[0];

      const res = financeService.recordExpense(ownerId, {
        category_id: cat.id,
        amount: 25000, // 250 EGP
        account_id: 'acct_drawer',
        payee: 'محل المنظفات',
        note: 'شراء أدوات نظافة للمحل',
      });

      expect(res.success).toBe(true);

      const accounts = financeService.listAccounts();
      const drawer = accounts.find((a) => a.id === 'acct_drawer');
      expect(drawer?.current_balance).toBe(-25000);

      const db = getDb();
      const transactions = db.prepare('SELECT * FROM account_transactions WHERE ref_id = ?').all(res.id);
      expect(transactions.length).toBe(1);
      expect((transactions[0] as any).direction).toBe('out');
      expect((transactions[0] as any).amount).toBe(25000);
    });

    it('rejects invalid non-positive expense amounts', () => {
      const cats = financeService.listExpenseCategories();
      expect(() => {
        financeService.recordExpense(ownerId, {
          category_id: cats[0].id,
          amount: 0,
          account_id: 'acct_drawer',
        });
      }).toThrow();
    });
  });

  describe('Other Income', () => {
    it('records other income and increments account balance', () => {
      const res = financeService.recordIncome(ownerId, {
        category: 'catering',
        amount: 150000, // 1500 EGP
        account_id: 'acct_bank',
        note: 'عربون حفل عيد ميلاد',
      });

      expect(res.success).toBe(true);

      const accounts = financeService.listAccounts();
      const bank = accounts.find((a) => a.id === 'acct_bank');
      expect(bank?.current_balance).toBe(150000);
    });
  });

  describe('Account Transfers (Safe Drops)', () => {
    it('transfers funds between accounts accurately (e.g. drawer to safe drop)', () => {
      // Transfer 500 EGP from drawer to safe
      const res = financeService.recordTransfer(ownerId, {
        from_account_id: 'acct_drawer',
        to_account_id: 'acct_safe',
        amount: 50000,
        reason: 'تنزيل كاش زائد من الدرج إلى الخزنة',
      });

      expect(res.success).toBe(true);

      const accounts = financeService.listAccounts();
      const drawer = accounts.find((a) => a.id === 'acct_drawer');
      const safe = accounts.find((a) => a.id === 'acct_safe');

      expect(drawer?.current_balance).toBe(-50000);
      expect(safe?.current_balance).toBe(50000);
    });

    it('rejects transfer to the same account', () => {
      expect(() => {
        financeService.recordTransfer(ownerId, {
          from_account_id: 'acct_safe',
          to_account_id: 'acct_safe',
          amount: 10000,
        });
      }).toThrow();
    });
  });

  describe('Expenses Listing', () => {
    it('lists recorded expenses with joins and details', () => {
      const cats = financeService.listExpenseCategories();

      financeService.recordExpense(ownerId, {
        category_id: cats[0].id,
        amount: 3000,
        account_id: 'acct_drawer',
        payee: 'أحمد عامل النظافة',
      });

      const list = financeService.listExpenses();
      expect(list.length).toBe(1);
      expect(list[0].category_name).toBeDefined();
      expect(list[0].account_name).toBeDefined();
      expect(list[0].payee).toBe('أحمد عامل النظافة');
    });
  });
});
