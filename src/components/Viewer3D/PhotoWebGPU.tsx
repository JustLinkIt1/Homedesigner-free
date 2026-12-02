// SPIKE, dev-only: the Photo mode beauty view on three's WebGPURenderer, with the
// node-based (TSL) effects that replace the WebGL-only postprocessing library.
// Loaded lazily from PhotoMode when `window.__photoWebGPU` is set; never part of
// the normal app flow. `window.__photoWebGPU` may be 'ao' (GTAO + bloom) or
// 'ssgi' (screen-space bounce light + AO), to compare the two.
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, screenUV, builtinAOContext, vec4, add } from 'three/tsl';
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { ssgi } from 'three/examples/jsm/tsl/display/SSGINode.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import DesignScene from './DesignScene';
import { useDesign } from '../../store/designStore';
import { sunModel } from '../../lib/sun';
import { skyPalette } from './GradientSky';

type Variant = 'ao' | 'ssgi';

function Content({ center, radius, dollhouse, variant }: { center: [number, number, number]; radius: number; dollhouse: boolean; variant: Variant }) {
  const gl = useThree((s) => s.gl) as unknown as THREE.WebGPURenderer;
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const getState = useThree((s) => s.get);
  const sunTime = useDesign((s) => s.sunTime);
  const sun = sunModel(sunTime);
  const sky = skyPalette(sun.day, sun.moon);
  const sunPos: [number, number, number] = [
    center[0] + sun.dir[0] * radius * 1.5,
    sun.dir[1] * radius * 1.6 + 4,
    center[2] + sun.dir[2] * radius * 1.5,
  ];
  const info = useRef({ frames: 0, ms: 0 });

  useEffect(() => {
    (window as unknown as { __r3fPhoto?: unknown }).__r3fPhoto = { get: getState, info: info.current, variant };
    return () => { delete (window as unknown as { __r3fPhoto?: unknown }).__r3fPhoto; };
  }, [getState, variant]);

  // Image-based fill light and a plain sky colour (GradientSky is a WebGL shader).
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.35;
    scene.background = new THREE.Color(sky.horizon);
    gl.toneMapping = THREE.NeutralToneMapping;
    return () => { env.dispose(); pmrem.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene]);

  const pipeline = useMemo(() => {
    const p = new THREE.RenderPipeline(gl);
    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, normal: normalView }));
    const colour = scenePass.getTextureNode('output');
    const normal = scenePass.getTextureNode('normal');
    const depth = scenePass.getTextureNode('depth');
    if (variant === 'ssgi') {
      // Screen-space global illumination: one bounce of light plus occlusion.
      const gi = ssgi(colour, depth, normal, camera as THREE.PerspectiveCamera);
      gi.sliceCount.value = 2;
      gi.stepCount.value = 8;
      const lit = vec4(add(colour.rgb.mul(gi.a), colour.rgb.mul(gi.rgb)), colour.a);
      p.outputNode = lit.add(bloom(lit, 0.18, 0.4, 1.0));
    } else {
      const aoPass = ao(depth, normal, camera);
      aoPass.resolutionScale = 0.5;
      const aoTex = aoPass.getTextureNode();
      scenePass.contextNode = builtinAOContext(aoTex.sample(screenUV).r);
      p.outputNode = colour.add(bloom(colour, 0.18, 0.4, 1.0));
    }
    return p;
  }, [gl, scene, camera, variant]);

  // Taking over the render: a positive priority stops R3F drawing the frame itself.
  useFrame(() => {
    const t0 = performance.now();
    pipeline.render();
    info.current.frames += 1;
    info.current.ms = performance.now() - t0;
  }, 1);

  return (
    <>
      <ambientLight intensity={sun.ambient} />
      <hemisphereLight intensity={0.2 + sun.light * 0.32} groundColor="#4d4840" color={sky.hemi} />
      <directionalLight
        position={sunPos} intensity={sun.sunIntensity} color={sun.sunColor} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}
        shadow-camera-left={-radius * 2} shadow-camera-right={radius * 2}
        shadow-camera-top={radius * 2} shadow-camera-bottom={-radius * 2} shadow-camera-far={80} />
      <directionalLight position={[center[0] - sun.dir[0] * 14, 12, center[2] - sun.dir[2] * 10]}
        intensity={0.1 + sun.light * 0.24} color="#cdd8ff" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.01, center[2]]} receiveShadow>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color="#e6e8eb" roughness={1} />
      </mesh>
      <DesignScene interactive={false} dollhouse={dollhouse} dollhouseInstant useRenderModels />
      <OrbitControls makeDefault target={center} enableDamping={false} />
    </>
  );
}

export default function PhotoWebGPU({ center, radius, dollhouse }: { center: [number, number, number]; radius: number; dollhouse: boolean }) {
  const flag = (window as unknown as { __photoWebGPU?: string | boolean }).__photoWebGPU;
  const variant: Variant = flag === 'ssgi' ? 'ssgi' : 'ao';
  return (
    <Canvas
      shadows
      dpr={1}
      gl={async (props) => {
        const renderer = new THREE.WebGPURenderer({ canvas: props.canvas as HTMLCanvasElement, antialias: true });
        await renderer.init();
        return renderer as never;
      }}
      camera={{ position: [center[0] + radius * 0.95, radius * 1.0, center[2] + radius * 0.95], fov: 50 }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <Content center={center} radius={radius} dollhouse={dollhouse} variant={variant} />
    </Canvas>
  );
}
