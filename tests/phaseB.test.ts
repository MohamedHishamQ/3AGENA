import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { hashPin, verifyPin } from '../electron/services/crypto.util';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { ShiftService } from '../electron/services/shift.service';

describe('Phase B: Crypto, Users & Shifts Business Logic', () => {
  let testDbPath: string;

  beforeEach(() => {
    testDbPath = path.join(os.tmpdir(), `agina-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    initDatabase(testDbPath);
    runMigrations();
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

  describe('Crypto PIN Hashing', () => {
    it('should hash a PIN and verify correctly', () => {
      const pin = '1234';
      const hash = hashPin(pin);
      expect(hash).toContain(':');
      expect(verifyPin(pin, hash)).toBe(true);
      expect(verifyPin('0000', hash)).toBe(false);
      expect(verifyPin('12345', hash)).toBe(false);
    });

    it('should generate unique salts for the same PIN', () => {
      const pin = '9999';
      const hash1 = hashPin(pin);
      const hash2 = hashPin(pin);
      expect(hash1).not.toBe(hash2);
      expect(verifyPin(pin, hash1)).toBe(true);
      expect(verifyPin(pin, hash2)).toBe(true);
    });
  });

  describe('User Service & Setup Wizard', () => {
    it('should initially have no owner', () => {
      const userService = new UserService();
      expect(userService.hasOwner()).toBe(false);
    });

    it('should create an owner during setup', () => {
      const userService = new UserService();
      const owner = userService.setupOwner('أحمد المالك', '1234');
      expect(owner.name).toBe('أحمد المالك');
      expect(owner.role).toBe('owner');
      expect(userService.hasOwner()).toBe(true);
    });

    it('should reject creating a second owner via setupOwner', () => {
      const userService = new UserService();
      userService.setupOwner('المالك الأول', '1111');
      expect(() => userService.setupOwner('مالك ثان', '2222')).toThrow();
    });

    it('should authenticate user with valid PIN', () => {
      const userService = new UserService();
      const owner = userService.setupOwner('عمر الكاشير', '5678');
      
      const successAuth = userService.authenticate(owner.id, '5678');
      expect(successAuth.success).toBe(true);
      expect(successAuth.user?.name).toBe('عمر الكاشير');

      const failedAuth = userService.authenticate(owner.id, '0000');
      expect(failedAuth.success).toBe(false);
      expect(failedAuth.user).toBeUndefined();
    });
  });

  describe('Shift Service Math & Rules', () => {
    it('should open shift with opening cash', () => {
      const userService = new UserService();
      const owner = userService.setupOwner('المالك', '1234');
      const shiftService = new ShiftService();

      expect(shiftService.getCurrentShift()).toBeNull();

      // Open shift with 500 EGP = 50,000 piasters
      const shift = shiftService.openShift(owner.id, 50000, 'وردية الصباح');
      expect(shift.status).toBe('open');
      expect(shift.opening_cash).toBe(50000);

      const current = shiftService.getCurrentShift();
      expect(current?.id).toBe(shift.id);
    });

    it('should prevent opening multiple concurrent shifts on one terminal', () => {
      const userService = new UserService();
      const owner = userService.setupOwner('المالك', '1234');
      const shiftService = new ShiftService();

      shiftService.openShift(owner.id, 10000);
      expect(() => shiftService.openShift(owner.id, 20000)).toThrow(/already an open shift/);
    });

    it('should correctly calculate expected cash with cash in and cash out', () => {
      const userService = new UserService();
      const owner = userService.setupOwner('المالك', '1234');
      const shiftService = new ShiftService();

      // Opening: 500 EGP (50000 piasters)
      const shift = shiftService.openShift(owner.id, 50000);

      // Cash In: +100 EGP (10000 piasters)
      shiftService.addCashMovement(shift.id, owner.id, 'in', 10000, 'فكة إضافية');

      // Cash Out: -50 EGP (5000 piasters) for ice
      shiftService.addCashMovement(shift.id, owner.id, 'out', 5000, 'شراء ثلج');

      const summary = shiftService.getShiftSummary(shift.id);
      // Expected = 50000 + 10000 - 5000 = 55000 piasters (550 EGP)
      expect(summary.opening_cash).toBe(50000);
      expect(summary.cash_in).toBe(10000);
      expect(summary.cash_out).toBe(5000);
      expect(summary.expected_cash).toBe(55000);

      // Close shift with counted 540 EGP (54000 piasters) -> deficit of -10 EGP (-1000 piasters)
      const closed = shiftService.closeShift(shift.id, owner.id, 54000, 'عجز 10 جنيه');
      expect(closed.shift.status).toBe('closed');
      expect(closed.counted_cash).toBe(54000);
      expect(closed.expected_cash).toBe(55000);
      expect(closed.difference).toBe(-1000);

      // Verify no open shift remains
      expect(shiftService.getCurrentShift()).toBeNull();
    });
  });
});
