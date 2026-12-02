(() => {
  "use strict";

  const root = document.documentElement;
  const stage = document.getElementById("stage");
  const field = new window.OpticalField(document.getElementById("field"), invalidate);
  const settings = new URLSearchParams(location.search);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const slider = document.getElementById("seek");
  const fps = document.getElementById("fps");
  const coverSwitch = document.querySelector(".cover-theme");
  const status = document.getElementById("status");
  const themeButtons = [...document.querySelectorAll("[data-set-theme]")];
  const motionButtons = [...document.querySelectorAll('[data-action="motion"]')];
  const panels = [...document.querySelectorAll("button[aria-controls]")];
  let scene, info, elapsed, pinned, themeOrigin, playing, ready, scan;
  let request = 0, previous = null, routeId = 0, lastUi = -1;
  let totalFrames = 0, sampleStart = 0;

  if (settings.get("frame") === "video") root.dataset.frame = "video";

  function say(message) { status.textContent = message; }

  function themeAtTime() {
    return pinned || (elapsed >= info.switchAt ? "dark" : "light");
  }

  function phaseOf(theme) {
    if (pinned) return Math.max(0, elapsed - themeOrigin);
    return Math.max(0, elapsed - (theme === "dark" ? info.switchAt : 0));
  }

  function paintTheme(theme) {
    if (root.dataset.theme === theme && root.dataset.themeSet) return;
    root.dataset.theme = theme;
    root.dataset.themeSet = "true";
    for (const button of themeButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.setTheme === theme));
    }
    document.querySelector('meta[name="theme-color"]').content = theme === "light" ? "#c2c3c8" : "#242427";
  }

  function setPlaying(value) {
    playing = value;
    previous = null;
    root.dataset.playing = String(value);
    for (const button of motionButtons) button.textContent = value ? "Pause motion" : "Resume motion";
  }

  function sweepAt(relative) {
    const t = relative + .2;
    if (t < 0 || t >= 1.18) return 0;
    // The first exposed scan is closed. Successive held frames reopen it.
    const holds = [.83, .435, .41, .31, .17, .15, .125, .065];
    const step = Math.floor(t * 15 + 1e-6);
    if (step < holds.length) return holds[step];
    return .054 * Math.max(0, 1 - (t - 8 / 15) / .647) ** 2;
  }

  function frame(now) {
    request = 0;
    if (document.hidden || !ready) return;
    if (playing && previous !== null) elapsed += (now - previous) / 1000;
    previous = now;
    let theme = themeAtTime();
    let phase = phaseOf(theme);
    let sweep = 0;
    if (scan) {
      const offset = (now - scan.start) / 1000 - .2;
      if (offset < 0) {
        theme = scan.from;
        phase = scan.phase;
      }
      sweep = sweepAt(offset);
      if (offset >= .98) scan = null;
    } else if (scene === "cover" && !pinned && !reduced.matches) {
      sweep = sweepAt(elapsed - info.switchAt);
    }
    paintTheme(theme);
    field.draw(scene, theme, elapsed, phase, sweep);
    if (scene === "cover") {
      if (sweep) {
        const cut = coverSwitch.offsetLeft + coverSwitch.offsetWidth - field.edge[14];
        coverSwitch.style.clipPath = "inset(0 " + Math.max(0, cut) + "px 0 0)";
      } else if (coverSwitch.style.clipPath) coverSwitch.style.clipPath = "";
    }
    if (playing) {
      totalFrames++;
      if (now - sampleStart >= 720) {
        fps.textContent = String(Math.round(totalFrames * 1000 / (now - sampleStart)));
        totalFrames = 0;
        sampleStart = now;
      }
    }
    if (Math.abs(elapsed - lastUi) > .08 || !playing) {
      const value = Math.min(info.end, elapsed);
      slider.value = value.toFixed(2);
      slider.setAttribute("aria-valuetext", value.toFixed(1) + " seconds");
      lastUi = elapsed;
    }
    if (playing || scan) invalidate();
  }

  function invalidate() {
    if (!request && !document.hidden) request = requestAnimationFrame(frame);
  }

  function closePanels(restore = false) {
    for (const trigger of panels) {
      if (trigger.getAttribute("aria-expanded") !== "true") continue;
      document.getElementById(trigger.getAttribute("aria-controls")).hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      if (restore) trigger.focus({ preventScroll: true });
    }
  }

  function resetTimeline(time = 0, forced = null, run = !reduced.matches) {
    elapsed = Math.max(0, Math.min(info.end, time));
    pinned = forced;
    themeOrigin = forced === "dark" && elapsed >= info.switchAt ? info.switchAt : 0;
    scan = null;
    lastUi = -1;
    totalFrames = 0;
    sampleStart = performance.now();
    field.pan.x = field.pan.y = field.target.x = field.target.y = 0;
    setPlaying(run);
    paintTheme(themeAtTime());
    invalidate();
  }

  async function openScene(initial = false) {
    const id = ++routeId;
    scene = location.hash.toLowerCase() === "#ash" ? "ash" : "cover";
    info = window.OPTICS.scenes[scene];
    ready = false;
    root.dataset.ready = "false";
    root.dataset.scene = scene;
    document.querySelector(".ash").hidden = scene !== "ash";
    document.querySelector(".cover").hidden = scene !== "cover";
    document.title = scene === "cover" ? "∞ / ASH" : "ASH / Light field";
    slider.max = info.end.toFixed(2);
    closePanels();
    const value = settings.has("t") ? Number(settings.get("t")) : NaN;
    const forced = ["light", "dark"].includes(settings.get("theme")) ? settings.get("theme") : null;
    resetTimeline(Number.isFinite(value) ? value : 0, forced, !reduced.matches && !Number.isFinite(value));
    field.resize();
    const assets = field.prepare(scene);
    field.draw(scene, themeAtTime(), elapsed, phaseOf(themeAtTime()));
    const loaded = await assets;
    if (id !== routeId) return;
    ready = true;
    root.dataset.assets = loaded.every(Boolean) ? "ready" : "partial";
    cancelAnimationFrame(request);
    request = 0;
    previous = null;
    sampleStart = performance.now();
    if (!initial) {
      const focus = document.querySelector(scene === "cover" ? ".cover-print" : ".back");
      focus.focus({ preventScroll: true });
    }
    frame(sampleStart);
    root.dataset.ready = "true";
  }

  function selectTheme(next) {
    const old = root.dataset.theme;
    const oldPhase = phaseOf(old);
    pinned = next;
    const tear = next !== old && scene === "cover" && playing && !reduced.matches;
    themeOrigin = next === old ? elapsed - oldPhase : elapsed + (tear ? .2 : 0);
    scan = tear ? { from: old, phase: oldPhase, start: performance.now() } : null;
    if (!tear) paintTheme(next);
    closePanels();
    say(next === "dark" ? "Dark selected" : "Light selected");
    invalidate();
  }

  function action(kind) {
    closePanels(true);
    if (kind === "replay") {
      resetTimeline();
      say("Scene restarted");
    } else {
      setPlaying(!playing);
      if (!playing) scan = null;
      say(playing ? "Motion resumed" : "Motion paused");
      invalidate();
    }
  }

  for (const button of themeButtons) button.addEventListener("click", () => selectTheme(button.dataset.setTheme));
  for (const button of document.querySelectorAll("[data-action]")) {
    button.addEventListener("click", () => action(button.dataset.action));
  }
  for (const trigger of panels) {
    trigger.addEventListener("click", () => {
      const open = trigger.getAttribute("aria-expanded") === "true";
      closePanels();
      if (open) return;
      const panel = document.getElementById(trigger.getAttribute("aria-controls"));
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      panel.querySelector("a,button").focus({ preventScroll: true });
    });
  }
  document.addEventListener("pointerdown", event => {
    if (!event.target.closest(".popover,button[aria-controls]")) closePanels();
  });
  slider.addEventListener("input", () => {
    const selected = Number(slider.value);
    resetTimeline(selected, null, false);
  });
  stage.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse" || reduced.matches || !playing) return;
    const bounds = stage.getBoundingClientRect();
    field.target.x = 2 * (event.clientX - bounds.left) / bounds.width - 1;
    field.target.y = 2 * (event.clientY - bounds.top) / bounds.height - 1;
  });
  stage.addEventListener("pointerleave", () => { field.target.x = field.target.y = 0; });
  window.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") { closePanels(true); return; }
    if (event.target.matches("input,textarea,[contenteditable=true]") || event.repeat) return;
    if (event.code === "Space" && !event.target.closest("a, button")) {
      event.preventDefault();
      action("motion");
    } else if (event.key.toLowerCase() === "r") action("replay");
    else if (event.key.toLowerCase() === "d") selectTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });
  document.addEventListener("visibilitychange", () => {
    previous = null;
    sampleStart = performance.now();
    totalFrames = 0;
    if (document.hidden) {
      cancelAnimationFrame(request);
      request = 0;
    } else invalidate();
  });
  reduced.addEventListener("change", () => {
    if (reduced.matches) { setPlaying(false); scan = null; }
    field.target.x = field.target.y = field.pan.x = field.pan.y = 0;
    invalidate();
  });
  const resize = () => { field.resize(); invalidate(); };
  new ResizeObserver(resize).observe(stage);
  window.addEventListener("resize", resize);
  window.addEventListener("hashchange", () => openScene());
  openScene(true);
})();
