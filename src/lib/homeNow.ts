import { AI_TRY, useDesign } from '../store/designStore';
import type { AiHome } from './aiHome';

/** The home as it stands on screen, a change on trial included. */
export function homeNow(): AiHome {
  useDesign.getState().settlePreview();
  const st = useDesign.getState();
  const d = st.styleTry?.id === AI_TRY ? st : st.settledDesign();
  const { walls, rooms, furniture, openings, background } = d;
  return { floors: d.floors, floorGeom: { ...d.floorGeom, [d.activeFloorId]: { walls, rooms, furniture, openings, background } }, activeFloorId: d.activeFloorId };
}
