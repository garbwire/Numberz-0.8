// @ts-ignore node built-in used by vitest
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { Camera } from '../src/game/camera';
import { deserialize, serialize } from '../src/game/save';
import {
  SURVIVAL_START_POINTS,
  applyDraftChoice,
  createSurvivalState,
  discountAmount,
  generateDraftChoices,
  toolCost,
  waveSpec,
  type DraftChoice,
} from '../src/game/survival';
import { STAGE_HOLD, TICK_HZ, TOOL_INFO, TOOL_ORDER, World } from '../src/game/world';

const src = (rel: string) => readFile(new URL(`../${rel}`, import.meta.url), 'utf8');

describe('1.3.1 flat whole-point discounts', () => {
  it('rarity amounts: Common −1, Rare −2, Epic −3', () => {
    expect([discountAmount('common'), discountAmount('rare'), discountAmount('epic')]).toEqual([1, 2, 3]);
  });

  it('discount cards are flat −N pts on one unlocked tool, respect the cost minimums, never go below 1, and show −N PT(S) titles', () => {
    let seen = 0;
    for (let seed = 1; seed < 400; seed++) {
      const s = createSurvivalState();
      s.unlocked.push('negate', 'exponent', 'mirror', 'combine');
      s.draftStep = seed % 9;
      for (const c of generateDraftChoices(s, seed)) {
        if (c.kind !== 'discount') continue;
        seen++;
        const amount = discountAmount(c.rarity);
        expect(c.amount).toBe(amount);
        expect(c.fromCost).toBeGreaterThanOrEqual(amount + 1);
        expect(c.toCost).toBe(Math.max(1, c.fromCost - amount));
        expect(c.toCost).toBeGreaterThanOrEqual(1);
        expect(c.title).toMatch(new RegExp(`^−${amount} PT${amount === 1 ? '' : 'S'} `));
        expect(c.title).not.toMatch(/OFF/);
        expect(c.desc).toBe(`Permanent discount: ${c.fromCost} → ${c.toCost} pt${c.toCost === 1 ? '' : 's'}.`);
        expect(s.unlocked).toContain(c.tool);
        const t = structuredClone(s);
        applyDraftChoice(t, c);
        expect(toolCost(t, c.tool)).toBe(c.toCost);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('early run (only 1–2 pt starters): only Common −1 discounts can appear, and only on 2 pt tools', () => {
    for (let seed = 1; seed < 300; seed++) {
      const s = createSurvivalState();
      s.draftStep = seed % 7;
      for (const c of generateDraftChoices(s, seed)) {
        if (c.kind !== 'discount') continue;
        expect(c.rarity).toBe('common');
        expect(c.amount).toBe(1);
        expect(c.fromCost).toBe(2);
        expect(c.toCost).toBe(1);
      }
    }
  });

  it('a discount never lowers a tool under 1 pt, and stacked discounts stay whole numbers', () => {
    const s = createSurvivalState();
    s.discounts.multiplier = 1;
    applyDraftChoice(s, { id: 'd', kind: 'discount', rarity: 'common', tool: 'multiplier', amount: 1, fromCost: 1, toCost: 1, title: '', desc: '' });
    expect(toolCost(s, 'multiplier')).toBe(1);
    const s2 = createSurvivalState();
    applyDraftChoice(s2, { id: 'd', kind: 'discount', rarity: 'rare', tool: 'splitter', amount: 2, fromCost: 2, toCost: 1, title: '', desc: '' });
    expect(toolCost(s2, 'splitter')).toBe(1);
  });

  it('old v1.3 saves: fractional discount values < 1 load as a whole-point cost; old fractional draft cards still apply', () => {
    const w = new World(7, 1);
    w.setupSurvival();
    w.survival!.unlocked.push('mirror');
    w.refreshUnlocks();
    const data = serialize(w, new Camera()) as unknown as { survival: { discounts: Record<string, number>; pendingDraft: unknown } };
    data.survival.discounts = { mirror: 0.5, multiplier: 0.25, splitter: 2 };
    data.survival.pendingDraft = [
      { id: 'discount:mirror:3', kind: 'discount', rarity: 'rare', tool: 'mirror', fraction: 1 / 3, label: '1/3 OFF', fromCost: 5, toCost: 3, title: '1/3 OFF MIRROR', desc: '' },
      { id: 'points:3', kind: 'points', rarity: 'common', amount: 3, title: '+3 POINTS', desc: '' },
      { id: 'free:adder:1', kind: 'free', rarity: 'common', tool: 'adder', amount: 1, title: '', desc: '' },
    ];
    const w2 = deserialize(data as never, new Camera());
    expect(w2.toolCost('mirror')).toBe(2);      // 5 × (1 − 0.5) = 2.5 → floor 2
    expect(Number.isInteger(w2.toolCost('mirror'))).toBe(true);
    expect(w2.toolCost('multiplier')).toBe(1);  // 2 × 0.75 = 1.5 → 1
    expect(w2.toolCost('splitter')).toBe(2);    // whole cost kept
    const card = w2.survival!.pendingDraft![0] as Extract<DraftChoice, { kind: 'discount' }>;
    expect(card.title).toBe('−2 PTS MIRROR');
    expect(card.amount).toBe(2);
    applyDraftChoice(w2.survival!, card);
    expect(w2.toolCost('mirror')).toBe(2);
  });

  it('old fractional draft card without toCost still applies a flat price', () => {
    const s = createSurvivalState();
    s.unlocked.push('combine');
    applyDraftChoice(s, { id: 'x', kind: 'discount', rarity: 'epic', tool: 'combine', fraction: 0.5, fromCost: 5, title: '', desc: '' } as unknown as DraftChoice);
    expect(toolCost(s, 'combine')).toBe(2);
  });
});

describe('1.3.1 final-goal draft timing', () => {
  /** Mark goals 0..n-1 scored + live on a fresh Survival wave (pins are treated as live through isLive). */
  function liveAll(w: World) {
    w.reached = w.goals.length - 1;
    w.isLive = () => true;
  }

  it('final goal of a wave: no draft on connection; draft opens only after the uninterrupted 5 s power-up; clock frozen meanwhile', () => {
    const w = new World(31, 1);
    w.setupSurvival();
    liveAll(w);
    w.scored = w.goals.map((_, i) => i < w.goals.length - 1);
    w.liveNow = w.goals.map((_, i) => i < w.goals.length - 1);
    w.events.length = 0;
    // last goal goes live
    w.step();
    expect(w.survival!.deferredDraft).toBe(true);
    expect(w.survival!.pendingDraft).toBeNull();
    expect(w.events.some((e) => e.kind === 'draft')).toBe(false);
    const clk = w.survival!.clockSec;
    let draftAt = -1;
    for (let t = 1; t <= STAGE_HOLD * TICK_HZ + 5; t++) {
      w.step();
      if (draftAt < 0 && w.events.some((e) => e.kind === 'draft')) draftAt = t;
    }
    expect(draftAt).toBeGreaterThanOrEqual(STAGE_HOLD * TICK_HZ - 2);
    expect(w.survival!.pendingDraft?.length).toBe(3);
    expect(w.stageComplete).toBe(true);
    expect(w.survival!.clockSec).toBe(clk); // frozen during the power-up
    expect(w.events.some((e) => e.kind === 'stage')).toBe(false);
    // picking the draft then shows the wave-cleared screen
    w.events.length = 0;
    expect(w.pickDraft(0)).not.toBeNull();
    expect(w.events.some((e) => e.kind === 'stage')).toBe(true);
  });

  it('non-final goals still open the draft immediately', () => {
    const w = new World(32, 1);
    w.setupSurvival();
    w.isLive = (i: number) => i === 0;
    w.events.length = 0;
    w.step();
    expect(w.survival!.pendingDraft?.length).toBe(3);
    expect(w.survival!.deferredDraft).not.toBe(true);
    expect(w.events.some((e) => e.kind === 'draft')).toBe(true);
  });

  it('Wave 6 final goal: power-up first, then the draft, then SURVIVAL COMPLETE after the pick', () => {
    const w = new World(33, 1);
    const s = createSurvivalState();
    s.wave = 6;
    w.setupSurvival(s);
    liveAll(w);
    w.scored = w.goals.map((_, i) => i < w.goals.length - 1);
    w.liveNow = w.goals.map((_, i) => i < w.goals.length - 1);
    w.events.length = 0;
    for (let t = 0; t < STAGE_HOLD * TICK_HZ + 5; t++) w.step();
    expect(w.events.some((e) => e.kind === 'draft')).toBe(true);
    expect(w.events.some((e) => e.kind === 'survivalComplete')).toBe(false);
    expect(w.survival!.wave6Won).toBe(true);
    w.events.length = 0;
    w.pickDraft(1);
    expect(w.events.some((e) => e.kind === 'survivalComplete')).toBe(true);
  });

  it('deferred draft flag survives a save round-trip', () => {
    const w = new World(34, 1);
    w.setupSurvival();
    w.survival!.deferredDraft = true;
    const w2 = deserialize(serialize(w, new Camera()), new Camera());
    expect(w2.survival!.deferredDraft).toBe(true);
  });
});

describe('1.3.1 toolbar order, points & version', () => {
  it('toolbar & hotkeys: 6 Repeater, 9 Mirror, 0 Exponent', async () => {
    expect(TOOL_ORDER).toEqual(['belt', 'adder', 'multiplier', 'subtractor', 'splitter', 'repeater', 'wormhole', 'combine', 'mirror', 'exponent',
      'factorial', 'negate', 'incdec', 'root']);
    expect(TOOL_ORDER.map((t) => TOOL_INFO[t].key).join(' ')).toBe('1 2 3 4 5 6 7 8 9 0 M N B V');
    const hud = await src('src/ui/hud.ts');
    expect(hud).toContain('6 Repeater · 7 Wormhole · 8 Combine · 9 Mirror · 0 Exponent');
  });

  it('start with 10 pts and +4 pts per goal on every wave', () => {
    expect(SURVIVAL_START_POINTS).toBe(10);
    expect(createSurvivalState().points).toBe(10);
    for (const wv of [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 30]) expect(waveSpec(wv).pointBonus).toBe(4);
  });

  it('Survival pause cover exists and is opaque; version 1.3.1', async () => {
    const css = await src('src/style.css');
    expect(css).toMatch(/\.survcover \{[^}]*background: #000/);
    const main = await src('src/main.ts');
    expect(main).toContain('syncSurvivalCover');
    expect(pkg.version).toBe('1.3.1');
  });
});
