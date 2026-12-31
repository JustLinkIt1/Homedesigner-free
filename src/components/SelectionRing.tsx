import { useEffect, useRef, useState } from 'react';
import { Armchair, ChevronsDown, ChevronsUp, Copy, ListChecks, Replace, RotateCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { tapLight } from '../lib/haptics';

/**
 * Touch selection actions, fanned in an arc beside the selected object.
 *
 * Replaces auto-opening the full properties drawer on a phone. That drawer is
 * full height, so selecting something covered the very thing you had just
 * selected — you could not see the change you were making. These four cover
 * what people actually do straight after selecting; everything else is still a
 * tap away behind Edit.
 *
 * The arc flips to whichever side has room, so the cluster never lands
 * off-screen or under the bottom tab bar. A fixed circular wheel centred on the
 * object would clip on a 390px-wide screen as soon as the object sat near an
 * edge, which is most of the time on a phone.
 */
export interface SelectionAction {
  id: 'rotate' | 'duplicate' | 'more' | 'delete' | 'edit' | 'chairs' | 'swap' | 'motion';
  run: () => void;
  /** Only for 'motion', whose name says what it does next. */
  label?: string;
  moved?: boolean;
  /** Optional press-and-drag behaviour, in addition to tapping.
   *
   *  Rotate uses it: a tester asked to "rotate how i want", and free rotation
   *  already existed — on the small stalk handle beside the object, which on a
   *  phone is easy to miss next to this much louder ring. Putting it on the
   *  control people actually see is the fix. `deg` is the angle from the
   *  OBJECT's centre to the finger, already snapped. */
  drag?: (deg: number) => void;
}

/** Radius of the arc, and how far apart the buttons sit along it.
 *  These two are load-bearing together: adjacent buttons sit a chord of
 *  2*RADIUS*sin(step/2) apart, and that must exceed BUTTON or they overlap and
 *  the outer ones swallow taps meant for the inner ones. At 62/112 the chord
 *  was ~40px against 44px buttons, and Delete ate Rotate's taps. 72/180 gives
 *  ~55px with five. Changing either without checking the chord will reintroduce it —
 *  tests/smoke.mjs asserts the buttons do not overlap. */
const RADIUS = 72;
/** A dining table has a sixth button (Chairs): a wider arc keeps the same gap. */
const RADIUS_SIX = 88;
/** And with Swap there are seven. */
const RADIUS_SEVEN = 102;
const SPREAD = 180; // total degrees covered by the fan
const BUTTON = 44; // must match .sel-ring button in index.css
/** Keep the whole fan clear of the screen edges and the bottom tab bar. */
const EDGE = 10;
const BOTTOM_RESERVE = 96;

const Icon = { rotate: RotateCw, duplicate: Copy, more: ListChecks, delete: Trash2, edit: SlidersHorizontal, chairs: Armchair, swap: Replace, motion: ChevronsUp };
const glyph = (a: SelectionAction) => (a.id === 'motion' && a.moved ? ChevronsDown : Icon[a.id]);
const labels = (t: (text: string) => string): Record<SelectionAction['id'], string> => ({
  rotate: t('Rotate — drag to set any angle'),
  duplicate: t('Duplicate'),
  more: t('Select more'),
  delete: t('Delete'),
  edit: t('Edit'),
  chairs: t('Chairs'),
  swap: t('Swap'),
  motion: '',
});

/** The same actions for a mouse in the 2D plan, where the handles around the
 *  object leave no room for a fan: one row under it, the first with its name. */
export function SelectionRow({ x, y, actions }: { x: number; y: number; actions: SelectionAction[] }) {
  const t = useI18n();
  const label = labels(t);
  return (
    <div className="sel-row" style={{ left: x, top: y }} role="toolbar" aria-label={t('Selection actions')} onPointerDown={(e) => e.stopPropagation()}>
      {actions.map((action, i) => {
        const Glyph = glyph(action), name = action.label ?? label[action.id];
        return (
          <button key={action.id} className={action.id === 'delete' ? 'danger' : ''} aria-label={name} data-tip={i ? name : undefined} onClick={action.run}>
            <Glyph className="icon" />{i === 0 && <span>{name}</span>}
          </button>
        );
      })}
    </div>
  );
}

export default function SelectionRing({
  x,
  y,
  bounds,
  place = 'auto',
  actions,
  danger = 'delete',
}: {
  /** Anchor within `bounds` — the selected object's centre, in the same space
   *  the canvas overlay uses (not the viewport). */
  x: number;
  y: number;
  /** Size of the canvas overlay the ring is positioned inside. Omit when the
   *  wrapper is already anchored to the object (the 3D view puts the ring in a
   *  drei <Html>, which positions it), in which case there is nothing to clamp
   *  against and the fan direction must be given explicitly. */
  bounds?: { w: number; h: number };
  /** 'auto' picks a side from `y` within `bounds`; the 3D ring forces one. */
  place?: 'auto' | 'above' | 'below';
  actions: SelectionAction[];
  danger?: SelectionAction['id'];
}) {
  const t = useI18n();
  const dragRef = useRef<{ id: string; moved: boolean } | null>(null);
  const draggedRef = useRef(false);
  const host = useRef<HTMLDivElement>(null);
  /** In 3D nothing says how much room there is: look once it stands, and move it onto the screen. */
  const [nudge, setNudge] = useState(0);
  const kinds = actions.map((a) => a.id + (a.label ?? '')).join();
  useEffect(() => {
    if (bounds) return;
    const wait = window.setTimeout(() => {
      const parts = [...(host.current?.querySelectorAll('button, .ring-name') ?? [])].map((el) => el.getBoundingClientRect());
      if (!parts.length) return;
      const left = Math.min(...parts.map((r) => r.left)), right = Math.max(...parts.map((r) => r.right));
      const by = Math.max(0, EDGE - left) - Math.max(0, right - (window.innerWidth - EDGE));
      if (Math.abs(by) > 1) setNudge((n) => Math.max(-110, Math.min(110, n + by)));
    }, 120);
    return () => window.clearTimeout(wait);
  }, [bounds, kinds]);
  if (!actions.length) return null;

  const label = labels(t);
  const radius = actions.length > 6 ? RADIUS_SEVEN : actions.length > 5 ? RADIUS_SIX : RADIUS;

  // Fan upward by default; flip below when the object sits near the top. The
  // bottom reserve keeps it off the tab bar rather than merely on screen.
  const roomAbove = place === 'auto'
    ? !bounds || y - radius - BUTTON > EDGE
    : place === 'above';
  const centreDeg = roomAbove ? -90 : 90;
  const step = actions.length > 1 ? SPREAD / (actions.length - 1) : 0;
  const start = centreDeg - SPREAD / 2;

  // Lay the fan out first, then shift it ON to the screen AS A WHOLE. Clamping
  // each button independently used to collapse the spacing near an edge, which
  // put the buttons on top of each other — the same overlap the radius/spread
  // pairing above exists to avoid.
  const offsets = actions.map((_, i) => {
    const deg = ((start + step * i) * Math.PI) / 180;
    return { dx: Math.cos(deg) * radius, dy: Math.sin(deg) * radius };
  });
  const half = BUTTON / 2;
  // The words beside the Swap button and the moving parts' own must stay on the screen too.
  const names = actions.flatMap((a, i) => (a.id === 'swap' || a.id === 'motion' ? [offsets[i].dx - 12 - 8 * (a.label ?? label[a.id]).length - 14] : []));
  const minX = Math.min(...offsets.map((o) => o.dx), ...names);
  const maxX = Math.max(...offsets.map((o) => o.dx));
  const minY = Math.min(...offsets.map((o) => o.dy));
  const maxY = Math.max(...offsets.map((o) => o.dy));
  const shiftX = bounds
    ? Math.max(0, EDGE + half - (x + minX)) - Math.max(0, (x + maxX) + half - (bounds.w - EDGE))
    : nudge;
  const shiftY = bounds
    ? Math.max(0, EDGE + half - (y + minY))
      - Math.max(0, (y + maxY) + half - (bounds.h - BOTTOM_RESERVE))
    : 0;

  return (
    <div ref={host} className="sel-ring" style={{ left: x, top: y }} role="toolbar" aria-label={t('Selection actions')}>
      {actions.map((action, i) => {
        const dx = offsets[i].dx + shiftX;
        const dy = offsets[i].dy + shiftY;
        const Glyph = glyph(action), name = action.label ?? label[action.id];
        return (
          <button
            key={action.id}
            className={action.id === danger ? 'danger' : ''}
            style={{ transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px)` }}
            aria-label={name}
            data-tip={name}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!action.drag) return;
              // Capture so the gesture survives the finger leaving the 44px
              // button — which it does immediately, since rotating sweeps a
              // long way from where it started.
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { id: action.id, moved: false };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.id !== action.id || !action.drag) return;
              const host = e.currentTarget.parentElement?.getBoundingClientRect();
              if (!host) return;
              // Measure from the OBJECT's centre, not the button: the buttons
              // sit on an arc beside the object, so using the button as the
              // pivot would rotate about the wrong point entirely.
              const deg = (Math.atan2(e.clientY - host.top, e.clientX - host.left) * 180) / Math.PI + 90;
              if (!d.moved) {
                d.moved = true;
                tapLight();
              }
              action.drag(deg);
            }}
            onPointerUp={(e) => {
              const d = dragRef.current;
              dragRef.current = null;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              // A drag has already applied its angle continuously; the click
              // that follows must not ALSO fire the 90° step.
              draggedRef.current = !!d?.moved;
            }}
            onPointerCancel={() => {
              // Android takes touches away mid-gesture. Without this the object
              // keeps following a finger that is no longer there.
              dragRef.current = null;
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (draggedRef.current) {
                draggedRef.current = false;
                return;
              }
              tapLight();
              action.run();
            }}
          >
            <Glyph className="icon" />
            {(action.id === 'swap' || action.id === 'motion') && <span className="ring-name">{name}</span>}
          </button>
        );
      })}
    </div>
  );
}
