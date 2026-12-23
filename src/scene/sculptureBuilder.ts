import * as THREE from 'three';
import type { SculptureMaterialSet } from './materials';

export interface KineticRingAssembly {
  name: string;
  pivot: THREE.Group;
  spinner: THREE.Group;
  axis: THREE.Vector3;
  baseSpeed: number;
  wobbleAxis: THREE.Vector3;
  wobbleAmp: number;
  wobbleFreq: number;
  phase: number;
}

export interface KineticSculpture {
  root: THREE.Group;
  rings: KineticRingAssembly[];
  update: (elapsed: number, delta: number, motionScale: number) => void;
  dispose: () => void;
}

const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _quatC = new THREE.Quaternion();

/**
 * Helper: builds an ultra-smooth elliptical/pillowed LatheGeometry profile lying in the XY plane.
 */
function createRoundedBandLathe(
  majorRadius: number,
  halfWidthRadial: number,
  halfDepthZ: number,
  profileSegments = 36,
  radialSegments = 220,
  superellipseExp = 2.0,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= profileSegments; i++) {
    const t = (i / profileSegments) * Math.PI * 2;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const sx = Math.sign(ct) * Math.pow(Math.abs(ct), 2 / superellipseExp);
    const sy = Math.sign(st) * Math.pow(Math.abs(st), 2 / superellipseExp);
    const r = majorRadius + sx * halfWidthRadial;
    const y = sy * halfDepthZ;
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: builds a diamond-chamfered optical crystal prism ring lying in the XY plane.
 */
function createPrismBandLathe(
  majorRadius: number,
  halfWidthRadial: number,
  halfDepthZ: number,
  radialSegments = 220,
): THREE.BufferGeometry {
  const rOut = majorRadius + halfWidthRadial;
  const rIn = majorRadius - halfWidthRadial;
  const rMidOut = majorRadius + halfWidthRadial * 0.56;
  const rMidIn = majorRadius - halfWidthRadial * 0.56;
  const zEdge = halfDepthZ * 0.34;

  const pts = [
    new THREE.Vector2(rOut, 0),
    new THREE.Vector2(rMidOut, halfDepthZ),
    new THREE.Vector2(rMidIn, halfDepthZ),
    new THREE.Vector2(rIn, zEdge),
    new THREE.Vector2(rIn, -zEdge),
    new THREE.Vector2(rMidIn, -halfDepthZ),
    new THREE.Vector2(rMidOut, -halfDepthZ),
    new THREE.Vector2(rOut, 0),
  ];

  // Smooth the corners subtly by interpolating extra bevel segments
  const smoothPts: THREE.Vector2[] = [];
  const curve = new THREE.CatmullRomCurve3(
    pts.slice(0, -1).map((p) => new THREE.Vector3(p.x, p.y, 0)),
    true,
    'centripetal',
    0.25,
  );
  const sampled = curve.getPoints(48);
  for (const p of sampled) {
    smoothPts.push(new THREE.Vector2(p.x, p.y));
  }
  smoothPts.push(smoothPts[0].clone());

  const geo = new THREE.LatheGeometry(smoothPts, radialSegments);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: builds a sinuous braided helix ribbon around a ring in the XY plane.
 */
function createHelixRingTube(
  majorRadius: number,
  radialAmp: number,
  zAmp: number,
  lobes: number,
  phaseOffset: number,
  tubeRadius: number,
  tubularSegments = 260,
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const count = 96;
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const wave = theta * lobes + phaseOffset;
    const r = majorRadius + Math.cos(wave) * radialAmp;
    const z = Math.sin(wave) * zAmp;
    pts.push(new THREE.Vector3(Math.cos(theta) * r, Math.sin(theta) * r, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  return new THREE.TubeGeometry(curve, tubularSegments, tubeRadius, 18, true);
}

/**
 * Helper: builds a circular InstancedMesh of delicate micro-bezel nodes / studs around a ring.
 */
function createRadialBeads(
  radius: number,
  count: number,
  beadGeo: THREE.BufferGeometry,
  material: THREE.Material,
  zOffset = 0,
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(beadGeo, material, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    dummy.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, zOffset);
    dummy.rotation.set(0, 0, angle);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  return inst;
}

/**
 * Builds the intricate luxury kinetic sculpture composed of 5 nested glossy optical
 * glass and iridescent liquid chrome rings/halos rotating smoothly on distinct axes.
 */
export function buildKineticSculpture(
  materials: SculptureMaterialSet,
  isSoftwareGl: boolean,
): KineticSculpture {
  const root = new THREE.Group();
  root.position.set(0, 0, -1.85);

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // Shared micro-detail geometries
  const studGeo = trackGeo(new THREE.SphereGeometry(0.032, 14, 14));
  const pinGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.095, 12));
  const nodeGeo = trackGeo(new THREE.OctahedronGeometry(0.042, 2));

  // Signature material library
  const chromePearl = materials.createIridescentChromeMaterial({
    tint: 0xf6f7fc,
    roughness: 0.048,
    thicknessMin: 210,
    thicknessMax: 690,
    iridescenceIOR: 1.9,
  });
  const chromeChampagne = materials.createIridescentChromeMaterial({
    tint: 0xfff3e8,
    roughness: 0.06,
    thicknessMin: 140,
    thicknessMax: 520,
    iridescenceIOR: 1.78,
  });
  const chromeSapphire = materials.createIridescentChromeMaterial({
    tint: 0xe6efff,
    roughness: 0.05,
    thicknessMin: 280,
    thicknessMax: 780,
    iridescenceIOR: 2.0,
  });

  const filamentCool = materials.createLuminousFilamentMaterial(0xa8dfe8, 0.45); // pale cyan
  const filamentPrism = materials.createLuminousFilamentMaterial(0xc8b8e6, 0.42); // soft lavender
  const filamentWarm = materials.createLuminousFilamentMaterial(0xebd8be, 0.48); // soft champagne gold

  // Subtle dark smoked-glass prism body fills (#0c0d14)
  const smokedBodyOuter = materials.createSmokedGlassBodyMaterial({
    opacity: 0.08,
    tint: 0x0c0d14,
    roughness: 0.16,
  });
  const smokedBodyPrism = materials.createSmokedGlassBodyMaterial({
    opacity: 0.09,
    tint: 0x0c0d14,
    roughness: 0.14,
  });
  const smokedBodyCore = materials.createSmokedGlassBodyMaterial({
    opacity: 0.11,
    tint: 0x0c0d14,
    roughness: 0.12,
  });

  // Sculpted biconvex smoked-glass prism body sitting softly inside the nested rings
  {
    const lensPts: THREE.Vector2[] = [];
    const segs = 28;
    const lensRadius = 3.10;
    const maxHalfThick = 0.62;
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI;
      const r = Math.sin(t) * lensRadius;
      const y = Math.cos(t) * maxHalfThick;
      lensPts.push(new THREE.Vector2(Math.max(r, 0.001), y));
    }
    const lensGeo = trackGeo(new THREE.LatheGeometry(lensPts, 96));
    lensGeo.rotateX(Math.PI / 2);
    lensGeo.computeVertexNormals();
    const lensMesh = new THREE.Mesh(lensGeo, smokedBodyOuter);
    lensMesh.renderOrder = 1;
    root.add(lensMesh);
  }

  const rings: KineticRingAssembly[] = [];

  // =========================================================================
  // RING 1 — Outer Dichroic Glass Halo (R = 3.42)
  // Ultra-smooth wide optical lens band cradled by twin chrome rim collars
  // and 24 micro-bezel nodes.
  // =========================================================================
  {
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.rotation.set(0.32, -0.24, 0.14);
    pivot.add(spinner);

    const glassOuterGeo = trackGeo(createRoundedBandLathe(3.42, 0.21, 0.115, 40, 220, 2.6));
    const glassOuterMat = materials.createDispersiveGlassMaterial({
      dispersion: 0.9,
      ior: 1.54,
      tint: 0x0c0d14,
      opacity: 0.25,
      phaseOffset: 0.2,
      bloomBoost: 0.85,
    });
    const glassOuterMesh = new THREE.Mesh(glassOuterGeo, glassOuterMat);
    glassOuterMesh.renderOrder = 3;
    spinner.add(glassOuterMesh);

    // Clearcoat glossy outer glass skin
    const shellMat1 = materials.createGlossyGlassShellMaterial({
      opacity: 0.10,
      tint: 0x0c0d14,
      isSoftwareGl,
    });
    const shellMesh1 = new THREE.Mesh(glassOuterGeo, shellMat1);
    shellMesh1.renderOrder = 4;
    spinner.add(shellMesh1);

    // Twin iridescent chrome rim bevel collars
    const outerCollarGeo = trackGeo(new THREE.TorusGeometry(3.64, 0.036, 20, 200));
    const innerCollarGeo = trackGeo(new THREE.TorusGeometry(3.20, 0.028, 18, 200));
    const outerCollar = new THREE.Mesh(outerCollarGeo, chromePearl);
    const innerCollar = new THREE.Mesh(innerCollarGeo, chromeSapphire);
    outerCollar.castShadow = !isSoftwareGl;
    innerCollar.castShadow = !isSoftwareGl;
    spinner.add(outerCollar, innerCollar);

    // Delicate inner luminous rim filament for soft UnrealBloom edge glow
    const haloFilGeo = trackGeo(new THREE.TorusGeometry(3.22, 0.011, 12, 180));
    const haloFil = new THREE.Mesh(haloFilGeo, filamentCool);
    spinner.add(haloFil);

    // 24 micro-machined chrome bezel studs around outer collar
    const outerStuds = createRadialBeads(3.64, 24, studGeo, chromeChampagne, 0);
    spinner.add(outerStuds);

    // Subtle smoked-glass translucent inner lens fill inside Ring 1
    const smokedDisk1Geo = trackGeo(new THREE.CylinderGeometry(3.20, 3.20, 0.045, 96, 1, false));
    smokedDisk1Geo.rotateX(Math.PI / 2);
    const smokedDisk1 = new THREE.Mesh(smokedDisk1Geo, smokedBodyOuter);
    smokedDisk1.renderOrder = 1;
    spinner.add(smokedDisk1);

    root.add(pivot);
    rings.push({
      name: 'outer-dichroic-halo',
      pivot,
      spinner,
      axis: new THREE.Vector3(0.22, 0.93, 0.28).normalize(),
      baseSpeed: 0.21,
      wobbleAxis: new THREE.Vector3(0.85, 0.15, 0.5).normalize(),
      wobbleAmp: 0.14,
      wobbleFreq: 0.23,
      phase: 0.0,
    });
  }

  // =========================================================================
  // RING 2 — Iridescent Liquid Chrome Architectural Band (R = 2.76)
  // Sculpted pillowed mirror-chrome ring with twin recessed crystal tracks,
  // chamfered side lips, and delicate trunnion pins.
  // =========================================================================
  {
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.rotation.set(-0.56, 0.42, -0.35);
    pivot.add(spinner);

    const chromeBandGeo = trackGeo(createRoundedBandLathe(2.76, 0.145, 0.125, 40, 220, 3.0));
    const chromeBand = new THREE.Mesh(chromeBandGeo, chromePearl);
    chromeBand.castShadow = !isSoftwareGl;
    spinner.add(chromeBand);

    // Twin sleek dispersive glass accent halos hugging both sides
    const glassFlankGeo = trackGeo(new THREE.TorusGeometry(2.76, 0.042, 22, 190));
    const glassFlankMat = materials.createDispersiveGlassMaterial({
      dispersion: 0.95,
      ior: 1.60,
      tint: 0x0c0d14,
      opacity: 0.25,
      phaseOffset: 1.4,
      bloomBoost: 0.85,
    });
    const flankFront = new THREE.Mesh(glassFlankGeo, glassFlankMat);
    flankFront.position.z = 0.132;
    flankFront.renderOrder = 3;
    const flankBack = new THREE.Mesh(glassFlankGeo, glassFlankMat);
    flankBack.position.z = -0.132;
    flankBack.renderOrder = 3;
    spinner.add(flankFront, flankBack);

    // Fine raised champagne-iridescent trim lips
    const trimLipGeo = trackGeo(new THREE.TorusGeometry(2.915, 0.018, 14, 190));
    const trimLip = new THREE.Mesh(trimLipGeo, chromeChampagne);
    spinner.add(trimLip);

    // Recessed warm luminous edge ring
    const filGeo2 = trackGeo(new THREE.TorusGeometry(2.615, 0.010, 12, 180));
    spinner.add(new THREE.Mesh(filGeo2, filamentPrism));

    // 16 precision radial micro-pins around the outer bevel
    const pins2 = createRadialBeads(2.93, 16, pinGeo, chromeSapphire, 0);
    spinner.add(pins2);

    root.add(pivot);
    rings.push({
      name: 'liquid-chrome-band',
      pivot,
      spinner,
      axis: new THREE.Vector3(-0.76, 0.46, 0.45).normalize(),
      baseSpeed: -0.29,
      wobbleAxis: new THREE.Vector3(0.28, 0.88, -0.38).normalize(),
      wobbleAmp: 0.18,
      wobbleFreq: 0.31,
      phase: 1.1,
    });
  }

  // =========================================================================
  // RING 3 — Diamond-Chamfered Optical Prism Glass Ring (R = 2.16)
  // High-dispersion multi-faceted crystal prism with strong rainbow fire,
  // clearcoat reflections, and slender chrome clamping arcs.
  // =========================================================================
  {
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.rotation.set(0.74, 0.62, -0.48);
    pivot.add(spinner);

    const prismGeo = trackGeo(createPrismBandLathe(2.16, 0.20, 0.135, 220));
    const prismGlassMat = materials.createDispersiveGlassMaterial({
      dispersion: 1.05,
      ior: 1.64,
      tint: 0x0c0d14,
      opacity: 0.25,
      phaseOffset: 2.6,
      bloomBoost: 0.88,
    });
    const prismMesh = new THREE.Mesh(prismGeo, prismGlassMat);
    prismMesh.renderOrder = 3;
    spinner.add(prismMesh);

    const shellMat3 = materials.createGlossyGlassShellMaterial({
      opacity: 0.11,
      tint: 0x0c0d14,
      isSoftwareGl,
    });
    const shellMesh3 = new THREE.Mesh(prismGeo, shellMat3);
    shellMesh3.renderOrder = 4;
    spinner.add(shellMesh3);

    // Dual razor-thin chrome meridian rings accentuating the prism facets
    const ridgeOuterGeo = trackGeo(new THREE.TorusGeometry(2.365, 0.020, 16, 180));
    const ridgeInnerGeo = trackGeo(new THREE.TorusGeometry(1.965, 0.020, 16, 180));
    spinner.add(
      new THREE.Mesh(ridgeOuterGeo, chromeChampagne),
      new THREE.Mesh(ridgeInnerGeo, chromePearl),
    );

    // 4 sculpted chrome clamping brackets holding the prism crystal
    const clampGeo = trackGeo(new THREE.TorusGeometry(0.18, 0.018, 12, 24, Math.PI));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const clamp = new THREE.Mesh(clampGeo, chromeSapphire);
      clamp.position.set(Math.cos(a) * 2.16, Math.sin(a) * 2.16, 0);
      clamp.rotation.set(0, Math.PI / 2, a);
      spinner.add(clamp);
    }

    // 20 crystalline micro-nodes sparkling along outer prism ridge
    const prismNodes = createRadialBeads(2.365, 20, nodeGeo, chromePearl, 0);
    spinner.add(prismNodes);

    // Subtle smoked-glass prism body membrane filling Ring 3
    const smokedDisk3Geo = trackGeo(new THREE.CylinderGeometry(1.96, 1.96, 0.06, 84, 1, false));
    smokedDisk3Geo.rotateX(Math.PI / 2);
    const smokedDisk3 = new THREE.Mesh(smokedDisk3Geo, smokedBodyPrism);
    smokedDisk3.renderOrder = 2;
    spinner.add(smokedDisk3);

    root.add(pivot);
    rings.push({
      name: 'optical-prism-ring',
      pivot,
      spinner,
      axis: new THREE.Vector3(0.60, -0.36, 0.71).normalize(),
      baseSpeed: 0.37,
      wobbleAxis: new THREE.Vector3(-0.62, 0.54, 0.57).normalize(),
      wobbleAmp: 0.16,
      wobbleFreq: 0.27,
      phase: 2.3,
    });
  }

  // =========================================================================
  // RING 4 — Iridescent Double-Helix Gyro Halo (R = 1.60)
  // Twin counter-braided chrome ribbons weaving smoothly around a glossy
  // chromatic glass core ring with delicate counterweight beads.
  // =========================================================================
  {
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.rotation.set(-0.28, -0.78, 0.64);
    pivot.add(spinner);

    // Braided chrome helix strand A & B
    const helixGeoA = trackGeo(createHelixRingTube(1.60, 0.09, 0.095, 6, 0, 0.032, 260));
    const helixGeoB = trackGeo(createHelixRingTube(1.60, 0.09, 0.095, 6, Math.PI, 0.028, 260));
    const helixA = new THREE.Mesh(helixGeoA, chromeSapphire);
    const helixB = new THREE.Mesh(helixGeoB, chromeChampagne);
    helixA.castShadow = !isSoftwareGl;
    helixB.castShadow = !isSoftwareGl;
    spinner.add(helixA, helixB);

    // Inner ultra-smooth glossy glass ring nestled inside the braid
    const innerGlass4Geo = trackGeo(createRoundedBandLathe(1.60, 0.085, 0.075, 28, 180, 2.0));
    const innerGlass4Mat = materials.createDispersiveGlassMaterial({
      dispersion: 0.95,
      ior: 1.58,
      tint: 0x0c0d14,
      opacity: 0.25,
      phaseOffset: 3.9,
      bloomBoost: 0.85,
    });
    const innerGlass4 = new THREE.Mesh(innerGlass4Geo, innerGlass4Mat);
    innerGlass4.renderOrder = 3;
    spinner.add(innerGlass4);

    // Soft bloom core filament threaded on the midline
    const filGeo4 = trackGeo(new THREE.TorusGeometry(1.60, 0.011, 12, 160));
    spinner.add(new THREE.Mesh(filGeo4, filamentWarm));

    // 12 micro counterweight beads at the helix crossings
    const nodes4 = createRadialBeads(1.60, 12, nodeGeo, chromePearl, 0);
    spinner.add(nodes4);

    root.add(pivot);
    rings.push({
      name: 'braided-helix-gyro',
      pivot,
      spinner,
      axis: new THREE.Vector3(-0.34, -0.82, -0.46).normalize(),
      baseSpeed: -0.46,
      wobbleAxis: new THREE.Vector3(0.74, -0.35, 0.58).normalize(),
      wobbleAmp: 0.20,
      wobbleFreq: 0.35,
      phase: 3.7,
    });
  }

  // =========================================================================
  // RING 5 — Inner Core Crystal Gimbal Halo (R = 1.06)
  // Voluptuous jewel-like high-dispersion crystal torus with precision mirror
  // chrome inner liner and a delicate suspended luminous heart arc.
  // =========================================================================
  {
    const pivot = new THREE.Group();
    const spinner = new THREE.Group();
    pivot.rotation.set(0.86, -0.34, -0.42);
    pivot.add(spinner);

    const coreCrystalGeo = trackGeo(createRoundedBandLathe(1.06, 0.165, 0.135, 42, 180, 2.2));
    const coreCrystalMat = materials.createDispersiveGlassMaterial({
      dispersion: 1.05,
      ior: 1.66,
      tint: 0x0c0d14,
      opacity: 0.25,
      phaseOffset: 5.1,
      bloomBoost: 0.85,
    });
    const coreCrystal = new THREE.Mesh(coreCrystalGeo, coreCrystalMat);
    coreCrystal.renderOrder = 3;
    spinner.add(coreCrystal);

    const shellMat5 = materials.createGlossyGlassShellMaterial({
      opacity: 0.11,
      tint: 0x0c0d14,
      isSoftwareGl,
    });
    const shellMesh5 = new THREE.Mesh(coreCrystalGeo, shellMat5);
    shellMesh5.renderOrder = 4;
    spinner.add(shellMesh5);

    // Mirror-chrome inner chamfered liner ring
    const linerGeo = trackGeo(new THREE.TorusGeometry(0.90, 0.026, 18, 160));
    spinner.add(new THREE.Mesh(linerGeo, chromePearl));

    // Delicate outer chrome halo wire orbiting just proud of the crystal
    const crownWireGeo = trackGeo(new THREE.TorusGeometry(1.235, 0.014, 14, 160));
    spinner.add(new THREE.Mesh(crownWireGeo, chromeChampagne));

    // Subtle soft glowing inner core ring
    const innerFilGeo = trackGeo(new THREE.TorusGeometry(0.915, 0.012, 12, 140));
    spinner.add(new THREE.Mesh(innerFilGeo, filamentCool));

    // 8 fine bezel jewel accents
    const studs5 = createRadialBeads(1.235, 8, studGeo, chromeSapphire, 0);
    spinner.add(studs5);

    // Delicate central floating pearlescent chrome bead (subtle anchor inside Ring 5)
    const heartBeadGeo = trackGeo(new THREE.SphereGeometry(0.14, 36, 36));
    const heartBead = new THREE.Mesh(heartBeadGeo, chromePearl);
    spinner.add(heartBead);

    const heartHaloGeo = trackGeo(new THREE.TorusGeometry(0.28, 0.008, 12, 96));
    const heartHalo = new THREE.Mesh(heartHaloGeo, filamentPrism);
    heartHalo.rotation.set(Math.PI / 3, Math.PI / 5, 0);
    spinner.add(heartHalo);

    // Smoked-glass translucent jewel core volume inside Ring 5
    const smokedCore5Geo = trackGeo(new THREE.SphereGeometry(0.89, 48, 36));
    smokedCore5Geo.scale(1, 1, 0.24);
    const smokedCore5 = new THREE.Mesh(smokedCore5Geo, smokedBodyCore);
    smokedCore5.renderOrder = 2;
    spinner.add(smokedCore5);

    root.add(pivot);
    rings.push({
      name: 'inner-crystal-gimbal',
      pivot,
      spinner,
      axis: new THREE.Vector3(0.88, 0.30, -0.37).normalize(),
      baseSpeed: 0.61,
      wobbleAxis: new THREE.Vector3(-0.36, 0.86, 0.36).normalize(),
      wobbleAmp: 0.22,
      wobbleFreq: 0.41,
      phase: 5.0,
    });
  }

  // Track cumulative angles per ring without allocating per frame
  const angles = rings.map((r) => r.phase);

  const update = (elapsed: number, delta: number, motionScale: number) => {
    const dt = Math.min(delta, 0.05) * motionScale;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      angles[i] += r.baseSpeed * dt;

      // Primary smooth continuous spin around distinct inclined axis
      _quatA.setFromAxisAngle(r.axis, angles[i]);
      // Secondary gentle harmonic precession wobble for fluid organic choreography
      const wobble = Math.sin(elapsed * r.wobbleFreq + r.phase) * r.wobbleAmp;
      _quatB.setFromAxisAngle(r.wobbleAxis, wobble);
      _quatC.multiplyQuaternions(_quatB, _quatA);
      r.spinner.quaternion.copy(_quatC);
    }
  };

  // Seed initial orientation immediately so frame 0 looks breathtaking
  update(0, 0, 0);

  const dispose = () => {
    for (const g of geometries) {
      g.dispose();
    }
  };

  return {
    root,
    rings,
    update,
    dispose,
  };
}
