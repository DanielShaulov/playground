/**
 * Vesper Tide — Shared World & Combat Content Definitions
 * Pure action progression anchored to Sanctuary Braziers (no card drafts or menus).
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

export const SWORD_TIERS = [
  {
    tier: 0,
    name: "Vesper Greatsword",
    dmgMult: 1.0,
    cleaveRadius: 1.7,
    cleaveDmg: 72,
    comboLightning: false,
  },
  {
    tier: 1,
    name: "Storm-Tempered Edge",
    dmgMult: 1.22,
    cleaveRadius: 1.9,
    cleaveDmg: 86,
    comboLightning: false,
  },
  {
    tier: 2,
    name: "Tidebreaker Edge",
    dmgMult: 1.42,
    cleaveRadius: 2.35,
    cleaveDmg: 102,
    comboLightning: true,
  },
  {
    tier: 3,
    name: "Vesper Sovereign",
    dmgMult: 1.65,
    cleaveRadius: 2.6,
    cleaveDmg: 122,
    comboLightning: true,
  },
];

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
    parryDur: 0.3,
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
    parryDur: 0.32,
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
    parryDur: 0.3,
    recoverDur: 1.05,
  },
  odran: {
    id: "odran",
    name: "Odran, the Bell-Warden",
    hp: 740,
    damage: 30,
    staggerMax: 180,
    speed: 3.25,
    radius: 1.45,
    attackRange: 4.5,
    windupDur: 0.82,
    parryDur: 0.32,
    recoverDur: 1.15,
  },
};

export function createDefaultMeta() {
  return {
    version: 2,
    wins: 0,
    bestTimeSec: null,
    bestParries: 0,
    soundEnabled: true,
    quality: "auto",
  };
}
