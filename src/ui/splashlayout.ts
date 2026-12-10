/**
 * v1.1.1c: title-screen layout maths (pure, unit-tested in tests/v111b.test.ts).
 * The logo + menu stay horizontally centred on every screen. The cat video is repositioned (object-position) and the
 * logo is shrunk / the column moved down so the logo never covers the cat's face.
 */

/** The art is 1920×1080. The cat's face incl. ears, in art pixels (checked on every frame of the v2 loop). */
export const ART_W = 1920;
export const ART_H = 1080;
export const CAT_FACE = { x0: 320, y0: 75, x1: 600, y1: 460 };

export interface Rect { left: number; top: number; right: number; bottom: number }
export interface SplashLayout {
  /** object-position fractions 0..1 for the video (and its poster background) */
  px: number;
  py: number;
  /** scale applied to the logo canvas only (1 = unchanged) */
  logoK: number;
  /** extra downward shift of the whole centred column, px */
  shiftY: number;
  /** scale applied to the whole column on top of the text-size setting (short landscape phones) */
  boxK: number;
  portrait: boolean;
}

/** Where a point of the art lands on screen with object-fit: cover and object-position (px, py). */
export function artToScreen(vw: number, vh: number, px: number, py: number) {
  const s = Math.max(vw / ART_W, vh / ART_H);
  const ox = (vw - ART_W * s) * px;
  const oy = (vh - ART_H * s) * py;
  return { s, x: (ax: number) => ax * s + ox, y: (ay: number) => ay * s + oy };
}

function faceRect(vw: number, vh: number, px: number, py: number): Rect {
  const m = artToScreen(vw, vh, px, py);
  return { left: m.x(CAT_FACE.x0), top: m.y(CAT_FACE.y0), right: m.x(CAT_FACE.x1), bottom: m.y(CAT_FACE.y1) };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const GAP = 14; // px of clear space between the face and the logo
const EDGE = 6; // px the column / logo keep away from the screen edges
const MIN_BOX_K = 0.3;
const BESIDE_MIN_RATIO = 0.6; // prefer the logo beside the face unless it would be < 60% of the "below" size
const EPS = 0.5;

/** object-position fraction that puts art coordinate `a` (along one axis) at screen coordinate `t`. */
function posFor(vw: number, vh: number, a: number, t: number, axis: 'x' | 'y') {
  const s = Math.max(vw / ART_W, vh / ART_H);
  const span = axis === 'x' ? vw - ART_W * s : vh - ART_H * s;
  if (Math.abs(span) < 0.5) return 0.5; // no crop along this axis: the position does nothing
  return clamp01((t - a * s) / span);
}

/** Natural rects: logo = lit dots, column = whole column (logo … footer), menu = the visible menu box (buttons).
 *  All as laid out with boxK = logoK = 1 and shiftY = 0, in screen px. */
export interface NaturalRects { logo: Rect; column: Rect; menu: Rect }

interface Cand { boxK: number; logoK: number; shiftY: number; mode: 'beside' | 'below'; size: number }

/**
 * Layout of the title screen. The column is always horizontally centred.
 * - Video: landscape pushes the cat left (and up) as far as possible with its whole face on screen; portrait centres
 *   the cat horizontally at the top so its face sits above the logo.
 * - Logo: either "beside" the face (shrink the logo only, keep it centred) or "below" the face (move the column down,
 *   shrinking the whole column if needed to make room). Beside is preferred when it keeps the logo reasonably big.
 */
export function splashLayout(vw: number, vh: number, n: NaturalRects, gap = GAP): SplashLayout {
  const portrait = vh > vw;
  let px: number, py: number;
  if (!portrait) {
    px = posFor(vw, vh, CAT_FACE.x0, 8, 'x');
    py = posFor(vw, vh, CAT_FACE.y0, 8, 'y');
  } else {
    px = posFor(vw, vh, (CAT_FACE.x0 + CAT_FACE.x1) / 2, vw / 2, 'x');
    py = posFor(vw, vh, CAT_FACE.y0, 10, 'y');
  }
  const face = faceRect(vw, vh, px, py);
  const cx = vw / 2, cy = vh / 2;
  const colW = n.column.right - n.column.left, colH = n.column.bottom - n.column.top;
  const fit = Math.max(MIN_BOX_K, Math.min(1, (vw - 2 * EDGE) / colW, (vh - 2 * EDGE) / colH));
  const lcx = (n.logo.left + n.logo.right) / 2, lcy = (n.logo.top + n.logo.bottom) / 2;
  const T = (v: number, c: number, k: number) => c + (v - c) * k;

  const beside: Cand[] = [], below: Cand[] = [];
  for (let k = fit; k >= MIN_BOX_K - 1e-9; k -= 0.005) {
    const bTop = T(n.column.top, cy, k), bBot = T(n.column.bottom, cy, k);
    const lo = EDGE - bTop, hi = vh - EDGE - bBot; // shift range that keeps the column on screen
    if (lo > hi) continue;
    const L = { l: T(n.logo.left, cx, k), t: T(n.logo.top, cy, k), r: T(n.logo.right, cx, k), b: T(n.logo.bottom, cy, k) };
    const lcyK = T(lcy, cy, k), lcxK = T(lcx, cx, k);
    for (const mode of ['beside', 'below'] as const) {
      let logoK = 1;
      if (mode === 'beside') {
        const avail = 2 * (cx - (face.right + gap));
        logoK = Math.min(1, Math.max(0, avail / (L.r - L.l)));
        if (logoK < 0.3) continue;
      }
      const w = (L.r - L.l) * logoK, h = (L.b - L.t) * logoK;
      const litL = lcxK - w / 2, litR = lcxK + w / 2, litTop = lcyK - h / 2, litBot = lcyK + h / 2;
      if (litL < EDGE || litR > vw - EDGE) continue;
      let slo = lo, shi = hi;
      if (mode === 'below') slo = Math.max(slo, face.bottom + gap - litTop);
      slo = Math.max(slo, EDGE - litTop); shi = Math.min(shi, vh - EDGE - litBot);
      if (slo > shi + 1e-6) continue;
      const shiftY = mode === 'below' ? slo : Math.min(Math.max(0, slo), shi);
      const vOverlap = !(litBot + shiftY <= face.top - gap + EPS || litTop + shiftY >= face.bottom + gap - EPS);
      const hOverlap = !(litR <= face.left - gap + EPS || litL >= face.right + gap - EPS);
      if (vOverlap && hOverlap) continue;
      (mode === 'beside' ? beside : below).push({ boxK: k, logoK, shiftY, mode, size: w });
    }
  }
  const bestSize = (a: Cand[]) => a.reduce((m, c) => Math.max(m, c.size), 0);
  const bs = bestSize(beside), bl = bestSize(below);
  const pool = beside.length && bs >= BESIDE_MIN_RATIO * bl ? beside : below.length ? below : beside;
  // largest buttons (largest boxK) first, then the largest logo
  pool.sort((a, b) => b.boxK - a.boxK || b.size - a.size);
  const c = pool[0];
  if (!c) return { px, py, logoK: 1, shiftY: 0, boxK: fit, portrait };
  return { px, py, logoK: c.logoK, shiftY: c.shiftY, boxK: c.boxK, portrait };
}

export function faceOnScreen(vw: number, vh: number, l: SplashLayout): Rect {
  return faceRect(vw, vh, l.px, l.py);
}
