import * as THREE from "../vendor/three.module.min.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import * as SkeletonUtils from "../vendor/SkeletonUtils.js";
import { getTextureSet } from "./textures.js";

const MARK = new URL(import.meta.url).search;

export const ASSET_MANIFEST = {
  // Architectural & Arena GLBs (including 30-chunk Voronoi pillar_fractured)
  cathedral_arch: "../assets/arch/cathedral_arch.glb",
  flying_buttress: "../assets/arch/flying_buttress.glb",
  grand_stairs: "../assets/arch/grand_stairs.glb",
  pillar_cracked: "../assets/arch/pillar_cracked.glb",
  pillar_fractured: "../assets/arch/pillar_fractured.glb",
  pillar_intact: "../assets/arch/pillar_intact.glb",
  pillar_stump: "../assets/arch/pillar_stump.glb",
  portcullis_frame: "../assets/arch/portcullis_frame.glb",
  portcullis_gate: "../assets/arch/portcullis_gate.glb",
  rose_window: "../assets/arch/rose_window.glb",
  sea_stack: "../assets/arch/sea_stack.glb",
  seawall_parapet: "../assets/arch/seawall_parapet.glb",
  vault_rib_bay: "../assets/arch/vault_rib_bay.glb",
  viaduct_pier: "../assets/arch/viaduct_pier.glb",
  viaduct_span: "../assets/arch/viaduct_span.glb",
  weeping_angel: "../assets/arch/weeping_angel.glb",

  // Prop GLBs (including 16-chunk barricade_fractured & 12-chunk urn_fractured)
  barricade_fractured: "../assets/props/barricade_fractured.glb",
  brazier_sanctuary: "../assets/props/brazier_sanctuary.glb",
  brazier_wall: "../assets/props/brazier_wall.glb",
  chandelier_iron: "../assets/props/chandelier_iron.glb",
  gargoyle_perch: "../assets/props/gargoyle_perch.glb",
  gravestone_cross: "../assets/props/gravestone_cross.glb",
  iron_fence: "../assets/props/iron_fence.glb",
  reliquary_urn: "../assets/props/reliquary_urn.glb",
  sanctuary_bell: "../assets/props/sanctuary_bell.glb",
  shipwreck_skiff: "../assets/props/shipwreck_skiff.glb",
  storm_lantern: "../assets/props/storm_lantern.glb",
  tide_relic: "../assets/props/tide_relic.glb",
  timber_barricade: "../assets/props/timber_barricade.glb",
  urn_fractured: "../assets/props/urn_fractured.glb",
  vesper_flask_pickup: "../assets/props/vesper_flask_pickup.glb",

  // Rigged SkinnedMesh Characters + Detailed Weapons
  hero_knight: "../assets/chars/hero_knight.glb",
  hero_greatsword: "../assets/chars/hero_greatsword.glb",
  enemy_sentinel: "../assets/chars/enemy_sentinel.glb",
  sentinel_halberd: "../assets/chars/sentinel_halberd.glb",
  sentinel_shield: "../assets/chars/sentinel_shield.glb",
  enemy_wraith: "../assets/chars/enemy_wraith.glb",
  wraith_censer: "../assets/chars/wraith_censer.glb",
  enemy_reaver: "../assets/chars/enemy_reaver.glb",
  boss_odran: "../assets/chars/boss_odran.glb",
  odran_flail: "../assets/chars/odran_flail.glb",
};

const MAT_OVERRIDES = {
  stone_gothic: { metalness: 0.02, roughness: 1.0, normalScale: 1.2 },
  stone_moss: { metalness: 0.01, roughness: 1.0, normalScale: 1.25 },
  stone_wet: { metalness: 0.06, roughness: 1.0, normalScale: 1.05 },
  stone_carved: { metalness: 0.03, roughness: 1.0, normalScale: 1.3 },
  stone_cracked: {
    metalness: 0.04,
    roughness: 1.0,
    normalScale: 1.4,
    emissive: 0x60bfff,
    emissiveIntensity: 0.55,
  },
  stone_fracture_inner: { metalness: 0.01, roughness: 1.0, normalScale: 1.45 },
  wood_splinter_inner: { metalness: 0.0, roughness: 1.0, normalScale: 1.2 },
  bronze_inner: { metalness: 0.86, roughness: 1.0, normalScale: 0.9 },
  chainmail_dark: { metalness: 0.88, roughness: 1.0, normalScale: 1.15 },
  sword_rune: {
    color: 0x3ad4ff,
    metalness: 0.2,
    roughness: 0.2,
    emissive: 0x3ec8ff,
    emissiveIntensity: 0.15,
  },
  marble_pale: { metalness: 0.03, roughness: 1.0, normalScale: 0.7 },
  basalt_dark: { metalness: 0.06, roughness: 1.0, normalScale: 1.3 },
  iron_forged: { metalness: 0.88, roughness: 1.0, normalScale: 1.05 },
  bronze_gilt: { metalness: 0.9, roughness: 1.0, normalScale: 0.95 },
  armor_silver: { metalness: 0.92, roughness: 1.0, normalScale: 0.82 },
  armor_dark: { metalness: 0.84, roughness: 1.0, normalScale: 0.92 },
  armor_gold: { metalness: 0.94, roughness: 1.0, normalScale: 0.78 },
  cloth_crimson: { metalness: 0.02, roughness: 1.0, normalScale: 0.9 },
  cloth_wraith: {
    metalness: 0.04,
    roughness: 1.0,
    normalScale: 0.85,
    emissive: 0x0e3468,
    emissiveIntensity: 0.72,
  },
  wood_wet: { metalness: 0.01, roughness: 1.0, normalScale: 1.15 },
  glass_rose: {
    metalness: 0.08,
    roughness: 1.0,
    normalScale: 0.9,
    emissive: 0xffffff,
    emissiveIntensity: 2.0,
    side: THREE.DoubleSide,
  },
  flame_blue: {
    color: 0x45cbff,
    metalness: 0.0,
    roughness: 0.25,
    emissive: 0x3ec8ff,
    emissiveIntensity: 2.5,
  },
  flame_gold: {
    color: 0xffb33d,
    metalness: 0.0,
    roughness: 0.25,
    emissive: 0xffa32e,
    emissiveIntensity: 2.4,
  },
  crystal_tide: {
    color: 0x33c8ff,
    metalness: 0.18,
    roughness: 0.14,
    emissive: 0x289ed6,
    emissiveIntensity: 0.95,
  },
  eye_glow: {
    color: 0x80f0ff,
    metalness: 0.0,
    roughness: 0.2,
    emissive: 0x80f0ff,
    emissiveIntensity: 3.8,
  },
};

const upgradedMaterialCache = new Map();

function upgradeMaterial(srcMat, hasVertexColors, cloneUnique = false) {
  const matName = srcMat?.name || "stone_gothic";
  const cacheKey = `${matName}:${hasVertexColors ? 1 : 0}`;
  if (!cloneUnique && upgradedMaterialCache.has(cacheKey)) {
    return upgradedMaterialCache.get(cacheKey);
  }

  const texSet = getTextureSet(matName);
  const preset = MAT_OVERRIDES[matName] || {};

  const mat = new THREE.MeshStandardMaterial({
    name: matName,
    color: texSet ? 0xffffff : (preset.color ?? srcMat?.color?.getHex?.() ?? 0x888888),
    metalness: preset.metalness ?? srcMat?.metalness ?? 0.05,
    roughness: preset.roughness ?? srcMat?.roughness ?? 0.75,
    vertexColors: Boolean(hasVertexColors),
    side: preset.side ?? srcMat?.side ?? THREE.FrontSide,
  });

  if (texSet) {
    mat.map = texSet.map;
    mat.normalMap = texSet.normalMap;
    mat.roughnessMap = texSet.roughnessMap;
    if (preset.normalScale !== undefined) {
      mat.normalScale.set(preset.normalScale, preset.normalScale);
    }
    if (texSet.emissiveMap) {
      mat.emissiveMap = texSet.emissiveMap;
    }
  }

  if (preset.emissive !== undefined) {
    mat.emissive.setHex(preset.emissive);
    mat.emissiveIntensity = preset.emissiveIntensity ?? 1.0;
  } else if (srcMat?.emissive) {
    mat.emissive.copy(srcMat.emissive);
    mat.emissiveIntensity = srcMat.emissiveIntensity ?? 1.0;
  }

  mat.needsUpdate = true;
  if (!cloneUnique) {
    upgradedMaterialCache.set(cacheKey, mat);
  }
  return mat;
}

// Align the central stained-glass disc UVs cleanly to [0, 1] so radial glass_rose aligns inside mullions
function normalizeRoseWindowGlassUVs(mesh, materials) {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  if (!posAttr || !uvAttr || !geo.groups?.length) return;

  const indexAttr = geo.index;
  for (const grp of geo.groups) {
    const m = materials[grp.materialIndex];
    if (m?.name !== "glass_rose") continue;

    const visited = new Set();
    const end = grp.start + grp.count;
    for (let i = grp.start; i < end; i++) {
      const vi = indexAttr ? indexAttr.getX(i) : i;
      if (visited.has(vi)) continue;
      visited.add(vi);
      const x = posAttr.getX(vi);
      const y = posAttr.getY(vi);
      uvAttr.setXY(vi, 0.5 + x / 8.75, 0.5 + y / 8.75);
    }
    uvAttr.needsUpdate = true;
  }
}

function upgradeAssetHierarchy(key, root) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj.isSkinnedMesh) {
      // Skinned bounding spheres from bind pose can wrongly frustum-cull during wide lunges
      obj.frustumCulled = false;
    }

    const hasVertexColors = Boolean(obj.geometry?.attributes?.color);
    const keepUnique = key === "hero_greatsword" && obj.name.toLowerCase().includes("rune");
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => upgradeMaterial(m, hasVertexColors, keepUnique));
      if (key === "rose_window") {
        normalizeRoseWindowGlassUVs(obj, obj.material);
      }
    } else {
      obj.material = upgradeMaterial(obj.material, hasVertexColors, keepUnique);
    }
  });
}

export async function loadAllAssets(onProgress = null) {
  const loader = new GLTFLoader();
  const entries = Object.entries(ASSET_MANIFEST);
  const total = entries.length;
  const assets = Object.create(null);
  const clips = Object.create(null);
  Object.defineProperty(assets, "__clips", { value: clips, enumerable: false });

  let completed = 0;
  let cursor = 0;
  const CONCURRENCY = 6;

  async function worker() {
    while (cursor < total) {
      const idx = cursor++;
      const [key, relPath] = entries[idx];
      const url = new URL(relPath, import.meta.url).href + MARK;
      const gltf = await loader.loadAsync(url);
      const sceneGroup = gltf.scene || new THREE.Group();
      sceneGroup.name = key;
      upgradeAssetHierarchy(key, sceneGroup);
      assets[key] = sceneGroup;
      clips[key] = gltf.animations || [];
      completed += 1;
      if (onProgress) {
        onProgress(completed / total, key, completed, total);
      }
    }
  }

  const workers = [];
  for (let w = 0; w < Math.min(CONCURRENCY, total); w++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  return assets;
}

export function cloneAsset(assets, key) {
  const tpl = assets?.[key];
  if (!tpl) {
    throw new Error(`cloneAsset: unknown asset key "${key}"`);
  }
  return tpl.clone(true);
}

export function cloneCharacterBundle(assets, key) {
  const tpl = assets?.[key];
  if (!tpl) {
    throw new Error(`cloneCharacterBundle: unknown asset key "${key}"`);
  }
  const group = SkeletonUtils.clone(tpl);
  const clips = assets?.__clips?.[key] || [];
  return { group, clips };
}
