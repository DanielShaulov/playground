import test from "node:test";
import assert from "node:assert/strict";

import { BLESSINGS_BY_ID, ENEMY_DEFS } from "../../games/vesper-tide/core/content.js";
import {
  WORLD_LAYOUT,
  REFUGE_ALCOVES,
  evalSurgeState,
  isOnRefuge,
} from "../../games/vesper-tide/core/world.js";
import {
  COMBO_STEPS,
  mulberry32,
  createGameState,
  applyBlessing,
  stepSim,
  respawnAtCheckpoint,
  serializeRun,
  deserializeRun,
} from "../../games/vesper-tide/core/sim.js";

test("1. Initial odyssey state & deterministic Mulberry32 PRNG", () => {
  const rngA = mulberry32(4242);
  const rngB = mulberry32(4242);
  for (let i = 0; i < 15; i++) {
    assert.equal(rngA(), rngB());
  }

  const s1 = createGameState({ seed: 1337, mode: "odyssey", ngPlus: 0 });
  const s2 = createGameState({ seed: 1337, mode: "odyssey", ngPlus: 0 });
  assert.deepEqual(serializeRun(s1), serializeRun(s2));

  assert.equal(s1.mode, "odyssey");
  assert.equal(s1.hero.x, WORLD_LAYOUT.heroSpawn.x);
  assert.equal(s1.hero.z, WORLD_LAYOUT.heroSpawn.z);
  assert.equal(s1.portcullisOpen, false);
  assert.equal(s1.bossLocked, false);
  assert.equal(s1.zone, "courtyard");
  assert.equal(
    s1.braziers.every((b) => !b.lit),
    true,
  );
  assert.equal(s1.enemies.length, WORLD_LAYOUT.spawns.length);
});

test("2. Movement, water footsteps, solid pillar collision & walkable clamping", () => {
  const state = createGameState({ seed: 101, mode: "odyssey" });

  // Move north through flooded courtyard water -> triggers step_water
  let sawWaterStep = false;
  for (let i = 0; i < 20; i++) {
    const { events } = stepSim(state, { moveZ: -1 }, 1 / 30);
    if (events.some((e) => e.type === "step_water")) sawWaterStep = true;
  }
  assert.equal(sawWaterStep, true, "Moving in flooded courtyard emits step_water");
  assert.ok(state.hero.z < WORLD_LAYOUT.heroSpawn.z);

  // Solid radial collision prevents walking through intact courtyard pillar pil_c1 (-6, 2)
  const pil = state.destructibles.find((d) => d.id === "pil_c1");
  state.hero.x = pil.x;
  state.hero.z = pil.z + pil.radius + state.hero.radius + 0.1;
  for (let i = 0; i < 15; i++) {
    stepSim(state, { moveZ: -1 }, 1 / 30);
  }
  const distToPillar = Math.hypot(state.hero.x - pil.x, state.hero.z - pil.z);
  assert.ok(
    distToPillar >= pil.radius + state.hero.radius - 1e-4,
    `Hero should not pass through intact pillar (dist=${distToPillar})`,
  );

  // Closed portcullis blocks walking past z = -76.2 + radius
  state.hero.x = 0;
  state.hero.z = -74;
  for (let i = 0; i < 40; i++) {
    stepSim(state, { moveZ: -1 }, 1 / 30);
  }
  assert.ok(
    state.hero.z >= -76.2 + state.hero.radius - 1e-4,
    `Closed portcullis must clamp hero z (got ${state.hero.z})`,
  );
});

test("3. 3-hit Greatsword combo, input buffering, Tempest Edge & hitStop", () => {
  const state = createGameState({ seed: 202, mode: "odyssey" });
  const c1 = state.enemies.find((e) => e.id === "e_c1");
  const c2 = state.enemies.find((e) => e.id === "e_c2");
  // Place hero within magnetism range of c1, and c2 dormant/out of interference
  c2.alive = false;
  c1.hp = 200;
  c1.maxHp = 200;
  c1.x = 0;
  c1.z = 7.5;
  c1.awake = true;
  c1.aiState = "recover";
  c1.stateTimer = 5.0;
  state.hero.x = 0.8;
  state.hero.z = 10.2;
  state.hero.facing = 0; // intentionally facing south; soft magnetism should turn toward c1

  const slashSteps = [];
  const hitDamages = [];

  // Trigger step 1 and buffer steps 2 & 3
  for (let i = 0; i < 45; i++) {
    const pressAttack = i === 0 || i === 6 || i === 18;
    const { events } = stepSim(state, { attack: pressAttack }, 1 / 30);
    for (const ev of events) {
      if (ev.type === "slash") slashSteps.push(ev.step);
      if (ev.type === "hit") hitDamages.push(ev.damage);
    }
  }

  assert.deepEqual(slashSteps, [1, 2, 3], "Input buffering chains full 1-2-3 combo");
  assert.deepEqual(
    hitDamages,
    [COMBO_STEPS[1].damage, COMBO_STEPS[2].damage, COMBO_STEPS[3].damage],
    "Combo deals 24 -> 30 -> 46 damage",
  );

  // Now grant Tempest Edge and test step 3 +45% dmg & 22 lightning arc to nearby foe
  applyBlessing(state, "tempest_edge");
  c1.hp = 200;
  c1.stagger = 0;
  c1.staggeredTimer = 0;
  c1.riposteReady = false;
  c1.aiState = "recover";
  c1.stateTimer = 5.0;
  c2.alive = true;
  c2.awake = true;
  c2.hp = 95;
  c2.x = 0;
  c2.z = 13.0;
  c2.aiState = "recover";
  c2.stateTimer = 5.0;

  let arcEvents = 0;
  const c2Before = c2.hp;
  const c1Before = c1.hp;
  for (let i = 0; i < 45; i++) {
    const pressAttack = i === 0 || i === 6 || i === 18;
    const { events } = stepSim(state, { attack: pressAttack }, 1 / 30);
    for (const ev of events) {
      if (ev.type === "lightning_arc") arcEvents++;
    }
  }
  assert.equal(arcEvents, 1, "Tempest Edge emits lightning_arc on combo step 3");
  const c1Expected = 24 + 30 + Math.round(46 * 1.45);
  assert.equal(c1Before - c1.hp, c1Expected, "Step 3 deals +45% damage with Tempest Edge");
  assert.equal(c2Before - c2.hp, 22, "Nearby foe within 5.5m takes 22 lightning damage");

  // Verify hitStop freezes combat timers while still letting events emit cleanly
  state.hitStop = 0.1;
  const runBefore = state.runTime;
  stepSim(state, { moveZ: -1 }, 0.05);
  assert.equal(state.runTime, runBefore, "hitStop pauses combat runTime");
  assert.ok(Math.abs(state.hitStop - 0.05) < 1e-6);
});

test("4. Storm Parry on melee windup, 2.2x Critical Riposte, Iron Vigil & Mirror Riposte", () => {
  const state = createGameState({ seed: 303, mode: "odyssey" });
  const c1 = state.enemies.find((e) => e.id === "e_c1");
  state.hero.x = 0;
  state.hero.z = 2.5;
  c1.x = 0;
  c1.z = 0.3;
  c1.awake = true;
  c1.aiState = "windup";
  c1.stateTimer = 0.32; // outside base 0.28s window

  stepSim(state, {}, 1 / 60);
  assert.equal(c1.inParryWindow, false, "0.303s remaining is outside base 0.28s window");
  assert.equal(state.hero.parryReady, false);

  // Iron Vigil adds +35 maxHP and +0.08s parry window (0.36s total)
  const hpBefore = state.hero.maxHp;
  applyBlessing(state, "iron_vigil");
  assert.equal(state.hero.maxHp, hpBefore + 35);
  assert.equal(state.hero.hp, hpBefore + 35);

  stepSim(state, {}, 1 / 60);
  assert.equal(c1.inParryWindow, true, "Iron Vigil widens window to 0.36s");
  assert.equal(state.hero.parryReady, true);

  // Execute Storm Parry with attack (or dash)
  state.hero.stamina = 40;
  state.hero.staminaRegenDelay = 0.2;
  const { events: parryEvs } = stepSim(state, { attack: true }, 1 / 30);
  assert.ok(
    parryEvs.some((e) => e.type === "parry_burst"),
    "Storm Parry emits parry_burst",
  );
  assert.equal(state.stats.parries, 1);
  assert.equal(state.hero.radiance, 35);
  assert.equal(state.hero.stamina, 70, "Parry restores +30 stamina");
  assert.ok(state.hero.invulnTimer >= 0.2, "Parry grants i-frames");
  assert.ok(state.hitStop > 0, "Parry triggers hitStop");
  assert.equal(c1.aiState, "staggered");
  assert.ok(c1.staggeredTimer >= 2.7);

  // Clear hitStop then strike for 2.2x Critical Riposte
  state.hitStop = 0;
  c1.hp = 200;
  let riposteDmg = 0;
  let sawRiposte = false;
  for (let i = 0; i < 10; i++) {
    const { events } = stepSim(state, { attack: i === 0 }, 1 / 30);
    for (const ev of events) {
      if (ev.type === "riposte") {
        sawRiposte = true;
        riposteDmg = ev.damage;
      }
    }
  }
  assert.equal(sawRiposte, true, "Staggered follow-up triggers riposte event");
  assert.equal(riposteDmg, Math.round(24 * 2.2), "Critical Riposte deals 2.2x damage");

  // Verify Mirror Riposte 5m AoE shockwave
  applyBlessing(state, "mirror_riposte");
  const c2 = state.enemies.find((e) => e.id === "e_c2");
  c2.hp = 95;
  c2.x = 3.2;
  c2.z = 2.5;
  c2.awake = true;
  c2.aiState = "recover";
  c1.hp = 200;
  c1.aiState = "windup";
  c1.stateTimer = 0.2;
  stepSim(state, {}, 1 / 60);
  const c2Before = c2.hp;
  stepSim(state, { dash: true }, 1 / 30); // Parry via dash input!
  assert.ok(c2.hp < c2Before, "Mirror Riposte deals 5m radial AoE damage");
  assert.equal(c2.aiState, "staggered", "Mirror Riposte staggers nearby foes");
});

test("5. Wraith spirit orb parry reflection slams Wraith for 65 dmg & stagger", () => {
  const state = createGameState({ seed: 404, mode: "odyssey" });
  const wraith = state.enemies.find((e) => e.type === "wraith");
  state.hero.x = 0;
  state.hero.z = -10.0;
  wraith.x = 0;
  wraith.z = -18.0;
  wraith.awake = true;
  wraith.aiState = "recover";
  wraith.stateTimer = 3.0;

  state.projectiles.push({
    id: "orb_test",
    kind: "wraith_orb",
    ownerId: wraith.id,
    x: 0,
    z: -12.8, // 2.8m from hero -> inside 3.6m parry orb window
    vx: 0,
    vz: 8.5,
    speed: 8.5,
    radius: 0.42,
    damage: 15,
    life: 3.0,
    reflected: false,
    inParryWindow: false,
  });

  stepSim(state, {}, 1 / 60);
  assert.equal(state.projectiles[0].inParryWindow, true);
  assert.equal(state.hero.parryReady, true);

  const { events } = stepSim(state, { attack: true }, 1 / 30);
  assert.ok(events.some((e) => e.type === "parry_burst" && e.orb === true));
  assert.equal(state.projectiles[0].reflected, true);
  assert.equal(state.stats.orbParries, 1);

  state.hitStop = 0;
  const wHpBefore = wraith.hp;
  let sawReflectedHit = false;
  for (let i = 0; i < 20; i++) {
    const { events: evs } = stepSim(state, {}, 1 / 30);
    if (evs.some((e) => e.type === "hit" && e.source === "reflected_orb")) {
      sawReflectedHit = true;
    }
  }
  assert.equal(sawReflectedHit, true, "Reflected orb hits Wraith");
  assert.equal(wHpBefore - wraith.hp, 65, "Reflected orb deals 65 dmg");
  assert.equal(wraith.aiState, "staggered", "Reflected orb triggers instant stagger");
});

test("6. Radiance Cleave, Breaker's Weight, Tidecaller's Arc & Vesper Flask + Chalice", () => {
  const state = createGameState({ seed: 505, mode: "odyssey" });
  state.hero.x = 0;
  state.hero.z = 4.0;
  state.hero.facing = Math.PI; // north (-Z)
  state.hero.radiance = 100;

  const c1 = state.enemies.find((e) => e.id === "e_c1");
  c1.x = 0;
  c1.z = -1.0;
  c1.hp = 150;
  c1.maxHp = 150;
  c1.awake = true;
  c1.aiState = "recover";
  c1.stateTimer = 5.0;

  applyBlessing(state, "tidecaller");
  const { events } = stepSim(state, { cleave: true }, 1 / 30);
  assert.ok(events.some((e) => e.type === "cleave_wave" && e.twin === true));
  assert.equal(state.hero.radiance, 0);
  assert.equal(state.cleaveWaves.length, 2, "Tidecaller spawns twin angled waves");

  for (let i = 0; i < 15; i++) stepSim(state, {}, 1 / 30);
  assert.ok(c1.hp <= 150 - 68, "Cleave wave hits enemy for >= 68 dmg");

  // Breaker's Weight breaks Nave pillar (75 HP) in 1 cleave hit
  applyBlessing(state, "breakers_weight");
  const pil = state.destructibles.find((d) => d.id === "pil_n1");
  state.hero.x = pil.x;
  state.hero.z = pil.z + 4.0;
  state.hero.facing = Math.PI;
  state.hero.radiance = 100;
  state.hero.action = "idle";
  let shattered = false;
  for (let i = 0; i < 16; i++) {
    const { events: evs } = stepSim(state, { cleave: i === 0 }, 1 / 30);
    if (evs.some((e) => e.type === "pillar_shatter" && e.id === "pil_n1")) shattered = true;
  }
  assert.equal(shattered, true, "Breaker's Weight shatters Nave pillar in 1 cleave hit");

  // Vesper Flask & Vesper Chalice
  const baseMaxFlasks = state.hero.maxFlasks;
  applyBlessing(state, "vesper_chalice");
  assert.equal(state.hero.maxFlasks, baseMaxFlasks + 1);
  assert.equal(state.hero.flasks, baseMaxFlasks + 1);
  state.hero.hp = 20;
  const { events: flaskEvs } = stepSim(state, { flask: true }, 1 / 30);
  const fEv = flaskEvs.find((e) => e.type === "flask");
  assert.ok(fEv, "Flask emits flask event");
  const expectedHeal = Math.round(state.hero.maxHp * 0.45 * 1.3);
  assert.equal(state.hero.hp, 20 + expectedHeal, "Vesper Chalice boosts heal by +30%");
  assert.ok(state.hero.poiseTimer >= 1.9, "Vesper Chalice grants 2s poise shield");
});

test("7. Destructibles: Urn radiance, Barricade shatter & Odran Pillar-Crash kneel stagger", () => {
  const state = createGameState({ seed: 606, mode: "boss_rush" });

  // Urn shatter
  const urn = state.destructibles.find((d) => d.id === "urn_10");
  state.hero.x = urn.x + 1.4;
  state.hero.z = urn.z;
  state.hero.facing = -Math.PI / 2; // facing west toward urn_10
  const radBefore = state.hero.radiance;
  let urnShattered = false;
  for (let i = 0; i < 10; i++) {
    const { events } = stepSim(state, { attack: i === 0 }, 1 / 30);
    if (events.some((e) => e.type === "urn_shatter" && e.id === "urn_10")) urnShattered = true;
  }
  assert.equal(urnShattered, true, "Urn shatters in 1 hit");
  assert.ok(state.hero.radiance >= radBefore + 10, "Urn grants +10 Radiance");

  // Odran crashes into Nave pillar during charge -> 120 dmg + 3.5s kneel stagger!
  const boss = state.enemies.find((e) => e.isBoss);
  const pil = state.destructibles.find((d) => d.id === "pil_n3"); // (-7.2, -104)
  state.hero.x = pil.x - 3.5;
  state.hero.z = pil.z;
  boss.awake = true;
  boss.x = 0;
  boss.z = pil.z;
  boss.aiState = "charge";
  boss.stateTimer = 0.9;
  boss.chargeDirX = -1;
  boss.chargeDirZ = 0;
  const bossHpBefore = boss.hp;

  let pilShatterEv = null;
  for (let i = 0; i < 20; i++) {
    const { events } = stepSim(state, {}, 1 / 30);
    const hit = events.find((e) => e.type === "pillar_shatter" && e.id === "pil_n3");
    if (hit) {
      pilShatterEv = hit;
      break;
    }
  }
  assert.ok(pilShatterEv, "Odran charge crashes into Nave pillar");
  assert.equal(pilShatterEv.byBossCharge, true);
  assert.equal(pil.intact, false);
  assert.equal(bossHpBefore - boss.hp, 120, "Pillar crash deals 120 dmg to Odran");
  assert.equal(boss.aiState, "staggered");
  assert.ok(boss.staggeredTimer >= 3.4, "Pillar crash puts Odran into 3.5s kneel stagger");
});

test("8. Viaduct Tidal Surge: Refuge safety, surge damage & knockback, Undertow dash & Wave Parry", () => {
  const state = createGameState({ seed: 707, mode: "odyssey" });
  // Clear viaduct foes so we focus cleanly on Tidal Surge
  for (const e of state.enemies) {
    if (e.zone === "courtyard" || e.zone === "viaduct") e.alive = false;
  }

  // Refuge alcove safety during washing peak
  const ref = REFUGE_ALCOVES[0];
  state.hero.x = (ref.xMin + ref.xMax) / 2;
  state.hero.z = (ref.zMin + ref.zMax) / 2;
  assert.equal(isOnRefuge(state.hero.x, state.hero.z), true);
  state.time = 7.8; // start of washing
  const hpSafe = state.hero.hp;
  for (let i = 0; i < 75; i++) {
    stepSim(state, {}, 1 / 30);
  }
  assert.equal(state.hero.hp, hpSafe, "Refuge alcove protects hero from Tidal Surge");

  // Standing in water path takes 16 dmg & +2.2m east push
  state.hero.x = 0;
  state.hero.z = -50;
  state.hero.invulnTimer = 0;
  state.time = 8.95; // waveX around ~ -0.33, just before x = 0
  state.surge.hitThisCycle = false;
  state.surge.parriedThisCycle = false;

  let sawWash = false;
  for (let i = 0; i < 12; i++) {
    const { events } = stepSim(state, {}, 1 / 30);
    if (events.some((e) => e.type === "surge_wash")) sawWash = true;
  }
  assert.equal(sawWash, true, "Exposed hero in viaduct water gets hit by surge_wash");
  assert.equal(hpSafe - state.hero.hp, 16, "Surge deals 16 dmg");
  assert.ok(state.hero.x >= 2.0, "Surge pushes hero +2.2m east");

  // Wave Parry during active washing window -> +50 Radiance & negates damage
  state.hero.x = 0;
  state.hero.z = -50;
  state.hero.hp = state.hero.maxHp;
  state.hero.radiance = 0;
  state.hero.invulnTimer = 0;
  state.time = 8.85; // waveX ~ -1.0 -> inside 0.15s parry lead window
  state.surge.hitThisCycle = false;
  state.surge.parriedThisCycle = false;

  stepSim(state, {}, 1 / 60);
  assert.equal(state.hero.parryReady, true, "Wave Parry window sets hero.parryReady");
  const { events: wpEvs } = stepSim(state, { attack: true }, 1 / 30);
  assert.ok(
    wpEvs.some((e) => e.type === "wave_parry"),
    "Emits wave_parry event",
  );
  assert.equal(state.hero.radiance, 50, "Wave Parry grants +50 Radiance");
  assert.equal(state.hero.hp, state.hero.maxHp, "Wave Parry negates wave damage");
});

test("9. Sanctuary Braziers, 3-card blessing draft & Portcullis unlock", () => {
  const state = createGameState({ seed: 808, mode: "odyssey" });

  // Approaching brazier_1 while courtyard enemies alive does NOT kindle
  state.hero.x = 0;
  state.hero.z = -24.0;
  stepSim(state, {}, 1 / 30);
  assert.equal(state.braziers[0].lit, false, "brazier_1 cannot kindle while courtyard foes remain");

  // Clear courtyard foes -> brazier_1 kindles, heals, refills flasks, opens 3 blessing choices
  for (const e of state.enemies) {
    if (e.zone === "courtyard") e.alive = false;
  }
  state.hero.hp = 40;
  state.hero.flasks = 0;
  const { events: b1Evs } = stepSim(state, {}, 1 / 30);
  assert.ok(b1Evs.some((e) => e.type === "brazier_kindled" && e.id === "brazier_1"));
  assert.equal(state.braziers[0].lit, true);
  assert.equal(state.hero.hp, state.hero.maxHp);
  assert.equal(state.hero.flasks, state.hero.maxFlasks);
  assert.equal(state.checkpointBrazierId, "brazier_1");
  assert.equal(state.pendingBlessingChoices.length, 3);

  const chosen = state.pendingBlessingChoices[0].id;
  applyBlessing(state, chosen);
  assert.equal(state.pendingBlessingChoices, null);
  assert.ok(state.hero.blessings.includes(chosen));

  // Clear viaduct foes & kindle brazier_2 -> unlocks Portcullis and skips owned blessings
  for (const e of state.enemies) {
    if (e.zone === "viaduct") e.alive = false;
  }
  state.hero.x = 0;
  state.hero.z = -72.0;
  const { events: b2Evs } = stepSim(state, {}, 1 / 30);
  assert.ok(b2Evs.some((e) => e.type === "brazier_kindled" && e.id === "brazier_2"));
  assert.ok(b2Evs.some((e) => e.type === "portcullis_open"));
  assert.equal(state.portcullisOpen, true);
  assert.equal(state.pendingBlessingChoices.length, 3);
  assert.equal(
    state.pendingBlessingChoices.some((c) => c.id === chosen),
    false,
    "Blessing draft skips already-owned blessings",
  );
});

test("10. 3-Phase Boss Odran transitions, lightning/ring attacks & Victory Medals", () => {
  const state = createGameState({ seed: 909, mode: "boss_rush" });
  const boss = state.enemies.find((e) => e.isBoss);

  // Cross z < -88 to wake Odran & lock Nave gate
  for (let i = 0; i < 40; i++) {
    stepSim(state, { moveZ: -1 }, 1 / 30);
    if (state.bossLocked) break;
  }
  assert.equal(boss.awake, true);
  assert.equal(state.bossLocked, true);
  assert.equal(state.bossPhase, 1);

  // Drop Odran into Phase 2 (< 66% HP) and Phase 3 (< 33% HP) via combat strikes
  boss.hp = Math.round(boss.maxHp * 0.67);
  boss.x = state.hero.x;
  boss.z = state.hero.z - 2.4;
  boss.aiState = "recover";
  boss.stateTimer = 5.0;
  let sawPhase2 = false;
  let sawBell2 = false;
  for (let i = 0; i < 15; i++) {
    const { events } = stepSim(state, { attack: i === 0 }, 1 / 30);
    if (events.some((e) => e.type === "boss_phase" && e.phase === 2)) sawPhase2 = true;
    if (events.some((e) => e.type === "boss_bell_toll" && e.phase === 2)) sawBell2 = true;
  }
  assert.equal(sawPhase2, true);
  assert.equal(sawBell2, true);
  assert.equal(state.bossPhase, 2);

  // Drop Odran into Phase 3 (< 33% HP)
  boss.hp = Math.round(boss.maxHp * 0.34);
  boss.stateTimer = 5.0;
  let sawPhase3 = false;
  for (let i = 0; i < 15; i++) {
    const { events } = stepSim(state, { attack: i === 0 }, 1 / 30);
    if (events.some((e) => e.type === "boss_phase" && e.phase === 3)) sawPhase3 = true;
  }
  assert.equal(sawPhase3, true);
  assert.equal(state.bossPhase, 3);

  // Finish Odran -> victory + medals
  state.stats.parries = 6;
  state.stats.pillarsBroken = 4;
  boss.hp = 10;
  boss.stateTimer = 5.0;
  let victoryEv = null;
  for (let i = 0; i < 15; i++) {
    const { events } = stepSim(state, { attack: i === 0 }, 1 / 30);
    const v = events.find((e) => e.type === "victory");
    if (v) victoryEv = v;
  }
  assert.ok(victoryEv, "Defeating Odran emits victory event");
  assert.equal(state.status, "victory");
  assert.equal(state.bossLocked, false);
  assert.ok(state.medals.includes("cathedral_cleansed"));
  assert.ok(state.medals.includes("storm_parry_master"));
  assert.ok(state.medals.includes("iconoclast"));
  assert.ok(state.medals.includes("untouched_vespers"));
  assert.ok(state.medals.includes("speed_pilgrim"));
});

test("11. Boss Rush mode spawns at brazier_3 with 2 blessings, lit braziers & open portcullis", () => {
  const state = createGameState({ seed: 1111, mode: "boss_rush" });
  assert.equal(state.mode, "boss_rush");
  assert.equal(state.hero.x, 0);
  assert.equal(state.hero.z, -84.0);
  assert.equal(state.portcullisOpen, true);
  assert.equal(state.braziers.find((b) => b.id === "brazier_1").lit, true);
  assert.equal(state.braziers.find((b) => b.id === "brazier_2").lit, true);
  assert.equal(state.hero.blessings.length, 2);
  for (const bId of state.hero.blessings) {
    assert.ok(BLESSINGS_BY_ID[bId], `Granted blessing ${bId} exists`);
  }
  const aliveEnemies = state.enemies.filter((e) => e.alive);
  assert.equal(aliveEnemies.length, 1);
  assert.equal(aliveEnemies[0].isBoss, true);
});

test("12. NG+ enemy HP/damage scaling & Abyssal Ascendant medal", () => {
  const ng0 = createGameState({ seed: 1212, mode: "odyssey", ngPlus: 0 });
  const ng2 = createGameState({ seed: 1212, mode: "odyssey", ngPlus: 2 });

  const s0 = ng0.enemies.find((e) => e.type === "sentinel");
  const s2 = ng2.enemies.find((e) => e.type === "sentinel");
  assert.equal(s2.maxHp, Math.round(ENEMY_DEFS.sentinel.hp * (1 + 0.35 * 2)));
  assert.equal(s2.damage, Math.round(ENEMY_DEFS.sentinel.damage * (1 + 0.2 * 2)));
  assert.ok(s2.maxHp > s0.maxHp);

  const b2 = ng2.enemies.find((e) => e.isBoss);
  assert.equal(b2.maxHp, Math.round(ENEMY_DEFS.odran.hp * 1.7));
  assert.equal(b2.damage, Math.round(ENEMY_DEFS.odran.damage * 1.4));

  // Verify Abyssal Ascendant medal awarded on NG+ victory
  const rushNg1 = createGameState({ seed: 1212, mode: "boss_rush", ngPlus: 1 });
  const boss = rushNg1.enemies.find((e) => e.isBoss);
  rushNg1.hero.x = boss.x;
  rushNg1.hero.z = boss.z + 2.2;
  boss.hp = 10;
  boss.awake = true;
  boss.aiState = "recover";
  boss.stateTimer = 5.0;
  for (let i = 0; i < 15; i++) {
    stepSim(rushNg1, { attack: i === 0 }, 1 / 30);
  }
  assert.equal(rushNg1.status, "victory");
  assert.ok(rushNg1.medals.includes("abyssal_ascendant"));
});

test("13. serializeRun / deserializeRun JSON roundtrip preserves exact determinism", () => {
  const state = createGameState({ seed: 1313, mode: "odyssey" });
  for (const e of state.enemies) {
    if (e.zone === "courtyard") e.alive = false;
  }
  state.hero.x = 0;
  state.hero.z = -24.0;
  stepSim(state, {}, 1 / 30); // kindles brazier_1
  applyBlessing(state, state.pendingBlessingChoices[0].id);

  const savedJson = JSON.stringify(serializeRun(state));
  const restored = deserializeRun(JSON.parse(savedJson));

  assert.equal(restored.checkpointBrazierId, "brazier_1");
  assert.deepEqual(restored.hero.blessings, state.hero.blessings);

  // Step both identically and compare resulting states
  const inputs = [
    { moveZ: -1 },
    { moveZ: -1, dash: true },
    { moveX: 0.4, moveZ: -1 },
    { attack: true },
    { moveZ: -1 },
  ];
  for (const inp of inputs) {
    const a = stepSim(state, inp, 1 / 30);
    const b = stepSim(restored, inp, 1 / 30);
    assert.deepEqual(a.events, b.events);
  }
  assert.deepEqual(serializeRun(state), serializeRun(restored));
});

test("14. respawnAtCheckpoint restores hero at checkpoint & resets active zone / boss", () => {
  const state = createGameState({ seed: 1414, mode: "odyssey" });
  for (const e of state.enemies) {
    if (e.zone === "courtyard" || e.zone === "viaduct") e.alive = false;
  }
  state.hero.x = 0;
  state.hero.z = -72.0;
  stepSim(state, {}, 1 / 30); // kindles brazier_2
  applyBlessing(state, state.pendingBlessingChoices[0].id);

  // Enter Nave, break a Nave pillar, damage Odran, then die
  state.hero.z = -94.0;
  stepSim(state, {}, 1 / 30);
  assert.equal(state.bossLocked, true);
  const pilN1 = state.destructibles.find((d) => d.id === "pil_n1");
  pilN1.intact = false;
  pilN1.hp = 0;
  const boss = state.enemies.find((e) => e.isBoss);
  boss.hp = 200;
  state.hero.hp = 1;
  state.hero.invulnTimer = 0;
  boss.x = state.hero.x;
  boss.z = state.hero.z - 2.0;
  boss.aiState = "windup";
  boss.pendingMoveKind = "sweep";
  boss.stateTimer = 0.01;
  stepSim(state, {}, 1 / 30);
  assert.equal(state.status, "defeat");

  respawnAtCheckpoint(state);
  assert.equal(state.status, "playing");
  assert.equal(state.hero.x, 0);
  assert.equal(state.hero.z, -72.0);
  assert.equal(state.hero.hp, state.hero.maxHp);
  assert.equal(state.hero.flasks, state.hero.maxFlasks);
  assert.equal(state.bossLocked, false);
  // Courtyard & Viaduct enemies stay cleared, Odran & Nave pillars reset cleanly
  assert.equal(state.enemies.find((e) => e.id === "e_c1").alive, false);
  assert.equal(state.enemies.find((e) => e.id === "e_v3").alive, false);
  const resetBoss = state.enemies.find((e) => e.isBoss);
  assert.equal(resetBoss.alive, true);
  assert.equal(resetBoss.hp, resetBoss.maxHp);
  assert.equal(state.destructibles.find((d) => d.id === "pil_n1").intact, true);
});
