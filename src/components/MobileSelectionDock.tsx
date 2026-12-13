import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  ArrowUpDown,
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
    furniture: state.furniture,
    openings: state.openings,
    updateFurniture: state.updateFurniture,
    updateOpening: state.updateOpening,
    duplicateSelection: state.duplicateSelection,
    deleteSelected: state.deleteSelected,
  })));
  const t = useI18n();
  const multi = s.selectedIds.length > 1;
  const item = !multi && s.selection.kind === 'furniture'
    ? s.furniture.find((entry) => entry.id === s.selection.id)
    : undefined;
  const opening = !multi && s.selection.kind === 'opening'
    ? s.openings.find((entry) => entry.id === s.selection.id)
    : undefined;
  const flippableDoor = opening?.type === 'door' && !['passage', 'arch', 'garage', 'shutter'].includes(opening.style ?? '');

  const act = (action: () => void) => () => {
    tapLight();
    action();
  };

  return (
    <nav className="mobile-selection-dock" aria-label={t('Selected object actions')}>
      {multi ? (
        <DockAction icon={Copy} label={t('Duplicate')} onClick={act(s.duplicateSelection)} />
      ) : item ? (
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
