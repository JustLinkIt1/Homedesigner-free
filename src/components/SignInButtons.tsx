import Modal from './Modal';
import { LogIn } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { appleSignInAvailable, googleSignInAvailable } from '../lib/googleAuth';
import { useI18n } from '../lib/i18n';

function AppleMark() {
  return (
    <svg className="apple-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285f4" d="M21.8 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.3c1.9-1.8 3-4.4 3-7.6Z" />
      <path fill="#34a853" d="M12 22c2.7 0 5-.9 6.7-2.3l-3.3-2.6c-.9.6-2.1 1-3.4 1-2.6 0-4.8-1.8-5.6-4.2H3v2.7A10 10 0 0 0 12 22Z" />
      <path fill="#fbbc05" d="M6.4 14a6 6 0 0 1 0-3.9V7.4H3a10 10 0 0 0 0 9.1L6.4 14Z" />
      <path fill="#ea4335" d="M12 5.9c1.5 0 2.8.5 3.9 1.5l2.9-2.8A9.7 9.7 0 0 0 12 2a10 10 0 0 0-9 5.5l3.4 2.7C7.2 7.7 9.4 5.9 12 5.9Z" />
    </svg>
  );
}

/**
 * The sign-in buttons for the iPhone app: Sign in with Apple first and at
 * least as prominent as Google (App Store guideline 4.8), then Google when
 * this build has an iOS Google client. Android and the web keep their single
 * Google button and never render this.
 */
export function SignInButtons({ onPick }: { onPick?: () => void }) {
  const t = useI18n();
  const signIn = useAuthStore((s) => s.signIn);
  const busy = useAuthStore((s) => s.busy);
  return (
    <div className="signin-buttons">
      {appleSignInAvailable() && (
        <button className="btn apple-signin" onClick={() => { onPick?.(); void signIn('apple'); }} disabled={busy}>
          <AppleMark />
          {busy ? t('Signing in…') : t('Sign in with Apple')}
        </button>
      )}
      {googleSignInAvailable() && (
        <button className="btn google-signin" onClick={() => { onPick?.(); void signIn('google'); }} disabled={busy}>
          <GoogleMark />
          {busy ? t('Signing in…') : t('Sign in with Google')}
        </button>
      )}
    </div>
  );
}

/** Opened by `signIn()` without a provider in the iPhone app (authStore). */
export default function SignInChooser() {
  const t = useI18n();
  const open = useAuthStore((s) => s.chooserOpen);
  const close = useAuthStore((s) => s.closeChooser);
  return (
    <Modal open={open} onClose={close} className="signin-chooser" labelledBy="signin-chooser-title">
      <>
        <div className="modal-head" id="signin-chooser-title">
          <LogIn className="icon" /> {t('Sign in')}
        </div>
        <div className="modal-body">
          <SignInButtons onPick={close} />
          <small className="account-menu-note">{t('Sync plans and Pro access across your devices.')}</small>
        </div>
      </>
    </Modal>
  );
}
