import * as THREE from "../vendor/three.module.min.js";

const MAX_RAIN = 1100;
const MAX_POINTS = 640;

const PT_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aKind;
attribute vec3 aColor;

uniform float uPixelRatio;

varying float vAlpha;
varying float vKind;
varying vec3 vColor;

void main() {
  vAlpha = aAlpha;
  vKind = aKind;
  vColor = aColor;

  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(1.0, -mvPos.z)), 2.0, 140.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const PT_FRAG = /* glsl */ `
varying float vAlpha;
varying float vKind;
varying vec3 vColor;

void main() {
  if (vAlpha <= 0.002) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  float r = sqrt(r2);
  float shape = 0.0;
  if (vKind > 2.5) {
    // Volumetric soft masonry dust cloud puff
    float core = pow(clamp(1.0 - r, 0.0, 1.0), 1.55);
    float wisp = 0.85 + 0.15 * sin(p.x * 4.5 + p.y * 3.7);
    shape = core * wisp;
  } else if (vKind > 1.5) {
    // Crisp spark / star flare
    float core = exp(-r2 * 7.5);
    float crossFlare = exp(-abs(p.x) * 8.0) * exp(-abs(p.y) * 2.2) +
                       exp(-abs(p.y) * 8.0) * exp(-abs(p.x) * 2.2);
    shape = core + crossFlare * 0.45 * (1.0 - r);
  } else if (vKind > 0.5) {
    // Water droplet / splash bead
    shape = smoothstep(1.0, 0.35, r) * (0.65 + 0.35 * exp(-r2 * 5.0));
  } else {
    // Soft spray mist / healing mote glow
    shape = pow(1.0 - r, 1.75);
  }

  gl_FragColor = vec4(vColor * (1.0 + shape * 0.25), clamp(shape * vAlpha, 0.0, 1.0));
}
`;

export function createParticleSystem(scene) {
  const group = new THREE.Group();
  group.name = "particle_system";
  if (scene) scene.add(group);

  // -------------------------------------------------------------------------
  // 1. Slanted 3D Storm Rain Streaks
  // -------------------------------------------------------------------------
  const rainGeo = new THREE.CylinderGeometry(0.0026, 0.005, 0.82, 4, 1);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xa6d2ff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });

  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, MAX_RAIN);
  rainMesh.name = "storm_rain";
  rainMesh.frustumCulled = false;

  const rainSpanXZ = 36;
  const rainSpanY = 18;
  const rainDrops = [];
  for (let i = 0; i < MAX_RAIN; i++) {
    rainDrops.push({
      x: (Math.random() - 0.5) * rainSpanXZ,
      y: Math.random() * rainSpanY,
      z: (Math.random() - 0.5) * rainSpanXZ,
      speed: 25 + Math.random() * 9,
      scaleY: 0.72 + Math.random() * 0.58,
    });
  }

  let qualityRainCount = 920;
  const _dummy = new THREE.Object3D();
  group.add(rainMesh);

  // -------------------------------------------------------------------------
  // 2. Pooled GPU Point Sprite System (Dust Clouds, Splashes, Sparks, Embers)
  // -------------------------------------------------------------------------
  const ptPos = new Float32Array(MAX_POINTS * 3);
  const ptSize = new Float32Array(MAX_POINTS);
  const ptAlpha = new Float32Array(MAX_POINTS);
  const ptColor = new Float32Array(MAX_POINTS * 3);
  const ptKind = new Float32Array(MAX_POINTS);

  const ptState = [];
  for (let i = 0; i < MAX_POINTS; i++) {
    ptState.push({
      active: false,
      age: 0,
      life: 1,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: -9.8,
      drag: 0.96,
      size0: 0.2,
      size1: 0.1,
      alpha0: 1,
      kind: 0,
    });
    ptPos[i * 3 + 1] = -999;
  }

  const ptGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(ptPos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(ptSize, 1);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(ptAlpha, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(ptColor, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  const kindAttr = new THREE.BufferAttribute(ptKind, 1);
  kindAttr.setUsage(THREE.DynamicDrawUsage);

  ptGeo.setAttribute("position", posAttr);
  ptGeo.setAttribute("aSize", sizeAttr);
  ptGeo.setAttribute("aAlpha", alphaAttr);
  ptGeo.setAttribute("aColor", colAttr);
  ptGeo.setAttribute("aKind", kindAttr);

  const ptMat = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: {
        value: typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 3) : 1,
      },
    },
    vertexShader: PT_VERT,
    fragmentShader: PT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const pointsMesh = new THREE.Points(ptGeo, ptMat);
  pointsMesh.name = "particle_points";
  pointsMesh.frustumCulled = false;
  group.add(pointsMesh);

  let ptCursor = 0;
  const _col = new THREE.Color();

  function allocPoint(cfg) {
    const idx = ptCursor;
    ptCursor = (ptCursor + 1) % MAX_POINTS;
    const s = ptState[idx];
    s.active = true;
    s.age = 0;
    s.life = cfg.life ?? 0.6;
    s.x = cfg.x ?? 0;
    s.y = cfg.y ?? 0;
    s.z = cfg.z ?? 0;
    s.vx = cfg.vx ?? 0;
    s.vy = cfg.vy ?? 0;
    s.vz = cfg.vz ?? 0;
    s.gravity = cfg.gravity ?? -9.8;
    s.drag = cfg.drag ?? 0.96;
    s.size0 = cfg.size0 ?? 0.25;
    s.size1 = cfg.size1 ?? 0.05;
    s.alpha0 = cfg.alpha0 ?? 1.0;
    s.kind = cfg.kind ?? 0;

    ptPos[idx * 3] = s.x;
    ptPos[idx * 3 + 1] = s.y;
    ptPos[idx * 3 + 2] = s.z;
    ptSize[idx] = s.size0;
    ptAlpha[idx] = s.alpha0;
    ptKind[idx] = s.kind;

    _col.setHex(cfg.color ?? 0xffffff);
    ptColor[idx * 3] = _col.r;
    ptColor[idx * 3 + 1] = _col.g;
    ptColor[idx * 3 + 2] = _col.b;
  }

  function spawnSplash(x, y, z, count = 12, scale = 1.0) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.1 + Math.random() * 2.4) * scale;
      allocPoint({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + 0.04,
        z: z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(ang) * spd,
        vy: (2.6 + Math.random() * 3.8) * scale,
        vz: Math.sin(ang) * spd,
        gravity: -18,
        drag: 0.96,
        life: 0.35 + Math.random() * 0.32,
        size0: (0.16 + Math.random() * 0.14) * scale,
        size1: 0.04,
        alpha0: 0.85,
        color: i % 3 === 0 ? 0xd9f4ff : 0x5cc9ff,
        kind: 1,
      });
    }
  }

  function spawnSpray(x, y, z, dirX = 1, dirZ = 0, count = 18) {
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 1.4;
      const spd = 2.5 + Math.random() * 5.8;
      allocPoint({
        x: x + (Math.random() - 0.5) * 1.2,
        y: y + Math.random() * 0.5,
        z: z + (Math.random() - 0.5) * 2.2,
        vx: dirX * spd + spread * 1.8,
        vy: 1.8 + Math.random() * 4.2,
        vz: dirZ * spd + spread * 1.8,
        gravity: -11,
        drag: 0.95,
        life: 0.45 + Math.random() * 0.45,
        size0: 0.48 + Math.random() * 0.42,
        size1: 0.85,
        alpha0: 0.48,
        color: i % 2 === 0 ? 0xa3e0ff : 0x4db8e8,
        kind: 0,
      });
    }
  }

  function spawnParrySparks(x, y, z, count = 28) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.2) * 1.1;
      const spd = 4.5 + Math.random() * 8.5;
      allocPoint({
        x,
        y: y + 0.15,
        z,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: Math.sin(elev) * spd + 2.2,
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        gravity: -14,
        drag: 0.94,
        life: 0.25 + Math.random() * 0.35,
        size0: 0.28 + Math.random() * 0.24,
        size1: 0.03,
        alpha0: 1.0,
        color: i % 3 === 0 ? 0xfff0a8 : i % 3 === 1 ? 0xffc64b : 0x6ce0ff,
        kind: 2,
      });
    }
  }

  function spawnEmbers(x, y, z, count = 14, color = 0x45c8ff) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.45;
      allocPoint({
        x: x + Math.cos(ang) * r,
        y: y + Math.random() * 0.35,
        z: z + Math.sin(ang) * r,
        vx: (Math.random() - 0.5) * 1.1,
        vy: 1.4 + Math.random() * 2.6,
        vz: (Math.random() - 0.5) * 1.1,
        gravity: 1.4,
        drag: 0.97,
        life: 0.55 + Math.random() * 0.65,
        size0: 0.22 + Math.random() * 0.18,
        size1: 0.04,
        alpha0: 0.92,
        color,
        kind: 2,
      });
    }
  }

  function spawnHealMotes(x, y, z, count = 18) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const r = 0.28 + Math.random() * 0.55;
      allocPoint({
        x: x + Math.cos(ang) * r,
        y: y + 0.2 + Math.random() * 0.6,
        z: z + Math.sin(ang) * r,
        vx: -Math.sin(ang) * 0.9,
        vy: 1.8 + Math.random() * 2.1,
        vz: Math.cos(ang) * 0.9,
        gravity: 0.8,
        drag: 0.98,
        life: 0.65 + Math.random() * 0.45,
        size0: 0.3 + Math.random() * 0.18,
        size1: 0.06,
        alpha0: 0.9,
        color: i % 3 === 0 ? 0xffe28a : 0x57e2ff,
        kind: 0,
      });
    }
  }

  function spawnDustCloud(x, y, z, radius = 1.6, count = 28, color = 0x7a889e) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      const outward = 1.4 + Math.random() * 3.8;
      allocPoint({
        x: x + Math.cos(ang) * r,
        y: y + 0.2 + Math.random() * (radius * 1.6),
        z: z + Math.sin(ang) * r,
        vx: Math.cos(ang) * outward,
        vy: 0.5 + Math.random() * 2.2,
        vz: Math.sin(ang) * outward,
        gravity: -0.6,
        drag: 0.93,
        life: 0.9 + Math.random() * 1.1,
        size0: 0.65 + Math.random() * 0.75,
        size1: 2.1 + Math.random() * 1.4,
        alpha0: 0.38,
        color: i % 4 === 0 ? 0x9aa8be : color,
        kind: 3,
      });
    }
  }

  function spawnBurst(kind, x, y, z, count = 14, opts = {}) {
    if (kind === "splash") return spawnSplash(x, y, z, count, opts.scale ?? 1);
    if (kind === "spray") return spawnSpray(x, y, z, opts.dirX ?? 1, opts.dirZ ?? 0, count);
    if (kind === "parry" || kind === "spark") return spawnParrySparks(x, y, z, count);
    if (kind === "heal") return spawnHealMotes(x, y, z, count);
    if (kind === "dust") return spawnDustCloud(x, y, z, opts.radius ?? 1.5, count, opts.color);
    return spawnEmbers(x, y, z, count, opts.color ?? 0x45c8ff);
  }

  function update(dt = 0.016, time = 0, camPos = null) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const cx = camPos?.x ?? 0;
    const cy = Math.max(0, (camPos?.y ?? 6) - 6);
    const cz = camPos?.z ?? 0;

    const onViaduct = cz < -26 && cz > -80;
    const inNave = cz < -84;
    const windX = onViaduct ? 7.8 : 2.6;
    const windZ = onViaduct ? -2.4 : -1.2;
    rainMat.opacity = inNave ? 0.14 : onViaduct ? 0.42 : 0.34;

    const slantZ = Math.atan2(windZ, -29);
    const slantX = -Math.atan2(windX, -29);
    const halfXZ = rainSpanXZ * 0.5;

    for (let i = 0; i < qualityRainCount; i++) {
      const d = rainDrops[i];
      d.x += windX * safeDt;
      d.y -= d.speed * safeDt;
      d.z += windZ * safeDt;

      const wx = ((((d.x - cx + halfXZ) % rainSpanXZ) + rainSpanXZ) % rainSpanXZ) + cx - halfXZ;
      const wy = ((((d.y - cy) % rainSpanY) + rainSpanY) % rainSpanY) + cy;
      const wz = ((((d.z - cz + halfXZ) % rainSpanXZ) + rainSpanXZ) % rainSpanXZ) + cz - halfXZ;

      const camDistXZ = Math.hypot(wx - cx, wz - cz);
      const scaleVal = camDistXZ < 2.8 ? 0 : d.scaleY;
      _dummy.position.set(wx, wy, wz);
      _dummy.rotation.set(slantZ, 0, slantX);
      _dummy.scale.set(scaleVal > 0 ? 1 : 0, scaleVal, scaleVal > 0 ? 1 : 0);
      _dummy.updateMatrix();
      rainMesh.setMatrixAt(i, _dummy.matrix);
    }
    rainMesh.count = qualityRainCount;
    rainMesh.instanceMatrix.needsUpdate = true;

    let anyPointActive = false;
    for (let i = 0; i < MAX_POINTS; i++) {
      const p = ptState[i];
      if (!p.active) continue;
      anyPointActive = true;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.active = false;
        ptAlpha[i] = 0;
        continue;
      }
      const k = p.age / p.life;
      p.vy += p.gravity * safeDt;
      const dampDrag = Math.pow(p.drag, safeDt * 60);
      p.vx *= dampDrag;
      p.vy *= dampDrag;
      p.vz *= dampDrag;

      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;

      ptPos[i * 3] = p.x;
      ptPos[i * 3 + 1] = p.y;
      ptPos[i * 3 + 2] = p.z;
      ptSize[i] = THREE.MathUtils.lerp(p.size0, p.size1, k);
      ptAlpha[i] = p.alpha0 * Math.pow(1 - k, p.kind > 2.5 ? 1.05 : 1.25);
    }
    if (anyPointActive) {
      posAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      kindAttr.needsUpdate = true;
    }
  }

  function setQuality(q) {
    if (q === "ultra") qualityRainCount = MAX_RAIN;
    else if (q === "high") qualityRainCount = 820;
    else qualityRainCount = 340;
  }

  function setPixelRatio(dpr) {
    ptMat.uniforms.uPixelRatio.value = Math.min(3.0, Math.max(1.0, dpr || 1));
  }

  return {
    group,
    rainMesh,
    pointsMesh,
    spawnSplash,
    spawnSpray,
    spawnParrySparks,
    spawnEmbers,
    spawnHealMotes,
    spawnDustCloud,
    spawnBurst,
    setQuality,
    setPixelRatio,
    update,
  };
}
