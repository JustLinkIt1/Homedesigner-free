// The purchase a browser made on the website before anyone signed in
// ("pay first, sign in after").
//
// The browser makes ONE random customer id, `web:<32 hex>`, before the card
// form opens, and keeps it here. The payment service (RevenueCat) records the
// purchase under that id, and Pro is on in this browser for as long as
// RevenueCat says the id owns Pro. This note never decides Pro by itself: it
// holds the id, RevenueCat holds the purchase.
//
// Until the buyer signs in, the id is their only proof of the purchase, so our
// own code never puts it into an event, a log or an error text. It goes to two
// places only: RevenueCat (pro.ts asks it about the id, and the purchase SDK
// sends it with its own calls and checkout analytics once a card form opens),
// and, when the buyer signs in, our server, once, in a request body, which
// remembers the account it belongs to (see linkWebPurchase in cloudSync.ts).
import { Capacitor } from '@capacitor/core';
import { randomUuid } from './randomUuid';

export const WEB_PURCHASE_KEY = 'homedesigner.web-purchase.v1';
const WEB_PURCHASE_ID = /^web:[0-9a-f]{32}$/;

export interface WebPurchaseNote {
  id: string;
  /** When the id was made (ms). */
  at: number;
  /** When a card form was last opened for this id (ms). */
  openedAt?: number;
  /** When this browser first knew the payment had gone through (ms). */
  paidAt?: number;
  /** Our server has tied the purchase to a Google account. */
  linked?: boolean;
  /** The purchase belongs to another account: said once, not on every start. */
  otherTold?: boolean;
  /** "This account already had Pro" was shown. */
  twiceTold?: boolean;
  /** The last "sign in to keep Pro" reminder (ms). */
  remindedAt?: number;
}

export function isWebPurchaseId(value: unknown): value is string {
  return typeof value === 'string' && WEB_PURCHASE_ID.test(value);
}

function storage(): Storage | null {
  if (Capacitor.isNativePlatform()) return null;
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export function readWebPurchase(): WebPurchaseNote | null {
  try {
    const raw = storage()?.getItem(WEB_PURCHASE_KEY);
    if (!raw) return null;
    const note = JSON.parse(raw) as Partial<WebPurchaseNote> | null;
    if (!note || !isWebPurchaseId(note.id)) return null;
    const time = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
    return {
      id: note.id,
      at: time(note.at) ?? 0,
      openedAt: time(note.openedAt),
      paidAt: time(note.paidAt),
      linked: note.linked === true ? true : undefined,
      otherTold: note.otherTold === true ? true : undefined,
      twiceTold: note.twiceTold === true ? true : undefined,
      remindedAt: time(note.remindedAt),
    };
  } catch {
    return null;
  }
}

/** This browser's purchase id, if it ever started a checkout signed out. */
export function webPurchaseId(): string | null {
  return readWebPurchase()?.id ?? null;
}

/** Whether this browser can keep a purchase id at all. Without storage a
 * buyer would lose Pro with the tab, so the wall then asks for sign-in first. */
export function canKeepWebPurchase(): boolean {
  const store = storage();
  if (!store) return false;
  if (readWebPurchase()) return true;
  const probe = `${WEB_PURCHASE_KEY}.probe`;
  try {
    store.setItem(probe, '1');
    const kept = store.getItem(probe) === '1';
    store.removeItem(probe);
    return kept;
  } catch {
    return false;
  }
}

/** The id to buy with: the one already kept, or a new one that is saved and
 * read back BEFORE it is returned. Null when it could not be saved. */
export function ensureWebPurchaseId(): string | null {
  const existing = webPurchaseId();
  if (existing) return existing;
  const store = storage();
  if (!store) return null;
  try {
    const id = `web:${randomUuid().replace(/-/g, '').toLowerCase()}`;
    if (!isWebPurchaseId(id)) return null;
    const note: WebPurchaseNote = { id, at: Date.now() };
    store.setItem(WEB_PURCHASE_KEY, JSON.stringify(note));
    return webPurchaseId() === id ? id : null;
  } catch {
    return null;
  }
}

/** Add facts to the note. The id itself is never changed or removed here. */
export function noteWebPurchase(patch: Partial<Omit<WebPurchaseNote, 'id' | 'at'>>): void {
  const note = readWebPurchase();
  if (!note) return;
  try { storage()?.setItem(WEB_PURCHASE_KEY, JSON.stringify({ ...note, ...patch })); } catch { /* storage full or blocked: the id is still there */ }
}
