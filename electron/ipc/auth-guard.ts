/**
 * Agina POS - IPC Authorization Guard
 *
 * Centralizes session verification and role checks for Electron IPC handlers.
 */

import { SessionService } from '../services/session.service';
import type { User, UserRole } from '../services/user.service';

export function requireSession(): User {
  const user = SessionService.getSession();
  if (!user) {
    throw new Error('غير مصرح — يرجى تسجيل الدخول أولاً');
  }
  return user;
}

export function requireRoles(allowed: UserRole[]): User {
  const user = requireSession();
  if (!allowed.includes(user.role)) {
    throw new Error('ليست لديك صلاحية لتنفيذ هذا الإجراء');
  }
  return user;
}

export function requireOwner(): User {
  return requireRoles(['owner']);
}

export function requireManagerOrOwner(): User {
  return requireRoles(['owner', 'manager']);
}

export function isManagerRole(role: UserRole | string | null | undefined): boolean {
  return role === 'owner' || role === 'manager';
}
