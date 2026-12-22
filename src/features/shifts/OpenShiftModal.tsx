/**
 * Agina POS - Open Shift Modal / Screen
 */

import React, { useState } from 'react';
import { SafeUser, ShiftInfo } from '@/types/api';
import { Numpad } from '@/components/Numpad';

interface OpenShiftModalProps {
  user: SafeUser;
  onShiftOpened: (shift: ShiftInfo) => void;
  onCancel?: () => void;
}

export function OpenShiftModal({ user, onShiftOpened, onCancel }: OpenShiftModalProps) {
  const [amountStr, setAmountStr] = useState('500'); // Default 500 EGP
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quickAmounts = [0, 200, 300, 500, 1000];

  const handleOpenShift = async () => {
    const egp = parseFloat(amountStr) || 0;
    if (egp < 0) {
      setError('لا يمكن إدخال قيمة سالبة');
      return;
    }

    const piasters = Math.round(egp * 100);

    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        const shift = await window.api.shifts.open(user.id, piasters, notes.trim());
        onShiftOpened(shift);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل فتح الوردية');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-xl border-3 border-[#71330F]/20">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <h2 className="text-2xl font-black text-[#B21F24]">فتح وردية جديدة</h2>
            <p className="text-xs text-[#71330F]/70 font-semibold mt-0.5">
              الكاشير: <span className="text-[#B21F24] font-bold">{user.name}</span>
            </p>
          </div>
          <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#FFC20E] text-[#B21F24]">
            درج الكاشير
          </span>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-sm font-bold">
            {error}
          </div>
        )}

        <div className="flex flex-col md:flex-row gap-6">
          {/* Left inputs */}
          <div className="flex-1 space-y-4">
            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1">
                النقدية الافتتاحية (بالجنيه المصري) <span className="text-[#C62828]">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  value={amountStr}
                  className="w-full h-14 px-4 pr-12 rounded-2xl bg-cream border-2 border-[#71330F]/20 text-2xl font-black text-[#B21F24] text-center"
                />
                <span className="absolute left-4 top-4 text-sm font-bold text-[#71330F]/60">ج.م</span>
              </div>
            </div>

            {/* Quick Amount Buttons */}
            <div>
              <span className="text-xs font-bold text-[#71330F]/60 mb-2 block">مبالغ سريعة:</span>
              <div className="grid grid-cols-3 gap-2">
                {quickAmounts.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmountStr(amt.toString())}
                    className="h-11 rounded-xl bg-cream hover:bg-[#FFC20E]/40 border border-[#71330F]/20 font-bold text-sm text-[#B21F24] active:scale-95 transition-all cursor-pointer"
                  >
                    {amt} ج.م
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#71330F] mb-1">ملاحظات (اختياري)</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="أية ملاحظات حول العهدة أو بداية العمل..."
                className="w-full h-20 p-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none resize-none focus:border-[#FFC20E]"
              />
            </div>

            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="w-full py-2.5 rounded-xl border border-[#71330F]/20 text-sm font-bold text-[#71330F]/70 hover:bg-gray-50"
              >
                إلغاء وتسجيل الخروج
              </button>
            )}
          </div>

          {/* Right: Numpad */}
          <div className="flex justify-center">
            <Numpad
              value={amountStr}
              onChange={setAmountStr}
              onSubmit={handleOpenShift}
              submitLabel={loading ? 'جاري الفتح...' : 'تأكيد فتح الوردية'}
              submitDisabled={loading}
              showDecimal={true}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
