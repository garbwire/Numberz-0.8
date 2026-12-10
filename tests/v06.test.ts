/**
 * v0.6: the new toolbar / hotkey order, Root (digital root), the Delete key, mute on K, Esc priority
 * (deselect → close a panel → open Settings) and the Digit Sum → Root save migration.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Input, escAction, type EscInfo, type InputHooks } from '../src/game/input';
import { Camera } from '../src/game/camera';
import { TOOL_INFO, TOOL_ORDER, World } from '../src/game/world';
import { DEFAULT_SANDBOX } from '../src/game/board';
import { deserialize, serialize } from '../src/game/save';
import upgrades from '../src/data/upgrades.json';
import type { ToolId } from '../src/game/types';

const listeners: unknown[] = [];
beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: (...a: unknown[]) => listeners.push(a) }; });
afterAll(() => { delete (globalThis as { window?: unknown }).window; });

/** An Input wired to a World with everything unlocked, recording what the hooks were asked to do. */
function rig(info: Partial<EscInfo> = {}) {
  const w = new World(5); w.unlockAll();
  const calls: string[] = [];
  const hooks: InputHooks = {
    onEdit: () => {}, onDenied: (m) => calls.push('denied:' + m), togglePause: () => calls.push('pause'), toggleHelp: () => calls.push('help'),
    closeOverlays: () => { calls.push('closeModal'); return true; }, isModalOpen: () => !!info.modal, onMode: () => {},
    toggleMute: () => calls.push('mute'), toggleGoals: () => calls.push('goals'),
    escInfo: () => ({ splash: false, level: false, modal: false, panel: false, ...info }),
    closePanel: () => calls.push('closePanel'), openSettings: () => calls.push('openSettings'),
  };
  const canvas = { addEventListener: () => {} } as unknown as HTMLCanvasElement;
  const input = new Input(canvas, new Camera(), () => w, hooks);
  const press = (key: string) => (input as unknown as { key(e: unknown): void }).key({ key, target: {}, preventDefault: () => {} });
  return { w, input, calls, press };
}

describe('0.6 hotkeys', () => {
  it('number keys 1–0 and letter keys M N B V pick the tools in toolbar order (1.1)', () => {
    const want: [string, ToolId][] = [['1', 'belt'], ['2', 'adder'], ['3', 'multiplier'], ['4', 'subtractor'], ['5', 'splitter'], ['6', 'factorial'],
      ['7', 'wormhole'], ['8', 'combine'], ['9', 'repeater'], ['0', 'mirror'], ['m', 'exponent'], ['n', 'negate'], ['b', 'incdec'], ['v', 'root']];
    const { input, press } = rig();
    for (const [k, t] of want) { press(k); expect(input.tool, k).toBe(t); press(k); expect(input.tool).toBeNull(); }
    expect(want.map(([, t]) => t)).toEqual(TOOL_ORDER);
  });
  it('the old 0.5 letters U, E, I, O no longer pick anything', () => {
    const { input, press } = rig();
    for (const k of ['u', 'e', 'i', 'o']) { press(k); expect(input.tool, k).toBeNull(); }
  });
  it('Delete (or Backspace) toggles the delete tool; X is not delete (and since 1.1 picks nothing)', () => {
    const { input, press } = rig();
    press('Delete'); expect(input.deleteMode).toBe(true);
    press('Delete'); expect(input.deleteMode).toBe(false);
    press('x'); expect(input.deleteMode).toBe(false); expect(input.tool).toBeNull();
  });
  it('K mutes (M does nothing now); G still folds the goals', () => {
    const { calls, press } = rig();
    press('m'); expect(calls).toEqual([]);
    press('k'); press('g');
    expect(calls).toEqual(['mute', 'goals']);
  });
  it('Add and Root keep their place in the corner ladders (Root = top-left tier 2, any odd)', () => {
    expect(TOOL_INFO.adder.label).toBe('ADD');
    expect(upgrades.tracks[0].tiers[1].unlocks).toEqual(['root']);
    expect(upgrades.tracks[0].tiers[1].reward).toMatch(/Sum/);
  });
});

describe('Esc priority', () => {
  const none: EscInfo = { splash: false, level: false, modal: false, panel: false };
  it('pure rule: deselect first, then close a panel, else open Settings; nothing on the title or stage-complete screen', () => {
    expect(escAction(none, true, false)).toBe('deselect');
    expect(escAction(none, false, true)).toBe('deselect');
    expect(escAction({ ...none, panel: true }, true, false)).toBe('deselect');
    expect(escAction({ ...none, panel: true }, false, false)).toBe('closePanel');
    expect(escAction(none, false, false)).toBe('openSettings');
    expect(escAction({ ...none, modal: true }, true, false)).toBe('closeModal'); // a blocking panel (help, confirm) closes first
    expect(escAction({ ...none, splash: true }, false, false)).toBe('none');
    expect(escAction({ ...none, level: true }, false, false)).toBe('none');
  });
  it('with a tool armed, Esc drops it (and does not open Settings); the next Esc opens Settings', () => {
    const { input, calls, press } = rig();
    press('3'); expect(input.tool).toBe('multiplier');
    press('Escape'); expect(input.tool).toBeNull(); expect(calls).toEqual([]);
    press('Escape'); expect(calls).toEqual(['openSettings']);
  });
  it('with Settings (or a router panel / tip) open and nothing armed, Esc closes it', () => {
    const { calls, press } = rig({ panel: true });
    press('Escape'); expect(calls).toEqual(['closePanel']);
  });
  it('the delete tool counts as armed', () => {
    const { input, calls, press } = rig();
    press('Delete'); press('Escape');
    expect(input.deleteMode).toBe(false); expect(calls).toEqual([]);
  });
});

describe('0.5 → 0.6 saves', () => {
  it('a 0.5 (v4) save with Digit Sum machines loads them as Root; sandbox handicaps follow the rename', () => {
    const w = deserialize({ version: 4, mode: 'story', seed: 7, stage: 2, reached: 1, cornersOn: true, upTier: [2, 0, 0, 0], upCount: [0, 0, 0, 0],
      camera: { x: 0, y: 0, scale: 56 }, wells: [], buildings: [{ t: 'digitsum', x: 40, y: 40, d: 1, a: 47 }] });
    expect(w.get(40, 40)!.type).toBe('root');
    expect(w.get(40, 40)!.a).toBe(47);
    expect(w.isUnlocked('root')).toBe(true);
    const sb = deserialize({ version: 4, mode: 'sandbox', seed: 7, stage: 1, reached: 0, camera: { x: 0, y: 0, scale: 56 }, wells: [], buildings: [],
      sandbox: { ...DEFAULT_SANDBOX, disabled: ['digitsum', 'mirror', 'cube'] } });
    expect(sb.sandbox!.disabled).toEqual(['root', 'mirror']); // 1.1: Cube is gone, so its handicap is dropped
    expect(sb.isUnlocked('root')).toBe(false);
  });
  it('new saves write version 6 (0.7) and type "root"', () => {
    const w = new World(5); w.unlockAll();
    w.place('root', 40, 40, 1, undefined, true);
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    expect(d.version).toBe(10); // v1.1 writes v10
    expect(d.buildings.find((b: { t: string }) => b.t === 'root')).toBeTruthy();
  });
});
