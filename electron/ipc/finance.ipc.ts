/**
 * Agina POS - Finance IPC Handlers
 */

import { FinanceService } from '../services/finance.service';
import { SessionService } from '../services/session.service';
import { guardedHandle } from './permissions';

export function registerFinanceIPC(): void {
  const financeService = new FinanceService();

  guardedHandle('finance:listAccounts', () => {
    return financeService.listAccounts();
  });

  guardedHandle('finance:listExpenseCategories', () => {
    return financeService.listExpenseCategories();
  });

  guardedHandle('finance:recordExpense', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return financeService.recordExpense(session.id, data);
  });

  guardedHandle('finance:recordIncome', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return financeService.recordIncome(session.id, data);
  });

  guardedHandle('finance:recordTransfer', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return financeService.recordTransfer(session.id, data);
  });

  guardedHandle('finance:listExpenses', (_event, filter?: any) => {
    return financeService.listExpenses(filter);
  });
}
