// Quick pictures of the ring and a few tabs, without the long walk through the app. Run: xvfb-run node test/look.mjs [Tab ...]
import { _electron } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-look-"));
const app = await _electron.launch({ args: [".", "--no-sandbox", "--disable-gpu", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--in-process-gpu", "--force-prefers-reduced-motion", `--user-data-dir=${dir}`, "--password-store=basic"] });
await app.firstWindow();
while (app.windows().length < 2) await new Promise((r) => setTimeout(r, 100));
const page = app.windows().find((w) => w.url().endsWith("index.html"));
const hud = app.windows().find((w) => w.url().endsWith("hud.html"));
for (const p of [page, hud]) p.on("console", (c) => ["error", "warning"].includes(c.type()) && console.log(c.text())).on("pageerror", (e) => console.log(String(e)));
await page.waitForSelector(".home");
// Software drawing prepares the rain slowly the first time, so let it finish before taking pictures.
if (await page.waitForSelector("body.tokyo", { timeout: 30000 }).catch(() => null))
  await page.evaluate(() => { Rain.draw(); const g = document.getElementById("rain").getContext("webgl2"); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); });
else console.log("No rain here: plain glass");
await page.waitForTimeout(2500);
await hud.screenshot({ path: "shots/look-ring.png", omitBackground: true });
for (const t of process.argv.slice(2)) {
  await page.click(`nav button[title="${t}"]`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `shots/look-${t}.png`, omitBackground: true });
}
console.log("rain on:", await page.evaluate("!document.getElementById('rain').hidden && document.body.className"));
await app.close().catch(() => {});
process.exit(0);
