/**
 * v0.5 story goal check (item 9 of the 0.5 brief): with the new corner tools, every goal and every corner target
 * can still be made from that stage's wells, at the intended pace (tier 1 tools in stage 1, tier 2 in stage 2, …).
 * See tests/goalcheck.ts for how "made" is searched (the game's own math, up to 4 machines, well use limited
 * by the stage's outputs until the Splitter is open).
 */
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/game/board';
import upgrades from '../src/data/upgrades.json';
import { World } from '../src/game/world';
import { TIER_TOOLS, closure, progression } from './goalcheck';

const made = new Map<string, Map<number, { steps: number }>>();
const get = (stage: number, tier: number) => {
  const k = `${stage}:${tier}`;
  if (!made.has(k)) { const st = STAGES[stage - 1]; made.set(k, closure(st.wells, st.stage, new Set(TIER_TOOLS[tier]))); }
  return made.get(k)!;
};

describe('story goals vs the 0.5 tool lineup', () => {
  it('tool tiers: T0 = Adder; T1 adds Multiplier, Splitter, Subtractor, Divider; T2 adds Root, Wormhole (0.9: replaces Merger + Router), Repeater, Combine', () => {
    expect(TIER_TOOLS[1]).toEqual(['adder', 'multiplier', 'splitter', 'subtractor', 'divider']);
    expect(TIER_TOOLS[2].slice(5)).toEqual(['root', 'wormhole', 'repeater', 'combine']);
    expect(TIER_TOOLS[3].slice(9)).toEqual(['mirror', 'incdec', 'negate', 'square', 'cube']);
  });

  it('stage 1 goals need only the Adder (2–3 inputs); stage 2 goals tier-1 tools; stage 3 goals tier-1 tools (negatives: the Subtractor from 16)', () => {
    const need = [0, 1, 1];
    for (const st of STAGES) for (const g of st.goals) {
      if (st.stage === 1 && g === 0) continue; // the raw 0-well
      expect(get(st.stage, need[st.stage - 1]).has(g), `stage ${st.stage} goal ${g}`).toBe(true);
    }
    // negative goals really do need the Subtractor (or Negate, which comes after it)
    for (const g of [-5, -18, -62]) expect(get(3, 0).has(g)).toBe(false);
  });

  it('each corner tier can be reached at the intended pace: tier k targets with tier k−1 tools by stage k', () => {
    upgrades.tracks.forEach((tr) => tr.tiers.forEach((t, k) => {
      const m = get(k + 1, k);
      const ok = [...m.entries()].some(([v]) => World.matchesTier(t, v, true));
      expect(ok, `${tr.name} tier ${k + 1}`).toBe(true);
    }));
  });

  it('playing the corners greedily, every goal of every stage is reachable', () => {
    for (const st of progression()) for (const g of st.goals) expect(g.ok, `stage ${st.stage} goal ${g.goal}`).toBe(true);
  });
});

// GOAL_REPORT=path npx vitest run tests/goals.test.ts  → writes the readable goal-check report (goal-check-v09.txt)
const REPORT: string | undefined = (globalThis as any).process?.env?.GOAL_REPORT;
describe.skipIf(!REPORT)('goal-check report', () => {
  it('writes the report', async () => {
    const fsMod = 'node:fs';
    const { writeFileSync } = await import(/* @vite-ignore */ fsMod);
    const { lowestTier, lowestTierFor } = await import('./goalcheck');
    const lines: string[] = ['Numberz 0.9 goal check (T0 = Add only; T1 = + tier-1 tools; T2 = + tier-2 tools incl. Root; T3 = all). Up to 4 machines, story cap 99.'];
    for (const st of STAGES) {
      lines.push(`STAGE ${st.stage} (intended tools for goals: T${Math.min(st.stage - 1, 1)})`);
      for (const g of st.goals) { const r = lowestTier(st.stage, g); lines.push(`  goal ${g}: ${r ? `T${r.tier} ${r.steps} steps: ${r.how}` : 'UNREACHABLE'}`); }
      upgrades.tracks.forEach((tr) => tr.tiers.forEach((t, k) => { const r = lowestTierFor(st.stage, t); lines.push(`  corner ${tr.name} tier ${k + 1} (${'target' in t ? t.target : t.type}): ${r ? `T${r.tier} ${r.steps} steps: ${r.how}` : 'no'}`); }));
    }
    lines.push('', 'Greedy play (every corner tier unlocked as soon as its number can be made):');
    for (const s of progression()) {
      lines.push(`STAGE ${s.stage}: unlocked ${s.unlocked.map((u) => `${u.corner} ${u.tier} (${u.target} via ${u.how})`).join('; ') || 'nothing new'}`);
      for (const g of s.goals) lines.push(`  goal ${g.goal}: ${g.ok ? `${g.steps} steps: ${g.how}` : 'UNREACHABLE'}`);
    }
    writeFileSync(REPORT, lines.join('\n') + '\n');
  }, 120000);
});
