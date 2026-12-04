/* ============================================================
   Passage Gallery — a tunnel of photos you glide through
   Vanilla JS, no dependencies. CSS 3D transforms.

   Usage:
     <div class="pg" data-passage-gallery>
       <ul class="pg__items">
         <li><img src="a.jpg" alt="…" data-title="Caption" data-tag="LVL 01"></li>
         …
       </ul>
       <div class="pg__content">…optional overlay content…</div>
     </div>

   The <ul> stays in the page as a screen-reader list; the tunnel
   itself is decorative. Options: data-pg-* attributes (kebab-case)
   or `new PassageGallery(el, { … })`.
   API on the element: el.passageGallery.travel(px), .close(), .open(i)
   Events: "passagegallery:focus" (detail: {item, index}),
           "passagegallery:near"  (detail: {item, index})
   ============================================================ */
(() => {
  "use strict";

  const DEFAULTS = {
    colors: ["#F3E600", "#12E2EE"],
    backgroundColor: "#000000",
    lanes: 5,
    gap: 0.1,
    radius: 0.06,
    photoFill: 0.3,
    accentFill: 0.06,
    lineOpacity: 0.12,
    fog: 1,
    speed: 0.6,
    boost: 10,
    blur: 1,
    look: 1,
    fov: 72,
    hover: 1,
    focusOnClick: true,
    captions: true,
    wheel: true,
    interactive: true,
    seed: 0,
    paused: false,
    ariaLabel: "Photo tunnel. Hold to speed up, drag or scroll to travel, click a photo to open it.",
    // extensions
    scrollTrack: "",   // selector of a tall ancestor: page scroll through it drives the journey
    hud: true,         // shows the photo coming up next
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mod = (a, n) => ((a % n) + n) % n;
  const reducedMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const rng32 = (a) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  function readData(el) {
    const out = {};
    for (const key of Object.keys(DEFAULTS)) {
      const v = el.dataset["pg" + key[0].toUpperCase() + key.slice(1)];
      if (v === undefined) continue;
      const def = DEFAULTS[key];
      if (Array.isArray(def)) out[key] = v.split(",").map((s) => s.trim());
      else if (typeof def === "number") out[key] = parseFloat(v);
      else if (typeof def === "boolean") out[key] = v !== "false";
      else out[key] = v;
    }
    return out;
  }

  class PassageGallery {
    constructor(root, opts = {}) {
      this.root = root;
      this.o = { ...DEFAULTS, ...readData(root), ...opts };
      this.reduced = reducedMQ.matches;
      const o = this.o;

      // items: from opts, or from the <img>s inside .pg__items
      const list = root.querySelector(".pg__items");
      this.items = o.items || [...(list ? list.querySelectorAll("img") : [])].map((img) => ({
        src: img.getAttribute("src"),
        alt: img.alt,
        title: img.dataset.title || "",
        tag: img.dataset.tag || "",
      }));
      if (list) list.classList.add("pg__sr");

      root.classList.add("pg");
      root.style.setProperty("--pg-bg", o.backgroundColor);
      root.style.setProperty("--pg-c1", o.colors[0]);
      root.style.setProperty("--pg-c2", o.colors[1] || o.colors[0]);
      root.style.setProperty("--pg-line", `rgba(244,240,220,${o.lineOpacity})`);
      root.style.setProperty("--pg-hover", o.hover);

      this.stage = document.createElement("div");
      this.stage.className = "pg__stage";
      this.stage.setAttribute("role", "img");
      this.stage.setAttribute("aria-label", o.ariaLabel);
      this.world = document.createElement("div");
      this.world.className = "pg__world";
      this.stage.appendChild(this.world);
      root.prepend(this.stage);

      if (o.hud) {
        this.hudEl = document.createElement("div");
        this.hudEl.className = "pg__hud";
        this.hudEl.setAttribute("aria-hidden", "true");
        this.hudEl.innerHTML = '<span class="pg__hud-n"></span><span class="pg__hud-t"></span>';
        root.appendChild(this.hudEl);
      }

      this.T = 0;          // distance travelled by cruise/drag/wheel
      this.scrollT = 0;    // distance from page scroll
      this.v = 0;
      this.boosting = false;
      this.look = { x: 0, y: 0, tx: 0, ty: 0 };
      this.focused = -1;
      this.nearI = -1;
      this.visible = false;
      this.frame = this.frame.bind(this);

      this.build();
      this.bind();
      root.passageGallery = {
        travel: (px) => { this.T += px; this.kick(); },
        close: () => this.close(),
        open: (i) => this.open(i),
      };
      this.render(0);
    }

    /* ---------- layout ---------- */
    build() {
      const o = this.o;
      const r = this.root.getBoundingClientRect();
      const W = (this.W = Math.max(200, r.width));
      const H = (this.H = Math.max(200, r.height));
      this.p = H / 2 / Math.tan(((clamp(o.fov, 30, 120) / 2) * Math.PI) / 180);
      this.stage.style.perspective = this.p + "px";
      this.world.style.transformOrigin = `0 0 ${this.p}px`;

      const lanes = clamp(Math.round(o.lanes), 3, 9);
      const cell = (this.cell = clamp(Math.max(W, H) / lanes, 150, 340));
      const P = clamp(Math.round(0.9 / Math.max(0.05, o.photoFill)), 2, 8); // cells per photo slot
      const n = Math.max(1, this.items.length);
      const cellsTotal = n * P;
      this.D = cellsTotal * cell;
      this.fogDepth = cell * 9 * clamp(o.fog, 0.3, 3);
      this.lead = cell * 1.2; // first photo starts this far ahead

      const rand = rng32((o.seed | 0) * 7919 + 3);
      const g = clamp(o.gap, 0, 0.4);
      const walls = {
        left: { span: H, lane: H / lanes, rot: "rotateY(90deg)", pos: (c) => [-W / 2, -H / 2 + c, 0] },
        right: { span: H, lane: H / lanes, rot: "rotateY(-90deg)", pos: (c) => [W / 2, -H / 2 + c, 0] },
        floor: { span: W, lane: W / lanes, rot: "rotateX(90deg)", pos: (c) => [-W / 2 + c, H / 2, 0] },
        ceil: { span: W, lane: W / lanes, rot: "rotateX(-90deg)", pos: (c) => [-W / 2 + c, -H / 2, 0] },
      };
      this.walls = walls;

      this.world.textContent = "";
      this.tiles = [];
      const occupied = new Set();
      const key = (w, l, c) => `${w}|${l}|${mod(c, cellsTotal)}`;

      // photos: one per slot, alternating side walls, 2 cells deep × 3 lanes tall
      const spanL = Math.min(3, lanes - 1);
      this.items.forEach((it, i) => {
        const wall = i % 2 === 0 ? "left" : "right";
        const w = walls[wall];
        const startCell = i * P;
        const lane0 = Math.floor(rand() * (lanes - spanL + 1));
        for (let c = 0; c < 2; c++) for (let l = 0; l < spanL; l++) occupied.add(key(wall, lane0 + l, startCell + c));
        const a = cell * 2 * (1 - g / 2), b = w.lane * spanL * (1 - g / 2);
        const el = document.createElement("div");
        el.className = "pg__tile pg__tile--photo";
        el.style.width = a + "px";
        el.style.height = b + "px";
        el.style.margin = `${-b / 2}px 0 0 ${-a / 2}px`;
        const face = document.createElement("figure");
        face.className = "pg__face";
        face.style.borderRadius = o.radius * Math.min(a, b) + "px";
        face.dataset.index = i;
        const img = document.createElement("img");
        img.src = it.src;
        img.alt = "";
        img.decoding = "async";
        img.draggable = false;
        face.appendChild(img);
        if (o.captions && (it.title || it.tag)) {
          const cap = document.createElement("figcaption");
          cap.style.fontSize = clamp(b * 0.03, 10, 16) + "px";
          if (it.tag) { const t = document.createElement("b"); t.textContent = it.tag; cap.appendChild(t); }
          if (it.title) { const t = document.createElement("span"); t.textContent = it.title; cap.appendChild(t); }
          face.appendChild(cap);
        }
        el.appendChild(face);
        this.world.appendChild(el);
        const [x, y] = w.pos((lane0 + spanL / 2) * w.lane);
        this.tiles.push({ el, x, y, rot: w.rot, dist0: this.lead + (startCell + 1) * cell, len: 2 * cell, photo: i });
      });

      // accent tiles
      if (o.accentFill > 0) {
        for (const name of Object.keys(walls)) {
          const w = walls[name];
          for (let c = 0; c < cellsTotal; c++) {
            for (let l = 0; l < lanes; l++) {
              if (rand() > o.accentFill || occupied.has(key(name, l, c))) continue;
              const a = cell * (1 - g), b = w.lane * (1 - g);
              const el = document.createElement("div");
              el.className = "pg__tile pg__tile--accent";
              el.style.width = a + "px";
              el.style.height = b + "px";
              el.style.margin = `${-b / 2}px 0 0 ${-a / 2}px`;
              el.style.borderRadius = o.radius * Math.min(a, b) + "px";
              el.style.setProperty("--a", Math.round(rand() * 360) + "deg");
              el.style.opacity = 0;
              el.dataset.k = (0.35 + rand() * 0.45).toFixed(2);
              this.world.appendChild(el);
              const [x, y] = w.pos((l + 0.5) * w.lane);
              this.tiles.push({ el, x, y, rot: w.rot, dist0: this.lead + (c + 0.5) * cell, len: cell, k: +el.dataset.k });
            }
          }
        }
      }

      // hairline grid on each wall
      this.planes = Object.entries(walls).map(([name, w]) => {
        const el = document.createElement("div");
        el.className = `pg__plane pg__plane--${name}`;
        const L = this.fogDepth + cell * 2;
        const side = name === "left" || name === "right";
        // local x runs along depth for side walls, local y for floor/ceiling
        el.style.width = (side ? L : w.span) + "px";
        el.style.height = (side ? w.span : L) + "px";
        el.style.margin = `${-(side ? w.span : L) / 2}px 0 0 ${-(side ? L : w.span) / 2}px`;
        el.style.backgroundSize = side ? `${cell}px ${w.lane}px` : `${w.lane}px ${cell}px`;
        const [x, y] = w.pos(w.span / 2);
        this.world.appendChild(el);
        return { el, name, x, y, rot: w.rot, L, side };
      });
    }

    /* ---------- input ---------- */
    bind() {
      const o = this.o, root = this.root;
      let down = null;

      root.addEventListener("pointerdown", (e) => {
        if (!o.interactive || e.button > 0) return;
        if (this.focused >= 0) return;
        down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, id: e.pointerId, type: e.pointerType };
        clearTimeout(this.holdT);
        if (e.pointerType !== "touch") this.holdT = setTimeout(() => { if (down && !down.moved) { this.boosting = true; this.kick(); } }, 160);
      });
      root.addEventListener("pointermove", (e) => {
        if (!o.interactive) return;
        const r = root.getBoundingClientRect();
        if (e.pointerType !== "touch") {
          this.look.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
          this.look.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
          this.kick();
        }
        if (!down) return;
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > 6) {
          down.moved = true;
          if (!(down.type === "touch" && Math.abs(dy) > Math.abs(dx))) {
            this.dragging = true;
            this.boosting = false;
            try { root.setPointerCapture(down.id); } catch (_) {}
          }
        }
        if (this.dragging) {
          // mouse: vertical drag, touch: sideways drag
          const d = down.type === "touch" ? -(e.clientX - (down.lx ?? down.x)) : (e.clientY - (down.ly ?? down.y));
          this.T += d * 2.4;
          down.lx = e.clientX;
          down.ly = e.clientY;
          this.kick();
        }
      });
      const up = (e) => {
        clearTimeout(this.holdT);
        const wasBoost = this.boosting;
        this.boosting = false;
        if (down && !down.moved && !wasBoost && o.focusOnClick && e.type === "pointerup") {
          const face = this.pick(e.clientX, e.clientY);
          if (face) this.open(+face.dataset.index, face);
        }
        down = null;
        this.dragging = false;
      };
      root.addEventListener("pointerup", up);
      root.addEventListener("pointercancel", up);
      root.addEventListener("pointerleave", () => { this.look.tx = this.look.ty = 0; });

      if (o.wheel) {
        root.addEventListener("wheel", (e) => {
          if (!o.interactive) return;
          e.preventDefault();
          if (this.focused >= 0) this.close();
          this.T += e.deltaY * 1.4;
          this.kick();
        }, { passive: false });
      }

      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.focused >= 0) this.close(); });

      // page scroll through a tall ancestor drives the journey
      if (o.scrollTrack) {
        this.track = root.closest(o.scrollTrack) || document.querySelector(o.scrollTrack);
        if (this.track) {
          const onScroll = () => {
            const r = this.track.getBoundingClientRect();
            const span = Math.max(1, r.height - innerHeight);
            const prog = clamp(-r.top / span, 0, 1);
            const next = prog * this.D * ((this.items.length - 0.4) / this.items.length);
            if (this.focused >= 0 && Math.abs(next - this.scrollT) > 40) this.close();
            this.scrollT = next;
            this.root.style.setProperty("--pg-progress", prog.toFixed(4));
            this.kick();
          };
          addEventListener("scroll", onScroll, { passive: true });
          onScroll();
        }
      }

      let pend = 0;
      new ResizeObserver(() => {
        cancelAnimationFrame(pend);
        pend = requestAnimationFrame(() => {
          const r = root.getBoundingClientRect();
          if (Math.abs(r.width - this.W) < 2 && Math.abs(r.height - this.H) < 2) return;
          this.close(true);
          this.build();
          this.render(0);
        });
      }).observe(root);

      new IntersectionObserver((en) => {
        this.visible = en[0].isIntersecting;
        if (this.visible) this.kick();
      }).observe(root);
    }

    pick(x, y) {
      const el = document.elementFromPoint(x, y);
      const face = el && el.closest(".pg__tile--photo .pg__face");
      return face && this.root.contains(face) ? face : null;
    }

    /* ---------- focus view ---------- */
    open(i, face) {
      const it = this.items[i];
      if (!it) return;
      this.close(true);
      this.focused = i;
      const wrap = document.createElement("div");
      wrap.className = "pg__focus";
      wrap.innerHTML = '<figure class="pg__focus-fig"><img alt=""><figcaption></figcaption></figure>';
      const img = wrap.querySelector("img");
      img.src = it.src;
      img.alt = it.alt;
      const cap = wrap.querySelector("figcaption");
      if (this.o.captions) {
        if (it.tag) { const b = document.createElement("b"); b.textContent = it.tag; cap.appendChild(b); }
        if (it.title) { const s = document.createElement("span"); s.textContent = it.title; cap.appendChild(s); }
      } else cap.remove();
      wrap.addEventListener("click", () => this.close());
      this.root.appendChild(wrap);
      this.focusEl = wrap;

      const fig = wrap.querySelector(".pg__focus-fig");
      if (face && !this.reduced) {
        const a = face.getBoundingClientRect(), b = fig.getBoundingClientRect();
        if (b.width && a.width) {
          fig.style.transition = "none";
          fig.style.transform = `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width}, ${a.height / b.height})`;
          fig.getBoundingClientRect();
          fig.style.transition = "";
          fig.style.transform = "";
        }
      }
      requestAnimationFrame(() => wrap.classList.add("is-open"));
      this.root.classList.add("pg--focused");
      this.root.dispatchEvent(new CustomEvent("passagegallery:focus", { detail: { item: it, index: i } }));
      if (typeof this.o.onFocusChange === "function") this.o.onFocusChange(it, i);
    }

    close(instant) {
      if (this.focused < 0 || !this.focusEl) return;
      const el = this.focusEl;
      this.focusEl = null;
      this.focused = -1;
      this.root.classList.remove("pg--focused");
      if (instant || this.reduced) el.remove();
      else { el.classList.remove("is-open"); setTimeout(() => el.remove(), 320); }
      this.root.dispatchEvent(new CustomEvent("passagegallery:focus", { detail: { item: null, index: -1 } }));
      if (typeof this.o.onFocusChange === "function") this.o.onFocusChange(null, -1);
      this.kick();
    }

    /* ---------- loop ---------- */
    kick() {
      if (this.raf || !this.visible) return;
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    }

    frame(now) {
      this.raf = 0;
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
      this.last = now;
      const o = this.o;
      const cruise = this.reduced || o.paused || this.focused >= 0 ? 0 : o.speed * this.cell * 1.2;
      const target = this.boosting && !this.reduced ? cruise * Math.max(1, o.boost) + (cruise ? 0 : this.cell * 2) : cruise;
      this.v += (target - this.v) * (1 - Math.exp(-dt * (this.boosting ? 3 : 5)));
      this.T += this.v * dt;
      const k = 1 - Math.exp(-dt * 6);
      this.look.x += (this.look.tx - this.look.x) * k;
      this.look.y += (this.look.ty - this.look.y) * k;
      this.render(dt);
      const settling = Math.abs(this.look.tx - this.look.x) > 0.002 || Math.abs(this.look.ty - this.look.y) > 0.002 || Math.abs(target - this.v) > 1;
      if (this.visible && (this.v > 0.5 || settling || this.boosting)) this.raf = requestAnimationFrame(this.frame);
    }

    render() {
      const o = this.o, p = this.p, D = this.D, cell = this.cell;
      const T = this.T + this.scrollT;
      const lookA = this.reduced ? 0 : o.look;
      this.world.style.transform = `rotateY(${(-this.look.x * 9 * lookA).toFixed(3)}deg) rotateX(${(this.look.y * 6 * lookA).toFixed(3)}deg)`;

      // motion blur grows with speed
      const base = o.speed * cell * 1.2 || 1;
      const blur = this.reduced ? 0 : clamp((this.v / base - 1.5) / 8, 0, 1) * 2 * o.blur;
      this.stage.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "";

      const fogD = this.fogDepth;
      let near = -1, nearU = Infinity;
      for (const t of this.tiles) {
        let u = mod(t.dist0 - T, D);
        if (u > D - t.len) u -= D; // just passed the camera
        const visible = u > -t.len * 0.6 && u < fogD;
        if (!visible) {
          if (!t.hidden) { t.el.style.visibility = "hidden"; t.hidden = true; }
          continue;
        }
        if (t.hidden) { t.el.style.visibility = ""; t.hidden = false; }
        const z = p - u;
        t.el.style.transform = `translate3d(${t.x}px, ${t.y}px, ${z.toFixed(1)}px) ${t.rot}`;
        const far = clamp((fogD - u) / (fogD * 0.5), 0, 1);
        t.el.style.opacity = ((t.k || 1) * far).toFixed(3);
        if (t.photo !== undefined && u > cell * 0.2 && u < nearU) { nearU = u; near = t.photo; }
      }

      for (const pl of this.planes) {
        // planes run from just behind the camera into the fog
        const z = p + cell - pl.L / 2;
        pl.el.style.transform = `translate3d(${pl.x}px, ${pl.y}px, ${z.toFixed(1)}px) ${pl.rot}`;
        const off = mod(T, cell);
        if (pl.name === "left") pl.el.style.backgroundPosition = `${-off}px 0`;
        else if (pl.name === "right") pl.el.style.backgroundPosition = `${off}px 0`;
        else if (pl.name === "floor") pl.el.style.backgroundPosition = `0 ${off}px`;
        else pl.el.style.backgroundPosition = `0 ${-off}px`;
      }

      this.root.style.setProperty("--pg-t", mod(T, D) / D);
      if (near !== this.nearI && near >= 0) {
        this.nearI = near;
        const it = this.items[near];
        if (this.hudEl) {
          this.hudEl.firstChild.textContent = `${String(near + 1).padStart(2, "0")} / ${String(this.items.length).padStart(2, "0")}${it.tag ? " · " + it.tag : ""}`;
          this.hudEl.lastChild.textContent = it.title;
        }
        this.root.dispatchEvent(new CustomEvent("passagegallery:near", { detail: { item: it, index: near } }));
      }
    }
  }

  window.PassageGallery = PassageGallery;
  const init = () => document.querySelectorAll("[data-passage-gallery]").forEach((el) => { if (!el.passageGallery) new PassageGallery(el); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
