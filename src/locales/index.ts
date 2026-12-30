// Locale registry — the single place to add a language.
//
// To add one:
//   1. Generate a skeleton:  node scripts/new-locale.mjs <code> > src/locales/<code>.ts
//   2. Translate the values (any left in English simply fall through).
//   3. Add one line to LOCALES.
//   4. iPhone: add it to CFBundleLocalizations in ios/App/App/Info.plist. Apple tells
//      the app the phone's language only when it is declared there.
// The language pickers (Settings + projects screen) and detection all read
// from this list, so nothing else in the app needs touching.
//
// Each dictionary is a chunk of its own and only the one in use is loaded: all
// twelve together were half of what the web app downloaded before it could start.

export interface LocaleDef {
  /** Short language code, matched against navigator.language (e.g. 'fr'). */
  code: string;
  /** Native name shown in the language picker (e.g. 'Français'). */
  label: string;
  /** Loads the English-key → translation map. English is the source, so it has none. */
  load?: () => Promise<Record<string, string>>;
}

export const LOCALES: LocaleDef[] = [
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch', load: () => import('./de').then((m) => m.DE) },
  { code: 'es', label: 'Español', load: () => import('./es').then((m) => m.ES) },
  { code: 'fr', label: 'Français', load: () => import('./fr').then((m) => m.FR) },
  { code: 'it', label: 'Italiano', load: () => import('./it').then((m) => m.IT) },
  { code: 'nl', label: 'Nederlands', load: () => import('./nl').then((m) => m.NL) },
  { code: 'pl', label: 'Polski', load: () => import('./pl').then((m) => m.PL) },
  { code: 'pt', label: 'Português', load: () => import('./pt').then((m) => m.PT) },
  { code: 'ru', label: 'Русский', load: () => import('./ru').then((m) => m.RU) },
  { code: 'tr', label: 'Türkçe', load: () => import('./tr').then((m) => m.TR) },
  { code: 'ja', label: '日本語', load: () => import('./ja').then((m) => m.JA) },
  { code: 'ko', label: '한국어', load: () => import('./ko').then((m) => m.KO) },
  { code: 'zh', label: '中文', load: () => import('./zh').then((m) => m.ZH) },
];
