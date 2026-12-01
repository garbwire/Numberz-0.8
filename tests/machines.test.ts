import { describe, expect, it } from 'vitest';
import { TOOL_INFO, World } from '../src/game/world';
import { fresh, line, put, run } from './helpers';
import type { Building, ToolId } from '../src/game/types';

/** Build: wellA -> belt -> [machine A pin], wellB -> belt -> [machine B pin], machine -> belt -> probe trash. */
function rig(tool: ToolId, aWell: `well${number}`, bWell: `well${number}`) {
  const w = fresh();
  // machine at (20,20) facing up: A = left side (x-1), B = right side (x+1)
  const m = put(w, tool, 20, 20, 0);
  put(w, aWell, 17, 20, 1); line(w, 18, 20, 1, 2);
  put(w, bWell, 23, 20, 3); line(w, 22, 20, 3, 1); line(w, 21, 20, 3, 1);
  line(w, 20, 19, 0, 3);
  return { w, m };
}
function outputs(w: World, x: number, y: number, seconds: number): number[] {
  const seen: number[] = [];
  let last: Building['token'] = null;
  for (let i = 0; i < seconds * 60; i++) {
    w.step();
    const t = w.get(x, y)!.token;
    if (t && t !== last) seen.push(t.v);
    last = t;
  }
  return seen;
}

describe('machines', () => {
  it('adder makes 1 + 1 = 2', () => {
    const { w } = rig('adder', 'well1', 'well1');
    put(w, 'sink', 20, 16, 0);
    const vals = outputs(w, 20, 17, 12);
    expect(vals.length).toBeGreaterThan(3);
    expect(new Set(vals)).toEqual(new Set([2]));
  });
  it('adder makes 5 + 5 = 10 and multiplier makes 5 × 1 = 5', () => {
    const a = rig('adder', 'well5', 'well5');
    put(a.w, 'sink', 20, 16, 0);
    expect(new Set(outputs(a.w, 20, 17, 10))).toEqual(new Set([10]));
    const m = rig('multiplier', 'well5', 'well1');
    put(m.w, 'sink', 20, 16, 0);
    expect(new Set(outputs(m.w, 20, 17, 10))).toEqual(new Set([5]));
  });
  it('waits for both inputs', () => {
    const w = fresh();
    const m = put(w, 'adder', 20, 20, 0);
    put(w, 'well1', 18, 20, 1); line(w, 19, 20, 1, 1);
    line(w, 20, 19, 0, 2);
    run(w, 10);
    expect(m.a).toBe(1);
    expect(m.b).toBeNull();
    expect(w.get(20, 19)!.token).toBeNull();
  });
  it('blocked output backs up the inputs', () => {
    const { w, m } = rig('adder', 'well1', 'well1');
    run(w, 40); // output line is a dead end: fills, then the machine holds its result
    expect(m.out).toBe(2);
    expect(m.a).toBe(1);
    expect(m.b).toBe(1);
    expect(w.get(19, 20)!.token).not.toBeNull();
  });
  it('caps results at 99 (no wrap) and reports a clamp event', () => {
    expect(World.compute('adder', 0, 80, 30)).toEqual({ raw: 110, r: 99, clamped: true });
    expect(World.compute('multiplier', 0, 9, 12)).toEqual({ raw: 108, r: 99, clamped: true });
    expect(World.compute('multiplier', 0, 9, 11)).toEqual({ raw: 99, r: 99, clamped: false });
    expect(World.compute('multiplier', 0, 5, 4)).toEqual({ raw: 20, r: 20, clamped: false });
    expect(World.compute('multiplier', 0, 10, 10, null, 999)).toEqual({ raw: 100, r: 100, clamped: false });
    expect(World.compute('multiplier', 0, 40, 40, null, 999)).toEqual({ raw: 1600, r: 999, clamped: true });
    const w = fresh();
    const m = put(w, 'adder', 20, 20, 0);
    m.a = 80; m.b = 30;
    line(w, 20, 19, 0, 2);
    run(w, 1);
    expect(w.get(20, 19)!.token?.v ?? w.get(20, 18)!.token?.v).toBe(99);
    expect(m.last).toMatchObject({ raw: 110, r: 99 });
    expect(w.events.find((e) => e.kind === 'clamp')).toMatchObject({ kind: 'clamp', neg: false, cap: 99 });
  });
  it('trash is gone: not a tool any more', () => {
    expect(Object.keys(TOOL_INFO)).not.toContain('trash');
  });
});
