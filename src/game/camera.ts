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
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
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
