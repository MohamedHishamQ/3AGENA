/**
 * Agina POS - Orders Screen (Phase F)
 *
 * Full-screen overlay accessible from the POS header:
 * - الطلبات الجارية: live board of open/held orders (resume / void)
 * - سجل الطلبات: paid-orders history with details, reprint and refunds
 * - العملاء: customer directory
 * - سجل النظام: audit log (owner/manager)
 */

import React, { useCallback, useEffect, useState } from 'react';
import { PaymentItem, SafeUser } from '@/types/api';
import { PaymentModal } from '@/features/pos/PaymentModal';

type Tab = 'active' | 'history' | 'customers' | 'audit';

interface OrdersScreenProps {
  user: SafeUser;
  onClose: () => void;
  /** Called when a held order is resumed from the board → load into the POS panel */
  onResumeOrder?: (orderData: any) => void;
}

const TYPE_LABEL: Record<string, string> = {
  dine_in: 'صالة',
  takeaway: 'تيك أواي',
  delivery: 'دليفري',
};

const STATUS_LABEL: Record<string, string> = {
  paid: 'مدفوع',
  refunded: 'مسترد',
  partially_refunded: 'مسترد جزئياً',
  voided: 'ملغي',
  open: 'مفتوح',
  held: 'معلق',
};

const ACTION_LABEL: Record<string, string> = {
  order_paid: 'دفع طلب',
  order_created: 'إنشاء طلب',
  order_updated: 'تحديث طلب',
  order_voided: 'إلغاء طلب',
  order_refunded: 'استرداد طلب',
  held_order_discarded: 'حذف طلب معلق',
  shift_opened: 'فتح وردية',
  shift_closed: 'إقفال وردية',
  cash_in: 'نقدية داخل',
  cash_out: 'نقدية خارج',
  order_held: 'تعليق طلب',
  login_success: 'تسجيل دخول',
  login_failed: 'دخول فاشل',
  price_changed: 'تغيير سعر',
  customer_created: 'إضافة عميل',
  customer_updated: 'تعديل عميل',
  closed_shift_order_edited: 'تعديل طلب من وردية مقفولة',
  closed_shift_order_voided: 'إلغاء طلب من وردية مقفولة',
  closed_shift_order_refunded: 'استرداد طلب من وردية مقفولة',
  order_difference_collected: 'تحصيل فرق على طلب',
  login_locked: 'قفل محاولات دخول',
  login_blocked_locked: 'محاولة دخول أثناء القفل',
};

const fmtEgp = (p: number) => ((p || 0) / 100).toLocaleString('ar-EG');
const fmtTime = (t: string) =>
  t
    ? new Date(t.length === 10 ? `${t}T12:00:00Z` : t).toLocaleString('ar-EG', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
const fmtDateInput = (d: Date) => d.toISOString().slice(0, 10);

export function OrdersScreen({ user, onClose, onResumeOrder }: OrdersScreenProps) {
  const isManager = user.role === 'owner' || user.role === 'manager';
  const [tab, setTab] = useState<Tab>('active');

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div
        className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl border-3 border-[#71330F]/20 flex flex-col"
        style={{ maxHeight: '92vh' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#71330F]/10 p-4">
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                ['active', '📋 الطلبات الجارية'],
                ['history', '🕒 سجل الطلبات'],
                ['customers', '👥 العملاء'],
                ...(isManager ? ([['audit', '🛡️ سجل النظام']] as [Tab, string][]) : []),
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`h-10 px-4 rounded-xl text-xs font-black cursor-pointer transition-all border-2 ${
                  tab === key
                    ? 'bg-[#B21F24] text-white border-[#B21F24]'
                    : 'bg-[#FFF4D8] text-[#71330F] border-[#71330F]/15 hover:border-[#FFC20E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-4 flex-1">
          {tab === 'active' && <ActiveOrdersTab user={user} onResumeOrder={onResumeOrder} />}
          {tab === 'history' && <HistoryTab user={user} />}
          {tab === 'customers' && <CustomersTab user={user} />}
          {tab === 'audit' && <AuditTab />}
        </div>
      </div>
    </div>
  );
}

// =====================================================
// Shared: manager approval panel (for cashier actions)
// =====================================================
function ManagerApproval({
  approverId,
  setApproverId,
  pin,
  setPin,
  managers,
}: {
  approverId: string;
  setApproverId: (v: string) => void;
  pin: string;
  setPin: (v: string) => void;
  managers: SafeUser[];
}) {
  return (
    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
      <div className="text-xs font-black text-amber-700">⚠️ إجراء حساس — يتطلب موافقة مدير/مالك</div>
      <div className="flex gap-2">
        <select
          value={approverId}
          onChange={(e) => setApproverId(e.target.value)}
          className="h-10 px-2 rounded-xl border-2 border-[#71330F]/20 text-xs font-bold outline-none focus:border-[#FFC20E] flex-1"
        >
          <option value="">اختر الموافق...</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} ({m.role === 'owner' ? 'مالك' : 'مدير'})
            </option>
          ))}
        </select>
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="كود المالك"
          className="h-10 w-32 px-2 rounded-xl border-2 border-[#71330F]/20 text-xs font-bold outline-none focus:border-[#FFC20E]"
        />
      </div>
    </div>
  );
}

/** Verify approval (only needed for cashiers). Returns approver id + single-use token or throws. */
async function verifyApproval(
  user: SafeUser,
  approverId: string,
  pin: string
): Promise<{ approverId?: string; approvalToken?: string }> {
  if (user.role !== 'cashier') return {};
  if (!approverId || !pin) throw new Error('اختر الموافق وأدخل الكود');
  if (!window.api) throw new Error('API غير متاح');
  const res = await window.api.users.authenticate(approverId, pin, 'approval');
  if (!res.success || !res.approvalToken) throw new Error(res.error || 'كود الموافق غير صحيح');
  return { approverId, approvalToken: res.approvalToken };
}

/** Load active owner/manager users for the approval dropdown */
async function loadManagers(): Promise<SafeUser[]> {
  if (!window.api) return [];
  const all = await window.api.users.list();
  return all.filter((u: SafeUser) => (u.role === 'owner' || u.role === 'manager') && u.active !== 0);
}

// =====================================================
// Tab 1: Active / Held orders board (Phase 2)
// =====================================================
function ActiveOrdersTab({ user, onResumeOrder }: { user: SafeUser; onResumeOrder?: (o: any) => void }) {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [deliveryOnly, setDeliveryOnly] = useState(false);

  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payNotice, setPayNotice] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<any | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!window.api) return;
    setLoading(true);
    try {
      setOrders(await window.api.orders.listActive());
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const handleResume = async (o: any) => {
    if (!window.api || !onResumeOrder) return;
    try {
      const full = await window.api.orders.resumeHeld(o.id);
      onResumeOrder(full);
    } catch (err) {
      setPayNotice('فشل استئناف الطلب');
    }
  };

  const handleCollectPayment = async (
    payments: PaymentItem[],
    meta?: { collectedAmount?: number; idempotencyKey?: string }
  ) => {
    if (!payTarget || !window.api) return;
    const shift = await window.api.shifts.getCurrent();
    if (!shift) {
      throw new Error('يجب فتح وردية قبل تحصيل الأوردر المعلق');
    }
    const res = await window.api.orders.pay(payTarget.id, shift.id, user.id, payments, meta);
    const diff = res?.paymentDifference ?? 0;
    setPayTarget(null);
    if (res?.duplicate) {
      setPayNotice('تم تسجيل هذا الدفع مسبقاً (تم منع التكرار).');
    } else if (diff !== 0) {
      setPayNotice(
        `تم تحصيل الطلب #${String(payTarget.daily_number).padStart(3, '0')} بفرق ${diff > 0 ? '+' : ''}${(diff / 100).toFixed(2)} ج.م على الوردية الحالية.`
      );
    } else {
      setPayNotice(`تم تحصيل الطلب #${String(payTarget.daily_number).padStart(3, '0')} بنجاح على الوردية الحالية.`);
    }
    await load();
  };

  const confirmVoid = async (approverId: string, pin: string) => {
    if (!voidTarget || !window.api) return;
    setBusy(true);
    setVoidError(null);
    try {
      const approval = await verifyApproval(user, approverId, pin);
      await window.api.orders.voidOrder(
        user.id,
        voidTarget.id,
        voidReason.trim(),
        approval.approverId,
        approval.approvalToken
      );
      setVoidTarget(null);
      setVoidReason('');
      await load();
    } catch (err: unknown) {
      setVoidError(err instanceof Error ? err.message : 'فشل إلغاء الطلب');
    }
    setBusy(false);
  };

  const visibleOrders = deliveryOnly ? orders.filter((o) => o.type === 'delivery') : orders;
  const deliveryCount = orders.filter((o) => o.type === 'delivery').length;

  if (loading) return <div className="text-center py-16 text-[#B21F24] font-bold">جاري التحميل...</div>;

  return (
    <div className="space-y-3">
      {/* Filter bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setDeliveryOnly(false)}
          className={`h-9 px-3 rounded-xl text-xs font-black border-2 cursor-pointer ${
            !deliveryOnly
              ? 'bg-[#B21F24] text-white border-[#B21F24]'
              : 'bg-white text-[#71330F] border-[#71330F]/15'
          }`}
        >
          الكل ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setDeliveryOnly(true)}
          className={`h-9 px-3 rounded-xl text-xs font-black border-2 cursor-pointer ${
            deliveryOnly
              ? 'bg-[#B21F24] text-white border-[#B21F24]'
              : 'bg-white text-[#71330F] border-[#71330F]/15'
          }`}
        >
          🛵 دليفري فقط ({deliveryCount})
        </button>
        <span className="text-xs font-bold text-[#71330F]/60 mr-auto">
          غير مدفوع حتى يتم التحصيل • الإجمالي: {fmtEgp(visibleOrders.reduce((s, o) => s + (o.total || 0), 0))} ج.م
        </span>
      </div>

      {payNotice && (
        <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-[#2E7D32] text-xs font-black flex items-center justify-between">
          <span>{payNotice}</span>
          <button type="button" onClick={() => setPayNotice(null)} className="cursor-pointer font-bold">
            ✕
          </button>
        </div>
      )}

      {visibleOrders.length === 0 ? (
        <div className="py-16 text-center text-[#71330F]/60 font-bold">
          {deliveryOnly ? 'لا توجد أوردرات دليفري معلقة' : 'لا توجد طلبات جارية أو معلقة'}
        </div>
      ) : (
        visibleOrders.map((o) => {
          const kitchenStarted = o.kitchen_status && o.kitchen_status !== 'new';
          return (
            <div
              key={o.id}
              className="p-4 rounded-2xl border-2 border-[#71330F]/15 hover:border-[#FFC20E] bg-[#FFF4D8]/40 flex flex-col md:flex-row md:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-black text-lg text-[#B21F24]">
                    #{String(o.daily_number).padStart(3, '0')}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#71330F]/70 bg-white px-2 py-0.5 rounded-md border border-[#71330F]/10">
                    {o.order_date || (o.created_at || '').slice(0, 10)}
                  </span>
                  <span className="text-xs font-bold text-[#71330F] bg-white px-2.5 py-0.5 rounded-md border border-[#71330F]/10">
                    {TYPE_LABEL[o.type] || o.type}
                  </span>
                  {o.table_name && (
                    <span className="text-xs font-bold text-[#B21F24] bg-[#B21F24]/10 px-2 py-0.5 rounded-md">
                      {o.table_name}
                    </span>
                  )}
                  <span
                    className={`text-xs font-black px-2 py-0.5 rounded-md ${
                      o.status === 'held' ? 'bg-amber-200 text-amber-900' : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    {o.status === 'held' ? 'معلق / غير مدفوع' : STATUS_LABEL[o.status] || o.status}
                  </span>
                  {kitchenStarted && (
                    <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-orange-100 text-orange-800">
                      بدأ المطبخ ({o.kitchen_status === 'preparing' ? 'قيد التحضير' : o.kitchen_status === 'ready' ? 'جاهز' : 'تم التسليم'})
                    </span>
                  )}
                </div>

                {(o.customer_name || o.customer_phone || o.delivery_address || o.delivery_area) && (
                  <div className="text-xs font-bold text-[#71330F]">
                    {o.customer_name && <span>👤 {o.customer_name}</span>}
                    {o.customer_phone && <span className="mr-2 font-mono">📞 {o.customer_phone}</span>}
                    {o.delivery_area && <span className="mr-2 bg-white px-1.5 py-0.5 rounded border border-[#71330F]/10">📍 {o.delivery_area}</span>}
                    {o.delivery_address && <span className="block text-[#71330F]/80 mt-0.5">{o.delivery_address}</span>}
                  </div>
                )}

                <div className="text-xs text-[#71330F]/60">
                  {o.cashier_name || '—'} • وقت التعليق: {fmtTime(o.held_at || o.created_at)} • {o.lines_count} صنف
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xl font-black text-[#B21F24] ml-1">{fmtEgp(o.total)} ج.م</span>
                <button
                  type="button"
                  onClick={() => setPayTarget(o)}
                  className="h-10 px-4 rounded-xl bg-[#2E7D32] hover:bg-[#2E7D32]/90 text-white font-black text-xs cursor-pointer active:scale-95"
                >
                  💵 تحصيل / دفع
                </button>
                {o.status === 'held' && onResumeOrder && (
                  <button
                    type="button"
                    onClick={() => handleResume(o)}
                    className="h-10 px-3 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-bold text-xs cursor-pointer active:scale-95"
                  >
                    تعديل ←
                  </button>
                )}
                <button
                  type="button"
                  disabled={kitchenStarted}
                  title={kitchenStarted ? 'لا يمكن إلغاء الأوردر بعد بدء المطبخ' : 'إلغاء الأوردر'}
                  onClick={() => {
                    setVoidTarget(o);
                    setVoidError(null);
                  }}
                  className="h-10 px-3 rounded-xl bg-red-50 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed text-[#C62828] text-xs font-black cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          );
        })
      )}

      {payTarget && (
        <PaymentModal
          totalPiasters={payTarget.total}
          title={`تحصيل الطلب المعلق #${String(payTarget.daily_number).padStart(3, '0')}`}
          allowDifference={true}
          onConfirmPayment={handleCollectPayment}
          onClose={() => setPayTarget(null)}
        />
      )}

      {voidTarget && (
        <ApproveModal
          title="تأكيد إلغاء الطلب"
          targetLabel={`#${String(voidTarget.daily_number).padStart(3, '0')} • ${voidTarget.order_date || ''} • ${fmtEgp(voidTarget.total)} ج.م`}
          reason={voidReason}
          setReason={setVoidReason}
          error={voidError}
          busy={busy}
          confirmLabel="تنفيذ الإلغاء"
          onConfirm={confirmVoid}
          onClose={() => setVoidTarget(null)}
          hideManagerForManager={user.role !== 'cashier'}
        />
      )}
    </div>
  );
}

// =====================================================
// Shared approval modal: reason + optional manager PIN (cashier role)
// =====================================================
function ApproveModal({
  title,
  targetLabel,
  reason,
  setReason,
  error,
  busy,
  confirmLabel,
  onConfirm,
  onClose,
  extra,
  hideManagerForManager,
}: {
  title: string;
  targetLabel: string;
  reason: string;
  setReason: (v: string) => void;
  error: string | null;
  busy: boolean;
  confirmLabel: string;
  onConfirm: (approverId: string, pin: string) => void;
  onClose: () => void;
  extra?: React.ReactNode;
  hideManagerForManager?: boolean;
}) {
  const [managers, setManagers] = useState<SafeUser[]>([]);
  const [approverId, setApproverId] = useState('');
  const [pin, setPin] = useState('');

  useEffect(() => {
    if (!hideManagerForManager) {
      loadManagers()
        .then(setManagers)
        .catch(() => undefined);
    }
  }, [hideManagerForManager]);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[60]" dir="rtl">
      <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl">
        <h4 className="text-lg font-black text-[#C62828] mb-2">{title}</h4>
        <div className="text-xs font-bold text-[#71330F]/70 mb-4">الهدف: {targetLabel}</div>
        {extra}
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="السبب / الملاحظة (مطلوب)"
          className="w-full mb-3 p-3 rounded-2xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
        />
        {!hideManagerForManager && (
          <ManagerApproval approverId={approverId} setApproverId={setApproverId} pin={pin} setPin={setPin} managers={managers} />
        )}
        {error && <div className="mt-3 text-xs font-bold text-[#C62828]">{error}</div>}
        <div className="flex gap-2 mt-5">
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(approverId, pin)}
            className="flex-1 h-11 rounded-xl bg-[#C62828] hover:bg-[#C62828]/90 disabled:opacity-50 text-white font-black text-sm cursor-pointer"
          >
            {busy ? '...' : confirmLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-5 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-black text-sm cursor-pointer"
          >
            تراجع
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// Tab 2: History + details (Phase 1 shift isolation)
// =====================================================
const fmtOrderDate = (o: any) =>
  o?.order_date || (o?.paid_at || o?.created_at || '').slice(0, 10) || '—';

function HistoryTab({ user }: { user: SafeUser }) {
  const isManager = user.role === 'owner' || user.role === 'manager';
  const [scope, setScope] = useState<'current_shift' | 'all_shifts'>('current_shift');
  const [dateFilter, setDateFilter] = useState('');
  const [orderNumberFilter, setOrderNumberFilter] = useState('');
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [details, setDetails] = useState<any | null>(null);

  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);

  const [diffTarget, setDiffTarget] = useState<any | null>(null);
  const [diffAmount, setDiffAmount] = useState('');
  const [diffMethod, setDiffMethod] = useState<'cash' | 'card' | 'wallet'>('cash');
  const [diffReason, setDiffReason] = useState('');
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);
  const [diffIdemKey, setDiffIdemKey] = useState('');

  const load = useCallback(async () => {
    if (!window.api) return;
    setLoading(true);
    try {
      const rows =
        !isManager || scope === 'current_shift'
          ? await window.api.orders.listHistory({})
          : await window.api.orders.listHistory({
              allShifts: true,
              date: dateFilter || undefined,
              orderNumber: orderNumberFilter.trim() || undefined,
              limit: 200,
            });
      setOrders(rows);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [isManager, scope, dateFilter, orderNumberFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const submitRefund = async (approverId: string, pin: string) => {
    if (!refundTarget || !window.api) return;
    setRefundBusy(true);
    setRefundError(null);
    try {
      const approval = await verifyApproval(user, approverId, pin);
      const amountPias = Math.round(parseFloat(refundAmount) * 100);
      if (!Number.isFinite(amountPias) || amountPias <= 0) throw new Error('أدخل مبلغاً صحيحاً');
      await window.api.orders.refundOrder(
        user.id,
        refundTarget.id,
        amountPias,
        refundReason.trim(),
        approval.approverId,
        approval.approvalToken
      );
      setRefundTarget(null);
      setRefundAmount('');
      setRefundReason('');
      await load();
      if (details && details.id === refundTarget.id) {
        setDetails(await window.api.orders.getDetails(refundTarget.id));
      }
    } catch (err: unknown) {
      setRefundError(err instanceof Error ? err.message : 'فشل الاسترداد');
    }
    setRefundBusy(false);
  };

  const submitDifference = async (approverId: string, pin: string) => {
    if (!diffTarget || !window.api) return;
    setDiffBusy(true);
    setDiffError(null);
    try {
      const approval = await verifyApproval(user, approverId, pin);
      const amountPias = Math.round(parseFloat(diffAmount) * 100);
      if (!Number.isFinite(amountPias) || amountPias <= 0) throw new Error('أدخل مبلغ فرق صحيح');
      await window.api.orders.collectDifference(
        diffTarget.id,
        amountPias,
        diffMethod,
        diffReason.trim(),
        approval.approvalToken,
        diffIdemKey
      );
      setDiffTarget(null);
      setDiffAmount('');
      setDiffReason('');
      await load();
      if (details && details.id === diffTarget.id) {
        setDetails(await window.api.orders.getDetails(diffTarget.id));
      }
    } catch (err: unknown) {
      setDiffError(err instanceof Error ? err.message : 'فشل تسجيل تحصيل الفرق');
    }
    setDiffBusy(false);
  };

  return (
    <div className="space-y-3">
      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        {isManager ? (
          <>
            <button
              type="button"
              onClick={() => {
                setScope('current_shift');
                setDateFilter('');
                setOrderNumberFilter('');
              }}
              className={`h-9 px-3 rounded-xl text-xs font-black border-2 cursor-pointer ${
                scope === 'current_shift'
                  ? 'bg-[#B21F24] text-white border-[#B21F24]'
                  : 'bg-white text-[#71330F] border-[#71330F]/15'
              }`}
            >
              الوردية الحالية فقط
            </button>
            <button
              type="button"
              onClick={() => setScope('all_shifts')}
              className={`h-9 px-3 rounded-xl text-xs font-black border-2 cursor-pointer ${
                scope === 'all_shifts'
                  ? 'bg-[#B21F24] text-white border-[#B21F24]'
                  : 'bg-white text-[#71330F] border-[#71330F]/15'
              }`}
            >
              كل الورديات / بحث
            </button>
            {scope === 'all_shifts' && (
              <>
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl border-2 border-[#71330F]/20 text-xs font-bold outline-none focus:border-[#FFC20E]"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={orderNumberFilter}
                  onChange={(e) => setOrderNumberFilter(e.target.value)}
                  placeholder="رقم الأوردر (مثال 1)"
                  className="h-9 w-36 px-3 rounded-xl border-2 border-[#71330F]/20 text-xs font-bold outline-none focus:border-[#FFC20E]"
                />
                {(dateFilter || orderNumberFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateFilter('');
                      setOrderNumberFilter('');
                    }}
                    className="h-9 px-2.5 rounded-xl bg-gray-100 text-xs font-bold text-[#71330F] cursor-pointer"
                  >
                    مسح الفلتر
                  </button>
                )}
              </>
            )}
          </>
        ) : (
          <span className="h-9 px-3 inline-flex items-center rounded-xl bg-[#FFF4D8] border border-[#71330F]/15 text-xs font-black text-[#71330F]">
            معروض: أوردرات الوردية الحالية فقط
          </span>
        )}
        <span className="text-xs font-bold text-[#71330F]/60 mr-auto">
          {orders.length} طلب • {fmtEgp(orders.reduce((s, o) => s + o.total, 0))} ج.م
        </span>
      </div>

      {loading ? (
        <div className="text-center py-16 text-[#B21F24] font-bold">جاري التحميل...</div>
      ) : orders.length === 0 ? (
        <div className="py-16 text-center text-[#71330F]/60 font-bold">لا توجد طلبات مطابقة</div>
      ) : (
        <div className="space-y-2">
          {orders.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={async () => {
                if (window.api) setDetails(await window.api.orders.getDetails(o.id));
              }}
              className="w-full text-right p-3 rounded-2xl border-2 border-[#71330F]/15 hover:border-[#FFC20E] bg-white flex items-center justify-between cursor-pointer"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-black text-[#B21F24]">
                  #{String(o.daily_number).padStart(3, '0')}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#71330F]/70 bg-gray-100 px-2 py-0.5 rounded-md">
                  {fmtOrderDate(o)}
                </span>
                <span className="text-xs font-bold text-[#71330F] bg-[#FFF4D8] px-2 py-0.5 rounded-md">
                  {TYPE_LABEL[o.type] || o.type}
                </span>
                {o.shift_status === 'closed' && (
                  <span className="text-[11px] font-black bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md">
                    وردية مقفولة
                  </span>
                )}
                {(o.refunds_count > 0 || o.status !== 'paid') && (
                  <span className="text-xs font-black bg-[#C62828]/10 text-[#C62828] px-2 py-0.5 rounded-md">
                    {STATUS_LABEL[o.status] || o.status}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-[#71330F]/60">{fmtTime(o.paid_at)}</span>
                <span className="text-lg font-black text-[#B21F24]">{fmtEgp(o.total)} ج.م</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Details modal */}
      {details && (
        <OrderDetailsModal
          d={details}
          isManager={isManager}
          onClose={() => setDetails(null)}
          onPrint={async () => {
            try {
              if (window.api) await window.api.print.reprintReceipt(details.id);
            } catch (err) {
              alert('فشل إرسال الطباعة');
            }
          }}
          onRefund={() => {
            setRefundTarget(details);
            setRefundAmount('');
            setRefundReason('');
            setRefundError(null);
          }}
          onCollectDiff={() => {
            setDiffTarget(details);
            setDiffAmount('');
            setDiffMethod('cash');
            setDiffReason('');
            setDiffError(null);
            setDiffIdemKey(`diff-${details.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
          }}
        />
      )}

      {/* Refund modal */}
      {refundTarget && (
        <RefundModal
          busy={refundBusy}
          amount={refundAmount}
          setAmount={setRefundAmount}
          reason={refundReason}
          setReason={setRefundReason}
          error={refundError}
          onConfirm={submitRefund}
          onClose={() => setRefundTarget(null)}
          maxAmount={refundTarget.total}
          isClosedShift={refundTarget.shift_status === 'closed'}
          user={user}
        />
      )}

      {/* Collect difference modal */}
      {diffTarget && (
        <ApproveModal
          title="تحصيل فرق على الطلب"
          targetLabel={`#${String(diffTarget.daily_number).padStart(3, '0')} • ${fmtOrderDate(diffTarget)}${
            diffTarget.shift_status === 'closed' ? ' (سيُسجل على الوردية الحالية)' : ''
          }`}
          reason={diffReason}
          setReason={setDiffReason}
          error={diffError}
          busy={diffBusy}
          confirmLabel="تسجيل تحصيل الفرق"
          onConfirm={submitDifference}
          onClose={() => setDiffTarget(null)}
          hideManagerForManager={user.role !== 'cashier'}
          extra={
            <div className="space-y-2 mb-3">
              <input
                type="number"
                min={0}
                step={0.01}
                value={diffAmount}
                onChange={(e) => setDiffAmount(e.target.value)}
                placeholder="مبلغ الفرق بالجنيه"
                className="w-full h-11 px-3 rounded-2xl border-2 border-[#71330F]/20 text-sm font-black outline-none focus:border-[#FFC20E]"
              />
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'card', 'wallet'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDiffMethod(m)}
                    className={`h-9 rounded-xl text-xs font-black border-2 cursor-pointer ${
                      diffMethod === m
                        ? 'bg-[#B21F24] text-white border-[#B21F24]'
                        : 'bg-white text-[#71330F] border-[#71330F]/15'
                    }`}
                  >
                    {m === 'cash' ? 'نقدي' : m === 'card' ? 'فيزا' : 'محفظة'}
                  </button>
                ))}
              </div>
            </div>
          }
        />
      )}
    </div>
  );
}

function OrderDetailsModal({
  d,
  isManager,
  onClose,
  onPrint,
  onRefund,
  onCollectDiff,
}: {
  d: any;
  isManager: boolean;
  onClose: () => void;
  onPrint: () => void;
  onRefund: () => void;
  onCollectDiff: () => void;
}) {
  const refundable = d.status === 'paid' || d.status === 'partially_refunded';
  const isClosedShift = d.shift_status === 'closed';
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[60]" dir="rtl">
      <div className="bg-white rounded-3xl p-6 w-full max-w-2xl shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#71330F]/10">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-lg font-black text-[#B21F24]">
              طلب #{String(d.daily_number).padStart(3, '0')} — {fmtOrderDate(d)} — {STATUS_LABEL[d.status] || d.status}
            </h4>
            {isClosedShift && (
              <span className="text-[11px] font-black bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md">
                وردية مقفولة
              </span>
            )}
          </div>
          <button type="button" onClick={onClose} className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 font-bold cursor-pointer">
            ✕
          </button>
        </div>

        <div className="text-xs font-bold text-[#71330F]/70 space-y-1 mb-4">
          <div>
            النوع: {TYPE_LABEL[d.type] || d.type} {d.table_name ? `• ${d.table_name}` : ''}
          </div>
          <div>
            الكاشير: {d.cashier_name || '—'} • إنشاء: {fmtTime(d.created_at)} • دفع: {fmtTime(d.paid_at)}
          </div>
          {d.customer_name && (
            <div>
              العميل: {d.customer_name} {d.customer_phone || ''}
            </div>
          )}
          {d.delivery_address && <div>العنوان: {d.delivery_address} {d.delivery_area ? `(${d.delivery_area})` : ''}</div>}
          {d.payment_difference ? (
            <div className="text-amber-700">
              فرق تحصيل مسجل: {fmtEgp(d.payment_difference)} ج.م
            </div>
          ) : null}
          {d.void_reason && <div className="text-[#C62828]">سبب الإلغاء: {d.void_reason}</div>}
          {isClosedShift && (
            <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2 mt-2">
              هذا الأوردر من وردية مقفولة — العرض وإعادة الطباعة متاحان للجميع. أي استرداد أو تحصيل فرق يتطلب صلاحية مدير ويُسجَّل على الوردية الحالية بدون تعديل أرقام الوردية المقفولة.
            </div>
          )}
        </div>

        {/* Lines */}
        <table className="w-full text-xs mb-4">
          <thead>
            <tr className="text-[#71330F]/60 border-b border-[#71330F]/10">
              <td className="py-1 font-black">الصنف</td>
              <td className="font-black">كمية</td>
              <td className="font-black">إجمالي</td>
            </tr>
          </thead>
          <tbody>
            {(d.lines || []).map((l: any) => (
              <tr key={l.id} className="border-b border-[#71330F]/5">
                <td className="py-1.5 font-bold">
                  {l.name_snapshot}
                  {l.variant_name_snapshot ? ` (${l.variant_name_snapshot})` : ''}
                  {l.modifiers?.length > 0 && (
                    <span className="text-[#71330F]/60 block">« {l.modifiers.map((m: any) => m.name).join('، ')}</span>
                  )}
                  {l.note && <span className="text-[#C62828] block">📝 {l.note}</span>}
                </td>
                <td className="font-black">{l.qty}</td>
                <td className="font-black">{fmtEgp(l.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals + payments */}
        <div className="grid grid-cols-2 gap-4 text-xs font-bold mb-4">
          <div className="space-y-1 text-[#71330F]">
            <div className="flex justify-between">
              <span>المجموع الفرعي</span>
              <span>{fmtEgp(d.subtotal)}</span>
            </div>
            {d.discount_amount > 0 && (
              <div className="flex justify-between text-[#C62828]">
                <span>الخصم</span>
                <span>{fmtEgp(d.discount_amount)}</span>
              </div>
            )}
            {d.service_charge > 0 && (
              <div className="flex justify-between">
                <span>الخدمة</span>
                <span>{fmtEgp(d.service_charge)}</span>
              </div>
            )}
            {d.tax > 0 && (
              <div className="flex justify-between">
                <span>الضريبة</span>
                <span>{fmtEgp(d.tax)}</span>
              </div>
            )}
            {d.delivery_fee > 0 && (
              <div className="flex justify-between">
                <span>توصيل</span>
                <span>{fmtEgp(d.delivery_fee)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#B21F24] text-base">
              <span>الإجمالي</span>
              <span>{fmtEgp(d.total)} ج.م</span>
            </div>
          </div>
          <div className="space-y-1">
            {(d.payments || []).map((p: any) => (
              <div key={p.id} className="flex justify-between text-[#71330F]">
                <span>
                  {p.method === 'cash' ? 'نقدي' : p.method === 'card' ? 'فيزا' : 'محفظة'}
                  {p.payment_type === 'difference' ? ' (فرق)' : ''}
                </span>
                <span>{fmtEgp(p.amount)}</span>
              </div>
            ))}
            {(d.refunds || []).map((r: any) => (
              <div key={r.id} className="flex justify-between text-[#C62828]">
                <span>استرداد {fmtTime(r.created_at)}</span>
                <span>{fmtEgp(r.amount)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={onPrint}
            className="flex-1 h-11 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-sm cursor-pointer"
          >
            🖨️ إعادة طباعة
          </button>
          {refundable && (
            <>
              <button
                type="button"
                onClick={onCollectDiff}
                className="h-11 px-4 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-black text-sm cursor-pointer"
              >
                {isManager ? 'تحصيل فرق' : 'تحصيل فرق (مدير)'}
              </button>
              <button
                type="button"
                onClick={onRefund}
                className="h-11 px-5 rounded-xl bg-[#C62828]/10 hover:bg-[#C62828]/20 text-[#C62828] font-black text-sm cursor-pointer"
              >
                {isManager ? 'استرداد' : 'استرداد (مدير)'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function RefundModal({
  maxAmount,
  amount,
  setAmount,
  reason,
  setReason,
  error,
  busy,
  onConfirm,
  onClose,
  isClosedShift,
  user,
}: {
  maxAmount: number;
  amount: string;
  setAmount: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  error: string | null;
  busy: boolean;
  onConfirm: (approverId: string, pin: string) => void;
  onClose: () => void;
  isClosedShift?: boolean;
  user?: SafeUser;
}) {
  const [managers, setManagers] = useState<SafeUser[]>([]);
  const [approverId, setApproverId] = useState('');
  const [pin, setPin] = useState('');
  const needsApproval = !user || user.role === 'cashier';

  useEffect(() => {
    if (needsApproval) {
      loadManagers()
        .then(setManagers)
        .catch(() => undefined);
    }
  }, [needsApproval]);

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[61]" dir="rtl">
      <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl">
        <h4 className="text-lg font-black text-[#C62828] mb-2">استرداد مبلغ</h4>
        <div className="text-xs font-bold text-[#71330F]/70 mb-2">
          القيمة القصوى للاسترداد: {fmtEgp(maxAmount)} ج.م
        </div>
        {isClosedShift && (
          <div className="mb-3 p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
            ملاحظة: سيتم خصم هذا الاسترداد من الوردية الحالية المفتوحة فقط، ولن تتغير أرقام الوردية المقفولة.
          </div>
        )}
        <input
          type="number"
          min={0}
          step={0.01}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="المبلغ بالجنيه"
          className="w-full mb-3 h-11 px-3 rounded-2xl border-2 border-[#71330F]/20 text-sm font-black outline-none focus:border-[#FFC20E]"
        />
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="سبب الاسترداد (مطلوب)"
          className="w-full mb-3 p-3 rounded-2xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
        />
        {needsApproval && (
          <ManagerApproval approverId={approverId} setApproverId={setApproverId} pin={pin} setPin={setPin} managers={managers} />
        )}
        {error && <div className="mt-3 text-xs font-bold text-[#C62828]">{error}</div>}
        <div className="flex gap-2 mt-5">
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(approverId, pin)}
            className="flex-1 h-11 rounded-xl bg-[#C62828] hover:bg-[#C62828]/90 disabled:opacity-50 text-white font-black text-sm cursor-pointer"
          >
            {busy ? '...' : 'تنفيذ الاسترداد'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-5 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-black text-sm cursor-pointer"
          >
            تراجع
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================
// Tab 3: Customers
// =====================================================
function CustomersTab({ user }: { user: SafeUser }) {
  const [rows, setRows] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const [historyFor, setHistoryFor] = useState<any | null>(null);

  const load = useCallback(async () => {
    if (!window.api) return;
    setLoading(true);
    try {
      if (query.trim()) {
        setRows(await window.api.dining.customers.search(query.trim()));
      } else {
        setRows(await window.api.dining.customers.list());
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث بالاسم أو رقم الهاتف (أساسي أو إضافي)..."
          className="flex-1 h-11 px-4 rounded-2xl border-2 border-[#71330F]/20 text-sm font-bold outline-none focus:border-[#FFC20E]"
        />
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="h-11 px-4 rounded-2xl bg-[#B21F24] text-white text-xs font-black cursor-pointer whitespace-nowrap hover:bg-[#B21F24]/90"
        >
          ➕ عميل جديد
        </button>
      </div>
      {loading ? (
        <div className="text-center py-16 text-[#B21F24] font-bold">جاري التحميل...</div>
      ) : rows.length === 0 ? (
        <div className="py-16 text-center text-[#71330F]/60 font-bold">لا يوجد عملاء</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {rows.map((c) => (
            <div key={c.id} className="p-3 rounded-2xl border-2 border-[#71330F]/15 bg-white space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-black text-sm text-[#B21F24]">{c.name}</span>
                <span className="font-mono text-xs font-bold text-[#71330F]" dir="ltr">
                  {c.phone || '—'}
                </span>
              </div>
              {Array.isArray(c.extra_phones) && c.extra_phones.length > 0 && (
                <div className="text-[11px] font-mono text-[#71330F]/70" dir="ltr">
                  أرقام إضافية: {c.extra_phones.join(' • ')}
                </div>
              )}
              {(c.default_area || c.default_address) && (
                <div className="text-xs text-[#71330F]/80">
                  📍 {c.default_area ? `${c.default_area} — ` : ''}{c.default_address || ''}
                </div>
              )}
              <div className="text-xs text-[#71330F]/60">
                طلبات: {c.order_count || 0} • آخر طلب: {fmtTime(c.last_order_at)}
              </div>
              {c.notes && <div className="text-xs text-[#71330F]/70 bg-[#FFF4D8]/60 rounded-lg px-2 py-1">📝 {c.notes}</div>}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditing(c)}
                  className="flex-1 h-9 rounded-xl bg-[#FFF4D8] border border-[#71330F]/20 text-xs font-black text-[#71330F] cursor-pointer hover:border-[#FFC20E]"
                >
                  ✏️ تعديل
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryFor(c)}
                  className="flex-1 h-9 rounded-xl bg-white border border-[#71330F]/20 text-xs font-black text-[#B21F24] cursor-pointer hover:bg-[#FFF4D8]"
                >
                  📋 سجل الطلبات
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <CustomerFormModal
          user={user}
          customer={editing === 'new' ? null : editing}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {historyFor && (
        <CustomerOrdersModal
          customer={historyFor}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </div>
  );
}

function CustomerFormModal({
  user,
  customer,
  onSaved,
  onClose,
}: {
  user: SafeUser;
  customer: any | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(customer?.name || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [extraPhones, setExtraPhones] = useState(
    Array.isArray(customer?.extra_phones) ? customer.extra_phones.join(', ') : ''
  );
  const [address, setAddress] = useState(customer?.default_address || '');
  const [area, setArea] = useState(customer?.default_area || '');
  const [notes, setNotes] = useState(customer?.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!window.api) return;
    setError(null);
    if (!name.trim()) {
      setError('اسم العميل مطلوب');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim() || null,
        extra_phones: extraPhones.trim() || null,
        address: address.trim() || null,
        area: area.trim() || null,
        notes: notes.trim() || null,
      };
      if (customer) {
        await window.api.dining.customers.update(user.id, customer.id, payload);
      } else {
        await window.api.dining.customers.create(payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ العميل');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[70]" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-md border-3 border-[#71330F]/20 space-y-3">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-3">
          <h3 className="text-xl font-black text-[#B21F24]">
            {customer ? 'تعديل بيانات العميل' : 'إضافة عميل جديد'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-[#71330F] mb-1">الاسم *</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E]"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-[#71330F] mb-1">رقم الهاتف الأساسي</label>
          <input
            type="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^0-9٠-٩]/g, ''))}
            className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E] text-left"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-[#71330F] mb-1">أرقام إضافية (مفصولة بفاصلة)</label>
          <input
            type="text"
            dir="ltr"
            value={extraPhones}
            onChange={(e) => setExtraPhones(e.target.value)}
            placeholder="011xxxxxxxx, 012xxxxxxxx"
            className="w-full h-10 px-3 rounded-xl border-2 border-[#71330F]/15 text-xs font-semibold outline-none focus:border-[#FFC20E] text-left"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-bold text-[#71330F] mb-1">المنطقة</label>
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border-2 border-[#71330F]/15 text-xs font-semibold outline-none focus:border-[#FFC20E]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#71330F] mb-1">العنوان</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border-2 border-[#71330F]/15 text-xs font-semibold outline-none focus:border-[#FFC20E]"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-bold text-[#71330F] mb-1">ملاحظات</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full p-2.5 rounded-xl border-2 border-[#71330F]/15 text-xs font-semibold outline-none focus:border-[#FFC20E]"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className="flex-1 h-12 rounded-2xl bg-[#B21F24] text-white font-black text-sm cursor-pointer disabled:opacity-50"
          >
            {saving ? 'جاري الحفظ...' : 'حفظ'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-12 px-5 rounded-2xl bg-gray-100 text-[#71330F] font-bold text-sm cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

function CustomerOrdersModal({
  customer,
  onClose,
}: {
  customer: any;
  onClose: () => void;
}) {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!window.api) return;
    window.api.dining.customers
      .getOrderHistory(customer.id)
      .then(setOrders)
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [customer.id]);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[70]" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-lg max-h-[80vh] flex flex-col border-3 border-[#71330F]/20">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-3 mb-3">
          <div>
            <h3 className="text-xl font-black text-[#B21F24]">سجل طلبات: {customer.name}</h3>
            <p className="text-xs font-mono text-[#71330F]/70">{customer.phone || '—'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
        <div className="overflow-y-auto space-y-2 flex-1">
          {loading ? (
            <div className="text-center py-10 text-[#B21F24] font-bold">جاري التحميل...</div>
          ) : orders.length === 0 ? (
            <div className="text-center py-10 text-[#71330F]/60 font-bold">لا توجد طلبات مسجلة لهذا العميل</div>
          ) : (
            orders.map((o) => (
              <div key={o.id} className="p-3 rounded-xl border border-[#71330F]/15 bg-[#FFF4D8]/30 flex items-center justify-between">
                <div>
                  <div className="font-black text-sm text-[#B21F24] font-mono">
                    #{String(o.daily_number).padStart(3, '0')} • {o.order_date}
                  </div>
                  <div className="text-xs text-[#71330F]/70">
                    {o.type === 'delivery' ? 'دليفري' : o.type === 'dine_in' ? 'صالة' : 'تيك أواي'}
                    {o.delivery_area ? ` • ${o.delivery_area}` : ''}
                    {' • '}{o.status === 'paid' ? 'مدفوع' : o.status === 'held' ? 'معلّق' : o.status === 'void' ? 'ملغي' : o.status}
                  </div>
                </div>
                <div className="font-black text-sm text-[#71330F]">{fmtEgp(o.total)} ج.م</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// =====================================================
// Tab 4: Audit log
// =====================================================
function AuditTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!window.api) return;
      try {
        setRows(await window.api.audit.list(200));
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <div className="text-center py-16 text-[#B21F24] font-bold">جاري التحميل...</div>;

  return (
    <div className="space-y-1">
      {rows.map((a) => (
        <div
          key={a.id}
          className="p-2.5 rounded-xl border border-[#71330F]/10 bg-[#FFF4D8]/30 flex items-center justify-between"
        >
          <div className="flex items-center gap-2 text-xs">
            <span className="font-black text-[#B21F24]">{ACTION_LABEL[a.action] || a.action}</span>
            <span className="text-[#71330F]/50">({a.entity})</span>
            <span className="font-bold text-[#71330F]">{a.user_name || 'النظام'}</span>
          </div>
          <div className="text-xs text-[#71330F]/50 font-mono">{fmtTime(a.created_at)}</div>
        </div>
      ))}
    </div>
  );
}
