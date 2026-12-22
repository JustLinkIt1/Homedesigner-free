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

/** Return the next live-view deadline in ms, or null to defer this draw.
 * Allow 2 ms of vsync jitter. Carry small timing errors forward to avoid
 * drifting below 30 fps, but never try to catch up after a slow frame. */
export function nextAndroidFrame(now: number, due: number): number | null {
  if (now + 2 < due) return null;
  return Math.max(due, now - 2) + 1000 / 30;
}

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
 * GPU detection (1.22.94), ported from Battle Crew's deviceProfile.ts, where it
 * brought the Android ANR rate down.
 *
 * Play vitals (Dec 2026) traced HomeDesigner's ANRs to the WebView's GPU thread
 * stalling in the phone's driver: PowerVR GE8320-class parts (POCO C61, Oppo
 * A17, Itel P40, Redmi A2), small Malis and old Adrenos. CPU count and RAM do
 * not find those GPUs, the GPU's own name does. So the native app asks WebGL
 * for it ONCE, at startup before any canvas exists (primeGpuName in main.tsx),
 * and keeps it in localStorage, so later launches create no extra context at
 * all. That is what keeps clear of the old problem here: a throwaway context
 * created during render, next to the live catalog canvases, destabilised the
 * catalog list.
 *
 * Android Auto: a GPU on the strong list (and not a 4 GB phone) gets full touch
 * quality; everything else, including an unknown GPU, stays on low. A device
 * whose 3D view froze once (markStruggled) drops to low for good. Settings can
 * still overrule all of it.
 */
export const WEAK_GPU = /PowerVR|Mali-(4\d\d|T\d+|G31|G51|G52|G57 MC[12]|G7[12](?! MP(?:[5-9]|\d\d)))\b|Adreno \(TM\) (3\d\d|4\d\d|50\d|51\d|53\d|60\d|61[0-2])\b/i;
/** Snapdragon 845+ (Adreno 630+), Mali G76/G77/G78, big G71/G72, G6xx-G9xx
 * from MC3 up (Dimensity 8000/9000, Tensor), Immortalis and Samsung Xclipse. */
export const GOOD_GPU = /Adreno \(TM\) (6[3-9]\d|[7-9]\d\d)\b|Mali-G(7[6-9]|7[12] MP(?:[5-9]|\d\d))\b|Mali-G[6-9]\d\d(?! MC[12]\b)|Immortalis|Xclipse/i;

const GPU_KEY = 'hd-gpu';
const STRUGGLED_KEY = 'hd-gpu-struggled';
let gpuName: string | undefined;

/** The GPU's name as WebGL reports it; '' where it will not say. */
export function gpuRenderer(): string {
  if (gpuName !== undefined) return gpuName;
  try {
    const cached = localStorage.getItem(GPU_KEY);
    if (cached) return (gpuName = cached);
  } catch {
    /* private mode */
  }
  gpuName = '';
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') ?? canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      gpuName = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    /* no WebGL */
  }
  try {
    if (gpuName) localStorage.setItem(GPU_KEY, gpuName);
  } catch {
    /* private mode */
  }
  return gpuName;
}

/** Call once at startup, before React mounts any canvas (native Android only). */
export function primeGpuName(): void {
  if (typeof document === 'undefined' || Capacitor.getPlatform() !== 'android') return;
  gpuRenderer();
}

function struggled(): boolean {
  try {
    return localStorage.getItem(STRUGGLED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Keep the low tier at 1x and smooth geometry in the existing WebGL pass.
 * Budget for a typical 4-sample color + depth buffer on a phone. Use only
 * the startup GPU probe, never create a second context to decide this. */
export function liveSampling(tier: PerfTier, pixels: number, froze = struggled(), gpu = gpuName ?? '') {
  if (tier !== 'low') return { antialias: true, minScale: 0.5 };
  const antialias = pixels > 0 && pixels <= 500_000 && !froze && !WEAK_GPU.test(gpu);
  // OrbitControls triggers regression on every change, even on a fast frame.
  return { antialias, minScale: antialias ? 0.82 : 0.6 };
}

/** This device's 3D view froze: Auto uses low from the next launch on. */
export function markStruggled(): void {
  try {
    localStorage.setItem(STRUGGLED_KEY, '1');
  } catch {
    /* private mode */
  }
}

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
  gpu = '',
  froze = false,
}: {
  nativeAndroid: boolean;
  touch: boolean;
  cores: number;
  memory: number;
  gpu?: string;
  froze?: boolean;
}): PerfTier {
  if (froze) return 'low';
  if (nativeAndroid) {
    // Unknown or weak GPU, or a 4 GB phone: low. Only a GPU we know copes gets
    // shadows; a wrong 'low' costs polish, a wrong 'high' costs an ANR.
    if (!gpu || WEAK_GPU.test(gpu)) return 'low';
    if (memory > 0 && memory <= 4) return 'low';
    return GOOD_GPU.test(gpu) ? 'high' : 'low';
  }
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
  const nativeAndroid = Capacitor.getPlatform() === 'android';

  return (detected = autoTierForDevice({
    nativeAndroid,
    touch: isTouch(),
    cores,
    memory: mem,
    gpu: nativeAndroid ? gpuRenderer() : '',
    froze: struggled(),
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
  /** drei ContactShadows: draws the scene again plus blur passes, every frame.
   *  Touch tiers paint the same shade under each item instead (ItemShade). */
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
        contactShadows: !touch, post: false, envResolution: 128,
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
        contactShadows: !touch,
        post: !touch,
        envResolution: touch ? 128 : 256,
        derivedNormals: true,
        maxDpr: 2,
      };
  }
}
import { Capacitor } from '@capacitor/core';
