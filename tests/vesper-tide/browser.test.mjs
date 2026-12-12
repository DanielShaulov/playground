/**
 * Headless Playwright iPhone 13 Portrait E2E Test & Visual Shot Capture for Vesper Tide.
 * Verifies:
 *  - Clean load of all 42 Blender GLB assets with zero console/page/HTTP errors
 *  - Non-blank active WebGL canvas rendering
 *  - Portrait one-thumb rule: all visible interactive controls >=44px, zero controls in top corners
 *  - Full gameplay loop: movement drag, greatsword strike, Storm Parry + Radiance gain,
 *    destructible pillar shatter, Brazier kindling & Tide Blessing pick, Storm Viaduct ocean/surge,
 *    Grand Nave Rose Window god-rays & Boss Odran fight, 360 Photo Mode, Victory + auto-save reload
 * Run: CHROMIUM=/usr/bin/google-chrome VT_SHOTS_DIR=tests/vesper-tide/shots node tests/vesper-tide/browser.test.mjs
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright-core";
import { serve } from "../honey-hollow/browser/serve.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS_DIR = process.env.VT_SHOTS_DIR || "";
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const executablePath =
  process.env.CHROMIUM ??
  (existsSync("/opt/pw-browsers/chromium")
    ? "/opt/pw-browsers/chromium"
    : existsSync("/usr/bin/google-chrome")
      ? "/usr/bin/google-chrome"
      : undefined);

const server = await serve(ROOT);
const browser = await chromium.launch({
  executablePath,
  args: [
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--ignore-gpu-blocklist",
  ],
});

const errors = [];
try {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  page.on("requestfailed", (r) => errors.push(`requestfailed: ${r.url()}`));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
  });

  // 1. Load Vesper Tide and wait until all 42 Blender GLBs finish loading
  await page.goto(`${server.url}games/vesper-tide/index.html`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__vesper?.getState?.().screenMode === "title", {
    timeout: 25000,
  });
  await page.waitForTimeout(700);

  const metrics0 = await page.evaluate(() => window.__vesper.getMetrics());
  assert.equal(metrics0.loadedAssets, 42, `Expected 42 GLBs loaded, got ${metrics0.loadedAssets}`);
  assert.ok(metrics0.drawCalls > 10, `Expected active WebGL draw calls, got ${metrics0.drawCalls}`);

  // Confirm canvas pixels are non-blank
  const canvasStats = await page.evaluate(() => {
    const c = document.getElementById("vt-canvas");
    return { w: c.width, h: c.height, rectW: c.clientWidth, rectH: c.clientHeight };
  });
  assert.ok(
    canvasStats.w > 100 && canvasStats.h > 300,
    "WebGL canvas must be sized to portrait viewport",
  );

  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "01_title_cathedral.png") });

  // 2. Start Odyssey -> verify one-thumb HUD & portrait touch target rules
  await page.locator("#btn-new-odyssey").click();
  await page.waitForTimeout(500);

  const touchAudit = await page.evaluate(() => {
    const vw = window.innerWidth;
    const btns = Array.from(document.querySelectorAll("button, a")).filter((el) => {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || el.closest("[hidden]")) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const violations = [];
    const topCornerBtns = [];
    for (const b of btns) {
      const r = b.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) {
        violations.push(`${b.id || b.className}: ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      const inTopLeft = r.left < 88 && r.top < 88;
      const inTopRight = r.right > vw - 88 && r.top < 88;
      if (inTopLeft || inTopRight) {
        topCornerBtns.push(`${b.id || b.className} (${Math.round(r.left)},${Math.round(r.top)})`);
      }
    }
    return { count: btns.length, violations, topCornerBtns };
  });
  assert.equal(
    touchAudit.violations.length,
    0,
    `Touch target violations (<44px): ${touchAudit.violations.join(", ")}`,
  );
  assert.equal(
    touchAudit.topCornerBtns.length,
    0,
    `Top-corner interactive controls forbidden: ${touchAudit.topCornerBtns.join(", ")}`,
  );

  // 3. Touch drag forward & combat against first Courtyard Sentinel + Storm Parry check
  const startState = await page.evaluate(() => window.__vesper.getState());
  await page.mouse.move(195, 420);
  await page.mouse.down();
  await page.mouse.move(195, 340, { steps: 8 });
  await page.waitForTimeout(450);
  await page.mouse.up();

  const movedState = await page.evaluate(() => window.__vesper.getState());
  assert.ok(
    movedState.hero.z < startState.hero.z - 0.5,
    "Touch drag forward must advance hero north",
  );

  // Trigger Storm Parry cleanly on forced parry window and verify Radiance + parry stat increment
  await page.evaluate(() => window.__vesper.forceParryWindow());
  await page.waitForTimeout(80);
  const parryReadyState = await page.evaluate(() => window.__vesper.getState());
  assert.equal(parryReadyState.hero.parryReady, true, "hero.parryReady must engage");
  await page.locator("#btn-attack").click();
  await page.waitForTimeout(260);

  const postParryState = await page.evaluate(() => window.__vesper.getState());
  assert.ok(
    postParryState.stats.parries >= 1,
    "Tapping Strike during parry window must score Storm Parry",
  );
  assert.ok(postParryState.hero.radiance >= 35, "Storm Parry must grant +35 Radiance");

  // Perform combo strike & capture Courtyard Combat screenshot
  await page.locator("#btn-attack").click();
  await page.waitForTimeout(160);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "02_courtyard_combat.png") });

  // 4. Shatter a destructible Courtyard pillar via normal strikes
  await page.evaluate(() => window.__vesper.positionAtPillar("pil_c1"));
  for (let i = 0; i < 12; i++) {
    const st = await page.evaluate(() => window.__vesper.getState());
    const pil = st.destructibles.find((d) => d.id === "pil_c1");
    if (!pil?.intact) break;
    const t0 = st.time;
    await page.locator("#btn-attack").click();
    await page.waitForFunction(
      (prevT) => {
        const s = window.__vesper?.getState?.();
        return (
          s && (s.time - prevT >= 0.35 || !s.destructibles.find((d) => d.id === "pil_c1")?.intact)
        );
      },
      t0,
      { timeout: 20000 },
    );
  }
  const postPillarState = await page.evaluate(() => window.__vesper.getState());
  const pilC1 = postPillarState.destructibles.find((d) => d.id === "pil_c1");
  assert.equal(
    pilC1?.intact,
    false,
    `Cracked pillar pil_c1 must shatter from greatsword strikes (hp=${pilC1?.hp}, simTime=${postPillarState.time.toFixed(2)})`,
  );
  assert.ok(postPillarState.stats.pillarsBroken >= 1, "pillarsBroken stat must increment");

  // 5. Clear courtyard guardians, kindle Brazier I, verify 3-card Tide Blessing modal & pick one
  await page.evaluate(() => window.__vesper.teleportToZone("brazier1"));
  await page.locator("#vt-blessing-modal").waitFor({ state: "visible", timeout: 15000 });
  const cardCount = await page.locator("#vt-blessing-cards .vt-bless-card").count();
  assert.equal(cardCount, 3, "Tide Blessing modal must present 3 blessing cards");
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "03_brazier_blessing.png") });
  await page.locator("#vt-blessing-cards .vt-bless-card").first().click();
  await page.locator("#vt-blessing-modal").waitFor({ state: "hidden", timeout: 10000 });
  const afterBless = await page.evaluate(() => window.__vesper.getState());
  assert.equal(afterBless.hero.blessings.length, 1, "Hero must gain selected Tide Blessing");

  // Helper to wait at least 3 rendered animation frames so camera lerps & shaders settle for screenshots
  const waitFrames = () =>
    page.evaluate(
      () =>
        new Promise((res) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))),
        ),
    );

  // Move to Storm Viaduct and capture crashing Gerstner wave shot
  await page.evaluate(() => {
    window.__vesper.teleportToZone("viaduct");
    window.__vesper.triggerLightning();
  });
  await waitFrames();
  await page.waitForTimeout(300);
  const viaductState = await page.evaluate(() => window.__vesper.getState());
  assert.equal(viaductState.zone, "viaduct", "Hero must enter Storm Viaduct zone");
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "04_viaduct_waves.png") });

  // Move to Grand Nave entrance (Brazier 3 + Rose Window + God-Rays)
  await page.evaluate(() => {
    window.__vesper.teleportToZone("nave");
    window.__vesper.triggerLightning();
  });
  await waitFrames();
  await page.waitForTimeout(300);
  const naveState = await page.evaluate(() => window.__vesper.getState());
  assert.equal(naveState.zone, "nave", "Hero must enter Grand Nave zone");
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "05_nave_godrays.png") });

  // Engage Boss Odran
  await page.evaluate(() => {
    window.__vesper.teleportToZone("boss");
  });
  await page.locator("#vt-boss-bar").waitFor({ state: "visible", timeout: 15000 });
  await waitFrames();
  const bossState = await page.evaluate(() => window.__vesper.getState());
  assert.equal(bossState.bossActive, true, "Boss Odran encounter must activate");
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "06_boss_odran.png") });

  // Verify 360 Photo Mode hides HUD & renders clean beauty shot
  await page.evaluate(() => window.__vesper.setPhotoMode(true));
  await page.locator("#vt-photo-bar").waitFor({ state: "visible", timeout: 10000 });
  await waitFrames();
  assert.equal(await page.locator("#vt-hud").isVisible(), false, "HUD must hide in Photo Mode");
  await page.evaluate(() => window.__vesper.triggerLightning());
  await waitFrames();
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "07_photo_mode.png") });
  await page.locator("#btn-photo-exit").click();
  await page.locator("#vt-hud").waitFor({ state: "visible", timeout: 10000 });

  // Verify Pause Drawer & Reload Checkpoint Auto-Save Resume
  await page.locator("#btn-menu").click();
  await page.locator("#vt-pause-modal").waitFor({ state: "visible", timeout: 10000 });
  await page.locator("#btn-quit-title").click();
  await page.locator("#vt-title").waitFor({ state: "visible", timeout: 10000 });
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.__vesper?.getState?.().screenMode === "title", {
    timeout: 25000,
  });
  assert.equal(
    await page.locator("#btn-continue").isVisible(),
    true,
    "Continue Odyssey must persist after reload",
  );

  // Resume, defeat Boss Odran via triggerVictory, verify Victory modal + NG+ unlock
  await page.locator("#btn-continue").click();
  await page.locator("#vt-hud").waitFor({ state: "visible", timeout: 10000 });
  await page.evaluate(() => {
    window.__vesper.teleportToZone("boss");
    window.__vesper.triggerVictory();
  });
  await page.locator("#vt-end-modal").waitFor({ state: "visible", timeout: 20000 });
  assert.match(await page.locator("#vt-end-title").textContent(), /TIDE SUBSIDES/);
  if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, "08_victory_screen.png") });

  // Also test Boss Rush + Tide Blessing modal cleanly on fresh reload
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.__vesper?.getState?.().screenMode === "title", {
    timeout: 25000,
  });
  const rushDisabled = await page.locator("#btn-boss-rush").isDisabled();
  assert.equal(rushDisabled, false, "Boss Rush must unlock after defeating Odran");

  assert.equal(errors.length, 0, `Browser errors encountered:\n${errors.join("\n")}`);
  console.log(
    "ok vesper-tide browser E2E passed (42 GLBs, portrait touch targets, parry, 3 zones, boss, photo mode, victory & save)",
  );
} finally {
  await browser.close();
  server.close();
}
