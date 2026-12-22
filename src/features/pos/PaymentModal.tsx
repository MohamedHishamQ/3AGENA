/**
 * Agina POS - Payment Dialog & Split Payments
 * 
 * Screen 6: Cash, Card, Wallet/InstaPay, Quick Amount Buttons, Change Due, Split Payment.
 */

import React, { useState } from 'react';
import { PaymentItem, PaymentMethod } from '@/types/api';
import { Numpad } from '@/components/Numpad';

interface PaymentModalProps {
  totalPiasters: number;
  title?: string;
  allowDifference?: boolean;
  onConfirmPayment: (payments: PaymentItem[], meta?: { collectedAmount?: number; idempotencyKey?: string }) => void | Promise<void>;
  onClose: () => void;
}

export function PaymentModal({
  totalPiasters,
  title,
  allowDifference = false,
  onConfirmPayment,
  onClose,
}: PaymentModalProps) {
  const totalEgp = totalPiasters / 100;
  const [method, setMethod] = useState<PaymentMethod | 'split'>('cash');

  // Single method cash inputs
  const [cashReceivedStr, setCashReceivedStr] = useState(totalEgp.toString());

  // Split payment state
  const [splitCashStr, setSplitCashStr] = useState('');
  const [splitOtherMethod, setSplitOtherMethod] = useState<'card' | 'wallet'>('card');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(
    () => `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  const cashReceivedEgp = parseFloat(cashReceivedStr) || 0;
  const cashReceivedPiasters = Math.round(cashReceivedEgp * 100);
  const changeDueEgp = Math.max(0, cashReceivedEgp - totalEgp);
  const diffPiasters = cashReceivedPiasters - totalPiasters;

  // Quick Amount preset buttons
  const quickCashPresets = [
    { label: 'بالضبط', value: totalEgp },
    { label: '50', value: 50 },
    { label: '100', value: 100 },
    { label: '200', value: 200 },
    { label: '500', value: 500 },
  ].filter((p) => p.value >= totalEgp || p.label === 'بالضبط');

  const handlePay = async () => {
    if (submitting) return;
    setError(null);

    let payments: PaymentItem[] = [];
    let collectedAmount = totalPiasters;

    if (method === 'cash') {
      if (!allowDifference && cashReceivedEgp < totalEgp) {
        setError('المبلغ المستلم أقل من إجمالي الطلب');
        return;
      }
      if (allowDifference && cashReceivedPiasters < 0) {
        setError('المبلغ المستلم غير صالح');
        return;
      }
      collectedAmount = cashReceivedPiasters;
      payments = [
        {
          method: 'cash',
          amount: totalPiasters,
          received: cashReceivedPiasters,
          change: Math.round(changeDueEgp * 100),
        },
      ];
    } else if (method === 'card' || method === 'wallet') {
      payments = [
        {
          method,
          amount: totalPiasters,
          received: totalPiasters,
          change: 0,
        },
      ];
    } else if (method === 'split') {
      const cashPartEgp = parseFloat(splitCashStr) || 0;
      if (cashPartEgp <= 0 || cashPartEgp >= totalEgp) {
        setError('يرجى تحديد جزء نقدي صحيح أقل من الإجمالي');
        return;
      }
      const otherPartEgp = totalEgp - cashPartEgp;
      payments = [
        {
          method: 'cash',
          amount: Math.round(cashPartEgp * 100),
          received: Math.round(cashPartEgp * 100),
          change: 0,
        },
        {
          method: splitOtherMethod,
          amount: Math.round(otherPartEgp * 100),
          received: Math.round(otherPartEgp * 100),
          change: 0,
        },
      ];
    }

    setSubmitting(true);
    try {
      await onConfirmPayment(payments, { collectedAmount, idempotencyKey });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الدفع');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none overflow-y-auto" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-2xl border-3 border-[#71330F]/20 my-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <h3 className="text-2xl font-black text-[#B21F24]">{title || 'نافذة سداد الطلب'}</h3>
            <span className="text-xs text-[#71330F]/70 font-semibold">
              اختر طريقة السداد وأدخل المبلغ المستلم
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
            {error}
          </div>
        )}

        {/* Method Picker */}
        <div className="grid grid-cols-4 gap-2.5 mb-5">
          <button
            type="button"
            onClick={() => setMethod('cash')}
            className={`min-h-[56px] rounded-2xl font-black text-sm flex flex-col items-center justify-center transition-all cursor-pointer ${
              method === 'cash'
                ? 'bg-[#B21F24] text-white shadow-md scale-[1.02]'
                : 'bg-white border-2 border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
            }`}
          >
            <span className="text-base">💵</span>
            <span>نقدي (كاش)</span>
          </button>
          <button
            type="button"
            onClick={() => setMethod('card')}
            className={`min-h-[56px] rounded-2xl font-black text-sm flex flex-col items-center justify-center transition-all cursor-pointer ${
              method === 'card'
                ? 'bg-[#B21F24] text-white shadow-md scale-[1.02]'
                : 'bg-white border-2 border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
            }`}
          >
            <span className="text-base">💳</span>
            <span>فيزا / بطاقة</span>
          </button>
          <button
            type="button"
            onClick={() => setMethod('wallet')}
            className={`min-h-[56px] rounded-2xl font-black text-sm flex flex-col items-center justify-center transition-all cursor-pointer ${
              method === 'wallet'
                ? 'bg-[#B21F24] text-white shadow-md scale-[1.02]'
                : 'bg-white border-2 border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
            }`}
          >
            <span className="text-base">📱</span>
            <span>محفظة / انستاباي</span>
          </button>
          <button
            type="button"
            onClick={() => setMethod('split')}
            className={`min-h-[56px] rounded-2xl font-black text-sm flex flex-col items-center justify-center transition-all cursor-pointer ${
              method === 'split'
                ? 'bg-[#B21F24] text-white shadow-md scale-[1.02]'
                : 'bg-white border-2 border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
            }`}
          >
            <span className="text-base">⚖️</span>
            <span>دفع مجزأ</span>
          </button>
        </div>

        {/* Total Display Banner */}
        <div className="bg-[#FFF4D8] p-4 rounded-2xl border-2 border-[#71330F]/15 mb-5 flex items-center justify-between">
          <span className="text-sm font-bold text-[#71330F]">المطلوب سداده:</span>
          <span className="text-3xl font-black text-[#B21F24]">{totalEgp} ج.م</span>
        </div>

        {/* Content Body Based on Method */}
        {method === 'cash' && (
          <div className="flex flex-col md:flex-row gap-6">
            <div className="flex-1 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">
                  المبلغ المستلم من العميل:
                </label>
                <div className="relative">
                  <input
                    type="text"
                    readOnly
                    value={cashReceivedStr}
                    className="w-full h-14 px-4 pr-12 rounded-2xl bg-cream border-2 border-[#71330F]/20 text-2xl font-black text-[#B21F24] text-center"
                  />
                  <span className="absolute left-4 top-4 text-sm font-bold text-[#71330F]/60">ج.م</span>
                </div>
              </div>

              {/* Quick Cash Presets */}
              <div>
                <span className="text-[10px] font-bold text-[#71330F]/60 mb-1.5 block">مبالغ سريعة:</span>
                <div className="grid grid-cols-3 gap-2">
                  {quickCashPresets.map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCashReceivedStr(p.value.toString())}
                      className="h-11 rounded-xl bg-cream hover:bg-[#FFC20E]/40 border border-[#71330F]/20 font-bold text-xs text-[#B21F24] active:scale-95 transition-all cursor-pointer"
                    >
                      {p.label === 'بالضبط' ? 'المبلغ بالضبط' : `${p.value} ج.م`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Change Due / Difference indicator */}
              {allowDifference && diffPiasters !== 0 ? (
                <div
                  className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                    diffPiasters > 0
                      ? 'bg-green-50 border-green-200 text-[#2E7D32]'
                      : 'bg-amber-50 border-amber-300 text-amber-900'
                  }`}
                >
                  <span className="text-sm font-bold">
                    {diffPiasters > 0 ? 'فائض عن الإجمالي:' : 'فرق / عجز عن الإجمالي:'}
                  </span>
                  <span className="text-2xl font-black">
                    {diffPiasters > 0 ? '+' : ''}
                    {(diffPiasters / 100).toFixed(2)} ج.م
                  </span>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-green-50 border border-green-200 flex items-center justify-between">
                  <span className="text-sm font-bold text-[#2E7D32]">الباقي للعميل:</span>
                  <span className="text-2xl font-black text-[#2E7D32]">{changeDueEgp.toFixed(2)} ج.م</span>
                </div>
              )}
            </div>

            {/* Numpad */}
            <div className="flex justify-center">
              <Numpad
                value={cashReceivedStr}
                onChange={setCashReceivedStr}
                onSubmit={handlePay}
                submitLabel={submitting ? 'جاري التسجيل...' : `تأكيد واستلام ${cashReceivedEgp} ج.م`}
                submitDisabled={submitting || (!allowDifference && cashReceivedEgp < totalEgp)}
                showDecimal={true}
              />
            </div>
          </div>
        )}

        {(method === 'card' || method === 'wallet') && (
          <div className="py-8 text-center space-y-4">
            <div className="text-5xl">{method === 'card' ? '💳' : '📱'}</div>
            <h4 className="text-xl font-bold text-[#B21F24]">
              {method === 'card' ? 'الدفع عبر البطاقة (فيزا / ماستركارد)' : 'الدفع عبر المحفظة الإلكترونية أو انستاباي'}
            </h4>
            <p className="text-sm text-[#71330F]/70 max-w-sm mx-auto">
              مرر البطاقة على ماكينة الدفع أو استلم التحويل، ثم اضغط تأكيد لتسجيل المعاملة.
            </p>
            <button
              type="button"
              onClick={handlePay}
              disabled={submitting}
              className="w-full max-w-sm h-14 bg-[#B21F24] hover:bg-[#B21F24]/90 disabled:opacity-50 text-white font-black text-lg rounded-2xl shadow-md cursor-pointer transition-all active:scale-98 mx-auto block"
            >
              {submitting ? 'جاري التسجيل...' : `تأكيد استلام ${totalEgp} ج.م ←`}
            </button>
          </div>
        )}

        {method === 'split' && (
          <div className="space-y-4">
            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-3">
              <span className="block text-xs font-bold text-[#71330F]">
                توزيع المبلغ (المطلوب {totalEgp} ج.م):
              </span>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">
                    جزء الكاش (نقدي):
                  </label>
                  <input
                    type="number"
                    value={splitCashStr}
                    onChange={(e) => setSplitCashStr(e.target.value)}
                    placeholder="مثال: 100"
                    className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20 text-sm font-bold text-[#B21F24] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">
                    طريقة الجزء المتبقي:
                  </label>
                  <select
                    value={splitOtherMethod}
                    onChange={(e) => setSplitOtherMethod(e.target.value as 'card' | 'wallet')}
                    className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20 text-sm font-bold bg-white outline-none"
                  >
                    <option value="card">فيزا / بطاقة</option>
                    <option value="wallet">محفظة / انستاباي</option>
                  </select>
                </div>
              </div>

              {splitCashStr && (
                <div className="flex justify-between text-xs font-bold pt-2 border-t border-gray-200 text-[#71330F]">
                  <span>المتبقي على {splitOtherMethod === 'card' ? 'الفيزا' : 'المحفظة'}:</span>
                  <span className="text-[#B21F24] text-sm">
                    {Math.max(0, totalEgp - (parseFloat(splitCashStr) || 0)).toFixed(2)} ج.م
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handlePay}
              disabled={submitting || !splitCashStr || parseFloat(splitCashStr) <= 0 || parseFloat(splitCashStr) >= totalEgp}
              className="w-full h-14 bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-lg rounded-2xl shadow-md cursor-pointer transition-all active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'جاري التسجيل...' : 'تأكيد الدفع المجزأ ←'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
