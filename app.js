(() => {
  "use strict";

  const root = document.documentElement;
  const dusk = window.OpticalArt.dusk;
  const stage = document.getElementById("stage");
  const field = new window.OpticalField(document.getElementById("field"), invalidate);
  const settings = new URLSearchParams(location.search);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const slider = document.getElementById("seek");
  const fps = document.getElementById("fps");
  const coverSwitch = document.querySelector(".cover-theme");
  let switchRight = 0;
  const status = document.getElementById("status");
  const themeButtons = [...document.querySelectorAll("[data-set-theme]")];
  if (dusk) for (const button of themeButtons) {
    if (button.dataset.setTheme === "light") button.textContent = "Dusk";
  }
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
    document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#242427" : dusk ? "#b9b0ce" : "#c2c3c8";
  }

  function setPlaying(value) {
    playing = value;
    previous = null;
    if (!value) syncSeek();
    root.dataset.playing = String(value);
    for (const button of motionButtons) button.textContent = value ? "Pause motion" : "Resume motion";
  }

  function syncSeek() {
    const value = Math.min(info.end, elapsed);
    slider.value = value.toFixed(2);
    slider.setAttribute("aria-valuetext", value.toFixed(1) + " seconds");
    lastUi = elapsed;
  }

  function sweepAt(relative, entry = 0) {
    if (relative < -.2 || relative >= .98) return 0;
    const peak = -.146;
    if (relative < peak) {
      const u = (relative + .2) / (peak + .2);
      return entry + (.83 - entry) * u * u * (3 - 2 * u);
    }
    // Continuous recovery from the closed scan, sampled on each display frame.
    const t = relative - peak;
    const tail = Math.min(1, (.98 - relative) / .28);
    return .83 / (1 + (t / .110) ** 1.8) * tail * tail * (3 - 2 * tail);
  }

  function manualWidth(s, age) {
    if (!s.releasing) return sweepAt(age - .2, s.entry);
    const rest = Math.max(0, 1 - age / .18);
    return s.entry * rest * rest * (3 - 2 * rest);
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
      const age = Math.max(0, elapsed - scan.start);
      if (!scan.releasing && age < .2) {
        theme = scan.from;
        phase = scan.phase + age;
      }
      sweep = manualWidth(scan, age);
      if (age >= (scan.releasing ? .18 : 1.18)) scan = null;
    } else if (scene === "cover" && !pinned && !reduced.matches) {
      sweep = sweepAt(elapsed - info.switchAt);
    }
    paintTheme(theme);
    field.draw(scene, theme, elapsed, phase, sweep, playing && !reduced.matches && root.dataset.ready === "true");
    if (scene === "cover") {
      if (sweep) {
        const cut = switchRight - field.edge[14];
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
    if ((elapsed >= info.end && lastUi < info.end) ||
        Math.abs(Math.min(elapsed, info.end) - Math.min(lastUi, info.end)) > .08) syncSeek();
    if (playing) invalidate();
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
    field.resetBlend();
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
    if (scene === "cover") switchRight = coverSwitch.offsetLeft + coverSwitch.offsetWidth;
    document.title = scene === "cover" ? "∞ / ASH" : "ASH / Light field";
    if (dusk) document.title += " · 暮霞";
    slider.max = info.end.toFixed(2);
    closePanels();
    const value = settings.has("t") ? Number(settings.get("t")) : NaN;
    const requested = settings.get("theme");
    const entryTheme = ["light", "dark"].includes(requested) ? requested : null;
    const forced = dusk ? ((!initial && pinned) || entryTheme || "light") : entryTheme;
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
    if (playing && scan && !scan.releasing && pinned === next) return;
    if (next !== old || scan) field.themeIntent(performance.now());
    const age = scan ? Math.max(0, elapsed - scan.start) : 0;
    const entry = scan ? manualWidth(scan, age) : 0;
    const oldPhase = scan && !scan.releasing && age < .2 ? scan.phase + age : phaseOf(old);
    pinned = next;
    const tear = next !== old && scene === "cover" && playing && !reduced.matches;
    themeOrigin = next === old ? elapsed - oldPhase : elapsed + (tear ? .2 : 0);
    if (tear) scan = { from: old, phase: oldPhase, start: elapsed, entry };
    else scan = playing && !reduced.matches && entry > 0 ? {releasing:true, start:elapsed, entry} : null;
    if (!tear) paintTheme(next);
    closePanels();
    say(next === "dark" ? "Dark selected" : dusk ? "Dusk selected" : "Light selected");
    invalidate();
  }

  function action(kind) {
    closePanels(true);
    if (kind === "replay") {
      resetTimeline(0, dusk ? themeAtTime() : null);
      say("Scene restarted");
    } else {
      setPlaying(!playing);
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
    resetTimeline(selected, dusk ? themeAtTime() : null, false);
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
    else if (event.key.toLowerCase() === "d") selectTheme((pinned || root.dataset.theme) === "dark" ? "light" : "dark");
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
    if (reduced.matches) { setPlaying(false); scan = null; field.resetBlend(); }
    field.target.x = field.target.y = field.pan.x = field.pan.y = 0;
    invalidate();
  });
  const resize = () => {
    field.resize();
    if (scene === "cover") switchRight = coverSwitch.offsetLeft + coverSwitch.offsetWidth;
    invalidate();
  };
  new ResizeObserver(resize).observe(stage);
  window.addEventListener("resize", resize);
  window.addEventListener("hashchange", () => openScene());
  openScene(true);
})();
