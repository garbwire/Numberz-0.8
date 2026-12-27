/**
 * v0.9: the Wormhole (replaces the Merger and the Router), the new hotkeys / toolbar order, the new sounds,
 * and the 0.8 → 0.9 save (v7 → v8: Mergers and Routers turn into plain traces).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_UNLOCKS, TOOL_INFO, TOOL_ORDER, WORM_RANGE, World } from '../src/game/world';
import { Input, type InputHooks } from '../src/game/input';
import { Camera } from '../src/game/camera';
import { chainOf, footprint } from '../src/game/score';
import { deserialize, lastMigration, serialize } from '../src/game/save';
import { GameAudio } from '../src/game/audio';
import { DEFAULT_SANDBOX } from '../src/game/board';
import upgrades from '../src/data/upgrades.json';
import { fresh, line, put, run } from './helpers';

/** well → 2 traces → entrance (facing east) at (12,10) → exit at (15,10) → traces → sink. A north-south trace crosses at x=13. */
function rig(well = 'well7', withCross = true) {
  const w = fresh(); w.unlockAll();
  put(w, well as `well${number}`, 9, 10, 1);
  line(w, 10, 10, 1, 2);
  const inn = put(w, 'wormhole', 12, 10, 1);
  const out = w.placeWormExit(15, 10, 1)!;
  line(w, 16, 10, 1, 3);
  const sink = put(w, 'sink', 19, 10, 0);
  let cross = null;
  if (withCross) { put(w, 'well5', 13, 6, 2); line(w, 13, 7, 2, 8); cross = put(w, 'sink', 13, 15, 0); }
  return { w, inn, out, sink, cross };
}

describe('wormhole: a linked entrance + exit', () => {
  it('numbers jump from entrance to exit without touching the squares between; a crossing stream still flows', () => {
    const { w, inn, out, sink, cross } = rig();
    expect(w.wormExitOf(inn)).toBe(out);
    expect(w.wormEntranceOf(out)).toBe(inn);
    const seen = new Set<number>();
    for (let i = 0; i < 60 * 15; i++) { w.step(); for (const x of [13, 14]) { const t = w.get(x, 10)?.token; if (t) seen.add(t.v); } }
    expect(sink.value).toBeGreaterThan(5); // 7s arrived through the wormhole
    expect(cross!.value).toBeGreaterThan(5); // 5s kept flowing across its path
    expect(seen.has(7)).toBe(false); // no 7 ever sat on the crossing squares in between
  });
  it('it is transport, not a tool: a raw number stays raw, a tool-made one stays tool-made', () => {
    const { w, out } = rig('well7', false);
    let rawSeen = false;
    for (let i = 0; i < 60 * 6; i++) { w.step(); if (out.token) { rawSeen = true; expect(out.token.m).toBeFalsy(); } }
    expect(rawSeen).toBe(true);
    const w2 = fresh(); w2.unlockAll();
    put(w2, 'well7', 8, 10, 1); put(w2, 'negate', 9, 10, 1); put(w2, 'negate', 10, 10, 1); line(w2, 11, 10, 1, 1);
    put(w2, 'wormhole', 12, 10, 1); const o2 = w2.placeWormExit(14, 10, 1)!; line(w2, 15, 10, 1, 2); put(w2, 'sink', 17, 10, 0);
    let madeSeen = false;
    for (let i = 0; i < 60 * 8; i++) { w2.step(); if (o2.token) { madeSeen = true; expect(o2.token.v).toBe(7); expect(o2.token.m).toBeTruthy(); } }
    expect(madeSeen).toBe(true);
  });
  it(`range: the exit is 1–${WORM_RANGE} squares straight ahead, facing the same way; reach stops at another wormhole end`, () => {
    expect(WORM_RANGE).toBe(4);
    const w = fresh(); w.unlockAll();
    expect(w.wormReach(20, 20, 1)).toEqual([[21, 20], [22, 20], [23, 20], [24, 20]]);
    put(w, 'adder', 22, 20, 0); // occupied squares are skipped (hopped over)
    expect(w.wormReach(20, 20, 1)).toEqual([[21, 20], [23, 20], [24, 20]]);
    put(w, 'wormhole', 23, 20, 1); // a same-way entrance ahead ends the reach
    expect(w.wormReach(20, 20, 1)).toEqual([[21, 20]]);
    const a = put(w, 'wormhole', 30, 30, 2);
    w.placeWormExit(30, 35, 2); // 5 ahead: too far, not linked
    expect(w.wormExitOf(a)).toBeNull();
    w.placeWormExit(31, 32, 2); // not in line: not linked
    expect(w.wormExitOf(a)).toBeNull();
    w.placeWormExit(30, 32, 1); // in line but facing another way: not linked
    expect(w.wormExitOf(a)).toBeNull();
  });
  it('deleting either end deletes the pair; building over one end removes both; R does not turn a wormhole', () => {
    const { w, inn, out } = rig('well7', false);
    expect(w.rotateAt(12, 10)).toBeFalsy();
    expect(inn.dir).toBe(1);
    w.removeAt(15, 10);
    expect(w.get(12, 10)).toBeUndefined(); expect(w.get(15, 10)).toBeUndefined();
    put(w, 'wormhole', 12, 10, 1); w.placeWormExit(15, 10, 1);
    w.removeAt(12, 10);
    expect(w.get(15, 10)).toBeUndefined();
    put(w, 'wormhole', 12, 10, 1); w.placeWormExit(15, 10, 1);
    put(w, 'adder', 15, 10, 0);
    expect(w.get(12, 10)).toBeUndefined(); expect(w.get(15, 10)?.type).toBe('adder');
    void out;
  });
  it('a pin fed through a wormhole goes live, and parts / area count both ends', () => {
    const w = fresh(); w.unlockAll();
    w.rawOk = () => true;
    const p = w.pins[0];
    const inward = ((p.side + 2) % 4) as 0 | 1 | 2 | 3;
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    const at = (k: number): [number, number] => [p.x + DX[p.side] * k, p.y + DY[p.side] * k];
    // pin ← trace ← exit (k=2) … entrance (k=5) ← trace ← well, all in a straight line
    w.place('belt', ...at(1), inward, p.side, true);
    w.placeWormExit(...at(2), inward);
    put(w, 'wormhole', ...at(5), inward);
    w.place('belt', ...at(6), inward, p.side, true);
    w.addWell(...at(7), w.goals[0]);
    run(w, 12);
    expect(w.pinConnected(0)).toBe(true);
    expect(w.liveNow[0]).toBe(true);
    const ch = chainOf(w, 0);
    expect(ch.map((b) => b.type).sort()).toEqual(['belt', 'belt', 'wormin', 'wormout']);
    expect(footprint(ch)).toBe(6); // the rectangle spans the gap between the ends
  });
  it('TR tier 2 (27 × 10) unlocks the Wormhole; Merger and Router are gone from the game', () => {
    expect(upgrades.tracks[1].tiers[1].unlocks).toEqual(['wormhole']);
    expect(ALL_UNLOCKS).toContain('wormhole');
    expect(ALL_UNLOCKS).not.toContain('merger');
    expect(ALL_UNLOCKS).not.toContain('router');
    expect(Object.keys(TOOL_INFO)).not.toContain('merger');
    expect(Object.keys(TOOL_INFO)).not.toContain('router');
  });
});

describe('hotkeys and toolbar (0.9)', () => {
  it('7 Wormhole, 8 Combine, V Root, B +1/−1; N Negate, M Exponent (1.1); nothing on Z, X or C', () => {
    const key = (t: keyof typeof TOOL_INFO) => TOOL_INFO[t].key.toUpperCase();
    expect([key('wormhole'), key('combine'), key('root'), key('incdec'), key('negate'), key('factorial')]).toEqual(['7', '8', 'V', 'B', 'N', 'M']);
    for (const k of 'ZXC') expect(TOOL_ORDER.map((t) => TOOL_INFO[t].key.toUpperCase())).not.toContain(k);
    expect(TOOL_ORDER).toEqual(['belt', 'adder', 'multiplier', 'subtractor', 'splitter', 'repeater', 'wormhole', 'combine', 'mirror', 'exponent',
      'factorial', 'negate', 'incdec', 'root']);
  });
});

describe('placing a wormhole with the mouse / keys', () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: () => {} }; });
  afterAll(() => { delete (globalThis as { window?: unknown }).window; });
  function rigInput() {
    const w = fresh(); w.unlockAll();
    const calls: string[] = []; const sounds: string[] = []; const denied: string[] = [];
    const hooks: InputHooks = {
      onEdit: () => {}, onDenied: (m) => denied.push(m), togglePause: () => {}, toggleHelp: () => {}, closeOverlays: () => true, isModalOpen: () => false,
      onMode: (m) => calls.push(m), onUndo: () => {}, onSound: (s) => sounds.push(s),
    };
    const input = new Input({ addEventListener: () => {} } as unknown as HTMLCanvasElement, new Camera(), () => w, hooks);
    const priv = input as unknown as { key(e: unknown): void; placeChip(x: number, y: number): void };
    const press = (key: string) => priv.key({ key, target: {}, preventDefault: () => {} });
    const click = (x: number, y: number) => { input.history.begin(w); priv.placeChip(x, y); input.history.commit(w); };
    return { w, input, calls, sounds, denied, press, click };
  }
  it('7 arms it; click 1 = entrance and lit squares; click 2 off the line is refused; on a lit square links the pair', () => {
    const { w, input, calls, sounds, denied, press, click } = rigInput();
    press('7'); expect(input.tool).toBe('wormhole');
    input.rot = 1; press('r'); expect(input.rot).toBe(2);
    click(10, 10);
    expect(w.get(10, 10)?.type).toBe('wormin');
    expect(input.wormPending).toEqual({ x: 10, y: 10, dir: 2 });
    expect(input.wormReach).toEqual([[10, 11], [10, 12], [10, 13], [10, 14]]);
    press('r'); expect(input.rot).toBe(2); // R does not turn a half-built wormhole
    click(11, 12); expect(denied.at(-1)).toMatch(/LIT SQUARE/); expect(w.get(11, 12)).toBeUndefined();
    click(10, 13);
    expect(w.get(10, 13)?.type).toBe('wormout');
    expect(w.wormExitOf(w.get(10, 10)!)).toBe(w.get(10, 13));
    expect(input.wormPending).toBeNull();
    expect(sounds).toContain('warp'); expect(calls.at(-1)).toBe('WORMHOLE LINKED');
  });
  it('Esc cancels a half-built wormhole (the entrance goes, no redo left behind); undo / redo handle the pair', () => {
    const { w, input, press, click } = rigInput();
    press('7'); click(10, 10);
    press('Escape');
    expect(w.get(10, 10)).toBeUndefined();
    expect(input.redo()).toBe(false);
    press('7'); input.rot = 0; click(10, 10); click(10, 13);
    expect(w.get(10, 13)).toBeUndefined(); // facing up: (10,13) is behind, not ahead
    click(10, 7);
    expect(w.get(10, 7)?.type).toBe('wormout');
    expect(input.undo()).toBe(true); expect(w.get(10, 7)).toBeUndefined(); expect(w.get(10, 10)?.type).toBe('wormin');
    expect(input.undo()).toBe(true); expect(w.get(10, 10)).toBeUndefined();
    expect(input.redo()).toBe(true); expect(input.redo()).toBe(true);
    expect(w.wormExitOf(w.get(10, 10)!)?.type).toBe('wormout');
    // deleting the pair is one undo step
    input.history.begin(w); w.removeAt(10, 7); input.history.commit(w);
    expect(w.get(10, 10)).toBeUndefined();
    expect(input.undo()).toBe(true);
    expect(w.get(10, 10)?.type).toBe('wormin'); expect(w.get(10, 7)?.type).toBe('wormout');
  });
  it('no room ahead: the entrance is refused; Q on either end copies the Wormhole with its facing; Z picks nothing', () => {
    const { w, input, denied, press, click } = rigInput();
    for (let k = 1; k <= 4; k++) put(w, 'adder', 20 + k, 20, 0);
    press('7'); input.rot = 1; // facing east, into the four Adders
    click(20, 20);
    expect(w.get(20, 20)).toBeUndefined(); expect(denied.at(-1)).toMatch(/NO EMPTY SQUARE 1–4 AHEAD/);
    press('Escape');
    put(w, 'wormhole', 30, 30, 3); w.placeWormExit(27, 30, 3);
    input.hover = [27, 30]; press('q');
    expect(input.tool).toBe('wormhole'); expect(input.rot).toBe(3);
    press('Escape'); press('z'); expect(input.tool).toBeNull();
    press('v'); expect(input.tool).toBe('root');
    press('b'); expect(input.tool).toBe('incdec');
    press('8'); expect(input.tool).toBe('combine');
  });
});

describe('saves: 0.9 writes v8; 0.8 (v7) saves load, Mergers and Routers become traces', () => {
  it('a v8 round trip keeps both wormhole ends and the numbers in them', () => {
    const { w } = rig('well7', false);
    run(w, 3);
    const data = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    expect(data.version).toBe(10); // v1.1 writes v10
    const w2 = deserialize(data, new Camera());
    expect(w2.get(12, 10)?.type).toBe('wormin');
    expect(w2.wormExitOf(w2.get(12, 10)!)?.x).toBe(15);
    const toks = (x: World) => [...x.buildings].filter((b) => b.token).map((b) => [b.x, b.y, b.token!.v]).sort();
    expect(toks(w2)).toEqual(toks(w));
  });
  it('v7: a Merger turns into a trace taking its fed side, a Router into a straight trace; facing kept; counts reported', () => {
    const w = fresh(); w.unlockAll();
        const data = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    data.version = 7;
    data.buildings.push({ t: 'merger', x: 6, y: 11, d: 2 }, { t: 'router', x: 20, y: 20, d: 1, f: [3, null, 5] });
    const w2 = deserialize(data, new Camera());
    const m = w2.get(6, 11)!, r = w2.get(20, 20)!;
    expect(m.type).toBe('belt'); expect(m.dir).toBe(2);
    expect(r.type).toBe('belt'); expect(r.dir).toBe(1); 
    expect(lastMigration).toEqual({ mergers: 1, routers: 1, tools: 0 });
    expect(w2.isUnlocked('merger' as never)).toBe(false);
  });
  it('sandbox handicaps that named the Merger or Router are dropped', () => {
    const w = new World(5);
    w.setupSandbox({ ...DEFAULT_SANDBOX, disabled: ['multiplier'] });
    const data = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    data.version = 7; data.sandbox.disabled = ['multiplier', 'merger', 'router'];
    const w2 = deserialize(data, new Camera());
    expect(w2.sandbox!.disabled).toEqual(['multiplier']);
    expect(w2.isUnlocked('wormhole')).toBe(true);
  });
});

describe('sounds (0.9)', () => {
  it('startup / powerup / buildup / payoff / warp are real effects, logged even before the audio engine starts; muted ones are marked', () => {
    const a = new GameAudio();
    for (const s of ['startup', 'powerup', 'buildup', 'payoff', 'warp'] as const) a.play(s);
    expect(a.played).toEqual(['startup', 'powerup', 'buildup', 'payoff', 'warp']);
    expect(a.riserOn).toBe(false);
    a.apply(0.5, 0.5, true);
    a.play('startup');
    expect(a.played.at(-1)).toBe('startup:muted');
  });
});
