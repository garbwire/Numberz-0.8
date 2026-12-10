/**
 * v1.0: player-facing names (Stream / Sum), no glow setting, save format v9 (v8 still loads),
 * and the opening zoom centres the CPU in the visible play area at any window size.
 */
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { Camera, cameraAimedAt, visiblePlayAreaCenter } from '../src/game/camera';
import { deserialize, serialize } from '../src/game/save';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../src/game/settings';
import { TOOL_INFO } from '../src/game/world';
import { World } from '../src/game/world';
import STAGE_DATA from '../src/data/stages.json';
import UPGRADES from '../src/data/upgrades.json';
import { TIER_SHORT } from '../src/game/render';

describe('1.0 names players see', () => {
  it('the Trace tool is labelled STREAM; Root is labelled SUM', () => {
    expect(TOOL_INFO.belt.label).toBe('STREAM');
    expect(TOOL_INFO.belt.desc).toBe('Moves numbers. Drag to draw; start on a glitch to pull.');
    expect(TOOL_INFO.root.label).toBe('SUM');
    expect(TOOL_INFO.root.desc).toBe('Sum digits to one: 99 → 18 → 9.');
    expect(TOOL_INFO.wormhole.desc).toBe('Cross streams (1–4 spaces)');
    expect(TOOL_INFO.negate.desc).toBe('Convert input to negative.');
    expect(TIER_SHORT.root).toBe('SUM');
  });
  it('Stage 2 and Stage 3 have no per-level goal hints', () => {
    expect(STAGE_DATA.stages[1].hints).toEqual([]);
    expect(STAGE_DATA.stages[2].hints).toEqual([]);
    expect(STAGE_DATA.stages[0].hints.length).toBe(4);
  });
  it('the top-left corner reward names Sum, not Root', () => {
    expect(UPGRADES.tracks[0].tiers[1].reward).toBe('Sum (81 → 9)');
  });
});

describe('1.0: glow is gone', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    };
  });
  afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

  it('settings have no glow field; an old glow key is dropped and not written back', () => {
    expect('glow' in DEFAULT_SETTINGS).toBe(false);
    store.set('numberz.settings.v1', JSON.stringify({ glow: false, rain: 'on' }));
    const s = loadSettings();
    expect((s as unknown as Record<string, unknown>).glow).toBeUndefined();
    expect(s.rain).toBe('on');
    saveSettings(s);
    expect(JSON.parse(store.get('numberz.settings.v1')!).glow).toBeUndefined();
  });
});

describe('1.0 saves write v9; v8 still loads', () => {
  it('a new save is version 9', () => {
    const w = new World(99);
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    expect(d.version).toBe(10); // 1.1 writes v10 (v9 still loads)
  });
  it('a v8 story save still loads (wells, tools, camera)', () => {
    const w = new World(4242);
    w.cornersOn = true; w.reached = 2;
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    d.version = 8;
    const w2 = deserialize(d, new Camera());
    expect(w2.seed).toBe(4242);
    expect(w2.reached).toBe(2);
    expect(w2.cornersOn).toBe(true);
    expect([...w2.buildings].filter((b) => b.type === 'well').length).toBe([...w.buildings].filter((b) => b.type === 'well').length);
  });
});

describe('1.0 opening zoom centres the CPU in the visible play area', () => {
  it('the CPU screen point matches the play-area centre at many window sizes and UI scales', () => {
    const sizes: [number, number][] = [[1440, 900], [1920, 1080], [1280, 720], [800, 600], [2560, 1440], [1100, 1400]];
    const uis = [1, 1.25, 1.5];
    for (const [width, height] of sizes) for (const ui of uis) {
      const cam = new Camera();
      cam.width = width; cam.height = height;
      const [sx, sy] = visiblePlayAreaCenter(width, height, ui);
      const aimed = cameraAimedAt(0, 0, sx, sy, width, height, 56);
      cam.x = aimed.x; cam.y = aimed.y; cam.scale = aimed.scale;
      const [px, py] = cam.worldToScreen(0, 0);
      expect(Math.abs(px - sx), `${width}x${height} ui=${ui} x`).toBeLessThan(0.01);
      expect(Math.abs(py - sy), `${width}x${height} ui=${ui} y`).toBeLessThan(0.01);
      // the centre sits in the open play area, not under the right panel or the toolbar
      expect(sx).toBeLessThan(width - (14 + 330 * ui));
      expect(sy).toBeGreaterThan(12 + 48 * ui);
      expect(sy).toBeLessThan(height - (10 + 26 * ui + 84 * ui) + 1);
    }
  });
});
