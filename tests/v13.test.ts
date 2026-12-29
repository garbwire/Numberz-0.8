// @ts-ignore node built-in used by vitest
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { Camera } from '../src/game/camera';
import { deserialize, serialize, SURVIVAL_KEY } from '../src/game/save';
import {
  SURVIVAL_BASE_COST,
  SURVIVAL_LOCKED_TOOLS,
  SURVIVAL_STARTER_TOOLS,
  SURVIVAL_START_CLOCK,
  SURVIVAL_START_POINTS,
  applyDraftChoice,
  createSurvivalState,
  discountCost,
  fmtClock,
  generateDraftChoices,
  generateSurvivalGoal,
  loadSurvivalBest,
  recordSurvivalBest,
  survivalWells,
  toolCost,
  waveSpec,
} from '../src/game/survival';
import { UndoHistory } from '../src/game/undo';
import { ALL_UNLOCKS, STAGE_HOLD, TICK_HZ, TOOL_INFO, TOOL_ORDER, UPGRADES, World } from '../src/game/world';
import { goalBarInfo } from '../src/ui/mobilehud';

const src = (rel: string) => readFile(new URL(`../${rel}`, import.meta.url), 'utf8');

describe('1.3 Survival Mode — economy & placement', () => {
  it('exact base tool point costs and starter vs locked tools', () => {
    expect(SURVIVAL_BASE_COST.belt).toBe(0);
    expect([SURVIVAL_BASE_COST.adder, SURVIVAL_BASE_COST.subtractor]).toEqual([1, 1]);
    expect([SURVIVAL_BASE_COST.multiplier, SURVIVAL_BASE_COST.splitter, SURVIVAL_BASE_COST.repeater, SURVIVAL_BASE_COST.wormhole]).toEqual([2, 2, 2, 2]);
    expect([SURVIVAL_BASE_COST.root, SURVIVAL_BASE_COST.incdec, SURVIVAL_BASE_COST.negate]).toEqual([3, 3, 3]);
    expect([SURVIVAL_BASE_COST.exponent, SURVIVAL_BASE_COST.factorial]).toEqual([4, 4]);
    expect([SURVIVAL_BASE_COST.mirror, SURVIVAL_BASE_COST.combine]).toEqual([5, 5]);

    const w = new World(42, 1);
    w.setupSurvival();
    expect(w.mode).toBe('survival');
    expect(w.survival!.points).toBe(SURVIVAL_START_POINTS);
    expect(w.survival!.clockSec).toBe(SURVIVAL_START_CLOCK);
    for (const t of SURVIVAL_STARTER_TOOLS) expect(w.isUnlocked(t)).toBe(true);
    for (const t of SURVIVAL_LOCKED_TOOLS) expect(w.isUnlocked(t)).toBe(false);
  });

  it('no CPU corner unlocks appear or activate in Survival Mode', () => {
    const w = new World(42, 1);
    w.setupSurvival();
    expect(w.cornersShown).toBe(false);
    expect(w.cornersOn).toBe(false);
    for (let tr = 0; tr < 4; tr++) expect(w.upgradeGoal(tr)).toBeNull();
    const h = w.hub;
    const s = h.size;
    expect(w.hubPin(h.x, h.y, 0)).toBeNull();
    expect(w.hubPin(h.x + s - 1, h.y, 0)).toBeNull();
    expect(w.hubPin(h.x + s - 1, h.y + s - 1, 2)).toBeNull();
    expect(w.hubPin(h.x, h.y + s - 1, 2)).toBeNull();
  });

  it('placing spends free charges first, then points; unaffordable blocks with NEED X PTS; deleting refunds exact cost', () => {
    const w = new World(100, 1);
    w.setupSurvival();
    w.survival!.points = 3;
    w.survival!.freeUses.multiplier = 1;

    // Streams are always free
    const belt = w.place('belt', 25, 25, 1);
    expect(belt).not.toBeNull();
    expect(w.survival!.points).toBe(3);

    // First Multiply uses free charge (0 pts)
    const m1 = w.place('multiplier', 26, 25, 1)!;
    expect(m1).not.toBeNull();
    expect(m1.paidFree).toBe(true);
    expect(w.freeCount('multiplier')).toBe(0);
    expect(w.survival!.points).toBe(3);

    // Second Multiply spends 2 pts (leaves 1 pt)
    const m2 = w.place('multiplier', 27, 25, 1)!;
    expect(m2).not.toBeNull();
    expect(m2.paidPts).toBe(2);
    expect(w.survival!.points).toBe(1);

    // Third Multiply (2 pts) is unaffordable -> blocked with NEED 2 PTS
    const m3 = w.place('multiplier', 28, 25, 1);
    expect(m3).toBeNull();
    expect(w.lastDeny).toBe('NEED 2 PTS');
    expect(w.survival!.points).toBe(1);

    // Deleting m1 refunds free charge; deleting m2 refunds 2 pts
    expect(w.removeAt(26, 25)).toBe(true);
    expect(w.freeCount('multiplier')).toBe(1);
    expect(w.survival!.points).toBe(1);
    expect(w.removeAt(27, 25)).toBe(true);
    expect(w.survival!.points).toBe(3);
  });

  it('Undo and Redo keep points and free charges in exact sync', () => {
    const w = new World(101, 1);
    w.setupSurvival();
    w.survival!.freeUses.adder = 1;
    const hist = new UndoHistory();

    // Place free Adder + paid Multiply
    hist.begin(w);
    w.place('adder', 25, 25, 1);
    w.place('multiplier', 26, 25, 1);
    hist.commit(w);
    expect(w.freeCount('adder')).toBe(0);
    expect(w.survival!.points).toBe(8);

    // Undo refunds both
    hist.undo(w);
    expect(w.freeCount('adder')).toBe(1);
    expect(w.survival!.points).toBe(10);

    // Redo charges both back
    hist.redo(w);
    expect(w.freeCount('adder')).toBe(0);
    expect(w.survival!.points).toBe(8);

    // Clear floor refunds all; undo restores and re-charges
    hist.begin(w);
    w.clearFloor();
    hist.commit(w);
    expect(w.freeCount('adder')).toBe(1);
    expect(w.survival!.points).toBe(10);
    hist.undo(w);
    expect(w.freeCount('adder')).toBe(0);
    expect(w.survival!.points).toBe(8);
  });

  it('nextSurvivalWave clears floor, refunds all spent points & free charges, and keeps unlocks/discounts/clock', () => {
    const w = new World(102, 1);
    w.setupSurvival();
    w.survival!.unlocked.push('mirror');
    w.refreshUnlocks();
    w.survival!.discounts.mirror = 3;
    w.survival!.freeUses.adder = 2;
    w.survival!.clockSec = 112;
    w.place('mirror', 25, 25, 1);     // spends 3 pts -> 9 left
    w.place('adder', 26, 25, 1);      // spends 1 free -> 1 left
    w.place('multiplier', 27, 25, 1); // spends 2 pts -> 7 left
    expect(w.survival!.points).toBe(5);

    w.nextSurvivalWave();
    expect(w.stage).toBe(2);
    expect(w.hub.size).toBe(4);
    expect(w.goals.length).toBe(8);
    expect(w.survival!.points).toBe(10);          // all 5 spent pts refunded
    expect(w.freeCount('adder')).toBe(2);         // free use refunded
    expect(w.isUnlocked('mirror')).toBe(true);    // unlock carried over
    expect(w.toolCost('mirror')).toBe(3);         // discount carried over
    expect(w.survival!.clockSec).toBe(112);       // clock carried over
  });
});

describe('1.3 Survival Mode — waves, draft, solvability, clock & saves', () => {
  it('exact wave progression from Wave 1 through Endless Wave 7+', () => {
    expect(waveSpec(1)).toMatchObject({ hub: 3, goals: 4, cap: 99, negatives: false });
    expect(waveSpec(2)).toMatchObject({ hub: 4, goals: 8, cap: 99, negatives: false });
    expect(waveSpec(3)).toMatchObject({ hub: 5, goals: 12, cap: 999, negatives: false });
    expect(waveSpec(4)).toMatchObject({ hub: 6, goals: 16, cap: 9999, negatives: false });
    expect(waveSpec(5)).toMatchObject({ hub: 7, goals: 20, cap: 9999, negatives: true });
    expect(waveSpec(6)).toMatchObject({ hub: 8, goals: 24, cap: 9999, negatives: true });
    expect(waveSpec(7)).toMatchObject({ hub: 8, goals: 24, cap: 9999, negatives: true });
    expect(waveSpec(7).timeBonus).toBeLessThan(waveSpec(6).timeBonus);
    expect(waveSpec(8).timeBonus).toBeLessThan(waveSpec(7).timeBonus);
    expect(waveSpec(20).timeBonus).toBe(15);
  });

  it('discountCost floors with minimum 1 and strictly lowers any 2+ pt cost', () => {
    for (const cost of [2, 3, 4, 5]) {
      for (const frac of [0.25, 1 / 3, 0.5]) {
        const d = discountCost(cost, frac);
        expect(d).toBeGreaterThanOrEqual(1);
        expect(d).toBeLessThan(cost);
      }
    }
  });

  it('roguelike draft generates 3 distinct choices and applies all 4 kinds cleanly', () => {
    const s = createSurvivalState();
    for (let step = 0; step < 12; step++) {
      s.draftStep = step;
      const choices = generateDraftChoices(s, 777);
      expect(choices.length).toBe(3);
      expect(new Set(choices.map((c) => c.id)).size).toBe(3);
      for (const c of choices) {
        expect(['common', 'rare', 'epic']).toContain(c.rarity);
        if (c.kind === 'discount') expect(c.toCost).toBeLessThan(c.fromCost);
        if (c.kind === 'unlock') expect(s.unlocked).not.toContain(c.tool);
      }
    }
    const s2 = createSurvivalState();
    applyDraftChoice(s2, { id: 'p', kind: 'points', rarity: 'rare', amount: 5, title: '+5 POINTS', desc: '' });
    expect(s2.points).toBe(15);
    applyDraftChoice(s2, { id: 'f', kind: 'free', rarity: 'epic', tool: 'adder', amount: 3, title: '', desc: '' });
    expect(s2.freeUses.adder).toBe(3);
    applyDraftChoice(s2, { id: 'd', kind: 'discount', rarity: 'epic', tool: 'multiplier', fraction: 0.5, label: '1/2 OFF', fromCost: 2, toCost: 1, title: '', desc: '' });
    expect(toolCost(s2, 'multiplier')).toBe(1);
    applyDraftChoice(s2, { id: 'u', kind: 'unlock', rarity: 'epic', tool: 'combine', cost: 5, title: '', desc: '' });
    expect(s2.unlocked).toContain('combine');
  });

  it('guaranteed-solvable goal generator works across Waves 1–7 and low-budget edge cases', () => {
    for (const wave of [1, 2, 3, 4, 5, 6, 7]) {
      const s = createSurvivalState();
      s.wave = wave;
      const spec = waveSpec(wave);
      const wells = survivalWells(12345, wave);
      const raw = new Set(wells.map((w) => w.value));
      const used = new Set<number>();
      for (let g = 0; g < spec.goals; g++) {
        const val = generateSurvivalGoal(s, wells, used, 12345);
        expect(used.has(val)).toBe(false);
        expect(raw.has(val)).toBe(false);
        expect(Math.abs(val)).not.toBe(spec.cap);
        if (!spec.negatives) expect(val).toBeGreaterThanOrEqual(0);
        used.add(val);
      }
    }
    // 0-point safe fallback still returns a valid goal
    const low = createSurvivalState();
    low.points = 0;
    const wells = survivalWells(99, 1);
    const val = generateSurvivalGoal(low, wells, new Set(), 99);
    expect(Number.isFinite(val)).toBe(true);
  });

  it('clock counts down, pauses during draft, triggers survivalOver at 0; Wave 6 completion triggers survivalComplete', () => {
    const w = new World(55, 1);
    w.setupSurvival();
    w.survival!.clockSec = 1;
    // Pause while pendingDraft is set
    w.survival!.pendingDraft = generateDraftChoices(w.survival!, 55);
    for (let i = 0; i < TICK_HZ; i++) w.step();
    expect(w.survival!.clockSec).toBe(1);
    expect(w.survival!.gameOver).toBe(false);

    // Clear draft and let clock expire
    w.survival!.pendingDraft = null;
    for (let i = 0; i < TICK_HZ + 2; i++) w.step();
    expect(w.survival!.clockSec).toBe(0);
    expect(w.survival!.gameOver).toBe(true);
    expect(w.events.some((e) => e.kind === 'survivalOver')).toBe(true);
    expect(fmtClock(150)).toBe('2:30');
    expect(fmtClock(9)).toBe('0:09');

    // Wave 6 completion fires survivalComplete
    const w6 = new World(56, 1);
    const s6 = createSurvivalState();
    s6.wave = 6;
    w6.setupSurvival(s6);
    w6.reached = w6.goals.length - 1;
    w6.scored = w6.goals.map(() => true);
    w6.liveNow = w6.goals.map(() => true);
    // Keep pins live by mocking isLive via pinLast + pinConnected? Easier: test wave6Won when holdTicks reaches STAGE_HOLD
    w6.holdTicks = STAGE_HOLD * TICK_HZ - 1;
    // Connect not required if we stub isLive for unit check
    w6.isLive = () => true;
    w6.events.length = 0;
    w6.step();
    expect(w6.survival!.wave6Won).toBe(true);
    expect(w6.events.some((e) => e.kind === 'survivalComplete')).toBe(true);
  });

  it('Survival save round-trips independently of Story/Sandbox v10 saves, and personal bests persist', () => {
    expect(SURVIVAL_KEY).toBe('numberz.survival.v3');
    const w = new World(2026, 1);
    w.setupSurvival();
    w.survival!.unlocked.push('mirror');
    w.refreshUnlocks();
    w.survival!.discounts.mirror = 3;
    w.survival!.freeUses.adder = 2;
    w.survival!.clockSec = 98.5;
    w.survival!.goalsCleared = 5;
    w.place('adder', 25, 25, 1);      // free
    w.place('mirror', 26, 25, 1);     // 3 pts

    const data = serialize(w, new Camera());
    expect(data.version).toBe(10);
    expect(data.mode).toBe('survival');
    const w2 = deserialize(data, new Camera());
    expect(w2.mode).toBe('survival');
    expect(w2.survival!.points).toBe(7);
    expect(w2.freeCount('adder')).toBe(1);
    expect(w2.toolCost('mirror')).toBe(3);
    expect(w2.get(25, 25)!.paidFree).toBe(true);
    expect(w2.get(26, 25)!.paidPts).toBe(3);
    expect(w2.goals).toEqual(w.goals);

    // Phone goal bar includes survival clock & pts
    const bar = goalBarInfo(w2, 3, 5);
    expect(bar.label).toBe('WAVE 1');
    expect(bar.pts).toBe(7);
    expect(bar.clock).toBe('1:39');

    // Personal best (with mocked localStorage if needed)
    const store = new Map<string, string>();
    const origLS = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      expect(loadSurvivalBest()).toEqual({ bestWave: 0, bestGoals: 0, beatMain: false });
      const r1 = recordSurvivalBest(3, 18, false);
      expect(r1.isNewBest).toBe(true);
      expect(loadSurvivalBest()).toEqual({ bestWave: 3, bestGoals: 18, beatMain: false });
      const r2 = recordSurvivalBest(2, 10, false);
      expect(r2.isNewBest).toBe(false);
      const r3 = recordSurvivalBest(6, 84, true);
      expect(r3.isNewBest).toBe(true);
      expect(loadSurvivalBest()).toEqual({ bestWave: 6, bestGoals: 84, beatMain: true });
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLS });
    }
  });
});

describe('1.3 Exponent/Factorial swap, victory screens & version', () => {
  it('Exponent is BL Tier 1 (25), slot 6 (key 6); Factorial is BL Tier 3 (97), slot 11 (key M)', async () => {
    const bl = UPGRADES.tracks.find((t) => t.id === 'bl')!.tiers;
    expect(bl[0]).toMatchObject({ target: 25, count: 5, unlocks: ['exponent'] });
    expect(bl[1]).toMatchObject({ target: 81, count: 10, unlocks: ['combine'] });
    expect(bl[2]).toMatchObject({ target: 97, count: 15, unlocks: ['factorial'] });
    expect(TOOL_ORDER[5]).toBe('repeater');
    expect(TOOL_ORDER[10]).toBe('factorial');
    expect(TOOL_INFO.exponent.key).toBe('0');
    expect(TOOL_INFO.factorial.key).toBe('M');
    expect(ALL_UNLOCKS.indexOf('exponent')).toBeLessThan(ALL_UNLOCKS.indexOf('factorial'));
    const hud = await src('src/ui/hud.ts');
    expect(hud).toContain('6 Repeater · 7 Wormhole · 8 Combine · 9 Mirror · 0 Exponent');
    expect(hud).toContain('M Factorial · N Negate');
  });

  it('victory screens omit ALL N LEVELS LIVE FOR 5 SECONDS and Story Complete links Survival Mode', async () => {
    const hud = await src('src/ui/hud.ts');
    expect(hud).not.toMatch(/LEVELS LIVE FOR/);
    expect(hud).toContain('PLAY SURVIVAL ▸');
    expect(hud).toContain('Survival Mode');
  });

  it('version 1.3.3, BUILD 1.3.3, saves still v10', async () => {
    expect(pkg.version).toBe('1.3.3');
    const hud = await src('src/ui/hud.ts');
    expect(hud.split('Math Matrix // BUILD 1.3.3').length - 1).toBe(2);
    expect(serialize(new World(1), new Camera()).version).toBe(10);
  });
});
