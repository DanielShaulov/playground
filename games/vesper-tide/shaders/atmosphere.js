import * as THREE from "../vendor/three.module.min.js";

// ---------------------------------------------------------------------------
// 1. Storm Sky Dome (swirling indigo FBM clouds, silver moon + halo, lightning)
// ---------------------------------------------------------------------------

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uLightning;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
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
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float elev = clamp(dir.y, -0.2, 1.0);

  // Base storm night gradient
  vec3 zenithCol = vec3(0.014, 0.024, 0.058);
  vec3 midSkyCol = vec3(0.032, 0.062, 0.132);
  vec3 horizonCol = vec3(0.055, 0.105, 0.195);

  vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.35, max(elev, 0.0)));
  sky = mix(sky, zenithCol, smoothstep(0.28, 0.88, max(elev, 0.0)));

  // Crisp glowing silver full moon positioned above cathedral spire
  vec3 moonDir = normalize(vec3(-0.26, 0.44, -0.86));
  float moonCos = clamp(dot(dir, moonDir), -1.0, 1.0);
  float moonAng = acos(moonCos);

  float moonDisc = 1.0 - smoothstep(0.030, 0.036, moonAng);
  float moonInnerHalo = exp(-moonAng * 12.0) * 0.65;
  float moonOuterHalo = exp(-moonAng * 3.4) * 0.24;

  // Faint crater shading inside moon disc
  vec3 moonTangent = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
  vec3 moonBitangent = cross(moonDir, moonTangent);
  vec2 moonUV = vec2(dot(dir, moonTangent), dot(dir, moonBitangent)) * 28.0;
  float craters = 0.88 + 0.12 * noise2(moonUV * 1.8);

  vec3 moonGlow = vec3(0.74, 0.85, 1.0) * (moonInnerHalo + moonOuterHalo);
  sky += moonGlow;
  sky = mix(sky, vec3(0.92, 0.96, 1.0) * craters * 1.35, moonDisc);

  // Projected perspective FBM storm cloud deck
  float projY = max(elev, 0.06) + 0.14;
  vec2 cloudUV = dir.xz / projY * 1.15;
  vec2 wind1 = vec2(uTime * 0.032, uTime * 0.018);
  vec2 wind2 = vec2(-uTime * 0.024, uTime * 0.028);

  float warp = fbm(cloudUV * 0.65 + wind1);
  float cBase = fbm(cloudUV * 1.25 + warp * 0.75 + wind2);
  float cDetail = fbm(cloudUV * 2.8 - wind1 * 1.6);
  float cloudDensity = smoothstep(0.28, 0.84, cBase * 0.74 + cDetail * 0.34);

  // Cloud silver-lining illumination around the moon + electric lightning sheet illumination
  float silverLining = exp(-moonAng * 3.2) * (1.0 - smoothstep(0.45, 0.92, cloudDensity));
  float sheetFlash = uLightning * (0.35 + 0.95 * smoothstep(0.32, 0.78, cDetail));

  vec3 cloudDark = vec3(0.018, 0.030, 0.066);
  vec3 cloudMid = vec3(0.055, 0.092, 0.175);
  vec3 cloudLit = vec3(0.28, 0.42, 0.68);

  vec3 cloudColor = mix(cloudDark, cloudMid, smoothstep(0.2, 0.85, cDetail));
  cloudColor += vec3(0.42, 0.58, 0.84) * silverLining * 0.85;
  cloudColor += cloudLit * sheetFlash * 1.45;

  float horizonFade = smoothstep(-0.04, 0.16, elev);
  sky = mix(sky, cloudColor, cloudDensity * horizonFade * 0.88);

  // Atmospheric horizon mist gradient (hides ocean plane border cleanly)
  float mist = 1.0 - smoothstep(-0.06, 0.22, elev);
  vec3 mistCol = mix(vec3(0.028, 0.052, 0.105), vec3(0.18, 0.28, 0.46), uLightning * 0.65);
  sky = mix(sky, mistCol, mist * 0.92);

  gl_FragColor = vec4(sky, 1.0);
}
`;

export function createStormSkyDome() {
  const geo = new THREE.SphereGeometry(240, 48, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "storm_sky_dome";
  mesh.position.set(0, 0, -55);
  mesh.renderOrder = -10;
  mesh.userData.update = (time, lightningIntensity = 0) => {
    mat.uniforms.uTime.value = time;
    mat.uniforms.uLightning.value = lightningIntensity;
  };
  return mesh;
}

export function updateStormSkyDome(dome, time, lightningIntensity = 0) {
  if (!dome?.material?.uniforms) return;
  dome.material.uniforms.uTime.value = time;
  dome.material.uniforms.uLightning.value = lightningIntensity;
}

// ---------------------------------------------------------------------------
// 2. Jagged 3D Branching Lightning Bolt System
// ---------------------------------------------------------------------------

export function createLightningSystem(scene) {
  const group = new THREE.Group();
  group.name = "lightning_system";
  if (scene) scene.add(group);

  const MAX_SEGMENTS = 128;
  const positions = new Float32Array(MAX_SEGMENTS * 2 * 3);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", posAttr);
  geo.setDrawRange(0, 0);

  const coreMat = new THREE.LineBasicMaterial({
    color: 0xf4fbff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const haloMat = new THREE.LineBasicMaterial({
    color: 0x5ab4ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const coreLines = new THREE.LineSegments(geo, coreMat);
  coreLines.frustumCulled = false;
  coreLines.renderOrder = 8;

  const haloLines = new THREE.LineSegments(geo, haloMat);
  haloLines.frustumCulled = false;
  haloLines.scale.set(1.015, 1.0, 1.015);
  haloLines.renderOrder = 7;

  group.add(haloLines);
  group.add(coreLines);

  let active = false;
  let age = 0;
  const duration = 0.24;
  let currentIntensity = 0;

  function buildBranch(start, end, depth, segOffset, maxSegs) {
    let segCount = segOffset;
    const steps = depth === 0 ? 11 : 5;
    let prev = start.clone();

    for (let i = 1; i <= steps && segCount < maxSegs; i++) {
      const t = i / steps;
      const next = new THREE.Vector3().lerpVectors(start, end, t);
      if (i < steps) {
        const jitter = (depth === 0 ? 3.8 : 1.9) * (1.0 - t * 0.35);
        next.x += (Math.random() - 0.5) * jitter;
        next.z += (Math.random() - 0.5) * jitter;
      }

      const idx = segCount * 6;
      positions[idx] = prev.x;
      positions[idx + 1] = prev.y;
      positions[idx + 2] = prev.z;
      positions[idx + 3] = next.x;
      positions[idx + 4] = next.y;
      positions[idx + 5] = next.z;
      segCount++;

      // Spawn secondary jagged forks along main trunk
      if (depth < 2 && i > 1 && i < steps - 1 && Math.random() < (depth === 0 ? 0.55 : 0.3)) {
        const forkEnd = next
          .clone()
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 18,
              -(10 + Math.random() * 18),
              (Math.random() - 0.5) * 18,
            ),
          );
        segCount = buildBranch(next, forkEnd, depth + 1, segCount, maxSegs);
      }
      prev = next;
    }
    return segCount;
  }

  function triggerBolt(x = 0, z = -110) {
    const start = new THREE.Vector3(
      x + (Math.random() - 0.5) * 12,
      118,
      z + (Math.random() - 0.5) * 10,
    );
    const end = new THREE.Vector3(
      x + (Math.random() - 0.5) * 6,
      20 + Math.random() * 12,
      z + (Math.random() - 0.5) * 6,
    );
    const segs = buildBranch(start, end, 0, 0, MAX_SEGMENTS);
    geo.setDrawRange(0, segs * 2);
    posAttr.needsUpdate = true;

    active = true;
    age = 0;
    currentIntensity = 1.0;
  }

  function update(dt) {
    if (!active) {
      currentIntensity = Math.max(0, currentIntensity - dt * 6.0);
      return currentIntensity;
    }
    age += dt;
    if (age >= duration) {
      active = false;
      currentIntensity = 0;
      coreMat.opacity = 0;
      haloMat.opacity = 0;
      geo.setDrawRange(0, 0);
      return 0;
    }

    // Multi-flicker lightning envelope over ~0.22-0.24s
    const p = age / duration;
    let env = 0;
    if (p < 0.16) {
      env = 1.0;
    } else if (p < 0.3) {
      env = 0.25;
    } else if (p < 0.52) {
      env = 0.92;
    } else {
      env = Math.pow(1.0 - (p - 0.52) / 0.48, 1.7) * 0.78;
    }

    currentIntensity = env;
    coreMat.opacity = Math.min(1, env * 1.15);
    haloMat.opacity = Math.min(0.85, env * 0.72);
    return currentIntensity;
  }

  return {
    group,
    triggerBolt,
    update,
    getIntensity: () => currentIntensity,
  };
}

// ---------------------------------------------------------------------------
// 3. Volumetric God Rays (4 Rose Window shafts + 2 Courtyard moonbeams)
// ---------------------------------------------------------------------------

const RAY_VERT = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPos.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const RAY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uLightning;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSeed;

varying vec3 vNormalView;
varying vec3 vViewPos;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 43.12);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 V = normalize(vViewPos);
  // Soft Fresnel edge falloff eliminates hard cylinder cone borders
  float edge = pow(abs(dot(normalize(vNormalView), V)), 1.9);

  // Longitudinal fade: strong near origin (top v=1), fading cleanly toward floor (v=0)
  float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.72, vUv.y) * pow(vUv.y, 0.55);

  // Scrolling cathedral dust motes & stained-glass streaks
  float streaks = 0.72 + 0.28 * sin(vUv.x * 18.85 + uSeed * 4.0 + uTime * 0.45);
  float dust1 = noise2(vec2(vUv.x * 6.0 + uTime * 0.14 + uSeed, vUv.y * 5.0 - uTime * 0.22));
  float dust2 = noise2(vec2(vUv.x * 11.0 - uTime * 0.09, vUv.y * 9.0 - uTime * 0.35 + uSeed));
  float dust = 0.6 + 0.55 * (dust1 * 0.6 + dust2 * 0.4);

  float alpha = edge * along * streaks * dust * uOpacity * (1.0 + uLightning * 0.42);
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.55));
}
`;

export function createGodRays(scene) {
  const group = new THREE.Group();
  group.name = "god_rays";
  if (scene) scene.add(group);

  const rays = [];

  function addRay({ origin, target, topRadius, bottomRadius, color, opacity, seed }) {
    const dir = new THREE.Vector3().subVectors(target, origin);
    const len = dir.length();
    dir.normalize();

    const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, len, 20, 1, true);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLightning: { value: 0 },
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity },
        uSeed: { value: seed },
      },
      vertexShader: RAY_VERT,
      fragmentShader: RAY_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin).addScaledVector(dir, len * 0.5);
    // Cylinder default axis is +Y pointing toward topRadius; orient -Y along dir
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    mesh.quaternion.copy(quat);
    mesh.renderOrder = 6;
    group.add(mesh);
    rays.push(mesh);
  }

  // 4 Volumetric light shafts streaming diagonally from Rose Window (0, 10.6, -125) into Grand Nave
  const roseOrigin = new THREE.Vector3(0, 10.6, -125.0);
  const roseConfigs = [
    {
      offset: [-1.4, 0.4, 0],
      target: [-4.2, 1.5, -104.0],
      topR: 1.05,
      botR: 3.1,
      color: 0x4db6ff,
      opacity: 0.34,
      seed: 0.4,
    },
    {
      offset: [1.4, 0.4, 0],
      target: [4.2, 1.5, -104.0],
      topR: 1.05,
      botR: 3.1,
      color: 0x5cc4ff,
      opacity: 0.34,
      seed: 1.7,
    },
    {
      offset: [0, 0.8, 0],
      target: [0.0, 1.6, -98.0],
      topR: 1.4,
      botR: 3.9,
      color: 0x9cd8ff,
      opacity: 0.38,
      seed: 2.9,
    },
    {
      offset: [0, -0.4, 0],
      target: [0.0, 1.6, -109.5],
      topR: 0.9,
      botR: 2.7,
      color: 0xffcf7a,
      opacity: 0.24,
      seed: 4.1,
    },
  ];
  for (const cfg of roseConfigs) {
    addRay({
      origin: roseOrigin.clone().add(new THREE.Vector3(...cfg.offset)),
      target: new THREE.Vector3(...cfg.target),
      topRadius: cfg.topR,
      bottomRadius: cfg.botR,
      color: cfg.color,
      opacity: cfg.opacity,
      seed: cfg.seed,
    });
  }

  // 2 Subtle Courtyard moonbeams angled down from upper moon direction
  const moonConfigs = [
    {
      origin: new THREE.Vector3(-4.5, 19.0, -14.0),
      target: new THREE.Vector3(0.5, 0.1, -3.0),
      topR: 1.6,
      botR: 4.2,
      color: 0x8bb6ea,
      opacity: 0.11,
      seed: 5.3,
    },
    {
      origin: new THREE.Vector3(-3.0, 20.0, -32.0),
      target: new THREE.Vector3(1.0, 0.2, -21.0),
      topR: 1.5,
      botR: 4.0,
      color: 0x7aa8e4,
      opacity: 0.1,
      seed: 6.8,
    },
  ];
  for (const cfg of moonConfigs) {
    addRay({
      origin: cfg.origin,
      target: cfg.target,
      topRadius: cfg.topR,
      bottomRadius: cfg.botR,
      color: cfg.color,
      opacity: cfg.opacity,
      seed: cfg.seed,
    });
  }

  function update(time, lightningIntensity = 0) {
    for (let i = 0; i < rays.length; i++) {
      const u = rays[i].material.uniforms;
      u.uTime.value = time;
      u.uLightning.value = lightningIntensity;
    }
  }

  return { group, rays, update };
}

// ---------------------------------------------------------------------------
// 4. Dynamic 14-Point Swept Sword Slash Trail Ribbon
// ---------------------------------------------------------------------------

const TRAIL_VERT = /* glsl */ `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;

void main() {
  vUv = uv;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TRAIL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uEdgeColor;

varying vec2 vUv;
varying float vAlpha;

void main() {
  // u = 0 newest .. 1 oldest tail, v = 0 hilt .. 1 blade tip
  float tailFade = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.45);
  float bladeGrad = smoothstep(0.05, 0.85, vUv.y);
  float hotEdge = pow(smoothstep(0.55, 1.0, vUv.y), 1.8);

  vec3 col = mix(uColor, uEdgeColor, hotEdge * 0.85);
  float alpha = vAlpha * tailFade * (0.28 + 0.72 * bladeGrad) * (0.8 + 0.55 * hotEdge);
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
}
`;

export function createSlashTrail(scene) {
  const MAX_POINTS = 14;
  const TRAIL_LIFE = 0.19;

  const vertCount = MAX_POINTS * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const alphas = new Float32Array(vertCount);
  const indices = [];

  for (let i = 0; i < MAX_POINTS - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute("position", posAttr);
  geo.setAttribute("uv", uvAttr);
  geo.setAttribute("aAlpha", alphaAttr);
  geo.setIndex(indices);
  geo.setDrawRange(0, 0);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x47c6ff) },
      uEdgeColor: { value: new THREE.Color(0xffe19c) },
    },
    vertexShader: TRAIL_VERT,
    fragmentShader: TRAIL_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "hero_slash_trail";
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  if (scene) scene.add(mesh);

  const samples = [];
  const _tmpColor = new THREE.Color();

  function pushPoint(hiltPos, tipPos) {
    samples.unshift({
      hilt: new THREE.Vector3(hiltPos.x, hiltPos.y, hiltPos.z),
      tip: new THREE.Vector3(tipPos.x, tipPos.y, tipPos.z),
      age: 0,
    });
    if (samples.length > MAX_POINTS) samples.length = MAX_POINTS;
  }

  function clear() {
    samples.length = 0;
    geo.setDrawRange(0, 0);
  }

  function setTint(colorHexOrColor, edgeHexOrColor = null) {
    mat.uniforms.uColor.value.set(colorHexOrColor);
    if (edgeHexOrColor !== null) {
      mat.uniforms.uEdgeColor.value.set(edgeHexOrColor);
    }
  }

  function update(hiltPos, tipPos, active = false, dt = 0.016, tintColor = null) {
    if (tintColor !== null && tintColor !== undefined) {
      _tmpColor.set(tintColor);
      mat.uniforms.uColor.value.copy(_tmpColor);
    }

    for (let i = samples.length - 1; i >= 0; i--) {
      samples[i].age += dt;
      if (samples[i].age >= TRAIL_LIFE) {
        samples.splice(i, 1);
      }
    }

    if (active && hiltPos && tipPos) {
      if (samples.length > 0) {
        const lastTip = samples[0].tip;
        const dist = lastTip.distanceTo(tipPos);
        if (dist > 0.75) {
          // Interpolate midpoint so fast greatsword swings remain curved
          const midHilt = new THREE.Vector3().lerpVectors(samples[0].hilt, hiltPos, 0.5);
          const midTip = new THREE.Vector3().lerpVectors(lastTip, tipPos, 0.5);
          pushPoint(midHilt, midTip);
        }
      }
      pushPoint(hiltPos, tipPos);
    }

    const n = samples.length;
    if (n < 2) {
      geo.setDrawRange(0, 0);
      return;
    }

    for (let i = 0; i < n; i++) {
      const s = samples[i];
      const u = i / (n - 1);
      const lifeAlpha = Math.max(0, 1 - s.age / TRAIL_LIFE);

      const vi = i * 2;
      positions[vi * 3] = s.hilt.x;
      positions[vi * 3 + 1] = s.hilt.y;
      positions[vi * 3 + 2] = s.hilt.z;

      positions[(vi + 1) * 3] = s.tip.x;
      positions[(vi + 1) * 3 + 1] = s.tip.y;
      positions[(vi + 1) * 3 + 2] = s.tip.z;

      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = 0;
      uvs[(vi + 1) * 2] = u;
      uvs[(vi + 1) * 2 + 1] = 1;

      alphas[vi] = lifeAlpha;
      alphas[vi + 1] = lifeAlpha;
    }

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    geo.setDrawRange(0, (n - 1) * 6);
  }

  return { mesh, update, clear, setTint };
}

// ---------------------------------------------------------------------------
// 5. Combat Telegraph & Shockwave Pool
// ---------------------------------------------------------------------------

const TELE_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TELE_FRAG = /* glsl */ `
uniform float uKind;        // 0 = circle/sector, 1 = charge lane, 2 = shockwave ring
uniform float uProgress;    // 0..1 fill/expansion
uniform float uHalfAngle;   // radians (PI for full circle)
uniform float uParryWindow; // 0..1 parry flash starburst
uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;

varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;

  if (uKind < 0.5) {
    // Circular / sector ground telegraph
    float r = length(p);
    if (r > 1.0) discard;

    // Local forward in rotated plane is +Y in UV space (world +Z or yaw-aligned)
    float ang = abs(atan(p.x, p.y));
    float sectorMask = 1.0 - smoothstep(uHalfAngle - 0.06, uHalfAngle + 0.03, ang);

    float outerRing = smoothstep(0.90, 0.95, r) * (1.0 - smoothstep(0.97, 1.0, r));
    float fillMask = (1.0 - smoothstep(max(0.02, uProgress) - 0.04, max(0.02, uProgress) + 0.02, r));
    float arcEdge = (uHalfAngle < 3.1)
      ? (1.0 - smoothstep(0.0, 0.055, abs(ang - uHalfAngle))) * step(r, 0.99)
      : 0.0;

    float pulse = 0.72 + 0.28 * sin(uTime * 14.0);
    vec3 col = uColor * pulse;
    float alpha = (outerRing * 0.92 + fillMask * 0.34 + arcEdge * 0.7) * sectorMask;

    // Bright golden starburst Parry-Window glint right when inParryWindow is true!
    if (uParryWindow > 0.05) {
      float starAng = atan(p.y, p.x);
      float rays = pow(abs(cos(starAng * 4.0 + uTime * 8.0)), 10.0);
      float raysDiag = pow(abs(sin(starAng * 4.0 - uTime * 5.0)), 14.0);
      float centerBurst = exp(-r * 3.8) + (rays * 0.85 + raysDiag * 0.55) * (1.0 - r);
      float rimFlash = smoothstep(0.84, 0.96, r) * (1.0 - smoothstep(0.97, 1.0, r));
      vec3 parryGold = mix(vec3(1.0, 0.82, 0.28), vec3(1.0, 0.98, 0.86), clamp(centerBurst, 0.0, 1.0));
      col = mix(col, parryGold * 1.45, uParryWindow);
      alpha = max(alpha, (centerBurst * 0.95 + rimFlash * 1.0) * uParryWindow);
    }

    gl_FragColor = vec4(col, clamp(alpha * uAlpha, 0.0, 0.96));
    return;
  }

  if (uKind < 1.5) {
    // Charge path lane marker with animated scrolling danger chevrons
    float edgeRail = smoothstep(0.78, 0.92, abs(p.x)) * (1.0 - smoothstep(0.95, 1.0, abs(p.x)));
    float endCap = smoothstep(0.92, 0.98, abs(p.y));
    float chevCoord = vUv.y * 5.0 - uTime * 3.6 - abs(p.x) * 1.35;
    float chevron = smoothstep(0.42, 0.76, fract(chevCoord)) * (1.0 - smoothstep(0.86, 0.98, fract(chevCoord)));
    float fillZone = (1.0 - smoothstep(max(0.05, uProgress) - 0.06, max(0.05, uProgress) + 0.02, vUv.y)) * 0.25;

    vec3 col = uColor;
    float alpha = edgeRail * 0.88 + endCap * 0.65 + chevron * 0.52 * (1.0 - abs(p.x) * 0.5) + fillZone;

    if (uParryWindow > 0.05) {
      float flash = 0.65 + 0.35 * sin(uTime * 22.0);
      col = mix(col, vec3(1.0, 0.86, 0.35) * 1.4, uParryWindow * flash);
      alpha = max(alpha, (edgeRail + chevron * 0.9) * uParryWindow);
    }

    gl_FragColor = vec4(col, clamp(alpha * uAlpha, 0.0, 0.92));
    return;
  }

  // Kind 2: Water-parting shockwave ring
  float r = length(p);
  if (r > 1.0) discard;
  float ring = exp(-pow((r - 0.82) * 12.0, 2.0));
  float innerRing = exp(-pow((r - 0.58) * 16.0, 2.0)) * 0.45;
  float alpha = (ring + innerRing) * uAlpha;
  gl_FragColor = vec4(uColor * (1.1 + ring * 0.5), clamp(alpha, 0.0, 0.95));
}
`;

export function createTelegraphPool(scene) {
  const group = new THREE.Group();
  group.name = "combat_telegraphs";
  if (scene) scene.add(group);

  const sharedGeo = new THREE.PlaneGeometry(1, 1);
  sharedGeo.rotateX(-Math.PI / 2);

  function createSlot(additive = false) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uKind: { value: 0 },
        uProgress: { value: 0 },
        uHalfAngle: { value: Math.PI },
        uParryWindow: { value: 0 },
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xff2c3d) },
        uAlpha: { value: 1 },
      },
      vertexShader: TELE_VERT,
      fragmentShader: TELE_FRAG,
      transparent: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(sharedGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 4;
    group.add(mesh);
    return mesh;
  }

  const TELE_COUNT = 16;
  const telePool = [];
  for (let i = 0; i < TELE_COUNT; i++) {
    telePool.push(createSlot(false));
  }

  const SHOCK_COUNT = 12;
  const shockPool = [];
  for (let i = 0; i < SHOCK_COUNT; i++) {
    shockPool.push({
      mesh: createSlot(true),
      active: false,
      age: 0,
      duration: 0.55,
      maxRadius: 6,
    });
  }

  let frameUsed = 0;
  let elapsed = 0;

  function beginFrame() {
    frameUsed = 0;
    for (let i = 0; i < telePool.length; i++) {
      telePool[i].visible = false;
    }
  }

  function showSector({
    x = 0,
    y = 0.22,
    z = 0,
    yaw = 0,
    radius = 3.5,
    halfAngle = Math.PI,
    progress = 0.5,
    inParryWindow = false,
    color = 0xff2c3d,
    alpha = 0.92,
  } = {}) {
    if (frameUsed >= telePool.length) return null;
    const mesh = telePool[frameUsed++];
    const u = mesh.material.uniforms;
    mesh.visible = true;
    mesh.position.set(x, y, z);
    mesh.rotation.set(0, yaw, 0);
    mesh.scale.set(radius * 2, 1, radius * 2);

    u.uKind.value = 0;
    u.uProgress.value = Math.max(0, Math.min(1, progress));
    u.uHalfAngle.value = halfAngle;
    u.uParryWindow.value = inParryWindow ? 1 : 0;
    u.uTime.value = elapsed;
    u.uColor.value.set(color);
    u.uAlpha.value = alpha;
    return mesh;
  }

  function showLane({
    x = 0,
    y = 0.22,
    z = 0,
    yaw = 0,
    width = 2.8,
    length = 12,
    progress = 0.5,
    inParryWindow = false,
    color = 0xff3647,
    alpha = 0.9,
  } = {}) {
    if (frameUsed >= telePool.length) return null;
    const mesh = telePool[frameUsed++];
    const u = mesh.material.uniforms;
    mesh.visible = true;
    // Offset forward by half length along yaw (+Z forward in local space)
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    mesh.position.set(x + fx * length * 0.5, y, z + fz * length * 0.5);
    mesh.rotation.set(0, yaw, 0);
    mesh.scale.set(width, 1, length);

    u.uKind.value = 1;
    u.uProgress.value = Math.max(0, Math.min(1, progress));
    u.uParryWindow.value = inParryWindow ? 1 : 0;
    u.uTime.value = elapsed;
    u.uColor.value.set(color);
    u.uAlpha.value = alpha;
    return mesh;
  }

  function spawnShockwave(x, y, z, color = 0x5cd6ff, maxRadius = 6.0, duration = 0.55) {
    let slot = shockPool.find((s) => !s.active);
    if (!slot) {
      slot = shockPool[0];
    }
    slot.active = true;
    slot.age = 0;
    slot.duration = Math.max(0.15, duration);
    slot.maxRadius = maxRadius;

    const u = slot.mesh.material.uniforms;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y, z);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.scale.set(0.6, 1, 0.6);

    u.uKind.value = 2;
    u.uProgress.value = 0;
    u.uColor.value.set(color);
    u.uAlpha.value = 1;
    u.uTime.value = elapsed;
  }

  function update(dt, time = null) {
    elapsed = time !== null ? time : elapsed + dt;
    for (let i = 0; i < frameUsed; i++) {
      telePool[i].material.uniforms.uTime.value = elapsed;
    }
    for (let i = 0; i < shockPool.length; i++) {
      const s = shockPool[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.duration) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const p = s.age / s.duration;
      const eased = 1 - Math.pow(1 - p, 2.2);
      const r = 0.5 + eased * s.maxRadius;
      s.mesh.scale.set(r * 2, 1, r * 2);
      s.mesh.material.uniforms.uProgress.value = p;
      s.mesh.material.uniforms.uAlpha.value = Math.pow(1 - p, 1.35);
      s.mesh.material.uniforms.uTime.value = elapsed;
    }
  }

  return {
    group,
    beginFrame,
    showSector,
    showLane,
    spawnShockwave,
    update,
  };
}
