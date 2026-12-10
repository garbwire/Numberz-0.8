/**
 * Scoring (v0.8). Every story level and every sandbox goal is scored the first time its stream goes LIVE:
 *
 *   TIME   game seconds from the moment the level opened (the earlier levels were all live) until its stream went live.
 *          Paused time doesn't count.
 *   PARTS  how many traces and machines feed that pin: everything upstream of it, back to the glitches. Traces the
 *          game drew for you (the glitch digits, the Stage 1 "0") don't count; anything you added does.
 *   AREA   the footprint of those parts: width × height of the smallest rectangle around them.
 *
 * Each has a PAR worked out from the board when the level opens (see parFor). Stars:
 *   ★☆☆ the stream is live (always at least one star)
 *   ★★☆ at or under par on any two of the three
 *   ★★★ at or under par on all three
 * Personal bests (best time, fewest parts, smallest area and most stars, each kept on its own) are saved in this
 * browser (localStorage `numberz.scores.v1`), per story level, and per sandbox board + goal.
 */
import { DX, DY, leftOf, opposite, rightOf, type Dir } from './dirs';
import type { Building } from './types';
import type { World } from './world';
import { TICK_HZ } from './world';

export interface Par { time: number; parts: number; area: number }
export interface LevelScore { level: number; goal: number; time: number; parts: number; area: number; par: Par; stars: number }
export interface Best { time: number; parts: number; area: number; stars: number }
export interface BestResult { best: Best; isNew: { time: boolean; parts: boolean; area: boolean; stars: boolean }; first: boolean }

export const SCORES_KEY = 'numberz.scores.v1';

/** The input sides a building pulls numbers from. */
function inputSides(w: World, b: Building): Dir[] {
  switch (b.type) {
    case 'belt': return [b.inDir];
    case 'wormout': return []; // fed through its entrance (see chainOf)
    case 'adder': return w.adderSlots(b);
    case 'multiplier': case 'subtractor': case 'combine': case 'exponent': return [leftOf(b.dir), rightOf(b.dir)];
    case 'hub': case 'well': case 'sink': return [];
    default: return [opposite(b.dir)]; // splitter, wormhole entrance, converters, repeater
  }
}

/** Everything upstream of goal pin `i` (traces and machines, not glitches), following what really feeds what. */
export function chainOf(w: World, i: number): Building[] {
  const p = w.pins[i];
  const seen = new Set<Building>();
  const stack: [number, number, Dir][] = [[p.x + DX[p.side], p.y + DY[p.side], opposite(p.side)]];
  while (stack.length) {
    const [x, y, out] = stack.pop()!;
    const b = w.get(x, y);
    if (!b || b.type === 'hub' || b.type === 'well' || b.type === 'sink' || seen.has(b)) continue;
    if (!w.outputSides(b).includes(out)) continue;
    seen.add(b);
    if (b.type === 'wormout') {
      // v0.9: a wormhole exit is fed by its entrance: both ends count as parts, then carry on from the entrance's back
      const e = w.wormEntranceOf(b);
      if (e && !seen.has(e)) { seen.add(e); stack.push([e.x - DX[e.dir], e.y - DY[e.dir], e.dir]); }
      continue;
    }
    for (const d of inputSides(w, b)) stack.push([x + DX[d], y + DY[d], opposite(d)]);
  }
  return [...seen];
}

/** Width × height of the smallest rectangle around these parts (0 if none). */
export function footprint(parts: Building[]): number {
  if (!parts.length) return 0;
  const xs = parts.map((b) => b.x), ys = parts.map((b) => b.y);
  return (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
}

/**
 * Par for level `i`, from the board as it is when the level opens:
 *   m       = machines a tidy solution needs (story: from the goal check; sandbox: 1 or 2 from how the goal was made)
 *   streams = m + 1 glitch streams (1 for the raw 0)
 *   D       = the summed walking distance from the pin to the `streams` nearest glitches
 *   PARTS par = ceil(1.25 × (m + D + 2 × streams)) + 2
 *   AREA  par = ceil(1.2 × the rectangle around the pin and those glitches) + 4
 *   TIME  par = 30 s + 3 s per part of par
 */
export function parFor(w: World, i: number): Par {
  const p = w.pins[i];
  const px = p.x + DX[p.side], py = p.y + DY[p.side];
  const m = Math.max(0, w.goalMachines[i] ?? 1);
  const streams = Math.max(1, m + 1);
  const gl = [...w.buildings].filter((b) => b.type === 'well' && !w.glitchHidden(b))
    .map((b) => ({ b, d: Math.abs(b.x - px) + Math.abs(b.y - py) - 1 }))
    .sort((a, c) => a.d - c.d).slice(0, streams);
  const D = gl.reduce((a, g) => a + g.d, 0);
  const parts = Math.ceil(1.25 * (m + D + 2 * streams)) + 2;
  const xs = [px, ...gl.map((g) => g.b.x)], ys = [py, ...gl.map((g) => g.b.y)];
  const box = (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
  return { time: 30 + 3 * parts, parts, area: Math.ceil(1.2 * box) + 4 };
}

/** 1 star for a live stream, 2 if at or under par on two of time / parts / area, 3 if on all three. */
export function starsFor(s: { time: number; parts: number; area: number }, par: Par): number {
  const c = (s.time <= par.time ? 1 : 0) + (s.parts <= par.parts ? 1 : 0) + (s.area <= par.area ? 1 : 0);
  return c === 3 ? 3 : c === 2 ? 2 : 1;
}

/** Score level `i` right now (its stream just went live). */
export function scoreLevel(w: World, i: number): LevelScore {
  const parts = chainOf(w, i).filter((b) => !b.auto);
  const time = Math.max(0, Math.round(((w.tick - (w.levelStart[i] ?? 0)) / TICK_HZ) * 10) / 10);
  const par = w.levelPar[i] ?? parFor(w, i);
  const s = { level: i + 1, goal: w.goals[i], time, parts: parts.length, area: footprint(parts), par, stars: 1 };
  s.stars = starsFor(s, par);
  return s;
}

/** Where a level's personal best is kept. */
export function bestKey(w: World, i: number): string {
  if (w.mode === 'sandbox' && w.sandbox) return `sb:${w.seed}:${w.sandbox.hub}:${w.sandbox.extreme ? 2 : w.sandbox.big ? 1 : 0}:${w.sandbox.negatives ? 1 : 0}:${w.sandbox.wells}:${i + 1}`;
  return `story:${w.stage}:${i + 1}`;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export function loadBests(s: Store | null = store()): Record<string, Best> {
  try {
    const d = JSON.parse(s?.getItem(SCORES_KEY) ?? '{}');
    return d && typeof d === 'object' ? d : {};
  } catch { return {}; }
}

/** Keep the better of each measure; returns the bests after this run and which ones it improved. */
export function recordBest(key: string, sc: LevelScore, s: Store | null = store()): BestResult {
  const all = loadBests(s);
  const old = all[key];
  const ok = (b: unknown): b is Best => !!b && typeof b === 'object' && ['time', 'parts', 'area', 'stars'].every((k) => Number.isFinite((b as Record<string, number>)[k]));
  const prev = ok(old) ? old : null;
  const best: Best = prev
    ? { time: Math.min(prev.time, sc.time), parts: Math.min(prev.parts, sc.parts), area: Math.min(prev.area, sc.area), stars: Math.max(prev.stars, sc.stars) }
    : { time: sc.time, parts: sc.parts, area: sc.area, stars: sc.stars };
  const isNew = prev
    ? { time: sc.time < prev.time, parts: sc.parts < prev.parts, area: sc.area < prev.area, stars: sc.stars > prev.stars }
    : { time: true, parts: true, area: true, stars: true };
  all[key] = best;
  try { s?.setItem(SCORES_KEY, JSON.stringify(all)); } catch { /* full or blocked: the card still shows this run */ }
  return { best, isNew, first: !prev };
}

/** "1:05"-style time. */
export function fmtTime(sec: number): string {
  const t = Math.round(sec);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
