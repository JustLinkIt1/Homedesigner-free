import { useDesign } from '../store/designStore';
import { t } from './i18n';
import { isDiningTable, seatsAt } from './seating';
import { toast } from './ui';

/** "Select several": the way to pick more than one piece without a Shift key.
 *  Started on a dining table, its chairs are chosen with it. */
export function startMultiPick(): void {
  const st = useDesign.getState();
  if (st.tool !== 'select') st.setTool('select');
  st.setMultiPick(true);
  const table = st.selectedIds.length === 1 ? st.furniture.find((f) => f.id === st.selectedIds[0] && isDiningTable(f)) : undefined;
  const seats = table ? seatsAt(st.furniture, table) : [];
  if (table && seats.length) {
    st.setSelectedIds([...seats.map((f) => f.id), table.id]);
    toast.info(t('Table and chairs selected. Drag one to move them all, or tap more objects.'));
  } else if (st.selectedIds.length) toast.info(t('Tap more objects to add them, then drag one to move them all.'));
  else toast.info(t('Tap the objects you want, then drag one to move them all.'));
}
/** The button in the bar: on, and off again with nothing selected. */
export function toggleMultiPick(): void {
  const st = useDesign.getState();
  if (st.multiPick || st.selectedIds.length > 1) st.clearSelection();
  else startMultiPick();
}
