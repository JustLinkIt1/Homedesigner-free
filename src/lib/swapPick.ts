import { create } from 'zustand';
import { useDesign } from '../store/designStore';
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
/** Is there anything to swap this kind of piece for? */
export function useCanSwap(type: string | undefined): boolean {
  const { entries } = useRemoteCatalog();
  return !!type && swapChoices(type, entries, true).length > 1;
}
export const allChairs = (n: number): string => t('All {n} chairs').replace('{n}', String(n));
