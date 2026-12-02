/* Record browser timelines as WebP or high-frame-rate MP4. */
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { parseArgs } = require("node:util");
const { chromium } = require("playwright-core");

async function main() {
  const root = path.resolve(__dirname, "..");
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    "compare-light": { type: "string" }, fps: { type: "string" },
    "switch-demo": { type: "boolean" }, dusk: { type: "boolean" },
  } });
  const baseline = values["compare-light"];
  const dusk = values.dusk;
  const filename = dusk ? "dusk-motion.mp4" : baseline ? "daylight-comparison.webp" : "preview.webp";
  const output = path.resolve(positionals[0] || path.join(root, "docs", filename));
  const mp4 = path.extname(output).toLowerCase() === ".mp4";
  const fps = Number(values.fps || (mp4 ? 60 : 15));
  if (![15, 30, 60].includes(fps)) throw Error("Use 15, 30 or 60 fps");
  if ([!!baseline, !!values["switch-demo"], !!dusk].filter(Boolean).length > 1) throw Error("Choose one demonstration mode");
  const entry = pathToFileURL(path.join(root, "index.html")).href;
  let passes = [{ left: entry + "#cover", right: entry + "#ash", frames: Math.round(9.6 * fps) }];
  if (dusk) passes = [{
    left: entry + "?study=dusk#cover", right: entry + "?study=dusk#ash", frames: Math.round(6.4 * fps),
  }];
  if (baseline) {
    const before = path.resolve(baseline, "index.html");
    await fs.access(before);
    passes = ["cover", "ash"].map(scene => ({
      left: pathToFileURL(before).href + "?theme=light#" + scene, right: entry + "?theme=light#" + scene,
      label: scene === "cover" ? "∞ 封面" : "ASH", frames: Math.round(64 * fps / 15),
    }));
  }
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temp = await fs.mkdtemp(path.join(path.dirname(output), ".ash-preview-"));
  const wrapper = path.join(temp, "stage.html");
  const staged = path.join(temp, mp4 ? "render.mp4" : "render.webp");
  let browser, encoder;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
    // Each 384 CSS pixel pane is captured at 1.5x, matching the 576 px source.
    const page = await browser.newPage({ viewport: { width: 776, height: baseline ? 784 : 752 }, deviceScaleFactor: 1.5 });
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
    const codec = mp4 ? ["-c:v", "libx264", "-preset", "medium", "-crf", "17", "-movflags", "+faststart"]
      : ["-c:v", "libwebp_anim", "-quality", "90", "-loop", "0", "-compression_level", "5"];
    encoder = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe",
      "-framerate", String(fps), "-i", "pipe:0", ...codec, "-pix_fmt", "yuv420p", staged],
      { stdio: ["pipe", "ignore", "inherit"] });
    const finished = once(encoder, "close");
    for (const [index, pass] of passes.entries()) {
      const pane = (src, edition) => {
        const caption = pass.label ? `<figcaption>${pass.label} · ${edition}</figcaption>` : "";
        return `<figure>${caption}<iframe src="${src}"></iframe></figure>`;
      };
      await fs.writeFile(wrapper, `<!doctype html><meta charset="utf-8">
        <style>body{display:flex;gap:8px;margin:0;background:#090a0a;color:#eff1f3}
        figure{margin:0}iframe{display:block;border:0;width:384px;height:752px}
        figcaption{box-sizing:border-box;height:32px;padding:0 10px;font:600 13px/32px system-ui,sans-serif}</style>
        ${pane(pass.left, "旧版")}${pane(pass.right, "新版")}`);
      await page.goto(pathToFileURL(wrapper).href + "?pass=" + index, { waitUntil: "networkidle" });
      const frames = page.frames().filter(frame => frame.parentFrame());
      if (frames.length !== 2) throw Error("Both scenes must be open");
      for (const frame of frames) {
        if (await frame.locator("html").getAttribute("data-assets") !== "ready") throw Error("Incomplete image assets");
      }
      const actions = dusk ? [[3.65, "dark"], [4.55, "light"]] : values["switch-demo"]
        ? [[5.55,"light"], [6.90,"dark"], [7.12,"light"], [7.35,"dark"], [8.50,"light"]] : [];
      const clicks = new Map(actions.map(([second, theme]) => [Math.round(second * fps), theme]));
      const targets = dusk ? frames.slice(0, 1) : frames;
      for (let i = 0; i < pass.frames; i++) {
        if (i) await page.clock.runFor(Math.round(i * 1000 / fps) - Math.round((i - 1) * 1000 / fps));
        if (clicks.has(i)) await Promise.all(targets.map(frame => frame.evaluate(theme => {
          const scene = document.documentElement.dataset.scene;
          document.querySelector("." + scene + " [data-set-theme=" + theme + "]").click();
        }, clicks.get(i))));
        if ([0, Math.round(4.4 * fps), Math.round(5.2 * fps), pass.frames - 1].includes(i)) {
          const themes = await Promise.all(frames.map(frame => frame.locator("html").getAttribute("data-theme")));
          const bothLight = baseline || i === 0 || (values["switch-demo"] && i === pass.frames-1);
          const expected = bothLight ? "light/light" : i === Math.round(4.4 * fps) ? "light/dark" : "dark/dark";
          const duskExpected = i === Math.round(4.4 * fps) ? "dark/light" : "light/light";
          if (themes.join("/") !== (dusk ? duskExpected : expected)) throw Error("Theme timing changed at preview frame " + i);
        }
        if (!encoder.stdin.write(await page.screenshot())) await once(encoder.stdin, "drain");
      }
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
