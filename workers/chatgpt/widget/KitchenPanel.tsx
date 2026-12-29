// The kitchen designer beside the picture: shape, middle, colours, worktop,
// handles, wall units and appliances of the whole kitchen, and the single unit
// that is selected in the picture. Every change is one step of Undo.
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Blueprint } from '../../../src/lib/aiPlan';
import { MATERIAL_BY_ID, materialUrl, WALL_PAINTS } from '../../../src/data/materials';
import { KITCHEN_WORKTOPS, KitchenProblem, kitchenUnitsIn, readKitchen, replaceKitchen, type KitchenSpec } from '../../../src/lib/kitchenFit';
import { hasFronts, hasWorktop, isKitchenUnit, KITCHEN_UNIT_BY_TYPE, swapTargets } from '../../../src/lib/kitchenUnits';
import { useDesign } from '../../../src/store/designStore';
import { paintRoomFace } from '../../../src/lib/roomPlanner';
import type { FurnitureItem } from '../../../src/types';
import { tellAssistant } from './host';

interface Place { level: number; at: number }
/** Where a plan has its kitchen: a kitchen, or else the open living space. */
export function kitchenPlace(plan: Blueprint): Place | null {
  for (const type of ['kitchen', 'open_living']) for (const [level, floor] of plan.floors.entries()) {
    const at = floor.rooms.findIndex((r) => r.type === type);
    if (at >= 0) return { level, at };
  }
  return null;
}

const FRONTS: [string, string][] = [
  ['#f4f3ef', 'White'], ['#e9e6df', 'Cream'], ['#cfd2d6', 'Light grey'], ['#8a8f94', 'Grey'], ['#3d4246', 'Charcoal'], ['#22252a', 'Black'],
  ['#8fa58e', 'Sage'], ['#526e66', 'Green'], ['#2f4a5f', 'Navy'], ['#8fb0c2', 'Light blue'], ['#c9a27a', 'Oak'], ['#7a5236', 'Walnut'],
];

function Choice<T extends string>({ title, value, options, pick }: { title: string; value: T; options: [T, string][]; pick: (value: T) => void }) {
  return (
    <fieldset className="k-part"><legend>{title}</legend>
      <div className="k-chips">{options.map(([id, name]) => <button type="button" key={id} className={`k-chip${id === value ? ' on' : ''}`} aria-pressed={id === value} onClick={() => pick(id)}>{name}</button>)}</div>
    </fieldset>
  );
}
function Swatches({ title, value, options, pick, children }: { title: string; value: string; options: { id: string; name: string; style: CSSProperties }[]; pick: (id: string) => void; children?: ReactNode }) {
  const name = options.find((o) => o.id === value)?.name;
  return (
    <fieldset className="k-part"><legend>{title}{name ? <small>{name}</small> : null}</legend>
      <div className="k-swatches">
        {options.map((o) => <button type="button" key={o.id} className={`k-swatch${o.id === value ? ' on' : ''}`} style={o.style} title={o.name} aria-label={o.name} aria-pressed={o.id === value} onClick={() => pick(o.id)} />)}
        {children}
      </div>
    </fieldset>
  );
}
const FLOORS = ['wood_floor', 'laminate_floor_02', 'laminate_floor_03', 'herringbone_parquet', 'dark_wooden_planks', 'floor_tiles_06', 'floor_tiles_02', 'brown_floor_tiles', 'marble_01', 'terrazzo_tiles', 'concrete_floor_worn_02', 'slate_dark'];
const material = (id: string) => ({ id, name: MATERIAL_BY_ID[id].name, style: { backgroundColor: MATERIAL_BY_ID[id].color, backgroundImage: `url(${materialUrl(id)})` } });
const wallPaints = WALL_PAINTS.map((id) => ({ id, name: `Wall colour ${id}`, style: { backgroundColor: id } }));
const paints = FRONTS.map(([id, name]) => ({ id, name, style: { backgroundColor: id } }));
const worktops = KITCHEN_WORKTOPS.map(material);
const floorings = FLOORS.map(material);

export default function KitchenPanel({ plan, place, close }: { plan: Blueprint; place: Place; close: () => void }) {
  const floor = plan.floors[place.level];
  const room = floor.rooms[place.at];
  const furniture = useDesign((s) => s.furniture);
  const ground = useDesign((s) => s.rooms[place.at]);
  const selected = useDesign((s) => (s.selection.kind === 'furniture' ? s.furniture.find((f) => f.id === s.selection.id) : undefined));
  const [notes, setNotes] = useState<string[]>([]);
  const spec = readKitchen(furniture, room);
  const units = kitchenUnitsIn(furniture, room);
  const unit = selected && isKitchenUnit(selected.type) ? selected : undefined;

  const put = (next: FurnitureItem[], remarks: string[] = []) => {
    const { walls, rooms, openings, applyPlanEdit } = useDesign.getState();
    applyPlanEdit({ walls, rooms, openings, furniture: next });
    setNotes(remarks);
    report(next);
  };
  const report = (next: FurnitureItem[], also = '') => tellAssistant(`The person changed the kitchen in the window (${room.name}). It is now: ${JSON.stringify(readKitchen(next, room))}.${also} If the design is drawn again, send these values in kitchen.`);
  /** One unit only. Drawing the design again fits the kitchen anew, so the assistant has to know. */
  const single = (change: () => void) => {
    change();
    setNotes([]);
    report(useDesign.getState().furniture, ' Single units were changed by hand too: drawing it again would undo those.');
  };
  /** Colours, worktop and handles: the units stay where they are. */
  const finish = (change: (f: FurnitureItem) => Partial<FurnitureItem> | null) => {
    const mine = new Set(units);
    put(furniture.map((f) => { const patch = mine.has(f) ? change(f) : null; return patch ? { ...f, ...patch } : f; }));
  };
  /** Shape and appliances: the kitchen is fitted again. */
  const refit = (patch: Partial<KitchenSpec>) => {
    try {
      const made = replaceKitchen(floor, room, furniture, { ...spec, ...patch });
      useDesign.getState().select({ kind: null, id: null });
      put(made.furniture, [...(made.fitted.instead ? [made.fitted.instead] : []), ...made.remarks]);
    } catch (error) {
      if (!(error instanceof KitchenProblem)) throw error;
      setNotes([`${error.message} Nothing was changed.`]);
    }
  };
  const paintWalls = (color: string) => {
    const { walls, rooms, openings, applyPlanEdit } = useDesign.getState();
    applyPlanEdit({ walls: walls.map((w) => paintRoomFace(w, ground, color)), rooms, openings, furniture });
  };
  const layFloor = (id: string) => {
    const { walls, rooms, openings, applyPlanEdit } = useDesign.getState();
    const m = MATERIAL_BY_ID[id];
    const texture = { src: materialUrl(id), scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness };
    applyPlanEdit({ walls, openings, furniture, rooms: rooms.map((r) => (r.id === ground.id ? { ...r, color: m.color, floorMaterial: '', texture } : r)) });
  };
  const isUpper = (f: FurnitureItem) => KITCHEN_UNIT_BY_TYPE[f.type].family === 'wall';
  const frontsOf = (which: 'all' | 'upper' | 'island', color: string) => finish((f) => (hasFronts(f.type)
    && (which === 'all' || (which === 'upper' ? isUpper(f) : f.type === 'island')) ? { color } : null));
  const twoTone = units.some((f) => isUpper(f) && hasFronts(f.type) && !f.integratedHood);

  return (
    <aside className="k-panel" aria-label="Kitchen">
      <header><strong>Kitchen</strong><button type="button" className="w-btn" onClick={close}>Done</button></header>
      <div className="k-scroll">
        {notes.length > 0 && <p className="k-note" role="status">{notes.join(' ')}</p>}
        {unit ? (
          <section className="k-unit">
            <strong>{unit.integratedHood ? 'Extractor hood' : unit.name}</strong>
            {swapTargets(unit.type).length > 0 && !unit.integratedHood && (
              <Choice title="Change this unit to" value={unit.type} options={swapTargets(unit.type).map((u) => [u.type, u.label])}
                pick={(type) => single(() => useDesign.getState().swapFurnitureType(unit.id, type))} />
            )}
            {hasFronts(unit.type) && <Swatches title="Colour of this unit" value={unit.color} options={paints} pick={(color) => single(() => useDesign.getState().updateFurniture(unit.id, { color }))} />}
            <button type="button" className="w-btn" onClick={() => single(() => useDesign.getState().deleteById('furniture', unit.id))}>Remove this unit</button>
          </section>
        ) : <p className="k-hint">Tap a unit in the picture to change just that one.</p>}
        <Choice title="Shape" value={spec.layout} options={[['straight', 'One wall'], ['galley', 'Galley'], ['l_shape', 'L-shape'], ['u_shape', 'U-shape']]} pick={(layout) => refit({ layout })} />
        <Choice title="Middle" value={spec.middle} options={[['none', 'Free'], ['island', 'Island'], ...(room.type === 'open_living' ? [] : [['table', 'Table'] as ['table', string]])]} pick={(middle) => refit({ middle })} />
        <Swatches title="Fronts" value={spec.fronts} options={paints} pick={(color) => frontsOf('all', color)}>
          <label className="k-swatch k-own" title="Your own colour"><input type="color" aria-label="Your own colour" value={spec.fronts} onChange={(e) => frontsOf('all', e.target.value)} /></label>
        </Swatches>
        {twoTone && <Swatches title="Wall cabinets" value={spec.upper_fronts ?? spec.fronts} options={paints} pick={(color) => frontsOf('upper', color)} />}
        {spec.middle === 'island' && <Swatches title="Island" value={spec.island_fronts ?? spec.fronts} options={paints} pick={(color) => frontsOf('island', color)} />}
        <Swatches title="Worktop" value={spec.worktop} options={worktops} pick={(worktop) => finish((f) => (hasWorktop(f.type) ? { worktop } : null))} />
        <Swatches title="Walls" value="" options={wallPaints} pick={paintWalls} />
        <Swatches title="Floor" value={FLOORS.find((id) => ground?.texture?.src === materialUrl(id)) ?? ''} options={floorings} pick={layFloor} />
        <Choice title="Handles" value={spec.handles} options={[['bar', 'Bars'], ['none', 'Handleless']]} pick={(handles) => finish((f) => (hasFronts(f.type) ? { handles } : null))} />
        <Choice title="On the wall" value={spec.wall_units} options={[['cabinets', 'Cabinets'], ['shelves', 'Shelves'], ['none', 'Nothing']]} pick={(wall_units) => refit({ wall_units })} />
        {spec.wall_units === 'cabinets' && <Choice title="Lights under the cabinets" value={spec.lights ? 'on' : 'off'} options={[['on', 'On'], ['off', 'Off']]} pick={(v) => finish((f) => (isUpper(f) && hasFronts(f.type) ? { underLight: v === 'on' } : null))} />}
        <Choice title="Hob" value={spec.hob} options={[['induction', 'Induction'], ['gas', 'Gas']]} pick={(hob) => refit({ hob })} />
        <Choice title="Oven" value={spec.oven} options={[['under_hob', 'Under the hob'], ['tower', 'Eye level']]} pick={(oven) => refit({ oven })} />
        <Choice title="Fridge" value={spec.fridge} options={[['integrated', 'Built in'], ['freestanding', 'Freestanding']]} pick={(fridge) => refit({ fridge })} />
        <Choice title="Dishwasher" value={spec.dishwasher ? 'yes' : 'no'} options={[['yes', 'Yes'], ['no', 'No']]} pick={(v) => refit({ dishwasher: v === 'yes' })} />
        <Choice title="Larder" value={spec.larder ? 'yes' : 'no'} options={[['yes', 'Yes'], ['no', 'No']]} pick={(v) => refit({ larder: v === 'yes' })} />
      </div>
    </aside>
  );
}
