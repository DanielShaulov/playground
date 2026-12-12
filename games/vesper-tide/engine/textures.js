import * as THREE from "../vendor/three.module.min.js";

let TEX_SIZE = 1024;
let MASK = TEX_SIZE - 1;
let ANISO = 8;
const textureCache = new Map();

export function initTextures({ resolution = 1024, anisotropy = 8 } = {}) {
  const next = resolution >= 1024 ? 1024 : 512;
  if (next !== TEX_SIZE) {
    textureCache.clear();
  }
  TEX_SIZE = next;
  MASK = TEX_SIZE - 1;
  ANISO = Math.max(1, anisotropy || 4);
}

// Fast deterministic periodic hash for tileable 2D value noise
function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

// Tileable periodic 2D value noise on [0, TEX_SIZE)
function periodicNoise(x, y, period, seed) {
  const fx = (x / TEX_SIZE) * period;
  const fy = (y / TEX_SIZE) * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smooth(fx - ix);
  const ty = smooth(fy - iy);

  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const v00 = hash2(x0, y0, seed);
  const v10 = hash2(x1, y0, seed);
  const v01 = hash2(x0, y1, seed);
  const v11 = hash2(x1, y1, seed);

  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * ty;
}

// Precompute a seamless 512x512 multi-octave FBM Float32Array field
function buildTileableFbmField(basePeriod = 4, octaves = 4, seed = 17, anisoX = 1, anisoY = 1) {
  const out = new Float32Array(TEX_SIZE * TEX_SIZE);
  let amp = 0.5;
  let norm = 0;

  for (let o = 0; o < octaves; o++) {
    const px = basePeriod * (1 << o) * anisoX;
    const py = basePeriod * (1 << o) * anisoY;
    const oSeed = seed + o * 97;

    // Precompute coarse grid for octave so lookup per pixel is O(1)
    const grid = new Float32Array(px * py);
    for (let gy = 0; gy < py; gy++) {
      for (let gx = 0; gx < px; gx++) {
        grid[gy * px + gx] = hash2(gx, gy, oSeed);
      }
    }

    const invSizeX = px / TEX_SIZE;
    const invSizeY = py / TEX_SIZE;

    for (let y = 0; y < TEX_SIZE; y++) {
      const fy = y * invSizeY;
      const iy = Math.floor(fy);
      const ty = fy - iy;
      const sty = ty * ty * (3 - 2 * ty);
      const y0 = iy % py;
      const y1 = (y0 + 1) % py;
      const row0 = y0 * px;
      const row1 = y1 * px;

      const dstRow = y * TEX_SIZE;
      for (let x = 0; x < TEX_SIZE; x++) {
        const fx = x * invSizeX;
        const ix = Math.floor(fx);
        const tx = fx - ix;
        const stx = tx * tx * (3 - 2 * tx);
        const x0 = ix % px;
        const x1 = (x0 + 1) % px;

        const v00 = grid[row0 + x0];
        const v10 = grid[row0 + x1];
        const v01 = grid[row1 + x0];
        const v11 = grid[row1 + x1];

        const a = v00 + (v10 - v00) * stx;
        const b = v01 + (v11 - v01) * stx;
        out[dstRow + x] += (a + (b - a) * sty) * amp;
      }
    }

    norm += amp;
    amp *= 0.5;
  }

  for (let i = 0; i < out.length; i++) {
    out[i] /= norm;
  }
  return out;
}

function makeCanvas() {
  const c = document.createElement("canvas");
  c.width = TEX_SIZE;
  c.height = TEX_SIZE;
  return c;
}

function wrapTexture(canvas, isSRGB = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = ANISO;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

// Generate tangent-space normalMap from periodic heightfield using 3x3 Sobel
function buildNormalCanvas(heightField, strength = 3.2) {
  const canvas = makeCanvas();
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const gradScale = strength * (512 / TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = (y - 1) & MASK;
    const yp = (y + 1) & MASK;
    const rM = ym * TEX_SIZE;
    const r0 = y * TEX_SIZE;
    const rP = yp * TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1) & MASK;
      const xp = (x + 1) & MASK;

      const tl = heightField[rM + xm];
      const tc = heightField[rM + x];
      const tr = heightField[rM + xp];
      const ml = heightField[r0 + xm];
      const mr = heightField[r0 + xp];
      const bl = heightField[rP + xm];
      const bc = heightField[rP + x];
      const br = heightField[rP + xp];

      // Sobel gradient: +X right, +Y down (Canvas top-to-bottom -> +V is -Y)
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);

      let nx = -gx * gradScale;
      let ny = gy * gradScale;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p = (r0 + x) * 4;
      data[p] = clampByte((nx * 0.5 + 0.5) * 255);
      data[p + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      data[p + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Helper to create masonry ashlar block height + mortar mask (tileable)
function sampleAshlar(x, y, rows = 6, cols = 3, warp = 0) {
  const s = TEX_SIZE / 512;
  const rowH = TEX_SIZE / rows;
  const colW = TEX_SIZE / cols;
  const wy = (y + warp * 8 * s + TEX_SIZE) % TEX_SIZE;
  const row = Math.floor(wy / rowH);
  const localY = (wy % rowH) / rowH;

  const stagger = (row % 2) * (colW * 0.5);
  const wx = (x + stagger + warp * 8 * s + TEX_SIZE) % TEX_SIZE;
  const col = Math.floor(wx / colW);
  const localX = (wx % colW) / colW;

  const edgeX = Math.min(localX, 1 - localX) * colW;
  const edgeY = Math.min(localY, 1 - localY) * rowH;
  const edgeDist = Math.min(edgeX, edgeY);

  const mortarW = 3.6 * s;
  const bevelW = 10 * s;
  const mortar = edgeDist < mortarW ? 1 - edgeDist / mortarW : 0;
  const bevel = edgeDist < bevelW ? Math.min(1, edgeDist / bevelW) : 1;
  const blockTint = hash2(col, row, 409) * 0.16 - 0.08;
  return { mortar, bevel, blockTint, row, col };
}

function buildStoneMaterial(kind) {
  const n1 = buildTileableFbmField(4, 5, 11 + kind.length * 13);
  const n2 = buildTileableFbmField(8, 4, 73 + kind.length * 19);

  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const mapCanvas = makeCanvas();
  const roughCanvas = makeCanvas();
  const mapCtx = mapCanvas.getContext("2d");
  const roughCtx = roughCanvas.getContext("2d");
  const mapImg = mapCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = roughCtx.createImageData(TEX_SIZE, TEX_SIZE);

  let emissiveCanvas = null;
  let emissiveImg = null;
  let emissiveCtx = null;
  if (kind === "stone_cracked") {
    emissiveCanvas = makeCanvas();
    emissiveCtx = emissiveCanvas.getContext("2d");
    emissiveImg = emissiveCtx.createImageData(TEX_SIZE, TEX_SIZE);
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = y * TEX_SIZE + x;
      const p = idx * 4;
      const fbmA = n1[idx];
      const fbmB = n2[idx];

      let r = 90;
      let g = 96;
      let b = 112;
      let h = fbmA * 0.65 + fbmB * 0.35;
      let rough = 205;
      let emR = 0;
      let emG = 0;
      let emB = 0;

      if (kind === "stone_gothic") {
        const blk = sampleAshlar(x, y, 6, 3, fbmB - 0.5);
        h = (0.45 + 0.55 * blk.bevel) * (0.68 + 0.32 * fbmA) - blk.mortar * 0.52;
        const shade = 0.72 + blk.blockTint + fbmA * 0.32 - blk.mortar * 0.38;
        r = 96 * shade;
        g = 104 * shade;
        b = 122 * shade;
        rough = 195 + blk.mortar * 40 - fbmB * 30;
      } else if (kind === "stone_moss") {
        const blk = sampleAshlar(x, y, 5, 3, fbmB - 0.5);
        const mossMask = Math.max(0, Math.min(1, (fbmA * 0.8 + blk.mortar * 0.45 - 0.42) * 3.1));
        h = (0.4 + 0.6 * blk.bevel) * (0.65 + 0.35 * fbmA) - blk.mortar * 0.45 + mossMask * 0.14;
        const stShade = 0.74 + blk.blockTint + fbmB * 0.24 - blk.mortar * 0.35;
        const sr = 86 * stShade;
        const sg = 94 * stShade;
        const sb = 108 * stShade;
        const mr = 42 + fbmB * 36;
        const mg = 84 + fbmB * 54;
        const mb = 62 + fbmB * 32;
        r = sr + (mr - sr) * mossMask;
        g = sg + (mg - sg) * mossMask;
        b = sb + (mb - sb) * mossMask;
        rough = 185 + mossMask * 58;
      } else if (kind === "stone_wet") {
        const blk = sampleAshlar(x, y, 4, 4, (fbmA - 0.5) * 0.6);
        const puddle = Math.max(0, Math.min(1, (fbmA - 0.44) * 3.5));
        h = (0.5 + 0.5 * blk.bevel) * (0.78 + 0.22 * fbmB) - blk.mortar * 0.32;
        h = h * (1 - puddle * 0.65) + 0.55 * puddle * 0.65;
        const shade = 0.68 + blk.blockTint + fbmB * 0.25 - blk.mortar * 0.35 - puddle * 0.16;
        r = 66 * shade;
        g = 76 * shade;
        b = 98 * shade;
        rough = 128 - puddle * 88 + blk.mortar * 35;
      } else if (kind === "stone_carved") {
        const carveCell = TEX_SIZE / 4;
        const u = (x % carveCell) / carveCell;
        const v = (y % carveCell) / carveCell;
        const cx = Math.abs(u - 0.5) * 2;
        const cy = Math.abs(v - 0.5) * 2;
        const radial = Math.hypot(cx, cy);
        const quatrefoil = Math.sin(u * Math.PI * 4) * Math.sin(v * Math.PI * 4) * 0.5 + 0.5;
        const ring = Math.exp(-Math.pow((radial - 0.65) * 8, 2));
        const frame = Math.max(cx, cy) > 0.86 ? 0.85 : 0.45;
        const carve = Math.max(frame, ring * 0.92, quatrefoil * 0.68);
        h = carve * 0.72 + fbmA * 0.28;
        const shade = 0.68 + carve * 0.34 + fbmB * 0.16;
        r = 114 * shade;
        g = 120 * shade;
        b = 138 * shade;
        rough = 186 - carve * 32;
      } else if (kind === "stone_cracked") {
        const blk = sampleAshlar(x, y, 5, 3, fbmB - 0.5);
        // Ridged turbulence for sharp branching glowing cracks
        const ridge1 = 1 - Math.abs(fbmA * 2 - 1);
        const ridge2 = 1 - Math.abs(fbmB * 2 - 1);
        const crackVal = Math.pow(ridge1 * 0.6 + ridge2 * 0.4, 5.2);
        const crackMask = Math.max(0, Math.min(1, (crackVal - 0.18) * 3.6));
        h = (0.45 + 0.55 * blk.bevel) * (0.72 + 0.28 * fbmA) - blk.mortar * 0.42 - crackMask * 0.75;
        const shade = 0.7 + blk.blockTint + fbmA * 0.25 - blk.mortar * 0.3;
        r = 86 * shade * (1 - crackMask) + 46 * crackMask;
        g = 90 * shade * (1 - crackMask) + 165 * crackMask;
        b = 106 * shade * (1 - crackMask) + 255 * crackMask;
        rough = 198 - crackMask * 110;
        emR = 32 * crackMask;
        emG = 158 * crackMask;
        emB = 255 * crackMask;
      } else if (kind === "stone_fracture_inner") {
        // Freshly cleft pale crystalline granite interior with rough fracture planes
        const cleavage = Math.abs(fbmA * 2 - 1) * 0.55 + Math.abs(fbmB * 2 - 1) * 0.45;
        const speck = hash2(x, y, 913) > 0.78 ? 0.18 : 0.0;
        h = cleavage * 0.78 + fbmB * 0.22;
        const shade = 0.74 + h * 0.4 + speck;
        r = 132 * shade;
        g = 140 * shade;
        b = 154 * shade;
        rough = 228 - speck * 45;
      } else if (kind === "marble_pale") {
        const veinPhase = (x / TEX_SIZE) * Math.PI * 4 + (y / TEX_SIZE) * Math.PI * 2 + fbmA * 5.2;
        const vein = Math.pow(1 - Math.abs(Math.sin(veinPhase)), 4.5);
        h = 0.72 + fbmB * 0.2 - vein * 0.08;
        r = 188 - vein * 62 + fbmB * 18;
        g = 194 - vein * 54 + fbmB * 18;
        b = 208 - vein * 36 + fbmB * 20;
        rough = 92 + vein * 38 + fbmB * 22;
      } else if (kind === "basalt_dark") {
        const strata = Math.sin((y / TEX_SIZE) * Math.PI * 16 + fbmA * 4.5) * 0.5 + 0.5;
        const ridge = 1 - Math.abs(fbmB * 2 - 1);
        h = ridge * 0.55 + strata * 0.35 + fbmA * 0.1;
        const shade = 0.55 + h * 0.55;
        r = 44 * shade;
        g = 48 * shade;
        b = 62 * shade;
        rough = 184 - ridge * 42;
      }

      height[idx] = h;
      mapImg.data[p] = clampByte(r);
      mapImg.data[p + 1] = clampByte(g);
      mapImg.data[p + 2] = clampByte(b);
      mapImg.data[p + 3] = 255;

      const rb = clampByte(rough);
      roughImg.data[p] = rb;
      roughImg.data[p + 1] = rb;
      roughImg.data[p + 2] = rb;
      roughImg.data[p + 3] = 255;

      if (emissiveImg) {
        emissiveImg.data[p] = clampByte(emR);
        emissiveImg.data[p + 1] = clampByte(emG);
        emissiveImg.data[p + 2] = clampByte(emB);
        emissiveImg.data[p + 3] = 255;
      }
    }
  }

  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  if (emissiveCtx && emissiveImg) {
    emissiveCtx.putImageData(emissiveImg, 0, 0);
  }

  const normalCanvas = buildNormalCanvas(height, kind === "marble_pale" ? 1.6 : 3.4);

  const result = {
    map: wrapTexture(mapCanvas, true),
    normalMap: wrapTexture(normalCanvas, false),
    roughnessMap: wrapTexture(roughCanvas, false),
  };
  if (emissiveCanvas) {
    result.emissiveMap = wrapTexture(emissiveCanvas, true);
  }
  return result;
}

function buildMetalOrWoodMaterial(kind) {
  const isWood = kind === "wood_wet" || kind === "wood_splinter_inner";
  const isCloth = kind === "cloth_crimson" || kind === "cloth_wraith";
  const s = TEX_SIZE / 512;
  const n1 = isWood
    ? buildTileableFbmField(4, 4, 211 + kind.length, 1, 4)
    : isCloth
      ? buildTileableFbmField(8, 4, 307, 2, 2)
      : buildTileableFbmField(6, 4, 151 + kind.length * 11, 1, 2);
  const n2 = buildTileableFbmField(16, 3, 281 + kind.length * 7);

  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const mapCanvas = makeCanvas();
  const roughCanvas = makeCanvas();
  const mapCtx = mapCanvas.getContext("2d");
  const roughCtx = roughCanvas.getContext("2d");
  const mapImg = mapCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = roughCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = y * TEX_SIZE + x;
      const p = idx * 4;
      const f1 = n1[idx];
      const f2 = n2[idx];

      let r = 128;
      let g = 128;
      let b = 128;
      let h = f1 * 0.7 + f2 * 0.3;
      let rough = 128;

      if (kind === "iron_forged") {
        const hammer = Math.pow(f2, 1.5);
        h = 0.55 * f1 + 0.45 * hammer;
        const shade = 0.74 + h * 0.42;
        r = 62 * shade;
        g = 66 * shade;
        b = 78 * shade;
        rough = 104 + (1 - hammer) * 58;
      } else if (kind === "chainmail_dark") {
        // Dense interlocking mail ring weave + metallic micro-speckle
        const cell = 12 * s;
        const rowShift = Math.floor(y / cell) % 2 ? cell * 0.5 : 0;
        const cx = ((x + rowShift) % cell) / cell - 0.5;
        const cy = (y % cell) / cell - 0.5;
        const rad = Math.hypot(cx, cy);
        const ring = Math.exp(-Math.pow((rad - 0.34) * 7.5, 2));
        h = 0.22 + 0.68 * ring + 0.1 * f2;
        const shade = 0.65 + ring * 0.55 + f1 * 0.15;
        r = 64 * shade;
        g = 72 * shade;
        b = 88 * shade;
        rough = 92 + (1 - ring) * 85;
      } else if (kind === "bronze_gilt") {
        const verdigris = Math.max(0, (f1 - 0.68) * 3.1);
        h = f1 * 0.5 + f2 * 0.5;
        const shade = 0.76 + f2 * 0.38;
        r = 176 * shade * (1 - verdigris) + 64 * verdigris;
        g = 138 * shade * (1 - verdigris) + 132 * verdigris;
        b = 68 * shade * (1 - verdigris) + 114 * verdigris;
        rough = 74 + f1 * 48 + verdigris * 95;
      } else if (kind === "bronze_inner") {
        const grain = Math.pow(f2, 1.3);
        h = 0.4 * f1 + 0.6 * grain;
        const shade = 0.85 + h * 0.35;
        r = 212 * shade;
        g = 166 * shade;
        b = 88 * shade;
        rough = 82 + (1 - grain) * 44;
      } else if (kind === "armor_silver" || kind === "armor_dark" || kind === "armor_gold") {
        const micro = Math.sin((y / TEX_SIZE) * Math.PI * 16 + f1 * 6.0) * 0.5 + 0.5;
        const pat = f1 * 0.65 + f2 * 0.35;
        h = 0.5 + (pat - 0.5) * 0.24 + (micro - 0.5) * 0.08;
        const shade = 0.86 + pat * 0.22;
        if (kind === "armor_silver") {
          r = 196 * shade;
          g = 208 * shade;
          b = 226 * shade;
          rough = 58 + (1 - pat) * 42;
        } else if (kind === "armor_dark") {
          r = 56 * shade;
          g = 66 * shade;
          b = 84 * shade;
          rough = 82 + (1 - pat) * 46;
        } else {
          r = 224 * shade;
          g = 178 * shade;
          b = 78 * shade;
          rough = 50 + (1 - pat) * 38;
        }
      } else if (kind === "wood_wet" || kind === "wood_splinter_inner") {
        const plankW = TEX_SIZE / 4;
        const px = x % plankW;
        const plankIdx = Math.floor(x / plankW);
        const seam = Math.min(px, plankW - px) < 3.5 * s ? 1 : 0;
        const grain = Math.sin((x / (9 * s) + f1 * 8) * Math.PI) * 0.5 + 0.5;
        h = grain * 0.65 + f2 * 0.35 - (kind === "wood_wet" ? seam * 0.65 : 0);
        if (kind === "wood_splinter_inner") {
          const splShade = 0.78 + grain * 0.35 + f2 * 0.14;
          r = 158 * splShade;
          g = 122 * splShade;
          b = 80 * splShade;
          rough = 212 - grain * 30;
        } else {
          const shade = 0.72 + (plankIdx % 2) * 0.08 + grain * 0.28 - seam * 0.45;
          r = 74 * shade;
          g = 52 * shade;
          b = 36 * shade;
          rough = 135 - grain * 36 + seam * 70;
        }
      } else if (kind === "cloth_crimson" || kind === "cloth_wraith") {
        const wx = Math.floor(x / s) & 3;
        const wy = Math.floor(y / s) & 3;
        const weave = (wx < 2 ? 0.6 : 0.4) * 0.5 + (wy < 2 ? 0.6 : 0.4) * 0.5;
        h = weave * 0.55 + f1 * 0.45;
        const shade = 0.8 + f1 * 0.32;
        if (kind === "cloth_crimson") {
          r = 148 * shade;
          g = 24 * shade;
          b = 34 * shade;
          rough = 200 + f2 * 32;
        } else {
          r = 38 * shade;
          g = 54 * shade;
          b = 92 * shade;
          rough = 184 + f2 * 35;
        }
      }

      height[idx] = h;
      mapImg.data[p] = clampByte(r);
      mapImg.data[p + 1] = clampByte(g);
      mapImg.data[p + 2] = clampByte(b);
      mapImg.data[p + 3] = 255;

      const rb = clampByte(rough);
      roughImg.data[p] = rb;
      roughImg.data[p + 1] = rb;
      roughImg.data[p + 2] = rb;
      roughImg.data[p + 3] = 255;
    }
  }

  mapCtx.putImageData(mapImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  const isArmor = kind === "armor_silver" || kind === "armor_dark" || kind === "armor_gold";
  const normalCanvas = buildNormalCanvas(height, isWood ? 3.2 : isArmor ? 0.85 : 2.1);

  return {
    map: wrapTexture(mapCanvas, true),
    normalMap: wrapTexture(normalCanvas, false),
    roughnessMap: wrapTexture(roughCanvas, false),
  };
}

// Luminous radial stained-glass cathedral Rose Window texture set
function buildGlassRoseMaterial() {
  const s = TEX_SIZE / 512;
  const mapCanvas = makeCanvas();
  const emCanvas = makeCanvas();
  const roughCanvas = makeCanvas();
  const mapCtx = mapCanvas.getContext("2d");
  const emCtx = emCanvas.getContext("2d");
  const roughCtx = roughCanvas.getContext("2d");

  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const cx = TEX_SIZE * 0.5;
  const cy = TEX_SIZE * 0.5;
  const maxR = TEX_SIZE * 0.47;

  // Fill background border mosaic so planar and box UVs both read richly
  mapCtx.fillStyle = "#0b1222";
  mapCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  emCtx.fillStyle = "#081832";
  emCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  roughCtx.fillStyle = "#262626";
  roughCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Draw radial stained glass rings & lancet petals (cerulean, cobalt, gold, crimson)
  const ringDefs = [
    { r0: 0.0, r1: 0.16, petals: 8, cols: ["#ffd86b", "#4fd2ff"], lead: 4.5 },
    { r0: 0.16, r1: 0.42, petals: 12, cols: ["#2988ff", "#1748a8", "#ffd05b"], lead: 4.5 },
    {
      r0: 0.42,
      r1: 0.72,
      petals: 16,
      cols: ["#2cc4ff", "#d4334b", "#1c54c8", "#ffcb57"],
      lead: 5.0,
    },
    {
      r0: 0.72,
      r1: 0.96,
      petals: 24,
      cols: ["#1853bf", "#3ad2ff", "#c72844", "#f5be4c"],
      lead: 5.5,
    },
  ];

  for (const ring of ringDefs) {
    const rIn = ring.r0 * maxR;
    const rOut = ring.r1 * maxR;
    for (let i = 0; i < ring.petals; i++) {
      const a0 = (i / ring.petals) * Math.PI * 2;
      const a1 = ((i + 1) / ring.petals) * Math.PI * 2;
      const aMid = (a0 + a1) * 0.5;
      const col = ring.cols[i % ring.cols.length];

      for (const ctxTarget of [mapCtx, emCtx]) {
        ctxTarget.beginPath();
        ctxTarget.arc(cx, cy, rOut, a0, a1);
        ctxTarget.arc(cx, cy, Math.max(2, rIn), a1, a0, true);
        ctxTarget.closePath();

        const grad = ctxTarget.createRadialGradient(
          cx + Math.cos(aMid) * (rIn + rOut) * 0.48,
          cy + Math.sin(aMid) * (rIn + rOut) * 0.48,
          2 * s,
          cx,
          cy,
          rOut * 1.1,
        );
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.28, col);
        grad.addColorStop(1, col);
        ctxTarget.fillStyle = ctxTarget === emCtx ? col : grad;
        ctxTarget.fill();

        // Gothic pointed trefoil inner arch detail inside outer petals
        if (ring.r1 > 0.4) {
          ctxTarget.strokeStyle = "#090b10";
          ctxTarget.lineWidth = ring.lead * s;
          ctxTarget.stroke();
        }
      }
    }
  }

  // Concentric Gothic lead-came rings & radial mullions
  for (const ctxTarget of [mapCtx, emCtx]) {
    ctxTarget.strokeStyle = "#080a0f";
    for (const frac of [0.16, 0.42, 0.72, 0.96]) {
      ctxTarget.lineWidth = (frac > 0.9 ? 10 : 6) * s;
      ctxTarget.beginPath();
      ctxTarget.arc(cx, cy, frac * maxR, 0, Math.PI * 2);
      ctxTarget.stroke();
    }
    // 12 primary tracery mullions
    ctxTarget.lineWidth = 5 * s;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctxTarget.beginPath();
      ctxTarget.moveTo(cx + Math.cos(a) * maxR * 0.16, cy + Math.sin(a) * maxR * 0.16);
      ctxTarget.lineTo(cx + Math.cos(a) * maxR * 0.96, cy + Math.sin(a) * maxR * 0.96);
      ctxTarget.stroke();
    }
  }

  // Build height & roughness directly from luminance (lead cames raised & matte, glass smooth & recessed)
  const emData = emCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
  const rImg = roughCtx.createImageData(TEX_SIZE, TEX_SIZE);
  for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
    const p = i * 4;
    const lum = (emData[p] * 0.299 + emData[p + 1] * 0.587 + emData[p + 2] * 0.114) / 255;
    const isCame = lum < 0.08 ? 1 : 0;
    height[i] = isCame ? 0.92 : 0.22 + lum * 0.14;
    const rv = isCame ? 210 : 28;
    rImg.data[p] = rv;
    rImg.data[p + 1] = rv;
    rImg.data[p + 2] = rv;
    rImg.data[p + 3] = 255;
  }
  roughCtx.putImageData(rImg, 0, 0);
  const normalCanvas = buildNormalCanvas(height, 2.8);

  return {
    map: wrapTexture(mapCanvas, true),
    normalMap: wrapTexture(normalCanvas, false),
    roughnessMap: wrapTexture(roughCanvas, false),
    emissiveMap: wrapTexture(emCanvas, true),
  };
}

const STONE_KINDS = new Set([
  "stone_gothic",
  "stone_moss",
  "stone_wet",
  "stone_carved",
  "stone_cracked",
  "stone_fracture_inner",
  "marble_pale",
  "basalt_dark",
]);

const METAL_WOOD_KINDS = new Set([
  "iron_forged",
  "chainmail_dark",
  "bronze_gilt",
  "bronze_inner",
  "armor_silver",
  "armor_dark",
  "armor_gold",
  "wood_wet",
  "wood_splinter_inner",
  "cloth_crimson",
  "cloth_wraith",
]);

export function getTextureSet(name) {
  if (textureCache.has(name)) {
    return textureCache.get(name);
  }
  let set = null;
  if (name === "glass_rose") {
    set = buildGlassRoseMaterial();
  } else if (STONE_KINDS.has(name)) {
    set = buildStoneMaterial(name);
  } else if (METAL_WOOD_KINDS.has(name)) {
    set = buildMetalOrWoodMaterial(name);
  } else {
    return null;
  }
  textureCache.set(name, set);
  return set;
}

export function createStormEnvMap(renderer) {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // Moonlit upper storm hemisphere -> bright storm-blue horizon rim -> wet dark stone bounce
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, "#091224");
  grad.addColorStop(0.28, "#16294b");
  grad.addColorStop(0.46, "#3a6994");
  grad.addColorStop(0.51, "#5594c4");
  grad.addColorStop(0.56, "#182c44");
  grad.addColorStop(0.75, "#0b1422");
  grad.addColorStop(1.0, "#050910");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Moonlit cloud glow lobes & cerulean spire bounce highlights for crisp metallic armor specular
  const addGlow = (cx, cy, r, inner, outer) => {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  };

  addGlow(w * 0.25, h * 0.26, 72, "rgba(215, 232, 255, 0.92)", "rgba(80, 130, 200, 0)");
  addGlow(w * 0.72, h * 0.44, 95, "rgba(84, 196, 255, 0.45)", "rgba(30, 80, 140, 0)");
  addGlow(w * 0.5, h * 0.74, 80, "rgba(42, 118, 172, 0.35)", "rgba(10, 20, 35, 0)");

  const eqTex = new THREE.CanvasTexture(canvas);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.colorSpace = THREE.SRGBColorSpace;
  eqTex.needsUpdate = true;

  if (!renderer || typeof THREE.PMREMGenerator !== "function") {
    return eqTex;
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(eqTex);
  eqTex.dispose();
  pmrem.dispose();
  return rt.texture;
}
