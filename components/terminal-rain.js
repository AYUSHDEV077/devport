/* ============================================================
   Terminal Rain — layered columns of glowing glyphs
   Vanilla JS, no dependencies. Canvas 2D.

   Usage:
     <div class="tr" data-terminal-rain data-tr-colors="#F3E600,#F4F0DC">
       <div class="tr__content">…optional content…</div>
     </div>

   Every option can be set as a data-tr-* attribute (kebab-case)
   or passed to `new TerminalRain(el, { … })`.
   API on the element: el.terminalRain.burst(fx, fy), .pause(), .play(), .destroy()
   ============================================================ */
(() => {
  "use strict";

  const KATAKANA = Array.from({ length: 56 }, (_, i) => String.fromCharCode(0xff66 + i)).join("");
  const DEFAULTS = {
    colors: ["#F3E600", "#F4F0DC"],  // trail, leading glyph
    backgroundColor: "#000000",      // "transparent" to skip the fill
    mode: "auto",                    // glow | ink | auto (from background brightness)
    glyphs: KATAKANA + "0123456789ABCDEF",
    fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace',
    glyphSize: 18,
    spacing: 1,
    density: 0.45,
    trail: 16,
    speed: 1,
    variance: 0.5,
    angle: 0,
    shuffle: 0.35,
    mirror: false,
    depth: 0.6,
    glow: 0.22,
    intensity: 1,
    interactive: true,
    bulletTime: true,
    slowRadius: 170,
    slowStrength: 0.6,
    clickBurst: true,
    burstSize: 1,
    paused: false,
    quality: 1,
    listen: "self",                  // self | parent — which element receives pointer input
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");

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

  function readData(el) {
    const out = {};
    for (const key of Object.keys(DEFAULTS)) {
      const v = el.dataset["tr" + key[0].toUpperCase() + key.slice(1)];
      if (v === undefined) continue;
      const def = DEFAULTS[key];
      if (Array.isArray(def)) out[key] = v.split(",").map((s) => s.trim());
      else if (typeof def === "number") out[key] = parseFloat(v);
      else if (typeof def === "boolean") out[key] = v !== "false";
      else out[key] = v;
    }
    return out;
  }

  class TerminalRain {
    constructor(root, opts = {}) {
      this.root = root;
      this.o = { ...DEFAULTS, ...readData(root), ...opts };
      this.reduced = reducedMQ.matches;
      this.glyphs = [...this.o.glyphs];
      this.canvas = document.createElement("canvas");
      this.canvas.className = "tr__canvas";
      this.canvas.setAttribute("aria-hidden", "true");
      root.prepend(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      this.pointer = { x: 0, y: 0, in: false };
      this.running = false;
      this.visible = false;
      this.frame = this.frame.bind(this);

      const o = this.o;
      this.trail = toRGB(o.colors[0]) || [243, 230, 0];
      this.lead = toRGB(o.colors[1] || o.colors[0]) || this.trail;
      this.bg = toRGB(o.backgroundColor);
      this.ink = o.mode === "ink" || (o.mode === "auto" && !!this.bg && lum(this.bg) > 0.55);

      this.build();
      this.bind();
      root.terminalRain = {
        burst: (fx, fy) => this.burst(fx, fy),
        pause: () => { this.o.paused = true; },
        play: () => { this.o.paused = false; if (this.visible) this.start(); },
        destroy: () => this.destroy(),
      };
      if (this.reduced) this.still();
    }

    glyph() { return this.glyphs[(Math.random() * this.glyphs.length) | 0]; }

    build() {
      const o = this.o;
      const r = this.root.getBoundingClientRect();
      this.w = Math.max(1, r.width);
      this.h = Math.max(1, r.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2) * clamp(o.quality, 0.25, 1);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      // the rain is laid out in a rotated frame big enough to cover the box
      const a = (o.angle * Math.PI) / 180;
      this.rot = a;
      this.W = Math.abs(this.w * Math.cos(a)) + Math.abs(this.h * Math.sin(a));
      this.H = Math.abs(this.w * Math.sin(a)) + Math.abs(this.h * Math.cos(a));
      this.layers = [
        this.makeLayer(o.glyphSize * 0.62, 0.5, o.depth * 0.5, true),
        this.makeLayer(o.glyphSize, 1, 1, false),
      ];
    }

    makeLayer(size, speedMul, alpha, back) {
      const o = this.o;
      const colW = size * 0.68 * clamp(o.spacing, 0.6, 3);
      const cols = Math.ceil(this.W / colW);
      const rows = Math.ceil(this.H / size) + 1;
      const L = {
        size, speedMul, alpha, back, colW, cols, rows,
        grid: Array.from({ length: cols }, () => Array.from({ length: rows }, () => this.glyph())),
        streams: [],
        font: `${back ? 500 : 600} ${size}px ${o.fontFamily}`,
      };
      const n = Math.round(cols * clamp(o.density, 0, 1) * (back ? 1.2 : 1));
      for (let i = 0; i < n; i++) L.streams.push(this.stream(L, (Math.random() * cols) | 0, Math.random() * (rows + o.trail) - o.trail * 0.5));
      return L;
    }

    stream(L, col, y, delay = 0) {
      const o = this.o;
      const v = (7 + 8 * (1 - o.variance) + Math.random() * 16 * o.variance) * L.speedMul;
      return { col, y, v, len: Math.max(3, Math.round(o.trail * (0.6 + Math.random() * 0.8))), delay };
    }

    toLocal(x, y) {
      // pointer (box px) → rotated rain frame
      const cx = this.w / 2, cy = this.h / 2, c = Math.cos(-this.rot), s = Math.sin(-this.rot);
      const dx = x - cx, dy = y - cy;
      return { x: dx * c - dy * s + this.W / 2, y: dx * s + dy * c + this.H / 2 };
    }

    bind() {
      const target = this.o.listen === "parent" && this.root.parentElement ? this.root.parentElement : this.root;
      this.target = target;
      this.onMove = (e) => {
        if (!this.o.interactive || e.pointerType === "touch") return;
        const r = this.canvas.getBoundingClientRect();
        this.pointer = { ...this.toLocal(e.clientX - r.left, e.clientY - r.top), in: true };
      };
      this.onLeave = () => (this.pointer.in = false);
      this.onClick = (e) => {
        if (!this.o.interactive || !this.o.clickBurst || e.target.closest("a,button,select,textarea,summary")) return;
        const r = this.canvas.getBoundingClientRect();
        this.burst((e.clientX - r.left) / this.w, (e.clientY - r.top) / this.h);
      };
      target.addEventListener("pointermove", this.onMove);
      target.addEventListener("pointerleave", this.onLeave);
      target.addEventListener("click", this.onClick);

      let pend = 0;
      this.ro = new ResizeObserver(() => {
        cancelAnimationFrame(pend);
        pend = requestAnimationFrame(() => {
          const r = this.root.getBoundingClientRect();
          if (Math.abs(r.width - this.w) < 1 && Math.abs(r.height - this.h) < 1) return;
          this.build();
          if (!this.running) this.still();
        });
      });
      this.ro.observe(this.root);
      this.io = new IntersectionObserver((en) => {
        this.visible = en[0].isIntersecting;
        this.visible ? this.start() : this.stop();
      });
      this.io.observe(this.root);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!this.running) this.still(); });
    }

    start() {
      if (this.running || this.reduced) return;
      this.running = true;
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    }
    stop() { this.running = false; cancelAnimationFrame(this.raf); }
    destroy() {
      this.stop();
      this.ro.disconnect();
      this.io.disconnect();
      this.target.removeEventListener("pointermove", this.onMove);
      this.target.removeEventListener("pointerleave", this.onLeave);
      this.target.removeEventListener("click", this.onClick);
      this.canvas.remove();
      delete this.root.terminalRain;
    }

    burst(fx, fy) {
      if (this.reduced) return;
      const p = this.toLocal(clamp(fx, 0, 1) * this.w, clamp(fy, 0, 1) * this.h);
      const L = this.layers[1];
      const c0 = Math.floor(p.x / L.colW), r0 = p.y / L.size;
      const span = Math.round(6 * clamp(this.o.burstSize, 0, 3));
      for (let dc = -span; dc <= span; dc++) {
        const c = c0 + dc;
        if (c < 0 || c >= L.cols) continue;
        const s = this.stream(L, c, r0 - Math.abs(dc) * 0.4, Math.abs(dc) * 0.045);
        s.v *= 1.4;
        L.streams.push(s);
      }
    }

    frame(now) {
      if (!this.running) return;
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
      this.last = now;
      if (this.o.paused) { this.draw(); this.running = false; return; }
      this.step(dt);
      this.draw();
      this.raf = requestAnimationFrame(this.frame);
    }

    slow(L, s) {
      const o = this.o;
      if (!o.interactive || !o.bulletTime || !this.pointer.in) return 1;
      const dx = (s.col + 0.5) * L.colW - this.pointer.x, dy = s.y * L.size - this.pointer.y;
      const d = Math.hypot(dx, dy);
      if (d > o.slowRadius) return 1;
      const k = 1 - d / o.slowRadius;
      return 1 - clamp(o.slowStrength, 0, 1) * 0.92 * k * k * (3 - 2 * k);
    }

    step(dt) {
      const o = this.o;
      const sp = dt * o.speed;
      this.layers.forEach((L) => {
        // trail glyphs keep mutating
        const flips = Math.round(L.cols * L.rows * clamp(o.shuffle, 0, 1) * 0.9 * sp);
        for (let i = 0; i < flips; i++) L.grid[(Math.random() * L.cols) | 0][(Math.random() * L.rows) | 0] = this.glyph();
        const target = Math.round(L.cols * clamp(o.density, 0, 1) * (L.back ? 1.2 : 1));
        L.streams = L.streams.filter((s) => {
          if (s.delay > 0) { s.delay -= dt; return true; }
          const f = this.slow(L, s);
          s.f = f;
          s.y += s.v * sp * f;
          return s.y - s.len < L.rows;
        });
        while (L.streams.length < target) L.streams.push(this.stream(L, (Math.random() * L.cols) | 0, -Math.random() * 6));
      });
    }

    still() {
      if (this.reduced) this.step(0);
      this.draw();
    }

    draw() {
      const { ctx, w, h, dpr, o } = this;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.shadowBlur = 0;
      if (this.bg) { ctx.fillStyle = rgba(this.bg, 1); ctx.fillRect(0, 0, w, h); }
      else ctx.clearRect(0, 0, w, h);

      ctx.translate(w / 2, h / 2);
      ctx.rotate(this.rot);
      ctx.translate(-this.W / 2, -this.H / 2);
      const base = ctx.getTransform();
      ctx.globalCompositeOperation = this.ink ? "source-over" : "lighter";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const I = clamp(o.intensity, 0, 3);

      this.layers.forEach((L) => {
        ctx.font = L.font;
        L.streams.forEach((s) => {
          if (s.delay > 0) return;
          const x = (s.col + 0.5) * L.colW;
          const head = Math.floor(s.y);
          // lingering trails where time is slowed
          const len = Math.round(s.len * (s.f && s.f < 1 ? 1 + (1 - s.f) * 0.8 : 1));
          for (let k = len; k >= 0; k--) {
            const r = head - k;
            if (r < 0 || r >= L.rows) continue;
            const isHead = k === 0;
            const fade = 1 - k / (len + 1);
            const a = (isHead ? 1 : 0.85 * fade * fade) * L.alpha * I;
            if (a < 0.02) continue;
            const y = r * L.size;
            ctx.fillStyle = rgba(isHead ? this.lead : this.trail, a);
            if (isHead && !L.back && o.glow > 0 && !this.ink) {
              ctx.shadowColor = rgba(this.trail, 0.9);
              ctx.shadowBlur = L.size * 1.6 * clamp(o.glow, 0, 3);
            }
            const ch = L.grid[s.col][r];
            if (o.mirror) {
              ctx.setTransform(base);
              ctx.translate(x, y);
              ctx.scale(-1, 1);
              ctx.fillText(ch, 0, 0);
              ctx.setTransform(base);
            } else ctx.fillText(ch, x, y);
            if (ctx.shadowBlur) ctx.shadowBlur = 0;
          }
        });
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
    }
  }

  window.TerminalRain = TerminalRain;
  const init = () => document.querySelectorAll("[data-terminal-rain]").forEach((el) => { if (!el.terminalRain) new TerminalRain(el); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
