/**
 * Glitch draw-out (v0.7 idea): when a board starts (a new sandbox, story stages 2 and 3, and Stage 1 once the
 * CPU switches on) every glitch draws its own number as a big digit made of a trace full of that number, before the
 * player's eyes. The traces are ordinary traces: they can be deleted (Shift + right-click takes a whole digit) or
 * continued from their open end.
 *
 * Digits are seven-segment shapes drawn as ONE stroke leaving the glitch (a glitch hands its numbers out of a side, so
 * a digit uses one of its active sides). Where a true seven-segment shape can't be one stroke, the closest readable
 * shape is used: 3 has a short double middle bar. Glitch values are single digits in every board today; a longer or
 * negative value would draw its last digit.
 *
 * v0.8 (from the approved sketches): the 4 and the 7 grow UP out of the glitch below them, with real slants (stair-step traces).
 *  4: straight up the right side from the glitch to the top, a slant down-left, then the crossbar back right to the
 *     upright (it stops beside it: a trace can't cross itself).
 *  7: a slant up-right from the glitch at its bottom-left, then the flat top bar going left.
 *
 * Pure planning + a small timeline. No DOM: main.ts moves the camera, unit tests drive it directly.
 */
import { DX, DY } from './dirs';
import { distToHub } from './board';
import type { Building } from './types';
import type { World } from './world';

type Cell = [number, number];

/** Corner points of each digit's stroke, for a digit `s` squares per half-segment (s = 1 → 3 wide × 5 tall). */
function waypoints(d: number, s: number): Cell[] {
  const W = 2 * s, M = 2 * s, B = 4 * s;
  switch (d) {
    case 0: return [[0, B], [0, 0], [W, 0], [W, B], [1, B]];
    case 1: return [[0, 0], [s, 0], [s, B]];
    case 2: return [[0, 0], [W, 0], [W, M], [0, M], [0, B], [W, B]];
    case 3: return [[0, 0], [W, 0], [W, M], [s, M], [s, M + 1], [W, M + 1], [W, B], [0, B]];
    case 4: return [[0, 0], [0, M], [W, M], [W, B]];
    case 5: return [[W, 0], [0, 0], [0, M], [W, M], [W, B], [0, B]];
    case 6: return [[W, 0], [0, 0], [0, B], [W, B], [W, M], [1, M]];
    case 7: return [[0, 0], [W, 0], [W, B]];
    case 8: return [[0, M - 1], [0, 0], [W, 0], [W, M], [0, M], [0, B], [W, B], [W, M + 1]];
    default: return [[0, B], [W, B], [W, 0], [0, 0], [0, M], [W - 1, M]]; // 9
  }
}

/** v0.8 4: up the right side, slant down-left (stairs), crossbar back right. s = 1 → 4 × 5, s = 2 → 6 × 9. */
function four(s: number): Cell[] {
  const W = 2 * s + 2, H = 4 * s + 1;
  const out: Cell[] = [];
  for (let y = H - 1; y >= 0; y--) out.push([W - 1, y]);
  let x = W - 1, y = 0;
  while (x > 0) { x--; out.push([x, y]); y++; out.push([x, y]); }
  for (x = 1; x <= W - 2; x++) out.push([x, y]);
  return out;
}
/** v0.8 7: slant up-right from the bottom-left (stairs), up to the top, flat bar back left. s = 1 → 3 × 5, s = 2 → 7 × 9. */
function seven(s: number): Cell[] {
  const W = s === 1 ? 3 : 7, H = 4 * s + 1;
  const out: Cell[] = [[0, H - 1]];
  let x = 0, y = H - 1;
  while (x < W - 1) { y--; out.push([x, y]); x++; out.push([x, y]); }
  while (y > 0) { y--; out.push([x, y]); }
  for (x = W - 2; x >= 0; x--) out.push([x, 0]);
  return out;
}
/** Digits that grow out of the glitch straight below their first square (only drawn that way round). */
export const GROW_UP = new Set([4, 7]);

/** The squares of a digit's stroke in drawing order (relative, top-left = 0,0). No square repeats. */
export function digitCells(d: number, s = 1): Cell[] {
  const dd = ((Math.abs(Math.trunc(d)) % 10) + 10) % 10;
  if (dd === 4) return four(s);
  if (dd === 7) return seven(s);
  const wp = waypoints(dd, s);
  const out: Cell[] = [[wp[0][0], wp[0][1]]];
  for (let i = 1; i < wp.length; i++) {
    let [x, y] = out[out.length - 1];
    const [tx, ty] = wp[i];
    while (x !== tx || y !== ty) {
      if (x !== tx) x += Math.sign(tx - x); else y += Math.sign(ty - y);
      out.push([x, y]);
    }
  }
  return out;
}

export interface Stroke { glitch: Building; cells: Cell[] }

/**
 * Where can glitch `g` draw its digit? Tries the big digit (2 squares per segment) then the small one, both stroke
 * directions, and every spot where the stroke's first square touches the glitch. The digit must sit on free floor,
 * keep one empty square from anything else (other glitches, traces, earlier digits) and 2 squares from the CPU.
 */
export function planStroke(w: World, g: Building, taken: Set<string>, sizes: number[] = [2, 1], allowReverse = false): Stroke | null {
  if (g.outs.length >= w.wellOutputs) return null; // no free output side
  const K = (x: number, y: number) => `${x},${y}`;
  const dig = ((Math.abs(Math.trunc(g.value)) % 10) + 10) % 10;
  const up = GROW_UP.has(dig);
  for (const s of sizes) {
    const base = digitCells(dig, s);
    // a 4 / 7 is drawn backwards (ending at the glitch side of the shape) only as a last resort
    for (const cells of up && !allowReverse ? [base] : up ? [[...base].reverse()] : [base, [...base].reverse()]) {
      const [fx, fy] = cells[0];
      const options: Cell[] = [];
      // 4 and 7 grow up out of the glitch below them first; any other side only if that has no room
      for (const d of up ? [2, 0, 1, 3] : [0, 1, 2, 3]) {
        const gx = fx + DX[d], gy = fy + DY[d]; // the glitch's spot relative to the digit
        if (cells.some(([x, y]) => x === gx && y === gy)) continue;
        options.push([g.x - gx, g.y - gy]);
      }
      for (const [ox, oy] of options) {
        const abs: Cell[] = cells.map(([x, y]) => [x + ox, y + oy]);
        if (abs.every(([x, y]) => free(w, g, x, y, taken, K, abs))) {
          for (const [x, y] of abs) taken.add(K(x, y));
          return { glitch: g, cells: abs };
        }
      }
    }
  }
  return null;
}

function free(w: World, g: Building, x: number, y: number, taken: Set<string>, K: (x: number, y: number) => string, own: Cell[]): boolean {
  if (!w.inBounds(x, y) || w.get(x, y) || !w.canPlace(x, y)) return false;
  if (distToHub(x, y, w.hub.size) < 2) return false;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const nx = x + dx, ny = y + dy;
    if (taken.has(K(nx, ny))) return false;
    const b = w.get(nx, ny);
    if (b && b !== g) return false;
  }
  // (the square straight after the tail is next to the tail, so it is empty floor too)
  void own;
  return true;
}

/**
 * Plan a digit for every glitch in `glitches` (closest to the CPU first). v0.8: two passes so big digits never crowd
 * out a neighbour: first every glitch gets a small digit, then each one is enlarged where the big digit fits around
 * the others. Glitches with no room at all are skipped.
 */
export function planAll(w: World, glitches: Building[]): Stroke[] {
  const taken = new Set<string>();
  const K = (x: number, y: number) => `${x},${y}`;
  const hc = w.hub.x + w.hub.size / 2, hy = w.hub.y + w.hub.size / 2;
  const order = [...glitches].sort((a, b) => Math.hypot(a.x - hc, a.y - hy) - Math.hypot(b.x - hc, b.y - hy));
  const plan = new Map<Building, Stroke>();
  for (const g of order) { const st = planStroke(w, g, taken, [1]); if (st) plan.set(g, st); }
  for (const g of order) {
    const small = plan.get(g);
    if (small) for (const [x, y] of small.cells) taken.delete(K(x, y));
    const big = planStroke(w, g, taken, [2]);
    if (big) plan.set(g, big);
    else if (small) for (const [x, y] of small.cells) taken.add(K(x, y));
  }
  // last resort for a 4 / 7 with no room to grow up out of its glitch: the same shape, drawn from its other end
  for (const g of order) if (!plan.has(g)) { const st = planStroke(w, g, taken, [2, 1], true); if (st) plan.set(g, st); }
  // still no room: lift the neighbours' digits, draw this one first, then re-plan the neighbours (kept only if all fit)
  const tryPlan = (g: Building) => planStroke(w, g, taken, [2, 1]) ?? planStroke(w, g, taken, [2, 1], true);
  for (const g of order) {
    if (plan.has(g)) continue;
    const near = [...plan.values()].filter((st) => Math.max(Math.abs(st.glitch.x - g.x), Math.abs(st.glitch.y - g.y)) <= 16);
    for (const st of near) for (const [x, y] of st.cells) taken.delete(K(x, y));
    const mine = tryPlan(g);
    const redo = mine ? near.map((st) => tryPlan(st.glitch)) : [];
    if (mine && redo.every(Boolean)) {
      plan.set(g, mine);
      near.forEach((st, i) => plan.set(st.glitch, redo[i]!));
      continue;
    }
    // no luck: put everything back as it was
    for (const st of [mine, ...redo]) if (st) for (const [x, y] of st.cells) taken.delete(K(x, y));
    for (const st of near) for (const [x, y] of st.cells) taken.add(K(x, y));
  }
  return order.filter((g) => plan.has(g)).map((g) => plan.get(g)!);
}

/**
 * The animation: each digit grows one square every STEP seconds; digits start a little after each other.
 * `update(dt)` lays the squares that are due; `finish()` lays everything at once (the player clicked or pressed a key).
 */
export class DrawOut {
  static STEP = 0.045;
  strokes: Stroke[];
  private done: number[];
  private starts: number[];
  private alive: boolean[];
  t = 0;
  private w: World;
  constructor(w: World, glitches: Building[]) {
    this.w = w;
    this.strokes = planAll(w, glitches);
    const n = this.strokes.length;
    const gap = n ? Math.min(0.14, 1.6 / n) : 0;
    this.starts = this.strokes.map((_, i) => 0.25 + i * gap);
    this.done = this.strokes.map(() => 0);
    this.alive = this.strokes.map(() => true);
  }
  /** Seconds until the last square is drawn. */
  get duration(): number {
    return this.strokes.reduce((m, st, i) => Math.max(m, this.starts[i] + st.cells.length * DrawOut.STEP), 0);
  }
  get finished(): boolean { return this.strokes.every((st, i) => !this.alive[i] || this.done[i] >= st.cells.length); }
  /** Squares laid so far (all digits). */
  get laid(): number { return this.done.reduce((a, b) => a + b, 0); }
  update(dt: number): boolean {
    this.t += dt;
    let changed = false;
    this.strokes.forEach((st, i) => {
      if (!this.alive[i]) return;
      const want = Math.min(st.cells.length, Math.floor((this.t - this.starts[i]) / DrawOut.STEP));
      if (want > this.done[i]) changed = this.lay(i, want) || changed;
    });
    return changed;
  }
  finish(): boolean {
    let changed = false;
    this.strokes.forEach((st, i) => { if (this.alive[i] && this.done[i] < st.cells.length) changed = this.lay(i, st.cells.length) || changed; });
    return changed;
  }
  private lay(i: number, upto: number): boolean {
    const st = this.strokes[i];
    if (!this.w.buildings.has(st.glitch)) { this.alive[i] = false; return false; }
    // stop this digit if the player built over its path (or deleted the part already drawn)
    if (this.done[i] > 0) {
      const [lx, ly] = st.cells[this.done[i] - 1];
      if (this.w.get(lx, ly)?.type !== 'belt') { this.alive[i] = false; return false; }
    }
    const n = this.w.drawStroke(st.glitch, st.cells, this.done[i], upto);
    this.done[i] += n;
    if (this.done[i] < upto) this.alive[i] = false;
    return n > 0;
  }
}
