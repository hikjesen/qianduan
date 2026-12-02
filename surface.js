/* A material owns two source-sized optical frames. The compositor blends
   them while the paper and star field stay at their own resolution. */
(() => {
  "use strict";
  const W = 576, H = 1128;
  const dusk = new URLSearchParams(location.search).get("study") === "dusk";
  const palette = dusk
    ? { sky:"#b9b0ce", paper:"#fff0f1", star:"#493546", fleck:"#18191b", halo:"#9c80ae", glint:"#fff2e9" }
    : { sky:"#c3c4c9", paper:"#f2f4f4", star:"#353a4b", fleck:"#242426", halo:"#768bad", glint:"#fffdf2" };
  function assetURL(name) {
    const alternate = dusk && /-light(?:-\d+)?\.(?:webp|png)$/.test(name);
    return (alternate ? "assets/dusk/" : "assets/") + name;
  }
  if (dusk) document.documentElement.dataset.study = "dusk";
  window.OpticalArt = Object.freeze({dusk, palette, assetURL});
  function element(tag, className, parent) {
    const node = document.createElement(tag);
    node.className = className;
    parent.append(node);
    return node;
  }

  class OpticalSurface {
    constructor(host, theme, existing) {
      this.theme = theme;
      this.root = element("div", "material material-" + theme, host);
      this.pair = element("div", "optical-pair", this.root);
      this.slots = [0, 1].map(() => {
        const node = element("canvas", "optical-frame", this.pair);
        node.width = W;
        node.height = H;
        return { node, ctx: node.getContext("2d", { alpha: false }), source: "", cell: -1 };
      });
      this.starMap = element("canvas", "star-map", this.root);
      this.starContext = this.starMap.getContext("2d");
      this.ink = element("canvas", "ink-surface", this.root);
      this.inkContext = this.ink.getContext("2d");
      this.foreground = existing || document.createElement("canvas");
      this.foreground.className = "material-foreground";
      this.root.append(this.foreground);
      this.ctx = this.foreground.getContext("2d");
      this.tap = element("i", "scan-tap", this.root);
      this.tap.hidden = true;
      this.paper = element("div", "paper-print", this.root);
      this.veil = element("canvas", "exposure-veil", this.root);
      this.veil.hidden = true;
      this.dirty = [];
    }

    configure(scene, width, height, density) {
      if (this.scene === scene && this.width === width && this.height === height && this.density === density) return false;
      Object.assign(this, { scene, width, height, density });
      this.cancelBlend();
      const px = Math.max(1, Math.round(width * density));
      const py = Math.max(1, Math.round(height * density));
      this.foreground.width = px;
      this.foreground.height = py;
      this.ctx.setTransform(px / width, 0, 0, py / height, 0, 0);
      this.starMap.width = px;
      this.starMap.height = Math.max(1, Math.round(py * .90));
      this.starContext.setTransform(px / width, 0, 0, this.starMap.height / (.90 * height), 0, 0);
      this.ink.hidden = scene !== "cover";
      this.tap.hidden = true;
      if (scene === "cover") {
        const inkHeight = 762 * height / H;
        const tileWidth = Math.min(width, Math.max(.46 * width, 590 * height / H));
        // The scanned plate contains 576 columns and 762 rows. Composite
        // this independent plane at its source sampling density.
        this.ink.width = Math.min(px, Math.ceil(width * 576 / tileWidth));
        this.ink.height = Math.min(762, Math.ceil(inkHeight * density));
        this.ink.style.height = inkHeight + "px";
        this.inkContext.setTransform(this.ink.width / width, 0, 0, this.ink.height / inkHeight, 0, 0);
        this.previousEdge = new Int32Array(381).fill(px);
        this.rowY = Int32Array.from({length:382}, (_, i) => Math.round(i * 2 * py / H));
        this.printSource = null;
        const unit = Math.min(width / W, height / H);
        Object.assign(this.tap.style, {left:32 * unit + "px", top:(25 * height / H - 14 * unit) + "px",
          width:28 * unit + "px", height:28 * unit + "px"});
      }
      this.dirty.length = 0;
      this.inkPattern = null;
      this.inkImage = null;
      this.lastPan = "";
      this.lastOpacity = -1;
      for (const slot of this.slots) {
        slot.source = "";
        slot.cell = -1;
        slot.ctx.fillStyle = this.theme === "light" ? palette.sky : "#252528";
        slot.ctx.fillRect(0, 0, W, H);
      }
      this.layoutPaper();
      return true;
    }

    layoutPaper() {
      const { scene, width, height, theme } = this;
      const sy = height / H;
      const start = scene === "cover" ? 592 : 825;
      const end = scene === "cover" ? H : 1044;
      const tile = Math.min(width, Math.max(.39 * width, 650 * sy));
      const middle = (width - tile) / 2;
      const count = Math.ceil(width / tile / 2);
      const nodes = document.createDocumentFragment();
      this.paperTiles = [];
      for (let i = -count; i <= count; i++) {
        const x = middle + i * tile;
        if (x >= width || x + tile <= 0) continue;
        const layer = element("img", "paper-tile", nodes);
        layer.alt = "";
        layer.draggable = false;
        layer.src = assetURL(scene + "-paper-" + theme + ".webp");
        Object.assign(layer.style, {left: x + "px", top: start * sy + "px", width: tile + .4 + "px",
          height: (end - start) * sy + .4 + "px", transform: i % 2 ? "scaleX(-1)" : ""});
        this.paperTiles.push({layer, x, y:start * sy, width:tile + .4, height:(end - start) * sy + .4, mirror:!!(i % 2)});
      }
      if (scene === "ash") {
        const foot = element("div", "paper-foot", nodes);
        foot.style.top = end * sy + "px";
        foot.style.background = theme === "light" ? palette.paper : "#020404";
      }
      this.paper.replaceChildren(nodes);
    }

    put(index, page, preview, tile, depth) {
      const sheet = page || preview;
      if (!sheet) return;
      const info = page ? tile.native : tile;
      const cell = page ? index % info.perPage : index;
      const slot = this.slots[index % 2];
      if (slot.source === sheet.src && slot.cell === cell) return;
      const columns = page ? info.columns : window.OPTICS.columns;
      const g = window.OPTICS.gutter;
      const x = cell % columns * (info.width + 2 * g) + g;
      const y = Math.floor(cell / columns) * (info.height + 2 * g) + g;
      slot.ctx.drawImage(sheet, x, y, info.width, info.height, 0, 0, W, depth);
      slot.ctx.drawImage(sheet, x, y + info.height - 1, info.width, 1, 0, depth, W, H - depth);
      slot.source = sheet.src;
      slot.cell = cell;
    }

    mix(position, pan, unit) {
      const i = Math.floor(position), fraction = position - i;
      const opacity = Math.round((i % 2 ? 1 - fraction : fraction) * 10000) / 10000;
      if (opacity !== this.lastOpacity) {
        this.slots[1].node.style.opacity = opacity;
        this.lastOpacity = opacity;
      }
      const x = Math.round(pan.x * 1.7 * unit * 100) / 100;
      const y = Math.round(pan.y * 1.5 * unit * 100) / 100;
      const key = x + "/" + y;
      if (this.lastPan === key) return;
      this.lastPan = key;
      this.pair.style.transform = x || y ? `translate(${x}px,${y}px) scale(${1 + 2 * Math.abs(x) / this.width},${1 + 2 * Math.abs(y) / this.height})` : "";
      this.starMap.style.transform = x || y ? `translate(${x}px,${y}px)` : "";
    }

    pattern(ink) {
      if (this.inkImage === ink) return this.inkPattern;
      const texture = document.createElement("canvas");
      texture.width = ink.naturalWidth;
      texture.height = 762;
      const ctx = texture.getContext("2d", {alpha: false});
      ctx.drawImage(ink, 0, 0);
      ctx.drawImage(ink, 0, ink.height - 2, ink.width, 2, 0, ink.height, ink.width, 762 - ink.height);
      const tile = Math.min(this.width, Math.max(.46 * this.width, 590 * this.height / H));
      const px = this.foreground.width / this.width;
      this.inkPattern = this.ctx.createPattern(texture, "repeat-x");
      this.inkPattern.setTransform(new DOMMatrix([tile * px / ink.width, 0, 0, this.foreground.height / H, (this.width - tile) * px, 0]));
      this.inkImage = ink;
      return this.inkPattern;
    }

    clearForeground() {
      if (this.scene === "cover") {
        this.inkContext.clearRect(0, 0, this.width, 762 * this.height / H);
        return;
      }
      for (const rect of this.dirty) this.ctx.clearRect(...rect);
      this.dirty.length = 0;
    }

    cancelBlend() {
      this.fade = null;
      this.veil.hidden = true;
    }

    updateBlend(time) {
      if (!this.fade) return;
      const u = Math.min(1, Math.max(0, (time - this.fade.start) / this.fade.duration));
      if (u === 1) { this.cancelBlend(); return; }
      this.fade.opacity = 1 - u * u * (3 - 2 * u);
      this.veil.style.opacity = this.fade.opacity.toFixed(4);
    }

    blendFrom(old, time, burst) {
      this.cancelBlend();
      const {width:w, height:h} = this;
      // A frozen outgoing frame costs one texture blend. Fading two live
      // material groups forces a second viewport-sized intermediate render.
      const factor = Math.min(this.density, (burst ? W : 960) / w, H / h);
      const pw = Math.max(1, Math.round(w * factor)), ph = Math.max(1, Math.round(h * factor));
      if (this.veil.width !== pw || this.veil.height !== ph) {
        this.veil.width = pw; this.veil.height = ph;
      }
      const ctx = this.veil.getContext("2d", {alpha:false});
      ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(old.slots[0].node, 0, 0, w, h);
      if (old.lastOpacity > 0) {
        ctx.globalAlpha = old.lastOpacity;
        ctx.drawImage(old.slots[1].node, 0, 0, w, h);
        ctx.globalAlpha = 1;
      }
      // Repeated taps only need an optical afterimage. Keep the incoming
      // foreground live and avoid repeatedly copying device-sized canvases.
      if (!burst) {
        ctx.drawImage(old.starMap, 0, 0, w, .90 * h);
        if (old.scene === "cover") ctx.drawImage(old.ink, 0, 0, w, 762 * h / H);
        ctx.drawImage(old.foreground, 0, 0, w, h);
        for (const p of old.paperTiles) {
          if (!p.layer.complete || !p.layer.naturalWidth) continue;
          ctx.save();
          ctx.translate(p.x + (p.mirror ? p.width : 0), p.y);
          if (p.mirror) ctx.scale(-1, 1);
          ctx.drawImage(p.layer, 0, 0, p.width, p.height);
          ctx.restore();
        }
        if (old.scene === "ash") {
          ctx.fillStyle = old.theme === "light" ? palette.paper : "#020404";
          ctx.fillRect(0, 1044 * h / H, w, h);
        }
      }
      if (old.fade) {
        ctx.globalAlpha = old.fade.opacity;
        if (!burst || old.fade.opticalOnly) ctx.drawImage(old.veil, 0, 0, w, h);
        ctx.globalAlpha = 1;
        old.cancelBlend();
      }
      if (burst) this.root.insertBefore(this.veil, this.starMap);
      else this.root.append(this.veil);
      this.fade = {start:time, duration:burst ? .075 : this.scene === "cover" ? .125 : .160, opacity:1, opticalOnly:burst};
      this.veil.style.opacity = "1";
      this.veil.hidden = false;
    }
  }
  window.OpticalSurface = OpticalSurface;
})();
