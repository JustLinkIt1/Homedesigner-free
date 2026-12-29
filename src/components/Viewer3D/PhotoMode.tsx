import { useEffect, useRef, useState } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import FreshContactShadows from './FreshContactShadows';
import { EffectComposer, N8AO, Bloom, ToneMapping, Vignette } from '@react-three/postprocessing';
import { setReflectionDaylight } from './reflections';
import RedrawOnTexture from './RedrawOnTexture';
import { daylightRig, INDOOR_SKY, StudioEnvironment, useSiteLawn, LAWN_GEOMETRY } from './daylightRig';
import { ToneMappingMode } from 'postprocessing';
import { Pathtracer, usePathtracer } from '@react-three/gpu-pathtracer';
import { GradientEquirectTexture } from 'three-gpu-pathtracer';
import * as THREE from 'three';
import DesignScene, { useDesignBounds } from './DesignScene';
import { photoCapture } from '../../lib/renderBridge';
import { saveImage } from '../../lib/native';
import { slugify } from '../../lib/appInfo';
import { sunModel } from '../../lib/sun';
import { pointInPolygon } from '../../lib/geometry';
import { GradientSky, skyPalette, horizonHaze } from './GradientSky';
import { PLOT_HAZE, setPlotHaze } from './plotHaze';
import Treeline from './Treeline';
import WindowLight from './WindowLight';
import { useDesign } from '../../store/designStore';
import { useProStore } from '../../store/proStore';
import { applyWatermark } from '../../lib/watermark';
import { notePositiveMoment } from '../../lib/appReview';
import { captureRenderer } from '../../lib/renderCapture';
import { toast } from '../../lib/ui';
import { nudgeWatermarkedExport } from '../../lib/watermarkNudge';
import { trackPhoto, type PhotoStage } from '../../lib/events';
import { notePathStep } from '../../lib/path';

const MAX_SAMPLES = 200;

/** Synchronous probe: can this GPU run the path tracer? Most phones can't
 *  (no EXT_color_buffer_float), so we decide the mode BEFORE mounting the
 *  heavy tracer and render a raster "beauty" view instead. */
function pathtracerSupported(): boolean {
  if (window.matchMedia('(pointer: coarse)').matches) return false;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ok = !!gl && !!gl.getExtension('EXT_color_buffer_float');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------- path-traced */

/** Lives inside <Pathtracer> so it can use its context. */
function PathtracedContent({
  center,
  dollhouse,
  onSamples,
  onUnsupported,
  onLost,
}: {
  center: [number, number, number];
  dollhouse: boolean;
  onSamples: (n: number) => void;
  onUnsupported: () => void;
  onLost: () => void;
}) {
  const { pathtracer, reset, update } = usePathtracer();
  const { scene, gl } = useThree();
  // Dev-only test seam, like window.__r3f in Scene3D: shoot scripts aim the
  // photo camera and restart the tracer through it.
  const getState = useThree((s) => s.get);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __r3fPhoto?: unknown }).__r3fPhoto = { get: getState, pathtracer, reset, update };
    return () => { delete (window as unknown as { __r3fPhoto?: unknown }).__r3fPhoto; };
  }, [getState, pathtracer, reset, update]);

  // The dollhouse fade edits material opacities the tracer has already baked;
  // re-sync them whenever the camera settles or the toggle flips. (The fade is
  // instant in photo mode, so two frames after a change it is final.)
  const syncMaterials = () => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        (pathtracer as unknown as { updateMaterials?: () => void })?.updateMaterials?.();
        reset();
      }),
    );
  };
  useEffect(() => {
    syncMaterials();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dollhouse]);

  useEffect(() => {
    const glCtx = gl.getContext();
    const ext =
      'getExtension' in glCtx ? (glCtx as WebGL2RenderingContext).getExtension('EXT_color_buffer_float') : null;
    if (!ext) onUnsupported();
  }, [gl, onUnsupported]);

  // A GPU driver reset (e.g. a Windows timeout on a slow tile) loses the
  // context. Same pattern as Scene3D.tsx: preventDefault, then hand over to
  // the raster photo instead of leaving a dead canvas.
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event: Event) => {
      event.preventDefault();
      onLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [gl, onLost]);

  // Offline gradient sky → image-based lighting (no CDN fetch).
  useEffect(() => {
    const env = new GradientEquirectTexture(1024);
    env.topColor.set('#aac6ff');
    env.bottomColor.set('#fef7ec');
    env.exponent = 1.5;
    env.update();
    scene.environment = env;
    scene.background = new THREE.Color('#0c0e13');
    update();
    reset();
    return () => {
      env.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    photoCapture.current = async () => {
      let dataUrl = gl.domElement.toDataURL('image/png');
      if (!useProStore.getState().isPro) dataUrl = await applyWatermark(dataUrl);
      if (await saveImage(dataUrl, `${slugify(useDesign.getState().projectName)}-photo.png`)) notePositiveMoment();
    };
    return () => {
      photoCapture.current = null;
    };
  }, [gl]);

  useFrame(() => {
    if (pathtracer) onSamples(Math.min(MAX_SAMPLES, Math.floor(pathtracer.samples)));
  });

  return (
    <>
      <DesignScene interactive={false} dollhouse={dollhouse} dollhouseInstant useRenderModels stairCut="geometry" reflections="off" />
      <OrbitControls
        makeDefault
        target={center}
        onChange={() => reset()}
        onEnd={dollhouse ? syncMaterials : undefined}
      />
    </>
  );
}

/* --------------------------------------------------------------------- raster */

/** Supersampled PNG capture of the raster beauty view (works on every GPU). */
function RasterCapture({ composerRef }: { composerRef: React.MutableRefObject<any> }) {
  const { gl, size, scene, camera, invalidate } = useThree();
  useEffect(() => {
    photoCapture.current = async () => {
      const scale = useProStore.getState().isPro ? 3 : 2;
      let dataUrl: string;
      try {
        dataUrl = captureRenderer(gl, scene, camera, size, composerRef.current, scale,
          window.matchMedia('(pointer: coarse)').matches);
      } finally { invalidate(); }
      if (!useProStore.getState().isPro) dataUrl = await applyWatermark(dataUrl);
      if (await saveImage(dataUrl, `${slugify(useDesign.getState().projectName)}-photo.png`)) notePositiveMoment();
    };
    return () => {
      photoCapture.current = null;
    };
  }, [gl, size, scene, camera, composerRef, invalidate]);
  return null;
}

/** True while the camera stands inside a room (under a roof), on any storey. */
function useCameraInside(): boolean {
  const floors = useDesign((st) => st.floors);
  const floorGeom = useDesign((st) => st.floorGeom);
  const [inside, setInside] = useState(false);
  const last = useRef(false);
  useFrame(({ camera }) => {
    const p = { x: camera.position.x * 100, y: camera.position.z * 100 };
    const h = camera.position.y * 100;
    const now = floors.some((f) => {
      if (h < f.elevation || h > f.elevation + 300) return false;
      const rooms = floorGeom[f.id]?.rooms ?? [];
      return rooms.some((r) => !r.outdoor && r.points.length >= 3 && pointInPolygon(p, r.points));
    });
    if (now !== last.current) {
      last.current = now;
      setInside(now);
    }
  });
  return inside;
}

/** A real-time "beauty" view: the same time-of-day sun rig and film look as the
 *  3D scene, but rendered with the standard rasteriser so it runs anywhere. */
function RasterContent({
  center,
  radius,
  dollhouse,
}: {
  center: [number, number, number];
  radius: number;
  dollhouse: boolean;
}) {
  const composerRef = useRef<any>(null);
  const getState = useThree((s) => s.get);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __r3fPhoto?: unknown }).__r3fPhoto = { get: getState, composer: composerRef };
    return () => { delete (window as unknown as { __r3fPhoto?: unknown }).__r3fPhoto; };
  }, [getState]);
  const mobile = window.matchMedia('(pointer: coarse)').matches;
  const sunTime = useDesign((s) => s.sunTime);
  const sun = sunModel(sunTime);
  // Same rig as the live 3D view, so the photo is lit like the view it was
  // framed in. Standing in a room switches to the interior balance (more
  // bounce off the floor, a softer sun), the way a camera opens up indoors.
  const inside = useCameraInside();
  const rig = daylightRig(sun, !dollhouse && !inside, inside && !dollhouse, !mobile);
  const lawn = useSiteLawn();
  const fromRoom = inside && !dollhouse && sun.moon === 0;
  setPlotHaze(center, radius, fromRoom);
  const sunDist = radius * 2.5 + 10;
  const sunPos: [number, number, number] = [
    center[0] + sun.dir[0] * sunDist,
    center[1] + sun.dir[1] * sunDist,
    center[2] + sun.dir[2] * sunDist,
  ];
  // A low sun throws long shadows, so the shadow frustum widens as it drops.
  const shadowExtent = radius * (1.25 + (1 - sun.day) * 0.9);
  const sky = skyPalette(sun.day, sun.moon);
  setReflectionDaylight(sun.day); // glass mirrors a bright sky by day, almost nothing at night

  return (
    <>
      <RedrawOnTexture />
      <GradientSky palette={sky} glowDir={sun.dir} glowColor={sun.sunColor} day={sun.day} moon={sun.moon} />
      {/* Haze from just beyond the plot, so the far lawn fades into the horizon
          instead of meeting the sky on a line. A photo is framed close; the live
          view keeps its fog further out so zooming away never greys the house. */}
      <fog attach="fog" args={[horizonHaze(sky, sun.day, sun.moon), radius * 2.5 + 20, radius * 10 + 60]} />
      {/* NB: no drei <SoftShadows> here — it globally patches the shadow shader
          and the live 3D canvas underneath already applies it; a second copy
          double-defines the PCSS functions and fails to compile. */}
      <ambientLight intensity={rig.ambient} color={rig.ambientColor} />
      <hemisphereLight intensity={rig.hemi} groundColor={rig.hemiGround} color={new THREE.Color(fromRoom ? INDOOR_SKY : sky.hemi).multiplyScalar(rig.hemiSky)} />
      <directionalLight
        // Aim at the design, not the world origin (the default target).
        ref={(light: THREE.DirectionalLight | null) => {
          if (!light) return;
          light.target.position.set(center[0], center[1], center[2]);
          light.target.updateMatrixWorld();
        }}
        position={sunPos} intensity={rig.sun} color={sun.sunColor} castShadow={!mobile}
        shadow-intensity={rig.shadow}
        // A photo is not a frame-rate problem: four times the live view's shadow
        // texels, so a chair leg and a leaf spray cast a shadow with an edge.
        shadow-mapSize={[4096, 4096]} shadow-bias={-0.0001} shadow-normalBias={0.02}
        shadow-camera-left={-shadowExtent} shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent} shadow-camera-bottom={-shadowExtent}
        shadow-camera-far={sunDist + radius * 2 + 20} />
      {/* Cool sky fill outside; in a room, the light of its windows. */}
      <WindowLight center={center} sunDir={sun.dir} outside={rig.skyFill} indoors={rig.windowKey} />
      <StudioEnvironment key={Math.round(sun.light * 4)} day={sun.light} envResolution={mobile ? 64 : 256} gain={rig.envGain} />
      {!mobile && <FreshContactShadows position={[center[0], 0.015, center[2]]} scale={Math.max(20, radius * 2)}
        resolution={1024} blur={2} far={2.2} opacity={0.55} color="#100d0a" />}
      {/* The plot sits in a lawn that runs to the horizon and fades into the sky. */}
      <mesh name="site-lawn" rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -0.01, center[2]]} receiveShadow>
        <planeGeometry args={LAWN_GEOMETRY} />
        <meshStandardMaterial map={lawn.map} aoMap={lawn.macro} aoMapIntensity={0.8} color={rig.groundTint} roughness={lawn.roughness} {...PLOT_HAZE} />
      </mesh>

      <Treeline center={center} radius={radius} day={sun.day} moon={sun.moon} indoors={inside && !dollhouse} />
      <DesignScene interactive={false} dollhouse={dollhouse} dollhouseInstant useRenderModels={!mobile} reflections={mobile || dollhouse ? 'glass' : 'full'} shade={mobile ? 'full' : 'light'} fromRoom={fromRoom} />

      {!mobile && <EffectComposer ref={composerRef} multisampling={4} enableNormalPass>
        <N8AO aoRadius={0.6} intensity={1.35} distanceFalloff={1} halfRes />
        <Bloom mipmapBlur intensity={0.16 + (1 - sun.day) * 0.26} luminanceThreshold={1.0} />
        <Vignette offset={0.3} darkness={0.38} />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>}
      <RasterCapture composerRef={composerRef} />
      <OrbitControls makeDefault target={center} enableDamping={!mobile} dampingFactor={0.09} />
    </>
  );
}

/* ----------------------------------------------------------------------- shell */

export default function PhotoMode({ onClose }: { onClose: () => void }) {
  const mobile = window.matchMedia('(pointer: coarse)').matches;
  const { center, radius } = useDesignBounds();
  const [mode, setMode] = useState<'trace' | 'raster'>(() =>
    // Dev-only: shoot scripts force the raster view on GPUs too slow to trace.
    pathtracerSupported() && !(import.meta.env.DEV && (window as unknown as { __photoRaster?: boolean }).__photoRaster) ? 'trace' : 'raster',
  );
  const [samples, setSamples] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // Same dollhouse flag as the 3D view, so framing carries over naturally.
  const dollhouse = useDesign((s) => s.dollhouse);
  const setDollhouse = useDesign((s) => s.setDollhouse);

  // Anonymous Photo events (lib/events.ts): one stage name each, nothing else.
  // Every stage but a save is sent at most once per Photo open.
  const sentStages = useRef(new Set<PhotoStage>());
  const photoEvent = (stage: PhotoStage) => {
    if (stage !== 'trace_saved' && stage !== 'raster_saved') {
      if (sentStages.current.has(stage)) return;
      sentStages.current.add(stage);
    }
    trackPhoto(stage);
  };
  useEffect(() => {
    photoEvent(mode === 'trace' ? 'trace_start' : 'raster_start');
  }, [mode]);
  useEffect(() => {
    if (mode === 'trace' && samples > 0) photoEvent('trace_first_sample');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, samples > 0]);

  // Safety net: if the tracer probe passed but samples never advance, fall
  // back to the raster beauty view instead of a stalled bar.
  useEffect(() => {
    if (mode !== 'trace' || samples > 0) return;
    const t = window.setTimeout(() => {
      if (samples === 0) {
        photoEvent('trace_timer_fallback');
        setMode('raster');
      }
    }, (import.meta.env.DEV && (window as unknown as { __photoWaitMs?: number }).__photoWaitMs) || 6000);
    return () => window.clearTimeout(t);
  }, [mode, samples]);

  const done = samples >= MAX_SAMPLES;
  const pct = Math.round((samples / MAX_SAMPLES) * 100);
  const canSave = mode === 'raster' || samples > 0;

  const savePhoto = async () => {
    if (savingRef.current) return;
    const capture = photoCapture.current;
    if (!capture) { toast.error('The 3D view is not ready. Try again in a moment.'); return; }
    savingRef.current = true;
    setSaving(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 30));
      await capture();
      photoEvent(mode === 'trace' ? 'trace_saved' : 'raster_saved');
      notePathStep(4);
      nudgeWatermarkedExport();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the photo.');
    } finally { savingRef.current = false; setSaving(false); }
  };

  return (
    <div className="photo-overlay">
      {mode === 'trace' ? (
        <Canvas
          // One render pixel per CSS pixel: on a 125-150 % scaled screen R3F's
          // default [1, 2] costs each tile ~2x the work and risks a GPU timeout.
          dpr={1}
          gl={{ preserveDrawingBuffer: true, antialias: false }}
          camera={{ position: [center[0] + radius, radius * 1.0, center[2] + radius], fov: 50 }}
          style={{ position: 'absolute', inset: 0 }}
        >
          <Pathtracer enabled samples={MAX_SAMPLES} bounces={5} tiles={[3, 3]}>
            <PathtracedContent
              center={center}
              dollhouse={dollhouse}
              onSamples={setSamples}
              onUnsupported={() => { photoEvent('trace_unsupported'); setMode('raster'); }}
              onLost={() => { photoEvent('trace_lost'); setMode('raster'); }}
            />
          </Pathtracer>
        </Canvas>
      ) : (
        <Canvas
          flat={!mobile}
          shadows={!mobile}
          frameloop={mobile ? 'demand' : 'always'}
          dpr={mobile ? 1 : [1, 1.5]}
          gl={{
            antialias: !mobile, preserveDrawingBuffer: true, powerPreference: mobile ? 'low-power' : 'high-performance',
            // Phones skip the composer, so three applies the same Neutral curve itself.
            toneMapping: mobile ? THREE.NeutralToneMapping : THREE.NoToneMapping,
          }}
          camera={{ position: [center[0] + radius * 0.95, radius * 1.0, center[2] + radius * 0.95], fov: 50 }}
          style={{ position: 'absolute', inset: 0 }}
        >
          <RasterContent center={center} radius={radius} dollhouse={dollhouse} />
        </Canvas>
      )}

      <label className="photo-dollhouse" data-tip="Fade the walls facing the camera" aria-label="Fade the walls facing the camera">
        <input type="checkbox" checked={dollhouse} onChange={(e) => setDollhouse(e.target.checked)} />
        🏠 Dollhouse
      </label>

      <div className="photo-bar">
        <div className="photo-status">
          <span className="logo">📷</span>
          <div>
            <div className="photo-title">
              {mode === 'raster'
                ? 'Photo mode'
                : done
                  ? 'Render complete'
                  : 'Rendering photorealistic image…'}
            </div>
            <div className="photo-sub">
              {mode === 'raster' ? (
                'Frame your shot, then save a high-resolution photo'
              ) : (
                <>
                  {samples} / {MAX_SAMPLES} samples
                  <div className="photo-progress">
                    <div className="photo-progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="photo-actions">
          <button className="btn" onClick={onClose}>
            Close
          </button>
          <button className="btn primary" disabled={!canSave || saving} onClick={() => void savePhoto()}>
            {saving ? 'Saving…' : '💾 Save photo'}
          </button>
        </div>
      </div>

      <div className="photo-hint">
        {mode === 'raster'
          ? 'Drag to orbit · pinch to zoom · Save for a crisp high-res photo'
          : 'Drag to orbit · scroll to zoom · the image refines as it renders'}
      </div>
    </div>
  );
}
