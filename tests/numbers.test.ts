import { describe, expect, it } from 'vitest';
import { clampNum, didClamp, isPrime, colorFor, bandIndex, POS_COLORS, NEG_COLORS, ZERO_COLOR, legend, plural, STORY_CAP, BIG_CAP } from '../src/game/numbers';

describe('the cap (v0.4: no wrap)', () => {
  it('results past 99 stop at 99; nothing rolls over', () => {
    expect(clampNum(80 + 30)).toBe(99);
    expect(clampNum(9 * 12)).toBe(99);
    expect(clampNum(100)).toBe(99);
    expect(clampNum(99)).toBe(99);
    expect(clampNum(42)).toBe(42);
    expect(clampNum(0)).toBe(0);
    expect(STORY_CAP).toBe(99);
  });
  it('negatives stop at −99 and keep their sign', () => {
    expect(clampNum(-3)).toBe(-3);
    expect(clampNum(-99)).toBe(-99);
    expect(clampNum(-100)).toBe(-99);
    expect(clampNum(-347)).toBe(-99);
    expect(Object.is(clampNum(-0), -0)).toBe(false);
  });
  it('999 mode (sandbox) stops at ±999', () => {
    expect(BIG_CAP).toBe(999);
    expect(clampNum(100, 999)).toBe(100);
    expect(clampNum(1600, 999)).toBe(999);
    expect(clampNum(-1600, 999)).toBe(-999);
  });
  it('flags only results that went past the cap', () => {
    expect(didClamp(99)).toBe(false);
    expect(didClamp(100)).toBe(true);
    expect(didClamp(-100)).toBe(true);
    expect(didClamp(-99)).toBe(false);
    expect(didClamp(999, 999)).toBe(false);
    expect(didClamp(1000, 999)).toBe(true);
  });
});

describe('readability cues', () => {
  it('knows primes', () => {
    expect([2, 3, 5, 7, 11, 97, 101, 997].every(isPrime)).toBe(true);
    expect([0, 1, 4, 9, 15, 91].some(isPrime)).toBe(false);
  });
  it('0.7 gradient: deep red (most negative) → orange → faint yellow (−1) → white 0 → green → blue → purple (biggest)', () => {
    expect(colorFor(0)).toBe(ZERO_COLOR);
    expect(ZERO_COLOR).toBe('#ffffff');
    // 0 is the ONLY white
    for (let v = -99; v <= 99; v++) if (v !== 0) expect(colorFor(v)).not.toBe('#ffffff');
    expect(colorFor(1)).toBe(POS_COLORS[0]);       // greens start at 1
    expect(colorFor(99)).toBe(POS_COLORS[9]);      // purple at the top
    expect(colorFor(-1)).toBe(NEG_COLORS[0]);      // faintest yellow
    expect(colorFor(-99)).toBe(NEG_COLORS[9]);     // deepest red
    expect(colorFor(-50)).toBe(NEG_COLORS[5]);     // mid negatives: orange
    expect([bandIndex(1), bandIndex(9), bandIndex(10), bandIndex(99), bandIndex(-1), bandIndex(-99)]).toEqual([1, 1, 2, 10, -1, -10]);
    expect(colorFor(5)).toBe(colorFor(7));
    expect(colorFor(9)).not.toBe(colorFor(10));
    expect(colorFor(-7)).not.toBe(colorFor(7));
  });
  it('the same gradient stretches over ±999 in 999 mode', () => {
    expect(bandIndex(99, BIG_CAP)).toBe(1);
    expect(bandIndex(100, BIG_CAP)).toBe(2);
    expect(bandIndex(999, BIG_CAP)).toBe(10);
    expect(bandIndex(-999, BIG_CAP)).toBe(-10);
    expect(colorFor(999, BIG_CAP)).toBe(POS_COLORS[9]);
    expect(colorFor(-500, BIG_CAP)).toBe(NEG_COLORS[5]);
    expect(colorFor(-1, BIG_CAP)).toBe(NEG_COLORS[0]);
  });
  it('the help legend runs from the deepest red to the brightest purple with 0 white in the middle', () => {
    const l = legend(STORY_CAP);
    expect(l).toHaveLength(21);
    expect(l[0]).toEqual(['−99…−90', NEG_COLORS[9]]);
    expect(l[9]).toEqual(['−9…−1', NEG_COLORS[0]]);
    expect(l[10]).toEqual(['0', ZERO_COLOR]);
    expect(l[11]).toEqual(['1–9', POS_COLORS[0]]);
    expect(l[20]).toEqual(['90–99', POS_COLORS[9]]);
  });
  it('writes goal plurals in plain words', () => {
    expect(plural(1)).toBe('ones');
    expect(plural(20)).toBe('twenties');
  });
});
