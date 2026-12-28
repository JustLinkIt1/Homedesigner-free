// A test's own folder in the system's temp folder goes when the test ends, also when it
// fails. On Windows nothing else empties that folder, and it filled the disk (28 Dec 2026).
import { rmSync } from 'node:fs';

export function removeAtExit(dir) {
  process.on('exit', () => {
    // A file still in use must not turn a green test red.
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the next clean-up has it */ }
  });
}
