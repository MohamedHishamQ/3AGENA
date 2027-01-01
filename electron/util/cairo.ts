/**
 * Agina POS - Africa/Cairo Timezone Utilities
 *
 * All timestamps in SQLite are stored in UTC ISO-8601 format.
 * Every "business day" decision uses Africa/Cairo via Intl.DateTimeFormat
 * (never a fixed +02:00 offset, since Egypt observes DST).
 */

const cairoDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const cairoDisplayFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const cairoPartsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Parse an ISO string or SQLite `YYYY-MM-DD HH:MM:SS` UTC timestamp into a Date.
 */
export function parseUtcDate(isoOrSqlite: string | Date): Date {
  if (isoOrSqlite instanceof Date) return isoOrSqlite;
  const trimmed = String(isoOrSqlite).trim();
  // SQLite datetime('now') produces 'YYYY-MM-DD HH:MM:SS' without timezone -> treat as UTC
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    return new Date(trimmed.replace(' ', 'T') + 'Z');
  }
  return new Date(trimmed);
}

/**
 * Returns 'YYYY-MM-DD' in Africa/Cairo timezone.
 */
export function cairoDayKey(d: Date = new Date()): string {
  const date = parseUtcDate(d);
  return cairoDateFmt.format(date);
}

/**
 * Returns current UTC ISO-8601 string for storage.
 */
export function cairoNowIso(): string {
  return new Date().toISOString();
}

/**
 * Formats a UTC ISO or SQLite timestamp for display/printing in Africa/Cairo.
 */
export function cairoDisplay(iso: string): string {
  const d = parseUtcDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return cairoDisplayFmt.format(d);
}

/**
 * Returns the UTC ISO-8601 timestamp for 00:00:00.000 of the given Cairo dayKey ('YYYY-MM-DD').
 */
export function cairoDayStartIso(dayKey: string): string {
  const [y, m, day] = dayKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !day) {
    throw new Error(`Invalid dayKey: ${dayKey}`);
  }
  // Start with an approximate UTC midnight (Cairo is UTC+2 or UTC+3)
  const approxUtc = Date.UTC(y, m - 1, day, 0, 0, 0, 0);
  // Check what Cairo wall-clock time approxUtc corresponds to, then subtract the offset
  const parts = cairoPartsFmt.formatToParts(new Date(approxUtc));
  const get = (type: string) => parseInt(parts.find((p) => p.type === type)?.value || '0', 10);
  const cairoAsUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') === 24 ? 0 : get('hour'),
    get('minute'),
    get('second'),
    0
  );
  const offsetMs = cairoAsUtc - approxUtc;
  let candidate = approxUtc - offsetMs;

  // Verify in case midnight itself crosses a DST boundary
  const checkParts = cairoPartsFmt.formatToParts(new Date(candidate));
  const checkHour = parseInt(checkParts.find((p) => p.type === 'hour')?.value || '0', 10) % 24;
  if (checkHour !== 0) {
    const checkAsUtc = Date.UTC(
      parseInt(checkParts.find((p) => p.type === 'year')?.value || '0', 10),
      parseInt(checkParts.find((p) => p.type === 'month')?.value || '1', 10) - 1,
      parseInt(checkParts.find((p) => p.type === 'day')?.value || '1', 10),
      checkHour,
      parseInt(checkParts.find((p) => p.type === 'minute')?.value || '0', 10),
      parseInt(checkParts.find((p) => p.type === 'second')?.value || '0', 10),
      0
    );
    candidate -= checkAsUtc - Date.UTC(y, m - 1, day, 0, 0, 0, 0);
  }

  return new Date(candidate).toISOString();
}
