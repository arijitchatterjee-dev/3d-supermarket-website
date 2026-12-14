import { memo, useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { AISLES } from '../data/products';
import { createAisleSignTexture } from '../utils/textures';

/**
 * Renders hanging backlit double-sided category signboards suspended from the
 * ceiling over all 5 aisles plus subtle architectural floor guide bands.
 * AUDIT FIX: Memoized with React.memo; floor strips stratified at Y = 0.006 with
 * `depthWrite={false}` and `polygonOffset` to eliminate Z-fighting.
 */
export const AisleSignage = memo(function AisleSignage() {
  const { gl } = useThree();
  const maxAniso = useMemo(() => Math.min(8, gl.capabilities.getMaxAnisotropy()), [gl]);

  const signTextures = useMemo(
    () =>
      AISLES.map((aisle) => ({
        id: aisle.id,
        texture: createAisleSignTexture(aisle.number, aisle.label, aisle.color, maxAniso),
      })),
    [maxAniso],
  );

  useEffect(() => {
    return () => {
      signTextures.forEach((entry) => entry.texture.dispose());
    };
  }, [signTextures]);

  return (
    <group name="aisle-signage">
      {AISLES.map((aisle, idx) => {
        const tex = signTextures[idx].texture;
        return (
          <group key={aisle.id}>
            {/* Hanging sign over South entrance of aisle (z = +5.6) */}
            <group position={[aisle.centerX, 3.65, 5.6]}>
              <mesh position={[-1.15, 0.9, 0]}>
                <cylinderGeometry args={[0.014, 0.014, 1.8, 6]} />
                <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.82} />
              </mesh>
              <mesh position={[1.15, 0.9, 0]}>
                <cylinderGeometry args={[0.014, 0.014, 1.8, 6]} />
                <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.82} />
              </mesh>

              <RoundedBox args={[2.8, 0.72, 0.14]} radius={0.03}>
                <meshStandardMaterial color="#1E293B" roughness={0.5} metalness={0.48} />
              </RoundedBox>

              <mesh position={[0, 0, 0.075]}>
                <planeGeometry args={[2.68, 0.62]} />
                <meshStandardMaterial
                  map={tex}
                  emissive="#FFFFFF"
                  emissiveMap={tex}
                  emissiveIntensity={0.42}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[0, 0, -0.075]} rotation={[0, Math.PI, 0]}>
                <planeGeometry args={[2.68, 0.62]} />
                <meshStandardMaterial
                  map={tex}
                  emissive="#FFFFFF"
                  emissiveMap={tex}
                  emissiveIntensity={0.42}
                  roughness={0.3}
                />
              </mesh>
            </group>

            {/* Second hanging sign over North bay (z = -6.8) */}
            <group position={[aisle.centerX, 3.65, -6.8]}>
              <mesh position={[-1.15, 0.9, 0]}>
                <cylinderGeometry args={[0.014, 0.014, 1.8, 6]} />
                <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.82} />
              </mesh>
              <mesh position={[1.15, 0.9, 0]}>
                <cylinderGeometry args={[0.014, 0.014, 1.8, 6]} />
                <meshStandardMaterial color="#475569" roughness={0.32} metalness={0.82} />
              </mesh>
              <RoundedBox args={[2.8, 0.72, 0.14]} radius={0.03}>
                <meshStandardMaterial color="#1E293B" roughness={0.5} metalness={0.48} />
              </RoundedBox>
              <mesh position={[0, 0, 0.075]}>
                <planeGeometry args={[2.68, 0.62]} />
                <meshStandardMaterial
                  map={tex}
                  emissive="#FFFFFF"
                  emissiveMap={tex}
                  emissiveIntensity={0.38}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[0, 0, -0.075]} rotation={[0, Math.PI, 0]}>
                <planeGeometry args={[2.68, 0.62]} />
                <meshStandardMaterial
                  map={tex}
                  emissive="#FFFFFF"
                  emissiveMap={tex}
                  emissiveIntensity={0.38}
                  roughness={0.3}
                />
              </mesh>
            </group>

            {/* Subtle category accent floor inlay strip (stratified Y = 0.006, depthWrite=false) */}
            <mesh
              position={[aisle.centerX, 0.006, -2.0]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <planeGeometry args={[1.6, 17.6]} />
              <meshStandardMaterial
                color={aisle.color}
                roughness={0.58}
                transparent
                opacity={0.14}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
                polygonOffsetUnits={-1}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
});
