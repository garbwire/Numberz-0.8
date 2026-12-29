/**
 * Save and load with localStorage (a small notebook the browser keeps on THIS computer).
 * No accounts, no server.
 *
 * SAVE FORMAT v10 (JSON, build 1.1; v9 = 1.0, v8 = 0.9, v7 = 0.8, v6 = 0.7, v5 = 0.6, v4 = 0.5, v3 = 0.3–0.4 all load and are migrated, see migrateMode()).
 * v0.9: Mergers and Routers no longer exist. In an older save each one becomes a plain trace on the same square facing the
 * same way (a Merger takes its input from the side that is fed, back first; a Router passes straight through), so the
 * stream that ran through it keeps running; a Router's side outputs and a Merger's extra inputs are lost (see lastMigration).
 * New: wormhole ends ("wormin" / "wormout"); their pairing is worked out from the board, nothing extra is stored.
 * v1.1 (v10): Dividers, Squares and Cubes no longer exist (Factorial and Exponent took their corner slots). In an older save
 * each one becomes a plain trace on the same square facing the same way, fed from its back; whatever it held is lost.
 * New: Factorial ("factorial") and Exponent ("exponent", m = 1 swaps A and B) pieces, sandbox.extreme (the 9999 mode)
 * and negative sandbox glitches (−1 … −9).
 * v0.8 adds per-level score clocks (ls), scored flags (sc) and a flag on traces the game drew (au: not the player's parts).
 * v0.7: glitches (wells) are restored from the save's own list (positions + numbers), so a board saved by an older build keeps
 * its layout even though new Stage 1 boards put the 0 above the CPU. A Stage 1 save made before the CPU was on whose picked
 * 0-well (zw) is not the 0 gets the two numbers swapped, as the old build promised. Two slots: story ("numberz.save.v3") and sandbox ("numberz.sandbox.v3").
 * {
 *   version: 4,
 *   mode: 'story' | 'sandbox', sandbox?: { hub, wells, tools, disabled, negatives },
 *   seed,                       // the game's random seed (well positions; sandbox numbers + goals)
 *   stage, reached, stageComplete, allDone,
 *   cornersOn, upTier: [4], upCount: [4],   // corner ladders (carry over between stages); unlocks are worked out from these
 *   pinLast: [ticks ago],       // how long ago each goal pin last got a correct number
 *   totalDelivered,
 *   camera: { x, y, scale },
 *   wells: [ { x, y, o: [active output sides], v: number } ],   (v since 0.4: the 0-well is the one the player picked)
 *   zw?: [x, y]                 // 0-well picked before the CPU switched on (0.4)
 *   buildings: [ { t, x, y, d, i?, tok?, a?, b?, c?, o?, m?, f? } ]
 *      t = type, d = facing, i = belt input side, tok = [value, progress, fromSide, outSide, made],
 *      a / b / c / o = numbers held in a machine, m = mode (subtractor / combine / exponent / incdec), f = router filters (≤ v7, ignored),
 *      r = repeater copies left, mf = repeater made-flags [a, out] (1 = tool-made)
 * }
 * Older saves (v1, v2) can't carry over to the new stage plan: the game starts fresh and says so.
 */
import { parFor } from './score';
import type { Camera } from './camera';
import { leftOf, opposite, rightOf, type Dir } from './dirs';
import type { BType, GameMode, ToolId } from './types';
import { createSurvivalState, SURVIVAL_BASE_COST, SURVIVAL_STARTER_TOOLS, SURVIVAL_TOOL_NAMES, type DraftChoice, type SurvivalState } from './survival';
import { DEFAULT_SANDBOX, LAST_STAGE, STAGES, type SandboxConfig } from './board';
import { ALL_UNLOCKS, RETIRED_TYPES, TOOL_ORDER, TOOL_INFO, World } from './world';

export const SAVE_KEY = 'numberz.save.v3';
export const SANDBOX_KEY = 'numberz.sandbox.v3';
export const SURVIVAL_KEY = 'numberz.survival.v3';
export const OLD_KEYS = ['numberz.save.v2', 'numberz.save.v1'];
const VERSION = 10;
/** Save versions this build can read (3 = builds 0.3–0.4 … 8 = build 0.9, 9 = build 1.0; all migrated on load). */
const READABLE = [3, 4, 5, 6, 7, 8, 9, 10];
/** What the last load converted (old Mergers / Routers / Dividers / Squares / Cubes → streams), for a one-time notice. */
export const lastMigration = { mergers: 0, routers: 0, tools: 0 };
/** Machine / tool ids renamed between builds (0.6: Digit Sum became Root). */
export const RENAMED: Record<string, string> = { digitsum: 'root' };

type Tok = [number, number, Dir, Dir, number];
interface SavedBuilding { t: BType | 'merger' | 'router' | 'divider' | 'square' | 'cube'; x: number; y: number; d: Dir; i?: Dir; tok?: Tok; a?: number; b?: number; c?: number; o?: number; m?: number; f?: (number | null)[]; r?: number; mf?: [number, number]; au?: 1; pp?: number; pf?: 1 }
interface SaveData {
  version: number; mode: GameMode; sandbox?: SandboxConfig; survival?: SurvivalState; goals?: number[]; seed: number; stage: number; reached: number;
  stageComplete: boolean; allDone: boolean; cornersOn: boolean;
  pinLast: number[]; upTier: number[]; upCount: number[]; totalDelivered: number;
  camera: { x: number; y: number; scale: number }; wells: { x: number; y: number; o: Dir[]; v?: number }[]; buildings: SavedBuilding[];
  ls?: number[]; sc?: number[]; // v0.8: ticks since each level opened; which levels are already scored
  played?: boolean; // v1.3.3: optional; missing in older saves, which are judged by their pieces and progress
  zw?: [number, number]; // Stage 1 start: the well the player picked as the 0-well (before the CPU switched on)
}

export function serialize(w: World, cam: Camera): SaveData {
  const zb = w.zeroWell === null ? undefined : [...w.buildings].find((b) => b.id === w.zeroWell);
  const zw: [number, number] | undefined = zb ? [zb.x, zb.y] : undefined;
  const buildings: SavedBuilding[] = [];
  const wells: SaveData['wells'] = [];
  for (const b of w.buildings) {
    if (b.type === 'hub' || b.type === 'sink') continue;
    if (b.type === 'well') { wells.push({ x: b.x, y: b.y, o: [...b.outs], v: b.value }); continue; }
    const s: SavedBuilding = { t: b.type, x: b.x, y: b.y, d: b.dir };
    if (b.type === 'belt') s.i = b.inDir;
    if (b.token) s.tok = [b.token.v, Math.round(b.token.p * 1000) / 1000, b.token.from, b.token.out, b.token.m ? 1 : 0];
    if (b.a !== null) s.a = b.a;
    if (b.b !== null) s.b = b.b;
    if (b.c !== null) s.c = b.c;
    if (b.out !== null) s.o = b.out;
    if (b.mode) s.m = b.mode;
    if (b.type === 'repeater') { if (b.rep) s.r = b.rep; s.mf = [b.am ? 1 : 0, b.om ? 1 : 0]; }
    if (b.auto) s.au = 1;
    if (b.paidPts) s.pp = b.paidPts;
    if (b.paidFree) s.pf = 1;
    buildings.push(s);
  }
  return {
    version: VERSION, mode: w.mode, sandbox: w.sandbox ?? undefined, seed: w.seed, stage: w.stage, reached: w.reached,
    stageComplete: w.stageComplete, allDone: w.allDone, cornersOn: w.cornersOn,
    pinLast: w.pinLast.map((t) => Math.min(1e6, w.tick - t)),
    upTier: [...w.upTier], upCount: [...w.upCount], totalDelivered: w.totalDelivered,
    camera: { x: cam.x, y: cam.y, scale: cam.scale }, wells, buildings,
    ls: w.levelStart.map((t) => Math.min(1e7, Math.max(0, w.tick - t))), sc: w.scored.map((x) => (x ? 1 : 0)),
    ...(zw ? { zw } : {}),
    played: w.hasPlayed(),
    ...(w.mode === 'survival' && w.survival ? {
      survival: {
        ...w.survival,
        unlocked: [...w.survival.unlocked],
        discounts: { ...w.survival.discounts },
        freeUses: { ...w.survival.freeUses },
        pendingDraft: w.survival.pendingDraft ? [...w.survival.pendingDraft] : null,
      },
      goals: [...w.goals],
    } : {}),
  };
}

const TOOL_FOR: Record<string, ToolId> = { ...Object.fromEntries(TOOL_ORDER.map((t) => [TOOL_INFO[t].type, t])), digitsum: 'root' };
const isInt = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;
const isDir = (n: unknown): n is Dir => isInt(n, 0, 3);
const isNum = (n: unknown): n is number => isInt(n, -9999, 9999);

/** v1.3.1: an old v1.3 fractional discount card (1/4, 1/3, 1/2 OFF) saved mid-draft becomes a flat −N pt card. */
function cleanDraftChoice(c: DraftChoice): DraftChoice {
  if (!c || typeof c !== 'object' || c.kind !== 'discount') return c;
  const d = c as Extract<DraftChoice, { kind: 'discount' }>;
  if (d.amount === 1 || d.amount === 2 || d.amount === 3) return d;
  const from = typeof d.fromCost === 'number' ? d.fromCost : SURVIVAL_BASE_COST[d.tool] ?? 1;
  const to = typeof d.toCost === 'number' && d.toCost >= 1 ? Math.floor(d.toCost)
    : typeof d.fraction === 'number' ? Math.max(1, Math.floor(from * (1 - d.fraction))) : Math.max(1, from - 1);
  const amount = Math.min(3, Math.max(1, from - to)) as 1 | 2 | 3;
  const name = (SURVIVAL_TOOL_NAMES[d.tool] ?? String(d.tool)).toUpperCase();
  return {
    id: d.id, kind: 'discount', rarity: d.rarity, tool: d.tool, amount, fromCost: from, toCost: to,
    title: `−${amount} PT${amount === 1 ? '' : 'S'} ${name}`,
    desc: `Permanent discount: ${from} → ${to} pt${to === 1 ? '' : 's'}.`,
  };
}

function cleanSurvival(c: unknown): SurvivalState {
  const base = createSurvivalState();
  const o = (c && typeof c === 'object' ? c : {}) as Partial<SurvivalState>;
  const validTool = (x: unknown): x is ToolId => typeof x === 'string' && TOOL_ORDER.includes(x as ToolId);
  const unlocked = Array.isArray(o.unlocked) ? o.unlocked.filter(validTool) : [...SURVIVAL_STARTER_TOOLS];
  if (!unlocked.includes('belt')) unlocked.unshift('belt');
  const discounts: Partial<Record<ToolId, number>> = {};
  if (o.discounts && typeof o.discounts === 'object') {
    for (const [k, v] of Object.entries(o.discounts)) {
      if (!validTool(k) || typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (isInt(v, 1, 20)) discounts[k] = v;
      // v1.3 fractional "fraction off" value (should not occur, but stay safe): convert to a whole-point cost
      else if (v > 0 && v < 1) discounts[k] = Math.max(1, Math.floor((SURVIVAL_BASE_COST[k] ?? 1) * (1 - v)));
    }
  }
  const freeUses: Partial<Record<ToolId, number>> = {};
  if (o.freeUses && typeof o.freeUses === 'object') {
    for (const [k, v] of Object.entries(o.freeUses)) if (validTool(k) && isInt(v, 0, 999)) freeUses[k] = v;
  }
  return {
    wave: isInt(o.wave, 1, 999) ? o.wave : base.wave,
    points: isInt(o.points, 0, 99999) ? o.points : base.points,
    unlocked,
    discounts,
    freeUses,
    clockSec: typeof o.clockSec === 'number' && Number.isFinite(o.clockSec) && o.clockSec >= 0 ? o.clockSec : base.clockSec,
    goalsCleared: isInt(o.goalsCleared, 0, 999999) ? o.goalsCleared : 0,
    wavesCleared: isInt(o.wavesCleared, 0, 9999) ? o.wavesCleared : 0,
    endless: o.endless === true,
    wave6Won: o.wave6Won === true,
    gameOver: o.gameOver === true,
    pendingDraft: Array.isArray(o.pendingDraft) && o.pendingDraft.length === 3 ? o.pendingDraft.map(cleanDraftChoice) : null,
    draftStep: isInt(o.draftStep, 0, 999999) ? o.draftStep : 0,
    deferredDraft: o.deferredDraft === true,
  };
}

function cleanSandbox(c: unknown): SandboxConfig {
  const o = (c && typeof c === 'object' ? c : {}) as Partial<SandboxConfig>;
  return {
    hub: isInt(o.hub, 3, 8) ? o.hub : DEFAULT_SANDBOX.hub,
    wells: isInt(o.wells, 4, 40) ? o.wells : DEFAULT_SANDBOX.wells,
    tools: o.tools === 'corners' ? 'corners' : 'all',
    disabled: Array.isArray(o.disabled) ? o.disabled.map((x) => (typeof x === 'string' ? RENAMED[x] ?? x : x)).filter((x) => ALL_UNLOCKS.includes(x)) : [], // 0.4 upgrade ids (adder3, subneg, …) are built in now: dropped
    negatives: o.negatives === true,
    big: o.big === true,
    extreme: o.extreme === true,
  };
}

/** Rebuild a World from saved data. Throws if the data does not look right. */
export function deserialize(data: unknown, cam?: Camera): World {
  const d = data as SaveData;
  if (!d || typeof d !== 'object' || !READABLE.includes(d.version) || !Array.isArray(d.buildings) || !isInt(d.seed, 0, 0xffffffff)) throw new Error('unknown save format');
  const old = d.version === 3;
  let w: World;
  const own = Array.isArray(d.wells) && d.wells.length > 0 && d.wells.every((s) => s && isInt(s.x, -1000, 1000) && isInt(s.y, -1000, 1000) && isInt(s.v, -9, 9));
  if (d.mode === 'survival') {
    w = new World(d.seed, 1);
    const savedGoals = Array.isArray(d.goals) && d.goals.every(isNum) ? d.goals : undefined;
    w.setupSurvival(cleanSurvival(d.survival), own ? d.wells.map((s) => ({ x: s.x, y: s.y, value: s.v! })) : undefined, savedGoals);
  } else if (d.mode === 'sandbox') {
    w = new World(d.seed, 1);
    // goals come from the save's own glitches (1.1: new boards may differ, e.g. negative glitches when negatives are ON)
    w.setupSandbox(cleanSandbox(d.sandbox), own ? d.wells.map((s) => ({ x: s.x, y: s.y, value: s.v! })) : undefined);
  } else {
    w = new World(d.seed, isInt(d.stage, 1, LAST_STAGE) ? d.stage : 1);
  }
  w.clearFloor(); // the save holds everything that was on the floor (a fresh Stage 1 board starts with the 0's trace)
  const n = w.goals.length;
  w.reached = isInt(d.reached, 0, n - 1) ? d.reached : 0;
  w.stageComplete = d.stageComplete === true;
  w.allDone = d.allDone === true;
  w.cornersOn = w.cornersOn || d.cornersOn === true;
  w.totalDelivered = isInt(d.totalDelivered, 0, 1e9) ? d.totalDelivered : 0;
  for (let k = 0; k < 4; k++) {
    if (Array.isArray(d.upTier) && isInt(d.upTier[k], 0, 3)) w.upTier[k] = d.upTier[k];
    if (Array.isArray(d.upCount) && isInt(d.upCount[k], 0, 999)) w.upCount[k] = d.upCount[k];
  }
  w.refreshUnlocks();
  if (Array.isArray(d.pinLast)) d.pinLast.forEach((ago, i) => { if (i < n && Number.isFinite(ago)) w.pinLast[i] = w.tick - ago; });
  if (own) {
    // the save's own glitch layout (0.7 moved the Stage 1 0; older saves keep the board they were played on)
    w.clearWells();
    for (const s of d.wells) if (w.canPlace(s.x, s.y)) { const wb = w.addWell(s.x, s.y, s.v!); if (Array.isArray(s.o)) wb.outs = s.o.filter(isDir); }
  } else if (Array.isArray(d.wells)) for (const s of d.wells) {
    const wb = w.get(s?.x, s?.y);
    if (wb && wb.type === 'well' && Array.isArray(s.o)) wb.outs = s.o.filter(isDir);
    if (wb && wb.type === 'well' && isInt(s.v, -9, 9)) wb.value = s.v; // the player's pick of 0-well swaps two numbers
  }
  if (Array.isArray(d.zw)) { const zb = w.get(d.zw[0], d.zw[1]); if (zb?.type === 'well') w.zeroWell = zb.id; }
  if (w.wellsHidden && w.zeroWell !== null) {
    // 0.4–0.6 Stage 1: every well poured an "off" 0 and the one traced to pin L1 became the 0. In 0.7 only the real 0
    // pours before the CPU is on, so make the player's pick the 0 now (swap numbers with the old 0).
    const zb = [...w.buildings].find((b) => b.id === w.zeroWell);
    const zero = [...w.buildings].find((b) => b.type === 'well' && b.value === 0);
    if (zb && zero && zb !== zero) { zero.value = zb.value; zb.value = 0; }
  }
  lastMigration.mergers = 0; lastMigration.routers = 0; lastMigration.tools = 0;
  const retired: SavedBuilding[] = [];
  for (const s of d.buildings) {
    if (!s || !isInt(s.x, -1000, 1000) || !isInt(s.y, -1000, 1000) || !isDir(s.d)) continue;
    if (s.t === 'merger' || s.t === 'router' || RETIRED_TYPES.includes(s.t)) { retired.push(s); continue; } // after the rest, so we can see what feeds them
    const tool = TOOL_FOR[s.t];
    if (!tool && s.t !== 'wormout') continue;
    const b = s.t === 'wormout' ? w.placeWormExit(s.x, s.y, s.d) : w.place(tool, s.x, s.y, s.d, isDir(s.i) ? s.i : undefined, true);
    if (!b) continue;
    if (Array.isArray(s.tok) && isNum(s.tok[0]) && isDir(s.tok[2]) && isDir(s.tok[3])) {
      b.token = { v: s.tok[0], p: Math.min(1, Math.max(0, Number(s.tok[1]) || 0)), from: s.tok[2], out: s.tok[3], px: NaN, py: NaN, m: s.tok[4] === 1 };
    }
    if (isNum(s.a)) b.a = s.a;
    if (isNum(s.b)) b.b = s.b;
    if (isNum(s.c)) b.c = s.c;
    if (isNum(s.o)) b.out = s.o;
    if (isInt(s.m, 0, 2)) b.mode = old ? migrateMode(b.type, s.m) : w.modeOf({ type: b.type, mode: s.m });
    if (b.type === 'repeater') { if (isInt(s.r, 0, 2)) b.rep = s.r; if (Array.isArray(s.mf)) { b.am = s.mf[0] === 1; b.om = s.mf[1] === 1; } }
    if (s.au === 1) b.auto = true;
    if (isInt(s.pp, 0, 99)) b.paidPts = s.pp;
    if (s.pf === 1) b.paidFree = true;
  }
  // v0.9: a Merger / Router from an older save becomes a plain trace on its square, facing the same way. A Merger takes
  // its input from the side that is fed (back first, then left, right); a Router just passes straight through.
  // v1.1: a Divider / Square / Cube does the same as a Router: a plain trace fed from its back (numbers it held are lost).
  for (const s of retired) {
    const back = opposite(s.d);
    let inD: Dir = back;
    if (s.t === 'merger') {
      const fed = [back, leftOf(s.d), rightOf(s.d)].find((dd) => w.sideFed({ x: s.x, y: s.y }, dd));
      if (fed !== undefined) inD = fed;
    }
    const b = w.place('belt', s.x, s.y, s.d, inD, true);
    if (!b) continue;
    if (s.t === 'merger') lastMigration.mergers++; else if (s.t === 'router') lastMigration.routers++; else { lastMigration.tools++; continue; }
    if (Array.isArray(s.tok) && isNum(s.tok[0])) b.token = { v: s.tok[0], p: Math.min(0.5, Math.max(0, Number(s.tok[1]) || 0)), from: inD, out: s.d, px: NaN, py: NaN, m: s.tok[4] === 1 };
  }
  for (let i = 0; i < n; i++) w.liveNow[i] = w.isLive(i);
  // v0.8 scores: when each open level started and which are scored. Older saves: levels already done count as scored
  // (they were finished before scoring existed) and the open level's clock starts now.
  for (let i = 0; i <= w.reached && i < n; i++) {
    w.levelStart[i] = Array.isArray(d.ls) && isInt(d.ls[i], 0, 1e7) ? w.tick - d.ls[i] : w.tick;
    w.levelPar[i] = parFor(w, i);
    w.scored[i] = Array.isArray(d.sc) ? d.sc[i] === 1 : (i < w.reached || w.liveNow[i] || w.allDone);
  }
  // v1.3.3: restore the flag (or work it out for an older save) before the player can clear the board
  w.played = d.played === true || savedProgress(d, w.mode);
  w.hasPlayed();
  if (cam && d.camera && Number.isFinite(d.camera.x) && Number.isFinite(d.camera.y) && Number.isFinite(d.camera.scale)) {
    cam.x = d.camera.x; cam.y = d.camera.y; cam.scale = d.camera.scale;
    cam.zoomAt(0, 0, 1);
  }
  void STAGES;
  return w;
}

/**
 * 0.4 machine modes → 0.5 modes.
 *  Subtractor: 0.4 had 0 = bigger − smaller and 1 = A − B. 0.5 has 0 = A − B and 1 = B − A (T flips). Both old modes
 *  become A − B (the old safe mode has no exact match; a negative result is now possible, T flips it).
 *  Divider: 0.4 had 0 = clean only, 1 = round down, 2 = round up. 0.5 has 0 = round down, 1 = round up.
 * Corner progress needs no mapping (1.1 too: Factorial and Exponent reuse the Divider and Square + Cube slots): every corner keeps the same targets (EVEN/ODD/37, 9/27/73, 16/64/−47, 25/81/97);
 * only what each tier unlocks changed, and unlocks are worked out from the tiers on load.
 */
export function migrateMode(type: BType | 'divider', m: number): number {
  if (type === 'divider') return m === 2 ? 1 : 0; // (1.1: old Dividers turn into streams; kept for the record)
  return 0;
}

/** Evidence of play in a saved game, including saves from before 1.3.3 (which have no played flag). */
function savedProgress(d: SaveData, mode: GameMode): boolean {
  const any = (v: unknown) => Array.isArray(v) && v.some((n) => Number(n) > 0);
  const num = (v: unknown) => Number(v) || 0;
  const sb = mode === 'sandbox';
  const sv = mode === 'survival' ? d.survival : undefined;
  const pieces = Array.isArray(d.buildings) && d.buildings.some((b) => b && typeof b === 'object' &&
    b.t !== 'hub' && b.t !== 'well' && b.t !== 'sink' && b.au !== 1 &&
    (Object.prototype.hasOwnProperty.call(TOOL_FOR, b.t) || b.t === 'wormout' || b.t === 'merger' || b.t === 'router' || RETIRED_TYPES.includes(b.t)));
  return pieces || num(d.stage) > 1 || num(d.reached) > 0 || d.stageComplete === true || d.allDone === true ||
    num(d.totalDelivered) > 0 || Array.isArray(d.zw) || any(d.sc) || any(d.upCount) ||
    (mode === 'story' && d.cornersOn === true) ||
    (!(sb && d.sandbox?.tools !== 'corners') && any(d.upTier)) ||
    !!(sv && (num(sv.wave) > 1 || num(sv.goalsCleared) > 0 || num(sv.wavesCleared) > 0 || num(sv.draftStep) > 0 ||
      (Array.isArray(sv.pendingDraft) && sv.pendingDraft.length === 3) || sv.deferredDraft || sv.endless || sv.wave6Won));
}

/** A quick look at a save without loading it (title screen labels). */
export function peekSave(mode: GameMode): { stage: number; reached: number; allDone: boolean; hub: number; wave?: number; gameOver?: boolean; played: boolean } | null {
  try {
    const raw = localStorage.getItem(slotKey(mode));
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !READABLE.includes(d.version)) return null;
    if (mode === 'survival' && d.survival?.gameOver) return null;
    return {
      stage: Number(d.stage) || 1,
      reached: Number(d.reached) || 0,
      allDone: d.allDone === true,
      hub: Number(d.sandbox?.hub) || 4,
      wave: Number(d.survival?.wave) || Number(d.stage) || 1,
      gameOver: d.survival?.gameOver === true,
      played: d.played === true || savedProgress(d, mode),
    };
  } catch { return null; }
}

const slotKey = (mode: GameMode) => (mode === 'sandbox' ? SANDBOX_KEY : mode === 'survival' ? SURVIVAL_KEY : SAVE_KEY);

export function saveGame(w: World, cam: Camera): boolean {
  try { localStorage.setItem(slotKey(w.mode), JSON.stringify(serialize(w, cam))); return true; } catch { return false; }
}

export function loadGame(cam: Camera, mode: GameMode = 'story'): World | null {
  try {
    const raw = localStorage.getItem(slotKey(mode));
    if (!raw) return null;
    return deserialize(JSON.parse(raw), cam);
  } catch (e) {
    console.warn('Numberz: could not read the save, starting a new game.', e);
    return null;
  }
}

/** Was there a save from an older build (v1/v2)? It can't be loaded; the caller says so and it is removed. */
export function takeOldSave(): boolean {
  try {
    let found = false;
    for (const k of OLD_KEYS) if (localStorage.getItem(k) !== null) { found = true; localStorage.removeItem(k); }
    return found;
  } catch { return false; }
}

/** Which mode was played last (so a reload reopens it). */
export const MODE_KEY = 'numberz.mode.v3';
export function lastMode(): GameMode {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === 'sandbox' ? 'sandbox' : m === 'survival' ? 'survival' : 'story';
  } catch { return 'story'; }
}
export function setLastMode(m: GameMode) { try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ } }

export function clearSave(mode: GameMode = 'story') {
  try { localStorage.removeItem(slotKey(mode)); } catch { /* ignore */ }
}
