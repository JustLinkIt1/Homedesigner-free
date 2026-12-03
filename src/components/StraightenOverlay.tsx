// 'Straighten photo' overlay (1.22.61). A plan photographed at an angle is
// stretched differently along its two axes, so one scale can never fit it.
// Here the user drags four handles onto the corners of a rectangle whose real
// size they know (a room, the whole house) and types its width and length;
// the store warps the photo so that rectangle becomes a true rectangle.
//
// The fields and buttons sit ABOVE the picture on purpose: a phone's soft
// keyboard covers the bottom half of the screen, and the picture can spare it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDesign } from '../store/designStore';
import { useI18n } from '../lib/i18n';
import { toast, useStraightenUi } from '../lib/ui';
import { parseTypedLength } from '../lib/typedLength';
import type { Point } from '../types';

type Quad = [Point, Point, Point, Point];
interface Source { src: string; imgWidth: number; imgHeight: number; corners?: Quad }

/** Room kept free around the picture so a handle on its very corner is whole. */
const PAD = 24;

export default function StraightenOverlay() {
  const t = useI18n();
  const close = () => useStraightenUi.getState().setOpen(false);
  const units = useDesign((s) => s.units);
  const [source, setSource] = useState<Source | null>(null);
  const [corners, setCorners] = useState<Quad | null>(null);
  const [width, setWidth] = useState('');
  const [length, setLength] = useState('');
  const [busy, setBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drag = useRef<{ i: number; id: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const st = useDesign.getState();
    void st.straightenSource().then((src) => {
      if (!alive) return;
      if (!src) { close(); return; }
      setSource(src);
      const { imgWidth: w, imgHeight: h } = src;
      setCorners(src.corners ?? [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]);
      const prev = st.background?.straighten;
      if (prev && src.corners) {
        const show = (cm: number) => String(Number((st.units === 'imperial' ? cm / 30.48 : cm / 100).toFixed(2)));
        setWidth(show(prev.widthCm));
        setLength(show(prev.lengthCm));
      }
    });
    return () => { alive = false; };
  }, []);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);

  // Picture fitted into the stage (contain), in stage px.
  const fit = source && box.w > 2 * PAD && box.h > 2 * PAD
    ? Math.min((box.w - 2 * PAD) / source.imgWidth, (box.h - 2 * PAD) / source.imgHeight)
    : 0;
  const pw = source ? source.imgWidth * fit : 0;
  const ph = source ? source.imgHeight * fit : 0;
  const ox = (box.w - pw) / 2;
  // Top-aligned, not centred: on a phone the keyboard takes the bottom half.
  const oy = PAD;

  const moveTo = (i: number, clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el || !source || !(fit > 0)) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(source.imgWidth, (clientX - r.left - ox) / fit));
    const y = Math.max(0, Math.min(source.imgHeight, (clientY - r.top - oy) / fit));
    setCorners((c) => (c ? (c.map((p, k) => (k === i ? { x, y } : p)) as Quad) : c));
  };

  const widthCm = parseTypedLength(width, units);
  const lengthCm = parseTypedLength(length, units);
  const ready = !!corners && widthCm !== null && lengthCm !== null && !busy;

  const apply = async () => {
    if (!corners || widthCm === null || lengthCm === null || busy) return;
    setBusy(true);
    let ok: boolean;
    try {
      ok = await useDesign.getState().straightenBackground({ corners, widthCm, lengthCm });
    } catch (err) {
      console.error('straighten failed', err);
      ok = false;
    }
    setBusy(false);
    if (ok) close();
    else toast.error(t('Could not straighten the photo'));
  };

  const unit = units === 'imperial' ? 'ft' : 'm';
  const at = (p: Point) => ({ x: ox + p.x * fit, y: oy + p.y * fit });
  const pts = corners && fit > 0 ? corners.map(at) : null;
  // --st-x / --st-w let the CSS keep a long tag ('Comprimento') inside the stage.
  const mid = (a: Point, b: Point) => ({ left: (a.x + b.x) / 2, top: (a.y + b.y) / 2, '--st-x': `${(a.x + b.x) / 2}px`, '--st-w': `${box.w}px` }) as React.CSSProperties;

  return (
    <div className="straighten" role="dialog" aria-modal="true" aria-label={t('Straighten photo')}>
      <div className="st-top">
        <div className="st-title">{t('Straighten photo')}</div>
        <div className="st-hint">
          {t('Drag the corners onto a rectangle whose size you know, such as a room. Then enter its width and length.')}
        </div>
        <div className="st-fields">
          <label className="st-field">
            <span className="st-key st-key-w">{t('Width')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={width}
              onChange={(e) => setWidth(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void apply(); }}
            />
            <span className="st-unit">{unit}</span>
          </label>
          <label className="st-field">
            <span className="st-key st-key-l">{t('Length')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={length}
              onChange={(e) => setLength(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void apply(); }}
            />
            <span className="st-unit">{unit}</span>
          </label>
        </div>
        <div className="st-actions">
          <button className="st-cancel" onClick={close}>{t('Cancel')}</button>
          <button className="st-apply" disabled={!ready} onClick={() => void apply()}>
            {t('Straighten photo')}
          </button>
        </div>
      </div>
      <div className="st-stage" ref={stageRef}>
        {source && fit > 0 && (
          <img
            className="st-img"
            src={source.src}
            alt=""
            draggable={false}
            style={{ left: ox, top: oy, width: pw, height: ph }}
          />
        )}
        {pts && (
          <>
            <svg className="st-quad" width={box.w} height={box.h} aria-hidden="true">
              <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} />
              <line className="st-edge-w" x1={pts[0].x} y1={pts[0].y} x2={pts[1].x} y2={pts[1].y} />
              <line className="st-edge-l" x1={pts[0].x} y1={pts[0].y} x2={pts[3].x} y2={pts[3].y} />
            </svg>
            <span className="st-tag st-tag-w" style={mid(pts[0], pts[1])}>{t('Width')}</span>
            <span className="st-tag st-tag-l" style={mid(pts[0], pts[3])}>{t('Length')}</span>
            {pts.map((p, i) => (
              <div
                key={i}
                className="st-handle"
                style={{ left: p.x, top: p.y }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { i, id: e.pointerId };
                }}
                onPointerMove={(e) => {
                  if (drag.current?.id === e.pointerId) moveTo(drag.current.i, e.clientX, e.clientY);
                }}
                onPointerUp={(e) => { if (drag.current?.id === e.pointerId) drag.current = null; }}
                onPointerCancel={(e) => { if (drag.current?.id === e.pointerId) drag.current = null; }}
              >
                <i />
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
