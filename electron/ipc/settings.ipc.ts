/**
 * Agina POS - Settings IPC Handlers
 */

import { SettingsService } from '../services/settings.service';
import { UserService } from '../services/user.service';
import { SessionService } from '../services/session.service';
import { requireOwner } from './auth-guard';
import { guardedHandle } from './permissions';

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

  guardedHandle('settings:get', (_event, key: string) => {
    if (!SessionService.getSession()) {
      if (!PRE_LOGIN_READ_KEYS.has(key)) {
        throw new Error('غير مصرح — يرجى تسجيل الدخول أولاً');
      }
    }
    return settingsService.get(key);
  });

  guardedHandle('settings:set', (_event, key: string, value: unknown) => {
    // Sole exception: initial setup before an owner account exists
    if (!SessionService.getSession() && !userService.hasOwner()) {
      if (!SETUP_WRITE_KEYS.has(key)) {
        throw new Error('غير مصرح بتعديل هذا الإعداد أثناء الإعداد الأولي');
      }
      settingsService.set(key, value);
      return;
    }
    requireOwner();
    settingsService.set(key, value);
  });

  guardedHandle('settings:getAll', () => {
    return settingsService.getAll();
  });
}
