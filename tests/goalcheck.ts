/**
 * Story goal check (v0.5; v1.1 tool lineup: Exponent and Factorial instead of Square, Cube and Divide). Plays the tool progression the way a player could:
 * start with the Adder (S1L1's raw 0 turns the corners on), and whenever a corner's next target can be made
 * from the stage wells with the tools open so far, unlock that tier (tiers in order, carried between stages).
 * Then every goal is checked against the stage wells and the tools open by the END of that stage.
 *
 * "Made" uses the game's own math (World.compute, story cap 99). An expression is a tree of machines over wells;
 * it may use a well number only as often as the stage allows (wells with that number × outputs per well),
 * unless the Splitter is open (then any number can be copied). Searches up to MAX_STEPS machines.
 */
import { World } from '../src/game/world';
import { STAGES } from '../src/game/board';
import upgrades from '../src/data/upgrades.json';
import type { BType } from '../src/game/types';

export const MAX_STEPS = 4;
interface Way { v: number; steps: number; expr: string; leaves: Map<number, number> }

const merge = (...ms: Map<number, number>[]) => {
  const o = new Map<number, number>();
  for (const m of ms) for (const [k, n] of m) o.set(k, (o.get(k) ?? 0) + n);
  return o;
};
const leafCount = (m: Map<number, number>) => [...m.values()].reduce((a, b) => a + b, 0);

/** The cheapest way to make every value with the given tools from these wells (made = steps ≥ 1). */
export function closure(wells: number[], outputs: number, tools: Set<string>): Map<number, Way> {
  const avail = new Map<number, number>();
  for (const v of wells) avail.set(v, (avail.get(v) ?? 0) + outputs);
  const copy = tools.has('splitter');
  const fits = (m: Map<number, number>) => copy || [...m].every(([k, n]) => n <= (avail.get(k) ?? 0));
  const raw = new Map<number, Way>();
  for (const v of avail.keys()) raw.set(v, { v, steps: 0, expr: String(v), leaves: new Map([[v, 1]]) });
  const made = new Map<number, Way>();
  const better = (w: Way, old?: Way) => !old || w.steps < old.steps || (w.steps === old.steps && leafCount(w.leaves) < leafCount(old.leaves));
  const offer = (w: Way) => { if (w.steps <= MAX_STEPS && fits(w.leaves) && better(w, made.get(w.v))) { made.set(w.v, w); return true; } return false; };
  const all = () => [...raw.values(), ...made.values()];
  const p = (w: Way) => (w.steps > 0 && /[^0-9-]/.test(w.expr) ? `(${w.expr})` : w.expr);
  const two: [BType, number, string][] = [['adder', 0, '+'], ['multiplier', 0, '×'], ['subtractor', 0, '−'], ['combine', 0, '‖'], ['exponent', 0, '^']];
  const one: [BType, number, string][] = [['root', 0, 'root'], ['mirror', 0, 'mirror'], ['incdec', 0, '+1'], ['incdec', 1, '−1'], ['factorial', 0, 'fact'], ['negate', 0, 'neg']];
  for (let round = 0; round < MAX_STEPS; round++) {
    let changed = false;
    const ways = all();
    for (const [t, mode, sym] of one) {
      if (!tools.has(t)) continue;
      for (const a of ways) {
        const r = World.compute(t, mode, a.v, null);
        if (r) changed = offer({ v: r.r, steps: a.steps + 1, expr: `${sym}(${a.expr})`, leaves: a.leaves }) || changed;
      }
    }
    for (const [t, mode, sym] of two) {
      if (!tools.has(t)) continue;
      for (const a of ways) for (const b of ways) {
        const r = World.compute(t, mode, a.v, b.v);
        if (r) changed = offer({ v: r.r, steps: a.steps + b.steps + 1, expr: `${p(a)} ${sym} ${p(b)}`, leaves: merge(a.leaves, b.leaves) }) || changed;
      }
    }
    // the Adder's third input (built in since 0.5): a + b + c where c is a well number
    for (const a of ways) for (const b of ways) for (const c of raw.values()) {
      const r = World.compute('adder', 0, a.v, b.v, c.v);
      if (r) changed = offer({ v: r.r, steps: a.steps + b.steps + 1, expr: `${p(a)} + ${p(b)} + ${c.expr}`, leaves: merge(a.leaves, b.leaves, c.leaves) }) || changed;
    }
    if (!changed) break;
  }
  return made;
}

export interface StageReport {
  stage: number;
  unlocked: { corner: string; tier: number; target: string; reward: string; how: string }[];
  toolsAtEnd: string[];
  goals: { goal: number; ok: boolean; steps: number; how: string; uses: string[] }[];
}

const TOOL_OF_SYM: [RegExp, string][] = [[/ \+ /, 'adder'], [/×/, 'multiplier'], [/ − /, 'subtractor'], [/‖/, 'combine'], [/\^/, 'exponent'], [/fact\(/, 'factorial'], [/root\(/, 'root'], [/mirror/, 'mirror'], [/[+−]1\(/, 'incdec'], [/neg/, 'negate']];

export function progression(): StageReport[] {
  const tools = new Set<string>(['adder']);
  const tier = [0, 0, 0, 0];
  const out: StageReport[] = [];
  for (const st of STAGES) {
    const rep: StageReport = { stage: st.stage, unlocked: [], toolsAtEnd: [], goals: [] };
    for (;;) {
      const made = closure(st.wells, st.stage, tools);
      let moved = false;
      upgrades.tracks.forEach((tr, i) => {
        const t = tr.tiers[tier[i]] as { target?: number; type?: string; unlocks: string[]; reward: string } | undefined;
        if (!t) return;
        const hit = [...made.values()].filter((w) => w.steps > 0 && World.matchesTier(t, w.v, true)).sort((a, b) => a.steps - b.steps)[0];
        if (!hit) return;
        tier[i]++; moved = true;
        t.unlocks.forEach((u) => tools.add(u));
        rep.unlocked.push({ corner: tr.name, tier: tier[i], target: t.type ?? String(t.target), reward: t.reward, how: `${hit.expr} = ${hit.v}` });
      });
      if (!moved) break;
    }
    const made = closure(st.wells, st.stage, tools);
    for (const g of st.goals) {
      if (st.stage === 1 && g === 0) { rep.goals.push({ goal: 0, ok: true, steps: 0, how: 'raw 0-well', uses: [] }); continue; }
      const w = made.get(g);
      rep.goals.push(w ? { goal: g, ok: true, steps: w.steps, how: w.expr, uses: TOOL_OF_SYM.filter(([re]) => re.test(w.expr)).map(([, t]) => t) }
        : { goal: g, ok: false, steps: -1, how: '', uses: [] });
    }
    rep.toolsAtEnd = [...tools];
    out.push(rep);
  }
  return out;
}

/** The same check with only the tools from one list (for "is this goal possible without X?"). */
export function goalStepsWith(stage: number, tools: string[], goal: number): number {
  const st = STAGES[stage - 1];
  return closure(st.wells, st.stage, new Set(tools)).get(goal)?.steps ?? -1;
}

/**
 * Tool groups by corner tier: T0 = the Adder only; T1 = + every tier-1 tool; T2 = + every tier-2 tool; T3 = all.
 * The intended pace (GOALS.md): tier 1 during stage 1, tier 2 during stage 2, tier 3 during stage 3.
 */
export const TIER_TOOLS: string[][] = [['adder']];
for (let k = 0; k < 3; k++) TIER_TOOLS.push([...TIER_TOOLS[k], ...upgrades.tracks.flatMap((tr) => tr.tiers[k].unlocks)]);

/** The lowest tool tier (0–3) that can make `v` from a stage's wells, with the steps and an example, or null. */
export function lowestTier(stage: number, v: number): { tier: number; steps: number; how: string } | null {
  const st = STAGES[stage - 1];
  for (let k = 0; k <= 3; k++) {
    const made = closure(st.wells, st.stage, new Set(TIER_TOOLS[k]));
    const w = [...made.values()].find((x) => x.v === v);
    if (w) return { tier: k, steps: w.steps, how: w.expr };
  }
  return null;
}
/** Same, for a corner tier target (a number, or any even / odd). */
export function lowestTierFor(stage: number, t: { target?: number; type?: string }): { tier: number; steps: number; how: string } | null {
  const st = STAGES[stage - 1];
  for (let k = 0; k <= 3; k++) {
    const made = closure(st.wells, st.stage, new Set(TIER_TOOLS[k]));
    const w = [...made.values()].filter((x) => World.matchesTier(t, x.v, true)).sort((a, b) => a.steps - b.steps)[0];
    if (w) return { tier: k, steps: w.steps, how: `${w.expr} = ${w.v}` };
  }
  return null;
}
