import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Box } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { isWebBillingConfigured } from '../lib/pro';
import { COUNTDOWN_MS, clockText, free3DLeft, limits3D, spendFree3D } from '../lib/free3d';
import { useProStore } from '../store/proStore';

/** Is 3D limited for people without Pro in this build (web only)? */
export const free3DLimited = (): boolean => limits3D({
  native: Capacitor.isNativePlatform(),
  canBuy: isWebBillingConfigured(),
  webdriver: typeof navigator !== 'undefined' && !!navigator.webdriver,
});

/** Would opening 3D right now go straight to the Pro wall? */
export const free3DUsedUp = (): boolean =>
  free3DLimited() && !useProStore.getState().isPro && free3DLeft() <= 0;

/** Time's up (or was already): the Pro wall, over the 2D plan. */
export function open3DWall(): void {
  if (document.pointerLockElement) document.exitPointerLock();
  useProStore.getState().openUpsell(null, '3d_exit');
}

/**
 * Counts free 3D time while `active` (a 3D view is showing) and calls `onSpent`
 * when there is none left, before anything of the 3D view is painted if it was
 * used up earlier. Stands still while the tab is hidden, the scene is loading
 * or a dialog covers it. Shows itself only for the last half minute.
 */
export default function Free3DClock({ active, onSpent }: { active: boolean; onSpent: () => void }) {
  const t = useI18n();
  const isPro = useProStore((s) => s.isPro);
  const [left, setLeft] = useState(free3DLeft);
  const spent = useRef(onSpent);
  useEffect(() => { spent.current = onSpent; });
  const running = active && !isPro && free3DLimited();

  useLayoutEffect(() => {
    if (!running) return;
    if (free3DLeft() <= 0) {
      spent.current();
      return;
    }
    setLeft(free3DLeft());
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const passed = Math.min(now - last, 1000);
      last = now;
      if (document.hidden || !document.querySelector('canvas') || document.querySelector('[aria-modal="true"]')) return;
      const rest = spendFree3D(passed);
      setLeft(rest);
      if (rest <= 0) spent.current();
    }, 500);
    return () => window.clearInterval(id);
  }, [running]);

  if (!running || left > COUNTDOWN_MS || left <= 0) return null;
  return (
    <div className="free3d-clock" role="timer">
      <Box className="icon" />
      {t('Free 3D: {time} left').replace('{time}', clockText(left))}
    </div>
  );
}
