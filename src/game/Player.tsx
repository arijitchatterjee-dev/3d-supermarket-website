import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGameStore } from '../store/gameStore';
import { livePlayer, usePlayerStore } from '../store/playerStore';
import {
  CHECKOUT_ZONE,
  PLAYER_SPAWN,
  clampInputVector,
  isInsideZone,
  resolveMovementWithSliding,
} from './collision';
import { heldKeys } from './Controls';

const WALK_SPEED = 4.2;
const SPRINT_SPEED = 6.8;
const ACCEL_RATE = 14;
const DECEL_RATE = 12;
const EYE_HEIGHT = PLAYER_SPAWN.y;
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

/**
 * Drives the first-person player camera & physics loop:
 * - Keeps all high-frequency position, velocity, and orientation in `livePlayer` refs (never Zustand).
 * - Uses delta-clamped exponential acceleration/deceleration & unit-clamped diagonal input.
 * - AUDIT FIXES:
 *   1. Cancels blocked axis velocity immediately on wall contact for crisp wall-sliding turn-away.
 *   2. Diff-gates throttled `syncSnapshot` updates so idle standing produces 0 Zustand re-renders.
 *   3. Snaps camera immediately on Quick Tour / Cart checkout teleports before POS damping.
 */
export function Player() {
  const { camera } = useThree();
  const screen = useGameStore((s) => s.screen);
  const resetCounter = usePlayerStore((s) => s.resetCounter);

  const bobDistanceRef = useRef(0);
  const bobOffsetRef = useRef(0);
  const snapshotTimerRef = useRef(0);
  const lastSnapXRef = useRef(livePlayer.x);
  const lastSnapZRef = useRef(livePlayer.z);
  const lastSnapYawRef = useRef(livePlayer.yaw);
  const lastSnapSprintRef = useRef(false);
  const prevScreenRef = useRef(screen);
  const prevResetRef = useRef(resetCounter);

  // Sync camera pose immediately on entering playing mode, resetting, or Quick Tour teleport
  useEffect(() => {
    const enteringPlaying = screen === 'playing' && prevScreenRef.current !== 'playing';
    const teleported = resetCounter !== prevResetRef.current;

    if (
      (screen === 'playing' && (enteringPlaying || teleported)) ||
      (screen === 'checkout' && teleported)
    ) {
      camera.position.set(livePlayer.x, EYE_HEIGHT, livePlayer.z);
      _euler.set(livePlayer.pitch, livePlayer.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(_euler);
      lastSnapXRef.current = livePlayer.x;
      lastSnapZRef.current = livePlayer.z;
      lastSnapYawRef.current = livePlayer.yaw;
    }

    prevScreenRef.current = screen;
    prevResetRef.current = resetCounter;
  }, [screen, camera, resetCounter]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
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
      return;
    }

    // 4. Apply mobile touch-look delta if active
    if (livePlayer.touchLookDeltaX !== 0 || livePlayer.touchLookDeltaY !== 0) {
      livePlayer.yaw -= livePlayer.touchLookDeltaX * 0.0045;
      livePlayer.pitch = Math.max(
        -Math.PI * 0.4,
        Math.min(Math.PI * 0.4, livePlayer.pitch - livePlayer.touchLookDeltaY * 0.0045),
      );
      livePlayer.touchLookDeltaX = 0;
      livePlayer.touchLookDeltaY = 0;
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

    // Transform local strafe/forward into world XZ using player yaw
    const sinY = Math.sin(livePlayer.yaw);
    const cosY = Math.cos(livePlayer.yaw);
    const targetVx = (clamped.x * cosY - clamped.z * sinY) * maxSpeed;
    const targetVz = (-clamped.x * sinY - clamped.z * cosY) * maxSpeed;

    // Exponential damping for smooth acceleration and crisp deceleration
    const blendRate = isMoving ? ACCEL_RATE : DECEL_RATE;
    const alpha = 1 - Math.exp(-blendRate * dt);
    livePlayer.vx += (targetVx - livePlayer.vx) * alpha;
    livePlayer.vz += (targetVz - livePlayer.vz) * alpha;

    if (Math.abs(livePlayer.vx) < 0.005) livePlayer.vx = 0;
    if (Math.abs(livePlayer.vz) < 0.005) livePlayer.vz = 0;

    // 6. Resolve swept sub-stepped AABB collision with smooth wall-sliding
    const prevX = livePlayer.x;
    const prevZ = livePlayer.z;
    const resolved = resolveMovementWithSliding(
      prevX,
      prevZ,
      livePlayer.vx * dt,
      livePlayer.vz * dt,
    );
    livePlayer.x = resolved.x;
    livePlayer.z = resolved.z;

    // AUDIT FIX: Zero out velocity along blocked axes so turning away from a shelf feels instant
    if (resolved.blockedX) livePlayer.vx = 0;
    if (resolved.blockedZ) livePlayer.vz = 0;

    const actualDx = livePlayer.x - prevX;
    const actualDz = livePlayer.z - prevZ;
    const actualStepDist = Math.hypot(actualDx, actualDz);
    const actualSpeed = dt > 0 ? actualStepDist / dt : 0;
    livePlayer.speed = actualSpeed;
    livePlayer.distanceWalked += actualStepDist;

    // Auto-complete Onboarding Step 1 ("Move with WASD") once player walks 1.2m
    const gameStore = useGameStore.getState();
    if (gameStore.onboardingStep === 0 && livePlayer.distanceWalked > 1.2) {
      gameStore.advanceOnboardingTo(1);
    }

    // 7. Stride-synced subtle head-bob (decays cleanly to 0 when stationary)
    bobDistanceRef.current += actualStepDist;
    const targetBob =
      actualSpeed > 0.25
        ? Math.sin(bobDistanceRef.current * 3.1) * (isSprinting ? 0.052 : 0.034)
        : 0;
    bobOffsetRef.current += (targetBob - bobOffsetRef.current) * (1 - Math.exp(-14 * dt));
    livePlayer.y = EYE_HEIGHT + bobOffsetRef.current;

    // 8. Apply first-person camera position & orientation
    camera.position.set(livePlayer.x, livePlayer.y, livePlayer.z);
    _euler.set(livePlayer.pitch, livePlayer.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(_euler);

    // 9. Check glowing POS checkout zone proximity (triggers POS view when cart is non-empty)
    const inCheckout = isInsideZone(livePlayer.x, livePlayer.z, CHECKOUT_ZONE);
    gameStore.setInCheckoutZone(inCheckout);

    // 10. AUDIT FIX: Diff-gated throttled Minimap & Zone snapshot (~8Hz ONLY while moving/turning)
    snapshotTimerRef.current += dt;
    if (snapshotTimerRef.current >= SNAPSHOT_INTERVAL_S) {
      snapshotTimerRef.current = 0;
      const movedEnough =
        Math.abs(livePlayer.x - lastSnapXRef.current) > SNAPSHOT_POS_EPS ||
        Math.abs(livePlayer.z - lastSnapZRef.current) > SNAPSHOT_POS_EPS ||
        Math.abs(livePlayer.yaw - lastSnapYawRef.current) > SNAPSHOT_YAW_EPS ||
        isSprinting !== lastSnapSprintRef.current;

      if (movedEnough) {
        lastSnapXRef.current = livePlayer.x;
        lastSnapZRef.current = livePlayer.z;
        lastSnapYawRef.current = livePlayer.yaw;
        lastSnapSprintRef.current = isSprinting;
        usePlayerStore.getState().syncSnapshot(
          livePlayer.x,
          livePlayer.z,
          livePlayer.yaw,
          isSprinting,
        );
      }
    }
  });

  return null;
}
