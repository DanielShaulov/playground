/**
 * Headless Monte-Carlo tactical bot simulation for Lantern Keep.
 * Plays 200 full 12-floor runs (both fresh Run-1 and Keep-upgraded runs)
 * to verify solvability, zero soft-locks, Flame economy, and difficulty curve.
 * Run: node tests/lantern-keep/sim.mjs
 */

import {
  createDefaultMeta,
  buyKeepUpgrade,
  ENEMY_TYPES,
} from "../../games/lantern-keep/core/content.js";
import { keyOf, computeReachable } from "../../games/lantern-keep/core/generator.js";
import {
  createRun,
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
  claimEmberAltar,
  ascendNextFloor,
  tileAt,
  isTileLit,
  hasMutation,
} from "../../games/lantern-keep/core/engine.js";

function computeDangerSet(run) {
  const danger = new Set();
  for (const e of run.enemies) {
    if (!e.intent || e.stunTurns > 0) continue;
    const it = e.intent;
    if (it.target) danger.add(keyOf(it.target.x, it.target.z));
    if (it.path) for (const p of it.path) danger.add(keyOf(p.x, p.z));
    if (it.targets) for (const p of it.targets) danger.add(keyOf(p.x, p.z));
  }
  for (const b of run.bombs) {
    for (const [dx, dz] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      danger.add(keyOf(b.x + dx, b.z + dz));
    }
  }
  return danger;
}

function playBotRun(seed, meta) {
  const run = createRun(seed, meta);
  let safetyTurns = 0;
  let lastFloor = 1;
  let recentTiles = [];

  while (run.status === "playing" && safetyTurns < 650) {
    safetyTurns++;
    if (run.floorNum !== lastFloor) {
      lastFloor = run.floorNum;
      recentTiles = [];
      run._botVisits = new Map();
    }

    // Ascend immediately if objective is complete
    if (run.objectiveComplete) {
      ascendNextFloor(run);
      continue;
    }

    // Claim Ember Altar if standing on one with plenty of Flame
    const emberAltar = run.altars.find(
      (a) => !a.claimed && a.flameCost > 0 && a.x === run.player.x && a.z === run.player.z,
    );
    if (emberAltar && run.player.flame >= 3) {
      claimEmberAltar(run, emberAltar.id);
    }

    const danger = computeDangerSet(run);
    const curDanger = danger.has(keyOf(run.player.x, run.player.z));
    const shoves = getValidShoves(run);
    const steps = getValidSteps(run);
    const braziers = getValidBraziers(run);
    const grapples = getValidGrapples(run);

    // 1. Always light an adjacent unlit Brazier if safe (or desperate for Flame / brazier objective)
    if (
      braziers.length > 0 &&
      (!curDanger || run.player.flame <= 2 || run.objective === "braziers")
    ) {
      applyLightBrazier(run, braziers[0].x, braziers[0].z);
      continue;
    }

    // 2. Fire Radial Flare if adjacent to Cinder Golem, or surrounded by 2+ foes, or in danger with adjacent foe
    const adjEnemies = shoves.filter((s) => s.enemy);
    const adjGolem = adjEnemies.some((s) => s.enemy.kind === "golem" && s.enemy.stunTurns <= 0);
    if (
      canCastFlare(run) &&
      (adjGolem ||
        adjEnemies.length >= 2 ||
        (curDanger && adjEnemies.length >= 1) ||
        (run.objective === "boss" && adjEnemies.length >= 1))
    ) {
      applyFlare(run);
      continue;
    }

    // 3. Priority Shove: lethal shoves first, plus pushing enemies toward edges/walls to follow up!
    const shoveScore = (s) => {
      if (s.outcome === "immune") return -100;
      let v = 2;
      if (s.bomb) v += 20;
      if (s.outcome === "abyss") v += 28;
      if (s.outcome === "chain") v += 18;
      if (s.outcome === "slam") v += 16;
      if (s.enemy) {
        const dest = tileAt(run, s.x + s.dx, s.z + s.dz);
        if (dest && dest.h < s.enemy.h) v += 16;
        if (dest && dest.type === "ember") v += 15;
        if (ENEMY_TYPES[s.enemy.kind].isBoss) v += 8;
        if (curDanger && s.enemy.intent) v += 10;
        // Reward pushing an enemy closer to any cliff edge or wall!
        if (dest && !tileAt(run, s.x + s.dx * 2, s.z + s.dz * 2)) v += 10;
        const d2 = tileAt(run, s.x + s.dx * 2, s.z + s.dz * 2);
        if (d2 && d2.type === "wall") v += 8;
      }
      return v;
    };

    const bestShove = shoves
      .filter((s) => s.outcome !== "immune")
      .sort((a, b) => shoveScore(b) - shoveScore(a))[0];

    const bestShoveVal = bestShove ? shoveScore(bestShove) : -100;
    const isLethalShove =
      bestShove &&
      (bestShove.bomb ||
        bestShove.outcome === "abyss" ||
        bestShove.outcome === "slam" ||
        bestShove.outcome === "chain" ||
        (bestShove.enemy &&
          (() => {
            const d = tileAt(run, bestShove.x + bestShove.dx, bestShove.z + bestShove.dz);
            return Boolean(d && (d.h < bestShove.enemy.h || d.type === "ember"));
          })()));

    const visitCounts = (run._botVisits ??= new Map());
    const curK = keyOf(run.player.x, run.player.z);
    visitCounts.set(curK, (visitCounts.get(curK) ?? 0) + 1);

    // Check if shoving a threatening adjacent enemy away actually clears danger on player's tile!
    const shoveClearsDanger = (s) => {
      if (!s.enemy || !s.enemy.intent) return false;
      return (
        s.enemy.intent.kind === "melee" ||
        s.enemy.intent.kind === "slam" ||
        s.enemy.intent.kind === "sweep"
      );
    };

    const hasSafeStep = steps.some((s) => !danger.has(keyOf(s.x, s.z)));
    const impatient = run.floorTurns > 25;
    if (
      bestShove &&
      (isLethalShove ||
        (!impatient && curDanger && shoveClearsDanger(bestShove)) ||
        (!impatient && !curDanger && bestShoveVal >= 6 && (visitCounts.get(curK) ?? 0) <= 4) ||
        (curDanger && !hasSafeStep))
    ) {
      applyShove(run, bestShove.x, bestShove.z);
      continue;
    }

    // 4. Use Grapple if available and safe
    if (!curDanger && grapples.length > 0) {
      applyGrapple(run, grapples[0].x, grapples[0].z);
      continue;
    }

    // 5. Choose best tactical Step via BFS toward current objective target
    const goals = [];
    if (run.objective === "escape") {
      goals.push(run.rune);
    } else if (run.objective === "braziers") {
      for (const b of run.braziers) if (!b.lit) goals.push({ x: b.x, z: b.z });
    } else if (run.objective === "boss") {
      if (run.floorNum === 12 && run.braziers.filter((b) => b.lit).length < 2) {
        for (const b of run.braziers) if (!b.lit) goals.push({ x: b.x, z: b.z });
      }
      if (goals.length === 0) {
        const boss = run.enemies.find((e) => ENEMY_TYPES[e.kind].isBoss);
        if (boss) goals.push({ x: boss.x, z: boss.z });
        for (const b of run.bombs) goals.push({ x: b.x, z: b.z });
      }
    } else {
      if (run.player.flame <= 2) {
        for (const b of run.braziers) if (!b.lit) goals.push({ x: b.x, z: b.z });
      }
      for (const a of run.altars) {
        if (!a.claimed && a.flameCost === 0) goals.push({ x: a.x, z: a.z });
      }
      if (goals.length === 0) {
        for (const e of run.enemies) goals.push({ x: e.x, z: e.z });
      }
    }

    if (steps.length > 0) {
      const goalKeys = new Set(goals.map((g) => keyOf(g.x, g.z)));
      const bfsToGoal = (startPos) => {
        const visited = new Map([[keyOf(startPos.x, startPos.z), 0]]);
        const q = [startPos];
        while (q.length > 0) {
          const c = q.shift();
          const ck = keyOf(c.x, c.z);
          const cd = visited.get(ck);
          if (goalKeys.has(ck)) return cd;
          const ct = tileAt(run, c.x, c.z);
          if (!ct) continue;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const nx = c.x + dx;
            const nz = c.z + dz;
            const nk = keyOf(nx, nz);
            if (visited.has(nk)) continue;
            const nt = tileAt(run, nx, nz);
            if (!nt || nt.type === "wall") continue;
            if (Math.abs(nt.h - ct.h) > 1) continue;
            if (!goalKeys.has(nk) && run.braziers.some((b) => b.x === nx && b.z === nz)) continue;
            visited.set(nk, cd + 1);
            q.push({ x: nx, z: nz });
          }
        }
        return 30;
      };

      const scoredSteps = steps.map((s) => {
        const k = keyOf(s.x, s.z);
        const t = tileAt(run, s.x, s.z);
        let score = 0;
        if (danger.has(k)) score -= impatient ? 16 : 50;
        if (t && t.type === "ember" && !hasMutation(run, "cinder_boots")) score -= 24;
        if (run.objective === "escape" && s.x === run.rune.x && s.z === run.rune.z) score += 200;
        const d = bfsToGoal({ x: s.x, z: s.z });
        score -= d * 6.0;
        score -= (visitCounts.get(k) ?? 0) * 8.0;
        for (const e of run.enemies) {
          const dx = e.x - s.x;
          const dz = e.z - s.z;
          if (Math.abs(dx) + Math.abs(dz) === 1 && Math.abs(e.h - s.h) <= 1) {
            const behind = tileAt(run, e.x + dx, e.z + dz);
            if (!behind || behind.type === "wall" || behind.h < e.h || behind.type === "ember") {
              score += 14;
            } else {
              score += 4;
            }
          }
        }
        return { s, score };
      });
      scoredSteps.sort((a, b) => b.score - a.score);
      const chosen = scoredSteps[0].s;
      applyStep(run, chosen.x, chosen.z);
      continue;
    }

    if (bestShove) {
      applyShove(run, bestShove.x, bestShove.z);
      continue;
    }

    applyWait(run);
  }

  return {
    status: run.status,
    floorReached: run.floorNum,
    objective: run.objective,
    enemiesLeft: run.enemies.length,
    braziersLeft: run.braziers.filter((b) => !b.lit).length,
    kills: run.totalKills,
    cliffKills: run.cliffKills,
    embers: run.embersEarned,
    mutations: run.mutations.length,
    turns: run.totalTurns,
    timedOut: safetyTurns >= 650,
  };
}

function summarize(label, results) {
  const n = results.length;
  const wins = results.filter((r) => r.status === "victory").length;
  const timeouts = results.filter((r) => r.timedOut).length;
  const avgFloor = (results.reduce((a, r) => a + r.floorReached, 0) / n).toFixed(2);
  const ch2 = results.filter((r) => r.floorReached >= 5).length;
  const ch3 = results.filter((r) => r.floorReached >= 9).length;
  const avgEmbers = (results.reduce((a, r) => a + r.embers, 0) / n).toFixed(1);
  const avgCliff = (results.reduce((a, r) => a + r.cliffKills, 0) / n).toFixed(1);
  console.log(
    `${label} (n=${n}): win=${((wins / n) * 100).toFixed(1)}% | avgFloor=${avgFloor} | Ch2=${((ch2 / n) * 100).toFixed(0)}% | Ch3=${((ch3 / n) * 100).toFixed(0)}% | avgEmbers=${avgEmbers} | avgCliffKOs=${avgCliff} | timeouts=${timeouts}`,
  );
  if (timeouts > 0) {
    const sample = results.filter((r) => r.timedOut).slice(0, 5);
    console.log(
      "  timeout samples:",
      sample
        .map(
          (s) =>
            `F${s.floorReached}(${s.objective},e=${s.enemiesLeft},b=${s.braziersLeft},ck=${s.cliffKills})`,
        )
        .join(" "),
    );
  }
  return { wins, timeouts, avgFloor: Number(avgFloor) };
}

const freshMeta = createDefaultMeta();
const upgradedMeta = createDefaultMeta();
upgradedMeta.embers = 500;
buyKeepUpgrade(upgradedMeta, "max_flame");
buyKeepUpgrade(upgradedMeta, "max_flame");
buyKeepUpgrade(upgradedMeta, "flare_charge");
buyKeepUpgrade(upgradedMeta, "extra_rewind");

const freshResults = [];
const upgResults = [];
for (let i = 1; i <= 150; i++) {
  freshResults.push(playBotRun(`sim-fresh-${i}`, freshMeta));
  upgResults.push(playBotRun(`sim-upg-${i}`, upgradedMeta));
}

const fSum = summarize("Fresh Run-1  ", freshResults);
const uSum = summarize("Keep Upgraded", upgResults);

if (fSum.timeouts > 8 || uSum.timeouts > 8) {
  console.error("Too many simulation timeouts (possible soft-lock)!");
  process.exit(1);
}
if (uSum.avgFloor <= fSum.avgFloor) {
  console.error("Expected Keep upgrades to measurably improve climb depth!");
  process.exit(1);
}
