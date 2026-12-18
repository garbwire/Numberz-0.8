/**
 * Optional falling-digit rain, drawn on its own canvas BEHIND the floor.
 * It is slower and dimmer than the factory and never competes with tokens.
 * Cheap on purpose: ~24 frames a second, one glyph per active column per frame.
 */
import { rainIsOff, rainOpacity, type Settings } from './settings';
import { FONT } from './sprites';

const CELL = 18; // pixels between columns / rows

export class Rain {
  private g: CanvasRenderingContext2D;
  private cols: { y: number; speed: number; active: boolean }[] = [];
  private acc = 0;
  private w = 0;
  private h = 0;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d')!;
  }

  resize(w: number, h: number) {
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h; // 1:1 pixels is plenty for background rain
    const n = Math.ceil(w / CELL);
    this.cols = Array.from({ length: n }, () => ({ y: Math.random() * h, speed: 0.5 + Math.random(), active: true }));
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, w, h);
  }

  update(dt: number, s: Settings) {
    // v1.2.3: either rain slider at 0 turns rain off; density scales both how many columns fall and how bright
    if (rainIsOff(s)) { this.canvas.style.display = 'none'; return; }
    this.canvas.style.display = 'block';
    this.canvas.style.opacity = String(rainOpacity(s.rainDensity));
    this.acc += dt;
    if (this.acc < 1 / 24) return;
    const step = this.acc;
    this.acc = 0;
    const g = this.g;
    g.fillStyle = 'rgba(0,0,0,0.09)';
    g.fillRect(0, 0, this.w, this.h);
    g.font = `14px ${FONT}`;
    g.textAlign = 'center';
    for (let i = 0; i < this.cols.length; i++) {
      const c = this.cols[i];
      // density decides which columns fall; re-rolled when a column wraps around
      if (!c.active) {
        if (Math.random() < 0.002) c.active = Math.random() < s.rainDensity;
        continue;
      }
      const prevRow = Math.floor(c.y / CELL);
      c.y += c.speed * s.rainSpeed * 60 * step * 2.2;
      const row = Math.floor(c.y / CELL);
      if (row !== prevRow) {
        const ch = String.fromCharCode(48 + Math.floor(Math.random() * 10));
        g.fillStyle = Math.random() < 0.1 ? '#d6ffe6' : '#00ff66';
        g.fillText(ch, i * CELL + CELL / 2, row * CELL);
      }
      if (c.y > this.h + CELL * 4) {
        c.y = -Math.random() * this.h * 0.5;
        c.speed = 0.5 + Math.random();
        c.active = Math.random() < s.rainDensity;
      }
    }
  }
}
