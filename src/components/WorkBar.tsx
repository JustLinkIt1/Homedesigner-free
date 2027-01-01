import { Check, Hammer } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { tapLight } from '../lib/haptics';
import { anyWork, WORK_LABEL, WORK_VIEWS, type WallWork } from '../lib/wallWork';
import { useDesign } from '../store/designStore';
import type { Wall } from '../types';

const CHOICES: (WallWork | 'keep')[] = ['remove', 'new', 'keep'];

function Choices({ value, onPick }: { value: WallWork | 'keep'; onPick: (k: WallWork | 'keep') => void }) {
  const t = useI18n();
  return (
    <div className="work-choices" role="group" aria-label={t('Mark walls')}>
      {CHOICES.map((k) => (
        <button key={k} type="button" className={value === k ? 'active' : ''} aria-pressed={value === k} onClick={() => { tapLight(); onPick(k); }}>
          <i className={`work-swatch ${k}`} aria-hidden="true" />{t(WORK_LABEL[k])}
        </button>
      ))}
    </div>
  );
}

/** Does this wall stay, come out, or is it new: beside its other settings. */
export function WorkChoice({ wall }: { wall: Wall }) {
  const markWall = useDesign((s) => s.markWall);
  return <Choices value={wall.work ?? 'keep'} onPick={(k) => markWall(wall.id, k)} />;
}

/**
 * Renovation: with "Mark walls" in hand, what the next tap on a wall makes of it.
 * Once a wall is marked, the home before and after, in 2D and in 3D.
 */
export default function WorkBar({ view }: { view: '2d' | '3d' }) {
  const t = useI18n();
  const tool = useDesign((s) => s.tool);
  const brush = useDesign((s) => s.workBrush);
  const shown = useDesign((s) => s.workView);
  const marks = useDesign((s) => anyWork(s.floorGeom));
  const marking = tool === 'mark' && view === '2d';
  if (!marking && !marks) return null;
  const { setWorkBrush, setWorkView, setTool } = useDesign.getState();
  return (
    <div className={`work-bar${marking ? ' marking' : ''}`} role="toolbar" aria-label={t('Mark walls')}>
      {marking ? (
        <>
          <p>{t('Tap a wall to mark it')}</p>
          <Choices value={brush} onPick={setWorkBrush} />
          <button type="button" className="work-done" onClick={() => { tapLight(); setTool('select'); }}><Check className="icon" /> {t('Done')}</button>
        </>
      ) : (
        <>
          <div className="seg">
            {WORK_VIEWS.map((v) => (
              <button key={v.id} type="button" className={shown === v.id ? 'active' : ''} aria-pressed={shown === v.id} onClick={() => { tapLight(); setWorkView(v.id); }}>{t(v.label)}</button>
            ))}
          </div>
          {view === '2d' && (
            <button type="button" className="work-tool" onClick={() => { tapLight(); setTool('mark'); }} aria-label={t('Mark walls')} data-tip={t('Mark walls')}><Hammer className="icon" /></button>
          )}
        </>
      )}
    </div>
  );
}
