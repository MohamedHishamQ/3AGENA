/**
 * Agina POS - Shifts IPC Handlers
 */

import { ShiftService, DenominationCount } from '../services/shift.service';
import { SessionService } from '../services/session.service';
import { guardedHandle } from './permissions';

export function registerShiftsHandlers(): void {
  const shiftService = new ShiftService();

  guardedHandle('shifts:getCurrent', () => {
    if (!SessionService.getSession()) {
      return null;
    }
    return shiftService.getCurrentShift();
  });

  guardedHandle('shifts:getLastClosedHandover', () => {
    return shiftService.getLastClosedHandover();
  });

  guardedHandle('shifts:getCashierView', (_event, shiftId: string) => {
    return shiftService.getCashierView(shiftId);
  });

  guardedHandle(
    'shifts:open',
    (
      _event,
      arg1: DenominationCount[] | string | number,
      arg2?: DenominationCount[] | string | number,
      arg3?: string
    ) => {
      const session = SessionService.getSession()!;
      const denominations = Array.isArray(arg1) ? arg1 : arg2;
      const notes = Array.isArray(arg1) ? (typeof arg2 === 'string' ? arg2 : undefined) : arg3;

      if (!Array.isArray(denominations)) {
        throw new Error('لازم تدخل عدّ الفئات النقدية لفتح الوردية');
      }
      return shiftService.openShift(session.id, denominations, notes);
    }
  );

  guardedHandle(
    'shifts:addCashMovement',
    (_event, shiftId: string, _userId: string, type: 'in' | 'out', amountPiasters: number, reason: string) => {
      const session = SessionService.getSession()!;
      return shiftService.addCashMovement(shiftId, session.id, type, amountPiasters, reason);
    }
  );

  guardedHandle('shifts:getMovements', (_event, shiftId: string) => {
    return shiftService.getCashMovements(shiftId);
  });

  guardedHandle('shifts:getSummary', (_event, shiftId: string) => {
    return shiftService.getShiftSummary(shiftId);
  });

  guardedHandle(
    'shifts:close',
    (
      _event,
      shiftId: string,
      arg2: DenominationCount[] | string | { counted_cash?: number; denominations?: DenominationCount[]; notes?: string },
      arg3?: DenominationCount[] | string,
      arg4?: string
    ) => {
      const session = SessionService.getSession()!;

      let denominations: unknown;
      let notes: string | undefined;

      if (Array.isArray(arg2)) {
        denominations = arg2;
        notes = typeof arg3 === 'string' ? arg3 : undefined;
      } else if (typeof arg2 === 'object' && arg2 !== null) {
        // Reject raw { counted_cash } payloads without denominations
        if ('counted_cash' in arg2 && !Array.isArray(arg2.denominations)) {
          throw new Error('لازم تدخل عدّ الفئات النقدية، مش مبلغ جاهز');
        }
        denominations = arg2.denominations;
        notes = arg2.notes;
      } else {
        // Legacy (_userId, denominations, notes)
        denominations = arg3;
        notes = arg4;
      }

      if (!Array.isArray(denominations)) {
        throw new Error('لازم تدخل عدّ الفئات النقدية لإقفال الوردية');
      }

      const closed = shiftService.closeShift(shiftId, session.id, denominations, notes);

      // Blind close: NEVER return expected_cash, difference, or cash_sales to cashier
      return {
        shift_id: closed.shift.id,
        closed_at: closed.shift.closed_at,
        closing_counted_total: closed.shift.closing_counted_total ?? closed.counted_cash ?? 0,
        status: 'closed' as const,
        message: 'تم إقفال الوردية. التسوية بتتم عند المالك.',
      };
    }
  );

  guardedHandle('shifts:reopen', (_event, shiftId: string, reason: string) => {
    const owner = SessionService.getSession()!;
    return shiftService.reopenShift(shiftId, owner.id, reason);
  });
}
