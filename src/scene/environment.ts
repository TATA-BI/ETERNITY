import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

export interface StudioEnvironmentResult {
  pmremTexture: THREE.Texture;
  studioEquirect: THREE.CanvasTexture;
  backdropMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  particles: THREE.Points;
  dispose: () => void;
}

/**
 * Generates a restrained, dark obsidian studio reflection map with delicate
 * champagne gold, pale cyan, and soft lavender edge strips so reflections stay
 * luxurious, controlled, and never clip white.
 */
function createStudioEquirectTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Pure dark velvet studio base
  ctx.fillStyle = '#050507';
  ctx.fillRect(0, 0, width, height);

  // Subtle pastel directional softbox strips (no blinding pure-white washes)
  const strips: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    angle: number;
    colors: [string, string, string];
  }> = [
    // Soft champagne gold key strip
    { x: 220, y: 210, w: 54, h: 290, angle: -0.14, colors: ['rgba(235,216,190,0)', 'rgba(235,216,190,0.48)', 'rgba(235,216,190,0)'] },
    // Fine ivory specular rib
    { x: 274, y: 230, w: 12, h: 280, angle: -0.14, colors: ['rgba(245,238,228,0)', 'rgba(245,238,228,0.52)', 'rgba(245,238,228,0)'] },
    // Pale cyan fill strip
    { x: 690, y: 220, w: 72, h: 280, angle: 0.18, colors: ['rgba(168,223,232,0)', 'rgba(168,223,232,0.44)', 'rgba(168,223,232,0)'] },
    // Soft lavender accent strip
    { x: 855, y: 245, w: 52, h: 250, angle: 0.12, colors: ['rgba(200,184,230,0)', 'rgba(200,184,230,0.46)', 'rgba(200,184,230,0)'] },
    // Subtle horizon champagne ribbon
    { x: 470, y: 315, w: 210, h: 18, angle: 0.03, colors: ['rgba(235,216,190,0)', 'rgba(235,216,190,0.34)', 'rgba(235,216,190,0)'] },
    // Whisper overhead cool-lavender reflection band
    { x: 512, y: 95, w: 560, h: 14, angle: 0, colors: ['rgba(200,184,230,0)', 'rgba(205,218,236,0.38)', 'rgba(168,223,232,0)'] },
    // Delicate lower cyan sheen
    { x: 145, y: 380, w: 180, h: 16, angle: -0.05, colors: ['rgba(168,223,232,0)', 'rgba(168,223,232,0.28)', 'rgba(168,223,232,0)'] },
  ];

  for (const s of strips) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    const g = ctx.createLinearGradient(-s.w * 0.5, 0, s.w * 0.5, 0);
    g.addColorStop(0, s.colors[0]);
    g.addColorStop(0.5, s.colors[1]);
    g.addColorStop(1, s.colors[2]);
    ctx.fillStyle = g;
    ctx.fillRect(-s.w * 0.5, -s.h * 0.5, s.w, s.h);
    ctx.restore();
  }

  // Whisper-soft pastel ambient pools for subtle glass tint variation
  const pastelGlows: Array<[number, number, number, string]> = [
    [width * 0.22, height * 0.46, 130, 'rgba(235, 216, 190, 0.14)'], // champagne
    [width * 0.55, height * 0.38, 150, 'rgba(168, 223, 232, 0.12)'], // pale cyan
    [width * 0.80, height * 0.54, 140, 'rgba(200, 184, 230, 0.14)'], // lavender
  ];

  for (const [cx, cy, r, col] of pastelGlows) {
    const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    rg.addColorStop(0, col);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 8);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a soft circular sprite texture for faint ambient optical dust motes.
 */
function createParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(235, 232, 240, 0.85)');
  grad.addColorStop(0.32, 'rgba(180, 210, 225, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Configures pure deep black #050507 studio stage with low, sculpted warm/cool
 * lighting and restrained pastel rim lights so no highlights blow out white.
 */
export function setupStudioEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): StudioEnvironmentResult {
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

  const studioEquirect = createStudioEquirectTexture(maxAnisotropy);

  // Subtle PMREM studio reflections scaled low so dark smoked crystal stays moody
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const roomEnv = new RoomEnvironment();
  const envTarget = pmremGenerator.fromScene(roomEnv, 0.045);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.42;
  roomEnv.dispose();
  pmremGenerator.dispose();

  // No fog haze — pure deep #050507 gallery black
  scene.fog = null;

  // Low, sculpted three-point studio rig
  const hemiLight = new THREE.HemisphereLight(0xb2d8e6, 0x0c0a14, 0.24);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xebd8be, 0.92); // soft champagne gold
  keyLight.position.set(6, 7, 8);
  keyLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 28;
    const d = 6;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xa8dfe8, 0.52); // pale cyan fill
  fillLight.position.set(-7, 2.5, 4);
  scene.add(fillLight);

  const rimCyan = new THREE.PointLight(0xa8dfe8, 5.2, 20, 1.8);
  rimCyan.position.set(-4.8, -2.0, -3.5);
  scene.add(rimCyan);

  const rimLavender = new THREE.PointLight(0xc8b8e6, 5.0, 20, 1.8);
  rimLavender.position.set(4.8, 3.0, -3.2);
  scene.add(rimLavender);

  // Subtle softbox area lights (GPU only) kept gentle so chrome stays velvety dark
  const rectLights: THREE.RectAreaLight[] = [];
  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const softboxTop = new THREE.RectAreaLight(0xebd8be, 0.95, 8.5, 1.4);
    softboxTop.position.set(0, 6.4, 2.2);
    softboxTop.lookAt(0, 0, -1.6);
    scene.add(softboxTop);
    rectLights.push(softboxTop);

    const softboxLeft = new THREE.RectAreaLight(0xa8dfe8, 0.72, 1.8, 7.0);
    softboxLeft.position.set(-6.8, 0.5, 1.0);
    softboxLeft.lookAt(0, 0, -1.6);
    scene.add(softboxLeft);
    rectLights.push(softboxLeft);

    const softboxRight = new THREE.RectAreaLight(0xc8b8e6, 0.70, 1.8, 7.0);
    softboxRight.position.set(6.8, -0.4, 1.0);
    softboxRight.lookAt(0, 0, -1.6);
    scene.add(softboxRight);
    rectLights.push(softboxRight);
  }

  // Pure deep #050507 backdrop sphere (no gray/white fog wash)
  const backdropGeo = new THREE.SphereGeometry(32, 24, 18);
  const backdropMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        // Pure deep gallery black (#050507)
        gl_FragColor = vec4(0.0196, 0.0196, 0.0274, 1.0);
      }
    `,
  });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.renderOrder = -10;
  scene.add(backdropMesh);

  // Keep haloMesh as a clean invisible placeholder so consumer uniform updates stay safe
  // (removes behind-sculpture bright haze completely for pure #050507 contrast)
  const haloGeo = new THREE.PlaneGeometry(1, 1);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        gl_FragColor = vec4(0.0);
      }
    `,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.visible = false;
  scene.add(haloMesh);

  // Ultra-subtle ambient optical dust motes
  const particleCount = 110;
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);
  const colorPalette = [
    new THREE.Color(0xebd8be), // soft champagne
    new THREE.Color(0xa8dfe8), // pale cyan
    new THREE.Color(0xc8b8e6), // soft lavender
  ];

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < particleCount; i++) {
    const radius = 4.0 + rand() * 7.2;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta) * 0.72;
    positions[i * 3 + 2] = radius * Math.cos(phi) - 1.8;

    const c = colorPalette[Math.floor(rand() * colorPalette.length)];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const particleTexture = createParticleTexture();
  const particleMat = new THREE.PointsMaterial({
    size: 0.065,
    map: particleTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  scene.add(particles);

  const dispose = () => {
    studioEquirect.dispose();
    envTarget.dispose();
    backdropGeo.dispose();
    backdropMat.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    particleGeo.dispose();
    particleMat.dispose();
    particleTexture.dispose();
    for (const rl of rectLights) {
      scene.remove(rl);
    }
  };

  return {
    pmremTexture: envTarget.texture,
    studioEquirect,
    backdropMesh,
    haloMesh,
    particles,
    dispose,
  };
}
