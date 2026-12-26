// Android can close the app while its file window is open (low memory). The app
// then starts again on the home screen, and the file the person chose went
// nowhere: Capacitor's own listener for it died with the old page. MainActivity
// keeps the answer; this asks for it once at start-up (1.23.18).
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAndroidApp } from './platform';

interface ReturnedFilePlugin {
  /** The import window is about to open the file window, for this project. */
  expect(options: { project: string }): Promise<void>;
  /** What the file window answered to a start of the app that is gone. */
  take(): Promise<{ returned: boolean; project?: string; uri?: string; name?: string; type?: string }>;
}
const ReturnedFile = registerPlugin<ReturnedFilePlugin>('ReturnedFile');

export interface ReturnedImport {
  project: string;
  /** null: the person came back without a file. */
  file: File | null;
  /** A file was chosen, but it could not be read any more. */
  lost: boolean;
}

export function expectImportFile(project: string | null): void {
  if (!isAndroidApp()) return;
  try { ReturnedFile.expect({ project: project ?? '' }).catch(() => { /* the import works without it */ }); } catch { /* same */ }
}

let asked: Promise<ReturnedImport | null> | null = null;

/** Once per start: the import that was under way when Android closed the app. */
export function takeReturnedImport(): Promise<ReturnedImport | null> {
  asked ??= (async () => {
    if (!isAndroidApp()) return null;
    let got: Awaited<ReturnType<ReturnedFilePlugin['take']>>;
    try { got = await ReturnedFile.take(); } catch { return null; }
    if (!got?.returned) return null;
    const project = got.project ?? '';
    if (!got.uri) return { project, file: null, lost: false };
    try {
      const response = await fetch(Capacitor.convertFileSrc(got.uri));
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      if (blob.size === 0) throw new Error('empty');
      return { project, file: new File([blob], got.name || 'plan', { type: got.type || blob.type }), lost: false };
    } catch (err) {
      console.error(err);
      return { project, file: null, lost: true };
    }
  })();
  return asked;
}
