// Every text of "try your imported plan free, keeping it needs Pro" (lib/keepPlan.ts).
//
// PLACEHOLDERS, English only: the real ones are being written. Show them as
// t(KEEP_PLAN_WORDS.x), so they need no translations until the feature is used.
//
// What is true, and all these may say: importing and 2D editing are free; the plan
// is saved on this device; it opens freely for 7 days; after that opening it needs
// Pro; we never delete it; Pro at any time keeps it. Never that 3D is free (it is
// for 3 minutes on the web), and nothing about other projects.
import type { ProTrigger } from './pro';

export type KeepPlanTrigger = Extract<ProTrigger, `keepPlan:${string}`>;

export const KEEP_PLAN_WORDS = {
  // Import window, before a file is chosen.
  importTitle: 'Try your own plan free. Keeping it needs Pro.',
  importText: 'Importing and 2D editing are free. Your plan is saved on this device and opens freely for 7 days. After that, opening it needs Pro. We never delete it.',
  // The same, right above the button that imports.
  importAgain: 'It opens freely for 7 days. After that, opening it needs Pro. We never delete it.',

  // Editor bar and project cards.
  notKept: 'Not kept yet',
  daysLeft: '{n} days left',
  lastDay: 'last free day',
  /** Wide screens only. */
  barText: 'After that, opening it needs Pro. It stays saved on this device.',
  /** The 7 days ended while the plan is open: it stays open. */
  barLocked: 'Free days are over. Next time, opening this plan needs Pro.',
  barButton: 'Keep it with Pro',
  locked: 'Needs Pro to open',

  /** A toast, as Pro arrives while a plan is held or locked. */
  kept: 'Pro is on. Your plan is kept.',

  // The Pro screen, by what opened it.
  wall: {
    'keepPlan:edits': {
      title: "Keep the plan you're editing",
      blurb: 'It is saved on this device and opens freely for 7 days from the import. After that, opening it needs Pro. We never delete it.',
    },
    'keepPlan:shown': {
      title: 'Your plan is in. Want to keep it?',
      blurb: 'You can edit it in 2D for free first. It is saved on this device and opens freely for 7 days. After that, opening it needs Pro.',
    },
    'keepPlan:bar': {
      title: 'Keep this plan with Pro',
      blurb: 'It is saved on this device and opens freely for 7 days from the import. With Pro you can always open it.',
    },
    'keepPlan:locked': {
      title: 'Your plan is locked, not lost',
      blurb: 'Its 7 free days are over, so opening it needs Pro now. It is still saved on this device, just as you left it.',
    },
  } satisfies Record<KeepPlanTrigger, { title: string; blurb: string }>,
};

/** The Pro screen's texts for this trigger, if it is one of ours. */
export const keepPlanWall = (trigger: ProTrigger | null): { title: string; blurb: string } | undefined =>
  (KEEP_PLAN_WORDS.wall as Partial<Record<ProTrigger, { title: string; blurb: string }>>)[trigger as ProTrigger];
