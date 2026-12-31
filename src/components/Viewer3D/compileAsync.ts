import { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Async shader pre-compile (1.22.49). three keys a program on the colour space
 * of the CURRENT render target: with the post-processing composer the scene is
 * drawn into a linear target, without it straight to the screen. Compiling
 * against the wrong one builds programs the first frame never uses, and the
 * real ones then compile synchronously (the freeze this exists to prevent).
 */
const composited = new WeakSet<object>();

/** Tell the helper whether this renderer draws the scene through the composer. */
export function setComposited(gl: THREE.WebGLRenderer, on: boolean): void {
  if (on) composited.add(gl); else composited.delete(gl);
}

type CompileGl = THREE.WebGLRenderer & {
  compileAsync?: (s: THREE.Object3D, c: THREE.Camera, t?: THREE.Object3D | null) => Promise<unknown>;
};

/**
 * three's own compileAsync asks a material for its program without looking
 * whether it still has one. A piece swapped or removed meanwhile has none: it
 * threw inside a timer, the promise never settled, and what waited for it
 * stayed hidden. Here such a material is simply done.
 */
function linked(gl: CompileGl, materials: Set<THREE.Material>): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      for (const m of [...materials]) {
        const program = (gl.properties.get(m) as { currentProgram?: { isReady: () => boolean } }).currentProgram;
        if (!program || program.isReady()) materials.delete(m);
      }
      if (materials.size) setTimeout(check, 10); else resolve();
    };
    // Without the parallel compile extension isReady() blocks: let the frame go first.
    if (gl.extensions.has('KHR_parallel_shader_compile')) check(); else setTimeout(check, 10);
  });
}

export function canCompileAsync(gl: THREE.WebGLRenderer): boolean {
  return typeof (gl as CompileGl).compileAsync === 'function';
}

/** Starts compiling `obj` (in `target`, default itself) and resolves when the GPU has linked it. */
export function compileAsync(gl: THREE.WebGLRenderer, obj: THREE.Object3D, camera: THREE.Camera, target: THREE.Object3D | null = null): Promise<unknown> {
  const prev = gl.getRenderTarget();
  const rt = composited.has(gl) && !prev ? new THREE.WebGLRenderTarget(1, 1) : null;
  if (rt) gl.setRenderTarget(rt);
  try {
    // The synchronous part (program creation) runs inside this call, under the target above.
    return linked(gl as CompileGl, new Set(gl.compile(obj, camera, target as THREE.Scene | null)));
  } finally {
    if (rt) { gl.setRenderTarget(prev); rt.dispose(); }
  }
}

/**
 * A model that arrives after the first frame stays out of the draw until its
 * shaders are compiled on the GPU process; drawn cold, they would compile
 * synchronously on the main thread (a multi-second freeze on weak GPUs).
 */
export function useCompileBeforeDraw(node: THREE.Object3D, tag: string): void {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const rootScene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    if (!canCompileAsync(gl)) return;
    let live = true;
    node.visible = false;
    const show = () => { node.visible = true; if (live) invalidate(); };
    try {
      compileAsync(gl, node, camera, rootScene).catch(() => { /* shown below */ }).finally(show);
    } catch { show(); }
    return () => { live = false; node.visible = true; };
  }, [node, gl, camera, rootScene, invalidate, tag]);
}
