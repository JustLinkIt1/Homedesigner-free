import { create } from 'zustand';
import { useDesign } from '../../store/designStore';
import { useTheme, canvasColors } from '../../lib/theme';

/** Paper white behind the plan when textures are off. */
export const DRAWING_PAPER = '#ffffff';
/** Solid wall fill for the line drawing. */
export const DRAWING_WALL = '#1b1f24';

/** On while the plan is being put on paper: the dark theme's pale inks cannot be read there. */
export const usePaper = create<{ on: boolean }>(() => ({ on: false }));

/**
 * Inks for the 2D plan. With textures switched off the plan is a line drawing
 * on white paper whatever the app theme, so it always takes the light inks.
 */
export function useCanvasColors() {
  const theme = useTheme((t) => t.theme);
  const drawing = !useDesign((s) => s.showTextures);
  const paper = usePaper((s) => s.on);
  return canvasColors(drawing || paper ? 'light' : theme);
}
