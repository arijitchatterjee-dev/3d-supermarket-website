import { BRAND } from '../config/brand';
import { AISLES } from '../data/products';
import { CHECKOUT_ZONE } from '../game/collision';
import { usePlayerStore } from '../store/playerStore';
import { AISLE_BAYS } from '../world/shelfLayout';

/**
 * Compact top-down architectural minimap projecting real store bounds
 * (x: -15..+15, z: -20..+20) onto a crisp 124x156px SVG viewBox.
 */
export function Minimap() {
  const x = usePlayerStore((s) => s.x);
  const z = usePlayerStore((s) => s.z);
  const yaw = usePlayerStore((s) => s.yaw);

  // Convert world meters to SVG coordinates (15m half-width -> 0..120, 20m half-depth -> 0..160)
  const mapX = (wx: number) => ((wx + 15) / 30) * 120;
  const mapY = (wz: number) => ((wz + 20) / 40) * 160;

  const px = mapX(x);
  const py = mapY(z);
  // Facing -Z at yaw=0 corresponds to pointing UP (-Y) on SVG; Three.js +yaw turns left (CCW)
  const headingDeg = (-yaw * 180) / Math.PI;

  return (
    <div
      className="hidden sm:block rounded-md border border-white/12 p-2"
      style={{ backgroundColor: 'rgba(18, 25, 29, 0.88)' }}
      aria-label="Store floorplan minimap"
    >
      <svg viewBox="0 0 120 160" className="w-[104px] h-[138px] block">
        {/* Store perimeter */}
        <rect
          x="1"
          y="1"
          width="118"
          height="158"
          rx="3"
          fill="#1B252B"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="1"
        />

        {/* Bakery Corner (rear-left) */}
        <rect
          x={mapX(-14.3)}
          y={mapY(-19.3)}
          width={mapX(-5.2) - mapX(-14.3)}
          height={mapY(-15.3) - mapY(-19.3)}
          rx="1.5"
          fill="#B4693A"
          opacity="0.75"
        />
        <text x="16" y="13" fill="#F5E4D0" fontSize="5.5" fontWeight="600">
          BAKERY
        </text>

        {/* Glowing POS Checkout Zone (front-right) */}
        <rect
          x={mapX(CHECKOUT_ZONE.minX)}
          y={mapY(CHECKOUT_ZONE.minZ)}
          width={mapX(CHECKOUT_ZONE.maxX) - mapX(CHECKOUT_ZONE.minX)}
          height={mapY(CHECKOUT_ZONE.maxZ) - mapY(CHECKOUT_ZONE.minZ)}
          rx="2"
          fill={BRAND.primaryColor}
          opacity="0.32"
          stroke={BRAND.primaryColor}
          strokeWidth="0.9"
        />
        <text x="74" y="136" fill="#A7F3D0" fontSize="5.5" fontWeight="700">
          POS
        </text>

        {/* 5 Aisles (North & South bays) */}
        {AISLES.map((aisle) =>
          AISLE_BAYS.map((bay) => (
            <rect
              key={`mm-${aisle.id}-${bay.id}`}
              x={mapX(aisle.centerX - 0.68)}
              y={mapY(bay.zStart)}
              width={mapX(aisle.centerX + 0.68) - mapX(aisle.centerX - 0.68)}
              height={mapY(bay.zEnd) - mapY(bay.zStart)}
              rx="1"
              fill={aisle.color}
              opacity="0.88"
            />
          )),
        )}

        {/* Entrance marker */}
        <line
          x1={mapX(-2.5)}
          y1="159"
          x2={mapX(2.5)}
          y2="159"
          stroke={BRAND.accentColor}
          strokeWidth="2.4"
        />

        {/* Live Player Position & View Cone */}
        <g transform={`translate(${px}, ${py}) rotate(${headingDeg})`}>
          <path d="M 0 0 L -8 -16 A 16 16 0 0 1 8 -16 Z" fill={BRAND.accentColor} opacity="0.28" />
          <polygon points="0,-6 4.2,4.2 0,2.2 -4.2,4.2" fill="#F8FAFC" />
        </g>
      </svg>
    </div>
  );
}
