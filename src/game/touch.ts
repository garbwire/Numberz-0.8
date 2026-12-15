/**
 * v1.2: touch controls for phones and tablets (pure logic, unit-tested in tests/v12.test.ts).
 *
 *  Gestures    one finger drag = pan · two-finger pinch = zoom around the pinch centre (and pan with it) ·
 *              a quick tap (moved < TAP_SLOP px, held < TAP_MS) is a tap, never a pan.
 *  TapRoute    stream placing by tap: tap a start square, then an end square → an auto-routed preview. Tapping other
 *              squares adds bend points the route must pass through (tap a bend again to drop it). ✓ builds, ✗ cancels.
 *              Tapping the start square again before an end is picked drops it.
 *
 * The route between two points is walked exactly like a mouse drag (Input.extendBelt): horizontal first, then vertical,
 * one square at a time. checkRoute() applies the same rules as mouse drawing: streams never go through the CPU, a glitch
 * or a machine (a stream may END on one: it connects to it), may start ON a glitch / machine (it pulls from it), and may
 * run over existing streams (they are re-laid).
 */
import type { World } from './world';

export type Tile = [number, number];

/** A touch that moves less than this (CSS px) is a tap, not a pan. */
export const TAP_SLOP = 10;
/** A touch held longer than this (ms) without moving is not a tap (a "quick tap" only). */
export const TAP_MS = 500;

/** v1.2.1: in Delete mode, holding a finger still on a stream this long (ms) deletes the whole stream. */
export const HOLD_MS = 500;

export type GestureEvent =
  | { kind: 'tap'; x: number; y: number }
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'pinch'; cx: number; cy: number; factor: number; dx: number; dy: number };

interface Pt { x: number; y: number; sx: number; sy: number }

/** Turns raw touch pointers (id, position, time) into taps, pans and pinches. */
export class Gestures {
  private pts = new Map<number, Pt>();
  private t0 = 0;
  private moved = false;
  /** a second finger came down during this gesture: it can no longer be a tap */
  private multi = false;
  private lastDist = 0;
  private lastC: [number, number] = [0, 0];

  get active(): number { return this.pts.size; }
  /** true once this gesture is a pan or pinch (not a tap any more) */
  get dragging(): boolean { return this.moved || this.multi; }

  down(id: number, x: number, y: number, t: number): GestureEvent[] {
    if (this.pts.size === 0) { this.t0 = t; this.moved = false; this.multi = false; }
    this.pts.set(id, { x, y, sx: x, sy: y });
    if (this.pts.size >= 2) { this.multi = true; this.resetPinch(); }
    return [];
  }

  move(id: number, x: number, y: number, _t: number): GestureEvent[] {
    const p = this.pts.get(id);
    if (!p) return [];
    const px = p.x, py = p.y;
    p.x = x; p.y = y;
    if (this.pts.size >= 2) {
      const [a, b] = this.two();
      if (id !== a.id && id !== b.id) return []; // a third finger does nothing
      const d = Math.max(1, Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y));
      const c: [number, number] = [(a.p.x + b.p.x) / 2, (a.p.y + b.p.y) / 2];
      const ev: GestureEvent = { kind: 'pinch', cx: c[0], cy: c[1], factor: d / this.lastDist, dx: c[0] - this.lastC[0], dy: c[1] - this.lastC[1] };
      this.lastDist = d; this.lastC = c;
      return [ev];
    }
    if (!this.moved && !this.multi) {
      if (Math.hypot(x - p.sx, y - p.sy) <= TAP_SLOP) return [];
      this.moved = true;
      return [{ kind: 'pan', dx: x - p.sx, dy: y - p.sy }]; // catch up, so the board stays under the finger
    }
    return [{ kind: 'pan', dx: x - px, dy: y - py }];
  }

  up(id: number, t: number): GestureEvent[] {
    const p = this.pts.get(id);
    if (!p) return [];
    this.pts.delete(id);
    if (this.pts.size === 0) {
      if (!this.moved && !this.multi && t - this.t0 <= TAP_MS) return [{ kind: 'tap', x: p.sx, y: p.sy }];
      return [];
    }
    if (this.pts.size >= 2) this.resetPinch();
    return [];
  }

  /** v1.2.1: a long-press did its job: this gesture must not end in a tap. */
  consume() { if (this.pts.size) this.multi = true; }

  /** pointercancel (the browser took the touch over): drop it, never a tap. */
  cancel(id: number) { this.pts.delete(id); this.multi = true; if (this.pts.size >= 2) this.resetPinch(); }

  private two() { const e = [...this.pts.entries()].slice(0, 2); return e.map(([id, p]) => ({ id, p })); }
  private resetPinch() {
    const [a, b] = this.two();
    this.lastDist = Math.max(1, Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y));
    this.lastC = [(a.p.x + b.p.x) / 2, (a.p.y + b.p.y) / 2];
  }
}

// ---------------------------------------------------------------- tap-to-route streams
const same = (a: Tile, b: Tile) => a[0] === b[0] && a[1] === b[1];
const manhattan = (a: Tile, b: Tile) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

/** The squares a mouse drag lays from a to b (Input.extendBelt): horizontal first, then vertical. Excludes a, includes b. */
export function walk(a: Tile, b: Tile): Tile[] {
  const out: Tile[] = [];
  let [cx, cy] = a;
  let guard = 0;
  while ((cx !== b[0] || cy !== b[1]) && guard++ < 400) {
    if (cx !== b[0]) cx += Math.sign(b[0] - cx); else cy += Math.sign(b[1] - cy);
    out.push([cx, cy]);
  }
  return out;
}

/** Every square of the route through the waypoints, in order (the first waypoint included). */
export function routeCells(waypoints: Tile[]): Tile[] {
  if (!waypoints.length) return [];
  const cells: Tile[] = [waypoints[0]];
  for (let i = 1; i < waypoints.length; i++) cells.push(...walk(waypoints[i - 1], waypoints[i]));
  return cells;
}

export interface RouteCheck {
  cells: Tile[];
  valid: boolean;
  /** index in `cells` of the first square that breaks the route (-1 if none) */
  bad: number;
  reason: string;
}

/** Is this route buildable with the same rules as drawing it with the mouse? */
export function checkRoute(w: World, cells: Tile[]): RouteCheck {
  const res = (valid: boolean, bad: number, reason: string): RouteCheck => ({ cells, valid, bad, reason });
  if (!cells.length) return res(false, -1, 'TAP A START SQUARE');
  const [sx, sy] = cells[0];
  const start = w.get(sx, sy);
  if (!w.inBounds(sx, sy)) return res(false, 0, 'OFF THE BOARD');
  if (start?.type === 'hub') return res(false, 0, "CAN'T START ON THE CPU");
  const fromMachine = !!start && start.type !== 'belt';
  if (fromMachine && cells.length === 1) return res(false, 0, 'TAP AN END SQUARE');
  for (let i = 1; i < cells.length; i++) {
    const [x, y] = cells[i];
    const there = w.get(x, y);
    const blocked = !w.canPlace(x, y) || (!!there && there.type !== 'belt');
    if (!blocked) continue;
    // streams never bulldoze: they may only END on the CPU / a glitch / a machine (and connect to it)
    if (i === cells.length - 1 && w.inBounds(x, y)) return res(true, -1, '');
    return res(false, i, !w.inBounds(x, y) ? 'OFF THE BOARD' : 'BLOCKED: ROUTE AROUND IT (TAP A SQUARE TO BEND)');
  }
  return res(true, -1, '');
}

/** The tap-route state machine: start → end (preview) → bends; ✓ builds (Input.confirmRoute), ✗ cancels. */
export class TapRoute {
  start: Tile | null = null;
  end: Tile | null = null;
  bends: Tile[] = [];

  get active(): boolean { return !!this.start; }
  /** a start and an end: the preview and ✓ / ✗ are showing */
  get ready(): boolean { return !!this.start && !!this.end; }

  /** start, bends…, end */
  waypoints(): Tile[] {
    if (!this.start) return [];
    if (!this.end) return [this.start];
    return [this.start, ...this.bends, this.end];
  }
  cells(): Tile[] { return routeCells(this.waypoints()); }

  tap(t: Tile): 'start' | 'end' | 'bend' | 'unbend' | 'cancel' | 'none' {
    if (!this.start) { this.start = [t[0], t[1]]; return 'start'; }
    if (!this.end) {
      if (same(t, this.start)) { this.cancel(); return 'cancel'; } // tapping the start again drops it
      this.end = [t[0], t[1]]; return 'end';
    }
    const bi = this.bends.findIndex((b) => same(b, t));
    if (bi >= 0) { this.bends.splice(bi, 1); return 'unbend'; }
    if (same(t, this.start) || same(t, this.end)) return 'none';
    // insert where it lengthens the route least (so bends can be tapped in any order)
    const wp = this.waypoints();
    let best = 1, cost = Infinity;
    for (let i = 1; i < wp.length; i++) {
      const c = manhattan(wp[i - 1], t) + manhattan(t, wp[i]) - manhattan(wp[i - 1], wp[i]);
      if (c < cost) { cost = c; best = i; }
    }
    this.bends.splice(best - 1, 0, [t[0], t[1]]);
    return 'bend';
  }

  cancel() { this.start = null; this.end = null; this.bends = []; }
}
