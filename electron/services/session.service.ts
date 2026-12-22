/**
 * Agina POS - Main-Process Session & Approval Token Service
 *
 * Holds the authoritative authenticated user session in the Electron main
 * process memory so IPC handlers never trust client-supplied userId/role.
 * Also issues short-lived, single-use approval tokens when a manager/owner
 * verifies their PIN inside a cashier modal (without switching the session).
 */

import crypto from 'crypto';
import type { User, UserRole } from './user.service';

interface ApprovalGrant {
  approverId: string;
  approverName: string;
  role: UserRole;
  expiresAt: number;
  used: boolean;
}

const APPROVAL_TTL_MS = 2 * 60 * 1000; // 2 minutes

let activeSessionUser: User | null = null;
const approvalGrants = new Map<string, ApprovalGrant>();

function pruneExpiredGrants(): void {
  const now = Date.now();
  for (const [token, grant] of approvalGrants.entries()) {
    if (grant.used || grant.expiresAt <= now) {
      approvalGrants.delete(token);
    }
  }
}

export const SessionService = {
  setSession(user: User): void {
    activeSessionUser = user;
  },

  getSession(): User | null {
    return activeSessionUser;
  },

  clearSession(): void {
    activeSessionUser = null;
    approvalGrants.clear();
  },

  issueApprovalToken(approver: User): string {
    pruneExpiredGrants();
    const token = crypto.randomBytes(24).toString('hex');
    approvalGrants.set(token, {
      approverId: approver.id,
      approverName: approver.name,
      role: approver.role,
      expiresAt: Date.now() + APPROVAL_TTL_MS,
      used: false,
    });
    return token;
  },

  consumeApprovalToken(
    token: string | undefined | null,
    allowedRoles: UserRole[] = ['owner', 'manager']
  ): ApprovalGrant | null {
    if (!token || typeof token !== 'string') return null;
    pruneExpiredGrants();
    const grant = approvalGrants.get(token);
    if (!grant || grant.used || grant.expiresAt <= Date.now()) {
      return null;
    }
    if (!allowedRoles.includes(grant.role)) {
      return null;
    }
    grant.used = true;
    approvalGrants.delete(token);
    return grant;
  },
};
