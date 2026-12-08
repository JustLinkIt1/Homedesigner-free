import { Fragment, type ReactNode } from 'react';
import {
  Calendar, ChevronRight, Crown, FileText, Globe, Home, Layers, LayoutGrid, MessageCircle, PenTool, RefreshCw, Ruler, Sparkles, X,
} from 'lucide-react';
import { useI18n, useLang } from '../../lib/i18n';
import { feedImageUrl, type FeedItem, type FeedTarget } from '../../lib/feed';
import Pic from './Pic';
import { KIND_LABEL } from './HomeTab';
import { feedDate } from './dates';

const ICONS: Record<string, ReactNode> = {
  layout: <LayoutGrid className="icon" />,
  home: <Home className="icon" />,
  sparkles: <Sparkles className="icon" />,
  refresh: <RefreshCw className="icon" />,
  chat: <MessageCircle className="icon" />,
  ruler: <Ruler className="icon" />,
  layers: <Layers className="icon" />,
  filetext: <FileText className="icon" />,
  calendar: <Calendar className="icon" />,
};

/** Feed text is plain text; the one piece of markup is **bold**. */
function rich(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}

/** One news article, drawn from the feed's blocks with the app's own parts. */
export default function NewsArticle({
  item, feedLang, onClose, onTarget,
}: {
  item: FeedItem;
  feedLang: string;
  onClose: () => void;
  onTarget: (target: FeedTarget) => void;
}) {
  const t = useI18n();
  const lang = useLang((s) => s.lang);
  const dateLang = feedLang === lang ? lang : 'en';
  return (
    <div className="hs-overlay hs-art" role="dialog" aria-modal="true" aria-label={item.title} lang={feedLang}>
      <div className="hs-overlay-scroll">
        <div className="hs-art-hero">
          <Pic src={feedImageUrl(item.image)} alt={item.alt} kind={item.imageKind} scrim eager />
          <button className="hs-icon-btn is-on-pic" onClick={onClose} aria-label={t('Close')}><X className="icon" /></button>
          <div className="hs-pic-cap">
            <p className="hs-eyebrow">{t(KIND_LABEL[item.type])} · {feedDate(item.date, dateLang)}</p>
            <h1>{item.title}</h1>
          </div>
        </div>
        <div className="hs-art-body">
          {item.body.map((b, i) => {
            if ('p' in b) return <p key={i}>{rich(b.p)}</p>;
            if ('h' in b) {
              return (
                <h2 key={i}>
                  {b.n ? <span className="hs-stone">{b.n}</span> : b.icon && ICONS[b.icon] ? <span className="hs-art-ic">{ICONS[b.icon]}</span> : null}
                  {b.h}
                </h2>
              );
            }
            if ('list' in b) return <ul key={i} className="hs-art-list">{b.list.map((li, j) => <li key={j}>{rich(li)}</li>)}</ul>;
            if ('fig' in b) {
              return (
                <figure key={i} className="hs-art-fig">
                  <Pic src={feedImageUrl(b.fig.img)} alt={b.fig.cap} kind={b.fig.kind} />
                  <figcaption className="hs-cap">{b.fig.cap}</figcaption>
                </figure>
              );
            }
            if ('try' in b) {
              const inner = (
                <>
                  <span className="hs-try-i"><PenTool className="icon" /></span>
                  <span className="hs-try-t"><b>{t('Try it')}</b>{b.try}</span>
                </>
              );
              const target = b.target;
              return target
                ? <button key={i} className="hs-try" onClick={() => onTarget(target)}>{inner}<ChevronRight className="icon" /></button>
                : <div key={i} className="hs-try">{inner}</div>;
            }
            if ('note' in b) return <p key={i} className="hs-art-note">{b.note}</p>;
            if ('sign' in b) return <p key={i} className="hs-art-sign">{b.sign}</p>;
            return null;
          })}
          <p className="hs-cap hs-art-src"><Globe className="icon" />{t('From homedesignerapp.com')}</p>
        </div>
      </div>
      <div className="hs-dock">
        {item.action && (
          <button
            className={`hs-btn ${item.action.target === 'pro' ? 'is-pro-line' : 'is-primary'}`}
            onClick={() => onTarget(item.action!.target)}
          >
            {item.action.target === 'pro' ? <Crown className="icon" /> : <LayoutGrid className="icon" />}
            {item.action.label}
          </button>
        )}
        <button className="hs-btn is-quiet" onClick={onClose}>{t('Back to app')}</button>
      </div>
    </div>
  );
}
