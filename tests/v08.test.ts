/**
 * v0.8: white glitches, the new 4 and 7 (grow up from the glitch), more space between glitches, undo / redo,
 * the exact Q copy, scoring (time / parts / area → stars, personal bests) and the 0.7 → 0.8 save.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { World } from '../src/game/world';
import { DEFAULT_SANDBOX, STAGE_DATA, STAGES, generateWells, ringFor, sandboxWells, zeroRing } from '../src/game/board';
import { GROW_UP, digitCells, planAll } from '../src/game/drawout';
import { Input, type InputHooks } from '../src/game/input';
import { Camera } from '../src/game/camera';
import { UNDO_LIMIT, UndoHistory, layoutOf } from '../src/game/undo';
import { SCORES_KEY, bestKey, chainOf, footprint, fmtTime, loadBests, parFor, recordBest, scoreLevel, starsFor, type LevelScore } from '../src/game/score';
import { deserialize, serialize } from '../src/game/save';
import { GLITCH_WHITE } from '../src/game/render';
import { fresh, line, path, run } from './helpers';
import stages from '../src/data/stages.json';

const glitches = (w: World) => [...w.buildings].filter((b) => b.type === 'well');
const adj = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

describe('white glitches', () => {
  it('glitch tiles are drawn in pure white (streams keep their number colours)', () => {
    expect(GLITCH_WHITE).toBe('#ffffff');
  });
});

describe('the new 4 and 7', () => {
  it('4: up the right side, a staircase down-left, then the crossbar to the right; one unbroken stroke', () => {
    for (const s of [1, 2]) {
      const c = digitCells(4, s);
      const W = 2 * s + 2, H = 4 * s + 1;
      expect(new Set(c.map((p) => p.join())).size).toBe(c.length);
      for (let i = 1; i < c.length; i++) expect(adj(c[i - 1], c[i])).toBe(true);
      expect(c[0]).toEqual([W - 1, H - 1]); // starts at the bottom of the upright (next to the glitch below)
      // the upright: the whole right column, bottom to top
      for (let y = 0; y < H; y++) expect(c[H - 1 - y]).toEqual([W - 1, y]);
      // then the stroke moves left and down (a staircase) until it reaches the left edge
      const afterUp = c.slice(H);
      const leftIdx = afterUp.findIndex((p) => p[0] === 0);
      expect(leftIdx).toBeGreaterThan(0);
      for (let i = 1; i <= leftIdx; i++) {
        expect(afterUp[i][0]).toBeLessThanOrEqual(afterUp[i - 1][0]);
        expect(afterUp[i][1]).toBeGreaterThanOrEqual(afterUp[i - 1][1]);
      }
      // then a straight crossbar to the right, ending beside the upright
      const barY = c[c.length - 1][1];
      const bar = afterUp.slice(leftIdx).filter((p) => p[1] === barY);
      expect(bar[0][0]).toBe(0);
      expect(bar).toHaveLength(W - 1);
      expect(bar[bar.length - 1][0]).toBe(W - 2);
      expect(bar[0][1]).toBeLessThan(H - 1); // the bar crosses above the bottom, so it reads as a 4
    }
  });
  it('7: from the bottom a slant up to the right, up to the top, then a flat top bar to the left', () => {
    for (const s of [1, 2]) {
      const c = digitCells(7, s);
      const H = 4 * s + 1;
      expect(new Set(c.map((p) => p.join())).size).toBe(c.length);
      for (let i = 1; i < c.length; i++) expect(adj(c[i - 1], c[i])).toBe(true);
      expect(c[0]).toEqual([0, H - 1]); // bottom-left: right next to the glitch below
      const W = Math.max(...c.map((p) => p[0])) + 1;
      const top = c.filter((p) => p[1] === 0);
      expect(top).toHaveLength(W); // a full flat bar along the top
      expect(c[c.length - 1]).toEqual([0, 0]);
      // the slant: x never goes back left and y never goes back down until the top bar
      const firstTop = c.findIndex((p) => p[1] === 0);
      for (let i = 1; i <= firstTop; i++) { expect(c[i][0]).toBeGreaterThanOrEqual(c[i - 1][0]); expect(c[i][1]).toBeLessThanOrEqual(c[i - 1][1]); }
      const xsBelow = new Set(c.slice(0, firstTop).map((p) => p[0]));
      expect(xsBelow.size).toBeGreaterThan(1); // a real slant, not a straight upright
    }
  });
  it('4 and 7 grow up from a glitch below them', () => {
    expect([...GROW_UP].sort()).toEqual([4, 7]);
    let n = 0, below = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const w = new World(seed); w.setupSandbox({ ...DEFAULT_SANDBOX, wells: 24 });
      for (const st of planAll(w, glitches(w))) {
        const dig = Math.abs(st.glitch.value) % 10;
        if (!GROW_UP.has(dig)) continue;
        n++;
        const [x, y] = st.cells[0];
        if (x === st.glitch.x && y === st.glitch.y - 1) below++;
      }
    }
    expect(n).toBeGreaterThan(5);
    expect(below / n).toBeGreaterThan(0.8);
  });
});

describe('more space between glitches', () => {
  it('spacing is 8 squares (story and sandbox), and the ring widens on crowded boards', () => {
    expect(STAGE_DATA.wellSpacing).toBe(8);
    expect(ringFor(6, 40)).toBeGreaterThan(ringFor(6, 12));
  });
  it('story boards: glitches at least 8 apart; digits drawn for nearly every glitch', () => {
    let total = 0, drawn = 0;
    for (const stage of [1, 2, 3]) for (const seed of [11, 22, 33, 44, 55]) {
      const ws = generateWells(seed, stage);
      for (const a of ws) for (const b of ws) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), `s${stage} seed ${seed}`).toBeGreaterThanOrEqual(8);
      const w = new World(seed);
      if (stage > 1) { w.stage = stage; w.setupStage(stage); }
      const gs = glitches(w);
      total += gs.length; drawn += planAll(w, gs).length;
    }
    expect(drawn / total).toBeGreaterThan(0.97);
  });
  it('big sandboxes (40 glitches): still spaced, and ≥ 97% draw their digit', () => {
    let total = 0, drawn = 0;
    for (const seed of [5, 6, 7, 8]) {
      const cfg = { ...DEFAULT_SANDBOX, hub: 8, wells: 40 };
      const ws = sandboxWells(seed, cfg);
      expect(ws).toHaveLength(40);
      const w = new World(seed); w.setupSandbox(cfg);
      const gs = glitches(w);
      total += gs.length; drawn += planAll(w, gs).length;
    }
    expect(drawn / total).toBeGreaterThan(0.97);
  });
});

describe('undo / redo', () => {
  const step = (h: UndoHistory, w: World, fn: () => void) => { h.begin(w); fn(); h.commit(w); };
  it('undo takes back a placed machine, redo puts it back', () => {
    const w = fresh(); w.unlockAll(); const h = new UndoHistory();
    step(h, w, () => w.place('adder', 30, 30, 1, undefined, true));
    expect(w.get(30, 30)?.type).toBe('adder');
    expect(h.undo(w)).toBeGreaterThan(0);
    expect(w.get(30, 30)).toBeUndefined();
    expect(h.redo(w)).toBeGreaterThan(0);
    expect(w.get(30, 30)?.type).toBe('adder');
    expect(w.get(30, 30)?.dir).toBe(1);
  });
  it('undo brings back deleted parts, a whole deleted trace line, a rotation and a T mode switch', () => {
    const w = fresh(); w.unlockAll(); const h = new UndoHistory();
    step(h, w, () => line(w, 20, 20, 2, 6));
    step(h, w, () => w.place('subtractor', 20, 26, 2, undefined, true));
    const before = layoutOf(w);
    step(h, w, () => w.removeAt(20, 26));
    step(h, w, () => w.removeBeltLine(20, 22));
    expect(w.get(20, 22)).toBeUndefined();
    const sub = () => w.get(20, 26);
    h.undo(w); expect(w.get(20, 22)?.type).toBe('belt');
    h.undo(w); expect(sub()?.type).toBe('subtractor');
    expect(layoutOf(w)).toEqual(before);
    step(h, w, () => w.rotateAt(20, 26)); expect(sub()!.dir).not.toBe(2);
    step(h, w, () => w.toggleMode(sub()!)); expect(w.modeOf(sub()!)).toBe(1);
    h.undo(w); expect(w.modeOf(sub()!)).toBe(0);
    h.undo(w); expect(sub()!.dir).toBe(2);
  });
  it(`keeps the last ${UNDO_LIMIT} steps`, () => {
    const w = fresh(); w.unlockAll(); const h = new UndoHistory();
    expect(UNDO_LIMIT).toBe(50);
    let placed = 0;
    for (let y = 2; placed < 60 && y < 200; y += 2) for (let x = 2; placed < 60 && x < 200; x += 2) {
      if (w.get(x, y)) continue;
      step(h, w, () => { if (w.place('belt', x, y, 1, 3, true)) placed++; });
    }
    expect(placed).toBe(60);
    expect(h.size).toBe(50);
    let n = 0; while (h.undo(w) > 0) n++;
    expect(n).toBe(50);
    expect([...w.buildings].filter((b) => b.type === 'belt')).toHaveLength(10);
  });
  it('digits the game drew are not in the history (undo never removes them)', () => {
    const w = new World(31337); w.setupSandbox(DEFAULT_SANDBOX);
    const h = new UndoHistory();
    for (const st of planAll(w, glitches(w))) w.drawStroke(st.glitch, st.cells);
    const autos = [...w.buildings].filter((b) => b.auto).length;
    expect(autos).toBeGreaterThan(20);
    expect(h.undo(w)).toBe(0);
    expect([...w.buildings].filter((b) => b.auto).length).toBe(autos);
  });
  it('a new board starts a fresh history; numbers and goals are untouched by undo', () => {
    const w = fresh(); w.unlockAll(); const h = new UndoHistory();
    step(h, w, () => w.place('adder', 30, 30, 1, undefined, true));
    const w2 = fresh(9); w2.unlockAll();
    expect(h.canUndoOn(w2)).toBe(false);
    expect(h.undo(w2)).toBe(0);
    const reached = w.reached;
    expect(h.undo(fresh())).toBe(0);
    expect(w.reached).toBe(reached);
  });
});

describe('hotkeys: Ctrl+Z / Ctrl+Y, Q copies exactly', () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: () => {} }; });
  afterAll(() => { delete (globalThis as { window?: unknown }).window; });
  function rig() {
    const w = fresh(); w.unlockAll();
    const calls: string[] = [];
    const hooks: InputHooks = {
      onEdit: () => {}, onDenied: () => {}, togglePause: () => {}, toggleHelp: () => {}, closeOverlays: () => true, isModalOpen: () => false,
      openRouter: () => {}, onMode: (m) => calls.push(m), onUndo: (k, ok) => calls.push(`${k}:${ok}`),
    };
    const input = new Input({ addEventListener: () => {} } as unknown as HTMLCanvasElement, new Camera(), () => w, hooks);
    const press = (key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean } = {}) =>
      (input as unknown as { key(e: unknown): void }).key({ key, target: {}, preventDefault: () => {}, ...mods });
    return { w, input, calls, press };
  }
  it('Ctrl+Z undoes (and does not pick Root); Ctrl+Y and Ctrl+Shift+Z redo', () => {
    const { w, input, calls, press } = rig();
    input.history.begin(w); w.place('adder', 30, 30, 1, undefined, true); input.history.commit(w);
    press('z', { ctrlKey: true });
    expect(input.tool).toBeNull();
    expect(w.get(30, 30)).toBeUndefined();
    press('y', { ctrlKey: true }); expect(w.get(30, 30)?.type).toBe('adder');
    press('z', { ctrlKey: true }); press('Z', { ctrlKey: true, shiftKey: true }); expect(w.get(30, 30)?.type).toBe('adder');
    expect(calls).toEqual(['undo:true', 'redo:true', 'undo:true', 'redo:true']);
    press('z'); expect(input.tool).toBe('root'); // plain Z is still Root
  });
  it('R and T on a machine are undoable', () => {
    const { w, input, press } = rig();
    const b = w.place('divider', 30, 30, 1, undefined, true)!;
    input.hover = [30, 30];
    press('r'); expect(b.dir).toBe(2);
    press('t'); expect(w.modeOf(b)).toBe(1);
    expect(input.undo()).toBe(true); expect(w.modeOf(b)).toBe(0);
    expect(input.undo()).toBe(true); expect(b.dir).toBe(1);
  });
  it('Q copies the tool, its facing, its T mode and a router\'s filters', () => {
    const { w, input, calls, press } = rig();
    const s = w.place('subtractor', 30, 30, 2, undefined, true)!;
    w.toggleMode(s);
    input.hover = [30, 30]; press('q');
    expect(input.tool).toBe('subtractor');
    expect(input.rot).toBe(2);
    expect(input.placeMode.subtractor).toBe(1);
    expect(calls.at(-1)).toMatch(/COPIED SUBTRACT/);
    const r = w.place('router', 34, 30, 3, undefined, true)!;
    w.setFilter(r, 0, 5); w.setFilter(r, 2, 7);
    input.hover = [34, 30]; press('q');
    expect(input.tool).toBe('router'); expect(input.rot).toBe(3);
    expect(input.placeFilters).toEqual([...r.filters]);
    (input as unknown as { placeChip(x: number, y: number): void }).placeChip(38, 30);
    const r2 = w.get(38, 30)!;
    expect(r2.type).toBe('router'); expect(r2.dir).toBe(3); expect(r2.filters).toEqual(r.filters);
  });
});

describe('scoring', () => {
  it('stars: 1 for live, 2 for par on any two, 3 for par on all three', () => {
    const par = { time: 60, parts: 20, area: 100 };
    expect(starsFor({ time: 50, parts: 10, area: 90 }, par)).toBe(3);
    expect(starsFor({ time: 61, parts: 20, area: 100 }, par)).toBe(2);
    expect(starsFor({ time: 61, parts: 21, area: 100 }, par)).toBe(1);
    expect(starsFor({ time: 999, parts: 999, area: 999 }, par)).toBe(1);
  });
  it('parts = the traces and machines feeding the pin (not game-drawn ones); area = their rectangle', () => {
    const w = fresh(); w.unlockAll();
    const p = w.pins[0];
    expect(chainOf(w, 0)).toHaveLength(0);
    // a trace of 5 into pin 0, and a stray trace elsewhere that feeds nothing
    const ox = p.x + (p.side === 1 ? 1 : p.side === 3 ? -1 : 0), oy = p.y + (p.side === 2 ? 1 : p.side === 0 ? -1 : 0);
    const inward = ((p.side + 2) % 4) as 0 | 1 | 2 | 3;
    const back = p.side;
    for (let i = 4; i >= 0; i--) w.place('belt', ox + [0, 1, 0, -1][back] * i, oy + [-1, 0, 1, 0][back] * i, inward, back, true);
    line(w, 5, 5, 1, 4);
    const ch = chainOf(w, 0);
    expect(ch).toHaveLength(5);
    expect(footprint(ch)).toBe(5);
    ch[4].auto = true;
    expect(scoreLevel(w, 0).parts).toBe(4);
  });
  it('par is worked out from the board (more distance → bigger par); time par = 30 s + 3 s per part', () => {
    const w = new World(4242); w.revealWells();
    const par = parFor(w, 0);
    expect(par.parts).toBeGreaterThan(0);
    expect(par.time).toBe(30 + 3 * par.parts);
    w.goalMachines[0] = 3;
    expect(parFor(w, 0).parts).toBeGreaterThan(par.parts);
  });
  it('a level is scored once, the first time its stream goes live, with time since it opened', () => {
    const w = new World(4242);
    const ring = zeroRing();
    const [tx, ty] = ring[ring.length - 1];
    const pin = w.pins[0];
    run(w, 10); // ten seconds of thinking
    const pts: [number, number][] = [];
    for (let y = ty + 1; y < pin.y; y++) pts.push([tx, y]);
    path(w, pts, 0);
    const got: LevelScore[] = [];
    for (let t = 0; t < 60 * 25; t++) { w.step(); for (const e of w.events) if (e.kind === 'scored') got.push(e.score); w.events.length = 0; }
    expect(got).toHaveLength(1);
    expect(got[0].level).toBe(1);
    expect(got[0].time).toBeGreaterThanOrEqual(10);
    expect(got[0].parts).toBe(pts.length); // the 0 loop the game drew doesn't count
    expect(got[0].stars).toBeGreaterThanOrEqual(1);
    expect(w.scored[0]).toBe(true);
  });
  it('personal bests: each measure kept on its own, NEW flags, saved under numberz.scores.v1', () => {
    const s = mem();
    const par = { time: 60, parts: 10, area: 50 };
    const a: LevelScore = { level: 1, goal: 3, time: 40, parts: 12, area: 30, par, stars: 2 };
    const r1 = recordBest('story:1:1', a, s);
    expect(r1.first).toBe(true);
    const r2 = recordBest('story:1:1', { ...a, time: 50, parts: 9, stars: 3 }, s);
    expect(r2.first).toBe(false);
    expect(r2.best).toEqual({ time: 40, parts: 9, area: 30, stars: 3 });
    expect(r2.isNew).toEqual({ time: false, parts: true, area: false, stars: true });
    expect(SCORES_KEY).toBe('numberz.scores.v1');
    expect(loadBests(s)['story:1:1'].parts).toBe(9);
    s.setItem(SCORES_KEY, 'garbage'); expect(loadBests(s)).toEqual({});
    expect(fmtTime(65)).toBe('1:05');
  });
  it('best keys: story per stage + level; sandbox per board settings + seed + goal', () => {
    const w = new World(77);
    expect(bestKey(w, 2)).toBe('story:1:3');
    w.setupSandbox({ ...DEFAULT_SANDBOX, wells: 12 });
    expect(bestKey(w, 0)).toMatch(/^sb:77:\d:[01]:[01]:12:1$/);
  });
  it('story pars come from the goal check (stages.json)', () => {
    for (const st of stages.stages) expect((st as { par?: number[] }).par?.length).toBe(st.goals.length);
    expect(STAGES.length).toBe(3);
  });
});

describe('saves: 0.8 writes v7, 0.7 saves carry over', () => {
  it('round-trips the score clocks, scored flags and game-drawn traces', () => {
    const w = new World(31337); w.setupSandbox(DEFAULT_SANDBOX);
    for (const st of planAll(w, glitches(w))) w.drawStroke(st.glitch, st.cells);
    run(w, 2);
    w.scored[0] = true;
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    expect(d.version).toBe(7);
    const w1 = deserialize(d);
    expect(w1.scored[0]).toBe(true);
    expect([...w1.buildings].filter((b) => b.auto).length).toBe([...w.buildings].filter((b) => b.auto).length);
    expect(w1.levelPar[0]).toBeTruthy();
  });
  it('a 0.7 (v6) save loads: earlier levels count as scored, the current one gets a fresh clock', () => {
    const w = new World(4242);
    w.reached = 2;
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    d.version = 6; delete d.ls; delete d.sc;
    for (const b of d.buildings) delete b.au;
    const w1 = deserialize(d);
    expect(w1.reached).toBe(2);
    expect(w1.scored[0]).toBe(true);
    expect(w1.scored[1]).toBe(true);
    expect(w1.levelPar[2]).toBeTruthy();
    expect(w1.levelStart[2]).toBe(w1.tick);
  });
});
