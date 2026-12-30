// The one place that looks the Pro plans up at Google Play (1.23.17, Android).
//
// Until 1.23.16 they were looked up once, as the app started. When that failed,
// or was over 30 minutes old, nothing tried again until the buyer tapped Buy,
// and the tap then had about 8 s: all three lookup misses among the first six
// buyers on 1.23.13+ ended there, 3.5 to 14 minutes after a first start. Now
// the plans are looked up when the Pro screen opens, again while it stays open
// for any that failed, and a Buy tap waits for that instead of starting over.
//
// Each plan is looked up on its own: one that hangs does not hold the others up.
// Only this class replaces the Play connection (deps.reconnect), one at a time,
// after a failed lookup, and never under one that has just begun.
import type { StoreAnswer } from './buyWait';
import type { PlayProduct } from './playBilling';

/** How long one lookup may take. */
export const LOADER_LOOKUP_MS = 12_000;
/** A lookup running longer than this no longer keeps the connection from being replaced. */
export const LOADER_SETTLED_MS = 4_000;
/** Pauses before each new try while the Pro screen is open; the last repeats. */
export const LOADER_OPEN_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000];
/** The same while a Buy tap waits. */
export const LOADER_TAP_DELAYS_MS: readonly number[] = [500, 1_500, 2_000];
/** No new try starts later than this after the Pro screen opened (a waiting tap excepted). */
export const LOADER_OPEN_MS = 60_000;
/** Under the plugin's own 30 minutes, so what is fresh here is still kept there. */
export const LOADER_FRESH_MS = 29 * 60_000;
/** Opening the Pro screen again this soon does not ask Play again. */
export const LOADER_RECENT_MS = 60_000;
/** The longest a Buy tap waits for its plan. */
export const TAP_WAIT_MS = 15_000;

/** What a Buy tap found: its plan's details at hand, a lookup under way (or due again), or neither. */
export type BuyReadiness = 'cached' | 'loading' | 'none';

export interface LoaderDeps<Id extends string> {
  ids: readonly Id[];
  /** Null: Play answered, and does not sell it here. Rejects when the lookup failed. */
  lookup: (id: Id) => Promise<PlayProduct | null>;
  reconnect: () => Promise<unknown>;
  /** A failure that another try can clear. */
  retryable: (err: unknown) => boolean;
  offline: () => boolean;
  /** Something else is on the connection now (reading what the buyer owns). */
  inUse: () => boolean;
}

/** `failures`: lookups of this plan that failed while the tap waited, and the last one's error. */
export interface Waited { product: PlayProduct | null; failures: number; lastError: unknown }
/** What `waitFor` rejects with: the error to show and how many lookups failed. */
export class WaitError extends Error {
  readonly reason: unknown;
  readonly failures: number;
  constructor(reason: unknown, failures: number) {
    super('The plan could not be loaded');
    this.reason = reason;
    this.failures = failures;
  }
}

interface Slot { product: PlayProduct | null; answeredAt: number | null; failed: unknown }
interface Waiter<Id> { id: Id; failures: number; lastError: unknown; resolve: (w: Waited) => void; reject: (e: WaitError) => void; onWaiting?: () => void }

const timedOut = (): Error => Object.assign(new Error('Timed out loading the Google Play product.'), { code: 'STORE_TIMEOUT' });

export class PlayPlanLoader<Id extends string> {
  private readonly deps: LoaderDeps<Id>;
  private readonly slots = new Map<Id, Slot>();
  private readonly waiters = new Set<Waiter<Id>>();
  /** The plans being looked up now, and since when. */
  private readonly running = new Map<Id, number>();
  private readonly work = new Set<Promise<void>>();
  private linking: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private openRounds = 0;
  private openUntil = 0;
  private listener: (() => void) | null = null;
  private held = false;

  constructor(deps: LoaderDeps<Id>) {
    this.deps = deps;
    for (const id of deps.ids) this.slots.set(id, { product: null, answeredAt: null, failed: null });
  }

  private slot(id: Id): Slot { return this.slots.get(id)!; }
  private age(id: Id): number { const at = this.slot(id).answeredAt; return at === null ? Infinity : Date.now() - at; }
  private fresh(id: Id): boolean { return this.slot(id).product !== null && this.age(id) < LOADER_FRESH_MS; }

  /** The last known answer for each plan, in order. A failed lookup never takes
   * one away; only Play saying "not sold here" does. */
  products(): (PlayProduct | null)[] { return this.deps.ids.map((id) => this.slot(id).product); }

  /** Look up what was not answered in the last minute, once, and wait for it. Never rejects. */
  async load(): Promise<void> {
    await Promise.all(this.work);
    const due = this.deps.ids.filter((id) => this.age(id) >= LOADER_RECENT_MS);
    if (due.length > 0) await this.start(due);
  }

  /** The Pro screen is open: ask Play now, and keep asking for what failed. */
  open(changed: () => void): void {
    this.listener = changed;
    this.openUntil = Date.now() + LOADER_OPEN_MS;
    this.openRounds = 0;
    if (this.products().some(Boolean)) this.tell();
    const due = this.deps.ids.filter((id) => this.age(id) >= LOADER_RECENT_MS && !this.running.has(id));
    if (due.length > 0) void this.start(due);
  }

  /** The Pro screen closed: no more tries, and no sheet for a tap still waiting. */
  close(closed: unknown): void {
    this.listener = null;
    this.openUntil = 0;
    this.stopTimer();
    for (const waiter of [...this.waiters]) this.giveUp(waiter, closed);
  }

  /** The phone is online again. */
  online(): void { if (this.wanted().length > 0 && this.demand()) this.now(); }

  readiness(id: Id): BuyReadiness {
    if (this.fresh(id)) return 'cached';
    return this.running.has(id) || (this.timer !== null && this.canClear(id)) ? 'loading' : 'none';
  }

  /** The plan a Buy tap wants: at once when its details are fresh, else from the
   * running lookup or a new one, for at most `ms`. `onWaiting` when it has to wait. */
  waitFor(id: Id, onWaiting?: () => void, ms = TAP_WAIT_MS): Promise<Waited> {
    if (this.fresh(id)) return Promise.resolve({ product: this.slot(id).product, failures: 0, lastError: null });
    return new Promise<Waited>((resolve, reject) => {
      const limit = setTimeout(() => this.giveUp(waiter, waiter.lastError ?? timedOut()), ms);
      const waiter: Waiter<Id> = {
        id, failures: 0, lastError: null,
        resolve: (w) => { clearTimeout(limit); resolve(w); },
        reject: (e) => { clearTimeout(limit); reject(e); },
      };
      this.waiters.add(waiter);
      try { onWaiting?.(); } catch { /* UI feedback only */ }
      if (!this.running.has(id)) this.now(id);
    });
  }

  /** Is Play there again? Asks it about this plan even when its details are still
   * fresh (or waits for the lookup that is running). Never rejects. */
  async ask(id: Id): Promise<StoreAnswer> {
    if (this.running.has(id)) await Promise.all(this.work); else await this.start([...new Set([...this.wanted(), id])]);
    const { product, failed } = this.slot(id);
    if (failed !== null) return this.deps.retryable(failed) ? 'no' : 'stop';
    return product ? 'yes' : 'stop';
  }

  /** Replace the connection, or wait for that when it is already happening. Never
   * rejects: the next call on it says what failed. A buy tap whose sheet did not
   * open calls this at once; the lookups of other plans can wait for it. */
  reconnect(): Promise<void> {
    const settled = (): void => { this.linking = null; };
    this.linking ??= Promise.resolve().then(() => this.deps.reconnect()).then(settled, settled);
    return this.linking;
  }

  /** No new tries while the purchase call has the connection. */
  hold(on: boolean): void {
    this.held = on;
    if (on) this.stopTimer(); else this.schedule();
  }

  private canClear(id: Id): boolean { const { failed } = this.slot(id); return failed !== null && this.deps.retryable(failed); }
  private wanted(): Id[] { return this.deps.ids.filter((id) => this.canClear(id) && !this.running.has(id)); }
  private mayReconnect(): boolean {
    return !this.deps.inUse() && [...this.running.values()].every((since) => Date.now() - since >= LOADER_SETTLED_MS);
  }
  private tell(): void { try { this.listener?.(); } catch { /* the screen's own business */ } }
  private demand(): boolean { return this.waiters.size > 0 || Date.now() < this.openUntil; }
  private stopTimer(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }

  /** Start without waiting for the pause: what failed before, and `id`. */
  private now(id?: Id): void {
    const failed = this.wanted();
    void this.start(id === undefined || failed.includes(id) ? failed : [...failed, id]);
  }

  /** Look these up now, on a new connection when one of them failed on this one. */
  private start(ids: readonly Id[]): Promise<void> {
    this.stopTimer();
    const link = ids.some((id) => this.canClear(id)) && this.mayReconnect();
    for (const id of ids) this.running.set(id, Date.now());
    const round = (async (): Promise<void> => {
      if (link || this.linking) await this.reconnect();
      await Promise.all(ids.map((id) => this.lookup(id)));
    })().finally(() => { this.work.delete(round); });
    this.work.add(round);
    return round;
  }

  private lookup(id: Id): Promise<void> {
    this.running.set(id, Date.now());
    return new Promise<void>((done) => {
      let late = false;
      const limit = setTimeout(() => { late = true; this.failed(id, timedOut()); done(); }, LOADER_LOOKUP_MS);
      // An answer that comes after its time is still an answer; an error then is not news.
      Promise.resolve().then(() => this.deps.lookup(id)).then((product) => {
        clearTimeout(limit);
        if (!late) this.running.delete(id);
        this.answered(id, product);
        done();
      }, (error: unknown) => {
        clearTimeout(limit);
        if (!late) this.failed(id, error);
        done();
      });
    });
  }

  private answered(id: Id, product: PlayProduct | null): void {
    const sold = product?.priceString ? product : null;
    this.slots.set(id, { product: sold, answeredAt: Date.now(), failed: null });
    for (const waiter of [...this.waiters]) {
      if (waiter.id !== id) continue;
      this.waiters.delete(waiter);
      waiter.resolve({ product: sold, failures: waiter.failures, lastError: waiter.lastError });
    }
    this.tell();
  }

  private failed(id: Id, error: unknown): void {
    this.slot(id).failed = error;
    this.running.delete(id);
    // A pause set before the tap may be a long one: the tap gets its own.
    if ([...this.waiters].some((waiter) => waiter.id === id)) this.stopTimer();
    for (const waiter of [...this.waiters]) {
      if (waiter.id !== id) continue;
      waiter.failures += 1;
      waiter.lastError = error;
      // Offline has its own way out: the message, and the checkout that opens when the line is back.
      if (!this.deps.retryable(error) || this.deps.offline()) this.giveUp(waiter, error);
    }
    this.schedule();
  }

  private giveUp(waiter: Waiter<Id>, reason: unknown): void {
    if (!this.waiters.delete(waiter)) return;
    waiter.reject(new WaitError(reason, waiter.failures));
  }

  /** Another try when something failed that one can clear, and somebody wants it. */
  private schedule(): void {
    if (this.timer || this.held || !this.demand() || this.wanted().length === 0) return;
    const taps = [...this.waiters].map((w) => w.failures);
    const [delays, n] = taps.length > 0
      ? [LOADER_TAP_DELAYS_MS, Math.max(0, Math.min(...taps) - 1)]
      : [LOADER_OPEN_DELAYS_MS, this.openRounds++];
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.demand() && !this.held) this.now();
    }, delays[Math.min(n, delays.length - 1)]);
  }
}
