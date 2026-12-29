// The logo animation at the start. It never plays by itself, not even on the
// very first open (the Boss, 29 Dec 2026: "get rid of the video on first open").
// People who like it can switch it on in Settings.
const KEY = 'hd-intro-enabled';

export function introEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setIntroEnabled(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* private mode — ignore */
  }
}
