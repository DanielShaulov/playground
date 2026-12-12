#!/usr/bin/env node
/**
 * Standalone GLB Asset Verifier for Vesper Tide.
 *
 * Checks all 41 expected GLBs (16 arch + 15 props + 10 chars):
 *  - Valid GLB v2 binary header ('glTF', version 2) & JSON/BIN chunks
 *  - Non-empty meshes & triangle counts
 *  - Finite accessor min/max bounds & finite POSITION vertex floats
 *  - Total bundle size <= 24 MB (Voronoi fractures + SkinnedMesh rigs)
 *  - Grounded world-space minY within [-0.25, 0.25] (with explicit exceptions
 *    for hanging ceiling fixtures, wall-mounted/floating props, & weapon grips)
 *  - Required skeletal joints & baked animation clips on character GLBs
 *
 * Usage:
 *   node tools/blender/verify_assets.mjs                  # Require all 41 GLBs
 *   node tools/blender/verify_assets.mjs --partial        # Check existing GLBs
 *   node tools/blender/verify_assets.mjs --arch-props-only # Require all 31 arch+props
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const ASSETS_DIR = path.join(REPO_ROOT, "games", "vesper-tide", "assets");

const MAX_BUNDLE_BYTES = 24 * 1024 * 1024; // 24 MB
const GLTF_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

const ARCH_FILES = [
  "cathedral_arch.glb",
  "flying_buttress.glb",
  "rose_window.glb",
  "vault_rib_bay.glb",
  "weeping_angel.glb",
  "pillar_intact.glb",
  "pillar_cracked.glb",
  "pillar_fractured.glb",
  "pillar_stump.glb",
  "portcullis_frame.glb",
  "portcullis_gate.glb",
  "viaduct_span.glb",
  "viaduct_pier.glb",
  "grand_stairs.glb",
  "seawall_parapet.glb",
  "sea_stack.glb",
];

const PROP_FILES = [
  "barricade_fractured.glb",
  "brazier_sanctuary.glb",
  "brazier_wall.glb",
  "sanctuary_bell.glb",
  "chandelier_iron.glb",
  "reliquary_urn.glb",
  "urn_fractured.glb",
  "shipwreck_skiff.glb",
  "gargoyle_perch.glb",
  "iron_fence.glb",
  "gravestone_cross.glb",
  "storm_lantern.glb",
  "timber_barricade.glb",
  "vesper_flask_pickup.glb",
  "tide_relic.glb",
];

const CHAR_FILES = [
  "hero_knight.glb",
  "boss_odran.glb",
  "enemy_sentinel.glb",
  "enemy_wraith.glb",
  "enemy_reaver.glb",
  "hero_greatsword.glb",
  "odran_flail.glb",
  "sentinel_halberd.glb",
  "sentinel_shield.glb",
  "wraith_censer.glb",
];

/** Exceptions to minY in [-0.25, 0.25] with explicit architectural/rigging reasons */
const MIN_Y_EXCEPTIONS = {
  "arch/rose_window.glb": "wall-mounted centered rose frame (placed at roseWindowPos.y=10.6)",
  "props/brazier_wall.glb": "wall-mounted bracket sconce centered at mount plate",
  "props/sanctuary_bell.glb": "ceiling-hung bell suspended from timber yoke (bellPos.y=12.2)",
  "props/chandelier_iron.glb": "ceiling-hung wrought-iron chandelier suspended from top chain hook",
  "props/storm_lantern.glb": "hanging storm lantern suspended from top ring",
  "props/tide_relic.glb": "floating sigil medallion centered at origin",
  "chars/hero_greatsword.glb": "weapon grip origin",
  "chars/odran_flail.glb": "weapon grip origin",
  "chars/sentinel_halberd.glb": "weapon grip origin",
  "chars/sentinel_shield.glb": "shield grip origin",
  "chars/wraith_censer.glb": "weapon grip origin",
};

const CORE_RIG_BONES = [
  "root",
  "pelvis",
  "spine_01",
  "chest",
  "head",
  "cape_L",
  "cape_C",
  "cape_R",
  "upper_arm_L",
  "forearm_L",
  "hand_L",
  "shield_L",
  "upper_arm_R",
  "forearm_R",
  "hand_R",
  "weapon_R",
  "thigh_L",
  "shin_L",
  "foot_L",
  "thigh_R",
  "shin_R",
  "foot_R",
];

/** Required skeletal / socket / hierarchy nodes for character & weapon GLBs */
const REQUIRED_CHAR_NODES = {
  "hero_knight.glb": CORE_RIG_BONES,
  "boss_odran.glb": CORE_RIG_BONES,
  "enemy_sentinel.glb": CORE_RIG_BONES,
  "enemy_reaver.glb": CORE_RIG_BONES,
  "enemy_wraith.glb": [...CORE_RIG_BONES, "robe_01", "robe_02", "robe_03"],
  "hero_greatsword.glb": ["root", "greatsword", "greatsword_runes"],
  "odran_flail.glb": ["root", "flail_staff", "flail_chain_1", "flail_chain_2", "flail_head"],
  "sentinel_halberd.glb": ["root", "halberd"],
  "sentinel_shield.glb": ["root", "shield"],
  "wraith_censer.glb": ["root", "censer"],
};

const REQUIRED_ANIM_CLIPS = {
  "hero_knight.glb": [
    "idle",
    "walk",
    "run",
    "attack_1",
    "attack_2",
    "attack_3",
    "cleave",
    "dash",
    "parry",
    "hurt",
    "death",
  ],
  "boss_odran.glb": [
    "idle",
    "walk",
    "flail_slam",
    "ring_cast",
    "bell_charge",
    "kneel_stagger",
    "death",
  ],
  "enemy_sentinel.glb": ["idle", "walk", "windup", "attack", "stagger", "death"],
  "enemy_reaver.glb": ["idle", "walk", "windup", "attack", "stagger", "death"],
  "enemy_wraith.glb": ["idle", "float_move", "cast", "stagger", "death"],
};

// ---------------------------------------------------------------------------
// Matrix & GLB Helpers
// ---------------------------------------------------------------------------

function mulMat4(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) {
        s += a[k * 4 + r] * b[c * 4 + k];
      }
      out[c * 4 + r] = s;
    }
  }
  return out;
}

function nodeToMat4(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) {
    return node.matrix;
  }
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];

  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function transformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

function parseGLB(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) {
    throw new Error(`File too small (${buf.length} bytes)`);
  }
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLen = buf.readUInt32LE(8);
  if (magic !== GLTF_MAGIC) {
    throw new Error(`Invalid GLB magic 0x${magic.toString(16)} (expected 'glTF')`);
  }
  if (version !== 2) {
    throw new Error(`Unsupported glTF version ${version} (expected 2)`);
  }
  if (totalLen !== buf.length) {
    throw new Error(`Header length ${totalLen} != file size ${buf.length}`);
  }

  let offset = 12;
  let json = null;
  let binChunk = null;

  while (offset < buf.length) {
    if (offset + 8 > buf.length) {
      throw new Error(`Truncated chunk header at byte ${offset}`);
    }
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLen;
    if (dataEnd > buf.length) {
      throw new Error(`Chunk overflows file (${dataEnd} > ${buf.length})`);
    }
    if (chunkType === CHUNK_JSON) {
      json = JSON.parse(buf.subarray(dataStart, dataEnd).toString("utf8"));
    } else if (chunkType === CHUNK_BIN) {
      binChunk = buf.subarray(dataStart, dataEnd);
    }
    offset = dataEnd;
  }

  if (!json) {
    throw new Error("Missing JSON chunk");
  }
  return { byteLength: buf.length, json, binChunk };
}

function checkVertexPositionsFinite(json, binChunk, accessorIdx) {
  const acc = json.accessors?.[accessorIdx];
  if (!acc) throw new Error(`Missing accessor ${accessorIdx}`);
  if (
    !Array.isArray(acc.min) ||
    !Array.isArray(acc.max) ||
    acc.min.length < 3 ||
    acc.max.length < 3
  ) {
    throw new Error(`Accessor ${accessorIdx} missing min/max bounds`);
  }
  for (let i = 0; i < 3; i++) {
    if (!Number.isFinite(acc.min[i]) || !Number.isFinite(acc.max[i])) {
      throw new Error(`Non-finite accessor bounds on accessor ${accessorIdx}`);
    }
  }
  if (acc.min[0] > acc.max[0] || acc.min[1] > acc.max[1] || acc.min[2] > acc.max[2]) {
    throw new Error(`Inverted accessor bounds on accessor ${accessorIdx}`);
  }

  if (
    binChunk &&
    acc.bufferView !== undefined &&
    acc.componentType === 5126 &&
    acc.type === "VEC3"
  ) {
    const bv = json.bufferViews?.[acc.bufferView];
    if (!bv) throw new Error(`Missing bufferView ${acc.bufferView}`);
    const stride = bv.byteStride || 12;
    const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    for (let i = 0; i < acc.count; i++) {
      const p = base + i * stride;
      if (p + 12 > binChunk.length) {
        throw new Error(`Accessor ${accessorIdx} vertex ${i} overflows BIN chunk`);
      }
      const x = binChunk.readFloatLE(p);
      const y = binChunk.readFloatLE(p + 4);
      const z = binChunk.readFloatLE(p + 8);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error(`Non-finite vertex position at index ${i}`);
      }
    }
  }
}

function verifyAsset(category, filename) {
  const relPath = `${category}/${filename}`;
  const fullPath = path.join(ASSETS_DIR, category, filename);
  if (!fs.existsSync(fullPath)) {
    return { relPath, missing: true, ok: false, errors: ["File missing"] };
  }

  const errors = [];
  let parsed;
  try {
    parsed = parseGLB(fullPath);
  } catch (err) {
    return { relPath, missing: false, ok: false, errors: [err.message] };
  }

  const { byteLength, json, binChunk } = parsed;
  const meshes = json.meshes || [];
  if (meshes.length === 0) {
    errors.push("No meshes found in GLB");
  }

  let totalTris = 0;
  let primCount = 0;
  const checkedAccessors = new Set();

  for (const mesh of meshes) {
    for (const prim of mesh.primitives || []) {
      primCount++;
      const posIdx = prim.attributes?.POSITION;
      if (posIdx === undefined) {
        errors.push(`Mesh "${mesh.name || "?"}" primitive missing POSITION attribute`);
        continue;
      }
      if (!checkedAccessors.has(posIdx)) {
        checkedAccessors.add(posIdx);
        try {
          checkVertexPositionsFinite(json, binChunk, posIdx);
        } catch (err) {
          errors.push(err.message);
        }
      }
      if (prim.indices !== undefined) {
        const idxAcc = json.accessors?.[prim.indices];
        totalTris += (idxAcc?.count || 0) / 3;
      } else {
        const posAcc = json.accessors?.[posIdx];
        totalTris += (posAcc?.count || 0) / 3;
      }
    }
  }

  if (primCount === 0 || totalTris <= 0) {
    errors.push(`Empty geometry (primitives=${primCount}, triangles=${totalTris})`);
  }

  // Compute true world-space AABB across scene hierarchy
  const worldMin = [Infinity, Infinity, Infinity];
  const worldMax = [-Infinity, -Infinity, -Infinity];
  const sceneIdx = json.scene ?? 0;
  const rootNodes = json.scenes?.[sceneIdx]?.nodes || (json.nodes?.length ? [0] : []);
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  function visitNode(nodeIdx, parentM) {
    const node = json.nodes?.[nodeIdx];
    if (!node) return;
    const m = mulMat4(parentM, nodeToMat4(node));
    if (node.mesh !== undefined) {
      const mesh = meshes[node.mesh];
      for (const prim of mesh?.primitives || []) {
        const posAcc = json.accessors?.[prim.attributes?.POSITION];
        if (!posAcc?.min || !posAcc?.max) continue;
        for (let bx = 0; bx < 2; bx++) {
          for (let by = 0; by < 2; by++) {
            for (let bz = 0; bz < 2; bz++) {
              const pt = transformPoint(m, [
                bx ? posAcc.max[0] : posAcc.min[0],
                by ? posAcc.max[1] : posAcc.min[1],
                bz ? posAcc.max[2] : posAcc.min[2],
              ]);
              for (let i = 0; i < 3; i++) {
                worldMin[i] = Math.min(worldMin[i], pt[i]);
                worldMax[i] = Math.max(worldMax[i], pt[i]);
              }
            }
          }
        }
      }
    }
    for (const childIdx of node.children || []) {
      visitNode(childIdx, m);
    }
  }

  for (const r of rootNodes) {
    visitNode(r, ident);
  }

  if (!Number.isFinite(worldMin[1]) || !Number.isFinite(worldMax[1])) {
    errors.push("Could not resolve finite world bounding box");
  } else {
    const exceptionReason = MIN_Y_EXCEPTIONS[relPath];
    if (!exceptionReason) {
      if (worldMin[1] < -0.25 || worldMin[1] > 0.25) {
        errors.push(`Grounded asset minY=${worldMin[1].toFixed(3)} outside [-0.25, 0.25]`);
      }
    }
  }

  // Required skeletal / hierarchy node & animation clip check for character & weapon GLBs
  if (category === "chars") {
    const requiredNodes = REQUIRED_CHAR_NODES[filename] || [];
    const presentNames = new Set((json.nodes || []).map((n) => n.name).filter(Boolean));
    const missingNodes = requiredNodes.filter((name) => !presentNames.has(name));
    if (missingNodes.length > 0) {
      errors.push(`Missing skeletal/socket nodes: ${missingNodes.join(", ")}`);
    }
    const reqClips = REQUIRED_ANIM_CLIPS[filename];
    if (reqClips) {
      if ((json.skins?.length || 0) < 1) {
        errors.push("Missing SkinnedMesh skin binding (json.skins empty)");
      }
      const presentClips = new Set((json.animations || []).map((a) => a.name).filter(Boolean));
      const missingClips = reqClips.filter((c) => !presentClips.has(c));
      if (missingClips.length > 0) {
        errors.push(`Missing animation clips: ${missingClips.join(", ")}`);
      }
    }
  }

  return {
    relPath,
    missing: false,
    ok: errors.length === 0,
    byteLength,
    tris: Math.round(totalTris),
    minY: worldMin[1],
    size: [worldMax[0] - worldMin[0], worldMax[1] - worldMin[1], worldMax[2] - worldMin[2]],
    exception: MIN_Y_EXCEPTIONS[relPath] || null,
    errors,
  };
}

// ---------------------------------------------------------------------------
// Main Runner
// ---------------------------------------------------------------------------

const args = new Set(process.argv.slice(2));
const partialMode = args.has("--partial");
const archPropsOnly = args.has("--arch-props-only");

const manifest = [
  ...ARCH_FILES.map((f) => ["arch", f]),
  ...PROP_FILES.map((f) => ["props", f]),
  ...(archPropsOnly ? [] : CHAR_FILES.map((f) => ["chars", f])),
];

const results = [];
let totalBytes = 0;
const bytesByCat = { arch: 0, props: 0, chars: 0 };
let failedCount = 0;
let missingCount = 0;
let checkedCount = 0;

for (const [cat, file] of manifest) {
  const res = verifyAsset(cat, file);
  results.push({ cat, ...res });
  if (res.missing) {
    missingCount++;
    if (!partialMode) {
      failedCount++;
      console.error(`FAIL  ${res.relPath.padEnd(32)} MISSING`);
    } else {
      console.log(`SKIP  ${res.relPath.padEnd(32)} (not generated yet, --partial)`);
    }
    continue;
  }

  checkedCount++;
  totalBytes += res.byteLength;
  bytesByCat[cat] += res.byteLength;

  if (!res.ok) {
    failedCount++;
    console.error(`FAIL  ${res.relPath.padEnd(32)} ${res.errors.join("; ")}`);
  } else {
    const kb = `${(res.byteLength / 1024).toFixed(1)}K`.padStart(7);
    const tris = `tris:${res.tris}`.padEnd(10);
    const minY = `minY:${res.minY.toFixed(2)}`.padEnd(11);
    const dims = `size:[${res.size.map((v) => v.toFixed(2)).join(",")}]`;
    const note = res.exception ? ` [${res.exception}]` : "";
    console.log(`PASS  ${res.relPath.padEnd(32)} ${kb}  ${tris}  ${minY}  ${dims}${note}`);
  }
}

console.log("\n--- Summary ---");
console.log(
  `Expected: ${manifest.length} | Checked: ${checkedCount} | Missing: ${missingCount} | Failed: ${failedCount}`,
);
console.log(
  `Sizes: arch=${(bytesByCat.arch / (1024 * 1024)).toFixed(2)} MB, ` +
    `props=${(bytesByCat.props / (1024 * 1024)).toFixed(2)} MB, ` +
    `chars=${(bytesByCat.chars / (1024 * 1024)).toFixed(2)} MB, ` +
    `total=${(totalBytes / (1024 * 1024)).toFixed(2)} MB (limit 24.00 MB)`,
);

if (checkedCount === 0) {
  console.error("ERROR: No GLB assets were found to verify.");
  process.exit(1);
}
if (totalBytes > MAX_BUNDLE_BYTES) {
  console.error(
    `ERROR: Total bundle size ${(totalBytes / (1024 * 1024)).toFixed(2)} MB exceeds 24.00 MB limit.`,
  );
  process.exit(1);
}
if (failedCount > 0) {
  process.exit(1);
}
console.log("ALL CHECKS PASSED.");
