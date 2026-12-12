import * as THREE from "../vendor/three.module.min.js";

const COLS = 6;
const ROWS = 8;
const NODE_COUNT = COLS * ROWS;

let cachedCapeTex = null;

function getCapeTextures() {
  if (cachedCapeTex) return cachedCapeTex;

  const w = 128;
  const h = 256;
  const mapC = document.createElement("canvas");
  mapC.width = w;
  mapC.height = h;
  const mctx = mapC.getContext("2d");

  // Rich crimson velvet gradient (darker near shoulders & wet lower edge)
  const bg = mctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, "#660d14");
  bg.addColorStop(0.35, "#87131d");
  bg.addColorStop(0.82, "#590b12");
  bg.addColorStop(1.0, "#3d080c");
  mctx.fillStyle = bg;
  mctx.fillRect(0, 0, w, h);

  // Subtle vertical velvet sheen folds
  for (let x = 0; x < w; x++) {
    const fold = Math.sin((x / w) * Math.PI * 10) * 0.08;
    if (fold > 0) {
      mctx.fillStyle = `rgba(255, 110, 120, ${fold.toFixed(3)})`;
      mctx.fillRect(x, 0, 1, h);
    }
  }

  // Ornate gold embroidered trim along bottom hem & side edges
  mctx.fillStyle = "#d4a644";
  mctx.fillRect(0, h - 22, w, 10);
  mctx.fillStyle = "#f2cf78";
  mctx.fillRect(0, h - 24, w, 3);
  mctx.fillRect(0, h - 10, w, 3);

  // Gothic diamond embroidery motif along gold hem band
  mctx.fillStyle = "#5c0b12";
  for (let x = 8; x < w; x += 16) {
    mctx.beginPath();
    mctx.moveTo(x, h - 20);
    mctx.lineTo(x + 4, h - 17);
    mctx.lineTo(x, h - 14);
    mctx.lineTo(x - 4, h - 17);
    mctx.closePath();
    mctx.fill();
  }

  // Thin gold side piping
  mctx.fillStyle = "#c99a3c";
  mctx.fillRect(2, 0, 4, h);
  mctx.fillRect(w - 6, 0, 4, h);

  const map = new THREE.CanvasTexture(mapC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  cachedCapeTex = { map };
  return cachedCapeTex;
}

export function createCapeCloth(scene) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(NODE_COUNT * 3);
  const prevPositions = new Float32Array(NODE_COUNT * 3);
  const uvs = new Float32Array(NODE_COUNT * 2);
  const indices = [];

  // Initialize a gently flared rest silhouette in local XZ/Y
  const restX = new Float32Array(NODE_COUNT);
  const restY = new Float32Array(NODE_COUNT);
  const restZ = new Float32Array(NODE_COUNT);
  const stepY = 0.165;

  for (let r = 0; r < ROWS; r++) {
    const v = r / (ROWS - 1);
    const halfWidth = 0.25 + v * 0.14;
    for (let c = 0; c < COLS; c++) {
      const u = c / (COLS - 1);
      const idx = r * COLS + c;
      const rx = (u - 0.5) * 2 * halfWidth;
      const ry = 1.45 - r * stepY;
      const rz = -0.14 - v * 0.16;

      restX[idx] = rx;
      restY[idx] = ry;
      restZ[idx] = rz;

      positions[idx * 3] = rx;
      positions[idx * 3 + 1] = ry;
      positions[idx * 3 + 2] = rz;

      prevPositions[idx * 3] = rx;
      prevPositions[idx * 3 + 1] = ry;
      prevPositions[idx * 3 + 2] = rz;

      uvs[idx * 2] = u;
      // Flip V so CanvasTexture top (y=0) maps to row 0 shoulder & bottom gold hem maps to row 7
      uvs[idx * 2 + 1] = 1 - v;
    }
  }

  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const a = r * COLS + c;
      const b = a + 1;
      const d = (r + 1) * COLS + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", posAttr);
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Build structural, shear, and bend distance constraints
  const constraints = [];
  function addConstraint(a, b, stiffness) {
    const dx = restX[b] - restX[a];
    const dy = restY[b] - restY[a];
    const dz = restZ[b] - restZ[a];
    const restLen = Math.hypot(dx, dy, dz);
    constraints.push({ a, b, restLen, stiffness });
  }

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      if (c + 1 < COLS) addConstraint(i, i + 1, 1.0);
      if (r + 1 < ROWS) addConstraint(i, i + COLS, 1.0);
      if (r + 1 < ROWS && c + 1 < COLS) addConstraint(i, i + COLS + 1, 0.72);
      if (r + 1 < ROWS && c - 1 >= 0) addConstraint(i, i + COLS - 1, 0.72);
      if (c + 2 < COLS) addConstraint(i, i + 2, 0.45);
      if (r + 2 < ROWS) addConstraint(i, i + COLS * 2, 0.45);
    }
  }

  const { map } = getCapeTextures();
  const mat = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.76,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "hero_verlet_cape";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  if (scene) scene.add(mesh);

  return {
    mesh,
    geo,
    posAttr,
    positions,
    prevPositions,
    constraints,
    prevAnchor: new THREE.Vector3(0, 1.45, 0),
    initialized: false,
    prevDt: 1 / 60,
  };
}

function resetCapeBehind(cape, pinL, pinC, pinR, backX, backZ) {
  const { positions, prevPositions } = cape;
  const cCtrlX = 2 * pinC.x - 0.5 * (pinL.x + pinR.x);
  const cCtrlY = 2 * pinC.y - 0.5 * (pinL.y + pinR.y);
  const cCtrlZ = 2 * pinC.z - 0.5 * (pinL.z + pinR.z);

  for (let r = 0; r < ROWS; r++) {
    const v = r / (ROWS - 1);
    const flare = 1 + v * 0.42;
    for (let c = 0; c < COLS; c++) {
      const u = c / (COLS - 1);
      const omt = 1 - u;
      const topX = omt * omt * pinL.x + 2 * omt * u * cCtrlX + u * u * pinR.x;
      const topY = omt * omt * pinL.y + 2 * omt * u * cCtrlY + u * u * pinR.y;
      const topZ = omt * omt * pinL.z + 2 * omt * u * cCtrlZ + u * u * pinR.z;

      const idx = (r * COLS + c) * 3;
      const x = pinC.x + (topX - pinC.x) * flare + backX * v * 0.24;
      const y = topY - r * 0.165;
      const z = pinC.z + (topZ - pinC.z) * flare + backZ * v * 0.24;

      positions[idx] = x;
      positions[idx + 1] = y;
      positions[idx + 2] = z;
      prevPositions[idx] = x;
      prevPositions[idx + 1] = y;
      prevPositions[idx + 2] = z;
    }
  }
  cape.prevAnchor.copy(pinC);
  cape.initialized = true;
}

const _fallbackL = new THREE.Vector3();
const _fallbackC = new THREE.Vector3();
const _fallbackR = new THREE.Vector3();

export function updateCape(
  cape,
  pins,
  heroPos,
  heroYaw = 0,
  heroVel = null,
  time = 0,
  dt = 0.016,
  isDashing = false,
) {
  if (!cape?.positions) return;

  const safeDt = Math.min(Math.max(dt || 0.016, 0.002), 0.033);
  const hx = heroPos?.x ?? 0;
  const hy = heroPos?.y ?? 0;
  const hz = heroPos?.z ?? 0;

  // Forward along heroYaw in Three.js (+Z rotated by yaw -> sin(yaw), cos(yaw))
  const fwdX = Math.sin(heroYaw);
  const fwdZ = Math.cos(heroYaw);
  const rightX = Math.cos(heroYaw);
  const rightZ = -Math.sin(heroYaw);

  const pinL =
    pins?.L ??
    _fallbackL.set(hx - rightX * 0.24 - fwdX * 0.12, hy + 1.46, hz - rightZ * 0.24 - fwdZ * 0.12);
  const pinC = pins?.C ?? _fallbackC.set(hx - fwdX * 0.18, hy + 1.44, hz - fwdZ * 0.18);
  const pinR =
    pins?.R ??
    _fallbackR.set(hx + rightX * 0.24 - fwdX * 0.12, hy + 1.46, hz + rightZ * 0.24 - fwdZ * 0.12);

  // Derive actual back vector from shoulder pins so collision matches rig yaw regardless of facing
  const midShoulderX = 0.5 * (pinL.x + pinR.x);
  const midShoulderZ = 0.5 * (pinL.z + pinR.z);
  let backX = pinC.x - midShoulderX;
  let backZ = pinC.z - midShoulderZ;
  const backLen = Math.hypot(backX, backZ);
  if (backLen > 0.015) {
    backX /= backLen;
    backZ /= backLen;
  } else {
    backX = -fwdX;
    backZ = -fwdZ;
  }

  if (!cape.initialized || pinC.distanceTo(cape.prevAnchor) > 2.2) {
    resetCapeBehind(cape, pinL, pinC, pinR, backX, backZ);
  }
  cape.prevAnchor.copy(pinC);

  const { positions, prevPositions, constraints } = cape;

  // Pin all 6 top-row nodes smoothly along quadratic shoulder clasp curve L -> C -> R
  const cCtrlX = 2 * pinC.x - 0.5 * (pinL.x + pinR.x);
  const cCtrlY = 2 * pinC.y - 0.5 * (pinL.y + pinR.y);
  const cCtrlZ = 2 * pinC.z - 0.5 * (pinL.z + pinR.z);

  for (let c = 0; c < COLS; c++) {
    const u = c / (COLS - 1);
    const omt = 1 - u;
    const x = omt * omt * pinL.x + 2 * omt * u * cCtrlX + u * u * pinR.x;
    const y = omt * omt * pinL.y + 2 * omt * u * cCtrlY + u * u * pinR.y;
    const z = omt * omt * pinL.z + 2 * omt * u * cCtrlZ + u * u * pinR.z;
    const idx = c * 3;
    positions[idx] = x;
    positions[idx + 1] = y;
    positions[idx + 2] = z;
    prevPositions[idx] = x;
    prevPositions[idx + 1] = y;
    prevPositions[idx + 2] = z;
  }

  // Storm gale intensification on the exposed Storm Viaduct (-78 < z < -32) & during Tide-Dash
  const onViaduct = hz < -32 && hz > -78;
  const galeMul = (onViaduct ? 2.15 : 1.0) * (isDashing ? 1.45 : 1.0);
  const vxHero = heroVel?.x ?? 0;
  const vzHero = heroVel?.z ?? 0;

  const dtSq = safeDt * safeDt;
  const dtRatio = Math.min(1.4, Math.max(0.6, safeDt / cape.prevDt));
  cape.prevDt = safeDt;
  const drag = isDashing ? 0.962 : 0.974;

  // Verlet integration for rows 1..7
  for (let i = COLS; i < NODE_COUNT; i++) {
    const p = i * 3;
    const px = positions[p];
    const py = positions[p + 1];
    const pz = positions[p + 2];

    const vx = (px - prevPositions[p]) * drag * dtRatio;
    const vy = (py - prevPositions[p + 1]) * drag * dtRatio;
    const vz = (pz - prevPositions[p + 2]) * drag * dtRatio;

    prevPositions[p] = px;
    prevPositions[p + 1] = py;
    prevPositions[p + 2] = pz;

    // Turbulent sea-storm wind curl + aerodynamic dash trail
    const rowFrac = Math.floor(i / COLS) / (ROWS - 1);
    const gustX =
      (Math.sin(time * 2.7 + py * 2.1 + pz * 0.9) * 4.2 +
        Math.cos(time * 5.1 + px * 3.0) * 1.6 +
        (onViaduct ? 6.5 : 1.8)) *
      galeMul;
    const gustZ =
      (Math.cos(time * 2.3 + px * 1.8 + py * 1.4) * 3.4 +
        Math.sin(time * 4.3 + pz * 2.2) * 1.4 -
        1.1) *
      galeMul;
    const gustY = Math.sin(time * 4.1 + px * 2.6 + pz * 2.4) * 1.5 * galeMul;

    const dashPushX = isDashing ? -vxHero * 2.4 + backX * 14.0 : backX * 2.8;
    const dashPushZ = isDashing ? -vzHero * 2.4 + backZ * 14.0 : backZ * 2.8;

    const ax = (gustX + dashPushX) * (0.45 + 0.55 * rowFrac);
    const ay = -15.2 + gustY;
    const az = (gustZ + dashPushZ) * (0.45 + 0.55 * rowFrac);

    positions[p] = px + vx + ax * dtSq;
    positions[p + 1] = py + vy + ay * dtSq;
    positions[p + 2] = pz + vz + az * dtSq;
  }

  // Spine/torso/pelvis collision capsule slightly forward of back clasp
  const capTopX = midShoulderX - backX * 0.13;
  const capTopY = Math.min(pinC.y, 0.5 * (pinL.y + pinR.y)) - 0.14;
  const capTopZ = midShoulderZ - backZ * 0.13;

  const capBotX = hx - backX * 0.05;
  const capBotY = hy + 0.52;
  const capBotZ = hz - backZ * 0.05;

  const abX = capBotX - capTopX;
  const abY = capBotY - capTopY;
  const abZ = capBotZ - capTopZ;
  const abLenSq = Math.max(0.0001, abX * abX + abY * abY + abZ * abZ);
  const minFloorY = hy + 0.08;

  // 4 distance-constraint passes + capsule collision push-out
  for (let iter = 0; iter < 4; iter++) {
    for (let k = 0; k < constraints.length; k++) {
      const c = constraints[k];
      const ia = c.a * 3;
      const ib = c.b * 3;
      const dx = positions[ib] - positions[ia];
      const dy = positions[ib + 1] - positions[ia + 1];
      const dz = positions[ib + 2] - positions[ia + 2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-5) continue;

      const diff = ((dist - c.restLen) / dist) * c.stiffness;
      const aPinned = c.a < COLS;
      const bPinned = c.b < COLS;

      if (aPinned && bPinned) continue;
      if (aPinned) {
        positions[ib] -= dx * diff;
        positions[ib + 1] -= dy * diff;
        positions[ib + 2] -= dz * diff;
      } else if (bPinned) {
        positions[ia] += dx * diff;
        positions[ia + 1] += dy * diff;
        positions[ia + 2] += dz * diff;
      } else {
        const half = diff * 0.5;
        positions[ia] += dx * half;
        positions[ia + 1] += dy * half;
        positions[ia + 2] += dz * half;
        positions[ib] -= dx * half;
        positions[ib + 1] -= dy * half;
        positions[ib + 2] -= dz * half;
      }
    }

    // Push free cloth nodes smoothly outside hero back/pelvis capsule and above floor
    for (let i = COLS; i < NODE_COUNT; i++) {
      const p = i * 3;
      const px = positions[p];
      const py = positions[p + 1];
      const pz = positions[p + 2];

      const t = Math.max(
        0,
        Math.min(1, ((px - capTopX) * abX + (py - capTopY) * abY + (pz - capTopZ) * abZ) / abLenSq),
      );
      const cx = capTopX + abX * t;
      const cy = capTopY + abY * t;
      const cz = capTopZ + abZ * t;
      const radius = 0.28 + t * 0.06;

      let ox = px - cx;
      let oy = py - cy;
      let oz = pz - cz;
      const d = Math.hypot(ox, oy, oz);
      if (d < radius) {
        if (d > 1e-4) {
          const push = (radius - d) / d;
          positions[p] = px + ox * push;
          positions[p + 1] = py + oy * push;
          positions[p + 2] = pz + oz * push;
        } else {
          positions[p] = cx + backX * radius;
          positions[p + 2] = cz + backZ * radius;
        }
      }

      if (positions[p + 1] < minFloorY) {
        positions[p + 1] = minFloorY;
      }
    }
  }

  cape.posAttr.needsUpdate = true;
  cape.geo.computeVertexNormals();
}
