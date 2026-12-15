/* Optional browser verification. The site has no Node runtime dependency. */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const root = path.resolve(__dirname, "..");
const capture = process.argv[2] && path.resolve(process.argv[2]);
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp" };

async function main() {
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!/^\/((?:index|dusk)\.html|style\.css|field\.js|surface\.js|app\.js|assets\/(?:dusk\/)?(?:fields\/)?[\w-]+\.(js|webp|png))$/.test(file)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const bytes = await fs.readFile(path.join(root, file));
      response.writeHead(200, { "Content-Type": types[path.extname(file)] }).end(bytes);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/";
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
    const page = await browser.newPage({ viewport: { width: 576, height: 1280 }, deviceScaleFactor: 1 });
    const errors = [];
    let pinkRequests = 0;
    page.on("request", req => { if (req.url().includes("/assets/dusk/")) pinkRequests++; });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => { if (entry.type() === "error") errors.push(entry.text()); });
    page.on("requestfailed", request => errors.push(request.url() + " " + request.failure().errorText));
    const html = page.locator("html");
    const pixels = async () => (await page.locator("#stage").screenshot()).toString("base64");
    const ready = async (scene) => {
      await page.waitForFunction(s => {
        const d = document.documentElement.dataset;
        return d.ready === "true" && d.scene === s && d.assets === "ready";
      }, scene);
    };
    const theme = value => page.waitForFunction(v => document.documentElement.dataset.theme === v, value);
    const go = async (scene, query = "", origin = base) => {
      await page.goto("about:blank");
      await page.goto(origin + query + "#" + scene, { waitUntil: "load" });
      await ready(scene);
      await page.waitForFunction(() => document.getElementById("field").dataset.quality === "native");
    };
    if (capture) await fs.mkdir(capture, { recursive: true });
    const shot = async name => {
      if (capture) await page.screenshot({ path: path.join(capture, name + ".png") });
    };
    for (const scene of ["cover", "ash"]) {
      for (const t of scene === "cover" ? [0, 3, 4.4, 4.5, 4.58, 7.1] : [0, 3, 4.34, 7.1]) {
        await go(scene, "?frame=video&t=" + t);
        assert.equal(await html.getAttribute("data-playing"), "false");
        assert.equal(await html.getAttribute("data-theme"), t < (scene === "cover" ? 137 / 30 : 130 / 30) ? "light" : "dark");
        if (scene === "cover" && t === 3) {
          const clearSwitch = await page.locator("#field").evaluate(canvas => {
            // Behind the HTML switch, an isolated star is fine. A horizontal
            // run of dark ink here would strike through the lettering.
            const { data, width } = canvas.getContext("2d").getImageData(28, 15, 146, 30);
            let run = 0;
            for (let pixel = 0; pixel < data.length / 4; pixel++) {
              if (pixel % width === 0) run = 0;
              const offset = 4 * pixel;
              run = data[offset + 3] > 160 && Math.max(data[offset], data[offset + 1], data[offset + 2]) < 100 ? run + 1 : 0;
              if (run >= 12) return false;
            }
            return true;
          });
          assert.ok(clearSwitch, "Ink crosses the light-theme switch");
        }
        await shot(scene + "-" + t);
      }
      await go(scene, "?theme=light");
      const start = await pixels();
      await page.waitForTimeout(320);
      assert.notEqual(await pixels(), start, scene + " light field is static");
    }
    console.log("PASS ten timeline checkpoints, light motion and clean lettering");

    await go("cover");
    assert.equal(await html.getAttribute("data-theme"), "light");
    await theme("dark");
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await theme("light");
    await page.waitForTimeout(500);
    assert.equal(await html.getAttribute("data-theme"), "light");
    await page.getByRole("link", { name: "Enter ASH" }).click();
    await ready("ash");
    assert.equal(await html.getAttribute("data-theme"), "light");
    await theme("dark");
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    assert.equal(await page.locator("#scene-menu").isVisible(), true);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#menu-trigger").evaluate(el => document.activeElement === el), true);
    await page.getByRole("button", { name: "Playback controls" }).click();
    await page.getByRole("button", { name: "Pause motion" }).click();
    assert.equal(await html.getAttribute("data-playing"), "false");
    await page.waitForTimeout(80);
    const frozen = await pixels();
    await page.waitForTimeout(120);
    assert.equal(await pixels(), frozen);
    await page.locator("#seek").focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    assert.equal(Number(await page.locator("#seek").inputValue()), .01);
    await theme("light");
    await page.getByRole("button", { name: "Replay ASH" }).click();
    assert.equal(await html.getAttribute("data-playing"), "true");
    await page.keyboard.press("d");
    await theme("dark");
    await page.keyboard.press("r");
    await theme("light");
    await page.locator(":focus").evaluate(el => el.blur());
    await page.keyboard.press("Space");
    assert.equal(await html.getAttribute("data-playing"), "false");
    await page.keyboard.press("Space");
    assert.equal(await html.getAttribute("data-playing"), "true");
    await page.getByRole("link", { name: "Return to the infinity cover" }).click();
    await ready("cover");
    await page.goBack();
    await ready("ash");
    console.log("PASS automatic and manual themes, navigation, replay, pause, seek and keyboard");

    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const scene of ["cover", "ash"]) {
        for (const [exposure, time] of [["light", 3], ["dark", 7.1]]) {
          await go(scene, "?t=" + time);
          assert.equal(await html.getAttribute("data-theme"), exposure);
          const geometry = await page.evaluate(() => {
            const list = [...document.querySelectorAll(".interface button,.interface a,.interface input,.vow,.model")];
            return list.map(n => n.getBoundingClientRect()).filter(b => b.width && b.height)
              .every(b => b.left >= -.5 && b.right <= innerWidth + .5 && b.top >= -.5 && b.bottom <= innerHeight + .5);
          });
          assert.ok(geometry, scene + " " + exposure + " control outside " + width + " × " + height);
          if (width === 390 || width === 1440) {
            await shot(exposure === "light" ? scene + "-light-" + width : scene + "-" + width);
          }
        }
      }
    }
    console.log("PASS light and dark layouts at 320 x 568, 390 x 844, 844 x 390 and 1440 x 900");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await go("cover");
    assert.equal(await html.getAttribute("data-playing"), "false");
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await theme("dark");
    await page.getByRole("link", { name: "Enter ASH" }).click();
    await ready("ash");
    assert.equal(await html.getAttribute("data-playing"), "false");
    const offline = pathToFileURL(path.join(root, "index.html")).href;
    for (const scene of ["cover", "ash"]) await go(scene, "?t=3", offline);
    assert.deepEqual(errors, []);
    console.log("PASS reduced motion, file opening and console/resource checks");
    const touch = await browser.newPage({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true,
      hasTouch: true, reducedMotion: "reduce",
    });
    await touch.goto(base, { waitUntil: "networkidle" });
    assert.deepEqual(await touch.locator("#field").evaluate(c => [c.width, c.height]), [1170, 2532]);
    await touch.getByRole("link", { name: "Enter ASH" }).tap();
    await touch.waitForFunction(() => document.documentElement.dataset.scene === "ash" && document.documentElement.dataset.ready === "true");
    await touch.getByRole("button", { name: "Dark", exact: true }).tap();
    assert.equal(await touch.locator("html").getAttribute("data-theme"), "dark");
    await touch.getByRole("button", { name: "Playback controls" }).tap();
    assert.equal(await touch.getByRole("button", { name: "Resume motion" }).isVisible(), true);
    await touch.close();
    console.log("PASS high-density touch emulation in Chromium " + browser.version());

    const streaming = await browser.newPage({viewport: {width: 390, height: 844}});
    const requested = new Set();
    streaming.on("request", req => { if (req.url().includes("/assets/fields/")) requested.add(req.url()); });
    const quality = value => streaming.waitForFunction(q => document.getElementById("field").dataset.quality === q, value);
    const seek = value => streaming.locator("#seek").evaluate((el, t) => {
      el.value = t;
      el.dispatchEvent(new Event("input", {bubbles: true}));
    }, String(value));
    await streaming.goto(base + "?t=0#ash");
    await quality("native");
    assert.ok(requested.size > 0 && requested.size <= 3, "Initial load should request a small native page window");
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await streaming.route("**/fields/ash-light-04.webp", async route => { await gate; await route.continue(); });
    await seek(2.55);
    await quality("preview");
    const fallback = await streaming.locator("#stage").screenshot();
    release();
    await quality("native");
    assert.equal(await streaming.locator("html").getAttribute("data-playing"), "false");
    assert.equal(Number(await streaming.locator("#seek").inputValue()), 2.55);
    assert.ok(!(await streaming.locator("#stage").screenshot()).equals(fallback));
    await streaming.route("**/fields/ash-light-06.webp", route => route.fulfill({status: 404, body: ""}));
    const missing = streaming.waitForResponse(r => r.url().endsWith("ash-light-06.webp") && r.status() === 404);
    await seek(3.75);
    await missing;
    await quality("preview");
    await seek(0);
    await quality("native");
    await streaming.close();
    console.log("PASS bounded initial native requests, paused refinement, missing page fallback and recovery");

    const switching = await browser.newPage({viewport:{width:390, height:844}});
    await switching.clock.install({time:new Date("2026-01-01T00:00:00Z")});
    await switching.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
    await switching.goto(base + "?theme=light#cover", {waitUntil:"networkidle"});
    await switching.evaluate(() => {
      window.scanTrace = [];
      const draw = window.OpticalField.prototype.strips;
      window.OpticalField.prototype.strips = function(theme, phase, width) {
        window.scanTrace.push([theme, phase, width]);
        return draw.call(this, theme, phase, width);
      };
    });
    const pressTheme = value => switching.locator(".cover [data-set-theme=" + value + "]").evaluate(b => b.click());
    await pressTheme("dark");
    await switching.clock.runFor(160);
    const trace = await switching.evaluate(() => window.scanTrace.filter(x => x[0] === "light" && x[2] > 0));
    assert.ok(new Set(trace.map(x => x[2].toFixed(4))).size >= 6, "Scan should advance between reference poses");
    assert.ok(trace.at(-1)[1] - trace[0][1] > .08, "Outgoing optics should keep moving");
    await pressTheme("light");
    await switching.clock.runFor(48);
    await pressTheme("dark");
    await switching.clock.runFor(245);
    assert.equal(await switching.locator("html").getAttribute("data-theme"), "dark");
    await switching.keyboard.press("Space");
    const stopped = await switching.locator("#seek").inputValue();
    const still = await switching.screenshot();
    await switching.clock.runFor(300);
    assert.equal(await switching.locator("#seek").inputValue(), stopped);
    assert.ok((await switching.screenshot()).equals(still), "Pause must freeze a live theme blend");
    await switching.keyboard.press("Space");
    await switching.clock.runFor(1100);
    await switching.emulateMedia({reducedMotion:"reduce"});
    await pressTheme("light");
    await switching.clock.runFor(32);
    assert.equal(await switching.locator("html").getAttribute("data-theme"), "light");
    assert.equal(await switching.locator(".exposure-veil:not([hidden])").count(), 0);
    await switching.close();
    console.log("PASS continuous tear, moving outgoing optics, rapid reversal, paused dissolve and reduced motion");

    assert.equal(pinkRequests, 0, "The standard page should only load its own materials");
    const study = await browser.newPage({ viewport:{width:390,height:844}, reducedMotion:"reduce" });
    const failures = [];
    study.on("pageerror", error => failures.push(error.message));
    study.on("response", response => { if (response.status() >= 400) failures.push(response.url()); });
    for (const entry of [base + "dusk.html", pathToFileURL(path.join(root, "dusk.html")).href]) {
      await study.goto(entry+"?t=7.1#cover");
      await study.waitForFunction(() => document.documentElement.dataset.ready === "true" &&
        document.documentElement.dataset.assets === "ready" && document.documentElement.dataset.study === "dusk" &&
        document.querySelector("#field").dataset.quality === "native");
      if (entry.startsWith(base)) {
        const ink = await study.locator("#field").evaluate(canvas => {
          const x = Math.floor(canvas.width * .83), y = Math.floor(canvas.height * .2);
          const {data} = canvas.getContext("2d").getImageData(x, y, 32, 32);
          let charcoal = 0;
          const tones = new Set();
          for (let i = 0; i < data.length; i += 4) {
            const hi = Math.max(data[i], data[i+1], data[i+2]);
            const lo = Math.min(data[i], data[i+1], data[i+2]);
            if (data[i+3] === 255 && hi < 48 && hi - lo < 8) charcoal++;
            tones.add(hi);
          }
          return { coverage: charcoal / (32 * 32), tones: tones.size };
        });
        assert.ok(ink.coverage > .90 && ink.tones > 5, "The printed panel should have textured charcoal ink");
      }
      assert.equal(await study.getByRole("button", {name:"Dusk",exact:true}).getAttribute("aria-pressed"), "true");
      await study.getByRole("button",{name:"Dark",exact:true}).click();
      await study.getByRole("link",{name:"Enter ASH"}).click();
      await study.waitForFunction(() => document.documentElement.dataset.scene === "ash" && document.documentElement.dataset.ready === "true");
      assert.equal(await study.getByRole("button", {name:"Dark",exact:true}).getAttribute("aria-pressed"), "true");
      await study.getByRole("button", {name:"Dusk",exact:true}).click();
      await study.locator("#seek").focus();
      await study.keyboard.press("End");
      assert.equal(await study.getByRole("button", {name:"Dusk",exact:true}).getAttribute("aria-pressed"), "true");
    }
    assert.deepEqual(failures, []);
    await study.close();
    console.log("PASS isolated Dusk entry, offline assets, exposure selection, navigation and seek");
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
