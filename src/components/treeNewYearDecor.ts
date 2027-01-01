import * as THREE from 'three';

export interface NewYearDecorRig {
  /** Attached to treeGroup so canopy ornaments & star scale with the tree */
  treeRoot: THREE.Group;
  /** Attached to scene so ground gifts, signboard & sky lanterns stay flush on terrain */
  worldRoot: THREE.Group;
  animate: (t: number, dt: number) => void;
  dispose: () => void;
}

interface CrownNode {
  pos: THREE.Vector3;
  radius: number;
}

function seededRand(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _vec3 = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

function createSignBannerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich midnight-emerald lacquer background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#052e1b');
  bg.addColorStop(0.5, '#064e3b');
  bg.addColorStop(1, '#042f2e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal festive glow
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.48, 30, w * 0.5, h * 0.48, w * 0.55);
  glow.addColorStop(0, 'rgba(253, 224, 71, 0.22)');
  glow.addColorStop(0.55, 'rgba(16, 185, 129, 0.12)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Double gold ornate border
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 14;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 42, w - 84, h - 84);

  // Tiny decorative stars & confetti flecks
  const confettiColors = ['#fde047', '#f59e0b', '#6ee7b7', '#fda4af', '#ffffff'];
  for (let i = 0; i < 42; i++) {
    const sx = 64 + seededRand(i, 701) * (w - 128);
    const sy = 58 + seededRand(i, 702) * (h - 116);
    // Keep center text area readable
    if (sx > 190 && sx < w - 190 && sy > 110 && sy < h - 105) continue;
    ctx.fillStyle = confettiColors[i % confettiColors.length];
    ctx.globalAlpha = 0.45 + seededRand(i, 703) * 0.5;
    if (i % 3 === 0) {
      ctx.beginPath();
      ctx.arc(sx, sy, 3.5 + (i % 4), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(seededRand(i, 704) * Math.PI);
      ctx.fillRect(-5, -2.5, 10, 5);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;

  // "HAPPY NEW YEAR" crisp gold-cream headline
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 66px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 12;
  ctx.fillText('HAPPY NEW YEAR', w / 2, 168);

  // Metallic gold "2027"
  const numGrad = ctx.createLinearGradient(0, 220, 0, 395);
  numGrad.addColorStop(0, '#fffbeb');
  numGrad.addColorStop(0.38, '#fde047');
  numGrad.addColorStop(0.75, '#f59e0b');
  numGrad.addColorStop(1, '#d97706');
  ctx.fillStyle = numGrad;
  ctx.font = '900 186px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.shadowColor = 'rgba(245, 158, 11, 0.45)';
  ctx.shadowBlur = 22;
  ctx.fillText('2027', w / 2, 315);

  // Subtle decorative divider line underneath
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.28, 412);
  ctx.lineTo(w * 0.72, 412);
  ctx.stroke();

  // Bottom celebratory micro caption
  ctx.fillStyle = '#a7f3d0';
  ctx.font = '700 32px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.fillText('LEAF  •  তরু', w / 2, 444);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSkyBannerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1536;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Festive swallowtail silk ribbon silhouette
  const padX = 22;
  const padY = 26;
  const notch = 74;
  ctx.beginPath();
  ctx.moveTo(padX, padY);
  ctx.lineTo(w - padX, padY);
  ctx.lineTo(w - padX - notch, h / 2);
  ctx.lineTo(w - padX, h - padY);
  ctx.lineTo(padX, h - padY);
  ctx.lineTo(padX + notch, h / 2);
  ctx.closePath();

  // Deep emerald silk gradient that stands out crisply against the bright golden sky
  const grad = ctx.createLinearGradient(0, padY, w, h - padY);
  grad.addColorStop(0, '#052e1b');
  grad.addColorStop(0.5, '#065f46');
  grad.addColorStop(1, '#042f2e');
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle inner gold shimmer glow
  const glow = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.42);
  glow.addColorStop(0, 'rgba(253, 224, 71, 0.28)');
  glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = glow;
  ctx.fill();

  // Thick metallic gold outer trim
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#fbbf24';
  ctx.stroke();

  // Delicate inner cream-gold pinstripe
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(padX + 24, padY + 18);
  ctx.lineTo(w - padX - 24, padY + 18);
  ctx.lineTo(w - padX - notch - 18, h / 2);
  ctx.lineTo(w - padX - 24, h - padY - 18);
  ctx.lineTo(padX + 24, h - padY - 18);
  ctx.lineTo(padX + notch + 18, h / 2);
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.72)';
  ctx.stroke();
  ctx.restore();

  // Tiny gold sparkle dots inside ribbon ends
  const sparklePts = [
    [172, 108],
    [156, 272],
    [w - 172, 108],
    [w - 156, 272],
    [232, 192],
    [w - 232, 192],
  ];
  sparklePts.forEach(([sx, sy], idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#fde047' : '#a7f3d0';
    ctx.beginPath();
    ctx.arc(sx, sy, idx % 2 === 0 ? 9 : 6, 0, Math.PI * 2);
    ctx.fill();
  });

  // Crisp gold/cream aerial banner typography: "Happy New Year 2027 | Leaf"
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = 16;

  const txtGrad = ctx.createLinearGradient(0, 118, 0, 266);
  txtGrad.addColorStop(0, '#fffbeb');
  txtGrad.addColorStop(0.5, '#fde047');
  txtGrad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = txtGrad;
  ctx.font = '900 88px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.fillText('Happy New Year 2027  |  Leaf', w / 2, h / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createGlowDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.32, 'rgba(254, 240, 138, 0.92)');
  grad.addColorStop(0.68, 'rgba(245, 158, 11, 0.32)');
  grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarGeometry(outerR: number, innerR: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: outerR * 0.08,
    bevelThickness: depth * 0.45,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

export function createNewYear2027Decor(params: {
  crownNodes: CrownNode[];
  birdNestAnchor: THREE.Vector3;
  groundHeightAt: (x: number, z: number) => number;
  maxAnisotropy: number;
  isSoftwareGl: boolean;
}): NewYearDecorRig {
  const { crownNodes, birdNestAnchor, groundHeightAt, maxAnisotropy, isSoftwareGl } = params;

  const treeRoot = new THREE.Group();
  const worldRoot = new THREE.Group();

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  // Shared PBR metallic gold & trim materials
  const goldMetalMat = new THREE.MeshPhysicalMaterial({
    color: '#fbbf24',
    metalness: 0.92,
    roughness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    emissive: new THREE.Color('#d97706'),
    emissiveIntensity: 0.24,
  });
  const cordMat = new THREE.MeshStandardMaterial({
    color: '#1e3528',
    roughness: 0.85,
    metalness: 0.05,
  });
  disposableMats.push(goldMetalMat, cordMat);

  // =========================================================
  // 1. Golden 2027 Five-Point Tree Topper Star + Halo Ring
  // =========================================================
  const topperGroup = new THREE.Group();
  topperGroup.position.set(-0.08, 6.28, 0.04);
  treeRoot.add(topperGroup);

  const starGeo = createStarGeometry(0.46, 0.21, 0.11);
  const starMat = new THREE.MeshPhysicalMaterial({
    color: '#fde047',
    metalness: 0.86,
    roughness: 0.14,
    clearcoat: 1.0,
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 0.65,
  });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  topperGroup.add(starMesh);

  const starHaloGeo = new THREE.TorusGeometry(0.58, 0.022, 10, 32);
  const starHaloMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.72,
  });
  const starHalo = new THREE.Mesh(starHaloGeo, starHaloMat);
  topperGroup.add(starHalo);

  const starSpikeGeo = new THREE.CylinderGeometry(0.02, 0.045, 0.56, 8);
  const starSpike = new THREE.Mesh(starSpikeGeo, goldMetalMat);
  starSpike.position.y = -0.5;
  topperGroup.add(starSpike);

  disposableGeos.push(starGeo, starHaloGeo, starSpikeGeo);
  disposableMats.push(starMat, starHaloMat);

  // =========================================================
  // 2. Spiral Warm Fairy-Light Garlands Around Trunk & Canopy
  // =========================================================
  const bulbPositions: THREE.Vector3[] = [];
  const bulbBaseColors: THREE.Color[] = [];
  const bulbPalette = [
    '#fef08a', // warm champagne
    '#fde047', // golden glow
    '#6ee7b7', // emerald sparkle
    '#fda4af', // soft rose ruby
    '#bae6fd', // winter ice blue
    '#fdba74', // amber lantern
  ];

  // Ribbon A: graceful spiral around the lower & mid trunk
  const trunkSpiralPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    const angle = t * Math.PI * 5.2;
    const y = 0.55 + t * 2.55;
    const radius = THREE.MathUtils.lerp(0.64, 0.34, t) + Math.sin(t * Math.PI) * 0.08;
    trunkSpiralPts.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  const trunkRibbonCurve = new THREE.CatmullRomCurve3(trunkSpiralPts);
  const trunkRibbonGeo = new THREE.TubeGeometry(trunkRibbonCurve, 64, 0.014, 5, false);
  const trunkRibbonMesh = new THREE.Mesh(trunkRibbonGeo, cordMat);
  treeRoot.add(trunkRibbonMesh);
  disposableGeos.push(trunkRibbonGeo);

  for (let i = 0; i < 30; i++) {
    const p = trunkRibbonCurve.getPointAt(i / 29);
    bulbPositions.push(p.add(new THREE.Vector3(0, -0.025, 0)));
    bulbBaseColors.push(new THREE.Color(bulbPalette[i % bulbPalette.length]));
  }

  // Ribbon B: looping canopy fairy-light garland draping outer crown nodes
  const canopyLoopPts: THREE.Vector3[] = [];
  const loopSteps = 18;
  for (let i = 0; i < loopSteps; i++) {
    const a = (i / loopSteps) * Math.PI * 2;
    const swayR = 2.65 + Math.sin(i * 1.9) * 0.38;
    const sag = i % 2 === 0 ? 0.35 : -0.32;
    const py = 4.2 + sag + Math.cos(a * 2) * 0.25;
    const cand = new THREE.Vector3(Math.cos(a) * swayR, py, Math.sin(a) * swayR);
    // Keep bird nest unobstructed
    if (cand.distanceTo(birdNestAnchor) < 1.15) {
      cand.y += 1.05;
    }
    canopyLoopPts.push(cand);
  }
  const canopyRibbonCurve = new THREE.CatmullRomCurve3(canopyLoopPts, true);
  const canopyRibbonGeo = new THREE.TubeGeometry(canopyRibbonCurve, 96, 0.016, 5, true);
  const canopyRibbonMesh = new THREE.Mesh(canopyRibbonGeo, cordMat);
  treeRoot.add(canopyRibbonMesh);
  disposableGeos.push(canopyRibbonGeo);

  const canopyBulbCount = 54;
  for (let i = 0; i < canopyBulbCount; i++) {
    const p = canopyRibbonCurve.getPointAt(i / canopyBulbCount);
    bulbPositions.push(p.add(new THREE.Vector3(0, -0.032, 0)));
    bulbBaseColors.push(new THREE.Color(bulbPalette[(i + 2) % bulbPalette.length]));
  }

  // Ribbon C: upper crown glowing garland ring
  const upperPts: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 1.62 + (i % 2) * 0.24;
    const y = 5.15 + (i % 2 === 0 ? 0.22 : -0.2);
    upperPts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const upperCurve = new THREE.CatmullRomCurve3(upperPts, true);
  const upperGeo = new THREE.TubeGeometry(upperCurve, 64, 0.013, 5, true);
  const upperMesh = new THREE.Mesh(upperGeo, cordMat);
  treeRoot.add(upperMesh);
  disposableGeos.push(upperGeo);

  const upperBulbCount = 30;
  for (let i = 0; i < upperBulbCount; i++) {
    const p = upperCurve.getPointAt(i / upperBulbCount);
    bulbPositions.push(p.add(new THREE.Vector3(0, -0.028, 0)));
    bulbBaseColors.push(new THREE.Color(bulbPalette[(i + 4) % bulbPalette.length]));
  }

  const totalBulbs = bulbPositions.length;
  const bulbGeo = new THREE.SphereGeometry(0.056, 10, 8);
  const bulbMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    toneMapped: false,
  });
  const bulbsMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, totalBulbs);
  for (let i = 0; i < totalBulbs; i++) {
    _vec3.copy(bulbPositions[i]);
    _quat.identity();
    const s = 0.85 + seededRand(i, 301) * 0.35;
    _scale.setScalar(s);
    _mat4.compose(_vec3, _quat, _scale);
    bulbsMesh.setMatrixAt(i, _mat4);
    bulbsMesh.setColorAt(i, bulbBaseColors[i]);
  }
  bulbsMesh.instanceMatrix.needsUpdate = true;
  if (bulbsMesh.instanceColor) bulbsMesh.instanceColor.needsUpdate = true;
  bulbsMesh.computeBoundingSphere();
  treeRoot.add(bulbsMesh);
  disposableGeos.push(bulbGeo);
  disposableMats.push(bulbMat);

  // =========================================================
  // 3. Hanging Metallic New Year Ornaments / Baubles
  // =========================================================
  const baublePalette = [
    '#eab308', // gold
    '#dc2626', // festive ruby
    '#10b981', // emerald
    '#f43f5e', // rose champagne
    '#3b82f6', // royal blue
    '#f8fafc', // silver pearl
  ];
  const baublePositions: THREE.Vector3[] = [];
  const baubleScales: number[] = [];

  for (let i = 0; i < 40; i++) {
    const node = crownNodes[i % crownNodes.length];
    const phi = seededRand(i, 401) * Math.PI * 2;
    const dist = node.radius * (0.7 + seededRand(i, 402) * 0.38);
    const bx = node.pos.x + Math.cos(phi) * dist;
    const by = node.pos.y - 0.15 - seededRand(i, 403) * 0.55;
    const bz = node.pos.z + Math.sin(phi) * dist;
    const pos = new THREE.Vector3(bx, by, bz);

    // Keep bird nest completely clear so user can clearly see & tap it
    if (pos.distanceTo(birdNestAnchor) < 1.15) continue;
    baublePositions.push(pos);
    baubleScales.push(0.84 + seededRand(i, 404) * 0.42);
  }

  const baubleGeo = new THREE.SphereGeometry(0.115, 16, 14);
  const baubleMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    metalness: 0.88,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
  });
  const capGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.055, 10);
  const stringGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.32, 4);

  const bCount = baublePositions.length;
  const baublesMesh = new THREE.InstancedMesh(baubleGeo, baubleMat, bCount);
  const capsMesh = new THREE.InstancedMesh(capGeo, goldMetalMat, bCount);
  const stringsMesh = new THREE.InstancedMesh(stringGeo, goldMetalMat, bCount);
  baublesMesh.castShadow = !isSoftwareGl;

  for (let i = 0; i < bCount; i++) {
    const pos = baublePositions[i];
    const s = baubleScales[i];

    _vec3.copy(pos);
    _quat.identity();
    _scale.setScalar(s);
    _mat4.compose(_vec3, _quat, _scale);
    baublesMesh.setMatrixAt(i, _mat4);

    _color.set(baublePalette[i % baublePalette.length]);
    baublesMesh.setColorAt(i, _color);

    _vec3.set(pos.x, pos.y + 0.118 * s, pos.z);
    _scale.setScalar(s);
    _mat4.compose(_vec3, _quat, _scale);
    capsMesh.setMatrixAt(i, _mat4);

    _vec3.set(pos.x, pos.y + 0.27 * s, pos.z);
    _scale.set(1, s, 1);
    _mat4.compose(_vec3, _quat, _scale);
    stringsMesh.setMatrixAt(i, _mat4);
  }
  baublesMesh.instanceMatrix.needsUpdate = true;
  if (baublesMesh.instanceColor) baublesMesh.instanceColor.needsUpdate = true;
  capsMesh.instanceMatrix.needsUpdate = true;
  stringsMesh.instanceMatrix.needsUpdate = true;
  baublesMesh.computeBoundingSphere();
  capsMesh.computeBoundingSphere();
  stringsMesh.computeBoundingSphere();

  treeRoot.add(baublesMesh, capsMesh, stringsMesh);
  disposableGeos.push(baubleGeo, capGeo, stringGeo);
  disposableMats.push(baubleMat);

  // =========================================================
  // 4. Festive Grounded "Happy New Year 2027" Signboard
  // =========================================================
  const signGroup = new THREE.Group();
  const signX = -1.78;
  const signZ = 2.48;
  const signGroundY = groundHeightAt(signX, signZ);
  signGroup.position.set(signX, signGroundY - 0.03, signZ);
  // Face the hero camera cleanly (-4.2, 2.55, 8.6)
  signGroup.rotation.y = Math.atan2(-4.2 - signX, 8.6 - signZ);
  worldRoot.add(signGroup);

  const postMat = new THREE.MeshStandardMaterial({
    color: '#4a2f1d',
    roughness: 0.88,
    metalness: 0.02,
  });
  const plaqueFrameMat = new THREE.MeshPhysicalMaterial({
    color: '#064e3b',
    roughness: 0.34,
    metalness: 0.22,
    clearcoat: 0.72,
  });
  const signTex = createSignBannerTexture(maxAnisotropy);
  const signFaceMat = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.26,
    metalness: 0.14,
    emissive: new THREE.Color('#fef08a'),
    emissiveMap: signTex,
    emissiveIntensity: 0.22,
  });
  disposableTexs.push(signTex);
  disposableMats.push(postMat, plaqueFrameMat, signFaceMat);

  const postGeo = new THREE.CylinderGeometry(0.055, 0.068, 1.32, 10);
  const capBallGeo = new THREE.SphereGeometry(0.072, 12, 10);
  [-0.64, 0.64].forEach((px) => {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, 0.66, -0.02);
    post.castShadow = !isSoftwareGl;
    post.receiveShadow = true;
    signGroup.add(post);

    const ball = new THREE.Mesh(capBallGeo, goldMetalMat);
    ball.position.set(px, 1.35, -0.02);
    signGroup.add(ball);
  });

  const frameGeo = new THREE.BoxGeometry(1.72, 0.9, 0.09);
  const frameMesh = new THREE.Mesh(frameGeo, plaqueFrameMat);
  frameMesh.position.set(0, 0.96, 0.02);
  frameMesh.castShadow = !isSoftwareGl;
  frameMesh.receiveShadow = true;
  signGroup.add(frameMesh);

  const trimGeo = new THREE.BoxGeometry(1.76, 0.045, 0.11);
  const topTrim = new THREE.Mesh(trimGeo, goldMetalMat);
  topTrim.position.set(0, 1.42, 0.02);
  const botTrim = new THREE.Mesh(trimGeo, goldMetalMat);
  botTrim.position.set(0, 0.5, 0.02);
  signGroup.add(topTrim, botTrim);

  const faceGeo = new THREE.PlaneGeometry(1.62, 0.8);
  const faceFront = new THREE.Mesh(faceGeo, signFaceMat);
  faceFront.position.set(0, 0.96, 0.068);
  const faceBack = new THREE.Mesh(faceGeo, signFaceMat);
  faceBack.position.set(0, 0.96, -0.028);
  faceBack.rotation.y = Math.PI;
  signGroup.add(faceFront, faceBack);

  disposableGeos.push(postGeo, capBallGeo, frameGeo, trimGeo, faceGeo);

  // =========================================================
  // 5. Wrapped New Year Gift Boxes Resting Flush at Tree Roots
  // =========================================================
  const giftSpecs = [
    { x: -0.95, z: 1.55, w: 0.46, h: 0.36, d: 0.44, box: '#dc2626', ribbon: '#fde047', yaw: 0.35 },
    { x: 0.98, z: 1.42, w: 0.42, h: 0.48, d: 0.42, box: '#047857', ribbon: '#fbbf24', yaw: -0.42 },
    { x: 0.32, z: 1.88, w: 0.38, h: 0.28, d: 0.34, box: '#2563eb', ribbon: '#f8fafc', yaw: 0.18 },
    { x: -1.48, z: 0.92, w: 0.36, h: 0.3, d: 0.36, box: '#eab308', ribbon: '#b91c1c', yaw: 0.72 },
    { x: 1.38, z: 0.78, w: 0.44, h: 0.32, d: 0.38, box: '#be123c', ribbon: '#fef08a', yaw: -0.25 },
  ];

  const bowLoopGeo = new THREE.TorusGeometry(0.065, 0.018, 8, 16);
  disposableGeos.push(bowLoopGeo);

  giftSpecs.forEach((g) => {
    const gift = new THREE.Group();
    const gy = groundHeightAt(g.x, g.z);
    gift.position.set(g.x, gy - 0.02, g.z);
    gift.rotation.y = g.yaw;

    const bGeo = new THREE.BoxGeometry(g.w, g.h, g.d);
    const lGeo = new THREE.BoxGeometry(g.w + 0.04, 0.08, g.d + 0.04);
    const rGeoA = new THREE.BoxGeometry(g.w + 0.055, g.h + 0.055, 0.065);
    const rGeoB = new THREE.BoxGeometry(0.065, g.h + 0.055, g.d + 0.055);

    const bMat = new THREE.MeshPhysicalMaterial({
      color: g.box,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.45,
    });
    const rMat = new THREE.MeshPhysicalMaterial({
      color: g.ribbon,
      roughness: 0.2,
      metalness: 0.75,
    });

    const boxMesh = new THREE.Mesh(bGeo, bMat);
    boxMesh.position.y = g.h / 2;
    boxMesh.castShadow = !isSoftwareGl;
    boxMesh.receiveShadow = true;

    const lidMesh = new THREE.Mesh(lGeo, bMat);
    lidMesh.position.y = g.h + 0.015;
    lidMesh.castShadow = !isSoftwareGl;

    const ribA = new THREE.Mesh(rGeoA, rMat);
    ribA.position.y = g.h / 2 + 0.018;
    const ribB = new THREE.Mesh(rGeoB, rMat);
    ribB.position.y = g.h / 2 + 0.018;

    const bow1 = new THREE.Mesh(bowLoopGeo, rMat);
    bow1.position.set(-0.045, g.h + 0.085, 0);
    bow1.rotation.set(0.2, 0.3, 0.55);

    const bow2 = new THREE.Mesh(bowLoopGeo, rMat);
    bow2.position.set(0.045, g.h + 0.085, 0);
    bow2.rotation.set(0.2, -0.3, -0.55);

    gift.add(boxMesh, lidMesh, ribA, ribB, bow1, bow2);
    worldRoot.add(gift);

    disposableGeos.push(bGeo, lGeo, rGeoA, rGeoB);
    disposableMats.push(bMat, rMat);
  });

  // =========================================================
  // 6. Floating Warm Golden Sky Lanterns Drifting Above Canopy
  // =========================================================
  const lanternBodyGeo = new THREE.CylinderGeometry(0.2, 0.14, 0.42, 10, 1, true);
  const lanternGlowGeo = new THREE.SphereGeometry(0.11, 10, 8);
  const lanternRimGeo = new THREE.TorusGeometry(0.14, 0.012, 6, 16);
  const lanternBodyMat = new THREE.MeshBasicMaterial({
    color: '#fdba74',
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const lanternGlowMat = new THREE.MeshBasicMaterial({
    color: '#fffbeb',
    toneMapped: false,
  });
  disposableGeos.push(lanternBodyGeo, lanternGlowGeo, lanternRimGeo);
  disposableMats.push(lanternBodyMat, lanternGlowMat);

  interface SkyLantern {
    group: THREE.Group;
    baseX: number;
    baseZ: number;
    y: number;
    speed: number;
    phase: number;
  }
  const lanterns: SkyLantern[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + 0.4;
    const rad = 5.4 + seededRand(i, 601) * 6.5;
    const lx = Math.cos(angle) * rad;
    const lz = Math.sin(angle) * rad;
    const ly = 3.5 + seededRand(i, 602) * 7.5;

    const lg = new THREE.Group();
    const body = new THREE.Mesh(lanternBodyGeo, lanternBodyMat);
    const core = new THREE.Mesh(lanternGlowGeo, lanternGlowMat);
    core.position.y = -0.1;
    const rim = new THREE.Mesh(lanternRimGeo, goldMetalMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.21;
    lg.add(body, core, rim);
    lg.position.set(lx, ly, lz);
    lg.scale.setScalar(0.82 + seededRand(i, 603) * 0.42);
    worldRoot.add(lg);
    lanterns.push({
      group: lg,
      baseX: lx,
      baseZ: lz,
      y: ly,
      speed: 0.22 + seededRand(i, 604) * 0.16,
      phase: i * 1.3,
    });
  }

  // =========================================================
  // 7. Gentle Golden Confetti Sparkles Around Tree Canopy
  // =========================================================
  const sparkleCount = 64;
  const sparklePos = new Float32Array(sparkleCount * 3);
  const sparkleColors = new Float32Array(sparkleCount * 3);
  const sparkleData = Array.from({ length: sparkleCount }, (_, i) => {
    const a = seededRand(i, 801) * Math.PI * 2;
    const r = 1.1 + seededRand(i, 802) * 3.8;
    const y = 1.6 + seededRand(i, 803) * 5.2;
    const c = new THREE.Color(bulbPalette[i % bulbPalette.length]);
    sparkleColors[i * 3] = c.r;
    sparkleColors[i * 3 + 1] = c.g;
    sparkleColors[i * 3 + 2] = c.b;
    sparklePos[i * 3] = Math.cos(a) * r;
    sparklePos[i * 3 + 1] = y;
    sparklePos[i * 3 + 2] = Math.sin(a) * r;
    return {
      angle: a,
      radius: r,
      y,
      speed: 0.16 + seededRand(i, 804) * 0.18,
      phase: i * 0.7,
    };
  });

  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePos, 3));
  sparkleGeo.setAttribute('color', new THREE.BufferAttribute(sparkleColors, 3));
  const glowTex = createGlowDotTexture();
  const sparkleMat = new THREE.PointsMaterial({
    size: 0.2,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sparklePoints = new THREE.Points(sparkleGeo, sparkleMat);
  sparklePoints.frustumCulled = false;
  treeRoot.add(sparklePoints);
  disposableGeos.push(sparkleGeo);
  disposableTexs.push(glowTex);
  disposableMats.push(sparkleMat);

  // =========================================================
  // 8. Aerial Sky Banner: "Happy New Year 2027 | Leaf"
  // =========================================================
  const skyBannerGroup = new THREE.Group();
  const bannerX = 2.6;
  const bannerY = 7.45;
  const bannerZ = -5.4;
  skyBannerGroup.position.set(bannerX, bannerY, bannerZ);
  // Orient cleanly toward the default hero camera (-4.2, 2.55, 8.6)
  skyBannerGroup.rotation.y = Math.atan2(-4.2 - bannerX, 8.6 - bannerZ);
  worldRoot.add(skyBannerGroup);

  const bannerW = 5.9;
  const bannerH = 1.48;
  const bannerGeo = new THREE.PlaneGeometry(bannerW, bannerH, 16, 4);
  const bannerBackGeo = new THREE.PlaneGeometry(bannerW, bannerH, 16, 4);
  const bannerTex = createSkyBannerTexture(maxAnisotropy);
  const bannerMat = new THREE.MeshBasicMaterial({
    map: bannerTex,
    transparent: true,
    alphaTest: 0.25,
    toneMapped: false,
  });
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.z = 0.018;
  const bannerBack = new THREE.Mesh(bannerBackGeo, bannerMat);
  bannerBack.position.z = -0.018;
  bannerBack.rotation.y = Math.PI;
  skyBannerGroup.add(bannerFront, bannerBack);

  // Cache original vertices for smooth zero-GC parallel cloth breeze ripple
  const bannerPosAttr = bannerGeo.attributes.position as THREE.BufferAttribute;
  const bannerBackPosAttr = bannerBackGeo.attributes.position as THREE.BufferAttribute;
  const bannerBaseZ = new Float32Array(bannerPosAttr.count);
  for (let i = 0; i < bannerPosAttr.count; i++) {
    bannerBaseZ[i] = bannerPosAttr.getZ(i);
  }

  // Two festive side balloons lifting the sky banner
  const balloonGeo = new THREE.SphereGeometry(0.32, 16, 14);
  balloonGeo.scale(1, 1.18, 1);
  const balloonKnotGeo = new THREE.ConeGeometry(0.06, 0.09, 8);
  const tetherGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.92, 5);
  const goldBalloonMat = new THREE.MeshPhysicalMaterial({
    color: '#fbbf24',
    metalness: 0.72,
    roughness: 0.16,
    clearcoat: 1.0,
    emissive: new THREE.Color('#d97706'),
    emissiveIntensity: 0.2,
  });
  const rubyBalloonMat = new THREE.MeshPhysicalMaterial({
    color: '#e11d48',
    metalness: 0.65,
    roughness: 0.18,
    clearcoat: 1.0,
    emissive: new THREE.Color('#be123c'),
    emissiveIntensity: 0.16,
  });

  [-1, 1].forEach((side) => {
    const bMat = side === -1 ? goldBalloonMat : rubyBalloonMat;
    const holderX = side * (bannerW * 0.44);

    const balloon = new THREE.Mesh(balloonGeo, bMat);
    balloon.position.set(holderX + side * 0.18, bannerH * 0.5 + 0.98, 0);
    skyBannerGroup.add(balloon);

    const knot = new THREE.Mesh(balloonKnotGeo, bMat);
    knot.position.set(holderX + side * 0.18, bannerH * 0.5 + 0.58, 0);
    skyBannerGroup.add(knot);

    const tether = new THREE.Mesh(tetherGeo, goldMetalMat);
    tether.position.set(holderX + side * 0.09, bannerH * 0.5 + 0.22, 0);
    tether.rotation.z = -side * 0.2;
    skyBannerGroup.add(tether);
  });

  // Two delicate gold finial poles on banner inner edges
  const sideRodGeo = new THREE.CylinderGeometry(0.028, 0.028, bannerH * 0.92, 8);
  [-1, 1].forEach((side) => {
    const rod = new THREE.Mesh(sideRodGeo, goldMetalMat);
    rod.position.set(side * (bannerW * 0.48), 0, 0);
    skyBannerGroup.add(rod);
  });

  disposableGeos.push(bannerGeo, bannerBackGeo, balloonGeo, balloonKnotGeo, tetherGeo, sideRodGeo);
  disposableTexs.push(bannerTex);
  disposableMats.push(bannerMat, goldBalloonMat, rubyBalloonMat);

  let twinkleTimer = 0;

  const animate = (t: number, dt: number) => {
    // Rotate & gently bob the 2027 golden topper star
    topperGroup.rotation.y = t * 0.52;
    topperGroup.position.y = 6.28 + Math.sin(t * 1.4) * 0.06;
    starHalo.rotation.z = -t * 0.4;
    starMat.emissiveIntensity = 0.56 + Math.sin(t * 2.8) * 0.18;

    // Gentle festive twinkle across fairy-light bulbs (~12Hz update for zero overhead)
    twinkleTimer += dt;
    if (twinkleTimer > 0.085) {
      twinkleTimer = 0;
      for (let i = 0; i < totalBulbs; i++) {
        const pulse = 0.65 + 0.35 * Math.sin(t * 3.1 + i * 0.92);
        _color.copy(bulbBaseColors[i]).multiplyScalar(0.75 + pulse * 0.65);
        bulbsMesh.setColorAt(i, _color);
      }
      if (bulbsMesh.instanceColor) bulbsMesh.instanceColor.needsUpdate = true;
    }

    // Drift golden sky lanterns upward slowly and loop
    for (let i = 0; i < lanterns.length; i++) {
      const l = lanterns[i];
      l.y += l.speed * dt;
      if (l.y > 12.2) l.y = 2.8;
      l.group.position.set(
        l.baseX + Math.sin(t * 0.4 + l.phase) * 0.48,
        l.y,
        l.baseZ + Math.cos(t * 0.34 + l.phase) * 0.42,
      );
      l.group.rotation.y = t * 0.25 + l.phase;
    }

    // Subtle floating festive sparkles around the canopy
    const posAttr = sparkleGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sparkleCount; i++) {
      const s = sparkleData[i];
      s.y += s.speed * dt;
      if (s.y > 7.2) s.y = 1.6;
      const a = s.angle + t * 0.09;
      posAttr.setXYZ(
        i,
        Math.cos(a) * s.radius + Math.sin(t * 1.1 + s.phase) * 0.14,
        s.y,
        Math.sin(a) * s.radius + Math.cos(t * 0.9 + s.phase) * 0.14,
      );
    }
    posAttr.needsUpdate = true;

    // Gentle floating motion & fabric breeze wave on the aerial sky banner
    skyBannerGroup.position.y = bannerY + Math.sin(t * 0.95) * 0.18;
    skyBannerGroup.rotation.z = Math.sin(t * 0.65) * 0.028;
    for (let i = 0; i < bannerPosAttr.count; i++) {
      const bx = bannerPosAttr.getX(i);
      const wave = Math.sin(bx * 0.95 - t * 2.2) * 0.085;
      bannerPosAttr.setZ(i, bannerBaseZ[i] + wave);
      // Negate X and wave on Y-rotated back face so both sheets wave identically in world space
      const backWave = Math.sin(-bannerBackPosAttr.getX(i) * 0.95 - t * 2.2) * 0.085;
      bannerBackPosAttr.setZ(i, bannerBaseZ[i] - backWave);
    }
    bannerPosAttr.needsUpdate = true;
    bannerBackPosAttr.needsUpdate = true;
  };

  return {
    treeRoot,
    worldRoot,
    animate,
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTexs.forEach((tx) => tx.dispose());
    },
  };
}
