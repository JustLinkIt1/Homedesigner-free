import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import Modal from './Modal';
import { useI18n } from '../lib/i18n';
import { trackEvent } from '../lib/events';
import {
  NO_ANSWERS, answerDetail, markOnboardingShown, nextOnboardingStep, runStarterWork, type OnboardingAnswers,
} from '../lib/onboarding';

type Step = 'q1' | 'q2' | 'q3' | 'building' | 'hidden';

/** Wait until the step on screen has been painted once (one frame), so the
 *  "Building your starter plan" step is seen before the sync work blocks. */
const nextPaint = () => new Promise<void>((resolve) => {
  if (typeof requestAnimationFrame !== 'function') { setTimeout(resolve, 0); return; }
  requestAnimationFrame(() => setTimeout(resolve, 0));
});

/**
 * First-open onboarding (src/lib/onboarding.ts). Plain on purpose: it reuses the
 * start chooser's sheet and cards; the look comes later.
 *
 * `onClose` (close, backdrop, Escape, Android back) leaves the questions for the
 * start chooser underneath. `onImport` is the chooser's own import path.
 * `onPlan` opens the starter sample through the Templates path and opens the
 * Pro screen after it (ProjectsScreen).
 */
export default function Onboarding({
  onClose,
  onImport,
  onPlan,
}: {
  onClose: () => void;
  onImport: () => void;
  onPlan: (sampleId: string) => void;
}) {
  const t = useI18n();
  const [step, setStep] = useState<Step>('q1');
  const [answers, setAnswers] = useState<OnboardingAnswers>(NO_ANSWERS);

  // Mounted only once the intro video is gone (ProjectsScreen), so this is the
  // moment the questions are visible: written down as shown, and reported.
  useEffect(() => {
    markOnboardingShown();
    trackEvent('onboarding_shown', undefined, { once: true });
  }, []);

  const answer = (q: 1 | 2 | 3, value: string | null) => {
    trackEvent('onboarding_answer', answerDetail(q, value), { once: 'detail' });
    const next = nextOnboardingStep(answers, q, value);
    if (next.kind === 'import') {
      // Straight to the import picker: no starter plan, no Pro screen.
      trackEvent('onboarding_import', undefined, { once: true });
      onImport();
      return;
    }
    setAnswers(next.answers);
    if (next.kind === 'ask') { setStep(next.step); return; }
    setStep('building');
    void (async () => {
      await nextPaint();
      // The step closes when the work does; the cap only hides it on a slow device.
      await runStarterWork(() => onPlan(next.sampleId), () => setStep('hidden'));
    })().catch(() => onClose()); // the plan could not be made: the start chooser, never stuck
  };

  const questions: Record<'q1' | 'q2' | 'q3', { q: 1 | 2 | 3; title: string; options: { value: string; label: string }[] }> = {
    q1: {
      q: 1,
      title: t('What are you designing?'),
      options: [
        { value: 'new_home', label: t('New home') },
        { value: 'renovation', label: t('Renovation') },
        { value: 'one_room', label: t('One room') },
        { value: 'import', label: t('I have a floor plan to import') },
      ],
    },
    q2: {
      q: 2,
      title: t('Which style do you like?'),
      options: [
        { value: 'modern', label: t('Modern') },
        { value: 'classic', label: t('Classic') },
        { value: 'cosy', label: t('Cosy') },
      ],
    },
    q3: {
      q: 3,
      title: t('How many rooms?'),
      options: [
        { value: 'small', label: t('Studio or 1 room') },
        { value: 'mid', label: t('2–3 rooms') },
        { value: 'large', label: t('4 or more rooms') },
      ],
    },
  };

  const building = step === 'building' || step === 'hidden';
  const current = building ? null : questions[step];

  return (
    <Modal
      open={step !== 'hidden'}
      onClose={() => { if (!building) onClose(); }}
      className="hs-newsheet onboarding"
      labelledBy="onboarding-title"
    >
      {current ? (
        <>
          <div className="modal-head" id="onboarding-title">{current.title}</div>
          <div className="modal-body hs-new-body" data-onboarding-step={step}>
            {current.options.map((o) => (
              <button
                key={o.value}
                className="tpl-card hs-way"
                data-answer={o.value}
                onClick={() => answer(current.q, o.value)}
              >
                <span className="hs-way-text"><b className="tpl-title">{o.label}</b></span>
                <ChevronRight className="icon hs-way-go" />
              </button>
            ))}
            <button className="hs-btn is-tonal" data-answer="skip" onClick={() => answer(current.q, null)}>{t('Skip')}</button>
            <button className="hs-btn is-quiet" onClick={onClose}>{t('Close')}</button>
          </div>
        </>
      ) : (
        <>
          <div className="modal-head" id="onboarding-title">{t('Building your starter plan')}</div>
          <div className="modal-body hs-new-body" data-onboarding-step="building">
            <span className="spin" aria-hidden="true" />
          </div>
        </>
      )}
    </Modal>
  );
}
