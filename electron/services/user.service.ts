/**
 * Agina POS - User Management & Authentication Service
 * 
 * Handles user CRUD, roles, PIN verification, and setup wizard onboarding.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { hashPin, verifyPin } from './crypto.util';
import { AuditService } from './audit.service';
import { cairoDayKey, cairoNowIso } from '../util/cairo';
import { logger } from './logger';

export type UserRole = 'owner' | 'manager' | 'cashier' | 'partner';

export interface User {
  id: string;
  name: string;
  role: UserRole;
  active: number;
  max_discount_percent: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface UserWithPin extends User {
  pin_hash: string;
}

interface LockoutState {
  attempts: number;
  lockedUntil: number;
  lockCount: number;
  totalFailed?: number;
}

const MAX_PIN_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 60 * 1000; // 60 seconds
const MAX_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

function getLockoutState(userId: string): LockoutState | null {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT value_json FROM app_state WHERE key = ?')
      .get(`pin_lockout:${userId}`) as { value_json: string | null } | undefined;
    if (!row?.value_json) return null;
    return JSON.parse(row.value_json) as LockoutState;
  } catch {
    return null;
  }
}

function saveLockoutState(userId: string, state: LockoutState | null): void {
  const db = getDb();
  const key = `pin_lockout:${userId}`;
  if (!state) {
    db.prepare('DELETE FROM app_state WHERE key = ?').run(key);
    return;
  }
  db.prepare(`
    INSERT INTO app_state (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(state), cairoNowIso());
}

export function resetPinLockouts(): void {
  try {
    const db = getDb();
    db.prepare("DELETE FROM app_state WHERE key LIKE 'pin_lockout:%'").run();
  } catch {
    // DB may not be initialized in some unit teardowns
  }
}

/**
 * Validate PIN strength per Phase 3 policy:
 * - owner / manager / partner: >= 6 digits
 * - cashier: >= 4 digits
 * - reject repeated digits (e.g. 0000, 111111)
 * - reject sequential ascending/descending digits (e.g. 1234, 4321, 123456)
 */
export function validatePinStrength(pin: string, role: string): void {
  const minLen = role === 'cashier' ? 4 : 6;
  if (!pin || !/^\d+$/.test(pin) || pin.length < minLen || pin.length > 8) {
    throw new Error(
      role === 'cashier'
        ? 'الرقم السري للكاشير لازم يكون من ٤ إلى ٨ أرقام'
        : 'الرقم السري للمالك والمدير والشريك لازم يكون ٦ أرقام على الأقل'
    );
  }
  if (/^(\d)\1+$/.test(pin)) {
    throw new Error('ممنوع استخدام أرقام مكررة في الرقم السري (مثل 0000 أو 111111)');
  }
  const asc = '0123456789';
  const desc = '9876543210';
  if (asc.includes(pin) || desc.includes(pin)) {
    throw new Error('ممنوع استخدام أرقام متسلسلة في الرقم السري (مثل 1234 أو 123456)');
  }
}

export class UserService {
  private audit = new AuditService();

  /**
   * Check if any active owner exists in the database
   */
  hasOwner(): boolean {
    const db = getDb();
    const row = db.prepare(`
      SELECT count(*) as count FROM users 
      WHERE role = 'owner' AND deleted_at IS NULL AND active = 1
    `).get() as { count: number };
    return row.count > 0;
  }

  /**
   * Get all users (active AND deactivated, without exposing pin_hash)
   */
  listUsers(): User[] {
    const db = getDb();
    return db.prepare(`
      SELECT id, name, role, active, max_discount_percent, created_at, updated_at, deleted_at 
      FROM users 
      WHERE deleted_at IS NULL 
      ORDER BY 
        active DESC,
        CASE role 
          WHEN 'owner' THEN 1 
          WHEN 'manager' THEN 2 
          WHEN 'cashier' THEN 3 
          ELSE 4 
        END, name ASC
    `).all() as User[];
  }

  /**
   * Authenticate a user by ID and PIN
   */
  authenticate(userId: string, pin: string): { success: boolean; user?: User; error?: string } {
    const db = getDb();
    const user = db.prepare(`
      SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1
    `).get(userId) as UserWithPin | undefined;

    if (!user) {
      return { success: false, error: 'User not found or inactive' };
    }

    // Check persistent brute-force lockout before expensive scrypt/pbkdf2 check
    const now = Date.now();
    const state = getLockoutState(userId);
    if (state && state.lockedUntil > now) {
      const remainingSec = Math.ceil((state.lockedUntil - now) / 1000);
      this.audit.log(userId, 'login_blocked_locked', 'users', userId, { remaining_sec: remainingSec });
      return {
        success: false,
        error: `الحساب مقفل مؤقتاً بسبب محاولات خاطئة متكررة. حاول بعد ${remainingSec} ثانية`,
      };
    }

    const isValid = verifyPin(pin, user.pin_hash);
    if (!isValid) {
      const prev = state || { attempts: 0, lockedUntil: 0, lockCount: 0, totalFailed: 0 };
      const attempts = prev.attempts + 1;
      const totalFailed = (prev.totalFailed ?? 0) + 1;

      if (totalFailed >= 10) {
        this.audit.log(
          userId,
          'login_lockout_alert',
          'users',
          userId,
          { total_failed: totalFailed, severity: 'high' },
          { severity: 'high' }
        );
      }

      if (attempts >= MAX_PIN_ATTEMPTS) {
        const lockCount = prev.lockCount + 1;
        const duration = Math.min(BASE_LOCKOUT_MS * lockCount, MAX_LOCKOUT_MS);
        saveLockoutState(userId, { attempts: 0, lockedUntil: now + duration, lockCount, totalFailed });
        this.audit.log(userId, 'login_locked', 'users', userId, { duration_ms: duration, lock_count: lockCount });
        const sec = Math.ceil(duration / 1000);
        return {
          success: false,
          error: `تم قفل المحاولات لمدة ${sec} ثانية بعد ${MAX_PIN_ATTEMPTS} محاولات خاطئة`,
        };
      }
      saveLockoutState(userId, { attempts, lockedUntil: 0, lockCount: prev.lockCount, totalFailed });
      this.audit.log(userId, 'login_failed', 'users', userId, { reason: 'wrong_pin', attempts });
      return { success: false, error: `Invalid PIN (${MAX_PIN_ATTEMPTS - attempts} محاولات متبقية)` };
    }

    // Reset lockout on success
    saveLockoutState(userId, null);
    this.audit.log(userId, 'login_success', 'users', userId, { day_key: cairoDayKey() });
    
    // Return user without PIN hash
    const { pin_hash, ...safeUser } = user;
    return { success: true, user: safeUser };
  }

  /**
   * Create an initial owner user during setup wizard
   */
  setupOwner(name: string, pin: string): User {
    const db = getDb();
    if (this.hasOwner()) {
      throw new Error('An owner account already exists');
    }

    if (!pin || !/^\d{4,6}$/.test(pin)) {
      throw new Error('PIN must be between 4 and 6 digits');
    }

    const id = uuidv4();
    const hashed = hashPin(pin);

    db.prepare(`
      INSERT INTO users (id, name, role, pin_hash, active, max_discount_percent, created_at, updated_at)
      VALUES (?, ?, 'owner', ?, 1, 100, datetime('now'), datetime('now'))
    `).run(id, name.trim(), hashed);

    this.audit.log(id, 'setup_owner_created', 'users', id, { name });
    logger.info(`Owner user created: ${name} (${id})`);

    return {
      id,
      name: name.trim(),
      role: 'owner',
      active: 1,
      max_discount_percent: 100,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };
  }

  /**
   * Create a new user (Manager or Cashier)
   */
  createUser(
    creatorUserId: string,
    data: { name: string; role: UserRole; pin: string; max_discount_percent?: number }
  ): User {
    const db = getDb();

    // Only owners can create users
    const creator = db.prepare('SELECT role FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1').get(creatorUserId) as { role: UserRole } | undefined;
    if (!creator || creator.role !== 'owner') {
      throw new Error('Only owners can create users');
    }

    if (!data.name || !data.name.trim()) {
      throw new Error('Name is required');
    }
    if (!['owner', 'manager', 'cashier', 'partner'].includes(data.role)) {
      throw new Error('Invalid role');
    }
    if (!data.pin || !/^\d{4,6}$/.test(data.pin)) {
      throw new Error('PIN must be between 4 and 6 digits');
    }
    // Helper accounts are created as manager/cashier by default
    if (data.role === 'owner') {
      throw new Error('Additional owner accounts are not supported; use manager or cashier');
    }
    if (data.max_discount_percent !== undefined && (data.max_discount_percent < 0 || data.max_discount_percent > 100)) {
      throw new Error('Max discount must be between 0 and 100');
    }
    // Duplicate (non-deleted) name guard
    const dup = db.prepare('SELECT id FROM users WHERE name = ? AND deleted_at IS NULL').get(data.name.trim());
    if (dup) {
      throw new Error('A user with this name already exists');
    }

    const defaultMaxDiscount = data.role === 'manager' ? 25 : data.role === 'partner' ? 0 : 10;
    const maxDiscount = data.role === 'partner' ? 0 : (data.max_discount_percent ?? defaultMaxDiscount);

    const id = uuidv4();
    const hashed = hashPin(data.pin);

    db.prepare(`
      INSERT INTO users (id, name, role, pin_hash, active, max_discount_percent, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, datetime('now'), datetime('now'))
    `).run(id, data.name.trim(), data.role, hashed, maxDiscount);

    this.audit.log(creatorUserId, 'user_created', 'users', id, { name: data.name, role: data.role });
    return {
      id,
      name: data.name.trim(),
      role: data.role,
      active: 1,
      max_discount_percent: maxDiscount,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };
  }

  /**
   * Update an existing user's details or PIN
   */
  updateUser(
    editorUserId: string,
    id: string,
    updates: { name?: string; role?: UserRole; pin?: string; active?: number; max_discount_percent?: number }
  ): void {
    const db = getDb();
    const editor = db.prepare('SELECT role FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1').get(editorUserId) as { role: UserRole } | undefined;
    if (!editor || editor.role !== 'owner') {
      throw new Error('Only owners can update users');
    }

    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserWithPin | undefined;
    if (!existing) {
      throw new Error('User not found');
    }

    // Never allow deactivating the last active owner
    if (existing.role === 'owner' && updates.active !== undefined && updates.active !== 1) {
      const ownerCount = (db.prepare(
        "SELECT count(*) as count FROM users WHERE role = 'owner' AND deleted_at IS NULL AND active = 1"
      ).get() as { count: number }).count;
      if (ownerCount <= 1) {
        throw new Error('Cannot deactivate the only owner account');
      }
    }

    // Never allow escalating a helper account to owner
    if (updates.role === 'owner' && existing.role !== 'owner') {
      throw new Error('Cannot promote a user to owner');
    }
    if (updates.role && !['owner', 'manager', 'cashier', 'partner'].includes(updates.role)) {
      throw new Error('Invalid role');
    }
    if (updates.max_discount_percent !== undefined && (updates.max_discount_percent < 0 || updates.max_discount_percent > 100)) {
      throw new Error('Max discount must be between 0 and 100');
    }
    if (updates.name !== undefined && !updates.name.trim()) {
      throw new Error('Name cannot be empty');
    }

    const fields: string[] = ["updated_at = datetime('now')"];
    const values: unknown[] = [];

    if (updates.name) {
      fields.push('name = ?');
      values.push(updates.name.trim());
    }
    if (updates.role) {
      fields.push('role = ?');
      values.push(updates.role);
    }
    if (updates.pin) {
      if (!/^\d{4,6}$/.test(updates.pin)) {
        throw new Error('PIN must be between 4 and 6 digits');
      }
      fields.push('pin_hash = ?');
      values.push(hashPin(updates.pin));
    }
    if (updates.active !== undefined) {
      fields.push('active = ?');
      values.push(updates.active);
    }
    if (updates.max_discount_percent !== undefined) {
      fields.push('max_discount_percent = ?');
      values.push(updates.max_discount_percent);
    }

    values.push(id);
    db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    this.audit.log(editorUserId, 'user_updated', 'users', id, { updates: Object.keys(updates) });
  }

  /**
   * Soft-delete a user
   */
  deleteUser(deleterUserId: string, id: string): void {
    const db = getDb();
    const deleter = db.prepare('SELECT role FROM users WHERE id = ? AND deleted_at IS NULL AND active = 1').get(deleterUserId) as { role: UserRole } | undefined;
    if (!deleter || deleter.role !== 'owner') {
      throw new Error('Only owners can delete users');
    }

    const existing = db.prepare('SELECT role FROM users WHERE id = ?').get(id) as { role: string } | undefined;
    if (!existing) return;

    if (id === deleterUserId) {
      throw new Error('You cannot delete your own account while logged in');
    }

    if (existing.role === 'owner') {
      const ownerCount = (db.prepare(
        "SELECT count(*) as count FROM users WHERE role = 'owner' AND deleted_at IS NULL AND active = 1"
      ).get() as { count: number }).count;
      if (ownerCount <= 1) {
        throw new Error('Cannot delete the only owner account');
      }
    }

    db.prepare("UPDATE users SET deleted_at = datetime('now'), active = 0 WHERE id = ?").run(id);
    this.audit.log(deleterUserId, 'user_deleted', 'users', id);
  }

  /**
   * Change owner's PIN after verifying the current PIN; writes a new salted hash.
   */
  changeOwnerPin(ownerId: string, currentPin: string, newPin: string): void {
    const db = getDb();
    const owner = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'owner' AND deleted_at IS NULL AND active = 1")
      .get(ownerId) as UserWithPin | undefined;
    if (!owner) {
      throw new Error('حساب المالك غير موجود');
    }
    if (!verifyPin(currentPin, owner.pin_hash)) {
      throw new Error('الرقم السري الحالي غير صحيح');
    }
    validatePinStrength(newPin, 'owner');
    const newHash = hashPin(newPin);
    db.prepare("UPDATE users SET pin_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
      newHash,
      ownerId
    );
    this.audit.log(ownerId, 'owner_pin_changed', 'users', ownerId);
  }
}
