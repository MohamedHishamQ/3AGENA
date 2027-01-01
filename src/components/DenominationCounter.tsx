import React from 'react';

export interface DenominationItem {
  denomination_piasters: number;
  qty: number;
}

export const DENOMINATION_LABELS: Array<{ piasters: number; label: string }> = [
  { piasters: 20000, label: '200 ج' },
  { piasters: 10000, label: '100 ج' },
  { piasters: 5000, label: '50 ج' },
  { piasters: 2000, label: '20 ج' },
  { piasters: 1000, label: '10 ج' },
  { piasters: 500, label: '5 ج' },
  { piasters: 100, label: '1 ج' },
  { piasters: 50, label: '0.5 ج' },
  { piasters: 25, label: '0.25 ج' },
];

interface DenominationCounterProps {
  counts: Record<number, number>;
  onChange: (next: Record<number, number>) => void;
}

export function buildEmptyCounts(): Record<number, number> {
  const map: Record<number, number> = {};
  for (const d of DENOMINATION_LABELS) {
    map[d.piasters] = 0;
  }
  return map;
}

export function countsToArray(counts: Record<number, number>): DenominationItem[] {
  return DENOMINATION_LABELS.map((d) => ({
    denomination_piasters: d.piasters,
    qty: Math.max(0, Math.floor(counts[d.piasters] || 0)),
  }));
}

export function sumCountsPiasters(counts: Record<number, number>): number {
  return DENOMINATION_LABELS.reduce(
    (sum, d) => sum + d.piasters * Math.max(0, Math.floor(counts[d.piasters] || 0)),
    0
  );
}

export function DenominationCounter({ counts, onChange }: DenominationCounterProps) {
  const setQty = (piasters: number, raw: number) => {
    const qty = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
    onChange({ ...counts, [piasters]: qty });
  };

  return (
    <div className="grid grid-cols-3 gap-2.5">
      {DENOMINATION_LABELS.map(({ piasters, label }) => {
        const qty = counts[piasters] || 0;
        const lineEgp = ((piasters * qty) / 100).toLocaleString('ar-EG', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        });
        return (
          <div
            key={piasters}
            className="bg-[#FFF4D8]/60 border-2 border-[#71330F]/15 rounded-2xl p-2.5 flex flex-col gap-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="font-black text-sm text-[#B21F24]">{label}</span>
              <span className="text-[11px] font-bold text-[#71330F]/70">{lineEgp} ج</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setQty(piasters, qty - 1)}
                className="w-8 h-9 rounded-xl bg-white border border-[#71330F]/20 font-black text-[#71330F] hover:bg-gray-100 cursor-pointer"
              >
                -
              </button>
              <input
                type="number"
                min={0}
                step={1}
                value={qty}
                onChange={(e) => setQty(piasters, parseInt(e.target.value, 10) || 0)}
                className="w-full h-9 text-center rounded-xl bg-white border border-[#71330F]/20 font-black text-sm text-[#71330F] outline-none focus:border-[#FFC20E]"
              />
              <button
                type="button"
                onClick={() => setQty(piasters, qty + 1)}
                className="w-8 h-9 rounded-xl bg-[#FFC20E] border border-[#71330F]/20 font-black text-[#B21F24] hover:brightness-95 cursor-pointer"
              >
                +
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
