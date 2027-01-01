/**
 * Agina POS - Discount Modal (order-level discount)
 *
 * Percent or fixed discount with a mandatory reason.
 * Cashiers over their limit need manager/owner PIN approval (in-modal).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Numpad } from '@/components/Numpad';
import { SafeUser } from '@/types/api';

export interface OrderDiscount {
  type: 'percent' | 'fixed';
  value: number; // percent (0-100) or fixed piasters
  reason: string;
  approvalToken?: string;
}

interface DiscountModalProps {
  user: SafeUser;
  subtotalPiasters: number;
  initial: OrderDiscount | null;
  onApply: (discount: OrderDiscount) => void;
  onClose: () => void;
}

interface ApproverResult {
  id: string;
  name: string;
}

export function DiscountModal({ user, subtotalPiasters, initial, onApply, onClose }: DiscountModalProps) {
  const [type, setType] = useState<'percent' | 'fixed'>(initial?.type || 'percent');
  const [valueStr, setValueStr] = useState(
    initial ? (initial.type === 'percent' ? String(initial.value) : String(initial.value / 100)) : ''
  );
  const [reason, setReason] = useState(initial?.reason || '');
  const [error, setError] = useState<string | null>(null);
  const [approvingManagers, setApprovingManagers] = useState(false);
  const [managerList, setManagerList] = useState<SafeUser[]>([]);
  const [selectedManager, setSelectedManager] = useState<SafeUser | null>(null);
  const [managerPin, setManagerPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const parsedValue = parseFloat(valueStr) || 0;
  const discountValue = type === 'percent' ? parsedValue : Math.round(parsedValue * 100);
  const discountAmountPiasters =
    type === 'percent' ? Math.round(subtotalPiasters * (Math.min(parsedValue, 100) / 100)) : discountValue;

  const needsManagerApproval =
    user.role !== 'owner' && user.role !== 'manager' &&
    type === 'percent' && parsedValue > user.max_discount_percent;

  // Load managers when approval is needed
  useEffect(() => {
    if (approvingManagers && managerList.length === 0 && window.api) {
      window.api.users.list().then((users) => {
        setManagerList(users.filter((u) => u.role !== 'cashier' && u.active));
      });
    }
  }, [approvingManagers, managerList.length]);

  const percentLabel = useMemo(() => {
    if (parsedValue > 100) return 'لا يمكن أن تصل الخصم إلى 100%';
    return '';
  }, [parsedValue]);

  const authenticateManager = async (): Promise<string | null> => {
    if (!selectedManager || !window.api) return null;
    const res = await window.api.users.authenticate(selectedManager.id, managerPin, 'approval');
    if (!res.success || !res.user || !res.approvalToken) {
      setPinError(res.error || 'رقم سري خاطئ للمدير');
      return null;
    }
    return res.approvalToken;
  };

  const handleApply = async () => {
    setError(null);
    if (parsedValue <= 0) {
      setError('أدخل قيمة الخصم');
      return;
    }
    if (type === 'percent' && parsedValue > 100) {
      setError('لا يمكن أن تصل الخصم إلى 100%');
      return;
    }
    if (type === 'fixed' && discountAmountPiasters > subtotalPiasters) {
      setError('الخصم أكبر من قيمة الطلب');
      return;
    }
    if (reason.trim().length < 5) {
      setError('سبب الخصم إجباري (٥ حروف على الأقل)');
      return;
    }
    if (needsManagerApproval) {
      setApprovingManagers(true);
      return;
    }
    onApply({ type, value: discountValue, reason: reason.trim() });
  };

  const handleManagerConfirm = async () => {
    setPinError(null);
    const token = await authenticateManager();
    if (token) {
      onApply({ type, value: discountValue, reason: reason.trim(), approvalToken: token });
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-lg border-3 border-[#71330F]/20 my-6">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <h3 className="text-2xl font-black text-[#B21F24]">خصم على الطلب</h3>
            <span className="text-xs text-[#71330F]/70 font-semibold">
              {user.role !== 'cashier'
                ? 'خصم حر (مدير/مالك)'
                : `الحد الأقصى لك: ${user.max_discount_percent}% (يتطلب موافقة مدير للتجاوز)`}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Type selector */}
        <div className="grid grid-cols-2 gap-2.5 mb-4">
          <button
            type="button"
            onClick={() => setType('percent')}
            className={`min-h-[52px] rounded-2xl font-black text-sm cursor-pointer transition-all ${
              type === 'percent'
                ? 'bg-[#B21F24] text-white shadow-md'
                : 'border-2 border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
            }`}
          >
            نسبة مئوية %
          </button>
          <button
            type="button"
            onClick={() => setType('fixed')}
            className={`min-h-[52px] rounded-2xl font-black text-sm cursor-pointer transition-all ${
              type === 'fixed'
                ? 'bg-[#B21F24] text-white shadow-md'
                : 'border-2 border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
            }`}
          >
            مبلغ ثابت ج.م
          </button>
        </div>

        {type === 'percent' && (
          <div className="flex gap-2 mb-3">
            {[10, 20, 50].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setValueStr(String(p))}
                className="flex-1 min-h-[44px] rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black text-sm text-[#B21F24] hover:border-[#FFC20E] cursor-pointer"
              >
                {p}%
              </button>
            ))}
          </div>
        )}

        {!approvingManagers ? (
          <>
            <div className="mb-3">
              <span className="block text-xs font-bold text-[#71330F] mb-1">
                {type === 'percent' ? 'نسبة الخصم:' : 'مبلغ الخصم (ج.م):'}
              </span>
              <Numpad
                value={valueStr}
                onChange={setValueStr}
                showDecimal
                maxLength={6}
                submitDisabled
              />
            </div>

            <div className="mb-3">
              <span className="block text-xs font-bold text-[#71330F] mb-1">سبب الخصم (إلزامي):</span>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثال: عميل دائم، عرض، خطأ في الطلب..."
                className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E]"
              />
            </div>

            <div className="mb-1 flex items-center justify-between text-xs font-bold text-[#71330F]">
              <span>قيمة الخصم:</span>
              <span className="text-[#C62828] text-base font-black">
                {(discountAmountPiasters / 100).toLocaleString()} ج.م
              </span>
            </div>

            {error && (
              <div className="mt-2 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
                {error}
              </div>
            )}
            {percentLabel && !error && (
              <div className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold text-center">
                {percentLabel}
              </div>
            )}

            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={handleApply}
                className="flex-1 h-14 rounded-2xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black shadow-md cursor-pointer active:scale-98 transition-all"
              >
                تطبيق الخصم
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-14 px-6 rounded-2xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </>
        ) : (
          /* Manager PIN approval */
          <div>
            <div className="p-3 mb-3 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-800 text-xs font-bold text-center">
              الخصم يتجاوز حدك المسموح ({user.max_discount_percent}%) — يلزم موافقة مدير أو المالك
            </div>

            {!selectedManager ? (
              <div className="grid grid-cols-2 gap-2.5">
                {managerList.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedManager(m)}
                    className="min-h-[56px] rounded-2xl border-2 border-[#71330F]/15 bg-white font-black text-sm text-[#71330F] hover:border-[#FFC20E] cursor-pointer"
                  >
                    {m.name}
                    <span className="block text-[10px] text-[#71330F]/60 font-bold">
                      {m.role === 'owner' ? 'مالك' : 'مدير'}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <>
                <p className="text-center text-sm font-black text-[#71330F] mb-2">
                  رقم سري للمدير: {selectedManager.name}
                </p>
                <div className="text-center font-black text-3xl text-[#B21F24] tracking-[0.5em] h-12" dir="ltr">
                  {'•'.repeat(managerPin.length)}
                </div>
                <Numpad
                  value={managerPin}
                  onChange={(v) => setManagerPin(v.replace(/[^0-9]/g, ''))}
                  maxLength={6}
                  onSubmit={handleManagerConfirm}
                  submitDisabled={managerPin.length < 4}
                  submitLabel="موافقة"
                />
                {pinError && (
                  <div className="mt-2 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
                    {pinError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedManager(null)}
                  className="mt-2 w-full h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-[#71330F] cursor-pointer"
                >
                  تغيير المدير
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
