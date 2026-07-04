// Smoke test — chapitres III & IV (forage, vannes, caverne, harmonisation, fin 4)
const puppeteer = require("puppeteer-core");
const path = require("path");

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    headless: "new",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", "--window-size=800,450"],
    defaultViewport: { width: 800, height: 450 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frames = (n) => page.evaluate((n) => new Promise((res) => {
    const step = (k) => k <= 0 ? res() : requestAnimationFrame(() => step(k - 1));
    step(n);
  }), n);
  const goUse = async (x, z, yaw, pitch) => {
    await page.evaluate((x, z, yaw, pitch) => {
      yawObj.position.set(x, 1.7, z);
      yawObj.rotation.y = yaw;
      pitchObj.rotation.x = pitch;
    }, x, z, yaw, pitch);
    await frames(3);
    return await page.evaluate(() => {
      const label = hoverIt ? hoverIt.label : null;
      if (hoverIt) doInteract();
      return label;
    });
  };

  const file = "file:///" + path.resolve(__dirname, "..", "..", "signal_lost.html").replace(/\\/g, "/");
  await page.goto(file, { waitUntil: "networkidle2", timeout: 30000 });
  await wait(2500);

  console.log("BOOT:", JSON.stringify(await page.evaluate(() => ({
    three: !!window.THREE, webgl: WEBGL_OK, inter: INTER.length, coll: colliders.length,
    echoMesh: !!echoGrp, chapEl: !!document.getElementById("chapter"),
  }))));

  await page.click("#bNew");
  await wait(1500);
  console.log("CH1_CARD:", JSON.stringify(await page.evaluate(() => ({
    chap: G.chap, t: document.getElementById("chT").textContent,
    visible: document.getElementById("chapter").style.opacity,
  }))));

  // avance rapide chapitres I-II : flags forcés
  await page.evaluate(() => {
    G.flags.sasOpen = G.flags.inside = G.flags.genOn = G.flags.code = G.flags.comm = true;
    G.inv.carteN = true; G.inv.outil = true; G.chap = 2; G.obj = 6;
    applyPower(true);
  });

  // alignement réel de l'antenne par boutons
  await goUse(0, -54.6, 0, -0.3);
  const antResult = await page.evaluate(() => {
    const press = (r, d) => { const b = document.querySelector("button[data-r='" + r + "'][data-d='" + d + "']"); if (b) b.click(); };
    for (let i = 0; i < 7; i++) press(0, -15); press(0, -5);
    for (let i = 0; i < 8; i++) press(1, 15);
    for (let i = 0; i < 2; i++) press(2, 15); press(2, 5); press(2, 5);
    const ch = document.getElementById("antChoice");
    return {
      aligned: G.flags.aligned, obj: G.obj,
      endButtons: ch.querySelectorAll("button").length,
      infoShown: ch.textContent.includes("GAIN"),
      status: document.getElementById("antStatus").textContent,
    };
  });
  console.log("ALIGN_GATE:", JSON.stringify(antResult)); // attendu : aligned, obj 7, 0 boutons, info gain
  await page.evaluate(() => closePanel());

  // monte-charge salle d'étude → forage
  let label = await goUse(-13.5, -22, Math.PI / 2, -0.1);
  console.log("LIFT:", JSON.stringify({ label }));
  await wait(3000);
  console.log("FORAGE:", JSON.stringify(await page.evaluate(() => ({
    pos: [yawObj.position.x.toFixed(1), yawObj.position.z.toFixed(1)],
    chap: G.chap, chT: document.getElementById("chT").textContent, obj: G.obj,
  }))));
  await page.screenshot({ path: "shot_forage.png" });

  // datapad rapport de forage
  label = await goUse(248.3, 3.5, 0.61, -0.32);
  console.log("MINE_NOTE:", JSON.stringify({ label, notes: await page.evaluate(() => G.inv.notes) }));
  await page.evaluate(() => closePanel());

  // vannes : solution A×4, B×2, C×3 depuis (5,8,6) vers (3,5,2)
  label = await goUse(243, -12.3, Math.PI, -0.5);
  console.log("VALVE_PANEL:", JSON.stringify({ label, overlay: await page.evaluate(() => G.overlay) }));
  const valveResult = await page.evaluate(() => {
    const press = (i) => { document.querySelectorAll("#vvWrap .vv-col button")[i].click(); };
    for (let k = 0; k < 4; k++) press(0);
    for (let k = 0; k < 2; k++) press(1);
    for (let k = 0; k < 3; k++) press(2);
    return { v: G.valveV, valves: G.flags.valves, obj: G.obj };
  });
  console.log("VALVES:", JSON.stringify(valveResult)); // attendu : [3,5,2], true, obj 9
  await wait(1200);

  // cage du puits → caverne
  label = await goUse(253.8, -29, -Math.PI / 2, -0.1);
  console.log("CAGE:", JSON.stringify({ label }));
  await wait(3000);
  console.log("CAVE:", JSON.stringify(await page.evaluate(() => ({
    pos: [yawObj.position.x.toFixed(1), yawObj.position.z.toFixed(1)],
    chap: G.chap, chT: document.getElementById("chT").textContent, obj: G.obj,
  }))));
  await page.screenshot({ path: "shot_cave.png" });

  // console d'harmonisation : jouer les 3 strophes sans faute
  label = await goUse(-250, -13.2, 0, -0.5);
  console.log("HARMONY_PANEL:", JSON.stringify({ label, overlay: await page.evaluate(() => G.overlay) }));
  const simResult = await page.evaluate(() => new Promise((res) => {
    const t0 = Date.now();
    const tick = () => {
      if (G.flags.sung) return res({ sung: true, harmony: G.flags.harmony, obj: G.obj });
      if (Date.now() - t0 > 40000) return res({ timeout: true, round: simRound });
      if (simAwait && !simBusy) {
        for (const n of simSeq.slice()) {
          const p = document.querySelector('.sim-pad[data-p="' + n + '"]');
          if (p) p.click();
        }
      }
      setTimeout(tick, 120);
    };
    tick();
  }));
  console.log("SIMON:", JSON.stringify(simResult)); // attendu : sung, harmony true, obj 11
  await wait(2800); // fermeture auto du panneau

  // ramasser le cœur
  label = await goUse(-250, -15.4, 0, -0.3);
  console.log("COEUR:", JSON.stringify({ label, coeur: await page.evaluate(() => G.flags.coeur) }));

  // écho calmé après le chant
  console.log("ECHO_CALM:", JSON.stringify(await page.evaluate(() => ({ active: E.active, sung: G.flags.sung }))));

  // nacelle express → plateforme antenne
  label = await goUse(-261.8, 12, Math.PI / 2, -0.55);
  console.log("NACELLE:", JSON.stringify({ label }));
  await wait(3000);
  console.log("BACK_TOP:", JSON.stringify(await page.evaluate(() => ({
    pos: [yawObj.position.x.toFixed(1), yawObj.position.z.toFixed(1)], obj: G.obj,
  }))));

  // installer le cœur puis fin 4
  await goUse(0, -54.6, 0, -0.3);
  const installResult = await page.evaluate(() => {
    const b = [...document.querySelectorAll("#antChoice button")].find((x) => x.textContent.includes("INSTALLER"));
    if (b) b.click();
    return {
      installed: G.flags.coeurIn, obj: G.obj,
      buttons: [...document.querySelectorAll("#antChoice button")].map((x) => x.textContent.slice(0, 26)),
    };
  });
  console.log("INSTALL:", JSON.stringify(installResult)); // attendu : fins 1/2 + fin 4 (harmony), secret absent
  const end4 = await page.evaluate(() => {
    const b = [...document.querySelectorAll("#antChoice button")].find((x) => x.textContent.includes("TRESSER"));
    if (b) b.click();
    return !!b;
  });
  console.log("END4_CLICK:", end4);
  await wait(3200);
  console.log("END4:", JSON.stringify(await page.evaluate(() => ({
    mode: G.mode, title: document.getElementById("end-title").textContent,
  }))));
  await page.screenshot({ path: "shot_end4.png" });

  console.log("ERRORS:", errors.length ? errors.slice(0, 12).join(" | ") : "aucune");
  await browser.close();
})().catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
