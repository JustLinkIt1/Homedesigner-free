import { useEffect, useRef, type RefObject } from 'react';

/**
 * Close a popover when a press lands outside it.
 *
 * Listens to `pointerdown`, not `mousedown`. On the iPad (WKWebView, 1.22.99)
 * the Render image menu over the 3D view opened and was gone about a quarter of
 * a second later, every time (the Boss's screen recording, 12 Dec): iOS sends a
 * tap's compatibility mouse events on its own schedule, so a late `mousedown`
 * could reach the document after React had already opened the menu. A
 * `pointerdown` belongs to the press itself and always comes before the click
 * that opens the menu.
 */
export function useOutsidePress(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current();
    };
    // Escape closes it too (1.23.5): screen readers can send a button's click
    // with no press, which no longer closes the menu (guardedToggle below).
    const onKey = (e: KeyboardEvent) => {
      if (isCloseKey(e.key)) closeRef.current();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, ref]);
}

/** Keys that close an open popover. */
export function isCloseKey(key: string): boolean {
  return key === 'Escape' || key === 'Esc';
}

/** Whether the menu button has been pressed again since its menu opened. */
export interface ToggleGuard { pressedSinceOpen: boolean }

export function newToggleGuard(): ToggleGuard {
  return { pressedSinceOpen: false };
}

/** Call from the button's `pointerdown`, and its `keydown` for Enter / Space:
 *  a real press, which every deliberate tap or key has and a duplicated click
 *  of the opening tap does not. */
export function notePress(guard: ToggleGuard): void {
  guard.pressedSinceOpen = true;
}

/** `keydown` keys that activate a button (and so close an open menu). */
export function isActivationKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

/**
 * Toggle for a menu button. A click on the open menu's button closes it only
 * if the button was really pressed again since the menu opened; a click with
 * no press of its own is the opening tap delivered twice and leaves it open.
 * 1.23.0 used a 400 ms window instead, so a duplicate that arrived late (a slow
 * phone, iOS delivering a tap's mouse events on its own schedule, a busy test
 * PC) still closed the menu (13 Dec: smoke red twice on exactly that). How late
 * the duplicate comes no longer matters. Returns the next open state.
 */
export function guardedToggle(open: boolean, guard: ToggleGuard): boolean {
  if (open) return !guard.pressedSinceOpen;
  guard.pressedSinceOpen = false;
  return true;
}
