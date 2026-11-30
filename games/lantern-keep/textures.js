import * as THREE from "./vendor/three.module.min.js";

/**
 * Chapter-themed procedural PBR canvas textures for Lantern Keep.
 * Generates mossy granite (Watchtower), volcanic basalt & ember grates (Ember Crypt),
 * frosted moonstone slate (Moonlit Spire), cracked stone, oak planks, and glow sprites.
 */

function makeSeededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCanvas(size = 256) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return c;
}

function toTexture(canvas, { srgb = true, repeat = [1, 1] } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.45, h * 0.45);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

const CHAPTER_THEMES = {
  watchtower: {
    mortar: "#3e423e",
    baseRGB: [134, 132, 122],
    topGrad: ["#b9b5a6", "#9f9d90", "#86877c"],
    mossRGB: [116, 152, 62],
    mossChance: 0.72,
    woodRGB: [148, 95, 52],
    cliffGrad: ["#8f8479", "#6b625c", "#4a4344"],
    runeColor: "#38f8ff",
    runeShadow: "#22d3ee",
  },
  crypt: {
    mortar: "#2f1e22",
    baseRGB: [122, 98, 100],
    topGrad: ["#a88c8e", "#8c7275", "#705b60"],
    mossRGB: [204, 94, 46], // smoldering rust/ash patches
    mossChance: 0.55,
    woodRGB: [128, 78, 52],
    cliffGrad: ["#7d5957", "#5a3d40", "#3a2429"],
    runeColor: "#ffad42",
    runeShadow: "#f97316",
  },
  spire: {
    mortar: "#28304a",
    baseRGB: [122, 136, 162],
    topGrad: ["#b8c7e2", "#9aaac9", "#7b8cae"],
    mossRGB: [132, 198, 224], // frost rime patches
    mossChance: 0.65,
    woodRGB: [122, 108, 132],
    cliffGrad: ["#7e8eb0", "#586585", "#38415c"],
    runeColor: "#a5f3fc",
    runeShadow: "#38bdf8",
  },
};

function buildStoneWallMaps(theme, seed = 42) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  cCtx.fillStyle = theme.mortar;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#222222";
  bCtx.fillRect(0, 0, size, size);

  const [br, bg, bb] = theme.baseRGB;
  const [mr, mg, mb] = theme.mossRGB;
  const rows = 4;
  const rowH = size / rows;

  for (let row = 0; row < rows; row++) {
    const cols = row % 2 === 0 ? 3 : 2;
    const offset = row % 2 === 0 ? 0 : size * 0.24;
    let x = -offset;
    for (let i = 0; i <= cols + 1; i++) {
      const w = (size / cols) * (0.86 + rand() * 0.28);
      const bx = x + 3;
      const by = row * rowH + 3;
      const bw = w - 6;
      const bh = rowH - 6;

      const d = Math.floor((rand() - 0.5) * 28);
      const clamp = (v) => Math.min(230, Math.max(48, v));
      const r = clamp(br + d);
      const g = clamp(bg + d);
      const b = clamp(bb + d);

      const grad = cCtx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, `rgb(${clamp(r + 18)}, ${clamp(g + 16)}, ${clamp(b + 14)})`);
      grad.addColorStop(0.2, `rgb(${r}, ${g}, ${b})`);
      grad.addColorStop(1, `rgb(${clamp(r - 24)}, ${clamp(g - 24)}, ${clamp(b - 20)})`);
      cCtx.fillStyle = grad;
      roundRect(cCtx, bx, by, bw, bh, 5);
      cCtx.fill();

      const bGrad = bCtx.createLinearGradient(bx, by, bx, by + bh);
      bGrad.addColorStop(0, "#dadada");
      bGrad.addColorStop(0.18, "#f0f0f0");
      bGrad.addColorStop(1, "#6c6c6c");
      bCtx.fillStyle = bGrad;
      roundRect(bCtx, bx, by, bw, bh, 5);
      bCtx.fill();

      for (let s = 0; s < 24; s++) {
        const sx = bx + 4 + rand() * Math.max(1, bw - 8);
        const sy = by + 4 + rand() * Math.max(1, bh - 8);
        cCtx.fillStyle = rand() > 0.45 ? "rgba(25,25,30,0.16)" : "rgba(240,240,245,0.12)";
        cCtx.beginPath();
        cCtx.arc(sx, sy, 1 + rand() * 2.2, 0, Math.PI * 2);
        cCtx.fill();
      }

      if (rand() < theme.mossChance) {
        const mx = bx + rand() * bw;
        const my = by + rand() * 12;
        const rad = 6 + rand() * 12;
        const mGrad = cCtx.createRadialGradient(mx, my, 1, mx, my, rad);
        mGrad.addColorStop(0, `rgba(${mr}, ${mg}, ${mb}, 0.82)`);
        mGrad.addColorStop(1, `rgba(${mr}, ${mg}, ${mb}, 0)`);
        cCtx.fillStyle = mGrad;
        cCtx.beginPath();
        cCtx.arc(mx, my, rad, 0, Math.PI * 2);
        cCtx.fill();
      }
      x += w;
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

function buildFlagstoneTopMaps(theme, seed = 99, cracked = false) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  cCtx.fillStyle = theme.mortar;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#2c2c2c";
  bCtx.fillRect(0, 0, size, size);

  const g = cCtx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, theme.topGrad[0]);
  g.addColorStop(0.5, theme.topGrad[1]);
  g.addColorStop(1, theme.topGrad[2]);
  cCtx.fillStyle = g;
  roundRect(cCtx, 8, 8, size - 16, size - 16, 14);
  cCtx.fill();

  bCtx.fillStyle = "#e8e8e8";
  roundRect(bCtx, 8, 8, size - 16, size - 16, 14);
  bCtx.fill();

  for (let i = 0; i < 110; i++) {
    const x = 14 + rand() * (size - 28);
    const y = 14 + rand() * (size - 28);
    cCtx.fillStyle = rand() > 0.5 ? "rgba(35,38,40,0.12)" : "rgba(245,245,250,0.12)";
    cCtx.beginPath();
    cCtx.arc(x, y, 1 + rand() * 3.2, 0, Math.PI * 2);
    cCtx.fill();
  }

  if (cracked) {
    // Deep spiderweb fractures showing Cracked Stone clearly!
    const paths = [
      [
        [24, 38],
        [98, 92],
        [136, 128],
        [218, 206],
      ],
      [
        [136, 128],
        [192, 84],
        [232, 42],
      ],
      [
        [98, 92],
        [62, 168],
        [34, 224],
      ],
      [
        [136, 128],
        [148, 198],
        [124, 240],
      ],
    ];
    for (const pts of paths) {
      cCtx.strokeStyle = "#16141a";
      cCtx.lineWidth = 7;
      cCtx.lineCap = "round";
      cCtx.lineJoin = "round";
      cCtx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? cCtx.moveTo(x, y) : cCtx.lineTo(x, y)));
      cCtx.stroke();

      cCtx.strokeStyle = "rgba(250, 204, 21, 0.35)";
      cCtx.lineWidth = 2;
      cCtx.stroke();

      bCtx.strokeStyle = "#111111";
      bCtx.lineWidth = 9;
      bCtx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? bCtx.moveTo(x, y) : bCtx.lineTo(x, y)));
      bCtx.stroke();
    }
  } else {
    // Subtle masonry seam + corner moss/frost
    cCtx.strokeStyle = "rgba(40,42,46,0.24)";
    cCtx.lineWidth = 2;
    cCtx.beginPath();
    cCtx.moveTo(14, 128);
    cCtx.lineTo(122, 134);
    cCtx.lineTo(242, 124);
    cCtx.stroke();

    const [mr, mg, mb] = theme.mossRGB;
    for (const [cx, cy] of [
      [20, 20],
      [size - 20, 24],
      [24, size - 20],
      [size - 22, size - 18],
    ]) {
      if (rand() < 0.72) {
        const rad = 22 + rand() * 26;
        const mGrad = cCtx.createRadialGradient(cx, cy, 3, cx, cy, rad);
        mGrad.addColorStop(0, `rgba(${mr}, ${mg}, ${mb}, 0.8)`);
        mGrad.addColorStop(1, `rgba(${mr}, ${mg}, ${mb}, 0)`);
        cCtx.fillStyle = mGrad;
        cCtx.beginPath();
        cCtx.arc(cx, cy, rad, 0, Math.PI * 2);
        cCtx.fill();
      }
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

/**
 * Forged iron Ember Grate with glowing molten orange lattice slots!
 */
function buildEmberGrateMaps() {
  const size = 256;
  const colC = createCanvas(size);
  const emC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const eCtx = emC.getContext("2d");

  // Glowing molten magma beneath bars
  const mg = cCtx.createRadialGradient(128, 128, 18, 128, 128, 130);
  mg.addColorStop(0, "#fff099");
  mg.addColorStop(0.45, "#ff7b1c");
  mg.addColorStop(1, "#7c1d10");
  cCtx.fillStyle = mg;
  cCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = mg;
  eCtx.fillRect(0, 0, size, size);

  // Dark forged iron grate frame & bars
  for (const ctx of [cCtx, eCtx]) {
    ctx.fillStyle = ctx === cCtx ? "#2d282c" : "#000000";
    ctx.fillRect(0, 0, size, 22);
    ctx.fillRect(0, size - 22, size, 22);
    ctx.fillRect(0, 0, 22, size);
    ctx.fillRect(size - 22, 0, 22, size);
    for (let i = 1; i <= 3; i++) {
      const p = i * (size / 4) - 9;
      ctx.fillRect(p, 0, 18, size);
      ctx.fillRect(0, p, size, 16);
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    emissiveMap: toTexture(emC, { srgb: true }),
  };
}

function buildWoodPlanksMaps(theme, seed = 17) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  cCtx.fillStyle = "#2e1a0e";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#202020";
  bCtx.fillRect(0, 0, size, size);

  const [wr, wg, wb] = theme.woodRGB;
  const planks = 5;
  const ph = size / planks;
  for (let i = 0; i < planks; i++) {
    const py = i * ph + 2;
    const h = ph - 4;
    const d = Math.floor((rand() - 0.5) * 22);
    const r = Math.max(40, wr + d);
    const g = Math.max(30, wg + d);
    const b = Math.max(25, wb + d);

    const grad = cCtx.createLinearGradient(0, py, 0, py + h);
    grad.addColorStop(0, `rgb(${r + 16}, ${g + 12}, ${b + 10})`);
    grad.addColorStop(0.5, `rgb(${r}, ${g}, ${b})`);
    grad.addColorStop(1, `rgb(${r - 18}, ${g - 14}, ${b - 10})`);
    cCtx.fillStyle = grad;
    cCtx.fillRect(2, py, size - 4, h);

    bCtx.fillStyle = "#dcdcdc";
    bCtx.fillRect(2, py, size - 4, h);

    for (let j = 0; j < 14; j++) {
      const gy = py + 3 + rand() * (h - 6);
      cCtx.strokeStyle = rand() > 0.5 ? "rgba(45, 22, 10, 0.22)" : "rgba(225, 185, 140, 0.14)";
      cCtx.lineWidth = 1.2;
      cCtx.beginPath();
      cCtx.moveTo(0, gy);
      cCtx.lineTo(size, gy + (rand() - 0.5) * 4);
      cCtx.stroke();
    }
    for (const nx of [16, size - 16]) {
      cCtx.fillStyle = "#26201e";
      cCtx.beginPath();
      cCtx.arc(nx, py + h * 0.5, 3, 0, Math.PI * 2);
      cCtx.fill();
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

function buildCliffMaps(theme, seed = 203) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  const g = cCtx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, theme.cliffGrad[0]);
  g.addColorStop(0.55, theme.cliffGrad[1]);
  g.addColorStop(1, theme.cliffGrad[2]);
  cCtx.fillStyle = g;
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = "#888888";
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 48;
    const h = 14 + rand() * 42;
    const light = rand() > 0.45;
    cCtx.fillStyle = light ? "rgba(210, 200, 195, 0.14)" : "rgba(25, 22, 28, 0.25)";
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + w, y + (rand() - 0.5) * 14);
    cCtx.lineTo(x + w * 0.7, y + h);
    cCtx.lineTo(x - w * 0.2, y + h * 0.8);
    cCtx.closePath();
    cCtx.fill();
    bCtx.fillStyle = light ? "rgba(220,220,220,0.34)" : "rgba(42,42,42,0.38)";
    bCtx.fill();
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

function buildRuneEmissiveMap(theme, glyph = "rune") {
  const size = 256;
  const c = createCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.strokeStyle = theme.runeColor;
  ctx.shadowColor = theme.runeShadow;
  ctx.shadowBlur = 22;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.globalAlpha = 0.55;
  ctx.strokeRect(-90, -90, 180, 180);
  ctx.globalAlpha = 1;

  ctx.beginPath();
  if (glyph === "summit") {
    ctx.moveTo(0, -68);
    ctx.lineTo(54, 0);
    ctx.lineTo(0, 68);
    ctx.lineTo(-54, 0);
    ctx.closePath();
    ctx.moveTo(0, -44);
    ctx.lineTo(0, 44);
    ctx.moveTo(-36, 0);
    ctx.lineTo(36, 0);
  } else {
    ctx.moveTo(-26, 56);
    ctx.lineTo(-26, -56);
    ctx.lineTo(28, -22);
    ctx.lineTo(-26, 6);
    ctx.lineTo(32, 54);
  }
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.shadowBlur = 8;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  return toTexture(c, { srgb: true });
}

function buildGlowSprite(innerColor, midColor) {
  const size = 128;
  const c = createCanvas(size);
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.32, midColor);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const cachedLibraries = new Map();

export function getChapterMaterials(chapterId = "watchtower") {
  if (cachedLibraries.has(chapterId)) return cachedLibraries.get(chapterId);

  const theme = CHAPTER_THEMES[chapterId] || CHAPTER_THEMES.watchtower;
  const stoneWallMaps = buildStoneWallMaps(
    theme,
    chapterId === "crypt" ? 77 : chapterId === "spire" ? 131 : 42,
  );
  const stoneTopMaps = buildFlagstoneTopMaps(theme, 99, false);
  const crackedTopMaps = buildFlagstoneTopMaps(theme, 55, true);
  const emberMaps = buildEmberGrateMaps();
  const woodMaps = buildWoodPlanksMaps(theme, 17);
  const cliffMaps = buildCliffMaps(theme, 203);
  const runeDecorEmissive = buildRuneEmissiveMap(theme, "rune");
  const summitRuneEmissive = buildRuneEmissiveMap(theme, "summit");

  const lib = {
    chapterId,
    theme,
    stoneSide: new THREE.MeshStandardMaterial({
      map: stoneWallMaps.map,
      bumpMap: stoneWallMaps.bumpMap,
      bumpScale: 0.045,
      roughness: 0.88,
      metalness: 0.04,
    }),
    stoneTop: new THREE.MeshStandardMaterial({
      map: stoneTopMaps.map,
      bumpMap: stoneTopMaps.bumpMap,
      bumpScale: 0.032,
      roughness: 0.82,
      metalness: 0.05,
    }),
    crackedTop: new THREE.MeshStandardMaterial({
      map: crackedTopMaps.map,
      bumpMap: crackedTopMaps.bumpMap,
      bumpScale: 0.055,
      roughness: 0.9,
      metalness: 0.04,
    }),
    emberTop: new THREE.MeshStandardMaterial({
      map: emberMaps.map,
      emissive: new THREE.Color("#ff6a1a"),
      emissiveMap: emberMaps.emissiveMap,
      emissiveIntensity: 1.5,
      roughness: 0.55,
      metalness: 0.55,
    }),
    runeDecorTop: new THREE.MeshStandardMaterial({
      map: stoneTopMaps.map,
      bumpMap: stoneTopMaps.bumpMap,
      bumpScale: 0.03,
      emissive: new THREE.Color(theme.runeColor),
      emissiveMap: runeDecorEmissive,
      emissiveIntensity: 1.2,
      roughness: 0.72,
      metalness: 0.08,
    }),
    summitRuneTop: new THREE.MeshStandardMaterial({
      map: stoneTopMaps.map,
      bumpMap: stoneTopMaps.bumpMap,
      bumpScale: 0.03,
      emissive: new THREE.Color(theme.runeColor),
      emissiveMap: summitRuneEmissive,
      emissiveIntensity: 2.0,
      roughness: 0.62,
      metalness: 0.12,
    }),
    wood: new THREE.MeshStandardMaterial({
      map: woodMaps.map,
      bumpMap: woodMaps.bumpMap,
      bumpScale: 0.035,
      roughness: 0.82,
      metalness: 0.05,
    }),
    darkWood: new THREE.MeshStandardMaterial({
      map: woodMaps.map,
      bumpMap: woodMaps.bumpMap,
      bumpScale: 0.03,
      color: new THREE.Color("#8a5b38"),
      roughness: 0.86,
      metalness: 0.06,
    }),
    cliff: new THREE.MeshStandardMaterial({
      map: cliffMaps.map,
      bumpMap: cliffMaps.bumpMap,
      bumpScale: 0.06,
      roughness: 0.94,
      metalness: 0.02,
    }),
    moss: new THREE.MeshStandardMaterial({
      color: chapterId === "crypt" ? "#9c4727" : chapterId === "spire" ? "#84c5e0" : "#6b9938",
      roughness: 0.9,
      metalness: 0.02,
    }),
    iron: new THREE.MeshStandardMaterial({
      color: "#363b47",
      roughness: 0.45,
      metalness: 0.72,
    }),
    torchGlowTex: buildGlowSprite("rgba(255,248,200,0.95)", "rgba(255,145,40,0.42)"),
    cyanGlowTex: buildGlowSprite("rgba(210,255,255,0.9)", "rgba(34,211,238,0.35)"),
    purpleGlowTex: buildGlowSprite("rgba(240,210,255,0.95)", "rgba(168,85,247,0.4)"),
  };

  cachedLibraries.set(chapterId, lib);
  return lib;
}
