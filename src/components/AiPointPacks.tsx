import { useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import { isNative } from '../lib/native';
import { PlayBilling } from '../lib/playBilling';
import { requirePro, STORE_TIMEOUT_MS, withTimeout } from '../lib/pro';
import { useProStore } from '../store/proStore';
import {
  aiJson, buyPlayPoints, restorePlayPoints,
  type PointPack, type PointsState,
} from '../lib/aiRender';
import { useI18n } from '../lib/i18n';
import { withPointBalanceRefresh } from '../lib/pointPurchases';
import { packWork, packWorkLine } from '../lib/pointPackCounts';
import { trackAiPoints, type AiPointsSource } from '../lib/events';

/** What Pro brings for the AI, in work rather than points, and the way to it. */
export function AiProOffer({ points, title, onSeePro }: { points: PointsState | null; title?: string; onSeePro?: () => void }) {
  const t = useI18n();
  const bundle = points?.proBundle;
  const work = bundle && packWork(bundle, points.features);
  return <div className="ai-pro-offer">
    <strong><Crown className="icon" /> {title ?? t('Do more with Pro')}</strong>
    {work && <span>{t('Pro includes {n} AI changes, or {plans} whole AI plans.').replace('{n}', String(work.edits)).replace('{plans}', String(work.plans))}</span>}
    <span>{t('Plus every project, every floor and plan export.')}</span>
    <button className="btn primary" onClick={onSeePro ?? (() => requirePro('aiPlans'))}>{t('See Pro')}</button>
  </div>;
}

export default function AiPointPacks({
  points,
  busy,
  run,
  onRefresh,
  expanded = false,
  short = false,
  onSeePro,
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
  /** Opens the Pro sheet, where a dialog has more to do than that. */
  onSeePro?: () => void;
  /** Which dialog shows the packs: the `<src>` of the ai_points event. */
  source: AiPointsSource;
}) {
  const t = useI18n();
  const isPro = useProStore((s) => s.isPro);
  const native = isNative();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const packs = points?.packs;
  useEffect(() => {
    if (!native || !packs || !isPro) return;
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
  }, [native, packs, isPro]);

  // Rendered open (`expanded`, or the fixed `short` card): the pack list is
  // visible from the start.
  useEffect(() => {
    if (isPro && (expanded || short)) trackAiPoints('packs_open', source);
  }, [isPro, expanded, short, source]);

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

  const restore = native && <button className="btn" disabled={busy} onClick={() => run(async () => {
    await withPointBalanceRefresh(restorePlayPoints, onRefresh);
  })}>{t('Restore point purchases')}</button>;

  // Without Pro there is one way to more AI, and that is Pro (the Boss, 1 Jan
  // 2027). Point packs are the top-up for people who have it.
  if (!isPro) return <section className="ai-packs-short">
    {short && <h3>{t('Not enough AI points for this plan')}</h3>}
    <AiProOffer points={points} onSeePro={onSeePro} />
    {restore}
  </section>;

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
    {restore}
  </>;

  // Short of a plan: a fixed section, so the offer cannot be folded away.
  if (short) return <section className="ai-packs-short">
    <h3>{t('Not enough AI points for this plan')}</h3>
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
