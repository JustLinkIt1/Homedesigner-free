import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { FURNITURE_SPRITES, spriteUrl } from '../data/furnitureSprites';

/** The picture of a piece seen from straight above, for the 2D plans: a cloud
 *  piece brings its own, a built-in one has it in public/sprites. */
export function topPicture(type: string, pose = 0): string | undefined {
  const model = CATALOG_BY_TYPE[type]?.model;
  return (pose > 0.5 ? model?.motion?.topUrl : undefined) ?? model?.topUrl ?? (FURNITURE_SPRITES.has(type) ? spriteUrl(type) : undefined);
}
