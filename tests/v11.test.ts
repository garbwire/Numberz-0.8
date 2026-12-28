/**
 * v1.1: Exponent (replaces Square + Cube), Factorial (replaces Divide), the 1.1 toolbar order, the 9999 sandbox mode,
 * negative sandbox glitches, the calculator's tool buttons (shared math), the Konami code, the /privacy page,
 * save format v10 (old Dividers / Squares / Cubes become streams) and no names in the shipped source.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ALL_UNLOCKS, TOOL_INFO, TOOL_ORDER, World } from '../src/game/world';
import { DEFAULT_SANDBOX, capFor, sandboxGoals, sandboxWells, type SandboxConfig } from '../src/game/board';
import { EXTREME_CAP, bandWidth, clampNum, isPrime } from '../src/game/numbers';
import { KONAMI, evaluate, konamiStep, type KeyPress } from '../src/game/calc';
import * as TM from '../src/game/toolmath';
import { Input, type InputHooks } from '../src/game/input';
import { Camera } from '../src/game/camera';
import { deserialize, lastMigration, serialize } from '../src/game/save';
import { TIER_SHORT, fmt } from '../src/game/render';
import UPGRADES from '../src/data/upgrades.json';
import pkg from '../package.json';

// node built-ins without @types/node (same trick as goals.test.ts)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);

describe('1.1 tools', () => {
  it('Exponent takes bottom-left tier 3 (target 97), Factorial bottom-left tier 1 (target 25); no Divide, Square or Cube left', () => {
    const bl = UPGRADES.tracks[3].tiers;
    expect([bl[0].target, bl[0].unlocks]).toEqual([25, ['exponent']]);
    expect([bl[2].target, bl[2].unlocks]).toEqual([97, ['factorial']]);
    const everything = JSON.stringify(UPGRADES) + JSON.stringify(TOOL_INFO) + TOOL_ORDER.join() + ALL_UNLOCKS.join();
    for (const gone of ['divider', 'square', 'cube']) expect(everything).not.toContain(`"${gone}"`);
    expect(TOOL_ORDER).not.toContain('divider');
    expect(TIER_SHORT.exponent).toBe('A^B');
    expect(TIER_SHORT.factorial).toBe('n!');
  });
  it('toolbar order and keys: 1 Stream … 0 Mirror, M Exponent, N Negate, B +1/−1, V Sum', () => {
    expect(TOOL_ORDER.map((t) => `${TOOL_INFO[t].key} ${TOOL_INFO[t].label}`)).toEqual([
      '1 STREAM', '2 ADD', '3 MULTIPLY', '4 SUBTRACT', '5 SPLITTER', '6 REPEATER', '7 WORMHOLE', '8 COMBINE', '9 MIRROR', '0 EXPONENT',
      'M FACTORIAL', 'N NEGATE', 'B +1 / −1', 'V SUM']);
  });
  it('Exponent: two inputs, A^B, T swaps; cap and waiting', () => {
    expect(World.compute('exponent', 0, 5, 2)!.r).toBe(25);
    expect(World.compute('exponent', 1, 5, 2)!.r).toBe(32);
    expect(World.compute('exponent', 0, 3, -1)).toBeNull();
    expect(World.compute('exponent', 0, 10, 3, null, 999)!.r).toBe(999);
    expect(World.compute('exponent', 0, 10, 3, null, EXTREME_CAP)!.r).toBe(1000);
    expect(World.symbol('exponent')).toBe('^');
  });
  it('Factorial: one input, n!, 0! = 1, negative waits, past the cap → the max', () => {
    expect([0, 1, 2, 3, 4].map((n) => World.compute('factorial', 0, n, null)!.r)).toEqual([1, 1, 2, 6, 24]);
    expect(World.compute('factorial', 0, -1, null)).toBeNull();
    const big = World.compute('factorial', 0, 6, null, null, 99)!;
    expect([big.raw, big.r, big.clamped]).toEqual([720, 99, true]);
    expect(World.compute('factorial', 0, 9999, null, null, EXTREME_CAP)!.r).toBe(9999); // no hang, no NaN
    expect(World.symbol('factorial')).toBe('!');
    expect(fmt(World.compute('factorial', 0, 99, null)!.raw)).toBe('HUGE'); // the MAX notice stays readable
  });
});

describe('1.1 save format v10: old Dividers, Squares and Cubes become streams', () => {
  it('a v9 save with a Divider, a Square and a Cube loads them as streams facing the same way, and says how many', () => {
    const w = new World(4242);
    w.cornersOn = true; w.upTier = [1, 1, 1, 3]; w.refreshUnlocks();
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    d.version = 9;
    d.buildings.push({ t: 'divider', x: 30, y: 30, d: 1, a: 8, m: 1 }, { t: 'square', x: 32, y: 30, d: 2, a: 4 }, { t: 'cube', x: 34, y: 30, d: 3 }, { t: 'adder', x: 36, y: 30, d: 0 });
    const w2 = deserialize(d, new Camera());
    for (const [x, dir] of [[30, 1], [32, 2], [34, 3]]) {
      const b = w2.get(x, 30)!;
      expect(b.type).toBe('belt');
      expect(b.dir).toBe(dir);
      expect(b.inDir).toBe((dir + 2) % 4);
    }
    expect(w2.get(36, 30)!.type).toBe('adder');
    expect(lastMigration.tools).toBe(3);
    // the corner slots carry over: BL tiers 1 and 3 now give Factorial and Exponent
    expect(w2.isUnlocked('factorial') && w2.isUnlocked('exponent')).toBe(true);
  });
  it('a sandbox with Divide / Square / Cube switched off loads with those handicaps dropped', () => {
    const w = new World(5); w.setupSandbox({ ...DEFAULT_SANDBOX });
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    d.version = 9; d.sandbox.disabled = ['divider', 'square', 'cube', 'mirror'];
    expect(deserialize(d).sandbox!.disabled).toEqual(['mirror']);
  });
  it('new pieces round-trip: an Exponent with T and held numbers, a Factorial; v10 is written', () => {
    const w = new World(77); w.unlockAll();
    const e = w.place('exponent', 30, 30, 1, undefined, true)!; e.mode = 1; e.a = 3;
    const f = w.place('factorial', 33, 30, 1, undefined, true)!; f.a = 4;
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    expect(d.version).toBe(10);
    const w2 = deserialize(d);
    expect([w2.get(30, 30)!.type, w2.get(30, 30)!.mode, w2.get(30, 30)!.a]).toEqual(['exponent', 1, 3]);
    expect([w2.get(33, 30)!.type, w2.get(33, 30)!.a]).toEqual(['factorial', 4]);
  });
});

describe('1.1 sandbox: 9999 EXTREME mode', () => {
  it('cap 9999, colors spread over ±9999, primes known up to 9999', () => {
    expect(capFor({ big: false, extreme: true })).toBe(9999);
    expect(capFor({ big: true })).toBe(999);
    expect(capFor(null)).toBe(99);
    const w = new World(8); w.setupSandbox({ ...DEFAULT_SANDBOX, extreme: true });
    expect(w.cap).toBe(9999);
    expect(bandWidth(9999)).toBe(1000);
    expect(isPrime(9973)).toBe(true);
    expect(clampNum(12000, 9999)).toBe(9999);
  });
  it('goals scale with it (bigger numbers than 999 mode) and stay under the cap; the save keeps the mode; bests are kept apart', () => {
    let over999 = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = new World(seed); w.setupSandbox({ ...DEFAULT_SANDBOX, hub: 6, extreme: true });
      for (const g of w.goals) { expect(Math.abs(g)).toBeLessThan(9999); if (g > 999) over999++; }
      const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w, new Camera()))));
      expect(w2.sandbox!.extreme).toBe(true);
      expect(w2.goals).toEqual(w.goals);
    }
    expect(over999).toBeGreaterThan(0);
  });
});

/** Every value reachable with up to two machine layers of + × − from these wells, worked out with the GAME's own math. */
function reachable(wells: number[], cfg: SandboxConfig): Set<number> {
  const cap = capFor(cfg);
  const off = new Set(cfg.disabled);
  let layer = new Set(wells);
  const made = new Set<number>();
  for (let k = 0; k < 2; k++) {
    const next = new Set(layer);
    for (const a of layer) for (const b of layer) for (const t of ['adder', 'multiplier', 'subtractor'] as const) {
      if (off.has(t)) continue;
      const r = World.compute(t, 0, a, b, null, cap);
      if (r) { next.add(r.r); made.add(r.r); }
    }
    layer = next;
  }
  return made;
}

describe('1.1 sandbox: negative glitches when negatives are ON', () => {
  const seeds = Array.from({ length: 40 }, (_, i) => 1000 + i * 37);
  it('1 or 2 glitches from −1 to −9, still at least two 1s; negatives OFF gives exactly the old wells', () => {
    const counts = new Set<number>();
    for (const seed of seeds) {
      const cfg = { ...DEFAULT_SANDBOX, negatives: true };
      const vals = sandboxWells(seed, cfg).map((w) => w.value);
      const neg = vals.filter((v) => v < 0);
      expect(neg.length === 1 || neg.length === 2, `seed ${seed}`).toBe(true);
      counts.add(neg.length);
      for (const v of neg) expect(v >= -9 && v <= -1).toBe(true);
      expect(vals.filter((v) => v === 1).length).toBeGreaterThanOrEqual(2);
      expect(vals.length).toBe(cfg.wells);
      // OFF: positives only, identical to a negatives-OFF board
      const off = sandboxWells(seed, { ...DEFAULT_SANDBOX }).map((w) => w.value);
      expect(off.every((v) => v >= 1 && v <= 9)).toBe(true);
    }
    expect([...counts].sort()).toEqual([1, 2]);
  });
  it('even the smallest board (4 glitches) keeps its two 1s', () => {
    for (const seed of seeds) {
      const vals = sandboxWells(seed, { ...DEFAULT_SANDBOX, wells: 4, negatives: true }).map((w) => w.value);
      expect(vals.filter((v) => v === 1).length).toBeGreaterThanOrEqual(2);
      expect(vals.some((v) => v < 0)).toBe(true);
    }
  });
  it('a new sandbox with negatives ON really gets them, and every goal can be made from its glitches', () => {
    for (const seed of seeds.slice(0, 12)) for (const extra of [{}, { big: true }, { extreme: true }, { disabled: ['multiplier'] }]) {
      const cfg = { ...DEFAULT_SANDBOX, hub: 5, negatives: true, ...extra };
      const w = new World(seed); w.setupSandbox(cfg);
      const wells = [...w.buildings].filter((b) => b.type === 'well').map((b) => b.value);
      expect(wells.some((v) => v < 0)).toBe(true);
      const can = reachable(wells, cfg);
      for (const g of w.goals) expect(can.has(g), `seed ${seed} ${JSON.stringify(extra)} goal ${g}`).toBe(true);
    }
  });
  it('a saved sandbox keeps the glitches it was saved with (negative ones too)', () => {
    const w = new World(31); w.setupSandbox({ ...DEFAULT_SANDBOX, negatives: true });
    const before = [...w.buildings].filter((b) => b.type === 'well').map((b) => `${b.x},${b.y}:${b.value}`).sort();
    const w2 = deserialize(JSON.parse(JSON.stringify(serialize(w, new Camera()))));
    expect([...w2.buildings].filter((b) => b.type === 'well').map((b) => `${b.x},${b.y}:${b.value}`).sort()).toEqual(before);
  });
  it('a negatives-ON sandbox saved by 1.0 (all glitches positive) keeps its glitches AND its goals', () => {
    const seed = 2024;
    const w = new World(seed); w.setupSandbox({ ...DEFAULT_SANDBOX }); // 1.0 boards: positive glitches only
    const d = JSON.parse(JSON.stringify(serialize(w, new Camera())));
    d.version = 9; d.sandbox.negatives = true; d.sandbox.extreme = undefined;
    const oldWells = sandboxWells(seed, { ...DEFAULT_SANDBOX });
    const oldGoals = sandboxGoals(seed, { ...DEFAULT_SANDBOX, negatives: true }, oldWells);
    const w2 = deserialize(d);
    expect([...w2.buildings].filter((b) => b.type === 'well').every((b) => b.value > 0)).toBe(true);
    expect(w2.goals).toEqual(oldGoals);
  });
  it('goals for negatives-OFF sandboxes are unchanged by 1.1 and reachable', () => {
    for (const seed of seeds.slice(0, 12)) {
      const cfg = { ...DEFAULT_SANDBOX, hub: 6 };
      const wells = sandboxWells(seed, cfg);
      const goals = sandboxGoals(seed, cfg, wells);
      const can = reachable(wells.map((x) => x.value), cfg);
      for (const g of goals) expect(can.has(g)).toBe(true);
    }
  });
});

describe('1.1 hidden calculator: tool buttons share the tools\' math', () => {
  it('^, n!, ‖, sum(), mir(), neg(), inc(), dec()', () => {
    expect(evaluate('5^2')).toBe(25);
    expect(evaluate('2^3^2')).toBe(512);
    expect(evaluate('-2^2')).toBe(-4);
    expect(evaluate('(-2)^3')).toBe(-8);
    expect(evaluate('2^-1')).toBeNull(); // a negative power: the tool would wait
    expect(evaluate('4!')).toBe(24);
    expect(evaluate('0!')).toBe(1);
    expect(evaluate('3!!')).toBe(720);
    expect(evaluate('(0-3)!')).toBeNull();
    expect(evaluate('2.5!')).toBeNull();
    expect(evaluate('4‖7')).toBe(47);
    expect(evaluate('4|7+1')).toBe(48);
    expect(evaluate('sum(99)')).toBe(9);
    expect(evaluate('SUM(−47)')).toBe(-2);
    expect(evaluate('mir(37)')).toBe(73);
    expect(evaluate('neg(7)')).toBe(-7);
    expect(evaluate('inc(7)×dec(7)')).toBe(48);
    expect(evaluate('foo(1)')).toBeNull();
    expect(evaluate('200!')).toBeNull(); // too big to show
  });
  it('every calculator tool gives the same answer as the tool (before the cap)', () => {
    for (let a = -12; a <= 12; a++) {
      const neg = (v: number) => (v < 0 ? `(0-${-v})` : String(v));
      expect(evaluate(`sum(${neg(a)})`)).toBe(World.compute('root', 0, a, null, null, 1e9)!.r);
      expect(evaluate(`mir(${neg(a)})`)).toBe(World.compute('mirror', 0, a, null, null, 1e9)!.r);
      expect(evaluate(`neg(${neg(a)})`)).toBe(World.compute('negate', 0, a, null, null, 1e9)!.r);
      expect(evaluate(`inc(${neg(a)})`)).toBe(World.compute('incdec', 0, a, null, null, 1e9)!.r);
      expect(evaluate(`dec(${neg(a)})`)).toBe(World.compute('incdec', 1, a, null, null, 1e9)!.r);
      if (a >= 0 && a <= 10) expect(evaluate(`${a}!`)).toBe(World.compute('factorial', 0, a, null, null, 1e9)!.r);
      for (const b of [0, 1, 2, 3, 7]) {
        expect(evaluate(`(${neg(a)})^${b}`)).toBe(World.compute('exponent', 0, a, b, null, 1e9)!.r);
        expect(evaluate(`${neg(a)}‖${b}`)).toBe(World.compute('combine', 0, a, b, null, 1e9)!.r);
      }
    }
    expect(TM.power(5, 2)).toBe(25);
  });
});

describe('1.1 Konami code opens the calculator', () => {
  it('↑↑↓↓←→←→ A B within a few seconds; too slow, wrong order or extra keys do nothing', () => {
    const seq: KeyPress[] = [];
    expect(KONAMI.map((k, i) => konamiStep(seq, k, i * 300))).toEqual([...Array(9).fill(false), true]);
    const slow: KeyPress[] = [];
    expect(KONAMI.map((k, i) => konamiStep(slow, k, i * 800)).includes(true)).toBe(false); // 7.2 s
    const wrong: KeyPress[] = [];
    expect(['arrowup', 'arrowdown', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'a', 'b'].map((k, i) => konamiStep(wrong, k, i * 100)).includes(true)).toBe(false);
    const late: KeyPress[] = []; // stray keys before the code don't spoil it
    for (const k of ['x', 'arrowup', '3']) konamiStep(late, k, 0);
    expect(KONAMI.map((k, i) => konamiStep(late, k, 100 + i * 100))[9]).toBe(true);
  });

  const listeners: unknown[] = [];
  beforeAll(() => { (globalThis as { window?: unknown }).window = { addEventListener: (...a: unknown[]) => listeners.push(a) }; });
  afterAll(() => { delete (globalThis as { window?: unknown }).window; vi.restoreAllMocks(); });
  function rig() {
    const w = new World(5); w.unlockAll();
    const calls: string[] = [];
    const hooks: InputHooks = {
      onEdit: () => {}, onDenied: () => {}, togglePause: () => {}, toggleHelp: () => {}, closeOverlays: () => true, isModalOpen: () => false,
      onMode: () => {}, openCalc: () => calls.push('calc'),
    };
    const cam = new Camera();
    const input = new Input({ addEventListener: () => {} } as unknown as HTMLCanvasElement, cam, () => w, hooks);
    const keyNames: Record<string, string> = { arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight' };
    const press = (key: string, repeat = false) => (input as unknown as { key(e: unknown): void }).key({ key: keyNames[key] ?? key, repeat, target: {}, preventDefault: () => {} });
    return { cam, calls, press, input };
  }
  it('in the game: the code opens the calculator, the tool in hand stays (B does not pick +1/−1), = only zooms', () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { cam, calls, press, input } = rig();
    press('3'); expect(input.tool).toBe('multiplier');
    for (const k of KONAMI) { press(k); now += 250; }
    expect(calls).toEqual(['calc']);
    expect(input.tool).toBe('multiplier');
    // a lone B still picks +1/−1
    now += 6000; press('b'); expect(input.tool).toBe('incdec');
    // held arrow keys (auto-repeat) do not count as presses
    const s0 = cam.scale;
    press('='); expect(cam.scale).toBeGreaterThan(s0);
    expect(calls).toEqual(['calc']);
  });
  it('auto-repeated arrows are ignored by the code', () => {
    let now = 50000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { calls, press } = rig();
    press('arrowup'); press('arrowup', true); press('arrowup'); // repeat ignored: still ↑↑
    for (const k of KONAMI.slice(2)) { press(k); now += 100; }
    expect(calls).toEqual(['calc']);
  });
});

describe('1.1 privacy page', () => {
  it('public/privacy.html has the statement, a way back, and no contact placeholder or email line', async () => {
    const { readFileSync } = await node('node:fs');
    const html: string = readFileSync('public/privacy.html', 'utf8');
    expect(html).toContain('Privacy Statement');
    expect(html).toContain('What we collect');
    expect(html).toContain('href="/"');
    expect(html).not.toMatch(/CONTACT|Email us|mailto:|@/i);
    expect(html).not.toMatch(/<script/i); // no scripts, no tracking
  });
  it('/privacy is routed before the "everything else → the game" fallback: serve.json order, start script, dev/preview plugin', async () => {
    const { readFileSync } = await node('node:fs');
    const conf = JSON.parse(readFileSync('public/serve.json', 'utf8'));
    expect(conf.rewrites[0]).toEqual({ source: '/privacy', destination: '/privacy.html' });
    // the fallback (any other path → the game) must not catch the rewritten /privacy.html: serve applies rules in a chain
    expect(conf.rewrites.at(-1)).toEqual({ source: '!/privacy.html', destination: '/index.html' });
    // --single would put its own "**" rule FIRST and swallow /privacy, so the start script relies on serve.json instead
    expect(pkg.scripts.start).not.toContain('--single');
    expect(pkg.scripts.start).toContain('dist');
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("'/numberz/privacy.html'"); // dev/preview rewrite target sits under the /numberz/ base
  });
  it('the production server (serve-handler with dist/serve.json) answers /privacy with the page and other paths with the game', async () => {
    const fs = await node('node:fs');
    const os = await node('node:os');
    const pathM = await node('node:path');
    const http = await node('node:http');
    const handler = (await node('serve-handler')).default;
    const dir = fs.mkdtempSync(pathM.join(os.tmpdir(), 'numberz-dist-'));
    fs.writeFileSync(pathM.join(dir, 'index.html'), '<title>GAME</title>');
    fs.copyFileSync('public/privacy.html', pathM.join(dir, 'privacy.html'));
    const conf = JSON.parse(fs.readFileSync('public/serve.json', 'utf8'));
    const server = http.createServer((req: unknown, res: unknown) => handler(req, res, { public: dir, ...conf }));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const get = async (p: string) => { const r = await fetch(`http://127.0.0.1:${port}${p}`); return { status: r.status, text: await r.text() }; };
    try {
      const priv = await get('/privacy');
      expect(priv.status).toBe(200);
      expect(priv.text).toContain('Privacy Statement');
      expect((await get('/privacy.html')).text).toContain('Privacy Statement'); // (redirects to /privacy)
      expect((await get('/')).text).toContain('GAME');
      expect((await get('/some/where')).text).toContain('GAME');
    } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('1.1 version and privacy of the source', () => {
  it('version 1.2.2 (bumped by later builds)', () => { expect(pkg.version).toBe('1.3.1'); });
  it('no personal names anywhere in the shipped source, data or public files', async () => {
    const fs = await node('node:fs');
    const pathM = await node('node:path');
    const files: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = pathM.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } };
    for (const d of ['src', 'public']) walk(d);
    files.push('index.html', 'package.json', 'vite.config.ts');
    const bad = files.filter((f) => /c[h]ris|g[a]rber/i.test(fs.readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
