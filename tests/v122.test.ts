/**
 * v1.2.2: phones hide the touch row while no tool is selected; the phone bottom status line scrolls like a ticker
 * only when it overflows (reduced motion: no scroll); the opening draw-out camera frames every stream being drawn;
 * the CPU hides its small labels when zoomed out; the results card closes after 5 s; version 1.2.2; saves still v10.
 * Real browser behaviour (tips held during the opening, pause under the results card, the ticker) is in the play-test.
 */
import { describe, expect, it } from 'vitest';
import { CPU_SMALL_LABEL_MIN, RESULT_MS, cpuSmallLabelsShown, fitScale, introCamera, playAreaRect, tickerPlan, touchRowShown } from '../src/ui/cues122';
import { Camera, MIN_SCALE } from '../src/game/camera';
import { World } from '../src/game/world';
import { serialize } from '../src/game/save';
import pkg from '../package.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);
const src = async (f: string): Promise<string> => (await node('node:fs')).readFileSync(f, 'utf8');

describe('1.2.2 phones: touch row only while something is selected', () => {
  it('phones: hidden with nothing selected, shown with a tool, Delete mode or a tapped machine', () => {
    expect(touchRowShown(true, null, false, false)).toBe(false);
    expect(touchRowShown(true, 'belt', false, false)).toBe(true);
    expect(touchRowShown(true, null, true, false)).toBe(true);
    expect(touchRowShown(true, null, false, true)).toBe(true);
  });
  it('tablets / touch desktops (not compact): always shown', () => {
    expect(touchRowShown(false, null, false, false)).toBe(true);
  });
  it('the HUD passes the tapped machine along and only hides the row on the compact layout', async () => {
    const hud = await src('src/ui/hud.ts'), main = await src('src/main.ts');
    expect(hud).toMatch(/touchRowShown\(this\.compact, s\.tool, s\.deleteMode, sel\)/);
    expect(main).toMatch(/selected: !!input\.selected/);
  });
});

describe('1.2.2 phones: bottom status line ticker', () => {
  it('scrolls only on phones and only when the line is wider than the bar', () => {
    expect(tickerPlan(300, 370, true, false).on).toBe(false);
    expect(tickerPlan(371, 370, true, false).on).toBe(false); // 1 px over: not worth scrolling
    const p = tickerPlan(520, 370, true, false);
    expect(p.on).toBe(true);
    expect(p.shift).toBeGreaterThan(520); // one full line + gap, so the repeat follows seamlessly
    expect(p.dur).toBeGreaterThanOrEqual(6);
  });
  it('never on tablets / desktop, never with reduced motion', () => {
    expect(tickerPlan(520, 370, false, false).on).toBe(false);
    expect(tickerPlan(520, 370, true, true).on).toBe(false);
  });
  it('reduced motion: shrink to fit, never below 60%', () => {
    expect(fitScale(300, 370)).toBe(1);
    expect(fitScale(400, 370)).toBeCloseTo(370 / 400, 5);
    expect(fitScale(2000, 370)).toBe(0.6);
  });
  it('CSS: the ticker animation exists and is switched off for reduced motion', async () => {
    const css = await src('src/style.css');
    expect(css).toMatch(/@keyframes ticker122/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ html\.compact \.status\.ticker/);
  });
});

describe('1.2.2 opening: camera frames the streams being drawn', () => {
  const inside = (cam: { x: number; y: number; scale: number }, w: number, h: number, area: { l: number; t: number; r: number; b: number }, box: number[]) => {
    const c = new Camera(); c.width = w; c.height = h; c.x = cam.x; c.y = cam.y; c.scale = cam.scale;
    const [sx0, sy0] = c.worldToScreen(box[0], box[1]), [sx1, sy1] = c.worldToScreen(box[2], box[3]);
    return sx0 >= area.l - 0.5 && sy0 >= area.t - 0.5 && sx1 <= area.r + 0.5 && sy1 <= area.b + 0.5;
  };
  it('desktop 1440x900: every stream box is inside the free play area', () => {
    const area = playAreaRect(1440, 900, 1, false, false);
    const box = [-24, -26, 25, 24];
    const v = introCamera(box[0], box[1], box[2], box[3], area, 1440, 900, MIN_SCALE);
    expect(inside(v, 1440, 900, area, box)).toBe(true);
    expect(v.scale).toBeLessThanOrEqual(40);
  });
  it('phone 390x844: a wide spread of streams still fits (may zoom out below the desktop limit)', () => {
    const area = playAreaRect(390, 844, 1, true, true);
    const box = [-40, -42, 41, 40];
    const v = introCamera(box[0], box[1], box[2], box[3], area, 390, 844, 3.9);
    expect(inside(v, 390, 844, area, box)).toBe(true);
  });
  it('small boards stay reasonably close (never above 40 px per tile)', () => {
    const area = playAreaRect(1440, 900, 1, false, false);
    expect(introCamera(-3, -3, 3, 3, area, 1440, 900, MIN_SCALE).scale).toBe(40);
  });
  it('tips, notes, alerts, toasts and the results card wait for the opening; the draw-out plays its tick', async () => {
    const hud = await src('src/ui/hud.ts'), main = await src('src/main.ts'), audio = await src('src/game/audio.ts');
    for (const fn of ['showTipBox', 'showNavNote', 'toast', 'centerAlert']) expect(hud).toMatch(new RegExp(fn + '[^]*?holdOr'));
    expect(hud).toMatch(/heldResults/);
    expect(main).toMatch(/hud\.setCinematicHold\(true\)/);
    expect(main).toMatch(/audio\.drawTick/);
    expect(audio).toMatch(/drawTick\(progress: number\)/);
    expect(audio).toMatch(/this\.ctx\.state !== 'running'/);
  });
});

describe('1.2.2 CPU text and results card', () => {
  it('small CPU labels hide below the zoom-out threshold, show at normal zoom', () => {
    expect(cpuSmallLabelsShown(56, 1)).toBe(true);
    expect(cpuSmallLabelsShown(CPU_SMALL_LABEL_MIN, 1)).toBe(true);
    expect(cpuSmallLabelsShown(30, 1)).toBe(false);
    expect(cpuSmallLabelsShown(20, 1)).toBe(false);
  });
  it('the unlock lines are drawn outside the CPU and the centre goal number is not hidden by zoom', async () => {
    const r = await src('src/game/render.ts');
    expect(r).toMatch(/ly === 0 \? h\.y - 0\.42 : h\.y \+ n \+ 0\.42/);
    expect(r).toMatch(/drawTokenShape\(g, w\.goals\[cur\], ccx, ccy - s \* 0\.05, Math\.max\(s \* 0\.3, 12 \* ui\)/);
  });
  it('the results card closes itself after 5 s (1.2.3: it no longer pauses the game)', async () => {
    expect(RESULT_MS).toBe(5000);
    const hud = await src('src/ui/hud.ts'), main = await src('src/main.ts');
    expect(hud).toMatch(/setTimeout\(\(\) => this\.hideResult\(\), RESULT_MS\)/);
    expect(main).not.toMatch(/syncResultPause/);
    expect(main).not.toMatch(/pausedBeforeResult/);
  });
  it('version 1.2.3, saves still v10', () => {
    expect(pkg.version).toBe('1.2.3');
    expect(serialize(new World(1), new Camera()).version).toBe(10);
  });
});
