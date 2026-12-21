import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  createBarkPBRTextures,
  createCinematicSkyMaterial,
  createContactShadowTexture,
  createDustMoteTexture,
  createFernFrondTexture,
  createGrassTuftGeometry,
  createGroundPBRTextures,
  createLeafCardGeometry,
  createLeafSprigTexture,
  createRockTextures,
  createSunRayMaterial,
  taperOrganicBranch,
} from './treeSceneAssets.ts';

interface TreeSimulator3DProps {
  stage?: number; // 1..5
  water?: number;
  sunlight?: number;
  xp?: number;
  compact?: boolean;
  fullscreen?: boolean;
  showControls?: boolean;
  minimal?: boolean;
  onTapScene?: () => void;
}

const STAGE_SCALES = [0.62, 0.78, 0.91, 1.0, 1.08];

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _vec3 = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const hills =
    dist > 4.8
      ? Math.sin(x * 0.085) * Math.cos(z * 0.095) * 2.1 +
        Math.sin(x * 0.042 + z * 0.055) * 1.35 +
        Math.max(0, dist - 11) * 0.075
      : 0;
  // Gentle organic mound around the gnarled tree root base
  const rootMound = Math.exp(-dist * dist * 0.14) * 0.42;
  const micro = Math.sin(x * 0.65) * Math.cos(z * 0.58) * 0.06;
  return hills + rootMound + micro;
}

function seededRand(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export const TreeSimulator3D: React.FC<TreeSimulator3DProps> = ({
  stage = 4,
  compact = false,
  fullscreen = false,
  onTapScene,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onTapRef = useRef(onTapScene);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    onTapRef.current = onTapScene;
  }, [onTapScene]);

  const targetScaleRef = useRef(STAGE_SCALES[Math.min(4, Math.max(0, stage - 1))] || 1.0);
  useEffect(() => {
    targetScaleRef.current = STAGE_SCALES[Math.min(4, Math.max(0, stage - 1))] || 1.0;
  }, [stage]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 300);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Tap vs orbit drag detection
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      downTime = performance.now();
    };
    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const elapsed = performance.now() - downTime;
      if (dist < 10 && elapsed < 380) {
        onTapRef.current?.();
      }
    };
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    // Warm sunlit golden-sage atmospheric perspective fog
    scene.fog = new THREE.FogExp2('#cfd8c8', 0.019);

    // Low golden-hour cinematic sun direction (back-right relative to hero camera)
    const sunDir = new THREE.Vector3(0.62, 0.36, -0.70).normalize();
    const skyGeo = new THREE.SphereGeometry(90, 36, 24);
    const skyMat = createCinematicSkyMaterial(sunDir);
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // Environment reflection map for realistic Fresnel sheen on waxy leaves & damp bark
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    // Heroic cinematic low-angle lens framing the ancient tree against the golden sun
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 180);
    camera.position.set(-4.2, 2.55, 8.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 2.85, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.055;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 0.28;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 14.5;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.update();

    // Optional GPU post-processing: subtle cinema bloom on sun disc & backlit golden leaf rims
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.24, 0.55, 0.88);
      composer.addPass(bloomPass);
    }

    // Cinematic 3-point golden-hour outdoor lighting rig
    const hemiLight = new THREE.HemisphereLight('#a8d0ee', '#453e24', 0.92);
    hemiLight.position.set(0, 30, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#ffd79c', 3.4);
    sunLight.position.copy(sunDir).multiplyScalar(22);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 48;
    const frustum = 9.5;
    sunLight.shadow.camera.left = -frustum;
    sunLight.shadow.camera.right = frustum;
    sunLight.shadow.camera.top = frustum;
    sunLight.shadow.camera.bottom = -frustum;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.025;
    sunLight.shadow.radius = 3.5;
    scene.add(sunLight);

    // Subtle cool sky bounce fill from opposite shadow side so bark crevices stay rich, not pitch black
    const skyFill = new THREE.DirectionalLight('#9ec7e8', 0.68);
    skyFill.position.set(-10, 6, 12);
    scene.add(skyFill);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const barkTex = createBarkPBRTextures(maxAniso);
    const groundTex = createGroundPBRTextures(maxAniso);
    const rockTex = createRockTextures(maxAniso);
    const leafSprigTex = createLeafSprigTexture(maxAniso);
    const fernTex = createFernFrondTexture(maxAniso);
    const shadowTex = createContactShadowTexture();
    const dustTex = createDustMoteTexture();

    // Shared wind shader uniform
    const windUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone() },
    };

    // =========================================================
    // Rolling Sunlit Woodland Meadow Terrain with Vertex AO
    // =========================================================
    const terrainGeo = new THREE.PlaneGeometry(140, 140, 64, 64);
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position;
    const tColors = new Float32Array(tPos.count * 3);
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const vy = groundHeightAt(vx, vz);
      tPos.setY(i, vy);

      const dist = Math.hypot(vx, vz);
      // Darker rich moss & forest loam under canopy -> warmer sunlit meadow farther out
      const canopyAO = THREE.MathUtils.smoothstep(dist, 0.8, 5.2);
      const sunMeadow = THREE.MathUtils.smoothstep(dist, 6.0, 22.0);
      _color.setRGB(
        THREE.MathUtils.lerp(0.46, 0.88, canopyAO) + sunMeadow * 0.14,
        THREE.MathUtils.lerp(0.44, 0.90, canopyAO) + sunMeadow * 0.08,
        THREE.MathUtils.lerp(0.32, 0.72, canopyAO) - sunMeadow * 0.08,
      );
      tColors[i * 3] = _color.r;
      tColors[i * 3 + 1] = _color.g;
      tColors[i * 3 + 2] = _color.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      map: groundTex.albedo,
      normalMap: groundTex.normal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: groundTex.roughness,
      roughness: 1.0,
      metalness: 0.0,
      vertexColors: true,
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    scene.add(terrain);

    // Dappled canopy contact shadow resting flush on root mound
    const shadowGeo = new THREE.PlaneGeometry(8.8, 8.8, 12, 12);
    shadowGeo.rotateX(-Math.PI / 2);
    const sPos = shadowGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sz = sPos.getZ(i);
      sPos.setY(i, groundHeightAt(sx, sz) + 0.025);
    }
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    // Offset shadow gently opposite the sun vector
    contactShadow.position.set(-sunDir.x * 1.4, 0, -sunDir.z * 1.4);
    scene.add(contactShadow);

    // =========================================================
    // Natural Mossy Granite Boulders around Root Base
    // =========================================================
    const rockGeo = new THREE.IcosahedronGeometry(0.42, 2);
    const rPos = rockGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const y = rPos.getY(i);
      const z = rPos.getZ(i);
      const disp =
        0.78 +
        Math.sin(x * 6.1 + y * 3.7) * 0.14 +
        Math.cos(z * 5.3 - x * 4.2) * 0.11;
      rPos.setXYZ(i, x * disp, y * disp * 0.72, z * disp);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({
      map: rockTex.albedo,
      normalMap: rockTex.normal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.88,
      metalness: 0.04,
    });
    const rockCount = 14;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = !isSoftwareGl;
    rocks.receiveShadow = true;
    for (let i = 0; i < rockCount; i++) {
      const a = seededRand(i, 11) * Math.PI * 2;
      const rad = 1.5 + seededRand(i, 12) * 2.2;
      const rx = Math.cos(a) * rad;
      const rz = Math.sin(a) * rad;
      const ry = groundHeightAt(rx, rz) - 0.06;
      const s = 0.45 + seededRand(i, 13) * 0.78;
      _vec3.set(rx, ry + s * 0.12, rz);
      _euler.set(seededRand(i, 14) * 0.6, a, seededRand(i, 15) * 0.6);
      _quat.setFromEuler(_euler);
      _scale.set(s * 1.25, s * 0.72, s * 1.05);
      _mat4.compose(_vec3, _quat, _scale);
      rocks.setMatrixAt(i, _mat4);
      _color.setHSL(0.24 + seededRand(i, 16) * 0.06, 0.1, 0.72 + seededRand(i, 17) * 0.22);
      rocks.setColorAt(i, _color);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.computeBoundingSphere();
    scene.add(rocks);

    // =========================================================
    // Wind-Swaying Curved Meadow Grass Tufts (NO cartoon cones!)
    // =========================================================
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float gWeight = clamp(position.y * 2.8, 0.0, 1.0);
          float gPhase = 0.0;
          #ifdef USE_INSTANCING
            gPhase = instanceMatrix[3][0] * 0.7 + instanceMatrix[3][2] * 0.9;
          #endif
          float gSway = sin(uTime * 1.45 + gPhase) * 0.08 + sin(uTime * 2.6 + gPhase * 1.7) * 0.025;
          transformed.x += gSway * gWeight * gWeight;
          transformed.z += gSway * 0.45 * gWeight * gWeight;
          `,
        );
    };

    const grassCount = 520;
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    grassMesh.receiveShadow = true;
    for (let i = 0; i < grassCount; i++) {
      const a = seededRand(i, 21) * Math.PI * 2;
      const rad = 1.05 + Math.pow(seededRand(i, 22), 0.72) * 11.5;
      const gx = Math.cos(a) * rad;
      const gz = Math.sin(a) * rad;
      const gy = groundHeightAt(gx, gz) - 0.02;
      _vec3.set(gx, gy, gz);
      _euler.set((seededRand(i, 23) - 0.5) * 0.14, a, (seededRand(i, 24) - 0.5) * 0.14);
      _quat.setFromEuler(_euler);
      const s = 0.72 + seededRand(i, 25) * 0.92;
      _scale.set(s, s * (0.85 + seededRand(i, 26) * 0.65), s);
      _mat4.compose(_vec3, _quat, _scale);
      grassMesh.setMatrixAt(i, _mat4);
      // Natural warm olive to golden meadow grass colors
      const dry = seededRand(i, 27);
      _color.setHSL(0.21 + dry * 0.09, 0.34 + (1 - dry) * 0.16, 0.28 + seededRand(i, 28) * 0.18);
      grassMesh.setColorAt(i, _color);
    }
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    grassMesh.computeBoundingSphere();
    scene.add(grassMesh);

    // =========================================================
    // Woodland Fern Rosettes around Roots & Boulders
    // =========================================================
    const fernGeo = new THREE.PlaneGeometry(0.42, 0.95, 2, 5);
    const fPos = fernGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const fy = fPos.getY(i) + 0.475; // base at 0
      const t = fy / 0.95;
      fPos.setY(i, fy * 0.78);
      fPos.setZ(i, t * t * 0.52); // graceful outward woodland arch
    }
    fernGeo.computeVertexNormals();
    const fernMat = new THREE.MeshStandardMaterial({
      map: fernTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.68,
      metalness: 0.0,
    });
    const fernClusterCenters = [
      { x: -1.65, z: 0.95 },
      { x: 1.72, z: 0.85 },
      { x: -1.25, z: -1.55 },
      { x: 1.45, z: -1.45 },
      { x: 0.25, z: 2.05 },
      { x: -2.4, z: -0.25 },
      { x: 2.35, z: -0.1 },
    ];
    const frondsPerCluster = 7;
    const fernMesh = new THREE.InstancedMesh(
      fernGeo,
      fernMat,
      fernClusterCenters.length * frondsPerCluster,
    );
    fernMesh.castShadow = !isSoftwareGl;
    fernMesh.receiveShadow = true;
    let fIdx = 0;
    fernClusterCenters.forEach((fc, cIdx) => {
      const fy = groundHeightAt(fc.x, fc.z) - 0.02;
      for (let k = 0; k < frondsPerCluster; k++) {
        const yaw = (k / frondsPerCluster) * Math.PI * 2 + cIdx * 0.6;
        _vec3.set(fc.x, fy, fc.z);
        _euler.set(0.28 + seededRand(fIdx, 31) * 0.24, yaw, 0);
        _quat.setFromEuler(_euler);
        const s = 0.72 + seededRand(fIdx, 32) * 0.42;
        _scale.setScalar(s);
        _mat4.compose(_vec3, _quat, _scale);
        fernMesh.setMatrixAt(fIdx, _mat4);
        _color.setHSL(0.26 + seededRand(fIdx, 33) * 0.04, 0.36, 0.62 + seededRand(fIdx, 34) * 0.22);
        fernMesh.setColorAt(fIdx, _color);
        fIdx++;
      }
    });
    fernMesh.instanceMatrix.needsUpdate = true;
    if (fernMesh.instanceColor) fernMesh.instanceColor.needsUpdate = true;
    fernMesh.computeBoundingSphere();
    scene.add(fernMesh);

    // =========================================================
    // Hero Ancient Realistic Tree (THREE.Group)
    // =========================================================
    const treeGroup = new THREE.Group();
    treeGroup.position.set(0, groundHeightAt(0, 0) - 0.08, 0);
    scene.add(treeGroup);

    const barkMat = new THREE.MeshStandardMaterial({
      map: barkTex.albedo,
      normalMap: barkTex.normal,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughnessMap: barkTex.roughness,
      roughness: 1.0,
      metalness: 0.0,
    });

    const branchMat = new THREE.MeshStandardMaterial({
      map: barkTex.albedo,
      normalMap: barkTex.normal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: barkTex.roughness,
      roughness: 1.0,
      metalness: 0.0,
      color: '#d9cbbd',
    });

    const disposableGeos: THREE.BufferGeometry[] = [];

    // Gnarled curving ancient trunk with flared fluted base
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, -0.1, 0.0),
      new THREE.Vector3(0.14, 0.85, 0.08),
      new THREE.Vector3(-0.08, 1.85, -0.05),
      new THREE.Vector3(0.06, 2.75, 0.05),
      new THREE.Vector3(0.0, 3.65, -0.04),
      new THREE.Vector3(-0.06, 4.55, 0.02),
    ]);
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 28, 0.36, 16, false);
    taperOrganicBranch(trunkGeo, trunkCurve, 0.56, 0.14, 0.36, 1.15);
    const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
    trunkMesh.castShadow = !isSoftwareGl;
    trunkMesh.receiveShadow = true;
    treeGroup.add(trunkMesh);
    disposableGeos.push(trunkGeo);

    // 9 organic flared buttress roots gripping the earth mound
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (seededRand(i, 41) - 0.5) * 0.25;
      const reach = 1.25 + seededRand(i, 42) * 0.65;
      const bend = a + (seededRand(i, 43) - 0.5) * 0.35;
      const rootCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a) * 0.16, 0.72 + seededRand(i, 44) * 0.28, Math.sin(a) * 0.16),
        new THREE.Vector3(Math.cos(a) * (reach * 0.44), 0.26, Math.sin(a) * (reach * 0.44)),
        new THREE.Vector3(Math.cos(bend) * (reach * 0.78), 0.03, Math.sin(bend) * (reach * 0.78)),
        new THREE.Vector3(Math.cos(bend) * reach, -0.14, Math.sin(bend) * reach),
      ]);
      const rGeo = new THREE.TubeGeometry(rootCurve, 12, 0.11, 8, false);
      taperOrganicBranch(rGeo, rootCurve, 0.16, 0.025, 0.11, 0.3);
      const rMesh = new THREE.Mesh(rGeo, barkMat);
      rMesh.castShadow = !isSoftwareGl;
      rMesh.receiveShadow = true;
      treeGroup.add(rMesh);
      disposableGeos.push(rGeo);
    }

    // Hierarchical multi-tier realistic branching skeleton
    const crownNodes: { pos: THREE.Vector3; radius: number }[] = [
      { pos: new THREE.Vector3(-0.08, 5.15, 0.04), radius: 1.48 },
      { pos: new THREE.Vector3(0.32, 4.75, -0.25), radius: 1.32 },
      { pos: new THREE.Vector3(-0.42, 4.65, 0.28), radius: 1.25 },
    ];

    const primaryBranches = [
      { y: 1.95, a: 0.18, reach: 2.55, lift: 1.45, r: 0.155 },
      { y: 2.15, a: 1.05, reach: 2.4, lift: 1.55, r: 0.145 },
      { y: 2.38, a: 1.92, reach: 2.65, lift: 1.35, r: 0.15 },
      { y: 2.12, a: 2.75, reach: 2.35, lift: 1.62, r: 0.14 },
      { y: 2.52, a: 3.55, reach: 2.55, lift: 1.48, r: 0.145 },
      { y: 2.72, a: 4.38, reach: 2.3, lift: 1.58, r: 0.13 },
      { y: 2.95, a: 5.15, reach: 2.15, lift: 1.52, r: 0.12 },
      { y: 3.25, a: 5.85, reach: 1.75, lift: 1.48, r: 0.105 },
      { y: 3.58, a: 2.45, reach: 1.55, lift: 1.45, r: 0.095 },
    ];

    primaryBranches.forEach((b, idx) => {
      const start = new THREE.Vector3(Math.cos(b.a) * 0.08, b.y, Math.sin(b.a) * 0.08);
      const q1 = new THREE.Vector3(
        Math.cos(b.a + 0.08) * (b.reach * 0.36),
        b.y + b.lift * 0.42,
        Math.sin(b.a + 0.08) * (b.reach * 0.36),
      );
      const q2 = new THREE.Vector3(
        Math.cos(b.a - 0.06) * (b.reach * 0.74),
        b.y + b.lift * 0.68,
        Math.sin(b.a - 0.06) * (b.reach * 0.74),
      );
      const end = new THREE.Vector3(
        Math.cos(b.a) * b.reach,
        b.y + b.lift,
        Math.sin(b.a) * b.reach,
      );
      const bCurve = new THREE.CatmullRomCurve3([start, q1, q2, end]);
      const bGeo = new THREE.TubeGeometry(bCurve, 14, b.r, 9, false);
      taperOrganicBranch(bGeo, bCurve, b.r, b.r * 0.24, b.r, 0.18);
      const bMesh = new THREE.Mesh(bGeo, branchMat);
      bMesh.castShadow = !isSoftwareGl;
      bMesh.receiveShadow = true;
      treeGroup.add(bMesh);
      disposableGeos.push(bGeo);

      crownNodes.push({ pos: end.clone().add(new THREE.Vector3(0, 0.22, 0)), radius: 1.25 });

      // 3 secondary sub-branches fanning gracefully from each primary bough
      [-0.62, 0.08, 0.58].forEach((spread, sIdx) => {
        const subOrigin = sIdx === 1 ? q2 : q1.clone().lerp(q2, 0.55);
        const subA = b.a + spread + (seededRand(idx * 3 + sIdx, 55) - 0.5) * 0.18;
        const subLen = 0.95 + seededRand(idx * 3 + sIdx, 56) * 0.65;
        const subEnd = new THREE.Vector3(
          subOrigin.x + Math.cos(subA) * subLen,
          subOrigin.y + 0.55 + seededRand(idx * 3 + sIdx, 57) * 0.55,
          subOrigin.z + Math.sin(subA) * subLen,
        );
        const sCurve = new THREE.CatmullRomCurve3([
          subOrigin,
          subOrigin.clone().lerp(subEnd, 0.5).add(new THREE.Vector3(0, 0.18, 0)),
          subEnd,
        ]);
        const sr = b.r * 0.42;
        const sGeo = new THREE.TubeGeometry(sCurve, 8, sr, 6, false);
        taperOrganicBranch(sGeo, sCurve, sr, sr * 0.22, sr, 0);
        const sMesh = new THREE.Mesh(sGeo, branchMat);
        sMesh.castShadow = !isSoftwareGl;
        treeGroup.add(sMesh);
        disposableGeos.push(sGeo);

        crownNodes.push({ pos: subEnd.clone().add(new THREE.Vector3(0, 0.14, 0)), radius: 0.95 });
      });
    });

    // =========================================================
    // Photorealistic Layered Foliage Canopy:
    // 620 instanced 3-card curved botanical sprig clusters
    // (= 1,860 arched alpha-cutout cards × 15 painted veined leaves!)
    // Custom GLSL vertex wind flutter + golden-hour backlit translucency
    // =========================================================
    const leafCardGeo = createLeafCardGeometry();
    const leafMat = new THREE.MeshStandardMaterial({
      map: leafSprigTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.58,
      metalness: 0.0,
      color: '#ffffff',
    });

    leafMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uSunDir = windUniforms.uSunDir;

      shader.vertexShader =
        'uniform float uTime;\nvarying vec3 vLeafWorldPos;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float leafPhase = position.x * 2.1 + position.y * 1.4;
          vec3 instOffset = vec3(0.0);
          #ifdef USE_INSTANCING
            instOffset = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float breeze = sin(uTime * 1.35 + instOffset.x * 0.9 + instOffset.z * 0.7 + leafPhase) * 0.055;
          float flutter = cos(uTime * 2.8 + instOffset.y * 1.7 + leafPhase * 2.1) * 0.018;
          transformed.x += breeze + flutter;
          transformed.y += flutter * 0.6;
          `,
        ).replace(
          '#include <worldpos_vertex>',
          `
          #include <worldpos_vertex>
          vec4 lwp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            lwp = instanceMatrix * lwp;
          #endif
          lwp = modelMatrix * lwp;
          vLeafWorldPos = lwp.xyz;
          `,
        );

      shader.fragmentShader =
        'uniform vec3 uSunDir;\nvarying vec3 vLeafWorldPos;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          // Physically inspired backlit subsurface scattering (golden-green leaf translucency!)
          vec3 lViewDir = normalize(vLeafWorldPos - cameraPosition);
          float backLit = pow(clamp(dot(lViewDir, normalize(uSunDir)), 0.0, 1.0), 3.0);
          float topSun = smoothstep(2.2, 5.8, vLeafWorldPos.y);
          vec3 sssTint = vec3(0.72, 0.88, 0.24) * diffuseColor.rgb;
          totalEmissiveRadiance += sssTint * (backLit * (0.48 + topSun * 0.65) + topSun * 0.06);
          `,
        );
    };

    const clusterCount = 620;
    const canopyMesh = new THREE.InstancedMesh(leafCardGeo, leafMat, clusterCount);
    canopyMesh.castShadow = !isSoftwareGl;
    canopyMesh.receiveShadow = true;

    for (let i = 0; i < clusterCount; i++) {
      const node = crownNodes[i % crownNodes.length];
      const phi = seededRand(i, 61) * Math.PI * 2;
      const cosT = seededRand(i, 62) * 1.7 - 0.72;
      const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
      const shell = 0.26 + Math.pow(seededRand(i, 63), 0.58) * 0.86;
      const rad = shell * node.radius;

      const lx = node.pos.x + Math.cos(phi) * sinT * rad;
      const ly = node.pos.y + cosT * rad * 0.72;
      const lz = node.pos.z + Math.sin(phi) * sinT * rad;

      _vec3.set(lx, ly, lz);
      _euler.set(
        (seededRand(i, 64) - 0.5) * 1.15,
        phi + seededRand(i, 65) * 1.5,
        (seededRand(i, 66) - 0.5) * 1.0,
      );
      _quat.setFromEuler(_euler);
      const s = 0.78 + seededRand(i, 67) * 0.58;
      _scale.set(s, s * (0.9 + seededRand(i, 68) * 0.28), s);
      _mat4.compose(_vec3, _quat, _scale);
      canopyMesh.setMatrixAt(i, _mat4);

      // Realistic canopy self-shadowing: deep forest green inside -> sunlit warm chartreuse-emerald outer edge
      const distFromCore = Math.hypot(lx, (ly - 4.1) * 1.15, lz);
      const sunFacing = (lx * sunDir.x + (ly - 2.6) * sunDir.y + lz * sunDir.z) * 0.25 + 0.45;
      const lightFactor = THREE.MathUtils.clamp(
        sunFacing * 0.65 + THREE.MathUtils.smoothstep(distFromCore, 0.9, 3.6) * 0.35,
        0,
        1,
      );
      const hue = THREE.MathUtils.lerp(0.31, 0.23, lightFactor) + (seededRand(i, 69) - 0.5) * 0.03;
      const sat = THREE.MathUtils.lerp(0.42, 0.56, lightFactor);
      const lum = THREE.MathUtils.lerp(0.32, 0.88, lightFactor) + (seededRand(i, 70) - 0.5) * 0.1;
      _color.setHSL(hue, sat, Math.min(0.95, Math.max(0.24, lum)));
      canopyMesh.setColorAt(i, _color);
    }
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
    canopyMesh.computeBoundingSphere();
    treeGroup.add(canopyMesh);

    // =========================================================
    // Distant Misty Forest Silhouette Treeline (no lollipop spheres!)
    // =========================================================
    const distTreeGeo = new THREE.PlaneGeometry(7.2, 6.4);
    const distTreeMat = new THREE.MeshStandardMaterial({
      map: leafSprigTex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.9,
      color: '#6d846c',
    });
    const distTreeCount = 26;
    const distTrees = new THREE.InstancedMesh(distTreeGeo, distTreeMat, distTreeCount);
    for (let i = 0; i < distTreeCount; i++) {
      const a = (i / distTreeCount) * Math.PI * 2 + seededRand(i, 81) * 0.18;
      const rad = 26 + seededRand(i, 82) * 14;
      const tx = Math.cos(a) * rad;
      const tz = Math.sin(a) * rad;
      const ty = groundHeightAt(tx, tz) + 2.1;
      const s = 0.85 + seededRand(i, 83) * 0.85;
      _vec3.set(tx, ty, tz);
      // Face toward center so silhouette looks natural from every orbit angle
      _euler.set(0, Math.atan2(-tx, -tz), (seededRand(i, 84) - 0.5) * 0.08);
      _quat.setFromEuler(_euler);
      _scale.set(s * 1.1, s * (0.9 + seededRand(i, 85) * 0.35), s);
      _mat4.compose(_vec3, _quat, _scale);
      distTrees.setMatrixAt(i, _mat4);
      _color.setHSL(0.28 + seededRand(i, 86) * 0.05, 0.22, 0.44 + seededRand(i, 87) * 0.14);
      distTrees.setColorAt(i, _color);
    }
    distTrees.instanceMatrix.needsUpdate = true;
    if (distTrees.instanceColor) distTrees.instanceColor.needsUpdate = true;
    distTrees.computeBoundingSphere();
    scene.add(distTrees);

    // =========================================================
    // Cinematic Volumetric Sunlight Shafts (God Rays)
    // =========================================================
    const rayGeo = new THREE.PlaneGeometry(5.6, 15.5);
    const rayMat = createSunRayMaterial();
    const rayGroup = new THREE.Group();
    const rayQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      sunDir.clone().normalize(),
    );
    const rayOffsets = [
      { x: 0.6, y: 4.1, z: -0.9, w: 1.0, rotY: 0.35 },
      { x: -1.1, y: 3.9, z: 0.5, w: 0.85, rotY: 0.95 },
      { x: 1.7, y: 3.6, z: 0.8, w: 0.72, rotY: -0.45 },
      { x: 0.0, y: 4.3, z: -0.2, w: 1.1, rotY: 1.55 },
    ];
    rayOffsets.forEach((ro) => {
      const m = new THREE.Mesh(rayGeo, rayMat);
      m.position.set(ro.x, ro.y, ro.z);
      m.quaternion.copy(rayQuat);
      m.rotateY(ro.rotY);
      m.scale.set(ro.w, 1.0, 1.0);
      rayGroup.add(m);
    });
    scene.add(rayGroup);

    // =========================================================
    // Floating Golden Sunlit Pollen / Dust Motes
    // =========================================================
    const moteCount = 140;
    const motePos = new Float32Array(moteCount * 3);
    const moteSeeds = new Float32Array(moteCount * 2);
    for (let i = 0; i < moteCount; i++) {
      const a = seededRand(i, 91) * Math.PI * 2;
      const rad = 0.6 + seededRand(i, 92) * 7.8;
      motePos[i * 3] = Math.cos(a) * rad;
      motePos[i * 3 + 1] = 0.6 + seededRand(i, 93) * 5.8;
      motePos[i * 3 + 2] = Math.sin(a) * rad;
      moteSeeds[i * 2] = seededRand(i, 94) * Math.PI * 2;
      moteSeeds[i * 2 + 1] = 0.14 + seededRand(i, 95) * 0.25;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      map: dustTex,
      size: 0.14,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: '#ffe8b8',
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // =========================================================
    // Drifting Real Single-Plane Falling Leaves
    // =========================================================
    const singleLeafGeo = new THREE.PlaneGeometry(0.18, 0.24);
    const singleLeafMat = new THREE.MeshStandardMaterial({
      map: leafSprigTex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.55,
    });
    const fallingCount = 28;
    const fallingMesh = new THREE.InstancedMesh(singleLeafGeo, singleLeafMat, fallingCount);
    const fallingData = Array.from({ length: fallingCount }, (_, i) => ({
      x: Math.cos(i * 2.1) * (1.2 + (i % 6) * 0.68),
      y: 0.6 + seededRand(i, 101) * 5.4,
      z: Math.sin(i * 2.1) * (1.2 + (i % 6) * 0.68),
      speed: 0.24 + seededRand(i, 102) * 0.14,
      phase: i * 0.9,
      scale: 0.9 + seededRand(i, 103) * 0.5,
    }));
    for (let i = 0; i < fallingCount; i++) {
      _color.setHSL(0.18 + seededRand(i, 104) * 0.12, 0.52, 0.58 + seededRand(i, 105) * 0.2);
      fallingMesh.setColorAt(i, _color);
    }
    if (fallingMesh.instanceColor) fallingMesh.instanceColor.needsUpdate = true;
    fallingMesh.frustumCulled = false;
    scene.add(fallingMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let currentScale = targetScaleRef.current;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      currentScale = THREE.MathUtils.damp(currentScale, targetScaleRef.current, 4, dt);
      treeGroup.scale.setScalar(currentScale);

      // Update GLSL shaders
      skyMat.uniforms.uTime.value = t;
      rayMat.uniforms.uTime.value = t;
      windUniforms.uTime.value = t;

      // Drifting golden sunlit dust motes
      const mp = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        const phase = moteSeeds[i * 2];
        const spd = moteSeeds[i * 2 + 1];
        let y = mp.getY(i) + Math.sin(t * 0.4 + phase) * dt * 0.08 + spd * dt * 0.25;
        if (y > 6.6) y = 0.55;
        mp.setX(i, mp.getX(i) + Math.sin(t * 0.35 + phase) * dt * 0.14);
        mp.setY(i, y);
        mp.setZ(i, mp.getZ(i) + Math.cos(t * 0.3 + phase) * dt * 0.12);
      }
      mp.needsUpdate = true;

      // Falling wind-carried leaves
      for (let i = 0; i < fallingCount; i++) {
        const fd = fallingData[i];
        fd.y -= fd.speed * dt;
        if (fd.y < 0.25) fd.y = 5.4 + (i % 3) * 0.5;
        const swayX = Math.sin(t * 0.85 + fd.phase) * 0.55;
        const swayZ = Math.cos(t * 0.72 + fd.phase) * 0.48;
        _vec3.set(fd.x + swayX, fd.y, fd.z + swayZ);
        _euler.set(t * 0.9 + fd.phase, t * 0.65, Math.sin(t * 1.1 + fd.phase) * 0.95);
        _quat.setFromEuler(_euler);
        _scale.setScalar(fd.scale);
        _mat4.compose(_vec3, _quat, _scale);
        fallingMesh.setMatrixAt(i, _mat4);
      }
      fallingMesh.instanceMatrix.needsUpdate = true;

      controls.update();
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 200);
        const h = Math.max(entry.contentRect.height, 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        if (composer) composer.setSize(w, h);
        if (bloomPass) bloomPass.resolution.set(w, h);
      }
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      composer?.dispose();
      envTexture.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      barkTex.albedo.dispose();
      barkTex.normal.dispose();
      barkTex.roughness.dispose();
      groundTex.albedo.dispose();
      groundTex.normal.dispose();
      groundTex.roughness.dispose();
      rockTex.albedo.dispose();
      rockTex.normal.dispose();
      leafSprigTex.dispose();
      fernTex.dispose();
      shadowTex.dispose();
      dustTex.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      rockGeo.dispose();
      rockMat.dispose();
      grassGeo.dispose();
      grassMat.dispose();
      fernGeo.dispose();
      fernMat.dispose();
      disposableGeos.forEach((g) => g.dispose());
      leafCardGeo.dispose();
      leafMat.dispose();
      barkMat.dispose();
      branchMat.dispose();
      distTreeGeo.dispose();
      distTreeMat.dispose();
      rayGeo.dispose();
      rayMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      singleLeafGeo.dispose();
      singleLeafMat.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#cfd8c8] ${
        fullscreen
          ? 'h-full w-full'
          : compact
          ? 'h-[260px] rounded-2xl border border-[#cde3c9]'
          : 'h-[62vh] min-h-[420px] rounded-2xl border border-[#cde3c9]'
      }`}
    >
      {webglError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#e5f3e2] px-6 text-center">
          <div className="text-base font-semibold text-[#0C2316]">3D Tree Preview Unavailable</div>
          <p className="mt-1 text-sm text-[#506C5B]">
            WebGL is not available on this device browser.
          </p>
        </div>
      ) : (
        <div
          ref={mountRef}
          className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        />
      )}
    </div>
  );
};
