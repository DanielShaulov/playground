import * as THREE from "../vendor/three.module.min.js";

const JOINT_NAMES = [
  "root",
  "pelvis",
  "spine",
  "chest",
  "neck",
  "head",
  "shoulder_L",
  "shoulder_R",
  "upperArm_L",
  "upperArm_R",
  "forearm_L",
  "forearm_R",
  "hand_L",
  "hand_R",
  "thigh_L",
  "thigh_R",
  "shin_L",
  "shin_R",
  "foot_L",
  "foot_R",
  "weapon_socket",
  "shield_socket",
  "cape_pin_L",
  "cape_pin_C",
  "cape_pin_R",
  "torso",
  "hood_head",
  "arm_L",
  "arm_R",
  "robe_tier_1",
  "robe_tier_2",
  "robe_tier_3",
  "flail_staff",
  "flail_chain_1",
  "flail_chain_2",
  "flail_head",
];

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function indexNodes(group, nodes, rest) {
  group.traverse((obj) => {
    if (!obj.name) return;
    if (
      JOINT_NAMES.includes(obj.name) ||
      obj.name.startsWith("cape_pin_") ||
      obj.name.startsWith("flail_")
    ) {
      if (!nodes[obj.name]) {
        nodes[obj.name] = obj;
        rest[obj.name] = {
          pos: obj.position.clone(),
          rot: obj.rotation.clone(),
        };
      }
    }
  });
}

export function bindCharacterRig(group, type = "hero") {
  const nodes = {};
  const rest = {};
  const offsets = {};

  indexNodes(group, nodes, rest);
  for (const name of Object.keys(nodes)) {
    offsets[name] = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };
  }

  return {
    group,
    type,
    nodes,
    rest,
    offsets,
    walkPhase: 0,
    flailAngleX: 0,
    flailAngleZ: 0,
    flailVelX: 0,
    flailVelZ: 0,
    lastAction: "",
  };
}

export function rebindRigAttachments(rig) {
  if (!rig?.group) return rig;
  indexNodes(rig.group, rig.nodes, rig.rest);
  for (const name of Object.keys(rig.nodes)) {
    if (!rig.offsets[name]) {
      rig.offsets[name] = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };
    }
  }
  return rig;
}

function createTargetBag() {
  return Object.create(null);
}

function setTarget(targets, name, { px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0 }) {
  targets[name] = { px, py, pz, rx, ry, rz };
}

function applyTargets(rig, targets, lambda, dt) {
  const { nodes, rest, offsets } = rig;
  for (const name of Object.keys(nodes)) {
    const node = nodes[name];
    const r = rest[name];
    const cur = offsets[name];
    const tgt = targets[name];

    const tx = tgt ? tgt.px : 0;
    const ty = tgt ? tgt.py : 0;
    const tz = tgt ? tgt.pz : 0;
    const trx = tgt ? tgt.rx : 0;
    const try_ = tgt ? tgt.ry : 0;
    const trz = tgt ? tgt.rz : 0;

    cur.px = damp(cur.px, tx, lambda, dt);
    cur.py = damp(cur.py, ty, lambda, dt);
    cur.pz = damp(cur.pz, tz, lambda, dt);
    cur.rx = damp(cur.rx, trx, lambda, dt);
    cur.ry = damp(cur.ry, try_, lambda, dt);
    cur.rz = damp(cur.rz, trz, lambda, dt);

    node.position.set(r.pos.x + cur.px, r.pos.y + cur.py, r.pos.z + cur.pz);
    node.rotation.set(r.rot.x + cur.rx, r.rot.y + cur.ry, r.rot.z + cur.rz);
  }
}

function animateBipedWalk(targets, phase, speedRatio, heavy = false) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const strideAmp = (heavy ? 0.46 : 0.62) * speedRatio;
  const bob = Math.abs(c) * (heavy ? 0.08 : 0.055) * speedRatio;

  setTarget(targets, "pelvis", {
    py: bob - 0.03 * speedRatio,
    rx: -0.06 * speedRatio,
    ry: s * 0.12 * speedRatio,
    rz: c * 0.04 * speedRatio,
  });
  setTarget(targets, "spine", {
    rx: -0.14 * speedRatio,
    ry: -s * 0.14 * speedRatio,
  });
  setTarget(targets, "chest", {
    rx: -0.08 * speedRatio,
    ry: -s * 0.12 * speedRatio,
  });

  // Legs (+rx bends thigh forward -Z, -rx bends knee backward +Z)
  const kneeL = Math.max(0, -c) * 0.72 * speedRatio;
  const kneeR = Math.max(0, c) * 0.72 * speedRatio;
  setTarget(targets, "thigh_L", { rx: s * strideAmp });
  setTarget(targets, "shin_L", { rx: -kneeL - 0.08 * speedRatio });
  setTarget(targets, "foot_L", { rx: -s * 0.22 * speedRatio + kneeL * 0.35 });

  setTarget(targets, "thigh_R", { rx: -s * strideAmp });
  setTarget(targets, "shin_R", { rx: -kneeR - 0.08 * speedRatio });
  setTarget(targets, "foot_R", { rx: s * 0.22 * speedRatio + kneeR * 0.35 });

  // Arms swing opposite to legs
  setTarget(targets, "shoulder_L", { rx: -s * 0.48 * speedRatio + 0.18, rz: -0.12 });
  setTarget(targets, "forearm_L", { rx: 0.48 });

  setTarget(targets, "shoulder_R", { rx: s * 0.34 * speedRatio + 0.24, rz: 0.18, ry: 0.16 });
  setTarget(targets, "forearm_R", { rx: 0.56 });
}

function animateHero(rig, state, time, dt) {
  const targets = createTargetBag();
  const action = state?.action ?? "idle";
  const t = state?.actionTimer ?? 0;
  const dur = Math.max(0.1, state?.actionDuration ?? 0.38);
  const p = Math.max(0, Math.min(1, t / dur));
  const vx = state?.vx ?? 0;
  const vz = state?.vz ?? 0;
  const speed = Math.hypot(vx, vz);

  let lambda = 16;

  if (action === "defeat") {
    lambda = 7;
    setTarget(targets, "pelvis", { py: -0.68, rx: -0.35 });
    setTarget(targets, "spine", { rx: -0.45 });
    setTarget(targets, "chest", { rx: -0.35 });
    setTarget(targets, "head", { rx: -0.45 });
    setTarget(targets, "thigh_L", { rx: 1.05, rz: -0.18 });
    setTarget(targets, "shin_L", { rx: -1.85 });
    setTarget(targets, "thigh_R", { rx: 1.05, rz: 0.18 });
    setTarget(targets, "shin_R", { rx: -1.85 });
    setTarget(targets, "shoulder_L", { rx: 0.25, rz: -0.32 });
    setTarget(targets, "shoulder_R", { rx: 0.35, rz: 0.28 });
  } else if (action === "hurt") {
    lambda = 26;
    const rec = Math.sin(p * Math.PI);
    setTarget(targets, "spine", { rx: 0.28 * rec });
    setTarget(targets, "chest", { rx: 0.26 * rec, ry: -0.25 * rec });
    setTarget(targets, "head", { rx: 0.24 * rec });
    setTarget(targets, "shoulder_L", { rx: -0.35 * rec, rz: -0.42 * rec });
    setTarget(targets, "shoulder_R", { rx: -0.22 * rec, rz: 0.4 * rec });
  } else if (action === "dash") {
    lambda = 24;
    setTarget(targets, "pelvis", { py: -0.18, rx: -0.28 });
    setTarget(targets, "spine", { rx: -0.34, ry: -0.24 });
    setTarget(targets, "chest", { rx: -0.22, ry: -0.26 });
    setTarget(targets, "head", { rx: 0.36 });
    setTarget(targets, "thigh_L", { rx: 0.55 });
    setTarget(targets, "shin_L", { rx: -0.82 });
    setTarget(targets, "thigh_R", { rx: -0.58 });
    setTarget(targets, "shin_R", { rx: -0.36 });
    setTarget(targets, "shoulder_L", { rx: 0.72, rz: -0.28 });
    setTarget(targets, "forearm_L", { rx: 0.65 });
    setTarget(targets, "shoulder_R", { rx: -0.68, rz: 0.42, ry: -0.45 });
    setTarget(targets, "forearm_R", { rx: 0.35 });
  } else if (action === "parry" || (state?.parryFlashTimer ?? 0) > 0.08) {
    lambda = 30;
    setTarget(targets, "pelvis", { py: -0.08, ry: -0.22 });
    setTarget(targets, "spine", { rx: -0.08, ry: 0.32 });
    setTarget(targets, "chest", { rx: 0.1, ry: 0.35 });
    setTarget(targets, "thigh_L", { rx: 0.28, rz: -0.1 });
    setTarget(targets, "shin_L", { rx: -0.42 });
    setTarget(targets, "thigh_R", { rx: -0.22, rz: 0.1 });
    setTarget(targets, "shin_R", { rx: -0.25 });
    // Sword raised diagonally across chest/brow in crisp Storm-Parry guard flare
    setTarget(targets, "shoulder_R", { rx: 1.45, ry: 0.92, rz: 0.38 });
    setTarget(targets, "forearm_R", { rx: 0.95 });
    setTarget(targets, "hand_R", { rz: 0.45 });
    setTarget(targets, "shoulder_L", { rx: 0.78, ry: -0.35, rz: -0.45 });
    setTarget(targets, "forearm_L", { rx: 0.85 });
  } else if (action === "cleave") {
    lambda = 28;
    // Radiance Cleave: raise sword high (p<0.35) then unleash huge horizontal arc sweep
    if (p < 0.35) {
      const k = p / 0.35;
      setTarget(targets, "spine", { rx: 0.16 * k, ry: -0.58 * k });
      setTarget(targets, "chest", { rx: 0.2 * k, ry: -0.65 * k });
      setTarget(targets, "shoulder_R", { rx: 2.1 * k, rz: 0.65 * k, ry: -0.6 * k });
      setTarget(targets, "forearm_R", { rx: 0.45 * k });
      setTarget(targets, "shoulder_L", { rx: 1.3 * k, rz: -0.35 * k });
    } else {
      const s = Math.min(1, (p - 0.35) / 0.42);
      const ease = 1 - Math.pow(1 - s, 3);
      setTarget(targets, "pelvis", { py: -0.1, ry: 0.45 * ease });
      setTarget(targets, "spine", { rx: -0.28, ry: -0.55 + 1.45 * ease });
      setTarget(targets, "chest", { rx: -0.18, ry: -0.6 + 1.55 * ease });
      setTarget(targets, "shoulder_R", {
        rx: 1.35 - 0.45 * ease,
        ry: -0.8 + 2.2 * ease,
        rz: 1.1 - 0.8 * ease,
      });
      setTarget(targets, "forearm_R", { rx: 0.35 });
      setTarget(targets, "weapon_socket", { rx: 0.25 });
      setTarget(targets, "shoulder_L", { rx: 0.45, rz: -0.65 });
      setTarget(targets, "thigh_L", { rx: 0.44 });
      setTarget(targets, "shin_L", { rx: -0.62 });
      setTarget(targets, "thigh_R", { rx: -0.32 });
    }
  } else if (action === "flask") {
    lambda = 16;
    const sip = Math.sin(p * Math.PI);
    setTarget(targets, "head", { rx: 0.24 * sip });
    setTarget(targets, "shoulder_L", { rx: 1.45 * sip, ry: -0.45 * sip, rz: -0.2 });
    setTarget(targets, "forearm_L", { rx: 1.35 * sip });
    setTarget(targets, "shoulder_R", { rx: 0.15, rz: 0.24 });
  } else if (action === "attack") {
    lambda = 32;
    const step = state?.comboStep ?? 1;
    if (step === 1) {
      // Slash 1: Right-to-left diagonal heavy sweep
      if (p < 0.28) {
        const k = p / 0.28;
        setTarget(targets, "spine", { rx: 0.08 * k, ry: -0.52 * k });
        setTarget(targets, "chest", { ry: -0.58 * k });
        setTarget(targets, "shoulder_R", { rx: 1.65 * k, ry: -0.65 * k, rz: 0.72 * k });
        setTarget(targets, "forearm_R", { rx: 0.65 * k });
        setTarget(targets, "shoulder_L", { rx: 0.65 * k, rz: -0.25 });
      } else {
        const s = Math.min(1, (p - 0.28) / 0.36);
        const ease = 1 - Math.pow(1 - s, 3);
        setTarget(targets, "pelvis", { py: -0.08, ry: 0.25 * ease });
        setTarget(targets, "spine", { rx: -0.22, ry: -0.52 + 1.32 * ease });
        setTarget(targets, "chest", { rx: -0.14, ry: -0.58 + 1.42 * ease });
        setTarget(targets, "shoulder_R", {
          rx: 1.65 - 1.35 * ease,
          ry: -0.65 + 1.85 * ease,
          rz: 0.72 - 0.85 * ease,
        });
        setTarget(targets, "forearm_R", { rx: 0.55 - 0.25 * ease });
        setTarget(targets, "thigh_L", { rx: 0.36 });
        setTarget(targets, "shin_L", { rx: -0.48 });
        setTarget(targets, "thigh_R", { rx: -0.24 });
      }
    } else if (step === 2) {
      // Slash 2: Backhand left-to-right rising arc
      if (p < 0.26) {
        const k = p / 0.26;
        setTarget(targets, "spine", { rx: -0.12, ry: 0.68 * k });
        setTarget(targets, "chest", { ry: 0.72 * k });
        setTarget(targets, "shoulder_R", { rx: 0.65 * k, ry: 1.05 * k, rz: -0.2 * k });
        setTarget(targets, "forearm_R", { rx: 0.72 * k });
      } else {
        const s = Math.min(1, (p - 0.26) / 0.38);
        const ease = 1 - Math.pow(1 - s, 3);
        setTarget(targets, "pelvis", { py: -0.06, ry: -0.28 * ease });
        setTarget(targets, "spine", { rx: -0.15 + 0.2 * ease, ry: 0.68 - 1.48 * ease });
        setTarget(targets, "chest", { ry: 0.72 - 1.56 * ease });
        setTarget(targets, "shoulder_R", {
          rx: 0.65 + 0.88 * ease,
          ry: 1.05 - 1.92 * ease,
          rz: 0.92 * ease,
        });
        setTarget(targets, "forearm_R", { rx: 0.72 - 0.4 * ease });
        setTarget(targets, "thigh_R", { rx: 0.34 });
        setTarget(targets, "shin_R", { rx: -0.46 });
      }
    } else {
      // Slash 3: High overhead vertical breaker slam!
      if (p < 0.36) {
        const k = p / 0.36;
        setTarget(targets, "pelvis", { py: 0.06 * k });
        setTarget(targets, "spine", { rx: 0.26 * k });
        setTarget(targets, "chest", { rx: 0.22 * k });
        setTarget(targets, "shoulder_R", { rx: 2.38 * k, rz: 0.22 * k });
        setTarget(targets, "forearm_R", { rx: 0.45 * k });
        setTarget(targets, "shoulder_L", { rx: 1.95 * k, rz: -0.25 * k });
        setTarget(targets, "forearm_L", { rx: 0.55 * k });
      } else {
        const s = Math.min(1, (p - 0.36) / 0.32);
        const ease = 1 - Math.pow(1 - s, 3);
        setTarget(targets, "pelvis", { py: -0.16 * ease });
        setTarget(targets, "spine", { rx: 0.26 - 0.68 * ease });
        setTarget(targets, "chest", { rx: 0.22 - 0.5 * ease });
        setTarget(targets, "head", { rx: 0.25 * ease });
        setTarget(targets, "shoulder_R", { rx: 2.38 - 2.35 * ease, rz: 0.22 });
        setTarget(targets, "forearm_R", { rx: 0.45 - 0.2 * ease });
        setTarget(targets, "shoulder_L", { rx: 1.95 - 1.75 * ease, rz: -0.35 });
        setTarget(targets, "thigh_L", { rx: 0.54 * ease });
        setTarget(targets, "shin_L", { rx: -0.78 * ease });
        setTarget(targets, "thigh_R", { rx: -0.35 * ease });
        setTarget(targets, "shin_R", { rx: -0.4 * ease });
      }
    }
  } else if (action === "move" || speed > 0.35) {
    lambda = 18;
    const speedRatio = Math.min(1.25, speed / 6.2);
    rig.walkPhase += dt * (4.8 + speedRatio * 5.8);
    animateBipedWalk(targets, rig.walkPhase, speedRatio, false);
  } else {
    lambda = 10;
    const breath = Math.sin(time * 2.1);
    const readyBoost = state?.parryReady ? 0.32 : 0.0;
    setTarget(targets, "pelvis", { py: breath * 0.014 - 0.03 });
    setTarget(targets, "spine", { rx: -0.04 + breath * 0.015 });
    setTarget(targets, "chest", { rx: breath * 0.02, ry: -0.14 + readyBoost * 0.4 });
    setTarget(targets, "head", { rx: -0.02 - breath * 0.015, ry: 0.08 });
    setTarget(targets, "thigh_L", { rx: 0.14, rz: -0.05 });
    setTarget(targets, "shin_L", { rx: -0.18 });
    setTarget(targets, "thigh_R", { rx: -0.12, rz: 0.06 });
    setTarget(targets, "shin_R", { rx: -0.16 });
    // Knight holds greatsword ready at side-diagonal guard
    setTarget(targets, "shoulder_R", {
      rx: 0.36 + readyBoost * 0.72,
      ry: 0.16 + readyBoost * 0.5,
      rz: 0.24,
    });
    setTarget(targets, "forearm_R", { rx: 0.62 + readyBoost * 0.42 });
    setTarget(targets, "shoulder_L", { rx: 0.22 + readyBoost * 0.45, rz: -0.18 });
    setTarget(targets, "forearm_L", { rx: 0.45 });
  }

  applyTargets(rig, targets, lambda, dt);
}

function animateSentinelOrReaver(rig, state, time, dt) {
  const targets = createTargetBag();
  const ai = state?.aiState ?? "idle";
  const heavy = rig.type === "reaver";
  const timer = state?.stateTimer ?? 0;
  let lambda = 12;

  if (ai === "dead") {
    lambda = 8;
    setTarget(targets, "pelvis", { py: -0.82, rx: -1.15 });
    setTarget(targets, "spine", { rx: -0.35 });
    setTarget(targets, "shoulder_L", { rx: 0.85, rz: -0.6 });
    setTarget(targets, "shoulder_R", { rx: 0.72, rz: 0.65 });
  } else if (ai === "staggered") {
    lambda = 16;
    const wobble = Math.sin(time * 8.5) * 0.06;
    setTarget(targets, "pelvis", { py: -0.26, rx: -0.12 });
    setTarget(targets, "spine", { rx: -0.38, rz: wobble });
    setTarget(targets, "chest", { rx: -0.28, ry: wobble * 1.4 });
    setTarget(targets, "head", { rx: -0.42 });
    setTarget(targets, "thigh_L", { rx: 0.55, rz: -0.12 });
    setTarget(targets, "shin_L", { rx: -0.95 });
    setTarget(targets, "thigh_R", { rx: 0.48, rz: 0.12 });
    setTarget(targets, "shin_R", { rx: -0.88 });
    setTarget(targets, "shoulder_L", { rx: 0.25, rz: -0.45 });
    setTarget(targets, "shoulder_R", { rx: 0.18, rz: 0.48 });
  } else if (ai === "windup") {
    lambda = 20;
    const windMax = state?.windupDur ?? 0.68;
    const p = 1 - Math.max(0, Math.min(1, timer / windMax));
    const parryGlint = state?.inParryWindow ? 0.14 : 0;
    // Draw halberd / poleaxe high & back with ominous tension
    setTarget(targets, "pelvis", { py: -0.06, ry: -0.28 * p });
    setTarget(targets, "spine", { rx: 0.22 * p, ry: -0.38 * p });
    setTarget(targets, "chest", { rx: 0.18 * p, ry: -0.42 * p });
    setTarget(targets, "shoulder_R", { rx: (2.05 + parryGlint) * p, ry: -0.45 * p, rz: 0.58 * p });
    setTarget(targets, "forearm_R", { rx: 0.55 * p });
    setTarget(targets, "shoulder_L", { rx: 0.95 * p, ry: -0.5 * p, rz: -0.22 });
    setTarget(targets, "forearm_L", { rx: 0.9 * p });
    setTarget(targets, "thigh_L", { rx: 0.35 * p });
    setTarget(targets, "shin_L", { rx: -0.45 * p });
  } else if (ai === "recover") {
    lambda = 24;
    const recMax = state?.recoverDur ?? 0.95;
    const p = 1 - Math.max(0, Math.min(1, timer / recMax));
    const follow = Math.max(0, 1 - p * 1.6);
    setTarget(targets, "pelvis", { py: -0.14 * follow });
    setTarget(targets, "spine", { rx: -0.38 * follow, ry: 0.58 * follow });
    setTarget(targets, "chest", { rx: -0.26 * follow, ry: 0.52 * follow });
    setTarget(targets, "shoulder_R", { rx: -0.32 * follow, ry: 0.65 * follow, rz: 0.22 });
    setTarget(targets, "forearm_R", { rx: 0.42 });
    setTarget(targets, "shoulder_L", { rx: 0.62, rz: -0.24 });
    setTarget(targets, "forearm_L", { rx: 0.72 });
  } else if (ai === "chase") {
    lambda = 14;
    rig.walkPhase += dt * (heavy ? 5.6 : 6.6);
    animateBipedWalk(targets, rig.walkPhase, 0.92, heavy);
    if (rig.type === "sentinel") {
      // Hold shield raised in front guard while advancing
      setTarget(targets, "shoulder_L", { rx: 0.85, ry: -0.45, rz: -0.22 });
      setTarget(targets, "forearm_L", { rx: 0.82 });
    }
  } else {
    lambda = 8;
    const sway = Math.sin(time * 1.8);
    setTarget(targets, "pelvis", { py: sway * 0.015 });
    setTarget(targets, "chest", { rx: sway * 0.025 });
    setTarget(targets, "shoulder_R", { rx: 0.32, rz: 0.18 });
    setTarget(targets, "forearm_R", { rx: 0.58 });
    setTarget(targets, "shoulder_L", { rx: 0.55, rz: -0.18 });
    setTarget(targets, "forearm_L", { rx: 0.72 });
  }

  applyTargets(rig, targets, lambda, dt);
}

function animateWraith(rig, state, time, dt) {
  const targets = createTargetBag();
  const ai = state?.aiState ?? "idle";
  const timer = state?.stateTimer ?? 0;
  let lambda = 12;

  const floatBob = Math.sin(time * 2.6) * 0.14 + Math.cos(time * 1.4) * 0.05;
  const swayX = Math.sin(time * 2.1) * 0.08;
  const swayZ = Math.cos(time * 1.7) * 0.09;

  if (ai === "dead") {
    lambda = 6;
    setTarget(targets, "torso", { py: -0.9, rx: -0.65 });
    setTarget(targets, "robe_tier_1", { py: -0.8, rx: 0.35 });
    setTarget(targets, "robe_tier_2", { rx: 0.35 });
  } else if (ai === "staggered") {
    lambda = 16;
    const trem = Math.sin(time * 14) * 0.09;
    setTarget(targets, "torso", { py: -0.22, rx: -0.35, rz: trem });
    setTarget(targets, "hood_head", { rx: -0.4 });
    setTarget(targets, "arm_L", { rx: 0.25, rz: -0.55 });
    setTarget(targets, "arm_R", { rx: 0.25, rz: 0.55 });
    setTarget(targets, "robe_tier_1", { py: -0.18, rz: trem });
    setTarget(targets, "robe_tier_2", { rz: -trem });
  } else if (ai === "windup") {
    lambda = 18;
    const p = 1 - Math.max(0, Math.min(1, timer / (state?.windupDur ?? 0.78)));
    setTarget(targets, "torso", { py: floatBob + 0.16 * p, rx: 0.18 * p });
    setTarget(targets, "hood_head", { rx: 0.15 * p });
    setTarget(targets, "arm_R", { rx: 1.45 * p, rz: 0.32 * p });
    setTarget(targets, "hand_R", { rx: -0.45 * p });
    setTarget(targets, "arm_L", { rx: 1.25 * p, rz: -0.42 * p });
    setTarget(targets, "weapon_socket", { rx: Math.sin(time * 12) * 0.24 });
    setTarget(targets, "robe_tier_1", { py: floatBob + 0.12 * p, rx: 0.14 });
    setTarget(targets, "robe_tier_2", { rx: swayX * 1.4 + 0.12, rz: swayZ * 1.4 });
    setTarget(targets, "robe_tier_3", {
      rx: Math.sin(time * 3.1 - 0.8) * 0.14,
      rz: Math.cos(time * 2.5 - 0.8) * 0.16,
    });
  } else {
    const moveLean = ai === "chase" ? -0.18 : 0.0;
    setTarget(targets, "torso", { py: floatBob, rx: moveLean + swayX * 0.3, rz: swayZ * 0.4 });
    setTarget(targets, "hood_head", { rx: -moveLean * 0.6 + Math.sin(time * 1.5) * 0.06 });
    setTarget(targets, "arm_L", { rx: 0.35 + swayX * 0.8, rz: -0.25 });
    setTarget(targets, "arm_R", { rx: 0.65 - swayX * 0.6, rz: 0.22 });
    setTarget(targets, "weapon_socket", {
      rx: Math.sin(time * 2.4) * 0.14,
      rz: Math.cos(time * 2.0) * 0.12,
    });
    // Cascading phase-delayed swaying robe tiers
    setTarget(targets, "robe_tier_1", {
      py: floatBob,
      rx: -moveLean * 0.7 + Math.sin(time * 2.2) * 0.07,
      rz: Math.cos(time * 1.9) * 0.08,
    });
    setTarget(targets, "robe_tier_2", {
      rx: -moveLean * 0.6 + Math.sin(time * 2.2 - 0.65) * 0.11,
      rz: Math.cos(time * 1.9 - 0.65) * 0.12,
    });
    setTarget(targets, "robe_tier_3", {
      rx: -moveLean * 0.5 + Math.sin(time * 2.2 - 1.3) * 0.16,
      rz: Math.cos(time * 1.9 - 1.3) * 0.17,
    });
  }

  applyTargets(rig, targets, lambda, dt);
}

function animateOdran(rig, state, time, dt) {
  const targets = createTargetBag();
  const ai = state?.aiState ?? "idle";
  const timer = state?.stateTimer ?? 0;
  let lambda = 12;

  let flailSwingTargetX = Math.sin(time * 2.1) * 0.12;
  let flailSwingTargetZ = Math.cos(time * 1.7) * 0.1;

  if (ai === "dead") {
    lambda = 6;
    setTarget(targets, "pelvis", { py: -1.45, rx: -1.25 });
    setTarget(targets, "spine", { rx: -0.45 });
    setTarget(targets, "head", { rx: -0.5 });
    setTarget(targets, "shoulder_L", { rx: 0.75, rz: -0.65 });
    setTarget(targets, "shoulder_R", { rx: 0.85, rz: 0.65 });
  } else if (ai === "staggered") {
    // Dramatic staggered kneel! Clear punish/riposte pose
    lambda = 14;
    const gasp = Math.sin(time * 5.2) * 0.05;
    setTarget(targets, "pelvis", { py: -0.88, rx: -0.15 });
    setTarget(targets, "spine", { rx: -0.48 + gasp });
    setTarget(targets, "chest", { rx: -0.32 + gasp });
    setTarget(targets, "head", { rx: -0.45 });
    setTarget(targets, "thigh_L", { rx: 1.15, rz: -0.16 });
    setTarget(targets, "shin_L", { rx: -1.95 });
    setTarget(targets, "thigh_R", { rx: 0.92, rz: 0.16 });
    setTarget(targets, "shin_R", { rx: -1.65 });
    setTarget(targets, "shoulder_L", { rx: 0.25, rz: -0.38 });
    setTarget(targets, "shoulder_R", { rx: 0.22, rz: 0.35 });
    setTarget(targets, "forearm_R", { rx: 0.25 });
    flailSwingTargetX = -0.35;
  } else if (ai === "windup") {
    // Sweeping flail windup
    lambda = 18;
    const p = 1 - Math.max(0, Math.min(1, timer / (state?.windupDur ?? 0.82)));
    const parryFlare = state?.inParryWindow ? 0.16 : 0;
    setTarget(targets, "pelvis", { py: -0.12, ry: -0.42 * p });
    setTarget(targets, "spine", { rx: 0.16 * p, ry: -0.48 * p });
    setTarget(targets, "chest", { rx: 0.14 * p, ry: -0.52 * p });
    setTarget(targets, "shoulder_R", { rx: (1.75 + parryFlare) * p, ry: -0.75 * p, rz: 0.85 * p });
    setTarget(targets, "forearm_R", { rx: 0.45 * p });
    setTarget(targets, "shoulder_L", { rx: 0.72 * p, rz: -0.42 * p });
    flailSwingTargetX = -0.65 * p;
    flailSwingTargetZ = -0.55 * p;
  } else if (ai === "slam_windup" || ai === "ring_windup") {
    // Colossal two-handed / overhead smash windup
    lambda = 16;
    const p = 1 - Math.max(0, Math.min(1, timer / 0.86));
    setTarget(targets, "pelvis", { py: -0.08 + 0.14 * p });
    setTarget(targets, "spine", { rx: 0.28 * p });
    setTarget(targets, "chest", { rx: 0.24 * p });
    setTarget(targets, "head", { rx: 0.18 * p });
    setTarget(targets, "shoulder_R", { rx: 2.25 * p, rz: 0.28 * p });
    setTarget(targets, "forearm_R", { rx: 0.38 * p });
    setTarget(targets, "shoulder_L", { rx: 1.95 * p, rz: -0.35 * p });
    setTarget(targets, "forearm_L", { rx: 0.48 * p });
    flailSwingTargetX = -0.82 * p;
  } else if (ai === "lightning_windup") {
    // Cathedral Bell Roar summoning lightning
    lambda = 16;
    const p = Math.sin(Math.min(1, 1 - timer / 0.62) * Math.PI);
    setTarget(targets, "pelvis", { py: 0.08 * p });
    setTarget(targets, "spine", { rx: 0.26 * p });
    setTarget(targets, "chest", { rx: 0.34 * p });
    setTarget(targets, "head", { rx: 0.44 * p });
    setTarget(targets, "shoulder_L", { rx: 0.45 * p, rz: -0.85 * p });
    setTarget(targets, "shoulder_R", { rx: 1.45 * p, rz: 0.85 * p });
    flailSwingTargetZ = 0.65 * p;
  } else if (ai === "charge_telegraph") {
    // Low bull-rush crouch telegraph
    lambda = 18;
    const p = 1 - Math.max(0, Math.min(1, timer / 0.92));
    setTarget(targets, "pelvis", { py: -0.34 * p, rx: -0.18 * p });
    setTarget(targets, "spine", { rx: -0.38 * p });
    setTarget(targets, "chest", { rx: -0.26 * p });
    setTarget(targets, "head", { rx: 0.42 * p });
    setTarget(targets, "thigh_L", { rx: 0.65 * p });
    setTarget(targets, "shin_L", { rx: -0.95 * p });
    setTarget(targets, "thigh_R", { rx: -0.45 * p });
    setTarget(targets, "shin_R", { rx: -0.45 * p });
    setTarget(targets, "shoulder_R", { rx: -0.42 * p, rz: 0.55 * p, ry: -0.4 * p });
    setTarget(targets, "shoulder_L", { rx: 0.95 * p, rz: -0.25 * p });
    flailSwingTargetX = -0.45;
  } else if (ai === "charge") {
    // Thunderous bull-rush charge!
    lambda = 24;
    rig.walkPhase += dt * 14.5;
    animateBipedWalk(targets, rig.walkPhase, 1.35, true);
    setTarget(targets, "pelvis", { py: -0.24, rx: -0.24 });
    setTarget(targets, "spine", { rx: -0.48 });
    setTarget(targets, "chest", { rx: -0.28 });
    setTarget(targets, "head", { rx: 0.52 });
    setTarget(targets, "shoulder_L", { rx: 1.05, rz: -0.25 });
    setTarget(targets, "shoulder_R", { rx: -0.35, rz: 0.65, ry: -0.5 });
    flailSwingTargetX = -0.95;
    flailSwingTargetZ = Math.sin(rig.walkPhase) * 0.35;
  } else if (ai === "recover") {
    lambda = 20;
    const p = 1 - Math.max(0, Math.min(1, timer / (state?.recoverDur ?? 1.05)));
    const follow = Math.max(0, 1 - p * 1.5);
    setTarget(targets, "pelvis", { py: -0.18 * follow });
    setTarget(targets, "spine", { rx: -0.42 * follow, ry: 0.62 * follow });
    setTarget(targets, "chest", { rx: -0.28 * follow, ry: 0.58 * follow });
    setTarget(targets, "shoulder_R", { rx: -0.15 * follow, ry: 0.72 * follow, rz: 0.32 });
    flailSwingTargetX = 0.62 * follow;
    flailSwingTargetZ = 0.55 * follow;
  } else if (ai === "chase") {
    lambda = 12;
    rig.walkPhase += dt * 4.8;
    animateBipedWalk(targets, rig.walkPhase, 0.92, true);
    setTarget(targets, "shoulder_R", { rx: 0.38, rz: 0.28, ry: 0.14 });
    flailSwingTargetX = Math.sin(rig.walkPhase) * 0.26;
    flailSwingTargetZ = Math.cos(rig.walkPhase) * 0.18;
  } else {
    lambda = 8;
    const breath = Math.sin(time * 1.5);
    setTarget(targets, "pelvis", { py: breath * 0.03 });
    setTarget(targets, "chest", { rx: breath * 0.03 });
    setTarget(targets, "shoulder_R", { rx: 0.35, rz: 0.26 });
    setTarget(targets, "forearm_R", { rx: 0.48 });
  }

  // Spring-damped secondary chain physics for hierarchical Sanctuary Censer-Flail
  const kSpring = 28.0;
  const kDamp = 6.5;
  rig.flailVelX += ((flailSwingTargetX - rig.flailAngleX) * kSpring - rig.flailVelX * kDamp) * dt;
  rig.flailVelZ += ((flailSwingTargetZ - rig.flailAngleZ) * kSpring - rig.flailVelZ * kDamp) * dt;
  rig.flailAngleX = THREE.MathUtils.clamp(rig.flailAngleX + rig.flailVelX * dt, -1.35, 1.35);
  rig.flailAngleZ = THREE.MathUtils.clamp(rig.flailAngleZ + rig.flailVelZ * dt, -1.2, 1.2);

  setTarget(targets, "flail_chain_1", { rx: rig.flailAngleX * 0.55, rz: rig.flailAngleZ * 0.55 });
  setTarget(targets, "flail_chain_2", { rx: rig.flailAngleX * 0.72, rz: rig.flailAngleZ * 0.72 });
  setTarget(targets, "flail_head", { rx: rig.flailAngleX * 0.42, rz: rig.flailAngleZ * 0.42 });

  applyTargets(rig, targets, lambda, dt);
}

export function updateCharacterRig(rig, state, time = 0, dt = 0.016) {
  if (!rig) return;
  const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);

  // Lazy-detect attached weapons/chains added after bindCharacterRig
  if (
    rig.type === "odran" &&
    !rig.nodes.flail_chain_1 &&
    rig.nodes.weapon_socket?.children?.length
  ) {
    rebindRigAttachments(rig);
  }

  if (rig.type === "hero") {
    animateHero(rig, state, time, safeDt);
  } else if (rig.type === "wraith") {
    animateWraith(rig, state, time, safeDt);
  } else if (rig.type === "odran") {
    animateOdran(rig, state, time, safeDt);
  } else {
    animateSentinelOrReaver(rig, state, time, safeDt);
  }
}

export function getCapePins(rig) {
  if (!rig?.nodes) return null;
  const { cape_pin_L, cape_pin_C, cape_pin_R } = rig.nodes;
  if (!cape_pin_L || !cape_pin_C || !cape_pin_R) return null;

  rig.group?.updateWorldMatrix?.(true, true);
  const L = new THREE.Vector3();
  const C = new THREE.Vector3();
  const R = new THREE.Vector3();
  cape_pin_L.getWorldPosition(L);
  cape_pin_C.getWorldPosition(C);
  cape_pin_R.getWorldPosition(R);
  return { L, C, R };
}

export function getBladeSegment(rig, worldPosOut = null) {
  const out = worldPosOut || {
    hilt: new THREE.Vector3(),
    tip: new THREE.Vector3(),
  };
  if (!rig?.nodes?.weapon_socket) return out;

  const ws = rig.nodes.weapon_socket;
  ws.updateWorldMatrix(true, false);

  // In hero_greatsword.glb: grip is (0,0,0), crossguard at +Y=0.14, blade tip at +Y=1.42
  out.hilt.set(0, 0.14, 0).applyMatrix4(ws.matrixWorld);
  out.tip.set(0, 1.42, 0).applyMatrix4(ws.matrixWorld);
  return out;
}
