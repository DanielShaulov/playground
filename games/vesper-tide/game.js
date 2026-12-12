/**
 * Vesper Tide — One-Thumb Portrait 3D Dark-Fantasy Odyssey
 * Main Three.js + Blender GLB renderer, scene assembly, input, camera, HUD & persistence.
 */

import * as THREE from "./vendor/three.module.min.js";
import { createStore } from "../../shared/storage.js";
import { ZONES, BLESSINGS_BY_ID, MEDALS_BY_ID, createDefaultMeta } from "./core/content.js";
import {
  BASE_OCEAN_Y,
  FLOOD_WATER_Y_COURTYARD,
  FLOOD_WATER_Y_NAVE,
  REFUGE_ALCOVES,
  WORLD_LAYOUT,
  evalOceanHeight,
  getFloorHeight,
} from "./core/world.js";
import {
  createGameState,
  stepSim,
  applyBlessing,
  respawnAtCheckpoint,
  serializeRun,
  deserializeRun,
  evalMedals,
} from "./core/sim.js";
import { loadAllAssets, cloneAsset } from "./engine/loader.js";
import { getTextureSet, createStormEnvMap } from "./engine/textures.js";
import { createCapeCloth, updateCape } from "./engine/cloth.js";
import {
  bindCharacterRig,
  rebindRigAttachments,
  updateCharacterRig,
  getCapePins,
  getBladeSegment,
} from "./engine/animator.js";
import { createParticleSystem } from "./engine/particles.js";
import { createPostFX } from "./engine/postfx.js";
import { createOceanMesh, updateOcean } from "./shaders/ocean.js";
import { createFloodWaterMesh, addRipple, updateFloodWater } from "./shaders/floodwater.js";
import {
  createStormSkyDome,
  updateStormSkyDome,
  createLightningSystem,
  createGodRays,
  createSlashTrail,
  createTelegraphPool,
} from "./shaders/atmosphere.js";
import { createAudioEngine } from "./audio/sound.js";

const store = createStore("vesper-tide");

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const el = {
  canvas: document.getElementById("vt-canvas"),
  loading: document.getElementById("vt-loading"),
  loadingSub: document.getElementById("vt-loading-sub"),
  progressFill: document.getElementById("vt-progress-fill"),
  loadingCount: document.getElementById("vt-loading-count"),
  hud: document.getElementById("vt-hud"),
  zoneLabel: document.getElementById("vt-zone-label"),
  brazierPips: Array.from(document.querySelectorAll("#vt-braziers .vt-pip")),
  hpFill: document.getElementById("vt-hp-fill"),
  hpText: document.getElementById("vt-hp-text"),
  stamFill: document.getElementById("vt-stam-fill"),
  radFill: document.getElementById("vt-rad-fill"),
  bossBar: document.getElementById("vt-boss-bar"),
  bossName: document.getElementById("vt-boss-name"),
  bossPhase: document.getElementById("vt-boss-phase"),
  bossHpFill: document.getElementById("vt-boss-hp-fill"),
  bossStagFill: document.getElementById("vt-boss-stag-fill"),
  bannerToast: document.getElementById("vt-banner-toast"),
  stick: document.getElementById("vt-stick"),
  stickKnob: document.getElementById("vt-stick-knob"),
  controls: document.getElementById("vt-controls"),
  coach: document.getElementById("vt-coach"),
  coachText: document.getElementById("vt-coach-text"),
  btnCoachClose: document.getElementById("btn-coach-close"),
  btnMenu: document.getElementById("btn-menu"),
  blessBadges: document.getElementById("vt-bless-badges"),
  btnFlask: document.getElementById("btn-flask"),
  lblFlask: document.getElementById("lbl-flask"),
  btnCleave: document.getElementById("btn-cleave"),
  cleaveRing: document.getElementById("vt-cleave-ring"),
  btnDash: document.getElementById("btn-dash"),
  btnAttack: document.getElementById("btn-attack"),
  icoAttack: document.getElementById("ico-attack"),
  lblAttack: document.getElementById("lbl-attack"),
  photoBar: document.getElementById("vt-photo-bar"),
  photoZoom: document.getElementById("photo-zoom"),
  btnPhotoFlash: document.getElementById("btn-photo-flash"),
  btnPhotoExit: document.getElementById("btn-photo-exit"),
  title: document.getElementById("vt-title"),
  metaMedals: document.getElementById("meta-medals"),
  metaWins: document.getElementById("meta-wins"),
  metaBest: document.getElementById("meta-best"),
  btnContinue: document.getElementById("btn-continue"),
  btnNewOdyssey: document.getElementById("btn-new-odyssey"),
  btnNgPlus: document.getElementById("btn-ng-plus"),
  lblNgTier: document.getElementById("lbl-ng-tier"),
  btnBossRush: document.getElementById("btn-boss-rush"),
  btnHowTo: document.getElementById("btn-how-to"),
  blessingModal: document.getElementById("vt-blessing-modal"),
  blessingTitle: document.getElementById("vt-blessing-title"),
  blessingCards: document.getElementById("vt-blessing-cards"),
  pauseModal: document.getElementById("vt-pause-modal"),
  btnPauseClose: document.getElementById("btn-pause-close"),
  btnResume: document.getElementById("btn-resume"),
  btnPhotoMode: document.getElementById("btn-photo-mode"),
  btnSoundToggle: document.getElementById("btn-sound-toggle"),
  btnQualityToggle: document.getElementById("btn-quality-toggle"),
  btnPauseGuide: document.getElementById("btn-pause-guide"),
  btnRestartCheckpoint: document.getElementById("btn-restart-checkpoint"),
  btnQuitTitle: document.getElementById("btn-quit-title"),
  guideModal: document.getElementById("vt-guide-modal"),
  btnGuideClose: document.getElementById("btn-guide-close"),
  btnGuideOk: document.getElementById("btn-guide-ok"),
  endModal: document.getElementById("vt-end-modal"),
  endKicker: document.getElementById("vt-end-kicker"),
  endTitle: document.getElementById("vt-end-title"),
  endSub: document.getElementById("vt-end-sub"),
  endStats: document.getElementById("vt-end-stats"),
  endMedals: document.getElementById("vt-end-medals"),
  btnEndPrimary: document.getElementById("btn-end-primary"),
  btnEndSecondary: document.getElementById("btn-end-secondary"),
};

// ---------------------------------------------------------------------------
// Persistent Meta & Run Store
// ---------------------------------------------------------------------------
function loadMeta() {
  const saved = store.get("meta", null);
  return { ...createDefaultMeta(), ...(saved && typeof saved === "object" ? saved : {}) };
}

let meta = loadMeta();
function saveMeta() {
  store.set("meta", meta);
}

function saveRunCheckpoint(state) {
  if (!state || state.status === "victory") return;
  store.set("run", serializeRun(state));
}

function clearSavedRun() {
  store.clear("run");
}

function loadSavedRun() {
  const raw = store.get("run", null);
  if (!raw) return null;
  try {
    const run = deserializeRun(raw);
    if (run && run.hero && run.enemies && run.status === "playing") return run;
  } catch {
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// App State & Input Buffers
// ---------------------------------------------------------------------------
let renderer = null;
let scene = null;
let camera = null;
let postfx = null;
let assets = null;
let loadedCount = 0;

const audio = createAudioEngine(!meta.soundEnabled);

let simState = createGameState({ seed: Date.now() & 0xfffffff, mode: "odyssey", ngPlus: 0 });
let screenMode = "loading"; // "loading" | "title" | "playing" | "paused" | "photo" | "end"
let pauseReturnMode = "title";
let simTimeVisual = 0;

const inputQueue = {
  attack: false,
  dash: false,
  cleave: false,
  flask: false,
  kindle: false,
  pickBlessingId: null,
};

const stickState = {
  pointerId: null,
  startX: 0,
  startY: 0,
  curX: 0,
  curY: 0,
  startTime: 0,
  moveX: 0,
  moveZ: 0,
  dragging: false,
};

const keysHeld = new Set();
const photoOrbit = {
  yaw: 0.45,
  pitch: 0.34,
  distance: 9.5,
  pointerId: null,
  lastX: 0,
  lastY: 0,
};

let toastTimer = 0;
let lastZoneId = "courtyard";
let lastSurgePhase = "calm";
let fpsSamples = [];
let autoQualityEvaluated = false;

// ---------------------------------------------------------------------------
// 3D Scene Handles
// ---------------------------------------------------------------------------
let skyDome = null;
let oceanMesh = null;
let courtyardWater = null;
let naveWater = null;
let lightningSys = null;
let godRays = null;
let slashTrail = null;
let telegraphPool = null;
let particles = null;
let heroCape = null;

let dirLight = null;
let keyLightTarget = null;
let heroLight = null;
let bellGroup = null;
let bellSwingAngle = 0;
let bellSwingVel = 0;
let portcullisGateMesh = null;
let surgeCrestGroup = null;
let surgeCrestMat = null;

const floatingShips = [];
const brazierLights = [];
const brazierFlameGroups = [];
const enemyRigs = new Map();
const destructibleMeshes = new Map();
const projectileMeshes = new Map();
const cleaveWaveMeshes = new Map();
const hazardMeshes = new Map();
let heroRig = null;

// Camera smoothing state
const camCurPos = new THREE.Vector3(0, 6.2, 22);
const camCurLook = new THREE.Vector3(0, 1.4, 2);
let cameraShake = 0;
let cameraFovKick = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function formatTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function showBannerToast(msg, kind = "", duration = 2.4) {
  el.bannerToast.textContent = msg;
  el.bannerToast.className = "vt-banner-toast" + (kind ? ` ${kind}` : "");
  el.bannerToast.hidden = false;
  toastTimer = duration;
}

function effectiveQuality() {
  if (meta.quality === "ultra" || meta.quality === "high" || meta.quality === "perf") {
    return meta.quality;
  }
  return "high";
}

function applyQualitySetting(q) {
  const mode = q === "auto" ? effectiveQuality() : q;
  if (postfx) postfx.setQuality(mode);
  if (particles) particles.setQuality(mode);
  const label =
    meta.quality === "auto"
      ? "Auto"
      : meta.quality === "ultra"
        ? "Ultra"
        : meta.quality === "high"
          ? "High"
          : "Fast";
  el.btnQualityToggle.textContent = `✨ Quality: ${label}`;
}

function updateSoundButton() {
  el.btnSoundToggle.textContent = meta.soundEnabled ? "🔊 Sound: On" : "🔇 Sound: Off";
}

// ---------------------------------------------------------------------------
// World Building (42 Blender GLBs + Procedural PBR + Instancing)
// ---------------------------------------------------------------------------
function makeMatFromSet(setKey, repeatX = 1, repeatY = 1, extra = {}) {
  const ts = getTextureSet(setKey);
  const map = ts.map.clone();
  const normalMap = ts.normalMap.clone();
  const roughnessMap = ts.roughnessMap.clone();
  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
    ...extra,
  });
}

function addInstancedAsset(parent, assetKey, matrices, castShadow = true, receiveShadow = true) {
  const proto = assets[assetKey];
  if (!proto || matrices.length === 0) return [];
  const created = [];
  proto.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(proto.matrixWorld).invert();

  proto.traverse((child) => {
    if (!child.isMesh) return;
    const localMat = new THREE.Matrix4().multiplyMatrices(invRoot, child.matrixWorld);
    const inst = new THREE.InstancedMesh(child.geometry, child.material, matrices.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    const tmp = new THREE.Matrix4();
    for (let i = 0; i < matrices.length; i++) {
      tmp.multiplyMatrices(matrices[i], localMat);
      inst.setMatrixAt(i, tmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    parent.add(inst);
    created.push(inst);
  });
  return created;
}

function makeTransformMatrix(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function buildStaticWorld() {
  const worldGroup = new THREE.Group();
  worldGroup.name = "cathedral_world";
  scene.add(worldGroup);

  // 1. Stone Floors & Dais Slabs
  const wetStoneMat = makeMatFromSet("stone_wet", 7, 11, { metalness: 0.08 });
  const naveStoneMat = makeMatFromSet("stone_gothic", 8, 12, { metalness: 0.04 });
  const carvedMat = makeMatFromSet("stone_carved", 3, 3, { metalness: 0.05 });

  // Courtyard Slab (z: 16..-28, top at y=0.0)
  const courtFloor = new THREE.Mesh(new THREE.BoxGeometry(27.2, 2.2, 44.6), wetStoneMat);
  courtFloor.position.set(0, -1.1, -6.2);
  courtFloor.receiveShadow = true;
  worldGroup.add(courtFloor);

  // Brazier I octagonal Dais at (0, 0, -24) top at 0.28
  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 3.05, 0.28, 8), carvedMat);
  dais1.position.set(0, 0.14, -24.0);
  dais1.receiveShadow = true;
  dais1.castShadow = true;
  worldGroup.add(dais1);

  // Grand Nave Floor (z: -77..-127, top at y=1.6)
  const naveFloor = new THREE.Mesh(new THREE.BoxGeometry(30.4, 3.6, 50.4), naveStoneMat);
  naveFloor.position.set(0, 1.6 - 1.8, -102.0);
  naveFloor.receiveShadow = true;
  worldGroup.add(naveFloor);

  // Nave Apse Altar Dais (z < -120.5, top at y=1.98)
  const apseDais = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.38, 6.2), carvedMat);
  apseDais.position.set(0, 1.79, -123.5);
  apseDais.receiveShadow = true;
  worldGroup.add(apseDais);

  // North Apse Back Wall behind Rose Window
  const apseWall = new THREE.Mesh(new THREE.BoxGeometry(30.0, 17.5, 1.6), naveStoneMat);
  apseWall.position.set(0, 10.2, -126.8);
  apseWall.receiveShadow = true;
  apseWall.castShadow = true;
  worldGroup.add(apseWall);

  // 2. Grand Steps (z = -31, y = 0)
  const stairs = cloneAsset(assets, "grand_stairs");
  stairs.position.set(0, 0, -31.0);
  worldGroup.add(stairs);

  // 3. Storm Viaduct Spans (deck top at 3.20m -> y = 1.6 - 3.20 = -1.60) & Deep Piers
  for (const sz of [-42, -58, -74]) {
    const span = cloneAsset(assets, "viaduct_span");
    span.position.set(0, -1.6, sz);
    worldGroup.add(span);
  }
  const pierMatrices = [-36, -50, -64, -76].map((pz) => makeTransformMatrix(0, -6.55, pz));
  addInstancedAsset(worldGroup, "viaduct_pier", pierMatrices, false, true);

  // 4 High Stone Refuges on the Viaduct + Storm Lantern posts
  const refugeMat = makeMatFromSet("stone_carved", 1.5, 2.5);
  const lanternMatrices = [];
  for (const r of REFUGE_ALCOVES) {
    const w = r.xMax - r.xMin;
    const d = r.zMax - r.zMin;
    const cx = (r.xMin + r.xMax) * 0.5;
    const cz = (r.zMin + r.zMax) * 0.5;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, d), refugeMat);
    slab.position.set(cx, r.y - 0.7, cz);
    slab.castShadow = false;
    slab.receiveShadow = true;
    worldGroup.add(slab);

    // Iron bracket + glowing storm lantern hanging beside refuge
    const signX = cx < 0 ? r.xMin + 0.35 : r.xMax - 0.35;
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 2.6, 8),
      new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.85, roughness: 0.45 }),
    );
    post.position.set(signX, r.y + 1.3, cz);
    post.castShadow = false;
    worldGroup.add(post);

    lanternMatrices.push(makeTransformMatrix(signX + (cx < 0 ? 0.35 : -0.35), r.y + 2.45, cz));
  }
  addInstancedAsset(worldGroup, "storm_lantern", lanternMatrices, false, false);

  // 4. Portcullis Frame & Gate (z = -77.5, y = 1.6)
  const portFrame = cloneAsset(assets, "portcullis_frame");
  portFrame.position.set(WORLD_LAYOUT.portcullisPos.x, 1.6, WORLD_LAYOUT.portcullisPos.z);
  worldGroup.add(portFrame);

  portcullisGateMesh = cloneAsset(assets, "portcullis_gate");
  portcullisGateMesh.position.set(WORLD_LAYOUT.portcullisPos.x, 1.6, WORLD_LAYOUT.portcullisPos.z);
  worldGroup.add(portcullisGateMesh);

  // 5. Monumental Twin Weeping Angels flanking Courtyard
  for (const side of [-1, 1]) {
    const angel = cloneAsset(assets, "weeping_angel");
    angel.position.set(side * 9.5, 0, -18.5);
    angel.rotation.y = side * -0.42;
    angel.scale.setScalar(1.15);
    worldGroup.add(angel);
  }

  // 6. Rose Window + Volumetric God-Rays + Hanging Sanctuary Bell + Vault Ribs
  const rose = cloneAsset(assets, "rose_window");
  rose.position.set(
    WORLD_LAYOUT.roseWindowPos.x,
    WORLD_LAYOUT.roseWindowPos.y,
    WORLD_LAYOUT.roseWindowPos.z,
  );
  worldGroup.add(rose);

  bellGroup = cloneAsset(assets, "sanctuary_bell");
  bellGroup.position.set(WORLD_LAYOUT.bellPos.x, WORLD_LAYOUT.bellPos.y, WORLD_LAYOUT.bellPos.z);
  worldGroup.add(bellGroup);

  const vaultMatrices = [-85, -97, -109, -121].map((vz) =>
    makeTransformMatrix(0, 11.1, vz, 0, 0, 0, 2.25, 1.35, 1.0),
  );
  addInstancedAsset(worldGroup, "vault_rib_bay", vaultMatrices, false, true);

  // 7. Instanced Gothic Arches, Flying Buttresses, Parapets, Chandeliers, Gargoyles, Gravestones, Fences
  const archMatrices = [];
  for (const cz of [10, 0, -10, -20]) {
    archMatrices.push(makeTransformMatrix(-12.9, 0, cz, 0, Math.PI * 0.5, 0));
    archMatrices.push(makeTransformMatrix(12.9, 0, cz, 0, -Math.PI * 0.5, 0));
  }
  for (const nz of [-84, -94, -104, -114, -124]) {
    archMatrices.push(makeTransformMatrix(-14.2, 1.6, nz, 0, Math.PI * 0.5, 0, 1.15, 1.25, 1.15));
    archMatrices.push(makeTransformMatrix(14.2, 1.6, nz, 0, -Math.PI * 0.5, 0, 1.15, 1.25, 1.15));
  }
  addInstancedAsset(worldGroup, "cathedral_arch", archMatrices, true, true);

  const buttressMatrices = [];
  for (const bz of [-14, -24]) {
    buttressMatrices.push(makeTransformMatrix(-15.5, -0.4, bz, 0, 0, 0));
    buttressMatrices.push(makeTransformMatrix(15.5, -0.4, bz, 0, Math.PI, 0));
  }
  for (const bz of [-86, -98, -110, -122]) {
    buttressMatrices.push(makeTransformMatrix(-17.0, 1.2, bz, 0, 0, 0, 1.15, 1.25, 1.15));
    buttressMatrices.push(makeTransformMatrix(17.0, 1.2, bz, 0, Math.PI, 0, 1.15, 1.25, 1.15));
  }
  addInstancedAsset(worldGroup, "flying_buttress", buttressMatrices, false, true);

  const parapetMatrices = [];
  for (let px = -10; px <= 10; px += 4) {
    parapetMatrices.push(makeTransformMatrix(px, 0, 15.1, 0, 0, 0));
  }
  for (let pz = -26; pz <= 14; pz += 4) {
    parapetMatrices.push(makeTransformMatrix(-13.2, 0, pz, 0, Math.PI * 0.5, 0));
    parapetMatrices.push(makeTransformMatrix(13.2, 0, pz, 0, -Math.PI * 0.5, 0));
  }
  addInstancedAsset(worldGroup, "seawall_parapet", parapetMatrices, false, true);

  const chandelierMatrices = [
    makeTransformMatrix(-4.5, 13.8, -94),
    makeTransformMatrix(4.5, 13.8, -94),
    makeTransformMatrix(-4.5, 13.8, -114),
    makeTransformMatrix(4.5, 13.8, -114),
  ];
  addInstancedAsset(worldGroup, "chandelier_iron", chandelierMatrices, false, false);

  const gargoyleMatrices = [
    makeTransformMatrix(-4.7, 2.45, -33.7, 0, Math.PI * 0.15, 0),
    makeTransformMatrix(4.7, 2.45, -33.7, 0, -Math.PI * 0.15, 0),
    makeTransformMatrix(-3.65, 7.15, -77.5, 0, 0.12, 0),
    makeTransformMatrix(3.65, 7.15, -77.5, 0, -0.12, 0),
  ];
  addInstancedAsset(worldGroup, "gargoyle_perch", gargoyleMatrices, false, true);

  const crossMatrices = [
    makeTransformMatrix(-10.8, 0, 11.2, 0, 0.3, 0.06),
    makeTransformMatrix(10.6, 0, 11.5, 0, -0.25, -0.05),
    makeTransformMatrix(-10.8, 0, -9.5, 0, 0.45, 0),
    makeTransformMatrix(10.8, 0, -9.5, 0, -0.45, 0),
  ];
  addInstancedAsset(worldGroup, "gravestone_cross", crossMatrices, false, true);

  const fenceMatrices = [
    makeTransformMatrix(-8.5, 0, -28.1, 0, 0, 0),
    makeTransformMatrix(8.5, 0, -28.1, 0, 0, 0),
  ];
  addInstancedAsset(worldGroup, "iron_fence", fenceMatrices, false, true);

  const wallBrazierMatrices = [
    makeTransformMatrix(-12.2, 2.4, 5, 0, Math.PI * 0.5, 0),
    makeTransformMatrix(12.2, 2.4, 5, 0, -Math.PI * 0.5, 0),
    makeTransformMatrix(-13.4, 4.2, -98, 0, Math.PI * 0.5, 0),
    makeTransformMatrix(13.4, 4.2, -98, 0, -Math.PI * 0.5, 0),
    makeTransformMatrix(-13.4, 4.2, -118, 0, Math.PI * 0.5, 0),
    makeTransformMatrix(13.4, 4.2, -118, 0, -Math.PI * 0.5, 0),
  ];
  addInstancedAsset(worldGroup, "brazier_wall", wallBrazierMatrices, false, false);

  // Sea Stacks & Shipwreck Skiffs in the storm ocean
  const stackMatrices = [
    makeTransformMatrix(-29, -4.4, -36, 0, 0.4, 0, 1.3, 1.35, 1.3),
    makeTransformMatrix(31, -4.4, -44, 0, -1.1, 0, 1.45, 1.5, 1.4),
    makeTransformMatrix(-34, -4.4, -68, 0, 1.8, 0, 1.6, 1.7, 1.5),
    makeTransformMatrix(29, -4.4, -72, 0, -0.5, 0, 1.25, 1.35, 1.25),
    makeTransformMatrix(-26, -4.4, -10, 0, 0.9, 0, 1.1, 1.15, 1.1),
    makeTransformMatrix(33, -4.4, -12, 0, -2.0, 0, 1.2, 1.25, 1.2),
  ];
  addInstancedAsset(worldGroup, "sea_stack", stackMatrices, false, true);

  for (const cfg of [
    { x: 17.5, z: -4.0, ry: -0.65, basePitch: 0.14, baseRoll: 0.22 },
    { x: -13.5, z: -56.0, ry: 0.85, basePitch: -0.1, baseRoll: -0.2 },
  ]) {
    const skiff = cloneAsset(assets, "shipwreck_skiff");
    skiff.position.set(cfg.x, BASE_OCEAN_Y, cfg.z);
    skiff.rotation.y = cfg.ry;
    worldGroup.add(skiff);
    floatingShips.push({ mesh: skiff, ...cfg });
  }

  // 8. Intact Grand Nave Backdrop Columns (non-destructible outer sanctuary frame)
  const intactMatrices = [
    makeTransformMatrix(-11.4, 1.6, -88, 0, 0, 0),
    makeTransformMatrix(11.4, 1.6, -88, 0, 0, 0),
    makeTransformMatrix(-11.4, 1.6, -120, 0, 0, 0),
    makeTransformMatrix(11.4, 1.6, -120, 0, 0, 0),
  ];
  addInstancedAsset(worldGroup, "pillar_intact", intactMatrices, true, true);

  // 9. 3 Sanctuary Braziers + Dynamic PointLights & Flame Clusters
  brazierLights.length = 0;
  brazierFlameGroups.length = 0;
  for (const b of WORLD_LAYOUT.braziers) {
    const mesh = cloneAsset(assets, "brazier_sanctuary");
    mesh.position.set(b.x, b.y, b.z);
    worldGroup.add(mesh);

    const flameGroup = new THREE.Group();
    flameGroup.position.set(b.x, b.y + 1.48, b.z);
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.72, 7),
      new THREE.MeshBasicMaterial({ color: 0x6ce3ff, transparent: true, opacity: 0.92 }),
    );
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 10),
      new THREE.MeshBasicMaterial({
        color: 0x3ec2ff,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    flameGroup.add(core, halo);
    flameGroup.visible = false;
    worldGroup.add(flameGroup);
    brazierFlameGroups.push({
      group: flameGroup,
      core,
      halo,
      pos: new THREE.Vector3(b.x, b.y + 1.5, b.z),
    });

    const light = new THREE.PointLight(0x46c8ff, 0.9, 17, 1.5);
    light.position.set(b.x, b.y + 1.85, b.z);
    worldGroup.add(light);
    brazierLights.push(light);
  }

  // 10. Dynamic Shader Water & Atmosphere
  skyDome = createStormSkyDome();
  scene.add(skyDome);

  oceanMesh = createOceanMesh();
  scene.add(oceanMesh);

  courtyardWater = createFloodWaterMesh({
    width: 26.8,
    depth: 44.5,
    x: 0,
    z: -6.0,
    y: FLOOD_WATER_Y_COURTYARD,
    segs: 52,
  });
  scene.add(courtyardWater);

  naveWater = createFloodWaterMesh({
    width: 28.4,
    depth: 47.0,
    x: 0,
    z: -101.5,
    y: FLOOD_WATER_Y_NAVE,
    segs: 52,
  });
  scene.add(naveWater);

  // Tidal Surge Wall Ribbon across the Viaduct
  surgeCrestGroup = new THREE.Group();
  surgeCrestMat = new THREE.MeshBasicMaterial({
    color: 0x8ce5ff,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const crestGeo = new THREE.CylinderGeometry(1.1, 1.5, 36.0, 12, 1, true, 0, Math.PI);
  crestGeo.rotateX(Math.PI * 0.5);
  const crestMesh = new THREE.Mesh(crestGeo, surgeCrestMat);
  crestMesh.position.set(0, 0.2, 0);
  surgeCrestGroup.add(crestMesh);
  surgeCrestGroup.position.set(-20, 1.8, -54);
  surgeCrestGroup.visible = false;
  scene.add(surgeCrestGroup);

  lightningSys = createLightningSystem(scene);
  godRays = createGodRays(scene);
  slashTrail = createSlashTrail(scene);
  telegraphPool = createTelegraphPool(scene);
  particles = createParticleSystem(scene, assets);
}

// ---------------------------------------------------------------------------
// Dynamic Simulation Actors & Destructibles Sync
// ---------------------------------------------------------------------------
function clearDynamicVisuals() {
  for (const [, entry] of enemyRigs) {
    scene.remove(entry.rig.group);
  }
  enemyRigs.clear();

  for (const [, entry] of destructibleMeshes) {
    scene.remove(entry.root);
  }
  destructibleMeshes.clear();

  for (const [, m] of projectileMeshes) scene.remove(m);
  projectileMeshes.clear();

  for (const [, m] of cleaveWaveMeshes) scene.remove(m);
  cleaveWaveMeshes.clear();

  for (const [, m] of hazardMeshes) scene.remove(m);
  hazardMeshes.clear();
}

function buildDestructibleVisuals() {
  const disableShadows = (obj) => {
    obj.traverse((c) => {
      if (c.isMesh) c.castShadow = false;
    });
  };
  for (const d of simState.destructibles) {
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    if (d.kind === "pillar") {
      const intactMesh = cloneAsset(assets, "pillar_cracked");
      const stumpMesh = cloneAsset(assets, "pillar_stump");
      disableShadows(stumpMesh);
      stumpMesh.visible = !d.intact;
      intactMesh.visible = d.intact;
      root.add(intactMesh, stumpMesh);
      destructibleMeshes.set(d.id, {
        root,
        intactMesh,
        stumpMesh,
        kind: "pillar",
        lastIntact: d.intact,
      });
    } else if (d.kind === "barricade") {
      const intactMesh = cloneAsset(assets, "timber_barricade");
      intactMesh.visible = d.intact;
      root.add(intactMesh);
      destructibleMeshes.set(d.id, {
        root,
        intactMesh,
        stumpMesh: null,
        kind: "barricade",
        lastIntact: d.intact,
      });
    } else {
      const intactMesh = cloneAsset(assets, "reliquary_urn");
      disableShadows(intactMesh);
      intactMesh.visible = d.intact;
      root.add(intactMesh);
      destructibleMeshes.set(d.id, {
        root,
        intactMesh,
        stumpMesh: null,
        kind: "urn",
        lastIntact: d.intact,
      });
    }
    scene.add(root);
  }
}

function spawnEnemyVisual(e) {
  const keyMap = {
    sentinel: "enemy_sentinel",
    wraith: "enemy_wraith",
    reaver: "enemy_reaver",
    odran: "boss_odran",
  };
  const group = cloneAsset(assets, keyMap[e.type] || "enemy_sentinel");
  const rig = bindCharacterRig(group, e.type);

  if (e.type === "sentinel") {
    if (rig.nodes.weapon_socket) {
      rig.nodes.weapon_socket.add(cloneAsset(assets, "sentinel_halberd"));
    }
    if (rig.nodes.shield_socket) {
      rig.nodes.shield_socket.add(cloneAsset(assets, "sentinel_shield"));
    }
  } else if (e.type === "wraith") {
    if (rig.nodes.weapon_socket) {
      rig.nodes.weapon_socket.add(cloneAsset(assets, "wraith_censer"));
    }
  } else if (e.type === "odran") {
    if (rig.nodes.weapon_socket) {
      rig.nodes.weapon_socket.add(cloneAsset(assets, "odran_flail"));
    }
    rebindRigAttachments(rig);
  }

  group.position.set(e.x, e.y, e.z);
  group.rotation.y = e.facing + Math.PI;
  scene.add(group);

  let bossLight = null;
  if (e.isBoss) {
    bossLight = new THREE.PointLight(0x45c4ff, 3.2, 16, 1.4);
    bossLight.position.set(0, 2.8, 0.8);
    group.add(bossLight);
  }

  enemyRigs.set(e.id, { rig, bossLight, deathFade: 0 });
}

function rebuildActorVisualsForRun() {
  clearDynamicVisuals();
  buildDestructibleVisuals();
  for (const e of simState.enemies) {
    if (e.alive) spawnEnemyVisual(e);
  }
  if (slashTrail) slashTrail.clear();
}

function initHeroVisual() {
  const heroGroup = cloneAsset(assets, "hero_knight");
  heroRig = bindCharacterRig(heroGroup, "hero");
  if (heroRig.nodes.weapon_socket) {
    heroRig.nodes.weapon_socket.add(cloneAsset(assets, "hero_greatsword"));
  }
  scene.add(heroGroup);
  heroCape = createCapeCloth(scene);

  heroLight = new THREE.PointLight(0x68d4ff, 1.65, 11, 1.6);
  scene.add(heroLight);
}

// ---------------------------------------------------------------------------
// Sim Event Handling (Audio, Ripples, Debris, Particles, Camera Shake)
// ---------------------------------------------------------------------------
function addFloorRipple(x, z, strength = 1.0) {
  if (z >= -29) addRipple(courtyardWater, x, z, strength);
  else if (z <= -77) addRipple(naveWater, x, z, strength);
}

function processSimEvents(events) {
  for (const ev of events) {
    switch (ev.type) {
      case "step_water":
        addFloorRipple(ev.x, ev.z, 0.55);
        particles.spawnSplash(ev.x, getFloorHeight(ev.x, ev.z) + 0.14, ev.z, 5, 0.7);
        audio.playSplash(0.65);
        break;
      case "slash":
        audio.playSlash(Math.max(0, (ev.step || 1) - 1));
        break;
      case "hit":
        particles.spawnParrySparks(
          ev.x,
          getFloorHeight(ev.x, ev.z) + 1.1,
          ev.z,
          ev.riposte ? 24 : 12,
        );
        audio.playHit(Boolean(ev.riposte));
        if (ev.riposte) {
          cameraShake = Math.max(cameraShake, 0.42);
          cameraFovKick = Math.max(cameraFovKick, 4.5);
          postfx.triggerChromatic(0.85);
          audio.playRiposte();
        }
        break;
      case "parry_burst":
        addFloorRipple(ev.x, ev.z, 2.2);
        telegraphPool.spawnShockwave(
          ev.x,
          getFloorHeight(ev.x, ev.z) + 0.25,
          ev.z,
          0xffe074,
          5.5,
          0.48,
        );
        particles.spawnParrySparks(ev.x, getFloorHeight(ev.x, ev.z) + 1.15, ev.z, 30);
        cameraShake = Math.max(cameraShake, 0.52);
        cameraFovKick = Math.max(cameraFovKick, 5.5);
        postfx.triggerChromatic(1.1);
        audio.playParry();
        showBannerToast(ev.wave ? "✦ WAVE PARRY!" : "✦ STORM PARRY!", "gold", 1.1);
        break;
      case "lightning_arc":
        lightningSys.triggerBolt(ev.x, ev.z);
        particles.spawnParrySparks(ev.x, getFloorHeight(ev.x, ev.z) + 1.0, ev.z, 18);
        audio.playThunder();
        break;
      case "cleave_wave":
        addFloorRipple(ev.x, ev.z, 1.8);
        telegraphPool.spawnShockwave(
          ev.x,
          getFloorHeight(ev.x, ev.z) + 0.25,
          ev.z,
          0x45d2ff,
          4.2,
          0.42,
        );
        cameraShake = Math.max(cameraShake, 0.34);
        postfx.triggerChromatic(0.55);
        audio.playCleave();
        break;
      case "dash":
        addFloorRipple(ev.x, ev.z, 1.0);
        particles.spawnSplash(ev.x, getFloorHeight(ev.x, ev.z) + 0.14, ev.z, 8, 1.0);
        audio.playDash();
        break;
      case "flask":
        particles.spawnHealMotes(ev.x, getFloorHeight(ev.x, ev.z) + 0.3, ev.z, 22);
        audio.playFlask();
        break;
      case "pillar_shatter": {
        const y = getFloorHeight(ev.x, ev.z);
        const dEntry = destructibleMeshes.get(ev.id);
        if (dEntry) {
          dEntry.intactMesh.visible = false;
          if (dEntry.stumpMesh) dEntry.stumpMesh.visible = true;
          dEntry.lastIntact = false;
        }
        particles.spawnDebrisBurst(
          ev.x,
          y,
          ev.z,
          ev.fallDirX,
          ev.fallDirZ,
          "pillar",
          18,
          (sx, sz) => {
            addFloorRipple(sx, sz, 0.9);
          },
        );
        telegraphPool.spawnShockwave(ev.x, y + 0.28, ev.z, 0x70c4ff, 4.8, 0.55);
        addFloorRipple(ev.x, ev.z, 2.1);
        cameraShake = Math.max(cameraShake, 0.58);
        postfx.triggerChromatic(0.95);
        audio.playPillarShatter();
        if (ev.byBossCharge) {
          showBannerToast("PILLAR CRUSH! ODRAN STAGGERED!", "gold", 2.0);
        }
        break;
      }
      case "barricade_shatter":
      case "urn_shatter": {
        const y = getFloorHeight(ev.x, ev.z);
        const dEntry = destructibleMeshes.get(ev.id);
        if (dEntry) {
          dEntry.intactMesh.visible = false;
          dEntry.lastIntact = false;
        }
        particles.spawnDebrisBurst(
          ev.x,
          y,
          ev.z,
          0,
          -1,
          ev.type === "urn_shatter" ? "urn" : "barricade",
          ev.type === "urn_shatter" ? 10 : 12,
          (sx, sz) => addFloorRipple(sx, sz, 0.45),
        );
        audio.playPillarShatter();
        break;
      }
      case "brazier_kindled":
        particles.spawnEmbers(ev.x, getFloorHeight(ev.x, ev.z) + 1.5, ev.z, 28, 0x56e0ff);
        telegraphPool.spawnShockwave(
          ev.x,
          getFloorHeight(ev.x, ev.z) + 0.25,
          ev.z,
          0x56e0ff,
          5.2,
          0.65,
        );
        audio.playBrazierKindle();
        saveRunCheckpoint(simState);
        break;
      case "portcullis_open":
        cameraShake = Math.max(cameraShake, 0.35);
        audio.playPillarShatter();
        showBannerToast("THE SANCTUARY GATE RISES", "", 2.4);
        break;
      case "boss_bell_toll":
        bellSwingVel += 2.8;
        lightningSys.triggerBolt(0, -108);
        cameraShake = Math.max(cameraShake, 0.48);
        audio.playBellToll();
        showBannerToast(
          ev.phase === 3 ? "ODRAN · PHASE III: ABYSSAL TOLL" : "ODRAN · PHASE II: THE BELL AWAKENS",
          "warn",
          2.6,
        );
        break;
      case "boss_lightning":
        lightningSys.triggerBolt(ev.x, ev.z);
        particles.spawnParrySparks(ev.x, getFloorHeight(ev.x, ev.z) + 0.5, ev.z, 22);
        addFloorRipple(ev.x, ev.z, 1.5);
        audio.playThunder();
        break;
      case "boss_slam":
        addFloorRipple(ev.x, ev.z, 2.4);
        telegraphPool.spawnShockwave(
          ev.x,
          getFloorHeight(ev.x, ev.z) + 0.25,
          ev.z,
          0x5ce0ff,
          6.2,
          0.52,
        );
        cameraShake = Math.max(cameraShake, 0.45);
        audio.playHit(true);
        break;
      case "surge_wash":
        particles.spawnSpray(ev.x, 1.75, ev.z, 1, 0, 22);
        cameraShake = Math.max(cameraShake, 0.4);
        audio.playSplash(1.4);
        break;
      case "hero_hurt":
        cameraShake = Math.max(cameraShake, 0.36);
        postfx.triggerChromatic(0.75);
        audio.playHit(false);
        break;
      case "enemy_died":
        particles.spawnEmbers(ev.x, getFloorHeight(ev.x, ev.z) + 0.9, ev.z, 22, 0x70dcff);
        if (ev.isBoss) {
          lightningSys.triggerBolt(ev.x, ev.z);
          postfx.triggerChromatic(1.4);
          cameraShake = 0.7;
          audio.playVictory();
        }
        break;
      case "victory":
        onRunVictory();
        break;
      case "defeat":
        onRunDefeat();
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// Visual State Sync (Projectiles, CleaveWaves, Hazards, Telegraphs, Hero & Enemies)
// ---------------------------------------------------------------------------
function syncVisualEntities(dt) {
  const t = simTimeVisual;

  // 1. Braziers & Portcullis
  for (let i = 0; i < simState.braziers.length; i++) {
    const b = simState.braziers[i];
    const fg = brazierFlameGroups[i];
    const lt = brazierLights[i];
    if (fg) {
      fg.group.visible = b.lit;
      if (b.lit) {
        fg.core.scale.y = 0.88 + 0.22 * Math.sin(t * 14 + i * 2);
        fg.core.rotation.y = t * 2.5;
        fg.halo.scale.setScalar(0.92 + 0.16 * Math.sin(t * 11 + i));
      }
    }
    if (lt) {
      lt.intensity = b.lit ? 4.8 + Math.sin(t * 13 + i) * 0.6 : 0.7;
    }
  }

  if (portcullisGateMesh) {
    const targetY = simState.portcullisOpen ? 6.95 : 1.6;
    portcullisGateMesh.position.y = THREE.MathUtils.lerp(
      portcullisGateMesh.position.y,
      targetY,
      1 - Math.exp(-3.2 * dt),
    );
  }

  // Bell Pendulum Physics
  if (bellGroup) {
    const spring = -14.0 * bellSwingAngle - 0.8 * bellSwingVel;
    bellSwingVel += spring * dt;
    bellSwingAngle += bellSwingVel * dt;
    bellGroup.rotation.z = bellSwingAngle;
  }

  // 2. Hero Rig + Sword Trail + Verlet Cape
  const h = simState.hero;
  const isTitlePose = screenMode === "title" || screenMode === "loading";
  const heroVisX = isTitlePose ? 0 : h.x;
  const heroVisY = isTitlePose ? 0 : h.y;
  const heroVisZ = isTitlePose ? 3.4 : h.z;
  const heroVisFacing = isTitlePose ? Math.PI : h.facing;
  if (heroRig) {
    heroRig.group.position.set(heroVisX, heroVisY, heroVisZ);
    heroRig.group.rotation.y = heroVisFacing + Math.PI;
    updateCharacterRig(
      heroRig,
      isTitlePose ? { action: "idle", actionTimer: 0, actionDuration: 1 } : h,
      t,
      dt,
    );

    const bladeSeg = getBladeSegment(heroRig);
    const swingActive =
      !isTitlePose && h.action === "attack" && h.actionTimer < h.actionDuration * 0.78;
    const isGold = h.parryFlashTimer > 0 || h.undertowEmpowerTimer > 0;
    if (isGold) {
      slashTrail.setTint(0xffdf7a, 0xfffaec);
    } else {
      slashTrail.setTint(0x45d2ff, 0xe8fbff);
    }
    slashTrail.update(bladeSeg.hilt, bladeSeg.tip, swingActive, dt);

    const pins = getCapePins(heroRig);
    updateCape(
      heroCape,
      pins,
      { x: heroVisX, y: heroVisY, z: heroVisZ },
      heroVisFacing,
      isTitlePose ? { x: 0, z: 0 } : { x: h.vx, z: h.vz },
      t,
      dt,
      !isTitlePose && h.action === "dash",
    );

    if (heroLight) {
      heroLight.position.set(heroVisX, heroVisY + 2.35, heroVisZ - 0.55);
      heroLight.intensity = h.parryFlashTimer > 0 ? 3.8 : isTitlePose ? 1.85 : 1.1;
      heroLight.color.setHex(h.parryFlashTimer > 0 ? 0xffd76a : 0x62d0ff);
    }
  }

  // 3. Enemies & Telegraphs
  telegraphPool.beginFrame();
  for (const e of simState.enemies) {
    let entry = enemyRigs.get(e.id);
    if (!e.alive) {
      if (entry) {
        entry.deathFade += dt;
        entry.rig.group.position.y -= dt * 0.9;
        entry.rig.group.scale.setScalar(Math.max(0.01, 1 - entry.deathFade * 0.9));
        if (entry.deathFade >= 1.1) {
          scene.remove(entry.rig.group);
          enemyRigs.delete(e.id);
        }
      }
      continue;
    }
    if (!entry) {
      spawnEnemyVisual(e);
      entry = enemyRigs.get(e.id);
    }
    const g = entry.rig.group;
    const distFromHero = Math.abs(e.z - h.z);
    if (distFromHero > 46 && !e.isBoss) {
      g.visible = false;
      continue;
    }
    g.visible = true;
    g.position.set(e.x, e.y, e.z);
    g.rotation.y = e.facing + Math.PI;
    updateCharacterRig(entry.rig, e, t, dt);

    if (entry.bossLight) {
      entry.bossLight.color.setHex(
        simState.bossPhase === 3 ? 0xff5a45 : simState.bossPhase === 2 ? 0x60d8ff : 0x45b8ff,
      );
      entry.bossLight.intensity = e.aiState === "staggered" ? 1.5 : 3.6 + Math.sin(t * 7) * 0.5;
    }

    // Diegetic Combat Telegraphs & Gold Parry Glint
    if (e.aiState === "windup") {
      const prog = 1 - Math.max(0, Math.min(1, e.stateTimer / (e.windupDur || 0.7)));
      telegraphPool.showSector({
        x: e.x,
        y: e.y + 0.22,
        z: e.z,
        yaw: e.facing,
        radius: e.type === "wraith" ? 1.5 : e.attackRange,
        halfAngle: e.type === "wraith" ? Math.PI : Math.PI * 0.45,
        progress: prog,
        inParryWindow: e.inParryWindow,
      });
    } else if (e.aiState === "slam_windup" || e.aiState === "ring_windup") {
      const prog = 1 - Math.max(0, Math.min(1, e.stateTimer / 0.85));
      telegraphPool.showSector({
        x: e.x,
        y: e.y + 0.22,
        z: e.z,
        yaw: e.facing,
        radius: e.aiState === "ring_windup" ? 5.0 : 4.2,
        halfAngle: Math.PI,
        progress: prog,
        inParryWindow: false,
        color: 0x3ec8ff,
      });
    } else if (e.aiState === "charge_telegraph") {
      const prog = 1 - Math.max(0, Math.min(1, e.stateTimer / 0.92));
      telegraphPool.showLane({
        x: e.x,
        y: e.y + 0.22,
        z: e.z,
        yaw: e.facing,
        width: 3.0,
        length: 16.5,
        progress: prog,
        inParryWindow: false,
      });
    }
  }

  // 4. Sync Projectiles
  const liveProjIds = new Set();
  for (const p of simState.projectiles) {
    liveProjIds.add(p.id);
    let m = projectileMeshes.get(p.id);
    if (!m) {
      if (p.kind === "wraith_orb") {
        const grp = new THREE.Group();
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.32, 12, 12),
          new THREE.MeshBasicMaterial({ color: 0x70ecff }),
        );
        const aura = new THREE.Mesh(
          new THREE.SphereGeometry(0.55, 12, 12),
          new THREE.MeshBasicMaterial({
            color: 0x2caeff,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        grp.add(core, aura);
        m = grp;
      } else {
        // boss_water_wave
        const geo = new THREE.TorusGeometry(1.4, 0.26, 8, 18, Math.PI);
        geo.rotateX(Math.PI * 0.5);
        m = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color: 0x7ae2ff,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
      }
      scene.add(m);
      projectileMeshes.set(p.id, m);
    }
    const py = getFloorHeight(p.x, p.z) + (p.kind === "wraith_orb" ? 1.15 : 0.42);
    m.position.set(p.x, py, p.z);
    if (p.kind === "wraith_orb") {
      const col = p.reflected ? 0xffd66e : p.inParryWindow ? 0xffe484 : 0x62e2ff;
      m.children[0].material.color.setHex(col);
      m.children[1].material.color.setHex(col);
      m.scale.setScalar(p.inParryWindow ? 1.32 + Math.sin(t * 24) * 0.14 : 1.0);
      if (p.inParryWindow) {
        telegraphPool.showSector({
          x: p.x,
          y: getFloorHeight(p.x, p.z) + 0.22,
          z: p.z,
          radius: 1.35,
          progress: 0.9,
          inParryWindow: true,
        });
      }
    } else {
      m.rotation.y = Math.atan2(p.vx, p.vz) + Math.PI * 0.5;
      addFloorRipple(p.x, p.z, 0.45);
    }
  }
  for (const [id, m] of projectileMeshes) {
    if (!liveProjIds.has(id)) {
      scene.remove(m);
      projectileMeshes.delete(id);
    }
  }

  // 5. Sync Radiance Cleave Waves
  const liveCleaveIds = new Set();
  for (const cw of simState.cleaveWaves) {
    liveCleaveIds.add(cw.id);
    let m = cleaveWaveMeshes.get(cw.id);
    if (!m) {
      const geo = new THREE.TorusGeometry(1.75, 0.22, 8, 20, Math.PI * 0.78);
      geo.rotateX(Math.PI * 0.5);
      geo.rotateY(Math.PI * 0.11);
      m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: 0x70ebff,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      scene.add(m);
      cleaveWaveMeshes.set(cw.id, m);
    }
    m.position.set(cw.x, getFloorHeight(cw.x, cw.z) + 0.55, cw.z);
    m.rotation.y = Math.atan2(cw.dx, cw.dz) - Math.PI * 0.5;
    addFloorRipple(cw.x, cw.z, 0.55);
  }
  for (const [id, m] of cleaveWaveMeshes) {
    if (!liveCleaveIds.has(id)) {
      scene.remove(m);
      cleaveWaveMeshes.delete(id);
    }
  }

  // 6. Sync Hazards (Boss Lightning & Expanding Tidal Rings)
  const liveHazardIds = new Set();
  for (const hz of simState.hazards) {
    liveHazardIds.add(hz.id);
    if (hz.kind === "lightning_strike") {
      const prog = 1 - Math.max(0, Math.min(1, hz.timer / (hz.duration || 1.15)));
      telegraphPool.showSector({
        x: hz.x,
        y: getFloorHeight(hz.x, hz.z) + 0.22,
        z: hz.z,
        radius: hz.radius || 2.1,
        progress: prog,
        inParryWindow: false,
        color: 0x52d4ff,
      });
    } else if (hz.kind === "tidal_ring" && hz.radius > 0.2) {
      let m = hazardMeshes.get(hz.id);
      if (!m) {
        const geo = new THREE.RingGeometry(0.86, 1.0, 48);
        geo.rotateX(-Math.PI / 2);
        m = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color: 0x62e0ff,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        scene.add(m);
        hazardMeshes.set(hz.id, m);
      }
      m.position.set(hz.x, getFloorHeight(hz.x, hz.z) + 0.24, hz.z);
      m.scale.setScalar(hz.radius);
      m.material.opacity = Math.max(0.15, 0.88 * (1 - hz.radius / hz.maxRadius));
    }
  }
  for (const [id, m] of hazardMeshes) {
    if (!liveHazardIds.has(id)) {
      scene.remove(m);
      hazardMeshes.delete(id);
    }
  }

  // 7. Viaduct Surge Crest Wall Visual
  if (surgeCrestGroup) {
    const s = simState.surge;
    const showWave = (s.phase === "telegraph" || s.phase === "washing") && s.crestHeight > 0.5;
    surgeCrestGroup.visible = showWave;
    if (showWave) {
      surgeCrestGroup.position.set(s.waveX, 1.35 + s.crestHeight * 0.35, -54);
      surgeCrestGroup.scale.set(1.1, Math.max(0.6, s.crestHeight * 0.58), 1.0);
      surgeCrestMat.opacity = s.phase === "washing" ? 0.42 : 0.26;
      if (s.phase === "washing" && Math.random() < 0.65) {
        particles.spawnSpray(s.waveX, 1.85, -38 - Math.random() * 32, 1, 0, 3);
      }
    }
  }

  telegraphPool.update(dt, t);
}

// ---------------------------------------------------------------------------
// HUD & Screen Sync
// ---------------------------------------------------------------------------
function updateHud() {
  const h = simState.hero;
  const zoneObj = ZONES.find((z) => z.id === simState.zone) || ZONES[0];
  el.zoneLabel.textContent =
    simState.ngPlus > 0 ? `${zoneObj.name} · NG+${simState.ngPlus}` : zoneObj.name;

  for (let i = 0; i < 3; i++) {
    el.brazierPips[i].classList.toggle("lit", Boolean(simState.braziers[i]?.lit));
  }

  el.hpFill.style.width = `${Math.max(0, Math.min(100, (h.hp / h.maxHp) * 100))}%`;
  el.hpText.textContent = `${Math.ceil(h.hp)} / ${h.maxHp}`;
  el.stamFill.style.width = `${Math.max(0, Math.min(100, (h.stamina / h.maxStamina) * 100))}%`;
  el.radFill.style.width = `${Math.max(0, Math.min(100, (h.radiance / h.maxRadiance) * 100))}%`;

  // Cleave circular ring
  const circ = 163.36;
  const radFrac = Math.max(0, Math.min(1, h.radiance / h.maxRadiance));
  el.cleaveRing.style.strokeDashoffset = String(circ * (1 - radFrac));
  el.btnCleave.classList.toggle("ready", h.radiance >= 100);

  // Flask
  el.lblFlask.textContent = String(h.flasks);
  el.btnFlask.classList.toggle("empty", h.flasks <= 0);

  // Parry Ready Golden State on Primary Attack Button
  el.btnAttack.classList.toggle("parry-ready", Boolean(h.parryReady));
  el.icoAttack.textContent = h.parryReady ? "✦" : "⚔️";
  el.lblAttack.textContent = h.parryReady ? "PARRY!" : "STRIKE";

  // Blessings mini badges
  if (el.blessBadges.childElementCount !== h.blessings.length) {
    el.blessBadges.innerHTML = h.blessings
      .map((id) => {
        const b = BLESSINGS_BY_ID[id];
        return b ? `<span class="vt-bless-pip" title="${b.name}">${b.icon}</span>` : "";
      })
      .join("");
  }

  // Boss Bar
  const boss = simState.enemies.find((e) => e.isBoss);
  const showBoss = Boolean(boss && boss.alive && (simState.bossActive || simState.zone === "nave"));
  el.bossBar.hidden = !showBoss;
  if (showBoss && boss) {
    el.bossPhase.textContent =
      simState.bossPhase === 3 ? "PHASE III" : simState.bossPhase === 2 ? "PHASE II" : "PHASE I";
    el.bossHpFill.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
    const stagFrac = boss.aiState === "staggered" ? 1 : boss.stagger / boss.staggerMax;
    el.bossStagFill.style.width = `${Math.max(0, Math.min(100, stagFrac * 100))}%`;
  }

  // Contextual Coach Hint
  if (!meta.coachDismissed && screenMode === "playing") {
    let hint = "";
    if (h.parryReady) {
      hint = "✦ GOLDEN GLINT! Tap ⚔️ PARRY now to stun & open a 2.2× Riposte!";
    } else if (simState.zone === "viaduct" && simState.surge.phase === "telegraph") {
      hint = "🌊 TIDAL SURGE incoming! Step onto raised side alcoves or Dash / Wave-Parry!";
    } else if (simState.bossActive && boss?.alive && simState.bossPhase === 1) {
      hint = "🪨 Lure Odran's crimson bull-rush into a cracked Nave Pillar to kneel him!";
    } else if (simState.zone === "courtyard" && simState.stats.kills === 0) {
      hint = "Hold & drag anywhere to move · Tap ⚔️ Strike · Quick-flick to Tide-Dash";
    }
    el.coach.hidden = !hint;
    if (hint) el.coachText.textContent = hint;
  } else {
    el.coach.hidden = true;
  }

  // Zone / Surge transitions
  if (simState.zone !== lastZoneId) {
    lastZoneId = simState.zone;
    showBannerToast(zoneObj.name, "", 2.4);
  }
  if (simState.surge.phase !== lastSurgePhase) {
    lastSurgePhase = simState.surge.phase;
    if (simState.surge.phase === "telegraph" && simState.zone === "viaduct") {
      audio.playSurgeHorn();
      showBannerToast("⚠ TIDAL SURGE INCOMING — SEEK HIGH STONE", "warn", 2.4);
    }
  }
}

function renderBlessingModal() {
  const choices = simState.pendingBlessingChoices;
  if (!choices || choices.length === 0) {
    el.blessingModal.hidden = true;
    return;
  }
  const litCount = simState.braziers.filter((b) => b.lit).length;
  el.blessingTitle.textContent =
    litCount >= 3 ? "Sanctuary Blessing" : `Choose a Tide Blessing (${litCount}/3)`;
  el.blessingCards.innerHTML = "";
  for (const b of choices) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "vt-bless-card";
    btn.innerHTML = `
      <div class="vt-bless-card-ico">${b.icon}</div>
      <div class="vt-bless-card-body">
        <div class="vt-bless-card-head">
          <span class="vt-bless-card-name">${b.name}</span>
          <span class="vt-bless-card-tag">${b.tag}</span>
        </div>
        <div class="vt-bless-card-desc">${b.desc}</div>
      </div>
    `;
    btn.addEventListener("click", () => {
      audio.unlock();
      applyBlessing(simState, b.id);
      el.blessingModal.hidden = true;
      updateHud();
      saveRunCheckpoint(simState);
    });
    el.blessingCards.appendChild(btn);
  }
  el.blessingModal.hidden = false;
}

function syncTitleMeta() {
  el.metaMedals.textContent = String(meta.medals.length);
  el.metaWins.textContent = String(meta.wins);
  el.metaBest.textContent = meta.bestTimeSec ? formatTime(meta.bestTimeSec) : "—";
  const hasSaved = Boolean(loadSavedRun());
  el.btnContinue.hidden = !hasSaved;
  el.btnNgPlus.hidden = meta.wins <= 0;
  el.lblNgTier.textContent = String((meta.highestNgPlus || 0) + 1);
  el.btnBossRush.textContent = meta.bossRushUnlocked ? "⚡ Boss Rush" : "🔒 Boss Rush";
  el.btnBossRush.disabled = !meta.bossRushUnlocked;
  el.btnBossRush.style.opacity = meta.bossRushUnlocked ? "1" : "0.52";
}

function setScreenMode(mode) {
  screenMode = mode;
  const isPlay = mode === "playing";
  el.title.hidden = mode !== "title";
  el.hud.hidden = !(isPlay || mode === "paused");
  el.controls.hidden = !isPlay;
  el.photoBar.hidden = mode !== "photo";
  el.pauseModal.hidden = mode !== "paused";
  if (mode === "title") {
    el.endModal.hidden = true;
    el.blessingModal.hidden = true;
    syncTitleMeta();
  }
}

// ---------------------------------------------------------------------------
// Game Flow Actions
// ---------------------------------------------------------------------------
function startNewRun(mode = "odyssey", ngPlus = 0) {
  audio.unlock();
  simState = createGameState({ seed: Date.now() & 0xfffffff, mode, ngPlus });
  lastZoneId = simState.zone;
  lastSurgePhase = "calm";
  rebuildActorVisualsForRun();
  saveRunCheckpoint(simState);
  el.endModal.hidden = true;
  el.blessingModal.hidden = true;
  setScreenMode("playing");
  updateHud();
  showBannerToast(
    mode === "boss_rush"
      ? "BOSS RUSH · ODRAN AWAITS"
      : ngPlus > 0
        ? `ABYSSAL NG+${ngPlus} BEGINS`
        : "THE SUNKEN CLOISTER",
    "",
    2.4,
  );
}

function continueSavedRun() {
  audio.unlock();
  const saved = loadSavedRun();
  if (!saved) return startNewRun("odyssey", 0);
  simState = saved;
  lastZoneId = simState.zone;
  lastSurgePhase = simState.surge?.phase || "calm";
  rebuildActorVisualsForRun();
  el.endModal.hidden = true;
  setScreenMode("playing");
  updateHud();
  renderBlessingModal();
  showBannerToast("ODYSSEY RESUMED", "", 2.0);
}

function onRunVictory() {
  clearSavedRun();
  const newlyEarned = evalMedals(simState);
  simState.medals = newlyEarned;
  meta.wins += 1;
  meta.bossRushUnlocked = true;
  meta.highestNgPlus = Math.max(meta.highestNgPlus || 0, simState.ngPlus + 1);
  meta.bestParries = Math.max(meta.bestParries || 0, simState.stats.parries);
  if (!meta.bestTimeSec || simState.runTime < meta.bestTimeSec) {
    meta.bestTimeSec = simState.runTime;
  }
  const merged = new Set([...meta.medals, ...newlyEarned]);
  meta.medals = Array.from(merged);
  saveMeta();

  el.endKicker.textContent =
    simState.ngPlus > 0 ? `ABYSSAL NG+${simState.ngPlus} CLEARED` : "SANCTUARY CLEANSED";
  el.endTitle.textContent = "THE TIDE SUBSIDES";
  el.endSub.textContent = `Odran falls beneath the Sunken Bell in ${formatTime(simState.runTime)}.`;
  el.endStats.innerHTML = `
    <div class="vt-stat-box"><div class="lbl">Time</div><div class="val">${formatTime(simState.runTime)}</div></div>
    <div class="vt-stat-box"><div class="lbl">Storm Parries</div><div class="val">${simState.stats.parries}</div></div>
    <div class="vt-stat-box"><div class="lbl">Pillars Shattered</div><div class="val">${simState.stats.pillarsBroken}</div></div>
    <div class="vt-stat-box"><div class="lbl">Ripostes</div><div class="val">${simState.stats.ripostes}</div></div>
  `;
  el.endMedals.innerHTML = newlyEarned
    .map((id) => {
      const m = MEDALS_BY_ID[id];
      return m ? `<span class="vt-medal-chip">${m.icon} ${m.name}</span>` : "";
    })
    .join("");
  el.btnEndPrimary.textContent = `Enter Abyssal NG+${simState.ngPlus + 1}`;
  el.btnEndPrimary.onclick = () => startNewRun("odyssey", simState.ngPlus + 1);
  el.btnEndSecondary.textContent = "Title Screen";
  el.btnEndSecondary.onclick = () => setScreenMode("title");
  setScreenMode("end");
  el.endModal.hidden = false;
}

function onRunDefeat() {
  el.endKicker.textContent = "YOUR LANTERN FLICKERS";
  el.endTitle.textContent = "YOUR LIGHT FADES";
  el.endSub.textContent = simState.checkpointBrazierId
    ? "Rise once more at your kindled Sanctuary Brazier with your Tide Blessings intact."
    : "The storm tide claims the cloister. Rise and face the drowned wardens again.";
  el.endStats.innerHTML = `
    <div class="vt-stat-box"><div class="lbl">Storm Parries</div><div class="val">${simState.stats.parries}</div></div>
    <div class="vt-stat-box"><div class="lbl">Foes Cleared</div><div class="val">${simState.stats.kills}</div></div>
  `;
  el.endMedals.innerHTML = "";
  el.btnEndPrimary.textContent = simState.checkpointBrazierId ? "🔥 Rise at Brazier" : "Rise Again";
  el.btnEndPrimary.onclick = () => {
    audio.unlock();
    respawnAtCheckpoint(simState);
    rebuildActorVisualsForRun();
    saveRunCheckpoint(simState);
    el.endModal.hidden = true;
    setScreenMode("playing");
    updateHud();
  };
  el.btnEndSecondary.textContent = "Title Screen";
  el.btnEndSecondary.onclick = () => setScreenMode("title");
  setScreenMode("end");
  el.endModal.hidden = false;
}

// ---------------------------------------------------------------------------
// Camera Controller (Title Orbit, Portrait Chase, Viaduct Sea Angle, 360° Photo)
// ---------------------------------------------------------------------------
function updateCamera(dt) {
  const t = simTimeVisual;
  if (screenMode === "title" || screenMode === "loading") {
    const orbitAng = t * 0.16;
    const targetPos = new THREE.Vector3(
      Math.sin(orbitAng) * 2.1 + 1.15,
      2.08,
      8.6 + Math.cos(orbitAng) * 0.55,
    );
    const targetLook = new THREE.Vector3(0.0, 1.55, -18.0);
    camCurPos.lerp(targetPos, 1 - Math.exp(-4 * dt));
    camCurLook.lerp(targetLook, 1 - Math.exp(-4 * dt));
    camera.position.copy(camCurPos);
    camera.lookAt(camCurLook);
    camera.fov = 52;
    camera.updateProjectionMatrix();
    return;
  }

  const h = simState.hero;
  if (screenMode === "photo") {
    const dist = photoOrbit.distance;
    const cosP = Math.cos(photoOrbit.pitch);
    const desiredPos = new THREE.Vector3(
      h.x + Math.sin(photoOrbit.yaw) * cosP * dist,
      h.y + 1.4 + Math.sin(photoOrbit.pitch) * dist,
      h.z + Math.cos(photoOrbit.yaw) * cosP * dist,
    );
    const desiredLook = new THREE.Vector3(h.x, h.y + 1.25, h.z);
    camCurPos.lerp(desiredPos, 1 - Math.exp(-10 * dt));
    camCurLook.lerp(desiredLook, 1 - Math.exp(-10 * dt));
    camera.position.copy(camCurPos);
    camera.lookAt(camCurLook);
    camera.fov = 50;
    camera.updateProjectionMatrix();
    return;
  }

  // Portrait Chase Camera
  const boss = simState.enemies.find((e) => e.isBoss && e.alive);
  const inViaduct = simState.zone === "viaduct";
  const inNave = simState.zone === "nave";
  const inBoss = simState.bossActive && Boolean(boss);

  let offsetX = inViaduct ? 4.9 : 0.0;
  let offsetY = inNave || inBoss ? 4.35 : inViaduct ? 6.2 : 6.1;
  let offsetZ = inNave || inBoss ? 10.4 : inViaduct ? 10.2 : 9.4;

  let lookX = h.x;
  let lookY = h.y + (inNave || inBoss ? 2.85 : inViaduct ? 1.85 : 1.45);
  let lookZ = h.z - (inNave || inBoss ? 4.2 : 2.8);

  if (inBoss && boss) {
    lookX = h.x * 0.58 + boss.x * 0.42;
    lookZ = h.z * 0.52 + boss.z * 0.48 - 1.2;
    lookY = h.y + 3.1;
  } else if (inViaduct) {
    lookX = h.x * 0.85 - 0.8;
    lookZ = h.z - 3.4;
  }

  const desiredPos = new THREE.Vector3(h.x + offsetX, h.y + offsetY, h.z + offsetZ);
  const desiredLook = new THREE.Vector3(lookX, lookY, lookZ);

  camCurPos.lerp(desiredPos, 1 - Math.exp(-6.5 * dt));
  camCurLook.lerp(desiredLook, 1 - Math.exp(-7.5 * dt));

  cameraShake = Math.max(0, cameraShake - dt * 2.2);
  cameraFovKick = Math.max(0, cameraFovKick - dt * 18.0);

  const shakeMag = cameraShake * 0.38;
  camera.position.set(
    camCurPos.x + (Math.random() - 0.5) * shakeMag,
    camCurPos.y + (Math.random() - 0.5) * shakeMag * 0.7,
    camCurPos.z + (Math.random() - 0.5) * shakeMag,
  );
  camera.lookAt(camCurLook);

  const nextFov = 52 + cameraFovKick;
  if (Math.abs(camera.fov - nextFov) > 0.05) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------------------
// Input Handling (One-Thumb Tap/Drag/Flick + Thumb-Arc Buttons + Keyboard)
// ---------------------------------------------------------------------------
function bindEvents() {
  const onFirstGesture = () => audio.unlock();
  window.addEventListener("pointerdown", onFirstGesture, { passive: true });
  window.addEventListener("keydown", onFirstGesture, { passive: true });

  // Canvas Unified Gesture Handler
  el.canvas.addEventListener("pointerdown", (e) => {
    if (screenMode === "photo") {
      photoOrbit.pointerId = e.pointerId;
      photoOrbit.lastX = e.clientX;
      photoOrbit.lastY = e.clientY;
      el.canvas.setPointerCapture?.(e.pointerId);
      return;
    }
    if (screenMode !== "playing") return;
    if (stickState.pointerId !== null) return;
    stickState.pointerId = e.pointerId;
    stickState.startX = e.clientX;
    stickState.startY = e.clientY;
    stickState.curX = e.clientX;
    stickState.curY = e.clientY;
    stickState.startTime = performance.now();
    stickState.dragging = false;
    el.canvas.setPointerCapture?.(e.pointerId);
  });

  el.canvas.addEventListener("pointermove", (e) => {
    if (screenMode === "photo" && e.pointerId === photoOrbit.pointerId) {
      const dx = e.clientX - photoOrbit.lastX;
      const dy = e.clientY - photoOrbit.lastY;
      photoOrbit.lastX = e.clientX;
      photoOrbit.lastY = e.clientY;
      photoOrbit.yaw -= dx * 0.0085;
      photoOrbit.pitch = THREE.MathUtils.clamp(photoOrbit.pitch + dy * 0.007, 0.06, 1.28);
      return;
    }
    if (screenMode !== "playing" || e.pointerId !== stickState.pointerId) return;
    stickState.curX = e.clientX;
    stickState.curY = e.clientY;
    const dx = e.clientX - stickState.startX;
    const dy = e.clientY - stickState.startY;
    const dist = Math.hypot(dx, dy);

    if (dist > 14) {
      stickState.dragging = true;
      const maxR = 46;
      const clamped = Math.min(dist, maxR);
      const nx = (dx / dist) * (clamped / maxR);
      const ny = (dy / dist) * (clamped / maxR);
      stickState.moveX = nx;
      stickState.moveZ = ny;

      el.stick.hidden = false;
      el.stick.style.left = `${stickState.startX}px`;
      el.stick.style.top = `${stickState.startY}px`;
      el.stickKnob.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
    }
  });

  function endCanvasPointer(e) {
    if (screenMode === "photo" && e.pointerId === photoOrbit.pointerId) {
      photoOrbit.pointerId = null;
      return;
    }
    if (e.pointerId !== stickState.pointerId) return;
    const dtMs = performance.now() - stickState.startTime;
    const dx = e.clientX - stickState.startX;
    const dy = e.clientY - stickState.startY;
    const dist = Math.hypot(dx, dy);

    if (screenMode === "playing") {
      if (dist < 14 && dtMs < 240) {
        inputQueue.attack = true;
      } else if (dist > 34 && dtMs < 210) {
        stickState.moveX = dx / dist;
        stickState.moveZ = dy / dist;
        inputQueue.dash = true;
      }
    }

    stickState.pointerId = null;
    stickState.dragging = false;
    stickState.moveX = 0;
    stickState.moveZ = 0;
    el.stick.hidden = true;
  }

  el.canvas.addEventListener("pointerup", endCanvasPointer);
  el.canvas.addEventListener("pointercancel", endCanvasPointer);

  // Thumb-Arc Action Buttons (prevent canvas steal)
  function wireActionBtn(btn, actionKey) {
    const trigger = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      audio.unlock();
      if (screenMode === "playing") inputQueue[actionKey] = true;
    };
    btn.addEventListener("pointerdown", trigger);
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
    });
  }

  wireActionBtn(el.btnAttack, "attack");
  wireActionBtn(el.btnDash, "dash");
  wireActionBtn(el.btnCleave, "cleave");
  wireActionBtn(el.btnFlask, "flask");

  el.btnCoachClose.addEventListener("click", () => {
    meta.coachDismissed = true;
    saveMeta();
    el.coach.hidden = true;
  });

  // Pause / Menu / Guide / Photo Buttons
  el.btnMenu.addEventListener("click", () => {
    if (screenMode === "playing") {
      updateSoundButton();
      applyQualitySetting(meta.quality);
      setScreenMode("paused");
    }
  });
  el.btnPauseClose.addEventListener("click", () => setScreenMode("playing"));
  el.btnResume.addEventListener("click", () => setScreenMode("playing"));
  el.btnPhotoMode.addEventListener("click", () => {
    photoOrbit.yaw = simState.hero.facing + Math.PI - 0.45;
    photoOrbit.pitch = 0.28;
    photoOrbit.distance = Number(el.photoZoom.value) || 9.5;
    setScreenMode("photo");
  });
  el.photoZoom.addEventListener("input", () => {
    photoOrbit.distance = Number(el.photoZoom.value) || 9.5;
  });
  el.btnPhotoFlash.addEventListener("click", () => {
    lightningSys.triggerBolt(simState.hero.x + (Math.random() - 0.5) * 14, simState.hero.z - 16);
    audio.playThunder();
  });
  el.btnPhotoExit.addEventListener("click", () => setScreenMode("playing"));

  el.btnSoundToggle.addEventListener("click", () => {
    meta.soundEnabled = !meta.soundEnabled;
    audio.setMuted(!meta.soundEnabled);
    saveMeta();
    updateSoundButton();
  });

  el.btnQualityToggle.addEventListener("click", () => {
    const order = ["auto", "ultra", "high", "perf"];
    meta.quality = order[(order.indexOf(meta.quality) + 1) % order.length];
    saveMeta();
    applyQualitySetting(meta.quality);
  });

  el.btnRestartCheckpoint.addEventListener("click", () => {
    respawnAtCheckpoint(simState);
    rebuildActorVisualsForRun();
    saveRunCheckpoint(simState);
    setScreenMode("playing");
    updateHud();
  });
  el.btnQuitTitle.addEventListener("click", () => {
    saveRunCheckpoint(simState);
    setScreenMode("title");
  });

  // Title Buttons
  el.btnContinue.addEventListener("click", continueSavedRun);
  el.btnNewOdyssey.addEventListener("click", () => startNewRun("odyssey", 0));
  el.btnNgPlus.addEventListener("click", () =>
    startNewRun("odyssey", (meta.highestNgPlus || 0) + 1),
  );
  el.btnBossRush.addEventListener("click", () => {
    if (meta.bossRushUnlocked) startNewRun("boss_rush", 0);
  });

  function openGuide(fromMode) {
    pauseReturnMode = fromMode;
    el.guideModal.hidden = false;
  }
  function closeGuide() {
    el.guideModal.hidden = true;
  }
  el.btnHowTo.addEventListener("click", () => openGuide("title"));
  el.btnPauseGuide.addEventListener("click", () => openGuide("paused"));
  el.btnGuideClose.addEventListener("click", closeGuide);
  el.btnGuideOk.addEventListener("click", closeGuide);

  // Keyboard Support for Desktop Testing & Play
  window.addEventListener("keydown", (e) => {
    keysHeld.add(e.code);
    if (e.code === "KeyP" && (screenMode === "playing" || screenMode === "photo")) {
      if (screenMode === "playing") {
        photoOrbit.yaw = simState.hero.facing + Math.PI - 0.45;
        setScreenMode("photo");
      } else {
        setScreenMode("playing");
      }
      return;
    }
    if (e.code === "Escape") {
      if (!el.guideModal.hidden) {
        closeGuide();
      } else if (screenMode === "playing") {
        updateSoundButton();
        applyQualitySetting(meta.quality);
        setScreenMode("paused");
      } else if (screenMode === "paused" || screenMode === "photo") {
        setScreenMode("playing");
      }
      return;
    }
    if (screenMode !== "playing") return;
    if (e.code === "KeyJ") inputQueue.attack = true;
    else if (e.code === "Space") {
      e.preventDefault();
      inputQueue.dash = true;
    } else if (e.code === "KeyQ" || e.code === "KeyE") inputQueue.cleave = true;
    else if (e.code === "KeyR") inputQueue.flask = true;
  });
  window.addEventListener("keyup", (e) => {
    keysHeld.delete(e.code);
  });

  window.addEventListener("resize", handleResize);
}

function getKeyboardMove() {
  let mx = 0;
  let mz = 0;
  if (keysHeld.has("KeyA") || keysHeld.has("ArrowLeft")) mx -= 1;
  if (keysHeld.has("KeyD") || keysHeld.has("ArrowRight")) mx += 1;
  if (keysHeld.has("KeyW") || keysHeld.has("ArrowUp")) mz -= 1;
  if (keysHeld.has("KeyS") || keysHeld.has("ArrowDown")) mz += 1;
  return { mx, mz };
}

function handleResize() {
  if (!renderer || !camera || !postfx) return;
  const w = Math.max(2, window.innerWidth);
  const h = Math.max(2, window.innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postfx.resize(w, h, window.devicePixelRatio || 1);
}

// ---------------------------------------------------------------------------
// Main Animation & Simulation Loop
// ---------------------------------------------------------------------------
let lastFrameMs = 0;

function gatherLightsForWater() {
  const arr = [];
  for (let i = 0; i < simState.braziers.length; i++) {
    const b = simState.braziers[i];
    if (b.lit) {
      arr.push({ pos: { x: b.x, y: b.y + 1.8, z: b.z }, color: 0x52d4ff, intensity: 2.2 });
    }
  }
  arr.push({
    pos: { x: simState.hero.x, y: simState.hero.y + 1.6, z: simState.hero.z },
    color: simState.hero.parryFlashTimer > 0 ? 0xffd76a : 0x5ec6ff,
    intensity: 1.4,
  });
  arr.push({
    pos: { x: 0, y: 10.6, z: -125.0 },
    color: 0x56c6ff,
    intensity: 2.6,
  });
  const boss = simState.enemies.find((e) => e.isBoss && e.alive);
  if (boss) {
    arr.push({
      pos: { x: boss.x, y: boss.y + 2.6, z: boss.z },
      color: simState.bossPhase === 3 ? 0xff6248 : 0x4cc4ff,
      intensity: 2.1,
    });
  }
  return arr;
}

function tick(nowMs) {
  requestAnimationFrame(tick);
  if (!lastFrameMs) lastFrameMs = nowMs;
  const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  simTimeVisual += rawDt;

  if (toastTimer > 0) {
    toastTimer -= rawDt;
    if (toastTimer <= 0) {
      el.bannerToast.hidden = true;
    }
  }

  // Ambient storm lightning
  lightningSys.update(rawDt);
  const lIntensity = lightningSys.getIntensity();
  if (lIntensity > 0.85 && screenMode === "playing") {
    // Periodic natural lightning flash subtle audio
  }

  // Adaptive quality monitor during first 3 seconds of active play
  if (screenMode === "playing" && meta.quality === "auto" && !autoQualityEvaluated) {
    fpsSamples.push(rawDt);
    if (fpsSamples.length >= 120) {
      autoQualityEvaluated = true;
      const avgDt = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
      if (avgDt > 0.036) {
        postfx.setQuality("perf");
        particles.setQuality("perf");
      }
    }
  }

  // Step deterministic core simulation while playing
  if (screenMode === "playing") {
    const kb = getKeyboardMove();
    const moveX = stickState.dragging ? stickState.moveX : kb.mx;
    const moveZ = stickState.dragging ? stickState.moveZ : kb.mz;

    const frameInput = {
      moveX,
      moveZ,
      attack: inputQueue.attack,
      dash: inputQueue.dash,
      cleave: inputQueue.cleave,
      flask: inputQueue.flask,
      kindle: inputQueue.kindle,
      pickBlessingId: inputQueue.pickBlessingId,
    };

    inputQueue.attack = false;
    inputQueue.dash = false;
    inputQueue.cleave = false;
    inputQueue.flask = false;
    inputQueue.kindle = false;
    inputQueue.pickBlessingId = null;

    const { events } = stepSim(simState, frameInput, rawDt);
    processSimEvents(events);

    if (simState.pendingBlessingChoices && el.blessingModal.hidden) {
      renderBlessingModal();
    }
    updateHud();
    audio.setZoneMix(
      simState.zone,
      simState.surge.phase === "washing" ? 1.0 : 0.4,
      simState.bossActive,
    );
  } else if (screenMode === "title") {
    // Live title pose & cloth physics handled inside syncVisualEntities(rawDt)
  }

  // Update world atmosphere, shaders, ships, actors, particles, camera & postfx
  syncVisualEntities(rawDt);

  if (dirLight && keyLightTarget) {
    const focusZ = screenMode === "title" ? -10 : simState.hero.z;
    const focusX = screenMode === "title" ? 0 : simState.hero.x;
    keyLightTarget.position.set(focusX, 1.0, focusZ);
    dirLight.position.set(focusX - 18, 29, focusZ - 26);
    dirLight.intensity = 2.0 + lIntensity * 2.1;
  }

  for (const s of floatingShips) {
    const wy = evalOceanHeight(s.x, s.z, simTimeVisual);
    s.mesh.position.y = wy + 0.15;
    s.mesh.rotation.x = s.basePitch + Math.sin(simTimeVisual * 1.4 + s.x) * 0.08;
    s.mesh.rotation.z = s.baseRoll + Math.cos(simTimeVisual * 1.1 + s.z) * 0.1;
  }

  updateCamera(rawDt);

  const waterTime = screenMode === "playing" ? simState.time : simTimeVisual;
  const lightsArr = gatherLightsForWater();
  updateOcean(oceanMesh, simTimeVisual, lIntensity, simState.surge, camera.position);
  updateFloodWater(courtyardWater, waterTime, camera.position, lIntensity, lightsArr);
  updateFloodWater(naveWater, waterTime, camera.position, lIntensity, lightsArr);
  updateStormSkyDome(skyDome, simTimeVisual, lIntensity);
  godRays.update(simTimeVisual, lIntensity);
  particles.update(rawDt, simTimeVisual, camera.position);

  const lowHpRatio =
    screenMode === "playing"
      ? Math.max(0, 1 - simState.hero.hp / Math.max(1, simState.hero.maxHp * 0.35))
      : 0;
  postfx.render(rawDt, lowHpRatio);
}

// ---------------------------------------------------------------------------
// Boot & Renderer Initialization
// ---------------------------------------------------------------------------
async function boot() {
  renderer = new THREE.WebGLRenderer({
    canvas: el.canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060b16);
  scene.fog = new THREE.FogExp2(0x091326, 0.0085);
  scene.environment = createStormEnvMap(renderer);

  camera = new THREE.PerspectiveCamera(
    52,
    Math.max(2, window.innerWidth) / Math.max(2, window.innerHeight),
    0.25,
    380,
  );

  // Rich moody storm lighting (moonlight + cool sky hemisphere + warm rim + rose window light)
  const hemi = new THREE.HemisphereLight(0x5b82c4, 0x16243b, 1.15);
  scene.add(hemi);

  keyLightTarget = new THREE.Object3D();
  scene.add(keyLightTarget);
  dirLight = new THREE.DirectionalLight(0xa8ccff, 2.0);
  dirLight.position.set(-18, 29, -26);
  dirLight.target = keyLightTarget;
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 95;
  dirLight.shadow.camera.left = -22;
  dirLight.shadow.camera.right = 22;
  dirLight.shadow.camera.top = 24;
  dirLight.shadow.camera.bottom = -24;
  dirLight.shadow.bias = -0.0005;
  scene.add(dirLight);

  const rimLight = new THREE.DirectionalLight(0x88bef8, 1.05);
  rimLight.position.set(14, 14, 24);
  scene.add(rimLight);

  const roseFill = new THREE.PointLight(0x52c8ff, 5.5, 42, 1.2);
  roseFill.position.set(0, 9.5, -118);
  scene.add(roseFill);

  postfx = createPostFX(renderer, scene, camera);
  handleResize();

  // Load all 42 Blender GLBs
  assets = await loadAllAssets((fraction, _key, completed, total) => {
    loadedCount = completed;
    const pct = Math.round(fraction * 100);
    el.progressFill.style.width = `${pct}%`;
    el.loadingCount.textContent = `${completed} / ${total}`;
  });
  loadedCount = Object.keys(assets).length;

  buildStaticWorld();
  initHeroVisual();
  rebuildActorVisualsForRun();
  applyQualitySetting(meta.quality);
  updateSoundButton();
  bindEvents();

  // Fade loading card out to reveal the live animated 3D Title Screen
  setScreenMode("title");
  el.loading.style.opacity = "0";
  setTimeout(() => {
    el.loading.hidden = true;
  }, 450);

  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// Inspection & Test Hook (read-only state + deterministic E2E helpers)
// ---------------------------------------------------------------------------
window.__vesper = {
  getState: () => ({
    screenMode,
    zone: simState.zone,
    status: simState.status,
    time: simState.time,
    runTime: simState.runTime,
    portcullisOpen: simState.portcullisOpen,
    bossActive: simState.bossActive,
    bossPhase: simState.bossPhase,
    pendingBlessingChoices: simState.pendingBlessingChoices,
    hero: { ...simState.hero },
    surge: { ...simState.surge },
    stats: { ...simState.stats },
    braziers: simState.braziers.map((b) => ({ id: b.id, lit: b.lit })),
    enemies: simState.enemies.map((e) => ({
      id: e.id,
      type: e.type,
      alive: e.alive,
      hp: e.hp,
      maxHp: e.maxHp,
      aiState: e.aiState,
      inParryWindow: e.inParryWindow,
      x: e.x,
      z: e.z,
    })),
    destructibles: simState.destructibles.map((d) => ({
      id: d.id,
      kind: d.kind,
      intact: d.intact,
      hp: d.hp,
      x: d.x,
      z: d.z,
    })),
  }),
  getMetrics: () => {
    const pStats = postfx?.getStats?.() ?? { calls: 0, triangles: 0 };
    return {
      loadedAssets: loadedCount,
      drawCalls: pStats.calls || renderer?.info?.render?.calls || 0,
      triangles: pStats.triangles || renderer?.info?.render?.triangles || 0,
      meta: { ...meta },
    };
  },
  teleportToZone: (target) => {
    simState.pendingBlessingChoices = null;
    el.blessingModal.hidden = true;
    if (target === "courtyard") {
      simState.hero.x = 0;
      simState.hero.z = 5.5;
    } else if (target === "brazier1") {
      for (const e of simState.enemies) {
        if (e.zone === "courtyard") {
          e.alive = false;
          e.hp = 0;
        }
      }
      simState.hero.x = 0;
      simState.hero.z = -23.5;
    } else if (target === "viaduct") {
      simState.hero.x = 0;
      simState.hero.z = -54.0;
    } else if (target === "nave") {
      simState.portcullisOpen = true;
      simState.hero.x = 0;
      simState.hero.z = -89.5;
    } else if (target === "boss") {
      simState.portcullisOpen = true;
      simState.hero.x = 0;
      simState.hero.z = -98.5;
      simState.bossActive = true;
      simState.bossLocked = true;
      const boss = simState.enemies.find((e) => e.isBoss);
      if (boss) {
        boss.awake = true;
        boss.aiState = "chase";
        boss.x = 0;
        boss.z = -108.0;
      }
    }
    simState.hero.y = getFloorHeight(simState.hero.x, simState.hero.z);
    simState.zone =
      simState.hero.z > -32 ? "courtyard" : simState.hero.z > -78 ? "viaduct" : "nave";
    updateCamera(2.0);
    updateHud();
  },
  positionAtPillar: (id = "pil_c1") => {
    const pil = simState.destructibles.find((d) => d.id === id && d.intact);
    if (!pil) return false;
    simState.hero.x = pil.x - 1.85;
    simState.hero.z = pil.z;
    simState.hero.y = getFloorHeight(simState.hero.x, simState.hero.z);
    simState.hero.facing = Math.PI * 0.5;
    return true;
  },
  triggerLightning: () => {
    lightningSys?.triggerBolt(simState.hero.x, simState.hero.z - 14);
  },
  setPhotoMode: (enabled) => {
    if (enabled) {
      photoOrbit.yaw = simState.hero.facing + Math.PI - 0.52;
      photoOrbit.pitch = 0.28;
      photoOrbit.distance = 8.2;
      setScreenMode("photo");
    } else {
      setScreenMode("playing");
    }
  },
  forceParryWindow: () => {
    const target =
      simState.enemies.find((e) => e.alive && !e.isBoss) || simState.enemies.find((e) => e.alive);
    if (!target) return false;
    target.awake = true;
    target.x = simState.hero.x;
    target.z = simState.hero.z - 2.3;
    target.y = getFloorHeight(target.x, target.z);
    target.aiState = "windup";
    target.stateTimer = 0.16;
    target.inParryWindow = true;
    simState.hero.parryReady = true;
    updateHud();
    return true;
  },
  triggerVictory: () => {
    simState.hero.action = "idle";
    simState.hero.stamina = simState.hero.maxStamina;
    const boss = simState.enemies.find((e) => e.isBoss);
    if (boss) {
      boss.hp = 1;
      boss.x = simState.hero.x;
      boss.z = simState.hero.z - 2.2;
      boss.y = getFloorHeight(boss.x, boss.z);
    }
    inputQueue.attack = true;
  },
};

boot().catch((err) => {
  console.error("Vesper Tide boot error:", err);
  if (el.loadingSub) {
    el.loadingSub.textContent = `Boot failed: ${err?.message || err}`;
  }
});
