/* Record the real browser timelines side by side. Requires Playwright and FFmpeg. */
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

async function main() {
  const root = path.resolve(__dirname, "..");
  const output = path.resolve(process.argv[2] || path.join(root, "docs", "preview.webp"));
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temp = await fs.mkdtemp(path.join(path.dirname(output), ".ash-preview-"));
  const wrapper = path.join(temp, "stage.html");
  const staged = path.join(temp, "render.webp");
  const entry = pathToFileURL(path.join(root, "index.html")).href;
  let browser, encoder;
  try {
    await fs.writeFile(wrapper, `<!doctype html><meta charset="utf-8">
      <style>body{display:flex;gap:8px;margin:0;background:#090a0a}iframe{border:0;width:264px;height:518px}</style>
      <iframe src="${entry}#cover"></iframe><iframe src="${entry}#ash"></iframe>`);
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
    const page = await browser.newPage({ viewport: { width: 536, height: 518 }, deviceScaleFactor: 1 });
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
    await page.goto(pathToFileURL(wrapper).href, { waitUntil: "networkidle" });
    const frames = page.frames().filter(frame => frame.parentFrame());
    if (frames.length !== 2) throw Error("Both scenes must be open");
    for (const frame of frames) {
      if (await frame.locator("html").getAttribute("data-assets") !== "ready") throw Error("Incomplete image assets");
    }
    encoder = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe",
      "-framerate", "15", "-i", "pipe:0", "-c:v", "libwebp_anim", "-quality", "84", "-loop", "0",
      "-compression_level", "5", "-pix_fmt", "yuv420p", staged], { stdio: ["pipe", "ignore", "inherit"] });
    const finished = once(encoder, "close");
    for (let i = 0; i < 144; i++) {
      if (i) await page.clock.runFor(Math.round(i * 1000 / 15) - Math.round((i - 1) * 1000 / 15));
      if ([0, 66, 78, 143].includes(i)) {
        const themes = await Promise.all(frames.map(frame => frame.locator("html").getAttribute("data-theme")));
        const expected = i === 0 ? "light/light" : i === 66 ? "light/dark" : "dark/dark";
        if (themes.join("/") !== expected) throw Error("Theme timing changed at preview frame " + i);
      }
      if (!encoder.stdin.write(await page.screenshot())) await once(encoder.stdin, "drain");
    }
    encoder.stdin.end();
    const [code] = await finished;
    if (code !== 0) throw Error("FFmpeg exited with code " + code);
    await fs.rename(staged, output);
    console.log(output);
  } finally {
    if (encoder && encoder.exitCode === null) encoder.kill();
    if (browser) await browser.close();
    await fs.rm(wrapper, { force: true });
    await fs.rm(staged, { force: true });
    await fs.rmdir(temp);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
