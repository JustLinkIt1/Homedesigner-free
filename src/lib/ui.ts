import { create } from 'zustand';

// ---------- Toasts ----------
export type ToastKind = 'info' | 'success' | 'error';
export interface ToastAction {
  label: string;
  onClick: () => void;
  /** `pro` paints the button in the Pro gold, for the one action that leads
   *  to the paywall. */
  tone?: 'pro';
}
export interface Toast {
  id: string;
  message: string;
  kind: ToastKind;
  actions?: ToastAction[];
  /** A message to read, not to act on: it lets taps through to the editor
   *  under it (only its X catches them) and sits clear of the phone's
   *  selection dock. */
  notice?: boolean;
}

interface ToastState {
  toasts: Toast[];
  push: (message: string, kind?: ToastKind, actions?: ToastAction | ToastAction[], ttl?: number, notice?: boolean) => void;
  dismiss: (id: string) => void;
  /** Freeze/restart a toast's auto-dismiss (e.g. while a finger rests on it). */
  pause: (id: string) => void;
  resume: (id: string) => void;
}

// Toasts with an action (Undo) get a longer window so it's reachable.
const TTL = 3400;
const ACTION_TTL = 6000;
// A notice the user has to read once (two sentences): long enough to read twice.
const NOTICE_TTL = 12000;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useToasts = create<ToastState>((set) => {
  const arm = (id: string, ms: number) => {
    const t = timers.get(id);
    if (t) clearTimeout(t);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
      }, ms),
    );
  };
  return {
    toasts: [],
    push: (message, kind = 'info', actions, ttl, notice) => {
      const id = Math.random().toString(36).slice(2);
      const normalized = actions ? (Array.isArray(actions) ? actions : [actions]) : undefined;
      set((s) => ({ toasts: [...s.toasts, { id, message, kind, actions: normalized, notice }] }));
      arm(id, ttl ?? (normalized?.length ? ACTION_TTL : TTL));
    },
    dismiss: (id) => {
      const t = timers.get(id);
      if (t) clearTimeout(t);
      timers.delete(id);
      set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
    },
    pause: (id) => {
      const t = timers.get(id);
      if (t) clearTimeout(t);
      timers.delete(id);
    },
    resume: (id) => arm(id, 2000),
  };
});

export const toast = {
  info: (m: string) => useToasts.getState().push(m, 'info'),
  success: (m: string) => useToasts.getState().push(m, 'success'),
  error: (m: string) => useToasts.getState().push(m, 'error'),
  /** Info toast with an inline action button (e.g. "Undo"). */
  action: (m: string, action: ToastAction, kind: ToastKind = 'info') =>
    useToasts.getState().push(m, kind, action),
  /** Toast with multiple concise actions (e.g. "Undo" and "Place another"). */
  actions: (m: string, actions: ToastAction[], kind: ToastKind = 'info') =>
    useToasts.getState().push(m, kind, actions),
  /** A plain notice that stays long enough to read (12 s; its X puts it away
   *  sooner) and never takes a tap meant for the editor: it is click-through
   *  apart from its X. 1.23.10: "This is now your free project". */
  notice: (m: string) => useToasts.getState().push(m, 'info', undefined, NOTICE_TTL, true),
};

// ---------- Confirm dialog ----------
interface ConfirmReq {
  title: string;
  message: string;
  /** Things to do in order, shown as a numbered list under the message (1.23.15). */
  steps?: string[];
  confirmLabel: string;
  danger: boolean;
  /** A message to read, not a choice: only the confirm button is shown. */
  notice?: boolean;
  /** A third, harmless choice shown between confirm and Cancel (1.23.10: "Open
   *  it to save a picture first"). The dialog then stacks its buttons. */
  altLabel?: string;
  /** Another word for the way out, where "Cancel" would mislead: after a
   *  payment nothing is cancelled by "Maybe later". Already translated. */
  cancelLabel?: string;
  resolve: (answer: ConfirmAnswer) => void;
}
/** true = the confirm button, 'alt' = the third choice, false = Cancel / dismissed. */
export type ConfirmAnswer = boolean | 'alt';
interface ConfirmState {
  req: ConfirmReq | null;
  ask: (r: Omit<ConfirmReq, 'resolve'>) => Promise<ConfirmAnswer>;
  answer: (ok: ConfirmAnswer) => void;
}

export const useConfirm = create<ConfirmState>((set, get) => ({
  req: null,
  ask: (r) =>
    new Promise<ConfirmAnswer>((resolve) => {
      set({ req: { ...r, resolve } });
    }),
  answer: (ok) => {
    const { req } = get();
    req?.resolve(ok);
    set({ req: null });
  },
}));

// ---------- Active-drawing affordance (wall/room) ----------
interface DrawState {
  active: boolean;
  setActive: (b: boolean) => void;
  /** A measurement is frozen and the scale-calibration card is open — the
   *  measure tip bubble hides so the two top-centre overlays don't collide. */
  calibrating: boolean;
  setCalibrating: (b: boolean) => void;
}
export const useDraw = create<DrawState>((set) => ({
  active: false,
  setActive: (b) => set((s) => (s.active === b ? s : { active: b })),
  calibrating: false,
  setCalibrating: (b) => set((s) => (s.calibrating === b ? s : { calibrating: b })),
}));
// ---------- Straighten-photo overlay (1.22.61) ----------
/** Open state of the full-screen 'Straighten photo' overlay: opened from the
 *  scale-check warning card (Canvas2D) and the imported-plan panel. */
export const useStraightenUi = create<{ open: boolean; setOpen: (b: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

/** Lets the on-canvas affordance call into Canvas2D's draft handlers. */
export const drawBridge: {
  finish: (() => void) | null;
  cancel: (() => void) | null;
  /** Remove only the newest point from the active wall chain. */
  undoPoint: (() => void) | null;
  /** Set the just-drawn segment to an exact length in cm (3D exact-dimension
   *  input; registered by the 3D drafting layer while a chain is active). */
  setLength: ((cm: number) => void) | null;
  /** A wall, room or kitchen run has its first point down in 3D. */
  drafting3D: boolean;
} = {
  finish: null,
  cancel: null,
  undoPoint: null,
  setLength: null,
  drafting3D: false,
};

/** Promise-based confirm matching the app's modal style. */
export function confirmDialog(
  title: string,
  message: string,
  opts?: { confirmLabel?: string; danger?: boolean; cancelLabel?: string },
): Promise<boolean> {
  return useConfirm.getState().ask({
    title,
    message,
    confirmLabel: opts?.confirmLabel ?? 'Confirm',
    danger: opts?.danger ?? false,
    cancelLabel: opts?.cancelLabel,
  }).then((a) => a === true);
}

/** A confirm with a third, harmless way out. Resolves 'confirm' only on the
 *  confirm button, 'alt' on the third choice, 'cancel' on Cancel, Escape or a
 *  tap outside. */
export function choiceDialog(
  title: string,
  message: string,
  opts: { confirmLabel: string; altLabel?: string; danger?: boolean },
): Promise<'confirm' | 'alt' | 'cancel'> {
  return useConfirm.getState().ask({
    title,
    message,
    confirmLabel: opts.confirmLabel,
    altLabel: opts.altLabel,
    danger: opts.danger ?? false,
  }).then((a) => (a === true ? 'confirm' : a === 'alt' ? 'alt' : 'cancel'));
}
