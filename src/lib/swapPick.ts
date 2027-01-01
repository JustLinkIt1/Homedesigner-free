import { create } from 'zustand';
import { useDesign } from '../store/designStore';
import { trackDesignTool } from './events';
import { t } from './i18n';
import { swapChoices } from './swap';
import { useRemoteCatalog } from './remoteCatalog';

/** Whether the row of other models is open for the selected piece (components/SwapPicker). */
export const useSwapPick = create<{ open: boolean }>(() => ({ open: false }));
export const openSwap = (id: string): void => {
  const st = useDesign.getState();
  if (st.selection.id !== id) st.select({ kind: 'furniture', id });
  useSwapPick.setState({ open: true });
};
export const closeSwap = (): void => useSwapPick.setState({ open: false });
/** Puts another model in place. `mark` is the furniture as the row last left it:
 *  while it still stands so, the pick replaces the last one; a piece moved in
 *  between keeps its new place. Returns the next mark. */
export function pickModel(ids: string[], type: string, first: string, mark: unknown): unknown {
  const st = useDesign.getState(), mine = mark === st.furniture;
  st.swapFurniture(ids, type, mine);
  const after = useDesign.getState().furniture;
  if (!mine && after === st.furniture) return null; // nothing changed: not the row's doing
  trackDesignTool('swap');
  return type === first ? null : after;
}
/** Is there anything to swap this kind of piece for? */
export function useCanSwap(type: string | undefined): boolean {
  const { entries } = useRemoteCatalog();
  return !!type && swapChoices(type, entries, true).length > 1;
}
export const allChairs = (n: number): string => t('All {n} chairs').replace('{n}', String(n));
