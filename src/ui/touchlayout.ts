/**
 * v1.2: where the on-screen touch buttons (ROTATE · T · DELETE · UNDO · REDO) and the floating ✓ / ✗ go.
 * Pure maths (unit-tested in tests/v12.test.ts); hud.ts measures the real boxes and applies the result.
 *
 * The button bar must stay on screen, inside the safe areas, and clear of the toolbar and the top-right panels
 * (buttons, goals, corners) in portrait and landscape. Buttons are 44–52 px (Apple / Google minimum touch size).
 */
export interface Box { left: number; top: number; right: number; bottom: number }
export interface Insets { l: number; r: number; t: number; b: number }
export interface BarLayout { dir: 'row' | 'col'; left: number; top: number; size: number; bh: number; gap: number; width: number; height: number; fits: boolean }

export const TOUCH_MIN = 44;
export const TOUCH_MAX = 52;
const GAP = 6;
const PAD = 8;

const hit = (a: Box, b: Box, m = 4) => a.left < b.right + m && a.right > b.left - m && a.top < b.bottom + m && a.bottom > b.top - m;

/**
 * @param n        number of buttons
 * @param toolbar  the toolbar box (the bar sits above it)
 * @param avoid    other boxes to keep clear of (top-right panels, …)
 * @param short    v1.2.1 phones: buttons only TOUCH_MIN (44 px) tall (a shorter row), still `size` wide
 */
export function touchBarLayout(vw: number, vh: number, n: number, toolbar: Box, avoid: Box[], safe: Insets = { l: 0, r: 0, t: 0, b: 0 }, short = false): BarLayout {
  const minX = safe.l + PAD, maxX = vw - safe.r - PAD, minY = safe.t + PAD;
  const maxY = Math.min(vh - safe.b - PAD, toolbar.top - PAD);
  const cands = (s: number): BarLayout[] => {
    const bh = short ? TOUCH_MIN : s;
    const len = n * s + (n - 1) * GAP;      // a row's width
    const clen = n * bh + (n - 1) * GAP;    // a column's height
    const mk = (dir: 'row' | 'col', left: number, top: number): BarLayout =>
      ({ dir, left, top, size: s, bh, gap: GAP, width: dir === 'row' ? len : s, height: dir === 'row' ? bh : clen, fits: true });
    return [
      mk('row', minX, maxY - bh),           // bottom-left, just above the toolbar
      mk('col', minX, maxY - clen),         // a column up the left edge
      mk('row', maxX - len, maxY - bh),     // bottom-right, above the toolbar
      mk('col', maxX - s, maxY - clen),     // a column up the right edge
    ];
  };
  const ok = (c: BarLayout) => {
    const b: Box = { left: c.left, top: c.top, right: c.left + c.width, bottom: c.top + c.height };
    return b.left >= minX - 0.5 && b.right <= maxX + 0.5 && b.top >= minY - 0.5 && b.bottom <= maxY + 0.5 && !avoid.some((a) => hit(b, a)) && !hit(b, toolbar, 2);
  };
  for (let s = TOUCH_MAX; s >= TOUCH_MIN; s -= 2) for (const c of cands(s)) if (ok(c)) return c;
  // nothing clear at 44 px (a tiny window): keep the minimum size, bottom-left above the toolbar
  return { ...cands(TOUCH_MIN)[0], fits: false };
}

/**
 * The floating ✓ / ✗ pill (w × h) next to the route's end square (anchor box on screen): above it if there is room,
 * else below, right, left; always inside the screen and clear of the boxes to avoid (toolbar, panels, touch bar).
 */
export function confirmPos(anchor: Box, w: number, h: number, vw: number, vh: number, avoid: Box[], safe: Insets = { l: 0, r: 0, t: 0, b: 0 }): { left: number; top: number; clear: boolean } {
  const minX = safe.l + PAD, maxX = vw - safe.r - PAD - w, minY = safe.t + PAD, maxY = vh - safe.b - PAD - h;
  const cx = (anchor.left + anchor.right) / 2, cy = (anchor.top + anchor.bottom) / 2;
  const clampX = (x: number) => Math.min(Math.max(minX, x), Math.max(minX, maxX));
  const clampY = (y: number) => Math.min(Math.max(minY, y), Math.max(minY, maxY));
  const tries: [number, number][] = [
    [cx - w / 2, anchor.top - 10 - h], [cx - w / 2, anchor.bottom + 10], [anchor.right + 10, cy - h / 2], [anchor.left - 10 - w, cy - h / 2],
  ];
  const free = (l: number, t: number) => !avoid.some((a) => hit({ left: l, top: t, right: l + w, bottom: t + h }, a, 2)) &&
    !hit({ left: l, top: t, right: l + w, bottom: t + h }, anchor, 0);
  for (const [x, y] of tries) { const l = clampX(x), t = clampY(y); if (free(l, t)) return { left: l, top: t, clear: true }; }
  // slide along the screen until a clear spot turns up (scan rows from the anchor outwards)
  for (let dy = 0; dy < vh; dy += 12) for (const sgn of [-1, 1]) for (let x = minX; x <= maxX; x += 12) {
    const t = clampY(cy - h / 2 + sgn * dy);
    if (free(x, t)) return { left: x, top: t, clear: true };
  }
  return { left: clampX(cx - w / 2), top: clampY(anchor.top - 10 - h), clear: false };
}
