// The home screens' answer to the Android back button: close an open article
// or template page, then return to the Home tab, before the app may exit.
let handler: (() => boolean) | null = null;

export function setHomeBack(fn: (() => boolean) | null): void {
  handler = fn;
}

export function runHomeBack(): boolean {
  return handler ? handler() : false;
}
