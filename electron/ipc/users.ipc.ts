/**
 * Agina POS - Users IPC Handlers
 */

import { UserService, UserRole, validatePinStrength } from '../services/user.service';
import { SessionService } from '../services/session.service';
import { AuditService } from '../services/audit.service';
import { cairoDayKey } from '../util/cairo';
import { isManagerRole } from './auth-guard';
import { guardedHandle } from './permissions';
import { userCreateSchema } from './schemas';

export function registerUsersHandlers(): void {
  const userService = new UserService();
  const auditService = new AuditService();

  guardedHandle('auth:logout', () => {
    const prev = SessionService.getSession();
    if (prev) {
      auditService.log(prev.id, 'attendance_logout', 'users', prev.id, { day_key: cairoDayKey() });
    }
    SessionService.clearSession();
    return { success: true };
  });

  guardedHandle('auth:getSession', () => {
    return SessionService.getSession();
  });

  guardedHandle('users:hasOwner', () => {
    return userService.hasOwner();
  });

  guardedHandle('users:list', () => {
    // Public pre-login picker: returns SafeUser[] (never pin_hash)
    return userService.listUsers();
  });

  guardedHandle(
    'users:authenticate',
    (_event, userId: string, pin: string, purpose: 'login' | 'approval' = 'login') => {
      const result = userService.authenticate(userId, pin);
      if (!result.success || !result.user) {
        return result;
      }

      if (purpose === 'approval') {
        if (!isManagerRole(result.user.role)) {
          return { success: false, error: 'الموافقة تتطلب حساب مدير أو مالك' };
        }
        const approvalToken = SessionService.issueApprovalToken(result.user);
        return { success: true, user: result.user, approvalToken };
      }

      SessionService.setSession(result.user);
      auditService.log(result.user.id, 'attendance_login', 'users', result.user.id, {
        day_key: cairoDayKey(),
      });
      return result;
    }
  );

  guardedHandle('users:setupOwner', (_event, name: string, pin: string) => {
    validatePinStrength(pin, 'owner');
    const owner = userService.setupOwner(name, pin);
    SessionService.setSession(owner);
    return owner;
  });

  guardedHandle(
    'users:create',
    (
      _event,
      _creatorUserId: string,
      data: { name: string; role: UserRole; pin: string; max_discount_percent?: number }
    ) => {
      const session = SessionService.getSession()!;
      const parsed = userCreateSchema.safeParse(data);
      if (!parsed.success) {
        throw new Error(parsed.error.issues.map((i) => i.message).join('، '));
      }
      validatePinStrength(data.pin, data.role);
      return userService.createUser(session.id, data);
    }
  );

  guardedHandle(
    'users:update',
    (
      _event,
      _editorUserId: string,
      id: string,
      updates: { name?: string; role?: UserRole; pin?: string; active?: number; max_discount_percent?: number }
    ) => {
      const session = SessionService.getSession()!;
      if (updates.pin) {
        const targetRole = updates.role || 'manager';
        validatePinStrength(updates.pin, targetRole);
      }
      userService.updateUser(session.id, id, updates);
      return { success: true };
    }
  );

  guardedHandle('users:delete', (_event, _deleterUserId: string, id: string) => {
    const session = SessionService.getSession()!;
    userService.deleteUser(session.id, id);
    return { success: true };
  });

  guardedHandle('users:changeOwnerPin', (_event, currentPin: string, newPin: string) => {
    const session = SessionService.getSession()!;
    userService.changeOwnerPin(session.id, currentPin, newPin);
    return { success: true };
  });
}
