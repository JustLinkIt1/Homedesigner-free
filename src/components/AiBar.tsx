import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Crown, PanelLeft, PanelRight, Smartphone, Sparkles, Undo2, WandSparkles, X } from 'lucide-react';
import AiPointPacks, { AiProOffer } from './AiPointPacks';
import { packWork } from '../lib/pointPackCounts';
import { requirePro } from '../lib/pro';
import { applyAnswers, describeHome, homeFrame, type AiHome, type HomeAnswer, type NeedsPro } from '../lib/aiHome';
import { flipAiSide, reopenAfterSignIn, useAiSide, useAiTalk } from '../lib/aiTalk';
import { homeNow } from '../lib/homeNow';
import { aiJson, type PointsState } from '../lib/aiRender';
import { APP_VERSION } from '../lib/appInfo';
import { trackAiPoints } from '../lib/events';
import { boundsOf } from '../lib/geometry';
import { useI18n, useLang } from '../lib/i18n';
import { capabilityBrief, roomLabels } from '../lib/planChat';
import { playChange } from '../lib/playPlanChange';
import { isLockedPlan } from '../lib/keepPlan';
import { getActiveId } from '../lib/projects';
import { useAuthStore } from '../store/authStore';
import { AI_TRY, useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { usePointsStore } from '../store/pointsStore';
import { keepWhatIsTried } from './TryBar';

type Answer = HomeAnswer & { kind: 'change' | 'ask' | 'answer' | 'none'; reply: string; choices: string[]; charged: number | null; balance: number };
/** What the free points of a new account are worth here (workers/design-sync/src/points.ts). */
const FREE_AI_CHANGES = 3;
/** The server allows this many characters for the home (MAX_ASSIST_HOME_CHARS), with a line of its own added. */
const MAX_HOME_CHARS = 9900;
const MAX_REQUEST_CHARS = 500;
const TIMEOUT_MS = 90_000;
const TIP_KEY = 'homedesigner.aiBar.sideways';

const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
const lastOf = <T,>(list: T[]): T | undefined => list[list.length - 1];
const newestStep = () => lastOf(useDesign.getState()._past);
/**
 * The AI assistant beside the plan: the customer says what they want, the home
 * changes while they watch, and every change can be taken back. On a phone it is
 * a sheet under the plan, or a bar beside it when the phone lies on its side.
 *
 * The home goes to the server in words (lib/aiHome.ts) and edits come back, which
 * are applied here as one step. Points are paid only when the plan changes.
 */
interface Props {
  onClose: () => void;
  /** The other AI tools. */
  onMore?: () => void;
  /** In the Room planner: the room that is open, which is what a wish is about. */
  roomId?: string;
}
export default function AiBar(props: Props) {
  const account = useAuthStore((state) => state.account);
  return <Session key={account?.subject ?? 'signed-out'} {...props} />;
}

function Session({ onClose, onMore, roomId }: Props) {
  const t = useI18n();
  const account = useAuthStore((state) => state.account);
  const signIn = useAuthStore((state) => state.signIn);
  const isPro = useProStore((state) => state.isPro);
  const points = usePointsStore((state) => state.state);
  const balance = usePointsStore((state) => state.balance);
  const empty = useDesign((s) => !s.walls.length && !s.rooms.length);
  const trying = useDesign((s) => s.styleTry?.id === AI_TRY);
  const newest = useDesign((s) => lastOf(s._past));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [lines, setLines] = useAiTalk(getActiveId() ?? '');
  const side = useAiSide((s) => s.side);
  const [tip, setTip] = useState(() => { try { return isTouch() && !localStorage.getItem(TIP_KEY); } catch { return false; } });
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const stopAnimation = useRef<() => void>(() => undefined);
  const inFlight = useRef(false);
  const alive = useRef(true);
  /** A try that ends by a button here needs no explaining. */
  const mine = useRef(false);

  const reload = useCallback(async () => { await aiJson<PointsState>('/v1/points'); }, []);
  useEffect(() => {
    alive.current = true;
    if (account) reopenAfterSignIn(false);
    if (account) void reload().catch((e) => { if (alive.current) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive.current = false; stopAnimation.current(); };
  }, [account, reload]);
  useEffect(() => { if (lines.length) log.current?.scrollTo({ top: log.current.scrollHeight }); }, [lines, busy]);
  // The bar takes some of the plan's place: the home is fitted into what is left.
  useEffect(() => {
    const fit = setTimeout(() => useDesign.getState().requestFit(), 120);
    return () => { clearTimeout(fit); setTimeout(() => useDesign.getState().requestFit(), 120); };
  }, []);

  // What was on trial is gone: kept with Pro, or given up by changing something by hand.
  const wasTrying = useRef(trying);
  useEffect(() => {
    if (wasTrying.current && !trying && !mine.current) {
      setLines((all) => all.map((l) => (l.trying ? { ...l, trying: undefined, undone: !isPro, step: isPro ? newestStep() : undefined } : l)));
    }
    wasTrying.current = trying;
    mine.current = false;
  }, [trying, isPro, setLines]);

  const cost = points?.features.plan_chat?.points;
  const available = points?.available?.plan_assist === true;
  const left = cost && balance !== null ? Math.floor(balance / cost) : null;
  const short = !!account && available && left === 0;
  const shortTold = useRef(false);
  useEffect(() => { if (short && !shortTold.current) { shortTold.current = true; trackAiPoints('short', 'chat'); } }, [short]);

  const run = (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    void action().catch((e) => { if (alive.current) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { inFlight.current = false; if (alive.current) setBusy(false); });
  };

  const ask = (wanted: string) => run(async () => {
    const start = homeNow(), project = getActiveId();
    /** The home as it is now, seen from the storey the question was asked on: that is the one the answer is about. */
    const asked = (): AiHome => { const now = homeNow(); return now.floorGeom[start.activeFloorId] ? { ...now, activeFloorId: start.activeFloorId } : now; };
    // Nowhere to put the answer: another project, the storey deleted, or the last free change was used meanwhile.
    const gone = () => getActiveId() !== project || !useDesign.getState().floorGeom[start.activeFloorId] || isLockedPlan(project);
    const describe = (home: AiHome) => {
      const geom = home.floorGeom[home.activeFloorId];
      const open = roomId && geom?.rooms.some((r) => r.id === roomId) ? roomLabels(geom).get(roomId) : undefined;
      const note = open ? `\nOPEN ROOM: the customer has only "${open}" open. "Here", "this room" and any wish without a room are about it; leave the other rooms alone unless the customer names them.` : '';
      const plain = describeHome(home, MAX_HOME_CHARS - note.length);
      const described = plain && plain + note;
      if (!described) throw new Error(t('This storey is too large for the assistant. Try it on a smaller plan.'));
      return { home: described, frame: homeFrame(home) };
    };
    const common = {
      capabilities: capabilityBrief(true), request: wanted, language: useLang.getState().lang, appVersion: APP_VERSION,
      // The last few turns, so "the first one" and "do it your way" mean something.
      history: lines.slice(-6).map((l) => ({
        who: l.who,
        text: `${l.undone ? '(The customer took this back.) ' : ''}${l.text.slice(0, l.choices?.length ? 130 : 200)}${l.choices?.length ? ` [${l.choices.join(' | ')}]` : ''}`.slice(0, 240),
      })),
    };
    const key = crypto.randomUUID();
    const body = { ...describe(start), ...common, idempotencyKey: key };
    setLines((all) => [...all, { who: 'you', text: wanted }]);
    setText('');
    // The keyboard goes, so the plan is in sight while it changes.
    if (isTouch()) field.current?.blur();

    let answer: Answer;
    try {
      answer = await aiJson<Answer>('/v1/ai/assistant', body, TIMEOUT_MS);
    } catch (e) {
      if (!alive.current) return;
      setLines((all) => [...all, { who: 'ai', text: e instanceof Error ? e.message : String(e), failed: true }]);
      void reload().catch(() => undefined);
      return;
    }
    const giveBack = () => aiJson('/v1/ai/assistant', { again: key, giveBack: true }).catch(() => undefined);
    if (answer.kind !== 'change') {
      if (alive.current) setLines((all) => [...all, { who: 'ai', text: answer.reply, choices: answer.choices }]);
      return;
    }
    if (!alive.current || gone()) { void giveBack(); return; }

    const allowPro = useProStore.getState().isPro;
    let parts: HomeAnswer[] = [answer];
    // Worked out again from the home as it is: it may be edited by hand in the meantime.
    const apply = (home: AiHome) => applyAnswers(home, parts, { allowPro });
    let out = apply(asked());
    let reply = answer.reply, choices = answer.choices;
    if (out.refused.length) {
      const again = await aiJson<Partial<Answer>>('/v1/ai/assistant', {
        ...describe(out.home), ...common, again: key, applied: out.changed, failed: out.refused.map((r) => `- ${r}`).join('\n').slice(0, 880),
      }, TIMEOUT_MS).catch(() => null);
      if (!alive.current || gone()) { void giveBack(); return; }
      if (again?.reply && again.kind !== 'none') {
        reply = again.reply;
        choices = again.choices ?? [];
        if (again.kind === 'change') { parts = [answer, { ops: again.ops ?? [], storeys: again.storeys ?? [] }]; out = apply(asked()); } else out.refused = [];
      }
    }
    // The answer was written before the app tried it: what did not work is never told as done.
    if (out.refused.length) reply = t(out.changed ? 'I changed what I could. This part did not work:' : 'That did not work here:');
    if (!out.changed) {
      void giveBack();
      setLines((all) => [...all, { who: 'ai', text: reply, choices, refused: out.refused }]);
      return;
    }

    const store = useDesign.getState(), before = homeNow();
    const keepWithPro = !allowPro && (!!out.needsPro || store.styleTry?.id === AI_TRY);
    stopAnimation.current();
    if (keepWithPro) void giveBack();
    const shown = out.home.activeFloorId, was = before.floorGeom[shown], is = out.home.floorGeom[shown];
    const size = (g: typeof is | undefined) => (g?.walls.length ? boundsOf(g.walls.flatMap((w) => [w.start, w.end])) : null);
    const fit = shown !== before.activeFloorId || JSON.stringify(size(was)) !== JSON.stringify(size(is));
    stopAnimation.current = playChange(before, out.home, () => {
      if (keepWithPro) store.tryHomeEdit(out.home, false); else store.applyHomeEdit(out.home);
      if (fit) store.requestFit();
    });
    setLines((all) => [
      ...all.map((l) => (keepWithPro ? { ...l, trying: undefined } : l)),
      { who: 'ai', text: reply, choices, refused: out.refused, ...(keepWithPro ? { trying: out.needsPro ?? 'storey' } : { step: newestStep() }) },
    ]);
  });

  const takeBack = (index: number) => {
    stopAnimation.current();
    if (lines[index].trying) { mine.current = true; useDesign.getState().endHomeStyle(false); } else useDesign.getState().undo();
    setLines((all) => all.map((l, i) => (i === index ? { ...l, undone: true, trying: undefined, step: undefined, choices: undefined } : l)));
  };
  const keep = (what: NeedsPro) => {
    if (keepWhatIsTried(what)) mine.current = true;
  };

  /** What Pro's points are worth here. */
  const more = points?.proBundle ? packWork(points.proBundle, points.features)?.edits : undefined;

  const wanted = text.trim();
  const ready = !!account && available && !busy && !short;
  const send = () => { if (ready && wanted.length >= 2) ask(wanted); };
  const ideas = roomId
    ? ['Furnish this room', 'Make this room cosier', 'A better layout for this room', 'New colours for this room']
    : empty
    ? ['A family house with three bedrooms', 'A small flat with one bedroom', 'An open-plan bungalow with a big kitchen']
    : ['Add a storey with bedrooms', 'New floors in the whole home', 'Show my home in another style', 'Make the living room cosier'];

  return (
    <aside className="sidebar right ai-bar" aria-label={t('AI assistant')}>
      <header className="ai-bar-head">
        <Sparkles className="icon" />
        <strong>{t('AI assistant')}</strong>
        <button className="ai-bar-side" onClick={flipAiSide} aria-label={t('Move to the other side')} data-tip={t('Move to the other side')}>{side === 'left' ? <PanelRight className="icon" /> : <PanelLeft className="icon" />}</button>
        {onMore && <button onClick={onMore} aria-label={t('More AI tools')} data-tip={t('More AI tools')}><WandSparkles className="icon" /></button>}
        <button onClick={onClose} aria-label={t('Close')}><X className="icon" /></button>
      </header>
      {tip && lines.length === 0 && !short && (
        <div className="ai-bar-tip">
          <Smartphone className="icon" />
          <span>{t('Turn your phone sideways to see more of your home while it changes.')}</span>
          <button aria-label={t('Got it')} onClick={() => { setTip(false); try { localStorage.setItem(TIP_KEY, '1'); } catch { /* shown again next time */ } }}><X className="icon" /></button>
        </div>
      )}
      <div className="ai-bar-log" role="log" aria-live="polite" ref={log}>
        {lines.length === 0 && !short && (
          <div className="ai-bar-hello">
            <p>{t('Say what you want in your own words. Your plan changes while you watch, and you can take everything back.')}</p>
          </div>
        )}
        {lines.map((line, i) => {
          const last = i === lines.length - 1;
          const canUndo = !line.undone && ((line.trying && trying) || (!!line.step && line.step === newest && !trying));
          return (
            <div key={i} className={`ai-bar-line ${line.who}${line.failed ? ' failed' : ''}`}>
              <p>{line.text}</p>
              {!!line.refused?.length && <ul>{line.refused.map((r, n) => <li key={n}>{r}</li>)}</ul>}
              {line.trying && trying && (
                <div className="ai-bar-try">
                  <span>{t(line.trying === 'style' ? 'This is a try: home styles stay with Pro.' : 'This is a try: extra storeys stay with Pro.')}</span>
                  <button className="btn primary" onClick={() => keep(line.trying!)}><Crown className="icon" /> {t('Keep it with Pro')}</button>
                </div>
              )}
              {canUndo && <button className="ai-bar-undo" disabled={busy} onClick={() => takeBack(i)}><Undo2 className="icon" /> {t('Undo this change')}</button>}
              {line.undone && <span className="ai-bar-undone">{t('Undone.')}</span>}
              {last && ready && line.choices?.map((c) => <button key={c} className="ai-bar-choice" onClick={() => ask(c)}>{c}</button>)}
            </div>
          );
        })}
        {!account ? (
          <div className="ai-bar-hello">
            <p>{t('Sign in to start. New accounts get {n} free changes.').replace('{n}', String(FREE_AI_CHANGES))}</p>
            <button className="btn primary" disabled={busy} onClick={() => { reopenAfterSignIn(true); run(signIn); }}>{t('Sign in with Google')}</button>
          </div>
        ) : ready && !lines.some((l) => l.who === 'you' && !l.before) && (
          <div className="ai-bar-hello">{ideas.map((idea) => <button key={idea} className="ai-bar-choice" onClick={() => ask(t(idea))}>{t(idea)}</button>)}</div>
        )}
        {busy && lines.length > 0 && <p role="status" className="ai-bar-busy"><i /><i /><i /><span>{t('Working on your plan…')}</span></p>}
        {account && points && !available && <p role="status">{t('The assistant is not available yet. Please check back soon.')}</p>}
        {short && !busy && (isPro
          ? <AiPointPacks points={points} busy={busy} run={run} onRefresh={reload} expanded source="chat" />
          : <AiProOffer points={points} title={t('Your free AI changes are used up')} />)}
        {error && <p className="ai-render-error" role="alert">{error}</p>}
      </div>
      {account && !(short && !isPro) && (
        <footer className="ai-bar-foot">
          <form onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea
              ref={field} value={text} maxLength={MAX_REQUEST_CHARS} rows={2} enterKeyHint="send" aria-label={t('What should change?')} placeholder={t('What should change?')}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            />
            <button type="submit" className="btn primary" disabled={!ready || wanted.length < 2} aria-label={t('Send')}><ArrowUp className="icon" /></button>
          </form>
          {left !== null && <p>{t(isPro ? 'AI changes left: {n}' : 'Free AI changes left: {n}').replace('{n}', left.toLocaleString())} · {t('Questions are free.')}</p>}
          {left === 1 && !isPro && !!more && <button type="button" className="ai-bar-more" onClick={() => requirePro('aiPlans')}><Crown className="icon" /> {t('With Pro you get {n} more.').replace('{n}', String(more))}</button>}
          <p className="ai-bar-privacy">{t('Your message and your home, as a list of rooms and furniture, go to our AI provider.')}</p>
        </footer>
      )}
    </aside>
  );
}
