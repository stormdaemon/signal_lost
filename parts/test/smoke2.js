const puppeteer = require("puppeteer-core");
const path = require("path");

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    headless: "new",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", "--window-size=800,450"],
    defaultViewport: { width: 800, height: 450 },
  });
  const errors = [];
  const file = "file:///" + path.resolve(__dirname, "..", "..", "signal_lost.html").replace(/\\/g, "/");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ----- A) sauvegarde / continuer -----
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  await page.goto(file, { waitUntil: "networkidle2" });
  await wait(2000);
  await page.click("#bNew");
  await wait(800);
  await page.evaluate(() => {
    G.flags.sasOpen = true; G.flags.inside = true; G.obj = 3;
    G.inv.modules = ["bleu"]; G.inv.notes = ["n_sas"]; G.doors.sasExt = 1; G.doors.sasInt = 1;
    yawObj.position.set(0, 1.7, 10);
    saveGame(true);
  });
  await page.reload({ waitUntil: "networkidle2" });
  await wait(2000);
  const contVisible = await page.evaluate(() => getComputedStyle(document.getElementById("bCont")).display !== "none");
  await page.click("#bCont");
  await wait(1000);
  const restored = await page.evaluate(() => ({
    mode: G.mode, obj: G.obj, inside: G.flags.inside, mods: G.inv.modules, notes: G.inv.notes,
    pos: [yawObj.position.x.toFixed(0), yawObj.position.z.toFixed(0)],
    sasIntOpen: doorsL.find((d) => d.id === "sasInt").open > 0.9,
  }));
  console.log("CONTINUE:", JSON.stringify({ contVisible, ...restored }));

  // ----- B) pause -----
  await page.evaluate(() => pauseGame());
  const paused = await page.evaluate(() => ({ p: G.paused, shown: document.getElementById("ui-pause").classList.contains("show") }));
  await page.evaluate(() => resumeGame());
  const resumed = await page.evaluate(() => G.paused);
  console.log("PAUSE:", JSON.stringify({ paused, resumedPaused: resumed }));

  // ----- C) panneau objectif (Tab) + lecture de note -----
  await page.evaluate(() => openObjPanel());
  const objPanel = await page.evaluate(() => ({
    shown: document.getElementById("ui-panel").classList.contains("show"),
    notes: document.querySelectorAll("#noteList li").length,
  }));
  await page.evaluate(() => closePanel());
  console.log("OBJPANEL:", JSON.stringify(objPanel));

  // ----- D) L'Écho : montée d'exposition puis capture -----
  const echo = await page.evaluate(async () => {
    G.checkpoint = [0, 12, 0];
    yawObj.position.set(0, 1.7, -5);
    E.active = true; E.dur = 30; E.x = 0; E.z = -5.5; G.lamp = true; G.exposure = 0;
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 2500));
    return { expoMonte: G.exposure > 5, expo: G.exposure.toFixed(0), prox: E.prox.toFixed(2) };
  });
  console.log("ECHO_MONTE:", JSON.stringify(echo));
  const caught = await page.evaluate(async () => {
    G.exposure = 99.5;
    await new Promise((r) => setTimeout(r, 600));
    const frozen = G.freeze;
    await new Promise((r) => setTimeout(r, 2200));
    return { frozen, backAt: [yawObj.position.x.toFixed(0), yawObj.position.z.toFixed(0)], expo: G.exposure, unfrozen: !G.freeze };
  });
  console.log("ECHO_CAPTURE:", JSON.stringify(caught));

  // ----- E) fin 3 (salle secrète) accessible -----
  const fin3 = await page.evaluate(() => {
    G.flags.genOn = true; G.flags.code = true; G.flags.comm = true; G.inv.carteN = true;
    G.flags.secret = true; G.rings = [40, 160, 300];
    openAntenna();
    const btns = [...document.querySelectorAll("#antChoice button")].map((b) => b.textContent.trim());
    return { aligned: G.flags.aligned, btns };
  });
  console.log("FIN3_OPTION:", JSON.stringify(fin3));
  await page.close();

  // ----- F) interface tactile -----
  const page2 = await browser.newPage();
  await page2.emulate({
    viewport: { width: 420, height: 800, isMobile: true, hasTouch: true },
    userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
  });
  page2.on("pageerror", (e) => errors.push("MOBILE PAGEERROR: " + e.message));
  await page2.goto(file, { waitUntil: "networkidle2" });
  await wait(2000);
  await page2.tap("#bNew");
  await wait(1200);
  const mob = await page2.evaluate(() => ({
    isTouch: isTouch, mode: G.mode,
    touchUI: getComputedStyle(document.getElementById("touch")).display,
    btnE: !!document.getElementById("btnE"),
  }));
  console.log("MOBILE:", JSON.stringify(mob));
  await page2.screenshot({ path: "shot_mobile.png" });

  console.log("ERRORS:", errors.length ? errors.join(" | ") : "aucune");
  await browser.close();
})().catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
