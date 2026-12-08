import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import type { PicKind } from '../../lib/feed';

/** A picture well. `kind` says what the picture is: an in-app 3D capture, a
 *  2D plan capture (shown whole, on its own paper colour), or a photoreal AI
 *  render, which always carries the "AI render" chip. */
export default function Pic({
  src, alt, kind = 'r3d', className = '', scrim = false, aerial = false, eager = false, children,
}: {
  src: string; alt: string; kind?: PicKind; className?: string; scrim?: boolean; aerial?: boolean; eager?: boolean; children?: ReactNode;
}) {
  const t = useI18n();
  const cls = ['hs-pic', kind === 'plan' ? 'is-plan' : '', aerial ? 'is-aerial' : '', scrim ? 'has-scrim' : '', className].filter(Boolean).join(' ');
  return (
    <div className={cls}>
      <img src={src} alt={alt} decoding="async" loading={eager ? 'eager' : 'lazy'} />
      {kind === 'ai' && (
        <span className="hs-aichip"><Sparkles className="icon" />{t('AI render')}</span>
      )}
      {children}
    </div>
  );
}
