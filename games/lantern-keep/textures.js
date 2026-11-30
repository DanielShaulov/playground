import * as THREE from "./vendor/three.module.min.js";

/**
 * Procedural PBR canvas textures generated at startup (~30ms, zero external downloads).
 * Produces mossy ashlar stone, flagstone tops, planked oak wood, craggy cliff rock,
 * glowing carved runes, and soft radial light sprites.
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

/**
 * Mossy weathered castle ashlar masonry (albedo + bump + roughness).
 */
function buildMossyStoneMaps(seed = 42, mossStrength = 0.72) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const roughC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");
  const rCtx = roughC.getContext("2d");

  // Dark recessed mortar base
  cCtx.fillStyle = "#3f413f";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#222222";
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = "#e0e0e0";
  rCtx.fillRect(0, 0, size, size);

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

      // Warm weathered granite hue variance
      const base = 128 + Math.floor((rand() - 0.5) * 32);
      const warm = Math.floor((rand() - 0.35) * 18);
      const r = Math.min(220, Math.max(78, base + warm));
      const g = Math.min(218, Math.max(80, base + Math.floor(warm * 0.6)));
      const b = Math.min(210, Math.max(76, base - 4));

      // Stone block fill with subtle top-to-bottom bevel gradient
      const grad = cCtx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, `rgb(${r + 18}, ${g + 16}, ${b + 12})`);
      grad.addColorStop(0.18, `rgb(${r}, ${g}, ${b})`);
      grad.addColorStop(0.85, `rgb(${r - 12}, ${g - 12}, ${b - 10})`);
      grad.addColorStop(1, `rgb(${r - 28}, ${g - 28}, ${b - 24})`);

      cCtx.fillStyle = grad;
      roundRect(cCtx, bx, by, bw, bh, 5);
      cCtx.fill();

      // Bump: bright raised block with beveled rim
      const bGrad = bCtx.createLinearGradient(bx, by, bx, by + bh);
      bGrad.addColorStop(0, "#d8d8d8");
      bGrad.addColorStop(0.15, "#f2f2f2");
      bGrad.addColorStop(0.88, "#dcdcdc");
      bGrad.addColorStop(1, "#707070");
      bCtx.fillStyle = bGrad;
      roundRect(bCtx, bx, by, bw, bh, 5);
      bCtx.fill();

      // Roughness per brick
      const rv = 175 + Math.floor(rand() * 45);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      roundRect(rCtx, bx, by, bw, bh, 5);
      rCtx.fill();

      // Stone grain speckles & tiny chips
      for (let s = 0; s < 32; s++) {
        const sx = bx + 4 + rand() * Math.max(1, bw - 8);
        const sy = by + 4 + rand() * Math.max(1, bh - 8);
        const sr = 1 + rand() * 2.4;
        const dark = rand() > 0.45;
        cCtx.fillStyle = dark ? "rgba(35,38,36,0.16)" : "rgba(235,232,220,0.14)";
        cCtx.beginPath();
        cCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        cCtx.fill();
        bCtx.fillStyle = dark ? "rgba(60,60,60,0.28)" : "rgba(255,255,255,0.2)";
        bCtx.beginPath();
        bCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        bCtx.fill();
      }

      // Moss patches clinging to upper joints & stone seams
      if (rand() < mossStrength) {
        const patches = 1 + Math.floor(rand() * 3);
        for (let m = 0; m < patches; m++) {
          const mx = bx + rand() * bw;
          const my = by + (rand() < 0.7 ? rand() * 12 : bh - rand() * 8);
          const mr = 5 + rand() * 11;
          const mg = cCtx.createRadialGradient(mx, my, 1, mx, my, mr);
          mg.addColorStop(0, "rgba(116, 152, 62, 0.88)");
          mg.addColorStop(0.6, "rgba(84, 120, 48, 0.65)");
          mg.addColorStop(1, "rgba(62, 92, 38, 0)");
          cCtx.fillStyle = mg;
          cCtx.beginPath();
          cCtx.arc(mx, my, mr, 0, Math.PI * 2);
          cCtx.fill();
        }
      }

      x += w;
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
    roughnessMap: toTexture(roughC, { srgb: false }),
  };
}

/**
 * Weathered flagstone floor tile top with mossy edges & beveled border.
 */
function buildFlagstoneTopMaps(seed = 99) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  cCtx.fillStyle = "#484d46";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#303030";
  bCtx.fillRect(0, 0, size, size);

  // Main warm granite slab
  const g = cCtx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, "#b7b3a4");
  g.addColorStop(0.5, "#9f9d91");
  g.addColorStop(1, "#87887d");
  cCtx.fillStyle = g;
  roundRect(cCtx, 8, 8, size - 16, size - 16, 14);
  cCtx.fill();

  bCtx.fillStyle = "#e8e8e8";
  roundRect(bCtx, 8, 8, size - 16, size - 16, 14);
  bCtx.fill();

  // Subtle inner masonry crack lines
  cCtx.strokeStyle = "rgba(50,52,48,0.28)";
  cCtx.lineWidth = 2;
  cCtx.beginPath();
  cCtx.moveTo(14, 128);
  cCtx.lineTo(116, 134);
  cCtx.lineTo(242, 124);
  cCtx.stroke();

  bCtx.strokeStyle = "#666666";
  bCtx.lineWidth = 3;
  bCtx.beginPath();
  bCtx.moveTo(14, 128);
  bCtx.lineTo(116, 134);
  bCtx.lineTo(242, 124);
  bCtx.stroke();

  // Weathering specks
  for (let i = 0; i < 140; i++) {
    const x = 12 + rand() * (size - 24);
    const y = 12 + rand() * (size - 24);
    const r = 1 + rand() * 3.5;
    cCtx.fillStyle = rand() > 0.5 ? "rgba(45,48,42,0.12)" : "rgba(240,236,220,0.14)";
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Moss creeping in from the corners
  const corners = [
    [18, 18],
    [size - 18, 22],
    [24, size - 20],
    [size - 22, size - 18],
  ];
  for (const [cx, cy] of corners) {
    if (rand() < 0.78) {
      const mr = 24 + rand() * 30;
      const mg = cCtx.createRadialGradient(cx, cy, 3, cx, cy, mr);
      mg.addColorStop(0, "rgba(122, 160, 62, 0.85)");
      mg.addColorStop(0.55, "rgba(88, 126, 48, 0.55)");
      mg.addColorStop(1, "rgba(70, 102, 40, 0)");
      cCtx.fillStyle = mg;
      cCtx.beginPath();
      cCtx.arc(cx, cy, mr, 0, Math.PI * 2);
      cCtx.fill();
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

/**
 * Warm oak timber planks with grain, plank gaps, and iron nail heads.
 */
function buildWoodPlanksMaps(seed = 17) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  cCtx.fillStyle = "#3a2110";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#202020";
  bCtx.fillRect(0, 0, size, size);

  const planks = 5;
  const ph = size / planks;
  for (let i = 0; i < planks; i++) {
    const py = i * ph + 2;
    const h = ph - 4;
    const baseR = 148 + Math.floor((rand() - 0.5) * 26);
    const baseG = 95 + Math.floor((rand() - 0.5) * 18);
    const baseB = 52 + Math.floor((rand() - 0.5) * 14);

    const grad = cCtx.createLinearGradient(0, py, 0, py + h);
    grad.addColorStop(0, `rgb(${baseR + 18}, ${baseG + 12}, ${baseB + 8})`);
    grad.addColorStop(0.5, `rgb(${baseR}, ${baseG}, ${baseB})`);
    grad.addColorStop(1, `rgb(${baseR - 20}, ${baseG - 14}, ${baseB - 10})`);
    cCtx.fillStyle = grad;
    cCtx.fillRect(2, py, size - 4, h);

    bCtx.fillStyle = "#dadada";
    bCtx.fillRect(2, py, size - 4, h);

    // Wood grain lines
    for (let g = 0; g < 16; g++) {
      const gy = py + 3 + rand() * (h - 6);
      cCtx.strokeStyle = rand() > 0.5 ? "rgba(62, 32, 12, 0.22)" : "rgba(220, 175, 118, 0.16)";
      cCtx.lineWidth = 1 + rand() * 1.4;
      cCtx.beginPath();
      cCtx.moveTo(0, gy);
      cCtx.bezierCurveTo(
        size * 0.3,
        gy + (rand() - 0.5) * 5,
        size * 0.7,
        gy + (rand() - 0.5) * 5,
        size,
        gy,
      );
      cCtx.stroke();
    }

    // Iron nail heads near plank ends
    for (const nx of [16, size - 16]) {
      cCtx.fillStyle = "#2a2420";
      cCtx.beginPath();
      cCtx.arc(nx, py + h * 0.5, 3, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = "#ffffff";
      bCtx.beginPath();
      bCtx.arc(nx, py + h * 0.5, 3, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

/**
 * Craggy cliff granite texture.
 */
function buildCliffMaps(seed = 203) {
  const size = 256;
  const rand = makeSeededRandom(seed);
  const colC = createCanvas(size);
  const bumpC = createCanvas(size);
  const cCtx = colC.getContext("2d");
  const bCtx = bumpC.getContext("2d");

  const g = cCtx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, "#8f8479");
  g.addColorStop(0.55, "#6b625c");
  g.addColorStop(1, "#4a4344");
  cCtx.fillStyle = g;
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = "#888888";
  bCtx.fillRect(0, 0, size, size);

  // Craggy facets & fissures
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 48;
    const h = 14 + rand() * 42;
    const light = rand() > 0.45;
    cCtx.fillStyle = light ? "rgba(182, 172, 160, 0.16)" : "rgba(38, 32, 34, 0.24)";
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + w, y + (rand() - 0.5) * 14);
    cCtx.lineTo(x + w * 0.7, y + h);
    cCtx.lineTo(x - w * 0.2, y + h * 0.8);
    cCtx.closePath();
    cCtx.fill();

    bCtx.fillStyle = light ? "rgba(220,220,220,0.35)" : "rgba(45,45,45,0.38)";
    bCtx.fill();
  }

  return {
    map: toTexture(colC, { srgb: true }),
    bumpMap: toTexture(bumpC, { srgb: false }),
  };
}

/**
 * Carved glowing cyan rune emblem overlaid on flagstone (emissive + albedo).
 */
function buildRuneEmissiveMap(glyph = "R") {
  const size = 256;
  const c = createCanvas(size);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.strokeStyle = "#67e8f9";
  ctx.shadowColor = "#22d3ee";
  ctx.shadowBlur = 22;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Subtle carved outer border
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(-92, -92, 184, 184);
  ctx.globalAlpha = 1;

  // Mystical geometric rune symbol
  ctx.beginPath();
  if (glyph === "summit") {
    // Radiant beacon diamond + cross + inner ring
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
    // Classic Nordic-style carved rune
    ctx.moveTo(-26, 56);
    ctx.lineTo(-26, -56);
    ctx.lineTo(28, -22);
    ctx.lineTo(-26, 6);
    ctx.lineTo(32, 54);
  }
  ctx.stroke();

  // Bright inner core stroke
  ctx.strokeStyle = "#ecfeff";
  ctx.shadowBlur = 8;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  return toTexture(c, { srgb: true });
}

/**
 * Soft radial glow sprite for torches, lantern aura, and fire embers.
 */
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

export function createMaterialLibrary() {
  const stoneWallMaps = buildMossyStoneMaps(42, 0.72);
  const stoneTopMaps = buildFlagstoneTopMaps(99);
  const woodMaps = buildWoodPlanksMaps(17);
  const cliffMaps = buildCliffMaps(203);
  const runeDecorEmissive = buildRuneEmissiveMap("rune");
  const summitRuneEmissive = buildRuneEmissiveMap("summit");

  const stoneSide = new THREE.MeshStandardMaterial({
    map: stoneWallMaps.map,
    bumpMap: stoneWallMaps.bumpMap,
    bumpScale: 0.045,
    roughnessMap: stoneWallMaps.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  });

  const stoneTop = new THREE.MeshStandardMaterial({
    map: stoneTopMaps.map,
    bumpMap: stoneTopMaps.bumpMap,
    bumpScale: 0.032,
    roughness: 0.82,
    metalness: 0.05,
  });

  const runeDecorTop = new THREE.MeshStandardMaterial({
    map: stoneTopMaps.map,
    bumpMap: stoneTopMaps.bumpMap,
    bumpScale: 0.03,
    emissive: new THREE.Color("#22d3ee"),
    emissiveMap: runeDecorEmissive,
    emissiveIntensity: 1.35,
    roughness: 0.72,
    metalness: 0.08,
  });

  const summitRuneTop = new THREE.MeshStandardMaterial({
    map: stoneTopMaps.map,
    bumpMap: stoneTopMaps.bumpMap,
    bumpScale: 0.03,
    emissive: new THREE.Color("#38f8ff"),
    emissiveMap: summitRuneEmissive,
    emissiveIntensity: 2.1,
    roughness: 0.62,
    metalness: 0.12,
  });

  const wood = new THREE.MeshStandardMaterial({
    map: woodMaps.map,
    bumpMap: woodMaps.bumpMap,
    bumpScale: 0.035,
    roughness: 0.82,
    metalness: 0.05,
  });

  const darkWood = new THREE.MeshStandardMaterial({
    map: woodMaps.map,
    bumpMap: woodMaps.bumpMap,
    bumpScale: 0.03,
    color: new THREE.Color("#8b5a34"),
    roughness: 0.86,
    metalness: 0.06,
  });

  const cliff = new THREE.MeshStandardMaterial({
    map: cliffMaps.map,
    bumpMap: cliffMaps.bumpMap,
    bumpScale: 0.06,
    roughness: 0.94,
    metalness: 0.02,
  });

  const moss = new THREE.MeshStandardMaterial({
    color: "#6b9938",
    roughness: 0.92,
    metalness: 0.0,
  });

  const iron = new THREE.MeshStandardMaterial({
    color: "#363b47",
    roughness: 0.45,
    metalness: 0.72,
  });

  const torchGlowTex = buildGlowSprite("rgba(255,248,200,0.95)", "rgba(255,145,40,0.42)");
  const cyanGlowTex = buildGlowSprite("rgba(210,255,255,0.9)", "rgba(34,211,238,0.35)");

  return {
    stoneSide,
    stoneTop,
    runeDecorTop,
    summitRuneTop,
    wood,
    darkWood,
    cliff,
    moss,
    iron,
    torchGlowTex,
    cyanGlowTex,
  };
}
