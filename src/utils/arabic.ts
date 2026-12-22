/**
 * Agina POS - Arabic Search Normalization
 *
 * Makes menu search forgiving for common Arabic input variations:
 * - Removes tashkeel (diacritics)
 * - Treats أ / إ / آ / ا as the same letter
 * - Treats ى as ي
 * - Treats ة as ه
 */

// Tashkeel & Quran annotation marks
const TASHKEEL = /[\u064B-\u0652\u0670\u0640]/g;

export function normalizeArabic(text: string): string {
  if (!text) return '';
  return text
    .replace(TASHKEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .trim();
}

/**
 * Check whether a "haystack" string matches a search "needle"
 * using Arabic-aware normalization on both sides.
 */
export function arabicIncludes(haystack: string | null | undefined, needle: string): boolean {
  if (!needle || !needle.trim()) return true;
  if (!haystack) return false;
  return normalizeArabic(haystack).includes(normalizeArabic(needle));
}
