# CW OF THE DEAD

A browser Morse code (CW) trainer in the style of *The Typing of the Dead*, built around the
[Long Island CW Club](https://longislandcw.github.io/morsebrowser/) BC1/BC2 character progression.

- **SEND**: key the character shown on the approaching target with an iambic paddle (Mode A/B), a straight key or the on-screen paddles.
- **RECEIVE**: each target transmits its code; type what you copy. Press **Tab** to replay.
- **MIXED**: targets switch between send and receive at random.
- Timing uses PARIS character speed with ARRL Farnsworth spacing for the effective speed.
- A send mistake resets that enemy to its first character, so the whole target must be keyed cleanly.
- Optional level timer: when it runs out, either **stop** or move on to the **next LICW triplet**. The new triplet is added to the active set and the field is cleared. After the last group, the run ends.
- Live run stats in the HUD: kills, correct, wrong, resets, characters per minute and run time.
- The debrief lists per-character accuracy, worst first, plus the run statistics.

## Development

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest (node, headless)
npm run coverage
npm run typecheck
npm run lint
npm run build      # static site in dist/ (relative paths, no CDN)
```

## Controls

| Action | Keys |
|---|---|
| Dit paddle | bound key (default `Z`), `←`, `[` |
| Dah paddle | bound key (default `X`), `→`, `]` |
| Straight key | `Enter` |
| Clear buffer | `Space`, `Backspace` |
| Replay (receive) | `Tab` |
| Prosigns (receive) | `+` = AR, `*` = SK |

USB 2-key Morse adapters that act as keyboards work: click **DIT/DAH** in settings and press the adapter's paddle to bind it.
All settings are saved in `localStorage`.

## Architecture

```
src/cw/        pure CW core: morse tables, PARIS/Farnsworth timing, tone schedules,
               iambic + straight keyer state machines, send buffer, LICW sets, drills
src/game/      session.ts (pure game rules), enemy, projection, fx, loop, renderer interface
src/game/canvas/renderer2d.ts   Canvas 2D renderer
src/audio/     Web Audio sidetone, sample-accurate playback, SFX
src/input/     keyboard + pointer adapters
src/ui/        vanilla DOM modules for the overlay screens
src/settings/  validated, persisted settings
src/platform/  real-time Scheduler (setTimeout/performance.now)
```

Code in `src/cw` and `src/game/session.ts` never touches the DOM, Web Audio or wall-clock time
(ESLint enforces this). The keyer and send buffer take an injected `Scheduler`, so the tests
drive them with `FakeClock` and get exact, deterministic timings.

### Iambic keyer semantics

- Both modes have dit/dah memory: tapping the opposite paddle during an element (or the gap after it) queues that element.
- **Mode A**: if both paddles are released, keying stops after the current element.
- **Mode B**: if the paddles were squeezed at any point during the element, one extra opposite element is sent after release.

## Upgrade path: Canvas 2D → PixiJS

Rendering sits behind `Renderer` (`src/game/renderer.ts`), which takes a read-only `RenderView` snapshot each frame.
To move to PixiJS for GPU particles, glow and CRT shaders:

1. `npm i pixi.js`, then add `src/game/pixi/rendererPixi.ts` that implements `Renderer`
   (`resize(w, h, dpr)` → `app.renderer.resize`, `render(view, now)` → sync sprites).
2. Keep a pool of `Container`s per enemy id (`Graphics` silhouette + `BitmapText` plate). Create and remove them as ids appear and disappear in `view.enemies`. Use `project()` from `src/game/projection.ts` for placement.
3. Draw `view.particles` with a `ParticleContainer`, and apply `GlowFilter`/CRT filters from `pixi-filters` to the stage.
4. In `main.ts`, choose the backend, e.g. `?renderer=pixi`, with a dynamic `import()` so the Canvas build stays small.

No changes to the CW core, game rules, audio or UI are needed.
