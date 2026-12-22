/**
 * Agina POS - Shifts IPC Handlers
 */

import { ipcMain } from 'electron';
import { ShiftService } from '../services/shift.service';
import { SessionService } from '../services/session.service';
import { requireSession } from './auth-guard';

export function registerShiftsHandlers(): void {
  const shiftService = new ShiftService();

  ipcMain.handle('shifts:getCurrent', () => {
    if (!SessionService.getSession()) {
      return null;
    }
    return shiftService.getCurrentShift();
  });

  ipcMain.handle('shifts:open', (_event, _userId: string, openingCashPiasters: number, notes?: string) => {
    const session = requireSession();
    return shiftService.openShift(session.id, openingCashPiasters, notes);
  });

  ipcMain.handle(
    'shifts:addCashMovement',
    (_event, shiftId: string, _userId: string, type: 'in' | 'out', amountPiasters: number, reason: string) => {
      const session = requireSession();
      return shiftService.addCashMovement(shiftId, session.id, type, amountPiasters, reason);
    }
  );

  ipcMain.handle('shifts:getMovements', (_event, shiftId: string) => {
    requireSession();
    return shiftService.getCashMovements(shiftId);
  });

  ipcMain.handle('shifts:getSummary', (_event, shiftId: string) => {
    requireSession();
    return shiftService.getShiftSummary(shiftId);
  });

  ipcMain.handle(
    'shifts:close',
    (_event, shiftId: string, _userId: string, countedCashPiasters: number, notes?: string) => {
      const session = requireSession();
      return shiftService.closeShift(shiftId, session.id, countedCashPiasters, notes);
    }
  );
}
