/**
 * Agina POS - Close Shift Modal (Blind Denomination Count)
 *
 * Cashiers count denominations without seeing expected_cash, sales totals, or differences.
 * Reconciliation and Z-report printing happen on the owner screen.
 */

import React, { useEffect, useState } from 'react';
import { ShiftInfo, SafeUser } from '@/types/api';
import {
  DenominationCounter,
  buildEmptyCounts,
  countsToArray,
  sumCountsPiasters,
} from '@/components/DenominationCounter';

interface CloseShiftModalProps {
  shift: ShiftInfo;
  user: SafeUser;
  onShiftClosed: () => void;
  onClose: () => void;
}

export function CloseShiftModal({ shift, user, onShiftClosed, onClose }: CloseShiftModalProps) {
  const [counts, setCounts] = useState<Record<number, number>>(() => buildEmptyCounts());
  const [cashierView, setCashierView] = useState<{
    orders_count: number;
    held_count: number;
  } | null>(null);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedMessage, setClosedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (window.api) {
      window.api.shifts
        .getCashierView(shift.id)
        .then((v) => setCashierView({ orders_count: v.orders_count, held_count: v.held_count }))
        .catch(() => {});
    }
  }, [shift.id]);

  const totalPiasters = sumCountsPiasters(counts);
  const totalEgp = (totalPiasters / 100).toLocaleString('ar-EG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const handleCloseShift = async () => {
    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        const res = await window.api.shifts.close(
          shift.id,
          countsToArray(counts),
          notes.trim() || undefined
        );
        setClosedMessage(res.message || 'تم إقفال الوردية. التسوية بتتم عند المالك.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل إغلاق الوردية');
      setLoading(false);
    }
  };

  if (closedMessage) {
    return (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
        <div className="bg-white rounded-3xl shadow-2xl p-8 w-full max-w-md border-3 border-[#71330F]/20 text-center space-y-5">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-green-100 text-[#2E7D32] flex items-center justify-center text-3xl font-black">
            ✓
          </div>
          <h2 className="text-xl font-black text-[#B21F24]">{closedMessage}</h2>
          <button
            type="button"
            onClick={onShiftClosed}
            className="w-full h-12 rounded-2xl bg-[#B21F24] text-white font-black text-base hover:brightness-110 cursor-pointer"
          >
            تم
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-3xl border-3 border-[#71330F]/20 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <h2 className="text-2xl font-black text-[#B21F24]">إقفال الوردية (عدّ أعمى)</h2>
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

        {cashierView && cashierView.held_count > 0 && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold">
            يوجد {cashierView.held_count} أوردر معلق (مسموح تفضل معلقة عند الإقفال).
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-sm font-bold">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <DenominationCounter counts={counts} onChange={setCounts} />

          <div className="bg-[#FFF4D8] rounded-2xl p-4 border border-[#71330F]/15 flex items-center justify-between">
            <span className="font-bold text-sm text-[#71330F]">مجموع عدّك:</span>
            <span className="font-black text-2xl text-[#B21F24]">{totalEgp} ج.م</span>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#71330F] mb-1">ملاحظات</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أي ملاحظات عند تسليم الدرج..."
              className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
            />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleCloseShift}
            className="w-full h-12 rounded-2xl bg-[#B21F24] text-white font-black text-base hover:brightness-110 disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'جاري الإقفال...' : 'إقفال الوردية'}
          </button>
        </div>
      </div>
    </div>
  );
}
