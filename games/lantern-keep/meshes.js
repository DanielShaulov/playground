import * as THREE from "./vendor/three.module.min.js";
import { keyOf } from "./core/generator.js";

export const TILE_SIZE = 1.05;
export const STEP_H = 0.88;
export const BASE_DEPTH = 1.65;

export function gridToWorld(x, z, h = 0) {
  return new THREE.Vector3((x - 2) * TILE_SIZE, h * STEP_H, (z - 2) * TILE_SIZE);
}

function createBeveledSlab(w, h, d, bevel = 0.045) {
  const hw = Math.max(0.02, w / 2 - bevel);
  const hd = Math.max(0.02, d / 2 - bevel);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw, hd);
  shape.lineTo(-hw, hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, h - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();

  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const sizeX = Math.max(0.001, bb.max.x - bb.min.x);
  const sizeZ = Math.max(0.001, bb.max.z - bb.min.z);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - bb.min.x) / sizeX, (pos.getZ(i) - bb.min.z) / sizeZ);
  }
  uv.needsUpdate = true;
  return geo;
}

function tileMat(baseMat, tintCollector) {
  const m = baseMat.clone();
  tintCollector.push({ mat: m, baseColor: m.color.clone(), baseEmissive: m.emissiveIntensity });
  return m;
}

function addStoneColumn(parent, wx, wz, topY, mats, tintList, isCliff = false) {
  const totalH = topY + BASE_DEPTH;
  if (isCliff) {
    const geo = new THREE.CylinderGeometry(TILE_SIZE * 0.62, TILE_SIZE * 0.44, totalH + 0.35, 7, 4);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      if (vy > totalH * 0.42) continue;
      const n = Math.sin(vx * 7.3 + vy * 3.1 + wx * 2.1) * Math.cos(vz * 6.7 + wz * 1.9);
      pos.setX(i, vx * (1 + n * 0.14));
      pos.setZ(i, vz * (1 - n * 0.12));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, tileMat(mats.cliff, tintList));
    mesh.position.set(wx, topY - (totalH + 0.35) / 2 - 0.04, wz);
    mesh.rotation.y = (wx + wz) * 0.5;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);

    const cap = new THREE.Mesh(
      createBeveledSlab(TILE_SIZE * 0.96, 0.16, TILE_SIZE * 0.96, 0.04),
      tileMat(mats.stoneTop, tintList),
    );
    cap.position.set(wx, topY - 0.08, wz);
    cap.castShadow = true;
    cap.receiveShadow = true;
    parent.add(cap);
    return;
  }

  const sideMat = tileMat(mats.stoneSide, tintList);
  const shaftH = Math.max(0.2, totalH - 0.14);
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(TILE_SIZE * 0.97, shaftH, TILE_SIZE * 0.97),
    sideMat,
  );
  shaft.position.set(wx, -BASE_DEPTH + shaftH / 2, wz);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  parent.add(shaft);

  const courses = Math.max(2, Math.round(shaftH / 0.65));
  for (let c = 0; c < courses; c++) {
    const cy = -BASE_DEPTH + (c + 0.5) * (shaftH / courses);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(
        TILE_SIZE * (c % 2 === 0 ? 1.0 : 0.985),
        (shaftH / courses) * 0.42,
        TILE_SIZE * (c % 2 === 0 ? 0.985 : 1.0),
      ),
      sideMat,
    );
    band.position.set(wx, cy, wz);
    band.receiveShadow = true;
    parent.add(band);
  }
}

function addRecessedCastleDoor(parent, wx, wz, floorY, mats, tintList) {
  const group = new THREE.Group();
  group.position.set(wx, floorY, wz);
  const frame = new THREE.Mesh(
    createBeveledSlab(0.68, 0.78, 0.16, 0.03),
    tileMat(mats.stoneSide, tintList),
  );
  frame.position.set(0, 0.39, 0);
  frame.castShadow = true;
  group.add(frame);

  const door = new THREE.Mesh(
    createBeveledSlab(0.5, 0.66, 0.1, 0.015),
    tileMat(mats.darkWood, tintList),
  );
  door.position.set(0, 0.34, 0.05);
  group.add(door);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 8, 14), mats.iron);
  ring.position.set(0.11, 0.34, 0.12);
  group.add(ring);
  parent.add(group);
}

function addTileCap(parent, tile, wx, wz, topY, mats, tintList, runeMaterials) {
  const { type } = tile;

  if (type === "wood" || type === "wood_balcony") {
    const wMat = tileMat(mats.wood, tintList);
    const dMat = tileMat(mats.darkWood, tintList);
    const plankCount = 5;
    const pw = (TILE_SIZE * 0.96) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const plank = new THREE.Mesh(
        createBeveledSlab(pw - 0.02, 0.14, TILE_SIZE * 0.98, 0.02),
        i % 2 === 0 ? wMat : dMat,
      );
      plank.position.set(wx - (TILE_SIZE * 0.96) / 2 + pw * (i + 0.5), topY - 0.07, wz);
      plank.castShadow = true;
      plank.receiveShadow = true;
      parent.add(plank);
    }
    if (type === "wood_balcony") {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(TILE_SIZE * 1.04, 0.14, 0.16), dMat);
      beam.position.set(wx, topY - 0.2, wz + TILE_SIZE * 0.4);
      beam.castShadow = true;
      parent.add(beam);
    }
    if (tile.underDoor) {
      addRecessedCastleDoor(parent, wx, wz + TILE_SIZE * 0.48, topY - STEP_H, mats, tintList);
    }
    return;
  }

  if (type === "wood_stairs") {
    const wMat = tileMat(mats.wood, tintList);
    const dMat = tileMat(mats.darkWood, tintList);
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sy = topY - STEP_H + t * STEP_H;
      const sz = wz + TILE_SIZE * 0.48 - t * TILE_SIZE * 0.96;
      const tread = new THREE.Mesh(
        createBeveledSlab(TILE_SIZE * 0.94, 0.11, TILE_SIZE / steps + 0.04, 0.018),
        i % 2 === 0 ? wMat : dMat,
      );
      tread.position.set(wx, sy, sz);
      tread.castShadow = true;
      tread.receiveShadow = true;
      parent.add(tread);
    }
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, TILE_SIZE * 1.32), dMat);
      beam.position.set(wx + side * (TILE_SIZE * 0.45), topY - STEP_H * 0.5, wz);
      beam.rotation.x = Math.atan2(STEP_H, TILE_SIZE);
      beam.castShadow = true;
      parent.add(beam);
    }
    return;
  }

  if (type === "spiral_stairs") {
    const colMat = tileMat(mats.stoneSide, tintList);
    const treadMat = tileMat(mats.stoneTop, tintList);
    const colH = STEP_H * 2.15;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, colH, 10), colMat);
    col.position.set(wx - 0.08, topY - STEP_H + colH / 2 - 0.1, wz - 0.08);
    col.castShadow = true;
    col.receiveShadow = true;
    parent.add(col);

    const treads = 10;
    for (let i = 0; i < treads; i++) {
      const frac = i / (treads - 1);
      const angle = 0.2 + frac * Math.PI * 1.4;
      const treadY = topY - STEP_H + 0.08 + frac * (STEP_H * 1.72);
      const tread = new THREE.Mesh(createBeveledSlab(0.56, 0.12, 0.25, 0.022), treadMat);
      tread.position.set(
        wx - 0.08 + Math.cos(angle) * 0.29,
        treadY,
        wz - 0.08 + Math.sin(angle) * 0.29,
      );
      tread.rotation.y = -angle;
      tread.castShadow = true;
      tread.receiveShadow = true;
      parent.add(tread);
    }
    return;
  }

  let baseMat = mats.stoneTop;
  if (type === "summit_rune") baseMat = mats.summitRuneTop;
  else if (type === "rune_decor") baseMat = mats.runeDecorTop;
  else if (type === "cracked") baseMat = mats.crackedTop;
  else if (type === "ember") baseMat = mats.emberTop;

  const mat = tileMat(baseMat, tintList);
  if (type === "summit_rune" || type === "rune_decor" || type === "ember") {
    runeMaterials.push({ mat, kind: type });
  }

  const cap = new THREE.Mesh(
    createBeveledSlab(TILE_SIZE * 0.99, 0.16, TILE_SIZE * 0.99, 0.036),
    mat,
  );
  cap.position.set(wx, topY - 0.08, wz);
  cap.castShadow = true;
  cap.receiveShadow = true;
  parent.add(cap);

  if (type === "summit_rune") {
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: mats.cyanGlowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.65,
      }),
    );
    glow.position.set(wx, topY + 0.3, wz);
    glow.scale.set(1.4, 1.4, 1);
    parent.add(glow);
  }
}

function addBattlements(parent, tile, wx, wz, topY, mats, tintList) {
  if (!tile.battlements) return;
  const bMat = tileMat(mats.stoneSide, tintList);
  for (const edge of tile.battlements) {
    for (let i = 0; i < 2; i++) {
      const offset = (i === 0 ? -0.26 : 0.26) * TILE_SIZE;
      const m = new THREE.Mesh(createBeveledSlab(0.32, 0.34 + (i % 2) * 0.03, 0.26, 0.035), bMat);
      if (edge === "z-") m.position.set(wx + offset, topY + 0.16, wz - TILE_SIZE * 0.36);
      else if (edge === "z+") m.position.set(wx + offset, topY + 0.16, wz + TILE_SIZE * 0.36);
      else if (edge === "x-") {
        m.position.set(wx - TILE_SIZE * 0.36, topY + 0.16, wz + offset);
        m.rotation.y = Math.PI / 2;
      } else if (edge === "x+") {
        m.position.set(wx + TILE_SIZE * 0.36, topY + 0.16, wz + offset);
        m.rotation.y = Math.PI / 2;
      }
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
    }
  }
}

function addFence(parent, tile, wx, wz, topY, mats, tintList) {
  if (!tile.fence) return;
  const wMat = tileMat(mats.wood, tintList);
  const dMat = tileMat(mats.darkWood, tintList);
  for (const edge of tile.fence) {
    const fGroup = new THREE.Group();
    fGroup.position.set(wx, topY, wz);
    if (edge === "x+") fGroup.rotation.y = -Math.PI / 2;
    else if (edge === "x-") fGroup.rotation.y = Math.PI / 2;
    else if (edge === "z-") fGroup.rotation.y = Math.PI;

    for (const px of [-0.34, 0.0, 0.34]) {
      const post = new THREE.Mesh(createBeveledSlab(0.09, 0.38, 0.09, 0.015), dMat);
      post.position.set(px, 0.19, TILE_SIZE * 0.44);
      post.rotation.z = px * 0.08;
      post.castShadow = true;
      fGroup.add(post);
    }
    for (const ry of [0.16, 0.3]) {
      const rail = new THREE.Mesh(createBeveledSlab(0.84, 0.06, 0.05, 0.01), wMat);
      rail.position.set(0, ry, TILE_SIZE * 0.44);
      rail.castShadow = true;
      fGroup.add(rail);
    }
    parent.add(fGroup);
  }
}

function addMossTufts(parent, wx, wz, topY, mats, tintList, seed) {
  const mMat = tileMat(mats.moss, tintList);
  const count = seed % 2 === 0 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const a = (seed * 1.7 + i * 2.4) % (Math.PI * 2);
    const r = 0.075 + ((seed + i) % 3) * 0.022;
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mMat);
    puff.scale.set(1.3, 0.55, 1.15);
    puff.position.set(
      wx + Math.cos(a) * TILE_SIZE * 0.37,
      topY + r * 0.22,
      wz + Math.sin(a) * TILE_SIZE * 0.37,
    );
    puff.receiveShadow = true;
    parent.add(puff);
  }
}

export function createBrazierMesh(brazier, mats) {
  const p = gridToWorld(brazier.x, brazier.z, brazier.h);
  const group = new THREE.Group();
  group.position.copy(p);

  const plinth = new THREE.Mesh(createBeveledSlab(0.46, 0.24, 0.46, 0.03), mats.stoneSide);
  plinth.position.y = 0.12;
  plinth.castShadow = true;
  group.add(plinth);

  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.16, 0.22, 8), mats.iron);
  bowl.position.y = 0.34;
  bowl.castShadow = true;
  group.add(bowl);

  const coals = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.05, 8),
    new THREE.MeshStandardMaterial({
      color: "#2b2220",
      emissive: "#ff5500",
      emissiveIntensity: 0.2,
    }),
  );
  coals.position.y = 0.44;
  group.add(coals);

  const flameGroup = new THREE.Group();
  flameGroup.position.y = 0.52;
  const flameOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.42, 8),
    new THREE.MeshBasicMaterial({ color: "#ff8c24" }),
  );
  flameGroup.add(flameOuter);
  const flameInner = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.28, 7),
    new THREE.MeshBasicMaterial({ color: "#fff8c4" }),
  );
  flameInner.position.y = -0.04;
  flameGroup.add(flameInner);

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: mats.torchGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.92,
    }),
  );
  sprite.scale.set(1.5, 1.5, 1);
  flameGroup.add(sprite);

  const light = new THREE.PointLight("#ff9838", 4.6, 6.2, 1.45);
  light.position.y = 0.3;
  flameGroup.add(light);

  flameGroup.visible = Boolean(brazier.lit);
  group.add(flameGroup);

  return {
    root: group,
    flameGroup,
    flameOuter,
    flameInner,
    sprite,
    light,
    coals,
    worldFlamePos: p.clone().add(new THREE.Vector3(0, 0.65, 0)),
    phase: brazier.x * 2.7 + brazier.z * 4.3,
  };
}

export function createAltarMesh(altar, mats) {
  const p = gridToWorld(altar.x, altar.z, altar.h);
  const group = new THREE.Group();
  group.position.copy(p);

  const isEmber = altar.kind === "ember";
  const ped = new THREE.Mesh(createBeveledSlab(0.48, 0.28, 0.48, 0.03), mats.stoneSide);
  ped.position.y = 0.14;
  ped.castShadow = true;
  group.add(ped);

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.19, 0),
    new THREE.MeshStandardMaterial({
      color: isEmber ? "#ff6b35" : "#38f8ff",
      emissive: isEmber ? "#ff4500" : "#06b6d4",
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.3,
    }),
  );
  crystal.scale.set(0.85, 1.35, 0.85);
  crystal.position.y = 0.56;
  group.add(crystal);

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: isEmber ? mats.torchGlowTex : mats.cyanGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.8,
    }),
  );
  glow.position.y = 0.56;
  glow.scale.set(1.05, 1.05, 1);
  group.add(glow);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.09, 2.2, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: isEmber ? "#fb923c" : "#67e8f9",
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  beacon.position.y = 1.25;
  beacon.visible = false;
  group.add(beacon);

  return { root: group, crystal, glow, beacon, isEmber };
}

export function buildTowerDiorama(run, mats) {
  const root = new THREE.Group();
  const tileVisuals = new Map();
  const pickables = [];
  const runeMaterials = [];
  const brazierMeshes = new Map();
  const altarMeshes = new Map();

  for (let idx = 0; idx < run.tiles.length; idx++) {
    const tile = run.tiles[idx];
    const k = keyOf(tile.x, tile.z);
    const p = gridToWorld(tile.x, tile.z, tile.h);
    const tileGroup = new THREE.Group();
    const tints = [];
    const isCliff = tile.type === "cliff";

    if (tile.type !== "wood_stairs") {
      addStoneColumn(tileGroup, p.x, p.z, p.y, mats, tints, isCliff);
    } else {
      addStoneColumn(tileGroup, p.x, p.z, p.y - STEP_H, mats, tints, false);
    }

    addTileCap(tileGroup, tile, p.x, p.z, p.y, mats, tints, runeMaterials);
    addBattlements(tileGroup, tile, p.x, p.z, p.y, mats, tints);
    addFence(tileGroup, tile, p.x, p.z, p.y, mats, tints);

    if (tile.type === "stone" || tile.type === "cliff" || tile.type === "wall") {
      addMossTufts(tileGroup, p.x, p.z, p.y, mats, tints, idx + tile.x * 3 + tile.z * 7);
    }

    let hitMesh = null;
    if (tile.type !== "wall") {
      hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.98, 0.26, TILE_SIZE * 0.98),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.set(p.x, p.y - 0.02, p.z);
      hitMesh.userData = { tile: { x: tile.x, z: tile.z, h: tile.h } };
      tileGroup.add(hitMesh);
      pickables.push(hitMesh);
    }

    root.add(tileGroup);
    tileVisuals.set(k, { group: tileGroup, tints, litAmount: 0.25, hitMesh, crumbled: false });
  }

  for (const b of run.braziers) {
    const bm = createBrazierMesh(b, mats);
    root.add(bm.root);
    brazierMeshes.set(b.id, bm);
  }

  for (const a of run.altars) {
    if (a.claimed) continue;
    const am = createAltarMesh(a, mats);
    root.add(am.root);
    altarMeshes.set(a.id, am);
  }

  return { root, tileVisuals, pickables, runeMaterials, brazierMeshes, altarMeshes };
}

export function createKnightMesh(mats) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const steelMat = new THREE.MeshStandardMaterial({
    color: "#cfd7e3",
    roughness: 0.34,
    metalness: 0.65,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: "#525b6e",
    roughness: 0.45,
    metalness: 0.6,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: "#f4c29f", roughness: 0.72 });
  const tunicMat = new THREE.MeshStandardMaterial({ color: "#8c4a2b", roughness: 0.85 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#e6b34c",
    roughness: 0.32,
    metalness: 0.78,
  });

  for (const sx of [-0.11, 0.11]) {
    const boot = new THREE.Mesh(createBeveledSlab(0.14, 0.14, 0.19, 0.03), darkSteelMat);
    boot.position.set(sx, 0.07, 0.02);
    boot.castShadow = true;
    body.add(boot);
  }

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.32, 10), steelMat);
  torso.position.y = 0.28;
  torso.castShadow = true;
  body.add(torso);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.225, 0.075, 10), tunicMat);
  belt.position.y = 0.2;
  body.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.065, 0.05), goldMat);
  buckle.position.set(0, 0.2, 0.21);
  body.add(buckle);

  for (const sx of [-0.21, 0.21]) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), steelMat);
    p.scale.set(1, 0.85, 1);
    p.position.set(sx, 0.39, 0);
    p.castShadow = true;
    body.add(p);
  }

  const face = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 12), skinMat);
  face.position.set(0, 0.56, 0.02);
  face.castShadow = true;
  body.add(face);

  const eyeMat = new THREE.MeshBasicMaterial({ color: "#1d1a24" });
  for (const ex of [-0.06, 0.06]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 8, 8), eyeMat);
    eye.position.set(ex, 0.56, 0.185);
    body.add(eye);
  }

  const helmDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.205, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    steelMat,
  );
  helmDome.position.set(0, 0.57, 0);
  helmDome.rotation.x = -0.15;
  helmDome.castShadow = true;
  body.add(helmDome);

  const helmBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.195, 0.205, 0.22, 12, 1, false, Math.PI * 0.4, Math.PI * 1.2),
    steelMat,
  );
  helmBack.position.set(0, 0.54, 0);
  body.add(helmBack);

  const helmRim = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.026, 8, 16), goldMat);
  helmRim.rotation.x = Math.PI / 2 - 0.14;
  helmRim.position.set(0, 0.61, 0.01);
  body.add(helmRim);

  const crest = new THREE.Mesh(createBeveledSlab(0.055, 0.11, 0.26, 0.015), goldMat);
  crest.position.set(0, 0.77, -0.02);
  crest.castShadow = true;
  body.add(crest);

  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(0.28, 0.29, 0.14);
  shieldGroup.rotation.y = 0.28;
  const shieldOuter = new THREE.Mesh(createBeveledSlab(0.27, 0.34, 0.06, 0.022), goldMat);
  shieldOuter.castShadow = true;
  shieldGroup.add(shieldOuter);
  const shieldInner = new THREE.Mesh(createBeveledSlab(0.2, 0.27, 0.075, 0.015), steelMat);
  shieldGroup.add(shieldInner);
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), goldMat);
  boss.position.z = 0.045;
  shieldGroup.add(boss);
  body.add(shieldGroup);

  const lanternGroup = new THREE.Group();
  lanternGroup.position.set(-0.29, 0.28, 0.16);
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.08, 6), mats.iron);
  lanternCap.position.y = 0.08;
  lanternGroup.add(lanternCap);
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.04, 6), mats.iron);
  lanternBase.position.y = -0.09;
  lanternGroup.add(lanternBase);
  const lanternCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.055, 0.14, 8),
    new THREE.MeshBasicMaterial({ color: "#ffea8a" }),
  );
  lanternGroup.add(lanternCore);

  const lanternGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: mats.torchGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.92,
    }),
  );
  lanternGlow.scale.set(0.75, 0.75, 1);
  lanternGroup.add(lanternGlow);

  const lanternLight = new THREE.PointLight("#ffad42", 4.6, 5.5, 1.45);
  lanternLight.position.set(0, 0.22, 0.1);
  lanternGroup.add(lanternLight);
  body.add(lanternGroup);

  const flareRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.065, 10, 28),
    new THREE.MeshBasicMaterial({ color: "#fde047", transparent: true, opacity: 0 }),
  );
  flareRing.rotation.x = Math.PI / 2;
  flareRing.position.y = 0.35;
  flareRing.visible = false;
  root.add(flareRing);

  return { root, body, shieldGroup, lanternGroup, lanternLight, lanternGlow, flareRing };
}

function createHpPips(maxHp, isBoss) {
  const group = new THREE.Group();
  const pips = [];
  const spacing = isBoss ? 0.17 : 0.14;
  const startX = -((maxHp - 1) * spacing) / 2;
  for (let i = 0; i < maxHp; i++) {
    const pip = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: isBoss ? "#fbbf24" : "#f43f5e" }),
    );
    pip.position.x = startX + i * spacing;
    group.add(pip);
    pips.push(pip);
  }
  return { group, pips };
}

export function createEnemyMesh(kind, maxHp, mats) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const isBoss = kind === "warden" || kind === "golem" || kind === "hollow";
  const darkMat = new THREE.MeshStandardMaterial({ color: "#28242b", roughness: 0.85 });

  if (kind === "wisp") {
    const coreMat = new THREE.MeshStandardMaterial({
      color: "#4c1d95",
      emissive: "#a855f7",
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.4,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), coreMat);
    core.scale.set(0.9, 1.35, 0.9);
    core.position.y = 0.46;
    core.castShadow = true;
    body.add(core);
    const eyeMat = new THREE.MeshBasicMaterial({ color: "#67e8f9" });
    for (const ex of [-0.07, 0.07]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), eyeMat);
      eye.position.set(ex, 0.5, 0.18);
      body.add(eye);
    }
    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: mats.purpleGlowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.8,
      }),
    );
    aura.position.y = 0.46;
    aura.scale.set(0.95, 0.95, 1);
    body.add(aura);
  } else if (kind === "golem") {
    const rockMat = new THREE.MeshStandardMaterial({ color: "#4a383a", roughness: 0.92 });
    const magmaMat = new THREE.MeshStandardMaterial({
      color: "#ff6a1a",
      emissive: "#ff5500",
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });
    const torso = new THREE.Mesh(createBeveledSlab(0.58, 0.62, 0.46, 0.07), rockMat);
    torso.position.y = 0.46;
    torso.castShadow = true;
    body.add(torso);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), magmaMat);
    core.position.set(0, 0.48, 0.18);
    body.add(core);
    const golemGlow = new THREE.PointLight("#ff6a1a", 3.2, 4.2, 1.5);
    golemGlow.position.set(0, 0.55, 0.28);
    body.add(golemGlow);
    const head = new THREE.Mesh(createBeveledSlab(0.36, 0.26, 0.34, 0.05), rockMat);
    head.position.y = 0.88;
    head.castShadow = true;
    body.add(head);
    for (const ex of [-0.09, 0.09]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.04), magmaMat);
      eye.position.set(ex, 0.88, 0.17);
      body.add(eye);
    }
    for (const sx of [-0.4, 0.4]) {
      const fist = new THREE.Mesh(createBeveledSlab(0.24, 0.36, 0.24, 0.05), rockMat);
      fist.position.set(sx, 0.36, 0.1);
      fist.castShadow = true;
      body.add(fist);
    }
  } else if (kind === "hollow") {
    const obsMat = new THREE.MeshStandardMaterial({
      color: "#27273b",
      roughness: 0.3,
      metalness: 0.8,
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: "#c084fc" });
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.48, 10), obsMat);
    torso.position.y = 0.34;
    torso.castShadow = true;
    body.add(torso);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), obsMat);
    helm.position.y = 0.72;
    helm.castShadow = true;
    body.add(helm);
    for (const ex of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), glowMat);
      eye.position.set(ex, 0.72, 0.23);
      body.add(eye);
    }
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 6), obsMat);
      horn.position.set(side * 0.22, 0.94, 0);
      horn.rotation.z = -side * 0.4;
      body.add(horn);
    }
    const darkLantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), glowMat);
    darkLantern.position.set(-0.36, 0.42, 0.18);
    body.add(darkLantern);
    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: mats.purpleGlowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.9,
      }),
    );
    aura.position.set(-0.36, 0.42, 0.18);
    aura.scale.set(0.9, 0.9, 1);
    body.add(aura);
  } else {
    const scale = kind === "warden" ? 1.42 : kind === "brute" ? 1.18 : 1.0;
    body.scale.setScalar(scale);

    const skinColor =
      kind === "bomber"
        ? "#a84432"
        : kind === "brute"
          ? "#5a8229"
          : kind === "warden"
            ? "#4d6b28"
            : "#739e37";
    const tunicColor =
      kind === "slinger"
        ? "#2f5d4b"
        : kind === "bomber"
          ? "#3b2c35"
          : kind === "warden"
            ? "#7f1d1d"
            : "#6b472a";

    const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.72 });
    const tunicMat = new THREE.MeshStandardMaterial({ color: tunicColor, roughness: 0.85 });

    for (const sx of [-0.09, 0.09]) {
      const boot = new THREE.Mesh(createBeveledSlab(0.11, 0.11, 0.15, 0.025), darkMat);
      boot.position.set(sx, 0.055, 0.02);
      boot.castShadow = true;
      body.add(boot);
    }

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.26, 9), tunicMat);
    torso.position.y = 0.22;
    torso.castShadow = true;
    body.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), skinMat);
    head.scale.set(1.06, 0.92, 1.0);
    head.position.set(0, 0.45, 0.02);
    head.castShadow = true;
    body.add(head);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.21, 6), skinMat);
      ear.position.set(side * 0.22, 0.46, 0);
      ear.rotation.z = -side * (Math.PI * 0.44);
      ear.castShadow = true;
      body.add(ear);
    }

    const eyeWhite = new THREE.MeshBasicMaterial({
      color: kind === "warden" ? "#fca5a5" : "#fef08a",
    });
    const pupilMat = new THREE.MeshBasicMaterial({ color: "#18181b" });
    for (const ex of [-0.06, 0.06]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), eyeWhite);
      eye.position.set(ex, 0.46, 0.155);
      body.add(eye);
      const pup = new THREE.Mesh(new THREE.SphereGeometry(0.017, 6, 6), pupilMat);
      pup.position.set(ex, 0.46, 0.182);
      body.add(pup);
    }

    if (kind === "slinger") {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 8), tunicMat);
      hood.position.set(0, 0.62, -0.02);
      body.add(hood);
      const bow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.06), mats.wood);
      bow.position.set(0.18, 0.28, 0.22);
      body.add(bow);
    } else if (kind === "brute" || kind === "warden") {
      const helm = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        mats.iron,
      );
      helm.position.set(0, 0.47, 0.01);
      body.add(helm);
      for (const side of [-1, 1]) {
        const horn = new THREE.Mesh(
          new THREE.ConeGeometry(0.035, 0.15, 6),
          new THREE.MeshStandardMaterial({ color: "#e5e7eb" }),
        );
        horn.position.set(side * 0.16, 0.61, 0);
        horn.rotation.z = -side * 0.5;
        body.add(horn);
      }
      const shield = new THREE.Mesh(createBeveledSlab(0.24, 0.32, 0.06, 0.02), mats.iron);
      shield.position.set(0.24, 0.26, 0.14);
      shield.castShadow = true;
      body.add(shield);
      if (kind === "warden") {
        const axe = new THREE.Mesh(createBeveledSlab(0.08, 0.44, 0.16, 0.015), mats.iron);
        axe.position.set(-0.26, 0.34, 0.14);
        axe.rotation.x = 0.4;
        body.add(axe);
      }
    } else if (kind === "bomber") {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), darkMat);
      orb.position.set(0.2, 0.48, 0.12);
      body.add(orb);
      const spark = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 6, 6),
        new THREE.MeshBasicMaterial({ color: "#fb923c" }),
      );
      spark.position.set(0.2, 0.61, 0.12);
      body.add(spark);
    } else {
      const club = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.022, 0.34, 7), mats.darkWood);
      club.position.set(0.22, 0.28, 0.1);
      club.rotation.x = 0.55;
      club.rotation.z = -0.25;
      club.castShadow = true;
      body.add(club);
    }
  }

  const alertGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.085, 0),
    new THREE.MeshBasicMaterial({ color: "#ff3b5c" }),
  );
  alertGem.scale.set(0.85, 1.35, 0.85);
  alertGem.position.set(0, isBoss ? 1.25 : 0.88, 0);
  alertGem.visible = false;
  root.add(alertGem);

  const stunHalo = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.035, 8, 18),
    new THREE.MeshBasicMaterial({ color: "#facc15" }),
  );
  stunHalo.rotation.x = Math.PI / 2;
  stunHalo.position.set(0, isBoss ? 1.08 : 0.72, 0);
  stunHalo.visible = false;
  root.add(stunHalo);

  let hpBar = null;
  if (maxHp > 1) {
    hpBar = createHpPips(maxHp, isBoss);
    hpBar.group.position.set(0, isBoss ? 1.42 : 1.05, 0);
    root.add(hpBar.group);
  }

  return { root, body, alertGem, stunHalo, hpBar, isBoss };
}

export function createBombMesh(mats) {
  const root = new THREE.Group();
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 12, 10),
    new THREE.MeshStandardMaterial({ color: "#231e24", roughness: 0.45, metalness: 0.7 }),
  );
  sphere.position.y = 0.24;
  sphere.castShadow = true;
  root.add(sphere);

  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.225, 0.025, 6, 16),
    new THREE.MeshBasicMaterial({ color: "#ff6a1a" }),
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.24;
  root.add(band);

  const spark = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: mats.torchGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95,
    }),
  );
  spark.position.set(0, 0.52, 0);
  spark.scale.set(0.65, 0.65, 1);
  root.add(spark);

  return { root, sphere, spark };
}

export function createHighlightMeshes() {
  const group = new THREE.Group();

  function makeTileFrame(colorHex, fillOpacity) {
    const holder = new THREE.Group();
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(TILE_SIZE * 0.88, TILE_SIZE * 0.88),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: fillOpacity,
        depthWrite: false,
      }),
    );
    fill.rotation.x = -Math.PI / 2;
    holder.add(fill);

    const s = TILE_SIZE * 0.44;
    const thick = 0.045;
    const barMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    for (const [ex, ez, w, d] of [
      [0, -s, s * 2 + thick, thick],
      [0, s, s * 2 + thick, thick],
      [-s, 0, thick, s * 2 - thick],
      [s, 0, thick, s * 2 - thick],
    ]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, d), barMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(ex, 0.006, ez);
      holder.add(bar);
    }
    return holder;
  }

  function makeKnockbackArrow(colorHex) {
    const holder = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.46), mat);
    shaft.position.set(0, 0, 0.23);
    holder.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.24, 4), mat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, 0.56);
    holder.add(tip);
    return holder;
  }

  function makeTelegraphBeam(fromWorld, toWorld, colorHex = "#ff3b5c") {
    const delta = new THREE.Vector3().subVectors(toWorld, fromWorld);
    const len = Math.max(0.1, delta.length());
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, len, 6),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.88 }),
    );
    mesh.position.copy(fromWorld).addScaledVector(delta, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
    return mesh;
  }

  return { group, makeTileFrame, makeKnockbackArrow, makeTelegraphBeam };
}
