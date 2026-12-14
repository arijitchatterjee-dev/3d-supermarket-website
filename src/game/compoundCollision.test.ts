import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER_SPAWN, STATIC_COLLIDERS } from './collision';
import {
  BODY_CIRCLES,
  CART_CENTER_FORWARD,
  COLLISION_MARGIN,
  MAX_ROTATION_PUSHOUT,
  MIN_AISLE_CLEAR_WIDTH_M,
  auditAisleClearWidths,
  boxFromCenter,
  buildWorldColliderBoxes,
  isBodyPenetrating,
  moveWithCollision,
  resolveBody,
  tryRotate,
  wrapAngleDelta,
} from './compoundCollision';

const WORLD_BOXES = buildWorldColliderBoxes(STATIC_COLLIDERS);

/** Helper verifying no circle in the compound body overlaps any box. */
function assertBodyClear(
  x: number,
  z: number,
  yaw: number,
  boxes: readonly ReturnType<typeof boxFromCenter>[],
  eps = 1e-3,
) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  for (const c of BODY_CIRCLES) {
    const cx = x + fx * c.forward;
    const cz = z + fz * c.forward;
    const r = c.radius + COLLISION_MARGIN - eps;
    for (const b of boxes) {
      const qx = Math.max(b.minX, Math.min(cx, b.maxX));
      const qz = Math.max(b.minZ, Math.min(cz, b.maxZ));
      const dist = Math.hypot(cx - qx, cz - qz);
      assert.ok(
        dist >= r,
        `Circle ${c.id} at (${cx.toFixed(3)}, ${cz.toFixed(3)}) penetrated ${b.id ?? 'box'} (dist=${dist.toFixed(4)} < ${r.toFixed(4)})`,
      );
    }
  }
}

test('boxFromCenter creates symmetric AABB even for negative inputs', () => {
  const b = boxFromCenter(2, -3, -4, 6, 'shelf');
  assert.equal(b.minX, 0);
  assert.equal(b.maxX, 4);
  assert.equal(b.minZ, -6);
  assert.equal(b.maxZ, 0);
  assert.equal(b.id, 'shelf');
});

test('spawn position is completely clear for the full player + cart compound body', () => {
  const res = resolveBody(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw, WORLD_BOXES);
  assert.equal(res.collided, false);
  assert.equal(res.pushDist, 0);
  assertBodyClear(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw, WORLD_BOXES);
});

test('driving cart face-first into a shelf stops the front cart circle cleanly before the rack', () => {
  // Aisle 3 south shelf: minX = -0.7, maxX = 0.7, minZ = -0.45, maxZ = 6.55
  // Start in corridor facing East (+X -> yaw = -PI/2) at x = -3.4, z = 3.0
  const yaw = -Math.PI / 2;
  const moved = moveWithCollision(-3.4, 3.0, yaw, 2.2, 0, WORLD_BOXES);
  assert.equal(moved.collided, true);
  assert.equal(moved.blockedX, true);

  // Cart front circle is at x + 1.85 with effective radius 0.42 -> max player x = -0.7 - 1.85 - 0.42 = -2.97
  const expectedMaxX = -0.7 - 1.85 - (0.4 + COLLISION_MARGIN);
  assert.ok(
    Math.abs(moved.x - expectedMaxX) < 1e-3,
    `Expected stop at x=${expectedMaxX.toFixed(3)}, got ${moved.x.toFixed(3)}`,
  );
  assertBodyClear(moved.x, moved.z, yaw, WORLD_BOXES);
});

test('scraping diagonally along a shelf slides smoothly parallel to the rack', () => {
  // Stand beside Aisle 3 south shelf facing North (-Z -> yaw = 0) and push diagonally (+X into shelf, -Z down aisle)
  const yaw = 0;
  const startX = -1.25;
  const startZ = 4.0;
  const moved = moveWithCollision(startX, startZ, yaw, 0.7, -1.2, WORLD_BOXES);
  assert.equal(moved.collided, true);
  assert.equal(moved.blockedX, true);
  // Forward -Z travel should slide freely without stalling
  assert.ok(Math.abs(moved.z - (startZ - 1.2)) < 1e-3);
  // Cart width (r = 0.42) stays clear of shelf minX = -0.7
  assert.ok(moved.x <= -0.7 - (0.4 + COLLISION_MARGIN) + 1e-3);
  assertBodyClear(moved.x, moved.z, yaw, WORLD_BOXES);
});

test('circle center inside an AABB is ejected through the nearest face', () => {
  const shelf = boxFromCenter(0, 0, 2, 4, 'test-shelf'); // x in [-1, 1], z in [-2, 2]
  // Place player at x = -1.1, z = 0 facing East (+X -> yaw = -PI/2) so cart-rear & middle sit inside box
  // Test a single circle deeply near the -X face (cx = -0.8, cz = 0)
  const single = [{ id: 'probe', forward: 0, radius: 0.4 }];
  const res = resolveBody(-0.8, 0, 0, [shelf], single, 0.02, 4);
  assert.equal(res.collided, true);
  // Nearest face is minX = -1 -> ejected to -1 - 0.42 = -1.42
  assert.ok(Math.abs(res.x - -1.42) < 1e-6, `Expected x=-1.42, got ${res.x}`);
  assert.equal(res.z, 0);
});

test('turning cart hard into an adjacent shelf in a tight aisle is rejected when pushout > 0.08m', () => {
  // Stand close to Aisle 3 shelf (minX = -0.7) facing North (yaw = 0) at x = -1.16, z = 3.0
  // Cart is parallel to shelf; rotating sharply right (-0.5 rad) swings cart front +0.88m into shelf
  const startX = -1.16;
  const startZ = 3.0;
  const rot = tryRotate(startX, startZ, 0, -0.5, WORLD_BOXES, MAX_ROTATION_PUSHOUT);
  assert.equal(rot.accepted, false);
  assert.equal(rot.yaw, 0);
  assert.equal(rot.x, startX);
  assert.equal(rot.z, startZ);
  assert.ok(rot.pushDist > MAX_ROTATION_PUSHOUT);
});

test('gentle grazing rotation with pushout <= 0.08m is accepted with smooth slide-out', () => {
  // Stand just clear of Aisle 3 shelf facing North; tiny turn right causes small (<0.08m) graze
  const startX = -1.13;
  const startZ = 3.0;
  const rot = tryRotate(startX, startZ, 0, -0.025, WORLD_BOXES, MAX_ROTATION_PUSHOUT);
  assert.equal(rot.accepted, true);
  assert.equal(rot.yaw, -0.025);
  assert.ok(rot.pushDist <= MAX_ROTATION_PUSHOUT);
  assertBodyClear(rot.x, rot.z, rot.yaw, WORLD_BOXES);
});

test('reversing into a two-wall corner settles cleanly without overlapping either wall', () => {
  // Start in open floor near South-East corner (wall-east = 14.85, wall-south = 19.35),
  // facing North (yaw = 0) and reversing diagonally East (+X) + South (+Z) into the corner.
  const yaw = 0;
  const moved = moveWithCollision(13.6, 17.8, yaw, 2.0, 2.5, WORLD_BOXES);
  assert.equal(moved.collided, true);
  assert.equal(moved.blockedX, true);
  assert.equal(moved.blockedZ, true);
  assertBodyClear(moved.x, moved.z, yaw, WORLD_BOXES);
});

test('sprinting full speed cannot tunnel through a 0.30m entrance arch pillar', () => {
  // East welcome arch pillar: minX = 0.95, maxX = 1.25, minZ = 9.85, maxZ = 10.15
  // Start south of pillar facing North (yaw = 0) and lunge 3.5m forward in one call
  const startX = 1.1;
  const startZ = 13.0;
  const moved = moveWithCollision(startX, startZ, 0, 0, -3.5, WORLD_BOXES);
  assert.equal(moved.collided, true);
  assert.equal(moved.blockedZ, true);
  // Front cart circle (forward = 1.85, r = 0.42) must stay south of maxZ = 10.15 -> player z >= 12.42
  assert.ok(
    moved.z >= 10.15 + 1.85 + 0.4 + COLLISION_MARGIN - 1e-2,
    `Cart tunneled through arch pillar! z=${moved.z}`,
  );
  assertBodyClear(moved.x, moved.z, 0, WORLD_BOXES);
});

test('cart center forward constant matches middle physics circle exactly', () => {
  const middle = BODY_CIRCLES.find((c) => c.id === 'cart-middle');
  assert.ok(middle);
  assert.equal(middle.forward, CART_CENTER_FORWARD);
});

test('wrapAngleDelta always returns shortest signed angular difference in [-PI, PI]', () => {
  assert.ok(Math.abs(wrapAngleDelta(Math.PI * 1.5) - -Math.PI * 0.5) < 1e-9);
  assert.ok(Math.abs(wrapAngleDelta(-Math.PI * 1.75) - Math.PI * 0.25) < 1e-9);
});

test('isBodyPenetrating detects embedded body for 0.3s unstick safeguard and clears on open floor', () => {
  assert.equal(isBodyPenetrating(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw, WORLD_BOXES), false);
  // Embed player directly inside Aisle 3 south shelf (x in [-0.7, 0.7], z in [-0.45, 6.55])
  assert.equal(isBodyPenetrating(0, 3.0, 0, WORLD_BOXES), true);
});

test('all walkable supermarket aisles meet or exceed 1.6m minimum clear width', () => {
  const audit = auditAisleClearWidths(STATIC_COLLIDERS);
  assert.ok(audit.length >= 9);
  for (const row of audit) {
    assert.ok(
      row.meetsMinimum && row.clearWidthMeters >= MIN_AISLE_CLEAR_WIDTH_M,
      `Aisle "${row.aisleName}" is too narrow: ${row.clearWidthMeters}m < ${MIN_AISLE_CLEAR_WIDTH_M}m`,
    );
  }
});
