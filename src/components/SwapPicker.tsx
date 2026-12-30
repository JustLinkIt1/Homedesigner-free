import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Undo2 } from 'lucide-react';
import { tapLight } from '../lib/haptics';
import { useI18n } from '../lib/i18n';
import { requirePro } from '../lib/pro';
import { useRemoteCatalog } from '../lib/remoteCatalog';
import { isDiningTable, seatsAt } from '../lib/seating';
import { swapChoices } from '../lib/swap';
import { allChairs, closeSwap, useSwapPick } from '../lib/swapPick';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { FURNITURE_THUMBS, thumbUrl } from '../data/furnitureThumbs';
import { CatalogVisual } from './CatalogSidebar';
import ProTag from './ProTag';

/**
 * "If I click a chair I can swap it for another" (the Boss, 30 Dec 2026): one
 * row with pictures of the same kind of piece, over the 2D plan and the 3D
 * view alike. A tap puts that model in the place of the selected one and the
 * row stays open, so several can be tried; all of it is one step to undo.
 */
export default function SwapPicker() {
  const open = useSwapPick((s) => s.open);
  const item = useDesign((s) => (s.selection.kind === 'furniture' && s.selectedIds.length === 1 && !s.multiPick
    ? s.furniture.find((f) => f.id === s.selection.id) : undefined));
  if (!open) return null;
  return item ? <Row key={item.id} id={item.id} type={item.type} /> : <Close />;
}
/** The selection went away: so does the row. */
function Close() {
  useEffect(closeSwap, []);
  return null;
}

function Row({ id, type }: { id: string; type: string }) {
  const t = useI18n();
  const { entries } = useRemoteCatalog();
  const isPro = useProStore((s) => s.isPro);
  // The row keeps the order it opened with, whatever is tried.
  const [first] = useState(type);
  const choices = useMemo(() => swapChoices(first, entries, isPro), [first, entries, isPro]);
  /** The chairs of the same model at the same table. */
  const [mates] = useState(() => {
    const { furniture } = useDesign.getState();
    const chair = furniture.find((f) => f.id === id);
    const table = chair && furniture.find((f) => isDiningTable(f) && seatsAt(furniture, f).includes(chair));
    return table ? seatsAt(furniture, table).filter((f) => f.type === type).map((f) => f.id) : [id];
  });
  const [all, setAll] = useState(false);
  /** The furniture as this row last left it: if it still stands so, the next pick replaces the last one. */
  const mine = useRef<unknown>(null);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => { if (choices.length < 2) closeSwap(); }, [choices.length]);
  // A mouse wheel runs along the row.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const roll = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('wheel', roll, { passive: false });
    return () => el.removeEventListener('wheel', roll);
  }, []);

  const put = (next: string, both: boolean) => {
    const st = useDesign.getState();
    st.swapFurniture(both ? mates : [id], next, mine.current === st.furniture);
    const after = useDesign.getState();
    mine.current = next === first ? null : after.furniture;
  };
  const pick = (next: string, locked: boolean) => {
    if (locked && !requirePro('catalog', 'catalog:item')) return;
    tapLight();
    put(next, all);
  };

  return (
    <section className="swap-picker" aria-label={t('Swap')} onPointerDown={(e) => e.stopPropagation()}>
      <header>
        <strong>{t('Swap for')}</strong>
        {mates.length > 1 && (
          <button className={`swap-all ${all ? 'on' : ''}`} aria-pressed={all} onClick={() => { setAll(!all); if (type !== first) put(type, !all); }}>
            {all && <Check className="icon" />}{allChairs(mates.length)}
          </button>
        )}
        {type !== first && (
          <button className="swap-back" aria-label={t('Original')} onClick={() => put(first, all)}><Undo2 className="icon" /> <span>{t('Original')}</span></button>
        )}
        <button className="swap-done" onClick={closeSwap}><Check className="icon" /> {t('Done')}</button>
      </header>
      <div className="swap-strip" ref={strip}>
        {choices.map((e) => {
          const locked = !!e.pro && !isPro;
          return (
            <button key={e.type} className={`swap-tile ${e.type === type ? 'on' : ''}`} data-type={e.type} aria-pressed={e.type === type}
              onClick={() => pick(e.type, locked && e.type !== first)}>
              {!e.model?.thumbnailUrl && FURNITURE_THUMBS.has(e.type)
                ? <img className="swap-visual" src={thumbUrl(e.type)} alt="" loading="lazy" decoding="async" draggable={false} />
                : <CatalogVisual entry={e} className="swap-visual" />}
              <span>{t(e.name)}</span>
              {locked && <ProTag />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
