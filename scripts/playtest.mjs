/**
 * Automated play-test + screenshots for Numberz 1.0 (title screen, story stages, corner tool unlocks, tools, sandbox).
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
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.resolve(root, '..', 'screenshots');
mkdirSync(outDir, { recursive: true });

const chromePaths = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const executablePath = chromePaths.find((p) => existsSync(p));

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const url = server.resolvedUrls.local[0];
console.log('dev server:', url);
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
const shot = async (name, keepMouse = false) => { if (!keepMouse) await page.mouse.move(5, 450); await page.waitForTimeout(300); await page.screenshot({ path: path.join(outDir, name) }); console.log('  screenshot', name); };
const view = (x, y, scale) => N(([x, y, s]) => { const c = window.__numberz.camera; c.x = x; c.y = y; c.scale = s; }, [x, y, scale]);
const KEYS = { belt: '1', adder: '2', multiplier: '3', subtractor: '4', divider: '5', splitter: '6', wormhole: '7', combine: '8', repeater: '9', mirror: '0',
  negate: 'n', incdec: 'b', root: 'v', cube: 'c', square: 'x' };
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
// ---------------------------------------------------------------- 0.7: the password gate
const gate = await N(() => { const el = document.querySelector('.splash'); return { pw: !!el?.querySelector('.pw'), story: !!el?.querySelector('.story') && getComputedStyle(el.querySelector('.story')).display !== 'none' && el.querySelector('.story').offsetParent !== null }; });
check('title screen asks for the password before the menu (no STORY / SANDBOX yet)', gate.pw && !gate.story, JSON.stringify(gate));
await page.fill('.splash .pw', 'sunday');
await page.keyboard.press('Enter');
await page.waitForTimeout(250);
const wrong = await N(() => ({ msg: document.querySelector('.splash .pwmsg')?.textContent ?? '', menu: !!document.querySelector('.splash .story') && document.querySelector('.splash .story').offsetParent !== null }));
check('a wrong password ("sunday", lower case) says WRONG PASSWORD and keeps the menu shut', /WRONG PASSWORD/.test(wrong.msg) && !wrong.menu, JSON.stringify(wrong));
await page.fill('.splash .pw', ' Sunday ');
await shot('r10-n01-password.png');
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
const access = await N(() => localStorage.getItem('numberz.access.v1'));
check('"Sunday" (spaces ignored) opens the menu and is remembered on this device', access === 'ok', String(access));
const splash = await N(() => { const el = document.querySelector('.splash'); return { open: window.__numberz.hud.splashOpen, logo: !!el?.querySelector('.logo canvas'), sub: el?.textContent?.includes('Math Matrix // BUILD 1.0'), btns: ['.story', '.sandbox', '.settings'].every((q) => !!el?.querySelector(q)), story: el?.querySelector('.story')?.textContent ?? '', sandbox: el?.querySelector('.sandbox')?.textContent ?? '', sizes: [...el.querySelectorAll('.menu .btn')].map((b) => { const r=b.getBoundingClientRect(); return { t: b.textContent.trim().slice(0,20), w: Math.round(r.width), h: Math.round(r.height) }; }) }; });
check('title screen: dot-matrix NUMBERZ logo, "Math Matrix // BUILD 1.0", STORY / SANDBOX / SETTINGS', splash.open && splash.logo && splash.sub && splash.btns && /STORY/.test(splash.story) && /SANDBOX/.test(splash.sandbox), splash.story + ' | ' + splash.sandbox);
check('1.0: main menu buttons are all the same width and height', splash.sizes.length >= 3 && splash.sizes.every((b) => b.w === splash.sizes[0].w && b.h === splash.sizes[0].h && b.w >= 300 && b.h >= 60), JSON.stringify(splash.sizes));
await shot('r10-n02-splash-menu.png');
await page.click('.splash .story');   // the first click also starts the sound
await page.waitForTimeout(700);
let s = await state();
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
await shot('r10-02-cpu-centered-end-of-zoom.png');
await shot('r10-03-welcome-tip.png');
await page.waitForTimeout(300);
const arrowTip = await N(() => { const a = window.__numberz.arrowSeen.at; const r = document.querySelector('.tipbox').getBoundingClientRect(); return { a, r: [r.left, r.top, r.right, r.bottom] }; });
check('the Connect 0 arrow is drawn clear of the welcome tip (not behind it)', !!arrowTip.a && !(arrowTip.a[0] > arrowTip.r[0] - 20 && arrowTip.a[0] < arrowTip.r[2] + 20 && arrowTip.a[1] > arrowTip.r[1] - 20 && arrowTip.a[1] < arrowTip.r[3] + 20),
  JSON.stringify({ arrow: arrowTip.a?.map((v) => Math.round(v)), tip: arrowTip.r.map(Math.round) }));
await shot('r10-02-s1l1-centered-tip-highlights.png');
await page.keyboard.press('k');
const mute1 = await N(() => window.__numberz.settings.muted);
await page.keyboard.press('k');
const mute2 = await N(() => window.__numberz.settings.muted);
check('K mutes and unmutes (moved from M in 0.6; saved in settings)', mute1 === true && mute2 === false);
await view(0.5, 0.5, 24);
const lockedAtStart = await toolbarLocks();
check('15 tools; locked ones say where they unlock (Add: L1, Multiply: TL · EVEN, Wormhole: TR · 27, Repeater: BR · 64, Combine: BL · 81, Negate: BR · −47)',
  lockedAtStart.filter((t) => t[0] !== 'DELETE').length === 15 && lockedAtStart.find((t) => t[0] === 'ADD')?.[2] === 'L1' && lockedAtStart.find((t) => t[0] === 'MULTIPLY')?.[2] === 'TL · EVEN'
  && lockedAtStart.find((t) => t[0] === 'WORMHOLE')?.[2] === 'TR · 27' && lockedAtStart.find((t) => t[0] === 'REPEATER')?.[2] === 'BR · 64'
  && lockedAtStart.find((t) => t[0] === 'COMBINE')?.[2] === 'BL · 81' && lockedAtStart.find((t) => t[0] === 'NEGATE')?.[2] === 'BR · −47',
  lockedAtStart.map((t) => `${t[0]}:${t[2] || 'open'}`).join(' '));
await page.click('.tipbox .go');
await page.waitForFunction(() => !document.querySelector('.toasts')?.textContent, null, { timeout: 6000 }).catch(() => {});
await view(0.5, -5, 22);
await shot('r10-n03-stage1-start-question-glitches-and-0.png');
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
const tip2 = await N(() => document.querySelector('.tipbox')?.textContent ?? '');
check('S1L2 tip appears at the start of level 2 and points at the corners', s.tip && /corners/i.test(tip2) && /unlock/i.test(tip2), tip2.slice(0, 100));
const res1 = await N(() => { const el = document.querySelector('.card.result'); const sc = window.__numberz.lastScore; const w = window.__numberz.world; return { mine: [...w.buildings].filter((b) => b.type === 'belt' && !b.auto).length, card: !!el, txt: el?.textContent ?? '', stars: el?.querySelector('.stars')?.textContent ?? '', sc, best: JSON.parse(localStorage.getItem('numberz.scores.v1') ?? '{}') }; });
check('0.8: L1 going live shows a results card: stars, this run vs best vs par for TIME / PARTS / AREA', res1.card && /THIS RUN/.test(res1.txt) && /BEST/.test(res1.txt) && /PAR/.test(res1.txt) && /TIME/.test(res1.txt) && /PARTS/.test(res1.txt) && /AREA/.test(res1.txt) && /^[★☆]{3}$/.test(res1.stars), res1.txt.slice(0, 160));
check('0.8: …the score counts only the player\'s parts (not the 0 loop the game drew) and the best is saved (numberz.scores.v1)', !!res1.sc && res1.sc.score.parts >= 1 && res1.sc.score.parts === res1.mine && !!res1.best['story:1:1'] && res1.sc.res.first, JSON.stringify({ ...res1.sc?.score, playerTraces: res1.mine }));
await page.waitForTimeout(400);
await shot('r10-n13-results-card-stars.png');
const rev = await N(() => { const w = window.__numberz.world; return { hidden: [...w.buildings].filter((b) => b.type === 'well' && w.glitchHidden(b)).length, shown: [...w.buildings].filter((b) => b.type === 'well').map((b) => w.wellValue(b)).sort((a, b) => a - b) }; });
check('after L1 goes LIVE the glitches reveal their real numbers', rev.hidden === 0 && rev.shown.join() === '0,1,1,2,2,3,3,4,5,5,6,8', rev.shown.join(','));
const s1draw = await N(() => window.__numberz.drawout);
check('…and the 11 revealed glitches draw their numbers out as traces (the 0 does not)', !!s1draw && s1draw.strokes >= 8 && s1draw.cells.every((c) => c.v !== 0), JSON.stringify(s1draw && { strokes: s1draw.strokes, vals: s1draw.cells.map((c) => c.v).join('') }));
await page.waitForTimeout(1500);
await shot('r10-n04-stage1-reveal-drawout.png');
const hl2 = await N(() => [...document.querySelectorAll('.toolbar .tool.hl')].map((b) => b.textContent));
check('S1L2 tip: the Add button is highlighted', hl2.length === 1 && /^ADD\b|^ADD2/i.test(hl2[0]), hl2.join('|'));
await view(0.5, 0.5, 34);
await shot('r10-03-s1l2-corner-tip.png');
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
await shot('r10-n05-tooltip-locked-tool.png', true);
const tipTxt = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
check('hovering a locked tool explains the unlock in one short line', /LOCKED: feed any even ×5 to the top-left corner/.test(tipTxt), tipTxt.slice(0, 120));
// 0.7: every tool tooltip fits its box (no text running out) and stays on screen
const tipFits = [];
for (const b of await page.$$('.toolbar button.tool')) {
  await b.hover(); await page.waitForTimeout(60);
  tipFits.push(await N(() => { const t = document.querySelector('.tooltip'); if (!t || getComputedStyle(t).display === 'none') return 'none'; const r = t.getBoundingClientRect();
    return t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 ? 'ok' : `${t.textContent.slice(0, 20)} ${t.scrollWidth}/${t.clientWidth} ${t.scrollHeight}/${t.clientHeight} ${Math.round(r.left)}..${Math.round(r.right)}`; }));
}
check('every toolbar tooltip (16) sizes to its text and stays on screen', tipFits.length === 16 && tipFits.every((f) => f === 'ok'), tipFits.filter((f) => f !== 'ok').join(' | '));
await page.hover('.toolbar button.tool:nth-child(14)'); await page.waitForTimeout(200);
await shot('r10-n06-tooltip-fits-text.png', true);
const tbFit = await N(() => { const r = document.querySelector('.toolbar').getBoundingClientRect(); return [r.left, r.right]; });
check('the 15-tool toolbar fits the window at the default NORMAL size', tbFit[0] >= 0 && tbFit[1] <= 1440, tbFit.map(Math.round).join('–'));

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
await shot('r10-04-raw-refused.png');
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
await shot('r10-05-ui-large.png');
await view(0.5, 0.5, 9);
await shot('r10-06-ui-large-zoomed-out.png');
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
await shot('r10-24-corner-unlocks.png');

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
await shot('r10-26-stage1-all-live.png');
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
await shot('r10-22-stage2-board.png');

// save + reload continues stage 2
await N(() => window.__numberz.save());
await page.reload();
await page.waitForTimeout(1000);
const contLabel = await N(() => document.querySelector('.splash .story')?.textContent ?? '');
check('after a reload the password is not asked again', (await N(() => !!document.querySelector('.splash .story') && document.querySelector('.splash .story').offsetParent !== null)));
await page.click('.splash .story');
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
await shot('r10-n07-stage3-drawout.png');
await clearDigits();
s = await state();
check('stage 3: 5×5 CPU, 12 goals incl. −5, −18, −62; glitches feed 3 sides', s.stage === 3 && s.hub === 5 && s.goals.join() === '21,36,44,-5,56,0,67,-18,77,85,-62,98' && s.outputs === 3, s.goals.join(','));
await view(0.5, 0.5, 14);
await shot('r10-23-stage3-board.png');

// ---------------------------------------------------------------- 0.7: color gradient sample, both panels folded, the hidden calculator
const grad = await N(() => { const w = window.__numberz.world; const vals = [-99, -85, -75, -65, -55, -45, -35, -25, -15, -5, -1, 0, 1, 5, 15, 25, 35, 45, 55, 65, 75, 85, 99];
  vals.forEach((v, i) => { const x = -11 + i; w.place('belt', x, 20, 1, 3, true); const b = w.get(x, 20); b.token = { v, p: 0.5, from: 3, out: 1, px: NaN, py: NaN, m: true }; });
  return vals; });
await N(() => window.__numberz.setPaused(true));
await view(0.5, 20.5, 58);
await shot('r10-n08-color-gradient-sample.png');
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
await page.screenshot({ path: path.join(outDir, 'r10-n15-folded-panels-same-width.png'), clip: { x: 900, y: 0, width: 540, height: 260 } }); console.log('  screenshot r10-n15-folded-panels-same-width.png');
await shot('r10-n09-both-panels-folded.png');
await page.click('.card.side .cfold');
await page.waitForTimeout(200);
check('…and opens again on its own (the goals stay folded)', await N(() => !document.querySelector('.card.side').classList.contains('folded') && document.querySelector('.card.goal').classList.contains('folded')));
const camBefore = await N(() => window.__numberz.camera.scale);
await page.keyboard.press('='); await page.keyboard.press('='); await page.keyboard.press('=');
await page.waitForTimeout(200);
const calcOpen = await N(() => ({ name: window.__numberz.hud.overlayName, scale: window.__numberz.camera.scale }));
check('= pressed three times quickly opens the hidden calculator (the zoom is left as it was)', calcOpen.name === 'calc' && Math.abs(calcOpen.scale - camBefore) < 0.01, JSON.stringify(calcOpen) + ' was ' + camBefore);
await page.keyboard.type('12×3+4'.replace('×', '*'));
await page.keyboard.press('Enter');
await page.waitForTimeout(100);
const calcShown = await N(() => document.querySelector('.calc .cres')?.textContent ?? '');
check('the calculator works: 12 × 3 + 4 = 40', calcShown === '40', calcShown.slice(0, 60));
await shot('r10-n10-calculator-open.png');
await page.keyboard.press('=');
await page.waitForTimeout(150);
check('= closes it again', (await N(() => window.__numberz.hud.overlayName)) === '');
await page.keyboard.press('='); await page.keyboard.press('='); await page.keyboard.press('=');
await page.waitForTimeout(150);
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
check('Esc closes it too', (await N(() => window.__numberz.hud.overlayName)) === '');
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
  await shot('r10-21-negative-number.png', true);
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
await shot('r10-01-wormhole-placing-reach.png', true);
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
await shot('r10-02-wormhole-over-stream.png');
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
await shot('r10-09-select-rotate.png');
await N(() => window.__numberz.setPaused(false));
await page.keyboard.press('Escape');
check('Esc deselects', await N(() => window.__numberz.input.selected === null));

// ---------------------------------------------------------------- 0.5: every tool open (shortcut: all corner tiers granted) — toolbar with the ⚡
await N(() => { const w = window.__numberz.world; w.upTier = [3, 3, 3, 3]; w.refreshUnlocks(); w.clearFloor(); w.clearWells(); });
await page.waitForTimeout(300);
const allLocks = await toolbarLocks();
check('all 15 tools open after every corner tier; Repeater, Combine, Mirror, Sum, +1 / −1 on the toolbar', allLocks.every((t) => !t[1]) && ['REPEATER', 'COMBINE', 'MIRROR', 'SUM', '+1 / −1'].every((n) => allLocks.some((t) => t[0] === n)), allLocks.map((t) => t[0]).join(' '));
const keysOk = [];
for (const [tool, k] of Object.entries(KEYS)) { await page.keyboard.press(k); keysOk.push((await N(() => window.__numberz.input.tool)) === tool ? k : `${k}✗`); await disarm(); }
check('1.0 hotkeys: 1 Stream 2 Add 3 Multiply 4 Subtract 5 Divide 6 Splitter 7 Wormhole 8 Combine 9 Repeater 0 Mirror · N Negate B +1/−1 V Sum C Cube X Square', keysOk.every((k) => !k.includes('✗')), keysOk.join(' '));
await page.keyboard.press('z');
check('0.9: Z is not a tool key any more', (await N(() => window.__numberz.input.tool)) === null);
await disarm();
const tbOrder = await N(() => [...document.querySelectorAll('.toolbar button.tool')].map((b) => `${b.querySelector('.tk')?.textContent}:${b.querySelector('.tl')?.textContent}`).join(' '));
check('toolbar shows the same order with its key labels, Delete last', tbOrder === '1:STREAM 2:ADD 3:MULTIPLY 4:SUBTRACT 5:DIVIDE 6:SPLITTER 7:WORMHOLE 8:COMBINE 9:REPEATER 0:MIRROR N:NEGATE B:+1 / −1 V:SUM C:CUBE X:SQUARE DEL:DELETE', tbOrder);
await page.keyboard.press('Delete');
const delOn = await N(() => window.__numberz.input.deleteMode);
await page.keyboard.press('Delete');
const delOff = await N(() => window.__numberz.input.deleteMode);
check('the Delete key switches the delete tool on and off', delOn === true && delOff === false);
await view(0.5, 0.5, 30);
await page.hover('.toolbar button.tool:has-text("WORMHOLE")');
await page.waitForTimeout(250);
await shot('r10-11-toolbar-new-order.png', true);
const tbBox = await N(() => { const r = document.querySelector('.toolbar').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
await page.mouse.move(5, 450); await page.waitForTimeout(200);
await page.screenshot({ path: path.join(outDir, 'r10-12-toolbar-closeup-keys.png'), clip: { x: Math.max(0, tbBox.x - 6), y: Math.max(0, tbBox.y - 70), width: Math.min(1440, tbBox.width + 12), height: tbBox.height + 76 } });
console.log('  screenshot r10-12-toolbar-closeup-keys.png');
// 1.0: STREAM and SUM tooltips
{
  const streamBtn = await page.locator('.toolbar .tool', { hasText: 'STREAM' }).first();
  const boxS = await streamBtn.boundingBox();
  await page.mouse.move(boxS.x + boxS.width / 2, boxS.y + boxS.height / 2);
  await page.waitForTimeout(250);
  const tipS = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
  check('1.0: hovering STREAM shows the Stream tooltip', /STREAM/i.test(tipS) && /glitch/i.test(tipS), tipS);
  await shot('r10-04-toolbar-stream-tooltip.png', true);
  const sumBtn = await page.locator('.toolbar .tool', { hasText: 'SUM' }).first();
  const boxU = await sumBtn.boundingBox();
  await page.mouse.move(boxU.x + boxU.width / 2, boxU.y + boxU.height / 2);
  await page.waitForTimeout(250);
  const tipU = await N(() => document.querySelector('.tooltip')?.textContent ?? '');
  check('1.0: hovering SUM shows the Sum tooltip', /SUM/i.test(tipU) && /99/.test(tipU), tipU);
  await shot('r10-05-toolbar-sum-tooltip.png', true);
  await page.mouse.move(5, 450);
}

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
await shot('r10-20-root-99-to-9.png', true);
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
await shot('r10-06-settings-no-glow.png');
await shot('r10-21-settings-opened-by-esc.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('Esc again closes Settings', (await N(() => window.__numberz.hud.overlayName)) === '');
await page.keyboard.press('h');
await page.waitForTimeout(300);
const helpTxt = await N(() => document.querySelector('.panel.help')?.textContent ?? '');
check('0.8: help no longer carries the hotkey table; it points to ⌨ CONTROLS', !(await N(() => !!document.querySelector('.panel.help .keys'))) && /⌨ CONTROLS/.test(helpTxt), helpTxt.slice(helpTxt.indexOf('CONTROLS'), helpTxt.indexOf('CONTROLS') + 120));
check('1.0: Help uses Stream (not Trace) and does not mention Root as a tool name', /Streams/.test(helpTxt) && !/\bTrace\b/i.test(helpTxt) && !/\bRoot\b/.test(helpTxt), helpTxt.slice(0, 180));
await shot('r10-07-help.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
// the Controls menu: from the on-screen button and from Settings
await page.click('.btnrow button:has-text("CONTROLS")');
await page.waitForTimeout(300);
const ctl = await N(() => { const el = document.querySelector('.panel.controls'); return { open: window.__numberz.hud.overlayName, txt: el?.textContent ?? '', groups: [...(el?.querySelectorAll('.sub') ?? [])].map((e) => e.textContent) }; });
const needKeys = [/Copy the tool under the cursor/, /Ctrl\s*\+\s*Z/, /Ctrl\s*\+\s*Y/, /Esc/, /Delete\s*\/\s*Backspace/, /KSound/, /GFold/, /TSwitch/, /RRotate/, /Shift\s*\+\s*right click/, /0 Mirror/, /7 Wormhole/, /8 Combine/, /B \+1/, /V Sum/, /Wormhole \(7\)/, /Space/, /WASD|W\s*A\s*S\s*D/];
const missing = needKeys.filter((r) => !r.test(ctl.txt)).map(String);
check('0.8: ⌨ CONTROLS opens a separate Controls panel grouped TOOLS / BUILDING / CAMERA / OTHER', ctl.open === 'controls' && ctl.groups.join() === 'TOOLS,BUILDING,CAMERA,OTHER', JSON.stringify(ctl.groups));
check('0.8: the Controls panel lists every hotkey (Q, Ctrl+Z / Ctrl+Y, Esc, Delete / Backspace, K, G, T, R, Shift + right click, tools, camera)', missing.length === 0, missing.join(' '));
check('0.8: the hidden calculator is not listed', !/calc|= = =|three times/i.test(ctl.txt));
check('0.9: the Controls panel no longer mentions the Merger, Router or a Z tool key', !/merger|router|Z Root/i.test(ctl.txt));
await shot('r10-22-controls-menu.png');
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
await shot('r10-13-subtractor-live-equation-64-3.png', true);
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
await shot('r10-14-subtractor-flipped-B-minus-A.png', true);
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
await shot('r10-15-combine-mirror-repeater.png');
await N(() => window.__numberz.setPaused(false));
// ---------------------------------------------------------------- 0.5: G folds the goals panel to a thin bar (saved)
await view(20.5, 27, 56);
if (await N(() => window.__numberz.settings.goalsCollapsed)) { await page.keyboard.press('g'); await page.waitForTimeout(200); }
await page.keyboard.press('g');
await page.waitForTimeout(300);
const fold = await N(() => { const g = document.querySelector('.card.goal'); const side = document.querySelector('.card.side'); return { folded: g.classList.contains('folded'), h: g.getBoundingClientRect().height, side: getComputedStyle(side).display, saved: JSON.parse(localStorage.getItem('numberz.settings.v1') ?? '{}').goalsCollapsed, dots: g.querySelectorAll('.fdot').length }; });
check('G folds the goals panel to a thin bar with one dot per level (the corner card has its own fold now), and it is saved', fold.folded && fold.h < 60 && fold.side !== 'none' && fold.saved === true && fold.dots === 12, JSON.stringify(fold));
await shot('r10-17-goals-panel-folded.png');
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
await shot('r10-16-shift-right-click-line-deleted.png');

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
await shot('r10-10-cap-notice.png');
await N(() => { const w = window.__numberz.world; for (let i = 0; i < 60 * 6; i++) w.step(); });
const cap = await N(() => ({ alert: window.__numberz.hud.alertText, open: window.__numberz.hud.alertOpen, v: [29, 28, 27].map((y) => window.__numberz.world.get(20, y)?.token?.v).filter((v) => v !== undefined), mo: window.__numberz.world.get(20, 30).out, seen: window.__numberz.settings.seenClamp }));
check('story cap: 9 × 25 = 225 stops at 99, with the one-time "99 IS THE MAX" notice', capAlert.open && /99 IS THE MAX/.test(capAlert.text) && cap.v.length > 0 && cap.v.every((v) => v === 99) && cap.seen && cap.mo === 99, JSON.stringify(cap));

// ---------------------------------------------------------------- sandbox from the title screen (Settings → MAIN MENU)
await page.click('button.btn:has-text("SETTINGS")');
await page.waitForTimeout(200);
await page.click('.panel.settings .mode');
await page.waitForSelector('.splash');
check('Settings → MAIN MENU opens the title screen', await N(() => window.__numberz.hud.splashOpen));
await page.click('.splash .sandbox');
await page.waitForSelector('.panel.sandbox');
await page.click('.panel.sandbox .seg.big button[data-v="true"]');
await page.$eval('.panel.sandbox .hub', (el) => { el.value = '6'; el.dispatchEvent(new Event('input')); });
await page.$eval('.panel.sandbox .wells', (el) => { el.value = '28'; el.dispatchEvent(new Event('input')); });
await page.check('.panel.sandbox .handicaps input[data-id="divider"]');
await page.fill('.panel.sandbox .seedin', '777');
await shot('r10-27-sandbox-setup.png');
await page.click('.panel.sandbox .go');
await page.waitForTimeout(1100);
const sbMid = await N(() => ({ d: window.__numberz.drawout, scale: window.__numberz.camera.scale, goals: document.querySelector('.card.goal')?.classList.contains('folded') }));
await page.mouse.move(5, 450);
await page.screenshot({ path: path.join(outDir, 'r10-n11-sandbox-drawout-mid.png') }); console.log('  screenshot r10-n11-sandbox-drawout-mid.png');
const sbTotal = sbMid.d ? sbMid.d.cells.reduce((a, c) => a + c.n, 0) : 0;
check('new sandbox: the camera zooms out to show every glitch and the digits draw themselves (mid-animation)', !!sbMid.d && sbMid.d.strokes >= 21 && sbMid.d.laid > 0 && sbMid.d.laid < sbTotal && sbMid.scale <= 40, JSON.stringify({ strokes: sbMid.d?.strokes, laid: sbMid.d?.laid, total: sbTotal, scale: sbMid.scale }));
check('a new sandbox starts with the goals folded', sbMid.goals === true);
await page.waitForFunction(() => window.__numberz.drawout?.finished, null, { timeout: 15000 }).catch(() => {});
await shot('r10-n12-sandbox-drawout-finished.png');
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
check('sandbox: 6×6 CPU, 16 goals, 28 glitches, 4 outputs, all tools but the handicapped Divider', s.mode === 'sandbox' && s.hub === 6 && s.goals.length === 16 && s.outputs === 4 && s.unlocks.includes('cube') && !s.unlocks.includes('divider')
  && (await N(() => [...window.__numberz.world.buildings].filter((b) => b.type === 'well').length)) === 28, `seed ${s.seed}`);
await view(0.5, 0.5, 13);
await shot('r10-25-sandbox.png');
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
  await shot('r10-n16-white-glitches.png');
  await view(0.5, 0.5, 18);
  await shot('r10-n17-white-glitches-board.png');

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
  await shot('r10-n14-undo-button.png');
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
  await shot('r10-n18-new-4-drawn.png');
  await view(far.x + 14.5, far.y - 3.5, 46);
  await page.waitForTimeout(400);
  await shot('r10-n19-new-7-drawn.png');
  // the draw-out caught mid-way: lift both digits and draw them again, zoomed in
  await N(([x, y]) => { const w = window.__numberz.world; for (const gx of [x, x + 14]) { const b = w.get(gx, y - 1); if (b) w.removeBeltLine(gx, y - 1); } }, [far.x, far.y]);
  await N(([x, y]) => { const w = window.__numberz.world; const gs = [w.get(x, y), w.get(x + 14, y)]; window.__numberz.drawOnly(gs); }, [far.x, far.y]);
  await view(far.x + 7.5, far.y - 3.5, 38);
  await page.waitForTimeout(450);
  await shot('r10-n20-new-4-and-7-drawing-out.png');
  await page.waitForFunction(() => !window.__numberz.drawout && !window.__numberz.camAnim, null, { timeout: 15000 }).catch(() => {});
  await view(far.x + 7.5, far.y - 3.5, 38);
  await page.waitForTimeout(300);
  await shot('r10-n21-new-4-and-7-finished.png');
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
  const newsb = sizes.find((b) => b.t.startsWith('NEW SANDBOX'));
  return { sizes, sandbox, newsb, n: sizes.length };
});
check('1.0: after a sandbox is saved, the menu offers Continue (with a small info line) and New Sandbox',
  /CONTINUE/.test(menuSB.sandbox?.t ?? '') && !!menuSB.newsb, JSON.stringify({ sandbox: menuSB.sandbox, newsb: menuSB.newsb }));
check('1.0: Continue / New Sandbox / Story / Settings buttons share one width and height',
  menuSB.sizes.length >= 4 && menuSB.sizes.every((b) => b.w === menuSB.sizes[0].w && b.h === menuSB.sizes[0].h), JSON.stringify(menuSB.sizes));
await shot('r10-01-menu-equal-buttons-sandbox-continue.png');
await page.reload();
await page.waitForFunction(() => !!window.__numberz);
await page.waitForTimeout(500);
const afterReload = await N(() => ({ splash: !!document.querySelector('.splash'), sandbox: document.querySelector('.splash .sandbox')?.textContent ?? '', pw: !!document.querySelector('.splash .pw') }));
check('1.0: a reload still shows the title screen with Sandbox Continue (password already remembered)', afterReload.splash && !afterReload.pw && /CONTINUE/.test(afterReload.sandbox), JSON.stringify(afterReload));
await page.click('.splash .sandbox');
await page.waitForTimeout(500);
const sbRestored = await N(() => ({ seed: window.__numberz.world.seed, hub: window.__numberz.world.hub.size, n: [...window.__numberz.world.buildings].length, mode: window.__numberz.world.mode }));
check('1.0: Sandbox Continue restores the saved board, settings and glitches', sbRestored.mode === 'sandbox' && sbRestored.seed === sbSnap.seed && sbRestored.hub === sbSnap.hub && sbRestored.n === sbSnap.n, JSON.stringify({ sbSnap, sbRestored }));

// back to story keeps the story save
await page.click('button.btn:has-text("SETTINGS")');
await page.waitForTimeout(200);
await page.click('.panel.settings .mode');
await page.waitForSelector('.splash');
await page.click('.splash .story');
await page.waitForTimeout(300);
s = await state();
check('MAIN MENU → STORY MODE continues the story save', s.mode === 'story' && s.seed === P.seed);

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
await shot('r10-28-stress.png');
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
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
await server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${outDir}`);
process.exit(failed.length ? 1 : 0);
