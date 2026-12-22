/**
 * Agina POS - Drawer Cash In / Cash Out Modal
 */

import React, { useState } from 'react';
import { ShiftInfo, SafeUser } from '@/types/api';
import { Numpad } from '@/components/Numpad';

interface CashInOutModalProps {
  shift: ShiftInfo;
  user: SafeUser;
  onSuccess: () => void;
  onClose: () => void;
}

export function CashInOutModal({ shift, user, onSuccess, onClose }: CashInOutModalProps) {
  const [type, setType] = useState<'in' | 'out'>('out');
  const [amountStr, setAmountStr] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const presetsOut = [
    'شراء ثلج',
    'مصاريف نقل / وقود',
    'مستلزمات نظافة عاجلة',
    'شراء خضار / طوارئ',
    'دفع لمورد نقدي',
    'أخرى',
  ];

  const presetsIn = [
    'إدخال فكة للدرج',
    'إيداع نقدي إضافي',
    'استرداد عهدة',
    'أخرى',
  ];

  const handleSubmit = async () => {
    const egp = parseFloat(amountStr) || 0;
    if (egp <= 0) {
      setError('يرجى إدخال مبلغ أكبر من الصفر');
      return;
    }

    if (!reason.trim()) {
      setError('يرجى تحديد أو كتابة سبب الحركة النقدية');
      return;
    }

    const piasters = Math.round(egp * 100);

    if (user.role === 'cashier' && type === 'out' && egp > 500) {
      setError('لا يمكن للكاشير صرف أكثر من 500 ج.م دون موافقة المدير');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        await window.api.shifts.addCashMovement(shift.id, user.id, type, piasters, reason.trim());
        onSuccess();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الحركة النقدية');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-2xl border-3 border-[#71330F]/20">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <h2 className="text-xl font-black text-[#B21F24]">حركة نقدية بالدرج (داخل / خارج)</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-sm font-bold">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mb-4">
          <button
            type="button"
            onClick={() => {
              setType('out');
              setReason('');
            }}
            className={`h-13 rounded-2xl font-bold text-base flex items-center justify-center gap-2 cursor-pointer transition-all ${
              type === 'out'
                ? 'bg-[#C62828] text-white shadow-md'
                : 'bg-gray-100 text-[#71330F] hover:bg-gray-200'
            }`}
          >
            <span>💸 إخراج نقدية من الدرج (مصروف)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setType('in');
              setReason('');
            }}
            className={`h-13 rounded-2xl font-bold text-base flex items-center justify-center gap-2 cursor-pointer transition-all ${
              type === 'in'
                ? 'bg-[#2E7D32] text-white shadow-md'
                : 'bg-gray-100 text-[#71330F] hover:bg-gray-200'
            }`}
          >
            <span>📥 إدخال نقدية للدرج (فكة / إيداع)</span>
          </button>
        </div>

        <div className="flex flex-col md:flex-row gap-6">
          <div className="flex-1 space-y-4">
            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1">
                المبلغ (بالجنيه المصري) <span className="text-[#C62828]">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  value={amountStr}
                  placeholder="0"
                  className="w-full h-14 px-4 pr-12 rounded-2xl bg-cream border-2 border-[#71330F]/20 text-2xl font-black text-[#B21F24] text-center"
                />
                <span className="absolute left-4 top-4 text-sm font-bold text-[#71330F]/60">ج.م</span>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1.5">
                السبب <span className="text-[#C62828]">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2 mb-2">
                {(type === 'out' ? presetsOut : presetsIn).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setReason(p === 'أخرى' ? '' : p)}
                    className={`p-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      reason === p
                        ? 'border-[#B21F24] bg-[#FFF4D8] text-[#B21F24]'
                        : 'border-[#71330F]/15 hover:border-[#FFC20E] bg-white text-[#71330F]'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="اكتب تفاصيل السبب..."
                className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
              />
            </div>
          </div>

          <div className="flex justify-center">
            <Numpad
              value={amountStr}
              onChange={setAmountStr}
              onSubmit={handleSubmit}
              submitLabel={loading ? 'جاري التسجيل...' : 'تسجيل الحركة'}
              submitDisabled={loading || !amountStr}
              showDecimal={true}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
