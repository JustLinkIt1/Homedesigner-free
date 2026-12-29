// The design chat's words to and from the server (workers/design-sync/src/design-chat.ts).
import { applyPlanOps, capabilityBrief, describePlan, type PlanOp } from '../lib/planChat';
import { installId } from '../lib/events';
import { randomUuid } from '../lib/randomUuid';
import { useDesign } from '../store/designStore';

const BASE = (import.meta.env.VITE_CLOUD_SYNC_URL ?? '').replace(/\/$/, '');
/** The server's own limits (design-chat.ts); longer text would be refused or left out. */
export const MAX_MESSAGE_CHARS = 500;
const MAX_STOREY_CHARS = 7000;
/** Two tries at 75 seconds each on the server, and a little for the way. */
const PATIENCE_MS = 160_000;

export interface Design { tool: 'design_home' | 'design_kitchen'; args: Record<string, unknown> }
export interface Turn { who: 'you' | 'ai'; text: string }
export type Answer =
  | { kind: 'home' | 'kitchen'; reply: string; plan: string; design: Design; notes: string[]; left: number }
  | { kind: 'change'; reply: string; ops: PlanOp[]; left: number }
  | { kind: 'answer'; reply: string; left: number }
  | { error: 'used_up' | 'busy_day' | 'failed' | 'slow_down' | 'off' | 'bad_request'; left?: number };

const storeyNow = () => {
  const { walls, rooms, openings, furniture } = useDesign.getState();
  return { walls, rooms, openings, furniture };
};

/** What may be placed: the free pieces and the floors, nothing else. */
export function placeable(brief = capabilityBrief()): string {
  const lines = brief.split('\n');
  const from = lines.findIndex((l) => l.startsWith('FURNITURE'));
  const to = lines.findIndex((l) => l.startsWith('FLOORS for rooms'));
  return [
    'ITEM TYPES:',
    ...lines.slice(from + 1, to).flatMap((line) => {
      const [group, types = ''] = line.split(': ');
      const free = types.split(',').filter((type) => type && !type.endsWith('*'));
      return free.length ? [`${group}: ${free.join(',')}`] : [];
    }),
    lines[to],
  ].join('\n');
}

/** Without storage every visit is a new visitor; the day's limit still holds. */
let passing: string | null = null;
const visitor = () => installId() ?? (passing ??= randomUuid());

export async function askDesigner(message: string, turns: Turn[], design: Design | null, onScreen: boolean, language: string): Promise<Answer> {
  let storey: string | null = null;
  if (onScreen) {
    const { floors, activeFloorId } = useDesign.getState();
    const name = floors.find((f) => f.id === activeFloorId)?.name ?? 'This storey';
    storey = describePlan(storeyNow(), name);
    if (storey.length > MAX_STOREY_CHARS) storey = describePlan(storeyNow(), name, { positions: false });
  }
  const response = await fetch(`${BASE}/v1/design-chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(PATIENCE_MS),
    body: JSON.stringify({ visitor: visitor(), message, turns, design, storey, capabilities: storey && placeable(), language }),
  });
  return await response.json() as Answer;
}

/** Moves the furniture as answered. Says what could not be done. */
export function applyChange(ops: PlanOp[]): { changed: boolean; notes: string[] } {
  const { plan, results } = applyPlanOps(storeyNow(), ops, { allowPro: false });
  const changed = results.some((r) => r.ok);
  if (changed) useDesign.getState().applyPlanEdit(plan);
  return { changed, notes: results.filter((r) => !r.ok).map((r) => r.message).slice(0, 3) };
}
