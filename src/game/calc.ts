/**
 * The hidden calculator (v0.7 cheat: press = three times quickly). A tiny safe expression evaluator:
 * numbers, + − × ÷ (also + - * /), brackets, unary minus. No eval().
 */
export function evaluate(expr: string): number | null {
  const src = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  let i = 0;
  const peek = () => src[i];
  const num = (): number | null => {
    if (peek() === '(') { i++; const v = sum(); if (peek() !== ')') return null; i++; return v; }
    if (peek() === '-') { i++; const v = num(); return v === null ? null : -v; }
    if (peek() === '+') { i++; return num(); }
    const m = /^\d*\.?\d+/.exec(src.slice(i)) ?? /^\d+\.?/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const prod = (): number | null => {
    let v = num();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = src[i++]; const r = num();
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
  return Math.round(v * 1e10) / 1e10;
}

/** Three presses within `windowMs`: keeps the recent press times in `times` and says whether this press is the third. */
export function tripleTap(times: number[], now: number, windowMs = 1000): boolean {
  times.push(now);
  while (times.length && now - times[0] > windowMs) times.shift();
  if (times.length >= 3) { times.length = 0; return true; }
  return false;
}
