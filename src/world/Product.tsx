import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { PRODUCTS, getProductById } from '../data/products';
import { INTERACT_LAYER } from '../game/compoundCollision';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';
import type { Product, ProductShape, ShelfSlot } from '../types';
import {
  disposeProductTextureCache,
  getProductLabelTexture,
  getSaleWobblerTexture,
  getShelfTagTexture,
} from '../utils/productTextures';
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
  'bag',
  'bread',
];

const TAG_CULL_DISTANCE_M = 12;
const TAG_CULL_DIST_SQ = TAG_CULL_DISTANCE_M * TAG_CULL_DISTANCE_M;
const TAG_UPDATE_INTERVAL_S = 0.1; // 10Hz distance culling (zero per-frame overhead)

// Module-scoped scratch objects to guarantee zero GC allocations inside useFrame
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _euler = new THREE.Euler();

/**
 * Creates a sculpted pillow-pouch geometry: pinched top & bottom heat-seals
 * with a plump puffed center belly (authentic Indian chips / namkeen / drink pouch).
 */
function createPillowPouchGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1, 6, 8, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i); // [-0.5, 0.5]
    const y = pos.getY(i); // [-0.5, 0.5]
    const z = pos.getZ(i); // [-0.5, 0.5]
    const ny = Math.abs(y) * 2; // [0, 1]
    const nx = Math.abs(x) * 2; // [0, 1]
    // Pinch Z flat toward top & bottom crimp edges; puff belly in center
    const sealPinch = Math.max(0.14, 1 - Math.pow(ny, 2.2) * 0.86);
    const bellyBulge = 0.84 + (1 - nx * nx) * (1 - ny * ny) * 0.34;
    const widthFlare = 1 + Math.pow(ny, 2.4) * 0.05;
    pos.setXYZ(i, x * widthFlare, y, z * sealPinch * bellyBulge);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a matching slightly curved front-belly label quad for pillow pouches
 * so the CanvasTexture sits cleanly proud of the puffed pouch without clipping.
 */
function createPouchLabelGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(0.84, 0.72, 6, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const ny = Math.abs(y) * 2;
    const nx = Math.abs(x) * 2;
    const sealPinch = Math.max(0.14, 1 - Math.pow(ny, 2.2) * 0.86);
    const bellyBulge = 0.84 + (1 - nx * nx) * (1 - ny * ny) * 0.34;
    const zSurface = 0.5 * sealPinch * bellyBulge + 0.025;
    pos.setZ(i, zSurface);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a gusseted stand-up rice/flour sack geometry: fuller settled base
 * tapering cleanly toward a folded top stitched edge.
 */
function createFlourBagGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1, 6, 8, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // -0.5 bottom, +0.5 top
    const z = pos.getZ(i);
    const tTop = y + 0.5; // 0 at base, 1 at top
    const nx = Math.abs(x) * 2;
    const widthScale = 1.04 - tTop * 0.14;
    const depthScale = 1.08 - Math.pow(tTop, 1.5) * 0.64;
    const belly = 1 + (1 - nx * nx) * Math.sin(tTop * Math.PI) * 0.14;
    pos.setXYZ(i, x * widthScale, y, z * depthScale * belly);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a curved front label quad aligned to the tapered front face of a rice/flour bag.
 */
function createBagLabelGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(0.84, 0.74, 4, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const tTop = y + 0.5;
    const nx = Math.abs(x) * 2;
    const depthScale = 1.08 - Math.pow(tTop, 1.5) * 0.64;
    const belly = 1 + (1 - nx * nx) * Math.sin(tTop * Math.PI) * 0.14;
    const zSurface = 0.5 * depthScale * belly + 0.024;
    pos.setXYZ(i, x * (1.02 - tTop * 0.12), y, zSurface);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a rounded bakery sandwich bread loaf geometry with flat base walls
 * and a smooth domed oven-baked crown.
 */
function createBreadLoafGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1, 8, 8, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Lower pan section stays mostly rectangular; upper 45% domes smoothly into a rounded loaf top
    if (y > 0.04) {
      const domeT = (y - 0.04) / 0.46; // [0, 1]
      const arch = Math.sqrt(Math.max(0.08, 1 - domeT * domeT * 0.84));
      const zRound = z * (0.42 + 0.58 * arch);
      const xRound = x * (0.86 + 0.14 * arch);
      const crownLift = (1 - 4 * z * z) * 0.08 * domeT;
      pos.setXYZ(i, xRound, y + crownLift, zRound);
    } else {
      // Gentle softness on lower pan corners
      const cornerSoft = 1 - Math.pow(Math.abs(x) * 2, 4) * 0.04;
      pos.setXYZ(i, x, y, z * cornerSoft);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createPrimaryGeometry(shape: ProductShape): THREE.BufferGeometry {
  switch (shape) {
    case 'produce': {
      // Stylized plump fruit sphere slightly oblate for natural apple/mango/orange/tomato silhouette
      const geo = new THREE.SphereGeometry(0.45, 16, 12);
      geo.scale(1.06, 0.88, 0.96);
      return geo;
    }
    case 'carton':
      return new THREE.BoxGeometry(1, 0.92, 1);
    case 'butter':
      return new THREE.BoxGeometry(1, 0.94, 1);
    case 'tub':
      return new THREE.CylinderGeometry(0.5, 0.4, 1, 16);
    case 'pouch':
      return createPillowPouchGeometry();
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'bag':
      return createFlourBagGeometry();
    case 'bread':
      return createBreadLoafGeometry();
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
      return new THREE.LatheGeometry(points, 16);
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
      return new THREE.LatheGeometry(points, 16);
    }
  }
}

function createCapGeometry(shape: ProductShape): THREE.BufferGeometry {
  switch (shape) {
    case 'bottle':
      return new THREE.CylinderGeometry(0.23, 0.23, 0.14, 12);
    case 'jar':
      return new THREE.CylinderGeometry(0.41, 0.41, 0.16, 14);
    case 'carton':
      return new THREE.CylinderGeometry(0.15, 0.15, 0.1, 10);
    case 'tub':
      return new THREE.CylinderGeometry(0.53, 0.53, 0.14, 16);
    case 'produce':
      // Wooden market crate cradling the fruit display
      return new THREE.BoxGeometry(1.08, 0.42, 1.06);
    case 'bag':
      // Stitched fold-over top cuff on flour/rice sack
      return new THREE.BoxGeometry(0.92, 0.12, 0.34);
    case 'pouch':
      // Thin heat-sealed top crimp matching the pinched pillow-pouch profile
      return new THREE.BoxGeometry(1.02, 0.055, 0.16);
    case 'bread':
      // Bakery wrapper twist-tie seal strip
      return new THREE.BoxGeometry(0.86, 0.08, 0.44);
    default:
      return new THREE.BoxGeometry(0.92, 0.06, 0.88);
  }
}

/**
 * Returns the procedural front-label geometry tailored to each product shape:
 * - Curved cylinder arc for bottles, jars, and yogurt tubs
 * - Contoured front belly quads for pillow pouches and gusseted flour bags
 * - Crisp flat front face quads for cartons, boxes, butter blocks, bread bands, and produce crates
 */
function createLabelGeometry(shape: ProductShape): THREE.BufferGeometry {
  switch (shape) {
    case 'bottle':
      return new THREE.CylinderGeometry(0.505, 0.505, 0.44, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
    case 'jar':
      return new THREE.CylinderGeometry(0.505, 0.505, 0.52, 16, 1, true, -Math.PI * 0.44, Math.PI * 0.88);
    case 'tub':
      return new THREE.CylinderGeometry(0.49, 0.43, 0.62, 16, 1, true, -Math.PI * 0.44, Math.PI * 0.88);
    case 'pouch':
      return createPouchLabelGeometry();
    case 'bag':
      return createBagLabelGeometry();
    case 'bread': {
      const geo = new THREE.PlaneGeometry(0.84, 0.62);
      geo.translate(0, -0.08, 0.514);
      return geo;
    }
    case 'produce': {
      // Front wooden crate sign plaque facing the aisle
      const geo = new THREE.PlaneGeometry(0.82, 0.36);
      geo.translate(0, -0.24, 0.545);
      return geo;
    }
    case 'carton': {
      const geo = new THREE.PlaneGeometry(0.92, 0.84);
      geo.translate(0, 0, 0.512);
      return geo;
    }
    default: {
      // box & butter
      const geo = new THREE.PlaneGeometry(0.92, 0.86);
      geo.translate(0, 0, 0.512);
      return geo;
    }
  }
}

/**
 * Renders one grouped packaging shape using 2 coordinated InstancedMeshes
 * (primary sculpted body + cap/lid/crate) for minimal draw calls across the store.
 * Edge case: `produce` applies seeded per-instance HSL hue/lightness variation via
 * `slot.colorVariant` so fresh fruit spheres look naturally varied yet deterministic.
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
  const capRef = useRef<THREE.InstancedMesh>(null);

  const primaryGeo = useMemo(() => createPrimaryGeometry(shape), [shape]);
  const capGeo = useMemo(() => createCapGeometry(shape), [shape]);

  useEffect(() => {
    return () => {
      primaryGeo.dispose();
      capGeo.dispose();
    };
  }, [primaryGeo, capGeo]);

  useEffect(() => {
    if (!bodyRef.current || !capRef.current) return;

    entries.forEach(({ slot, product }, i) => {
      const [w, h, d] = product.dimensions;
      const [px, py, pz] = slot.position;
      const rotY = slot.rotationY + slot.jitterRotY;

      _dummy.position.set(px, py + (shape === 'produce' ? 0.04 : 0), pz);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.set(w * slot.scale, h * slot.scale, d * slot.scale);
      _dummy.updateMatrix();
      bodyRef.current!.setMatrixAt(i, _dummy.matrix);

      _color.set(product.primaryColor);
      if (shape === 'produce') {
        // Seeded organic fruit hue/lightness variation (stable between reloads)
        const v = slot.colorVariant - 0.5;
        _color.offsetHSL(v * 0.045, v * 0.08, v * 0.09);
      }
      bodyRef.current!.setColorAt(i, _color);

      const capYOffset =
        shape === 'produce'
          ? -h * 0.24
          : shape === 'bottle' || shape === 'jar'
            ? h * 0.48
            : shape === 'tub'
              ? h * 0.46
              : shape === 'bag'
                ? h * 0.46
                : shape === 'bread'
                  ? h * 0.43
                  : h * 0.48;
      _dummy.position.set(px, py + capYOffset, pz);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.set(w * slot.scale, h * slot.scale, d * slot.scale);
      _dummy.updateMatrix();
      capRef.current!.setMatrixAt(i, _dummy.matrix);
      capRef.current!.setColorAt(
        i,
        _color.set(shape === 'produce' ? '#9C6B3B' : product.capColor),
      );
    });

    // Instancing edge case: always call computeBoundingSphere() after writing instanceMatrix
    // so Three.js frustum culling doesn't cull off-origin shelves using the unit geometry sphere.
    for (const mesh of [bodyRef.current, capRef.current]) {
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
          roughness={isGlossy ? 0.24 : shape === 'bread' ? 0.85 : 0.62}
          metalness={isGlossy ? 0.14 : 0.03}
        />
      </instancedMesh>
      <instancedMesh ref={capRef} args={[capGeo, undefined, entries.length]}>
        <meshStandardMaterial
          roughness={shape === 'produce' ? 0.84 : 0.34}
          metalness={shape === 'produce' ? 0.04 : 0.18}
        />
      </instancedMesh>
    </group>
  );
});

/**
 * Renders procedural CanvasTexture labels batched as ONE InstancedMesh per product.
 * Texture caching edge case: every instance of the same product shares a single cached
 * CanvasTexture (`getProductLabelTexture(product.id)`), avoiding duplicate VRAM uploads.
 */
const ProductLabelBatch = memo(function ProductLabelBatch({
  product,
  slots,
  labelGeo,
  maxAnisotropy,
}: {
  readonly product: Product;
  readonly slots: readonly ShelfSlot[];
  readonly labelGeo: THREE.BufferGeometry;
  readonly maxAnisotropy: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const material = useMemo(() => {
    const texture = getProductLabelTexture(product, maxAnisotropy);
    return new THREE.MeshStandardMaterial({
      map: texture,
      roughness: product.shape === 'bottle' || product.shape === 'pouch' ? 0.32 : 0.56,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }, [product, maxAnisotropy]);

  useEffect(() => {
    return () => {
      // Material disposed per batch; underlying CanvasTexture is disposed centrally by cache cleanup
      material.dispose();
    };
  }, [material]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const [w, h, d] = product.dimensions;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const [px, py, pz] = slot.position;
      const rotY = slot.rotationY + slot.jitterRotY;
      const yOff =
        product.shape === 'bottle' ? -h * 0.06 : product.shape === 'jar' ? -h * 0.02 : 0;

      _dummy.position.set(px, py + yOff, pz);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.set(w * slot.scale, h * slot.scale, d * slot.scale);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [product, slots]);

  if (slots.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[labelGeo, material, slots.length]}
    />
  );
});

interface PreparedTagInstance {
  readonly x: number;
  readonly z: number;
  readonly matrix: THREE.Matrix4;
}

interface PreparedProductTagGroup {
  readonly product: Product;
  readonly instances: readonly PreparedTagInstance[];
}

interface PreparedWobbler {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly phase: number;
}

/**
 * Batched Shelf-Edge Price Tags & Seeded "SALE" Wobbler Flags:
 * - Zero per-tag React components: batches all price tags by product into InstancedMeshes
 *   sharing cached CanvasTextures (`getShelfTagTexture`), plus ONE InstancedMesh for all wobblers.
 * - Distance-culls tags & wobblers beyond 12m from `livePlayer` inside a single 10Hz useFrame
 *   using `mesh.count` + `mesh.visible` with zero per-frame allocations.
 */
const ShelfPriceTags = memo(function ShelfPriceTags({
  maxAnisotropy,
}: {
  readonly maxAnisotropy: number;
}) {
  const tagMeshRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const wobblerMeshRef = useRef<THREE.InstancedMesh>(null);
  const prevVisibleMaskRef = useRef<string[]>([]);
  const cullElapsedRef = useRef(TAG_UPDATE_INTERVAL_S); // Run on first frame immediately

  // Shared geometries for all shelf-edge price tags (0.28m x 0.11m, crisp at 2m) & SALE wobblers
  const { tagGeo, wobblerGeo } = useMemo(
    () => ({
      tagGeo: new THREE.PlaneGeometry(0.28, 0.11),
      wobblerGeo: new THREE.PlaneGeometry(0.145, 0.145),
    }),
    [],
  );

  // Precompute world matrices once for every price tag & SALE wobbler (zero Matrix4 allocs in useFrame)
  const { tagGroups, wobblers } = useMemo(() => {
    const byProduct = new Map<string, PreparedTagInstance[]>();
    const wobblerList: PreparedWobbler[] = [];
    const tmp = new THREE.Object3D();

    for (let i = 0; i < SHELF_SLOTS.length; i++) {
      const slot = SHELF_SLOTS[i];
      const [tx, ty, tz] = slot.tagPosition;

      tmp.position.set(tx, ty, tz);
      _euler.set(slot.tagTiltX, slot.tagRotationY, 0, 'YXZ');
      tmp.quaternion.setFromEuler(_euler);
      tmp.scale.set(1, 1, 1);
      tmp.updateMatrix();

      const list = byProduct.get(slot.productId) ?? [];
      list.push({ x: tx, z: tz, matrix: tmp.matrix.clone() });
      byProduct.set(slot.productId, list);

      if (slot.hasSaleWobbler) {
        // Protrude slightly past the shelf rail into the aisle like a real retail clip-on wobbler
        const outwardX = Math.sin(slot.tagRotationY);
        wobblerList.push({
          x: tx + outwardX * 0.055,
          y: ty - 0.055,
          z: tz + 0.16,
          rotY: slot.tagRotationY,
          phase: i * 0.73,
        });
      }
    }

    const groups: PreparedProductTagGroup[] = [];
    for (const product of PRODUCTS) {
      const instances = byProduct.get(product.id);
      if (instances && instances.length > 0) {
        groups.push({ product, instances });
      }
    }
    return { tagGroups: groups, wobblers: wobblerList };
  }, []);

  // Create one material per product tag group referencing the cached CanvasTexture
  const tagMaterials = useMemo(
    () =>
      tagGroups.map(
        (group) =>
          new THREE.MeshStandardMaterial({
            map: getShelfTagTexture(group.product, maxAnisotropy),
            roughness: 0.72,
            metalness: 0.02,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          }),
      ),
    [tagGroups, maxAnisotropy],
  );

  const wobblerMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: getSaleWobblerTexture(maxAnisotropy),
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.55,
        metalness: 0.04,
      }),
    [maxAnisotropy],
  );

  useEffect(() => {
    return () => {
      tagGeo.dispose();
      wobblerGeo.dispose();
      tagMaterials.forEach((m) => m.dispose());
      wobblerMaterial.dispose();
    };
  }, [tagGeo, wobblerGeo, tagMaterials, wobblerMaterial]);

  useFrame((state, rawDelta) => {
    const px = livePlayer.x;
    const pz = livePlayer.z;

    // 1. Distance-cull shelf-edge price tags at 10Hz (> 12m hidden via mesh.count & mesh.visible)
    cullElapsedRef.current += Math.min(rawDelta, 0.05);
    if (cullElapsedRef.current >= TAG_UPDATE_INTERVAL_S) {
      cullElapsedRef.current = 0;

      for (let g = 0; g < tagGroups.length; g++) {
        const mesh = tagMeshRefs.current[g];
        if (!mesh) continue;
        const instances = tagGroups[g].instances;

        let mask = '';
        let visCount = 0;
        for (let i = 0; i < instances.length; i++) {
          const inst = instances[i];
          const dx = inst.x - px;
          const dz = inst.z - pz;
          if (dx * dx + dz * dz <= TAG_CULL_DIST_SQ) {
            mask += '1';
            visCount++;
          } else {
            mask += '0';
          }
        }

        // Only touch GPU instance buffers when visibility membership actually changes
        if (prevVisibleMaskRef.current[g] !== mask) {
          prevVisibleMaskRef.current[g] = mask;
          let writeIdx = 0;
          for (let i = 0; i < instances.length; i++) {
            if (mask.charCodeAt(i) === 49) {
              mesh.setMatrixAt(writeIdx++, instances[i].matrix);
            }
          }
          mesh.count = visCount;
          mesh.visible = visCount > 0;
          if (visCount > 0) {
            mesh.instanceMatrix.needsUpdate = true;
          }
        }
      }
    }

    // 2. Animate & distance-cull "SALE" wobbler flags (gentle HVAC breeze sway within 12m)
    const wMesh = wobblerMeshRef.current;
    if (wMesh && wobblers.length > 0) {
      const t = state.clock.elapsedTime;
      let visWobblers = 0;
      for (let i = 0; i < wobblers.length; i++) {
        const w = wobblers[i];
        const dx = w.x - px;
        const dz = w.z - pz;
        if (dx * dx + dz * dz > TAG_CULL_DIST_SQ) continue;

        const sway = Math.sin(t * 2.4 + w.phase) * 0.09;
        _dummy.position.set(w.x, w.y, w.z);
        _dummy.rotation.set(0, w.rotY, sway);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        wMesh.setMatrixAt(visWobblers++, _dummy.matrix);
      }
      wMesh.count = visWobblers;
      wMesh.visible = visWobblers > 0;
      if (visWobblers > 0) {
        wMesh.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group name="shelf-price-tags-layer">
      {tagGroups.map((group, idx) => (
        <instancedMesh
          key={`tags-${group.product.id}`}
          ref={(el) => {
            tagMeshRefs.current[idx] = el;
          }}
          args={[tagGeo, tagMaterials[idx], group.instances.length]}
          frustumCulled={false}
        />
      ))}

      {wobblers.length > 0 && (
        <instancedMesh
          ref={wobblerMeshRef}
          args={[wobblerGeo, wobblerMaterial, wobblers.length]}
          frustumCulled={false}
        />
      )}
    </group>
  );
});

/**
 * Animated glowing highlight cage rendered around the currently targeted
 * grocery item within pick range.
 */
function HoverHighlightOutline({ unitBoxGeo }: { readonly unitBoxGeo: THREE.BoxGeometry }) {
  const hovered = useGameStore((s) => s.hoveredProduct);
  const groupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!groupRef.current || !hovered) return;
    const pulse = 1 + Math.sin(clock.elapsedTime * 6) * 0.028;
    groupRef.current.scale.setScalar(pulse);
  });

  if (!hovered || hovered.status !== 'pickable' || hovered.product.stock <= 0) return null;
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
 * - InstancedMesh rendering per procedural shape (bottle, carton, pillow pouch, jar, box,
 *   butter, tub, rice/flour bag, fruit spheres with color variation, bread loaf)
 * - Cached CanvasTexture procedural labels batched per product
 * - Distance-culled (12m) shelf-edge price tags & seeded animated "SALE" wobbler flags
 * - Invisible lightweight raycast proxy colliders on INTERACT_LAYER (0)
 * - Full GPU disposal of geometries, materials, and texture caches on unmount
 */
export const ProductCatalog3D = memo(function ProductCatalog3D({
  castShadows,
}: {
  readonly castShadows: boolean;
}) {
  const { gl } = useThree();
  const maxAnisotropy = useMemo(() => Math.min(8, gl.capabilities.getMaxAnisotropy()), [gl]);

  const proxyContainerRef = useRef<THREE.Group>(null);
  const sharedUnitBoxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);

  // Memoize one reusable label geometry per ProductShape and dispose cleanly on unmount
  const labelGeosByShape = useMemo(() => {
    const map = new Map<ProductShape, THREE.BufferGeometry>();
    for (const shape of ALL_SHAPES) {
      map.set(shape, createLabelGeometry(shape));
    }
    return map;
  }, []);

  useEffect(() => {
    return () => {
      sharedUnitBoxGeo.dispose();
      labelGeosByShape.forEach((geo) => geo.dispose());
      // Release all cached procedural product label, price tag, and wobbler CanvasTextures
      disposeProductTextureCache();
    };
  }, [sharedUnitBoxGeo, labelGeosByShape]);

  const { groupedByShape, slotsByProduct } = useMemo(() => {
    const byShape = new Map<ProductShape, GroupedSlot[]>();
    const byProduct = new Map<string, ShelfSlot[]>();

    for (const shape of ALL_SHAPES) {
      byShape.set(shape, []);
    }
    for (const slot of SHELF_SLOTS) {
      const product = getProductById(slot.productId);
      if (!product) continue;
      byShape.get(product.shape)?.push({ slot, product });
      const list = byProduct.get(product.id) ?? [];
      list.push(slot);
      byProduct.set(product.id, list);
    }
    return { groupedByShape: byShape, slotsByProduct: byProduct };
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
      mesh.layers.set(INTERACT_LAYER);
      mesh.position.set(slot.position[0], slot.position[1], slot.position[2]);
      mesh.rotation.y = slot.rotationY;
      // Generous invisible padded hit-zone (+0.14m W, +0.12m H, +0.18m D)
      mesh.scale.set(
        product.dimensions[0] + 0.14,
        product.dimensions[1] + 0.12,
        product.dimensions[2] + 0.18,
      );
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
      {/* Sculpted product bodies & caps batched by shape (InstancedMesh) */}
      {ALL_SHAPES.map((shape) => (
        <ProductShapeGroup
          key={shape}
          shape={shape}
          entries={groupedByShape.get(shape) ?? []}
          castShadows={castShadows}
        />
      ))}

      {/* Procedural CanvasTexture front labels batched per product */}
      <group name="product-labels">
        {PRODUCTS.map((product) => {
          const slots = slotsByProduct.get(product.id);
          const geo = labelGeosByShape.get(product.shape);
          if (!slots || slots.length === 0 || !geo) return null;
          return (
            <ProductLabelBatch
              key={`lbl-${product.id}`}
              product={product}
              slots={slots}
              labelGeo={geo}
              maxAnisotropy={maxAnisotropy}
            />
          );
        })}
      </group>

      {/* Distance-culled (12m) shelf-edge price tags & seeded SALE wobblers */}
      <ShelfPriceTags maxAnisotropy={maxAnisotropy} />

      <group ref={proxyContainerRef} name="product-raycast-proxies" />
      <HoverHighlightOutline unitBoxGeo={sharedUnitBoxGeo} />
      <FlyToCartEffects unitBoxGeo={sharedUnitBoxGeo} />
    </group>
  );
});
