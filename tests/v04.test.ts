/**
 * v0.4 rule changes: upgrades only ADD, fair 3-input merger, rotate, the cap (no wrap) with 999 mode,
 * and the Stage 1 start where every well is an "off" 0 until the player picks one.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/game/world';
import { Camera } from '../src/game/camera';
import { deserialize, serialize } from '../src/game/save';
import { DEFAULT_SANDBOX, STAGES, sandboxGoals, sandboxWells } from '../src/game/board';
import { fresh, line, put, run } from './helpers';
import type { Building } from '../src/game/types';

/** Collect the numbers a sink swallows over `seconds`. */
function collect(w: World, sink: Building, seconds: number): number[] {
  const out: number[] = [];
  let n = sink.value;
  for (let i = 0; i < seconds * 60; i++) { w.step(); if (sink.value !== n) { n = sink.value; out.push(sink.out!); } }
  return out;
}

describe('the Adder takes 2 or 3 numbers (built in since 0.5; was the 3-way upgrade)', () => {
  /** Adder at (20,20) facing up. Optional wells on A (left), B (right), C (back). Output line up into a sink. */
  function adder(a: number | null, b: number | null, c: number | null, all = false) {
    const w = fresh();
    if (all) w.unlockAll(); else { w.cornersOn = true; w.refreshUnlocks(); } // just the Adder
    const m = put(w, 'adder', 20, 20, 0);
    if (a !== null) { put(w, `well${a}`, 17, 20, 1); line(w, 18, 20, 1, 2); }
    if (b !== null) { put(w, `well${b}`, 23, 20, 3); line(w, 22, 20, 3, 2); }
    if (c !== null) { put(w, `well${c}`, 20, 23, 0); line(w, 20, 22, 0, 2); }
    line(w, 20, 19, 0, 3);
    const sink = put(w, 'sink', 20, 16, 0);
    return { w, m, sink };
  }
  it('A + B (nothing on the back) still works', () => {
    const { w, sink } = adder(4, 5, null);
    expect(new Set(collect(w, sink, 20))).toEqual(new Set([9]));
  });
  it('any two connected inputs work: A + C, or B + C', () => {
    const ac = adder(4, null, 6);
    expect(new Set(collect(ac.w, ac.sink, 20))).toEqual(new Set([10]));
    const bc = adder(null, 5, 6);
    expect(new Set(collect(bc.w, bc.sink, 20))).toEqual(new Set([11]));
  });
  it('with all three connected it sums all three', () => {
    const { w, sink } = adder(4, 5, 6);
    expect(new Set(collect(w, sink, 30))).toEqual(new Set([15]));
  });
  it('one connected input is not enough: it waits', () => {
    const { w, sink } = adder(4, null, null);
    expect(collect(w, sink, 10)).toEqual([]);
  });
  it('a connected but empty input waits (it does not fire early with two)', () => {
    const { w, m, sink } = adder(4, 5, null);
    line(w, 20, 22, 0, 2); // a dead trace pointing into the back: connected, never fed
    run(w, 10);
    expect(collect(w, sink, 5)).toEqual([]);
    expect(m.a).toBe(4); expect(m.b).toBe(5); expect(m.c).toBeNull();
  });
  it('the flow check counts a 3-way Adder fed on A + C as connected', () => {
    const w = new World(777);
    w.clearWells(); w.hideWells = false; w.unlockAll();
    const p = w.pins[0]; // top pin of the 3x3 CPU
    const mx = p.x, my = p.y - 4;
    put(w, 'adder', mx, my, 2); // facing down toward the pin: A = its left (east), back = up
    w.addWell(mx + 3, my, 0);  // a raw 0 doesn't matter here; we only check the chain
    line(w, mx + 2, my, 3, 2);
    w.addWell(mx, my - 3, 0);
    line(w, mx, my - 2, 2, 2);
    line(w, mx, my + 1, 2, 3);
    w.step(); // wells pick their active sides
    expect(w.pinConnected(0)).toBe(true);
  });
  it('it works the same with every tool unlocked (nothing else changes the Adder)', () => {
    const { w, sink } = adder(4, null, 6, true);
    expect(new Set(collect(w, sink, 20))).toEqual(new Set([10]));
  });
});

describe('built-in modes and outputs', () => {
  it('the Splitter keeps working with only two outputs connected (no jam)', () => {
    for (const outs of [['L', 'R'], ['L', 'F'], ['R', 'F']]) {
      const w = fresh(); w.unlockAll();
      put(w, 'well3', 20, 23, 0); line(w, 20, 22, 0, 1);
      put(w, 'splitter', 20, 21, 0); // facing up: in from the back (below)
      const sinks: Building[] = [];
      if (outs.includes('L')) { line(w, 19, 21, 3, 1); sinks.push(put(w, 'sink', 18, 21, 0)); }
      if (outs.includes('R')) { line(w, 21, 21, 1, 1); sinks.push(put(w, 'sink', 22, 21, 0)); }
      if (outs.includes('F')) { line(w, 20, 20, 0, 1); sinks.push(put(w, 'sink', 20, 19, 0)); }
      run(w, 30);
      for (const s of sinks) expect(s.value).toBeGreaterThan(8);
      expect(sinks[0].value + sinks[1].value).toBeGreaterThan(25); // the well's full rate gets through
    }
  });
  it('Subtractor order is a switch: T goes A − B → B − A → A − B', () => {
    const w = fresh(); w.unlockAll();
    const s = put(w, 'subtractor', 5, 5, 0);
    expect(w.modeOf(s)).toBe(0);
    w.toggleMode(s); expect(w.modeOf(s)).toBe(1);
    w.toggleMode(s); expect(w.modeOf(s)).toBe(0);
  });
  it('Divider rounding switches down ↔ up (no clean-only mode), so clean division always works', () => {
    const w = fresh(); w.unlockAll();
    const d = put(w, 'divider', 5, 5, 0);
    const seenModes = [w.modeOf(d)];
    for (let i = 0; i < 2; i++) { w.toggleMode(d); seenModes.push(w.modeOf(d)); }
    expect(seenModes).toEqual([0, 1, 0]);
    expect(World.compute('divider', 0, 8, 2)?.r).toBe(4);
    expect(World.compute('divider', 1, 8, 2)?.r).toBe(4);
    d.mode = 2; // an out-of-range mode falls back to round down
    expect(w.modeOf(d)).toBe(0);
  });
});

describe('merger: up to 3 inputs, fair turns', () => {
  it('all three inputs get through about evenly', () => {
    const w = fresh(); w.unlockAll();
    put(w, 'merger', 10, 10, 2); // facing down; inputs: up (back), left, right
    put(w, 'well1', 10, 7, 2); line(w, 10, 8, 2, 2);
    put(w, 'well5', 7, 10, 1); line(w, 8, 10, 1, 2);
    put(w, 'well7', 13, 10, 3); line(w, 12, 10, 3, 2);
    line(w, 10, 11, 2, 2);
    const sink = put(w, 'sink', 10, 13, 0);
    const got = collect(w, sink, 60);
    const n = (v: number) => got.filter((x) => x === v).length;
    expect(got.length).toBeGreaterThan(60);
    for (const v of [1, 5, 7]) expect(n(v) / got.length).toBeGreaterThan(0.25);
  });
  it('two inputs still alternate', () => {
    const w = fresh(); w.unlockAll();
    put(w, 'merger', 10, 10, 2);
    put(w, 'well1', 10, 7, 2); line(w, 10, 8, 2, 2);
    put(w, 'well5', 13, 10, 3); line(w, 12, 10, 3, 2);
    line(w, 10, 11, 2, 2);
    const sink = put(w, 'sink', 10, 13, 0);
    const got = collect(w, sink, 40);
    const ones = got.filter((x) => x === 1).length;
    expect(ones / got.length).toBeGreaterThan(0.4);
    expect(ones / got.length).toBeLessThan(0.6);
  });
});

describe('rotate a placed machine', () => {
  it('R turns it 90° clockwise; a trace that no longer lines up stops feeding it; turning back reconnects', () => {
    const w = fresh(); w.unlockAll();
    const m = put(w, 'multiplier', 20, 20, 0); // (an Adder would take the turned trace into its back pin)
    put(w, 'well1', 17, 20, 1); line(w, 18, 20, 1, 2);
    put(w, 'well2', 23, 20, 3); line(w, 22, 20, 3, 2);
    line(w, 20, 19, 0, 3);
    const sink = put(w, 'sink', 20, 16, 0);
    expect(new Set(collect(w, sink, 15))).toEqual(new Set([2]));
    expect(w.rotateAt(20, 20)).toBe(true);
    expect(m.dir).toBe(1);
    expect(w.acceptsFrom(m, 20, 20, 3)).toBe(false); // the left trace now points at its back
    for (let i = 0; i < 3; i++) w.rotateAt(20, 20);
    expect(m.dir).toBe(0);
    expect(w.acceptsFrom(m, 20, 20, 3)).toBe(true);
    m.a = m.b = m.out = null;
    run(w, 3);
    expect(collect(w, sink, 15).length).toBeGreaterThan(3);
  });
  it('wells and the CPU cannot be rotated', () => {
    const w = fresh();
    w.addWell(5, 5, 3);
    expect(w.rotateAt(5, 5)).toBe(false);
    expect(w.rotateAt(w.hub.x, w.hub.y)).toBe(false);
  });
});

describe('the cap: no wrap (story 99, sandbox 999 mode)', () => {
  it('story machines stop at 99 and −99 and say so with a clamp event', () => {
    const w = fresh(); w.unlockAll();
    const m = put(w, 'multiplier', 20, 20, 0);
    m.a = 9; m.b = 12;
    line(w, 20, 19, 0, 2);
    run(w, 1);
    expect(w.get(20, 19)!.token?.v ?? w.get(20, 18)!.token?.v).toBe(99);
    const s = put(w, 'subtractor', 30, 20, 0); s.mode = 0; s.a = -60; s.b = 70; // A − B = −130
    line(w, 30, 19, 0, 2);
    run(w, 1);
    const clamps = w.events.filter((e) => e.kind === 'clamp');
    expect(clamps.map((e) => e.kind === 'clamp' && e.neg)).toEqual([false, true]);
    expect(w.cap).toBe(99);
  });
  it('sandbox 999 mode lets numbers reach 999', () => {
    const w = new World(31, 1);
    w.setupSandbox({ ...DEFAULT_SANDBOX, big: true });
    expect(w.cap).toBe(999);
    const m = put(w, 'multiplier', 30, 30, 0);
    m.a = 40; m.b = 30;
    line(w, 30, 29, 0, 2);
    run(w, 1);
    expect(w.get(30, 29)!.token?.v ?? w.get(30, 28)!.token?.v).toBe(999);
    m.a = 12; m.b = 12;
    run(w, 2);
    expect([w.get(30, 29)!.token?.v, w.get(30, 28)!.token?.v]).toContain(144);
  });
  it('sandbox goals never ask for the cap itself; 999 mode can ask for 3-digit goals', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const cfg = { ...DEFAULT_SANDBOX, hub: 6 };
      const g = sandboxGoals(seed, cfg, sandboxWells(seed, cfg));
      expect(g.every((v) => Math.abs(v) <= 98)).toBe(true);
      const big = { ...cfg, big: true };
      const gb = sandboxGoals(seed, big, sandboxWells(seed, big));
      expect(gb.every((v) => Math.abs(v) < 999)).toBe(true);
    }
    const big = { ...DEFAULT_SANDBOX, hub: 8, big: true };
    expect(sandboxGoals(9, big, sandboxWells(9, big)).some((v) => v >= 100)).toBe(true);
  });
});

describe('Stage 1 start (0.4–0.6 saves): the well picked as the 0 before the CPU was on', () => {
  it('becomes the 0 when the save loads in 0.7 (numbers swapped, the stage set unchanged)', () => {
    const w = new World(4242);
    const six = [...w.buildings].find((b) => b.type === 'well' && b.value === 6)!;
    w.zeroWell = six.id; // the player's first trace into pin L1 came from this well (0.6 poured an "off" 0 from every well)
    const data = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    data.version = 5;
    const w1 = deserialize(data);
    expect(w1.wellsHidden).toBe(true);
    expect(w1.get(six.x, six.y)!.value).toBe(0);
    expect([...w1.buildings].filter((b) => b.type === 'well').map((b) => b.value).sort((a, b) => a - b)).toEqual(STAGES[0].wells);
  });
  it('later stages and the sandbox show real numbers from the start', () => {
    const w2 = new World(5, 2);
    expect(w2.wellsHidden).toBe(false);
    const s = new World(5, 1); s.setupSandbox(DEFAULT_SANDBOX);
    expect(s.wellsHidden).toBe(false);
  });
});

describe('v0.4 hidden wells: the switch-on', () => {
  it('after the reveal every well hands out its real number (no leftover off-0s)', () => {
    const w = new World(4242);
    for (let i = 0; i < 120; i++) w.step(); // wells fill their outputs while hidden
    const wells = [...w.buildings].filter((b) => b.type === 'well');
    const zero = wells.find((b) => b.value === 0)!;
    w.zeroWell = zero.id;
    w.revealWells();
    for (const b of wells) if (b.out !== null) expect(b.out).toBe(b.value);
  });
});
