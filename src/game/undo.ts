/**
 * Undo / redo (v0.8). Ctrl+Z (or the UNDO button) takes back the player's last edit: a trace drag, placing, deleting,
 * Shift + right-click line delete, rotate (R), a T switch, or Clear floor. Ctrl+Y / Ctrl+Shift+Z redoes it.
 *
 * Only the BOARD LAYOUT is undone (what sits on each square, its facing and its T mode; v0.9: both ends of a wormhole). Goals, corner
 * progress, unlocks and the clock are never touched: the streams simply react to the layout like after any edit.
 * Numbers riding on a removed-then-restored square are not brought back.
 *
 * Each step stores just the squares that changed (before → after). Undo puts a square back only if it still looks
 * like the "after" state, so it never fights things that changed since, such as the glitch draw-out digits (they are
 * the starting layout, not an edit, so they never enter the history). A new board clears the history. 50 steps.
 */
import type { Dir } from './dirs';
import type { Building, ToolId } from './types';
import { TOOL_INFO, TOOL_ORDER, type World } from './world';

export const UNDO_LIMIT = 50;
type State = string | null; // JSON of the square's layout, or null = empty

interface Saved { t: string; d: Dir; i?: Dir; m?: number; a?: 1; pp?: number; pf?: 1 }
interface Change { x: number; y: number; before: State; after: State }

const TOOL_FOR: Record<string, ToolId> = Object.fromEntries(TOOL_ORDER.map((t) => [TOOL_INFO[t].type, t]));
const editable = (b: Building) => b.type !== 'hub' && b.type !== 'well' && b.type !== 'sink';

/** The layout of one building as a short string (what undo compares and restores). */
export function stateOf(b: Building | undefined): State {
  if (!b || !editable(b)) return null;
  const s: Saved = { t: b.type, d: b.dir };
  if (b.type === 'belt') s.i = b.inDir;
  if (b.mode) s.m = b.mode;
  if (b.auto) s.a = 1; // a game-drawn digit trace stays game-drawn when Clear floor is undone
  if (b.paidPts) s.pp = b.paidPts;
  if (b.paidFree) s.pf = 1;
  return JSON.stringify(s);
}

/** Every player-built square → its layout string. */
export function layoutOf(w: World): Map<string, string> {
  const m = new Map<string, string>();
  for (const b of w.buildings) { const s = stateOf(b); if (s) m.set(`${b.x},${b.y}`, s); }
  return m;
}

/** Put square (x,y) into layout `state` (null = empty). Keeps the building (and its numbers) when only its facing / mode changed. */
function apply(w: World, x: number, y: number, state: State) {
  const cur = w.get(x, y);
  if (cur && !editable(cur)) return;
  if (state === null) { if (cur) w.removeBuilding(cur); return; }
  const s = JSON.parse(state) as Saved;
  let b = cur && cur.type === s.t ? cur : null;
  if (b) { b.dir = s.d; if (s.i !== undefined) b.inDir = s.i; }
  else {
    if (cur) w.removeBuilding(cur);
    if (s.t === 'wormout') { b = w.placeWormExit(x, y, s.d); if (!b) return; b.mode = 0; b.blocked = false; return; }
    const tool = TOOL_FOR[s.t];
    if (!tool) return;
    b = w.place(tool, x, y, s.d, s.i, true);
    if (!b) return;
    if (w.mode === 'survival' && w.survival && tool !== 'belt') {
      if (s.pf) {
        const curFree = w.survival.freeUses[tool] ?? 0;
        if (curFree > 0) { w.survival.freeUses[tool] = curFree - 1; b.paidFree = true; b.paidPts = 0; }
        else { const cost = w.toolCost(tool); w.survival.points = Math.max(0, w.survival.points - cost); b.paidPts = cost; b.paidFree = false; }
      } else if (s.pp && s.pp > 0) {
        w.survival.points = Math.max(0, w.survival.points - s.pp);
        b.paidPts = s.pp;
        b.paidFree = false;
      }
    }
  }
  b.mode = s.m ?? 0;
  b.blocked = false;
  if (s.a) b.auto = true; else delete b.auto;
}

export class UndoHistory {
  private done: Change[][] = [];
  private undone: Change[][] = [];
  private pending: Map<string, string> | null = null;
  private board: { w: World; stage: number; mode: string } | null = null;

  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }
  get size() { return this.done.length; }
  /** Anything to undo on this board (the UNDO button greys out otherwise). */
  canUndoOn(w: World) { return this.canUndo && !!this.board && this.board.w === w && this.board.stage === w.stage && this.board.mode === w.mode; }
  /** v1.2: anything to redo on this board (the touch REDO button greys out otherwise). */
  canRedoOn(w: World) { return this.canRedo && !!this.board && this.board.w === w && this.board.stage === w.stage && this.board.mode === w.mode; }

  /** A different board (new game, next stage, sandbox, loaded save) starts a fresh history. */
  private sync(w: World) {
    if (!this.board || this.board.w !== w || this.board.stage !== w.stage || this.board.mode !== w.mode) { this.clear(); this.board = { w, stage: w.stage, mode: w.mode }; }
  }
  clear() { this.done = []; this.undone = []; this.pending = null; }

  /** Call before an edit gesture starts (pointer down, R, T, Clear floor). */
  begin(w: World) { this.sync(w); if (!this.pending) this.pending = layoutOf(w); }
  /** Call when the gesture ends: records what changed as one step. Returns true if anything did. */
  commit(w: World): boolean {
    this.sync(w);
    const before = this.pending;
    this.pending = null;
    if (!before) return false;
    const after = layoutOf(w);
    const ch: Change[] = [];
    for (const [k, v] of before) if (after.get(k) !== v) { const [x, y] = k.split(',').map(Number); ch.push({ x, y, before: v, after: after.get(k) ?? null }); }
    for (const [k, v] of after) if (!before.has(k)) { const [x, y] = k.split(',').map(Number); ch.push({ x, y, before: null, after: v }); }
    if (!ch.length) return false;
    this.done.push(ch);
    if (this.done.length > UNDO_LIMIT) this.done.shift();
    this.undone = [];
    return true;
  }
  /** Take back the last step. Returns how many squares changed (0 = nothing to undo). */
  undo(w: World): number {
    this.sync(w);
    this.pending = null;
    const step = this.done.pop();
    if (!step) return 0;
    let n = 0;
    for (const c of step) if (stateOf(w.get(c.x, c.y)) === c.after) { apply(w, c.x, c.y, c.before); n++; }
    this.undone.push(step);
    return n || 1;
  }
  /**
   * v0.9: a half-built wormhole was cancelled. If the last step is exactly that lone entrance being placed at (x,y),
   * take it back and forget it (no redo). Returns false if the last step is something else.
   */
  discardLast(w: World, x: number, y: number): boolean {
    this.sync(w);
    const step = this.done[this.done.length - 1];
    if (!step || step.length !== 1 || step[0].x !== x || step[0].y !== y || step[0].before !== null) return false;
    this.undo(w);
    this.undone.pop();
    return true;
  }
  redo(w: World): number {
    this.sync(w);
    this.pending = null;
    const step = this.undone.pop();
    if (!step) return 0;
    let n = 0;
    for (const c of step) if (stateOf(w.get(c.x, c.y)) === c.before) { apply(w, c.x, c.y, c.after); n++; }
    this.done.push(step);
    return n || 1;
  }
}
