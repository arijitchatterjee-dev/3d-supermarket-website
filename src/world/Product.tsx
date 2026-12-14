import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getProductById } from '../data/products';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';
import type { Product, ProductShape, ShelfSlot } from '../types';
import { INTERACT_LAYER } from '../game/compoundCollision';
import { SHELF_SLOTS } from './shelfLayout';

/**
 * Shared registry of lightweight invisible proxy meshes used by Interaction.tsx
 * for fast raycasting without traversing the entire 3D scene graph.
 */
export const productProxyRegistry: THREE.Mesh[] = [];

interface GroupedSlot {
  readonly slot: ShelfSlot;
  readonly product: Product;
}

const ALL_SHAPES: readonly ProductShape[] = [
  'produce',
  'carton',
  'butter',
  'tub',
  'pouch',
  'box',
  'bottle',
  'jar',
];

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();

function createPrimaryGeometry(shape: ProductShape): THREE.BufferGeometry {
  switch (shape) {
    case 'produce': {
      const geo = new THREE.DodecahedronGeometry(0.46, 1);
      geo.scale(1.05, 0.85, 0.95);
      return geo;
    }
    case 'carton':
      return new THREE.BoxGeometry(1, 0.9, 1);
    case 'butter':
      return new THREE.BoxGeometry(1, 0.95, 1);
    case 'tub':
      return new THREE.CylinderGeometry(0.5, 0.4, 1, 16);
    case 'pouch':
      return new THREE.BoxGeometry(1, 1, 0.92, 2, 2, 1);
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'bottle': {
      const points = [
        new THREE.Vector2(0.0, -0.5),
        new THREE.Vector2(0.46, -0.5),
        new THREE.Vector2(0.48, 0.08),
        new THREE.Vector2(0.32, 0.28),
        new THREE.Vector2(0.22, 0.36),
        new THREE.Vector2(0.22, 0.5),
        new THREE.Vector2(0.0, 0.5),
      ];
      return new THREE.LatheGeometry(points, 14);
    }
    case 'jar': {
      const points = [
        new THREE.Vector2(0.0, -0.5),
        new THREE.Vector2(0.46, -0.5),
        new THREE.Vector2(0.48, 0.22),
        new THREE.Vector2(0.38, 0.36),
        new THREE.Vector2(0.38, 0.5),
        new THREE.Vector2(0.0, 0.5),
      ];
      return new THREE.LatheGeometry(points, 14);
    }
  }
}

function createAccentGeometry(shape: ProductShape): THREE.BufferGeometry {
  switch (shape) {
    case 'produce':
      return new THREE.BoxGeometry(1.08, 0.44, 1.06);
    case 'carton':
      return new THREE.BoxGeometry(1.03, 0.34, 1.03);
    case 'butter':
      return new THREE.BoxGeometry(1.03, 0.45, 0.6);
    case 'tub':
      return new THREE.CylinderGeometry(0.53, 0.53, 0.16, 16);
    case 'pouch':
      return new THREE.BoxGeometry(1.03, 0.36, 0.96);
    case 'box':
      return new THREE.BoxGeometry(1.03, 0.34, 1.03);
    case 'bottle':
      return new THREE.CylinderGeometry(0.495, 0.495, 0.36, 14);
    case 'jar':
      return new THREE.CylinderGeometry(0.495, 0.495, 0.34, 14);
  }
}

function createCapGeometry(shape: ProductShape): THREE.BufferGeometry {
  switch (shape) {
    case 'bottle':
      return new THREE.CylinderGeometry(0.23, 0.23, 0.14, 12);
    case 'jar':
      return new THREE.CylinderGeometry(0.41, 0.41, 0.16, 14);
    case 'carton':
      return new THREE.CylinderGeometry(0.14, 0.14, 0.1, 10);
    case 'produce':
      return new THREE.SphereGeometry(0.12, 8, 6);
    default:
      return new THREE.BoxGeometry(0.92, 0.08, 0.88);
  }
}

/**
 * Renders one grouped packaging shape using 3 coordinated InstancedMeshes
 * (primary body, printed label/crate accent, cap/top detail) for rich visual
 * fidelity at < 25 total draw calls across the entire store.
 */
const ProductShapeGroup = memo(function ProductShapeGroup({
  shape,
  entries,
  castShadows,
}: {
  readonly shape: ProductShape;
  readonly entries: readonly GroupedSlot[];
  readonly castShadows: boolean;
}) {
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const accentRef = useRef<THREE.InstancedMesh>(null);
  const capRef = useRef<THREE.InstancedMesh>(null);

  const primaryGeo = useMemo(() => createPrimaryGeometry(shape), [shape]);
  const accentGeo = useMemo(() => createAccentGeometry(shape), [shape]);
  const capGeo = useMemo(() => createCapGeometry(shape), [shape]);

  useEffect(() => {
    return () => {
      primaryGeo.dispose();
      accentGeo.dispose();
      capGeo.dispose();
    };
  }, [primaryGeo, accentGeo, capGeo]);

  useEffect(() => {
    if (!bodyRef.current || !accentRef.current || !capRef.current) return;

    entries.forEach(({ slot, product }, i) => {
      const [w, h, d] = product.dimensions;
      const [px, py, pz] = slot.position;

      _dummy.position.set(px, py + (shape === 'produce' ? 0.03 : 0), pz);
      _dummy.rotation.set(0, slot.rotationY, 0);
      _dummy.scale.set(w * slot.scale, h * slot.scale, d * slot.scale);
      _dummy.updateMatrix();
      bodyRef.current!.setMatrixAt(i, _dummy.matrix);
      bodyRef.current!.setColorAt(i, _color.set(product.primaryColor));

      const accentYOffset = shape === 'produce' ? -h * 0.25 : shape === 'tub' ? h * 0.46 : 0;
      _dummy.position.set(px, py + accentYOffset, pz);
      _dummy.rotation.set(0, slot.rotationY, 0);
      _dummy.scale.set(w * slot.scale, h * slot.scale, d * slot.scale);
      _dummy.updateMatrix();
      accentRef.current!.setMatrixAt(i, _dummy.matrix);
      accentRef.current!.setColorAt(
        i,
        _color.set(shape === 'produce' ? '#9C6B3B' : product.accentColor),
      );

      const capYOffset =
        shape === 'produce'
          ? h * 0.44
          : shape === 'bottle' || shape === 'jar'
            ? h * 0.48
            : h * 0.49;
      _dummy.position.set(px, py + capYOffset, pz);
      _dummy.rotation.set(0, slot.rotationY, 0);
      _dummy.scale.set(w * slot.scale, h * slot.scale, d * slot.scale);
      _dummy.updateMatrix();
      capRef.current!.setMatrixAt(i, _dummy.matrix);
      capRef.current!.setColorAt(i, _color.set(product.capColor));
    });

    for (const mesh of [bodyRef.current, accentRef.current, capRef.current]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [entries, shape]);

  if (entries.length === 0) return null;

  const isGlossy = shape === 'bottle' || shape === 'jar' || shape === 'pouch';

  return (
    <group>
      <instancedMesh
        ref={bodyRef}
        args={[primaryGeo, undefined, entries.length]}
        castShadow={castShadows}
      >
        <meshStandardMaterial
          roughness={isGlossy ? 0.2 : 0.62}
          metalness={isGlossy ? 0.16 : 0.03}
        />
      </instancedMesh>
      <instancedMesh ref={accentRef} args={[accentGeo, undefined, entries.length]}>
        <meshStandardMaterial
          roughness={shape === 'produce' ? 0.84 : 0.34}
          metalness={0.08}
        />
      </instancedMesh>
      <instancedMesh ref={capRef} args={[capGeo, undefined, entries.length]}>
        <meshStandardMaterial roughness={0.28} metalness={0.2} />
      </instancedMesh>
    </group>
  );
});

/**
 * Animated glowing highlight cage rendered around the currently targeted
 * grocery item within 2.5m.
 * AUDIT FIX: Reuses a single memoized unit BoxGeometry scaled per product and
 * disposes it cleanly on unmount instead of recreating geometry on every hover change.
 */
function HoverHighlightOutline({ unitBoxGeo }: { readonly unitBoxGeo: THREE.BoxGeometry }) {
  const hovered = useGameStore((s) => s.hoveredProduct);
  const groupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!groupRef.current || !hovered) return;
    const pulse = 1 + Math.sin(clock.elapsedTime * 6) * 0.028;
    groupRef.current.scale.setScalar(pulse);
  });

  if (!hovered || hovered.status !== 'pickable') return null;
  const [w, h, d] = hovered.product.dimensions;

  return (
    <group
      ref={groupRef}
      position={[
        hovered.worldPosition[0],
        hovered.worldPosition[1],
        hovered.worldPosition[2],
      ]}
    >
      <mesh geometry={unitBoxGeo} scale={[w + 0.07, h + 0.07, d + 0.07]}>
        <meshBasicMaterial
          color="#F59E0B"
          transparent
          opacity={0.18}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={unitBoxGeo} scale={[w + 0.085, h + 0.085, d + 0.085]}>
        <meshStandardMaterial
          color="#FDE68A"
          emissive="#F59E0B"
          emissiveIntensity={2.1}
          wireframe
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * Renders quadratic-Bezier flying product animations from the shelf directly
 * into the live 3D shopping cart basket in front of the player.
 * AUDIT FIX: Shares `unitBoxGeo` instead of allocating fresh BoxGeometries per pickup.
 */
function FlyToCartEffects({ unitBoxGeo }: { readonly unitBoxGeo: THREE.BoxGeometry }) {
  const flyEvents = useCartStore((s) => s.flyEvents);
  const pruneExpired = useCartStore((s) => s.pruneExpiredFlyEvents);
  const meshRefs = useRef<Map<string, THREE.Group>>(new Map());

  useFrame(() => {
    const now = performance.now();
    let hasExpired = false;

    for (const ev of flyEvents) {
      const elapsed = now - ev.startedAt;
      const t = Math.min(1, Math.max(0, elapsed / ev.durationMs));
      if (elapsed >= ev.durationMs) {
        hasExpired = true;
      }
      const grp = meshRefs.current.get(ev.id);
      if (!grp) continue;

      const ease = 1 - Math.pow(1 - t, 3);
      _p0.set(ev.startPos[0], ev.startPos[1], ev.startPos[2]);
      _p2.set(livePlayer.cartWorldX, livePlayer.cartWorldY, livePlayer.cartWorldZ);
      _p1.lerpVectors(_p0, _p2, 0.45);
      _p1.y = Math.max(_p0.y, _p2.y) + 0.58;

      const inv = 1 - ease;
      grp.position.set(
        inv * inv * _p0.x + 2 * inv * ease * _p1.x + ease * ease * _p2.x,
        inv * inv * _p0.y + 2 * inv * ease * _p1.y + ease * ease * _p2.y,
        inv * inv * _p0.z + 2 * inv * ease * _p1.z + ease * ease * _p2.z,
      );
      grp.rotation.set(ease * Math.PI * 1.2, ease * Math.PI * 2.1, 0);
      const scale = 1 - ease * 0.35;
      grp.scale.setScalar(scale);
    }

    if (hasExpired) {
      pruneExpired(now);
    }
  });

  if (flyEvents.length === 0) return null;

  return (
    <group name="fly-to-cart-layer">
      {flyEvents.map((ev) => {
        const [w, h, d] = ev.product.dimensions;
        return (
          <group
            key={ev.id}
            ref={(el) => {
              if (el) meshRefs.current.set(ev.id, el);
              else meshRefs.current.delete(ev.id);
            }}
            position={[ev.startPos[0], ev.startPos[1], ev.startPos[2]]}
          >
            <mesh geometry={unitBoxGeo} scale={[w, h, d]}>
              <meshStandardMaterial
                color={ev.product.primaryColor}
                emissive={ev.product.accentColor}
                emissiveIntensity={0.35}
                roughness={0.35}
              />
            </mesh>
            <mesh geometry={unitBoxGeo} position={[0, h * 0.05, 0]} scale={[w * 1.03, h * 0.32, d * 1.03]}>
              <meshStandardMaterial color={ev.product.accentColor} roughness={0.3} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Stocked supermarket merchandise system:
 * - InstancedMesh rendering of all 24 Indian grocery items across all 5 aisles
 * - Invisible lightweight raycast proxy colliders with `faceNormalX` metadata
 *   so Interaction.tsx never picks products through the solid back of a shelf
 * - Emissive hover outline cage + fly-to-cart Bezier arc animations
 */
export const ProductCatalog3D = memo(function ProductCatalog3D({
  castShadows,
}: {
  readonly castShadows: boolean;
}) {
  const proxyContainerRef = useRef<THREE.Group>(null);
  const sharedUnitBoxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);

  useEffect(() => {
    return () => {
      sharedUnitBoxGeo.dispose();
    };
  }, [sharedUnitBoxGeo]);

  const groupedByShape = useMemo(() => {
    const map = new Map<ProductShape, GroupedSlot[]>();
    for (const shape of ALL_SHAPES) {
      map.set(shape, []);
    }
    for (const slot of SHELF_SLOTS) {
      const product = getProductById(slot.productId);
      if (!product) continue;
      map.get(product.shape)?.push({ slot, product });
    }
    return map;
  }, []);

  // Build invisible raycast proxy meshes once for fast picking + face-normal occlusion checks
  useEffect(() => {
    const container = proxyContainerRef.current;
    if (!container) return;

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const invisibleMat = new THREE.MeshBasicMaterial({
      visible: false,
    });
    const created: THREE.Mesh[] = [];

    for (const slot of SHELF_SLOTS) {
      const product = getProductById(slot.productId);
      if (!product) continue;
      const mesh = new THREE.Mesh(unitBox, invisibleMat);
      // Explicitly place product hit-zones on INTERACT_LAYER (0) tested by Interaction.tsx
      mesh.layers.set(INTERACT_LAYER);
      mesh.position.set(slot.position[0], slot.position[1], slot.position[2]);
      mesh.rotation.y = slot.rotationY;
      // Generous invisible padded hit-zone (+0.14m W, +0.12m H, +0.18m D) so aiming never needs pixel precision
      mesh.scale.set(
        product.dimensions[0] + 0.14,
        product.dimensions[1] + 0.12,
        product.dimensions[2] + 0.18,
      );
      // Publish shelf face outward normal (-1 west, +1 east, 0 open produce island)
      // so Interaction.tsx blocks picking products from behind a double-sided gondola backplane.
      const faceNormalX =
        product.category === 'fruits-veg' ? 0 : slot.rotationY < 0 ? -1 : 1;

      mesh.userData = {
        slotId: slot.slotId,
        productId: product.id,
        worldPosition: slot.position,
        faceNormalX,
      };
      container.add(mesh);
      created.push(mesh);
    }

    productProxyRegistry.length = 0;
    productProxyRegistry.push(...created);

    return () => {
      productProxyRegistry.length = 0;
      created.forEach((mesh) => container.remove(mesh));
      unitBox.dispose();
      invisibleMat.dispose();
    };
  }, []);

  return (
    <group name="stocked-products">
      {ALL_SHAPES.map((shape) => (
        <ProductShapeGroup
          key={shape}
          shape={shape}
          entries={groupedByShape.get(shape) ?? []}
          castShadows={castShadows}
        />
      ))}
      <group ref={proxyContainerRef} name="product-raycast-proxies" />
      <HoverHighlightOutline unitBoxGeo={sharedUnitBoxGeo} />
      <FlyToCartEffects unitBoxGeo={sharedUnitBoxGeo} />
    </group>
  );
});
