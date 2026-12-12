import * as THREE from "../vendor/three.module.min.js";
import {
  FLOOD_WATER_Y_COURTYARD,
  FLOOD_WATER_Y_NAVE,
  getFloorHeight,
  isOnRefuge,
} from "../core/world.js";

const MAX_RAIN = 800;
const MAX_POINTS = 480;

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
  gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(1.0, -mvPos.z)), 2.0, 96.0);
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
  if (vKind > 1.5) {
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

  gl_FragColor = vec4(vColor * (1.0 + shape * 0.35), clamp(shape * vAlpha, 0.0, 1.0));
}
`;

function isWaterAt(x, z, floorY) {
  if (z >= -28) return floorY < FLOOD_WATER_Y_COURTYARD;
  if (z >= -34) return false;
  if (z >= -78) return !isOnRefuge(x, z) && false; // Viaduct deck itself isn't flooded; sea is below
  return floorY < FLOOD_WATER_Y_NAVE;
}

function getWaterLevelAt(x, z) {
  if (z >= -28) return FLOOD_WATER_Y_COURTYARD;
  if (z < -78) return FLOOD_WATER_Y_NAVE;
  return 1.6;
}

export function createParticleSystem(scene, assets = null) {
  const group = new THREE.Group();
  group.name = "particle_system";
  if (scene) scene.add(group);

  // -------------------------------------------------------------------------
  // 1. 800 Instanced Slanted 3D Storm Rain Streaks
  // -------------------------------------------------------------------------
  const rainGeo = new THREE.CylinderGeometry(0.0026, 0.005, 0.82, 4, 1);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xa6d2ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, MAX_RAIN);
  rainMesh.name = "storm_rain_instanced";
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 5;
  group.add(rainMesh);

  const rainSpanXZ = 38;
  const rainSpanY = 22;
  const rainDrops = [];
  for (let i = 0; i < MAX_RAIN; i++) {
    rainDrops.push({
      x: (Math.random() - 0.5) * rainSpanXZ,
      y: Math.random() * rainSpanY,
      z: (Math.random() - 0.5) * rainSpanXZ,
      speed: 25 + Math.random() * 10,
      scaleY: 0.8 + Math.random() * 0.55,
    });
  }

  let qualityRainCount = MAX_RAIN;
  const _dummy = new THREE.Object3D();

  // -------------------------------------------------------------------------
  // 2. Pooled GPU Point-Sprite Particles (splash, spray, sparks, embers, motes)
  // -------------------------------------------------------------------------
  const ptPos = new Float32Array(MAX_POINTS * 3);
  const ptCol = new Float32Array(MAX_POINTS * 3);
  const ptSize = new Float32Array(MAX_POINTS);
  const ptAlpha = new Float32Array(MAX_POINTS);
  const ptKind = new Float32Array(MAX_POINTS);

  const ptGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(ptPos, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(ptCol, 3).setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(ptSize, 1).setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(ptAlpha, 1).setUsage(THREE.DynamicDrawUsage);
  const kindAttr = new THREE.BufferAttribute(ptKind, 1).setUsage(THREE.DynamicDrawUsage);

  ptGeo.setAttribute("position", posAttr);
  ptGeo.setAttribute("aColor", colAttr);
  ptGeo.setAttribute("aSize", sizeAttr);
  ptGeo.setAttribute("aAlpha", alphaAttr);
  ptGeo.setAttribute("aKind", kindAttr);

  const ptMat = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: {
        value: typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1,
      },
    },
    vertexShader: PT_VERT,
    fragmentShader: PT_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const pointsMesh = new THREE.Points(ptGeo, ptMat);
  pointsMesh.name = "pooled_vfx_particles";
  pointsMesh.frustumCulled = false;
  pointsMesh.renderOrder = 7;
  group.add(pointsMesh);

  const ptState = [];
  for (let i = 0; i < MAX_POINTS; i++) {
    ptState.push({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      drag: 0.98,
      age: 0,
      life: 1,
      size0: 0.2,
      size1: 0.1,
      alpha0: 1,
    });
  }
  let ptCursor = 0;
  const _tmpCol = new THREE.Color();

  function allocPoint({
    x,
    y,
    z,
    vx,
    vy,
    vz,
    gravity = -16,
    drag = 0.97,
    life = 0.55,
    size0 = 0.28,
    size1 = 0.08,
    alpha0 = 0.9,
    color = 0x74d8ff,
    kind = 1,
  }) {
    const idx = ptCursor;
    ptCursor = (ptCursor + 1) % MAX_POINTS;
    const p = ptState[idx];
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.gravity = gravity;
    p.drag = drag;
    p.age = 0;
    p.life = Math.max(0.05, life);
    p.size0 = size0;
    p.size1 = size1;
    p.alpha0 = alpha0;

    _tmpCol.set(color);
    ptPos[idx * 3] = x;
    ptPos[idx * 3 + 1] = y;
    ptPos[idx * 3 + 2] = z;
    ptCol[idx * 3] = _tmpCol.r;
    ptCol[idx * 3 + 1] = _tmpCol.g;
    ptCol[idx * 3 + 2] = _tmpCol.b;
    ptSize[idx] = size0;
    ptAlpha[idx] = alpha0;
    ptKind[idx] = kind;
  }

  function spawnSplash(x, y, z, count = 12, scale = 1.0) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.2 + Math.random() * 3.4) * scale;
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

  function spawnParrySparks(x, y, z, count = 26) {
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

  function spawnBurst(kind, x, y, z, count = 14, opts = {}) {
    if (kind === "splash") return spawnSplash(x, y, z, count, opts.scale ?? 1);
    if (kind === "spray") return spawnSpray(x, y, z, opts.dirX ?? 1, opts.dirZ ?? 0, count);
    if (kind === "parry" || kind === "spark") return spawnParrySparks(x, y, z, count);
    if (kind === "heal") return spawnHealMotes(x, y, z, count);
    return spawnEmbers(x, y, z, count, opts.color ?? 0x45c8ff);
  }

  // -------------------------------------------------------------------------
  // 3. 3D Fractured Debris System using real Blender GLBs
  // -------------------------------------------------------------------------
  const stoneKeys = ["debris_stone_a", "debris_stone_b", "debris_stone_c"];
  const fallbackStoneGeo = new THREE.DodecahedronGeometry(0.24, 0);
  const fallbackStoneMat = new THREE.MeshStandardMaterial({ color: 0x4c5260, roughness: 0.86 });
  const fallbackShardGeo = new THREE.BoxGeometry(0.18, 0.05, 0.22);
  const fallbackShardMat = new THREE.MeshStandardMaterial({ color: 0x706244, roughness: 0.65 });

  function makeChunkInstance(assetKey, isUrn) {
    if (assets?.[assetKey]) {
      const obj = assets[assetKey].clone(true);
      obj.visible = false;
      group.add(obj);
      return obj;
    }
    const m = new THREE.Mesh(
      isUrn ? fallbackShardGeo : fallbackStoneGeo,
      isUrn ? fallbackShardMat : fallbackStoneMat,
    );
    m.castShadow = true;
    m.receiveShadow = true;
    m.visible = false;
    group.add(m);
    return m;
  }

  const stonePool = [];
  for (let i = 0; i < 42; i++) {
    stonePool.push({
      mesh: makeChunkInstance(stoneKeys[i % stoneKeys.length], false),
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      baseScale: 1,
      age: 0,
      life: 5.0,
      bounces: 0,
      splashed: false,
      onSplash: null,
    });
  }

  const urnPool = [];
  for (let i = 0; i < 20; i++) {
    urnPool.push({
      mesh: makeChunkInstance("urn_shard", true),
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      baseScale: 1,
      age: 0,
      life: 4.0,
      bounces: 0,
      splashed: false,
      onSplash: null,
    });
  }

  let stoneCursor = 0;
  let urnCursor = 0;

  function spawnDebrisBurst(
    x,
    y,
    z,
    dirX = 0,
    dirZ = -1,
    kind = "pillar",
    count = 14,
    onSplashCallback = null,
  ) {
    const isUrn = kind === "urn";
    const isBarricade = kind === "barricade";
    const pool = isUrn ? urnPool : stonePool;
    const len = pool.length;

    const dLen = Math.hypot(dirX, dirZ);
    const ux = dLen > 1e-4 ? dirX / dLen : 0;
    const uz = dLen > 1e-4 ? dirZ / dLen : -1;

    for (let i = 0; i < count; i++) {
      let slot;
      if (isUrn) {
        slot = pool[urnCursor % len];
        urnCursor = (urnCursor + 1) % len;
      } else {
        slot = pool[stoneCursor % len];
        stoneCursor = (stoneCursor + 1) % len;
      }

      const spreadAng = Math.random() * Math.PI * 2;
      const radial = 1.6 + Math.random() * 4.4;
      const push = (isUrn ? 2.2 : 3.8) + Math.random() * 5.2;

      slot.active = true;
      slot.x = x + (Math.random() - 0.5) * (isUrn ? 0.4 : 0.9);
      slot.y = y + (isUrn ? 0.35 + Math.random() * 0.45 : 0.65 + Math.random() * 2.2);
      slot.z = z + (Math.random() - 0.5) * (isUrn ? 0.4 : 0.9);

      slot.vx = ux * push + Math.cos(spreadAng) * radial;
      slot.vy = (isUrn ? 2.4 : 3.2) + Math.random() * 5.4;
      slot.vz = uz * push + Math.sin(spreadAng) * radial;

      slot.rx = Math.random() * Math.PI * 2;
      slot.ry = Math.random() * Math.PI * 2;
      slot.rz = Math.random() * Math.PI * 2;
      slot.wx = (Math.random() - 0.5) * 14;
      slot.wy = (Math.random() - 0.5) * 14;
      slot.wz = (Math.random() - 0.5) * 14;

      slot.baseScale = isUrn
        ? 0.9 + Math.random() * 0.45
        : isBarricade
          ? 0.55 + Math.random() * 0.35
          : 0.72 + Math.random() * 0.55;
      slot.age = 0;
      slot.life = (isUrn ? 3.6 : 4.8) + Math.random() * 1.4;
      slot.bounces = 0;
      slot.splashed = false;
      slot.onSplash = onSplashCallback;

      slot.mesh.visible = true;
      slot.mesh.position.set(slot.x, slot.y, slot.z);
      slot.mesh.rotation.set(slot.rx, slot.ry, slot.rz);
      slot.mesh.scale.setScalar(slot.baseScale);
    }
  }

  // -------------------------------------------------------------------------
  // Update Loop
  // -------------------------------------------------------------------------
  function updateDebrisPool(pool, dt) {
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if (!c.active) continue;

      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }

      c.vy -= 22.0 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;

      c.rx += c.wx * dt;
      c.ry += c.wy * dt;
      c.rz += c.wz * dt;

      const floorY = getFloorHeight(c.x, c.z);
      const waterY = getWaterLevelAt(c.x, c.z);
      if (!c.splashed && c.y <= waterY + 0.08 && isWaterAt(c.x, c.z, floorY)) {
        c.splashed = true;
        spawnSplash(c.x, waterY, c.z, 7, 0.72);
        if (c.onSplash) {
          c.onSplash(c.x, c.z);
        }
      }

      const groundRestY = floorY + 0.08 * c.baseScale;
      if (c.y <= groundRestY) {
        c.y = groundRestY;
        if (Math.abs(c.vy) > 1.4 && c.bounces < 3) {
          c.vy = Math.abs(c.vy) * 0.32;
          c.vx *= 0.64;
          c.vz *= 0.64;
          c.wx *= 0.58;
          c.wy *= 0.58;
          c.wz *= 0.58;
          c.bounces += 1;
        } else {
          c.vy = 0;
          c.vx *= Math.max(0, 1 - dt * 8);
          c.vz *= Math.max(0, 1 - dt * 8);
          c.wx *= Math.max(0, 1 - dt * 9);
          c.wy *= Math.max(0, 1 - dt * 9);
          c.wz *= Math.max(0, 1 - dt * 9);
        }
      }

      let scale = c.baseScale;
      const fadeStart = c.life - 0.75;
      if (c.age > fadeStart) {
        scale *= Math.max(0.01, 1 - (c.age - fadeStart) / 0.75);
      }

      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.rotation.set(c.rx, c.ry, c.rz);
      c.mesh.scale.setScalar(scale);
    }
  }

  function update(dt = 0.016, time = 0, camPos = null) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const cx = camPos?.x ?? 0;
    const cy = Math.max(0, (camPos?.y ?? 6) - 6);
    const cz = camPos?.z ?? 0;

    // 1. Update 800 camera-local slanted storm rain streaks
    const onViaduct = cz < -26 && cz > -80;
    const inNave = cz < -84;
    const windX = onViaduct ? 7.8 : 2.6;
    const windZ = onViaduct ? -2.4 : -1.2;
    rainMat.opacity = inNave ? 0.14 : onViaduct ? 0.4 : 0.33;

    const slantZ = Math.atan2(windZ, -29);
    const slantX = -Math.atan2(windX, -29);
    const halfXZ = rainSpanXZ * 0.5;

    for (let i = 0; i < qualityRainCount; i++) {
      const d = rainDrops[i];
      d.x += windX * safeDt;
      d.y -= d.speed * safeDt;
      d.z += windZ * safeDt;

      // Wrap smoothly inside camera-local volume
      let wx = ((((d.x - cx + halfXZ) % rainSpanXZ) + rainSpanXZ) % rainSpanXZ) + cx - halfXZ;
      let wy = ((((d.y - cy) % rainSpanY) + rainSpanY) % rainSpanY) + cy;
      let wz = ((((d.z - cz + halfXZ) % rainSpanXZ) + rainSpanXZ) % rainSpanXZ) + cz - halfXZ;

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

    // 2. Update pooled GPU point particles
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
      ptAlpha[i] = p.alpha0 * Math.pow(1 - k, 1.25);
    }
    if (anyPointActive) {
      posAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      kindAttr.needsUpdate = true;
    }

    // 3. Update 3D fractured GLB debris
    updateDebrisPool(stonePool, safeDt);
    updateDebrisPool(urnPool, safeDt);
  }

  function setQuality(q) {
    if (q === "ultra") qualityRainCount = MAX_RAIN;
    else if (q === "high") qualityRainCount = 560;
    else qualityRainCount = 300;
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
    spawnBurst,
    spawnDebrisBurst,
    setQuality,
    update,
  };
}
