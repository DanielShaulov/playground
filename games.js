/**
 * The game registry. Add an entry here and it shows up on the home screen.
 * `scripts/new-game.sh` appends to this automatically.
 *
 * id       — folder name under games/
 * title    — shown on the launcher tile
 * blurb    — one line of "what is this"
 * icon     — an emoji, used as the tile art
 */
export const GAMES = [
  {
    id: "tap-rush",
    title: "Tap Rush",
    blurb: "Hit every target before the clock runs out.",
    icon: "🎯",
  },
  {
    id: "stack",
    title: "Stack",
    blurb: "Drop blocks to build a tower. Miss and it narrows.",
    icon: "🧱",
  },
  {
    id: "alien-siege",
    title: "Alien Siege",
    blurb: "Drag to fly, auto-fire, hold off the swarm.",
    icon: "👾",
  },
  {
    id: "firewall-mage",
    title: "Firewall Mage",
    blurb: "Turn-based duels with malware. Level up, loot, keep your save.",
    icon: "🧙",
  },
  {
    id: "ferment",
    title: "The Brine Nook",
    blurb: "Ferment demo: read the jars, serve the window.",
    icon: "🫙",
  },
  {
    id: "perihelion",
    title: "Perihelion",
    blurb: "Sling through gravity wells. Hold mid-flight to grapple orbit.",
    icon: "🪐",
  },
  {
    id: "broadside",
    title: "Broadside!",
    blurb: "Cross the T, roar Port & Starboard volleys, plunder the archipelago.",
    icon: "🏴‍☠️",
  },
  {
    id: "honey-hollow",
    title: "Honey Hollow",
    blurb: "Plant a meadow, keep bees, sell the honey they make.",
    icon: "🐝",
  },
  {
    id: "lantern-keep",
    title: "Lantern Keep",
    blurb: "Spin the 3D tower, shove foes off ledges, keep your lantern burning.",
    icon: "🏮",
  },
  {
    id: "vesper-tide",
    title: "Vesper Tide",
    blurb:
      "Stormy 3D gothic swordplay: shatter flooded cathedrals, cross sea surges, defeat Odran.",
    icon: "🔱",
  },
];
