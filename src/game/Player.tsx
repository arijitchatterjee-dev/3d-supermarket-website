import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import { livePlayer, usePlayerStore } from '../store/playerStore';
import {
  CHECKOUT_ZONE,
  PLAYER_SPAWN,
  STATIC_COLLIDERS,
  clampInputVector,
  isInsideZone,
} from './collision';
import {
  CART_HANDLE_FORWARD,
  CART_HANDLE_GRIP_HALF_X,
  CART_HANDLE_Y,
  CART_IGNORE_LAYER,
  MAX_DELTA_TIME,
  UNSTICK_DURATION_S,
  VIEWMODEL_LAYER,
  auditAisleClearWidths,
  buildWorldColliderBoxes,
  isBodyPenetrating,
  moveWithCollision,
  resolveBody,
  tryRotate,
  wrapAngleDelta,
} from './compoundCollision';
import { heldKeys, pendingLook } from './Controls';

const WALK_SPEED = 4.2;
const SPRINT_SPEED = 6.8;
const ACCEL_RATE = 14;
const DECEL_RATE = 12;
const BODY_TURN_RATE_RAD_S = 3.6; // Max speed at which bodyYaw steers toward lookYaw while moving
const EYE_HEIGHT = PLAYER_SPAWN.y;
const MAX_PITCH = (80 * Math.PI) / 180; // +/- 80 degrees pitch clamp
const VIEWMODEL_FOV_DEG = 52; // Narrower viewmodel FOV (50-55 deg) prevents sausage-like foreshortening
const SNAPSHOT_INTERVAL_S = 0.12;
const SNAPSHOT_POS_EPS = 0.015;
const SNAPSHOT_YAW_EPS = 0.015;

// POS Lane 1 Cashier Camera Showcase coordinates:
// Look target is shifted +Z (screen-right) so the Cashier (z=13.4), scanner,
// and conveyor belt sit cleanly in the unobstructed left half of the viewport.
const POS_CAM_POS = new THREE.Vector3(2.15, 1.58, 12.85);
const POS_CAM_LOOK = new THREE.Vector3(5.05, 1.32, 14.45);

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _lookTarget = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _lookMatrix = new THREE.Matrix4();

// Reusable scratch math objects for per-frame viewmodel arm IK (zero GC allocations)
const _upAxis = new THREE.Vector3(0, 1, 0);
const _gripWorld = new THREE.Vector3();
const _gripCam = new THREE.Vector3();
const _gripVm = new THREE.Vector3();
const _shoulderVm = new THREE.Vector3();
const _wristVm = new THREE.Vector3();
const _armDir = new THREE.Vector3();
const _armMid = new THREE.Vector3();
const _sleeveMid = new THREE.Vector3();
const _handleRightWorld = new THREE.Vector3();
const _handleRightCam = new THREE.Vector3();
const _basisX = new THREE.Vector3();
const _basisY = new THREE.Vector3();
const _basisZ = new THREE.Vector3();
const _handMat = new THREE.Matrix4();
const _camRotInv = new THREE.Quaternion();

interface ViewmodelArmRefs {
  root: THREE.Group | null;
  forearm: THREE.Mesh | null;
  sleeve: THREE.Mesh | null;
  cuff: THREE.Mesh | null;
  hand: THREE.Group | null;
}

const FINGER_OFFSETS_X: readonly number[] = [-0.025, -0.0085, 0.0085, 0.025];

/**
 * Isolated Viewmodel Arms & Hands Renderer:
 * - Renders strictly on VIEWMODEL_LAYER (3) via a separate THREE.Scene + 52-deg FOV camera
 *   so perspective never exaggerates the arms and the world camera (62-deg FOV) is untouched.
 * - Computes exact world-space handle grip points (+/-0.22m from cart handle center) every frame,
 *   transforms them into camera space, and scales XY by tan(vmFov/2)/tan(worldFov/2) so the
 *   hands remain pixel-locked to the chrome bar even when lookYaw and bodyYaw diverge.
 * - All geometries and materials are created once with useMemo and disposed on unmount.
 */
function ViewmodelArms({
  vmScene,
  vmCamera,
  armRefs,
}: {
  readonly vmScene: THREE.Scene;
  readonly vmCamera: THREE.PerspectiveCamera;
  readonly armRefs: React.RefObject<[ViewmodelArmRefs, ViewmodelArmRefs]>;
}) {
  const { gl, scene, camera, size } = useThree();
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const isSoftwareGl = useGameStore((s) => s.isSoftwareGl);
  const hasEffectComposer = graphicsQuality === 'high' && !isSoftwareGl;

  // Keep viewmodel camera aspect synced with viewport resize
  useEffect(() => {
    vmCamera.aspect = Math.max(0.1, size.width / Math.max(1, size.height));
    vmCamera.fov = VIEWMODEL_FOV_DEG;
    vmCamera.near = 0.04;
    vmCamera.far = 8;
    vmCamera.layers.set(VIEWMODEL_LAYER);
    vmCamera.position.set(0, 0, 0);
    vmCamera.quaternion.identity();
    vmCamera.updateProjectionMatrix();
  }, [vmCamera, size.width, size.height]);

  // Memoize reusable arm & hand geometries + materials and dispose cleanly on unmount
  const assets = useMemo(() => {
    const forearmGeo = new THREE.CylinderGeometry(0.031, 0.041, 1, 12);
    const sleeveGeo = new THREE.CylinderGeometry(0.041, 0.049, 1, 12);
    const cuffGeo = new THREE.CylinderGeometry(0.043, 0.043, 0.026, 12);
    const palmGeo = new THREE.BoxGeometry(0.078, 0.022, 0.068);
    const fingerGeo = new THREE.CapsuleGeometry(0.0085, 0.024, 4, 8);
    const thumbGeo = new THREE.CapsuleGeometry(0.0095, 0.022, 4, 8);

    const skinMat = new THREE.MeshStandardMaterial({
      color: '#C78E6A',
      roughness: 0.72,
      metalness: 0.04,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: BRAND.primaryColor,
      roughness: 0.84,
      metalness: 0.06,
    });
    const cuffMat = new THREE.MeshStandardMaterial({
      color: BRAND.primaryDark,
      roughness: 0.78,
      metalness: 0.08,
    });

    return {
      forearmGeo,
      sleeveGeo,
      cuffGeo,
      palmGeo,
      fingerGeo,
      thumbGeo,
      skinMat,
      sleeveMat,
      cuffMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      assets.forearmGeo.dispose();
      assets.sleeveGeo.dispose();
      assets.cuffGeo.dispose();
      assets.palmGeo.dispose();
      assets.fingerGeo.dispose();
      assets.thumbGeo.dispose();
      assets.skinMat.dispose();
      assets.sleeveMat.dispose();
      assets.cuffMat.dispose();
    };
  }, [assets]);

  // Assign every object inside the viewmodel scene exclusively to VIEWMODEL_LAYER (3)
  useEffect(() => {
    vmScene.traverse((obj) => {
      obj.layers.set(VIEWMODEL_LAYER);
    });
  }, [vmScene]);

  // Priority-2 render pass:
  // - When EffectComposer is mounted (highMode), EffectComposer already rendered the world at priority 1.
  // - When EffectComposer is unmounted (lowMode / SwiftShader), we render the world first.
  // - Then clear depth and render the isolated 52-deg FOV viewmodel arms cleanly on top.
  useFrame(() => {
    if (!hasEffectComposer) {
      gl.autoClear = true;
      gl.render(scene, camera);
    }

    const currentScreen = useGameStore.getState().screen;
    const showArms =
      currentScreen === 'playing' || currentScreen === 'cart' || currentScreen === 'paused';
    if (!showArms) return;

    if (scene.environment && vmScene.environment !== scene.environment) {
      vmScene.environment = scene.environment;
    }

    const prevAutoClear = gl.autoClear;
    gl.autoClear = false;
    gl.clearDepth();
    gl.render(vmScene, vmCamera);
    gl.autoClear = prevAutoClear;
  }, 2);

  return createPortal(
    <group name="viewmodel-arms-scene">
      {/* Matched warm supermarket lighting strictly on VIEWMODEL_LAYER */}
      <hemisphereLight
        args={['#EDF4FB', '#C8B9A2', 0.95]}
        onUpdate={(l) => l.layers.set(VIEWMODEL_LAYER)}
      />
      <directionalLight
        position={[1.5, 3.0, 1.2]}
        intensity={1.15}
        color="#FFF5E6"
        onUpdate={(l) => l.layers.set(VIEWMODEL_LAYER)}
      />

      {([-1, 1] as const).map((side, idx) => (
        <group
          key={`vm-arm-${idx}`}
          ref={(el) => {
            armRefs.current[idx].root = el;
            if (el) el.layers.set(VIEWMODEL_LAYER);
          }}
        >
          {/* Tapered forearm cylinder oriented every frame from shoulder anchor to wrist */}
          <mesh
            ref={(el) => {
              armRefs.current[idx].forearm = el;
              if (el) el.layers.set(VIEWMODEL_LAYER);
            }}
            geometry={assets.forearmGeo}
            material={assets.skinMat}
          />
          {/* Brand-colored tapered sleeve covering upper forearm */}
          <mesh
            ref={(el) => {
              armRefs.current[idx].sleeve = el;
              if (el) el.layers.set(VIEWMODEL_LAYER);
            }}
            geometry={assets.sleeveGeo}
            material={assets.sleeveMat}
          />
          {/* Sleeve cuff transition ring */}
          <mesh
            ref={(el) => {
              armRefs.current[idx].cuff = el;
              if (el) el.layers.set(VIEWMODEL_LAYER);
            }}
            geometry={assets.cuffGeo}
            material={assets.cuffMat}
          />
          {/* Articulated hand wrapped around the cart handle bar */}
          <group
            ref={(el) => {
              armRefs.current[idx].hand = el;
              if (el) {
                el.traverse((child) => child.layers.set(VIEWMODEL_LAYER));
              }
            }}
          >
            {/* Flattened palm resting across top-rear of handle bar */}
            <mesh
              position={[0, 0.017, 0.014]}
              geometry={assets.palmGeo}
              material={assets.skinMat}
            />
            {/* 4 short finger capsules curling over front/top of chrome bar */}
            {FINGER_OFFSETS_X.map((fx, fIdx) => (
              <mesh
                key={`finger-${fIdx}`}
                position={[fx, 0.012, -0.024]}
                rotation={[0.88, 0, 0]}
                geometry={assets.fingerGeo}
                material={assets.skinMat}
              />
            ))}
            {/* Thumb capsule tucked underneath handle bar on inward side */}
            <mesh
              position={[-side * 0.036, -0.016, 0.004]}
              rotation={[0.28, 0, -side * 0.85]}
              geometry={assets.thumbGeo}
              material={assets.skinMat}
            />
          </group>
        </group>
      ))}
    </group>,
    vmScene,
  );
}

/**
 * First-person Player Controller:
 * - Splits `lookYaw` (always free camera yaw, pitch clamped to +/-80 deg) from `bodyYaw`
 *   (cart/body heading used by movement & compound collision).
 * - `bodyYaw` smoothly steers toward `lookYaw` while moving with capped turn rate and
 *   rotation-blocking (`tryRotate`) applied ONLY to `bodyYaw` so looking at shelves never locks.
 * - Includes 0.3s penetration unstick safeguard restoring last valid position.
 * - Drives isolated 52-deg FOV Viewmodel Arms & Hands locked to cart handle grip points.
 */
export function Player() {
  const { camera } = useThree();
  const screen = useGameStore((s) => s.screen);
  const resetCounter = usePlayerStore((s) => s.resetCounter);

  // Build static shelf + counter + pillar + perimeter wall AABB list ONCE (never per frame)
  const worldColliders = useMemo(() => buildWorldColliderBoxes(STATIC_COLLIDERS), []);

  // Dedicated isolated scene & narrow-FOV camera for the first-person viewmodel arms/hands
  const vmScene = useMemo(() => new THREE.Scene(), []);
  const vmCamera = useMemo(() => new THREE.PerspectiveCamera(VIEWMODEL_FOV_DEG, 16 / 9, 0.04, 8), []);

  // Ensure world camera renders BOTH Layer 0 (world) and CART_IGNORE_LAYER (2, shopping cart),
  // while keeping VIEWMODEL_LAYER (3) hidden from the world camera.
  useEffect(() => {
    camera.layers.enable(CART_IGNORE_LAYER);
    camera.layers.disable(VIEWMODEL_LAYER);
  }, [camera]);

  // Dev-mode layout audit: report clear corridor width of every aisle on mount
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const audit = auditAisleClearWidths(STATIC_COLLIDERS);
    const narrow = audit.filter((row) => !row.meetsMinimum);
    if (narrow.length > 0) {
      console.warn('[Aisle Width Audit] Narrow aisles (< 1.6m) detected:', narrow);
    } else {
      console.info(
        '[Aisle Width Audit] All corridors >= 1.6m:',
        audit.map((r) => `${r.aisleName}: ${r.clearWidthMeters.toFixed(2)}m`).join(' | '),
      );
    }
  }, []);

  // Authoritative high-frequency state stored strictly in useRef (never React/Zustand per frame)
  const posRef = useRef({ x: livePlayer.x, z: livePlayer.z });
  const lookYawRef = useRef(livePlayer.lookYaw);
  const bodyYawRef = useRef(livePlayer.bodyYaw);
  const pitchRef = useRef(livePlayer.pitch);
  const velRef = useRef({ vx: 0, vz: 0 });
  const lastValidRef = useRef({ x: livePlayer.x, z: livePlayer.z, bodyYaw: livePlayer.bodyYaw });
  const stuckTimerRef = useRef(0);
  const bobDistanceRef = useRef(0);
  const bobOffsetRef = useRef(0);

  const armRefs = useRef<[ViewmodelArmRefs, ViewmodelArmRefs]>([
    { root: null, forearm: null, sleeve: null, cuff: null, hand: null },
    { root: null, forearm: null, sleeve: null, cuff: null, hand: null },
  ]);

  const snapshotTimerRef = useRef(0);
  const lastSnapXRef = useRef(livePlayer.x);
  const lastSnapZRef = useRef(livePlayer.z);
  const lastSnapYawRef = useRef(livePlayer.lookYaw);
  const lastSnapSprintRef = useRef(false);
  const prevScreenRef = useRef(screen);
  const prevResetRef = useRef(resetCounter);

  // Sync camera & ref pose immediately on entering playing mode, resetting, or Quick Tour teleport
  useEffect(() => {
    const enteringPlaying = screen === 'playing' && prevScreenRef.current !== 'playing';
    const teleported = resetCounter !== prevResetRef.current;

    if (
      (screen === 'playing' && (enteringPlaying || teleported)) ||
      (screen === 'checkout' && teleported)
    ) {
      let nextX = livePlayer.x;
      let nextZ = livePlayer.z;
      const nextYaw = livePlayer.yaw;
      const nextPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, livePlayer.pitch));

      if (screen === 'playing') {
        const cleared = resolveBody(nextX, nextZ, nextYaw, worldColliders);
        nextX = cleared.x;
        nextZ = cleared.z;
      }

      posRef.current.x = nextX;
      posRef.current.z = nextZ;
      lookYawRef.current = nextYaw;
      bodyYawRef.current = nextYaw;
      pitchRef.current = nextPitch;
      velRef.current.vx = 0;
      velRef.current.vz = 0;
      lastValidRef.current.x = nextX;
      lastValidRef.current.z = nextZ;
      lastValidRef.current.bodyYaw = nextYaw;
      stuckTimerRef.current = 0;
      bobOffsetRef.current = 0;
      pendingLook.yawDelta = 0;
      pendingLook.pitchDelta = 0;

      livePlayer.x = nextX;
      livePlayer.y = EYE_HEIGHT;
      livePlayer.z = nextZ;
      livePlayer.yaw = nextYaw;
      livePlayer.lookYaw = nextYaw;
      livePlayer.bodyYaw = nextYaw;
      livePlayer.pitch = nextPitch;
      livePlayer.vx = 0;
      livePlayer.vz = 0;
      livePlayer.speed = 0;
      livePlayer.isColliding = false;
      livePlayer.stuckTimer = 0;

      camera.position.set(nextX, EYE_HEIGHT, nextZ);
      _euler.set(nextPitch, nextYaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(_euler);
      camera.updateMatrixWorld();

      lastSnapXRef.current = nextX;
      lastSnapZRef.current = nextZ;
      lastSnapYawRef.current = nextYaw;
    }

    prevScreenRef.current = screen;
    prevResetRef.current = resetCounter;
  }, [screen, camera, resetCounter, worldColliders]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, MAX_DELTA_TIME);
    const currentScreen = useGameStore.getState().screen;

    // 1. Cinematic Live World Camera Drift behind Loading & Start Screen
    if (currentScreen === 'title' || currentScreen === 'loading') {
      const t = state.clock.elapsedTime * 0.14;
      const camX = -2.6 + Math.sin(t) * 6.2;
      const camZ = 15.2 - (Math.cos(t * 0.7) * 0.5 + 0.5) * 12.5;
      const camY = 2.65 + Math.sin(t * 1.4) * 0.25;

      camera.position.set(camX, camY, camZ);
      _lookTarget.set(Math.sin(t * 0.8) * 3.5, 1.55, camZ - 11.5);
      camera.lookAt(_lookTarget);
      return;
    }

    // 2. Smoothly damped camera transition to Cashier counter view during POS Checkout & Receipt
    if (currentScreen === 'checkout' || currentScreen === 'receipt') {
      const damp = 1 - Math.exp(-5.2 * dt);
      camera.position.lerp(POS_CAM_POS, damp);
      _lookMatrix.lookAt(camera.position, POS_CAM_LOOK, camera.up);
      _targetQuat.setFromRotationMatrix(_lookMatrix);
      camera.quaternion.slerp(_targetQuat, damp);
      return;
    }

    // 3. Freeze movement cleanly while in Cart Drawer or Pause Modal
    if (currentScreen !== 'playing') {
      pendingLook.yawDelta = 0;
      pendingLook.pitchDelta = 0;
      livePlayer.touchLookDeltaX = 0;
      livePlayer.touchLookDeltaY = 0;
      return;
    }

    // 4. YAW SPLIT: Apply mouse/touch look directly to `lookYaw` (ALWAYS FREE, never blocked!).
    //    Only `pitch` is clamped to +/- 80 degrees.
    const totalYawDelta = pendingLook.yawDelta - livePlayer.touchLookDeltaX * 0.0045;
    const totalPitchDelta = pendingLook.pitchDelta - livePlayer.touchLookDeltaY * 0.0045;
    pendingLook.yawDelta = 0;
    pendingLook.pitchDelta = 0;
    livePlayer.touchLookDeltaX = 0;
    livePlayer.touchLookDeltaY = 0;

    if (totalYawDelta !== 0) {
      lookYawRef.current += totalYawDelta;
    }
    if (totalPitchDelta !== 0) {
      pitchRef.current = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitchRef.current + totalPitchDelta));
    }

    // 5. Gather local movement intent (Keyboard WASD/Arrows + Mobile Joystick)
    const keyForward = (heldKeys.forward ? 1 : 0) - (heldKeys.backward ? 1 : 0);
    const keyStrafe = (heldKeys.right ? 1 : 0) - (heldKeys.left ? 1 : 0);

    const rawForward = keyForward + livePlayer.joyY;
    const rawStrafe = keyStrafe + livePlayer.joyX;

    // Clamp diagonal speed so diagonal movement never exceeds cardinal speed
    const clamped = clampInputVector(rawStrafe, rawForward);
    const isMoving = Math.abs(clamped.x) > 0.01 || Math.abs(clamped.z) > 0.01;
    const isSprinting = (heldKeys.sprint || livePlayer.mobileSprinting) && isMoving;
    const maxSpeed = isSprinting ? SPRINT_SPEED : WALK_SPEED;

    // 6. YAW SPLIT: Steer `bodyYaw` smoothly toward `lookYaw` ONLY while moving, at a capped turn rate.
    //    Apply rotation-blocking (`tryRotate`) ONLY to `bodyYaw` so a tight rack never blocks camera look.
    let bodyCollidedThisFrame = false;
    if (isMoving) {
      const yawDiff = wrapAngleDelta(lookYawRef.current - bodyYawRef.current);
      if (Math.abs(yawDiff) > 0.001) {
        const maxStep = BODY_TURN_RATE_RAD_S * dt;
        const desiredStep = Math.max(-maxStep, Math.min(maxStep, yawDiff));
        const rot = tryRotate(
          posRef.current.x,
          posRef.current.z,
          bodyYawRef.current,
          bodyYawRef.current + desiredStep,
          worldColliders,
        );
        if (rot.accepted) {
          posRef.current.x = rot.x;
          posRef.current.z = rot.z;
          bodyYawRef.current = rot.yaw;
          if (rot.pushDist > 0.001) bodyCollidedThisFrame = true;
        } else {
          // Body rotation blocked by rack, but lookYaw remains completely free!
          bodyCollidedThisFrame = true;
        }
      }
    }

    // 7. Compute movement velocity strictly relative to `bodyYaw` (W/S forward/back, A/D strafe)
    const sinBody = Math.sin(bodyYawRef.current);
    const cosBody = Math.cos(bodyYawRef.current);
    const targetVx = (clamped.x * cosBody - clamped.z * sinBody) * maxSpeed;
    const targetVz = (-clamped.x * sinBody - clamped.z * cosBody) * maxSpeed;

    const blendRate = isMoving ? ACCEL_RATE : DECEL_RATE;
    const alpha = 1 - Math.exp(-blendRate * dt);
    velRef.current.vx += (targetVx - velRef.current.vx) * alpha;
    velRef.current.vz += (targetVz - velRef.current.vz) * alpha;

    if (Math.abs(velRef.current.vx) < 0.005) velRef.current.vx = 0;
    if (Math.abs(velRef.current.vz) < 0.005) velRef.current.vz = 0;

    // 8. Resolve sub-stepped compound circle collision along `bodyYaw`
    const prevX = posRef.current.x;
    const prevZ = posRef.current.z;
    const moved = moveWithCollision(
      prevX,
      prevZ,
      bodyYawRef.current,
      velRef.current.vx * dt,
      velRef.current.vz * dt,
      worldColliders,
    );
    posRef.current.x = moved.x;
    posRef.current.z = moved.z;
    if (moved.collided) bodyCollidedThisFrame = true;

    if (moved.blockedX) velRef.current.vx = 0;
    if (moved.blockedZ) velRef.current.vz = 0;

    // 9. Unstick safeguard: if compound body remains penetrating a collider for > 0.3s,
    //    restore last known clean position & bodyYaw and zero velocity.
    const stillPenetrating = isBodyPenetrating(
      posRef.current.x,
      posRef.current.z,
      bodyYawRef.current,
      worldColliders,
    );
    if (stillPenetrating) {
      bodyCollidedThisFrame = true;
      stuckTimerRef.current += dt;
      if (stuckTimerRef.current > UNSTICK_DURATION_S) {
        posRef.current.x = lastValidRef.current.x;
        posRef.current.z = lastValidRef.current.z;
        bodyYawRef.current = lastValidRef.current.bodyYaw;
        velRef.current.vx = 0;
        velRef.current.vz = 0;
        stuckTimerRef.current = 0;
      }
    } else {
      stuckTimerRef.current = 0;
      lastValidRef.current.x = posRef.current.x;
      lastValidRef.current.z = posRef.current.z;
      lastValidRef.current.bodyYaw = bodyYawRef.current;
    }

    const actualDx = posRef.current.x - prevX;
    const actualDz = posRef.current.z - prevZ;
    const actualStepDist = Math.hypot(actualDx, actualDz);
    const actualSpeed = dt > 0 ? actualStepDist / dt : 0;

    // 10. Subtle head-bob synced strictly to actual speed (0 when standing still)
    const isActuallyMoving = actualSpeed > 0.12;
    if (isActuallyMoving) {
      bobDistanceRef.current += actualStepDist;
    }
    const speedFactor = Math.min(1, actualSpeed / WALK_SPEED);
    const bobAmplitude = (isSprinting ? 0.04 : 0.024) * speedFactor;
    const targetBob = isActuallyMoving ? Math.sin(bobDistanceRef.current * 3.1) * bobAmplitude : 0;
    bobOffsetRef.current += (targetBob - bobOffsetRef.current) * (1 - Math.exp(-14 * dt));
    if (!isActuallyMoving && Math.abs(bobOffsetRef.current) < 0.0004) {
      bobOffsetRef.current = 0;
    }

    const eyeY = EYE_HEIGHT + bobOffsetRef.current;

    // Mirror ref state into shared non-React bridge for Cart3D, Interaction & F3 debug overlay
    livePlayer.x = posRef.current.x;
    livePlayer.y = eyeY;
    livePlayer.z = posRef.current.z;
    livePlayer.yaw = lookYawRef.current;
    livePlayer.lookYaw = lookYawRef.current;
    livePlayer.bodyYaw = bodyYawRef.current;
    livePlayer.pitch = pitchRef.current;
    livePlayer.vx = velRef.current.vx;
    livePlayer.vz = velRef.current.vz;
    livePlayer.speed = actualSpeed;
    livePlayer.distanceWalked += actualStepDist;
    livePlayer.isColliding = bodyCollidedThisFrame;
    livePlayer.stuckTimer = stuckTimerRef.current;

    // Auto-complete Onboarding Step 1 ("Move with WASD") once player walks 1.2m
    const gameStore = useGameStore.getState();
    if (gameStore.onboardingStep === 0 && livePlayer.distanceWalked > 1.2) {
      gameStore.advanceOnboardingTo(1);
    }

    // 11. Apply world first-person camera pose using FREE `lookYaw` + `pitch`
    camera.position.set(posRef.current.x, eyeY, posRef.current.z);
    _euler.set(pitchRef.current, lookYawRef.current, 0, 'YXZ');
    camera.quaternion.setFromEuler(_euler);
    camera.updateMatrixWorld();

    // 12. Update Viewmodel Arms & Hands IK every frame:
    //     Compute exact grip points on the cart handle bar in world space, transform into
    //     camera space, and scale XY by FOV ratio so the 52-deg viewmodel hands stay welded
    //     to the 62-deg world handle bar even when lookYaw and bodyYaw differ.
    const worldFovRad =
      camera instanceof THREE.PerspectiveCamera
        ? THREE.MathUtils.degToRad(camera.fov)
        : THREE.MathUtils.degToRad(62);
    const vmFovRad = THREE.MathUtils.degToRad(VIEWMODEL_FOV_DEG);
    const fovScaleXY = Math.tan(vmFovRad * 0.5) / Math.tan(worldFovRad * 0.5);

    const bodyForwardX = -Math.sin(bodyYawRef.current);
    const bodyForwardZ = -Math.cos(bodyYawRef.current);
    const bodyRightX = Math.cos(bodyYawRef.current);
    const bodyRightZ = -Math.sin(bodyYawRef.current);

    const handleCenterWorldX = posRef.current.x + bodyForwardX * CART_HANDLE_FORWARD;
    const handleCenterWorldY = CART_HANDLE_Y - livePlayer.cartJolt;
    const handleCenterWorldZ = posRef.current.z + bodyForwardZ * CART_HANDLE_FORWARD;

    // Transform handle bar's world right-axis into camera space for accurate palm/finger alignment
    _camRotInv.copy(camera.quaternion).invert();
    _handleRightWorld.set(bodyRightX, 0, bodyRightZ);
    _handleRightCam.copy(_handleRightWorld).applyQuaternion(_camRotInv).normalize();

    // Subtle arm sway ONLY while moving (strictly 0 when standing still)
    const swayY = isActuallyMoving ? Math.sin(bobDistanceRef.current * 3.1) * 0.008 * speedFactor : 0;
    const swayX = isActuallyMoving ? Math.cos(bobDistanceRef.current * 1.55) * 0.005 * speedFactor : 0;

    // IK edge case: hide viewmodel arms gracefully if player looks far away from the cart (> ~78 deg)
    // so arms never stretch awkwardly backward across the camera lens.
    const yawSeparation = Math.abs(wrapAngleDelta(lookYawRef.current - bodyYawRef.current));
    const armsInFront = yawSeparation < 1.36;

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const refs = armRefs.current[i];
      if (!refs.root || !refs.forearm || !refs.sleeve || !refs.cuff || !refs.hand) continue;

      // World-space grip point on the chrome handle (+/-0.22m from handle center)
      _gripWorld.set(
        handleCenterWorldX + bodyRightX * side * CART_HANDLE_GRIP_HALF_X,
        handleCenterWorldY,
        handleCenterWorldZ + bodyRightZ * side * CART_HANDLE_GRIP_HALF_X,
      );

      // Transform world grip -> world camera space -> viewmodel camera space (exact pixel match!)
      _gripCam.copy(_gripWorld).applyMatrix4(camera.matrixWorldInverse);

      // IK edge case: hide individual arm if its grip passes behind the near clip plane
      if (!armsInFront || _gripCam.z > -0.22) {
        refs.root.visible = false;
        continue;
      }
      refs.root.visible = true;

      _gripVm.set(_gripCam.x * fovScaleXY, _gripCam.y * fovScaleXY, _gripCam.z);

      // Shoulder anchor outside visible viewmodel frustum (below bottom-left / bottom-right corners)
      _shoulderVm.set(side * 0.36 + swayX, -0.48 + swayY, -0.05);

      // Wrist sits slightly back along the forearm direction so the palm centers cleanly over the bar
      _armDir.subVectors(_gripVm, _shoulderVm);
      const totalLen = _armDir.length();
      if (totalLen < 0.08) {
        refs.root.visible = false;
        continue;
      }
      _armDir.divideScalar(totalLen);

      const wristLen = Math.max(0.08, totalLen - 0.032);
      _wristVm.copy(_shoulderVm).addScaledVector(_armDir, wristLen);

      // Forearm segment: midpoint + quaternion alignment + exact length scale
      _armMid.addVectors(_shoulderVm, _wristVm).multiplyScalar(0.5);
      refs.forearm.position.copy(_armMid);
      refs.forearm.quaternion.setFromUnitVectors(_upAxis, _armDir);
      refs.forearm.scale.set(1, wristLen, 1);

      // Brand-colored sleeve covering upper 50% of the forearm from shoulder anchor
      const sleeveLen = wristLen * 0.52;
      _sleeveMid.copy(_shoulderVm).addScaledVector(_armDir, sleeveLen * 0.5);
      refs.sleeve.position.copy(_sleeveMid);
      refs.sleeve.quaternion.copy(refs.forearm.quaternion);
      refs.sleeve.scale.set(1, sleeveLen, 1);

      // Sleeve cuff ring right at the forearm transition
      refs.cuff.position.copy(_shoulderVm).addScaledVector(_armDir, sleeveLen);
      refs.cuff.quaternion.copy(refs.forearm.quaternion);

      // Articulated hand frame: +X aligned along handle bar, -Z forward along forearm, +Y back-of-hand up
      _basisX.copy(_handleRightCam);
      _basisZ.copy(_armDir).negate();
      // Orthogonalize _basisZ against _basisX (Gram-Schmidt) with safe fallback if near-collinear
      const dotXZ = _basisZ.dot(_basisX);
      _basisZ.addScaledVector(_basisX, -dotXZ);
      if (_basisZ.lengthSq() < 1e-5) {
        _basisZ.set(0, 0, 1);
      } else {
        _basisZ.normalize();
      }
      _basisY.crossVectors(_basisZ, _basisX).normalize();
      // Re-orthogonalize _basisZ to guarantee a pure right-handed rotation basis (det = +1)
      _basisZ.crossVectors(_basisX, _basisY).normalize();

      _handMat.makeBasis(_basisX, _basisY, _basisZ);
      refs.hand.position.copy(_gripVm);
      refs.hand.quaternion.setFromRotationMatrix(_handMat);
    }

    // 13. Check glowing POS checkout zone proximity
    const inCheckout = isInsideZone(posRef.current.x, posRef.current.z, CHECKOUT_ZONE);
    gameStore.setInCheckoutZone(inCheckout);

    // 14. Diff-gated throttled Minimap & Zone snapshot (~8Hz ONLY while moving/turning)
    snapshotTimerRef.current += dt;
    if (snapshotTimerRef.current >= SNAPSHOT_INTERVAL_S) {
      snapshotTimerRef.current = 0;
      const movedEnough =
        Math.abs(posRef.current.x - lastSnapXRef.current) > SNAPSHOT_POS_EPS ||
        Math.abs(posRef.current.z - lastSnapZRef.current) > SNAPSHOT_POS_EPS ||
        Math.abs(lookYawRef.current - lastSnapYawRef.current) > SNAPSHOT_YAW_EPS ||
        isSprinting !== lastSnapSprintRef.current;

      if (movedEnough) {
        lastSnapXRef.current = posRef.current.x;
        lastSnapZRef.current = posRef.current.z;
        lastSnapYawRef.current = lookYawRef.current;
        lastSnapSprintRef.current = isSprinting;
        usePlayerStore
          .getState()
          .syncSnapshot(posRef.current.x, posRef.current.z, lookYawRef.current, isSprinting);
      }
    }
  });

  return <ViewmodelArms vmScene={vmScene} vmCamera={vmCamera} armRefs={armRefs} />;
}
