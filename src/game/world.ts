/**
 * The simulation ("the clock"). Everything that is TRUE about the factory lives here:
 * where buildings are, which numbers sit on which traces, which CPU pins are receiving.
 *
 * It runs on a fixed beat (TICK_HZ ticks per second) no matter how fast the screen draws.
 * Drawing (render.ts) only reads this state. No DOM in this file, so unit tests can run it.
 *
 * STORY MODE (v0.3, approved GOALS.md)
 *  - 3 stages, fixed goals and fixed well numbers (positions random per game). CPU 3×3 / 4×4 / 5×5.
 *  - Every level owns ONE goal pin. Levels are a checklist: level N unlocks while 1..N-1 all flow.
 *  - A stage is complete when ALL pins flow together for STAGE_HOLD seconds. Wells get one more
 *    active output side per stage (1 / 2 / 3; 4 in sandbox).
 *  - The CPU only takes numbers a TOOL made. The one exception is the raw 0 at Stage 1 Level 1,
 *    which switches the CPU on: the four corners come alive and the Adder unlocks.
 *  - Each corner has a 3-tier ladder (data/upgrades.json). Feed it its number 5 / 10 / 15 times to
 *    unlock the next tool or upgrade. Tiers go in order and carry over between stages.
 *
 * SANDBOX: same rules, player-chosen CPU size and well count, random goals, 4 outputs per well.
 *
 * v0.4: no more wrap. Results stop at the cap (99 in story, 99 or 999 in sandbox). Upgrades only ADD:
 * a 3-way Adder sums whatever 2 or 3 inputs are connected; a 3-way Splitter is happy with 2 outputs.
 * (0.4–0.8 had a fair 3-input Merger; removed in 0.9.) At Stage 1 Level 1 every well shows an "off" 0 until the
 * CPU is switched on; the well the player traced to the pin becomes the 0-well.
 *
 * v0.5: new tool lineup. The Adder (2 or 3 inputs) and the Splitter (2 or 3 outputs) have their 3-way ability built
 * in. New tools: Digit Sum (Root since 0.6), Mirror, Increment/Decrement (converters), Combine (two inputs, glues digits) and the
 * Repeater (sends every number out twice; it only copies, so it is not a "tool" for the CPU's tool-made rule).
 * Two-input machines with an order (Subtractor, Combine) flip A op B ↔ B op A with T. (A Divider existed until 1.0.)
 *
 * v0.6: toolbar and hotkeys re-ordered (number keys 1–0, then letter keys N B V C X Z). Digit Sum became Root: the
 * DIGITAL root (digit sum repeated until one digit is left, 99 → 18 → 9), keeping the sign. Machine type 'digitsum'
 * is now 'root' (older saves are migrated).
 *
 * v0.7: wells are called GLITCHES in the game (code still says "well"). Stage 1 starts with every glitch hidden as a
 * "?" (pouring nothing) except the 0-glitch, which sits straight above the CPU inside a rectangle "0" drawn from a trace
 * of 0s whose tail points at pin L1. When the CPU switches on, the other glitches show their numbers (and main.ts lets
 * them draw themselves out, see drawout.ts).
 *
 * v0.9: the Merger and the Router are gone. The WORMHOLE (top-right tier 2, 27) carries a stream past others: an
 * entrance (numbers go in its back) and an exit 1–4 squares straight ahead of it, facing the same way (so up to 3
 * squares in between). A number reaching the middle of the entrance reappears in the middle of the exit and goes on out
 * of its front. One entrance → one exit; no merging, no sorting. Like the Repeater it only moves numbers, so it never
 * makes a number "tool-made". Pairing is worked out from the board (wormExitOf / wormEntranceOf), never stored.
 *
 * v1.1: the EXPONENT (two inputs, A^B; T swaps A and B; a negative power makes it wait) replaces Square and Cube, and
 * FACTORIAL (one input, n!; a negative number makes it wait) replaces the Divider. They take over the corner slots of the
 * tools they replace (bottom-left tier 3 and tier 1). Old saves turn removed pieces into plain streams (save.ts).
 * The math itself lives in toolmath.ts, shared with the hidden calculator.
 */
import { DX, DY, leftOf, opposite, rightOf, type Dir } from './dirs';
import { STORY_CAP, clampNum, didClamp, isEven } from './numbers';
import * as TM from './toolmath';
import type { BType, Building, GameMode, MachineOp, Token, ToolId } from './types';
import { applyDraftChoice, createSurvivalState, freeCount as survFreeCount, generateDraftChoices, generateSurvivalGoal, survivalWells, toolCost as survToolCost, waveSpec, type DraftChoice, type SurvivalState } from './survival';
import upgradesData from '../data/upgrades.json';
import { FLOOR_HALF } from './camera';
import { parFor, scoreLevel, type LevelScore, type Par } from './score';
import { DEFAULT_SANDBOX, LAST_STAGE, capFor, STAGES, STAGE_DATA, ZERO_GLITCH, generateWells, hubOrigin, newSeed, sandboxGoals, sandboxWells, zeroRing, type SandboxConfig, type WellSpot } from './board';

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
export const BELT_SPEED = 2.0;   // tiles per second
export const WELL_PERIOD = 1.0;  // seconds between numbers from one well (shared by all its active sides)
export const CRAFT_TIME = 0.5;   // seconds for a machine / converter to finish
export const FLOW_WINDOW = STAGE_DATA.flowWindowSeconds; // a pin stays "live" this long after its last correct number
export const STAGE_HOLD = STAGE_DATA.stageHoldSeconds;   // all pins live this long = stage complete

export interface UpgradeTier { target?: number; type?: 'even' | 'odd'; count: number; unlocks: string[]; reward: string }
export interface UpgradeTrack { id: string; name: string; corner: string; tiers: UpgradeTier[] }
export const UPGRADES = upgradesData as unknown as { tracks: UpgradeTrack[] };
export const CORNER_SHORT = ['TL', 'TR', 'BR', 'BL'];

/** Every unlockable thing: tools plus the upgrades that change a tool. */
export const ALL_UNLOCKS = ['adder', 'multiplier', 'subtractor', 'splitter', 'exponent', 'wormhole', 'combine', 'repeater', 'mirror', 'factorial', 'negate', 'incdec', 'root'];
/** Unlock ids from 0.4 saves / sandbox handicaps that no longer exist (their ability is built in now). */
export const RETIRED_UNLOCKS = ['adder3', 'splitter3', 'subneg', 'divround', 'merger', 'router', 'divider', 'square', 'cube'];
/** v1.1: machine types that no longer exist. In an old save each one becomes a plain stream (save.ts). */
export const RETIRED_TYPES = ['divider', 'square', 'cube'];
/** v0.9: how far a wormhole reaches: its exit sits 1–4 squares straight ahead of the entrance (up to 3 squares in between). */
export const WORM_RANGE = 4;

export const TWO_IN = new Set<BType>(['adder', 'multiplier', 'subtractor', 'combine', 'exponent']);
export const ONE_IN = new Set<BType>(['factorial', 'negate', 'root', 'mirror', 'incdec', 'repeater']);
/** Machines whose T key switches a mode: Subtractor / Combine / Exponent (swap A and B), +1/−1 (+1 / −1). */
export const HAS_MODE = new Set<BType>(['subtractor', 'combine', 'exponent', 'incdec']);
/** Two-input machines where the order matters: T flips A op B ↔ B op A. */
export const ORDERED = new Set<BType>(['subtractor', 'combine', 'exponent']);
export const isMachine = (t: BType) => TWO_IN.has(t) || ONE_IN.has(t);

export const TOOL_INFO: Record<ToolId, { type: BType; label: string; key: string; desc: string }> = {
  belt: { type: 'belt', label: 'STREAM', key: '1', desc: 'Moves numbers. Drag to draw; start on a glitch to pull.' },
  adder: { type: 'adder', label: 'ADD', key: '2', desc: 'Adds up to 3 inputs.' },
  multiplier: { type: 'multiplier', label: 'MULTIPLY', key: '3', desc: 'Multiply 2 inputs.' },
  root: { type: 'root', label: 'SUM', key: 'V', desc: 'Sum digits to one: 99 → 18 → 9.' },
  mirror: { type: 'mirror', label: 'MIRROR', key: '9', desc: 'Reverses digits: 37 → 73.' },
  splitter: { type: 'splitter', label: 'SPLITTER', key: '5', desc: 'Splits a stream into 2 or 3.' },
  wormhole: { type: 'wormin', label: 'WORMHOLE', key: '7', desc: 'Cross streams (1–4 spaces)' },
  incdec: { type: 'incdec', label: '+1 / −1', key: 'B', desc: 'Adds 1 (T: subtracts 1).' },
  subtractor: { type: 'subtractor', label: 'SUBTRACT', key: '4', desc: 'Subtract 2 inputs (swap input with T).' },
  repeater: { type: 'repeater', label: 'REPEATER', key: '6', desc: 'Increase stream rate. (Glitched numbers stay raw).' },
  negate: { type: 'negate', label: 'NEGATE', key: 'N', desc: 'Convert input to negative.' },
  factorial: { type: 'factorial', label: 'FACTORIAL', key: 'M', desc: 'n!: 4 → 24 (4 × 3 × 2 × 1). 0! = 1.' },
  combine: { type: 'combine', label: 'COMBINE', key: '8', desc: 'Joins digits: 4, 7 → 47. T flips the order.' },
  exponent: { type: 'exponent', label: 'EXPONENT', key: '0', desc: 'A^B: 5, 2 → 25. T swaps A and B (→ 32).' },
};
export const TOOL_ORDER: ToolId[] = ['belt', 'adder', 'multiplier', 'subtractor', 'splitter', 'repeater', 'wormhole', 'combine', 'mirror', 'exponent',
  'factorial', 'negate', 'incdec', 'root'];

/** Where a tool / upgrade comes from: 'start', 'L1' (Stage 1 Level 1), or a corner tier. */
export function unlockSource(id: string): { kind: 'start' } | { kind: 'L1' } | { kind: 'corner'; track: number; tier: number } {
  if (id === 'belt') return { kind: 'start' };
  if (id === 'adder') return { kind: 'L1' };
  for (let tr = 0; tr < UPGRADES.tracks.length; tr++) {
    const t = UPGRADES.tracks[tr].tiers.findIndex((x) => x.unlocks.includes(id));
    if (t >= 0) return { kind: 'corner', track: tr, tier: t };
  }
  return { kind: 'start' };
}

/** Short label for a corner target: a number, or EVEN / ODD. */
export function tierLabel(t: { target?: number; type?: string }): string {
  if (t.target !== undefined) return t.target < 0 ? `−${-t.target}` : String(t.target);
  return t.type === 'even' ? 'EVEN' : 'ODD';
}

export interface Pin { index: number; x: number; y: number; side: Dir }

export type WorldEvent =
  | { kind: 'unlock'; level: number }                          // checklist reached a new level (1-based)
  | { kind: 'broken'; level: number }                          // a stream that was live stopped
  | { kind: 'stage'; stage: number }                           // a stage was completed
  | { kind: 'corners' }                                        // Stage 1 Level 1 flowed: corners on, Adder unlocked
  | { kind: 'upgrade'; track: number; tier: number; reward: string } // a corner tier was finished
  | { kind: 'clamp'; op: MachineOp; sym: string; neg: boolean; cap: number } // a result went past the cap and stopped there
  | { kind: 'live'; level: number }                           // a stream started flowing
  | { kind: 'scored'; level: number; score: LevelScore }        // v0.8: a level's stream went live for the first time (score.ts)
  | { kind: 'reject'; v: number; pin: 'goal' | 'corner'; raw: boolean }
  | { kind: 'draft'; choices: DraftChoice[]; bonusPts: number; bonusSec: number }
  | { kind: 'survivalComplete' }
  | { kind: 'survivalOver' };

const key = (x: number, y: number) => (x + 4096) * 8192 + (y + 4096);
/** Direction from square (x,y) to an adjacent square, or −1. */
function dirOf(x: number, y: number, tx: number, ty: number): Dir | -1 {
  for (let d = 0; d < 4; d++) if (x + DX[d] === tx && y + DY[d] === ty) return d as Dir;
  return -1;
}

export class World {
  cells = new Map<number, Building>();
  buildings = new Set<Building>();
  hub!: Building;
  tick = 0;
  nextId = 1;

  // ---- game / stage
  seed: number;
  mode: GameMode = 'story';
  sandbox: SandboxConfig | null = null;
  survival: SurvivalState | null = null;
  lastDeny = '';
  stage = 1;
  goals: number[] = [];
  hints: string[] = [];
  pins: Pin[] = [];
  pinLast: number[] = [];       // tick of the last correct number at each pin
  pinReject: number[] = [];     // tick of the last refused number at each pin
  liveNow: boolean[] = [];
  reached = 0;                  // highest level index (0-based) unlocked in this stage
  holdTicks = 0;                // how long all pins have been live together
  stageComplete = false;        // waiting for the player to start the next stage
  allDone = false;              // story finished (or sandbox board cleared): free build
  totalDelivered = 0;
  /** v1.3.3: the player placed a tool or cleared a goal. Stays true even if the player later deletes or undoes everything. */
  played = false;

  /** Does this game count as a save the player can continue? Automatic traces drawn by the game don't count. */
  hasPlayed(): boolean {
    if (this.played) return true;
    const sb = this.mode === 'sandbox';
    const sv = this.mode === 'survival' ? this.survival : null;
    this.played = this.stage > 1 || this.reached > 0 || this.stageComplete || this.allDone ||
      this.totalDelivered > 0 || this.zeroWell !== null || this.scored.some(Boolean) || this.upCount.some((n) => n > 0) ||
      (this.mode === 'story' && this.cornersOn) ||
      (!(sb && this.sandbox?.tools !== 'corners') && this.upTier.some((n) => n > 0)) ||
      !!(sv && (sv.wave > 1 || sv.goalsCleared > 0 || sv.wavesCleared > 0 || sv.draftStep > 0 || sv.pendingDraft ||
        sv.deferredDraft || sv.endless || sv.wave6Won)) ||
      [...this.buildings].some((b) => b.type !== 'well' && b.type !== 'hub' && b.type !== 'sink' && !b.auto);
    return this.played;
  }
  // ---- corners (carry over between stages)
  cornersOn = false;
  upTier = [0, 0, 0, 0];
  upCount = [0, 0, 0, 0];
  unlocks = new Set<string>(['belt']);
  // ---- Stage 1 start: every glitch but the 0 is a hidden "?" until the CPU is on (tests can switch this off)
  hideWells = true;
  zeroWell: number | null = null; // id of the well whose 0 reached pin L1 first

  // ---- v0.8 scoring (score.ts): when each level opened, its par, and whether it has been scored on this board
  levelStart: number[] = [];
  levelPar: Par[] = [];
  scored: boolean[] = [];
  goalMachines: number[] = [];

  events: WorldEvent[] = [];
  lastReject: { v: number; tick: number; pin: 'goal' | 'corner'; x: number; y: number; side: Dir } | null = null;

  constructor(seed: number = newSeed(), stage = 1) {
    this.seed = seed >>> 0;
    this.setupStage(stage);
  }

  private buildBoard(hub: number, wells: { x: number; y: number; value: number }[], goals: number[], hints: string[], machines: number[] = []) {
    this.cells.clear();
    this.buildings.clear();
    const o = hubOrigin(hub);
    this.hub = this.makeBuilding('hub', o, o, 0, hub);
    this.addBuilding(this.hub);
    for (const w of wells) this.addWell(w.x, w.y, w.value);
    this.goals = goals;
    this.hints = hints;
    this.pins = this.computePins(hub);
    this.pinLast = this.goals.map(() => -1e9);
    this.pinReject = this.goals.map(() => -1e9);
    this.liveNow = this.goals.map(() => false);
    this.reached = 0;
    this.holdTicks = 0;
    this.stageComplete = false;
    this.allDone = false;
    this.lastReject = null;
    this.goalMachines = goals.map((_, i) => machines[i] ?? 1);
    this.levelStart = goals.map(() => this.tick);
    this.scored = goals.map(() => false);
    this.levelPar = [];
    this.levelPar[0] = parFor(this, 0);
  }

  /** Fresh story board for a stage. Corner progress and unlocks are kept. */
  setupStage(stage: number) {
    this.mode = 'story';
    this.zeroWell = null;
    this.sandbox = null;
    this.survival = null;
    this.stage = stage;
    const def = STAGES[stage - 1];
    this.buildBoard(def.hub, generateWells(this.seed, stage), [...def.goals], def.hints, def.par ?? []);
    if (stage === 1) this.drawZeroRing();
    if (stage > 1) this.cornersOn = true;
    this.refreshUnlocks();
  }

  /** Fresh sandbox board from a config (CPU size, well count, tools). */
  /**
   * A new sandbox board from its config. `saved` (v1.1): the glitches a save holds; the goals are worked out from THOSE,
   * so a sandbox saved before 1.1 keeps its goals even though new boards with negatives ON now get negative glitches.
   */
  setupSandbox(cfg: SandboxConfig = DEFAULT_SANDBOX, saved?: WellSpot[]) {
    this.mode = 'sandbox';
    this.survival = null;
    this.sandbox = { ...cfg, disabled: [...cfg.disabled] };
    this.stage = 1;
    const wells = saved?.length ? saved : sandboxWells(this.seed, cfg);
    const depth = new Map<number, number>();
    const goals = sandboxGoals(this.seed, cfg, wells, depth);
    this.buildBoard(cfg.hub, wells, goals, [], goals.map((g) => depth.get(g) ?? 2));
    this.cornersOn = true;
    if (cfg.tools === 'all') { this.upTier = [3, 3, 3, 3]; this.upCount = [0, 0, 0, 0]; }
    else { this.upTier = [0, 0, 0, 0]; this.upCount = [0, 0, 0, 0]; }
    this.refreshUnlocks();
  }

  /** v1.3: Fresh Survival Mode wave board. No CPU corner unlocks; tools unlock via roguelike draft. */
  setupSurvival(state?: SurvivalState, savedWells?: WellSpot[], savedGoals?: number[]) {
    this.mode = 'survival';
    this.sandbox = null;
    this.zeroWell = null;
    const s = state ?? createSurvivalState();
    this.survival = s;
    this.stage = s.wave;
    const spec = waveSpec(s.wave);
    const wells = savedWells?.length ? savedWells : survivalWells(this.seed, s.wave);
    let goals: number[];
    if (savedGoals && savedGoals.length === spec.goals) {
      goals = [...savedGoals];
    } else {
      goals = new Array<number>(spec.goals).fill(0);
      goals[0] = generateSurvivalGoal(s, wells, new Set(), this.seed);
    }
    this.buildBoard(spec.hub, wells, goals, [], goals.map(() => 2));
    this.cornersOn = false;
    this.upTier = [0, 0, 0, 0];
    this.upCount = [0, 0, 0, 0];
    this.refreshUnlocks();
  }

  /** v1.3: Pick 1 of the 3 draft choices, apply it, and generate the next solvable goal on the CPU. */
  pickDraft(index: number): DraftChoice | null {
    const s = this.survival;
    if (this.mode !== 'survival' || !s || !s.pendingDraft) return null;
    const choice = s.pendingDraft[index];
    if (!choice) return null;
    applyDraftChoice(s, choice);
    this.refreshUnlocks();
    // v1.3.1: the final goal's draft opens after the wave's power-up hold; picking it then shows the wave result
    if (this.stageComplete) {
      if (s.wave6Won) this.events.push({ kind: 'survivalComplete' });
      else this.events.push({ kind: 'stage', stage: this.stage });
      return choice;
    }
    // Unlock and generate the next goal if one remains on this wave
    if (this.reached + 1 < this.goals.length && this.scored[this.reached]) {
      const wells: WellSpot[] = [];
      for (const b of this.buildings) if (b.type === 'well') wells.push({ x: b.x, y: b.y, value: b.value });
      const used = new Set<number>(this.goals.slice(0, this.reached + 1));
      const next = generateSurvivalGoal(s, wells, used, this.seed);
      this.reached++;
      this.goals[this.reached] = next;
      this.levelStart[this.reached] = this.tick;
      this.levelPar[this.reached] = parFor(this, this.reached);
      this.events.push({ kind: 'unlock', level: this.reached + 1 });
    }
    return choice;
  }

  /** v1.3: Clear the floor (refunding all spent points & free charges) and start the next Survival wave. */
  nextSurvivalWave(enterEndless = false) {
    const s = this.survival;
    if (this.mode !== 'survival' || !s) return;
    this.clearFloor(); // refunds every placed machine's paidPts / paidFree back into s.points / s.freeUses
    s.wavesCleared = Math.max(s.wavesCleared, s.wave);
    s.wave++;
    if (enterEndless) s.endless = true;
    s.wave6Won = false;
    s.pendingDraft = null;
    s.deferredDraft = false;
    this.setupSurvival(s);
  }

  /** Stage 1: the rectangle "0" of 0s round the 0-glitch (already full of 0s), its tail pointing at pin L1. */
  drawZeroRing() {
    const g = this.get(ZERO_GLITCH.x, ZERO_GLITCH.y);
    if (!g || g.type !== 'well') return;
    this.drawStroke(g, zeroRing());
  }

  /**
   * Lay a trace along `cells` (adjacent squares in flow order, the first one next to glitch `g`), every square already
   * holding one of the glitch's numbers. The last square keeps going straight (a dead end until the player continues it).
   * Used for the Stage 1 "0" and, one square at a time, by the glitch draw-out (drawout.ts). Returns the squares laid.
   */
  drawStroke(g: Building, cells: [number, number][], from = 0, to = cells.length): number {
    let n = 0;
    for (let i = from; i < to; i++) {
      const [x, y] = cells[i];
      const prev: [number, number] = i === 0 ? [g.x, g.y] : cells[i - 1];
      const next = cells[i + 1];
      const inD = dirOf(x, y, prev[0], prev[1]);
      if (inD < 0) return n;
      const out = next ? dirOf(x, y, next[0], next[1]) : opposite(inD as Dir);
      if (out < 0 || this.get(x, y) || !this.canPlace(x, y)) return n;
      const b = this.place('belt', x, y, out as Dir, inD as Dir, true);
      if (!b) return n;
      b.token = { v: g.value, p: 0.5, from: inD as Dir, out: out as Dir, px: NaN, py: NaN, m: false, src: g.id };
      b.auto = true; // drawn by the game: not the player's parts (score)
      n++;
    }
    return n;
  }

  /** Recompute what is unlocked from the corner ladders (call after loading a save). */
  refreshUnlocks() {
    if (this.mode === 'survival' && this.survival) { this.unlocks = new Set<string>(this.survival.unlocked); return; }
    const u = new Set<string>(['belt']);
    if (this.cornersOn) u.add('adder');
    UPGRADES.tracks.forEach((t, tr) => t.tiers.slice(0, this.upTier[tr]).forEach((x) => x.unlocks.forEach((id) => u.add(id))));
    if (this.sandbox) for (const d of this.sandbox.disabled) u.delete(d);
    this.unlocks = u;
  }
  has(id: string): boolean { return this.unlocks.has(id); }

  /** For tests and tools: put a well with value v at (x, y). */
  addWell(x: number, y: number, v: number): Building {
    const b = this.makeBuilding('well', x, y, 0);
    b.value = v;
    this.addBuilding(b);
    return b;
  }

  /** For tests: a sink swallows any number from any side and counts it in `value` (`out` = last number). Not a player tool. */
  addSink(x: number, y: number): Building {
    const b = this.makeBuilding('sink', x, y, 0);
    this.addBuilding(b);
    return b;
  }

  /** For tests: remove every well, so a test can lay out its own. */
  clearWells() {
    for (const b of [...this.buildings]) {
      if (b.type !== 'well') continue;
      this.buildings.delete(b);
      this.cells.delete(key(b.x, b.y));
    }
  }

  /** For tests and sandbox: unlock everything. */
  unlockAll() { this.cornersOn = true; this.upTier = [3, 3, 3, 3]; this.refreshUnlocks(); }

  nextStage() {
    if (this.mode === 'sandbox' || this.stage >= LAST_STAGE) { this.allDone = true; this.stageComplete = false; return; }
    this.setupStage(this.stage + 1);
  }

  /** Goal pins: the non-corner squares of each CPU edge, middle-first, one per level, cycling top/right/bottom/left. */
  private computePins(size: number): Pin[] {
    const o = hubOrigin(size);
    const pos = Array.from({ length: size - 2 }, (_, i) => i + 1).sort((a, b) => Math.abs(a - (size - 1) / 2) - Math.abs(b - (size - 1) / 2) || a - b);
    const pins: Pin[] = [];
    for (const p of pos) {
      pins.push({ index: pins.length, x: o + p, y: o, side: 0 });
      pins.push({ index: pins.length, x: o + size - 1, y: o + p, side: 1 });
      pins.push({ index: pins.length, x: o + p, y: o + size - 1, side: 2 });
      pins.push({ index: pins.length, x: o, y: o + p, side: 3 });
    }
    return pins.slice(0, this.goals.length);
  }

  // =============================================================== queries
  get(x: number, y: number): Building | undefined { return this.cells.get(key(x, y)); }
  inBounds(x: number, y: number): boolean { return x >= -FLOOR_HALF && y >= -FLOOR_HALF && x < FLOOR_HALF && y < FLOOR_HALF; }
  get levelCount(): number { return this.goals.length; }
  /** The first level (0-based) that is not flowing: the one the player should work on. -1 = all flowing. */
  get current(): number { return this.liveNow.findIndex((l) => !l); }
  get beltSpeed(): number { return BELT_SPEED; }
  get craftTime(): number { return CRAFT_TIME; }
  get wellPeriod(): number { return WELL_PERIOD; }
  /** The highest number allowed: 99 (story, normal sandbox), 999 (sandbox HARDER) or 9999 (sandbox EXTREME, v1.1). */
  get cap(): number { return this.mode === 'survival' && this.survival ? waveSpec(this.survival.wave).cap : capFor(this.sandbox); }
  /** Stage 1 before the CPU is on: every glitch except the 0 is hidden ("?") and pours nothing. */
  get wellsHidden(): boolean { return this.hideWells && this.mode === 'story' && this.stage === 1 && !this.cornersOn; }
  /** Is this glitch a hidden "?" right now? */
  glitchHidden(b: Pick<Building, 'value'>): boolean { return this.wellsHidden && b.value !== 0; }
  /** The number a glitch shows / pours (hidden ones pour nothing; this is only asked for visible ones). */
  wellValue(b: Pick<Building, 'value'>): number { return b.value; }
  /** Is the CPU off (Stage 1 before L1)? Then 0s are drawn as the grey "off" 0. */
  get cpuOff(): boolean { return this.mode === 'story' && this.stage === 1 && !this.cornersOn; }

  /** Corner unlock goals are shown in story and in an "earn at corners" sandbox; a sandbox with tools picked in setup hides them. */
  get cornersShown(): boolean { return this.mode !== 'survival' && !(this.mode === 'sandbox' && this.sandbox?.tools !== 'corners'); }

  /** Active output sides per well: one per story stage (1/2/3), all 4 in sandbox or after the story. */
  get wellOutputs(): number { return this.mode === 'sandbox' || this.mode === 'survival' || this.allDone ? 4 : this.stage; }
  /** Raw (not tool-made) numbers are only allowed into Stage 1 Level 1's pin. */
  rawOk(i: number): boolean { return this.mode === 'story' && this.stage === 1 && i === 0; }
  upgradeGoal(track: number): UpgradeTier | null {
    if (this.mode === 'survival' || !this.cornersOn) return null;
    return UPGRADES.tracks[track].tiers[this.upTier[track]] ?? null;
  }

  isUnlocked(tool: ToolId): boolean { return this.has(tool); }
  toolCost(tool: ToolId): number { return this.mode === 'survival' && this.survival ? survToolCost(this.survival, tool) : 0; }
  freeCount(tool: ToolId): number { return this.mode === 'survival' && this.survival ? survFreeCount(this.survival, tool) : 0; }
  canAfford(tool: ToolId): boolean {
    if (this.mode !== 'survival' || !this.survival || tool === 'belt') return true;
    return this.freeCount(tool) > 0 || this.survival.points >= this.toolCost(tool);
  }

  tokenCount(): number {
    let n = 0;
    for (const b of this.buildings) if (b.token) n++;
    return n;
  }

  // =============================================================== building & editing
  private makeBuilding(type: BType, x: number, y: number, dir: Dir, size = 1): Building {
    return {
      id: this.nextId++, type, x, y, size, dir, inDir: opposite(dir), token: null,
      a: null, b: null, c: null, out: null, timer: 0, value: 0, outs: [], rr: 0, toggle: 0,
      mode: 0, blocked: false, rep: 0, am: false, om: false, waitMask: 0,
      stamp: -1, tint: null, last: null, flash: -999,
    };
  }
  private addBuilding(b: Building) {
    this.buildings.add(b);
    for (let i = 0; i < b.size; i++) for (let j = 0; j < b.size; j++) this.cells.set(key(b.x + i, b.y + j), b);
  }

  /** Can the player build on this square? Not off the floor, not on the CPU, not on a well. */
  canPlace(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    const there = this.get(x, y);
    return !there || (there.type !== 'hub' && there.type !== 'well');
  }

  /**
   * Place a building from a tool. Replaces whatever player-built thing is on that square.
   * For belts, `inDir` is the side numbers come in from (defaults to straight through).
   */
  private static toolOfType(t: BType): ToolId | null {
    for (const k of TOOL_ORDER) if (TOOL_INFO[k].type === t) return k;
    return null;
  }

  place(tool: ToolId, x: number, y: number, dir: Dir, inDir?: Dir, ignoreLocks = false): Building | null {
    this.lastDeny = '';
    if (!this.canPlace(x, y)) return null;
    if (!ignoreLocks && !this.isUnlocked(tool)) return null;
    const info = TOOL_INFO[tool];
    let inD: Dir = inDir ?? opposite(dir);
    if (inD === dir) inD = opposite(dir);
    const old = this.get(x, y);
    let keepToken: Token | null = null;
    if (old) {
      if (old.type === info.type && old.dir === dir && (info.type !== 'belt' || old.inDir === inD)) return old;
      if (old.type === 'belt' && info.type === 'belt' && old.token) { keepToken = old.token; keepToken.from = inD; }
    }
    // v1.3 Survival: verify affordability BEFORE removing `old` (accounting for `old`'s refund)
    const chargeSurv = this.mode === 'survival' && !!this.survival && !ignoreLocks && tool !== 'belt';
    if (chargeSurv && this.survival) {
      const s = this.survival;
      const cost = survToolCost(s, tool);
      let refundPts = 0;
      let refundFreeSame = false;
      if (old) {
        const partner = old.type === 'wormin' ? this.wormExitOf(old) : old.type === 'wormout' ? this.wormEntranceOf(old) : null;
        for (const piece of partner ? [old, partner] : [old]) {
          if (piece.paidFree && World.toolOfType(piece.type) === tool) refundFreeSame = true;
          else if (piece.paidPts) refundPts += piece.paidPts;
        }
      }
      if (!refundFreeSame && survFreeCount(s, tool) === 0 && s.points + refundPts < cost) {
        this.lastDeny = `NEED ${cost} PTS`;
        return null;
      }
    }
    if (old) this.removeWithPartner(old);
    const b = this.makeBuilding(info.type, x, y, dir);
    b.inDir = inD;
    b.token = keepToken;
    if (chargeSurv && this.survival) {
      const s = this.survival;
      if (survFreeCount(s, tool) > 0) {
        s.freeUses[tool] = survFreeCount(s, tool) - 1;
        b.paidFree = true;
        b.paidPts = 0;
      } else {
        const cost = survToolCost(s, tool);
        s.points -= cost;
        b.paidPts = cost;
        b.paidFree = false;
      }
    }
    this.addBuilding(b);
    // Player placements use the normal (locked-tool) checks. Game-drawn traces, loading and undo pass ignoreLocks.
    if (!ignoreLocks) this.played = true;
    return b;
  }

  removeBuilding(b: Building) {
    if (b.type === 'hub' || b.type === 'well') return;
    if (!b.auto && b.type !== 'sink') this.played = true;
    if (this.mode === 'survival' && this.survival) {
      if (b.paidFree) {
        const t = World.toolOfType(b.type);
        if (t) this.survival.freeUses[t] = survFreeCount(this.survival, t) + 1;
        b.paidFree = false;
      } else if (b.paidPts && b.paidPts > 0) {
        this.survival.points += b.paidPts;
        b.paidPts = 0;
      }
    }
    this.buildings.delete(b);
    for (let i = 0; i < b.size; i++) for (let j = 0; j < b.size; j++) this.cells.delete(key(b.x + i, b.y + j));
  }
  removeAt(x: number, y: number): boolean {
    const b = this.get(x, y);
    if (!b || b.type === 'hub' || b.type === 'well') return false;
    this.removeWithPartner(b);
    return true;
  }
  /** Remove a building; a wormhole end takes its other end with it (the pair is deleted together). */
  removeWithPartner(b: Building) {
    const partner = b.type === 'wormin' ? this.wormExitOf(b) : b.type === 'wormout' ? this.wormEntranceOf(b) : null;
    this.removeBuilding(b);
    if (partner) this.removeBuilding(partner);
  }

  // =============================================================== v0.9 wormholes
  /** The exit a wormhole entrance sends to: the nearest exit 1–4 squares straight ahead facing the same way (another entrance in between blocks it). */
  wormExitOf(b: Pick<Building, 'x' | 'y' | 'dir'>): Building | null {
    for (let k = 1; k <= WORM_RANGE; k++) {
      const n = this.get(b.x + DX[b.dir] * k, b.y + DY[b.dir] * k);
      if (n && n.dir === b.dir && n.type === 'wormout') return n;
      if (n && n.dir === b.dir && n.type === 'wormin') return null;
    }
    return null;
  }
  /** The entrance that feeds a wormhole exit (the mirror of wormExitOf). */
  wormEntranceOf(b: Pick<Building, 'x' | 'y' | 'dir'>): Building | null {
    for (let k = 1; k <= WORM_RANGE; k++) {
      const n = this.get(b.x - DX[b.dir] * k, b.y - DY[b.dir] * k);
      if (n && n.dir === b.dir && n.type === 'wormin') return n;
      if (n && n.dir === b.dir && n.type === 'wormout') return null;
    }
    return null;
  }
  /** Squares where the exit for an entrance at (x,y) facing `dir` may go: empty floor 1–4 squares straight ahead. */
  wormReach(x: number, y: number, dir: Dir): [number, number][] {
    const out: [number, number][] = [];
    for (let k = 1; k <= WORM_RANGE; k++) {
      const tx = x + DX[dir] * k, ty = y + DY[dir] * k;
      const n = this.get(tx, ty);
      if (n && n.dir === dir && (n.type === 'wormin' || n.type === 'wormout')) break; // would pair with that one instead
      if (!n && this.canPlace(tx, ty)) out.push([tx, ty]);
    }
    return out;
  }
  /** Place a wormhole exit (the entrance comes from place('wormhole', …)). */
  placeWormExit(x: number, y: number, dir: Dir): Building | null {
    if (!this.canPlace(x, y)) return null;
    const old = this.get(x, y);
    if (old) this.removeWithPartner(old);
    const b = this.makeBuilding('wormout', x, y, dir);
    this.addBuilding(b);
    return b;
  }

  /**
   * The whole trace line through a belt square, both ways, up to the next junction (a machine, splitter, wormhole,
   * well or the CPU). Junctions are not part of the line. Used by Shift + right-click.
   */
  beltLine(x: number, y: number): Building[] {
    const start = this.get(x, y);
    if (!start || start.type !== 'belt') return [];
    const line = new Set<Building>([start]);
    // downstream: the square this belt points into, if it is a belt that takes numbers from this side
    for (let b = start; ;) {
      const n = this.get(b.x + DX[b.dir], b.y + DY[b.dir]);
      if (!n || n.type !== 'belt' || n.inDir !== opposite(b.dir) || line.has(n)) break;
      line.add(n); b = n;
    }
    // upstream: the square this belt takes numbers from, if it is a belt pointing here
    for (let b = start; ;) {
      const n = this.get(b.x + DX[b.inDir], b.y + DY[b.inDir]);
      if (!n || n.type !== 'belt' || n.dir !== opposite(b.inDir) || line.has(n)) break;
      line.add(n); b = n;
    }
    return [...line];
  }
  /** Delete a whole trace line (see beltLine). Returns how many squares went. */
  removeBeltLine(x: number, y: number): number {
    const line = this.beltLine(x, y);
    for (const b of line) this.removeBuilding(b);
    return line.length;
  }

  /** Rotate a placed building clockwise (belts turn as a whole, keeping their shape). */
  rotateAt(x: number, y: number): boolean {
    const b = this.get(x, y);
    if (!b || b.type === 'hub' || b.type === 'well') return false;
    if (b.type === 'wormin' || b.type === 'wormout') return false; // a wormhole's facing is its line: delete and redraw it to turn it
    b.dir = ((b.dir + 1) % 4) as Dir;
    b.inDir = ((b.inDir + 1) % 4) as Dir;
    if (b.token) { b.token.from = ((b.token.from + 1) % 4) as Dir; b.token.out = ((b.token.out + 1) % 4) as Dir; }
    return true;
  }

  /** T key: Subtractor / Combine / Exponent flip the order (A op B ↔ B op A), +1/−1 switches +1 / −1. */
  toggleMode(b: Building): boolean {
    if (!HAS_MODE.has(b.type)) return false;
    b.mode = b.mode ? 0 : 1;
    b.blocked = false;
    return true;
  }
  /** The mode a machine runs in (0 or 1; anything else falls back to 0). */
  modeOf(b: Pick<Building, 'type' | 'mode'>): number {
    return HAS_MODE.has(b.type) && b.mode === 1 ? 1 : 0;
  }

  /** Clear floor: removes everything the player built. The CPU, the wells and progress stay. */
  clearFloor() {
    for (const b of [...this.buildings]) if (b.type !== 'hub' && b.type !== 'well') this.removeBuilding(b);
    this.lastReject = null;
  }

  /** Which side of (x,y) has a neighbor that pushes (or could push) numbers into it? Used to auto-connect a new belt. */
  feederSide(x: number, y: number, exclude: Dir | -1 = -1): Dir | -1 {
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      if (d === exclude) continue;
      const n = this.get(x + DX[d], y + DY[d]);
      if (!n || n.type === 'hub') continue;
      if (this.outputSides(n).includes(opposite(d))) return d;
    }
    return -1;
  }

  /** Splitter outputs in turn order: left, right, front (any 2 or 3 of them connected). */
  splitOuts(b: Building): Dir[] {
    return [leftOf(b.dir), rightOf(b.dir), b.dir];
  }

  /** The sides a building can push numbers out of. Wells can be tapped on any side (how many are ACTIVE is `outs`). */
  outputSides(b: Building): Dir[] {
    switch (b.type) {
      case 'splitter': return this.splitOuts(b);
      case 'well': return [0, 1, 2, 3];
      case 'hub': case 'sink': case 'wormin': return []; // a wormhole entrance sends to its exit, not to its neighbor
      default: return [b.dir];
    }
  }

  acceptsFrom(target: Building | undefined, tx: number, ty: number, side: Dir): boolean {
    if (!target) return false;
    switch (target.type) {
      case 'belt': return side === target.inDir;
      case 'wormin': return side === opposite(target.dir);
      case 'wormout': return false;
      case 'splitter': case 'factorial': case 'negate': case 'root': case 'mirror': case 'incdec': case 'repeater': return side === opposite(target.dir);
      case 'adder': return side === leftOf(target.dir) || side === rightOf(target.dir) || side === opposite(target.dir);
      case 'multiplier': case 'subtractor': case 'combine': case 'exponent': return side === leftOf(target.dir) || side === rightOf(target.dir);
      case 'well': return false;
      case 'sink': return true;
      case 'hub': return this.hubPin(tx, ty, side) !== null;
    }
  }

  /** Is something attached to side `d` of this building that pushes numbers into it (a trace, a chip's output, an active well side)? */
  sideFed(b: Pick<Building, 'x' | 'y'>, d: Dir): boolean {
    const n = this.get(b.x + DX[d], b.y + DY[d]);
    if (!n || n.type === 'hub' || n.type === 'sink') return false;
    return n.type === 'well' ? n.outs.includes(opposite(d)) : this.outputSides(n).includes(opposite(d));
  }
  /** Is something pushing into the back of this machine? */
  backFed(b: Building): boolean { return this.sideFed(b, opposite(b.dir)); }
  needsC(b: Building): boolean { return b.type === 'adder' && this.backFed(b); }
  /**
   * Adder input slots in use: any of A / B / C that has something connected, needing at least 2.
   * A slot with nothing attached is ignored; a connected slot waits for its number.
   */
  adderSlots(b: Building): Dir[] {
    const A = leftOf(b.dir), B = rightOf(b.dir), C = opposite(b.dir);
    return [A, B, C].filter((d) => this.sideFed(b, d));
  }

  /** What is at CPU square (tx,ty) on edge `side`: a goal pin (by level index), a corner port, or nothing. */
  hubPin(tx: number, ty: number, side: Dir): { kind: 'goal'; index: number } | { kind: 'corner'; track: number } | null {
    const h = this.hub, s = h.size;
    const lx = tx - h.x, ly = ty - h.y;
    if (lx < 0 || ly < 0 || lx >= s || ly >= s) return null;
    const onEdge = (side === 0 && ly === 0) || (side === 2 && ly === s - 1) || (side === 3 && lx === 0) || (side === 1 && lx === s - 1);
    if (!onEdge) return null;
    const cornerX = lx === 0 || lx === s - 1, cornerY = ly === 0 || ly === s - 1;
    if (cornerX && cornerY) {
      if (this.mode === 'survival') return null; // v1.3: no CPU corner unlocks in Survival Mode
      const track = ly === 0 ? (lx === 0 ? 0 : 1) : (lx === 0 ? 3 : 2); // TL, TR, BR, BL
      return { kind: 'corner', track };
    }
    const pin = this.pins.find((p) => p.x === tx && p.y === ty && p.side === side);
    return pin ? { kind: 'goal', index: pin.index } : null;
  }

  // =============================================================== the tick
  step() {
    if (this.mode === 'survival' && this.survival) {
      const s = this.survival;
      if (s.gameOver || s.wave6Won || s.pendingDraft) return;
      // v1.3.1: once every goal is live, the 5 s CPU power-up hold never costs Survival time
      const powerUp = this.goals.length > 0 && this.current === -1 && !this.stageComplete;
      if (!powerUp) s.clockSec = Math.max(0, s.clockSec - DT);
      if (s.clockSec <= 0) {
        s.gameOver = true;
        this.events.push({ kind: 'survivalOver' });
        return;
      }
    }
    this.tick++;
    for (const b of this.buildings) {
      if (b.token) { const [x, y] = this.tokenPos(b, b.token); b.token.px = x; b.token.py = y; }
    }
    for (const b of this.buildings) if (this.isConveyor(b)) this.updateConveyor(b);
    for (const b of this.buildings) {
      if (b.type === 'well') this.updateWell(b);
      else if (isMachine(b.type)) this.updateMachine(b);
    }
    this.updateProgress();
  }

  tokenPos(b: Building, t: Token): [number, number] {
    const cx = b.x + 0.5, cy = b.y + 0.5;
    if (t.p < 0.5) {
      const k = 1 - t.p / 0.5;
      return [cx + DX[t.from] * 0.5 * k, cy + DY[t.from] * 0.5 * k];
    }
    const ex = this.exitDir(b, t);
    const k = (t.p - 0.5) / 0.5;
    return [cx + DX[ex] * 0.5 * k, cy + DY[ex] * 0.5 * k];
  }
  exitDir(b: Building, t: Token): Dir { return b.type === 'splitter' ? t.out : b.dir; }

  isConveyor(b: Building | undefined): boolean {
    return !!b && (b.type === 'belt' || b.type === 'splitter' || b.type === 'wormin' || b.type === 'wormout');
  }

  /**
   * Move the number on a belt / splitter / wormhole end. One number per square; a number may not get
   * closer than one square to the number ahead; if the square ahead is full at the edge, it waits.
   * The square ahead is updated first, so a packed line moves together.
   */
  private updateConveyor(b: Building) {
    if (b.stamp === this.tick) return;
    b.stamp = this.tick;
    const t = b.token;
    if (!t) return;
    const speed = this.beltSpeed * DT;
    if (b.type === 'wormin') {
      // the number rides to the middle of the entrance, then jumps to the middle of the exit (if the exit is free)
      const np = t.p + speed;
      if (np < 0.5) { t.p = np; return; }
      t.p = 0.5;
      const exit = this.wormExitOf(b);
      if (!exit || exit.token) return; // no exit / the exit is still busy: wait in the entrance
      t.from = opposite(exit.dir); t.out = exit.dir; t.p = 0.5; t.px = NaN; t.py = NaN;
      exit.token = t; // same token object: a raw number stays raw, a tool-made one stays tool-made
      exit.flash = b.flash = this.tick;
      b.token = null;
      return;
    }
    if (b.type === 'splitter' && t.p <= 0.5) {
      const cands = this.splitOuts(b);
      if (!cands.includes(t.out)) t.out = cands[0];
      if (!this.sideFree(b, t.out, t.v, t.m)) {
        const alt = cands.find((d) => this.sideFree(b, d, t.v, t.m));
        if (alt !== undefined) t.out = alt;
      }
      if (t.p + speed > 0.5 && !this.sideFree(b, t.out, t.v, t.m)) { t.p = Math.max(t.p, Math.min(0.5, t.p + speed)); return; }
    }
    const ex = this.exitDir(b, t);
    const nx = b.x + DX[ex], ny = b.y + DY[ex];
    const next = this.get(nx, ny);
    if (next && this.isConveyor(next)) this.updateConveyor(next);
    let np = t.p + speed;
    if (next && this.isConveyor(next) && next.token) np = Math.min(np, Math.max(t.p, next.token.p));
    if (np < 1) { t.p = np; return; }
    if (next && this.accept(next, nx, ny, opposite(ex), t, np - 1)) b.token = null;
    else t.p = 1;
  }

  private sideFree(b: Building, side: Dir, v: number, m: boolean): boolean {
    const nx = b.x + DX[side], ny = b.y + DY[side];
    const n = this.get(nx, ny);
    const s = opposite(side);
    if (!n || !this.acceptsFrom(n, nx, ny, s)) return false;
    if (this.isConveyor(n)) return !n.token || n.token.p > 0.5;
    if (TWO_IN.has(n.type)) return s === leftOf(n.dir) ? n.a === null : s === rightOf(n.dir) ? n.b === null : n.c === null;
    if (ONE_IN.has(n.type)) return n.a === null;
    if (n.type === 'hub') return this.hubWants(nx, ny, s, v, m);
    return true;
  }

  /** Pick the next connected output, in turn, for a number entering a splitter. */
  private pickOut(target: Building, cands: Dir[]): Dir {
    const conn = (s: Dir) => this.acceptsFrom(this.get(target.x + DX[s], target.y + DY[s]), target.x + DX[s], target.y + DY[s], opposite(s));
    for (let i = 0; i < cands.length; i++) {
      const k = (target.toggle + i) % cands.length;
      if (conn(cands[k])) { target.toggle = k + 1; return cands[k]; }
    }
    return cands[0] ?? target.dir;
  }

  accept(target: Building, tx: number, ty: number, side: Dir, tok: Token, over = 0): boolean {
    switch (target.type) {
      case 'belt':
        if (side !== target.inDir || target.token) return false;
        this.seat(target, tok, side, over);
        return true;
      case 'wormin':
        if (side !== opposite(target.dir) || target.token) return false;
        this.seat(target, tok, side, over);
        return true;
      case 'wormout':
        return false; // numbers only arrive through its entrance
      case 'splitter': {
        if (side !== opposite(target.dir) || target.token) return false;
        this.seat(target, tok, side, over);
        tok.out = this.pickOut(target, this.splitOuts(target));
        return true;
      }
      case 'adder': case 'multiplier': case 'subtractor': case 'combine': case 'exponent':
        if (side === leftOf(target.dir) && target.a === null) { target.a = tok.v; return true; }
        if (side === rightOf(target.dir) && target.b === null) { target.b = tok.v; return true; }
        if (target.type === 'adder' && side === opposite(target.dir) && target.c === null) { target.c = tok.v; return true; }
        return false;
      case 'factorial': case 'negate': case 'root': case 'mirror': case 'incdec': case 'repeater':
        if (side === opposite(target.dir) && target.a === null) { target.a = tok.v; target.am = tok.m; return true; }
        return false;
      case 'hub':
        return this.hubAccept(tx, ty, side, tok);
      case 'sink':
        target.value++;
        target.out = tok.v;
        target.flash = this.tick;
        return true;
      case 'well':
        return false;
    }
  }

  private seat(target: Building, tok: Token, side: Dir, over: number) {
    tok.from = side;
    tok.p = Math.min(over, 0.5);
    tok.out = target.dir;
    target.token = tok; // the same token object moves on, so "tool-made" (m) is kept through splitters and wormholes
    if (target.type === 'belt') target.tint = null;
  }

  private emitTo(b: Building, d: Dir, v: number, made: boolean): boolean {
    const nx = b.x + DX[d], ny = b.y + DY[d];
    const n = this.get(nx, ny);
    if (!n) return false;
    const tok: Token = { v, p: 0, from: opposite(d), out: d, px: NaN, py: NaN, m: made };
    if (b.type === 'well') tok.src = b.id;
    return this.accept(n, nx, ny, opposite(d), tok, 0);
  }

  /** Is something attached to this side of a well that can take its numbers? */
  wellSideConnected(b: Building, d: Dir): boolean {
    const nx = b.x + DX[d], ny = b.y + DY[d];
    return this.acceptsFrom(this.get(nx, ny), nx, ny, opposite(d));
  }

  /**
   * Wells. Active output sides are the connected sides, in the order they were connected, up to
   * `wellOutputs`. One number every wellPeriod seconds in total, handed to the active sides in turn.
   */
  private updateWell(b: Building) {
    b.outs = b.outs.filter((d) => this.wellSideConnected(b, d));
    for (let d = 0 as Dir; d < 4 && b.outs.length < this.wellOutputs; d = (d + 1) as Dir) {
      if (!b.outs.includes(d) && this.wellSideConnected(b, d)) b.outs.push(d);
    }
    if (b.outs.length > this.wellOutputs) b.outs.length = this.wellOutputs;
    if (this.glitchHidden(b)) { b.out = null; b.timer = 0; return; }
    if (b.out === null) {
      b.timer += DT;
      if (b.timer >= this.wellPeriod) { b.out = this.wellValue(b); b.timer = 0; }
    }
    if (b.out === null || !b.outs.length) return;
    for (let i = 0; i < b.outs.length; i++) {
      const k = (b.rr + i) % b.outs.length;
      if (this.emitTo(b, b.outs[k], b.out, false)) {
        b.rr = (k + 1) % b.outs.length;
        b.out = null;
        b.flash = this.tick;
        return;
      }
    }
  }

  /** The two inputs in the order the machine uses them: Subtractor / Combine in mode 1 work as B op A. */
  static ordered(type: BType, mode: number, a: number, b: number | null): [number, number | null] {
    return ORDERED.has(type) && mode === 1 && b !== null ? [b, a] : [a, b];
  }

  /**
   * The math of every tool (toolmath.ts). Returns null when the tool has no answer and waits: an Exponent with a negative
   * power, a Factorial of a negative number.
   *  subtractor: A − B (mode 1: B − A)        combine: A then B glued (mode 1: B then A)
   *  exponent: A^B (mode 1: B^A)              factorial: n! (0! = 1)
   *  incdec: mode 0 = +1, mode 1 = −1        root / mirror keep the sign
   * The result stops at the cap (±99 story, ±999 / ±9999 in the bigger sandbox modes).
   */
  static compute(type: BType, mode: number, a: number, b: number | null, c: number | null = null, cap = STORY_CAP): { raw: number; r: number; clamped: boolean } | null {
    let raw: number;
    const [x, y] = World.ordered(type, mode, a, b);
    switch (type) {
      case 'adder': raw = a + (b ?? 0) + (c ?? 0); break;
      case 'multiplier': raw = a * (b ?? 0); break;
      case 'subtractor': raw = x - (y ?? 0); break;
      case 'exponent': { const v = TM.power(x, y ?? 0); if (v === null) return null; raw = v; break; }
      case 'factorial': { const v = TM.factorial(a); if (v === null) return null; raw = v; break; }
      case 'combine': raw = TM.combine(x, y ?? 0); break;
      case 'negate': raw = -a; break;
      case 'root': raw = TM.digitalRoot(a); break;
      case 'mirror': raw = TM.mirror(a); break;
      case 'incdec': raw = TM.incdec(a, mode === 1); break;
      default: return null;
    }
    if (Object.is(raw, -0)) raw = 0;
    return { raw, r: clampNum(raw, cap), clamped: didClamp(raw, cap) };
  }
  /** Root (digital root): add up the digits, again and again until one digit is left, keeping the sign (99 → 18 → 9, −47 → −2, 0 → 0). */
  static digitalRoot(v: number): number { return TM.digitalRoot(v); }
  /** Mirror: the digits of the size reversed, keeping the sign (137 → 731, 10 → 1, −37 → −73). */
  static mirror(v: number): number { return TM.mirror(v); }
  /**
   * Combine: the digits of the first number, then the digits of the second (4, 7 → 47; 1, 1 → 11; 0, 5 → 5).
   * Negatives: glue the sizes; the result is negative when exactly one of the two is negative (−4, 7 → −47; −4, −7 → 47).
   */
  static combine(a: number, b: number): number { return TM.combine(a, b); }
  static symbol(type: BType, mode = 0): string {
    switch (type) {
      case 'adder': return '+';
      case 'multiplier': return '×';
      case 'subtractor': return '−';
      case 'exponent': return '^';
      case 'combine': return '‖';
      case 'factorial': return '!';
      case 'negate': return '−';
      case 'root': return '√';
      case 'mirror': return '↔';
      case 'incdec': return mode === 1 ? '−1' : '+1';
      default: return '?';
    }
  }

  /** Is this machine holding everything it needs to work? */
  ready(b: Building): boolean {
    if (ONE_IN.has(b.type)) return b.a !== null;
    if (b.type === 'adder') {
      // sum whatever is connected (at least 2 numbers); a connected input that is still empty waits
      const A = leftOf(b.dir), B = rightOf(b.dir);
      const val = (d: Dir) => (d === A ? b.a : d === B ? b.b : b.c);
      const slots = this.adderSlots(b);
      if (slots.some((d) => val(d) === null)) return false;
      return [b.a, b.b, b.c].filter((x) => x !== null).length >= 2;
    }
    return b.a !== null && b.b !== null;
  }

  /** Repeater: takes a number, sends it out twice (as fast as the line ahead takes them), keeping its tool-made flag. */
  private updateRepeater(b: Building) {
    if (b.out === null && b.a !== null) {
      b.out = b.a; b.om = b.am; b.rep = 2;
      b.a = null; b.am = false;
      b.last = { a: b.out, b: null, c: null, raw: b.out, r: b.out, tick: this.tick };
    }
    if (b.out !== null && this.emitTo(b, b.dir, b.out, b.om)) {
      b.flash = this.tick;
      if (--b.rep <= 0) { b.out = null; b.rep = 0; }
    }
  }

  private updateMachine(b: Building) {
    if (b.type === 'repeater') { this.updateRepeater(b); return; }
    if (b.out === null && this.ready(b)) {
      // the Adder (2 or 3 inputs) may run on any two of its inputs: put the held numbers first
      const held = [b.a, b.b, b.c].filter((x): x is number => x !== null);
      const res = b.type === 'adder'
        ? World.compute('adder', 0, held[0], held[1] ?? null, held[2] ?? null, this.cap)
        : World.compute(b.type, this.modeOf(b), b.a!, b.b, null, this.cap);
      b.blocked = res === null;
      if (res) {
        b.timer += DT;
        if (b.timer >= this.craftTime) {
          const [oa, ob] = World.ordered(b.type, this.modeOf(b), b.a!, ONE_IN.has(b.type) ? null : b.b);
          const op: MachineOp = b.type === 'adder'
            ? { a: held[0], b: held[1] ?? null, c: held[2] ?? null, raw: res.raw, r: res.r, tick: this.tick }
            : { a: oa, b: ob, c: null, raw: res.raw, r: res.r, tick: this.tick };
          b.last = op;
          if (res.clamped) this.events.push({ kind: 'clamp', op, sym: World.symbol(b.type, this.modeOf(b)), neg: res.raw < 0, cap: this.cap });
          b.out = res.r;
          b.a = b.b = b.c = null;
          b.timer = 0;
        }
      }
    } else if (b.out === null) b.blocked = false;
    if (b.out !== null && this.emitTo(b, b.dir, b.out, true)) b.out = null;
  }

  // =============================================================== the CPU hub
  /** Does a number match a corner tier? Only tool-made numbers count. EVEN/ODD go by size, so −4 is even and 0 is even. */
  static matchesTier(t: { target?: number; type?: string }, v: number, made: boolean): boolean {
    if (!made) return false;
    if (t.target !== undefined) return v === t.target;
    if (t.type === 'even') return isEven(v);
    if (t.type === 'odd') return !isEven(v);
    return false;
  }

  /** Would this CPU pin take this number? Goal pins: their own number, once unlocked, tool-made (except S1L1). Corners: their tier. */
  hubWants(tx: number, ty: number, side: Dir, v: number, made: boolean): boolean {
    const pin = this.hubPin(tx, ty, side);
    if (!pin) return false;
    if (pin.kind === 'goal') {
      if (this.allDone) return true;
      return pin.index <= this.reached && v === this.goals[pin.index] && (made || this.rawOk(pin.index));
    }
    const tier = this.upgradeGoal(pin.track);
    return !!tier && World.matchesTier(tier, v, made);
  }

  private hubAccept(tx: number, ty: number, side: Dir, tok: Token): boolean {
    const pin = this.hubPin(tx, ty, side);
    if (!pin) return false;
    if (!this.hubWants(tx, ty, side, tok.v, tok.m)) {
      const kind = pin.kind;
      // "raw": the number would have been right, but it never went through a tool
      const raw = !tok.m && (pin.kind === 'goal' ? (pin.index <= this.reached && tok.v === this.goals[pin.index]) : !!this.upgradeGoal(pin.track) && World.matchesTier(this.upgradeGoal(pin.track)!, tok.v, true));
      if (!this.lastReject || this.tick - this.lastReject.tick > 30 || this.lastReject.v !== tok.v) this.events.push({ kind: 'reject', v: tok.v, pin: kind, raw });
      this.lastReject = { v: tok.v, tick: this.tick, pin: kind, x: tx, y: ty, side };
      if (pin.kind === 'goal') this.pinReject[pin.index] = this.tick;
      return false;
    }
    this.hub.flash = this.tick;
    this.totalDelivered++;
    if (pin.kind === 'goal') {
      this.pinLast[pin.index] = this.tick;
      if (pin.index === 0 && this.wellsHidden && this.zeroWell === null && tok.src !== undefined) this.zeroWell = tok.src;
      return true;
    }
    const tr = pin.track;
    this.upCount[tr]++;
    const tier = UPGRADES.tracks[tr].tiers[this.upTier[tr]];
    if (this.upCount[tr] >= tier.count) {
      this.upTier[tr]++;
      this.upCount[tr] = 0;
      this.refreshUnlocks();
      this.events.push({ kind: 'upgrade', track: tr, tier: this.upTier[tr], reward: tier.reward });
    }
    return true;
  }

  /** Is anything outside the pin pushing into it, with an unbroken chain back to a well? */
  pinConnected(i: number): boolean {
    const p = this.pins[i];
    return this.feeds(p.x + DX[p.side], p.y + DY[p.side], opposite(p.side), { done: new Map(), path: new Set(), loops: 0 });
  }

  /**
   * Does the building at (x,y) push numbers out of side `out`, and does an unbroken chain lead back
   * from it to a source (a well with that side active)? Machines need all their inputs fed.
   * Shared upstream parts are remembered and reused; only a true loop is not a source.
   */
  private feeds(x: number, y: number, out: Dir, st: { done: Map<Building, boolean>; path: Set<Building>; loops: number }): boolean {
    const b = this.get(x, y);
    if (!b || b.type === 'hub' || b.type === 'sink') return false;
    if (b.type === 'well') return b.outs.includes(out);
    if (!this.outputSides(b).includes(out)) return false;
    const known = st.done.get(b);
    if (known !== undefined) return known;
    if (st.path.has(b)) { st.loops++; return false; }
    st.path.add(b);
    const loopsBefore = st.loops;
    const from = (d: Dir) => this.feeds(x + DX[d], y + DY[d], opposite(d), st);
    let ok = false;
    switch (b.type) {
      case 'belt': ok = from(b.inDir); break;
      case 'splitter': case 'factorial': case 'negate': case 'root': case 'mirror': case 'incdec': case 'repeater': ok = from(opposite(b.dir)); break;
      case 'wormout': {
        // fed through its entrance: whatever pushes into the entrance's back
        const e = this.wormEntranceOf(b);
        ok = !!e && this.feeds(e.x - DX[e.dir], e.y - DY[e.dir], e.dir, st);
        break;
      }
      case 'adder': {
        const slots = this.adderSlots(b);
        ok = slots.length >= 2 && slots.every((d) => from(d));
        break;
      }
      case 'multiplier': case 'subtractor': case 'combine': case 'exponent': {
        const a = from(leftOf(b.dir)); const c = from(rightOf(b.dir));
        ok = a && c;
        break;
      }
      default: ok = false;
    }
    st.path.delete(b);
    if (ok || st.loops === loopsBefore) st.done.set(b, ok);
    return ok;
  }

  /**
   * FLOWING RULE. A level's stream is live when ALL of these hold:
   *  1. an unbroken chain of traces/tools leads from a well to its pin,
   *  2. a correct number arrived at the pin within the last FLOW_WINDOW seconds,
   *  3. no wrong number has been refused at that pin since the last correct one.
   */
  isLive(i: number): boolean {
    return this.tick - this.pinLast[i] <= FLOW_WINDOW * TICK_HZ && this.pinLast[i] > this.pinReject[i] && this.pinConnected(i);
  }

  /**
   * The CPU just switched on at Stage 1 Level 1: the well the player traced to the pin becomes the 0-well
   * (it swaps numbers with the stage's real 0-well, so the stage's set of well numbers stays the same).
   */
  revealWells() {
    if (!this.wellsHidden || this.zeroWell === null) return;
    const wells = [...this.buildings].filter((b) => b.type === 'well');
    const chosen = wells.find((b) => b.id === this.zeroWell);
    const zero = wells.find((b) => b.value === 0);
    if (chosen && zero && chosen !== zero) { zero.value = chosen.value; chosen.value = 0; }
    // the "off" 0s already made by the other wells go away: wells hand out their real numbers from now on
    for (const b of this.buildings) {
      if (b.type === 'well') { if (b.out !== null) b.out = b.value; }
      else if (b.token && !b.token.m && b.token.src !== undefined && b.token.src !== this.zeroWell) b.token = null;
    }
  }

  levelState(i: number): 'live' | 'build' | 'broken' | 'locked' {
    if (this.allDone || this.liveNow[i]) return 'live';
    if (i > this.reached) return 'locked';
    return i < this.reached ? 'broken' : 'build';
  }

  private updateProgress() {
    if (this.allDone) return;
    for (let i = 0; i < this.goals.length; i++) {
      const was = this.liveNow[i];
      this.liveNow[i] = this.isLive(i);
      if (was && !this.liveNow[i] && i <= this.reached) this.events.push({ kind: 'broken', level: i + 1 });
      if (!was && this.liveNow[i]) this.events.push({ kind: 'live', level: i + 1 });
      if (!was && this.liveNow[i] && !this.scored[i] && i <= this.reached) {
        this.scored[i] = true;
        this.played = true;
        this.events.push({ kind: 'scored', level: i + 1, score: scoreLevel(this, i) });
        if (this.mode === 'survival' && this.survival) {
          const s = this.survival;
          const spec = waveSpec(s.wave);
          s.points += spec.pointBonus;
          s.clockSec += spec.timeBonus;
          s.goalsCleared++;
          if (i === this.goals.length - 1 && this.liveNow.every(Boolean)) {
            // v1.3.1: final goal of the wave — let the uninterrupted 5 s CPU power-up finish before the draft
            s.deferredDraft = true;
          } else {
            const choices = generateDraftChoices(s, this.seed);
            s.pendingDraft = choices;
            this.events.push({ kind: 'draft', choices, bonusPts: spec.pointBonus, bonusSec: spec.timeBonus });
          }
        }
      }
    }
    if (!this.cornersOn && this.liveNow[0] && this.mode === 'story' && this.stage === 1) {
      this.revealWells();
      this.cornersOn = true;
      this.refreshUnlocks();
      this.events.push({ kind: 'corners' });
    }
    const cur = this.current;
    if (this.mode !== 'survival') {
      const unlockedNow = cur === -1 ? this.goals.length - 1 : cur;
      while (this.reached < unlockedNow) {
        this.reached++;
        this.levelStart[this.reached] = this.tick;
        this.levelPar[this.reached] = parFor(this, this.reached);
        this.events.push({ kind: 'unlock', level: this.reached + 1 });
      }
    }
    if (cur === -1 && !this.stageComplete) {
      if (this.mode === 'survival' && this.survival?.pendingDraft) return;
      this.holdTicks++;
      if (this.holdTicks >= STAGE_HOLD * TICK_HZ) {
        this.stageComplete = true;
        if (this.mode === 'survival' && this.survival) {
          const s = this.survival;
          s.wavesCleared = Math.max(s.wavesCleared, s.wave);
          if (s.deferredDraft) {
            // v1.3.1: power-up finished — now open the final goal's draft; the wave result follows the pick
            s.deferredDraft = false;
            if (s.wave === 6 && !s.endless) s.wave6Won = true;
            const spec = waveSpec(s.wave);
            const choices = generateDraftChoices(s, this.seed);
            s.pendingDraft = choices;
            this.events.push({ kind: 'draft', choices, bonusPts: spec.pointBonus, bonusSec: spec.timeBonus });
          } else if (this.survival.wave === 6 && !this.survival.endless) {
            this.survival.wave6Won = true;
            this.events.push({ kind: 'survivalComplete' });
          } else {
            this.events.push({ kind: 'stage', stage: this.stage });
          }
        } else {
          this.events.push({ kind: 'stage', stage: this.stage });
        }
      }
    } else if (cur !== -1) {
      this.holdTicks = 0;
    }
  }
}
