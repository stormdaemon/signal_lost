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
  // téléporte, laisse la boucle de jeu tourner (updateInteract y est appelé), puis interagit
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

  const boot = await page.evaluate(() => ({
    three: !!window.THREE, webgl: WEBGL_OK, mode: G.mode,
    canvas: !!document.querySelector("#stage canvas"),
    inter: INTER.length, coll: colliders.length, doors: doorsL.length,
  }));
  console.log("BOOT:", JSON.stringify(boot));
  await page.screenshot({ path: "shot_menu.png" });

  await page.click("#bNew");
  await wait(1200);
  console.log("PLAY:", JSON.stringify(await page.evaluate(() => ({
    mode: G.mode, obj: document.getElementById("objText").textContent,
    pos: [yawObj.position.x.toFixed(1), yawObj.position.z.toFixed(1)],
  }))));
  await page.screenshot({ path: "shot_spawn.png" });

  // déplacement (KeyW = position physique du Z AZERTY)
  await page.evaluate(() => { keys.KeyW = true; });
  await wait(2500);
  await page.evaluate(() => { keys.KeyW = false; });
  console.log("MOVED:", JSON.stringify(await page.evaluate(() => [yawObj.position.x.toFixed(1), yawObj.position.z.toFixed(1)])));

  // 1) fusible
  let label = await goUse(12.5, 42.6, 0, -0.35);
  console.log("FUSE:", JSON.stringify({ label, fusible: await page.evaluate(() => G.inv.fusible) }));

  // 2) panneau du sas
  label = await goUse(2.3, 24.3, 0, -0.1);
  console.log("SAS:", JSON.stringify({ label, sasOpen: await page.evaluate(() => G.flags.sasOpen) }));
  await wait(1500);

  // 3) porte intérieure
  label = await goUse(0, 18.4, 0, 0);
  console.log("INDOOR:", JSON.stringify({ label, inside: await page.evaluate(() => G.flags.inside), obj: await page.evaluate(() => G.obj) }));
  await wait(1500);
  await page.evaluate(() => { yawObj.position.set(0, 1.7, 10); yawObj.rotation.y = 0; });
  await wait(400);
  await page.screenshot({ path: "shot_corridor.png" });

  // collisions : tests directs du solveur
  console.log("COLLISION:", JSON.stringify(await page.evaluate(() => ({
    murOuest: blocked(-2.7, 10), centre: blocked(0, 10),
    porteFermee: blocked(0, -30), exterieurLibre: blocked(0, 40),
  }))));

  // 4) ramasser les 3 modules là où ils sont
  await page.evaluate(() => { const d = doorsL.find((d) => d.id === "dortDoor"); d.open = 1; d.t = 1; });
  label = await goUse(12.1, 4.6, 0, -0.3);
  console.log("MODBLEU:", JSON.stringify({ label, mods: await page.evaluate(() => G.inv.modules) }));
  await page.evaluate(() => { const d = doorsL.find((d) => d.id === "infDoor"); d.open = 1; d.t = 1; });
  label = await goUse(7, -9.2, 0, -0.25);
  console.log("MODJAUNE:", JSON.stringify({ label, mods: await page.evaluate(() => G.inv.modules) }));
  label = await goUse(1.8, -23.9, 0, -0.25); // caisse couloir z=-26
  console.log("MODROUGE:", JSON.stringify({ label, mods: await page.evaluate(() => G.inv.modules) }));

  // 5) générateur : baie + séquence bleu/jaune/rouge
  await page.evaluate(() => { const d = doorsL.find((d) => d.id === "genDoor"); d.open = 1; d.t = 1; });
  label = await goUse(-8.2, 7.4, 0, -0.3);
  console.log("GENBAY:", JSON.stringify({ label, overlay: await page.evaluate(() => G.overlay) }));
  const genResult = await page.evaluate(() => {
    const clickInsert = (color) => {
      const b = [...document.querySelectorAll("#genMods button")].find((b) => b.textContent.includes(color.toUpperCase()));
      if (b) b.click(); return !!b;
    };
    const ins = [clickInsert("bleu"), clickInsert("jaune"), clickInsert("rouge")];
    document.getElementById("genGo").click();
    return { ins, genOn: G.flags.genOn, obj: G.obj };
  });
  console.log("GENON:", JSON.stringify(genResult));
  await wait(700);
  await page.screenshot({ path: "shot_generator.png" });

  // 6) fragments de code via notes (simulé) puis clavier
  await page.evaluate(() => { G.digits = [true, true, true, true]; });
  label = await goUse(2.3, -27.7, 0, -0.1);
  console.log("KEYPAD:", JSON.stringify({ label, overlay: await page.evaluate(() => G.overlay) }));
  const codeResult = await page.evaluate(() => {
    const press = (k) => { const b = [...document.querySelectorAll("#kpGrid button")].find((b) => b.textContent === k); if (b) b.click(); };
    ["7", "2", "9", "4", "OK"].forEach(press);
    return { code: G.flags.code, obj: G.obj };
  });
  console.log("CODE:", JSON.stringify(codeResult));
  await wait(1200);

  // 7) terminal comm avec outil
  await page.evaluate(() => { G.inv.outil = true; });
  label = await goUse(4.1, -31.9, Math.atan2(-(5.5 - 4.1), -(-33.5 + 31.9)), -0.25);
  console.log("COMMTERM:", JSON.stringify({ label, overlay: await page.evaluate(() => G.overlay) }));
  const commResult = await page.evaluate(() => {
    const b = document.getElementById("commFix");
    if (b) b.click();
    return { fixed: G.flags.comm, obj: G.obj };
  });
  console.log("COMM:", JSON.stringify(commResult));
  await wait(800);

  // 8) console antenne + alignement réel par boutons
  await page.evaluate(() => { const d = doorsL.find((d) => d.id === "antDoor"); if (d) { d.open = 1; d.t = 1; } });
  label = await goUse(0, -54.6, 0, -0.3);
  console.log("ANTCON:", JSON.stringify({ label, overlay: await page.evaluate(() => G.overlay) }));
  const antResult = await page.evaluate(() => {
    const press = (r, d) => { const b = document.querySelector("button[data-r='" + r + "'][data-d='" + d + "']"); if (b) b.click(); };
    // rings départ [150,40,260] → consignes [40,160,300]
    for (let i = 0; i < 7; i++) press(0, -15); press(0, -5);      // 150-110=40
    for (let i = 0; i < 8; i++) press(1, 15);                      // 40+120=160
    for (let i = 0; i < 2; i++) press(2, 15); press(2, 5); press(2, 5); // 260+40=300
    return { rings: G.rings, aligned: G.flags.aligned, obj: G.obj, choices: document.getElementById("antChoice").children.length };
  });
  console.log("ALIGN:", JSON.stringify(antResult));
  await page.screenshot({ path: "shot_antenna.png" });

  // 9) depuis les chapitres III/IV : l'alignement ne donne plus les fins,
  //    il révèle le gate « gain insuffisant » (suite testée par smoke3.js)
  console.log("GATE_CH3:", JSON.stringify(await page.evaluate(() => {
    const ch = document.getElementById("antChoice");
    return {
      endButtons: ch.querySelectorAll("button").length,
      gainInfo: ch.textContent.includes("GAIN"),
      obj: G.obj, saveExists: !!localStorage.getItem(SAVE_KEY),
    };
  })));
  await page.screenshot({ path: "shot_end.png" });

  console.log("ERRORS:", errors.length ? errors.slice(0, 12).join(" | ") : "aucune");
  await browser.close();
})().catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
