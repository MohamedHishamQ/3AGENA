/**
 * Agina POS - Close Shift Modal (Z-Report Reconciliation)
 */

import React, { useState, useEffect } from 'react';
import { ShiftInfo, ShiftSummaryInfo, SafeUser } from '@/types/api';
import { Numpad } from '@/components/Numpad';

interface CloseShiftModalProps {
  shift: ShiftInfo;
  user: SafeUser;
  onShiftClosed: (summary: ShiftSummaryInfo) => void;
  onClose: () => void;
}

export function CloseShiftModal({ shift, user, onShiftClosed, onClose }: CloseShiftModalProps) {
  const [summary, setSummary] = useState<ShiftSummaryInfo | null>(null);
  const [countedStr, setCountedStr] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (window.api) {
      window.api.shifts.getSummary(shift.id).then((s: ShiftSummaryInfo) => {
        setSummary(s);
        const expectedEgp = (s.expected_cash / 100).toFixed(2);
        setCountedStr(expectedEgp.endsWith('.00') ? Math.round(s.expected_cash / 100).toString() : expectedEgp);
      });
    }
  }, [shift.id]);

  const piastersToEgp = (p: number) => (p / 100).toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const countedEgp = parseFloat(countedStr) || 0;
  const countedPiasters = Math.round(countedEgp * 100);
  const expectedPiasters = summary?.expected_cash ?? 0;
  const diffPiasters = countedPiasters - expectedPiasters;
  const diffEgp = diffPiasters / 100;

  const handleCloseShift = async () => {
    if (countedEgp < 0) {
      setError('لا يمكن إدخال مبلغ نقدية سالب');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        const closedSummary = await window.api.shifts.close(
          shift.id,
          user.id,
          countedPiasters,
          notes.trim() || undefined
        );
        // Print the Z-report (Phase E) — failure never blocks the shift close
        try {
          await window.api.print.enqueueShiftReport(shift.id);
        } catch (printErr) {
          console.error('Z-report print failed', printErr);
        }
        onShiftClosed(closedSummary);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل إغلاق الوردية');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-3xl border-3 border-[#71330F]/20">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <h2 className="text-2xl font-black text-[#B21F24]">إغلاق الوردية وتسوية الخزينة (تقرير Z)</h2>
            <p className="text-xs text-[#71330F]/70 font-semibold mt-0.5">
              الكاشير: <span className="text-[#B21F24] font-bold">{user.name}</span> | بدأت في:{' '}
              {new Date(shift.opened_at).toLocaleTimeString('ar-EG')}
            </p>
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
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-sm font-bold">
            {error}
          </div>
        )}

        {(summary?.unpaid_held_count ?? 0) > 0 && (
          <div className="mb-4 p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-900 text-sm font-black flex items-center justify-between">
            <span>
              ⚠️ تنبيه: يوجد {summary?.unpaid_held_count} أوردر معلق غير مدفوع لم يُحاسَب بعد
            </span>
            <span>الإجمالي: {piastersToEgp(summary?.unpaid_held_total || 0)} ج.م</span>
          </div>
        )}

        <div className="flex flex-col md:flex-row gap-6">
          {/* Left: Summary calculations */}
          <div className="flex-1 space-y-3">
            <div className="bg-[#FFF4D8] p-4 rounded-2xl border border-[#71330F]/15 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-[#71330F]/80">النقدية الافتتاحية:</span>
                <span className="font-bold text-[#71330F]">{piastersToEgp(summary?.opening_cash || 0)} ج.م</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#71330F]/80">مبيعات الكاش (نقدي):</span>
                <span className="font-bold text-[#2E7D32]">+{piastersToEgp(summary?.cash_sales || 0)} ج.م</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#71330F]/80">إدخال نقدية (درج):</span>
                <span className="font-bold text-[#2E7D32]">+{piastersToEgp(summary?.cash_in || 0)} ج.م</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#71330F]/80">إخراج نقدية (مصاريف درج):</span>
                <span className="font-bold text-[#C62828]">-{piastersToEgp(summary?.cash_out || 0)} ج.م</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#71330F]/80">مرتجعات نقدية:</span>
                <span className="font-bold text-[#C62828]">-{piastersToEgp(summary?.cash_refunds || 0)} ج.م</span>
              </div>
              <div className="pt-2 border-t border-[#71330F]/20 flex justify-between items-center">
                <span className="font-black text-[#B21F24] text-base">النقدية المتوقعة في الدرج:</span>
                <span className="font-black text-[#B21F24] text-xl">{piastersToEgp(expectedPiasters)} ج.م</span>
              </div>
            </div>

            {/* Other Sales summary */}
            <div className="grid grid-cols-2 gap-2 text-xs text-[#71330F]/80 bg-gray-50 p-3 rounded-xl border border-gray-200">
              <div>فيزا / بطاقات: <span className="font-bold text-[#71330F]">{piastersToEgp(summary?.card_sales || 0)} ج.م</span></div>
              <div>محفظة / انستاباي: <span className="font-bold text-[#71330F]">{piastersToEgp(summary?.wallet_sales || 0)} ج.م</span></div>
              <div>إجمالي الطلبات: <span className="font-bold text-[#71330F]">{summary?.orders_count || 0} طلب</span></div>
              <div>إجمالي مبيعات الوردية: <span className="font-bold text-[#B21F24]">{piastersToEgp(summary?.total_sales || 0)} ج.م</span></div>
            </div>

            {/* Difference indicator */}
            <div
              className={`p-3.5 rounded-xl border flex items-center justify-between ${
                diffPiasters === 0
                  ? 'bg-green-50 border-green-200 text-[#2E7D32]'
                  : diffPiasters > 0
                  ? 'bg-blue-50 border-blue-200 text-blue-800'
                  : 'bg-red-50 border-red-200 text-[#C62828]'
              }`}
            >
              <span className="font-bold text-sm">
                {diffPiasters === 0
                  ? 'العهدة متطابقة تماماً ✓'
                  : diffPiasters > 0
                  ? `فائض في الدرج: +${diffEgp.toFixed(2)} ج.م`
                  : `عجز في الدرج: ${diffEgp.toFixed(2)} ج.م ⚠️`}
              </span>
              <span className="text-xs font-semibold">
                (المعدود: {countedEgp} | المتوقع: {(expectedPiasters / 100).toFixed(2)})
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#71330F] mb-1">ملاحظات الإغلاق</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="سبب العجز أو الفائض إن وجد..."
                className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none"
              />
            </div>
          </div>

          {/* Right: Numpad for Counted Cash */}
          <div className="flex flex-col items-center">
            <label className="block text-sm font-bold text-[#71330F] mb-1">
              النقدية الفعلية المعدودة بالدرج:
            </label>
            <div className="w-full relative mb-3">
              <input
                type="text"
                readOnly
                value={countedStr}
                className="w-full h-14 px-4 pr-12 rounded-2xl bg-cream border-2 border-[#71330F]/20 text-2xl font-black text-[#B21F24] text-center"
              />
              <span className="absolute left-4 top-4 text-sm font-bold text-[#71330F]/60">ج.م</span>
            </div>

            <Numpad
              value={countedStr}
              onChange={setCountedStr}
              onSubmit={handleCloseShift}
              submitLabel={loading ? 'جاري الإغلاق...' : 'تأكيد وإغلاق الوردية'}
              submitDisabled={loading}
              showDecimal={true}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
