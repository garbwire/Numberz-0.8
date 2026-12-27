/**
 * Survival Mode (v1.3): point-budget economy, roguelike 3-choice draft, guaranteed-solvable
 * goal generator, wave scaling (Waves 1–6 + Endless 7+), countdown clock, and personal bests.
 *
 * Pure logic — no DOM — so unit tests can exercise every rule directly.
 */
import { placeWells, rng, stageSeed, type WellSpot } from './board';
import { BIG_CAP, EXTREME_CAP, STORY_CAP, clampNum } from './numbers';
import * as TM from './toolmath';
import type { ToolId } from './types';

export const SURVIVAL_START_POINTS = 10; // v1.3.1: was 12
export const SURVIVAL_START_CLOCK = 150; // 2:30
export const SURVIVAL_BEST_KEY = 'numberz.survival.best.v1';

/** Base point cost for every tool in Survival Mode. Streams are always free (0 pts). */
export const SURVIVAL_BASE_COST: Record<ToolId, number> = {
  belt: 0,
  adder: 1,
  subtractor: 1,
  multiplier: 2,
  splitter: 2,
  repeater: 2,
  wormhole: 2,
  root: 3,
  incdec: 3,
  negate: 3,
  exponent: 4,
  factorial: 4,
  mirror: 5,
  combine: 5,
};

/** Only 1-pt and 2-pt tools (+ free Streams) are unlocked at the start of a Survival run. */
export const SURVIVAL_STARTER_TOOLS: ToolId[] = [
  'belt', 'adder', 'subtractor', 'multiplier', 'splitter', 'repeater', 'wormhole',
];

/** 3+ pt tools start locked and are unlocked exclusively through the roguelike draft. */
export const SURVIVAL_LOCKED_TOOLS: ToolId[] = [
  'root', 'incdec', 'negate', 'exponent', 'factorial', 'mirror', 'combine',
];

/** Short readable names for draft cards (matches HUD labels). */
export const SURVIVAL_TOOL_NAMES: Record<ToolId, string> = {
  belt: 'Stream',
  adder: 'Add',
  subtractor: 'Subtract',
  multiplier: 'Multiply',
  splitter: 'Splitter',
  repeater: 'Repeater',
  wormhole: 'Wormhole',
  root: 'Sum',
  incdec: '+1 / −1',
  negate: 'Negate',
  exponent: 'Exponent',
  factorial: 'Factorial',
  mirror: 'Mirror',
  combine: 'Combine',
};

export interface WaveSpec {
  wave: number;
  hub: number;       // CPU size 3..8
  goals: number;     // 4 * (hub - 2)
  wells: number;     // glitches on the board
  cap: number;       // 99, 999, or 9999
  negatives: boolean;
  timeBonus: number; // seconds added to clock per goal cleared
  pointBonus: number; // points added to pool per goal cleared
}

/** Exact wave progression for Survival Mode (Waves 1–6 main, Wave 7+ Endless). */
export function waveSpec(wave: number): WaveSpec {
  const w = Math.max(1, Math.floor(wave));
  switch (w) {
    case 1: return { wave: 1, hub: 3, goals: 4, wells: 12, cap: STORY_CAP, negatives: false, timeBonus: 60, pointBonus: 4 };
    case 2: return { wave: 2, hub: 4, goals: 8, wells: 16, cap: STORY_CAP, negatives: false, timeBonus: 55, pointBonus: 4 };
    case 3: return { wave: 3, hub: 5, goals: 12, wells: 20, cap: BIG_CAP, negatives: false, timeBonus: 50, pointBonus: 4 };
    case 4: return { wave: 4, hub: 6, goals: 16, wells: 24, cap: EXTREME_CAP, negatives: false, timeBonus: 48, pointBonus: 4 };
    case 5: return { wave: 5, hub: 7, goals: 20, wells: 28, cap: EXTREME_CAP, negatives: true, timeBonus: 45, pointBonus: 4 };
    case 6: return { wave: 6, hub: 8, goals: 24, wells: 32, cap: EXTREME_CAP, negatives: true, timeBonus: 45, pointBonus: 4 };
    default: {
      // Wave 7+ (Endless): 8x8 CPU, 24 goals, max 9999, negatives ON, shrinking time bonus (floor 15s)
      const timeBonus = Math.max(15, 45 - (w - 6) * 5);
      const pointBonus = 4; // v1.3.1: +4 pts per goal on every wave
      return { wave: w, hub: 8, goals: 24, wells: 32, cap: EXTREME_CAP, negatives: true, timeBonus, pointBonus };
    }
  }
}

export type DraftRarity = 'common' | 'rare' | 'epic';

export type DraftChoice =
  | { id: string; kind: 'free'; rarity: DraftRarity; tool: ToolId; amount: 1 | 2 | 3; title: string; desc: string }
  | { id: string; kind: 'discount'; rarity: DraftRarity; tool: ToolId; amount?: 1 | 2 | 3; fromCost: number; toCost: number; title: string; desc: string;
      /** v1.3 only: old fractional discount cards (1/4, 1/3, 1/2 OFF) saved mid-draft. */ fraction?: number; label?: string }
  | { id: string; kind: 'points'; rarity: DraftRarity; amount: 3 | 5 | 8; title: string; desc: string }
  | { id: string; kind: 'unlock'; rarity: DraftRarity; tool: ToolId; cost: number; title: string; desc: string };

export interface SurvivalState {
  wave: number;
  points: number;
  unlocked: ToolId[];
  discounts: Partial<Record<ToolId, number>>;
  freeUses: Partial<Record<ToolId, number>>;
  clockSec: number;
  goalsCleared: number;
  wavesCleared: number;
  endless: boolean;
  wave6Won: boolean;
  gameOver: boolean;
  pendingDraft: DraftChoice[] | null;
  draftStep: number;
  /** v1.3.1: the final goal of the wave went live; its draft waits until the 5 s CPU power-up hold has finished. */
  deferredDraft?: boolean;
}

export function createSurvivalState(): SurvivalState {
  return {
    wave: 1,
    points: SURVIVAL_START_POINTS,
    unlocked: [...SURVIVAL_STARTER_TOOLS],
    discounts: {},
    freeUses: {},
    clockSec: SURVIVAL_START_CLOCK,
    goalsCleared: 0,
    wavesCleared: 0,
    endless: false,
    wave6Won: false,
    gameOver: false,
    pendingDraft: null,
    draftStep: 0,
  };
}

/**
 * Current point cost of a tool (respecting any active discount, minimum 1 for non-belt tools).
 * discounts[tool] is the discounted whole-point cost. v1.3 saves could only hold whole costs too, but a stray
 * old fractional value (0 < v < 1, an old "fraction off") is read as that fraction off the base cost.
 */
export function toolCost(s: SurvivalState, tool: ToolId): number {
  if (tool === 'belt') return 0;
  const disc = s.discounts[tool];
  if (typeof disc === 'number' && Number.isFinite(disc)) {
    if (disc >= 1) return Math.max(1, Math.floor(disc));
    if (disc > 0) return discountCost(SURVIVAL_BASE_COST[tool] ?? 1, disc);
  }
  return SURVIVAL_BASE_COST[tool] ?? 1;
}

/** Current unspent free charges for a tool. */
export function freeCount(s: SurvivalState, tool: ToolId): number {
  if (tool === 'belt') return 0;
  return Math.max(0, Math.floor(s.freeUses[tool] ?? 0));
}

/** Old v1.3 fractional discount (1/4, 1/3, or 1/2 off) floored with minimum 1 pt. Kept for loading old saves. */
export function discountCost(cost: number, fraction: number): number {
  return Math.max(1, Math.floor(cost * (1 - fraction)));
}

/** Flat whole-point discount of a rarity (v1.3.1): Common −1, Rare −2, Epic −3. */
export function discountAmount(rarity: DraftRarity): 1 | 2 | 3 {
  return rarity === 'common' ? 1 : rarity === 'rare' ? 2 : 3;
}

/** Format countdown clock as M:SS (e.g. 2:30, 0:09). */
export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

/** Glitches for a Survival wave (at least two 1s; when negatives are ON, 1–2 negative glitches). */
export function survivalWells(seed: number, wave: number): WellSpot[] {
  const spec = waveSpec(wave);
  const r = rng(stageSeed(seed, 200 + wave * 3));
  const vals = [1, 1];
  while (vals.length < spec.wells) vals.push(1 + Math.floor(r() * 9));
  if (spec.negatives && vals.length > 2) {
    const rn = rng(stageSeed(seed, 201 + wave * 3));
    const count = Math.min(vals.length - 2, 1 + Math.floor(rn() * 2));
    for (let k = 0; k < count; k++) vals[vals.length - 1 - k] = -(1 + Math.floor(rn() * 9));
  }
  return placeWells(stageSeed(seed, 202 + wave * 3), spec.hub, vals);
}

/** Pick a rarity: 55% common, 30% rare, 15% epic. */
function pickRarity(r: () => number): DraftRarity {
  const x = r();
  if (x < 0.55) return 'common';
  if (x < 0.85) return 'rare';
  return 'epic';
}

/**
 * Generate 3 distinct random draft choices drawn from:
 *  - Free tool uses (x1 common, x2 rare, x3 epic) for an unlocked non-belt tool
 *  - Discount (−1 pt common on tools costing >= 2, −2 pts rare on >= 3, −3 pts epic on >= 4) for one unlocked tool
 *  - Points (+3 common, +5 rare, +8 epic)
 *  - New Tool (unlock one locked 3+ pt tool, while locked tools remain)
 */
export function generateDraftChoices(s: SurvivalState, seed: number): DraftChoice[] {
  const r = rng(stageSeed(seed, 500 + s.draftStep * 17 + s.wave * 7));
  const unlockedMachines = s.unlocked.filter((t) => t !== 'belt');
  const discountable = unlockedMachines.filter((t) => toolCost(s, t) >= 2);
  const locked = SURVIVAL_LOCKED_TOOLS.filter((t) => !s.unlocked.includes(t));

  const out: DraftChoice[] = [];
  const usedKeys = new Set<string>();
  const usedTools = new Set<ToolId>();
  let hasPoints = false;

  const makeChoice = (kind: 'free' | 'discount' | 'points' | 'unlock'): DraftChoice | null => {
    if (kind === 'free') {
      const pool = unlockedMachines.filter((t) => !usedTools.has(t));
      if (!pool.length) return null;
      const tool = pool[Math.floor(r() * pool.length)];
      const rarity = pickRarity(r);
      const amount: 1 | 2 | 3 = rarity === 'common' ? 1 : rarity === 'rare' ? 2 : 3;
      const name = SURVIVAL_TOOL_NAMES[tool];
      return {
        id: `free:${tool}:${amount}`,
        kind: 'free',
        rarity,
        tool,
        amount,
        title: `+${amount} FREE ${name.toUpperCase()}`,
        desc: `Next ${amount === 1 ? name + ' placement costs' : amount + ' ' + name + ' placements cost'} 0 pts.`,
      };
    }
    if (kind === 'discount') {
      // v1.3.1: flat whole-point discounts on one specific unlocked tool; a −N pt card needs a tool costing >= N+1 pts
      const rarity = pickRarity(r);
      const amount = discountAmount(rarity);
      const pool = discountable.filter((t) => !usedTools.has(t) && toolCost(s, t) >= amount + 1);
      if (!pool.length) return null;
      const tool = pool[Math.floor(r() * pool.length)];
      const fromCost = toolCost(s, tool);
      const toCost = Math.max(1, fromCost - amount);
      if (toCost >= fromCost) return null;
      const name = SURVIVAL_TOOL_NAMES[tool];
      return {
        id: `discount:${tool}:${toCost}`,
        kind: 'discount',
        rarity,
        tool,
        amount,
        fromCost,
        toCost,
        title: `−${amount} PT${amount === 1 ? '' : 'S'} ${name.toUpperCase()}`,
        desc: `Permanent discount: ${fromCost} → ${toCost} pt${toCost === 1 ? '' : 's'}.`,
      };
    }
    if (kind === 'points') {
      if (hasPoints) return null;
      const rarity = pickRarity(r);
      const amount: 3 | 5 | 8 = rarity === 'common' ? 3 : rarity === 'rare' ? 5 : 8;
      return {
        id: `points:${amount}`,
        kind: 'points',
        rarity,
        amount,
        title: `+${amount} POINTS`,
        desc: `Add ${amount} pts to your build pool.`,
      };
    }
    // kind === 'unlock'
    const pool = locked.filter((t) => !usedTools.has(t));
    if (!pool.length) return null;
    const tool = pool[Math.floor(r() * pool.length)];
    const cost = SURVIVAL_BASE_COST[tool];
    const rarity: DraftRarity = cost >= 5 ? 'epic' : cost >= 4 ? 'rare' : 'common';
    const name = SURVIVAL_TOOL_NAMES[tool];
    return {
      id: `unlock:${tool}`,
      kind: 'unlock',
      rarity,
      tool,
      cost,
      title: `UNLOCK ${name.toUpperCase()}`,
      desc: `New tool (${cost} pts) added to your toolbar.`,
    };
  };

  // Weighted category pool (unlock only while locked tools remain; discount only while discountable tools remain)
  const kinds: ('free' | 'discount' | 'points' | 'unlock')[] = ['free', 'points'];
  if (discountable.length > 0) kinds.push('discount');
  if (locked.length > 0) kinds.push('unlock');

  for (let tries = 0; tries < 60 && out.length < 3; tries++) {
    const kind = kinds[Math.floor(r() * kinds.length)];
    const c = makeChoice(kind);
    if (!c || usedKeys.has(c.id)) continue;
    usedKeys.add(c.id);
    if (c.kind === 'points') hasPoints = true;
    else usedTools.add(c.tool);
    out.push(c);
  }

  // Deterministic backfill if random draws collided (e.g. very small pools)
  for (const fallbackKind of ['free', 'discount', 'unlock', 'points'] as const) {
    if (out.length >= 3) break;
    const c = makeChoice(fallbackKind);
    if (c && !usedKeys.has(c.id)) {
      usedKeys.add(c.id);
      if (c.kind === 'points') hasPoints = true;
      else usedTools.add(c.tool);
      out.push(c);
    }
  }
  // If still < 3 (e.g. somehow all tools used), allow distinct point tiers
  for (const [amount, rarity] of [[3, 'common'], [5, 'rare'], [8, 'epic']] as const) {
    if (out.length >= 3) break;
    const id = `points:${amount}`;
    if (usedKeys.has(id)) continue;
    usedKeys.add(id);
    out.push({ id, kind: 'points', rarity, amount, title: `+${amount} POINTS`, desc: `Add ${amount} pts to your build pool.` });
  }

  return out.slice(0, 3);
}

/** Apply a chosen draft card to the Survival state. */
export function applyDraftChoice(s: SurvivalState, choice: DraftChoice): void {
  if (choice.kind === 'free') {
    s.freeUses[choice.tool] = freeCount(s, choice.tool) + choice.amount;
  } else if (choice.kind === 'discount') {
    const cur = toolCost(s, choice.tool);
    let to = choice.toCost;
    if (typeof to !== 'number' || !Number.isFinite(to)) {
      // old v1.3 fractional card: turn the fraction into a flat whole-point price
      to = typeof choice.fraction === 'number' ? discountCost(cur, choice.fraction) : cur - (choice.amount ?? 1);
    }
    s.discounts[choice.tool] = Math.max(1, Math.min(cur, Math.floor(to)));
  } else if (choice.kind === 'points') {
    s.points += choice.amount;
  } else if (choice.kind === 'unlock') {
    if (!s.unlocked.includes(choice.tool)) s.unlocked.push(choice.tool);
  }
  s.pendingDraft = null;
  s.draftStep++;
}

// =============================================================== guaranteed-solvable goal generator

const UNARY_TOOLS: ToolId[] = ['root', 'mirror', 'incdec', 'negate', 'factorial'];
const BINARY_TOOLS: ToolId[] = ['adder', 'subtractor', 'multiplier', 'combine', 'exponent'];

function applyUnary(tool: ToolId, a: number, cap: number): number[] {
  switch (tool) {
    case 'root': return [clampNum(TM.digitalRoot(a), cap)];
    case 'mirror': return [clampNum(TM.mirror(a), cap)];
    case 'incdec': return [clampNum(a + 1, cap), clampNum(a - 1, cap)];
    case 'negate': return [clampNum(-a, cap)];
    case 'factorial': { const v = TM.factorial(a); return v === null ? [] : [clampNum(v, cap)]; }
    default: return [];
  }
}

function applyBinary(tool: ToolId, a: number, b: number, cap: number): number[] {
  switch (tool) {
    case 'adder': return [clampNum(a + b, cap)];
    case 'subtractor': return [clampNum(a - b, cap)];
    case 'multiplier': return [clampNum(a * b, cap)];
    case 'combine': return [clampNum(TM.combine(a, b), cap)];
    case 'exponent': { const v = TM.power(a, b); return v === null ? [] : [clampNum(v, cap)]; }
    default: return [];
  }
}

/**
 * Generate ONE next goal guaranteed solvable from:
 *  - the board's glitches (`wells`),
 *  - the player's currently unlocked tools (`s.unlocked`),
 *  - the player's remaining unspent points (`s.points`) and free charges (`s.freeUses`).
 *
 * Uses up to 2 machine layers (depth 1: 1 machine; depth 2: 1 machine feeding a 2nd machine with a raw glitch or unary).
 * Never picks a raw glitch value, never picks ±cap, never repeats a goal in `usedGoals`, and respects wave negatives/cap.
 */
export function generateSurvivalGoal(
  s: SurvivalState,
  wells: WellSpot[],
  usedGoals: Set<number>,
  seed: number,
): number {
  const spec = waveSpec(s.wave);
  const cap = spec.cap;
  const neg = spec.negatives;
  const r = rng(stageSeed(seed, 900 + s.wave * 31 + usedGoals.size * 13 + s.draftStep * 5));

  const rawSet = new Set(wells.map((w) => w.value));
  const rawList = [...rawSet];
  const unlockedUnary = UNARY_TOOLS.filter((t) => s.unlocked.includes(t));
  const unlockedBinary = BINARY_TOOLS.filter((t) => s.unlocked.includes(t));

  const c1 = (t: ToolId) => (freeCount(s, t) > 0 ? 0 : toolCost(s, t));
  const extraCost = (t2: ToolId, t1: ToolId) => {
    if (t2 !== t1) return c1(t2);
    const f = freeCount(s, t2);
    if (f >= 2) return 0;
    return toolCost(s, t2);
  };

  const valid = (v: number) =>
    Number.isFinite(v) && Math.abs(v) !== cap && (neg || v >= 0) && !rawSet.has(v) && !usedGoals.has(v);

  // Layer 1: single machine within budget
  const l1 = new Map<number, { cost: number; tool: ToolId }>();
  for (const t of unlockedUnary) {
    const cost = c1(t);
    if (cost > s.points) continue;
    for (const a of rawList) {
      for (const v of applyUnary(t, a, cap)) {
        if (!rawSet.has(v) && Math.abs(v) !== cap) {
          const prev = l1.get(v);
          if (!prev || cost < prev.cost) l1.set(v, { cost, tool: t });
        }
      }
    }
  }
  for (const t of unlockedBinary) {
    const cost = c1(t);
    if (cost > s.points) continue;
    for (const a of rawList) {
      for (const b of rawList) {
        for (const v of applyBinary(t, a, b, cap)) {
          if (!rawSet.has(v) && Math.abs(v) !== cap) {
            const prev = l1.get(v);
            if (!prev || cost < prev.cost) l1.set(v, { cost, tool: t });
          }
        }
      }
    }
  }

  // Layer 2: second machine using one Layer-1 output (+ a raw glitch for binary) within remaining budget
  const l2 = new Set<number>();
  const l1Entries = [...l1.entries()];
  // Shuffle sample if Layer 1 is large so we get diverse Layer 2 numbers fast
  if (l1Entries.length > 48) {
    for (let i = l1Entries.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [l1Entries[i], l1Entries[j]] = [l1Entries[j], l1Entries[i]];
    }
    l1Entries.length = 48;
  }
  for (const [v1, info] of l1Entries) {
    for (const t2 of unlockedUnary) {
      if (info.cost + extraCost(t2, info.tool) > s.points) continue;
      for (const v of applyUnary(t2, v1, cap)) if (valid(v) && !l1.has(v)) l2.add(v);
    }
    for (const t2 of unlockedBinary) {
      if (info.cost + extraCost(t2, info.tool) > s.points) continue;
      for (const b of rawList) {
        for (const v of applyBinary(t2, v1, b, cap)) if (valid(v) && !l1.has(v)) l2.add(v);
        if (t2 === 'subtractor' || t2 === 'combine' || t2 === 'exponent') {
          for (const v of applyBinary(t2, b, v1, cap)) if (valid(v) && !l1.has(v)) l2.add(v);
        }
      }
    }
  }

  const candsL1 = [...l1.keys()].filter(valid);
  const candsL2 = [...l2];

  const pickFrom = (arr: number[]): number => arr[Math.floor(r() * arr.length)];

  // On Wave 3+ (cap >= 999), prefer bigger numbers (> 99) when available; on Wave 5+ (negatives), mix in negatives ~35%
  const wantNeg = neg && r() < 0.35;
  const wantBig = cap >= BIG_CAP && r() < 0.6;
  const filterPref = (arr: number[]) => {
    let f = arr;
    if (wantNeg) { const nf = f.filter((v) => v < 0); if (nf.length) f = nf; }
    if (wantBig) { const bf = f.filter((v) => Math.abs(v) > 99); if (bf.length) f = bf; }
    return f;
  };

  // Early goals in Wave 1 prefer Layer 1 for a friendly ramp; later goals / waves mix Layer 2
  const preferL2 = s.wave >= 2 || usedGoals.size >= 2;
  if (preferL2 && candsL2.length) return pickFrom(filterPref(candsL2));
  if (candsL1.length) return pickFrom(filterPref(candsL1));
  if (candsL2.length) return pickFrom(filterPref(candsL2));

  // Safe fallback if points are 0 and no free charges exist: 1-step Add/Subtract from raw glitches
  for (const a of rawList) {
    for (const b of rawList) {
      const v = clampNum(a + b, cap);
      if (valid(v)) return v;
    }
  }
  // Ultimate fallback: any unused positive integer within cap
  for (let v = 2; v < cap; v++) if (!usedGoals.has(v)) return v;
  return 2;
}

// =============================================================== personal bests (localStorage)

export interface SurvivalBest {
  bestWave: number;   // highest wave cleared (0..N)
  bestGoals: number;  // most goals cleared in a single run
  beatMain: boolean;  // true if Wave 6 was beaten at least once
}

export function loadSurvivalBest(): SurvivalBest {
  try {
    const raw = localStorage.getItem(SURVIVAL_BEST_KEY);
    if (!raw) return { bestWave: 0, bestGoals: 0, beatMain: false };
    const d = JSON.parse(raw);
    return {
      bestWave: Math.max(0, Number(d?.bestWave) || 0),
      bestGoals: Math.max(0, Number(d?.bestGoals) || 0),
      beatMain: d?.beatMain === true,
    };
  } catch {
    return { bestWave: 0, bestGoals: 0, beatMain: false };
  }
}

export function recordSurvivalBest(wavesCleared: number, goalsCleared: number, beatMain: boolean): { best: SurvivalBest; isNewBest: boolean } {
  const cur = loadSurvivalBest();
  const isNewBest = wavesCleared > cur.bestWave || goalsCleared > cur.bestGoals || (beatMain && !cur.beatMain);
  const next: SurvivalBest = {
    bestWave: Math.max(cur.bestWave, wavesCleared),
    bestGoals: Math.max(cur.bestGoals, goalsCleared),
    beatMain: cur.beatMain || beatMain,
  };
  try { localStorage.setItem(SURVIVAL_BEST_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return { best: next, isNewBest };
}
