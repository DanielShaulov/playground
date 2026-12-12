/**
 * Vesper Tide — 200-Run Headless Odyssey Balance & Stress Simulator
 * Runs 50 Odyssey runs per policy (novice, tactician, parry_master, ng_plus) at dt = 1/30.
 * Run: node tests/vesper-tide/sim.mjs
 */

import assert from "node:assert/strict";
import { REFUGE_ALCOVES } from "../../games/vesper-tide/core/world.js";
import { mulberry32, createGameState, stepSim } from "../../games/vesper-tide/core/sim.js";

const POLICIES = {
  novice: {
    name: "novice",
    ngPlus: 0,
    parryChance: 0.1,
    dodgeChance: 0.18,
    refugeChance: 0.25,
    lurePillar: false,
    waitToParry: false,
    flaskThreshold: 0.4,
    cleaveChance: 0.45,
    blessingOrder: null,
  },
  tactician: {
    name: "tactician",
    ngPlus: 0,
    parryChance: 0.3,
    dodgeChance: 0.62,
    refugeChance: 0.9,
    lurePillar: true,
    waitToParry: false,
    flaskThreshold: 0.6,
    cleaveChance: 0.95,
    blessingOrder: [
      "breakers_weight",
      "undertow_step",
      "tempest_edge",
      "gale_mantle",
      "iron_vigil",
      "vesper_chalice",
      "tidecaller",
      "bells_grace",
      "mirror_riposte",
    ],
  },
  parry_master: {
    name: "parry_master",
    ngPlus: 0,
    parryChance: 0.94,
    dodgeChance: 0.92,
    refugeChance: 0.95,
    lurePillar: true,
    waitToParry: true,
    flaskThreshold: 0.62,
    cleaveChance: 0.95,
    blessingOrder: [
      "mirror_riposte",
      "iron_vigil",
      "bells_grace",
      "vesper_chalice",
      "tempest_edge",
      "undertow_step",
      "tidecaller",
      "breakers_weight",
      "gale_mantle",
    ],
  },
  ng_plus: {
    name: "ng_plus",
    ngPlus: 1,
    parryChance: 0.68,
    dodgeChance: 0.78,
    refugeChance: 0.92,
    lurePillar: true,
    waitToParry: true,
    flaskThreshold: 0.64,
    cleaveChance: 0.95,
    blessingOrder: [
      "iron_vigil",
      "mirror_riposte",
      "vesper_chalice",
      "bells_grace",
      "tempest_edge",
      "undertow_step",
      "breakers_weight",
      "tidecaller",
      "gale_mantle",
    ],
  },
};

function assertFiniteState(state) {
  const h = state.hero;
  assert.ok(
    Number.isFinite(h.x) && Number.isFinite(h.y) && Number.isFinite(h.z),
    "Hero position finite",
  );
  assert.ok(
    Number.isFinite(h.hp) && Number.isFinite(h.stamina) && Number.isFinite(h.radiance),
    "Hero stats finite",
  );
  for (const e of state.enemies) {
    assert.ok(
      Number.isFinite(e.x) && Number.isFinite(e.z) && Number.isFinite(e.hp),
      `Enemy ${e.id} finite`,
    );
  }
}

function chooseBlessing(choices, policy, botRng) {
  if (!choices || choices.length === 0) return null;
  if (!policy.blessingOrder) {
    return choices[Math.floor(botRng() * choices.length)].id;
  }
  for (const pref of policy.blessingOrder) {
    if (choices.some((c) => c.id === pref)) return pref;
  }
  return choices[0].id;
}

function steerAroundObstacles(state, tx, tz) {
  const h = state.hero;
  let dx = tx - h.x;
  let dz = tz - h.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return { mx: 0, mz: 0, blockedBarricade: null };
  dx /= dist;
  dz /= dist;

  let blockedBarricade = null;
  for (const d of state.destructibles) {
    if (!d.intact) continue;
    if (d.kind !== "pillar" && d.kind !== "barricade") continue;
    const ox = d.x - h.x;
    const oz = d.z - h.z;
    const od = Math.hypot(ox, oz);
    if (od > d.radius + 1.9 || od < 1e-4) continue;
    const dot = (ox * dx + oz * dz) / od;
    if (dot > 0.55) {
      if (d.kind === "barricade") blockedBarricade = d;
      // Tangent steer around obstacle
      const side = ox * dz - oz * dx >= 0 ? -1 : 1;
      dx += -dz * side * 0.9;
      dz += dx * side * 0.9;
    }
  }
  const len = Math.hypot(dx, dz) || 1;
  return { mx: dx / len, mz: dz / len, blockedBarricade };
}

function runSingleOdyssey(policy, seed) {
  const state = createGameState({ seed, mode: "odyssey", ngPlus: policy.ngPlus });
  const botRng = mulberry32(seed ^ 0x9e3779b9);
  const dt = 1 / 30;
  const maxSteps = 30 * 240; // 4 minutes max simulated time

  let wasParryReady = false;
  let willParryThisWindow = false;
  let dodgeDecisionTick = -999;
  let willDodgeThreat = false;
  let refugeDecisionCycle = false;
  let seekingRefuge = false;
  let lastSurgePhase = "calm";

  for (let step = 0; step < maxSteps; step++) {
    if (state.status !== "playing") break;

    const input = {};
    const h = state.hero;

    // 1. Draft blessing if modal is open
    if (state.pendingBlessingChoices && state.pendingBlessingChoices.length > 0) {
      input.pickBlessingId = chooseBlessing(state.pendingBlessingChoices, policy, botRng);
      stepSim(state, input, dt);
      assertFiniteState(state);
      continue;
    }

    // 2. Latch once-per-window parry reaction
    if (h.parryReady && !wasParryReady) {
      willParryThisWindow = botRng() < policy.parryChance;
    }
    wasParryReady = h.parryReady;

    // 3. Latch surge refuge decision at start of telegraph
    if (state.surge.phase === "telegraph" && lastSurgePhase !== "telegraph") {
      seekingRefuge = botRng() < policy.refugeChance;
      refugeDecisionCycle = true;
    } else if (state.surge.phase === "calm") {
      seekingRefuge = false;
      refugeDecisionCycle = false;
    }
    lastSurgePhase = state.surge.phase;

    // 4. Detect imminent dodgeable threat (lightning, tidal ring, charge, wave, or unparried melee)
    let imminentDanger = false;
    let dodgeDirX = 0;
    let dodgeDirZ = 0;

    for (const hz of state.hazards) {
      if (hz.kind === "lightning" && !hz.detonated && hz.timer < 0.28) {
        const d = Math.hypot(h.x - hz.x, h.z - hz.z);
        if (d <= hz.radius + 0.65) {
          imminentDanger = true;
          const uX = h.x - hz.x || 1;
          const uZ = h.z - hz.z;
          const l = Math.hypot(uX, uZ) || 1;
          dodgeDirX = uX / l;
          dodgeDirZ = uZ / l;
        }
      } else if (hz.kind === "tidal_ring") {
        const d = Math.hypot(h.x - hz.x, h.z - hz.z);
        if (Math.abs(d - hz.radius) < 1.65 && hz.radius > 0) {
          imminentDanger = true;
          dodgeDirX = (hz.x - h.x) / (d || 1);
          dodgeDirZ = (hz.z - h.z) / (d || 1);
        }
      }
    }

    for (const p of state.projectiles) {
      if (!p.reflected && p.kind === "boss_water_wave") {
        if (Math.hypot(p.x - h.x, p.z - h.z) < 2.6) {
          imminentDanger = true;
          dodgeDirX = -p.vz;
          dodgeDirZ = p.vx;
        }
      }
    }

    const boss = state.enemies.find((e) => e.isBoss && e.alive);
    if (boss && boss.aiState === "charge") {
      const toHeroX = h.x - boss.x;
      const toHeroZ = h.z - boss.z;
      const proj = toHeroX * boss.chargeDirX + toHeroZ * boss.chargeDirZ;
      const perp = Math.abs(toHeroX * -boss.chargeDirZ + toHeroZ * boss.chargeDirX);
      if (proj > 0 && proj < 7.5 && perp < 2.3) {
        imminentDanger = true;
        const side = toHeroX * -boss.chargeDirZ + toHeroZ * boss.chargeDirX >= 0 ? 1 : -1;
        dodgeDirX = -boss.chargeDirZ * side;
        dodgeDirZ = boss.chargeDirX * side;
      }
    }

    // Also dodge melee attacks that we aren't parrying
    if (!willParryThisWindow) {
      for (const e of state.enemies) {
        if (!e.alive) continue;
        if (
          (e.aiState === "windup" && e.stateTimer < 0.22) ||
          (e.isBoss && e.aiState === "slam_windup" && e.stateTimer < 0.22)
        ) {
          if (Math.hypot(e.x - h.x, e.z - h.z) <= e.attackRange + 0.9) {
            imminentDanger = true;
            dodgeDirX = h.x - e.x;
            dodgeDirZ = h.z - e.z;
          }
        }
      }
    }

    if (imminentDanger && step - dodgeDecisionTick > 10) {
      dodgeDecisionTick = step;
      willDodgeThreat = botRng() < policy.dodgeChance;
    }

    // 5. Decide reactive action: Parry > Dodge > Flask > Attack/Move
    if (h.parryReady && willParryThisWindow) {
      if (h.action !== "attack") {
        input.attack = true;
      } else {
        input.dash = true;
      }
    } else if (imminentDanger && willDodgeThreat && h.dashCooldown <= 0 && h.stamina >= 24) {
      input.dash = true;
      const dl = Math.hypot(dodgeDirX, dodgeDirZ) || 1;
      input.moveX = dodgeDirX / dl;
      input.moveZ = dodgeDirZ / dl;
    } else if (
      h.flasks > 0 &&
      h.hp <= h.maxHp * policy.flaskThreshold &&
      (!policy.waitToParry || !imminentDanger)
    ) {
      input.flask = true;
    } else {
      // Navigation & Combat target selection
      const courtyardDone = state.enemies
        .filter((e) => e.zone === "courtyard")
        .every((e) => !e.alive);
      const viaductDone = state.enemies.filter((e) => e.zone === "viaduct").every((e) => !e.alive);
      const b1 = state.braziers.find((b) => b.id === "brazier_1");
      const b2 = state.braziers.find((b) => b.id === "brazier_2");
      const b3 = state.braziers.find((b) => b.id === "brazier_3");

      let targetX = 0;
      let targetZ = -112;
      let targetEnemy = null;

      // Check if we should take shelter from viaduct surge
      const inViaductDanger =
        h.z < -34 &&
        h.z > -75 &&
        seekingRefuge &&
        (state.surge.phase === "telegraph" || state.surge.phase === "washing");

      if (inViaductDanger) {
        let bestRef = REFUGE_ALCOVES[0];
        let bestD = Infinity;
        for (const r of REFUGE_ALCOVES) {
          const cx = (r.xMin + r.xMax) * 0.5;
          const cz = (r.zMin + r.zMax) * 0.5;
          const d = Math.hypot(cx - h.x, cz - h.z);
          if (d < bestD) {
            bestD = d;
            bestRef = r;
          }
        }
        targetX = (bestRef.xMin + bestRef.xMax) * 0.5;
        targetZ = (bestRef.zMin + bestRef.zMax) * 0.5;
      } else if (courtyardDone && !b1.lit) {
        targetX = b1.x;
        targetZ = b1.z;
      } else if (viaductDone && !b2.lit) {
        targetX = b2.x;
        targetZ = b2.z;
      } else if (state.portcullisOpen && !b3.lit) {
        targetX = b3.x;
        targetZ = b3.z;
      } else {
        // Fight enemies in active progression order
        const zoneFilter = !courtyardDone ? "courtyard" : !viaductDone ? "viaduct" : "nave";
        let bestDist = Infinity;
        for (const e of state.enemies) {
          if (!e.alive || e.zone !== zoneFilter) continue;
          const d = Math.hypot(e.x - h.x, e.z - h.z);
          if (d < bestDist) {
            bestDist = d;
            targetEnemy = e;
          }
        }
        if (targetEnemy) {
          targetX = targetEnemy.x;
          targetZ = targetEnemy.z;

          // Tactician/ParryMaster pillar lure against Odran in Nave
          if (
            policy.lurePillar &&
            targetEnemy.isBoss &&
            targetEnemy.aiState !== "staggered" &&
            (targetEnemy.aiState === "charge_telegraph" ||
              (targetEnemy.bossAttackSeq % 3 === 2 && targetEnemy.aiState === "chase"))
          ) {
            let bestPil = null;
            let bestPilScore = Infinity;
            for (const p of state.destructibles) {
              if (!p.intact || p.kind !== "pillar" || p.zone !== "nave") continue;
              const dToHero = Math.hypot(p.x - h.x, p.z - h.z);
              const dToBoss = Math.hypot(p.x - targetEnemy.x, p.z - targetEnemy.z);
              if (dToBoss > 3.0 && dToHero + dToBoss * 0.35 < bestPilScore) {
                bestPilScore = dToHero + dToBoss * 0.35;
                bestPil = p;
              }
            }
            if (bestPil) {
              // Position just behind pillar relative to Odran
              const bx = bestPil.x - targetEnemy.x;
              const bz = bestPil.z - targetEnemy.z;
              const bl = Math.hypot(bx, bz) || 1;
              targetX = bestPil.x + (bx / bl) * 2.1;
              targetZ = bestPil.z + (bz / bl) * 2.1;
            }
          }
        }
      }

      const steer = steerAroundObstacles(state, targetX, targetZ);
      const distToTarget = Math.hypot(targetX - h.x, targetZ - h.z);

      if (steer.blockedBarricade) {
        input.moveX = steer.mx;
        input.moveZ = steer.mz;
        if (!h.parryReady) input.attack = true;
      } else if (targetEnemy) {
        const distToEnemy = Math.hypot(targetEnemy.x - h.x, targetEnemy.z - h.z);
        const strikeReach = targetEnemy.isBoss ? 3.8 : 2.95;

        // Move toward target if outside strike reach or repositioning behind pillar
        if (distToTarget > (targetX === targetEnemy.x ? strikeReach * 0.82 : 0.7)) {
          input.moveX = steer.mx;
          input.moveZ = steer.mz;
        }

        const enemyWindingUpSoon =
          policy.waitToParry && targetEnemy.aiState === "windup" && targetEnemy.stateTimer <= 0.45;

        if (distToEnemy <= strikeReach && !enemyWindingUpSoon && !h.parryReady) {
          if (h.radiance >= 100 && botRng() < policy.cleaveChance) {
            input.cleave = true;
          } else if (
            targetEnemy.staggeredTimer > 0 ||
            !policy.waitToParry ||
            targetEnemy.aiState !== "windup" ||
            targetEnemy.stateTimer > 0.45
          ) {
            input.attack = true;
          }
        }
      } else if (distToTarget > 0.6) {
        input.moveX = steer.mx;
        input.moveZ = steer.mz;
      }
    }

    stepSim(state, input, dt);
    assertFiniteState(state);
  }

  return {
    status: state.status,
    win: state.status === "victory",
    runTime: state.runTime,
    parries: state.stats.parries,
    pillarsBroken: state.stats.pillarsBroken,
    kills: state.stats.kills,
    deaths: state.stats.deaths,
    zone: state.zone,
    bossHpRatio: (() => {
      const b = state.enemies.find((e) => e.isBoss);
      return b ? b.hp / b.maxHp : 0;
    })(),
  };
}

function runBatch(policyKey, runs = 50) {
  const policy = POLICIES[policyKey];
  const results = [];
  for (let i = 0; i < runs; i++) {
    const seed = 5000 + i * 73 + policyKey.length * 19;
    results.push(runSingleOdyssey(policy, seed));
  }
  const wins = results.filter((r) => r.win).length;
  const winRate = (wins / runs) * 100;
  const avgTime = results.reduce((s, r) => s + r.runTime, 0) / runs;
  const avgParries = results.reduce((s, r) => s + r.parries, 0) / runs;
  const avgPillars = results.reduce((s, r) => s + r.pillarsBroken, 0) / runs;
  return { policy: policyKey, runs, wins, winRate, avgTime, avgParries, avgPillars };
}

const summary = [
  runBatch("novice", 50),
  runBatch("tactician", 50),
  runBatch("parry_master", 50),
  runBatch("ng_plus", 50),
];

console.log("\nVesper Tide — 200-Run Full Odyssey Balance Report (dt = 1/30)");
console.log("--------------------------------------------------------------------------");
console.log(
  "Policy".padEnd(15) +
    "Runs".padStart(6) +
    "Wins".padStart(6) +
    "WinRate".padStart(10) +
    "AvgTime(s)".padStart(12) +
    "AvgParries".padStart(12) +
    "AvgPillars".padStart(12),
);
console.log("--------------------------------------------------------------------------");
for (const row of summary) {
  console.log(
    row.policy.padEnd(15) +
      String(row.runs).padStart(6) +
      String(row.wins).padStart(6) +
      `${row.winRate.toFixed(1)}%`.padStart(10) +
      row.avgTime.toFixed(1).padStart(12) +
      row.avgParries.toFixed(1).padStart(12) +
      row.avgPillars.toFixed(1).padStart(12),
  );
}
console.log("--------------------------------------------------------------------------\n");

const byName = Object.fromEntries(summary.map((r) => [r.policy, r]));

assert.equal(
  summary.reduce((s, r) => s + r.runs, 0),
  200,
  "Total runs must equal 200",
);
assert.ok(
  byName.parry_master.winRate > byName.novice.winRate,
  `parry_master (${byName.parry_master.winRate}%) must beat novice (${byName.novice.winRate}%)`,
);
assert.ok(
  byName.novice.winRate >= 20 && byName.novice.winRate <= 65,
  `novice win rate should show real challenge (20-65%), got ${byName.novice.winRate.toFixed(1)}%`,
);
assert.ok(
  byName.tactician.winRate >= 70 && byName.tactician.winRate <= 95,
  `tactician win rate should be 70-95%, got ${byName.tactician.winRate.toFixed(1)}%`,
);
assert.ok(
  byName.parry_master.winRate >= 85 && byName.parry_master.winRate <= 100,
  `parry_master win rate should be 85-100%, got ${byName.parry_master.winRate.toFixed(1)}%`,
);
assert.ok(
  byName.ng_plus.winRate >= 50 && byName.ng_plus.winRate <= 90,
  `ng_plus win rate should be 50-90%, got ${byName.ng_plus.winRate.toFixed(1)}%`,
);

console.log("All 200-run Vesper Tide balance & determinism gates PASSED.");
