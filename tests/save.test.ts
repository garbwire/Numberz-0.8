import { describe, expect, it } from 'vitest';
import { Camera } from '../src/game/camera';
import { deserialize, migrateMode, serialize } from '../src/game/save';
import { DEFAULT_SANDBOX } from '../src/game/board';
import { World } from '../src/game/world';
import { line, put, run } from './helpers';

/** A real seeded board: use its 0-well and draw a trace from it. */
function seeded() {
  const w = new World(4242);
  const well = [...w.buildings].find((b) => b.type === 'well' && b.value === 0)!;
  line(w, well.x + 1, well.y, 1, 3);
  return { w, well };
}

describe('save format v5 (0.6; still reads v4 from 0.5 and v3 from 0.4)', () => {
  it('round-trips seed, stage, checklist, corners, wells, layout, modes, wormholes and numbers on belts', () => {
    const { w, well } = seeded();
    run(w, 3);
    w.cornersOn = true; w.reached = 2; w.upTier = [2, 0, 1, 1]; w.upCount = [3, 0, 2, 5]; w.refreshUnlocks();
    const sub = put(w, 'subtractor', 30, 30, 1); sub.mode = 1; sub.a = -7;
    put(w, 'wormhole', 30, 32, 1); w.placeWormExit(33, 32, 1);
    const cam = new Camera();
    cam.x = 3; cam.y = -2; cam.scale = 40;
    const data = JSON.parse(JSON.stringify(serialize(w, cam)));
    expect(data.version).toBe(10); // v1.1 writes v10
    expect(data.seed).toBe(4242);
    const cam2 = new Camera();
    const w2 = deserialize(data, cam2);
    expect(w2.seed).toBe(4242);
    expect(w2.stage).toBe(1);
    expect(w2.goals).toEqual(w.goals);
    expect(w2.reached).toBe(2);
    expect(w2.cornersOn).toBe(true);
    expect(w2.upTier).toEqual([2, 0, 1, 1]);
    expect(w2.upCount).toEqual([3, 0, 2, 5]);
    expect(w2.isUnlocked('multiplier')).toBe(true); // unlocks are rebuilt from the corner tiers
    expect(w2.isUnlocked('subtractor')).toBe(true);
    expect(w2.isUnlocked('root')).toBe(true); // TL tier 2
    expect(w2.get(30, 30)!.mode).toBe(1);
    expect(w2.get(30, 30)!.a).toBe(-7);
    expect(w2.get(30, 32)!.type).toBe('wormin'); expect(w2.wormExitOf(w2.get(30, 32)!)?.x).toBe(33);
    const wells = (x: World) => [...x.buildings].filter((b) => b.type === 'well').map((b) => [b.x, b.y, b.value]).sort();
    expect(wells(w2)).toEqual(wells(w));
    expect(w2.get(well.x, well.y)!.outs).toEqual([1]);
    expect(w2.buildings.size).toBe(w.buildings.size);
    const tokens = (x: World) => [...x.buildings].filter((b) => b.token).map((b) => [b.x, b.y, b.token!.v, b.token!.m]).sort();
    expect(tokens(w2)).toEqual(tokens(w));
    expect(cam2.scale).toBe(40);
  });

  it('round-trips a later stage (bigger CPU, its own wells, corners on)', () => {
    const w = new World(99, 2);
    const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w, new Camera()))));
    expect(w2.stage).toBe(2);
    expect(w2.hub.size).toBe(4);
    expect(w2.goals).toEqual(w.goals);
    expect(w2.cornersOn).toBe(true);
  });

  it('round-trips a sandbox (its config, board and handicaps)', () => {
    const w = new World(31);
    w.setupSandbox({ ...DEFAULT_SANDBOX, hub: 7, wells: 30, disabled: ['exponent'], negatives: true });
    const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w, new Camera()))));
    expect(w2.mode).toBe('sandbox');
    expect(w2.sandbox).toEqual(w.sandbox);
    expect(w2.goals).toEqual(w.goals);
    expect(w2.hub.size).toBe(7);
    expect(w2.isUnlocked('exponent')).toBe(false);
    expect(w2.wellOutputs).toBe(4);
  });

  it('refuses old v1 / v2 saves (the game starts fresh) and skips damaged entries instead of crashing', () => {
    expect(() => deserialize({ version: 1, level: 2, buildings: [] })).toThrow();
    expect(() => deserialize({ version: 2, seed: 7, stage: 1, buildings: [] })).toThrow();
    const w = deserialize({ version: 3, mode: 'story', seed: 7, stage: 1, reached: 99, camera: { x: 0, y: 0, scale: 56 }, wells: [{ x: 0, y: 0, o: [9] }],
      buildings: [{ t: 'belt', x: 3, y: 3, d: 1 }, { t: 'laser', x: 1, y: 1, d: 0 }, { t: 'trash', x: 2, y: 2, d: 0 }, { t: 'belt', x: 'a', y: 2, d: 9 }, { t: 'well', x: 4, y: 4, d: 0 }] });
    expect(w.reached).toBe(0);
    const nonWell = [...w.buildings].filter((b) => b.type !== 'well');
    expect(nonWell.length).toBe(2); // hub + one belt; trash (removed in 0.3), the fake well and junk are skipped
  });

  it('0.4 (v3) saves load: modes are mapped, retired upgrade ids are dropped, the corner tiers carry over', () => {
    expect(migrateMode('subtractor', 0)).toBe(0); // old "bigger − smaller" → A − B
    expect(migrateMode('subtractor', 1)).toBe(0); // old "A − B" → A − B
    expect(migrateMode('divider', 0)).toBe(0); // clean → round down (clean answers are the same either way)
    expect(migrateMode('divider', 1)).toBe(0); // down → down
    expect(migrateMode('divider', 2)).toBe(1); // up → up
    const w = deserialize({ version: 3, mode: 'story', seed: 7, stage: 2, reached: 3, cornersOn: true, upTier: [1, 2, 1, 0], upCount: [0, 4, 0, 2],
      camera: { x: 0, y: 0, scale: 56 }, wells: [],
      buildings: [{ t: 'subtractor', x: 40, y: 40, d: 1, m: 0 }, { t: 'divider', x: 42, y: 40, d: 1, m: 2 }, { t: 'divider', x: 44, y: 40, d: 1, m: 1 }] });
    expect(w.get(40, 40)!.mode).toBe(0);
    // 1.1: Dividers no longer exist; old ones become plain streams facing the same way
    expect(w.get(42, 40)!.type).toBe('belt');
    expect(w.get(44, 40)!.type).toBe('belt');
    expect(w.get(42, 40)!.dir).toBe(1);
    expect(w.upTier).toEqual([1, 2, 1, 0]);
    expect(w.isUnlocked('multiplier')).toBe(true);
    expect(w.isUnlocked('wormhole')).toBe(true); // TR tier 2 (was Merger + Router)
    expect(w.isUnlocked('subtractor')).toBe(true);
    expect(w.isUnlocked('factorial')).toBe(false); // BL tier 1 (was Divide) not reached
    const sb = deserialize({ version: 3, mode: 'sandbox', seed: 7, stage: 1, reached: 0, camera: { x: 0, y: 0, scale: 56 }, wells: [], buildings: [],
      sandbox: { ...DEFAULT_SANDBOX, disabled: ['adder3', 'subneg', 'cube'] } });
    expect(sb.sandbox!.disabled).toEqual([]); // 1.1: Cube no longer exists, so its handicap is dropped too
  });

  it('a Repeater keeps its numbers, copies left and made-flags', () => {
    const w = new World(5);
    const r = put(w, 'repeater', 40, 40, 1); r.a = 6; r.am = true; r.out = 5; r.om = true; r.rep = 1;
    const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w, new Camera()))));
    const r2 = w2.get(40, 40)!;
    expect([r2.a, r2.am, r2.out, r2.om, r2.rep]).toEqual([6, true, 5, true, 1]);
  });
});
