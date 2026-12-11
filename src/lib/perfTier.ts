/**
 * 3D quality tiering.
 *
 * The viewer used to branch on a single `matchMedia('(pointer: coarse)')` check,
 * which meant *every* touch device — including current flagship phones and iPads —
 * lost real-time shadows, contact shadows, soft shadows and post-processing
 * outright. That is most of the app's audience, since HomeDesigner ships on
 * Android: the sun and shadow work is invisible to them.
 *
 * So we grade the device instead of asking "is it touch?", and let the user
 * override the guess. Detection is deliberately conservative — when we can't
 * tell, a touch device lands on 'mid' (shadows, no post-processing) rather than
 * 'high', because a wrong 'high' costs frames while a wrong 'mid' only costs
 * a little polish.
 */

export type PerfTier = 'low' | 'mid' | 'high';
/** What the user picked in Settings. 'auto' defers to detection. */
export type QualityPref = 'auto' | 'low' | 'mid' | 'high';

const QUALITY_KEY = 'hd-quality';

export function qualityPref(): QualityPref {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    if (v === 'low' || v === 'mid' || v === 'high') return v;
  } catch {
    /* private mode */
  }
  return 'auto';
}

export function setQualityPref(v: QualityPref): void {
  try {
    if (v === 'auto') localStorage.removeItem(QUALITY_KEY);
    else localStorage.setItem(QUALITY_KEY, v);
  } catch {
    /* private mode */
  }
}

const isTouch = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia &&
  window.matchMedia('(pointer: coarse)').matches;

/**
 * NB: we deliberately do NOT sniff `WEBGL_debug_renderer_info` here.
 * Doing so means creating a throwaway WebGL context during render, and this app
 * already runs several live canvases at once (the main scene plus a preview
 * canvas per catalog item). Browsers cap concurrent contexts, and the extra
 * create/lose churn destabilised the catalog list badly enough to fail the smoke
 * suite. Core count, memory and pointer type are coarser but cost nothing and
 * cannot perturb the renderer — and the user can always override in Settings.
 */

/**
 * iOS: WebKit names every GPU "Apple GPU", and hardwareConcurrency/deviceMemory
 * say little, so the native shell (HDBridgeViewController in AppDelegate.swift)
 * hands us the model id, e.g. "iPad11,6", and we grade by chip. An iPad 8th gen
 * (A12) on 'mid' (shadows at full retina size on a 10" screen) lagged, 11 Dec 2026.
 *   iPhone: A15+ (iPhone14,x and up) high, A13/A14 mid, older low.
 *   iPad: M-series high; A12X/Z, A14, A15, A16, A17 Pro mid; A13 and older low.
 * Returns null when the id is missing or not one we know.
 */
export function iosTierForModel(model: string): PerfTier | null {
  const m = /^(iPhone|iPad)(\d+),(\d+)$/.exec(model);
  if (!m) return null;
  const major = Number(m[2]);
  const minor = Number(m[3]);
  if (m[1] === 'iPhone') {
    if (major >= 14) return 'high';
    if (major >= 12) return 'mid';
    return 'low';
  }
  if (major <= 7) return 'low';
  if (major === 8) return 'mid'; // A12X / A12Z iPad Pro
  if (major <= 12) return 'low'; // A12 (iPad 8th gen, Air 3, mini 5), A13 (iPad 9th gen)
  if (major === 13) return [1, 2, 18, 19].includes(minor) ? 'mid' : 'high'; // A14 Air 4 / iPad 10th gen vs M1
  if (major === 14) return minor <= 2 ? 'mid' : 'high'; // mini 6 (A15) vs M2
  if (major === 15) return minor >= 7 ? 'mid' : 'high'; // iPad 11th gen (A16) vs Air M3
  if (major === 16) return minor <= 2 ? 'mid' : 'high'; // mini A17 Pro vs M4
  return 'high';
}

function iosModel(): string {
  const w = typeof window !== 'undefined' ? (window as Window & { __HD_MODEL?: string }) : undefined;
  return w?.__HD_MODEL ?? '';
}

const isIPad = () => iosModel().startsWith('iPad');

let detected: PerfTier | null = null;

export function autoTierForDevice({
  nativeAndroid,
  touch,
  cores,
  memory,
}: {
  nativeAndroid: boolean;
  touch: boolean;
  cores: number;
  memory: number;
}): PerfTier {
  // Play vitals showed WebView GPU stalls in HardwareRenderer on both budget
  // and nominally mid-range Android devices. CPU count and RAM are not useful
  // GPU capability signals, so Auto must favour stability in the native app.
  // Users can still explicitly choose Medium/High in Settings.
  if (nativeAndroid) return 'low';
  if (!touch) return 'high';
  if (cores <= 4 || (memory > 0 && memory <= 2)) return 'low';
  if (cores >= 8 && (memory === 0 || memory >= 6)) return 'high';
  return 'mid';
}

/** Grade this device once per page load. */
export function detectTier(): PerfTier {
  if (detected) return detected;

  if (typeof navigator === 'undefined') return (detected = 'high');

  if (Capacitor.getPlatform() === 'ios') {
    const byModel = iosTierForModel(iosModel());
    if (byModel) return (detected = byModel);
  }

  const cores = navigator.hardwareConcurrency ?? 0;
  // Non-standard but widely available on Chrome/Android, which is our main target.
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0;

  return (detected = autoTierForDevice({
    nativeAndroid: Capacitor.getPlatform() === 'android',
    touch: isTouch(),
    cores,
    memory: mem,
  }));
}

/** The tier actually in force, honouring the user's Settings override. */
export function activeTier(): PerfTier {
  const pref = qualityPref();
  return pref === 'auto' ? detectTier() : pref;
}

export interface TierCaps {
  tier: PerfTier;
  /** Real-time sun shadows. */
  shadows: boolean;
  shadowMapSize: number;
  /** drei SoftShadows (PCSS) — desktop-class only, it's a shader-heavy patch. */
  softShadows: boolean;
  contactShadows: boolean;
  /** N8AO + Bloom + ACES composer. */
  post: boolean;
  envResolution: number;
  /** Derive normal maps from albedo (A5) — skipped on low to save CPU/memory. */
  derivedNormals: boolean;
  maxDpr: number;
}

export function tierCaps(tier: PerfTier, touch = isTouch(), ipad = isIPad()): TierCaps {
  switch (tier) {
    case 'low':
      return {
        tier, shadows: false, shadowMapSize: 0, softShadows: false,
        contactShadows: false, post: false, envResolution: 128,
        derivedNormals: false, maxDpr: 1,
      };
    case 'mid':
      return {
        tier, shadows: true, shadowMapSize: 1024, softShadows: false,
        contactShadows: true, post: false, envResolution: 128,
        // A 10-13" iPad at full retina size is ~3.5 million pixels a frame.
        derivedNormals: true, maxDpr: ipad ? 1.5 : 2,
      };
    default:
      return {
        tier,
        shadows: true,
        shadowMapSize: touch ? 1024 : 2048,
        // PCSS and the composer stay off on touch even at 'high': they are the
        // two things that have actually broken drivers in the field.
        softShadows: !touch,
        contactShadows: true,
        post: !touch,
        envResolution: touch ? 128 : 256,
        derivedNormals: true,
        maxDpr: 2,
      };
  }
}
import { Capacitor } from '@capacitor/core';
