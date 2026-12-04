import { useEffect } from 'react';
import type * as THREE from 'three';

/**
 * Painted textures that every fitting of a kind shares (a wall light's beam, a
 * light pool, the still flame, the TV advert) are built once per module and
 * handed out to every user. Nothing ever disposed them, so each time the 3D view
 * closed their GPU copies stayed behind until the whole context was thrown away.
 *
 * Each user retains the texture while it is mounted; when the last one unmounts
 * the GPU copy is freed. The texture object (and its canvas) is kept, so the next
 * view that needs it simply uploads it again — `dispose()` only drops the GPU side.
 */
const users = new Map<THREE.Texture, number>();

export function retainTexture(tex: THREE.Texture): () => void {
  users.set(tex, (users.get(tex) ?? 0) + 1);
  return () => {
    const n = (users.get(tex) ?? 1) - 1;
    if (n > 0) {
      users.set(tex, n);
      return;
    }
    users.delete(tex);
    tex.dispose();
  };
}

/** Holds `tex` for as long as the calling component is mounted. */
export function useRetainedTexture(tex: THREE.Texture | null | undefined): void {
  useEffect(() => (tex ? retainTexture(tex) : undefined), [tex]);
}

/** The count of live users, for tests. */
export function textureUsers(tex: THREE.Texture): number {
  return users.get(tex) ?? 0;
}
