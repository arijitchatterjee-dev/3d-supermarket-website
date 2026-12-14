import { create } from 'zustand';
import { PLAYER_SPAWN, getZoneLabelAt } from '../game/collision';
import type { TourStop } from '../types';
import { soundEngine } from '../utils/sound';

/**
 * Curated Quick Tour stops for retail clients to experience the entire
 * 3D supermarket flow in seconds: Aisle 3 Snacks -> Artisan Bakery -> POS Counter.
 * Note: Aisle stop faces stocked shelves within 2.0m so pressing E picks immediately!
 */
export const QUICK_TOUR_STOPS: readonly TourStop[] = [
  {
    id: 'aisle',
    label: 'Aisle 3 · Snacks',
    x: -1.85,
    z: 3.46,
    yaw: -Math.PI / 2, // Facing East (+X) directly at Aisle 3 Snacks column 4 (~1.4m away)
    pitch: 0.02, // Aimed straight at eye-level Tier 2 snacks (y ≈ 1.69m)
  },
  {
    id: 'bakery',
    label: 'Artisan Bakery',
    x: -9.8,
    z: -13.0,
    yaw: 0, // Facing North (-Z) directly at glass pastry showcase & menu board
    pitch: -0.05,
  },
  {
    id: 'pos',
    label: 'POS Checkout',
    x: 2.35,
    z: 13.2,
    yaw: -Math.PI / 2, // Facing East (+X) directly at POS Lane 1 & Cashier
    pitch: -0.08,
  },
];

/**
 * High-frequency mutable player input & transform refs kept outside React
 * state so 60fps movement never triggers React re-renders.
 */
export interface DebugRayTelemetry {
  hitName: string;
  hitDistance: number | null;
  hitStatus: 'idle' | 'pickable' | 'out-of-range' | 'out-of-stock';
  usedAimAssist: boolean;
}

export interface LivePlayerRef {
  x: number;
  y: number;
  z: number;
  /** Camera look yaw (ALWAYS free, never blocked by cart collision). */
  yaw: number;
  lookYaw: number;
  /** Rigid body / cart heading yaw (smoothly follows lookYaw while moving, guarded by tryRotate). */
  bodyYaw: number;
  pitch: number;
  vx: number;
  vz: number;
  speed: number;
  distanceWalked: number;
  isColliding: boolean;
  stuckTimer: number;
  cartWorldX: number;
  cartWorldY: number;
  cartWorldZ: number;
  cartJolt: number;
  // Mobile / virtual controls (read inside useFrame)
  joyX: number;
  joyY: number;
  touchLookDeltaX: number;
  touchLookDeltaY: number;
  mobileSprinting: boolean;
  pickRequested: boolean;
  // TEMPORARY dev-only F3 overlay telemetry (written inside useFrame, never triggers React re-renders)
  debugRay: DebugRayTelemetry;
}

export const livePlayer: LivePlayerRef = {
  x: PLAYER_SPAWN.x,
  y: PLAYER_SPAWN.y,
  z: PLAYER_SPAWN.z,
  yaw: PLAYER_SPAWN.yaw,
  lookYaw: PLAYER_SPAWN.yaw,
  bodyYaw: PLAYER_SPAWN.yaw,
  pitch: PLAYER_SPAWN.pitch,
  vx: 0,
  vz: 0,
  speed: 0,
  distanceWalked: 0,
  isColliding: false,
  stuckTimer: 0,
  cartWorldX: PLAYER_SPAWN.x,
  cartWorldY: 0.86,
  cartWorldZ: PLAYER_SPAWN.z - 1.4,
  cartJolt: 0,
  joyX: 0,
  joyY: 0,
  touchLookDeltaX: 0,
  touchLookDeltaY: 0,
  mobileSprinting: false,
  pickRequested: false,
  debugRay: {
    hitName: 'none',
    hitDistance: null,
    hitStatus: 'idle',
    usedAimAssist: false,
  },
};

interface PlayerStoreState {
  // Throttled snapshot (~8Hz) for Minimap & current zone indicator
  x: number;
  z: number;
  yaw: number;
  zoneLabel: string;
  isSprinting: boolean;
  resetCounter: number;
  tourIndex: number;

  syncSnapshot: (x: number, z: number, yaw: number, isSprinting: boolean) => void;
  teleportTo: (x: number, z: number, yaw: number, pitch?: number) => void;
  advanceQuickTour: () => TourStop;
  resetPlayer: () => void;
}

export const usePlayerStore = create<PlayerStoreState>((set, get) => ({
  x: PLAYER_SPAWN.x,
  z: PLAYER_SPAWN.z,
  yaw: PLAYER_SPAWN.yaw,
  zoneLabel: getZoneLabelAt(PLAYER_SPAWN.x, PLAYER_SPAWN.z),
  isSprinting: false,
  resetCounter: 0,
  tourIndex: 0,

  syncSnapshot: (x, z, yaw, isSprinting) =>
    set({
      x,
      z,
      yaw,
      zoneLabel: getZoneLabelAt(x, z),
      isSprinting,
    }),

  teleportTo: (x, z, yaw, pitch = 0) => {
    livePlayer.x = x;
    livePlayer.y = PLAYER_SPAWN.y;
    livePlayer.z = z;
    livePlayer.yaw = yaw;
    livePlayer.lookYaw = yaw;
    livePlayer.bodyYaw = yaw;
    livePlayer.pitch = pitch;
    livePlayer.vx = 0;
    livePlayer.vz = 0;
    livePlayer.speed = 0;
    livePlayer.isColliding = false;
    livePlayer.stuckTimer = 0;

    set((state) => ({
      x,
      z,
      yaw,
      zoneLabel: getZoneLabelAt(x, z),
      isSprinting: false,
      resetCounter: state.resetCounter + 1,
    }));
  },

  advanceQuickTour: () => {
    const idx = get().tourIndex % QUICK_TOUR_STOPS.length;
    const stop = QUICK_TOUR_STOPS[idx];
    soundEngine.playTourCue();
    get().teleportTo(stop.x, stop.z, stop.yaw, stop.pitch);
    set({ tourIndex: (idx + 1) % QUICK_TOUR_STOPS.length });
    return stop;
  },

  resetPlayer: () => {
    livePlayer.x = PLAYER_SPAWN.x;
    livePlayer.y = PLAYER_SPAWN.y;
    livePlayer.z = PLAYER_SPAWN.z;
    livePlayer.yaw = PLAYER_SPAWN.yaw;
    livePlayer.lookYaw = PLAYER_SPAWN.yaw;
    livePlayer.bodyYaw = PLAYER_SPAWN.yaw;
    livePlayer.pitch = PLAYER_SPAWN.pitch;
    livePlayer.vx = 0;
    livePlayer.vz = 0;
    livePlayer.speed = 0;
    livePlayer.distanceWalked = 0;
    livePlayer.isColliding = false;
    livePlayer.stuckTimer = 0;
    livePlayer.cartJolt = 0;
    livePlayer.joyX = 0;
    livePlayer.joyY = 0;
    livePlayer.touchLookDeltaX = 0;
    livePlayer.touchLookDeltaY = 0;
    livePlayer.mobileSprinting = false;
    livePlayer.pickRequested = false;

    set((state) => ({
      x: PLAYER_SPAWN.x,
      z: PLAYER_SPAWN.z,
      yaw: PLAYER_SPAWN.yaw,
      zoneLabel: getZoneLabelAt(PLAYER_SPAWN.x, PLAYER_SPAWN.z),
      isSprinting: false,
      resetCounter: state.resetCounter + 1,
      tourIndex: 0,
    }));
  },
}));
