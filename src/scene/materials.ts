import * as THREE from 'three';

export interface SculptureMaterialSet {
  /** Dark translucent smoked crystal shader with delicate pastel-iridescent edges */
  createDispersiveGlassMaterial: (options?: {
    dispersion?: number;
    ior?: number;
    tint?: THREE.ColorRepresentation;
    opacity?: number;
    phaseOffset?: number;
    bloomBoost?: number;
  }) => THREE.ShaderMaterial;
  /** Dark obsidian-chrome PBR material with delicate pastel iridescence */
  createIridescentChromeMaterial: (options?: {
    tint?: THREE.ColorRepresentation;
    roughness?: number;
    thicknessMin?: number;
    thicknessMax?: number;
    iridescenceIOR?: number;
  }) => THREE.MeshPhysicalMaterial;
  /** Whisper-dark glossy clearcoat outer glass shell */
  createGlossyGlassShellMaterial: (options?: {
    opacity?: number;
    tint?: THREE.ColorRepresentation;
    isSoftwareGl?: boolean;
  }) => THREE.MeshPhysicalMaterial;
  /** Delicate pastel rim filament material (zero blinding blowout) */
  createLuminousFilamentMaterial: (color: THREE.ColorRepresentation, intensity?: number) => THREE.MeshStandardMaterial;
  /** Subtle dark translucent smoked-glass body fill */
  createSmokedGlassBodyMaterial: (options?: {
    opacity?: number;
    tint?: THREE.ColorRepresentation;
    roughness?: number;
  }) => THREE.MeshPhysicalMaterial;
  /** Update time uniform on all custom shaders */
  updateTime: (elapsed: number) => void;
  /** Cleanly dispose every created material */
  dispose: () => void;
}

const DISPERSION_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const DISPERSION_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uEnvMap;
  uniform float uTime;
  uniform float uIor;
  uniform float uDispersion;
  uniform float uOpacity;
  uniform float uPhaseOffset;
  uniform float uBloomBoost;
  uniform vec3 uTint;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  const float PI = 3.14159265359;

  vec2 dirToEquirectUv(vec3 dir) {
    vec3 d = normalize(dir);
    float u = atan(d.z, d.x) / (2.0 * PI) + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
    return vec2(u, v);
  }

  // Delicate luxury pastel iridescent ramp: soft champagne gold -> pale cyan -> soft lavender
  vec3 pastelIridescence(float t) {
    float p = fract(t) * 3.0;
    vec3 champagne = vec3(0.92, 0.84, 0.72); // soft champagne gold
    vec3 paleCyan  = vec3(0.64, 0.86, 0.90); // pale cyan
    vec3 lavender  = vec3(0.78, 0.72, 0.90); // soft lavender

    if (p < 1.0) return mix(champagne, paleCyan, smoothstep(0.0, 1.0, p));
    if (p < 2.0) return mix(paleCyan, lavender, smoothstep(0.0, 1.0, p - 1.0));
    return mix(lavender, champagne, smoothstep(0.0, 1.0, p - 2.0));
  }

  vec3 sampleStudioEnv(vec3 dir, float envSpin) {
    vec2 uv = dirToEquirectUv(dir);
    uv.x = fract(uv.x + envSpin);
    return texture2D(uEnvMap, uv).rgb;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float facing = dot(N, V);
    vec3 Nf = facing < 0.0 ? -N : N;
    float NdotV = clamp(abs(facing), 0.0, 1.0);

    // Subtle Schlick Fresnel emphasizing crisp thin edges
    float F0 = pow((uIor - 1.0) / (uIor + 1.0), 2.0);
    float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 3.8);
    float rim = pow(1.0 - NdotV, 3.2);

    float envSpin = uTime * 0.012 + uPhaseOffset * 0.1;

    // Gentle reflected environment with restrained chromatic split
    vec3 R = reflect(-V, Nf);
    vec3 rAxis = normalize(cross(Nf, V) + vec3(0.0001, 0.0002, 0.0));
    float reflSpread = uDispersion * 0.028 * rim;
    vec3 reflColor;
    reflColor.r = sampleStudioEnv(normalize(R + rAxis * reflSpread), envSpin).r;
    reflColor.g = sampleStudioEnv(R, envSpin).g;
    reflColor.b = sampleStudioEnv(normalize(R - rAxis * reflSpread), envSpin).b;

    // Restrained refraction inside dark smoked crystal body (#0c0d14)
    vec3 refrDir = refract(-V, Nf, 1.0 / uIor);
    vec3 refrEnv = sampleStudioEnv(refrDir, envSpin);

    // Delicate pastel-iridescent rim color (champagne gold, pale cyan, lavender)
    float filmPhase = (1.0 - NdotV) * 0.85 + vUv.x * 0.55 + uPhaseOffset * 0.25 + uTime * 0.03 + dot(Nf, vec3(0.35, 0.65, 0.18)) * 0.45;
    vec3 rimPastel = pastelIridescence(filmPhase);

    // Deep dark smoked crystal base color (#0c0d14)
    vec3 baseCrystal = uTint;
    vec3 col = baseCrystal * 0.85 + refrEnv * 0.26;
    col = mix(col, reflColor * mix(vec3(0.55), rimPastel, 0.55), clamp(fresnel * 0.82, 0.0, 0.68));

    // Delicate pastel-iridescent edge glow (never blinding white)
    col += rimPastel * rim * (0.42 + 0.16 * uDispersion);

    // Controlled razor-fine specular glints
    vec3 L1 = normalize(vec3(0.58, 0.65, 0.72));
    vec3 H1 = normalize(L1 + V);
    float spec1 = pow(max(dot(Nf, H1), 0.0), 210.0);

    vec3 L2 = normalize(vec3(-0.72, -0.25, 0.65));
    vec3 H2 = normalize(L2 + V);
    float spec2 = pow(max(dot(Nf, H2), 0.0), 140.0);

    col += vec3(0.92, 0.85, 0.76) * spec1 * (0.46 * uBloomBoost);
    col += rimPastel * spec2 * (0.28 * uBloomBoost);

    // Calm translucent opacity (~0.25) so thin white "TERN" stays 100% readable
    float alpha = clamp(uOpacity * (0.62 + rim * 0.95 + fresnel * 0.45 + (spec1 + spec2) * 0.35), 0.16, 0.62);

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createSculptureMaterials(studioEquirect: THREE.Texture): SculptureMaterialSet {
  const customShaders: THREE.ShaderMaterial[] = [];
  const allMaterials: THREE.Material[] = [];

  const createDispersiveGlassMaterial: SculptureMaterialSet['createDispersiveGlassMaterial'] = (
    options = {},
  ) => {
    const {
      dispersion = 1.0,
      ior = 1.54,
      tint = 0x0c0d14, // dark translucent smoked crystal base
      opacity = 0.25,
      phaseOffset = 0.0,
      bloomBoost = 1.0,
    } = options;

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uEnvMap: { value: studioEquirect },
        uTime: { value: 0 },
        uIor: { value: ior },
        uDispersion: { value: dispersion },
        uOpacity: { value: opacity },
        uPhaseOffset: { value: phaseOffset },
        uBloomBoost: { value: bloomBoost },
        uTint: { value: new THREE.Color(tint) },
      },
      vertexShader: DISPERSION_VERTEX_SHADER,
      fragmentShader: DISPERSION_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: true,
    });

    customShaders.push(mat);
    allMaterials.push(mat);
    return mat;
  };

  const createIridescentChromeMaterial: SculptureMaterialSet['createIridescentChromeMaterial'] = (
    options = {},
  ) => {
    const {
      roughness = 0.14,
      thicknessMin = 220,
      thicknessMax = 560,
      iridescenceIOR = 1.65,
    } = options;

    // Dark smoked obsidian-chrome metal with subtle translucent pastel iridescence
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x0c0d14,
      metalness: 0.92,
      roughness,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      iridescence: 0.85,
      iridescenceIOR,
      iridescenceThicknessRange: [thicknessMin, thicknessMax],
      reflectivity: 0.85,
      envMapIntensity: 0.68,
      transparent: true,
      opacity: 0.72,
    });

    allMaterials.push(mat);
    return mat;
  };

  const createGlossyGlassShellMaterial: SculptureMaterialSet['createGlossyGlassShellMaterial'] = (
    options = {},
  ) => {
    const { opacity = 0.12, isSoftwareGl = false } = options;

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x0c0d14,
      metalness: 0.06,
      roughness: 0.08,
      clearcoat: 0.95,
      clearcoatRoughness: 0.05,
      ior: 1.56,
      reflectivity: 0.75,
      iridescence: 0.68,
      iridescenceIOR: 1.48,
      iridescenceThicknessRange: [240, 560],
      transparent: true,
      opacity: isSoftwareGl ? opacity + 0.04 : opacity,
      depthWrite: false,
      envMapIntensity: 0.52,
      side: THREE.FrontSide,
    });

    allMaterials.push(mat);
    return mat;
  };

  const createLuminousFilamentMaterial: SculptureMaterialSet['createLuminousFilamentMaterial'] = (
    color,
    intensity = 0.45,
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: Math.min(intensity, 0.52),
      roughness: 0.25,
      metalness: 0.1,
      transparent: true,
      opacity: 0.58,
      toneMapped: true,
    });

    allMaterials.push(mat);
    return mat;
  };

  const createSmokedGlassBodyMaterial: SculptureMaterialSet['createSmokedGlassBodyMaterial'] = (
    options = {},
  ) => {
    const {
      opacity = 0.12,
      tint = 0x0c0d14,
      roughness = 0.18,
    } = options;

    const mat = new THREE.MeshPhysicalMaterial({
      color: tint,
      metalness: 0.04,
      roughness,
      clearcoat: 0.6,
      clearcoatRoughness: 0.12,
      ior: 1.52,
      reflectivity: 0.5,
      iridescence: 0.35,
      iridescenceIOR: 1.46,
      iridescenceThicknessRange: [200, 520],
      transparent: true,
      opacity,
      depthWrite: false,
      envMapIntensity: 0.38,
      side: THREE.FrontSide,
    });

    allMaterials.push(mat);
    return mat;
  };

  const updateTime = (elapsed: number) => {
    for (const mat of customShaders) {
      mat.uniforms.uTime.value = elapsed;
    }
  };

  const dispose = () => {
    for (const mat of allMaterials) {
      mat.dispose();
    }
  };

  return {
    createDispersiveGlassMaterial,
    createIridescentChromeMaterial,
    createGlossyGlassShellMaterial,
    createLuminousFilamentMaterial,
    createSmokedGlassBodyMaterial,
    updateTime,
    dispose,
  };
}
