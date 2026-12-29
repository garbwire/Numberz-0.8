/**
 * Automated play-test + screenshots for Numberz 1.1 (title screen, story stages, corner tool unlocks, tools, sandbox).
 *
 * 1.1 adds: Exponent (M, A^B, T swaps) replacing Square + Cube and Factorial (6, n!) replacing Divide, the new toolbar
 * order (… 5 Splitter 6 Exponent … 0 Mirror · M N B V), the calculator opened by the Konami code (↑↑↓↓←→←→ A B; = only
 * zooms) with its tool buttons, the Help teaser, the 9999 sandbox mode, negative sandbox glitches, the /privacy page with
 * links on the title screen and in Settings, and the top-right button rows exactly as wide as the goals / corners panels.
 *
 * 1.0 adds: short consistent wording (Trace → Stream, Root → Sum), equal-size main-menu buttons, a sandbox
 * continue/new-sandbox path, the glow effect and setting removed, and the opening zoom centred on the CPU in the
 * visible play area. Keeps the 0.9 Wormhole, hotkeys and sounds.
 *
 * 0.9 adds: the Wormhole (7) replacing the Merger and the Router (entrance click, lit exit squares, a stream carried over
 * another, R / Q / delete / undo on the pair), the 0.9 hotkeys (7 Wormhole, 8 Combine, V Sum, B +1/−1; no Z), and the new
 * sounds (startup, CPU power-up, final-connection build-up + payoff) read from window.__numberz.audio.played.
 *
 * 0.7 adds: the "Sunday" password on the title screen, glitches (the game's new name for wells) that flicker,
 * Stage 1's "?" glitches with the 0 above the CPU in its own "0" loop, the draw-out (every glitch traces its own
 * number when a board starts; a click or key skips it), the new red → white → green → blue → purple colors, short
 * tooltips that fit their text, the goals panel folded on a new game, the corner panel's own fold button and the
 * hidden calculator (= three times quickly). The digit traces are removed (like a player would, with
 * Shift + right-click / a script for the rest) before the planned builds.
 *
 * 0.6 adds: the new toolbar / hotkey order (1–0 then N B V C X Z), Add (renamed Adder), Root (digital root, 99 → 9),
 * the Delete key for the delete tool, K to mute, and Esc opening Settings when nothing else is going on.
 * 0.5 adds: the new corner lineup (Multiplier from EVEN, Digit Sum, Mirror, +1/−1, Repeater, Combine, Square + Cube),
 * the Adder's built-in third input, the live equation + T order flip on the Subtractor / Combine, round ↓/↑ on the
 * Divider, the foldable goals panel (G), Shift + right-click line delete, hidden corners in an all-tools sandbox,
 * UI sizes SMALL / NORMAL (default) / LARGE, and the nearest-well arrow kept clear of the welcome tip.
 *
 * 0.4 adds: the title screen (STORY MODE / SANDBOX CHALLENGE / SETTINGS), stage-1 wells hidden as 0 until L1,
 * the centered tips with glowing tool + board highlights, the big RAW-refused alert, the 99 cap notice,
 * the UI size setting, sound (M mutes), select + R rotate, and sandbox 999 mode.
 *
 * Starts the Vite dev server, opens the game in headless Chrome on a FIXED board seed (?seed=...), and PLAYS
 * stage 1 with real mouse and keyboard input (tool keys, R to rotate, click to place, drag to draw traces,
 * right-click to delete):
 *   L1  the raw 0 into the top pin (switches the CPU on, wakes the corners, unlocks the Adder)
 *   L2  1 + 2 = 3        L3  3 + 5 = 8
 *   TOP-LEFT corner: 2 + 8 = 10 (EVEN ×5 → Multiplier), then swap the 2 for a 3: 3 + 8 = 11 (ODD ×10 → Digit Sum)
 *   L4  4 + 5 + 6 = 15 with one Adder (third number in its back pin)
 * then holds the stage, checks the stage 2 board (bigger CPU, fixed wells, 2 outputs, corner progress kept),
 * looks at the stage 3 board, builds a negative number and a wormhole carrying one stream over another, opens a sandbox from
 * Settings, checks save/reload and the old-save notice, and runs a many-tokens stress test.
 * Routes are planned by a small path finder from the board's real well positions.
 *
 * Waiting: the game runs in real time for a moment, then long waits are shortened by calling the same
 * simulation step the game uses (world.step()) faster than real time; nothing else is skipped.
 * Shortcut (said in the output): stage 3's subtractor/wormhole unlocks and the new-tool demos are granted by setting corner tiers.
 *
 * Run:  npm run play-test        (needs Google Chrome or Chromium installed; set CHROME_PATH if needed)
 */
import { createServer, preview } from 'vite';
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.resolve(root, '..', 'screenshots');
// v1.3.2: `--no-shots` (or NO_SHOTS=1) runs every check without writing any screenshot
const NO_SHOTS = process.argv.includes('--no-shots') || process.env.NO_SHOTS === '1';
if (!NO_SHOTS) mkdirSync(outDir, { recursive: true });

const chromePaths = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const executablePath = chromePaths.find((p) => existsSync(p));

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
// --preview runs the browser against the built dist (run npm run build first); the dev server still supplies test modules
const pv = process.argv.includes('--preview') ? await preview({ root, logLevel: 'error', preview: { port: 5196, strictPort: true } }) : null;
const url = (pv ?? server).resolvedUrls.local[0];
console.log(pv ? 'preview (built dist):' : 'dev server:', url);
const board = await server.ssrLoadModule('/src/game/board.ts');
const drawoutMod = await server.ssrLoadModule('/src/game/drawout.ts');

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// ---------------------------------------------------------------- planning (pure grid math, no game state)
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;
const opp = (d) => (d + 2) % 4, leftOf = (d) => (d + 3) % 4, rightOf = (d) => (d + 1) % 4;
const K = (x, y) => `${x},${y}`;

/** Tiny binary heap (by .c) for the path finder. */
class Heap {
  a = [];
  get length() { return this.a.length; }
  push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].c <= a[i].c) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  shift() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].c < a[m].c) m = l; if (r < a.length && a[r].c < a[m].c) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
}
/** Shortest route (few turns) from a square next to the well to `goal`, avoiding `blocked`. */
function route(well, goal, blocked) {
  const best = new Set();
  const q = new Heap();
  for (let d = 0; d < 4; d++) {
    const x = well.x + DX[d], y = well.y + DY[d];
    if (blocked.has(K(x, y))) continue;
    q.push({ x, y, d, c: 0, prev: null });
  }
  while (q.length) {
    const n = q.shift();
    const key = K(n.x, n.y) + ',' + n.d;
    if (best.has(key)) continue;
    best.add(key);
    if (n.x === goal.x && n.y === goal.y) {
      const pts = [];
      for (let m = n; m; m = m.prev) pts.unshift([m.x, m.y]);
      return pts;
    }
    for (let d = 0; d < 4; d++) {
      if (d === opp(n.d)) continue;
      const x = n.x + DX[d], y = n.y + DY[d];
      if (Math.abs(x) > 34 || Math.abs(y) > 34 || blocked.has(K(x, y)) || best.has(K(x, y) + ',' + d)) continue;
      q.push({ x, y, d, c: n.c + 1 + (d === n.d ? 0 : 0.6), prev: n });
    }
  }
  return null;
}

/**
 * A build feeding a CPU square (`ax`,`ay`) from direction `out` (pointing away from the CPU):
 * machine 4 squares out, facing the CPU; A / B on its sides, C behind it; output trace on squares 3, 2, 1.
 */
function layout(ax, ay, out) {
  const at = (k) => ({ x: ax + DX[out] * k, y: ay + DY[out] * k });
  const face = opp(out), m = at(4);
  return {
    m, face, target: [ax, ay],
    A: { x: m.x + DX[leftOf(face)], y: m.y + DY[leftOf(face)] },
    B: { x: m.x + DX[rightOf(face)], y: m.y + DY[rightOf(face)] },
    C: at(5), outs: [at(3), at(2), at(1)],
  };
}

function plan(seed) {
  const wells = board.generateWells(seed, 1);
  const blocked = new Set();
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) blocked.add(K(x, y));
  for (const w of wells) { blocked.add(K(w.x, w.y)); for (let d = 0; d < 4; d++) blocked.add(K(w.x + DX[d], w.y + DY[d])); }
  // 0.7: the 0's loop and the trace that continues it down to pin L1 (plus a margin) are taken
  const ring = board.zeroRing();
  const tail = ring[ring.length - 1];
  const l1pts = []; for (let y = tail[1] + 1; y <= -2; y++) l1pts.push([tail[0], y]);
  for (const [x, y] of [...ring, ...l1pts]) blocked.add(K(x, y));
  const used = new Set();
  const dist = (w, p) => Math.abs(w.x - p.x) + Math.abs(w.y - p.y);
  const go = (w, goal, lane = []) => {
    for (let d = 0; d < 4; d++) blocked.delete(K(w.x + DX[d], w.y + DY[d]));
    blocked.delete(K(goal.x, goal.y));
    for (const t of lane) blocked.delete(t);
    const r = route(w, goal, blocked);
    for (let d = 0; d < 4; d++) blocked.add(K(w.x + DX[d], w.y + DY[d]));
    blocked.add(K(goal.x, goal.y));
    if (!r) return null;
    for (const [x, y] of r) blocked.add(K(x, y));
    return r;
  };
  const why = (m) => { if (process.env.PLAN_DEBUG) console.log('plan', seed, m); return null; };
  const pick = (v, near) => {
    const w = wells.filter((w) => w.value === v && !used.has(w)).sort((a, b) => dist(a, near) - dist(b, near))[0];
    if (w) used.add(w);
    return w;
  };
  // reserve every machine area first
  const L = { L2: layout(1, 0, RIGHT), L3: layout(0, 1, DOWN), L4: layout(-1, 0, LEFT), TL: layout(-1, -1, UP) };
  for (const b of Object.values(L)) for (const t of [b.m, b.A, b.B, b.C, ...b.outs]) blocked.add(K(t.x, t.y));
  const builds = [];
  // L1: continue the 0's loop from its tail straight down to the top pin
  used.add(wells.find((w) => w.value === 0));
  builds.push({ name: 'L1', routes: [{ from: { x: tail[0], y: tail[1] }, pts: l1pts, into: [0, -1] }] });
  const perms = (arr) => arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p]));
  /** Try every side order and well choice until all input routes fit (adding is commutative, so sides can swap). */
  const machine = (name, tool, b, values, sides) => {
    for (const order of perms(sides)) {
      const tryAt = (k, routes) => {
        if (k === values.length) return routes;
        const v = values[k], side = order[k];
        const cands = wells.filter((w) => w.value === v && !used.has(w)).sort((p, q) => dist(p, b[side]) - dist(q, b[side]));
        for (const w of cands) {
          const snap = new Set(blocked);
          used.add(w);
          const r = go(w, b[side]);
          if (r) {
            const res = tryAt(k + 1, [...routes, { from: w, pts: r, into: [b.m.x, b.m.y], side }]);
            if (res) return res;
          }
          used.delete(w);
          blocked.clear(); for (const t of snap) blocked.add(t);
        }
        return null;
      };
      const routes = tryAt(0, []);
      if (routes) {
        routes.push({ from: b.m, pts: b.outs.map((t) => [t.x, t.y]), into: b.target });
        return { name, machine: { tool, x: b.m.x, y: b.m.y, face: b.face }, routes };
      }
    }
    return why(name);
  };
  const l2 = machine('L2', 'adder', L.L2, [1, 2], ['A', 'B']); if (!l2) return null; builds.push(l2);
  const l3 = machine('L3', 'adder', L.L3, [3, 5], ['A', 'B']); if (!l3) return null; builds.push(l3);
  const tl = machine('TL', 'adder', L.TL, [8, 2], ['B', 'C']); if (!tl) return null; builds.push(tl); // 0.7: TL's A side (east) is the L1 trace's column
  // the swap: a 3-well routed to the same square the 2 used (the 2's last square gets deleted first)
  const twoSide = tl.routes.find((r) => r.from.value === 2).side;
  const w3 = pick(3, L.TL[twoSide]);
  if (!w3) return why('swap no 3');
  const r3 = go(w3, L.TL[twoSide]);
  if (!r3) return why('swap route');
  const swap = { from: w3, pts: r3, into: [L.TL.m.x, L.TL.m.y], cut: L.TL[twoSide] };
  const l4 = machine('L4', 'adder', L.L4, [4, 5, 6], ['A', 'B', 'C']); if (!l4) return null; builds.push(l4);
  return { seed, wells, builds, swap };
}

let P = null;
for (let s = 2026; s < 4000 && !P; s++) P = plan(s);
if (!P) { console.log('no buildable seed found'); process.exit(1); }
const B = Object.fromEntries(P.builds.map((b) => [b.name, b]));
console.log('seed', P.seed, P.builds.map((b) => `${b.name}: ${b.routes.filter((r) => r.from.value !== undefined).map((r) => r.from.value).join('+')}`).join(' | '));

// ---------------------------------------------------------------- browser
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
if (NO_SHOTS) {
  // every page (main page, contexts, popups) skips screenshots
  const proto = Object.getPrototypeOf(page);
  proto.screenshot = async () => Buffer.alloc(0);
}
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const N = (fn, arg) => page.evaluate(fn, arg);
const state = () => N(() => {
  const w = window.__numberz.world;
  return { stage: w.stage, mode: w.mode, seed: w.seed, reached: w.reached, live: [...w.liveNow], states: w.goals.map((_, i) => w.levelState(i)), current: w.current,
    complete: w.stageComplete, buildings: w.buildings.size, hub: w.hub.size, goals: [...w.goals], tick: w.tick, upTier: [...w.upTier], upCount: [...w.upCount],
    cornersOn: w.cornersOn, unlocks: [...w.unlocks], outputs: w.wellOutputs, tool: window.__numberz.input.tool, tip: window.__numberz.hud.tipOpen };
});
const tc = (x, y) => N(([x, y]) => window.__numberz.tileCenter(x, y), [x, y]);
const shot = async (name, keepMouse = false) => { if (NO_SHOTS) return; if (!keepMouse) await page.mouse.move(5, 450); await page.waitForTimeout(300); await page.screenshot({ path: path.join(outDir, name) }); console.log('  screenshot', name); };
const view = (x, y, scale) => N(([x, y, s]) => { const c = window.__numberz.camera; c.x = x; c.y = y; c.scale = s; }, [x, y, scale]);
const KEYS = { belt: '1', adder: '2', multiplier: '3', subtractor: '4', splitter: '5', repeater: '6', wormhole: '7', combine: '8', mirror: '9', exponent: '0',
  factorial: 'm', negate: 'n', incdec: 'b', root: 'v' };
async function arm(tool) {
  if ((await N(() => window.__numberz.input.tool)) !== tool) await page.keyboard.press(KEYS[tool]);
  if ((await N(() => window.__numberz.input.tool)) !== tool) throw new Error(`could not arm ${tool} (locked?)`);
}
async function face(dir) {
  for (let i = 0; i < 4; i++) {
    if ((await N(() => window.__numberz.input.rot)) === dir) return;
    await page.keyboard.press('r');
  }
}
async function place(tool, x, y, dir) {
  await frame([[x, y], [0, 0]]);
  await arm(tool); await face(dir);
  const [sx, sy] = await tc(x, y);
  await page.mouse.move(sx, sy); await page.mouse.click(sx, sy);
}
/** Real drag: press on the source square (well or machine), walk square by square, finish on the target. */
async function drag(from, pts, into) {
  await frame([[from.x, from.y], ...pts, into]);
  await arm('belt');
  const [sx, sy] = await tc(from.x, from.y);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (const [x, y] of [...pts, into]) {
    const [tx, ty] = await tc(x, y);
    await page.mouse.move(tx, ty, { steps: 2 });
  }
  await page.mouse.up();
}
/** Point the camera so these squares sit in the open middle of the screen (not under the HUD cards). */
async function frame(sq) {
  const xs = sq.map((p) => p[0]), ys = sq.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  // the open board area at the default NORMAL (1.25) UI size: left of the goals card, above the toolbar
  const scale = Math.min(40, 860 / (x1 - x0 + 3), 540 / (y1 - y0 + 3));
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
  await view(cx + (720 - 540) / scale, cy + (450 - 395) / scale, scale);
}
/** Esc only when something is armed / selected (in 0.6 a bare Esc opens Settings). */
async function disarm() { if (await N(() => { const i = window.__numberz.input; return !!i.tool || i.deleteMode || !!i.selected; })) await page.keyboard.press('Escape'); }
async function buildLevel(L) {
  if (L.machine) await place(L.machine.tool, L.machine.x, L.machine.y, L.machine.face);
  for (const r of L.routes) await drag(r.from, r.pts, r.into);
  await disarm();
}
/** Run until cond(state) or `max` game-seconds (a little real time first, then the same sim step, faster). */
async function runUntil(cond, max = 60, realFirst = 1) {
  await page.waitForTimeout(realFirst * 1000);
  let s = await state();
  let spent = realFirst;
  while (!cond(s) && spent < max && !s.complete) {
    await N(() => { const w = window.__numberz.world; for (let i = 0; i < 60 && !w.stageComplete; i++) w.step(); });
    spent += 1;
    s = await state();
  }
  await page.waitForTimeout(250);
  return state();
}
/** 0.7 draw-out: finish it now (like a click would) and wait for the camera to be free. */
async function settleDrawout() { await N(() => window.__numberz.skipDrawout()); await page.waitForTimeout(100); }
/** Remove every digit trace the draw-out laid (any trace touching a glitch other than the Stage 1 0), like Shift + right-click. */
const clearDigits = () => N(() => { const w = window.__numberz.world; const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; let n = 0;
  for (const g of [...w.buildings].filter((b) => b.type === 'well')) { if (w.mode === 'story' && w.stage === 1 && g.value === 0) continue;
    for (let d = 0; d < 4; d++) { const b = w.get(g.x + DX[d], g.y + DY[d]); if (b && b.type === 'belt') n += w.removeBeltLine(b.x, b.y); } }
  return n; });
const digitInfo = () => N(() => { const w = window.__numberz.world; const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; let lines = 0, ok = 0;
  for (const g of [...w.buildings].filter((b) => b.type === 'well')) for (let d = 0; d < 4; d++) { const b = w.get(g.x + DX[d], g.y + DY[d]); if (b && b.type === 'belt') { lines++; if (b.token?.v === g.value || b.token === null) ok++; } }
  return { lines, ok, belts: [...w.buildings].filter((b) => b.type === 'belt').length }; });
const toolbarLocks = () => N(() => [...document.querySelectorAll('.toolbar button.tool')].map((b) => [b.querySelector('.tl')?.textContent, b.classList.contains('locked'), b.querySelector('.lock')?.textContent]));

// ---------------------------------------------------------------- old save notice + new game on the planned seed
await page.goto(url);
await N(() => { localStorage.clear(); localStorage.setItem('numberz.save.v2', JSON.stringify({ version: 2, seed: 5, buildings: [] })); });
await page.reload();
await page.waitForFunction(() => !!window.__numberz);
await page.waitForTimeout(400);
const toastTxt = await N(() => document.querySelector('.toasts')?.textContent ?? '');
check('an old v0.2 save is not loaded; the game starts fresh and says so', /STARTING FRESH/.test(toastTxt) && (await N(() => localStorage.getItem('numberz.save.v2'))) === null, toastTxt.slice(0, 90));

await N(() => localStorage.clear());
await page.goto(`${url}?seed=${P.seed}`);
await page.waitForFunction(() => !!window.__numberz);
await page.waitForTimeout(1200);
// ---------------------------------------------------------------- 1.2.3: no password; the title screen opens straight on the menu
const gate = await N(() => { const el = document.querySelector('.splash'); return { pw: !!el?.querySelector('.pw, .gate'), story: !!el?.querySelector('.story') && el.querySelector('.story').offsetParent !== null, sandbox: !!el?.querySelector('.sandbox') && el.querySelector('.sandbox').offsetParent !== null }; });
check('1.2.3 title screen: no password asked; STORY and SANDBOX are shown straight away', !gate.pw && gate.story && gate.sandbox, JSON.stringify(gate));
const splash = await N(() => { const el = document.querySelector('.splash'); return { open: window.__numberz.hud.splashOpen, logo: !!el?.querySelector('.logo canvas'), sub: el?.textContent?.includes('Math Matrix // BUILD 1.3.3'), btns: ['.story', '.sandbox', '.settings'].every((q) => !!el?.querySelector(q)), story: el?.querySelector('.story')?.textContent ?? '', sandbox: el?.querySelector('.sandbox')?.textContent ?? '', sizes: [...el.querySelectorAll('.menu .btn')].map((b) => { const r=b.getBoundingClientRect(); return { t: b.textContent.trim().slice(0,20), w: Math.round(r.width), h: Math.round(r.height) }; }) }; });
check('title screen: dot-matrix NUMBERZ logo, "Math Matrix // BUILD 1.3.3", STORY / SANDBOX / SETTINGS', splash.open && splash.logo && splash.sub && splash.btns && /STORY/.test(splash.story) && /SANDBOX/.test(splash.sandbox), splash.story + ' | ' + splash.sandbox);
check('1.0: main menu buttons are all the same width and height', splash.sizes.length >= 3 && splash.sizes.every((b) => b.w === splash.sizes[0].w && b.h === splash.sizes[0].h && b.w >= 300 && b.h >= 60), JSON.stringify(splash.sizes));
await shot('r11-n02-splash-menu.png');
// ---------------------------------------------------------------- 1.1.1: looping background video on the title screen
const vidInfo = () => N(() => {
  const v = document.querySelector('video.splashvideo');
  return { videos: document.querySelectorAll('video').length, paused: v ? v.paused : null, t: v ? +v.currentTime.toFixed(2) : null,
    src: v ? (v.currentSrc || '').split('/').pop() : null, sources: v ? [...v.querySelectorAll('source')].map((s) => s.getAttribute('src')) : [],
    poster: v ? v.poster.split('/').pop() : null, muted: v?.muted ?? null, loop: v?.loop ?? null, inline: v?.hasAttribute('playsinline') ?? null,
    fit: v ? getComputedStyle(v).objectFit : null, rain: !!document.querySelector('.splashrain') };
});
const v1 = await vidInfo(); await page.waitForTimeout(400); const v2 = await vidInfo();
check('1.1.1: title screen plays the looping muted background video (WebM first, then MP4; poster set; cover)',
  v1.videos === 1 && !v1.paused && v2.t !== v1.t && v1.muted && v1.loop && v1.inline && v1.fit === 'cover' && !v1.rain
  && v1.sources.join() === '/numberz/splash/splash.webm,/numberz/splash/splash.mp4' && v1.poster === 'splash-poster.webp', JSON.stringify({ v1, v2t: v2.t }));
for (const [w, h, name] of [[1920, 1080, 'r111-title-splash.png'], [1280, 800, 'r111-title-splash-narrow.png']]) {
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(500); await shot(name);
}
await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300);
await page.click('.splash .story');   // the first click also starts the sound
if (await page.$('.splash .menu.choice')) await page.click('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
await page.waitForTimeout(700);
let s = await state();
const vPlay = await vidInfo();
check('1.1.1: after STORY the title video is gone (paused + unloaded), no <video> left during play', vPlay.videos === 0, JSON.stringify(vPlay));
const audio = await N(() => ({ st: window.__numberz.audio.ctx?.state ?? 'none' }));
check('sound starts on the first click (Web Audio running)', audio.st === 'running', audio.st);
const snd0 = await N(() => [...window.__numberz.audio.played]);
check('0.9: a startup sound plays when the game begins', snd0.includes('startup'), snd0.join(' '));
check('new game uses the ?seed board: stage 1, CPU off, only the Trace unlocked', s.seed === P.seed && s.stage === 1 && !s.cornersOn && s.unlocks.join() === 'belt', `seed ${s.seed}`);
const wellsInGame = await N(() => [...window.__numberz.world.buildings].filter((b) => b.type === 'well').map((b) => ({ x: b.x, y: b.y, v: b.value })));
const minDist = Math.min(...wellsInGame.map((w) => board.distToHub(w.x, w.y, 3)));
check('stage 1 glitches: the fixed set 0,1,1,2,2,3,3,4,5,5,6,8 at seeded spots, none within 8 squares of the CPU',
  JSON.stringify(wellsInGame.map((w) => w.v).sort((a, b) => a - b)) === JSON.stringify([0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 8]) && minDist >= 8, `nearest ${minDist} squares`);
check('stage 1 goals 0 · 3 · 8 · 15', s.goals.join() === '0,3,8,15', s.goals.join());
const tip1 = await N(() => document.querySelector('.tipbox')?.textContent ?? '');
check('first-time S1L1 hint is shown (stream tool, connect the 0)', s.tip && /stream tool/i.test(tip1) && /hit \[1\]/.test(tip1) && /Connect the 0/.test(tip1), tip1.slice(0, 120));
const goalsFolded = await N(() => ({ set: window.__numberz.settings.goalsCollapsed, folded: document.querySelector('.card.goal')?.classList.contains('folded') }));
check('a new game starts with the stage goals panel folded', goalsFolded.set === true && goalsFolded.folded === true, JSON.stringify(goalsFolded));
const tipGeo = await N(() => { const r = document.querySelector('.tipbox').getBoundingClientRect(); return { cx: r.left + r.width / 2, w: r.width, fs: parseFloat(getComputedStyle(document.querySelector('.tipbox')).fontSize), hl: [...document.querySelectorAll('.toolbar .tool.hl')].map((b) => b.dataset.tool ?? b.textContent) }; });
check('the tip is a big centered panel and the Stream button is highlighted', Math.abs(tipGeo.cx - 720) < 4 && tipGeo.w >= 400 && tipGeo.fs >= 16 && tipGeo.hl.length === 1 && /STREAM|belt/i.test(tipGeo.hl[0]), JSON.stringify(tipGeo));
const hidden = await N(() => { const w = window.__numberz.world; const gs = [...w.buildings].filter((b) => b.type === 'well'); const z = gs.find((b) => b.value === 0);
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]; let ring = 0;
  for (const b of w.buildings) if (b.type === 'belt' && b.token?.v === 0) ring++;
  return { hidden: gs.filter((b) => w.glitchHidden(b)).length, total: gs.length, zero: [z.x, z.y], zeroHidden: w.glitchHidden(z), ring, belts: [...w.buildings].filter((b) => b.type === 'belt').length, outs: gs.filter((b) => b !== z).map((b) => b.out) }; });
check('stage 1 starts with 11 "?" glitches that pour nothing and the 0 straight above the CPU', hidden.hidden === 11 && hidden.total === 12 && !hidden.zeroHidden && hidden.zero.join() === '-1,-12' && hidden.outs.every((o) => o === null), JSON.stringify(hidden));
check('…inside a rectangle "0" of 0s (14 trace squares) whose tail points at pin L1', hidden.belts === 14 && hidden.ring >= 12, `${hidden.belts} squares, ${hidden.ring} zeros`);
const cam0 = await N(() => ({ s: window.__numberz.camera.scale, nav: window.__numberz.hud.navOpen }));
check('opening view: close on the CPU with the 0 above it in view, with the "WASD to move, mouse wheel to zoom" note', cam0.s >= 40 && cam0.nav, `zoom ${cam0.s}`);
await page.waitForFunction(() => !window.__numberz.camAnim, null, { timeout: 5000 }).catch(() => {});
const cpuC = await N(() => {
  const n = window.__numberz, h = n.world.hub, [sx, sy] = n.playAreaCenter();
  const [cx, cy] = n.camera.worldToScreen(h.x + h.size / 2, h.y + h.size / 2);
  return { cx, cy, sx, sy, dx: cx - sx, dy: cy - sy, w: n.camera.width, h: n.camera.height };
});
check('1.0: at the end of the opening zoom the CPU is centred in the visible play area', Math.abs(cpuC.dx) < 3 && Math.abs(cpuC.dy) < 3, JSON.stringify({ ...cpuC, dx: Math.round(cpuC.dx), dy: Math.round(cpuC.dy) }));
await shot('r11-02-cpu-centered-end-of-zoom.png');
await shot('r11-03-welcome-tip.png');
await page.waitForTimeout(300);
const arrowTip = await N(() => { const a = window.__numberz.arrowSeen.at; const r = document.querySelector('.tipbox').getBoundingClientRect(); return { a, r: [r.left, r.top, r.right, r.bottom] }; });
check('the Connect 0 arrow is drawn clear of the welcome tip (not behind it)', !!arrowTip.a && !(arrowTip.a[0] > arrowTip.r[0] - 20 && arrowTip.a[0] < arrowTip.r[2] + 20 && arrowTip.a[1] > arrowTip.r[1] - 20 && arrowTip.a[1] < arrowTip.r[3] + 20),
  JSON.stringify({ arrow: arrowTip.a?.map((v) => Math.round(v)), tip: arrowTip.r.map(Math.round) }));
await shot('r11-02-s1l1-centered-tip-highlights.png');
await page.keyboard.press('k');
const mute1 = await N(() => window.__numberz.settings.muted);
await page.keyboard.press('k');
const mute2 = await N(() => window.__numberz.settings.muted);
check('K mutes and unmutes (moved from M in 0.6; saved in settings)', mute1 === true && mute2 === false);
await view(0.5, 0.5, 24);
const lockedAtStart = await toolbarLocks();
check('14 tools; locked ones say where they unlock (Add: L1, Multiply: TL · EVEN, Wormhole: TR · 27, Repeater: BR · 64, Combine: BL · 81, Negate: BR · −47, 1.1: Factorial BL · 25, Exponent BL · 97)',
  lockedAtStart.filter((t) => t[0] !== 'DELETE').length === 14 && lockedAtStart.find((t) => t[0] === 'EXPONENT')?.[2] === 'BL · 25' && lockedAtStart.find((t) => t[0] === 'FACTORIAL')?.[2] === 'BL · 97' && lockedAtStart.find((t) => t[0] === 'ADD')?.[2] === 'L1' && lockedAtStart.find((t) => t[0] === 'MULTIPLY')?.[2] === 'TL · EVEN'
  && lockedAtStart.find((t) => t[0] === 'WORMHOLE')?.[2] === 'TR · 27' && lockedAtStart.find((t) => t[0] === 'REPEATER')?.[2] === 'BR · 64'
  && lockedAtStart.find((t) => t[0] === 'COMBINE')?.[2] === 'BL · 81' && lockedAtStart.find((t) => t[0] === 'NEGATE')?.[2] === 'BR · −47',
  lockedAtStart.map((t) => `${t[0]}:${t[2] || 'open'}`).join(' '));
await page.click('.tipbox .go');
await page.waitForFunction(() => !document.querySelector('.toasts')?.textContent, null, { timeout: 6000 }).catch(() => {});
await view(0.5, -5, 22);
await shot('r11-n03-stage1-start-question-glitches-and-0.png');
await view(0.5, 0.5, 24);

// right-click on an empty square drops the tool
await arm('belt');
const [ex, ey] = await tc(5, 5);
await page.mouse.click(ex, ey, { button: 'right' });
s = await state();
check('right-click on an empty square drops the tool', s.tool === null);

// ---------------------------------------------------------------- L1: raw 0 switches the CPU on
await buildLevel(B.L1);
s = await runUntil((st) => st.live[0], 20);
check('L1: the raw 0 into the top pin goes LIVE, switches the CPU on and unlocks the Adder', s.live[0] && s.reached === 1 && s.cornersOn && s.unlocks.includes('adder'), JSON.stringify(s.states));
const snd1 = await N(() => [...window.__numberz.audio.played]);
check('0.9: the CPU switching on (Stage 1 L1) plays the power-up sound (once)', snd1.filter((x) => x === 'powerup').length === 1, snd1.slice(-6).join(' '));
await page.waitForTimeout(400);
await shot('r11-n13-results-card-stars.png');
const rev = await N(() => { const w = window.__numberz.world; return { hidden: [...w.buildings].filter((b) => b.type === 'well' && w.glitchHidden(b)).length, shown: [...w.buildings].filter((b) => b.type === 'well').map((b) => w.wellValue(b)).sort((a, b) => a - b) }; });
check('after L1 goes LIVE the glitches reveal their real numbers', rev.hidden === 0 && rev.shown.join() === '0,1,1,2,2,3,3,4,5,5,6,8', rev.shown.join(','));
const s1draw = await N(() => window.__numberz.drawout);
check('…and the 11 revealed glitches draw their numbers out as traces (the 0 does not)', !!s1draw && s1draw.strokes >= 8 && s1draw.cells.every((c) => c.v !== 0), JSON.stringify(s1draw && { strokes: s1draw.strokes, vals: s1draw.cells.map((c) => c.v).join('') }));
// 1.2.2: the L2 tip waits until the glitches finish drawing themselves (the opening plays uncovered)
const heldTip = await N(() => ({ intro: window.__numberz.intro, tip: window.__numberz.hud.tipOpen, card: !!document.querySelector('.card.result') }));
check('1.2.2: while the glitches draw themselves after L1, the L2 tip and the results card are held back (opening uncovered)', heldTip.intro.on && heldTip.intro.held && !heldTip.tip && !heldTip.card, JSON.stringify(heldTip));
await page.waitForFunction(() => !window.__numberz.intro.on, null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(200);
const afterIntro = await N(() => ({ intro: window.__numberz.intro, card: !!document.querySelector('.card.result') }));
check('1.2.2: once the opening is over, the held results card appears', !afterIntro.intro.held && afterIntro.card, JSON.stringify(afterIntro));
s = await state();
const tip2 = await N(() => document.querySelector('.tipbox')?.textContent ?? '');
check('S1L2 tip appears at the start of level 2 and points at the corners', s.tip && /corners/i.test(tip2) && /unlock/i.test(tip2), tip2.slice(0, 100));
const res1 = await N(() => { const el = document.querySelector('.card.result'); const sc = window.__numberz.lastScore; const w = window.__numberz.world; return { mine: [...w.buildings].filter((b) => b.type === 'belt' && !b.auto).length, card: !!el, txt: el?.textContent ?? '', stars: el?.querySelector('.stars')?.textContent ?? '', sc, best: JSON.parse(localStorage.getItem('numberz.scores.v1') ?? '{}') }; });
check('0.8: L1 going live shows a results card: stars, this run vs best vs par for TIME / PARTS / AREA', res1.card && /THIS RUN/.test(res1.txt) && /BEST/.test(res1.txt) && /PAR/.test(res1.txt) && /TIME/.test(res1.txt) && /PARTS/.test(res1.txt) && /AREA/.test(res1.txt) && /^[★☆]{3}$/.test(res1.stars), res1.txt.slice(0, 160));
check('0.8: …the score counts only the player\'s parts (not the 0 loop the game drew) and the best is saved (numberz.scores.v1)', !!res1.sc && res1.sc.score.parts >= 1 && res1.sc.score.parts === res1.mine && !!res1.best['story:1:1'] && res1.sc.res.first, JSON.stringify({ ...res1.sc?.score, playerTraces: res1.mine }));
await page.waitForTimeout(1500);
await shot('r11-n04-stage1-reveal-drawout.png');
const hl2 = await N(() => [...document.querySelectorAll('.toolbar .tool.hl')].map((b) => b.textContent));
check('S1L2 tip: the Add button is highlighted', hl2.length === 1 && /^ADD\b|^ADD2/i.test(hl2[0]), hl2.join('|'));
await view(0.5, 0.5, 34);
await shot('r11-03-s1l2-corner-tip.png');
await page.click('.tipbox .go');
await settleDrawout();
// one digit removed for real (Shift + right-click on its first square), the rest by script
const d1 = await N(() => { const w = window.__numberz.world; const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  for (const g of [...w.buildings].filter((b) => b.type === 'well' && b.value !== 0)) for (let d = 0; d < 4; d++) { const b = w.get(g.x + DX[d], g.y + DY[d]); if (b?.type === 'belt') return [b.x, b.y, w.buildings.size]; } return null; });
if (d1) {
  await frame([[d1[0], d1[1]]]);
  const [hx, hy] = await tc(d1[0], d1[1]);
  await page.mouse.move(hx, hy); await page.keyboard.down('Shift'); await page.mouse.click(hx, hy, { button: 'right' }); await page.keyboard.up('Shift');
  await page.waitForTimeout(150);
}
const after1 = await N(() => window.__numberz.world.buildings.size);
check('a drawn digit is an ordinary trace: Shift + right-click removes the whole digit', !!d1 && d1[2] - after1 >= 5, d1 ? `${d1[2] - after1} squares removed` : 'no digit');
const cleared1 = await clearDigits();
console.log(`  (removed the other digit traces by script: ${cleared1} squares)`);
await view(0.5, 0.5, 24);
await page.hover('.toolbar button.tool:nth-child(3)'); // hover Multiply: tooltip says how to unlock it
await page.waitForTimeout(200);
await shot('r11-n05-tooltip-locked-tool.png', true);
const tipTxt = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
check('hovering a locked tool explains the unlock in one short line', /LOCKED: feed any even ×5 to the top-left corner/.test(tipTxt), tipTxt.slice(0, 120));
// 0.7: every tool tooltip fits its box (no text running out) and stays on screen
const tipFits = [];
for (const b of await page.$$('.toolbar button.tool')) {
  await b.hover(); await page.waitForTimeout(60);
  tipFits.push(await N(() => { const t = document.querySelector('.tooltip'); if (!t || getComputedStyle(t).display === 'none') return 'none'; const r = t.getBoundingClientRect();
    return t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 ? 'ok' : `${t.textContent.slice(0, 20)} ${t.scrollWidth}/${t.clientWidth} ${t.scrollHeight}/${t.clientHeight} ${Math.round(r.left)}..${Math.round(r.right)}`; }));
}
check('every toolbar tooltip (15) sizes to its text and stays on screen', tipFits.length === 15 && tipFits.every((f) => f === 'ok'), tipFits.filter((f) => f !== 'ok').join(' | '));
await page.hover('.toolbar button.tool:nth-child(14)'); await page.waitForTimeout(200);
await shot('r11-n06-tooltip-fits-text.png', true);
const tbFit = await N(() => { const r = document.querySelector('.toolbar').getBoundingClientRect(); return [r.left, r.right]; });
check('the 14-tool toolbar fits the window at the default NORMAL size', tbFit[0] >= 0 && tbFit[1] <= 1440, tbFit.map(Math.round).join('–'));

// raw numbers are refused: a raw 1 into the L2 pin (its goal is 3, but even a raw 3 would be refused)
const rawOk = await N(() => { const w = window.__numberz.world; const p = w.pins[1]; return w.hubWants(p.x, p.y, p.side, 3, false) === false && w.hubWants(p.x, p.y, p.side, 3, true) === true; });
check('the CPU refuses a raw 3 at L2 but takes a tool-made 3', rawOk);
// a real raw number into the L2 pin: the big centered alert + the toolbar flashes red
const rawSq = await N(() => { const w = window.__numberz.world; const p = w.pins[1]; const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  const bx = p.x + DX[p.side], by = p.y + DY[p.side], wx = bx + DX[p.side], wy = by + DY[p.side];
  w.addWell(wx, wy, 3); w.place('belt', bx, by, (p.side + 2) % 4, p.side, true); return [bx, by, wx, wy]; });
await page.waitForFunction(() => window.__numberz.hud.alertOpen, null, { timeout: 8000 }).catch(() => {});
const tAlert = Date.now();
const alert = await N(() => ({ open: window.__numberz.hud.alertOpen, text: window.__numberz.hud.alertText, flash: document.querySelector('.toolbar')?.classList.contains('flashbad'), r: (() => { const r = document.querySelector('.alert').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })() }));
check('a raw number at the CPU: big centered "RAW … REFUSED" alert and the toolbar flashes red', alert.open && /RAW 3 REFUSED/.test(alert.text) && alert.flash && Math.abs(alert.r[0] - 720) < 4 && Math.abs(alert.r[1] - 450) < 200, JSON.stringify(alert) + ' ' + await N(() => document.querySelector('.statusbar, .status')?.textContent ?? ''));
await shot('r11-04-raw-refused.png');
await page.waitForFunction(() => !window.__numberz.hud.alertOpen, null, { timeout: 10000 }).catch(() => {});
const alertMs = Date.now() - tAlert;
check('…it stays up about 4 seconds', alertMs > 3300 && alertMs < 5000, `${(alertMs / 1000).toFixed(1)} s`);
await N(([bx, by, wx, wy]) => { const w = window.__numberz.world; w.removeAt(bx, by); const wb = w.get(wx, wy); w.buildings.delete(wb); w.cells.delete((wx + 4096) * 8192 + (wy + 4096)); }, rawSq); // the test well goes away again

// ---------------------------------------------------------------- L2, L3
await buildLevel(B.L2);
s = await runUntil((st) => st.live[1], 120);
check('L2: 1 + 2 = 3 from an Adder goes LIVE while L1 keeps flowing', s.live[0] && s.live[1] && s.reached === 2, JSON.stringify(s.states));
await buildLevel(B.L3);
s = await runUntil((st) => st.live[2], 120);
check('L3: 3 + 5 = 8 goes LIVE', s.live.slice(0, 3).every(Boolean) && s.reached === 3, JSON.stringify(s.states));
// UI size: new players start on NORMAL (1.25); Settings → TEXT & UI SIZE → LARGE (and the CPU / wells stay readable zoomed far out)
const tbw0 = await N(() => document.querySelector('.toolbar').getBoundingClientRect().width);
const uiDefault = await N(() => window.__numberz.settings.uiScale);
await page.click('button.btn:has-text("SETTINGS")');
await page.waitForTimeout(200);
const uiNames = await N(() => [...document.querySelectorAll('.panel.settings .seg[data-k="uiScale"] button')].map((b) => `${b.textContent}=${b.dataset.v}${b.classList.contains('on') ? '*' : ''}`).join(' '));
check('UI size choices SMALL / NORMAL / LARGE; NORMAL (1.25) is the default', uiDefault === 1.25 && /SMALL=1\b/.test(uiNames) && /NORMAL=1\.25\*/.test(uiNames) && /LARGE=1\.5/.test(uiNames), uiNames);
await page.click('.panel.settings .seg[data-k="uiScale"] button[data-v="1.5"]');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const ui = await N(() => ({ v: getComputedStyle(document.documentElement).getPropertyValue('--ui').trim(), set: window.__numberz.settings.uiScale, tbw: document.querySelector('.toolbar').getBoundingClientRect().width, saved: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /setting/i.test(k)) ?? '') ?? '{}').uiScale }));
check('UI size LARGE: panels and labels scale up to 1.5× (saved); the toolbar grows but still fits the window', ui.set === 1.5 && ui.v === '1.5' && ui.tbw > tbw0 * 1.05 && ui.tbw <= 1440 && ui.saved === 1.5, `toolbar ${tbw0.toFixed(0)} → ${ui.tbw.toFixed(0)} px`);
await view(0.5, 1.2, 30);
await shot('r11-05-ui-large.png');
await view(0.5, 0.5, 9);
await shot('r11-06-ui-large-zoomed-out.png');
await page.click('button.btn:has-text("SETTINGS")');
await page.waitForTimeout(200);
await page.click('.panel.settings .seg[data-k="uiScale"] button[data-v="1.25"]');
await page.keyboard.press('Escape');

// ---------------------------------------------------------------- the top-left corner: EVEN ×5 then ODD ×10
await buildLevel(B.TL);
s = await runUntil((st) => st.upTier[0] >= 1, 120);
check('TOP-LEFT corner: 2 + 8 = 10 (EVEN) ×5 unlocks the Multiplier', s.upTier[0] === 1 && s.unlocks.includes('multiplier'), `tier ${s.upTier[0]}, count ${s.upCount[0]}`);
check('…and then the corner wants ODD (tiers go in order): 10s are refused now', (await runUntil(() => false, 3, 0.5)).upCount[0] === 0);
// swap the 2 for a 3: delete the last square of the 2's trace, draw the 3's trace into the same pin
await frame([[P.swap.cut.x, P.swap.cut.y], [0, 0]]);
const [qx, qy] = await tc(P.swap.cut.x, P.swap.cut.y);
await page.mouse.click(qx, qy, { button: 'right' });
await drag(P.swap.from, P.swap.pts, P.swap.into);
await disarm();
// the 10s already made (in the adder and on its output trace) are now refused by the corner and jam it:
// like a player would, delete the adder and its output trace, then put them back
const tlb = B.TL;
const outSq = tlb.routes[tlb.routes.length - 1];
await frame([[tlb.machine.x, tlb.machine.y], ...outSq.pts]);
for (const [x, y] of [[tlb.machine.x, tlb.machine.y], ...outSq.pts]) { const [dx, dy] = await tc(x, y); await page.mouse.click(dx, dy, { button: 'right' }); }
await place('adder', tlb.machine.x, tlb.machine.y, tlb.machine.face);
await drag(outSq.from, outSq.pts, outSq.into);
await disarm();
s = await runUntil((st) => st.upTier[0] >= 2, 150);
if (s.upTier[0] < 2 || process.env.PT_DEBUG) console.log('  TL debug', JSON.stringify(await N(([pts, m]) => { const w = window.__numberz.world; const b = w.get(m.x, m.y);
  return { swap: pts.map(([x, y]) => { const q = w.get(x, y); return q ? `${q.type[0]}${q.dir}${q.inDir}${q.token ? ':' + q.token.v : ''}` : '-'; }).join(' '), m: b ? { t: b.type, dir: b.dir, a: b.a, b: b.b, c: b.c, out: b.out } : null, up: [...w.upCount] }; }, [P.swap.pts, B.TL.machine])), JSON.stringify(P.swap.from));
check('TOP-LEFT tier 2: 3 + 8 = 11 (ODD) ×10 unlocks Root', s.upTier[0] === 2 && s.unlocks.includes('root'), `tier ${s.upTier[0]}`);
await view(2.2, 0.9, 100);
await shot('r11-24-corner-unlocks.png');

// ---------------------------------------------------------------- L4 with one Adder taking 3 numbers, then the hold
await buildLevel(B.L4);
// while the third trace was being drawn, the Adder already summed the first two (e.g. 4 + 5 = 9) and that early
// number now jams the pin. Like a player would: delete the Adder and its output trace and put them back.
s = await runUntil((st) => st.current === -1, 12);
if (s.current !== -1) {
  const l4 = B.L4, l4out = l4.routes[l4.routes.length - 1];
  await frame([[l4.machine.x, l4.machine.y], ...l4out.pts]);
  for (const [x, y] of [[l4.machine.x, l4.machine.y], ...l4out.pts]) { const [dx, dy] = await tc(x, y); await page.mouse.click(dx, dy, { button: 'right' }); }
  await place('adder', l4.machine.x, l4.machine.y, l4.machine.face);
  await drag(l4out.from, l4out.pts, l4out.into);
  await disarm();
  console.log('  (L4: the early two-input sum jammed the pin; the Adder + output trace were rebuilt once)');
}
s = await runUntil((st) => st.current === -1, 150);
if (s.current !== -1 || process.env.PT_DEBUG) console.log('  L4 debug', JSON.stringify(await N(([x, y]) => { const w = window.__numberz.world; const m = w.get(x, y); const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  return { type: m?.type, dir: m?.dir, a: m?.a, b: m?.b, c: m?.c, out: m?.out, slots: m ? w.adderSlots(m) : null, around: [0, 1, 2, 3].map((d) => { const n = w.get(x + DX[d], y + DY[d]); return n ? `${d}:${n.type} dir${n.dir} in${n.inDir} tok${n.token?.v ?? '-'}` : `${d}:-`; }) }; }, [B.L4.machine.x, B.L4.machine.y])), JSON.stringify(B.L4.routes.map((r) => [r.from.value ?? 'm', r.side, r.pts.slice(-2)])));
check('L4: 4 + 5 + 6 = 15 from one Adder (third number in the back, no upgrade) — all 4 streams LIVE together', s.current === -1, JSON.stringify(s.states));
await view(0.5, 0.5, 24);
await shot('r11-26-stage1-all-live.png');
s = await runUntil((st) => st.complete, 12, 0);
check('stage 1 complete after holding all streams', s.complete);
const snd2 = await N(() => [...window.__numberz.audio.played]);
{ const b = snd2.lastIndexOf('buildup'), p = snd2.lastIndexOf('payoff');
  check('0.9: the final connection plays the build-up, then the big payoff when the stage completes', b >= 0 && p > b && !snd2.slice(b, p).includes('live'), snd2.slice(-8).join(' ')); }
await page.waitForSelector('.panel.level .go', { timeout: 5000 });
const lvlTxt = await page.textContent('.panel.level');
check('stage-complete panel says glitches now feed 2 sides', /2 sides/.test(lvlTxt) && /glitch/i.test(lvlTxt));
await page.click('.panel.level .go');
await page.waitForTimeout(1200);
const s2draw = await N(() => window.__numberz.drawout);
check('stage 2 starts with the draw-out: the camera pulls back and the glitches draw their numbers', !!s2draw && s2draw.strokes >= 11 && (await N(() => window.__numberz.camera.scale)) <= 40, JSON.stringify(s2draw && { strokes: s2draw.strokes, laid: s2draw.laid }));
await settleDrawout();
const dig2 = await digitInfo();
check('…a click skips it: every digit is finished at once, filled with its glitch number', dig2.lines >= 11 && dig2.ok === dig2.lines, JSON.stringify(dig2));
await clearDigits();

// ---------------------------------------------------------------- stage 2 board
s = await state();
const st2 = await N(() => [...window.__numberz.world.buildings].filter((b) => b.type === 'well').map((b) => b.value).sort((a, b) => a - b));
check('stage 2: 4×4 CPU, goals 14·24·35·3·48·63·90·99, fixed glitches, fresh board (digits removed)',
  s.stage === 2 && s.hub === 4 && s.goals.join() === '14,24,35,3,48,63,90,99' && st2.join() === '1,1,2,2,3,3,4,4,5,5,6,7,7,8,9,9' && s.buildings === 1 + st2.length, `goals ${s.goals.join(',')}`);
check('stage 2: glitches feed 2 sides; corner progress and unlocks carried over', s.outputs === 2 && s.upTier[0] === 2 && s.unlocks.includes('multiplier') && s.unlocks.includes('root'), `outputs ${s.outputs}, tiers ${s.upTier}`);
await view(0.5, 0.5, 15);
await shot('r11-22-stage2-board.png');

// save + reload continues stage 2
await N(() => window.__numberz.save());
await page.reload();
await page.waitForTimeout(1000);
const contLabel = await N(() => document.querySelector('.splash .story')?.textContent ?? '');
check('1.2.3: after a reload the title screen shows the menu straight away (no password)', (await N(() => !!document.querySelector('.splash .story') && document.querySelector('.splash .story').offsetParent !== null)));
await page.click('.splash .story');   // v1.3.2: a saved story opens CONTINUE / NEW GAME / BACK
await page.waitForSelector('.splash .menu.choice .cont');
await page.click('.splash .menu.choice .cont');
await page.waitForTimeout(400);
const after = await state();
check('title screen offers CONTINUE for the saved story', /CONTINUE/.test(contLabel) && /STAGE 2/.test(contLabel), contLabel);
check('reload continues stage 2 on the same seed with corners kept', after.stage === 2 && after.seed === P.seed && after.hub === 4 && after.upTier[0] === 2);

// ---------------------------------------------------------------- stage 3 board
await N(() => window.__numberz.nextStage());
await page.waitForTimeout(300);
const s3draw = await N(() => window.__numberz.drawout);
check('stage 3 starts with the draw-out too', !!s3draw && s3draw.strokes >= 12, JSON.stringify(s3draw && { strokes: s3draw.strokes }));
await page.waitForTimeout(2500);
await settleDrawout();
await view(0.5, 0.5, 13);
await shot('r11-n07-stage3-drawout.png');
await clearDigits();
s = await state();
check('stage 3: 5×5 CPU, 12 goals incl. −5, −18, −62; glitches feed 3 sides', s.stage === 3 && s.hub === 5 && s.goals.join() === '21,36,44,-5,56,0,67,-18,77,85,-62,98' && s.outputs === 3, s.goals.join(','));
await view(0.5, 0.5, 14);
await shot('r11-23-stage3-board.png');

// ---------------------------------------------------------------- 0.7: color gradient sample, both panels folded, the hidden calculator
const grad = await N(() => { const w = window.__numberz.world; const vals = [-99, -85, -75, -65, -55, -45, -35, -25, -15, -5, -1, 0, 1, 5, 15, 25, 35, 45, 55, 65, 75, 85, 99];
  vals.forEach((v, i) => { const x = -11 + i; w.place('belt', x, 20, 1, 3, true); const b = w.get(x, 20); b.token = { v, p: 0.5, from: 3, out: 1, px: NaN, py: NaN, m: true }; });
  return vals; });
await N(() => window.__numberz.setPaused(true));
await view(0.5, 20.5, 58);
await shot('r11-n08-color-gradient-sample.png');
const cols = await N(() => window.__numberz.colorFor ? [-99, -50, -1, 0, 1, 50, 99].map((v) => window.__numberz.colorFor(v)) : null);
check('colors: −99 deep red, −50 orange, −1 faint yellow, 0 the only white, 1 green, 50 blue, 99 purple', !!cols && cols[3] === '#ffffff' && new Set(cols).size === 7, JSON.stringify(cols));
await N(() => { const w = window.__numberz.world; for (let x = -11; x < 12; x++) w.removeAt(x, 20); window.__numberz.setPaused(false); });
await view(0.5, 0.5, 30);
if (!(await N(() => window.__numberz.settings.goalsCollapsed))) await page.keyboard.press('g');
await page.click('.card.side .cfold');
await page.waitForTimeout(300);
const folds = await N(() => { const g = document.querySelector('.card.goal'), c = document.querySelector('.card.side'); return { goals: g.classList.contains('folded'), corners: c.classList.contains('folded'), ch: c.getBoundingClientRect().height, txt: c.textContent, saved: JSON.parse(localStorage.getItem('numberz.settings.v1') ?? '{}').cornersCollapsed }; });
check('the corner unlocks have their own fold button (saved); both panels fold to thin bars', folds.goals && folds.corners && folds.ch < 70 && /TIERS/.test(folds.txt) && folds.saved === true, JSON.stringify(folds));
const fw = await N(() => [document.querySelector('.card.goal'), document.querySelector('.card.side')].map((e) => Math.round(e.getBoundingClientRect().width)));
check('0.8: folded, the stage goals bar and the corners bar are the same width', Math.abs(fw[0] - fw[1]) <= 1, `goals ${fw[0]}px · corners ${fw[1]}px`);
await page.screenshot({ path: path.join(outDir, 'r11-n15-folded-panels-same-width.png'), clip: { x: 900, y: 0, width: 540, height: 260 } }); if (!NO_SHOTS) console.log('  screenshot r11-n15-folded-panels-same-width.png');
await shot('r11-n09-both-panels-folded.png');
await page.click('.card.side .cfold');
await page.waitForTimeout(200);
check('…and opens again on its own (the goals stay folded)', await N(() => !document.querySelector('.card.side').classList.contains('folded') && document.querySelector('.card.goal').classList.contains('folded')));
// 1.1: = only zooms (no calculator, no snap-back); the Konami code opens the calculator and keeps the tool in hand
const camBefore = await N(() => window.__numberz.camera.scale);
await page.keyboard.press('='); await page.keyboard.press('='); await page.keyboard.press('=');
await page.waitForTimeout(200);
const eqOnly = await N(() => ({ name: window.__numberz.hud.overlayName, scale: window.__numberz.camera.scale }));
check('1.1: = pressed three times quickly only zooms in (no calculator, no camera snap-back)', eqOnly.name === '' && eqOnly.scale > camBefore * 1.5, JSON.stringify(eqOnly) + ' was ' + camBefore);
await view(0.5, 0.5, 30);
await page.keyboard.press('3');
const handBefore = await N(() => window.__numberz.input.tool);
for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'a', 'b']) { await page.keyboard.press(k); await page.waitForTimeout(60); }
await page.waitForTimeout(200);
const calcOpen = await N(() => ({ name: window.__numberz.hud.overlayName, tool: window.__numberz.input.tool, btns: [...document.querySelectorAll('.calc .ct')].map((b) => b.textContent) }));
check('1.1: the Konami code (↑↑↓↓←→←→ A B) opens the hidden calculator', calcOpen.name === 'calc', JSON.stringify(calcOpen));
check('1.1: …and the tool in hand is kept (the final B does not switch to +1 / −1)', handBefore === 'multiplier' && calcOpen.tool === 'multiplier', `${handBefore} → ${calcOpen.tool}`);
check('1.1: the calculator has tool buttons ^ n! ‖ SUM MIRROR NEG +1 −1', calcOpen.btns.join(' ') === '^ n! ‖ SUM MIRROR NEG +1 −1', calcOpen.btns.join(' '));
const calcCase = async (keys, want, label) => {
  await page.keyboard.press('Delete'); // C (clear)
  for (const k of keys) await page.keyboard.press(k);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(60);
  const got = await N(() => document.querySelector('.calc .cres')?.textContent ?? '');
  check(`1.1 calculator from the keyboard: ${label} = ${want}`, got === want, got);
};
await calcCase(['1', '2', '*', '3', '+', '4'], '40', '12 × 3 + 4');
await calcCase(['5', '^', '2'], '25', '5 ^ 2 (Exponent)');
await calcCase(['4', '!'], '24', '4! (Factorial)');
await calcCase(['4', '|', '7'], '47', '4 ‖ 7 (Combine)');
await calcCase(['s', '9', '9', ')'], '9', 'SUM(99)');
await calcCase(['m', '3', '7', ')'], '73', 'MIRROR(37)');
await calcCase(['n', '7', ')'], '−7', 'NEG(7)');
await calcCase(['i', '7', ')', '+', 'd', '7', ')'], '14', '+1(7) + −1(7)');
// the buttons too: SUM ( 9 9 ) → 9 , then ^ via the button
await page.keyboard.press('Delete');
for (const k of ['2', '^', '3', '!', '=']) { const sel = k === '^' ? '.calc .ct[data-k="^"]' : k === '!' ? '.calc .ct[data-k="!"]' : `.calc .ck[data-k="${k}"]`; await page.click(sel); }
await page.waitForTimeout(60);
const btnRes = await N(() => document.querySelector('.calc .cres')?.textContent ?? '');
check('1.1 calculator buttons: 2 ^ 3! = 64 (clicks on ^, n! and =)', btnRes === '64', btnRes);
await page.keyboard.press('Delete');
for (const k of ['5', '^', '2']) await page.keyboard.press(k);
await page.keyboard.press('=');
await page.waitForTimeout(80);
check('1.1: inside the calculator = works it out (it no longer closes it)', (await N(() => window.__numberz.hud.overlayName)) === 'calc' && (await N(() => document.querySelector('.calc .cres')?.textContent)) === '25');
await page.keyboard.press('Delete');
for (const k of ['s', '9', '9', ')', '+', '4', '!']) await page.keyboard.press(k);
await page.waitForTimeout(80);
await shot('r11-calculator-tool-buttons.png');
await shot('r11-n10-calculator-open.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
check('Esc closes the calculator', (await N(() => window.__numberz.hud.overlayName)) === '');
await disarm();
await view(0.5, 0.5, 14);

// ---------------------------------------------------------------- a negative number (shortcut: grant BR tier 1, the Subtractor)
await N(() => { const w = window.__numberz.world; w.upTier[2] = 1; w.refreshUnlocks(); });
const wells3 = await N(() => [...window.__numberz.world.buildings].filter((b) => b.type === 'well').map((b) => ({ x: b.x, y: b.y, value: b.value })));
// pick a 1-well and a 6-well, build a subtractor far from everything in open floor
const w1 = wells3.find((w) => w.value === 1), w6 = wells3.find((w) => w.value === 6);
const blocked3 = new Set();
for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) blocked3.add(K(x, y));
for (const w of wells3) { blocked3.add(K(w.x, w.y)); for (let d = 0; d < 4; d++) blocked3.add(K(w.x + DX[d], w.y + DY[d])); }
// subtractor between the two wells, facing up; A (1) on its west, B (6) on its east
let sub = null;
for (let r = 0; r < 40 && !sub; r++) {
  const mx = Math.round((w1.x + w6.x) / 2) + (r % 7) - 3, my = Math.round((w1.y + w6.y) / 2) + Math.floor(r / 7) - 3;
  const sq = [[mx, my], [mx - 1, my], [mx + 1, my], [mx, my - 1], [mx, my - 2], [mx, my - 3], [mx, my + 1]];
  if (sq.some(([x, y]) => blocked3.has(K(x, y)))) continue;
  const bl = new Set(blocked3); for (const [x, y] of sq) bl.add(K(x, y));
  const go = (w, gx, gy) => { for (let d = 0; d < 4; d++) bl.delete(K(w.x + DX[d], w.y + DY[d])); bl.delete(K(gx, gy)); const rr = route(w, { x: gx, y: gy }, bl); for (let d = 0; d < 4; d++) bl.add(K(w.x + DX[d], w.y + DY[d])); if (rr) for (const [x, y] of rr) bl.add(K(x, y)); return rr; };
  const ra = go(w1, mx - 1, my), rb = ra && go(w6, mx + 1, my);
  if (ra && rb) sub = { mx, my, ra, rb };
}
if (sub) {
  await place('subtractor', sub.mx, sub.my, UP); // A − B: negatives are built in now, no T needed
  await disarm();
  await drag(w1, sub.ra, [sub.mx, sub.my]);
  await drag(w6, sub.rb, [sub.mx, sub.my]);
  await drag({ x: sub.mx, y: sub.my }, [[sub.mx, sub.my - 1], [sub.mx, sub.my - 2]], [sub.mx, sub.my - 3]);
  await disarm();
  await runUntil(() => false, 90, 1);
  const neg = await N(([x, y]) => { const w = window.__numberz.world; const vals = []; for (let k = 1; k <= 3; k++) { const t = w.get(x, y - k)?.token; if (t) vals.push(t.v); } return { mode: w.get(x, y).mode, vals }; }, [sub.mx, sub.my]);
  check('Subtractor A − B: 1 − 6 = −5 rides the trace as a negative number (no mode needed)', neg.mode === 0 && neg.vals.length > 0 && neg.vals.every((v) => v === -5), JSON.stringify(neg));
  await view(sub.mx + 0.5, sub.my - 0.5, 64);
  const [px, py] = await tc(sub.mx, sub.my);
  await page.mouse.move(px, py);
  await N(() => window.__numberz.setPaused(true));
  await shot('r11-21-negative-number.png', true);
  await N(() => window.__numberz.setPaused(false));
} else check('found room for the negative-number demo', false);

// ---------------------------------------------------------------- 0.9 wormhole: carry the 7s over the 2s line (shortcut: grant TR tier 3)
await N(() => { const w = window.__numberz.world; w.upTier[1] = 3; w.refreshUnlocks(); w.clearFloor(); w.clearWells(); w.addWell(30, 26, 2); w.addWell(26, 22, 7); });
// the 2s go straight up x=30; the 7s come from the left along y=22, drop into an entrance at (29,22), come out at (32,22)
await drag({ x: 30, y: 26 }, [[30, 25], [30, 24], [30, 23], [30, 22], [30, 21], [30, 20], [30, 19], [30, 18]], [30, 17]);
await drag({ x: 26, y: 22 }, [[27, 22]], [28, 22]);
await disarm();
await frame([[26, 17], [36, 26]]);
await arm('wormhole'); await face(RIGHT);
{ const [ax, ay] = await tc(29, 22); await page.mouse.move(ax, ay); await page.mouse.click(ax, ay); }
const wp = await N(() => { const i = window.__numberz.input; return { p: i.wormPending, reach: i.wormReach, st: document.querySelector('.status, .hint')?.textContent ?? '' }; });
check('0.9 Wormhole (7): the first click places the entrance and lights the squares the exit may go (1–4 straight ahead, the busy 2s square skipped)',
  wp.p?.x === 29 && wp.p?.dir === RIGHT && JSON.stringify(wp.reach) === JSON.stringify([[31, 22], [32, 22], [33, 22]]), JSON.stringify(wp));
{ const [hx, hy] = await tc(32, 22); await page.mouse.move(hx, hy); }
await N(() => window.__numberz.setPaused(true));
await shot('r11-01-wormhole-placing-reach.png', true);
await N(() => window.__numberz.setPaused(false));
{ const [bx, by] = await tc(29, 24); await page.mouse.click(bx, by); }
check('…a click off the lit squares does not place the exit', await N(() => !window.__numberz.world.get(29, 24) && !!window.__numberz.input.wormPending));
{ const [hx, hy] = await tc(32, 22); await page.mouse.click(hx, hy); }
const linked = await N(() => { const w = window.__numberz.world; const a = w.get(29, 22), b = w.get(32, 22); return { a: a?.type, b: b?.type, pair: !!a && w.wormExitOf(a) === b, pending: !!window.__numberz.input.wormPending, snd: window.__numberz.audio.played.slice(-3) }; });
check('…the second click on a lit square links the exit (warp sound)', linked.a === 'wormin' && linked.b === 'wormout' && linked.pair && !linked.pending && linked.snd.some((x) => x.startsWith('warp')), JSON.stringify(linked));
await drag({ x: 32, y: 22 }, [[33, 22], [34, 22]], [35, 22]);   // out of the exit, on to the right
await disarm();
await runUntil(() => false, 10, 1);
const worm = await N(() => { const w = window.__numberz.world; let mid7 = 0; const right = [], up = [];
  for (let i = 0; i < 60 * 6; i++) { w.step(); const t = w.get(30, 22)?.token, u = w.get(31, 22)?.token; if (t?.v === 7 || u) mid7++;
    for (const x of [33, 34, 35]) { const k = w.get(x, 22)?.token; if (k) right.push(k.v); } for (const y of [21, 20, 19, 18, 17]) { const k = w.get(30, y)?.token; if (k) up.push(k.v); } }
  return { mid7, right: [...new Set(right)], up: [...new Set(up)], nR: right.length, nU: up.length }; });
check('0.9 Wormhole: the 7s jump over the 2s line with no trace between; both streams keep flowing', worm.mid7 === 0 && worm.right.join() === '7' && worm.up.join() === '2' && worm.nR > 0 && worm.nU > 0, JSON.stringify(worm));
await N(() => window.__numberz.setPaused(true));
await view(31, 21.5, 52);
await shot('r11-02-wormhole-over-stream.png');
await N(() => window.__numberz.setPaused(false));
// R does not turn a wormhole; Q on the exit copies the Wormhole and its facing; deleting one end removes the pair (undo brings both back)
{ const [ex2, ey2] = await tc(29, 22); await page.mouse.move(ex2, ey2); }
await page.keyboard.press('r');
const wr = await N(() => window.__numberz.world.get(29, 22)?.dir);
{ const [qx2, qy2] = await tc(32, 22); await page.mouse.move(qx2, qy2); }
await page.keyboard.press('q');
const wq = await N(() => ({ t: window.__numberz.input.tool, r: window.__numberz.input.rot }));
await disarm();
check('0.9: R leaves a wormhole as it is; Q on its exit arms the Wormhole facing the same way', wr === RIGHT && wq.t === 'wormhole' && wq.r === RIGHT, JSON.stringify({ wr, wq }));
{ const [dx2, dy2] = await tc(32, 22); await page.mouse.click(dx2, dy2, { button: 'right' }); }
const gone = await N(() => ({ a: window.__numberz.world.get(29, 22)?.type ?? null, b: window.__numberz.world.get(32, 22)?.type ?? null }));
await page.keyboard.press('Control+z');
const back = await N(() => { const w = window.__numberz.world; const a = w.get(29, 22); return { a: a?.type, pair: !!a && w.wormExitOf(a)?.x === 32 }; });
check('0.9: right-click on one end deletes the pair; Ctrl+Z brings both ends back, linked', gone.a === null && gone.b === null && back.a === 'wormin' && back.pair, JSON.stringify({ gone, back }));

// ---------------------------------------------------------------- select a machine and R to rotate
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(20, 26, 1); w.addWell(17, 22, 5); });
await drag({ x: 20, y: 26 }, [[20, 25], [20, 24]], [20, 23]);
await place('adder', 20, 22, UP);
await drag({ x: 17, y: 22 }, [[18, 22]], [19, 22]);
await drag({ x: 19, y: 22 }, [], [20, 22]);
await drag({ x: 20, y: 22 }, [[20, 21], [20, 20], [20, 19]], [20, 18]);
await disarm();
await runUntil(() => false, 4, 1);
// left-click the adder (no tool), press R: it turns 90° clockwise; the traces that no longer line up jam and are marked
await view(20.5, 21, 48);
const [mx3, my3] = await tc(20, 22);
await page.mouse.click(mx3, my3);
const sel = await N(() => { const n = window.__numberz; return n.input.selected === n.world.get(20, 22); });
await page.mouse.move(5, 450);
await page.keyboard.press('r');
await page.waitForTimeout(400);
const rot = await N(() => window.__numberz.world.get(20, 22).dir);
check('left-click selects a machine; R turns it 90° clockwise', sel && rot === 1, `dir ${rot}`);
await N(() => window.__numberz.setPaused(true));
await shot('r11-09-select-rotate.png');
await N(() => window.__numberz.setPaused(false));
await page.keyboard.press('Escape');
check('Esc deselects', await N(() => window.__numberz.input.selected === null));

// ---------------------------------------------------------------- 0.5: every tool open (shortcut: all corner tiers granted) — toolbar with the ⚡
await N(() => { const w = window.__numberz.world; w.upTier = [3, 3, 3, 3]; w.refreshUnlocks(); w.clearFloor(); w.clearWells(); });
await page.waitForTimeout(300);
const allLocks = await toolbarLocks();
check('all 14 tools open after every corner tier; Repeater, Combine, Mirror, Sum, +1 / −1 on the toolbar', allLocks.every((t) => !t[1]) && ['REPEATER', 'COMBINE', 'MIRROR', 'SUM', '+1 / −1'].every((n) => allLocks.some((t) => t[0] === n)), allLocks.map((t) => t[0]).join(' '));
const keysOk = [];
for (const [tool, k] of Object.entries(KEYS)) { await page.keyboard.press(k); keysOk.push((await N(() => window.__numberz.input.tool)) === tool ? k : `${k}✗`); await disarm(); }
check('1.1 hotkeys: 1 Stream 2 Add 3 Multiply 4 Subtract 5 Splitter 6 Repeater 7 Wormhole 8 Combine 9 Mirror 0 Exponent · M Factorial N Negate B +1/−1 V Sum', keysOk.every((k) => !k.includes('✗')), keysOk.join(' '));
for (const k of ['z', 'x', 'c']) await page.keyboard.press(k);
check('0.9 / 1.1: Z, X and C are not tool keys any more', (await N(() => window.__numberz.input.tool)) === null);
await disarm();
const tbOrder = await N(() => [...document.querySelectorAll('.toolbar button.tool')].map((b) => `${b.querySelector('.tk')?.textContent}:${b.querySelector('.tl')?.textContent}`).join(' '));
check('toolbar shows the same order with its key labels, Delete last', tbOrder === '1:STREAM 2:ADD 3:MULTIPLY 4:SUBTRACT 5:SPLITTER 6:REPEATER 7:WORMHOLE 8:COMBINE 9:MIRROR 0:EXPONENT M:FACTORIAL N:NEGATE B:+1 / −1 V:SUM DEL:DELETE', tbOrder);
await page.keyboard.press('Delete');
const delOn = await N(() => window.__numberz.input.deleteMode);
await page.keyboard.press('Delete');
const delOff = await N(() => window.__numberz.input.deleteMode);
check('the Delete key switches the delete tool on and off', delOn === true && delOff === false);
await view(0.5, 0.5, 30);
await page.hover('.toolbar button.tool:has-text("WORMHOLE")');
await page.waitForTimeout(250);
await shot('r11-11-toolbar-new-order.png', true);
const tbBox = await N(() => { const r = document.querySelector('.toolbar').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
await page.mouse.move(5, 450); await page.waitForTimeout(200);
await page.screenshot({ path: path.join(outDir, 'r11-12-toolbar-closeup-keys.png'), clip: { x: Math.max(0, tbBox.x - 6), y: Math.max(0, tbBox.y - 70), width: Math.min(1440, tbBox.width + 12), height: tbBox.height + 76 } });
if (!NO_SHOTS) console.log('  screenshot r11-12-toolbar-closeup-keys.png');
await page.screenshot({ path: path.join(outDir, 'r11-toolbar.png'), clip: { x: Math.max(0, tbBox.x - 6), y: Math.max(0, tbBox.y - 70), width: Math.min(1440, tbBox.width + 12), height: tbBox.height + 76 } });
if (!NO_SHOTS) console.log('  screenshot r11-toolbar.png');
// 1.0: STREAM and SUM tooltips
{
  const streamBtn = await page.locator('.toolbar .tool', { hasText: 'STREAM' }).first();
  const boxS = await streamBtn.boundingBox();
  await page.mouse.move(boxS.x + boxS.width / 2, boxS.y + boxS.height / 2);
  await page.waitForTimeout(250);
  const tipS = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
  check('1.0: hovering STREAM shows the Stream tooltip', /STREAM/i.test(tipS) && /glitch/i.test(tipS), tipS);
  await shot('r11-04-toolbar-stream-tooltip.png', true);
  const sumBtn = await page.locator('.toolbar .tool', { hasText: 'SUM' }).first();
  const boxU = await sumBtn.boundingBox();
  await page.mouse.move(boxU.x + boxU.width / 2, boxU.y + boxU.height / 2);
  await page.waitForTimeout(250);
  const tipU = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
  check('1.0: hovering SUM shows the Sum tooltip', /SUM/i.test(tipU) && /99/.test(tipU), tipU);
  await shot('r11-05-toolbar-sum-tooltip.png', true);
  // 1.1: Exponent and Factorial tooltips
  for (const [label, re, file] of [['EXPONENT', /EXPONENT[\s\S]*\[0\][\s\S]*5, 2 → 25[\s\S]*T swaps/, 'r11-exponent-tooltip.png'], ['FACTORIAL', /FACTORIAL[\s\S]*\[M\][\s\S]*4 → 24[\s\S]*0! = 1/, 'r11-factorial-tooltip.png']]) {
    const btn = await page.locator('.toolbar .tool', { hasText: label }).first();
    const bx = await btn.boundingBox();
    await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await page.waitForTimeout(250);
    const tip = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
    check(`1.1: hovering ${label} shows its tooltip with its key and an example`, re.test(tip), tip);
    await shot(file, true);
  }
  await page.mouse.move(5, 450);
}

// ---------------------------------------------------------------- 1.1: Exponent and Factorial on the floor
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(16, 30, 5); w.addWell(24, 30, 2); w.addWell(30, 34, 4); w.addWell(34, 34, -3); });
await drag({ x: 16, y: 30 }, [[17, 30], [18, 30]], [19, 30]);
await drag({ x: 24, y: 30 }, [[23, 30], [22, 30]], [21, 30]);
await place('exponent', 20, 30, UP);
await drag({ x: 20, y: 30 }, [[20, 29], [20, 28]], [20, 27]);
await drag({ x: 30, y: 34 }, [[30, 33]], [30, 32]);
await place('factorial', 30, 31, UP);
await drag({ x: 30, y: 31 }, [[30, 30], [30, 29]], [30, 28]);
await drag({ x: 34, y: 34 }, [[34, 33]], [34, 32]);
await place('factorial', 34, 31, UP);
await drag({ x: 34, y: 31 }, [[34, 30], [34, 29]], [34, 28]);
await disarm();
const expRun = await N(() => { const w = window.__numberz.world; w.addSink(20, 26); w.addSink(30, 27); w.addSink(34, 27); const seen = (x, ys) => { const s = new Set(); for (const y of ys) { const t = w.get(x, y)?.token; if (t) s.add(t.v); } return s; };
  const a = new Set(), f = new Set(), n = new Set();
  for (let i = 0; i < 60 * 8; i++) { w.step(); seen(20, [29, 28, 27]).forEach((v) => a.add(v)); seen(30, [30, 29, 28]).forEach((v) => f.add(v)); seen(34, [30, 29, 28]).forEach((v) => n.add(v)); }
  const fn = w.get(34, 31);
  return { exp: [...a], fact: [...f], neg: [...n], blocked: fn.blocked, eq: window.__numberz.equation ? window.__numberz.equation(20, 30) : null }; });
check('1.1 Exponent on the floor: 5 (A, left pin) and 2 (B, right pin) give 25', expRun.exp.join() === '25', JSON.stringify(expRun));
check('1.1 Factorial on the floor: 4 → 24; a negative number makes it wait (blocked, nothing comes out)', expRun.fact.join() === '24' && expRun.neg.length === 0 && expRun.blocked === true, JSON.stringify(expRun));
await N(() => { window.__numberz.input.tool = null; window.__numberz.input.deleteMode = false; });
await view(25, 30.5, 46);
await page.waitForTimeout(200);
const [ex11, ey11] = await tc(20, 30);
await page.mouse.move(ex11, ey11);
await page.keyboard.press('t');
await page.waitForTimeout(100);
const expT = await N(() => { const w = window.__numberz.world; for (let i = 0; i < 60 * 3; i++) w.step(); const s = new Set(); for (let i = 0; i < 60 * 6; i++) { w.step(); for (const y of [29, 28, 27]) { const t = w.get(20, y)?.token; if (t) s.add(t.v); } } return { mode: w.get(20, 30).mode, vals: [...s], status: document.querySelector('.status')?.textContent ?? '' }; });
check('1.1: T on the Exponent swaps A and B: 2^5 = 32', expT.mode === 1 && expT.vals.join() === '32', JSON.stringify(expT));
await view(25, 30.5, 46);
const [fx11, fy11] = await tc(34, 31);
await page.mouse.move(fx11, fy11);
await page.waitForTimeout(3500); // let the T message fade first
const fStatus = await N(() => document.querySelector('.status')?.textContent ?? '');
await N(() => window.__numberz.setPaused(true));
check('1.1: hovering the waiting Factorial says why it waits', /FACTORIAL: −3! HAS NO ANSWER/.test(fStatus), fStatus.slice(0, 120));
await shot('r11-exponent-factorial-on-floor.png', true);
await N(() => { window.__numberz.setPaused(false); const w = window.__numberz.world; w.removeAt(20, 26); w.removeAt(30, 27); w.removeAt(34, 27); w.clearFloor(); w.clearWells(); });
await page.mouse.move(5, 450);

// ---------------------------------------------------------------- 0.6: Root (digital root): 99 → 18 → 9
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(20, 34, 99); w.addWell(24, 34, 47); });
await drag({ x: 20, y: 34 }, [[20, 33]], [20, 32]);
await place('root', 20, 31, UP);
await drag({ x: 20, y: 31 }, [[20, 30], [20, 29]], [20, 28]);
await drag({ x: 24, y: 34 }, [[24, 33]], [24, 32]);
await place('root', 24, 31, UP);
await drag({ x: 24, y: 31 }, [[24, 30], [24, 29]], [24, 28]);
await disarm();
const rootRun = await N(() => { const w = window.__numberz.world; w.addSink(20, 27); w.addSink(24, 27); const a = new Set(), b = new Set();
  for (let i = 0; i < 60 * 8; i++) { w.step(); for (const y of [30, 29, 28]) { const t = w.get(20, y)?.token; if (t) a.add(t.v); const u = w.get(24, y)?.token; if (u) b.add(u.v); } }
  w.removeAt(20, 27); w.removeAt(24, 27); for (let i = 0; i < 60 * 3; i++) w.step(); return { r99: [...a], r47: [...b] }; });
check('Root: 99 → 9 and 47 → 2 (digit sum repeated down to one digit)', rootRun.r99.join() === '9' && rootRun.r47.join() === '2', JSON.stringify(rootRun));
await view(22.5, 31, 70);
const [rx9, ry9] = await tc(20, 31);
await page.mouse.move(rx9, ry9);
await N(() => window.__numberz.setPaused(true));
await shot('r11-20-root-99-to-9.png', true);
await N(() => window.__numberz.setPaused(false));
await page.mouse.move(5, 450);

// ---------------------------------------------------------------- 0.6: Esc (deselect → close panel → open Settings) and the hotkey help
await page.keyboard.press('3');
await page.keyboard.press('Escape');
const esc1 = await N(() => ({ tool: window.__numberz.input.tool, panel: window.__numberz.hud.overlayName }));
check('Esc with a tool armed drops the tool and opens nothing', esc1.tool === null && esc1.panel === '', JSON.stringify(esc1));
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const esc2 = await N(() => window.__numberz.hud.overlayName);
check('Esc with nothing armed opens Settings', esc2 === 'settings', esc2);
const setTxt = await N(() => document.querySelector('.panel.settings')?.textContent ?? '');
check('1.0: Settings has no Neon Glow row and does not mention glow', !/glow/i.test(setTxt) && /TEXT SIZE/.test(setTxt) && /TOOL PREVIEWS/.test(setTxt), setTxt.slice(0, 200));
await shot('r11-06-settings-no-glow.png');
await shot('r11-21-settings-opened-by-esc.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc again closes Settings', (await N(() => window.__numberz.hud.overlayName)) === '');
await page.keyboard.press('h');
await page.waitForTimeout(300);
const helpTxt = await N(() => document.querySelector('.panel.help')?.textContent ?? '');
check('0.8: help no longer carries the hotkey table; it points to ⌨ CONTROLS', !(await N(() => !!document.querySelector('.panel.help .keys'))) && /⌨ CONTROLS/.test(helpTxt), helpTxt.slice(helpTxt.indexOf('CONTROLS'), helpTxt.indexOf('CONTROLS') + 120));
check('1.0: Help uses Stream (not Trace) and does not mention Root as a tool name', /Streams/.test(helpTxt) && !/\bTrace\b/i.test(helpTxt) && !/\bRoot\b/.test(helpTxt), helpTxt.slice(0, 180));
check('1.1: Help hints at a secret "Konami code" without giving the keys away', /secret[\s\S]{0,20}Konami code/i.test(helpTxt) && !/↑|ArrowUp|up up/i.test(helpTxt), helpTxt.slice(helpTxt.indexOf('Psst'), helpTxt.indexOf('Psst') + 80));
check('1.1: Help lists the 1.1 tools (+ × − ‖ ^, n! …) and no ÷, x², x³ or Divide', /\+ × − ‖ \^/.test(helpTxt) && /n!/.test(helpTxt) && !/÷|x²|x³|Divide|Square|Cube/.test(helpTxt) && /9999/.test(helpTxt), helpTxt.slice(helpTxt.indexOf('Two-number'), helpTxt.indexOf('Two-number') + 160));
await shot('r11-07-help.png');
await shot('r11-help-konami-hint.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
// the Controls menu: from the on-screen button and from Settings
await page.click('.btnrow button:has-text("CONTROLS")');
await page.waitForTimeout(300);
const ctl = await N(() => { const el = document.querySelector('.panel.controls'); return { open: window.__numberz.hud.overlayName, txt: el?.textContent ?? '', groups: [...(el?.querySelectorAll('.sub') ?? [])].map((e) => e.textContent) }; });
const needKeys = [/Copy the tool under the cursor/, /Ctrl\s*\+\s*Z/, /Ctrl\s*\+\s*Y/, /Esc/, /Delete\s*\/\s*Backspace/, /KSound/, /GFold/, /TSwitch/, /RRotate/, /Shift\s*\+\s*right click/, /9 Mirror/, /7 Wormhole/, /8 Combine/, /B \+1/, /V Sum/, /M Factorial/, /6 Repeater/, /5 Splitter/, /Wormhole \(7\)/, /Space/, /WASD|W\s*A\s*S\s*D/];
const missing = needKeys.filter((r) => !r.test(ctl.txt)).map(String);
check('0.8: ⌨ CONTROLS opens a separate Controls panel grouped TOOLS / BUILDING / CAMERA / OTHER', ctl.open === 'controls' && ctl.groups.join() === 'TOOLS,BUILDING,CAMERA,OTHER', JSON.stringify(ctl.groups));
check('0.8: the Controls panel lists every hotkey (Q, Ctrl+Z / Ctrl+Y, Esc, Delete / Backspace, K, G, T, R, Shift + right click, tools, camera)', missing.length === 0, missing.join(' '));
check('0.8: the hidden calculator is not listed', !/calc|= = =|three times/i.test(ctl.txt));
check('0.9: the Controls panel no longer mentions the Merger, Router or a Z tool key', !/merger|router|Z Root/i.test(ctl.txt));
check('1.1: the Controls panel lists the tools in toolbar order and has no Divide, Square or Cube', /1 Stream · 2 Add · 3 Multiply · 4 Subtract · 5 Splitter/.test(ctl.txt) && /6 Repeater · 7 Wormhole · 8 Combine · 9 Mirror · 0 Exponent/.test(ctl.txt) && /M Factorial · N Negate · B \+1 \/ −1 · V Sum/.test(ctl.txt) && !/Divide|Square|Cube/.test(ctl.txt) && !/rounding/i.test(ctl.txt), ctl.txt.slice(0, 260));
await shot('r11-22-controls-menu.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
await page.click('.panel.settings .ctl');
await page.waitForTimeout(250);
check('0.8: Settings → ⌨ SHOW ALL KEYS opens the same Controls panel', (await N(() => window.__numberz.hud.overlayName)) === 'controls');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.keyboard.press('h');
await page.waitForTimeout(250);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc closes the help panel (and does not open Settings)', (await N(() => window.__numberz.hud.overlayName)) === '');

// ---------------------------------------------------------------- 0.5: the Subtractor's live equation, 64 − 3, and T flips it
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(16, 30, 64); w.addWell(24, 30, 3); });
await place('subtractor', 20, 30, UP);
await drag({ x: 16, y: 30 }, [[17, 30], [18, 30]], [19, 30]);
await drag({ x: 19, y: 30 }, [], [20, 30]);
await drag({ x: 24, y: 30 }, [[23, 30], [22, 30]], [21, 30]);
await drag({ x: 21, y: 30 }, [], [20, 30]);
await drag({ x: 20, y: 30 }, [[20, 29], [20, 28]], [20, 27]);
await disarm();
await runUntil(() => false, 6, 1);
const outs = () => N(() => [29, 28, 27].map((y) => window.__numberz.world.get(20, y)?.token?.v).filter((v) => v !== undefined));
const sub64 = await outs();
check('Subtractor: 64 on A (left) and 3 on B (right) gives 61', sub64.length > 0 && sub64.every((v) => v === 61), sub64.join(','));
await view(20.5, 29.6, 110);
const [sx64, sy64] = await tc(20, 30);
await page.mouse.move(sx64, sy64);
await N(() => window.__numberz.setPaused(true));
await shot('r11-13-subtractor-live-equation-64-3.png', true);
await N(() => window.__numberz.setPaused(false));
await page.mouse.move(sx64 + 2, sy64 + 1);
await page.waitForTimeout(300);
const statusSub = await N(() => document.querySelector('.statusbar, .status')?.textContent ?? '');
check('hovering it: the status line names the order and the T switch', /A − B/.test(statusSub) && /T SWITCHES/.test(statusSub), statusSub.slice(0, 110));
await page.keyboard.press('t');
// let the line flow (a test-only counter at its end stands in for a CPU pin) so the old 61s leave, then remove it
await N(() => { const w = window.__numberz.world; w.addSink(20, 26); for (let i = 0; i < 60 * 8; i++) w.step(); w.removeAt(20, 26); for (let i = 0; i < 60 * 3; i++) w.step(); });
const subFlip = await outs();
const tInfo = await N(() => ({ mode: window.__numberz.world.get(20, 30).mode, hover: window.__numberz.input.hover, tool: window.__numberz.input.tool, focus: document.activeElement?.tagName }));
check('T on the hovered Subtractor flips it to B − A: 3 − 64 = −61', tInfo.mode === 1 && subFlip.length > 0 && subFlip.every((v) => v === -61), subFlip.join(',') + ' ' + JSON.stringify(tInfo));
await N(() => window.__numberz.setPaused(true));
await shot('r11-14-subtractor-flipped-B-minus-A.png', true);
await N(() => window.__numberz.setPaused(false));

// ---------------------------------------------------------------- 0.5: Combine 3 ‖ 7 → 37, Mirror → 73, a Repeater doubles the line
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(16, 30, 3); w.addWell(24, 30, 7); });
await place('combine', 20, 30, UP);
await drag({ x: 16, y: 30 }, [[17, 30], [18, 30]], [19, 30]);
await drag({ x: 19, y: 30 }, [], [20, 30]);
await drag({ x: 24, y: 30 }, [[23, 30], [22, 30]], [21, 30]);
await drag({ x: 21, y: 30 }, [], [20, 30]);
await drag({ x: 20, y: 30 }, [], [20, 29]);
await place('mirror', 20, 28, UP);
await drag({ x: 20, y: 28 }, [], [20, 27]);
await place('repeater', 20, 26, UP);
await drag({ x: 20, y: 26 }, [[20, 25], [20, 24], [20, 23], [20, 22]], [20, 21]);
await disarm();
await runUntil(() => false, 4, 1);
const chain = await N(() => { const w = window.__numberz.world; const at = (y) => w.get(20, y)?.token?.v; const seen = { c: new Set(), m: new Set() }; let made = 0, all = 0;
  for (let i = 0; i < 60 * 12; i++) { w.step(); const a = at(29); if (a !== undefined) seen.c.add(a); for (const y of [25, 24, 23, 22, 21]) { const t = w.get(20, y)?.token; if (t) { seen.m.add(t.v); all++; if (t.m) made++; } } }
  return { combine: [...seen.c], after: [...seen.m], madeShare: all ? made / all : 0 }; });
check('Combine 3 ‖ 7 → 37, then Mirror → 73, through a Repeater (still tool-made)', chain.combine.join() === '37' && chain.after.join() === '73' && chain.madeShare === 1, JSON.stringify(chain));
await view(20.5, 27, 56);
await N(() => window.__numberz.setPaused(true));
await shot('r11-15-combine-mirror-repeater.png');
await N(() => window.__numberz.setPaused(false));
// ---------------------------------------------------------------- 0.5: G folds the goals panel to a thin bar (saved)
await view(20.5, 27, 56);
if (await N(() => window.__numberz.settings.goalsCollapsed)) { await page.keyboard.press('g'); await page.waitForTimeout(200); }
await page.keyboard.press('g');
await page.waitForTimeout(300);
const fold = await N(() => { const g = document.querySelector('.card.goal'); const side = document.querySelector('.card.side'); return { folded: g.classList.contains('folded'), h: g.getBoundingClientRect().height, side: getComputedStyle(side).display, saved: JSON.parse(localStorage.getItem('numberz.settings.v1') ?? '{}').goalsCollapsed, dots: g.querySelectorAll('.fdot').length }; });
check('G folds the goals panel to a thin bar with one dot per level (the corner card has its own fold now), and it is saved', fold.folded && fold.h < 60 && fold.side !== 'none' && fold.saved === true && fold.dots === 12, JSON.stringify(fold));
await shot('r11-17-goals-panel-folded.png');
await page.click('.card.goal .fold');
await page.waitForTimeout(300);
const unfold = await N(() => ({ folded: document.querySelector('.card.goal').classList.contains('folded'), side: getComputedStyle(document.querySelector('.card.side')).display, saved: JSON.parse(localStorage.getItem('numberz.settings.v1') ?? '{}').goalsCollapsed }));
check('the ▾/▸ button opens it again', !unfold.folded && unfold.saved === false, JSON.stringify(unfold));

// Repeater rate: one 5-well straight to a sink vs the same through a Repeater
const rate = await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells();
  w.addWell(10, 40, 5); for (let x = 11; x < 18; x++) w.place('belt', x, 40, 1, 3, true);
  w.addWell(10, 44, 5); for (let x = 11; x < 18; x++) if (x !== 13) w.place('belt', x, 44, 1, 3, true);
  w.place('repeater', 13, 44, 1, undefined, true);
  const s1 = w.addSink(18, 40), s2 = w.addSink(18, 44); // test-only number counters at the end of each line
  for (let i = 0; i < 60 * 5; i++) w.step();
  const v1 = s1.value, v2 = s2.value;
  for (let i = 0; i < 60 * 20; i++) w.step();
  const out = { plain: s1.value - v1, repeated: s2.value - v2 };
  w.removeAt(18, 40); w.removeAt(18, 44);
  return out; });
check('Repeater: the line after it carries about twice as many numbers', rate.repeated >= rate.plain * 1.7, JSON.stringify(rate));

// ---------------------------------------------------------------- 0.5: Shift + right-click deletes a whole trace line, stopping at the machine
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(14, 30, 4); w.addWell(26, 30, 5); });
await place('adder', 20, 30, UP);
await drag({ x: 14, y: 30 }, [[15, 30], [16, 30], [17, 30], [18, 30]], [19, 30]);
await drag({ x: 19, y: 30 }, [], [20, 30]);
await drag({ x: 26, y: 30 }, [[25, 30], [24, 30], [23, 30], [22, 30]], [21, 30]);
await drag({ x: 21, y: 30 }, [], [20, 30]);
await drag({ x: 20, y: 30 }, [[20, 29], [20, 28]], [20, 27]);
await disarm();
const before = await N(() => window.__numberz.world.buildings.size);
await frame([[14, 30], [26, 30], [20, 27]]);
const [lx, ly] = await tc(17, 30);
await page.mouse.move(lx, ly);
await page.keyboard.down('Shift');
await page.mouse.click(lx, ly, { button: 'right' });
await page.keyboard.up('Shift');
await page.waitForTimeout(200);
const lineDel = await N(() => { const w = window.__numberz.world; return { size: w.buildings.size, left: [15, 16, 17, 18, 19].map((x) => w.get(x, 30)?.type ?? '-'), adder: w.get(20, 30)?.type, right: w.get(22, 30)?.type, well: w.get(14, 30)?.type }; });
check('Shift + right-click on a trace deletes the whole line both ways, keeping the Adder, the glitch and the other lines', lineDel.left.every((t) => t === '-') && lineDel.adder === 'adder' && lineDel.right === 'belt' && lineDel.well === 'well' && before - lineDel.size === 5, JSON.stringify(lineDel));
await shot('r11-16-shift-right-click-line-deleted.png');

// ---------------------------------------------------------------- the 99 cap (no wrap) and its one-time notice
await N(() => { const w = window.__numberz.world; w.clearFloor(); w.clearWells(); w.addWell(16, 30, 9); w.addWell(24, 30, 25); });
await place('multiplier', 20, 30, UP);
await drag({ x: 16, y: 30 }, [[17, 30], [18, 30]], [19, 30]);
await drag({ x: 19, y: 30 }, [], [20, 30]);
await drag({ x: 24, y: 30 }, [[23, 30], [22, 30]], [21, 30]);
await drag({ x: 21, y: 30 }, [], [20, 30]);
await drag({ x: 20, y: 30 }, [[20, 29], [20, 28]], [20, 27]);
await disarm();
await page.waitForTimeout(2500);
await page.waitForFunction(() => window.__numberz.hud.alertOpen, null, { timeout: 15000 }).catch(() => {});
const capAlert = await N(() => ({ text: window.__numberz.hud.alertText, open: window.__numberz.hud.alertOpen }));
await view(20.5, 29, 48);
await shot('r11-10-cap-notice.png');
await N(() => { const w = window.__numberz.world; for (let i = 0; i < 60 * 6; i++) w.step(); });
const cap = await N(() => ({ alert: window.__numberz.hud.alertText, open: window.__numberz.hud.alertOpen, v: [29, 28, 27].map((y) => window.__numberz.world.get(20, y)?.token?.v).filter((v) => v !== undefined), mo: window.__numberz.world.get(20, 30).out, seen: window.__numberz.settings.seenClamp }));
check('story cap: 9 × 25 = 225 stops at 99, with the one-time "99 IS THE MAX" notice', capAlert.open && /99 IS THE MAX/.test(capAlert.text) && cap.v.length > 0 && cap.v.every((v) => v === 99) && cap.seen && cap.mo === 99, JSON.stringify(cap));

// ---------------------------------------------------------------- sandbox from the title screen (Settings → MAIN MENU)
await page.click('button.btn:has-text("SETTINGS")');
await page.waitForTimeout(200);
await page.click('.panel.settings .mode');
await page.waitForSelector('.splash');
check('Settings → MAIN MENU opens the title screen', await N(() => window.__numberz.hud.splashOpen));
await page.waitForTimeout(800);
const vBack = await vidInfo();
check('1.1.1: back on the title screen (Settings → MAIN MENU) the background video plays again', vBack.videos === 1 && vBack.paused === false, JSON.stringify(vBack));
await page.click('.splash .sandbox');
if (await page.$('.splash .menu.choice')) await page.click('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
await page.waitForSelector('.panel.sandbox');
const maxBtns = await N(() => [...document.querySelectorAll('.panel.sandbox .seg.big button')].map((b) => b.textContent));
check('1.1: sandbox MAX NUMBER offers 99, 999 (HARDER) and 9999 (EXTREME)', maxBtns.join('|') === '99|999 (HARDER)|9999 (EXTREME)', maxBtns.join('|'));
await page.click('.panel.sandbox .seg.big button[data-v="999"]');
await page.$eval('.panel.sandbox .hub', (el) => { el.value = '6'; el.dispatchEvent(new Event('input')); });
await page.$eval('.panel.sandbox .wells', (el) => { el.value = '28'; el.dispatchEvent(new Event('input')); });
await page.check('.panel.sandbox .handicaps input[data-id="factorial"]');
await page.fill('.panel.sandbox .seedin', '777');
await shot('r11-27-sandbox-setup.png');
await page.click('.panel.sandbox .go');
await page.waitForTimeout(1100);
const sbMid = await N(() => ({ d: window.__numberz.drawout, scale: window.__numberz.camera.scale, goals: document.querySelector('.card.goal')?.classList.contains('folded') }));
await page.mouse.move(5, 450);
await page.screenshot({ path: path.join(outDir, 'r11-n11-sandbox-drawout-mid.png') }); if (!NO_SHOTS) console.log('  screenshot r11-n11-sandbox-drawout-mid.png');
const sbTotal = sbMid.d ? sbMid.d.cells.reduce((a, c) => a + c.n, 0) : 0;
check('new sandbox: the camera zooms out to show every glitch and the digits draw themselves (mid-animation)', !!sbMid.d && sbMid.d.strokes >= 21 && sbMid.d.laid > 0 && sbMid.d.laid < sbTotal && sbMid.scale <= 40, JSON.stringify({ strokes: sbMid.d?.strokes, laid: sbMid.d?.laid, total: sbTotal, scale: sbMid.scale }));
check('a new sandbox starts with the goals folded', sbMid.goals === true);
await page.waitForFunction(() => window.__numberz.drawout?.finished, null, { timeout: 15000 }).catch(() => {});
await shot('r11-n12-sandbox-drawout-finished.png');
const sbDig = await digitInfo();
check('…finished: every digit is a trace filled with its glitch number', sbDig.lines >= 21 && sbDig.ok === sbDig.lines, JSON.stringify(sbDig));
await page.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 8000 }).catch(() => {});
const sbBack = await N(() => window.__numberz.camera.scale);
check('…then the camera eases back in to the usual zoom on its own', sbBack > 30, `zoom ${sbBack.toFixed(1)}`);
// skipping: a new draw-out, then one key press
await clearDigits();
await N(() => window.__numberz.startDrawout());
await page.waitForTimeout(300);
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(100);
const skipped = await N(() => ({ d: window.__numberz.drawout, anim: window.__numberz.camAnim }));
const skDig = await digitInfo();
check('a key press skips the draw-out at once (every digit finished, the camera handed back)', !skipped.d && !skipped.anim && skDig.lines >= 21 && skDig.ok === skDig.lines, JSON.stringify(skDig));
s = await state();
const big = await N(() => ({ cap: window.__numberz.world.cap, goals: [...window.__numberz.world.goals] }));
check('sandbox 999 MODE: numbers stop at ±999 and goals can go past 99', big.cap === 999 && big.goals.some((g) => Math.abs(g) > 99) && big.goals.every((g) => Math.abs(g) < 999), big.goals.join(','));
const sbCorners = await N(() => ({ shown: window.__numberz.world.cornersShown, side: getComputedStyle(document.querySelector('.card.side')).display }));
check('sandbox with ALL UNLOCKED: the corner goals are hidden', sbCorners.shown === false && sbCorners.side === 'none', JSON.stringify(sbCorners));
check('sandbox: 6×6 CPU, 16 goals, 28 glitches, 4 outputs, all tools but the handicapped Factorial', s.mode === 'sandbox' && s.hub === 6 && s.goals.length === 16 && s.outputs === 4 && s.unlocks.includes('exponent') && !s.unlocks.includes('factorial')
  && (await N(() => [...window.__numberz.world.buildings].filter((b) => b.type === 'well').length)) === 28, `seed ${s.seed}`);
await view(0.5, 0.5, 13);
await shot('r11-25-sandbox.png');
// ---------------------------------------------------------------- 0.8: white glitches, exact Q copy, undo, the new 4 and 7
{
  // white glitch tiles: sample the screen around a glitch (its frame is drawn in pure white)
  const g0 = await N(() => { const g = [...window.__numberz.world.buildings].find((b) => b.type === 'well'); return { x: g.x, y: g.y }; });
  await view(g0.x + 0.5, g0.y + 0.5, 40);
  await page.waitForTimeout(250);
  const white = await N(([gx, gy]) => { const c = document.getElementById('floor'); const [sx, sy] = window.__numberz.tileCenter(gx, gy); const dpr = c.width / c.clientWidth;
    const g = c.getContext('2d'); const r = 20 * dpr; const d = g.getImageData(Math.round(sx * dpr - r), Math.round(sy * dpr - r), Math.round(2 * r), Math.round(2 * r)).data;
    let wn = 0, green = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) wn++; else if (d[i + 1] > 180 && d[i] < 90) green++; } return { wn, green }; }, [g0.x, g0.y]);
  check('0.8: glitch tiles are drawn white (their frame and number), not green', white.wn > 60 && white.wn > white.green, JSON.stringify(white));
  await shot('r11-n16-white-glitches.png');
  await view(0.5, 0.5, 18);
  await shot('r11-n17-white-glitches-board.png');

  // find open floor for the Q / undo demo
  const spot = await N(() => { const w = window.__numberz.world;
    for (let r = 10; r < 60; r++) for (let x = -r; x <= r; x++) for (const y of [-r, r]) {
      let ok = true; for (let dx = -2; dx <= 10 && ok; dx++) for (let dy = -2; dy <= 2 && ok; dy++) if (w.get(x + dx, y + dy)) ok = false;
      if (ok) return { x, y }; }
    return null; });
  const sx0 = spot.x, sy0 = spot.y;
  await place('subtractor', sx0, sy0, RIGHT);
  await disarm();
  const [hx, hy] = await tc(sx0, sy0);
  await page.mouse.move(hx, hy);
  await page.keyboard.press('t');
  await page.keyboard.press('q');
  const qs = await N(() => { const i = window.__numberz.input; return { tool: i.tool, rot: i.rot, mode: i.placeMode.subtractor }; });
  const [px, py] = await tc(sx0 + 3, sy0);
  await page.mouse.move(px, py); await page.mouse.click(px, py);
  const copy1 = await N(([x, y]) => { const w = window.__numberz.world; const b = w.get(x, y); return b ? { t: b.type, d: b.dir, m: w.modeOf(b) } : null; }, [sx0 + 3, sy0]);
  check('0.8: Q copies a machine exactly: the copy has the same type, facing and T mode (B − A)', qs.tool === 'subtractor' && qs.rot === RIGHT && qs.mode === 1 && copy1?.t === 'subtractor' && copy1.d === RIGHT && copy1.m === 1, JSON.stringify({ qs, copy1 }));
  { const [px9, py9] = await tc(sx0 + 9, sy0); await page.mouse.move(px9, py9); await page.mouse.click(px9, py9); } // a second copy (undone first below)
  await disarm();
  await frame([[sx0 - 1, sy0 - 1], [sx0 + 10, sy0 + 1]]);
  await page.waitForTimeout(250);
  const ub = await N(() => { const b = [...document.querySelectorAll('.btnrow button')].find((e) => /UNDO/.test(e.textContent)); return { has: !!b, off: b?.classList.contains('off') }; });
  check('0.8: an on-screen ↶ UNDO button (lit when there is something to undo)', ub.has && ub.off === false, JSON.stringify(ub));
  await shot('r11-n14-undo-button.png');
  await page.click('.btnrow button:has-text("UNDO")');
  await page.waitForTimeout(150);
  const u1 = await N(([x, y]) => !window.__numberz.world.get(x, y), [sx0 + 9, sy0]);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const u2 = await N(([x, y]) => ({ gone: !window.__numberz.world.get(x, y), tool: window.__numberz.input.tool }), [sx0 + 3, sy0]);
  check('0.8: the UNDO button and Ctrl+Z take back the last placements, one at a time (Ctrl+Z does not pick Root)', u1 && u2.gone && u2.tool === null, JSON.stringify({ u1, u2 }));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(150);
  const r1 = await N(([x, y]) => { const w = window.__numberz.world; const b = w.get(x, y); return b ? { t: b.type, m: w.modeOf(b) } : null; }, [sx0 + 3, sy0]);
  check('0.8: Ctrl+Y redoes (the copy comes back as it was, B − A)', r1?.t === 'subtractor' && r1.m === 1, JSON.stringify(r1));
  // delete then undo, and a Shift + right-click line delete then undo
  const [dx0, dy0] = await tc(sx0, sy0);
  await page.mouse.click(dx0, dy0, { button: 'right' });
  const del = await N(([x, y]) => !window.__numberz.world.get(x, y), [sx0, sy0]);
  await page.keyboard.press('Control+z');
  const back = await N(([x, y]) => { const w = window.__numberz.world; const b = w.get(x, y); return b ? { t: b.type, m: w.modeOf(b), d: b.dir } : null; }, [sx0, sy0]);
  check('0.8: undo brings back a deleted machine with its facing and mode', del && back?.t === 'subtractor' && back.m === 1 && back.d === RIGHT, JSON.stringify(back));
  await N(([x, y]) => { const w = window.__numberz.world; for (let i = 0; i < 6; i++) w.place('belt', x + i, y + 2, 1, 3, true); }, [sx0, sy0]);
  await N(() => window.__numberz.input.history.clear());
  const [lx, ly] = await tc(sx0 + 2, sy0 + 2);
  await page.keyboard.down('Shift'); await page.mouse.click(lx, ly, { button: 'right' }); await page.keyboard.up('Shift');
  const lineGone = await N(([x, y]) => [0, 1, 2, 3, 4, 5].every((i) => !window.__numberz.world.get(x + i, y + 2)), [sx0, sy0]);
  await page.click('.btnrow button:has-text("UNDO")');
  const lineBack = await N(([x, y]) => [0, 1, 2, 3, 4, 5].every((i) => window.__numberz.world.get(x + i, y + 2)?.type === 'belt'), [sx0, sy0]);
  check('0.8: a whole line deleted with Shift + right-click comes back with one undo', lineGone && lineBack);
  await page.waitForTimeout(150);
  const empty = await N(() => { const i = window.__numberz.input; while (i.history.canUndo) i.history.undo(window.__numberz.world); return i.history.canUndo; });

  await page.waitForTimeout(200);
  check('0.8: with nothing left to undo, the UNDO button is dimmed', !empty && await N(() => [...document.querySelectorAll('.btnrow button')].find((e) => /UNDO/.test(e.textContent))?.classList.contains('off')));

  // the new 4 and 7: add two glitches on open floor and let the board draw every digit again
  await clearDigits();
  const far = await N(() => { const w = window.__numberz.world; let best = null;
    for (let r = 30; r < 90 && !best; r++) for (let x = -r; x <= r && !best; x++) { const y = -r;
      let ok = true; for (let dx = -9; dx <= 24 && ok; dx++) for (let dy = -12; dy <= 3 && ok; dy++) if (w.get(x + dx, y + dy)) ok = false;
      if (ok) best = { x, y }; }
    w.addWell(best.x, best.y, 4); w.addWell(best.x + 14, best.y, 7); return best; });
  await N(() => window.__numberz.startDrawout());
  const dcells = await N(() => window.__numberz.drawout.cells);
  const c4 = dcells.find((c) => c.gx === far.x && c.gy === far.y), c7 = dcells.find((c) => c.gx === far.x + 14 && c.gy === far.y);
  const n4 = [drawoutMod.digitCells(4, 1).length, drawoutMod.digitCells(4, 2).length], n7 = [drawoutMod.digitCells(7, 1).length, drawoutMod.digitCells(7, 2).length];
  check('0.8: the new 4 and 7 draw themselves out from their glitch', !!c4 && !!c7 && n4.includes(c4.n) && n7.includes(c7.n), JSON.stringify({ c4, c7, n4, n7 }));
  await page.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 20000 }).catch(() => {});
  await settleDrawout();
  const shape = await N(([x, y]) => { const w = window.__numberz.world; const out = {}; for (const [k, gx] of [['four', x], ['seven', x + 14]]) {
      const cells = []; for (let dy = -10; dy <= 0; dy++) for (let dx = -8; dx <= 8; dx++) { const b = w.get(gx + dx, y + dy); if (b?.type === 'belt') cells.push([dx, dy]); }
      out[k] = cells; } return out; }, [far.x, far.y]);
  const startsAbove = (cells) => cells.some(([dx, dy]) => dx === 0 && dy === -1);
  check('0.8: both grow upward from the glitch below them (first square straight above the glitch)', startsAbove(shape.four) && startsAbove(shape.seven), `4: ${shape.four.length} squares · 7: ${shape.seven.length} squares`);
  await view(far.x + 0.5, far.y - 3.5, 46);
  await page.waitForTimeout(400);
  await shot('r11-n18-new-4-drawn.png');
  await view(far.x + 14.5, far.y - 3.5, 46);
  await page.waitForTimeout(400);
  await shot('r11-n19-new-7-drawn.png');
  // the draw-out caught mid-way: lift both digits and draw them again, zoomed in
  await N(([x, y]) => { const w = window.__numberz.world; for (const gx of [x, x + 14]) { const b = w.get(gx, y - 1); if (b) w.removeBeltLine(gx, y - 1); } }, [far.x, far.y]);
  await N(([x, y]) => { const w = window.__numberz.world; const gs = [w.get(x, y), w.get(x + 14, y)]; window.__numberz.drawOnly(gs); }, [far.x, far.y]);
  await view(far.x + 7.5, far.y - 3.5, 38);
  await page.waitForTimeout(450);
  await shot('r11-n20-new-4-and-7-drawing-out.png');
  await page.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 15000 }).catch(() => {});
  await view(far.x + 7.5, far.y - 3.5, 38);
  await page.waitForTimeout(300);
  await shot('r11-n21-new-4-and-7-finished.png');
  await N(() => window.__numberz.world.clearFloor());
}

// ---------------------------------------------------------------- 1.0: sandbox save survives the main menu and a reload
await N(() => window.__numberz.save());
const sbSnap = await N(() => ({ seed: window.__numberz.world.seed, hub: window.__numberz.world.hub.size, n: [...window.__numberz.world.buildings].length, mode: window.__numberz.world.mode }));
await N(() => window.__numberz.showSplash());
await page.waitForTimeout(400);
const menuSB = await N(() => {
  const el = document.querySelector('.splash');
  const btns = [...el.querySelectorAll('.menu .btn')];
  const sizes = btns.map((b) => { const r = b.getBoundingClientRect(); return { t: (b.textContent || '').replace(/\s+/g, ' ').trim(), w: Math.round(r.width), h: Math.round(r.height) }; });
  const sandbox = sizes.find((b) => b.t.startsWith('SANDBOX'));
  const news = sizes.filter((b) => b.t.startsWith('NEW '));
  const labels = btns.map((b) => (b.childNodes[0]?.textContent || '').trim());
  return { sizes, sandbox, news, labels, n: sizes.length };
});
check('1.3.2: after a sandbox is saved, the menu is 4 buttons (Story / Sandbox / Survival / Settings) with no separate NEW buttons',
  menuSB.n === 4 && menuSB.labels.join('|') === 'STORY|SANDBOX|SURVIVAL|SETTINGS' && menuSB.news.length === 0 && /CONTINUE/.test(menuSB.sandbox?.t ?? ''), JSON.stringify({ labels: menuSB.labels, sandbox: menuSB.sandbox }));
check('1.0: the main menu buttons share one width and height',
  menuSB.sizes.length >= 4 && menuSB.sizes.every((b) => b.w === menuSB.sizes[0].w && b.h === menuSB.sizes[0].h), JSON.stringify(menuSB.sizes));
await shot('r11-01-menu-equal-buttons-sandbox-continue.png');
await page.reload();
await page.waitForFunction(() => !!window.__numberz);
await page.waitForTimeout(500);
const afterReload = await N(() => ({ splash: !!document.querySelector('.splash'), sandbox: document.querySelector('.splash .sandbox')?.textContent ?? '', pw: !!document.querySelector('.splash .pw') }));
check('1.0: a reload still shows the title screen with Sandbox Continue (no password)', afterReload.splash && !afterReload.pw && /CONTINUE/.test(afterReload.sandbox), JSON.stringify(afterReload));
await page.click('.splash .sandbox');   // v1.3.2: opens the Sandbox choice panel
const sbChoice = await N(() => ({ choice: !!document.querySelector('.splash .menu.choice'), btns: [...document.querySelectorAll('.splash .menu .btn')].map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()) }));
check('1.3.2: Sandbox with a save opens CONTINUE (detail line) / NEW GAME / BACK', sbChoice.choice && sbChoice.btns.length === 3 && /^CONTINUE/.test(sbChoice.btns[0]) && /\d×\d CPU/.test(sbChoice.btns[0]) && /^NEW GAME/.test(sbChoice.btns[1]) && /^BACK/.test(sbChoice.btns[2]), JSON.stringify(sbChoice));
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
const menuEscBack = await N(() => ({ choice: !!document.querySelector('.splash .menu.choice'), n: document.querySelectorAll('.splash .menu .btn').length, splash: window.__numberz.hud.splashOpen }));
check('1.3.2: Escape on the choice panel goes back to the 4-button menu', !menuEscBack.choice && menuEscBack.n === 4 && menuEscBack.splash, JSON.stringify(menuEscBack));
await page.click('.splash .sandbox');
await page.waitForSelector('.splash .menu.choice .back');
await page.click('.splash .menu.choice .back');
await page.waitForTimeout(150);
const sbBack2 = await N(() => ({ choice: !!document.querySelector('.splash .menu.choice'), n: document.querySelectorAll('.splash .menu .btn').length }));
check('1.3.2: BACK on the choice panel returns to the 4-button menu', !sbBack2.choice && sbBack2.n === 4, JSON.stringify(sbBack2));
await page.click('.splash .sandbox');
await page.waitForSelector('.splash .menu.choice .cont');
await page.click('.splash .menu.choice .cont');
await page.waitForTimeout(500);
const sbRestored = await N(() => ({ seed: window.__numberz.world.seed, hub: window.__numberz.world.hub.size, n: [...window.__numberz.world.buildings].length, mode: window.__numberz.world.mode }));
check('1.0: Sandbox Continue restores the saved board, settings and glitches', sbRestored.mode === 'sandbox' && sbRestored.seed === sbSnap.seed && sbRestored.hub === sbSnap.hub && sbRestored.n === sbSnap.n, JSON.stringify({ sbSnap, sbRestored }));

// back to story keeps the story save
await page.click('button.btn:has-text("SETTINGS")');
await page.waitForTimeout(200);
await page.click('.panel.settings .mode');
await page.waitForSelector('.splash');
await page.click('.splash .story');
await page.waitForSelector('.splash .menu.choice .cont');
await page.click('.splash .menu.choice .cont');
await page.waitForTimeout(300);
s = await state();
check('MAIN MENU → STORY MODE continues the story save', s.mode === 'story' && s.seed === P.seed);

// ---------------------------------------------------------------- 1.1: the button rows line up with the panels below them
{
  await N(() => window.__numberz.setPaused(true));
  await page.waitForTimeout(250);
  const measure = () => N(() => {
    const btns = [...document.querySelectorAll('.topright .btnrow button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: r.left, r: r.right, top: Math.round(r.top), w: r.width, sw: b.scrollWidth, cw: b.clientWidth }; });
    const cards = [...document.querySelectorAll('.topright .card')].filter((c) => getComputedStyle(c).display !== 'none').map((c) => { const r = c.getBoundingClientRect(); return { l: r.left, r: r.right }; });
    const rows = [...new Set(btns.map((b) => b.top))].sort((a, b) => a - b).map((t) => btns.filter((b) => b.top === t));
    return { rows: rows.map((r) => r.map((b) => b.t)), cards, ok: rows.length === 2 && cards.length >= 1 && rows.every((r) => r.length === 3
      && cards.every((c) => Math.abs(r[0].l - c.l) <= 1 && Math.abs(r[2].r - c.r) <= 1)
      && r.every((b) => Math.abs(b.w - r[0].w) <= 1)), clipped: btns.filter((b) => b.sw > b.cw + 1).map((b) => b.t) };
  });
  const widths = [1440, 1280, 1100, 960, 880, 760];
  const res = [];
  for (const wd of widths) { await page.setViewportSize({ width: wd, height: 900 }); await page.waitForTimeout(250); const m = await measure(); res.push({ wd, ...m }); }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  check('1.1: RESUME / UNDO / CLEAR BOARD and SETTINGS / HELP? / CONTROLS: two rows of three equal buttons, exactly as wide as the goals / corners panels (same left and right edges) at every window width',
    res.every((r) => r.ok), res.map((r) => `${r.wd}px ${r.ok ? 'ok' : JSON.stringify(r)}`).join(' · '));
  check('1.1: …and no button label is cut off at any of those widths', res.every((r) => r.clipped.length === 0), res.filter((r) => r.clipped.length).map((r) => `${r.wd}: ${r.clipped.join(',')}`).join(' | '));
  const tr = await N(() => { const r = document.querySelector('.topright').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await page.mouse.move(5, 450); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r11-pause-menu-aligned.png'), clip: { x: Math.max(0, tr.x - 30), y: 0, width: Math.min(1440 - Math.max(0, tr.x - 30), tr.w + 44), height: Math.min(900, tr.y + tr.h + 20) } });
  if (!NO_SHOTS) console.log('  screenshot r11-pause-menu-aligned.png');
  await shot('r11-pause-menu-aligned-full.png');
  await N(() => window.__numberz.setPaused(false));
}

// ---------------------------------------------------------------- 1.1: the privacy page and its links
{
  await N(() => window.__numberz.showSplash());
  await page.waitForTimeout(400);
  const sl = await N(() => { const a = document.querySelector('.splash a.privlink'); const r = a?.getBoundingClientRect(); return { href: a?.getAttribute('href'), txt: a?.textContent, vis: !!r && r.width > 0 && r.top < innerHeight && r.bottom > 0 }; });
  check('1.1: the title screen has a visible PRIVACY link to /privacy', sl.href === '/privacy' && sl.vis && /PRIVACY/.test(sl.txt ?? ''), JSON.stringify(sl));
  await shot('r11-title-privacy-link.png');
  await page.click('.splash .settings');
  await page.waitForTimeout(250);
  const st = await N(() => { const a = document.querySelector('.panel.settings a.privlink'); const r = a?.getBoundingClientRect(); return { href: a?.getAttribute('href'), vis: !!r && r.width > 0 }; });
  check('1.1: Settings has a PRIVACY link to /privacy', st.href === '/privacy' && st.vis, JSON.stringify(st));
  await shot('r11-settings-privacy-link.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const pp = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const resp = await pp.goto(new URL('/privacy', url).href);
  const pTxt = await pp.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  check('1.1: /privacy opens the privacy statement (not the game) in the dev server', resp.status() === 200 && /Privacy Statement/.test(pTxt) && /What we collect/.test(pTxt) && !(await pp.evaluate(() => !!document.querySelector('#floor'))), `${resp.status()} ${pTxt.slice(0, 80)}`);
  check('1.1: the privacy page has no contact line, email address or placeholder', !/CONTACT|Email us|@|\[/i.test(pTxt), pTxt.slice(-160));
  await pp.screenshot({ path: path.join(outDir, 'r11-privacy-page.png'), fullPage: true }); if (!NO_SHOTS) console.log('  screenshot r11-privacy-page.png');
  await pp.click('a.back');
  await pp.waitForTimeout(800);
  check('1.1: its BACK link returns to the game', await pp.evaluate(() => !!document.querySelector('#floor')));
  await pp.close();
}

// ---------------------------------------------------------------- 1.1: a new sandbox with negatives ON in 9999 EXTREME mode
{
  await page.click('.splash .sandbox');   // v1.3.2: NEW GAME lives in the Sandbox choice panel
  await page.waitForSelector('.splash .menu.choice .newgame');
  await page.click('.splash .menu.choice .newgame');
  await page.waitForTimeout(200);
  const sbConf = await N(() => document.querySelector('.panel.confirm')?.textContent ?? '');
  check('1.3.2: NEW GAME over a saved sandbox still asks NEW SANDBOX? before replacing it', /NEW SANDBOX\?/.test(sbConf), sbConf.slice(0, 80));
  await page.click('.panel.confirm .yes');
  await page.waitForSelector('.panel.sandbox');
  await page.click('.panel.sandbox .seg.neg button[data-v="true"]');
  await page.click('.panel.sandbox .seg.big button[data-v="9999"]');
  await page.fill('.panel.sandbox .seedin', '4242');
  await shot('r11-sandbox-setup-9999-negatives.png');
  await page.click('.panel.sandbox .go');
  await page.waitForTimeout(600);
  await settleDrawout();
  await page.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 8000 }).catch(() => {});
  const nb = await N(() => { const w = window.__numberz.world; const wells = [...w.buildings].filter((b) => b.type === 'well'); return { cap: w.cap, extreme: w.sandbox.extreme, neg: wells.filter((b) => b.value < 0).map((b) => ({ v: b.value, x: b.x, y: b.y })), ones: wells.filter((b) => b.value === 1).length, goals: [...w.goals] }; });
  check('1.1: a new sandbox with negatives ON gets 1 or 2 negative glitches (−1 … −9) and still at least two 1s', (nb.neg.length === 1 || nb.neg.length === 2) && nb.neg.every((g) => g.v <= -1 && g.v >= -9) && nb.ones >= 2, JSON.stringify(nb.neg) + ` ones ${nb.ones}`);
  check('1.1: 9999 EXTREME: numbers stop at ±9999 and goals go past 999', nb.cap === 9999 && nb.extreme === true && nb.goals.some((g) => Math.abs(g) > 999) && nb.goals.every((g) => Math.abs(g) < 9999), nb.goals.join(','));
  const g = nb.neg[0];
  await view(g.x + 0.5, g.y + 0.5, 18);
  await page.waitForTimeout(300);
  await shot('r11-sandbox-negative-wells.png');
  await view(0.5, 0.5, 9);
  await page.waitForTimeout(300);
  await shot('r11-sandbox-negative-wells-board.png');
}

// ---------------------------------------------------------------- 1.2: phone / tablet touch controls (simulated touch in Chrome)
{
  const sizes = [[390, 844, true], [844, 390, true], [768, 1024, true], [1280, 800, false]];
  for (const [vw, vh, mobile] of sizes) {
    const tctx = await browser.newContext({ viewport: { width: vw, height: vh }, hasTouch: true, isMobile: mobile, deviceScaleFactor: 1 });
    await tctx.addInitScript(() => {  });
    const tp = await tctx.newPage();
    const terr = [];
    tp.on('pageerror', (e) => terr.push(e.message));
    const T = (fn, arg) => tp.evaluate(fn, arg);
    const tag = `${vw}x${vh}`;
    await tp.goto(new URL('/?seed=42', url).href);
    await tp.waitForSelector('.splash .menu');
    await tp.tap('.splash .story');
    if (await tp.$('.splash .menu.choice')) await tp.tap('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
    await tp.waitForTimeout(700);
    await T(() => document.querySelector('.tipbox .go')?.click());
    await T(() => window.__numberz.skipDrawout());
    await tp.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 8000 }).catch(() => {});
    await tp.waitForTimeout(300);
    const hidden0 = await T(() => ({ compact: document.documentElement.classList.contains('compact'), shown: getComputedStyle(document.querySelector('.touchbar')).display !== 'none', tool: window.__numberz.input.tool }));
    if (hidden0.compact) {
      check(`1.2.2 ${tag}: phone with no tool selected: the ROTATE / SWAP / DELETE / UNDO / REDO row is hidden`, !hidden0.shown && hidden0.tool === null, JSON.stringify(hidden0));
      await tp.tap('.toolbar .tool[data-tool="belt"]'); await tp.waitForTimeout(200);
    } else {
      check(`1.2.2 ${tag}: tablet / desktop touch: the row stays visible with no tool selected (unchanged)`, hidden0.shown && hidden0.tool === null, JSON.stringify(hidden0));
    }
    // the touch bar: shown, every button >= 44 px, clear of the toolbar, the top-right panels and the screen edges
    const bar = await T(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
      const tb = document.querySelector('.touchbar');
      const btns = [...tb.querySelectorAll('button')].map(box);
      const avoid = [document.querySelector('.toolbar'), ...document.querySelector('.topright').children].filter((e) => e.offsetParent !== null).map(box);
      const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
      return { touch: document.documentElement.classList.contains('touch'), shown: getComputedStyle(tb).display !== 'none', labels: [...tb.querySelectorAll('button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
        min: Math.min(...btns.map((b) => Math.min(b.w, b.h))), onScreen: btns.every((b) => b.l >= 0 && b.t >= 0 && b.r <= innerWidth && b.b <= innerHeight),
        clear: btns.every((b) => avoid.every((a) => !hit(a, b))), layout: tb.dataset.layout };
    });
    check(`1.2 ${tag}: touch buttons ROTATE / T / DELETE / UNDO / REDO shown, >= 44 px, on screen, clear of the toolbar and panels`,
      bar.touch && bar.shown && bar.labels.length === 5 && /ROTATE/.test(bar.labels[0]) && /^T/.test(bar.labels[1]) && /DELETE/.test(bar.labels[2]) && /UNDO/.test(bar.labels[3]) && /REDO/.test(bar.labels[4]) && bar.min >= 44 && bar.onScreen && bar.clear,
      `${bar.labels.join(' | ')} min ${bar.min} ${bar.layout}`);
    if (hidden0.compact) { await tp.tap('.toolbar .tool[data-tool="belt"]'); await tp.waitForTimeout(200); } // back to no tool, as a fresh game
    const page0 = await T(() => ({ sx: scrollX, sy: scrollY, ta: getComputedStyle(document.querySelector('#floor')).touchAction, help: document.querySelector('.navnote')?.textContent ?? '' }));
    check(`1.2 ${tag}: the board canvas is touch-action: none (no page scroll / zoom), the nav note says drag / pinch`, page0.ta === 'none' && /Drag/.test(page0.help) && /Pinch/.test(page0.help), JSON.stringify(page0));
    await tp.tap('.navnote .x');
    await tp.waitForTimeout(150);
    check(`1.2 ${tag}: the nav note's ✕ closes it with a tap`, await T(() => !window.__numberz.hud.navOpen));
    // aim the camera so the stream from the ring tail down to the CPU pin sits on open board
    const info = await T(() => { const W = window.__numberz.world; const ring = [...W.buildings].filter((b) => b.type === 'belt' && b.auto).map((b) => [b.x, b.y]); return { pin: W.pins[0], ring }; });
    const tail = info.ring.filter(([x]) => x === info.pin.x).sort((a, b) => b[1] - a[1])[0];
    await T(([px, py, ty]) => { const c = window.__numberz.camera; const span = py - ty + 1; c.scale = Math.max(18, Math.min(34, (c.height * 0.4) / span)); c.x = px + 0.5; c.y = (py + ty + 1) / 2; }, [info.pin.x, info.pin.y, tail[1]]);
    await tp.waitForTimeout(150);
    const tcT = (x, y) => T(([x, y]) => window.__numberz.tileCenter(x, y), [x, y]);
    const onBoard = (p) => T(([x, y]) => document.elementFromPoint(x, y)?.id === 'floor', p);
    await tp.tap('.toolbar .tool[data-tool="belt"]');
    const a = await tcT(tail[0], tail[1]), b = await tcT(info.pin.x, info.pin.y);
    const free = (await onBoard(a)) && (await onBoard(b));
    await tp.touchscreen.tap(a[0], a[1]);
    await tp.waitForTimeout(80);
    const r1 = await T(() => { const i = window.__numberz.input; return { tool: i.tool, wp: i.route.waypoints(), msg: document.querySelector('.status')?.textContent ?? '' }; });
    await tp.touchscreen.tap(b[0], b[1]);
    await tp.waitForTimeout(2400); // let the tapped tool's tooltip fade (touch tips show for 2.2 s)
    const r2 = await T(() => { const i = window.__numberz.input; const c = i.routeCheck; const el = document.querySelector('.routeconfirm'); const ok = el.querySelector('.ok'); const r = el.getBoundingClientRect();
      return { wp: i.route.waypoints(), valid: c?.valid, cells: c?.cells.length, shown: getComputedStyle(el).display !== 'none', okOn: !ok.disabled, w: Math.round(r.width), h: Math.round(r.height), onScreen: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; });
    check(`1.2 ${tag}: tap a start then an end: a green preview of the stream with a floating ✓ / ✗`,
      free && r1.tool === 'belt' && r1.wp.length === 1 && r2.wp.length === 2 && r2.valid === true && r2.cells === info.pin.y - tail[1] + 1 && r2.shown && r2.okOn && r2.onScreen && r2.h >= 44,
      `${JSON.stringify(r1.wp)} → ${JSON.stringify(r2)}`);
    await tp.screenshot({ path: path.join(outDir, `r12-${tag}.png`) }); if (!NO_SHOTS) console.log(`  screenshot r12-${tag}.png`);
    if (vw === 390) {
      // ✗ drops the plan and builds nothing
      const n0 = await T(() => window.__numberz.world.buildings.size);
      await tp.tap('.routeconfirm .no');
      await tp.waitForTimeout(150);
      const x1 = await T(() => ({ n: window.__numberz.world.buildings.size, act: window.__numberz.input.route.active, shown: getComputedStyle(document.querySelector('.routeconfirm')).display !== 'none' }));
      check('1.2: ✗ cancels the planned stream (nothing built, ✓ / ✗ gone)', x1.n === n0 && !x1.act && !x1.shown, JSON.stringify(x1));
      // an invalid plan (starting on the CPU) is red and ✓ is disabled
      const cpu = await tcT(0, 0);
      await tp.touchscreen.tap(cpu[0], cpu[1]); await tp.waitForTimeout(80);
      await tp.touchscreen.tap(a[0], a[1]); await tp.waitForTimeout(250);
      const bad = await T(() => { const i = window.__numberz.input; const c = i.routeCheck; const ok = document.querySelector('.routeconfirm .ok'); return { valid: c?.valid, reason: c?.reason, dis: ok.disabled, msg: document.querySelector('.status')?.textContent ?? '' }; });
      await tp.screenshot({ path: path.join(outDir, 'r12-390x844-invalid.png') }); if (!NO_SHOTS) console.log('  screenshot r12-390x844-invalid.png');
      check('1.2: an invalid plan (from the CPU) shows red with ✓ disabled and says why', bad.valid === false && bad.dis && /CPU/.test(bad.reason ?? '') , JSON.stringify(bad));
      await tp.tap('.routeconfirm .no');
      // re-plan and ✓: one stream, one undo step
      await tp.touchscreen.tap(a[0], a[1]); await tp.waitForTimeout(80);
      await tp.touchscreen.tap(b[0], b[1]); await tp.waitForTimeout(250);
      const h0 = await T(() => window.__numberz.input.history.size);
      await tp.tap('.routeconfirm .ok');
      await tp.waitForTimeout(250);
      const built = await T(([x, y0, y1]) => { const W = window.__numberz.world; let n = 0; for (let y = y0; y <= y1; y++) if (W.get(x, y)?.type === 'belt') n++; return { n, hist: window.__numberz.input.history.size, act: window.__numberz.input.route.active }; }, [info.pin.x, tail[1] + 1, info.pin.y - 1]);
      check('1.2: ✓ builds the whole planned stream as ONE undo step', built.n === info.pin.y - tail[1] - 1 && built.hist === h0 + 1 && !built.act, JSON.stringify({ ...built, h0 }));
      await tp.screenshot({ path: path.join(outDir, 'r12-390x844-built.png') }); if (!NO_SHOTS) console.log('  screenshot r12-390x844-built.png');
      await tp.tap('.touchbar .tundo'); await tp.waitForTimeout(200);
      const und = await T(([x, y0, y1]) => { const W = window.__numberz.world; let n = 0; for (let y = y0; y <= y1; y++) if (W.get(x, y)?.type === 'belt' && !W.get(x, y).auto) n++; return n; }, [info.pin.x, tail[1] + 1, info.pin.y - 1]);
      check('1.2: one tap on UNDO takes the whole stream back', und === 0, `${und} left`);
      await tp.tap('.touchbar .tredo'); await tp.waitForTimeout(200);
      const red = await T(([x, y0, y1]) => { const W = window.__numberz.world; let n = 0; for (let y = y0; y <= y1; y++) if (W.get(x, y)?.type === 'belt') n++; return n; }, [info.pin.x, tail[1] + 1, info.pin.y - 1]);
      check('1.2: REDO puts it back', red === info.pin.y - tail[1] - 1, `${red}`);
      // DELETE mode: tap a stream square to remove it
      await tp.tap('.touchbar .tdel'); await tp.waitForTimeout(100);
      const mid = await tcT(info.pin.x, info.pin.y - 2);
      await tp.touchscreen.tap(mid[0], mid[1]); await tp.waitForTimeout(150);
      const del = await T(([x, y]) => ({ dm: window.__numberz.input.deleteMode, gone: window.__numberz.world.get(x, y)?.type !== 'belt', on: document.querySelector('.touchbar .tdel').classList.contains('on') }), [info.pin.x, info.pin.y - 2]);
      check('1.2: DELETE button arms delete mode and a tap removes that building', del.dm && del.gone && del.on, JSON.stringify(del));
      await tp.tap('.touchbar .tdel'); await tp.waitForTimeout(100);
      // tools: tap the toolbar, then a square (unlock everything for this check)
      await T(() => { window.__numberz.world.unlockAll(); });
      await tp.waitForTimeout(100);
      await tp.tap('.toolbar .tool[data-tool="adder"]');
      const spot = [info.pin.x + 3, info.pin.y - 4];
      const sp = await tcT(spot[0], spot[1]);
      const spFree = await onBoard(sp);
      const before = await T(([x, y]) => window.__numberz.world.get(x, y)?.type ?? null, spot);
      await tp.touchscreen.tap(sp[0], sp[1]); await tp.waitForTimeout(150);
      const pl = await T(([x, y]) => ({ tool: window.__numberz.input.tool, t: window.__numberz.world.get(x, y)?.type ?? null, dir: window.__numberz.world.get(x, y)?.dir }), spot);
      await tp.tap('.touchbar .rot'); await tp.waitForTimeout(100);
      const rot = await T(([x, y]) => window.__numberz.world.get(x, y)?.dir, spot);
      check('1.2: tap a tool, then a square, places it; ROTATE turns it', spFree && before === null && pl.tool === 'adder' && pl.t === 'adder' && rot !== pl.dir, JSON.stringify({ spFree, before, pl, rot }));
      await tp.keyboard.press('Escape');
      // one-finger drag pans; a two-finger pinch zooms around its centre (raw CDP touch events)
      const cdp = await tctx.newCDPSession(tp);
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
      const c0 = await T(() => { const c = window.__numberz.camera; return { x: c.x, y: c.y, s: c.scale }; });
      const sx = Math.round(vw / 2), sy = Math.round(vh * 0.45);
      await touch('touchStart', [[sx, sy]]);
      for (let k = 1; k <= 8; k++) { await touch('touchMove', [[sx + k * 10, sy + k * 5]]); await tp.waitForTimeout(16); }
      await touch('touchEnd', []);
      await tp.waitForTimeout(100);
      const c1 = await T(() => { const c = window.__numberz.camera; return { x: c.x, y: c.y, s: c.scale, wp: window.__numberz.input.route.waypoints().length }; });
      const dxw = (c0.x - c1.x) * c0.s, dyw = (c0.y - c1.y) * c0.s;
      check('1.2: a one-finger drag pans the board by the finger distance (and is not a tap)', Math.abs(dxw - 80) < 3 && Math.abs(dyw - 40) < 3 && c1.s === c0.s && c1.wp === 0, `moved ${dxw.toFixed(1)}, ${dyw.toFixed(1)} px`);
      const under = await T(([x, y]) => window.__numberz.camera.screenToWorld(x, y), [sx, sy]);
      await touch('touchStart', [[sx - 40, sy], [sx + 40, sy]]);
      for (let k = 1; k <= 8; k++) { await touch('touchMove', [[sx - 40 - k * 5, sy], [sx + 40 + k * 5, sy]]); await tp.waitForTimeout(16); }
      await touch('touchEnd', []);
      await tp.waitForTimeout(100);
      const c2 = await T(([x, y]) => ({ s: window.__numberz.camera.scale, w: window.__numberz.camera.screenToWorld(x, y) }), [sx, sy]);
      const want = Math.min(130, c1.s * 160 / 80);
      const drift = Math.hypot(c2.w[0] - under[0], c2.w[1] - under[1]) * c2.s;
      check('1.2: a pinch zooms around the pinch centre (fingers 80 → 160 px apart ≈ 2× zoom)', Math.abs(c2.s - want) < 0.5 && drift < 2, `scale ${c1.s.toFixed(1)} → ${c2.s.toFixed(1)} (want ${want.toFixed(1)}), centre drift ${drift.toFixed(2)} px`);
      for (let n = 0; n < 6; n++) { await touch('touchStart', [[sx - 10, sy], [sx + 10, sy]]); await touch('touchMove', [[sx - 150, sy], [sx + 150, sy]]); await touch('touchEnd', []); }
      const cmax = await T(() => window.__numberz.camera.scale);
      check('1.2: pinch zoom stops at the same zoom limit as the mouse wheel', cmax <= 130 + 1e-6 && cmax >= 129, `${cmax}`);
      const sc = await T(() => ({ sx: scrollX, sy: scrollY, vv: visualViewport?.scale ?? 1 }));
      check('1.2: no page scroll or browser zoom after drags and pinches', sc.sx === 0 && sc.sy === 0 && sc.vv === 1, JSON.stringify(sc));
      // help + controls mention touch
      await tp.tap('.mmenubtn'); await tp.waitForTimeout(120); await tp.tap('.mmenu .mhelp'); // 1.2.1: phones open Help from the ☰ menu
      await tp.waitForTimeout(250);
      const helpTxt = await T(() => document.querySelector('.panel')?.textContent ?? '');
      check('1.2: HOW TO PLAY on a touch device explains the touch controls', /TOUCH/i.test(helpTxt) && /✓/.test(helpTxt) && /[Pp]inch/.test(helpTxt), helpTxt.slice(0, 120));
      await tp.screenshot({ path: path.join(outDir, 'r12-390x844-help.png') }); if (!NO_SHOTS) console.log('  screenshot r12-390x844-help.png');
      await cdp.detach();
    }
    check(`1.2 ${tag}: no page errors in the touch run`, terr.length === 0, terr.slice(0, 2).join(' | '));
    await tctx.close();
  }
  // mouse / keyboard (no touch): the touch bar stays hidden
  const dk = await N(() => ({ touch: document.documentElement.classList.contains('touch'), bar: getComputedStyle(document.querySelector('.touchbar')).display }));
  check('1.2: with mouse and keyboard only, no touch buttons are shown', !dk.touch && dk.bar === 'none', JSON.stringify(dk));
}

// ---------------------------------------------------------------- 1.2.1: the phone layout (☰ menu, slim goal bar), zoom-out, full screen, long-press delete
{
  const box = `const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };`;
  const inView = (b, vw, vh) => !!b && b.w > 0 && b.l >= -0.5 && b.t >= -0.5 && b.r <= vw + 0.5 && b.b <= vh + 0.5;
  const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const openCtx = async (vw, vh, mobile = true, touch = true) => {
    const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, hasTouch: touch, isMobile: mobile, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => {  });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(new URL('/?seed=42', url).href);
    await p.waitForSelector('.splash .menu');
    return { ctx, p, errs, T: (fn, arg) => p.evaluate(fn, arg) };
  };
  const startStory = async (p, T) => {
    await p.tap('.splash .story');
    if (await p.$('.splash .menu.choice')) await p.tap('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
    await p.waitForTimeout(700);
  };
  const settle = async (p, T) => {
    await T(() => window.__numberz.skipDrawout());
    await p.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(250);
  };

  // ---- title screen, portrait: no dark cloud over the cat's face (390 and 360 wide)
  for (const [vw, vh] of [[390, 844], [360, 740]]) {
    const { ctx, p, errs, T } = await openCtx(vw, vh);
    await p.waitForTimeout(400);
    const ti = await T(() => { const el = document.querySelector('.splash'); const sc = el.querySelector('.splashscrim'); const cs = getComputedStyle(sc);
      const fb = parseFloat(el.style.getPropertyValue('--faceb')); const logo = el.querySelector('.logo canvas').getBoundingClientRect(); const sub = el.querySelector('.logosub')?.textContent;
      const menu = el.querySelector('.menu').getBoundingClientRect();
      return { portrait: el.classList.contains('portrait'), bg: cs.backgroundImage.slice(0, 60), fb, logoTop: logo.top, menuB: menu.bottom, menuR: menu.right, menuL: menu.left, sub }; });
    check(`1.2.1 ${vw}x${vh} title: portrait tint is a gradient that only starts below the cat's face (above the logo); menu on screen; BUILD 1.3.3`,
      ti.portrait && /^linear-gradient/.test(ti.bg) && ti.fb > 40 && ti.fb <= ti.logoTop + 30 && ti.menuB <= vh && ti.menuL >= 0 && ti.menuR <= vw && /BUILD 1\.3/.test(ti.sub ?? ''), JSON.stringify(ti));
    // fresh save: the welcome tip fits the phone and uses touch wording; every popup fits a 360 px screen
    await startStory(p, T);
    const tip = await T(() => { const el = document.querySelector('.tipbox'); const r = el.getBoundingClientRect(); return { open: getComputedStyle(el).display !== 'none', l: r.left, r: r.right, t: r.top, b: r.bottom, sw: el.scrollWidth, cw: el.clientWidth, txt: el.textContent }; });
    check(`1.2.1 ${vw}x${vh}: the welcome popup on a fresh save fits the screen (no text cut off) and says to tap, not "hit [1]"`,
      tip.open && tip.l >= 0 && tip.r <= vw && tip.t >= 0 && tip.b <= vh && tip.sw <= tip.cw + 1 && /Tap the STREAM tool/.test(tip.txt) && !/hit \[1\]/.test(tip.txt), JSON.stringify({ ...tip, txt: tip.txt.slice(0, 80) }));
    await p.tap('.tipbox .go');
    await settle(p, T);
    if (vw === 360) {
      const panels = [];
      const measure = async (name) => { await p.waitForTimeout(250); panels.push([name, await T(() => { const el = [...document.querySelectorAll('.overlay .panel, .card.result, .tipbox')].find((e) => e.offsetParent !== null && getComputedStyle(e).display !== 'none'); if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, sw: el.scrollWidth, cw: el.clientWidth }; })]); };
      const menuItem = async (cls) => { await p.tap('.mmenubtn'); await p.waitForTimeout(150); await p.tap(`.mmenu .${cls}`); };
      await menuItem('mhelp'); await measure('help'); await p.tap('.overlay .panel .ptitle .x');
      await menuItem('msettings'); await measure('settings'); await p.tap('.overlay .panel .ptitle .x');
      await menuItem('mcontrols'); await measure('controls'); await p.tap('.overlay .panel .ptitle .x');
      await menuItem('mclear'); await measure('clear-board confirm'); await p.tap('.panel.confirm .btn:not(.yes)').catch(async () => { await T(() => window.__numberz.hud.closeOverlay?.()); });
      await T(() => window.__numberz.setPaused(true)); await measure('paused (no panel)');
      await T(() => window.__numberz.setPaused(false));
      await T(() => window.__numberz.hud.showStageComplete(window.__numberz.world, () => {})); await measure('level complete');
      await T(() => window.__numberz.hud.closeOverlay?.());
      await T(() => window.__numberz.hud.showResult({ time: 61, parts: 12, area: 30, stars: 2, par: { time: 90, parts: 10, area: 40 } }, { first: false, best: { time: 50, parts: 10, area: 30, stars: 3 }, isNew: { time: false, parts: false, area: false, stars: false } }, 'L1 SCORE')); await measure('level score card');
      await T(() => window.__numberz.hud.hideResult());
      const bad = panels.filter(([n, r]) => r && !(r.l >= 0 && r.r <= 360 && r.t >= 0 && r.b <= 740 && r.sw <= r.cw + 1));
      check('1.2.1 360x740: help, settings, controls, clear-board confirm, level complete and the score card all fit the screen (no sideways overflow)',
        bad.length === 0 && panels.filter(([, r]) => r).length >= 5, JSON.stringify(panels.map(([n, r]) => [n, r && [Math.round(r.l), Math.round(r.t), Math.round(r.r), Math.round(r.b)]])));
    }
    check(`1.2.1 ${vw}x${vh}: no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // ---- the game on a phone (390x844): ☰ menu, slim goal bar, shorter touch row, zoom-out, full screen, long-press delete
  {
    const vw = 390, vh = 844;
    const { ctx, p, errs, T } = await openCtx(vw, vh);
    await startStory(p, T);
    await p.tap('.tipbox .go');
    await settle(p, T);
    const hid = await T(() => getComputedStyle(document.querySelector('.touchbar')).display !== 'none');
    check('1.2.2 phone: with no tool selected the touch row is hidden', hid === false, String(hid));
    await p.tap('.toolbar .tool[data-tool="belt"]'); await p.waitForTimeout(200);
    const lay = await T(new Function(`${box} const tr = document.querySelector('.topright'); const tb = [...document.querySelectorAll('.touchbar button')].map(box);
      return { compact: document.documentElement.classList.contains('compact'), topright: getComputedStyle(tr).display, brand: getComputedStyle(document.querySelector('.brand')).display,
        bar: box(document.querySelector('.mbar')), goal: document.querySelector('.mgoal').textContent, menuBtn: box(document.querySelector('.mmenubtn')), tb, toolbar: box(document.querySelector('.toolbar')),
        minScale: window.__numberz.camera.minScale };`));
    check('1.2.1 phone: the 6 top buttons and the STAGE / CORNERS panels are replaced by one ☰ button and one slim goal bar (≤ 48 px)',
      lay.compact && lay.topright === 'none' && lay.brand === 'none' && inView(lay.bar, vw, vh) && lay.bar.h <= 48 && lay.menuBtn.w >= 44 && lay.menuBtn.h >= 44,
      JSON.stringify({ bar: lay.bar, menuBtn: lay.menuBtn }));
    check('1.2.1 phone: the goal bar shows the stage, live count and the current target ("STAGE 1/3 · 0/4 ●○○○ · L1: …")', /^STAGE 1\/3\s*0\/\d+/.test(lay.goal) && /L1: 0 → \w+ PIN/.test(lay.goal), lay.goal);
    await p.tap('.toolbar .tool[data-tool="belt"]'); await p.waitForTimeout(200); // back to no tool
    check('1.2.1 phone: the touch row is shorter (44 px tall, ≥ 44 wide), on screen, clear of the goal bar and the toolbar',
      lay.tb.length === 5 && lay.tb.every((b) => Math.round(b.h) === 44 && b.w >= 44 && inView(b, vw, vh) && !hit(b, lay.bar) && !hit(b, lay.toolbar)), JSON.stringify(lay.tb.map((b) => [Math.round(b.l), Math.round(b.t), Math.round(b.w), Math.round(b.h)])));
    // ☰ menu
    await p.tap('.mmenubtn');
    await p.waitForTimeout(150);
    const mm = await T(new Function(`${box} const m = document.querySelector('.mmenu'); return { open: m.classList.contains('open'), box: box(m), items: [...m.querySelectorAll('button')].filter((b) => b.style.display !== 'none').map((b) => ({ ...box(b), label: b.textContent })) };`));
    check('1.2.1 phone: ☰ opens a dropdown with PAUSE, SETTINGS, HELP?, CONTROLS, FULL SCREEN, CLEAR BOARD (each ≥ 44 px, on screen)',
      mm.open && inView(mm.box, vw, vh) && mm.items.map((i) => i.label).join('|') === 'PAUSE|SETTINGS|HELP?|⌨ CONTROLS|⛶ FULL SCREEN|CLEAR BOARD' && mm.items.every((i) => i.h >= 44 && inView(i, vw, vh)),
      JSON.stringify({ open: mm.open, box: mm.box, items: mm.items.map((i) => `${i.label}:${Math.round(i.h)}`) }));
    // a tap outside closes it and does nothing on the board
    await p.tap('.toolbar .tool[data-tool="belt"]');
    await p.waitForTimeout(100);
    const toolAfterOutside = await T(() => window.__numberz.input.tool);
    await p.tap('.mmenubtn'); await p.waitForTimeout(100);
    const c0 = await T(() => window.__numberz.tileCenter(0, 4));
    await p.touchscreen.tap(c0[0], c0[1]);
    await p.waitForTimeout(120);
    const out = await T(() => ({ open: document.querySelector('.mmenu').classList.contains('open'), route: window.__numberz.input.route.active }));
    check('1.2.1 phone: tapping outside the open menu closes it (and that tap does not start anything on the board)', !out.open && !out.route, JSON.stringify({ ...out, toolAfterOutside }));
    // PAUSE / RESUME
    await p.tap('.mmenubtn'); await p.waitForTimeout(100); await p.tap('.mmenu .mpause'); await p.waitForTimeout(150);
    const pz = await T(() => ({ paused: window.__numberz.paused, closed: !document.querySelector('.mmenu').classList.contains('open') }));
    await p.tap('.mmenubtn'); await p.waitForTimeout(150);
    const rl = await T(() => document.querySelector('.mmenu .mpause').textContent);
    await p.tap('.mmenu .mpause'); await p.waitForTimeout(150);
    const pz2 = await T(() => window.__numberz.paused);
    check('1.2.1 phone: ☰ → PAUSE pauses (the item then reads RESUME and resumes)', pz.paused && pz.closed && rl === 'RESUME' && !pz2, JSON.stringify({ pz, rl, pz2 }));
    // SETTINGS / HELP / CONTROLS / CLEAR BOARD (keeps its confirm)
    const opened = [];
    for (const [cls, kind] of [['msettings', 'settings'], ['mhelp', 'help'], ['mcontrols', 'controls']]) {
      await p.tap('.mmenubtn'); await p.waitForTimeout(100); await p.tap(`.mmenu .${cls}`); await p.waitForTimeout(200);
      opened.push([kind, await T(() => window.__numberz.hud.overlayName)]);
      await p.tap('.overlay .panel .ptitle .x'); await p.waitForTimeout(150);
    }
    const n0 = await T(() => window.__numberz.world.buildings.size);
    await p.tap('.mmenubtn'); await p.waitForTimeout(100); await p.tap('.mmenu .mclear'); await p.waitForTimeout(200);
    const conf = await T(() => ({ kind: window.__numberz.hud.overlayName, n: window.__numberz.world.buildings.size }));
    await T(() => window.__numberz.hud.closeOverlay?.());
    check('1.2.1 phone: ☰ → SETTINGS / HELP? / CONTROLS open their panels; CLEAR BOARD asks first (nothing cleared yet)',
      opened.every(([k, o]) => k === o) && conf.kind === 'confirm' && conf.n === n0, JSON.stringify({ opened, conf }));
    // goal bar → the full goal list + corners; again → folded
    await p.tap('.mgoal'); await p.waitForTimeout(200);
    const gp = await T(new Function(`${box} const m = document.querySelector('.mpanel'); return { open: m.classList.contains('open'), box: box(m), rows: m.querySelectorAll('.checklist .crow').length, corners: !!m.querySelector('.card.side .urow'), levels: window.__numberz.world.levelCount, tbTop: Math.min(...[...document.querySelectorAll('.touchbar button')].map((b) => b.getBoundingClientRect().top)), scroll: m.scrollHeight > m.clientHeight + 1 };`));
    check('1.2.1 phone: tapping the goal bar opens the full goal list and the corners (on screen, above the touch row)',
      gp.open && gp.rows === gp.levels && gp.corners && inView(gp.box, vw, vh) && gp.box.b <= gp.tbTop, JSON.stringify(gp));
    await p.tap('.mgoal'); await p.waitForTimeout(150);
    check('1.2.1 phone: tapping it again folds it away', await T(() => !document.querySelector('.mpanel').classList.contains('open')));
    // full screen: the API where it exists …
    await p.tap('.mmenubtn'); await p.waitForTimeout(100); await p.tap('.mmenu .mfs'); await p.waitForTimeout(400);
    const fs1 = await T(() => ({ sup: document.querySelector('.mmenu .mfs').dataset.fs, on: !!document.fullscreenElement, tip: getComputedStyle(document.querySelector('.tipbox')).display !== 'none' && /Home Screen/.test(document.querySelector('.tipbox').textContent) }));
    let fsOff = null;
    if (fs1.on) {
      await p.tap('.mmenubtn'); await p.waitForTimeout(100);
      const lbl = await T(() => document.querySelector('.mmenu .mfs').textContent);
      await p.tap('.mmenu .mfs'); await p.waitForTimeout(400);
      fsOff = { lbl, on: await T(() => !!document.fullscreenElement) };
    }
    if (fs1.tip) await p.tap('.tipbox .go');
    check('1.2.1 phone: ☰ → FULL SCREEN uses the Fullscreen API where the browser has it (Chrome: standard); the item then reads EXIT FULL SCREEN and turns it off',
      fs1.sup === 'standard' && fs1.on && fsOff?.lbl === '⛶ EXIT FULL SCREEN' && fsOff.on === false, JSON.stringify({ fs1, fsOff }));
    // … and the Add to Home Screen tip where it doesn't (iPhone Safari has no element full screen)
    await T(() => { for (const k of ['fullscreenEnabled', 'webkitFullscreenEnabled', 'webkitFullScreenEnabled']) Object.defineProperty(document, k, { value: false, configurable: true }); for (const k of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) Object.defineProperty(Element.prototype, k, { value: undefined, configurable: true }); });
    await p.tap('.mmenubtn'); await p.waitForTimeout(100); await p.tap('.mmenu .mfs'); await p.waitForTimeout(300);
    const fs2 = await T(new Function(`${box} const t = document.querySelector('.tipbox'); return { shown: getComputedStyle(t).display !== 'none', txt: t.textContent, box: box(t), on: !!document.fullscreenElement };`));
    check('1.2.1 phone: without element full screen (iPhone Safari) the button shows "tap Share, then Add to Home Screen" (fits the screen)',
      fs2.shown && /Share/.test(fs2.txt) && /Add to Home Screen/.test(fs2.txt) && !fs2.on && inView(fs2.box, vw, vh), JSON.stringify({ ...fs2, txt: fs2.txt.slice(0, 90) }));
    if (fs2.shown) await p.tap('.tipbox .go');
    const man = await T(async () => { const l = document.querySelector('link[rel="manifest"]'); const r = await fetch(l.href); const j = await r.json(); const ic = await fetch(j.icons[0].src); return { ok: r.ok, name: j.name, display: j.display, icon: ic.ok && (ic.headers.get('content-type') || '').includes('png'), apple: !!document.querySelector('link[rel="apple-touch-icon"]'), cap: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content }; });
    check('1.2.1: the web app manifest (Numberz, full screen / standalone) and its icons are served; Home Screen meta tags present', man.ok && man.name === 'Numberz' && /fullscreen|standalone/.test(man.display) && man.icon && man.apple && man.cap === 'yes', JSON.stringify(man));
    // long-press in Delete mode removes a whole stream (one undo step), with a red cue during the hold
    const ln = await T(() => { const W = window.__numberz.world; for (let x = 3; x <= 9; x++) W.place('belt', x, 6, 1, 3, true); return W.beltLine(6, 6).length; });
    await T(() => { const c = window.__numberz.camera; c.scale = 34; c.x = 6.5; c.y = 6.5; });
    await p.tap('.touchbar .tdel'); await p.waitForTimeout(100);
    const cdp = await ctx.newCDPSession(p);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
    const h0 = await T(() => window.__numberz.input.history.size);
    const [hx, hy] = await T(() => window.__numberz.tileCenter(6, 6));
    await touch('touchStart', [[hx, hy]]);
    await p.waitForTimeout(250);
    const cue = await T(() => window.__numberz.input.hold?.tiles.length ?? 0);
    await p.waitForTimeout(400);
    await touch('touchEnd', []);
    await p.waitForTimeout(100);
    const lp = await T(() => { const W = window.__numberz.world; let left = 0; for (let x = 3; x <= 9; x++) if (W.get(x, 6)?.type === 'belt') left++; return { left, hist: window.__numberz.input.history.size }; });
    check('1.2.1 phone: in Delete mode a ½ s long-press glows the stream red, then removes the WHOLE stream as one undo step', cue === ln && ln === 7 && lp.left === 0 && lp.hist === h0 + 1, JSON.stringify({ ln, cue, ...lp, h0 }));
    await p.tap('.touchbar .tundo'); await p.waitForTimeout(150);
    const back = await T(() => { const W = window.__numberz.world; let n = 0; for (let x = 3; x <= 9; x++) if (W.get(x, 6)?.type === 'belt') n++; return n; });
    check('1.2.1 phone: one UNDO brings the whole stream back', back === 7, `${back}`);
    await p.tap('.touchbar .tdel'); await p.waitForTimeout(100);
    // zoom out: pinch all the way → the whole board fits; still ~60 fps with a big factory
    await T(() => {
      const w = window.__numberz.world;
      w.clearFloor(); w.clearWells(); w.unlockAll(); // CPU on (Stage 1 keeps it off until L1), so the glitches stream
      const vals = [7, 13, -2, 24, -37, 41, 58, -63, 79, 82, 96, -11, 5, 44, -90, 31, 66, 72, -19, 3];
      for (let r = 0; r < 20; r++) {
        const y = -30 + r * 3;
        w.addWell(-40, y, vals[r]);
        for (let x = -39; x < -3; x++) w.place('belt', x, y, 1, 3, true);
        w.addWell(40, y + 1, -vals[r]);
        for (let x = 39; x > 3; x--) w.place('belt', x, y + 1, 3, 1, true);
      }
      for (let i = 0; i < 60 * 80; i++) w.step();
    });
    const sx = vw / 2, sy = vh / 2;
    for (let n = 0; n < 12; n++) { await touch('touchStart', [[sx - 150, sy], [sx + 150, sy]]); await touch('touchMove', [[sx - 100, sy], [sx + 100, sy]]); await touch('touchMove', [[sx - 20, sy], [sx + 20, sy]]); await touch('touchEnd', []); }
    await T(() => { const c = window.__numberz.camera; c.x = 0; c.y = 0; });
    await p.waitForTimeout(1500);
    const z = await T(async () => { const c = window.__numberz.camera; const fps = await new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); });
      return { scale: c.scale, min: c.minScale, board: 96 * c.scale, fps, tokens: window.__numberz.world.tokenCount() }; });
    check('1.2.1 phone: pinching all the way out shows the whole 96×96 board (limit from board size and screen, not a fixed 18)', Math.abs(z.scale - z.min) < 1e-6 && z.board <= vw && z.min < 18, `scale ${z.scale.toFixed(2)} px/tile → board ${z.board.toFixed(0)} px wide`);
    check('1.2.1 phone: fully zoomed out over a big factory it still runs at ~60 fps', z.tokens >= 1000 && z.fps >= 55, `${z.tokens} tokens at ${z.fps.toFixed(0)} fps`);
    await cdp.detach();
    check('1.2.1 phone 390x844: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // ---- phone on its side (844x390): compact too, everything on screen and clear
  {
    const vw = 844, vh = 390;
    const { ctx, p, errs, T } = await openCtx(vw, vh);
    await startStory(p, T);
    await p.tap('.tipbox .go');
    await settle(p, T);
    await p.tap('.toolbar .tool[data-tool="belt"]'); await p.waitForTimeout(200);
    const L = await T(new Function(`${box} return { compact: document.documentElement.classList.contains('compact'), bar: box(document.querySelector('.mbar')), tb: [...document.querySelectorAll('.touchbar button')].map(box), toolbar: box(document.querySelector('.toolbar')) };`));
    await p.tap('.mmenubtn'); await p.waitForTimeout(150);
    const mb = await T(new Function(`${box} return [...document.querySelectorAll('.mmenu button')].filter((b) => b.style.display !== 'none').map(box);`));
    check('1.2.1 844x390: compact layout; goal bar, touch row (44 px) and every ☰ item on screen without overlaps',
      L.compact && inView(L.bar, vw, vh) && L.bar.h <= 48 && L.tb.every((b) => Math.round(b.h) === 44 && inView(b, vw, vh) && !hit(b, L.bar) && !hit(b, L.toolbar)) && mb.length === 6 && mb.every((b) => inView(b, vw, vh) && b.h >= 44),
      JSON.stringify({ bar: L.bar, tb0: L.tb[0], m: mb.map((b) => Math.round(b.b)) }));
    check('1.2.1 844x390: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // ---- desktop (1280x800, mouse): unchanged
  {
    const { ctx, p, errs, T } = await openCtx(1280, 800, false, false);
    await p.click('.splash .story');
    if (await p.$('.splash .menu.choice')) await p.click('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
    await p.waitForTimeout(700);
    await T(() => document.querySelector('.tipbox .go')?.click());
    await settle(p, T);
    const d = await T(() => ({ compact: document.documentElement.classList.contains('compact'), touch: document.documentElement.classList.contains('touch'), tr: getComputedStyle(document.querySelector('.topright')).display,
      btns: [...document.querySelectorAll('.topright .btnrow button')].map((b) => b.textContent), mbar: getComputedStyle(document.querySelector('.mbar')).display, brand: getComputedStyle(document.querySelector('.brand')).visibility,
      minScale: window.__numberz.camera.minScale, tip: document.querySelector('.tipbox').textContent }));
    check('1.2.1 desktop 1280x800: unchanged — the 6 top buttons and panels, no ☰ / goal bar, mouse zoom limit still 18',
      !d.compact && !d.touch && d.tr !== 'none' && d.btns.length === 6 && d.mbar === 'none' && d.brand !== 'hidden' && d.minScale === 18, JSON.stringify(d).slice(0, 300));
    check('1.2.1 desktop: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
}

// ---------------------------------------------------------------- 1.2.2: opening camera + sound, results card timer + pause, phone ticker
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const T = (fn, arg) => p.evaluate(fn, arg);
  await p.goto(new URL('/?seed=42', url).href);
  await p.waitForSelector('.splash .menu');
  await p.click('.splash .story');
  if (await p.$('.splash .menu.choice')) await p.click('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
  await p.waitForTimeout(600);
  await T(() => { window.__numberz.hud.hideTipBox(); window.__numberz.playSandbox({ hub: 6, wells: 28, tools: 'all', disabled: [], negatives: false, big: false, extreme: false, seed: 777 }); });
  await p.waitForTimeout(1500);
  const fr = await T(() => {
    const n = window.__numberz, d = n.drawout, c = n.camera, w = n.world;
    if (!d) return null;
    const pts = d.cells.map((st) => [st.gx, st.gy]);
    const h = w.hub;
    const all = [...w.buildings].filter((b) => b.type === 'belt' && !b.auto).map((b) => [b.x, b.y]);
    const on = (x, y) => { const [sx, sy] = c.worldToScreen(x, y); return sx >= 0 && sx <= c.width && sy >= 0 && sy <= c.height; };
    return { intro: n.intro, strokes: d.strokes, laid: d.laid, glitchOn: pts.every(([x, y]) => on(x + 0.5, y + 0.5)), drawnOn: all.every(([x, y]) => on(x + 0.5, y + 0.5)), drawn: all.length,
      cpuOn: on(h.x, h.y) && on(h.x + h.size, h.y + h.size), scale: c.scale, ticks: n.audio.played.filter((x) => x.startsWith('drawtick')).length,
      tip: n.hud.tipOpen, nav: n.hud.navOpen, toasts: document.querySelectorAll('.toast').length };
  });
  check('1.2.2 opening: during the sandbox draw-out the camera shows every glitch, every square drawn so far and the CPU',
    !!fr && fr.intro.on && fr.strokes >= 21 && fr.laid > 0 && fr.glitchOn && fr.drawnOn && fr.cpuOn, JSON.stringify(fr));
  check('1.2.2 opening: a soft tick plays as the numbers draw themselves', !!fr && fr.ticks >= 3, JSON.stringify({ ticks: fr?.ticks }));
  check('1.2.2 opening: no tips, notes or toasts on screen while the streams draw themselves', !!fr && !fr.tip && !fr.nav && fr.toasts === 0, JSON.stringify({ tip: fr?.tip, nav: fr?.nav, toasts: fr?.toasts }));
  await p.waitForFunction(() => !window.__numberz.intro.on, null, { timeout: 25000 }).catch(() => {});
  const SCORE = () => window.__numberz.hud.showResult({ time: 61, parts: 12, area: 30, stars: 2, par: { time: 90, parts: 10, area: 40 } }, { first: false, best: { time: 50, parts: 10, area: 30, stars: 3 }, isNew: { time: false, parts: false, area: false, stars: false } }, 'STAGE 1 · L3 = 8');
  await T(() => { window.__numberz.setPaused(false); });
  const t0 = await T(() => window.__numberz.world.tick);
  await T(SCORE);
  await p.waitForTimeout(600);
  const pz = await T((t0) => ({ card: !!document.querySelector('.card.result'), paused: window.__numberz.paused, hold: window.__numberz.resultHold, tick: window.__numberz.world.tick, t0 }), t0);
  await p.waitForTimeout(1500);
  const pz2 = await T(() => window.__numberz.world.tick);
  check('1.2.3 results card: while it shows, the game keeps playing (the simulation clock keeps moving)', pz.card && !pz.paused && pz2 > pz.tick, JSON.stringify({ ...pz, later: pz2 }));
  await p.waitForTimeout(2200);
  const mid = await T(() => !!document.querySelector('.card.result'));
  await p.waitForFunction(() => !document.querySelector('.card.result'), null, { timeout: 4000 }).catch(() => {});
  await p.waitForTimeout(300);
  const end = await T((tick) => ({ card: !!document.querySelector('.card.result'), paused: window.__numberz.paused, moved: window.__numberz.world.tick > tick }), pz.tick);
  check('1.2.2 results card: still up after ~4.3 s, gone by ~5.5 s, and the game plays on', mid && !end.card && !end.paused && end.moved, JSON.stringify({ mid, ...end }));
  await T(() => { window.__numberz.setPaused(true); });
  await T(SCORE);
  await p.waitForTimeout(300);
  await p.click('.card.result .x');
  await p.waitForTimeout(200);
  const mp = await T(() => ({ card: !!document.querySelector('.card.result'), paused: window.__numberz.paused }));
  check('1.2.3 results card: the X closes it early; a game the player paused stays paused', !mp.card && mp.paused, JSON.stringify(mp));
  await T(() => window.__numberz.setPaused(false));
  await T(SCORE);
  await p.waitForTimeout(300);
  await p.click('.card.result .x');
  await p.waitForTimeout(200);
  const xr = await T(() => ({ card: !!document.querySelector('.card.result'), paused: window.__numberz.paused }));
  check('1.2.3 results card: closing it with the X leaves play running', !xr.card && !xr.paused, JSON.stringify(xr));
  check('1.2.2 desktop: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}
// phone: bottom status line ticker
for (const reduced of [false, true]) {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => {  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const T = (fn, arg) => p.evaluate(fn, arg);
  await p.goto(new URL('/?seed=42', url).href);
  await p.waitForSelector('.splash .menu');
  await p.tap('.splash .story');
  if (await p.$('.splash .menu.choice')) await p.tap('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
  await p.waitForTimeout(700);
  await T(() => { document.querySelector('.tipbox .go')?.click(); window.__numberz.skipDrawout(); });
  await p.waitForTimeout(600);
  const tk = await T(() => {
    const st = document.querySelector('.status'), tr = st.querySelector('.strack');
    return { compact: document.documentElement.classList.contains('compact'), ticker: st.classList.contains('ticker'), text: st.textContent.replace(/\s+/g, ' ').trim(),
      clones: st.querySelectorAll('.strack.clone').length, anim: getComputedStyle(tr).animationName, cw: st.clientWidth,
      trackW: tr.getBoundingClientRect().width, font: parseFloat(getComputedStyle(tr).fontSize), statusFont: parseFloat(getComputedStyle(st).fontSize),
      fits: [...tr.children].every((e) => { const r = e.getBoundingClientRect(), b = st.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && e.scrollWidth <= e.clientWidth + 1; }) };
  });
  if (!reduced) {
    check('1.2.2 phone 320 px: the bottom status line scrolls like a ticker when it does not fit (repeated line, moving animation)',
      tk.compact && tk.ticker && tk.clones === 1 && tk.anim === 'ticker122' && /NUMBERS/.test(tk.text) && /FPS/.test(tk.text), JSON.stringify(tk));
  } else {
    check('1.2.2 phone 320 px, reduced motion: no scrolling; the whole bottom line is shrunk so it fits and shows everything',
      tk.compact && !tk.ticker && tk.anim === 'none' && tk.fits && /FPS/.test(tk.text) && /NUMBERS/.test(tk.text), JSON.stringify(tk));
  }
  check(`1.2.2 phone ticker` + (reduced ? ' (reduced motion)' : '') + ': no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- 1.2.3: settings sliders, goal popups, sandbox presets, power-up sound
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  // old saved settings from before 1.2.3: rain turned OFF with the old buttons
  await ctx.addInitScript(() => { if (!localStorage.getItem('numberz.settings.v1')) localStorage.setItem('numberz.settings.v1', JSON.stringify({ rain: 'off', rainSpeed: 0.6, rainDensity: 0.45, musicVol: 0.45, sfxVol: 0.7 })); });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const T = (fn, arg) => p.evaluate(fn, arg);
  await p.goto(new URL('/?seed=42', url).href);
  await p.waitForSelector('.splash .menu');
  const menu = await T(() => ({ pw: !!document.querySelector('.splash .pw, .splash .gate'), story: document.querySelector('.splash .story')?.offsetParent !== null }));
  check('1.2.3 title screen (fresh visit): menu shown without a password', !menu.pw && menu.story, JSON.stringify(menu));
  const mig = await T(() => ({ s: { ...window.__numberz.settings }, rain: getComputedStyle(document.getElementById('rain')).display }));
  check('1.2.3 old settings with rain OFF: rain stays off (density moved to 0)', mig.s.rainDensity === 0 && mig.rain === 'none', JSON.stringify(mig));
  await p.click('.splash .settings');
  await p.waitForSelector('.panel.settings');
  const set0 = await T(() => ({ rainSeg: !!document.querySelector('.panel.settings .seg[data-k="rain"]'),
    ranges: [...document.querySelectorAll('.panel.settings input[type=range]')].map((r) => `${r.dataset.k}:${r.min}-${r.max}`),
    gp: [...document.querySelectorAll('.panel.settings .seg[data-k="goalPopups"] button')].map((b) => `${b.textContent}${b.classList.contains('on') ? '*' : ''}`).join(' ') }));
  check('1.2.3 Settings: no DIGIT RAIN OFF/DIM/ON buttons; sliders MUSIC, EFFECTS, RAIN SPEED, RAIN DENSITY (rain sliders start at 0); GOAL POPUPS ON* OFF',
    !set0.rainSeg && set0.ranges.join(' ') === 'musicVol:0-1 sfxVol:0-1 rainSpeed:0-2 rainDensity:0-1' && set0.gp === 'ON* OFF', JSON.stringify(set0));
  const slide = async (k, v) => { const out = await T(([k, v]) => { const r = document.querySelector(`.panel.settings input[data-k="${k}"]`); r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true }));
    const rc = document.getElementById('rain');
    return { s: { ...window.__numberz.settings }, rainDisplay: getComputedStyle(rc).display, rainOpacity: +getComputedStyle(rc).opacity,
      soundOn: [...document.querySelectorAll('.panel.settings .seg[data-k="muted"] button')].map((b) => `${b.textContent}${b.classList.contains('on') ? '*' : ''}`).join(' ') }; }, [k, v]); await p.waitForTimeout(150); return { ...out, ...(await T(() => { const rc = document.getElementById('rain'); return { rainDisplay: getComputedStyle(rc).display, rainOpacity: +getComputedStyle(rc).opacity }; })) }; };
  let r = await slide('rainDensity', 0.5);
  check('1.2.3 rain density 0.5 (speed above 0): rain on', r.rainDisplay === 'block' && r.s.rainDensity === 0.5, JSON.stringify(r));
  const opHalf = r.rainOpacity;
  r = await slide('rainDensity', 1);
  check('1.2.3 rain density scales brightness: density 1 is brighter than 0.5', r.rainOpacity > opHalf, JSON.stringify({ opHalf, full: r.rainOpacity }));
  r = await slide('rainSpeed', 0);
  check('1.2.3 rain speed slid to 0: rain off', r.rainDisplay === 'none', JSON.stringify(r));
  r = await slide('rainSpeed', 0.6);
  check('1.2.3 rain speed slid back above 0: rain on again', r.rainDisplay === 'block', JSON.stringify(r));
  r = await slide('rainDensity', 0);
  check('1.2.3 rain density slid to 0: rain off', r.rainDisplay === 'none', JSON.stringify(r));
  await slide('rainDensity', 0.45);
  // sound sliders
  r = await slide('musicVol', 0);
  const g0 = await T(() => { const a = window.__numberz.audio; return { started: a.started }; });
  r = await slide('sfxVol', 0);
  check('1.2.3 music and effects sliders reach 0', r.s.musicVol === 0 && r.s.sfxVol === 0, JSON.stringify({ m: r.s.musicVol, x: r.s.sfxVol, ...g0 }));
  await p.click('.panel.settings .seg[data-k="muted"] button[data-v="true"]');
  r = await slide('musicVol', 0.5);
  check('1.2.3 sound muted: sliding MUSIC above 0 turns sound back on', r.s.muted === false && r.s.musicVol === 0.5 && r.soundOn === 'ON* OFF', JSON.stringify(r));
  await p.click('.panel.settings .seg[data-k="muted"] button[data-v="true"]');
  r = await slide('sfxVol', 0.7);
  check('1.2.3 sound muted: sliding EFFECTS above 0 turns sound back on', r.s.muted === false && r.s.sfxVol === 0.7, JSON.stringify(r));
  await p.click('.panel.settings .x');
  await p.click('.splash .story');
  if (await p.$('.splash .menu.choice')) await p.click('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
  await p.waitForTimeout(800);
  await T(() => { window.__numberz.hud.hideTipBox(); window.__numberz.playSandbox({ hub: 4, wells: 16, tools: 'all', disabled: [], negatives: false, big: false, extreme: false, seed: 555 }); });
  await p.waitForFunction(() => !window.__numberz.intro.on, null, { timeout: 25000 }).catch(() => {});
  const SCORE = () => window.__numberz.hud.showResult({ time: 61, parts: 12, area: 30, stars: 2, par: { time: 90, parts: 10, area: 40 } }, { first: false, best: { time: 50, parts: 10, area: 30, stars: 3 }, isNew: { time: false, parts: false, area: false, stars: false } }, 'SANDBOX · L2 = 8');
  await T(() => { window.__numberz.setPaused(false); });
  await T(SCORE);
  await p.waitForTimeout(200);
  const card = await T(() => ({ card: !!document.querySelector('.card.result'), btn: document.querySelector('.card.result .dontshow')?.textContent ?? null }));
  check('1.2.3 goal-complete card has a "DON\'T SHOW AGAIN" button', card.card && card.btn === "DON'T SHOW AGAIN", JSON.stringify(card));
  await p.click('.card.result .dontshow');
  await p.waitForTimeout(200);
  const hid = await T(() => ({ card: !!document.querySelector('.card.result'), gp: window.__numberz.settings.goalPopups, saved: JSON.parse(localStorage.getItem('numberz.settings.v1') ?? '{}').goalPopups }));
  check('1.2.3 "DON\'T SHOW AGAIN" closes the card and saves goal popups OFF', !hid.card && hid.gp === false && hid.saved === false, JSON.stringify(hid));
  await p.reload();
  await p.waitForSelector('.splash .menu');
  await p.click('.splash .sandbox').catch(() => {});
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape').catch(() => {});
  const kept = await T(() => window.__numberz.settings.goalPopups);
  check('1.2.3 goal popups OFF is remembered after a reload', kept === false, String(kept));
  // Settings: turn goal popups back on
  await T(() => window.__numberz.hud.openSettings());
  await p.waitForSelector('.panel.settings');
  const gpOff = await T(() => document.querySelector('.panel.settings .seg[data-k="goalPopups"] button.on')?.textContent);
  await p.click('.panel.settings .seg[data-k="goalPopups"] button[data-v="true"]');
  const gpOn = await T(() => ({ on: document.querySelector('.panel.settings .seg[data-k="goalPopups"] button.on')?.textContent, gp: window.__numberz.settings.goalPopups }));
  check('1.2.3 Settings GOAL POPUPS shows OFF after "Don\'t show again", and ON turns them back on', gpOff === 'OFF' && gpOn.on === 'ON' && gpOn.gp === true, JSON.stringify({ gpOff, ...gpOn }));
  await T(() => window.__numberz.hud.closeOverlay());
  // sandbox presets from the title screen
  await T(() => window.__numberz.hud.showSandbox());
  await p.waitForSelector('.panel.sandbox');
  const presetNames = await T(() => [...document.querySelectorAll('.panel.sandbox .presets .preset')].map((b) => b.textContent).join('|'));
  check('1.2.3 Sandbox setup: preset buttons SIMPLE | ADVANCED | EXTREME | MATH ONLY', presetNames === 'SIMPLE|ADVANCED|EXTREME|MATH ONLY', presetNames);
  const readSetup = () => T(() => { const q = document.querySelector('.panel.sandbox'); return {
    hub: +q.querySelector('.hub').value, wells: +q.querySelector('.wells').value,
    tools: q.querySelector('.tools button.on')?.dataset.v, neg: q.querySelector('.neg button.on')?.dataset.v, big: q.querySelector('.big button.on')?.dataset.v,
    off: [...q.querySelectorAll('.handicaps input:checked')].map((i) => i.dataset.id).sort().join(','),
    on: q.querySelector('.presets .preset.on')?.textContent ?? null }; });
  const want = {
    SIMPLE: { hub: 3, wells: 12, tools: 'all', neg: 'false', big: '99', off: '' },
    ADVANCED: { hub: 5, wells: 20, tools: 'corners', neg: 'true', big: '999', off: '' },
    EXTREME: { hub: 7, wells: 28, tools: 'corners', neg: 'true', big: '9999', off: '' },
    'MATH ONLY': { hub: 4, wells: 16, tools: 'all', neg: 'true', big: '999', off: ['combine', 'incdec', 'mirror', 'negate', 'root', 'splitter'].join(',') },
  };
  for (const [name, w] of Object.entries(want)) {
    await p.click(`.panel.sandbox .presets .preset:text-is("${name}")`);
    await p.waitForTimeout(100);
    const got = await readSetup();
    const ok = Object.entries(w).every(([k, v]) => String(got[k]) === String(v)) && got.on === name;
    check(`1.2.3 preset ${name} fills in the Sandbox controls`, ok, JSON.stringify(got));
  }
  // still editable: change the CPU size, the preset highlight goes away
  await T(() => { const h = document.querySelector('.panel.sandbox .hub'); h.value = '6'; h.dispatchEvent(new Event('input', { bubbles: true })); });
  const edited = await readSetup();
  check('1.2.3 after a preset, the controls stay editable (CPU size changed to 6, preset no longer highlighted)', edited.hub === 6 && edited.on === null && edited.off === want['MATH ONLY'].off, JSON.stringify(edited));
  await p.click('.panel.sandbox .presets .preset:text-is("MATH ONLY")');
  await p.click('.panel.sandbox .go');
  await p.waitForTimeout(800);
  const started = await T(() => { const w = window.__numberz.world; return { mode: w.mode, size: w.hub.size, sb: w.sandbox ? { ...w.sandbox, disabled: [...w.sandbox.disabled].sort().join(',') } : null,
    splitter: w.isUnlocked ? w.isUnlocked('splitter') : null }; });
  check('1.2.3 START SANDBOX after MATH ONLY: 4×4 CPU, 16 glitches, negatives on, max 999, the six tools off',
    started.mode === 'sandbox' && started.size === 4 && started.sb?.wells === 16 && started.sb?.negatives === true && started.sb?.big === true && !started.sb?.extreme && started.sb?.disabled === want['MATH ONLY'].off, JSON.stringify(started));
  check('1.2.3 settings / presets: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}
{
  // old saved settings with rain ON: rain stays visible
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { localStorage.setItem('numberz.settings.v1', JSON.stringify({ rain: 'on', rainSpeed: 1, rainDensity: 0.8 })); });
  const p = await ctx.newPage();
  await p.goto(new URL('/', url).href);
  await p.waitForSelector('.splash .menu');
  const on = await p.evaluate(() => ({ d: window.__numberz.settings.rainDensity, sp: window.__numberz.settings.rainSpeed, disp: getComputedStyle(document.getElementById('rain')).display }));
  check('1.2.3 old settings with rain ON: speed and density kept, rain still visible', on.d === 0.8 && on.sp === 1 && on.disp === 'block', JSON.stringify(on));
  await ctx.close();
}

// ---------------------------------------------------------------- 1.3: Survival Mode, Exponent/Factorial swap, Victory screens
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(new URL('/', url).href);
  await p.waitForSelector('.splash .menu');
  const T = (fn, arg) => p.evaluate(fn, arg);

  const menu13 = await T(() => ({
    survBtn: !!document.querySelector('.splash .survival'),
    sub: document.querySelector('.splash .logosub')?.textContent ?? '',
  }));
  check('1.3 title screen: SURVIVAL button present alongside Story/Sandbox and BUILD 1.3.3', menu13.survBtn && /BUILD 1.3.3/.test(menu13.sub), JSON.stringify(menu13));

  await p.click('.splash .survival');
  if (await p.$('.splash .menu.choice')) await p.click('.splash .menu.choice .cont');   // v1.3.2: a saved mode opens CONTINUE / NEW GAME / BACK
  await p.waitForTimeout(500);
  await T(() => window.__numberz.skipDrawout());
  await p.waitForTimeout(150);

  const init = await T(() => {
    const w = window.__numberz.world;
    const s = w.survival;
    const survbar = document.querySelector('.survbar')?.textContent ?? '';
    const sideDisp = getComputedStyle(document.querySelector('.card.side')).display;
    const costs = [...document.querySelectorAll('.toolbar .tool[data-tool]')].map((b) => [b.dataset.tool, b.classList.contains('locked'), b.querySelector('.cost')?.textContent ?? '', b.querySelector('.lock')?.textContent ?? '']);
    return { mode: w.mode, wave: s?.wave, pts: s?.points, clk: Math.round(s?.clockSec ?? 0), hub: w.hub.size, goals: w.goals.length, cornersShown: w.cornersShown, survbar, sideDisp, costs };
  });
  check('1.3 Survival Wave 1: 3×3 CPU (4 goals), 10 pts, ~2:30 clock, HUD strip visible, no corners panel',
    init.mode === 'survival' && init.wave === 1 && init.pts === 10 && init.clk >= 145 && init.hub === 3 && init.goals === 4 && !init.cornersShown && /10 PTS/.test(init.survbar) && init.sideDisp === 'none',
    JSON.stringify({ mode: init.mode, wave: init.wave, pts: init.pts, clk: init.clk, survbar: init.survbar, sideDisp: init.sideDisp }));

  const addBadge = init.costs.find((c) => c[0] === 'adder');
  const mirBadge = init.costs.find((c) => c[0] === 'mirror');
  check('1.3 Survival toolbar: unlocked tools show point cost (1P), locked 3+ pt tools show DRAFT',
    addBadge && !addBadge[1] && addBadge[2] === '1P' && mirBadge && mirBadge[1] && mirBadge[3] === 'DRAFT',
    JSON.stringify({ addBadge, mirBadge }));

  // Placement spends points, unaffordable blocks with NEED X PTS, deleting refunds points
  const econ = await T(() => {
    const w = window.__numberz.world;
    w.survival.points = 2;
    const b1 = w.place('multiplier', 22, 22, 1);
    const afterPlace = w.survival.points;
    const b2 = w.place('multiplier', 23, 22, 1);
    const deny = w.lastDeny;
    w.removeAt(22, 22);
    const afterDel = w.survival.points;
    return { placed: !!b1, afterPlace, blocked: !b2, deny, afterDel };
  });
  check('1.3 Survival economy: placing deducts cost, unaffordable returns NEED 2 PTS, deleting refunds exact points',
    econ.placed && econ.afterPlace === 0 && econ.blocked && econ.deny === 'NEED 2 PTS' && econ.afterDel === 2,
    JSON.stringify(econ));

  // Draft modal: trigger a draft, verify 3 cards open and clock pauses, pick card 0 and verify next goal unlocks
  await T(() => {
    const w = window.__numberz.world;
    w.survival.points = 12;
    w.scored[0] = true;
    w.liveNow[0] = true;
    const choices = [
      { id: 'points:5', kind: 'points', rarity: 'rare', amount: 5, title: '+5 POINTS', desc: 'Add 5 pts.' },
      { id: 'free:adder:2', kind: 'free', rarity: 'rare', tool: 'adder', amount: 2, title: '+2 FREE ADD', desc: 'Free adds.' },
      { id: 'unlock:mirror', kind: 'unlock', rarity: 'epic', tool: 'mirror', cost: 5, title: 'UNLOCK MIRROR', desc: 'Unlock Mirror.' },
    ];
    w.survival.pendingDraft = choices;
    w.events.push({ kind: 'draft', choices, bonusPts: 4, bonusSec: 60 });
  });
  await p.waitForSelector('.panel.draft .dcard');
  const draftUI = await T(() => ({
    cards: document.querySelectorAll('.panel.draft .dcard').length,
    paused: window.__numberz.paused,
  }));
  check('1.3 Survival draft: 3-card modal opens and pauses simulation', draftUI.cards === 3 && draftUI.paused, JSON.stringify(draftUI));
  await p.click('.panel.draft .dcard[data-i="2"]'); // pick UNLOCK MIRROR
  await p.waitForTimeout(200);
  const afterDraft = await T(() => ({
    open: !!document.querySelector('.panel.draft'),
    paused: window.__numberz.paused,
    mirrorUnlocked: window.__numberz.world.isUnlocked('mirror'),
    reached: window.__numberz.world.reached,
  }));
  check('1.3 Survival draft pick: closes modal, resumes play, unlocks drafted tool, opens next goal',
    !afterDraft.open && !afterDraft.paused && afterDraft.mirrorUnlocked && afterDraft.reached === 1,
    JSON.stringify(afterDraft));

  // Settings shows SURVIVAL mode and NEW SURVIVAL button
  await T(() => window.__numberz.hud.openSettings());
  await p.waitForSelector('.panel.settings');
  const setSurv = await T(() => ({
    txt: document.querySelector('.panel.settings')?.textContent ?? '',
    reset: document.querySelector('.panel.settings .reset')?.textContent ?? '',
  }));
  check('1.3 Settings in Survival: shows MODE · SURVIVAL and NEW SURVIVAL button',
    /MODE · SURVIVAL · WAVE 1/.test(setSurv.txt) && setSurv.reset === 'NEW SURVIVAL',
    JSON.stringify(setSurv));
  await T(() => window.__numberz.hud.closeOverlay());

  // Separate Survival save persists across reload (title screen shows CONTINUE · WAVE 1 + NEW SURVIVAL)
  await T(() => window.__numberz.save());
  await p.reload();
  await p.waitForSelector('.splash .menu');
  const savedSplash = await T(() => ({
    surv: document.querySelector('.splash .survival')?.textContent ?? '',
    newSurv: !!document.querySelector('.splash .newsurvival'),
  }));
  check('1.3 Survival save: title screen shows CONTINUE · WAVE 1 (and 1.3.2: no separate NEW SURVIVAL button)',
    /CONTINUE · WAVE 1/.test(savedSplash.surv) && !savedSplash.newSurv,
    JSON.stringify(savedSplash));

  // Wave 6 SURVIVAL COMPLETE screen
  await p.click('.splash .survival');   // v1.3.2: opens CONTINUE / NEW GAME / BACK
  await p.waitForSelector('.splash .menu.choice .cont');
  const survChoice = await T(() => [...document.querySelectorAll('.splash .menu .btn')].map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()));
  check('1.3.2: Survival with a save opens CONTINUE · WAVE 1 / NEW GAME / BACK', survChoice.length === 3 && /^CONTINUE\s*WAVE 1/.test(survChoice[0]) && /^NEW GAME/.test(survChoice[1]) && /^BACK/.test(survChoice[2]), JSON.stringify(survChoice));
  await p.click('.splash .menu.choice .cont');
  await p.waitForTimeout(300);
  await T(() => {
    const w = window.__numberz.world;
    w.survival.wave = 6;
    w.survival.wavesCleared = 6;
    w.survival.goalsCleared = 84;
    w.survival.wave6Won = true;
    w.events.push({ kind: 'survivalComplete' });
  });
  await p.waitForSelector('.panel.survend');
  const winUI = await T(() => ({
    title: document.querySelector('.panel.survend .ptitle')?.textContent ?? '',
    go: document.querySelector('.panel.survend .go')?.textContent ?? '',
    menu: document.querySelector('.panel.survend .menu')?.textContent ?? '',
  }));
  check('1.3 Wave 6 victory: SURVIVAL COMPLETE screen with PLAY ENDLESS MODE and MAIN MENU',
    winUI.title === 'SURVIVAL COMPLETE' && /ENDLESS/.test(winUI.go) && winUI.menu === 'MAIN MENU',
    JSON.stringify(winUI));
  await p.click('.panel.survend .go');
  await p.waitForTimeout(300);
  await T(() => window.__numberz.skipDrawout());
  const endless = await T(() => ({ wave: window.__numberz.world.stage, endless: window.__numberz.world.survival?.endless, hub: window.__numberz.world.hub.size }));
  check('1.3 Endless Mode: clicking PLAY ENDLESS MODE advances to Wave 7 (8×8 CPU)',
    endless.wave === 7 && endless.endless === true && endless.hub === 8,
    JSON.stringify(endless));

  // Story Complete victory screen: no "ALL N LEVELS LIVE FOR 5 SECONDS", has PLAY SURVIVAL button
  await T(() => {
    const w = window.__numberz.world;
    w.setupStage(3);
    window.__numberz.hud.showStageComplete(w, () => {});
  });
  await p.waitForSelector('.panel.level');
  const storyWin = await T(() => ({
    txt: document.querySelector('.panel.level')?.textContent ?? '',
    survBtn: document.querySelector('.panel.level .surv')?.textContent ?? '',
  }));
  check('1.3 Story Complete screen: omits ALL N LEVELS LIVE FOR 5 SECONDS and includes PLAY SURVIVAL button',
    !/LEVELS LIVE FOR/.test(storyWin.txt) && /Survival Mode/.test(storyWin.txt) && /PLAY SURVIVAL/.test(storyWin.survBtn),
    JSON.stringify({ hasLiveFor: /LEVELS LIVE FOR/.test(storyWin.txt), survBtn: storyWin.survBtn }));

  check('1.3 Survival & victory screens: no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- stress: hundreds of tokens (negatives too)
await N(() => {
  const w = window.__numberz.world;
  w.clearFloor(); w.clearWells();
  const vals = [7, 13, -2, 24, -37, 41, 58, -63, 79, 82, 96, -11, 5, 44, -90, 31, 66, 72, -19, 3];
  for (let r = 0; r < 20; r++) {
    const y = -30 + r * 3;
    w.addWell(-40, y, vals[r]);
    for (let x = -39; x < -3; x++) w.place('belt', x, y, 1, 3, true);
    w.addWell(40, y + 1, -vals[r]);
    for (let x = 39; x > 3; x--) w.place('belt', x, y + 1, 3, 1, true);
  }
  for (let i = 0; i < 60 * 80; i++) w.step();
});
await view(-20, -14, 40);
await page.waitForTimeout(2000);
const perf = await N(async () => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res({ fps: n / ((performance.now() - t0) / 1000), tokens: window.__numberz.world.tokenCount() }); }; requestAnimationFrame(f); }));
await shot('r11-28-stress.png');
check('stress test: 1,440 flickering raw numbers at ~60 fps', perf.tokens >= 1400 && perf.fps >= 55, `${perf.tokens} tokens at ${perf.fps.toFixed(0)} fps in headless Chrome`);
await N(() => { localStorage.clear(); });

const glowLeft = await N(() => {
  const logo = document.querySelector('.splash .logo, .word, canvas.logo, #hud .logo');
  const samples = [];
  for (const sel of ['.btn', '.toolbar .tool', '.status', '.tipbox', '.logosub', '.splashfoot']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const st = getComputedStyle(el);
    samples.push({ sel, ts: st.textShadow, bs: st.boxShadow, fil: st.filter });
  }
  return { settingsGlow: window.__numberz.settings.glow, samples };
});
check('1.0: no glow setting, and no CSS text-shadow / box-shadow / drop-shadow glow on the UI',
  glowLeft.settingsGlow === undefined && glowLeft.samples.every((x) => (x.ts === 'none' || !x.ts) && (x.bs === 'none' || !x.bs) && !/drop-shadow|glow/i.test(x.fil || '')),
  JSON.stringify(glowLeft));
// ---------------------------------------------------------------- 1.3.3: only a game the player actually played offers CONTINUE
for (const mode of ['story', 'sandbox', 'survival']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push('1.3.3 ' + mode + ': ' + e.message));
  const T = (fn, arg) => p.evaluate(fn, arg);
  const label = mode.toUpperCase();
  const key = mode === 'story' ? 'numberz.save.v3' : mode === 'sandbox' ? 'numberz.sandbox.v3' : 'numberz.survival.v3';
  const viewState = () => T((mode) => ({
    splash: !!document.querySelector('.splash'),
    choice: !!document.querySelector('.splash .menu.choice'),
    setup: !!document.querySelector('.panel.sandbox'),
    confirm: document.querySelector('.panel.confirm')?.textContent ?? '',
    cont: document.querySelector('.splash .' + mode)?.textContent ?? '',
    mode: window.__numberz.world.mode,
    seed: window.__numberz.world.seed,
    played: window.__numberz.world.played,
    clock: window.__numberz.world.survival?.clockSec ?? null,
  }), mode);
  const enter = async () => {
    await p.click('.splash .' + mode);
    if (mode === 'sandbox' && await p.$('.panel.sandbox .go')) await p.click('.panel.sandbox .go');
    await p.waitForTimeout(250);
    await T(() => { window.__numberz.skipDrawout(); window.__numberz.hud.hideTipBox(); });
  };
  const menu = async () => {
    await T(() => window.__numberz.showSplash());
    await p.waitForSelector('.splash .menu');
  };

  await p.goto(url);
  await p.waitForSelector('.splash .menu');
  const first = await viewState();
  check('1.3.3 ' + label + ': fresh visit has no CONTINUE line', !/CONTINUE/.test(first.cont), first.cont);
  await p.click('.splash .' + mode);
  await p.waitForTimeout(200);
  const opened = await viewState();
  check('1.3.3 ' + label + ': fresh visit goes straight ' + (mode === 'sandbox' ? 'to Sandbox setup' : 'into a new game'),
    !opened.choice && (mode === 'sandbox' ? opened.setup : !opened.splash && opened.mode === mode), JSON.stringify(opened));
  if (mode === 'sandbox' && opened.setup) await p.click('.panel.sandbox .go');
  await p.waitForTimeout(400);
  await T(() => { window.__numberz.skipDrawout(); window.__numberz.hud.hideTipBox(); });

  // Merely choosing a tool and backing out is not playing.
  await p.keyboard.press('1');
  await menu();
  const untouched = await viewState();
  check('1.3.3 ' + label + ': backing out without playing shows no CONTINUE', !/CONTINUE/.test(untouched.cont), untouched.cont);
  await p.reload();
  await p.waitForSelector('.splash .menu');
  const untouchedReload = await viewState();
  await p.click('.splash .' + mode);
  await p.waitForTimeout(200);
  const reopened = await viewState();
  check('1.3.3 ' + label + ': after reloading an unplayed game, the mode still starts new with no panel',
    !/CONTINUE/.test(untouchedReload.cont) && !reopened.choice &&
    (mode === 'sandbox' ? reopened.setup : !reopened.splash && reopened.mode === mode) &&
    (mode !== 'survival' || reopened.clock > 145), JSON.stringify(reopened));
  if (mode === 'sandbox' && reopened.setup) await p.click('.panel.sandbox .go');
  await p.waitForTimeout(250);
  await T(() => { window.__numberz.skipDrawout(); window.__numberz.hud.hideTipBox(); });

  const tool = mode === 'story' ? '1' : '2';
  await p.keyboard.press(tool);
  const spot = await T(() => {
    const n = window.__numberz, w = n.world;
    let x = 30, y = 30;
    while (w.get(x, y)) x--;
    const c = n.camera, [sx, sy] = n.playAreaCenter();
    c.scale = 48;
    c.x = x + 0.5 - (sx - c.width / 2) / c.scale;
    c.y = y + 0.5 - (sy - c.height / 2) / c.scale;
    const [px, py] = n.tileCenter(x, y);
    return { x, y, px, py };
  });
  await p.mouse.move(spot.px, spot.py);
  await p.mouse.click(spot.px, spot.py);
  await p.waitForTimeout(150);
  const placed = await T(({ x, y }) => {
    const w = window.__numberz.world, b = w.get(x, y);
    return { exists: !!b && !b.auto, type: b?.type, played: w.played, seed: w.seed };
  }, spot);
  await menu();
  const after = await viewState();
  check('1.3.3 ' + label + ': after placing a tool the menu shows CONTINUE', placed.exists && placed.played && /CONTINUE · /.test(after.cont), JSON.stringify({ placed, cont: after.cont }));

  await p.reload();
  await p.waitForSelector('.splash .menu');
  await p.click('.splash .' + mode);
  await p.waitForTimeout(150);
  const choice = await viewState();
  let confirm = '';
  if (choice.choice) {
    await p.click('.splash .menu.choice .newgame');
    confirm = (await viewState()).confirm;
    if (await p.$('.panel.confirm .no')) await p.click('.panel.confirm .no');
    await p.click('.splash .menu.choice .cont');
    await p.waitForTimeout(200);
  }
  const continued = await T(({ x, y }) => {
    const w = window.__numberz.world;
    return { mode: w.mode, seed: w.seed, exists: !!w.get(x, y) && !w.get(x, y).auto, splash: !!document.querySelector('.splash') };
  }, spot);
  check('1.3.3 ' + label + ': played game survives reload, CONTINUE restores it, NEW GAME still asks before overwriting',
    choice.choice && confirm.includes('NEW ' + label + '?') && !continued.splash && continued.mode === mode &&
    continued.seed === placed.seed && continued.exists, JSON.stringify({ choice, confirm, continued }));

  // Turn the stored game into an older save (before 1.3.3 there was no played flag).
  await T((key) => {
    window.__numberz.save();
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === key) { const d = JSON.parse(v); delete d.played; v = JSON.stringify(d); }
      return orig.call(this, k, v);
    };
    localStorage.setItem(key, localStorage.getItem(key));
  }, key);
  await p.reload();
  await p.waitForSelector('.splash .menu');
  const old = await viewState();
  check('1.3.3 ' + label + ': an older save with a placed tool still shows CONTINUE', /CONTINUE · /.test(old.cont), old.cont);
  await ctx.close();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
await server.close();
if (pv) await pv.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. ${NO_SHOTS ? 'Screenshots disabled (--no-shots)' : 'Screenshots in ' + outDir}`);
process.exit(failed.length ? 1 : 0);
