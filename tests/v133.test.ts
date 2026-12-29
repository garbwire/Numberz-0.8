// @ts-ignore node built-in used by vitest
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { Camera } from '../src/game/camera';
import { DEFAULT_SANDBOX } from '../src/game/board';
import { DX, DY } from '../src/game/dirs';
import { DrawOut } from '../src/game/drawout';
import { deserialize, loadGame, peekSave, saveGame, serialize, SANDBOX_KEY, SAVE_KEY, SURVIVAL_KEY } from '../src/game/save';
import type { GameMode } from '../src/game/types';
import { UndoHistory } from '../src/game/undo';
import { World } from '../src/game/world';
import { fresh, run } from './helpers';

const keys: Record<GameMode, string> = { story: SAVE_KEY, sandbox: SANDBOX_KEY, survival: SURVIVAL_KEY };
const modes: GameMode[] = ['story', 'sandbox', 'survival'];
const g = globalThis as unknown as { localStorage?: unknown };
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
});
afterEach(() => { delete g.localStorage; });

function make(mode: GameMode): World {
  const w = new World(4242);
  if (mode === 'sandbox') w.setupSandbox();
  if (mode === 'survival') w.setupSurvival();
  if (mode !== 'story') new DrawOut(w, [...w.buildings].filter((b) => b.type === 'well')).finish();
  return w;
}
const data = (w: World) => JSON.parse(JSON.stringify(serialize(w, new Camera())));
function legacy(w: World, extra: Record<string, unknown> = {}) {
  const d = data(w);
  delete d.played;
  Object.assign(d, extra);
  store.set(keys[w.mode], JSON.stringify(d));
  return d;
}

describe('1.3.3 only played games count as saves', () => {
  it('version 1.3.3 and BUILD 1.3.3; save formats and paths unchanged', async () => {
    expect(pkg.version).toBe('1.3.3');
    const hud: string = await readFile(new URL('../src/ui/hud.ts', import.meta.url), 'utf8');
    expect(hud.split('Math Matrix // BUILD 1.3.3').length - 1).toBe(2);
    expect(hud).not.toContain('BUILD 1.3.2');
    expect(hud).toContain('href="/privacy"');
    const main: string = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toContain('if (!world.hasPlayed()) return null;');
    expect(main).toContain('if (!p || !p.played) return null;');
    for (const mode of modes) expect(data(make(mode)).version).toBe(10);
    expect([SAVE_KEY, SANDBOX_KEY, SURVIVAL_KEY]).toEqual(['numberz.save.v3', 'numberz.sandbox.v3', 'numberz.survival.v3']);
  });

  for (const mode of modes) {
    it(mode + ': opening, waiting and saving without playing is not a save', () => {
      const w = make(mode);
      expect(w.hasPlayed()).toBe(false);
      run(w, 10);
      expect(w.hasPlayed()).toBe(false);
      expect(saveGame(w, new Camera())).toBe(true);
      expect(peekSave(mode)?.played).toBe(false);
      expect(loadGame(new Camera(), mode)?.hasPlayed()).toBe(false);
      legacy(w);
      expect(peekSave(mode)?.played).toBe(false);
      expect(loadGame(new Camera(), mode)?.hasPlayed()).toBe(false);
    });

    it(mode + ': first placement makes a save, and it stays after undoing, deleting and reloading', () => {
      const w = make(mode);
      const h = new UndoHistory();
      h.begin(w);
      expect(w.place('belt', 40, 40, 1)).not.toBeNull();
      h.commit(w);
      expect(w.played).toBe(true);
      saveGame(w, new Camera());
      expect(peekSave(mode)?.played).toBe(true);

      h.undo(w);
      expect(w.get(40, 40)).toBeUndefined();
      expect(w.hasPlayed()).toBe(true);
      saveGame(w, new Camera());
      const loaded = loadGame(new Camera(), mode)!;
      expect(loaded.hasPlayed()).toBe(true);
      expect(peekSave(mode)?.played).toBe(true);

      loaded.place('belt', 41, 41, 1);
      loaded.clearFloor();
      expect(deserialize(data(loaded)).hasPlayed()).toBe(true);

      // other modes are independent
      for (const other of modes) if (other !== mode) expect(peekSave(other)).toBeNull();
      expect(make(mode).hasPlayed()).toBe(false);
    });
  }

  it('Sandbox with corner unlocks starts unplayed too', () => {
    const w = new World(8);
    w.setupSandbox({ ...DEFAULT_SANDBOX, tools: 'corners' });
    expect(w.hasPlayed()).toBe(false);
    legacy(w);
    expect(peekSave('sandbox')?.played).toBe(false);
  });

  it('failed placements and removing or turning game-drawn traces do not count', () => {
    const w = new World(4242);
    expect(w.place('belt', w.hub.x, w.hub.y, 1)).toBeNull();
    expect(w.place('adder', 40, 40, 1)).toBeNull(); // locked
    expect(w.hasPlayed()).toBe(false);
    const auto = [...w.buildings].find((b) => b.auto)!;
    expect(w.place('belt', auto.x, auto.y, auto.dir, auto.inDir)).toBe(auto); // identical click changes nothing
    w.rotateAt(auto.x, auto.y);
    w.clearFloor();
    expect(w.hasPlayed()).toBe(false);

    const s = make('survival');
    s.survival!.points = 0;
    expect(s.place('adder', 40, 40, 1)).toBeNull();
    expect(s.hasPlayed()).toBe(false);
  });

  it('placing over a game-drawn trace counts; machines and wormholes count too', () => {
    const w = new World(4242);
    const auto = [...w.buildings].find((b) => b.auto)!;
    const d = ((auto.dir + 1) % 4) as 0 | 1 | 2 | 3;
    const b = w.place('belt', auto.x, auto.y, d)!;
    expect(b.auto).toBeFalsy();
    expect(w.played).toBe(true);

    const a = make('sandbox');
    expect(a.place('adder', 40, 40, 1)).not.toBeNull();
    expect(a.played).toBe(true);
    const c = make('sandbox');
    expect(c.place('wormhole', 40, 40, 1)).not.toBeNull();
    expect(c.placeWormExit(42, 40, 1)).not.toBeNull();
    expect(c.played).toBe(true);
  });

  it('clearing a goal counts even when the player placed nothing', () => {
    const w = fresh();
    const pin = w.pins[0];
    const side = pin.side;
    const well = w.addWell(pin.x + DX[side] * 3, pin.y + DY[side] * 3, 0);
    w.drawStroke(well, [[pin.x + DX[side] * 2, pin.y + DY[side] * 2], [pin.x + DX[side], pin.y + DY[side]]]);
    expect(w.played).toBe(false);
    for (let i = 0; i < 600 && !w.scored[0]; i++) w.step();
    expect(w.scored[0]).toBe(true);
    expect(w.played).toBe(true);
    w.clearFloor();
    saveGame(w, new Camera());
    expect(peekSave('story')?.played).toBe(true);
    expect(loadGame(new Camera(), 'story')?.hasPlayed()).toBe(true);
  });

  for (const mode of modes) {
    it(mode + ': older saves with pieces still count, and keep counting after those pieces are cleared', () => {
      const w = make(mode);
      w.place('belt', 40, 40, 1);
      legacy(w);
      expect(peekSave(mode)?.played).toBe(true);
      const loaded = loadGame(new Camera(), mode)!;
      expect(loaded.get(40, 40)?.type).toBe('belt');
      loaded.clearFloor();
      saveGame(loaded, new Camera());
      expect(peekSave(mode)?.played).toBe(true);
      expect(loadGame(new Camera(), mode)?.hasPlayed()).toBe(true);
    });
  }

  it('older saves with progress but an empty board still count', () => {
    const progress: Record<string, unknown>[] = [
      { stage: 2 }, { reached: 1 }, { stageComplete: true }, { allDone: true },
      { cornersOn: true }, { totalDelivered: 3 }, { sc: [1, 0, 0, 0] }, { upTier: [1, 0, 0, 0] }, { upCount: [0, 2, 0, 0] },
    ];
    for (const p of progress) {
      legacy(new World(1), { ...p, buildings: [] });
      expect(peekSave('story')?.played, JSON.stringify(p)).toBe(true);
      expect(loadGame(new Camera(), 'story')?.hasPlayed(), JSON.stringify(p)).toBe(true);
    }
    legacy(make('sandbox'), { buildings: [], sc: [1] });
    expect(peekSave('sandbox')?.played).toBe(true);
    const s = make('survival');
    const base = data(s).survival;
    legacy(s, { buildings: [], survival: { ...base, goalsCleared: 1, points: 14 } });
    expect(peekSave('survival')?.played).toBe(true);
    expect(loadGame(new Camera(), 'survival')?.hasPlayed()).toBe(true);
    legacy(s, { buildings: [], stage: 2, survival: { ...base, wave: 2, wavesCleared: 1 } });
    expect(peekSave('survival')?.played).toBe(true);
    expect(loadGame(new Camera(), 'survival')?.hasPlayed()).toBe(true);
    legacy(s, { buildings: [], survival: { ...base, points: 12 } }); // 1.3 started with 12 points
    expect(peekSave('survival')?.played).toBe(false);
  });

  it('every older readable save version with a player piece or a retired tool counts', () => {
    for (let version = 3; version <= 10; version++) {
      legacy(new World(5), { version, buildings: [{ t: 'belt', x: 40, y: 40, d: 1 }] });
      expect(peekSave('story')?.played).toBe(true);
      expect(loadGame(new Camera(), 'story')?.hasPlayed()).toBe(true);
    }
    legacy(new World(5), { version: 7, buildings: [{ t: 'divider', x: 40, y: 40, d: 1 }] });
    expect(peekSave('story')?.played).toBe(true);
    expect(loadGame(new Camera(), 'story')?.hasPlayed()).toBe(true);
  });

  it('a finished Survival run still offers no CONTINUE', () => {
    const s = make('survival');
    s.place('belt', 40, 40, 1);
    s.survival!.gameOver = true;
    saveGame(s, new Camera());
    expect(peekSave('survival')).toBeNull();
  });
});
