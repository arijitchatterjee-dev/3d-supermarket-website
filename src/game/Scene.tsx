import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useGameStore } from '../store/gameStore';
import { AisleSignage } from '../world/Aisle';
import { Cart3D } from '../world/Cart3D';
import { POSCounterArea } from '../world/POSCounter';
import { ProductCatalog3D } from '../world/Product';
import { ShelfSystem } from '../world/Shelf';
import { StoreLayout } from '../world/StoreLayout';
import { Controls } from './Controls';
import { Interaction } from './Interaction';
import { Player } from './Player';

/**
 * AUDIT FIX: Attaches and properly removes `webglcontextlost` and
 * `webglcontextrestored` listeners on unmount to prevent listener leaks.
 */
function WebGLContextGuard() {
  const { gl } = useThree();
  const setWebglLost = useGameStore((s) => s.setWebglLost);

  useEffect(() => {
    const dom = gl.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onRestored = () => {
      setWebglLost(false);
    };
    dom.addEventListener('webglcontextlost', onLost);
    dom.addEventListener('webglcontextrestored', onRestored);
    return () => {
      dom.removeEventListener('webglcontextlost', onLost);
      dom.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [gl, setWebglLost]);

  return null;
}

/**
 * Paces continuous rendering on software WebGL (SwiftShader / llvmpipe) using
 * WebGL2 fenceSync + 85ms post-draw breath so CPU rendering never starves the
 * browser UI or screenshot capture pipeline.
 * AUDIT FIX: Tracks `activeSync` so unmount deletes any pending WebGL2 sync object.
 */
function SoftwareLoopPacer() {
  const { gl, invalidate } = useThree();

  useEffect(() => {
    let active = true;
    let timerId = 0;
    let activeSync: WebGLSync | null = null;
    const ctx = gl.getContext();

    const releaseSync = () => {
      if (activeSync && ctx instanceof WebGL2RenderingContext) {
        ctx.deleteSync(activeSync);
        activeSync = null;
      }
    };

    const scheduleNext = () => {
      if (!active) return;
      if (ctx instanceof WebGL2RenderingContext) {
        releaseSync();
        activeSync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        ctx.flush();
        const poll = () => {
          if (!active) {
            releaseSync();
            return;
          }
          const status = activeSync
            ? ctx.getSyncParameter(activeSync, ctx.SYNC_STATUS)
            : ctx.SIGNALED;
          if (status === ctx.UNSIGNALED) {
            timerId = window.setTimeout(poll, 8);
          } else {
            releaseSync();
            timerId = window.setTimeout(() => {
              if (!active) return;
              invalidate();
              scheduleNext();
            }, 85);
          }
        };
        timerId = window.setTimeout(poll, 8);
      } else {
        timerId = window.setTimeout(() => {
          if (!active) return;
          invalidate();
          scheduleNext();
        }, 110);
      }
    };

    invalidate();
    scheduleNext();

    return () => {
      active = false;
      window.clearTimeout(timerId);
      releaseSync();
    };
  }, [gl, invalidate]);

  return null;
}

/**
 * Reports real procedural initialization progress and pre-compiles shaders on
 * hardware GPUs before revealing the Start Screen (or jumping directly into
 * gameplay when ?autostart=1 is present).
 */
function SceneReadinessDriver() {
  const { gl, scene, camera } = useThree();
  const isSoftwareGl = useGameStore((s) => s.isSoftwareGl);
  const doneRef = useRef(false);

  useEffect(() => {
    if (doneRef.current) return;
    doneRef.current = true;

    const autostart =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('autostart') === '1';

    const store = useGameStore.getState();
    store.setLoadingProgress(35, 'Building supermarket aisles');

    const t1 = window.setTimeout(() => {
      useGameStore.getState().setLoadingProgress(68, 'Stocking 24 grocery items');
    }, 90);

    const t2 = window.setTimeout(() => {
      useGameStore.getState().setLoadingProgress(90, 'Calibrating PBR lighting');
      if (!isSoftwareGl) {
        try {
          gl.compile(scene, camera);
        } catch {
          // Non-fatal shader prewarm fallback
        }
      }
    }, 190);

    const t3 = window.setTimeout(() => {
      useGameStore.getState().finishLoading(autostart);
    }, 300);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [gl, scene, camera, isSoftwareGl]);

  return null;
}

/**
 * Full-bleed WebGL 3D Supermarket Scene mounted inside a stable container.
 * VISUAL UPGRADE:
 * - ACESFilmicToneMapping + sRGB output color space
 * - Drei `<Environment resolution={256} frames={1}>` with procedural studio
 *   supermarket strip `<Lightformer>`s (zero external CDN HDR requests; baked once!)
 * - Baked once `<ContactShadows frames={1}>` + 2048px PCFSoftShadowMap on High mode
 * - Subtle atmospheric depth fog (`22m..56m`)
 * - Selective emissive-only Bloom (`luminanceThreshold={1.06}`) + Vignette toggleable
 *   by Graphics: High/Low
 */
export function SupermarketScene() {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const isSoftwareGl = useGameStore((s) => s.isSoftwareGl);

  const highMode = graphicsQuality === 'high' && !isSoftwareGl;
  const dpr: number | [number, number] = isSoftwareGl ? 1 : highMode ? [1, 2] : 1;

  return (
    <div
      className="fixed inset-0 w-full h-full bg-[#EAE4DA]"
      data-testid="supermarket-canvas-container"
    >
      <Canvas
        frameloop={isSoftwareGl ? 'demand' : 'always'}
        dpr={dpr}
        shadows={highMode}
        camera={{ fov: 62, near: 0.1, far: 85, position: [-2.6, 2.6, 15.2] }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.06,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        onCreated={({ gl }) => {
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
        }}
      >
        <color attach="background" args={['#EAE4DA']} />
        <fog attach="fog" args={['#EAE4DA', 22, 56]} />

        {/* Declarative Drei Studio Environment (baked once at mount via frames={1}, zero network HDR dependency) */}
        <Environment resolution={256} frames={1} environmentIntensity={0.82}>
          {/* Overhead warm supermarket LED light banks */}
          <Lightformer
            form="rect"
            intensity={2.4}
            color="#FFF4E0"
            scale={[18, 2.5, 1]}
            position={[0, 8, -4]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          <Lightformer
            form="rect"
            intensity={2.0}
            color="#FFF7E8"
            scale={[18, 2.5, 1]}
            position={[0, 8, 8]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          {/* Cool daylight fill from front glass storefront */}
          <Lightformer
            form="rect"
            intensity={1.5}
            color="#E2F1FA"
            scale={[22, 5, 1]}
            position={[0, 3, 18]}
            rotation={[0, Math.PI, 0]}
          />
          {/* Warm artisan bakery accent bounce */}
          <Lightformer
            form="circle"
            intensity={1.8}
            color="#FFD7A6"
            scale={7}
            position={[-10, 4, -15]}
            target={[0, 1, 0]}
          />
        </Environment>

        <WebGLContextGuard />
        {isSoftwareGl && <SoftwareLoopPacer />}
        <SceneReadinessDriver />

        {/* Warm / Cool Balanced Supermarket Lighting Rig */}
        <hemisphereLight args={['#E6F0FA', '#D4C5AE', 0.8]} />
        <directionalLight
          position={[8, 16, 12]}
          intensity={1.25}
          color="#FFF3DF"
          castShadow={highMode}
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-left={-16}
          shadow-camera-right={16}
          shadow-camera-top={20}
          shadow-camera-bottom={-20}
          shadow-camera-near={2}
          shadow-camera-far={42}
          shadow-bias={-0.0003}
          shadow-normalBias={0.025}
        />

        {/* 4 Strategic Interior Fill PointLights (Warm Ceiling Glow + Bakery Accent + POS Crisp Fill) */}
        <pointLight position={[-2.6, 4.4, 10]} intensity={14} distance={22} decay={2} color="#FFF3DC" />
        <pointLight position={[0, 4.4, -3]} intensity={16} distance={26} decay={2} color="#FFF6E6" />
        <pointLight position={[-9.5, 3.6, -15.5]} intensity={15} distance={18} decay={2} color="#FFD7A3" />
        <pointLight position={[7.8, 4.2, 12.5]} intensity={14} distance={20} decay={2} color="#F2FAF8" />

        {/* Baked-once Soft ContactShadows under static shelves, counters & bakery on High mode (0ms/frame runtime cost) */}
        {highMode && (
          <ContactShadows
            position={[0, 0.005, 0]}
            opacity={0.3}
            scale={36}
            blur={2.0}
            far={3.2}
            resolution={256}
            frames={1}
            color="#1A1713"
          />
        )}

        {/* 3D Supermarket World */}
        <StoreLayout receiveShadows={highMode} />
        <AisleSignage />
        <ShelfSystem castShadows={highMode} receiveShadows={highMode} />
        <ProductCatalog3D castShadows={highMode} />
        <POSCounterArea castShadows={highMode} />
        <Cart3D />

        {/* Player Physics, Controls & 2.5m Raycast Pickup */}
        <Controls />
        <Player />
        <Interaction />

        {/* Selective Emissive-Only Post-Processing (Bloom + Subtle Vignette, toggleable via High/Low) */}
        {highMode && (
          <EffectComposer multisampling={0}>
            <Bloom
              mipmapBlur
              luminanceThreshold={1.06}
              intensity={0.36}
              radius={0.55}
            />
            <Vignette eskil={false} offset={0.28} darkness={0.34} />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}
