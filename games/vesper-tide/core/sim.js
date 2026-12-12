/**
 * Vesper Tide — Pure Deterministic Core Simulation
 * 100% Pure ESM: zero DOM, window, or Three.js dependencies.
 */

import { BLESSINGS, BLESSINGS_BY_ID, ENEMY_DEFS, MEDALS } from "./content.js";
import {
  WORLD_LAYOUT,
  FLOOD_WATER_Y_COURTYARD,
  FLOOD_WATER_Y_NAVE,
  evalSurgeState,
  getFloorHeight,
  getZoneForZ,
  isOnRefuge,
  clampToWalkable,
} from "./world.js";

export const COMBO_STEPS = [
  null,
  {
    step: 1,
    damage: 24,
    duration: 0.36,
    hitAt: 0.12,
    stagger: 16,
    lunge: 1.0,
    range: 3.35,
    arcCos: -0.15,
    radianceGain: 12,
    staminaCost: 14,
  },
  {
    step: 2,
    damage: 30,
    duration: 0.38,
    hitAt: 0.13,
    stagger: 20,
    lunge: 1.2,
    range: 3.45,
    arcCos: -0.05,
    radianceGain: 14,
    staminaCost: 16,
  },
  {
    step: 3,
    damage: 46,
    duration: 0.48,
    hitAt: 0.17,
    stagger: 28,
    lunge: 1.65,
    range: 3.85,
    arcCos: 0.05,
    radianceGain: 18,
    staminaCost: 20,
  },
];

export const BASE_HERO_HP = 100;
export const BASE_HERO_STAMINA = 100;
export const BASE_HERO_FLASKS = 3;
export const HERO_WALK_SPEED = 6.2;
export const STAMINA_REGEN_PER_SEC = 26;
export const ATTACK_STAMINA_COST = 14;
export const DASH_STAMINA_COST = 24;
export const GALE_DASH_STAMINA_COST = 15;
export const MAGNETISM_RANGE = 4.8;
export const PARRY_ENEMY_RANGE = 4.4;
export const PARRY_ORB_RANGE = 3.6;

/** Normalize seed to a non-zero 32-bit unsigned integer. */
export function normalizeSeed(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return seed >>> 0 || 0x9e3779b9;
  }
  const str = String(seed ?? 1337);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 0x9e3779b9;
}

/** Standalone Mulberry32 PRNG factory. */
export function mulberry32(seed) {
  let s = normalizeSeed(seed);
  return function next() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextRand(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(state.rngState ^ (state.rngState >>> 15), state.rngState | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function hasBlessing(state, blessingId) {
  return state.hero.blessings.includes(blessingId);
}

export function getParryWindow(state, baseWindow = 0.28) {
  return baseWindow + (hasBlessing(state, "iron_vigil") ? 0.08 : 0);
}

function isHeroInWater(x, z, y, onRefuge) {
  if (z >= -28) {
    return y < FLOOD_WATER_Y_COURTYARD;
  }
  if (z >= -34) {
    return false;
  }
  if (z >= -78) {
    return !onRefuge;
  }
  return y < FLOOD_WATER_Y_NAVE;
}

function buildEnemyFromSpawn(spawn, ngPlus, alreadyCleared = false) {
  const def = ENEMY_DEFS[spawn.type];
  const hpScale = 1 + 0.35 * ngPlus;
  const dmgScale = 1 + 0.2 * ngPlus;
  const maxHp = Math.round(def.hp * hpScale);
  const damage = Math.round(def.damage * dmgScale);

  return {
    id: spawn.id,
    type: spawn.type,
    name: def.name,
    zone: spawn.zone,
    isBoss: Boolean(spawn.isBoss),
    spawnX: spawn.x,
    spawnZ: spawn.z,
    wakeZ: spawn.wakeZ,
    x: spawn.x,
    y: getFloorHeight(spawn.x, spawn.z),
    z: spawn.z,
    vx: 0,
    vz: 0,
    facing: 0, // facing south (+Z) toward approaching hero
    radius: def.radius,
    speed: def.speed,
    attackRange: def.attackRange,
    windupDur: def.windupDur,
    parryDur: def.parryDur,
    recoverDur: def.recoverDur,
    hp: alreadyCleared ? 0 : maxHp,
    maxHp,
    damage,
    stagger: 0,
    staggerMax: def.staggerMax,
    alive: !alreadyCleared,
    awake: false,
    aiState: "idle", // "idle" | "chase" | "windup" | "recover" | "staggered" | "charge_telegraph" | "charge" | "slam_windup" | "lightning_windup" | "ring_windup" | "dead"
    stateTimer: 0,
    attackCooldown: 0.35,
    staggeredTimer: 0,
    riposteReady: false,
    inParryWindow: false,
    pendingMoveKind: null, // for boss: "sweep" | "slam" | "charge" | "lightning" | "tidal_ring"
    sweepComboLeft: 0,
    chargeDirX: 0,
    chargeDirZ: 1,
    chargeStartX: 0,
    chargeStartZ: 0,
    chargeEndX: 0,
    chargeEndZ: 0,
    chargeHitHero: false,
    bossAttackSeq: 0,
    lastHitByAttackId: -1,
  };
}

function buildDestructible(d) {
  return {
    id: d.id,
    kind: d.kind,
    zone: d.zone,
    x: d.x,
    y: getFloorHeight(d.x, d.z),
    z: d.z,
    radius: d.radius,
    hp: d.hp,
    maxHp: d.hp,
    intact: true,
    fallDirX: 0,
    fallDirZ: -1,
    shatteredAt: null,
    lastHitByAttackId: -1,
  };
}

function buildBrazier(b, lit = false) {
  return {
    id: b.id,
    zone: b.zone,
    name: b.name,
    x: b.x,
    y: b.y,
    z: b.z,
    radius: b.radius,
    lit,
  };
}

function drawBlessingChoices(state, count = 3) {
  const pool = BLESSINGS.filter((b) => !state.hero.blessings.includes(b.id));
  if (pool.length === 0) return null;
  const copy = pool.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(state) * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, Math.min(count, copy.length)).map((b) => ({ ...b }));
}

export function applyBlessing(state, blessingId) {
  const blessing = BLESSINGS_BY_ID[blessingId];
  state.pendingBlessingChoices = null;
  if (!blessing) {
    return { applied: false, reason: "unknown_blessing" };
  }
  if (state.hero.blessings.includes(blessingId)) {
    return { applied: false, reason: "already_owned" };
  }
  state.hero.blessings.push(blessingId);
  if (blessingId === "iron_vigil") {
    state.hero.maxHp += 35;
    state.hero.hp = Math.min(state.hero.maxHp, state.hero.hp + 35);
  } else if (blessingId === "vesper_chalice") {
    state.hero.maxFlasks += 1;
    state.hero.flasks = Math.min(state.hero.maxFlasks, state.hero.flasks + 1);
  }
  return { applied: true, blessing: { ...blessing } };
}

export function createGameState({ seed = 1337, mode = "odyssey", ngPlus = 0 } = {}) {
  const normalizedSeed = normalizeSeed(seed);
  const cleanMode = mode === "boss_rush" ? "boss_rush" : "odyssey";
  const cleanNgPlus = Math.max(0, Math.floor(Number(ngPlus) || 0));

  const isBossRush = cleanMode === "boss_rush";
  const startPos = isBossRush
    ? { x: 0, z: -84.0 }
    : { x: WORLD_LAYOUT.heroSpawn.x, z: WORLD_LAYOUT.heroSpawn.z };

  const startY = getFloorHeight(startPos.x, startPos.z);
  const startOnRefuge = isOnRefuge(startPos.x, startPos.z);

  const state = {
    version: 1,
    seed: normalizedSeed,
    rngState: normalizedSeed,
    mode: cleanMode,
    ngPlus: cleanNgPlus,
    status: "playing", // "playing" | "victory" | "defeat"
    time: 0,
    runTime: 0,
    hitStop: 0,
    nextEntityId: 1,
    zone: getZoneForZ(startPos.z),
    portcullisOpen: isBossRush,
    bossLocked: false,
    bossActive: false,
    bossPhase: 1,
    checkpointBrazierId: isBossRush ? "brazier_3" : null,
    pendingBlessingChoices: null,
    surge: {
      phase: "calm",
      progress: 0,
      waveX: -24,
      crestHeight: 0.4,
      zMin: -72,
      zMax: -36,
      inParryWindow: false,
      hitThisCycle: false,
      parriedThisCycle: false,
    },
    hero: {
      x: startPos.x,
      y: startY,
      z: startPos.z,
      vx: 0,
      vz: 0,
      facing: Math.PI, // facing north (-Z) toward cathedral & Odran
      radius: 0.55,
      hp: BASE_HERO_HP,
      maxHp: BASE_HERO_HP,
      stamina: BASE_HERO_STAMINA,
      maxStamina: BASE_HERO_STAMINA,
      staminaRegenDelay: 0,
      radiance: 0,
      maxRadiance: 100,
      flasks: BASE_HERO_FLASKS,
      maxFlasks: BASE_HERO_FLASKS,
      blessings: [],
      action: "idle",
      actionTimer: 0,
      actionDuration: 0,
      comboStep: 0,
      comboWindowTimer: 0,
      attackHasHit: false,
      attackId: 0,
      bufferedAttack: false,
      bufferedDash: false,
      bufferedCleave: false,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: -1,
      dashEvadedThreat: false,
      invulnTimer: 0,
      poiseTimer: 0,
      undertowEmpowerTimer: 0,
      parryFlashTimer: 0,
      parryReady: false,
      hurtTimer: 0,
      footstepWaterTimer: 0,
      onRefuge: startOnRefuge,
      inWater: isHeroInWater(startPos.x, startPos.z, startY, startOnRefuge),
    },
    enemies: WORLD_LAYOUT.spawns.map((s) =>
      buildEnemyFromSpawn(s, cleanNgPlus, isBossRush && !s.isBoss),
    ),
    destructibles: WORLD_LAYOUT.destructibles.map(buildDestructible),
    braziers: WORLD_LAYOUT.braziers.map((b) => buildBrazier(b, isBossRush)),
    projectiles: [],
    hazards: [],
    cleaveWaves: [],
    stats: {
      parries: 0,
      waveParries: 0,
      orbParries: 0,
      ripostes: 0,
      kills: 0,
      pillarsBroken: 0,
      urnsBroken: 0,
      barricadesBroken: 0,
      cleavesUsed: 0,
      flasksUsed: 0,
      damageDealt: 0,
      damageTaken: 0,
      bossDamageTaken: 0,
      bossAttemptDamageTaken: 0,
      deaths: 0,
    },
    medals: [],
  };

  if (isBossRush) {
    // Grant 2 deterministic starter Tide Blessings in Boss Rush
    const starterPool = BLESSINGS.slice();
    for (let i = starterPool.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand(state) * (i + 1));
      const tmp = starterPool[i];
      starterPool[i] = starterPool[j];
      starterPool[j] = tmp;
    }
    applyBlessing(state, starterPool[0].id);
    applyBlessing(state, starterPool[1].id);
    state.hero.hp = state.hero.maxHp;
    state.hero.flasks = state.hero.maxFlasks;
  }

  return state;
}

export function evalMedals(state) {
  const earned = [];
  if (state.status === "victory") {
    earned.push("cathedral_cleansed");
  }
  if (state.stats.parries >= 5) {
    earned.push("storm_parry_master");
  }
  if (state.stats.pillarsBroken >= 4) {
    earned.push("iconoclast");
  }
  if (state.status === "victory" && state.stats.bossAttemptDamageTaken === 0) {
    earned.push("untouched_vespers");
  }
  if (state.status === "victory" && state.runTime < 240) {
    earned.push("speed_pilgrim");
  }
  if (state.status === "victory" && state.ngPlus >= 1) {
    earned.push("abyssal_ascendant");
  }
  return earned.filter((id) => MEDALS.some((m) => m.id === id));
}

export function respawnAtCheckpoint(state) {
  const brazier = state.checkpointBrazierId
    ? state.braziers.find((b) => b.id === state.checkpointBrazierId)
    : null;
  const spawn = brazier
    ? { x: brazier.x, z: brazier.z }
    : { x: WORLD_LAYOUT.heroSpawn.x, z: WORLD_LAYOUT.heroSpawn.z };

  const hero = state.hero;
  hero.x = spawn.x;
  hero.z = spawn.z;
  hero.y = getFloorHeight(hero.x, hero.z);
  hero.vx = 0;
  hero.vz = 0;
  hero.facing = Math.PI;
  hero.hp = hero.maxHp;
  hero.stamina = hero.maxStamina;
  hero.staminaRegenDelay = 0;
  hero.flasks = hero.maxFlasks;
  hero.action = "idle";
  hero.actionTimer = 0;
  hero.actionDuration = 0;
  hero.comboStep = 0;
  hero.comboWindowTimer = 0;
  hero.attackHasHit = false;
  hero.bufferedAttack = false;
  hero.bufferedDash = false;
  hero.bufferedCleave = false;
  hero.dashCooldown = 0;
  hero.invulnTimer = 0.5;
  hero.poiseTimer = 0;
  hero.undertowEmpowerTimer = 0;
  hero.parryFlashTimer = 0;
  hero.parryReady = false;
  hero.hurtTimer = 0;
  hero.onRefuge = isOnRefuge(hero.x, hero.z);
  hero.inWater = isHeroInWater(hero.x, hero.z, hero.y, hero.onRefuge);

  state.status = "playing";
  state.hitStop = 0;
  state.bossLocked = false;
  state.bossActive = false;
  state.bossPhase = 1;
  state.pendingBlessingChoices = null;
  state.projectiles = [];
  state.hazards = [];
  state.cleaveWaves = [];
  state.zone = getZoneForZ(hero.z);
  state.stats.bossAttemptDamageTaken = 0;

  // Reset enemies from unlit/active zones forward
  const cpOrder =
    state.checkpointBrazierId === "brazier_3"
      ? 3
      : state.checkpointBrazierId === "brazier_2"
        ? 2
        : state.checkpointBrazierId === "brazier_1"
          ? 1
          : 0;

  const zoneOrder = { courtyard: 1, viaduct: 2, nave: 3 };
  for (let i = 0; i < state.enemies.length; i++) {
    const cur = state.enemies[i];
    const spawnDef = WORLD_LAYOUT.spawns.find((s) => s.id === cur.id);
    if (!spawnDef) continue;
    const zOrd = zoneOrder[spawnDef.zone] || 1;
    if (zOrd > cpOrder || (cpOrder === 3 && cur.isBoss)) {
      state.enemies[i] = buildEnemyFromSpawn(spawnDef, state.ngPlus, false);
    }
  }

  // Restore Nave pillars when respawning before/for Odran so boss mechanics remain intact
  for (let i = 0; i < state.destructibles.length; i++) {
    const d = state.destructibles[i];
    if (d.zone === "nave" && d.kind === "pillar") {
      const orig = WORLD_LAYOUT.destructibles.find((x) => x.id === d.id);
      if (orig) state.destructibles[i] = buildDestructible(orig);
    }
  }

  return state;
}

export function serializeRun(state) {
  return JSON.parse(JSON.stringify(state));
}

export function deserializeRun(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Invalid Vesper Tide save data");
  }
  const cloned = JSON.parse(JSON.stringify(data));
  // Ensure critical fields exist cleanly
  if (typeof cloned.rngState !== "number") {
    cloned.rngState = normalizeSeed(cloned.seed);
  }
  if (!Array.isArray(cloned.projectiles)) cloned.projectiles = [];
  if (!Array.isArray(cloned.hazards)) cloned.hazards = [];
  if (!Array.isArray(cloned.cleaveWaves)) cloned.cleaveWaves = [];
  if (!Array.isArray(cloned.medals)) cloned.medals = [];
  return cloned;
}

// --- Internal Helpers ---

function safeUnit(dx, dz, fallbackX = 0, fallbackZ = -1) {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return { x: fallbackX, z: fallbackZ, dist: 0 };
  return { x: dx / len, z: dz / len, dist: len };
}

function gainRadiance(hero, amount) {
  hero.radiance = Math.min(hero.maxRadiance, hero.radiance + amount);
}

function healHero(hero, amount) {
  if (amount <= 0) return 0;
  const before = hero.hp;
  hero.hp = Math.min(hero.maxHp, hero.hp + amount);
  return hero.hp - before;
}

function applyObstacleCollision(actor, destructibles, ignorePillars = false) {
  for (let i = 0; i < destructibles.length; i++) {
    const d = destructibles[i];
    if (!d.intact) continue;
    if (d.kind !== "pillar" && d.kind !== "barricade") continue;
    if (ignorePillars && d.kind === "pillar") continue;
    const dx = actor.x - d.x;
    const dz = actor.z - d.z;
    const minDist = actor.radius + d.radius;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist) {
      const u = safeUnit(dx, dz, 0, 1);
      actor.x = d.x + u.x * minDist;
      actor.z = d.z + u.z * minDist;
    }
  }
}

function resolveHeroPosition(state) {
  const h = state.hero;
  applyObstacleCollision(h, state.destructibles, false);
  const clamped = clampToWalkable(h.x, h.z, h.radius, state.portcullisOpen, state.bossLocked);
  h.x = clamped.x;
  h.z = clamped.z;
  h.y = getFloorHeight(h.x, h.z);
  h.onRefuge = isOnRefuge(h.x, h.z);
  h.inWater = isHeroInWater(h.x, h.z, h.y, h.onRefuge);
  state.zone = getZoneForZ(h.z);
}

function resolveEnemyPosition(state, e) {
  const ignorePillars = e.isBoss && e.aiState === "charge";
  applyObstacleCollision(e, state.destructibles, ignorePillars);
  const clamped = clampToWalkable(
    e.x,
    e.z,
    e.radius,
    e.isBoss ? true : state.portcullisOpen,
    e.isBoss ? true : state.bossLocked,
  );
  e.x = clamped.x;
  e.z = clamped.z;
  e.y = getFloorHeight(e.x, e.z);
}

function hurtHero(state, rawDmg, source, events, knockX = 0, knockZ = 0) {
  const h = state.hero;
  if (state.status !== "playing") return false;
  if (h.invulnTimer > 0) {
    if (h.action === "dash" && hasBlessing(state, "undertow_step") && !h.dashEvadedThreat) {
      h.dashEvadedThreat = true;
      h.undertowEmpowerTimer = 4.0;
    }
    return false;
  }

  const dmg = Math.max(1, Math.round(rawDmg));
  h.hp = Math.max(0, h.hp - dmg);
  state.stats.damageTaken += dmg;
  if (
    source === "boss" ||
    source === "boss_sweep" ||
    source === "boss_slam" ||
    source === "boss_charge" ||
    source === "boss_lightning" ||
    source === "boss_ring"
  ) {
    state.stats.bossDamageTaken += dmg;
    state.stats.bossAttemptDamageTaken += dmg;
  }

  h.invulnTimer = Math.max(h.invulnTimer, 0.25);

  if (knockX !== 0 || knockZ !== 0) {
    h.x += knockX;
    h.z += knockZ;
    resolveHeroPosition(state);
  }

  if (h.poiseTimer <= 0 && h.action !== "dash" && h.action !== "cleave") {
    h.hurtTimer = 0.18;
    h.action = "hurt";
    h.actionTimer = 0;
    h.actionDuration = 0.18;
  }

  events.push({
    type: "hero_hurt",
    time: state.time,
    damage: dmg,
    source,
    hp: h.hp,
    x: h.x,
    z: h.z,
  });

  if (h.hp <= 0) {
    state.status = "defeat";
    state.stats.deaths += 1;
    h.action = "defeat";
    events.push({
      type: "defeat",
      time: state.time,
      zone: state.zone,
      checkpointBrazierId: state.checkpointBrazierId,
    });
  }
  return true;
}

function handleEnemyDeath(state, e, events) {
  if (!e.alive) return;
  e.alive = false;
  e.hp = 0;
  e.aiState = "dead";
  e.inParryWindow = false;
  state.stats.kills += 1;

  if (hasBlessing(state, "bells_grace")) {
    healHero(state.hero, 12);
    gainRadiance(state.hero, 25);
  }

  events.push({
    type: "enemy_died",
    time: state.time,
    id: e.id,
    enemyType: e.type,
    isBoss: e.isBoss,
    x: e.x,
    z: e.z,
  });

  if (e.isBoss) {
    state.status = "victory";
    state.bossLocked = false;
    state.bossActive = false;
    state.projectiles = [];
    state.hazards = [];
    state.medals = evalMedals(state);
    events.push({
      type: "victory",
      time: state.time,
      runTime: state.runTime,
      medals: state.medals.slice(),
      stats: { ...state.stats },
    });
  }
}

function checkBossPhaseTransition(state, boss, events) {
  if (!boss.isBoss || !boss.alive) return;
  const ratio = boss.hp / boss.maxHp;
  let targetPhase = 1;
  if (ratio <= 0.33) targetPhase = 3;
  else if (ratio <= 0.66) targetPhase = 2;

  if (targetPhase > state.bossPhase) {
    state.bossPhase = targetPhase;
    events.push({
      type: "boss_phase",
      time: state.time,
      phase: targetPhase,
      hp: boss.hp,
      maxHp: boss.maxHp,
    });
    events.push({
      type: "boss_bell_toll",
      time: state.time,
      phase: targetPhase,
      x: WORLD_LAYOUT.bellPos.x,
      y: WORLD_LAYOUT.bellPos.y,
      z: WORLD_LAYOUT.bellPos.z,
    });
  }
}

function damageEnemy(state, e, rawDmg, staggerAmount, source, events, allowRiposte = true) {
  if (!e.alive) return 0;
  let dmg = rawDmg;
  let isRiposte = false;

  if (allowRiposte && e.staggeredTimer > 0 && e.riposteReady) {
    dmg = dmg * 2.2;
    e.riposteReady = false;
    isRiposte = true;
    state.stats.ripostes += 1;
    state.hitStop = Math.max(state.hitStop, 0.08);
    // Non-pillar staggers end shortly after the Critical Riposte strike
    if (e.staggeredTimer < 2.9) {
      e.staggeredTimer = Math.min(e.staggeredTimer, 0.35);
    }
    if (hasBlessing(state, "bells_grace")) {
      healHero(state.hero, 12);
      gainRadiance(state.hero, 25);
    }
  }

  const finalDmg = Math.max(1, Math.round(dmg));
  e.hp = Math.max(0, e.hp - finalDmg);
  e.awake = true;
  if (e.aiState === "idle") {
    e.aiState = "chase";
  }
  state.stats.damageDealt += finalDmg;

  events.push({
    type: "hit",
    time: state.time,
    source,
    targetId: e.id,
    damage: finalDmg,
    riposte: isRiposte,
    x: e.x,
    z: e.z,
    hpRemaining: e.hp,
  });

  if (isRiposte) {
    events.push({
      type: "riposte",
      time: state.time,
      targetId: e.id,
      damage: finalDmg,
      x: e.x,
      z: e.z,
    });
  }

  if (e.hp <= 0) {
    handleEnemyDeath(state, e, events);
    return finalDmg;
  }

  if (e.isBoss) {
    checkBossPhaseTransition(state, e, events);
  }

  if (staggerAmount > 0 && e.staggeredTimer <= 0) {
    e.stagger += staggerAmount;
    const bossBusyAttacking =
      e.isBoss && e.aiState !== "chase" && e.aiState !== "recover" && source !== "cleave";
    if (e.stagger >= e.staggerMax) {
      if (bossBusyAttacking) {
        e.stagger = e.staggerMax - 1;
      } else {
        e.stagger = 0;
        e.aiState = "staggered";
        e.staggeredTimer = 2.8;
        e.riposteReady = true;
        e.inParryWindow = false;
      }
    }
  }

  return finalDmg;
}

function shatterDestructible(state, d, fallX, fallZ, events, byBossCharge = false) {
  if (!d.intact) return;
  d.intact = false;
  d.hp = 0;
  const u = safeUnit(fallX, fallZ, 0, -1);
  d.fallDirX = u.x;
  d.fallDirZ = u.z;
  d.shatteredAt = state.time;

  if (d.kind === "pillar") {
    state.stats.pillarsBroken += 1;
    state.hitStop = Math.max(state.hitStop, 0.09);
    events.push({
      type: "pillar_shatter",
      time: state.time,
      id: d.id,
      x: d.x,
      z: d.z,
      fallDirX: d.fallDirX,
      fallDirZ: d.fallDirZ,
      byBossCharge,
    });

    // Pillar collapse shockwave damages enemies & crushes Odran!
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      const dist = Math.hypot(e.x - d.x, e.z - d.z);
      if (e.isBoss) {
        if (byBossCharge || dist <= 4.2) {
          e.aiState = "staggered";
          e.stagger = 0;
          e.staggeredTimer = 3.5;
          e.riposteReady = true;
          e.inParryWindow = false;
          e.pendingMoveKind = null;
          e.sweepComboLeft = 0;
          damageEnemy(state, e, 120, 0, "pillar_collapse", events, false);
        }
      } else if (dist <= 3.8) {
        e.aiState = "staggered";
        e.stagger = 0;
        e.staggeredTimer = 2.8;
        e.riposteReady = true;
        e.inParryWindow = false;
        damageEnemy(state, e, 85, 120, "pillar_collapse", events, false);
      }
    }
  } else if (d.kind === "barricade") {
    state.stats.barricadesBroken += 1;
    events.push({
      type: "barricade_shatter",
      time: state.time,
      id: d.id,
      x: d.x,
      z: d.z,
    });
  } else if (d.kind === "urn") {
    state.stats.urnsBroken += 1;
    gainRadiance(state.hero, 10);
    let healAmt = 0;
    if (nextRand(state) < 0.35) {
      healAmt = healHero(state.hero, 12);
    }
    events.push({
      type: "urn_shatter",
      time: state.time,
      id: d.id,
      x: d.x,
      z: d.z,
      radiance: 10,
      heal: healAmt,
    });
  }
}

function damageDestructible(state, d, dmg, dirX, dirZ, events, byBossCharge = false) {
  if (!d.intact) return;
  if (d.kind === "urn") {
    shatterDestructible(state, d, dirX, dirZ, events, byBossCharge);
    return;
  }
  d.hp = Math.max(0, d.hp - dmg);
  if (d.hp <= 0) {
    shatterDestructible(state, d, dirX, dirZ, events, byBossCharge);
  }
}

function updateParryWindows(state) {
  const h = state.hero;
  const parryWindowBase = 0.28;
  let ready = false;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    e.inParryWindow = false;
    if (!e.alive) continue;
    const isParryableWindup =
      e.aiState === "windup" && (!e.isBoss || e.pendingMoveKind === "sweep");
    if (!isParryableWindup) continue;

    const enemyWindow = getParryWindow(state, e.parryDur || parryWindowBase);
    const maxDist = e.isBoss ? PARRY_ENEMY_RANGE + 0.35 : PARRY_ENEMY_RANGE;
    const dist = Math.hypot(e.x - h.x, e.z - h.z);
    if (e.stateTimer <= enemyWindow && dist <= maxDist) {
      e.inParryWindow = true;
      ready = true;
    }
  }

  for (let i = 0; i < state.projectiles.length; i++) {
    const p = state.projectiles[i];
    p.inParryWindow = false;
    if (p.kind !== "wraith_orb" || p.reflected) continue;
    const dist = Math.hypot(p.x - h.x, p.z - h.z);
    if (dist <= PARRY_ORB_RANGE) {
      p.inParryWindow = true;
      ready = true;
    }
  }

  // Viaduct tidal surge Wave Parry window (0.15s peak before/at crest, widened by iron_vigil)
  state.surge.inParryWindow = false;
  if (
    state.surge.phase === "washing" &&
    !state.surge.hitThisCycle &&
    !state.surge.parriedThisCycle &&
    h.z >= -72 &&
    h.z <= -36 &&
    !h.onRefuge
  ) {
    const waveSpeed = 16 / 2.4; // 6.67 m/s
    const extraTime = hasBlessing(state, "iron_vigil") ? 0.08 : 0;
    const leadDist = waveSpeed * (0.15 + extraTime) + 0.35; // ~1.35m..1.9m ahead
    const delta = h.x - state.surge.waveX; // positive when wave approaching from west (-x)
    if ((delta >= -0.6 && delta <= leadDist) || Math.abs(delta) <= 1.15) {
      state.surge.inParryWindow = true;
      ready = true;
    }
  }

  h.parryReady = ready;
}

function executeStormParry(state, events) {
  const h = state.hero;
  let triggered = false;
  let isWaveParry = false;

  const parriedEnemies = [];
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.alive && e.inParryWindow) {
      parriedEnemies.push(e);
    }
  }

  const parriedOrbs = [];
  for (let i = 0; i < state.projectiles.length; i++) {
    const p = state.projectiles[i];
    if (p.kind === "wraith_orb" && !p.reflected && p.inParryWindow) {
      parriedOrbs.push(p);
    }
  }

  if (parriedEnemies.length > 0) {
    triggered = true;
    for (const e of parriedEnemies) {
      e.inParryWindow = false;
      e.aiState = "staggered";
      e.stagger = 0;
      e.staggeredTimer = 2.8;
      e.riposteReady = true;
      e.sweepComboLeft = 0;
      e.pendingMoveKind = null;
      e.stateTimer = 0;
    }
    const primary = parriedEnemies[0];
    const u = safeUnit(primary.x - h.x, primary.z - h.z, 0, -1);
    h.facing = Math.atan2(u.x, u.z);

    if (hasBlessing(state, "mirror_riposte")) {
      for (let i = 0; i < state.enemies.length; i++) {
        const other = state.enemies[i];
        if (!other.alive) continue;
        if (Math.hypot(other.x - h.x, other.z - h.z) <= 5.0) {
          damageEnemy(
            state,
            other,
            38,
            Math.round(other.staggerMax * 1.7),
            "mirror_riposte",
            events,
            false,
          );
        }
      }
    }
  }

  if (parriedOrbs.length > 0) {
    triggered = true;
    for (const p of parriedOrbs) {
      p.reflected = true;
      p.inParryWindow = false;
      p.speed = 24.0;
      p.life = 2.0;
      const owner = state.enemies.find((e) => e.id === p.ownerId && e.alive);
      if (owner) {
        const u = safeUnit(owner.x - p.x, owner.z - p.z, 0, -1);
        p.vx = u.x * p.speed;
        p.vz = u.z * p.speed;
        h.facing = Math.atan2(u.x, u.z);
      } else {
        p.vx = Math.sin(h.facing) * p.speed;
        p.vz = Math.cos(h.facing) * p.speed;
      }
      state.stats.orbParries += 1;
    }
  }

  if (state.surge.inParryWindow) {
    triggered = true;
    isWaveParry = true;
    state.surge.inParryWindow = false;
    state.surge.parriedThisCycle = true;
    state.stats.waveParries += 1;
    events.push({
      type: "wave_parry",
      time: state.time,
      x: h.x,
      z: h.z,
      radiance: 50,
    });
  }

  if (!triggered) return false;

  h.invulnTimer = Math.max(h.invulnTimer, 0.25);
  state.hitStop = Math.max(state.hitStop, 0.13);
  gainRadiance(h, isWaveParry ? 50 : 35);
  h.stamina = Math.min(h.maxStamina, h.stamina + 30);
  h.staminaRegenDelay = 0;
  h.action = "parry";
  h.actionTimer = 0;
  h.actionDuration = 0.2;
  h.parryFlashTimer = 0.35;
  h.parryReady = false;
  state.stats.parries += 1;

  events.push({
    type: "parry_burst",
    time: state.time,
    x: h.x,
    z: h.z,
    wave: isWaveParry,
    orb: parriedOrbs.length > 0,
    enemyIds: parriedEnemies.map((e) => e.id),
  });

  return true;
}

function startAttackStep(state, stepNum, moveX, moveZ) {
  const h = state.hero;
  const spec = COMBO_STEPS[stepNum];
  const cost = spec ? spec.staminaCost : ATTACK_STAMINA_COST;
  if (h.stamina < cost) return false;
  h.stamina = Math.max(0, h.stamina - cost);
  h.staminaRegenDelay = 0.42;
  h.comboStep = stepNum;
  h.action = "attack";
  h.actionTimer = 0;
  h.actionDuration = spec.duration;
  h.attackHasHit = false;
  h.attackId += 1;
  h.comboWindowTimer = 0;
  h.bufferedAttack = false;

  // Soft magnetism toward nearest living enemy within 4.8m
  let bestEnemy = null;
  let bestDist = MAGNETISM_RANGE;
  const hasMove = Math.hypot(moveX, moveZ) > 0.15;
  const moveUnit = hasMove ? safeUnit(moveX, moveZ, 0, -1) : null;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    const dist = Math.hypot(e.x - h.x, e.z - h.z);
    if (dist <= bestDist) {
      if (moveUnit) {
        const u = safeUnit(e.x - h.x, e.z - h.z, moveUnit.x, moveUnit.z);
        const dot = u.x * moveUnit.x + u.z * moveUnit.z;
        if (dot < -0.25 && dist > 2.2) continue;
      }
      bestDist = dist;
      bestEnemy = e;
    }
  }

  if (bestEnemy) {
    const u = safeUnit(
      bestEnemy.x - h.x,
      bestEnemy.z - h.z,
      Math.sin(h.facing),
      Math.cos(h.facing),
    );
    h.facing = Math.atan2(u.x, u.z);
  } else if (hasMove) {
    h.facing = Math.atan2(moveUnit.x, moveUnit.z);
  }

  return true;
}

function resolveHeroMeleeHit(state, events) {
  const h = state.hero;
  const spec = COMBO_STEPS[h.comboStep];
  if (!spec) return;

  const fx = Math.sin(h.facing);
  const fz = Math.cos(h.facing);

  events.push({
    type: "slash",
    time: state.time,
    step: h.comboStep,
    x: h.x,
    z: h.z,
    facing: h.facing,
  });

  const hasTempest = h.comboStep === 3 && hasBlessing(state, "tempest_edge");
  const empowerMult = h.undertowEmpowerTimer > 0 ? 1.4 : 1.0;
  let consumedEmpower = false;
  const hitPrimaryIds = new Set();
  let hitAnyEnemy = false;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    if (e.lastHitByAttackId === h.attackId) continue;

    const dx = e.x - h.x;
    const dz = e.z - h.z;
    const dist = Math.hypot(dx, dz);
    if (dist > spec.range + e.radius * 0.65) continue;

    const u = safeUnit(dx, dz, fx, fz);
    const dot = u.x * fx + u.z * fz;
    if (dist > 1.75 && dot < spec.arcCos) continue;

    e.lastHitByAttackId = h.attackId;
    hitPrimaryIds.add(e.id);
    hitAnyEnemy = true;
    consumedEmpower = true;

    let dmg = spec.damage * empowerMult;
    if (hasTempest) {
      dmg *= 1.45;
    }
    damageEnemy(state, e, dmg, spec.stagger, `sword_combo_${h.comboStep}`, events, true);
    gainRadiance(h, spec.radianceGain);
  }

  if (consumedEmpower) {
    h.undertowEmpowerTimer = 0;
  }

  if (hasTempest && hitAnyEnemy) {
    const arcTargets = [];
    for (let i = 0; i < state.enemies.length; i++) {
      const other = state.enemies[i];
      if (!other.alive) continue;
      if (hitPrimaryIds.has(other.id)) continue;
      if (Math.hypot(other.x - h.x, other.z - h.z) <= 5.5) {
        damageEnemy(state, other, 22, 18, "tempest_lightning", events, false);
        arcTargets.push({ id: other.id, x: other.x, z: other.z });
      }
    }
    events.push({
      type: "lightning_arc",
      time: state.time,
      x: h.x,
      z: h.z,
      targets: arcTargets,
    });
  }

  // Hit destructibles in melee arc
  const destDmg = spec.damage * (hasBlessing(state, "breakers_weight") ? 1.5 : 1.0);
  for (let i = 0; i < state.destructibles.length; i++) {
    const d = state.destructibles[i];
    if (!d.intact) continue;
    if (d.lastHitByAttackId === h.attackId) continue;
    const dx = d.x - h.x;
    const dz = d.z - h.z;
    const dist = Math.hypot(dx, dz);
    if (dist > spec.range + d.radius * 0.5) continue;
    const u = safeUnit(dx, dz, fx, fz);
    const dot = u.x * fx + u.z * fz;
    if (dist > 1.65 && dot < spec.arcCos) continue;
    d.lastHitByAttackId = h.attackId;
    damageDestructible(state, d, destDmg, u.x, u.z, events, false);
  }
}

function triggerCleave(state, moveX, moveZ, events) {
  const h = state.hero;
  if (h.radiance < 100) return false;

  h.radiance = 0;
  state.stats.cleavesUsed += 1;
  h.action = "cleave";
  h.actionTimer = 0;
  h.actionDuration = 0.36;
  h.poiseTimer = Math.max(h.poiseTimer, 0.4);
  h.invulnTimer = Math.max(h.invulnTimer, 0.22);
  h.bufferedCleave = false;

  if (Math.hypot(moveX, moveZ) > 0.15) {
    const u = safeUnit(moveX, moveZ, 0, -1);
    h.facing = Math.atan2(u.x, u.z);
  } else {
    let best = null;
    let bestDist = 11.0;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      const dist = Math.hypot(e.x - h.x, e.z - h.z);
      if (dist < bestDist) {
        bestDist = dist;
        best = e;
      }
    }
    if (best) {
      const u = safeUnit(best.x - h.x, best.z - h.z, 0, -1);
      h.facing = Math.atan2(u.x, u.z);
    }
  }

  const twin = hasBlessing(state, "tidecaller");
  const angles = twin ? [h.facing - 0.18, h.facing + 0.18] : [h.facing];
  const waveSpeed = 26.0;
  const maxDist = 12.0;

  for (const ang of angles) {
    state.cleaveWaves.push({
      id: `cleave_${++state.nextEntityId}`,
      x: h.x + Math.sin(ang) * 0.8,
      z: h.z + Math.cos(ang) * 0.8,
      dirX: Math.sin(ang),
      dirZ: Math.cos(ang),
      speed: waveSpeed,
      traveled: 0,
      maxDist,
      radius: 1.65,
      hitEnemyIds: [],
      hitDestIds: [],
    });
  }

  events.push({
    type: "cleave_wave",
    time: state.time,
    x: h.x,
    z: h.z,
    facing: h.facing,
    twin,
  });

  return true;
}

function triggerDash(state, moveX, moveZ, events) {
  const h = state.hero;
  const hasGale = hasBlessing(state, "gale_mantle");
  const cost = hasGale ? GALE_DASH_STAMINA_COST : DASH_STAMINA_COST;
  if (h.dashCooldown > 0 || h.action === "dash" || h.stamina < cost) return false;

  h.stamina = Math.max(0, h.stamina - cost);
  h.staminaRegenDelay = 0.25;
  h.action = "dash";
  h.actionTimer = 0;
  h.actionDuration = 0.24;
  h.dashCooldown = hasGale ? 0.34 : 0.42;
  h.invulnTimer = Math.max(h.invulnTimer, 0.26);
  h.dashEvadedThreat = false;
  h.bufferedDash = false;

  if (Math.hypot(moveX, moveZ) > 0.15) {
    const u = safeUnit(moveX, moveZ, 0, -1);
    h.dashDirX = u.x;
    h.dashDirZ = u.z;
  } else {
    h.dashDirX = Math.sin(h.facing);
    h.dashDirZ = Math.cos(h.facing);
  }
  h.facing = Math.atan2(h.dashDirX, h.dashDirZ);

  if (hasGale) {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      if (Math.hypot(e.x - h.x, e.z - h.z) <= 2.4 + e.radius) {
        damageEnemy(state, e, 12, 10, "gale_embers", events, false);
      }
    }
  }

  events.push({
    type: "dash",
    time: state.time,
    x: h.x,
    z: h.z,
    dirX: h.dashDirX,
    dirZ: h.dashDirZ,
    gale: hasGale,
  });
  return true;
}

function triggerFlask(state, events) {
  const h = state.hero;
  if (h.flasks <= 0 || h.action === "flask") return false;
  h.flasks -= 1;
  state.stats.flasksUsed += 1;
  const hasChalice = hasBlessing(state, "vesper_chalice");
  const mult = hasChalice ? 1.3 : 1.0;
  const healAmt = Math.round(h.maxHp * 0.45 * mult);
  const actual = healHero(h, healAmt);
  if (hasChalice) {
    h.poiseTimer = Math.max(h.poiseTimer, 2.0);
  }
  h.action = "flask";
  h.actionTimer = 0;
  h.actionDuration = 0.28;

  events.push({
    type: "flask",
    time: state.time,
    heal: actual,
    rawHeal: healAmt,
    flasksRemaining: h.flasks,
    poiseShield: hasChalice,
  });
  return true;
}

function checkBraziersAndPortcullis(state, kindlePressed, events) {
  const h = state.hero;
  const courtyardCleared = state.enemies
    .filter((e) => e.zone === "courtyard")
    .every((e) => !e.alive);
  const viaductCleared = state.enemies.filter((e) => e.zone === "viaduct").every((e) => !e.alive);

  // Portcullis unlocks when viaduct foes cleared & hero reaches z < -70 (or brazier_2 lit)
  if (!state.portcullisOpen && viaductCleared && h.z < -70) {
    state.portcullisOpen = true;
    events.push({
      type: "portcullis_open",
      time: state.time,
      x: WORLD_LAYOUT.portcullisPos.x,
      z: WORLD_LAYOUT.portcullisPos.z,
    });
  }

  for (let i = 0; i < state.braziers.length; i++) {
    const b = state.braziers[i];
    if (b.lit) continue;
    const dist = Math.hypot(h.x - b.x, h.z - b.z);
    if (dist > 3.0) continue;

    let safeToKindle = true;
    if (b.id === "brazier_1") safeToKindle = courtyardCleared;
    else if (b.id === "brazier_2") safeToKindle = viaductCleared;
    else if (b.id === "brazier_3") safeToKindle = true;

    if (!safeToKindle) continue;

    // Auto-kindle on proximity (or explicit input.kindle)
    if (dist <= 3.0 || kindlePressed) {
      b.lit = true;
      h.hp = h.maxHp;
      h.stamina = h.maxStamina;
      h.flasks = h.maxFlasks;
      state.checkpointBrazierId = b.id;

      const choices = drawBlessingChoices(state, 3);
      state.pendingBlessingChoices = choices;

      events.push({
        type: "brazier_kindled",
        time: state.time,
        id: b.id,
        zone: b.zone,
        x: b.x,
        z: b.z,
        choices: choices ? choices.map((c) => c.id) : [],
      });

      if (b.id === "brazier_2" && !state.portcullisOpen) {
        state.portcullisOpen = true;
        events.push({
          type: "portcullis_open",
          time: state.time,
          x: WORLD_LAYOUT.portcullisPos.x,
          z: WORLD_LAYOUT.portcullisPos.z,
        });
      }
      break;
    }
  }
}

function updateCleaveWaves(state, dt, events) {
  const remaining = [];
  for (let i = 0; i < state.cleaveWaves.length; i++) {
    const w = state.cleaveWaves[i];
    const step = w.speed * dt;
    w.x += w.dirX * step;
    w.z += w.dirZ * step;
    w.traveled += step;

    for (let j = 0; j < state.enemies.length; j++) {
      const e = state.enemies[j];
      if (!e.alive || w.hitEnemyIds.includes(e.id)) continue;
      if (Math.hypot(e.x - w.x, e.z - w.z) <= w.radius + e.radius) {
        w.hitEnemyIds.push(e.id);
        let dmg = 68;
        if (hasBlessing(state, "breakers_weight") && e.staggeredTimer > 0) {
          dmg *= 1.5;
        }
        damageEnemy(state, e, dmg, 75, "cleave", events, false);
      }
    }

    for (let j = 0; j < state.destructibles.length; j++) {
      const d = state.destructibles[j];
      if (!d.intact || w.hitDestIds.includes(d.id)) continue;
      if (Math.hypot(d.x - w.x, d.z - w.z) <= w.radius + d.radius * 0.6) {
        w.hitDestIds.push(d.id);
        const dmg = d.kind === "pillar" && hasBlessing(state, "breakers_weight") ? 999 : 68;
        damageDestructible(state, d, dmg, w.dirX, w.dirZ, events, false);
      }
    }

    if (w.traveled < w.maxDist) {
      remaining.push(w);
    }
  }
  state.cleaveWaves = remaining;
}

function updateProjectiles(state, dt, events) {
  const h = state.hero;
  const remaining = [];

  for (let i = 0; i < state.projectiles.length; i++) {
    const p = state.projectiles[i];
    p.life -= dt;
    if (p.life <= 0) continue;

    if (p.kind === "wraith_orb" && p.reflected) {
      const owner = state.enemies.find((e) => e.id === p.ownerId && e.alive);
      if (owner) {
        const u = safeUnit(owner.x - p.x, owner.z - p.z, p.vx, p.vz);
        p.vx = u.x * p.speed;
        p.vz = u.z * p.speed;
      }
    }

    p.x += p.vx * dt;
    p.z += p.vz * dt;

    if (p.kind === "wraith_orb") {
      if (p.reflected) {
        let hit = false;
        for (let j = 0; j < state.enemies.length; j++) {
          const e = state.enemies[j];
          if (!e.alive) continue;
          if (Math.hypot(e.x - p.x, e.z - p.z) <= e.radius + p.radius + 0.35) {
            e.aiState = "staggered";
            e.stagger = 0;
            e.staggeredTimer = 2.8;
            e.riposteReady = true;
            e.inParryWindow = false;
            damageEnemy(state, e, 65, 0, "reflected_orb", events, false);
            hit = true;
            break;
          }
        }
        if (hit) continue;
      } else {
        // Blocked by intact pillars
        let blocked = false;
        for (let j = 0; j < state.destructibles.length; j++) {
          const d = state.destructibles[j];
          if (d.intact && d.kind === "pillar") {
            if (Math.hypot(d.x - p.x, d.z - p.z) <= d.radius + p.radius) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) continue;

        if (Math.hypot(h.x - p.x, h.z - p.z) <= h.radius + p.radius) {
          hurtHero(state, p.damage, "wraith_orb", events);
          continue;
        }
      }
    } else if (p.kind === "boss_water_wave") {
      if (Math.hypot(h.x - p.x, h.z - p.z) <= h.radius + p.radius) {
        hurtHero(state, p.damage, "boss_slam", events);
        continue;
      }
    }

    remaining.push(p);
  }
  state.projectiles = remaining;
}

function updateHazards(state, dt, events) {
  const h = state.hero;
  const remaining = [];

  for (let i = 0; i < state.hazards.length; i++) {
    const hz = state.hazards[i];
    if (hz.kind === "lightning") {
      hz.timer -= dt;
      if (hz.timer <= 0) {
        if (!hz.detonated) {
          hz.detonated = true;
          events.push({
            type: "boss_lightning",
            time: state.time,
            phase: "strike",
            x: hz.x,
            z: hz.z,
            radius: hz.radius,
          });
          if (Math.hypot(h.x - hz.x, h.z - hz.z) <= hz.radius + h.radius * 0.5) {
            hurtHero(state, hz.damage, "boss_lightning", events);
          }
        }
        hz.linger -= dt;
        if (hz.linger > 0) remaining.push(hz);
      } else {
        remaining.push(hz);
      }
    } else if (hz.kind === "tidal_ring") {
      hz.radius += hz.expandSpeed * dt;
      const dist = Math.hypot(h.x - hz.x, h.z - hz.z);
      if (!hz.hitHero && Math.abs(dist - hz.radius) <= hz.thickness + h.radius * 0.4) {
        if (hurtHero(state, hz.damage, "boss_ring", events)) {
          hz.hitHero = true;
        }
      }
      if (hz.radius < hz.maxRadius) {
        remaining.push(hz);
      }
    }
  }
  state.hazards = remaining;
}

function chooseBossMove(state, boss, distToHero) {
  boss.bossAttackSeq += 1;
  const phase = state.bossPhase;
  const r = nextRand(state);

  if (phase === 1) {
    if (distToHero >= 5.2 && r < 0.46) return "charge";
    if (boss.bossAttackSeq % 3 === 0) return "charge";
    if (distToHero > 4.2 && r < 0.65) return "slam";
    return r < 0.32 ? "slam" : "sweep";
  }

  if (phase === 2) {
    if (boss.bossAttackSeq % 4 === 0) return "charge";
    if (r < 0.28) return "lightning";
    if (r < 0.5) return "tidal_ring";
    if (distToHero >= 5.5 && r < 0.72) return "charge";
    if (r < 0.76) return "slam";
    return "sweep";
  }

  // Phase 3
  if (boss.bossAttackSeq % 4 === 0) return "charge";
  if (r < 0.28) return "lightning";
  if (r < 0.52) return "tidal_ring";
  if (distToHero >= 5.5 && r < 0.7) return "charge";
  return "sweep";
}

function startBossMove(state, boss, moveKind, events) {
  const h = state.hero;
  const phase = state.bossPhase;
  const speedMult = phase === 3 ? 0.8 : phase === 2 ? 0.9 : 1.0;
  const u = safeUnit(h.x - boss.x, h.z - boss.z, 0, 1);
  boss.facing = Math.atan2(u.x, u.z);
  boss.pendingMoveKind = moveKind;

  if (moveKind === "sweep") {
    boss.aiState = "windup";
    boss.stateTimer = boss.windupDur * speedMult;
    boss.sweepComboLeft = phase === 3 ? 2 : 1;
  } else if (moveKind === "slam") {
    boss.aiState = "slam_windup";
    boss.stateTimer = 0.86 * speedMult;
  } else if (moveKind === "charge") {
    boss.aiState = "charge_telegraph";
    boss.stateTimer = 0.92 * speedMult;
    boss.chargeDirX = u.x;
    boss.chargeDirZ = u.z;
    boss.chargeStartX = boss.x;
    boss.chargeStartZ = boss.z;
    boss.chargeEndX = boss.x + u.x * 16.5;
    boss.chargeEndZ = boss.z + u.z * 16.5;
    boss.chargeHitHero = false;
  } else if (moveKind === "lightning") {
    boss.aiState = "lightning_windup";
    boss.stateTimer = 0.62 * speedMult;
    const count = phase === 3 ? 4 : 3;
    const strikes = [];
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + nextRand(state) * 0.9;
      const offsetR = k === 0 ? 0.2 : 2.3 + nextRand(state) * 1.4;
      const lx = Math.max(-12.5, Math.min(12.5, h.x + Math.cos(ang) * offsetR));
      const lz = Math.max(-121.5, Math.min(-88.5, h.z + Math.sin(ang) * offsetR));
      state.hazards.push({
        id: `haz_${++state.nextEntityId}`,
        kind: "lightning",
        x: lx,
        z: lz,
        radius: 2.35,
        damage: Math.round(boss.damage * 1.0),
        timer: 1.05 + k * 0.14,
        linger: 0.22,
        detonated: false,
      });
      strikes.push({ x: lx, z: lz });
    }
    events.push({
      type: "boss_lightning",
      time: state.time,
      phase: "telegraph",
      strikes,
    });
  } else if (moveKind === "tidal_ring") {
    boss.aiState = "ring_windup";
    boss.stateTimer = 0.72 * speedMult;
  }
}

function updateBossAI(state, boss, dt, events) {
  const h = state.hero;
  if (!boss.alive) return;

  if (!boss.awake) {
    if (h.z < boss.wakeZ) {
      boss.awake = true;
      boss.aiState = "chase";
      state.bossActive = true;
      state.bossLocked = true;
      events.push({
        type: "boss_phase",
        time: state.time,
        phase: state.bossPhase,
        hp: boss.hp,
        maxHp: boss.maxHp,
      });
    } else {
      return;
    }
  } else if (h.z < boss.wakeZ && !state.bossLocked) {
    state.bossLocked = true;
    state.bossActive = true;
  }

  const dx = h.x - boss.x;
  const dz = h.z - boss.z;
  const u = safeUnit(dx, dz, 0, 1);
  const dist = u.dist;
  const phase = state.bossPhase;
  const cadenceMult = phase === 3 ? 0.72 : phase === 2 ? 0.86 : 1.0;

  if (boss.aiState === "staggered") {
    boss.staggeredTimer -= dt;
    if (boss.staggeredTimer <= 0) {
      boss.staggeredTimer = 0;
      boss.riposteReady = false;
      boss.aiState = "chase";
      boss.attackCooldown = 0.45 * cadenceMult;
    }
    return;
  }

  if (boss.aiState === "chase") {
    boss.facing = Math.atan2(u.x, u.z);
    boss.attackCooldown = Math.max(0, boss.attackCooldown - dt);
    if (dist > 3.8) {
      const moveSpeed = boss.speed * (phase === 3 ? 1.15 : phase === 2 ? 1.06 : 1.0);
      boss.x += u.x * moveSpeed * dt;
      boss.z += u.z * moveSpeed * dt;
      resolveEnemyPosition(state, boss);
    }
    if (boss.attackCooldown <= 0) {
      const moveKind = chooseBossMove(state, boss, dist);
      if (moveKind === "sweep" && dist > 4.0) {
        // Close in quickly before winding up sweep so hero is cleanly inside parry range
        boss.x += u.x * boss.speed * 1.15 * dt;
        boss.z += u.z * boss.speed * 1.15 * dt;
        resolveEnemyPosition(state, boss);
      } else {
        startBossMove(state, boss, moveKind, events);
      }
    }
    return;
  }

  if (boss.aiState === "windup") {
    // Track gently during early windup, lock before final parry window
    if (boss.stateTimer > 0.34) {
      boss.facing = Math.atan2(u.x, u.z);
    }
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      const fx = Math.sin(boss.facing);
      const fz = Math.cos(boss.facing);
      const dot = u.x * fx + u.z * fz;
      if (dist <= boss.attackRange + h.radius && (dist <= 2.4 || dot >= 0.05)) {
        hurtHero(state, boss.damage, "boss_sweep", events, fx * 0.6, fz * 0.6);
      }
      boss.sweepComboLeft -= 1;
      if (boss.sweepComboLeft > 0) {
        boss.aiState = "windup";
        boss.stateTimer = 0.44;
      } else {
        boss.pendingMoveKind = null;
        boss.aiState = "recover";
        boss.stateTimer = boss.recoverDur * 0.6 * cadenceMult;
      }
    }
    return;
  }

  if (boss.aiState === "slam_windup") {
    if (boss.stateTimer > 0.3) {
      boss.facing = Math.atan2(u.x, u.z);
    }
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      const fx = Math.sin(boss.facing);
      const fz = Math.cos(boss.facing);
      events.push({
        type: "boss_slam",
        time: state.time,
        x: boss.x + fx * 1.8,
        z: boss.z + fz * 1.8,
      });
      if (dist <= 4.0) {
        hurtHero(state, Math.round(boss.damage * 1.25), "boss_slam", events, fx * 1.1, fz * 1.1);
      }
      state.projectiles.push({
        id: `wave_${++state.nextEntityId}`,
        kind: "boss_water_wave",
        ownerId: boss.id,
        x: boss.x + fx * 1.5,
        z: boss.z + fz * 1.5,
        vx: fx * 10.5,
        vz: fz * 10.5,
        speed: 10.5,
        radius: 1.75,
        damage: Math.round(boss.damage * 1.0),
        life: 1.8,
        reflected: false,
        inParryWindow: false,
      });
      boss.pendingMoveKind = null;
      boss.aiState = "recover";
      boss.stateTimer = boss.recoverDur * 0.62 * cadenceMult;
    }
    return;
  }

  if (boss.aiState === "charge_telegraph") {
    if (boss.stateTimer > 0.28) {
      boss.chargeDirX = u.x;
      boss.chargeDirZ = u.z;
      boss.chargeEndX = boss.x + u.x * 16.5;
      boss.chargeEndZ = boss.z + u.z * 16.5;
      boss.facing = Math.atan2(u.x, u.z);
    }
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      boss.aiState = "charge";
      boss.stateTimer = 0.92;
      boss.chargeHitHero = false;
    }
    return;
  }

  if (boss.aiState === "charge") {
    boss.stateTimer -= dt;
    const chargeSpeed = 17.5;
    boss.x += boss.chargeDirX * chargeSpeed * dt;
    boss.z += boss.chargeDirZ * chargeSpeed * dt;

    // Check collision with any intact Nave pillar!
    for (let i = 0; i < state.destructibles.length; i++) {
      const d = state.destructibles[i];
      if (!d.intact || d.kind !== "pillar") continue;
      if (Math.hypot(boss.x - d.x, boss.z - d.z) <= boss.radius + d.radius + 0.35) {
        shatterDestructible(state, d, boss.chargeDirX, boss.chargeDirZ, events, true);
        // shatterDestructible sets boss into 3.5s kneel stagger and 120 dmg!
        return;
      }
    }

    if (!boss.chargeHitHero && Math.hypot(h.x - boss.x, h.z - boss.z) <= boss.radius + h.radius) {
      const hit = hurtHero(
        state,
        Math.round(boss.damage * 1.3),
        "boss_charge",
        events,
        -boss.chargeDirZ * 1.1,
        boss.chargeDirX * 1.1,
      );
      if (hit) boss.chargeHitHero = true;
    }

    const preX = boss.x;
    const preZ = boss.z;
    resolveEnemyPosition(state, boss);
    const hitWall = Math.hypot(boss.x - preX, boss.z - preZ) > 0.05;

    if (boss.stateTimer <= 0 || hitWall) {
      boss.pendingMoveKind = null;
      boss.aiState = "recover";
      boss.stateTimer = 0.62 * cadenceMult;
    }
    return;
  }

  if (boss.aiState === "lightning_windup") {
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      boss.pendingMoveKind = null;
      boss.aiState = "recover";
      boss.stateTimer = 0.45 * cadenceMult;
    }
    return;
  }

  if (boss.aiState === "ring_windup") {
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      events.push({
        type: "boss_slam",
        time: state.time,
        x: boss.x,
        z: boss.z,
        ring: true,
      });
      state.hazards.push({
        id: `ring_${++state.nextEntityId}`,
        kind: "tidal_ring",
        x: boss.x,
        z: boss.z,
        radius: 1.5,
        expandSpeed: 9.5,
        thickness: 1.15,
        maxRadius: 16.0,
        damage: Math.round(boss.damage * 1.0),
        hitHero: false,
      });
      if (phase === 3) {
        state.hazards.push({
          id: `ring_${++state.nextEntityId}`,
          kind: "tidal_ring",
          x: boss.x,
          z: boss.z,
          radius: -3.2, // delayed second wave!
          expandSpeed: 9.5,
          thickness: 1.15,
          maxRadius: 16.0,
          damage: Math.round(boss.damage * 1.0),
          hitHero: false,
        });
      }
      boss.pendingMoveKind = null;
      boss.aiState = "recover";
      boss.stateTimer = 0.55 * cadenceMult;
    }
    return;
  }

  if (boss.aiState === "recover") {
    boss.stateTimer -= dt;
    if (boss.stateTimer <= 0) {
      boss.aiState = "chase";
      boss.attackCooldown = (0.08 + nextRand(state) * 0.16) * cadenceMult;
    }
  }
}

function updateRegularEnemyAI(state, e, dt, events) {
  const h = state.hero;
  if (!e.alive) return;

  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const u = safeUnit(dx, dz, 0, 1);
  const dist = u.dist;

  if (!e.awake) {
    if (h.z <= e.wakeZ || dist <= 11.5) {
      e.awake = true;
      if (e.aiState === "idle") e.aiState = "chase";
    } else {
      return;
    }
  }

  if (e.aiState === "staggered") {
    e.staggeredTimer -= dt;
    if (e.staggeredTimer <= 0) {
      e.staggeredTimer = 0;
      e.riposteReady = false;
      e.aiState = "chase";
      e.attackCooldown = 0.3;
    }
    return;
  }

  if (e.aiState === "chase") {
    e.facing = Math.atan2(u.x, u.z);
    e.attackCooldown = Math.max(0, e.attackCooldown - dt);

    if (e.type === "wraith") {
      if (dist > 9.5) {
        e.x += u.x * e.speed * dt;
        e.z += u.z * e.speed * dt;
      } else if (dist < 4.5) {
        e.x -= u.x * e.speed * 0.85 * dt;
        e.z -= u.z * e.speed * 0.85 * dt;
      }
      resolveEnemyPosition(state, e);
      if (dist <= e.attackRange && e.attackCooldown <= 0) {
        e.aiState = "windup";
        e.stateTimer = e.windupDur;
      }
    } else {
      const engageDist = e.attackRange * 0.9;
      if (dist > engageDist) {
        e.x += u.x * e.speed * dt;
        e.z += u.z * e.speed * dt;
        resolveEnemyPosition(state, e);
      }
      if (dist <= e.attackRange && e.attackCooldown <= 0) {
        e.aiState = "windup";
        e.stateTimer = e.windupDur;
      }
    }
    return;
  }

  if (e.aiState === "windup") {
    if (e.stateTimer > 0.25) {
      e.facing = Math.atan2(u.x, u.z);
    }
    e.stateTimer -= dt;
    if (e.stateTimer <= 0) {
      const fx = Math.sin(e.facing);
      const fz = Math.cos(e.facing);
      if (e.type === "wraith") {
        state.projectiles.push({
          id: `orb_${++state.nextEntityId}`,
          kind: "wraith_orb",
          ownerId: e.id,
          x: e.x + fx * 0.8,
          z: e.z + fz * 0.8,
          vx: u.x * 8.5,
          vz: u.z * 8.5,
          speed: 8.5,
          radius: 0.42,
          damage: e.damage,
          life: 3.5,
          reflected: false,
          inParryWindow: false,
        });
      } else {
        const dot = u.x * fx + u.z * fz;
        if (dist <= e.attackRange + h.radius && (dist <= 1.65 || dot >= 0.1)) {
          hurtHero(state, e.damage, e.type, events, fx * 0.45, fz * 0.45);
        }
      }
      e.aiState = "recover";
      e.stateTimer = e.recoverDur;
    }
    return;
  }

  if (e.aiState === "recover") {
    e.stateTimer -= dt;
    if (e.stateTimer <= 0) {
      e.aiState = "chase";
      e.attackCooldown = 0.22 + nextRand(state) * 0.28;
    }
  }
}

function updateViaductSurge(state, events) {
  const h = state.hero;
  const active = h.z < -26 && h.z > -82;
  const evald = evalSurgeState(state.time, active);

  if (evald.phase !== "washing") {
    state.surge.hitThisCycle = false;
    state.surge.parriedThisCycle = false;
  }

  state.surge.phase = evald.phase;
  state.surge.progress = evald.progress;
  state.surge.waveX = evald.waveX;
  state.surge.crestHeight = evald.crestHeight;
  state.surge.zMin = evald.zMin;
  state.surge.zMax = evald.zMax;

  if (
    evald.phase === "washing" &&
    !state.surge.hitThisCycle &&
    !state.surge.parriedThisCycle &&
    h.z >= -72 &&
    h.z <= -36 &&
    !h.onRefuge
  ) {
    // Crest hits once waveX crosses hero.x - 0.35 within 2.0m
    if (evald.waveX >= h.x - 0.35 && Math.abs(evald.waveX - h.x) <= 2.0) {
      if (h.invulnTimer > 0) {
        state.surge.hitThisCycle = true;
        if (h.action === "dash" && hasBlessing(state, "undertow_step") && !h.dashEvadedThreat) {
          h.dashEvadedThreat = true;
          h.undertowEmpowerTimer = 4.0;
        }
      } else {
        state.surge.hitThisCycle = true;
        events.push({
          type: "surge_wash",
          time: state.time,
          x: h.x,
          z: h.z,
          waveX: evald.waveX,
          damage: 16,
        });
        hurtHero(state, 16, "tidal_surge", events, 2.2, 0);
      }
    }
  }
}

function stepSub(state, input, dt, isFirstSub, events) {
  const h = state.hero;

  if (isFirstSub && input.pickBlessingId) {
    const res = applyBlessing(state, input.pickBlessingId);
    if (res.applied) {
      events.push({
        type: "blessing_picked",
        time: state.time,
        blessingId: input.pickBlessingId,
      });
    }
  }

  if (state.status !== "playing") {
    return;
  }

  // Pause active combat & hazards while player inspects the 3-card blessing draft
  if (state.pendingBlessingChoices && state.pendingBlessingChoices.length > 0) {
    return;
  }

  state.time += dt;

  // Buffer inputs during hitStop so fast combat taps are never dropped
  if (state.hitStop > 0) {
    state.hitStop = Math.max(0, state.hitStop - dt);
    if (isFirstSub) {
      if (input.attack) h.bufferedAttack = true;
      if (input.dash) h.bufferedDash = true;
      if (input.cleave) h.bufferedCleave = true;
    }
    return;
  }

  state.runTime += dt;

  // Update surge timing & parry windows before reading hero parry input
  updateViaductSurge(state, events);
  updateParryWindows(state);

  // Decay hero timers
  h.invulnTimer = Math.max(0, h.invulnTimer - dt);
  h.poiseTimer = Math.max(0, h.poiseTimer - dt);
  h.undertowEmpowerTimer = Math.max(0, h.undertowEmpowerTimer - dt);
  h.parryFlashTimer = Math.max(0, h.parryFlashTimer - dt);
  h.hurtTimer = Math.max(0, h.hurtTimer - dt);
  h.dashCooldown = Math.max(0, h.dashCooldown - dt);
  h.comboWindowTimer = Math.max(0, h.comboWindowTimer - dt);
  if (h.comboWindowTimer === 0 && h.action !== "attack") {
    h.comboStep = 0;
  }

  if (h.staminaRegenDelay > 0) {
    h.staminaRegenDelay = Math.max(0, h.staminaRegenDelay - dt);
  } else if (h.action !== "dash" && h.action !== "attack") {
    h.stamina = Math.min(h.maxStamina, h.stamina + STAMINA_REGEN_PER_SEC * dt);
  }

  const rawMoveX = Number(input.moveX) || 0;
  const rawMoveZ = Number(input.moveZ) || 0;
  const moveMag = Math.hypot(rawMoveX, rawMoveZ);
  const moveX = moveMag > 1 ? rawMoveX / moveMag : rawMoveX;
  const moveZ = moveMag > 1 ? rawMoveZ / moveMag : rawMoveZ;

  const freshAttack = isFirstSub && Boolean(input.attack);
  const freshDash = isFirstSub && Boolean(input.dash);
  const attackWant = freshAttack || h.bufferedAttack;
  const dashWant = freshDash || h.bufferedDash;
  const cleaveWant = (isFirstSub && Boolean(input.cleave)) || h.bufferedCleave;
  const flaskWant = isFirstSub && Boolean(input.flask);
  const kindleWant = isFirstSub && Boolean(input.kindle);

  // 1. Storm Parry requires deliberate reactive press (not mid-swing buffered attack mash)
  const canParryByAttack = freshAttack && h.action !== "attack" && h.action !== "recover";
  if (h.parryReady && (canParryByAttack || freshDash)) {
    h.bufferedAttack = false;
    h.bufferedDash = false;
    executeStormParry(state, events);
  } else {
    // 2. Hero Action Processing
    if (freshAttack && h.action === "attack" && h.actionTimer > 0.05) {
      h.bufferedAttack = true;
    }
    if (freshDash && h.action === "attack") {
      h.bufferedDash = true;
    }
    if (isFirstSub && input.cleave && h.action === "attack") {
      h.bufferedCleave = true;
    }

    if (
      dashWant &&
      (h.action === "idle" ||
        h.action === "move" ||
        h.action === "attack" ||
        h.action === "parry" ||
        h.action === "recover")
    ) {
      triggerDash(state, moveX, moveZ, events);
    } else if (
      cleaveWant &&
      h.radiance >= 100 &&
      (h.action === "idle" || h.action === "move" || h.action === "parry")
    ) {
      triggerCleave(state, moveX, moveZ, events);
    } else if (flaskWant && (h.action === "idle" || h.action === "move" || h.action === "parry")) {
      triggerFlask(state, events);
    } else if (attackWant && (h.action === "idle" || h.action === "move" || h.action === "parry")) {
      const nextStep = h.comboWindowTimer > 0 ? (h.comboStep % 3) + 1 : 1;
      startAttackStep(state, nextStep, moveX, moveZ);
    }
  }

  // 3. Advance hero state & locomotion
  if (h.action === "dash") {
    h.actionTimer += dt;
    const hasGale = hasBlessing(state, "gale_mantle");
    const dashSpeed = (hasGale ? 5.25 : 4.2) / h.actionDuration;
    h.vx = h.dashDirX * dashSpeed;
    h.vz = h.dashDirZ * dashSpeed;
    h.x += h.vx * dt;
    h.z += h.vz * dt;
    if (h.actionTimer >= h.actionDuration) {
      h.action = "idle";
      h.actionTimer = 0;
      if (h.bufferedAttack) {
        const nextStep = h.comboWindowTimer > 0 ? (h.comboStep % 3) + 1 : 1;
        startAttackStep(state, nextStep, moveX, moveZ);
      }
    }
  } else if (h.action === "attack") {
    h.actionTimer += dt;
    const spec = COMBO_STEPS[h.comboStep];
    if (spec) {
      if (h.actionTimer <= spec.hitAt) {
        const lungeSpeed = spec.lunge / spec.hitAt;
        h.vx = Math.sin(h.facing) * lungeSpeed;
        h.vz = Math.cos(h.facing) * lungeSpeed;
        h.x += h.vx * dt;
        h.z += h.vz * dt;
      } else {
        h.vx = 0;
        h.vz = 0;
      }
      if (!h.attackHasHit && h.actionTimer >= spec.hitAt) {
        h.attackHasHit = true;
        resolveHeroMeleeHit(state, events);
      }
    }
    if (h.actionTimer >= h.actionDuration) {
      const finishedStep = h.comboStep;
      h.actionTimer = 0;
      if (finishedStep >= 3) {
        h.comboStep = 0;
        h.comboWindowTimer = 0;
        h.bufferedAttack = false;
        h.action = "recover";
        h.actionDuration = 0.22;
      } else {
        h.action = "idle";
        h.comboWindowTimer = 0.55;
        if (h.bufferedCleave && h.radiance >= 100) {
          triggerCleave(state, moveX, moveZ, events);
        } else if (h.bufferedDash) {
          triggerDash(state, moveX, moveZ, events);
        } else if (h.bufferedAttack) {
          const nextStep = (h.comboStep % 3) + 1;
          startAttackStep(state, nextStep, moveX, moveZ);
        }
      }
    }
  } else if (
    h.action === "cleave" ||
    h.action === "flask" ||
    h.action === "hurt" ||
    h.action === "parry" ||
    h.action === "recover"
  ) {
    h.actionTimer += dt;
    h.vx = 0;
    h.vz = 0;
    if (h.actionTimer >= h.actionDuration) {
      h.action = "idle";
      h.actionTimer = 0;
    }
  } else {
    if (moveMag > 0.05) {
      h.action = "move";
      const u = safeUnit(moveX, moveZ, 0, -1);
      const speed = HERO_WALK_SPEED * Math.min(1, moveMag);
      h.vx = u.x * speed;
      h.vz = u.z * speed;
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      h.facing = Math.atan2(u.x, u.z);

      if (h.inWater) {
        h.footstepWaterTimer -= dt;
        if (h.footstepWaterTimer <= 0) {
          h.footstepWaterTimer = 0.34;
          events.push({
            type: "step_water",
            time: state.time,
            x: h.x,
            y: h.y,
            z: h.z,
          });
        }
      }
    } else {
      h.action = "idle";
      h.vx = 0;
      h.vz = 0;
    }
  }

  resolveHeroPosition(state);

  // Soft body separation between hero and living enemies (except while dashing)
  if (h.action !== "dash") {
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      if (e.isBoss && e.aiState === "charge") continue;
      const dx = h.x - e.x;
      const dz = h.z - e.z;
      const minDist = h.radius + e.radius;
      const dist = Math.hypot(dx, dz);
      if (dist < minDist) {
        const u = safeUnit(dx, dz, 0, 1);
        h.x = e.x + u.x * minDist;
        h.z = e.z + u.z * minDist;
      }
    }
    resolveHeroPosition(state);
  }

  // 4. Advance Cleave Waves, Enemies, Projectiles, Hazards
  updateCleaveWaves(state, dt, events);

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    if (e.isBoss) {
      updateBossAI(state, e, dt, events);
    } else {
      updateRegularEnemyAI(state, e, dt, events);
    }
    if (state.status !== "playing") break;
  }

  if (state.status === "playing") {
    updateProjectiles(state, dt, events);
  }
  if (state.status === "playing") {
    updateHazards(state, dt, events);
  }

  // Refresh parryReady indicator at end of step so UI HUD is always up-to-date
  if (state.status === "playing") {
    updateViaductSurge(state, events);
    updateParryWindows(state);
    checkBraziersAndPortcullis(state, kindleWant, events);
  }
}

export function stepSim(state, input = {}, dt = 1 / 60) {
  const events = [];
  if (!state || !Number.isFinite(dt) || dt <= 0) {
    return { events };
  }

  const maxSubDt = 1 / 30;
  const substeps = Math.max(1, Math.ceil(dt / maxSubDt));
  const subDt = dt / substeps;

  for (let i = 0; i < substeps; i++) {
    stepSub(state, input || {}, subDt, i === 0, events);
  }

  return { events };
}
