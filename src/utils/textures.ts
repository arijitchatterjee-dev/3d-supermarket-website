import * as THREE from 'three';
import { BRAND } from '../config/brand';

export interface FloorTextureSet {
  readonly map: THREE.CanvasTexture;
  readonly roughnessMap: THREE.CanvasTexture;
  readonly bumpMap: THREE.CanvasTexture;
}

/**
 * Generates procedural glossy warm-terrazzo supermarket floor tile textures:
 * - Albedo map (SRGBColorSpace) with subtle terrazzo flecks & clean grout joints
 * - Roughness map (linear) making tiles glossy (~0.23) and grout matte (~0.85)
 * - Bump map (linear) for delicate recessed tile seams
 */
export function createFloorTextures(maxAnisotropy = 4): FloorTextureSet {
  const size = 512;
  const repeatX = 15;
  const repeatY = 20;

  // 1. Albedo Canvas
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#EAE4D8';
    ctx.fillRect(0, 0, size, size);

    // 2x2 large format architectural porcelain tiles per repeat
    const half = size / 2;
    const tones = ['#EDE8DD', '#E7E1D5', '#E9E3D8', '#EFEAE0'];
    for (let gx = 0; gx < 2; gx++) {
      for (let gy = 0; gy < 2; gy++) {
        ctx.fillStyle = tones[(gx * 2 + gy) % tones.length];
        ctx.fillRect(gx * half + 3, gy * half + 3, half - 6, half - 6);
      }
    }

    // Subtle terrazzo mineral speckles (deterministic PRNG)
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const fleckColors = ['#D6CEC0', '#C9BFA9', '#F7F4EE', '#B5B0A4', '#DFD3BE'];
    for (let i = 0; i < 480; i++) {
      const fx = rand() * size;
      const fy = rand() * size;
      const r = 1 + rand() * 3.2;
      ctx.fillStyle = fleckColors[Math.floor(rand() * fleckColors.length)];
      ctx.beginPath();
      ctx.ellipse(fx, fy, r, r * 0.7, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp warm-grey grout lines
    ctx.strokeStyle = '#CFC7B8';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath();
    ctx.moveTo(half, 0);
    ctx.lineTo(half, size);
    ctx.moveTo(0, half);
    ctx.lineTo(size, half);
    ctx.stroke();
  }

  // 2. Roughness Canvas (dark = glossy polished porcelain, bright = matte grout)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');
  if (rctx) {
    rctx.fillStyle = '#363636'; // ~0.21 gloss on tile faces
    rctx.fillRect(0, 0, size, size);
    rctx.strokeStyle = '#DEDEDE'; // matte grout joints
    rctx.lineWidth = 6;
    rctx.strokeRect(2, 2, size - 4, size - 4);
    rctx.beginPath();
    rctx.moveTo(size / 2, 0);
    rctx.lineTo(size / 2, size);
    rctx.moveTo(0, size / 2);
    rctx.lineTo(size, size / 2);
    rctx.stroke();
  }

  // 3. Bump Canvas
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');
  if (bctx) {
    bctx.fillStyle = '#D4D4D4';
    bctx.fillRect(0, 0, size, size);
    bctx.strokeStyle = '#555555';
    bctx.lineWidth = 5;
    bctx.strokeRect(2, 2, size - 4, size - 4);
    bctx.beginPath();
    bctx.moveTo(size / 2, 0);
    bctx.lineTo(size / 2, size);
    bctx.moveTo(0, size / 2);
    bctx.lineTo(size, size / 2);
    bctx.stroke();
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAnisotropy;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configure(albedoCanvas, true),
    roughnessMap: configure(roughCanvas, false),
    bumpMap: configure(bumpCanvas, false),
  };
}

/**
 * Generates a soft alpha-feathered contact shadow texture (radial or rounded rect)
 * so grounded shadows under shelves, counters, carts, and cashiers look soft on all GPUs.
 */
export function createSoftShadowTexture(shape: 'circle' | 'rect' = 'rect'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    if (shape === 'circle') {
      const grad = ctx.createRadialGradient(
        size * 0.5,
        size * 0.5,
        size * 0.08,
        size * 0.5,
        size * 0.5,
        size * 0.5,
      );
      grad.addColorStop(0, 'rgba(18, 20, 22, 0.52)');
      grad.addColorStop(0.55, 'rgba(18, 20, 22, 0.24)');
      grad.addColorStop(1, 'rgba(18, 20, 22, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    } else {
      // Feathered rectangular ambient occlusion blob for shelves & counters
      ctx.filter = 'blur(12px)';
      ctx.fillStyle = 'rgba(18, 20, 22, 0.42)';
      ctx.fillRect(18, 18, size - 36, size - 36);
      ctx.filter = 'none';
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a high-contrast hanging aisle signboard texture.
 */
export function createAisleSignTexture(
  aisleNumber: number,
  label: string,
  accentHex: string,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#182126';
    ctx.fillRect(0, 0, 1024, 256);

    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 1024, 16);

    ctx.fillStyle = accentHex;
    ctx.fillRect(28, 44, 168, 168);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AISLE', 112, 90);

    ctx.font = '800 84px "JetBrains Mono", monospace';
    ctx.fillText(`0${aisleNumber}`, 112, 162);

    ctx.fillStyle = '#F8F6F0';
    ctx.font = '700 66px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 232, 114);

    ctx.fillStyle = '#B8C4CC';
    ctx.font = '500 26px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`${BRAND.storeName}  ·  Curated Everyday Essentials`, 234, 178);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates the main entrance brand fascia signboard driven by brand.ts.
 */
export function createBrandBannerTexture(
  subtitle: string,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = BRAND.primaryDark;
    ctx.fillRect(0, 0, 1024, 256);

    ctx.fillStyle = BRAND.accentColor;
    ctx.fillRect(0, 238, 1024, 18);

    ctx.save();
    ctx.translate(106, 122);
    ctx.fillStyle = BRAND.accentColor;
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.lineTo(44, 0);
    ctx.lineTo(0, 44);
    ctx.lineTo(-44, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 76px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(BRAND.storeName, 182, 104);

    ctx.fillStyle = '#E2ECE9';
    ctx.font = '500 30px "DM Sans", system-ui, sans-serif';
    ctx.fillText(subtitle, 184, 172);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a crisp framed retail campaign poster texture for perimeter walls.
 */
export function createWallPosterTexture(
  eyebrow: string,
  headline: string,
  subline: string,
  accentHex: string,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#F7F3EA';
    ctx.fillRect(0, 0, 512, 640);

    // Top geometric artwork header
    ctx.fillStyle = accentHex;
    ctx.fillRect(28, 28, 456, 250);

    // Minimal geometric motif inside header
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(385, 155, 86, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(eyebrow.toUpperCase(), 56, 86);

    ctx.font = '800 54px "Plus Jakarta Sans", system-ui, sans-serif';
    const words = headline.split('\n');
    words.forEach((line, idx) => {
      ctx.fillText(line, 56, 154 + idx * 62);
    });

    // Editorial body section
    ctx.fillStyle = '#1E272E';
    ctx.font = '600 30px "DM Sans", system-ui, sans-serif';
    const subLines = subline.split('\n');
    subLines.forEach((line, idx) => {
      ctx.fillText(line, 40, 356 + idx * 44);
    });

    // Bottom brand signature rule
    ctx.fillStyle = '#D8D1C2';
    ctx.fillRect(40, 520, 432, 3);

    ctx.fillStyle = BRAND.primaryDark;
    ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(BRAND.storeName.toUpperCase(), 40, 574);

    ctx.fillStyle = '#62707A';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('MRP · GST INCL.', 472, 574);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an anti-slip architectural wayfinding floor decal texture.
 */
export function createFloorDecalTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, 768, 256);
    // Clean bordered architectural decal badge
    ctx.fillStyle = 'rgba(24, 33, 38, 0.86)';
    ctx.fillRect(12, 16, 744, 224);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 22, 732, 212);

    ctx.fillStyle = accentHex;
    ctx.fillRect(18, 22, 28, 212);

    ctx.fillStyle = '#F7F4EC';
    ctx.font = '800 54px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 76, 102);

    ctx.fillStyle = '#C7D3DA';
    ctx.font = '600 28px "JetBrains Mono", monospace';
    ctx.fillText(subtitle, 76, 170);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp shared retail shelf price talker tag texture (white/amber MRP + barcode).
 */
export function createPriceTagTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(0, 0, 128, 64);

    // Top price bar
    ctx.fillStyle = BRAND.accentColor;
    ctx.fillRect(0, 0, 128, 18);

    ctx.fillStyle = '#182126';
    ctx.font = '800 24px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('MRP', 8, 41);

    // Mini vertical barcode lines on right
    ctx.fillStyle = '#2B343B';
    for (let x = 70; x < 120; x += 5) {
      ctx.fillRect(x, 26, x % 10 === 0 ? 3 : 1.5, 28);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a warm bakery chalkboard menu texture.
 */
export function createBakerySignTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#241B16';
    ctx.fillRect(0, 0, 1024, 384);

    ctx.strokeStyle = '#C88D55';
    ctx.lineWidth = 8;
    ctx.strokeRect(18, 18, 988, 348);

    ctx.fillStyle = '#F5B971';
    ctx.font = '700 62px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FRESH ARTISAN BAKERY', 512, 108);

    ctx.fillStyle = '#EDE4D8';
    ctx.font = '500 32px "DM Sans", system-ui, sans-serif';
    ctx.fillText('Sourdough Loaves  ·  Butter Croissants  ·  Masala Puffs  ·  Pav Buns', 512, 198);

    ctx.fillStyle = '#D97706';
    ctx.font = '600 28px "JetBrains Mono", monospace';
    ctx.fillText('BAKED FRESH EVERY MORNING  ·  0% PRESERVATIVES', 512, 286);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates warm bakery terracotta tile backsplash texture.
 */
export function createTerracottaTileTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#E6D6C2';
    ctx.fillRect(0, 0, 512, 512);

    const rows = 8;
    const cols = 4;
    const tileW = 512 / cols;
    const tileH = 512 / rows;
    const palette = ['#C76D45', '#B95E38', '#D17A52', '#C1653E'];

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (tileW * 0.5);
      for (let c = -1; c <= cols; c++) {
        ctx.fillStyle = palette[(r * 3 + c + 4) % palette.length];
        ctx.fillRect(c * tileW + offset + 3, r * tileH + 3, tileW - 6, tileH - 6);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic POS counter monitor display texture.
 */
export function createPosMonitorTexture(laneNumber: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, 512, 320);

    ctx.fillStyle = BRAND.primaryColor;
    ctx.fillRect(0, 0, 512, 54);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`${BRAND.logoText} POS  ·  LANE 0${laneNumber}`, 20, 35);

    ctx.fillStyle = '#1E293B';
    ctx.fillRect(20, 74, 290, 224);
    ctx.fillRect(326, 74, 166, 224);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText('READY FOR CHECKOUT', 36, 114);
    ctx.fillStyle = '#34D399';
    ctx.font = '700 28px "JetBrains Mono", monospace';
    ctx.fillText('INR / GST', 36, 166);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 16px "DM Sans", system-ui, sans-serif';
    ctx.fillText('UPI · CARD · CASH', 36, 214);
    ctx.fillText('Express Billing Active', 36, 246);

    ctx.fillStyle = BRAND.accentColor;
    ctx.fillRect(344, 232, 130, 44);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OPEN', 409, 260);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
