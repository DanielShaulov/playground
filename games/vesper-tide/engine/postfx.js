import * as THREE from "../vendor/three.module.min.js";

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Extract pixels brighter than threshold 0.80 for Selective Bloom
const EXTRACT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uThreshold;

varying vec2 vUv;

void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float soft = smoothstep(uThreshold, uThreshold + 0.35, lum);
  float excess = max(lum - uThreshold, 0.0);
  vec3 bloom = c.rgb * soft * (0.65 + excess * 0.85);
  gl_FragColor = vec4(bloom, 1.0);
}
`;

// Separable 9-tap Gaussian blur pass (horizontal or vertical via uDir)
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uTexelSize;
uniform vec2 uDir;

varying vec2 vUv;

void main() {
  vec2 stepUv = uTexelSize * uDir;
  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
  sum += texture2D(tDiffuse, vUv + stepUv * 1.384615).rgb * 0.316216;
  sum += texture2D(tDiffuse, vUv - stepUv * 1.384615).rgb * 0.316216;
  sum += texture2D(tDiffuse, vUv + stepUv * 3.230769).rgb * 0.070270;
  sum += texture2D(tDiffuse, vUv - stepUv * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Composite pass: chromatic aberration pulse + additive bloom + ACES Filmic + vignette + low-HP heartbeat
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomStrength;
uniform float uChromatic;
uniform float uExposure;
uniform float uLowHp;
uniform float uTime;

varying vec2 vUv;

vec3 ACESFilmic(vec3 x) {
  x *= 0.62;
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 centered = vUv - 0.5;
  float dist = length(centered);

  // Radial chromatic aberration pulse on parry / riposte / shatter impacts
  vec3 col;
  if (uChromatic > 0.0005) {
    vec2 shift = centered * (uChromatic * 0.022 * (0.4 + dist * 1.4));
    col.r = texture2D(tScene, clamp(vUv + shift, 0.001, 0.999)).r;
    col.g = texture2D(tScene, vUv).g;
    col.b = texture2D(tScene, clamp(vUv - shift, 0.001, 0.999)).b;
  } else {
    col = texture2D(tScene, vUv).rgb;
  }

  // Selective bloom additive composite
  if (uBloomStrength > 0.001) {
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    col += bloom * uBloomStrength;
  }

  // ACES Filmic Tone Mapping
  col = ACESFilmic(col * uExposure);

  // Subtle dark Gothic edge vignette
  float vig = smoothstep(0.32, 0.92, dist);
  col *= 1.0 - vig * 0.34;

  // Low-HP crimson heartbeat pulse along screen edges
  if (uLowHp > 0.01) {
    float beat1 = pow(max(0.0, sin(uTime * 4.8)), 4.0);
    float beat2 = pow(max(0.0, sin(uTime * 4.8 - 0.65)), 6.0) * 0.6;
    float pulse = 0.35 + 0.65 * max(beat1, beat2);
    float edgeMask = smoothstep(0.24, 0.80, dist) * uLowHp * pulse;
    col = mix(col, vec3(0.68, 0.04, 0.06), clamp(edgeMask * 0.62, 0.0, 0.68));
  }

  col = linearToSRGB(col);
  // Subtle micro-dither prevents 8-bit banding on dark cathedral shadows
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * (1.0 / 255.0);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function detectSupportedTargetType(renderer) {
  if (!renderer || typeof renderer.getContext !== "function") {
    return THREE.UnsignedByteType;
  }
  const gl = renderer.getContext();
  const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
  const hasExt =
    gl.getExtension("EXT_color_buffer_float") ||
    (isWebGL2 && gl.getExtension("EXT_color_buffer_half_float")) ||
    gl.getExtension("OES_texture_half_float");

  if (!hasExt) return THREE.UnsignedByteType;

  let testRT = null;
  const prevTarget = renderer.getRenderTarget();
  try {
    testRT = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    renderer.setRenderTarget(testRT);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    renderer.setRenderTarget(prevTarget);
    testRT.dispose();
    return status === gl.FRAMEBUFFER_COMPLETE ? THREE.HalfFloatType : THREE.UnsignedByteType;
  } catch {
    try {
      renderer.setRenderTarget(prevTarget);
      if (testRT) testRT.dispose();
    } catch {
      // Ignore cleanup errors
    }
    return THREE.UnsignedByteType;
  }
}

export function createPostFX(renderer, scene, camera) {
  const targetType = detectSupportedTargetType(renderer);

  const fsGeo = new THREE.PlaneGeometry(2, 2);
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsScene = new THREE.Scene();

  const extractMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uThreshold: { value: 0.8 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: EXTRACT_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
      uDir: { value: new THREE.Vector2(1, 0) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLUR_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uBloomStrength: { value: 0.72 },
      uChromatic: { value: 0 },
      uExposure: { value: 1.12 },
      uLowHp: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    depthTest: false,
    depthWrite: false,
  });

  const fsQuad = new THREE.Mesh(fsGeo, compositeMat);
  fsQuad.frustumCulled = false;
  fsScene.add(fsQuad);

  let width = 390;
  let height = 844;
  let dpr = 1.5;
  let quality = "high";
  let chromatic = 0;
  let elapsed = 0;
  let lastSceneCalls = 0;
  let lastSceneTriangles = 0;

  function makeRT(w, h, hasDepth) {
    return new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
      type: targetType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: hasDepth,
      stencilBuffer: false,
    });
  }

  let rtMain = makeRT(390, 844, true);
  let rtHalfA = makeRT(195, 422, false);
  let rtHalfB = makeRT(195, 422, false);

  function applySizes() {
    const dprCap = quality === "ultra" ? 2.0 : quality === "high" ? 1.5 : 1.0;
    const effDpr = Math.min(dpr || 1, dprCap);
    const rw = Math.max(2, Math.floor(width * effDpr));
    const rh = Math.max(2, Math.floor(height * effDpr));
    const hw = Math.max(2, Math.floor(rw * 0.5));
    const hh = Math.max(2, Math.floor(rh * 0.5));

    if (renderer?.setPixelRatio) {
      renderer.setPixelRatio(effDpr);
    }
    if (renderer?.setSize) {
      renderer.setSize(width, height, false);
    }

    rtMain.setSize(rw, rh);
    rtHalfA.setSize(hw, hh);
    rtHalfB.setSize(hw, hh);
    blurMat.uniforms.uTexelSize.value.set(1 / hw, 1 / hh);
  }

  function resize(w, h, nextDpr = window.devicePixelRatio || 1) {
    width = Math.max(2, w);
    height = Math.max(2, h);
    dpr = nextDpr;
    applySizes();
  }

  function setQuality(q) {
    if (q === "ultra" || q === "high" || q === "perf") {
      quality = q;
      applySizes();
    }
  }

  function triggerChromatic(amount = 1.0) {
    chromatic = Math.max(chromatic, Math.min(2.0, amount));
  }

  function render(dt = 0.016, lowHpRatio = 0) {
    elapsed += dt;
    chromatic = Math.max(0, chromatic - dt * 4.2);

    if (quality === "perf" && chromatic <= 0.005 && lowHpRatio <= 0.05) {
      // Ultra-fast direct path on low-end perf mode when no transient FX active
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      lastSceneCalls = renderer.info?.render?.calls ?? 0;
      lastSceneTriangles = renderer.info?.render?.triangles ?? 0;
      return;
    }

    // 1. Render main 3D scene into main HDR/LDR target
    renderer.setRenderTarget(rtMain);
    renderer.clear();
    renderer.render(scene, camera);
    lastSceneCalls = renderer.info?.render?.calls ?? 0;
    lastSceneTriangles = renderer.info?.render?.triangles ?? 0;

    const bloomEnabled = quality !== "perf";
    if (bloomEnabled) {
      // 2. Extract luminance >= 0.80 into half-res target A
      extractMat.uniforms.tDiffuse.value = rtMain.texture;
      fsQuad.material = extractMat;
      renderer.setRenderTarget(rtHalfA);
      renderer.render(fsScene, fsCam);

      // 3. Separable Gaussian Blur H + V (2 iterations on ultra, 1 on high)
      const passes = quality === "ultra" ? 2 : 1;
      fsQuad.material = blurMat;
      for (let p = 0; p < passes; p++) {
        blurMat.uniforms.tDiffuse.value = rtHalfA.texture;
        blurMat.uniforms.uDir.value.set(1.0 + p * 0.65, 0);
        renderer.setRenderTarget(rtHalfB);
        renderer.render(fsScene, fsCam);

        blurMat.uniforms.tDiffuse.value = rtHalfB.texture;
        blurMat.uniforms.uDir.value.set(0, 1.0 + p * 0.65);
        renderer.setRenderTarget(rtHalfA);
        renderer.render(fsScene, fsCam);
      }
    }

    // 4. Composite final image to default framebuffer with ACES Filmic, Chromatic Pulse & Vignette
    compositeMat.uniforms.tScene.value = rtMain.texture;
    compositeMat.uniforms.tBloom.value = bloomEnabled ? rtHalfA.texture : rtMain.texture;
    compositeMat.uniforms.uBloomStrength.value =
      quality === "ultra" ? 0.78 : quality === "high" ? 0.64 : 0.0;
    compositeMat.uniforms.uChromatic.value = chromatic;
    compositeMat.uniforms.uLowHp.value = Math.max(0, Math.min(1, lowHpRatio));
    compositeMat.uniforms.uTime.value = elapsed;

    fsQuad.material = compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(fsScene, fsCam);
  }

  function dispose() {
    rtMain.dispose();
    rtHalfA.dispose();
    rtHalfB.dispose();
    fsGeo.dispose();
    extractMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
  }

  return {
    targetType,
    get quality() {
      return quality;
    },
    getStats: () => ({ calls: lastSceneCalls, triangles: lastSceneTriangles }),
    setQuality,
    resize,
    triggerChromatic,
    render,
    dispose,
  };
}
