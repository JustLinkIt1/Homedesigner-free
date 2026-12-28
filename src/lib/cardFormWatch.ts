// The web card form that never loads.
//
// RevenueCat opens the form and Stripe draws the card fields in it. When
// Stripe cannot be reached (an ad blocker, a company network) the form stayed
// white for good, with nothing to read or press, and our log could not tell it
// from a buyer who changed their mind (28 Dec 2026).
//
// This watches one open form. When the fields appear it logs `form_ready` and
// is done: it never speaks after that. When they have not appeared after 20
// seconds it logs `form_not_loaded` and shows a message with "Try again". The
// message goes away when the fields arrive after all. Nothing here closes or
// reloads anything unless the visitor presses "Try again". That loads the page
// again (checkoutNote.ts): Stripe remembers a failed start for as long as the
// page lives, so a second form in the same page stays white as well.
import { trackProCheckout } from './events';
import { t } from './i18n';

/** A slow connection (1.6 Mbit/s) needed 12 seconds. */
export const CARD_FORM_SLOW_MS = 20_000;
const LOOK_EVERY_MS = 250;
/** A look can come late (tab in the background, phone asleep). That time is not
 * waiting time: at most this much of it counts. */
const LONGEST_LOOK_MS = 1000;
/** Before Stripe has drawn anything its frames are 2 pixels high. */
const DRAWN_PX = 60;

const FORM = '.rcb-ui-container';

export type CardFormState = 'closed' | 'loading' | 'ready' | 'failed';

/** What the open form shows. Two signs of "ready", either is enough, so that a
 * change in one of them does not put our message over a form that works: the
 * card frame has its height, or the pay button is there and the loader is gone.
 * `failed` is RevenueCat's own error page, which has its own "Try again". */
export function cardFormState(doc: Document = document): CardFormState {
  const form = doc.querySelector(FORM);
  if (!form) return 'closed';
  const card = form.querySelector('#payment-element iframe');
  if (card && card.getBoundingClientRect().height >= DRAWN_PX) return 'ready';
  if (form.querySelector('[data-testid="PayButton"]') && !form.querySelector('.rcb-modal-loader')) return 'ready';
  if (form.querySelector('.rcb-modal-message')) return 'failed';
  return 'loading';
}

export interface CardFormWatch {
  /** The checkout has ended: no more looking, no message left behind. */
  stop(): void;
}

export function watchCardForm(onTryAgain: () => void): CardFormWatch {
  let waited = 0;
  let last = Date.now();
  let told = false;
  let message: HTMLElement | null = null;
  const hide = (): void => { message?.remove(); message = null; };
  const tell = (): void => {
    if (told) return;
    told = true;
    trackProCheckout('form_not_loaded');
  };
  const look = (): void => {
    const now = Date.now();
    const step = Math.min(Math.max(now - last, 0), LONGEST_LOOK_MS);
    last = now;
    const state = cardFormState();
    if (state === 'closed') { hide(); return; }
    if (state === 'ready') {
      clearInterval(timer);
      hide();
      trackProCheckout('form_ready');
      return;
    }
    // RevenueCat says so itself, with its own button. One message is enough.
    if (state === 'failed') { hide(); tell(); return; }
    waited += step;
    if (waited < CARD_FORM_SLOW_MS || message) return;
    tell();
    message = showMessage(onTryAgain);
  };
  const timer = setInterval(look, LOOK_EVERY_MS);
  return {
    stop() {
      clearInterval(timer);
      hide();
    },
  };
}

function showMessage(onAgain: () => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'card-form-slow';
  box.setAttribute('role', 'alert');
  const text = document.createElement('p');
  text.textContent = t('The payment form isn’t loading. Try again, or use another browser.');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = t('Try again');
  button.addEventListener('click', () => { button.disabled = true; onAgain(); });
  box.append(text, button);
  document.body.append(box);
  return box;
}
