/**
 * Mouse and keyboard. Turns player gestures into World edits (place, delete, rotate) and camera moves.
 *
 *  Left drag (trace armed)  draw a trace; corners appear where you turn
 *  Left click (chip armed)  place it facing the current rotation
 *  Right click / drag       delete
 *  Shift + right click      delete a whole trace line (both ways, up to the next machine / well / CPU)
 *  Left drag (nothing armed) or middle drag   pan
 *  Left click (nothing armed) on a chip       select it (R rotates it)
 *  Wheel                    zoom
 *  Ctrl+Z / Ctrl+Y           undo / redo the last edit (v0.8, see undo.ts)
 *  Q                        copy the hovered tool exactly: type, facing, T mode (v0.8)
 *  Wormhole (v0.9)          click the entrance square, then a lit square 1–4 ahead for the exit (Esc / right-click cancels)
 *  ↑↑↓↓←→←→ A B (v1.1)      the Konami code opens the hidden calculator (each key still does its normal job on the way)
 *
 * Touch (v1.2, see touch.ts; mouse and keyboard work exactly as before):
 *  One finger drag          pan                 Pinch                   zoom around the pinch centre
 *  Tap (Stream armed)       start square, then end square → route preview; more taps add bends; ✓ builds / ✗ cancels
 *  Tap (tool armed)         place it            Tap (delete on)         remove what is there
 *  Tap (nothing armed)      select a machine (the on-screen ROTATE / T buttons then act on it)
 */
import { konamiStep, type KeyPress } from './calc';
import { Camera } from './camera';
import { dirBetween, opposite, rotateCW, type Dir } from './dirs';
import type { ToolId } from './types';
import { CORNER_SHORT, HAS_MODE, TOOL_INFO, TOOL_ORDER, UPGRADES, World, tierLabel, unlockSource } from './world';
import type { Building } from './types';
import { Gestures, HOLD_MS, TapRoute, checkRoute, type RouteCheck } from './touch';
import { UndoHistory } from './undo';

export interface InputHooks {
  onEdit(): void;          // layout changed (for autosave)
  onDenied(msg: string): void;
  togglePause(): void;
  toggleHelp(): void;
  closeOverlays(): boolean; // returns true if something was closed
  isModalOpen(): boolean;
  onMode(msg: string): void;     // T pressed: report the new mode
  onSound?(name: 'place' | 'trace' | 'delete' | 'connect' | 'rotate' | 'click' | 'warp'): void;
  onNav?(kind: 'move' | 'zoom'): void;
  toggleMute?(): void;
  toggleGoals?(): void; // G: fold / unfold the goals panel
  openCalc?(): void;    // = pressed three times quickly (hidden)
  onUndo?(kind: 'undo' | 'redo', ok: boolean): void; // v0.8: Ctrl+Z / Ctrl+Y result (for a toast / sound)
  /** For Esc: what is open on screen right now. */
  escInfo?(): EscInfo;
  closePanel?(): void;    // Esc: close the open Settings / tip
  openSettings?(): void;  // Esc with nothing else to do
  onTouch?(): void;       // v1.2: a finger touched the board (show the touch buttons)
}


export interface EscInfo { splash: boolean; level: boolean; modal: boolean; panel: boolean }
export type EscAction = 'none' | 'closeModal' | 'deselect' | 'closePanel' | 'openSettings';
/**
 * What Esc does (0.6), first match wins:
 *  title screen or the stage-complete panel (must press its button) → nothing;
 *  a blocking panel (help, a confirm, sandbox setup) → close it;
 *  a tool armed, the delete tool on, or a machine selected → drop / deselect it;
 *  Settings or a tip open → close it;
 *  otherwise → open Settings (Esc again closes it).
 */
export function escAction(info: EscInfo, armed: boolean, selected: boolean): EscAction {
  if (info.splash || info.level) return 'none';
  if (info.modal) return 'closeModal';
  if (armed || selected) return 'deselect';
  if (info.panel) return 'closePanel';
  return 'openSettings';
}

/** "TL · 37"-style text for where a locked tool comes from. */
export function lockText(id: string): string {
  const src = unlockSource(id);
  if (src.kind === 'L1') return 'L1';
  if (src.kind === 'corner') return `${CORNER_SHORT[src.track]} · ${tierLabel(UPGRADES.tracks[src.track].tiers[src.tier])}`;
  return '';
}
export function lockSentence(id: string): string {
  const src = unlockSource(id);
  if (src.kind === 'L1') return 'finish Level 1';
  if (src.kind === 'corner') {
    const tr = UPGRADES.tracks[src.track], t = tr.tiers[src.tier];
    const what = t.target !== undefined ? tierLabel(t) : `any ${t.type === 'even' ? 'even' : 'odd'}`;
    return `feed ${what} ×${t.count} to the ${tr.corner.toLowerCase()} corner`;
  }
  return '';
}

/** What a machine's mode means, for messages: the order of a Subtractor / Combine / Exponent, +1 / −1. */
export function modeName(type: string, m: number): string {
  switch (type) {
    case 'subtractor': return m ? 'B − A' : 'A − B';
    case 'combine': return m ? 'B, A' : 'A, B';
    case 'exponent': return m ? 'B ^ A' : 'A ^ B';
    case 'incdec': return m ? '−1' : '+1';
    default: return '';
  }
}

export class Input {
  tool: ToolId | null = null;
  rot: Dir = 1;
  deleteMode = false;
  hover: [number, number] | null = null;
  /** The chip picked with a left click (no tool armed). R rotates it. */
  selected: Building | null = null;
  private mode: 'none' | 'pan' | 'belt' | 'delete' | 'place' = 'none';
  private last: [number, number] | null = null; // last belt square in the current drag
  private lastPlaced: [number, number] | null = null;
  private px = 0;
  private py = 0;
  private keys = new Set<string>();
  /** v1.3.1: Survival pause cover is up — board hotkeys (tools, undo, rotate, delete…) are ignored. */
  boardHidden = false;
  private downX = 0;
  private downY = 0;
  /** Mode for the next Subtractor / Combine / Exponent / +1−1 you place (T while one is armed). */
  placeMode: Record<string, number> = { subtractor: 0, combine: 0, exponent: 0, incdec: 0 };
  /** v0.9: a wormhole entrance waiting for its exit (the lit squares are where the exit may go). */
  private wormAt: { x: number; y: number; dir: Dir } | null = null;
  /** Undo / redo history of the player's edits (v0.8). */
  history = new UndoHistory();
  /** v1.2: touch gestures (taps, pans, pinches) and the tap-to-route stream being planned. */
  gestures = new Gestures();
  route = new TapRoute();

  private canvas: HTMLCanvasElement;
  private cam: Camera;
  private world: () => World;
  private hooks: InputHooks;

  constructor(canvas: HTMLCanvasElement, cam: Camera, world: () => World, hooks: InputHooks) {
    this.canvas = canvas; this.cam = cam; this.world = world; this.hooks = hooks;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => { if (e.pointerType === 'touch') { this.cancelHold(); this.gestures.cancel(e.pointerId); } else this.up(e); });
    canvas.addEventListener('pointerleave', () => { if (this.mode === 'none') this.hover = null; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = e.deltaMode === 1 ? 40 : 1;
      this.cam.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k * 0.0015));
      this.hooks.onNav?.('zoom');
      this.updateHover(e.clientX, e.clientY);
    }, { passive: false });
    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** v1.1: the last few key presses, for the Konami code (↑↑↓↓←→←→ A B) that opens the hidden calculator. */
  private konami: KeyPress[] = [];

  selectTool(t: ToolId | null) {
    this.touchPlaced = null;
    if (t && !this.world().isUnlocked(t)) {
      const w = this.world();
      if (w.sandbox?.disabled.includes(t)) this.hooks.onDenied(`${TOOL_INFO[t].label} IS OFF IN THIS SANDBOX`);
      else if (w.mode === 'survival') this.hooks.onDenied(`${TOOL_INFO[t].label} LOCKED · UNLOCK IN SURVIVAL DRAFT`);
      else this.hooks.onDenied(`${TOOL_INFO[t].label} LOCKED: ${lockSentence(t).toUpperCase()}.`);
      return;
    }
    this.cancelWorm();
    this.route.cancel();
    this.tool = this.tool === t ? null : t;
    this.deleteMode = false;
    if (this.tool) this.selected = null;
  }
  toggleDelete() { this.cancelWorm(); this.route.cancel(); this.deleteMode = !this.deleteMode; if (this.deleteMode) this.tool = null; }

  /** The wormhole entrance still waiting for its exit (null if none, or if it was deleted / undone / got an exit). */
  get wormPending(): { x: number; y: number; dir: Dir } | null {
    const p = this.wormAt;
    if (!p) return null;
    const w = this.world();
    const b = w.get(p.x, p.y);
    if (!b || b.type !== 'wormin' || b.dir !== p.dir || w.wormExitOf(b)) { this.wormAt = null; return null; }
    return p;
  }
  /** Squares lit while placing a wormhole exit. */
  get wormReach(): [number, number][] { const p = this.wormPending; return p ? this.world().wormReach(p.x, p.y, p.dir) : []; }
  /** Drop a half-built wormhole: the lone entrance goes (as if its placement were undone). */
  cancelWorm(): boolean {
    const p = this.wormPending;
    this.wormAt = null;
    if (!p) return false;
    const w = this.world();
    if (!this.history.discardLast(w, p.x, p.y)) w.removeAt(p.x, p.y);
    this.hooks.onEdit();
    return true;
  }

  /** Called every frame: smooth keyboard panning. */
  update(dt: number) {
    let dx = 0, dy = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) dx += 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) dx -= 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) dy += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) dy -= 1;
    if (dx || dy) { this.cam.panByPixels(dx * 700 * dt, dy * 700 * dt); this.hooks.onNav?.('move'); }
  }

  private updateHover(x: number, y: number) { this.hover = this.cam.tileAt(x, y); }

  /** Ctrl+Z (and the UNDO button). */
  undo(): boolean { const n = this.history.undo(this.world()); this.afterHistory('undo', n > 0); return n > 0; }
  /** Ctrl+Y / Ctrl+Shift+Z. */
  redo(): boolean { const n = this.history.redo(this.world()); this.afterHistory('redo', n > 0); return n > 0; }
  private afterHistory(kind: 'undo' | 'redo', ok: boolean) {
    if (ok) { if (this.selected && !this.world().buildings.has(this.selected)) this.selected = null; this.hooks.onEdit(); }
    this.hooks.onUndo?.(kind, ok);
  }

  private down(e: PointerEvent) {
    if (this.hooks.isModalOpen()) return;
    if (e.pointerType === 'touch') { this.touchDown(e); return; }
    this.history.begin(this.world());
    this.canvas.setPointerCapture?.(e.pointerId);
    this.px = e.clientX; this.py = e.clientY;
    this.downX = e.clientX; this.downY = e.clientY;
    this.updateHover(e.clientX, e.clientY);
    const [tx, ty] = this.hover!;
    if (e.button === 1 || (e.button === 0 && !this.tool && !this.deleteMode)) { this.mode = 'pan'; this.canvas.style.cursor = 'grabbing'; return; }
    if (e.button === 2 && this.wormPending) { this.cancelWorm(); this.mode = 'none'; this.hooks.onMode('WORMHOLE CANCELLED'); return; }
    if (e.button === 2 && !this.world().get(tx, ty)) {
      // right-click on an empty square: put the tool down
      this.tool = null; this.deleteMode = false;
      this.mode = 'delete';
      return;
    }
    if (e.button === 2 && e.shiftKey && this.world().get(tx, ty)?.type === 'belt') {
      // Shift + right-click: the whole trace line goes, up to the next junction (machines, wells and the CPU stay)
      const n = this.world().removeBeltLine(tx, ty);
      if (n) { this.hooks.onEdit(); this.hooks.onSound?.('delete'); }
      this.mode = 'none';
      return;
    }
    if (e.button === 2 || (e.button === 0 && this.deleteMode)) { this.mode = 'delete'; this.erase(tx, ty); return; }
    if (e.button !== 0 || !this.tool) return;
    if (this.tool === 'belt') {
      this.mode = 'belt';
      this.last = null;
      const on = this.world().get(tx, ty);
      // starting ON a well or machine: the trace starts next to it, pulling from it
      if (on && on.type !== 'belt' && on.type !== 'hub') { this.last = [tx, ty]; return; }
      this.beltAt(tx, ty, null);
    } else {
      this.mode = 'place';
      this.placeChip(tx, ty);
    }
  }

  private move(e: PointerEvent) {
    if (e.pointerType === 'touch') { this.touchMove(e); return; }
    const dx = e.clientX - this.px, dy = e.clientY - this.py;
    this.px = e.clientX; this.py = e.clientY;
    if (e.target !== this.canvas && this.mode === 'none') return;
    this.updateHover(e.clientX, e.clientY);
    const [tx, ty] = this.hover!;
    switch (this.mode) {
      case 'pan': this.cam.panByPixels(dx, dy); if (Math.hypot(this.px - this.downX, this.py - this.downY) > 12) this.hooks.onNav?.('move'); break;
      case 'delete': this.erase(tx, ty); break;
      case 'belt': this.extendBelt(tx, ty); break;
      case 'place':
        // dragging with a chip armed stamps copies on new squares
        if (this.tool !== 'wormhole' && (!this.lastPlaced || this.lastPlaced[0] !== tx || this.lastPlaced[1] !== ty)) this.placeChip(tx, ty);
        break;
    }
  }

  private up(e?: PointerEvent) {
    if (e?.pointerType === 'touch') { this.touchUp(e); return; }
    this.history.commit(this.world());
    // a click (not a drag) with no tool: select the chip under the cursor (R rotates it)
    if (this.mode === 'pan' && Math.hypot(this.px - this.downX, this.py - this.downY) < 5 && this.hover) {
      const b = this.world().get(...this.hover);
      if (b && b.type !== 'hub' && b.type !== 'well' && b.type !== 'belt') {
        this.selected = b;
        this.hooks.onSound?.('click');
      } else this.selected = null;
    }
    this.mode = 'none';
    this.last = null;
    this.lastPlaced = null;
    this.canvas.style.cursor = '';
  }

  private erase(x: number, y: number) {
    const b = this.world().get(x, y);
    if (this.world().removeAt(x, y)) { if (b === this.selected) this.selected = null; this.hooks.onEdit(); this.hooks.onSound?.('delete'); }
  }

  private placeChip(x: number, y: number) {
    const w = this.world();
    this.lastPlaced = [x, y];
    if (!w.canPlace(x, y)) { this.hooks.onDenied(w.get(x, y)?.type === 'well' ? "CAN'T BUILD ON A GLITCH" : "CAN'T BUILD ON THE CPU"); return; }
    if (this.tool === 'wormhole') { this.placeWorm(x, y); return; }
    const b = w.place(this.tool!, x, y, this.rot);
    if (!b) { if (w.lastDeny) this.hooks.onDenied(w.lastDeny); return; }
    if (HAS_MODE.has(b.type)) b.mode = w.modeOf({ type: b.type, mode: this.placeMode[b.type] ?? 0 });
    this.hooks.onEdit();
    this.hooks.onSound?.('place');
  }

  /** Wormhole: the first click places the entrance (facing the current rotation), the second its exit on a lit square. */
  private placeWorm(x: number, y: number) {
    const w = this.world();
    const p = this.wormPending;
    if (p) {
      if (!w.wormReach(p.x, p.y, p.dir).some(([a, b]) => a === x && b === y)) {
        this.hooks.onDenied('PUT THE EXIT ON A LIT SQUARE (ESC CANCELS)');
        return;
      }
      if (w.placeWormExit(x, y, p.dir)) { this.wormAt = null; this.hooks.onEdit(); this.hooks.onSound?.('warp'); this.hooks.onMode('WORMHOLE LINKED'); }
      return;
    }
    if (!w.wormReach(x, y, this.rot).length) { this.hooks.onDenied('NO EMPTY SQUARE 1–4 AHEAD (R TURNS IT)'); return; }
    const b = w.place('wormhole', x, y, this.rot);
    if (!b) { if (w.lastDeny) this.hooks.onDenied(w.lastDeny); return; }
    this.wormAt = { x, y, dir: this.rot };
    this.hooks.onEdit();
    this.hooks.onSound?.('place');
    this.hooks.onMode('CLICK A LIT SQUARE FOR EXIT');
  }

  // ---------------------------------------------------------------- traces
  /** Walk from the last belt square to (x,y) one square at a time (horizontal first), laying belts. */
  private extendBelt(x: number, y: number) {
    if (!this.last) { this.beltAt(x, y, null); return; }
    let [cx, cy] = this.last;
    let guard = 0;
    while ((cx !== x || cy !== y) && guard++ < 200) {
      const nx = cx !== x ? cx + Math.sign(x - cx) : cx;
      const ny = cx !== x ? cy : cy + Math.sign(y - cy);
      this.beltAt(nx, ny, [cx, cy]);
      [cx, cy] = [nx, ny];
      if (!this.last || this.last[0] !== cx || this.last[1] !== cy) break; // hit an obstacle
    }
  }

  /** Put a belt at (x,y). `from` = the previous square of the drag (or null for the first square). */
  private beltAt(x: number, y: number, from: [number, number] | null) {
    const w = this.world();
    const existing = w.get(x, y);
    if (!w.canPlace(x, y) || (existing && existing.type !== 'belt')) {
      // Traces never bulldoze chips or the CPU. Dragging INTO one connects to it:
      // the previous square turns to point at it, and the drag stops there.
      if (from) {
        const d = dirBetween(from[0], from[1], x, y);
        const prev = w.get(from[0], from[1]);
        if (d !== -1 && prev && prev.type === 'belt' && prev.inDir !== d) {
          w.place('belt', from[0], from[1], d, prev.inDir);
          this.hooks.onEdit();
          if (w.acceptsFrom(existing, x, y, opposite(d))) this.hooks.onSound?.('connect');
        }
      }
      this.last = null;
      return;
    }
    if (!from) {
      // First square: face the current rotation; take input from whatever already feeds this square.
      let out: Dir = this.rot;
      let inD: Dir = opposite(out);
      if (existing && existing.inDir !== out) inD = existing.inDir;
      const f = w.feederSide(x, y);
      if (f !== -1) { inD = f; if (out === f) out = opposite(f); }
      w.place('belt', x, y, out, inD);
    } else {
      const d = dirBetween(from[0], from[1], x, y);
      if (d === -1) return;
      // turn the previous square so it points here (keeping where it takes input from)
      const prev = w.get(from[0], from[1]);
      if (prev && prev.type === 'belt') {
        const inPrev = prev.inDir === d ? opposite(d) : prev.inDir;
        w.place('belt', from[0], from[1], d, inPrev);
      }
      // the new square comes in from the previous one and keeps going straight
      w.place('belt', x, y, d, opposite(d));
      this.rot = d;
    }
    this.last = [x, y];
    this.hooks.onEdit();
    this.hooks.onSound?.('trace');
  }

  // ---------------------------------------------------------------- keyboard
  private key(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      const info = this.hooks.escInfo?.() ?? { splash: false, level: false, modal: this.hooks.isModalOpen(), panel: false };
      const act = escAction(info, !!this.tool || this.deleteMode, !!this.selected);
      if (act === 'closeModal') this.hooks.closeOverlays();
      else if (act === 'deselect') { this.cancelWorm(); this.route.cancel(); this.tool = null; this.deleteMode = false; this.selected = null; }
      else if (act === 'closePanel') this.hooks.closePanel?.();
      else if (act === 'openSettings') this.hooks.openSettings?.();
      return;
    }
    if (this.hooks.isModalOpen()) return;
    if (this.boardHidden && !(k === ' ' || k === 'p')) return; // v1.3.1: Survival pause cover hides the board
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) {
      e.preventDefault();
      if (k === 'y' || e.shiftKey) this.redo(); else this.undo();
      return;
    }
    if (e.ctrlKey || e.metaKey) return; // other Ctrl shortcuts belong to the browser, not the tool keys
    // hidden (v1.1): the Konami code opens the calculator. Arrows and A still pan on the way; the final B would pick
    // +1 / −1, so it is swallowed and the tool in hand stays as it was.
    if (!e.repeat && konamiStep(this.konami, k, performance.now()) && this.hooks.openCalc) {
      e.preventDefault();
      this.hooks.openCalc();
      return;
    }
    if (['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) { this.keys.add(k); e.preventDefault(); return; }
    if (k === ' ' || k === 'p') { e.preventDefault(); this.hooks.togglePause(); return; }
    if (k === 'h' || k === '?' || k === 'f1') { e.preventDefault(); this.hooks.toggleHelp(); return; }
    if (k === 'r') { this.rotateAction(); return; }
    if (k === 'delete' || k === 'backspace') { this.toggleDelete(); return; }
    if (k === 'q') { this.pipette(); return; }
    if (k === 'f' || k === 'home') { this.cam.x = 0.5; this.cam.y = 0.5; return; }
    if (k === 'k') { this.hooks.toggleMute?.(); return; } // mute moved from M to K in 0.6
    if (k === 'g') { this.hooks.toggleGoals?.(); return; }
    if (k === '=' || k === '+') { this.cam.zoomAt(this.cam.width / 2, this.cam.height / 2, 1.2); this.hooks.onNav?.('zoom'); return; }
    if (k === '-' || k === '_') { this.cam.zoomAt(this.cam.width / 2, this.cam.height / 2, 1 / 1.2); this.hooks.onNav?.('zoom'); return; }
    if (k === 't') { this.toggleModeAction(); return; }
    const t = TOOL_ORDER.find((id) => TOOL_INFO[id].key.toLowerCase() === k);
    if (t) this.selectTool(t);
  }

  /** R (and the on-screen ROTATE button): turn the tool in hand, or the selected / hovered machine (one undo step). */
  rotateAction() {
    const w = this.world();
    if (this.selected && !w.buildings.has(this.selected)) this.selected = null;
    if (this.tool) { if (!this.wormPending) this.rot = rotateCW(this.rot); } // a half-built wormhole keeps its line
    else {
      this.history.begin(w);
      if (this.selected && w.rotateAt(this.selected.x, this.selected.y)) { this.hooks.onEdit(); this.hooks.onSound?.('rotate'); }
      else if (this.hover && w.rotateAt(...this.hover)) { this.hooks.onEdit(); this.hooks.onSound?.('rotate'); }
      this.history.commit(w);
    }
  }
  /** The machine the last touch tap just placed: the ROTATE button turns it (there is no hover ghost on touch). */
  touchPlaced: Building | null = null;
  /** The on-screen ROTATE button: turns the machine a tap just placed (and the tool in hand with it), else acts like R. */
  touchRotate() {
    const w = this.world();
    const b = this.touchPlaced;
    if (b && this.tool && w.buildings.has(b) && !this.wormPending) {
      this.history.begin(w);
      if (w.rotateAt(b.x, b.y)) { this.rot = b.dir; this.hooks.onEdit(); this.hooks.onSound?.('rotate'); }
      this.history.commit(w);
      return;
    }
    this.touchPlaced = null;
    this.rotateAction();
  }
  /** T (and the on-screen T button), as one undo step. */
  toggleModeAction() { const w = this.world(); this.history.begin(w); this.toggleMode(); this.history.commit(w); }

  // ---------------------------------------------------------------- touch (v1.2)
  private touchDown(e: PointerEvent) {
    this.hooks.onTouch?.();
    this.canvas.setPointerCapture?.(e.pointerId);
    this.gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    this.startHold(e.clientX, e.clientY);
  }
  private touchMove(e: PointerEvent) {
    const evs = this.gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    if (this.hold && this.gestures.dragging) this.cancelHold(); // moved past the slop (or a second finger): no long-press
    for (const g of evs) {
      if (g.kind === 'pan') { this.cam.panByPixels(g.dx, g.dy); this.hooks.onNav?.('move'); }
      else if (g.kind === 'pinch') {
        // the board follows the fingers: carry the old centre to the new one, then zoom around it
        this.cam.panByPixels(g.dx, g.dy);
        this.cam.zoomAt(g.cx, g.cy, g.factor); // same zoom limits as the wheel (Camera.zoomAt clamps)
        this.hooks.onNav?.('zoom');
      }
    }
  }
  private touchUp(e: PointerEvent) {
    this.cancelHold(); // let go before HOLD_MS: an ordinary tap (one piece) instead
    for (const g of this.gestures.up(e.pointerId, e.timeStamp)) if (g.kind === 'tap') this.tapAt(g.x, g.y);
  }

  // ---------------------------------------------------------------- v1.2.1: long-press in Delete mode = the whole stream
  /** The stream a finger is holding in Delete mode (it glows red until HOLD_MS, then goes, like Shift + right-click). */
  hold: { x: number; y: number; tiles: [number, number][]; start: number } | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private startHold(sx: number, sy: number) {
    this.cancelHold();
    if (!this.deleteMode || this.gestures.active !== 1 || this.hooks.isModalOpen()) return;
    const w = this.world();
    const [tx, ty] = this.cam.tileAt(sx, sy);
    if (w.get(tx, ty)?.type !== 'belt') return;
    this.hold = { x: tx, y: ty, tiles: w.beltLine(tx, ty).map((b) => [b.x, b.y] as [number, number]), start: performance.now() };
    this.holdTimer = setTimeout(() => this.fireHold(), HOLD_MS);
  }
  cancelHold() {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.hold = null;
  }
  /** The hold lasted HOLD_MS: delete the whole stream (the same code as Shift + right-click), as ONE undo step. */
  private fireHold() {
    const h = this.hold;
    this.holdTimer = null;
    this.hold = null;
    if (!h || !this.deleteMode) return;
    this.gestures.consume(); // lifting the finger now is not a tap
    const w = this.world();
    if (w.get(h.x, h.y)?.type !== 'belt') return;
    this.history.begin(w);
    const n = w.removeBeltLine(h.x, h.y);
    this.history.commit(w);
    if (n) { this.hooks.onEdit(); this.hooks.onSound?.('delete'); this.hooks.onMode(`WHOLE STREAM DELETED (${n} SQUARES) · UNDO BRINGS IT BACK`); }
  }

  /** A quick tap on the board at screen point (sx, sy). */
  tapAt(sx: number, sy: number) {
    if (this.hooks.isModalOpen()) return;
    const w = this.world();
    const [tx, ty] = this.cam.tileAt(sx, sy);
    this.hover = [tx, ty];
    if (this.tool !== 'belt') this.route.cancel();
    if (this.tool === 'belt') {
      const r = this.route.tap([tx, ty]);
      this.hooks.onSound?.('click');
      if (r === 'start') this.hooks.onMode('TAP WHERE THE STREAM ENDS');
      else if (r === 'cancel') this.hooks.onMode('STREAM START DROPPED');
      else if (r === 'end' || r === 'bend' || r === 'unbend') {
        const c = this.routeCheck;
        this.hooks.onMode(c?.valid ? 'TAP ✓ TO BUILD · TAP A SQUARE TO BEND IT' : c?.reason ?? '');
      }
      return;
    }
    if (this.deleteMode) {
      this.history.begin(w);
      this.erase(tx, ty);
      this.history.commit(w);
      return;
    }
    if (this.tool) {
      const before = w.get(tx, ty);
      this.history.begin(w);
      this.placeChip(tx, ty);
      this.lastPlaced = null;
      this.history.commit(w);
      const now = w.get(tx, ty);
      this.touchPlaced = now && now !== before && now.type !== 'belt' ? now : null;
      return;
    }
    this.touchPlaced = null;
    const b = w.get(tx, ty);
    if (b && b.type !== 'hub' && b.type !== 'well' && b.type !== 'belt') { this.selected = b; this.hooks.onSound?.('click'); }
    else this.selected = null;
  }

  /** The tap-route preview check (null when no route is being planned). */
  get routeCheck(): RouteCheck | null {
    if (this.tool !== 'belt' || !this.route.active) return null;
    return checkRoute(this.world(), this.route.cells());
  }

  /** ✓: build the planned route exactly like a mouse drag through its waypoints, as ONE undo step. */
  confirmRoute(): boolean {
    const c = this.routeCheck;
    if (!c || !this.route.ready || !c.valid) { this.hooks.onDenied(c?.reason || 'TAP A START AND AN END SQUARE'); return false; }
    const w = this.world();
    const wp = this.route.waypoints();
    this.history.begin(w);
    this.last = null;
    const [sx, sy] = wp[0];
    const on = w.get(sx, sy);
    // starting ON a glitch or machine: the stream starts next to it, pulling from it (as with the mouse)
    if (on && on.type !== 'belt' && on.type !== 'hub') this.last = [sx, sy];
    else this.beltAt(sx, sy, null);
    for (let i = 1; i < wp.length; i++) this.extendBelt(wp[i][0], wp[i][1]);
    this.last = null;
    const changed = this.history.commit(w);
    this.route.cancel();
    return changed;
  }
  /** ✗: drop the planned route (nothing was built). */
  cancelRoute() { this.route.cancel(); }

  /** T: switch the hovered (or selected) machine to its other mode, or the mode of the one you're about to place. */
  toggleMode() {
    const w = this.world();
    const b0 = this.hover ? w.get(...this.hover) : undefined;
    const b = b0 && HAS_MODE.has(b0.type) ? b0 : this.selected && w.buildings.has(this.selected) && HAS_MODE.has(this.selected.type) ? this.selected : undefined;
    if (b && !this.tool) {
      w.toggleMode(b);
      this.hooks.onMode(`${TOOL_INFO[b.type as ToolId].label}: ${modeName(b.type, b.mode)}`);
      this.hooks.onEdit();
      return;
    }
    if (this.tool && HAS_MODE.has(TOOL_INFO[this.tool].type)) {
      this.placeMode[this.tool] = (this.placeMode[this.tool] ?? 0) ? 0 : 1;
      this.hooks.onMode(`NEXT ${TOOL_INFO[this.tool].label}: ${modeName(this.tool, this.placeMode[this.tool])}`);
      return;
    }
    if (b) { w.toggleMode(b); this.hooks.onMode(`${TOOL_INFO[b.type as ToolId].label}: ${modeName(b.type, b.mode)}`); this.hooks.onEdit(); return; }
    this.hooks.onDenied('NO ALTERNATE [T] OPTION');
  }

  /**
   * Q: copy whatever is under the cursor EXACTLY (v0.8): the same tool, the same facing, its T mode (A − B / B − A,
   * round down / up, +1 / −1, A‖B / B‖A). The next ones you place come out identical. On either end of a wormhole it
   * picks up the Wormhole facing the same way.
   */
  pipette(): boolean {
    if (!this.hover) return false;
    const w = this.world();
    const b = w.get(...this.hover);
    if (!b || b.type === 'hub' || b.type === 'well') { this.tool = null; return false; }
    const t: ToolId | undefined = b.type === 'wormout' ? 'wormhole' : TOOL_ORDER.find((id) => TOOL_INFO[id].type === b.type);
    if (!t) return false;
    this.tool = null;
    this.selectTool(t);
    if ((this.tool as ToolId | null) !== t) return false; // locked (e.g. a handicapped tool)
    this.rot = b.dir;
    if (HAS_MODE.has(b.type)) this.placeMode[t] = w.modeOf(b);
    const extra = HAS_MODE.has(b.type) ? ` · ${modeName(b.type, w.modeOf(b))}` : '';
    this.hooks.onMode(`COPIED ${TOOL_INFO[t].label}${extra}`);
    return true;
  }
}
