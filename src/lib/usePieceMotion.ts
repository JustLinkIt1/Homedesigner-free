import { create } from 'zustand';
import { useDesign } from '../store/designStore';
import type { FurnitureItem } from '../types';
import { t, useI18n } from './i18n';
import { inTheWay, isMoved, motionOf } from './motion';
import { useRemoteCatalog } from './remoteCatalog';
import { toast } from './ui';

/** A pose being tried with the slider: shown, not saved yet. */
export const useLivePose = create<{ id: string | null; pose: number }>(() => ({ id: null, pose: 0 }));

/** Moves a piece to `pose` as one step to undo, unless a wall is in the way. Says what stands there. */
export function movePiece(id: string, pose: number): boolean {
  const st = useDesign.getState(), f = st.furniture.find((x) => x.id === id);
  if (!f) return false;
  const { wall, pieces } = inTheWay(f, pose, st.walls, st.furniture);
  if (wall) { toast.info(t('The bed needs more room in front of the sofa.')); return false; }
  st.setPose(id, pose);
  if (pieces.length) toast.info(t('{name} is in the way.').replace('{name}', t(pieces[0].name)));
  return true;
}

export interface PieceMotion { label: string; moved: boolean; run: () => void }
/** The button of a piece with moving parts; null for every other piece. */
export function usePieceMotion(item: FurnitureItem | undefined): PieceMotion | null {
  useI18n(); // the words follow the language
  useRemoteCatalog(); // the list may arrive after the piece
  const motion = item && motionOf(item.type);
  if (!item || !motion) return null;
  const moved = isMoved(item);
  const label = motion.does === 'bed'
    ? moved ? t('Fold up') : t('Unfold bed')
    : moved ? t('Lower screen') : t('Raise screen');
  return { label, moved, run: () => { movePiece(item.id, moved ? 0 : 1); } };
}
