/**
 * v0.5 rules: the new tools (Digit Sum, Mirror, +1/−1, Combine, Repeater), live order flips (T) on the Subtractor and
 * Combine, Shift + right-click trace-line delete, the hidden sandbox corners, settings migration (UI size names,
 * folded goals panel) and the live equation text on two-input machines.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HAS_MODE, ORDERED, TOOL_INFO, World } from '../src/game/world';
import { DEFAULT_SANDBOX } from '../src/game/board';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from '../src/game/settings';
import { modeName } from '../src/game/input';
import { equationParts } from '../src/game/render';
import { fresh, line, put, run } from './helpers';
import type { Building, ToolId } from '../src/game/types';

const r = (type: Parameters<typeof World.compute>[0], mode: number, a: number, b: number | null = null, cap?: number) => World.compute(type, mode, a, b, null, cap)?.r ?? null;
function seen(w: World, b: Building, seconds: number): number[] {
  const out: number[] = [];
  let n = b.value;
  for (let i = 0; i < seconds * 60; i++) { w.step(); if (b.value !== n) { n = b.value; out.push(b.out!); } }
  return out;
}
/** Two-input machine at (20,20) facing up: A well on the left, B well on the right, output up into a sink. */
function rig(tool: ToolId, a: number, b: number) {
  const w = fresh(); w.unlockAll();
  const m = put(w, tool, 20, 20, 0);
  put(w, `well${a}`, 17, 20, 1); line(w, 18, 20, 1, 2);
  put(w, `well${b}`, 23, 20, 3); line(w, 22, 20, 3, 2);
  line(w, 20, 19, 0, 3);
  const sink = put(w, 'sink', 20, 16, 0);
  return { w, m, sink };
}
/** One-input tool at (20,20) facing up, fed from a well below (optionally through an adder first). */
function conv(tool: ToolId, v: number) {
  const w = fresh(); w.unlockAll();
  const m = put(w, tool, 20, 20, 0);
  put(w, `well${v}`, 20, 22, 0); line(w, 20, 21, 0, 1);
  line(w, 20, 19, 0, 3);
  const sink = put(w, 'sink', 20, 16, 0);
  return { w, m, sink };
}

describe('new tool math', () => {
  it('Root (0.6, digital root): 99 → 9, 47 → 2, −47 → −2, 9 → 9, 0 → 0, 10 → 1, −99 → −9; 999 → 9 in 999 mode', () => {
    expect(r('root', 0, 99)).toBe(9);
    expect(r('root', 0, 47)).toBe(2);
    expect(r('root', 0, -47)).toBe(-2);
    expect(r('root', 0, 9)).toBe(9);
    expect(r('root', 0, 0)).toBe(0);
    expect(r('root', 0, 10)).toBe(1);
    expect(r('root', 0, 18)).toBe(9);
    expect(r('root', 0, -99)).toBe(-9);
    expect(r('root', 0, 999, null, 999)).toBe(9);
    expect(Object.is(r('root', 0, 0), -0)).toBe(false);
    for (let v = -99; v <= 99; v++) { const d = r('root', 0, v)!; expect(Math.abs(d)).toBeLessThanOrEqual(9); if (v !== 0) expect(Math.sign(d)).toBe(Math.sign(v)); }
  });
  it('Mirror: 37 → 73, 10 → 1, −37 → −73, 7 → 7; 137 → 731 (stops at the cap)', () => {
    expect(r('mirror', 0, 37)).toBe(73);
    expect(r('mirror', 0, 10)).toBe(1);
    expect(r('mirror', 0, -37)).toBe(-73);
    expect(r('mirror', 0, 7)).toBe(7);
    expect(World.mirror(137)).toBe(731);
    expect(r('mirror', 0, 137, null, 999)).toBe(731);
    expect(World.compute('mirror', 0, 137, null)!.clamped).toBe(true); // story cap 99
  });
  it('+1 / −1: mode 0 adds one, mode 1 takes one away, clamped at ±99', () => {
    expect(r('incdec', 0, 7)).toBe(8);
    expect(r('incdec', 1, 7)).toBe(6);
    expect(r('incdec', 1, 0)).toBe(-1);
    expect(r('incdec', 0, 99)).toBe(99);
    expect(World.compute('incdec', 0, 99, null)!.clamped).toBe(true);
    expect(r('incdec', 1, -99)).toBe(-99);
  });
  it('Combine: A then B (1 ‖ 1 → 11, 4 ‖ 7 → 47), stops at the cap (9 ‖ 12 → 99), mode 1 = B then A', () => {
    expect(r('combine', 0, 1, 1)).toBe(11);
    expect(r('combine', 0, 4, 7)).toBe(47);
    expect(r('combine', 1, 4, 7)).toBe(74);
    expect(r('combine', 0, 9, 12)).toBe(99);
    expect(World.compute('combine', 0, 9, 12)!.raw).toBe(912);
    expect(r('combine', 0, 9, 12, 999)).toBe(912);
    expect(r('combine', 0, 0, 5)).toBe(5); // a leading 0 drops
    expect(r('combine', 0, 5, 0)).toBe(50);
    expect(r('combine', 0, 0, 0)).toBe(0);
  });
  it('Combine with negatives: glue the sizes; negative when exactly one is negative', () => {
    expect(r('combine', 0, -4, 7)).toBe(-47);
    expect(r('combine', 0, 4, -7)).toBe(-47);
    expect(r('combine', 0, -4, -7)).toBe(47);
    expect(r('combine', 0, -9, 12)).toBe(-99);
  });
  it('mode-switch tools and their names (T)', () => {
    expect([...HAS_MODE].sort()).toEqual(['combine', 'exponent', 'incdec', 'subtractor']);
    expect([...ORDERED].sort()).toEqual(['combine', 'exponent', 'subtractor']);
    expect(modeName('subtractor', 0)).toBe('A − B');
    expect(modeName('subtractor', 1)).toMatch(/^B − A/);
    expect(modeName('combine', 1)).toBe('B, A');
    expect(modeName('exponent', 0)).toBe('A ^ B');
    expect(modeName('exponent', 1)).toBe('B ^ A');
    expect(modeName('incdec', 1)).toBe('−1');
    expect(TOOL_INFO.incdec.label).toBe('+1 / −1');
  });
});

describe('the live equation on two-input machines (approved: 64 − 3 should read 64 − 3)', () => {
  const text = (p: { parts: [string, string][] }) => p.parts.map((x) => x[0]).join('');
  it('subtractor shows A − B in working order, and B − A when flipped', () => {
    expect(text(equationParts('subtractor', 0, 64, 3, null, 99))).toBe('64 − 3 = 61');
    expect(text(equationParts('subtractor', 1, 64, 3, null, 99))).toBe('3 − 64 = −61');
  });
  it('empty pins show their letter; combine uses → ; exponent and factorial (1.1) show when they wait', () => {
    expect(text(equationParts('subtractor', 0, null, null, null, 99))).toBe('A − B');
    expect(text(equationParts('subtractor', 1, 5, null, null, 99))).toBe('B − 5');
    expect(text(equationParts('combine', 0, 1, 1, null, 99))).toBe('1 ‖ 1 → 11');
    expect(text(equationParts('exponent', 0, 5, 2, null, 99))).toBe('5 ^ 2 = 25');
    expect(text(equationParts('exponent', 1, 5, 2, null, 99))).toBe('2 ^ 5 = 32');
    expect(text(equationParts('exponent', 0, 9, 9, null, 99))).toBe('9 ^ 9 → 99');
    expect(text(equationParts('exponent', 0, 5, -1, null, 99))).toContain('WAITS');
    expect(text(equationParts('factorial', 0, 4, null, null, 99))).toBe('4! = 24');
    expect(text(equationParts('factorial', 0, -4, null, null, 99))).toContain('WAITS');
  });
});

describe('new tools on the floor', () => {
  it('Combine 1 and 2 gives 12; T flips it to 21', () => {
    const { w, m, sink } = rig('combine', 1, 2);
    expect(new Set(seen(w, sink, 8))).toEqual(new Set([12]));
    w.toggleMode(m);
    seen(w, sink, 3);
    expect(new Set(seen(w, sink, 8))).toEqual(new Set([21]));
  });
  it('Root, Mirror and +1/−1 on a line', () => {
    const ds = conv('root', 47); expect(new Set(seen(ds.w, ds.sink, 8))).toEqual(new Set([2]));
    const d99 = conv('root', 99); expect(new Set(seen(d99.w, d99.sink, 8))).toEqual(new Set([9]));
    const d = conv('mirror', 37); expect(new Set(seen(d.w, d.sink, 8))).toEqual(new Set([73]));
    const i = conv('incdec', 8); expect(new Set(seen(i.w, i.sink, 8))).toEqual(new Set([9]));
    i.w.toggleMode(i.m); seen(i.w, i.sink, 3);
    expect(new Set(seen(i.w, i.sink, 8))).toEqual(new Set([7]));
  });
  it('Repeater: every number comes out twice, at double the rate, and stays raw (it is not a tool)', () => {
    const plain = fresh(); plain.unlockAll();
    put(plain, 'well5', 20, 24, 0); line(plain, 20, 23, 0, 3); line(plain, 20, 20, 0, 1);
    const s0 = put(plain, 'sink', 20, 19, 0);
    const { w, m, sink } = conv('repeater', 5);
    const n0 = (() => { run(plain, 20); return s0.value; })();
    const got = seen(w, sink, 20);
    expect(new Set(got)).toEqual(new Set([5]));
    expect(sink.value).toBeGreaterThanOrEqual(2 * n0 - 3);
    expect(m.am || m.om).toBe(false); // a raw well number stays raw
  });
  it('Repeater keeps the tool-made flag: an adder result repeated still counts as made', () => {
    const w = fresh(); w.unlockAll();
    put(w, 'well2', 17, 20, 1); line(w, 18, 20, 1, 2);
    put(w, 'well3', 23, 20, 3); line(w, 22, 20, 3, 2);
    put(w, 'adder', 20, 20, 0);
    const rp = put(w, 'repeater', 20, 19, 0);
    line(w, 20, 18, 0, 2);
    let madeSeen = 0, rawSeen = 0;
    for (let i = 0; i < 60 * 10; i++) {
      w.step();
      const t = w.get(20, 17)!.token;
      if (t) { if (t.m) madeSeen++; else rawSeen++; }
    }
    expect(madeSeen).toBeGreaterThan(0);
    expect(rawSeen).toBe(0);
    expect(rp.type).toBe('repeater');
  });
});

describe('Shift + right-click: delete a whole trace line', () => {
  it('takes the line both ways from the clicked square and stops at machines, keeping them', () => {
    const w = fresh(); w.unlockAll();
    put(w, 'well4', 10, 10, 1);
    line(w, 11, 10, 1, 4);            // 11..14 → adder at 15
    const ad = put(w, 'adder', 15, 10, 0);
    line(w, 15, 9, 0, 3);             // out of the adder, up
    put(w, 'well1', 15, 12, 0); line(w, 15, 11, 0, 1); // into the adder's back
    expect(w.beltLine(13, 10).map((b) => b.x).sort()).toEqual([11, 12, 13, 14]);
    expect(w.removeBeltLine(12, 10)).toBe(4);
    for (let x = 11; x <= 14; x++) expect(w.get(x, 10)).toBeUndefined();
    expect(w.get(15, 10)).toBe(ad);       // the junction stays
    expect(w.get(10, 10)!.type).toBe('well');
    expect(w.get(15, 9)!.type).toBe('belt'); // the line on the other side of the machine stays
    expect(w.get(15, 11)!.type).toBe('belt');
  });
  it('follows turns, stops at a splitter, and does nothing on a non-trace square', () => {
    const w = fresh(); w.unlockAll();
    w.place('belt', 5, 5, 1, 3, true); w.place('belt', 6, 5, 2, 3, true); w.place('belt', 6, 6, 2, 0, true);
    put(w, 'splitter', 6, 7, 2);
    w.place('belt', 5, 7, 3, 1, true);
    expect(w.beltLine(5, 5).length).toBe(3);
    expect(w.removeBeltLine(5, 7)).toBe(1);
    expect(w.removeBeltLine(6, 7)).toBe(0);
    expect(w.get(6, 7)!.type).toBe('splitter');
  });
});

describe('sandbox corners and settings', () => {
  it('a sandbox with every tool hides the corner goals; "earn at corners" shows them', () => {
    const w = new World(3); w.setupSandbox({ ...DEFAULT_SANDBOX });
    expect(w.cornersShown).toBe(false);
    const e = new World(3); e.setupSandbox({ ...DEFAULT_SANDBOX, tools: 'corners' });
    expect(e.cornersShown).toBe(true);
  });

  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    };
  });
  afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });
  const KEY = 'numberz.settings.v1';

  it('UI size: new players get NORMAL (1.25); 0.4 sizes keep their size under the new names', () => {
    expect(loadSettings().uiScale).toBe(1.25);
    expect(DEFAULT_SETTINGS.uiScale).toBe(1.25);
    for (const [old, now] of [[1, 1], [1.25, 1.25], [1.5, 1.5], [3, 1.25]] as const) {
      store.set(KEY, JSON.stringify({ uiScale: old }));
      expect(loadSettings().uiScale).toBe(now); // 0.4 Normal 1.0 = 0.5 Small, Large 1.25 = Normal, X-Large 1.5 = Large
    }
  });
  it('the folded goals panel is saved and reloaded; junk reads as open (0.7: folded by default)', () => {
    expect(loadSettings().goalsCollapsed).toBe(true);
    { const s0 = loadSettings(); s0.goalsCollapsed = false; saveSettings(s0); }
    expect(loadSettings().goalsCollapsed).toBe(false);
    const s = loadSettings(); s.goalsCollapsed = true; saveSettings(s);
    expect(loadSettings().goalsCollapsed).toBe(true);
    store.set(KEY, JSON.stringify({ goalsCollapsed: 'yes' }));
    expect(loadSettings().goalsCollapsed).toBe(false);
  });
});
