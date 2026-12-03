# 3D ASCII Koi Engine — The Code Side

This document maps the runtime architecture across [asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts), [AsciiKoiBackground.vue](../src/components/AsciiKoiBackground.vue), [default.vue](../src/layouts/default.vue), and [base.css](../src/styles/base.css).

---

## 1. File Responsibilities

| File | Role |
| :--- | :--- |
| [asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts) | Pure TypeScript 3D simulation, software rasterizer, lighting, shadows, water effects, and cursor-steal state machine. Zero DOM dependencies except receiving `CanvasRenderingContext2D` in `render()`. |
| [AsciiKoiBackground.vue](../src/components/AsciiKoiBackground.vue) | Owns the `<canvas>`, `requestAnimationFrame` loop, `devicePixelRatio` sizing, `pointermove`/`pointerdown`/`resize`/`visibilitychange` listeners, `prefers-reduced-motion` check, and the stolen fake SVG cursor overlay. |
| [default.vue](../src/layouts/default.vue) | Mounts `<ClientOnly><AsciiKoiBackground /></ClientOnly>` behind `#main` and `.state-screen` (`z-index: 1`). |
| [SiteFooter.vue](../src/components/SiteFooter.vue) | Sets `position: relative; z-index: 1` on `.footer` so it sits above the canvas. |
| [base.css](../src/styles/base.css) | Defines `html.koi-fake-cursor, html.koi-fake-cursor * { cursor: none !important; }` to hide the OS cursor only while a fish is carrying it. |

---

## 2. Pre-Allocated Typed-Array Framebuffer

In [asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts#L162-L176), the ASCII grid (`cols × rows`) is backed by flat typed arrays instead of 2D object arrays:

```ts
private zBuf = new Float32Array(1)     // closest z per cell (Infinity = empty)
private charBuf = new Uint16Array(1)   // UTF-16 char code (0 = nothing drawn)
private rBuf = new Uint8Array(1)       // red   (0..255)
private gBuf = new Uint8Array(1)       // green (0..255)
private bBuf = new Uint8Array(1)       // blue  (0..255)
private aBuf = new Uint8Array(1)       // alpha (0..255)
private kindBuf = new Uint8Array(1)    // 0=empty, 1=caustic/mote, 2=shadow, 3=fish, 4=ripple
```

- **Why flat typed arrays?** Zero per-frame object allocations and zero garbage-collection spikes at 60 fps.
- `resize()` only reallocates these buffers when `cols * rows` changes.
- `kindBuf` lets later passes make layering decisions without extra Z-buffer math (e.g., `renderRipples` skips overwriting deep fish `kind === 3 && zBuf[idx] > 38`, while softly tinting shallow fish).

---

## 3. Per-Frame Execution Flow

Every animation frame in `AsciiKoiBackground.vue` (`tick(now)`) runs:

```text
tick(now)
  ├─ dt = min((now - lastTime) / 1000, 0.05)   // clamp dt to prevent huge jumps
  ├─ engine.step(dt)
  │    ├─ cursorEvent state machine (idle -> stalking -> carrying)
  │    ├─ fish steering, separation, depth/pitch/roll, tail phase, surface ripples
  │    ├─ ripple aging & expiry
  │    └─ water mote drift
  ├─ engine.render(ctx, cssWidth, cssHeight)
  │    ├─ clear zBuf (Infinity), charBuf (0), kindBuf (0)
  │    ├─ renderFish(fish) for each koi
  │    │    ├─ spine + cross-section loop (84 × 27) -> plotPoint()
  │    │    ├─ dorsal fin crest (2 layers)           -> plotPoint()
  │    │    ├─ eyes & snout barbels                  -> plotPoint()
  │    │    └─ pectoral & pelvic fins (8 × 6 × 2)    -> plotPoint()
  │    ├─ renderMotes()
  │    ├─ renderAmbientCaustics()
  │    ├─ renderRipples()
  │    └─ draw radial pond vignette + non-empty ASCII cells to 2D canvas
  └─ sync stolen fake cursor (only active when engine.getStolenCursorPos() !== null)
```

---

## 4. Inside `plotPoint(...)`

`plotPoint` ([asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts#L606-L735)) is the core rasterizer pixel function:

1. **Perspective projection**: Projects `(wx, wy, wz)` to `(col, row)`.
2. **Z-buffer test**: Only writes if `wz < (zBuf[idx] ?? Infinity)`.
3. **Shading & color**:
   - Computes Lambertian `ndotl`, shallow specular `spec`, and surface `caustic` shimmer.
   - Applies Beer–Lambert absorption toward `(10, 38, 30)`.
   - Selects character code:
     - `overrideChar` if explicitly passed (eyes `0`, barbels `,`/`'`, dorsal crest `|`/`.`, directional fin rays `/`/`\`/`|`/`-`).
     - `FIN_CHARS` if `isFin` is true.
     - `DENSITY_RAMP` (`.:-~=+*oO0X#%MW8@`) modulated by dorsal scale texture if body.
4. **Projected floor shadow**:
   - Projects `(wx, wy, wz)` along `LIGHT_X/Y/Z` onto `z = Z_BOTTOM`.
   - Writes shadow glyph (`.`, `,`, or `:`) at depth `Z_BOTTOM + 1` (and a 1-cell penumbra at `Z_BOTTOM + 2`), so it never overwrites any fish.

---

## 5. Canvas Draw Optimization in `render(...)`

Drawing hundreds of `ctx.fillText` calls per frame can bottleneck if `ctx.fillStyle` is reassigned on every cell. In `render()` ([asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts#L1095-L1118)):

- RGB channels are quantized to multiples of 4 (`& 0xfc`) and alpha to 5% steps (`Math.round(... * 20) / 20`).
- `ctx.fillStyle` is only updated when `style !== lastStyle`, cutting down browser state changes and string allocations.

---

## 6. Cursor-Steal Event & Fake Cursor

Configured globally at the top of [asciiKoiEngine.ts](../src/lib/asciiKoiEngine.ts#L65-L75) via `CURSOR_EVENT_CONFIG`:

- **`idle`**: Counts down `7–30s` while `hasPointer` is true. Picks the closest koi to `(pointerX, pointerY)` and switches to `stalking`.
- **`stalking`**: Hunter koi ignores separation, turns faster (`±3.6 rad/s`), rises toward `z = 10`, and swims at `2.85×` speed. If its mouth gets within `26` units while `z < 34`, it bites, emits 2 splash ripples, and enters `carrying` (`3.5–5.5s`). Gives up after `6.5s` if unreachable.
- **`carrying`**: `engine.getStolenCursorPos()` returns the projected 2D screen position of the thief koi's mouth.

### Why the Fake Cursor Only Activates When Eaten
In [AsciiKoiBackground.vue](../src/components/AsciiKoiBackground.vue):
- During `idle` and `stalking`, the real OS hardware cursor is used directly (`koi-fake-cursor` class is off, `.fake-cursor` has `opacity: 0`). This keeps normal browsing at full native cursor responsiveness.
- Only while `getStolenCursorPos()` returns coordinates does `AsciiKoiBackground.vue` add `html.koi-fake-cursor` (hiding the OS cursor) and move `.fake-cursor` with `translate3d(x, y, 0) rotate(-14deg) scale(1.08)`.
- Clicking (`pointerdown`), shaking the mouse `> 140` units from the bite spot, leaving the window, hiding the tab, or unmounting immediately calls `releaseCursor()` / `setFakeCursorActive(false)` to restore the native cursor.
