/**
 * Agina POS - Users IPC Handlers
 */

import { ipcMain } from 'electron';
import { UserService, UserRole } from '../services/user.service';
import { SessionService } from '../services/session.service';
import { requireOwner, isManagerRole } from './auth-guard';

export function registerUsersHandlers(): void {
  const userService = new UserService();

  ipcMain.handle('auth:logout', () => {
    SessionService.clearSession();
    return { success: true };
  });

  ipcMain.handle('auth:getSession', () => {
    return SessionService.getSession();
  });

  ipcMain.handle('users:hasOwner', () => {
    return userService.hasOwner();
  });

  ipcMain.handle('users:list', () => {
    // Public pre-login picker: returns SafeUser[] (never pin_hash)
    return userService.listUsers();
  });

  ipcMain.handle(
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
      return result;
    }
  );

  ipcMain.handle('users:setupOwner', (_event, name: string, pin: string) => {
    const owner = userService.setupOwner(name, pin);
    SessionService.setSession(owner);
    return owner;
  });

  ipcMain.handle(
    'users:create',
    (_event, _creatorUserId: string, data: { name: string; role: UserRole; pin: string; max_discount_percent?: number }) => {
      const session = requireOwner();
      return userService.createUser(session.id, data);
    }
  );

  ipcMain.handle(
    'users:update',
    (
      _event,
      _editorUserId: string,
      id: string,
      updates: { name?: string; role?: UserRole; pin?: string; active?: number; max_discount_percent?: number }
    ) => {
      const session = requireOwner();
      userService.updateUser(session.id, id, updates);
      return { success: true };
    }
  );

  ipcMain.handle('users:delete', (_event, _deleterUserId: string, id: string) => {
    const session = requireOwner();
    userService.deleteUser(session.id, id);
    return { success: true };
  });
}
