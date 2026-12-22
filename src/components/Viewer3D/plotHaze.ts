// The ground clears around the plot and fades into the horizon's haze beyond it.
//
// Distance fog alone cannot do this: it has to start past the furthest zoom, or
// zooming out would grey the house. So from above, a phone screen was half
// filled with dark, empty lawn. This fades the site by how far a spot lies from
// the PLOT instead, whatever the camera does: the house always stands out clear.
// A few instructions in the ground's own material, no extra draw.
import * as THREE from 'three';

const uniforms = {
  /** Centre x, z of the design, and the metres where the fade starts and ends. */
  uPlot: { value: new THREE.Vector4(0, 0, 40, 120) },
  /** Brightness of the site: above 1 when it is seen from a room. */
  uSiteGain: { value: 1 },
};

/** How much brighter the site is drawn when it is seen from a room. */
export const SITE_GAIN = 1.75;

/** `fromRoom`: by day an eye (or a camera) set for a room finds the garden
 *  through the window much brighter than it does standing out in it. */
export function setPlotHaze(center: readonly number[], radius: number, fromRoom = false): void {
  uniforms.uSiteGain.value = fromRoom ? SITE_GAIN : 1;
  uniforms.uPlot.value.set(center[0], center[2], radius * 1.5 + 5, radius * 5 + 26);
}

/** Spread onto the material of anything that lies out on the site. */
export const PLOT_HAZE: Pick<THREE.Material, 'onBeforeCompile' | 'customProgramCacheKey'> = {
  customProgramCacheKey: () => 'plot-haze',
  onBeforeCompile: (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlotAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlotAt = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlotAt;\nuniform vec4 uPlot;\nuniform float uSiteGain;')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb *= uSiteGain;\n#include <tonemapping_fragment>')
      .replace('#include <fog_fragment>', `#include <fog_fragment>
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 0.94 * smoothstep(uPlot.z, uPlot.w, distance(vPlotAt, uPlot.xy)));
#endif`);
  },
};
