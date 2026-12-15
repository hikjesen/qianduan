// HIko · 黑白制版。所有版都按行打包，左侧像素为低位，1 表示着墨。
(() => {
  'use strict';
  const width = 720, height = 1280, count = 100, bytes = width * height / 8;

  async function readPlates(encoded) {
    const packed = await (await fetch('data:application/octet-stream;base64,' + encoded)).blob();
    const stream = packed.stream().pipeThrough(new DecompressionStream('gzip'));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    if (raw.length !== bytes * (3 + count)) throw Error('版片数据不完整');
    const layer = i => raw.subarray(i * bytes, (i + 1) * bytes);
    const base = layer(0), core = layer(1), eyes = layer(2);
    // Recover differences against the plate once, so a backwards seek is O(1).
    for (let i = 4 * bytes; i < raw.length; ++i) raw[i] ^= raw[i - bytes];
    const active = new Uint8Array(bytes);
    let last = -1;
    return function composite(out, frame, flags) {
      if (last !== flags) {
        for (let i = 0; i < bytes; ++i) {
          const orbit = ~(core[i] | eyes[i]);
          active[i] = ((flags & 2) ? core[i] : 0) | ((flags & 4) ? orbit : 0)
            | ((flags & 8) ? eyes[i] : 0);
        }
        last = flags;
      }
      const offset = (frame + 3) * bytes;
      if (flags & 1) {
        for (let i = 0; i < bytes; ++i) out[i] = base[i] ^ (raw[i + offset] & active[i]);
      } else {
        for (let i = 0; i < bytes; ++i) out[i] = ~base[i] & raw[i + offset] & active[i];
      }
    };
  }

  // A fixed vertical ruling is vulnerable to moiré under bilinear scaling.
  // Horizontal low-pass resampling, tabulated per 8-bit pattern. Two lookups
  // give the 16-tap convolution for one output pixel. No per-frame trig.
  function reduction(w, h, colors) {
    const kernel = new Int16Array(w * 512), offsets = new Int32Array(w);
    const shifts = new Int8Array(w), rows = new Int16Array(w * height);
    const weights = new Float64Array(16);
    const sinc = z => z === 0 ? 1 : Math.sin(Math.PI*z)/(Math.PI*z);
    const rate = w / width * .88;
    for (let x = 0; x < w; ++x) {
      const center = (x+.5)*width/w-.5;
      const left = Math.max(0, Math.min(width-16, Math.floor(center)-7));
      offsets[x] = left >> 3;
      shifts[x] = left & 7;
      let total = 0;
      for (let j = 0; j < 16; ++j) {
        const u = (left+j-center)*rate;
        weights[j] = Math.abs(u)<3 ? sinc(u)*sinc(u/3) : 0;
        total += weights[j];
      }
      for (let j = 0; j < 16; ++j) {
        const span = 1 << (j & 7), start = x*512 + (j<8 ? 0 : 256);
        const weight = Math.round(weights[j]*2048/total);
        for (let k = 0; k < span; ++k) kernel[start+span+k] = kernel[start+k]+weight;
      }
    }
    const temp = new Int32Array(w);
    return (bits, dst) => {
      for (let y = 0, p = 0; y < height; ++y) {
        const row = y * (width/8);
        for (let x = 0; x < w; ++x) {
          const i = row + offsets[x];
          const pattern = (bits[i] | bits[i+1]<<8 | bits[i+2]<<16) >>> shifts[x];
          const k = x*512;
          rows[p++] = kernel[k+(pattern&255)] + kernel[k+256+((pattern>>8)&255)];
        }
      }
      // Integrate the footprint of each screen row before tinting it.
      for (let y = 0, p = 0; y < h; ++y) {
        const l = y*height/h, r = (y+1)*height/h;
        temp.fill(0);
        for (let j = Math.floor(l); j < r; ++j) {
          const weight = Math.round((Math.min(j+1,r)-Math.max(j,l))*1024/(r-l));
          const off = j*w;
          for (let x = 0; x < w; ++x) temp[x] += rows[x+off]*weight;
        }
        for (let x = 0; x < w; ++x) {
          const level = Math.round(temp[x]*(255/2097152));
          dst[p++] = colors[Math.max(0,Math.min(255,level))];
        }
      }
    };
  }

  // Keep the original bits available for export at native resolution.
  function printer(canvas) {
    const master = document.createElement('canvas');
    master.width = width;
    master.height = height;
    const plate = master.getContext('2d', {alpha: false});
    const display = canvas.getContext('2d', {alpha: false});
    const image = plate.createImageData(width, height);
    const pixels = new Uint32Array(image.data.buffer);
    let preview, small, downsample, latest;
    const colors = new Uint32Array(256);
    const channels = new Uint8Array(colors.buffer);
    const swatch = new Uint32Array(2);
    const rgb = new Uint8Array(swatch.buffer);
    const table = new Uint32Array(2048);
    function tint(ink, paper) {
      [paper, ink].forEach((hex, i) => {
        const n = parseInt(hex.slice(1), 16);
        rgb.set([n >> 16, n >> 8 & 255, n & 255, 255], i * 4);
      });
      for (let c = 0; c < 256; ++c) {
        for (let j = 0; j < 4; ++j) channels[c*4+j] = Math.round(rgb[j]+(rgb[j+4]-rgb[j])*c/255);
      }
      for (let k = 0; k < 2048; ++k) table[k] = swatch[(k >> (3 + (k & 7))) & 1];
    }
    function present() {
      if (!latest) return;
      const rect = canvas.getBoundingClientRect();
      const w = Math.min(width, Math.max(1, Math.round(rect.width * devicePixelRatio)));
      const h = Math.min(height, Math.max(1, Math.round(rect.height * devicePixelRatio)));
      if (!preview || canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        preview = display.createImageData(w, h);
        small = new Uint32Array(preview.data.buffer);
        downsample = w === width && h === height ? null : reduction(w, h, colors);
      }
      if (downsample) {
        downsample(latest, small);
        display.putImageData(preview, 0, 0);
      } else {
        expand(latest);
        display.putImageData(image, 0, 0);
      }
    }
    function expand(bits) {
      for (let i = 0, p = 0; i < bytes; ++i, p += 8) {
        const j = bits[i] * 8;
        pixels[p] = table[j]; pixels[p+1] = table[j+1];
        pixels[p+2] = table[j+2]; pixels[p+3] = table[j+3];
        pixels[p+4] = table[j+4]; pixels[p+5] = table[j+5];
        pixels[p+6] = table[j+6]; pixels[p+7] = table[j+7];
      }
    }
    function print(bits) {
      latest = bits;
      present();
    }
    tint('#000000', '#ffffff');
    function exportPNG(callback) {
      expand(latest);
      plate.putImageData(image, 0, 0);
      master.toBlob(callback);
    }
    return {exportPNG, print, present, tint};
  }

  // Each pixel competes with a fixed threshold at its x coordinate. Luminance
  // changes the number of printed columns, never their horizontal phase.
  const rank = [0, 4, 2, 6, 1, 5, 3, 7];
  function screen(gray, exposure = 0, pitch = 1) {
    const out = new Uint8Array(bytes);
    for (let y = 0, p = 0; y < height; ++y) {
      for (let x = 0; x < width; ++x, ++p) {
        const luma = Math.max(0, Math.min(255, gray[p] + exposure * 2.55));
        const density = Math.round((255 - luma) * 4 / 255);
        if (rank[Math.floor(x / pitch) & 7] < density) out[p >> 3] |= 1 << (p & 7);
      }
    }
    return out;
  }

  // A local image is fitted to the 9:16 plate, with extremes trimmed to keep
  // a low contrast photograph from falling into just one or two screen levels.
  function luminance(image) {
    const temp = document.createElement('canvas');
    temp.width = width; temp.height = height;
    const ctx = temp.getContext('2d');
    const k = Math.max(width / image.width, height / image.height);
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, (width-image.width*k)/2, (height-image.height*k)/2,
      image.width*k, image.height*k);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const gray = new Uint8ClampedArray(width * height), hist = new Uint32Array(256);
    for (let p = 0; p < gray.length; ++p) {
      gray[p] = (54*rgba[4*p] + 183*rgba[4*p+1] + 19*rgba[4*p+2]) / 256;
      hist[gray[p]]++;
    }
    let lo = 0, hi = 255, trim = gray.length * .025;
    while ((trim -= hist[lo]) > 0) ++lo;
    trim = gray.length * .025;
    while ((trim -= hist[hi]) > 0) --hi;
    if (hi - lo > 32) {
      for (let p = 0; p < gray.length; ++p) gray[p] = (gray[p] - lo) * 255 / (hi - lo);
    }
    return gray;
  }
  window.Press = {width, height, count, bytes, readPlates, printer, screen, luminance};
})();
