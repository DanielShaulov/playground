/**
 * Headless Playwright iPhone 13 portrait browser test for Lantern Keep.
 * Verifies:
 *  - Clean load & zero console/page errors
 *  - Keep Hearth meta-progression upgrade purchase & persistence
 *  - Starting a climb, casting Radial Lantern Flare, Wait, Rewind (Time Wick), and Rotate
 *  - Turn-level auto-save & Continue Climb resume across page reload
 *  - Chapter 2 (Ember Crypt) and Chapter 3 (Moonlit Spire) Boss Arena seeded resume rendering
 * Run: node tests/lantern-keep/browser.test.mjs
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright-core";
import { serve } from "../honey-hollow/browser/serve.mjs";
import { createDefaultMeta } from "../../games/lantern-keep/core/content.js";
import { createRun, loadFloorIntoRun, serializeRun } from "../../games/lantern-keep/core/engine.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS_DIR = process.env.LK_SHOTS_DIR || "";
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const executablePath =
  process.env.CHROMIUM ??
  (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);

const server = await serve(ROOT);
const browser = await chromium.launch({
  executablePath,
  args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"],
});

const errors = [];
try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });

  // 1. Seed 60 Keep Embers and verify Keep Hearth upgrade purchase!
  await page.goto(`${server.url}games/lantern-keep/index.html`, { waitUntil: "load" });
  await page.evaluate(() => {
    localStorage.setItem(
      "playground:lantern-keep:meta",
      JSON.stringify({
        embers: 60,
        upgrades: {
          max_flame: 0,
          extra_rewind: 0,
          flare_charge: 0,
          altar_sight: 0,
          ember_bounty: 0,
        },
        stats: { runs: 1, wins: 0, bestFloor: 4, totalKills: 12, cliffKills: 7 },
      }),
    );
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(450);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "01_title.png") });

  assert.equal(await page.locator("#meta-embers").textContent(), "60");
  await page.locator("#btn-open-hearth").click();
  await page.waitForTimeout(200);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "02_hearth.png") });

  // Buy Brighter Wick (20 Embers -> 40 left, maxFlame 3 -> 4)
  await page.locator("#hearth-list .lk-buy-btn").first().click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#hearth-embers").textContent(), "40");
  await page.locator("#btn-close-hearth").click();

  // 1b. Verify How to Play guide opens & closes cleanly from Title screen
  await page.locator("#btn-title-guide").click();
  await page.waitForTimeout(200);
  assert.equal(await page.locator("#lk-guide").isVisible(), true, "Guide modal should open");
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "02b_guide.png") });
  await page.locator("#btn-close-guide").click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#lk-guide").isVisible(), false, "Guide modal should close");

  // 2. Start a new climb -> verify 4 Flame pips (from Brighter Wick!), tutorial coach visible & Flare ready
  await page.locator("#btn-new-run").click();
  await page.waitForTimeout(700);
  const flameCount = await page.locator("#lk-flames .lk-flame-pip").count();
  assert.equal(flameCount, 4, "Brighter Wick should grant 4 Flame pips");
  assert.match(await page.locator("#lk-floor").textContent(), /F1\/12/);
  assert.equal(
    await page.locator("#lk-coach").isVisible(),
    true,
    "In-game tutorial coach must appear on fresh Floor 1 climb",
  );
  assert.match(await page.locator("#lk-coach-text").textContent(), /Tap|cyan|SHOVE|Red tile/i);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "03_floor1_fog.png") });

  // 2b. Verify dismissing tutorial coach persists & re-enabling via in-game Guide works
  await page.locator("#btn-coach-skip").click();
  await page.waitForTimeout(150);
  assert.equal(
    await page.locator("#lk-coach").isVisible(),
    false,
    "Coach should hide when skipped",
  );
  await page.locator("#btn-guide").click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#lk-guide").isVisible(), true);
  assert.equal(await page.locator("#btn-reset-hints").isVisible(), true);
  await page.locator("#btn-reset-hints").click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator("#lk-guide").isVisible(), false);
  assert.equal(
    await page.locator("#lk-coach").isVisible(),
    true,
    "Coach should reappear after reset",
  );

  // 3. Cast Radial Lantern Flare -> illuminates entire tower & depletes charge
  await page.locator("#btn-flare").click();
  await page.waitForTimeout(600);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "04_floor1_flare.png") });
  const flareLblAfter = await page.locator("#lbl-flare").textContent();
  assert.match(flareLblAfter, /0\/3/, "Flare charge should reset after casting");

  // 4. Test Rewind (Time Wick) -> restores Flare charge back to ready!
  await page.locator("#btn-rewind").click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#lbl-flare").textContent(), "FLARE!");
  assert.equal(await page.locator("#lbl-rewind").textContent(), "0");

  // 5. Rotate tower & reload -> verify Continue Climb resumes exact saved run!
  await page.locator("#btn-rot-r").click();
  await page.waitForTimeout(450);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(350);
  assert.equal(
    await page.locator("#btn-continue").isVisible(),
    true,
    "Continue Climb must appear after reload",
  );
  await page.locator("#btn-continue").click();
  await page.waitForTimeout(550);
  assert.match(await page.locator("#lk-floor").textContent(), /F1\/12/);

  // 6. Floor 2 defeat regression test (verifies run_lost -> openEndScreen does not hang!)
  const meta = createDefaultMeta();
  const doomRun = createRun("floor2-defeat-check", meta);
  loadFloorIntoRun(doomRun, 2);
  doomRun.player.flame = 1;
  doomRun.embersEarned = 18;
  doomRun.flareLitTurns = 2;
  doomRun.litKeys = doomRun.tiles.map((t) => `${t.x},${t.z}`);
  const attacker = doomRun.enemies[0];
  assert.ok(attacker, "Floor 2 must have at least one enemy");
  attacker.intent = {
    kind: "melee",
    target: { x: doomRun.player.x, z: doomRun.player.z },
    dx: Math.sign(doomRun.player.x - attacker.x) || 1,
    dz: Math.sign(doomRun.player.z - attacker.z),
    dmg: 1,
    knock: false,
  };
  await page.evaluate(
    (payload) => {
      localStorage.setItem("playground:lantern-keep:activeRun", payload);
    },
    JSON.stringify(serializeRun(doomRun)),
  );
  await page.reload({ waitUntil: "load" });
  await page.locator("#btn-continue").click();
  await page.waitForTimeout(550);
  assert.match(await page.locator("#lk-floor").textContent(), /F2\/12/);
  assert.match(
    await page.locator("#lk-coach-text").textContent(),
    /Red tile/,
    "Coach should warn when standing on a crimson telegraph tile",
  );

  // Wait a turn -> enemy strikes final Flame -> Lantern Extinguished overlay MUST appear cleanly!
  await page.locator("#btn-wait").click();
  await page.waitForTimeout(950);
  assert.equal(
    await page.locator("#lk-end").isVisible(),
    true,
    "End overlay must appear on Floor 2 defeat instead of hanging",
  );
  assert.equal(await page.locator("#end-badge").textContent(), "Lantern Extinguished");
  assert.equal(await page.locator("#end-title").textContent(), "Fell on Floor 2");
  assert.match(await page.locator("#end-embers").textContent(), /\+18/);
  assert.equal(await page.locator("#lk-hud").isVisible(), false);
  assert.equal(await page.locator("#lk-dock").isVisible(), false);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "04b_floor2_defeat.png") });

  // Verify activeRun was cleared from storage & Embers harvested (40 -> 58)
  const storageAfterLoss = await page.evaluate(() => ({
    activeRun: localStorage.getItem("playground:lantern-keep:activeRun"),
    meta: JSON.parse(localStorage.getItem("playground:lantern-keep:meta") || "{}"),
  }));
  assert.equal(storageAfterLoss.activeRun, null, "activeRun must be cleared after defeat");
  assert.equal(storageAfterLoss.meta.embers, 58, "Keep Embers must increment on defeat");

  // Verify New Climb button on end screen cleanly restarts on Floor 1
  await page.locator("#btn-end-again").click();
  await page.waitForTimeout(550);
  assert.equal(await page.locator("#lk-end").isVisible(), false);
  assert.match(await page.locator("#lk-floor").textContent(), /F1\/12/);

  // 7. Seed Chapter 2 Boss (Floor 8: Cinder Golem) & Chapter 3 Boss (Floor 12: Hollow Lantern) via localStorage
  const bossRun = createRun("boss-check", meta);
  loadFloorIntoRun(bossRun, 8);
  bossRun.flareLitTurns = 2; // Lit view for visual audit
  bossRun.litKeys = bossRun.tiles.map((t) => `${t.x},${t.z}`);
  const f8Json = JSON.stringify(serializeRun(bossRun));

  await page.evaluate((payload) => {
    localStorage.setItem("playground:lantern-keep:activeRun", payload);
  }, f8Json);
  await page.reload({ waitUntil: "load" });
  await page.locator("#btn-continue").click();
  await page.waitForTimeout(750);
  assert.match(await page.locator("#lk-floor").textContent(), /F8\/12/);
  assert.match(await page.locator("#lk-goal").textContent(), /Cinder Golem/);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "05_ch2_golem.png") });

  loadFloorIntoRun(bossRun, 12);
  bossRun.flareLitTurns = 2;
  bossRun.litKeys = bossRun.tiles.map((t) => `${t.x},${t.z}`);
  const f12Json = JSON.stringify(serializeRun(bossRun));
  await page.evaluate((payload) => {
    localStorage.setItem("playground:lantern-keep:activeRun", payload);
  }, f12Json);
  await page.reload({ waitUntil: "load" });
  await page.locator("#btn-continue").click();
  await page.waitForTimeout(750);
  assert.match(await page.locator("#lk-floor").textContent(), /F12\/12/);
  assert.match(await page.locator("#lk-goal").textContent(), /Hollow Lantern/);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "06_ch3_hollow.png") });

  assert.equal(errors.length, 0, `Browser errors encountered: ${errors.join("; ")}`);
  console.log(
    "ok   lantern-keep browser test: title, guide, tutorial coach, Keep Hearth, Flare, Rewind, auto-save, Floor 2 defeat end-screen, Ch2 & Ch3 bosses clean",
  );
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
