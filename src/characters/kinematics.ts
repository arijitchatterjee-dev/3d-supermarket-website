import type { CheckoutPhase, GameScreen, PaymentMode } from '../types';

/**
 * Pure, framework-free kinematics, procedural animation math, and cashier
 * checkout behavior state machine. Zero React/DOM dependencies so every solver
 * and edge case is deterministically unit-testable via `node:test`.
 */

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type ArmSide = 'left' | 'right';

export type CashierBehaviorState =
  | 'idle-at-counter'
  | 'greet'
  | 'scanning'
  | 'payment'
  | 'receipt'
  | 'farewell';

// Anatomical proportions for a ~1.70m stylized human (meters)
export const HUMAN_BASE_HEIGHT = 1.7;
export const UPPER_ARM_LENGTH = 0.27;
export const FOREARM_LENGTH = 0.25;
export const MAX_ARM_REACH = (UPPER_ARM_LENGTH + FOREARM_LENGTH) * 0.985;
export const MIN_ARM_REACH = 0.08;

// Anatomical head & eye gaze clamps (radians) — prevents 360-degree neck snaps
export const HEAD_MAX_YAW = 1.05; // ~60 deg left/right
export const HEAD_MAX_PITCH_UP = 0.5; // ~29 deg up
export const HEAD_MAX_PITCH_DOWN = 0.6; // ~34 deg down
export const EYE_MAX_YAW = 0.32;
export const EYE_MAX_PITCH = 0.22;
export const BEHIND_GAZE_CUTOFF = 2.25; // ~129 deg behind character -> relax gaze back to neutral

// Walk-cycle geometric stride tuning (matches leg swing arc so feet do not slide)
export const BASE_STRIDE_LENGTH = 1.12;
export const WALK_BLEND_SPEED = 0.35;

// Checkout scan pacing constants (caps long carts at <= 12 seconds smoothly)
export const BASE_SCAN_INTERVAL_MS = 520;
export const MAX_TOTAL_SCAN_MS = 12000;
export const MIN_SCAN_INTERVAL_MS = 130;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Computes the per-line scan interval (ms) shared by both the POS timer and the
 * 3D cashier scan animation. Short carts (<= 8 lines) scan at a calm 520ms pace;
 * long carts smoothly speed up so total scan duration never exceeds ~12 seconds.
 */
export function computeScanIntervalMs(totalLines: number): number {
  if (!Number.isFinite(totalLines) || totalLines <= 0) {
    return BASE_SCAN_INTERVAL_MS;
  }
  const lines = Math.floor(totalLines);
  if (lines <= 8) {
    return BASE_SCAN_INTERVAL_MS;
  }
  // Smooth hyperbola speed-up for 9+ items, strictly capped so lines * interval <= 12000ms
  const smoothMs = Math.round(BASE_SCAN_INTERVAL_MS / (1 + (lines - 8) * 0.045));
  const capMs = Math.floor((MAX_TOTAL_SCAN_MS - 150) / lines);
  return Math.max(MIN_SCAN_INTERVAL_MS, Math.min(BASE_SCAN_INTERVAL_MS, smoothMs, capMs));
}

export interface TwoBoneIKResult {
  /** Solved elbow joint position in the same local space as shoulder & target. */
  readonly elbow: Vec3Tuple;
  /** Solved wrist position (strictly within arm reach, never stretched). */
  readonly wrist: Vec3Tuple;
  /** True when the requested target exceeded full arm length and was clamped. */
  readonly clamped: boolean;
  /** Elbow flexion angle in radians (0 = straight, PI = fully folded). */
  readonly elbowBendRad: number;
}

/**
 * Analytical 2-bone arm IK solver (shoulder -> elbow -> wrist) in chest-local space
 * where the character faces +Z, +Y is up, left shoulder is +X, and right shoulder is -X.
 *
 * Edge cases handled:
 * 1. Over-extension (`dist > upperLen + forearmLen`): clamps reach to `0.985 * totalLen`
 *    so the arm never stretches, detaches, or snaps rigidly straight.
 * 2. Near-zero reach (`dist < minReach`): clamps minimum distance to prevent division
 *    by zero or chaotic elbow flipping when a target sits inside the shoulder.
 * 3. Pole collinearity: if target direction aligns with the default backward-outward
 *    pole vector, smoothly falls back to a perpendicular axis so the elbow bend plane
 *    remains well-defined and anatomical.
 */
export function solveTwoBoneArmIK(
  shoulder: Vec3Tuple,
  target: Vec3Tuple,
  side: ArmSide,
  upperLen: number = UPPER_ARM_LENGTH,
  forearmLen: number = FOREARM_LENGTH,
): TwoBoneIKResult {
  const dx = target.x - shoulder.x;
  const dy = target.y - shoulder.y;
  const dz = target.z - shoulder.z;
  const rawDist = Math.hypot(dx, dy, dz);

  const maxReach = (upperLen + forearmLen) * 0.985;
  const minReach = Math.max(MIN_ARM_REACH, Math.abs(upperLen - forearmLen) + 0.04);
  const clampedDist = clamp(rawDist, minReach, maxReach);
  const clamped = rawDist > maxReach;

  // Unit direction from shoulder to target (safe downward fallback on zero vector)
  let dirX = 0;
  let dirY = -1;
  let dirZ = 0;
  if (rawDist > 1e-5) {
    const inv = 1 / rawDist;
    dirX = dx * inv;
    dirY = dy * inv;
    dirZ = dz * inv;
  }

  // Law of cosines for shoulder angle and elbow flexion
  const cosShoulder = clamp(
    (upperLen * upperLen + clampedDist * clampedDist - forearmLen * forearmLen) /
      (2 * upperLen * clampedDist),
    -1,
    1,
  );
  const shoulderAngle = Math.acos(cosShoulder);

  const cosElbow = clamp(
    (upperLen * upperLen + forearmLen * forearmLen - clampedDist * clampedDist) /
      (2 * upperLen * forearmLen),
    -1,
    1,
  );
  const elbowBendRad = Math.PI - Math.acos(cosElbow);

  // Anatomical elbow pole vector: outward (left=+X, right=-X), downward (-Y), backward (-Z)
  const sideSign = side === 'left' ? 1 : -1;
  const poleX = sideSign * 0.42;
  const poleY = -0.52;
  const poleZ = -0.74;

  // Project pole orthogonal to arm direction (Gram-Schmidt) to get bend plane normal
  const dotPole = poleX * dirX + poleY * dirY + poleZ * dirZ;
  let bendX = poleX - dirX * dotPole;
  let bendY = poleY - dirY * dotPole;
  let bendZ = poleZ - dirZ * dotPole;
  let bendLen = Math.hypot(bendX, bendY, bendZ);

  // Edge case: target points directly opposite/along pole -> fallback to pure outward axis
  if (bendLen < 1e-4) {
    const fbX = sideSign;
    const fbY = 0;
    const fbZ = -0.2;
    const fbDot = fbX * dirX + fbY * dirY + fbZ * dirZ;
    bendX = fbX - dirX * fbDot;
    bendY = fbY - dirY * fbDot;
    bendZ = fbZ - dirZ * fbDot;
    bendLen = Math.hypot(bendX, bendY, bendZ);
  }

  if (bendLen > 1e-5) {
    const invBend = 1 / bendLen;
    bendX *= invBend;
    bendY *= invBend;
    bendZ *= invBend;
  } else {
    bendX = sideSign;
    bendY = 0;
    bendZ = 0;
  }

  const along = Math.cos(shoulderAngle) * upperLen;
  const out = Math.sin(shoulderAngle) * upperLen;

  const elbow: Vec3Tuple = {
    x: shoulder.x + dirX * along + bendX * out,
    y: shoulder.y + dirY * along + bendY * out,
    z: shoulder.z + dirZ * along + bendZ * out,
  };

  const wrist: Vec3Tuple = {
    x: shoulder.x + dirX * clampedDist,
    y: shoulder.y + dirY * clampedDist,
    z: shoulder.z + dirZ * clampedDist,
  };

  return { elbow, wrist, clamped, elbowBendRad };
}

export interface ClampedLookResult {
  readonly headYaw: number;
  readonly headPitch: number;
  readonly eyeYaw: number;
  readonly eyePitch: number;
  readonly targetBehind: boolean;
}

/**
 * Computes anatomically clamped head and eye look-at angles relative to the
 * character's facing yaw (`+Z` forward at `facingYaw = 0`).
 *
 * Edge case: When the target is directly behind the character (`|relYaw| > 129 deg`),
 * smoothly returns neutral gaze (0, 0) rather than snapping 360 deg or twisting the neck.
 */
export function computeClampedLookAngles(
  headWorldPos: Vec3Tuple,
  facingYaw: number,
  targetWorldPos: Vec3Tuple,
): ClampedLookResult {
  const dx = targetWorldPos.x - headWorldPos.x;
  const dy = targetWorldPos.y - headWorldPos.y;
  const dz = targetWorldPos.z - headWorldPos.z;

  const horizDist = Math.hypot(dx, dz);
  if (horizDist < 0.05) {
    return { headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, targetBehind: false };
  }

  // World yaw where 0 faces +Z, +PI/2 faces +X
  const worldTargetYaw = Math.atan2(dx, dz);
  const relYaw = wrapAngleRad(worldTargetYaw - facingYaw);

  // Target is behind the character -> avoid unnatural neck twist or flip
  if (Math.abs(relYaw) > BEHIND_GAZE_CUTOFF) {
    return { headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, targetBehind: true };
  }

  // Positive headPitch looks DOWN in Three.js (+X rotation pitches +Z downward)
  const rawPitch = -Math.atan2(dy, horizDist);

  const headYaw = clamp(relYaw * 0.78, -HEAD_MAX_YAW, HEAD_MAX_YAW);
  const headPitch = clamp(rawPitch * 0.82, -HEAD_MAX_PITCH_UP, HEAD_MAX_PITCH_DOWN);

  const residualYaw = relYaw - headYaw;
  const residualPitch = rawPitch - headPitch;

  return {
    headYaw,
    headPitch,
    eyeYaw: clamp(residualYaw, -EYE_MAX_YAW, EYE_MAX_YAW),
    eyePitch: clamp(residualPitch, -EYE_MAX_PITCH, EYE_MAX_PITCH),
    targetBehind: false,
  };
}

export interface WalkCycleOutput {
  readonly nextPhase: number;
  readonly blend: number;
  readonly thighLeftX: number;
  readonly thighRightX: number;
  readonly shinLeftX: number;
  readonly shinRightX: number;
  readonly footLeftX: number;
  readonly footRightX: number;
  readonly armLeftX: number;
  readonly armRightX: number;
  readonly hipSwayX: number;
  readonly hipBobY: number;
  readonly torsoCounterYaw: number;
}

/**
 * Speed-matched procedural walk cycle.
 * Advances gait phase strictly proportional to `(speed / strideLength) * 2*PI * dt`
 * so stride cadence matches horizontal travel with zero foot sliding.
 */
export function computeWalkCycle(
  currentPhase: number,
  speed: number,
  dt: number,
  heightScale = 1,
): WalkCycleOutput {
  const absSpeed = Math.max(0, speed);
  if (absSpeed <= 0.01) {
    return {
      nextPhase: currentPhase,
      blend: 0,
      thighLeftX: 0,
      thighRightX: 0,
      shinLeftX: 0,
      shinRightX: 0,
      footLeftX: 0,
      footRightX: 0,
      armLeftX: 0,
      armRightX: 0,
      hipSwayX: 0,
      hipBobY: 0,
      torsoCounterYaw: 0,
    };
  }
  const strideLength = BASE_STRIDE_LENGTH * Math.max(0.7, heightScale);
  const dPhase = (absSpeed / strideLength) * Math.PI * 2 * dt;
  const nextPhase = (currentPhase + dPhase) % (Math.PI * 2);

  const blend = clamp(absSpeed / WALK_BLEND_SPEED, 0, 1);
  // Scale swing angle cleanly with speed up to brisk walk (~1.7 m/s)
  const speedAmp = clamp(absSpeed / 1.45, 0, 1.15);

  const s = Math.sin(nextPhase);
  const c = Math.cos(nextPhase);

  const legSwing = 0.52 * speedAmp * blend;
  const thighLeftX = -s * legSwing;
  const thighRightX = s * legSwing;

  // Knees bend backward (+X) during swing-through and stay nearly straight during stance
  const shinLeftX = Math.max(0, c) * 0.58 * speedAmp * blend + 0.04 * blend;
  const shinRightX = Math.max(0, -c) * 0.58 * speedAmp * blend + 0.04 * blend;

  // Subtle ankle roll for heel-strike / toe-off
  const footLeftX = -Math.max(0, c) * 0.22 * speedAmp * blend;
  const footRightX = -Math.max(0, -c) * 0.22 * speedAmp * blend;

  // Counter-phase arm swing
  const armSwing = 0.42 * speedAmp * blend;
  const armLeftX = s * armSwing;
  const armRightX = -s * armSwing;

  return {
    nextPhase,
    blend,
    thighLeftX,
    thighRightX,
    shinLeftX,
    shinRightX,
    footLeftX,
    footRightX,
    armLeftX,
    armRightX,
    hipSwayX: Math.cos(nextPhase) * 0.022 * blend,
    hipBobY: Math.abs(Math.sin(nextPhase)) * 0.032 * speedAmp * blend,
    torsoCounterYaw: s * 0.1 * speedAmp * blend,
  };
}

// ---------------------------------------------------------------------------
// Cashier Checkout Behavior State Machine (read-only consumer of gameStore)
// ---------------------------------------------------------------------------

export interface CashierSMInput {
  readonly isActiveLane: boolean;
  readonly screen: GameScreen;
  readonly checkoutPhase: CheckoutPhase;
  readonly scannedLineCount: number;
  readonly totalCartLines: number;
  readonly inCheckoutZone: boolean;
  readonly paymentMode: PaymentMode;
  readonly lastScanPulseAt: number;
  readonly nowMs: number;
}

export interface CashierSMState {
  readonly behavior: CashierBehaviorState;
  readonly stateElapsed: number;
  readonly scanTimer: number;
  readonly lastObservedScannedCount: number;
  readonly lastObservedScreen: GameScreen;
  readonly greetedThisVisit: boolean;
  readonly spokenPayment: boolean;
  readonly spokenFarewell: boolean;
  readonly speechText: string | null;
  readonly speechDurationMs: number;
  readonly speechNonce: number;
  /** 0..1 progress of the current item's pick -> scan -> bag right-hand cycle. */
  readonly scanCycleProgress: number;
  /** Index of the cart item currently being picked/scanned/bagged. */
  readonly activeScanIndex: number;
  readonly conveyorScrolling: boolean;
  /** 0..1 intensity of the red barcode laser flash on the flatbed scanner. */
  readonly scannerFlash: number;
  readonly pinPadLit: boolean;
  readonly cashDrawerOpen: boolean;
  /** 0..1 feed progress of the paper strip emerging from the receipt printer. */
  readonly receiptFeedProgress: number;
}

export function createInitialCashierSMState(): CashierSMState {
  return {
    behavior: 'idle-at-counter',
    stateElapsed: 0,
    scanTimer: 0,
    lastObservedScannedCount: 0,
    lastObservedScreen: 'playing',
    greetedThisVisit: false,
    spokenPayment: false,
    spokenFarewell: false,
    speechText: null,
    speechDurationMs: 0,
    speechNonce: 0,
    scanCycleProgress: 0,
    activeScanIndex: 0,
    conveyorScrolling: false,
    scannerFlash: 0,
    pinPadLit: false,
    cashDrawerOpen: false,
    receiptFeedProgress: 0,
  };
}

/**
 * Pure step function for the POS cashier state machine.
 *
 * Edge cases handled explicitly:
 * 1. Inactive lanes (Lane 2 & 3): stay gracefully in `idle-at-counter` with zero belt/scanner activity.
 * 2. Empty cart (`totalCartLines === 0` in `CHECKOUT_ZONE`): greets once per visit with wave +
 *    `"Namaste! Welcome to Kiranam Fresh"`, then returns to `idle-at-counter` without scanning.
 * 3. Long cart (`totalCartLines > 8`): uses `computeScanIntervalMs(totalCartLines)` so the
 *    pick -> swipe -> bag cycle speeds up in lockstep with `POSScreen` and finishes in <= 12s.
 * 4. Player leaves checkout mid-sequence (`screen` exits `'checkout'`/`'receipt'` or exits zone):
 *    cancels active scan/payment/receipt smoothly, returns to `idle-at-counter`, stops belt,
 *    and resets latches once the player exits the zone so re-entering works cleanly from greet.
 */
export function stepCashierStateMachine(
  prev: CashierSMState,
  input: CashierSMInput,
  rawDt: number,
): CashierSMState {
  const dt = clamp(rawDt, 0, 0.1);

  if (!input.isActiveLane) {
    return {
      ...prev,
      behavior: 'idle-at-counter',
      stateElapsed: prev.stateElapsed + dt,
      conveyorScrolling: false,
      scannerFlash: 0,
      pinPadLit: false,
      cashDrawerOpen: false,
      receiptFeedProgress: 0,
    };
  }

  let behavior = prev.behavior;
  let stateElapsed = prev.stateElapsed + dt;
  let scanTimer = prev.scanTimer;
  let lastObservedScannedCount = prev.lastObservedScannedCount;
  let greetedThisVisit = prev.greetedThisVisit;
  let spokenPayment = prev.spokenPayment;
  let spokenFarewell = prev.spokenFarewell;
  let speechText = prev.speechText;
  let speechDurationMs = prev.speechDurationMs;
  let speechNonce = prev.speechNonce;

  const triggerSpeech = (text: string, durationMs: number) => {
    speechText = text;
    speechDurationMs = durationMs;
    speechNonce += 1;
  };

  // Edge case: leaving checkout zone completely clears per-visit greeting latch so re-entering greets again
  if (!input.inCheckoutZone && input.screen !== 'checkout' && input.screen !== 'receipt') {
    greetedThisVisit = false;
  }

  const enteredCheckoutFresh =
    input.screen === 'checkout' && prev.lastObservedScreen !== 'checkout';

  if (enteredCheckoutFresh) {
    // Fresh checkout session (including re-entering after cancelling mid-scan)
    spokenPayment = false;
    spokenFarewell = false;
    scanTimer = 0;
    lastObservedScannedCount = input.scannedLineCount;
  }

  // Determine target behavior from existing read-only checkout store state
  let nextBehavior: CashierBehaviorState = behavior;
  if (input.screen === 'checkout') {
    if (input.totalCartLines === 0) {
      // Defensive empty-cart guard during checkout screen
      nextBehavior = 'idle-at-counter';
    } else if (input.checkoutPhase === 'scanning') {
      nextBehavior = 'scanning';
    } else if (input.checkoutPhase === 'review' || input.checkoutPhase === 'processing') {
      nextBehavior = 'payment';
    } else if (input.checkoutPhase === 'success') {
      nextBehavior = 'receipt';
    }
  } else if (input.screen === 'receipt') {
    nextBehavior = 'farewell';
  } else {
    // Playing / Cart / Paused / Title
    // Edge case: player left checkout mid-sequence -> return to idle gracefully
    const leftCheckoutMidSequence =
      prev.lastObservedScreen === 'checkout' && input.screen === 'playing';

    if (leftCheckoutMidSequence) {
      nextBehavior = 'idle-at-counter';
      speechText = null;
      speechDurationMs = 0;
      speechNonce += 1;
      spokenPayment = false;
      spokenFarewell = false;
      scanTimer = 0;
      greetedThisVisit = true; // Do not immediately re-greet until player exits & re-enters zone
    } else if (input.screen === 'playing' && input.inCheckoutZone && input.totalCartLines === 0) {
      // Empty-cart visit to the counter: polite greeting once, then calm idle
      if (!greetedThisVisit) {
        nextBehavior = 'greet';
        greetedThisVisit = true;
        triggerSpeech('Namaste! Welcome to Kiranam Fresh', 2800);
      } else if (behavior === 'greet' && stateElapsed >= 2.6) {
        nextBehavior = 'idle-at-counter';
      } else if (behavior !== 'greet') {
        nextBehavior = 'idle-at-counter';
      }
    } else {
      nextBehavior = 'idle-at-counter';
      if (behavior !== 'idle-at-counter') {
        speechText = null;
        speechDurationMs = 0;
        speechNonce += 1;
      }
    }
  }

  // Handle state-entry triggers & speech bubbles
  if (nextBehavior !== behavior) {
    behavior = nextBehavior;
    stateElapsed = 0;

    if (behavior === 'scanning') {
      if (!greetedThisVisit || enteredCheckoutFresh) {
        greetedThisVisit = true;
        triggerSpeech('Namaste! Welcome to Kiranam Fresh', 2200);
      }
      scanTimer = 0;
    } else if (behavior === 'payment') {
      if (!spokenPayment) {
        spokenPayment = true;
        triggerSpeech('Please tap or scan to pay', 3200);
      }
    } else if (behavior === 'receipt') {
      if (!spokenFarewell) {
        spokenFarewell = true;
        triggerSpeech('Thank you, visit again!', 3000);
      }
    } else if (behavior === 'farewell') {
      if (!spokenFarewell) {
        spokenFarewell = true;
        triggerSpeech('Thank you, visit again!', 2600);
      }
    }
  }

  // Synchronize scan cycle progress strictly with existing scan sequence interval
  const scanIntervalSec = computeScanIntervalMs(input.totalCartLines) / 1000;
  if (behavior === 'scanning') {
    if (input.scannedLineCount !== lastObservedScannedCount) {
      lastObservedScannedCount = input.scannedLineCount;
      scanTimer = 0;
    } else {
      scanTimer += dt;
    }
  } else {
    scanTimer = 0;
    lastObservedScannedCount = input.scannedLineCount;
  }

  const scanCycleProgress =
    behavior === 'scanning' ? clamp(scanTimer / Math.max(0.12, scanIntervalSec), 0, 1) : 0;

  const activeScanIndex =
    input.totalCartLines > 0
      ? Math.min(input.scannedLineCount, input.totalCartLines - 1)
      : 0;

  // Red barcode scanner laser pulse driven by real lastScanPulseAt + mid-swipe peak
  const pulseAgeSec =
    input.lastScanPulseAt > 0 ? (input.nowMs - input.lastScanPulseAt) / 1000 : 99;
  const beepFlash = pulseAgeSec >= 0 && pulseAgeSec < 0.24 ? 1 - pulseAgeSec / 0.24 : 0;
  const swipePeak =
    behavior === 'scanning' && scanCycleProgress > 0.38 && scanCycleProgress < 0.62
      ? Math.sin(((scanCycleProgress - 0.38) / 0.24) * Math.PI) * 0.65
      : 0;
  const scannerFlash = clamp(Math.max(beepFlash, swipePeak), 0, 1);

  const conveyorScrolling = behavior === 'scanning' && input.totalCartLines > 0;
  const pinPadLit =
    behavior === 'payment' &&
    (input.checkoutPhase === 'review' || input.checkoutPhase === 'processing');
  const cashDrawerOpen =
    input.paymentMode === 'Cash' &&
    ((input.screen === 'checkout' &&
      (input.checkoutPhase === 'processing' || input.checkoutPhase === 'success')) ||
      input.screen === 'receipt');

  const receiptFeedProgress =
    behavior === 'receipt'
      ? clamp(stateElapsed / 0.48, 0, 1)
      : behavior === 'farewell'
        ? 1
        : 0;

  return {
    behavior,
    stateElapsed,
    scanTimer,
    lastObservedScannedCount,
    lastObservedScreen: input.screen,
    greetedThisVisit,
    spokenPayment,
    spokenFarewell,
    speechText,
    speechDurationMs,
    speechNonce,
    scanCycleProgress,
    activeScanIndex,
    conveyorScrolling,
    scannerFlash,
    pinPadLit,
    cashDrawerOpen,
    receiptFeedProgress,
  };
}
