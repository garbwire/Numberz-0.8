import { describe, expect, it } from 'vitest';
import { DEFAULT_SANDBOX, distToHub, generateWells, sandboxGoals, sandboxWells, STAGE_DATA, STAGES } from '../src/game/board';
import { World } from '../src/game/world';
import { fresh, line, put, run } from './helpers';

describe('story stages (approved GOALS.md)', () => {
  it('fixed goals and well sets per stage, exactly as approved', () => {
    expect(STAGES.map((s) => s.hub)).toEqual([3, 4, 5]);
    expect(STAGES[0].wells).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 8]);
    expect(STAGES[0].goals).toEqual([0, 3, 8, 15]);
    expect(STAGES[1].wells).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 7, 8, 9, 9]);
    expect(STAGES[1].goals).toEqual([14, 24, 35, 3, 48, 63, 90, 99]);
    expect(STAGES[2].wells).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7, 8, 8, 9, 9, 9, 9]);
    expect(STAGES[2].goals).toEqual([21, 36, 44, -5, 56, 0, 67, -18, 77, 85, -62, 98]);
    for (const s of STAGES) {
      expect(s.goals.length).toBe(4 * (s.hub - 2)); // one goal pin per level
    }
    expect(STAGES[0].hints.length).toBe(4); // Stage 1 keeps its four start hints
    expect(STAGES[1].hints).toEqual([]); // 1.0: Stage 2 and 3 goal hints removed
    expect(STAGES[2].hints).toEqual([]);
  });

  it('well POSITIONS change with the seed; the numbers never do', () => {
    expect(generateWells(123, 1)).toEqual(generateWells(123, 1));
    expect(generateWells(123, 1)).not.toEqual(generateWells(124, 1));
    for (const st of [1, 2, 3]) {
      const a = generateWells(5, st).map((w) => w.value).sort((x, y) => x - y);
      const b = generateWells(999, st).map((w) => w.value).sort((x, y) => x - y);
      expect(a).toEqual([...STAGES[st - 1].wells].sort((x, y) => x - y));
      expect(b).toEqual(a);
    }
  });

  it('over 300 seeds × 3 stages: every well placed, outside the hub buffer, inside the ring, spaced out', () => {
    for (let seed = 1; seed <= 300; seed++) {
      for (let st = 1; st <= 3; st++) {
        const def = STAGES[st - 1];
        const wells = generateWells(seed * 7919, st);
        expect(wells.length).toBe(def.wells.length);
        for (const w of wells) {
          const d = distToHub(w.x, w.y, def.hub);
          expect(d).toBeGreaterThanOrEqual(STAGE_DATA.hubBuffer);
          expect(d).toBeLessThanOrEqual(STAGE_DATA.wellRing);
        }
        for (const a of wells) for (const b of wells) {
          if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(STAGE_DATA.wellSpacing);
        }
      }
    }
  });

  it('a World uses the stage data: CPU size, goals, wells', () => {
    for (const st of [1, 2, 3]) {
      const w = new World(77, st);
      expect(w.hub.size).toBe(STAGES[st - 1].hub);
      expect(w.goals).toEqual(STAGES[st - 1].goals);
      expect([...w.buildings].filter((b) => b.type === 'well').length).toBe(STAGES[st - 1].wells.length);
    }
  });

  it('wells cannot be placed, moved, rotated or deleted by the player', () => {
    const w = new World(5);
    const well = [...w.buildings].find((b) => b.type === 'well')!;
    expect(w.canPlace(well.x, well.y)).toBe(false);
    expect(w.removeAt(well.x, well.y)).toBe(false);
    w.clearFloor();
    expect(w.get(well.x, well.y)).toBe(well);
  });
});

describe('sandbox boards', () => {
  it('CPU size sets the goal count; wells are random 1–9 with at least two 1s; goals need a tool', () => {
    for (const hub of [3, 5, 8]) {
      const cfg = { ...DEFAULT_SANDBOX, hub, wells: 24 };
      const wells = sandboxWells(42, cfg);
      expect(wells.length).toBe(24);
      expect(wells.filter((w) => w.value === 1).length).toBeGreaterThanOrEqual(2);
      const goals = sandboxGoals(42, cfg, wells);
      expect(goals.length).toBe(4 * (hub - 2));
      expect(new Set(goals).size).toBe(goals.length);
      const raw = new Set(wells.map((w) => w.value));
      for (const g of goals) { expect(raw.has(g)).toBe(false); expect(g).toBeGreaterThanOrEqual(0); }
    }
    const neg = sandboxGoals(7, { ...DEFAULT_SANDBOX, hub: 8, negatives: true }, sandboxWells(7, { ...DEFAULT_SANDBOX, hub: 8 }));
    expect(neg.some((g) => g < 0)).toBe(true);
  });

  it('sandbox goals only use machines that are not handicapped', () => {
    const cfg = { ...DEFAULT_SANDBOX, hub: 5, wells: 20, disabled: ['multiplier', 'subtractor'] };
    const wells = sandboxWells(11, cfg);
    const vals = [...new Set(wells.map((w) => w.value))];
    const adds = new Set<number>();
    for (const a of vals) for (const b of vals) adds.add((a + b) % 100);
    for (const a of [...adds]) for (const b of [...adds, ...vals]) adds.add((a + b) % 100);
    for (const g of sandboxGoals(11, cfg, wells)) expect(adds.has(g)).toBe(true);
  });

  it('a sandbox World: all 4 outputs, everything unlocked (or earned), handicaps switch tools off', () => {
    const w = new World(3);
    w.setupSandbox({ ...DEFAULT_SANDBOX, hub: 6, disabled: ['multiplier', 'wormhole'] });
    expect(w.mode).toBe('sandbox');
    expect(w.hub.size).toBe(6);
    expect(w.goals.length).toBe(16);
    expect(w.wellOutputs).toBe(4);
    expect(w.isUnlocked('exponent')).toBe(true);
    expect(w.isUnlocked('combine') && w.isUnlocked('repeater') && w.isUnlocked('mirror')).toBe(true);
    expect(w.cornersShown).toBe(false); // every tool picked in setup: no corner goals to show
    expect(w.isUnlocked('multiplier')).toBe(false);
    expect(w.isUnlocked('wormhole')).toBe(false);
    expect(w.rawOk(0)).toBe(false); // no raw numbers at all in sandbox
    const e = new World(3);
    e.setupSandbox({ ...DEFAULT_SANDBOX, tools: 'corners' });
    expect(e.isUnlocked('adder')).toBe(true);
    expect(e.isUnlocked('multiplier')).toBe(false);
    expect(e.upgradeGoal(0)).not.toBeNull();
    expect(e.cornersShown).toBe(true); // "earn at corners" sandbox keeps them
    expect(new World(3).cornersShown).toBe(true); // story
  });
});

describe('well outputs: one more active side per stage', () => {
  /** A well at (10,10) with traces leaving right and left into two sinks. */
  function twoWay(stage: number) {
    const w = fresh();
    w.stage = stage;
    put(w, 'well1', 10, 10, 0);
    line(w, 11, 10, 1, 3); put(w, 'sink', 14, 10, 0);
    line(w, 9, 10, 3, 3); put(w, 'sink', 6, 10, 0);
    return { w, right: w.get(14, 10)!, left: w.get(6, 10)!, well: w.get(10, 10)! };
  }

  it('stage 1 / 2 / 3 give 1 / 2 / 3 active sides; sandbox and the finished story give 4', () => {
    expect([1, 2, 3].map((st) => new World(9, st).wellOutputs)).toEqual([1, 2, 3]);
    const done = new World(9, 3); done.nextStage();
    expect(done.allDone).toBe(true);
    expect(done.wellOutputs).toBe(4);
  });

  it('stage 1: ONE active side, the first one connected', () => {
    const { w, right, left, well } = twoWay(1);
    run(w, 20);
    expect(well.outs).toEqual([1]);
    expect(right.value).toBeGreaterThan(15);
    expect(left.value).toBe(0);
  });

  it('first connected wins even if another side is connected later', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 0);
    line(w, 9, 10, 3, 3); put(w, 'sink', 6, 10, 0);
    run(w, 2);
    line(w, 10, 9, 0, 2); put(w, 'sink', 10, 7, 0);
    run(w, 10);
    expect(w.get(10, 10)!.outs).toEqual([3]);
    expect(w.get(10, 7)!.value).toBe(0);
  });

  it('stage 2: alternates evenly between two sides at the same total rate', () => {
    const one = twoWay(1); run(one.w, 30);
    const two = twoWay(2); run(two.w, 30);
    expect(two.well.outs.sort()).toEqual([1, 3]);
    expect(Math.abs(two.right.value - two.left.value)).toBeLessThanOrEqual(1);
    expect(Math.abs((one.right.value + one.left.value) - (two.right.value + two.left.value))).toBeLessThanOrEqual(1);
  });

  it('a deleted active side frees the slot for another connected side', () => {
    const { w, left } = twoWay(1);
    run(w, 3);
    w.removeAt(11, 10);
    run(w, 10);
    expect(w.get(10, 10)!.outs).toEqual([3]);
    expect(left.value).toBeGreaterThan(5);
  });
});
