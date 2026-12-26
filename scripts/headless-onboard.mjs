import { chromium } from "playwright";
const base = "http://127.0.0.1:4176";
const url = `${base}/?renderer=canvas`;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--use-gl=swiftshader"] });
const results = [];
const log = (...a) => { console.log(...a); };

async function waitReady(page, scene) {
  await page.waitForFunction((s) => window.__towerForge?.ready === true && (!s || window.__towerForge.scene === s), scene ?? "", { timeout: 20000 });
}
async function open(viewport, mobile, seed) {
  const context = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [], failed = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfailed", (r) => failed.push(r.url()));
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  await page.addInitScript((seed) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.clear();
      if (seed) localStorage.setItem("tower-forge-profile", JSON.stringify(seed));
      sessionStorage.setItem("seeded", "1");
    }
  }, seed ?? null);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitReady(page);
  return { context, page, errors, failed };
}
async function profile(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("tower-forge-profile") || "null"));
}
async function enterStage(page, id) {
  // from menu/bastion
  const scene = await page.evaluate(() => window.__towerForge.scene);
  if (scene === "menu") {
    await page.evaluate(() => { const r = window.__towerForge.getUiRects().menuBastion; return r; });
    const r = await page.evaluate(() => window.__towerForge.getUiRects().menuBastion);
    const pt = await world(page, r.x + r.w / 2, r.y + r.h / 2);
    await page.mouse.click(pt.x, pt.y);
    await waitReady(page, "bastion");
  }
  const ok = await page.evaluate((id) => window.__towerForge.enterAtlasNode(id), id);
  if (!ok) throw new Error("enter " + id + " failed");
  await waitReady(page, "game");
  await page.waitForTimeout(400);
}
async function world(page, x, y) {
  return page.evaluate(({ x, y }) => {
    const r = document.querySelector("canvas").getBoundingClientRect();
    return { x: r.left + (x / 960) * r.width, y: r.top + (y / 792) * r.height };
  }, { x, y });
}
async function dockInfo(page) {
  return page.evaluate(() => {
    const vis = (el) => !!el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().width > 0;
    const cards = [...document.querySelectorAll("#tf-dock .tf-card")].filter(vis).map((c) => c.dataset.tower);
    const acts = [...document.querySelectorAll(".tf-act-btns .tf-btn")].filter(vis).map((b) => b.childNodes[0]?.textContent?.trim());
    const pill = document.querySelector(".tf-next-unlock");
    const unlock = document.querySelector("#tf-unlock");
    const hint = document.querySelector("#tf-hint");
    return {
      cards,
      acts,
      pill: vis(pill) ? pill.textContent : null,
      hint: vis(hint) ? hint.textContent.trim() : null,
      hintDisplay: hint ? getComputedStyle(hint).display : null,
      unlock: unlock && getComputedStyle(unlock).display !== "none" ? {
        badge: unlock.querySelector(".badge").textContent,
        title: unlock.querySelector(".title, h2").textContent,
        lines: [...unlock.querySelectorAll(".lines p")].map((p) => p.textContent),
        btn: unlock.querySelector("button").textContent,
      } : null,
      dockHint: document.querySelector(".tf-dock-hint")?.textContent,
      count: document.querySelector(".tf-cards")?.getAttribute("data-count"),
    };
  });
}
async function dismissHint(page) {
  const open = await page.evaluate(() => getComputedStyle(document.querySelector("#tf-hint")).display !== "none");
  if (open) { await page.click("#tf-hint button"); await page.waitForTimeout(200); }
}
async function clickUnlock(page) {
  await page.click("#tf-unlock button");
  await page.waitForTimeout(250);
}
async function selectTower(page) {
  // tap a built tower via canvas
  const pad = await page.evaluate(() => window.__towerForge.getUiRects().pads[0]);
  const pt = await world(page, pad.x + 22, pad.y + 22);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(250);
}
async function flickerWatch(page, ms) {
  return page.evaluate(async (ms) => {
    const canvas = document.querySelector("canvas");
    let styleWrites = 0, attrWrites = 0;
    const mo = new MutationObserver((recs) => { for (const r of recs) { if (r.attributeName === "style") styleWrites++; else attrWrites++; } });
    mo.observe(canvas, { attributes: true });
    const samples = [];
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const r = canvas.getBoundingClientRect();
      samples.push(`${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`);
      await new Promise((res) => setTimeout(res, 50));
    }
    mo.disconnect();
    return { styleWrites, attrWrites, positions: [...new Set(samples)] };
  }, ms);
}

async function dragBuild(page, mobile) {
  const card = await page.locator('.tf-card[data-tower="ember-spire"]').boundingBox();
  const pad = await page.evaluate(() => window.__towerForge.getUiRects().pads[1]);
  const pt = await world(page, pad.x + 22, pad.y + 22);
  const sx = card.x + card.width / 2, sy = card.y + card.height / 2;
  if (mobile) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx + (pt.x - sx) * i / 12, y: sy + (pt.y - sy) * i / 12 }] });
      await page.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(sx + (pt.x - sx) * i / 12, sy + (pt.y - sy) * i / 12); await page.waitForTimeout(20); }
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  return page.evaluate(() => window.__towerForge.getState().towers);
}

async function playStage1(page) {
  // build embers on pads as gold allows, tier 1 only
  for (let i = 0; i < 11; i++) await page.evaluate((i) => window.__towerForge.buildOnPad(i, "ember-spire"), i);
  const built = await page.evaluate(() => window.__towerForge.getState().towers);
  await page.evaluate(() => { const b = [...document.querySelectorAll("#tf-top .tf-btn")].find((x) => /x$/.test(x.textContent)); });
  for (let w = 0; w < 12; w++) {
    const st = await page.evaluate(() => window.__towerForge.getState());
    if (st.outcome !== "playing") break;
    await page.evaluate(() => { document.querySelector(".tf-wave")?.click(); });
    // speed 2x via debug? click speed until 3x
    await page.waitForTimeout(200);
    for (let k = 0; k < 200; k++) {
      const s = await page.evaluate(() => window.__towerForge.getState());
      if (s.outcome !== "playing" || !s.waveActive) break;
      // spend gold on more embers
      await page.evaluate(() => { for (let i = 0; i < 11; i++) window.__towerForge.buildOnPad(i, "ember-spire"); });
      await page.waitForTimeout(250);
    }
  }
  const end = await page.evaluate(() => window.__towerForge.getState());
  return { built, outcome: end.outcome, lives: end.lives, wave: end.wave, towers: end.towers };
}

for (const cfg of [
  { name: "portrait", viewport: { width: 390, height: 844 }, mobile: true },
  { name: "desktop", viewport: { width: 1366, height: 768 }, mobile: false },
]) {
  const { context, page, errors, failed } = await open(cfg.viewport, cfg.mobile);
  await enterStage(page, "ashen-1");
  const hint = await dockInfo(page);
  await dismissHint(page);
  const s1 = await dockInfo(page);
  const towers = await dragBuild(page, cfg.mobile);
  const lockedBuild = await page.evaluate(() => window.__towerForge.buildOnPad(3, "frost-obelisk"));
  await selectTower(page);
  const action = await dockInfo(page);
  const up = await page.evaluate(() => window.__towerForge.upgradeTower(0));
  const flick = await flickerWatch(page, 2500);
  if (cfg.name === "portrait") await page.screenshot({ path: "screens/tf-onboard-stage1.png" });
  else await page.screenshot({ path: "screens/tf-onboard-stage1-desktop.png" });
  // close selection
  await page.evaluate(() => document.querySelector('[data-act="close"]')?.click());
  const play = await playStage1(page);
  await page.waitForTimeout(600);
  const afterWin = await dockInfo(page);
  const prof = await profile(page);
  log(cfg.name, "STAGE1", JSON.stringify({ hint: hint.hint, s1, dragTowers: towers, lockedBuild, actionActs: action.acts, upgradeBlocked: up, flick, play, afterWinUnlock: afterWin.unlock, depth: prof?.highestDepthCleared, cleared: prof?.clearedAtlasNodes }));
  if (afterWin.unlock) {
    if (cfg.name === "portrait") await page.screenshot({ path: "screens/tf-onboard-unlock2.png" });
    await clickUnlock(page);
  }
  // go next stage
  const nextVisible = await page.evaluate(() => { const b = document.querySelector('[data-act="next"]'); return b && getComputedStyle(b).display !== "none"; });
  if (nextVisible) {
    await page.click('[data-act="next"]');
    await waitReady(page, "game");
    await page.waitForTimeout(500);
  }
  const s2 = await dockInfo(page);
  // select tower for action bar
  await page.evaluate(() => window.__towerForge.buildOnPad(0, "ember-spire"));
  await selectTower(page);
  const s2act = await dockInfo(page);
  const up2 = await page.evaluate(() => window.__towerForge.upgradeTower(0));
  log(cfg.name, "STAGE2", JSON.stringify({ nextVisible, s2, acts: s2act.acts, upgraded: up2 }));
  if (cfg.name === "desktop") await page.screenshot({ path: "screens/tf-onboard-unlock2-desktop-stage2.png" });

  // clear stage 2
  await page.evaluate(() => window.__towerForge.forceOutcome("won"));
  await page.waitForTimeout(700);
  const after2 = await dockInfo(page);
  const p2 = await profile(page);
  log(cfg.name, "AFTER S2", JSON.stringify({ unlock: after2.unlock, depth: p2.highestDepthCleared, cleared: p2.clearedAtlasNodes }));
  if (after2.unlock) await clickUnlock(page);
  await page.click('[data-act="next"]');
  await waitReady(page, "game");
  await page.waitForTimeout(500);
  const s3 = await dockInfo(page);
  log(cfg.name, "STAGE3", JSON.stringify({ s3 }));

  await page.evaluate(() => window.__towerForge.forceOutcome("won"));
  await page.waitForTimeout(700);
  const after3 = await dockInfo(page);
  log(cfg.name, "AFTER S3", JSON.stringify({ unlock: after3.unlock, profile: await profile(page).then((p) => ({ d: p.highestDepthCleared, c: p.clearedAtlasNodes, seen: p.seenUnlocks })) }));
  if (after3.unlock) {
    if (cfg.name === "portrait") await page.screenshot({ path: "screens/tf-onboard-unlock4.png" });
    await clickUnlock(page);
  }
  await page.click('[data-act="next"]');
  await waitReady(page, "game");
  await page.waitForTimeout(500);
  const s4 = await dockInfo(page);
  await page.evaluate(() => window.__towerForge.buildOnPad(0, "ember-spire"));
  await selectTower(page);
  const s4act = await dockInfo(page);
  if (cfg.name === "portrait") await page.screenshot({ path: "screens/tf-onboard-stage4.png" });
  log(cfg.name, "STAGE4", JSON.stringify({ s4, acts: s4act.acts }));
  log(cfg.name, "ERRORS", JSON.stringify({ errors, failed }));
  await context.close();
}

// old save depth 4 migration: no catch-up cards
{
  const seed = { version: 1, highestDepthCleared: 4, hasStarted: true };
  const { context, page, errors, failed } = await open({ width: 1366, height: 768 }, false, seed);
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => { const u = document.querySelector("#tf-unlock"); return u && getComputedStyle(u).display !== "none" ? u.textContent : null; });
  const p = await profile(page);
  log("OLDSAVE", JSON.stringify({ unlock: info, seen: p?.seenUnlocks, errors, failed }));
  await context.close();
}
await browser.close();
