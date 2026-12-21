import { useRef } from 'react';
import { Crown, Info, X } from 'lucide-react';
import { useProStore } from '../store/proStore';
import { useI18n } from '../lib/i18n';
import { APP_NAME } from '../lib/appInfo';
import { buySecondOffer, dismissSecondOffer } from '../lib/secondOfferFlow';
import Modal from './Modal';

/**
 * The one-time second offer (web only), shown once after the Pro screen is
 * closed without buying. Logic: src/lib/secondOffer.ts, src/lib/secondOfferFlow.ts.
 * It wears the Pro screen's look (night-blue hero, gold Pro badge, brand
 * gradient button) in a smaller card that fits a 360x740 phone unscrolled.
 *
 * Keep, whatever the styling:
 *   - the only price on this screen is `price`, the offer's own RevenueCat
 *     price. No list price, no strike-through, no "save"/"best value" badge,
 *     no "discount"/"was" wording, no countdown (EU price rules; see
 *     shared/drafts/hd-second-offer-2026-12-20.md);
 *   - the six strings below, which every locale translates. English is the
 *     key, as everywhere in this app; {price} is filled with .replace().
 *       title      'Before you go'
 *       body       'Get HomeDesigner Pro Lifetime for {price}. ...'
 *       note       'This offer is shown only once.'
 *       buy        'Get Lifetime for {price}'
 *       decline    'No thanks'
 *       smallPrint 'One-time payment. No subscription.' (existing string)
 *   - every way out (X, "No thanks", backdrop, Escape) is dismissSecondOffer.
 */
export default function SecondOfferModal() {
  const offer = useProStore((s) => s.secondOffer);
  const isPro = useProStore((s) => s.isPro);
  const busy = useProStore((s) => s.busy || s.checkoutHandoff);
  const t = useI18n();
  // Keep the price through the closing animation, after the store cleared it.
  const lastPrice = useRef('');
  if (offer) lastPrice.current = offer.plan.priceLabel;
  const price = lastPrice.current;

  return (
    <Modal
      open={!!offer && !isPro}
      onClose={dismissSecondOffer}
      className="pro-upsell second-offer"
      labelledBy="second-offer-title"
    >
      <div className="pro-hero second-offer-hero">
        <button className="second-offer-x" onClick={dismissSecondOffer} aria-label={t('Close')}>
          <X className="icon" />
        </button>
        <span className="pro-badge" aria-hidden="true">
          <Crown className="icon" /> {APP_NAME} Pro
        </span>
        {/* Focus lands on the title, not on a button: Enter on open must not buy or dismiss. */}
        <h2 id="second-offer-title" tabIndex={-1} data-autofocus>{t('Before you go')}</h2>
        <p>{t('Get HomeDesigner Pro Lifetime for {price}. Keep as many projects as you like, add more floors and export to PDF. Pay once, keep it.').replace('{price}', price)}</p>
      </div>
      <div className="pro-actions second-offer-actions">
        <p className="second-offer-note">
          <Info className="icon" aria-hidden="true" />
          <span>{t('This offer is shown only once.')}</span>
        </p>
        <button
          className="btn primary pro-buy second-offer-buy"
          onClick={() => { void buySecondOffer(); }}
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? <span className="spin" /> : t('Get Lifetime for {price}').replace('{price}', price)}
        </button>
        <p className="pro-billing-terms second-offer-terms">{t('One-time payment. No subscription.')}</p>
        <button className="pro-later second-offer-decline" onClick={dismissSecondOffer}>
          {t('No thanks')}
        </button>
      </div>
    </Modal>
  );
}
