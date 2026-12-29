// Android can close the app while its file window is open (low memory). The app
// then starts again on the home screen, and the file the person chose went
// nowhere: Capacitor's own listener for it died with the old page. MainActivity
// keeps the answer; this asks for it once at start-up (1.23.18).
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAndroidApp } from './platform';

interface ReturnedFilePlugin {
  /** The import window is about to open the file window, for this project. */
  expect(options: { project: string }): Promise<void>;
  /** Whether a start of the app that is gone was waiting for a file, and what came.
   *  `pending`: the file window is still in front. Answers at once. */
  take(): Promise<{ returned: boolean; pending?: boolean; project?: string; file?: boolean }>;
  /** Copies that file into the app's own cache (cleared at each start). */
  read(): Promise<{ path?: string; name?: string; type?: string }>;
}
const ReturnedFile = registerPlugin<ReturnedFilePlugin>('ReturnedFile');

export interface ReturnedImport {
  project: string;
  /** The chosen file, or null when it cannot be read any more. No `read`: the
   *  person came back without a file. */
  read?: () => Promise<File | null>;
}

export function expectImportFile(project: string | null): void {
  if (!isAndroidApp()) return;
  try { ReturnedFile.expect({ project: project ?? '' }).catch(() => { /* the import works without it */ }); } catch { /* same */ }
}

async function readReturned(): Promise<File | null> {
  try {
    const got = await ReturnedFile.read();
    if (!got.path) return null;
    const response = await fetch(Capacitor.convertFileSrc(got.path));
    if (!response.ok) return null;
    const blob = await response.blob();
    return blob.size > 0 ? new File([blob], got.name || 'plan', { type: got.type || blob.type }) : null;
  } catch (err) {
    console.error(err);
    return null;
  }
}

const PENDING_WAIT_MS = 1000;
const PENDING_TRIES = 600; // ten minutes, then an answer is not coming
let asked: Promise<ReturnedImport | null> | null = null;

/** Once per start: the import that was under way when Android closed the app. */
export function takeReturnedImport(): Promise<ReturnedImport | null> {
  asked ??= (async () => {
    if (!isAndroidApp()) return null;
    try {
      for (let tries = 0; tries < PENDING_TRIES; tries++) {
        const got = await ReturnedFile.take();
        if (got.returned) return { project: got.project ?? '', ...(got.file ? { read: readReturned } : {}) };
        if (!got.pending) return null;
        await new Promise((resolve) => setTimeout(resolve, PENDING_WAIT_MS));
      }
      return null;
    } catch {
      return null;
    }
  })();
  return asked;
}
