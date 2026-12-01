/**
 * Pure deterministic turn-based tactical engine for Lantern Keep.
 * Zero DOM or Three.js dependencies — runs identically in browser and Node simulation tests.
 */

import {
  TOTAL_FLOORS,
  ENEMY_TYPES,
  MUTATIONS,
  getRunModifiers,
  chapterForFloor,
} from "./content.js";
import { DIRS, keyOf, isWalkableTile, generateFloor } from "./generator.js";

function cloneTileList(tiles) {
  return tiles.map((t) => ({
    ...t,
    battlements: t.battlements ? [...t.battlements] : undefined,
    fence: t.fence ? [...t.fence] : undefined,
  }));
}

function buildTileMap(tiles) {
  const map = new Map();
  for (const t of tiles) map.set(keyOf(t.x, t.z), t);
  return map;
}

export function hasMutation(run, id) {
  return run.mutations.includes(id);
}

/**
 * Vision radius around the Knight scales dynamically with Lantern Flame (Flame-as-Life!)
 * plus Sunstone Lens mutation.
 */
export function getLanternVisionRadius(run) {
  const f = run.player.flame;
  const base = f <= 1 ? 1 : f <= 3 ? 2 : 3;
  return base + (hasMutation(run, "sunstone_lens") ? 1 : 0);
}

/**
 * True Fog of War: returns Set<"x,z"> of currently illuminated tiles.
 */
export function computeLightMap(run) {
  const lit = new Set();
  if (run.flareLitTurns > 0) {
    for (const t of run.tiles) lit.add(keyOf(t.x, t.z));
    return lit;
  }

  const radius = getLanternVisionRadius(run);
  for (const t of run.tiles) {
    const k = keyOf(t.x, t.z);
    // Knight's golden lantern aura
    const dPlayer = Math.abs(t.x - run.player.x) + Math.abs(t.z - run.player.z);
    if (dPlayer <= radius) {
      lit.add(k);
      continue;
    }
    // Permanent warm pools from lit Braziers (radius 2)
    for (const b of run.braziers) {
      if (!b.lit) continue;
      if (Math.abs(t.x - b.x) + Math.abs(t.z - b.z) <= 2) {
        lit.add(k);
        break;
      }
    }
    // Summit Rune always glimmers softly on its own tile
    if (t.x === run.rune.x && t.z === run.rune.z) {
      lit.add(k);
    }
  }
  return lit;
}

function syncLight(run) {
  const lit = computeLightMap(run);
  run.litKeys = [...lit];
  for (const k of lit) {
    if (!run.discoveredKeys.includes(k)) run.discoveredKeys.push(k);
  }
}

export function isTileLit(run, x, z) {
  return run.litKeys.includes(keyOf(x, z));
}

export function tileAt(run, x, z) {
  return run.tileMap.get(keyOf(x, z)) || null;
}

export function enemyAt(run, x, z) {
  return run.enemies.find((e) => e.x === x && e.z === z) || null;
}

export function bombAt(run, x, z) {
  return run.bombs.find((b) => b.x === x && b.z === z) || null;
}

export function brazierAt(run, x, z) {
  return run.braziers.find((b) => b.x === x && b.z === z) || null;
}

export function altarAt(run, x, z) {
  return run.altars.find((a) => !a.claimed && a.x === x && a.z === z) || null;
}

/**
 * Create a brand new 12-floor roguelite run from seed + Keep Hearth meta upgrades.
 */
export function createRun(seed, meta) {
  const mods = getRunModifiers(meta);
  const run = {
    seed: String(seed),
    floorNum: 1,
    totalFloors: TOTAL_FLOORS,
    modifiers: mods,
    status: "playing", // "playing" | "victory" | "lost"
    mutations: [],
    embersEarned: 0,
    totalKills: 0,
    cliffKills: 0,
    soulWickCounter: 0,
    totalTurns: 0,
    player: {
      x: 0,
      z: 0,
      h: 1,
      flame: mods.maxFlame,
      maxFlame: mods.maxFlame,
      facing: { dx: 1, dz: 0 },
      flareCharge: mods.flareMaxCharge, // Start every run with Flare charged & ready!
      flareMaxCharge: mods.flareMaxCharge,
    },
    // Per-floor state initialized by loadFloorIntoRun
    chapterId: "watchtower",
    chapterName: "Watchtower",
    floorName: "",
    objective: "clear",
    objectiveComplete: false,
    rune: { x: 0, z: 0 },
    tiles: [],
    tileMap: new Map(),
    braziers: [],
    altars: [],
    enemies: [],
    bombs: [],
    fireTiles: [], // [{ x, z, turns }] from Wildfire Oil
    torches: [],
    nextEntityId: 1,
    floorTurns: 0,
    rewindsLeft: mods.rewindsPerFloor,
    flareLitTurns: 0,
    litKeys: [],
    discoveredKeys: [],
    undoStack: [],
  };

  loadFloorIntoRun(run, 1);
  return run;
}

export function loadFloorIntoRun(run, floorNum) {
  const floor = generateFloor(run.seed, floorNum, run.mutations);
  run.floorNum = floorNum;
  run.chapterId = floor.chapterId;
  run.chapterName = floor.chapterName;
  run.floorName = floor.name;
  run.objective = floor.objective;
  run.objectiveComplete = false;
  run.rune = { ...floor.rune };
  run.tiles = cloneTileList(floor.tiles);
  run.tileMap = buildTileMap(run.tiles);
  run.braziers = floor.braziers.map((b) => ({ ...b }));
  run.altars = floor.altars.map((a) => ({ ...a }));
  run.enemies = floor.enemies.map((e) => ({
    ...e,
    facing: { ...e.facing },
    intent: null,
    stunTurns: 0,
  }));
  run.bombs = [];
  run.fireTiles = [];
  run.torches = floor.torches.map((t) => ({ ...t }));
  run.nextEntityId = floor.nextEntityId;
  run.floorTurns = 0;
  run.rewindsLeft = run.modifiers.rewindsPerFloor;
  run.flareLitTurns = 0;
  run.discoveredKeys = [];
  run.undoStack = [];

  const st = run.tileMap.get(keyOf(floor.start.x, floor.start.z));
  run.player.x = floor.start.x;
  run.player.z = floor.start.z;
  run.player.h = st.h;
  run.player.facing = { dx: 1, dz: 0 };

  syncLight(run);
  // Lock initial telegraphs only for enemies already in range & illuminated
  for (const e of run.enemies) {
    if (isTileLit(run, e.x, e.z)) {
      lockEnemyIntent(run, e);
    }
  }
  return run;
}

function makeSnapshot(run) {
  return {
    status: run.status,
    mutations: [...run.mutations],
    embersEarned: run.embersEarned,
    totalKills: run.totalKills,
    cliffKills: run.cliffKills,
    soulWickCounter: run.soulWickCounter,
    totalTurns: run.totalTurns,
    floorTurns: run.floorTurns,
    objectiveComplete: run.objectiveComplete,
    flareLitTurns: run.flareLitTurns,
    nextEntityId: run.nextEntityId,
    player: { ...run.player, facing: { ...run.player.facing } },
    tiles: cloneTileList(run.tiles),
    braziers: run.braziers.map((b) => ({ ...b })),
    altars: run.altars.map((a) => ({ ...a })),
    enemies: run.enemies.map((e) => ({
      ...e,
      facing: { ...e.facing },
      intent: e.intent ? JSON.parse(JSON.stringify(e.intent)) : null,
    })),
    bombs: run.bombs.map((b) => ({ ...b })),
    fireTiles: run.fireTiles.map((f) => ({ ...f })),
    litKeys: [...run.litKeys],
    discoveredKeys: [...run.discoveredKeys],
  };
}

function restoreSnapshotData(run, snap) {
  run.status = snap.status;
  run.mutations = [...snap.mutations];
  run.embersEarned = snap.embersEarned;
  run.totalKills = snap.totalKills;
  run.cliffKills = snap.cliffKills;
  run.soulWickCounter = snap.soulWickCounter;
  run.totalTurns = snap.totalTurns;
  run.floorTurns = snap.floorTurns;
  run.objectiveComplete = snap.objectiveComplete;
  run.flareLitTurns = snap.flareLitTurns;
  run.nextEntityId = snap.nextEntityId;
  run.player = { ...snap.player, facing: { ...snap.player.facing } };
  run.tiles = cloneTileList(snap.tiles);
  run.tileMap = buildTileMap(run.tiles);
  run.braziers = snap.braziers.map((b) => ({ ...b }));
  run.altars = snap.altars.map((a) => ({ ...a }));
  run.enemies = snap.enemies.map((e) => ({
    ...e,
    facing: { ...e.facing },
    intent: e.intent ? JSON.parse(JSON.stringify(e.intent)) : null,
  }));
  run.bombs = snap.bombs.map((b) => ({ ...b }));
  run.fireTiles = snap.fireTiles.map((f) => ({ ...f }));
  run.litKeys = [...snap.litKeys];
  run.discoveredKeys = [...snap.discoveredKeys];
}

function pushUndo(run) {
  run.undoStack.push(makeSnapshot(run));
  if (run.undoStack.length > 6) run.undoStack.shift();
}

export function applyRewind(run) {
  if (run.status !== "playing" || run.rewindsLeft <= 0 || run.undoStack.length === 0) {
    return null;
  }
  const snap = run.undoStack.pop();
  restoreSnapshotData(run, snap);
  run.rewindsLeft -= 1;
  return [{ type: "rewind" }];
}

// --- Valid Player Queries ---

export function getValidSteps(run) {
  if (run.status !== "playing") return [];
  const out = [];
  const { player } = run;
  for (const [dx, dz] of DIRS) {
    const nx = player.x + dx;
    const nz = player.z + dz;
    const t = tileAt(run, nx, nz);
    if (!isWalkableTile(t)) continue;
    if (Math.abs(t.h - player.h) > 1) continue;
    if (enemyAt(run, nx, nz)) continue;
    if (bombAt(run, nx, nz)) continue;
    const br = brazierAt(run, nx, nz);
    if (br) continue; // Braziers are pedestals you tap to ignite from adjacent tiles
    out.push({ x: nx, z: nz, h: t.h, dx, dz });
  }
  return out;
}

export function getValidShoves(run) {
  if (run.status !== "playing") return [];
  const out = [];
  const { player } = run;
  const pushDist = hasMutation(run, "heavy_buckler") ? 2 : 1;

  for (const [dx, dz] of DIRS) {
    const nx = player.x + dx;
    const nz = player.z + dz;
    const enemy = enemyAt(run, nx, nz);
    const bomb = bombAt(run, nx, nz);
    const target = enemy || bomb;
    if (!target) continue;
    if (Math.abs(target.h - player.h) > 1) continue;

    // Preview outcome for UI arrow color
    let outcome = "push";
    if (enemy && ENEMY_TYPES[enemy.kind].immovableUnlessStunned && enemy.stunTurns <= 0) {
      outcome = "immune";
    } else {
      const dest1 = tileAt(run, nx + dx, nz + dz);
      const dest2 = pushDist === 2 ? tileAt(run, nx + dx * 2, nz + dz * 2) : dest1;
      if (
        !dest1 ||
        (pushDist === 2 && !dest2 && dest1.type !== "wall" && dest1.h <= target.h + 1)
      ) {
        outcome = "abyss";
      } else if (dest1.type === "wall" || dest1.h > target.h + 1) {
        outcome = "slam";
      } else if (enemyAt(run, nx + dx, nz + dz) || bombAt(run, nx + dx, nz + dz)) {
        outcome = "chain";
      }
    }

    out.push({
      x: nx,
      z: nz,
      dx,
      dz,
      targetKind: enemy ? "enemy" : "bomb",
      enemy,
      bomb,
      outcome,
      pushDist,
    });
  }
  return out;
}

export function getValidBraziers(run) {
  if (run.status !== "playing") return [];
  const out = [];
  for (const [dx, dz] of DIRS) {
    const b = brazierAt(run, run.player.x + dx, run.player.z + dz);
    if (b && !b.lit && Math.abs(b.h - run.player.h) <= 1) {
      out.push({ ...b, dx, dz });
    }
  }
  return out;
}

export function getValidGrapples(run) {
  if (run.status !== "playing" || !hasMutation(run, "grapple_hook")) return [];
  const out = [];
  const { player } = run;
  for (const [dx, dz] of DIRS) {
    const midX = player.x + dx;
    const midZ = player.z + dz;
    const farX = player.x + dx * 2;
    const farZ = player.z + dz * 2;
    const midT = tileAt(run, midX, midZ);
    if (midT && midT.type === "wall") continue;
    if (enemyAt(run, midX, midZ) || bombAt(run, midX, midZ)) continue;
    if (!isTileLit(run, farX, farZ)) continue;
    const enemy = enemyAt(run, farX, farZ);
    const bomb = bombAt(run, farX, farZ);
    const target = enemy || bomb;
    if (!target) continue;
    if (Math.abs(target.h - player.h) > 1) continue;
    out.push({
      x: farX,
      z: farZ,
      pullDx: -dx,
      pullDz: -dz,
      targetKind: enemy ? "enemy" : "bomb",
      enemy,
      bomb,
    });
  }
  return out;
}

export function canCastFlare(run) {
  return run.status === "playing" && run.player.flareCharge >= run.player.flareMaxCharge;
}

// --- Combat & Environment Helpers ---

function awardEmbers(run, baseAmount) {
  run.embersEarned += Math.max(1, Math.round(baseAmount * run.modifiers.emberMult));
}

function gainFlareCharge(run, amount = 1) {
  run.player.flareCharge = Math.min(run.player.flareMaxCharge, run.player.flareCharge + amount);
}

function gainFlame(run, amount = 1) {
  run.player.flame = Math.min(run.player.maxFlame, run.player.flame + amount);
}

function damagePlayer(run, amount, events, reason = "hit") {
  run.player.flame = Math.max(0, run.player.flame - amount);
  events.push({
    type: "player_damaged",
    amount,
    flame: run.player.flame,
    reason,
    at: { x: run.player.x, z: run.player.z, h: run.player.h },
  });
  if (run.player.flame <= 0) {
    run.status = "lost";
    events.push({ type: "run_lost" });
  }
}

function crumbleTile(run, x, z, events) {
  const t = tileAt(run, x, z);
  if (!t || t.type !== "cracked") return;
  run.tiles = run.tiles.filter((tile) => !(tile.x === x && tile.z === z));
  run.tileMap.delete(keyOf(x, z));
  events.push({ type: "tile_crumble", x, z, h: t.h });
}

function killEnemy(run, enemy, events, { cliff = false, friendlyFire = false } = {}) {
  run.enemies = run.enemies.filter((e) => e.id !== enemy.id);
  run.totalKills += 1;
  gainFlareCharge(run, 1);
  const def = ENEMY_TYPES[enemy.kind];
  awardEmbers(run, def.emberReward + (cliff ? 2 : 0));

  if (cliff) {
    run.cliffKills += 1;
    if (hasMutation(run, "soul_wick")) {
      run.soulWickCounter += 1;
      if (run.soulWickCounter >= 2) {
        run.soulWickCounter = 0;
        gainFlame(run, 1);
        events.push({ type: "flame_restored", source: "soul_wick" });
      }
    }
  }
  if (friendlyFire) {
    events.push({ type: "friendly_fire_ko", id: enemy.id, kind: enemy.kind });
  }
}

function damageEnemy(run, enemy, amount, events, { friendlyFire = false, source = "hit" } = {}) {
  enemy.hp -= amount;
  if (ENEMY_TYPES[enemy.kind].isBoss && enemy.hp > 0) {
    gainFlareCharge(run, 1);
  }
  events.push({
    type: "enemy_damaged",
    id: enemy.id,
    kind: enemy.kind,
    amount,
    hp: Math.max(0, enemy.hp),
    at: { x: enemy.x, z: enemy.z, h: enemy.h },
    friendlyFire,
    source,
  });
  if (enemy.hp <= 0) {
    killEnemy(run, enemy, events, { cliff: false, friendlyFire });
    events.push({
      type: "enemy_ko",
      id: enemy.id,
      kind: enemy.kind,
      at: { x: enemy.x, z: enemy.z, h: enemy.h },
      source,
    });
  }
}

function lightBrazier(run, brazier, events) {
  if (brazier.lit) return;
  brazier.lit = true;
  gainFlame(run, 1);
  gainFlareCharge(run, 1);
  awardEmbers(run, 4);
  events.push({
    type: "brazier_lit",
    id: brazier.id,
    x: brazier.x,
    z: brazier.z,
    h: brazier.h,
  });
}

function checkObjectiveProgress(run, events) {
  if (run.status !== "playing") return;

  if (run.objective === "boss") {
    const bossAlive = run.enemies.some((e) => ENEMY_TYPES[e.kind].isBoss);
    if (!bossAlive) {
      run.objectiveComplete = true;
      awardEmbers(run, 15);
      if (run.floorNum >= run.totalFloors) {
        run.status = "victory";
        events.push({ type: "run_victory" });
      } else {
        events.push({ type: "objective_complete", objective: "boss" });
      }
    }
    return;
  }

  if (run.objective === "clear" && !run.objectiveComplete) {
    if (run.enemies.length === 0) {
      run.objectiveComplete = true;
      awardEmbers(run, 8);
      events.push({ type: "objective_complete", objective: "clear" });
    }
  } else if (run.objective === "braziers" && !run.objectiveComplete) {
    if (run.braziers.every((b) => b.lit)) {
      run.objectiveComplete = true;
      awardEmbers(run, 8);
      events.push({ type: "objective_complete", objective: "braziers" });
    }
  } else if (run.objective === "escape") {
    if (run.player.x === run.rune.x && run.player.z === run.rune.z) {
      run.objectiveComplete = true;
      awardEmbers(run, 6);
      events.push({ type: "objective_complete", objective: "escape", immediate: true });
    }
  }
}

/**
 * Push a live bomb along (dx, dz) up to `steps` tiles.
 */
function knockBomb(run, bomb, dx, dz, steps, events) {
  for (let s = 0; s < steps; s++) {
    const tx = bomb.x + dx;
    const tz = bomb.z + dz;
    const dest = tileAt(run, tx, tz);
    const otherEnemy = enemyAt(run, tx, tz);
    const otherBomb = bombAt(run, tx, tz);

    if (otherEnemy) {
      knockEnemy(run, otherEnemy, dx, dz, 1, events);
    } else if (otherBomb) {
      knockBomb(run, otherBomb, dx, dz, 1, events);
    }

    if (!dest) {
      run.bombs = run.bombs.filter((b) => b.id !== bomb.id);
      events.push({
        type: "bomb_fall",
        id: bomb.id,
        from: { x: bomb.x, z: bomb.z, h: bomb.h },
        dx,
        dz,
      });
      return;
    }

    if (dest.type === "wall" || dest.h > bomb.h + 1 || brazierAt(run, tx, tz)) {
      return;
    }

    if (
      !enemyAt(run, tx, tz) &&
      !bombAt(run, tx, tz) &&
      !(run.player.x === tx && run.player.z === tz)
    ) {
      const from = { x: bomb.x, z: bomb.z, h: bomb.h };
      bomb.x = tx;
      bomb.z = tz;
      bomb.h = dest.h;
      events.push({ type: "bomb_pushed", id: bomb.id, from, to: { x: tx, z: tz, h: dest.h } });
    }
  }
}

/**
 * Knock an enemy along (dx, dz) up to `steps` tiles, handling cliffs, walls, chains, and Boss immunities.
 */
function knockEnemy(run, enemy, dx, dz, steps, events, { fromPlayer = true } = {}) {
  const def = ENEMY_TYPES[enemy.kind];
  if (def.immovableUnlessStunned && enemy.stunTurns <= 0) {
    events.push({
      type: "enemy_resisted",
      id: enemy.id,
      kind: enemy.kind,
      at: { x: enemy.x, z: enemy.z, h: enemy.h },
    });
    return;
  }

  for (let s = 0; s < steps; s++) {
    if (!run.enemies.includes(enemy)) return;
    const tx = enemy.x + dx;
    const tz = enemy.z + dz;
    const dest = tileAt(run, tx, tz);
    const otherEnemy = enemyAt(run, tx, tz);
    const otherBomb = bombAt(run, tx, tz);

    if (otherEnemy) {
      knockEnemy(run, otherEnemy, dx, dz, 1, events, { fromPlayer });
    } else if (otherBomb) {
      knockBomb(run, otherBomb, dx, dz, 1, events);
    }

    // Off the cliff into the abyss!
    if (!dest) {
      // Chapter bosses with > 2 HP survive their first cliff drop (taking 2 dmg and leaping back!)
      if (def.isBoss && enemy.hp > 2) {
        damageEnemy(run, enemy, 2, events, { source: "cliff_drop" });
        // Leap back onto center/start safe stone
        const safe = run.tiles.find(
          (t) =>
            isWalkableTile(t) &&
            t.type !== "ember" &&
            !enemyAt(run, t.x, t.z) &&
            !brazierAt(run, t.x, t.z) &&
            !(run.player.x === t.x && run.player.z === t.z),
        );
        if (safe) {
          const from = { x: enemy.x, z: enemy.z, h: enemy.h };
          enemy.x = safe.x;
          enemy.z = safe.z;
          enemy.h = safe.h;
          enemy.intent = null;
          events.push({
            type: "boss_recover",
            id: enemy.id,
            from,
            to: { x: safe.x, z: safe.z, h: safe.h },
          });
        }
        return;
      }

      killEnemy(run, enemy, events, { cliff: true });
      events.push({
        type: "enemy_fall",
        id: enemy.id,
        kind: enemy.kind,
        from: { x: enemy.x, z: enemy.z, h: enemy.h },
        dx,
        dz,
      });
      return;
    }

    // Blocked by tall wall, steep cliff riser, or Brazier pedestal -> wall slam!
    if (dest.type === "wall" || dest.h > enemy.h + 1 || brazierAt(run, tx, tz)) {
      const dmg = 1 + (fromPlayer && hasMutation(run, "spiked_rim") ? 1 : 0);
      damageEnemy(run, enemy, dmg, events, { source: "wall_slam" });
      return;
    }

    // Blocked by player or another unit that couldn't move -> collision bump (1 dmg!)
    if (
      enemyAt(run, tx, tz) ||
      bombAt(run, tx, tz) ||
      (run.player.x === tx && run.player.z === tz)
    ) {
      damageEnemy(run, enemy, 1, events, { source: "collision" });
      return;
    }

    // Move enemy onto destination tile
    const prevX = enemy.x;
    const prevZ = enemy.z;
    const prevH = enemy.h;
    const from = { x: prevX, z: prevZ, h: prevH };
    enemy.x = tx;
    enemy.z = tz;
    enemy.h = dest.h;
    enemy.staggered = true; // Stay knocked back for 1 turn so player can follow up off cliffs!
    // Shift locked relative intent with the shoved enemy (enables Into-the-Breach friendly fire!)
    shiftEnemyIntent(run, enemy, dx, dz);
    events.push({ type: "enemy_pushed", id: enemy.id, from, to: { x: tx, z: tz, h: dest.h } });

    // Leaving cracked stone crumbles it!
    crumbleTile(run, prevX, prevZ, events);

    // Tumbled down an elevation drop -> 1 fall damage!
    if (dest.h < prevH && run.enemies.includes(enemy)) {
      damageEnemy(run, enemy, 1, events, { source: "ledge_drop" });
    }

    // Landing on Ember Grate scorches them!
    if (dest.type === "ember" && run.enemies.includes(enemy)) {
      damageEnemy(run, enemy, 1, events, { source: "ember_grate" });
    }
  }
}

// --- Enemy Intent & Resolution (Strict 1-Turn Telegraphs) ---

function traceBoltPath(run, startX, startZ, startH, dx, dz, maxRange = 3) {
  const path = [];
  for (let step = 1; step <= maxRange; step++) {
    const nx = startX + dx * step;
    const nz = startZ + dz * step;
    const t = tileAt(run, nx, nz);
    // Bolts can fly over open gaps, but stop at tall walls or higher pillars
    if (t && (t.type === "wall" || t.h > startH + 1)) break;
    path.push({ x: nx, z: nz, h: t ? t.h : startH });
    if (
      (run.player.x === nx && run.player.z === nz) ||
      enemyAt(run, nx, nz) ||
      bombAt(run, nx, nz)
    ) {
      break;
    }
  }
  return path;
}

function shiftEnemyIntent(run, enemy, dx, dz) {
  if (!enemy.intent) return;
  const it = enemy.intent;
  if (it.kind === "melee" || it.kind === "slam") {
    it.target = { x: enemy.x + it.dx, z: enemy.z + it.dz };
  } else if (it.kind === "bolt" || it.kind === "shadow_lance") {
    it.path = traceBoltPath(run, enemy.x, enemy.z, enemy.h, it.dx, it.dz, 3);
  } else if (it.kind === "sweep") {
    it.targets = computeSweepTargets(enemy.x, enemy.z, it.dx, it.dz);
  } else if (it.kind === "fissure") {
    it.targets = computeFissureTargets(run, enemy.x, enemy.z);
  }
}

function computeSweepTargets(ex, ez, dx, dz) {
  const px = -dz;
  const pz = dx;
  return [
    { x: ex + dx, z: ez + dz },
    { x: ex + dx + px, z: ez + dz + pz },
    { x: ex + dx - px, z: ez + dz - pz },
  ];
}

function computeFissureTargets(run, ex, ez) {
  const out = [];
  for (const [dx, dz] of DIRS) {
    for (let step = 1; step <= 2; step++) {
      const nx = ex + dx * step;
      const nz = ez + dz * step;
      const t = tileAt(run, nx, nz);
      if (!t || t.type === "wall") break;
      out.push({ x: nx, z: nz });
    }
  }
  return out;
}

function lockEnemyIntent(run, enemy) {
  enemy.intent = null;
  if (enemy.stunTurns > 0) return;
  const { player } = run;
  const dx = player.x - enemy.x;
  const dz = player.z - enemy.z;
  const dist = Math.abs(dx) + Math.abs(dz);
  const hDiff = Math.abs(player.h - enemy.h);

  if (enemy.kind === "stalker" || enemy.kind === "wisp") {
    if (dist === 1 && hDiff <= 1) {
      enemy.facing = { dx, dz };
      enemy.intent = { kind: "melee", dx, dz, target: { x: player.x, z: player.z }, dmg: 1 };
    }
    return;
  }

  if (enemy.kind === "brute") {
    if (dist === 1 && hDiff <= 1) {
      enemy.facing = { dx, dz };
      enemy.intent = {
        kind: "slam",
        dx,
        dz,
        target: { x: player.x, z: player.z },
        dmg: 1,
        knock: 1,
      };
    }
    return;
  }

  if (enemy.kind === "slinger" || enemy.kind === "hollow") {
    if ((dx === 0 || dz === 0) && dist >= 1 && dist <= 3) {
      const sx = Math.sign(dx);
      const sz = Math.sign(dz);
      const path = traceBoltPath(run, enemy.x, enemy.z, enemy.h, sx, sz, 3);
      if (path.some((p) => p.x === player.x && p.z === player.z)) {
        enemy.facing = { dx: sx, dz: sz };
        enemy.intent = {
          kind: enemy.kind === "hollow" ? "shadow_lance" : "bolt",
          dx: sx,
          dz: sz,
          path,
          dmg: 1,
        };
      }
    }
    return;
  }

  if (enemy.kind === "bomber") {
    if (dist >= 1 && dist <= 3) {
      enemy.facing = { dx: Math.sign(dx) || 0, dz: Math.sign(dz) || 0 };
      enemy.intent = { kind: "bomb_lob", target: { x: player.x, z: player.z } };
    }
    return;
  }

  if (enemy.kind === "warden") {
    if (dist === 1 && hDiff <= 1) {
      const sx = Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0;
      const sz = sx === 0 ? Math.sign(dz) : 0;
      enemy.facing = { dx: sx, dz: sz };
      enemy.intent = {
        kind: "sweep",
        dx: sx,
        dz: sz,
        targets: computeSweepTargets(enemy.x, enemy.z, sx, sz),
        dmg: 1,
      };
    }
    return;
  }

  if (enemy.kind === "golem") {
    if (run.floorTurns % 2 === 1) {
      enemy.intent = { kind: "bomb_lob", target: { x: player.x, z: player.z } };
    } else {
      enemy.intent = {
        kind: "fissure",
        targets: computeFissureTargets(run, enemy.x, enemy.z),
        dmg: 1,
      };
    }
  }
}

function strikeTile(run, tx, tz, dmg, knockDx, knockDz, attackerId, events) {
  if (run.player.x === tx && run.player.z === tz) {
    damagePlayer(run, dmg, events, "enemy_attack");
    if (run.status === "playing" && (knockDx || knockDz)) {
      const kx = run.player.x + knockDx;
      const kz = run.player.z + knockDz;
      const kt = tileAt(run, kx, kz);
      if (
        isWalkableTile(kt) &&
        kt.h <= run.player.h + 1 &&
        !enemyAt(run, kx, kz) &&
        !brazierAt(run, kx, kz)
      ) {
        const from = { x: run.player.x, z: run.player.z, h: run.player.h };
        run.player.x = kx;
        run.player.z = kz;
        run.player.h = kt.h;
        events.push({ type: "player_knocked", from, to: { x: kx, z: kz, h: kt.h } });
      }
    }
    return true;
  }
  const victim = enemyAt(run, tx, tz);
  if (victim && victim.id !== attackerId) {
    damageEnemy(run, victim, dmg, events, { friendlyFire: true, source: "friendly_fire" });
    if (run.enemies.includes(victim) && (knockDx || knockDz)) {
      knockEnemy(run, victim, knockDx, knockDz, 1, events, { fromPlayer: false });
    }
    return true;
  }
  return false;
}

function detonateBomb(run, bomb, events) {
  run.bombs = run.bombs.filter((b) => b.id !== bomb.id);
  const blast = [
    { x: bomb.x, z: bomb.z },
    { x: bomb.x + 1, z: bomb.z },
    { x: bomb.x - 1, z: bomb.z },
    { x: bomb.x, z: bomb.z + 1 },
    { x: bomb.x, z: bomb.z - 1 },
  ];
  events.push({
    type: "bomb_explode",
    id: bomb.id,
    at: { x: bomb.x, z: bomb.z, h: bomb.h },
    blast,
  });

  for (const cell of blast) {
    if (run.player.x === cell.x && run.player.z === cell.z) {
      damagePlayer(run, 1, events, "bomb");
    }
    const e = enemyAt(run, cell.x, cell.z);
    if (e) {
      // Ember Bombs deal 2 dmg to enemies & Cinder Golem!
      damageEnemy(run, e, 2, events, { friendlyFire: true, source: "bomb" });
    }
    crumbleTile(run, cell.x, cell.z, events);
  }
}

function runEnemyPhase(run, events) {
  if (run.status !== "playing") return;

  // 1. Live Ember Bombs tick & explode!
  const currentBombs = [...run.bombs];
  for (const b of currentBombs) {
    if (!run.bombs.includes(b)) continue;
    b.fuse -= 1;
    if (b.fuse <= 0) {
      detonateBomb(run, b, events);
    }
  }
  if (run.status !== "playing") return;

  // 2. Wildfire Oil burning tiles scorch enemies
  for (let i = run.fireTiles.length - 1; i >= 0; i--) {
    const ft = run.fireTiles[i];
    const e = enemyAt(run, ft.x, ft.z);
    if (e) damageEnemy(run, e, 1, events, { source: "wildfire" });
    ft.turns -= 1;
    if (ft.turns <= 0) run.fireTiles.splice(i, 1);
  }
  checkObjectiveProgress(run, events);
  if (run.status !== "playing") return;

  // 3. Part A: Resolve previously telegraphed intents!
  const actors = [...run.enemies];
  for (const e of actors) {
    if (!run.enemies.includes(e) || run.status !== "playing") continue;
    if (e.stunTurns > 0 || !e.intent) continue;
    const it = e.intent;
    e.intent = null;

    if (it.kind === "melee" || it.kind === "slam") {
      events.push({
        type: "enemy_attack",
        id: e.id,
        kind: it.kind,
        from: { x: e.x, z: e.z, h: e.h },
        dx: it.dx,
        dz: it.dz,
      });
      strikeTile(
        run,
        it.target.x,
        it.target.z,
        it.dmg,
        it.knock ? it.dx : 0,
        it.knock ? it.dz : 0,
        e.id,
        events,
      );
    } else if (it.kind === "bolt" || it.kind === "shadow_lance") {
      // Re-trace from current shifted position so shoved archers shoot the new line!
      const path = traceBoltPath(run, e.x, e.z, e.h, it.dx, it.dz, 3);
      events.push({
        type: "enemy_bolt",
        id: e.id,
        kind: it.kind,
        from: { x: e.x, z: e.z, h: e.h },
        path,
      });
      for (const cell of path) {
        if (strikeTile(run, cell.x, cell.z, it.dmg, 0, 0, e.id, events)) break;
      }
    } else if (it.kind === "sweep" || it.kind === "fissure") {
      events.push({
        type: "enemy_aoe",
        id: e.id,
        kind: it.kind,
        targets: it.targets,
      });
      for (const cell of it.targets) {
        strikeTile(run, cell.x, cell.z, it.dmg, 0, 0, e.id, events);
      }
    } else if (it.kind === "bomb_lob") {
      const t = tileAt(run, it.target.x, it.target.z);
      if (
        isWalkableTile(t) &&
        !bombAt(run, it.target.x, it.target.z) &&
        !brazierAt(run, it.target.x, it.target.z) &&
        !(run.player.x === it.target.x && run.player.z === it.target.z)
      ) {
        const bomb = {
          id: run.nextEntityId++,
          x: it.target.x,
          z: it.target.z,
          h: t.h,
          fuse: 1,
        };
        run.bombs.push(bomb);
        events.push({ type: "bomb_spawned", bomb: { ...bomb }, from: { x: e.x, z: e.z, h: e.h } });
      }
    }
  }

  checkObjectiveProgress(run, events);
  if (run.status !== "playing") return;

  // 4. Part B: Enemy Movement & Locking New Telegraphs
  const lit = computeLightMap(run);
  const litBraziersCount = run.braziers.filter((b) => b.lit).length;

  for (const e of [...run.enemies]) {
    if (!run.enemies.includes(e)) continue;
    if (e.stunTurns > 0) {
      e.stunTurns -= 1;
      e.staggered = false;
      continue;
    }

    // Staggered enemies (just shoved!) hold their pushed position this turn instead of rubber-banding back
    if (e.staggered) {
      e.staggered = false;
      lockEnemyIntent(run, e);
      continue;
    }

    const eLit = lit.has(keyOf(e.x, e.z));

    // Boss F4: Bridge Warden summons a Stalker every 3 turns (up to 3 reinforcements total)
    if (e.kind === "warden") {
      e.summonCooldown = (e.summonCooldown ?? 2) - 1;
      e.summonsUsed = e.summonsUsed ?? 0;
      const minions = run.enemies.filter((x) => !ENEMY_TYPES[x.kind].isBoss).length;
      if (e.summonCooldown <= 0 && minions < 2 && e.summonsUsed < 3) {
        const spot = run.tiles.find(
          (t) =>
            isWalkableTile(t) &&
            t.type !== "ember" &&
            !enemyAt(run, t.x, t.z) &&
            !bombAt(run, t.x, t.z) &&
            !brazierAt(run, t.x, t.z) &&
            Math.abs(t.x - run.player.x) + Math.abs(t.z - run.player.z) >= 2,
        );
        if (spot) {
          const m = {
            id: run.nextEntityId++,
            kind: "stalker",
            x: spot.x,
            z: spot.z,
            h: spot.h,
            hp: 1,
            maxHp: 1,
            facing: { dx: 0, dz: 1 },
            intent: null,
            stunTurns: 0,
          };
          run.enemies.push(m);
          e.summonCooldown = 3;
          e.summonsUsed += 1;
          events.push({ type: "enemy_summoned", enemy: { ...m } });
        }
      }
    }

    // Boss F12: Hollow Lantern snuffs an adjacent lit Brazier if possible!
    if (e.kind === "hollow") {
      for (const [dx, dz] of DIRS) {
        const b = brazierAt(run, e.x + dx, e.z + dz);
        if (b && b.lit) {
          b.lit = false;
          events.push({ type: "brazier_snuffed", id: b.id, x: b.x, z: b.z });
          break;
        }
      }
    }

    // Shadow Wisp & unlit Hollow Lantern blink through darkness!
    if ((e.kind === "wisp" && !eLit) || (e.kind === "hollow" && litBraziersCount < 2 && !eLit)) {
      const darkSpots = run.tiles.filter(
        (t) =>
          isWalkableTile(t) &&
          t.type !== "ember" &&
          !lit.has(keyOf(t.x, t.z)) &&
          !enemyAt(run, t.x, t.z) &&
          !bombAt(run, t.x, t.z) &&
          !brazierAt(run, t.x, t.z) &&
          !(t.x === run.player.x && t.z === run.player.z),
      );
      if (darkSpots.length > 0) {
        // Pick dark tile closest to knight (distance 2)
        darkSpots.sort(
          (a, b) =>
            Math.abs(Math.abs(a.x - run.player.x) + Math.abs(a.z - run.player.z) - 2) -
            Math.abs(Math.abs(b.x - run.player.x) + Math.abs(b.z - run.player.z) - 2),
        );
        const dest = darkSpots[0];
        const from = { x: e.x, z: e.z, h: e.h };
        e.x = dest.x;
        e.z = dest.z;
        e.h = dest.h;
        events.push({
          type: "enemy_blink",
          id: e.id,
          from,
          to: { x: dest.x, z: dest.z, h: dest.h },
        });
      }
    } else {
      // Standard tactical step toward ideal position
      const dist = Math.abs(e.x - run.player.x) + Math.abs(e.z - run.player.z);
      const wantsLine = e.kind === "slinger" || e.kind === "hollow";
      const wantsMid = e.kind === "bomber";
      const inRangeAlready =
        (wantsLine && (e.x === run.player.x || e.z === run.player.z) && dist >= 1 && dist <= 3) ||
        (wantsMid && dist >= 1 && dist <= 3) ||
        (!wantsLine && !wantsMid && dist === 1 && Math.abs(e.h - run.player.h) <= 1);

      let movedThisTurn = false;
      if (!inRangeAlready) {
        let bestMove = null;
        let bestScore = Infinity;
        for (const [dx, dz] of DIRS) {
          const nx = e.x + dx;
          const nz = e.z + dz;
          const nt = tileAt(run, nx, nz);
          if (!isWalkableTile(nt)) continue;
          if (Math.abs(nt.h - e.h) > 1) continue;
          if (nt.type === "ember") continue;
          if (nx === run.player.x && nz === run.player.z) continue;
          if (enemyAt(run, nx, nz) || bombAt(run, nx, nz) || brazierAt(run, nx, nz)) continue;

          const nd = Math.abs(nx - run.player.x) + Math.abs(nz - run.player.z);
          let score = nd;
          if (wantsLine) {
            const aligned = nx === run.player.x || nz === run.player.z;
            score = (aligned && nd >= 2 && nd <= 3 ? -10 : 0) + Math.abs(nd - 2.5);
          } else if (wantsMid) {
            score = Math.abs(nd - 2.5);
          }
          if (score < bestScore) {
            bestScore = score;
            bestMove = { x: nx, z: nz, h: nt.h, dx, dz };
          }
        }
        if (bestMove) {
          const prevX = e.x;
          const prevZ = e.z;
          const from = { x: prevX, z: prevZ, h: e.h };
          e.x = bestMove.x;
          e.z = bestMove.z;
          e.h = bestMove.h;
          e.facing = { dx: bestMove.dx, dz: bestMove.dz };
          movedThisTurn = true;
          events.push({ type: "enemy_step", id: e.id, from, to: { x: e.x, z: e.z, h: e.h } });
          crumbleTile(run, prevX, prevZ, events);
        }
      }

      // Ranged enemies spend their turn repositioning before aiming next turn (prevents mirror stalemates!)
      if (movedThisTurn && (wantsLine || wantsMid)) {
        e.intent = null;
        continue;
      }
    }

    // Lock new 1-turn telegraph for next turn
    lockEnemyIntent(run, e);
  }

  // Decrement temporary full-tower Flare light at end of enemy phase
  if (run.flareLitTurns > 0) run.flareLitTurns -= 1;
  syncLight(run);
}

// --- Public Player Actions ---

function finalizePlayerTurn(run, events) {
  run.floorTurns += 1;
  run.totalTurns += 1;
  syncLight(run);
  checkObjectiveProgress(run, events);
  if (run.status === "playing" && !(run.objective === "escape" && run.objectiveComplete)) {
    runEnemyPhase(run, events);
  }
  return events;
}

export function applyStep(run, tx, tz) {
  const step = getValidSteps(run).find((s) => s.x === tx && s.z === tz);
  if (!step) return null;
  pushUndo(run);

  const prevX = run.player.x;
  const prevZ = run.player.z;
  const from = { x: prevX, z: prevZ, h: run.player.h };
  run.player.x = step.x;
  run.player.z = step.z;
  run.player.h = step.h;
  run.player.facing = { dx: step.dx, dz: step.dz };

  const events = [{ type: "player_step", from, to: { x: step.x, z: step.z, h: step.h } }];

  // Cracked Stone crumbles behind you unless you have Cinder Treads!
  if (!hasMutation(run, "cinder_boots")) {
    crumbleTile(run, prevX, prevZ, events);
  }

  // Stepping onto Ember Grate scorches unless Cinder Treads!
  const destT = tileAt(run, step.x, step.z);
  if (destT && destT.type === "ember" && !hasMutation(run, "cinder_boots")) {
    damagePlayer(run, 1, events, "ember_grate");
    if (run.status !== "playing") return events;
  }

  // Auto-claim free Lantern Shrine on step; Ember Altar prompts player or auto-claims if called via claimAltar
  const altar = altarAt(run, step.x, step.z);
  if (altar && altar.flameCost === 0) {
    altar.claimed = true;
    run.mutations.push(altar.mutationId);
    events.push({
      type: "altar_claimed",
      altar: { ...altar },
      mutation: MUTATIONS[altar.mutationId],
    });
  } else if (altar && altar.flameCost > 0) {
    events.push({
      type: "ember_altar_prompt",
      altar: { ...altar },
      mutation: MUTATIONS[altar.mutationId],
    });
  }

  return finalizePlayerTurn(run, events);
}

/**
 * Claim a paid Ember Altar (offers 1 Flame for an ember-tier mutation; free action on top of the altar).
 */
export function claimEmberAltar(run, altarId) {
  const altar = run.altars.find((a) => a.id === altarId && !a.claimed);
  if (!altar || run.status !== "playing") return null;
  if (run.player.flame <= altar.flameCost) return null; // Never kill yourself on an altar
  pushUndo(run);
  run.player.flame -= altar.flameCost;
  altar.claimed = true;
  run.mutations.push(altar.mutationId);
  syncLight(run);
  return [{ type: "altar_claimed", altar: { ...altar }, mutation: MUTATIONS[altar.mutationId] }];
}

export function applyShove(run, tx, tz) {
  const shove = getValidShoves(run).find((s) => s.x === tx && s.z === tz);
  if (!shove) return null;
  pushUndo(run);

  run.player.facing = { dx: shove.dx, dz: shove.dz };
  const events = [
    {
      type: "player_shove",
      dx: shove.dx,
      dz: shove.dz,
      at: { x: run.player.x, z: run.player.z, h: run.player.h },
    },
  ];

  if (shove.enemy) {
    knockEnemy(run, shove.enemy, shove.dx, shove.dz, shove.pushDist, events, { fromPlayer: true });
  } else if (shove.bomb) {
    knockBomb(run, shove.bomb, shove.dx, shove.dz, shove.pushDist, events);
  }

  return finalizePlayerTurn(run, events);
}

export function applyGrapple(run, tx, tz) {
  const grp = getValidGrapples(run).find((g) => g.x === tx && g.z === tz);
  if (!grp) return null;
  pushUndo(run);

  run.player.facing = { dx: -grp.pullDx, dz: -grp.pullDz };
  const events = [
    {
      type: "player_grapple",
      from: { x: run.player.x, z: run.player.z, h: run.player.h },
      to: { x: tx, z: tz },
    },
  ];

  if (grp.enemy) {
    knockEnemy(run, grp.enemy, grp.pullDx, grp.pullDz, 1, events, { fromPlayer: true });
  } else if (grp.bomb) {
    knockBomb(run, grp.bomb, grp.pullDx, grp.pullDz, 1, events);
  }

  return finalizePlayerTurn(run, events);
}

export function applyLightBrazier(run, bx, bz) {
  const b = getValidBraziers(run).find((x) => x.x === bx && x.z === bz);
  if (!b) return null;
  pushUndo(run);

  run.player.facing = { dx: b.dx, dz: b.dz };
  const brazier = brazierAt(run, bx, bz);
  const events = [];
  lightBrazier(run, brazier, events);

  return finalizePlayerTurn(run, events);
}

/**
 * Radial Lantern Flare: illuminates entire tower for 1 turn, lights adjacent Braziers,
 * pushes adjacent enemies & live bombs outward 1 tile, and stuns Cinder Golem!
 */
export function applyFlare(run) {
  if (!canCastFlare(run)) return null;
  pushUndo(run);

  run.player.flareCharge = 0;
  run.flareLitTurns = 2; // Stays lit through enemy phase + start of player's next turn!
  const events = [
    {
      type: "player_flare",
      at: { x: run.player.x, z: run.player.z, h: run.player.h },
    },
  ];

  for (const [dx, dz] of DIRS) {
    const nx = run.player.x + dx;
    const nz = run.player.z + dz;
    const br = brazierAt(run, nx, nz);
    if (br && !br.lit && Math.abs(br.h - run.player.h) <= 1) {
      lightBrazier(run, br, events);
    }

    const e = enemyAt(run, nx, nz);
    if (e && Math.abs(e.h - run.player.h) <= 1) {
      // Stun Cinder Golem (cracks its molten armor so it can be shoved!)
      if (ENEMY_TYPES[e.kind].immovableUnlessStunned) {
        e.stunTurns = 2;
        e.intent = null;
        events.push({ type: "enemy_stunned", id: e.id, kind: e.kind });
      }
      if (hasMutation(run, "radiant_wave")) {
        damageEnemy(run, e, 1, events, { source: "solar_prism" });
      }
      if (run.enemies.includes(e)) {
        knockEnemy(run, e, dx, dz, 1, events, { fromPlayer: true });
      }
    }

    const b = bombAt(run, nx, nz);
    if (b && Math.abs(b.h - run.player.h) <= 1) {
      knockBomb(run, b, dx, dz, 1, events);
    }

    // Wildfire Oil leaves burning tiles around knight!
    if (hasMutation(run, "oil_flask")) {
      const t = tileAt(run, nx, nz);
      if (isWalkableTile(t)) {
        run.fireTiles.push({ x: nx, z: nz, turns: 2 });
      }
    }
  }

  return finalizePlayerTurn(run, events);
}

export function applyWait(run) {
  if (run.status !== "playing") return null;
  pushUndo(run);
  const events = [{ type: "player_wait" }];
  return finalizePlayerTurn(run, events);
}

export function ascendNextFloor(run) {
  if (run.status !== "playing" || !run.objectiveComplete) return false;
  if (run.floorNum >= run.totalFloors) {
    run.status = "victory";
    return true;
  }
  // Chapter Gate Rekindle: defeating a Chapter Boss restores +1 Flame & recharges Flare!
  if (run.objective === "boss") {
    gainFlame(run, 1);
    run.player.flareCharge = run.player.flareMaxCharge;
  }
  loadFloorIntoRun(run, run.floorNum + 1);
  return true;
}

// --- Turn-Level Auto-Save Serialization ---

export function serializeRun(run) {
  const { tileMap, ...plain } = run;
  return plain;
}

export function deserializeRun(data) {
  if (!data || !Array.isArray(data.tiles) || !data.player) return null;
  const run = {
    ...data,
    tileMap: buildTileMap(data.tiles),
  };
  return run;
}

export function getChapterInfo(run) {
  return chapterForFloor(run.floorNum);
}
