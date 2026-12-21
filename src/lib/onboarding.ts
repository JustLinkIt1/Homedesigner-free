// First-open onboarding (EXEC-approved spec, Dec 2026): three short questions
// for a NEW install, then the starter plan they point to opens as a sample.
//
//   * off unless the build sets VITE_ONBOARDING=1 (or true/on/yes);
//   * only on the launch that creates the install (the one that sends
//     app_first_open, decided in events.ts initEvents) and only while there is
//     no project on the device; an update of an existing install never gets it;
//   * never when the app was opened for something else (a shared plan link,
//     ?buy=pro, ?start=import, a #room= / #kitchen= starter);
//   * shown once: the moment it shows it is written down as done.
//
// No imports on purpose: tests/onboarding.mjs runs this file without a browser.
// The flow that drives it is in src/components/Onboarding.tsx.

const truthy = (v: unknown) => /^(1|true|on|yes)$/i.test(String(v ?? '').trim());

/** Build flag. Off unless the build sets VITE_ONBOARDING=1 (or true/on/yes). */
// Read in the static form Vite replaces at build time. events.ts imports this
// file and some Node tests bundle events.ts with no import.meta.env at all:
// there the read throws and the flag is off.
function readFlag(): boolean {
  try {
    return truthy(import.meta.env.VITE_ONBOARDING);
  } catch {
    return false;
  }
}
export const ONBOARDING_ENABLED: boolean = readFlag();

/** localStorage key, `homedesigner.<name>.v1` like the rest of the app:
 *  pending (new install, not shown yet), done (shown once), skip (never). */
const KEY = 'homedesigner.onboarding.v1';
export type OnboardingState = 'pending' | 'done' | 'skip' | null;

// ---- Questions and answers ----------------------------------------------------

/** Q1 "What are you designing?". `import` leaves the questions for the import picker. */
export const Q1_ANSWERS = ['new_home', 'renovation', 'one_room', 'import'] as const;
export type Q1Answer = (typeof Q1_ANSWERS)[number];
/** Q2 style. The three looks the bundled samples actually differ on (see STARTER_TABLE). */
export const Q2_ANSWERS = ['modern', 'classic', 'cosy'] as const;
export type Q2Answer = (typeof Q2_ANSWERS)[number];
/** Q3 number of rooms: studio or one, two to three, four or more. */
export const Q3_ANSWERS = ['small', 'mid', 'large'] as const;
export type Q3Answer = (typeof Q3_ANSWERS)[number];

export interface OnboardingAnswers {
  /** null = skipped (or not asked). */
  q1: Q1Answer | null;
  q2: Q2Answer | null;
  q3: Q3Answer | null;
}

export const NO_ANSWERS: OnboardingAnswers = { q1: null, q2: null, q3: null };

/** The sample opened when every question was skipped: SAMPLES[0], the same
 *  default loadSample falls back to. */
export const DEFAULT_STARTER = 'open-plan';

/**
 * Style x size -> SAMPLES id. What the samples are (src/data/samples.ts):
 *   city-studio      1 room, flat roof, grey plaster          modern, small
 *   modern-villa     6 rooms, white render, dark hip roof     modern, large
 *   terrace-house    3 rooms, brown brick terrace             classic, small/mid
 *   suburban-classic 9 rooms, two storeys, shingle roof       classic, large
 *   open-plan        2 rooms, oak great room, clay roof, deck cosy, small/mid
 *   family-house     4 rooms, red brick, two storeys          cosy, large
 * Where no sample has both the style and the size, the style wins (modern
 * 2-3 rooms is the city studio). Rooms count living rooms, kitchens and
 * bedrooms, not halls, WCs or bathrooms.
 */
export const STARTER_TABLE: Record<Q2Answer | 'skip', Record<Q3Answer | 'skip', string>> = {
  modern: { small: 'city-studio', mid: 'city-studio', large: 'modern-villa', skip: 'modern-villa' },
  classic: { small: 'terrace-house', mid: 'terrace-house', large: 'suburban-classic', skip: 'suburban-classic' },
  cosy: { small: 'open-plan', mid: 'open-plan', large: 'family-house', skip: 'open-plan' },
  skip: { small: 'city-studio', mid: 'open-plan', large: 'family-house', skip: DEFAULT_STARTER },
};

/** Q3 is not asked after "One room": the answer already says how big. */
export function asksRooms(q1: Q1Answer | null): boolean {
  return q1 !== 'one_room';
}

/** Pure: the one SAMPLES id the answers point to. Never called for `import`. */
export function starterSampleFor(answers: OnboardingAnswers): string {
  const size: Q3Answer | 'skip' = answers.q1 === 'one_room' ? 'small' : answers.q3 ?? 'skip';
  return STARTER_TABLE[answers.q2 ?? 'skip'][size];
}

/** Every sample the table can return (the `onboarding_plan` details). */
export const STARTER_SAMPLES: readonly string[] = [
  ...new Set(Object.values(STARTER_TABLE).flatMap((row) => Object.values(row))),
].sort();

/** The `onboarding_answer` detail: `q1:new_home`, `q2:skip` and so on. */
export function answerDetail(q: 1 | 2 | 3, answer: string | null): string {
  return `q${q}:${answer ?? 'skip'}`;
}

/** Every `onboarding_answer` detail. The worker allows exactly these. */
export const ONBOARDING_ANSWER_DETAILS: readonly string[] = [
  ...[...Q1_ANSWERS, null].map((a) => answerDetail(1, a)),
  ...[...Q2_ANSWERS, null].map((a) => answerDetail(2, a)),
  ...[...Q3_ANSWERS, null].map((a) => answerDetail(3, a)),
];

// ---- The questions as steps ----------------------------------------------------

export type OnboardingStep = 'q1' | 'q2' | 'q3';
/** What one answer (or Skip, null) leads to: the next question, the import
 *  picker (nothing else: no plan, no Pro screen), or building the starter plan. */
export type OnboardingNext =
  | { kind: 'ask'; step: OnboardingStep; answers: OnboardingAnswers }
  | { kind: 'import' }
  | { kind: 'build'; answers: OnboardingAnswers; sampleId: string };

/** Pure: the step after answering question `q` with `value` (null = Skip). */
export function nextOnboardingStep(answers: OnboardingAnswers, q: 1 | 2 | 3, value: string | null): OnboardingNext {
  if (q === 1) {
    const q1 = (Q1_ANSWERS as readonly string[]).includes(value ?? '') ? value as Q1Answer : null;
    if (q1 === 'import') return { kind: 'import' };
    return { kind: 'ask', step: 'q2', answers: { ...answers, q1 } };
  }
  if (q === 2) {
    const q2 = (Q2_ANSWERS as readonly string[]).includes(value ?? '') ? value as Q2Answer : null;
    const next = { ...answers, q2 };
    if (asksRooms(next.q1)) return { kind: 'ask', step: 'q3', answers: next };
    return { kind: 'build', answers: next, sampleId: starterSampleFor(next) };
  }
  const q3 = (Q3_ANSWERS as readonly string[]).includes(value ?? '') ? value as Q3Answer : null;
  const next = { ...answers, q3 };
  return { kind: 'build', answers: next, sampleId: starterSampleFor(next) };
}

// ---- Who gets it --------------------------------------------------------------

export interface OnboardingGate {
  enabled: boolean;
  /** This launch created the install (events.ts initEvents). */
  freshLaunch: boolean;
  state: OnboardingState;
  /** Projects on the device, samples included. */
  projectCount: number;
  /** location.search and location.hash of the launch. */
  search: string;
  hash: string;
}

/** Pure: the app was opened for something else (a link that does its own thing). */
export function openedForSomethingElse(search: string, hash: string): boolean {
  if (/^#(room|kitchen)=/.test(hash)) return true;
  let q: URLSearchParams;
  try { q = new URLSearchParams(search); } catch { return false; }
  return ['plan', 'buy', 'start', 'owner', 'studio'].some((k) => q.has(k));
}

/** Pure: does this launch show the onboarding questions? */
export function shouldShowOnboarding(g: OnboardingGate): boolean {
  return g.enabled && g.freshLaunch && g.state === 'pending' && g.projectCount === 0
    && !openedForSomethingElse(g.search, g.hash);
}

// ---- Storage ------------------------------------------------------------------

let freshLaunch = false;

export function readOnboardingState(): OnboardingState {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'pending' || v === 'done' || v === 'skip' ? v : null;
  } catch {
    return 'skip'; // storage unavailable: "once" could not be kept
  }
}

function write(v: Exclude<OnboardingState, null>): boolean {
  try {
    localStorage.setItem(KEY, v);
    return localStorage.getItem(KEY) === v;
  } catch {
    return false;
  }
}

/** Call once at startup with whether this launch created the install
 *  (next to initFirst3D in events.ts). A launch that finds no answer stored
 *  and is not the install's first is an existing user: written down as skip. */
export function initOnboarding(freshInstall: boolean): void {
  freshLaunch = freshInstall;
  if (readOnboardingState() === null) write(freshInstall && ONBOARDING_ENABLED ? 'pending' : 'skip');
}

/** The gate for this launch, read from the app. */
export function onboardingGate(projectCount: number): OnboardingGate {
  let search = '';
  let hash = '';
  try { search = location.search; hash = location.hash; } catch { /* no window */ }
  return { enabled: ONBOARDING_ENABLED, freshLaunch, state: readOnboardingState(), projectCount, search, hash };
}

/** Write down that the questions were shown. False when that cannot be stored,
 *  and then they are not shown (once could not be kept). */
export function markOnboardingShown(): boolean {
  return write('done');
}

// ---- The starter plan step ------------------------------------------------------

/** The longest the "Building your starter plan" step may stay on screen. */
export const STARTER_CAP_MS = 3_000;

/**
 * Run the starter-plan work. `onSlow` is called if the work is still going at
 * `capMs` (the screen closes then; the plan still opens when the work ends).
 * Nothing waits longer than the work itself: no padding.
 */
export async function runStarterWork(
  work: () => void | Promise<void>,
  onSlow: () => void,
  capMs: number = STARTER_CAP_MS,
): Promise<void> {
  let done = false;
  const timer = setTimeout(() => { if (!done) onSlow(); }, capMs);
  try {
    await work();
  } finally {
    done = true;
    clearTimeout(timer);
  }
}

// ---- The Pro screen after the starter plan ------------------------------------
//
// Asked for when the starter plan opens, opened by App.tsx when it is due:
// in the editor, and in 3D only once the main 3D view is up with no build
// animation playing (buildPlay getBuildStatus). Leaving 3D or the editor
// before that just keeps it waiting for the next time it is due. If another
// Pro screen is already open when it falls due, it is dropped: one Pro screen
// for the first session. Once it has opened (or been asked for), the 3d_exit
// wall is not shown to this install (exit3dWall.ts onboardingPro).

const PRO_KEY = 'homedesigner.onboardingPro.v1';
let proPending = false;
const proSubs = new Set<() => void>();
const notifyPro = () => proSubs.forEach((cb) => cb());

export function onboardingProPending(): boolean {
  return proPending;
}

export function subscribeOnboardingPro(cb: () => void): () => void {
  proSubs.add(cb);
  return () => { proSubs.delete(cb); };
}

/** The starter plan opened: open the Pro screen when it is due. */
export function requestOnboardingPro(): void {
  if (proPending) return;
  proPending = true;
  notifyPro();
}

/** Forget a pending request without opening anything. */
export function dropOnboardingPro(): void {
  if (!proPending) return;
  proPending = false;
  notifyPro();
}

/** Has this install been shown the onboarding Pro screen, or is it waiting to be? */
export function onboardingProSeenOrPending(): boolean {
  if (proPending) return true;
  try {
    return localStorage.getItem(PRO_KEY) === 'shown';
  } catch {
    return false;
  }
}

/** It is due: write it down, clear the request and open it (once). */
export function openOnboardingPro(open: () => void): boolean {
  if (!proPending) return false;
  proPending = false;
  try { localStorage.setItem(PRO_KEY, 'shown'); } catch { /* the request is cleared anyway */ }
  notifyPro();
  open();
  return true;
}

export interface OnboardingProInputs {
  pending: boolean;
  screen: 'projects' | 'editor';
  /** The editor's view right now (read live: the first-3D switch happens in the same tick). */
  view: string;
  build: 'none' | 'running' | 'idle';
  /** False when 3D cannot render at all: then there is no animation to wait for. */
  webgl: boolean;
  upsellOpen: boolean;
  isPro: boolean;
}

/** Pure: what to do with the onboarding Pro screen now. */
export function onboardingProDue(i: OnboardingProInputs): 'wait' | 'open' | 'drop' {
  if (!i.pending) return 'wait';
  if (i.isPro) return 'drop';
  if (i.screen !== 'editor') return 'wait';
  if (i.view === '3d' && i.webgl && i.build !== 'idle') return 'wait';
  if (i.upsellOpen) return 'drop';
  return 'open';
}
