/* ============================================================
   Circuit Flash — dot-matrix tracking field
   Vanilla JS, no dependencies. Canvas 2D.

   Usage:
     <div class="cf" data-circuit-flash data-cf-colors="#F3E600,#12E2EE">
       <div class="cf__content">…your content…</div>
     </div>

   Every option can be set as a data-cf-* attribute (kebab-case)
   or passed to `new CircuitFlash(el, { … })`.
   API on the element: el.circuitFlash.replay(), .flash(fx, fy),
   .pause(), .play(), .destroy()
   ============================================================ */
(() => {
  "use strict";

  const DEFAULTS = {
    colors: ["#F3E600", "#12E2EE"], // signal, accent
    backgroundColor: "#000000",     // light values switch to ink mode; "transparent" to skip fill
    labelColor: "",                 // defaults to bone (dark bg) or ink (light bg)
    shape: "rect",                  // rect | square | dot | diamond
    cellSize: 9,
    cellAspect: 1.33,
    coverage: 0.66,
    scale: 1,
    drift: 1,
    brightness: 1,
    twinkle: 1,
    signals: 1,
    traceLength: 7,
    points: 24,
    labels: 6,
    rays: 1,
    target: [0.62, 0.44],
    focus: 1,
    regions: true,
    status: true,
    grid: 1,
    glow: 1,
    grain: 0,
    speed: 1,
    seed: 0,
    interactive: true,
    intro: true,
    paused: false,
  };

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const FONT = '600 10px "JetBrains Mono", ui-monospace, Menlo, monospace';

  /* ---------- helpers ---------- */
  function rng32(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(x, y, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  let probe;
  function toRGB(color) {
    if (!color || color === "transparent") return null;
    probe = probe || document.createElement("canvas").getContext("2d");
    probe.fillStyle = "#000";
    probe.fillStyle = color;
    const s = probe.fillStyle;
    if (s[0] === "#") return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
    const m = s.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : [0, 0, 0];
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
  const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const pad = (n, l = 2) => String(n).padStart(l, "0");

  function readData(el) {
    const out = {};
    for (const key of Object.keys(DEFAULTS)) {
      const v = el.dataset["cf" + key[0].toUpperCase() + key.slice(1)];
      if (v === undefined) continue;
      const def = DEFAULTS[key];
      if (Array.isArray(def)) {
        const parts = v.split(",").map((s) => s.trim());
        out[key] = typeof def[0] === "number" ? parts.map(Number) : parts;
      } else if (typeof def === "number") out[key] = parseFloat(v);
      else if (typeof def === "boolean") out[key] = v !== "false";
      else out[key] = v;
    }
    return out;
  }

  /* ---------- component ---------- */
  class CircuitFlash {
    constructor(root, opts = {}) {
      this.root = root;
      this.o = { ...DEFAULTS, ...readData(root), ...opts };
      this.reduced = reducedMQ.matches;
      this.canvas = document.createElement("canvas");
      this.canvas.className = "cf__canvas";
      this.canvas.setAttribute("aria-hidden", "true");
      root.prepend(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      this.t = 0;
      this.frameN = 0;
      this.running = false;
      this.visible = false;
      this.pointer = { x: 0, y: 0, in: false };
      this.frame = this.frame.bind(this);
      this.setColors();
      this.build();
      this.bind();
      root.circuitFlash = {
        replay: () => this.replay(),
        flash: (fx, fy) => this.flash(fx, fy),
        pause: () => { this.o.paused = true; },
        play: () => { this.o.paused = false; if (this.visible) this.start(); },
        destroy: () => this.destroy(),
      };
      if (this.reduced) this.drawStatic();
    }

    setColors() {
      const o = this.o;
      this.sig = toRGB(o.colors[0]) || [243, 230, 0];
      this.acc = toRGB(o.colors[1] || o.colors[0]) || this.sig;
      this.bg = toRGB(o.backgroundColor);
      this.ink = !!this.bg && lum(this.bg) > 0.55;
      this.rest = this.ink ? [0, 0, 0] : this.sig;
      this.lab = toRGB(o.labelColor) || (this.ink ? [0, 0, 0] : [244, 240, 220]);
      this.chip = this.bg || (this.ink ? [255, 255, 255] : [0, 0, 0]);
    }

    build() {
      const o = this.o;
      const r = this.root.getBoundingClientRect();
      this.w = Math.max(1, r.width);
      this.h = Math.max(1, r.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.cw = Math.max(4, o.cellSize);
      this.ch = this.cw * o.cellAspect;
      this.cols = Math.ceil(this.w / this.cw);
      this.rows = Math.ceil(this.h / this.ch);
      const n = this.cols * this.rows;
      this.s = ((o.seed | 0) * 131 + 7) | 0;
      this.rand = rng32(this.s * 9973 + 17);
      this.noise = new Float32Array(n);
      this.mask = new Float32Array(n);
      this.tex = new Float32Array(n);
      this.lit = new Float32Array(n);
      this.litC = new Uint8Array(n);
      for (let rr = 0; rr < this.rows; rr++)
        for (let c = 0; c < this.cols; c++) this.tex[rr * this.cols + c] = hash(c, rr, this.s + 2);
      this.updateMask(true);
      this.signalsL = [];
      this.rings = [];
      this.focusI = -1;
      this.focusT = 0;
      this.nextFocus = 1.6;
      this.nextReloc = 4;
      this.tgt = this.tgt || { x: o.target[0] * this.w, y: o.target[1] * this.h };
      this.placePoints();
    }

    updateMask(recalc) {
      const { cols, rows, o, noise, mask } = this;
      const f = 0.045 / Math.max(0.1, o.scale);
      const tt = this.t * 0.05 * o.drift;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * f, y = r * f * o.cellAspect;
          noise[r * cols + c] =
            vnoise(x + tt, y - tt * 0.6, this.s) * 0.65 +
            vnoise(x * 2.3 - tt * 1.3, y * 2.3 + tt * 0.8, this.s + 1) * 0.35;
        }
      }
      if (recalc || this.thr === undefined) {
        const sorted = Float32Array.from(noise).sort();
        this.thr = sorted[Math.floor(clamp(1 - o.coverage, 0, 1) * (sorted.length - 1))];
      }
      const thr = this.thr;
      for (let i = 0; i < noise.length; i++) mask[i] = clamp((noise[i] - thr) / 0.05, 0, 1);
    }

    spot() {
      const { cols, rows, cw, ch, w, h } = this;
      for (let k = 0; k < 160; k++) {
        const c = Math.floor(this.rand() * cols), r = Math.floor(this.rand() * rows);
        const x = (c + 0.5) * cw, y = (r + 0.5) * ch;
        if (x < 28 || y < 40 || x > w - 28 || y > h - 28) continue;
        if (this.mask[r * cols + c] < 0.7 && k < 140) continue;
        if ((this.points || []).some((p) => !p.gone && Math.hypot(p.x - x, p.y - y) < 46)) continue;
        return { x, y };
      }
      return null;
    }

    placePoints() {
      const o = this.o;
      const count = clamp(Math.round(o.points * (this.w * this.h) / (1280 * 720)), o.points > 0 ? 3 : 0, 64);
      const fresh = o.intro && !this.reduced && this.t < 0.01;
      this.points = [];
      for (let i = 0; i < count; i++) {
        const p = this.spot();
        if (!p) continue;
        this.points.push({ ...p, ph: this.rand() * TAU, lockAt: fresh ? 1.05 + i * 0.09 : -1, label: i < o.labels, id: i + 1, out: -1 });
      }
      this.cluster();
    }

    cluster() {
      const pts = this.points;
      if (pts.length < 4) { pts.forEach((p) => (p.k = 0)); this.k = 1; return; }
      let a = { x: Math.min(...pts.map((p) => p.x)), y: this.h / 2 };
      let b = { x: Math.max(...pts.map((p) => p.x)), y: this.h / 2 };
      for (let it = 0; it < 6; it++) {
        pts.forEach((p) => (p.k = Math.hypot(p.x - a.x, p.y - a.y) <= Math.hypot(p.x - b.x, p.y - b.y) ? 0 : 1));
        const m = (k) => {
          const g = pts.filter((p) => p.k === k);
          return g.length ? { x: g.reduce((s, p) => s + p.x, 0) / g.length, y: g.reduce((s, p) => s + p.y, 0) / g.length } : null;
        };
        a = m(0) || a;
        b = m(1) || b;
      }
      this.k = 2;
    }

    /* ---------- events ---------- */
    bind() {
      const root = this.root;
      this.onMove = (e) => {
        if (!this.o.interactive || e.pointerType === "touch") return;
        const r = this.canvas.getBoundingClientRect();
        this.pointer.x = e.clientX - r.left;
        this.pointer.y = e.clientY - r.top;
        this.pointer.in = true;
      };
      this.onLeave = () => (this.pointer.in = false);
      this.onClick = (e) => {
        if (!this.o.interactive || e.target.closest("a,button,input,textarea,select,label,summary")) return;
        const r = this.canvas.getBoundingClientRect();
        this.flash((e.clientX - r.left) / this.w, (e.clientY - r.top) / this.h);
      };
      root.addEventListener("pointermove", this.onMove);
      root.addEventListener("pointerleave", this.onLeave);
      root.addEventListener("click", this.onClick);

      let pend = 0;
      this.ro = new ResizeObserver(() => {
        cancelAnimationFrame(pend);
        pend = requestAnimationFrame(() => {
          const r = this.root.getBoundingClientRect();
          if (Math.abs(r.width - this.w) < 1 && Math.abs(r.height - this.h) < 1) return;
          this.build();
          if (this.reduced || !this.running) this.drawStatic();
        });
      });
      this.ro.observe(root);

      this.io = new IntersectionObserver((en) => {
        this.visible = en[0].isIntersecting;
        if (this.visible) this.start();
        else this.stop();
      }, { threshold: 0 });
      this.io.observe(root);

      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!this.running) this.drawStatic(); });
    }

    start() {
      if (this.running || this.reduced) return;
      this.running = true;
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    }
    stop() {
      this.running = false;
      cancelAnimationFrame(this.raf);
    }
    destroy() {
      this.stop();
      this.ro.disconnect();
      this.io.disconnect();
      this.root.removeEventListener("pointermove", this.onMove);
      this.root.removeEventListener("pointerleave", this.onLeave);
      this.root.removeEventListener("click", this.onClick);
      this.canvas.remove();
      delete this.root.circuitFlash;
    }

    replay() {
      this.t = 0;
      this.tgt = null;
      this.build();
      if (this.reduced) this.drawStatic();
      else if (this.visible) this.start();
    }

    flash(fx, fy) {
      if (this.reduced) return;
      const x = clamp(fx, 0, 1) * this.w, y = clamp(fy, 0, 1) * this.h;
      const c = Math.floor(x / this.cw), r = Math.floor(y / this.ch);
      [-1, 1].forEach((dir) => this.signalsL.push({ r, c: c + 0.5, dir, v: 70, d: 0, life: 70, k: 0 }));
      [r - 1, r + 1].forEach((rr) => {
        if (rr >= 0 && rr < this.rows) this.signalsL.push({ r: rr, c: c + 0.5, dir: this.rand() < 0.5 ? -1 : 1, v: 50, d: 0, life: 40, k: 1 });
      });
      for (let dr = -2; dr <= 2; dr++)
        for (let dc = -2; dc <= 2; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= this.rows || cc >= this.cols) continue;
          const i = rr * this.cols + cc;
          this.lit[i] = Math.max(this.lit[i], 1 - Math.hypot(dr, dc) * 0.25);
          this.litC[i] = 0;
        }
      this.rings.push({ x, y, rad: 4, a: 1 });
      let best = -1, bd = Infinity;
      this.points.forEach((p, i) => {
        if (p.gone || p.out >= 0 || this.t < p.lockAt) return;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = i; }
      });
      if (best >= 0) { this.focusI = best; this.focusT = 0; this.nextFocus = 2.6; }
    }

    /* ---------- simulation ---------- */
    frame(now) {
      if (!this.running) return;
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
      this.last = now;
      if (this.o.paused) { this.draw(); this.running = false; return; }
      this.step(dt * this.o.speed);
      this.draw();
      this.raf = requestAnimationFrame(this.frame);
    }

    introDur() { return this.o.intro && !this.reduced ? 1.1 : 0; }

    step(dt) {
      const o = this.o, n = this.lit.length, rand = this.rand;
      this.t += dt;
      this.frameN++;
      if (this.frameN % 3 === 0) this.updateMask(this.frameN % 180 === 0);

      // decay — tail length follows traceLength at the average signal speed
      const trail = Math.max(1, o.traceLength) / 42;
      const k = Math.exp(-dt * (Math.log(20) / trail));
      const lit = this.lit;
      for (let i = 0; i < n; i++) if (lit[i] > 0.002) lit[i] *= k; else lit[i] = 0;

      const ready = this.t > this.introDur();
      const spawn = (rate) => { const e = rate * dt; return Math.floor(e) + (rand() < e % 1 ? 1 : 0); };

      // twinkles
      if (ready) {
        for (let j = spawn(o.twinkle * n * 0.012); j > 0; j--) {
          const i = Math.floor(rand() * n);
          if (this.mask[i] < 0.3) continue;
          lit[i] = Math.max(lit[i], 0.55 + 0.45 * rand());
          this.litC[i] = rand() < 0.22 ? 1 : 0;
        }
        // row-running signals
        for (let j = spawn(o.signals * this.rows * 0.06); j > 0; j--) {
          for (let tries = 0; tries < 8; tries++) {
            const i = Math.floor(rand() * n);
            if (this.mask[i] < 0.5) continue;
            const r = Math.floor(i / this.cols), c = i % this.cols;
            this.signalsL.push({ r, c: c + 0.5, dir: rand() < 0.5 ? -1 : 1, v: 28 + rand() * 30, d: 0, life: 12 + rand() * 40, k: rand() < 0.15 ? 1 : 0 });
            break;
          }
        }
      }
      this.signalsL = this.signalsL.filter((s) => {
        const prev = s.c;
        s.c += s.dir * s.v * dt;
        s.d += s.v * dt;
        const a = Math.floor(Math.min(prev, s.c)), b = Math.floor(Math.max(prev, s.c));
        for (let cc = a; cc <= b; cc++) {
          if (cc < 0 || cc >= this.cols) continue;
          const i = s.r * this.cols + cc;
          lit[i] = Math.max(lit[i], 0.4 + 0.6 * this.mask[i]);
          this.litC[i] = s.k;
        }
        return s.c >= 0 && s.c < this.cols && s.d < s.life;
      });
      this.rings = this.rings.filter((r) => ((r.rad += dt * 380), (r.a -= dt * 1.5), r.a > 0));

      // target
      const t = this.t;
      let gx, gy;
      if (this.pointer.in && o.interactive) { gx = this.pointer.x; gy = this.pointer.y; }
      else {
        gx = o.target[0] * this.w + Math.sin(t * 0.23) * this.w * 0.035;
        gy = o.target[1] * this.h + Math.cos(t * 0.31) * this.h * 0.05;
      }
      const tk = 1 - Math.exp(-dt * 5);
      this.tgt.x += (gx - this.tgt.x) * tk;
      this.tgt.y += (gy - this.tgt.y) * tk;

      if (!ready) return;

      // focus
      if (this.focusI >= 0 && (this.focusT += dt) > 1.8) this.focusI = -1;
      if (o.focus > 0 && (this.nextFocus -= dt * o.focus) <= 0) {
        const live = this.points.map((p, i) => (p.out < 0 && t >= p.lockAt ? i : -1)).filter((i) => i >= 0);
        if (live.length) {
          this.focusI = live[Math.floor(rand() * live.length)];
          this.focusT = 0;
          const p = this.points[this.focusI];
          const i = Math.floor(p.y / this.ch) * this.cols + Math.floor(p.x / this.cw);
          if (i >= 0 && i < n) { lit[i] = 1; this.litC[i] = 0; }
        }
        this.nextFocus = 2.2 + rand() * 2;
      }

      // a point drops its lock now and then, then re-acquires elsewhere
      if ((this.nextReloc -= dt) <= 0 && this.points.length) {
        const i = Math.floor(rand() * this.points.length);
        const p = this.points[i];
        if (i !== this.focusI && p.out < 0 && t >= p.lockAt) p.out = t;
        this.nextReloc = 3 + rand() * 3;
      }
      this.points.forEach((p) => {
        if (p.out >= 0 && t - p.out > 0.3) {
          p.gone = true;
          const s = this.spot();
          p.gone = false;
          if (s) { p.x = s.x; p.y = s.y; }
          p.out = -1;
          p.lockAt = t + 0.15;
          this.cluster();
        }
      });
    }

    /* ---------- render ---------- */
    shape(ctx, x, y, s) {
      const { cw, ch } = this;
      switch (this.o.shape) {
        case "square": { const q = Math.min(cw, ch) * 0.5 * s; ctx.rect(x - q / 2, y - q / 2, q, q); break; }
        case "dot": { const r = Math.min(cw, ch) * 0.26 * s; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); break; }
        case "diamond": { const r = Math.min(cw, ch) * 0.36 * s; ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); break; }
        default: { const a = cw * 0.58 * s, b = ch * 0.5 * s; ctx.rect(x - a / 2, y - b / 2, a, b); }
      }
    }

    drawStatic() {
      if (this.reduced && this.t < 2) {
        this.t = 2;
        this.updateMask(true);
        this.points.forEach((p) => (p.lockAt = -1));
        // a few still flashes so the frame isn't empty
        for (let j = 0; j < this.lit.length * 0.02; j++) {
          const i = Math.floor(this.rand() * this.lit.length);
          if (this.mask[i] > 0.4) this.lit[i] = 0.4 + this.rand() * 0.6;
        }
      }
      this.draw();
    }

    draw() {
      const { ctx, dpr, w, h, cw, ch, cols, rows, o, mask, tex, lit, litC } = this;
      const t = this.t;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      if (this.bg) { ctx.fillStyle = rgba(this.bg, 1); ctx.fillRect(0, 0, w, h); }
      else ctx.clearRect(0, 0, w, h);

      const iDur = this.introDur();
      const iP = iDur ? clamp(t / iDur, 0, 1) : 1;
      const diag = Math.hypot(w, h);
      const R = (1 - Math.pow(1 - iP, 3)) * diag;
      const tx = this.tgt.x, ty = this.tgt.y;
      const R2 = R * R;
      const inScan = (x, y) => iP >= 1 || (x - tx) * (x - tx) + (y - ty) * (y - ty) < R2;

      // background grid
      if (o.grid > 0) {
        ctx.beginPath();
        for (let c = 0; c <= cols; c += 8) { const x = Math.round(c * cw) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, h); }
        for (let r = 0; r <= rows; r += 6) { const y = Math.round(r * ch) + 0.5; ctx.moveTo(0, y); ctx.lineTo(w, y); }
        ctx.strokeStyle = rgba(this.lab, 0.05 * o.grid);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // resting cells, batched into alpha buckets
      const L = 6;
      const paths = Array.from({ length: L }, () => new Path2D());
      for (let r = 0; r < rows; r++) {
        const y = (r + 0.5) * ch;
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const a = mask[i] * (0.35 + 0.65 * tex[i]);
          if (a < 0.05) continue;
          const x = (c + 0.5) * cw;
          if (!inScan(x, y)) continue;
          this.shape(paths[Math.min(L - 1, Math.floor(a * L))], x, y, 1);
        }
      }
      const restA = (this.ink ? 0.2 : 0.17) * o.brightness;
      paths.forEach((p, l) => { ctx.fillStyle = rgba(this.rest, ((l + 0.5) / L) * restA); ctx.fill(p); });

      // lit cells
      ctx.globalCompositeOperation = this.ink ? "source-over" : "lighter";
      for (let i = 0; i < lit.length; i++) {
        let a = lit[i];
        if (a < 0.03) continue;
        const r = Math.floor(i / cols), c = i - r * cols;
        const x = (c + 0.5) * cw, y = (r + 0.5) * ch;
        if (!inScan(x, y)) continue;
        if (o.grain > 0) a *= 1 - o.grain * Math.random();
        const col = litC[i] ? this.acc : this.sig;
        if (o.glow > 0) {
          ctx.fillStyle = rgba(col, a * 0.16 * o.glow);
          ctx.fillRect(x - cw, y - ch * 0.8, cw * 2, ch * 1.6);
        }
        ctx.fillStyle = rgba(col, a);
        ctx.beginPath();
        this.shape(ctx, x, y, 1.05);
        ctx.fill();
      }
      // scan front during the intro
      if (iP < 1) {
        ctx.beginPath();
        ctx.arc(tx, ty, R, 0, TAU);
        ctx.strokeStyle = rgba(this.acc, 0.7 * (1 - iP));
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      this.rings.forEach((rg) => {
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.rad, 0, TAU);
        ctx.strokeStyle = rgba(this.acc, rg.a * 0.8);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
      ctx.globalCompositeOperation = "source-over";

      this.drawOverlay(tx, ty);
    }

    pointState(p, i) {
      const t = this.t;
      if (t < p.lockAt) return null;
      const lk = p.lockAt < 0 ? 1 : clamp((t - p.lockAt) / 0.35, 0, 1);
      const out = p.out >= 0 ? clamp(1 - (t - p.out) / 0.3, 0, 1) : 1;
      const x = p.x + Math.sin(t * 0.7 + p.ph) * 2.5;
      const y = p.y + Math.cos(t * 0.55 + p.ph) * 2;
      const f = i === this.focusI ? Math.sin(clamp(this.focusT / 1.8, 0, 1) * Math.PI) : 0;
      return { x, y, lk, a: lk * out, f };
    }

    chipText(ctx, txt, x, y, fg, bg) {
      const m = ctx.measureText(txt).width;
      ctx.fillStyle = bg;
      ctx.fillRect(x - 3, y - 9, m + 6, 13);
      ctx.fillStyle = fg;
      ctx.fillText(txt, x, y);
    }

    drawOverlay(tx, ty) {
      const { ctx, o, w, h } = this;
      const t = this.t;
      const tags = o.labels > 0;
      const states = this.points.map((p, i) => this.pointState(p, i));
      ctx.font = FONT;
      ctx.textBaseline = "alphabetic";

      // rays
      if (o.rays > 0) {
        ctx.lineWidth = 1;
        states.forEach((s) => {
          if (!s) return;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(tx, ty);
          ctx.strokeStyle = s.f > 0.01 ? rgba(this.sig, (0.25 + 0.6 * s.f) * s.a * o.rays) : rgba(this.acc, 0.2 * s.a * o.rays);
          ctx.stroke();
        });
      }

      // sector boxes around the two clusters
      if (o.regions && this.k === 2) {
        ["A", "B"].forEach((name, k) => {
          const g = states.filter((s, i) => s && s.a > 0.5 && this.points[i].k === k);
          if (g.length < 2) return;
          const x0 = Math.min(...g.map((s) => s.x)) - 18, x1 = Math.max(...g.map((s) => s.x)) + 18;
          const y0 = Math.min(...g.map((s) => s.y)) - 18, y1 = Math.max(...g.map((s) => s.y)) + 18;
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = rgba(this.lab, 0.32);
          ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
          ctx.setLineDash([]);
          if (tags) this.chipText(ctx, `SECTOR ${name}-${pad(g.length)}`, x0 + 3, y0 - 4, rgba(this.chip, 1), rgba(this.lab, 0.8));
        });
      }

      // tracking boxes + live coordinates
      states.forEach((s, i) => {
        if (!s) return;
        const p = this.points[i];
        const half = (6 + 12 * (1 - s.lk)) * (1 + 0.5 * s.f);
        const arm = Math.max(3, half * 0.45);
        const col = s.f > 0.01 ? rgba(this.sig, s.a) : rgba(this.lab, 0.85 * s.a);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const cx = s.x + sx * half, cy = s.y + sy * half;
          ctx.moveTo(cx - sx * arm, cy);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx, cy - sy * arm);
        }
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillRect(s.x - 1, s.y - 1, 2, 2);

        if (!tags || s.a < 0.6) return;
        const lx = s.x + half + 6;
        if (s.f > 0.01) {
          this.chipText(ctx, `LOCK P${pad(p.id)}`, lx, s.y - 4, rgba(this.chip, 1), rgba(this.sig, s.f));
        }
        if (p.label) {
          const nx = (s.x / w).toFixed(3), ny = (s.y / h).toFixed(3);
          const d = Math.hypot(s.x - tx, s.y - ty).toFixed(1);
          const flip = lx + 110 > w;
          ctx.textAlign = flip ? "right" : "left";
          const xx = flip ? s.x - half - 6 : lx;
          ctx.fillStyle = rgba(this.lab, 0.9 * s.a);
          ctx.fillText(`P${pad(p.id)} ${nx} ${ny}`, xx, s.y + (s.f > 0.01 ? 10 : 3));
          ctx.fillStyle = rgba(this.acc, 0.85 * s.a);
          ctx.fillText(`RNG ${d}`, xx, s.y + (s.f > 0.01 ? 22 : 15));
          ctx.textAlign = "left";
        }
      });

      // target reticle
      const iDur = this.introDur();
      const ta = iDur ? clamp(t / 0.4, 0, 1) : 1;
      ctx.strokeStyle = rgba(this.sig, ta);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(tx, ty, 13, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      for (let q = 0; q < 4; q++) {
        const a = t * 0.8 + (q * Math.PI) / 2;
        ctx.moveTo(tx + Math.cos(a) * 18, ty + Math.sin(a) * 18);
        ctx.lineTo(tx + Math.cos(a) * 25, ty + Math.sin(a) * 25);
      }
      ctx.moveTo(tx - 5, ty); ctx.lineTo(tx + 5, ty);
      ctx.moveTo(tx, ty - 5); ctx.lineTo(tx, ty + 5);
      ctx.stroke();
      if (tags) {
        this.chipText(ctx, `TGT ${(tx / w).toFixed(2)}/${(ty / h).toFixed(2)}`, tx + 30, ty - 16, rgba(this.chip, 1), rgba(this.sig, ta));
      }

      // status counter
      if (o.status && tags) {
        const locked = states.filter((s) => s && s.lk >= 1 && s.a > 0.5).length;
        const on = Math.floor(t * 2) % 2 === 0;
        ctx.fillStyle = rgba(on ? this.acc : this.lab, on ? 1 : 0.3);
        ctx.fillRect(16, 15, 6, 6);
        ctx.fillStyle = rgba(this.lab, 0.85);
        ctx.fillText(`TRACKING ${pad(locked)}/${pad(this.points.length)}`, 28, 22);
        ctx.fillStyle = rgba(this.lab, 0.45);
        ctx.fillText(`SIG ${(0.9 + 0.08 * Math.sin(t * 1.7)).toFixed(2)}  T+${t.toFixed(1)}s`, 28, 36);
      }
    }
  }

  window.CircuitFlash = CircuitFlash;
  const init = () => document.querySelectorAll("[data-circuit-flash]").forEach((el) => { if (!el.circuitFlash) new CircuitFlash(el); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
