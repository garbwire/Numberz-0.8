import { describe, expect, it } from 'vitest';
import { FLOW_WINDOW, STAGE_HOLD, TOOL_ORDER, World } from '../src/game/world';
import upgrades from '../src/data/upgrades.json';
import { fresh, line, put, run } from './helpers';

/**
 * Stage 1 CPU is 3×3 on squares -1..1. Goal pins (one per side): L1 top (0,-1), L2 right (1,0),
 * L3 bottom (0,1), L4 left (-1,0). Corners unlock tools.
 * L1 takes the RAW 0 (the only raw number the CPU ever takes). L2–L4 need tool-made numbers, so these
 * feeds put a Square converter right after the well: 2 → 4, 3 → 9, 4 → 16.
 */
const feed = {
  L1: (w: World, v = 0) => { put(w, `well${v}`, 0, -7, 0); line(w, 0, -6, 2, 5); },                                   // down into the top pin
  L2: (w: World, v = 2) => { put(w, `well${v}`, 7, 0, 0); put(w, 'square', 6, 0, 3); line(w, 5, 0, 3, 4); },          // left into the right pin
  L3: (w: World, v = 3) => { put(w, `well${v}`, 0, 7, 0); put(w, 'square', 0, 6, 0); line(w, 0, 5, 0, 4); },          // up into the bottom pin
  L4: (w: World, v = 4) => { put(w, `well${v}`, -7, 0, 0); put(w, 'square', -6, 0, 1); line(w, -5, 0, 1, 4); },       // right into the left pin
};
function board(goals = [0, 4, 9, 16]) {
  const w = fresh();
  w.goals = goals;
  return w;
}
/** A tool-made token, for feeding the CPU directly. */
const made = (v: number) => ({ v, p: 0, from: 0 as const, out: 0 as const, px: NaN, py: NaN, m: true });
const raw = (v: number) => ({ ...made(v), m: false });

describe('stages', () => {
  it('pins: goals on the edge middles, the 4 corners are unlock ports', () => {
    const w = fresh();
    expect(w.pins.map((p) => [p.x, p.y, p.side])).toEqual([[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]]);
    expect(w.hubPin(0, -1, 0)).toEqual({ kind: 'goal', index: 0 });
    expect(w.hubPin(-1, 0, 3)).toEqual({ kind: 'goal', index: 3 });
    expect(w.hubPin(-1, -1, 3)).toEqual({ kind: 'corner', track: 0 }); // top-left
    expect(w.hubPin(-1, -1, 0)).toEqual({ kind: 'corner', track: 0 });
    expect(w.hubPin(1, -1, 1)).toEqual({ kind: 'corner', track: 1 });  // top-right
    expect(w.hubPin(1, 1, 2)).toEqual({ kind: 'corner', track: 2 });   // bottom-right
    expect(w.hubPin(-1, 1, 3)).toEqual({ kind: 'corner', track: 3 });  // bottom-left
    expect(w.hubPin(0, 0, 0)).toBeNull();
  });

  it('stage 4×4 pins: two per side, 8 in total; 5×5: three per side', () => {
    const w2 = new World(5, 2);
    expect(w2.pins.length).toBe(8);
    for (let s = 0; s < 4; s++) expect(w2.pins.filter((p) => p.side === s).length).toBe(2);
    const w3 = new World(5, 3);
    for (let s = 0; s < 4; s++) expect(w3.pins.filter((p) => p.side === s).length).toBe(3);
  });
});

describe('raw numbers: the CPU only takes tool-made numbers (except the 0 at Stage 1 Level 1)', () => {
  it('S1L1 takes the raw 0, switches the CPU on, wakes the corners and unlocks the Adder', () => {
    const w = board();
    expect(w.cornersOn).toBe(false);
    expect(w.isUnlocked('adder')).toBe(false);
    expect(w.place('adder', 5, 5, 0)).toBeNull();
    feed.L1(w);
    run(w, 8);
    expect(w.liveNow[0]).toBe(true);
    expect(w.cornersOn).toBe(true);
    expect(w.isUnlocked('adder')).toBe(true);
    expect(w.isUnlocked('multiplier')).toBe(false);
    expect(w.events.some((e) => e.kind === 'corners')).toBe(true);
    expect(w.events.some((e) => e.kind === 'unlock' && e.level === 2)).toBe(true);
  });

  it('a raw well number of the right value is refused at every other pin, and at the corners', () => {
    const w = board([0, 4, 9, 16]);
    w.reached = 3; w.cornersOn = true; w.refreshUnlocks();
    expect(w.accept(w.hub, 1, 0, 1, raw(4))).toBe(false);   // L2 wants 4, but a raw 4 is refused
    expect(w.accept(w.hub, 1, 0, 1, made(4))).toBe(true);
    expect(w.accept(w.hub, -1, -1, 3, raw(4))).toBe(false); // TL wants EVEN: raw even refused
    expect(w.accept(w.hub, -1, -1, 3, made(4))).toBe(true);
    // the refusal is reported as "raw" so the HUD can explain it
    expect(w.events.some((e) => e.kind === 'reject' && e.raw && e.v === 4)).toBe(true);
    // stage 2 L1 does not take raw numbers either
    const s2 = new World(1, 2);
    expect(s2.rawOk(0)).toBe(false);
    expect(s2.accept(s2.hub, s2.pins[0].x, s2.pins[0].y, s2.pins[0].side, raw(14))).toBe(false);
    expect(s2.accept(s2.hub, s2.pins[0].x, s2.pins[0].y, s2.pins[0].side, made(14))).toBe(true);
  });

  it('"tool-made" survives splitters, mergers and routers; a raw number stays raw through them', () => {
    const w = board([0, 7, 9, 16]);
    w.reached = 1; w.cornersOn = true; w.unlockAll();
    // raw 7 → splitter → router → merger → L2 pin: refused (still raw)
    put(w, 'well7', 12, 0, 0);
    put(w, 'splitter', 11, 0, 3); // in from the east, outputs north (11,-1) and south (11,1)
    w.place('belt', 11, -1, 3, 2, true); w.place('belt', 10, -1, 2, 1, true); // north branch → down to (10,0)
    w.place('belt', 11, 1, 3, 0, true); w.place('belt', 10, 1, 0, 1, true);   // south branch → up to (10,0)
    put(w, 'merger', 10, 0, 3);
    put(w, 'router', 9, 0, 3);
    line(w, 8, 0, 3, 7);
    run(w, 12);
    expect(w.liveNow[1]).toBe(false);
    expect(w.lastReject?.v).toBe(7);
    // put a converter in front of the well chain: 7 → −7 → 7, now tool-made → live
    w.clearWells();
    put(w, 'well7', 14, 0, 0); put(w, 'negate', 13, 0, 3); put(w, 'negate', 12, 0, 3);
    for (const b of w.buildings) b.token = null; // clear the jammed raw 7s
    run(w, 15);
    expect(w.liveNow[1]).toBe(true);
  });
});

describe('stacking checklist', () => {
  it('level 1 flowing unlocks level 2', () => {
    const w = board();
    feed.L1(w);
    run(w, 8);
    expect(w.reached).toBe(1);
    expect(w.levelState(1)).toBe('build');
  });

  it('a locked pin refuses its number until every earlier stream flows', () => {
    const w = board();
    feed.L2(w);
    run(w, 10);
    expect(w.levelState(1)).toBe('locked');
    expect(w.liveNow[1]).toBe(false);
    expect(w.lastReject?.v).toBe(4);
    feed.L1(w);
    run(w, 10);
    expect(w.liveNow[0] && w.liveNow[1]).toBe(true);
    expect(w.reached).toBe(2);
  });

  it('a live stream that starts carrying a wrong number breaks', () => {
    const w = board();
    feed.L1(w);
    run(w, 8);
    expect(w.liveNow[0]).toBe(true);
    w.get(0, -7)!.value = 7; // the well now pours 7s: the first 7 to reach the pin jams it
    run(w, 10);
    expect(w.liveNow[0]).toBe(false);
  });

  it('wrong number on a goal pin jams it: not live', () => {
    const w = board();
    feed.L1(w, 3);
    run(w, 10);
    expect(w.liveNow[0]).toBe(false);
    expect(w.get(0, -2)!.token!.v).toBe(3);
  });

  it('a broken earlier stream blocks progress until it is reconnected', () => {
    const w = board();
    feed.L1(w); feed.L2(w);
    run(w, 10);
    expect(w.reached).toBe(2);
    // cut L1's trace
    w.removeAt(0, -4);
    run(w, 0.1);
    expect(w.liveNow[0]).toBe(false); // a cut anywhere along the trace breaks the stream at once
    run(w, FLOW_WINDOW + 2);
    expect(w.liveNow[0]).toBe(false);
    expect(w.levelState(0)).toBe('broken');
    expect(w.current).toBe(0);
    expect(w.events.some((e) => e.kind === 'broken' && e.level === 1)).toBe(true);
    // building L3 now does not move the checklist on
    feed.L3(w);
    run(w, 10);
    expect(w.liveNow[2]).toBe(true);
    expect(w.reached).toBe(2);
    expect(w.levelState(3)).toBe('locked');
    // reconnect L1: progress resumes
    w.place('belt', 0, -4, 2, 0, true);
    run(w, 6);
    expect(w.liveNow[0]).toBe(true);
    expect(w.reached).toBe(3);
  });

  it(`stage complete: all streams held live for ${STAGE_HOLD}s; next stage resets the board`, () => {
    const w = board();
    feed.L1(w); feed.L2(w); feed.L3(w); feed.L4(w);
    run(w, 12);
    expect(w.current).toBe(-1);
    run(w, STAGE_HOLD + 1);
    expect(w.stageComplete).toBe(true);
    expect(w.events.some((e) => e.kind === 'stage' && e.stage === 1)).toBe(true);
    w.upTier[0] = 2; w.upCount[1] = 3; w.refreshUnlocks();
    w.nextStage();
    expect(w.stage).toBe(2);
    expect(w.stageComplete).toBe(false);
    expect(w.hub.size).toBe(4);
    expect(w.goals.length).toBe(8);
    expect(w.reached).toBe(0);
    expect(w.goals).toEqual([14, 24, 35, 3, 48, 63, 90, 99]);
    expect(w.upTier).toEqual([2, 0, 0, 0]);   // corner progress carries over
    expect(w.upCount).toEqual([0, 3, 0, 0]);
    expect([...w.buildings].every((b) => b.type === 'hub' || b.type === 'well')).toBe(true);
    expect(w.isUnlocked('multiplier')).toBe(true); // tools stay unlocked
    expect(w.isUnlocked('root')).toBe(true);
    expect(w.wellOutputs).toBe(2);
  });

  it('the hold restarts if a stream breaks during it', () => {
    const w = board();
    feed.L1(w); feed.L2(w); feed.L3(w); feed.L4(w);
    let t = 0;
    while (w.current !== -1 && t++ < 60 * 30) w.step();
    run(w, 2);
    expect(w.holdTicks).toBeGreaterThan(60);
    w.removeAt(-3, 0); // cut L4: detected at once, not after the flow window
    run(w, 0.1);
    expect(w.liveNow[3]).toBe(false);
    expect(w.holdTicks).toBe(0);
    run(w, STAGE_HOLD + 1);
    expect(w.stageComplete).toBe(false);
  });
});

describe('corner unlock ladders', () => {
  const TL = [-1, -1, 3] as const, TR = [1, -1, 1] as const, BR = [1, 1, 1] as const, BL = [-1, 1, 3] as const;
  const feedN = (w: World, c: readonly [number, number, number], v: number, n: number) => {
    let ok = 0;
    for (let i = 0; i < n; i++) if (w.accept(w.hub, c[0], c[1], c[2] as 0, made(v))) ok++;
    return ok;
  };

  it('ladders are exactly as approved (0.5 tools): TL even/odd/37, TR 9/27/73, BR 16/64/−47, BL 25/81/97; counts 5/10/15', () => {
    const t = upgrades.tracks.map((tr) => tr.tiers.map((x) => [('target' in x ? x.target : x.type), x.count, x.unlocks.join('+')]));
    expect(t).toEqual([
      [['even', 5, 'multiplier'], ['odd', 10, 'root'], [37, 15, 'mirror']],
      [[9, 5, 'splitter'], [27, 10, 'merger+router'], [73, 15, 'incdec']],
      [[16, 5, 'subtractor'], [64, 10, 'repeater'], [-47, 15, 'negate']],
      [[25, 5, 'divider'], [81, 10, 'combine'], [97, 15, 'square+cube']],
    ]);
  });

  it('corners are off until the CPU is switched on', () => {
    const w = board();
    expect(w.upgradeGoal(0)).toBeNull();
    expect(feedN(w, TL, 4, 3)).toBe(0);
  });

  it('tiers unlock in order: a later target is refused until the earlier tier is done', () => {
    const w = board();
    w.cornersOn = true; w.refreshUnlocks();
    expect(feedN(w, BR, 64, 3)).toBe(0);      // tier 2 number before tier 1: refused
    expect(feedN(w, BR, 16, 4)).toBe(4);
    expect(w.isUnlocked('subtractor')).toBe(false);
    expect(feedN(w, BR, 16, 1)).toBe(1);      // 5th
    expect(w.isUnlocked('subtractor')).toBe(true);
    expect(w.events.some((e) => e.kind === 'upgrade' && e.track === 2 && e.tier === 1)).toBe(true);
    expect(feedN(w, BR, 16, 1)).toBe(0);      // tier 1 done: 16 no longer taken
    expect(w.isUnlocked('repeater')).toBe(false);
    expect(feedN(w, BR, 64, 10)).toBe(10);
    expect(w.isUnlocked('repeater')).toBe(true);
    expect(feedN(w, BR, -47, 15)).toBe(15);
    expect(w.isUnlocked('negate')).toBe(true);
    expect(w.upgradeGoal(2)).toBeNull();      // ladder finished
  });

  it('TL: any EVEN ×5 → Multiplier, any ODD ×10 → Digit Sum, 37 ×15 → Mirror (parity by size: −4 even, 0 even)', () => {
    const w = board();
    w.cornersOn = true; w.refreshUnlocks();
    expect(w.isUnlocked('multiplier')).toBe(false);
    expect(feedN(w, TL, 3, 1)).toBe(0);
    expect(feedN(w, TL, -4, 1) + feedN(w, TL, 0, 1) + feedN(w, TL, 10, 3)).toBe(5);
    expect(w.isUnlocked('multiplier')).toBe(true);
    expect(feedN(w, TL, 8, 1)).toBe(0);
    expect(feedN(w, TL, 3, 9) + feedN(w, TL, -7, 1)).toBe(10);
    expect(w.isUnlocked('root')).toBe(true);
    expect(w.isUnlocked('mirror')).toBe(false);
    expect(feedN(w, TL, 37, 15)).toBe(15);
    expect(w.isUnlocked('mirror')).toBe(true);
    expect(w.isUnlocked('square')).toBe(false); // Square moved to BL tier 3 in 0.5
  });

  it('TR: 9 → Splitter, 27 → Merger AND Router, 73 → +1/−1; BL: 25 → Divider, 81 → Combine, 97 → Square AND Cube', () => {
    const w = board();
    w.cornersOn = true; w.refreshUnlocks();
    feedN(w, TR, 9, 5); expect(w.isUnlocked('splitter')).toBe(true);
    expect(w.isUnlocked('merger') || w.isUnlocked('router')).toBe(false);
    feedN(w, TR, 27, 10); expect(w.isUnlocked('merger') && w.isUnlocked('router')).toBe(true);
    expect(w.isUnlocked('incdec')).toBe(false);
    feedN(w, TR, 73, 15); expect(w.isUnlocked('incdec')).toBe(true);
    feedN(w, BL, 25, 5); expect(w.isUnlocked('divider')).toBe(true);
    feedN(w, BL, 81, 10); expect(w.isUnlocked('combine')).toBe(true);
    expect(w.isUnlocked('square') || w.isUnlocked('cube')).toBe(false);
    feedN(w, BL, 97, 15); expect(w.isUnlocked('square') && w.isUnlocked('cube')).toBe(true);
  });

  it('before any corner only the Trace and the Adder are open', () => {
    const w = board();
    w.cornersOn = true; w.refreshUnlocks();
    expect(TOOL_ORDER.filter((t) => w.isUnlocked(t))).toEqual(['belt', 'adder']);
  });

  it('a real stream: 2 + 2 from an adder into the top-left corner, 5 times, unlocks the Multiplier', () => {
    const w = board();
    w.cornersOn = true; w.refreshUnlocks();
    put(w, 'adder', -6, -1, 1);   // facing right: A = top, B = bottom
    put(w, 'well2', -6, -3, 0); line(w, -6, -2, 2, 1);
    put(w, 'well2', -6, 1, 0); line(w, -6, 0, 0, 1);
    line(w, -5, -1, 1, 4);        // into (-1,-1) from the left
    run(w, 20);
    expect(w.upTier[0]).toBe(1);
    expect(w.isUnlocked('multiplier')).toBe(true);
  });
});

/**
 * A well feeding a splitter whose two branches go into BOTH pins of one machine (facing down).
 * Well at (x,y), splitter (x,y+1), machine (x,y+3), output on (x,y+4) going down.
 */
function splitInto(w: World, tool: 'adder' | 'multiplier', v: number, x: number, y: number) {
  put(w, `well${v}`, x, y, 0);
  put(w, 'splitter', x, y + 1, 2);
  w.place('belt', x + 1, y + 1, 2, 3, true); w.place('belt', x + 1, y + 2, 2, 0, true); w.place('belt', x + 1, y + 3, 3, 0, true);
  w.place('belt', x - 1, y + 1, 2, 1, true); w.place('belt', x - 1, y + 2, 2, 0, true); w.place('belt', x - 1, y + 3, 1, 0, true);
  put(w, tool, x, y + 3, 2);
}

describe('flow check with shared (split) streams — regression for v0.2 L4 never going live', () => {
  it('one split stream feeding both pins of an adder counts as connected', () => {
    const w = board([2, 3, 4, 5]);
    splitInto(w, 'adder', 1, 0, -12);  // 1 + 1 = 2
    line(w, 0, -8, 2, 7);              // down into the top pin
    run(w, 15);
    expect(w.pinConnected(0)).toBe(true);
    expect(w.liveNow[0]).toBe(true);
  });

  it('20 = (5+5) × (1+1) from split streams, routed the long way into the LEFT pin, goes LIVE and completes stage 1', () => {
    const w = board([0, 4, 9, 20]);
    feed.L1(w); feed.L2(w); feed.L3(w);
    splitInto(w, 'adder', 1, -12, -14); // 2s out at (-12,-10)
    splitInto(w, 'adder', 5, -8, -14);  // 10s out at (-8,-10)
    put(w, 'multiplier', -10, -7, 2);   // facing down: A = east (-9,-7), B = west (-11,-7)
    line(w, -12, -10, 2, 3); w.place('belt', -12, -7, 1, 0, true); w.place('belt', -11, -7, 1, 3, true); // 2s down then east into B
    line(w, -8, -10, 2, 3); w.place('belt', -8, -7, 3, 0, true); w.place('belt', -9, -7, 3, 1, true);    // 10s down then west into A
    line(w, -10, -6, 2, 6);             // 20s down to (-10,-1)
    w.place('belt', -10, 0, 1, 0, true); // turn east
    line(w, -9, 0, 1, 8);               // into the left pin at (-1,0)
    let t = 0;
    while (w.current !== -1 && t++ < 60 * 60) w.step();
    expect(w.liveNow).toEqual([true, true, true, true]);
    run(w, STAGE_HOLD + 1);
    expect(w.stageComplete).toBe(true);
  });

  it('cutting one branch of a split stream still breaks the stream', () => {
    const w = board([2, 3, 4, 5]);
    splitInto(w, 'adder', 1, 0, -12);
    line(w, 0, -8, 2, 7);
    run(w, 15);
    expect(w.liveNow[0]).toBe(true);
    w.removeAt(1, -10);
    run(w, 0.1);
    expect(w.liveNow[0]).toBe(false);
  });

  it('a merger that loops back on itself still counts through its real source', () => {
    const w = board([1, 2, 3, 4]);
    w.rawOk = () => true; // this test is about the flow check, not the raw rule
    // 1-well -> merger (facing down) -> splitter; the splitter's west branch loops back into the merger
    put(w, 'well1', 0, -12, 0);
    put(w, 'merger', 0, -11, 2);
    put(w, 'splitter', 0, -10, 2);   // outputs east (1,-10) and west (-1,-10)
    w.place('belt', -1, -10, 0, 1, true); w.place('belt', -1, -11, 1, 2, true); // west branch goes up and back into the merger
    w.place('belt', 1, -10, 2, 3, true); w.place('belt', 1, -9, 3, 0, true); w.place('belt', 0, -9, 2, 1, true);
    line(w, 0, -8, 2, 7);
    run(w, 15);
    expect(w.pinConnected(0)).toBe(true);
    expect(w.liveNow[0]).toBe(true);
  });
});
