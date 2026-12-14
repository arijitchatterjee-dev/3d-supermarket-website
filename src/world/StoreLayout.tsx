import { memo, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { BRAND } from '../config/brand';
import {
  createBakerySignTexture,
  createBrandBannerTexture,
  createFloorDecalTexture,
  createFloorTextures,
  createTerracottaTileTexture,
  createWallPosterTexture,
} from '../utils/textures';

interface StoreLayoutProps {
  readonly receiveShadows: boolean;
}

const CEILING_LIGHT_POSITIONS: readonly [number, number][] = [
  [-10.4, -14],
  [-10.4, -6],
  [-10.4, 2],
  [-10.4, 10],
  [-3.5, -14],
  [-3.5, -6],
  [-3.5, 2],
  [-3.5, 10],
  [3.5, -14],
  [3.5, -6],
  [3.5, 2],
  [3.5, 10],
  [10.4, -14],
  [10.4, -6],
  [10.4, 2],
  [10.4, 10],
];

const ROOF_TRUSS_Z: readonly number[] = [-17, -11, -5, 1, 7, 13, 18];
const HVAC_DUCT_X: readonly number[] = [-7.2, 7.2];
const HVAC_DIFFUSER_Z: readonly number[] = [-14, -8, -2, 4, 10];

/**
 * Builds the 30m x 40m supermarket architectural shell:
 * - Glossy polished terrazzo tiled floor (low tile roughness ~0.13 vs matte grout)
 * - Perimeter walls with framed retail campaign posters, bumper rails & glass storefront
 * - Exposed structural trusses, galvanized ceiling HVAC ducts & emissive LED light panels
 * - Directional wayfinding floor decals laid at strictly non-fighting Y = 0.009
 * - Artisan Bakery corner (rear-left) with glass pastry showcase & baked goods
 * - Entrance welcome arch, brand fascia signboard, and nested spare cart bay
 *
 * AUDIT FIXES:
 * - Memoized with React.memo to prevent re-renders on cart/HUD changes.
 * - All procedural textures disposed cleanly on unmount.
 * - Floor decals & welcome mat stratified to eliminate coplanar Z-fighting.
 */
export const StoreLayout = memo(function StoreLayout({ receiveShadows }: StoreLayoutProps) {
  const { gl } = useThree();
  const maxAniso = useMemo(() => Math.min(8, gl.capabilities.getMaxAnisotropy()), [gl]);

  const floorTextures = useMemo(() => createFloorTextures(maxAniso), [maxAniso]);
  const entranceBannerTex = useMemo(
    () => createBrandBannerTexture(BRAND.tagline, maxAniso),
    [maxAniso],
  );
  const exitBannerTex = useMemo(
    () => createBrandBannerTexture('Thank You for Shopping · Express GST Billing', maxAniso),
    [maxAniso],
  );
  const bakerySignTex = useMemo(() => createBakerySignTexture(maxAniso), [maxAniso]);
  const terracottaTex = useMemo(() => createTerracottaTileTexture(maxAniso), [maxAniso]);

  // Visual Upgrade: 4 Framed Retail Campaign Posters along West & East perimeter walls
  const wallPosters = useMemo(
    () => [
      {
        id: 'poster-produce',
        position: [-14.78, 2.55, 2.5] as const,
        rotationY: Math.PI / 2,
        texture: createWallPosterTexture(
          'Aisle 01 · Fresh',
          'Farm-Picked\nProduce',
          'Morning arrivals from\nlocal Nilgiri & Nashik farms',
          '#2F855A',
          maxAniso,
        ),
      },
      {
        id: 'poster-bakery',
        position: [-14.78, 2.55, -7.2] as const,
        rotationY: Math.PI / 2,
        texture: createWallPosterTexture(
          'Rear Corner · Warm',
          'Artisan\nSourdough',
          'Stone-baked loaves &\nbutter croissants every hour',
          '#C05621',
          maxAniso,
        ),
      },
      {
        id: 'poster-beverages',
        position: [14.78, 2.55, -6.5] as const,
        rotationY: -Math.PI / 2,
        texture: createWallPosterTexture(
          'Aisle 04 · Brews',
          'Assam Tea &\nFilter Coffee',
          'Single-estate blends and\nchilled refreshment range',
          '#0F766E',
          maxAniso,
        ),
      },
      {
        id: 'poster-checkout',
        position: [14.78, 2.55, 4.2] as const,
        rotationY: -Math.PI / 2,
        texture: createWallPosterTexture(
          'Express POS Lanes',
          'Instant UPI &\nGST Billing',
          'Scan, apply WELCOME10\nand collect printed receipts',
          '#D97706',
          maxAniso,
        ),
      },
    ],
    [maxAniso],
  );

  // Visual Upgrade: 3 Wayfinding Floor Decals (Promenade, Mid-Store Cross-Aisle, POS Approach)
  const floorDecals = useMemo(
    () => [
      {
        id: 'decal-welcome',
        position: [-2.6, 0.009, 11.4] as const,
        size: [2.6, 0.86] as const,
        rotationZ: 0,
        texture: createFloorDecalTexture(
          'AISLES 01–05  ↑',
          'FRESH PRODUCE · DAIRY · PANTRY',
          BRAND.primaryColor,
          maxAniso,
        ),
      },
      {
        id: 'decal-bakery',
        position: [-7.8, 0.009, -1.6] as const,
        size: [2.5, 0.84] as const,
        rotationZ: 0,
        texture: createFloorDecalTexture(
          'ARTISAN BAKERY  ↑',
          'FRESH LOAVES & PASTRIES AHEAD',
          '#C05621',
          maxAniso,
        ),
      },
      {
        id: 'decal-pos',
        position: [0.35, 0.009, 13.4] as const,
        size: [2.4, 0.8] as const,
        rotationZ: 0,
        texture: createFloorDecalTexture(
          'EXPRESS POS  →',
          'UPI · CARD · CASH · GST INVOICE',
          BRAND.accentColor,
          maxAniso,
        ),
      },
    ],
    [maxAniso],
  );

  useEffect(() => {
    return () => {
      floorTextures.map.dispose();
      floorTextures.roughnessMap.dispose();
      floorTextures.bumpMap.dispose();
      entranceBannerTex.dispose();
      exitBannerTex.dispose();
      bakerySignTex.dispose();
      terracottaTex.dispose();
      wallPosters.forEach((p) => p.texture.dispose());
      floorDecals.forEach((d) => d.texture.dispose());
    };
  }, [
    floorTextures,
    entranceBannerTex,
    exitBannerTex,
    bakerySignTex,
    terracottaTex,
    wallPosters,
    floorDecals,
  ]);

  return (
    <group name="store-architecture">
      {/* Main Glossy Polished Terrazzo Floor (30m x 40m) */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        receiveShadow={receiveShadows}
      >
        <planeGeometry args={[30, 40]} />
        <meshStandardMaterial
          color="#ffffff"
          map={floorTextures.map}
          roughnessMap={floorTextures.roughnessMap}
          bumpMap={floorTextures.bumpMap}
          bumpScale={0.009}
          roughness={0.58}
          metalness={0.12}
          envMapIntensity={1.15}
        />
      </mesh>

      {/* Architectural Directional Floor Decals (strictly stratified Y = 0.009 with polygonOffset) */}
      {floorDecals.map((decal) => (
        <mesh
          key={decal.id}
          position={[decal.position[0], decal.position[1], decal.position[2]]}
          rotation={[-Math.PI / 2, 0, decal.rotationZ]}
        >
          <planeGeometry args={[decal.size[0], decal.size[1]]} />
          <meshStandardMaterial
            map={decal.texture}
            transparent
            roughness={0.48}
            metalness={0.04}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      ))}

      {/* Architectural Matte Acoustic Ceiling */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 5.4, 0]}>
        <planeGeometry args={[30, 40]} />
        <meshStandardMaterial color="#E3DFD6" roughness={0.94} metalness={0.02} />
      </mesh>

      {/* Exposed Dark Structural Roof Trusses */}
      {ROOF_TRUSS_Z.map((z) => (
        <group key={`truss-${z}`} position={[0, 5.15, z]}>
          <mesh>
            <boxGeometry args={[29.8, 0.24, 0.22]} />
            <meshStandardMaterial color="#2C353C" roughness={0.58} metalness={0.42} />
          </mesh>
        </group>
      ))}

      {/* Visual Upgrade: Brushed Galvanized Ceiling HVAC Ventilation Ducts & Diffusers */}
      {HVAC_DUCT_X.map((dx) => (
        <group key={`hvac-duct-${dx}`} position={[dx, 4.88, -1.0]}>
          {/* Main overhead cylindrical galvanized steel duct run */}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.24, 0.24, 34, 14]} />
            <meshStandardMaterial color="#9AA4AE" roughness={0.36} metalness={0.76} />
          </mesh>
          {/* Hanging suspension collar bands & down-draft air diffuser grilles */}
          {HVAC_DIFFUSER_Z.map((dz) => (
            <group key={`diffuser-${dx}-${dz}`} position={[0, 0, dz]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.265, 0.265, 0.14, 14]} />
                <meshStandardMaterial color="#475569" roughness={0.42} metalness={0.68} />
              </mesh>
              <mesh position={[0, -0.24, 0]}>
                <boxGeometry args={[0.32, 0.08, 0.44]} />
                <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.6} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Warm Emissive Ceiling LED Light Panels (selective bloom via toneMapped={false}) */}
      {CEILING_LIGHT_POSITIONS.map(([x, z], idx) => (
        <group key={`light-panel-${idx}`} position={[x, 5.05, z]}>
          <mesh position={[0, 0.05, 0]}>
            <boxGeometry args={[2.1, 0.08, 0.72]} />
            <meshStandardMaterial color="#2E363D" roughness={0.42} metalness={0.55} />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[1.95, 0.03, 0.58]} />
            <meshStandardMaterial
              color="#FFF9ED"
              emissive="#FFE7B8"
              emissiveIntensity={1.65}
              roughness={0.2}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}

      {/* North (Rear) Wall at z = -20 */}
      <group position={[0, 0, -20]}>
        <mesh position={[0, 2.705, 0]} receiveShadow={receiveShadows}>
          <boxGeometry args={[30, 5.4, 0.35]} />
          <meshStandardMaterial color="#F0EBE1" roughness={0.9} metalness={0.02} />
        </mesh>
        <mesh position={[0, 0.555, 0.2]}>
          <boxGeometry args={[29.8, 1.1, 0.06]} />
          <meshStandardMaterial color="#D9D1C2" roughness={0.82} metalness={0.04} />
        </mesh>
        <mesh position={[0, 1.12, 0.23]}>
          <boxGeometry args={[29.8, 0.07, 0.08]} />
          <meshStandardMaterial color={BRAND.primaryColor} roughness={0.45} metalness={0.2} />
        </mesh>
      </group>

      {/* Rear-Right Architectural Timber Slat Feature Wall */}
      <group position={[5.2, 0, -19.72]}>
        <mesh position={[0, 2.8, 0]}>
          <boxGeometry args={[17.6, 4.4, 0.06]} />
          <meshStandardMaterial color="#273238" roughness={0.86} />
        </mesh>
        {Array.from({ length: 24 }).map((_, i) => (
          <mesh key={`slat-${i}`} position={[-8.2 + i * 0.71, 2.8, 0.06]}>
            <boxGeometry args={[0.14, 4.2, 0.08]} />
            <meshStandardMaterial color="#B58454" roughness={0.68} metalness={0.04} />
          </mesh>
        ))}
        <mesh position={[0, 3.25, 0.14]}>
          <boxGeometry args={[7.4, 1.85, 0.1]} />
          <meshStandardMaterial color="#182226" roughness={0.45} metalness={0.3} />
        </mesh>
        <mesh position={[0, 3.25, 0.2]}>
          <planeGeometry args={[7.15, 1.65]} />
          <meshStandardMaterial
            map={entranceBannerTex}
            emissive="#FFFFFF"
            emissiveMap={entranceBannerTex}
            emissiveIntensity={0.32}
            roughness={0.35}
          />
        </mesh>
      </group>

      {/* West Wall at x = -15 */}
      <group position={[-15, 0, 0]}>
        <mesh position={[0, 2.705, 0]} receiveShadow={receiveShadows}>
          <boxGeometry args={[0.35, 5.4, 40]} />
          <meshStandardMaterial color="#F2EDE3" roughness={0.9} />
        </mesh>
        <mesh position={[0.2, 0.555, 0]}>
          <boxGeometry args={[0.06, 1.1, 39.6]} />
          <meshStandardMaterial color="#DDD6C8" roughness={0.82} />
        </mesh>
        <mesh position={[0.23, 1.12, 0]}>
          <boxGeometry args={[0.08, 0.07, 39.6]} />
          <meshStandardMaterial color={BRAND.primaryColor} roughness={0.45} metalness={0.2} />
        </mesh>
      </group>

      {/* East Wall at x = +15 */}
      <group position={[15, 0, 0]}>
        <mesh position={[0, 2.705, 0]} receiveShadow={receiveShadows}>
          <boxGeometry args={[0.35, 5.4, 40]} />
          <meshStandardMaterial color="#F2EDE3" roughness={0.9} />
        </mesh>
        <mesh position={[-0.2, 0.555, 0]}>
          <boxGeometry args={[0.06, 1.1, 39.6]} />
          <meshStandardMaterial color="#DDD6C8" roughness={0.82} />
        </mesh>
        <mesh position={[-0.23, 1.12, 0]}>
          <boxGeometry args={[0.08, 0.07, 39.6]} />
          <meshStandardMaterial color={BRAND.primaryColor} roughness={0.45} metalness={0.2} />
        </mesh>
      </group>

      {/* Visual Upgrade: 4 Framed Retail Campaign Wall Posters */}
      {wallPosters.map((poster) => (
        <group
          key={poster.id}
          position={[poster.position[0], poster.position[1], poster.position[2]]}
          rotation={[0, poster.rotationY, 0]}
        >
          {/* Slim matte dark aluminum poster frame */}
          <mesh position={[0, 0, -0.025]}>
            <boxGeometry args={[1.66, 2.06, 0.05]} />
            <meshStandardMaterial color="#1F2930" roughness={0.48} metalness={0.45} />
          </mesh>
          {/* Matte editorial poster print */}
          <mesh position={[0, 0, 0.008]}>
            <planeGeometry args={[1.54, 1.94]} />
            <meshStandardMaterial map={poster.texture} roughness={0.72} metalness={0.02} />
          </mesh>
        </group>
      ))}

      {/* South Storefront Glass Entrance Wall at z = +20 */}
      <group position={[0, 0, 20]}>
        <mesh position={[0, 4.35, 0]}>
          <boxGeometry args={[30, 2.1, 0.35]} />
          <meshStandardMaterial color="#1F2930" roughness={0.55} metalness={0.35} />
        </mesh>
        <mesh position={[0, 4.25, -0.2]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[8.2, 1.5]} />
          <meshStandardMaterial
            map={exitBannerTex}
            emissive="#FFFFFF"
            emissiveMap={exitBannerTex}
            emissiveIntensity={0.28}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[0, 1.65, 0.02]}>
          <planeGeometry args={[29.4, 3.3]} />
          <meshStandardMaterial
            color="#DCEBF2"
            emissive="#F4ECE1"
            emissiveIntensity={0.32}
            roughness={0.08}
            metalness={0.22}
            transparent
            opacity={0.76}
            side={THREE.DoubleSide}
          />
        </mesh>
        {[-14, -10, -6, -2.2, 2.2, 6, 10, 14].map((mx) => (
          <mesh key={`mullion-${mx}`} position={[mx, 1.65, -0.05]}>
            <boxGeometry args={[0.14, 3.35, 0.18]} />
            <meshStandardMaterial color="#252E35" roughness={0.4} metalness={0.68} />
          </mesh>
        ))}
        <mesh position={[-0.18, 1.25, -0.16]}>
          <cylinderGeometry args={[0.022, 0.022, 0.9, 10]} />
          <meshStandardMaterial color="#D4A44A" roughness={0.22} metalness={0.88} />
        </mesh>
        <mesh position={[0.18, 1.25, -0.16]}>
          <cylinderGeometry args={[0.022, 0.022, 0.9, 10]} />
          <meshStandardMaterial color="#D4A44A" roughness={0.22} metalness={0.88} />
        </mesh>
        {/* Entrance dark ribbed welcome mat (thin 3D box above Y=0 so zero Z-fighting) */}
        <mesh position={[0, 0.01, -1.6]}>
          <boxGeometry args={[4.6, 0.016, 2.1]} />
          <meshStandardMaterial color="#2D3439" roughness={0.96} metalness={0.0} />
        </mesh>
      </group>

      {/* Entrance Welcome Arch spanning the main promenade */}
      <group position={[-2.6, 0, 10.0]}>
        <mesh position={[-3.7, 2.055, 0]}>
          <boxGeometry args={[0.24, 4.1, 0.24]} />
          <meshStandardMaterial color={BRAND.primaryDark} roughness={0.48} metalness={0.28} />
        </mesh>
        <mesh position={[3.7, 2.055, 0]}>
          <boxGeometry args={[0.24, 4.1, 0.24]} />
          <meshStandardMaterial color={BRAND.primaryDark} roughness={0.48} metalness={0.28} />
        </mesh>
        <RoundedBox args={[7.7, 0.88, 0.28]} radius={0.06} position={[0, 4.1, 0]}>
          <meshStandardMaterial color={BRAND.primaryDark} roughness={0.4} metalness={0.25} />
        </RoundedBox>
        <mesh position={[0, 4.1, 0.15]}>
          <planeGeometry args={[7.15, 0.76]} />
          <meshStandardMaterial
            map={entranceBannerTex}
            emissive="#FFFFFF"
            emissiveMap={entranceBannerTex}
            emissiveIntensity={0.34}
            roughness={0.3}
          />
        </mesh>
      </group>

      {/* ARTISAN BAKERY CORNER (Rear-Left: x -14.2..-5.2, z -19.5..-15.3) */}
      <group name="bakery-corner" position={[-9.8, 0, -17.4]}>
        <mesh position={[0, 2.3, -2.38]}>
          <planeGeometry args={[9.4, 4.2]} />
          <meshStandardMaterial map={terracottaTex} roughness={0.62} metalness={0.05} />
        </mesh>
        <mesh position={[0, 3.45, -2.26]}>
          <boxGeometry args={[6.4, 2.0, 0.12]} />
          <meshStandardMaterial color="#2E2018" roughness={0.68} />
        </mesh>
        <mesh position={[0, 3.45, -2.19]}>
          <planeGeometry args={[6.15, 1.82]} />
          <meshStandardMaterial
            map={bakerySignTex}
            emissive="#FFF2D6"
            emissiveMap={bakerySignTex}
            emissiveIntensity={0.32}
            roughness={0.48}
          />
        </mesh>
        <RoundedBox args={[8.4, 1.02, 1.25]} radius={0.05} position={[0, 0.514, 1.35]}>
          <meshStandardMaterial color="#8B5A34" roughness={0.76} metalness={0.02} />
        </RoundedBox>
        <RoundedBox args={[8.55, 0.08, 1.35]} radius={0.02} position={[0, 1.055, 1.35]}>
          <meshStandardMaterial color="#F3EFE7" roughness={0.2} metalness={0.08} />
        </RoundedBox>
        <mesh position={[-1.4, 1.44, 1.35]}>
          <boxGeometry args={[4.4, 0.7, 0.92]} />
          <meshStandardMaterial
            color="#E8F4F8"
            transparent
            opacity={0.32}
            roughness={0.06}
            metalness={0.2}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[-1.4, 1.79, 1.8]}>
          <boxGeometry args={[4.44, 0.04, 0.04]} />
          <meshStandardMaterial color="#C89B52" roughness={0.25} metalness={0.85} />
        </mesh>
        <mesh position={[-1.4, 1.79, 0.9]}>
          <boxGeometry args={[4.44, 0.04, 0.04]} />
          <meshStandardMaterial color="#C89B52" roughness={0.25} metalness={0.85} />
        </mesh>
        {[-2.9, -1.8, -0.7, 0.2].map((bx, i) => (
          <group key={`bakery-tray-${i}`} position={[bx, 1.12, 1.35]}>
            <mesh position={[0, 0, 0]}>
              <boxGeometry args={[0.82, 0.04, 0.62]} />
              <meshStandardMaterial color="#5C3A21" roughness={0.8} />
            </mesh>
            {i % 2 === 0 ? (
              <>
                <mesh position={[-0.18, 0.11, 0]} scale={[1.1, 0.72, 0.85]}>
                  <sphereGeometry args={[0.16, 12, 10]} />
                  <meshStandardMaterial color="#C67B3B" roughness={0.78} />
                </mesh>
                <mesh position={[0.18, 0.11, 0.02]} scale={[1.1, 0.72, 0.85]}>
                  <sphereGeometry args={[0.15, 12, 10]} />
                  <meshStandardMaterial color="#B96A2A" roughness={0.8} />
                </mesh>
              </>
            ) : (
              <>
                <mesh position={[0, 0.09, -0.14]} rotation={[0, 0, Math.PI / 2]}>
                  <capsuleGeometry args={[0.065, 0.42, 6, 10]} />
                  <meshStandardMaterial color="#D48B44" roughness={0.74} />
                </mesh>
                <mesh position={[0, 0.09, 0.08]} rotation={[0, 0.1, Math.PI / 2]}>
                  <capsuleGeometry args={[0.065, 0.42, 6, 10]} />
                  <meshStandardMaterial color="#C77B35" roughness={0.76} />
                </mesh>
              </>
            )}
          </group>
        ))}
        {[-2.6, 0, 2.6].map((px) => (
          <group key={`pendant-${px}`} position={[px, 3.0, 1.35]}>
            <mesh position={[0, 1.15, 0]}>
              <cylinderGeometry args={[0.015, 0.015, 2.3, 6]} />
              <meshStandardMaterial color="#23282C" roughness={0.5} metalness={0.5} />
            </mesh>
            <mesh position={[0, 0, 0]}>
              <coneGeometry args={[0.28, 0.24, 16, 1, true]} />
              <meshStandardMaterial
                color="#C98F42"
                roughness={0.24}
                metalness={0.84}
                side={THREE.DoubleSide}
              />
            </mesh>
            <mesh position={[0, -0.05, 0]}>
              <sphereGeometry args={[0.08, 10, 10]} />
              <meshStandardMaterial
                color="#FFF4D4"
                emissive="#FFD07B"
                emissiveIntensity={2.1}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
        <RoundedBox args={[7.2, 1.1, 0.85]} radius={0.04} position={[0, 0.554, -1.85]}>
          <meshStandardMaterial color="#4A3528" roughness={0.78} />
        </RoundedBox>
      </group>

      {/* Nested Spare Shopping Carts parked in Front-Left Entrance Bay */}
      <group name="spare-cart-bay" position={[-12.8, 0, 17.2]}>
        {[0, 0.55, 1.1].map((offset, idx) => (
          <group key={`spare-cart-${idx}`} position={[0, 0, -offset]}>
            <mesh position={[0, 0.62, 0]}>
              <boxGeometry args={[0.62, 0.44, 0.82]} />
              <meshStandardMaterial color="#B8C2CC" roughness={0.2} metalness={0.88} wireframe />
            </mesh>
            <mesh position={[0, 0.92, 0.42]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.025, 0.025, 0.64, 10]} />
              <meshStandardMaterial color={BRAND.primaryColor} roughness={0.35} />
            </mesh>
            <mesh position={[0, 0.2, 0]}>
              <boxGeometry args={[0.56, 0.05, 0.78]} />
              <meshStandardMaterial color="#7C8794" roughness={0.26} metalness={0.84} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
});
