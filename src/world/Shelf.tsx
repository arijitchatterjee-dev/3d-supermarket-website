import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { AISLES } from '../data/products';
import { createPriceTagTexture, createSoftShadowTexture } from '../utils/textures';
import { AISLE_BAYS, GONDOLA_TIER_Y } from './shelfLayout';

interface ShelfSystemProps {
  readonly castShadows: boolean;
  readonly receiveShadows: boolean;
}

/**
 * Renders all 5 aisles' shelving fixtures with distinct architectural styles:
 * - Aisle 1 (Produce): Warm matte oak market tables with pergola frame
 * - Aisle 2 (Dairy): Refrigerated multi-deck chillers with glass end walls & selective-bloom LED strip
 * - Aisles 3–5 (Gondolas): Double-sided matte steel shelving with instanced decks,
 *   colored price rails, instanced shelf price talker tags (~192 tags in 1 draw call!),
 *   and rounded oak end-caps.
 *
 * AUDIT FIXES:
 * - Wrapped in React.memo to prevent re-renders during cart/HUD updates.
 * - Soft feathered contact shadow texture at stratified Y = 0.004 (zero Z-fighting).
 * - Disposes procedural price tag & shadow textures on unmount.
 */
export const ShelfSystem = memo(function ShelfSystem({
  castShadows,
  receiveShadows,
}: ShelfSystemProps) {
  const { gl } = useThree();
  const maxAniso = useMemo(() => Math.min(8, gl.capabilities.getMaxAnisotropy()), [gl]);

  const deckMeshRef = useRef<THREE.InstancedMesh>(null);
  const priceRailMeshRef = useRef<THREE.InstancedMesh>(null);
  const priceTagMeshRef = useRef<THREE.InstancedMesh>(null);

  const softRectShadowTex = useMemo(() => createSoftShadowTexture('rect'), []);
  const priceTagTex = useMemo(() => createPriceTagTexture(maxAniso), [maxAniso]);

  useEffect(() => {
    return () => {
      softRectShadowTex.dispose();
      priceTagTex.dispose();
    };
  }, [softRectShadowTex, priceTagTex]);

  // Pre-calculate instanced shelf deck, price rail, and individual price tag transforms for Aisles 2–5
  const { deckTransforms, railTransforms, tagTransforms } = useMemo(() => {
    const decks: { pos: [number, number, number]; scale: [number, number, number]; color: string }[] = [];
    const rails: { pos: [number, number, number]; scale: [number, number, number]; color: string }[] = [];
    const tags: { pos: [number, number, number]; rotY: number }[] = [];

    for (const aisle of AISLES) {
      if (aisle.style === 'produce') continue;
      for (const bay of AISLE_BAYS) {
        const usableStart = bay.zStart + 0.65;
        const usableEnd = bay.zEnd - 0.65;
        const span = usableEnd - usableStart;
        const tagCols = 4; // 4 crisp price talkers per shelf deck face

        for (const tierY of GONDOLA_TIER_Y) {
          for (const side of [-1, 1] as const) {
            decks.push({
              pos: [aisle.centerX + side * 0.34, tierY, bay.centerZ],
              scale: [0.54, 0.045, bay.length - 0.14],
              color: aisle.style === 'chiller' ? '#EDF2F7' : '#F4F1EA',
            });
            rails.push({
              pos: [aisle.centerX + side * 0.615, tierY, bay.centerZ],
              scale: [0.025, 0.055, bay.length - 0.14],
              color: aisle.color,
            });
            for (let c = 0; c < tagCols; c++) {
              const t = tagCols > 1 ? c / (tagCols - 1) : 0.5;
              const tz = usableStart + t * span;
              tags.push({
                pos: [aisle.centerX + side * 0.632, tierY - 0.002, tz],
                rotY: side === -1 ? -Math.PI / 2 : Math.PI / 2,
              });
            }
          }
        }
      }
    }
    return { deckTransforms: decks, railTransforms: rails, tagTransforms: tags };
  }, []);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (deckMeshRef.current) {
      deckTransforms.forEach((item, i) => {
        dummy.position.set(item.pos[0], item.pos[1], item.pos[2]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(item.scale[0], item.scale[1], item.scale[2]);
        dummy.updateMatrix();
        deckMeshRef.current!.setMatrixAt(i, dummy.matrix);
        deckMeshRef.current!.setColorAt(i, color.set(item.color));
      });
      deckMeshRef.current.instanceMatrix.needsUpdate = true;
      if (deckMeshRef.current.instanceColor) {
        deckMeshRef.current.instanceColor.needsUpdate = true;
      }
      deckMeshRef.current.computeBoundingSphere();
    }

    if (priceRailMeshRef.current) {
      railTransforms.forEach((item, i) => {
        dummy.position.set(item.pos[0], item.pos[1], item.pos[2]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(item.scale[0], item.scale[1], item.scale[2]);
        dummy.updateMatrix();
        priceRailMeshRef.current!.setMatrixAt(i, dummy.matrix);
        priceRailMeshRef.current!.setColorAt(i, color.set(item.color));
      });
      priceRailMeshRef.current.instanceMatrix.needsUpdate = true;
      if (priceRailMeshRef.current.instanceColor) {
        priceRailMeshRef.current.instanceColor.needsUpdate = true;
      }
      priceRailMeshRef.current.computeBoundingSphere();
    }

    if (priceTagMeshRef.current) {
      tagTransforms.forEach((tag, i) => {
        dummy.position.set(tag.pos[0], tag.pos[1], tag.pos[2]);
        dummy.rotation.set(0, tag.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        priceTagMeshRef.current!.setMatrixAt(i, dummy.matrix);
      });
      priceTagMeshRef.current.instanceMatrix.needsUpdate = true;
      priceTagMeshRef.current.computeBoundingSphere();
    }
  }, [deckTransforms, railTransforms, tagTransforms]);

  return (
    <group name="supermarket-shelves">
      {/* Instanced Matte Powder-Coated Shelf Decks across Aisles 2–5 */}
      <instancedMesh
        ref={deckMeshRef}
        args={[undefined, undefined, deckTransforms.length]}
        castShadow={castShadows}
        receiveShadow={receiveShadows}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.62} metalness={0.08} />
      </instancedMesh>

      {/* Instanced Colored Price Rails */}
      <instancedMesh
        ref={priceRailMeshRef}
        args={[undefined, undefined, railTransforms.length]}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.44} metalness={0.22} />
      </instancedMesh>

      {/* Visual Upgrade: Instanced Crisp Retail Shelf Price Tags (1 draw call for ~192 tags) */}
      <instancedMesh
        ref={priceTagMeshRef}
        args={[undefined, undefined, tagTransforms.length]}
      >
        <planeGeometry args={[0.16, 0.056]} />
        <meshStandardMaterial map={priceTagTex} roughness={0.75} metalness={0.02} />
      </instancedMesh>

      {/* Structural Frames, Produce Tables, Dairy Chillers & Rounded End-Caps */}
      {AISLES.map((aisle) =>
        AISLE_BAYS.map((bay) => {
          const key = `${aisle.id}-${bay.id}`;
          if (aisle.style === 'produce') {
            return (
              <group key={key} position={[aisle.centerX, 0, bay.centerZ]}>
                {/* Soft feathered contact shadow plane flush at Y = 0.004 */}
                <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[2.05, bay.length + 0.75]} />
                  <meshBasicMaterial
                    map={softRectShadowTex}
                    transparent
                    opacity={0.75}
                    depthWrite={false}
                    polygonOffset
                    polygonOffsetFactor={-1}
                    polygonOffsetUnits={-1}
                  />
                </mesh>
                {/* Matte oak market table base (raised +0.004 above Y=0 to prevent Z-fighting) */}
                <RoundedBox
                  args={[1.34, 0.72, bay.length]}
                  radius={0.04}
                  position={[0, 0.364, 0]}
                  castShadow={castShadows}
                  receiveShadow={receiveShadows}
                >
                  <meshStandardMaterial color="#A87443" roughness={0.78} metalness={0.03} />
                </RoundedBox>
                <mesh position={[0, 0.074, 0]}>
                  <boxGeometry args={[1.24, 0.14, bay.length - 0.12]} />
                  <meshStandardMaterial color="#3A2A1C" roughness={0.88} />
                </mesh>
                <RoundedBox args={[0.26, 0.24, bay.length - 0.2]} radius={0.03} position={[0, 0.84, 0]}>
                  <meshStandardMaterial color="#7C512B" roughness={0.82} />
                </RoundedBox>
                {[-bay.length * 0.44, bay.length * 0.44].map((pz, idx) => (
                  <mesh key={`post-${idx}`} position={[0, 1.5, pz]}>
                    <cylinderGeometry args={[0.04, 0.04, 2.2, 8]} />
                    <meshStandardMaterial color="#27312B" roughness={0.48} metalness={0.55} />
                  </mesh>
                ))}
                <RoundedBox args={[0.38, 0.18, bay.length]} radius={0.03} position={[0, 2.55, 0]}>
                  <meshStandardMaterial color="#2F855A" roughness={0.62} />
                </RoundedBox>
              </group>
            );
          }

          if (aisle.style === 'chiller') {
            return (
              <group key={key} position={[aisle.centerX, 0, bay.centerZ]}>
                <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[1.95, bay.length + 0.7]} />
                  <meshBasicMaterial
                    map={softRectShadowTex}
                    transparent
                    opacity={0.75}
                    depthWrite={false}
                    polygonOffset
                    polygonOffsetFactor={-1}
                    polygonOffsetUnits={-1}
                  />
                </mesh>
                <RoundedBox
                  args={[1.28, 0.34, bay.length]}
                  radius={0.04}
                  position={[0, 0.174, 0]}
                  castShadow={castShadows}
                  receiveShadow={receiveShadows}
                >
                  <meshStandardMaterial color="#E2E8F0" roughness={0.34} metalness={0.22} />
                </RoundedBox>
                <mesh position={[0, 0.22, 0]}>
                  <boxGeometry args={[1.34, 0.06, bay.length + 0.04]} />
                  <meshStandardMaterial color="#94A3B8" roughness={0.22} metalness={0.84} />
                </mesh>
                <mesh position={[0, 1.12, 0]} castShadow={castShadows}>
                  <boxGeometry args={[0.16, 1.85, bay.length - 0.06]} />
                  <meshStandardMaterial color="#CBD5E1" roughness={0.44} metalness={0.22} />
                </mesh>
                <RoundedBox args={[1.32, 0.24, bay.length]} radius={0.04} position={[0, 2.1, 0]}>
                  <meshStandardMaterial color="#1E3A5F" roughness={0.42} metalness={0.28} />
                </RoundedBox>
                <mesh position={[0, 1.97, 0]}>
                  <boxGeometry args={[1.18, 0.03, bay.length - 0.16]} />
                  <meshStandardMaterial
                    color="#E0F2FE"
                    emissive="#BAE6FD"
                    emissiveIntensity={1.38}
                    toneMapped={false}
                  />
                </mesh>
                {[-bay.length * 0.5, bay.length * 0.5].map((ez, idx) => (
                  <mesh key={`glass-${idx}`} position={[0, 1.15, ez]}>
                    <boxGeometry args={[1.26, 1.72, 0.04]} />
                    <meshStandardMaterial
                      color="#D8EEF8"
                      transparent
                      opacity={0.34}
                      roughness={0.06}
                      metalness={0.2}
                      depthWrite={false}
                    />
                  </mesh>
                ))}
              </group>
            );
          }

          // Standard double-sided matte retail Gondola (Aisles 3, 4, 5)
          return (
            <group key={key} position={[aisle.centerX, 0, bay.centerZ]}>
              <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[1.95, bay.length + 0.7]} />
                <meshBasicMaterial
                  map={softRectShadowTex}
                  transparent
                  opacity={0.75}
                  depthWrite={false}
                  polygonOffset
                  polygonOffsetFactor={-1}
                  polygonOffsetUnits={-1}
                />
              </mesh>
              <RoundedBox
                args={[1.26, 0.28, bay.length]}
                radius={0.03}
                position={[0, 0.144, 0]}
                castShadow={castShadows}
                receiveShadow={receiveShadows}
              >
                <meshStandardMaterial color="#2E3740" roughness={0.62} metalness={0.28} />
              </RoundedBox>
              <mesh position={[0, 1.1, 0]} castShadow={castShadows}>
                <boxGeometry args={[0.14, 1.85, bay.length - 0.08]} />
                <meshStandardMaterial color="#E5E0D5" roughness={0.86} metalness={0.04} />
              </mesh>
              <RoundedBox args={[0.3, 0.16, bay.length]} radius={0.03} position={[0, 2.04, 0]}>
                <meshStandardMaterial color={aisle.color} roughness={0.5} metalness={0.16} />
              </RoundedBox>
              {[-bay.length * 0.5, bay.length * 0.5].map((ez, idx) => (
                <RoundedBox
                  key={`endcap-${idx}`}
                  args={[1.26, 2.02, 0.12]}
                  radius={0.04}
                  position={[0, 1.014, ez]}
                  castShadow={castShadows}
                >
                  <meshStandardMaterial color="#B07E4F" roughness={0.76} metalness={0.03} />
                </RoundedBox>
              ))}
            </group>
          );
        }),
      )}
    </group>
  );
});
