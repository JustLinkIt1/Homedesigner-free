/// <reference types="vite/client" />

declare module '*?url' {
  const src: string;
  export default src;
}

/** package.json version, injected by Vite `define` (see vite.config.ts). */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** '1' turns the one-time web second offer on (src/lib/secondOffer.ts). Off when unset. */
  readonly VITE_SECOND_OFFER?: string;
  /** RevenueCat offering id holding the second offer's Lifetime package. Default 'second_offer'. */
  readonly VITE_SECOND_OFFER_OFFERING?: string;
  /** '1' turns the first-open onboarding questions on (src/lib/onboarding.ts). Off when unset. */
  readonly VITE_ONBOARDING?: string;
}
