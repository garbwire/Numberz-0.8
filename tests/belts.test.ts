import { describe, expect, it } from 'vitest';
import { World } from '../src/game/world';
import { fresh, line, path, put, run } from './helpers';

function tokensOn(w: World) {
  return [...w.buildings].filter((b) => b.token).length;
}

describe('belts', () => {
  it('a well fills a dead-end belt one number per square, then jams and waits', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    line(w, 11, 10, 1, 5);
    run(w, 30);
    expect(tokensOn(w)).toBe(5); // never more than one per square
    const well = w.get(10, 10)!;
    expect(well.out).toBe(1); // holding a token, waiting for room
    for (let x = 11; x < 16; x++) expect(w.get(x, 10)!.token!.v).toBe(1);
  });

  it('numbers keep at least one square apart while moving', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    line(w, 11, 10, 1, 8);
    for (let i = 0; i < 600; i++) {
      w.step();
      const ps = [];
      for (let x = 11; x < 19; x++) {
        const b = w.get(x, 10)!;
        if (b.token) ps.push(x - 11 + b.token.p);
      }
      for (let k = 1; k < ps.length; k++) expect(ps[k] - ps[k - 1]).toBeGreaterThanOrEqual(0.999);
    }
  });

  it('follows 90-degree corners', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    path(w, [[11, 10], [12, 10], [12, 11], [12, 12], [11, 12]]);
    put(w, 'sink', 10, 12, 0);
    run(w, 20);
    expect(w.get(10, 12)!.value).toBeGreaterThan(10);
  });

  it('a belt ignores numbers arriving from the wrong side', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 2); // pointing down into the side of a horizontal belt
    line(w, 9, 11, 1, 3);
    run(w, 5);
    expect(tokensOn(w)).toBe(0);
  });

  it('a jam clears when the blockage is removed', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    line(w, 11, 10, 1, 4);
    run(w, 15);
    expect(tokensOn(w)).toBe(4);
    put(w, 'sink', 15, 10, 0);
    run(w, 10);
    expect(w.get(15, 10)!.value).toBeGreaterThan(5);
  });

  it('splitter alternates left and right without copying', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    line(w, 11, 10, 1, 2);
    put(w, 'splitter', 13, 10, 1); // facing right: outputs up and down
    line(w, 13, 9, 0, 2);
    line(w, 13, 11, 2, 2);
    const up = put(w, 'sink', 13, 7, 0);
    const down = put(w, 'sink', 13, 13, 0);
    run(w, 30);
    const total = up.value + down.value;
    expect(total).toBeGreaterThan(20);
    expect(Math.abs(up.value - down.value)).toBeLessThanOrEqual(1);
    // no copies: the number delivered can't beat what the well produced
    expect(total).toBeLessThanOrEqual(30);
  });

  it('splitter sends everything one way when the other side has nothing attached', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    put(w, 'splitter', 11, 10, 1);
    line(w, 11, 11, 2, 2);
    const down = put(w, 'sink', 11, 13, 0);
    run(w, 20);
    expect(down.value).toBeGreaterThan(15);
  });

  it('merger takes turns between two lines', () => {
    const w = fresh();
    put(w, 'well1', 10, 8, 2);
    line(w, 10, 9, 2, 1);
    put(w, 'well5', 8, 10, 1);
    line(w, 9, 10, 1, 1);
    put(w, 'merger', 10, 10, 2); // facing down; inputs from up (back) and left
    line(w, 10, 11, 2, 2);
    const seen: number[] = [];
    const hubStub = put(w, 'sink', 10, 13, 0);
    void hubStub;
    for (let i = 0; i < 60 * 30; i++) {
      w.step();
      const b = w.get(10, 12)!;
      if (b.token && b.token.p < 0.05 && seen.length < 40) seen.push(b.token.v);
    }
    const ones = seen.filter((v) => v === 1).length;
    const fives = seen.filter((v) => v === 5).length;
    expect(ones).toBeGreaterThan(5);
    expect(fives).toBeGreaterThan(5);
  });

  it('removing a belt removes its number and leaves the rest', () => {
    const w = fresh();
    put(w, 'well1', 10, 10, 1);
    line(w, 11, 10, 1, 4);
    run(w, 15);
    w.removeAt(12, 10);
    expect(w.get(12, 10)).toBeUndefined();
    expect(tokensOn(w)).toBe(3);
  });
});
