import * as THREE from "./vendor/three.module.min.js";
import { createStore } from "../../shared/storage.js";
import {
  CHAPTERS,
  ENEMY_TYPES,
  MUTATIONS,
  KEEP_UPGRADES,
  createDefaultMeta,
  getUpgradeCost,
  buyKeepUpgrade,
} from "./core/content.js";
import { keyOf } from "./core/generator.js";
import {
  createRun,
  getLanternVisionRadius,
  isTileLit,
  getValidSteps,
  getValidShoves,
  getValidBraziers,
  getValidGrapples,
  canCastFlare,
  applyStep,
  applyShove,
  applyGrapple,
  applyLightBrazier,
  applyFlare,
  applyWait,
  applyRewind,
  claimEmberAltar,
  ascendNextFloor,
  serializeRun,
  deserializeRun,
  tileAt,
} from "./core/engine.js";
import { getChapterMaterials } from "./textures.js";
import {
  gridToWorld,
  buildTowerDiorama,
  createKnightMesh,
  createEnemyMesh,
  createBombMesh,
  createHighlightMeshes,
} from "./meshes.js";

const store = createStore("lantern-keep");

// --- DOM refs ---
const canvas = document.getElementById("lk-canvas");
const hudEl = document.getElementById("lk-hud");
const dockEl = document.getElementById("lk-dock");
const floorEl = document.getElementById("lk-floor");
const flamesEl = document.getElementById("lk-flames");
const goalEl = document.getElementById("lk-goal");
const btnAscend = document.getElementById("btn-ascend");
const coachEl = document.getElementById("lk-coach");
const coachTextEl = document.getElementById("lk-coach-text");
const btnCoachSkip = document.getElementById("btn-coach-skip");
const toastEl = document.getElementById("lk-toast");

const btnShove = document.getElementById("btn-shove");
const btnFlare = document.getElementById("btn-flare");
const lblFlare = document.getElementById("lbl-flare");
const btnWait = document.getElementById("btn-wait");
const btnRewind = document.getElementById("btn-rewind");
const lblRewind = document.getElementById("lbl-rewind");
const btnRotL = document.getElementById("btn-rot-l");
const btnRotR = document.getElementById("btn-rot-r");
const btnKeep = document.getElementById("btn-keep");
const btnRelics = document.getElementById("btn-relics");
const btnGuide = document.getElementById("btn-guide");
const btnMute = document.getElementById("btn-mute");

const titleEl = document.getElementById("lk-title");
const metaEmbersEl = document.getElementById("meta-embers");
const metaBestEl = document.getElementById("meta-best");
const metaWinsEl = document.getElementById("meta-wins");
const btnContinue = document.getElementById("btn-continue");
const btnNewRun = document.getElementById("btn-new-run");
const btnOpenHearth = document.getElementById("btn-open-hearth");
const btnTitleGuide = document.getElementById("btn-title-guide");

const hearthEl = document.getElementById("lk-hearth");
const hearthEmbersEl = document.getElementById("hearth-embers");
const hearthListEl = document.getElementById("hearth-list");
const btnCloseHearth = document.getElementById("btn-close-hearth");

const relicDrawerEl = document.getElementById("lk-relic-drawer");
const relicListEl = document.getElementById("relic-list");
const btnCloseRelics = document.getElementById("btn-close-relics");

const guideEl = document.getElementById("lk-guide");
const btnResetHints = document.getElementById("btn-reset-hints");
const btnCloseGuide = document.getElementById("btn-close-guide");

const altarModalEl = document.getElementById("lk-altar-modal");
const altarTitleEl = document.getElementById("altar-title");
const altarDescEl = document.getElementById("altar-desc");
const btnAltarAccept = document.getElementById("btn-altar-accept");
const btnAltarDecline = document.getElementById("btn-altar-decline");

const endEl = document.getElementById("lk-end");
const endBadgeEl = document.getElementById("end-badge");
const endTitleEl = document.getElementById("end-title");
const endSubEl = document.getElementById("end-sub");
const endEmbersEl = document.getElementById("end-embers");
const btnEndHearth = document.getElementById("btn-end-hearth");
const btnEndAgain = document.getElementById("btn-end-again");

// --- Persistent Meta & Save Helpers ---
function loadMeta() {
  const def = createDefaultMeta();
  const saved = store.get("meta", null);
  if (!saved) return def;
  return {
    embers: Number(saved.embers) || 0,
    upgrades: { ...def.upgrades, ...(saved.upgrades || {}) },
    stats: { ...def.stats, ...(saved.stats || {}) },
  };
}

let meta = loadMeta();
function saveMeta() {
  store.set("meta", meta);
}

function saveActiveRun(r) {
  if (!r || r.status !== "playing") {
    store.clear("activeRun");
    return;
  }
  store.set("activeRun", serializeRun(r));
}

function loadActiveRun() {
  const raw = store.get("activeRun", null);
  return raw ? deserializeRun(raw) : null;
}

// --- In-Game Tutorial Coach State ---
let tutorialDone = Boolean(store.get("tutorialDone", false));
const tutSeen = {
  moved: false,
  shoved: false,
  flared: false,
  brazier: false,
  altar: false,
};

// --- Web Audio Synth ---
let audioCtx = null;
let muted = Boolean(store.get("muted", false));
function syncMuteButton() {
  btnMute.textContent = muted ? "🔇" : "🔊";
  btnMute.setAttribute("aria-label", muted ? "Unmute sound" : "Mute sound");
}
syncMuteButton();

function ensureAudio() {
  if (muted) return null;
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

function tone(freq, dur, type = "triangle", vol = 0.12, slideTo = null) {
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
  step: () => tone(215, 0.075, "triangle", 0.11, 310),
  rotate: () => tone(175, 0.08, "sine", 0.06, 235),
  shove: () => tone(165, 0.14, "sawtooth", 0.12, 78),
  fall: () => tone(520, 0.4, "sine", 0.12, 105),
  hit: () => tone(135, 0.16, "square", 0.12, 65),
  brazier: () => {
    tone(330, 0.15, "triangle", 0.12, 520);
    setTimeout(() => tone(520, 0.18, "sine", 0.1, 660), 70);
  },
  flare: () => {
    tone(280, 0.28, "sawtooth", 0.12, 740);
    setTimeout(() => tone(587, 0.25, "triangle", 0.13, 880), 60);
  },
  bomb: () => tone(110, 0.32, "sawtooth", 0.16, 42),
  altar: () => {
    [440, 554.37, 659.25].forEach((f, i) =>
      setTimeout(() => tone(f, 0.2, "triangle", 0.12), i * 65),
    );
  },
  win: () => {
    [392, 523.25, 659.25, 783.99].forEach((f, i) =>
      setTimeout(() => tone(f, 0.24, "triangle", 0.13), i * 80),
    );
  },
};

// --- Three.js Renderer, Scene & Lighting ---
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

const hemiLight = new THREE.HemisphereLight("#7d8ee8", "#2d1f44", 0.86);
scene.add(hemiLight);

const moonLight = new THREE.DirectionalLight("#c8d7ff", 1.2);
moonLight.position.set(-5.5, 11.5, 6.5);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(1024, 1024);
moonLight.shadow.camera.near = 2;
moonLight.shadow.camera.far = 26;
moonLight.shadow.camera.left = -5.8;
moonLight.shadow.camera.right = 5.8;
moonLight.shadow.camera.top = 5.8;
moonLight.shadow.camera.bottom = -5.8;
moonLight.shadow.bias = -0.0012;
moonLight.shadow.normalBias = 0.032;
scene.add(moonLight);

const warmRim = new THREE.DirectionalLight("#ffba73", 0.32);
warmRim.position.set(6.5, 4.2, -5.5);
scene.add(warmRim);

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
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: "#dbeafe", size: 0.12, transparent: true, opacity: 0.65 }),
  );
}
const starfield = createStarfield();
scene.add(starfield);

const highlights = createHighlightMeshes();
scene.add(highlights.group);

// --- Live 3D World State ---
let run = null;
let screenMode = "title"; // "title" | "playing" | "ended"
let shovePreview = false;
let busy = false;
let pendingEmberAltar = null;

let activeMats = getChapterMaterials("watchtower");
let diorama = null;
let knight = createKnightMesh(activeMats);
scene.add(knight.root);

const enemyMeshes = new Map();
const bombMeshes = new Map();
const fallingUnits = [];
const crumblingTiles = [];
const particles = [];

let knightAnim = {
  from: new THREE.Vector3(),
  to: new THREE.Vector3(),
  t: 1,
  shove: null,
  flareT: 1,
};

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
    worldPos.x + (Math.random() - 0.5) * 0.18,
    worldPos.y + 0.08,
    worldPos.z + (Math.random() - 0.5) * 0.18,
  );
  scene.add(mesh);
  particles.push({
    mesh,
    vel: new THREE.Vector3(
      (Math.random() - 0.5) * 0.22,
      0.9 + Math.random() * 0.55,
      (Math.random() - 0.5) * 0.22,
    ),
    gravity: -0.2,
    life: 0.65 + Math.random() * 0.5,
    maxLife: 1.15,
  });
}

function dirToYaw(dx, dz) {
  return Math.atan2(dx, dz);
}

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1750);
}

// --- Chapter Lighting & Diorama Rebuild ---
function applyChapterTheme(chapterId) {
  const ch = CHAPTERS.find((c) => c.id === chapterId) || CHAPTERS[0];
  document.body.classList.remove("chapter-watchtower", "chapter-crypt", "chapter-spire");
  document.body.classList.add(`chapter-${ch.id}`);
  hemiLight.color.set(ch.palette.hemiSky);
  hemiLight.groundColor.set(ch.palette.hemiGround);
  moonLight.color.set(ch.palette.moonColor);
  warmRim.color.set(ch.palette.rimColor);
  activeMats = getChapterMaterials(ch.id);
}

function rebuildFloorScene() {
  if (!run) return;
  applyChapterTheme(run.chapterId);

  if (diorama) scene.remove(diorama.root);
  for (const em of enemyMeshes.values()) scene.remove(em.root);
  enemyMeshes.clear();
  for (const bm of bombMeshes.values()) scene.remove(bm.root);
  bombMeshes.clear();
  for (const fu of fallingUnits) scene.remove(fu.mesh.root);
  fallingUnits.length = 0;
  crumblingTiles.length = 0;

  diorama = buildTowerDiorama(run, activeMats);
  scene.add(diorama.root);

  syncWorldFromRun(true);
  rebuildHighlights();
  updateHud();
}

function syncWorldFromRun(instant = false) {
  if (!run || !diorama) return;

  // Knight
  const kp = gridToWorld(run.player.x, run.player.z, run.player.h);
  if (instant) {
    knight.root.position.copy(kp);
    knightAnim.from.copy(kp);
    knightAnim.to.copy(kp);
    knightAnim.t = 1;
    knightAnim.shove = null;
  }
  knight.root.rotation.y = dirToYaw(run.player.facing.dx, run.player.facing.dz);

  // Braziers
  for (const b of run.braziers) {
    const bm = diorama.brazierMeshes.get(b.id);
    if (bm) bm.flameGroup.visible = Boolean(b.lit);
  }

  // Altars (respect Fog of War + Altar Beacon Keep upgrade!)
  for (const a of run.altars) {
    const am = diorama.altarMeshes.get(a.id);
    if (!am) continue;
    if (a.claimed) {
      am.root.visible = false;
      continue;
    }
    const lit = isTileLit(run, a.x, a.z);
    am.root.visible = lit || run.modifiers.altarSight;
    am.crystal.visible = lit;
    am.glow.visible = lit;
    am.beacon.visible = !lit && run.modifiers.altarSight;
  }

  // Enemies (hidden in True Fog of War until their tile is lit!)
  const liveEnemyIds = new Set(run.enemies.map((e) => e.id));
  for (const [id, em] of enemyMeshes.entries()) {
    if (!liveEnemyIds.has(id)) {
      scene.remove(em.root);
      enemyMeshes.delete(id);
    }
  }

  for (const e of run.enemies) {
    let em = enemyMeshes.get(e.id);
    const ep = gridToWorld(e.x, e.z, e.h);
    if (!em) {
      em = createEnemyMesh(e.kind, e.maxHp, activeMats);
      em.anim = { from: ep.clone(), to: ep.clone(), t: 1, attack: null };
      em.root.position.copy(ep);
      scene.add(em.root);
      enemyMeshes.set(e.id, em);
    } else if (instant) {
      em.root.position.copy(ep);
      em.anim.from.copy(ep);
      em.anim.to.copy(ep);
      em.anim.t = 1;
      em.anim.attack = null;
    }
    em.root.rotation.y = dirToYaw(e.facing.dx, e.facing.dz);
    const visible = screenMode === "title" || isTileLit(run, e.x, e.z);
    em.root.visible = visible;
    em.alertGem.visible = visible && Boolean(e.intent) && e.stunTurns <= 0;
    em.stunHalo.visible = visible && e.stunTurns > 0;
    if (em.hpBar) {
      em.hpBar.pips.forEach((pip, idx) => {
        pip.visible = idx < e.hp;
      });
    }
  }

  // Live Ember Bombs
  const liveBombIds = new Set(run.bombs.map((b) => b.id));
  for (const [id, bm] of bombMeshes.entries()) {
    if (!liveBombIds.has(id)) {
      scene.remove(bm.root);
      bombMeshes.delete(id);
    }
  }
  for (const b of run.bombs) {
    let bm = bombMeshes.get(b.id);
    const bp = gridToWorld(b.x, b.z, b.h);
    if (!bm) {
      bm = createBombMesh(activeMats);
      bm.anim = { from: bp.clone(), to: bp.clone(), t: 1 };
      bm.root.position.copy(bp);
      scene.add(bm.root);
      bombMeshes.set(b.id, bm);
    } else if (instant) {
      bm.root.position.copy(bp);
      bm.anim.from.copy(bp);
      bm.anim.to.copy(bp);
      bm.anim.t = 1;
    }
    bm.root.visible = isTileLit(run, b.x, b.z);
  }
}

function rebuildHighlights() {
  while (highlights.group.children.length > 0) {
    highlights.group.remove(highlights.group.children[0]);
  }
  if (!run || screenMode !== "playing" || busy || run.status !== "playing") return;

  // 1. Crimson 1-Turn Telegraphs (for all illuminated enemies & live bombs!)
  const dangerSeen = new Set();
  const markDanger = (x, z) => {
    const t = tileAt(run, x, z);
    if (!t) return;
    const k = keyOf(x, z);
    if (dangerSeen.has(k)) return;
    dangerSeen.add(k);
    const p = gridToWorld(x, z, t.h);
    const frame = highlights.makeTileFrame("#ff3b5c", 0.34);
    frame.position.set(p.x, p.y + 0.024, p.z);
    highlights.group.add(frame);
  };

  for (const e of run.enemies) {
    if (!e.intent || e.stunTurns > 0) continue;
    if (!isTileLit(run, e.x, e.z)) continue;
    const it = e.intent;
    if (it.target) markDanger(it.target.x, it.target.z);
    if (it.targets) for (const c of it.targets) markDanger(c.x, c.z);
    if (it.path && it.path.length > 0) {
      for (const c of it.path) markDanger(c.x, c.z);
      const fromW = gridToWorld(e.x, e.z, e.h).add(new THREE.Vector3(0, 0.45, 0));
      const last = it.path[it.path.length - 1];
      const toW = gridToWorld(last.x, last.z, last.h ?? e.h).add(new THREE.Vector3(0, 0.45, 0));
      highlights.group.add(
        highlights.makeTelegraphBeam(
          fromW,
          toW,
          it.kind === "shadow_lance" ? "#c084fc" : "#ff3b5c",
        ),
      );
    }
  }

  for (const b of run.bombs) {
    if (!isTileLit(run, b.x, b.z)) continue;
    for (const [dx, dz] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      markDanger(b.x + dx, b.z + dz);
    }
  }

  // Wildfire burning tiles
  for (const ft of run.fireTiles) {
    const t = tileAt(run, ft.x, ft.z);
    if (!t) continue;
    const p = gridToWorld(ft.x, ft.z, t.h);
    const frame = highlights.makeTileFrame("#fb923c", 0.38);
    frame.position.set(p.x, p.y + 0.02, p.z);
    highlights.group.add(frame);
  }

  // 2. Player Valid Steps (luminous cyan!)
  if (!shovePreview) {
    for (const s of getValidSteps(run)) {
      const p = gridToWorld(s.x, s.z, s.h);
      const frame = highlights.makeTileFrame("#38f8ff", 0.22);
      frame.position.set(p.x, p.y + 0.015, p.z);
      highlights.group.add(frame);
    }
  }

  // 3. Adjacent Unlit Braziers (warm gold interact ring!)
  for (const br of getValidBraziers(run)) {
    const p = gridToWorld(br.x, br.z, br.h);
    const frame = highlights.makeTileFrame("#fde047", 0.32);
    frame.position.set(p.x, p.y + 0.02, p.z);
    highlights.group.add(frame);
  }

  // 4. Adjacent Shoves (gold/amber ring + 3D knockback direction arrow!)
  for (const sh of getValidShoves(run)) {
    const h = sh.enemy ? sh.enemy.h : sh.bomb.h;
    const p = gridToWorld(sh.x, sh.z, h);
    const col =
      sh.outcome === "immune" ? "#94a3b8" : sh.outcome === "abyss" ? "#facc15" : "#fb923c";
    const frame = highlights.makeTileFrame(col, shovePreview ? 0.38 : 0.24);
    frame.position.set(p.x, p.y + 0.022, p.z);
    highlights.group.add(frame);

    if (shovePreview || sh.outcome === "abyss" || sh.bomb) {
      const arrow = highlights.makeKnockbackArrow(col);
      arrow.position.set(p.x, p.y + 0.65, p.z);
      arrow.rotation.y = dirToYaw(sh.dx, sh.dz);
      highlights.group.add(arrow);
    }
  }

  // 5. Hooked Gauntlet Grapples (range 2 violet pull arrows!)
  for (const g of getValidGrapples(run)) {
    const h = g.enemy ? g.enemy.h : g.bomb.h;
    const p = gridToWorld(g.x, g.z, h);
    const frame = highlights.makeTileFrame("#c084fc", 0.28);
    frame.position.set(p.x, p.y + 0.022, p.z);
    highlights.group.add(frame);
    const arrow = highlights.makeKnockbackArrow("#c084fc");
    arrow.position.set(p.x, p.y + 0.65, p.z);
    arrow.rotation.y = dirToYaw(g.pullDx, g.pullDz);
    highlights.group.add(arrow);
  }
}

// --- HUD & Screen Management ---
function updateTitleScreen() {
  metaEmbersEl.textContent = String(meta.embers);
  metaBestEl.textContent = meta.stats.bestFloor > 0 ? `F${meta.stats.bestFloor}` : "—";
  metaWinsEl.textContent = String(meta.stats.wins);

  const saved = loadActiveRun();
  if (saved && saved.status === "playing") {
    btnContinue.hidden = false;
    btnContinue.textContent = `Continue Climb (Floor ${saved.floorNum} · ${saved.chapterName})`;
  } else {
    btnContinue.hidden = true;
  }
}

function updateHud() {
  if (!run) return;
  floorEl.textContent = `F${run.floorNum}/${run.totalFloors} · ${run.chapterName}`;

  // Flame-as-Life pips
  flamesEl.innerHTML = "";
  for (let i = 0; i < run.player.maxFlame; i++) {
    const sp = document.createElement("span");
    sp.className = `lk-flame-pip${i >= run.player.flame ? " dim" : ""}`;
    sp.textContent = "🔥";
    flamesEl.appendChild(sp);
  }

  // Objective readout
  if (run.objectiveComplete) {
    goalEl.textContent =
      run.floorNum < run.totalFloors
        ? "Floor Cleared! Grab any Shrine or Ascend"
        : "Crown Claimed!";
  } else if (run.objective === "clear") {
    goalEl.textContent = `Clear Keep · ${run.enemies.length} foe${run.enemies.length === 1 ? "" : "s"} left`;
  } else if (run.objective === "braziers") {
    const litC = run.braziers.filter((b) => b.lit).length;
    goalEl.textContent = `Light Braziers · ${litC}/${run.braziers.length} lit`;
  } else if (run.objective === "escape") {
    goalEl.textContent = "Escape to the Summit Rune (or clear for Embers)";
  } else if (run.objective === "boss") {
    const boss = run.enemies.find((e) => ENEMY_TYPES[e.kind].isBoss);
    goalEl.textContent = boss
      ? `${ENEMY_TYPES[boss.kind].name} · HP ${boss.hp}/${boss.maxHp}`
      : "Boss Defeated!";
  }

  // Ascend button
  if (run.objectiveComplete && run.status === "playing" && run.floorNum < run.totalFloors) {
    btnAscend.hidden = false;
    btnAscend.textContent =
      run.objective === "boss"
        ? `Chapter Gate (+1 🔥) → Floor ${run.floorNum + 1}`
        : `Ascend to Floor ${run.floorNum + 1} →`;
  } else {
    btnAscend.hidden = true;
  }

  // Tactical buttons
  btnShove.classList.toggle("active", shovePreview);

  const flareReady = canCastFlare(run);
  btnFlare.classList.toggle("ready", flareReady);
  btnFlare.disabled = !flareReady || busy;
  lblFlare.textContent = flareReady
    ? "FLARE!"
    : `FLARE ${run.player.flareCharge}/${run.player.flareMaxCharge}`;

  btnRewind.disabled = busy || run.rewindsLeft <= 0 || run.undoStack.length === 0;
  lblRewind.textContent = `${run.rewindsLeft}`;
  btnRelics.textContent = `💎 ${run.mutations.length}`;
  updateTutorialCoach();
}

function isPlayerInDanger(r) {
  const px = r.player.x;
  const pz = r.player.z;
  for (const e of r.enemies) {
    if (!e.intent || e.stunTurns > 0) continue;
    const it = e.intent;
    if (it.target && it.target.x === px && it.target.z === pz) return true;
    if (it.targets?.some((c) => c.x === px && c.z === pz)) return true;
    if (it.path?.some((c) => c.x === px && c.z === pz)) return true;
  }
  for (const b of r.bombs) {
    if (Math.abs(b.x - px) + Math.abs(b.z - pz) <= 1) return true;
  }
  return false;
}

function updateTutorialCoach() {
  if (!run || screenMode !== "playing" || run.status !== "playing" || tutorialDone) {
    coachEl.hidden = true;
    return;
  }

  let msg = "";
  if (run.objectiveComplete) {
    msg = "✨ Floor cleared! Grab any glowing Altar crystal or tap Ascend → above.";
  } else if (isPlayerInDanger(run)) {
    msg =
      "⚠️ Red tile = foe strikes next turn! Tap a cyan tile to sidestep, or tap the foe to SHOVE them.";
  } else if (getValidBraziers(run).length > 0 && !tutSeen.brazier) {
    msg = "🔥 Tap the adjacent Brazier to light it — restores +1 🔥 Flame & widens your vision!";
  } else if (getValidShoves(run).length > 0 && !tutSeen.shoved) {
    msg = "🛡️ Tap the adjacent foe to SHOVE them off cliffs (instant KO!) or into walls.";
  } else if (run.totalTurns === 0 && run.floorNum === 1 && !tutSeen.moved) {
    msg = "👆 Tap a glowing cyan tile to STEP — swipe left/right anywhere to spin the 3D tower.";
  } else if (canCastFlare(run) && !tutSeen.flared && run.totalTurns >= 1) {
    msg = "☀️ Tap FLARE below to light the whole tower, ignite nearby Braziers & push foes back!";
  } else if (run.objective === "braziers") {
    msg = "🔥 Floor 2 Goal: Light every Brazier! Tap ↩ Rewind if a move goes wrong.";
  } else if (run.altars?.some((a) => !a.claimed) && !tutSeen.altar) {
    msg = "💎 Flame is HP & vision! Step onto glowing 3D Altar crystals for run-long mutations.";
  } else {
    msg = "🏮 Lure foes near cliffs to SHOVE them off, or tap ↩ to rewind 1 turn per floor.";
  }

  coachTextEl.textContent = msg;
  coachEl.hidden = false;
}

function renderHearthUpgrades() {
  hearthEmbersEl.textContent = String(meta.embers);
  hearthListEl.innerHTML = "";
  for (const upg of KEEP_UPGRADES) {
    const rank = meta.upgrades[upg.id] ?? 0;
    const cost = getUpgradeCost(meta, upg.id);
    const row = document.createElement("div");
    row.className = "lk-upg-row";

    const info = document.createElement("div");
    info.className = "lk-upg-info";
    info.innerHTML = `<div class="lk-upg-name">${upg.icon} ${upg.name}<span class="lk-upg-rank">${rank}/${upg.maxRank}</span></div><div class="lk-upg-desc">${upg.desc}</div>`;

    const btn = document.createElement("button");
    btn.className = "lk-buy-btn";
    btn.type = "button";
    if (cost === null) {
      btn.textContent = "MAX";
      btn.disabled = true;
    } else {
      btn.textContent = `✨ ${cost}`;
      btn.disabled = meta.embers < cost;
      btn.addEventListener("click", () => {
        ensureAudio();
        if (buyKeepUpgrade(meta, upg.id)) {
          saveMeta();
          sfx.altar();
          renderHearthUpgrades();
          updateTitleScreen();
        }
      });
    }

    row.appendChild(info);
    row.appendChild(btn);
    hearthListEl.appendChild(row);
  }
}

function renderRelicDrawer() {
  relicListEl.innerHTML = "";
  if (!run || run.mutations.length === 0) {
    const empty = document.createElement("div");
    empty.className = "lk-upg-row";
    empty.innerHTML = `<div class="lk-upg-info"><div class="lk-upg-name">No mutations yet</div><div class="lk-upg-desc">Spin the tower to spot glowing 3D Altars perched on risky ledges.</div></div>`;
    relicListEl.appendChild(empty);
    return;
  }
  for (const id of run.mutations) {
    const m = MUTATIONS[id];
    if (!m) continue;
    const row = document.createElement("div");
    row.className = "lk-upg-row";
    row.innerHTML = `<div class="lk-upg-info"><div class="lk-upg-name">${m.icon} ${m.name}</div><div class="lk-upg-desc">${m.desc}</div></div>`;
    relicListEl.appendChild(row);
  }
}

function openEndScreen(won) {
  if (screenMode === "ended") return;
  screenMode = "ended";
  busy = false;
  pendingEmberAltar = null;
  hudEl.hidden = true;
  dockEl.hidden = true;
  coachEl.hidden = true;
  altarModalEl.hidden = true;
  relicDrawerEl.hidden = true;
  guideEl.hidden = true;
  saveActiveRun(null);

  // Harvest Keep Embers & update lifetime stats
  meta.embers += run.embersEarned;
  meta.stats.runs += 1;
  if (won) meta.stats.wins += 1;
  meta.stats.bestFloor = Math.max(meta.stats.bestFloor, run.floorNum);
  meta.stats.totalKills += run.totalKills;
  meta.stats.cliffKills += run.cliffKills;
  saveMeta();
  updateTitleScreen();

  endBadgeEl.className = won ? "lk-badge" : "lk-badge danger";
  endBadgeEl.textContent = won ? "★ Crown Spire Conquered" : "Lantern Extinguished";
  endTitleEl.textContent = won ? "Victory!" : `Fell on Floor ${run.floorNum}`;
  endSubEl.textContent = `${run.totalKills} foes defeated (${run.cliffKills} cliff KOs) · ${run.mutations.length} mutations · ${run.totalTurns} turns`;
  endEmbersEl.textContent = `+${run.embersEarned} ✨ Keep Embers Harvested`;
  endEl.hidden = false;
}

function enterPlayingMode(activeRun) {
  run = activeRun;
  screenMode = "playing";
  shovePreview = false;
  busy = false;
  pendingEmberAltar = null;
  titleEl.hidden = true;
  hearthEl.hidden = true;
  endEl.hidden = true;
  altarModalEl.hidden = true;
  relicDrawerEl.hidden = true;
  guideEl.hidden = true;
  hudEl.hidden = false;
  dockEl.hidden = false;
  camState.targetYaw = DEFAULT_YAW;
  saveActiveRun(run);
  rebuildFloorScene();
}

function enterTitleMode() {
  screenMode = "title";
  hudEl.hidden = true;
  dockEl.hidden = true;
  coachEl.hidden = true;
  endEl.hidden = true;
  relicDrawerEl.hidden = true;
  altarModalEl.hidden = true;
  guideEl.hidden = true;
  titleEl.hidden = false;
  updateTitleScreen();
  // Keep a live 3D watchtower slowly rotating in the background behind the title screen!
  if (!run) {
    run = createRun("title-preview", meta);
    rebuildFloorScene();
  }
}

// --- Event Animations & Turn Feedback ---
function processEvents(events) {
  for (const ev of events) {
    if (ev.type === "player_step") {
      tutSeen.moved = true;
      knightAnim.from.copy(gridToWorld(ev.from.x, ev.from.z, ev.from.h));
      knightAnim.to.copy(gridToWorld(ev.to.x, ev.to.z, ev.to.h));
      knightAnim.t = 0;
      sfx.step();
    } else if (ev.type === "player_shove") {
      tutSeen.shoved = true;
      knightAnim.shove = { dx: ev.dx, dz: ev.dz, t: 0 };
      sfx.shove();
      const hp = gridToWorld(ev.at.x + ev.dx * 0.5, ev.at.z + ev.dz * 0.5, ev.at.h);
      hp.y += 0.4;
      spawnBurst(hp, "#fde047", 14, 2.8);
    } else if (ev.type === "player_grapple") {
      tutSeen.shoved = true;
      sfx.shove();
      const hp = gridToWorld(ev.to.x, ev.to.z, run.player.h);
      hp.y += 0.45;
      spawnBurst(hp, "#c084fc", 12, 2.4);
      showToast("Hooked!");
    } else if (ev.type === "player_flare") {
      tutSeen.flared = true;
      knightAnim.flareT = 0;
      sfx.flare();
      const p = gridToWorld(ev.at.x, ev.at.z, ev.at.h);
      p.y += 0.45;
      spawnBurst(p, "#fde047", 24, 3.8);
      showToast("Lantern Flare!");
    } else if (ev.type === "brazier_lit") {
      tutSeen.brazier = true;
      sfx.brazier();
      const p = gridToWorld(ev.x, ev.z, ev.h);
      p.y += 0.65;
      spawnBurst(p, "#ff9838", 16, 2.6);
      showToast("Brazier Lit! (+1 🔥)");
    } else if (ev.type === "brazier_snuffed") {
      showToast("Hollow Lantern snuffed a Brazier!");
    } else if (ev.type === "altar_claimed") {
      tutSeen.altar = true;
      sfx.altar();
      const p = gridToWorld(ev.altar.x, ev.altar.z, ev.altar.h);
      p.y += 0.55;
      spawnBurst(p, ev.altar.kind === "ember" ? "#fb923c" : "#38f8ff", 18, 2.8);
      showToast(`${ev.mutation.icon} Claimed ${ev.mutation.name}!`);
    } else if (ev.type === "ember_altar_prompt") {
      pendingEmberAltar = ev;
    } else if (ev.type === "tile_crumble") {
      const tv = diorama?.tileVisuals.get(keyOf(ev.x, ev.z));
      if (tv && !tv.crumbled) {
        tv.crumbled = true;
        crumblingTiles.push({ group: tv.group, vy: -0.5 });
        if (tv.hitMesh) {
          const idx = diorama.pickables.indexOf(tv.hitMesh);
          if (idx >= 0) diorama.pickables.splice(idx, 1);
        }
      }
    } else if (ev.type === "enemy_fall") {
      const em = enemyMeshes.get(ev.id);
      if (em) {
        enemyMeshes.delete(ev.id);
        fallingUnits.push({
          mesh: em,
          vel: new THREE.Vector3(ev.dx * 2.8, 2.3, ev.dz * 2.8),
          spin: new THREE.Vector3(ev.dz * 9 + 4, 5, -ev.dx * 9 - 3),
        });
      }
      const p = gridToWorld(ev.from.x + ev.dx * 0.4, ev.from.z + ev.dz * 0.4, ev.from.h);
      p.y += 0.4;
      spawnBurst(p, "#facc15", 16, 3.0);
      sfx.fall();
      showToast("Shoved into the abyss!");
    } else if (ev.type === "bomb_fall") {
      const bm = bombMeshes.get(ev.id);
      if (bm) {
        bombMeshes.delete(ev.id);
        fallingUnits.push({
          mesh: { root: bm.root, body: bm.sphere },
          vel: new THREE.Vector3(ev.dx * 2.8, 2.2, ev.dz * 2.8),
          spin: new THREE.Vector3(7, 4, 5),
        });
      }
      sfx.fall();
      showToast("Bomb kicked off the ledge!");
    } else if (ev.type === "bomb_explode") {
      sfx.bomb();
      const p = gridToWorld(ev.at.x, ev.at.z, ev.at.h);
      p.y += 0.4;
      spawnBurst(p, "#ff6a1a", 26, 4.0);
      spawnBurst(p, "#fde047", 14, 3.0);
    } else if (ev.type === "enemy_resisted") {
      sfx.hit();
      showToast("Cinder Golem resists! Stun with Flare or Bomb!");
    } else if (ev.type === "enemy_stunned") {
      showToast("Cinder Golem cracked & stunned!");
    } else if (ev.type === "friendly_fire_ko") {
      showToast("Friendly Fire KO!");
    } else if (ev.type === "enemy_damaged" && ev.source === "wall_slam") {
      const p = gridToWorld(ev.at.x, ev.at.z, ev.at.h);
      p.y += 0.45;
      spawnBurst(p, "#fb7185", 12, 2.6);
      showToast("Wall Slam!");
    } else if (ev.type === "enemy_damaged" && ev.source === "ledge_drop") {
      showToast("Tumbled off ledge!");
    } else if (
      ev.type === "enemy_pushed" ||
      ev.type === "enemy_step" ||
      ev.type === "boss_recover"
    ) {
      const em = enemyMeshes.get(ev.id);
      if (em) {
        em.anim.from.copy(gridToWorld(ev.from.x, ev.from.z, ev.from.h));
        em.anim.to.copy(gridToWorld(ev.to.x, ev.to.z, ev.to.h));
        em.anim.t = 0;
      }
    } else if (ev.type === "bomb_pushed") {
      const bm = bombMeshes.get(ev.id);
      if (bm) {
        bm.anim.from.copy(gridToWorld(ev.from.x, ev.from.z, ev.from.h));
        bm.anim.to.copy(gridToWorld(ev.to.x, ev.to.z, ev.to.h));
        bm.anim.t = 0;
      }
    } else if (ev.type === "enemy_attack") {
      const em = enemyMeshes.get(ev.id);
      if (em) em.anim.attack = { dx: ev.dx, dz: ev.dz, t: 0 };
    } else if (ev.type === "player_damaged") {
      sfx.hit();
      const p = gridToWorld(ev.at.x, ev.at.z, ev.at.h);
      p.y += 0.45;
      spawnBurst(p, "#f43f5e", 16, 2.6);
      showToast(`Flame dimmed! (${ev.flame} 🔥 left)`);
    } else if (ev.type === "flame_restored") {
      sfx.brazier();
      showToast("Soul Wick rekindled +1 🔥!");
    } else if (ev.type === "objective_complete") {
      sfx.win();
      if (ev.immediate) {
        setTimeout(() => {
          ascendNextFloor(run);
          if (run.floorNum >= 3 && !tutorialDone) {
            tutorialDone = true;
            store.set("tutorialDone", true);
          }
          saveActiveRun(run);
          rebuildFloorScene();
          showToast(`Floor ${run.floorNum}: ${run.floorName}`);
        }, 420);
      } else {
        showToast("Floor Cleared! Tap Ascend →");
      }
    } else if (ev.type === "run_victory") {
      sfx.win();
      setTimeout(() => openEndScreen(true), 600);
    } else if (ev.type === "run_lost") {
      setTimeout(() => openEndScreen(false), 520);
    }
  }
}

function executeAction(events) {
  if (!events) return;
  shovePreview = false;
  busy = true;
  pendingEmberAltar = null;
  processEvents(events);
  syncWorldFromRun(false);
  saveActiveRun(run);
  rebuildHighlights();
  updateHud();

  setTimeout(() => {
    busy = false;
    if (run.status === "playing") {
      rebuildHighlights();
      updateHud();
      if (pendingEmberAltar && run.player.flame > pendingEmberAltar.altar.flameCost) {
        const { altar, mutation } = pendingEmberAltar;
        altarTitleEl.textContent = `${mutation.icon} ${mutation.name}`;
        altarDescEl.textContent = mutation.desc;
        btnAltarAccept.textContent = `Offer ${altar.flameCost} 🔥 Flame (dims lantern)`;
        altarModalEl.hidden = false;
      }
    }
  }, 240);
}

function handleBoardTap(tx, tz) {
  if (screenMode !== "playing" || busy || !run || run.status !== "playing") return;

  // 1. Adjacent unlit Brazier
  if (getValidBraziers(run).some((b) => b.x === tx && b.z === tz)) {
    executeAction(applyLightBrazier(run, tx, tz));
    return;
  }

  // 2. Adjacent Shove (enemy or bomb)
  if (getValidShoves(run).some((s) => s.x === tx && s.z === tz)) {
    executeAction(applyShove(run, tx, tz));
    return;
  }

  // 3. Range-2 Grapple (if Hooked Gauntlet equipped)
  if (getValidGrapples(run).some((g) => g.x === tx && g.z === tz)) {
    executeAction(applyGrapple(run, tx, tz));
    return;
  }

  // 4. Step onto adjacent walkable tile
  if (getValidSteps(run).some((s) => s.x === tx && s.z === tz)) {
    executeAction(applyStep(run, tx, tz));
  }
}

// --- Raycasting & One-Thumb Touch Input ---
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const drag = { active: false, id: null, sx: 0, lastX: 0, moved: false };

canvas.addEventListener("pointerdown", (e) => {
  if (
    screenMode !== "playing" ||
    !altarModalEl.hidden ||
    !relicDrawerEl.hidden ||
    !guideEl.hidden
  ) {
    return;
  }
  ensureAudio();
  drag.active = true;
  drag.id = e.pointerId;
  drag.sx = e.clientX;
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
  if (drag.moved) camState.targetYaw -= stepDx * 0.011;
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

  if (!run || !diorama) return;
  const rect = canvas.getBoundingClientRect();
  ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);

  // Priority 1: Visible Enemies (tapping head/body always works cleanly!)
  for (const en of run.enemies) {
    const em = enemyMeshes.get(en.id);
    if (em && em.root.visible && raycaster.intersectObject(em.body, true).length > 0) {
      handleBoardTap(en.x, en.z);
      return;
    }
  }
  // Priority 2: Visible Live Bombs
  for (const b of run.bombs) {
    const bm = bombMeshes.get(b.id);
    if (bm && bm.root.visible && raycaster.intersectObject(bm.root, true).length > 0) {
      handleBoardTap(b.x, b.z);
      return;
    }
  }
  // Priority 3: Braziers
  for (const br of run.braziers) {
    const bm = diorama.brazierMeshes.get(br.id);
    if (bm && raycaster.intersectObject(bm.root, true).length > 0) {
      handleBoardTap(br.x, br.z);
      return;
    }
  }
  // Priority 4: Walkable Tile Slabs
  const hits = raycaster.intersectObjects(diorama.pickables, false);
  if (hits.length > 0) {
    const t = hits[0].object.userData.tile;
    handleBoardTap(t.x, t.z);
  }
});

canvas.addEventListener("pointercancel", () => {
  drag.active = false;
});

// --- Button Wiring ---
btnContinue.addEventListener("click", () => {
  ensureAudio();
  const saved = loadActiveRun();
  if (saved) enterPlayingMode(saved);
});

btnNewRun.addEventListener("click", () => {
  ensureAudio();
  const seed = `climb-${Date.now().toString(36)}`;
  enterPlayingMode(createRun(seed, meta));
});

btnOpenHearth.addEventListener("click", () => {
  ensureAudio();
  renderHearthUpgrades();
  hearthEl.hidden = false;
});

btnCloseHearth.addEventListener("click", () => {
  hearthEl.hidden = true;
});

btnCoachSkip.addEventListener("click", () => {
  ensureAudio();
  tutorialDone = true;
  store.set("tutorialDone", true);
  coachEl.hidden = true;
});

function openGuideModal() {
  ensureAudio();
  btnResetHints.hidden = !tutorialDone;
  guideEl.hidden = false;
}

btnGuide.addEventListener("click", openGuideModal);
btnTitleGuide.addEventListener("click", openGuideModal);

btnCloseGuide.addEventListener("click", () => {
  guideEl.hidden = true;
});

btnResetHints.addEventListener("click", () => {
  ensureAudio();
  tutorialDone = false;
  store.set("tutorialDone", false);
  tutSeen.moved = false;
  tutSeen.shoved = false;
  tutSeen.flared = false;
  tutSeen.brazier = false;
  tutSeen.altar = false;
  guideEl.hidden = true;
  updateTutorialCoach();
  showToast("In-game hints enabled!");
});

btnShove.addEventListener("click", () => {
  ensureAudio();
  shovePreview = !shovePreview;
  if (shovePreview && getValidShoves(run).length === 0) {
    showToast("Step beside a foe or bomb to shove!");
  }
  rebuildHighlights();
  updateHud();
});

btnFlare.addEventListener("click", () => {
  ensureAudio();
  if (canCastFlare(run)) executeAction(applyFlare(run));
});

btnWait.addEventListener("click", () => {
  ensureAudio();
  if (!busy && run?.status === "playing") executeAction(applyWait(run));
});

btnRewind.addEventListener("click", () => {
  ensureAudio();
  if (busy || !run) return;
  const ev = applyRewind(run);
  if (ev) {
    sfx.rotate();
    saveActiveRun(run);
    rebuildFloorScene();
    showToast("Time Wick rewound!");
  }
});

btnAscend.addEventListener("click", () => {
  ensureAudio();
  if (!run || !run.objectiveComplete) return;
  ascendNextFloor(run);
  if (run.floorNum >= 3 && !tutorialDone) {
    tutorialDone = true;
    store.set("tutorialDone", true);
  }
  saveActiveRun(run);
  sfx.win();
  rebuildFloorScene();
  showToast(`Floor ${run.floorNum}: ${run.floorName}`);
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

btnKeep.addEventListener("click", () => {
  ensureAudio();
  if (run && run.status === "playing") saveActiveRun(run);
  enterTitleMode();
});

btnRelics.addEventListener("click", () => {
  ensureAudio();
  renderRelicDrawer();
  relicDrawerEl.hidden = false;
});

btnCloseRelics.addEventListener("click", () => {
  relicDrawerEl.hidden = true;
});

btnAltarAccept.addEventListener("click", () => {
  ensureAudio();
  altarModalEl.hidden = true;
  if (pendingEmberAltar) {
    const ev = claimEmberAltar(run, pendingEmberAltar.altar.id);
    pendingEmberAltar = null;
    if (ev) {
      processEvents(ev);
      syncWorldFromRun(false);
      saveActiveRun(run);
      updateHud();
    }
  }
});

btnAltarDecline.addEventListener("click", () => {
  altarModalEl.hidden = true;
  pendingEmberAltar = null;
});

btnEndHearth.addEventListener("click", () => {
  ensureAudio();
  endEl.hidden = true;
  enterTitleMode();
  renderHearthUpgrades();
  hearthEl.hidden = false;
});

btnEndAgain.addEventListener("click", () => {
  ensureAudio();
  const seed = `climb-${Date.now().toString(36)}`;
  enterPlayingMode(createRun(seed, meta));
});

btnMute.addEventListener("click", () => {
  muted = !muted;
  store.set("muted", muted);
  syncMuteButton();
});

// --- Responsive Resize ---
function handleResize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camState.dist = camera.aspect < 0.72 ? 11.4 / Math.max(0.45, camera.aspect * 1.15) : 13.0;
}
window.addEventListener("resize", handleResize);
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(handleResize).observe(canvas);
}
handleResize();

// --- Main Animation Loop ---
const shadowTint = new THREE.Color("#2b325c");
let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const t = now / 1000;

  // Camera orbit (gentle showcase spin on Title Screen, spring snap in gameplay!)
  if (screenMode === "title") {
    camState.targetYaw += dt * 0.22;
  }
  camState.yaw += (camState.targetYaw - camState.yaw) * Math.min(1, dt * 10);
  const horiz = Math.cos(camState.elevation) * camState.dist;
  camera.position.set(
    camTarget.x + Math.sin(camState.yaw) * horiz,
    camTarget.y + Math.sin(camState.elevation) * camState.dist,
    camTarget.z + Math.cos(camState.yaw) * horiz,
  );
  camera.lookAt(camTarget);

  starfield.rotation.y = t * 0.015;

  if (run && diorama) {
    // Smooth True Fog of War per-tile lighting interpolation!
    const litSet = new Set(run.litKeys);
    for (const [k, tv] of diorama.tileVisuals.entries()) {
      const target = screenMode === "title" || litSet.has(k) ? 1.0 : 0.28;
      tv.litAmount += (target - tv.litAmount) * Math.min(1, dt * 8);
      for (const entry of tv.tints) {
        entry.mat.color.copy(shadowTint).lerp(entry.baseColor, tv.litAmount);
        if (entry.baseEmissive > 0) {
          entry.mat.emissiveIntensity = entry.baseEmissive * (0.25 + 0.75 * tv.litAmount);
        }
      }
    }

    // Animated Braziers + rising fire embers
    for (const b of run.braziers) {
      const bm = diorama.brazierMeshes.get(b.id);
      if (!bm || !b.lit) continue;
      const flick = 0.88 + Math.sin(t * 15 + bm.phase) * 0.08 + Math.sin(t * 28 + bm.phase) * 0.05;
      bm.light.intensity = 4.5 * flick;
      bm.flameOuter.scale.set(1, flick * 1.1, 1);
      bm.flameInner.scale.set(1, flick * 1.15, 1);
      bm.sprite.scale.setScalar(1.45 * flick);
      if (Math.random() < dt * 4.5) spawnEmber(bm.worldFlamePos);
    }

    // Floating spinning Physical Altar crystals
    for (const am of diorama.altarMeshes.values()) {
      if (!am.root.visible) continue;
      am.crystal.rotation.y = t * 1.8;
      am.crystal.position.y = 0.56 + Math.sin(t * 3.2) * 0.06;
    }

    // Knight dynamic Flame-scaled lantern light & animations
    const visionR = getLanternVisionRadius(run);
    const kFlick = 0.92 + Math.sin(t * 11.5) * 0.08;
    const flareBoost = run.flareLitTurns > 0 ? 2.4 : 1.0;
    knight.lanternLight.intensity = (2.2 + run.player.flame * 0.85) * kFlick * flareBoost;
    knight.lanternLight.distance = (3.4 + visionR * 1.45) * (run.flareLitTurns > 0 ? 2.1 : 1.0);
    knight.lanternGlow.scale.setScalar((0.55 + run.player.flame * 0.08) * kFlick);
    knight.body.position.y = Math.sin(t * 3.2) * 0.025;
    knight.lanternGroup.rotation.z = Math.sin(t * 2.8) * 0.08;

    // Expanding Radial Flare 3D Shockwave Ring!
    if (knightAnim.flareT < 1) {
      knightAnim.flareT = Math.min(1, knightAnim.flareT + dt * 2.6);
      knight.flareRing.visible = true;
      const sc = 0.6 + knightAnim.flareT * 5.8;
      knight.flareRing.scale.setScalar(sc);
      knight.flareRing.material.opacity = (1 - knightAnim.flareT) * 0.9;
    } else {
      knight.flareRing.visible = false;
    }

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
      const bp = gridToWorld(run.player.x, run.player.z, run.player.h);
      knight.root.position.set(
        bp.x + knightAnim.shove.dx * s * 0.36,
        bp.y,
        bp.z + knightAnim.shove.dz * s * 0.36,
      );
      knight.shieldGroup.position.z = 0.14 + s * 0.18;
      if (knightAnim.shove.t >= 1) {
        knightAnim.shove = null;
        knight.shieldGroup.position.z = 0.14;
        knight.root.position.copy(bp);
      }
    }

    // Enemy & Boss animations
    for (const [id, em] of enemyMeshes.entries()) {
      em.body.position.y = Math.sin(t * 4.2 + id * 1.9) * 0.028;
      if (em.alertGem.visible) {
        em.alertGem.rotation.y = t * 3.8;
        em.alertGem.position.y = (em.isBoss ? 1.25 : 0.88) + Math.sin(t * 6.5) * 0.05;
      }
      if (em.stunHalo.visible) {
        em.stunHalo.rotation.z = t * 4.0;
      }
      if (em.anim.t < 1) {
        em.anim.t = Math.min(1, em.anim.t + dt * 5.6);
        const u = em.anim.t;
        em.root.position.lerpVectors(em.anim.from, em.anim.to, u);
        em.root.position.y += Math.sin(u * Math.PI) * 0.35;
      }
      if (em.anim.attack) {
        em.anim.attack.t += dt * 7.0;
        const s = Math.sin(Math.min(1, em.anim.attack.t) * Math.PI);
        const e = run.enemies.find((x) => x.id === id);
        if (e) {
          const bp = gridToWorld(e.x, e.z, e.h);
          em.root.position.set(
            bp.x + em.anim.attack.dx * s * 0.32,
            bp.y,
            bp.z + em.anim.attack.dz * s * 0.32,
          );
        }
        if (em.anim.attack.t >= 1) em.anim.attack = null;
      }
    }

    // Live Bombs pulse!
    for (const [id, bm] of bombMeshes.entries()) {
      const pulse = 1 + Math.sin(t * 14 + id) * 0.08;
      bm.sphere.scale.setScalar(pulse);
      bm.spark.scale.setScalar(0.65 * pulse);
      if (bm.anim.t < 1) {
        bm.anim.t = Math.min(1, bm.anim.t + dt * 6.0);
        bm.root.position.lerpVectors(bm.anim.from, bm.anim.to, bm.anim.t);
        bm.root.position.y += Math.sin(bm.anim.t * Math.PI) * 0.32;
      }
    }
  }

  // Crumbling Cracked Stone drops into abyss
  for (let i = crumblingTiles.length - 1; i >= 0; i--) {
    const ct = crumblingTiles[i];
    ct.vy -= 14 * dt;
    ct.group.position.y += ct.vy * dt;
    ct.group.rotation.x += dt * 0.7;
    if (ct.group.position.y < -10) {
      ct.group.visible = false;
      crumblingTiles.splice(i, 1);
    }
  }

  // Falling units tumbling into abyss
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

  // Particles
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

// Boot into Keep Hearth Title Screen
enterTitleMode();
requestAnimationFrame(animate);
