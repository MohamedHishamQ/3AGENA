/**
 * Agina POS - Table Picker Modal (Dine-in)
 */

import React from 'react';
import { TableRowInfo } from '@/types/api';

interface TablePickerModalProps {
  tables: TableRowInfo[];
  currentTableId: string | null;
  onPick: (table: TableRowInfo) => void;
  onClose: () => void;
}

export function TablePickerModal({ tables, currentTableId, onPick, onClose }: TablePickerModalProps) {
  const zones = Array.from(new Set(tables.map((t) => t.zone || 'بدون منطقة')));

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-2xl border-3 border-[#71330F]/20 my-6">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <h3 className="text-2xl font-black text-[#B21F24]">اختر الطاولة</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {tables.length === 0 ? (
          <p className="text-center text-sm font-bold text-[#71330F]/70 py-8">
            لا توجد طاولات — أضفها من الإعدادات أو البيانات النموذجية
          </p>
        ) : (
          <div className="space-y-5 max-h-[60vh] overflow-y-auto">
            {zones.map((zone) => (
              <div key={zone}>
                <span className="block text-xs font-black text-[#71330F]/70 mb-2">{zone}</span>
                <div className="grid grid-cols-4 gap-2.5">
                  {tables
                    .filter((t) => (t.zone || 'بدون منطقة') === zone)
                    .sort((a, b) => a.sort_order - b.sort_order)
                    .map((t) => {
                      const isCurrent = t.id === currentTableId;
                      const isPaid = t.status === 'occupied' && !isCurrent;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onPick(t)}
                          className={`min-h-[64px] rounded-2xl border-2 flex flex-col items-center justify-center transition-all cursor-pointer ${
                            isCurrent
                              ? 'border-[#B21F24] bg-[#B21F24]/10 shadow-sm'
                              : isPaid
                              ? 'border-amber-300 bg-amber-50 hover:border-amber-500'
                              : 'border-[#71330F]/15 hover:border-[#FFC20E] bg-white'
                          }`}
                        >
                          <span className="font-black text-base text-[#71330F]">{t.name}</span>
                          <span className={`text-[10px] font-bold ${isPaid ? 'text-amber-600' : 'text-[#2E7D32]'}`}>
                            {isCurrent ? 'الطلب الحالي' : isPaid ? 'مشغولة' : 'خالية'}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => onPickerClear()}
          className="mt-4 w-full h-12 rounded-2xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold cursor-pointer"
        >
          مسح اختيار الطاولة
        </button>
      </div>
    </div>
  );

  function onPickerClear() {
    onPick({ id: '', name: '', zone: null, sort_order: 0, status: 'free' });
  }
}
