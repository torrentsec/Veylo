// Locale-aware formatting. Nothing here hardcodes a currency symbol, date order or
// number format: everything goes through Intl with the visitor's locale.

/** Undefined lets Intl use the browser's preferred locale. */
const LOCALE: string | undefined = undefined;

export function formatMoney(minor: number, currency: string, minorUnits = 1): string {
  return new Intl.NumberFormat(LOCALE, { style: 'currency', currency }).format(minor / minorUnits);
}

/** A card timestamp, shown in the card's own time zone and labelled with it. */
export function formatCardTime(iso: string | null, timeZone: string): string {
  if (!iso) return 'Time not recorded';
  // dateStyle/timeStyle can't be combined with timeZoneName, so spell the fields out.
  return new Intl.DateTimeFormat(LOCALE, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZone, timeZoneName: 'short',
  }).format(new Date(iso));
}

export function formatDate(isoDate: string | null): string {
  if (!isoDate) return '—';
  // A calendar date with no time: format it as UTC so it never shifts a day.
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(`${isoDate}T00:00:00Z`));
}

/** "Today, 10:42" / "Yesterday, 18:05" / "3 Dec 2026, 09:12" in the visitor's time zone. */
export function formatLastUpdated(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat(LOCALE, { timeStyle: 'short' }).format(d);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0 || days === 1) {
    const rel = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' }).format(-days, 'day');
    return `${rel.charAt(0).toLocaleUpperCase() + rel.slice(1)}, ${time}`;
  }
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// ---------- data status (brand guidelines 5.3) ----------

export type DataStatus = 'current' | 'stale' | 'example' | 'unavailable';

export const STATUS_LABEL: Record<DataStatus, string> = {
  current: 'Up to date',
  stale: 'Needs updating',
  example: 'Example data',
  unavailable: 'Unavailable',
};

/** Card data older than this is no longer presented as current. */
export const FRESH_FOR_MS = 24 * 60 * 60 * 1000;

export function dataStatus(scannedAt: string | undefined, platform: string | undefined, now = Date.now()): DataStatus {
  if (platform === 'sample') return 'example';
  if (!scannedAt || Number.isNaN(Date.parse(scannedAt))) return 'unavailable';
  return now - Date.parse(scannedAt) <= FRESH_FOR_MS ? 'current' : 'stale';
}

export function sourceLabel(platform: string | undefined): string {
  switch (platform) {
    case 'android': return 'Card scan · Veylo for Android';
    case 'ios': return 'Card scan · Veylo for iOS';
    case 'sample': return 'Example data';
    default: return 'Card scan';
  }
}
