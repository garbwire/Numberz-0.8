/** Directions on the grid. Screen y grows downward. */
export type Dir = 0 | 1 | 2 | 3; // 0 = up (north), 1 = right, 2 = down, 3 = left
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const DIR_NAMES = ['UP', 'RIGHT', 'DOWN', 'LEFT'] as const;

export function opposite(d: Dir): Dir { return ((d + 2) % 4) as Dir; }
/** Left of a facing (counter-clockwise turn). */
export function leftOf(d: Dir): Dir { return ((d + 3) % 4) as Dir; }
/** Right of a facing (clockwise turn). */
export function rightOf(d: Dir): Dir { return ((d + 1) % 4) as Dir; }
export function rotateCW(d: Dir): Dir { return ((d + 1) % 4) as Dir; }

/** Direction from (ax,ay) to an adjacent (bx,by), or -1 if not adjacent. */
export function dirBetween(ax: number, ay: number, bx: number, by: number): Dir | -1 {
  for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
    if (ax + DX[d] === bx && ay + DY[d] === by) return d;
  }
  return -1;
}
