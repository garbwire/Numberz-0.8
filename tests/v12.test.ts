/**
 * v1.2: phone / tablet touch controls. Gesture handling (tap vs pan vs pinch), the tap-to-route stream state machine,
 * its route check (same rules as mouse drawing), ✓ as ONE undo step, tool placing / delete / rotate by tap, the touch
 * button and ✓ / ✗ layout maths, the version, and that mouse + keyboard input is untouched.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Gestures, TAP_MS, TAP_SLOP, TapRoute, checkRoute, routeCells, walk, type GestureEvent, type Tile } from '../src/game/touch';
import { TOUCH_MIN, TOUCH_MAX, confirmPos, touchBarLayout, type Box } from '../src/ui/touchlayout';
import { World } from '../src/game/world';
import { Input, type InputHooks } from '../src/game/input';
import { Camera, MAX_SCALE, MIN_SCALE } from '../src/game/camera';
import { serialize } from '../src/game/save';
import pkg from '../package.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);

const kinds = (ev: GestureEvent[]) => ev.map((e) => e.kind);

describe('1.2 gestures: tap vs pan vs pinch', () => {
  it('a quick touch that barely moves is a tap at the touch-down point', () => {
    const g = new Gestures();
    g.down(1, 100, 200, 0);
    expect(g.move(1, 100 + TAP_SLOP - 2, 201, 50)).toEqual([]); // inside the slop: nothing yet
    expect(g.up(1, 120)).toEqual([{ kind: 'tap', x: 100, y: 200 }]);
  });
  it('a long hold is not a tap', () => {
    const g = new Gestures();
    g.down(1, 10, 10, 0);
    expect(g.up(1, TAP_MS + 1)).toEqual([]);
  });
  it('moving past the slop pans (catching up from the start point) and is then never a tap', () => {
    const g = new Gestures();
    g.down(1, 100, 100, 0);
    expect(g.move(1, 100 + TAP_SLOP + 5, 100, 10)).toEqual([{ kind: 'pan', dx: TAP_SLOP + 5, dy: 0 }]);
    expect(g.move(1, 100 + TAP_SLOP + 5, 130, 20)).toEqual([{ kind: 'pan', dx: 0, dy: 30 }]);
    expect(g.dragging).toBe(true);
    // drag back to where it started: still not a tap
    g.move(1, 100, 100, 30);
    expect(g.up(1, 40)).toEqual([]);
  });
  it('two fingers pinch: zoom factor = finger distance ratio, around the pinch centre, and the centre pans', () => {
    const g = new Gestures();
    g.down(1, 100, 300, 0);
    g.down(2, 200, 300, 5);
    const ev = g.move(2, 300, 300, 20);
    expect(kinds(ev)).toEqual(['pinch']);
    const p = ev[0] as Extract<GestureEvent, { kind: 'pinch' }>;
    expect(p.factor).toBeCloseTo(2);
    expect([p.cx, p.cy]).toEqual([200, 300]);
    expect([p.dx, p.dy]).toEqual([50, 0]); // the centre moved from 150 to 200
    const ev2 = g.move(1, 150, 300, 30) as Extract<GestureEvent, { kind: 'pinch' }>[];
    expect(ev2[0].factor).toBeCloseTo(150 / 200);
    expect(g.up(2, 40)).toEqual([]);
    expect(g.up(1, 50)).toEqual([]); // a pinch never ends in a tap
  });
  it('a two-finger tap is not a tap; a third finger is ignored; a cancelled touch is not a tap', () => {
    const g = new Gestures();
    g.down(1, 10, 10, 0); g.down(2, 50, 10, 1);
    expect(g.up(1, 30)).toEqual([]); expect(g.up(2, 40)).toEqual([]);
    g.down(1, 0, 0, 100); g.down(2, 100, 0, 101); g.down(3, 50, 50, 102);
    expect(g.move(3, 500, 500, 110)).toEqual([]);
    g.up(3, 111); g.up(2, 112); g.up(1, 113);
    expect(g.active).toBe(0);
    g.down(7, 5, 5, 200); g.cancel(7);
    expect(g.up(7, 210)).toEqual([]);
    // a fresh gesture after all that is a normal tap again
    g.down(8, 5, 5, 300);
    expect(kinds(g.up(8, 320))).toEqual(['tap']);
  });
});

describe('1.2 tap-to-route state machine', () => {
  it('walk / routeCells go horizontal first, then vertical, like a mouse drag', () => {
    expect(walk([0, 0], [2, -2])).toEqual([[1, 0], [2, 0], [2, -1], [2, -2]]);
    expect(routeCells([[0, 0], [0, 2], [1, 2]])).toEqual([[0, 0], [0, 1], [0, 2], [1, 2]]);
    expect(routeCells([])).toEqual([]);
  });
  it('start → end → ready; tapping the start again before an end drops it', () => {
    const r = new TapRoute();
    expect(r.active).toBe(false);
    expect(r.tap([1, 1])).toBe('start');
    expect(r.active && !r.ready).toBe(true);
    expect(r.tap([1, 1])).toBe('cancel');
    expect(r.active).toBe(false);
    r.tap([1, 1]);
    expect(r.tap([5, 1])).toBe('end');
    expect(r.ready).toBe(true);
    expect(r.waypoints()).toEqual([[1, 1], [5, 1]]);
    expect(r.cells().length).toBe(5);
    expect(r.tap([1, 1])).toBe('none');
    expect(r.tap([5, 1])).toBe('none');
    r.cancel();
    expect(r.active || r.ready).toBe(false);
    expect(r.waypoints()).toEqual([]);
  });
  it('bends go where they lengthen the route least (any tap order), and tapping a bend drops it', () => {
    const r = new TapRoute();
    r.tap([0, 0]); r.tap([10, 0]);
    expect(r.tap([7, 3])).toBe('bend');
    expect(r.tap([2, 3])).toBe('bend'); // tapped second but it belongs before (7, 3)
    expect(r.waypoints()).toEqual([[0, 0], [2, 3], [7, 3], [10, 0]]);
    const cells = r.cells();
    for (const b of [[2, 3], [7, 3]]) expect(cells.some((c) => c[0] === b[0] && c[1] === b[1])).toBe(true);
    expect(r.tap([2, 3])).toBe('unbend');
    expect(r.waypoints()).toEqual([[0, 0], [7, 3], [10, 0]]);
  });
});

function emptyWorld() {
  const w = new World(5); w.unlockAll(); w.clearFloor(); w.clearWells();
  return w;
}

describe('1.2 route check (same rules as mouse drawing)', () => {
  it('an open route is valid; the CPU / a machine in the middle blocks it (with the bad square); ending on one connects', () => {
    const w = emptyWorld();
    const ok = checkRoute(w, routeCells([[5, 6], [9, 6]]));
    expect(ok.valid).toBe(true);
    expect(ok.bad).toBe(-1);
    w.place('adder', 7, 6, 1, 3, true);
    const bad = checkRoute(w, routeCells([[5, 6], [9, 6]]));
    expect(bad.valid).toBe(false);
    expect(bad.cells[bad.bad]).toEqual([7, 6]);
    expect(bad.reason).toMatch(/BLOCKED/);
    expect(checkRoute(w, routeCells([[5, 6], [7, 6]])).valid).toBe(true); // ends on the adder: connects
    const through = checkRoute(w, routeCells([[0, -6], [0, 6]]));
    expect(through.valid).toBe(false); // straight through the CPU
    expect(checkRoute(w, routeCells([[0, -6], [0, -1]])).valid).toBe(true); // ends on the CPU edge: connects
  });
  it('a route may not start on the CPU or off the board; from a glitch it needs an end square', () => {
    const w = emptyWorld();
    expect(checkRoute(w, routeCells([[0, 0], [0, -5]])).reason).toMatch(/CPU/);
    expect(checkRoute(w, routeCells([[500, 0], [501, 0]])).reason).toMatch(/OFF THE BOARD/);
    w.addWell(6, -6, 3);
    expect(checkRoute(w, [[6, -6]]).valid).toBe(false);
    expect(checkRoute(w, routeCells([[6, -6], [6, -2]])).valid).toBe(true);
    expect(checkRoute(w, []).valid).toBe(false);
  });
  it('a route may run over existing streams (they are re-laid)', () => {
    const w = emptyWorld();
    w.place('belt', 7, 6, 0, 2, true);
    expect(checkRoute(w, routeCells([[5, 6], [9, 6]])).valid).toBe(true);
  });
});

describe('1.2 Input: touch pointers, ✓ as one undo step, tools / delete / rotate by tap', () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: () => {} }; });
  afterAll(() => { delete (globalThis as { window?: unknown }).window; });
  function rig(w = emptyWorld()) {
    const modes: string[] = [];
    const hooks: InputHooks = {
      onEdit: () => {}, onDenied: (m: string) => modes.push(`denied:${m}`), togglePause: () => {}, toggleHelp: () => {}, closeOverlays: () => true, isModalOpen: () => false,
      onMode: (m: string) => modes.push(m), onTouch: () => modes.push('touch!'),
    } as InputHooks;
    const cam = new Camera(); cam.width = 400; cam.height = 800; cam.scale = 40; cam.x = 0.5; cam.y = 0.5;
    const input = new Input({ addEventListener: () => {}, style: {} } as unknown as HTMLCanvasElement, cam, () => w, hooks);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const I = input as any;
    const pe = (pointerType: string, pointerId: number, clientX: number, clientY: number, timeStamp: number) => ({ pointerType, pointerId, clientX, clientY, timeStamp, button: 0, buttons: 1, shiftKey: false, target: null, preventDefault() {} });
    const touch = {
      down: (id: number, x: number, y: number, t: number) => I.down(pe('touch', id, x, y, t)),
      move: (id: number, x: number, y: number, t: number) => I.move(pe('touch', id, x, y, t)),
      up: (id: number, x: number, y: number, t: number) => I.up(pe('touch', id, x, y, t)),
    };
    const center = (t: Tile) => cam.worldToScreen(t[0] + 0.5, t[1] + 0.5);
    const tap = (t: Tile, at = 0) => { const [x, y] = center(t); touch.down(1, x, y, at); touch.up(1, x, y, at + 50); };
    return { w, cam, input, touch, tap, modes };
  }

  it('a touch tap with the stream tool starts a route (and tells the HUD a touch happened); a drag pans instead', () => {
    const { input, cam, touch, tap, modes } = rig();
    input.selectTool('belt');
    tap([3, 5]);
    expect(modes).toContain('touch!');
    expect(input.route.waypoints()).toEqual([[3, 5]]);
    expect(modes).toContain('TAP WHERE THE STREAM ENDS');
    const x0 = cam.x;
    touch.down(1, 200, 400, 1000); touch.move(1, 260, 400, 1010); touch.move(1, 280, 400, 1020); touch.up(1, 280, 400, 1030);
    expect((x0 - cam.x) * cam.scale).toBeCloseTo(80);
    expect(input.route.waypoints()).toEqual([[3, 5]]); // the drag was not a tap
  });
  it('a two-finger pinch zooms around its centre, clamped to the same limits as the wheel', () => {
    const { cam, touch } = rig();
    const before = cam.screenToWorld(200, 400);
    touch.down(1, 150, 400, 0); touch.down(2, 250, 400, 1);
    touch.move(2, 350, 400, 10); touch.move(1, 50, 400, 20); // 100 → 300 px apart
    expect(cam.scale).toBeCloseTo(Math.min(MAX_SCALE, 40 * 3));
    const after = cam.screenToWorld(200, 400);
    expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(1e-6);
    touch.up(1, 50, 400, 30); touch.up(2, 350, 400, 31);
    for (let i = 0; i < 5; i++) { touch.down(1, 190, 400, 100 + i * 10); touch.down(2, 210, 400, 101 + i * 10); touch.move(2, 400, 400, 105 + i * 10); touch.up(1, 190, 400, 106 + i * 10); touch.up(2, 400, 400, 107 + i * 10); }
    expect(cam.scale).toBe(MAX_SCALE);
    for (let i = 0; i < 8; i++) { touch.down(1, 0, 400, 300 + i * 10); touch.down(2, 400, 400, 301 + i * 10); touch.move(2, 10, 400, 305 + i * 10); touch.up(1, 0, 400, 306 + i * 10); touch.up(2, 10, 400, 307 + i * 10); }
    expect(cam.scale).toBe(MIN_SCALE);
  });
  it('✓ builds the whole route (through its bends) as ONE undo step; one undo takes all of it back', () => {
    const { w, input, tap } = rig();
    input.selectTool('belt');
    tap([3, 6]); tap([8, 9], 100); tap([3, 9], 200); // start, end, then a bend at the corner
    expect(input.route.waypoints()).toEqual([[3, 6], [3, 9], [8, 9]]);
    expect(input.routeCheck?.valid).toBe(true);
    const h0 = input.history.size;
    expect(input.confirmRoute()).toBe(true);
    const cells = routeCells([[3, 6], [3, 9], [8, 9]]);
    for (const [x, y] of cells) expect(w.get(x, y)?.type).toBe('belt');
    expect(w.get(3, 6)?.dir).toBe(2); // first leg runs down
    expect(w.get(3, 9)?.dir).toBe(1); // the bend turns right
    expect(input.history.size).toBe(h0 + 1);
    expect(input.route.active).toBe(false);
    input.undo();
    for (const [x, y] of cells) expect(w.get(x, y)).toBeUndefined();
    input.redo();
    expect(cells.every(([x, y]) => w.get(x, y)?.type === 'belt')).toBe(true);
  });
  it('a route from a glitch pulls from it (the stream starts next to it, as with the mouse)', () => {
    const { w, input, tap } = rig();
    w.addWell(5, 6, 7);
    input.selectTool('belt');
    tap([5, 6]); tap([5, 10], 100);
    expect(input.confirmRoute()).toBe(true);
    expect(w.get(5, 6)?.type).toBe('well');
    for (let y = 7; y <= 10; y++) expect(w.get(5, y)?.type).toBe('belt');
  });
  it('an invalid route builds nothing and says why; ✗ (cancelRoute) drops the plan', () => {
    const { w, input, tap, modes } = rig();
    w.place('adder', 5, 6, 1, 3, true);
    input.selectTool('belt');
    tap([3, 6]); tap([8, 6], 100);
    expect(input.routeCheck?.valid).toBe(false);
    const n = w.buildings.size, h = input.history.size;
    expect(input.confirmRoute()).toBe(false);
    expect(w.buildings.size).toBe(n);
    expect(input.history.size).toBe(h);
    expect(modes.some((m) => /BLOCKED/.test(m))).toBe(true);
    input.cancelRoute();
    expect(input.route.active).toBe(false);
    expect(input.routeCheck).toBeNull();
  });
  it('switching tool, delete mode or Esc drops a half-planned route', () => {
    const { input, tap } = rig();
    input.selectTool('belt'); tap([3, 6]);
    input.selectTool('adder');
    expect(input.route.active).toBe(false);
    input.selectTool('belt'); tap([3, 6], 100);
    input.toggleDelete();
    expect(input.route.active).toBe(false);
  });
  it('tap a tool then a square places it (one undo step); ROTATE turns the machine just placed; DELETE mode removes by tap', () => {
    const { w, input, tap } = rig();
    input.selectTool('adder');
    const h0 = input.history.size;
    tap([4, 7]);
    const b = w.get(4, 7)!;
    expect(b.type).toBe('adder');
    expect(input.history.size).toBe(h0 + 1);
    const d0 = b.dir;
    input.touchRotate();
    expect(w.get(4, 7)!.dir).toBe((d0 + 1) % 4);
    expect(input.history.size).toBe(h0 + 2);
    tap([6, 7], 100); // the next one faces the same way
    expect(w.get(6, 7)!.dir).toBe((d0 + 1) % 4);
    input.toggleDelete();
    tap([4, 7], 200);
    expect(w.get(4, 7)).toBeUndefined();
    input.undo();
    expect(w.get(4, 7)?.type).toBe('adder');
  });
  it('with nothing armed a tap selects a machine, and ROTATE / T act on it like R / T', () => {
    const { w, input, tap } = rig();
    w.place('subtractor', 4, 7, 1, 3, true);
    tap([4, 7]);
    expect(input.selected?.type).toBe('subtractor');
    const d0 = w.get(4, 7)!.dir;
    input.touchRotate();
    expect(w.get(4, 7)!.dir).toBe((d0 + 1) % 4);
    const m0 = w.modeOf(w.get(4, 7)!);
    input.toggleModeAction();
    expect(w.modeOf(w.get(4, 7)!)).not.toBe(m0);
  });
  it('mouse pointers never go through the touch path (no gestures, no tap routes)', () => {
    const { w, input } = rig();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const I = input as any;
    input.selectTool('belt');
    const [x, y] = I.cam.worldToScreen(3.5, 6.5);
    I.down({ pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, timeStamp: 0, button: 0, buttons: 1, target: I.canvas, preventDefault() {} });
    expect(I.gestures.active).toBe(0);
    I.up({ pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, timeStamp: 30, button: 0, target: I.canvas });
    expect(input.route.active).toBe(false);
    expect(w.get(3, 6)?.type).toBe('belt'); // a mouse click with the stream tool lays a square, as before
  });
});

describe('1.2 touch button and ✓ / ✗ layout', () => {
  const overlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const boxOf = (L: { left: number; top: number; width: number; height: number }): Box => ({ left: L.left, top: L.top, right: L.left + L.width, bottom: L.top + L.height });
  const cases: [string, number, number, Box, Box[]][] = [
    ['phone portrait', 390, 844, { left: 8, top: 738, right: 382, bottom: 806 }, [{ left: 50, top: 10, right: 380, bottom: 205 }]],
    ['phone landscape', 844, 390, { left: 8, top: 284, right: 836, bottom: 352 }, [{ left: 505, top: 10, right: 830, bottom: 205 }]],
    ['tablet', 768, 1024, { left: 8, top: 914, right: 760, bottom: 982 }, [{ left: 430, top: 10, right: 755, bottom: 440 }]],
    ['laptop', 1280, 800, { left: 216, top: 690, right: 1064, bottom: 758 }, [{ left: 853, top: 10, right: 1266, bottom: 400 }]],
  ];
  for (const [name, vw, vh, tb, panels] of cases) {
    it(`${name}: 5 buttons of ${TOUCH_MIN}–${TOUCH_MAX} px, on screen, clear of the toolbar and panels`, () => {
      const L = touchBarLayout(vw, vh, 5, tb, panels);
      expect(L.fits).toBe(true);
      expect(L.size).toBeGreaterThanOrEqual(TOUCH_MIN);
      expect(L.size).toBeLessThanOrEqual(TOUCH_MAX);
      const b = boxOf(L);
      expect(b.left >= 0 && b.top >= 0 && b.right <= vw && b.bottom <= vh).toBe(true);
      for (const a of [tb, ...panels]) expect(overlap(a, b)).toBe(false);
    });
  }
  it('safe-area insets push the bar in; a panel in the way moves it to another edge or shrinks it', () => {
    const tb = { left: 8, top: 738, right: 382, bottom: 806 };
    const L = touchBarLayout(390, 844, 5, tb, [], { l: 30, r: 0, t: 0, b: 0 });
    expect(L.left).toBeGreaterThanOrEqual(30);
    const blocker = { left: 0, top: 600, right: 200, bottom: 736 };
    const L2 = touchBarLayout(390, 844, 5, tb, [blocker]);
    expect(L2.fits).toBe(true);
    expect(overlap(boxOf(L2), blocker)).toBe(false);
    const tiny = touchBarLayout(200, 150, 5, { left: 0, top: 100, right: 200, bottom: 150 }, []);
    expect(tiny.fits).toBe(false);
    expect(tiny.size).toBe(TOUCH_MIN);
  });
  it('✓ / ✗ sits above the end square, else somewhere clear and on screen (never on the toolbar, panels or touch bar)', () => {
    const a = { left: 180, top: 400, right: 220, bottom: 440 };
    const p = confirmPos(a, 120, 52, 390, 844, []);
    expect(p.clear).toBe(true);
    expect(p.top + 52).toBeLessThanOrEqual(a.top);
    const avoid = [{ left: 0, top: 300, right: 390, bottom: 399 }];
    const q = confirmPos(a, 120, 52, 390, 844, avoid);
    expect(q.clear).toBe(true);
    expect(overlap({ left: q.left, top: q.top, right: q.left + 120, bottom: q.top + 52 }, avoid[0])).toBe(false);
    expect(q.top).toBeGreaterThanOrEqual(a.bottom);
    const edge = confirmPos({ left: 0, top: 0, right: 30, bottom: 30 }, 120, 52, 390, 844, []);
    expect(edge.left >= 0 && edge.top >= 0).toBe(true);
  });
});

describe('1.2 version, saves and page setup', () => {
  it('version (now 1.2.2), "Math Matrix // BUILD 1.2.3" on the title screen and in the game', async () => {
    const { readFileSync } = await node('node:fs');
    expect(pkg.version).toBe('1.2.3');
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    expect(hud.match(/Math Matrix \/\/ BUILD 1\.2\.3['<]/g)?.length).toBe(2);
  });
  it('the save format is still v10 (nothing touch-related is saved)', () => {
    const w = emptyWorld();
    expect(serialize(w, new Camera()).version).toBe(10);
  });
  it('the board canvas blocks browser scroll / zoom / long-press; touch buttons are hidden until a touch device shows up', async () => {
    const { readFileSync } = await node('node:fs');
    const css: string = readFileSync('src/style.css', 'utf8');
    expect(css).toMatch(/#floor\s*\{[^}]*touch-action:\s*none/);
    expect(css).toMatch(/-webkit-touch-callout:\s*none/);
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    expect(hud).toMatch(/this\.touchBar\.style\.display = 'none'/);
    expect(hud).toMatch(/this\.touchBar\.style\.display = 'flex'/);
    expect(hud).toMatch(/matchMedia\('\(pointer: coarse\)'\)/);
    expect(hud).toMatch(/touchstart/);
  });
});
