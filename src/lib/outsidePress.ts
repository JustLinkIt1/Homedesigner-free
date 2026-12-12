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
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, ref]);
}

/** How soon after opening a second click on the same button is treated as a
 * duplicate of the opening tap rather than a request to close. */
export const REOPEN_GUARD_MS = 400;

/**
 * Toggle for a menu button that ignores a close arriving within
 * REOPEN_GUARD_MS of the open, so one tap delivered twice cannot open and
 * immediately close the menu. Returns the next open state.
 */
export function guardedToggle(open: boolean, openedAt: { current: number }, now = performance.now()): boolean {
  if (open) return now - openedAt.current < REOPEN_GUARD_MS;
  openedAt.current = now;
  return true;
}
