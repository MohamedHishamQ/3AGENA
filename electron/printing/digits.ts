/**
 * Agina POS - Printing templates helpers
 */

/**
 * Money to a display string in EGP. Western digits by default,
 * or Arabic-Indic when the receipt_digits setting says so.
 */
export function formatMoney(piasters: number, digits: 'western' | 'arabic_indic' = 'western'): string {
  const value = piasters / 100;
  const str = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return digits === 'arabic_indic' ? toArabicIndic(str) : str;
}

export function toArabicIndic(s: string): string {
  const arab = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return s.replace(/[0-9]/g, (d) => arab[Number(d)]);
}

/**
 * Escape HTML entities for templates
 */
export function esc(s: string | null | undefined): string {
  if (!s) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escMoney(piasters: number, digits: 'western' | 'arabic_indic' = 'western'): string {
  return esc(formatMoney(piasters, digits));
}
