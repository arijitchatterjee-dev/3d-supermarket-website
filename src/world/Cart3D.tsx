import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { BRAND } from '../config/brand';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';
import type { Product } from '../types';
import { createSoftShadowTexture } from '../utils/textures';

const MAX_VISIBLE_CART_ITEMS = 24;

interface BasketSlot {
  readonly key: string;
  readonly product: Product;
  readonly localPos: readonly [number, number, number];
  readonly rotY: number;
}

/**
 * Multi-part procedural 3D shopping cart pushed ahead of the player in first-person.
 * Smoothly trails player turns via exponential damping, subtly vibrates on stride,
 * and visually fills with miniature 3D products as the shopper picks items.
 *
 * AUDIT FIXES:
 * 1. Reads `lastAddedAt` inside `useFrame` via `getState()` instead of subscribing in React.
 * 2. Shares memoized unit geometries for basket products & disposes geometries + shadow texture on unmount.
 * 3. Uses a soft radial-feathered contact shadow texture at Y = 0.006 with `polygonOffset`.
 */
export const Cart3D = memo(function Cart3D() {
  const screen = useGameStore((s) => s.screen);
  const items = useCartStore((s) => s.items);
  const cartRef = useRef<THREE.Group>(null);
  const smoothedYawRef = useRef(livePlayer.yaw);
  const bobPhaseRef = useRef(0);

  const softCircleShadowTex = useMemo(() => createSoftShadowTexture('circle'), []);
  const sharedGeos = useMemo(
    () => ({
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      unitCyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
      produce: new THREE.DodecahedronGeometry(0.075, 1),
    }),
    [],
  );

  useEffect(() => {
    return () => {
      softCircleShadowTex.dispose();
      sharedGeos.unitBox.dispose();
      sharedGeos.unitCyl.dispose();
      sharedGeos.produce.dispose();
    };
  }, [softCircleShadowTex, sharedGeos]);

  // Flatten cart quantities into deterministic visual basket placements (2 neat layers)
  const basketItems = useMemo<readonly BasketSlot[]>(() => {
    const flat: BasketSlot[] = [];
    for (const entry of items) {
      for (let q = 0; q < entry.quantity; q++) {
        if (flat.length >= MAX_VISIBLE_CART_ITEMS) break;
        const idx = flat.length;
        const layer = Math.floor(idx / 12);
        const inLayer = idx % 12;
        const col = inLayer % 4;
        const row = Math.floor(inLayer / 4);
        const lx = -0.21 + col * 0.14;
        const lz = -0.22 + row * 0.2;
        const ly = 0.72 + layer * 0.18;
        flat.push({
          key: `${entry.product.id}-${q}`,
          product: entry.product,
          localPos: [lx, ly, lz],
          rotY: ((idx * 37) % 100) * 0.04,
        });
      }
      if (flat.length >= MAX_VISIBLE_CART_ITEMS) break;
    }
    return flat;
  }, [items]);

  useFrame((_, rawDelta) => {
    if (!cartRef.current) return;
    if (
      screen === 'title' ||
      screen === 'loading' ||
      screen === 'checkout' ||
      screen === 'receipt'
    ) {
      cartRef.current.visible = false;
      return;
    }
    cartRef.current.visible = true;

    const dt = Math.min(rawDelta, 0.05);
    // Shortest-angle yaw damping so the cart trails turns with physical inertia
    let deltaYaw = livePlayer.yaw - smoothedYawRef.current;
    while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
    smoothedYawRef.current += deltaYaw * (1 - Math.exp(-12 * dt));

    const forwardX = -Math.sin(smoothedYawRef.current);
    const forwardZ = -Math.cos(smoothedYawRef.current);

    // Position the cart 1.38m ahead of player feet so basket & contents are prominently visible
    const targetX = livePlayer.x + forwardX * 1.38;
    const targetZ = livePlayer.z + forwardZ * 1.38;

    bobPhaseRef.current += livePlayer.speed * dt * 2.4;
    const rollSway = Math.sin(bobPhaseRef.current) * Math.min(1, livePlayer.speed * 0.25) * 0.012;

    // Tactile downward jolt when an item lands in the cart (read imperatively with 0 re-renders)
    const lastAddedAt = useCartStore.getState().lastAddedAt;
    const sinceAdd = (performance.now() - lastAddedAt) / 1000;
    const jolt =
      sinceAdd > 0.32 && sinceAdd < 0.58
        ? Math.sin(((sinceAdd - 0.32) / 0.26) * Math.PI) * 0.025
        : 0;

    cartRef.current.position.set(targetX, -jolt, targetZ);
    cartRef.current.rotation.set(0, smoothedYawRef.current, rollSway);

    // Publish basket center in world coordinates for fly-to-cart Bezier arc target
    livePlayer.cartWorldX = targetX;
    livePlayer.cartWorldY = 0.86;
    livePlayer.cartWorldZ = targetZ;
  });

  return (
    <group ref={cartRef} name="player-shopping-cart">
      {/* Soft radial contact shadow under moving shopping cart */}
      <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.18, 1.32]} />
        <meshBasicMaterial
          map={softCircleShadowTex}
          transparent
          opacity={0.78}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* 4 Swivel Caster Wheels & Forks */}
      {[
        [-0.27, -0.34],
        [0.27, -0.34],
        [-0.27, 0.34],
        [0.27, 0.34],
      ].map(([wx, wz], idx) => (
        <group key={`wheel-${idx}`} position={[wx, 0.06, wz]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.055, 0.055, 0.032, 12]} />
            <meshStandardMaterial color="#1F2429" roughness={0.88} />
          </mesh>
          <mesh position={[0, 0.065, 0]}>
            <boxGeometry args={[0.04, 0.09, 0.04]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.18} metalness={0.9} />
          </mesh>
        </group>
      ))}

      {/* Lower Tubular Chrome Chassis & Under-Tray */}
      <mesh position={[0, 0.18, 0]}>
        <boxGeometry args={[0.58, 0.035, 0.76]} />
        <meshStandardMaterial color="#AEB8C4" roughness={0.18} metalness={0.9} />
      </mesh>
      {/* Rear Angled Uprights Supporting Push Handle */}
      {[-0.29, 0.29].map((ux, idx) => (
        <mesh key={`upright-${idx}`} position={[ux, 0.62, 0.37]} rotation={[0.14, 0, 0]}>
          <cylinderGeometry args={[0.018, 0.018, 0.94, 8]} />
          <meshStandardMaterial color="#CBD5E1" roughness={0.16} metalness={0.92} />
        </mesh>
      ))}

      {/* Basket Base Deck */}
      <mesh position={[0, 0.58, -0.02]}>
        <boxGeometry args={[0.62, 0.03, 0.76]} />
        <meshStandardMaterial color="#CBD5E1" roughness={0.26} metalness={0.85} />
      </mesh>

      {/* Wireframe Perforated Chrome Basket Walls */}
      <mesh position={[0, 0.78, -0.4]}>
        <boxGeometry args={[0.64, 0.4, 0.02]} />
        <meshStandardMaterial color="#B8C4D0" roughness={0.2} metalness={0.88} wireframe />
      </mesh>
      <mesh position={[0, 0.78, 0.36]}>
        <boxGeometry args={[0.64, 0.4, 0.02]} />
        <meshStandardMaterial color="#B8C4D0" roughness={0.2} metalness={0.88} wireframe />
      </mesh>
      <mesh position={[-0.315, 0.78, -0.02]}>
        <boxGeometry args={[0.02, 0.4, 0.76]} />
        <meshStandardMaterial color="#B8C4D0" roughness={0.2} metalness={0.88} wireframe />
      </mesh>
      <mesh position={[0.315, 0.78, -0.02]}>
        <boxGeometry args={[0.02, 0.4, 0.76]} />
        <meshStandardMaterial color="#B8C4D0" roughness={0.2} metalness={0.88} wireframe />
      </mesh>

      {/* Top Protective Bumper Rim (Brand Primary Color) */}
      <mesh position={[0, 0.98, -0.4]}>
        <boxGeometry args={[0.66, 0.036, 0.038]} />
        <meshStandardMaterial color={BRAND.primaryColor} roughness={0.42} />
      </mesh>
      <mesh position={[-0.32, 0.98, -0.02]}>
        <boxGeometry args={[0.034, 0.036, 0.78]} />
        <meshStandardMaterial color={BRAND.primaryColor} roughness={0.42} />
      </mesh>
      <mesh position={[0.32, 0.98, -0.02]}>
        <boxGeometry args={[0.034, 0.036, 0.78]} />
        <meshStandardMaterial color={BRAND.primaryColor} roughness={0.42} />
      </mesh>

      {/* Ergonomic Branded Push Handle Bar */}
      <mesh position={[0, 1.07, 0.44]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.026, 0.026, 0.64, 14]} />
        <meshStandardMaterial color={BRAND.primaryColor} roughness={0.32} metalness={0.14} />
      </mesh>
      {[-0.29, 0.29].map((gx, idx) => (
        <mesh key={`grip-${idx}`} position={[gx, 1.07, 0.44]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.032, 0.032, 0.075, 12]} />
          <meshStandardMaterial color={BRAND.accentColor} roughness={0.38} />
        </mesh>
      ))}
      <RoundedBox args={[0.24, 0.08, 0.024]} radius={0.01} position={[0, 1.07, 0.415]}>
        <meshStandardMaterial color="#182126" roughness={0.45} />
      </RoundedBox>

      {/* Live Picked 3D Products Stacked Inside Basket (shared unit geometries) */}
      <group name="cart-contents">
        {basketItems.map((slot) => {
          const [w, h, d] = slot.product.dimensions;
          const scale = 0.56;
          return (
            <group
              key={slot.key}
              position={[slot.localPos[0], slot.localPos[1], slot.localPos[2]]}
              rotation={[0, slot.rotY, 0]}
            >
              {slot.product.shape === 'bottle' || slot.product.shape === 'jar' ? (
                <>
                  <mesh geometry={sharedGeos.unitCyl} scale={[w * scale * 0.96, h * scale, w * scale * 0.96]}>
                    <meshStandardMaterial color={slot.product.primaryColor} roughness={0.24} metalness={0.14} />
                  </mesh>
                  <mesh
                    geometry={sharedGeos.unitCyl}
                    position={[0, h * scale * 0.52, 0]}
                    scale={[w * scale * 0.48, 0.035, w * scale * 0.48]}
                  >
                    <meshStandardMaterial color={slot.product.capColor} roughness={0.3} />
                  </mesh>
                </>
              ) : slot.product.shape === 'produce' ? (
                <mesh geometry={sharedGeos.produce}>
                  <meshStandardMaterial color={slot.product.primaryColor} roughness={0.65} />
                </mesh>
              ) : (
                <>
                  <mesh geometry={sharedGeos.unitBox} scale={[w * scale, h * scale, d * scale]}>
                    <meshStandardMaterial color={slot.product.primaryColor} roughness={0.54} />
                  </mesh>
                  <mesh
                    geometry={sharedGeos.unitBox}
                    scale={[w * scale * 1.04, h * scale * 0.34, d * scale * 1.04]}
                  >
                    <meshStandardMaterial color={slot.product.accentColor} roughness={0.35} />
                  </mesh>
                </>
              )}
            </group>
          );
        })}
      </group>
    </group>
  );
});
