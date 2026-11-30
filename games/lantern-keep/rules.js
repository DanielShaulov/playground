/**
 * Pure deterministic rules & layout for Lantern Keep (Floor 1 visual slice).
 * Kept DOM- and Three.js-free so rules stay easy to inspect and test in Node.
 */

export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Floor 1: "The Watchtower Cutaway"
 * Coordinate system: grid (x, z) in 0..4, elevation `h` in 0..3.
 * Default camera looks from (+x, +z) toward (2, 2) so:
 *  - Back-left (-x, -z) has the tall cutaway stone tower, recessed door, and spiral stairs.
 *  - Center (2, 2) is the lantern-lit stone courtyard.
 *  - Front-left (1, 3)-(2, 4) drops via wooden stairs to a lower rune ledge.
 *  - Right (+x) juts out into the craggy cliffside ledge where 3 goblins guard the drop-off.
 */
export const FLOOR_1 = {
  id: 1,
  name: "Watchtower Cutaway",
  start: { x: 2, z: 2 },
  rune: { x: 1, z: 1 },
  tiles: [
    // Lower front-left terrace & wooden stair approach (h = 0 -> 1)
    { x: 1, z: 4, h: 0, type: "rune_decor" },
    { x: 2, z: 4, h: 0, type: "wood" },
    { x: 1, z: 3, h: 1, type: "wood_stairs", stairDir: "z-" },

    // Main central mossy stone courtyard (h = 1)
    { x: 0, z: 2, h: 1, type: "rune_decor" },
    { x: 1, z: 2, h: 1, type: "stone" },
    { x: 2, z: 2, h: 1, type: "stone" },
    { x: 2, z: 3, h: 1, type: "rune_decor" },
    { x: 3, z: 2, h: 1, type: "stone" },

    // East craggy cliffside overhang (h = 1) — sheer void on east & south!
    { x: 4, z: 2, h: 1, type: "cliff", fence: ["z-"] },
    { x: 4, z: 3, h: 1, type: "cliff", fence: ["x+"] },
    { x: 3, z: 3, h: 1, type: "cliff" },

    // Back-left wooden balcony & recessed tower doorway (visual + flankable!)
    { x: 0, z: 1, h: 2, type: "wood_balcony", underDoor: true },
    { x: 0, z: 0, h: 2, type: "wood_balcony" },

    // Cutaway central tower & spiral stair climb (h = 1 -> 2 -> 3)
    { x: 2, z: 1, h: 2, type: "spiral_stairs" },
    { x: 2, z: 0, h: 2, type: "stone" },
    { x: 1, z: 0, h: 3, type: "stone", battlements: ["z-", "x-"] },
    { x: 1, z: 1, h: 3, type: "summit_rune", battlements: ["x-"] },

    // Rear granite keep walls (create dramatic cutaway & hide back flank until rotated!)
    { x: 3, z: 1, h: 2, type: "wall", battlements: ["x+"] },
    { x: 3, z: 0, h: 3, type: "wall", battlements: ["z-", "x+"] },
  ],
  torches: [
    // Wall-mounted flickering torches framing the courtyard, stairs, and cliff
    { x: 0.45, y: 2.35, z: 1.55, nx: 0, nz: 1 },
    { x: 1.48, y: 2.05, z: 1.55, nx: 0, nz: 1 },
    { x: 2.55, y: 2.25, z: 1.45, nx: 1, nz: 0 },
    { x: 0.45, y: 1.4, z: 2.6, nx: -1, nz: 0 },
  ],
  enemies: [
    { id: 1, x: 3, z: 2, hp: 1, kind: "goblin" },
    { id: 2, x: 4, z: 2, hp: 1, kind: "goblin" },
    { id: 3, x: 3, z: 3, hp: 1, kind: "goblin" },
  ],
};

export function keyOf(x, z) {
  return `${x},${z}`;
}

export function isWalkable(tile) {
  return Boolean(tile && tile.type !== "wall");
}

export function createInitialState(floor = FLOOR_1) {
  const tileMap = new Map();
  for (const t of floor.tiles) {
    tileMap.set(keyOf(t.x, t.z), { ...t });
  }
  const startTile = tileMap.get(keyOf(floor.start.x, floor.start.z));
  return {
    floor,
    tileMap,
    player: {
      x: floor.start.x,
      z: floor.start.z,
      h: startTile.h,
      hp: 3,
      maxHp: 3,
      facing: { dx: 1, dz: 0 },
    },
    enemies: floor.enemies.map((e) => {
      const t = tileMap.get(keyOf(e.x, e.z));
      return { ...e, h: t.h, facing: { dx: -1, dz: 0 } };
    }),
    turns: 0,
    kills: 0,
    status: "playing", // "playing" | "won" | "lost"
  };
}

export function cloneSnapshot(state) {
  return {
    player: { ...state.player, facing: { ...state.player.facing } },
    enemies: state.enemies.map((e) => ({ ...e, facing: { ...e.facing } })),
    turns: state.turns,
    kills: state.kills,
    status: state.status,
  };
}

export function restoreSnapshot(state, snap) {
  state.player = { ...snap.player, facing: { ...snap.player.facing } };
  state.enemies = snap.enemies.map((e) => ({ ...e, facing: { ...e.facing } }));
  state.turns = snap.turns;
  state.kills = snap.kills;
  state.status = snap.status;
}

export function enemyAt(state, x, z) {
  return state.enemies.find((e) => e.x === x && e.z === z) || null;
}

export function getValidSteps(state) {
  if (state.status !== "playing") return [];
  const { player, tileMap } = state;
  const out = [];
  for (const [dx, dz] of DIRS) {
    const nx = player.x + dx;
    const nz = player.z + dz;
    const t = tileMap.get(keyOf(nx, nz));
    if (!isWalkable(t)) continue;
    if (Math.abs(t.h - player.h) > 1) continue;
    if (enemyAt(state, nx, nz)) continue;
    out.push({ x: nx, z: nz, h: t.h, dx, dz });
  }
  return out;
}

export function getValidShoves(state) {
  if (state.status !== "playing") return [];
  const { player, tileMap } = state;
  const out = [];
  for (const [dx, dz] of DIRS) {
    const nx = player.x + dx;
    const nz = player.z + dz;
    const enemy = enemyAt(state, nx, nz);
    if (!enemy) continue;
    if (Math.abs(enemy.h - player.h) > 1) continue;
    const dest = tileMap.get(keyOf(nx + dx, nz + dz));
    const outcome = !dest
      ? "abyss"
      : dest.type === "wall" || dest.h > enemy.h + 1
        ? "slam"
        : enemyAt(state, nx + dx, nz + dz)
          ? "chain"
          : "push";
    out.push({ x: nx, z: nz, dx, dz, enemy, outcome });
  }
  return out;
}

/**
 * Execute a player step and return animation/feedback events.
 */
export function applyStep(state, tx, tz) {
  const step = getValidSteps(state).find((s) => s.x === tx && s.z === tz);
  if (!step) return null;
  const from = { x: state.player.x, z: state.player.z, h: state.player.h };
  state.player.x = step.x;
  state.player.z = step.z;
  state.player.h = step.h;
  state.player.facing = { dx: step.dx, dz: step.dz };
  state.turns += 1;

  const events = [{ type: "player_step", from, to: { x: step.x, z: step.z, h: step.h } }];

  if (step.x === state.floor.rune.x && step.z === state.floor.rune.z) {
    state.status = "won";
    events.push({ type: "floor_won", perfect: state.enemies.length === 0 });
  }
  return events;
}

/**
 * Recursively knock an enemy along (dx, dz), supporting cliff falls, wall slams, and chain shoves.
 */
function knockEnemy(state, enemy, dx, dz, events) {
  const tx = enemy.x + dx;
  const tz = enemy.z + dz;
  const dest = state.tileMap.get(keyOf(tx, tz));
  const other = enemyAt(state, tx, tz);

  if (other) {
    knockEnemy(state, other, dx, dz, events);
  }

  if (!dest) {
    // Shoved off the cliff into the abyss!
    state.enemies = state.enemies.filter((e) => e.id !== enemy.id);
    state.kills += 1;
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

  if (dest.type === "wall" || dest.h > enemy.h + 1) {
    // Slammed into masonry wall!
    enemy.hp -= 1;
    if (enemy.hp <= 0) {
      state.enemies = state.enemies.filter((e) => e.id !== enemy.id);
      state.kills += 1;
      events.push({
        type: "enemy_slam_ko",
        id: enemy.id,
        at: { x: enemy.x, z: enemy.z, h: enemy.h },
        dx,
        dz,
      });
    } else {
      events.push({
        type: "enemy_slam",
        id: enemy.id,
        at: { x: enemy.x, z: enemy.z, h: enemy.h },
        dx,
        dz,
      });
    }
    return;
  }

  if (!enemyAt(state, tx, tz)) {
    const from = { x: enemy.x, z: enemy.z, h: enemy.h };
    enemy.x = tx;
    enemy.z = tz;
    enemy.h = dest.h;
    events.push({
      type: "enemy_pushed",
      id: enemy.id,
      from,
      to: { x: tx, z: tz, h: dest.h },
    });
  }
}

export function applyShove(state, tx, tz) {
  const shove = getValidShoves(state).find((s) => s.x === tx && s.z === tz);
  if (!shove) return null;
  state.player.facing = { dx: shove.dx, dz: shove.dz };
  state.turns += 1;
  const events = [
    {
      type: "player_shove",
      dx: shove.dx,
      dz: shove.dz,
      at: { x: state.player.x, z: state.player.z, h: state.player.h },
    },
  ];
  knockEnemy(state, shove.enemy, shove.dx, shove.dz, events);
  return events;
}

/**
 * Run all goblin actions after a player turn.
 */
export function applyEnemyTurn(state) {
  if (state.status !== "playing") return [];
  const events = [];
  const { player, tileMap } = state;

  for (const e of state.enemies) {
    const dist = Math.abs(e.x - player.x) + Math.abs(e.z - player.z);
    if (dist === 1 && Math.abs(e.h - player.h) <= 1) {
      e.facing = { dx: player.x - e.x, dz: player.z - e.z };
      player.hp = Math.max(0, player.hp - 1);
      events.push({
        type: "enemy_attack",
        id: e.id,
        from: { x: e.x, z: e.z, h: e.h },
        dx: e.facing.dx,
        dz: e.facing.dz,
      });
      continue;
    }

    // Step closer to the knight along walkable tiles
    let best = null;
    let bestDist = dist;
    for (const [dx, dz] of DIRS) {
      const nx = e.x + dx;
      const nz = e.z + dz;
      const t = tileMap.get(keyOf(nx, nz));
      if (!isWalkable(t)) continue;
      if (Math.abs(t.h - e.h) > 1) continue;
      if (nx === player.x && nz === player.z) continue;
      if (enemyAt(state, nx, nz)) continue;
      const nd = Math.abs(nx - player.x) + Math.abs(nz - player.z);
      if (nd < bestDist) {
        bestDist = nd;
        best = { x: nx, z: nz, h: t.h, dx, dz };
      }
    }

    if (best) {
      const from = { x: e.x, z: e.z, h: e.h };
      e.x = best.x;
      e.z = best.z;
      e.h = best.h;
      e.facing = { dx: best.dx, dz: best.dz };
      events.push({
        type: "enemy_step",
        id: e.id,
        from,
        to: { x: best.x, z: best.z, h: best.h },
      });
    }
  }

  if (player.hp <= 0) {
    state.status = "lost";
    events.push({ type: "floor_lost" });
  }
  return events;
}
