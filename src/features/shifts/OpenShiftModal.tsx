/**
 * Agina POS - Open Shift Modal / Screen (Denomination Counting + Handover)
 */

import React, { useEffect, useState } from 'react';
import { SafeUser, ShiftInfo } from '@/types/api';
import {
  DenominationCounter,
  buildEmptyCounts,
  countsToArray,
  sumCountsPiasters,
} from '@/components/DenominationCounter';

interface OpenShiftModalProps {
  user: SafeUser;
  onShiftOpened: (shift: ShiftInfo) => void;
  onCancel?: () => void;
}

export function OpenShiftModal({ user, onShiftOpened, onCancel }: OpenShiftModalProps) {
  const [counts, setCounts] = useState<Record<number, number>>(() => buildEmptyCounts());
  const [notes, setNotes] = useState('');
  const [lastHandover, setLastHandover] = useState<{
    shift_id: string;
    closed_at: string | null;
    closing_counted_total: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (window.api) {
      window.api.shifts
        .getLastClosedHandover()
        .then((res) => setLastHandover(res))
        .catch(() => {});
    }
  }, []);

  const totalPiasters = sumCountsPiasters(counts);
  const totalEgp = (totalPiasters / 100).toLocaleString('ar-EG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const handleOpenShift = async () => {
    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        const shift = await window.api.shifts.open(
          countsToArray(counts),
          notes.trim() || undefined
        );
        onShiftOpened(shift);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل فتح الوردية');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-3xl border-3 border-[#71330F]/20 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <h2 className="text-2xl font-black text-[#B21F24]">فتح وردية جديدة</h2>
            <p className="text-xs text-[#71330F]/70 font-semibold mt-0.5">
              الكاشير: <span className="text-[#B21F24] font-bold">{user.name}</span>
            </p>
          </div>
          <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#FFC20E] text-[#B21F24]">
            عدّ العهدة الافتتاحية بالفئات
          </span>
        </div>

        {lastHandover && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-center justify-between">
            <span>
              اقتراح الاستلام (آخر وردية مقفولة):{' '}
              {(lastHandover.closing_counted_total / 100).toLocaleString('ar-EG', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}{' '}
              ج.م
            </span>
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
            <span className="font-bold text-sm text-[#71330F]">إجمالي العهدة الافتتاحية المعدودة:</span>
            <span className="font-black text-2xl text-[#B21F24]">{totalEgp} ج.م</span>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#71330F] mb-1">ملاحظات (اختياري)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أية ملاحظات حول العهدة أو بداية العمل..."
              className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
            />
          </div>

          <div className="flex gap-3 pt-2">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 h-12 rounded-2xl border-2 border-[#71330F]/20 text-sm font-bold text-[#71330F]/80 hover:bg-gray-50 cursor-pointer"
              >
                إلغاء وتسجيل الخروج
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={handleOpenShift}
              className="flex-[2] h-12 rounded-2xl bg-[#B21F24] text-white font-black text-base hover:brightness-110 disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'جاري الفتح...' : 'تأكيد فتح الوردية'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
