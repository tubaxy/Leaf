import * as THREE from 'three';
import type { TreeBirdPhase } from '../../shared/types.ts';

export interface BirdNestRig {
  root: THREE.Group;
  hitMesh: THREE.Mesh;
  updatePhase: (phase: TreeBirdPhase) => void;
  animate: (
    t: number,
    dt: number,
    phase: TreeBirdPhase,
    isHatching: boolean,
    isBoxOpening: boolean,
  ) => void;
  dispose: () => void;
}

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _flyPos = new THREE.Vector3();
const _flyTan = new THREE.Vector3();
const _perchPos = new THREE.Vector3(-0.27, 0.19, -0.17);

function shortestAngleLerp(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function createWovenNestTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5c3c22';
  ctx.fillRect(0, 0, size, size);

  const tones = ['#734d2c', '#8b6038', '#4a2f18', '#a37749', '#624227', '#b08655'];
  for (let i = 0; i < 240; i++) {
    const y = (i / 240) * size;
    const x = ((i * 59) % size) - 30;
    const len = 46 + (i % 5) * 18;
    const curve = ((i % 7) - 3) * 4.5;
    ctx.strokeStyle = tones[i % tones.length];
    ctx.lineWidth = 2.2 + (i % 3) * 1.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y + curve, x + len, y + ((i % 3) - 1) * 5);
    ctx.stroke();
  }

  // Soft moss flecks & woven shadow crevices
  for (let i = 0; i < 65; i++) {
    const x = (i * 83 + 17) % size;
    const y = (i * 137 + 11) % size;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(92, 133, 52, 0.34)' : 'rgba(34, 20, 10, 0.28)';
    ctx.beginPath();
    ctx.ellipse(x, y, 5 + (i % 4), 2.5, (i % 6) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createBirdPlumageTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich emerald-teal back fading seamlessly to glowing saffron-gold & cream chest
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#0b5345');
  grad.addColorStop(0.22, '#15803d');
  grad.addColorStop(0.35, '#22c55e');
  grad.addColorStop(0.43, '#f59e0b');
  grad.addColorStop(0.5, '#fef3c7');
  grad.addColorStop(0.57, '#f59e0b');
  grad.addColorStop(0.65, '#22c55e');
  grad.addColorStop(0.78, '#15803d');
  grad.addColorStop(1.0, '#0b5345');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft vertical warmth from throat down belly
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(255, 251, 235, 0.22)');
  vGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.0)');
  vGrad.addColorStop(1.0, 'rgba(6, 78, 59, 0.34)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Delicate scalloped feather barbules
  for (let row = 8; row < h; row += 10) {
    for (let col = 4; col < w; col += 14) {
      const xOff = ((row / 10) % 2) * 7;
      ctx.strokeStyle =
        col > 96 && col < 160
          ? 'rgba(217, 119, 6, 0.16)'
          : 'rgba(187, 247, 208, 0.18)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(col + xOff, row, 6.2, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSpeckledEggTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#fffdf5');
  grad.addColorStop(0.55, '#fde68a');
  grad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 110; i++) {
    const x = ((i * 73 + 29) % 250) + 3;
    const y = ((i * 113 + 17) % 250) + 3;
    const r = 1.5 + (i % 5) * 1.0;
    ctx.fillStyle =
      i % 3 === 0 ? 'rgba(21, 128, 61, 0.26)' : 'rgba(146, 64, 14, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createMysteryEmblemTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, size - 16, size - 16);

  ctx.fillStyle = '#fde047';
  ctx.font = '900 84px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSparkleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 240, 1)');
  grad.addColorStop(0.35, 'rgba(253, 224, 71, 0.85)');
  grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFeatherBladeGeometry(length: number, width: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(width * 0.56, length * 0.25, width * 0.44, length * 0.72);
  shape.quadraticCurveTo(width * 0.18, length * 0.98, 0, length);
  shape.quadraticCurveTo(-width * 0.18, length * 0.98, -width * 0.44, length * 0.72);
  shape.quadraticCurveTo(-width * 0.56, length * 0.25, 0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.003,
    bevelThickness: 0.003,
    curveSegments: 8,
  });
  // Point along -Z so rotating wings outward spreads naturally
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function createTreeBirdAndNest(params: {
  anchor: THREE.Vector3;
  facingYaw: number;
  maxAnisotropy: number;
  isSoftwareGl: boolean;
}): BirdNestRig {
  const { anchor, facingYaw, maxAnisotropy, isSoftwareGl } = params;

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const root = new THREE.Group();
  root.position.copy(anchor);
  root.rotation.y = facingYaw;

  // =========================================================
  // 1. Artisan Woven Twig, Moss & Blossom Nest
  // =========================================================
  const nestGroup = new THREE.Group();
  root.add(nestGroup);

  const nestTex = createWovenNestTexture(maxAnisotropy);
  const nestBowlMat = new THREE.MeshStandardMaterial({
    map: nestTex,
    roughness: 0.9,
    metalness: 0.0,
  });
  const twigMat = new THREE.MeshStandardMaterial({
    color: '#6b4526',
    roughness: 0.9,
    metalness: 0.0,
  });
  const twigWarmMat = new THREE.MeshStandardMaterial({
    color: '#936438',
    roughness: 0.85,
    metalness: 0.0,
  });
  const mossMat = new THREE.MeshStandardMaterial({
    color: '#4d7c2b',
    roughness: 0.86,
    metalness: 0.0,
  });
  const downCushionMat = new THREE.MeshStandardMaterial({
    color: '#efe7d2',
    roughness: 0.95,
    metalness: 0.0,
  });
  const nestLeafMat = new THREE.MeshStandardMaterial({
    color: '#22c55e',
    roughness: 0.52,
    side: THREE.DoubleSide,
  });
  const blossomPetalMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    roughness: 0.42,
    emissive: new THREE.Color('#fef3c7'),
    emissiveIntensity: 0.14,
  });
  const blossomCoreMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    roughness: 0.35,
  });

  disposableTexs.push(nestTex);
  disposableMats.push(
    nestBowlMat,
    twigMat,
    twigWarmMat,
    mossMat,
    downCushionMat,
    nestLeafMat,
    blossomPetalMat,
    blossomCoreMat,
  );

  // Outer woven bowl
  const nestBowlProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.075),
    new THREE.Vector2(0.24, -0.06),
    new THREE.Vector2(0.41, 0.025),
    new THREE.Vector2(0.46, 0.135),
    new THREE.Vector2(0.41, 0.19),
    new THREE.Vector2(0.32, 0.16),
    new THREE.Vector2(0.27, 0.055),
    new THREE.Vector2(0.0, 0.03),
  ];
  const nestBowlGeo = new THREE.LatheGeometry(nestBowlProfile, 26);
  nestBowlGeo.computeVertexNormals();
  const nestBowlMesh = new THREE.Mesh(nestBowlGeo, nestBowlMat);
  nestBowlMesh.castShadow = !isSoftwareGl;
  nestBowlMesh.receiveShadow = true;
  nestGroup.add(nestBowlMesh);
  disposableGeos.push(nestBowlGeo);

  // Soft mossy inner ring + warm cozy down bed
  const mossCushionGeo = new THREE.TorusGeometry(0.25, 0.062, 10, 22);
  mossCushionGeo.scale(1, 1, 0.55);
  const mossCushion = new THREE.Mesh(mossCushionGeo, mossMat);
  mossCushion.rotation.x = Math.PI / 2;
  mossCushion.position.set(0, 0.095, 0);
  mossCushion.receiveShadow = true;
  nestGroup.add(mossCushion);

  const downGeo = new THREE.SphereGeometry(0.24, 16, 10);
  downGeo.scale(1, 0.22, 1);
  const downMesh = new THREE.Mesh(downGeo, downCushionMat);
  downMesh.position.set(0, 0.048, 0);
  downMesh.receiveShadow = true;
  nestGroup.add(downMesh);
  disposableGeos.push(mossCushionGeo, downGeo);

  // Organic braided rim coils (7 undulating twig hoops)
  for (let i = 0; i < 7; i++) {
    const pts: THREE.Vector3[] = [];
    const baseR = 0.34 + (i % 3) * 0.036;
    const baseY = 0.08 + i * 0.015;
    for (let s = 0; s < 14; s++) {
      const a = (s / 14) * Math.PI * 2;
      const waveR = baseR + Math.sin(a * 3 + i * 1.4) * 0.022;
      const waveY = baseY + Math.cos(a * 4 - i * 0.9) * 0.016;
      pts.push(new THREE.Vector3(Math.cos(a) * waveR, waveY, Math.sin(a) * waveR));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const coilGeo = new THREE.TubeGeometry(curve, 32, 0.014 + (i % 2) * 0.005, 6, true);
    const coilMesh = new THREE.Mesh(coilGeo, i % 2 === 0 ? twigMat : twigWarmMat);
    coilMesh.castShadow = !isSoftwareGl;
    nestGroup.add(coilMesh);
    disposableGeos.push(coilGeo);
  }

  // Graceful curved protruding twigs
  const stickGeo = new THREE.CylinderGeometry(0.005, 0.011, 0.34, 5);
  disposableGeos.push(stickGeo);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (i % 2) * 0.14;
    const stick = new THREE.Mesh(stickGeo, i % 2 === 0 ? twigMat : twigWarmMat);
    stick.position.set(Math.cos(a) * 0.39, 0.095 + (i % 3) * 0.022, Math.sin(a) * 0.39);
    stick.rotation.set((i % 2 === 0 ? 1 : -1) * 0.3, a, Math.PI * (0.39 + (i % 3) * 0.04));
    nestGroup.add(stick);
  }

  // Lush moss tufts + tiny spring blossoms tucked around the nest rim
  const mossTuftGeo = new THREE.DodecahedronGeometry(0.048, 1);
  mossTuftGeo.scale(1.25, 0.65, 1.0);
  const petalGeo = new THREE.SphereGeometry(0.022, 8, 6);
  petalGeo.scale(1.3, 0.45, 0.85);
  const coreGeo = new THREE.SphereGeometry(0.013, 8, 6);
  const nestLeafGeo = createFeatherBladeGeometry(0.11, 0.055);
  disposableGeos.push(mossTuftGeo, petalGeo, coreGeo, nestLeafGeo);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.35;
    const tuft = new THREE.Mesh(mossTuftGeo, mossMat);
    tuft.position.set(Math.cos(a) * 0.41, 0.13 + (i % 2) * 0.025, Math.sin(a) * 0.41);
    tuft.rotation.y = -a;
    nestGroup.add(tuft);

    // Subtle green leaf sprig tucked under blossoms
    if (i % 2 === 0) {
      const leaf = new THREE.Mesh(nestLeafGeo, nestLeafMat);
      leaf.position.set(Math.cos(a + 0.12) * 0.43, 0.15, Math.sin(a + 0.12) * 0.43);
      leaf.rotation.set(0.32, -a + Math.PI * 0.5, 0.15);
      nestGroup.add(leaf);
    }

    // Tiny white & gold woodland flowers on front/side rim
    if (i === 0 || i === 1 || i === 3 || i === 5 || i === 6) {
      const flower = new THREE.Group();
      flower.position.set(Math.cos(a) * 0.435, 0.175, Math.sin(a) * 0.435);
      flower.lookAt(Math.cos(a) * 1.4, 0.45, Math.sin(a) * 1.4);
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2;
        const petal = new THREE.Mesh(petalGeo, blossomPetalMat);
        petal.position.set(Math.cos(pa) * 0.022, Math.sin(pa) * 0.022, 0);
        petal.rotation.z = pa;
        flower.add(petal);
      }
      const core = new THREE.Mesh(coreGeo, blossomCoreMat);
      core.position.z = 0.008;
      flower.add(core);
      nestGroup.add(flower);
    }
  }

  // =========================================================
  // 2. Sculpted, Cute & Vibrant 3D Paradise Songbird
  // =========================================================
  const birdGroup = new THREE.Group();
  birdGroup.position.copy(_perchPos);
  birdGroup.rotation.y = 0.44;
  root.add(birdGroup);

  const plumageTex = createBirdPlumageTexture(maxAnisotropy);
  const plumageMat = new THREE.MeshPhysicalMaterial({
    map: plumageTex,
    roughness: 0.44,
    metalness: 0.04,
    sheen: 0.55,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color('#fef08a'),
  });
  const headTealMat = new THREE.MeshPhysicalMaterial({
    color: '#0f766e',
    roughness: 0.42,
    metalness: 0.05,
    sheen: 0.6,
    sheenColor: new THREE.Color('#5eead4'),
  });
  const cheekGoldMat = new THREE.MeshStandardMaterial({
    color: '#fde68a',
    roughness: 0.55,
  });
  const blushMat = new THREE.MeshStandardMaterial({
    color: '#fb7185',
    roughness: 0.6,
  });
  const wingCovertMat = new THREE.MeshPhysicalMaterial({
    color: '#15803d',
    roughness: 0.46,
    sheen: 0.45,
    sheenColor: new THREE.Color('#fde047'),
  });
  const wingPrimaryMat = new THREE.MeshStandardMaterial({
    color: '#064e3b',
    roughness: 0.48,
    metalness: 0.06,
  });
  const featherTipGoldMat = new THREE.MeshStandardMaterial({
    color: '#eab308',
    roughness: 0.4,
    metalness: 0.1,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    roughness: 0.22,
    metalness: 0.14,
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: '#060912',
    roughness: 0.04,
    clearcoat: 1.0,
    metalness: 0.05,
  });
  const eyeGlintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const crestMat = new THREE.MeshStandardMaterial({
    color: '#facc15',
    roughness: 0.36,
    metalness: 0.06,
  });

  disposableTexs.push(plumageTex);
  disposableMats.push(
    plumageMat,
    headTealMat,
    cheekGoldMat,
    blushMat,
    wingCovertMat,
    wingPrimaryMat,
    featherTipGoldMat,
    beakMat,
    eyeMat,
    eyeGlintMat,
    crestMat,
  );

  // Smooth plump teardrop songbird torso
  const torsoProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.17),
    new THREE.Vector2(0.088, -0.135),
    new THREE.Vector2(0.148, -0.025),
    new THREE.Vector2(0.145, 0.085),
    new THREE.Vector2(0.095, 0.165),
    new THREE.Vector2(0.0, 0.19),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 22);
  torsoGeo.rotateX(Math.PI * 0.28);
  torsoGeo.computeVertexNormals();
  const torsoMesh = new THREE.Mesh(torsoGeo, plumageMat);
  torsoMesh.position.set(0, 0.16, 0);
  torsoMesh.castShadow = !isSoftwareGl;
  birdGroup.add(torsoMesh);
  disposableGeos.push(torsoGeo);

  // Articulated Head + Cheek Patches + Rosy Blush + Blinking Eyes + Hinged Beak
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.315, 0.115);
  birdGroup.add(headGroup);

  const headGeo = new THREE.SphereGeometry(0.108, 22, 16);
  headGeo.scale(0.96, 0.98, 1.07);
  const headMesh = new THREE.Mesh(headGeo, headTealMat);
  headMesh.castShadow = !isSoftwareGl;
  headGroup.add(headMesh);
  disposableGeos.push(headGeo);

  // Golden cream throat/cheek patches + rosy cheeks
  const cheekGeo = new THREE.SphereGeometry(0.048, 12, 10);
  cheekGeo.scale(0.65, 0.85, 0.92);
  const blushGeo = new THREE.SphereGeometry(0.021, 10, 8);
  blushGeo.scale(0.5, 0.72, 0.85);
  disposableGeos.push(cheekGeo, blushGeo);
  [-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(cheekGeo, cheekGoldMat);
    cheek.position.set(side * 0.068, -0.022, 0.052);
    headGroup.add(cheek);

    const blush = new THREE.Mesh(blushGeo, blushMat);
    blush.position.set(side * 0.082, -0.008, 0.062);
    headGroup.add(blush);
  });

  // Sculpted curved crest feathers
  const crestBladeGeo = createFeatherBladeGeometry(0.125, 0.044);
  disposableGeos.push(crestBladeGeo);
  [
    { x: -0.018, z: -0.01, pitch: -0.78, roll: 0.18, s: 0.9 },
    { x: 0.0, z: 0.005, pitch: -0.62, roll: 0.0, s: 1.15 },
    { x: 0.018, z: -0.01, pitch: -0.78, roll: -0.18, s: 0.9 },
  ].forEach((c) => {
    const crest = new THREE.Mesh(crestBladeGeo, crestMat);
    crest.position.set(c.x, 0.092, c.z);
    crest.rotation.set(c.pitch, 0, c.roll);
    crest.scale.setScalar(c.s);
    headGroup.add(crest);
  });

  // Expressive eyes with dual catchlights
  const eyeGeo = new THREE.SphereGeometry(0.023, 12, 10);
  const glintGeo = new THREE.SphereGeometry(0.0078, 8, 6);
  const glintTinyGeo = new THREE.SphereGeometry(0.004, 6, 6);
  disposableGeos.push(eyeGeo, glintGeo, glintTinyGeo);
  const eyeGroups: THREE.Group[] = [];
  [-1, 1].forEach((side) => {
    const eg = new THREE.Group();
    eg.position.set(side * 0.072, 0.022, 0.075);
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eg.add(eye);
    const glint = new THREE.Mesh(glintGeo, eyeGlintMat);
    glint.position.set(side * 0.006, 0.009, 0.019);
    eg.add(glint);
    const glint2 = new THREE.Mesh(glintTinyGeo, eyeGlintMat);
    glint2.position.set(-side * 0.004, -0.007, 0.019);
    eg.add(glint2);
    headGroup.add(eg);
    eyeGroups.push(eg);
  });

  // Articulated two-piece songbird beak (chirps naturally!)
  const upperBeakGeo = new THREE.ConeGeometry(0.029, 0.105, 10);
  upperBeakGeo.rotateX(Math.PI * 0.54);
  upperBeakGeo.translate(0, 0, 0.045);
  const upperBeak = new THREE.Mesh(upperBeakGeo, beakMat);
  upperBeak.position.set(0, 0.006, 0.092);
  headGroup.add(upperBeak);

  const lowerBeakPivot = new THREE.Group();
  lowerBeakPivot.position.set(0, -0.01, 0.092);
  headGroup.add(lowerBeakPivot);
  const lowerBeakGeo = new THREE.ConeGeometry(0.02, 0.078, 8);
  lowerBeakGeo.rotateX(Math.PI * 0.48);
  lowerBeakGeo.translate(0, 0, 0.032);
  const lowerBeak = new THREE.Mesh(lowerBeakGeo, beakMat);
  lowerBeakPivot.add(lowerBeak);
  disposableGeos.push(upperBeakGeo, lowerBeakGeo);

  // Articulated Sculpted Feather Wings (Fold neatly when perched, spread & sweep in flight!)
  const primaryFeatherGeo = createFeatherBladeGeometry(0.24, 0.068);
  const covertFeatherGeo = createFeatherBladeGeometry(0.14, 0.062);
  disposableGeos.push(primaryFeatherGeo, covertFeatherGeo);

  const buildWing = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.118, 0.215, 0.035);

    const wingFoldPivot = new THREE.Group();
    shoulder.add(wingFoldPivot);

    // 5 fanned primary flight feathers
    for (let f = 0; f < 5; f++) {
      const mat = f === 4 ? featherTipGoldMat : wingPrimaryMat;
      const feather = new THREE.Mesh(primaryFeatherGeo, mat);
      feather.position.set(side * (0.012 + f * 0.004), -f * 0.01, -0.01 - f * 0.005);
      feather.rotation.set(-0.18 - f * 0.05, side * (0.14 + f * 0.1), -side * 0.16);
      feather.scale.set(1, 1, 1.0 - f * 0.07);
      feather.castShadow = !isSoftwareGl;
      wingFoldPivot.add(feather);
    }

    // 3 overlapping emerald covert feathers on shoulder
    for (let c = 0; c < 3; c++) {
      const covert = new THREE.Mesh(covertFeatherGeo, wingCovertMat);
      covert.position.set(side * (0.022 + c * 0.005), 0.012 - c * 0.008, 0.01);
      covert.rotation.set(-0.12 - c * 0.04, side * (0.12 + c * 0.08), -side * 0.14);
      wingFoldPivot.add(covert);
    }

    return { shoulder, wingFoldPivot };
  };

  const leftWing = buildWing(1);
  const rightWing = buildWing(-1);
  birdGroup.add(leftWing.shoulder, rightWing.shoulder);

  // Sculpted 5-blade fan tail (fans wider in flight!)
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.105, -0.14);
  birdGroup.add(tailGroup);
  const tailBladeGeo = createFeatherBladeGeometry(0.25, 0.054);
  disposableGeos.push(tailBladeGeo);
  const tailBlades: THREE.Mesh[] = [];
  [-0.32, -0.16, 0, 0.16, 0.32].forEach((yaw, idx) => {
    const blade = new THREE.Mesh(
      tailBladeGeo,
      idx === 0 || idx === 4 ? featherTipGoldMat : wingPrimaryMat,
    );
    blade.position.set(0, 0, 0);
    blade.rotation.set(0.32, yaw, 0);
    tailGroup.add(blade);
    tailBlades.push(blade);
  });

  // Articulated Legs & Tiny Gripping Toes (tuck in flight!)
  const legsGroup = new THREE.Group();
  legsGroup.position.set(0, 0.075, 0.02);
  birdGroup.add(legsGroup);
  const legGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.115, 6);
  const toeGeo = new THREE.CylinderGeometry(0.004, 0.003, 0.045, 5);
  toeGeo.rotateX(Math.PI / 2);
  disposableGeos.push(legGeo, toeGeo);
  [-0.048, 0.048].forEach((lx) => {
    const leg = new THREE.Mesh(legGeo, beakMat);
    leg.position.set(lx, -0.045, 0);
    legsGroup.add(leg);
    [-0.28, 0, 0.28].forEach((ty) => {
      const toe = new THREE.Mesh(toeGeo, beakMat);
      toe.position.set(lx + ty * 0.02, -0.098, 0.018);
      toe.rotation.y = ty;
      legsGroup.add(toe);
    });
  });

  // =========================================================
  // 3. Periodic Smooth Canopy Flight Curve (Zero-GC Spline)
  // =========================================================
  const flightCurve = new THREE.CatmullRomCurve3(
    [
      _perchPos.clone(),
      new THREE.Vector3(0.14, 0.55, 0.52),
      new THREE.Vector3(1.45, 1.28, 0.95),
      new THREE.Vector3(1.15, 2.08, -0.25),
      new THREE.Vector3(-0.35, 2.32, -0.62),
      new THREE.Vector3(-1.58, 1.48, 0.48),
      new THREE.Vector3(-0.88, 0.72, 0.92),
      new THREE.Vector3(-0.38, 0.34, 0.15),
      _perchPos.clone(),
    ],
    false,
    'catmullrom',
    0.5,
  );

  // =========================================================
  // 4. Speckled 3D Egg with Glowing Crack Ring (egg_ready)
  // =========================================================
  const eggGroup = new THREE.Group();
  eggGroup.position.set(0.05, 0.075, 0.04);
  root.add(eggGroup);

  const eggProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.095, 0.018),
    new THREE.Vector2(0.15, 0.075),
    new THREE.Vector2(0.156, 0.158),
    new THREE.Vector2(0.125, 0.245),
    new THREE.Vector2(0.07, 0.31),
    new THREE.Vector2(0.0, 0.335),
  ];
  const eggGeo = new THREE.LatheGeometry(eggProfile, 22);
  eggGeo.computeVertexNormals();
  const eggTex = createSpeckledEggTexture(maxAnisotropy);
  const eggMat = new THREE.MeshPhysicalMaterial({
    map: eggTex,
    roughness: 0.2,
    metalness: 0.02,
    clearcoat: 0.88,
    clearcoatRoughness: 0.15,
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 0.16,
  });
  disposableGeos.push(eggGeo);
  disposableTexs.push(eggTex);
  disposableMats.push(eggMat);

  const eggMesh = new THREE.Mesh(eggGeo, eggMat);
  eggMesh.castShadow = !isSoftwareGl;
  eggGroup.add(eggMesh);

  const crackGeo = new THREE.TorusGeometry(0.152, 0.009, 6, 20);
  const crackMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0,
  });
  const crackRing = new THREE.Mesh(crackGeo, crackMat);
  crackRing.rotation.set(Math.PI * 0.45, 0.2, 0.15);
  crackRing.position.set(0, 0.15, 0);
  eggGroup.add(crackRing);
  disposableGeos.push(crackGeo);
  disposableMats.push(crackMat);

  const auraGeo = new THREE.TorusGeometry(0.21, 0.015, 8, 24);
  const auraMat = new THREE.MeshBasicMaterial({
    color: '#fde047',
    transparent: true,
    opacity: 0.78,
  });
  disposableGeos.push(auraGeo);
  disposableMats.push(auraMat);

  const eggAura = new THREE.Mesh(auraGeo, auraMat);
  eggAura.rotation.x = Math.PI / 2;
  eggAura.position.set(0, 0.05, 0);
  eggGroup.add(eggAura);

  // =========================================================
  // 5. 3D Mystery Box Chest with Animated Lid & Inner Light
  // =========================================================
  const boxGroup = new THREE.Group();
  boxGroup.position.set(0.05, 0.25, 0.05);
  root.add(boxGroup);

  const chestWoodMat = new THREE.MeshPhysicalMaterial({
    color: '#047857',
    roughness: 0.24,
    metalness: 0.12,
    clearcoat: 0.88,
    clearcoatRoughness: 0.16,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    roughness: 0.2,
    metalness: 0.88,
  });
  const emblemTex = createMysteryEmblemTexture(maxAnisotropy);
  const emblemMat = new THREE.MeshStandardMaterial({
    map: emblemTex,
    roughness: 0.28,
    metalness: 0.1,
    emissive: new THREE.Color('#fde047'),
    emissiveMap: emblemTex,
    emissiveIntensity: 0.34,
  });
  const innerGlowMat = new THREE.MeshBasicMaterial({
    color: '#fef08a',
    transparent: true,
    opacity: 0.0,
  });
  disposableTexs.push(emblemTex);
  disposableMats.push(chestWoodMat, goldTrimMat, emblemMat, innerGlowMat);

  const boxBaseGeo = new THREE.BoxGeometry(0.36, 0.22, 0.28);
  const boxBase = new THREE.Mesh(boxBaseGeo, chestWoodMat);
  boxBase.castShadow = !isSoftwareGl;
  boxGroup.add(boxBase);
  disposableGeos.push(boxBaseGeo);

  const innerGlowGeo = new THREE.SphereGeometry(0.16, 12, 10);
  const innerGlowOrb = new THREE.Mesh(innerGlowGeo, innerGlowMat);
  innerGlowOrb.position.set(0, 0.09, 0);
  boxGroup.add(innerGlowOrb);
  disposableGeos.push(innerGlowGeo);

  const strapGeo = new THREE.BoxGeometry(0.045, 0.23, 0.295);
  disposableGeos.push(strapGeo);
  [-0.11, 0.11].forEach((sx) => {
    const strap = new THREE.Mesh(strapGeo, goldTrimMat);
    strap.position.set(sx, 0, 0);
    boxGroup.add(strap);
  });

  const emblemGeo = new THREE.PlaneGeometry(0.15, 0.15);
  const emblemFront = new THREE.Mesh(emblemGeo, emblemMat);
  emblemFront.position.set(0, 0, 0.144);
  boxGroup.add(emblemFront);
  const emblemBack = new THREE.Mesh(emblemGeo, emblemMat);
  emblemBack.position.set(0, 0, -0.144);
  emblemBack.rotation.y = Math.PI;
  boxGroup.add(emblemBack);
  disposableGeos.push(emblemGeo);

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.11, -0.14);
  boxGroup.add(lidPivot);

  const lidGeo = new THREE.BoxGeometry(0.38, 0.085, 0.3);
  const lidMesh = new THREE.Mesh(lidGeo, chestWoodMat);
  lidMesh.position.set(0, 0.042, 0.14);
  lidPivot.add(lidMesh);

  const lidTrimGeo = new THREE.BoxGeometry(0.39, 0.024, 0.31);
  const lidTrim = new THREE.Mesh(lidTrimGeo, goldTrimMat);
  lidTrim.position.set(0, 0.012, 0.14);
  lidPivot.add(lidTrim);
  disposableGeos.push(lidGeo, lidTrimGeo);

  const boxAura = new THREE.Mesh(auraGeo, auraMat);
  boxAura.rotation.x = Math.PI / 2;
  boxAura.position.set(0, -0.14, 0);
  boxAura.scale.setScalar(1.38);
  boxGroup.add(boxAura);

  // =========================================================
  // 6. Rising Golden Sparkle Burst Particles (Hatch & Box Open)
  // =========================================================
  const sparkleCount = 24;
  const sparklePos = new Float32Array(sparkleCount * 3);
  const sparkleGeo = new THREE.BufferGeometry();
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePos, 3));
  const sparkleTex = createSparkleTexture();
  const sparkleMat = new THREE.PointsMaterial({
    map: sparkleTex,
    size: 0.13,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.0,
  });
  const sparkles = new THREE.Points(sparkleGeo, sparkleMat);
  sparkles.position.set(0.05, 0.16, 0.05);
  root.add(sparkles);
  disposableGeos.push(sparkleGeo);
  disposableTexs.push(sparkleTex);
  disposableMats.push(sparkleMat);

  // =========================================================
  // 7. Invisible Tap Raycast Target
  // =========================================================
  const hitGeo = new THREE.SphereGeometry(0.72, 12, 10);
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.set(0, 0.25, 0);
  hitMesh.userData.isBirdNest = true;
  root.add(hitMesh);
  disposableGeos.push(hitGeo);
  disposableMats.push(hitMat);

  let lidOpenAmount = 0;
  let burstIntensity = 0;
  let flightBlend = 0;

  const updatePhase = (phase: TreeBirdPhase) => {
    eggGroup.visible = phase === 'egg_ready';
    boxGroup.visible = phase === 'box_ready';
  };

  updatePhase('egg_ready');

  const animate = (
    t: number,
    dt: number,
    phase: TreeBirdPhase,
    isHatching: boolean,
    isBoxOpening: boolean,
  ) => {
    const excited =
      phase === 'egg_ready' || phase === 'box_ready' || isHatching || isBoxOpening;

    // Gentle chest breathing + natural blink every ~3.2s
    const breath = 1 + Math.sin(t * 2.8) * 0.025;
    torsoMesh.scale.set(breath, 1, breath);

    const blinkPhase = t % 3.2;
    const eyeScaleY = blinkPhase > 3.04 && blinkPhase < 3.18 ? 0.12 : 1.0;
    eyeGroups[0].scale.y = eyeScaleY;
    eyeGroups[1].scale.y = eyeScaleY;

    // Periodic flight cycle: perches for ~8.5s, flies gracefully around canopy for ~6.5s
    // Pauses flight smoothly if egg is hatching or mystery box is opening
    const cyclePeriod = 15.0;
    const flightDuration = 6.5;
    const cycleTime = (t + 9.5) % cyclePeriod; // First takeoff happens ~5.5s after opening
    const isScheduledFlight =
      !isHatching && !isBoxOpening && cycleTime >= cyclePeriod - flightDuration;

    flightBlend = THREE.MathUtils.damp(flightBlend, isScheduledFlight ? 1 : 0, 5.5, dt);

    if (isScheduledFlight || flightBlend > 0.02) {
      const rawU = THREE.MathUtils.clamp(
        (cycleTime - (cyclePeriod - flightDuration)) / flightDuration,
        0,
        1,
      );
      // Smooth ease-in-out progress along spline
      const u = rawU * rawU * (3 - 2 * rawU);
      flightCurve.getPointAt(u, _flyPos);
      flightCurve.getTangentAt(u, _flyTan).normalize();

      // Blend position smoothly between perched nest rim and flight path
      const hop = Math.abs(Math.sin(t * 3.2)) * 0.015 * (1 - flightBlend);
      birdGroup.position.set(
        THREE.MathUtils.lerp(_perchPos.x, _flyPos.x, flightBlend),
        THREE.MathUtils.lerp(_perchPos.y + hop, _flyPos.y, flightBlend),
        THREE.MathUtils.lerp(_perchPos.z, _flyPos.z, flightBlend),
      );

      // Yaw smoothly along flight tangent, bank into turns, pitch with climb/dive
      const targetYaw = Math.atan2(_flyTan.x, _flyTan.z);
      const bankRoll = THREE.MathUtils.clamp(-_flyPos.x * 0.24, -0.42, 0.42);
      const pitch = -Math.asin(THREE.MathUtils.clamp(_flyTan.y, -0.82, 0.82)) * 0.7;

      birdGroup.rotation.y = shortestAngleLerp(
        birdGroup.rotation.y,
        THREE.MathUtils.lerp(0.44, targetYaw, flightBlend),
        Math.min(1, dt * 8),
      );
      birdGroup.rotation.x = THREE.MathUtils.damp(
        birdGroup.rotation.x,
        pitch * flightBlend,
        7,
        dt,
      );
      birdGroup.rotation.z = THREE.MathUtils.damp(
        birdGroup.rotation.z,
        bankRoll * flightBlend,
        7,
        dt,
      );

      // Spread wings outward (-side * spread around Y) & flap symmetrically up/down around Z
      const glideZone = u > 0.36 && u < 0.56 ? 0.22 : 1.0;
      const flapWave = Math.sin(t * 17.5) * (0.76 * glideZone);
      const wingSpread = 0.92 * flightBlend;
      leftWing.wingFoldPivot.rotation.y = THREE.MathUtils.damp(
        leftWing.wingFoldPivot.rotation.y,
        -wingSpread,
        10,
        dt,
      );
      rightWing.wingFoldPivot.rotation.y = THREE.MathUtils.damp(
        rightWing.wingFoldPivot.rotation.y,
        wingSpread,
        10,
        dt,
      );
      leftWing.wingFoldPivot.rotation.x = THREE.MathUtils.damp(
        leftWing.wingFoldPivot.rotation.x,
        0,
        10,
        dt,
      );
      rightWing.wingFoldPivot.rotation.x = THREE.MathUtils.damp(
        rightWing.wingFoldPivot.rotation.x,
        0,
        10,
        dt,
      );
      leftWing.shoulder.rotation.z = flapWave * flightBlend;
      rightWing.shoulder.rotation.z = -flapWave * flightBlend;

      // Tuck legs neatly under belly during flight, extend just before landing
      const tuck = u > 0.85 ? (1 - (u - 0.85) / 0.15) * flightBlend : flightBlend;
      legsGroup.rotation.x = 0.92 * tuck;

      // Fan tail wider during flight
      tailBlades.forEach((b, idx) => {
        const spreadFactor = 1 + 0.65 * flightBlend;
        b.rotation.y = (idx - 2) * 0.16 * spreadFactor;
      });
      tailGroup.rotation.x = -0.18 * flightBlend + Math.sin(t * 5) * 0.08;

      headGroup.rotation.set(0.08, Math.sin(t * 2.2) * 0.14, 0);
      lowerBeakPivot.rotation.x = 0.04;
    } else {
      // Perched on nest rim: expressive hops, curious head tilts, chirping beak & tiny wing flutters
      const hopFreq = isHatching || isBoxOpening ? 11.0 : excited ? 3.4 : 1.4;
      const hopHeight = isHatching || isBoxOpening ? 0.065 : excited ? 0.032 : 0.008;
      const hop = Math.abs(Math.sin(t * hopFreq)) * hopHeight;
      const rimShuffle = Math.sin(t * 0.72) * 0.032;
      birdGroup.position.set(_perchPos.x + rimShuffle, _perchPos.y + hop, _perchPos.z);
      birdGroup.rotation.y = shortestAngleLerp(birdGroup.rotation.y, 0.44, Math.min(1, dt * 8));
      birdGroup.rotation.x = THREE.MathUtils.damp(birdGroup.rotation.x, 0, 8, dt);
      birdGroup.rotation.z = THREE.MathUtils.damp(birdGroup.rotation.z, 0, 8, dt);

      headGroup.rotation.y = Math.sin(t * 1.3) * 0.36 + Math.sin(t * 2.9) * 0.12;
      headGroup.rotation.z = Math.sin(t * 0.95) * 0.13;
      headGroup.rotation.x =
        phase === 'egg_ready'
          ? 0.12 + Math.sin(t * 3.1) * 0.14
          : Math.sin(t * 2.0) * 0.09 - 0.05;

      // Subtle periodic happy chirp opening beak every few seconds
      const chirpBurst = Math.sin(t * 1.8) > 0.78 ? Math.abs(Math.sin(t * 18)) * 0.24 : 0;
      lowerBeakPivot.rotation.x = chirpBurst;

      // Fold wings neatly when perched, flutter when excited
      leftWing.wingFoldPivot.rotation.y = THREE.MathUtils.damp(
        leftWing.wingFoldPivot.rotation.y,
        0,
        10,
        dt,
      );
      rightWing.wingFoldPivot.rotation.y = THREE.MathUtils.damp(
        rightWing.wingFoldPivot.rotation.y,
        0,
        10,
        dt,
      );

      const wingAmp = isHatching || isBoxOpening ? 0.48 : excited ? 0.24 : 0.045;
      const wingSpeed = isHatching || isBoxOpening ? 14.0 : excited ? 7.6 : 1.8;
      const wingFlap = Math.max(0, Math.sin(t * wingSpeed)) * wingAmp + (excited ? 0.06 : 0);
      leftWing.wingFoldPivot.rotation.x = wingFlap;
      rightWing.wingFoldPivot.rotation.x = wingFlap;
      leftWing.shoulder.rotation.z = wingFlap * 0.45;
      rightWing.shoulder.rotation.z = -wingFlap * 0.45;

      legsGroup.rotation.x = THREE.MathUtils.damp(legsGroup.rotation.x, 0, 10, dt);
      tailGroup.rotation.x = Math.sin(t * 2.9) * 0.12 + (excited ? 0.12 : 0);
      tailBlades.forEach((b, idx) => {
        b.rotation.y = (idx - 2) * 0.14;
      });
    }

    if (eggGroup.visible) {
      const wobbleIntensity = isHatching ? 0.34 : 0.085;
      const wobbleFreq = isHatching ? 18.0 : 4.2;
      eggGroup.rotation.z = Math.sin(t * wobbleFreq) * wobbleIntensity;
      eggGroup.rotation.x = Math.cos(t * (wobbleFreq * 0.8)) * (wobbleIntensity * 0.55);
      eggGroup.position.y =
        0.075 + Math.abs(Math.sin(t * 3.6)) * 0.025 + (isHatching ? 0.09 : 0);
      eggAura.rotation.z = t * 1.25;
      crackMat.opacity = isHatching ? 0.88 : 0.0;
      eggMat.emissiveIntensity = isHatching ? 0.55 : 0.16;
    }

    if (boxGroup.visible) {
      const targetLid = isBoxOpening ? -1.68 : -0.16 - Math.abs(Math.sin(t * 3.0)) * 0.12;
      lidOpenAmount = THREE.MathUtils.damp(lidOpenAmount, targetLid, 10, dt);
      lidPivot.rotation.x = lidOpenAmount;

      const boxLift = isBoxOpening ? 0.18 : 0;
      boxGroup.position.y = THREE.MathUtils.damp(
        boxGroup.position.y,
        0.26 + Math.sin(t * 2.5) * 0.055 + boxLift,
        9,
        dt,
      );
      boxGroup.rotation.y = isBoxOpening ? Math.sin(t * 8) * 0.12 : Math.sin(t * 1.2) * 0.28;
      boxAura.rotation.z = -t * 1.45;
      innerGlowMat.opacity = isBoxOpening ? 0.92 : 0.12;
      innerGlowOrb.scale.setScalar(isBoxOpening ? 1.5 + Math.sin(t * 12) * 0.25 : 0.8);
    } else {
      lidOpenAmount = 0;
    }

    // Golden sparkle burst around nest when egg is ready/hatching or box opens
    const targetBurst = isHatching || isBoxOpening ? 1.0 : excited ? 0.42 : 0.0;
    burstIntensity = THREE.MathUtils.damp(burstIntensity, targetBurst, 8, dt);
    sparkleMat.opacity = burstIntensity;
    if (burstIntensity > 0.02) {
      const posAttr = sparkleGeo.attributes.position as THREE.BufferAttribute;
      const spread = isHatching || isBoxOpening ? 0.55 : 0.32;
      for (let i = 0; i < sparkleCount; i++) {
        const a = (i / sparkleCount) * Math.PI * 2 + t * 1.6;
        const cycle = (t * (isHatching || isBoxOpening ? 1.5 : 0.65) + i * 0.17) % 1;
        const r = 0.14 + cycle * spread;
        posAttr.setXYZ(i, Math.cos(a) * r, cycle * 0.62, Math.sin(a) * r);
      }
      posAttr.needsUpdate = true;
    }
  };

  return {
    root,
    hitMesh,
    updatePhase,
    animate,
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTexs.forEach((tx) => tx.dispose());
    },
  };
}
