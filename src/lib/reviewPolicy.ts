// When to ask Google Play for its in-app review card.
//
// No imports on purpose: everything here is plain data in, plain data out, so
// tests/review-policy.mjs can run it without a browser, a store or Capacitor.
// The platform, the clock, storage and the native call are handed in by
// src/lib/appReview.ts.
//
// Play decides whether the card is actually shown and never says which way it
// went, so nothing here may assume it was seen, and the app must not put any
// question of its own in front of it or behind it.

/** The app has to have been opened on this many different calendar days.
 * One since EXEC cycle 249 (was two): most installs never come back for a
 * second day, so the first good moment on day one is the chance to ask. */
export const REVIEW_MIN_DAYS = 1;
/** Things that went well (an import seen in 3D, a saved photo or render, an
 * export, an AI render finished), in total. One since EXEC cycle 249. */
export const REVIEW_MIN_MOMENTS = 1;
export const REVIEW_COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000;
/** Lifetime cap on requests. After this the app never asks again. One per
 * install since EXEC cycle 249 (was three): any request on record, including
 * counts of 1 to 3 written by older builds, means never again. The cooldown
 * above only matters if this cap is ever raised. */
export const REVIEW_MAX_REQUESTS = 1;

export interface ReviewState {
  /** Distinct local days the app was opened on, oldest first. Only the first
   * REVIEW_MIN_DAYS are kept: that is all the decision needs. */
  days: string[];
  moments: number;
  requests: number;
  lastRequestAt: number | null;
}

export interface ReviewContext {
  /** Native Android only. The web build and anything else never asks. */
  android: boolean;
  now: number;
  /** A paywall, the points wallet or a confirmation is on screen. */
  dialogOpen: boolean;
  /** One request per app launch at most, whatever storage says. */
  askedThisSession: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The local calendar day, so "a different day" means what the user means. */
export function localDay(now: number): string {
  const date = new Date(now);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/**
 * Read what was stored. Nothing stored is a new install. Anything unreadable
 * is treated as "asked just now": bad storage may cost a user one prompt, and
 * can never turn into asking again and again.
 */
export function parseReviewState(raw: string | null | undefined, now: number): ReviewState {
  if (raw === null || raw === undefined || raw === '') {
    return { days: [], moments: 0, requests: 0, lastRequestAt: null };
  }
  const distrusted: ReviewState = { days: [], moments: 0, requests: 1, lastRequestAt: now };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return distrusted;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return distrusted;
  const stored = data as Record<string, unknown>;

  const days: string[] = [];
  if (Array.isArray(stored.days)) {
    for (const day of stored.days) {
      if (typeof day === 'string' && DAY.test(day) && !days.includes(day) && days.length < REVIEW_MIN_DAYS) days.push(day);
    }
  }
  const moments = count(stored.moments) ?? 0;

  const requests = count(stored.requests);
  const last = stored.lastRequestAt;
  if (requests === 0 && (last === null || last === undefined)) {
    return { days, moments, requests: 0, lastRequestAt: null };
  }
  // A request was recorded. If its count or its time cannot be trusted, keep
  // the engagement counters and take the cautious reading of the rest. A time
  // in the future (the clock was moved back since) counts as "just now".
  const lastValid = typeof last === 'number' && Number.isFinite(last) && last >= 0;
  return {
    days,
    moments,
    requests: Math.max(1, requests ?? REVIEW_MAX_REQUESTS),
    lastRequestAt: lastValid ? Math.min(last, now) : now,
  };
}

export function serializeReviewState(state: ReviewState): string {
  return JSON.stringify({ v: 1, ...state });
}

/**
 * Earlier builds stored only the time of the last request, under their own
 * key. Carry it over so nobody who was asked last month is asked again.
 */
export function legacyReviewState(lastRequestedAt: string | null | undefined): string | null {
  if (lastRequestedAt === null || lastRequestedAt === undefined || lastRequestedAt === '') return null;
  // An unreadable number serializes as null, which parseReviewState reads as
  // "asked just now".
  return JSON.stringify({ v: 1, days: [], moments: 0, requests: 1, lastRequestAt: Number(lastRequestedAt) });
}

/** The app was opened or brought back to the foreground. Returns the same
 * object when nothing changed, so the caller can skip the write. */
export function withOpen(state: ReviewState, now: number): ReviewState {
  const day = localDay(now);
  if (state.days.length >= REVIEW_MIN_DAYS || state.days.includes(day)) return state;
  return { ...state, days: [...state.days, day] };
}

/** Something went well for the user. */
export function withMoment(state: ReviewState, now: number): ReviewState {
  const opened = withOpen(state, now);
  return { ...opened, moments: Math.min(opened.moments + 1, Number.MAX_SAFE_INTEGER) };
}

export function withRequest(state: ReviewState, now: number): ReviewState {
  return { ...state, requests: state.requests + 1, lastRequestAt: now };
}

/**
 * Whether to ask now. Call it right after a positive moment, with that moment
 * already counted; it is never right to ask at launch or in the middle of
 * editing.
 */
export function shouldRequestReview(state: ReviewState, context: ReviewContext): boolean {
  if (!context.android || context.dialogOpen || context.askedThisSession) return false;
  if (state.days.length < REVIEW_MIN_DAYS || state.moments < REVIEW_MIN_MOMENTS) return false;
  if (state.requests >= REVIEW_MAX_REQUESTS) return false;
  if (state.lastRequestAt === null) return state.requests === 0;
  return context.now >= state.lastRequestAt && context.now - state.lastRequestAt >= REVIEW_COOLDOWN_MS;
}

/** Whether this device can show the store's own review card: the Android app
 *  (Play) or, from 1.22.97, the iOS app (App Store, R18). Never the web build. */
export function reviewPlatformSupported(isNative: boolean, platform: string): boolean {
  return isNative && (platform === 'android' || platform === 'ios');
}

/** Everything the policy needs from the outside world. Any of it may throw. */
export interface ReviewEnv {
  android(): boolean;
  now(): number;
  read(): string | null;
  write(value: string): void;
  dialogOpen(): boolean;
  /** Hand over to Play. Resolves when its flow ends, shown or not. */
  launch(): Promise<void>;
}

/**
 * The two things the app reports. Neither ever throws or rejects: a review
 * prompt must not be able to break the export or render it follows.
 */
export function createReviewPrompt(env: ReviewEnv) {
  let asked = false;
  let holdsProScreen = false;
  return {
    /** Whether the Pro screen on leaving 3D stays away for this launch, because
     * the card was asked for. Not after an own-plan request (HD 12320): that one
     * comes on the first 3D view of nearly every drawn plan, and would take the
     * Pro screen from most first visits. */
    holdsBackProScreen(): boolean {
      return holdsProScreen;
    },
    /** Play was asked for its card during this launch (its card may be up). */
    askedThisSession(): boolean {
      return asked;
    },
    /** The app was opened or resumed. Only counts the day. */
    opened(): void {
      try {
        if (!env.android()) return;
        const now = env.now();
        const before = parseReviewState(env.read(), now);
        const after = withOpen(before, now);
        if (after !== before) env.write(serializeReviewState(after));
      } catch {
        /* storage unavailable: the day is not counted */
      }
    },
    /** Something went well. Counts it, and asks Play if the time is right.
     * Resolves to whether Play was asked, which is not whether it showed. */
    async moment(holdBackProScreen = true): Promise<boolean> {
      try {
        if (!env.android()) return false;
        const now = env.now();
        const state = withMoment(parseReviewState(env.read(), now), now);
        const ask = shouldRequestReview(state, { android: true, now, dialogOpen: env.dialogOpen(), askedThisSession: asked });
        // Written before Play is called, and no call if the write fails: a
        // request that was not recorded would be made again next time.
        env.write(serializeReviewState(ask ? withRequest(state, now) : state));
        if (!ask) return false;
        asked = true;
        holdsProScreen = holdBackProScreen;
      } catch {
        return false;
      }
      try {
        await env.launch();
      } catch {
        /* sideloaded, no Play services, or Play's own quota: all normal */
      }
      return true;
    },
  };
}

/**
 * An import counts as a good moment only once its result has been seen in a
 * rendered 3D view, not when the file is read. `imported()` is called when an
 * import succeeds, `rendered3D()` when the 3D view has drawn a frame. The
 * moment is reported once per import, however many 3D views follow.
 */
export function createImportMoment(onMoment: () => void) {
  let pending = false;
  return {
    imported(): void {
      pending = true;
    },
    /** A sample or template was opened, or the first-3D auto-open fired:
     * nothing waiting may be credited to the 3D frame that follows. */
    discard(): void {
      pending = false;
    },
    /** Returns whether a moment was reported. Never throws. */
    rendered3D(): boolean {
      if (!pending) return false;
      pending = false;
      try {
        onMoment();
      } catch {
        /* a review prompt must not break the 3D view */
      }
      return true;
    },
  };
}

/** A drawn plan counts from this many walls (fences are not walls). */
export const OWN_PLAN_MIN_WALLS = 4;

/** The plan on screen, all storeys together. */
export interface OwnPlanView {
  walls: { id: string; kind?: string }[];
  /** This project was started from a sample, a showcase home or the competition home. */
  fromTemplate: boolean;
}

/**
 * The user's OWN plan seen in 3D is a good moment too, once per launch. A plan
 * is theirs when an AI plan they applied is on it, or when they drew every
 * wall on it themselves. Both are recognised by the ids of the walls made in
 * this launch, so nothing opened, loaded, imported or duplicated from a sample
 * can pass, and there is nothing to clear when another project is opened.
 */
export function createOwnPlanMoment(env: { dialogOpen(): boolean; onMoment(): void }) {
  const drawn = new Set<string>();
  const ai = new Set<string>();
  let reported = false;
  return {
    drew(wallIds: string[]): void {
      for (const id of wallIds) drawn.add(id);
    },
    aiApplied(wallIds: string[]): void {
      for (const id of wallIds) ai.add(id);
    },
    /** Returns whether a moment was reported. With a dialog open nothing is
     * reported or used up: the next 3D view of the plan may still count. Never throws. */
    rendered3D(look: () => OwnPlanView): boolean {
      try {
        if (reported || (!drawn.size && !ai.size)) return false;
        const { walls, fromTemplate } = look();
        const real = walls.filter((w) => w.kind !== 'fence');
        const own = real.some((w) => ai.has(w.id))
          || (!fromTemplate && real.length >= OWN_PLAN_MIN_WALLS && real.every((w) => drawn.has(w.id)));
        if (!own || env.dialogOpen()) return false;
        reported = true;
        env.onMoment();
        return true;
      } catch {
        return false; // a review prompt must not break the 3D view
      }
    },
  };
}
