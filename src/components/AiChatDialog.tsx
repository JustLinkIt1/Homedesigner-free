import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquareText, Sparkles, Undo2 } from 'lucide-react';
import { playChange } from '../lib/playPlanChange';
import Modal from './Modal';
import AiPointPacks from './AiPointPacks';
import { aiJson, type PointsState } from '../lib/aiRender';
import { applyPlanOps, capabilityBrief, describePlan, type PlanOp } from '../lib/planChat';
import { APP_VERSION } from '../lib/appInfo';
import { useI18n, useLang } from '../lib/i18n';
import { useAuthStore } from '../store/authStore';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { trackAiPoints } from '../lib/events';

interface ChatResult { reply: string; ops: PlanOp[]; unmet: number; charged: number; balance: number }
interface Line {
  who: 'you' | 'ai';
  text: string;
  /** What the app did, and what it refused and why. */
  notes?: string[];
  /** This answer changed the plan: offer to take it back. */
  changed?: boolean;
}

/** The server allows this many characters of plan description (MAX_CHAT_PLAN_CHARS). */
const MAX_PLAN_CHARS = 7000;
const CHAT_TIMEOUT_MS = 70_000;

/**
 * "Ask AI to change the plan". The customer types what they want; the storey is
 * sent as text with the list of what the app can do; the answer comes back as
 * edit operations, which are applied here as one undo step. What the assistant
 * could not do is logged on the server for the team.
 */
export default function AiChatDialog({ onClose }: { onClose: () => void }) {
  const account = useAuthStore((state) => state.account);
  return <AiChatSession key={account?.subject ?? 'signed-out'} onClose={onClose} />;
}

function AiChatSession({ onClose }: { onClose: () => void }) {
  const t = useI18n();
  const account = useAuthStore((state) => state.account);
  const signIn = useAuthStore((state) => state.signIn);
  const isPro = useProStore((state) => state.isPro);
  const [points, setPoints] = useState<PointsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  /** The dialog steps aside after an edit so the change can be seen happening. */
  const [peek, setPeek] = useState(false);
  const stopAnimation = useRef<() => void>(() => undefined);
  const inFlight = useRef(false);
  const alive = useRef(true);
  const end = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    const next = await aiJson<PointsState>('/v1/points');
    if (alive.current) setPoints(next);
  }, []);
  useEffect(() => {
    alive.current = true;
    if (account) void reload().catch((e) => { if (alive.current) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive.current = false; stopAnimation.current(); };
  }, [account, reload]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lines, busy]);

  const run = (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    void action().catch((e) => {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
      if (account && alive.current) void reload().catch(() => undefined);
    }).finally(() => {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    });
  };

  const cost = points?.features.plan_chat?.points;
  const enough = cost !== undefined && (points?.balance ?? 0) >= cost;
  const available = points?.available?.plan_chat === true;
  // ai_points short:chat: decided once per opening, when the points first load.
  const shortChecked = useRef(false);
  useEffect(() => {
    if (shortChecked.current || !points) return;
    shortChecked.current = true;
    if (available && cost !== undefined && !enough) trackAiPoints('short', 'chat');
  }, [points, available, cost, enough]);
  const wanted = text.trim();

  const ask = () => run(async () => {
    // Settled: the assistant works on the home, not on a Home style that is only being tried.
    const design = useDesign.getState().settledDesign();
    const plan = { walls: design.walls, rooms: design.rooms, openings: design.openings, furniture: design.furniture };
    const storey = design.floors?.find((f) => f.id === design.activeFloorId)?.name ?? 'This storey';
    // A big furnished storey is sent without furniture positions rather than refused.
    let described = describePlan(plan, storey);
    if (described.length > MAX_PLAN_CHARS) described = describePlan(plan, storey, { positions: false });
    if (described.length > MAX_PLAN_CHARS) throw new Error(t('This storey is too large for the assistant. Try it on a smaller plan.'));
    // The last few turns, so "do it your way" means something to the assistant.
    const history = lines.slice(-6).map(({ who, text: said }) => ({ who, text: said.slice(0, 240) }));
    setLines((current) => [...current, { who: 'you', text: wanted }]);
    setText('');
    let result: ChatResult;
    try {
      result = await aiJson<ChatResult>('/v1/ai/plan-chat', {
        plan: described, capabilities: capabilityBrief(), request: wanted, history,
        language: useLang.getState().lang, appVersion: APP_VERSION, idempotencyKey: crypto.randomUUID(),
      }, CHAT_TIMEOUT_MS);
    } catch (e) {
      // A refusal comes back as a refunded error whose message is the assistant's own reply.
      if (alive.current) setLines((current) => [...current, { who: 'ai', text: e instanceof Error ? e.message : String(e) }]);
      if (alive.current) void reload().catch(() => undefined);
      return;
    }
    if (!alive.current) return;
    setPoints((current) => (current ? { ...current, balance: result.balance } : current));
    // The plan may have been edited by hand while the answer was on its way: apply to what is there now.
    const now = useDesign.getState().settledDesign();
    const live = { walls: now.walls, rooms: now.rooms, openings: now.openings, furniture: now.furniture };
    const outcome = applyPlanOps(live, Array.isArray(result.ops) ? result.ops : [], { allowPro: isPro });
    const changed = outcome.results.some((r) => r.ok);
    if (changed) {
      useDesign.getState().applyPlanEdit(outcome.plan);
      const after = useDesign.getState().furniture;
      setPeek(true);
      stopAnimation.current();
      stopAnimation.current = playChange(live.furniture, after, () => undefined);
    }
    setLines((current) => [...current, {
      who: 'ai', text: result.reply, changed,
      notes: outcome.results.map((r) => (r.ok ? `✓ ${r.message}` : `✗ ${r.message}`)),
    }]);
  });

  const undo = (index: number) => {
    stopAnimation.current();
    useDesign.getState().undo();
    setLines((current) => current.map((line, i) => (i === index ? { ...line, changed: false, notes: [...(line.notes ?? []), t('Undone.')] } : line)));
  };

  const last = lines[lines.length - 1];
  if (peek && last?.who === 'ai') {
    return (
      <div className="ai-chat-peek" role="status" aria-live="polite" style={{
        position: 'fixed', left: '50%', transform: 'translateX(-50%)',
        zIndex: 60, width: 'min(560px, calc(100vw - 24px))', padding: '10px 12px', borderRadius: 14,
        background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', boxShadow: '0 8px 28px rgba(0,0,0,.35)',
        display: 'flex', flexDirection: 'column', gap: 8,
      }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <MessageSquareText className="icon" style={{ flex: 'none', marginTop: 2 }} />
          <span style={{ fontSize: 14, lineHeight: 1.35, maxHeight: '30vh', overflowY: 'auto' }}>{last.text}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {last.changed && (
            <button className="btn" onClick={() => undo(lines.length - 1)}><Undo2 className="icon" /> {t('Undo this change')}</button>
          )}
          <button className="btn primary" onClick={() => { stopAnimation.current(); setPeek(false); }}>{t('Back to chat')}</button>
        </div>
      </div>
    );
  }

  return (
    <Modal open onClose={onClose} className="ai-design-dialog ai-chat-dialog" labelledBy="ai-chat-title">
      <div className="modal-head" id="ai-chat-title" tabIndex={-1} data-autofocus><MessageSquareText className="icon" /> {t('Ask AI to change the plan')}</div>
      <div className="modal-body ai-design-body">
        {!account ? (
          <>
            <p>{t('Say what you want changed and the assistant edits this floor for you. Sign in to start; new accounts get free AI points to try it.')}</p>
            <button className="btn primary" disabled={busy} onClick={() => run(signIn)}>{t('Sign in with Google')}</button>
          </>
        ) : (
          <>
            {points && <p className="ai-balance"><Sparkles className="icon" /> {t('AI points')}: <strong>{points.balance.toLocaleString()}</strong></p>}
            {points && !available && <p role="status">{t('The assistant is not available yet. Please check back soon.')}</p>}
            <section className="ai-tool-card ai-premium-card">
              {lines.length === 0 && (
                <p className="ai-fineprint">{t('For example: "Furnish the bedroom", "Arrange the living room around the TV", "Make the kitchen one metre wider".')}</p>
              )}
              <div role="log" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '42vh', overflowY: 'auto' }}>
                {lines.map((line, index) => (
                  <div key={index} style={{ alignSelf: line.who === 'you' ? 'flex-end' : 'flex-start', maxWidth: '92%' }}>
                    <div className={line.who === 'you' ? 'btn primary' : 'btn'} style={{ whiteSpace: 'normal', height: 'auto', textAlign: 'left', padding: '8px 12px', cursor: 'default' }}>
                      {line.text}
                    </div>
                    {line.notes && line.notes.length > 0 && (
                      <ul className="ai-fineprint" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                        {line.notes.map((note, i) => <li key={i}>{note}</li>)}
                      </ul>
                    )}
                    {line.changed && index === lines.length - 1 && (
                      <button className="btn" style={{ marginTop: 4 }} disabled={busy} onClick={() => undo(index)}>
                        <Undo2 className="icon" /> {t('Undo this change')}
                      </button>
                    )}
                  </div>
                ))}
                {busy && <p role="status" className="ai-fineprint">{t('Working on your plan…')}</p>}
                <div ref={end} />
              </div>
              <label className="ai-plan-field">
                <span>{t('What should change?')}</span>
                <textarea
                  className="ai-preference" value={text} maxLength={300} rows={2} disabled={busy}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && wanted.length >= 3 && available && enough) { event.preventDefault(); ask(); }
                  }}
                />
              </label>
              <div className="ai-tool-actions">
                <button className="btn primary" disabled={busy || !available || !enough || wanted.length < 3} onClick={ask}>
                  {t('Send')} · {cost ?? '—'} {t('points')}
                </button>
              </div>
              <p className="ai-fineprint">{t('This floor, as a list of rooms and furniture, and your message are sent to our AI provider. If it cannot do what you ask, you are not charged and the request is passed to our team without your name.')}</p>
            </section>
            <AiPointPacks points={points} busy={busy} run={run} onRefresh={reload} source="chat" />
          </>
        )}
        {error && <p className="ai-render-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
