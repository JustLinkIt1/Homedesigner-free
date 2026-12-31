/**
 * What the free design chat may spend. The Boss, 29 Dec 2026: a few free
 * messages per visitor, and never more than a fixed amount a day for everyone
 * ($3 at first, $15 since the evening of that day).
 *
 * The most a message can cost is booked BEFORE Claude is asked, in one SQL
 * statement that also checks both limits, so visitors arriving together cannot
 * push the day over its limit. The real cost replaces it afterwards.
 */
export const FREE_MESSAGES = 3;
export const DAILY_BUDGET_USD = 15;
/** Failed messages are free for the visitor, not for us: this many tries in all. */
export const MAX_TRIES = 8;

/** Sonnet 5.6, $ per token. The fixed instructions are cached between the messages of one visitor. */
export const CHAT_RATE = { input: 2e-6, cacheWrite: 2.5e-6, cacheRead: 0.1e-6, output: 10e-6 } as const;
/** A detailed three-storey house needs about 5,000. At 3,000 every detailed wish was cut off and failed. */
export const MAX_OUTPUT_TOKENS = 8000;
/** A plan that cannot be drawn, or that did not fit into the answer, is asked for once more. */
export const MAX_CALLS = 2;
/** Upper bound of one call's input; design-chat.ts caps every part of it in characters. */
export const MAX_INPUT_TOKENS = 17_000;
export const MAX_COST_USD = MAX_CALLS * (MAX_INPUT_TOKENS * CHAT_RATE.cacheWrite + MAX_OUTPUT_TOKENS * CHAT_RATE.output);

export interface ChatUsage {
  input: number; cacheWrite: number; cacheRead: number; output: number;
  /** A call was sent and its bill has not come back. */
  open?: boolean;
}
export const costOf = (u: ChatUsage): number =>
  u.input * CHAT_RATE.input + u.cacheWrite * CHAT_RATE.cacheWrite + u.cacheRead * CHAT_RATE.cacheRead + u.output * CHAT_RATE.output;
export const isVisitor = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

export type Booking = { ok: true; id: number; left: number } | { ok: false; reason: 'used_up' | 'busy_day' };

export async function book(db: D1Database, visitor: string, now: number): Promise<Booking> {
  const day = Math.floor(now / 86_400_000);
  const row = await db.prepare(
    `INSERT INTO design_chat (visitor, day, created_at, cost_usd)
     SELECT ?1, ?2, ?3, ?4
     WHERE (SELECT COUNT(*) FROM design_chat WHERE visitor = ?1 AND outcome <> 'failed') < ?5
       AND (SELECT COUNT(*) FROM design_chat WHERE visitor = ?1) < ?6
       AND (SELECT COALESCE(SUM(cost_usd), 0) FROM design_chat WHERE day = ?2) + ?4 <= ?7
     RETURNING id`,
  ).bind(visitor, day, now, MAX_COST_USD, FREE_MESSAGES, MAX_TRIES, DAILY_BUDGET_USD).first<{ id: number }>();
  const used = await db.prepare(
    "SELECT COUNT(*) AS tries, COALESCE(SUM(outcome <> 'failed'), 0) AS n FROM design_chat WHERE visitor = ?",
  ).bind(visitor).first<{ tries: number; n: number }>();
  const n = used?.n ?? 0;
  if (row) return { ok: true, id: row.id, left: Math.max(0, FREE_MESSAGES - n) };
  return { ok: false, reason: n >= FREE_MESSAGES || (used?.tries ?? 0) >= MAX_TRIES ? 'used_up' : 'busy_day' };
}

/** Puts the real cost in the place of the booked one. A row that never gets here
 *  keeps the full amount: that errs on the side of spending less. */
export async function settle(
  db: D1Database, id: number, outcome: 'ok' | 'failed', kind: string | null, usage: ChatUsage | null,
): Promise<void> {
  await db.prepare('UPDATE design_chat SET outcome = ?, kind = ?, cost_usd = COALESCE(?, cost_usd), input_tokens = ?, output_tokens = ? WHERE id = ?')
    .bind(outcome, kind, usage ? costOf(usage) : null, usage ? usage.input + usage.cacheWrite + usage.cacheRead : null, usage?.output ?? null, id).run();
}
