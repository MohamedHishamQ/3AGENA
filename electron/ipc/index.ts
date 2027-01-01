/**
 * Agina POS - IPC Handler Registry
 */

import { registerAppHandlers } from './app.ipc';
import { registerSettingsHandlers } from './settings.ipc';
import { registerDbHandlers } from './db.ipc';
import { registerUsersHandlers } from './users.ipc';
import { registerShiftsHandlers } from './shifts.ipc';
import { registerAuditHandlers } from './audit.ipc';
import { registerMenuHandlers } from './menu.ipc';
import { registerOrdersHandlers } from './orders.ipc';
import { registerDiningHandlers } from './dining.ipc';
import { registerPrintHandlers } from './print.ipc';
import { registerReportsIPC } from './reports.ipc';
import { registerBackupIPC } from './backup.ipc';
import { registerInventoryIPC } from './inventory.ipc';
import { registerFinanceIPC } from './finance.ipc';
import { registerPartnersHandlers } from './partners.ipc';

export function registerAllIPC(): void {
  registerAppHandlers();
  registerSettingsHandlers();
  registerDbHandlers();
  registerUsersHandlers();
  registerShiftsHandlers();
  registerAuditHandlers();
  registerMenuHandlers();
  registerOrdersHandlers();
  registerDiningHandlers();
  registerPrintHandlers();
  registerReportsIPC();
  registerBackupIPC();
  registerInventoryIPC();
  registerFinanceIPC();
  registerPartnersHandlers();
}
