# NUMBERZ — Math Matrix (local browser build 1.2.1)

A Shapez-style automation game where the belts carry **numbers**. **Glitches** scattered around the board leak raw,
unstable streams of numbers (they flicker). Draw streams from them, transform the numbers with tools
(add, multiply, …: tool-made numbers look steady) and keep the exact numbers the **CPU** in the middle asks for
flowing into its pins. The CPU only accepts numbers a tool has made.
Runs in your browser on your own computer. No accounts, no internet needed after install, no server.

## Run it on Windows

You need **Node.js 22 or newer** (check with `node -v` in Command Prompt). Get it from https://nodejs.org if needed.

1. Unzip `numberz-dev.zip` somewhere easy, for example your Desktop.
2. Open the `app` folder in File Explorer. Click the address bar, type `cmd`, and press **Enter**.
   A Command Prompt window opens in that folder.
3. Type `npm install` and press Enter. Wait until it finishes (first time only, about a minute).
4. Type `npm run dev` and press Enter.
5. Open **http://localhost:5173** in your browser.
6. To stop the game server, click the Command Prompt window and press **Ctrl+C**, or just close the window.

Next time, only steps 2, 4 and 5 are needed. If you unzip a newer version into a **new** folder, run `npm install` once again.

The game opens on the **title screen**. It first asks for the password: **Sunday** (capital S; spaces before or after
are ignored). It's remembered in this browser, so it's asked only once per device. (It's a simple lock on the page
itself, not real security: anyone who reads the game's code can find it.)
Then: **STORY** (continue, or start new), **SANDBOX** (continue a saved sandbox, or start a new one) and **SETTINGS**.
Your progress saves automatically in this browser (story and sandbox have separate saves). 0.3 and 0.4 saves keep working
(0.4 corner progress carries over and gives the new tools of the tiers you finished). 0.5 and 0.6 saves load with
their board as it was (an unfinished 0.6 Stage 1 keeps its glitches where they were). 0.7 saves load in 0.8 as they were
(levels you had already finished count as scored; the level you were on starts its score clock when you load).
0.8 and 0.9 saves load in 1.0. In a 0.8 save the Merger and Router (removed in 0.9) become plain streams facing the same
way (a Router keeps only its straight-on output, a Merger only one input: the back, or else whichever side is fed).
The game tells you once how many were changed. Check those spots; a Wormhole is the way to cross streams.
A sandbox game now saves on its own, so you can leave for the menu or reload the page and continue it.
1.0 saves load in 1.1. Divide, Square and Cube are gone in 1.1 (Factorial and Exponent took their corner slots), so in an
older save each of those pieces becomes a plain stream facing the same way; the game tells you once how many changed.
Corner progress carries over: if you had Divide you now have Factorial, if you had Square + Cube you now have Exponent.
A saved sandbox keeps its glitches and goals exactly as they were.
Saves from builds 0.1–0.2 can't carry over: the game tells you once and starts fresh.

**Sound:** music and effects are made live by the browser (no sound files). They start after your first click.
New in 0.9: a startup chime when a game begins, a power-up when the CPU first switches on, a warp when a wormhole
links, and when a stage's last connection goes live a rising build-up (over the 5-second hold) that ends in a big payoff.
**K** mutes; Settings has MUSIC and EFFECTS sliders. **Settings → TEXT SIZE** makes the toolbar, panels,
tips and board labels bigger (Small / **Normal** (default) / Large; your 0.4 choice keeps its size).
The old neon glow around text and lines is gone: everything is drawn crisp and flat.
**G** (or the ▾ button) folds the goals panel to a thin bar; a new game starts with it folded. The **corner unlocks**
panel has its own ▾ button. Both remember how you left them; folded, the two bars are the same width.
**↶ UNDO** (top right) or **Ctrl+Z** takes back your last edit; **⌨ CONTROLS** (top right, or in Settings) lists every key.

## How to play (short)

- **Story: 3 stages.** Stage 1 *BOOT UP* (3×3 CPU, 4 levels), stage 2 *TOOL SHOP* (4×4, 8 levels),
  stage 3 *BELOW ZERO* (5×5, 12 levels). Each level has one goal pin on the CPU edge and one number.
  The goals and the glitch numbers of each stage are fixed (see `../GOALS.md`); only where the glitches sit changes per game.
- **Checklist (stacking goals).** Level N opens only while levels 1…N−1 are all **LIVE**. Keep every earlier
  stream flowing while you build the next one. A stream is live when a chain leads from a glitch to its pin and the
  right number arrived in the last 8 seconds. When every pin is live, hold it 5 seconds to finish the stage.
- **Stage 1 starts dark.** Every glitch is a grey **?** except one **0** straight above the CPU, already wrapped in a
  little "0" drawn out of streams. Continue that 0 stream from its tail down into the glowing top pin: the CPU switches
  on, the **?** glitches reveal their numbers and each draws its own number as a stream.
- **Draw-out.** At the start of a new sandbox, story stage 2, story stage 3 (and Stage 1 once the CPU is on) the camera
  pulls back and every glitch draws its own number out of streams, filled with that number. Any click or key skips it.
  These are ordinary streams: continue one toward a tool, or remove it with **Shift + right-click**. (A glitch in
  stage 1 has only one active side, so its digit uses it: continue the digit or delete it.)
- **Scores and stars (new in 0.8).** Every story level and every sandbox goal is scored the first time its stream
  goes LIVE, on three things: **time** (game seconds from when the level opened; paused time doesn't count),
  **parts** (your streams and tools feeding that pin; the streams the game drew for you don't count) and **area**
  (the width × height of the rectangle around those parts). Each has a **par** worked out from the board. At or
  under par on any two = ★★, on all three = ★★★, otherwise ★ (a live stream always earns one). A small card shows
  this run, your best and the par; your bests are kept in this browser (each measure on its own). No online leaderboard.
  How par is worked out: see DESIGN.md (v0.8).
- **Raw numbers.** Only stage 1 level 1 takes a number straight from a glitch (the 0). That 0 turns the CPU on,
  wakes up the corners and unlocks Add. After that the CPU (pins and corners) only takes numbers that went
  through a tool (Add, Multiply, Subtract, Factorial, Combine, Sum, Mirror, Exponent, +1/−1, Negate).
  Splitters, wormholes and the Repeater just move or copy numbers; they don't count as tools.
- **Corners unlock tools.** The 4 cyan corner ports each have a 3-step ladder, done in order, 5 / 10 / 15 numbers
  per step. Progress carries over between stages.

| Corner | Step 1 (5) | Step 2 (10) | Step 3 (15) |
|---|---|---|---|
| Top-left | any even → Multiply | any odd → Sum | 37 → Mirror |
| Top-right | 9 → Splitter | 27 → Wormhole | 73 → +1 / −1 |
| Bottom-right | 16 → Subtract | 64 → Repeater ⚡ | −47 → Negate |
| Bottom-left | 25 → Factorial | 81 → Combine | 97 → Exponent |

  In a sandbox with ALL UNLOCKED tools the corner goals are hidden.

  Tip: numbers left on a corner's trace from a finished step are refused by the next step and jam that corner.
  Delete and redraw the trace (or the machine feeding it) to clear them.
- **Glitches** (numbers 0–9; a sandbox with negatives ON also has 1 or 2 from −1 to −9) can feed 1 side in stage 1, 2 sides in stage 2, 3 in stage 3, all 4 in sandbox.
  The first sides you connect are the active ones; extra sides show a red ✕.
- **99 is the max:** numbers stop at 99 and −99 (`80 + 30 → 99`, `−60 − 50 → −99`). No wrapping. The game tells you
  the first time it happens. Sandbox has optional **999** and **9999** modes (numbers stop at ±999 / ±9999).
  Negative numbers show a minus sign and a dashed ring.
- Reading a token: **color = size**, **circle ring = even**, **squared ring = odd**, **dashed ring = negative**.
  Colors run from **deep red** (most negative) through orange to a **faint yellow** at −1; **0 is the only white**
  (grey while the CPU is off); 1 starts the **greens**, then **blues**, then **purples** for the biggest numbers.
  Each color covers a tenth of the range (10 numbers in normal play, 100 in 999 mode, 1000 in 9999 mode). Raw numbers straight from a
  glitch flicker a little; numbers a tool made are steady.

### Tools

| Tool | What it does |
|---|---|
| Stream | moves numbers. Drag to draw; start on a glitch to pull |
| Add | adds whichever 2 or 3 sides are connected (A left, B right, C back). Tip: a connected side waits for its number, but if you connect the third trace late, the early two-number sum may already be on its way; delete and redraw the output trace to clear it |
| Multiply | A × B |
| Subtract | A − B (can go below zero). **T** flips it to B − A. The live sum shows above the chip (e.g. `64 − 3 = 61`) |
| Factorial (new in 1.1) | one number in from the back: **n!** = n × (n − 1) × … × 1 (`4 → 24`, `0 → 1`; `5! = 120` stops at 99). A negative number has no answer: the chip waits (red frame, `n<0`) until you feed it 0 or more |
| Exponent (new in 1.1) | **A^B**: A to the power of B (`5, 2 → 25`). **T** swaps A and B (`→ 32`). Results stop at the max. A negative power has no whole answer: the chip waits (red frame) |
| Combine | glues A then B (`1 ‖ 1 → 11`, `4 ‖ 7 → 47`; stops at 99). **T** flips to B then A. Negatives: the sizes are glued, and the result is negative if exactly one input is (`−4 ‖ 7 → −47`) |
| Sum | one number in from the back: **sums the digits** again and again until one digit is left (`99 → 18 → 9`, `47 → 11 → 2`, `−47 → −2`, `0 → 0`). Shown as √ on the chip |
| Mirror | one number in from the back: flips its digits (`37 → 73`, `10 → 1`) |
| +1 / −1 | one number in from the back: adds or takes away 1 (**T** switches) |
| Repeater ⚡ | one in, one out: increases the stream rate (sends every number out twice). Glitched numbers stay raw |
| Negate | one number in from the back: −x |
| Splitter | one in, out left / right / front in turns (2 or 3 outputs, whichever are connected) |
| Wormhole (new in 0.9) | a linked pair: an **entrance** and an **exit** 1–4 squares straight ahead of it, facing the same way (so up to 3 squares in between). Numbers go into the entrance's back and come out of the exit's front, skipping the squares in between, so a stream can hop over other streams and tools. Press **7**, **R** to aim it, click the entrance, then click one of the lit squares for the exit (**Esc** or right click cancels). One entrance, one exit. Deleting either end deletes both; R doesn't turn a placed wormhole (delete it and place it again). It just moves numbers: a raw number stays raw. Replaces the Merger and Router of 0.8 |

**Keys:** the in-game **⌨ CONTROLS** panel (top right, or Settings → CONTROLS) lists every key, grouped:

| Group | Keys |
|---|---|
| Tools | **1**–**0**: Stream, Add, Multiply, Subtract, Splitter, Factorial, Wormhole, Combine, Repeater, Mirror · **M** Exponent · **N** Negate · **B** +1/−1 · **V** Sum (Z, X and C are no longer used) · **Q** copy the tool under the cursor (same facing and T setting) · **T** switch a tool's mode · **R** rotate · **Delete** / **Backspace** delete tool |
| Building | Left drag: draw streams / place · Right click (drag): delete, or on empty floor drop the tool · **Shift** + right click: delete a whole stream · Click a tool (none in hand): select it · Wormhole (7): click the entrance, then a lit square for the exit · **Ctrl+Z** undo (up to 50 steps; also the ↶ UNDO button) · **Ctrl+Y** or **Ctrl+Shift+Z** redo |
| Camera | **W A S D** / arrows, middle drag (left drag with no tool): pan · wheel, **+** / **−**: zoom · **F** back to the CPU |
| Other | **Space** pause · **Esc**: drop the tool / deselect → close a panel → open Settings · **G** fold the goals · **K** sound · **H** how to play |

**Undo** covers what you build: placing, deleting (one square, a drag, or a whole line), rotating, T switches,
Q-copied placements and Clear floor. It only changes the layout: numbers that were on a restored trace don't come
back, goals and corner progress don't change, and the digits the game draws are never undone. A wormhole pair is
undone and redone as one. A new board (new game, next stage, sandbox) starts a fresh history.

## Phones and tablets (1.2)

On a touch screen the game shows touch controls (they appear on phones / tablets, or after the first touch on a
touch laptop; mouse and keyboard play is unchanged):

- **Move / zoom:** drag one finger to move the board, pinch to zoom (same zoom limits as the mouse wheel).
- **Streams:** pick STREAM, tap the square where it starts, then the square where it ends: a preview of the route
  appears (the same routing and rules as drawing with the mouse). Tap squares in between to bend it (tap a bend again
  to drop it). Tap **✓** to build it (one UNDO takes the whole stream back) or **✗** to cancel. A red preview is blocked
  and ✓ is greyed out.
- **Tools:** tap a tool in the toolbar (it scrolls sideways on small screens), then a square. Tap the tool again to put
  it down.
- **Buttons** (bottom left, at least 44 px): **⟳ ROTATE** (the machine you just placed or tapped), **T** (same as the T
  key), **✕ DELETE** (then tap what to remove; tap again to stop), **↶ UNDO**, **↷ REDO**.
- **Delete a whole stream:** in Delete mode, hold a finger on a stream for half a second (it glows red) to remove all
  of it, like Shift + right-click on a computer. One UNDO brings it back.
- **Zoom:** on touch a pinch can zoom out until the whole board fits the screen.

### Phones (1.2.1)

On a phone (a touch screen whose short side is under 600 px, either way up) the screen is kept for the board:

- **☰ menu** (top right) instead of the six top buttons: PAUSE / RESUME, SETTINGS, HELP?, CONTROLS, FULL SCREEN and
  CLEAR BOARD (it still asks first). Tap outside the menu to close it. UNDO / REDO are in the bottom touch row.
- **Slim goal bar** instead of the STAGE and CORNERS panels: the stage, how many levels are live, a dot per level and
  the current target (for example `STAGE 1/3 0/4 ●○○○ L1: 0 → TOP PIN`). Tap it for the full goal list and the corners;
  tap again to fold it away.
- **Shorter touch row:** ROTATE / T / DELETE / UNDO / REDO are 44 px tall.
- **Full screen:** ☰ → FULL SCREEN uses the browser's full screen where it has one (Android Chrome, iPad). iPhone Safari
  only lets videos go full screen, so there it explains how to **Add to Home Screen** (Share → Add to Home Screen);
  opened from the Home Screen, Numberz runs without the browser bars (`public/manifest.webmanifest`, icons in
  `public/icons/`).
- Tablets and computers keep the full layout.

## Sandbox

Open it from the title screen: **SANDBOX CHALLENGE** (Settings → MAIN MENU gets you back there; it's also offered after
finishing stage 3). You choose: CPU size (3×3 to 8×8), how many glitches (8–40), all tools or earn them at the corners,
tools to leave out (handicaps), negative numbers on/off (ON also gives a new sandbox 1 or 2 negative glitches, −1 to −9,
alongside at least two 1s), **MAX NUMBER 99, 999 (HARDER) or 9999 (EXTREME)**, and a seed.
**CONTINUE** reopens your last sandbox.
Goals are made from the board's glitches with the tools you left in. Glitches feed all 4 sides.
A new sandbox opens with the draw-out (every glitch writes its number); click or press a key to skip it.

## Privacy page

`public/privacy.html` is the privacy statement (no contact line). It is copied into `dist/` by the build and opens at
**/privacy** (title screen and Settings link to it): in `npm run dev` / `npm run preview` through a small rule in
`vite.config.ts`, and on Railway through `public/serve.json`, which `serve` reads from `dist/` (it sends /privacy to the
page and every other unknown path to the game, which is what `--single` used to do).

## Put it online (Railway)

See **DEPLOY-RAILWAY.md** for a step-by-step guide (GitHub upload → Railway → your own domain).
In short: Railway runs `npm run build` and then `npm start`, which serves the `dist` folder on Railway's `$PORT`
with the small `serve` package (rules in `dist/serve.json`, see Privacy page). (`npm start` is for Railway/Linux; on Windows use `npm run preview` to try the built game.)
When you upload to GitHub, drag in the **`src`, `tests`, `scripts` and `public` folders** as well as the loose files
(a first try failed because `src` was missing).

## For developers / other AI tools

- Stack: Vite + TypeScript + HTML Canvas 2D. No framework, no backend.
- Naming: the game says **glitch**; the code and save files still say `well` (same thing).
- `npm run typecheck` · `npm test` (Vitest unit tests: the 99 / 999 cap, belts, every tool's math incl. the 0.5 tools, T order flips and rounding, the Repeater, Shift + right-click line delete, the story goal check against the tool lineup (`tests/goals.test.ts`), 0.4, 0.5 and 0.6 save migration (Digit Sum → Root; 0.7 keeps older glitch layouts), the 0.7 Stage 1 start (? glitches, the 0 above the CPU and its loop), the draw-out digits (one stroke each, laid on free floor, filled, deletable), the password, the color gradient (±99 and ±999), short tooltips, the 0.6 hotkey map, the Esc order, the 0.8 4 and 7 digits, glitch spacing, undo / redo, the exact Q copy, scoring + bests, the 0.7 → 0.8 save, the 0.9 Wormhole (transport, range, pair delete, undo, Q, scoring), the 0.9 hotkeys and toolbar order, the 0.8 → 0.9 save (Mergers / Routers → streams), the 1.0 wording (Stream / Sum), no-glow settings, v9 saves, the 1.2.1 phone items (`tests/v121.test.ts`: compact layout, ☰ menu, goal bar, shorter touch row, touch zoom limit, full screen detection, manifest + icons served next to /privacy, Delete-mode long-press as one undo step, portrait title tint), the 1.2 touch controls (`tests/v12.test.ts`: tap vs pan vs pinch, the tap-route state machine and its route check, ✓ as one undo step, tools / delete / rotate by tap, the touch button layout), the 1.1 items (`tests/v11.test.ts`: Exponent, Factorial, toolbar order, v10 saves turning old Dividers / Squares / Cubes into streams, the 9999 mode, negative sandbox glitches and goal reachability, the calculator's tool math, the Konami code, the /privacy route incl. a real `serve-handler` run, no names in the source), the opening zoom centre, the new sound names, the digit sum incl. negatives, settings, the raw-number rule, corner unlock ladders, stages and the checklist, glitches, sandbox, saves) ·
  `npm run build` (static files in `dist/`) · `npm run play-test` (plays stage 1 with corner unlocks on a fixed seed in headless Chrome with real mouse/keyboard input, checks the password gate, the title screen, the Stage 1 ? glitches and the 0 loop, the draw-outs (Stage 1 reveal, stages 2 and 3, a new sandbox mid-animation / finished / skipped, camera easing back), tooltips fitting their text, both panels folding, the color gradient, centered tips with highlights, the RAW-refused alert, UI size, stages 2–3, a negative number, a wormhole carrying one stream over another (lit exit squares, R / Q / delete / undo), select + rotate, the 0.9 hotkeys + toolbar order, the 0.9 sounds (startup, power-up, build-up → payoff), Sum 99 → 9, Esc → Settings, the help keys, the Delete key, the 0.5 tools (toolbar with the Repeater, Subtractor live equation + T flip, Combine → Mirror → Repeater, Repeater rate), Shift + right-click, the folded goals panel, hidden sandbox corners, the 99 cap notice, the sandbox in 999 mode, the 0.8 items (white glitches, the new 4 and 7 drawing out, equal folded panels, UNDO button + Ctrl+Z / Ctrl+Y, the Controls panel, the results card with stars, the exact Q copy) sandbox Continue after the menu and a reload, no glow, the CPU centred at the end of the opening zoom, the 1.1 items (toolbar order + M/6 keys, Exponent and Factorial tooltips and on the floor, = only zooming, the Konami code + calculator tool buttons, the Help teaser, button rows aligned with the panels at 6 widths, the privacy page + links, a 9999 sandbox with negative glitches), the 1.2 touch runs (simulated touch at 390×844, 844×390, 768×1024 and 1280×800: touch buttons, tap-route preview with ✓ / ✗, ✗ cancel, a red invalid route, ✓ as one undo step, UNDO / REDO, DELETE, tool placing + ROTATE, drag pan, pinch zoom and its limit, touch help), the 1.2.1 phone runs (portrait title tint at 390 and 360 wide, the welcome popup and every panel fitting 360 px, the ☰ menu and each item, tap-outside close, the goal bar, the 44 px touch row, full screen and the Home Screen tip, the manifest, long-press whole-stream delete + undo, zoomed all the way out at ~60 fps, phone landscape, desktop unchanged), and a stress test, and writes `r11-*` / `r12-*` screenshots to `../screenshots`; needs Chrome installed).
- Code map: `src/game/world.ts` (the simulation, fixed 60 ticks/s), `render.ts` (drawing only), `input.ts` (incl. the two-click wormhole placing and the 1.2 touch path), `touch.ts` (1.2 gestures + tap-to-route streams), `src/ui/touchlayout.ts` (where the touch buttons and ✓ / ✗ go), `src/ui/mobilehud.ts` (1.2.1 phone layout, goal bar text, touch zoom limit, full screen detection), `undo.ts` (undo / redo history), `score.ts` (time / parts / area, par, stars, bests),
  `numbers.ts` (cap + color gradient), `drawout.ts` (glitch digit strokes + the draw-out animation), `access.ts` (title-screen password), `audio.ts` (procedural Web Audio music + effects), `src/ui/wordmark.ts` (LED logo font), `sprites.ts` (cached token pictures), `save.ts` (localStorage format),
  `settings.ts`, `rain.ts`, `src/ui/hud.ts`, `src/game/board.ts` (fixed stage glitches placed by seed, the Stage 1 0 and its loop, sandbox wells + goals), `src/data/stages.json` (stage names, goals, wells, hints, flow window, hold time, well spacing), `src/data/upgrades.json` (corner tool-unlock ladders).

## Title-screen background (1.1.1)

The title screen has a looping background video (a black cat with glowing green eyes, green matrix rain) behind the
logo and menu. The files are in `public/splash/` and are copied into `dist/splash/` by the build. It only plays on the
title screen: starting Story or Sandbox pauses and unloads it. If your device is set to reduce motion, or the video
can't play, a still picture (the poster) shows instead.
