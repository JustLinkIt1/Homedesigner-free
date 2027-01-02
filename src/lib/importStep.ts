// Sends one step of the import (importSteps.ts says what they are). On its own, because the
// plan's Trace button needs it at start-up and importSteps.ts brings the PDF reader along.
import { Capacitor } from '@capacitor/core';
import { trackEvent } from './events';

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
