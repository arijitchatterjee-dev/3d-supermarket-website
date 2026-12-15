import * as THREE from 'three';
import type { Product } from '../types';
import { getProductPricing } from './pricing';

/**
 * Module-level GPU texture caches keyed strictly by `product.id`.
 * Caching edge case: every shelf instance of the same product shares ONE
 * CanvasTexture (and material) so 250+ stocked items only allocate ~26 label
 * textures and ~26 shelf-edge price tag textures in VRAM.
 * Always call `disposeProductTextureCache()` when `ProductCatalog3D` unmounts
 * to release GPU memory cleanly without leaking across remounts.
 */
const labelTextureCache = new Map<string, THREE.CanvasTexture>();
const shelfTagTextureCache = new Map<string, THREE.CanvasTexture>();
let saleWobblerTexture: THREE.CanvasTexture | null = null;

function createFallbackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Estimates relative luminance of a hex color to guarantee readable contrast
 * for overlaid brand typography and badges.
 */
function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return true;
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.48;
}

/**
 * Word-wraps a string into at most `maxLines` lines fitting within `maxWidth` pixels.
 */
function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (maxLines <= 1) return [words.join(' ')];

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    // On the last allowed line, keep all remaining words so fillText's maxWidth compresses cleanly
    if (lines.length === maxLines - 1) {
      current = current ? `${current} ${word}` : word;
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(word);
        current = '';
      }
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

/**
 * Draws the authentic Indian FSSAI Veg / Non-Veg square-and-dot symbol on a 2D canvas.
 */
function drawFssaiDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  isVeg: boolean,
): void {
  const color = isVeg ? '#15803D' : '#991B1B';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, Math.round(size * 0.1));
  ctx.strokeRect(x + 1, y + 1, size - 2, size - 2);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size * 0.27, 0, Math.PI * 2);
  ctx.fill();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Returns a cached procedural packaging label `CanvasTexture` for a product:
 * - Brand colour band with uppercase fictional brand mark
 * - Bold product name & pack size badge
 * - FSSAI veg/non-veg square-dot indicator for food (`isVeg !== null`)
 * - Subtle retail stripe & barcode graphic for crisp close-up realism
 */
export function getProductLabelTexture(
  product: Product,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const existing = labelTextureCache.get(product.id);
  if (existing) {
    return existing;
  }

  if (typeof document === 'undefined') {
    const fallback = createFallbackTexture();
    labelTextureCache.set(product.id, fallback);
    return fallback;
  }

  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    const fallback = createFallbackTexture();
    labelTextureCache.set(product.id, fallback);
    return fallback;
  }

  // 1. Base packaging fill with subtle soft studio sheen
  ctx.fillStyle = product.primaryColor;
  ctx.fillRect(0, 0, W, H);
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // 2. Top Brand Colour Band
  const bandH = 122;
  ctx.fillStyle = product.accentColor;
  ctx.fillRect(0, 0, W, bandH);
  // Crisp thin gold/white trim separator
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(0, bandH, W, 6);

  const brandTextColor = isDarkHex(product.accentColor) ? '#FFFFFF' : '#111827';
  ctx.fillStyle = brandTextColor;
  ctx.font = '800 38px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(product.brand.toUpperCase(), W / 2, bandH * 0.52, W - 48);

  // 3. Center High-Contrast Product Title Card
  const cardX = 28;
  const cardY = 152;
  const cardW = W - 56;
  const cardH = 228;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 22);
  ctx.fillStyle = 'rgba(252, 250, 245, 0.96)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Product Name (up to 2 crisp wrapped lines)
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 46px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const nameLines = wrapCanvasText(ctx, product.name, cardW - 44, 2);
  const startY = nameLines.length === 1 ? cardY + 46 : cardY + 26;
  nameLines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, startY + idx * 54, cardW - 40);
  });

  // Optional crisp tagline / highlight inside card
  const highlight = product.nutritionHighlights?.[0] ?? product.shortDescription;
  ctx.fillStyle = '#475569';
  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(highlight, W / 2, cardY + cardH - 52, cardW - 48);

  // 4. Bottom Strip: Pack Size Pill (left) + FSSAI Veg/Non-Veg Dot (right) + Mini Barcode
  const footerY = 408;

  // Pack Size Badge
  drawRoundedRect(ctx, 28, footerY, 198, 72, 16);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 34px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(product.size, 28 + 99, footerY + 37, 178);

  // Mini retail barcode bars in center-bottom
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  drawRoundedRect(ctx, 244, footerY + 8, 152, 56, 8);
  ctx.fill();
  ctx.fillStyle = '#1E293B';
  for (let b = 0; b < 18; b++) {
    const barW = (b * 7 + product.sku.charCodeAt(b % product.sku.length)) % 3 === 0 ? 5 : 2.5;
    ctx.fillRect(256 + b * 7.2, footerY + 16, barW, 40);
  }

  // Authentic FSSAI Veg / Non-Veg Square-Dot Icon for food products
  if (product.isVeg !== null) {
    drawFssaiDot(ctx, W - 94, footerY + 6, 62, product.isVeg);
  } else {
    // Non-food household care badge
    drawRoundedRect(ctx, W - 102, footerY + 8, 74, 56, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CARE', W - 65, footerY + 37);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  labelTextureCache.set(product.id, texture);
  return texture;
}

/**
 * Returns a cached high-contrast shelf-edge price tag `CanvasTexture` (512x200)
 * engineered for sharp legibility at 2m:
 * - Large selling price (₹)
 * - Struck-through MRP + vibrant discount badge (when discounted)
 * - Small derived unit price label (e.g. "₹24 / 100 g")
 */
export function getShelfTagTexture(
  product: Product,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const existing = shelfTagTextureCache.get(product.id);
  if (existing) {
    return existing;
  }

  if (typeof document === 'undefined') {
    const fallback = createFallbackTexture();
    shelfTagTextureCache.set(product.id, fallback);
    return fallback;
  }

  const W = 512;
  const H = 200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    const fallback = createFallbackTexture();
    shelfTagTextureCache.set(product.id, fallback);
    return fallback;
  }

  const pricing = getProductPricing(product);

  // Crisp paper-white card with subtle dark outline
  ctx.fillStyle = '#FCFBF6';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  // Top brand/category accent strip
  ctx.fillStyle = product.accentColor;
  ctx.fillRect(6, 6, W - 12, 12);

  // Top title row: Product Name + Size
  ctx.fillStyle = '#1E293B';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${product.name} · ${product.size}`, 20, 24, W - 76);

  if (product.isVeg !== null) {
    drawFssaiDot(ctx, W - 46, 24, 24, product.isVeg);
  }

  // Main Selling Price (large & bold, high contrast at 2m)
  ctx.fillStyle = product.stock <= 0 ? '#991B1B' : '#0F172A';
  ctx.font = '900 84px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`₹${product.price}`, 18, 108, 250);

  // Right column: MRP struck through + Discount Badge
  if (pricing.discountPercent > 0) {
    // Discount badge pill (bright retail red/amber)
    drawRoundedRect(ctx, 294, 58, 196, 48, 10);
    ctx.fillStyle = '#DC2626';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${pricing.discountPercent}% OFF`, 294 + 98, 83);

    // MRP struck through right beneath the discount badge
    const mrpText = `MRP ₹${product.mrp}`;
    ctx.fillStyle = '#64748B';
    ctx.font = '700 28px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const mrpCenterX = 294 + 98;
    const mrpY = 128;
    ctx.fillText(mrpText, mrpCenterX, mrpY);
    const measuredW = Math.min(180, ctx.measureText(mrpText).width);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(mrpCenterX - measuredW / 2 - 4, mrpY + 2);
    ctx.lineTo(mrpCenterX + measuredW / 2 + 4, mrpY - 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#475569';
    ctx.font = '700 26px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`MRP ₹${product.mrp}`, W - 22, 98);
  }

  // Bottom bar: Derived Unit Price (small) + Brand
  ctx.fillStyle = '#EFECE2';
  ctx.fillRect(6, H - 40, W - 12, 34);
  ctx.fillStyle = '#334155';
  ctx.font = '700 22px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(pricing.unitPriceLabel, 20, H - 23);

  ctx.fillStyle = '#64748B';
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(product.brand.toUpperCase(), W - 20, H - 23, 210);

  // Out-of-stock red stamp if stock === 0
  if (product.stock <= 0) {
    ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
    ctx.fillRect(10, 74, W - 20, 52);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OUT OF STOCK', W / 2, 100);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  shelfTagTextureCache.set(product.id, texture);
  return texture;
}

/**
 * Returns a cached circular retail "SALE" wobbler flag texture (256x256, alpha cutout).
 */
export function getSaleWobblerTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  if (saleWobblerTexture) {
    return saleWobblerTexture;
  }

  if (typeof document === 'undefined') {
    saleWobblerTexture = createFallbackTexture();
    return saleWobblerTexture;
  }

  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    saleWobblerTexture = createFallbackTexture();
    return saleWobblerTexture;
  }

  ctx.clearRect(0, 0, S, S);

  // Crisp 12-point retail starburst silhouette
  const cx = S / 2;
  const cy = S / 2;
  const spikes = 14;
  const outerR = 118;
  const innerR = 96;

  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / spikes;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.strokeStyle = '#FEF08A';
  ctx.lineWidth = 8;
  ctx.stroke();

  // Inner accent ring
  ctx.beginPath();
  ctx.arc(cx, cy, 80, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#FEF08A';
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SUPER', cx, cy - 30);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 58px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('SALE', cx, cy + 16);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  saleWobblerTexture = texture;
  return texture;
}

/**
 * Disposes every cached procedural CanvasTexture and empties the caches.
 * Called on unmount of `ProductCatalog3D` to keep WebGL GPU memory flat.
 */
export function disposeProductTextureCache(): void {
  labelTextureCache.forEach((tex) => tex.dispose());
  labelTextureCache.clear();
  shelfTagTextureCache.forEach((tex) => tex.dispose());
  shelfTagTextureCache.clear();
  if (saleWobblerTexture) {
    saleWobblerTexture.dispose();
    saleWobblerTexture = null;
  }
}
