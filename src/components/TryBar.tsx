import { Crown, Undo2 } from 'lucide-react';
import { keepTry } from '../lib/aiTry';
import { homeNow } from '../lib/homeNow';
import { useI18n } from '../lib/i18n';
import { requirePro } from '../lib/pro';
import { getActiveId } from '../lib/projects';
import { AI_TRY, useDesign } from '../store/designStore';

/** Pro keeps what is on trial. The card payment on the website leaves the page, so the home waits for the way back. */
export function keepWhatIsTried(what: 'storey' | 'style'): boolean {
  keepTry(getActiveId(), homeNow());
  if (!requirePro(what === 'style' ? 'catalog' : 'multiFloor', what === 'style' ? 'catalog:style' : 'multiFloor:add')) return false;
  useDesign.getState().endHomeStyle(true);
  return true;
}

/** Something only Pro keeps is on show and the AI bar, which would say so, is closed. */
export default function TryBar() {
  const t = useI18n();
  const what = useDesign((s) => (s.styleTry?.id !== AI_TRY ? null : s.floors.length > s.styleTry.base.floors.length ? 'storey' as const : 'style' as const));
  if (!what) return null;
  return (
    <div className="try-bar" role="status">
      <span>{t(what === 'style' ? 'This is a try: home styles stay with Pro.' : 'This is a try: extra storeys stay with Pro.')}</span>
      <button onClick={() => useDesign.getState().endHomeStyle(false)}><Undo2 className="icon" /> {t('Original')}</button>
      <button className="btn primary" onClick={() => keepWhatIsTried(what)}><Crown className="icon" /> {t('Keep it with Pro')}</button>
    </div>
  );
}
