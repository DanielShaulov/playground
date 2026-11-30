import * as THREE from "./vendor/three.module.min.js";
import { createStore } from "../../shared/storage.js";
import {
  FLOOR_1,
  createInitialState,
  cloneSnapshot,
  restoreSnapshot,
  getValidSteps,
  getValidShoves,
  applyStep,
  applyShove,
  applyEnemyTurn,
  keyOf,
} from "./rules.js";
import { createMaterialLibrary } from "./textures.js";
import {
  gridToWorld,
  buildTowerDiorama,
  createKnightMesh,
  createGoblinMesh,
  createHighlightMeshes,
} from "./meshes.js";

const store = createStore("lantern-keep");

// --- DOM refs ---
const canvas = document.getElementById("lk-canvas");
const floorEl = document.getElementById("lk-floor");
const heartsEl = document.getElementById("lk-hearts");
const goalEl = document.getElementById("lk-goal");
const toastEl = document.getElementById("lk-toast");
const overlayEl = document.getElementById("lk-overlay");
const ovBadgeEl = document.getElementById("ov-badge");
const ovTitleEl = document.getElementById("ov-title");
const ovSubEl = document.getElementById("ov-sub");
const btnStep = document.getElementById("btn-step");
const btnShove = document.getElementById("btn-shove");
const btnUndo = document.getElementById("btn-undo");
const btnRotL = document.getElementById("btn-rot-l");
const btnRotR = document.getElementById("btn-rot-r");
const btnReset = document.getElementById("btn-reset");
const btnMute = document.getElementById("btn-mute");
const btnReplay = document.getElementById("btn-replay");

// --- Lightweight Web Audio SFX ---
let audioCtx = null;
let muted = Boolean(store.get("muted", false));
btnMute.textContent = muted ? "🔇 Muted" : "🔊 Sound";

function ensureAudio() {
  if (muted) return null;
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

function tone(freq, dur, type = "triangle", vol = 0.13, slideTo = null) {
  const ac = ensureAudio();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + dur);
}

const sfx = {
  step() {
    tone(210, 0.075, "triangle", 0.12, 310);
  },
  rotate() {
    tone(175, 0.08, "sine", 0.06, 235);
  },
  shove() {
    tone(165, 0.14, "sawtooth", 0.12, 78);
  },
  fall() {
    tone(520, 0.42, "sine", 0.12, 105);
  },
  hit() {
    tone(135, 0.16, "square", 0.12, 65);
  },
  win() {
    [392, 523.25, 659.25, 783.99].forEach((f, i) =>
      setTimeout(() => tone(f, 0.24, "triangle", 0.14), i * 80),
    );
  },
};

// --- Three.js Renderer, Scene & Camera ---
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 60);
const camTarget = new THREE.Vector3(0.0, 0.52, 0.1);
const DEFAULT_YAW = Math.PI * 0.25;
const camState = {
  yaw: DEFAULT_YAW,
  targetYaw: DEFAULT_YAW,
  elevation: 0.61,
  dist: 14.2,
};

// Twilight atmosphere lighting (cool moonlit indigo + warm golden torch bounce)
const hemiLight = new THREE.HemisphereLight("#7b8ce6", "#2c1e42", 0.92);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight("#c5d4ff", 1.35);
moonLight.position.set(-5.5, 11.5, 6.5);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(1024, 1024);
moonLight.shadow.camera.near = 2;
moonLight.shadow.camera.far = 26;
moonLight.shadow.camera.left = -5.6;
moonLight.shadow.camera.right = 5.6;
moonLight.shadow.camera.top = 5.6;
moonLight.shadow.camera.bottom = -5.6;
moonLight.shadow.bias = -0.0012;
moonLight.shadow.normalBias = 0.032;
scene.add(moonLight);

const warmRim = new THREE.DirectionalLight("#ffba73", 0.38);
warmRim.position.set(6.5, 4.2, -5.5);
scene.add(warmRim);

// Subtle twilight starfield in background
function createStarfield() {
  const count = 140;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 18 + Math.random() * 14;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: "#dbeafe",
    size: 0.12,
    transparent: true,
    opacity: 0.65,
  });
  return new THREE.Points(geo, mat);
}
const starfield = createStarfield();
scene.add(starfield);

// --- Build Procedural Materials & Floor 1 Diorama ---
const mats = createMaterialLibrary();
const diorama = buildTowerDiorama(FLOOR_1, mats);
scene.add(diorama.root);

const highlights = createHighlightMeshes();
scene.add(highlights.group);

// --- Units, Animations & Particle FX ---
const knight = createKnightMesh(mats);
scene.add(knight.root);

const goblinMeshes = new Map(); // enemy.id -> { root, body, alertGem, anim }
const fallingUnits = [];
const particles = [];

const particleGeo = new THREE.SphereGeometry(0.055, 6, 6);
function spawnBurst(worldPos, colorHex, count = 12, speed = 2.4) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true });
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(particleGeo, mat.clone());
    mesh.position.copy(worldPos);
    const a = Math.random() * Math.PI * 2;
    const spd = (0.35 + Math.random() * 0.65) * speed;
    scene.add(mesh);
    particles.push({
      mesh,
      vel: new THREE.Vector3(Math.cos(a) * spd, 1.4 + Math.random() * 2.4, Math.sin(a) * spd),
      gravity: 7.5,
      life: 0.55 + Math.random() * 0.35,
      maxLife: 0.9,
    });
  }
}

function spawnEmber(worldPos) {
  const mat = new THREE.MeshBasicMaterial({ color: "#fcd34d", transparent: true, opacity: 0.9 });
  const mesh = new THREE.Mesh(particleGeo, mat);
  mesh.scale.setScalar(0.55);
  mesh.position.set(
    worldPos.x + (Math.random() - 0.5) * 0.14,
    worldPos.y + 0.08,
    worldPos.z + (Math.random() - 0.5) * 0.14,
  );
  scene.add(mesh);
  particles.push({
    mesh,
    vel: new THREE.Vector3(
      (Math.random() - 0.5) * 0.22,
      0.85 + Math.random() * 0.55,
      (Math.random() - 0.5) * 0.22,
    ),
    gravity: -0.2,
    life: 0.65 + Math.random() * 0.55,
    maxLife: 1.15,
  });
}

// --- Game State ---
let state = createInitialState(FLOOR_1);
let history = [];
let mode = "step"; // "step" | "shove"
let busy = false;
let knightAnim = { from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, shove: null };

function dirToYaw(dx, dz) {
  return Math.atan2(dx, dz);
}

function syncUnitsFromState(instant = false) {
  const kp = gridToWorld(state.player.x, state.player.z, state.player.h);
  if (instant) {
    knight.root.position.copy(kp);
    knightAnim.from.copy(kp);
    knightAnim.to.copy(kp);
    knightAnim.t = 1;
    knightAnim.shove = null;
  }
  knight.root.rotation.y = dirToYaw(state.player.facing.dx, state.player.facing.dz);

  const liveIds = new Set(state.enemies.map((e) => e.id));
  for (const [id, gm] of goblinMeshes.entries()) {
    if (!liveIds.has(id)) {
      scene.remove(gm.root);
      goblinMeshes.delete(id);
    }
  }

  for (const e of state.enemies) {
    let gm = goblinMeshes.get(e.id);
    const ep = gridToWorld(e.x, e.z, e.h);
    if (!gm) {
      gm = createGoblinMesh(mats);
      gm.anim = { from: ep.clone(), to: ep.clone(), t: 1, attack: null };
      gm.root.position.copy(ep);
      scene.add(gm.root);
      goblinMeshes.set(e.id, gm);
    } else if (instant) {
      gm.root.position.copy(ep);
      gm.anim.from.copy(ep);
      gm.anim.to.copy(ep);
      gm.anim.t = 1;
      gm.anim.attack = null;
    }
    gm.root.rotation.y = dirToYaw(e.facing.dx, e.facing.dz);
    const adj =
      Math.abs(e.x - state.player.x) + Math.abs(e.z - state.player.z) === 1 &&
      Math.abs(e.h - state.player.h) <= 1;
    gm.alertGem.visible = state.status === "playing" && adj;
  }
}

function rebuildHighlights() {
  while (highlights.group.children.length > 0) {
    highlights.group.remove(highlights.group.children[0]);
  }
  if (busy || state.status !== "playing") return;

  const steps = getValidSteps(state);
  const shoves = getValidShoves(state);

  if (mode === "step") {
    for (const s of steps) {
      const p = gridToWorld(s.x, s.z, s.h);
      const frame = highlights.makeTileFrame("#38f8ff", 0.24);
      frame.position.set(p.x, p.y + 0.015, p.z);
      highlights.group.add(frame);
    }
  }

  // Always highlight adjacent shoveable goblins subtly (brighter + 3D knockback arrow in SHOVE mode!)
  for (const sh of shoves) {
    const p = gridToWorld(sh.x, sh.z, sh.enemy.h);
    const col = sh.outcome === "abyss" ? "#facc15" : "#fb923c";
    const frame = highlights.makeTileFrame(col, mode === "shove" ? 0.36 : 0.2);
    frame.position.set(p.x, p.y + 0.018, p.z);
    highlights.group.add(frame);

    if (mode === "shove") {
      const arrow = highlights.makeKnockbackArrow(col);
      arrow.position.set(p.x, p.y + 0.62, p.z);
      arrow.rotation.y = dirToYaw(sh.dx, sh.dz);
      highlights.group.add(arrow);
    }
  }
}

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1650);
}

function updateHud() {
  floorEl.textContent = `FLOOR ${state.floor.id}`;
  const heartSpans = heartsEl.querySelectorAll(".lk-heart");
  heartSpans.forEach((el, idx) => {
    el.classList.toggle("lost", idx >= state.player.hp);
  });

  const left = state.enemies.length;
  goalEl.textContent =
    left > 0
      ? `Claim the Summit Rune · ${left} goblin${left === 1 ? "" : "s"} left`
      : "All goblins cleared! Claim the Summit Rune ★";

  btnStep.classList.toggle("active", mode === "step");
  btnShove.classList.toggle("active", mode === "shove");
  btnUndo.disabled = history.length === 0 || busy || state.status !== "playing";
}

function showOverlay(won) {
  if (won) {
    const perfect = state.enemies.length === 0;
    const prevBest = store.get("bestTurns", null);
    if (prevBest === null || state.turns < prevBest) {
      store.set("bestTurns", state.turns);
    }
    const best = store.get("bestTurns", state.turns);
    ovBadgeEl.className = "lk-badge";
    ovBadgeEl.textContent = perfect ? "★ Perfect Clear" : "Floor Cleared";
    ovTitleEl.textContent = state.floor.name;
    ovSubEl.textContent = `${state.kills} goblin${state.kills === 1 ? "" : "s"} knocked out in ${state.turns} turns (Best: ${best}).`;
    btnReplay.textContent = "Play Floor 1 Again";
  } else {
    ovBadgeEl.className = "lk-badge danger";
    ovBadgeEl.textContent = "Lantern Extinguished";
    ovTitleEl.textContent = "Defeated";
    ovSubEl.textContent =
      "Rotate the tower to scout ledges and shove goblins before they corner you.";
    btnReplay.textContent = "Try Again";
  }
  overlayEl.hidden = false;
}

function resetFloor(resetCamera = false) {
  state = createInitialState(FLOOR_1);
  history = [];
  mode = "step";
  busy = false;
  for (const fu of fallingUnits) scene.remove(fu.mesh.root);
  fallingUnits.length = 0;
  overlayEl.hidden = true;
  if (resetCamera) camState.targetYaw = DEFAULT_YAW;
  syncUnitsFromState(true);
  rebuildHighlights();
  updateHud();
}

function undoTurn() {
  if (busy || !history.length || state.status !== "playing") return;
  const snap = history.pop();
  restoreSnapshot(state, snap);
  mode = "step";
  sfx.rotate();
  syncUnitsFromState(true);
  rebuildHighlights();
  updateHud();
}

// --- Turn Execution ---
function processEvents(events) {
  for (const ev of events) {
    if (ev.type === "player_step") {
      knightAnim.from.copy(gridToWorld(ev.from.x, ev.from.z, ev.from.h));
      knightAnim.to.copy(gridToWorld(ev.to.x, ev.to.z, ev.to.h));
      knightAnim.t = 0;
      sfx.step();
    } else if (ev.type === "player_shove") {
      knightAnim.shove = { dx: ev.dx, dz: ev.dz, t: 0 };
      sfx.shove();
      const hitPos = gridToWorld(ev.at.x + ev.dx * 0.5, ev.at.z + ev.dz * 0.5, ev.at.h);
      hitPos.y += 0.4;
      spawnBurst(hitPos, "#fde047", 14, 2.8);
    } else if (ev.type === "enemy_fall") {
      const gm = goblinMeshes.get(ev.id);
      if (gm) {
        goblinMeshes.delete(ev.id);
        fallingUnits.push({
          mesh: gm,
          vel: new THREE.Vector3(ev.dx * 2.8, 2.3, ev.dz * 2.8),
          spin: new THREE.Vector3(ev.dz * 9 + 4, 5, -ev.dx * 9 - 3),
        });
      }
      const p = gridToWorld(ev.from.x + ev.dx * 0.4, ev.from.z + ev.dz * 0.4, ev.from.h);
      p.y += 0.4;
      spawnBurst(p, "#facc15", 16, 3.0);
      sfx.fall();
      showToast("Shoved into the abyss!");
    } else if (ev.type === "enemy_slam_ko") {
      const p = gridToWorld(ev.at.x, ev.at.z, ev.at.h);
      p.y += 0.45;
      spawnBurst(p, "#fb7185", 16, 2.8);
      showToast("Wall slam KO!");
    } else if (ev.type === "enemy_pushed") {
      const gm = goblinMeshes.get(ev.id);
      if (gm) {
        gm.anim.from.copy(gridToWorld(ev.from.x, ev.from.z, ev.from.h));
        gm.anim.to.copy(gridToWorld(ev.to.x, ev.to.z, ev.to.h));
        gm.anim.t = 0;
      }
      showToast("Knocked back!");
    } else if (ev.type === "enemy_step") {
      const gm = goblinMeshes.get(ev.id);
      if (gm) {
        gm.anim.from.copy(gridToWorld(ev.from.x, ev.from.z, ev.from.h));
        gm.anim.to.copy(gridToWorld(ev.to.x, ev.to.z, ev.to.h));
        gm.anim.t = 0;
      }
    } else if (ev.type === "enemy_attack") {
      const gm = goblinMeshes.get(ev.id);
      if (gm) gm.anim.attack = { dx: ev.dx, dz: ev.dz, t: 0 };
      const p = gridToWorld(state.player.x, state.player.z, state.player.h);
      p.y += 0.45;
      spawnBurst(p, "#f43f5e", 14, 2.5);
      sfx.hit();
      showToast("Goblin struck you!");
    } else if (ev.type === "floor_won") {
      const p = gridToWorld(state.player.x, state.player.z, state.player.h);
      p.y += 0.55;
      spawnBurst(p, "#38f8ff", 24, 3.4);
      spawnBurst(p, "#facc15", 18, 3.0);
      sfx.win();
      setTimeout(() => showOverlay(true), 520);
    } else if (ev.type === "floor_lost") {
      setTimeout(() => showOverlay(false), 420);
    }
  }
}

function handleTileTap(tx, tz) {
  if (busy || state.status !== "playing") return;
  const shoves = getValidShoves(state);
  const steps = getValidSteps(state);
  const shoveMatch = shoves.find((s) => s.x === tx && s.z === tz);
  const stepMatch = steps.find((s) => s.x === tx && s.z === tz);

  let playerEvents = null;
  if (shoveMatch) {
    history.push(cloneSnapshot(state));
    playerEvents = applyShove(state, tx, tz);
  } else if (stepMatch && mode === "step") {
    history.push(cloneSnapshot(state));
    playerEvents = applyStep(state, tx, tz);
  } else if (stepMatch && mode === "shove") {
    // Allow seamless stepping even if user tapped a cyan neighbor
    mode = "step";
    history.push(cloneSnapshot(state));
    playerEvents = applyStep(state, tx, tz);
  }

  if (!playerEvents) return;

  mode = "step";
  busy = true;
  processEvents(playerEvents);
  syncUnitsFromState(false);
  rebuildHighlights();
  updateHud();

  if (state.status !== "playing") {
    busy = false;
    return;
  }

  setTimeout(() => {
    const enemyEvents = applyEnemyTurn(state);
    processEvents(enemyEvents);
    syncUnitsFromState(false);
    setTimeout(() => {
      busy = false;
      rebuildHighlights();
      updateHud();
    }, 220);
  }, 240);
}

// --- Raycasting & One-Thumb Swipe/Tap Input ---
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const drag = { active: false, id: null, sx: 0, sy: 0, lastX: 0, moved: false };

canvas.addEventListener("pointerdown", (e) => {
  if (!overlayEl.hidden) return;
  ensureAudio();
  drag.active = true;
  drag.id = e.pointerId;
  drag.sx = e.clientX;
  drag.sy = e.clientY;
  drag.lastX = e.clientX;
  drag.moved = false;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!drag.active || e.pointerId !== drag.id) return;
  const totalDx = e.clientX - drag.sx;
  const stepDx = e.clientX - drag.lastX;
  drag.lastX = e.clientX;
  if (Math.abs(totalDx) > 12) drag.moved = true;
  if (drag.moved) {
    camState.targetYaw -= stepDx * 0.011;
  }
});

function snapCameraQuarter() {
  const q = Math.PI / 2;
  camState.targetYaw = Math.round((camState.targetYaw - Math.PI / 4) / q) * q + Math.PI / 4;
}

canvas.addEventListener("pointerup", (e) => {
  if (!drag.active || e.pointerId !== drag.id) return;
  drag.active = false;
  if (drag.moved) {
    snapCameraQuarter();
    sfx.rotate();
    return;
  }

  // Tap: raycast goblin meshes first (so tapping a goblin's head/body always works cleanly), then tile slabs
  const rect = canvas.getBoundingClientRect();
  ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);

  for (const e of state.enemies) {
    const gm = goblinMeshes.get(e.id);
    if (gm && raycaster.intersectObject(gm.body, true).length > 0) {
      handleTileTap(e.x, e.z);
      return;
    }
  }

  const hits = raycaster.intersectObjects(diorama.pickables, false);
  if (hits.length > 0) {
    const t = hits[0].object.userData.tile;
    handleTileTap(t.x, t.z);
  }
});

canvas.addEventListener("pointercancel", () => {
  drag.active = false;
});

// UI Button wiring
btnStep.addEventListener("click", () => {
  ensureAudio();
  mode = "step";
  rebuildHighlights();
  updateHud();
});

btnShove.addEventListener("click", () => {
  ensureAudio();
  mode = mode === "shove" ? "step" : "shove";
  if (mode === "shove" && getValidShoves(state).length === 0) {
    showToast("Step beside a goblin to shove!");
  }
  rebuildHighlights();
  updateHud();
});

btnUndo.addEventListener("click", () => {
  ensureAudio();
  undoTurn();
});

btnRotL.addEventListener("click", () => {
  ensureAudio();
  camState.targetYaw -= Math.PI / 2;
  sfx.rotate();
});

btnRotR.addEventListener("click", () => {
  ensureAudio();
  camState.targetYaw += Math.PI / 2;
  sfx.rotate();
});

btnReset.addEventListener("click", () => {
  ensureAudio();
  resetFloor(false);
});

btnReplay.addEventListener("click", () => {
  ensureAudio();
  resetFloor(false);
});

btnMute.addEventListener("click", () => {
  muted = !muted;
  store.set("muted", muted);
  btnMute.textContent = muted ? "🔇 Muted" : "🔊 Sound";
});

// --- Responsive Resize (handles iOS URL bar collapse cleanly) ---
function handleResize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  // Keep entire 5x5x3 diorama framed cleanly between top banner and bottom thumb dock
  camState.dist = camera.aspect < 0.72 ? 11.4 / Math.max(0.45, camera.aspect * 1.15) : 13.0;
}
window.addEventListener("resize", handleResize);
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(handleResize).observe(canvas);
}
handleResize();

// --- Main Animation Loop ---
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const t = now / 1000;

  // Smooth spring camera orbit
  camState.yaw += (camState.targetYaw - camState.yaw) * Math.min(1, dt * 10);
  const horiz = Math.cos(camState.elevation) * camState.dist;
  camera.position.set(
    camTarget.x + Math.sin(camState.yaw) * horiz,
    camTarget.y + Math.sin(camState.elevation) * camState.dist,
    camTarget.z + Math.cos(camState.yaw) * horiz,
  );
  camera.lookAt(camTarget);

  // Subtle starfield drift
  starfield.rotation.y = t * 0.015;

  // Flickering wall torches + rising embers
  for (const th of diorama.torches) {
    const flick =
      0.86 + Math.sin(t * 14 + th.phase) * 0.08 + Math.sin(t * 27 + th.phase * 1.7) * 0.06;
    th.light.intensity = 3.2 * flick;
    th.flameOuter.scale.set(1, flick * 1.08, 1);
    th.flameInner.scale.set(1, flick * 1.12, 1);
    th.sprite.scale.setScalar(0.92 * flick);
    if (Math.random() < dt * 3.8) {
      spawnEmber(th.worldPos);
    }
  }

  // Pulsing carved cyan runes
  for (const r of diorama.runeMaterials) {
    const base = r.isSummit ? 2.0 : 1.15;
    const amp = r.isSummit ? 0.55 : 0.28;
    r.mat.emissiveIntensity = base + Math.sin(t * 3.2) * amp;
  }

  // Knight lantern flicker + idle breathing + parabolic hop + shove lunge
  const kFlick = 0.92 + Math.sin(t * 11.5) * 0.08;
  knight.lanternLight.intensity = 4.0 * kFlick;
  knight.lanternGlow.scale.setScalar(0.72 * kFlick);
  knight.body.position.y = Math.sin(t * 3.2) * 0.025;
  knight.lanternGroup.rotation.z = Math.sin(t * 2.8) * 0.08;

  if (knightAnim.t < 1) {
    knightAnim.t = Math.min(1, knightAnim.t + dt * 5.4);
    const u = knightAnim.t;
    knight.root.position.lerpVectors(knightAnim.from, knightAnim.to, u);
    knight.root.position.y += Math.sin(u * Math.PI) * 0.45;
    const squash = 1 + Math.sin(u * Math.PI) * 0.14;
    knight.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
  } else {
    knight.body.scale.set(1, 1, 1);
  }

  if (knightAnim.shove) {
    knightAnim.shove.t += dt * 6.5;
    const s = Math.sin(Math.min(1, knightAnim.shove.t) * Math.PI);
    const baseP = gridToWorld(state.player.x, state.player.z, state.player.h);
    knight.root.position.set(
      baseP.x + knightAnim.shove.dx * s * 0.36,
      baseP.y,
      baseP.z + knightAnim.shove.dz * s * 0.36,
    );
    knight.shieldGroup.position.z = 0.14 + s * 0.18;
    if (knightAnim.shove.t >= 1) {
      knightAnim.shove = null;
      knight.shieldGroup.position.z = 0.14;
      knight.root.position.copy(baseP);
    }
  }

  // Goblin idle fidgeting, stepping & attack lunges
  for (const [id, gm] of goblinMeshes.entries()) {
    gm.body.position.y = Math.sin(t * 4.2 + id * 1.9) * 0.028;
    if (gm.alertGem.visible) {
      gm.alertGem.rotation.y = t * 3.5;
      gm.alertGem.position.y = 0.86 + Math.sin(t * 6.5) * 0.05;
    }
    if (gm.anim.t < 1) {
      gm.anim.t = Math.min(1, gm.anim.t + dt * 5.6);
      const u = gm.anim.t;
      gm.root.position.lerpVectors(gm.anim.from, gm.anim.to, u);
      gm.root.position.y += Math.sin(u * Math.PI) * 0.35;
    }
    if (gm.anim.attack) {
      gm.anim.attack.t += dt * 7.0;
      const s = Math.sin(Math.min(1, gm.anim.attack.t) * Math.PI);
      const e = state.enemies.find((x) => x.id === id);
      if (e) {
        const bp = gridToWorld(e.x, e.z, e.h);
        gm.root.position.set(
          bp.x + gm.anim.attack.dx * s * 0.32,
          bp.y,
          bp.z + gm.anim.attack.dz * s * 0.32,
        );
      }
      if (gm.anim.attack.t >= 1) gm.anim.attack = null;
    }
  }

  // Falling goblins tumbling into the abyss
  for (let i = fallingUnits.length - 1; i >= 0; i--) {
    const fu = fallingUnits[i];
    fu.mesh.root.position.addScaledVector(fu.vel, dt);
    fu.vel.y -= 11.5 * dt;
    fu.mesh.body.rotation.x += fu.spin.x * dt;
    fu.mesh.body.rotation.y += fu.spin.y * dt;
    fu.mesh.body.rotation.z += fu.spin.z * dt;
    if (fu.mesh.root.position.y < -8) {
      scene.remove(fu.mesh.root);
      fallingUnits.splice(i, 1);
    }
  }

  // Particles (embers & bursts)
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.mesh.position.addScaledVector(p.vel, dt);
    p.vel.y -= p.gravity * dt;
    p.life -= dt;
    p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
    if (p.life <= 0) {
      scene.remove(p.mesh);
      p.mesh.material.dispose();
      particles.splice(i, 1);
    }
  }

  renderer.render(scene, camera);
}

// Boot
resetFloor(true);
requestAnimationFrame(animate);
