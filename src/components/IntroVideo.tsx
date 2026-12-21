import { useEffect, useRef, useState } from 'react';
import { markIntroPlayed, shouldPlayIntro } from '../lib/introPref';
import { useI18n } from '../lib/i18n';
import { markIntroSettled } from '../lib/introGate';

/**
 * Full-screen animated-logo intro shown automatically once per installation.
 * After that first play it defaults off; users can opt into replaying it on cold
 * launches from Settings.
 */
const SESSION_KEY = 'hd-intro-seen';
// Module-scoped so it survives React StrictMode's dev remount (which would
// otherwise re-mount a fresh component). Set only once the intro is dismissed,
// keeping the useState initializer pure (StrictMode double-invokes it).
let played = false;

export default function IntroVideo() {
  const t = useI18n();
  const prefersReduced =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Pure read: show unless the user prefers reduced motion or it has already
  // played this session (module flag, or persisted across a reload).
  const [show, setShow] = useState(() => {
    if (prefersReduced || played || !shouldPlayIntro()) return false;
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return false;
    } catch {
      /* private mode — just show it this once */
    }
    return true;
  });
  const [closing, setClosing] = useState(false);
  const [bg, setBg] = useState('#0a0d14');
  const videoRef = useRef<HTMLVideoElement>(null);

  const dismiss = () => {
    played = true;
    markIntroPlayed();
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      /* ignore */
    }
    setClosing(true);
    setTimeout(() => setShow(false), 420);
  };

  // Gone (finished, skipped, or never shown this launch): the onboarding may show.
  useEffect(() => {
    if (!show) markIntroSettled();
  }, [show]);

  useEffect(() => {
    if (!show) return;
    // Safety net: never let a stalled/broken video trap the user on the splash.
    const hardStop = setTimeout(dismiss, 7000);
    return () => clearTimeout(hardStop);
  }, [show]);

  if (!show) return null;

  // Sample the top-left pixel once there's a frame, and match the backdrop to it
  // so a square clip on a tall screen has no jarring letterbox bars.
  const matchBackdrop = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      // The clip's own corner, not a scaled-down frame: shrinking the whole
      // frame to 8x8 put the sample a fifth of the way in, inside the blue
      // logo tile, so the backdrop never matched the white card around it.
      ctx.drawImage(v, 2, 2, 4, 4, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      const next = `rgb(${r}, ${g}, ${b})`;
      setBg((prev) => (prev === next ? prev : next));
    } catch {
      /* tainted canvas / not ready — keep the default backdrop */
    }
  };

  return (
    <div
      className={`intro-video ${closing ? 'closing' : ''}`}
      style={{ background: bg }}
      onClick={dismiss}
      role="button"
      aria-label="Skip intro"
    >
      <video
        ref={videoRef}
        src={`${import.meta.env.BASE_URL}intro.mp4`}
        autoPlay
        muted
        playsInline
        // preload the whole clip so playback is smooth from the first frame
        preload="auto"
        onLoadedData={matchBackdrop}
        onPlaying={matchBackdrop}
        // The clip opens on solid blue and settles on a white card. Sampled
        // once, the backdrop stayed blue and left the logo in a white band
        // across a blue phone screen, so keep following the clip's corner.
        onTimeUpdate={matchBackdrop}
        onEnded={dismiss}
        onError={dismiss}
      />
      <button
        className="intro-skip"
        onClick={(e) => {
          e.stopPropagation();
          dismiss();
        }}
      >
        {t('Skip')}
      </button>
    </div>
  );
}
