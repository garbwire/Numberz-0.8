/**
 * Token pictures. Drawing glow (shadowBlur) for hundreds of tokens every frame is slow,
 * so each number 0-99 is drawn ONCE into a small offscreen canvas at the current zoom,
 * then stamped with drawImage. That keeps hundreds of tokens smooth.
 *
 * Shape cues (not color alone):  even = smooth circle ring,  odd = squared ring,
 * prime = small inner tick at the top plus a slightly brighter core.
 * NEGATIVE numbers (v0.3): a minus sign before the digits, the color of their size, and a DASHED ring.
 * v0.7: 0 is white (the only white number); `off` draws the grey "off" 0 shown before the CPU is switched on.
 */
import { OFF_ZERO_COLOR, colorFor, getColorCap, isEven, isPrime } from './numbers';

export const FONT = "'Cascadia Mono', 'Cascadia Code', Consolas, 'SF Mono', Menlo, 'DejaVu Sans Mono', 'Liberation Mono', monospace";
export const TOKEN_R = 0.34; // ring radius in tiles

/** Draw a token centered at (cx, cy) with ring radius r (pixels) on any 2D context. */
export function drawTokenShape(g: CanvasRenderingContext2D, v: number, cx: number, cy: number, r: number, glow = true, off = false) {
  const zero = v === 0 && off; // only the OFF 0 is drawn dim; a live 0 is bright white
  const color = zero ? OFF_ZERO_COLOR : colorFor(v);
  const neg = v < 0;
  g.save();
  g.lineJoin = 'round';
  // ring path
  const ring = () => {
    g.beginPath();
    if (isEven(v)) g.arc(cx, cy, r, 0, Math.PI * 2);
    else {
      const h = r * 0.9, k = r * 0.32;
      g.roundRect(cx - h, cy - h, h * 2, h * 2, k);
    }
  };
  // dark core so digits read over traces
  ring();
  g.fillStyle = zero ? 'rgba(2,8,5,0.92)' : 'rgba(1,7,4,0.9)';
  g.fill();
  if (isPrime(v)) {
    // slightly brighter core for primes
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    grd.addColorStop(0, hexA(color, 0.22));
    grd.addColorStop(1, hexA(color, 0));
    g.fillStyle = grd;
    ring();
    g.fill();
  }
  g.strokeStyle = color;
  g.globalAlpha = zero ? 0.55 : 1;
  g.lineWidth = Math.max(1, r * 0.13);
  if (glow && !zero) { g.shadowColor = color; g.shadowBlur = r * 0.7; }
  if (neg) g.setLineDash([r * 0.32, r * 0.2]);
  ring();
  g.stroke();
  g.setLineDash([]);
  if (isPrime(v)) {
    // the prime tick: a short notch hanging from the top of the ring
    g.beginPath();
    const top = isEven(v) ? cy - r : cy - r * 0.9;
    g.moveTo(cx, top + r * 0.04);
    g.lineTo(cx, top + r * 0.3);
    g.lineWidth = Math.max(1, r * 0.13);
    g.stroke();
  }
  // digits
  const txt = neg ? `−${-v}` : String(v);
  const fs = r * (txt.length > 2 ? 0.8 : txt.length > 1 ? 0.98 : 1.08);
  g.font = `700 ${fs}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = zero ? '#6f8f78' : color;
  if (glow && !zero) g.shadowBlur = r * 0.55;
  g.fillText(txt, cx, cy + r * 0.1);
  // white-hot center stroke for extra contrast on bright digits
  g.shadowBlur = 0;
  g.globalAlpha = zero ? 0.25 : 0.55;
  g.fillStyle = '#ffffff';
  g.font = `700 ${fs}px ${FONT}`;
  g.globalCompositeOperation = 'lighter';
  g.fillText(txt, cx, cy + r * 0.1);
  g.restore();
}

export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export class SpriteCache {
  private bucketPx = -1;
  private glow = true;
  private cap = -1;
  private sprites = new Map<number, HTMLCanvasElement>();
  size = 0; // sprite canvas size in device pixels

  /** Get the sprite for value v when one tile is `tilePx` device pixels wide. */
  get(v: number, tilePx: number, glow: boolean, off = false): HTMLCanvasElement {
    // re-draw only when zoom changes by more than ~8% (or the color scale changes: 999 mode)
    const bucket = Math.round(Math.log(tilePx) / Math.log(1.08));
    if (bucket !== this.bucketPx || glow !== this.glow || getColorCap() !== this.cap) {
      this.bucketPx = bucket;
      this.glow = glow;
      this.cap = getColorCap();
      this.sprites.clear();
      const px = Math.pow(1.08, bucket);
      this.size = Math.ceil(px * TOKEN_R * 2 * 1.6);
    }
    const k = off && v === 0 ? 1e6 : v;
    let s = this.sprites.get(k);
    if (!s) {
      const px = Math.pow(1.08, this.bucketPx);
      s = document.createElement('canvas');
      s.width = s.height = this.size;
      const g = s.getContext('2d')!;
      drawTokenShape(g, v, this.size / 2, this.size / 2, px * TOKEN_R, glow, off);
      this.sprites.set(k, s);
    }
    return s;
  }
}
