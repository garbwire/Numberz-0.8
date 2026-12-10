import { describe, expect, it } from 'vitest';
import { TOOL_INFO, TOOL_ORDER, World } from '../src/game/world';
import { fresh, line, put, run } from './helpers';
import type { Building, ToolId } from '../src/game/types';

const r = (type: Parameters<typeof World.compute>[0], mode: number, a: number, b: number | null = null, c: number | null = null) => World.compute(type, mode, a, b, c)?.r ?? null;

/** Machine at (20,20) facing up: A well on the left, B well on the right, output line up into a sink. */
function rig(tool: ToolId, a: number, b: number, unlockAll = true) {
  const w = fresh();
  if (unlockAll) w.unlockAll();
  const m = put(w, tool, 20, 20, 0);
  put(w, `well${a}`, 17, 20, 1); line(w, 18, 20, 1, 2);
  put(w, `well${b}`, 23, 20, 3); line(w, 22, 20, 3, 2);
  line(w, 20, 19, 0, 3);
  const sink = put(w, 'sink', 20, 16, 0);
  return { w, m, sink };
}
/** Converter at (20,20) facing up, fed from a well below it, output up into a sink. */
function conv(tool: ToolId, v: number) {
  const w = fresh();
  w.unlockAll();
  const m = put(w, tool, 20, 20, 0);
  put(w, `well${v}`, 20, 22, 0); line(w, 20, 21, 0, 1);
  line(w, 20, 19, 0, 3);
  const sink = put(w, 'sink', 20, 16, 0);
  return { w, m, sink };
}
function seen(w: World, b: Building, seconds: number): number[] {
  const out: number[] = [];
  let n = b.value;
  for (let i = 0; i < seconds * 60; i++) { w.step(); if (b.value !== n) { n = b.value; out.push(b.out!); } }
  return out;
}

describe('tool math', () => {
  it('adder (2- and 3-way), multiplier', () => {
    expect(r('adder', 0, 4, 5)).toBe(9);
    expect(r('adder', 0, 4, 5, 6)).toBe(15);
    expect(r('adder', 0, 60, 30, 20)).toBe(99); // 110 stops at the max
    expect(r('multiplier', 0, 7, 9)).toBe(63);
    expect(r('multiplier', 0, -7, 9)).toBe(-63);
    expect(r('multiplier', 0, 4, 25)).toBe(99); // 100 stops at 99 (no wrap to 0)
  });
  it('subtractor: A − B (negatives built in); mode 1 (T) flips it to B − A', () => {
    expect(r('subtractor', 0, 64, 3)).toBe(61);
    expect(r('subtractor', 0, 3, 64)).toBe(-61);
    expect(r('subtractor', 1, 64, 3)).toBe(-61); // B − A = 3 − 64
    expect(r('subtractor', 1, 3, 64)).toBe(61);
    expect(r('subtractor', 0, 1, 6)).toBe(-5);
    expect(r('subtractor', 0, 7, 7)).toBe(0);
    expect(r('subtractor', 0, -60, 70)).toBe(-99); // −130 stops at −99
    expect(r('subtractor', 1, -60, 70)).toBe(99);
  });
  it('exponent (1.1): A^B; mode 1 (T) swaps to B^A; a negative power gives null (it waits); stops at the cap', () => {
    expect(r('exponent', 0, 5, 2)).toBe(25);
    expect(r('exponent', 1, 5, 2)).toBe(32); // T: 2^5
    expect(r('exponent', 0, 2, 0)).toBe(1);
    expect(r('exponent', 0, 0, 0)).toBe(1);
    expect(r('exponent', 0, 0, 3)).toBe(0);
    expect(r('exponent', 0, -2, 3)).toBe(-8);
    expect(r('exponent', 0, -3, 2)).toBe(9);
    expect(r('exponent', 0, 9, 9)).toBe(99); // 387420489 stops at 99
    expect(r('exponent', 0, -9, 9)).toBe(-99);
    expect(World.compute('exponent', 0, 9, 9, null, 9999)!.r).toBe(9999);
    expect(World.compute('exponent', 0, 99, 99)!.clamped).toBe(true); // far past every cap, still a clean MAX
    expect(World.compute('exponent', 0, 5, -1)).toBeNull();
    expect(World.compute('exponent', 1, -1, 5)).toBeNull(); // swapped: 5^−1
    expect(Object.is(r('exponent', 0, 0, 1), -0)).toBe(false);
  });
  it('converters: factorial (1.1), negate (capped at ±99)', () => {
    expect(r('factorial', 0, 0)).toBe(1);
    expect(r('factorial', 0, 1)).toBe(1);
    expect(r('factorial', 0, 4)).toBe(24);
    expect(r('factorial', 0, 5)).toBe(99); // 120 stops at 99
    expect(World.compute('factorial', 0, 7, null, null, 9999)!.r).toBe(5040);
    expect(World.compute('factorial', 0, 99, null)!.clamped).toBe(true);
    expect(World.compute('factorial', 0, -3, null)).toBeNull(); // waits
    expect(r('negate', 0, 7)).toBe(-7);
    expect(r('negate', 0, -47)).toBe(47);
    expect(r('negate', 0, 0)).toBe(0);
    expect(Object.is(r('negate', 0, 0), -0)).toBe(false);
  });
  it('toolbar (1.1 order): number-key tools 1–0, then letter tools M N B V; unique keys, none on WASD/R/T/G/H/F/Q/P/K', () => {
    expect(TOOL_ORDER).toEqual(['belt', 'adder', 'multiplier', 'subtractor', 'splitter', 'factorial', 'wormhole', 'combine', 'repeater', 'mirror',
      'exponent', 'negate', 'incdec', 'root']);
    const keys = TOOL_ORDER.map((t) => TOOL_INFO[t].key.toUpperCase());
    expect(keys.join(' ')).toBe('1 2 3 4 5 6 7 8 9 0 M N B V');
    expect(new Set(keys).size).toBe(TOOL_ORDER.length);
    for (const k of 'WASDRTGHFQPK') expect(keys).not.toContain(k);
    expect(TOOL_INFO.adder.label).toBe('ADD');
    expect(TOOL_INFO.root.label).toBe('SUM');
    const w = fresh();
    expect(w.beltSpeed).toBe(2);
    expect(w.craftTime).toBe(0.5);
    expect(w.wellPeriod).toBe(1);
  });
});

describe('tools on the floor', () => {
  it('subtractor on the floor: 64 (A) and 3 (B) give 61; T flips it to 3 − 64 = −61, and back', () => {
    const { w, m, sink } = rig('subtractor', 64, 3, false);
    w.cornersOn = true; w.upTier = [0, 0, 1, 0]; w.refreshUnlocks(); // subtractor only
    expect(new Set(seen(w, sink, 10))).toEqual(new Set([61]));
    expect(w.toggleMode(m)).toBe(true); // no upgrade needed any more
    expect(m.mode).toBe(1);
    seen(w, sink, 3);
    expect(new Set(seen(w, sink, 10))).toEqual(new Set([-61]));
    expect(m.last!.a).toBe(3); // the machine's equation shows the inputs in working order
    expect(m.last!.b).toBe(64);
    w.toggleMode(m);
    expect(m.mode).toBe(0);
  });

  it('exponent on the floor (1.1): 5 (A) and 2 (B) give 25; T swaps to 2^5 = 32; a negative power waits with blocked set', () => {
    const { w, m, sink } = rig('exponent', 5, 2);
    expect(new Set(seen(w, sink, 10))).toEqual(new Set([25]));
    expect(w.toggleMode(m)).toBe(true);
    seen(w, sink, 3);
    expect(new Set(seen(w, sink, 10))).toEqual(new Set([32]));
    const z = rig('exponent', 3, -2);
    expect(seen(z.w, z.sink, 6)).toEqual([]);
    expect(z.m.blocked).toBe(true);
    expect(z.m.a).toBe(3); expect(z.m.b).toBe(-2);
  });

  it('adder takes 2 or 3 numbers with no upgrade: 4 + 5 + 6 = 15 with the back fed, 4 + 5 = 9 without', () => {
    const { w, sink } = rig('adder', 4, 5, false);
    w.cornersOn = true; w.refreshUnlocks(); // only the Adder
    put(w, 'well6', 20, 22, 0); line(w, 20, 21, 0, 1);
    expect(new Set(seen(w, sink, 12))).toEqual(new Set([15]));
    const two = rig('adder', 4, 5, false);
    two.w.cornersOn = true; two.w.refreshUnlocks();
    expect(new Set(seen(two.w, two.sink, 8))).toEqual(new Set([9]));
  });

  it('converters: factorial 4 → 24 and 0 → 1, a negative waits; negate 7 → −7, and two negates give 7 back', () => {
    const fa = conv('factorial', 4); expect(new Set(seen(fa.w, fa.sink, 8))).toEqual(new Set([24]));
    const f0 = conv('factorial', 0); expect(new Set(seen(f0.w, f0.sink, 8))).toEqual(new Set([1]));
    const fn = conv('factorial', -3); expect(seen(fn.w, fn.sink, 6)).toEqual([]); expect(fn.m.blocked).toBe(true);
    const ng = conv('negate', 7); expect(new Set(seen(ng.w, ng.sink, 8))).toEqual(new Set([-7]));
    const w = fresh(); w.unlockAll();
    put(w, 'well7', 20, 23, 0); put(w, 'negate', 20, 22, 0); put(w, 'negate', 20, 21, 0);
    line(w, 20, 20, 0, 2); const s = put(w, 'sink', 20, 18, 0);
    expect(new Set(seen(w, s, 8))).toEqual(new Set([7]));
    expect(s.value).toBeGreaterThan(4);
  });

  it('splitter: 2 or 3 outputs with no upgrade, shared in turn', () => {
    const mk = (front: boolean) => {
      const w = fresh();
      w.cornersOn = true; w.upTier = [0, 1, 0, 0]; w.refreshUnlocks(); // splitter only
      put(w, 'well1', 20, 22, 0); line(w, 20, 21, 0, 1);
      put(w, 'splitter', 20, 20, 0); // facing up: outputs west, east, north
      const W = put(w, 'sink', 19, 20, 0), E = put(w, 'sink', 21, 20, 0);
      const N = front ? put(w, 'sink', 20, 19, 0) : null;
      run(w, 31);
      return [W.value, E.value, N?.value ?? 0];
    };
    const [w2, e2, n2] = mk(false);
    expect(n2).toBe(0);
    expect(Math.abs(w2 - e2)).toBeLessThanOrEqual(1);
    expect(w2 + e2).toBeGreaterThan(25);
    const [w3, e3, n3] = mk(true);
    expect(Math.min(w3, e3, n3)).toBeGreaterThanOrEqual(9);
    expect(Math.max(w3, e3, n3) - Math.min(w3, e3, n3)).toBeLessThanOrEqual(1);
  });
});

