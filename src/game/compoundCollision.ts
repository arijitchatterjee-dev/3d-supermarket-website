/**
 * Pure, framework-free 2D rigid-body compound-circle collision module for
 * "Player + Shopping Cart" moving against static supermarket AABBs (shelves,
 * counters, pillars, and perimeter walls).
 *
 * Coordinate convention (Three.js right-handed Y-up, camera looking down -Z at yaw = 0):
 * - Local forward (+forward) maps to world XZ direction (-sin(yaw), -cos(yaw)).
 * - Local right (+right) maps to world XZ direction (cos(yaw), -sin(yaw)).
 */

export interface ColliderBox {
  readonly id?: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface LocalCircle {
  readonly id: string;
  /** Distance forward along player's facing direction (meters). */
  readonly forward: number;
  /** Circle radius in the XZ plane (meters). */
  readonly radius: number;
}

export interface ResolveBodyResult {
  readonly x: number;
  readonly z: number;
  readonly collided: boolean;
  /** Total Euclidean displacement applied to push the body clear of overlaps. */
  readonly pushDist: number;
  /** Summed push vector X (0 if no collision). */
  readonly pushX: number;
  /** Summed push vector Z (0 if no collision). */
  readonly pushZ: number;
}

export interface MoveWithCollisionResult {
  readonly x: number;
  readonly z: number;
  readonly collided: boolean;
  /** True when the body was prevented from advancing along the X axis. */
  readonly blockedX: boolean;
  /** True when the body was prevented from advancing along the Z axis. */
  readonly blockedZ: boolean;
}

export interface TryRotateResult {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly accepted: boolean;
  readonly pushDist: number;
}

export interface AisleWidthAuditEntry {
  readonly aisleName: string;
  readonly clearWidthMeters: number;
  readonly meetsMinimum: boolean;
}

// Dedicated Three.js render & raycast layers:
// - INTERACT_LAYER (0): World environment & invisible product hit-zones (Raycaster ONLY tests Layer 0)
// - CART_IGNORE_LAYER (2): Shopping cart visual meshes (rendered by world camera, IGNORED by interaction Raycaster)
// - VIEWMODEL_LAYER (3): First-person arms & hands rendered in isolated narrow-FOV (52 deg) viewmodel pass
export const INTERACT_LAYER = 0;
export const CART_IGNORE_LAYER = 2;
export const VIEWMODEL_LAYER = 3;

// Shared rigid-body constants used by BOTH physics (Player.tsx) and visuals (Cart3D.tsx)
// so the rendered shopping cart and its collision circles never disagree.
export const CART_CENTER_FORWARD = 1.4;
export const CART_HANDLE_LOCAL_Z = 0.44;
export const CART_HANDLE_FORWARD = CART_CENTER_FORWARD - CART_HANDLE_LOCAL_Z; // 0.96m ahead of player
export const CART_HANDLE_Y = 1.15;
export const CART_HANDLE_GRIP_HALF_X = 0.22;

export const COLLISION_MARGIN = 0.02;
export const MAX_SUBSTEP = 0.15;
export const MAX_DELTA_TIME = 0.05;
export const RESOLVE_ITERATIONS = 4;
export const MAX_ROTATION_PUSHOUT = 0.08;
export const UNSTICK_PENETRATION_THRESHOLD = 0.015;
export const UNSTICK_DURATION_S = 0.3;
export const MIN_AISLE_CLEAR_WIDTH_M = 1.6;

/**
 * Compound circular footprint for the rigid "Player + Shopping Cart" body
 * defined in player-local forward coordinates.
 */
export const BODY_CIRCLES: readonly LocalCircle[] = [
  { id: 'player', forward: 0, radius: 0.35 },
  { id: 'cart-rear', forward: 0.95, radius: 0.4 },
  { id: 'cart-middle', forward: CART_CENTER_FORWARD, radius: 0.4 },
  { id: 'cart-front', forward: 1.85, radius: 0.4 },
];

/**
 * Wraps an angular difference into [-PI, +PI] so bodyYaw always steers along
 * the shortest arc toward lookYaw without spinning 360 degrees across wrap boundaries.
 */
export function wrapAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Constructs an axis-aligned bounding box from a center point and full XZ dimensions.
 * Edge case: takes `Math.abs` of width/depth so inverted or negative sizes still produce a valid AABB.
 */
export function boxFromCenter(
  cx: number,
  cz: number,
  width: number,
  depth: number,
  id?: string,
): ColliderBox {
  const halfW = Math.abs(width) * 0.5;
  const halfD = Math.abs(depth) * 0.5;
  return {
    id,
    minX: cx - halfW,
    maxX: cx + halfW,
    minZ: cz - halfD,
    maxZ: cz + halfD,
  };
}

/**
 * Builds the complete static collider list (shelf/counter/pillar footprints + 4 thick
 * perimeter wall slabs) once so callers can memoize it via `useMemo` with zero per-frame allocations.
 */
export function buildWorldColliderBoxes(
  fixtureBoxes: readonly ColliderBox[],
  perimeter: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number } = {
    minX: -14.85,
    maxX: 14.85,
    minZ: -19.65,
    maxZ: 19.35,
  },
): readonly ColliderBox[] {
  const wallThickness = 1.2;
  const spanX = perimeter.maxX - perimeter.minX + wallThickness * 2;
  const spanZ = perimeter.maxZ - perimeter.minZ + wallThickness * 2;
  const centerX = (perimeter.minX + perimeter.maxX) * 0.5;
  const centerZ = (perimeter.minZ + perimeter.maxZ) * 0.5;

  return [
    ...fixtureBoxes,
    boxFromCenter(perimeter.minX - wallThickness * 0.5, centerZ, wallThickness, spanZ, 'wall-west'),
    boxFromCenter(perimeter.maxX + wallThickness * 0.5, centerZ, wallThickness, spanZ, 'wall-east'),
    boxFromCenter(centerX, perimeter.minZ - wallThickness * 0.5, spanX, wallThickness, 'wall-north'),
    boxFromCenter(centerX, perimeter.maxZ + wallThickness * 0.5, spanX, wallThickness, 'wall-south'),
  ];
}

/**
 * Resolves all overlaps between the compound circle body and the static AABB list
 * by pushing the entire rigid body out along each contact normal.
 *
 * Edge cases handled:
 * 1. Circle center strictly inside or exactly on an AABB boundary (`distSq <= 1e-12`):
 *    normal `(cx - qx, cz - qz)` is zero, so we compute distances to all 4 faces and
 *    eject the body through the nearest face by `minFaceDist + effectiveRadius`.
 * 2. Corner contacts against two perpendicular AABBs: runs `iterations` (default 4)
 *    sequential relaxation passes so multi-contact corners settle cleanly without jitter.
 * 3. Early exit on clean pass: stops iterating immediately once a full pass finds zero overlaps.
 */
export function resolveBody(
  startX: number,
  startZ: number,
  yaw: number,
  boxes: readonly ColliderBox[],
  circles: readonly LocalCircle[] = BODY_CIRCLES,
  margin: number = COLLISION_MARGIN,
  iterations: number = RESOLVE_ITERATIONS,
): ResolveBodyResult {
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);

  let x = startX;
  let z = startZ;
  let collided = false;

  const passCount = Math.max(1, iterations);

  for (let iter = 0; iter < passCount; iter++) {
    let iterHit = false;

    for (let c = 0; c < circles.length; c++) {
      const circle = circles[c];
      const effRadius = circle.radius + margin;
      const effRadiusSq = effRadius * effRadius;

      for (let b = 0; b < boxes.length; b++) {
        const box = boxes[b];
        const cx = x + forwardX * circle.forward;
        const cz = z + forwardZ * circle.forward;

        if (
          cx + effRadius <= box.minX ||
          cx - effRadius >= box.maxX ||
          cz + effRadius <= box.minZ ||
          cz - effRadius >= box.maxZ
        ) {
          continue;
        }

        const qx = Math.max(box.minX, Math.min(cx, box.maxX));
        const qz = Math.max(box.minZ, Math.min(cz, box.maxZ));
        const dx = cx - qx;
        const dz = cz - qz;
        const distSq = dx * dx + dz * dz;

        if (distSq >= effRadiusSq) {
          continue;
        }

        collided = true;
        iterHit = true;

        if (distSq > 1e-12) {
          const dist = Math.sqrt(distSq);
          const penetration = effRadius - dist;
          x += (dx / dist) * penetration;
          z += (dz / dist) * penetration;
        } else {
          const distLeft = cx - box.minX;
          const distRight = box.maxX - cx;
          const distNorth = cz - box.minZ;
          const distSouth = box.maxZ - cz;
          const minFace = Math.min(distLeft, distRight, distNorth, distSouth);

          if (minFace === distLeft) {
            x -= distLeft + effRadius;
          } else if (minFace === distRight) {
            x += distRight + effRadius;
          } else if (minFace === distNorth) {
            z -= distNorth + effRadius;
          } else {
            z += distSouth + effRadius;
          }
        }
      }
    }

    if (!iterHit) {
      break;
    }
  }

  const pushX = x - startX;
  const pushZ = z - startZ;
  const pushDist = Math.hypot(pushX, pushZ);

  return { x, z, collided, pushDist, pushX, pushZ };
}

/**
 * Checks whether any circle of the compound body is still penetrating a static AABB
 * beyond `threshold` (excluding the soft collision margin). Used by the 0.3s unstick safeguard.
 */
export function isBodyPenetrating(
  x: number,
  z: number,
  yaw: number,
  boxes: readonly ColliderBox[],
  threshold: number = UNSTICK_PENETRATION_THRESHOLD,
  circles: readonly LocalCircle[] = BODY_CIRCLES,
): boolean {
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);

  for (let c = 0; c < circles.length; c++) {
    const circle = circles[c];
    const limit = Math.max(0.01, circle.radius - threshold);
    const limitSq = limit * limit;
    const cx = x + forwardX * circle.forward;
    const cz = z + forwardZ * circle.forward;

    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b];
      if (
        cx + limit <= box.minX ||
        cx - limit >= box.maxX ||
        cz + limit <= box.minZ ||
        cz - limit >= box.maxZ
      ) {
        continue;
      }
      const qx = Math.max(box.minX, Math.min(cx, box.maxX));
      const qz = Math.max(box.minZ, Math.min(cz, box.maxZ));
      const dx = cx - qx;
      const dz = cz - qz;
      if (dx * dx + dz * dz < limitSq) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Moves the compound body by `(dx, dz)` using bounded sub-steps (`<= MAX_SUBSTEP`, 0.15m)
 * so sprints or frame-time spikes can never tunnel through thin shelves or arch pillars.
 */
export function moveWithCollision(
  startX: number,
  startZ: number,
  yaw: number,
  dx: number,
  dz: number,
  boxes: readonly ColliderBox[],
  circles: readonly LocalCircle[] = BODY_CIRCLES,
  margin: number = COLLISION_MARGIN,
): MoveWithCollisionResult {
  const totalDist = Math.hypot(dx, dz);
  const steps =
    totalDist > 0 ? Math.max(1, Math.min(32, Math.ceil(totalDist / MAX_SUBSTEP))) : 1;

  const baseStepX = dx / steps;
  const baseStepZ = dz / steps;

  let x = startX;
  let z = startZ;
  let accX = 0;
  let accZ = 0;
  let collided = false;
  let blockedX = false;
  let blockedZ = false;

  for (let s = 0; s < steps; s++) {
    const isLast = s === steps - 1;
    const stepX = isLast ? dx - accX : baseStepX;
    const stepZ = isLast ? dz - accZ : baseStepZ;
    accX += stepX;
    accZ += stepZ;

    const targetX = x + stepX;
    const targetZ = z + stepZ;
    const res = resolveBody(targetX, targetZ, yaw, boxes, circles, margin, RESOLVE_ITERATIONS);

    if (res.collided) {
      collided = true;
      if (Math.abs(stepX) > 1e-6 && res.pushX * stepX < -1e-5) {
        blockedX = true;
      }
      if (Math.abs(stepZ) > 1e-6 && res.pushZ * stepZ < -1e-5) {
        blockedZ = true;
      }
    }

    x = res.x;
    z = res.z;
  }

  return { x, z, collided, blockedX, blockedZ };
}

/**
 * Tests rotating the compound body's `bodyYaw` from `currentYaw` to `nextYaw`.
 * IMPORTANT: Applied ONLY to `bodyYaw` (cart/body heading), NEVER to camera `lookYaw`,
 * so a blocked cart rotation in a tight aisle never prevents the player from looking freely.
 */
export function tryRotate(
  x: number,
  z: number,
  currentYaw: number,
  nextYaw: number,
  boxes: readonly ColliderBox[],
  maxPushOut: number = MAX_ROTATION_PUSHOUT,
  circles: readonly LocalCircle[] = BODY_CIRCLES,
  margin: number = COLLISION_MARGIN,
): TryRotateResult {
  if (Math.abs(nextYaw - currentYaw) < 1e-7) {
    return { x, z, yaw: currentYaw, accepted: true, pushDist: 0 };
  }

  const res = resolveBody(x, z, nextYaw, boxes, circles, margin, RESOLVE_ITERATIONS);

  if (!res.collided) {
    return { x, z, yaw: nextYaw, accepted: true, pushDist: 0 };
  }

  if (res.pushDist <= maxPushOut) {
    return { x: res.x, z: res.z, yaw: nextYaw, accepted: true, pushDist: res.pushDist };
  }

  return { x, z, yaw: currentYaw, accepted: false, pushDist: res.pushDist };
}

/**
 * Audits clear walkable corridor widths between consecutive shelf aisles, outer walls,
 * cross-aisles, and POS lanes against `MIN_AISLE_CLEAR_WIDTH_M` (1.6m).
 */
export function auditAisleClearWidths(
  fixtureBoxes: readonly ColliderBox[],
  perimeter: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number } = {
    minX: -14.85,
    maxX: 14.85,
    minZ: -19.65,
    maxZ: 19.35,
  },
): readonly AisleWidthAuditEntry[] {
  const byId = new Map<string, ColliderBox>();
  for (const box of fixtureBoxes) {
    if (box.id) byId.set(box.id, box);
  }

  const entries: AisleWidthAuditEntry[] = [];
  const push = (aisleName: string, clearWidthMeters: number) => {
    const rounded = Math.round(clearWidthMeters * 100) / 100;
    entries.push({
      aisleName,
      clearWidthMeters: rounded,
      meetsMinimum: rounded >= MIN_AISLE_CLEAR_WIDTH_M,
    });
  };

  const a1 = byId.get('aisle-1-south');
  const a2 = byId.get('aisle-2-south');
  const a3 = byId.get('aisle-3-south');
  const a4 = byId.get('aisle-4-south');
  const a5 = byId.get('aisle-5-south');
  const a3n = byId.get('aisle-3-north');
  const bakery = byId.get('bakery-counter');
  const pos1 = byId.get('pos-lane-1');
  const pos2 = byId.get('pos-lane-2');
  const pos3 = byId.get('pos-lane-3');

  if (a1) push('West Wall <-> Aisle 1 (Produce)', a1.minX - perimeter.minX);
  if (a1 && a2) push('Aisle 1 <-> Aisle 2 (Dairy)', a2.minX - a1.maxX);
  if (a2 && a3) push('Aisle 2 <-> Aisle 3 (Snacks)', a3.minX - a2.maxX);
  if (a3 && a4) push('Aisle 3 <-> Aisle 4 (Beverages)', a4.minX - a3.maxX);
  if (a4 && a5) push('Aisle 4 <-> Aisle 5 (Household)', a5.minX - a4.maxX);
  if (a5) push('Aisle 5 <-> East Wall', perimeter.maxX - a5.maxX);
  if (a3n && a3) push('Mid-Store Cross-Aisle (North <-> South Bays)', a3.minZ - a3n.maxZ);
  if (bakery && a3n) push('Rear Bakery Cross-Aisle', a3n.minZ - bakery.maxZ);
  if (pos1 && pos2) push('POS Lane 1 <-> Lane 2', pos2.minX - pos1.maxX);
  if (pos2 && pos3) push('POS Lane 2 <-> Lane 3', pos3.minX - pos2.maxX);
  if (pos3) push('POS Lane 3 <-> East Wall', perimeter.maxX - pos3.maxX);

  return entries;
}
