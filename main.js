/* Ayush Kumar — portfolio. Vanilla JS, no dependencies. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ------------------------------------------------------------
     1. Boot sequence
     ------------------------------------------------------------ */
  const body = document.body;
  let bootDone = false;
  const bootListeners = [];
  const onBooted = (fn) => (bootDone ? fn() : bootListeners.push(fn));

  function finishBoot() {
    if (bootDone) return;
    bootDone = true;
    body.classList.add("is-booted");
    body.classList.remove("is-booting");
    try { sessionStorage.setItem("ak-booted", "1"); } catch (_) {}
    bootListeners.forEach((fn) => fn());
  }

  (function boot() {
    let seen = false;
    try { seen = sessionStorage.getItem("ak-booted") === "1"; } catch (_) {}
    if (reduced || seen) { finishBoot(); return; }

    const log = $(".boot__log");
    const lines = [
      ["AK-OS 2.0.77 · cold boot", ""],
      ["loading chrome ............ C++ Python JS  ", "ok"],
      ["mounting /dev/creativity .................. ", "ok"],
      ["syncing neural link ....................... ", "ok"],
      ["ICE detected .............................. ", "bypassed"],
      ["jacking in", ""],
    ];
    let i = 0;
    const next = () => {
      if (i >= lines.length) { setTimeout(finishBoot, 260); return; }
      const [txt, tag] = lines[i++];
      const row = document.createElement("div");
      row.textContent = txt;
      if (tag) {
        const s = document.createElement("span");
        s.className = tag === "ok" ? "ok" : "hot";
        s.textContent = `[${tag}]`;
        row.appendChild(s);
      }
      log.appendChild(row);
      setTimeout(next, i === lines.length ? 320 : 120);
    };
    next();
    ["pointerdown", "keydown"].forEach((ev) => addEventListener(ev, finishBoot, { once: true }));
    setTimeout(finishBoot, 3000); // failsafe
  })();

  /* ------------------------------------------------------------
     2. Local clock (IST)
     ------------------------------------------------------------ */
  const clockEl = $("[data-clock]");
  if (clockEl) {
    const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
    const tick = () => (clockEl.textContent = fmt.format(new Date()));
    tick();
    setInterval(tick, 15000);
  }

  /* ------------------------------------------------------------
     3. Reactive name — variable-font lens
     ------------------------------------------------------------ */
  const nameEl = $(".name");
  const hero = $(".hero");
  const lines = $$("[data-name]");
  const letters = [];

  lines.forEach((line, li) => {
    const txt = line.textContent;
    line.textContent = "";
    [...txt].forEach((c) => {
      const span = document.createElement("span");
      span.className = "ch";
      span.textContent = c;
      line.appendChild(span);
      letters.push({ el: span, line: li, w: 100, g: 800, tw: 100, tg: 800 });
    });
  });

  function fitName() {
    // measure at neutral axes, then size the font so the longest line fills the column
    letters.forEach((l) => { l.el.style.setProperty("--w", 100); l.el.style.setProperty("--g", 800); });
    nameEl.style.fontSize = "100px";
    const avail = nameEl.clientWidth;
    const widest = Math.max(...lines.map((ln) => [...ln.children].reduce((s, c) => s + c.getBoundingClientRect().width, 0)));
    const size = clamp((avail / widest) * 100 * (finePointer ? 0.97 : 0.93), 40, 420);
    nameEl.style.fontSize = size + "px";
    letters.forEach((l) => { l.el.style.setProperty("--w", l.w.toFixed(1)); l.el.style.setProperty("--g", l.g.toFixed(0)); });
  }

  const pointer = { x: 0, y: 0, active: false };
  let raf = 0;
  let entering = false;

  function computeTargets() {
    if (entering) return;
    if (!pointer.active) {
      letters.forEach((l) => { l.tw = 100; l.tg = 800; });
      return;
    }
    const R = Math.max(140, hero.clientWidth * 0.17);
    const infl = letters.map((l) => {
      const r = l.el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - pointer.x;
      const dy = (r.top + r.height / 2 - pointer.y) * 0.55;
      return Math.exp(-((dx * dx + dy * dy) / (R * R)));
    });
    // per line: widen near the pointer, squeeze the rest so the line length stays put
    lines.forEach((_, li) => {
      const idx = letters.map((l, i) => (l.line === li ? i : -1)).filter((i) => i >= 0);
      const raw = idx.map((i) => 62 + 88 * infl[i]);
      const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
      idx.forEach((i, k) => {
        letters[i].tw = clamp(raw[k] + (100 - mean), 50, 150);
        letters[i].tg = clamp(480 + 420 * infl[i], 100, 900);
      });
    });
  }

  function frame() {
    computeTargets();
    let moving = false;
    letters.forEach((l) => {
      l.w += (l.tw - l.w) * 0.14;
      l.g += (l.tg - l.g) * 0.14;
      if (Math.abs(l.tw - l.w) > 0.2 || Math.abs(l.tg - l.g) > 1) moving = true;
      l.el.style.setProperty("--w", l.w.toFixed(1));
      l.el.style.setProperty("--g", l.g.toFixed(0));
      l.el.classList.toggle("hot", l.g > 860);
    });
    raf = moving || pointer.active || entering ? requestAnimationFrame(frame) : 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  if (nameEl) {
    const refit = () => { fitName(); };
    refit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
    let rt;
    addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(refit, 120); });

    if (!reduced) {
      // entrance: letters start condensed and hairline, then sweep open one by one
      letters.forEach((l) => { l.w = 50; l.g = 100; l.tw = 50; l.tg = 100; l.el.style.setProperty("--w", 50); l.el.style.setProperty("--g", 100); });
      entering = true;
      onBooted(() => {
        letters.forEach((l, i) => setTimeout(() => { l.tw = 100; l.tg = 800; kick(); }, 70 * (i % 5) + 140 * l.line));
        setTimeout(() => { entering = false; kick(); }, 1300);
      });

      if (finePointer) {
        hero.addEventListener("pointermove", (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true; kick(); });
        hero.addEventListener("pointerleave", () => { pointer.active = false; kick(); });
      } else {
        // touch: the lens travels across the name as you scroll through the hero
        const onScroll = () => {
          const h = hero.offsetHeight;
          const p = scrollY / h;
          if (p > 1.05) { if (pointer.active) { pointer.active = false; kick(); } return; }
          const r = nameEl.getBoundingClientRect();
          pointer.x = r.left + r.width * clamp(p * 2.2, 0, 1);
          pointer.y = r.top + r.height * (p < 0.45 ? 0.25 : 0.75);
          pointer.active = p > 0.02;
          kick();
        };
        addEventListener("scroll", onScroll, { passive: true });
      }
    }
  }

  /* ------------------------------------------------------------
     4. ID card tilt + holo sheen
     ------------------------------------------------------------ */
  const card = $("[data-tilt]");
  if (card && finePointer && !reduced) {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      card.classList.add("is-tilting");
      card.style.setProperty("--ry", ((px - 0.5) * 18).toFixed(2) + "deg");
      card.style.setProperty("--rx", (-(py - 0.5) * 18).toFixed(2) + "deg");
      card.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      card.style.setProperty("--my", (py * 100).toFixed(1) + "%");
    });
    card.addEventListener("pointerleave", () => {
      card.classList.remove("is-tilting");
      card.style.setProperty("--rx", "0deg");
      card.style.setProperty("--ry", "0deg");
    });
  }

  /* ------------------------------------------------------------
     5. Braindance replay engine
     ------------------------------------------------------------ */
  const bd = $("[data-replay]");
  if (bd) {
    const events = [];
    let t = 0;
    const at = (dt, ev) => { t += dt; events.push({ t, ...ev }); };
    const type = (str, speed = 38) => [...str].forEach((c) => at(c === "\n" ? 160 : speed + ((c.charCodeAt(0) * 7) % 23), { type: "key", c }));
    const del = (n) => { for (let i = 0; i < n; i++) at(85, { type: "del" }); };
    const term = (dt, cls, text) => at(dt, { type: "term", cls, text });
    const mark = (cls, label) => at(0, { type: "mark", cls, label });

    type(
`from watchdog.observers import Observer
from shards import ShardHandler

def record(path="."):
    # every edit becomes a datashard
    obs = Observer()
    obs.schedule(ShardHandler(), path, recursive=True)
    obs.strat()`);
    term(700, "cmd", "python braindance.py --rec");
    term(550, "err", "AttributeError: 'Observer' object has no attribute 'strat'");
    mark("err", "Error tagged");
    at(1100, { type: "noop" });
    del(5);
    type("art()", 70);
    mark("mark", "Fix applied");
    term(650, "cmd", "python braindance.py --rec");
    term(420, "dimmed", "watching ./ for changes…");
    term(900, "ok", "[REC] 214 events captured");
    term(500, "ok", "shard saved → session-0412.shard");
    mark("mark", "Shard saved");
    at(1000, { type: "noop" });
    const total = t;

    const editor = $("[data-editor]", bd);
    const termEl = $("[data-term]", bd);
    const scrub = $("[data-scrub]", bd);
    const timeEl = $("[data-time]", bd);
    const modeEl = $("[data-mode]", bd);
    const playBtn = $("[data-play]", bd);
    const marksEl = $("[data-marks]", bd);
    const bmEl = $("[data-bookmarks]", bd);

    const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const KW = /^(from|import|def|return|True|False|None|class|if|for|in|with|as)$/;
    const TOK = /(#.*$)|("[^"]*"?)|\b(\d+)\b|\b([A-Za-z_]\w*)\b(?=\()|\b([A-Za-z_]\w*)\b/g;
    function highlight(line) {
      let out = "", last = 0, m;
      TOK.lastIndex = 0;
      while ((m = TOK.exec(line))) {
        out += esc(line.slice(last, m.index));
        const s = esc(m[0]);
        if (m[1]) out += `<span class="tk-c">${s}</span>`;
        else if (m[2]) out += `<span class="tk-s">${s}</span>`;
        else if (m[3]) out += `<span class="tk-n">${s}</span>`;
        else if (m[4]) out += KW.test(m[4]) ? `<span class="tk-k">${s}</span>` : `<span class="tk-f">${s}</span>`;
        else out += KW.test(m[5]) ? `<span class="tk-k">${s}</span>` : s;
        last = TOK.lastIndex;
      }
      return out + esc(line.slice(last));
    }

    const fmtTime = (ms) => {
      const s = ms / 1000;
      return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;
    };

    let lastCount = -1;
    function render(now) {
      let count = 0;
      while (count < events.length && events[count].t <= now) count++;
      if (count !== lastCount) {
        lastCount = count;
        let code = "";
        const out = [];
        for (let i = 0; i < count; i++) {
          const e = events[i];
          if (e.type === "key") code += e.c;
          else if (e.type === "del") code = code.slice(0, -1);
          else if (e.type === "term") out.push(e);
        }
        const rows = code.split("\n");
        editor.innerHTML = rows
          .map((r, i) => `<span class="ln">${highlight(r)}${i === rows.length - 1 ? '<span class="caret"></span>' : ""}</span>`)
          .join("");
        termEl.innerHTML = out.map((e) => `<p class="${e.cls}">${esc(e.text)}</p>`).join("");
        termEl.scrollTop = termEl.scrollHeight;
        editor.parentElement.scrollTop = editor.parentElement.scrollHeight;
      }
      const p = (now / total) * 100;
      scrub.value = Math.round((now / total) * 1000);
      scrub.style.setProperty("--p", p + "%");
      timeEl.innerHTML = `${fmtTime(now)}<span class="bd__total"> / ${fmtTime(total)}</span>`;
    }

    // timeline markers + bookmark buttons
    events.filter((e) => e.type === "mark").forEach((e) => {
      const i = document.createElement("i");
      i.className = e.cls;
      i.style.left = (e.t / total) * 100 + "%";
      marksEl.appendChild(i);
      const b = document.createElement("button");
      b.type = "button";
      b.className = e.cls;
      b.textContent = `${fmtTime(e.t)}  ${e.label}`;
      b.addEventListener("click", () => { pos = e.t + 1; render(pos); });
      bmEl.appendChild(b);
    });

    let pos = 0, speed = 1, playing = false, prev = 0, loop = 0;
    function setPlaying(v) {
      playing = v;
      bd.classList.toggle("is-playing", v);
      modeEl.textContent = v ? `Replaying ${speed}×` : pos >= total ? "End of shard" : "Paused";
      playBtn.setAttribute("aria-label", v ? "Pause replay" : "Play replay");
      if (v) { prev = performance.now(); loop = requestAnimationFrame(step); }
      else cancelAnimationFrame(loop);
    }
    function step(now) {
      pos = Math.min(total, pos + (now - prev) * speed);
      prev = now;
      render(pos);
      if (pos >= total) { setPlaying(false); return; }
      loop = requestAnimationFrame(step);
    }

    playBtn.addEventListener("click", () => {
      if (!playing && pos >= total) pos = 0;
      setPlaying(!playing);
    });
    scrub.addEventListener("input", () => { pos = (scrub.value / 1000) * total; render(pos); if (!playing) modeEl.textContent = "Scrubbing"; });
    scrub.addEventListener("change", () => { if (!playing) modeEl.textContent = pos >= total ? "End of shard" : "Paused"; });
    $$("[data-speed]", bd).forEach((b) =>
      b.addEventListener("click", () => {
        speed = +b.dataset.speed;
        $$("[data-speed]", bd).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        if (playing) modeEl.textContent = `Replaying ${speed}×`;
      })
    );

    render(0);

    // play once on its own the first time it comes into view
    if (!reduced && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) { io.disconnect(); if (!playing && pos === 0) setPlaying(true); }
      }, { threshold: 0.55 });
      io.observe(bd);
    }
  }

  /* ------------------------------------------------------------
     6. Gallery lightbox
     ------------------------------------------------------------ */
  const lb = $("[data-lb]");
  if (lb && typeof lb.showModal === "function") {
    const lbImg = $("[data-lb-img]", lb);
    const lbCap = $("[data-lb-cap]", lb);
    $$("[data-lightbox]").forEach((btn) => {
      const img = $("img", btn);
      const cap = btn.parentElement.querySelector("figcaption");
      btn.setAttribute("aria-label", `Open photo: ${img.alt}`);
      btn.addEventListener("click", () => {
        lbImg.src = img.currentSrc || img.src;
        lbImg.alt = img.alt;
        lbCap.textContent = cap ? cap.textContent : "";
        lb.showModal();
      });
    });
    lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
  }

  /* ------------------------------------------------------------
     7. Contact terminal
     ------------------------------------------------------------ */
  const termRoot = $("[data-terminal]");
  if (termRoot) {
    const out = $("[data-term-out]", termRoot);
    const form = $("[data-term-form]", termRoot);
    const input = $("input", form);
    const history = [];
    let hIdx = 0;

    const LINKS = {
      github: "https://github.com/AYUSHDEV077",
      instagram: "https://www.instagram.com/jai_singh.v7",
    };

    const print = (html, cls = "") => {
      const p = document.createElement("p");
      if (cls) p.className = cls;
      p.innerHTML = html;
      out.appendChild(p);
      out.scrollTop = out.scrollHeight;
    };
    const link = (k) => `<a href="${LINKS[k]}" target="_blank" rel="noopener">${LINKS[k].replace("https://", "")}</a>`;
    const open = (k) => { window.open(LINKS[k], "_blank", "noopener"); };

    const about = "Ayush Kumar. 18. Programmer × designer from India.\nCurrently jacked into AI and systems engineering.";
    const cmds = {
      help: () => print(
`<span class="hl">whoami</span>      who I am
<span class="hl">skills</span>      what I work with
<span class="hl">projects</span>    things I've built
<span class="hl">instagram</span>   DM me (fastest)
<span class="hl">github</span>      my code
<span class="hl">socials</span>     all links
<span class="hl">date</span>        my local time
<span class="hl">clear</span>       wipe the screen`),
      whoami: () => print(about),
      skills: () => print("languages   C++, Python, JavaScript\nfrontend    HTML, CSS, responsive layout, motion, a11y\npython      PyQt, SQLite, Watchdog\ntools       Git, GitHub Pages"),
      projects: () => print("braindance.py   v0.1.0   record + replay coding sessions\nportfolio       live     you're inside it right now"),
      ls: () => print("about.txt   projects/   photos/   contact.sh"),
      "cat about.txt": () => print(about),
      "./contact.sh": () => cmds.instagram(),
      github: () => { print(`opening ${link("github")}`); open("github"); },
      instagram: () => { print(`opening ${link("instagram")}`); open("instagram"); },
      contact: () => cmds.instagram(),
      ping: () => print("PONG. Ayush is reachable. Try <span class=\"hl\">instagram</span>.", ""),
      socials: () => print(`github      ${link("github")}\ninstagram   ${link("instagram")}`),
      date: () => print(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" }) + " IST"),
      clear: () => { out.innerHTML = ""; },
      sudo: () => print("You don't need root to work with me. Type <span class=\"hl\">instagram</span>.", ""),
      hire: () => print("Great call. Type <span class=\"hl\">instagram</span> and tell me about the gig."),
      exit: () => print("There is no exit. Only more side projects.", "dimmed"),
    };

    function run(raw) {
      const cmd = raw.trim();
      print(cmd.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])), "in");
      if (!cmd) return;
      history.push(cmd);
      hIdx = history.length;
      const key = cmd.toLowerCase();
      if (cmds[key]) return cmds[key]();
      const first = key.split(/\s+/)[0];
      if (first === "echo") return print(cmd.slice(5).replace(/[&<>]/g, ""));
      if (first === "sudo") return cmds.sudo();
      if (cmds[first]) return cmds[first]();
      print(`command not found: ${first.replace(/[&<>]/g, "")}. Type <span class="hl">help</span> to see what I understand.`, "err");
    }

    print("Welcome. This is a real (tiny) shell.", "dimmed");
    print('Type <span class="hl">help</span> and press Enter.', "dimmed");

    form.addEventListener("submit", (e) => { e.preventDefault(); run(input.value); input.value = ""; });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" && history.length) { e.preventDefault(); hIdx = Math.max(0, hIdx - 1); input.value = history[hIdx]; }
      else if (e.key === "ArrowDown" && history.length) { e.preventDefault(); hIdx = Math.min(history.length, hIdx + 1); input.value = history[hIdx] || ""; }
      else if (e.key === "Tab" && input.value) {
        const m = Object.keys(cmds).filter((k) => k.startsWith(input.value.toLowerCase()));
        if (m.length === 1) { e.preventDefault(); input.value = m[0]; }
      }
    });
    termRoot.addEventListener("click", () => { if (!getSelection().toString()) input.focus({ preventScroll: true }); });
  }

  /* ------------------------------------------------------------
     8. Nav: mark the section in view
     ------------------------------------------------------------ */
  if ("IntersectionObserver" in window) {
    const navLinks = $$(".nav__links a");
    const map = new Map(navLinks.map((a) => [a.getAttribute("href").slice(1), a]));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) navLinks.forEach((a) => a.setAttribute("aria-current", String(a === map.get(en.target.id))));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    ["top", "about", "work", "life", "years", "contact"].forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
  }
})();
