import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { setupStudioEnvironment } from '../scene/environment';
import { createSculptureMaterials } from '../scene/materials';
import { buildKineticSculpture } from '../scene/sculptureBuilder';

interface EternityCanvasProps {
  onFirstInteract?: () => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 0.25, 9.6);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, -1.6);

/**
 * Subtle post-processing chromatic aberration pass gated strictly to the
 * brightest specular highlights and bloom halo so midtones stay crisp.
 */
const HighlightChromaticAberrationShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAmount: { value: 0.0022 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAmount;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 dir = vUv - 0.5;
      float radial = length(dir);
      vec2 offset = dir * uAmount * (0.4 + radial * 1.4);

      vec3 sR = texture2D(tDiffuse, vUv + offset).rgb;
      vec3 sB = texture2D(tDiffuse, vUv - offset).rgb;

      // Gate strictly to very brightest specular peaks
      float luma = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
      float lumaEdge = max(
        dot(sR, vec3(0.2126, 0.7152, 0.0722)),
        dot(sB, vec3(0.2126, 0.7152, 0.0722))
      );
      float mask = smoothstep(0.88, 1.6, max(luma, lumaEdge));

      vec3 shifted = vec3(sR.r, base.g, sB.b);
      vec3 finalRgb = mix(base.rgb, shifted, mask * 0.72);
      gl_FragColor = vec4(finalRgb, base.a);
    }
  `,
};

/**
 * Probes the GPU renderer string to distinguish hardware vs software WebGL
 * (SwiftShader, llvmpipe, etc.) strictly for rendering cost / pacing.
 */
function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function EternityCanvas({ onFirstInteract }: EternityCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onFirstInteractRef = useRef(onFirstInteract);
  onFirstInteractRef.current = onFirstInteract;
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motionScale = prefersReducedMotion ? 0.16 : 1.0;

    // Renderer setup
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.62;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x050507, 1);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);

    // Scene & camera
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050507);

    const aspect = container.clientWidth / Math.max(container.clientHeight, 1);
    const camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 80);
    camera.position.copy(DEFAULT_CAMERA_POS);

    // Studio environment, lighting, softboxes, dome & floating optical motes
    const studioEnv = setupStudioEnvironment(scene, renderer, isSoftwareGl);

    // Custom rainbow chromatic dispersion glass & iridescent chrome materials
    const materials = createSculptureMaterials(studioEnv.studioEquirect);

    // Build the 5 nested kinetic rings sculpture
    const sculpture = buildKineticSculpture(materials, isSoftwareGl);
    scene.add(sculpture.root);

    // Subtle OrbitControls so users can inspect the sculpture freely
    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.05;
    controls.enablePan = false;
    controls.minDistance = 5.4;
    controls.maxDistance = 16.0;
    controls.minPolarAngle = Math.PI * 0.18;
    controls.maxPolarAngle = Math.PI * 0.82;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.72;
    controls.update();

    // Post-processing: controlled UnrealBloom glow + highlight chromatic aberration + ACES/sRGB OutputPass (GPU)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(container.clientWidth, container.clientHeight),
        0.08, // whisper-soft bloom preventing overexposure
        0.45, // restrained tight falloff
        0.95, // high threshold so only brightest specular glints shimmer
      );
      composer.addPass(bloomPass);

      const caPass = new ShaderPass(HighlightChromaticAberrationShader);
      composer.addPass(caPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      renderer.compile(scene, camera);
    }

    // Pointer parallax & camera reset state
    const targetParallax = { x: 0, y: 0 };
    const currentParallax = { x: 0, y: 0 };
    let resettingCamera = false;
    let interacted = false;

    const handleFirstInteract = () => {
      if (!interacted) {
        interacted = true;
        onFirstInteractRef.current?.();
      }
    };

    const handleControlsStart = () => {
      resettingCamera = false;
      canvas.style.cursor = 'grabbing';
      handleFirstInteract();
    };
    const handleControlsEnd = () => {
      canvas.style.cursor = 'grab';
    };
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('end', handleControlsEnd);

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      targetParallax.x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      targetParallax.y = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
    };
    const handlePointerLeave = () => {
      targetParallax.x = 0;
      targetParallax.y = 0;
    };
    const handleDoubleClick = () => {
      resettingCamera = true;
      handleFirstInteract();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'r' || e.key === 'R') {
        resettingCamera = true;
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('dblclick', handleDoubleClick);
    window.addEventListener('keydown', handleKeyDown);

    // WebGL context loss safety
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    // Responsive sizing
    const handleResize = () => {
      const width = container.clientWidth;
      const height = Math.max(container.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      if (composer && bloomPass) {
        composer.setSize(width, height);
        bloomPass.resolution.set(width, height);
      }
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Animation loop with software WebGL fenceSync pacing
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    const backdropUniforms = (studioEnv.backdropMesh.material as THREE.ShaderMaterial).uniforms;
    const haloUniforms = (studioEnv.haloMesh.material as THREE.ShaderMaterial).uniforms;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      // Update shaders & ring kinematics
      materials.updateTime(elapsed);
      backdropUniforms.uTime.value = elapsed;
      haloUniforms.uTime.value = elapsed;
      sculpture.update(elapsed, delta, motionScale);

      // Gentle breathing levitation + damped pointer parallax on sculpture root
      currentParallax.x = THREE.MathUtils.damp(currentParallax.x, targetParallax.x, 3.2, delta);
      currentParallax.y = THREE.MathUtils.damp(currentParallax.y, targetParallax.y, 3.2, delta);
      sculpture.root.position.y = Math.sin(elapsed * 0.52) * 0.085;
      sculpture.root.rotation.y = currentParallax.x * 0.16 + Math.sin(elapsed * 0.14) * 0.06;
      sculpture.root.rotation.x = currentParallax.y * 0.10 + Math.cos(elapsed * 0.19) * 0.04;

      // Drift ambient optical dust motes gracefully
      studioEnv.particles.rotation.y = elapsed * 0.022 * motionScale;
      studioEnv.particles.rotation.x = Math.sin(elapsed * 0.018) * 0.04 * motionScale;

      // Smooth damped camera reset on double-click / R
      if (resettingCamera) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, DEFAULT_CAMERA_POS.x, 4.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, DEFAULT_CAMERA_POS.y, 4.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, DEFAULT_CAMERA_POS.z, 4.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, DEFAULT_TARGET.x, 4.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, DEFAULT_TARGET.y, 4.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, DEFAULT_TARGET.z, 4.5, delta);
        if (
          camera.position.distanceTo(DEFAULT_CAMERA_POS) < 0.015 &&
          controls.target.distanceTo(DEFAULT_TARGET) < 0.015
        ) {
          camera.position.copy(DEFAULT_CAMERA_POS);
          controls.target.copy(DEFAULT_TARGET);
          resettingCamera = false;
        }
      }

      controls.update();

      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('dblclick', handleDoubleClick);
      window.removeEventListener('keydown', handleKeyDown);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('end', handleControlsEnd);
      controls.dispose();
      sculpture.dispose();
      materials.dispose();
      studioEnv.dispose();
      composer?.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  if (contextLost) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#050507]" />
    );
  }

  return <div ref={mountRef} className="absolute inset-0 h-full w-full" aria-label="Interactive 3D kinetic sculpture" />;
}
