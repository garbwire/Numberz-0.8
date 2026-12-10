/**
 * The plain math behind the tools (v1.1). The factory (World.compute) and the hidden calculator both call these, so a
 * tool and its calculator button always agree. No caps here: the caller decides where results stop.
 */

/** Exponent: A to the power of B. A negative B has no whole-number answer, so it gives null (the tool waits). 0^0 = 1. */
export function power(a: number, b: number): number | null {
  if (b < 0 || !Number.isInteger(b)) return null;
  let r = a ** b;
  if (Object.is(r, -0)) r = 0;
  return r;
}

/** Factorial: n! = 1 × 2 × … × n, with 0! = 1. A negative (or non-whole) n gives null (the tool waits). */
export function factorial(n: number): number | null {
  if (n < 0 || !Number.isInteger(n)) return null;
  let r = 1;
  for (let i = 2; i <= n && Number.isFinite(r); i++) r *= i; // 171! and up is Infinity: far past any cap anyway
  return r;
}

/** Sum (digital root): add up the digits again and again until one digit is left, keeping the sign (99 → 18 → 9). */
export function digitalRoot(v: number): number {
  let m = Math.abs(v);
  while (m > 9) m = [...String(m)].reduce((t, d) => t + Number(d), 0);
  return v < 0 ? -m : m;
}

/** Mirror: the digits of the size reversed, keeping the sign (137 → 731, 10 → 1, −37 → −73). */
export function mirror(v: number): number {
  const m = Number([...String(Math.abs(v))].reverse().join(''));
  return v < 0 ? -m : m;
}

/**
 * Combine: the digits of the first number, then the digits of the second (4, 7 → 47; 0, 5 → 5).
 * Negatives: glue the sizes; the result is negative when exactly one of the two is negative (−4, 7 → −47).
 */
export function combine(a: number, b: number): number {
  const m = Number(`${Math.abs(a)}${Math.abs(b)}`);
  return (a < 0) !== (b < 0) ? -m : m;
}

/** Negate: flip the sign. */
export function negate(v: number): number { return v === 0 ? 0 : -v; }

/** +1 / −1. */
export function incdec(v: number, down: boolean): number { return down ? v - 1 : v + 1; }
