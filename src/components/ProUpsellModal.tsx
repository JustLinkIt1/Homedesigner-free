import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { accountsAvailable } from '../lib/platform';
import {
  Box, Crown, Layers, FileText, Sofa, FolderOpen, Sparkles, Image as ImageIcon, Camera, CalendarCheck, BadgeCheck, Mic, WandSparkles,
} from 'lucide-react';
import { namedPlan, useProStore } from '../store/proStore';
import { usePointsStore } from '../store/pointsStore';
import { isWebBillingConfigured, type ProFeature, type ProTrigger } from '../lib/pro';
import { proBundlePlans } from '../lib/pointPackCounts';
import { useAuthStore } from '../store/authStore';
import { APP_NAME } from '../lib/appInfo';
import { useI18n, useLang } from '../lib/i18n';
import { choiceDialog, toast } from '../lib/ui';
import * as projects from '../lib/projects';
import { trackEvent, trackProBuyTap, trackProWallDelete, trackProWallLater, trackProWallClose, PRO_WALL_REPLACE_FROM, type ProWallReplaceFrom } from '../lib/events';
import { canPayFirst, continueWithPlan, isSignedOutPlanWall, signInFromWall, wallPlans } from '../lib/webCheckout';
import { orderBenefits } from '../lib/proBenefits';
import { defaultPlanID } from '../lib/defaultPlan';
import { keepPlanOn, useHeldState, type HeldState } from '../lib/keepPlan';
import { KEEP_PLAN_WORDS, keepPlanWall } from '../lib/keepPlanWords';
import { classicProScreen } from '../lib/proScreen';
import Modal from './Modal';
import { free3DLimited } from './Free3DClock';

const FEATURE_COPY: Record<ProFeature, { icon: typeof Crown; title: string; blurb: string }> = {
  // Opened from the AI plan dialog when the balance is below one plan (1.22.86).
  aiPlans: {
    icon: WandSparkles,
    title: 'More AI plans with Pro',
    blurb: 'Pro adds AI points to your account for more plans and edits. Your answers so far are saved.',
  },
  aiRender: {
    icon: Sparkles,
    title: 'Photorealistic AI renders',
    blurb: 'Pro includes one free AI render per account. Further AI renders use AI points. Sign-in and internet required.',
  },
  voiceTour: {
    icon: Mic,
    title: 'AI voice tours of your home',
    blurb: 'Pro can turn your plan into a narrated audio tour. Each tour uses AI points. Sign-in and internet required.',
  },
  cleanExport: {
    icon: ImageIcon,
    title: 'Watermark-free renders & photos',
    blurb: 'Pro removes the watermark from every render and photo you save or share.',
  },
  multiFloor: {
    icon: Layers,
    title: 'Design every storey',
    blurb: 'Add upper floors and basements, switch between them, and see the whole home stacked in 3D.',
  },
  pdfExport: {
    icon: FileText,
    title: 'Export print-ready PDFs',
    blurb: 'Turn your plan into a titled PDF document — ideal for builders and landlords.',
  },
  catalog: {
    icon: Sofa,
    title: 'Unlock the full catalog',
    blurb: 'Every furniture piece and fixture, including the premium 3D models.',
  },
  projects: {
    icon: FolderOpen,
    title: 'Keep every project',
    blurb: 'Save and switch between unlimited designs on this device.',
  },
};

/** Per-wall headline and blurb (paywall copy spec, section 1). The icon comes
 * from the trigger's feature. A trigger with no entry, or an unset one, falls
 * back to FEATURE_COPY[feature]. Locales translate these like FEATURE_COPY:
 * English string as the key, English shown where a locale has no entry. */
export const TRIGGER_COPY: Partial<Record<ProTrigger, { title: string; blurb: string }>> = {
  'projects:new': { title: 'Start a second design', blurb: 'Free keeps one project. Pro keeps every design you start on this device, and you can switch between them any time.' },
  // Importing needs a project of its own: say that the one they have is safe (25 Dec 2026).
  'projects:import': { title: 'Keep your project, import another plan', blurb: 'Your project stays as it is, and the new plan gets its own. Free keeps one project. Pro keeps them all on this device.' },
  'projects:sample': { title: 'Keep this design and your own', blurb: 'Your change is saved. Free keeps one project. Pro keeps every design, samples included.' },
  'projects:duplicate': { title: 'Duplicate this design', blurb: 'Try a second layout without touching the first. Pro keeps as many copies as you like.' },
  'multiFloor:add': { title: 'Add another floor', blurb: 'Add upper floors or a basement, switch between them, and see the whole home stacked in 3D.' },
  'multiFloor:clone': { title: 'Copy this floor up or down', blurb: 'Start the next storey from this one instead of drawing it again.' },
  'multiFloor:aiPlan': { title: 'Plan a home with more than one floor', blurb: 'With Pro, the AI plan lays out every storey. Your answers so far are saved.' },
  'pdfExport:pdf': { title: 'Export this plan as a PDF', blurb: 'A titled, print-ready PDF for builders and landlords. PNG export stays free.' },
  'pdfExport:ifc': { title: 'Export this plan as IFC', blurb: 'Open your plan in BIM software. PNG export stays free.' },
  'pdfExport:dxf': { title: 'Export this plan as DXF', blurb: 'Open your plan in CAD software. PNG export stays free.' },
  'catalog:item': { title: 'Place this piece', blurb: 'It\'s one of the premium 3D models. Pro unlocks every furniture piece and fixture in the catalog.' },
  'catalog:opening': { title: 'Use this door or window style', blurb: 'Pro unlocks every door and window style, in 2D and 3D.' },
  'catalog:appliance': { title: 'Swap in this appliance', blurb: 'Pro unlocks every appliance and fixture in the catalog.' },
  'catalog:uppers': { title: 'Add wall cabinets to this kitchen', blurb: 'Wall cabinets are part of the full Pro catalog.' },
  'catalog:corner': { title: 'Add the corner unit', blurb: 'Corner units are part of the full Pro catalog.' },
  'cleanExport:saved': { title: 'Save it without the watermark', blurb: 'With Pro, every render and photo you save or share has no watermark.' },
  'cleanExport:render': { title: 'AI renders without the watermark', blurb: 'With Pro, every render and photo you save or share has no watermark.' },
  // The AI plan dialog's Pro card: the same words as its feature copy (no new strings).
  'aiPlans:short': { title: 'More AI plans with Pro', blurb: 'Pro adds AI points to your account for more plans and edits. Your answers so far are saved.' },
  // '3d_exit' has no entry and opens with no feature: the generic Pro pitch (no new strings).
  // 'feed' (a news article's Pro button, 1.22.95) likewise: no entry, no feature, the generic pitch.
};

/** Headline and blurb for a wall: the trigger's copy when it has any, else the
 * feature's. Null when there is neither (a direct open from /buy). `shown`
 * says whether a string can be shown in the current language (English, or
 * translated): a locale without the trigger copy keeps its translated feature
 * copy rather than switching to an English headline. */
export function resolveUpsellCopy(feature: ProFeature | null, trigger: ProTrigger | null, shown: (en: string) => boolean = () => true) {
  const featureCopy = feature ? FEATURE_COPY[feature] : null;
  const candidate = trigger ? TRIGGER_COPY[trigger] : undefined;
  const triggerCopy = candidate && shown(candidate.title) && shown(candidate.blurb) ? candidate : undefined;
  if (!featureCopy) return null;
  // About one imported plan (lib/keepPlan.ts): the feature's own copy would say something else, so in English at worst.
  const keepCopy = keepPlanWall(trigger);
  if (keepCopy) return { icon: featureCopy.icon, title: keepCopy.title, blurb: keepCopy.blurb };
  return { icon: featureCopy.icon, title: triggerCopy?.title ?? featureCopy.title, blurb: triggerCopy?.blurb ?? featureCopy.blurb };
}

// Every line here is something the code actually gates on Pro — see the
// requirePro() call sites, and PhotoMode's capture scale for the photo one.
// `legacy` is the previous English wording: locales that have not translated the
// new label yet keep showing their translation of it, not an English line.
const CORE_BENEFITS: { icon: typeof Crown; label: string; legacy?: string; feature?: ProFeature }[] = [
  { icon: Layers, label: 'Unlimited projects and floors', legacy: 'Unlimited floors & projects', feature: 'projects' },
  { icon: Sofa, label: 'Every furniture piece, door and window style', legacy: 'Full furniture catalog', feature: 'catalog' },
  { icon: ImageIcon, label: 'Watermark-free renders & photos', feature: 'cleanExport' },
  { icon: Camera, label: 'Sharper, higher-resolution photos' },
  { icon: FileText, label: 'PDF, DXF & IFC plan export', feature: 'pdfExport' },
];

/** Subline for the wall opened with no feature (/buy, header chip, account
 * menu). Looked up through t() like TRIGGER_COPY, so locales without a
 * translation show English. */
const NO_FEATURE_SUBLINE = 'Everything free stays free. Pro adds the rest.';

/** The heading over the Pro list (HD 12314, R35 rec 2, Mr. Clawford's line in
 * all 13 locales): what stays free, then what Pro adds. It replaces "Everything
 * in Pro" rather than sitting above it, so the sheet does not get taller. */
const FREE_LINE = 'Import, 2D and 3D walk-through stay free. Pro adds:';
/** The same line on the web, where 3D is free for three minutes (lib/free3d.ts). */
const FREE_LINE_WEB = 'Import and 2D planning stay free. Pro adds:';
/** On the import wall, which has just stopped an import, and on the website while keeping
 * an imported plan needs Pro (lib/keepPlan.ts): no word about import being free. */
const FREE_LINE_IMPORT = '2D planning stays free. Pro adds:';
const UNLIMITED_3D = { icon: Box, label: 'Unlimited 3D view and walk-through' };
/** Headline and blurb when that time is up. */
const TIME_UP_COPY = {
  icon: Box,
  title: 'Keep going in 3D',
  blurb: 'Your 3 free minutes in 3D are up. Your plan is saved, and 2D stays free.',
};

/** The wall's words while saving an imported plan needs Pro (lib/keepPlan.ts, website, off by
 * default), or null: the usual ones. `held`: the open project, on the import wall the only one.
 * The walls that are about such a plan itself have theirs from resolveUpsellCopy. */
function keepCopyFor(trigger: ProTrigger | null, timeUp: boolean, held: HeldState | null): { title?: string; blurb: string } | null {
  if (!keepPlanOn()) return null;
  if (trigger === 'projects:new') return { blurb: KEEP_PLAN_WORDS.newProject };
  if (!held) return null;
  if (timeUp) return { blurb: KEEP_PLAN_WORDS.timeUp };
  if (trigger !== 'projects:import') return null;
  return held.state === 'locked'
    ? { title: KEEP_PLAN_WORDS.importLockedTitle, blurb: KEEP_PLAN_WORDS.importLocked }
    : { title: KEEP_PLAN_WORDS.importAnotherTitle, blurb: KEEP_PLAN_WORDS.importAnother };
}

/** Feature-triggered Pro purchase sheet (Play Billing on Android, Stripe-backed
 * RevenueCat Web Billing on configured desktop builds). */

/** The note sits above the plans: on a short phone the buyer, at the button, would miss it.
 * The button goes last: where the two do not fit together, the button is the one in view. */
const showNoteAndButton = (note: HTMLElement): void => {
  note.scrollIntoView?.({ block: 'nearest' });
  note.closest('.modal')?.querySelector('.pro-buy')?.scrollIntoView?.({ block: 'nearest' });
};

export default function ProUpsellModal() {
  const { upsellFeature, upsellTrigger, upsellOpen, closeUpsell, purchase, restore, busy, connecting, priceLabel, plans, signedOutPlans, pendingPlanID, checkoutHandoff, loadSignedOutPlans, isPro } = useProStore();
  const account = useAuthStore((s) => s.account);
  const authBusy = useAuthStore((s) => s.busy);
  const signIn = useAuthStore((s) => s.signIn);
  const t = useI18n();
  // The free way out of the "new project" wall. Its opener sets it; on every
  // other wall it is null and the link is not rendered.
  const upsellReplace = useProStore((s) => s.upsellReplace);
  const buyWait = useProStore((s) => s.buyWait);
  const setBuyWaitAuto = useProStore((s) => s.setBuyWaitAuto);
  const setBuyWaitPlan = useProStore((s) => s.setBuyWaitPlan);
  const setPendingPlan = useProStore((s) => s.setPendingPlan);
  // True while the replace confirm is up. The confirm sits on top of this sheet,
  // and Escape reaches both dialogs: it must answer the confirm only, so that
  // "Cancel" always lands back on the wall.
  const confirmingReplace = useRef(false);
  // The project wall that is open ("new project" or "import"), or null.
  const projectWall: ProWallReplaceFrom | null =
    upsellOpen && (PRO_WALL_REPLACE_FROM as readonly string[]).includes(upsellTrigger ?? '')
      ? (upsellTrigger as ProWallReplaceFrom) : null;
  // The one own project, by the name the confirm uses. Read when the wall opens, not per render.
  const soleName = useMemo(() => (projectWall ? projects.soleOwnProjectName() : null), [projectWall]);
  // Once each time a project wall opens for someone with one own project. The name
  // is from 1.23.10, when a large delete button was on both walls. Since 28 Dec 2026
  // it counts the wall alone, so the two can be compared (EXEC).
  useEffect(() => {
    if (projectWall && projects.soleOwnProjectId()) trackProWallDelete('delete_shown', projectWall);
  }, [projectWall]);
  const closeWall = () => {
    if (confirmingReplace.current) return;
    trackProWallClose(upsellTrigger ?? upsellFeature ?? 'direct');
    closeUpsell();
  };
  const replaceCurrent = async () => {
    // Capture first: closing the wall clears the store field.
    const replace = upsellReplace;
    if (!replace || confirmingReplace.current) return;
    confirmingReplace.current = true;
    if (projectWall) trackProWallDelete('delete_tap', projectWall);
    // 1.23.10 (the Boss, 15 Dec: "be honest"): the confirm says what happens in
    // plain words, names the project, and offers the free picture export first.
    const name = soleName;
    let choice: 'confirm' | 'alt' | 'cancel';
    try {
      choice = await choiceDialog(
        name ? t('Delete "{name}"?').replace('{name}', name) : t('Delete my project?'),
        name ? t('This deletes "{name}". It can\'t be undone.').replace('{name}', name) : t('This deletes your project. It can\'t be undone.'),
        { confirmLabel: t('Delete and start new'), altLabel: replace.openFirst ? t('Open it to save a picture first') : undefined, danger: true },
      );
    } finally {
      confirmingReplace.current = false;
    }
    // The wall may have closed another way while the confirm was up (Pro arrived,
    // web checkout): then the exit no longer applies, and nothing is emptied.
    if (choice === 'cancel' || useProStore.getState().upsellReplace !== replace) return;
    if (choice === 'alt') {
      // Nothing is deleted: the wall closes and the project opens as it is.
      closeUpsell();
      replace.openFirst?.();
      return;
    }
    // The only path that deletes: the explicit "Delete and start new". No event
    // from here: the replace function reports `delete_confirm:<wall>` itself.
    closeUpsell();
    replace();
  };

  // Not `!!upsellFeature`: the sheet also opens straight from the /buy page
  // with no feature, and then shows the plain Pro pitch — the feature hero
  // below is already conditional on `copy`.
  const open = upsellOpen && !isPro;
  // Funnel event: the wall was shown. Reports the trigger key, else the feature, else "direct" (/buy, header chip).
  useEffect(() => {
    if (open) trackEvent('pro_wall_shown', upsellTrigger ?? upsellFeature ?? 'direct');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire on the open transition only
  }, [open]);
  // Escape, focus handling and presence now live in <Modal>. Because the modal
  // stays mounted while it animates out, `upsellFeature` may already be null —
  // keep the last one so the closing frame still renders its copy instead of
  // blanking or crashing on the lookup below.
  const lastFeature = useRef<ProFeature | null>(upsellFeature);
  // Opened with no feature (/buy, header chip, the 3d_exit wall): forget the
  // last feature, or a wall seen earlier this session would lend it its copy.
  if (upsellFeature || upsellOpen) lastFeature.current = upsellFeature;
  const feature = upsellFeature ?? lastFeature.current;
  // Same for the trigger, but only while its feature is the one still showing.
  const lastTrigger = useRef<ProTrigger | null>(upsellTrigger);
  if (upsellFeature || upsellOpen) lastTrigger.current = upsellTrigger;
  const trigger = upsellFeature ? upsellTrigger : lastTrigger.current;

  const native = Capacitor.isNativePlatform();
  // The Android app keeps the 1.23.13 look of this sheet (HD 12320).
  const classic = classicProScreen();
  const webBilling = !native && isWebBillingConfigured();
  // Google Play and RevenueCat both support anonymous purchases. Do not put
  // Google authentication in front of Android checkout: it is a separate
  // provider with separate failure modes, and a failed sign-in otherwise means
  // Play Billing is never invoked. Link the RevenueCat customer afterward.
  // The web sells the same way since 27 Dec 2026 ("pay first", webCheckout.ts):
  // the plan button below opens the card form with no account. `needsAccount`
  // now only decides the plain button of the wall whose prices could not load.
  const requiresAccount = webBilling;
  const needsAccount = requiresAccount && !account;
  // Deliberately NOT `busy || authBusy`. `authBusy` also covers background
  // account sync, which has nothing to do with checkout — and while it was
  // folded in here, a sync that never settled rendered this sheet's primary
  // button as a bare spinner AND disabled it. The user could not buy, and had
  // pressed nothing: the button was already spinning when the sheet opened.
  // Each flag now gates only the action it actually describes — sign-in waits
  // on auth, buying and restoring wait on the Pro store.
  // A signed-out Continue tap stays busy through sign-in AND the checkout that follows.
  const actionBusy = checkoutHandoff || (needsAccount ? authBusy : busy);
  // Android (1.23.11): the buy tap's first try to reach Google Play failed and
  // the app is trying again before any sheet; say so instead of a bare spinner.
  const connectingLabel = actionBusy && connecting ? t('Connecting to Google Play…') : null;
  // Signed-out web shows the real prices before sign-in. They come from the
  // public catalogue and are only ever read; if they cannot load, `shownPlans`
  // stays empty and the wall is today's plain "Sign in with Google" button.
  useEffect(() => {
    if (open && webBilling && !account) void loadSignedOutPlans();
  }, [open, webBilling, account, loadSignedOutPlans]);
  const signedIn = !!account;
  const shownPlans = useMemo(
    () => wallPlans({ native, webBilling, signedIn, handoff: checkoutHandoff, plans, signedOutPlans }),
    [native, webBilling, signedIn, checkoutHandoff, plans, signedOutPlans]);
  const signedOutWall = isSignedOutPlanWall({ native, webBilling, signedIn });
  // Read when the sheet opens, not on every render: it tries the browser's storage.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `open` is the moment to look again
  const payFirst = useMemo(() => signedOutWall && canPayFirst(), [signedOutWall, open]);
  // Android sells the same monthly/yearly/lifetime ladder as the web build, so
  // the choice grid is no longer web-only. Gated on more than ONE plan so a
  // store that currently offers only the lifetime unlock — a country the
  // subscriptions are not live in, or a build predating them — still gets the
  // single "Unlock Pro — <price>" button rather than a grid of one.
  const showPlanChoices = (native || webBilling) && shownPlans.length > 1;
  // Signed-out web with exactly one plan on sale (today: Lifetime): no grid of one,
  // but the same Continue button with its price, so the price is seen before sign-in.
  const showSingleSignedOutPlan = !native && webBilling && shownPlans.length === 1 && (!signedIn || checkoutHandoff);
  const showContinue = showPlanChoices || showSingleSignedOutPlan;
  const [selectedPlanID, setSelectedPlanID] = useState<'monthly' | 'yearly' | 'lifetime' | null>(null);
  useEffect(() => {
    if (!showContinue) return;
    setSelectedPlanID((current) => shownPlans.some((plan) => plan.id === current)
      ? current
      : defaultPlanID(shownPlans, pendingPlanID, classic));
  }, [shownPlans, showContinue, pendingPlanID, classic]);
  // Android: a tap that waits for Google Play names its plan, and so does an
  // accepted offer: the screen always shows the plan the window will be for.
  const namedPlanID = useProStore(namedPlan);
  useEffect(() => {
    if (native && namedPlanID && shownPlans.some((plan) => plan.id === namedPlanID)) setSelectedPlanID(namedPlanID);
  }, [native, shownPlans, namedPlanID]);
  const choosePlan = (planID: 'monthly' | 'yearly' | 'lifetime'): void => {
    setSelectedPlanID(planID);
    if (!native) return;
    setPendingPlan(null);
    setBuyWaitPlan(planID);
  };
  const selectedPlan = shownPlans.find((plan) => plan.id === selectedPlanID) ?? null;
  // Android: the strip with the buy button. Its height keeps what is scrolled into view clear
  // of it (--pro-bar-h), and data-stuck gives it a soft edge while more of the sheet is below.
  const barRef = useRef<HTMLDivElement>(null);
  const measureBar = () => {
    const bar = barRef.current;
    const sheet = bar?.closest<HTMLElement>('.modal');
    if (!bar || !sheet) return;
    sheet.style.setProperty('--pro-bar-h', `${bar.offsetHeight}px`);
    const next = bar.nextElementSibling as HTMLElement | null;
    bar.toggleAttribute('data-stuck', !!next && next.offsetTop - bar.offsetTop - bar.offsetHeight > 1);
  };
  useLayoutEffect(measureBar);
  useEffect(() => {
    const bar = barRef.current;
    const sheet = bar?.closest<HTMLElement>('.modal');
    if (!open || !bar || !sheet) return;
    sheet.addEventListener('scroll', measureBar, { passive: true });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureBar);
    sizes?.observe(bar);
    sizes?.observe(sheet);
    return () => { sheet.removeEventListener('scroll', measureBar); sizes?.disconnect(); };
  }, [open]);
  // Android: the app itself chose another plan (an offer, a waiting purchase): focus goes with it.
  useEffect(() => {
    const at = document.activeElement;
    if (!classic || !open || !at?.classList.contains('pro-plan') || at.hasAttribute('data-autofocus')) return;
    at.parentElement?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the choice changes, never on Tab
  }, [open, selectedPlanID]);
  // Android: the note and the buy button stay in view when the note or the plans under it
  // change. Never on a scroll or a plan tap: the observer only reports a change of size.
  const noteRef = useRef<HTMLDivElement>(null);
  const noteShown = !!buyWait && (!buyWait.earlier || buyWait.back) && !actionBusy;
  const hasContinue = showContinue && !!selectedPlan;
  useEffect(() => {
    const note = noteRef.current;
    if (!open || !noteShown || !note) return;
    showNoteAndButton(note);
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(() => showNoteAndButton(note));
    sizes.observe(note);
    const grid = note.parentElement?.querySelector('.pro-plan-grid');
    if (grid) sizes.observe(grid);
    return () => sizes.disconnect();
  }, [open, noteShown, buyWait?.back, shownPlans.length, hasContinue]);
  // "Best value" has to be true at the prices the store actually returns.
  // Lifetime wins once it costs no more than two years of Yearly — at the
  // current Play prices (€7.99 a year, €14.99 lifetime, 28 Nov) it pays for itself in
  // well under two years, and a badge on Yearly would mislead.
  const bestValueID = useMemo(() => {
    const yearly = shownPlans.find((plan) => plan.id === 'yearly');
    const lifetime = shownPlans.find((plan) => plan.id === 'lifetime');
    if (
      yearly?.priceMicros && lifetime?.priceMicros && yearly.currency &&
      yearly.currency === lifetime.currency && lifetime.priceMicros <= yearly.priceMicros * 2
    ) {
      return 'lifetime';
    }
    return yearly ? 'yearly' : null;
  }, [shownPlans]);
  const comparison = useMemo(() => {
    const monthly = shownPlans.find((plan) => plan.id === 'monthly');
    const yearly = shownPlans.find((plan) => plan.id === 'yearly');
    if (!monthly?.priceMicros || !yearly?.priceMicros || !monthly.currency || monthly.currency !== yearly.currency) {
      return null;
    }
    const fullYear = monthly.priceMicros * 12;
    const saving = Math.round(((fullYear - yearly.priceMicros) / fullYear) * 100);
    if (saving <= 0) return null;
    const monthlyEquivalent = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: yearly.currency,
      maximumFractionDigits: 2,
    }).format(yearly.priceMicros / 12 / 1_000_000);
    return { saving, monthlyEquivalent };
  }, [shownPlans]);
  const lang = useLang((s) => s.lang);
  const shown = (en: string) => lang === 'en' || t(en) !== en;
  const limited3D = free3DLimited();
  const timeUp = limited3D && trigger === '3d_exit';
  // An imported plan that is not saved without Pro (lib/keepPlan.ts): other words.
  const held = useHeldState(trigger === 'projects:import' ? projects.soleOwnProjectId() : projects.getActiveId());
  const keepNow = keepCopyFor(trigger, timeUp, held);
  // As Pro arrives the plan is kept at once: the sheet keeps its words while it closes.
  const keepLast = useRef(keepNow);
  if (open) keepLast.current = keepNow;
  const keepCopy = open ? keepNow : keepLast.current;
  const baseCopy = timeUp ? TIME_UP_COPY : resolveUpsellCopy(feature, trigger, shown);
  const copy = baseCopy && keepCopy
    ? { ...baseCopy, title: keepCopy.title ?? baseCopy.title, blurb: keepCopy.blurb }
    : baseCopy;
  const keepWall = keepPlanWall(trigger);
  const freeLine = keepWall || (keepCopy && trigger !== 'projects:new') ? KEEP_PLAN_WORDS.freeLine
    : trigger === 'projects:import' || keepPlanOn() ? FREE_LINE_IMPORT : limited3D ? FREE_LINE_WEB : FREE_LINE;
  const Icon = copy?.icon;
  const buyLabel = needsAccount
    ? t('Sign in with Google')
    : native || (webBilling && account)
    ? `${t('Unlock Pro')}${priceLabel ? ` — ${priceLabel}` : ''}`
    : webBilling
      ? t('Sign in with Google')
      : t('Get the Android app');
  const purchaseAndOfferLink = async (planID?: 'monthly' | 'yearly' | 'lifetime') => {
    await purchase(planID);
    if (native && !account && accountsAvailable() && useProStore.getState().isPro) {
      toast.action(
        t('Pro is active on this device. Sign in to use it on web and other devices.'),
        { label: t('Sign in'), onClick: () => { void signIn(); } },
        'success',
      );
    }
  };
  const onPrimaryAction = needsAccount ? signInFromWall : purchaseAndOfferLink;
  // The wall this sheet was opened from, as pro_wall_shown named it.
  const wallFrom = upsellTrigger ?? upsellFeature ?? 'direct';
  // A plan only carries `originalPriceLabel` when a discount is genuinely
  // applied to the price beside it, so the struck-through price disappears by
  // itself when the offer ends rather than needing a second edit here.
  const offerPlan = shownPlans.find((plan) => plan.originalPriceLabel);
  // Web knows its ladder before sign-in; native only learns it from the store,
  // so fall back to the one-time claim until the plans are actually loaded.
  // Only claimed once the server has said it can record one for this account.
  const voiceTours = usePointsStore((s) => s.state?.available?.voice_tour === true);
  // Pro's points bundle, in AI plans; claimed only when the server has said
  // what it holds for this signed-in account (G7), never from a bundled number.
  const bundlePlans = usePointsStore((s) => proBundlePlans(s.state));
  const benefitList: { icon: typeof Crown; label: string; legacy?: string; feature?: ProFeature; plans?: number }[] = [
    ...CORE_BENEFITS,
    ...(limited3D && !timeUp ? [UNLIMITED_3D] : []),
    ...(bundlePlans !== null ? [{ icon: WandSparkles, label: '{plans} AI plans included', feature: 'aiPlans' as const, plans: bundlePlans }] : []),
    ...(voiceTours ? [{ icon: Mic, label: 'AI voice tours of your home' }] : []),
  ];
  // "Unlimited floors & projects" first, then the bullet that matches the wall the user hit, then the rest;
  // on Android plan export first instead of the projects line (orderBenefits).
  const benefits = [
    ...(timeUp ? [UNLIMITED_3D] : []),
    ...orderBenefits(benefitList, feature, classic),
    // Only claim what is on sale (Fable 25 Nov): several plans -> the choice; one Lifetime plan, or
    // native with its one-time unlock -> one-time; a single subscription or no prices -> no claim.
    ...(shownPlans.length > 1
      ? [{ icon: CalendarCheck, label: 'Monthly, yearly or lifetime — your choice' }]
      : (shownPlans.length === 1 ? shownPlans[0].id === 'lifetime' : native)
        ? [{ icon: BadgeCheck, label: 'One-time purchase — no subscription' }]
        : []),
  ];
  // The new label when this locale has it, else its translation of the old one.
  const benefitText = (b: { label: string; legacy?: string; plans?: number }) => {
    const translated = t(b.label).replace('{plans}', String(b.plans ?? ''));
    if (translated !== b.label || !b.legacy) return translated;
    const old = t(b.legacy);
    return old !== b.legacy ? old : b.label;
  };

  // The buy button and the line about renewal under it. On Android they are one strip
  // that stays at the bottom of the sheet until its place in the list is reached.
  const buyPart = (
    <>
      {!showPlanChoices && !showSingleSignedOutPlan && (
        <button
          className="btn primary pro-buy"
          onClick={() => {
            // Web buy tap (12314): only where the web sells Pro, not the "Get the Android app" link.
            if (webBilling) trackProBuyTap(wallFrom);
            void onPrimaryAction();
          }}
          disabled={actionBusy}
        >
          {actionBusy ? (
            connectingLabel ? <><span className="spin" />{connectingLabel}</> : <span className="spin" />
          ) : (
            <>
              <Sparkles className="icon" />
              {buyLabel}
            </>
          )}
        </button>
      )}
      {showContinue && selectedPlan && (
        <>
          <button
            className="btn primary pro-buy pro-continue"
            onClick={() => {
              // Web only: Android counts this tap as pro_wall_action buy_tap:<wall> (proStore.purchase).
              if (!native) trackProBuyTap(wallFrom);
              void (signedOutWall ? continueWithPlan(selectedPlan.id) : purchaseAndOfferLink(selectedPlan.id));
            }}
            disabled={actionBusy}
          >
            {actionBusy ? <span className="spin" /> : <Sparkles className="icon" />}
            {actionBusy
              ? connectingLabel ?? t('Processing {plan}…').replace('{plan}', t(selectedPlan.label))
              : t('Continue with {plan} — {price}').replace('{plan}', t(selectedPlan.label)).replace('{price}', selectedPlan.priceLabel)}
          </button>
          {signedOutWall && (
            <p className="pro-signin-note">
              {payFirst && selectedPlan.id === 'lifetime'
                ? t('Pay by card, no account needed. Sign in afterwards to use Pro on Android and other browsers.')
                : t('Sign in with Google to pay by card. Pro then works on web and Android.')}
            </p>
          )}
          <p className="pro-billing-terms">
            {selectedPlan.id === 'lifetime'
              ? t('One-time payment. No subscription.')
              : `${t('Subscription renews automatically until cancelled.')} ${t('Cancel anytime.')}`}
          </p>
        </>
      )}
    </>
  );
  // Above the buy button: the note about Google Play and the plans.
  const choicePart = (
    <>
      {buyWait && noteShown && (
        <div className="pro-wait" role="status" ref={noteRef}>
          <p>{buyWait.back
            ? t('Google Play is back. You can finish your purchase now.')
            : t('Google Play can’t be reached right now. You were not charged.')}</p>
          {!buyWait.back && (
            <label>
              <input type="checkbox" checked={buyWait.auto} onChange={(e) => setBuyWaitAuto(e.target.checked)} />
              <span>
                {t('Open the payment window as soon as it’s back')}
                <small>{t('You still confirm the payment there.')}</small>
              </span>
            </label>
          )}
        </div>
      )}
      {showPlanChoices ? (
        <div className="pro-plan-grid" aria-label="Choose a Pro plan">
          {shownPlans.map((plan) => (
            <button
              key={plan.id}
              className={`pro-plan${plan.id === bestValueID ? ' recommended' : ''}${selectedPlanID === plan.id ? ' selected' : ''}`}
              onClick={(e) => {
                choosePlan(plan.id);
                // Half behind the buy strip: bring it clear. In full view: nothing moves.
                if (classic) e.currentTarget.scrollIntoView?.({ block: 'nearest' });
              }}
              disabled={actionBusy}
              aria-label={`${plan.label} Pro plan, ${plan.priceLabel}`}
              aria-pressed={selectedPlanID === plan.id}
              // The sheet opens with focus on the preselected plan, not on Monthly,
              // so the focus ring never sits on a plan that isn't chosen.
              data-autofocus={selectedPlanID === plan.id ? '' : undefined}
            >
              {plan.id === bestValueID && <span className="pro-plan-badge">{t('Best value')}</span>}
              <span className="pro-plan-name">{t(plan.label)}</span>
              {plan.originalPriceLabel && (
                <span className="pro-offer-was">{plan.originalPriceLabel}</span>
              )}
              <strong>{plan.priceLabel}</strong>
              <small>
                {plan.id === 'monthly' ? t('per month') : plan.id === 'yearly' ? t('per year') : t('one payment')}
              </small>
              {plan.id === 'yearly' && comparison && (
                <small className="pro-plan-comparison">
                  {comparison.monthlyEquivalent}/{t('month')} · {t('Save')} {comparison.saving}%
                </small>
              )}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
  // Under the buy button: restore, sign in, and the ways out.
  const linksPart = (
    <>
      {(native || (webBilling && account)) && (
        <button className="pro-restore" onClick={restore} disabled={actionBusy}>
          {t('Restore purchase')}
        </button>
      )}
      {native && !account && accountsAvailable() && (
        <button
          className="pro-restore"
          onClick={() => { void signIn(); }}
          disabled={busy || authBusy}
        >
          {authBusy ? t('Signing in…') : t('Bought on web? Sign in to unlock Pro')}
        </button>
      )}
      {signedOutWall && showContinue && (
        // Web, signed out: the plan button sells. Someone who owns Pro
        // already (Android, or an earlier web purchase) signs in instead.
        <button
          className="pro-restore pro-have"
          onClick={() => { void signInFromWall(); }}
          disabled={actionBusy || authBusy}
        >
          {authBusy ? t('Signing in…') : t('Already have Pro? Sign in')}
        </button>
      )}
      {/* Referral-code entry removed — the test-user campaign is closed.
          Devices that already redeemed keep Pro (see lib/referral.ts). */}
      <button
        className="pro-later"
        onClick={() => {
          // Which wall was left (web and Android), never a plan or price.
          trackProWallLater(upsellTrigger ?? upsellFeature ?? 'direct');
          closeUpsell();
        }}
      >
        {keepWall ? t(keepWall.close) : t('Maybe later')}
      </button>
      {upsellReplace && (
        <button className="pro-replace" onClick={() => { void replaceCurrent(); }} disabled={actionBusy}>
          {t('Replace my current project')}
        </button>
      )}
    </>
  );

  return (
    <Modal open={open} onClose={closeWall} className={`pro-upsell${classic ? ' pro-classic' : ''}${keepPlanOn() ? ' keep-on' : ''}`} labelledBy="pro-title">
      <>
        <div className="pro-hero">
          <span className="pro-badge" id="pro-title">
            <Crown className="icon" /> {APP_NAME} Pro
          </span>
          {copy && Icon ? (
            <>
              <span className="pro-hero-icon">
                <Icon className="icon" />
              </span>
              <h2>{t(copy.title)}</h2>
              <p>{t(copy.blurb)}</p>
            </>
          ) : (
            /* Opened straight from /buy, with no feature to frame it. The
               benefits list below carries the pitch, so this only needs a
               heading — and it reuses a string every locale already has
               rather than adding two more to translate. */
            <>
              <span className="pro-hero-icon">
                <Crown className="icon" />
              </span>
              <h2>{t('Unlock Pro')}</h2>
              {!limited3D && shown(NO_FEATURE_SUBLINE) && <p>{t(NO_FEATURE_SUBLINE)}</p>}
            </>
          )}
        </div>
        {classic
          ? <p className="pro-benefits-title">{t('Everything in Pro')}</p>
          : <p className="pro-benefits-title pro-free-line">{shown(freeLine) || freeLine === KEEP_PLAN_WORDS.freeLine ? t(freeLine) : t('Everything in Pro')}</p>}
        <ul className="pro-benefits">
          {benefits.map((b) => {
            const BenefitIcon = b.icon;
            return (
              <li key={b.label}>
                <span className="pro-benefit-ico">
                  <BenefitIcon className="icon" />
                </span>
                <span>{benefitText(b)}</span>
              </li>
            );
          })}
        </ul>
        {offerPlan && (
          <p className="pro-offer">
            <span className="pro-offer-badge">{t('Limited time')}</span>
            <span className="pro-offer-was">{offerPlan.originalPriceLabel}</span>
            <strong>{offerPlan.priceLabel}</strong>
          </p>
        )}
        {classic ? (
          // Three plain blocks: the strip is the sheet's own child, so it sticks over the whole sheet.
          <>
            {(noteShown || showPlanChoices) && <div className="pro-actions">{choicePart}</div>}
            <div className="pro-buybar" ref={barRef}>{buyPart}</div>
            <div className="pro-actions pro-more">{linksPart}</div>
          </>
        ) : (
          <div className="pro-actions">
            {choicePart}
            {buyPart}
            {linksPart}
          </div>
        )}
      </>
    </Modal>
  );
}
