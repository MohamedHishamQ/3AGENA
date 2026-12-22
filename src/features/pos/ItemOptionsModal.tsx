/**
 * Agina POS - Item Options Modal (Sizes & Modifiers Picker)
 * 
 * Screen 5: Touch-friendly dialog to pick sizes/variants and modifier options.
 */

import React, { useState } from 'react';
import { MenuItemInfo, ModifierGroupInfo, OrderLineItem } from '@/types/api';

interface ItemOptionsModalProps {
  item: MenuItemInfo;
  modifierGroups: ModifierGroupInfo[];
  onConfirm: (line: OrderLineItem) => void;
  onClose: () => void;
}

export function ItemOptionsModal({
  item,
  modifierGroups,
  onConfirm,
  onClose,
}: ItemOptionsModalProps) {
  // If item has variants, default to first variant
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    item.variants && item.variants.length > 0 ? item.variants[0].id : ''
  );

  // Selected modifiers: set of option objects
  const [selectedModifiers, setSelectedModifiers] = useState<
    { option_id: string; name_snapshot: string; price_delta_snapshot: number }[]
  >([]);

  const [lineNote, setLineNote] = useState('');
  const [qty, setQty] = useState(1);

  // Linked modifier groups for this item
  const relevantGroups = modifierGroups.filter((g) =>
    item.modifier_group_ids ? item.modifier_group_ids.includes(g.id) : false
  );

  const currentVariant = item.variants?.find((v) => v.id === selectedVariantId);
  const basePricePiasters = currentVariant ? currentVariant.price : (item.base_price || 0);

  const modifiersSumPiasters = selectedModifiers.reduce(
    (sum, m) => sum + m.price_delta_snapshot,
    0
  );

  const unitTotalPiasters = basePricePiasters + modifiersSumPiasters;
  const totalLinePiasters = unitTotalPiasters * qty;

  const handleToggleModifier = (opt: { id: string; name_ar: string; price_delta: number }) => {
    const isSelected = selectedModifiers.some((m) => m.option_id === opt.id);
    if (isSelected) {
      setSelectedModifiers(selectedModifiers.filter((m) => m.option_id !== opt.id));
    } else {
      setSelectedModifiers([
        ...selectedModifiers,
        {
          option_id: opt.id,
          name_snapshot: opt.name_ar,
          price_delta_snapshot: opt.price_delta,
        },
      ]);
    }
  };

  const handleAdd = () => {
    const line: OrderLineItem = {
      item_id: item.id,
      variant_id: currentVariant ? currentVariant.id : null,
      name_snapshot: item.name_ar,
      variant_name_snapshot: currentVariant ? currentVariant.name_ar : null,
      unit_price_snapshot: basePricePiasters,
      qty,
      note: lineNote.trim() || null,
      modifiers: selectedModifiers,
    };
    onConfirm(line);
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none overflow-y-auto" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-xl border-3 border-[#71330F]/20 my-6">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <div>
            <span className="text-xs font-bold text-[#71330F]/60 bg-cream px-2 py-0.5 rounded-md">
              {item.category_name_ar}
            </span>
            <h3 className="text-2xl font-black text-[#B21F24] mt-1">{item.name_ar}</h3>
            {item.description && (
              <p className="text-xs text-[#71330F]/70 mt-0.5">{item.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="space-y-5 max-h-[60vh] overflow-y-auto pr-1">
          {/* Sizes / Variants Picker */}
          {item.variants && item.variants.length > 0 && (
            <div>
              <span className="block text-sm font-black text-[#71330F] mb-2">
                اختر الحجم / المقاس <span className="text-[#C62828]">*</span>:
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                {item.variants.map((v) => {
                  const isSelected = selectedVariantId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`min-h-[64px] p-2.5 rounded-2xl border-2 flex flex-col items-center justify-center transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#B21F24] bg-[#FFF4D8] shadow-sm scale-[1.02]'
                          : 'border-[#71330F]/15 hover:border-[#FFC20E] bg-white'
                      }`}
                    >
                      <span className="font-black text-sm text-[#71330F]">{v.name_ar}</span>
                      <span className="font-extrabold text-sm text-[#B21F24] mt-0.5">
                        {v.price / 100} ج.م
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Modifier Groups */}
          {relevantGroups.map((g) => (
            <div key={g.id} className="border-t border-[#71330F]/10 pt-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-black text-[#71330F]">{g.name_ar}:</span>
                <span className="text-xs text-[#71330F]/60 font-medium">
                  {g.required ? '(مطلوب)' : '(اختياري)'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {g.options?.map((opt) => {
                  const isChecked = selectedModifiers.some((m) => m.option_id === opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleToggleModifier(opt)}
                      className={`min-h-[48px] px-3 py-2 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                        isChecked
                          ? 'border-[#B21F24] bg-[#FFF4D8] shadow-xs'
                          : 'border-[#71330F]/15 hover:border-[#FFC20E] bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-bold ${
                          isChecked ? 'bg-[#B21F24] text-white border-[#B21F24]' : 'border-gray-300'
                        }`}>
                          {isChecked ? '✓' : ''}
                        </span>
                        <span className="text-xs font-bold text-[#71330F]">{opt.name_ar}</span>
                      </div>
                      {opt.price_delta > 0 && (
                        <span className="text-xs font-black text-[#B21F24]">
                          +{opt.price_delta / 100} ج.م
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Line Notes */}
          <div className="border-t border-[#71330F]/10 pt-3">
            <label className="block text-xs font-bold text-[#71330F] mb-1">
              ملاحظة خاصة على هذا الصنف (مثل: تسوية زيادة، بدون بصل...):
            </label>
            <input
              type="text"
              value={lineNote}
              onChange={(e) => setLineNote(e.target.value)}
              placeholder="اكتب ملاحظات التحضير للمطبخ..."
              className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-xs font-semibold outline-none focus:border-[#FFC20E]"
            />
          </div>

          {/* Quantity Controls */}
          <div className="border-t border-[#71330F]/10 pt-3 flex items-center justify-between">
            <span className="text-sm font-bold text-[#71330F]">الكمية:</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setQty(Math.max(1, qty - 1))}
                className="w-12 h-12 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-black text-xl flex items-center justify-center cursor-pointer active:scale-95"
              >
                -
              </button>
              <span className="w-10 text-center font-black text-xl text-[#B21F24]">
                {qty}
              </span>
              <button
                type="button"
                onClick={() => setQty(qty + 1)}
                className="w-12 h-12 rounded-xl bg-[#FFC20E] hover:bg-[#FFC20E]/90 text-[#B21F24] font-black text-xl flex items-center justify-center cursor-pointer active:scale-95"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Footer & Add Button */}
        <div className="mt-6 pt-4 border-t border-[#71330F]/15 flex items-center justify-between gap-4">
          <div>
            <span className="text-xs text-[#71330F]/60 font-bold block">إجمالي الصنف:</span>
            <span className="text-2xl font-black text-[#B21F24]">
              {totalLinePiasters / 100} ج.م
            </span>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            className="h-14 px-8 rounded-2xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-lg shadow-md cursor-pointer active:scale-98 transition-all flex items-center gap-2"
          >
            <span>إضافة إلى الطلب</span>
            <span>←</span>
          </button>
        </div>
      </div>
    </div>
  );
}
