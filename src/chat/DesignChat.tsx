// Say what you want, see it in 3D next to the words (the Boss, 29 Dec 2026: "the
// way this works is way more like how the web app AI mode should work"). The
// window on the right is the one from the ChatGPT plugin; the answers come from
// our own server (workers/design-sync/src/design-chat.ts), three for free.
// Everything can be tried here. To save or export, people go to the app with
// their design, where the app's own rules apply. English only until it goes public.
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { trackEvent } from '../lib/events';
import { projectSaving, useDesign } from '../store/designStore';
import { drive, showPlan } from '../../workers/chatgpt/widget/host';
import type { Opened } from '../../workers/chatgpt/widget/Window';
import { applyChange, askDesigner, MAX_MESSAGE_CHARS, type Design, type Turn } from './chatApi';
import './chat.css';

const loadWindow = () => import('../../workers/chatgpt/widget/Window');
const Window = lazy(loadWindow);

// What is made here never replaces the project someone keeps in the app.
projectSaving.on = false;

const KEPT = 'homedesigner.chat.v1';
/** A first message typed on another page of ours. */
const FIRST = 'homedesigner.chat.first';
const APP = `${location.origin}${location.pathname}`;
const IDEAS = [
  'A bright 3-bedroom bungalow, about 110 m², with an open kitchen',
  'A 45 m² flat for two with a home office corner',
  'A two-storey family house with 4 bedrooms and 2 bathrooms',
  'A kitchen with an island, 4 by 5 m, sage green fronts and an oak worktop',
];

interface Line {
  who: 'you' | 'ai';
  text: string;
  notes?: string[];
  /** The design this answer drew, so that an earlier one can be shown again. */
  drawn?: { packed: string; original: string; design: Design };
  /** No answer: shown apart, and left out of what the designer is told. */
  problem?: 'used_up' | 'busy_day' | 'failed' | 'slow_down' | 'off';
}
interface Kept { lines: Line[]; shown: number | null; packed: string | null; left: number | null }
const NOTHING: Kept = { lines: [], shown: null, packed: null, left: null };

function read(): Kept {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null;
    if (kept && Array.isArray(kept.lines)) return { ...NOTHING, ...kept };
  } catch { /* storage switched off */ }
  return NOTHING;
}
const write = (kept: Kept) => { try { sessionStorage.setItem(KEPT, JSON.stringify(kept)); } catch { /* full or switched off */ } };

/** What the kitchen controls in the window changed since the last message. */
const byHand = { current: [] as string[] };
// Before the first render, so that the window never takes this page for a conversation.
drive({
  open: (url) => { trackEvent('design_chat', url.includes('do=export') ? 'export' : 'to_app'); location.assign(url); },
  tell: (what) => { byHand.current = [...byHand.current, what].slice(-3); },
}, { packed: read().packed, mode: 'page', app: `${APP}?ref=web-chat` });

const PROBLEMS: Record<NonNullable<Line['problem']>, string> = {
  used_up: 'That was your last free message. The design is yours to keep working on: take it to the app and change every wall, colour and piece of furniture by hand.',
  busy_day: 'The designer has answered a lot of people today and is back tomorrow. In the app you can draw, import or start from a template right now.',
  failed: 'That did not work, and it did not count as one of your messages. Please try again.',
  off: 'The design chat is not open yet. In the app you can draw, import or start from a template right now.',
  slow_down: 'That was a little fast. Please wait a minute and try again.',
};

export default function DesignChat() {
  const [kept, setKept] = useState(read);
  const { lines, shown, left } = kept;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const opened = useRef<Opened | null>(null);
  const now = useRef(kept);
  const end = useRef<HTMLDivElement>(null);
  const change = useCallback((patch: Partial<Kept>) => { now.current = { ...now.current, ...patch }; write(now.current); setKept(now.current); }, []);

  useEffect(() => {
    document.title = 'Design a home by chatting · HomeDesigner';
    trackEvent('design_chat', 'open', { once: 'detail' });
  }, []);

  // A reload loses nothing: the design as it stands now, hand changes included.
  useEffect(() => {
    let timer = 0;
    const stop = useDesign.subscribe((state, before) => {
      if (state.floorGeom === before.floorGeom) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const at = opened.current, was = now.current.shown;
        if (at) void loadWindow().then(({ packNow }) => packNow(at)).then((packed) => {
          // Another design may have come up while this one was being packed.
          if (opened.current === at && now.current.shown === was) { now.current = { ...now.current, packed }; write(now.current); }
        });
      }, 600);
    });
    return () => { stop(); clearTimeout(timer); };
  }, []);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lines, busy]);
  useEffect(() => {
    if (!busy) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(timer);
  }, [busy]);

  const onOpened = useCallback((o: Opened) => { opened.current = o; }, []);
  const put = (line: Line) => change({ lines: [...now.current.lines, line].slice(-40) });

  const send = useCallback(async (raw: string) => {
    const message = raw.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!message || busy) return;
    const before = now.current.lines;
    const turns: Turn[] = before.filter((l) => !l.problem).map(({ who, text: said }) => ({ who, text: said }));
    if (byHand.current.length) turns.push({ who: 'you', text: `(changed by hand: ${byHand.current.join('; ')})` });
    const design = now.current.shown === null ? null : before[now.current.shown]?.drawn?.design ?? null;
    put({ who: 'you', text: message });
    setText(''); setBusy(true);
    trackEvent('design_chat', 'sent');
    if (!design) void loadWindow(); // fetch the 3D view while the plan is being drawn
    const answer = await askDesigner(message, turns, design, design !== null, navigator.language.slice(0, 2)).catch(() => ({ error: 'failed' as const, left: undefined }));
    setBusy(false);
    if ('error' in answer) {
      const problem = answer.error === 'used_up' || answer.error === 'busy_day' || answer.error === 'slow_down' || answer.error === 'off' ? answer.error : 'failed';
      if (problem !== 'off') trackEvent('design_chat', problem);
      put({ who: 'ai', text: PROBLEMS[problem], problem });
      change({ left: problem === 'used_up' ? 0 : answer.left ?? now.current.left });
      if (problem === 'failed' || problem === 'slow_down') setText(message);
      return;
    }
    trackEvent('design_chat', answer.kind);
    change({ left: answer.left });
    if (answer.kind === 'answer') { put({ who: 'ai', text: answer.reply }); return; }
    if (answer.kind === 'change') {
      const { changed, notes } = applyChange(answer.ops);
      put({ who: 'ai', text: changed ? answer.reply : 'I could not fit that in, so nothing has changed.', notes });
      return;
    }
    byHand.current = [];
    const { shown: was, packed } = now.current;
    const at = opened.current, replaced = was === null ? undefined : now.current.lines[was].drawn;
    const { floorGeom } = useDesign.getState();
    const fresh = at && replaced
      ? await import('./carryOver').then((m) => m.carryOver(replaced.original, at.floors.map((f) => floorGeom[f.id]), answer.plan))
      : { packed: answer.plan, lost: false };
    // The design it replaces keeps what was changed by hand, for "Show this one".
    const all = now.current.lines.map((l, i) => (i === was && l.drawn && packed ? { ...l, drawn: { ...l.drawn, packed } } : l));
    // What the drawing had to leave out is said once, not after every change.
    const said = new Set(all.flatMap((l) => l.notes ?? []));
    const notes = [...answer.notes.filter((note) => !said.has(note)), ...(fresh.lost ? ['The furniture was placed afresh, so what you had changed yourself is only in the earlier design. “Show this one again” brings it back.'] : [])];
    const next = [...all, { who: 'ai' as const, text: answer.reply, notes, drawn: { packed: fresh.packed, original: answer.plan, design: answer.design } }];
    change({ lines: next, shown: next.length - 1, packed: fresh.packed });
    showPlan(fresh.packed);
  }, [busy, change]); // eslint-disable-line react-hooks/exhaustive-deps

  const showAgain = (i: number) => {
    const { shown: was, packed, lines: all } = now.current;
    const line = all[i];
    if (!line.drawn) return;
    byHand.current = [];
    change({
      lines: all.map((l, k) => (k === was && l.drawn && packed ? { ...l, drawn: { ...l.drawn, packed } } : l)),
      shown: i, packed: line.drawn.packed,
    });
    showPlan(line.drawn.packed);
  };

  // Started on another page of ours: the first message is already written.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try {
      const first = sessionStorage.getItem(FIRST);
      sessionStorage.removeItem(FIRST);
      if (first && now.current.lines.length === 0) void send(first);
    } catch { /* storage switched off */ }
  }, [send]);

  const done = left === 0;
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text); };
  const toApp = () => {
    if (opened.current) { void loadWindow().then(({ goToApp }) => goToApp(opened.current!, false)); return; }
    trackEvent('design_chat', 'to_app');
    location.assign(`${APP}?ref=web-chat`);
  };
  const form = done ? (
    <button type="button" className="dc-go" onClick={toApp}>{shown === null ? 'Open HomeDesigner' : 'Keep working on it in HomeDesigner'}</button>
  ) : (
    <form className="dc-form" onSubmit={submit}>
      <textarea
        aria-label="What would you like to design?" rows={2} maxLength={MAX_MESSAGE_CHARS} value={text} autoFocus={lines.length === 0}
        placeholder={lines.length ? 'Ask for a change…' : 'Describe a home or a kitchen…'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }}
      />
      <button type="submit" disabled={busy || !text.trim()}>{lines.length ? 'Send' : 'Design it'}</button>
    </form>
  );
  const small = (
    <p className="dc-small">
      {left !== null && left > 0 && <strong>{left === 1 ? '1 free message left' : `${left} free messages left`} · </strong>}
      Answers come from an AI and can be wrong. <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a>
    </p>
  );

  if (lines.length === 0) {
    return (
      <main className="dc dc-start">
        <div className="dc-hello">
          <h1>What would you like to design?</h1>
          <p>Say it in your own words. You get a furnished plan in 3D that you can walk through and change.</p>
          {form}
          <ul className="dc-ideas">
            {IDEAS.map((idea) => <li key={idea}><button type="button" onClick={() => void send(idea)}>{idea}</button></li>)}
          </ul>
          {small}
        </div>
      </main>
    );
  }
  return (
    <main className={`dc dc-split${shown === null ? ' empty' : ''}`}>
      <section className="dc-view" aria-label="Your design">
        {shown === null ? <div className="dc-blank" aria-hidden="true" /> : <Suspense fallback={<div className="dc-blank" />}><Window onOpened={onOpened} /></Suspense>}
      </section>
      <section className="dc-talk" aria-label="Chat">
        <div className="dc-lines" role="log">
          {lines.map((line, i) => (
            <div key={i} className={`dc-line ${line.who}${line.problem ? ' problem' : ''}`}>
              <p>{line.text}</p>
              {line.notes?.map((note) => <p key={note} className="dc-note">{note}</p>)}
              {line.drawn && i !== shown && <button type="button" onClick={() => showAgain(i)}>Show this one again</button>}
            </div>
          ))}
          {busy && <p className="dc-busy" role="status"><span className="dc-dots" aria-hidden="true"><i /><i /><i /></span>{slow ? 'Still working on it…' : 'Working on it. This usually takes about ten seconds.'}</p>}
          <div ref={end} />
        </div>
        {form}
        {small}
      </section>
    </main>
  );
}
