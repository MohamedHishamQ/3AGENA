/**
 * Agina POS - Reusable Touch-Friendly Numpad Component
 * 
 * Complies with minimum touch target requirements (>= 48x48px).
 * Large Arabic numbers, haptic/active visual feedback.
 */

import React, { useEffect } from 'react';

interface NumpadProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  maxLength?: number;
  showDecimal?: boolean;
  submitLabel?: string;
  submitDisabled?: boolean;
}

// Convert Arabic-Indic / Extended digits to ASCII so physical keyboards
// with an Arabic layout (٠١٢ / ۰۱۲) still work
const digitValue = (key: string): string | null => {
  if (/^[0-9]$/.test(key)) return key;
  const code = key.codePointAt(0)!;
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660); // ٠-٩
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0); // ۰-۹
  return null;
};

export function Numpad({
  value,
  onChange,
  onSubmit,
  maxLength = 6,
  showDecimal = false,
  submitLabel = 'تأكيد',
  submitDisabled = false,
}: NumpadProps) {
  const handleDigit = (digit: string) => {
    if (maxLength && value.length >= maxLength) return;
    onChange(value + digit);
  };

  const handleBackspace = () => {
    onChange(value.slice(0, -1));
  };

  const handleClear = () => {
    onChange('');
  };

  // Physical keyboard support: digits type into the numpad,
  // Backspace deletes, Escape clears, Enter submits
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const digit = digitValue(e.key);
      if (digit) {
        e.preventDefault();
        e.stopPropagation();
        handleDigit(digit);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleClear();
      } else if (e.key === 'Enter' && onSubmit && !submitDisabled) {
        e.preventDefault();
        e.stopPropagation();
        onSubmit();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  });

  return (
    <div className="flex flex-col gap-3 w-full max-w-sm select-none" dir="ltr">
      {/* 3x4 Grid */}
      <div className="grid grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <button
            key={digit}
            type="button"
            onClick={() => handleDigit(digit)}
            className="h-16 rounded-xl bg-white text-[#71330F] font-bold text-2xl border-2 border-[#71330F]/15 shadow-sm active:scale-95 active:bg-[#FFC20E]/30 transition-all cursor-pointer flex items-center justify-center font-['Cairo']"
          >
            {digit}
          </button>
        ))}

        {/* Bottom Row */}
        {showDecimal ? (
          <button
            type="button"
            onClick={() => {
              if (!value.includes('.')) onChange(value + '.');
            }}
            className="h-16 rounded-xl bg-white text-[#71330F] font-bold text-2xl border-2 border-[#71330F]/15 shadow-sm active:scale-95 active:bg-[#FFC20E]/30 transition-all cursor-pointer flex items-center justify-center font-['Cairo']"
          >
            .
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClear}
            className="h-16 rounded-xl bg-red-50 text-[#C62828] font-bold text-base border-2 border-[#C62828]/20 shadow-sm active:scale-95 active:bg-red-100 transition-all cursor-pointer flex items-center justify-center font-['Cairo']"
          >
            مسح
          </button>
        )}

        <button
          type="button"
          onClick={() => handleDigit('0')}
          className="h-16 rounded-xl bg-white text-[#71330F] font-bold text-2xl border-2 border-[#71330F]/15 shadow-sm active:scale-95 active:bg-[#FFC20E]/30 transition-all cursor-pointer flex items-center justify-center font-['Cairo']"
        >
          0
        </button>

        <button
          type="button"
          onClick={handleBackspace}
          className="h-16 rounded-xl bg-amber-50 text-[#71330F] font-bold text-lg border-2 border-[#71330F]/20 shadow-sm active:scale-95 active:bg-amber-100 transition-all cursor-pointer flex items-center justify-center font-['Cairo']"
          title="حذف"
        >
          ⌫
        </button>
      </div>

      {/* Submit Button */}
      {onSubmit && (
        <button
          type="button"
          onClick={onSubmit}
          disabled={submitDisabled}
          className="h-16 mt-1 w-full rounded-xl bg-[#B21F24] text-white font-bold text-xl shadow-md active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#B21F24]/90 transition-all cursor-pointer flex items-center justify-center font-['Cairo']"
        >
          {submitLabel}
        </button>
      )}
    </div>
  );
}
