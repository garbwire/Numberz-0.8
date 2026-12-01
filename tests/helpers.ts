import { World, TICK_HZ } from '../src/game/world';
import type { Dir } from '../src/game/dirs';
import { DX, DY, opposite } from '../src/game/dirs';
import type { ToolId } from '../src/game/types';

export function run(w: World, seconds: number) {
  const n = Math.round(seconds * TICK_HZ);
  for (let i = 0; i < n; i++) w.step();
}

/** Lay a straight line of belts from (x,y) going `dir` for `len` squares. */
export function line(w: World, x: number, y: number, dir: Dir, len: number) {
  for (let i = 0; i < len; i++) w.place('belt', x + DX[dir] * i, y + DY[dir] * i, dir, opposite(dir), true);
}

/** Lay belts along a list of squares (each step must be to an adjacent square); the last one continues straight. */
export function path(w: World, pts: [number, number][], firstIn?: Dir) {
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const nxt = pts[i + 1];
    const prev = pts[i - 1];
    let out: Dir;
    if (nxt) out = dirTo(pts[i], nxt);
    else out = dirTo(prev, pts[i]);
    const inD: Dir = prev ? opposite(dirTo(prev, pts[i])) : (firstIn ?? opposite(out));
    w.place('belt', x, y, out, inD, true);
  }
}
function dirTo(a: [number, number], b: [number, number]): Dir {
  for (let d = 0; d < 4; d++) if (a[0] + DX[d] === b[0] && a[1] + DY[d] === b[1]) return d as Dir;
  throw new Error('not adjacent');
}
/** A blank stage-1 board (fixed seed, generated wells removed) so tests can lay out their own wells. */
export function fresh(seed = 12345): World {
  const w = new World(seed);
  w.clearWells();
  w.clearFloor(); // no Stage 1 "0" trace
  w.hideWells = false; // these tests lay out their own numbered wells (the hidden "?" start has its own tests)
  return w;
}

/**
 * Place a tool, or a well with `well<N>` (wells can't be placed in the game; tests add them directly).
 * Wells have no facing: `dir` is ignored, the first connected side becomes the active output.
 */
export function put(w: World, tool: ToolId | 'sink' | `well${number}`, x: number, y: number, dir: Dir) {
  if (tool === 'sink') return w.addSink(x, y); // test-only number counter (replaces the old Trash in tests)
  if (tool.startsWith('well')) return w.addWell(x, y, Number(tool.slice(4)));
  const b = w.place(tool as ToolId, x, y, dir, undefined, true);
  if (!b) throw new Error(`could not place ${tool} at ${x},${y}`);
  return b;
}
