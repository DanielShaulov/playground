/**
 * Seeded procedural 3D cutaway tower generator for Lantern Keep (Floors 1–12).
 * Combines 6 handcrafted architectural silhouettes (rotated/mirrored per seed)
 * plus 3 dedicated Chapter Boss Arenas with chapter hazards, physical Altars,
 * unlit Braziers, and BFS reachability/fairness verification.
 */

import { createRng, hashSeed } from "./rng.js";
import {
  chapterForFloor,
  ENEMY_TYPES,
  SHRINE_MUTATION_IDS,
  EMBER_MUTATION_IDS,
  ALL_MUTATION_IDS,
} from "./content.js";

export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function keyOf(x, z) {
  return `${x},${z}`;
}

export function isWalkableTile(tile) {
  return Boolean(tile && tile.type !== "wall");
}

/**
 * Six multi-elevation 5x5 cutaway silhouettes.
 * Each has guaranteed cliff overhangs, a tall cutaway rear keep (so rotating 360° reveals
 * hidden ledges/altars), connected ±1 elevation stairs, and cozy diorama proportions.
 */
const SILHOUETTES = [
  {
    name: "Watchtower Cutaway",
    start: { x: 2, z: 2 },
    rune: { x: 1, z: 1 },
    tiles: [
      { x: 1, z: 4, h: 0, type: "rune_decor" },
      { x: 2, z: 4, h: 0, type: "wood" },
      { x: 1, z: 3, h: 1, type: "wood_stairs" },
      { x: 0, z: 2, h: 1, type: "rune_decor" },
      { x: 1, z: 2, h: 1, type: "stone" },
      { x: 2, z: 2, h: 1, type: "stone" },
      { x: 2, z: 3, h: 1, type: "stone" },
      { x: 3, z: 2, h: 1, type: "stone" },
      { x: 4, z: 2, h: 1, type: "cliff", fence: ["z-"] },
      { x: 4, z: 3, h: 1, type: "cliff", fence: ["x+"] },
      { x: 3, z: 3, h: 1, type: "cliff" },
      { x: 0, z: 1, h: 2, type: "wood_balcony", underDoor: true },
      { x: 0, z: 0, h: 2, type: "wood_balcony" },
      { x: 2, z: 1, h: 2, type: "spiral_stairs" },
      { x: 2, z: 0, h: 2, type: "stone" },
      { x: 1, z: 0, h: 3, type: "stone", battlements: ["z-", "x-"] },
      { x: 1, z: 1, h: 3, type: "summit_rune", battlements: ["x-"] },
      { x: 3, z: 1, h: 2, type: "wall", battlements: ["x+"] },
      { x: 3, z: 0, h: 3, type: "wall", battlements: ["z-", "x+"] },
    ],
  },
  {
    name: "Split Bastion",
    start: { x: 0, z: 3 },
    rune: { x: 4, z: 0 },
    tiles: [
      { x: 0, z: 3, h: 1, type: "stone" },
      { x: 1, z: 3, h: 1, type: "stone" },
      { x: 2, z: 3, h: 1, type: "wood" },
      { x: 3, z: 3, h: 1, type: "cliff", fence: ["z+"] },
      { x: 0, z: 2, h: 1, type: "wood" },
      { x: 1, z: 2, h: 3, type: "wall", battlements: ["x-", "z+"] },
      { x: 2, z: 2, h: 3, type: "wall", battlements: ["z+"] },
      { x: 3, z: 2, h: 1, type: "stone" },
      { x: 4, z: 2, h: 2, type: "spiral_stairs" },
      { x: 0, z: 1, h: 2, type: "wood_stairs" },
      { x: 1, z: 1, h: 2, type: "stone" },
      { x: 2, z: 1, h: 2, type: "rune_decor" },
      { x: 3, z: 1, h: 2, type: "wood" },
      { x: 4, z: 1, h: 2, type: "cliff" },
      { x: 1, z: 0, h: 2, type: "wood_balcony", underDoor: true },
      { x: 3, z: 0, h: 2, type: "stone" },
      { x: 4, z: 0, h: 2, type: "summit_rune", battlements: ["z-", "x+"] },
    ],
  },
  {
    name: "Spiral Keep",
    start: { x: 2, z: 4 },
    rune: { x: 2, z: 2 },
    tiles: [
      { x: 2, z: 4, h: 1, type: "stone" },
      { x: 3, z: 4, h: 1, type: "stone" },
      { x: 4, z: 4, h: 1, type: "cliff", fence: ["x+"] },
      { x: 4, z: 3, h: 1, type: "wood" },
      { x: 3, z: 3, h: 1, type: "stone" },
      { x: 4, z: 2, h: 1, type: "cliff" },
      { x: 4, z: 1, h: 2, type: "wood_stairs" },
      { x: 3, z: 1, h: 2, type: "stone" },
      { x: 2, z: 1, h: 2, type: "rune_decor" },
      { x: 1, z: 1, h: 2, type: "wood" },
      { x: 1, z: 2, h: 2, type: "stone" },
      { x: 0, z: 2, h: 2, type: "cliff", fence: ["x-"] },
      { x: 1, z: 3, h: 2, type: "wood_balcony", underDoor: true },
      { x: 2, z: 3, h: 2, type: "spiral_stairs" },
      { x: 3, z: 2, h: 3, type: "stone" },
      { x: 2, z: 2, h: 3, type: "summit_rune" },
      { x: 1, z: 0, h: 3, type: "wall", battlements: ["z-", "x-"] },
      { x: 3, z: 0, h: 3, type: "wall", battlements: ["z-", "x+"] },
    ],
  },
  {
    name: "Twin Parapet",
    start: { x: 1, z: 4 },
    rune: { x: 3, z: 0 },
    tiles: [
      { x: 0, z: 4, h: 1, type: "cliff" },
      { x: 1, z: 4, h: 1, type: "stone" },
      { x: 2, z: 4, h: 1, type: "wood" },
      { x: 3, z: 4, h: 1, type: "stone" },
      { x: 1, z: 3, h: 1, type: "stone" },
      { x: 3, z: 3, h: 1, type: "stone" },
      { x: 4, z: 3, h: 1, type: "cliff", fence: ["x+"] },
      { x: 0, z: 2, h: 1, type: "cliff" },
      { x: 1, z: 2, h: 2, type: "wood_stairs" },
      { x: 2, z: 2, h: 2, type: "wood" },
      { x: 3, z: 2, h: 2, type: "spiral_stairs" },
      { x: 1, z: 1, h: 2, type: "stone" },
      { x: 2, z: 1, h: 3, type: "wall", battlements: ["z-"] },
      { x: 3, z: 1, h: 2, type: "rune_decor" },
      { x: 4, z: 1, h: 2, type: "cliff" },
      { x: 0, z: 1, h: 2, type: "wood_balcony", underDoor: true },
      { x: 1, z: 0, h: 2, type: "stone", battlements: ["z-", "x-"] },
      { x: 3, z: 0, h: 3, type: "summit_rune", battlements: ["z-", "x+"] },
    ],
  },
  {
    name: "Crumbling Courtyard",
    start: { x: 2, z: 3 },
    rune: { x: 2, z: 0 },
    tiles: [
      { x: 1, z: 4, h: 1, type: "cliff" },
      { x: 2, z: 4, h: 1, type: "stone" },
      { x: 3, z: 4, h: 1, type: "cliff" },
      { x: 0, z: 3, h: 1, type: "wood" },
      { x: 1, z: 3, h: 1, type: "stone" },
      { x: 2, z: 3, h: 1, type: "stone" },
      { x: 3, z: 3, h: 1, type: "stone" },
      { x: 4, z: 3, h: 1, type: "wood" },
      { x: 0, z: 2, h: 2, type: "wood_stairs" },
      { x: 1, z: 2, h: 1, type: "rune_decor" },
      { x: 2, z: 2, h: 3, type: "wall", battlements: ["z+"] },
      { x: 3, z: 2, h: 1, type: "rune_decor" },
      { x: 4, z: 2, h: 2, type: "spiral_stairs" },
      { x: 0, z: 1, h: 2, type: "stone" },
      { x: 1, z: 1, h: 2, type: "wood" },
      { x: 3, z: 1, h: 2, type: "wood" },
      { x: 4, z: 1, h: 2, type: "stone" },
      { x: 1, z: 0, h: 2, type: "stone", battlements: ["x-"] },
      { x: 2, z: 0, h: 2, type: "summit_rune", battlements: ["z-"] },
      { x: 3, z: 0, h: 2, type: "stone", battlements: ["x+"] },
    ],
  },
  {
    name: "Cliffside Belfry",
    start: { x: 0, z: 2 },
    rune: { x: 3, z: 1 },
    tiles: [
      { x: 0, z: 3, h: 1, type: "cliff" },
      { x: 0, z: 2, h: 1, type: "stone" },
      { x: 1, z: 2, h: 1, type: "stone" },
      { x: 1, z: 3, h: 1, type: "wood" },
      { x: 2, z: 3, h: 1, type: "stone" },
      { x: 3, z: 3, h: 1, type: "cliff", fence: ["z+"] },
      { x: 2, z: 2, h: 1, type: "rune_decor" },
      { x: 3, z: 2, h: 2, type: "spiral_stairs" },
      { x: 4, z: 2, h: 2, type: "cliff", fence: ["x+"] },
      { x: 1, z: 1, h: 2, type: "wood_stairs" },
      { x: 0, z: 1, h: 2, type: "wood_balcony", underDoor: true },
      { x: 2, z: 1, h: 3, type: "wall", battlements: ["x-"] },
      { x: 3, z: 1, h: 3, type: "summit_rune" },
      { x: 4, z: 1, h: 2, type: "stone" },
      { x: 1, z: 0, h: 2, type: "stone" },
      { x: 2, z: 0, h: 2, type: "wood" },
      { x: 3, z: 0, h: 3, type: "stone", battlements: ["z-", "x+"] },
    ],
  },
];

/** Dedicated Boss Arenas for Floors 4, 8, and 12 */
const BOSS_ARENAS = {
  4: {
    name: "Bridge Warden's Crossing",
    start: { x: 2, z: 4 },
    bossPos: { x: 2, z: 1 },
    rune: { x: 2, z: 0 },
    braziers: [
      { x: 0, z: 2 },
      { x: 4, z: 2 },
    ],
    altarPos: { x: 0, z: 1 },
    tiles: [
      { x: 1, z: 4, h: 1, type: "stone" },
      { x: 2, z: 4, h: 1, type: "stone" },
      { x: 3, z: 4, h: 1, type: "stone" },
      { x: 1, z: 3, h: 1, type: "cracked" },
      { x: 2, z: 3, h: 1, type: "wood" },
      { x: 3, z: 3, h: 1, type: "cracked" },
      { x: 0, z: 2, h: 1, type: "cliff" },
      { x: 1, z: 2, h: 1, type: "stone" },
      { x: 2, z: 2, h: 1, type: "rune_decor" },
      { x: 3, z: 2, h: 1, type: "stone" },
      { x: 4, z: 2, h: 1, type: "cliff" },
      { x: 0, z: 1, h: 2, type: "wood_stairs" },
      { x: 1, z: 1, h: 2, type: "stone" },
      { x: 2, z: 1, h: 2, type: "stone" },
      { x: 3, z: 1, h: 2, type: "stone" },
      { x: 4, z: 1, h: 2, type: "spiral_stairs" },
      { x: 1, z: 0, h: 3, type: "wall", battlements: ["z-", "x-"] },
      { x: 2, z: 0, h: 2, type: "summit_rune", battlements: ["z-"] },
      { x: 3, z: 0, h: 3, type: "wall", battlements: ["z-", "x+"] },
    ],
  },
  8: {
    name: "The Cinder Foundry",
    start: { x: 2, z: 4 },
    bossPos: { x: 2, z: 1 },
    rune: { x: 2, z: 0 },
    braziers: [
      { x: 0, z: 3 },
      { x: 4, z: 1 },
    ],
    altarPos: { x: 4, z: 3 },
    tiles: [
      { x: 1, z: 4, h: 1, type: "stone" },
      { x: 2, z: 4, h: 1, type: "stone" },
      { x: 3, z: 4, h: 1, type: "stone" },
      { x: 0, z: 3, h: 1, type: "stone" },
      { x: 1, z: 3, h: 1, type: "ember" },
      { x: 2, z: 3, h: 1, type: "stone" },
      { x: 3, z: 3, h: 1, type: "ember" },
      { x: 4, z: 3, h: 1, type: "cliff" },
      { x: 0, z: 2, h: 1, type: "cracked" },
      { x: 1, z: 2, h: 1, type: "stone" },
      { x: 2, z: 2, h: 1, type: "stone" },
      { x: 3, z: 2, h: 1, type: "stone" },
      { x: 4, z: 2, h: 1, type: "cracked" },
      { x: 0, z: 1, h: 2, type: "spiral_stairs" },
      { x: 1, z: 1, h: 2, type: "stone" },
      { x: 2, z: 1, h: 2, type: "rune_decor" },
      { x: 3, z: 1, h: 2, type: "stone" },
      { x: 4, z: 1, h: 2, type: "stone" },
      { x: 1, z: 0, h: 3, type: "wall", battlements: ["z-", "x-"] },
      { x: 2, z: 0, h: 2, type: "summit_rune", battlements: ["z-"] },
      { x: 3, z: 0, h: 3, type: "wall", battlements: ["z-", "x+"] },
    ],
  },
  12: {
    name: "Crown of the Hollow Lantern",
    start: { x: 2, z: 4 },
    bossPos: { x: 2, z: 1 },
    rune: { x: 2, z: 2 },
    braziers: [
      { x: 0, z: 2 },
      { x: 4, z: 2 },
      { x: 2, z: 0 },
    ],
    altarPos: { x: 0, z: 3 },
    tiles: [
      { x: 1, z: 4, h: 1, type: "cliff" },
      { x: 2, z: 4, h: 1, type: "stone" },
      { x: 3, z: 4, h: 1, type: "cliff" },
      { x: 0, z: 3, h: 1, type: "stone" },
      { x: 1, z: 3, h: 1, type: "stone" },
      { x: 2, z: 3, h: 1, type: "stone" },
      { x: 3, z: 3, h: 1, type: "stone" },
      { x: 4, z: 3, h: 1, type: "cracked" },
      { x: 0, z: 2, h: 2, type: "wood_stairs" },
      { x: 1, z: 2, h: 2, type: "stone" },
      { x: 2, z: 2, h: 2, type: "summit_rune" },
      { x: 3, z: 2, h: 2, type: "stone" },
      { x: 4, z: 2, h: 2, type: "stone" },
      { x: 1, z: 1, h: 2, type: "stone" },
      { x: 2, z: 1, h: 2, type: "rune_decor" },
      { x: 3, z: 1, h: 2, type: "stone" },
      { x: 0, z: 1, h: 3, type: "wall", battlements: ["x-"] },
      { x: 4, z: 1, h: 3, type: "wall", battlements: ["x+"] },
      { x: 1, z: 0, h: 2, type: "cliff" },
      { x: 2, z: 0, h: 2, type: "stone", battlements: ["z-"] },
      { x: 3, z: 0, h: 2, type: "cliff" },
    ],
  },
};

function rotateCoord(x, z, rot) {
  if (rot === 0) return { x, z };
  if (rot === 1) return { x: 4 - z, z: x };
  if (rot === 2) return { x: 4 - x, z: 4 - z };
  return { x: z, z: 4 - x };
}

function rotateEdge(edge, rot) {
  const order = ["z-", "x+", "z+", "x-"];
  const idx = order.indexOf(edge);
  if (idx < 0) return edge;
  return order[(idx + rot) % 4];
}

/**
 * BFS from start over walkable tiles with |h1 - h2| <= 1.
 */
export function computeReachable(tileMap, start) {
  const dist = new Map();
  const sk = keyOf(start.x, start.z);
  const st = tileMap.get(sk);
  if (!isWalkableTile(st)) return dist;
  dist.set(sk, 0);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift();
    const curT = tileMap.get(keyOf(cur.x, cur.z));
    const curD = dist.get(keyOf(cur.x, cur.z));
    for (const [dx, dz] of DIRS) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      const nk = keyOf(nx, nz);
      if (dist.has(nk)) continue;
      const nt = tileMap.get(nk);
      if (!isWalkableTile(nt)) continue;
      if (Math.abs(nt.h - curT.h) > 1) continue;
      dist.set(nk, curD + 1);
      queue.push({ x: nx, z: nz });
    }
  }
  return dist;
}

function pickObjective(floorNum, rng) {
  if (floorNum === 4 || floorNum === 8 || floorNum === 12) return "boss";
  if (floorNum === 1) return "clear";
  if (floorNum === 2) return "braziers";
  if (floorNum === 3) return "escape";
  // Chapters 2 & 3 shuffle clear, braziers, escape across the 3 non-boss floors
  const chapterSeed =
    hashSeed(`obj-ch-${Math.floor((floorNum - 1) / 4)}`) ^ hashSeed(rng.next() * 1e9);
  const order = ["clear", "braziers", "escape"];
  const offset = (floorNum - 1) % 4;
  return order[(offset + (chapterSeed % 3)) % 3];
}

function pickMutation(ownedSet, tier, rng) {
  const pool = (tier === "ember" ? EMBER_MUTATION_IDS : SHRINE_MUTATION_IDS).filter(
    (id) => !ownedSet.has(id),
  );
  if (pool.length > 0) return rng.pick(pool);
  const fallback = ALL_MUTATION_IDS.filter((id) => !ownedSet.has(id));
  return fallback.length > 0 ? rng.pick(fallback) : null;
}

/**
 * Generate a complete, verified 3D floor definition for `floorNum` (1..12).
 */
export function generateFloor(runSeed, floorNum, ownedMutations = []) {
  const rng = createRng(hashSeed(`${runSeed}:floor:${floorNum}`));
  const chapter = chapterForFloor(floorNum);
  const ownedSet = new Set(ownedMutations);
  const isBossFloor = floorNum === 4 || floorNum === 8 || floorNum === 12;

  let name;
  let start;
  let rune;
  let tiles;
  let objective;
  let presetBraziers = null;
  let presetBossPos = null;
  let presetAltarPos = null;

  if (isBossFloor) {
    const arena = BOSS_ARENAS[floorNum];
    name = arena.name;
    start = { ...arena.start };
    rune = { ...arena.rune };
    tiles = arena.tiles.map((t) => ({
      ...t,
      battlements: t.battlements ? [...t.battlements] : undefined,
      fence: t.fence ? [...t.fence] : undefined,
    }));
    objective = "boss";
    presetBraziers = arena.braziers.map((b) => ({ ...b }));
    presetBossPos = { ...arena.bossPos };
    presetAltarPos = { ...arena.altarPos };
  } else {
    // Pick a distinct silhouette per floor in the chapter and apply a seeded 90° rotation
    const silIndex =
      floorNum === 1 ? 0 : (floorNum + rng.int(0, SILHOUETTES.length - 1)) % SILHOUETTES.length;
    const sil = SILHOUETTES[silIndex];
    const rot = floorNum === 1 ? 0 : rng.int(0, 3);

    name = sil.name;
    start = rotateCoord(sil.start.x, sil.start.z, rot);
    rune = rotateCoord(sil.rune.x, sil.rune.z, rot);
    tiles = sil.tiles.map((t) => {
      const c = rotateCoord(t.x, t.z, rot);
      return {
        ...t,
        x: c.x,
        z: c.z,
        battlements: t.battlements ? t.battlements.map((e) => rotateEdge(e, rot)) : undefined,
        fence: t.fence ? t.fence.map((e) => rotateEdge(e, rot)) : undefined,
      };
    });
    objective = pickObjective(floorNum, rng);
  }

  // Build tile map and compute BFS distances
  const tileMap = new Map();
  for (const t of tiles) tileMap.set(keyOf(t.x, t.z), t);
  const distMap = computeReachable(tileMap, start);

  // Sprinkle Chapter-appropriate interactive terrain hazards (Cracked Stone & Ember Grates)
  if (!isBossFloor) {
    const hazardCandidates = rng.shuffle(
      tiles.filter(
        (t) =>
          (t.type === "stone" || t.type === "cliff") &&
          !(t.x === start.x && t.z === start.z) &&
          !(t.x === rune.x && t.z === rune.z) &&
          (distMap.get(keyOf(t.x, t.z)) ?? 99) >= 2,
      ),
    );
    const crackCount = floorNum >= 3 ? (chapter.index === 0 ? 1 : 2) : 0;
    const emberCount = chapter.index >= 1 ? (chapter.index === 1 ? 2 : 1) : 0;

    const placedCracked = [];
    for (let i = hazardCandidates.length - 1; i >= 0 && placedCracked.length < crackCount; i--) {
      const cand = hazardCandidates[i];
      // Verify removing ALL cracked tiles together never disconnects any remaining walkable tile!
      const testMap = new Map(tileMap);
      for (const pc of placedCracked) testMap.delete(keyOf(pc.x, pc.z));
      testMap.delete(keyOf(cand.x, cand.z));
      const testReach = computeReachable(testMap, start);
      const removed = new Set([...placedCracked, cand].map((t) => keyOf(t.x, t.z)));
      const remainingWalkables = tiles.filter(
        (t) => isWalkableTile(t) && !removed.has(keyOf(t.x, t.z)),
      );
      if (testReach.size === remainingWalkables.length) {
        cand.type = "cracked";
        placedCracked.push(cand);
        hazardCandidates.splice(i, 1);
      }
    }
    const placedEmbers = [];
    for (let i = hazardCandidates.length - 1; i >= 0 && placedEmbers.length < emberCount; i--) {
      const cand = hazardCandidates[i];
      // Verify Ember Grates never block a mandatory 1-wide corridor!
      const testMap = new Map(tileMap);
      for (const pc of placedCracked) testMap.delete(keyOf(pc.x, pc.z));
      for (const pe of placedEmbers) testMap.delete(keyOf(pe.x, pe.z));
      testMap.delete(keyOf(cand.x, cand.z));
      const testReach = computeReachable(testMap, start);
      const avoided = new Set(
        [...placedCracked, ...placedEmbers, cand].map((t) => keyOf(t.x, t.z)),
      );
      const safeWalkables = tiles.filter((t) => isWalkableTile(t) && !avoided.has(keyOf(t.x, t.z)));
      if (testReach.size === safeWalkables.length) {
        cand.type = "ember";
        placedEmbers.push(cand);
        hazardCandidates.splice(i, 1);
      }
    }
  }

  // Place unlit Braziers on reachable tiles spread across the tower
  const occupied = new Set([keyOf(start.x, start.z), keyOf(rune.x, rune.z)]);
  const braziers = [];
  if (presetBraziers) {
    for (let i = 0; i < presetBraziers.length; i++) {
      const bp = presetBraziers[i];
      const t = tileMap.get(keyOf(bp.x, bp.z));
      if (t && distMap.has(keyOf(bp.x, bp.z))) {
        braziers.push({ id: i + 1, x: bp.x, z: bp.z, h: t.h, lit: false });
        occupied.add(keyOf(bp.x, bp.z));
      }
    }
  } else {
    const brazierGoal = objective === "braziers" ? (floorNum >= 6 ? 3 : 2) : 1;
    const candidates = rng
      .shuffle(
        tiles.filter(
          (t) =>
            isWalkableTile(t) &&
            t.type !== "cracked" &&
            t.type !== "ember" &&
            !occupied.has(keyOf(t.x, t.z)) &&
            (distMap.get(keyOf(t.x, t.z)) ?? 0) >= 2,
        ),
      )
      .sort((a, b) => (distMap.get(keyOf(b.x, b.z)) ?? 0) - (distMap.get(keyOf(a.x, a.z)) ?? 0));

    for (const c of candidates) {
      if (braziers.length >= brazierGoal) break;
      const tooClose = braziers.some((b) => Math.abs(b.x - c.x) + Math.abs(b.z - c.z) < 2);
      if (tooClose) continue;
      // 1. Placing this Brazier must leave ALL other walkable tiles reachable!
      const noBrazierMap = new Map(tileMap);
      for (const b of braziers) noBrazierMap.delete(keyOf(b.x, b.z));
      noBrazierMap.delete(keyOf(c.x, c.z));
      const fullReach = computeReachable(noBrazierMap, start);
      const allOtherWalkables = tiles.filter(
        (t) =>
          isWalkableTile(t) &&
          !(t.x === c.x && t.z === c.z) &&
          !braziers.some((b) => b.x === t.x && b.z === t.z),
      );
      if (fullReach.size !== allOtherWalkables.length) continue;

      // 2. Even if every cracked stone crumbles, all remaining non-cracked tiles stay connected!
      const postCrumbleMap = new Map(noBrazierMap);
      for (const t of tiles) if (t.type === "cracked") postCrumbleMap.delete(keyOf(t.x, t.z));
      const postReach = computeReachable(postCrumbleMap, start);
      const nonCrackedWalkables = allOtherWalkables.filter((t) => t.type !== "cracked");
      if (postReach.size !== nonCrackedWalkables.length) continue;

      braziers.push({ id: braziers.length + 1, x: c.x, z: c.z, h: c.h, lit: false });
      occupied.add(keyOf(c.x, c.z));
    }
  }

  // Place Physical Tower Altars (Lantern Shrine + optional risky Ember Altar!)
  const altars = [];
  const shrineMut = pickMutation(ownedSet, "shrine", rng);
  if (shrineMut) {
    let spot = null;
    if (presetAltarPos && distMap.has(keyOf(presetAltarPos.x, presetAltarPos.z))) {
      spot = tileMap.get(keyOf(presetAltarPos.x, presetAltarPos.z));
    } else {
      const altarCands = rng
        .shuffle(
          tiles.filter(
            (t) =>
              isWalkableTile(t) &&
              t.type !== "cracked" &&
              t.type !== "ember" &&
              !occupied.has(keyOf(t.x, t.z)) &&
              (distMap.get(keyOf(t.x, t.z)) ?? 0) >= 2,
          ),
        )
        .sort((a, b) => {
          // Prefer cliffside or far ledges for exciting risk/reward routing
          const aCliff = a.type === "cliff" || a.type === "wood_balcony" ? 2 : 0;
          const bCliff = b.type === "cliff" || b.type === "wood_balcony" ? 2 : 0;
          return (
            bCliff +
            (distMap.get(keyOf(b.x, b.z)) ?? 0) -
            (aCliff + (distMap.get(keyOf(a.x, a.z)) ?? 0))
          );
        });
      spot = altarCands[0] || null;
    }
    if (spot) {
      altars.push({
        id: 1,
        x: spot.x,
        z: spot.z,
        h: spot.h,
        kind: "shrine",
        mutationId: shrineMut,
        flameCost: 0,
        claimed: false,
      });
      occupied.add(keyOf(spot.x, spot.z));
      ownedSet.add(shrineMut);
    }
  }

  // Ember Altar (costs 1 Flame for powerful ember-tier mutation) on Floors 2, 5, 7, 10
  if (!isBossFloor && (floorNum === 2 || floorNum === 5 || floorNum === 7 || floorNum === 10)) {
    const emberMut = pickMutation(ownedSet, "ember", rng);
    if (emberMut) {
      const cands = rng.shuffle(
        tiles.filter(
          (t) =>
            isWalkableTile(t) &&
            t.type !== "cracked" &&
            t.type !== "ember" &&
            !occupied.has(keyOf(t.x, t.z)) &&
            (distMap.get(keyOf(t.x, t.z)) ?? 0) >= 2,
        ),
      );
      if (cands[0]) {
        altars.push({
          id: 2,
          x: cands[0].x,
          z: cands[0].z,
          h: cands[0].h,
          kind: "ember",
          mutationId: emberMut,
          flameCost: 1,
          claimed: false,
        });
        occupied.add(keyOf(cands[0].x, cands[0].z));
      }
    }
  }

  // Spawn enemies (never adjacent to player start on Turn 1!)
  const enemies = [];
  let nextId = 1;

  if (isBossFloor && presetBossPos) {
    const bt = tileMap.get(keyOf(presetBossPos.x, presetBossPos.z));
    const bossDef = ENEMY_TYPES[chapter.bossKind];
    enemies.push({
      id: nextId++,
      kind: bossDef.kind,
      x: presetBossPos.x,
      z: presetBossPos.z,
      h: bt.h,
      hp: bossDef.maxHp,
      maxHp: bossDef.maxHp,
      facing: { dx: 0, dz: 1 },
      intent: null,
      stunTurns: 0,
      summonCooldown: 2,
      cliffDrops: 0,
    });
    occupied.add(keyOf(presetBossPos.x, presetBossPos.z));
  }

  // Determine regular squad composition by floor & chapter
  const squad = [];
  if (isBossFloor) {
    if (floorNum === 4) squad.push("stalker", "slinger");
    else if (floorNum === 8) squad.push("bomber", "stalker");
    else squad.push("wisp", "slinger");
  } else if (floorNum === 1) {
    squad.push("stalker", "stalker", "slinger");
  } else if (floorNum === 2) {
    squad.push("stalker", "slinger", "stalker");
  } else if (floorNum === 3) {
    squad.push("brute", "slinger", "stalker");
  } else if (chapter.index === 1) {
    // Ember Crypt (Floors 5–7)
    const pool = ["stalker", "slinger", "brute", "bomber"];
    squad.push("bomber", "brute");
    const extras = floorNum >= 6 ? 2 : 1;
    for (let i = 0; i < extras; i++) squad.push(rng.pick(pool));
  } else {
    // Moonlit Spire (Floors 9–11)
    const pool = ["slinger", "brute", "bomber", "wisp"];
    squad.push("wisp", "brute", "slinger");
    if (floorNum >= 10) squad.push(rng.pick(pool));
  }

  const spawnCands = rng.shuffle(
    tiles.filter((t) => {
      if (!isWalkableTile(t)) return false;
      if (t.type === "ember") return false;
      const k = keyOf(t.x, t.z);
      if (occupied.has(k)) return false;
      if (!distMap.has(k)) return false;
      const manhattan = Math.abs(t.x - start.x) + Math.abs(t.z - start.z);
      return manhattan >= 2;
    }),
  );

  for (const kind of squad) {
    const spot = spawnCands.pop();
    if (!spot) break;
    const def = ENEMY_TYPES[kind];
    enemies.push({
      id: nextId++,
      kind,
      x: spot.x,
      z: spot.z,
      h: spot.h,
      hp: def.maxHp,
      maxHp: def.maxHp,
      facing: {
        dx: Math.sign(start.x - spot.x) || 0,
        dz: Math.sign(start.z - spot.z) || 1,
      },
      intent: null,
      stunTurns: 0,
    });
    occupied.add(keyOf(spot.x, spot.z));
  }

  // Decorative wall-mounted ambient torches on tall walls (visual atmosphere; gameplay light comes from Lantern & Braziers)
  const torches = [];
  for (const t of tiles) {
    if (t.type === "wall" && torches.length < 3) {
      torches.push({ x: t.x, y: t.h + 0.15, z: t.z, nx: 0, nz: 1 });
    }
  }

  return {
    floorNum,
    chapterId: chapter.id,
    chapterName: chapter.shortName,
    name,
    objective,
    start,
    rune,
    tiles,
    braziers,
    altars,
    enemies,
    torches,
    nextEntityId: nextId,
  };
}
