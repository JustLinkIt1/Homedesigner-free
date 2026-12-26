import { useEffect, useState } from 'react';
import { ChevronRight, Globe, Home, Lightbulb, Newspaper, Plus, Sparkles, Upload } from 'lucide-react';
import { useI18n, useLang } from '../../lib/i18n';
import { cachedFeed, feedImageUrl, loadFeed, type Feed, type FeedItem, type FeedKind } from '../../lib/feed';
import type { ProjectMeta } from '../../lib/projects';
import { pathOf } from '../../lib/path';
import { SHOWCASE_BY_ID, showcasePic } from '../../data/showcase';
import { useTheme } from '../../lib/theme';
import { HeldProTag, KeepPlanNote } from '../KeepPlanBar';
import { PathLine } from './Path';
import Pic from './Pic';
import ProjectPic from './ProjectPic';
import { feedDate, timeAgo } from './dates';
import { CompetitionCard } from './Competition';
import type { Competition } from '../../lib/competition';

export const KIND_LABEL: Record<FeedKind, string> = { update: 'What’s new', ideas: 'Ideas', news: 'News', tip: 'Tip' };

export function KindIcon({ kind }: { kind: FeedKind }) {
  if (kind === 'update') return <Sparkles className="icon" />;
  if (kind === 'news') return <Newspaper className="icon" />;
  return <Lightbulb className="icon" />;
}

/**
 * Home: the plan you were working on (or one clear way to start), then news
 * from homedesignerapp.com. The top card never waits for the network.
 */
export default function HomeTab({
  recent, onContinue, onShowcase, onProjects, onStart, onImport, onArticle, competition, onCompetition,
}: {
  /** The most recently edited project, if there is one. */
  recent: ProjectMeta | null;
  onContinue: (id: string) => void;
  onShowcase: (id: string) => void;
  onProjects: () => void;
  /** Opens the chooser for a project of your own: with AI, from a plan, or from scratch. */
  onStart: () => void;
  /** Set where bringing your own plan leads (the web): the first button. */
  onImport?: () => void;
  onArticle: (item: FeedItem, feedLang: string) => void;
  /** The design competition, while one is running or just decided. */
  competition?: Competition | null;
  onCompetition?: () => void;
}) {
  const t = useI18n();
  const lang = useLang((s) => s.lang);
  const theme = useTheme((s) => s.theme);
  const [feed, setFeed] = useState<Feed | null>(() => cachedFeed(lang));
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    let live = true;
    setFeed(cachedFeed(lang));
    void loadFeed(lang).then((f) => {
      if (!live) return;
      if (f) setFeed(f);
      setAsked(true);
    });
    return () => { live = false; };
  }, [lang]);

  const home = SHOWCASE_BY_ID.courtyard;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  return (
    <div className="hs-page hs-home">
      {recent ? (
        <section className="hs-card hs-cont" aria-label={t('Continue')}>
          <div className="hs-cont-head">
            <div className="hs-pic is-thumb">
              <ProjectPic project={recent} />
            </div>
            <div>
              <p className="hs-eyebrow is-brand">{t('Continue')}</p>
              <b>{recent.name}</b>
              <span className="hs-cap">{timeAgo(recent.updatedAt, t)}</span>
              <KeepPlanNote id={recent.id} />
            </div>
          </div>
          <PathLine done={pathOf(recent.id)} label />
          <button className="hs-btn is-primary" onClick={() => onContinue(recent.id)}>{t('Continue')}<HeldProTag id={recent.id} /></button>
          <button className="hs-btn is-tonal hs-newbtn" onClick={onStart}><Plus className="icon" />{t('Start a new project')}</button>
          <div className="hs-center">
            <button className="hs-link" onClick={onProjects}>{t('All projects')}<ChevronRight className="icon" /></button>
          </div>
        </section>
      ) : (
        <section className="hs-card hs-start" aria-labelledby="hs-start-t">
          <Pic src={showcasePic(home.cover, theme)} alt={t('Our courtyard home in the app’s 3D view')} scrim eager>
            <div className="hs-pic-cap">
              <p className="hs-eyebrow">{t('Showcase home')}</p>
              <h1 id="hs-start-t">{t('Let’s make a home.')}</h1>
            </div>
          </Pic>
          <div className="hs-start-body">
            <PathLine done={[false, false, false, false, false]} label />
            {onImport && (
              <button className="hs-btn is-primary" onClick={onImport}><Upload className="icon" />{t('Import a 2D plan')}</button>
            )}
            <button className={`hs-btn ${onImport ? 'is-tonal hs-newbtn' : 'is-primary'}`} onClick={() => onShowcase(home.id)}>
              <Home className="icon" />{t('Start with this home')}
            </button>
            <button className="hs-btn is-tonal hs-newbtn" onClick={onStart}><Plus className="icon" />{t('Start a new project')}</button>
          </div>
        </section>
      )}

      {competition && onCompetition && <CompetitionCard competition={competition} onOpen={onCompetition} />}

      {feed && feed.items.length > 0 ? (
        <>
          <div className="hs-feedhead">
            <h2>{t('News')}</h2>
            <span className="hs-src"><Globe className="icon" />{t('From homedesignerapp.com')}</span>
          </div>
          <div className="hs-feed">
            {feed.items.map((item, i) => {
              const english = feed.lang !== lang && lang !== 'en';
              const meta = (
                <div className="hs-fmeta">
                  {english && <span className="hs-chip">{t('In English')}</span>}
                  <span className="hs-fdate">{feedDate(item.date, lang)}</span>
                </div>
              );
              const kind = <span className="hs-chip is-kind"><KindIcon kind={item.type} />{t(KIND_LABEL[item.type])}</span>;
              const open = () => onArticle(item, feed.lang);
              if (i === 0 || item.type === 'ideas') {
                return (
                  <button key={item.id} className={`hs-card ${i === 0 ? 'hs-f-lead' : 'hs-f-mid'}`} onClick={open}>
                    <Pic src={feedImageUrl(item.image)} alt={item.alt} kind={item.imageKind}>{kind}</Pic>
                    <div className="hs-f-body">
                      {meta}
                      <h3>{item.title}</h3>
                      <p className="hs-small">{item.teaser}</p>
                      {i === 0 && <span className="hs-btn is-tonal">{t('Read more')}<ChevronRight className="icon" /></span>}
                    </div>
                  </button>
                );
              }
              return (
                <button key={item.id} className="hs-card hs-f-news" onClick={open}>
                  <Pic src={feedImageUrl(item.image)} alt={item.alt} kind={item.imageKind === 'ai' ? 'ai' : 'r3d'} />
                  <div>
                    <div className="hs-fmeta">
                      <span className="hs-chip is-brand"><KindIcon kind={item.type} />{t(KIND_LABEL[item.type])}</span>
                      <span className="hs-fdate">{feedDate(item.date, lang)}</span>
                    </div>
                    <h3>{item.title}</h3>
                    <p className="hs-small">{item.teaser}</p>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="hs-cap hs-feedend">{t('That’s everything for now.')}</p>
        </>
      ) : (
        asked && offline && <p className="hs-cap hs-feedend hs-feed-off">{t('News appears here when you are online.')}</p>
      )}
    </div>
  );
}
