import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { TreeBirdPhase } from '../../shared/types.ts';
import { LeafLogo } from './LeafLogo.tsx';
import { createTreeBirdAndNest, type BirdNestRig } from './treeBirdBuilder.ts';
import { createNewYear2027Decor } from './treeNewYearDecor.ts';
import {
  createCinematicSkyMaterial,
  createDustMoteMaterial,
  createSunRayMaterial,
  preloadTreeAssets,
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
  birdPhase?: TreeBirdPhase;
  isHatching?: boolean;
  isBoxOpening?: boolean;
  onTapBirdNest?: () => void;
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
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();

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

function detectLowPowerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const touchMobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  return touchMobile || lowCores;
}

function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const hills =
    dist > 4.8
      ? Math.sin(x * 0.085) * Math.cos(z * 0.095) * 2.1 +
        Math.sin(x * 0.042 + z * 0.055) * 1.35 +
        Math.max(0, dist - 11) * 0.075
      : 0;
  const rootMound = Math.exp(-dist * dist * 0.14) * 0.42;
  const micro = Math.sin(x * 0.65) * Math.cos(z * 0.58) * 0.06;
  return hills + rootMound + micro;
}

function seededRand(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 16));
}

export const TreeSimulator3D: React.FC<TreeSimulator3DProps> = ({
  stage = 4,
  compact = false,
  fullscreen = false,
  birdPhase = 'egg_ready',
  isHatching = false,
  isBoxOpening = false,
  onTapBirdNest,
  onTapScene,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onTapRef = useRef(onTapScene);
  const onTapBirdNestRef = useRef(onTapBirdNest);
  const birdPhaseRef = useRef<TreeBirdPhase>(birdPhase);
  const isHatchingRef = useRef<boolean>(isHatching);
  const isBoxOpeningRef = useRef<boolean>(isBoxOpening);
  const birdRigRef = useRef<BirdNestRig | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [loadProgress, setLoadProgress] = useState(4);
  const [loadLabel, setLoadLabel] = useState('Initializing scene...');
  const [sceneReady, setSceneReady] = useState(false);

  useEffect(() => {
    onTapRef.current = onTapScene;
  }, [onTapScene]);

  useEffect(() => {
    onTapBirdNestRef.current = onTapBirdNest;
  }, [onTapBirdNest]);

  useEffect(() => {
    birdPhaseRef.current = birdPhase;
    birdRigRef.current?.updatePhase(birdPhase);
  }, [birdPhase]);

  useEffect(() => {
    isHatchingRef.current = isHatching;
  }, [isHatching]);

  useEffect(() => {
    isBoxOpeningRef.current = isBoxOpening;
  }, [isBoxOpening]);

  const targetScaleRef = useRef(STAGE_SCALES[Math.min(4, Math.max(0, stage - 1))] || 1.0);
  useEffect(() => {
    targetScaleRef.current = STAGE_SCALES[Math.min(4, Math.max(0, stage - 1))] || 1.0;
  }, [stage]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    let disposed = false;
    let frameId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let cleanupFns: (() => void)[] = [];

    const runSetup = async () => {
      const isSoftwareGl = detectSoftwareWebGL();
      const isLowPower = detectLowPowerDevice();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl && !isLowPower,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglError(true);
        return;
      }

      const width = Math.max(container.clientWidth, 300);
      const height = Math.max(container.clientHeight, 300);
      // Capped pixel ratio gives massive FPS boost on phones without looking soft
      const pixelRatio = isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio || 1, isLowPower ? 1.25 : 1.5);

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.setPixelRatio(pixelRatio);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      // Bake shadow map once after setup (huge FPS boost during orbit/animation!)
      renderer.shadowMap.autoUpdate = false;
      renderer.setSize(width, height);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), isLowPower ? 2 : 4);

      // Step 1: Pre-download & cache all textures and procedural geometry asynchronously
      const assets = await preloadTreeAssets(
        maxAniso,
        (pct, label) => {
          if (!cancelled) {
            setLoadProgress(pct);
            setLoadLabel(label);
          }
        },
        () => cancelled,
      );

      if (!assets || cancelled) {
        renderer.dispose();
        return;
      }

      setLoadProgress(82);
      setLoadLabel('Assembling lighting & sky...');
      await yieldTick();
      if (cancelled) {
        renderer.dispose();
        return;
      }

      // Tap vs orbit drag detection (with raycast check on bird nest / egg / mystery box)
      let downX = 0;
      let downY = 0;
      let downTime = 0;
      let activeCamera: THREE.PerspectiveCamera | null = null;
      let activeNestHitMesh: THREE.Mesh | null = null;

      const handlePointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
        downTime = performance.now();
      };
      const handlePointerUp = (e: PointerEvent) => {
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        const elapsed = performance.now() - downTime;
        if (dist < 10 && elapsed < 380) {
          if (activeCamera && activeNestHitMesh) {
            const rect = renderer.domElement.getBoundingClientRect();
            _pointerNdc.set(
              ((e.clientX - rect.left) / rect.width) * 2 - 1,
              -((e.clientY - rect.top) / rect.height) * 2 + 1,
            );
            _raycaster.setFromCamera(_pointerNdc, activeCamera);
            const hits = _raycaster.intersectObject(activeNestHitMesh, false);
            if (hits.length > 0) {
              onTapBirdNestRef.current?.();
              return;
            }
          }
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
      scene.fog = new THREE.FogExp2('#cfd8c8', 0.019);

      // Golden-hour cinematic sun direction (back-right relative to hero camera)
      const sunDir = new THREE.Vector3(0.62, 0.36, -0.70).normalize();
      const skyGeo = new THREE.SphereGeometry(90, 28, 18);
      const skyMat = createCinematicSkyMaterial(sunDir);
      const skyDome = new THREE.Mesh(skyGeo, skyMat);
      scene.add(skyDome);

      // Environment reflection map for realistic Fresnel sheen on waxy leaves & bark
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTexture;
      scene.environmentIntensity = 0.52;
      pmremGenerator.dispose();

      // Cinematic low-angle hero lens framing the ancient tree against the sun
      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 180);
      camera.position.set(-4.2, 2.55, 8.6);
      activeCamera = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 2.85, 0);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.autoRotate = !isSoftwareGl;
      controls.autoRotateSpeed = 0.28;
      controls.enablePan = false;
      controls.minDistance = 4.2;
      controls.maxDistance = 14.5;
      controls.minPolarAngle = 0.28;
      controls.maxPolarAngle = Math.PI * 0.485;
      controls.update();

      // Optional quarter-res subtle bloom ONLY on higher-power desktop GPUs (zero lag on phones!)
      let composer: EffectComposer | null = null;
      let bloomPass: UnrealBloomPass | null = null;
      if (!isSoftwareGl && !isLowPower) {
        composer = new EffectComposer(renderer);
        composer.addPass(new RenderPass(scene, camera));
        bloomPass = new UnrealBloomPass(
          new THREE.Vector2(Math.max(1, Math.floor(width / 4)), Math.max(1, Math.floor(height / 4))),
          0.24,
          0.55,
          0.88,
        );
        composer.addPass(bloomPass);
      }

      // Balanced golden-hour lighting rig
      const hemiLight = new THREE.HemisphereLight('#a8d0ee', '#453e24', 0.94);
      hemiLight.position.set(0, 30, 0);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight('#ffd79c', 3.35);
      sunLight.position.copy(sunDir).multiplyScalar(22);
      sunLight.castShadow = !isSoftwareGl;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 48;
      const frustum = 9.0;
      sunLight.shadow.camera.left = -frustum;
      sunLight.shadow.camera.right = frustum;
      sunLight.shadow.camera.top = frustum;
      sunLight.shadow.camera.bottom = -frustum;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.025;
      sunLight.shadow.radius = 2.8;
      scene.add(sunLight);

      const skyFill = new THREE.DirectionalLight('#9ec7e8', 0.68);
      skyFill.position.set(-10, 6, 12);
      scene.add(skyFill);

      const windUniforms = {
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone() },
      };

      const {
        barkTex,
        groundTex,
        rockTex,
        leafSprigTex,
        fernTex,
        shadowTex,
        dustTex,
        leafCardGeo,
        grassGeo,
      } = assets;

      // Rolling sunlit woodland meadow terrain
      const terrainGeo = new THREE.PlaneGeometry(130, 130, 38, 38);
      terrainGeo.rotateX(-Math.PI / 2);
      const tPos = terrainGeo.attributes.position;
      const tColors = new Float32Array(tPos.count * 3);
      for (let i = 0; i < tPos.count; i++) {
        const vx = tPos.getX(i);
        const vz = tPos.getZ(i);
        tPos.setY(i, groundHeightAt(vx, vz));
        const dist = Math.hypot(vx, vz);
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

      // Dappled canopy contact shadow flush on root mound
      const shadowGeo = new THREE.PlaneGeometry(8.8, 8.8, 10, 10);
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
      contactShadow.position.set(-sunDir.x * 1.4, 0, -sunDir.z * 1.4);
      scene.add(contactShadow);

      // Mossy granite boulders
      const rockGeo = new THREE.IcosahedronGeometry(0.42, 1);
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
      const rockCount = 12;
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

      // Wind-swaying curved meadow grass tufts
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
            float gSway = sin(uTime * 1.45 + gPhase) * 0.075;
            transformed.x += gSway * gWeight * gWeight;
            transformed.z += gSway * 0.42 * gWeight * gWeight;
            `,
          );
      };

      const grassCount = 280;
      const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
      grassMesh.receiveShadow = true;
      for (let i = 0; i < grassCount; i++) {
        const a = seededRand(i, 21) * Math.PI * 2;
        const rad = 1.05 + Math.pow(seededRand(i, 22), 0.72) * 10.5;
        const gx = Math.cos(a) * rad;
        const gz = Math.sin(a) * rad;
        const gy = groundHeightAt(gx, gz) - 0.02;
        _vec3.set(gx, gy, gz);
        _euler.set((seededRand(i, 23) - 0.5) * 0.14, a, (seededRand(i, 24) - 0.5) * 0.14);
        _quat.setFromEuler(_euler);
        const s = 0.8 + seededRand(i, 25) * 0.95;
        _scale.set(s, s * (0.85 + seededRand(i, 26) * 0.65), s);
        _mat4.compose(_vec3, _quat, _scale);
        grassMesh.setMatrixAt(i, _mat4);
        const dry = seededRand(i, 27);
        _color.setHSL(0.21 + dry * 0.09, 0.34 + (1 - dry) * 0.16, 0.28 + seededRand(i, 28) * 0.18);
        grassMesh.setColorAt(i, _color);
      }
      grassMesh.instanceMatrix.needsUpdate = true;
      if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
      grassMesh.computeBoundingSphere();
      scene.add(grassMesh);

      // Woodland fern rosettes around roots & boulders
      const fernGeo = new THREE.PlaneGeometry(0.42, 0.95, 1, 4);
      const fPos = fernGeo.attributes.position;
      for (let i = 0; i < fPos.count; i++) {
        const fy = fPos.getY(i) + 0.475;
        const t = fy / 0.95;
        fPos.setY(i, fy * 0.78);
        fPos.setZ(i, t * t * 0.52);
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
      ];
      const frondsPerCluster = 6;
      const fernMesh = new THREE.InstancedMesh(
        fernGeo,
        fernMat,
        fernClusterCenters.length * frondsPerCluster,
      );
      fernMesh.receiveShadow = true;
      let fIdx = 0;
      fernClusterCenters.forEach((fc, cIdx) => {
        const fy = groundHeightAt(fc.x, fc.z) - 0.02;
        for (let k = 0; k < frondsPerCluster; k++) {
          const yaw = (k / frondsPerCluster) * Math.PI * 2 + cIdx * 0.6;
          _vec3.set(fc.x, fy, fc.z);
          _euler.set(0.28 + seededRand(fIdx, 31) * 0.24, yaw, 0);
          _quat.setFromEuler(_euler);
          const s = 0.76 + seededRand(fIdx, 32) * 0.42;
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

      // Hero Ancient Realistic Tree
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

      const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.1, 0.0),
        new THREE.Vector3(0.14, 0.85, 0.08),
        new THREE.Vector3(-0.08, 1.85, -0.05),
        new THREE.Vector3(0.06, 2.75, 0.05),
        new THREE.Vector3(0.0, 3.65, -0.04),
        new THREE.Vector3(-0.06, 4.55, 0.02),
      ]);
      const trunkGeo = new THREE.TubeGeometry(trunkCurve, 22, 0.36, 12, false);
      taperOrganicBranch(trunkGeo, trunkCurve, 0.56, 0.14, 0.36, 1.15);
      const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
      trunkMesh.castShadow = !isSoftwareGl;
      trunkMesh.receiveShadow = true;
      treeGroup.add(trunkMesh);
      disposableGeos.push(trunkGeo);

      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + (seededRand(i, 41) - 0.5) * 0.25;
        const reach = 1.25 + seededRand(i, 42) * 0.65;
        const bend = a + (seededRand(i, 43) - 0.5) * 0.35;
        const rootCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.cos(a) * 0.16, 0.72 + seededRand(i, 44) * 0.28, Math.sin(a) * 0.16),
          new THREE.Vector3(Math.cos(a) * (reach * 0.44), 0.26, Math.sin(a) * (reach * 0.44)),
          new THREE.Vector3(Math.cos(bend) * (reach * 0.78), 0.03, Math.sin(bend) * (reach * 0.78)),
          new THREE.Vector3(Math.cos(bend) * reach, -0.14, Math.sin(bend) * reach),
        ]);
        const rGeo = new THREE.TubeGeometry(rootCurve, 10, 0.11, 7, false);
        taperOrganicBranch(rGeo, rootCurve, 0.16, 0.025, 0.11, 0.3);
        const rMesh = new THREE.Mesh(rGeo, barkMat);
        rMesh.castShadow = !isSoftwareGl;
        rMesh.receiveShadow = true;
        treeGroup.add(rMesh);
        disposableGeos.push(rGeo);
      }

      const crownNodes: { pos: THREE.Vector3; radius: number }[] = [
        { pos: new THREE.Vector3(-0.08, 5.15, 0.04), radius: 1.52 },
        { pos: new THREE.Vector3(0.32, 4.75, -0.25), radius: 1.35 },
        { pos: new THREE.Vector3(-0.42, 4.65, 0.28), radius: 1.28 },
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
      ];

      let birdNestAnchor = new THREE.Vector3(-0.45, 3.12, 1.32);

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
        const bGeo = new THREE.TubeGeometry(bCurve, 12, b.r, 7, false);
        taperOrganicBranch(bGeo, bCurve, b.r, b.r * 0.24, b.r, 0.18);
        const bMesh = new THREE.Mesh(bGeo, branchMat);
        bMesh.castShadow = !isSoftwareGl;
        bMesh.receiveShadow = true;
        treeGroup.add(bMesh);
        disposableGeos.push(bGeo);

        if (idx === 2) {
          birdNestAnchor = bCurve.getPointAt(0.56).add(new THREE.Vector3(0, 0.085, 0));
        }

        crownNodes.push({ pos: end.clone().add(new THREE.Vector3(0, 0.22, 0)), radius: 1.3 });

        [-0.6, 0.56].forEach((spread, sIdx) => {
          const subOrigin = sIdx === 0 ? q1.clone().lerp(q2, 0.55) : q2;
          const subA = b.a + spread + (seededRand(idx * 2 + sIdx, 55) - 0.5) * 0.18;
          const subLen = 0.95 + seededRand(idx * 2 + sIdx, 56) * 0.65;
          const subEnd = new THREE.Vector3(
            subOrigin.x + Math.cos(subA) * subLen,
            subOrigin.y + 0.55 + seededRand(idx * 2 + sIdx, 57) * 0.52,
            subOrigin.z + Math.sin(subA) * subLen,
          );
          const sCurve = new THREE.CatmullRomCurve3([
            subOrigin,
            subOrigin.clone().lerp(subEnd, 0.5).add(new THREE.Vector3(0, 0.18, 0)),
            subEnd,
          ]);
          const sr = b.r * 0.42;
          const sGeo = new THREE.TubeGeometry(sCurve, 7, sr, 5, false);
          taperOrganicBranch(sGeo, sCurve, sr, sr * 0.22, sr, 0);
          const sMesh = new THREE.Mesh(sGeo, branchMat);
          treeGroup.add(sMesh);
          disposableGeos.push(sGeo);

          crownNodes.push({ pos: subEnd.clone().add(new THREE.Vector3(0, 0.14, 0)), radius: 1.0 });
        });
      });

      const nestFacingYaw = Math.atan2(-4.2 - birdNestAnchor.x, 8.6 - birdNestAnchor.z);
      const birdRig = createTreeBirdAndNest({
        anchor: birdNestAnchor,
        facingYaw: nestFacingYaw,
        maxAnisotropy: maxAniso,
        isSoftwareGl,
      });
      birdRig.updatePhase(birdPhaseRef.current);
      treeGroup.add(birdRig.root);
      birdRigRef.current = birdRig;
      activeNestHitMesh = birdRig.hitMesh;

      const newYearDecor = createNewYear2027Decor({
        crownNodes,
        birdNestAnchor,
        groundHeightAt,
        maxAnisotropy: maxAniso,
        isSoftwareGl,
      });
      treeGroup.add(newYearDecor.treeRoot);
      scene.add(newYearDecor.worldRoot);

      setLoadProgress(90);
      setLoadLabel('Growing foliage & sunlight...');
      await yieldTick();
      if (cancelled) {
        renderer.dispose();
        return;
      }

      // Lush 380 instanced multi-card clusters (much lighter overdraw, equally cinematic!)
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
          shader.vertexShader
            .replace(
              '#include <begin_vertex>',
              `
              #include <begin_vertex>
              float leafPhase = position.x * 2.1 + position.y * 1.4;
              vec3 instOffset = vec3(0.0);
              #ifdef USE_INSTANCING
                instOffset = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
              #endif
              float breeze = sin(uTime * 1.35 + instOffset.x * 0.9 + instOffset.z * 0.7 + leafPhase) * 0.055;
              transformed.x += breeze;
              `,
            )
            .replace(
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
            vec3 lViewDir = normalize(vLeafWorldPos - cameraPosition);
            float backLit = pow(clamp(dot(lViewDir, normalize(uSunDir)), 0.0, 1.0), 3.0);
            float topSun = smoothstep(2.2, 5.8, vLeafWorldPos.y);
            vec3 sssTint = vec3(0.72, 0.88, 0.24) * diffuseColor.rgb;
            totalEmissiveRadiance += sssTint * (backLit * (0.50 + topSun * 0.65) + topSun * 0.06);
            `,
          );
      };

      const clusterCount = 380;
      const canopyMesh = new THREE.InstancedMesh(leafCardGeo, leafMat, clusterCount);
      canopyMesh.castShadow = !isSoftwareGl;
      canopyMesh.receiveShadow = true;

      for (let i = 0; i < clusterCount; i++) {
        const node = crownNodes[i % crownNodes.length];
        const phi = seededRand(i, 61) * Math.PI * 2;
        const cosT = seededRand(i, 62) * 1.7 - 0.72;
        const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
        const shell = 0.24 + Math.pow(seededRand(i, 63), 0.58) * 0.86;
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
        // Slightly fuller cluster scale compensates for fewer instances with identical canopy lushness
        const s = 0.94 + seededRand(i, 67) * 0.62;
        _scale.set(s, s * (0.9 + seededRand(i, 68) * 0.26), s);
        _mat4.compose(_vec3, _quat, _scale);
        canopyMesh.setMatrixAt(i, _mat4);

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

      // Distant misty forest silhouette treeline
      const distTreeGeo = new THREE.PlaneGeometry(7.6, 6.8);
      const distTreeMat = new THREE.MeshStandardMaterial({
        map: leafSprigTex,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.9,
        color: '#6d846c',
      });
      const distTreeCount = 20;
      const distTrees = new THREE.InstancedMesh(distTreeGeo, distTreeMat, distTreeCount);
      for (let i = 0; i < distTreeCount; i++) {
        const a = (i / distTreeCount) * Math.PI * 2 + seededRand(i, 81) * 0.18;
        const rad = 26 + seededRand(i, 82) * 14;
        const tx = Math.cos(a) * rad;
        const tz = Math.sin(a) * rad;
        const ty = groundHeightAt(tx, tz) + 2.1;
        const s = 0.9 + seededRand(i, 83) * 0.85;
        _vec3.set(tx, ty, tz);
        _euler.set(0, Math.atan2(-tx, -tz), (seededRand(i, 84) - 0.5) * 0.08);
        _quat.setFromEuler(_euler);
        _scale.set(s * 1.12, s * (0.9 + seededRand(i, 85) * 0.35), s);
        _mat4.compose(_vec3, _quat, _scale);
        distTrees.setMatrixAt(i, _mat4);
        _color.setHSL(0.28 + seededRand(i, 86) * 0.05, 0.22, 0.44 + seededRand(i, 87) * 0.14);
        distTrees.setColorAt(i, _color);
      }
      distTrees.instanceMatrix.needsUpdate = true;
      if (distTrees.instanceColor) distTrees.instanceColor.needsUpdate = true;
      distTrees.computeBoundingSphere();
      scene.add(distTrees);

      // Volumetric golden sunlight shafts (god rays)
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
        { x: 0.0, y: 4.3, z: -0.2, w: 1.12, rotY: 1.55 },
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

      // 100% GPU-animated floating golden dust motes (zero CPU work per frame!)
      const moteCount = 90;
      const motePos = new Float32Array(moteCount * 3);
      const moteSeeds = new Float32Array(moteCount * 2);
      for (let i = 0; i < moteCount; i++) {
        const a = seededRand(i, 91) * Math.PI * 2;
        const rad = 0.6 + seededRand(i, 92) * 7.8;
        motePos[i * 3] = Math.cos(a) * rad;
        motePos[i * 3 + 1] = seededRand(i, 93) * 6.0;
        motePos[i * 3 + 2] = Math.sin(a) * rad;
        moteSeeds[i * 2] = seededRand(i, 94) * Math.PI * 2;
        moteSeeds[i * 2 + 1] = 0.25 + seededRand(i, 95) * 0.4;
      }
      const moteGeo = new THREE.BufferGeometry();
      moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
      moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 2));
      const moteMat = createDustMoteMaterial(dustTex, pixelRatio);
      const motes = new THREE.Points(moteGeo, moteMat);
      motes.frustumCulled = false;
      scene.add(motes);

      // Lightweight wind-carried falling leaves
      const singleLeafGeo = new THREE.PlaneGeometry(0.18, 0.24);
      const singleLeafMat = new THREE.MeshStandardMaterial({
        map: leafSprigTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.55,
      });
      const fallingCount = 18;
      const fallingMesh = new THREE.InstancedMesh(singleLeafGeo, singleLeafMat, fallingCount);
      const fallingData = Array.from({ length: fallingCount }, (_, i) => ({
        x: Math.cos(i * 2.1) * (1.2 + (i % 6) * 0.68),
        y: 0.6 + seededRand(i, 101) * 5.4,
        z: Math.sin(i * 2.1) * (1.2 + (i % 6) * 0.68),
        speed: 0.24 + seededRand(i, 102) * 0.14,
        phase: i * 0.9,
        scale: 0.92 + seededRand(i, 103) * 0.48,
      }));
      for (let i = 0; i < fallingCount; i++) {
        _color.setHSL(0.18 + seededRand(i, 104) * 0.12, 0.52, 0.58 + seededRand(i, 105) * 0.2);
        fallingMesh.setColorAt(i, _color);
      }
      if (fallingMesh.instanceColor) fallingMesh.instanceColor.needsUpdate = true;
      fallingMesh.frustumCulled = false;
      scene.add(fallingMesh);

      // Pre-warm shaders & bake static shadow map once behind the loading screen!
      setLoadProgress(96);
      setLoadLabel('Warming shaders...');
      await yieldTick();
      if (cancelled) {
        renderer.dispose();
        return;
      }

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
        renderer.shadowMap.needsUpdate = true;
      }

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

      function renderOnce() {
        if (composer) composer.render();
        else renderer.render(scene, camera);
      }

      // Render one warm initial frame while loader fades out
      treeGroup.scale.setScalar(currentScale);
      controls.update();
      renderOnce();

      if (!cancelled) {
        setLoadProgress(100);
        setLoadLabel('Ready');
        window.setTimeout(() => {
          if (!cancelled) setSceneReady(true);
        }, 120);
      }

      function tick() {
        if (disposed) return;
        const dt = Math.min(clock.getDelta(), 0.05);
        const t = clock.getElapsedTime();

        const nextScale = THREE.MathUtils.damp(currentScale, targetScaleRef.current, 4, dt);
        if (Math.abs(nextScale - currentScale) > 0.0005) {
          currentScale = nextScale;
          treeGroup.scale.setScalar(currentScale);
        }

        skyMat.uniforms.uTime.value = t;
        rayMat.uniforms.uTime.value = t;
        windUniforms.uTime.value = t;
        moteMat.uniforms.uTime.value = t;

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

        birdRig.animate(
          t,
          dt,
          birdPhaseRef.current,
          isHatchingRef.current,
          isBoxOpeningRef.current,
        );
        newYearDecor.animate(t, dt);

        controls.update();
        renderOnce();

        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);

      resizeObserver = new ResizeObserver((entries) => {
        if (disposed) return;
        for (const entry of entries) {
          const w = Math.max(entry.contentRect.width, 200);
          const h = Math.max(entry.contentRect.height, 200);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          if (composer) composer.setSize(w, h);
          if (bloomPass) {
            bloomPass.resolution.set(Math.max(1, Math.floor(w / 4)), Math.max(1, Math.floor(h / 4)));
          }
        }
      });
      resizeObserver.observe(container);

      cleanupFns.push(() => {
        birdRigRef.current = null;
        activeNestHitMesh = null;
        birdRig.dispose();
        newYearDecor.dispose();
        renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
        renderer.domElement.removeEventListener('pointerup', handlePointerUp);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        controls.dispose();
        composer?.dispose();
        envTexture.dispose();
        skyGeo.dispose();
        skyMat.dispose();
        terrainGeo.dispose();
        terrainMat.dispose();
        shadowGeo.dispose();
        shadowMat.dispose();
        rockGeo.dispose();
        rockMat.dispose();
        grassMat.dispose();
        fernGeo.dispose();
        fernMat.dispose();
        disposableGeos.forEach((g) => g.dispose());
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
      });
    };

    void runSetup();

    return () => {
      cancelled = true;
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver?.disconnect();
      cleanupFns.forEach((fn) => fn());
      cleanupFns = [];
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
        <>
          <div
            ref={mountRef}
            className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
          />

          {/* Pre-download / Warmup Overlay (opaque gradient — zero backdrop-blur over WebGL) */}
          <div
            aria-hidden={sceneReady}
            className={`absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center transition-opacity duration-500 ${
              sceneReady ? 'pointer-events-none opacity-0' : 'opacity-100'
            }`}
            style={{
              background:
                'radial-gradient(ellipse 70% 55% at 50% 35%, #e6f6e9 0%, #eff7f1 55%, #dcece0 100%)',
            }}
          >
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-[#cce4d1] bg-white shadow-[0_14px_34px_-14px_rgba(21,128,61,0.32)]">
              <LeafLogo size={48} animated />
            </div>

            <div className="mt-5 text-lg font-extrabold tracking-tight text-[#0C2316]">
              Preparing 3D Tree
            </div>
            <p className="mt-1 text-xs font-medium text-[#506C5B]">
              {loadLabel}
            </p>

            <div className="mt-5 w-full max-w-[230px]">
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#d7eadb]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#16A34A] via-[#059669] to-[#0D9488] transition-all duration-300 ease-out"
                  style={{ width: `${Math.min(100, Math.max(0, loadProgress))}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-[#15803D] tabular-nums">
                <span>Loading assets</span>
                <span>{Math.round(loadProgress)}%</span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
