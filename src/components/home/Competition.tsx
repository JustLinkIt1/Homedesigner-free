import { useEffect, useState } from 'react';
import { ChevronRight, Home, ImagePlus, Trophy } from 'lucide-react';
import Modal from '../Modal';
import { useI18n, useLang } from '../../lib/i18n';
import {
  cachedCompetition, competitionDaysLeft, competitionEntriesUrl, competitionEntryUrl, competitionStage,
  loadCompetition, openForumPage, type Competition,
} from '../../lib/competition';
import { feedDate } from './dates';

/** The running competition, if there is one worth showing: the saved copy at
 *  once, then whatever the site says now. */
export function useCompetition(): Competition | null {
  const [competition, setCompetition] = useState<Competition | null>(() => cachedCompetition());
  useEffect(() => {
    let live = true;
    void loadCompetition().then((c) => { if (live) setCompetition(c); });
    return () => { live = false; };
  }, []);
  return competition && competitionStage(competition) ? competition : null;
}

/** Home: one card that says there is a competition and what it wins. */
export function CompetitionCard({ competition, onOpen }: { competition: Competition; onOpen: () => void }) {
  const t = useI18n();
  const lang = useLang((s) => s.lang);
  const stage = competitionStage(competition);
  if (!stage) return null;
  const left = competitionDaysLeft(competition);
  const line = stage === 'won'
    ? t('The winner is @{name}. Thank you to everyone who entered.').replace('{name}', competition.winner ?? '')
    : stage === 'judging'
    ? t('Entries are closed. We are choosing the winner.')
    : left <= 1
    ? t('Last day to enter.')
    : t('Entries close on {date}.').replace('{date}', feedDate(competition.closes, lang));
  return (
    <button className="hs-card hs-comp" onClick={onOpen} data-competition={competition.id} data-stage={stage}>
      <span className="hs-comp-ico"><Trophy className="icon" /></span>
      <span className="hs-comp-text">
        <span className="hs-eyebrow is-brand">{t('Design competition')}</span>
        <b>{t('Furnish this home. Win Pro for life.')}</b>
        <span className="hs-cap">{line}</span>
      </span>
      <ChevronRight className="icon hs-comp-go" />
    </button>
  );
}

/** What the competition is, how to enter and the rules. */
export function CompetitionSheet({
  competition, open, started, onClose, onStart,
}: {
  competition: Competition;
  open: boolean;
  /** This person already has the competition home as a project. */
  started: boolean;
  onClose: () => void;
  /** Open the competition home in the editor (a new project the first time). */
  onStart: () => void;
}) {
  const t = useI18n();
  const lang = useLang((s) => s.lang);
  const stage = competitionStage(competition);
  const date = feedDate(competition.closes, lang);
  const canEnter = stage === 'open';
  return (
    <Modal open={open} onClose={onClose} className="hs-newsheet hs-compsheet" labelledBy="hs-comp-title">
      <div className="modal-head" id="hs-comp-title">{t('Design competition')}</div>
      <div className="modal-body hs-comp-body">
        <h2>{t('Furnish this home. Win Pro for life.')}</h2>
        <p className="hs-small">
          {t('We give you a home with its walls, doors and windows in place. You make it a place to live. The best design wins HomeDesigner Pro Lifetime, free.')}
        </p>
        {stage === 'won' && (
          <p className="hs-comp-note">{t('The winner is @{name}. Thank you to everyone who entered.').replace('{name}', competition.winner ?? '')}</p>
        )}
        {stage === 'judging' && <p className="hs-comp-note">{t('Entries are closed. We are choosing the winner.')}</p>}
        <ol className="hs-comp-steps">
          <li>{t('Open the competition home.')}</li>
          <li>{t('Finish the rooms: floors, wall colours, furniture, lights and decoration.')}</li>
          <li>{t('Save a picture of your design from the 3D view.')}</li>
          <li>{t('Post the picture in the community Showcase by {date}.').replace('{date}', date)}</li>
        </ol>
        {canEnter && (
          <>
            <button className="hs-btn is-primary" data-competition-start onClick={onStart}>
              <Home className="icon" />{started ? t('Continue my competition home') : t('Open the competition home')}
            </button>
            <button className="hs-btn is-tonal hs-newbtn" data-competition-enter onClick={() => void openForumPage(competitionEntryUrl(competition))}>
              <ImagePlus className="icon" />{t('Post my entry')}
            </button>
          </>
        )}
        <div className="hs-center">
          <button className="hs-link" onClick={() => void openForumPage(competitionEntriesUrl())}>{t('See the entries')}<ChevronRight className="icon" /></button>
        </div>
        <details className="hs-comp-rules">
          <summary>{t('Rules')}</summary>
          <ul>
            <li>{t('Entries close at the end of {date}.').replace('{date}', date)}</li>
            <li>{t('One entry per person. If you post more than one, your latest counts.')}</li>
            <li>{t('Start from the competition home and keep its outer walls. Everything inside is yours to change.')}</li>
            <li>{t('The HomeDesigner team picks one winner, for ideas and for how real the home feels.')}</li>
            <li>{t('We name the winner in the community within 14 days of the closing date and reply to the winning post. The prize is a code for HomeDesigner Pro Lifetime.')}</li>
            <li>{t('Posting needs a Google sign-in. Entries are public, and we may show them in the app and on our pages.')}</li>
            <li>{t('No purchase is needed. The prize cannot be swapped for money. Google and Apple do not sponsor this competition and have no part in it.')}</li>
          </ul>
        </details>
        <button className="hs-btn is-quiet" onClick={onClose}>{t('Close')}</button>
      </div>
    </Modal>
  );
}
