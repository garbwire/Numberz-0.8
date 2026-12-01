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
  it('divider: round down (mode 0) or round up (mode 1); ÷ 0 never works (null = holds)', () => {
    expect(r('divider', 0, 8, 2)).toBe(4);
    expect(r('divider', 1, 8, 2)).toBe(4); // clean answers are the same either way
    expect(r('divider', 0, 7, 2)).toBe(3);
    expect(r('divider', 1, 7, 2)).toBe(4);
    expect(r('divider', 0, -7, 2)).toBe(-4); // down = toward minus infinity
    expect(r('divider', 1, -7, 2)).toBe(-3);
    expect(r('divider', 0, -8, 2)).toBe(-4);
    expect(r('divider', 0, 0, 5)).toBe(0);
    expect(World.compute('divider', 0, 7, 0)).toBeNull();
    expect(World.compute('divider', 1, 7, 0)).toBeNull();
  });
  it('converters: square, cube, negate (capped at ±99)', () => {
    expect(r('square', 0, 7)).toBe(49);
    expect(r('square', 0, 11)).toBe(99);
    expect(r('square', 0, -6)).toBe(36);
    expect(r('cube', 0, 3)).toBe(27);
    expect(r('cube', 0, 5)).toBe(99);
    expect(r('cube', 0, -5)).toBe(-99);
    expect(r('cube', 0, -3)).toBe(-27);
    expect(r('negate', 0, 7)).toBe(-7);
    expect(r('negate', 0, -47)).toBe(47);
    expect(r('negate', 0, 0)).toBe(0);
    expect(Object.is(r('negate', 0, 0), -0)).toBe(false);
  });
  it('toolbar (0.6 order): number-key tools 1–0, then letter tools N B V C X Z; unique keys, none on WASD/R/T/G/H/F/Q/P/K', () => {
    expect(TOOL_ORDER).toEqual(['belt', 'adder', 'multiplier', 'subtractor', 'divider', 'splitter', 'merger', 'router', 'repeater', 'mirror',
      'negate', 'combine', 'incdec', 'cube', 'square', 'root']);
    const keys = TOOL_ORDER.map((t) => TOOL_INFO[t].key.toUpperCase());
    expect(keys.join(' ')).toBe('1 2 3 4 5 6 7 8 9 0 N B V C X Z');
    expect(new Set(keys).size).toBe(TOOL_ORDER.length);
    for (const k of 'WASDRTGHFQPKM') expect(keys).not.toContain(k);
    expect(TOOL_INFO.adder.label).toBe('ADD');
    expect(TOOL_INFO.root.label).toBe('ROOT');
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

  it('divider on the floor: 8 ÷ 2 = 4; 7 ÷ 2 rounds down to 3, T rounds up to 4; ÷ 0 holds with blocked set', () => {
    const a = rig('divider', 8, 2);
    expect(new Set(seen(a.w, a.sink, 10))).toEqual(new Set([4]));
    const { w, m, sink } = rig('divider', 7, 2);
    expect(new Set(seen(w, sink, 8))).toEqual(new Set([3]));
    expect(w.toggleMode(m)).toBe(true);
    seen(w, sink, 3);
    expect(new Set(seen(w, sink, 8))).toEqual(new Set([4]));
    const z = rig('divider', 7, 0);
    expect(seen(z.w, z.sink, 6)).toEqual([]);
    expect(z.m.blocked).toBe(true);
    expect(z.m.a).toBe(7); expect(z.m.b).toBe(0);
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

  it('converters: square 7 → 49, cube 3 → 27, negate 7 → −7, and two negates give 7 back', () => {
    const sq = conv('square', 7); expect(new Set(seen(sq.w, sq.sink, 8))).toEqual(new Set([49]));
    const cu = conv('cube', 3); expect(new Set(seen(cu.w, cu.sink, 8))).toEqual(new Set([27]));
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

describe('router (off-ramp) and merger (on-ramp)', () => {
  /** Router at (20,20) facing up; in from the south; sinks on left (19,20), straight (20,19), right (21,20). */
  function router(values: number[], filters: (number | null)[]) {
    const w = fresh(); w.unlockAll();
    // feed: several wells merged onto one line into the router
    put(w, 'merger', 20, 22, 0);
    put(w, `well${values[0]}`, 20, 23, 0);
    if (values[1] !== undefined) { put(w, `well${values[1]}`, 18, 22, 0); line(w, 19, 22, 1, 1); }
    if (values[2] !== undefined) { put(w, `well${values[2]}`, 22, 22, 0); line(w, 21, 22, 3, 1); }
    line(w, 20, 21, 0, 1);
    const rt = put(w, 'router', 20, 20, 0);
    filters.forEach((f, i) => w.setFilter(rt, i, f));
    const L = put(w, 'sink', 19, 20, 0), S = put(w, 'sink', 20, 19, 0), R = put(w, 'sink', 21, 20, 0);
    return { w, rt, L, S, R };
  }
  const got = (b: Building, w: World, s: number) => new Set(seen(w, b, s));

  it('sends each number to the output whose filter matches; the rest go to blank outputs', () => {
    const { w, L, S, R } = router([1, 2, 3], [1, null, 2]);
    const ls: number[] = [], ss: number[] = [], rs: number[] = [];
    const n = [L.value, S.value, R.value];
    for (let i = 0; i < 30 * 60; i++) {
      w.step();
      if (L.value !== n[0]) { n[0] = L.value; ls.push(L.out!); }
      if (S.value !== n[1]) { n[1] = S.value; ss.push(S.out!); }
      if (R.value !== n[2]) { n[2] = R.value; rs.push(R.out!); }
    }
    expect(new Set(ls)).toEqual(new Set([1]));
    expect(new Set(rs)).toEqual(new Set([2]));
    expect(new Set(ss)).toEqual(new Set([3]));
    expect(ls.length + ss.length + rs.length).toBeGreaterThan(20);
  });

  it('blank outputs share the unmatched numbers in turn', () => {
    const { w, L, S, R } = router([5], [null, null, 9]);
    run(w, 30);
    expect(R.value).toBe(0);
    expect(Math.abs(L.value - S.value)).toBeLessThanOrEqual(1);
    expect(L.value + S.value).toBeGreaterThan(20);
  });

  it('a number with nowhere to go waits in the router (jam); changing a filter frees it', () => {
    const { w, rt, L, S, R } = router([5], [1, 2, 3]);
    run(w, 8);
    expect(L.value + S.value + R.value).toBe(0);
    expect(rt.token?.v).toBe(5);
    expect(rt.token!.p).toBeLessThanOrEqual(0.5);
    w.setFilter(rt, 1, 5);
    expect(got(S, w, 8)).toEqual(new Set([5]));
  });

  it('router + merger let two streams cross: 1s go across the 2s line and rejoin it later', () => {
    // a vertical line of 2s crossed by a horizontal line of 1s using a merger (on-ramp) and a router (off-ramp)
    const w = fresh(); w.unlockAll();
    put(w, 'well2', 20, 26, 0); line(w, 20, 25, 0, 2);     // 2s going up
    put(w, 'well1', 17, 23, 0); line(w, 18, 23, 1, 2);     // 1s going right
    put(w, 'merger', 20, 23, 0);                            // both onto the vertical line
    line(w, 20, 22, 0, 2);
    const rt = put(w, 'router', 20, 20, 0);                 // split them again: 1s right, 2s straight
    w.setFilter(rt, 2, 1); w.setFilter(rt, 1, 2);
    const ones = put(w, 'sink', 21, 20, 0), twos = put(w, 'sink', 20, 19, 0);
    const o = got(ones, w, 30), t = got(twos, w, 1);
    expect(o).toEqual(new Set([1]));
    expect(t.size === 0 || (t.size === 1 && t.has(2))).toBe(true);
    expect(twos.value).toBeGreaterThan(10);
  });

  it('filters keep negative numbers; out-of-range filters stop at the max', () => {
    const { w, rt } = router([5], [null, null, null]);
    w.setFilter(rt, 0, -47); w.setFilter(rt, 1, 150); w.setFilter(rt, 2, -300);
    expect(rt.filters).toEqual([-47, 99, -99]);
    w.setFilter(rt, 2, null);
    expect(rt.filters[2]).toBeNull();
  });
});
