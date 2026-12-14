import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getProductById } from '../data/products';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';
import { productProxyRegistry } from '../world/Product';

const INTERACT_RANGE_M = 2.5;
const RAYCAST_INTERVAL_S = 0.05; // 20Hz hover detection keeps CPU usage negligible
const HOVER_LOSS_GRACE_MS = 95; // Hysteresis prevents tooltip flicker on micro-jitter / head-bob
const PICK_COOLDOWN_MS = 180; // Guards against duplicate E / Pick button triggers within one action

const _raycaster = new THREE.Raycaster();
const _screenCenter = new THREE.Vector2(0, 0);

interface ProxyUserData {
  slotId?: string;
  productId?: string;
  worldPosition?: readonly [number, number, number];
  faceNormalX?: number; // -1 for west-facing shelf, +1 for east-facing shelf, 0 for open produce
}

/**
 * Center-screen raycasting interaction loop:
 * - Casts strictly within 2.5m against lightweight shelf product proxy boxes
 * - AUDIT FIXES:
 *   1. Face-normal occlusion check prevents raycasting/picking products THROUGH
 *      the solid backplane of double-sided gondola shelves.
 *   2. 95ms hover-loss grace hysteresis eliminates tooltip & outline flicker
 *      when aiming near hitbox edges during head-bob.
 *   3. Input-level 180ms pickup cooldown complements cartStore's debounce to
 *      prevent double triggers across keyboard + touch controls.
 */
export function Interaction() {
  const { camera } = useThree();
  const elapsedRef = useRef(0);
  const lastHitAtRef = useRef(0);
  const lastPickAtRef = useRef(0);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const gameStore = useGameStore.getState();

    if (gameStore.screen !== 'playing') {
      if (gameStore.hoveredProduct !== null) {
        gameStore.setHoveredProduct(null);
      }
      livePlayer.pickRequested = false;
      return;
    }

    const now = performance.now();

    // Perform center-reticle raycast at 20Hz (or immediately when Pick is pressed)
    elapsedRef.current += dt;
    if (elapsedRef.current >= RAYCAST_INTERVAL_S || livePlayer.pickRequested) {
      elapsedRef.current = 0;

      _raycaster.near = 0.1;
      _raycaster.far = INTERACT_RANGE_M;
      _raycaster.setFromCamera(_screenCenter, camera);

      const hits = _raycaster.intersectObjects(productProxyRegistry, false);

      // Select nearest valid front-facing product (reject back-of-shelf hits)
      let validHit: {
        slotId: string;
        productId: string;
        worldPosition: readonly [number, number, number];
        distance: number;
      } | null = null;

      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        const data = hit.object.userData as ProxyUserData;
        if (!data.slotId || !data.productId || !data.worldPosition) continue;

        // AUDIT FIX: Reject hits from the back side of double-sided shelves
        if (data.faceNormalX && data.faceNormalX !== 0) {
          const camOffsetX = camera.position.x - data.worldPosition[0];
          if (camOffsetX * data.faceNormalX < -0.05) {
            continue;
          }
        }

        validHit = {
          slotId: data.slotId,
          productId: data.productId,
          worldPosition: data.worldPosition,
          distance: hit.distance,
        };
        break;
      }

      if (validHit) {
        const product = getProductById(validHit.productId);
        if (product) {
          lastHitAtRef.current = now;
          gameStore.setHoveredProduct({
            slotId: validHit.slotId,
            product,
            worldPosition: validHit.worldPosition,
            distance: validHit.distance,
          });
        } else {
          gameStore.setHoveredProduct(null);
        }
      } else if (gameStore.hoveredProduct !== null) {
        // AUDIT FIX: Hold hover briefly (95ms) unless player walked out of range to stop edge flicker
        const hp = gameStore.hoveredProduct.worldPosition;
        const distToHovered = Math.hypot(
          camera.position.x - hp[0],
          camera.position.y - hp[1],
          camera.position.z - hp[2],
        );
        if (distToHovered > INTERACT_RANGE_M + 0.15 || now - lastHitAtRef.current > HOVER_LOSS_GRACE_MS) {
          gameStore.setHoveredProduct(null);
        }
      }
    }

    // Consume E / Mobile Pick trigger with cooldown guard against double-triggers
    if (livePlayer.pickRequested) {
      livePlayer.pickRequested = false;
      if (now - lastPickAtRef.current < PICK_COOLDOWN_MS) {
        return;
      }
      const target = useGameStore.getState().hoveredProduct;
      if (target) {
        lastPickAtRef.current = now;
        const result = useCartStore.getState().addItem(target.product, target.worldPosition);
        if (result.added) {
          gameStore.advanceOnboardingTo(2);
          gameStore.showToast(`Added ${target.product.name} to cart`, 'info');
        } else if (result.reason === 'max-limit') {
          gameStore.showToast(`Maximum 10 units per item (${target.product.name})`, 'warning');
        }
      }
    }
  });

  return null;
}
