# Components

Four dependency-free effects, written in vanilla JS so the site stays framework-free.

| File | What it does |
|---|---|
| `circuit-flash.js` | Dot-matrix field with tracking boxes, rays to a target and live coordinates. Used in the `.signal` band. |
| `neon-reveal.js` | A neon tube ignites and pours light over the content, revealing it. Used on the "This portfolio" card. |
| `terminal-rain.js` | Layered columns of glowing glyphs raining down. Used behind the contact terminal. |
| `passage-gallery.js` | A 3D tunnel of photos you glide through. Used for the "Me, through the years" section. |
| `components.css` | Base positioning for both. |

Each auto-starts on any element with `data-circuit-flash` / `data-neon-reveal` / `data-terminal-rain` / `data-passage-gallery`.
Set options with `data-cf-*` / `data-nr-*` / `data-tr-*` / `data-pg-*` attributes in kebab-case, e.g.
`data-cf-cell-size="9"`, `data-nr-trigger="inView"`, `data-nr-direction="up"`.

Circuit Flash: colors, backgroundColor, labelColor, shape, cellSize, cellAspect, coverage, scale,
drift, brightness, twinkle, signals, traceLength, points, labels, rays, target, focus, regions,
status, grid, glow, grain, speed, seed, interactive, intro, paused.
API: `el.circuitFlash.replay() / flash(x, y) / pause() / play() / destroy()`.

Neon Reveal: colors, backgroundColor, direction, expandFrom, trigger, revealDelay, revealDuration,
easing, thickness, glow, spill, reach, intensity, feather, inset, length, mirrored, hum, flicker,
interactive, intro, paused, dpr, scrollThreshold.
Events: `neonreveal:start`, `neonreveal:complete`. API: `el.neonReveal.replay() / pause() / play()`.

Terminal Rain: colors, backgroundColor, mode, glyphs, fontFamily, glyphSize, spacing, density, trail,
speed, variance, angle, shuffle, mirror, depth, glow, intensity, interactive, bulletTime, slowRadius,
slowStrength, clickBurst, burstSize, paused, quality, listen ("parent" = take pointer input from the parent).
API: `el.terminalRain.burst(x, y) / pause() / play() / destroy()`.

Passage Gallery: colors, backgroundColor, lanes, gap, radius, photoFill, accentFill, lineOpacity, fog,
speed, boost, blur, look, fov, hover, focusOnClick, captions, wheel, interactive, seed, paused, ariaLabel,
scrollTrack (selector of a tall wrapper; scrolling through it drives the journey), hud.
Photos come from the `<img>` tags in `.pg__items` (`data-tag`, `data-title` = caption).
API: `el.passageGallery.travel(px) / open(i) / close()`. Events: `passagegallery:focus`, `passagegallery:near`.

### Editing the "through the years" photos
Photos live in `assets/img/years/`, captions in `index.html` (search for `pg__items`).
Order in the list = order in the tunnel (oldest first). Change `data-tag` / `data-title` to edit the text.

All four respect `prefers-reduced-motion` (they render a still frame) and pause when off-screen.
