// Every text of "you can import and edit your plan, saving it needs Pro" (lib/keepPlan.ts).
//
// The final words (Mr. Clawford and EXEC, 26 Dec 2026); the other languages are in
// src/locales under the English text. Show them as t(KEEP_PLAN_WORDS.x).
//
// What they may promise: 10 changes in 2D now (ASK_AFTER_EDITS in keepPlan.ts), and that
// the plan locks after them or when the page is closed. No date, no "trial", no "free for", and not that we keep a locked plan for
// ever: clearing the browser's data deletes it.
import type { ProTrigger } from './pro';

export type KeepPlanTrigger = Extract<ProTrigger, `keepPlan:${string}`>;
export interface KeepPlanWall { title: string; blurb: string; close: string }

const SAVE: KeepPlanWall = {
  title: "Save the plan you're working on",
  blurb: 'Without Pro, it locks when you close this page. Pro saves it, and any others you start.',
  close: 'Not now, keep editing',
};

/** The free changes are used: the plan is locked as this screen opens. */
const EDITS: KeepPlanWall = {
  title: "You've used your 10 free changes",
  blurb: 'Your plan is still in this browser. Pro opens it again with unlimited changes, and saves it and any others you start.',
  close: 'Close',
};

const LOCKED: KeepPlanWall = {
  title: 'Your plan is locked, not lost',
  blurb: "Your imported plan is still in this browser, and Pro opens it again. Clearing your browser's data would delete it.",
  close: 'Close',
};

export const KEEP_PLAN_WORDS = {
  // Import window, before a file is chosen and again right above the button that imports.
  importTitle: 'Try your plan now. Saving it needs Pro.',
  importText: "Your first 10 changes are free. After that, or when you close this page, it locks, and only Pro opens it again.",
  importOwn: 'Designs you draw yourself are saved free.',

  // Editor bar, the badge in the toolbar, project cards.
  notKept: 'Not saved',
  /** In its place in the bar, while the changes are counted. */
  left: 'Free changes left: {n}',
  /** Beside it on wide screens, and the badge's tooltip. */
  thenLocked: 'Without Pro, it locks when you close this page.',
  keep: 'Save with Pro',
  locked: 'Needs Pro to open',

  /** A toast, as Pro arrives while a plan is held or locked. */
  kept: 'Pro is on. Your plan is saved.',
  /** After the usual message, when a project file is saved from such a plan. */
  fileNote: 'After you close this page, opening this file on the web needs Pro too.',

  // On the home screen in the next visit, once. Also the Pro screen for that plan.
  lockedTitle: LOCKED.title,
  lockedText: LOCKED.blurb,
  lockedOpen: 'Open it with Pro',
  close: LOCKED.close,
  signIn: 'Already have Pro? Sign in',
  restore: 'Restore purchase',

  // The Pro screen, by what opened it.
  wall: {
    'keepPlan:edits': EDITS,
    'keepPlan:bar': SAVE,
    'keepPlan:shown': {
      title: 'Your plan is in. Want to save it?',
      blurb: 'You can edit it now. Without Pro, it locks when you close this page. Pro saves it, and any others you start.',
      close: 'Not now, edit my plan',
    },
    'keepPlan:locked': LOCKED,
  } satisfies Record<KeepPlanTrigger, KeepPlanWall>,
  /** Above the Pro list, for a held or locked plan. */
  freeLine: 'Designs you draw yourself stay free. Pro adds:',

  // Other Pro screens while the open or only project is a plan that is not kept yet.
  timeUp: 'Your 3 free minutes in 3D are up. You can keep editing in 2D. Without Pro, your plan locks when you close this page.',
  importAnotherTitle: 'Save this plan, import another',
  importAnother: 'Without Pro, your imported plan locks when you close this page. Pro saves it, and the new plan gets its own project.',
  /** A new import while the only project is a locked plan. */
  importLockedTitle: 'Open your plan, import another',
  importLocked: 'Your imported plan is locked. Pro opens it, and the new plan gets its own project.',

  // Sentences elsewhere that would promise to keep an imported plan. Where the switch is on.
  newProject: 'Free keeps one design you draw yourself. Pro keeps every design, imported plans included, and you can switch between them any time.',
  /** With such a plan in the list. */
  yourHomes: 'Your homes on this device.',
  oneProject: 'Free has room for one project. Delete it to start a new one, or get Pro for more.',
  crash: 'Your latest changes are still on this device',
  signedOut: 'Signed out. Your designs are still on this device.',
  accountDeleted: 'Account deleted. Plans on this device are still here.',
  /** Takes the place of deleteOld inside the long question before an account is deleted. */
  deleteNew: "Plans on this device aren't deleted with your account.",
  deleteOld: 'Plans saved on this device stay on this device.',
};

/** The Pro screen's texts for this trigger, if it is one of ours. */
export const keepPlanWall = (trigger: ProTrigger | null): KeepPlanWall | undefined =>
  (KEEP_PLAN_WORDS.wall as Partial<Record<ProTrigger, KeepPlanWall>>)[trigger as ProTrigger];
