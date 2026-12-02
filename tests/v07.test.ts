/**
 * v0.7: glitches (wells renamed in the game), the Stage 1 "?" start with the 0 above the CPU, the glitch draw-out,
 * the password, the hidden calculator (= = =), short tooltips, the folded panels and the 0.6 → 0.7 save.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TOOL_INFO, TOOL_ORDER, World } from '../src/game/world';
import { DEFAULT_SANDBOX, STAGES, ZERO_GLITCH, generateWells, inZeroZone, zeroRing } from '../src/game/board';
import { DrawOut, digitCells, planAll } from '../src/game/drawout';
import { Input, lockSentence, type InputHooks } from '../src/game/input';
import { Camera } from '../src/game/camera';
import { checkPassword, grantAccess, hasAccess, ACCESS_KEY } from '../src/game/access';
import { evaluate, tripleTap } from '../src/game/calc';
import { deserialize, serialize } from '../src/game/save';
import { DEFAULT_SETTINGS } from '../src/game/settings';
import { path, run } from './helpers';
import type { Building } from '../src/game/types';

const glitches = (w: World) => [...w.buildings].filter((b) => b.type === 'well');
const adj = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;

describe('Stage 1 start: "?" glitches and the 0 above the CPU', () => {
  it('the 0 sits straight above the CPU; every other glitch is a hidden "?" that pours nothing', () => {
    const w = new World(4242);
    const zero = w.get(ZERO_GLITCH.x, ZERO_GLITCH.y)!;
    expect(zero.type).toBe('well');
    expect(zero.value).toBe(0);
    expect(zero.x).toBeGreaterThanOrEqual(w.hub.x - 1);
    expect(zero.x).toBeLessThanOrEqual(w.hub.x + w.hub.size);
    expect(zero.y).toBeLessThan(w.hub.y);
    const others = glitches(w).filter((b) => b !== zero);
    expect(others.every((b) => w.glitchHidden(b))).toBe(true);
    expect(w.glitchHidden(zero)).toBe(false);
    run(w, 5);
    expect(others.every((b) => b.out === null)).toBe(true);
    for (const b of w.buildings) if (b.token && b.token.src !== undefined) expect(b.token.src).toBe(zero.id);
  });
  it('a rectangle "0" of 0s loops round the 0-glitch, its tail pointing straight down at pin L1', () => {
    const w = new World(77);
    const cells = zeroRing();
    for (const [x, y] of cells) { const b = w.get(x, y)!; expect(b.type).toBe('belt'); expect(b.token?.v).toBe(0); expect(b.token?.m).toBe(false); }
    const [tx, ty] = cells[cells.length - 1];
    const tail = w.get(tx, ty)!;
    expect(tail.dir).toBe(2); // down
    const pin = w.pins[0];
    expect(tx).toBe(pin.x); // the same column as pin L1
    // the loop goes all the way round the glitch
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    expect(Math.min(...xs)).toBeLessThan(ZERO_GLITCH.x); expect(Math.max(...xs)).toBeGreaterThan(ZERO_GLITCH.x);
    expect(Math.min(...ys)).toBeLessThan(ZERO_GLITCH.y); expect(Math.max(...ys)).toBeGreaterThan(ZERO_GLITCH.y);
  });
  it('continuing the 0 stream down into the pin switches the CPU on and reveals every glitch', () => {
    const w = new World(4242);
    const [tx, ty] = zeroRing()[zeroRing().length - 1];
    const pin = w.pins[0];
    const pts: [number, number][] = [];
    for (let y = ty + 1; y < pin.y; y++) pts.push([tx, y]);
    path(w, pts, 0);
    run(w, 25);
    expect(w.cornersOn).toBe(true);
    expect(w.liveNow[0]).toBe(true);
    expect(glitches(w).some((b) => w.glitchHidden(b))).toBe(false);
    expect(w.has('adder')).toBe(true);
  });
  it('the stage keeps its glitch numbers; no other glitch lands in the 0\'s space; spacing still holds', () => {
    for (const seed of [1, 2, 3, 4242, 99999]) {
      const ws = generateWells(seed, 1);
      expect(ws.map((g) => g.value).sort((a, b) => a - b)).toEqual(STAGES[0].wells);
      expect(ws.filter((g) => g.value === 0)).toEqual([{ ...ZERO_GLITCH, value: 0 }]);
      for (const g of ws) if (g.value !== 0) expect(inZeroZone(g.x, g.y)).toBe(false);
      for (const a of ws) for (const b of ws) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('glitch draw-out: every glitch draws its own number as a trace', () => {
  it('digit strokes: one unbroken stroke per digit, no square twice, 3×5 small / 5×9 big', () => {
    for (let d = 0; d <= 9; d++) for (const s of [1, 2]) {
      const c = digitCells(d, s);
      expect(new Set(c.map((p) => p.join())).size, `${d}`).toBe(c.length);
      for (let i = 1; i < c.length; i++) expect(adj(c[i - 1], c[i]), `${d} step ${i}`).toBe(true);
      const w = Math.max(...c.map((p) => p[0])) + 1, h = Math.max(...c.map((p) => p[1])) + 1;
      expect(h).toBe(4 * s + 1);
      // v0.8: the 4 (staircase + crossbar) is 2s+2 wide and the big 7's slant is 7 wide; the rest stay 3 / 5
      expect(w).toBeLessThanOrEqual(d === 4 ? 2 * s + 2 : d === 7 && s === 2 ? 7 : 2 * s + 1);
    }
    // 8 uses all seven segments of the small digit; 0 is a closed-looking rectangle (its end touches its start)
    expect(digitCells(8, 1)).toHaveLength(13);
    const z = digitCells(0, 1);
    expect(adj(z[0], z[z.length - 1])).toBe(true);
  });
  it('a new sandbox: digits leave each glitch from one side, on free floor, never touching anything else', () => {
    const w = new World(31337); w.setupSandbox(DEFAULT_SANDBOX);
    const gs = glitches(w);
    const plan = planAll(w, gs);
    expect(plan.length).toBeGreaterThanOrEqual(Math.ceil(gs.length * 0.75));
    const all = new Map<string, number>();
    plan.forEach((st, k) => {
      expect(adj(st.cells[0], [st.glitch.x, st.glitch.y])).toBe(true);
      expect(st.glitch.value).toBe(st.glitch.value);
      for (const c of st.cells) { expect(w.get(c[0], c[1])).toBeUndefined(); all.set(c.join(), k); }
    });
    // different digits never touch
    for (const [key, k] of all) {
      const [x, y] = key.split(',').map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const o = all.get(`${x + dx},${y + dy}`); if (o !== undefined) expect(o).toBe(k); }
    }
  });
  it('the animation lays the digits over time; finish() lays the rest at once; every square holds the glitch\'s raw number', () => {
    const w = new World(31337); w.setupSandbox(DEFAULT_SANDBOX);
    const d = new DrawOut(w, glitches(w));
    const total = d.strokes.reduce((a, s) => a + s.cells.length, 0);
    d.update(0.5);
    expect(d.laid).toBeGreaterThan(0);
    expect(d.laid).toBeLessThan(total);
    expect(d.duration).toBeLessThan(5);
    d.finish();
    expect(d.laid).toBe(total);
    expect(d.finished).toBe(true);
    for (const st of d.strokes) for (const [x, y] of st.cells) {
      const b = w.get(x, y)!;
      expect(b.type).toBe('belt');
      expect(b.token?.v).toBe(st.glitch.value);
      expect(b.token?.m).toBe(false);
    }
    // the glitch takes the digit's side as an active output, and the full digit just waits (a dead end)
    run(w, 3);
    for (const st of d.strokes) expect(st.glitch.outs.length).toBe(1);
    for (const st of d.strokes) for (const [x, y] of st.cells) expect(w.get(x, y)!.token?.v).toBe(st.glitch.value);
  });
  it('the streams are ordinary traces: Shift + right-click (a whole line) deletes a digit', () => {
    const w = new World(31337); w.setupSandbox(DEFAULT_SANDBOX);
    const d = new DrawOut(w, glitches(w)); d.finish();
    const st = d.strokes[0];
    const n = w.removeBeltLine(st.cells[0][0], st.cells[0][1]);
    expect(n).toBe(st.cells.length);
    for (const [x, y] of st.cells) expect(w.get(x, y)).toBeUndefined();
    expect(w.buildings.has(st.glitch)).toBe(true);
  });
  it('a digit stops if the player builds on its path while it is being drawn', () => {
    const w = new World(31337); w.setupSandbox(DEFAULT_SANDBOX);
    const d = new DrawOut(w, glitches(w));
    const st = d.strokes[0];
    const [bx, by] = st.cells[5];
    w.place('belt', bx, by, 0, 2, true);
    d.finish();
    expect(w.get(st.cells[6][0], st.cells[6][1])).toBeUndefined();
  });
  it('story stages 2 and 3 have room for most digits too', () => {
    for (const stage of [2, 3]) for (const seed of [5, 2026, 4242]) {
      const w = new World(seed, stage);
      const gs = glitches(w);
      expect(planAll(w, gs).length, `stage ${stage} seed ${seed}`).toBeGreaterThanOrEqual(Math.ceil(gs.length * 0.7));
    }
  });
  it('Stage 1 after the switch-on: the other glitches draw out (the 0 already has its loop)', () => {
    const w = new World(4242);
    w.cornersOn = true; w.refreshUnlocks();
    const gs = glitches(w).filter((b) => b.value !== 0);
    const plan = planAll(w, gs);
    expect(plan.length).toBeGreaterThanOrEqual(8);
    for (const st of plan) for (const c of st.cells) expect(zeroRing().some((z) => z[0] === c[0] && z[1] === c[1])).toBe(false);
  });
});

describe('password, calculator, tooltips, panels', () => {
  it('the password is "Sunday" (spaces at the ends are ignored) and is remembered', () => {
    expect(checkPassword('Sunday')).toBe(true);
    expect(checkPassword('  Sunday ')).toBe(true);
    expect(checkPassword('sunday')).toBe(false);
    expect(checkPassword('')).toBe(false);
    const store = new Map<string, string>();
    const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    expect(hasAccess(fake)).toBe(false);
    grantAccess(fake);
    expect(store.get(ACCESS_KEY)).toBe('ok');
    expect(hasAccess(fake)).toBe(true);
  });
  it('the calculator works out + − × ÷ and brackets safely', () => {
    expect(evaluate('2+3×4')).toBe(14);
    expect(evaluate('(2+3)×4')).toBe(20);
    expect(evaluate('9÷2')).toBe(4.5);
    expect(evaluate('7−10')).toBe(-3);
    expect(evaluate('−(3+4)')).toBe(-7);
    expect(evaluate('1/0')).toBeNull();
    expect(evaluate('2+')).toBeNull();
    expect(evaluate('alert(1)')).toBeNull();
    expect(evaluate('0.1+0.2')).toBe(0.3);
  });
  it('= pressed three times within a second opens it (two zoom steps undone); slower presses just zoom', () => {
    const times: number[] = [];
    expect(tripleTap(times, 0)).toBe(false); expect(tripleTap(times, 300)).toBe(false); expect(tripleTap(times, 700)).toBe(true);
    const slow: number[] = [];
    expect([0, 800, 1600, 2400].map((t) => tripleTap(slow, t))).toEqual([false, false, false, false]);
  });
  it('tool descriptions are one short line; locked tools say what to feed where', () => {
    for (const t of TOOL_ORDER) {
      expect(TOOL_INFO[t].desc.length, t).toBeLessThanOrEqual(60);
      expect(TOOL_INFO[t].desc).not.toMatch(/well/i);
    }
    expect(lockSentence('repeater')).toBe('feed 64 ×10 to the bottom-right corner');
    expect(lockSentence('multiplier')).toBe('feed any even ×5 to the top-left corner');
    expect(lockSentence('adder')).toBe('finish Level 1');
  });
  it('a new game starts with the stage goals folded; the corner panel has its own fold setting', () => {
    expect(DEFAULT_SETTINGS.goalsCollapsed).toBe(true);
    expect(DEFAULT_SETTINGS.cornersCollapsed).toBe(false);
  });
});

describe('= = = in the game: hotkey wiring', () => {
  const listeners: unknown[] = [];
  beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: (...a: unknown[]) => listeners.push(a) }; });
  afterAll(() => { delete (globalThis as { window?: unknown }).window; vi.restoreAllMocks(); });
  function rig() {
    const w = new World(5); w.unlockAll();
    const calls: string[] = [];
    const hooks: InputHooks = {
      onEdit: () => {}, onDenied: () => {}, togglePause: () => {}, toggleHelp: () => {}, closeOverlays: () => true, isModalOpen: () => false,
      onMode: () => {}, openCalc: () => calls.push('calc'),
    };
    const cam = new Camera();
    const input = new Input({ addEventListener: () => {} } as unknown as HTMLCanvasElement, cam, () => w, hooks);
    const press = (key: string) => (input as unknown as { key(e: unknown): void }).key({ key, target: {}, preventDefault: () => {} });
    return { cam, calls, press, input };
  }
  it('three quick = open the calculator and leave the zoom as it was; it picks no tool', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { cam, calls, press, input } = rig();
    const s0 = cam.scale;
    press('='); now += 200; press('='); expect(cam.scale).toBeGreaterThan(s0); now += 200; press('=');
    expect(calls).toEqual(['calc']);
    expect(cam.scale).toBe(s0);
    expect(input.tool).toBeNull();
    now += 5000; press('='); now += 1500; press('='); now += 1500; press('=');
    expect(calls).toEqual(['calc']);
  });
});

describe('0.6 → 0.7 saves', () => {
  it('a 0.6 (v5) stage-1 save keeps its own glitch layout (the 0 is not moved under the player\'s traces)', () => {
    const w = new World(4242);
    const data = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    data.version = 5;
    data.buildings = [];
    // pretend the 0.6 board had the 0 somewhere else
    const z = data.wells.find((g: { v: number }) => g.v === 0);
    z.x = 15; z.y = 15;
    const w1 = deserialize(data);
    expect(w1.get(15, 15)?.value).toBe(0);
    expect(w1.get(ZERO_GLITCH.x, ZERO_GLITCH.y)).toBeUndefined();
    expect([...w1.buildings].filter((b) => b.type === 'belt')).toHaveLength(0); // no 0-loop drawn into an old board
  });
  it('a 0.7 save round-trips the 0 loop (and a deleted loop stays deleted)', () => {
    const w = new World(4242);
    const w1 = deserialize(JSON.parse(JSON.stringify(serialize(w, new Camera()))));
    expect(zeroRing().every(([x, y]) => w1.get(x, y)?.type === 'belt')).toBe(true);
    const [x0, y0] = zeroRing()[0];
    w1.removeBeltLine(x0, y0);
    const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w1, new Camera()))));
    expect([...w2.buildings].filter((b: Building) => b.type === 'belt')).toHaveLength(0);
  });
});
