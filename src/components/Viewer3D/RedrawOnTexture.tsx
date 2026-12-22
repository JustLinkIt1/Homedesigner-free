import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { onSceneTexture } from '../../lib/sceneTextures';

/** In a view that only draws when asked to: draw once more when a picture of
 *  the scene arrives, or it stays the plain colour it started as. */
export default function RedrawOnTexture() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => onSceneTexture(() => invalidate()), [invalidate]);
  return null;
}
