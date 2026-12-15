import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { type HairStyle, INDIAN_SKIN_TONES } from '../characters/Human';
import { BRAND } from '../config/brand';
import { CHECKOUT_ZONE } from '../game/collision';
import { useCartStore } from '../store/cartStore';
import { useGameStore } from '../store/gameStore';
import type { BillSummary, CartItem, CheckoutPhase, GameScreen } from '../types';
import { calculateBill } from '../utils/billing';
import { formatCurrency } from '../utils/formatCurrency';
import { getProductLabelTexture } from '../utils/productTextures';
import { createSoftShadowTexture } from '../utils/textures';
import { CashierNPC, lane1CheckoutLive } from './Cashier';

interface PosLaneConfig {
  readonly lane: number;
  readonly x: number;
  readonly cashierName: string;
  readonly skin: string;
  readonly hair: string;
  readonly hairStyle: HairStyle;
  readonly beard: boolean;
  readonly heightScale: number;
  readonly cap: boolean;
  readonly lanyard: boolean;
}

const POS_LANES: readonly PosLaneConfig[] = [
  {
    lane: 1,
    x: 4.25,
    cashierName: 'Ananya S.',
    skin: INDIAN_SKIN_TONES.goldenAlmond,
    hair: '#1B1614',
    hairStyle: 'bun',
    beard: false,
    heightScale: 0.99,
    cap: false,
    lanyard: true,
  },
  {
    lane: 2,
    x: 8.05,
    cashierName: 'Rohan K.',
    skin: INDIAN_SKIN_TONES.richBronze,
    hair: '#1E1815',
    hairStyle: 'short',
    beard: true,
    heightScale: 1.03,
    cap: true,
    lanyard: false,
  },
  {
    lane: 3,
    x: 11.85,
    cashierName: 'Priya M.',
    skin: INDIAN_SKIN_TONES.warmWheat,
    hair: '#191412',
    hairStyle: 'side-parted',
    beard: false,
    heightScale: 0.97,
    cap: false,
    lanyard: false,
  },
];

// ---------------------------------------------------------------------------
// Procedural CanvasTexture Factories for POS Counter Equipment
// ---------------------------------------------------------------------------

function createConveyorBeltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1A1E22';
    ctx.fillRect(0, 0, 256, 512);

    // Subtle rubber ribbed tread strips so scrolling motion is clearly visible
    for (let y = 0; y < 512; y += 32) {
      ctx.fillStyle = '#242A30';
      ctx.fillRect(14, y + 6, 228, 8);
      ctx.fillStyle = '#131619';
      ctx.fillRect(14, y + 14, 228, 3);
    }

    // Center subtle chevron alignment ticks
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 4;
    for (let y = 16; y < 512; y += 128) {
      ctx.beginPath();
      ctx.moveTo(96, y);
      ctx.lineTo(128, y + 22);
      ctx.lineTo(160, y);
      ctx.stroke();
    }

    // Side safety guide lines
    ctx.fillStyle = '#38414A';
    ctx.fillRect(0, 0, 10, 512);
    ctx.fillRect(246, 0, 10, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.needsUpdate = true;
  return tex;
}

function createLaneLightboxTexture(laneNumber: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = BRAND.primaryDark;
    ctx.fillRect(0, 0, 256, 192);

    ctx.fillStyle = BRAND.primaryColor;
    ctx.fillRect(10, 10, 236, 114);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 50px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`LANE ${laneNumber}`, 128, 68);

    // Bright OPEN footer bar
    ctx.fillStyle = '#10B981';
    ctx.fillRect(10, 132, 236, 50);
    ctx.fillStyle = '#06281E';
    ctx.font = '800 30px "JetBrains Mono", monospace';
    ctx.fillText('OPEN', 128, 159);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createUpiQrStandTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 256, 320);

    // Brand header
    ctx.fillStyle = BRAND.primaryColor;
    ctx.fillRect(0, 0, 256, 58);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(BRAND.logoText, 128, 22);
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#CCFBF1';
    ctx.fillText('SCAN & PAY · UPI', 128, 44);

    // Deterministic 15x15 QR matrix
    const qrX = 48;
    const qrY = 76;
    const cell = 10.6;
    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const on =
            r === 0 || r === 4 || c === 0 || c === 4 || (r === 2 && c === 2);
          if (on) {
            ctx.fillStyle = '#111827';
            ctx.fillRect(qrX + (c0 + c) * cell, qrY + (r0 + r) * cell, cell - 0.8, cell - 0.8);
          }
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, 10);
    drawFinder(10, 0);

    let hash = 2166136261;
    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) {
        if ((r < 6 && c < 6) || (r < 6 && c >= 9) || (r >= 9 && c < 6)) continue;
        hash = Math.imul(hash ^ (r * 37 + c * 19 + 7), 16777619);
        if ((hash & 1) === 1) {
          ctx.fillStyle = '#111827';
          ctx.fillRect(qrX + c * cell, qrY + r * cell, cell - 0.8, cell - 0.8);
        }
      }
    }

    ctx.fillStyle = BRAND.accentColor;
    ctx.fillRect(28, 258, 200, 38);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('BHIM · UPI · CARDS', 128, 278);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createReceiptPaperTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FAF8F2';
    ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#1E293B';
    ctx.font = '800 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(BRAND.logoText, 64, 24);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(14, 34, 100, 2);
    for (let y = 48; y < 208; y += 18) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(14, y, 56 + ((y * 7) % 24), 4);
      ctx.fillRect(88, y, 26, 4);
    }
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(14, 218, 100, 3);
    ctx.fillStyle = '#111827';
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText('PAID · GST', 64, 238);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawLivePosMonitor(
  ctx: CanvasRenderingContext2D,
  laneNumber: number,
  screen: GameScreen,
  checkoutPhase: CheckoutPhase,
  bill: BillSummary | null,
  totalCartLines: number,
  scannedCount: number,
): void {
  const w = 512;
  const h = 320;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, w, h);

  // Store logo header bar
  ctx.fillStyle = BRAND.primaryColor;
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${BRAND.logoText} POS  ·  LANE 0${laneNumber}`, 16, 23);

  const badgeLabel =
    laneNumber === 1 && screen === 'checkout'
      ? checkoutPhase === 'scanning'
        ? `SCAN ${scannedCount}/${totalCartLines}`
        : checkoutPhase === 'review'
          ? 'PAY READY'
          : checkoutPhase === 'processing'
            ? 'AUTH...'
            : 'APPROVED'
      : 'OPEN';

  ctx.fillStyle =
    laneNumber === 1 && screen === 'checkout' && checkoutPhase === 'success'
      ? '#10B981'
      : BRAND.primaryDark;
  ctx.fillRect(366, 9, 132, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 14px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(badgeLabel, 432, 23);

  // Left itemized list pane
  ctx.fillStyle = '#182433';
  ctx.fillRect(14, 58, 304, 246);
  // Right totals & status pane
  ctx.fillStyle = '#182433';
  ctx.fillRect(330, 58, 168, 246);

  if (laneNumber !== 1 || !bill || (screen !== 'checkout' && screen !== 'receipt')) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('READY FOR CHECKOUT', 28, 102);
    ctx.fillStyle = '#34D399';
    ctx.font = '800 26px "JetBrains Mono", monospace';
    ctx.fillText('INR · GST', 28, 152);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 15px "DM Sans", system-ui, sans-serif';
    ctx.fillText('UPI · Card · Cash', 28, 198);
    ctx.fillText(BRAND.storeName, 28, 228);

    ctx.fillStyle = BRAND.accentColor;
    ctx.fillRect(346, 236, 136, 48);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LANE OPEN', 414, 260);
    return;
  }

  // Table header
  ctx.fillStyle = '#111A26';
  ctx.fillRect(14, 58, 304, 28);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('ITEM', 24, 72);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', 308, 72);

  // Render the most recent 6 scanned lines cleanly
  const visibleLines = bill.items.slice(-6);
  visibleLines.forEach((line, i) => {
    const y = 104 + i * 32;
    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(16, y - 14, 300, 30);
    }
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 14px "DM Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    const label = `${line.name} ×${line.quantity}`;
    ctx.fillText(label.length > 22 ? `${label.slice(0, 21)}…` : label, 24, y);
    ctx.fillStyle = '#FCD34D';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(formatCurrency(line.lineSubtotal), 308, y);
  });

  if (visibleLines.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 14px "DM Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Scanning first item...', 26, 118);
  }

  // Right pane: exact live billing breakdown matching POSScreen
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillText(`UNITS: ${bill.itemCount}`, 344, 84);
  ctx.fillText(`GST: ${formatCurrency(bill.totalGst)}`, 344, 110);
  if (bill.discountAmount > 0) {
    ctx.fillStyle = '#34D399';
    ctx.fillText(`DISC: -${formatCurrency(bill.discountAmount)}`, 344, 136);
  }

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('GRAND TOTAL', 344, 184);

  ctx.fillStyle = '#FBBF24';
  ctx.font = '800 26px "JetBrains Mono", monospace';
  ctx.fillText(formatCurrency(bill.grandTotal), 344, 218, 144);

  ctx.fillStyle = checkoutPhase === 'success' ? '#10B981' : BRAND.primaryColor;
  ctx.fillRect(344, 248, 140, 40);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    checkoutPhase === 'success'
      ? 'PAID'
      : checkoutPhase === 'scanning'
        ? 'SCANNING'
        : 'PAY NOW',
    414,
    269,
  );
}

function drawCustomerPoleDisplay(
  ctx: CanvasRenderingContext2D,
  screen: GameScreen,
  lastItem: CartItem | null,
  grandTotal: number,
): void {
  ctx.fillStyle = '#071B18';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#134E4A';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 90);

  ctx.textBaseline = 'middle';
  if ((screen === 'checkout' || screen === 'receipt') && lastItem) {
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    const shortName =
      lastItem.product.name.length > 13
        ? `${lastItem.product.name.slice(0, 12)}…`
        : lastItem.product.name;
    ctx.fillText(shortName.toUpperCase(), 12, 30);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FDE047';
    ctx.fillText(formatCurrency(lastItem.product.price * lastItem.quantity, true), 244, 30);

    ctx.fillStyle = '#99F6E4';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TOTAL', 12, 68);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#34D399';
    ctx.fillText(formatCurrency(grandTotal), 244, 68);
  } else {
    ctx.fillStyle = '#34D399';
    ctx.font = '700 19px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(BRAND.storeName.toUpperCase(), 128, 34);
    ctx.fillStyle = '#99F6E4';
    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText('WELCOME · LANE 01', 128, 66);
  }
}

// ---------------------------------------------------------------------------
// Lane 1 Live Conveyor Belt Products + Live Monitor / Pole Display Updater
// ---------------------------------------------------------------------------

/**
 * Isolated Lane 1 live conveyor product renderer so adding items in the aisles
 * NEVER re-renders static POS counter geometry or Cashiers.
 * Reads `useCartStore` and `useGameStore` read-only and moves the currently
 * scanning item seamlessly from belt -> across glowing red scanner -> bagging area.
 */
function Lane1ConveyorItems() {
  const screen = useGameStore((s) => s.screen);
  const scannedLineCount = useGameStore((s) => s.scannedLineCount);
  const cartItems = useCartStore((s) => s.items);

  const unitBoxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const activeItemGroupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    return () => {
      unitBoxGeo.dispose();
    };
  }, [unitBoxGeo]);

  useFrame(() => {
    if (activeItemGroupRef.current && lane1CheckoutLive.isScanning) {
      activeItemGroupRef.current.position.set(
        lane1CheckoutLive.carriedItemLocalX,
        lane1CheckoutLive.carriedItemLocalY,
        lane1CheckoutLive.carriedItemLocalZ,
      );
      activeItemGroupRef.current.rotation.y =
        Math.sin(lane1CheckoutLive.scanCycleProgress * Math.PI) * 0.45;
    }
  });

  if ((screen !== 'checkout' && screen !== 'receipt') || cartItems.length === 0) {
    return null;
  }

  // Cap visible physical props on belt/bagging deck to 16 for crisp 60fps even with huge carts
  const visibleWindow = cartItems.slice(0, 16);

  return (
    <group name="pos-conveyor-items">
      {visibleWindow.map((entry, itemIdx) => {
        const isScanned = itemIdx < scannedLineCount;
        const isCurrentlyScanning =
          screen === 'checkout' &&
          itemIdx === scannedLineCount &&
          scannedLineCount < cartItems.length;

        const [w, h, d] = entry.product.dimensions;
        const sx = Math.min(0.22, w * 0.72);
        const sy = Math.min(0.24, h * 0.72);
        const sz = Math.min(0.2, d * 0.72);

        const labelTex = getProductLabelTexture(entry.product);

        if (isCurrentlyScanning) {
          return (
            <group
              key={`belt-${entry.product.id}`}
              ref={activeItemGroupRef}
              position={[0.18, 0.96 + sy * 0.5, -0.2]}
            >
              <mesh geometry={unitBoxGeo} scale={[sx, sy, sz]}>
                <meshStandardMaterial color={entry.product.primaryColor} roughness={0.42} />
              </mesh>
              <mesh position={[0, 0, sz * 0.51]} scale={[sx * 0.92, sy * 0.86, 1]}>
                <planeGeometry args={[1, 1]} />
                <meshStandardMaterial map={labelTex} roughness={0.38} />
              </mesh>
            </group>
          );
        }

        // Already-scanned items nest neatly on the stainless bagging deck (+Z);
        // upcoming items queue along the rubber conveyor belt (-Z) moving forward as scannedLineCount advances.
        const queueOffset = itemIdx - scannedLineCount;
        const zPos = isScanned
          ? 0.56 + (itemIdx % 4) * 0.23
          : Math.max(-1.62, -0.28 - (queueOffset - 1) * 0.28);
        const xPos = isScanned
          ? -0.24 + Math.floor(itemIdx / 4) * 0.2
          : -0.02 + ((itemIdx % 2) * 0.12 - 0.06);

        return (
          <group
            key={`belt-${entry.product.id}`}
            position={[xPos, 0.92 + sy * 0.5, zPos]}
            rotation={[0, isScanned ? (itemIdx % 3 - 1) * 0.2 : 0, 0]}
          >
            <mesh geometry={unitBoxGeo} scale={[sx, sy, sz]}>
              <meshStandardMaterial color={entry.product.primaryColor} roughness={0.42} />
            </mesh>
            <mesh position={[0, 0, sz * 0.51]} scale={[sx * 0.92, sy * 0.86, 1]}>
              <planeGeometry args={[1, 1]} />
              <meshStandardMaterial map={labelTex} roughness={0.38} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Isolated Lane 1 Live POS Monitor & Customer Pole Display updater.
 * Redraws the existing CanvasTextures in-place ONLY when billing/scan state changes,
 * guaranteeing exact agreement with `calculateBill` and zero per-frame texture work.
 */
function Lane1LiveDisplays({
  monitorCanvas,
  monitorTex,
  poleCanvas,
  poleTex,
}: {
  readonly monitorCanvas: HTMLCanvasElement;
  readonly monitorTex: THREE.CanvasTexture;
  readonly poleCanvas: HTMLCanvasElement;
  readonly poleTex: THREE.CanvasTexture;
}) {
  const screen = useGameStore((s) => s.screen);
  const checkoutPhase = useGameStore((s) => s.checkoutPhase);
  const scannedLineCount = useGameStore((s) => s.scannedLineCount);
  const appliedCoupon = useGameStore((s) => s.appliedCoupon);
  const items = useCartStore((s) => s.items);

  useEffect(() => {
    const scannedSlice = items.slice(0, Math.min(scannedLineCount, items.length));
    const bill = calculateBill(scannedSlice, appliedCoupon);

    const mCtx = monitorCanvas.getContext('2d');
    if (mCtx) {
      drawLivePosMonitor(
        mCtx,
        1,
        screen,
        checkoutPhase,
        bill,
        items.length,
        scannedLineCount,
      );
      monitorTex.needsUpdate = true;
    }

    const pCtx = poleCanvas.getContext('2d');
    if (pCtx) {
      const lastItem = scannedSlice.length > 0 ? scannedSlice[scannedSlice.length - 1] : null;
      drawCustomerPoleDisplay(pCtx, screen, lastItem, bill.grandTotal);
      poleTex.needsUpdate = true;
    }
  }, [
    monitorCanvas,
    monitorTex,
    poleCanvas,
    poleTex,
    screen,
    checkoutPhase,
    scannedLineCount,
    appliedCoupon,
    items,
  ]);

  return null;
}

// ---------------------------------------------------------------------------
// Impulse-Buy Shelf (gum, mints, chocolates) mounted at intake end of counter
// ---------------------------------------------------------------------------

const IMPULSE_COLORS: readonly string[] = [
  '#E11D48',
  '#F59E0B',
  '#0EA5E9',
  '#10B981',
  '#7C3AED',
  '#B45309',
];

function ImpulseBuyRack({
  unitBoxGeo,
}: {
  readonly unitBoxGeo: THREE.BoxGeometry;
}) {
  return (
    <group position={[-0.44, 0.9, -1.56]} name="pos-impulse-shelf">
      {/* Compact 3-tier metal rack frame */}
      <mesh position={[0, 0.22, 0]} geometry={unitBoxGeo} scale={[0.3, 0.44, 0.03]}>
        <meshStandardMaterial color="#1F2933" roughness={0.5} metalness={0.5} />
      </mesh>
      {[0.08, 0.22, 0.36].map((shelfY, tierIdx) => (
        <group key={`imp-tier-${tierIdx}`} position={[0, shelfY, 0.08]}>
          <mesh geometry={unitBoxGeo} scale={[0.3, 0.018, 0.14]}>
            <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.55} />
          </mesh>
          {/* Colorful gum packs & chocolate bars */}
          {[-0.09, -0.03, 0.03, 0.09].map((px, pIdx) => (
            <mesh
              key={`imp-item-${tierIdx}-${pIdx}`}
              position={[px, 0.042, 0.01]}
              geometry={unitBoxGeo}
              scale={[0.045, 0.068, 0.035]}
            >
              <meshStandardMaterial
                color={IMPULSE_COLORS[(tierIdx * 4 + pIdx) % IMPULSE_COLORS.length]}
                roughness={0.38}
              />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/**
 * Renders all 3 fully-detailed procedural POS checkout counters + animated Cashiers:
 * - Scrolling rubber conveyor belt (scrolls ONLY during scanning) + product-separator bar
 * - Flatbed barcode scanner with pulsing glowing red laser line
 * - Live POS monitor CanvasTexture (matching billing totals), POS keyboard, customer pole display
 * - Card/UPI terminal with glowing pin-pad during payment + acrylic UPI QR stand
 * - Thermal receipt printer feeding a visible printed paper strip + sliding cash drawer
 * - Bag holder with branded bags, handheld barcode gun in cradle, overhead "LANE X OPEN" light,
 *   cashier stool, anti-fatigue rubber mat, hand sanitizer, and impulse-buy rack.
 */
export const POSCounterArea = memo(function POSCounterArea({
  castShadows,
}: {
  readonly castShadows: boolean;
}) {
  const glowMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lane1LaserLineMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lane1ScannerGlassMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lane1PinPadMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const lane1CashDrawerRef = useRef<THREE.Group>(null);
  const lane1ReceiptPaperRef = useRef<THREE.Mesh>(null);
  const lane1HandReceiptRef = useRef<THREE.Mesh>(null);

  // Shared procedural geometries & textures (all disposed cleanly on unmount)
  const resources = useMemo(() => {
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const softRectShadowTex = createSoftShadowTexture('rect');
    const upiQrTex = createUpiQrStandTexture();
    const receiptPaperTex = createReceiptPaperTexture();
    const laneLightboxTextures = POS_LANES.map((l) => createLaneLightboxTexture(l.lane));

    // Lane 1 has its own conveyor texture so UV scrolling affects ONLY Lane 1 while scanning
    const lane1BeltTex = createConveyorBeltTexture();
    const staticBeltTex = createConveyorBeltTexture();

    // Live monitor + pole display canvases for Lane 1; static open textures for Lanes 2 & 3
    const lane1MonitorCanvas = document.createElement('canvas');
    lane1MonitorCanvas.width = 512;
    lane1MonitorCanvas.height = 320;
    const lane1MonitorTex = new THREE.CanvasTexture(lane1MonitorCanvas);
    lane1MonitorTex.colorSpace = THREE.SRGBColorSpace;
    const mCtx = lane1MonitorCanvas.getContext('2d');
    if (mCtx) {
      drawLivePosMonitor(mCtx, 1, 'playing', 'scanning', null, 0, 0);
      lane1MonitorTex.needsUpdate = true;
    }

    const staticMonitorTextures = [2, 3].map((laneNum) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 320;
      const ctx = c.getContext('2d');
      if (ctx) {
        drawLivePosMonitor(ctx, laneNum, 'playing', 'scanning', null, 0, 0);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    });

    const lane1PoleCanvas = document.createElement('canvas');
    lane1PoleCanvas.width = 256;
    lane1PoleCanvas.height = 96;
    const lane1PoleTex = new THREE.CanvasTexture(lane1PoleCanvas);
    lane1PoleTex.colorSpace = THREE.SRGBColorSpace;
    const pCtx = lane1PoleCanvas.getContext('2d');
    if (pCtx) {
      drawCustomerPoleDisplay(pCtx, 'playing', null, 0);
      lane1PoleTex.needsUpdate = true;
    }

    const staticPoleCanvas = document.createElement('canvas');
    staticPoleCanvas.width = 256;
    staticPoleCanvas.height = 96;
    const spCtx = staticPoleCanvas.getContext('2d');
    if (spCtx) {
      drawCustomerPoleDisplay(spCtx, 'playing', null, 0);
    }
    const staticPoleTex = new THREE.CanvasTexture(staticPoleCanvas);
    staticPoleTex.colorSpace = THREE.SRGBColorSpace;
    staticPoleTex.needsUpdate = true;

    return {
      unitBoxGeo,
      softRectShadowTex,
      upiQrTex,
      receiptPaperTex,
      laneLightboxTextures,
      lane1BeltTex,
      staticBeltTex,
      lane1MonitorCanvas,
      lane1MonitorTex,
      staticMonitorTextures,
      lane1PoleCanvas,
      lane1PoleTex,
      staticPoleTex,
    };
  }, []);

  useEffect(() => {
    return () => {
      resources.unitBoxGeo.dispose();
      resources.softRectShadowTex.dispose();
      resources.upiQrTex.dispose();
      resources.receiptPaperTex.dispose();
      resources.laneLightboxTextures.forEach((t) => t.dispose());
      resources.lane1BeltTex.dispose();
      resources.staticBeltTex.dispose();
      resources.lane1MonitorTex.dispose();
      resources.staticMonitorTextures.forEach((t) => t.dispose());
      resources.lane1PoleTex.dispose();
      resources.staticPoleTex.dispose();
    };
  }, [resources]);

  // Per-frame procedural animation for Lane 1 POS counter mechanics (strictly ref-driven, 0 allocations)
  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);

    if (glowMatRef.current) {
      glowMatRef.current.emissiveIntensity = 0.9 + Math.sin(clock.elapsedTime * 2.4) * 0.26;
    }

    // 1. Conveyor belt texture scrolls ONLY while Lane 1 is actively scanning
    if (lane1CheckoutLive.conveyorScrolling) {
      resources.lane1BeltTex.offset.y = (resources.lane1BeltTex.offset.y - dt * 0.95) % 1;
    }

    // 2. Flatbed barcode scanner glowing red laser line pulse on each scan
    const flash = lane1CheckoutLive.scannerFlash;
    if (lane1LaserLineMatRef.current) {
      lane1LaserLineMatRef.current.emissiveIntensity = 1.2 + flash * 3.8;
    }
    if (lane1ScannerGlassMatRef.current) {
      lane1ScannerGlassMatRef.current.emissiveIntensity = 0.15 + flash * 1.1;
    }

    // 3. Card / UPI terminal pin-pad illuminates brightly when payment starts
    if (lane1PinPadMatRef.current) {
      const targetGlow = lane1CheckoutLive.pinPadLit
        ? 1.55 + Math.sin(clock.elapsedTime * 5.0) * 0.25
        : 0.14;
      lane1PinPadMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        lane1PinPadMatRef.current.emissiveIntensity,
        targetGlow,
        8,
        dt,
      );
    }

    // 4. Cash drawer slides smoothly open on cashier side (+X) during Cash payment
    if (lane1CashDrawerRef.current) {
      const targetX = lane1CheckoutLive.cashDrawerOpen ? 0.52 : 0.28;
      lane1CashDrawerRef.current.position.x = THREE.MathUtils.damp(
        lane1CashDrawerRef.current.position.x,
        targetX,
        9,
        dt,
      );
    }

    // 5. Thermal receipt printer feeds a visible white printed paper strip upward
    if (lane1ReceiptPaperRef.current) {
      const feed = lane1CheckoutLive.receiptFeedProgress;
      const showOnPrinter = feed > 0.02 && !lane1CheckoutLive.handingReceipt;
      lane1ReceiptPaperRef.current.visible = showOnPrinter;
      if (showOnPrinter) {
        const len = Math.max(0.01, feed * 0.16);
        lane1ReceiptPaperRef.current.scale.set(1, len, 1);
        lane1ReceiptPaperRef.current.position.y = 0.112 + len * 0.5;
      }
    }

    // 6. Extended paper receipt strip in cashier's right hand during receipt handoff
    if (lane1HandReceiptRef.current) {
      lane1HandReceiptRef.current.visible = lane1CheckoutLive.handingReceipt;
    }
  });

  const zoneWidth = CHECKOUT_ZONE.maxX - CHECKOUT_ZONE.minX;
  const zoneDepth = CHECKOUT_ZONE.maxZ - CHECKOUT_ZONE.minZ;
  const zoneCenterX = (CHECKOUT_ZONE.minX + CHECKOUT_ZONE.maxX) * 0.5;
  const zoneCenterZ = (CHECKOUT_ZONE.minZ + CHECKOUT_ZONE.maxZ) * 0.5;

  return (
    <group name="pos-checkout-area">
      {/* Live CanvasTexture updater for Lane 1 POS monitor & customer pole display */}
      <Lane1LiveDisplays
        monitorCanvas={resources.lane1MonitorCanvas}
        monitorTex={resources.lane1MonitorTex}
        poleCanvas={resources.lane1PoleCanvas}
        poleTex={resources.lane1PoleTex}
      />

      {/* Glowing Checkout Floor Zone Decal (Y = 0.014) */}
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

      {/* 3 Individual Detailed POS Checkout Counters + Rigged Cashiers */}
      {POS_LANES.map((config, idx) => {
        const isLane1 = config.lane === 1;
        const monitorTex = isLane1
          ? resources.lane1MonitorTex
          : resources.staticMonitorTextures[idx - 1];
        const poleTex = isLane1 ? resources.lane1PoleTex : resources.staticPoleTex;
        const beltTex = isLane1 ? resources.lane1BeltTex : resources.staticBeltTex;

        return (
          <group key={`pos-lane-${config.lane}`} position={[config.x, 0, 13.2]}>
            {/* Soft feathered ground contact shadow (Y = 0.004) */}
            <mesh position={[0.12, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[2.4, 4.55]} />
              <meshBasicMaterial
                map={resources.softRectShadowTex}
                transparent
                opacity={0.78}
                depthWrite={false}
                polygonOffset
                polygonOffsetFactor={-1}
                polygonOffsetUnits={-1}
              />
            </mesh>

            {/* Main Counter Cabinet (raised +0.004 so bottom never Z-fights floor) */}
            <RoundedBox
              args={[1.18, 0.88, 3.7]}
              radius={0.045}
              position={[0, 0.444, 0]}
              castShadow={castShadows}
            >
              <meshStandardMaterial color="#2C353D" roughness={0.56} metalness={0.22} />
            </RoundedBox>
            {/* Warm wood customer-side apron panel + brand accent trim */}
            <RoundedBox args={[0.07, 0.72, 3.5]} radius={0.02} position={[-0.59, 0.444, 0]}>
              <meshStandardMaterial color="#B58352" roughness={0.74} metalness={0.04} />
            </RoundedBox>
            <mesh position={[-0.63, 0.82, 0]} geometry={resources.unitBoxGeo} scale={[0.03, 0.06, 3.55]}>
              <meshStandardMaterial color={BRAND.primaryColor} roughness={0.35} />
            </mesh>

            {/* Textured Matte Rubber Conveyor Belt (UV scrolls ONLY while Lane 1 scans) */}
            <mesh position={[0.02, 0.9, -0.82]}>
              <boxGeometry args={[0.62, 0.04, 1.72]} />
              <meshStandardMaterial map={beltTex} roughness={0.92} metalness={0.04} />
            </mesh>
            {/* Next-Customer Triangular Product-Separator Bar */}
            <mesh
              position={[0.02, 0.942, -1.52]}
              rotation={[0, 0, Math.PI / 2]}
            >
              <cylinderGeometry args={[0.028, 0.028, 0.48, 3]} />
              <meshStandardMaterial color={BRAND.accentColor} roughness={0.42} />
            </mesh>

            {/* Flatbed Barcode Scanner + Glowing Red Laser Line */}
            <group position={[0.08, 0.905, 0.14]}>
              {/* Dark stainless scanner surround */}
              <mesh geometry={resources.unitBoxGeo} scale={[0.34, 0.022, 0.32]}>
                <meshStandardMaterial color="#1E293B" roughness={0.32} metalness={0.75} />
              </mesh>
              {/* Flush optical glass window */}
              <mesh position={[0, 0.012, 0]} geometry={resources.unitBoxGeo} scale={[0.26, 0.008, 0.24]}>
                <meshStandardMaterial
                  ref={isLane1 ? lane1ScannerGlassMatRef : undefined}
                  color="#0B1220"
                  emissive="#EF4444"
                  emissiveIntensity={0.18}
                  roughness={0.08}
                  metalness={0.3}
                />
              </mesh>
              {/* Thin glowing red laser scan line (pulses intensely on each scan beep) */}
              <mesh position={[0, 0.019, 0]} geometry={resources.unitBoxGeo} scale={[0.23, 0.005, 0.012]}>
                <meshStandardMaterial
                  ref={isLane1 ? lane1LaserLineMatRef : undefined}
                  color="#FF4D4D"
                  emissive="#EF4444"
                  emissiveIntensity={1.2}
                  toneMapped={false}
                />
              </mesh>
            </group>

            {/* Brushed Stainless Steel Bagging Area Deck */}
            <mesh position={[0.0, 0.9, 1.08]} geometry={resources.unitBoxGeo} scale={[1.04, 0.042, 1.38]}>
              <meshStandardMaterial color="#CBD5E1" roughness={0.2} metalness={0.86} />
            </mesh>

            {/* Bag Holder Rack + Translucent Branded Carry Bags */}
            <group position={[-0.14, 0.92, 1.62]} name="pos-bag-holder">
              <mesh position={[-0.14, 0.16, 0]} geometry={resources.unitBoxGeo} scale={[0.02, 0.32, 0.02]}>
                <meshStandardMaterial color="#94A3B8" roughness={0.22} metalness={0.9} />
              </mesh>
              <mesh position={[0.14, 0.16, 0]} geometry={resources.unitBoxGeo} scale={[0.02, 0.32, 0.02]}>
                <meshStandardMaterial color="#94A3B8" roughness={0.22} metalness={0.9} />
              </mesh>
              <mesh position={[0, 0.31, 0]} geometry={resources.unitBoxGeo} scale={[0.3, 0.02, 0.02]}>
                <meshStandardMaterial color="#94A3B8" roughness={0.22} metalness={0.9} />
              </mesh>
              {/* Hanging carry bags */}
              <mesh position={[0, 0.15, -0.02]} geometry={resources.unitBoxGeo} scale={[0.24, 0.28, 0.045]}>
                <meshStandardMaterial color="#F4F2EC" roughness={0.55} transparent opacity={0.92} />
              </mesh>
              <mesh position={[0, 0.15, -0.044]} geometry={resources.unitBoxGeo} scale={[0.2, 0.07, 0.005]}>
                <meshStandardMaterial color={BRAND.primaryColor} roughness={0.45} />
              </mesh>
            </group>

            {/* POS Computer: Live Monitor + Compact POS Keyboard */}
            <group position={[0.3, 0.9, 0.56]} rotation={[0, -1.78, 0]}>
              <mesh position={[0, 0.13, 0]}>
                <cylinderGeometry args={[0.028, 0.042, 0.26, 10]} />
                <meshStandardMaterial color="#1E293B" roughness={0.32} metalness={0.78} />
              </mesh>
              <RoundedBox args={[0.48, 0.32, 0.04]} radius={0.014} position={[0, 0.35, 0]} rotation={[-0.18, 0, 0]}>
                <meshStandardMaterial color="#0F172A" roughness={0.35} metalness={0.5} />
              </RoundedBox>
              <mesh position={[0, 0.35, 0.023]} rotation={[-0.18, 0, 0]}>
                <planeGeometry args={[0.44, 0.275]} />
                <meshStandardMaterial
                  map={monitorTex}
                  emissive="#FFFFFF"
                  emissiveMap={monitorTex}
                  emissiveIntensity={0.52}
                  roughness={0.18}
                />
              </mesh>
            </group>

            {/* Mechanical POS Keyboard next to monitor base */}
            <group position={[0.38, 0.915, 0.38]} rotation={[0, -Math.PI / 2, 0]}>
              <mesh geometry={resources.unitBoxGeo} scale={[0.22, 0.024, 0.12]}>
                <meshStandardMaterial color="#1E293B" roughness={0.5} />
              </mesh>
              <mesh position={[0, 0.015, 0]} geometry={resources.unitBoxGeo} scale={[0.19, 0.01, 0.095]}>
                <meshStandardMaterial color="#475569" roughness={0.62} />
              </mesh>
            </group>

            {/* Customer-Facing Pole Display (offset to z=0.96 so main live POS monitor is 100% unobstructed) */}
            <group position={[-0.3, 0.9, 0.96]} rotation={[0, -Math.PI / 2 - 0.22, 0]}>
              <mesh position={[0, 0.22, 0]}>
                <cylinderGeometry args={[0.016, 0.024, 0.44, 8]} />
                <meshStandardMaterial color="#334155" roughness={0.3} metalness={0.8} />
              </mesh>
              <RoundedBox args={[0.28, 0.12, 0.04]} radius={0.01} position={[0, 0.46, 0]}>
                <meshStandardMaterial color="#0F172A" roughness={0.38} />
              </RoundedBox>
              <mesh position={[0, 0.46, 0.022]}>
                <planeGeometry args={[0.25, 0.092]} />
                <meshStandardMaterial
                  map={poleTex}
                  emissive="#FFFFFF"
                  emissiveMap={poleTex}
                  emissiveIntensity={0.62}
                  roughness={0.2}
                />
              </mesh>
            </group>

            {/* Card / UPI Payment Terminal with Backlit Pin-Pad + Acrylic UPI QR Stand */}
            <group position={[-0.36, 0.9, -0.02]}>
              {/* Angled Card / EDC Machine */}
              <group position={[0, 0.055, -0.08]} rotation={[0, -Math.PI / 2, 0]}>
                <RoundedBox args={[0.11, 0.055, 0.17]} radius={0.012} rotation={[0.35, 0, 0]}>
                  <meshStandardMaterial color="#1E293B" roughness={0.42} metalness={0.25} />
                </RoundedBox>
                {/* Glowing Pin-Pad & Screen (illuminates brightly when payment starts) */}
                <mesh
                  position={[0, 0.032, -0.008]}
                  rotation={[-Math.PI / 2 + 0.35, 0, 0]}
                >
                  <planeGeometry args={[0.085, 0.12]} />
                  <meshStandardMaterial
                    ref={isLane1 ? lane1PinPadMatRef : undefined}
                    color="#0F172A"
                    emissive="#14B8A6"
                    emissiveIntensity={0.14}
                    toneMapped={false}
                  />
                </mesh>
              </group>

              {/* Upright Acrylic UPI QR-Code Stand */}
              <group position={[0.02, 0.105, 0.12]} rotation={[0, -Math.PI / 2 - 0.15, 0]}>
                <mesh position={[0, -0.095, 0]} geometry={resources.unitBoxGeo} scale={[0.13, 0.018, 0.07]}>
                  <meshStandardMaterial color={BRAND.primaryDark} roughness={0.35} />
                </mesh>
                <mesh rotation={[-0.18, 0, 0]} geometry={resources.unitBoxGeo} scale={[0.125, 0.18, 0.01]}>
                  <meshStandardMaterial color="#F8FAFC" roughness={0.25} />
                </mesh>
                <mesh position={[0, 0, 0.006]} rotation={[-0.18, 0, 0]}>
                  <planeGeometry args={[0.115, 0.165]} />
                  <meshStandardMaterial map={resources.upiQrTex} roughness={0.3} />
                </mesh>
              </group>
            </group>

            {/* Thermal Receipt Printer + Animated Paper Strip */}
            <group position={[0.34, 0.9, -0.08]}>
              <RoundedBox args={[0.15, 0.11, 0.17]} radius={0.015} position={[0, 0.055, 0]}>
                <meshStandardMaterial color="#182026" roughness={0.45} metalness={0.25} />
              </RoundedBox>
              <mesh position={[0, 0.112, 0]} geometry={resources.unitBoxGeo} scale={[0.09, 0.008, 0.014]}>
                <meshStandardMaterial color="#090D11" roughness={0.8} />
              </mesh>
              {isLane1 && (
                <mesh
                  ref={lane1ReceiptPaperRef}
                  visible={false}
                  position={[0, 0.115, 0]}
                  rotation={[0, -Math.PI / 2, 0]}
                >
                  <planeGeometry args={[0.072, 1]} />
                  <meshStandardMaterial
                    map={resources.receiptPaperTex}
                    side={THREE.DoubleSide}
                    roughness={0.78}
                  />
                </mesh>
              )}
            </group>

            {/* Handed-Out Receipt Strip held toward shopper during receipt handoff */}
            {isLane1 && (
              <mesh
                ref={lane1HandReceiptRef}
                visible={false}
                position={[0.14, 1.15, 0.12]}
                rotation={[0.25, -Math.PI / 2, 0.18]}
              >
                <planeGeometry args={[0.075, 0.15]} />
                <meshStandardMaterial
                  map={resources.receiptPaperTex}
                  side={THREE.DoubleSide}
                  roughness={0.78}
                />
              </mesh>
            )}

            {/* Under-Counter Cash Drawer (slides open during Cash payment) */}
            <group
              ref={isLane1 ? lane1CashDrawerRef : undefined}
              position={[0.28, 0.78, 0.56]}
            >
              <mesh geometry={resources.unitBoxGeo} scale={[0.42, 0.1, 0.44]}>
                <meshStandardMaterial color="#1E252C" roughness={0.45} metalness={0.62} />
              </mesh>
              {/* Inner currency compartment tray visible when open */}
              <mesh position={[0.04, 0.032, 0]} geometry={resources.unitBoxGeo} scale={[0.32, 0.04, 0.38]}>
                <meshStandardMaterial color="#0F172A" roughness={0.7} />
              </mesh>
              {/* Crisp INR note stacks inside drawer */}
              <mesh position={[0.08, 0.055, -0.09]} geometry={resources.unitBoxGeo} scale={[0.12, 0.015, 0.07]}>
                <meshStandardMaterial color="#84CC16" roughness={0.7} />
              </mesh>
              <mesh position={[0.08, 0.055, 0.02]} geometry={resources.unitBoxGeo} scale={[0.12, 0.015, 0.07]}>
                <meshStandardMaterial color="#F59E0B" roughness={0.7} />
              </mesh>
              {/* Chrome handle on cashier-facing front (+X) */}
              <mesh position={[0.218, 0, 0]} geometry={resources.unitBoxGeo} scale={[0.018, 0.018, 0.14]}>
                <meshStandardMaterial color="#CBD5E1" roughness={0.2} metalness={0.9} />
              </mesh>
            </group>

            {/* Handheld Barcode Gun Resting in Desk Cradle */}
            <group position={[0.42, 0.9, 0.22]} rotation={[0, -0.35, 0]}>
              <mesh position={[0, 0.015, 0]} geometry={resources.unitBoxGeo} scale={[0.08, 0.03, 0.1]}>
                <meshStandardMaterial color="#1E293B" roughness={0.5} />
              </mesh>
              {/* Pistol grip */}
              <mesh position={[0, 0.08, 0.01]} rotation={[0.32, 0, 0]}>
                <cylinderGeometry args={[0.016, 0.02, 0.13, 8]} />
                <meshStandardMaterial color="#111827" roughness={0.55} />
              </mesh>
              {/* Scanner head */}
              <mesh position={[0, 0.145, -0.03]} rotation={[0.15, 0, 0]} geometry={resources.unitBoxGeo} scale={[0.052, 0.046, 0.095]}>
                <meshStandardMaterial color="#1F2937" roughness={0.42} />
              </mesh>
              <mesh position={[0, 0.145, -0.079]} geometry={resources.unitBoxGeo} scale={[0.034, 0.014, 0.008]}>
                <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={1.2} />
              </mesh>
            </group>

            {/* Hand Sanitizer Pump Bottle */}
            <group position={[0.4, 0.9, -0.34]}>
              <mesh position={[0, 0.075, 0]}>
                <cylinderGeometry args={[0.034, 0.036, 0.15, 10]} />
                <meshStandardMaterial color="#E0F2FE" roughness={0.22} transparent opacity={0.86} />
              </mesh>
              <mesh position={[0, 0.165, 0]}>
                <cylinderGeometry args={[0.012, 0.015, 0.03, 8]} />
                <meshStandardMaterial color="#FFFFFF" roughness={0.4} />
              </mesh>
              <mesh position={[0.018, 0.18, 0]} geometry={resources.unitBoxGeo} scale={[0.042, 0.012, 0.014]}>
                <meshStandardMaterial color="#FFFFFF" roughness={0.4} />
              </mesh>
            </group>

            {/* Impulse-Buy Shelf (Gum / Chocolates) */}
            <ImpulseBuyRack unitBoxGeo={resources.unitBoxGeo} />

            {/* Illuminated Overhead "LANE X OPEN" 4-Sided Lightbox & Green Status Beacon */}
            <group position={[0.36, 0.88, -1.66]}>
              <mesh position={[0, 0.72, 0]}>
                <cylinderGeometry args={[0.024, 0.024, 1.44, 10]} />
                <meshStandardMaterial color="#94A3B8" roughness={0.2} metalness={0.88} />
              </mesh>
              <RoundedBox args={[0.32, 0.28, 0.32]} radius={0.024} position={[0, 1.54, 0]}>
                <meshStandardMaterial color={BRAND.primaryDark} roughness={0.35} />
              </RoundedBox>
              {/* Readable "LANE X OPEN" panels facing customer (-X), aisles (-Z/+Z), and staff (+X) */}
              <mesh position={[-0.163, 1.54, 0]} rotation={[0, -Math.PI / 2, 0]}>
                <planeGeometry args={[0.27, 0.23]} />
                <meshStandardMaterial
                  map={resources.laneLightboxTextures[idx]}
                  emissive="#FFFFFF"
                  emissiveMap={resources.laneLightboxTextures[idx]}
                  emissiveIntensity={0.7}
                  roughness={0.22}
                />
              </mesh>
              <mesh position={[0, 1.54, 0.163]}>
                <planeGeometry args={[0.27, 0.23]} />
                <meshStandardMaterial
                  map={resources.laneLightboxTextures[idx]}
                  emissive="#FFFFFF"
                  emissiveMap={resources.laneLightboxTextures[idx]}
                  emissiveIntensity={0.7}
                  roughness={0.22}
                />
              </mesh>
              <mesh position={[0, 1.54, -0.163]} rotation={[0, Math.PI, 0]}>
                <planeGeometry args={[0.27, 0.23]} />
                <meshStandardMaterial
                  map={resources.laneLightboxTextures[idx]}
                  emissive="#FFFFFF"
                  emissiveMap={resources.laneLightboxTextures[idx]}
                  emissiveIntensity={0.7}
                  roughness={0.22}
                />
              </mesh>
              {/* Glowing Green "OPEN" Beacon */}
              <mesh position={[0, 1.72, 0]}>
                <cylinderGeometry args={[0.065, 0.065, 0.075, 12]} />
                <meshStandardMaterial
                  color="#34D399"
                  emissive="#10B981"
                  emissiveIntensity={1.7}
                  toneMapped={false}
                />
              </mesh>
            </group>

            {/* Anti-Fatigue Rubber Mat directly beneath Cashier's feet */}
            <RoundedBox
              args={[0.56, 0.016, 1.06]}
              radius={0.006}
              position={[0.78, 0.01, 0.18]}
            >
              <meshStandardMaterial color="#181C20" roughness={0.95} metalness={0.02} />
            </RoundedBox>

            {/* Ergonomic Cashier Stool tucked cleanly behind Cashier */}
            <group position={[1.12, 0, 0.26]} name="pos-cashier-stool">
              <mesh position={[0, 0.03, 0]}>
                <cylinderGeometry args={[0.22, 0.24, 0.04, 10]} />
                <meshStandardMaterial color="#1E293B" roughness={0.45} metalness={0.65} />
              </mesh>
              <mesh position={[0, 0.34, 0]}>
                <cylinderGeometry args={[0.025, 0.028, 0.6, 10]} />
                <meshStandardMaterial color="#94A3B8" roughness={0.22} metalness={0.88} />
              </mesh>
              {/* Chrome footrest ring */}
              <mesh position={[0, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.16, 0.012, 6, 16]} />
                <meshStandardMaterial color="#CBD5E1" roughness={0.2} metalness={0.9} />
              </mesh>
              {/* Cushioned seat */}
              <mesh position={[0, 0.65, 0]}>
                <cylinderGeometry args={[0.17, 0.16, 0.065, 14]} />
                <meshStandardMaterial color="#27323F" roughness={0.78} />
              </mesh>
            </group>

            {/* Isolated Live Conveyor & Bagging Products on Active Lane 1 */}
            {isLane1 && <Lane1ConveyorItems />}

            {/* Fully Rigged & Animated Indian Cashier NPC */}
            <CashierNPC
              position={[0.76, 0.016, 0.18]}
              rotationY={-Math.PI / 2}
              name={config.cashierName}
              skinColor={config.skin}
              hairColor={config.hair}
              hairStyle={config.hairStyle}
              beard={config.beard}
              heightScale={config.heightScale}
              cap={config.cap}
              lanyard={config.lanyard}
              phaseOffset={idx * 2.3 + 0.4}
              isActiveCheckoutLane={isLane1}
              castShadows={castShadows}
            />
          </group>
        );
      })}
    </group>
  );
});
