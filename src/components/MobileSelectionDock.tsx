import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Armchair,
  Check,
  Copy,
  MoreHorizontal,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { tapLight } from '../lib/haptics';
import { useI18n } from '../lib/i18n';
import { useDesign } from '../store/designStore';
import { isStairs, stairTurns } from '../lib/stairs';
import { isDiningTable, seatsAt, seatsFor } from '../lib/seating';
import { toast } from '../lib/ui';

function DockAction({
  icon: Icon,
  label,
  onClick,
  danger = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      className={danger ? 'danger' : undefined}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon className="icon" />
      <span>{label}</span>
    </button>
  );
}

/** Reachable, selection-specific actions for phones. Exact dimensions,
 * materials and less-common edits stay in the existing Properties sheet. */
export default function MobileSelectionDock({ onMore }: { onMore: () => void }) {
  const s = useDesign(useShallow((state) => ({
    selection: state.selection,
    selectedIds: state.selectedIds,
    multiPick: state.multiPick,
    clearSelection: state.clearSelection,
    furniture: state.furniture,
    openings: state.openings,
    updateFurniture: state.updateFurniture,
    setChairs: state.setChairs,
    updateOpening: state.updateOpening,
    duplicateSelection: state.duplicateSelection,
    deleteSelected: state.deleteSelected,
  })));
  const t = useI18n();
  const count = s.selectedIds.length;
  const multi = s.multiPick || count > 1;
  const item = s.selection.kind === 'furniture'
    ? s.furniture.find((entry) => entry.id === s.selection.id)
    : undefined;
  const opening = s.selection.kind === 'opening'
    ? s.openings.find((entry) => entry.id === s.selection.id)
    : undefined;
  const flippableDoor = opening?.type === 'door' && !['passage', 'arch', 'garage', 'shutter'].includes(opening.style ?? '');

  const act = (action: () => void) => () => {
    tapLight();
    action();
  };

  // Several pieces: how many, what can be done with all of them, and a way out.
  if (multi) {
    return (
      <nav className="mobile-selection-dock" aria-label={t('Selected object actions')}>
        <span className="dock-count" role="status"><strong>{count}</strong> {t('items')}</span>
        {count > 0 && <DockAction icon={Copy} label={t('Duplicate')} onClick={act(s.duplicateSelection)} />}
        {count > 0 && <DockAction icon={Trash2} label={t('Delete')} onClick={s.deleteSelected} danger />}
        {count > 1 && <DockAction icon={MoreHorizontal} label={t('More')} onClick={act(onMore)} />}
        <DockAction icon={Check} label={t('Done')} onClick={act(s.clearSelection)} />
      </nav>
    );
  }

  return (
    <nav className="mobile-selection-dock" aria-label={t('Selected object actions')}>
      {item ? (
        <>
          <DockAction
            icon={isStairs(item) ? ArrowUpDown : RotateCw}
            label={isStairs(item) ? t('Reverse') : t('Rotate')}
            onClick={act(() => s.updateFurniture(item.id, {
              rotation: (item.rotation + (isStairs(item) ? 180 : 90)) % 360,
            }))}
          />
          {(stairTurns(item.type) || item.type === 'kitchen_corner_cabinet' || item.type === 'kitchen_upper_corner') && (
            <DockAction
              icon={ArrowLeftRight}
              label={stairTurns(item.type) ? t('Flip turn') : t('Flip corner')}
              onClick={act(() => s.updateFurniture(item.id, { mirrored: !item.mirrored }))}
            />
          )}
          {/* First tap: four chairs; each tap after that two more, until the table is full. */}
          {isDiningTable(item) && (
            <DockAction
              icon={Armchair}
              label={t('Chairs')}
              onClick={act(() => {
                const now = seatsAt(s.furniture, item).length, most = seatsFor(item);
                const want = now === 0 ? Math.min(4, most) : Math.min(now + 2, most);
                if (now >= most || s.setChairs(item.id, want) < want) toast.info(t('There is no room for more chairs here.'));
              })}
            />
          )}
          <DockAction icon={Copy} label={t('Duplicate')} onClick={act(s.duplicateSelection)} />
        </>
      ) : flippableDoor ? (
        <>
          <DockAction
            icon={ArrowLeftRight}
            label={t('Hinge')}
            onClick={act(() => s.updateOpening(opening.id, { flipHinge: !opening.flipHinge }))}
          />
          <DockAction
            icon={ArrowUpDown}
            label={t('In / out')}
            onClick={act(() => s.updateOpening(opening.id, { flipSwing: !opening.flipSwing }))}
          />
        </>
      ) : s.selection.kind === 'opening' || s.selection.kind === 'wall' ? (
        <DockAction icon={Copy} label={t('Duplicate')} onClick={act(s.duplicateSelection)} />
      ) : null}
      <DockAction icon={Trash2} label={t('Delete')} onClick={s.deleteSelected} danger />
      <DockAction icon={MoreHorizontal} label={t('More')} onClick={act(onMore)} />
    </nav>
  );
}
