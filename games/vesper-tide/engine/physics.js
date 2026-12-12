import * as THREE from "../vendor/three.module.min.js";
import RAPIER from "../vendor/rapier.js";
import {
  REFUGE_ALCOVES,
  FLOOD_WATER_Y_COURTYARD,
  FLOOD_WATER_Y_NAVE,
  getFloorHeight,
} from "../core/world.js";

const MAX_ACTIVE_CHUNKS = 148;
const FIXED_DT = 1 / 60;

export async function createPhysicsWorld(scene) {
  await RAPIER.init();

  const world = new RAPIER.World({ x: 0.0, y: -22.0, z: 0.0 });
  const debrisGroup = new THREE.Group();
  debrisGroup.name = "rapier_fracture_debris";
  const stumpGroup = new THREE.Group();
  stumpGroup.name = "rapier_pillar_stumps";
  if (scene) {
    scene.add(debrisGroup);
    scene.add(stumpGroup);
  }

  function addFixedCuboid(cx, cy, cz, hx, hy, hz, rx = 0, ry = 0, rz = 0, restitution = 0.14) {
    const rbDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
      rbDesc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
    const rb = world.createRigidBody(rbDesc);
    const col = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setFriction(0.74)
      .setRestitution(restitution);
    world.createCollider(col, rb);
    return rb;
  }

  // Static Cathedral Arena Colliders matching core/world.js + game.js world mesh bounds
  // Courtyard Slab (top y = 0.0)
  addFixedCuboid(0, -1.0, -6.2, 13.6, 1.0, 22.3);
  // Courtyard Dais (Brazier 1, top y = 0.28)
  addFixedCuboid(0, 0.14, -24.0, 2.55, 0.14, 2.55);

  // Grand Stairs sloped ramp (z = -28 y=0.0 to z = -34 y=1.6)
  const rampLen = Math.hypot(6.0, 1.6);
  const rampSlope = Math.atan2(1.6, 6.0);
  addFixedCuboid(0, 0.8 - 0.5, -31.0, 5.2, 0.5, rampLen * 0.52, rampSlope, 0, 0);

  // Storm Viaduct deck (z = -34..-78, top y = 1.6)
  addFixedCuboid(0, 0.8, -56.0, 5.1, 0.8, 22.2);

  // 4 Viaduct Refuge Alcoves (top y = 2.25)
  for (const r of REFUGE_ALCOVES) {
    const cx = (r.xMin + r.xMax) * 0.5;
    const cz = (r.zMin + r.zMax) * 0.5;
    const hx = (r.xMax - r.xMin) * 0.5;
    const hz = (r.zMax - r.zMin) * 0.5;
    addFixedCuboid(cx, r.y - 0.7, cz, hx, 0.7, hz);
  }

  // Grand Nave Floor (z = -77..-127, top y = 1.6)
  addFixedCuboid(0, 0.6, -102.0, 15.2, 1.0, 25.2);
  // Nave Apse Altar Dais (z < -120.5, top y = 1.98)
  addFixedCuboid(0, 1.79, -123.5, 9.5, 0.19, 3.1);

  // Cathedral outer side walls & North Apse back wall (so falling rubble bounces inside halls)
  addFixedCuboid(-13.4, 5.0, -6.0, 0.7, 6.0, 23.0, 0, 0, 0, 0.22);
  addFixedCuboid(13.4, 5.0, -6.0, 0.7, 6.0, 23.0, 0, 0, 0, 0.22);
  addFixedCuboid(-14.6, 6.5, -102.0, 0.7, 7.0, 25.5, 0, 0, 0, 0.22);
  addFixedCuboid(14.6, 6.5, -102.0, 0.7, 7.0, 25.5, 0, 0, 0, 0.22);
  addFixedCuboid(0.0, 8.5, -126.4, 15.0, 8.5, 0.8, 0, 0, 0, 0.22);

  // Intact Nave outer columns as static collision bumpers
  for (const [ix, iz] of [
    [-11.4, -88],
    [11.4, -88],
    [-11.4, -120],
    [11.4, -120],
  ]) {
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(ix, 5.6, iz));
    world.createCollider(
      RAPIER.ColliderDesc.cylinder(4.0, 0.9).setFriction(0.6).setRestitution(0.2),
      rb,
    );
  }

  // Static collider handles created dynamically when a pillar collapses (stump base)
  const transientFixedBodies = [];
  const activeChunks = [];
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  let accumulator = 0;

  function removeChunkAtIndex(idx) {
    const c = activeChunks[idx];
    if (!c) return;
    try {
      world.removeRigidBody(c.body);
    } catch {
      // Body may already be removed
    }
    debrisGroup.remove(c.mesh);
    activeChunks.splice(idx, 1);
  }

  function evictOldestChunks(needCount) {
    while (activeChunks.length + needCount > MAX_ACTIVE_CHUNKS && activeChunks.length > 0) {
      // Prefer oldest chunk
      removeChunkAtIndex(0);
    }
  }

  function spawnFracturedDestructible(
    fracturedTemplate,
    worldPos,
    worldRotY = 0,
    impactDirX = 0,
    impactDirZ = -1,
    kind = "pillar",
    opts = {},
  ) {
    if (!fracturedTemplate) return 0;

    const dLen = Math.hypot(impactDirX, impactDirZ);
    const ux = dLen > 1e-4 ? impactDirX / dLen : 0;
    const uz = dLen > 1e-4 ? impactDirZ / dLen : -1;
    // Perpendicular horizontal axis for forward-toppling torque
    const perpX = uz;
    const perpZ = -ux;

    const cosY = Math.cos(worldRotY);
    const sinY = Math.sin(worldRotY);
    const cloneRoot = fracturedTemplate.clone(true);
    const container =
      cloneRoot.children.length === 1 &&
      !cloneRoot.children[0].isMesh &&
      cloneRoot.children[0].children.length > 0
        ? cloneRoot.children[0]
        : cloneRoot;
    const children = [...container.children];

    const dynamicSpecs = [];
    for (const child of children) {
      const nameLower = (child.name || "").toLowerCase();
      const isStump =
        kind === "pillar" && (nameLower === "stump" || Boolean(child.userData?.is_stump));

      // Compute chunk local position rotated around Y
      const lx = child.position.x;
      const ly = child.position.y;
      const lz = child.position.z;
      const wx = worldPos.x + lx * cosY + lz * sinY;
      const wy = worldPos.y + ly;
      const wz = worldPos.z - lx * sinY + lz * cosY;

      child.traverse((m) => {
        if (m.isMesh) {
          m.castShadow = !isStump && kind !== "urn";
          m.receiveShadow = true;
        }
      });

      if (isStump) {
        child.position.set(wx, wy, wz);
        child.rotation.set(0, worldRotY, 0);
        stumpGroup.add(child);
        const stumpRb = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(wx, wy + 0.62, wz),
        );
        world.createCollider(
          RAPIER.ColliderDesc.cylinder(0.62, 0.85).setFriction(0.75).setRestitution(0.18),
          stumpRb,
        );
        transientFixedBodies.push(stumpRb);
        continue;
      }

      // Fit half-extents around combined multi-material chunk Group bounds
      child.updateMatrixWorld(true);
      tmpBox.setFromObject(child);
      tmpBox.getSize(tmpSize);
      const hx = Math.max(0.05, tmpSize.x * 0.44);
      const hy = Math.max(0.05, tmpSize.y * 0.44);
      const hz = Math.max(0.05, tmpSize.z * 0.44);

      dynamicSpecs.push({
        mesh: child,
        nameLower,
        wx,
        wy,
        wz,
        lx,
        ly,
        lz,
        hx,
        hy,
        hz,
      });
    }

    evictOldestChunks(dynamicSpecs.length);

    let spawnedCount = 0;
    const forceBoost = opts.byBossCharge ? 1.25 : 1.0;

    for (let i = 0; i < dynamicSpecs.length; i++) {
      const spec = dynamicSpecs[i];
      const { mesh, wx, wy, wz, lx, ly, lz, hx, hy, hz, nameLower } = spec;

      tmpQuat.setFromEuler(new THREE.Euler(0, worldRotY, 0));
      mesh.position.set(wx, wy, wz);
      mesh.quaternion.copy(tmpQuat);
      debrisGroup.add(mesh);

      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(wx, wy, wz)
        .setRotation({ x: tmpQuat.x, y: tmpQuat.y, z: tmpQuat.z, w: tmpQuat.w })
        .setLinearDamping(kind === "urn" ? 0.25 : 0.22)
        .setAngularDamping(kind === "urn" ? 0.28 : 0.3);
      const body = world.createRigidBody(rbDesc);

      const density = kind === "barricade" ? 1.05 : kind === "urn" ? 1.85 : 2.65;
      const restitution = kind === "urn" ? 0.24 : kind === "barricade" ? 0.2 : 0.14;
      const colliderDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setDensity(density)
        .setFriction(0.74)
        .setRestitution(restitution);
      world.createCollider(colliderDesc, body);

      // Authentic fracture dynamics by architectural role
      const mass = Math.max(0.4, body.mass());
      const outX = lx * cosY + lz * sinY;
      const outZ = -lx * sinY + lz * cosY;
      const outLen = Math.hypot(outX, outZ) || 1;
      const rxN = outX / outLen;
      const rzN = outZ / outLen;
      const jitter = ((i * 37) % 11) / 11 - 0.5;

      let vx = 0;
      let vy = 0;
      let vz = 0;
      let angX = 0;
      let angY = 0;
      let angZ = 0;

      if (kind === "pillar") {
        if (nameLower.includes("band") || ly < 3.4) {
          // Fracture-collar shards blast violently outward & forward
          const radSpd = 3.8 + ((i * 19) % 7) * 0.55;
          const fwdSpd = (3.4 + ((i * 13) % 5) * 0.45) * forceBoost;
          vx = ux * fwdSpd + rxN * radSpd + jitter * 1.4;
          vy = 1.6 + ((i * 23) % 6) * 0.55;
          vz = uz * fwdSpd + rzN * radSpd - jitter * 1.4;
          angX = (((i * 7) % 9) - 4) * 1.4;
          angY = (((i * 11) % 9) - 4) * 1.6;
          angZ = (((i * 5) % 9) - 4) * 1.4;
        } else if (nameLower.includes("drum") || ly < 6.6) {
          // Upper column drums buckle and topple heavily along impact direction!
          const heightFactor = 0.55 + Math.max(0, ly - 3.2) * 0.28;
          const toppleSpd = (4.8 * heightFactor + ((i * 17) % 4) * 0.4) * forceBoost;
          vx = ux * toppleSpd + rxN * 1.45;
          vy = 0.65 + (i % 3) * 0.35;
          vz = uz * toppleSpd + rzN * 1.45;
          // Angular kick pitching forward along fall vector
          angX = perpX * (3.2 + (i % 3) * 0.6);
          angY = jitter * 1.5;
          angZ = perpZ * (3.2 + (i % 3) * 0.6);
        } else {
          // Heavy Gothic capital blocks arc farthest over top
          const capSpd = (6.8 + (i % 4) * 0.7) * forceBoost;
          vx = ux * capSpd + rxN * 1.9 + jitter * 1.1;
          vy = 1.1 + (i % 3) * 0.5;
          vz = uz * capSpd + rzN * 1.9 - jitter * 1.1;
          angX = perpX * 4.2 + jitter * 2.0;
          angY = jitter * 2.2;
          angZ = perpZ * 4.2 - jitter * 2.0;
        }
      } else if (kind === "barricade") {
        const push = 3.4 + ((i * 13) % 6) * 0.65;
        vx = ux * push + rxN * 2.8 + jitter * 1.6;
        vy = 2.6 + (i % 4) * 0.75;
        vz = uz * push + rzN * 2.8 - jitter * 1.6;
        angX = (((i * 7) % 9) - 4) * 1.8;
        angY = (((i * 11) % 9) - 4) * 2.1;
        angZ = (((i * 5) % 9) - 4) * 1.8;
      } else {
        const push = 2.2 + ((i * 17) % 5) * 0.55;
        vx = ux * 1.8 + rxN * push + jitter * 1.2;
        vy = 2.2 + (i % 3) * 0.7;
        vz = uz * 1.8 + rzN * push - jitter * 1.2;
        angX = (((i * 7) % 9) - 4) * 2.2;
        angY = (((i * 11) % 9) - 4) * 2.2;
        angZ = (((i * 5) % 9) - 4) * 2.2;
      }

      body.applyImpulse({ x: vx * mass, y: vy * mass, z: vz * mass }, true);
      body.setAngvel({ x: angX, y: angY, z: angZ }, true);

      activeChunks.push({
        body,
        mesh,
        kind,
        hy,
        mass,
        age: 0,
        life: kind === "urn" ? 12.0 : kind === "barricade" ? 16.0 : 24.0,
        splashed: false,
        clatterCount: 0,
        lastVy: vy,
      });
      spawnedCount += 1;
    }

    return spawnedCount;
  }

  function step(dt = 0.016, callbacks = null) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    accumulator += safeDt;

    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 3) {
      world.timestep = FIXED_DT;
      world.step();
      accumulator -= FIXED_DT;
      steps += 1;
    }
    if (steps === 0 && activeChunks.length > 0) {
      world.timestep = safeDt;
      world.step();
      accumulator = 0;
    }

    for (let i = activeChunks.length - 1; i >= 0; i--) {
      const c = activeChunks[i];
      c.age += safeDt;
      if (c.age >= c.life) {
        removeChunkAtIndex(i);
        continue;
      }

      const pos = c.body.translation();
      const rot = c.body.rotation();
      const vel = c.body.linvel();

      c.mesh.position.set(pos.x, pos.y, pos.z);
      c.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w);

      // Gentle shrink fade only in final 2 seconds of 12-24s rubble persistence
      const fadeWindow = 2.0;
      if (c.age > c.life - fadeWindow) {
        const s = Math.max(0.01, (c.life - c.age) / fadeWindow);
        c.mesh.scale.setScalar(s);
      }

      const floorY = getFloorHeight(pos.x, pos.z);
      const inCourtyard = pos.z >= -28 && Math.abs(pos.x) <= 13.6;
      const inNave = pos.z <= -77 && Math.abs(pos.x) <= 15.0;
      const hasWater = inCourtyard || inNave;
      const waterY = inCourtyard ? FLOOD_WATER_Y_COURTYARD : FLOOD_WATER_Y_NAVE;

      if (!c.splashed && hasWater && pos.y - c.hy <= waterY + 0.06 && vel.y < -0.8) {
        c.splashed = true;
        if (callbacks?.onChunkSplash) {
          callbacks.onChunkSplash(pos.x, waterY, pos.z, Math.min(1.6, Math.abs(vel.y) / 7));
        }
      }

      // Impact detection when heavy block slams onto masonry
      if (
        c.lastVy < -3.2 &&
        vel.y > c.lastVy + 2.4 &&
        pos.y - c.hy <= floorY + 0.45 &&
        c.clatterCount < 3
      ) {
        c.clatterCount += 1;
        if (callbacks?.onChunkClatter) {
          callbacks.onChunkClatter(pos.x, pos.y, pos.z, Math.min(1.5, -c.lastVy / 10));
        }
      }
      c.lastVy = vel.y;

      // Discard chunks falling deep into the storm abyss
      if (pos.y < -22) {
        removeChunkAtIndex(i);
      }
    }
  }

  function reset() {
    while (activeChunks.length > 0) {
      removeChunkAtIndex(activeChunks.length - 1);
    }
    while (transientFixedBodies.length > 0) {
      const b = transientFixedBodies.pop();
      try {
        world.removeRigidBody(b);
      } catch {
        // ignore
      }
    }
    while (stumpGroup.children.length > 0) {
      stumpGroup.remove(stumpGroup.children[stumpGroup.children.length - 1]);
    }
    accumulator = 0;
  }

  function getStats() {
    let sleepingBodies = 0;
    const chunkSamples = [];
    for (let i = 0; i < activeChunks.length; i++) {
      const c = activeChunks[i];
      if (c.body.isSleeping()) sleepingBodies += 1;
      if (i < 8) {
        const p = c.body.translation();
        chunkSamples.push({
          name: c.mesh.name,
          kind: c.kind,
          x: Number(p.x.toFixed(3)),
          y: Number(p.y.toFixed(3)),
          z: Number(p.z.toFixed(3)),
        });
      }
    }
    return {
      activeBodies: activeChunks.length,
      sleepingBodies,
      stumpCount: stumpGroup.children.length,
      chunkSamples,
    };
  }

  return {
    world,
    debrisGroup,
    stumpGroup,
    spawnFracturedDestructible,
    step,
    reset,
    getStats,
  };
}
