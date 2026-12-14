import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { BRAND } from '../config/brand';
import { CHECKOUT_ZONE } from '../game/collision';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import { createPosMonitorTexture, createSoftShadowTexture } from '../utils/textures';
import { CashierNPC } from './Cashier';

const POS_LANES: readonly { readonly lane: number; readonly x: number; readonly skin: string; readonly hair: string }[] = [
  { lane: 1, x: 4.25, skin: '#C68B59', hair: '#1E1A18' },
  { lane: 2, x: 8.05, skin: '#B57B4C', hair: '#251D19' },
  { lane: 3, x: 11.85, skin: '#D49A6A', hair: '#191614' },
];

/**
 * AUDIT FIX: Isolated child component for Lane 1 conveyor items so adding items
 * in the aisles NEVER re-renders the 3 static POS counters, monitors, or Cashiers.
 */
function Lane1ConveyorItems() {
  const screen = useGameStore((s) => s.screen);
  const scannedLineCount = useGameStore((s) => s.scannedLineCount);
  const cartItems = useCartStore((s) => s.items);
  const unitBoxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);

  useEffect(() => {
    return () => {
      unitBoxGeo.dispose();
    };
  }, [unitBoxGeo]);

  if ((screen !== 'checkout' && screen !== 'receipt') || cartItems.length === 0) {
    return null;
  }

  return (
    <group name="pos-conveyor-items">
      {cartItems.slice(0, 8).map((entry, itemIdx) => {
        const isScanned = itemIdx < scannedLineCount;
        const [w, h, d] = entry.product.dimensions;
        const zPos = isScanned
          ? 0.65 + (itemIdx % 4) * 0.25
          : -1.45 + (itemIdx - scannedLineCount) * 0.34;
        const xPos = isScanned ? -0.12 + Math.floor(itemIdx / 4) * 0.32 : -0.18;
        return (
          <group
            key={`belt-${entry.product.id}`}
            position={[xPos, 0.92 + h * 0.36, zPos]}
          >
            <mesh geometry={unitBoxGeo} scale={[w * 0.72, h * 0.72, d * 0.72]}>
              <meshStandardMaterial color={entry.product.primaryColor} roughness={0.42} />
            </mesh>
            <mesh geometry={unitBoxGeo} scale={[w * 0.75, h * 0.26, d * 0.75]}>
              <meshStandardMaterial color={entry.product.accentColor} roughness={0.32} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Renders 3 composite POS checkout counters near the front-right exit with
 * conveyor belts, isolated live Lane 1 conveyor items, flashing laser scanner,
 * touchscreen monitors, selective-bloom status beacons, glowing checkout zone, and Cashiers.
 */
export const POSCounterArea = memo(function POSCounterArea({
  castShadows,
}: {
  readonly castShadows: boolean;
}) {
  const glowMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lane1ScannerMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const monitorTextures = useMemo(
    () => POS_LANES.map((lane) => createPosMonitorTexture(lane.lane)),
    [],
  );
  const softRectShadowTex = useMemo(() => createSoftShadowTexture('rect'), []);

  useEffect(() => {
    return () => {
      monitorTextures.forEach((tex) => tex.dispose());
      softRectShadowTex.dispose();
    };
  }, [monitorTextures, softRectShadowTex]);

  useFrame(({ clock }) => {
    if (glowMatRef.current) {
      glowMatRef.current.emissiveIntensity = 0.9 + Math.sin(clock.elapsedTime * 2.4) * 0.28;
    }
    if (lane1ScannerMatRef.current) {
      const pulseAge = (performance.now() - useGameStore.getState().lastScanPulseAt) / 1000;
      if (pulseAge >= 0 && pulseAge < 0.24) {
        lane1ScannerMatRef.current.emissive.set('#10B981');
        lane1ScannerMatRef.current.emissiveIntensity = 2.4;
      } else {
        lane1ScannerMatRef.current.emissive.set('#EF4444');
        lane1ScannerMatRef.current.emissiveIntensity = 0.75;
      }
    }
  });

  const zoneWidth = CHECKOUT_ZONE.maxX - CHECKOUT_ZONE.minX;
  const zoneDepth = CHECKOUT_ZONE.maxZ - CHECKOUT_ZONE.minZ;
  const zoneCenterX = (CHECKOUT_ZONE.minX + CHECKOUT_ZONE.maxX) * 0.5;
  const zoneCenterZ = (CHECKOUT_ZONE.minZ + CHECKOUT_ZONE.maxZ) * 0.5;

  return (
    <group name="pos-checkout-area">
      {/* Glowing Checkout Floor Zone Decal (strictly stratified Y = 0.014) */}
      <group position={[zoneCenterX, 0.014, zoneCenterZ]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[zoneWidth, zoneDepth]} />
          <meshStandardMaterial
            color={BRAND.primaryColor}
            transparent
            opacity={0.1}
            roughness={0.5}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
        <mesh position={[0, 0.006, -zoneDepth * 0.5]}>
          <boxGeometry args={[zoneWidth, 0.012, 0.09]} />
          <meshStandardMaterial
            ref={glowMatRef}
            color={BRAND.primaryColor}
            emissive="#14B8A6"
            emissiveIntensity={1.1}
            toneMapped={false}
          />
        </mesh>
        <mesh position={[0, 0.006, zoneDepth * 0.5]}>
          <boxGeometry args={[zoneWidth, 0.012, 0.09]} />
          <meshStandardMaterial
            color={BRAND.primaryColor}
            emissive="#14B8A6"
            emissiveIntensity={1.0}
            toneMapped={false}
          />
        </mesh>
        <mesh position={[-zoneWidth * 0.5, 0.006, 0]}>
          <boxGeometry args={[0.09, 0.012, zoneDepth]} />
          <meshStandardMaterial
            color={BRAND.primaryColor}
            emissive="#14B8A6"
            emissiveIntensity={1.0}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* 3 Individual POS Checkout Counters + Cashiers */}
      {POS_LANES.map((config, idx) => (
        <group key={`pos-lane-${config.lane}`} position={[config.x, 0, 13.2]}>
          {/* Soft feathered ground contact shadow (Y = 0.004) */}
          <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[2.05, 4.55]} />
            <meshBasicMaterial
              map={softRectShadowTex}
              transparent
              opacity={0.78}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>

          {/* Main Counter Body (raised +0.004 above floor so bottom never Z-fights) */}
          <RoundedBox
            args={[1.24, 0.88, 3.7]}
            radius={0.05}
            position={[0, 0.444, 0]}
            castShadow={castShadows}
          >
            <meshStandardMaterial color="#2C353D" roughness={0.56} metalness={0.22} />
          </RoundedBox>
          <RoundedBox args={[0.08, 0.72, 3.5]} radius={0.02} position={[-0.62, 0.444, 0]}>
            <meshStandardMaterial color="#B58352" roughness={0.74} metalness={0.04} />
          </RoundedBox>
          <mesh position={[-0.66, 0.82, 0]}>
            <boxGeometry args={[0.03, 0.06, 3.55]} />
            <meshStandardMaterial color={BRAND.primaryColor} roughness={0.35} />
          </mesh>

          {/* Matte Rubber Conveyor Belt */}
          <mesh position={[-0.18, 0.9, -0.78]}>
            <boxGeometry args={[0.62, 0.04, 1.88]} />
            <meshStandardMaterial color="#181C20" roughness={0.94} metalness={0.02} />
          </mesh>
          {/* Brushed Stainless Steel Bagging Deck */}
          <mesh position={[0.04, 0.9, 0.98]}>
            <boxGeometry args={[1.08, 0.045, 1.42]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.18} metalness={0.88} />
          </mesh>
          {/* Flush Laser Barcode Scanner Glass Window */}
          <mesh position={[-0.18, 0.915, 0.24]}>
            <boxGeometry args={[0.26, 0.02, 0.26]} />
            <meshStandardMaterial
              ref={config.lane === 1 ? lane1ScannerMatRef : undefined}
              color="#0F172A"
              emissive="#EF4444"
              emissiveIntensity={0.75}
              roughness={0.08}
              toneMapped={false}
            />
          </mesh>

          {/* Isolated Live Conveyor & Bagging Products on Active Lane 1 */}
          {config.lane === 1 && <Lane1ConveyorItems />}

          {/* Touchscreen POS Terminal on Swivel Stand */}
          <group position={[0.28, 0.9, 0.22]} rotation={[0, -0.45, 0]}>
            <mesh position={[0, 0.14, 0]}>
              <cylinderGeometry args={[0.032, 0.045, 0.28, 10]} />
              <meshStandardMaterial color="#1E293B" roughness={0.32} metalness={0.76} />
            </mesh>
            <RoundedBox args={[0.48, 0.34, 0.045]} radius={0.015} position={[0, 0.38, 0]} rotation={[-0.22, 0, 0]}>
              <meshStandardMaterial color="#0F172A" roughness={0.35} metalness={0.5} />
            </RoundedBox>
            <mesh position={[0, 0.38, 0.026]} rotation={[-0.22, 0, 0]}>
              <planeGeometry args={[0.44, 0.28]} />
              <meshStandardMaterial
                map={monitorTextures[idx]}
                emissive="#FFFFFF"
                emissiveMap={monitorTextures[idx]}
                emissiveIntensity={0.5}
                roughness={0.18}
              />
            </mesh>
          </group>

          {/* Illuminated Lane Number Pole & Selective-Bloom Status Beacon */}
          <group position={[0.42, 0.88, -1.62]}>
            <mesh position={[0, 0.72, 0]}>
              <cylinderGeometry args={[0.025, 0.025, 1.44, 10]} />
              <meshStandardMaterial color="#94A3B8" roughness={0.2} metalness={0.88} />
            </mesh>
            <RoundedBox args={[0.32, 0.28, 0.16]} radius={0.03} position={[0, 1.54, 0]}>
              <meshStandardMaterial
                color={BRAND.primaryColor}
                emissive={BRAND.primaryColor}
                emissiveIntensity={0.7}
                roughness={0.25}
              />
            </RoundedBox>
            <mesh position={[0, 1.72, 0]}>
              <cylinderGeometry args={[0.07, 0.07, 0.08, 12]} />
              <meshStandardMaterial
                color="#34D399"
                emissive="#10B981"
                emissiveIntensity={1.65}
                toneMapped={false}
              />
            </mesh>
          </group>

          {/* Animated Friendly Cashier NPC Standing on Staff Side */}
          <CashierNPC
            position={[0.88, 0, 0.2]}
            rotationY={-Math.PI / 2}
            skinColor={config.skin}
            hairColor={config.hair}
            phaseOffset={idx * 1.9}
            isActiveCheckoutLane={config.lane === 1}
          />
        </group>
      ))}
    </group>
  );
});
