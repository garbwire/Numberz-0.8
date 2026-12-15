/**
 * v1.1.1c: title-screen layout. The logo + menu stay horizontally CENTRED on every screen (landscape and portrait);
 * the cat video is repositioned and the logo shrinks / the column moves down so the logo never covers the cat's face.
 */
import { describe, expect, it } from 'vitest';
import { CAT_FACE, faceOnScreen, splashLayout, type Rect } from '../src/ui/splashlayout';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const node = async (m: string): Promise<any> => import(/* @vite-ignore */ m);

// natural title-column rects measured in the browser (boxK = logoK = 1, shiftY = 0), [left, top, right, bottom]
type R = [number, number, number, number];
const NAT: Record<string, { ui: string; vw: number; vh: number; box: R; lit: R; btn: R }> = {
  a: { ui: '1.25', vw: 1920, vh: 1080, box: [474, 143, 1446, 938], lit: [500, 169, 1420, 323], btn: [735, 453, 1185, 543] },
  b: { ui: '1.25', vw: 1280, vh: 800, box: [154, 3, 1126, 798], lit: [180, 29, 1100, 183], btn: [415, 313, 865, 403] },
  c: { ui: '1.25', vw: 1024, vh: 768, box: [128, 4, 896, 764], lit: [154, 30, 870, 151], btn: [287, 279, 737, 369] },
  d: { ui: '1.25', vw: 768, vh: 1024, box: [52, 141, 717, 883], lit: [77, 167, 691, 270], btn: [159, 398, 609, 488] },
  e: { ui: '1.25', vw: 390, vh: 844, box: [-137, 51, 528, 793], lit: [-112, 77, 502, 180], btn: [-30, 308, 420, 398] },
  f: { ui: '1.25', vw: 360, vh: 740, box: [-152, -1, 513, 741], lit: [-127, 25, 487, 128], btn: [-45, 256, 405, 346] },
  g: { ui: '1.25', vw: 844, vh: 390, box: [90, -176, 755, 566], lit: [115, -150, 729, -47], btn: [197, 81, 647, 171] },
  h: { ui: '1', vw: 768, vh: 1024, box: [118, 215, 650, 809], lit: [139, 236, 629, 318], btn: [204, 421, 564, 493] },
  i: { ui: '1', vw: 844, vh: 390, box: [156, -102, 688, 492], lit: [177, -81, 667, 1], btn: [242, 104, 602, 176] },
  j: { ui: '1.5', vw: 1920, vh: 1080, box: [377, 63, 1544, 1017], lit: [408, 95, 1513, 280], btn: [690, 435, 1230, 543] },
  k: { ui: '1.5', vw: 768, vh: 1024, box: [-15, 67, 783, 958], lit: [16, 98, 752, 222], btn: [114, 376, 654, 484] },
  l: { ui: '1.5', vw: 390, vh: 844, box: [-204, -23, 594, 868], lit: [-173, 8, 563, 132], btn: [-75, 286, 465, 394] },
  m: { ui: '1.5', vw: 360, vh: 740, box: [-219, -75, 579, 816], lit: [-188, -44, 548, 80], btn: [-90, 234, 450, 342] },
  n: { ui: '1.5', vw: 844, vh: 390, box: [23, -250, 821, 641], lit: [54, -219, 790, -95], btn: [152, 59, 692, 167] },
};
const rect = (r: R): Rect => ({ left: r[0], top: r[1], right: r[2], bottom: r[3] });

/** Apply the layout transforms (origin = centre of the column = centre of the screen) to a natural rect. */
function placed(n: (typeof NAT)[string]) {
  const L = splashLayout(n.vw, n.vh, { logo: rect(n.lit), column: rect(n.box), menu: rect(n.box) });
  const cx = n.vw / 2, cy = n.vh / 2;
  const tx = (x: number) => cx + (x - cx) * L.boxK;
  const ty = (y: number) => cy + (y - cy) * L.boxK + L.shiftY;
  const lit = rect(n.lit);
  const lcx = (lit.left + lit.right) / 2, lcy = (lit.top + lit.bottom) / 2;
  const w = (lit.right - lit.left) * L.boxK * L.logoK, h = (lit.bottom - lit.top) * L.boxK * L.logoK;
  const logo: Rect = { left: tx(lcx) - w / 2, right: tx(lcx) + w / 2, top: ty(lcy) - h / 2, bottom: ty(lcy) + h / 2 };
  const column: Rect = { left: tx(n.box[0]), top: ty(n.box[1]), right: tx(n.box[2]), bottom: ty(n.box[3]) };
  return { L, logo, column, face: faceOnScreen(n.vw, n.vh, L), btnH: (n.btn[3] - n.btn[1]) * L.boxK };
}

describe('1.1.1c title-screen layout', () => {
  it('the old 1.1.1b right-column rules are gone; the column is centred with a centre transform origin', async () => {
    const { readFileSync } = await node('node:fs');
    const css: string = readFileSync('src/style.css', 'utf8');
    expect(css).not.toMatch(/\.splash[^{]*\{[^}]*justify-content: flex-end/);
    expect(css).not.toContain('object-position: 15% center');
    const block = css.slice(css.indexOf('/* v1.1.1c:'));
    expect(block).toContain('transform-origin: 50% 50%');
    expect(block).toContain('translateY(var(--shift-y, 0px)) scale(calc(var(--ui) * var(--box-k, 1)))');
    expect(block).toContain('object-position: calc(var(--spx, 0.5) * 100%) calc(var(--spy, 0.5) * 100%)');
  });

  it('only the title screen is affected: the layout rules are scoped to .splash', async () => {
    const { readFileSync } = await node('node:fs');
    const css: string = readFileSync('src/style.css', 'utf8');
    const from = css.indexOf('/* v1.1.1c:'), to = css.indexOf('/* ---------- v1.2:'); // later builds append their own blocks
    const tail = css.slice(from, to > from ? to : undefined);
    const selectors = [...tail.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim());
    expect(selectors.length).toBeGreaterThan(2);
    for (const s of selectors) expect(s.startsWith('.splash')).toBe(true);
  });

  it('the face box covers the head incl. ears and whiskers (art y up to 460)', () => {
    expect(CAT_FACE.y1).toBeGreaterThanOrEqual(460);
  });

  for (const [key, n] of Object.entries(NAT)) {
    it(`${n.vw}x${n.vh} (text size ${n.ui}) [${key}]: logo + menu centred, logo clear of the cat's face, column and logo on screen`, () => {
      const { logo, column, face, btnH } = placed(n);
      // horizontally centred
      expect((logo.left + logo.right) / 2).toBeCloseTo(n.vw / 2, -1);
      expect((column.left + column.right) / 2).toBeCloseTo(n.vw / 2, -1);
      // logo does not overlap the face box (with clear space)
      const gap = 14 - 1;
      const clear = logo.right <= face.left - gap || logo.left >= face.right + gap || logo.bottom <= face.top - gap || logo.top >= face.bottom + gap;
      expect(clear).toBe(true);
      // on screen
      expect(logo.top).toBeGreaterThanOrEqual(0);
      expect(logo.left).toBeGreaterThanOrEqual(0);
      expect(logo.right).toBeLessThanOrEqual(n.vw);
      expect(column.top).toBeGreaterThanOrEqual(0);
      expect(column.bottom).toBeLessThanOrEqual(n.vh);
      // buttons stay tappable
      expect(btnH).toBeGreaterThanOrEqual(44);
      // the cat's face itself is on screen
      expect(face.left).toBeGreaterThanOrEqual(0);
      expect(face.top).toBeGreaterThanOrEqual(0);
    });
  }
});
