import { memo, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  type HairStyle,
  Human,
  type HumanHandle,
  INDIAN_SKIN_TONES,
} from '../characters/Human';
import {
  type CashierSMState,
  createInitialCashierSMState,
  stepCashierStateMachine,
} from '../characters/kinematics';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { livePlayer } from '../store/playerStore';

export interface CashierNPCProps {
  readonly position: readonly [number, number, number];
  readonly rotationY: number;
  readonly name: string;
  readonly skinColor?: string;
  readonly hairColor?: string;
  readonly hairStyle?: HairStyle;
  readonly beard?: boolean;
  readonly heightScale?: number;
  readonly cap?: boolean;
  readonly lanyard?: boolean;
  readonly phaseOffset: number;
  readonly isActiveCheckoutLane?: boolean;
  readonly castShadows?: boolean;
}

/**
 * Shared 60fps ref bridge published by Lane 1 Cashier so POSCounter can animate
 * the conveyor scroll, laser flash, pin-pad glow, receipt paper strip, cash drawer,
 * and the currently-scanned item moving smoothly inside the cashier's right hand —
 * all without per-frame React state updates.
 */
export interface Lane1CheckoutLiveState {
  conveyorScrolling: boolean;
  scannerFlash: number;
  pinPadLit: boolean;
  cashDrawerOpen: boolean;
  receiptFeedProgress: number;
  scanCycleProgress: number;
  activeScanIndex: number;
  isScanning: boolean;
  /** Counter-local position of the item currently held/moved across the scanner. */
  carriedItemLocalX: number;
  carriedItemLocalY: number;
  carriedItemLocalZ: number;
  /** Counter-local world-equivalent receipt strip handoff flag. */
  handingReceipt: boolean;
}

export const lane1CheckoutLive: Lane1CheckoutLiveState = {
  conveyorScrolling: false,
  scannerFlash: 0,
  pinPadLit: false,
  cashDrawerOpen: false,
  receiptFeedProgress: 0,
  scanCycleProgress: 0,
  activeScanIndex: 0,
  isScanning: false,
  carriedItemLocalX: 0.14,
  carriedItemLocalY: 0.96,
  carriedItemLocalZ: -0.18,
  handingReceipt: false,
};

// Pre-allocated scratch vectors for zero-GC world-target transforms inside useFrame
const _lookWorld = new THREE.Vector3();
const _rightTargetWorld = new THREE.Vector3();
const _leftTargetWorld = new THREE.Vector3();
const _localPoint = new THREE.Vector3();

// Counter-local landmarks on Lane 1 (all within ergonomic reach of cashier at x=0.76, z=0.18)
const BELT_PICK_LOCAL: readonly [number, number, number] = [0.18, 0.97, -0.2];
const SCANNER_PASS_LOCAL: readonly [number, number, number] = [0.18, 1.03, 0.14];
const BAG_DROP_LOCAL: readonly [number, number, number] = [0.22, 0.99, 0.46];
const BELT_NUDGE_START_LOCAL: readonly [number, number, number] = [0.22, 0.96, -0.34];
const BELT_NUDGE_END_LOCAL: readonly [number, number, number] = [0.22, 0.96, -0.12];
const CARD_TERMINAL_LOCAL: readonly [number, number, number] = [-0.08, 1.06, -0.02];
const CASH_DRAWER_LOCAL: readonly [number, number, number] = [0.46, 0.85, 0.56];
const RECEIPT_PRINTER_LOCAL: readonly [number, number, number] = [0.34, 1.08, -0.08];
const RECEIPT_HANDOUT_LOCAL: readonly [number, number, number] = [0.14, 1.18, 0.12];

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/**
 * Animated POS Cashier powered by the reusable `<Human />` rig and the pure
 * `stepCashierStateMachine` behavior controller.
 *
 * Strictly READ-ONLY consumer of `useGameStore` and `useCartStore` — never mutates
 * billing state or cart items.
 */
export const CashierNPC = memo(function CashierNPC({
  position,
  rotationY,
  name,
  skinColor = INDIAN_SKIN_TONES.goldenAlmond,
  hairColor = '#1E1916',
  hairStyle = 'bun',
  beard = false,
  heightScale = 1,
  cap = false,
  lanyard = false,
  phaseOffset,
  isActiveCheckoutLane = false,
  castShadows = false,
}: CashierNPCProps) {
  const containerRef = useRef<THREE.Group>(null);
  const humanRef = useRef<HumanHandle>(null);
  const smRef = useRef<CashierSMState>(createInitialCashierSMState());
  const lastSpeechNonceRef = useRef(0);

  // Suppress speech bubble during full-screen modal screens (Receipt / Cart / Pause / Title)
  const screen = useGameStore((s) => s.screen);
  const suppressSpeech =
    screen === 'receipt' || screen === 'cart' || screen === 'paused' || screen === 'title' || screen === 'loading';

  // Reset live bridge cleanly on unmount
  useEffect(() => {
    return () => {
      if (isActiveCheckoutLane) {
        lane1CheckoutLive.conveyorScrolling = false;
        lane1CheckoutLive.scannerFlash = 0;
        lane1CheckoutLive.pinPadLit = false;
        lane1CheckoutLive.cashDrawerOpen = false;
        lane1CheckoutLive.receiptFeedProgress = 0;
        lane1CheckoutLive.isScanning = false;
        lane1CheckoutLive.handingReceipt = false;
      }
    };
  }, [isActiveCheckoutLane]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const human = humanRef.current;
    const container = containerRef.current;
    if (!human || !container) return;

    const parentGroup = container.parent;
    const toWorld = (lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 => {
      out.set(lx, ly, lz);
      if (parentGroup) {
        parentGroup.localToWorld(out);
      }
      return out;
    };

    // Inactive lanes (Lanes 2 & 3): relaxed counter idle + polite glance at nearby shopper
    if (!isActiveCheckoutLane) {
      human.setPose('idle');
      human.reachHand('left', null, 6);
      human.reachHand('right', null, 6);
      const laneWorld = toWorld(position[0], 1.55, position[2], _localPoint);
      const distToPlayer = Math.hypot(livePlayer.x - laneWorld.x, livePlayer.z - laneWorld.z);
      if (distToPlayer < 4.5 && useGameStore.getState().screen === 'playing') {
        _lookWorld.set(livePlayer.x, livePlayer.y, livePlayer.z);
        human.lookAt(_lookWorld);
      } else {
        human.lookAt(null);
      }
      return;
    }

    // Active Lane 1: read-only snapshot from existing checkout & cart stores
    const gameState = useGameStore.getState();
    const totalCartLines = useCartStore.getState().items.length;

    const sm = stepCashierStateMachine(
      smRef.current,
      {
        isActiveLane: true,
        screen: gameState.screen,
        checkoutPhase: gameState.checkoutPhase,
        scannedLineCount: gameState.scannedLineCount,
        totalCartLines,
        inCheckoutZone: gameState.inCheckoutZone,
        paymentMode: gameState.paymentMode,
        lastScanPulseAt: gameState.lastScanPulseAt,
        nowMs: performance.now(),
      },
      dt,
    );
    smRef.current = sm;

    // Trigger head-anchored speech bubble only when state machine emits a new utterance
    if (sm.speechNonce !== lastSpeechNonceRef.current) {
      lastSpeechNonceRef.current = sm.speechNonce;
      human.speak(sm.speechText, sm.speechDurationMs);
    }

    // Sync POS counter procedural props through zero-re-render shared ref
    lane1CheckoutLive.conveyorScrolling = sm.conveyorScrolling;
    lane1CheckoutLive.scannerFlash = sm.scannerFlash;
    lane1CheckoutLive.pinPadLit = sm.pinPadLit;
    lane1CheckoutLive.cashDrawerOpen = sm.cashDrawerOpen;
    lane1CheckoutLive.receiptFeedProgress = sm.receiptFeedProgress;
    lane1CheckoutLive.scanCycleProgress = sm.scanCycleProgress;
    lane1CheckoutLive.activeScanIndex = sm.activeScanIndex;
    lane1CheckoutLive.isScanning = sm.behavior === 'scanning';
    lane1CheckoutLive.handingReceipt = false;

    // Player eye target (during checkout camera showcase, look directly at the checkout viewer)
    const viewerX = gameState.screen === 'checkout' ? 2.15 : livePlayer.x;
    const viewerY = gameState.screen === 'checkout' ? 1.56 : livePlayer.y;
    const viewerZ = gameState.screen === 'checkout' ? 12.85 : livePlayer.z;

    switch (sm.behavior) {
      case 'idle-at-counter': {
        human.setPose('idle');
        human.reachHand('left', null, 7);
        human.reachHand('right', null, 7);

        // Politely look toward nearby player walking past checkout
        const lanePos = toWorld(position[0], 1.55, position[2], _localPoint);
        const dist = Math.hypot(livePlayer.x - lanePos.x, livePlayer.z - lanePos.z);
        if (dist < 5.5 && gameState.screen === 'playing') {
          _lookWorld.set(livePlayer.x, livePlayer.y, livePlayer.z);
          human.lookAt(_lookWorld);
        } else {
          human.lookAt(null);
        }
        break;
      }

      case 'greet': {
        human.setPose('wave');
        human.reachHand('left', null, 7);
        human.reachHand('right', null, 9);
        _lookWorld.set(viewerX, viewerY, viewerZ);
        human.lookAt(_lookWorld);
        break;
      }

      case 'scanning': {
        human.setPose('scan');
        const p = sm.scanCycleProgress;

        // Right hand 3-stage trajectory per scanned item:
        // [0.00..0.32] Pick from belt -> [0.32..0.68] Swipe over flatbed scanner -> [0.68..1.00] Place in bagging area
        let rx: number;
        let ry: number;
        let rz: number;
        if (p < 0.32) {
          const u = smoothstep01(p / 0.32);
          rx = THREE.MathUtils.lerp(BELT_PICK_LOCAL[0] + 0.08, BELT_PICK_LOCAL[0], u);
          ry = THREE.MathUtils.lerp(BELT_PICK_LOCAL[1] + 0.07, BELT_PICK_LOCAL[1], u);
          rz = THREE.MathUtils.lerp(BELT_PICK_LOCAL[2] - 0.05, BELT_PICK_LOCAL[2], u);
        } else if (p < 0.68) {
          const u = smoothstep01((p - 0.32) / 0.36);
          const arcLift = Math.sin(u * Math.PI) * 0.075;
          rx = THREE.MathUtils.lerp(BELT_PICK_LOCAL[0], SCANNER_PASS_LOCAL[0], u);
          ry = THREE.MathUtils.lerp(BELT_PICK_LOCAL[1], SCANNER_PASS_LOCAL[1], u) + arcLift;
          rz = THREE.MathUtils.lerp(BELT_PICK_LOCAL[2], SCANNER_PASS_LOCAL[2], u);
        } else {
          const u = smoothstep01((p - 0.68) / 0.32);
          const arcLift = Math.sin(u * Math.PI) * 0.06;
          rx = THREE.MathUtils.lerp(SCANNER_PASS_LOCAL[0], BAG_DROP_LOCAL[0], u);
          ry = THREE.MathUtils.lerp(SCANNER_PASS_LOCAL[1], BAG_DROP_LOCAL[1], u) + arcLift;
          rz = THREE.MathUtils.lerp(SCANNER_PASS_LOCAL[2], BAG_DROP_LOCAL[2], u);
        }

        lane1CheckoutLive.carriedItemLocalX = rx;
        lane1CheckoutLive.carriedItemLocalY = ry - 0.01;
        lane1CheckoutLive.carriedItemLocalZ = rz;

        // Right hand reaches for item (2-bone IK automatically clamps to arm length, never stretches)
        toWorld(rx + 0.05, ry + 0.04, rz, _rightTargetWorld);
        human.reachHand('right', _rightTargetWorld, 15);

        // Left hand gently nudges the next queued belt item forward along the conveyor
        const nudgeWave = Math.sin(p * Math.PI);
        const lx = THREE.MathUtils.lerp(BELT_NUDGE_START_LOCAL[0], BELT_NUDGE_END_LOCAL[0], nudgeWave);
        const ly = BELT_NUDGE_START_LOCAL[1] + nudgeWave * 0.02;
        const lz = THREE.MathUtils.lerp(BELT_NUDGE_START_LOCAL[2], BELT_NUDGE_END_LOCAL[2], nudgeWave);
        toWorld(lx + 0.06, ly + 0.04, lz, _leftTargetWorld);
        human.reachHand('left', _leftTargetWorld, 10);

        // Gaze tracks active scanned product, occasionally glancing warmly up at customer
        if (sm.stateElapsed < 1.1) {
          _lookWorld.set(viewerX, viewerY, viewerZ);
        } else {
          toWorld(rx, ry + 0.05, rz, _lookWorld);
        }
        human.lookAt(_lookWorld);
        break;
      }

      case 'payment': {
        human.setPose('point');
        human.reachHand('left', null, 7);

        if (gameState.paymentMode === 'Cash' && gameState.checkoutPhase === 'processing') {
          // Cash payment processing: cashier reaches neatly to the open cash drawer
          toWorld(CASH_DRAWER_LOCAL[0], CASH_DRAWER_LOCAL[1] + 0.08, CASH_DRAWER_LOCAL[2], _rightTargetWorld);
          human.reachHand('right', _rightTargetWorld, 9);
          toWorld(CASH_DRAWER_LOCAL[0], CASH_DRAWER_LOCAL[1], CASH_DRAWER_LOCAL[2], _lookWorld);
        } else {
          // UPI / Card payment: tap/gesture smoothly toward the glowing Card/UPI terminal
          const tapBob = Math.sin(state.clock.elapsedTime * 3.8) * 0.025;
          toWorld(
            CARD_TERMINAL_LOCAL[0],
            CARD_TERMINAL_LOCAL[1] + tapBob,
            CARD_TERMINAL_LOCAL[2],
            _rightTargetWorld,
          );
          human.reachHand('right', _rightTargetWorld, 9);
          // Alternate glance between card terminal and customer
          if (Math.floor(sm.stateElapsed / 2.2) % 2 === 0) {
            toWorld(CARD_TERMINAL_LOCAL[0] - 0.12, CARD_TERMINAL_LOCAL[1] - 0.05, CARD_TERMINAL_LOCAL[2], _lookWorld);
          } else {
            _lookWorld.set(viewerX, viewerY, viewerZ);
          }
        }
        human.lookAt(_lookWorld);
        break;
      }

      case 'receipt': {
        human.setPose('handout');
        human.reachHand('left', null, 7);
        if (sm.stateElapsed < 0.42) {
          // Stage 1: Reach to thermal receipt printer to tear off the newly printed paper strip
          toWorld(
            RECEIPT_PRINTER_LOCAL[0],
            RECEIPT_PRINTER_LOCAL[1],
            RECEIPT_PRINTER_LOCAL[2],
            _rightTargetWorld,
          );
          human.reachHand('right', _rightTargetWorld, 13);
          toWorld(RECEIPT_PRINTER_LOCAL[0], RECEIPT_PRINTER_LOCAL[1] - 0.04, RECEIPT_PRINTER_LOCAL[2], _lookWorld);
        } else {
          // Stage 2: Extend arm gracefully forward to hand receipt out to the shopper
          lane1CheckoutLive.handingReceipt = true;
          toWorld(
            RECEIPT_HANDOUT_LOCAL[0],
            RECEIPT_HANDOUT_LOCAL[1],
            RECEIPT_HANDOUT_LOCAL[2],
            _rightTargetWorld,
          );
          human.reachHand('right', _rightTargetWorld, 11);
          _lookWorld.set(viewerX, viewerY, viewerZ);
        }
        human.lookAt(_lookWorld);
        break;
      }

      case 'farewell': {
        human.setPose('farewell');
        human.reachHand('left', null, 7);
        human.reachHand('right', null, 8);
        _lookWorld.set(viewerX, viewerY, viewerZ);
        human.lookAt(_lookWorld);
        break;
      }
    }
  });

  return (
    <group ref={containerRef}>
      <Human
        ref={humanRef}
        position={position}
        rotationY={rotationY}
        skinTone={skinColor}
        hairColor={hairColor}
        hairStyle={hairStyle}
        beard={beard}
        heightScale={heightScale}
        accessories={{
          nameBadge: name,
          apron: true,
          cap,
          lanyard,
        }}
        timeOffset={phaseOffset}
        castShadows={castShadows}
        suppressSpeech={suppressSpeech}
      />
    </group>
  );
});
