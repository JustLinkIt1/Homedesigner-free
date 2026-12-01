// "Check with a second length" after a photo import (1.22.61, EXEC cycle 481).
// The import dialog sets a plan's scale from one typed real-world width. When
// that plan is a photo, Canvas2D offers the same second-length check it runs
// after the Measure tool's 'Set scale'. UI state only: nothing here is saved
// with the project.
import { create } from 'zustand';
import { backgroundFormatFor } from './backgroundBudget';

/** Offer the check only for a photo/image (not a PDF page, never DXF/DWG)
 *  whose scale came from a width the user set in the import dialog. */
export function offersImportScaleCheck(file: { name: string; type: string }, widthTyped: boolean): boolean {
  if (/\.(dxf|dwg)$/i.test(file.name)) return false;
  return widthTyped && backgroundFormatFor(file) === 'jpeg';
}

interface ImportScaleCheckState {
  /** `src` of the imported background the check is waiting for, or null. */
  offerFor: string | null;
  /** Called by ImportDialog when a raster import is committed. */
  noteImport: (file: { name: string; type: string }, widthTyped: boolean, src: string) => void;
  /** Taken by Canvas2D when it opens the card, and by 'Not now'. */
  clear: () => void;
}
export const useImportScaleCheck = create<ImportScaleCheckState>((set) => ({
  offerFor: null,
  noteImport: (file, widthTyped, src) => set({ offerFor: offersImportScaleCheck(file, widthTyped) ? src : null }),
  clear: () => set((s) => (s.offerFor === null ? s : { offerFor: null })),
}));
