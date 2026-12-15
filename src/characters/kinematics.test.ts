import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_SCAN_INTERVAL_MS,
  BASE_STRIDE_LENGTH,
  FOREARM_LENGTH,
  HEAD_MAX_PITCH_DOWN,
  HEAD_MAX_PITCH_UP,
  HEAD_MAX_YAW,
  MAX_ARM_REACH,
  MAX_TOTAL_SCAN_MS,
  UPPER_ARM_LENGTH,
  computeClampedLookAngles,
  computeScanIntervalMs,
  computeWalkCycle,
  createInitialCashierSMState,
  solveTwoBoneArmIK,
  stepCashierStateMachine,
} from './kinematics';

test('2-bone arm IK reaches reachable targets accurately with exact bone lengths', () => {
  const shoulder = { x: -0.21, y: 0.2, z: 0 };
  const target = { x: -0.25, y: 0.05, z: 0.34 };
  const res = solveTwoBoneArmIK(shoulder, target, 'right');

  assert.equal(res.clamped, false);
  const upperDist = Math.hypot(
    res.elbow.x - shoulder.x,
    res.elbow.y - shoulder.y,
    res.elbow.z - shoulder.z,
  );
  const foreDist = Math.hypot(
    res.wrist.x - res.elbow.x,
    res.wrist.y - res.elbow.y,
    res.wrist.z - res.elbow.z,
  );
  const wristErr = Math.hypot(
    res.wrist.x - target.x,
    res.wrist.y - target.y,
    res.wrist.z - target.z,
  );

  assert.ok(Math.abs(upperDist - UPPER_ARM_LENGTH) < 1e-4, `Upper arm stretched: ${upperDist}`);
  assert.ok(Math.abs(foreDist - FOREARM_LENGTH) < 1e-4, `Forearm stretched: ${foreDist}`);
  assert.ok(wristErr < 1e-4, `Wrist missed reachable target by ${wristErr}`);
  assert.ok(res.elbowBendRad > 0 && res.elbowBendRad < Math.PI);
});

test('2-bone arm IK clamps distant targets so arm never stretches beyond reach', () => {
  const shoulder = { x: 0.21, y: 0.2, z: 0 };
  const farTarget = { x: 0.21, y: 0.2, z: 3.5 };
  const res = solveTwoBoneArmIK(shoulder, farTarget, 'left');

  assert.equal(res.clamped, true);
  const reachDist = Math.hypot(
    res.wrist.x - shoulder.x,
    res.wrist.y - shoulder.y,
    res.wrist.z - shoulder.z,
  );
  assert.ok(reachDist <= MAX_ARM_REACH + 1e-5, `Arm over-extended: ${reachDist} > ${MAX_ARM_REACH}`);
});

test('head look-at clamps extreme angles and never snaps 360 deg for targets behind', () => {
  const head = { x: 5.13, y: 1.56, z: 13.4 };
  const facingYaw = -Math.PI / 2; // Facing -X (customer side)

  // Target straight in front (-X)
  const front = computeClampedLookAngles(head, facingYaw, { x: 2.35, y: 1.66, z: 13.4 });
  assert.equal(front.targetBehind, false);
  assert.ok(Math.abs(front.headYaw) < 0.05);

  // Target far to the side (+Z) stays strictly within anatomical neck clamp
  const side = computeClampedLookAngles(head, facingYaw, { x: 4.8, y: 2.4, z: 16.5 });
  assert.ok(Math.abs(side.headYaw) <= HEAD_MAX_YAW + 1e-6);
  assert.ok(side.headPitch >= -HEAD_MAX_PITCH_UP - 1e-6);
  assert.ok(side.headPitch <= HEAD_MAX_PITCH_DOWN + 1e-6);

  // Target directly behind (+X) relaxes cleanly to neutral rather than snapping neck backward
  const behind = computeClampedLookAngles(head, facingYaw, { x: 8.0, y: 1.56, z: 13.4 });
  assert.equal(behind.targetBehind, true);
  assert.equal(behind.headYaw, 0);
  assert.equal(behind.headPitch, 0);
});

test('walk cycle advances phase proportional to speed and freezes cleanly when stopped', () => {
  const stopped = computeWalkCycle(0.4, 0, 0.016, 1);
  assert.equal(stopped.blend, 0);
  assert.equal(stopped.nextPhase, 0.4);
  assert.equal(stopped.thighLeftX, 0);

  // Traveling one full stride length advances phase by exactly 2*PI (mod 2*PI -> back to start)
  const speed = 1.4;
  const fullStrideDt = BASE_STRIDE_LENGTH / speed;
  const walked = computeWalkCycle(0, speed, fullStrideDt, 1);
  assert.equal(walked.blend, 1);
  assert.ok(walked.nextPhase < 1e-6 || Math.abs(walked.nextPhase - Math.PI * 2) < 1e-6);
});

test('scan interval keeps short carts natural and caps long carts at <= 12s', () => {
  assert.equal(computeScanIntervalMs(1), BASE_SCAN_INTERVAL_MS);
  assert.equal(computeScanIntervalMs(6), BASE_SCAN_INTERVAL_MS);

  const ms15 = computeScanIntervalMs(15);
  assert.ok(ms15 < BASE_SCAN_INTERVAL_MS, '15-item cart should speed up smoothly');
  assert.ok(ms15 * 15 <= MAX_TOTAL_SCAN_MS);

  const ms26 = computeScanIntervalMs(26);
  assert.ok(ms26 < ms15, '26-item cart should scan faster than 15-item cart');
  assert.ok(ms26 * 26 <= MAX_TOTAL_SCAN_MS);

  const ms50 = computeScanIntervalMs(50);
  assert.ok(ms50 * 50 <= MAX_TOTAL_SCAN_MS);
});

test('cashier state machine handles empty cart, full checkout flow, mid-scan exit, and re-entry', () => {
  let sm = createInitialCashierSMState();

  // 1. Empty cart entering checkout zone -> greet once, never scan, return to idle
  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'playing',
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      totalCartLines: 0,
      inCheckoutZone: true,
      paymentMode: 'UPI',
      lastScanPulseAt: 0,
      nowMs: 1000,
    },
    0.05,
  );
  assert.equal(sm.behavior, 'greet');
  assert.equal(sm.speechText, 'Namaste! Welcome to Kiranam Fresh');
  assert.equal(sm.conveyorScrolling, false);

  // Leaving zone resets greeting latch
  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'playing',
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      totalCartLines: 0,
      inCheckoutZone: false,
      paymentMode: 'UPI',
      lastScanPulseAt: 0,
      nowMs: 2000,
    },
    0.05,
  );
  assert.equal(sm.behavior, 'idle-at-counter');
  assert.equal(sm.greetedThisVisit, false);

  // 2. Enter checkout with 3 items -> scanning + conveyor scrolls + greeting spoken
  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'checkout',
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 3000,
    },
    0.05,
  );
  assert.equal(sm.behavior, 'scanning');
  assert.equal(sm.conveyorScrolling, true);
  assert.equal(sm.speechText, 'Namaste! Welcome to Kiranam Fresh');

  // 3. Leave mid-scan -> returns gracefully to idle-at-counter, conveyor stops
  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'playing',
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 3500,
    },
    0.05,
  );
  assert.equal(sm.behavior, 'idle-at-counter');
  assert.equal(sm.conveyorScrolling, false);
  assert.equal(sm.speechText, null);

  // 4. Re-enter checkout -> scanning -> payment (pin pad lit, cash drawer opens during processing) -> receipt -> farewell
  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'checkout',
      checkoutPhase: 'scanning',
      scannedLineCount: 0,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 4000,
    },
    0.05,
  );
  assert.equal(sm.behavior, 'scanning');
  assert.equal(sm.speechText, 'Namaste! Welcome to Kiranam Fresh');

  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'checkout',
      checkoutPhase: 'review',
      scannedLineCount: 3,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 5500,
    },
    0.05,
  );
  assert.equal(sm.behavior, 'payment');
  assert.equal(sm.conveyorScrolling, false);
  assert.equal(sm.pinPadLit, true);
  assert.equal(sm.cashDrawerOpen, false);
  assert.equal(sm.speechText, 'Please tap or scan to pay');

  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'checkout',
      checkoutPhase: 'processing',
      scannedLineCount: 3,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 6000,
    },
    0.05,
  );
  assert.equal(sm.cashDrawerOpen, true);

  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'checkout',
      checkoutPhase: 'success',
      scannedLineCount: 3,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 8000,
    },
    0.1,
  );
  assert.equal(sm.behavior, 'receipt');
  assert.equal(sm.speechText, 'Thank you, visit again!');
  assert.ok(sm.receiptFeedProgress >= 0);

  sm = stepCashierStateMachine(
    sm,
    {
      isActiveLane: true,
      screen: 'receipt',
      checkoutPhase: 'success',
      scannedLineCount: 3,
      totalCartLines: 3,
      inCheckoutZone: true,
      paymentMode: 'Cash',
      lastScanPulseAt: 0,
      nowMs: 9000,
    },
    0.1,
  );
  assert.equal(sm.behavior, 'farewell');
  assert.equal(sm.receiptFeedProgress, 1);
});
