/**
 * Agina POS - Phase 0 Security Hardening Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDatabase, closeDatabase, getDb } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService, resetPinLockouts } from '../electron/services/user.service';
import { SessionService } from '../electron/services/session.service';
import { requireSession, requireManagerOrOwner, requireOwner } from '../electron/ipc/auth-guard';
import { esc } from '../electron/printing/digits';
import { OrderService } from '../electron/services/order.service';

describe('Phase 0 Security Hardening', () => {
  let tmpDir: string;
  let dbPath: string;
  let userService: UserService;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-sec-'));
    dbPath = path.join(tmpDir, 'test.db');
    initDatabase(dbPath);
    runMigrations(getDb());
    resetPinLockouts();
    SessionService.clearSession();
    userService = new UserService();
  });

  afterEach(() => {
    SessionService.clearSession();
    resetPinLockouts();
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('escapes single quotes and HTML special chars in esc()', () => {
    expect(esc(`O'Brien <script>"&"</script>`)).toBe(
      `O&#39;Brien &lt;script&gt;&quot;&amp;&quot;&lt;/script&gt;`
    );
  });

  it('locks PIN login after 5 failed attempts and clears lockout on valid login after reset', () => {
    const owner = userService.setupOwner('المالك', '1234');
    for (let i = 0; i < 4; i++) {
      const res = userService.authenticate(owner.id, '0000');
      expect(res.success).toBe(false);
    }
    const fifth = userService.authenticate(owner.id, '0000');
    expect(fifth.success).toBe(false);
    expect(fifth.error).toContain('قفل');

    // Even the correct PIN is rejected while locked out
    const blocked = userService.authenticate(owner.id, '1234');
    expect(blocked.success).toBe(false);
    expect(blocked.error).toContain('مقفل');

    resetPinLockouts();
    const ok = userService.authenticate(owner.id, '1234');
    expect(ok.success).toBe(true);
  });

  it('rejects weak/non-numeric PINs in setupOwner and createUser', () => {
    expect(() => userService.setupOwner('المالك', '12')).toThrow();
    expect(() => userService.setupOwner('المالك', 'abcd')).toThrow();
    const owner = userService.setupOwner('المالك', '1234');
    expect(() =>
      userService.createUser(owner.id, { name: 'كاشير', role: 'cashier', pin: '1234567' })
    ).toThrow();
  });

  it('enforces SessionService and auth-guard roles', () => {
    expect(() => requireSession()).toThrow();
    const owner = userService.setupOwner('المالك', '1234');
    const cashier = userService.createUser(owner.id, {
      name: 'كاشير',
      role: 'cashier',
      pin: '5678',
    });

    SessionService.setSession(cashier);
    expect(requireSession().id).toBe(cashier.id);
    expect(() => requireManagerOrOwner()).toThrow();
    expect(() => requireOwner()).toThrow();

    SessionService.setSession(owner);
    expect(requireManagerOrOwner().id).toBe(owner.id);
    expect(requireOwner().id).toBe(owner.id);

    SessionService.clearSession();
    expect(() => requireSession()).toThrow();
  });

  it('issues single-use approval tokens only for manager/owner roles', () => {
    const owner = userService.setupOwner('المالك', '1234');
    const cashier = userService.createUser(owner.id, {
      name: 'كاشير',
      role: 'cashier',
      pin: '5678',
    });

    const token = SessionService.issueApprovalToken(owner);
    // Reject if cashier role is not allowed
    expect(SessionService.consumeApprovalToken(token, ['owner', 'manager'])?.approverId).toBe(
      owner.id
    );
    // Single-use: second consume must fail
    expect(SessionService.consumeApprovalToken(token, ['owner', 'manager'])).toBeNull();

    const cashierToken = SessionService.issueApprovalToken(cashier);
    expect(SessionService.consumeApprovalToken(cashierToken, ['owner', 'manager'])).toBeNull();
  });

  it('safely handles parameterized LIMIT in listOrderHistory', () => {
    const orderService = new OrderService();
    const rows = orderService.listOrderHistory({ limit: 5 });
    expect(Array.isArray(rows)).toBe(true);
    // Malicious/non-numeric limit does not cause SQL error
    const safeRows = orderService.listOrderHistory({ limit: '10; DROP TABLE orders;--' as any });
    expect(Array.isArray(safeRows)).toBe(true);
  });
});
