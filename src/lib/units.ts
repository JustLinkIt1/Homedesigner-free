export type Units = 'metric' | 'imperial';

const CM_PER_IN = 2.54;

/** Format a centimetre length for display in the user's chosen units. */
export function formatLength(cm: number, units: Units): string {
  if (units === 'imperial') {
    const totalIn = cm / CM_PER_IN;
    let ft = Math.floor(totalIn / 12);
    let inch = Math.round(totalIn - ft * 12);
    if (inch === 12) {
      ft += 1;
      inch = 0;
    }
    if (ft === 0) return `${inch}"`;
    return inch === 0 ? `${ft}'` : `${ft}'${inch}"`;
  }
  return cm >= 100 ? `${(cm / 100).toFixed(2)} m` : `${Math.round(cm)} cm`;
}

/** Format a cm² area for display. */
export function formatArea(cm2: number, units: Units): string {
  const m2 = Math.abs(cm2) / 10000;
  if (units === 'imperial') return `${(m2 * 10.7639).toFixed(1)} ft²`;
  return `${m2.toFixed(2)} m²`;
}

// --- Part 57: imperial plan-import width + US default on first run ----------

export const M_PER_FT = 0.3048;
/** Import dialog's "real-world width" slider in feet (the metric 3-40 m range). */
export const IMPORT_WIDTH_FT = { min: 10, max: 130, step: 1, initial: 40 } as const;
/** Metric slider, unchanged. */
export const IMPORT_WIDTH_M = { min: 3, max: 40, step: 0.5, initial: 12 } as const;

export const feetFromMetres = (m: number): number => Math.round(m / M_PER_FT);
export const metresFromFeet = (ft: number): number => ft * M_PER_FT;

/** Starting width in metres for the import dialog, in the user's units. */
export const initialImportWidthM = (units: Units): number =>
  units === 'imperial' ? metresFromFeet(IMPORT_WIDTH_FT.initial) : IMPORT_WIDTH_M.initial;

/** IANA zones in the 50 states + DC (territories left out). Used only to stop an
 *  en-US browser outside the US (a common default) from counting as US. */
const US_TIME_ZONE = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Adak|Boise|Detroit|Juneau|Sitka|Metlakatla|Nome|Yakutat|Menominee|Indiana\/[A-Za-z_]+|Kentucky\/[A-Za-z_]+|North_Dakota\/[A-Za-z_]+)|Pacific\/Honolulu|US\/[A-Za-z_-]+)$/;

/** Region subtag of a BCP 47 tag ('en-US' → 'US'), or null. */
export function regionOf(tag: string): string | null {
  try {
    const region = new Intl.Locale(tag).region;
    if (region) return region.toUpperCase();
  } catch { /* malformed tag: fall through */ }
  const m = /^[A-Za-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2}|\d{3})(?:[-_]|$)/.exec(tag);
  return m ? m[1].toUpperCase() : null;
}

/**
 * US = the device's primary locale has region US (en-US, es-US…) AND, when a
 * time zone is known, it is a US one. Android's WebView reports the system
 * locale in navigator.languages, so web and app read the same thing.
 */
export function isUsDevice(locales: readonly string[], timeZone?: string | null): boolean {
  const primary = locales.find((l) => typeof l === 'string' && l.length > 0);
  if (!primary || regionOf(primary) !== 'US') return false;
  return !timeZone || US_TIME_ZONE.test(timeZone);
}

/** Units a brand-new install starts in. Any doubt → metric (today's default). */
export function deviceDefaultUnits(): Units {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const locales = nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [];
    let timeZone: string | undefined;
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* unknown */ }
    return isUsDevice(locales, timeZone) ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}
