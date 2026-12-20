import { useRef } from 'react';
import { useProStore } from '../store/proStore';
import { useI18n } from '../lib/i18n';
import { buySecondOffer, dismissSecondOffer } from '../lib/secondOfferFlow';
import Modal from './Modal';

/**
 * PLACEHOLDER markup for the one-time second offer (web only). The logic is
 * done (src/lib/secondOffer.ts, src/lib/secondOfferFlow.ts); the design
 * manager restyles this. Keep, whatever the styling:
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
    <Modal open={!!offer && !isPro} onClose={dismissSecondOffer} className="pro-upsell second-offer" labelledBy="second-offer-title">
      <div className="pro-hero">
        <h2 id="second-offer-title">{t('Before you go')}</h2>
        <p>{t('Get HomeDesigner Pro Lifetime for {price}. Keep as many projects as you like, add more floors and export to PDF. Pay once, keep it.').replace('{price}', price)}</p>
      </div>
      <p className="second-offer-note">{t('This offer is shown only once.')}</p>
      <div className="pro-actions">
        <button className="btn primary pro-buy second-offer-buy" onClick={() => { void buySecondOffer(); }} disabled={busy}>
          {busy ? <span className="spin" /> : t('Get Lifetime for {price}').replace('{price}', price)}
        </button>
        <p className="pro-billing-terms">{t('One-time payment. No subscription.')}</p>
        <button className="pro-later second-offer-decline" onClick={dismissSecondOffer}>
          {t('No thanks')}
        </button>
      </div>
    </Modal>
  );
}
