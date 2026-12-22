import { useDesign } from '../store/designStore';
import { t } from './i18n';
import { toast } from './ui';

/** "Select more": the way to pick several pieces without a Shift key. */
export function startMultiPick(): void {
  useDesign.getState().setMultiPick(true);
  toast.info(t('Tap more objects to add them, then drag one to move them all.'));
}
