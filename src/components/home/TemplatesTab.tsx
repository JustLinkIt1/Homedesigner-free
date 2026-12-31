import { ChevronLeft, ChevronRight, Home } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { useTheme } from '../../lib/theme';
import { useDesign } from '../../store/designStore';
import { SAMPLES, samplePreviewUrl } from '../../data/samples';
import { SHOWCASE, showcasePic, type ShowcaseHome } from '../../data/showcase';
import { PathList } from './Path';
import Pic from './Pic';
import { accountsAvailable } from '../../lib/platform';

/** Floor area in the reader's units. */
function areaLabel(m2: number, imperial: boolean): { n: string; unit: string } {
  return imperial ? { n: String(Math.round((m2 * 10.7639) / 10) * 10), unit: 'sq ft' } : { n: String(m2), unit: 'm²' };
}

/** Templates: our showcase homes, then the starter homes. Always free to open. */
export default function TemplatesTab({
  onShowcase, onSample, onProjects,
}: {
  onShowcase: (id: string) => void;
  onSample: (sampleId: string, name: string) => void;
  onProjects: () => void;
}) {
  const t = useI18n();
  const theme = useTheme((s) => s.theme);
  const imperial = useDesign((s) => s.units) === 'imperial';
  return (
    <div className="hs-page hs-templates">
      <p className="hs-lead">{t('Start from a finished home. Each one opens in 2D and 3D, ready to change.')}</p>
      <div className="hs-sec-h"><h2>{t('Showcase homes')}</h2><span className="hs-cap">{SHOWCASE.length}</span></div>
      <div className="hs-show">
        {SHOWCASE.map((h) => {
          const area = areaLabel(h.areaM2, imperial);
          return (
            <button key={h.id} className="hs-show-card" onClick={() => onShowcase(h.id)}>
              <Pic src={showcasePic(h.cover, theme)} alt="" scrim eager>
                <div className="hs-pic-cap">
                  <h3>{t(h.name)}</h3>
                  <p>{h.bedrooms} {t('bedrooms')} · {area.n} {area.unit}</p>
                </div>
                <span className="hs-go"><ChevronRight className="icon" /></span>
              </Pic>
            </button>
          );
        })}
      </div>
      <div className="hs-sec-h"><h2>{t('Starter homes')}</h2><span className="hs-cap">{SAMPLES.length}</span></div>
      <div className="hs-starters">
        {SAMPLES.map((smp) => (
          <button key={smp.id} onClick={() => onSample(smp.id, smp.name)}>
            <div className="hs-pic is-iso">
              {smp.hasPreview ? <img src={samplePreviewUrl(smp.id)} alt="" loading="lazy" /> : <Home className="icon" />}
            </div>
            <b>{t(smp.name)}</b>
            <span className="hs-cap">{t(smp.blurb)}</span>
          </button>
        ))}
      </div>
      <div className="hs-center hs-tpl-end">
        <button className="hs-link" onClick={onProjects}>{t('Start from an empty plan')}<ChevronRight className="icon" /></button>
      </div>
    </div>
  );
}

/** One showcase home: what it is, real pictures of it, and what happens after "Start". */
export function TemplateDetail({
  home, busy, onClose, onStart,
}: {
  home: ShowcaseHome;
  busy: boolean;
  onClose: () => void;
  onStart: () => void;
}) {
  const t = useI18n();
  const theme = useTheme((s) => s.theme);
  const imperial = useDesign((s) => s.units) === 'imperial';
  const area = areaLabel(home.areaM2, imperial);
  const subs = [
    t('Starting with this home does it.'),
    t('Walk around it, then walk through it.'),
    t('Furnish it and change the materials.'),
    t('Photo mode, with sun and time of day.'),
    t('PNG for everyone; PDF, DXF and IFC with Pro.'),
  ];
  return (
    <div className="hs-overlay hs-td" role="dialog" aria-modal="true" aria-label={t(home.name)}>
      <div className="hs-overlay-scroll hs-paper">
        <div className="hs-td-hero">
          <Pic src={showcasePic(home.hero, theme)} alt="" scrim eager />
          <button className="hs-icon-btn is-on-pic" onClick={onClose} aria-label={t('Back to Templates')}><ChevronLeft className="icon" /></button>
          <div className="hs-pic-cap">
            <p className="hs-eyebrow">{t('Showcase home')}</p>
            <h1>{t(home.name)}</h1>
          </div>
        </div>
        <div className="hs-facts">
          <div><b>{home.floors}</b><span>{home.floors === 1 ? t('floor') : t('floors')}</span></div>
          <div><b>{home.bedrooms}</b><span>{t('bedrooms')}</span></div>
          <div><b>{home.bathrooms}</b><span>{t('bathrooms')}</span></div>
          <div><b>{area.n}</b><span>{area.unit}</span></div>
        </div>
        <p className="hs-small hs-td-blurb">{t(home.blurb)}</p>
        <div className="hs-sec-h"><h2>{t('Pictures')}</h2><span className="hs-cap">{home.pics.length}</span></div>
        <div className="hs-strip">
          {home.pics.map((p) => (
            <figure key={p.file}>
              <Pic src={showcasePic(p.file, theme)} alt="" kind={p.kind} aerial={p.aerial} />
              <figcaption className="hs-cap">{t(p.cap)}</figcaption>
            </figure>
          ))}
        </div>
        <div className="hs-sec-h"><h2>{t('What happens next')}</h2></div>
        <div className="hs-td-path">
          <PathList done={[false, false, false, false, false]} subs={subs} proSub={accountsAvailable() ? t('More projects, floors, styles and AI plans.') : t('More projects, floors and styles.')} />
        </div>
      </div>
      <div className="hs-dock">
        <button className="hs-btn is-primary" onClick={onStart} disabled={busy}>
          <Home className="icon" />{t('Start with this home')}
        </button>
        <p className="hs-cap hs-center">{t('Templates are always open.')}</p>
      </div>
    </div>
  );
}
