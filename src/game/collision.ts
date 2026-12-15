import type { AABB, ZoneRect } from '../types';

export const STORE_BOUNDS = {
  minX: -14.4,
  maxX: 14.4,
  minZ: -19.2,
  maxZ: 18.8,
} as const;

export const PLAYER_RADIUS = 0.48;

// Maximum single-axis/step displacement before sub-stepping kicks in to prevent
// tunneling through thin fixtures (e.g., 0.30m entrance arch pillars) during frame spikes.
const MAX_COLLISION_SUBSTEP = 0.2;

// Spatial hash grid cell size (meters) for O(1) local AABB queries on STATIC_COLLIDERS.
const SPATIAL_CELL_SIZE = 4;

export const PLAYER_SPAWN = {
  x: -2.6,
  y: 1.66,
  z: 16.2,
  yaw: -0.06,
  pitch: 0,
} as const;

/**
 * Static AABB colliders for the 5 aisle fixtures (split into north & south bays
 * for a walkable mid-store cross-aisle), bakery counter, 3 POS checkout desks,
 * entrance arch pillars, and entrance cart bay.
 */
export const STATIC_COLLIDERS: readonly AABB[] = [
  // Aisle 1: Fruits & Veg produce islands (centerX = -10.4)
  { id: 'aisle-1-north', minX: -11.15, maxX: -9.65, minZ: -10.55, maxZ: -2.75 },
  { id: 'aisle-1-south', minX: -11.15, maxX: -9.65, minZ: -0.45, maxZ: 6.55 },

  // Aisle 2: Dairy & Chilled bays (centerX = -5.2)
  { id: 'aisle-2-north', minX: -5.9, maxX: -4.5, minZ: -10.55, maxZ: -2.75 },
  { id: 'aisle-2-south', minX: -5.9, maxX: -4.5, minZ: -0.45, maxZ: 6.55 },

  // Aisle 3: Snacks & Biscuits gondolas (centerX = 0)
  { id: 'aisle-3-north', minX: -0.7, maxX: 0.7, minZ: -10.55, maxZ: -2.75 },
  { id: 'aisle-3-south', minX: -0.7, maxX: 0.7, minZ: -0.45, maxZ: 6.55 },

  // Aisle 4: Beverages gondolas (centerX = 5.2)
  { id: 'aisle-4-north', minX: 4.5, maxX: 5.9, minZ: -10.55, maxZ: -2.75 },
  { id: 'aisle-4-south', minX: 4.5, maxX: 5.9, minZ: -0.45, maxZ: 6.55 },

  // Aisle 5: Household Care gondolas (centerX = 10.4)
  { id: 'aisle-5-north', minX: 9.7, maxX: 11.1, minZ: -10.55, maxZ: -2.75 },
  { id: 'aisle-5-south', minX: 9.7, maxX: 11.1, minZ: -0.45, maxZ: 6.55 },

  // Bakery corner showcase counter (rear-left)
  { id: 'bakery-counter', minX: -14.4, maxX: -5.2, minZ: -19.4, maxZ: -15.3 },

  // 3 POS checkout counters + staff cashier/stool colliders (front-right)
  { id: 'pos-lane-1', minX: 3.55, maxX: 4.95, minZ: 11.2, maxZ: 15.2 },
  { id: 'pos-cashier-1', minX: 4.92, maxX: 5.56, minZ: 12.88, maxZ: 13.88 },
  { id: 'pos-lane-2', minX: 7.35, maxX: 8.75, minZ: 11.2, maxZ: 15.2 },
  { id: 'pos-cashier-2', minX: 8.72, maxX: 9.36, minZ: 12.88, maxZ: 13.88 },
  { id: 'pos-lane-3', minX: 11.15, maxX: 12.55, minZ: 11.2, maxZ: 15.2 },
  { id: 'pos-cashier-3', minX: 12.52, maxX: 13.16, minZ: 12.88, maxZ: 13.88 },

  // Nested spare shopping carts bay (front-left)
  { id: 'spare-carts', minX: -14.2, maxX: -11.4, minZ: 15.6, maxZ: 18.8 },

  // Entrance welcome arch structural pillars (x = -2.6 +- 3.7, z = 10.0)
  { id: 'arch-pillar-west', minX: -6.45, maxX: -6.15, minZ: 9.85, maxZ: 10.15 },
  { id: 'arch-pillar-east', minX: 0.95, maxX: 1.25, minZ: 9.85, maxZ: 10.15 },
];

export const CHECKOUT_ZONE: ZoneRect = {
  id: 'checkout',
  label: 'POS Checkout',
  minX: 1.5,
  maxX: 13.4,
  minZ: 10.4,
  maxZ: 15.8,
};

export const STORE_ZONES: readonly ZoneRect[] = [
  CHECKOUT_ZONE,
  { id: 'bakery', label: 'Artisan Bakery', minX: -14.5, maxX: -4.4, minZ: -19.5, maxZ: -12.0 },
  { id: 'fruits-veg', label: 'Aisle 1 · Fruits & Veg', minX: -14.5, maxX: -7.8, minZ: -11.5, maxZ: 7.5 },
  { id: 'dairy', label: 'Aisle 2 · Dairy & Chilled', minX: -7.8, maxX: -2.6, minZ: -11.5, maxZ: 7.5 },
  { id: 'snacks', label: 'Aisle 3 · Snacks & Biscuits', minX: -2.6, maxX: 2.6, minZ: -11.5, maxZ: 7.5 },
  { id: 'beverages', label: 'Aisle 4 · Beverages', minX: 2.6, maxX: 7.8, minZ: -11.5, maxZ: 7.5 },
  { id: 'household', label: 'Aisle 5 · Household Care', minX: 7.8, maxX: 14.5, minZ: -11.5, maxZ: 7.5 },
  { id: 'entrance', label: 'Main Promenade', minX: -14.5, maxX: 14.5, minZ: 7.5, maxZ: 19.5 },
];

/**
 * Precomputed 2D spatial hash cache for static supermarket AABBs.
 * AUDIT FIX: Eliminates full-array collider scans on every movement substep
 * while using a reusable scratch buffer + stamp array for zero per-frame GC allocations.
 */
class StaticSpatialGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly colliders: readonly AABB[];
  private readonly visitStamp: Uint32Array;
  private stampCounter = 1;
  private readonly scratchResults: AABB[] = [];

  constructor(colliders: readonly AABB[]) {
    this.colliders = colliders;
    this.visitStamp = new Uint32Array(colliders.length);

    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      const minCx = Math.floor(box.minX / SPATIAL_CELL_SIZE);
      const maxCx = Math.floor(box.maxX / SPATIAL_CELL_SIZE);
      const minCz = Math.floor(box.minZ / SPATIAL_CELL_SIZE);
      const maxCz = Math.floor(box.maxZ / SPATIAL_CELL_SIZE);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const key = ((cx + 512) << 10) | (cz + 512);
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
  }

  /**
   * Returns a reused array of nearby AABBs overlapping the query circle's cells.
   */
  queryCircle(x: number, z: number, radius: number): readonly AABB[] {
    this.scratchResults.length = 0;
    this.stampCounter += 1;
    // Wrap stamp counter safely if ever needed
    if (this.stampCounter >= 0xfffffffe) {
      this.visitStamp.fill(0);
      this.stampCounter = 1;
    }
    const stamp = this.stampCounter;

    const minCx = Math.floor((x - radius) / SPATIAL_CELL_SIZE);
    const maxCx = Math.floor((x + radius) / SPATIAL_CELL_SIZE);
    const minCz = Math.floor((z - radius) / SPATIAL_CELL_SIZE);
    const maxCz = Math.floor((z + radius) / SPATIAL_CELL_SIZE);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = ((cx + 512) << 10) | (cz + 512);
        const bucket = this.cells.get(key);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const idx = bucket[b];
          if (this.visitStamp[idx] !== stamp) {
            this.visitStamp[idx] = stamp;
            this.scratchResults.push(this.colliders[idx]);
          }
        }
      }
    }

    return this.scratchResults;
  }
}

const staticSpatialGrid = new StaticSpatialGrid(STATIC_COLLIDERS);

/**
 * Checks whether a circular footprint (player cylinder of `radius`) intersects an AABB.
 * Circle-vs-AABB closest-point clamping prevents corner snagging compared to box-vs-box.
 */
export function circleIntersectsAABB(
  x: number,
  z: number,
  radius: number,
  box: AABB,
): boolean {
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Resolves a single bounded substep with axis-separated wall-sliding and corner depenetration.
 */
function resolveSingleStep(
  currentX: number,
  currentZ: number,
  stepX: number,
  stepZ: number,
  colliders: readonly AABB[],
  useSpatialCache: boolean,
  radius: number,
): { x: number; z: number; collided: boolean; blockedX: boolean; blockedZ: boolean } {
  let x = currentX;
  let z = currentZ;
  let collided = false;

  // Query spatial cache around the step's bounding envelope once for all 3 passes
  const stepReach = radius + Math.abs(stepX) + Math.abs(stepZ) + 0.05;
  const candidates = useSpatialCache
    ? staticSpatialGrid.queryCircle(x + stepX * 0.5, z + stepZ * 0.5, stepReach)
    : colliders;

  // Pass 1: Resolve X displacement independently (allow sliding flush to outer wall)
  const tryX = Math.max(STORE_BOUNDS.minX, Math.min(STORE_BOUNDS.maxX, x + stepX));
  const hitWallX = tryX !== x + stepX;
  let blockedX = hitWallX;
  if (hitWallX) collided = true;

  let colliderBlockedX = false;
  for (let i = 0; i < candidates.length; i++) {
    if (circleIntersectsAABB(tryX, z, radius, candidates[i])) {
      colliderBlockedX = true;
      blockedX = true;
      collided = true;
      break;
    }
  }
  if (!colliderBlockedX) {
    x = tryX;
  }

  // Pass 2: Resolve Z displacement independently (smooth wall-sliding on unobstructed axis)
  const tryZ = Math.max(STORE_BOUNDS.minZ, Math.min(STORE_BOUNDS.maxZ, z + stepZ));
  const hitWallZ = tryZ !== z + stepZ;
  let blockedZ = hitWallZ;
  if (hitWallZ) collided = true;

  let colliderBlockedZ = false;
  for (let i = 0; i < candidates.length; i++) {
    if (circleIntersectsAABB(x, tryZ, radius, candidates[i])) {
      colliderBlockedZ = true;
      blockedZ = true;
      collided = true;
      break;
    }
  }
  if (!colliderBlockedZ) {
    z = tryZ;
  }

  // Pass 3: Corner depenetration push-out (guarantees zero wedging on sharp shelf corners)
  for (let i = 0; i < candidates.length; i++) {
    const box = candidates[i];
    const closestX = Math.max(box.minX, Math.min(x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
    const dx = x - closestX;
    const dz = z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      collided = true;
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const push = radius - dist + 0.001;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      } else {
        // Inside AABB fallback: push out along shallowest penetration axis
        const penLeft = Math.abs(x - box.minX);
        const penRight = Math.abs(box.maxX - x);
        const penTop = Math.abs(z - box.minZ);
        const penBottom = Math.abs(box.maxZ - z);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
        if (minPen === penLeft) x = box.minX - radius - 0.001;
        else if (minPen === penRight) x = box.maxX + radius + 0.001;
        else if (minPen === penTop) z = box.minZ - radius - 0.001;
        else z = box.maxZ + radius + 0.001;
      }
    }
  }

  x = Math.max(STORE_BOUNDS.minX, Math.min(STORE_BOUNDS.maxX, x));
  z = Math.max(STORE_BOUNDS.minZ, Math.min(STORE_BOUNDS.maxZ, z));

  return { x, z, collided, blockedX, blockedZ };
}

/**
 * Resolves horizontal player displacement with swept sub-stepping, spatial-grid
 * cached axis-separated AABB collision, and smooth wall-sliding.
 *
 * AUDIT FIXES:
 * 1. Sub-steps displacements larger than `MAX_COLLISION_SUBSTEP` (0.20m) so
 *    sprinting or frame-rate hiccups can never tunnel through 0.30m pillars.
 * 2. Uses a precomputed 2D spatial hash grid (`staticSpatialGrid`) for O(1)
 *    neighborhood queries when using `STATIC_COLLIDERS`.
 * 3. Returns `blockedX` / `blockedZ` flags so the Player controller can cancel
 *    into-wall velocity immediately for crisp turn-away response.
 */
export function resolveMovementWithSliding(
  currentX: number,
  currentZ: number,
  deltaX: number,
  deltaZ: number,
  colliders: readonly AABB[] = STATIC_COLLIDERS,
  radius: number = PLAYER_RADIUS,
): { x: number; z: number; collided: boolean; blockedX: boolean; blockedZ: boolean } {
  const totalDist = Math.hypot(deltaX, deltaZ);
  const steps = Math.max(1, Math.min(8, Math.ceil(totalDist / MAX_COLLISION_SUBSTEP)));
  const baseStepX = deltaX / steps;
  const baseStepZ = deltaZ / steps;
  const useSpatialCache = colliders === STATIC_COLLIDERS;

  let x = currentX;
  let z = currentZ;
  let collided = false;
  let blockedX = false;
  let blockedZ = false;
  let accX = 0;
  let accZ = 0;

  for (let s = 0; s < steps; s++) {
    const isLast = s === steps - 1;
    // Use exact remainder on the final substep to prevent IEEE-754 summation drift
    const stepX = isLast ? deltaX - accX : baseStepX;
    const stepZ = isLast ? deltaZ - accZ : baseStepZ;
    accX += stepX;
    accZ += stepZ;

    const res = resolveSingleStep(x, z, stepX, stepZ, colliders, useSpatialCache, radius);
    x = res.x;
    z = res.z;
    if (res.collided) collided = true;
    if (res.blockedX) blockedX = true;
    if (res.blockedZ) blockedZ = true;
  }

  return { x, z, collided, blockedX, blockedZ };
}

/**
 * Clamps a 2D input vector to unit length so diagonal movement never exceeds
 * cardinal walk/sprint speed.
 */
export function clampInputVector(x: number, z: number): { x: number; z: number } {
  const lenSq = x * x + z * z;
  if (lenSq <= 1) return { x, z };
  const invLen = 1 / Math.sqrt(lenSq);
  return { x: x * invLen, z: z * invLen };
}

export function isInsideZone(x: number, z: number, zone: ZoneRect): boolean {
  return x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ;
}

export function getZoneLabelAt(x: number, z: number): string {
  for (let i = 0; i < STORE_ZONES.length; i++) {
    if (isInsideZone(x, z, STORE_ZONES[i])) {
      return STORE_ZONES[i].label;
    }
  }
  return 'Supermarket Floor';
}
