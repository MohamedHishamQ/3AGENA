/**
 * Agina POS - App IPC Handlers
 */

import { app } from 'electron';
import path from 'path';
import { ClockService } from '../services/clock.service';
import { SessionService } from '../services/session.service';
import { guardedHandle } from './permissions';

export function registerAppHandlers(): void {
  guardedHandle('app:getVersion', () => {
    return app.getVersion();
  });

  guardedHandle('app:getPlatform', () => {
    return process.platform;
  });

  guardedHandle('app:getDbPath', () => {
    return path.join(app.getPath('userData'), 'agina-pos.db');
  });

  guardedHandle('clock:status', () => {
    return ClockService.getStatus();
  });

  guardedHandle('clock:confirmByOwner', (_event, reason: string) => {
    const owner = SessionService.getSession()!;
    ClockService.confirmClockByOwner(owner.id, reason);
    return ClockService.getStatus();
  });
}
