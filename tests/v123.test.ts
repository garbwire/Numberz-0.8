/**
 * v1.2.3: no goal-complete pause; goal popups can be hidden (card button + Settings); Digit Rain OFF/DIM/ON removed,
 * rain sliders go to 0 = off, old rain settings migrate; sliders at 0 turn their setting off; no title-screen password;
 * sandbox presets; version 1.2.3; saves still v10.
 * Real browser behaviour is also checked in the play-test.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_KEY, loadSettings, rainIsOff, rainOpacity } from '../src/game/settings';
import { SANDBOX_PRESETS, SANDBOX_PRESET_LIST, capFor, samePreset } from '../src/game/board';
import { ALL_UNLOCKS, World } from '../src/game/world';
import { Camera } from '../src/game/camera';
import { serialize } from '../src/game/save';
import pkg from '../package.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);
const src = async (f: string): Promise<string> => (await node('node:fs')).readFileSync(f, 'utf8');
const exists = async (f: string): Promise<boolean> => (await node('node:fs')).existsSync(f);

function fakeStorage(initial?: Record<string, unknown>) {
  const m = new Map<string, string>();
  if (initial) m.set(SETTINGS_KEY, JSON.stringify(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
}
function withStorage<T>(store: unknown, fn: () => T): T {
  const g = globalThis as unknown as { localStorage?: unknown };
  const had = 'localStorage' in g, old = g.localStorage;
  g.localStorage = store;
  try { return fn(); } finally { if (had) g.localStorage = old; else delete g.localStorage; }
}

describe('1.2.3 no goal-complete pause', () => {
  it('the results-card pause from 1.2.2 is gone from main.ts and the HUD', async () => {
    const main = await src('src/main.ts'), hud = await src('src/ui/hud.ts');
    for (const s of [main, hud]) {
      expect(s).not.toMatch(/syncResultPause|pausedBeforeResult|resultHold|onResultClosed|pauseToggles/);
    }
  });
  it('the CPU power-up sound is unchanged (same sweep, clunk and chord as before 1.2.2)', async () => {
    const a = await src('src/game/audio.ts');
    expect(a).toMatch(/this\.tone\(80, 0\.9, 'sawtooth', 0\.09, 0, 640\)/);
    expect(a).toMatch(/\[57, 61, 64, 69, 73, 76\]\.forEach\(\(m\) => this\.tone\(n\(m\), 1\.8, 'triangle', 0\.06, 0\.95\)\)/);
    // nothing in the audio engine reacts to pausing
    expect(a).not.toMatch(/paused/);
  });
});

describe('1.2.3 goal popups toggle', () => {
  it('goal popups are on by default and saved as off when turned off', () => {
    expect(DEFAULT_SETTINGS.goalPopups).toBe(true);
    expect(withStorage(fakeStorage(), () => loadSettings().goalPopups)).toBe(true);
    expect(withStorage(fakeStorage({ goalPopups: false }), () => loadSettings().goalPopups)).toBe(false);
    expect(withStorage(fakeStorage({ rain: 'dim' }), () => loadSettings().goalPopups)).toBe(true); // older settings: on
  });
  it('the goal card has DON\'T SHOW AGAIN, Settings has GOAL POPUPS ON/OFF, and OFF stops the card (not stage complete)', async () => {
    const hud = await src('src/ui/hud.ts'), main = await src('src/main.ts');
    expect(hud).toMatch(/DON'T SHOW AGAIN/);
    expect(hud).toMatch(/data-k="goalPopups"><button class="btn" data-v="true">ON<\/button><button class="btn" data-v="false">OFF/);
    expect(hud).toMatch(/if \(this\.settings\.goalPopups === false\) return;/);
    expect(main).toMatch(/if \(settings\.goalPopups[^)]*\) hud\.showResult/);
    expect(hud).toMatch(/showStageComplete/);
    expect(hud).not.toMatch(/goalPopups[^\n]*showStageComplete/);
  });
});

describe('1.2.3 digit rain sliders', () => {
  it('Settings has no OFF/DIM/ON rain buttons; both rain sliders start at 0', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).not.toMatch(/data-k="rain"/);
    expect(hud).toMatch(/min="0" max="2" step="0.05" data-k="rainSpeed"/);
    expect(hud).toMatch(/min="0" max="1" step="0.05" data-k="rainDensity"/);
  });
  it('either rain slider at 0 turns rain off; above 0 it is on', () => {
    expect(rainIsOff({ rainSpeed: 0, rainDensity: 0.5 })).toBe(true);
    expect(rainIsOff({ rainSpeed: 0.6, rainDensity: 0 })).toBe(true);
    expect(rainIsOff({ rainSpeed: 0.6, rainDensity: 0.45 })).toBe(false);
  });
  it('density scales brightness smoothly', () => {
    expect(rainOpacity(0.2)).toBeLessThan(rainOpacity(0.45));
    expect(rainOpacity(0.45)).toBeLessThan(rainOpacity(1));
    expect(rainOpacity(1)).toBeCloseTo(0.34);
  });
  it('the rain drawing uses the sliders, not the old OFF/DIM/ON choice', async () => {
    const r = await src('src/game/rain.ts');
    expect(r).toMatch(/rainIsOff\(s\)/);
    expect(r).not.toMatch(/s\.rain ===/);
  });
  it('old saved settings: rain OFF becomes density 0 (off); DIM and ON keep visible rain', () => {
    const off = withStorage(fakeStorage({ rain: 'off', rainSpeed: 0.6, rainDensity: 0.45 }), () => loadSettings());
    expect(off.rainDensity).toBe(0);
    expect(rainIsOff(off)).toBe(true);
    const dim = withStorage(fakeStorage({ rain: 'dim', rainSpeed: 0.6, rainDensity: 0.45 }), () => loadSettings());
    expect(dim.rainDensity).toBe(0.45);
    expect(rainIsOff(dim)).toBe(false);
    const on = withStorage(fakeStorage({ rain: 'on', rainSpeed: 1, rainDensity: 0.8 }), () => loadSettings());
    expect(on.rainDensity).toBe(0.8);
    expect(rainIsOff(on)).toBe(false);
  });
  it('a saved 0 on a rain slider survives a reload', () => {
    const s = withStorage(fakeStorage({ rainSpeed: 0, rainDensity: 0.45 }), () => loadSettings());
    expect(s.rainSpeed).toBe(0);
    expect(rainIsOff(s)).toBe(true);
  });
});

describe('1.2.3 sound sliders', () => {
  it('music and effects at 0 are silent (gain 0)', async () => {
    const a = await src('src/game/audio.ts');
    expect(a).toMatch(/musicBus\.gain\.setTargetAtTime\(music \* music \* 0\.9/);
    expect(a).toMatch(/sfxBus\.gain\.setTargetAtTime\(sfx \* sfx/);
  });
  it('sliding Music or Effects above 0 while muted turns sound back on', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).toMatch(/\(k === 'musicVol' \|\| k === 'sfxVol'\) && parseFloat\(r\.value\) > 0 && s\.muted\) \{ s\.muted = false;/);
  });
});

describe('1.2.3 no password', () => {
  it('the password module is removed and the title screen shows the menu straight away', async () => {
    expect(await exists('src/game/access.ts')).toBe(false);
    const hud = await src('src/ui/hud.ts');
    expect(hud).not.toMatch(/game\/access|PASSWORD|password|class="gate"/);
    expect(hud).toMatch(/<div class="menu">/);
  });
});

describe('1.2.3 sandbox presets', () => {
  it('four presets in order', () => {
    expect(SANDBOX_PRESET_LIST.map((p) => p[1])).toEqual(['SIMPLE', 'ADVANCED', 'EXTREME', 'MATH ONLY']);
  });
  it('Simple: 3×3, 12 glitches, all tools, negatives off, max 99', () => {
    const p = SANDBOX_PRESETS.simple;
    expect([p.hub, p.wells, p.tools, p.negatives, capFor(p), p.disabled]).toEqual([3, 12, 'all', false, 99, []]);
  });
  it('Advanced: 5×5, 20 glitches, earn at corners, negatives on, max 999', () => {
    const p = SANDBOX_PRESETS.advanced;
    expect([p.hub, p.wells, p.tools, p.negatives, capFor(p), p.disabled]).toEqual([5, 20, 'corners', true, 999, []]);
  });
  it('Extreme: 7×7, 28 glitches, earn at corners, negatives on, max 9999', () => {
    const p = SANDBOX_PRESETS.extreme;
    expect([p.hub, p.wells, p.tools, p.negatives, capFor(p), p.disabled]).toEqual([7, 28, 'corners', true, 9999, []]);
  });
  it('Math Only: 4×4, 16 glitches, all tools, negatives on, max 999; Splitter, Combine, Mirror, Negate, +1/−1, Sum off', () => {
    const p = SANDBOX_PRESETS.mathonly;
    expect([p.hub, p.wells, p.tools, p.negatives, capFor(p)]).toEqual([4, 16, 'all', true, 999]);
    expect([...p.disabled].sort()).toEqual(['combine', 'incdec', 'mirror', 'negate', 'root', 'splitter']);
    for (const d of p.disabled) expect(ALL_UNLOCKS).toContain(d);
  });
  it('Math Only really removes those tools from the sandbox', () => {
    const w = new World(5, 1);
    w.setupSandbox({ ...SANDBOX_PRESETS.mathonly, disabled: [...SANDBOX_PRESETS.mathonly.disabled] });
    for (const d of SANDBOX_PRESETS.mathonly.disabled) expect(w.isUnlocked(d as never)).toBe(false);
    expect(w.isUnlocked('adder')).toBe(true);
  });
  it('samePreset notices any change', () => {
    const p = SANDBOX_PRESETS.mathonly;
    expect(samePreset({ ...p, disabled: [...p.disabled].reverse() }, p)).toBe(true);
    expect(samePreset({ ...p, hub: 5 }, p)).toBe(false);
    expect(samePreset({ ...p, disabled: [] }, p)).toBe(false);
  });
  it('the Sandbox setup shows the preset buttons', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).toMatch(/class="presets"/);
  });
});

describe('1.2.3 version', () => {
  it('version 1.2.3, BUILD 1.3, saves still v10', async () => {
    expect(pkg.version).toBe('1.3.2');
    expect((await src('src/ui/hud.ts')).match(/Math Matrix \/\/ BUILD 1\.3\.2['<]/g)?.length).toBe(2);
    expect(serialize(new World(1), new Camera()).version).toBe(10);
  });
});

describe('1.2.3 old rain OFF is migrated only once', () => {
  it('after migrating, turning rain back on survives the next reload', async () => {
    const { saveSettings } = await import('../src/game/settings');
    const store = fakeStorage({ rain: 'off', rainSpeed: 0.6, rainDensity: 0.45 });
    const s = withStorage(store, () => loadSettings());
    expect(s.rainDensity).toBe(0);
    s.rainDensity = 0.5; // player slides density back up
    withStorage(store, () => saveSettings(s));
    const again = withStorage(store, () => loadSettings());
    expect(again.rainDensity).toBe(0.5);
    expect(rainIsOff(again)).toBe(false);
  });
});
