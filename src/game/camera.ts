/**
 * Camera: pan and zoom over the floor.
 * World units are TILES (1 unit = one grid square). `scale` is screen pixels per tile.
 * (x, y) is the world point shown at the center of the screen.
 */
export const MIN_SCALE = 18;
export const MAX_SCALE = 130;
export const FLOOR_HALF = 48; // the floor spans -48..47 tiles each way (96 x 96)

export class Camera {
  x = 0.5;
  y = 0.5;
  scale = 56;
  width = 800; // canvas CSS pixels
  height = 600;
  /** v1.2.1: the zoom-out limit (touch lowers it so a pinch can show the whole board; mouse keeps MIN_SCALE). */
  minScale = MIN_SCALE;

  worldToScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.scale + this.width / 2, (wy - this.y) * this.scale + this.height / 2];
  }
  screenToWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.width / 2) / this.scale + this.x, (sy - this.height / 2) / this.scale + this.y];
  }
  /** Which grid square is under a screen point. */
  tileAt(sx: number, sy: number): [number, number] {
    const [wx, wy] = this.screenToWorld(sx, sy);
    return [Math.floor(wx), Math.floor(wy)];
  }
  panByPixels(dx: number, dy: number): void {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.clamp();
  }
  /** Zoom around a screen point so the spot under the mouse stays put. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.scale = Math.min(MAX_SCALE, Math.max(this.minScale, this.scale * factor));
    const [nx, ny] = this.screenToWorld(sx, sy);
    this.x += wx - nx;
    this.y += wy - ny;
    this.clamp();
  }
  /** Keep the view over the floor so the player cannot fly away forever. */
  clamp(): void {
    const lim = FLOOR_HALF + 2;
    this.x = Math.min(lim, Math.max(-lim, this.x));
    this.y = Math.min(lim, Math.max(-lim, this.y));
  }
}

/**
 * Centre of the visible play area (CSS pixels): left of the right-hand panel column
 * (330px × UI scale), above the toolbar + status bar, and below the top button row.
 * At very small windows the box is given a minimum size so the centre still exists.
 * v1.2: on a narrow portrait screen the panels cover the top instead: the centre is mid-width, below them.
 */
export function visiblePlayAreaCenter(width: number, height: number, ui: number, compact = false): [number, number] {
  // v1.2.1 phones (compact layout): a 44 px goal bar on top, the touch row + toolbar + status line at the bottom
  if (compact) { const top = 56, bottom = height - (26 * ui + 8 + 70 + 56); return [width / 2, (top + Math.max(top + 80, bottom)) / 2]; }
  const left = 0;
  const right = width - (14 + 330 * ui);
  const top = 12 + 48 * ui;
  const bottom = height - (10 + 26 * ui + 84 * ui);
  // v1.2: a narrow portrait screen (phone / tablet upright) has no room left of the panels: use the full width, below them
  if (height > width && right < width * 0.5) { const t2 = Math.max(top, height * 0.35); return [width / 2, (t2 + Math.max(t2 + 80, bottom)) / 2]; }
  return [(left + Math.max(left + 80, right)) / 2, (top + Math.max(top + 80, bottom)) / 2];
}

/** Camera (x, y) so the world point (wx, wy) sits at screen pixel (sx, sy). */
export function cameraAimedAt(wx: number, wy: number, sx: number, sy: number, width: number, height: number, scale: number): { x: number; y: number; scale: number } {
  return { x: wx - (sx - width / 2) / scale, y: wy - (sy - height / 2) / scale, scale };
}
