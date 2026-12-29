import { seatsAt, seatsFor } from '../lib/seating';
import { useDesign } from '../store/designStore';
import { toast } from '../lib/ui';

/** One tap on "Chairs" in the round menu of a dining table: first four chairs,
 *  then two more each time, until the table is full. */
export function moreChairs(tableId: string, t: (text: string) => string): void {
  const s = useDesign.getState();
  const table = s.furniture.find((f) => f.id === tableId);
  if (!table) return;
  const now = seatsAt(s.furniture, table).length, most = seatsFor(table);
  const want = now === 0 ? Math.min(4, most) : Math.min(now + 2, most);
  if (now >= most || s.setChairs(table.id, want) < want) toast.info(t('There is no room for more chairs here.'));
}
