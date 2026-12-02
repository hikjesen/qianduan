/* Rendering uses CSS pixels. Only the drawing buffer follows device density. */
(() => {
  "use strict";

  const data = window.OPTICS;
  const art = window.OpticalArt;
  const designHeight = 1128;
  const cache = new Map();
  const TAU = 2 * Math.PI;

  function loadImage(name, store = cache) {
    if (!store.has(name)) {
      const image = new Image();
      image.decoding = "async";
      let finish;
      let decoded = false, released = false;
      const ready = new Promise(resolve => { finish = resolve; });
      image.onload = async () => {
        try {
          if (image.decode) await image.decode();
          decoded = !released;
          finish(decoded);
        } catch { finish(false); }
      };
      image.onerror = () => finish(false);
      store.set(name, { image, ready, get decoded() { return decoded; }, release() {
        released = true;
        finish(false);
        if (!image.complete) {
          image.onload = image.onerror = null;
          image.removeAttribute("src");
          finish(false);
        }
      } });
      image.src = art.assetURL(name);
    }
    return store.get(name);
  }

  function bitmap(name, store = cache) {
    const item = store.get(name);
    return item && item.decoded ? item.image : null;
  }

  function noise(seed) {
    const a = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return a - Math.floor(a);
  }

  function samplePosition(seconds, count) {
    const last = count - 1;
    const travel = Math.max(0, seconds) * data.rate % (2 * last);
    return travel <= last ? travel : 2 * last - travel;
  }

  function lightFocus(scene, phase) {
    const track = data.scenes[scene].light.focus;
    if (!track?.length) return null;
    const position = samplePosition(phase, track.length);
    const index = Math.floor(position), mix = position - index;
    const a = track[index], b = track[Math.min(index + 1, track.length - 1)];
    return {x: a[0] + (b[0] - a[0]) * mix, y: a[1] + (b[1] - a[1]) * mix};
  }

  function glint(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.bezierCurveTo(x + r * .035, y - r * .13, x + r * .10, y - r * .04, x + r * .89, y);
    ctx.bezierCurveTo(x + r * .10, y + r * .04, x + r * .035, y + r * .13, x, y + r);
    ctx.bezierCurveTo(x - r * .035, y + r * .13, x - r * .10, y + r * .04, x - r * .89, y);
    ctx.bezierCurveTo(x - r * .10, y - r * .04, x - r * .035, y - r * .13, x, y - r);
    ctx.fill();
  }

  class OpticalField {
    constructor(canvas, onDetailReady = () => {}) {
      this.canvas = canvas;
      const host = document.createElement("div");
      host.className = "art-exposures";
      host.setAttribute("aria-hidden", "true");
      canvas.before(host);
      this.surfaces = {
        light: new window.OpticalSurface(host, "light", canvas),
        dark: new window.OpticalSurface(host, "dark"),
      };
      this.width = this.height = this.density = 0;
      this.nativePages = new Map();
      this.pageWindow = "";
      this.onDetailReady = onDetailReady;
      this.lastIntent = -Infinity;
      this.burstUntil = -Infinity;
      this.pan = { x: 0, y: 0 };
      this.target = { x: 0, y: 0 };
      this.edge = new Float32Array(381);
      this.lurch = Float32Array.from(this.edge, (_, i) => 1 + .025 * Math.sin(Math.floor(i / 6) * 19.3));
      this.dust = Array.from({ length: 145 }, (_, i) => ({
        x: noise(i + 4), y: noise(i + 203), size: .6 + 1.35 * noise(i + 480),
        phase: 6 * noise(i + 780), bright: noise(i + 20) > .51,
      }));
      this.fragments = Array.from({ length: 168 }, (_, i) => ({
        row: Math.floor(noise(i + 310) * 357), left: noise(i + 821) ** 2 * 63,
        width: 1.5 + noise(i + 719) ** 4 * 36, height: 1 + noise(i + 136) ** 3 * 3,
      }));
    }

    prepare(scene) {
      this.lastTheme = null;
      this.scene = scene;
      this.configure(scene);
      const info = data.scenes[scene];
      const names = [info.light.file, info.dark.file, scene + "-paper-light.webp",
        scene + "-paper-dark.webp", "fingerprint-light.png", "fingerprint-dark.png", "infinity.png"];
      if (scene === "cover") names.push("ink-light.webp", "ink-dark.webp", "ink-fringe.png", "ink-fringe-light.png");
      for (const [name, item] of cache) {
        if (!names.includes(name)) { item.release(); cache.delete(name); }
      }
      return Promise.all(names.map(name => loadImage(name).ready)).then(result => {
        if (this.scene === scene && this.width > 0 && this.height > 0) {
          // Decode and prime the first material for either switch direction.
          for (const theme of ["light", "dark"]) {
            const surface = this.surfaces[theme], tile = info[theme];
            const native = tile.native && bitmap(tile.native.pages[0], this.nativePages);
            surface.put(0, native, bitmap(tile.file), tile, info.depth);
            const ink = scene === "cover" && bitmap("ink-" + theme + ".webp");
            if (ink) { surface.clearForeground(); surface.pattern(ink); this.strips(theme, 0, 0); }
          }
        }
        return result;
      });
    }

    configure(scene) {
      if (!(this.width > 0 && this.height > 0)) return;
      for (const theme of ["light", "dark"]) {
        const surface = this.surfaces[theme];
        if (surface.configure(scene, this.width, this.height, this.density)) this.stars(scene, theme, 0, null, true);
      }
    }

    themeIntent(now) {
      if (now - this.lastIntent < 400) this.burstUntil = now + 450;
      this.lastIntent = now;
    }

    warmPages(info, theme, phase, position) {
      const tile = info[theme], native = tile.native;
      if (!native) return;
      const current = Math.floor(position / native.perPage);
      const following = Math.floor(Math.min(tile.count - 1, Math.ceil(position)) / native.perPage);
      const returning = phase * data.rate % (2 * (tile.count - 1)) > tile.count - 1;
      const within = position - current * native.perPage;
      const untilBoundary = returning ? within : native.perPage - within;
      const prefetch = untilBoundary <= 2.9 && performance.now() - this.lastIntent > 310;
      const ahead = prefetch ? Math.max(0, Math.min(native.pages.length - 1, current + (returning ? -1 : 1))) : current;
      this.firstNative = native.pages[current];
      this.secondNative = native.pages[following];
      const key = this.firstNative + "|" + following + "|" + ahead;
      if (this.pageWindow === key) return;
      this.pageWindow = key;
      const names = new Set([this.firstNative, this.secondNative, native.pages[ahead]]);
      const opposite = info[theme === "light" ? "dark" : "light"].native;
      if (names.size < 3 && opposite) names.add(opposite.pages[0]);
      for (const name of names) {
        if (this.nativePages.has(name)) continue;
        if (this.nativePages.size >= 3) {
          const evicted = [...this.nativePages.keys()].find(key => !names.has(key));
          this.nativePages.get(evicted).release();
          this.nativePages.delete(evicted);
        }
        const item = loadImage(name, this.nativePages);
        item.ready.then(ok => {
          if (ok && this.nativePages.get(name) === item && (name === this.firstNative || name === this.secondNative)) {
            this.onDetailReady();
          }
        });
      }
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const density = Math.min(window.devicePixelRatio || 1, 4096 / Math.max(1, rect.width, rect.height),
        Math.sqrt(8_388_608 / Math.max(1, rect.width * rect.height)));
      if (this.width === rect.width && this.height === rect.height && this.density === density) return;
      this.width = rect.width;
      this.height = rect.height;
      this.density = density;
      this.unit = Math.min(this.width / 576, this.height / designHeight);
      if (this.scene) this.configure(this.scene);
    }

    optics(scene, theme, phase) {
      const info = data.scenes[scene];
      const tile = info[theme];
      const preview = bitmap(tile.file);
      const native = tile.native;
      const position = samplePosition(phase, tile.count);
      const i = Math.floor(position);
      this.warmPages(info, theme, phase, position);
      const pageFor = index => native && bitmap(native.pages[Math.floor(index / native.perPage)], this.nativePages);
      const first = pageFor(i), second = pageFor(Math.ceil(position));
      const quality = first && second ? "native" : preview ? "preview" : "loading";
      if (this.canvas.dataset.quality !== quality) this.canvas.dataset.quality = quality;
      const surface = this.surfaces[theme];
      surface.put(i, first, preview, tile, info.depth);
      if (Math.ceil(position) !== i) surface.put(i + 1, second, preview, tile, info.depth);
      surface.mix(position, this.pan, this.unit);
    }

    stars(scene, theme, t, focus, fixed = false) {
      const { width: w, height: h, unit: u } = this;
      const surface = this.surfaces[theme];
      const ctx = fixed ? surface.starContext : scene === "cover" ? surface.inkContext : surface.ctx;
      const sx = w / 576, sy = h / designHeight;
      const dark = theme === "dark";
      ctx.save();
      const px = this.density;
      const panX = fixed ? 0 : Math.round(this.pan.x * 2 * u * px) / px;
      const panY = fixed ? 0 : Math.round(this.pan.y * 2 * u * px) / px;
      ctx.translate(panX, panY);
      const stars = data.scenes[scene].stars[theme];
      for (let i = 0; i < stars.length; i++) {
        const [x, y, contrast, diameter] = stars[i];
        const flickers = i % 8 === 0;
        if (fixed !== flickers) {
          const alpha = Math.abs(contrast) / 100 * (.90 + .10 * Math.sin(t * 1.55 + x));
          const s = diameter * .1 * u;
          ctx.fillStyle = contrast < 0 ? (dark ? "#16151d" : art.palette.star) : "#fcfcf7";
          ctx.globalAlpha = alpha * .32;
          ctx.fillRect(x * sx - s * .76, y * sy - s * .76, s * 1.52, s * 1.52);
          ctx.globalAlpha = alpha;
          ctx.fillRect(Math.round((x * sx - s * .43) * px) / px, Math.round((y * sy - s * .43) * px) / px,
            Math.max(1, Math.round(s * .86 * px)) / px, Math.max(1, Math.round(s * .9 * px)) / px);
          if (i % 6 === 0) {
            ctx.fillStyle = i % 12 ? "#75bcea" : "#d79472";
            ctx.globalAlpha = alpha * .4;
            ctx.fillRect(x * sx + s / 2, y * sy, s * .7, s);
          }
          if (!fixed && scene === "ash") {
            const r = s * 2 + 2;
            surface.dirty.push([x * sx + panX - r, y * sy + panY - r, 2*r, 2*r]);
          }
        }
        if (focus && contrast > 40) {
          const catchLight = 1 - ((x - focus.x) / 76) ** 2 - ((y - focus.y) / 57) ** 2;
          if (catchLight > .09) {
            const shine = catchLight ** 2;
            const radius = (3 + 7 * shine) * u;
            ctx.globalAlpha = .48 * shine;
            glint(ctx, x * sx + .9 * u, y * sy + u, radius * 1.17, art.palette.halo);
            ctx.globalAlpha = .92 * shine;
            glint(ctx, x * sx, y * sy, radius, art.palette.glint);
            if (scene === "ash") {
              const r = radius * 1.3 + 3;
              surface.dirty.push([x * sx + panX - r, y * sy + panY - r, 2*r, 2*r]);
            }
          }
        }
      }
      if (!fixed) { ctx.restore(); return; }
      const count = Math.min(this.dust.length, Math.round((scene === "cover" ? 88 : 56) * Math.sqrt(sx / sy)));
      for (let i = 0; i < count; i++) {
        const p = this.dust[i];
        ctx.fillStyle = p.bright ? "#f1f3ef" : "#242432";
        ctx.globalAlpha = (.12 + .11 * Math.sin(t * .8 + p.phase)) * (dark && !p.bright ? .5 : 1);
        ctx.fillRect(p.x * w, p.y * h * .88, p.size * u, p.size * u);
      }
      ctx.globalAlpha = 1;
      const x = 116 * sx, y = 201 * sy;
      ctx.strokeStyle = dark ? "rgba(177,179,166,.14)" : "rgba(53,50,64,.64)";
      ctx.lineWidth = Math.max(.7, 1.8 * u);
      ctx.setLineDash([3.8 * u, 5.5 * u]);
      ctx.beginPath();
      ctx.arc(x, y, 19.5 * u, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (!dark) {
        glint(ctx, x - 1.2 * u, y, 13.6 * u, "rgba(204,138,62,.46)");
        glint(ctx, x + 1.1 * u, y, 13.6 * u, "rgba(75,134,200,.43)");
      }
      glint(ctx, x, y, 12.7 * u, dark ? "rgba(200,201,187,.21)" : "rgba(18,18,23,.94)");
      const cross = scene === "cover"
        ? (dark ? "rgba(240,236,213,.75)" : "rgba(37,33,44,.55)")
        : (dark ? "rgba(28,22,36,.84)" : "rgba(57,52,43,.25)");
      glint(ctx, sx * 213, sy * 502, 14.3 * u, cross);
      ctx.restore();
    }

    strips(theme, phase, sweep, focus) {
      const { width: w, height: h, unit: u, edge } = this;
      const surface = this.surfaces[theme], ctx = surface.inkContext;
      const sy = h / designHeight;
      const sx = Math.min(w / 576, sy * 1.36);
      const profile = data.edges[theme];
      const time = samplePosition(phase, data.scenes.cover[theme].count) / data.rate;
      const next = profile.times.findIndex(moment => moment >= time);
      const hi = next < 0 ? profile.times.length - 1 : next;
      const lo = Math.max(0, hi - 1);
      const interval = profile.times[hi] - profile.times[lo];
      const mix = interval ? Math.min(1, (time - profile.times[lo]) / interval) : 0;
      const aa = profile.rows[lo], bb = profile.rows[hi];
      const body = surface.ctx, width = surface.foreground.width, px = width / w;
      const ink = bitmap("ink-" + theme + ".webp");
      body.save();
      body.setTransform(1,0,0,1,0,0);
      if (surface.printSource !== ink) {
        body.clearRect(0,0,width,surface.rowY[381]);
        surface.previousEdge.fill(width);
        surface.printSource = ink;
      }
      let reveal, erase;
      const chromatic = sweep > .035;
      const blue = chromatic ? new Path2D() : null, red = chromatic ? new Path2D() : null;
      for (let i = 0; i < edge.length; i++) {
        const row = Math.min(aa.length - 1, i);
        const value = aa[row] + (bb[row] - aa[row]) * mix;
        const lurch = sweep * w * this.lurch[i];
        const physical = Math.round((w * .595 + (value - 342.72) * sx - lurch) * px);
        edge[i] = physical / px;
        const left = Math.min(width, Math.max(0, physical)), old = surface.previousEdge[i];
        if (left !== old) {
          const top = surface.rowY[i], height = surface.rowY[i+1] - top;
          if (left < old) (reveal ??= new Path2D()).rect(left, top, old-left, height);
          else (erase ??= new Path2D()).rect(old, top, left-old, height);
          surface.previousEdge[i] = left;
        }
        if (chromatic) {
          const offset = 5 * u * sweep;
          blue.rect(edge[i] - 2 * offset, 2*i*sy, offset + .5*u, 2*sy);
          red.rect(edge[i] - offset, 2*i*sy, offset + .5*u, 2*sy);
        }
      }
      // The print is stationary. Update only the newly exposed/covered spans,
      // preserving its full device-pixel edge and the already-painted interior.
      if (erase) {
        body.globalCompositeOperation = "destination-out";
        body.fillStyle = "#000";
        body.fill(erase);
        body.globalCompositeOperation = "source-over";
      }
      if (reveal) {
        body.fillStyle = ink ? surface.pattern(ink) : "#08090a";
        body.fill(reveal);
      }
      body.restore();
      ctx.fillStyle = theme === "light" ? art.palette.fleck : "#040607";
      ctx.globalAlpha = theme === "light" ? .26 : .65;
      for (const p of this.fragments) {
        ctx.fillRect(edge[p.row] - (p.left + p.width) * u, p.row * 2 * sy, p.width * u, p.height * u);
      }
      ctx.globalAlpha = 1;
      const fringe = bitmap(theme === "light" ? "ink-fringe-light.png" : "ink-fringe.png");
      if (fringe) {
        ctx.drawImage(fringe, w * .595 - 342.72 * sx - sweep * w, 0, 576 * sx, 715 * sy);
      }
      if (art.dusk && focus && sweep < .3) {
        const fx = focus.x * w / 576, fy = focus.y;
        const first = Math.max(0, Math.floor((fy - 32) / 2));
        const last = Math.min(edge.length, Math.ceil((fy + 32) / 2));
        for (let row = first; row < last; row += 2) {
          const contact = 1 - ((2 * row - fy) / 32) ** 2 - ((edge[row] - fx) / (.19 * w)) ** 2;
          if (contact <= 0) continue;
          const lip = (1.1 + 2.0 * contact) * u;
          ctx.fillStyle = row % 4 < 2 ? "#ebbacb" : "#c2adc9";
          ctx.globalAlpha = .68 * contact * (1 - sweep / .3);
          ctx.fillRect(edge[row] - lip, 2 * row * sy, lip + .3 * u, 1.35 * sy);
        }
        ctx.globalAlpha = 1;
      }
      if (chromatic) {
        ctx.globalAlpha = Math.min(.92, 2 * sweep);
        ctx.fillStyle = art.dusk && theme === "light" ? "#aa91b4" : "#1889df"; ctx.fill(blue);
        ctx.fillStyle = art.dusk && theme === "light" ? "#e7aabe" : "#d25732"; ctx.fill(red);
        ctx.globalAlpha = 1;
      }
      const tapHidden = !(sweep > .76 && theme === "light");
      if (surface.tap.hidden !== tapHidden) surface.tap.hidden = tapHidden;
    }

    resetBlend() {
      this.lastTheme = null;
      for (const surface of Object.values(this.surfaces)) surface.cancelBlend();
    }

    draw(scene, theme, time, phase, sweep = 0, allowBlend = false) {
      if (this.width <= 0 || this.height <= 0) return;
      const surface = this.surfaces[theme];
      if (this.lastTheme && this.lastTheme !== theme) {
        if (allowBlend) surface.blendFrom(this.surfaces[this.lastTheme], time, performance.now() < this.burstUntil);
        else this.resetBlend();
      }
      surface.updateBlend(time);
      this.lastTheme = theme;
      this.pan.x += (this.target.x - this.pan.x) * .1;
      this.pan.y += (this.target.y - this.pan.y) * .1;
      this.surfaces[theme].clearForeground();
      this.optics(scene, theme, phase);
      const focus = theme === "light" ? lightFocus(scene, phase) : null;
      this.stars(scene, theme, time, focus);
      if (scene === "cover") this.strips(theme, phase, sweep, focus);
    }
  }

  window.OpticalField = OpticalField;
})();
