import { useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import { isNative } from '../lib/native';
import { PlayBilling } from '../lib/playBilling';
import { STORE_TIMEOUT_MS, withTimeout } from '../lib/pro';
import {
  aiJson, buyPlayPoints, restorePlayPoints,
  type PointPack, type PointsState,
} from '../lib/aiRender';
import { useI18n } from '../lib/i18n';
import { withPointBalanceRefresh } from '../lib/pointPurchases';
import { packWork, packWorkLine } from '../lib/pointPackCounts';
import { trackAiPoints, type AiPointsSource } from '../lib/events';

export default function AiPointPacks({
  points,
  busy,
  run,
  onRefresh,
  expanded = false,
  short = false,
  proOffer = null,
  source,
}: {
  points: PointsState | null;
  busy: boolean;
  run: (action: () => Promise<void>) => void;
  onRefresh: () => Promise<void>;
  expanded?: boolean;
  /** AI plan dialog, balance below one plan: a fixed card (no fold) that says
   *  so, with each pack leading on what it buys. */
  short?: boolean;
  /** Short card only, for an account without Pro when the server says what
   *  Pro's bundle holds: Pro leads the card and the packs follow as the
   *  top-up (1.22.86). `onOpen` opens the Pro sheet. */
  proOffer?: { plans: number; onOpen: () => void } | null;
  /** Which dialog shows the packs: the `<src>` of the ai_points event. */
  source: AiPointsSource;
}) {
  const t = useI18n();
  const native = isNative();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const packs = points?.packs;
  useEffect(() => {
    if (!native || !packs) return;
    let cancelled = false;
    void Promise.all(packs.map(async pack => {
      try {
        const { product } = await withTimeout(
          PlayBilling.getProduct({ productId: pack.playProductId }),
          STORE_TIMEOUT_MS,
          'Store unavailable',
        );
        return [pack.playProductId, product?.priceString ?? ''] as const;
      } catch {
        return [pack.playProductId, ''] as const;
      }
    })).then(entries => { if (!cancelled) setPrices(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [native, packs]);

  // Rendered open (`expanded`, or the fixed `short` card): the pack list is
  // visible from the start.
  useEffect(() => {
    if (expanded || short) trackAiPoints('packs_open', source);
  }, [expanded, short, source]);

  const buy = async (pack: PointPack) => {
    if (native) {
      // The tap reached the Play sheet: sent alike for a purchase, a cancel, a
      // pending payment or an error on the sheet; never the pack or the result.
      await withPointBalanceRefresh(() => buyPlayPoints(pack, () => trackAiPoints('pack_sheet', source)), onRefresh);
      return;
    }
    const checkout = await aiJson<{ url: string }>('/v1/points/checkout', { packId: pack.id });
    const url = new URL(checkout.url);
    if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') {
      throw new Error('Unexpected checkout address.');
    }
    window.location.assign(url.href);
  };

  const packList = <>
    <div className="ai-point-packs">{points?.packs.map(pack => {
      const work = packWork(pack, points.features);
      const price = <>{pack.points.toLocaleString()} {t('points')} · {native
        ? prices[pack.playProductId] || t('Unavailable')
        : points.cardCheckout ? `$${(pack.priceCents / 100).toFixed(2)} USD` : t('Unavailable')}</>;
      const workLine = work && packWorkLine(t('Up to {plans} AI plans or {edits} AI edits'), work);
      // Two lines: .btn is a fixed-height row, so the stacked layout is
      // .ai-pack in index.css. The short card leads with what the pack buys
      // and puts points and price underneath; without counts from the worker
      // the button stays the single points-and-price line.
      return <button
        className={work ? 'btn ai-pack' : 'btn'}
        key={pack.id}
        disabled={busy || (native ? !prices[pack.playProductId] : !points.cardCheckout)}
        onClick={() => {
          // Before the purchase flow, and never the pack, its price or the result.
          trackAiPoints('pack_tap', source);
          run(() => buy(pack));
        }}
      >{short && work
          ? <><span className="ai-pack-lead">{workLine}</span><span className="ai-pack-price">{price}</span></>
          : <><span>{price}</span>{work && <span className="ai-pack-work">{workLine}</span>}</>}
      </button>;
    })}</div>
    {native && <button className="btn" disabled={busy} onClick={() => run(async () => {
      await withPointBalanceRefresh(restorePlayPoints, onRefresh);
    })}>{t('Restore point purchases')}</button>}
  </>;

  // Short of a plan: a fixed section, so the offer cannot be folded away.
  if (short) return <section className="ai-packs-short">
    <h3>{t('Not enough AI points for this plan')}</h3>
    {proOffer && <div className="ai-pro-offer">
      <strong><Crown className="icon" /> {t('Pro includes {plans} AI plans').replace('{plans}', String(proOffer.plans))}</strong>
      <span>{t('Plus every project, every floor and plan export.')}</span>
      <button className="btn primary" disabled={busy} onClick={proOffer.onOpen}>{t('See Pro')}</button>
    </div>}
    {proOffer && <h4>{t('Or buy AI points')}</h4>}
    <p>{t('One-time purchase — no subscription')}</p>
    {packList}
  </section>;

  return <details open={expanded || undefined} onToggle={(event) => {
    if (event.currentTarget.open) trackAiPoints('packs_open', source);
  }}>
    <summary>{t('Get AI points')}</summary>
    <p>{t('Point packs are separate from Pro. Prices below include your account discount when available.')}</p>
    {packList}
  </details>;
}
