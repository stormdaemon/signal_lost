// Captures d'ambiance des nouvelles zones + silhouette de l'Écho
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
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const file = "file:///" + path.resolve(__dirname, "..", "..", "signal_lost.html").replace(/\\/g, "/");
  await page.goto(file, { waitUntil: "networkidle2", timeout: 30000 });
  await wait(2200);
  await page.click("#bNew");
  await wait(800);
  await page.evaluate(() => {
    G.chap = 4; document.getElementById("chapter").style.opacity = 0; // pas de cartons
    G.flags.inside = true;
  });

  const shot = async (x, z, yaw, pitch, name) => {
    await page.evaluate((x, z, yaw, pitch) => {
      yawObj.position.set(x, 1.7, z); yawObj.rotation.y = yaw; pitchObj.rotation.x = pitch;
    }, x, z, yaw, pitch);
    await wait(450);
    await page.screenshot({ path: name });
    console.log("SHOT:", name);
  };

  // galerie du forage, vers le sud
  await shot(250, -1, 0, -0.05, "shot_galerie.png");
  // salle du puits, vue du derrick
  await shot(250, -22.5, 0, -0.12, "shot_puits.png");
  // caverne : allée des piliers vers la Source
  await shot(-250, 10, 0, -0.06, "shot_allee.png");
  // la Source de près
  await shot(-250, -13.5, 0, 0.1, "shot_source.png");
  // l'Écho visible : forcé actif tout près, dans le couloir
  await page.evaluate(() => {
    E.active = true; E.dur = 30; E.x = 0; E.z = 2; E.prox = 0.85;
    yawObj.position.set(0, 1.7, 8); yawObj.rotation.y = 0; pitchObj.rotation.x = 0;
  });
  await wait(600);
  await page.screenshot({ path: "shot_echo.png" });
  console.log("SHOT: shot_echo.png");
  console.log("ERRORS:", errors.length ? errors.join(" | ") : "aucune");
  await browser.close();
})().catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
