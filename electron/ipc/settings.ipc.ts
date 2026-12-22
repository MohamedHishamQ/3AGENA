/**
 * Agina POS - Settings IPC Handlers
 */

import { ipcMain } from 'electron';
import { SettingsService } from '../services/settings.service';
import { UserService } from '../services/user.service';
import { SessionService } from '../services/session.service';
import { requireManagerOrOwner, requireSession } from './auth-guard';

const PRE_LOGIN_READ_KEYS = new Set([
  'restaurant_name',
  'restaurant_address',
  'restaurant_phone',
  'tax_number',
  'language',
  'idle_timeout_minutes',
  'idle_lock_minutes',
  'setup_complete',
]);

const SETUP_WRITE_KEYS = new Set([
  'restaurant_name',
  'restaurant_address',
  'restaurant_phone',
  'tax_number',
  'receipt_footer',
  'language',
  'idle_timeout_minutes',
  'idle_lock_minutes',
  'setup_complete',
  'tax_enabled',
  'tax_percent',
  'tax_inclusive',
  'service_charge_enabled',
  'service_charge_percent',
  'service_charge_dine_in_only',
  'rounding_rule',
  'default_delivery_fee',
  'receipt_printer',
  'kitchen_printer',
  'paper_width',
  'print_method',
]);

export function registerSettingsHandlers(): void {
  const settingsService = new SettingsService();
  const userService = new UserService();

  ipcMain.handle('settings:get', (_event, key: string) => {
    if (!SessionService.getSession()) {
      if (!PRE_LOGIN_READ_KEYS.has(key)) {
        throw new Error('غير مصرح — يرجى تسجيل الدخول أولاً');
      }
    }
    return settingsService.get(key);
  });

  ipcMain.handle('settings:set', (_event, key: string, value: unknown) => {
    if (!SessionService.getSession() && !userService.hasOwner()) {
      if (!SETUP_WRITE_KEYS.has(key)) {
        throw new Error('غير مصرح بتعديل هذا الإعداد أثناء الإعداد الأولي');
      }
      settingsService.set(key, value);
      return;
    }
    requireManagerOrOwner();
    settingsService.set(key, value);
  });

  ipcMain.handle('settings:getAll', () => {
    requireSession();
    return settingsService.getAll();
  });
}
