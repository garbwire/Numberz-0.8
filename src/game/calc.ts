/**
 * The hidden calculator (v0.7; v1.1: opened with the Konami code ↑↑↓↓←→←→ A B). A tiny safe expression evaluator, no eval():
 *  numbers, + − × ÷ (also + - * /), brackets, unary minus, and (v1.1) the tools, using the SAME math as the factory
 *  (toolmath.ts):
 *    a ^ b      Exponent (right to left: 2^3^2 = 2^9; a negative power is an error, like the tool waiting)
 *    n!         Factorial (whole numbers 0 and up)
 *    a ‖ b      Combine (4‖7 = 47; also typed as |)
 *    sum(x)     Sum, the digital root (99 → 9)        mir(x)  Mirror (37 → 73)
 *    neg(x)     Negate                                inc(x) / dec(x)  +1 / −1
 *  Tightest first: ! then ^ then unary minus then ‖ then × ÷ then + −. The calculator has no cap: it shows the real answer.
 */
import * as TM from './toolmath';

const FUNCS: Record<string, (v: number) => number | null> = {
  sum: (v) => (Number.isSafeInteger(v) ? TM.digitalRoot(v) : null),
  mir: (v) => (Number.isSafeInteger(v) ? TM.mirror(v) : null),
  neg: (v) => TM.negate(v),
  inc: (v) => TM.incdec(v, false),
  dec: (v) => TM.incdec(v, true),
};

export function evaluate(expr: string): number | null {
  const src = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/[|‖]/g, '|').replace(/\s+/g, '').toLowerCase();
  let i = 0;
  const peek = () => src[i];
  const atom = (): number | null => {
    if (peek() === '(') { i++; const v = sum(); if (v === null || peek() !== ')') return null; i++; return v; }
    const f = /^[a-z]+/.exec(src.slice(i));
    if (f) {
      const fn = FUNCS[f[0]];
      if (!fn) return null;
      i += f[0].length;
      if (peek() !== '(') return null;
      i++;
      const v = sum();
      if (v === null || peek() !== ')') return null;
      i++;
      return fn(v);
    }
    const m = /^\d*\.?\d+/.exec(src.slice(i)) ?? /^\d+\.?/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const postfix = (): number | null => {
    let v = atom();
    while (v !== null && peek() === '!') { i++; v = TM.factorial(v); }
    return v;
  };
  const pow = (): number | null => {
    const v = postfix();
    if (v === null || peek() !== '^') return v;
    i++;
    const e = unary(); // right to left, and 2^-1 reads as a (not allowed) negative power
    return e === null ? null : TM.power(v, e);
  };
  const unary = (): number | null => {
    if (peek() === '-') { i++; const v = unary(); return v === null ? null : -v; }
    if (peek() === '+') { i++; return unary(); }
    return pow();
  };
  const comb = (): number | null => {
    let v = unary();
    while (v !== null && peek() === '|') {
      i++;
      const r = unary();
      if (r === null || !Number.isSafeInteger(v) || !Number.isSafeInteger(r)) return null;
      v = TM.combine(v, r);
    }
    return v;
  };
  const prod = (): number | null => {
    let v = comb();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = src[i++]; const r = comb();
      if (r === null) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = prod();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = src[i++]; const r = prod();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  if (!src) return null;
  const v = sum();
  if (v === null || i !== src.length || !Number.isFinite(v)) return null;
  const r = Math.round(v * 1e10) / 1e10;
  return Object.is(r, -0) ? 0 : r;
}

/** One key press remembered for the Konami code. */
export interface KeyPress { k: string; t: number }
/** The Konami code (v1.1): ↑ ↑ ↓ ↓ ← → ← → A B, as KeyboardEvent.key in lower case. */
export const KONAMI = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'a', 'b'];
/** How long the whole code may take, first key to last. */
export const KONAMI_MS = 5000;

/**
 * Feed one key press (lower-case KeyboardEvent.key). Keeps the last few presses in `seq` and says whether this press
 * completes the Konami code within `windowMs`. A completed code clears `seq`.
 */
export function konamiStep(seq: KeyPress[], key: string, now: number, windowMs = KONAMI_MS): boolean {
  seq.push({ k: key, t: now });
  if (seq.length > KONAMI.length) seq.splice(0, seq.length - KONAMI.length);
  if (seq.length < KONAMI.length) return false;
  if (!seq.every((p, i) => p.k === KONAMI[i]) || now - seq[0].t > windowMs) return false;
  seq.length = 0;
  return true;
}
