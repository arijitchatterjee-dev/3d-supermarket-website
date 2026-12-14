import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getProductById } from '../data/products';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';
import type { HoverTargetStatus } from '../types';
import { productProxyRegistry } from '../world/Product';
import { INTERACT_LAYER, MAX_DELTA_TIME } from './compoundCollision';

const PICK_RANGE_M = 3.5;
const OUT_OF_RANGE_MAX_M = 6.0;
const MAX_CART_QTY_PER_ITEM = 10;
const RAYCAST_INTERVAL_S = 0.04; // 25Hz hover detection
const HOVER_LOSS_GRACE_MS = 120; // Keep last target 120ms after ray leaves to stop tooltip flicker
const PICK_COOLDOWN_MS = 150; // Debounce E / Pick triggers by 150ms

// 2-degree cone aim-assist tangent offset (cast 4 extra rays around center if center misses)
const AIM_ASSIST_TAN = Math.tan((2 * Math.PI) / 180);
const AIM_ASSIST_OFFSETS: readonly (readonly [number, number])[] = [
  [AIM_ASSIST_TAN, 0],
  [-AIM_ASSIST_TAN, 0],
  [0, AIM_ASSIST_TAN],
  [0, -AIM_ASSIST_TAN],
];

const _raycaster = new THREE.Raycaster();
const _camPos = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

interface ProxyUserData {
  slotId?: string;
  productId?: string;
  worldPosition?: readonly [number, number, number];
  faceNormalX?: number;
}

interface ValidRayHit {
  readonly slotId: string;
  readonly productId: string;
  readonly worldPosition: readonly [number, number, number];
  readonly distance: number;
}

/**
 * Finds the nearest front-facing product hit along a single ray.
 * Rejects back-of-shelf hits so players cannot pick items through solid gondola backplanes.
 */
function findNearestValidHit(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDistance: number,
): ValidRayHit | null {
  // Raycast layer discipline: strictly test INTERACT_LAYER (0) ONLY so the cart
  // (CART_IGNORE_LAYER = 2) and viewmodel arms/hands (VIEWMODEL_LAYER = 3) are ALWAYS ignored.
  _raycaster.layers.set(INTERACT_LAYER);
  _raycaster.near = 0.05;
  _raycaster.far = maxDistance;
  _raycaster.set(origin, direction);

  const hits = _raycaster.intersectObjects(productProxyRegistry, false);

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const data = hit.object.userData as ProxyUserData;
    if (!data.slotId || !data.productId || !data.worldPosition) continue;

    if (data.faceNormalX && data.faceNormalX !== 0) {
      const camOffsetX = origin.x - data.worldPosition[0];
      if (camOffsetX * data.faceNormalX < -0.05) {
        continue;
      }
    }

    return {
      slotId: data.slotId,
      productId: data.productId,
      worldPosition: data.worldPosition,
      distance: hit.distance,
    };
  }

  return null;
}

/**
 * Center-screen raycasting interaction loop:
 * - Restricts raycaster strictly to INTERACT_LAYER (0), ignoring cart & viewmodel arms/hands
 * - 3.5m pickable range + 6.0m out-of-range detection ("Move closer") + out-of-stock check
 * - 4-ray ~2-degree cone aim-assist picks nearest valid hit when the center ray misses
 * - 120ms hover-loss grace eliminates tooltip flicker
 * - 150ms pickup debounce prevents double adds
 * - Publishes hit telemetry to `livePlayer.debugRay` for the temporary F3 dev overlay
 */
export function Interaction() {
  const { camera } = useThree();
  const elapsedRef = useRef(0);
  const lastHitAtRef = useRef(0);
  const lastPickAtRef = useRef(0);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, MAX_DELTA_TIME);
    const gameStore = useGameStore.getState();

    if (gameStore.screen !== 'playing') {
      if (gameStore.hoveredProduct !== null) {
        gameStore.setHoveredProduct(null);
      }
      livePlayer.pickRequested = false;
      livePlayer.debugRay.hitName = 'none';
      livePlayer.debugRay.hitDistance = null;
      livePlayer.debugRay.hitStatus = 'idle';
      livePlayer.debugRay.usedAimAssist = false;
      return;
    }

    const now = performance.now();

    // Perform raycast at 25Hz (or immediately when Pick is pressed)
    elapsedRef.current += dt;
    if (elapsedRef.current >= RAYCAST_INTERVAL_S || livePlayer.pickRequested) {
      elapsedRef.current = 0;

      camera.updateMatrixWorld();
      camera.getWorldPosition(_camPos);
      camera.getWorldDirection(_camForward);
      _camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      _camUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

      // 1. Primary center ray
      let bestHit = findNearestValidHit(_camPos, _camForward, OUT_OF_RANGE_MAX_M);
      let usedAimAssist = false;

      // 2. Aim-assist fallback: cast 4 extra rays in a ~2-degree cone and pick nearest valid hit
      if (!bestHit) {
        for (let i = 0; i < AIM_ASSIST_OFFSETS.length; i++) {
          const [ox, oy] = AIM_ASSIST_OFFSETS[i];
          _rayDir
            .copy(_camForward)
            .addScaledVector(_camRight, ox)
            .addScaledVector(_camUp, oy)
            .normalize();
          const coneHit = findNearestValidHit(_camPos, _rayDir, OUT_OF_RANGE_MAX_M);
          if (coneHit && (!bestHit || coneHit.distance < bestHit.distance)) {
            bestHit = coneHit;
            usedAimAssist = true;
          }
        }
      }

      if (bestHit) {
        const product = getProductById(bestHit.productId);
        if (product) {
          lastHitAtRef.current = now;
          const cartEntry = useCartStore
            .getState()
            .items.find((entry) => entry.product.id === product.id);
          const atStockLimit = (cartEntry?.quantity ?? 0) >= MAX_CART_QTY_PER_ITEM;

          let status: HoverTargetStatus = 'pickable';
          if (bestHit.distance > PICK_RANGE_M) {
            status = 'out-of-range';
          } else if (atStockLimit) {
            status = 'out-of-stock';
          }

          livePlayer.debugRay.hitName = `${product.name} (${bestHit.slotId})`;
          livePlayer.debugRay.hitDistance = bestHit.distance;
          livePlayer.debugRay.hitStatus = status;
          livePlayer.debugRay.usedAimAssist = usedAimAssist;

          gameStore.setHoveredProduct({
            slotId: bestHit.slotId,
            product,
            worldPosition: bestHit.worldPosition,
            distance: bestHit.distance,
            status,
          });
        } else {
          gameStore.setHoveredProduct(null);
        }
      } else {
        livePlayer.debugRay.hitName = 'none';
        livePlayer.debugRay.hitDistance = null;
        livePlayer.debugRay.hitStatus = 'idle';
        livePlayer.debugRay.usedAimAssist = false;

        if (gameStore.hoveredProduct !== null) {
          // Hold last hovered target for 120ms after ray leaves to eliminate tooltip flicker
          const hp = gameStore.hoveredProduct.worldPosition;
          const distToHovered = Math.hypot(
            _camPos.x - hp[0],
            _camPos.y - hp[1],
            _camPos.z - hp[2],
          );
          if (
            distToHovered > OUT_OF_RANGE_MAX_M + 0.2 ||
            now - lastHitAtRef.current > HOVER_LOSS_GRACE_MS
          ) {
            gameStore.setHoveredProduct(null);
          }
        }
      }
    }

    // Consume KeyE / Pick button trigger with 150ms debounce
    if (livePlayer.pickRequested) {
      livePlayer.pickRequested = false;
      if (now - lastPickAtRef.current < PICK_COOLDOWN_MS) {
        return;
      }

      const target = useGameStore.getState().hoveredProduct;
      if (!target) return;

      if (target.status === 'out-of-range') {
        lastPickAtRef.current = now;
        gameStore.showToast('Move closer to pick this item', 'warning');
        return;
      }

      if (target.status === 'out-of-stock') {
        lastPickAtRef.current = now;
        gameStore.showToast(`Stock limit reached for ${target.product.name} (max 10)`, 'warning');
        return;
      }

      lastPickAtRef.current = now;
      const result = useCartStore.getState().addItem(target.product, target.worldPosition);
      if (result.added) {
        gameStore.advanceOnboardingTo(2);
        gameStore.showToast(`Added ${target.product.name} to cart`, 'info');
      } else if (result.reason === 'max-limit') {
        gameStore.showToast(`Maximum 10 units per item (${target.product.name})`, 'warning');
      }
    }
  });

  return null;
}
