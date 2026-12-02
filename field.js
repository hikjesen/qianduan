/* Rendering uses CSS pixels. Only the drawing buffer follows device density. */
(() => {
  "use strict";

  const data = window.OPTICS;
  const designHeight = 1128;
  const cache = new Map();
  const TAU = 2 * Math.PI;

  function loadImage(name) {
    if (!cache.has(name)) {
      const image = new Image();
      const ready = new Promise((resolve) => {
        image.onload = () => resolve(true);
        image.onerror = () => resolve(false);
      });
      cache.set(name, { image, ready });
      image.src = "assets/" + name;
    }
    return cache.get(name);
  }

  function bitmap(name) {
    const item = cache.get(name);
    return item && item.image.complete && item.image.naturalWidth ? item.image : null;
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
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.width = this.height = this.density = 0;
      this.pan = { x: 0, y: 0 };
      this.target = { x: 0, y: 0 };
      this.edge = new Float32Array(381);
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
      const info = data.scenes[scene];
      const names = [info.light.file, info.dark.file, scene + "-paper-light.webp",
        scene + "-paper-dark.webp", "fingerprint-light.png", "fingerprint-dark.png", "infinity.png"];
      if (scene === "cover") names.push("ink-light.webp", "ink-dark.webp", "ink-fringe.png", "ink-fringe-light.png");
      return Promise.all(names.map(name => loadImage(name).ready));
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const density = Math.min(window.devicePixelRatio || 1, 2, 2100 / Math.max(1, rect.width, rect.height));
      if (this.width === rect.width && this.height === rect.height && this.density === density) return;
      this.width = rect.width;
      this.height = rect.height;
      this.density = density;
      this.canvas.width = Math.max(1, Math.round(this.width * density));
      this.canvas.height = Math.max(1, Math.round(this.height * density));
      this.ctx.setTransform(this.canvas.width / Math.max(1, this.width), 0, 0,
        this.canvas.height / Math.max(1, this.height), 0, 0);
      this.unit = Math.min(this.width / 576, this.height / designHeight);
    }

    optics(scene, theme, phase) {
      const { ctx, width: w, height: h } = this;
      const info = data.scenes[scene];
      const tile = info[theme];
      const sheet = bitmap(tile.file);
      ctx.fillStyle = theme === "light" ? "#c3c4c9" : "#252528";
      ctx.fillRect(0, 0, w, h);
      if (!sheet) {
        const glow = ctx.createRadialGradient(w * .3, h * .4, 0, w * .3, h * .4, h * .55);
        glow.addColorStop(0, theme === "light" ? "#edeaf1" : "#514b59");
        glow.addColorStop(1, "transparent");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);
        return;
      }
      const last = tile.count - 1;
      const position = samplePosition(phase, tile.count);
      const i = Math.floor(position);
      const destH = h * info.depth / designHeight;
      const bleed = 3 * this.unit;
      const dx = -bleed + this.pan.x * 1.7 * this.unit;
      const dy = -bleed + this.pan.y * 1.5 * this.unit;
      const dw = w + 2 * bleed;
      const dh = destH + 2 * bleed;
      const draw = (index, opacity) => {
        const x = (index % data.columns) * (tile.width + 2 * data.gutter) + data.gutter;
        const y = Math.floor(index / data.columns) * (tile.height + 2 * data.gutter) + data.gutter;
        ctx.globalAlpha = opacity;
        ctx.drawImage(sheet, x, y, tile.width, tile.height, dx, dy, dw, dh);
        ctx.drawImage(sheet, x, y + tile.height - 1, tile.width, 1, dx, dy + dh - .35, dw, h - destH + 1);
      };
      draw(i, 1);
      if (position - i > .001 && i < last) draw(i + 1, position - i);
      ctx.globalAlpha = 1;
    }

    stars(scene, theme, t, phase) {
      const { ctx, width: w, height: h, unit: u } = this;
      const sx = w / 576, sy = h / designHeight;
      const dark = theme === "dark";
      const focus = !dark && data.scenes[scene].light.focus;
      let focusX, focusY;
      if (focus) {
        const position = samplePosition(phase, focus.length);
        const index = Math.floor(position);
        const mix = position - index;
        const a = focus[index], b = focus[Math.min(index + 1, focus.length - 1)];
        focusX = a[0] + (b[0] - a[0]) * mix;
        focusY = a[1] + (b[1] - a[1]) * mix;
      }
      ctx.save();
      ctx.translate(this.pan.x * 2 * u, this.pan.y * 2 * u);
      const stars = data.scenes[scene].stars[theme];
      for (let i = 0; i < stars.length; i++) {
        const [x, y, contrast, diameter] = stars[i];
        const alpha = Math.abs(contrast) / 100 * (.90 + .10 * Math.sin(t * 1.55 + x));
        const s = diameter * .1 * u;
        ctx.fillStyle = contrast < 0 ? (dark ? "#16151d" : "#353a4b") : "#fcfcf7";
        ctx.globalAlpha = alpha * .32;
        ctx.fillRect(x * sx - s * .76, y * sy - s * .76, s * 1.52, s * 1.52);
        ctx.globalAlpha = alpha;
        ctx.fillRect(x * sx - s * .43, y * sy - s * .43, s * .86, s * .9);
        if (i % 6 === 0) {
          ctx.fillStyle = i % 12 ? "#75bcea" : "#d79472";
          ctx.globalAlpha = alpha * .4;
          ctx.fillRect(x * sx + s / 2, y * sy, s * .7, s);
        }
        if (focus && contrast > 40) {
          const catchLight = 1 - ((x - focusX) / 76) ** 2 - ((y - focusY) / 57) ** 2;
          if (catchLight > .09) {
            const shine = catchLight ** 2;
            const radius = (3 + 7 * shine) * u;
            ctx.globalAlpha = .48 * shine;
            glint(ctx, x * sx + .9 * u, y * sy + u, radius * 1.17, "#768bad");
            ctx.globalAlpha = .92 * shine;
            glint(ctx, x * sx, y * sy, radius, "#fffdf2");
          }
        }
      }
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

    strips(theme, phase, sweep) {
      const { ctx, width: w, height: h, unit: u, edge } = this;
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
      const path = new Path2D();
      path.moveTo(w + 1, 0);
      for (let i = 0; i < edge.length; i++) {
        const row = Math.min(aa.length - 1, i);
        const value = aa[row] + (bb[row] - aa[row]) * mix;
        const lurch = sweep * w * (1 + .025 * Math.sin(Math.floor(i / 6) * 19.3));
        edge[i] = w * .595 + (value - 342.72) * sx - lurch;
        path.lineTo(edge[i], 2 * i * sy);
        path.lineTo(edge[i], (2 * i + 2) * sy);
      }
      const end = edge.length * 2 * sy;
      path.lineTo(w + 1, end);
      path.closePath();
      ctx.fillStyle = theme === "light" ? "#242426" : "#040607";
      ctx.globalAlpha = theme === "light" ? .26 : .65;
      for (const p of this.fragments) {
        ctx.fillRect(edge[p.row] - (p.left + p.width) * u, p.row * 2 * sy, p.width * u, p.height * u);
      }
      ctx.globalAlpha = 1;
      const fringe = bitmap(theme === "light" ? "ink-fringe-light.png" : "ink-fringe.png");
      if (fringe) {
        ctx.drawImage(fringe, w * .595 - 342.72 * sx - sweep * w, 0, 576 * sx, 715 * sy);
      }
      if (sweep > .035) {
        for (const [offset, color] of [[-10, "#1889df"], [-5, "#d25732"]]) {
          ctx.save();
          ctx.translate(offset * u * sweep, 1.2 * u * sweep);
          ctx.globalAlpha = Math.min(.92, 2 * sweep);
          ctx.fillStyle = color;
          ctx.fill(path);
          ctx.restore();
        }
      }
      ctx.save();
      ctx.clip(path);
      ctx.fillStyle = "#08090a";
      ctx.fillRect(0, 0, w, end);
      const ink = bitmap("ink-" + theme + ".webp");
      if (ink) {
        const tileW = Math.min(w, Math.max(w * .46, 590 * sy));
        const topH = ink.height * sy;
        for (let x = w - tileW; x > -tileW; x -= tileW) {
          ctx.drawImage(ink, x, 0, tileW + .4, topH);
          ctx.drawImage(ink, 0, ink.height - 2, ink.width, 2, x, topH - .4, tileW + .4, end - topH + 1);
        }
      }
      ctx.restore();
      if (sweep > .76 && theme === "light") {
        ctx.fillStyle = "rgba(232,229,238,.29)";
        ctx.beginPath();
        ctx.arc(46 * u, 25 * sy, 14 * u, 0, TAU);
        ctx.fill();
      }
    }

    paper(scene, theme) {
      const { ctx, width: w, height: h } = this;
      const sy = h / designHeight;
      const start = scene === "cover" ? 592 : 825;
      const sheet = bitmap(scene + "-paper-" + theme + ".webp");
      if (!sheet) {
        const ramp = ctx.createLinearGradient(0, sy * start, 0, sy * (start + 155));
        ramp.addColorStop(0, "transparent");
        ramp.addColorStop(1, theme === "light" ? "#f2f4f4" : "#020404");
        ctx.fillStyle = ramp;
        ctx.fillRect(0, start * sy, w, h - start * sy);
        return;
      }
      const tileW = Math.min(w, Math.max(w * .39, 650 * sy));
      const middle = (w - tileW) / 2;
      const count = Math.ceil(w / tileW / 2);
      for (let i = -count; i <= count; i++) {
        const x = middle + i * tileW;
        if (x >= w || x + tileW <= 0) continue;
        ctx.save();
        ctx.translate(x + (i % 2 ? tileW : 0), start * sy);
        if (i % 2) ctx.scale(-1, 1);
        ctx.drawImage(sheet, 0, 0, tileW + .4, sheet.height * sy + .4);
        ctx.restore();
      }
      if (scene === "ash") {
        ctx.fillStyle = theme === "light" ? "#f2f4f4" : "#020404";
        ctx.fillRect(0, (start + sheet.height) * sy, w, h);
      }
    }

    draw(scene, theme, time, phase, sweep = 0) {
      if (this.width <= 0 || this.height <= 0) return;
      this.pan.x += (this.target.x - this.pan.x) * .1;
      this.pan.y += (this.target.y - this.pan.y) * .1;
      this.optics(scene, theme, phase);
      this.stars(scene, theme, time, phase);
      if (scene === "cover") this.strips(theme, phase, sweep);
      this.paper(scene, theme);
    }
  }

  window.OpticalField = OpticalField;
})();
