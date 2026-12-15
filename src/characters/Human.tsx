import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import {
  type ArmSide,
  FOREARM_LENGTH,
  UPPER_ARM_LENGTH,
  clamp,
  computeClampedLookAngles,
  computeWalkCycle,
  solveTwoBoneArmIK,
} from './kinematics';

export type HairStyle = 'short' | 'side-parted' | 'bun' | 'bob';

export type HumanPose = 'idle' | 'wave' | 'scan' | 'point' | 'handout' | 'farewell';

/** Realistic Indian skin tone palette for character variety. */
export const INDIAN_SKIN_TONES = {
  warmWheat: '#D8A27A',
  goldenAlmond: '#C68B59',
  caramelAmber: '#B0764B',
  richBronze: '#965F3C',
  deepEspresso: '#7A4A2E',
} as const;

export interface HumanUniformColors {
  readonly shirtColor?: string;
  readonly apronColor?: string;
  readonly accentColor?: string;
  readonly trouserColor?: string;
  readonly shoeColor?: string;
}

export interface HumanAccessories {
  /** Readable staff name printed onto a procedural CanvasTexture chest badge. */
  readonly nameBadge?: string;
  readonly apron?: boolean;
  readonly cap?: boolean;
  readonly lanyard?: boolean;
}

export interface HumanProps {
  readonly position?: readonly [number, number, number];
  readonly rotationY?: number;
  readonly skinTone?: string;
  readonly hairStyle?: HairStyle;
  readonly hairColor?: string;
  readonly beard?: boolean;
  readonly heightScale?: number;
  readonly uniform?: HumanUniformColors;
  readonly accessories?: HumanAccessories;
  /** Random or deterministic phase offset so no two characters move in sync. */
  readonly timeOffset?: number;
  readonly castShadows?: boolean;
  /** Suppresses head-anchored speech bubble while full-screen dialogs (e.g. Receipt) are open. */
  readonly suppressSpeech?: boolean;
}

export interface HumanHandle {
  setPose: (pose: HumanPose) => void;
  lookAt: (worldPoint: THREE.Vector3 | readonly [number, number, number] | null) => void;
  reachHand: (
    side: ArmSide,
    worldPoint: THREE.Vector3 | readonly [number, number, number] | null,
    speed?: number,
  ) => void;
  setLocomotion: (speed: number) => void;
  speak: (text: string | null, ms?: number) => void;
}

// ---------------------------------------------------------------------------
// Shared reference-counted procedural geometry pool (disposed when last Human unmounts)
// ---------------------------------------------------------------------------

interface SharedHumanGeometries {
  readonly hips: THREE.BufferGeometry;
  readonly chest: THREE.BufferGeometry;
  readonly apron: THREE.BufferGeometry;
  readonly nameBadge: THREE.BufferGeometry;
  readonly lanyard: THREE.BufferGeometry;
  readonly neck: THREE.BufferGeometry;
  readonly head: THREE.BufferGeometry;
  readonly ear: THREE.BufferGeometry;
  readonly nose: THREE.BufferGeometry;
  readonly mouth: THREE.BufferGeometry;
  readonly eyebrow: THREE.BufferGeometry;
  readonly eye: THREE.BufferGeometry;
  readonly hairCap: THREE.BufferGeometry;
  readonly hairSidePart: THREE.BufferGeometry;
  readonly hairBun: THREE.BufferGeometry;
  readonly hairBobBack: THREE.BufferGeometry;
  readonly beard: THREE.BufferGeometry;
  readonly capCrown: THREE.BufferGeometry;
  readonly capVisor: THREE.BufferGeometry;
  readonly upperArm: THREE.BufferGeometry;
  readonly forearm: THREE.BufferGeometry;
  readonly palm: THREE.BufferGeometry;
  readonly finger: THREE.BufferGeometry;
  readonly thumb: THREE.BufferGeometry;
  readonly thigh: THREE.BufferGeometry;
  readonly shin: THREE.BufferGeometry;
  readonly foot: THREE.BufferGeometry;
  readonly eyeTexture: THREE.CanvasTexture;
}

let sharedGeoPool: SharedHumanGeometries | null = null;
let sharedGeoRefCount = 0;

function createSharedEyeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm off-white sclera
    ctx.fillStyle = '#F3EDE4';
    ctx.fillRect(0, 0, 64, 64);
    // Warm dark-brown iris filling a natural, friendly proportion
    ctx.fillStyle = '#332016';
    ctx.beginPath();
    ctx.arc(32, 34, 21, 0, Math.PI * 2);
    ctx.fill();
    // Deep pupil
    ctx.fillStyle = '#0F0B09';
    ctx.beginPath();
    ctx.arc(32, 34, 11, 0, Math.PI * 2);
    ctx.fill();
    // Soft catchlight
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(26, 28, 3.8, 0, Math.PI * 2);
    ctx.fill();
    // Subtle dark upper lash / eyelid line so eyes look calm & smiling (never wide-eyed)
    ctx.fillStyle = '#1E1510';
    ctx.fillRect(0, 0, 64, 13);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function acquireSharedHumanGeometries(): SharedHumanGeometries {
  sharedGeoRefCount += 1;
  if (sharedGeoPool) {
    return sharedGeoPool;
  }

  sharedGeoPool = {
    // Pelvis & torso
    hips: new THREE.BoxGeometry(0.32, 0.16, 0.2),
    chest: new THREE.BoxGeometry(0.38, 0.38, 0.22),
    apron: new THREE.BoxGeometry(0.33, 0.56, 0.03),
    nameBadge: new THREE.BoxGeometry(0.098, 0.044, 0.01),
    lanyard: new THREE.TorusGeometry(0.11, 0.009, 6, 16, Math.PI * 1.15),
    // Neck & head (~0.26m tall = 1/6.5 of 1.70m stylized human height)
    neck: new THREE.CylinderGeometry(0.052, 0.06, 0.1, 10),
    head: new THREE.SphereGeometry(0.128, 16, 14),
    ear: new THREE.SphereGeometry(0.024, 8, 8),
    nose: new THREE.ConeGeometry(0.016, 0.036, 6),
    mouth: new THREE.TorusGeometry(0.025, 0.0055, 6, 12, Math.PI * 0.85),
    eyebrow: new THREE.BoxGeometry(0.038, 0.008, 0.012),
    eye: new THREE.CircleGeometry(0.0155, 14),
    // Hair styles & beard & cap
    hairCap: new THREE.SphereGeometry(0.134, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairSidePart: new THREE.BoxGeometry(0.16, 0.048, 0.14),
    hairBun: new THREE.SphereGeometry(0.058, 10, 10),
    hairBobBack: new THREE.CylinderGeometry(0.136, 0.144, 0.14, 12, 1, false, Math.PI * 0.4, Math.PI * 1.2),
    beard: new THREE.SphereGeometry(0.129, 12, 8, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.4),
    capCrown: new THREE.SphereGeometry(0.138, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
    capVisor: new THREE.CylinderGeometry(0.13, 0.135, 0.014, 12, 1, false, -Math.PI * 0.38, Math.PI * 0.76),
    // Limbs (capsule lengths matched cleanly to UPPER_ARM_LENGTH & FOREARM_LENGTH)
    upperArm: new THREE.CapsuleGeometry(0.046, UPPER_ARM_LENGTH - 0.08, 6, 10),
    forearm: new THREE.CapsuleGeometry(0.036, FOREARM_LENGTH - 0.07, 6, 10),
    // Hand: palm + 4 fingers + thumb
    palm: new THREE.BoxGeometry(0.064, 0.072, 0.024),
    finger: new THREE.CapsuleGeometry(0.007, 0.032, 4, 6),
    thumb: new THREE.CapsuleGeometry(0.008, 0.024, 4, 6),
    // Legs & shoes
    thigh: new THREE.CapsuleGeometry(0.068, 0.31, 6, 10),
    shin: new THREE.CapsuleGeometry(0.052, 0.31, 6, 10),
    foot: new THREE.BoxGeometry(0.092, 0.062, 0.2),
    eyeTexture: createSharedEyeTexture(),
  };

  return sharedGeoPool;
}

function releaseSharedHumanGeometries(): void {
  sharedGeoRefCount = Math.max(0, sharedGeoRefCount - 1);
  if (sharedGeoRefCount === 0 && sharedGeoPool) {
    sharedGeoPool.hips.dispose();
    sharedGeoPool.chest.dispose();
    sharedGeoPool.apron.dispose();
    sharedGeoPool.nameBadge.dispose();
    sharedGeoPool.lanyard.dispose();
    sharedGeoPool.neck.dispose();
    sharedGeoPool.head.dispose();
    sharedGeoPool.ear.dispose();
    sharedGeoPool.nose.dispose();
    sharedGeoPool.mouth.dispose();
    sharedGeoPool.eyebrow.dispose();
    sharedGeoPool.eye.dispose();
    sharedGeoPool.hairCap.dispose();
    sharedGeoPool.hairSidePart.dispose();
    sharedGeoPool.hairBun.dispose();
    sharedGeoPool.hairBobBack.dispose();
    sharedGeoPool.beard.dispose();
    sharedGeoPool.capCrown.dispose();
    sharedGeoPool.capVisor.dispose();
    sharedGeoPool.upperArm.dispose();
    sharedGeoPool.forearm.dispose();
    sharedGeoPool.palm.dispose();
    sharedGeoPool.finger.dispose();
    sharedGeoPool.thumb.dispose();
    sharedGeoPool.thigh.dispose();
    sharedGeoPool.shin.dispose();
    sharedGeoPool.foot.dispose();
    sharedGeoPool.eyeTexture.dispose();
    sharedGeoPool = null;
  }
}

/**
 * Generates a readable procedural CanvasTexture staff name badge driven by BRAND.
 */
function createNameBadgeTexture(name: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FAF8F2';
    ctx.fillRect(0, 0, 256, 112);

    // Brand header band
    ctx.fillStyle = BRAND.primaryDark;
    ctx.fillRect(0, 0, 256, 36);
    ctx.fillStyle = BRAND.accentColor;
    ctx.fillRect(0, 36, 256, 6);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(BRAND.logoText, 128, 19);

    ctx.fillStyle = '#182126';
    ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(name, 128, 76, 234);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Pre-allocated scratch math objects for zero-GC 60fps animation in useFrame
// ---------------------------------------------------------------------------

const _downAxis = new THREE.Vector3(0, -1, 0);
const _headWorldPos = new THREE.Vector3();
const _bubbleProj = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _worldEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _chestInvMat = new THREE.Matrix4();
const _targetLocal = new THREE.Vector3();
const _uDir = new THREE.Vector3();
const _fDir = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();
const _xAxis = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _qUpperIK = new THREE.Quaternion();
const _qUpperInv = new THREE.Quaternion();
const _qForearmIK = new THREE.Quaternion();
const _qPoseUpper = new THREE.Quaternion();
const _qPoseForearm = new THREE.Quaternion();
const _qTargetUpper = new THREE.Quaternion();
const _qTargetForearm = new THREE.Quaternion();
const _poseEuler = new THREE.Euler();

const FINGER_X_OFFSETS: readonly number[] = [-0.022, -0.007, 0.007, 0.022];

interface ArmReachState {
  active: boolean;
  worldTarget: THREE.Vector3;
  speed: number;
  weight: number;
}

/**
 * Reusable procedural, fully-rigged stylized human (~1.70m tall, < 40 meshes).
 * Features hierarchical joints (`hips > spine > chest > neck > head`,
 * `chest > shoulder > upperArm > forearm > hand`, `hips > thigh > shin > foot`),
 * analytical 2-bone arm IK, clamped head/eye look-at, speed-matched walk cycle,
 * natural breathing/weight-shift/blinking idle, and imperative ref API.
 */
export const Human = memo(
  forwardRef<HumanHandle, HumanProps>(function Human(
    {
      position = [0, 0, 0],
      rotationY = 0,
      skinTone = INDIAN_SKIN_TONES.goldenAlmond,
      hairStyle = 'short',
      hairColor = '#1E1916',
      beard = false,
      heightScale = 1,
      uniform,
      accessories,
      timeOffset,
      castShadows = false,
      suppressSpeech = false,
    },
    ref,
  ) {
    const { camera, size } = useThree();
    // Stable random per-instance time offset so no two characters move in sync
    const phaseOffsetRef = useRef<number>(
      timeOffset !== undefined ? timeOffset : Math.random() * 40,
    );

    // Joint hierarchy refs (all per-frame animation writes strictly to refs, NEVER React state)
    const rootRef = useRef<THREE.Group>(null);
    const hipsRef = useRef<THREE.Group>(null);
    const spineRef = useRef<THREE.Group>(null);
    const chestRef = useRef<THREE.Group>(null);
    const neckRef = useRef<THREE.Group>(null);
    const headRef = useRef<THREE.Group>(null);
    const leftEyeRef = useRef<THREE.Mesh>(null);
    const rightEyeRef = useRef<THREE.Mesh>(null);

    const leftUpperArmRef = useRef<THREE.Group>(null);
    const leftForearmRef = useRef<THREE.Group>(null);
    const rightUpperArmRef = useRef<THREE.Group>(null);
    const rightForearmRef = useRef<THREE.Group>(null);

    const leftThighRef = useRef<THREE.Group>(null);
    const leftShinRef = useRef<THREE.Group>(null);
    const leftFootRef = useRef<THREE.Group>(null);
    const rightThighRef = useRef<THREE.Group>(null);
    const rightShinRef = useRef<THREE.Group>(null);
    const rightFootRef = useRef<THREE.Group>(null);

    // Imperative DOM element ref for the head-anchored speech bubble (zero secondary React roots, zero per-frame re-renders)
    const speechWrapRef = useRef<HTMLDivElement | null>(null);
    const speechTextRef = useRef<HTMLSpanElement | null>(null);

    // Mutable animation state stored strictly in refs
    const poseRef = useRef<HumanPose>('idle');
    const lookTargetRef = useRef<{ active: boolean; point: THREE.Vector3 }>({
      active: false,
      point: new THREE.Vector3(),
    });
    const armReachRef = useRef<{ left: ArmReachState; right: ArmReachState }>({
      left: { active: false, worldTarget: new THREE.Vector3(), speed: 10, weight: 0 },
      right: { active: false, worldTarget: new THREE.Vector3(), speed: 10, weight: 0 },
    });
    const locomotionTargetSpeedRef = useRef(0);
    const locomotionCurrentSpeedRef = useRef(0);
    const walkPhaseRef = useRef(0);

    const headYawRef = useRef(0);
    const headPitchRef = useRef(0);
    const eyeYawRef = useRef(0);
    const eyePitchRef = useRef(0);

    // Randomized 2-6s blink state
    const blinkStateRef = useRef({
      nextBlinkIn: 2 + Math.random() * 3.5,
      blinkProgress: -1,
    });

    // Speech bubble timer state
    const speechStateRef = useRef<{ visible: boolean; hideAtMs: number; text: string }>({
      visible: false,
      hideAtMs: 0,
      text: '',
    });

    // Shared ref-counted geometries (cleaned up when last Human unmounts)
    const geos = useMemo(() => acquireSharedHumanGeometries(), []);
    useEffect(() => {
      return () => {
        releaseSharedHumanGeometries();
      };
    }, []);

    // Per-character materials & readable name badge CanvasTexture (disposed cleanly on unmount)
    const shirtColor = uniform?.shirtColor ?? '#F4F2EC';
    const apronColor = uniform?.apronColor ?? BRAND.primaryColor;
    const accentColor = uniform?.accentColor ?? BRAND.accentColor;
    const trouserColor = uniform?.trouserColor ?? '#242F3B';
    const shoeColor = uniform?.shoeColor ?? '#1B1F24';
    const badgeName = accessories?.nameBadge;

    const materials = useMemo(() => {
      const skin = new THREE.MeshStandardMaterial({ color: skinTone, roughness: 0.66, metalness: 0.02 });
      const hair = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.86, metalness: 0.04 });
      const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.8, metalness: 0.03 });
      const apron = new THREE.MeshStandardMaterial({ color: apronColor, roughness: 0.72, metalness: 0.05 });
      const accent = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.42, metalness: 0.18 });
      const trouser = new THREE.MeshStandardMaterial({ color: trouserColor, roughness: 0.86, metalness: 0.03 });
      const shoe = new THREE.MeshStandardMaterial({ color: shoeColor, roughness: 0.55, metalness: 0.1 });
      const mouth = new THREE.MeshStandardMaterial({ color: '#8C4E44', roughness: 0.75 });
      const eye = new THREE.MeshStandardMaterial({
        map: geos.eyeTexture,
        roughness: 0.25,
        metalness: 0.05,
      });
      const badgeTex = badgeName ? createNameBadgeTexture(badgeName) : null;
      const badge = badgeTex
        ? new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.35, metalness: 0.12 })
        : null;

      return { skin, hair, shirt, apron, accent, trouser, shoe, mouth, eye, badge, badgeTex };
    }, [skinTone, hairColor, shirtColor, apronColor, accentColor, trouserColor, shoeColor, badgeName, geos.eyeTexture]);

    useEffect(() => {
      return () => {
        materials.skin.dispose();
        materials.hair.dispose();
        materials.shirt.dispose();
        materials.apron.dispose();
        materials.accent.dispose();
        materials.trouser.dispose();
        materials.shoe.dispose();
        materials.mouth.dispose();
        materials.eye.dispose();
        materials.badge?.dispose();
        materials.badgeTex?.dispose();
      };
    }, [materials]);

    // Imperative animation API exposed via ref
    useImperativeHandle(
      ref,
      () => ({
        setPose(pose) {
          poseRef.current = pose;
        },
        lookAt(worldPoint) {
          if (!worldPoint) {
            lookTargetRef.current.active = false;
            return;
          }
          lookTargetRef.current.active = true;
          if (worldPoint instanceof THREE.Vector3) {
            lookTargetRef.current.point.copy(worldPoint);
          } else {
            lookTargetRef.current.point.set(worldPoint[0], worldPoint[1], worldPoint[2]);
          }
        },
        reachHand(side, worldPoint, speed = 10) {
          const slot = armReachRef.current[side];
          if (!worldPoint) {
            slot.active = false;
            slot.speed = Math.max(2, speed);
            return;
          }
          slot.active = true;
          slot.speed = Math.max(2, speed);
          if (worldPoint instanceof THREE.Vector3) {
            slot.worldTarget.copy(worldPoint);
          } else {
            slot.worldTarget.set(worldPoint[0], worldPoint[1], worldPoint[2]);
          }
        },
        setLocomotion(speed) {
          locomotionTargetSpeedRef.current = Math.max(0, speed);
        },
        speak(text, ms = 2600) {
          if (!text) {
            speechStateRef.current.visible = false;
            speechStateRef.current.text = '';
            if (speechWrapRef.current) {
              speechWrapRef.current.style.opacity = '0';
            }
            return;
          }
          speechStateRef.current.visible = true;
          speechStateRef.current.text = text;
          speechStateRef.current.hideAtMs = performance.now() + Math.max(400, ms);
          if (speechTextRef.current) {
            speechTextRef.current.textContent = text;
          }
        },
      }),
      [suppressSpeech],
    );

    // Mount a lightweight head-anchored HTML speech bubble directly on document.body
    // (avoids React 19 nested-root warnings from drei <Html> and clamps away from POS UI).
    useEffect(() => {
      const bubble = document.createElement('div');
      bubble.dataset.testid = 'cashier-speech-bubble';
      bubble.style.position = 'fixed';
      bubble.style.left = '0px';
      bubble.style.top = '0px';
      bubble.style.zIndex = '24';
      bubble.style.pointerEvents = 'none';
      bubble.style.opacity = '0';
      bubble.style.transition = 'opacity 180ms ease-out';
      bubble.style.backgroundColor = 'rgba(250, 247, 240, 0.97)';
      bubble.style.color = '#172026';
      bubble.style.border = `2px solid ${BRAND.primaryColor}`;
      bubble.style.borderRadius = '10px';
      bubble.style.padding = '7px 13px';
      bubble.style.fontSize = '13px';
      bubble.style.fontWeight = '700';
      bubble.style.lineHeight = '1.3';
      bubble.style.maxWidth = '240px';
      bubble.style.textAlign = 'center';
      bubble.style.whiteSpace = 'normal';
      bubble.style.boxShadow = '0 6px 18px rgba(15, 23, 30, 0.24)';
      bubble.style.willChange = 'transform, opacity';

      const textSpan = document.createElement('span');
      bubble.appendChild(textSpan);

      // Subtle downward speech-bubble caret pointing at cashier's head
      const caret = document.createElement('div');
      caret.style.position = 'absolute';
      caret.style.left = '50%';
      caret.style.bottom = '-7px';
      caret.style.width = '11px';
      caret.style.height = '11px';
      caret.style.backgroundColor = 'rgba(250, 247, 240, 0.97)';
      caret.style.borderRight = `2px solid ${BRAND.primaryColor}`;
      caret.style.borderBottom = `2px solid ${BRAND.primaryColor}`;
      caret.style.transform = 'translateX(-50%) rotate(45deg)';
      bubble.appendChild(caret);

      document.body.appendChild(bubble);

      speechWrapRef.current = bubble;
      speechTextRef.current = textSpan;

      return () => {
        bubble.remove();
        speechWrapRef.current = null;
        speechTextRef.current = null;
      };
    }, []);

    // Hide speech bubble immediately if suppressSpeech flips true (e.g. Receipt modal opens)
    useEffect(() => {
      if (suppressSpeech && speechWrapRef.current) {
        speechWrapRef.current.style.opacity = '0';
      }
    }, [suppressSpeech]);

    // 60fps procedural animation loop — strictly ref-driven, zero per-frame allocations
    useFrame((state, rawDelta) => {
      const dt = Math.min(rawDelta, 0.05);
      const t = state.clock.elapsedTime + phaseOffsetRef.current;

      // 1. Speech bubble 3D-to-2D head projection + auto-hide + POS UI overlap guard
      const bubbleEl = speechWrapRef.current;
      if (bubbleEl) {
        if (speechStateRef.current.visible) {
          if (suppressSpeech || performance.now() >= speechStateRef.current.hideAtMs) {
            speechStateRef.current.visible = false;
            bubbleEl.style.opacity = '0';
          } else if (headRef.current) {
            headRef.current.getWorldPosition(_bubbleProj);
            _bubbleProj.y += 0.28 * heightScale;
            _bubbleProj.project(camera);
            // Hide if behind camera or off-frustum
            if (_bubbleProj.z > 1 || _bubbleProj.z < -1) {
              bubbleEl.style.opacity = '0';
            } else {
              const rawX = (_bubbleProj.x * 0.5 + 0.5) * size.width;
              const rawY = (-_bubbleProj.y * 0.5 + 0.5) * size.height;
              const inPosCheckout = useGameStore.getState().screen === 'checkout';
              // Strictly keep clear of right-side 550px POS terminal when checkout panel is open
              const safeMaxX =
                inPosCheckout && size.width >= 1024 ? size.width - 585 : size.width - 135;
              const clampedX = clamp(rawX, 135, Math.max(135, safeMaxX));
              const clampedY = clamp(rawY, 64, size.height - 72);
              bubbleEl.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translate(-50%, -100%)`;
              bubbleEl.style.opacity = '1';
            }
          }
        } else if (bubbleEl.style.opacity !== '0') {
          bubbleEl.style.opacity = '0';
        }
      }

      // 2. Smooth locomotion speed damping + speed-matched walk cycle
      locomotionCurrentSpeedRef.current = THREE.MathUtils.damp(
        locomotionCurrentSpeedRef.current,
        locomotionTargetSpeedRef.current,
        8,
        dt,
      );
      const walk = computeWalkCycle(
        walkPhaseRef.current,
        locomotionCurrentSpeedRef.current,
        dt,
        heightScale,
      );
      walkPhaseRef.current = walk.nextPhase;
      const idleWeight = 1 - walk.blend;

      // 3. Idle breathing + subtle weight shifting between feet
      const breath = Math.sin(t * 1.55);
      const shift = Math.sin(t * 0.58) * idleWeight;
      const pose = poseRef.current;

      if (hipsRef.current) {
        hipsRef.current.position.x = THREE.MathUtils.damp(
          hipsRef.current.position.x,
          shift * 0.018 + walk.hipSwayX,
          7,
          dt,
        );
        hipsRef.current.position.y = THREE.MathUtils.damp(
          hipsRef.current.position.y,
          0.88 - Math.abs(shift) * 0.005 + walk.hipBobY,
          9,
          dt,
        );
        hipsRef.current.rotation.z = THREE.MathUtils.damp(
          hipsRef.current.rotation.z,
          -shift * 0.028,
          7,
          dt,
        );
      }

      if (spineRef.current) {
        const targetSpinePitch =
          (pose === 'scan' ? 0.07 : pose === 'handout' ? 0.08 : 0.01) + breath * 0.012;
        const targetSpineYaw =
          walk.torsoCounterYaw +
          (pose === 'point' ? -0.14 : pose === 'wave' || pose === 'farewell' ? 0.06 : 0) +
          Math.sin(t * 0.37) * 0.025 * idleWeight;
        spineRef.current.rotation.x = THREE.MathUtils.damp(
          spineRef.current.rotation.x,
          targetSpinePitch,
          6,
          dt,
        );
        spineRef.current.rotation.y = THREE.MathUtils.damp(
          spineRef.current.rotation.y,
          targetSpineYaw,
          6,
          dt,
        );
      }

      if (chestRef.current) {
        // Gentle ribcage expansion during breathing
        chestRef.current.scale.set(
          1 + breath * 0.01,
          1 + breath * 0.014,
          1 + breath * 0.018,
        );
        chestRef.current.rotation.x = THREE.MathUtils.damp(
          chestRef.current.rotation.x,
          breath * 0.018,
          6,
          dt,
        );
      }

      // 4. Legs & feet: smooth blend between grounded idle weight-shift and walk cycle
      const idleKneeL = Math.max(0, -shift) * 0.05;
      const idleKneeR = Math.max(0, shift) * 0.05;
      if (leftThighRef.current && rightThighRef.current) {
        leftThighRef.current.rotation.x = THREE.MathUtils.damp(
          leftThighRef.current.rotation.x,
          walk.thighLeftX - idleKneeL * 0.5,
          12,
          dt,
        );
        rightThighRef.current.rotation.x = THREE.MathUtils.damp(
          rightThighRef.current.rotation.x,
          walk.thighRightX - idleKneeR * 0.5,
          12,
          dt,
        );
      }
      if (leftShinRef.current && rightShinRef.current) {
        leftShinRef.current.rotation.x = THREE.MathUtils.damp(
          leftShinRef.current.rotation.x,
          walk.shinLeftX + idleKneeL,
          12,
          dt,
        );
        rightShinRef.current.rotation.x = THREE.MathUtils.damp(
          rightShinRef.current.rotation.x,
          walk.shinRightX + idleKneeR,
          12,
          dt,
        );
      }
      if (leftFootRef.current && rightFootRef.current) {
        leftFootRef.current.rotation.x = THREE.MathUtils.damp(
          leftFootRef.current.rotation.x,
          walk.footLeftX - idleKneeL * 0.5,
          12,
          dt,
        );
        rightFootRef.current.rotation.x = THREE.MathUtils.damp(
          rightFootRef.current.rotation.x,
          walk.footRightX - idleKneeR * 0.5,
          12,
          dt,
        );
      }

      // 5. Head & eyes clamped look-at + micro-movements & occasional glance around
      let desiredHeadYaw =
        Math.sin(t * 0.42) * 0.16 + Math.sin(t * 1.13) * 0.035;
      let desiredHeadPitch = Math.sin(t * 0.67) * 0.04;
      let desiredEyeYaw = Math.sin(t * 0.91) * 0.06;
      let desiredEyePitch = 0;

      if (lookTargetRef.current.active && headRef.current && rootRef.current) {
        headRef.current.getWorldPosition(_headWorldPos);
        rootRef.current.getWorldQuaternion(_worldQuat);
        _worldEuler.setFromQuaternion(_worldQuat, 'YXZ');
        const look = computeClampedLookAngles(
          _headWorldPos,
          _worldEuler.y,
          lookTargetRef.current.point,
        );
        desiredHeadYaw = look.headYaw + Math.sin(t * 1.3) * 0.02;
        desiredHeadPitch = look.headPitch + Math.sin(t * 0.9) * 0.015;
        desiredEyeYaw = look.eyeYaw;
        desiredEyePitch = look.eyePitch;
      }

      headYawRef.current = THREE.MathUtils.damp(headYawRef.current, desiredHeadYaw, 7.5, dt);
      headPitchRef.current = THREE.MathUtils.damp(headPitchRef.current, desiredHeadPitch, 7.5, dt);
      eyeYawRef.current = THREE.MathUtils.damp(eyeYawRef.current, desiredEyeYaw, 12, dt);
      eyePitchRef.current = THREE.MathUtils.damp(eyePitchRef.current, desiredEyePitch, 12, dt);

      if (neckRef.current && headRef.current) {
        neckRef.current.rotation.y = headYawRef.current * 0.38;
        neckRef.current.rotation.x = headPitchRef.current * 0.35;
        headRef.current.rotation.y = headYawRef.current * 0.62;
        headRef.current.rotation.x = headPitchRef.current * 0.65;
      }

      // 6. Randomized blinking every 2-6s + subtle iris shift
      const blink = blinkStateRef.current;
      let eyeScaleY = 1;
      if (blink.blinkProgress >= 0) {
        blink.blinkProgress += dt / 0.14;
        if (blink.blinkProgress >= 1) {
          blink.blinkProgress = -1;
          blink.nextBlinkIn = 2 + Math.random() * 4;
        } else {
          // Smooth close -> open bell curve
          const closed = Math.sin(blink.blinkProgress * Math.PI);
          eyeScaleY = 1 - closed * 0.92;
        }
      } else {
        blink.nextBlinkIn -= dt;
        if (blink.nextBlinkIn <= 0) {
          blink.blinkProgress = 0;
        }
      }

      if (leftEyeRef.current && rightEyeRef.current) {
        leftEyeRef.current.scale.y = eyeScaleY;
        rightEyeRef.current.scale.y = eyeScaleY;
        leftEyeRef.current.position.x = 0.047 + clamp(eyeYawRef.current, -0.3, 0.3) * 0.011;
        rightEyeRef.current.position.x = -0.047 + clamp(eyeYawRef.current, -0.3, 0.3) * 0.011;
        const eyeY = 0.014 - clamp(eyePitchRef.current, -0.25, 0.25) * 0.008;
        leftEyeRef.current.position.y = eyeY;
        rightEyeRef.current.position.y = eyeY;
      }

      // 7. Arms: blend pose/walk base orientation smoothly with analytical 2-bone IK targets
      if (chestRef.current) {
        chestRef.current.updateWorldMatrix(true, false);
        _chestInvMat.copy(chestRef.current.matrixWorld).invert();

        const updateArm = (
          side: ArmSide,
          upperGrp: THREE.Group | null,
          forearmGrp: THREE.Group | null,
          shoulderLocalX: number,
          walkArmX: number,
        ) => {
          if (!upperGrp || !forearmGrp) return;
          const reach = armReachRef.current[side];
          const sideSign = side === 'left' ? 1 : -1;

          // Base pose Euler angles (local -Y hangs down; negative X swings arm forward +Z)
          let baseUpperX = -0.1 + walkArmX;
          let baseUpperZ = sideSign * 0.1;
          let baseForearmX = -0.22;
          let baseForearmZ = 0;

          if (pose === 'wave' && side === 'right') {
            baseUpperX = -1.75;
            baseUpperZ = -0.58 + Math.sin(t * 7.5) * 0.12;
            baseForearmX = -0.55;
            baseForearmZ = -0.32 + Math.sin(t * 7.5 - 0.35) * 0.38;
          } else if (pose === 'farewell' && side === 'right') {
            baseUpperX = -1.65;
            baseUpperZ = -0.52 + Math.sin(t * 6.2) * 0.1;
            baseForearmX = -0.5;
            baseForearmZ = -0.28 + Math.sin(t * 6.2 - 0.3) * 0.34;
          } else if (pose === 'scan') {
            baseUpperX = -0.42;
            baseUpperZ = sideSign * 0.14;
            baseForearmX = -0.78;
          } else if (pose === 'point' && side === 'right') {
            baseUpperX = -0.82;
            baseUpperZ = -0.18;
            baseForearmX = -0.45;
          } else if (pose === 'handout' && side === 'right') {
            baseUpperX = -1.02;
            baseUpperZ = -0.08;
            baseForearmX = -0.26;
          }

          _poseEuler.set(baseUpperX, 0, baseUpperZ, 'XYZ');
          _qPoseUpper.setFromEuler(_poseEuler);
          _poseEuler.set(baseForearmX, 0, baseForearmZ, 'XYZ');
          _qPoseForearm.setFromEuler(_poseEuler);

          // Smoothly ramp IK blend weight so entering/exiting reach never snaps
          reach.weight = THREE.MathUtils.damp(
            reach.weight,
            reach.active ? 1 : 0,
            reach.active ? reach.speed : 7.5,
            dt,
          );

          if (reach.weight > 0.002) {
            _targetLocal.copy(reach.worldTarget).applyMatrix4(_chestInvMat);
            const ik = solveTwoBoneArmIK(
              { x: shoulderLocalX, y: 0.2, z: 0 },
              { x: _targetLocal.x, y: _targetLocal.y, z: _targetLocal.z },
              side,
              UPPER_ARM_LENGTH,
              FOREARM_LENGTH,
            );

            // Build orthonormal upper-arm basis where local -Y points from shoulder to elbow
            _uDir
              .set(ik.elbow.x - shoulderLocalX, ik.elbow.y - 0.2, ik.elbow.z)
              .normalize();
            _fDir
              .set(ik.wrist.x - ik.elbow.x, ik.wrist.y - ik.elbow.y, ik.wrist.z - ik.elbow.z)
              .normalize();

            _yAxis.copy(_uDir).negate();
            // Align upper-arm +Z toward the forearm bend direction (with +Z fallback)
            _zAxis.copy(_fDir).addScaledVector(_yAxis, -_fDir.dot(_yAxis));
            if (_zAxis.lengthSq() < 1e-4) {
              _zAxis.set(0, 0, 1).addScaledVector(_yAxis, -_yAxis.z);
            }
            if (_zAxis.lengthSq() < 1e-4) {
              _zAxis.set(sideSign, 0, 0);
            }
            _zAxis.normalize();
            _xAxis.crossVectors(_yAxis, _zAxis).normalize();
            _zAxis.crossVectors(_xAxis, _yAxis).normalize();

            _basisMat.makeBasis(_xAxis, _yAxis, _zAxis);
            _qUpperIK.setFromRotationMatrix(_basisMat);

            // Forearm local direction inside upper-arm frame
            _qUpperInv.copy(_qUpperIK).invert();
            _fDir.applyQuaternion(_qUpperInv).normalize();
            _qForearmIK.setFromUnitVectors(_downAxis, _fDir);

            _qTargetUpper.copy(_qPoseUpper).slerp(_qUpperIK, reach.weight);
            _qTargetForearm.copy(_qPoseForearm).slerp(_qForearmIK, reach.weight);
          } else {
            _qTargetUpper.copy(_qPoseUpper);
            _qTargetForearm.copy(_qPoseForearm);
          }

          const slerpAlpha = 1 - Math.exp(-Math.max(7, reach.speed) * dt);
          upperGrp.quaternion.slerp(_qTargetUpper, slerpAlpha);
          forearmGrp.quaternion.slerp(_qTargetForearm, slerpAlpha);
        };

        updateArm('left', leftUpperArmRef.current, leftForearmRef.current, 0.21, walk.armLeftX);
        updateArm('right', rightUpperArmRef.current, rightForearmRef.current, -0.21, walk.armRightX);
      }
    });

    const showApron = accessories?.apron !== false;
    const showCap = Boolean(accessories?.cap);
    const showLanyard = Boolean(accessories?.lanyard);

    return (
      <group
        ref={rootRef}
        position={[position[0], position[1], position[2]]}
        rotation={[0, rotationY, 0]}
        scale={[heightScale, heightScale, heightScale]}
      >
        {/* Root Pelvis / Hips Joint (y = 0.88m) */}
        <group ref={hipsRef} position={[0, 0.88, 0]}>
          <mesh geometry={geos.hips} material={materials.trouser} castShadow={castShadows} />

          {/* Spine > Chest > Neck > Head + Arms */}
          <group ref={spineRef} position={[0, 0.08, 0]}>
            <group ref={chestRef} position={[0, 0.2, 0]}>
              {/* Shirt Torso */}
              <mesh
                position={[0, 0.06, 0]}
                geometry={geos.chest}
                material={materials.shirt}
                castShadow={castShadows}
              />

              {/* Branded Retail Apron */}
              {showApron && (
                <mesh
                  position={[0, -0.09, 0.115]}
                  geometry={geos.apron}
                  material={materials.apron}
                  castShadow={castShadows}
                />
              )}

              {/* Readable Staff Name Badge */}
              {materials.badge && (
                <mesh
                  position={[0.095, 0.13, 0.134]}
                  geometry={geos.nameBadge}
                  material={materials.badge}
                />
              )}

              {/* Optional Staff Lanyard */}
              {showLanyard && (
                <mesh
                  position={[0, 0.17, 0.065]}
                  rotation={[0.92, 0, Math.PI]}
                  geometry={geos.lanyard}
                  material={materials.accent}
                />
              )}

              {/* Neck > Head Hierarchy */}
              <group ref={neckRef} position={[0, 0.25, 0]}>
                <mesh
                  position={[0, 0.04, 0]}
                  geometry={geos.neck}
                  material={materials.skin}
                />

                <group ref={headRef} position={[0, 0.19, 0]}>
                  {/* Cranium */}
                  <mesh
                    scale={[0.96, 1.06, 0.98]}
                    geometry={geos.head}
                    material={materials.skin}
                    castShadow={castShadows}
                  />

                  {/* Ears */}
                  <mesh
                    position={[0.122, -0.005, -0.008]}
                    scale={[0.6, 1.15, 0.85]}
                    geometry={geos.ear}
                    material={materials.skin}
                  />
                  <mesh
                    position={[-0.122, -0.005, -0.008]}
                    scale={[0.6, 1.15, 0.85]}
                    geometry={geos.ear}
                    material={materials.skin}
                  />

                  {/* Facial Features: Eyes (with blink), Eyebrows, Nose, Friendly Smile */}
                  <mesh
                    ref={leftEyeRef}
                    position={[0.047, 0.014, 0.123]}
                    geometry={geos.eye}
                    material={materials.eye}
                  />
                  <mesh
                    ref={rightEyeRef}
                    position={[-0.047, 0.014, 0.123]}
                    geometry={geos.eye}
                    material={materials.eye}
                  />
                  <mesh
                    position={[0.047, 0.04, 0.121]}
                    rotation={[0, 0, -0.06]}
                    geometry={geos.eyebrow}
                    material={materials.hair}
                  />
                  <mesh
                    position={[-0.047, 0.04, 0.121]}
                    rotation={[0, 0, 0.06]}
                    geometry={geos.eyebrow}
                    material={materials.hair}
                  />
                  <mesh
                    position={[0, -0.012, 0.126]}
                    rotation={[0.35, 0, 0]}
                    geometry={geos.nose}
                    material={materials.skin}
                  />
                  <mesh
                    position={[0, -0.046, 0.118]}
                    rotation={[0, 0, Math.PI * 1.075]}
                    geometry={geos.mouth}
                    material={materials.mouth}
                  />

                  {/* Optional Beard */}
                  {beard && (
                    <mesh
                      position={[0, -0.014, 0.008]}
                      scale={[0.97, 1.02, 1.02]}
                      geometry={geos.beard}
                      material={materials.hair}
                    />
                  )}

                  {/* Hair Styles (4 distinct procedural styles) */}
                  <mesh
                    position={[0, 0.022, -0.012]}
                    scale={[1.0, 1.02, 1.02]}
                    geometry={geos.hairCap}
                    material={materials.hair}
                  />
                  {hairStyle === 'side-parted' && (
                    <mesh
                      position={[0.032, 0.115, 0.038]}
                      rotation={[0.18, 0.12, -0.22]}
                      geometry={geos.hairSidePart}
                      material={materials.hair}
                    />
                  )}
                  {hairStyle === 'bun' && (
                    <mesh
                      position={[0, 0.055, -0.145]}
                      geometry={geos.hairBun}
                      material={materials.hair}
                    />
                  )}
                  {hairStyle === 'bob' && (
                    <mesh
                      position={[0, -0.018, -0.015]}
                      geometry={geos.hairBobBack}
                      material={materials.hair}
                    />
                  )}

                  {/* Optional Branded Store Cap */}
                  {showCap && (
                    <group position={[0, 0.038, 0]}>
                      <mesh geometry={geos.capCrown} material={materials.apron} />
                      <mesh
                        position={[0, 0.005, 0.068]}
                        rotation={[0.14, 0, 0]}
                        geometry={geos.capVisor}
                        material={materials.accent}
                      />
                    </group>
                  )}
                </group>
              </group>

              {/* Left Shoulder > UpperArm > Forearm > Hand (palm + 4 fingers + thumb) */}
              <group position={[0.21, 0.2, 0]}>
                <group ref={leftUpperArmRef}>
                  <mesh
                    position={[0, -UPPER_ARM_LENGTH * 0.5, 0]}
                    geometry={geos.upperArm}
                    material={materials.shirt}
                    castShadow={castShadows}
                  />
                  <group ref={leftForearmRef} position={[0, -UPPER_ARM_LENGTH, 0]}>
                    <mesh
                      position={[0, -FOREARM_LENGTH * 0.5, 0]}
                      geometry={geos.forearm}
                      material={materials.skin}
                      castShadow={castShadows}
                    />
                    <group position={[0, -FOREARM_LENGTH, 0]}>
                      <mesh position={[0, -0.032, 0]} geometry={geos.palm} material={materials.skin} />
                      {FINGER_X_OFFSETS.map((fx, idx) => (
                        <mesh
                          key={`lf-${idx}`}
                          position={[fx, -0.076, 0.004]}
                          rotation={[0.16, 0, 0]}
                          geometry={geos.finger}
                          material={materials.skin}
                        />
                      ))}
                      <mesh
                        position={[-0.036, -0.038, 0.012]}
                        rotation={[0.2, 0, 0.45]}
                        geometry={geos.thumb}
                        material={materials.skin}
                      />
                    </group>
                  </group>
                </group>
              </group>

              {/* Right Shoulder > UpperArm > Forearm > Hand (palm + 4 fingers + thumb) */}
              <group position={[-0.21, 0.2, 0]}>
                <group ref={rightUpperArmRef}>
                  <mesh
                    position={[0, -UPPER_ARM_LENGTH * 0.5, 0]}
                    geometry={geos.upperArm}
                    material={materials.shirt}
                    castShadow={castShadows}
                  />
                  <group ref={rightForearmRef} position={[0, -UPPER_ARM_LENGTH, 0]}>
                    <mesh
                      position={[0, -FOREARM_LENGTH * 0.5, 0]}
                      geometry={geos.forearm}
                      material={materials.skin}
                      castShadow={castShadows}
                    />
                    <group position={[0, -FOREARM_LENGTH, 0]}>
                      <mesh position={[0, -0.032, 0]} geometry={geos.palm} material={materials.skin} />
                      {FINGER_X_OFFSETS.map((fx, idx) => (
                        <mesh
                          key={`rf-${idx}`}
                          position={[fx, -0.076, 0.004]}
                          rotation={[0.16, 0, 0]}
                          geometry={geos.finger}
                          material={materials.skin}
                        />
                      ))}
                      <mesh
                        position={[0.036, -0.038, 0.012]}
                        rotation={[0.2, 0, -0.45]}
                        geometry={geos.thumb}
                        material={materials.skin}
                      />
                    </group>
                  </group>
                </group>
              </group>
            </group>
          </group>

          {/* Left Leg: Thigh > Shin > Foot */}
          <group ref={leftThighRef} position={[0.1, -0.03, 0]}>
            <mesh
              position={[0, -0.21, 0]}
              geometry={geos.thigh}
              material={materials.trouser}
              castShadow={castShadows}
            />
            <group ref={leftShinRef} position={[0, -0.42, 0]}>
              <mesh
                position={[0, -0.2, 0]}
                geometry={geos.shin}
                material={materials.trouser}
                castShadow={castShadows}
              />
              <group ref={leftFootRef} position={[0, -0.4, 0]}>
                <mesh
                  position={[0, -0.002, 0.042]}
                  geometry={geos.foot}
                  material={materials.shoe}
                  castShadow={castShadows}
                />
              </group>
            </group>
          </group>

          {/* Right Leg: Thigh > Shin > Foot */}
          <group ref={rightThighRef} position={[-0.1, -0.03, 0]}>
            <mesh
              position={[0, -0.21, 0]}
              geometry={geos.thigh}
              material={materials.trouser}
              castShadow={castShadows}
            />
            <group ref={rightShinRef} position={[0, -0.42, 0]}>
              <mesh
                position={[0, -0.2, 0]}
                geometry={geos.shin}
                material={materials.trouser}
                castShadow={castShadows}
              />
              <group ref={rightFootRef} position={[0, -0.4, 0]}>
                <mesh
                  position={[0, -0.002, 0.042]}
                  geometry={geos.foot}
                  material={materials.shoe}
                  castShadow={castShadows}
                />
              </group>
            </group>
          </group>
        </group>
      </group>
    );
  }),
);
