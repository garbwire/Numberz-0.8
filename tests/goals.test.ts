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

describe('story goals vs the 1.1 tool lineup', () => {
  it('tool tiers: T0 = Adder; T1 adds Multiplier, Splitter, Subtractor, Factorial (1.1: replaces Divide); T2 adds Sum, Wormhole, Repeater, Combine; T3 Exponent (1.1: replaces Square + Cube)', () => {
    expect(TIER_TOOLS[1]).toEqual(['adder', 'multiplier', 'splitter', 'subtractor', 'factorial']);
    expect(TIER_TOOLS[2].slice(5)).toEqual(['root', 'wormhole', 'repeater', 'combine']);
    expect(TIER_TOOLS[3].slice(9)).toEqual(['mirror', 'incdec', 'negate', 'exponent']);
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

// GOAL_REPORT=path npx vitest run tests/goals.test.ts  → writes the readable goal-check report (goal-check-v11.txt)
const REPORT: string | undefined = (globalThis as any).process?.env?.GOAL_REPORT;
describe.skipIf(!REPORT)('goal-check report', () => {
  it('writes the report', async () => {
    const fsMod = 'node:fs';
    const { writeFileSync } = await import(/* @vite-ignore */ fsMod);
    const { lowestTier, lowestTierFor } = await import('./goalcheck');
    const lines: string[] = ['Numberz 1.1 goal check (T0 = Add only; T1 = + tier-1 tools; T2 = + tier-2 tools incl. Sum; T3 = all). Up to 4 machines, story cap 99.'];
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
    // 1.1: sandbox goals, checked against the game's own math (World.compute with the board's cap), up to two machine
    // layers of + × − like the generator promises, for many seeds and every mode (incl. negatives ON = negative glitches)
    lines.push('', 'Sandbox goal check (1.1): every goal of a NEW sandbox made from its glitches with up to 2 layers of + × − (handicaps respected), game math, board cap.');
    const { DEFAULT_SANDBOX, capFor } = await import('../src/game/board');
    const modes: [string, Record<string, unknown>][] = [['99', {}], ['99 negatives', { negatives: true }], ['999', { big: true }], ['999 negatives', { big: true, negatives: true }],
      ['9999', { extreme: true }], ['9999 negatives', { extreme: true, negatives: true }], ['99 negatives, no Multiply', { negatives: true, disabled: ['multiplier'] }],
      ['9999 negatives, no Add', { extreme: true, negatives: true, disabled: ['adder'] }]];
    for (const [name, extra] of modes) {
      let boards = 0, goals = 0, bad = 0, negWells = 0, maxGoal = 0;
      for (let k = 0; k < 60; k++) {
        const seed = 7919 * (k + 1);
        const cfg = { ...DEFAULT_SANDBOX, hub: 3 + (k % 6), wells: 8 + (k % 33), ...extra } as typeof DEFAULT_SANDBOX;
        const w = new World(seed); w.setupSandbox(cfg);
        const wells = [...w.buildings].filter((b) => b.type === 'well').map((b) => b.value);
        negWells += wells.filter((v) => v < 0).length;
        let layer = new Set(wells); const made = new Set<number>();
        for (let d = 0; d < 2; d++) {
          const next = new Set(layer);
          for (const x of layer) for (const y of layer) for (const t of ['adder', 'multiplier', 'subtractor'] as const) {
            if (cfg.disabled.includes(t)) continue;
            const r = World.compute(t, 0, x, y, null, capFor(cfg)); if (r) { next.add(r.r); made.add(r.r); }
          }
          layer = next;
        }
        boards++;
        for (const g of w.goals) { goals++; maxGoal = Math.max(maxGoal, Math.abs(g)); if (!made.has(g)) { bad++; lines.push(`  UNREACHABLE: ${name} seed ${seed} goal ${g}`); } }
      }
      lines.push(`  ${name}: ${boards} boards, ${goals} goals, ${bad} unreachable, ${negWells} negative glitches in total, biggest |goal| ${maxGoal}`);
    }
    writeFileSync(REPORT, lines.join('\n') + '\n');
  }, 120000);
});
