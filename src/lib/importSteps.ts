// Where people drop out of an import (EXEC, 26 Dec 2026: the Android
// app; 28 Dec 2026: the website too, which changes nothing on the screen).
//
// `import_step` says which fixed step of the import window was reached, and for a
// failure one fixed reason. Never the file, its name, its size, an error's own
// text or the plan. Each detail goes at most once per app session (on the web: per tab), so a second try
// is not counted and the steps stay far below the server's daily cap per install.
// `import_result` keeps its meaning; this only explains what lies before it.
import { Capacitor } from '@capacitor/core';
import { trackEvent } from './events';
import { isHeic } from './pdfImport';
import { isPdfSource } from './backgroundBudget';

/** Our own DWG message: the file was read, but could not be converted. */
export const DWG_CONVERT_ERROR = 'DwgConvertError';

/** On the web a visit is this tab, also after a reload: the server takes 60 events a
 * day from one visitor, and steps sent again must not crowd out the others. */
const SENT_KEY = 'hd.importSteps.sent';
function sentBefore(detail: string): boolean {
  try {
    const sent = (sessionStorage.getItem(SENT_KEY) ?? '').split(',').filter(Boolean);
    if (sent.includes(detail)) return true;
    sessionStorage.setItem(SENT_KEY, [...sent, detail].join());
  } catch { /* storage blocked: once per page load, as in the app */ }
  return false;
}

/** Android and the website. The iPhone app does not send it. */
export function importStep(detail: string): void {
  const on = Capacitor.getPlatform();
  if (on === 'ios' || (on === 'web' && sentBefore(detail))) return;
  trackEvent('import_step', detail, { once: 'detail' });
}

type Named = { name: string; type: string };

/** What sort of file was chosen: one of six fixed words. */
export function importFileKind(file: Named): 'pdf' | 'heic' | 'dxf' | 'dwg' | 'image' | 'other' {
  if (/\.dxf$/i.test(file.name)) return 'dxf';
  if (/\.dwg$/i.test(file.name)) return 'dwg';
  if (isPdfSource(file)) return 'pdf';
  if (isHeic(file)) return 'heic';
  if (/^image\//i.test(file.type) || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(file.name)) return 'image';
  return 'other';
}

/** Why reading the file failed: one of the fixed `fail:` details in events.ts. */
export function importFailure(file: Named & { size?: number }, err: unknown): string {
  const name = (err as { name?: unknown } | null | undefined)?.name;
  if (name === 'PasswordException') return 'fail:password';
  // The phone would not hand the file over (moved, or a cloud copy it could not fetch).
  if (name === 'NotReadableError' || name === 'NotFoundError') return 'fail:no_access';
  if (file.size === 0) return 'fail:empty_file';
  if (name === DWG_CONVERT_ERROR) return 'fail:dwg_convert';
  return `fail:${importFileKind(file)}`;
}
