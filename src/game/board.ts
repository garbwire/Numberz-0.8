/**
 * Boards: where the wells are and which numbers the CPU asks for.
 *
 * STORY MODE (v0.3): every stage has FIXED well numbers and FIXED goals (data/stages.json, from the
 * approved GOALS.md). Only the well POSITIONS come from the game's random seed, so the puzzles are
 * always solvable but the map is different every game.
 *
 * SANDBOX: the player picks the CPU size and how many wells; numbers and goals are random from the seed.
 * 999 mode lets numbers (and goals) go up to 999.
 */
import stagesData from '../data/stages.json';
import { BIG_CAP, EXTREME_CAP, STORY_CAP, clampNum } from './numbers';

export interface StageDef { stage: number; name: string; hub: number; wells: number[]; goals: number[]; hints: string[]; par?: number[] }
export const STAGE_DATA = stagesData as unknown as {
  flowWindowSeconds: number; stageHoldSeconds: number; hubBuffer: number; wellRing: number; wellSpacing: number; areaPerGlitch: number; stages: StageDef[];
};
export const STAGES = STAGE_DATA.stages;
export const LAST_STAGE = STAGES.length;

/** Small, fast, seedable random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Mix the game seed with the stage number so every stage gets its own board. */
export function stageSeed(seed: number, stage: number): number {
  let h = (seed ^ Math.imul(stage + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}
export function newSeed(): number {
  return (Math.floor(Math.random() * 0xffffffff) ^ Date.now()) >>> 0;
}

/** The CPU is square, size n, roughly centered on (0,0). */
export function hubOrigin(size: number): number {
  return -Math.floor(size / 2);
}
/** Chebyshev distance (squares) from (x,y) to the nearest CPU square. */
export function distToHub(x: number, y: number, size: number): number {
  const o = hubOrigin(size);
  const dx = x < o ? o - x : x > o + size - 1 ? x - (o + size - 1) : 0;
  const dy = y < o ? o - y : y > o + size - 1 ? y - (o + size - 1) : 0;
  return Math.max(dx, dy);
}

export interface WellSpot { x: number; y: number; value: number }

/**
 * Scatter the given well numbers around a CPU of size `hub`:
 *  - never closer than HUB BUFFER squares to the CPU (room to build), never further than WELL RING
 *  - at least WELL SPACING squares apart from each other (v0.8: 8, was 4, so every glitch has room to draw its digit)
 * The numbers are shuffled onto the spots, so WHICH number sits WHERE changes with the seed too.
 */
/**
 * v0.8: how far out glitches may sit. At least WELL RING, and wider for crowded boards so every glitch keeps about
 * AREA PER GLITCH squares of floor (room for its drawn digit). Capped so a digit still fits inside the floor.
 */
export function ringFor(hub: number, count: number): number {
  const { hubBuffer, wellRing, areaPerGlitch } = STAGE_DATA;
  const inner = hub + 2 * (hubBuffer - 1);
  const need = Math.ceil((Math.sqrt(count * areaPerGlitch + inner * inner) - hub) / 2);
  return Math.max(wellRing, Math.min(36 - Math.ceil(hub / 2), need));
}

export function placeWells(seed: number, hub: number, values: number[], preset: WellSpot[] = [], avoid?: (x: number, y: number) => boolean): WellSpot[] {
  const r = rng(seed);
  const { hubBuffer } = STAGE_DATA;
  const wellRing = ringFor(hub, values.length + preset.length);
  let spacing = STAGE_DATA.wellSpacing;
  const vals = [...values];
  for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; }
  const out: WellSpot[] = [...preset];
  const span = wellRing + Math.ceil(hub / 2) + 1;
  for (const value of vals) {
    let placed = false;
    for (let tries = 0; tries < 4000 && !placed; tries++) {
      if (tries > 0 && tries % 1000 === 0) spacing = Math.max(3, spacing - 1); // very crowded boards: allow a little closer
      const x = Math.floor(r() * span * 2) - span;
      const y = Math.floor(r() * span * 2) - span;
      const d = distToHub(x, y, hub);
      if (d < hubBuffer || d > wellRing) continue;
      if (avoid?.(x, y)) continue;
      if (!out.every((w) => Math.max(Math.abs(w.x - x), Math.abs(w.y - y)) >= spacing)) continue;
      out.push({ x, y, value });
      placed = true;
    }
  }
  return out;
}

/**
 * Stage 1 (v0.7): the 0-glitch always sits straight above the CPU, inside a rectangle "0" drawn from a trace of 0s.
 * The trace leaves the glitch, loops round it and ends in a short tail pointing down at pin L1 (top middle of the CPU):
 * the player only has to continue that stream down into the pin.
 */
export const ZERO_GLITCH = { x: -1, y: -12 };
/** The 0's trace, in flow order (glitch → stub → round the rectangle → tail pointing down at the CPU). */
export function zeroRing(): [number, number][] {
  const { x: gx, y: gy } = ZERO_GLITCH;
  const rel: [number, number][] = [[0, 1], [0, 2], [-1, 2], [-1, 1], [-1, 0], [-1, -1], [-1, -2], [0, -2], [1, -2], [1, -1], [1, 0], [1, 1], [1, 2], [1, 3]];
  return rel.map(([dx, dy]) => [gx + dx, gy + dy]);
}
/** Room kept free for the 0 drawing and the straight run down to the CPU (no other glitch lands here). */
export function inZeroZone(x: number, y: number): boolean {
  return x >= ZERO_GLITCH.x - 3 && x <= ZERO_GLITCH.x + 3 && y >= ZERO_GLITCH.y - 5 && y <= -2;
}

/** Story-mode glitches for a stage: the stage's fixed numbers at seeded positions (stage 1: the 0 fixed above the CPU). */
export function generateWells(seed: number, stage: number): WellSpot[] {
  const def = STAGES[stage - 1];
  if (stage === 1) {
    const rest = [...def.wells];
    rest.splice(rest.indexOf(0), 1);
    return placeWells(stageSeed(seed, stage), def.hub, rest, [{ ...ZERO_GLITCH, value: 0 }], inZeroZone);
  }
  return placeWells(stageSeed(seed, stage), def.hub, def.wells);
}

// =============================================================== sandbox
export interface SandboxConfig {
  hub: number;            // CPU size 3..8 (4 × (size − 2) goal pins)
  wells: number;          // how many wells (8..40)
  tools: 'all' | 'corners'; // everything unlocked, or earn tools at the corners like story mode
  disabled: string[];     // tool handicaps: tool ids that can't be used at all
  negatives: boolean;     // allow negative goals
  big: boolean;           // "999 mode" (harder): numbers go up to 999 / down to -999 instead of 99 / -99
  extreme?: boolean;      // v1.1 "9999 mode" (EXTREME): numbers go up to 9999 / down to -9999 (wins over `big`)
}
export const DEFAULT_SANDBOX: SandboxConfig = { hub: 4, wells: 20, tools: 'all', disabled: [], negatives: false, big: false, extreme: false };

/** The highest number a sandbox allows (story: no config → 99). */
export function capFor(cfg: Pick<SandboxConfig, 'big' | 'extreme'> | null | undefined): number {
  return cfg?.extreme ? EXTREME_CAP : cfg?.big ? BIG_CAP : STORY_CAP;
}

/**
 * Sandbox wells: random numbers 1–9 (always at least two 1s) at seeded positions.
 * v1.1: with negatives ON, 1 or 2 of the random wells (never the two 1s) are negative, −1 to −9. They use their own
 * random stream, so a sandbox with negatives OFF gets exactly the same wells as before. (Saved sandboxes keep the wells
 * stored in the save.)
 */
export function sandboxWells(seed: number, cfg: SandboxConfig): WellSpot[] {
  const r = rng(stageSeed(seed, 99));
  const vals = [1, 1];
  while (vals.length < cfg.wells) vals.push(1 + Math.floor(r() * 9));
  if (cfg.negatives && vals.length > 2) {
    const rn = rng(stageSeed(seed, 96));
    const count = Math.min(vals.length - 2, 1 + Math.floor(rn() * 2));
    for (let k = 0; k < count; k++) vals[vals.length - 1 - k] = -(1 + Math.floor(rn() * 9));
  }
  return placeWells(stageSeed(seed, 98), cfg.hub, vals);
}

/**
 * Sandbox goals: distinct numbers that need at least one tool from these wells (made with up to two
 * machine layers of + × −, skipping machines switched off as handicaps), easiest first. Negative goals only if the config allows them.
 */
export function sandboxGoals(seed: number, cfg: SandboxConfig, wells: WellSpot[], depthOut?: Map<number, number>): number[] {
  const n = 4 * (cfg.hub - 2);
  const r = rng(stageSeed(seed, 97));
  const raw = new Set(wells.map((w) => w.value));
  // only use the machines this sandbox allows (handicaps); if all three are off, fall back to adding
  const off = new Set(cfg.disabled);
  let useAdd = !off.has('adder'), useMul = !off.has('multiplier'), useSub = !off.has('subtractor');
  if (!useAdd && !useMul && !useSub) useAdd = true;
  const cap = capFor(cfg);
  let layer = new Set(raw);
  const depth: Map<number, number> = new Map();
  for (let k = 1; k <= 2; k++) {
    const next = new Set(layer);
    for (const a of layer) for (const b of layer) {
      const vals: number[] = [];
      if (useAdd) vals.push(clampNum(a + b, cap));
      if (useMul) vals.push(clampNum(a * b, cap));
      if (useSub) { vals.push(clampNum(Math.abs(a - b), cap)); if (cfg.negatives) vals.push(clampNum(a - b, cap)); } // 1.1: |a − b| stops at the cap too (a negative glitch can push it past)
      for (const v of vals) {
        if (!next.has(v)) { next.add(v); depth.set(v, k); }
      }
    }
    layer = next;
  }
  // never the cap itself: anything too big stops there, so it would be too easy
  const pool = [...depth.keys()].filter((v) => !raw.has(v) && Math.abs(v) !== cap);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const pick = pool.slice(0, n);
  pick.sort((a, b) => (depth.get(a)! - depth.get(b)!) || Math.abs(a) - Math.abs(b));
  if (depthOut) for (const v of pick) depthOut.set(v, depth.get(v)!); // v0.8: machine layers each goal needs (score par)
  return pick;
}

// =============================================================== v1.2.3 sandbox presets
/** One-click difficulty presets at the top of the Sandbox setup. They fill in the controls, which stay editable. */
export type SandboxPresetId = 'simple' | 'advanced' | 'extreme' | 'mathonly';
export const SANDBOX_PRESET_LIST: [SandboxPresetId, string][] = [['simple', 'SIMPLE'], ['advanced', 'ADVANCED'], ['extreme', 'EXTREME'], ['mathonly', 'MATH ONLY']];
export const SANDBOX_PRESETS: Record<SandboxPresetId, SandboxConfig> = {
  simple: { hub: 3, wells: 12, tools: 'all', disabled: [], negatives: false, big: false, extreme: false },
  advanced: { hub: 5, wells: 20, tools: 'corners', disabled: [], negatives: true, big: true, extreme: false },
  extreme: { hub: 7, wells: 28, tools: 'corners', disabled: [], negatives: true, big: false, extreme: true },
  // Math Only: no Splitter, Combine, Mirror, Negate, +1 / −1 ('incdec') or Sum ('root')
  mathonly: { hub: 4, wells: 16, tools: 'all', disabled: ['splitter', 'combine', 'mirror', 'negate', 'incdec', 'root'], negatives: true, big: true, extreme: false },
};
/** True when two sandbox setups have the same choices (tool-off lists compared regardless of order). */
export function samePreset(a: SandboxConfig, b: SandboxConfig): boolean {
  const da = [...a.disabled].sort().join(','), db = [...b.disabled].sort().join(',');
  return a.hub === b.hub && a.wells === b.wells && a.tools === b.tools && a.negatives === b.negatives
    && capFor(a) === capFor(b) && da === db;
}
