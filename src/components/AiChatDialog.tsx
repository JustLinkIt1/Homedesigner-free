import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquareText, Sparkles, Undo2 } from 'lucide-react';
import Modal from './Modal';
import AiPointPacks from './AiPointPacks';
import { aiJson, type PointsState } from '../lib/aiRender';
import { applyPlanOps, capabilityBrief, describePlan, type PlanOp } from '../lib/planChat';
import { APP_VERSION } from '../lib/appInfo';
import { useI18n, useLang } from '../lib/i18n';
import { useAuthStore } from '../store/authStore';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';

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
const MAX_PLAN_CHARS = 5200;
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
    return () => { alive.current = false; };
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
  const wanted = text.trim();

  const ask = () => run(async () => {
    const design = useDesign.getState();
    const plan = { walls: design.walls, rooms: design.rooms, openings: design.openings, furniture: design.furniture };
    const storey = design.floors.find((f) => f.id === design.activeFloorId)?.name ?? 'This storey';
    const described = describePlan(plan, storey);
    if (described.length > MAX_PLAN_CHARS) throw new Error(t('This storey is too large for the assistant. Try it on a smaller plan.'));
    setLines((current) => [...current, { who: 'you', text: wanted }]);
    setText('');
    let result: ChatResult;
    try {
      result = await aiJson<ChatResult>('/v1/ai/plan-chat', {
        plan: described, capabilities: capabilityBrief(), request: wanted,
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
    const now = useDesign.getState();
    const live = { walls: now.walls, rooms: now.rooms, openings: now.openings, furniture: now.furniture };
    const outcome = applyPlanOps(live, Array.isArray(result.ops) ? result.ops : [], { allowPro: isPro });
    const changed = outcome.results.some((r) => r.ok);
    if (changed) now.applyPlanEdit(outcome.plan);
    setLines((current) => [...current, {
      who: 'ai', text: result.reply, changed,
      notes: outcome.results.map((r) => (r.ok ? `✓ ${r.message}` : `✗ ${r.message}`)),
    }]);
  });

  const undo = (index: number) => {
    useDesign.getState().undo();
    setLines((current) => current.map((line, i) => (i === index ? { ...line, changed: false, notes: [...(line.notes ?? []), t('Undone.')] } : line)));
  };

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
                <p className="ai-fineprint">{t('For example: "Make the kitchen one metre wider", "Add a window on the north wall of the bedroom", "Put a sofa and a coffee table in the living room".')}</p>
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
            <AiPointPacks points={points} busy={busy} run={run} onRefresh={reload} />
          </>
        )}
        {error && <p className="ai-render-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
