# COLD HARBOUR LIGHT

A browser Morse code (CW) trainer set in a stormy lighthouse watchroom, built around the
[Long Island CW Club](https://longislandcw.github.io/morsebrowser/) BC1/BC2 character progression.
Vessels drift through the storm toward the rocks; clear each one by working its callsign before it
runs aground.

- **SEND**: key the vessel's callsign on the brass iambic paddles (Mode A/B), a USB paddle adapter, a straight key or the on-screen paddles.
- **RECEIVE**: the vessel flashes its callsign on its mast lamp in sync with the CW audio; type what you copy. Press **Tab** to replay.
- **MIXED**: vessels switch between send and receive at random.
- Timing uses PARIS character speed with ARRL Farnsworth spacing for the effective speed.
- A send mistake resets that vessel to its first character, so the whole callsign must be keyed cleanly.
- Optional watch timer: when it runs out, either **stop** or move on to the **next LICW triplet**. The new triplet is added to the active set and the harbour is cleared. After the last group, the watch ends.
- The radio desk shows a CRT scope driven by the live CW signal, the send buffer, and quick controls for mode, LICW sets and WPM/tone. Everything else is under **Station settings** (⚙).
- Live watch stats: vessels cleared, correct, wrong, resets, characters per minute and watch time.
- The watch log lists per-character accuracy, worst first, plus the watch statistics.

## Character stats (STATS in the top bar)

Every answered letter is recorded per character and skill, locally in the browser
(`src/stats/charStats.ts`):

- **Copy** (receiving by ear: watch, Storm Shift and readiness check) and **send** (keying a letter
  you read) are tracked separately; recent ~60 attempts per character and skill count most.
- **Confusions**: what you gave instead (e.g. A copied as R; "?" = unreadable send).
- **Response time**: copy = from the end of the letter in the call to your key press; send = from
  when the letter became due until it was keyed.
- **Daily trend** for the last 14 days (60 kept) and **last practised** per character.

The page filters copy / send / both, sorts worst-first or in LICW order, marks the current Storm
Shift weak-character focus (★, from copy + send combined) and can reset the stats.

EXPORT DATA downloads your settings (call sign, letters, speeds, tiers) and character stats as one
JSON file; IMPORT DATA on another browser or machine loads it, replacing what is stored there.
Everything else lives only in this browser's `localStorage`.

## Replays

Every replay (Tab or the REPLAY button) has a price, the first one included: in a watch or Storm
Shift it costs 50 × your current combo in score (never below 0) and a replayed vessel gives only half
its shift progress. Everywhere — watch and shift accuracy, readiness check, weak-letter practice and
the character stats — letters copied correctly after a replay count as half right; letters copied
before the replay keep full credit. The automatic re-send after resuming from pause is free.

## Weak-letter practice

From the STATS page or the harbour card (WEAK LETTERS: COPY / SEND): a calm drill on your 3–5
weakest active letters for that skill (below 90 % with at least 3 attempts), 25 groups of 3. About
two thirds of the letters are weak ones (every group has one), one third come from your other
active letters, so you keep telling them apart. Copy practice sends each group as CW for you to type;
send practice shows the letters for you to key with your paddle. The result shows your accuracy on
the weak letters in this practice and how their overall accuracy changed (`src/game/focusDrill.ts`).

## Familiarity lesson (getting to know new letters)

Modelled on the LICW Morse Practice Page "Familiarity" lesson (`BC1_FAM_Spell` preset): for the
newest LICW group in your letters (e.g. P G S), each letter is spoken, then sent in CW twice at your
character speed (no Farnsworth stretch), followed by a short thinking pause. Cards follow the LICW
order (P G S · G S P · S P G · P G S). It is passive listening: pause, replay a card, skip, or turn
the voice off (Web Speech API; without a voice the letter is only shown). Start it from the harbour
card (FAMILIARITY) or right after a passed readiness check (LEARN NEW LETTERS).

## Readiness check (when to add the next triplet)

Start it from the harbour card (READINESS CHECK) or Station settings. It is a single randomized
receive drill on your current letters: 40 three-letter groups (120 letters, roughly 5–10 minutes),
every letter equally often. Each group is sent at your char/eff WPM with a word gap between groups;
type its three letters (each one is final, Tab replays, Esc abandons). No vessels, no time pressure.

You pass with at least 90 % overall and at least 80 % on every single letter. Passing adds the next
LICW triplet to your active characters automatically; otherwise the result lists the letters to
practise. Results also feed the weak-character history (`src/game/readiness.ts`).

## Storm Shift (procedural rift mode)

Start it from the harbour screen with a storm tier (up to your best unlocked tier).

- Every shift is generated from a seed (`src/game/riftGenerator.ts`, pure and deterministic): a biome
  (Dense Fog Bank, Midnight Squall, Rocky Narrows, Arctic Pack Ice) and a timeline of beats:
  - `calm_stretch`: one slow vessel;
  - `fog_squall`: 2–5 quick vessels with short codes;
  - `relay_buoy`: an optional buoy; clear it within 8 s for **Turbo Beacon** (2× progress, 10 s), **Calm Seas** (half speed, 10 s) or **Hull Repair** (+1 beacon);
    in send mode you can key a buoy's letter at any time, even while another vessel is your target.
    In receive mode a buoy transmits its letter as CW audio (lamp in sync) through the same single
    audio channel; it goes ahead of waiting vessels when the channel is handed on, its lifetime and
    bonus window start when it begins transmitting, and it drifts off if it waits longer than 25 s;
  - `guardian`: appears once progress reaches 100 %. It has a longer callsign; in MIXED you copy it and then key it back.
- Clearing vessels fills the progress bar; lost vessels give nothing, and the storm continues with
  deterministic extensions until you reach 100 %.
- Clear the guardian before the shift timer runs out, with at least 85 % accuracy, to unlock the
  next tier. Below 85 % the shift counts as cleared but not certified, and you retry the tier. If the
  timer runs out,
  retry the same tier with a new seed. The seed is shown in the watch log.
- Tiers keep your WPM and character settings and scale pressure instead: vessel speed, squall size,
  callsign and guardian length, beat density and the timer (`src/game/riftTiers.ts`).
- At most 2 vessels (tiers 1–2) or 3 (tier 3+) are on the water at once; buoys don't count. When
  the harbour is full, the plan waits; when it is empty, the next vessel arrives within 1.5 s.
- Callsign length follows the tier, not the min/max chars setting: tier 1 is single characters,
  then 1–2, 2, 2–3 and 3 from tier 5; 3–4 from tier 10 and 3–5 from tier 15. Fog-squall vessels
  are one character shorter.
- Weak-point biasing: per-character accuracy is kept across runs (`localStorage`), and characters you
  miss more often are picked more often.
- Receive audio never overlaps: a single-channel `TransmitQueue` gives one vessel the channel at a
  time; other receive vessels wait on **STANDBY** and can't be targeted until they transmit.

Shift codes (90s-style passwords, `src/game/shiftCode.ts`):

- Every shift has a code such as `6FEB-GDZ2-VWZZ-S09H-P0XT`, shown in the shift panel and the watch
  log. After a clear the log also shows the next tier's code, and NEXT TIER plays exactly that shift.
- A code stores seed, tier, mode, callsign format, character set and the weak-character focus (your
  three weakest characters, which Storm Shift biases toward), so loading it rebuilds the identical
  shift. WPM and tone stay your own.
- Enter a code in the start card's SHIFT CODE field. Like old-school passwords it grants access to
  its tier. Input is forgiving (case, spaces, O/0, I/L/1) and a checksum rejects typos.

Possible expansions:

- Tier-driven character sets (BC1 → BC2) and Farnsworth spacing that narrows toward effective WPM = character WPM.
- Atmospheric affixes at tier 16+ (QRN static, QSB fading, mixed send/receive sequences).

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

| Action               | Keys                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| Dit paddle           | bound key (default `Z`), `←`, `[`                                                                    |
| Dah paddle           | bound key (default `X`), `→`, `]`                                                                    |
| Straight key         | `Enter`                                                                                              |
| Clear buffer         | `Space`, `Backspace`                                                                                 |
| Replay (receive)     | `Tab` — costs: −50 × combo points, letters copied after it count half (half progress in Storm Shift) |
| Pause / resume watch | `Esc`                                                                                                |
| Prosigns (receive)   | `+` = AR, `*` = SK                                                                                   |

USB 2-key Morse adapters that act as keyboards work (e.g. the Ham Radio Solutions / VBand interface, which sends Left/Right Ctrl): click **DIT/DAH** on the paddle panel and press the adapter's paddle to bind it.
All settings are saved in `localStorage`.

## Architecture

```
src/cw/        pure CW core: morse tables, PARIS/Farnsworth timing, tone schedules,
               iambic + straight keyer state machines, send buffer, LICW sets, drills
src/game/      session.ts (pure game rules), enemy (vessel), projection, fx, loop, renderer interface
src/game/canvas/harbourRenderer.ts   Canvas 2D harbour renderer
src/audio/     Web Audio sidetone, sample-accurate playback, SFX
src/input/     keyboard + pointer adapters
src/ui/        vanilla DOM modules: status bar, radio desk, CRT scope, settings, watch log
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
   (`resize(w, h, dpr)` → `app.renderer.resize`, `render(view, now, dt)` → sync sprites).
2. Keep a pool of `Container`s per vessel id (`Graphics` hull + `BitmapText` callsign tag). Create and remove them as ids appear and disappear in `view.enemies`. Use `project()` from `src/game/projection.ts` for placement.
3. Draw `view.particles` with a `ParticleContainer`, and apply `GlowFilter`/CRT filters from `pixi-filters` to the stage.
4. In `main.ts`, choose the backend, e.g. `?renderer=pixi`, with a dynamic `import()` so the Canvas build stays small.

No changes to the CW core, game rules, audio or UI are needed.
