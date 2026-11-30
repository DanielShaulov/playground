import * as THREE from "./vendor/three.module.min.js";

export const TILE_SIZE = 1.05;
export const STEP_H = 0.88;
export const BASE_DEPTH = 1.65;

/** Convert grid (x, z, h) to Three.js world coordinates centered around (2, 2). */
export function gridToWorld(x, z, h = 0) {
  return new THREE.Vector3((x - 2) * TILE_SIZE, h * STEP_H, (z - 2) * TILE_SIZE);
}

/**
 * Create a subtly beveled extruded box so every stone edge catches light cleanly.
 */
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
  // ExtrudeGeometry extrudes along +Z; rotate so extrusion is along +Y and centered
  geo.rotateX(-Math.PI / 2);
  geo.center();

  // Normalize top/bottom UVs to [0..1] so flagstone borders and carved runes sit centered
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const sizeX = Math.max(0.001, bb.max.x - bb.min.x);
  const sizeZ = Math.max(0.001, bb.max.z - bb.min.z);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - bb.min.x) / sizeX;
    const v = (pos.getZ(i) - bb.min.z) / sizeZ;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Build a multi-course chamfered stone column from y = -BASE_DEPTH up to topY.
 */
function addStoneColumn(parent, wx, wz, topY, mats, isCliff = false) {
  const totalH = topY + BASE_DEPTH;

  if (isCliff) {
    // Tapered craggy cliff pillar overhanging the abyss!
    const geo = new THREE.CylinderGeometry(TILE_SIZE * 0.62, TILE_SIZE * 0.44, totalH + 0.35, 7, 4);
    // Perturb vertices deterministically for sculpted rock crags
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      if (vy > totalH * 0.42) continue; // keep top flat for walking
      const n = Math.sin(vx * 7.3 + vy * 3.1 + wx * 2.1) * Math.cos(vz * 6.7 + wz * 1.9);
      pos.setX(i, vx * (1 + n * 0.14));
      pos.setZ(i, vz * (1 - n * 0.12));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mats.cliff);
    mesh.position.set(wx, topY - (totalH + 0.35) / 2 - 0.04, wz);
    mesh.rotation.y = (wx + wz) * 0.5;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);

    // Mossy stone cap slab
    const cap = new THREE.Mesh(
      createBeveledSlab(TILE_SIZE * 0.96, 0.16, TILE_SIZE * 0.96, 0.04),
      mats.stoneTop,
    );
    cap.position.set(wx, topY - 0.08, wz);
    cap.castShadow = true;
    cap.receiveShadow = true;
    parent.add(cap);
    return;
  }

  // Main textured masonry shaft
  const shaftH = Math.max(0.2, totalH - 0.14);
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(TILE_SIZE * 0.97, shaftH, TILE_SIZE * 0.97),
    mats.stoneSide,
  );
  shaft.position.set(wx, -BASE_DEPTH + shaftH / 2, wz);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  parent.add(shaft);

  // Subtle decorative stone quoins / corner stones protruding slightly
  const courses = Math.max(2, Math.round(shaftH / 0.65));
  for (let c = 0; c < courses; c++) {
    const cy = -BASE_DEPTH + (c + 0.5) * (shaftH / courses);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(
        TILE_SIZE * (c % 2 === 0 ? 1.0 : 0.985),
        (shaftH / courses) * 0.42,
        TILE_SIZE * (c % 2 === 0 ? 0.985 : 1.0),
      ),
      mats.stoneSide,
    );
    band.position.set(wx, cy, wz);
    band.receiveShadow = true;
    parent.add(band);
  }
}

/**
 * Add top cap slab according to tile type + architectural details.
 */
function addTileCap(parent, tile, wx, wz, topY, mats, runeMaterials) {
  const { type } = tile;

  if (type === "wood" || type === "wood_balcony") {
    // Individual wooden planks laid side-by-side!
    const plankCount = 5;
    const pw = (TILE_SIZE * 0.96) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const plank = new THREE.Mesh(
        createBeveledSlab(pw - 0.02, 0.14, TILE_SIZE * 0.98, 0.02),
        i % 2 === 0 ? mats.wood : mats.darkWood,
      );
      plank.position.set(wx - (TILE_SIZE * 0.96) / 2 + pw * (i + 0.5), topY - 0.07, wz);
      plank.castShadow = true;
      plank.receiveShadow = true;
      parent.add(plank);
    }
    // Cross timber beam underneath balcony edge
    if (type === "wood_balcony") {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 1.04, 0.14, 0.16),
        mats.darkWood,
      );
      beam.position.set(wx, topY - 0.2, wz + TILE_SIZE * 0.4);
      beam.castShadow = true;
      parent.add(beam);
    }
    if (tile.underDoor) {
      addRecessedCastleDoor(parent, wx, wz + TILE_SIZE * 0.48, topY - STEP_H, mats);
    }
    return;
  }

  if (type === "wood_stairs") {
    // Sloped wooden flight connecting h=0 (front, +z) to h=1 (back, -z)
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sy = topY - STEP_H + t * STEP_H;
      const sz = wz + TILE_SIZE * 0.48 - t * TILE_SIZE * 0.96;
      const tread = new THREE.Mesh(
        createBeveledSlab(TILE_SIZE * 0.94, 0.11, TILE_SIZE / steps + 0.04, 0.018),
        i % 2 === 0 ? mats.wood : mats.darkWood,
      );
      tread.position.set(wx, sy, sz);
      tread.castShadow = true;
      tread.receiveShadow = true;
      parent.add(tread);
    }
    // Side timber stringers
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.18, TILE_SIZE * 1.32),
        mats.darkWood,
      );
      beam.position.set(wx + side * (TILE_SIZE * 0.45), topY - STEP_H * 0.5, wz);
      beam.rotation.x = Math.atan2(STEP_H, TILE_SIZE);
      beam.castShadow = true;
      parent.add(beam);
    }
    return;
  }

  if (type === "spiral_stairs") {
    // Sculpted 3D spiral stone staircase winding up around a central column!
    const colH = STEP_H * 2.25;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, colH, 10), mats.stoneSide);
    col.position.set(wx - 0.08, topY - STEP_H + colH / 2 - 0.1, wz - 0.08);
    col.castShadow = true;
    col.receiveShadow = true;
    parent.add(col);

    const treads = 11;
    for (let i = 0; i < treads; i++) {
      const frac = i / (treads - 1);
      const angle = 0.2 + frac * Math.PI * 1.45;
      const treadY = topY - STEP_H + 0.08 + frac * (STEP_H * 1.82);
      const tread = new THREE.Mesh(createBeveledSlab(0.58, 0.12, 0.26, 0.022), mats.stoneTop);
      tread.position.set(
        wx - 0.08 + Math.cos(angle) * 0.3,
        treadY,
        wz - 0.08 + Math.sin(angle) * 0.3,
      );
      tread.rotation.y = -angle;
      tread.castShadow = true;
      tread.receiveShadow = true;
      parent.add(tread);
    }
    return;
  }

  // Standard stone / rune / wall cap
  const mat =
    type === "summit_rune"
      ? mats.summitRuneTop
      : type === "rune_decor"
        ? mats.runeDecorTop
        : mats.stoneTop;

  if (type === "summit_rune" || type === "rune_decor") {
    runeMaterials.push({ mat, isSummit: type === "summit_rune" });
  }

  const cap = new THREE.Mesh(
    createBeveledSlab(TILE_SIZE * 0.99, 0.16, TILE_SIZE * 0.99, 0.036),
    mat,
  );
  cap.position.set(wx, topY - 0.08, wz);
  cap.castShadow = true;
  cap.receiveShadow = true;
  parent.add(cap);

  // Summit beacon soft glow halo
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
    glow.position.set(wx, topY + 0.28, wz);
    glow.scale.set(1.35, 1.35, 1);
    parent.add(glow);
  }
}

/**
 * Recessed castle doorway nestled beneath the upper wooden walkway.
 */
function addRecessedCastleDoor(parent, wx, wz, floorY, mats) {
  const group = new THREE.Group();
  group.position.set(wx, floorY, wz);

  const frame = new THREE.Mesh(createBeveledSlab(0.68, 0.78, 0.16, 0.03), mats.stoneSide);
  frame.position.set(0, 0.39, 0);
  frame.castShadow = true;
  group.add(frame);

  const door = new THREE.Mesh(createBeveledSlab(0.5, 0.66, 0.1, 0.015), mats.darkWood);
  door.position.set(0, 0.34, 0.05);
  group.add(door);

  // Iron door ring handle
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 8, 14), mats.iron);
  ring.position.set(0.11, 0.34, 0.12);
  group.add(ring);

  parent.add(group);
}

/**
 * Individual stone battlements/merlons along upper tower rims.
 */
function addBattlements(parent, tile, wx, wz, topY, mats) {
  if (!tile.battlements) return;
  for (const edge of tile.battlements) {
    for (let i = 0; i < 2; i++) {
      const offset = (i === 0 ? -0.26 : 0.26) * TILE_SIZE;
      const m = new THREE.Mesh(
        createBeveledSlab(0.32, 0.34 + (i % 2) * 0.03, 0.26, 0.035),
        mats.stoneSide,
      );
      if (edge === "z-") {
        m.position.set(wx + offset, topY + 0.16, wz - TILE_SIZE * 0.36);
      } else if (edge === "x-") {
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

/**
 * Wooden fence posts & rails along the cliffside overhang.
 */
function addFence(parent, tile, wx, wz, topY, mats) {
  if (!tile.fence) return;
  for (const edge of tile.fence) {
    const fGroup = new THREE.Group();
    fGroup.position.set(wx, topY, wz);
    if (edge === "x+") fGroup.rotation.y = -Math.PI / 2;
    else if (edge === "z-") fGroup.rotation.y = Math.PI;

    for (const px of [-0.34, 0.0, 0.34]) {
      const post = new THREE.Mesh(createBeveledSlab(0.09, 0.38, 0.09, 0.015), mats.darkWood);
      post.position.set(px, 0.19, TILE_SIZE * 0.44);
      post.rotation.z = px * 0.08;
      post.castShadow = true;
      fGroup.add(post);
    }
    for (const ry of [0.16, 0.3]) {
      const rail = new THREE.Mesh(createBeveledSlab(0.84, 0.06, 0.05, 0.01), mats.wood);
      rail.position.set(0, ry, TILE_SIZE * 0.44);
      rail.castShadow = true;
      fGroup.add(rail);
    }
    parent.add(fGroup);
  }
}

/**
 * Tiny sculpted moss cushions tucked along ledges and cliff corners.
 */
function addMossTufts(parent, wx, wz, topY, mats, seed) {
  const count = seed % 2 === 0 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const a = (seed * 1.7 + i * 2.4) % (Math.PI * 2);
    const r = 0.08 + ((seed + i) % 3) * 0.025;
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mats.moss);
    puff.scale.set(1.3, 0.55, 1.15);
    puff.position.set(
      wx + Math.cos(a) * TILE_SIZE * 0.38,
      topY + r * 0.25,
      wz + Math.sin(a) * TILE_SIZE * 0.38,
    );
    puff.receiveShadow = true;
    parent.add(puff);
  }
}

/**
 * Wall-mounted flickering iron torch sconce + PointLight + glow billboard.
 */
function addTorch(parent, spec, mats, torchesOut) {
  const pos = new THREE.Vector3(
    (spec.x - 2) * TILE_SIZE,
    spec.y * STEP_H,
    (spec.z - 2) * TILE_SIZE,
  );
  const group = new THREE.Group();
  group.position.copy(pos);

  // Iron sconce bracket
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.18), mats.iron);
  group.add(bracket);

  // Torch wooden stick angled slightly outward
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.34, 7), mats.darkWood);
  stick.position.set(spec.nx * 0.08, 0.12, spec.nz * 0.08);
  stick.rotation.z = -spec.nx * 0.25;
  stick.rotation.x = spec.nz * 0.25;
  group.add(stick);

  const flamePos = new THREE.Vector3(spec.nx * 0.12, 0.31, spec.nz * 0.12);

  // Layered glowing flame mesh
  const flameOuter = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.22, 8),
    new THREE.MeshBasicMaterial({ color: "#ff9a2e" }),
  );
  flameOuter.position.copy(flamePos);
  group.add(flameOuter);

  const flameInner = new THREE.Mesh(
    new THREE.ConeGeometry(0.042, 0.14, 7),
    new THREE.MeshBasicMaterial({ color: "#fff8c4" }),
  );
  flameInner.position.set(flamePos.x, flamePos.y - 0.02, flamePos.z);
  group.add(flameInner);

  // Soft additive warm glow sprite
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: mats.torchGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.85,
    }),
  );
  sprite.position.copy(flamePos);
  sprite.scale.set(0.95, 0.95, 1);
  group.add(sprite);

  // Real warm PointLight!
  const light = new THREE.PointLight("#ff9838", 3.4, 5.2, 1.65);
  light.position.set(flamePos.x + spec.nx * 0.12, flamePos.y + 0.08, flamePos.z + spec.nz * 0.12);
  group.add(light);

  parent.add(group);
  torchesOut.push({
    light,
    flameOuter,
    flameInner,
    sprite,
    worldPos: pos.clone().add(flamePos),
    phase: spec.x * 3.1 + spec.z * 5.7,
  });
}

/**
 * Build the complete Floor 1 3D cutaway tower diorama.
 */
export function buildTowerDiorama(floor, mats) {
  const root = new THREE.Group();
  const pickables = [];
  const torches = [];
  const runeMaterials = [];

  for (let idx = 0; idx < floor.tiles.length; idx++) {
    const tile = floor.tiles[idx];
    const p = gridToWorld(tile.x, tile.z, tile.h);
    const isCliff = tile.type === "cliff";

    if (tile.type !== "wood_stairs") {
      addStoneColumn(root, p.x, p.z, p.y, mats, isCliff);
    } else {
      // Lower support masonry underneath wooden staircase
      addStoneColumn(root, p.x, p.z, p.y - STEP_H, mats, false);
    }

    addTileCap(root, tile, p.x, p.z, p.y, mats, runeMaterials);
    addBattlements(root, tile, p.x, p.z, p.y, mats);
    addFence(root, tile, p.x, p.z, p.y, mats);

    if (tile.type === "stone" || tile.type === "cliff" || tile.type === "wall") {
      addMossTufts(root, p.x, p.z, p.y, mats, idx + tile.x * 3 + tile.z * 7);
    }

    // Raycast hit target for every walkable tile
    if (tile.type !== "wall") {
      const hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.98, 0.24, TILE_SIZE * 0.98),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.set(p.x, p.y - 0.04, p.z);
      hitMesh.userData = { tile: { x: tile.x, z: tile.z, h: tile.h } };
      root.add(hitMesh);
      pickables.push(hitMesh);
    }
  }

  // Wall torches
  for (const t of floor.torches) {
    addTorch(root, t, mats, torches);
  }

  return { root, pickables, torches, runeMaterials };
}

/**
 * Stylized Captain-Toad-proportioned 3D Lantern Knight with glowing handheld lantern & curved shield.
 */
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
  const skinMat = new THREE.MeshStandardMaterial({
    color: "#f4c29f",
    roughness: 0.72,
  });
  const tunicMat = new THREE.MeshStandardMaterial({
    color: "#8c4a2b",
    roughness: 0.85,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#e6b34c",
    roughness: 0.32,
    metalness: 0.78,
  });

  // Chunky boots
  for (const sx of [-0.11, 0.11]) {
    const boot = new THREE.Mesh(createBeveledSlab(0.14, 0.14, 0.19, 0.03), darkSteelMat);
    boot.position.set(sx, 0.07, 0.02);
    boot.castShadow = true;
    body.add(boot);
  }

  // Armored torso + leather belt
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

  // Rounded pauldrons
  for (const sx of [-0.21, 0.21]) {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), steelMat);
    pauldron.scale.set(1, 0.85, 1);
    pauldron.position.set(sx, 0.39, 0);
    pauldron.castShadow = true;
    body.add(pauldron);
  }

  // Cute round head peeking inside open-faced helmet
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.175, 14, 12), skinMat);
  face.position.set(0, 0.56, 0.02);
  face.castShadow = true;
  body.add(face);

  // Expressive dark eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: "#1d1a24" });
  for (const ex of [-0.06, 0.06]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 8, 8), eyeMat);
    eye.position.set(ex, 0.56, 0.185);
    body.add(eye);
  }

  // Domed knight helmet with brow rim & crest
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

  // Curved Heater Shield on right arm (+x)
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

  // Glowing Handheld Lantern in left hand (-x)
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
  lanternGlow.scale.set(0.72, 0.72, 1);
  lanternGroup.add(lanternGlow);

  // Dynamic moving lantern PointLight that illuminates nearby stone walls!
  const lanternLight = new THREE.PointLight("#ffad42", 4.2, 5.0, 1.5);
  lanternLight.position.set(0, 0.12, 0.1);
  lanternGroup.add(lanternLight);

  body.add(lanternGroup);

  return { root, body, shieldGroup, lanternGroup, lanternLight, lanternGlow };
}

/**
 * Expressive stylized 3D Goblin Guard with pointed ears, eyes, tunic, and wooden club.
 */
export function createGoblinMesh(mats) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skinMat = new THREE.MeshStandardMaterial({
    color: "#739e37",
    roughness: 0.72,
  });
  const tunicMat = new THREE.MeshStandardMaterial({
    color: "#6b472a",
    roughness: 0.88,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: "#2b2520",
    roughness: 0.9,
  });

  // Boots
  for (const sx of [-0.09, 0.09]) {
    const boot = new THREE.Mesh(createBeveledSlab(0.11, 0.11, 0.15, 0.025), darkMat);
    boot.position.set(sx, 0.055, 0.02);
    boot.castShadow = true;
    body.add(boot);
  }

  // Tunic body
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.26, 9), tunicMat);
  torso.position.y = 0.22;
  torso.castShadow = true;
  body.add(torso);

  // Slightly oversized chunky goblin head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), skinMat);
  head.scale.set(1.06, 0.92, 1.0);
  head.position.set(0, 0.45, 0.02);
  head.castShadow = true;
  body.add(head);

  // Long pointy ears!
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.21, 6), skinMat);
    ear.position.set(side * 0.22, 0.46, 0);
    ear.rotation.z = -side * (Math.PI * 0.44);
    ear.castShadow = true;
    body.add(ear);
  }

  // Fierce yellow eyes + pupils + grumpy brow
  const eyeWhite = new THREE.MeshBasicMaterial({ color: "#fef08a" });
  const pupilMat = new THREE.MeshBasicMaterial({ color: "#18181b" });
  for (const ex of [-0.06, 0.06]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), eyeWhite);
    eye.position.set(ex, 0.46, 0.155);
    body.add(eye);
    const pup = new THREE.Mesh(new THREE.SphereGeometry(0.017, 6, 6), pupilMat);
    pup.position.set(ex, 0.46, 0.182);
    body.add(pup);
  }

  // Stubby goblin nose
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.08, 6), skinMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.42, 0.19);
  body.add(nose);

  // Wooden club in right hand
  const club = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.022, 0.34, 7), mats.darkWood);
  club.position.set(0.22, 0.28, 0.1);
  club.rotation.x = 0.55;
  club.rotation.z = -0.25;
  club.castShadow = true;
  body.add(club);

  // Danger telegraph '!' diamond floating above head when adjacent to knight
  const alertGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.085, 0),
    new THREE.MeshBasicMaterial({ color: "#ff445a" }),
  );
  alertGem.scale.set(0.85, 1.35, 0.85);
  alertGem.position.set(0, 0.85, 0);
  alertGem.visible = false;
  root.add(alertGem);

  return { root, body, alertGem };
}

/**
 * Build luminous tactical tile highlight overlay + 3D knockback arrow for SHOVE previews.
 */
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

    // Crisp luminous perimeter ring
    const s = TILE_SIZE * 0.44;
    const thick = 0.045;
    const barMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const edges = [
      [0, -s, s * 2 + thick, thick],
      [0, s, s * 2 + thick, thick],
      [-s, 0, thick, s * 2 - thick],
      [s, 0, thick, s * 2 - thick],
    ];
    for (const [ex, ez, w, d] of edges) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, d), barMat);
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(ex, 0.005, ez);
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

  return { group, makeTileFrame, makeKnockbackArrow };
}
