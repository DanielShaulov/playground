/**
 * Static content definitions for Lantern Keep:
 * 3 visual chapters, 5 enemies, 3 bosses, 8 physical-altar mutations, and 5 Keep Hearth upgrades.
 */

export const TOTAL_FLOORS = 12;

export const CHAPTERS = [
  {
    id: "watchtower",
    index: 0,
    name: "Mossy Watchtower",
    shortName: "Watchtower",
    floors: [1, 2, 3, 4],
    bossKind: "warden",
    bossName: "The Bridge Warden",
    palette: {
      skyTop: "#1a1e4d",
      skyBottom: "#090a1c",
      hemiSky: "#7d8ee8",
      hemiGround: "#2d1f44",
      moonColor: "#c8d7ff",
      rimColor: "#ffba73",
      fogTint: "#3c4680",
      stoneHue: "granite",
      accent: "#38f8ff",
    },
  },
  {
    id: "crypt",
    index: 1,
    name: "Ember Crypt",
    shortName: "Ember Crypt",
    floors: [5, 6, 7, 8],
    bossKind: "golem",
    bossName: "The Cinder Golem",
    palette: {
      skyTop: "#33141c",
      skyBottom: "#10060a",
      hemiSky: "#d97b66",
      hemiGround: "#2b1218",
      moonColor: "#ffd1b3",
      rimColor: "#ff6b35",
      fogTint: "#59282e",
      stoneHue: "basalt",
      accent: "#ff9b42",
    },
  },
  {
    id: "spire",
    index: 2,
    name: "Moonlit Spire",
    shortName: "Moonlit Spire",
    floors: [9, 10, 11, 12],
    bossKind: "hollow",
    bossName: "The Hollow Lantern",
    palette: {
      skyTop: "#1c1a4a",
      skyBottom: "#07081a",
      hemiSky: "#a6c4ff",
      hemiGround: "#251c48",
      moonColor: "#e2eeff",
      rimColor: "#93c5fd",
      fogTint: "#373c73",
      stoneHue: "slate",
      accent: "#a5f3fc",
    },
  },
];

export function chapterForFloor(floorNum) {
  if (floorNum <= 4) return CHAPTERS[0];
  if (floorNum <= 8) return CHAPTERS[1];
  return CHAPTERS[2];
}

export const ENEMY_TYPES = {
  stalker: {
    kind: "stalker",
    name: "Goblin Stalker",
    maxHp: 1,
    isBoss: false,
    heavy: false,
    emberReward: 3,
    desc: "Closes in and telegraphs an adjacent slash.",
  },
  slinger: {
    kind: "slinger",
    name: "Goblin Slinger",
    maxHp: 1,
    isBoss: false,
    heavy: false,
    emberReward: 4,
    range: 3,
    desc: "Locks a straight bolt line across gaps — great for friendly fire.",
  },
  brute: {
    kind: "brute",
    name: "Shield Brute",
    maxHp: 2,
    isBoss: false,
    heavy: true,
    emberReward: 6,
    desc: "2 HP. Telegraphs a heavy knockback slam; instant KO off cliffs.",
  },
  bomber: {
    kind: "bomber",
    name: "Cinder Bomber",
    maxHp: 1,
    isBoss: false,
    heavy: false,
    emberReward: 5,
    range: 3,
    desc: "Lobs a ticking Ember Bomb you can shove into enemies or off ledges.",
  },
  wisp: {
    kind: "wisp",
    name: "Shadow Wisp",
    maxHp: 1,
    isBoss: false,
    heavy: false,
    emberReward: 5,
    desc: "Blinks through dark tiles; pinned down when illuminated.",
  },
  warden: {
    kind: "warden",
    name: "The Bridge Warden",
    maxHp: 4,
    isBoss: true,
    heavy: true,
    emberReward: 25,
    desc: "Chapter 1 Boss. Sweeps a 3-tile cleave and calls Stalkers.",
  },
  golem: {
    kind: "golem",
    name: "The Cinder Golem",
    maxHp: 4,
    isBoss: true,
    heavy: true,
    immovableUnlessStunned: true,
    emberReward: 35,
    desc: "Chapter 2 Boss. Immovable until stunned by Flare; vulnerable to its own Ember Bombs.",
  },
  hollow: {
    kind: "hollow",
    name: "The Hollow Lantern",
    maxHp: 4,
    isBoss: true,
    heavy: true,
    emberReward: 50,
    desc: "Final Boss. Snuffs Braziers and blinks in shadow; keep the Spire lit to break it.",
  },
};

export const MUTATIONS = {
  heavy_buckler: {
    id: "heavy_buckler",
    name: "Heavy Buckler",
    icon: "🛡️",
    tier: "shrine",
    desc: "Shove pushes enemies and bombs 2 tiles instead of 1.",
  },
  spiked_rim: {
    id: "spiked_rim",
    name: "Spiked Rim",
    icon: "⚔️",
    tier: "shrine",
    desc: "Slamming enemies into stone walls deals +1 bonus damage.",
  },
  sunstone_lens: {
    id: "sunstone_lens",
    name: "Sunstone Lens",
    icon: "🔆",
    tier: "shrine",
    desc: "+1 Lantern vision radius permanently through Fog of War.",
  },
  cinder_boots: {
    id: "cinder_boots",
    name: "Cinder Treads",
    icon: "🥾",
    tier: "shrine",
    desc: "Immune to Ember Grates and never crumble Cracked Stone underfoot.",
  },
  grapple_hook: {
    id: "grapple_hook",
    name: "Hooked Gauntlet",
    icon: "🪝",
    tier: "ember",
    desc: "Tap a visible enemy or bomb 2 tiles away to yank them 1 tile toward you.",
  },
  oil_flask: {
    id: "oil_flask",
    name: "Wildfire Oil",
    icon: "🔥",
    tier: "ember",
    desc: "Lantern Flare ignites adjacent tiles for 2 turns, scorching enemies.",
  },
  soul_wick: {
    id: "soul_wick",
    name: "Soul Wick",
    icon: "✨",
    tier: "ember",
    desc: "Every 2 cliff KOs automatically rekindles +1 Lantern Flame.",
  },
  radiant_wave: {
    id: "radiant_wave",
    name: "Solar Prism",
    icon: "☀️",
    tier: "ember",
    desc: "Lantern Flare deals 1 direct damage to all adjacent enemies.",
  },
};

export const SHRINE_MUTATION_IDS = Object.values(MUTATIONS)
  .filter((m) => m.tier === "shrine")
  .map((m) => m.id);

export const EMBER_MUTATION_IDS = Object.values(MUTATIONS)
  .filter((m) => m.tier === "ember")
  .map((m) => m.id);

export const ALL_MUTATION_IDS = Object.keys(MUTATIONS);

export const KEEP_UPGRADES = [
  {
    id: "max_flame",
    name: "Brighter Wick",
    icon: "🔥",
    maxRank: 3,
    costs: [20, 50, 100],
    desc: "Start with +1 Flame & +1 Max Flame per rank (base 3).",
  },
  {
    id: "extra_rewind",
    name: "Second Time Wick",
    icon: "↩️",
    maxRank: 2,
    costs: [30, 80],
    desc: "+1 Turn Rewind per floor per rank (base 1).",
  },
  {
    id: "flare_charge",
    name: "Flare Resonance",
    icon: "☀️",
    maxRank: 2,
    costs: [35, 85],
    desc: "Reduce Lantern Flare recharge cost (3 → 2 → 1 KOs/Braziers).",
  },
  {
    id: "altar_sight",
    name: "Altar Beacon",
    icon: "💎",
    maxRank: 1,
    costs: [25],
    desc: "Faint golden beacons reveal Physical Altars even in Fog of War.",
  },
  {
    id: "ember_bounty",
    name: "Ember Harvest",
    icon: "✨",
    maxRank: 2,
    costs: [25, 70],
    desc: "+35% / +70% Keep Embers harvested from every run.",
  },
];

export function createDefaultMeta() {
  return {
    embers: 0,
    upgrades: {
      max_flame: 0,
      extra_rewind: 0,
      flare_charge: 0,
      altar_sight: 0,
      ember_bounty: 0,
    },
    stats: {
      runs: 0,
      wins: 0,
      bestFloor: 0,
      totalKills: 0,
      cliffKills: 0,
    },
  };
}

export function getUpgradeCost(meta, upgradeId) {
  const def = KEEP_UPGRADES.find((u) => u.id === upgradeId);
  if (!def) return null;
  const rank = meta.upgrades?.[upgradeId] ?? 0;
  if (rank >= def.maxRank) return null;
  return def.costs[rank];
}

export function buyKeepUpgrade(meta, upgradeId) {
  const cost = getUpgradeCost(meta, upgradeId);
  if (cost === null || meta.embers < cost) return false;
  meta.embers -= cost;
  meta.upgrades[upgradeId] = (meta.upgrades[upgradeId] ?? 0) + 1;
  return true;
}

export function getRunModifiers(meta) {
  const u = meta?.upgrades ?? {};
  return {
    maxFlame: 3 + (u.max_flame ?? 0),
    rewindsPerFloor: 1 + (u.extra_rewind ?? 0),
    flareMaxCharge: Math.max(1, 3 - (u.flare_charge ?? 0)),
    altarSight: (u.altar_sight ?? 0) > 0,
    emberMult: 1 + (u.ember_bounty ?? 0) * 0.35,
  };
}
