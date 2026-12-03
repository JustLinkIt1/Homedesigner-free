import { useDesign } from '../../store/designStore';
import { useTheme, canvasColors } from '../../lib/theme';

/** Paper white behind the plan when textures are off. */
export const DRAWING_PAPER = '#ffffff';
/** Solid wall fill for the line drawing. */
export const DRAWING_WALL = '#1b1f24';

/**
 * Inks for the 2D plan. With textures switched off the plan is a line drawing
 * on white paper whatever the app theme, so it always takes the light inks.
 */
export function useCanvasColors() {
  const theme = useTheme((t) => t.theme);
  const drawing = !useDesign((s) => s.showTextures);
  return canvasColors(drawing ? 'light' : theme);
}
