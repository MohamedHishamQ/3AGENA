/**
 * Agina POS - Finance IPC Handlers
 */

import { ipcMain } from 'electron';
import { FinanceService } from '../services/finance.service';
import { requireSession, requireManagerOrOwner } from './auth-guard';

export function registerFinanceIPC(): void {
  const financeService = new FinanceService();

  ipcMain.handle('finance:listAccounts', () => {
    requireSession();
    return financeService.listAccounts();
  });

  ipcMain.handle('finance:listExpenseCategories', () => {
    requireSession();
    return financeService.listExpenseCategories();
  });

  ipcMain.handle('finance:recordExpense', (_event, _userId: string, data: any) => {
    const session = requireManagerOrOwner();
    return financeService.recordExpense(session.id, data);
  });

  ipcMain.handle('finance:recordIncome', (_event, _userId: string, data: any) => {
    const session = requireManagerOrOwner();
    return financeService.recordIncome(session.id, data);
  });

  ipcMain.handle('finance:recordTransfer', (_event, _userId: string, data: any) => {
    const session = requireManagerOrOwner();
    return financeService.recordTransfer(session.id, data);
  });

  ipcMain.handle('finance:listExpenses', (_event, filter?: any) => {
    requireSession();
    return financeService.listExpenses(filter);
  });
}
