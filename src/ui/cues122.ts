/**
 * v1.2.2: small pure helpers (unit-tested in tests/v122.test.ts).
 *
 *  touchRowShown   phones: the ROTATE / SWAP / DELETE / UNDO / REDO row only while a tool (or Delete mode, or a
 *                  machine you tapped) is selected. Tablets and desktops are unchanged.
 *  tickerPlan      phones: the bottom status line scrolls like a stock ticker only when it is wider than the screen.
 *  introCamera     the opening draw-out: the camera view that shows every stream being drawn, inside the free play area.
 *  cpuLabels       CPU text: hide the small labels when zoomed out.
 */

/** Phones (compact layout): show the touch row? Yes while a tool, Delete mode or a tapped machine is selected. */
export function touchRowShown(compact: boolean, tool: unknown, deleteMode: boolean, selected: boolean): boolean {
  if (!compact) return true;
  return !!tool || deleteMode || selected;
}

// ---------------------------------------------------------------- bottom status line ticker (phones)
export interface TickerPlan { on: boolean; shift: number; dur: number }
/** Gap between the end of the line and its repeat (px). */
export const TICKER_GAP = 48;
/** Scroll speed (px per second): slow enough to read. */
export const TICKER_SPEED = 36;
/**
 * contentW: how wide the whole status line is; availW: how wide the bar is.
 * Scrolls only when it doesn't fit (more than 1 px over). Reduced motion: never scrolls (the line is shrunk to fit instead).
 */
export function tickerPlan(contentW: number, availW: number, compact: boolean, reducedMotion: boolean): TickerPlan {
  const over = contentW - availW;
  if (!compact || reducedMotion || !(over > 1) || availW <= 0) return { on: false, shift: 0, dur: 0 };
  const shift = contentW + TICKER_GAP;
  return { on: true, shift, dur: Math.max(6, shift / TICKER_SPEED) };
}
/** Reduced motion on phones: the font scale that makes the whole line fit (never below 0.6). */
export function fitScale(contentW: number, availW: number): number {
  if (contentW <= availW || contentW <= 0) return 1;
  return Math.max(0.6, availW / contentW);
}

// ---------------------------------------------------------------- opening draw-out camera
export interface Rect { l: number; t: number; r: number; b: number }
/**
 * The free play area on screen (CSS px) that the opening may use: clear of the top buttons / goal bar,
 * the right-hand panels (desktop), and the toolbar + touch row + status line at the bottom.
 */
export function playAreaRect(width: number, height: number, ui: number, compact: boolean, touch: boolean): Rect {
  if (compact) {
    const t = 56, b = height - (26 * ui + 8 + 70 + 44 + 12);
    return { l: 8, t, r: width - 8, b: Math.max(b, t + 80) };
  }
  const narrowPortrait = height > width && width - (14 + 330 * ui) < width * 0.5;
  const r = narrowPortrait ? width - 12 : width - (14 + 330 * ui) - 12;
  const t = narrowPortrait ? Math.max(12 + 48 * ui, height * 0.35) : 12 + 48 * ui;
  const b = height - (10 + 26 * ui + 84 * ui + (touch ? 64 : 0));
  return { l: 12, t, r: Math.max(r, 12 + 80), b: Math.max(b, t + 80) };
}
/**
 * Camera view that shows the world box [x0,x1] x [y0,y1] (tile edges) centred in `area`, as large as fits
 * (never bigger than `maxScale`, never smaller than `minScale` unless even that cannot fit it).
 */
export function introCamera(x0: number, y0: number, x1: number, y1: number, area: Rect, width: number, height: number, minScale: number, maxScale = 40) {
  const aw = Math.max(40, area.r - area.l), ah = Math.max(40, area.b - area.t);
  const fit = Math.min(aw / (x1 - x0 + 2), ah / (y1 - y0 + 2));
  const scale = Math.max(Math.min(minScale, fit), Math.min(maxScale, fit));
  const cx = (area.l + area.r) / 2, cy = (area.t + area.b) / 2;
  const wx = (x0 + x1) / 2, wy = (y0 + y1) / 2;
  return { x: wx - (cx - width / 2) / scale, y: wy - (cy - height / 2) / scale, scale };
}

// ---------------------------------------------------------------- CPU text
/** Below this zoom (screen px per tile x text size) the CPU hides its small labels: corner unlock lines and L1-L4 tags. */
export const CPU_SMALL_LABEL_MIN = 36;
export function cpuSmallLabelsShown(scale: number, ui: number): boolean {
  return scale * ui >= CPU_SMALL_LABEL_MIN;
}

/** v1.2.2: the results card closes itself after this long (was 9 s). The X still closes it early. */
export const RESULT_MS = 5000;
