/* Measure real rAF cadence and renderer submission time. No virtual clock. */
const { chromium } = require("playwright-core");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { parseArgs } = require("node:util");

const { values } = parseArgs({ options: {
  root: { type: "string", default: path.resolve(__dirname, "..") },
  dusk: { type: "boolean", default: false },
  output: { type: "string" }, repeats: { type: "string", default: "3" },
  cpu: { type: "string", default: "1" }, device: { type: "string", default: "both" },
  interval: { type: "string", default: "1330" }, switches: { type: "string", default: "4" },
} });

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
  const round = n => Math.round(n * 100) / 100;
  return { count: samples.length, mean: round(mean), p95: round(percentile(.95)),
    p99: round(percentile(.99)), max: round(sorted.at(-1)), over25: samples.filter(x => x > 25).length };
}

async function sample(browser, device, scene) {
  const mobile = device === "phone";
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: mobile ? 3 : 1, isMobile: mobile, hasTouch: mobile, reducedMotion: "no-preference",
  });
  try {
    if (+values.cpu > 1) {
      const session = await page.context().newCDPSession(page);
      await session.send("Emulation.setCPUThrottlingRate", { rate: +values.cpu });
    }
    const url = pathToFileURL(path.resolve(values.root, values.dusk ? "dusk.html" : "index.html")).href;
    await page.goto(url + "?theme=light#" + scene, { waitUntil: "load" });
    await page.waitForFunction(() => document.documentElement.dataset.ready === "true" && document.querySelector("#field").dataset.quality === "native");
    return await page.evaluate(async ({scene, interval, switches}) => {
      const frames = [], draws = [], clicks = [];
      const prototype = window.OpticalField.prototype, draw = prototype.draw;
      prototype.draw = function(...args) {
        const t = performance.now();
        const result = draw.apply(this, args);
        draws.push([t, performance.now() - t]);
        return result;
      };
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
      await sleep(500);
      let rafId, last;
      const tick = t => {
        if (last !== undefined && t > last) frames.push([t, t - last]);
        last = t;
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      const start = performance.now();
      await sleep(720);
      for (let i = 0; i < switches; i++) {
        const theme = i % 2 ? "light" : "dark";
        clicks.push(performance.now());
        document.querySelector("." + scene + " [data-set-theme=" + theme + "]").click();
        await sleep(interval);
      }
      cancelAnimationFrame(rafId);
      prototype.draw = draw;
      const inSwitch = (at, span) => clicks.some(t => at >= t && at - span < t + 650);
      const groups = { switching: { frames: [], draws: [] }, steady: { frames: [], draws: [] } };
      for (const [t, dt] of frames) groups[inSwitch(t, dt) ? "switching" : "steady"].frames.push(dt);
      for (const [t, dt] of draws) if (t >= start) groups[inSwitch(t, 0) ? "switching" : "steady"].draws.push(dt);
      return groups;
    }, {scene, interval:+values.interval, switches:+values.switches});
  } finally { await page.close(); }
}

(async () => {
  const repeats = +values.repeats;
  if (!Number.isInteger(repeats) || repeats < 1 || !["phone", "desktop", "both"].includes(values.device)) throw Error("Invalid run configuration");
  if (!(+values.interval >= 50) || !Number.isInteger(+values.switches) || +values.switches < 2) throw Error("Invalid switch sequence");
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
  const results = {};
  try {
    for (const device of values.device === "both" ? ["phone", "desktop"] : [values.device]) {
      for (const scene of ["cover", "ash"]) {
        const runs = [];
        for (let i = 0; i < repeats; i++) runs.push(await sample(browser, device, scene));
        const row = {};
        for (const state of ["switching", "steady"]) {
          row[state] = { rafMs: summarize(runs.flatMap(run => run[state].frames)),
            drawMs: summarize(runs.flatMap(run => run[state].draws)) };
        }
        results[device + "-" + scene] = row;
        console.log(device, scene, JSON.stringify(row));
      }
    }
    if (values.output) await fs.writeFile(values.output, JSON.stringify({ chromium: browser.version(), dusk: values.dusk, cpu: +values.cpu,
      interval:+values.interval, switches:+values.switches, repeats, results }, null, 2) + "\n");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
