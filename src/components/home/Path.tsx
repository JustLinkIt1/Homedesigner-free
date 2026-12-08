import { Check, Crown, Plus } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { PATH_STEPS, nextStep } from '../../lib/path';

/** The five steps as one slim row of stones, ending in the gold "Further, with Pro" stone. */
export function PathLine({ done, label = false, crown = false }: { done: boolean[]; label?: boolean; crown?: boolean }) {
  const t = useI18n();
  const now = nextStep(done);
  const spoken = PATH_STEPS.map((s, i) => `${i + 1} ${t(s)}${done[i] ? ' ✓' : ''}`).join(', ');
  return (
    <ol className="hs-line5" aria-label={`${t('Five steps')}: ${spoken}, ${t('Further, with Pro')}`}>
      {PATH_STEPS.map((s, i) => (
        <li key={s} className="hs-line5-step">
          <span className={`hs-stone ${done[i] ? 'is-done' : i === now ? 'is-now' : ''}`} aria-current={i === now ? 'step' : undefined}>
            {done[i] ? <Check className="icon" /> : i + 1}
          </span>
          {label && i === now && <span className="hs-line5-lbl">{t(s)}</span>}
          <span className={`hs-seg ${i === 4 ? 'is-pro' : done[i] ? 'is-done' : ''}`} aria-hidden="true" />
        </li>
      ))}
      <li className="hs-line5-step hs-line5-end">
        <span className="hs-stone is-pro">{crown ? <Crown className="icon" /> : <Plus className="icon" />}</span>
      </li>
    </ol>
  );
}

/** The same path as a vertical list with one line of explanation per step. */
export function PathList({ done, subs, proSub }: { done: boolean[]; subs: string[]; proSub: string }) {
  const t = useI18n();
  const now = nextStep(done);
  return (
    <ol className="hs-vpath">
      {PATH_STEPS.map((s, i) => (
        <li key={s}>
          <div className="hs-rail">
            <span className={`hs-stone ${done[i] ? 'is-done' : i === now ? 'is-now' : ''}`}>
              {done[i] ? <Check className="icon" /> : i + 1}
            </span>
            <span className={`hs-seg ${i === 4 ? 'is-pro' : done[i] ? 'is-done' : ''}`} />
          </div>
          <div className="hs-vpath-body">
            <b>{t(s)}</b>
            <p>{subs[i]}</p>
          </div>
        </li>
      ))}
      <li className="is-pro">
        <div className="hs-rail">
          <span className="hs-stone is-pro"><Crown className="icon" /></span>
        </div>
        <div className="hs-vpath-body">
          <b>{t('Further, with Pro')}</b>
          <p>{proSub}</p>
        </div>
      </li>
    </ol>
  );
}
