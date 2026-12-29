import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { FURNITURE_SPRITES, spriteUrl } from '../data/furnitureSprites';

/** The picture of a piece seen from straight above, for the 2D plans: a cloud
 *  piece brings its own, a built-in one has it in public/sprites. */
export function topPicture(type: string): string | undefined {
  return CATALOG_BY_TYPE[type]?.model?.topUrl ?? (FURNITURE_SPRITES.has(type) ? spriteUrl(type) : undefined);
}
