/** A tiny 5x7 pixel font, just for the glowing NUMBERZ wordmark. */
export const GLYPHS: Record<string, string[]> = {
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

export function makeWordmark(text = 'NUMBERZ', px = 4): HTMLCanvasElement {
  const gap = 1;
  const w = text.length * (5 + gap) - gap;
  const c = document.createElement('canvas');
  c.width = w * px;
  c.height = 7 * px;
  const g = c.getContext('2d')!;
  g.fillStyle = '#00ff66';
  [...text].forEach((ch, i) => {
    const rows = GLYPHS[ch];
    if (!rows) return;
    rows.forEach((row, y) => {
      [...row].forEach((bit, x) => {
        if (bit === '1') g.fillRect((i * (5 + gap) + x) * px, y * px, px - 1, px - 1);
      });
    });
  });
  return c;
}
