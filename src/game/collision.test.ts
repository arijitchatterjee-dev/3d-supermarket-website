import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKOUT_ZONE,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  STATIC_COLLIDERS,
  STORE_BOUNDS,
  circleIntersectsAABB,
  clampInputVector,
  getZoneLabelAt,
  isInsideZone,
  resolveMovementWithSliding,
} from './collision';

test('spawn position is completely clear of all static colliders', () => {
  for (const box of STATIC_COLLIDERS) {
    assert.equal(
      circleIntersectsAABB(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_RADIUS, box),
      false,
      `Player spawn collided with ${box.id}`,
    );
  }
});

test('open corridor movement advances smoothly without collision', () => {
  const next = resolveMovementWithSliding(PLAYER_SPAWN.x, PLAYER_SPAWN.z, 0, -2.5);
  assert.equal(next.collided, false);
  assert.equal(next.x, PLAYER_SPAWN.x);
  assert.equal(next.z, PLAYER_SPAWN.z - 2.5);
});

test('diagonal push into shelf slides along unobstructed axis', () => {
  // Approach Aisle 3 south gondola (minX: -0.7, maxX: 0.7, minZ: -0.45, maxZ: 6.55) from left side
  const startX = -1.2;
  const startZ = 2.0;
  const next = resolveMovementWithSliding(startX, startZ, 0.8, -0.6);
  assert.equal(next.collided, true);
  // X blocked by shelf, Z slides freely forward
  assert.ok(next.x <= -0.7 - PLAYER_RADIUS + 0.01);
  assert.ok(Math.abs(next.z - (startZ - 0.6)) < 1e-9);
});

test('store perimeter walls clamp player cleanly', () => {
  const next = resolveMovementWithSliding(STORE_BOUNDS.maxX - 0.1, 0, 5.0, 0);
  assert.equal(next.collided, true);
  assert.equal(next.x, STORE_BOUNDS.maxX);
});

test('diagonal input vector is clamped to unit magnitude', () => {
  const vec = clampInputVector(1, 1);
  const mag = Math.hypot(vec.x, vec.z);
  assert.ok(Math.abs(mag - 1) < 1e-6);
});

test('zone detection identifies aisles, bakery, and POS checkout zone', () => {
  assert.equal(isInsideZone(6.2, 13.0, CHECKOUT_ZONE), true);
  assert.equal(getZoneLabelAt(6.2, 13.0), 'POS Checkout');
  assert.equal(getZoneLabelAt(-10.0, -14.0), 'Artisan Bakery');
  assert.equal(getZoneLabelAt(0, 2.0), 'Aisle 3 · Snacks & Biscuits');
});

test('large single-frame displacement never tunnels through thin arch pillar', () => {
  // East welcome arch pillar sits at minX: 0.95, maxX: 1.25, minZ: 9.85, maxZ: 10.15
  const startX = 1.1;
  const startZ = 11.2;
  const next = resolveMovementWithSliding(startX, startZ, 0, -2.6);
  assert.equal(next.collided, true);
  assert.equal(next.blockedZ, true);
  // Player must stop cleanly in front of pillar (z >= maxZ + radius) instead of tunneling to z = 8.6
  assert.ok(next.z >= 10.15 + PLAYER_RADIUS - 0.02, `Expected stop before pillar, got z=${next.z}`);
});

test('spatial grid lookup matches brute-force collider resolution exactly', () => {
  const startX = -1.25;
  const startZ = 1.5;
  const spatialRes = resolveMovementWithSliding(startX, startZ, 0.9, -0.5, STATIC_COLLIDERS);
  const bruteRes = resolveMovementWithSliding(startX, startZ, 0.9, -0.5, [...STATIC_COLLIDERS]);
  assert.equal(spatialRes.collided, bruteRes.collided);
  assert.equal(spatialRes.blockedX, bruteRes.blockedX);
  assert.equal(spatialRes.blockedZ, bruteRes.blockedZ);
  assert.ok(Math.abs(spatialRes.x - bruteRes.x) < 1e-6);
  assert.ok(Math.abs(spatialRes.z - bruteRes.z) < 1e-6);
});
