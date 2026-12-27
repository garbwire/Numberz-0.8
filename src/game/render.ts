/**
 * Drawing only. Reads the World and the camera, paints the Canvas. Never changes game rules.
 * Look: near-black board, faint grid, circuit-stream belts with 45° chamfered corners and
 * solder pads, tools as small chips, the hub as a CPU with a lit core.
 */
import { Camera, FLOOR_HALF } from './camera';
import { cpuSmallLabelsShown } from '../ui/cues122';
import { DX, DY, leftOf, opposite, rightOf, type Dir } from './dirs';
import { OFF_ZERO_COLOR, colorFor, setColorCap } from './numbers';
import { FONT, SpriteCache, TOKEN_R, drawTokenShape, hexA } from './sprites';
import type { Building, ToolId } from './types';
import { CORNER_SHORT, ONE_IN, STAGE_HOLD, TICK_HZ, TOOL_INFO, TWO_IN, UPGRADES, World, isMachine, tierLabel } from './world';

/** A number as text, with a real minus sign. */
/** A number as the game writes it (a real minus sign). Results far past every cap (e.g. 99!) read HUGE instead of 9.3e+155. */
export const fmt = (n: number) => (Math.abs(n) >= 1e15 || !Number.isFinite(n) ? `${n < 0 ? '−' : ''}HUGE` : n < 0 ? `−${-n}` : String(n));

export interface ViewState {
  tool: ToolId | null;
  rot: Dir;
  deleteMode: boolean;
  hover: [number, number] | null;
  previews: boolean;
  time: number; // seconds, for animation
  alpha: number; // 0..1 between sim ticks
  placeMode?: Record<string, number>; // mode of the next Subtractor / Combine / Exponent / +1−1 to place
  ui?: number;                        // UI scale setting (1 / 1.25 / 1.5): board labels grow with it
  selected?: Building | null;         // the machine picked with a left click (R rotates it)
  hl?: Highlight | null;              // what the current tip points at (pulsing highlight)
  avoid?: { x: number; y: number; w: number; h: number } | null; // screen box to keep the nearest-well arrow out of (the open tip panel)
  wormPending?: { x: number; y: number; dir: Dir } | null; // v0.9: a wormhole entrance waiting for its exit
  wormReach?: [number, number][];                          // v0.9: squares where that exit may go (lit)
  hold?: { tiles: [number, number][]; p: number } | null; // v1.2.1: Delete-mode long-press: the stream about to go (0..1)
  route?: RoutePreview | null;                             // v1.2: the tap-to-route stream being planned (touch)
}

/** v1.2: what the tap-route preview draws: the squares, the tapped points, and whether ✓ may build it. */
export interface RoutePreview { cells: [number, number][]; waypoints: [number, number][]; valid: boolean; bad: number; ready: boolean }

/** Board spots a tip points at. */
export interface Highlight { pins: number[]; corners: boolean; wells: boolean }

/** Smallest on-screen size (px) for the most important labels when zoomed far out. */
const MIN_LABEL = 10;

const GREEN = '#00ff66';
const TRACE = '#19e070';
/** v0.8: glitch tiles are white (approved: they should stand out from the streams). */
export const GLITCH_WHITE = '#ffffff';
/** v0.9: wormholes (entrance and exit) are violet. */
export const WORM_COLOR = '#c77dff';
const CHIP_FILL = 'rgba(2,14,8,0.94)';
const sprites = new SpriteCache();

/** Where the nearest-well arrow was last drawn on screen (for the play-test), or null. */
export const arrowSeen: { at: [number, number] | null } = { at: null };

export function render(g: CanvasRenderingContext2D, cam: Camera, w: World, v: ViewState, dpr: number) {
  const s = cam.scale;
  setColorCap(w.cap); // 999 mode spreads the color gradient over ±999
  offZero = w.cpuOff;
  g.clearRect(0, 0, cam.width, cam.height);
  drawGrid(g, cam);

  const [wx0, wy0] = cam.screenToWorld(0, 0);
  const [wx1, wy1] = cam.screenToWorld(cam.width, cam.height);
  const visible = (b: Building) => b.x + b.size >= wx0 - 1 && b.x <= wx1 + 1 && b.y + b.size >= wy0 - 1 && b.y <= wy1 + 1;
  const vis: Building[] = [];
  for (const b of w.buildings) if (visible(b)) vis.push(b);

  // ---- traces (belts), batched by color so hundreds of belts are cheap
  drawTraces(g, cam, w, vis, v);

  // ---- components
  for (const b of vis) {
    if (b.type === 'belt') continue;
    if (b.type === 'hub') drawHub(g, cam, w, b, v);
    else drawComponent(g, cam, w, b, v, 1);
  }

  // ---- v0.9: each wormhole's link: a faint dotted arc from entrance to exit (over whatever it hops)
  for (const b of vis) if (b.type === 'wormin') {
    const e = w.wormExitOf(b);
    if (!e) continue;
    const [ax, ay] = cam.worldToScreen(b.x + 0.5, b.y + 0.5), [bx, by] = cam.worldToScreen(e.x + 0.5, e.y + 0.5);
    g.save();
    g.strokeStyle = WORM_COLOR; g.globalAlpha = 0.45 + 0.15 * Math.sin(v.time * 4); g.lineWidth = Math.max(1, s * 0.035);
    g.setLineDash([s * 0.08, s * 0.12]); g.lineDashOffset = -v.time * s * 0.8;
    const mx = (ax + bx) / 2 + (DX[leftOf(b.dir)]) * s * 0.35, my = (ay + by) / 2 + (DY[leftOf(b.dir)]) * s * 0.35;
    g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(mx, my, bx, by); g.stroke();
    g.restore();
  }
  // ---- v0.9: placing a wormhole exit: the reachable squares pulse
  if (v.wormPending && v.wormReach) {
    g.save();
    const pulse = 0.55 + 0.35 * Math.sin(v.time * 6);
    for (const [x, y] of v.wormReach) {
      const [x0, y0] = cam.worldToScreen(x, y);
      g.fillStyle = hexA(WORM_COLOR, 0.18 * pulse + 0.06); g.fillRect(x0 + 2, y0 + 2, s - 4, s - 4);
      g.strokeStyle = WORM_COLOR; g.globalAlpha = pulse; g.lineWidth = Math.max(1.5, s * 0.05);
      g.setLineDash([s * 0.16, s * 0.08]); g.strokeRect(x0 + 2, y0 + 2, s - 4, s - 4); g.setLineDash([]); g.globalAlpha = 1;
    }
    const p = v.wormPending;
    const [px0, py0] = cam.worldToScreen(p.x, p.y);
    g.strokeStyle = WORM_COLOR; g.lineWidth = Math.max(2, s * 0.06); g.strokeRect(px0 + 1, py0 + 1, s - 2, s - 2);
    if (s >= 20) {
      g.font = `700 ${Math.max(MIN_LABEL * (v.ui ?? 1), s * 0.14)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillStyle = WORM_COLOR;
      g.fillText(v.wormReach.length ? 'PICK THE EXIT' : 'NO ROOM AHEAD', px0 + s / 2, py0 - 3);
    }
    g.restore();
  }

  // ---- tokens (sprites)
  const tilePx = s * dpr;
  for (const b of vis) {
    const t = b.token;
    if (!t) continue;
    const [cx, cy] = w.tokenPos(b, t);
    let x = cx, y = cy;
    if (!Number.isNaN(t.px)) { x = t.px + (cx - t.px) * v.alpha; y = t.py + (cy - t.py) * v.alpha; }
    let [sx, sy] = cam.worldToScreen(x, y);
    const spr = sprites.get(t.v, tilePx, offZero && t.v === 0);
    const size = spr.width / dpr * (tilePx / Math.pow(1.08, Math.round(Math.log(tilePx) / Math.log(1.08))));
    if (!t.m) {
      // raw glitch numbers are unstable: a slight flicker and, now and then, a sideways glitch jump. Tool-made ones are steady.
      const f = flicker(b.id, v.time);
      g.globalAlpha = 0.72 + 0.28 * f;
      if (f < 0.12) sx += (f < 0.06 ? 1 : -1) * s * 0.06;
      g.drawImage(spr, sx - size / 2, sy - size / 2, size, size);
      g.globalAlpha = 1;
    } else g.drawImage(spr, sx - size / 2, sy - size / 2, size, size);
  }

  // ---- machine previews (always-on labels: "a + b = r", with a MAX flash)
  // Subtractor / Combine / Exponent always show their live equation (with A / B letters while empty), so the order is clear
  if (s >= 26) for (const b of vis) if (isMachine(b.type)) {
    const always = b.type === 'subtractor' || b.type === 'combine' || b.type === 'exponent';
    if (v.previews || always) drawPreview(g, cam, w, b, always);
  }

  // ---- zoomed far out: wells keep a readable badge (minimum on-screen size), drawn on top
  const ui = v.ui ?? 1;
  const minR = 9 * ui;
  if (s * 0.21 < minR) for (const b of vis) if (b.type === 'well') {
    const [cx, cy] = cam.worldToScreen(b.x + 0.5, b.y + 0.5);
    if (w.glitchHidden(b)) drawHiddenBadge(g, cx, cy, minR);
    else {
      // a white square behind the number: zoomed far out a glitch still reads as a (white) glitch, not a loose number
      g.save(); g.fillStyle = 'rgba(255,255,255,0.18)'; g.strokeStyle = GLITCH_WHITE; g.lineWidth = 1.5;
      g.beginPath(); g.roundRect(cx - minR * 1.35, cy - minR * 1.35, minR * 2.7, minR * 2.7, minR * 0.5); g.fill(); g.stroke(); g.restore();
      drawTokenShape(g, w.wellValue(b), cx, cy, minR, b.value === 0 && (offZero || !b.outs.length));
    }
  }

  // ---- what the open tip points at: pulsing rings (and an arrow to the nearest well when it's off screen)
  if (v.hl) drawHighlights(g, cam, w, v);

  // ---- the selected machine (left click): a cyan frame; R rotates it
  if (v.selected && w.buildings.has(v.selected)) {
    const b = v.selected;
    const [x0, y0] = cam.worldToScreen(b.x, b.y);
    g.save();
    g.strokeStyle = '#40f7ff';
    g.globalAlpha = 0.65 + 0.35 * Math.sin(v.time * 6);
    g.lineWidth = Math.max(2, s * 0.05);
    g.setLineDash([s * 0.18, s * 0.1]);
    g.strokeRect(x0 + 1, y0 + 1, s - 2, s - 2);
    g.setLineDash([]);
    if (s >= 22) {
      g.globalAlpha = 1;
      g.font = `700 ${Math.max(MIN_LABEL * ui, s * 0.14)}px ${FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.fillStyle = '#40f7ff';
      g.fillText('R ROTATE', x0 + s / 2, y0 + s + Math.max(MIN_LABEL * ui, s * 0.14) * 1.3);
    }
    g.restore();
  }

  // ---- hub refusal marker
  const rj = w.lastReject;
  if (rj && w.tick - rj.tick < 20) {
    const ex = rj.x + 0.5 + DX[rj.side] * 0.5, ey = rj.y + 0.5 + DY[rj.side] * 0.5;
    const [sx, sy] = cam.worldToScreen(ex, ey);
    g.save();
    g.strokeStyle = '#ff5c6c';
    g.lineWidth = Math.max(1.5, s * 0.04);
   
    const k = s * 0.12;
    g.beginPath(); g.moveTo(sx - k, sy - k); g.lineTo(sx + k, sy + k); g.moveTo(sx + k, sy - k); g.lineTo(sx - k, sy + k); g.stroke();
    g.restore();
  }

  // ---- v1.2: tap-to-route stream preview
  if (v.route) drawRoute(g, cam, v.route, v);
  // ---- v1.2.1: Delete-mode long-press: the whole stream glows red, stronger as the hold fills up
  if (v.hold && v.hold.tiles.length) {
    const p = Math.min(1, Math.max(0, v.hold.p));
    g.save();
    g.fillStyle = `rgba(255, 92, 108, ${0.25 + 0.45 * p})`;
    g.strokeStyle = '#ff5c6c'; g.lineWidth = Math.max(1, s * 0.06);
    for (const [x, y] of v.hold.tiles) {
      const [sx, sy] = cam.worldToScreen(x, y);
      g.fillRect(sx + 1, sy + 1, s - 2, s - 2);
      g.strokeRect(sx + 1, sy + 1, s - 2, s - 2);
    }
    g.restore();
  }
  // ---- ghost of the armed tool + hover brackets
  if (v.hover && !v.route) drawCursor(g, cam, w, v);
}

/** v1.2: the planned stream (touch): green while ✓ can build it, red (with the blocked square crossed) when it can't. */
function drawRoute(g: CanvasRenderingContext2D, cam: Camera, r: RoutePreview, v: ViewState) {
  const s = cam.scale;
  const ok = !r.ready || r.valid;
  const col = ok ? TRACE : '#ff5c6c';
  const pulse = 0.55 + 0.25 * Math.sin(v.time * 5);
  g.save();
  g.fillStyle = hexA(ok ? '#19e070' : '#ff5c6c', 0.16 * pulse + 0.06);
  for (const [x, y] of r.cells) { const [x0, y0] = cam.worldToScreen(x, y); g.fillRect(x0 + 2, y0 + 2, s - 4, s - 4); }
  if (r.cells.length > 1) {
    g.strokeStyle = col; g.globalAlpha = 0.9; g.lineWidth = Math.max(2, s * 0.08); g.lineJoin = 'round'; g.lineCap = 'round';
    g.setLineDash([s * 0.18, s * 0.1]); g.lineDashOffset = -v.time * s * 0.6;
    g.beginPath();
    r.cells.forEach(([x, y], i) => { const [px, py] = cam.worldToScreen(x + 0.5, y + 0.5); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.stroke(); g.setLineDash([]);
  }
  g.globalAlpha = 1; g.lineWidth = Math.max(2, s * 0.06); g.strokeStyle = col;
  r.waypoints.forEach(([x, y], i) => {
    const [cx, cy] = cam.worldToScreen(x + 0.5, y + 0.5);
    const end = i === 0 || i === r.waypoints.length - 1;
    g.beginPath();
    if (end) g.arc(cx, cy, s * 0.3, 0, Math.PI * 2);
    else { const k = s * 0.22; g.moveTo(cx, cy - k); g.lineTo(cx + k, cy); g.lineTo(cx, cy + k); g.lineTo(cx - k, cy); g.closePath(); }
    g.stroke();
  });
  if (r.ready && !r.valid && r.bad >= 0 && r.cells[r.bad]) {
    const [x, y] = r.cells[r.bad];
    const [cx, cy] = cam.worldToScreen(x + 0.5, y + 0.5);
    const k = s * 0.28;
    g.strokeStyle = '#ff5c6c'; g.lineWidth = Math.max(2.5, s * 0.08);
    g.beginPath(); g.moveTo(cx - k, cy - k); g.lineTo(cx + k, cy + k); g.moveTo(cx + k, cy - k); g.lineTo(cx - k, cy + k); g.stroke();
  }
  g.restore();
}

// =================================================================== grid
function drawGrid(g: CanvasRenderingContext2D, cam: Camera) {
  const s = cam.scale;
  const [x0, y0] = cam.screenToWorld(0, 0);
  const [x1, y1] = cam.screenToWorld(cam.width, cam.height);
  const fx0 = Math.max(-FLOOR_HALF, Math.floor(x0)), fx1 = Math.min(FLOOR_HALF, Math.ceil(x1));
  const fy0 = Math.max(-FLOOR_HALF, Math.floor(y0)), fy1 = Math.min(FLOOR_HALF, Math.ceil(y1));
  const [ax, ay] = cam.worldToScreen(fx0, fy0);
  const [bx, by] = cam.worldToScreen(fx1, fy1);
  // board substrate: a whisper darker than the page so the rain reads behind it
  g.fillStyle = 'rgba(0,5,2,0.55)';
  g.fillRect(ax, ay, bx - ax, by - ay);
  g.lineWidth = 1;
  const pass = (step: number, color: string) => {
    g.strokeStyle = color;
    g.beginPath();
    for (let x = Math.ceil(fx0 / step) * step; x <= fx1; x += step) { const sx = Math.round(cam.worldToScreen(x, 0)[0]) + 0.5; g.moveTo(sx, ay); g.lineTo(sx, by); }
    for (let y = Math.ceil(fy0 / step) * step; y <= fy1; y += step) { const sy = Math.round(cam.worldToScreen(0, y)[1]) + 0.5; g.moveTo(ax, sy); g.lineTo(bx, sy); }
    g.stroke();
  };
  if (s >= 24) pass(1, 'rgba(0,255,102,0.045)');
  pass(4, 'rgba(0,255,102,0.085)');
  // floor edge
  g.strokeStyle = 'rgba(0,255,102,0.3)';
  g.strokeRect(ax + 0.5, ay + 0.5, bx - ax, by - ay);
}

/** Is the CPU still off (Stage 1 before L1)? Then 0s are the grey "off" 0. Set at the start of each render. */
let offZero = false;

/** Cheap per-thing flicker 0..1, changing ~12 times a second (hash of id and time step; no allocations). */
function flicker(id: number, time: number): number {
  let h = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(Math.floor(time * 12) + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** A hidden glitch (Stage 1 before the CPU is on): a grey "?" badge. */
function drawHiddenBadge(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.save();
  g.beginPath(); g.roundRect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8, r * 0.32);
  g.fillStyle = 'rgba(2,8,5,0.92)'; g.fill();
  g.strokeStyle = OFF_ZERO_COLOR; g.globalAlpha = 0.6; g.lineWidth = Math.max(1, r * 0.13); g.setLineDash([r * 0.3, r * 0.2]); g.stroke();
  g.setLineDash([]); g.globalAlpha = 0.85;
  g.font = `700 ${r * 1.1}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = OFF_ZERO_COLOR;
  g.fillText('?', cx, cy + r * 0.08);
  g.restore();
}

// =================================================================== traces
function traceColor(b: Building): string {
  if (b.token) b.tint = b.token.v === 0 && offZero ? OFF_ZERO_COLOR : colorFor(b.token.v); // cosmetic memory of the last number's color
  return b.tint ?? TRACE;
}

function drawTraces(g: CanvasRenderingContext2D, cam: Camera, w: World, vis: Building[], _v: ViewState) {
  const s = cam.scale;
  const groups = new Map<string, Path2D>();
  const pads: [number, number, number, boolean, string][] = []; // x, y, radius(tiles), filled, color
  const bad: [number, number][] = []; // trace ends that point into a chip side that won't take numbers
  const C = 0.2; // chamfer size: corners become a 45° segment, like a real PCB trace

  for (const b of vis) {
    if (b.type !== 'belt') continue;
    const col = traceColor(b);
    let p = groups.get(col);
    if (!p) { p = new Path2D(); groups.set(col, p); }
    const cx = b.x + 0.5, cy = b.y + 0.5;
    const ein = b.inDir, eout = b.dir;
    const [ex, ey] = cam.worldToScreen(cx + DX[ein] * 0.5, cy + DY[ein] * 0.5);
    const [ox, oy] = cam.worldToScreen(cx + DX[eout] * 0.5, cy + DY[eout] * 0.5);
    p.moveTo(ex, ey);
    if (ein === opposite(eout)) {
      p.lineTo(ox, oy);
    } else {
      const [ax, ay] = cam.worldToScreen(cx + DX[ein] * C, cy + DY[ein] * C);
      const [bx, by] = cam.worldToScreen(cx + DX[eout] * C, cy + DY[eout] * C);
      p.lineTo(ax, ay); p.lineTo(bx, by); p.lineTo(ox, oy);
      pads.push([cx + (DX[ein] + DX[eout]) * C * 0.5, cy + (DY[ein] + DY[eout]) * C * 0.5, 0.055, true, col]);
    }
    // loose ends get a ring pad; joints with machines / hub pins get a solid solder pad
    const fx = b.x + DX[ein], fy = b.y + DY[ein];
    const feeder = w.get(fx, fy);
    const fed = !!feeder && feeder.type !== 'hub' && w.outputSides(feeder).includes(opposite(ein));
    if (!fed) pads.push([cx + DX[ein] * 0.36, cy + DY[ein] * 0.36, 0.085, false, col]);
    else if (feeder.type !== 'belt') pads.push([cx + DX[ein] * 0.5, cy + DY[ein] * 0.5, 0.09, true, col]);
    const nx = b.x + DX[eout], ny = b.y + DY[eout];
    const nb = w.get(nx, ny);
    const ok = w.acceptsFrom(nb, nx, ny, opposite(eout));
    if (!ok && nb && nb.type !== 'hub') bad.push([cx + DX[eout] * 0.4, cy + DY[eout] * 0.4]); // points into a chip side that doesn't take numbers (e.g. after a rotate)
    if (!ok) pads.push([cx + DX[eout] * 0.36, cy + DY[eout] * 0.36, 0.085, false, col]);
    else if (nb!.type !== 'belt') pads.push([cx + DX[eout] * 0.5, cy + DY[eout] * 0.5, 0.09, true, col]);
  }

  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [col, p] of groups) {
    // copper body, bright core
    g.strokeStyle = hexA(col, 0.09); g.lineWidth = s * 0.3; g.stroke(p);
    g.strokeStyle = hexA(col, 0.28); g.lineWidth = s * 0.13; g.stroke(p);
    g.strokeStyle = hexA(col, 0.95); g.lineWidth = Math.max(1, s * 0.04); g.stroke(p);
  }
  // direction chevrons: static, so you can read the flow even while paused
  if (s >= 16) {
    g.lineWidth = Math.max(1.2, s * 0.045);
    for (const b of vis) {
      if (b.type !== 'belt') continue;
      const col = b.tint ?? TRACE;
      const d = b.dir, l = leftOf(d);
      const mx = b.x + 0.5 + DX[d] * 0.3, my = b.y + 0.5 + DY[d] * 0.3;
      const k = 0.1;
      const [ax, ay] = cam.worldToScreen(mx - DX[d] * k + DX[l] * k, my - DY[d] * k + DY[l] * k);
      const [tx, ty] = cam.worldToScreen(mx, my);
      const [bx2, by2] = cam.worldToScreen(mx - DX[d] * k - DX[l] * k, my - DY[d] * k - DY[l] * k);
      g.strokeStyle = hexA(col, 1);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(tx, ty); g.lineTo(bx2, by2); g.stroke();
    }
  }
  // flowing dashes show direction of travel while running
  if (s >= 22) {
    g.setLineDash([s * 0.08, s * 0.42]);
    g.lineDashOffset = -(w.tick / TICK_HZ) * s * 1.2; // follows the sim clock: freezes while paused
    g.lineWidth = Math.max(1, s * 0.035);
    g.strokeStyle = 'rgba(230,255,240,0.55)';
    for (const p of groups.values()) g.stroke(p);
    g.setLineDash([]);
  }
  for (const [x, y, r, filled, col] of pads) {
    const [sx, sy] = cam.worldToScreen(x, y);
    g.beginPath();
    g.arc(sx, sy, r * s, 0, Math.PI * 2);
    if (filled) { g.fillStyle = hexA(col, 0.9); g.fill(); }
    else { g.fillStyle = '#010603'; g.fill(); g.strokeStyle = hexA(col, 0.9); g.lineWidth = Math.max(1, s * 0.03); g.stroke(); }
  }
  // mismatched ends: a blinking red X so the player knows to redraw that trace
  if (bad.length) {
    const blink = 0.55 + 0.45 * Math.sin(w.tick / 6 + performance.now() / 160);
    g.strokeStyle = '#ff5c6c'; g.globalAlpha = blink; g.lineWidth = Math.max(1.5, s * 0.05);
   
    const k = Math.max(3, s * 0.1);
    g.beginPath();
    for (const [x, y] of bad) { const [sx, sy] = cam.worldToScreen(x, y); g.moveTo(sx - k, sy - k); g.lineTo(sx + k, sy + k); g.moveTo(sx + k, sy - k); g.lineTo(sx - k, sy + k); }
    g.stroke();
    g.globalAlpha = 1;
  }
  g.restore();
}

// =================================================================== components
const TYPE_COLOR: Record<string, string> = {
  well: '#00ff66', adder: '#5dffa0', multiplier: '#62e6ff', subtractor: '#ffd84a', factorial: '#ff9f5a', combine: '#b9a7ff',
  exponent: '#c58bff', negate: '#ff5c8a', root: '#a6ff4d', mirror: '#4dd2ff', incdec: '#ffe066',
  repeater: '#fff27a', splitter: '#9dffc9', wormin: WORM_COLOR, wormout: WORM_COLOR,
};

/** The fields drawComponent reads (a ghost for the cursor fills these in too). */
export type Drawable = Pick<Building, 'type' | 'x' | 'y' | 'dir' | 'a' | 'b' | 'c' | 'out' | 'timer' | 'value' | 'flash' | 'outs' | 'mode' | 'blocked'>;

/** Draw one 1x1 component. `ghost` = alpha for previews. Works for real and ghost buildings. */
export function drawComponent(g: CanvasRenderingContext2D, cam: Camera, w: World, b: Drawable, v: ViewState, ghost: number, bad = false) {
  const s = cam.scale;
  const [cx, cy] = cam.worldToScreen(b.x + 0.5, b.y + 0.5);
  const col = bad ? '#ff5c6c' : TYPE_COLOR[b.type] ?? GREEN;
  const f = b.dir;
  const fx = DX[f], fy = DY[f];
  const recent = (t: number) => (w.tick - t) / TICK_HZ;
  g.save();
  g.globalAlpha = ghost;
  g.lineWidth = Math.max(1, s * 0.03);
  const half = s * 0.36;

  // leads (pins) from the body to the tile edge
  const lead = (d: Dir, color: string, wide = 0.14) => {
    const px = cx + DX[d] * half, py = cy + DY[d] * half;
    const qx = cx + DX[d] * s * 0.5, qy = cy + DY[d] * s * 0.5;
    g.strokeStyle = color;
    g.lineWidth = s * wide;
    g.globalAlpha = ghost * 0.35;
    g.beginPath(); g.moveTo(px, py); g.lineTo(qx, qy); g.stroke();
    g.lineWidth = Math.max(1, s * 0.035);
    g.globalAlpha = ghost;
    g.beginPath(); g.moveTo(px, py); g.lineTo(qx, qy); g.stroke();
  };
  const arrowOut = (d: Dir, color: string) => {
    const tx = cx + DX[d] * s * 0.47, ty = cy + DY[d] * s * 0.47;
    const k = s * 0.09;
    const lx = DX[leftOf(d)], ly = DY[leftOf(d)];
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(tx - DX[d] * k * 1.4 + lx * k, ty - DY[d] * k * 1.4 + ly * k);
    g.lineTo(tx - DX[d] * k * 1.4 - lx * k, ty - DY[d] * k * 1.4 - ly * k);
    g.closePath(); g.fill();
  };
  const body = (r = 0.1, edgeA = 0.6) => {
    g.beginPath();
    g.roundRect(cx - half, cy - half, half * 2, half * 2, s * r);
    g.fillStyle = CHIP_FILL; g.fill();
    g.strokeStyle = hexA(col, edgeA); g.lineWidth = Math.max(1, s * 0.035); g.stroke();
  };
  const text = (t: string, x: number, y: number, size: number, color: string, weight = 700) => {
    g.font = `${weight} ${size}px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(t, x, y);
  };

  switch (b.type) {
    case 'well': {
      // GLITCH (v0.7 name). Four tappable sides. Active outputs: bright lead + arrow. A trace on a side that is not
      // active (this stage allows fewer): red stub. Free sides: faint stubs. Glitches flicker: raw, unstable data.
      const hidden = ghost === 1 && w.glitchHidden(b as Building);
      const wv = b.value;
      const off = wv === 0 && (offZero || !b.outs.length);
      const vcol = hidden || off ? OFF_ZERO_COLOR : colorFor(wv);
      // v0.8: the glitch tile itself is white so it stands out from the (colored) streams; hidden "?" ones stay grey
      const gcol = hidden ? OFF_ZERO_COLOR : GLITCH_WHITE;
      const f = flicker((b as Partial<Building>).id ?? 0, v.time);
      const jx = f < 0.1 ? (f < 0.05 ? 1 : -1) * s * 0.04 : 0;
      for (const d of [0, 1, 2, 3] as Dir[]) {
        if (b.outs.includes(d)) { lead(d, vcol); continue; }
        const conn = ghost === 1 && w.wellSideConnected(b as Building, d);
        g.globalAlpha = ghost * (conn ? 0.9 : 0.35);
        g.strokeStyle = conn ? '#ff5c6c' : hexA(gcol, 0.6);
        g.lineWidth = Math.max(1, s * 0.03);
        g.beginPath(); g.moveTo(cx + DX[d] * half, cy + DY[d] * half); g.lineTo(cx + DX[d] * s * 0.46, cy + DY[d] * s * 0.46); g.stroke();
        if (conn) {
          const mx = cx + DX[d] * s * 0.44, my = cy + DY[d] * s * 0.44, k = s * 0.06;
          g.beginPath(); g.moveTo(mx - k, my - k); g.lineTo(mx + k, my + k); g.moveTo(mx + k, my - k); g.lineTo(mx - k, my + k); g.stroke();
        }
        g.globalAlpha = ghost;
      }
      // glitch echo: a faint magenta / cyan offset copy of the frame that jumps about
      if (ghost === 1 && !hidden) {
        const e = s * 0.05 * (0.4 + f);
        g.lineWidth = Math.max(1, s * 0.025);
        g.globalAlpha = 0.28 + 0.2 * f;
        g.strokeStyle = '#ff3df2'; g.beginPath(); g.roundRect(cx - half + e, cy - half - e * 0.5, half * 2, half * 2, s * 0.18); g.stroke();
        g.strokeStyle = '#3df9ff'; g.beginPath(); g.roundRect(cx - half - e, cy - half + e * 0.5, half * 2, half * 2, s * 0.18); g.stroke();
        g.globalAlpha = ghost;
      }
      g.beginPath();
      g.roundRect(cx - half + jx, cy - half, half * 2, half * 2, s * 0.18);
      g.fillStyle = CHIP_FILL; g.fill();
      if (!hidden) { g.fillStyle = `rgba(255,255,255,${0.1 + 0.06 * f})`; g.fill(); }
      g.strokeStyle = hexA(gcol, hidden ? 0.5 : 0.75 + 0.25 * f); g.lineWidth = Math.max(1.5, s * (hidden ? 0.04 : 0.055));
      if (hidden) g.setLineDash([s * 0.08, s * 0.06]);
      g.stroke();
      g.setLineDash([]);
      if (hidden) drawHiddenBadge(g, cx, cy - s * 0.03, s * 0.21);
      else {
        g.globalAlpha = ghost * (0.8 + 0.2 * f);
        drawTokenShape(g, wv, cx + jx, cy - s * 0.03, s * 0.21, off);
        g.globalAlpha = ghost;
      }
      if (s >= 34) text(hidden ? '?' : `${b.outs.length}/${w.wellOutputs} SIDES`, cx, cy + s * 0.27, s * 0.075, hexA(gcol, 0.8));
      const since = recent(b.flash);
      if (since < 0.25) { g.globalAlpha = ghost * (1 - since / 0.25); g.strokeStyle = gcol; g.lineWidth = s * 0.04; g.beginPath(); g.roundRect(cx - half, cy - half, half * 2, half * 2, s * 0.18); g.stroke(); g.globalAlpha = ghost; }
      for (const d of b.outs) arrowOut(d, vcol);
      break;
    }
    case 'adder': case 'multiplier': case 'subtractor': case 'combine': case 'exponent': {
      const A = leftOf(f), B = rightOf(f), bk = opposite(f);
      const three = b.type === 'adder';
      const mode = w.modeOf(b);
      const ordered = b.type !== 'adder' && b.type !== 'multiplier'; // the order matters: show which pin is A and which is B
      lead(A, ordered ? PIN_A : col); lead(B, ordered ? PIN_B : col); lead(f, col);
      if (three) lead(bk, col, 0.1);
      body(0.08, 0.8);
      g.fillStyle = hexA(col, 0.6);
      g.beginPath(); g.arc(cx - half + s * 0.09, cy - half + s * 0.09, s * 0.025, 0, 7); g.fill();
      const sym = b.type === 'adder' ? '+' : b.type === 'multiplier' ? '×' : b.type === 'subtractor' ? '−' : b.type === 'exponent' ? '^' : '‖';
      text(sym, cx, cy + s * 0.02, s * 0.42, b.blocked ? '#ff5c6c' : col);
      // mode tag under the symbol: the working order (A−B / B−A, A‖B / B‖A, A^B / B^A)
      if (s >= 26 && ordered) {
        const tag = b.type === 'subtractor' ? (mode ? 'B−A' : 'A−B') : b.type === 'combine' ? (mode ? 'B‖A' : 'A‖B') : (mode ? 'B^A' : 'A^B');
        text(tag, cx, cy + s * 0.25, s * 0.085, hexA(mode ? '#ffad2e' : col, 0.9));
      }
      const pinLabel = (d: Dir, label: string, val: number | null, pc: string) => {
        const lx = cx + DX[d] * s * 0.24, ly = cy + DY[d] * s * 0.24;
        if (val !== null) text(fmt(val), lx, ly, s * 0.15, colorFor(val));
        else if (s >= 30) text(label, lx, ly, s * 0.12, hexA(pc, 0.8));
        // the pin letter also sits on the lead at the chip edge, in the pin color, so it stays visible with a number held
        if (ordered && s >= 30 && val !== null) text(label, cx + DX[d] * s * 0.43 + DX[f] * s * 0.12, cy + DY[d] * s * 0.43 + DY[f] * s * 0.12, s * 0.09, pc);
      };
      pinLabel(A, 'A', b.a, ordered ? PIN_A : col);
      pinLabel(B, 'B', b.b, ordered ? PIN_B : col);
      if (three) pinLabel(bk, 'C', b.c, col);
      if (b.out !== null) text(fmt(b.out), cx + fx * s * 0.24, cy + fy * s * 0.24, s * 0.15, colorFor(b.out));
      if (b.blocked) {
        // no answer for what it holds (v1.1: an Exponent with a negative power): red frame + label, it waits until an input changes
        g.strokeStyle = '#ff5c6c'; g.lineWidth = Math.max(1, s * 0.04);
        g.setLineDash([s * 0.06, s * 0.05]);
        g.beginPath(); g.roundRect(cx - half, cy - half, half * 2, half * 2, s * 0.08); g.stroke();
        g.setLineDash([]);
        if (s >= 22) text(mode ? 'A<0' : 'B<0', cx + DX[bk] * s * 0.62, cy + DY[bk] * s * 0.62, Math.max(9, s * 0.14), '#ff5c6c');
      } else if (b.a !== null && b.b !== null && b.out === null) {
        const k = Math.min(1, b.timer / w.craftTime);
        const bx = cx + DX[bk] * s * 0.28, by = cy + DY[bk] * s * 0.28;
        const lx = DX[leftOf(f)], ly = DY[leftOf(f)];
        g.strokeStyle = col; g.lineWidth = Math.max(1, s * 0.04);
        g.beginPath(); g.moveTo(bx - lx * s * 0.22, by - ly * s * 0.22); g.lineTo(bx - lx * s * 0.22 + lx * s * 0.44 * k, by - ly * s * 0.22 + ly * s * 0.44 * k); g.stroke();
      }
      arrowOut(f, col);
      break;
    }
    case 'factorial': case 'negate': case 'root': case 'mirror': case 'incdec': {
      const bk = opposite(f);
      lead(bk, col); lead(f, col);
      g.beginPath();
      g.roundRect(cx - s * 0.32, cy - s * 0.32, s * 0.64, s * 0.64, s * 0.2);
      g.fillStyle = CHIP_FILL; g.fill();
      g.strokeStyle = hexA(col, 0.8); g.lineWidth = Math.max(1, s * 0.035); g.stroke();
      const mode = w.modeOf(b);
      const label = b.type === 'factorial' ? 'n!' : b.type === 'negate' ? '−x' : b.type === 'root' ? '√' : b.type === 'mirror' ? '↔' : mode ? '−1' : '+1';
      text(label, cx, cy + s * 0.01, s * (b.type === 'root' || b.type === 'mirror' ? 0.34 : 0.27), col);
      if (b.a !== null) text(fmt(b.a), cx + DX[bk] * s * 0.22, cy + DY[bk] * s * 0.22, s * 0.13, colorFor(b.a));
      if (b.out !== null) text(fmt(b.out), cx + fx * s * 0.22, cy + fy * s * 0.22, s * 0.13, colorFor(b.out));
      if (b.blocked) {
        // v1.1: a Factorial holding a negative number has no answer: red frame + label, it waits
        g.strokeStyle = '#ff5c6c'; g.lineWidth = Math.max(1, s * 0.04);
        g.setLineDash([s * 0.06, s * 0.05]);
        g.beginPath(); g.roundRect(cx - s * 0.32, cy - s * 0.32, s * 0.64, s * 0.64, s * 0.2); g.stroke();
        g.setLineDash([]);
        if (s >= 22) text('n<0', cx + DX[bk] * s * 0.62, cy + DY[bk] * s * 0.62, Math.max(9, s * 0.14), '#ff5c6c');
      }
      arrowOut(f, col);
      break;
    }
    case 'repeater': {
      // a lightning bolt: every number in comes out twice
      const bk = opposite(f);
      lead(bk, col); lead(f, col, 0.18);
      g.beginPath();
      g.roundRect(cx - s * 0.32, cy - s * 0.32, s * 0.64, s * 0.64, s * 0.12);
      g.fillStyle = CHIP_FILL; g.fill();
      g.strokeStyle = hexA(col, 0.85); g.lineWidth = Math.max(1, s * 0.035); g.stroke();
      const k = s * 0.26;
      g.beginPath();
      g.moveTo(cx + k * 0.25, cy - k); g.lineTo(cx - k * 0.45, cy + k * 0.12); g.lineTo(cx - k * 0.02, cy + k * 0.12);
      g.lineTo(cx - k * 0.25, cy + k); g.lineTo(cx + k * 0.45, cy - k * 0.12); g.lineTo(cx + k * 0.02, cy - k * 0.12);
      g.closePath();
      g.fillStyle = col; g.fill();
      if (s >= 30) text('×2', cx + s * 0.2, cy + s * 0.22, s * 0.1, hexA(col, 0.85));
      if (b.out !== null) text(fmt(b.out), cx + fx * s * 0.22, cy + fy * s * 0.22, s * 0.12, colorFor(b.out));
      arrowOut(f, col);
      break;
    }
    case 'splitter': {
      const back = opposite(f), L = leftOf(f), R = rightOf(f);
      lead(back, col); lead(L, col); lead(R, col); lead(f, col); // 2 or 3 outputs, built in (v0.5)
      g.beginPath();
      g.roundRect(cx - s * 0.3, cy - s * 0.3, s * 0.6, s * 0.6, s * 0.08);
      g.fillStyle = CHIP_FILL; g.fill();
      g.strokeStyle = hexA(col, 0.75); g.lineWidth = Math.max(1, s * 0.03); g.stroke();
      g.strokeStyle = col; g.lineWidth = Math.max(1, s * 0.04);
      g.beginPath();
      const P = (d: Dir, k: number): [number, number] => [cx + DX[d] * s * k, cy + DY[d] * s * k];
      g.moveTo(...P(back, 0.2)); g.lineTo(cx, cy); g.lineTo(...P(L, 0.2));
      g.moveTo(cx, cy); g.lineTo(...P(R, 0.2));
      g.moveTo(cx, cy); g.lineTo(...P(f, 0.2));
      g.stroke();
      arrowOut(L, col); arrowOut(R, col); arrowOut(f, col);
      break;
    }
    case 'wormin': case 'wormout': {
      // v0.9 WORMHOLE: a swirling portal. Entrance: lead in at the back (numbers dive in). Exit: lead + arrow out of the front.
      const entry = b.type === 'wormin';
      if (entry) lead(opposite(f), col); else lead(f, col);
      const linked = ghost === 1 && (entry ? !!w.wormExitOf(b) : !!w.wormEntranceOf(b));
      const r = s * 0.3;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(20,0,34,0.92)'; g.fill();
      g.strokeStyle = hexA(col, linked || ghost < 1 ? 0.95 : 0.45); g.lineWidth = Math.max(1, s * 0.04); g.stroke();
      // three spiral arms turning (entrance turns inward, exit outward)
      const spin = v.time * (entry ? 2.4 : -2.4);
      g.lineWidth = Math.max(1, s * 0.03);
      for (let k = 0; k < 3; k++) {
        const a0 = spin + (k * Math.PI * 2) / 3;
        g.strokeStyle = hexA(k === 0 ? '#ffffff' : col, 0.8);
        g.beginPath();
        for (let i = 0; i <= 10; i++) {
          const t = i / 10, rr = r * (0.15 + 0.75 * t), aa = a0 + t * 2.2;
          const x = cx + Math.cos(aa) * rr, y = cy + Math.sin(aa) * rr;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      }
      if (s >= 26) text(entry ? 'IN' : 'OUT', cx, cy + r + s * 0.08, s * 0.1, hexA(col, 0.9));
      if (!entry) arrowOut(f, col);
      else {
        // a chevron on the far side shows which way it sends
        const tx = cx + DX[f] * s * 0.42, ty = cy + DY[f] * s * 0.42, k = s * 0.07, l = leftOf(f);
        g.strokeStyle = hexA(col, 0.8); g.beginPath();
        g.moveTo(tx - DX[f] * k + DX[l] * k, ty - DY[f] * k + DY[l] * k); g.lineTo(tx, ty); g.lineTo(tx - DX[f] * k - DX[l] * k, ty - DY[f] * k - DY[l] * k); g.stroke();
      }
      if (ghost === 1 && w.tick - b.flash < 6) { g.globalAlpha = 1 - (w.tick - b.flash) / 6; g.fillStyle = hexA('#ffffff', 0.5); g.beginPath(); g.arc(cx, cy, r * 0.8, 0, 7); g.fill(); }
      break;
    }
  }
  g.restore();
}

// =================================================================== previews
/** Pin colors for the two inputs of a two-input machine: A (the chip's left pin) and B (its right pin). */
export const PIN_A = '#40f7ff';
export const PIN_B = '#ff9ff3';

/**
 * The live equation of a machine as colored text parts, written in the order the machine works
 * (a Subtractor flipped with T reads "B − A"). Numbers it holds show in their size color; an empty input shows its
 * pin letter (A / B / C) in the pin color, so you can always see which pin is which.
 */
export function equationParts(type: Building['type'], mode: number, a: number | null, b: number | null, c: number | null, cap: number, three = false): { parts: [string, string][]; full: boolean; pv: ReturnType<typeof World.compute> } {
  const OP = '#9dffc9';
  const parts: [string, string][] = [];
  const num = (n: number | null, letter: string, col: string): [string, string] => (n === null ? [letter, col] : [fmt(n), colorFor(n)]);
  const flip = (type === 'subtractor' || type === 'combine' || type === 'exponent') && mode === 1;
  const first = flip ? num(b, 'B', PIN_B) : num(a, 'A', PIN_A);
  const second = flip ? num(a, 'A', PIN_A) : num(b, 'B', PIN_B);
  const x = num(a, 'x', OP);
  let full: boolean;
  switch (type) {
    case 'factorial': parts.push(x, ['!', OP]); full = a !== null; break;
    case 'negate': parts.push(['−(', OP], x, [')', OP]); full = a !== null; break;
    case 'root': parts.push(['√(', OP], x, [')', OP]); full = a !== null; break;
    case 'mirror': parts.push(['↔(', OP], x, [')', OP]); full = a !== null; break;
    case 'incdec': parts.push(x, [mode === 1 ? ' − 1' : ' + 1', OP]); full = a !== null; break;
    case 'repeater': parts.push(x, [' ×2 ⚡', '#fff27a']); full = false; break;
    default:
      parts.push(first, [` ${type === 'adder' ? '+' : type === 'multiplier' ? '×' : type === 'subtractor' ? '−' : type === 'exponent' ? '^' : '‖'} `, OP], second);
      if (three) parts.push([' + ', OP], num(c, 'C', OP));
      full = a !== null && b !== null && (!three || c !== null);
  }
  const pv = full ? World.compute(type, mode, a!, b, three ? c : null, cap) : null;
  if (pv) parts.push([pv.clamped || type === 'combine' ? ' → ' : ' = ', pv.clamped ? '#ffad2e' : OP], [fmt(pv.r), colorFor(pv.r)]);
  else if (full && type === 'exponent') parts.push(['  POWER < 0: WAITS', '#ff5c6c']);
  else if (full && type === 'factorial') parts.push(['  n < 0: WAITS', '#ff5c6c']);
  return { parts, full, pv };
}

function drawPreview(g: CanvasRenderingContext2D, cam: Camera, w: World, b: Building, template = false) {
  const s = cam.scale;
  const one = ONE_IN.has(b.type);
  const mode = w.modeOf(b);
  const age = b.last ? (w.tick - b.last.tick) / TICK_HZ : 99;
  let a = b.a, bb = b.b, c = b.c;
  let showLast = false;
  const empty = one ? a === null : a === null && bb === null;
  if (b.type !== 'repeater' && (one ? a === null : a === null || bb === null) && b.last && age < 1.5) {
    // the machine just finished: show the numbers it used (stored in working order, so un-flip them for the pins)
    const flip = (b.type === 'subtractor' || b.type === 'combine') && mode === 1;
    a = flip ? b.last.b : b.last.a; bb = flip ? b.last.a : b.last.b; c = b.last.c; showLast = true;
  }
  if (b.type === 'repeater' && b.out !== null) a = b.out;
  if (empty && !showLast && !template && !(b.type === 'repeater' && b.out !== null)) return;
  let three = b.type === 'adder' && (c !== null || w.needsC(b));
  if (b.type === 'adder' && !showLast) {
    // the Adder: show only the inputs in use (any 2 or 3)
    const A = leftOf(b.dir), B = rightOf(b.dir);
    const vals = w.adderSlots(b).map((d) => (d === A ? b.a : d === B ? b.b : b.c));
    if (vals.length >= 2) { [a, bb, c] = [vals[0], vals[1], vals[2] ?? null]; three = vals.length === 3; }
  }
  const wrapFlash = !!(b.last && Math.abs(b.last.raw) > w.cap && age < 1.4);
  const { parts } = equationParts(b.type, mode, a, bb, c, w.cap, three);
  const label = parts.map((p) => p[0]).join('');
  const [cx, cy] = cam.worldToScreen(b.x + 0.5, b.y + 0.5);
  const fs = Math.max(10, s * 0.2);
  g.save();
  g.font = `700 ${fs}px ${FONT}`;
  const tw = g.measureText(label).width + fs * 0.9 + (wrapFlash ? fs * 3 : 0);
  const bx = cx - tw / 2, by = cy - s * 0.5 - fs * 1.55;
  g.globalAlpha = showLast ? 0.75 : 1;
  g.beginPath(); g.roundRect(bx, by, tw, fs * 1.4, fs * 0.35);
  g.fillStyle = 'rgba(0,0,0,0.85)'; g.fill();
  const edge = wrapFlash ? '#ffad2e' : 'rgba(0,255,102,0.5)';
  g.strokeStyle = edge; g.lineWidth = 1; g.stroke();
  g.textAlign = 'left'; g.textBaseline = 'middle';
  let x = bx + fs * 0.45;
  const y = by + fs * 0.72;
  if (wrapFlash) {
    const blink = Math.floor(age * 6) % 2 === 0;
    g.fillStyle = blink ? '#ffad2e' : '#ffd84a';
    g.fillText('MAX', x, y);
    x += fs * 3;
  }
  for (const [t, c] of parts) { g.fillStyle = c; g.fillText(t, x, y); x += g.measureText(t).width; }
  g.restore();
  // MAX ring pulse on the chip
  if (wrapFlash) {
    g.save();
    const k = Math.min(1, age / 0.6);
    g.globalAlpha = 1 - k;
    g.strokeStyle = '#ffad2e'; g.lineWidth = Math.max(1.5, s * 0.05);
    g.beginPath(); g.arc(cx, cy, s * (0.45 + k * 0.4), 0, 7); g.stroke();
    g.restore();
  }
}

// =================================================================== CPU hub
export const TIER_SHORT: Record<string, string> = {
  multiplier: 'MULT', root: 'SUM', mirror: 'MIRROR', splitter: 'SPLIT', wormhole: 'WORM', incdec: '±1',
  subtractor: 'SUB', repeater: 'REP', negate: 'NEG', factorial: 'n!', combine: 'COMB', exponent: 'A^B',
};
export const STATE_COLOR = { live: '#00ff66', build: '#ffad2e', broken: '#ff5c6c', locked: '#2f4a3a' } as const;
const CYAN = '#40f7ff';

export { tierLabel };

function drawHub(g: CanvasRenderingContext2D, cam: Camera, w: World, h: Building, v: ViewState) {
  const s = cam.scale;
  const ui = v.ui ?? 1;
  const minTok = 7 * ui; // goal numbers on the pins never shrink below this radius (px)
  const n = h.size;
  const [x0, y0] = cam.worldToScreen(h.x, h.y);
  const size = s * n;
  const inset = s * 0.2;
  const flashAge = (w.tick - h.flash) / TICK_HZ;
  const pulse = flashAge < 0.35 ? 1 - flashAge / 0.35 : 0;
  const blink = 0.55 + 0.45 * Math.sin(v.time * 5);
  g.save();
  // ---- goal pins (one per level) on the edges
  const pinRect = (cx: number, cy: number, side: Dir, wide: number, col: string, alpha: number) => {
    const [px, py] = cam.worldToScreen(cx + DX[side] * 0.5, cy + DY[side] * 0.5);
    const along = side === 0 || side === 2;
    const pw = wide * s, pl = 0.24 * s;
    g.fillStyle = hexA(col, alpha);
    const rx = along ? px - pw / 2 : px - (side === 1 ? pl : 0);
    const ry = along ? py - (side === 2 ? pl : 0) : py - pw / 2;
    g.fillRect(rx, ry, along ? pw : pl, along ? pl : pw);
  };
  for (const p of w.pins) {
    const st = w.levelState(p.index);
    const col = STATE_COLOR[st];
    pinRect(p.x + 0.5, p.y + 0.5, p.side, 0.32, col, st === 'build' ? blink : st === 'locked' ? 0.7 : 0.95);
  }
  // ---- corner upgrade ports (L-shaped: they take numbers from both outward sides; hidden in Survival Mode)
  const corners: [number, number, Dir, Dir][] = [[0, 0, 0, 3], [n - 1, 0, 0, 1], [n - 1, n - 1, 2, 1], [0, n - 1, 2, 3]];
  if (w.mode !== 'survival') corners.forEach(([lx, ly, s1, s2], track) => {
    const open = !!w.upgradeGoal(track);
    for (const sd of [s1, s2]) pinRect(h.x + lx + 0.5, h.y + ly + 0.5, sd, 0.22, open ? CYAN : '#24403a', open ? 0.9 : 0.6);
  });
  // ---- package
  g.beginPath(); g.roundRect(x0 + inset, y0 + inset, size - inset * 2, size - inset * 2, s * 0.12);
  g.fillStyle = 'rgba(1,10,5,0.97)'; g.fill();
  g.strokeStyle = hexA(GREEN, 0.8); g.lineWidth = Math.max(1.5, s * 0.045); g.stroke();
  const d0 = s * 0.62;
  g.beginPath(); g.roundRect(x0 + d0, y0 + d0, size - d0 * 2, size - d0 * 2, s * 0.06);
  g.strokeStyle = hexA(GREEN, 0.25); g.lineWidth = 1; g.stroke();
  g.font = `700 ${Math.max(8, s * 0.13 * Math.min(ui, 1.2))}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = hexA(GREEN, 0.75);
  g.fillText(w.allDone ? 'CPU · FREE BUILD' : w.mode === 'survival' ? (w.survival?.endless ? `CPU · ENDLESS W${w.stage}` : `CPU · WAVE ${w.stage}`) : w.mode === 'sandbox' ? 'CPU · SANDBOX' : !w.cornersOn ? 'CPU · OFF' : `CPU · STAGE ${w.stage}`, x0 + size / 2, y0 + inset + s * 0.17);

  // ---- each pin's goal number, drawn just inside its pin, ringed by its state
  for (const p of w.pins) {
    const st = w.levelState(p.index);
    const cx = p.x + 0.5 - DX[p.side] * 0.08, cy = p.y + 0.5 - DY[p.side] * 0.08;
    const [tx, ty] = cam.worldToScreen(cx, cy);
    if (st === 'locked') {
      g.strokeStyle = STATE_COLOR.locked; g.lineWidth = Math.max(1, s * 0.03);
      g.beginPath(); g.arc(tx, ty, s * 0.2, 0, 7); g.stroke();
      g.font = `700 ${s * 0.16}px ${FONT}`; g.fillStyle = '#4f6b58'; g.fillText('?', tx, ty + s * 0.01);
    } else {
      const tr = Math.max(s * 0.2 * Math.min(ui, 1.25), minTok);
      drawTokenShape(g, w.goals[p.index], tx, ty, tr );
      g.strokeStyle = STATE_COLOR[st]; g.lineWidth = Math.max(1.5, s * 0.035);
      g.globalAlpha = st === 'build' ? blink : 1;
      g.beginPath(); g.arc(tx, ty, tr * 1.45, 0, 7); g.stroke();
      g.globalAlpha = 1;
    }
    if (cpuSmallLabelsShown(s, ui)) { // v1.2.2: L1-L4 tags hide when zoomed out
      g.font = `700 ${Math.max(MIN_LABEL * ui * 0.9, s * 0.1 * ui)}px ${FONT}`;
      g.fillStyle = hexA(STATE_COLOR[st], 0.9);
      // beside the token along the CPU edge (not toward the middle, where it collided with the core's label)
      const along = (p.side + 1) % 4;
      const lx = cx + DX[along] * 0.4, ly = cy + DY[along] * 0.4;
      const [ax, ay] = cam.worldToScreen(lx, ly);
      g.fillText(`L${p.index + 1}`, ax, ay);
    }
  }
  // ---- corner upgrade lights (hidden in a sandbox where the tools were picked in setup)
  if (w.cornersShown) corners.forEach(([lx, ly], track) => {
    const tier = w.upgradeGoal(track);
    const [cx, cy] = cam.worldToScreen(h.x + lx + 0.5, h.y + ly + 0.5);
    const tr = UPGRADES.tracks[track];
    const maxed = w.upTier[track] >= tr.tiers.length;
    g.lineWidth = Math.max(1.5, s * 0.04);
    g.strokeStyle = hexA(CYAN, tier ? 0.25 : 0.12);
    g.beginPath(); g.arc(cx, cy, s * 0.24, 0, 7); g.stroke();
    if (tier) {
      g.strokeStyle = CYAN;
      g.beginPath(); g.arc(cx, cy, s * 0.24, -Math.PI / 2, -Math.PI / 2 + (w.upCount[track] / tier.count) * Math.PI * 2); g.stroke();
      if (tier.target !== undefined) drawTokenShape(g, tier.target, cx, cy, s * 0.15 );
      else { g.font = `700 ${s * 0.1}px ${FONT}`; g.fillStyle = CYAN; g.fillText(tierLabel(tier), cx, cy); }
    } else {
      g.font = `700 ${s * 0.12}px ${FONT}`; g.fillStyle = hexA(CYAN, maxed ? 0.9 : 0.3);
      g.fillText(maxed ? 'MAX' : '—', cx, cy);
    }
    if (cpuSmallLabelsShown(s, ui)) { // v1.2.2: unlock lines hide when zoomed out
      g.font = `700 ${Math.max(MIN_LABEL * ui * 0.85, s * 0.09 * ui)}px ${FONT}`;
      g.fillStyle = hexA(CYAN, tier || maxed ? 0.8 : 0.3);
      // what this tier unlocks, e.g. "TL → MULTIPLY"
      const next = tier ? TIER_SHORT[tier.unlocks[0]] ?? '' : maxed ? 'DONE' : 'OFF';
      // v1.2.2: just OUTSIDE the CPU, above the top edge (TL / TR) or below the bottom edge (BL / BR), hugging its
      // corner, so the line never crosses the ring or the slot numbers
      const leftSide = lx === 0;
      g.textAlign = leftSide ? 'left' : 'right';
      const [ux, uy] = cam.worldToScreen(leftSide ? h.x - 0.1 : h.x + n + 0.1, ly === 0 ? h.y - 0.42 : h.y + n + 0.42);
      g.fillText(`${CORNER_SHORT[track]} ${tier ? `${w.upCount[track]}/${tier.count} → ` : ''}${next}`, ux, uy);
      g.textAlign = 'center';
    }
  });

  // ---- core: live streams ring + the level to build now
  const ccx = x0 + size / 2, ccy = y0 + size / 2;
  const R = s * (0.42 + 0.08 * n);
  const cur = w.current;
  const gcol = cur >= 0 && !w.allDone ? colorFor(w.goals[cur]) : GREEN;
  const grd = g.createRadialGradient(ccx, ccy, 0, ccx, ccy, R * 1.5);
  grd.addColorStop(0, hexA(gcol, 0.25 + pulse * 0.3));
  grd.addColorStop(1, hexA(gcol, 0));
  g.fillStyle = grd;
  g.beginPath(); g.arc(ccx, ccy, R * 1.5, 0, 7); g.fill();
  const N = w.levelCount;
  const gap = 0.08;
  g.lineWidth = Math.max(2, s * 0.08);
  for (let i = 0; i < N; i++) {
    const a0 = -Math.PI / 2 + (i / N) * Math.PI * 2 + gap / 2, a1 = -Math.PI / 2 + ((i + 1) / N) * Math.PI * 2 - gap / 2;
    const st = w.levelState(i);
    g.strokeStyle = hexA(STATE_COLOR[st], st === 'locked' ? 0.5 : st === 'build' ? blink : 1);
    g.beginPath(); g.arc(ccx, ccy, R, a0, a1); g.stroke();
  }
  // stage hold: an outer arc filling while every stream is live
  if (w.holdTicks > 0 && !w.stageComplete) {
    g.strokeStyle = GREEN; g.lineWidth = Math.max(1.5, s * 0.04);
    g.beginPath(); g.arc(ccx, ccy, R * 1.22, -Math.PI / 2, -Math.PI / 2 + Math.min(1, w.holdTicks / (STAGE_HOLD * TICK_HZ)) * Math.PI * 2); g.stroke();
  }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (cur >= 0 && !w.allDone) {
    drawTokenShape(g, w.goals[cur], ccx, ccy - s * 0.05, Math.max(s * 0.3, 12 * ui) );
    g.font = `700 ${Math.max(MIN_LABEL * ui, s * 0.12 * ui)}px ${FONT}`;
    g.fillStyle = hexA(STATE_COLOR[w.levelState(cur)], 0.95);
    g.fillText(w.levelState(cur) === 'broken' ? `FIX L${cur + 1}` : `L${cur + 1}`, ccx, ccy + R * 0.62);
  } else {
    g.font = `700 ${s * 0.3}px ${FONT}`;
    g.fillStyle = GREEN;
    g.fillText(w.allDone ? 'DONE' : `${N}/${N}`, ccx, ccy);
  }
  g.restore();
}

// =================================================================== cursor / ghost
function drawCursor(g: CanvasRenderingContext2D, cam: Camera, w: World, v: ViewState) {
  const [hx, hy] = v.hover!;
  const s = cam.scale;
  const [sx, sy] = cam.worldToScreen(hx, hy);
  const there = w.get(hx, hy);
  const blocked = !w.canPlace(hx, hy);
  let col = 'rgba(0,255,102,0.7)';
  if (v.deleteMode) col = there && there.type !== 'hub' ? '#ff5c6c' : 'rgba(255,92,108,0.5)';
  else if (v.tool && (blocked || !w.isUnlocked(v.tool) || !w.canAfford(v.tool))) col = '#ff5c6c';

  if (v.tool && !v.deleteMode) {
    const info = TOOL_INFO[v.tool];
    const wp = v.tool === 'wormhole' ? v.wormPending : null;
    const bad = blocked || !w.isUnlocked(v.tool) || !w.canAfford(v.tool) || (!!wp && !(v.wormReach ?? []).some(([x, y]) => x === hx && y === hy));
    if (info.type === 'belt') {
      const cx = hx + 0.5, cy = hy + 0.5;
      const back = opposite(v.rot);
      const [ax, ay] = cam.worldToScreen(cx + DX[back] * 0.5, cy + DY[back] * 0.5);
      const [bx, by] = cam.worldToScreen(cx + DX[v.rot] * 0.5, cy + DY[v.rot] * 0.5);
      g.save();
      g.globalAlpha = 0.6;
      g.strokeStyle = bad ? '#ff5c6c' : TRACE;
      g.lineWidth = Math.max(1.5, s * 0.06);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      // direction chevron
      const [mx, my] = cam.worldToScreen(cx + DX[v.rot] * 0.15, cy + DY[v.rot] * 0.15);
      const l = leftOf(v.rot);
      const k = s * 0.13;
      g.beginPath();
      g.moveTo(mx - DX[v.rot] * k + DX[l] * k, my - DY[v.rot] * k + DY[l] * k);
      g.lineTo(mx, my);
      g.lineTo(mx - DX[v.rot] * k - DX[l] * k, my - DY[v.rot] * k - DY[l] * k);
      g.stroke();
      g.restore();
    } else {
      const ghost: Drawable = {
        type: wp ? 'wormout' : info.type, x: hx, y: hy, dir: wp ? wp.dir : v.rot, a: null, b: null, c: null, out: null, timer: 0,
        value: 0, outs: [], flash: -999, mode: w.modeOf({ type: info.type, mode: v.placeMode?.[info.type] ?? 0 }), blocked: false,
      };
      // Preview BEFORE placing: peek at numbers waiting on traces that feed the inputs.
      const peek = (d: Dir) => {
        const n = w.get(hx + DX[d], hy + DY[d]);
        if (!n || n.type === 'hub') return null;
        if (!w.outputSides(n).includes(opposite(d))) return null;
        if (n.token) return n.token.v;
        if (n.type === 'well') return w.wellValue(n);
        return n.out;
      };
      if (TWO_IN.has(info.type)) { ghost.a = peek(leftOf(v.rot)); ghost.b = peek(rightOf(v.rot)); }
      else if (ONE_IN.has(info.type)) ghost.a = peek(opposite(v.rot));
      drawComponent(g, cam, w, ghost, v, 0.55, bad);
      if (isMachine(info.type) && (ghost.a !== null || ghost.b !== null)) {
        const mode = w.modeOf({ type: info.type, mode: v.placeMode?.[info.type] ?? 0 });
        ghost.mode = mode;
        const eq = equationParts(info.type, mode, ghost.a, ghost.b, null, w.cap);
        const pv = eq.pv;
        const label = eq.parts.map((p) => p[0]).join('') + (pv?.clamped ? ' MAX' : '');
        const fs = Math.max(10, s * 0.2);
        g.save();
        g.font = `700 ${fs}px ${FONT}`;
        const tw = g.measureText(label).width + fs;
        const [cx, cy] = cam.worldToScreen(hx + 0.5, hy);
        g.fillStyle = 'rgba(0,0,0,0.85)';
        g.strokeStyle = pv?.clamped ? '#ffad2e' : 'rgba(0,255,102,0.6)';
        g.beginPath(); g.roundRect(cx - tw / 2, cy - fs * 1.7, tw, fs * 1.4, fs * 0.35); g.fill(); g.stroke();
        g.fillStyle = pv ? colorFor(pv.r) : '#9dffc9';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label, cx, cy - fs);
        g.restore();
      }
    }
  }
  // corner brackets
  g.save();
  g.strokeStyle = col;
  g.lineWidth = 1.5;
  const k = s * 0.22;
  const x1 = sx + s, y1 = sy + s;
  g.beginPath();
  g.moveTo(sx, sy + k); g.lineTo(sx, sy); g.lineTo(sx + k, sy);
  g.moveTo(x1 - k, sy); g.lineTo(x1, sy); g.lineTo(x1, sy + k);
  g.moveTo(x1, y1 - k); g.lineTo(x1, y1); g.lineTo(x1 - k, y1);
  g.moveTo(sx + k, y1); g.lineTo(sx, y1); g.lineTo(sx, y1 - k);
  g.stroke();
  g.restore();
  void TOKEN_R;
}

// =================================================================== tip highlights
function drawHighlights(g: CanvasRenderingContext2D, cam: Camera, w: World, v: ViewState) {
  const hl = v.hl!;
  const s = cam.scale;
  const ph = 0.5 + 0.5 * Math.sin(v.time * 5);
  const ring = (x: number, y: number, r: number, col: string) => {
    const [sx, sy] = cam.worldToScreen(x, y);
    g.beginPath(); g.arc(sx, sy, r * (1 + ph * 0.25), 0, 7);
    g.strokeStyle = col; g.globalAlpha = 0.4 + ph * 0.6; g.lineWidth = Math.max(2, s * 0.06);
    g.stroke();
  };
  g.save();
  for (const i of hl.pins) {
    const p = w.pins[i];
    if (p) ring(p.x + 0.5 + DX[p.side] * 0.5, p.y + 0.5 + DY[p.side] * 0.5, Math.max(s * 0.55, 16), '#40f7ff');
  }
  if (hl.corners) {
    const h = w.hub, n = h.size;
    for (const [lx, ly] of [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]]) ring(h.x + lx + 0.5, h.y + ly + 0.5, Math.max(s * 0.5, 14), '#40f7ff');
  }
  // "Connect 0" only while the CPU is still off (hl.wells is only set for that step).
  if (hl.wells && !w.cornersOn) {
    const wells = [...w.buildings].filter((b) => b.type === 'well' && !w.glitchHidden(b));
    for (const b of wells) ring(b.x + 0.5, b.y + 0.5, Math.max(s * 0.55, 14), '#00ff66');
    // nearest well to the CPU off screen: an arrow just outside the CPU pointing to it (never hidden under the tip panel)
    const h = w.hub, hx = h.x + h.size / 2, hy = h.y + h.size / 2;
    const near = wells.sort((a, b) => Math.hypot(a.x + 0.5 - hx, a.y + 0.5 - hy) - Math.hypot(b.x + 0.5 - hx, b.y + 0.5 - hy))[0];
    if (near) {
      const [sx, sy] = cam.worldToScreen(near.x + 0.5, near.y + 0.5);
      const pad = 40;
      if (sx < pad || sy < pad || sx > cam.width - pad || sy > cam.height - pad) {
        const [cx, cy] = cam.worldToScreen(hx, hy);
        const ang = Math.atan2(sy - cy, sx - cx);
        const k = h.size * s * 0.5 * Math.SQRT2 + 64 * (v.ui ?? 1);
        let ax = cx + Math.cos(ang) * k, ay = cy + Math.sin(ang) * k;
        // never under the open tip panel: slide the arrow (still pointing at the well) to just below the panel
        const av = v.avoid;
        if (av && ax > av.x - 60 && ax < av.x + av.w + 60 && ay > av.y - 40 && ay < av.y + av.h + 48) {
          ay = Math.min(av.y + av.h + 48, cam.height - 150);
          ax = Math.min(Math.max(ax, av.x + 40), av.x + av.w - 40);
        }
        arrowSeen.at = [ax, ay];
        const u = v.ui ?? 1;
        g.globalAlpha = 0.6 + ph * 0.4;
        g.translate(ax + Math.cos(ang) * ph * 8, ay + Math.sin(ang) * ph * 8); g.rotate(ang);
        g.fillStyle = '#00ff66';
        g.beginPath(); g.moveTo(18 * u, 0); g.lineTo(-10 * u, -12 * u); g.lineTo(-4 * u, 0); g.lineTo(-10 * u, 12 * u); g.closePath(); g.fill();
        g.rotate(-ang);
        g.font = `700 ${12 * u}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('Connect 0', -Math.cos(ang) * 30 * u, -Math.sin(ang) * 22 * u + (Math.abs(Math.sin(ang)) < 0.5 ? -18 * u : 0));
      }
    }
  }
  g.restore();
}
