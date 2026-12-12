/**
 * Vesper Tide — Shared Content & Progression Definitions
 * Pure ESM data contract shared by core simulation, UI, and tests.
 */

export const ZONES = [
  {
    id: "courtyard",
    name: "THE SUNKEN CLOISTER",
    subtitle: "Outer Flooded Courtyard",
    zMin: -32,
    zMax: 16,
  },
  {
    id: "viaduct",
    name: "THE STORM VIADUCT",
    subtitle: "Wave-Swept Sea Bridge",
    zMin: -78,
    zMax: -32,
  },
  {
    id: "nave",
    name: "NAVE OF THE SUNKEN BELL",
    subtitle: "Sanctuary of Odran",
    zMin: -126,
    zMax: -78,
  },
];

export const BLESSINGS = [
  {
    id: "tempest_edge",
    name: "Tempest Edge",
    tag: "Offense",
    icon: "⚡",
    desc: "3rd combo hit calls down a lightning arc (+45% damage & chains to nearby foes).",
  },
  {
    id: "mirror_riposte",
    name: "Mirror Riposte",
    tag: "Parry",
    icon: "🪞",
    desc: "Storm Parry triggers a 5m water-shockwave nova dealing +70% stagger & AoE damage.",
  },
  {
    id: "breakers_weight",
    name: "Breaker's Weight",
    tag: "Destruction",
    icon: "🪨",
    desc: "Radiance Cleave shatters cracked pillars in 1 hit & deals +50% damage to staggered foes.",
  },
  {
    id: "gale_mantle",
    name: "Gale Mantle",
    tag: "Mobility",
    icon: "🌪️",
    desc: "Tide-Dash travels 25% farther, costs less stamina, and leaves scorching storm embers.",
  },
  {
    id: "bells_grace",
    name: "Bell's Grace",
    tag: "Sustain",
    icon: "🔔",
    desc: "Critical Ripostes & finishers restore +12 HP and +25% Radiance.",
  },
  {
    id: "tidecaller",
    name: "Tidecaller's Arc",
    tag: "Radiance",
    icon: "🌊",
    desc: "Radiance Cleave fires twin diverging storm waves across the flooded stone.",
  },
  {
    id: "iron_vigil",
    name: "Iron Vigil",
    tag: "Defense",
    icon: "🛡️",
    desc: "+35 Max HP and +80ms wider Storm Parry timing window.",
  },
  {
    id: "undertow_step",
    name: "Undertow Step",
    tag: "Tempo",
    icon: "⏱️",
    desc: "Dashing through an attack or wave grants +40% damage on your next strike.",
  },
  {
    id: "vesper_chalice",
    name: "Vesper Chalice",
    tag: "Flask",
    icon: "🧪",
    desc: "+1 Max Vesper Flask charge, +30% Flask healing, and 2s Poise Shield on sip.",
  },
];

export const BLESSINGS_BY_ID = Object.fromEntries(BLESSINGS.map((b) => [b.id, b]));

export const ENEMY_DEFS = {
  sentinel: {
    id: "sentinel",
    name: "Drowned Sentinel",
    hp: 95,
    damage: 18,
    staggerMax: 100,
    speed: 3.1,
    radius: 0.72,
    attackRange: 2.7,
    windupDur: 0.62,
    parryDur: 0.28,
    recoverDur: 0.95,
  },
  wraith: {
    id: "wraith",
    name: "Choir Wraith",
    hp: 70,
    damage: 15,
    staggerMax: 75,
    speed: 2.7,
    radius: 0.65,
    attackRange: 10.5,
    windupDur: 0.78,
    parryDur: 0.3,
    recoverDur: 1.35,
  },
  reaver: {
    id: "reaver",
    name: "Tide Reaver",
    hp: 180,
    damage: 26,
    staggerMax: 140,
    speed: 3.55,
    radius: 0.88,
    attackRange: 3.3,
    windupDur: 0.72,
    parryDur: 0.28,
    recoverDur: 1.05,
  },
  odran: {
    id: "odran",
    name: "Odran, the Bell-Warden",
    hp: 720,
    damage: 30,
    staggerMax: 180,
    speed: 3.25,
    radius: 1.45,
    attackRange: 4.5,
    windupDur: 0.82,
    parryDur: 0.3,
    recoverDur: 1.15,
  },
};

export const MEDALS = [
  {
    id: "cathedral_cleansed",
    name: "Cathedral Cleansed",
    icon: "🔱",
    desc: "Defeat Odran, the Bell-Warden.",
  },
  {
    id: "storm_parry_master",
    name: "Storm-Parry Virtuoso",
    icon: "⚡",
    desc: "Land 5 or more Storm Parries in a single Odyssey.",
  },
  {
    id: "iconoclast",
    name: "Pillar Breaker",
    icon: "🪨",
    desc: "Shatter 4 or more Gothic pillars during a climb.",
  },
  {
    id: "untouched_vespers",
    name: "Untouched Vespers",
    icon: "🕊️",
    desc: "Defeat Odran without taking boss damage.",
  },
  {
    id: "speed_pilgrim",
    name: "Tide-Runner",
    icon: "⏳",
    desc: "Cleanse the cathedral in under 4 minutes.",
  },
  {
    id: "abyssal_ascendant",
    name: "Abyssal Ascendant",
    icon: "👑",
    desc: "Complete an Abyssal NG+ run.",
  },
];

export const MEDALS_BY_ID = Object.fromEntries(MEDALS.map((m) => [m.id, m]));

export function createDefaultMeta() {
  return {
    version: 1,
    wins: 0,
    bestTimeSec: null,
    bestParries: 0,
    highestNgPlus: 0,
    bossRushUnlocked: false,
    medals: [],
    soundEnabled: true,
    quality: "auto",
    coachDismissed: false,
  };
}
