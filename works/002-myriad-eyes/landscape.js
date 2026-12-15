// A second, fully procedural print. No source frames, video or sampled glyphs.
(() => {
  'use strict';
  const {width: W, height: H} = Press;
  const {sin, cos, PI, abs, round, max, min, sqrt} = Math;
  const tau = 2 * PI;

  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  // An invented mountain valley. Distant and near ridges are lit on only
  // one flank, with a thin ribbon of water catching the light below.
  function mountains() {
    const gray = new Uint8ClampedArray(W * H);
    const rand = random(113);
    const ridges = [];
    for (let j = 0; j < 6; ++j) {
      const y = new Float32Array(W);
      const dir = (j % 2 ? -1 : 1);
      for (let x = 0; x < W; ++x) {
        const side = dir * (x - 360);
        y[x] = 599 + j*78 + side * (.49 - j*.033)
          - 38 * cos(x/93 + j*2) - 29*sin(x/47 - j);
      }
      for (let step = 128; step > 1; step >>= 1) {
        let l = rand() - .5, r = rand() - .5;
        for (let x = 0; x < W; ++x) {
          if (x % step === 0) { l = r; r = rand() - .5; }
          y[x] += (l + (r-l)*(x%step)/step) * (step**.74) * 2.4;
        }
      }
      ridges.push(y);
    }
    for (let y = 0; y < H; ++y) {
      const river = (y-863)/417;
      const turn = 361 + 115*sin(10*river-1.1) + 46*cos(15*river) + 17*sin(y*.077);
      const reflection = rand() * 19;
      for (let x = 0; x < W; ++x) {
        const d = Math.hypot(x-360,y-384);
        let v = 36 + y*.19 + 12*sin(x*.015+y*.013);
        if (d < 281) v = 248 - 60*d/281;
        if (d < 216) v = 247;
        if (abs(d-297)<1.6 || abs(d-304)<1 || abs(d-177)<1) v = 255-v;
        for (let j = 0; j < ridges.length; ++j) {
          const h = ridges[j], depth = y-h[x];
          if (depth < 0) continue;
          const r = min(W-1, max(0, round(x + depth * (.24 + .17*sin(.014*x+j)))));
          const light = h[max(0,r-4)] - h[min(W-1,r+4)];
          v = 122 - j*20 + min(94,depth*.76) + min(67, max(-60,light*3.8));
          if (depth < 1.2) v = 0;
        }
        if (river > 0) {
          const w = 7+river*river*196+reflection;
          const dx = abs(x-turn);
          if (dx < w) v = dx < w*.42 || reflection > 12 ? 252 : 165+39*sin(.29*y+.013*x);
        }
        gray[y*W+x] = v;
      }
    }
    return gray;
  }

  // Integer paths keep the strokes on the very same grid as the screen.
  function pen(bits) {
    function dot(x, y, ink = 1) {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const p = y * W + x;
      if (ink) bits[p >> 3] |= 1 << (p & 7);
      else bits[p >> 3] &= ~(1 << (p & 7));
    }
    function line(x, y, u, v, ink = 1) {
      x = round(x); y = round(y); u = round(u); v = round(v);
      const dx = abs(u-x), dy = -abs(v-y), sx = x<u ? 1 : -1, sy = y<v ? 1 : -1;
      let e = dx + dy;
      for (;;) {
        dot(x, y, ink);
        if (x === u && y === v) break;
        const e2 = e*2;
        if (e2 >= dy) { e += dy; x += sx; }
        if (e2 <= dx) { e += dx; y += sy; }
      }
    }
    function eye(x, y, radius, open, white = false) {
      x = round(x); y = round(y);
      const w = round(radius), h = w * .51 * open;
      for (let dx = -w; dx <= w; ++dx) {
        const t = dx / w, half = round(h * (1-t*t));
        for (let dy = -half; dy <= half; ++dy) {
          const r = sqrt(dx*dx+dy*dy)/w;
          const black = abs(dy) === half || abs(r-.46) < .65/w || r < .17;
          if (black || white) dot(x+dx, y+dy, black ? 1 : 0);
        }
      }
    }
    return {line, eye};
  }

  // Interleaved rotating polygon fans, a radial screen, a static white pupil.
  function halo(draw, x, y, phase) {
    const {line, eye} = draw;
    const start = phase * tau;
    for (let k = 0; k < 3; k++) {
      const n = [57, 84, 34][k], step = tau/n;
      let lastX, lastY;
      for (let i = 0; i <= n; i++) {
        const a = (i+phase*(k === 1 ? -1 : 1))*step;
        const u = cos(a), v = sin(a);
        const l = 126 + 15*k + 24*sin(a*3+k) + 16*cos(5*a+k);
        const r = l + 26*sin(11*a+k);
        const px = x + r*u, py = y + r*v * (.96-.09*k);
        const off = [1.38,-2.86,.84][k];
        line(px,py,x+cos(a+off)*l*.87,y+sin(a+off)*l*.72);
        line(px,py,x+cos(a+off*.27)*l*.95,y+sin(a+off*.27)*l*.84);
        if (i) line(lastX,lastY,px,py);
        lastX = px; lastY = py;
      }
    }
    for (let i = 0; i < 160; ++i) {
      const a = (i+phase)*tau/160;
      const r = 77+15*sin(a*4)+18*cos(a*7);
      line(x+cos(a)*33,y+sin(a)*33,x+r*cos(a+.46),y+r*sin(a+.46));
    }
    for (let i = -44; i <= 44; ++i) {
      const h = round(70-abs(i)*1.45 + 8*cos(start+abs(i)*.2));
      line(x-h, y+i, x+h, y+i, i%3 ? 1 : 0);
    }
    for (const s of [-1, 1]) {
      line(x,y,x,y+s*290);
      line(x,y,x+s*267,y);
      line(x-2,y,x-2,y+s*122);
      line(x,y+2,x+s*173,y+2);
    }
    eye(x, y, 27, .95, true);
  }

  // One repeated folded mark on two curved trajectories. The next element
  // takes the place of its neighbour when phase wraps, without a reset cut.
  function flights({line}, x, y, phase) {
    function glyph(cx,cy,a,r,wing) {
      const c = cos(a)*r, s = sin(a)*r;
      const path = [[1,0],[-.85,wing],[-.51,.09],[-1,-.13],[-.12,-wing],[1,0],
        [-.51,.09],[-.12,-wing]];
      let px,py;
      for (const [u,v] of path) {
        const tx = cx+c*u-s*v, ty = cy+s*u+c*v;
        if (px !== undefined) line(px,py,tx,ty);
        px=tx; py=ty;
      }
    }
    for (let j = 0; j < 2; ++j) {
      const n = j ? 32 : 29;
      for (let i = 0; i < n; ++i) {
        const t = (i + phase)/n, a = tau*t;
        const size = (j ? 26 : 21)*sin(PI*t)**.65;
        if (size < 1) continue;
        if (j) {
          glyph(375 - 298*sin(a*.87) + (x-360)*(1-t), y-312+t*(1398-y),
            1.35 + 1.04*cos(a*.87), size, .7+.43*sin(5*a));
        } else {
          glyph(x+258*cos(a+.4), y+201*sin(a+.4)-37*cos(2*a),
            a+2.04, size, .73+.44*cos(6*a));
        }
      }
    }
  }

  function eyes({eye}, phase) {
    const rand = random(2903);
    for (let i = 0; i < 260; ++i) {
      const x = rand()*W, y = H - 448*(rand()**5.4), w = 7+rand()*17;
      const t = (phase+rand()) % 1;
      eye(x, y, w, min(1, abs(t-.5)*12));
    }
  }

  window.NewPrint = {
    mountains,
    draw(bits, plate, frame, flags, x = 360, y = 384) {
      if (flags & 1) bits.set(plate);
      else bits.fill(0);
      const draw = pen(bits), phase = frame / Press.count;
      if (flags & 4) flights(draw, x, y, phase);
      if (flags & 2) halo(draw, x, y, phase);
      if (flags & 8) eyes(draw, phase);
    }
  };
})();
