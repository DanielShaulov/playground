/**
 * Vesper Tide — Shared 3D World Geometry, Ocean Gerstner Math,
 * Walkable Bounds, and Blueprint Layout.
 * Single source of truth used by both core/sim.js and 3D scene builder (game.js).
 */

/** 6-Octave Gerstner wave spectrum shared verbatim with shaders/ocean.js */
export const OCEAN_WAVES = [
  { dirX: 0.94, dirZ: 0.34, amp: 0.95, freq: 0.085, speed: 1.55, steepness: 0.52 },
  { dirX: 0.78, dirZ: -0.62, amp: 0.58, freq: 0.145, speed: 1.95, steepness: 0.48 },
  { dirX: 0.52, dirZ: 0.85, amp: 0.34, freq: 0.23, speed: 2.35, steepness: 0.42 },
  { dirX: -0.45, dirZ: 0.89, amp: 0.22, freq: 0.36, speed: 2.85, steepness: 0.35 },
  { dirX: 0.98, dirZ: -0.18, amp: 0.14, freq: 0.54, speed: 3.45, steepness: 0.32 },
  { dirX: 0.31, dirZ: -0.95, amp: 0.08, freq: 0.82, speed: 4.1, steepness: 0.28 },
];

export const BASE_OCEAN_Y = -1.65;
export const FLOOD_WATER_Y_COURTYARD = 0.18;
export const FLOOD_WATER_Y_NAVE = 1.78;
export const SURGE_CYCLE_SEC = 11.5;

/**
 * Evaluate exact ocean surface Y height at world (x, z, time).
 * Matches the vertical displacement of shaders/ocean.js.
 */
export function evalOceanHeight(x, z, time) {
  let y = BASE_OCEAN_Y;
  for (let i = 0; i < OCEAN_WAVES.length; i++) {
    const w = OCEAN_WAVES[i];
    const phase = w.freq * (w.dirX * x + w.dirZ * z) + w.speed * time;
    y += w.amp * Math.sin(phase);
  }
  return y;
}

/**
 * Deterministic Viaduct Tidal Surge wave cycle.
 * Sweeps across the Storm Viaduct from west (-x) to east (+x) every 11.5s.
 */
export function evalSurgeState(time, viaductActive = true) {
  if (!viaductActive) {
    return {
      phase: "calm",
      progress: 0,
      waveX: -24,
      crestHeight: 0,
      zMin: -72,
      zMax: -36,
    };
  }
  const t = ((time % SURGE_CYCLE_SEC) + SURGE_CYCLE_SEC) % SURGE_CYCLE_SEC;
  // 0..5.2 calm, 5.2..7.8 telegraph swell west of viaduct, 7.8..10.2 washing sweep, 10.2..11.5 settle
  if (t < 5.2) {
    return { phase: "calm", progress: t / 5.2, waveX: -24, crestHeight: 0.4, zMin: -72, zMax: -36 };
  }
  if (t < 7.8) {
    const p = (t - 5.2) / 2.6;
    return {
      phase: "telegraph",
      progress: p,
      waveX: -18 + p * 10,
      crestHeight: 1.8 + p * 1.4,
      zMin: -72,
      zMax: -36,
    };
  }
  if (t < 10.2) {
    const p = (t - 7.8) / 2.4;
    return {
      phase: "washing",
      progress: p,
      waveX: -8 + p * 16,
      crestHeight: 3.1 - p * 0.4,
      zMin: -72,
      zMax: -36,
    };
  }
  const p = (t - 10.2) / 1.3;
  return {
    phase: "calm",
    progress: p,
    waveX: 8 + p * 14,
    crestHeight: 2.0 * (1 - p),
    zMin: -72,
    zMax: -36,
  };
}

export const REFUGE_ALCOVES = [
  { xMin: -6.2, xMax: -3.7, zMin: -51, zMax: -45, y: 2.25 },
  { xMin: 3.7, xMax: 6.2, zMin: -51, zMax: -45, y: 2.25 },
  { xMin: -6.2, xMax: -3.7, zMin: -67, zMax: -61, y: 2.25 },
  { xMin: 3.7, xMax: 6.2, zMin: -67, zMax: -61, y: 2.25 },
];

/** Exact walkable stone floor height at (x, z). */
export function getFloorHeight(x, z) {
  if (z >= -28) {
    // Brazier I dais
    const dx = x;
    const dz = z + 24;
    if (dx * dx + dz * dz < 2.75 * 2.75) return 0.28;
    return 0.0;
  }
  if (z >= -34) {
    // Grand steps ascending from 0.0 (z=-28) to 1.6 (z=-34)
    const t = (-28 - z) / 6.0;
    return Math.max(0, Math.min(1, t)) * 1.6;
  }
  if (z >= -78) {
    for (const r of REFUGE_ALCOVES) {
      if (x >= r.xMin && x <= r.xMax && z >= r.zMin && z <= r.zMax) {
        return r.y;
      }
    }
    return 1.6;
  }
  if (z < -120.5) {
    return 1.98;
  }
  return 1.6;
}

export function getZoneForZ(z) {
  if (z > -32) return "courtyard";
  if (z > -78) return "viaduct";
  return "nave";
}

export function isOnRefuge(x, z) {
  for (const r of REFUGE_ALCOVES) {
    if (x >= r.xMin && x <= r.xMax && z >= r.zMin && z <= r.zMax) return true;
  }
  return false;
}

/** Clamp an actor position smoothly inside the continuous walkable cathedral bounds. */
export function clampToWalkable(x, z, radius = 0.55, portcullisOpen = false, bossLocked = false) {
  let cz = z;
  let cx = x;

  if (!portcullisOpen && cz < -76.2 + radius) {
    cz = -76.2 + radius;
  }
  if (bossLocked && cz > -87.0 - radius) {
    cz = -87.0 - radius;
  }

  cz = Math.max(-123.0 + radius, Math.min(14.5 - radius, cz));

  if (cz >= -28) {
    const maxX = 12.6 - radius;
    cx = Math.max(-maxX, Math.min(maxX, cx));
  } else if (cz >= -34) {
    // Smooth funnel from courtyard to stairs width
    const t = (-28 - cz) / 6.0;
    const halfW = 8.4 - t * 3.6 - radius;
    cx = Math.max(-halfW, Math.min(halfW, cx));
  } else if (cz >= -78) {
    // Viaduct width expands inside refuge bays
    let halfW = 4.65 - radius;
    for (const r of REFUGE_ALCOVES) {
      if (cz >= r.zMin - 0.3 && cz <= r.zMax + 0.3) {
        halfW = 6.1 - radius;
        break;
      }
    }
    cx = Math.max(-halfW, Math.min(halfW, cx));
  } else {
    const maxX = 13.8 - radius;
    cx = Math.max(-maxX, Math.min(maxX, cx));
  }

  return { x: cx, z: cz };
}

export const WORLD_LAYOUT = {
  heroSpawn: { x: 0, z: 10.5 },
  braziers: [
    {
      id: "brazier_1",
      zone: "courtyard",
      name: "Cloister Flame",
      x: 0,
      y: 0.28,
      z: -24.0,
      radius: 1.05,
    },
    {
      id: "brazier_2",
      zone: "viaduct",
      name: "Viaduct Beacon",
      x: 0,
      y: 1.6,
      z: -72.0,
      radius: 1.05,
    },
    {
      id: "brazier_3",
      zone: "nave",
      name: "Sanctuary Threshold",
      x: 0,
      y: 1.6,
      z: -84.0,
      radius: 1.05,
    },
  ],
  destructibles: [
    // Courtyard 4 cracked pillars + urns + timber barricades
    { id: "pil_c1", kind: "pillar", zone: "courtyard", x: -6.0, z: 2.0, radius: 0.92, hp: 60 },
    { id: "pil_c2", kind: "pillar", zone: "courtyard", x: 6.0, z: 2.0, radius: 0.92, hp: 60 },
    { id: "pil_c3", kind: "pillar", zone: "courtyard", x: -6.0, z: -13.0, radius: 0.92, hp: 60 },
    { id: "pil_c4", kind: "pillar", zone: "courtyard", x: 6.0, z: -13.0, radius: 0.92, hp: 60 },
    { id: "pil_v1", kind: "pillar", zone: "viaduct", x: -2.8, z: -46.0, radius: 0.85, hp: 55 },
    { id: "pil_v2", kind: "pillar", zone: "viaduct", x: 2.8, z: -62.0, radius: 0.85, hp: 55 },
    // 6 Boss Nave Pillars (critical tactical cover & Odran charge stagger mechanic!)
    { id: "pil_n1", kind: "pillar", zone: "nave", x: -7.2, z: -94.0, radius: 0.95, hp: 75 },
    { id: "pil_n2", kind: "pillar", zone: "nave", x: 7.2, z: -94.0, radius: 0.95, hp: 75 },
    { id: "pil_n3", kind: "pillar", zone: "nave", x: -7.2, z: -104.0, radius: 0.95, hp: 75 },
    { id: "pil_n4", kind: "pillar", zone: "nave", x: 7.2, z: -104.0, radius: 0.95, hp: 75 },
    { id: "pil_n5", kind: "pillar", zone: "nave", x: -7.2, z: -114.0, radius: 0.95, hp: 75 },
    { id: "pil_n6", kind: "pillar", zone: "nave", x: 7.2, z: -114.0, radius: 0.95, hp: 75 },
    // Timber barricades & reliquary urns
    { id: "bar_1", kind: "barricade", zone: "courtyard", x: -3.4, z: -6.5, radius: 1.0, hp: 30 },
    { id: "bar_2", kind: "barricade", zone: "courtyard", x: 3.4, z: -6.5, radius: 1.0, hp: 30 },
    { id: "bar_3", kind: "barricade", zone: "viaduct", x: -1.6, z: -55.0, radius: 1.0, hp: 30 },
    { id: "bar_4", kind: "barricade", zone: "viaduct", x: 1.6, z: -55.0, radius: 1.0, hp: 30 },
    { id: "urn_1", kind: "urn", zone: "courtyard", x: -9.5, z: 7.5, radius: 0.55, hp: 15 },
    { id: "urn_2", kind: "urn", zone: "courtyard", x: -8.6, z: 8.8, radius: 0.55, hp: 15 },
    { id: "urn_3", kind: "urn", zone: "courtyard", x: 9.5, z: 7.5, radius: 0.55, hp: 15 },
    { id: "urn_4", kind: "urn", zone: "courtyard", x: 9.8, z: -3.5, radius: 0.55, hp: 15 },
    { id: "urn_5", kind: "urn", zone: "courtyard", x: -9.8, z: -3.5, radius: 0.55, hp: 15 },
    { id: "urn_6", kind: "urn", zone: "courtyard", x: -9.5, z: -18.5, radius: 0.55, hp: 15 },
    { id: "urn_7", kind: "urn", zone: "courtyard", x: 9.5, z: -18.5, radius: 0.55, hp: 15 },
    { id: "urn_8", kind: "urn", zone: "viaduct", x: -4.8, z: -48.0, radius: 0.55, hp: 15 },
    { id: "urn_9", kind: "urn", zone: "viaduct", x: 4.8, z: -64.0, radius: 0.55, hp: 15 },
    { id: "urn_10", kind: "urn", zone: "nave", x: -11.0, z: -90.0, radius: 0.55, hp: 15 },
    { id: "urn_11", kind: "urn", zone: "nave", x: 11.0, z: -90.0, radius: 0.55, hp: 15 },
    { id: "urn_12", kind: "urn", zone: "nave", x: -11.0, z: -110.0, radius: 0.55, hp: 15 },
    { id: "urn_13", kind: "urn", zone: "nave", x: 11.0, z: -110.0, radius: 0.55, hp: 15 },
    { id: "urn_14", kind: "urn", zone: "nave", x: 0.0, z: -119.0, radius: 0.55, hp: 15 },
  ],
  spawns: [
    // Courtyard opening duel + pack
    { id: "e_c1", type: "sentinel", zone: "courtyard", x: 0.0, z: 0.5, wakeZ: 14.0 },
    { id: "e_c2", type: "sentinel", zone: "courtyard", x: -3.8, z: -14.5, wakeZ: -2.0 },
    { id: "e_c3", type: "wraith", zone: "courtyard", x: 4.0, z: -16.5, wakeZ: -2.0 },
    // Viaduct encounters
    { id: "e_v1", type: "sentinel", zone: "viaduct", x: -1.6, z: -42.0, wakeZ: -28.0 },
    { id: "e_v2", type: "wraith", zone: "viaduct", x: 2.2, z: -49.5, wakeZ: -32.0 },
    { id: "e_v3", type: "reaver", zone: "viaduct", x: 0.0, z: -61.5, wakeZ: -46.0 },
    { id: "e_v4", type: "sentinel", zone: "viaduct", x: -2.0, z: -66.5, wakeZ: -50.0 },
    // Boss Odran in Grand Nave
    {
      id: "boss_odran",
      type: "odran",
      zone: "nave",
      x: 0.0,
      z: -112.0,
      wakeZ: -88.0,
      isBoss: true,
    },
  ],
  bellPos: { x: 0, y: 12.2, z: -104.0 },
  roseWindowPos: { x: 0, y: 10.6, z: -125.6 },
  portcullisPos: { x: 0, y: 1.6, z: -77.5 },
};
