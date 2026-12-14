import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { BRAND } from '../config/brand';
import {
  CART_CENTER_FORWARD,
  CART_HANDLE_LOCAL_Z,
  CART_HANDLE_Y,
  CART_IGNORE_LAYER,
  MAX_DELTA_TIME,
} from '../game/compoundCollision';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';
import type { Product } from '../types';
import { createSoftShadowTexture } from '../utils/textures';

// Strict 3x4 slot grid per layer inside the basket (2 layers max = 24 visible items)
const GRID_COLS = 3;
const GRID_ROWS = 4;
const SLOTS_PER_LAYER = GRID_COLS * GRID_ROWS;
const MAX_VISIBLE_CART_ITEMS = SLOTS_PER_LAYER * 2;

const DROP_DURATION_S = 0.26;
const BUMP_DURATION_S = 0.18;
const DROP_START_HEIGHT = 0.44;

const WHEEL_OFFSETS: readonly (readonly [number, number])[] = [
  [-0.24, -0.38], // Front-left
  [0.24, -0.38],  // Front-right
  [-0.24, 0.36],  // Rear-left
  [0.24, 0.36],   // Rear-right
];
const WHEEL_RADIUS = 0.05;

interface BasketSlot {
  readonly key: string;
  readonly product: Product;
  readonly localPos: readonly [number, number, number];
  readonly rotY: number;
}

interface WireBarSpec {
  readonly start: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly radius: number;
}

/**
 * Generates procedural wireframe-style metallic bars for the shopping cart basket
 * (tapered side ribs, front/rear grids, perimeter rails, basket floor grate, and lower tray slats).
 * Rendered via a single InstancedMesh for 1 draw call at 60fps.
 */
function buildWireBarSpecs(): readonly WireBarSpec[] {
  const bars: WireBarSpec[] = [];

  const yBot = 0.56;
  const yTop = 0.96;
  const xBot = 0.265;
  const xTop = 0.295;
  const zFrontBot = -0.42;
  const zFrontTop = -0.46;
  const zBackBot = 0.36;
  const zBackTop = 0.38;

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  // 1. Horizontal perimeter rings (bottom, 3 mid bands, top rail)
  const ringTs = [0, 0.25, 0.5, 0.75, 1];
  for (let i = 0; i < ringTs.length; i++) {
    const t = ringTs[i];
    const y = lerp(yBot, yTop, t);
    const x = lerp(xBot, xTop, t);
    const zF = lerp(zFrontBot, zFrontTop, t);
    const zB = lerp(zBackBot, zBackTop, t);
    const r = i === 0 || i === ringTs.length - 1 ? 0.01 : 0.0055;

    bars.push({ start: [-x, y, zF], end: [x, y, zF], radius: r });
    bars.push({ start: [-x, y, zB], end: [x, y, zB], radius: r });
    bars.push({ start: [-x, y, zF], end: [-x, y, zB], radius: r });
    bars.push({ start: [x, y, zF], end: [x, y, zB], radius: r });
  }

  // 2. Vertical side wall ribs (9 per side, tapering outward slightly toward top)
  const sideSteps = 8;
  for (let i = 0; i <= sideSteps; i++) {
    const t = i / sideSteps;
    const zB = lerp(zFrontBot, zBackBot, t);
    const zT = lerp(zFrontTop, zBackTop, t);
    const r = i === 0 || i === sideSteps ? 0.01 : 0.0055;
    bars.push({ start: [-xBot, yBot, zB], end: [-xTop, yTop, zT], radius: r });
    bars.push({ start: [xBot, yBot, zB], end: [xTop, yTop, zT], radius: r });
  }

  // 3. Vertical front & rear wall ribs (5 interior bars each)
  const endSteps = 6;
  for (let i = 1; i < endSteps; i++) {
    const t = i / endSteps;
    const xB = lerp(-xBot, xBot, t);
    const xT = lerp(-xTop, xTop, t);
    bars.push({ start: [xB, yBot, zFrontBot], end: [xT, yTop, zFrontTop], radius: 0.0055 });
    bars.push({ start: [xB, yBot, zBackBot], end: [xT, yTop, zBackTop], radius: 0.0055 });
  }

  // 4. Basket floor wire grate (longitudinal + transverse bars)
  for (let i = 1; i <= 5; i++) {
    const x = lerp(-xBot, xBot, i / 6);
    bars.push({ start: [x, yBot, zFrontBot], end: [x, yBot, zBackBot], radius: 0.0055 });
  }
  for (let i = 1; i <= 6; i++) {
    const z = lerp(zFrontBot, zBackBot, i / 7);
    bars.push({ start: [-xBot, yBot, z], end: [xBot, yBot, z], radius: 0.0055 });
  }

  // 5. Lower under-basket storage tray frame & wire slats (y = 0.20)
  const trayY = 0.2;
  const trayX = 0.255;
  const trayZF = -0.39;
  const trayZB = 0.37;
  bars.push({ start: [-trayX, trayY, trayZF], end: [trayX, trayY, trayZF], radius: 0.012 });
  bars.push({ start: [-trayX, trayY, trayZB], end: [trayX, trayY, trayZB], radius: 0.012 });
  bars.push({ start: [-trayX, trayY, trayZF], end: [-trayX, trayY, trayZB], radius: 0.012 });
  bars.push({ start: [trayX, trayY, trayZF], end: [trayX, trayY, trayZB], radius: 0.012 });
  for (let i = 1; i <= 5; i++) {
    const x = lerp(-trayX, trayX, i / 6);
    bars.push({ start: [x, trayY, trayZF], end: [x, trayY, trayZB], radius: 0.006 });
  }
  // Front vertical chassis struts supporting basket front from lower tray
  bars.push({ start: [-trayX, trayY, trayZF + 0.06], end: [-xBot, yBot, zFrontBot + 0.04], radius: 0.011 });
  bars.push({ start: [trayX, trayY, trayZF + 0.06], end: [xBot, yBot, zFrontBot + 0.04], radius: 0.011 });
  // Rear angled tubular chrome uprights rising from lower chassis to push handle
  bars.push({
    start: [-trayX, trayY, trayZB - 0.02],
    end: [-0.285, CART_HANDLE_Y, CART_HANDLE_LOCAL_Z],
    radius: 0.014,
  });
  bars.push({
    start: [trayX, trayY, trayZB - 0.02],
    end: [0.285, CART_HANDLE_Y, CART_HANDLE_LOCAL_Z],
    radius: 0.014,
  });

  return bars;
}

/**
 * Procedural 3D Shopping Cart rigidly bound to the compound physics body:
 * - Positioned from the exact shared `CART_CENTER_FORWARD` (1.4m) and `livePlayer.yaw`
 *   so visual geometry and collision circles never disagree.
 * - Basket constructed from thin wireframe-style metallic bars (1 InstancedMesh draw call),
 *   chrome push handle, lower wire tray, soft contact shadow, and 4 swiveling caster wheels.
 * - Items sit in a deterministic 3x4 slot grid and animate in with an ease-out drop from above
 *   followed by a crisp landing scale-bump.
 */
export const Cart3D = memo(function Cart3D() {
  const screen = useGameStore((s) => s.screen);
  const items = useCartStore((s) => s.items);

  const cartRef = useRef<THREE.Group>(null);
  const wireMeshRef = useRef<THREE.InstancedMesh>(null);
  const wheelSwivelRefs = useRef<(THREE.Group | null)[]>([null, null, null, null]);
  const wheelSpinRefs = useRef<(THREE.Mesh | null)[]>([null, null, null, null]);
  const itemGroupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const slotSpawnTimesRef = useRef<Map<string, number>>(new Map());

  const bobPhaseRef = useRef(0);
  const wheelSwivelAngleRef = useRef(0);
  const wheelRollAngleRef = useRef(0);
  const prevYawRef = useRef(livePlayer.bodyYaw);

  const wireBars = useMemo(() => buildWireBarSpecs(), []);
  const softShadowTex = useMemo(() => createSoftShadowTexture('rect'), []);

  const sharedGeos = useMemo(
    () => ({
      wireUnitCyl: new THREE.CylinderGeometry(1, 1, 1, 6),
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      unitCyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
      produce: new THREE.DodecahedronGeometry(0.072, 1),
    }),
    [],
  );

  // Shared subtle metallic material (metalness 0.6, roughness 0.35) reused across frame & wire bars
  const metallicMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#C7D1DC',
        metalness: 0.6,
        roughness: 0.35,
      }),
    [],
  );

  // Populate static wireframe bar instances once
  useEffect(() => {
    const mesh = wireMeshRef.current;
    if (!mesh) return;
    const up = new THREE.Vector3(0, 1, 0);
    const startVec = new THREE.Vector3();
    const endVec = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const mat = new THREE.Matrix4();

    for (let i = 0; i < wireBars.length; i++) {
      const bar = wireBars[i];
      startVec.set(bar.start[0], bar.start[1], bar.start[2]);
      endVec.set(bar.end[0], bar.end[1], bar.end[2]);
      dir.subVectors(endVec, startVec);
      const len = dir.length();
      mid.addVectors(startVec, endVec).multiplyScalar(0.5);
      quat.setFromUnitVectors(up, dir.normalize());
      scale.set(bar.radius, len, bar.radius);
      mat.compose(mid, quat, scale);
      mesh.setMatrixAt(i, mat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [wireBars]);

  // Dispose procedural textures, shared geometries, and material cleanly on unmount
  useEffect(() => {
    return () => {
      softShadowTex.dispose();
      sharedGeos.wireUnitCyl.dispose();
      sharedGeos.unitBox.dispose();
      sharedGeos.unitCyl.dispose();
      sharedGeos.produce.dispose();
      metallicMaterial.dispose();
    };
  }, [softShadowTex, sharedGeos, metallicMaterial]);

  // Flatten cart quantities into deterministic 3x4 basket slot grid (2 stacked layers)
  const basketItems = useMemo<readonly BasketSlot[]>(() => {
    const flat: BasketSlot[] = [];
    for (const entry of items) {
      for (let q = 0; q < entry.quantity; q++) {
        if (flat.length >= MAX_VISIBLE_CART_ITEMS) break;
        const idx = flat.length;
        const layer = Math.floor(idx / SLOTS_PER_LAYER);
        const inLayer = idx % SLOTS_PER_LAYER;
        const col = inLayer % GRID_COLS; // 0..2
        const row = Math.floor(inLayer / GRID_COLS); // 0..3

        const lx = -0.17 + col * 0.17;
        const lz = -0.3 + row * 0.19;
        const ly = 0.65 + layer * 0.165;

        flat.push({
          key: `${entry.product.id}-${q}`,
          product: entry.product,
          localPos: [lx, ly, lz],
          rotY: ((idx * 29) % 100) * 0.015 - 0.12,
        });
      }
      if (flat.length >= MAX_VISIBLE_CART_ITEMS) break;
    }
    return flat;
  }, [items]);

  // Stamp arrival times for newly added slots & keep entire cart hierarchy on CART_IGNORE_LAYER (2)
  // so the interaction Raycaster (INTERACT_LAYER = 0) can never hit the cart or its contents.
  useEffect(() => {
    const now = performance.now();
    const activeKeys = new Set<string>();
    for (let i = 0; i < basketItems.length; i++) {
      const k = basketItems[i].key;
      activeKeys.add(k);
      if (!slotSpawnTimesRef.current.has(k)) {
        slotSpawnTimesRef.current.set(k, now);
      }
    }
    for (const existingKey of slotSpawnTimesRef.current.keys()) {
      if (!activeKeys.has(existingKey)) {
        slotSpawnTimesRef.current.delete(existingKey);
      }
    }

    if (cartRef.current) {
      cartRef.current.traverse((obj) => {
        obj.layers.set(CART_IGNORE_LAYER);
      });
    }
  }, [basketItems]);

  useFrame((_, rawDelta) => {
    const cart = cartRef.current;
    if (!cart) return;

    if (
      screen === 'title' ||
      screen === 'loading' ||
      screen === 'checkout' ||
      screen === 'receipt'
    ) {
      cart.visible = false;
      livePlayer.cartJolt = 0;
      return;
    }
    cart.visible = true;

    const dt = Math.min(rawDelta, MAX_DELTA_TIME);
    // Rigidly follow bodyYaw (cart/body heading), never camera lookYaw,
    // so looking around in a tight aisle never swings the cart mesh into a rack.
    const yaw = livePlayer.bodyYaw;

    // Exact rigid-body placement using shared CART_CENTER_FORWARD (1.4m) & exact bodyYaw
    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const targetX = livePlayer.x + forwardX * CART_CENTER_FORWARD;
    const targetZ = livePlayer.z + forwardZ * CART_CENTER_FORWARD;

    // Subtle stride sway only while moving (0 when standing still)
    const speed = livePlayer.speed;
    if (speed > 0.12) {
      bobPhaseRef.current += speed * dt * 2.4;
    }
    const rollSway =
      speed > 0.12 ? Math.sin(bobPhaseRef.current) * Math.min(1, speed * 0.22) * 0.008 : 0;

    // Tactile downward jolt when an item lands in the basket (read imperatively)
    const lastAddedAt = useCartStore.getState().lastAddedAt;
    const sinceAdd = (performance.now() - lastAddedAt) / 1000;
    const jolt =
      sinceAdd > DROP_DURATION_S && sinceAdd < DROP_DURATION_S + BUMP_DURATION_S
        ? Math.sin(((sinceAdd - DROP_DURATION_S) / BUMP_DURATION_S) * Math.PI) * 0.02
        : 0;

    livePlayer.cartJolt = jolt;
    cart.position.set(targetX, -jolt, targetZ);
    cart.rotation.set(0, yaw, rollSway);

    // Publish basket center in world coordinates for fly-to-cart Bezier arc target
    livePlayer.cartWorldX = targetX;
    livePlayer.cartWorldY = 0.86;
    livePlayer.cartWorldZ = targetZ;

    // Animate 4 caster wheels: swivel slightly toward travel/turn direction + spin proportional to speed
    let yawDelta = yaw - prevYawRef.current;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    prevYawRef.current = yaw;

    const localForwardVel = livePlayer.vx * forwardX + livePlayer.vz * forwardZ;
    const localRightVel = livePlayer.vx * rightX + livePlayer.vz * rightZ;
    const turnLateral = dt > 0 ? -(yawDelta / dt) * 0.35 : 0;

    let targetSwivel = wheelSwivelAngleRef.current;
    if (speed > 0.12 || Math.abs(yawDelta) > 0.001) {
      const lateral = localRightVel + turnLateral;
      const forwardMag = Math.max(0.65, Math.abs(localForwardVel));
      const sign = localForwardVel < -0.15 ? -1 : 1;
      targetSwivel = Math.max(-0.46, Math.min(0.46, Math.atan2(-lateral * sign, forwardMag)));
    } else {
      targetSwivel = 0;
    }

    wheelSwivelAngleRef.current += (targetSwivel - wheelSwivelAngleRef.current) * (1 - Math.exp(-10 * dt));
    const signedSpeed = localForwardVel >= -0.05 ? speed : -speed;
    wheelRollAngleRef.current -= (signedSpeed * dt) / WHEEL_RADIUS;

    for (let i = 0; i < 4; i++) {
      const swivel = wheelSwivelRefs.current[i];
      if (swivel) {
        // Front casters swivel slightly more decisively than rear casters
        swivel.rotation.y = wheelSwivelAngleRef.current * (i < 2 ? 1.0 : 0.55);
      }
      const tire = wheelSpinRefs.current[i];
      if (tire) {
        tire.rotation.x = wheelRollAngleRef.current;
      }
    }

    // Animate newly placed 3x4 grid items: ease-out drop from above + landing scale-bump
    const now = performance.now();
    for (let i = 0; i < basketItems.length; i++) {
      const slot = basketItems[i];
      const grp = itemGroupRefs.current.get(slot.key);
      if (!grp) continue;

      const spawnedAt = slotSpawnTimesRef.current.get(slot.key);
      if (spawnedAt === undefined) continue;

      const elapsed = (now - spawnedAt) / 1000;
      const [bx, by, bz] = slot.localPos;

      if (elapsed < DROP_DURATION_S) {
        // Cubic ease-out drop from above into the assigned 3x4 slot
        const t = Math.max(0, Math.min(1, elapsed / DROP_DURATION_S));
        const eased = 1 - (1 - t) * (1 - t) * (1 - t);
        grp.position.set(bx, by + (1 - eased) * DROP_START_HEIGHT, bz);
        const entryScale = 0.85 + 0.15 * eased;
        grp.scale.set(entryScale, entryScale, entryScale);
      } else if (elapsed < DROP_DURATION_S + BUMP_DURATION_S) {
        // Short landing scale-bump settling cleanly back to 1.0
        const u = (elapsed - DROP_DURATION_S) / BUMP_DURATION_S;
        const pulse = Math.sin(u * Math.PI);
        grp.position.set(bx, by, bz);
        grp.scale.set(1 + pulse * 0.15, 1 - pulse * 0.08 + pulse * 0.14, 1 + pulse * 0.15);
      } else {
        grp.position.set(bx, by, bz);
        grp.scale.set(1, 1, 1);
      }
    }
  });

  return (
    <group ref={cartRef} name="player-shopping-cart">
      {/* Soft feathered contact shadow under moving shopping cart */}
      <mesh position={[0, 0.006, -0.02]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.92, 1.18]} />
        <meshBasicMaterial
          map={softShadowTex}
          transparent
          opacity={0.76}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* 4 Swiveling Caster Wheels with Metallic Forks & Rubber Tires */}
      {WHEEL_OFFSETS.map(([wx, wz], idx) => (
        <group
          key={`wheel-${idx}`}
          position={[wx, 0.052, wz]}
          ref={(el) => {
            wheelSwivelRefs.current[idx] = el;
          }}
        >
          {/* Caster swivel fork */}
          <mesh position={[0, 0.078, 0]} material={metallicMaterial}>
            <boxGeometry args={[0.044, 0.11, 0.044]} />
          </mesh>
          {/* Rolling rubber tire */}
          <mesh
            ref={(el) => {
              wheelSpinRefs.current[idx] = el;
            }}
            position={[0, 0, 0.012]}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[WHEEL_RADIUS, WHEEL_RADIUS, 0.028, 12]} />
            <meshStandardMaterial color="#1F2429" roughness={0.86} metalness={0.05} />
          </mesh>
          {/* Metallic wheel hubcap */}
          <mesh position={[0, 0, 0.012]} rotation={[0, 0, Math.PI / 2]} material={metallicMaterial}>
            <cylinderGeometry args={[0.022, 0.022, 0.032, 10]} />
          </mesh>
        </group>
      ))}

      {/* Wireframe-Style Metallic Basket Bars, Floor Grate, Lower Tray & Frame (1 Draw Call) */}
      <instancedMesh
        ref={wireMeshRef}
        args={[sharedGeos.wireUnitCyl, metallicMaterial, wireBars.length]}
        frustumCulled={false}
      />

      {/* Protective Corner Bumpers at Front Top Rim */}
      {[-0.295, 0.295].map((bx, idx) => (
        <RoundedBox
          key={`bumper-${idx}`}
          args={[0.046, 0.046, 0.056]}
          radius={0.012}
          position={[bx, 0.96, -0.46]}
        >
          <meshStandardMaterial color={BRAND.primaryColor} roughness={0.42} metalness={0.12} />
        </RoundedBox>
      ))}

      {/* Chrome Push Handle Bar with Branded End Collars & Center Badge */}
      <mesh
        position={[0, CART_HANDLE_Y, CART_HANDLE_LOCAL_Z]}
        rotation={[0, 0, Math.PI / 2]}
        material={metallicMaterial}
      >
        <cylinderGeometry args={[0.022, 0.022, 0.6, 14]} />
      </mesh>
      {[-0.29, 0.29].map((gx, idx) => (
        <mesh
          key={`collar-${idx}`}
          position={[gx, CART_HANDLE_Y, CART_HANDLE_LOCAL_Z]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[0.029, 0.029, 0.05, 12]} />
          <meshStandardMaterial color={BRAND.primaryColor} roughness={0.38} metalness={0.15} />
        </mesh>
      ))}
      <RoundedBox
        args={[0.2, 0.058, 0.022]}
        radius={0.008}
        position={[0, CART_HANDLE_Y, CART_HANDLE_LOCAL_Z - 0.024]}
      >
        <meshStandardMaterial color="#182126" roughness={0.45} metalness={0.2} />
      </RoundedBox>

      {/* Picked 3D Products Arranged in 3x4 Basket Slot Grid */}
      <group name="cart-contents">
        {basketItems.map((slot) => {
          const [w, h, d] = slot.product.dimensions;
          const scale = 0.54;
          return (
            <group
              key={slot.key}
              ref={(el) => {
                if (el) {
                  itemGroupRefs.current.set(slot.key, el);
                } else {
                  itemGroupRefs.current.delete(slot.key);
                }
              }}
              position={[slot.localPos[0], slot.localPos[1], slot.localPos[2]]}
              rotation={[0, slot.rotY, 0]}
            >
              {slot.product.shape === 'bottle' || slot.product.shape === 'jar' ? (
                <>
                  <mesh
                    geometry={sharedGeos.unitCyl}
                    scale={[w * scale * 0.94, h * scale, w * scale * 0.94]}
                  >
                    <meshStandardMaterial
                      color={slot.product.primaryColor}
                      roughness={0.24}
                      metalness={0.14}
                    />
                  </mesh>
                  <mesh
                    geometry={sharedGeos.unitCyl}
                    position={[0, h * scale * 0.52, 0]}
                    scale={[w * scale * 0.46, 0.032, w * scale * 0.46]}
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
