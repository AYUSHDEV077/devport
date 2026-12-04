/* ============================================================
   Neon Reveal — a neon tube lights up and pours light over the
   content beneath it, revealing it.
   Vanilla JS, no dependencies. Canvas 2D + CSS masks.

   Usage:
     <div class="nr" data-neon-reveal data-nr-trigger="inView">
       …your content…
     </div>

   Every option can be set as a data-nr-* attribute (kebab-case)
   or passed to `new NeonReveal(el, { … })`.
   Events: "neonreveal:start", "neonreveal:complete" on the element.
   API on the element: el.neonReveal.replay(), .pause(), .play()
   Without JS the content simply shows, unlit.
   ============================================================ */
(() => {
  "use strict";

  const DEFAULTS = {
    colors: ["#F3E600", "#FF2E44"], // tube, light
    backgroundColor: "transparent",
    direction: "down",       // down | up | left | right — where the light pours
    expandFrom: "center",    // center | start | end — where ignition starts
    trigger: "mount",        // mount | inView | manual
    revealDelay: 0,          // ms
    revealDuration: 2500,    // ms
    easing: "out",           // out | smooth | gentle | linear
    thickness: 3,            // px
    glow: 1,
    spill: 1,
    reach: 1,
    intensity: 1,
    feather: 0.15,
    inset: 24,               // px from the edge
    length: 0.9,             // tube length, share of the frame
    mirrored: false,
    hum: 1,
    flicker: 1,
    interactive: true,
    intro: true,
    paused: false,
    dpr: 2,
    scrollThreshold: 0.3,
    onStart: null,
    onComplete: null,
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const EASE = {
    linear: (x) => x,
    out: (x) => 1 - Math.pow(1 - x, 3),
    smooth: (x) => x * x * (3 - 2 * x),
    gentle: (x) => 0.5 - Math.cos(Math.PI * x) / 2,
  };
  const SKIP = "a,button,input,textarea,select,label,summary,[role=button]";

  let probe;
  function toRGB(color) {
    probe = probe || document.createElement("canvas").getContext("2d");
    probe.fillStyle = "#000";
    probe.fillStyle = color;
    const s = probe.fillStyle;
    if (s[0] === "#") return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
    const m = s.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : [255, 255, 255];
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
  const noise1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  function readData(el) {
    const out = {};
    for (const key of Object.keys(DEFAULTS)) {
      const v = el.dataset["nr" + key[0].toUpperCase() + key.slice(1)];
      if (v === undefined) continue;
      const def = DEFAULTS[key];
      if (Array.isArray(def)) out[key] = v.split(",").map((s) => s.trim());
      else if (typeof def === "number") out[key] = parseFloat(v);
      else if (typeof def === "boolean") out[key] = v !== "false";
      else out[key] = v;
    }
    return out;
  }

  class NeonReveal {
    constructor(root, opts = {}) {
      this.root = root;
      this.o = { ...DEFAULTS, ...readData(root), ...opts };
      this.reduced = reducedMQ.matches;
      const o = this.o;

      root.classList.add("nr");
      if (o.backgroundColor !== "transparent") root.style.backgroundColor = o.backgroundColor;
      this.content = root.querySelector(":scope > .nr__content");
      if (!this.content) {
        this.content = document.createElement("div");
        this.content.className = "nr__content";
        while (root.firstChild) this.content.appendChild(root.firstChild);
        root.appendChild(this.content);
      }
      this.canvas = document.createElement("canvas");
      this.canvas.className = "nr__canvas";
      this.canvas.setAttribute("aria-hidden", "true");
      root.appendChild(this.canvas);
      this.ctx = this.canvas.getContext("2d");

      this.tube = toRGB(o.colors[0]);
      this.light = toRGB(o.colors[1] || o.colors[0]);
      this.vertical = o.direction === "down" || o.direction === "up"; // tube runs horizontally
      this.state = "idle"; // idle → wait → run → lit
      this.e = 0;
      this.hT = 0;
      this.visible = false;
      this.frame = this.frame.bind(this);

      this.resize();
      this.bind();

      root.neonReveal = {
        replay: () => this.replay(),
        pause: () => { this.o.paused = true; },
        play: () => { this.o.paused = false; this.kick(); },
      };

      if (this.reduced || !o.intro) this.finish(true);
      else {
        this.apply(0, 0, 0);
        this.draw();
        if (o.trigger === "mount") this.begin();
      }
    }

    resize() {
      const r = this.root.getBoundingClientRect();
      this.w = Math.max(1, r.width);
      this.h = Math.max(1, r.height);
      this.dprV = Math.min(window.devicePixelRatio || 1, this.o.dpr);
      this.canvas.width = Math.round(this.w * this.dprV);
      this.canvas.height = Math.round(this.h * this.dprV);
    }

    bind() {
      const o = this.o;
      this.ro = new ResizeObserver(() => { this.resize(); this.draw(); });
      this.ro.observe(this.root);
      this.io = new IntersectionObserver((en) => {
        const e = en[0];
        this.visible = e.isIntersecting;
        if (o.trigger === "inView" && this.state === "idle" && e.intersectionRatio >= o.scrollThreshold) this.begin();
        if (this.visible) this.kick();
      }, { threshold: [0, o.scrollThreshold, 1] });
      this.io.observe(this.root);
      if (o.interactive) {
        this.root.addEventListener("click", (e) => {
          if (e.target.closest(SKIP) || this.reduced) return;
          if (this.state === "wait" || this.state === "cut") return;
          this.cut();
        });
      }
    }

    begin() {
      if (this.reduced) return this.finish(true);
      this.state = "wait";
      this.e = -this.o.revealDelay;
      this.started = false;
      this.kick();
    }

    cut() {
      // light drops out, then re-ignites
      this.state = "cut";
      this.apply(0, 0, 0);
      this.draw(0);
      clearTimeout(this.cutT);
      this.cutT = setTimeout(() => { this.state = "wait"; this.e = 0; this.started = false; this.kick(); }, 220);
    }

    replay() {
      if (this.reduced) return;
      this.cut();
    }

    finish(still) {
      this.state = "lit";
      this.content.style.webkitMaskImage = this.content.style.maskImage = "none";
      this.p1 = 1;
      this.p2 = 1;
      this.draw(1);
      if (!still) {
        this.root.dispatchEvent(new CustomEvent("neonreveal:complete"));
        if (typeof this.o.onComplete === "function") this.o.onComplete();
      }
    }

    kick() {
      if (this.raf || this.reduced) return;
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    }

    frame(now) {
      this.raf = 0;
      const dt = this.last ? Math.min(50, now - this.last) : 16;
      this.last = now;
      const o = this.o;
      if (o.paused) return;

      if (this.state === "wait" || this.state === "run") {
        this.e += dt;
        if (this.e >= 0) {
          if (!this.started) {
            this.started = true;
            this.state = "run";
            this.root.dispatchEvent(new CustomEvent("neonreveal:start"));
            if (typeof o.onStart === "function") o.onStart();
          }
          const D = Math.max(200, o.revealDuration);
          const ease = EASE[o.easing] || EASE.out;
          const p1 = ease(clamp(this.e / (D * 0.35), 0, 1));
          const p2 = ease(clamp((this.e - D * 0.2) / (D * 0.8), 0, 1));
          // ignition stutter
          let b = 1;
          if (o.flicker > 0 && this.e < D * 0.4) {
            const step = Math.floor(this.e / 55);
            b = noise1(step) < 0.38 * o.flicker ? 0.12 : 0.75 + 0.25 * noise1(step + 9);
          }
          this.p1 = p1;
          this.p2 = p2;
          this.apply(p1, p2, b);
          this.draw(b);
          if (this.e >= D) return this.finish(false), this.kick();
        }
        this.raf = requestAnimationFrame(this.frame);
        return;
      }

      if (this.state === "lit" && this.visible && o.hum > 0) {
        this.hT += dt / 1000;
        const b = 1 - 0.14 * o.hum * (0.5 + 0.5 * Math.sin(this.hT * 2.1)) - 0.03 * o.hum * noise1(Math.floor(this.hT * 20));
        this.draw(b);
        this.raf = requestAnimationFrame(this.frame);
      }
    }

    /* tube extent along its own axis, as 0–100 % of the frame */
    span(p1) {
      const L = clamp(this.o.length, 0, 1) * 100;
      const lo = (100 - L) / 2, hi = (100 + L) / 2;
      switch (this.o.expandFrom) {
        case "start": return [lo, lo + L * p1];
        case "end": return [hi - L * p1, hi];
        default: return [50 - (L / 2) * p1, 50 + (L / 2) * p1];
      }
    }

    apply(p1, p2, b) {
      const o = this.o;
      const F = clamp(o.feather, 0, 1) * 100;
      const [s, e] = this.span(p1);
      // light spreads beyond the tube's ends as it pours
      const A = s + (-F - s) * p2, B = e + (100 + F - e) * p2;
      const acrossDir = { down: "to bottom", up: "to top", right: "to right", left: "to left" }[o.direction] || "to bottom";
      const alongDir = this.vertical ? "to right" : "to bottom";
      let across;
      if (o.mirrored) {
        const Y = p2 * (clamp(o.reach, 0, 1) * 50 + F);
        across = `linear-gradient(${acrossDir}, #000 0%, #000 ${Y - F}%, transparent ${Y}%, transparent ${100 - Y}%, #000 ${100 - Y + F}%, #000 100%)`;
      } else {
        const Y = p2 * (clamp(o.reach, 0, 1) * 100 + F);
        across = `linear-gradient(${acrossDir}, #000 0%, #000 ${Y - F}%, transparent ${Y}%)`;
      }
      const along = `linear-gradient(${alongDir}, transparent ${A - F}%, #000 ${A}%, #000 ${B}%, transparent ${B + F}%)`;
      const m = p2 <= 0 ? "linear-gradient(transparent, transparent)" : `${across}, ${along}`;
      const st = this.content.style;
      st.webkitMaskImage = m;
      st.maskImage = m;
      st.webkitMaskComposite = "source-in";
      st.maskComposite = "intersect";
    }

    draw(b = 0) {
      const { ctx, w, h, o } = this;
      const dpr = this.dprV;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const p1 = this.p1 || 0, p2 = this.p2 || 0;
      const edges = o.mirrored ? [0, 1] : [0];
      const lit = this.state === "run" || this.state === "lit";
      const I = clamp(o.intensity, 0, 3);

      edges.forEach((side) => {
        // map "down" geometry onto the actual edge
        const dir = side ? { down: "up", up: "down", left: "right", right: "left" }[o.direction] : o.direction;
        const horiz = dir === "down" || dir === "up";
        const along = horiz ? w : h, across = horiz ? h : w;
        const pos = dir === "down" || dir === "right" ? o.inset : across - o.inset;
        const sign = dir === "down" || dir === "right" ? 1 : -1;
        const [s0, s1] = lit ? this.span(p1) : this.span(1);
        const a0 = (s0 / 100) * along, a1 = (s1 / 100) * along;
        const P = (u, v) => (horiz ? [u, v] : [v, u]);

        // light cone spilling onto the content
        if (lit && p2 > 0 && o.spill > 0) {
          const reachPx = Math.max(1, across * clamp(o.reach, 0, 1) * (o.mirrored ? 0.5 : 1) * p2 + 40);
          const [gx0, gy0] = P(0, pos), [gx1, gy1] = P(0, pos + sign * reachPx);
          const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
          g.addColorStop(0, rgba(this.light, 0.34 * o.spill * I * b));
          g.addColorStop(0.35, rgba(this.light, 0.12 * o.spill * I * b));
          g.addColorStop(1, rgba(this.light, 0));
          ctx.save();
          // soft ends along the tube axis
          const spread = (a1 - a0) * 0.5 + along * 0.25 * p2;
          const mid = (a0 + a1) / 2;
          const [hx0, hy0] = P(mid - spread, 0), [hx1, hy1] = P(mid + spread, 0);
          const hg = ctx.createLinearGradient(hx0, hy0, hx1, hy1);
          hg.addColorStop(0, "rgba(0,0,0,0)");
          hg.addColorStop(0.25, "rgba(0,0,0,1)");
          hg.addColorStop(0.75, "rgba(0,0,0,1)");
          hg.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g;
          const [rx, ry] = P(mid - spread, sign > 0 ? pos : pos - reachPx);
          const [rw, rh] = P(spread * 2, reachPx);
          ctx.fillRect(rx, ry, rw, rh);
          ctx.globalCompositeOperation = "destination-in";
          ctx.fillStyle = hg;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.restore();
        }

        // the glass tube (always faintly visible), then the lit gas
        const line = (width, style, blur) => {
          ctx.beginPath();
          const [x0, y0] = P(a0, pos), [x1, y1] = P(a1, pos);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineWidth = width;
          ctx.lineCap = "round";
          ctx.strokeStyle = style;
          ctx.shadowBlur = blur;
          ctx.shadowColor = blur ? rgba(this.tube, 0.9 * b) : "transparent";
          ctx.stroke();
          ctx.shadowBlur = 0;
        };
        if (!lit || b < 0.2) {
          const [f0, f1] = this.span(1);
          const fa = (f0 / 100) * along, fb = (f1 / 100) * along;
          ctx.beginPath();
          const [x0, y0] = P(fa, pos), [x1, y1] = P(fb, pos);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineWidth = o.thickness;
          ctx.lineCap = "round";
          ctx.strokeStyle = "rgba(244,240,220,0.12)";
          ctx.stroke();
        }
        if (lit && p1 > 0 && b > 0.05) {
          const T = o.thickness, G = clamp(o.glow, 0, 3);
          if (G > 0) {
            line(T * 9, rgba(this.tube, 0.07 * G * b * I), 0);
            line(T * 3.5, rgba(this.tube, 0.28 * G * b * I), 22 * G);
          }
          line(T, rgba(this.tube, b), 0);
          line(Math.max(1, T * 0.4), `rgba(255,255,240,${(0.75 * b).toFixed(3)})`, 0);
        }
      });
    }
  }

  window.NeonReveal = NeonReveal;
  const init = () => document.querySelectorAll("[data-neon-reveal]").forEach((el) => { if (!el.neonReveal) new NeonReveal(el); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
