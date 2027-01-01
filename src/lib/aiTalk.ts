// What is said in the AI bar, and where the bar stands. Kept outside the bar
// (components/AiBar), so closing it, or going in and out of the Room planner,
// does not lose the conversation. Never saved: it is gone with the page.
import { useCallback } from 'react';
import { create } from 'zustand';
import type { NeedsPro } from './aiHome';

export interface Line {
  who: 'you' | 'ai';
  text: string;
  choices?: string[];
  /** What the app could not do of it, and why. */
  refused?: string[];
  /** The newest step of the undo list just after this change: while it is still the newest, this change can be taken back. */
  step?: unknown;
  /** Only to look at: Pro keeps it. */
  trying?: NeedsPro;
  undone?: boolean;
  failed?: boolean;
  /** Said before the editor: on our website or in ChatGPT. */
  before?: boolean;
}

interface Talk { of: string; lines: Line[]; reopen?: boolean }
const TALK_KEY = 'homedesigner.aiBar.talk';
const NONE: Line[] = [];
/** What was said in this tab: signing in with Google leaves the page and comes back. Steps to undo do not survive that. */
function kept(): Talk {
  try {
    const talk = JSON.parse(sessionStorage.getItem(TALK_KEY) ?? 'null') as Talk | null;
    if (talk && Array.isArray(talk.lines)) return talk;
  } catch { /* storage switched off */ }
  return { of: '', lines: [] };
}
/** `of`: the project the lines belong to. */
const useTalk = create<Talk>(kept);
useTalk.subscribe(({ of, lines, reopen }) => {
  try {
    sessionStorage.setItem(TALK_KEY, JSON.stringify({ of, reopen, lines: lines.slice(-20).map((l) => ({ ...l, step: undefined, trying: undefined })) }));
  } catch { /* full or switched off */ }
});
/** Opens the bar again after the way to Google and back. */
export const reopenAfterSignIn = (reopen: boolean): void => useTalk.setState({ reopen });
export const wantsReopen = (): boolean => !!useTalk.getState().reopen;
/** A conversation that began before the editor: in the chat on our website, or in ChatGPT. */
export const startAiTalk = (of: string, lines: Line[]): void => useTalk.setState({ of, lines });

const CHAT_KEY = 'homedesigner.chat.v1'; // chat/DesignChat.tsx
/** What was said in the website's chat in this tab. */
export function chatLines(): Line[] {
  try {
    const chat = JSON.parse(sessionStorage.getItem(CHAT_KEY) ?? 'null') as { lines?: { who: 'you' | 'ai'; text: string; problem?: string }[] } | null;
    return (chat?.lines ?? []).filter((l) => !l.problem && typeof l.text === 'string').slice(-8).map(({ who, text }) => ({ who, text, before: true }));
  } catch { return []; }
}
export function useAiTalk(of: string): [Line[], (next: (lines: Line[]) => Line[]) => void] {
  const lines = useTalk((s) => (s.of === of ? s.lines : NONE));
  const set = useCallback((next: (lines: Line[]) => Line[]) => useTalk.setState((s) => ({ ...s, of, lines: next(s.of === of ? s.lines : NONE) })), [of]);
  return [lines, set];
}

const SIDE_KEY = 'homedesigner.aiBar.side';
const stored = () => { try { return localStorage.getItem(SIDE_KEY) === 'right' ? 'right' : 'left'; } catch { return 'left'; } };
/** The bar stands on the left until the customer moves it. */
export const useAiSide = create<{ side: 'left' | 'right' }>(() => ({ side: stored() }));
export const flipAiSide = (): void => {
  const side = useAiSide.getState().side === 'left' ? 'right' : 'left';
  useAiSide.setState({ side });
  try { localStorage.setItem(SIDE_KEY, side); } catch { /* it stays for this visit */ }
};

/** Whose chat a home came from, by the `ref` in its link: the plugin sends chatgpt-plugin, claude or gemini (workers/chatgpt/widget/host.ts). */
export const assistantOf = (ref: string | null): string | null =>
  (/^chatgpt(-|$)/.test(ref ?? '') ? 'ChatGPT' : ref === 'claude' ? 'Claude' : ref === 'gemini' ? 'Gemini' : null);
