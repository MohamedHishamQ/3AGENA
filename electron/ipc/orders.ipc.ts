/**
 * Agina POS - Orders IPC Handlers
 */

import { OrderService, CreateOrderInput, PaymentInput, TotalsInput } from '../services/order.service';
import { SettingsService } from '../services/settings.service';
import { SessionService } from '../services/session.service';
import { PrintService } from '../printing/print.service';
import { scheduleAutoPrint, scheduleHeldOrderPrint } from '../printing/documents';
import { getDb } from '../db/connection';
import { isManagerRole } from './auth-guard';
import {
  guardedHandle,
  requireApprover,
  getManagerApprovalLimitPiasters,
} from './permissions';
import { orderVoidArgsSchema, orderRefundArgsSchema } from './schemas';

export function registerOrdersHandlers(): void {
  const orderService = new OrderService();
  const settingsService = new SettingsService();
  const printService = new PrintService();

  const hasCash = (payments?: PaymentInput[]) => (payments || []).some((p) => p.method === 'cash');

  guardedHandle('orders:calculateTotals', (_event, input: TotalsInput) => {
    return orderService.calculateTotalsWithSettings(input);
  });

  guardedHandle('orders:create', (_event, input: CreateOrderInput, approvalToken?: string) => {
    const session = SessionService.getSession()!;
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

  guardedHandle(
    'orders:pay',
    (
      _event,
      orderId: string,
      shiftId: string,
      _userId: string,
      payments: PaymentInput[],
      options?: { idempotencyKey?: string; collectedAmount?: number }
    ) => {
      const session = SessionService.getSession()!;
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

  guardedHandle('orders:update', (_event, orderId: string, input: CreateOrderInput, approvalToken?: string) => {
    const session = SessionService.getSession()!;
    let approverId: string | undefined;
    let discountApproval: { approverId: string; role: 'owner' | 'manager' | 'cashier' } | null = null;
    const token = approvalToken ?? input.approval_token ?? null;
    if (isManagerRole(session.role)) {
      approverId = session.id;
    }
    if (token) {
      const allowedRoles = session.role === 'manager' ? (['owner'] as const) : (['owner', 'manager'] as const);
      const grant = SessionService.consumeApprovalToken(token, [...allowedRoles]);
      requireApprover(session.id, grant, [...allowedRoles]);
      approverId = grant!.approverId;
      discountApproval = { approverId: grant!.approverId, role: grant!.role };
    }
    return orderService.updateOrder(
      orderId,
      { ...input, user_id: session.id, discount_approval: discountApproval },
      approverId
    );
  });

  guardedHandle('orders:getPricingDefaults', () => {
    return orderService.getPricingDefaults();
  });

  guardedHandle('orders:getHeld', () => {
    return orderService.getHeldOrders();
  });

  guardedHandle('orders:resumeHeld', (_event, orderId: string) => {
    return orderService.resumeHeldOrder(orderId);
  });

  guardedHandle('orders:discardHeld', (_event, _userId: string, orderId: string) => {
    const session = SessionService.getSession()!;
    orderService.discardHeldOrder(session.id, orderId);
    return { success: true };
  });

  // Crash-Safe Draft Persistence
  guardedHandle('orders:saveDraft', (_event, draftJson: string) => {
    settingsService.set('crash_draft_order', draftJson);
    return { success: true };
  });

  guardedHandle('orders:getDraft', () => {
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

  guardedHandle('orders:clearDraft', () => {
    settingsService.set('crash_draft_order', null);
    return { success: true };
  });

  // ---- Phase F: board, history, void/refund ----
  guardedHandle('orders:listActive', () => {
    return orderService.getActiveOrders();
  });

  guardedHandle(
    'orders:listHistory',
    (
      _event,
      filter: { date?: string; shiftId?: string; allShifts?: boolean; orderNumber?: string | number; limit?: number } = {}
    ) => {
      const session = SessionService.getSession()!;
      // Backend enforces that cashiers can only view the current open shift.
      return orderService.listOrderHistory({ ...filter, actorRole: session.role });
    }
  );

  guardedHandle('orders:getDetails', (_event, orderId: string) => {
    return orderService.getOrderDetails(orderId);
  });

  guardedHandle(
    'orders:void',
    (_event, _userId: string, orderId: string, reason: string, _approvedBy?: string, approvalToken?: string) => {
      const session = SessionService.getSession()!;
      const order = getDb()
        .prepare('SELECT user_id, total FROM orders WHERE id = ? AND deleted_at IS NULL')
        .get(orderId) as { user_id: string; total: number } | undefined;
      const limitPiasters = getManagerApprovalLimitPiasters();

      let approverId: string | undefined;
      if (session.role === 'owner') {
        approverId = session.id;
      } else if (session.role === 'manager') {
        const needsOwner = (order?.total ?? 0) > limitPiasters;
        const isOwnOrder = order?.user_id === session.id;
        if (needsOwner || isOwnOrder) {
          const allowed = needsOwner ? (['owner'] as const) : (['owner', 'manager'] as const);
          const grant = approvalToken ? SessionService.consumeApprovalToken(approvalToken, [...allowed]) : null;
          requireApprover(session.id, grant, [...allowed]);
          approverId = grant!.approverId;
        } else {
          approverId = session.id;
        }
      } else {
        const needsOwner = (order?.total ?? 0) > limitPiasters;
        const allowed = needsOwner ? (['owner'] as const) : (['owner', 'manager'] as const);
        const grant = approvalToken ? SessionService.consumeApprovalToken(approvalToken, [...allowed]) : null;
        requireApprover(session.id, grant, [...allowed]);
        approverId = grant!.approverId;
      }
      orderService.voidOrder(session.id, orderId, reason, approverId);
      return { success: true };
    },
    orderVoidArgsSchema
  );

  guardedHandle(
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
      const session = SessionService.getSession()!;
      const order = getDb()
        .prepare('SELECT user_id, total FROM orders WHERE id = ? AND deleted_at IS NULL')
        .get(orderId) as { user_id: string; total: number } | undefined;
      const limitPiasters = getManagerApprovalLimitPiasters();

      let approverId: string | undefined;
      if (session.role === 'owner') {
        approverId = session.id;
      } else if (session.role === 'manager') {
        const needsOwner = amount > limitPiasters;
        const isOwnOrder = order?.user_id === session.id;
        if (needsOwner || isOwnOrder) {
          const allowed = needsOwner ? (['owner'] as const) : (['owner', 'manager'] as const);
          const grant = approvalToken ? SessionService.consumeApprovalToken(approvalToken, [...allowed]) : null;
          requireApprover(session.id, grant, [...allowed]);
          approverId = grant!.approverId;
        } else {
          approverId = session.id;
        }
      } else {
        const needsOwner = amount > limitPiasters;
        const allowed = needsOwner ? (['owner'] as const) : (['owner', 'manager'] as const);
        const grant = approvalToken ? SessionService.consumeApprovalToken(approvalToken, [...allowed]) : null;
        requireApprover(session.id, grant, [...allowed]);
        approverId = grant!.approverId;
      }
      return orderService.refundOrder(session.id, orderId, amount, reason, approverId);
    },
    orderRefundArgsSchema
  );

  guardedHandle(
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
      const session = SessionService.getSession()!;
      let approverId: string | undefined;
      if (session.role === 'owner') {
        approverId = session.id;
      } else {
        const grant = approvalToken ? SessionService.consumeApprovalToken(approvalToken, ['owner', 'manager']) : null;
        requireApprover(session.id, grant, ['owner', 'manager']);
        approverId = grant!.approverId;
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

  guardedHandle('orders:receipt', (_event, orderId: string) => {
    return orderService.getOrderDetails(orderId);
  });
}
