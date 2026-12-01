# Lantern Keep — Design & Architecture Plan

Portrait, one-handed 3D turn-based roguelite tactics built with Three.js.

## Core Loop

- **12-floor procedural climb** across 3 visual chapters (4 floors each):
  - Floors 1–4: **Mossy Watchtower** → Boss: _The Bridge Warden_
  - Floors 5–8: **Ember Crypt** → Boss: _The Cinder Golem_
  - Floors 9–12: **Moonlit Spire** → Boss: _The Hollow Lantern_
- **Varied objectives:** Clear all enemies, Escape to Summit Rune, Light all Braziers, and Chapter Boss Showdowns (F4, F8, F12).
- **True Fog of War + Flame-as-Life:** Lantern Flame (`1..maxFlame`) is both health and 3D vision radius. Unlit tiles show dim moonlit stonework while hiding enemies and hazards until lit by the knight's lantern, lit Braziers, or Lantern Flare.
- **Strict 1-turn telegraphs (_Into the Breach_ style):** Enemies lock a visible target tile or line-of-sight beam before attacking next turn, enabling sidesteps, friendly-fire shoves, and bomb kicks.
- **Physical Tower Altars:** Mutations live physically on risky 3D pedestals on the tower (free _Lantern Shrines_ and risk-reward _Ember Altars_ that trade 1 Flame for stronger mutations).
- **Radial Lantern Flare:** Blasts light across the whole tower for 1 turn, lights adjacent Braziers, and pushes adjacent enemies & bombs outward 1 tile (stunning the Cinder Golem). Recharges from kills and lighting Braziers.
- **1 Rewind ("Time Wick") per floor** (upgradeable in the Keep Hearth) + full turn-level auto-save via `shared/storage.js`.
- **Keep Hearth meta-progression:** Spend harvested Keep Embers between runs on permanent upgrades (_Brighter Wick_, _Second Time Wick_, _Flare Resonance_, _Altar Beacon_, _Ember Harvest_).

## Module Layout

- `games/lantern-keep/core/rng.js` — Seeded PRNG (`mulberry32`)
- `games/lantern-keep/core/content.js` — Chapters, enemies, bosses, mutations, Keep Hearth upgrades
- `games/lantern-keep/core/generator.js` — Seeded 3D multi-elevation tower generator with BFS reachability verification
- `games/lantern-keep/core/engine.js` — Pure deterministic rules, Fog of War, telegraphs, friendly fire, serialization
- `games/lantern-keep/textures.js` — Chapter-themed procedural PBR canvas textures
- `games/lantern-keep/meshes.js` — Stylized 3D diorama, 5 enemies, 3 bosses, bombs, braziers, altars, 3D telegraphs
- `games/lantern-keep/game.js` — Three.js renderer, one-thumb touch/raycast controls, Keep Hearth UI, Web Audio SFX
- `tests/lantern-keep/` — Rules unit tests, headless Monte-Carlo bot sim, and Playwright iPhone browser tests
