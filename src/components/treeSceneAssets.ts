import * as THREE from 'three';

// Deterministic fast 2D hash & FBM value noise for procedural PBR textures
function hash2(x: number, y: number, seed = 1337): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function noise2T(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smoothstep(x - xi);
  const yf = smoothstep(y - yi);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((yi % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return (a + (b - a) * xf) * (1 - yf) + (c + (d - c) * xf) * yf;
}

function fbmTileable(
  u: number,
  v: number,
  freqX: number,
  freqY: number,
  octaves: number,
  seed: number,
): number {
  let value = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = freqX;
  let fy = freqY;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2T(u * fx, v * fy, fx, fy, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return value / norm;
}

function heightToNormalMap(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = heights[ym * size + xm];
      const t = heights[ym * size + x];
      const tr = heights[ym * size + xp];
      const l = heights[y * size + xm];
      const r = heights[y * size + xp];
      const bl = heights[yp * size + xm];
      const b = heights[yp * size + x];
      const br = heights[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface PBRTextureSet {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
}

export function createBarkPBRTextures(maxAnisotropy: number): PBRTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Domain-warped vertical bark furrows resembling mature oak/banyan
      const warp = fbmTileable(u, v, 4, 4, 3, 17) * 0.14;
      const ridgeBase = fbmTileable(u + warp, v, 14, 3, 4, 41);
      const deepFurrow = Math.pow(Math.sin((u + warp * 0.85) * Math.PI * 16) * 0.5 + 0.5, 0.58);
      const micro = fbmTileable(u, v, 32, 16, 3, 99);
      const lichen = fbmTileable(u + 0.3, v + 0.1, 6, 6, 3, 211);

      const h = THREE.MathUtils.clamp(ridgeBase * 0.52 + deepFurrow * 0.36 + micro * 0.12, 0, 1);
      heights[y * size + x] = h;

      // Dark crevices -> weathered ash-brown ridges + subtle moss/lichen flecks
      const creaseAO = Math.pow(h, 0.72);
      let r = 36 + creaseAO * 82 + (micro - 0.5) * 20;
      let g = 29 + creaseAO * 66 + (micro - 0.5) * 16;
      let b = 22 + creaseAO * 49 + (micro - 0.5) * 12;

      const mossMask = THREE.MathUtils.smoothstep(lichen, 0.62, 0.84) * (1 - creaseAO * 0.45);
      if (mossMask > 0.01) {
        r = THREE.MathUtils.lerp(r, 64, mossMask * 0.68);
        g = THREE.MathUtils.lerp(g, 92, mossMask * 0.72);
        b = THREE.MathUtils.lerp(b, 48, mossMask * 0.62);
      }

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rough = THREE.MathUtils.clamp(0.76 + (1 - h) * 0.22 - mossMask * 0.08, 0.55, 0.99);
      const rVal = Math.round(rough * 255);
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(2, 4);
  albedo.anisotropy = maxAnisotropy;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(2, 4);
  roughness.anisotropy = maxAnisotropy;

  const normal = heightToNormalMap(heights, size, 3.2, 2, 4, maxAnisotropy);
  return { albedo, normal, roughness };
}

export function createGroundPBRTextures(maxAnisotropy: number): PBRTextureSet {
  const size = 256;
  const heights = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = fbmTileable(u, v, 4, 4, 4, 13);
      const mid = fbmTileable(u, v, 12, 12, 3, 59);
      const fine = fbmTileable(u, v, 28, 28, 2, 127);

      const h = THREE.MathUtils.clamp(macro * 0.45 + mid * 0.35 + fine * 0.2, 0, 1);
      heights[y * size + x] = h;

      // Rich natural forest meadow: muted olive/emerald grass, mossy dark patches, warm dry straw flecks
      let r = 46 + macro * 34 + fine * 18;
      let g = 68 + macro * 42 + mid * 18 + fine * 14;
      let b = 30 + macro * 16 + fine * 10;

      // Occasional warm earthy soil speckle
      const soilPatch = THREE.MathUtils.smoothstep(mid, 0.72, 0.9);
      r = THREE.MathUtils.lerp(r, 82, soilPatch * 0.52);
      g = THREE.MathUtils.lerp(g, 66, soilPatch * 0.52);
      b = THREE.MathUtils.lerp(b, 42, soilPatch * 0.52);

      // Subtle sun-dried golden blade hint
      const dryHint = THREE.MathUtils.smoothstep(fine, 0.75, 0.95);
      r = THREE.MathUtils.lerp(r, 122, dryHint * 0.28);
      g = THREE.MathUtils.lerp(g, 114, dryHint * 0.26);
      b = THREE.MathUtils.lerp(b, 56, dryHint * 0.22);

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rv = Math.round(THREE.MathUtils.clamp(0.84 + (1 - h) * 0.14, 0.72, 0.98) * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Sprinkle subtle painterly grass blades and fallen leaves onto albedo
  for (let i = 0; i < 420; i++) {
    const px = hash2(i, 1, 701) * size;
    const py = hash2(i, 2, 701) * size;
    const len = 3 + hash2(i, 3, 701) * 7;
    const ang = -Math.PI * 0.5 + (hash2(i, 4, 701) - 0.5) * 1.4;
    aCtx.strokeStyle =
      i % 9 === 0
        ? 'rgba(138, 114, 62, 0.32)'
        : i % 3 === 0
        ? 'rgba(98, 126, 54, 0.26)'
        : 'rgba(34, 52, 22, 0.3)';
    aCtx.lineWidth = 1;
    aCtx.beginPath();
    aCtx.moveTo(px, py);
    aCtx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
    aCtx.stroke();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(14, 14);
  albedo.anisotropy = maxAnisotropy;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(14, 14);
  roughness.anisotropy = maxAnisotropy;

  const normal = heightToNormalMap(heights, size, 1.8, 14, 14, maxAnisotropy);
  return { albedo, normal, roughness };
}

function drawDetailedLeaf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  length: number,
  width: number,
  hueShift: number,
  bright: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Leaf silhouette with pointed drip-tip and natural organic asymmetry
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(width * 0.62, -length * 0.16, width * 0.92, -length * 0.56, 0, -length);
  ctx.bezierCurveTo(-width * 0.88, -length * 0.54, -width * 0.56, -length * 0.14, 0, 0);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 0, 0, -length);
  const h = Math.round(92 + hueShift * 18);
  const l0 = Math.round(18 + bright * 12);
  const l1 = Math.round(28 + bright * 16);
  const l2 = Math.round(36 + bright * 17);
  grad.addColorStop(0, `hsl(${h - 6}, 38%, ${l0}%)`);
  grad.addColorStop(0.55, `hsl(${h}, 42%, ${l1}%)`);
  grad.addColorStop(1, `hsl(${h - 8}, 44%, ${l2}%)`);
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle translucent edge highlight
  ctx.strokeStyle = `hsla(${h - 14}, 48%, ${Math.min(62, l2 + 16)}%, 0.45)`;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Central midrib vein
  ctx.strokeStyle = `hsla(${h - 18}, 45%, ${Math.min(68, l2 + 18)}%, 0.62)`;
  ctx.lineWidth = Math.max(1, width * 0.04);
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.quadraticCurveTo(width * 0.03, -length * 0.5, 0, -length * 0.93);
  ctx.stroke();

  // Lateral veins branching gracefully
  ctx.strokeStyle = `hsla(${h - 16}, 38%, ${Math.min(64, l1 + 14)}%, 0.34)`;
  ctx.lineWidth = 0.85;
  for (let v = 1; v <= 4; v++) {
    const t = v * 0.19;
    const vy = -length * t;
    const span = width * Math.sin(t * Math.PI) * 0.62;
    ctx.beginPath();
    ctx.moveTo(0, vy);
    ctx.quadraticCurveTo(span * 0.55, vy - length * 0.04, span * 0.88, vy - length * 0.09);
    ctx.moveTo(0, vy);
    ctx.quadraticCurveTo(-span * 0.55, vy - length * 0.04, -span * 0.88, vy - length * 0.09);
    ctx.stroke();
  }

  ctx.restore();
}

export function createLeafSprigTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Delicate woody twig stem running bottom-center up through the sprig
  ctx.strokeStyle = '#4c3a28';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(128, 246);
  ctx.quadraticCurveTo(124, 150, 130, 56);
  ctx.stroke();

  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(126, 184);
  ctx.lineTo(74, 138);
  ctx.moveTo(127, 174);
  ctx.lineTo(186, 126);
  ctx.moveTo(128, 120);
  ctx.lineTo(84, 72);
  ctx.moveTo(129, 110);
  ctx.lineTo(176, 68);
  ctx.stroke();

  // Dense lush cluster of 15 realistic overlapping botanical leaves
  const leaves = [
    // Outer / lower background leaves
    { x: 96, y: 208, a: -1.18, l: 74, w: 31, h: 0.1, b: 0.12 },
    { x: 162, y: 202, a: 1.15, l: 76, w: 32, h: -0.1, b: 0.15 },
    { x: 74, y: 158, a: -1.25, l: 72, w: 29, h: 0.25, b: 0.2 },
    { x: 184, y: 148, a: 1.28, l: 74, w: 30, h: -0.15, b: 0.28 },
    { x: 128, y: 192, a: -0.52, l: 78, w: 32, h: 0.05, b: 0.26 },
    { x: 132, y: 186, a: 0.56, l: 80, w: 33, h: -0.22, b: 0.34 },
    // Mid canopy leaves
    { x: 86, y: 132, a: -0.78, l: 76, w: 31, h: 0.18, b: 0.42 },
    { x: 170, y: 122, a: 0.82, l: 75, w: 31, h: -0.18, b: 0.46 },
    { x: 118, y: 146, a: -0.28, l: 82, w: 34, h: 0.1, b: 0.54 },
    { x: 140, y: 138, a: 0.28, l: 82, w: 33, h: -0.05, b: 0.58 },
    // Sunlit outer crown tips
    { x: 88, y: 86, a: -0.62, l: 64, w: 27, h: -0.1, b: 0.72 },
    { x: 172, y: 82, a: 0.65, l: 66, w: 28, h: -0.25, b: 0.78 },
    { x: 118, y: 74, a: -0.26, l: 64, w: 27, h: -0.15, b: 0.82 },
    { x: 142, y: 72, a: 0.25, l: 64, w: 27, h: -0.22, b: 0.86 },
    { x: 130, y: 66, a: 0.02, l: 60, w: 25, h: -0.28, b: 0.96 },
  ];

  leaves.forEach((lf) => drawDetailedLeaf(ctx, lf.x, lf.y, lf.a, lf.l, lf.w, lf.h, lf.b));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function createFernFrondTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = '#2d4920';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2, h - 6);
  ctx.quadraticCurveTo(w / 2 + 2, h * 0.5, w / 2, 12);
  ctx.stroke();

  const pairs = 13;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = h - 22 - t * (h - 42);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const leafLen = 10 + env * 44;
    const leafWid = 4 + env * 7;
    const b = 0.25 + t * 0.45;
    drawDetailedLeaf(ctx, w / 2, y, -1.18 + t * 0.28, leafLen, leafWid, 0.18, b);
    drawDetailedLeaf(ctx, w / 2, y, 1.18 - t * 0.28, leafLen, leafWid, 0.12, b);
  }
  drawDetailedLeaf(ctx, w / 2, 18, 0, 18, 7, 0.05, 0.75);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createRockTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  normal: THREE.DataTexture;
} {
  const size = 128;
  const heights = new Float32Array(size * size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = fbmTileable(u, v, 4, 4, 4, 307);
      const n2 = fbmTileable(u, v, 10, 10, 3, 409);
      const h = n1 * 0.65 + n2 * 0.35;
      heights[y * size + x] = h;

      const base = 76 + h * 72;
      const moss = THREE.MathUtils.smoothstep(fbmTileable(u + 0.2, v, 5, 5, 3, 503), 0.54, 0.78);
      const r = THREE.MathUtils.lerp(base * 0.96, 62, moss * 0.62);
      const g = THREE.MathUtils.lerp(base * 0.98, 90, moss * 0.66);
      const b = THREE.MathUtils.lerp(base * 0.9, 44, moss * 0.62);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(r);
      img.data[idx + 1] = Math.round(g);
      img.data[idx + 2] = Math.round(b);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAnisotropy;

  const normal = heightToNormalMap(heights, size, 2.5, 1, 1, maxAnisotropy);
  return { albedo, normal };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft base canopy umbra
  const baseGrad = ctx.createRadialGradient(128, 128, 14, 128, 128, 120);
  baseGrad.addColorStop(0, 'rgba(10, 22, 10, 0.68)');
  baseGrad.addColorStop(0.45, 'rgba(14, 28, 14, 0.42)');
  baseGrad.addColorStop(0.78, 'rgba(16, 32, 16, 0.14)');
  baseGrad.addColorStop(1, 'rgba(16, 32, 16, 0)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Dappled light punctures simulating sunlight filtering through real leaves
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 48; i++) {
    const a = hash2(i, 1, 919) * Math.PI * 2;
    const rad = 26 + hash2(i, 2, 919) * 76;
    const px = 128 + Math.cos(a) * rad;
    const py = 128 + Math.sin(a) * rad;
    const r = 6 + hash2(i, 3, 919) * 14;
    const hole = ctx.createRadialGradient(px, py, 0, px, py, r);
    hole.addColorStop(0, 'rgba(0,0,0,0.45)');
    hole.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hole;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDustMoteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 248, 214, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 232, 170, 0.72)');
  grad.addColorStop(0.65, 'rgba(255, 216, 130, 0.16)');
  grad.addColorStop(1, 'rgba(255, 216, 130, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Custom curved double-blade foliage card geometry so leaves bend naturally
 * instead of reading as flat billboards or chunky extruded cartoons.
 */
export function createLeafCardGeometry(): THREE.BufferGeometry {
  const makeBentCard = (rotY: number, tiltX: number, scale: number) => {
    const geo = new THREE.PlaneGeometry(1.0, 1.08, 2, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      // Graceful botanical arch + slight cup
      const arch = -(y * y) * 0.24 - (x * x) * 0.18;
      pos.setZ(i, arch);
      pos.setY(i, y + 0.32); // pivot closer to twig base
    }
    geo.scale(scale, scale, scale);
    geo.rotateX(tiltX);
    geo.rotateY(rotY);
    geo.computeVertexNormals();
    return geo;
  };

  // Merge 3 angled cards into a rich organic sprig cluster
  const p1 = makeBentCard(0, 0.22, 1.0);
  const p2 = makeBentCard(Math.PI * 0.56, -0.32, 0.92);
  const p3 = makeBentCard(-Math.PI * 0.42, 0.46, 0.86);

  const parts = [p1, p2, p3];
  const totalVerts = parts.reduce((acc, g) => acc + g.attributes.position.count, 0);
  const totalIdx = parts.reduce((acc, g) => acc + (g.index ? g.index.count : 0), 0);

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const part of parts) {
    positions.set(part.attributes.position.array as Float32Array, vOffset * 3);
    normals.set(part.attributes.normal.array as Float32Array, vOffset * 3);
    uvs.set(part.attributes.uv.array as Float32Array, vOffset * 2);
    if (part.index) {
      const srcIdx = part.index.array;
      for (let k = 0; k < srcIdx.length; k++) {
        indices[iOffset + k] = srcIdx[k] + vOffset;
      }
      iOffset += srcIdx.length;
    }
    vOffset += part.attributes.position.count;
    part.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Curved tapered grass blade tuft (3 arched blades merged) instead of cartoon cones.
 */
export function createGrassTuftGeometry(): THREE.BufferGeometry {
  const bladeCount = 5;
  const segs = 3;
  const vertsPerBlade = (segs + 1) * 2;
  const idxPerBlade = segs * 6;

  const positions = new Float32Array(bladeCount * vertsPerBlade * 3);
  const normals = new Float32Array(bladeCount * vertsPerBlade * 3);
  const indices = new Uint16Array(bladeCount * idxPerBlade);

  let vPtr = 0;
  let iPtr = 0;
  for (let b = 0; b < bladeCount; b++) {
    const yaw = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.28;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const height = 0.26 + (b % 3) * 0.095;
    const bend = 0.09 + (b % 2) * 0.08;
    const baseOffset = 0.03 + (b % 2) * 0.025;
    const halfWidth = 0.017;

    const baseVertex = vPtr;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = halfWidth * (1 - t * 0.92);
      const y = height * (t - 0.1 * t * t);
      const forward = baseOffset + bend * t * t;

      for (const side of [-1, 1]) {
        const lx = side * w;
        const lz = forward;
        const wx = lx * cosY + lz * sinY;
        const wz = -lx * sinY + lz * cosY;

        positions[vPtr * 3] = wx;
        positions[vPtr * 3 + 1] = y;
        positions[vPtr * 3 + 2] = wz;

        // Slightly upward-leaning normal so sunlight catches grass tips warmly
        const nx = sinY * 0.35;
        const ny = 0.88;
        const nz = cosY * 0.35;
        normals[vPtr * 3] = nx;
        normals[vPtr * 3 + 1] = ny;
        normals[vPtr * 3 + 2] = nz;
        vPtr++;
      }
    }

    for (let s = 0; s < segs; s++) {
      const a = baseVertex + s * 2;
      const c = a + 1;
      const d = a + 2;
      const e = a + 3;
      indices[iPtr++] = a;
      indices[iPtr++] = c;
      indices[iPtr++] = d;
      indices[iPtr++] = c;
      indices[iPtr++] = e;
      indices[iPtr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/**
 * Custom GLSL Cinematic Golden-Hour Atmospheric Sky Dome with Rayleigh/Mie
 * scattering, glowing sun disc, and drifting FBM clouds.
 */
export function createCinematicSkyMaterial(sunDirection: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.05 + vec2(7.1, 3.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.15, 1.0);
        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);

        // Golden-hour cinema sky gradient
        vec3 zenith = vec3(0.11, 0.28, 0.52);
        vec3 midSky = vec3(0.42, 0.61, 0.74);
        vec3 horizonCool = vec3(0.76, 0.81, 0.76);
        vec3 horizonWarm = vec3(1.00, 0.79, 0.54);

        vec3 col = mix(horizonCool, midSky, smoothstep(0.0, 0.34, h));
        col = mix(col, zenith, smoothstep(0.28, 0.86, h));

        // Warm Mie forward scatter around sun & horizon
        float sunHorizon = pow(sunCos, 3.0) * (1.0 - smoothstep(0.0, 0.58, h));
        col = mix(col, horizonWarm, clamp(sunHorizon * 0.88 + pow(sunCos, 6.0) * 0.25, 0.0, 0.92));

        // Crisp sun aureole + bright disc (blooms on GPU!)
        float mieHalo = pow(sunCos, 18.0) * 0.55 + pow(sunCos, 96.0) * 1.1;
        float sunDisc = smoothstep(0.9982, 0.99945, sunCos) * 4.5;
        col += vec3(1.0, 0.88, 0.64) * mieHalo;
        col += vec3(1.0, 0.96, 0.86) * sunDisc;

        // Soft drifting cinematic FBM clouds above the horizon
        if (dir.y > 0.025) {
          vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.15;
          cloudUv += vec2(uTime * 0.012, uTime * 0.004);
          float c1 = fbm(cloudUv * 1.45);
          float c2 = fbm(cloudUv * 3.1 - vec2(uTime * 0.008, 0.0));
          float density = smoothstep(0.49, 0.82, c1 * 0.76 + c2 * 0.24);
          density *= smoothstep(0.025, 0.20, dir.y) * (1.0 - smoothstep(0.75, 0.98, dir.y) * 0.25);

          // Silver/golden sunlit cloud rim + cool shaded belly
          float sunEdge = pow(sunCos, 4.0) * (1.0 - c2 * 0.55);
          vec3 cloudShadow = vec3(0.50, 0.57, 0.65);
          vec3 cloudLit = vec3(1.00, 0.93, 0.82);
          vec3 cloudCol = mix(cloudShadow, cloudLit, clamp(0.45 + sunEdge * 0.75 + c1 * 0.2, 0.0, 1.0));
          col = mix(col, cloudCol, density * 0.72);
        }

        // Ground bounce fade below horizon
        if (dir.y < 0.0) {
          col = mix(horizonCool * 0.85, vec3(0.24, 0.30, 0.20), 1.0 - smoothstep(-0.15, 0.0, dir.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Soft additive volumetric sun-shaft (god ray) shader with Fresnel grazing fade
 * so angled light planes never expose hard geometric edges.
 */
export function createSunRayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffdca2') },
      uOpacity: { value: 0.14 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float edgeFade = pow(abs(dot(vWorldNormal, viewDir)), 1.35);

        float across = sin(vUv.x * 3.14159265);
        float streaks = 0.58 + 0.42 * sin(vUv.x * 21.0 + uTime * 0.18) * cos(vUv.x * 13.0 - uTime * 0.11);
        float along = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));

        float alpha = across * across * along * streaks * edgeFade * uOpacity;
        gl_FragColor = vec4(uColor * alpha * 1.4, alpha);
      }
    `,
  });
}

/**
 * Taper a curved tube geometry with organic root-flaring/fluting near its base.
 */
export function taperOrganicBranch(
  geo: THREE.TubeGeometry,
  curve: THREE.CatmullRomCurve3,
  radiusStart: number,
  radiusEnd: number,
  baseRadius: number,
  fluteStrength = 0,
) {
  const pos = geo.attributes.position;
  const tubularSegments = geo.parameters.tubularSegments;
  const radialSegments = geo.parameters.radialSegments;
  const center = new THREE.Vector3();
  const offset = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, center);
    const flare = t < 0.2 ? Math.pow(1 - t / 0.2, 2.0) * fluteStrength : 0;
    const targetR = THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(t, 0.78));
    for (let j = 0; j <= radialSegments; j++) {
      const idx = i * (radialSegments + 1) + j;
      if (idx >= pos.count) continue;
      const angle = (j / radialSegments) * Math.PI * 2;
      const flute =
        flare > 0 ? 1 + flare * (Math.sin(angle * 6) * 0.22 + Math.cos(angle * 4) * 0.14) : 1;
      const barkBump =
        fluteStrength > 0 ? 1 + Math.sin(angle * 9 + t * 14) * 0.03 * (1 - t * 0.6) : 1;
      const scale = (targetR * flute * barkBump) / baseRadius;
      offset.set(pos.getX(idx) - center.x, pos.getY(idx) - center.y, pos.getZ(idx) - center.z);
      offset.multiplyScalar(scale);
      pos.setXYZ(idx, center.x + offset.x, center.y + offset.y, center.z + offset.z);
    }
  }
  geo.computeVertexNormals();
}

/**
 * GPU-animated sunlit golden pollen/dust motes material (zero CPU work per frame).
 */
export function createDustMoteMaterial(dustTex: THREE.Texture, pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: dustTex },
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float phase = aSeed.x;
        float spd = aSeed.y;
        p.x += sin(uTime * 0.35 + phase) * 0.45;
        p.z += cos(uTime * 0.28 + phase * 1.3) * 0.42;
        p.y = 0.55 + mod(p.y + uTime * spd * 0.28, 6.0);

        float twinkle = 0.52 + 0.48 * sin(uTime * 1.8 + phase * 2.3);
        float heightFade = smoothstep(0.55, 1.35, p.y) * (1.0 - smoothstep(5.4, 6.55, p.y));
        vAlpha = twinkle * heightFade * 0.78;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((19.0 * uPixelRatio) / max(-mvPos.z, 1.0), 1.5, 22.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a < 0.02) discard;
        gl_FragColor = vec4(tex.rgb * vec3(1.0, 0.91, 0.72), tex.a * vAlpha);
      }
    `,
  });
}

export interface CachedTreeAssets {
  barkTex: PBRTextureSet;
  groundTex: PBRTextureSet;
  rockTex: { albedo: THREE.CanvasTexture; normal: THREE.DataTexture };
  leafSprigTex: THREE.CanvasTexture;
  fernTex: THREE.CanvasTexture;
  shadowTex: THREE.CanvasTexture;
  dustTex: THREE.CanvasTexture;
  leafCardGeo: THREE.BufferGeometry;
  grassGeo: THREE.BufferGeometry;
}

let cachedTreeAssets: CachedTreeAssets | null = null;

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 16);
  });
}

export async function preloadTreeAssets(
  maxAnisotropy: number,
  onProgress: (percent: number, label: string) => void,
  isCancelled: () => boolean,
): Promise<CachedTreeAssets | null> {
  if (cachedTreeAssets) {
    onProgress(76, 'Preparing cached scene...');
    return cachedTreeAssets;
  }

  onProgress(10, 'Downloading bark textures...');
  await yieldToBrowser();
  if (isCancelled()) return null;
  const barkTex = createBarkPBRTextures(maxAnisotropy);

  onProgress(24, 'Preparing meadow terrain...');
  await yieldToBrowser();
  if (isCancelled()) return null;
  const groundTex = createGroundPBRTextures(maxAnisotropy);

  onProgress(38, 'Painting botanical leaves...');
  await yieldToBrowser();
  if (isCancelled()) return null;
  const leafSprigTex = createLeafSprigTexture(maxAnisotropy);

  onProgress(50, 'Building woodland foliage...');
  await yieldToBrowser();
  if (isCancelled()) return null;
  const fernTex = createFernFrondTexture(maxAnisotropy);
  const rockTex = createRockTextures(maxAnisotropy);

  onProgress(64, 'Generating light & shadows...');
  await yieldToBrowser();
  if (isCancelled()) return null;
  const shadowTex = createContactShadowTexture();
  const dustTex = createDustMoteTexture();

  onProgress(74, 'Sculpting tree meshes...');
  await yieldToBrowser();
  if (isCancelled()) return null;
  const leafCardGeo = createLeafCardGeometry();
  const grassGeo = createGrassTuftGeometry();

  cachedTreeAssets = {
    barkTex,
    groundTex,
    rockTex,
    leafSprigTex,
    fernTex,
    shadowTex,
    dustTex,
    leafCardGeo,
    grassGeo,
  };
  return cachedTreeAssets;
}

