/**
 * Agina POS - Orders IPC Handlers
 */

import { ipcMain } from 'electron';
import { OrderService, CreateOrderInput, PaymentInput, TotalsInput } from '../services/order.service';
import { SettingsService } from '../services/settings.service';
import { SessionService } from '../services/session.service';
import { PrintService } from '../printing/print.service';
import { scheduleAutoPrint, scheduleHeldOrderPrint } from '../printing/documents';
import { requireSession, isManagerRole } from './auth-guard';

export function registerOrdersHandlers(): void {
  const orderService = new OrderService();
  const settingsService = new SettingsService();
  const printService = new PrintService();

  const hasCash = (payments?: PaymentInput[]) => (payments || []).some((p) => p.method === 'cash');

  ipcMain.handle('orders:calculateTotals', (_event, input: TotalsInput) => {
    requireSession();
    return orderService.calculateTotalsWithSettings(input);
  });

  ipcMain.handle('orders:create', (_event, input: CreateOrderInput, approvalToken?: string) => {
    const session = requireSession();
    const token = approvalToken ?? input.approval_token ?? null;
    let discountApproval: { approverId: string; role: 'owner' | 'manager' | 'cashier' } | null = null;
    if (token) {
      const allowedRoles = session.role === 'manager' ? (['owner'] as const) : (['owner', 'manager'] as const);
      const grant = SessionService.consumeApprovalToken(token, [...allowedRoles]);
      if (!grant || grant.approverId === session.id) {
        throw new Error('تصريح الموافقة على الخصم غير صالح أو منتهي الصلاحية');
      }
      discountApproval = { approverId: grant.approverId, role: grant.role };
    }
    const res = orderService.createOrder({
      ...input,
      user_id: session.id,
      discount_approval: discountApproval,
    });
    if (res && !res.duplicate) {
      if (input.payments && input.payments.length > 0) {
        // Paid order: receipt + kitchen + delivery slip + optional drawer pulse
        scheduleAutoPrint(
          res.orderId,
          hasCash(input.payments),
          (row) => {
            printService.enqueue(row.type, res.orderId, row.data);
          },
          { onKitchenQueued: () => orderService.markKitchenPrinted(res.orderId) }
        );
        if (hasCash(input.payments)) {
          const cfg = printService.getConfig();
          if (cfg.cash_drawer_on_cash) {
            printService.openCashDrawer().catch((err) => console.error(`[print] drawer: ${err}`));
          }
        }
      } else if (input.status === 'held') {
        // Phase 2: Held delivery/deferred order prints kitchen ticket (+ unpaid delivery slip) immediately
        scheduleHeldOrderPrint(
          res.orderId,
          (row) => {
            printService.enqueue(row.type, res.orderId, row.data);
          },
          () => orderService.markKitchenPrinted(res.orderId)
        );
      }
    }
    return {
      orderId: res.orderId,
      dailyNumber: res.dailyNumber,
      total: res.total,
      duplicate: res.duplicate,
    };
  });

  ipcMain.handle(
    'orders:pay',
    (
      _event,
      orderId: string,
      shiftId: string,
      _userId: string,
      payments: PaymentInput[],
      options?: { idempotencyKey?: string; collectedAmount?: number }
    ) => {
      const session = requireSession();
      const payRes = orderService.payOrder(orderId, shiftId, session.id, payments, options);
      // Skip duplicate printing on idempotent retry; skip duplicate kitchen ticket if already printed when held
      if (!payRes.duplicate && payments && payments.length > 0) {
        scheduleAutoPrint(
          orderId,
          hasCash(payments),
          (row) => {
            printService.enqueue(row.type, orderId, row.data);
          },
          {
            skipKitchen: payRes.kitchenAlreadyPrinted,
            onKitchenQueued: () => orderService.markKitchenPrinted(orderId),
          }
        );
        if (hasCash(payments)) {
          const cfg = printService.getConfig();
          if (cfg.cash_drawer_on_cash) {
            printService.openCashDrawer().catch((err) => console.error(`[print] drawer: ${err}`));
          }
        }
      }
      return {
        success: true,
        duplicate: payRes.duplicate,
        paymentDifference: payRes.paymentDifference,
      };
    }
  );

  ipcMain.handle('orders:update', (_event, orderId: string, input: CreateOrderInput, approvalToken?: string) => {
    const session = requireSession();
    let approverId: string | undefined;
    let discountApproval: { approverId: string; role: 'owner' | 'manager' | 'cashier' } | null = null;
    const token = approvalToken ?? input.approval_token ?? null;
    if (isManagerRole(session.role)) {
      approverId = session.id;
    }
    if (token) {
      const allowedRoles = session.role === 'manager' ? (['owner'] as const) : (['owner', 'manager'] as const);
      const grant = SessionService.consumeApprovalToken(token, [...allowedRoles]);
      if (!grant || grant.approverId === session.id) {
        throw new Error('تصريح المدير غير صالح أو منتهي الصلاحية');
      }
      approverId = grant.approverId;
      discountApproval = { approverId: grant.approverId, role: grant.role };
    }
    return orderService.updateOrder(
      orderId,
      { ...input, user_id: session.id, discount_approval: discountApproval },
      approverId
    );
  });

  ipcMain.handle('orders:getPricingDefaults', () => {
    requireSession();
    return orderService.getPricingDefaults();
  });

  ipcMain.handle('orders:getHeld', () => {
    requireSession();
    return orderService.getHeldOrders();
  });

  ipcMain.handle('orders:resumeHeld', (_event, orderId: string) => {
    requireSession();
    return orderService.resumeHeldOrder(orderId);
  });

  ipcMain.handle('orders:discardHeld', (_event, _userId: string, orderId: string) => {
    const session = requireSession();
    orderService.discardHeldOrder(session.id, orderId);
    return { success: true };
  });

  // Crash-Safe Draft Persistence
  ipcMain.handle('orders:saveDraft', (_event, draftJson: string) => {
    requireSession();
    settingsService.set('crash_draft_order', draftJson);
    return { success: true };
  });

  ipcMain.handle('orders:getDraft', () => {
    requireSession();
    const raw = settingsService.get('crash_draft_order');
    if (typeof raw === 'string') {
      try {
        const d = JSON.parse(raw) as { heldOrderId?: string | null };
        if (d?.heldOrderId) {
          const details = orderService.getOrderDetails(d.heldOrderId) as { order?: { status?: string } } | null;
          const status = details?.order?.status;
          if (status !== 'open' && status !== 'held') {
            settingsService.set('crash_draft_order', null);
            return null;
          }
        }
      } catch {
        settingsService.set('crash_draft_order', null);
        return null;
      }
    }
    return raw;
  });

  ipcMain.handle('orders:clearDraft', () => {
    requireSession();
    settingsService.set('crash_draft_order', null);
    return { success: true };
  });

  // ---- Phase F: board, history, void/refund ----
  ipcMain.handle('orders:listActive', () => {
    requireSession();
    return orderService.getActiveOrders();
  });

  ipcMain.handle(
    'orders:listHistory',
    (
      _event,
      filter: { date?: string; shiftId?: string; allShifts?: boolean; orderNumber?: string | number; limit?: number } = {}
    ) => {
      const session = requireSession();
      // Backend enforces that cashiers can only view the current open shift.
      return orderService.listOrderHistory({ ...filter, actorRole: session.role });
    }
  );

  ipcMain.handle('orders:getDetails', (_event, orderId: string) => {
    requireSession();
    return orderService.getOrderDetails(orderId);
  });

  ipcMain.handle(
    'orders:void',
    (_event, _userId: string, orderId: string, reason: string, _approvedBy?: string, approvalToken?: string) => {
      const session = requireSession();
      let approverId: string | undefined;
      if (isManagerRole(session.role)) {
        approverId = session.id;
      } else if (approvalToken) {
        const grant = SessionService.consumeApprovalToken(approvalToken, ['owner', 'manager']);
        if (!grant) {
          throw new Error('تصريح المدير غير صالح أو منتهي الصلاحية');
        }
        approverId = grant.approverId;
      }
      orderService.voidOrder(session.id, orderId, reason, approverId);
      return { success: true };
    }
  );

  ipcMain.handle(
    'orders:refund',
    (
      _event,
      _userId: string,
      orderId: string,
      amount: number,
      reason: string,
      _approvedBy?: string,
      approvalToken?: string
    ) => {
      const session = requireSession();
      let approverId: string | undefined;
      if (isManagerRole(session.role)) {
        approverId = session.id;
      } else if (approvalToken) {
        const grant = SessionService.consumeApprovalToken(approvalToken, ['owner', 'manager']);
        if (!grant) {
          throw new Error('تصريح المدير غير صالح أو منتهي الصلاحية');
        }
        approverId = grant.approverId;
      }
      return orderService.refundOrder(session.id, orderId, amount, reason, approverId);
    }
  );

  ipcMain.handle(
    'orders:collectDifference',
    (
      _event,
      orderId: string,
      amountPiasters: number,
      method: 'cash' | 'card' | 'wallet',
      reason: string,
      approvalToken?: string,
      idempotencyKey?: string
    ) => {
      const session = requireSession();
      let approverId: string | undefined;
      if (isManagerRole(session.role)) {
        approverId = session.id;
      } else if (approvalToken) {
        const grant = SessionService.consumeApprovalToken(approvalToken, ['owner', 'manager']);
        if (!grant) {
          throw new Error('تصريح المدير غير صالح أو منتهي الصلاحية');
        }
        approverId = grant.approverId;
      }
      return orderService.collectDifference(
        session.id,
        orderId,
        amountPiasters,
        method,
        reason,
        approverId,
        idempotencyKey
      );
    }
  );

  ipcMain.handle('orders:receipt', (_event, orderId: string) => {
    requireSession();
    return orderService.getOrderDetails(orderId);
  });
}
