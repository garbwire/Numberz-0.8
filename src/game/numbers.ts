/**
 * Number rules for Numberz.
 *
 * THE CAP (v0.4, replaces the old wrap at 100): results never roll over. A result past the cap
 * just stops at the cap: 80 + 30 -> 99, 9 x 12 -> 99. Negatives stop at minus the cap: -60 - 50 -> -99.
 * Story mode caps at 99. The sandbox has a harder "999 mode" that caps at 999 and (v1.1) an EXTREME mode that caps at 9999.
 * Negative numbers come from the Subtractor (A − B), +1 / −1 below zero and the Negative converter; other tools keep a sign.
 */
export const STORY_CAP = 99;
export const BIG_CAP = 999;
export const EXTREME_CAP = 9999;

/** Clamp a raw result to -cap..cap (whole numbers; -0 becomes 0). */
export function clampNum(raw: number, cap = STORY_CAP): number {
  const r = Math.max(-cap, Math.min(cap, Math.trunc(raw)));
  return r === 0 ? 0 : r;
}

/** True when the raw result went past the cap either way (used for the "MAX" flash and the first-time notice). */
export function didClamp(raw: number, cap = STORY_CAP): boolean {
  return Math.abs(raw) > cap;
}

const PRIMES = new Set<number>();
for (let n = 2; n <= EXTREME_CAP; n++) {
  let p = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) { p = false; break; }
  if (p) PRIMES.add(n);
}
export function isPrime(n: number): boolean {
  return PRIMES.has(n); // negatives and 0/1 are never prime
}
export function isEven(n: number): boolean {
  return Math.abs(n) % 2 === 0;
}

/**
 * Color by size and sign (v0.7, the approved gradient). Ten bands each side of zero, each a tenth of the cap wide
 * (story / normal sandbox: 1–9, 10–19 … 90–99; 999 mode: 1–99, 100–199 … 900–999; 9999 mode: 1–999 … 9000–9999):
 *   negatives: −1 band = the faintest yellow → yellows → oranges → the deepest red for the most negative,
 *   0 = the ONLY white (a grey "off" 0 before the CPU is switched on),
 *   positives: 1 band = green → teal → cyan → blues → purples for the biggest numbers.
 * Color MEANS size, so there is deliberately no setting that recolors tokens.
 */
export const POS_COLORS = ['#33ff66', '#1af0a0', '#14e6cf', '#1fd2ff', '#39a8ff', '#4f84ff', '#6c66ff', '#8c55ff', '#ad4dff', '#d04dff'];
export const NEG_COLORS = ['#fff3b0', '#ffe377', '#ffcc4a', '#ffb02e', '#ff9122', '#ff731c', '#ff5419', '#f03a1b', '#d6221f', '#b0081c'];
export const ZERO_COLOR = '#ffffff';
export const OFF_ZERO_COLOR = '#7f8c86';

/** Width of one color band for a cap: 10 for ±99, 100 for ±999, 1000 for ±9999. */
export function bandWidth(cap = STORY_CAP): number {
  return Math.ceil((cap + 1) / 10);
}
/** Signed band: 0 for 0, 1..10 for positives, −1..−10 for negatives. */
export function bandIndex(n: number, cap = STORY_CAP): number {
  const v = Math.min(cap, Math.abs(Math.trunc(n)));
  if (v === 0) return 0;
  const k = Math.min(9, Math.floor(v / bandWidth(cap))) + 1;
  return n < 0 ? -k : k;
}
/** The cap the board uses right now (render sets it each frame; 999 mode spreads the same gradient over ±999). */
let colorCap = STORY_CAP;
export function setColorCap(cap: number): boolean {
  if (cap === colorCap) return false;
  colorCap = cap;
  return true;
}
export function getColorCap(): number { return colorCap; }
export function colorFor(n: number, cap = colorCap): string {
  const k = bandIndex(n, cap);
  if (k === 0) return ZERO_COLOR;
  return k > 0 ? POS_COLORS[k - 1] : NEG_COLORS[-k - 1];
}
/** Legend for the help panel: [label, color] from the most negative to the biggest positive band. */
export function legend(cap = STORY_CAP): [string, string][] {
  const w = bandWidth(cap);
  const out: [string, string][] = [];
  const range = (k: number) => { const lo = k === 0 ? 1 : k * w, hi = Math.min(cap, (k + 1) * w - 1); return [lo, hi]; };
  for (let k = 9; k >= 0; k--) { const [lo, hi] = range(k); out.push([lo === hi ? `−${lo}` : `−${hi}…−${lo}`, NEG_COLORS[k]]); }
  out.push(['0', ZERO_COLOR]);
  for (let k = 0; k < 10; k++) { const [lo, hi] = range(k); out.push([lo === hi ? `${lo}` : `${lo}–${hi}`, POS_COLORS[k]]); }
  return out;
}

/** Plain-language plural used in goal text: 1 -> "ones", 20 -> "twenties". */
const WORDS: Record<number, [string, string]> = {
  0: ['zero', 'zeros'], 1: ['one', 'ones'], 2: ['two', 'twos'], 3: ['three', 'threes'],
  4: ['four', 'fours'], 5: ['five', 'fives'], 6: ['six', 'sixes'], 7: ['seven', 'sevens'],
  8: ['eight', 'eights'], 9: ['nine', 'nines'], 10: ['ten', 'tens'], 12: ['twelve', 'twelves'],
  15: ['fifteen', 'fifteens'], 16: ['sixteen', 'sixteens'], 18: ['eighteen', 'eighteens'],
  20: ['twenty', 'twenties'], 21: ['twenty-one', 'twenty-ones'], 24: ['twenty-four', 'twenty-fours'],
  25: ['twenty-five', 'twenty-fives'], 42: ['forty-two', 'forty-twos'],
};
export function plural(n: number): string {
  return WORDS[n]?.[1] ?? `${n}s`;
}
