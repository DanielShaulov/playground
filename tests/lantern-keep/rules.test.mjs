import test from "node:test";
import assert from "node:assert/strict";
import {
  TOTAL_FLOORS,
  ENEMY_TYPES,
  createDefaultMeta,
  buyKeepUpgrade,
  getRunModifiers,
} from "../../games/lantern-keep/core/content.js";
import {
  generateFloor,
  computeReachable,
  keyOf,
  isWalkableTile,
} from "../../games/lantern-keep/core/generator.js";
import {
  createRun,
  applyStep,
  applyShove,
  applyFlare,
  applyLightBrazier,
  applyWait,
  applyRewind,
  claimEmberAltar,
  ascendNextFloor,
  computeLightMap,
  getLanternVisionRadius,
  getValidSteps,
  getValidShoves,
  serializeRun,
  deserializeRun,
} from "../../games/lantern-keep/core/engine.js";

test("Generator invariants across 150 seeds x 12 floors (1,800 floors)", () => {
  for (let seed = 1; seed <= 150; seed++) {
    for (let floorNum = 1; floorNum <= TOTAL_FLOORS; floorNum++) {
      const f = generateFloor(`seed-${seed}`, floorNum, []);
      const tileMap = new Map(f.tiles.map((t) => [keyOf(t.x, t.z), t]));
      const passableMap = new Map(tileMap);
      for (const b of f.braziers) passableMap.delete(keyOf(b.x, b.z));
      const reach = computeReachable(passableMap, f.start);

      assert.ok(reach.has(keyOf(f.start.x, f.start.z)), `F${floorNum} start walkable`);
      assert.ok(
        reach.has(keyOf(f.rune.x, f.rune.z)),
        `F${floorNum} rune reachable around braziers on seed ${seed}`,
      );

      for (const b of f.braziers) {
        const adjReachable = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dz]) => {
          const nk = keyOf(b.x + dx, b.z + dz);
          const nt = passableMap.get(nk);
          return nt && reach.has(nk) && Math.abs(nt.h - b.h) <= 1;
        });
        assert.ok(
          adjReachable,
          `F${floorNum} brazier at (${b.x},${b.z}) must be reachable to light on seed ${seed}`,
        );
      }
      for (const a of f.altars) {
        assert.ok(reach.has(keyOf(a.x, a.z)), `F${floorNum} altar reachable on seed ${seed}`);
      }
      for (const e of f.enemies) {
        const manhattan = Math.abs(e.x - f.start.x) + Math.abs(e.z - f.start.z);
        assert.ok(
          manhattan >= 2,
          `F${floorNum} enemy ${e.kind} should never spawn adjacent to start (seed ${seed})`,
        );
        assert.ok(reach.has(keyOf(e.x, e.z)), `F${floorNum} enemy reachable on seed ${seed}`);
      }

      if (floorNum === 4 || floorNum === 8 || floorNum === 12) {
        assert.equal(f.objective, "boss");
        assert.ok(
          f.enemies.some((e) => ENEMY_TYPES[e.kind].isBoss),
          `F${floorNum} must spawn chapter boss`,
        );
      }

      // Ensure at least 4 tiles border open abyss for cliff-shoving tactics
      const cliffEdges = f.tiles.filter(
        (t) =>
          isWalkableTile(t) &&
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([dx, dz]) => !tileMap.has(keyOf(t.x + dx, t.z + dz))),
      );
      assert.ok(cliffEdges.length >= 4, `F${floorNum} must have cliff edges`);
    }
  }
});

test("True Fog of War scales with Lantern Flame, Braziers, and Radial Flare", () => {
  const run = createRun("fog-test", createDefaultMeta());
  run.player.flame = 3;
  assert.equal(getLanternVisionRadius(run), 2);
  const lit3 = computeLightMap(run);

  // Dimming flame to 1 tightens vision radius to 1
  run.player.flame = 1;
  assert.equal(getLanternVisionRadius(run), 1);
  const lit1 = computeLightMap(run);
  assert.ok(lit1.size < lit3.size, "Dimmer flame must shrink Fog of War visibility");

  // Sunstone Lens widens sight by +1
  run.mutations.push("sunstone_lens");
  assert.equal(getLanternVisionRadius(run), 2);

  // Radial Flare illuminates the entire tower for the turn
  run.player.flareCharge = run.player.flareMaxCharge;
  applyFlare(run);
  const litFlare = computeLightMap(run);
  assert.equal(litFlare.size, run.tiles.length, "Flare must illuminate every tile on the tower");
});

test("Strict 1-turn telegraph + Into-the-Breach friendly fire via Shove", () => {
  const run = createRun("ff-test", createDefaultMeta());
  // Set up clean 1D corridor on flat stone:
  // Slinger at (0,2) locking bolt east -> Stalker at (1,3) pushed north into (1,2) -> Knight at (2,2) sidesteps!
  run.tiles = [
    { x: 0, z: 2, h: 1, type: "stone" },
    { x: 1, z: 2, h: 1, type: "stone" },
    { x: 2, z: 2, h: 1, type: "stone" },
    { x: 1, z: 3, h: 1, type: "stone" },
    { x: 1, z: 4, h: 1, type: "stone" },
    { x: 2, z: 3, h: 1, type: "stone" },
  ];
  run.tileMap = new Map(run.tiles.map((t) => [keyOf(t.x, t.z), t]));
  run.braziers = [];
  run.altars = [];
  run.bombs = [];
  run.player.x = 1;
  run.player.z = 4;
  run.player.h = 1;
  run.enemies = [
    {
      id: 10,
      kind: "slinger",
      x: 0,
      z: 2,
      h: 1,
      hp: 1,
      maxHp: 1,
      facing: { dx: 1, dz: 0 },
      intent: {
        kind: "bolt",
        dx: 1,
        dz: 0,
        path: [
          { x: 1, z: 2 },
          { x: 2, z: 2 },
        ],
        dmg: 1,
      },
      stunTurns: 0,
    },
    {
      id: 11,
      kind: "stalker",
      x: 1,
      z: 3,
      h: 1,
      hp: 1,
      maxHp: 1,
      facing: { dx: 0, dz: 1 },
      intent: null,
      stunTurns: 0,
    },
  ];

  // Knight shoves Stalker north from (1,3) into (1,2), directly into Slinger's locked bolt!
  const ev = applyShove(run, 1, 3);
  assert.ok(
    ev.some((e) => e.type === "friendly_fire_ko" && e.id === 11),
    "Slinger bolt must friendly-fire KO the shoved Stalker!",
  );
  assert.equal(run.enemies.length, 1, "Only Slinger should remain alive");
});

test("Shoving a live Ember Bomb into Cinder Golem damages it and Flare stuns it", () => {
  const run = createRun("golem-test", createDefaultMeta());
  run.tiles = [
    { x: 1, z: 2, h: 1, type: "stone" },
    { x: 2, z: 2, h: 1, type: "stone" },
    { x: 3, z: 2, h: 1, type: "stone" },
    { x: 4, z: 2, h: 1, type: "stone" },
  ];
  run.tileMap = new Map(run.tiles.map((t) => [keyOf(t.x, t.z), t]));
  run.braziers = [];
  run.altars = [];
  run.player.x = 1;
  run.player.z = 2;
  run.player.h = 1;
  run.bombs = [{ id: 99, x: 2, z: 2, h: 1, fuse: 1 }];
  run.enemies = [
    {
      id: 50,
      kind: "golem",
      x: 4,
      z: 2,
      h: 1,
      hp: 5,
      maxHp: 5,
      facing: { dx: -1, dz: 0 },
      intent: null,
      stunTurns: 0,
    },
  ];

  // Shove bomb from (2,2) to (3,2), where its cross blast hits Golem at (4,2) for 2 dmg!
  const ev = applyShove(run, 2, 2);
  assert.ok(
    ev.some((e) => e.type === "bomb_pushed"),
    "Bomb should be shoveable",
  );
  assert.ok(
    ev.some((e) => e.type === "bomb_explode"),
    "Bomb should detonate at start of enemy phase",
  );
  assert.equal(run.enemies[0].hp, 3, "Golem should take 2 damage from its own kicked bomb");

  // Place adjacent and verify Golem resists normal shove until stunned by Flare
  run.player.x = 3;
  run.player.z = 2;
  run.enemies[0].x = 4;
  run.enemies[0].z = 2;
  const resEv = applyShove(run, 4, 2);
  assert.ok(
    resEv.some((e) => e.type === "enemy_resisted"),
    "Unstunned Cinder Golem resists shove",
  );

  // Cast Lantern Flare -> stuns & knocks Golem off the cliff!
  run.player.flareCharge = run.player.flareMaxCharge;
  const flareEv = applyFlare(run);
  assert.ok(
    flareEv.some((e) => e.type === "enemy_stunned"),
    "Flare must stun Cinder Golem",
  );
});

test("Rewind (Time Wick), Keep Hearth upgrades, and turn auto-save roundtrip", () => {
  const meta = createDefaultMeta();
  meta.embers = 200;
  assert.equal(buyKeepUpgrade(meta, "max_flame"), true);
  assert.equal(buyKeepUpgrade(meta, "extra_rewind"), true);
  assert.equal(buyKeepUpgrade(meta, "flare_charge"), true);
  const mods = getRunModifiers(meta);
  assert.equal(mods.maxFlame, 4);
  assert.equal(mods.rewindsPerFloor, 2);
  assert.equal(mods.flareMaxCharge, 2);

  const run = createRun("save-test", meta);
  const startX = run.player.x;
  const startZ = run.player.z;
  const steps = getValidSteps(run);
  assert.ok(steps.length > 0);
  applyStep(run, steps[0].x, steps[0].z);
  assert.equal(run.floorTurns, 1);

  // Serialize -> deserialize roundtrip
  const restored = deserializeRun(JSON.parse(JSON.stringify(serializeRun(run))));
  assert.equal(restored.player.x, run.player.x);
  assert.equal(restored.floorTurns, 1);

  // Rewind restores exact prior state and consumes 1 Time Wick
  const rw = applyRewind(restored);
  assert.ok(rw);
  assert.equal(restored.player.x, startX);
  assert.equal(restored.player.z, startZ);
  assert.equal(restored.rewindsLeft, 1);
});

test("Ember Altar trades 1 Flame for a mutation and never kills player at 1 Flame", () => {
  const run = createRun("altar-test", createDefaultMeta());
  run.altars = [
    {
      id: 7,
      x: run.player.x,
      z: run.player.z,
      h: run.player.h,
      kind: "ember",
      mutationId: "soul_wick",
      flameCost: 1,
      claimed: false,
    },
  ];
  run.player.flame = 1;
  assert.equal(claimEmberAltar(run, 7), null, "Cannot sacrifice last Flame on an Ember Altar");

  run.player.flame = 3;
  const ev = claimEmberAltar(run, 7);
  assert.ok(ev);
  assert.equal(run.player.flame, 2);
  assert.ok(run.mutations.includes("soul_wick"));
});
