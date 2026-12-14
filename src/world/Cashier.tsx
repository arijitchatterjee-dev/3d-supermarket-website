import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { BRAND } from '../config/brand';
import { useGameStore } from '../store/gameStore';
import { createSoftShadowTexture } from '../utils/textures';

interface CashierNPCProps {
  readonly position: readonly [number, number, number];
  readonly rotationY: number;
  readonly skinColor: string;
  readonly hairColor: string;
  readonly phaseOffset: number;
  readonly isActiveCheckoutLane?: boolean;
}

/**
 * Stylized low-poly composite Cashier NPC (10+ parts: legs, torso, branded apron,
 * articulated arms, neck, head, hair cap, eyes). Animates a friendly idle loop,
 * and on the active POS checkout lane swipes items across the barcode scanner on each beep.
 *
 * AUDIT FIXES:
 * - Wrapped in React.memo to prevent unnecessary re-renders.
 * - Uses a soft radial contact shadow texture disposed cleanly on unmount.
 */
export const CashierNPC = memo(function CashierNPC({
  position,
  rotationY,
  skinColor,
  hairColor,
  phaseOffset,
  isActiveCheckoutLane = false,
}: CashierNPCProps) {
  const upperBodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Mesh>(null);

  const softCircleShadowTex = useMemo(() => createSoftShadowTexture('circle'), []);

  useEffect(() => {
    return () => {
      softCircleShadowTex.dispose();
    };
  }, [softCircleShadowTex]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phaseOffset;
    const state = useGameStore.getState();
    const isScanning =
      isActiveCheckoutLane &&
      state.screen === 'checkout' &&
      state.checkoutPhase === 'scanning';

    if (upperBodyRef.current) {
      upperBodyRef.current.position.y = 0.86 + Math.sin(t * 2.1) * 0.008;
    }

    if (headRef.current) {
      if (isActiveCheckoutLane && state.screen === 'checkout') {
        headRef.current.rotation.y = Math.sin(t * 1.4) * 0.1;
        headRef.current.rotation.x = isScanning ? 0.18 : 0.04;
      } else {
        headRef.current.rotation.y = Math.sin(t * 0.7) * 0.22;
        headRef.current.rotation.x = Math.sin(t * 1.1) * 0.04;
      }
    }

    // Active barcode scanning arm swipe synchronized with each scan pulse
    const sincePulse = (performance.now() - state.lastScanPulseAt) / 1000;
    const swipe =
      isActiveCheckoutLane && state.screen === 'checkout' && sincePulse >= 0 && sincePulse < 0.36
        ? Math.sin((sincePulse / 0.36) * Math.PI)
        : 0;

    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = 0.45 + swipe * 0.55;
      rightArmRef.current.rotation.z = -0.14 + swipe * 0.35;
    }
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = 0.45 + (isScanning ? 0.22 : 0);
    }
  });

  return (
    <group position={[position[0], position[1], position[2]]} rotation={[0, rotationY, 0]}>
      {/* Soft radial contact shadow at Y = 0.005 */}
      <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.72, 0.72]} />
        <meshBasicMaterial
          map={softCircleShadowTex}
          transparent
          opacity={0.75}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* Trousers / Legs */}
      <mesh position={[-0.1, 0.42, 0]}>
        <capsuleGeometry args={[0.075, 0.62, 6, 10]} />
        <meshStandardMaterial color="#27323F" roughness={0.84} />
      </mesh>
      <mesh position={[0.1, 0.42, 0]}>
        <capsuleGeometry args={[0.075, 0.62, 6, 10]} />
        <meshStandardMaterial color="#27323F" roughness={0.84} />
      </mesh>

      {/* Animated Upper Body */}
      <group ref={upperBodyRef} position={[0, 0.86, 0]}>
        <RoundedBox args={[0.42, 0.54, 0.24]} radius={0.07} position={[0, 0.26, 0]}>
          <meshStandardMaterial color="#F1F5F9" roughness={0.78} />
        </RoundedBox>
        <RoundedBox args={[0.36, 0.5, 0.05]} radius={0.02} position={[0, 0.2, 0.12]}>
          <meshStandardMaterial color={BRAND.primaryColor} roughness={0.7} />
        </RoundedBox>
        <mesh position={[0.09, 0.34, 0.15]}>
          <boxGeometry args={[0.1, 0.042, 0.012]} />
          <meshStandardMaterial color={BRAND.accentColor} roughness={0.35} metalness={0.22} />
        </mesh>

        <mesh ref={leftArmRef} position={[-0.27, 0.24, 0.08]} rotation={[0.45, 0, 0.14]}>
          <capsuleGeometry args={[0.055, 0.38, 6, 8]} />
          <meshStandardMaterial color={skinColor} roughness={0.68} />
        </mesh>
        <mesh ref={rightArmRef} position={[0.27, 0.24, 0.08]} rotation={[0.45, 0, -0.14]}>
          <capsuleGeometry args={[0.055, 0.38, 6, 8]} />
          <meshStandardMaterial color={skinColor} roughness={0.68} />
        </mesh>

        <mesh position={[0, 0.58, 0]}>
          <cylinderGeometry args={[0.055, 0.06, 0.1, 10]} />
          <meshStandardMaterial color={skinColor} roughness={0.68} />
        </mesh>
        <group ref={headRef} position={[0, 0.74, 0]}>
          <mesh>
            <sphereGeometry args={[0.145, 14, 14]} />
            <meshStandardMaterial color={skinColor} roughness={0.64} />
          </mesh>
          <mesh position={[0, 0.04, -0.015]} scale={[1.04, 0.9, 1.04]}>
            <sphereGeometry args={[0.142, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
            <meshStandardMaterial color={hairColor} roughness={0.86} />
          </mesh>
          <mesh position={[-0.048, 0.01, 0.132]}>
            <sphereGeometry args={[0.014, 8, 8]} />
            <meshStandardMaterial color="#18181B" roughness={0.2} />
          </mesh>
          <mesh position={[0.048, 0.01, 0.132]}>
            <sphereGeometry args={[0.014, 8, 8]} />
            <meshStandardMaterial color="#18181B" roughness={0.2} />
          </mesh>
        </group>
      </group>
    </group>
  );
});
