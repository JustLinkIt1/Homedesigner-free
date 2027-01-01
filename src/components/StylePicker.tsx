import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { Check, Palette, Undo2, X } from 'lucide-react';
import { HOME_STYLES } from '../data/homeStyles';
import { trackDesignTool } from '../lib/events';
import { tapLight } from '../lib/haptics';
import { useI18n } from '../lib/i18n';
import { requirePro } from '../lib/pro';
import { canRestyle } from '../lib/restyle';
import { closeSwap } from '../lib/swapPick';
import { toast } from '../lib/ui';
import { AI_TRY, useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import ProTag from './ProTag';

const useStylePick = create<{ open: boolean }>(() => ({ open: false }));
const close = () => useStylePick.setState({ open: false });

/** Leaves Home style as its close button does: the home stands in its own style again.
 *  True when the row was open (the Android Back button asks). */
export function closeStylePicker(): boolean {
  if (!useStylePick.getState().open) return false;
  if (useDesign.getState().styleTry) useDesign.getState().endHomeStyle(false);
  close();
  return true;
}

/** The way in, beside Room planner. */
export function StyleLaunch() {
  const t = useI18n();
  const open = useStylePick((s) => s.open);
  const can = useDesign((s) => canRestyle(s.rooms, s.furniture));
  if (!can && !open) return null;
  return (
    <button className="room-launch style-launch" aria-pressed={open} onClick={() => {
      closeSwap();
      useDesign.getState().clearSelection();
      if (open) useDesign.getState().endHomeStyle(false);
      useStylePick.setState({ open: !open });
    }}><Palette size={17} />{t('Home style')}</button>
  );
}

/**
 * The whole home in another look with one tap, over the 2D plan and the 3D view
 * alike. Everyone can look at every style; the saved home only changes with
 * "Keep this style", and that is part of Pro.
 */
export default function StylePicker() {
  const t = useI18n();
  const open = useStylePick((s) => s.open);
  const tried = useDesign((s) => (s.styleTry && s.styleTry.id !== AI_TRY ? s.styleTry.id : null));
  const isPro = useProStore((s) => s.isPro);
  const strip = useRef<HTMLDivElement>(null);
  /** The buttons here end a try on purpose; anything else that ends it is told. */
  const mine = useRef(false);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current && !tried && !mine.current) {
      if (!isPro) toast.info(t('Your own style is back'));
      close();
    }
    last.current = tried;
    mine.current = false;
  }, [tried, isPro, t]);
  // Pro bought while a style is on: from now on other changes keep it.
  useEffect(() => {
    const now = useDesign.getState().styleTry;
    if (now && now.keeps !== isPro) useDesign.setState({ styleTry: { ...now, keeps: isPro } });
  }, [isPro]);
  if (!open) return null;

  const end = (keep: boolean) => { mine.current = true; useDesign.getState().endHomeStyle(keep); };
  return (
    <section className="swap-picker style-picker" aria-label={t('Home style')} onPointerDown={(e) => e.stopPropagation()}>
      <header>
        <strong>{t('Home style')}</strong>
        {tried && <button className="swap-back" aria-label={t('Original')} onClick={() => end(false)}><Undo2 className="icon" /> <span>{t('Original')}</span></button>}
        {tried && (
          <button className="swap-done" onClick={() => {
            if (!requirePro('catalog', 'catalog:style')) return;
            end(true);
            close();
          }}><Check className="icon" /> {t('Keep this style')}{!isPro && <ProTag />}</button>
        )}
        <button className="style-close" aria-label={t('Close')} onClick={() => { if (tried) end(false); close(); }}><X className="icon" /></button>
      </header>
      <div className="swap-strip" ref={strip}>
        {HOME_STYLES.map((s) => (
          <button key={s.id} className={`swap-tile style-tile ${tried === s.id ? 'on' : ''}`} data-style={s.id} aria-pressed={tried === s.id}
            onClick={() => { tapLight(); if (tried === s.id) { end(false); return; } useDesign.getState().tryHomeStyle(s.id, isPro); trackDesignTool('home_style'); }}>
            <img className="swap-visual" src={`${import.meta.env.BASE_URL}styles/${s.id}.webp`} alt="" loading="lazy" decoding="async" draggable={false} />
            <span>{t(s.name)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
