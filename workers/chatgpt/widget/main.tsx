// The window inside the conversation. It works like the app: the plan in 2D and
// full 3D, walking inside, moving furniture and painting. Nothing leaves it,
// though (the Boss, 29 Dec 2026): no saving, no pictures, no files. To export,
// people go to the app with their design, where the app's own rules apply.
// OpenAI forbids selling in here, so the window never mentions Pro or a price.
import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './sandbox';
import '../../../src/index.css';
import './widget.css';
import { blueprintToSnapshot, type Blueprint } from '../../../src/lib/aiPlan';
import { planChanges, withPlanChanges } from '../../../src/lib/planChanges';
import { packPlan, unpackPlan } from '../../../src/lib/planLink';
import { parseSharedPlan } from '../../../src/lib/sharedPlan';
import { useDesign } from '../../../src/store/designStore';
import type { FloorGeom } from '../../../src/types';
import ErrorBoundary from './ErrorBoundary';
import { connect, display, hostState, openLink, reportHeight, subscribe } from './host';
import Plan2D from './Plan2D';

const Scene3D = lazy(() => import('../../../src/components/Viewer3D/Scene3D'));
const APP = 'https://homedesignerapp.com/app/?ref=chatgpt-plugin';

interface Opened { plan: Blueprint; imperial: boolean; floors: { id: string; name: string }[]; drawn: FloorGeom[] }

/** Puts a plan into the scene, with the beds, floors and colours chosen in the conversation. */
function show(plan: Blueprint, imperial: boolean, chosen: unknown): Opened {
  const snap = blueprintToSnapshot(plan, { allowPro: false });
  useDesign.getState().loadSnapshot(snap);
  // What the app rebuilds from the bare plan: the link carries everything that differs from it.
  const bare = useDesign.getState().floorGeom;
  useDesign.getState().loadSnapshot(withPlanChanges(snap, chosen));
  useDesign.setState({ units: imperial ? 'imperial' : 'metric', view: '3d', dollhouse: true, walkMode: false, exploded: false, sunTime: 15, tool: 'select' });
  const { floors } = useDesign.getState();
  return { plan, imperial, floors: floors.map(({ id, name }) => ({ id, name })), drawn: floors.map((f) => bare[f.id]) };
}

/** Opens the design, with everything changed here, in the app. */
async function goToApp({ plan, imperial, floors, drawn }: Opened, toExport: boolean): Promise<void> {
  const { floorGeom } = useDesign.getState();
  const changes = planChanges(drawn, floors.map((f) => floorGeom[f.id]));
  const packed = await packPlan({ blueprint: plan, units: imperial ? 'imperial' : 'metric', changes: changes ?? undefined });
  await openLink(`${APP}${toExport ? '&do=export' : ''}#plan=${packed}`);
}

function Button({ on, onClick, children, label }: { on?: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return <button type="button" className={`w-btn${on ? ' on' : ''}`} aria-pressed={on} aria-label={label} onClick={onClick}>{children}</button>;
}

function Window() {
  const host = useSyncExternalStore(subscribe, hostState);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [broken, setBroken] = useState(false);
  const [view, setView] = useState<'3d' | '2d'>('3d');
  const [touched, setTouched] = useState(false);
  const dollhouse = useDesign((s) => s.dollhouse);
  const walking = useDesign((s) => s.walkMode);
  const evening = useDesign((s) => s.sunTime) > 18;
  const canUndo = useDesign((s) => s.canUndo());
  const active = useDesign((s) => s.activeFloorId);
  const geom = useDesign((s) => s.floorGeom[s.activeFloorId]);
  const full = host.mode === 'fullscreen';
  const touch = useMemo(() => window.matchMedia('(pointer: coarse)').matches, []);

  useEffect(() => {
    if (!host.packed) return;
    let stale = false;
    void unpackPlan(host.packed).then((raw) => {
      if (stale) return;
      const shared = parseSharedPlan(raw);
      setBroken(!shared);
      if (shared) setOpened(show(shared.blueprint, shared.units === 'imperial', raw?.changes));
    });
    return () => { stale = true; };
  }, [host.packed]);

  useEffect(() => { document.documentElement.dataset.theme = host.theme; }, [host.theme]);
  const height = full ? null : Math.min(host.maxHeight ?? 520, window.innerWidth < 520 ? 440 : 520);
  useEffect(() => { if (height) reportHeight(height); }, [height]);

  if (!opened) {
    return (
      <div className="w-frame w-wait" style={{ height: height ?? '100vh' }}>
        {broken || host.failed ? <p>There is no plan to show here yet.</p> : <p><span className="spin" /> Drawing the plan…</p>}
      </div>
    );
  }
  const { plan, imperial, floors } = opened;
  const level = Math.max(0, floors.findIndex((f) => f.id === active));
  const total = plan.floors.reduce((sum, f) => sum + f.rooms.reduce((s, r) => s + r.w * r.h, 0), 0);
  const drawing = <Plan2D plan={plan} floor={plan.floors[level]} furniture={geom?.furniture ?? []} imperial={imperial} />;
  // On a phone a finger on the picture must still scroll the conversation, so
  // the 3D view takes touches only once someone has asked for it.
  const covered = view === '3d' && touch && !full && !touched;
  return (
    <div className={`w-frame${full ? ' full' : ''}`} style={{ height: height ?? '100vh' }}>
      <header className="w-head" hidden={walking}>
        <strong>{plan.title}</strong>
        <span>{imperial ? `${Math.round(total / 929.0304)} ft²` : `${Math.round(total / 10_000)} m²`}</span>
        {canUndo && <button type="button" className="w-undo" onClick={() => useDesign.getState().undo()}>Undo</button>}
      </header>
      <div className="w-stage">
        {view === '2d' ? drawing : (
          <ErrorBoundary fallback={drawing}>
            <Suspense fallback={drawing}><Scene3D embedded /></Suspense>
          </ErrorBoundary>
        )}
        {covered && (
          <button type="button" className="w-cover" onClick={() => { setTouched(true); void display('fullscreen'); }}>
            <span>Tap to look around</span>
          </button>
        )}
      </div>
      <footer className="w-bar" hidden={walking}>
        <div className="w-group" role="group" aria-label="View">
          <Button on={view === '3d'} onClick={() => setView('3d')}>3D</Button>
          <Button on={view === '2d'} onClick={() => setView('2d')}>2D</Button>
        </div>
        {floors.length > 1 && (
          <div className="w-group" role="group" aria-label="Floor">
            {floors.map((f, i) => <Button key={f.id} on={i === level} label={f.name} onClick={() => useDesign.getState().setActiveFloor(f.id)}>{i === 0 ? 'Ground' : i + 1}</Button>)}
          </div>
        )}
        {view === '3d' && (
          <>
            <Button onClick={() => { setTouched(true); if (!full) void display('fullscreen'); useDesign.getState().setWalkMode(true); }}>Walk inside</Button>
            <Button on={!dollhouse} onClick={() => useDesign.setState({ dollhouse: !dollhouse })}>Roof</Button>
            <Button on={evening} onClick={() => useDesign.setState({ sunTime: evening ? 15 : 20.5 })}>Evening</Button>
          </>
        )}
        {!full && (!host.modes || host.modes.includes('fullscreen')) && <Button onClick={() => { setTouched(true); void display('fullscreen'); }}>Full screen</Button>}
        <span className="w-go">
          <Button onClick={() => void goToApp(opened, false)}>Open in HomeDesigner</Button>
          <button type="button" className="w-btn w-main" onClick={() => void goToApp(opened, true)}>Export</button>
        </span>
      </footer>
    </div>
  );
}

connect();
createRoot(document.getElementById('root')!).render(<Window />);
