import { useEffect } from 'react';
import { Wand2, X } from 'lucide-react';
import { useDesign } from '../store/designStore';
import { useI18n } from '../lib/i18n';
import { importStep } from '../lib/importSteps';
import { getActiveId } from '../lib/projects';
import { toast } from '../lib/ui';
import { forgetTraceLater, traceLaterState, traceNow, useTraceLater } from '../lib/traceLater';

/** "Trace {n} walls" over a plan picture without walls, for who chose to draw them (lib/traceLater.ts). */
export default function TraceLater() {
  const t = useI18n();
  const waiting = useTraceLater((s) => s.waiting);
  const state = useDesign((s) => (waiting ? traceLaterState(waiting, s, getActiveId()) : 'over'));
  useEffect(() => {
    if (!waiting) return;
    if (state === 'over') forgetTraceLater();
    else if (state === 'shown') importStep('later:shown');
  }, [waiting, state]);
  if (!waiting || state !== 'shown') return null;
  return (
    <div className="trace-later">
      <button
        className="btn primary"
        onClick={() => { if (!traceNow()) toast.error(t('Could not read that file.')); }}
      >
        <Wand2 className="icon" /> {t('Trace {n} walls').replace('{n}', String(waiting.count))}
      </button>
      <button className="trace-later-close" aria-label={t('Close')} onClick={() => { importStep('later:close'); forgetTraceLater(); }}>
        <X className="icon" />
      </button>
    </div>
  );
}
