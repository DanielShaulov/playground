import * as THREE from "../vendor/three.module.min.js";

// Stride speeds synced verbatim with tools/blender/lib/rigging.py RIG_METRICS
const STRIDE_METRICS = {
  hero: { walkSpeed: 1.4171, runSpeed: 3.328, walkRunCutoff: 2.35 },
  odran: { walkSpeed: 1.8 },
  sentinel: { walkSpeed: 1.24 },
  reaver: { walkSpeed: 1.2444 },
  wraith: { walkSpeed: 2.2 },
};

const ONESHOT_DURATIONS = new Set([
  "attack_1",
  "attack_2",
  "attack_3",
  "cleave",
  "parry",
  "dash",
  "hurt",
  "death",
  "windup",
  "attack",
  "stagger",
  "flail_slam",
  "bell_charge",
  "ring_cast",
  "kneel_stagger",
  "cast",
]);

const CLAMP_END_CLIPS = new Set(["death", "kneel_stagger"]);

function normalizeClipKey(rawName = "") {
  const clean = String(rawName).trim();
  const pipe = clean.lastIndexOf("|");
  const stripped = pipe >= 0 ? clean.slice(pipe + 1) : clean;
  return stripped.replace(/\.\d+$/, "").toLowerCase();
}

export function bindCharacterRig(group, type = "hero", clips = []) {
  const mixer = new THREE.AnimationMixer(group);
  const bones = Object.create(null);
  let runeMat = null;

  group.traverse((obj) => {
    if (obj.isBone && obj.name) {
      bones[obj.name] = obj;
    }
    if (obj.isMesh && obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m?.name === "sword_rune") runeMat = m;
      }
    }
  });

  const nodes = {
    pelvis: bones.pelvis || group,
    spine: bones.spine_01 || null,
    chest: bones.chest || null,
    head: bones.head || null,
    shoulder_R: bones.upper_arm_R || null,
    shoulder_L: bones.upper_arm_L || null,
    hand_R: bones.hand_R || null,
    hand_L: bones.hand_L || null,
    weapon_socket: bones.weapon_R || bones.hand_R || group,
    shield_socket: bones.shield_L || bones.forearm_L || group,
    cape_pin_L: bones.cape_L || bones.chest || group,
    cape_pin_C: bones.cape_C || bones.chest || group,
    cape_pin_R: bones.cape_R || bones.chest || group,
    blade_hilt: null,
    blade_tip: null,
    runeMat,
  };

  const actions = Object.create(null);
  for (const clip of clips || []) {
    const key = normalizeClipKey(clip.name);
    const act = mixer.clipAction(clip);
    if (ONESHOT_DURATIONS.has(key)) {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = CLAMP_END_CLIPS.has(key);
    } else {
      act.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions[key] = act;
  }

  // Start continuous locomotion channels in parallel so blending is completely seamless
  const locoKeys =
    type === "wraith"
      ? ["idle", "float_move"]
      : type === "hero"
        ? ["idle", "walk", "run"]
        : ["idle", "walk"];
  for (const lk of locoKeys) {
    if (actions[lk]) {
      actions[lk].enabled = true;
      actions[lk].setEffectiveWeight(lk === "idle" ? 1.0 : 0.0);
      actions[lk].play();
    }
  }

  return {
    group,
    type,
    mixer,
    bones,
    nodes,
    actions,
    activeOneShot: null,
    activeOneShotKey: "",
    activeAttackToken: -1,
    activeComboStep: 0,
    prevStateTag: "",
    locoWeights: { idle: 1, walk: 0, run: 0 },
    lastBladeTip: new THREE.Vector3(),
    lastBladeHilt: new THREE.Vector3(),
  };
}

export function rebindRigAttachments(rig) {
  if (!rig?.group) return;
  let bladeHilt = null;
  let bladeTip = null;
  let runeMat = null;

  rig.group.traverse((obj) => {
    const n = (obj.name || "").toLowerCase();
    if (n.includes("blade_hilt")) bladeHilt = obj;
    if (n.includes("blade_tip")) bladeTip = obj;
    if (obj.isMesh && obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m?.name === "sword_rune") runeMat = m;
      }
    }
  });

  rig.nodes.blade_hilt = bladeHilt;
  rig.nodes.blade_tip = bladeTip;
  if (runeMat) rig.nodes.runeMat = runeMat;
}

function triggerOneShot(rig, key, fadeIn = 0.08, timeScale = 1.0, forceRestart = false) {
  const act = rig.actions[key];
  if (!act) return false;
  if (rig.activeOneShotKey === key && !forceRestart && act.isRunning()) {
    act.setEffectiveTimeScale(timeScale);
    return true;
  }
  const prev = rig.activeOneShot;
  act.reset();
  act.enabled = true;
  act.setEffectiveWeight(1.0);
  act.setEffectiveTimeScale(timeScale);
  act.play();

  if (prev && prev !== act) {
    prev.fadeOut(fadeIn);
    act.fadeIn(fadeIn);
  } else {
    act.fadeIn(fadeIn);
  }
  rig.activeOneShot = act;
  rig.activeOneShotKey = key;
  return true;
}

function releaseOneShot(rig, fadeOut = 0.14) {
  if (rig.activeOneShot) {
    rig.activeOneShot.fadeOut(fadeOut);
    rig.activeOneShot = null;
    rig.activeOneShotKey = "";
  }
}

export function updateCharacterRig(rig, state, time = 0, dt = 0.016) {
  if (!rig?.mixer) return;
  const safeDt = Math.max(0, Math.min(0.05, dt || 0));

  const speed = Math.hypot(state?.vx ?? 0, state?.vz ?? 0);
  const metrics = STRIDE_METRICS[rig.type] || STRIDE_METRICS.hero;

  // Update Sovereign Greatsword diegetic glowing rune intensity
  if (rig.nodes.runeMat) {
    const tier = state?.swordTier ?? 0;
    const parryFlash = (state?.parryFlashTimer ?? 0) > 0;
    if (parryFlash) {
      rig.nodes.runeMat.color.setHex(0xffe07a);
      rig.nodes.runeMat.emissive.setHex(0xffd058);
      rig.nodes.runeMat.emissiveIntensity = 4.2;
    } else if (tier >= 3) {
      rig.nodes.runeMat.color.setHex(0xc8f6ff);
      rig.nodes.runeMat.emissive.setHex(0x66e8ff);
      rig.nodes.runeMat.emissiveIntensity = 3.2 + Math.sin(time * 8) * 0.4;
    } else if (tier === 2) {
      rig.nodes.runeMat.color.setHex(0x5ae2ff);
      rig.nodes.runeMat.emissive.setHex(0x3ad0ff);
      rig.nodes.runeMat.emissiveIntensity = 2.0;
    } else if (tier === 1) {
      rig.nodes.runeMat.color.setHex(0x40c4ff);
      rig.nodes.runeMat.emissive.setHex(0x289ee6);
      rig.nodes.runeMat.emissiveIntensity = 1.05;
    } else {
      rig.nodes.runeMat.color.setHex(0x2b4159);
      rig.nodes.runeMat.emissive.setHex(0x164a72);
      rig.nodes.runeMat.emissiveIntensity = 0.14;
    }
  }

  let locomotionWeight = 1.0;

  if (rig.type === "hero") {
    const action = state?.action ?? "idle";
    if (action === "defeat") {
      triggerOneShot(rig, "death", 0.12, 1.0);
      locomotionWeight = 0.0;
    } else if (action === "hurt") {
      triggerOneShot(rig, "hurt", 0.06, 1.05);
      locomotionWeight = 0.12;
    } else if (action === "dash") {
      triggerOneShot(rig, "dash", 0.06, 1.0);
      locomotionWeight = 0.05;
    } else if (action === "parry") {
      triggerOneShot(rig, "parry", 0.05, 1.0);
      locomotionWeight = 0.1;
    } else if (action === "cleave") {
      triggerOneShot(rig, "cleave", 0.06, 1.0);
      locomotionWeight = 0.05;
    } else if (action === "attack") {
      const step = state?.comboStep || 1;
      const key = step === 3 ? "attack_3" : step === 2 ? "attack_2" : "attack_1";
      const token = `${state?.attackSeq ?? 0}:${step}`;
      const force = token !== rig.activeAttackToken;
      rig.activeAttackToken = token;
      const clipDur = rig.actions[key]?.getClip()?.duration || 0.5;
      const desiredDur = Math.max(0.24, state?.actionDuration ?? clipDur);
      triggerOneShot(rig, key, 0.06, Math.min(1.6, clipDur / desiredDur), force);
      locomotionWeight = 0.08;
    } else {
      releaseOneShot(rig, 0.13);
      locomotionWeight = 1.0;
    }

    // Stride-calibrated locomotion weights & timeScale (zero foot skating!)
    let wIdle = 0;
    let wWalk = 0;
    let wRun = 0;
    if (speed < 0.2) {
      wIdle = 1;
    } else if (speed < metrics.walkRunCutoff) {
      const t = Math.min(1, Math.max(0, (speed - 0.2) / (metrics.walkRunCutoff - 0.2)));
      wIdle = (1 - t) * 0.55;
      wWalk = 1 - wIdle;
    } else {
      const t = Math.min(1, Math.max(0, (speed - metrics.walkRunCutoff) / 1.4));
      wWalk = 1 - t;
      wRun = t;
    }

    const lerpRate = 1 - Math.exp(-12 * Math.max(0.008, safeDt));
    rig.locoWeights.idle += (wIdle * locomotionWeight - rig.locoWeights.idle) * lerpRate;
    rig.locoWeights.walk += (wWalk * locomotionWeight - rig.locoWeights.walk) * lerpRate;
    rig.locoWeights.run += (wRun * locomotionWeight - rig.locoWeights.run) * lerpRate;

    if (rig.actions.idle) rig.actions.idle.setEffectiveWeight(rig.locoWeights.idle);
    if (rig.actions.walk) {
      rig.actions.walk.setEffectiveWeight(rig.locoWeights.walk);
      rig.actions.walk.setEffectiveTimeScale(Math.max(0.55, speed / metrics.walkSpeed));
    }
    if (rig.actions.run) {
      rig.actions.run.setEffectiveWeight(rig.locoWeights.run);
      rig.actions.run.setEffectiveTimeScale(Math.max(0.72, speed / metrics.runSpeed));
    }
  } else if (rig.type === "odran") {
    const ai = state?.aiState ?? "idle";
    if (ai === "dead") {
      triggerOneShot(rig, "death", 0.14, 1.0);
      locomotionWeight = 0.0;
    } else if (ai === "staggered") {
      triggerOneShot(rig, "kneel_stagger", 0.12, 1.0);
      locomotionWeight = 0.0;
    } else if (
      ai === "windup" ||
      ai === "attack" ||
      ai === "slam_windup" ||
      ai === "slam_recover"
    ) {
      const clipDur = rig.actions.flail_slam?.getClip()?.duration || 1.125;
      const force = rig.prevStateTag !== "slam" && (ai === "windup" || ai === "slam_windup");
      if (ai === "windup" || ai === "slam_windup") rig.prevStateTag = "slam";
      triggerOneShot(rig, "flail_slam", 0.1, 1.0, force);
      locomotionWeight = 0.05;
    } else if (ai === "ring_windup" || ai === "ring_recover") {
      const force = rig.prevStateTag !== "ring" && ai === "ring_windup";
      if (ai === "ring_windup") rig.prevStateTag = "ring";
      triggerOneShot(rig, "ring_cast", 0.1, 1.0, force);
      locomotionWeight = 0.05;
    } else if (ai === "charge_telegraph" || ai === "charging") {
      triggerOneShot(rig, "bell_charge", 0.09, ai === "charging" ? 1.55 : 0.72);
      locomotionWeight = 0.08;
    } else {
      rig.prevStateTag = "";
      releaseOneShot(rig, 0.16);
      locomotionWeight = 1.0;
    }

    const moveT = Math.min(1, speed / metrics.walkSpeed);
    const wIdle = (1 - moveT) * locomotionWeight;
    const wWalk = moveT * locomotionWeight;
    if (rig.actions.idle) rig.actions.idle.setEffectiveWeight(wIdle);
    if (rig.actions.walk) {
      rig.actions.walk.setEffectiveWeight(wWalk);
      rig.actions.walk.setEffectiveTimeScale(Math.max(0.65, speed / metrics.walkSpeed));
    }
  } else if (rig.type === "wraith") {
    const ai = state?.aiState ?? "idle";
    if (ai === "dead") {
      triggerOneShot(rig, "death", 0.12, 1.0);
      locomotionWeight = 0.0;
    } else if (ai === "staggered") {
      triggerOneShot(rig, "stagger", 0.08, 1.0);
      locomotionWeight = 0.05;
    } else if (ai === "windup" || ai === "attack") {
      triggerOneShot(rig, "cast", 0.09, 1.0);
      locomotionWeight = 0.1;
    } else {
      releaseOneShot(rig, 0.14);
      locomotionWeight = 1.0;
    }

    const moveT = Math.min(1, speed / metrics.walkSpeed);
    if (rig.actions.idle) rig.actions.idle.setEffectiveWeight((1 - moveT) * locomotionWeight);
    if (rig.actions.float_move) {
      rig.actions.float_move.setEffectiveWeight(moveT * locomotionWeight);
      rig.actions.float_move.setEffectiveTimeScale(Math.max(0.65, speed / metrics.walkSpeed));
    }
    rig.group.position.y += 0.14 * Math.sin(time * 2.6 + (state?.x ?? 0));
  } else {
    // sentinel / reaver
    const ai = state?.aiState ?? "idle";
    if (ai === "dead") {
      triggerOneShot(rig, "death", 0.12, 1.0);
      locomotionWeight = 0.0;
    } else if (ai === "staggered") {
      triggerOneShot(rig, "stagger", 0.08, 1.0);
      locomotionWeight = 0.05;
    } else if (ai === "windup") {
      triggerOneShot(rig, "windup", 0.08, 1.0);
      locomotionWeight = 0.08;
    } else if (ai === "attack") {
      triggerOneShot(rig, "attack", 0.06, 1.0);
      locomotionWeight = 0.05;
    } else {
      releaseOneShot(rig, 0.14);
      locomotionWeight = 1.0;
    }

    const moveT = Math.min(1, speed / metrics.walkSpeed);
    if (rig.actions.idle) rig.actions.idle.setEffectiveWeight((1 - moveT) * locomotionWeight);
    if (rig.actions.walk) {
      rig.actions.walk.setEffectiveWeight(moveT * locomotionWeight);
      rig.actions.walk.setEffectiveTimeScale(Math.max(0.65, speed / metrics.walkSpeed));
    }
  }

  // Advance AnimationMixer (during hitStop dt === 0 freezes impact pose cleanly)
  rig.mixer.update(safeDt);
  rig.group.updateMatrixWorld(true);
}

const _pL = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _pR = new THREE.Vector3();

export function getCapePins(rig) {
  if (!rig) return null;
  rig.group.updateMatrixWorld(true);
  (rig.nodes.cape_pin_L || rig.group).getWorldPosition(_pL);
  (rig.nodes.cape_pin_C || rig.group).getWorldPosition(_pC);
  (rig.nodes.cape_pin_R || rig.group).getWorldPosition(_pR);
  return { L: _pL, C: _pC, R: _pR };
}

export function getBladeSegment(rig) {
  if (!rig) return { hilt: new THREE.Vector3(), tip: new THREE.Vector3(0, 1.4, 0) };
  rig.group.updateMatrixWorld(true);
  if (rig.nodes.blade_hilt && rig.nodes.blade_tip) {
    rig.nodes.blade_hilt.getWorldPosition(rig.lastBladeHilt);
    rig.nodes.blade_tip.getWorldPosition(rig.lastBladeTip);
  } else if (rig.nodes.weapon_socket) {
    rig.lastBladeHilt.set(0, 0.08, 0).applyMatrix4(rig.nodes.weapon_socket.matrixWorld);
    rig.lastBladeTip.set(0, 1.42, 0).applyMatrix4(rig.nodes.weapon_socket.matrixWorld);
  } else {
    rig.group.getWorldPosition(rig.lastBladeHilt);
    rig.lastBladeTip.copy(rig.lastBladeHilt).add(new THREE.Vector3(0, 1.4, 0));
  }
  return { hilt: rig.lastBladeHilt, tip: rig.lastBladeTip };
}

export function getRigAnimationState(rig) {
  if (!rig) return null;
  const activeClips = [];
  for (const [k, act] of Object.entries(rig.actions)) {
    const w = act.getEffectiveWeight();
    if (act.isRunning() && w > 0.01) {
      activeClips.push({
        name: k,
        weight: Number(w.toFixed(3)),
        time: Number(act.time.toFixed(3)),
        timeScale: Number(act.getEffectiveTimeScale().toFixed(3)),
      });
    }
  }
  const footL = new THREE.Vector3();
  const footR = new THREE.Vector3();
  const kneeL = new THREE.Vector3();
  if (rig.bones.foot_L) rig.bones.foot_L.getWorldPosition(footL);
  if (rig.bones.foot_R) rig.bones.foot_R.getWorldPosition(footR);
  if (rig.bones.shin_L) rig.bones.shin_L.getWorldPosition(kneeL);
  return {
    type: rig.type,
    activeOneShot: rig.activeOneShotKey || null,
    activeClips,
    footL: [Number(footL.x.toFixed(3)), Number(footL.y.toFixed(3)), Number(footL.z.toFixed(3))],
    footR: [Number(footR.x.toFixed(3)), Number(footR.y.toFixed(3)), Number(footR.z.toFixed(3))],
    kneeL: [Number(kneeL.x.toFixed(3)), Number(kneeL.y.toFixed(3)), Number(kneeL.z.toFixed(3))],
  };
}
