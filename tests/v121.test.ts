/**
 * v1.2.1: the phone layout (☰ menu + slim goal bar), the shorter touch row, the touch zoom-out limit, full screen
 * feature-detection + the Home Screen web app files, the Delete-mode long-press (whole stream, one undo step), the
 * portrait title tint, and the version. Real taps on the menu / goal bar run in the play-test (scripts/playtest.mjs).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMPACT_MAX, HOME_SCREEN_TIP, fullscreenSupport, goalBarInfo, isCompact, isFullscreen, isStandalone, toggleFullscreen, touchMinScale, type GoalWorld } from '../src/ui/mobilehud';
import { TOUCH_MIN, touchBarLayout } from '../src/ui/touchlayout';
import { HOLD_MS, TAP_SLOP } from '../src/game/touch';
import { Camera, FLOOR_HALF, MAX_SCALE, MIN_SCALE, visiblePlayAreaCenter } from '../src/game/camera';
import { World } from '../src/game/world';
import { Input, type InputHooks } from '../src/game/input';
import { serialize } from '../src/game/save';
import pkg from '../package.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);

describe('1.2.1 compact (phone) layout', () => {
  it('only touch screens with a phone-size short side get the ☰ menu + goal bar; tablets and mouse keep the full layout', () => {
    expect(isCompact(true, 390, 844)).toBe(true);
    expect(isCompact(true, 360, 740)).toBe(true);
    expect(isCompact(true, 844, 390)).toBe(true); // phone on its side
    expect(isCompact(true, 768, 1024)).toBe(false); // tablet
    expect(isCompact(true, 1280, 800)).toBe(false);
    expect(isCompact(false, 390, 844)).toBe(false); // a narrow desktop window: unchanged
    expect(COMPACT_MAX).toBe(600);
  });

  const fake = (o: Partial<GoalWorld> & { states?: ('live' | 'build' | 'broken' | 'locked')[] }): GoalWorld => {
    const states = o.states ?? ['build', 'locked', 'locked', 'locked'];
    const liveNow = o.liveNow ?? states.map((s) => s === 'live');
    return { mode: 'story', stage: 1, allDone: false, goals: [0, 9, 16, 25], pins: [{ side: 0 }, { side: 1 }, { side: 2 }, { side: 3 }], liveNow,
      current: liveNow.findIndex((l) => !l), levelState: (i: number) => states[i], ...o };
  };
  it('the goal bar shows the stage, live count, one dot per level and the current target only', () => {
    const g = goalBarInfo(fake({}), 3, 5);
    expect(g).toEqual({ label: 'STAGE 1/3', live: 0, n: 4, states: ['build', 'locked', 'locked', 'locked'], target: 'L1: 0 → TOP PIN' });
    const g2 = goalBarInfo(fake({ states: ['live', 'build', 'locked', 'locked'] }), 3, 5);
    expect([g2.live, g2.target]).toEqual([1, 'L2: 9 → RIGHT PIN']);
    expect(goalBarInfo(fake({ states: ['live', 'broken', 'locked', 'locked'] }), 3, 5).target).toBe('L2 BROKEN · RECONNECT 9');
    expect(goalBarInfo(fake({ states: ['live', 'live', 'live', 'live'] }), 3, 5).target).toBe('ALL LIVE · HOLD 5s');
    expect(goalBarInfo(fake({ allDone: true }), 3, 5).target).toBe('STORY COMPLETE');
    const sb = goalBarInfo(fake({ mode: 'sandbox', goals: [-37, 61, 9, 9] }), 3, 5);
    expect([sb.label, sb.target]).toEqual(['SANDBOX', 'L1: −37 → TOP PIN']);
  });
  it('the goal bar reads a real World (story stage 1)', () => {
    const w = new World(42);
    const g = goalBarInfo(w, 3, 5);
    expect(g.label).toBe('STAGE 1/3');
    expect(g.n).toBe(w.levelCount);
    expect(g.target).toMatch(/^L1: /);
  });
  it('hud.ts: the ☰ menu has PAUSE, SETTINGS, HELP?, CONTROLS, FULL SCREEN and CLEAR BOARD (with its confirm), and a tap outside closes it', async () => {
    const { readFileSync } = await node('node:fs');
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    const items = [...hud.matchAll(/mi\('([^']+)'/g)].map((m) => m[1]);
    expect(items).toEqual(['PAUSE', 'SETTINGS', 'HELP?', '⌨ CONTROLS', '⛶ FULL SCREEN', 'CLEAR BOARD']);
    expect(hud).toMatch(/mi\('CLEAR BOARD', \(\) => this\.confirm\('CLEAR BOARD\?'/);
    expect(hud).toMatch(/document\.addEventListener\('pointerdown'[\s\S]{0,200}this\.closeMenu\(\)/);
    const css: string = readFileSync('src/style.css', 'utf8');
    expect(css).toMatch(/html\.compact \.topright, html\.compact \.brand \{ display: none !important; \}/);
    expect(css).toMatch(/html\.compact \.mbar \{[^}]*height: 44px/);
    expect(css).toMatch(/\.mbar, \.mmenu, \.mpanel \{ display: none; \}/); // desktop: none of it
  });
  it('the opening view on a phone centres the CPU between the goal bar and the touch row', () => {
    const [x, y] = visiblePlayAreaCenter(390, 844, 1.25, true);
    expect(x).toBe(195);
    expect(y).toBeGreaterThan(56 + 80);
    expect(y).toBeLessThan(844 - 160);
    expect(visiblePlayAreaCenter(1440, 900, 1)).toEqual(visiblePlayAreaCenter(1440, 900, 1, false)); // desktop unchanged
  });
});

describe('1.2.1 shorter touch row', () => {
  it('phones: buttons 44 px tall (still ≥ 44 wide), clear of the toolbar and the goal bar', () => {
    const tb = { left: 8, top: 738, right: 382, bottom: 806 };
    const bar = { left: 8, top: 6, right: 382, bottom: 50 };
    const L = touchBarLayout(390, 844, 5, tb, [bar], undefined, true);
    expect(L.fits).toBe(true);
    expect(L.bh).toBe(TOUCH_MIN);
    expect(L.height).toBe(TOUCH_MIN);
    expect(L.size).toBeGreaterThanOrEqual(TOUCH_MIN);
    expect(L.top + L.height).toBeLessThanOrEqual(tb.top);
    const full = touchBarLayout(390, 844, 5, tb, [bar]);
    expect(full.bh).toBe(full.size); // tablets: square buttons as in 1.2
    expect(L.height).toBeLessThan(full.height);
  });
});

describe('1.2.1 zoom out further on touch', () => {
  it('the touch limit lets the whole board fit the short side; it is computed from the board and the screen', () => {
    for (const [vw, vh] of [[390, 844], [360, 740], [844, 390], [768, 1024]]) {
      const s = touchMinScale(vw, vh);
      expect(2 * FLOOR_HALF * s).toBeLessThanOrEqual(Math.min(vw, vh));
      expect(s).toBeLessThanOrEqual(MIN_SCALE);
    }
    expect(touchMinScale(390, 844)).toBeCloseTo((390 - 8) / 96);
    expect(touchMinScale(4000, 4000)).toBe(MIN_SCALE); // never zooms out less than the mouse can
    expect(touchMinScale(100, 100)).toBe(2);
  });
  it('Camera.zoomAt honours the limit; a fresh camera (mouse) keeps MIN_SCALE', () => {
    const c = new Camera();
    expect(c.minScale).toBe(MIN_SCALE);
    for (let i = 0; i < 40; i++) c.zoomAt(400, 300, 0.5);
    expect(c.scale).toBe(MIN_SCALE);
    c.width = 390; c.height = 844; c.minScale = touchMinScale(390, 844);
    for (let i = 0; i < 40; i++) c.zoomAt(195, 422, 0.5);
    expect(c.scale).toBeCloseTo(touchMinScale(390, 844));
    for (let i = 0; i < 40; i++) c.zoomAt(195, 422, 2);
    expect(c.scale).toBe(MAX_SCALE);
  });
});

describe('1.2.1 full screen', () => {
  it('feature-detects the standard API, the webkit prefix, and none (iPhone Safari)', () => {
    expect(fullscreenSupport({ fullscreenEnabled: true }, { requestFullscreen() {} })).toBe('standard');
    expect(fullscreenSupport({ webkitFullscreenEnabled: true }, { webkitRequestFullscreen() {} })).toBe('webkit');
    expect(fullscreenSupport({}, {})).toBe('none');
    expect(fullscreenSupport({ fullscreenEnabled: false }, { requestFullscreen() {} })).toBe('none');
    expect(isFullscreen({ fullscreenElement: {} })).toBe(true);
    expect(isFullscreen({ webkitFullscreenElement: {} })).toBe(true);
    expect(isFullscreen({})).toBe(false);
    expect(isStandalone({ navigator: { standalone: true } })).toBe(true);
    expect(isStandalone({ navigator: {}, matchMedia: (q: string) => ({ matches: q === '(display-mode: standalone)' }) })).toBe(true);
    expect(isStandalone({ navigator: {}, matchMedia: () => ({ matches: false }) })).toBe(false);
  });
  it('toggles with whichever API exists, and says "unsupported" (→ the Home Screen tip) where there is none', async () => {
    const calls: string[] = [];
    const doc: Record<string, unknown> = { fullscreenEnabled: true, fullscreenElement: null, exitFullscreen: async () => { calls.push('exit'); } };
    const el = { requestFullscreen: async () => { calls.push('req'); } };
    expect(await toggleFullscreen(doc, el)).toBe('on');
    doc.fullscreenElement = el;
    expect(await toggleFullscreen(doc, el)).toBe('off');
    const wdoc = { webkitFullscreenEnabled: true, webkitExitFullscreen() { calls.push('wexit'); } };
    const wel = { webkitRequestFullscreen() { calls.push('wreq'); } };
    expect(await toggleFullscreen(wdoc, wel)).toBe('on');
    expect(await toggleFullscreen({}, {})).toBe('unsupported');
    expect(await toggleFullscreen({ fullscreenEnabled: true }, { requestFullscreen: async () => { throw new Error('denied'); } })).toBe('unsupported');
    expect(calls).toEqual(['req', 'exit', 'wreq']);
    expect(HOME_SCREEN_TIP).toMatch(/Share/);
    expect(HOME_SCREEN_TIP).toMatch(/Add to Home Screen/);
  });
  it('the web app manifest, icons and Home Screen meta tags are there (no personal info)', async () => {
    const fs = await node('node:fs');
    const m = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
    expect(m.name).toBe('Numberz');
    expect(['standalone', 'fullscreen']).toContain(m.display);
    expect(m.background_color).toBe('#000000');
    expect(m.theme_color).toBe('#000000');
    expect(m.start_url).toBe('/numberz/');
    expect(m.scope).toBe('/numberz/');
    for (const ic of m.icons) {
      expect(ic.src.startsWith('/numberz/')).toBe(true);
      const f = `public${ic.src.slice('/numberz'.length)}`;
      expect(fs.existsSync(f)).toBe(true);
      const b: Uint8Array = fs.readFileSync(f);
      expect([...b.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
      const w = (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19];
      expect(`${w}x${w}`).toBe(ic.sizes);
    }
    expect(fs.existsSync('public/icons/apple-touch-icon.png')).toBe(true);
    expect(JSON.stringify(m)).not.toMatch(/@|http/i); // no addresses or links (the v1.1 name scan covers public/ too)
    expect(Object.keys(m).sort()).toEqual(['background_color', 'description', 'display', 'display_override', 'icons', 'name', 'orientation', 'scope', 'short_name', 'start_url', 'theme_color']);
    const html: string = fs.readFileSync('index.html', 'utf8');
    for (const t of ['rel="manifest" href="/numberz/manifest.webmanifest"', 'rel="apple-touch-icon"', 'name="apple-mobile-web-app-capable" content="yes"', 'name="mobile-web-app-capable" content="yes"', 'name="apple-mobile-web-app-status-bar-style"'])
      expect(html).toContain(t);
  });
  it('the production server still answers /privacy and the game, and serves the manifest + icons as files', async () => {
    const fs = await node('node:fs');
    const os = await node('node:os');
    const pathM = await node('node:path');
    const http = await node('node:http');
    const handler = (await node('serve-handler')).default;
    const dir = fs.mkdtempSync(pathM.join(os.tmpdir(), 'numberz-dist-'));
    fs.writeFileSync(pathM.join(dir, 'index.html'), '<title>GAME</title>');
    fs.copyFileSync('public/privacy.html', pathM.join(dir, 'privacy.html'));
    fs.copyFileSync('public/manifest.webmanifest', pathM.join(dir, 'manifest.webmanifest'));
    fs.mkdirSync(pathM.join(dir, 'icons'));
    fs.copyFileSync('public/icons/icon-192.png', pathM.join(dir, 'icons', 'icon-192.png'));
    const conf = JSON.parse(fs.readFileSync('public/serve.json', 'utf8'));
    const server = http.createServer((req: unknown, res: unknown) => handler(req, res, { public: dir, ...conf }));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const get = async (p: string) => { const r = await fetch(`http://127.0.0.1:${port}${p}`); return { status: r.status, type: r.headers.get('content-type') ?? '', text: await r.text() }; };
    try {
      const man = await get('/manifest.webmanifest');
      expect(man.status).toBe(200);
      expect(man.type).toMatch(/manifest\+json/);
      expect(JSON.parse(man.text).name).toBe('Numberz');
      const ic = await get('/icons/icon-192.png');
      expect(ic.type).toMatch(/image\/png/);
      expect((await get('/privacy')).text).toContain('Privacy Statement');
      expect((await get('/some/where')).text).toContain('GAME');
    } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('1.2.1 Delete mode: a long-press removes the whole stream', () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: () => {} }; });
  afterAll(() => { delete (globalThis as { window?: unknown }).window; });
  afterEach(() => { vi.useRealTimers(); });
  function rig() {
    const w = new World(5); w.unlockAll(); w.clearFloor(); w.clearWells();
    const modes: string[] = [];
    const hooks = { onEdit: () => {}, onDenied: () => {}, togglePause: () => {}, toggleHelp: () => {}, closeOverlays: () => true, isModalOpen: () => false, onMode: (m: string) => modes.push(m) } as unknown as InputHooks;
    const cam = new Camera(); cam.width = 400; cam.height = 800; cam.scale = 40; cam.x = 0.5; cam.y = 0.5;
    const input = new Input({ addEventListener: () => {}, style: {} } as unknown as HTMLCanvasElement, cam, () => w, hooks);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const I = input as any;
    const pe = (id: number, x: number, y: number, t: number) => ({ pointerType: 'touch', pointerId: id, clientX: x, clientY: y, timeStamp: t, button: 0, buttons: 1, target: null, preventDefault() {} });
    const at = (x: number, y: number) => cam.worldToScreen(x + 0.5, y + 0.5);
    // a stream of 6 squares (3,6) → (8,6), plus a separate one at (3,9) → (5,9)
    for (let x = 3; x <= 8; x++) w.place('belt', x, 6, 1, 3, true);
    for (let x = 3; x <= 5; x++) w.place('belt', x, 9, 1, 3, true);
    return { w, cam, input, I, pe, at, modes };
  }
  it('holding HOLD_MS on a stream glows it (all its squares) and then removes all of it as ONE undo step; lifting is not a tap', () => {
    vi.useFakeTimers();
    const { w, input, I, pe, at, modes } = rig();
    input.toggleDelete();
    const h0 = input.history.size;
    const [x, y] = at(5, 6);
    I.down(pe(1, x, y, 0));
    expect(input.hold?.tiles.length).toBe(6);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(w.get(5, 6)?.type).toBe('belt');
    vi.advanceTimersByTime(1);
    for (let i = 3; i <= 8; i++) expect(w.get(i, 6)).toBeUndefined();
    expect(w.get(3, 9)?.type).toBe('belt'); // the other stream stays
    expect(input.history.size).toBe(h0 + 1);
    expect(input.hold).toBeNull();
    expect(modes.some((m) => /WHOLE STREAM/.test(m))).toBe(true);
    I.up(pe(1, x, y, HOLD_MS + 20));
    expect(input.history.size).toBe(h0 + 1); // no extra tap-delete
    input.undo();
    for (let i = 3; i <= 8; i++) expect(w.get(i, 6)?.type).toBe('belt');
  });
  it('a quick tap still removes just one piece; moving past the slop cancels the hold (it pans instead)', () => {
    vi.useFakeTimers();
    const { w, input, I, pe, at } = rig();
    input.toggleDelete();
    const [x, y] = at(5, 6);
    I.down(pe(1, x, y, 0));
    vi.advanceTimersByTime(100);
    I.up(pe(1, x, y, 100));
    vi.advanceTimersByTime(HOLD_MS);
    expect(w.get(5, 6)).toBeUndefined();
    expect(w.get(4, 6)?.type).toBe('belt');
    const [x2, y2] = at(3, 9);
    I.down(pe(2, x2, y2, 1000));
    I.move(pe(2, x2 + TAP_SLOP + 5, y2, 1050));
    expect(input.hold).toBeNull();
    vi.advanceTimersByTime(HOLD_MS * 2);
    I.up(pe(2, x2 + TAP_SLOP + 5, y2, 2000));
    for (let i = 3; i <= 5; i++) expect(w.get(i, 9)?.type).toBe('belt');
  });
  it('no long-press outside Delete mode, on a machine, or with a second finger down', () => {
    vi.useFakeTimers();
    const { w, input, I, pe, at } = rig();
    const [x, y] = at(5, 6);
    I.down(pe(1, x, y, 0));
    expect(input.hold).toBeNull();
    I.up(pe(1, x, y, 10));
    input.toggleDelete();
    w.place('adder', 10, 10, 1, 3, true);
    const [ax, ay] = at(10, 10);
    I.down(pe(1, ax, ay, 100));
    expect(input.hold).toBeNull();
    I.up(pe(1, ax, ay, 900)); // a long hold on a machine is not a tap either: nothing happens
    I.down(pe(1, x, y, 2000));
    I.down(pe(2, x + 60, y, 2010));
    I.move(pe(2, x + 90, y, 2020));
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(w.get(5, 6)?.type).toBe('belt');
  });
});

describe('1.2.1 title screen, welcome tip, version', () => {
  it('portrait: the tint starts below the cat face (no dark cloud on it); the landscape scrim is unchanged', async () => {
    const { readFileSync } = await node('node:fs');
    const css: string = readFileSync('src/style.css', 'utf8');
    expect(css).toMatch(/\.splash\.portrait \.splashscrim \{\s*background: linear-gradient\(to bottom, rgba\(0,0,0,0\) 0, rgba\(0,0,0,0\) var\(--faceb/);
    expect(css).toContain('radial-gradient(ellipse 44% 20% at 50% 20%, rgba(0,0,0,.82) 0%'); // landscape (1.1.1) as before
    const hud: string = readFileSync('src/ui/hud.ts', 'utf8');
    expect(hud).toMatch(/--faceb/);
  });
  it('the welcome tip has touch wording on touch screens (no "hit [1]")', async () => {
    const { readFileSync } = await node('node:fs');
    const main: string = readFileSync('src/main.ts', 'utf8');
    const i = main.indexOf("hud.showTipBox('WELCOME TO NUMBERZ'");
    const block = main.slice(i, i + 600);
    expect(block).toMatch(/hud\.touchMode\s*\?\s*'<ul><li>Tap the STREAM tool/);
    const touchText = block.slice(block.indexOf('? \''), block.indexOf(": '"));
    expect(touchText).not.toMatch(/hit \[1\]/);
  });
  it('version 1.2.2, "Math Matrix // BUILD 1.3", saves still v10', async () => {
    const { readFileSync } = await node('node:fs');
    expect(pkg.version).toBe('1.3.1');
    expect(readFileSync('src/ui/hud.ts', 'utf8').match(/Math Matrix \/\/ BUILD 1\.3\.1['<]/g)?.length).toBe(2);
    expect(serialize(new World(5), new Camera()).version).toBe(10);
  });
});
