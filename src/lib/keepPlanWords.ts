// Every text of "try your imported plan free, keeping it needs Pro" (lib/keepPlan.ts).
//
// The final words (Mr. Clawford and EXEC, 26 Dec 2026), English only. Show them as
// t(KEEP_PLAN_WORDS.x): then they need no translations until the feature is used.
// `{date}` is keepDate(until), a real date: never "days left", no countdown.
//
// What they may promise: importing and 2D editing are free for 7 days, then the plan
// is locked until Pro. Not that 3D is free (3 minutes on the web), and not that we
// keep a locked plan for ever: clearing the browser's data deletes it.
import type { ProTrigger } from './pro';

export type KeepPlanTrigger = Extract<ProTrigger, `keepPlan:${string}`>;
export interface KeepPlanWall { title: string; blurb: string; close: string }

const EDITS: KeepPlanWall = {
  title: "Keep the plan you're working on",
  blurb: 'Your plan is free to edit until {date}. Pro keeps it open after that, and any others you start.',
  close: 'Not now, keep editing',
};

const LOCKED: KeepPlanWall = {
  title: 'Your plan is locked, not lost',
  blurb: "The 7 free days ended on {date}. Your plan is still in this browser, and Pro opens it again. Clearing your browser's data would delete it.",
  close: 'Close',
};

export const KEEP_PLAN_WORDS = {
  // Import window, before a file is chosen and again right above the button that imports.
  importTitle: 'Try your plan free. Keeping it needs Pro.',
  importText: 'Importing and 2D editing are free for 7 days. After that, your plan is locked until you get Pro.',
  importOwn: 'Designs you draw yourself are still saved free.',

  // Editor bar, the badge in the toolbar, project cards.
  notKept: 'Not kept yet',
  freeUntil: 'Free to edit until {date}',
  /** After freeUntil and a full stop: wide screens, and the badge's tooltip. */
  thenLocked: "After that, it's locked until you get Pro.",
  /** The 7 days ended while the plan is open: it stays open. */
  ended: 'The 7 free days ended on {date}.',
  keep: 'Keep this plan',
  locked: 'Needs Pro to open',

  /** A toast, as Pro arrives while a plan is held or locked. */
  kept: 'Pro is on. Your plan is kept.',

  // Opened again within its 7 days, once per visit.
  backTitle: 'Your plan is still here',
  backText: "It's free to edit until {date}. Pro keeps it open after that.",
  backStay: 'Keep editing',
  backKeep: 'Keep it with Pro',

  // On the home screen once its 7 days are over, once. Also the Pro screen for that plan.
  lockedTitle: LOCKED.title,
  lockedText: LOCKED.blurb,
  /** The same where the date is not known (more than one locked plan). */
  lockedNoDate: "Your plan is still in this browser, and Pro opens it again. Clearing your browser's data would delete it.",
  lockedOpen: 'Open it with Pro',
  close: LOCKED.close,

  // The Pro screen, by what opened it.
  wall: {
    'keepPlan:edits': EDITS,
    'keepPlan:bar': EDITS,
    'keepPlan:shown': {
      title: 'Your plan is in. Want to keep it?',
      blurb: 'Edit it free until {date}. Pro keeps it open after that, and any others you start.',
      close: 'Not now, edit my plan',
    },
    'keepPlan:locked': LOCKED,
  } satisfies Record<KeepPlanTrigger, KeepPlanWall>,
  /** Above the Pro list, for a held or locked plan. */
  freeLine: 'Designs you draw yourself stay free. Pro adds:',

  // Other Pro screens while the open or only project is a plan that is not kept yet.
  timeUp: 'Your 3 free minutes in 3D are up. You can edit in 2D until {date}, and Pro keeps your plan open after that.',
  /** Its 7 days ended while it is open. */
  timeUpEnded: 'Your 3 free minutes in 3D are up. Pro keeps your plan open.',
  importAnotherTitle: 'Keep this plan, import another',
  importAnother: 'Your imported plan is free to edit until {date}. Pro keeps it open, and the new plan gets its own project.',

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
