/**
 * The HUD: everything that is ordinary page UI rather than the factory canvas.
 * Goal card, side-goal card, toolbar, Pause / Clear board / Settings / Help buttons,
 * the status line, and the overlays (how to play, settings, level complete, confirm).
 */
import { Camera } from '../game/camera';
import type { Dir } from '../game/dirs';
import { getColorCap, legend as colorLegend } from '../game/numbers';
import { evaluate } from '../game/calc';
import { drawComponent, type ViewState } from '../game/render';
import type { Settings } from '../game/settings';
import { drawTokenShape } from '../game/sprites';
import type { GameMode, ToolId } from '../game/types';
import { fmtClock, SURVIVAL_BASE_COST, waveSpec, type DraftChoice, type SurvivalBest } from '../game/survival';
import { ALL_UNLOCKS, FLOW_WINDOW, STAGE_HOLD, TICK_HZ, TOOL_INFO, TOOL_ORDER, UPGRADES, World, tierLabel } from '../game/world';
import { DEFAULT_SANDBOX, LAST_STAGE, SANDBOX_PRESETS, SANDBOX_PRESET_LIST, STAGES, capFor, samePreset, type SandboxConfig } from '../game/board';
import { STATE_COLOR, fmt } from '../game/render';
import { lockSentence, lockText } from '../game/input';
import { makeWordmark, GLYPHS } from './wordmark';
import { CAT_FACE, artToScreen, splashLayout, type Rect } from './splashlayout';
import { confirmPos, touchBarLayout, type Box, type Insets } from './touchlayout';
import { RESULT_MS, TICKER_GAP, fitScale, tickerPlan, touchRowShown } from './cues122';
import { HOME_SCREEN_TIP, fullscreenSupport, goalBarInfo, isCompact, isFullscreen, isStandalone, toggleFullscreen } from './mobilehud';
import { fmtTime, type BestResult, type LevelScore } from '../game/score';

/** 1.1.1 title-screen background (public/splash/): WebM first, then MP4, plus a light poster. */
export const SPLASH_POSTER = '/numberz/splash/splash-poster.webp';
export const SPLASH_WEBM = '/numberz/splash/splash.webm';
export const SPLASH_MP4 = '/numberz/splash/splash.mp4';

export interface HudActions {
  selectTool(t: ToolId | null): void;
  toggleDelete(): void;
  togglePause(): void;
  clearFloor(): void;
  resetSave(): void;
  nextStage(): void;
  seed(): number;
  settingsChanged(): void;
  mode(): GameMode;
  playSandbox(cfg: SandboxConfig): void;
  backToStory(): void;
  edited(): void;
  /** Title screen: continue the story (or start a new one), continue the last sandbox, start/continue survival. */
  startStory(fresh: boolean): void;
  continueSandbox(): void;
  startSurvival(fresh: boolean): void;
  hasSave(mode: GameMode): string | null; // a short label like "STAGE 2 · L3", or null when there's no save
  survivalBest(): SurvivalBest;
  sound?(name: string): void;
  /** G / the ▾ button: fold or unfold the goals panel (saved in settings). */
  toggleGoals?(): void;
  toggleCorners?(): void;
  /** v0.8: undo the last edit (the UNDO button) and whether there is anything to undo. */
  undo?(): void;
  canUndo?(): boolean;
  /** Called when the title screen opens, so the current game is saved. */
  goingToMenu?(): void;
  /** v1.2 touch buttons: R, T, redo (+ whether there is anything to redo), and the tap-route ✓ / ✗. */
  rotate?(): void;
  toggleMode?(): void;
  redo?(): void;
  canRedo?(): boolean;
  confirmRoute?(): void;
  cancelRoute?(): void;
}

/** v1.2: what the HUD needs to show the floating ✓ / ✗ of a tap-route stream (screen box of its end square). */
export interface RouteHud { ready: boolean; valid: boolean; anchor: Box }

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

/** Extra resolution so HUD pictures stay sharp when the UI scale setting enlarges them. */
const HUD_RES = 1.5;
function tokenCanvas(v: number, px: number): HTMLCanvasElement {
  const dpr = (window.devicePixelRatio || 1) * HUD_RES;
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(px * dpr);
  c.style.width = c.style.height = `${px}px`;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  drawTokenShape(g, v, px / 2, px / 2, px * 0.36, true);
  return c;
}

/** Little toolbar icons, drawn with the same code as the floor so they match exactly. */
function toolIcon(tool: ToolId): HTMLCanvasElement {
  const px = 34;
  const dpr = (window.devicePixelRatio || 1) * HUD_RES;
  const c = document.createElement('canvas');
  c.width = c.height = px * dpr;
  c.style.width = c.style.height = `${px}px`;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  const cam = new Camera();
  cam.width = px; cam.height = px; cam.scale = px * 0.95; cam.x = 0.5; cam.y = 0.5;
  const info = TOOL_INFO[tool];
  if (info.type === 'belt') {
    g.strokeStyle = 'rgba(25,224,112,0.3)'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round';
    const path = () => { g.beginPath(); g.moveTo(4, 24); g.lineTo(13, 24); g.lineTo(21, 16); g.lineTo(21, 4); };
    path(); g.stroke();
    g.strokeStyle = '#19e070'; g.lineWidth = 1.6; path(); g.stroke();
    g.fillStyle = '#19e070'; g.beginPath(); g.arc(17, 20, 1.8, 0, 7); g.fill();
    return c;
  }
  const view: ViewState = { tool: null, rot: 0, deleteMode: false, hover: null, previews: false, time: 0, alpha: 0 };
  const fake = { type: info.type, x: 0, y: 0, dir: 0 as Dir, a: null, b: null, c: null, out: null, timer: 0, value: 0, outs: [] as Dir[], flash: -999, mode: 0, filters: [null, null, null], blocked: false };
  drawComponent(g, cam, new World(), fake, view, 1);
  return c;
}

export class Hud {
  root: HTMLElement;
  private actions: HudActions;
  private settings: Settings;
  private statusMsg!: HTMLElement;
  private statusMeta!: HTMLElement;
  private statusTrack!: HTMLElement;
  private statusEl!: HTMLElement;
  private statusClone: HTMLElement | null = null;
  private reducedMotion: MediaQueryList | null = null;
  private lastTickerKey = '';
  get tickerOn(): boolean { return this.statusEl?.classList.contains('ticker') ?? false; }
  private goalCard!: HTMLElement;
  private sideCard!: HTMLElement;
  private pauseBtn!: HTMLButtonElement;
  private toolBtns = new Map<ToolId | 'delete', HTMLButtonElement>();
  private toolTip!: HTMLElement;
  private overlay: HTMLElement | null = null;
  private overlayKind = '';
  private toasts!: HTMLElement;
  private lastGoalKey = '';
  private lastSideKey = '';
  private lastToolKey = '';
  private tipEl!: HTMLElement;
  private alertEl!: HTMLElement;
  private alertTimer = 0;
  private navEl!: HTMLElement;
  private toolbarEl!: HTMLElement;
  private splashEl: HTMLElement | null = null;
  private onNavClose: (() => void) | null = null;
  /** The world the HUD last drew (for tooltips that need unlock state). */
  private world: World | null = null;

  constructor(root: HTMLElement, actions: HudActions, settings: Settings) {
    this.root = root;
    this.actions = actions;
    this.settings = settings;
    this.build();
  }

  private build() {
    const brand = h('div', 'brand');
    brand.appendChild(makeWordmark('NUMBERZ', 4));
    brand.appendChild(h('div', 'sub', 'Math Matrix // BUILD 1.3.3'));
    this.root.appendChild(brand);

    // ---- top-right: buttons + goal
    const tr = h('div', 'topright');
    const row = h('div', 'btnrow');
    this.pauseBtn = this.button('PAUSE', () => this.actions.togglePause(), 'Pause / resume (Space)');
    row.append(
      this.pauseBtn,
      this.undoBtn = this.button('↶ UNDO', () => this.actions.undo?.(), 'Undo (Ctrl+Z) · Redo (Ctrl+Y)'),
      this.button('CLEAR BOARD', () => this.confirm('CLEAR BOARD?', 'Removes everything you built. (Glitches and CPU stay)', 'CLEAR', () => this.actions.clearFloor()), 'Remove everything you built'),
      this.button('SETTINGS', () => this.toggleSettings(), 'Text size, sound, rain, save, main menu'),
      this.button('HELP?', () => this.toggleHelp(), 'How to play (H)'),
      this.button('⌨ CONTROLS', () => this.toggleControls(), 'All keys and mouse controls'),
    );
    tr.appendChild(row);
    this.goalCard = h('div', 'card goal');
    this.sideCard = h('div', 'card side');
    tr.append(this.goalCard, this.sideCard);
    this.root.appendChild(tr);

    // ---- v1.2.1 phones: one slim goal bar + a ☰ menu instead of the 6 buttons and the two panels (CSS html.compact)
    this.mbar = h('div', 'mbar');
    this.mGoal = h('button', 'mgoal');
    this.mGoal.setAttribute('aria-label', 'Goals: tap to show all');
    this.mGoal.addEventListener('click', () => { this.toggleGoalBar(); this.mGoal.blur(); });
    this.mMenuBtn = h('button', 'mmenubtn', '☰');
    this.mMenuBtn.setAttribute('aria-label', 'Menu');
    this.mMenuBtn.addEventListener('click', () => { this.toggleMenu(); this.mMenuBtn.blur(); });
    this.mbar.append(this.mGoal, this.mMenuBtn);
    this.mPanel = h('div', 'mpanel');
    this.mMenu = h('div', 'mmenu');
    const mi = (label: string, fn: () => void, cls = '') => {
      const b = h('button', `btn mitem ${cls}`, label);
      b.addEventListener('click', () => { this.closeMenu(); fn(); b.blur(); });
      this.mMenu.appendChild(b);
      return b;
    };
    this.mPause = mi('PAUSE', () => this.actions.togglePause(), 'mpause');
    mi('SETTINGS', () => this.toggleSettings(), 'msettings');
    mi('HELP?', () => this.toggleHelp(), 'mhelp');
    mi('⌨ CONTROLS', () => this.toggleControls(), 'mcontrols');
    this.mFs = mi('⛶ FULL SCREEN', () => { void this.fullscreen(); }, 'mfs');
    mi('CLEAR BOARD', () => this.confirm('CLEAR BOARD?', 'Removes everything you built. (Glitches and CPU stay)', 'CLEAR', () => this.actions.clearFloor()), 'mclear danger');
    this.root.append(this.mbar, this.mPanel, this.mMenu);
    // a tap anywhere outside the open menu closes it (and does nothing else: the board does not get that tap)
    document.addEventListener('pointerdown', (e) => {
      if (!this.menuOpen) return;
      const t = e.target as Node | null;
      if (t && (this.mMenu.contains(t) || this.mMenuBtn.contains(t))) return;
      this.closeMenu();
      e.stopPropagation(); e.preventDefault();
    }, true);
    const fsSync = () => { this.mFs.textContent = isFullscreen(document) ? '⛶ EXIT FULL SCREEN' : '⛶ FULL SCREEN'; requestAnimationFrame(() => this.fitToolbar()); };
    document.addEventListener('fullscreenchange', fsSync);
    document.addEventListener('webkitfullscreenchange', fsSync);

    // ---- toolbar
    const bar = h('div', 'toolbar');
    for (const t of TOOL_ORDER) {
      const info = TOOL_INFO[t];
      const b = h('button', 'tool');
      b.dataset.tool = t;
      b.appendChild(toolIcon(t));
      b.appendChild(h('span', 'tl', info.label));
      b.appendChild(h('span', 'tk', info.key));
      b.appendChild(h('span', 'cost', ''));
      b.appendChild(h('span', 'lock', ''));
      b.addEventListener('click', () => { this.actions.selectTool(t); b.blur(); this.touchTip(t); });
      b.addEventListener('mouseenter', () => { if (!this.touchMode) this.showTip(t); });
      b.addEventListener('mouseleave', () => { if (!this.touchMode) this.showTip(null); });
      this.toolBtns.set(t, b);
      bar.appendChild(b);
    }
    const del = h('button', 'tool del');
    del.innerHTML = '<span class="xicon">✕</span><span class="tl">DELETE</span><span class="tk">DEL</span>';
    del.addEventListener('click', () => { this.actions.toggleDelete(); del.blur(); this.touchTip('delete'); });
    del.addEventListener('mouseenter', () => { if (!this.touchMode) this.showTip('delete'); });
    del.addEventListener('mouseleave', () => { if (!this.touchMode) this.showTip(null); });
    this.toolBtns.set('delete', del);
    bar.appendChild(del);
    this.toolTip = h('div', 'tooltip');
    this.root.appendChild(this.toolTip);
    const toolwrap = h('div', 'toolwrap');
    toolwrap.appendChild(bar);
    this.toolbarEl = bar;
    this.root.appendChild(toolwrap);
    window.addEventListener('resize', () => this.fitToolbar());
    requestAnimationFrame(() => this.fitToolbar());

    // ---- v1.2: on-screen touch buttons (touch devices only) + the floating ✓ / ✗ of a tap-route stream
    this.touchBar = h('div', 'touchbar');
    const tb = (cls: string, html: string, title: string, fn: () => void) => {
      const b = h('button', `tbtn ${cls}`, html);
      b.title = title;
      b.addEventListener('click', (e) => { fn(); (e.currentTarget as HTMLElement).blur(); });
      this.touchBar.appendChild(b);
      return b;
    };
    tb('rot', '<b>⟳</b><small>ROTATE</small>', 'Rotate (R)', () => this.actions.rotate?.());
    tb('tmode', '<b>T</b><small>SWAP</small>', 'T: switch the A / B order or +1 / −1', () => this.actions.toggleMode?.());
    this.tDel = tb('tdel', '<b>✕</b><small>DELETE</small>', 'Delete mode: tap a building to remove it', () => this.actions.toggleDelete());
    this.tUndo = tb('tundo', '<b>↶</b><small>UNDO</small>', 'Undo', () => this.actions.undo?.());
    this.tRedo = tb('tredo', '<b>↷</b><small>REDO</small>', 'Redo', () => this.actions.redo?.());
    this.touchBar.style.display = 'none';
    this.root.appendChild(this.touchBar);
    this.confirmEl = h('div', 'routeconfirm', '<button class="tbtn ok" aria-label="Build this stream"><b>✓</b></button><button class="tbtn no" aria-label="Cancel this stream"><b>✗</b></button>');
    this.confirmEl.style.display = 'none';
    this.confirmEl.querySelector('.ok')!.addEventListener('click', (e) => { this.actions.confirmRoute?.(); (e.currentTarget as HTMLElement).blur(); });
    this.confirmEl.querySelector('.no')!.addEventListener('click', (e) => { this.actions.cancelRoute?.(); (e.currentTarget as HTMLElement).blur(); });
    this.root.appendChild(this.confirmEl);
    this.safeProbe = h('div', 'safeprobe');
    this.root.appendChild(this.safeProbe);
    this.topRightEl = tr;
    this.brandEl = brand;
    // no page pinch-zoom / long-press menu over the game (iOS Safari ignores user-scalable=no)
    for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);

    // ---- first-time tip: a big centered panel (does not block play)
    this.tipEl = h('div', 'tipbox');
    this.tipEl.style.display = 'none';
    this.root.appendChild(this.tipEl);

    // ---- big center alert (refused raw numbers, the "99 is the max" notice)
    this.alertEl = h('div', 'alert');
    this.alertEl.style.display = 'none';
    this.root.appendChild(this.alertEl);

    // ---- first-time navigation note
    this.navEl = h('div', 'navnote', '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <b>Wheel</b> zoom · <kbd>F</kbd> back to CPU</span><button class="x" aria-label="Close">✕</button>');
    this.navEl.style.display = 'none';
    this.navEl.querySelector('.x')!.addEventListener('click', () => { this.hideNavNote(); this.onNavClose?.(); });
    this.root.appendChild(this.navEl);

    // ---- toasts + status line
    this.toasts = h('div', 'toasts');
    this.root.appendChild(this.toasts);
    const status = h('div', 'status');
    this.statusMsg = h('span', 'msg');
    this.statusMeta = h('span', 'meta');
    this.statusTrack = h('div', 'strack');
    this.statusTrack.append(this.statusMsg, this.statusMeta);
    status.appendChild(this.statusTrack);
    this.statusEl = status;
    if (typeof matchMedia === 'function') {
      this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion.addEventListener?.('change', () => { this.lastTickerKey = ''; });
    }
    window.addEventListener('resize', () => { this.lastTickerKey = ''; });
    this.root.appendChild(status);
    // touch devices: a coarse pointer, or the first touch anywhere
    if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) this.enableTouch();
    window.addEventListener('touchstart', () => this.enableTouch(), { passive: true, once: true });
  }

  private button(label: string, fn: () => void, title = ''): HTMLButtonElement {
    const b = h('button', 'btn', label);
    b.title = title;
    b.addEventListener('click', (e) => { fn(); (e.currentTarget as HTMLElement).blur(); });
    return b;
  }

  // ================================================================ v1.2.1 phone layout: ☰ menu + slim goal bar
  /** touch + a phone-size screen (see isCompact): the compact layout is on */
  compact = false;
  menuOpen = false;
  goalBarOpen = false;
  private mbar!: HTMLElement;
  private mGoal!: HTMLButtonElement;
  private mMenuBtn!: HTMLButtonElement;
  private mMenu!: HTMLElement;
  private mPanel!: HTMLElement;
  private mPause!: HTMLButtonElement;
  private mFs!: HTMLButtonElement;
  private lastBarKey = '';
  /** Switch the phone layout on / off (on resize and when touch shows up). The two cards move into the goal panel. */
  private setCompact(on: boolean) {
    if (on === this.compact) return;
    this.compact = on;
    document.documentElement.classList.toggle('compact', on);
    if (on) this.mPanel.append(this.goalCard, this.sideCard);
    else { this.topRightEl.append(this.goalCard, this.sideCard); this.closeMenu(); this.goalBarOpen = false; this.mPanel.classList.remove('open'); }
    this.lastGoalKey = this.lastSideKey = this.lastBarKey = '';
  }
  toggleMenu() { if (this.menuOpen) this.closeMenu(); else this.openMenu(); }
  openMenu() {
    if (this.goalBarOpen) this.toggleGoalBar();
    this.menuOpen = true;
    this.mMenu.classList.add('open');
    this.mMenuBtn.classList.add('on');
    this.actions.sound?.('click');
  }
  closeMenu() { this.menuOpen = false; this.mMenu?.classList.remove('open'); this.mMenuBtn?.classList.remove('on'); }
  /** Tap the goal bar: the full goal list + corners drop down; tap again to fold them away. */
  toggleGoalBar() {
    this.closeMenu();
    this.goalBarOpen = !this.goalBarOpen;
    this.mPanel.classList.toggle('open', this.goalBarOpen);
    this.mGoal.classList.toggle('on', this.goalBarOpen);
    this.lastBarKey = '';
    this.actions.sound?.('click');
    this.layoutMobilePanel();
  }
  /** ☰ → FULL SCREEN: the Fullscreen API where there is one, else (iPhone Safari) the Add to Home Screen tip. */
  async fullscreen() {
    const r = await toggleFullscreen(document, document.documentElement);
    if (r === 'unsupported') this.showTipBox('FULL SCREEN', `<p>${HOME_SCREEN_TIP}</p>`, () => {});
    return r;
  }
  /** The expanded goal panel stays above the touch buttons and scrolls if it is taller. */
  private layoutMobilePanel() {
    if (!this.compact) return;
    const top = this.mbar.getBoundingClientRect().bottom + 6;
    const tbTop = this.touchBar.style.display !== 'none' ? this.touchBar.getBoundingClientRect().top : this.toolbarEl.getBoundingClientRect().top;
    this.mPanel.style.top = `${top}px`;
    this.mPanel.style.maxHeight = `${Math.max(120, tbTop - 8 - top)}px`;
  }

  // ================================================================ v1.2 touch
  touchMode = false;
  private touchBar!: HTMLElement;
  private tDel!: HTMLButtonElement;
  private tUndo!: HTMLButtonElement;
  private tRedo!: HTMLButtonElement;
  private confirmEl!: HTMLElement;
  private safeProbe!: HTMLElement;
  private topRightEl!: HTMLElement;
  private brandEl!: HTMLElement;
  private touchTipTimer = 0;
  /** Touch device found: show the touch buttons, bigger tap targets, touch help text. */
  enableTouch() {
    if (this.touchMode) return;
    this.touchMode = true;
    document.documentElement.classList.add('touch');
    this.touchBar.style.display = 'flex';
    this.navEl.querySelector('span')!.innerHTML = '<b>Drag</b> to move · <b>Pinch</b> to zoom';
    // the FULL SCREEN item: hidden when already a Home Screen app; otherwise the API or the Home Screen tip
    if (isStandalone(window)) this.mFs.style.display = 'none';
    this.mFs.dataset.fs = fullscreenSupport(document, document.documentElement);
    requestAnimationFrame(() => this.fitToolbar());
  }
  /** On touch there is no hover: a tapped tool shows its tooltip for a moment. */
  private touchTip(t: ToolId | 'delete') {
    if (!this.touchMode) return;
    this.showTip(t);
    clearTimeout(this.touchTipTimer);
    this.touchTipTimer = window.setTimeout(() => this.showTip(null), 2200);
  }
  private safeInsets(): Insets {
    const cs = getComputedStyle(this.safeProbe);
    const n = (v: string) => parseFloat(v) || 0;
    return { l: n(cs.paddingLeft), r: n(cs.paddingRight), t: n(cs.paddingTop), b: n(cs.paddingBottom) };
  }
  private boxOf(e: Element): Box { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }
  /** Boxes the touch bar and ✓ / ✗ must keep clear of: the top-right buttons and panels. */
  private panelBoxes(): Box[] {
    if (this.compact) return [this.boxOf(this.mbar)];
    return [...this.topRightEl.children].filter((e) => (e as HTMLElement).offsetParent !== null && (e as HTMLElement).style.display !== 'none').map((e) => this.boxOf(e));
  }
  /** Place the touch bar (portrait or landscape) clear of the toolbar, the panels and the safe areas. */
  layoutTouch() {
    if (!this.touchMode) return;
    const L = touchBarLayout(window.innerWidth, window.innerHeight, this.touchBar.children.length, this.boxOf(this.toolbarEl), this.panelBoxes(), this.safeInsets(), this.compact);
    const st = this.touchBar.style;
    st.left = `${L.left}px`; st.top = `${L.top}px`;
    // tooltips and the nav note sit just above whatever is lowest: the touch bar row or the toolbar
    const tb = this.toolbarEl.getBoundingClientRect().top;
    const floor = L.dir === 'row' && L.top < tb ? L.top : tb;
    document.documentElement.style.setProperty('--tclear', `${Math.max(0, Math.round(window.innerHeight - floor + 8))}px`);
    st.flexDirection = L.dir === 'row' ? 'row' : 'column';
    st.gap = `${L.gap}px`;
    this.touchBar.style.setProperty('--tsz', `${L.size}px`);
    this.touchBar.style.setProperty('--tsh', `${L.bh}px`);
    this.touchBar.classList.toggle('short', L.bh < L.size);
    this.touchBar.dataset.layout = JSON.stringify({ dir: L.dir, size: L.size, bh: L.bh, fits: L.fits });
    this.layoutMobilePanel();
  }
  /** The floating ✓ / ✗ beside the planned stream's end square. */
  private layoutConfirm(r: RouteHud | null | undefined) {
    const show = !!r && r.ready && !this.modalOpen;
    if (!show) { if (this.confirmEl.style.display !== 'none') this.confirmEl.style.display = 'none'; return; }
    this.confirmEl.style.display = 'flex';
    const ok = this.confirmEl.querySelector('.ok') as HTMLButtonElement;
    ok.disabled = !r!.valid;
    ok.classList.toggle('off', !r!.valid);
    const w = this.confirmEl.offsetWidth || 120, hgt = this.confirmEl.offsetHeight || 52;
    const avoid = [this.boxOf(this.toolbarEl), ...this.panelBoxes()];
    if (this.touchMode) avoid.push(this.boxOf(this.touchBar));
    const p = confirmPos(r!.anchor, w, hgt, window.innerWidth, window.innerHeight, avoid, this.safeInsets());
    this.confirmEl.style.left = `${p.left}px`;
    this.confirmEl.style.top = `${p.top}px`;
  }

  private showTip(t: ToolId | 'delete' | null) {
    if (!t) { this.toolTip.style.display = 'none'; return; }
    let txt = t === 'delete' ? '<b>DELETE</b> [Del] or Shift + right-click: a whole stream.' : `<b>${TOOL_INFO[t].label}</b> [${TOOL_INFO[t].key}] ${TOOL_INFO[t].desc}`;
    if (this.touchMode) {
      if (t === 'delete') txt = '<b>DELETE</b> Tap a building to remove it. Hold a stream ½ s to remove all of it. Tap DELETE again to stop.';
      else if (t === 'belt') txt = '<b>STREAM</b> Moves numbers. Tap a start, tap an end, then ✓. Start on a glitch to pull.';
      else txt += ' <span class="dim">Tap a square to place.</span>';
    }
    if (t !== 'delete' && this.world) {
      if (!this.world.isUnlocked(t)) {
        txt += this.world.sandbox?.disabled.includes(t)
          ? '<br><span class="warn">OFF in this sandbox.</span>'
          : this.world.mode === 'survival'
          ? `<br><span class="warn">LOCKED · Unlock in Survival draft (${SURVIVAL_BASE_COST[t]} pts)</span>`
          : `<br><span class="warn">LOCKED: ${lockSentence(t)}</span>`;
      } else if (this.world.mode === 'survival' && t !== 'belt') {
        const cost = this.world.toolCost(t);
        const free = this.world.freeCount(t);
        txt += free > 0
          ? `<br><span class="ok">SURVIVAL: ${free} FREE USE${free > 1 ? 'S' : ''} (then ${cost} pt${cost === 1 ? '' : 's'})</span>`
          : `<br><span class="${this.world.canAfford(t) ? 'dim' : 'warn'}">SURVIVAL COST: ${cost} PT${cost === 1 ? '' : 'S'}</span>`;
      }
    }
    this.toolTip.innerHTML = txt;
    this.toolTip.style.display = 'block';
  }


  /**
   * v1.2.2 phones: the bottom status line scrolls sideways like a stock ticker when it is wider than the screen.
   * The line (message + SANDBOX · NUMBERS · ZOOM · FPS) is repeated after a gap so the scroll loops smoothly.
   * Reduced motion: no scrolling; the text shrinks until it fits. Other layouts are unchanged.
   */
  private updateTicker(meta: string, msg: string) {
    if (!this.statusEl) return;
    const track = this.statusTrack;
    const reduced = !!this.reducedMotion?.matches;
    if (!this.compact) {
      if (this.statusEl.classList.contains('ticker') || this.statusClone || track.style.fontSize) this.clearTicker();
      return;
    }
    // measure at the normal size (scrollWidth ignores the font size, so a shrunk line measures the same)
    const cs = getComputedStyle(this.statusEl);
    const avail = this.statusEl.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const content = this.statusMsg.scrollWidth + this.statusMeta.scrollWidth + 18;
    const key = `${meta}|${msg}|${avail}|${reduced}|${content}`;
    if (key === this.lastTickerKey) return;
    this.lastTickerKey = key;
    track.style.fontSize = ''; track.style.whiteSpace = ''; track.style.flexWrap = ''; track.style.justifyContent = '';
    document.documentElement.style.removeProperty('--stath');
    const plan = tickerPlan(content, avail, this.compact, reduced);
    if (plan.on) {
      if (!this.statusClone) {
        this.statusClone = track.cloneNode(true) as HTMLElement;
        this.statusClone.classList.add('clone');
        this.statusClone.setAttribute('aria-hidden', 'true');
        this.statusEl.appendChild(this.statusClone);
      } else {
        // keep the repeat's text the same as the line
        const m = this.statusClone.querySelector('.msg')!, t = this.statusClone.querySelector('.meta')!;
        if (m.innerHTML !== this.statusMsg.innerHTML) m.innerHTML = this.statusMsg.innerHTML;
        m.className = this.statusMsg.className;
        if (t.textContent !== this.statusMeta.textContent) t.textContent = this.statusMeta.textContent;
      }
      this.statusEl.classList.add('ticker');
      this.statusEl.style.setProperty('--tk', `${plan.shift}px`);
      this.statusEl.style.setProperty('--tkg', `${TICKER_GAP}px`);
      this.statusEl.style.setProperty('--tkd', `${plan.dur.toFixed(2)}s`);
      track.style.marginRight = `${TICKER_GAP}px`;
    } else {
      this.statusEl.classList.remove('ticker');
      this.statusClone?.remove(); this.statusClone = null;
      track.style.marginRight = '';
      if (reduced && content > avail) {
        // shrink to fit, keeping the proportions
        const k = fitScale(content, avail);
        track.style.fontSize = `${(k * 100).toFixed(1)}%`;
        track.style.whiteSpace = ''; track.style.flexWrap = '';
        if (k <= 0.6 && content * 0.6 > avail) {
          // too long even shrunk: keep it readable and let it wrap onto more lines (message, then the numbers line)
          const wide = Math.max(this.statusMsg.scrollWidth, this.statusMeta.scrollWidth);
          const k2 = Math.max(0.7, Math.min(1, avail / Math.max(1, wide)));
          track.style.fontSize = k2 < 1 ? (k2 * 100).toFixed(1) + '%' : '';
          track.style.whiteSpace = 'normal';
          track.style.flexWrap = 'wrap';
          track.style.justifyContent = 'center';
        }
        const hgt = this.statusEl.getBoundingClientRect().height - (parseFloat(getComputedStyle(this.statusEl).paddingBottom) || 0);
        if (hgt > 27 * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1)) document.documentElement.style.setProperty('--stath', hgt.toFixed(1) + 'px');
        this.layoutTouch();
      }
    }
  }
  private clearTicker() {
    this.statusEl.classList.remove('ticker');
    this.statusClone?.remove(); this.statusClone = null;
    this.statusTrack.style.marginRight = '';
    this.statusTrack.style.fontSize = '';
    this.statusTrack.style.whiteSpace = '';
    this.statusTrack.style.flexWrap = '';
    this.statusTrack.style.justifyContent = '';
    this.lastTickerKey = '';
  }

  // ================================================================ per-frame update
  private undoBtn!: HTMLButtonElement;
  update(w: World, s: { tool: ToolId | null; deleteMode: boolean; paused: boolean; status: string; statusClass: string; meta: string; route?: RouteHud | null; selected?: boolean }) {
    this.world = w;
    this.layoutConfirm(s.route);
    if (this.touchMode) {
      this.layoutTouch();
      this.tDel.classList.toggle('on', s.deleteMode);
      this.tUndo.classList.toggle('off', !(this.actions.canUndo?.() ?? false));
      this.tRedo.classList.toggle('off', !(this.actions.canRedo?.() ?? false));
    }
    // v1.2.2 phones: the touch row hides while nothing is selected
    if (this.touchMode) {
      const sel = !!s.selected;
      const show = touchRowShown(this.compact, s.tool, s.deleteMode, sel);
      const want = show ? 'flex' : 'none';
      if (this.touchBar.style.display !== want) { this.touchBar.style.display = want; this.layoutTouch(); }
    }
    this.updateTicker(s.meta, s.status);
    this.pauseBtn.textContent = s.paused ? 'RESUME' : 'PAUSE';
    this.pauseBtn.classList.toggle('on', s.paused);
    if (this.compact) {
      const pl = s.paused ? 'RESUME' : 'PAUSE';
      if (this.mPause.textContent !== pl) this.mPause.textContent = pl;
      this.mMenuBtn.classList.toggle('paused', s.paused);
      const g = goalBarInfo(w, LAST_STAGE, STAGE_HOLD);
      const bk = `${this.goalBarOpen}:${g.label}:${g.clock ?? ''}:${g.pts ?? ''}:${g.live}/${g.n}:${g.states.join()}:${g.target}`;
      if (bk !== this.lastBarKey) {
        this.lastBarKey = bk;
        const dots = g.states.map((st) => `<i class="gdot" style="background:${STATE_COLOR[st]}"></i>`).join('');
        const survSpan = g.clock !== undefined ? `<span class="sclk${g.clockWarn ? ' warn' : ''}">${g.clock}</span><span class="spts">${g.pts}P</span>` : '';
        this.mGoal.innerHTML = `<span class="gl">${g.label}</span>${survSpan}<span class="gc">${g.live}/${g.n}</span><span class="gdots">${dots}</span><span class="gt">${g.target}</span><span class="gchev">${this.goalBarOpen ? '▴' : '▾'}</span>`;
      }
    }
    const can = this.actions.canUndo?.() ?? false;
    if (this.undoBtn.classList.contains('off') === can) this.undoBtn.classList.toggle('off', !can);
    const msgHtml = `${s.status}<span class="cursor"></span>`;
    if (this.statusMsg.innerHTML !== msgHtml) this.statusMsg.innerHTML = msgHtml;
    this.statusMsg.className = `msg ${s.statusClass}`;
    if (this.statusMeta.textContent !== s.meta) this.statusMeta.textContent = s.meta;

    // goal card: the stage checklist (G or the ▾ button folds the whole goals panel to a thin bar)
    const folded = this.compact ? false : this.settings.goalsCollapsed; // phones: the goal bar folds instead
    const sClk = w.mode === 'survival' && w.survival ? `${Math.ceil(w.survival.clockSec)}:${w.survival.points}:${w.survival.endless}` : '';
    const gk = `${this.compact}:${folded}:${w.mode}:${sClk}:${w.cornersOn}:${w.stage}:${w.reached}:${w.liveNow.join()}:${w.allDone}:${w.stageComplete}:${Math.floor(w.holdTicks / 15)}`;
    const goalsDirty = gk !== this.lastGoalKey;
    if (goalsDirty) {
      this.lastGoalKey = gk;
      this.goalCard.innerHTML = '';
      const n = w.levelCount;
      const live = w.liveNow.filter(Boolean).length;
      const fold = `<button class="fold" title="${folded ? 'Show goals (G)' : 'Fold goals (G)'}" aria-label="Fold goals">${folded ? '▸' : '▾'}</button>`;
      const head = h('div', 'cardhead', folded
        ? `<span>${fold}${w.allDone ? 'DONE' : w.mode === 'survival' ? `WAVE ${w.stage}` : w.mode === 'sandbox' ? 'SANDBOX' : `STAGE ${w.stage}/${LAST_STAGE}`}</span><span class="dim">${live}/${n}</span>`
        : w.allDone
        ? `<span>${fold}STORY COMPLETE</span><span class="dim">FREE BUILD</span>`
        : w.mode === 'survival' ? `<span>${fold}${w.survival?.endless ? 'ENDLESS · ' : 'SURVIVAL · '}WAVE ${w.stage}</span><span class="dim">${live}/${n} LIVE</span>`
        : w.mode === 'sandbox' ? `<span>${fold}SANDBOX · ${w.hub.size}×${w.hub.size} CPU</span><span class="dim">${live}/${n} LIVE</span>`
        : `<span>${fold}STAGE ${w.stage}/${LAST_STAGE} · ${STAGES[w.stage - 1].name}</span><span class="dim">${live}/${n} LIVE</span>`);
      head.style.cursor = 'pointer';
      head.addEventListener('click', () => (this.compact ? this.toggleGoalBar() : this.actions.toggleGoals?.()));
      this.goalCard.appendChild(head);
      if (w.mode === 'survival' && w.survival) {
        const warn = w.survival.clockSec < 20;
        const sbar = h('div', 'survbar', `<span class="sclk${warn ? ' warn' : ''}">⏱ ${fmtClock(w.survival.clockSec)}</span><span class="spts">⚡ ${w.survival.points} PTS</span>`);
        this.goalCard.appendChild(sbar);
      }
      this.goalCard.classList.toggle('folded', folded);
      if (folded) {
        // folded: just a thin bar with one dot per level (live / build / locked)
        const dots = h('div', 'folddots');
        for (let i = 0; i < n; i++) { const d = h('span', 'fdot'); d.style.background = STATE_COLOR[w.levelState(i)]; dots.appendChild(d); }
        head.querySelector('.dim')!.after(dots);
      }
    }
    if (goalsDirty && !folded) {
      const n = w.levelCount;
      const cur = w.current;
      const list = h('div', 'checklist' + (n > 6 ? ' compact' : ''));
      for (let i = 0; i < n; i++) {
        const st = w.levelState(i);
        const row = h('div', `crow ${st}${i === cur ? ' cur' : ''}`);
        const pin = w.pins[i];
        row.appendChild(h('span', 'cl', `L${i + 1}`));
        if (st === 'locked') row.appendChild(h('span', 'qmark', '?'));
        else row.appendChild(tokenCanvas(w.goals[i], n > 6 ? 22 : 28));
        const label = st === 'locked' ? 'locked' : `${fmt(w.goals[i])} → ${['top', 'right', 'bottom', 'left'][pin.side]} pin`;
        row.appendChild(h('span', 'ct', label));
        const chip = { live: 'LIVE', build: 'BUILD', broken: 'BROKEN', locked: 'LOCKED' }[st];
        const c = h('span', 'chip', chip);
        c.style.color = STATE_COLOR[st];
        c.style.borderColor = STATE_COLOR[st];
        row.appendChild(c);
        list.appendChild(row);
      }
      this.goalCard.appendChild(list);
      let hint = '';
      if (w.allDone) hint = w.mode === 'sandbox' ? 'Sandbox cleared! Keep building, or start a new one from Settings → MAIN MENU.' : 'Story complete! Keep building, or try Sandbox (Settings → MAIN MENU).';
      else if (cur === -1) hint = `All live. Hold ${STAGE_HOLD} s to finish the stage.`;
      else if (w.levelState(cur) === 'broken') hint = `L${cur + 1} broke. Reconnect it to continue.`;
      else if (w.hints[cur]) hint = w.hints[cur];
      else if (w.mode === 'sandbox') hint = cur === 0 ? `Make ${fmt(w.goals[0])} with any tools and send it to pin L1.` : `Keep earlier streams live while you build L${cur + 1}.`;
      else if (w.mode === 'survival') hint = `Clear L${cur + 1} for +${waveSpec(w.stage).pointBonus} pts, +${waveSpec(w.stage).timeBonus}s, and a 3-card draft. Deleting refunds points.`;
      if (hint) this.goalCard.appendChild(h('div', 'goaltxt', `<div class="hint">${hint}</div>`));
      if (cur === -1 && !w.allDone) {
        const bar = h('div', 'bar');
        const fill = h('div', 'fill');
        fill.style.width = `${Math.min(100, (w.holdTicks / (STAGE_HOLD * TICK_HZ)) * 100)}%`;
        fill.style.background = '#00ff66';
        bar.appendChild(fill);
        this.goalCard.appendChild(bar);
      }
    }
    // corner card: the four tool-unlock ladders, a panel of its own with its own fold button (v0.7). Hidden in a
    // sandbox where the tools were picked in setup (nothing to unlock there).
    const showSide = w.cornersShown;
    const cfold = this.compact ? false : this.settings.cornersCollapsed;
    this.sideCard.style.display = showSide ? '' : 'none';
    const sk = `${this.compact}:${cfold}:${w.mode}:${w.cornersOn}:${w.upTier.join()}:${w.upCount.join()}`;
    if (showSide && sk !== this.lastSideKey) {
      this.lastSideKey = sk;
      this.sideCard.innerHTML = '';
      this.sideCard.classList.toggle('folded', cfold);
      const cbtn = `<button class="fold cfold" title="${cfold ? 'Show corners' : 'Fold corners'}" aria-label="Fold corners">${cfold ? '▸' : '▾'}</button>`;
      const done = w.upTier.reduce((a, b) => a + b, 0);
      const chead = h('div', 'cardhead', `<span>${cbtn}CORNERS${cfold ? '' : ' · TOOL UNLOCKS'}</span><span class="dim">${!w.cornersOn ? 'OFF UNTIL L1' : cfold ? `${done}/12 TIERS` : 'IN ORDER'}</span>`);
      chead.style.cursor = 'pointer';
      chead.addEventListener('click', () => (this.compact ? this.toggleGoalBar() : this.actions.toggleCorners?.()));
      this.sideCard.appendChild(chead);
    }
    if (showSide && !cfold && sk === this.lastSideKey && this.sideCard.childElementCount === 1) {
      UPGRADES.tracks.forEach((tr, k) => {
        const tier = w.upgradeGoal(k);
        const maxed = w.upTier[k] >= tr.tiers.length;
        const row = h('div', 'urow' + (tier ? '' : ' off'));
        const next = tr.tiers[Math.min(w.upTier[k], tr.tiers.length - 1)];
        const what = maxed ? 'ALL UNLOCKED' : `${w.upCount[k]}/${next.count} × ${tierLabel(next)} → ${next.reward}`;
        row.innerHTML = `<span class="un">${tr.name}</span><span class="ut">${['', 'I', 'II', 'III'][w.upTier[k]] || '—'}</span><span class="ug">${what}</span>`;
        const bar = h('div', 'bar cyan thin');
        const fill = h('div', 'fill');
        fill.style.width = tier ? `${(w.upCount[k] / tier.count) * 100}%` : maxed ? '100%' : '0';
        bar.appendChild(fill);
        row.appendChild(bar);
        this.sideCard.appendChild(row);
      });
      this.sideCard.appendChild(h('div', 'goaltxt', `<div class="hint">${w.cornersOn ? 'Feed a corner its tool-made number to unlock tools.' : 'Finish L1 to wake the corners.'}</div>`));
    }
    // toolbar state
    const survKey = w.mode === 'survival' && w.survival ? `${w.survival.points}:${JSON.stringify(w.survival.discounts)}:${JSON.stringify(w.survival.freeUses)}` : '';
    const tk = `${w.mode}:${[...w.unlocks].join()}:${s.tool}:${s.deleteMode}:${w.sandbox?.disabled.join() ?? ''}:${survKey}`;
    if (tk !== this.lastToolKey) {
      this.lastToolKey = tk;
      for (const [t, b] of this.toolBtns) {
        if (t === 'delete') { b.classList.toggle('on', s.deleteMode); continue; }
        const unlocked = w.isUnlocked(t);
        b.classList.toggle('locked', !unlocked);
        b.classList.toggle('on', s.tool === t);
        const lockEl = b.querySelector('.lock') as HTMLElement;
        const costEl = b.querySelector('.cost') as HTMLElement;
        lockEl.textContent = unlocked ? '' : w.sandbox?.disabled.includes(t) ? 'OFF' : w.mode === 'survival' ? 'DRAFT' : lockText(t);
        if (w.mode === 'survival' && unlocked && t !== 'belt') {
          const free = w.freeCount(t);
          const cost = w.toolCost(t);
          costEl.textContent = free > 0 ? (free > 1 ? `FREE×${free}` : 'FREE') : `${cost}P`;
          costEl.classList.toggle('free', free > 0);
          b.classList.toggle('cant-afford', !w.canAfford(t));
        } else {
          costEl.textContent = '';
          costEl.classList.remove('free');
          b.classList.remove('cant-afford');
        }
      }
    }
  }

  /** UI scale (1 / 1.25 / 1.5): every HUD panel grows (CSS variable --ui). */
  setUiScale(k: number) { document.documentElement.style.setProperty('--ui', String(k)); this.fitToolbar(); }
  /** The toolbar grows with the UI size, but never wider than the window (16 tools in 0.5): CSS variable --tbs. */
  fitToolbar() {
    const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
    const natural = this.toolbarEl.offsetWidth; // layout width, before the scale transform
    const fit = natural ? (window.innerWidth - 24) / natural : ui;
    document.documentElement.style.setProperty('--tbs', String(Math.min(ui, fit)));
    this.setCompact(isCompact(this.touchMode, window.innerWidth, window.innerHeight));
    // v1.2: the top-right buttons + panels never run off a narrow (phone) screen; the logo steps aside if they would cover it
    if (this.topRightEl && !this.compact) {
      const trw = this.topRightEl.offsetWidth;
      const trs = trw ? Math.min(ui, (window.innerWidth - 28) / trw) : ui;
      document.documentElement.style.setProperty('--trs', String(trs));
      const brandW = this.brandEl.offsetWidth * ui;
      this.brandEl.style.visibility = 16 + brandW + 12 > window.innerWidth - 14 - trw * trs ? 'hidden' : '';
    }
    this.layoutTouch();
  }

  /** Pulsing highlight on the toolbar buttons a tip talks about. */
  setHighlight(tools: ToolId[]) {
    for (const [t, b] of this.toolBtns) b.classList.toggle('hl', tools.includes(t as ToolId));
  }

  /** A big message in the middle of the screen for a few seconds (optionally flashing the toolbar red). */
  centerAlert(html: string, kind: 'bad' | 'warn' = 'bad', ms = 4000, flashToolbar = false) {
    if (this.holdOr(() => this.centerAlert(html, kind, ms, flashToolbar))) return;
    this.alertEl.innerHTML = html;
    this.alertEl.className = `alert ${kind}`;
    this.alertEl.style.display = 'block';
    void this.alertEl.offsetWidth;
    this.alertEl.classList.add('in');
    clearTimeout(this.alertTimer);
    this.alertTimer = window.setTimeout(() => { this.alertEl.style.display = 'none'; }, ms);
    if (flashToolbar) {
      this.toolbarEl.classList.remove('flashbad');
      void this.toolbarEl.offsetWidth; // restart the animation
      this.toolbarEl.classList.add('flashbad');
    }
  }
  get alertOpen(): boolean { return this.alertEl.style.display !== 'none'; }
  get alertText(): string { return this.alertEl.textContent ?? ''; }

  showNavNote(onClose: () => void) {
    if (this.holdOr(() => this.showNavNote(onClose))) return;
    this.onNavClose = onClose; this.navEl.style.display = 'flex';
  }
  hideNavNote() { this.navEl.style.display = 'none'; }
  get navOpen(): boolean { return this.navEl.style.display !== 'none'; }

  toast(html: string, kind = '') {
    if (this.holdOr(() => this.toast(html, kind))) return;
    const t = h('div', `toast ${kind}`, html);
    this.toasts.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3200);
    while (this.toasts.children.length > 4) this.toasts.firstChild!.remove();
  }


  // ================================================================ v1.2.2: hold tips and popups during the opening draw-out
  private cineHold = false;
  private held: (() => void)[] = [];
  private heldResults: (() => void)[] = [];
  private tipHeldAside = false;
  get cinematicHeld(): boolean { return this.cineHold; }
  /** Start / end the hold. When it ends, everything that waited is shown, in order. */
  setCinematicHold(on: boolean) {
    if (on === this.cineHold) return;
    this.cineHold = on;
    if (on) {
      // tips / notes already on screen step aside and come back when the opening is over
      if (this.tipOpen && !this.tipHeldAside) {
        this.tipHeldAside = true;
        this.tipEl.style.display = 'none';
        const restore = () => { this.tipHeldAside = false; this.tipEl.style.display = 'block'; };
        this.tipRestores.add(restore);
        this.held.unshift(restore);
      }
      if (this.navOpen) {
        this.navEl.style.display = 'none';
        const cb = this.onNavClose;
        this.held.unshift(() => this.showNavNote(cb ?? (() => {})));
      }
      // a results card that is already showing steps aside until the opening is over (and comes back after it)
      if (this.resultEl && this.lastResult) {
        const [sc, res, title] = this.lastResult;
        this.hideResult();
        this.heldResults.push(() => this.showResult(sc, res, title));
      }
      return;
    }
    const q = this.held; this.held = [];
    for (const f of q) f();
    // results cards last, so they don't sit over a tip that was waiting too
    const rq = this.heldResults; this.heldResults = [];
    for (const f of rq) f();
  }
  private holdOr(f: () => void): boolean {
    if (!this.cineHold) return false;
    this.held.push(f);
    return true;
  }

  // ================================================================ overlays
  get modalOpen(): boolean { return !!this.splashEl || (!!this.overlay && this.overlayKind !== 'settings'); }
  get splashOpen(): boolean { return !!this.splashEl; }
  get overlayName(): string { return this.overlayKind; }
  get anyOverlay(): boolean { return !!this.overlay; }
  /** For Esc (see escAction in input.ts). */
  private get mandatoryOverlay(): boolean {
    return this.overlayKind === 'level' || this.overlayKind === 'draft' || this.overlayKind === 'survwin' || this.overlayKind === 'survover';
  }
  escInfo() {
    return { splash: !!this.splashEl, level: this.mandatoryOverlay, modal: this.modalOpen && !this.splashEl && !this.mandatoryOverlay,
      panel: this.overlayKind === 'settings' || this.tipOpen };
  }
  /** Esc: close Settings, else the tip (as if GOT IT was pressed). */
  closePanel() {
    if (this.overlayKind === 'settings') { this.closeOverlay(); return; }
    if (this.tipOpen) (this.tipEl.querySelector('.go') as HTMLButtonElement | null)?.click();
  }
  openSettings() { if (this.overlayKind !== 'settings') this.toggleSettings(); }

  // ================================================================ hidden calculator (cheat: the Konami code, v1.1)
  private calcKeys: ((e: KeyboardEvent) => void) | null = null;
  /**
   * A small calculator. Type or click; Enter (or =) works it out; Esc closes it. v1.1: tool buttons (^ n! ‖ SUM MIRROR
   * NEG +1 −1) that use the same math as the tools (calc.ts → toolmath.ts). The only hint in the game is the Help teaser.
   */
  showCalc() {
    if (this.overlayKind === 'calc') { this.closeOverlay(); return; }
    const p = h('div', 'panel calc');
    const keys = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '⌫', '0', '.', '='];
    // [button label, what it types, tooltip with its keyboard key]
    const tools: [string, string, string][] = [
      ['^', '^', 'Exponent: 5^2 = 25 (key ^)'], ['n!', '!', 'Factorial: 4! = 24 (key !)'], ['‖', '‖', 'Combine: 4‖7 = 47 (key |)'], ['SUM', 'sum(', 'Sum: sum(99) = 9 (key S)'],
      ['MIRROR', 'mir(', 'Mirror: mir(37) = 73 (key M)'], ['NEG', 'neg(', 'Negate: neg(7) = −7 (key N)'], ['+1', 'inc(', '+1: inc(7) = 8 (key I)'], ['−1', 'dec(', '−1: dec(7) = 6 (key D)'],
    ];
    p.innerHTML = `<div class="ptitle">CALCULATOR <button class="x" aria-label="Close">✕</button></div>
      <div class="cdisp"><div class="cexpr"></div><div class="cres">0</div></div>
      <div class="ckeys ctools">${tools.map(([l, t, tip]) => `<button class="btn ck ct" data-k="${t}" title="${tip}">${l}</button>`).join('')}</div>
      <div class="ckeys">${keys.map((k) => `<button class="btn ck${k === '=' ? ' go' : ''}" data-k="${k}">${k}</button>`).join('')}</div>`;
    let expr = '';
    let res = '0';
    const show = () => { (p.querySelector('.cexpr') as HTMLElement).textContent = expr; (p.querySelector('.cres') as HTMLElement).textContent = res; };
    const out = (v: number) => (v < 0 ? `−${-v}` : String(v));
    const press = (k: string) => {
      if (k === 'C') { expr = ''; res = '0'; }
      else if (k === '⌫') expr = expr.replace(/(?:[a-z]+\(|.)$/, ''); // a tool like "sum(" goes in one press
      else if (k === '=') { const v = evaluate(expr); res = v === null ? 'ERROR' : out(v); if (v !== null) expr = out(v); }
      else expr += k;
      if (k !== '=' && k !== 'C') { const v = evaluate(expr); if (v !== null) res = out(v); }
      show();
    };
    p.querySelectorAll<HTMLButtonElement>('.ck').forEach((b) => b.addEventListener('click', () => { press(b.dataset.k!); b.blur(); }));
    p.querySelector('.x')!.addEventListener('click', () => this.closeOverlay());
    this.open('calc', p);
    const map: Record<string, string> = {
      '*': '×', x: '×', '/': '÷', '-': '−', '+': '+', '(': '(', ')': ')', '.': '.', ',': '.', backspace: '⌫', delete: 'C', enter: '=', '=': '=',
      '^': '^', '!': '!', '|': '‖', s: 'sum(', m: 'mir(', n: 'neg(', i: 'inc(', d: 'dec(',
    };
    this.calcKeys = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') return; // input.ts closes the panel
      if (e.ctrlKey || e.metaKey) return;
      const m = /^[0-9]$/.test(k) ? k : map[k];
      if (m) { e.preventDefault(); e.stopImmediatePropagation(); press(m); }
    };
    window.addEventListener('keydown', this.calcKeys, true);
    show();
  }

  closeOverlay(): boolean {
    if (!this.overlay) return false;
    if (this.mandatoryOverlay) return false; // must pick a button
    if (this.calcKeys) { window.removeEventListener('keydown', this.calcKeys, true); this.calcKeys = null; }
    this.overlay.remove();
    this.overlay = null;
    this.overlayKind = '';
    return true;
  }

  private open(kind: string, panel: HTMLElement, backdrop = true) {
    this.overlay?.remove();
    const wrap = h('div', backdrop ? 'overlay' : 'overlay nobg');
    wrap.appendChild(panel);
    if (backdrop) wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap && kind !== 'level') this.closeOverlay(); });
    this.root.appendChild(wrap);
    this.overlay = wrap;
    this.overlayKind = kind;
  }

  toggleHelp() {
    if (this.overlayKind === 'help') { this.closeOverlay(); return; }
    const p = h('div', 'panel help');
    const legend = colorLegend(getColorCap()).map(([t, c]) => `<span class="sw" style="color:${c};border-color:${c}">${t}</span>`).join('');
    p.innerHTML = `
      <div class="ptitle">HOW TO PLAY <button class="x" aria-label="Close">✕</button></div>
      <p class="lead"><b>Glitches</b> leak raw numbers. The <b>CPU</b> only takes tool-made numbers. Each level wants one number on its <b>pin</b>: get it flowing, and <b>keep it flowing</b>.</p>
      <ol>
        <li>Each glitch leaks one number. In Stage <b>N</b> it feeds <b>N</b> sides (sandbox: 4). On a new board each glitch draws its number as a stream: continue it, or ${this.touchMode ? 'tap <b>DELETE</b>, then hold a finger on the stream' : '<kbd>Shift</kbd> + right-click'} to delete it.</li>
        <li><b>Streams</b> [1]: ${this.touchMode ? 'tap a glitch, then a pin, then <b>✓</b> (tap squares in between to bend the route)' : 'drag from a glitch to a pin'}. Only the raw <b>0</b> in Stage 1 L1 goes in untouched; it switches the CPU on.</li>
        <li><b>Two-number tools</b> (+ × − ‖ ^): <b>A</b> in the left pin, <b>B</b> in the right (Add also takes <b>C</b> in the back). <kbd>T</kbd> flips the order. <b>Exponent</b> makes A<sup>B</sup> (5, 2 → 25). <b>One-number tools</b> (n! ↔ −x ±1 √) take it in the back; <b>Factorial</b> makes n! (4 → 24). A tool with no answer (a negative power, or n! of a negative) waits.</li>
        <li><b>Corners</b> unlock tools: feed a corner its number 5 / 10 / 15 times per tier, in order.</li>
        <li><b>99 is the max</b> (and −99 the lowest). Sandbox also has 999 and 9999 modes.</li>
        <li><b>Levels:</b> level N opens while levels 1…N−1 are <b style="color:#00ff66">LIVE</b> (right number in the last ${FLOW_WINDOW} s). Keep all live ${STAGE_HOLD} s to finish the stage.</li>
        <li><b>Wrong numbers</b> are refused and back up. A <b>Wormhole</b> jumps a stream 1–4 squares ahead, over other streams.</li>
      </ol>
      <div class="cols">
        <div>
          <div class="sub">READING A NUMBER</div>
          <div class="legend">${legend}</div>
          <div class="shapes"></div>
          <p class="small">Color = size: reds (most negative) → yellow (−1) → white 0 → greens → blues → purples (biggest). <b>Circle</b> = even, <b>square</b> = odd, <b>tick</b> = prime, <b>dashed</b> = negative. Raw glitch numbers flicker; tool-made ones are steady.</p>
        </div>
        <div>
          <div class="sub">SCORES</div>
          <p class="small">Each level is scored the first time it goes live: <b>time</b>, <b>parts</b> (your streams and tools feeding that pin) and <b>area</b> (the box around them). Par on two = ★★, on all three = ★★★. Bests are kept in this browser.</p>
          ${this.touchMode ? `<div class="sub">TOUCH</div>
          <p class="small touchhelp"><b>Drag</b> one finger to move, <b>pinch</b> to zoom. <b>Streams:</b> tap the start square, then the end square; tap squares in between to bend the route (tap a bend again to drop it), then <b>✓</b> to build or <b>✗</b> to cancel. A red route is blocked. <b>Tools:</b> tap one in the toolbar, then a square. Tap a machine to select it. The touch buttons: <b>⟳ ROTATE</b> (the machine you just placed or tapped), <b>T</b> (switch the order / +1 −1), <b>✕ DELETE</b> (then tap what to remove; hold a stream for half a second to remove all of it), <b>UNDO</b>, <b>REDO</b>.</p>` : ''}
          <div class="sub">CONTROLS</div>
          <p class="small">Every key is in <b>⌨ CONTROLS</b> (top right, or Settings). Handy ones: <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo, <kbd>Q</kbd> copy a tool exactly, <kbd>T</kbd> switch its mode, <kbd>R</kbd> rotate.</p>
          <button class="btn ctl">⌨ CONTROLS</button>
          <p class="small konami">Psst: there's a secret <b>“Konami code”</b> hidden in this game.</p>
        </div>
      </div>
      <div class="pfoot"><button class="btn go">GOT IT</button></div>`;
    // swap in real token pictures for the shape examples
    const shapes = p.querySelector('.shapes')!;
    shapes.innerHTML = '';
    for (const v of [4, 9, 7, 0, -7]) { const c = tokenCanvas(v, 38); c.title = `${v}`; shapes.appendChild(c); }
    shapes.appendChild(h('span', 'small', 'even · odd · prime · zero · negative'));
    p.querySelector('.x')!.addEventListener('click', () => this.closeOverlay());
    p.querySelector('.go')!.addEventListener('click', () => this.closeOverlay());
    p.querySelector('.ctl')!.addEventListener('click', () => { this.closeOverlay(); this.toggleControls(); });
    this.open('help', p);
  }

  /** v0.8: every hotkey and mouse control, grouped. Opened from the ⌨ CONTROLS button, Settings, or the help panel. */
  toggleControls() {
    if (this.overlayKind === 'controls') { this.closeOverlay(); return; }
    const p = h('div', 'panel controls');
    const row = (k: string, what: string) => `<tr><td>${k}</td><td>${what}</td></tr>`;
    const kb = (...ks: string[]) => ks.map((k) => `<kbd>${k}</kbd>`).join(' ');
    p.innerHTML = `
      <div class="ptitle">CONTROLS <button class="x" aria-label="Close">✕</button></div>
      <div class="cgrid">
        ${this.touchMode ? `<div class="touchkeys"><div class="sub">TOUCH</div><table class="keys">
          ${row('Drag · pinch', 'Move the view · zoom')}
          ${row('Stream: tap, tap', 'Start square, then end square: a route preview. Tap squares in between to bend it · ✓ builds · ✗ cancels')}
          ${row('Tool, then tap', 'Place it · tap the tool again to put it down · with no tool, tap a machine to select it')}
          ${row('⟳ · T · ✕', 'Rotate · switch the order (T) · delete mode (tap to remove one piece, hold ½ s on a stream to remove all of it)')}
          ${row('↶ · ↷', 'Undo · redo')}
        </table></div>` : ''}
        <div><div class="sub">TOOLS</div><table class="keys">
          ${row(kb('1', '2', '3', '4', '5'), '1 Stream · 2 Add · 3 Multiply · 4 Subtract · 5 Splitter')}
          ${row(kb('6', '7', '8', '9', '0'), '6 Repeater · 7 Wormhole · 8 Combine · 9 Mirror · 0 Exponent')}
          ${row(kb('M', 'N', 'B', 'V'), 'M Factorial · N Negate · B +1 / −1 · V Sum')}
          ${row(kb('Q'), 'Copy the tool under the cursor (same facing and T setting)')}
          ${row(kb('T'), 'Switch the A / B order (Subtract, Combine, Exponent) or +1 / −1')}
          ${row(kb('R'), 'Rotate (tool in hand, or the one under the cursor)')}
          ${row(`${kb('Delete')} / ${kb('Backspace')}`, 'Delete tool on / off')}
        </table></div>
        <div><div class="sub">BUILDING</div><table class="keys">
          ${row('Left drag', 'Draw streams (start on a glitch or tool) · place tools')}
          ${row('Right click / drag', 'Delete · on empty floor: drop the tool')}
          ${row(`${kb('Shift')} + right click`, 'Delete a whole stream')}
          ${row('Wormhole (7)', 'Click the entrance, then a lit square for the exit · deleting one end deletes both')}
          ${row('Click a machine', 'Select it (no tool held)')}
          ${row(`${kb('Ctrl')} + ${kb('Z')}`, 'Undo (up to 50 steps)')}
          ${row(`${kb('Ctrl')} + ${kb('Y')}`, `Redo (or ${kb('Ctrl')} + ${kb('Shift')} + ${kb('Z')})`)}
        </table></div>
        <div><div class="sub">CAMERA</div><table class="keys">
          ${row(`${kb('W', 'A', 'S', 'D')} / arrows`, 'Move the view')}
          ${row('Middle drag', 'Move the view (left drag too, with no tool)')}
          ${row(`Wheel · ${kb('+')} ${kb('−')}`, 'Zoom')}
          ${row(kb('F'), 'Back to the CPU')}
        </table></div>
        <div><div class="sub">OTHER</div><table class="keys">
          ${row(kb('Space'), 'Pause / resume')}
          ${row(kb('Esc'), 'Drop the tool · close a panel · open Settings')}
          ${row(kb('G'), 'Fold / unfold the goals')}
          ${row(kb('K'), 'Sound on / off')}
          ${row(kb('H'), 'How to play')}
        </table></div>
      </div>
      <div class="pfoot"><button class="btn go">GOT IT</button></div>`;
    p.querySelector('.x')!.addEventListener('click', () => this.closeOverlay());
    p.querySelector('.go')!.addEventListener('click', () => this.closeOverlay());
    this.open('controls', p);
  }

  // ================================================================ v0.8 results card (a level's stream went live)
  private resultEl: HTMLElement | null = null;
  private resultTimer = 0;
  get resultOpen(): boolean { return !!this.resultEl; }
  /** A small card (top left): this run vs your best and par for time, parts and area, and the stars. */
  showResult(sc: LevelScore, res: BestResult, title: string) {
    if (this.settings.goalPopups === false) return; // v1.2.3: goal popups turned off (card button or Settings)
    if (this.cineHold) { this.heldResults.push(() => this.showResult(sc, res, title)); return; }
    this.lastResult = [sc, res, title];
    this.hideResult();
    const el = h('div', 'card result');
    const star = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
    const line = (name: string, v: string, best: string, par: string, ok: boolean, isNew: boolean) =>
      `<tr><td>${name}</td><td class="${ok ? 'ok' : 'miss'}">${v}${isNew && !res.first ? ' <b class="nb">NEW</b>' : ''}</td><td>${best}</td><td class="dim">${par}</td></tr>`;
    el.innerHTML = `
      <div class="cardhead"><span>${title}</span><button class="x" aria-label="Close">✕</button></div>
      <div class="stars s${sc.stars}">${star(sc.stars)}</div>
      <table class="rt"><tr class="dim"><td></td><td>THIS RUN</td><td>BEST</td><td>PAR</td></tr>
        ${line('TIME', fmtTime(sc.time), fmtTime(res.best.time), fmtTime(sc.par.time), sc.time <= sc.par.time, res.isNew.time)}
        ${line('PARTS', String(sc.parts), String(res.best.parts), String(sc.par.parts), sc.parts <= sc.par.parts, res.isNew.parts)}
        ${line('AREA', String(sc.area), String(res.best.area), String(sc.par.area), sc.area <= sc.par.area, res.isNew.area)}
      </table>
      <div class="rfoot dim">${res.first ? 'FIRST CLEAR' : res.isNew.stars ? 'NEW BEST' : `BEST ${star(res.best.stars)}`} · PAR ON 2 = ★★ · ON 3 = ★★★</div>
      <div class="rhide"><button class="btn dontshow" title="Goal popups can be turned back on in Settings">DON'T SHOW AGAIN</button></div>`;
    el.querySelector('.x')!.addEventListener('click', () => this.hideResult());
    el.querySelector('.dontshow')!.addEventListener('click', () => {
      this.settings.goalPopups = false;
      this.actions.settingsChanged();
      this.hideResult();
      this.toast('GOAL POPUPS OFF · TURN THEM BACK ON IN SETTINGS');
    });
    this.root.appendChild(el);
    this.resultEl = el;
    this.resultTimer = window.setTimeout(() => this.hideResult(), RESULT_MS);
  }
  private lastResult: [LevelScore, BestResult, string] | null = null;
  hideResult() {
    clearTimeout(this.resultTimer);
    this.resultEl?.remove(); this.resultEl = null;
  }
  /** v1.2.2: the results card closes itself after this long (was 9 s). The ✕ still closes it early. */

  toggleSettings() {
    if (this.overlayKind === 'settings') { this.closeOverlay(); return; }
    const s = this.settings;
    const p = h('div', 'panel settings');
    p.innerHTML = `
      <div class="ptitle">SETTINGS <button class="x" aria-label="Close">✕</button></div>
      <div class="setrow"><span>TEXT SIZE</span><span class="seg" data-k="uiScale">
        <button class="btn" data-v="1">SMALL</button><button class="btn" data-v="1.25">NORMAL</button><button class="btn" data-v="1.5">LARGE</button></span></div>
      <div class="setrow"><span>SOUND <kbd>K</kbd></span><span class="seg" data-k="muted"><button class="btn" data-v="false">ON</button><button class="btn" data-v="true">OFF</button></span></div>
      <div class="setrow"><span>MUSIC</span><input type="range" min="0" max="1" step="0.05" data-k="musicVol"></div>
      <div class="setrow"><span>EFFECTS</span><input type="range" min="0" max="1" step="0.05" data-k="sfxVol"></div>
      <div class="sep"></div>
      <div class="setrow"><span>RAIN SPEED</span><input type="range" min="0" max="2" step="0.05" data-k="rainSpeed"></div>
      <div class="setrow"><span>RAIN DENSITY</span><input type="range" min="0" max="1" step="0.05" data-k="rainDensity"></div>
      <div class="setrow"><span>GOAL POPUPS</span><span class="seg" data-k="goalPopups"><button class="btn" data-v="true">ON</button><button class="btn" data-v="false">OFF</button></span></div>
      <div class="setrow"><span>TOOL PREVIEWS</span><span class="seg" data-k="previews"><button class="btn" data-v="false">OFF</button><button class="btn" data-v="true">ON</button></span></div>
      <p class="small">Slide Rain Speed or Rain Density to 0 to turn rain off. Slide Music or Effects to 0 to silence them.</p>
      <div class="sep"></div>
      <div class="setrow"><span>CONTROLS</span><button class="btn ctl">⌨ SHOW ALL KEYS</button></div>
      <div class="setrow"><span>BOARD SEED</span><code class="seed">${this.actions.seed()}</code></div>
      <div class="setrow"><span>SAVE</span><button class="btn danger reset">${this.actions.mode() === 'sandbox' ? 'NEW SANDBOX' : this.actions.mode() === 'survival' ? 'NEW SURVIVAL' : 'NEW STORY'}</button></div>
      <div class="setrow"><span>MODE · ${this.actions.mode() === 'sandbox' ? 'SANDBOX' : this.actions.mode() === 'survival' ? `SURVIVAL · WAVE ${this.world?.stage ?? 1}` : 'STORY'}</span><button class="btn mode">MAIN MENU</button></div>
      <p class="small">Progress saves automatically in this browser. Story, Sandbox, and Survival save separately.</p>
      <div class="setrow"><span>PRIVACY</span><a class="btn privlink" href="/privacy" target="_blank" rel="noopener">READ ▸</a></div>`;
    const refresh = () => {
      p.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
        const k = seg.dataset.k as keyof Settings;
        seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', String(s[k]) === b.dataset.v));
      });
      p.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => { r.value = String(s[r.dataset.k as keyof Settings]); });
    };
    p.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
        const k = seg.dataset.k!;
        const val = b.dataset.v!;
        (s as unknown as Record<string, unknown>)[k] = val === 'true' ? true : val === 'false' ? false : /^[\d.]+$/.test(val) ? parseFloat(val) : val;
        refresh();
        this.actions.settingsChanged();
      }));
    });
    p.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((r) => r.addEventListener('input', () => {
      const k = r.dataset.k!;
      (s as unknown as Record<string, unknown>)[k] = parseFloat(r.value);
      // v1.2.3: every slider turns its setting off at 0. Raising Music or Effects above 0 also un-mutes sound.
      if ((k === 'musicVol' || k === 'sfxVol') && parseFloat(r.value) > 0 && s.muted) { s.muted = false; refresh(); }
      this.actions.settingsChanged();
    }));
    p.querySelector('.reset')!.addEventListener('click', () => this.actions.mode() === 'sandbox'
      ? this.showSandbox()
      : this.actions.mode() === 'survival'
      ? this.confirm('NEW SURVIVAL?', 'End your current Survival run and start fresh at Wave 1?', 'NEW SURVIVAL', () => this.actions.startSurvival(true))
      : this.confirm('NEW STORY?', 'Erase your story progress and restart at Stage 1', 'NEW STORY', () => this.actions.resetSave()));
    p.querySelector('.mode')!.addEventListener('click', () => { this.closeOverlay(); this.showSplash(); });
    p.querySelector('.ctl')!.addEventListener('click', () => { this.closeOverlay(); this.toggleControls(); });
    if (this.splashEl) p.querySelectorAll<HTMLElement>('.reset, .mode').forEach((b) => { (b.closest('.setrow') as HTMLElement).style.display = 'none'; });
    p.querySelector('.x')!.addEventListener('click', () => this.closeOverlay());
    refresh();
    this.open('settings', p, false);
  }

  confirm(title: string, text: string, yes: string, fn: () => void) {
    const p = h('div', 'panel confirm');
    p.innerHTML = `<div class="ptitle">${title}</div><p>${text}</p><div class="pfoot"><button class="btn no">CANCEL</button><button class="btn danger yes">${yes}</button></div>`;
    p.querySelector('.no')!.addEventListener('click', () => this.closeOverlay());
    p.querySelector('.yes')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; fn(); });
    this.open('confirm', p);
  }

  showStageComplete(w: World, onContinue: () => void) {
    const p = h('div', 'panel level');
    const st = w.stage;
    const sandbox = w.mode === 'sandbox';
    let html = `<div class="ptitle big">${sandbox ? 'SANDBOX CLEARED' : `STAGE ${st} COMPLETE`}</div>`;
    const last = sandbox || st >= LAST_STAGE;
    if (!last) {
      const nx = STAGES[st];
      html += `<div class="sub">NEXT · STAGE ${st + 1} · ${nx.name}</div><ul class="unlocks">
        <li>Bigger CPU: <b>${nx.hub}×${nx.hub}</b>, <b>${nx.goals.length} levels</b>.</li>
        <li>Glitches feed <b>${st + 1} sides</b>.</li>
        <li>New board and glitches. Your build is cleared; unlocked tools stay.</li></ul>`;
    } else if (!sandbox) {
      html += `<div class="sub">STORY COMPLETE</div><p>You finished all ${LAST_STAGE} stages! Keep building here, try <b>Sandbox</b> to design your own board, or test your skills in <b>Survival Mode</b> with point budgets and roguelike tool drafts.</p>`;
    } else {
      html += `<p>Keep building, or start a new sandbox from Settings → MAIN MENU.</p>`;
    }
    html += `<div class="pfoot">${last && !sandbox ? '<button class="btn surv">PLAY SURVIVAL ▸</button><button class="btn sbx">PLAY SANDBOX ▸</button>' : ''}<button class="btn go">${!last ? `START STAGE ${st + 1} ▸` : 'FREE BUILD ▸'}</button></div>`;
    p.innerHTML = html;
    p.querySelector('.go')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onContinue(); });
    p.querySelector('.sbx')?.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onContinue(); this.showSandbox(); });
    p.querySelector('.surv')?.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onContinue(); this.actions.startSurvival(false); });
    this.open('level', p);
  }

  // ================================================================ v1.3.1 Survival pause cover
  private survCover: HTMLElement | null = null;
  /**
   * Opaque cover over the whole board (and HUD) while Survival is paused or Settings is open in Survival.
   * `paused` shows SURVIVAL PAUSED + RESUME; when only Settings is open the cover is a plain backdrop behind it.
   */
  setSurvivalCover(show: boolean, paused: boolean) {
    if (!show) {
      if (this.survCover) { this.survCover.remove(); this.survCover = null; }
      return;
    }
    if (!this.survCover) {
      const c = h('div', 'survcover');
      c.innerHTML = `<div class="survcoverbox"><div class="survcovertitle">SURVIVAL PAUSED</div>
        <p>The board is hidden while the clock is stopped.</p>
        <button class="btn go">RESUME ▸</button><div class="small">SPACE TO RESUME</div></div>`;
      c.querySelector('.go')!.addEventListener('click', (e) => { this.actions.togglePause(); (e.currentTarget as HTMLButtonElement).blur(); });
      for (const ev of ['pointerdown', 'pointerup', 'click', 'wheel', 'contextmenu', 'dblclick']) c.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === 'contextmenu') e.preventDefault(); });
      this.root.appendChild(c);
      this.survCover = c;
    }
    this.survCover.classList.toggle('plain', !paused);
  }
  get survivalCoverShown(): boolean { return !!this.survCover; }

  /** v1.3: Roguelike 3-choice draft screen after each Survival goal goes live. */
  showDraft(choices: DraftChoice[], bonusPts: number, bonusSec: number, onPick: (idx: number) => void) {
    const p = h('div', 'panel draft');
    const cards = choices.map((c, idx) => `
      <button class="dcard r-${c.rarity}" data-i="${idx}">
        <span class="drar">${c.rarity.toUpperCase()}</span>
        <span class="dtitle">${c.title}</span>
        <span class="ddesc">${c.desc}</span>
      </button>`).join('');
    p.innerHTML = `
      <div class="ptitle big">GOAL LIVE · PICK 1 OF 3</div>
      <div class="okline">+${bonusPts} PTS · +${bonusSec}s ADDED TO CLOCK</div>
      <div class="dcards">${cards}</div>`;
    p.querySelectorAll<HTMLButtonElement>('.dcard').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.i);
        this.overlay?.remove(); this.overlay = null; this.overlayKind = '';
        onPick(idx);
      });
    });
    this.open('draft', p);
  }

  /** v1.3: Wave N cleared (Waves 1–5 and Endless 7+). */
  showSurvivalWaveClear(w: World, onNext: () => void) {
    const p = h('div', 'panel level');
    const nx = waveSpec(w.stage + 1);
    const rules = [
      `<b>${nx.hub}×${nx.hub} CPU</b> (${nx.goals} goals)`,
      `Numbers up to <b>${nx.cap}</b> · ${nx.negatives ? '<b>Negatives ON</b>' : 'Positives only'}`,
      `<b>+${nx.pointBonus} pts</b> and <b>+${nx.timeBonus}s</b> per goal`,
      `All spent points and free uses are <b>refunded</b> into your pool.`,
    ];
    p.innerHTML = `
      <div class="ptitle big">WAVE ${w.stage} CLEARED</div>
      <div class="sub">NEXT · ${w.survival?.endless ? 'ENDLESS ' : ''}WAVE ${nx.wave}</div>
      <ul class="unlocks">${rules.map((r) => `<li>${r}</li>`).join('')}</ul>
      <div class="pfoot"><button class="btn go">START WAVE ${nx.wave} ▸</button></div>`;
    p.querySelector('.go')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onNext(); });
    this.open('level', p);
  }

  /** v1.3: Wave 6 beaten — Main Survival Mode victory screen (Endless Mode or Main Menu). */
  showSurvivalComplete(w: World, best: SurvivalBest, isNewBest: boolean, onEndless: () => void, onMenu: () => void) {
    const s = w.survival!;
    const p = h('div', 'panel level survend');
    p.innerHTML = `
      <div class="ptitle big">SURVIVAL COMPLETE</div>
      <div class="okline">YOU BEAT MAIN SURVIVAL MODE (ALL 6 WAVES)!${isNewBest ? ' · NEW BEST!' : ''}</div>
      <div class="sstats">
        <div><span>WAVES CLEARED</span><b>${s.wavesCleared}</b></div>
        <div><span>GOALS CLEARED</span><b>${s.goalsCleared}</b></div>
        <div><span>TIME LEFT</span><b>${fmtClock(s.clockSec)}</b></div>
        <div><span>PERSONAL BEST</span><b>W${best.bestWave} · ${best.bestGoals} GOALS</b></div>
      </div>
      <p>Keep pushing your toolkit in <b>Endless Mode</b> (Wave 7+, 8×8 CPU with shrinking time bonuses), or return to the Main Menu.</p>
      <div class="pfoot"><button class="btn menu">MAIN MENU</button><button class="btn go">PLAY ENDLESS MODE ▸</button></div>`;
    p.querySelector('.go')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onEndless(); });
    p.querySelector('.menu')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onMenu(); });
    this.open('survwin', p);
  }

  /** v1.3: Clock hit 0 — Survival Over screen. */
  showSurvivalOver(w: World, best: SurvivalBest, isNewBest: boolean, onAgain: () => void, onMenu: () => void) {
    const s = w.survival!;
    const p = h('div', 'panel level survend');
    p.innerHTML = `
      <div class="ptitle big">SURVIVAL OVER</div>
      <div class="okline warn">TIME EXPIRED ON WAVE ${s.wave}${isNewBest ? ' · NEW BEST!' : ''}</div>
      <div class="sstats">
        <div><span>WAVES CLEARED</span><b>${s.wavesCleared}</b></div>
        <div><span>GOALS CLEARED</span><b>${s.goalsCleared}</b></div>
        <div><span>PERSONAL BEST</span><b>W${best.bestWave} · ${best.bestGoals} GOALS</b></div>
      </div>
      <div class="pfoot"><button class="btn menu">MAIN MENU</button><button class="btn go">PLAY AGAIN ▸</button></div>`;
    p.querySelector('.go')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onAgain(); });
    p.querySelector('.menu')!.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; onMenu(); });
    this.open('survover', p);
  }

  /** Sandbox setup: CPU size, wells, tools (all or earn at corners), tool handicaps, negative goals. */
  showSandbox() {
    const p = h('div', 'panel sandbox');
    let c: SandboxConfig = { ...DEFAULT_SANDBOX, disabled: [] };
    const names: Record<string, string> = {
      adder: 'Add', multiplier: 'Multiply', root: 'Sum', mirror: 'Mirror', splitter: 'Splitter', wormhole: 'Wormhole',
      incdec: '+1 / −1', subtractor: 'Subtract', repeater: 'Repeater', negate: 'Negate', factorial: 'Factorial', combine: 'Combine', exponent: 'Exponent',
    };
    p.innerHTML = `
      <div class="ptitle">SANDBOX <button class="x" aria-label="Close">✕</button></div>
      <p class="small">Your own board. Glitches feed all 4 sides. Goals are random tool-made numbers. Your story save is kept.</p>
      ${this.actions.hasSave('sandbox') ? `<div class="setrow"><span>LAST SANDBOX · ${this.actions.hasSave('sandbox')}</span><button class="btn cont">CONTINUE ▸</button></div><div class="sep"></div>` : ''}
      <div class="sub">PRESETS · CLICK ONE, THEN CHANGE ANYTHING YOU LIKE</div>
      <div class="presets">${SANDBOX_PRESET_LIST.map(([id, label]) => `<button class="btn preset" data-p="${id}">${label}</button>`).join('')}</div>
      <div class="setrow"><span>CPU SIZE</span><span><input type="range" min="3" max="8" step="1" value="${c.hub}" class="hub"> <b class="hubv"></b></span></div>
      <div class="setrow"><span>GLITCHES</span><span><input type="range" min="8" max="40" step="1" value="${c.wells}" class="wells"> <b class="wellsv"></b></span></div>
      <div class="setrow"><span>TOOLS</span><span class="seg tools"><button class="btn" data-v="all">ALL UNLOCKED</button><button class="btn" data-v="corners">EARN AT CORNERS</button></span></div>
      <div class="setrow"><span>NEGATIVE NUMBERS</span><span class="seg neg"><button class="btn" data-v="false">OFF</button><button class="btn" data-v="true">ON</button></span></div>
      <div class="setrow"><span>MAX NUMBER</span><span class="seg big"><button class="btn" data-v="99">99</button><button class="btn" data-v="999">999 (HARDER)</button><button class="btn" data-v="9999">9999 (EXTREME)</button></span></div>
      <div class="sub">TOOLS OFF · TICK TO REMOVE A TOOL</div>
      <div class="handicaps">${ALL_UNLOCKS.map((id) => `<label><input type="checkbox" data-id="${id}"> ${names[id] ?? id}</label>`).join('')}</div>
      <div class="setrow"><span>SEED</span><input type="text" class="seedin" placeholder="random" inputmode="numeric"></div>
      <div class="pfoot"><button class="btn no">CANCEL</button><button class="btn go">START SANDBOX ▸</button></div>`;
    let preset: string | null = null;
    // the TOOLS OFF boxes are the truth for which tools are off (read when a preset is compared and on START)
    const readDisabled = () => { c.disabled = [...p.querySelectorAll<HTMLInputElement>('.handicaps input:checked')].map((i) => i.dataset.id!); };
    const sync = () => {
      (p.querySelector('.hub') as HTMLInputElement).value = String(c.hub);
      (p.querySelector('.wells') as HTMLInputElement).value = String(c.wells);
      p.querySelectorAll<HTMLButtonElement>('.preset').forEach((b) => b.classList.toggle('on', b.dataset.p === preset && samePreset(c, (SANDBOX_PRESETS as Record<string, SandboxConfig>)[preset!])));
      p.querySelectorAll<HTMLInputElement>('.handicaps input').forEach((i) => { i.checked = c.disabled.includes(i.dataset.id!); });
      (p.querySelector('.hubv') as HTMLElement).textContent = `${c.hub}×${c.hub} · ${4 * (c.hub - 2)} goals`;
      (p.querySelector('.wellsv') as HTMLElement).textContent = String(c.wells);
      p.querySelectorAll<HTMLButtonElement>('.tools button').forEach((b) => b.classList.toggle('on', b.dataset.v === c.tools));
      p.querySelectorAll<HTMLButtonElement>('.neg button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(c.negatives)));
      p.querySelectorAll<HTMLButtonElement>('.big button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(capFor(c))));
    };
    p.querySelectorAll<HTMLButtonElement>('.preset').forEach((b) => b.addEventListener('click', () => {
      preset = b.dataset.p!;
      const pr = (SANDBOX_PRESETS as Record<string, SandboxConfig>)[preset];
      c = { ...pr, disabled: [...pr.disabled] };
      this.actions.sound?.('click');
      sync();
    }));
    p.querySelectorAll<HTMLInputElement>('.handicaps input').forEach((i) => i.addEventListener('change', () => { readDisabled(); sync(); }));
    (p.querySelector('.hub') as HTMLInputElement).addEventListener('input', (e) => { c.hub = parseInt((e.target as HTMLInputElement).value, 10); sync(); });
    (p.querySelector('.wells') as HTMLInputElement).addEventListener('input', (e) => { c.wells = parseInt((e.target as HTMLInputElement).value, 10); sync(); });
    p.querySelectorAll<HTMLButtonElement>('.tools button').forEach((b) => b.addEventListener('click', () => { c.tools = b.dataset.v as 'all' | 'corners'; sync(); }));
    p.querySelectorAll<HTMLButtonElement>('.neg button').forEach((b) => b.addEventListener('click', () => { c.negatives = b.dataset.v === 'true'; sync(); }));
    p.querySelectorAll<HTMLButtonElement>('.big button').forEach((b) => b.addEventListener('click', () => { c.big = b.dataset.v === '999'; c.extreme = b.dataset.v === '9999'; sync(); }));
    p.querySelector('.cont')?.addEventListener('click', () => { this.overlay?.remove(); this.overlay = null; this.overlayKind = ''; this.hideSplash(); this.actions.continueSandbox(); });
    p.querySelector('.x')!.addEventListener('click', () => this.closeOverlay());
    p.querySelector('.no')!.addEventListener('click', () => this.closeOverlay());
    p.querySelector('.go')!.addEventListener('click', () => {
      c.disabled = [...p.querySelectorAll<HTMLInputElement>('.handicaps input:checked')].map((i) => i.dataset.id!);
      const seedTxt = (p.querySelector('.seedin') as HTMLInputElement).value.trim();
      const seed = /^\d+$/.test(seedTxt) ? Number(seedTxt) >>> 0 : undefined;
      this.overlay?.remove(); this.overlay = null; this.overlayKind = '';
      this.hideSplash();
      this.actions.playSandbox({ ...c, ...(seed !== undefined ? { seed } : {}) } as SandboxConfig);
    });
    sync();
    this.open('sandbox', p);
  }

  /** A first-time tip: a big centered panel. It does not pause or block the game. */
  showTipBox(title: string, html: string, onClose?: () => void) {
    if (this.holdOr(() => this.showTipBox(title, html, onClose))) return;
    this.tipEl.innerHTML = `<div class="tiphead">${title}<button class="x" aria-label="Close">✕</button></div><div class="tipbody">${html}</div><div class="tipfoot"><button class="btn go">GOT IT</button></div>`;
    this.tipEl.style.display = 'block';
    this.tipEl.classList.remove('pop'); void this.tipEl.offsetWidth; this.tipEl.classList.add('pop');
    this.actions.sound?.('tip');
    const close = () => { this.tipEl.style.display = 'none'; onClose?.(); };
    this.tipEl.querySelector('.x')!.addEventListener('click', close);
    this.tipEl.querySelector('.go')!.addEventListener('click', close);
  }
  hideTipBox() {
    this.tipEl.style.display = 'none';
    // closed on purpose while it was waiting out the opening: don't bring it back
    if (this.tipHeldAside) { this.tipHeldAside = false; this.held = this.held.filter((f) => !this.tipRestores.has(f)); }
  }
  private tipRestores = new Set<() => void>();
  get tipOpen(): boolean { return this.tipEl.style.display !== 'none'; }
  /** Where the open tip panel sits on screen (the board keeps its arrows out from under it), or null. */
  tipRect(): { x: number; y: number; w: number; h: number } | null {
    if (!this.tipOpen) return null;
    const r = this.tipEl.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  // ================================================================ title screen
  /** The title screen: NUMBERZ logo, STORY, SANDBOX, SURVIVAL, SETTINGS. The game waits behind it. */
  showSplash() {
    this.actions.goingToMenu?.();
    clearTimeout(this.alertTimer); this.alertEl.style.display = 'none'; // 0.7: a big alert from the last board does not follow you to the title screen
    if (this.splashEl) return;
    this.closeOverlay();
    const el = h('div', 'splash');
    el.innerHTML = `
      <div class="splashbox">
        <div class="logo"></div>
        <div class="logosub">Math Matrix // BUILD 1.3.3</div>
        <div class="menu"></div>
        <div class="splashfoot">CLICK TO START · K MUTES SOUND</div>
      </div>
      <a class="privlink" href="/privacy" target="_blank" rel="noopener">PRIVACY</a>`;
    el.querySelector('.logo')!.appendChild(makeLedLogo());
    // 1.1.1: the looping cat / matrix-rain video behind the menu (replaces the old title-screen rain canvas)
    this.attachSplashVideo(el);
    this.root.appendChild(el);
    this.splashEl = el;
    this.splashChoice = null;
    // v1.3.2: Esc on a mode's CONTINUE / NEW GAME / BACK panel goes back to the 4-button menu
    // (a confirm or Settings opened on top of it keeps Esc as it was).
    this.splashEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || this.splashEl !== el || !this.splashChoice || this.overlay) return;
      e.preventDefault(); e.stopImmediatePropagation();
      this.renderSplashMenu(this.splashChoice);
    };
    window.addEventListener('keydown', this.splashEsc, true);
    this.renderSplashMenu();
  }
  /** v1.3.2: which mode's choice panel is open on the title screen (null = the 4-button menu). */
  private splashChoice: GameMode | null = null;
  private splashEsc: ((e: KeyboardEvent) => void) | null = null;
  get splashChoiceOpen(): GameMode | null { return this.splashEl ? this.splashChoice : null; }

  /**
   * v1.3.2 condensed title menu: STORY, SANDBOX, SURVIVAL, SETTINGS.
   * A mode with a saved game opens CONTINUE (with its small detail line) / NEW GAME / BACK in the same box;
   * a mode without a save starts a new game straight away, exactly as its old menu button did.
   */
  private renderSplashMenu(focus?: GameMode) {
    const el = this.splashEl;
    const menu = el?.querySelector<HTMLElement>('.menu');
    if (!el || !menu) return;
    this.splashChoice = null;
    const story = this.actions.hasSave('story');
    const sandbox = this.actions.hasSave('sandbox');
    const survival = this.actions.hasSave('survival');
    const best = this.actions.survivalBest();
    const survSub = survival ? `CONTINUE · ${survival}` : best.bestGoals > 0 ? `BEST: W${best.bestWave} · ${best.bestGoals} GOALS` : 'POINT BUDGET · DRAFT';
    const small = (t: string) => `<small>${t || '&nbsp;'}</small>`;
    menu.classList.remove('choice');
    menu.removeAttribute('aria-label');
    menu.innerHTML = `
          <button class="btn story">STORY${small(story ? `CONTINUE · ${story}` : 'NEW · 3 STAGES')}</button>
          <button class="btn sandbox">SANDBOX${small(sandbox ? `CONTINUE · ${sandbox}` : 'YOUR BOARD · YOUR RULES')}</button>
          <button class="btn survival">SURVIVAL${small(survSub)}</button>
          <button class="btn settings">SETTINGS${small('&nbsp;')}</button>`;
    const pick = (mode: GameMode, saved: string | null, startNew: () => void) => {
      if (saved) this.renderSplashChoice(mode, saved);
      else startNew();
    };
    menu.querySelector('.story')!.addEventListener('click', () => pick('story', story, () => { this.hideSplash(); this.actions.startStory(false); }));
    menu.querySelector('.sandbox')!.addEventListener('click', () => pick('sandbox', sandbox, () => this.showSandbox()));
    menu.querySelector('.survival')!.addEventListener('click', () => pick('survival', survival, () => { this.hideSplash(); this.actions.startSurvival(false); }));
    menu.querySelector('.settings')!.addEventListener('click', () => this.toggleSettings());
    if (focus) menu.querySelector<HTMLElement>(`.${focus}`)?.focus();
    layoutSplash(el);
  }

  /** v1.3.2: CONTINUE / NEW GAME / BACK for one mode, in place of the menu. */
  private renderSplashChoice(mode: GameMode, saved: string) {
    const el = this.splashEl;
    const menu = el?.querySelector<HTMLElement>('.menu');
    if (!el || !menu) return;
    this.splashChoice = mode;
    const small = (t: string) => `<small>${t || '&nbsp;'}</small>`;
    menu.classList.add('choice');
    menu.setAttribute('aria-label', `${mode.toUpperCase()}`);
    menu.innerHTML = `
          <button class="btn cont">CONTINUE${small(`${saved}`)}</button>
          <button class="btn newgame">NEW GAME${small('&nbsp;')}</button>
          <button class="btn back">BACK${small('&nbsp;')}</button>`;
    menu.querySelector('.cont')!.addEventListener('click', () => {
      if (mode === 'sandbox') { this.hideSplash(); this.actions.continueSandbox(); }
      else if (mode === 'survival') { this.hideSplash(); this.actions.startSurvival(false); }
      else { this.hideSplash(); this.actions.startStory(false); }
    });
    // NEW GAME keeps the old NEW STORY / NEW SANDBOX / NEW SURVIVAL overwrite confirm
    menu.querySelector('.newgame')!.addEventListener('click', () => {
      if (mode === 'sandbox') this.confirm('NEW SANDBOX?', 'Erase your saved sandbox and start a new one.', 'NEW SANDBOX', () => this.showSandbox());
      else if (mode === 'survival') this.confirm('NEW SURVIVAL?', 'Erase your saved Survival run and start fresh at Wave 1?', 'NEW SURVIVAL', () => { this.hideSplash(); this.actions.startSurvival(true); });
      else this.confirm('NEW STORY?', 'Erase your story progress and restart at Stage 1', 'NEW STORY', () => { this.hideSplash(); this.actions.startStory(true); });
    });
    menu.querySelector('.back')!.addEventListener('click', () => this.renderSplashMenu(mode));
    menu.querySelector<HTMLElement>('.cont')?.focus();
    layoutSplash(el);
  }
  hideSplash() {
    // 1.1.1: stop and unload the title video so it uses no CPU / GPU during play
    const v = this.splashEl?.querySelector<HTMLVideoElement>('video.splashvideo');
    if (v) { v.pause(); v.querySelectorAll('source').forEach((src) => src.remove()); v.removeAttribute('src'); v.load(); }
    this.splashLayoutOff?.(); this.splashLayoutOff = null;
    if (this.splashEsc) { window.removeEventListener('keydown', this.splashEsc, true); this.splashEsc = null; }
    this.splashChoice = null;
    this.splashEl?.remove(); this.splashEl = null;
  }

  /**
   * 1.1.1: looping background video on the title screen only. The <video> (and so the download) is created here, when
   * the title screen opens. Muted + playsinline lets browsers autoplay it. With reduced motion asked for, only the
   * poster shows. If the video can't load or autoplay is blocked, the poster (a CSS background too) stays visible.
   */
  private attachSplashVideo(el: HTMLElement) {
    const v = document.createElement('video');
    v.className = 'splashvideo';
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
    v.disablePictureInPicture = true; v.tabIndex = -1;
    v.poster = SPLASH_POSTER;
    v.preload = 'auto';
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const apply = () => {
      const still = !!reduce?.matches;
      el.classList.toggle('stillbg', still);
      if (still) {
        v.pause(); v.autoplay = false;
        v.querySelectorAll('source').forEach((src) => src.remove());
        v.load();
      } else if (!v.querySelector('source')) {
        for (const [src, type] of [[SPLASH_WEBM, 'video/webm'], [SPLASH_MP4, 'video/mp4']]) {
          const s = document.createElement('source'); s.src = src; s.type = type; v.appendChild(s);
        }
        v.autoplay = true;
        v.load();
        v.play().catch(() => { /* autoplay blocked: the poster stays */ });
      }
    };
    // a <source> that fails fires "error" on the source; only when no source is left does the <video> itself fail
    v.addEventListener('error', (e) => { if (e.target === v) el.classList.add('videofailed'); }, true);
    el.prepend(v);
    const scrim = document.createElement('div'); scrim.className = 'splashscrim';
    v.after(scrim);
    reduce?.addEventListener?.('change', () => { if (this.splashEl === el) apply(); });
    apply();
    // 1.1.1c: keep the centred logo clear of the cat's face (video position, logo size, column shift)
    const relayout = () => { if (this.splashEl === el) layoutSplash(el); };
    this.splashLayoutOff?.();
    window.addEventListener('resize', relayout);
    this.splashLayoutOff = () => window.removeEventListener('resize', relayout);
    requestAnimationFrame(relayout);
  }
  private splashLayoutOff: (() => void) | null = null;
}

/**
 * v1.1.1c: measure the natural (untransformed) logo / column / menu rectangles of the title screen and apply the
 * layout from splashlayout.ts through CSS variables. The logo + menu stay horizontally centred.
 */
function layoutSplash(el: HTMLElement) {
  const box = el.querySelector<HTMLElement>('.splashbox');
  const logo = el.querySelector<HTMLCanvasElement>('.logo canvas');
  if (!box || !logo) return;
  const menus = [...box.querySelectorAll<HTMLElement>('.menu')].filter((m) => m.style.display !== 'none');
  const menu = menus[0] ?? box;
  // read the natural layout: temporarily drop our transforms
  const saved = ['--shift-y', '--logo-k', '--box-k'].map((k) => [k, el.style.getPropertyValue(k)] as const);
  el.style.setProperty('--shift-y', '0px'); el.style.setProperty('--logo-k', '1'); el.style.setProperty('--box-k', '1');
  const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
  const r = (e: Element): Rect => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
  const column = r(box), menuR = r(menu), cb = r(logo);
  // lit dots inside the logo canvas (skip the transparent padding)
  let lit = cb;
  try {
    const g = logo.getContext('2d')!;
    const d = g.getImageData(0, 0, logo.width, logo.height).data;
    let minx = Infinity, maxx = -1, miny = Infinity, maxy = -1;
    for (let y = 0; y < logo.height; y++) for (let x = 0; x < logo.width; x++) {
      const i = (y * logo.width + x) * 4;
      if (d[i + 1] > 150 && d[i] < 120) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
    }
    if (maxx >= 0) {
      const k = logo.width / (cb.right - cb.left);
      lit = { left: cb.left + minx / k, top: cb.top + miny / k, right: cb.left + (maxx + 1) / k, bottom: cb.top + (maxy + 1) / k };
    }
  } catch { /* canvas unreadable: use the whole canvas */ }
  void ui;
  const vw = el.clientWidth || window.innerWidth, vh = el.clientHeight || window.innerHeight;
  const L = splashLayout(vw, vh, { logo: lit, column, menu: menuR });
  for (const [k, v] of saved) if (v) el.style.setProperty(k, v);
  el.style.setProperty('--spx', L.px.toFixed(4));
  el.style.setProperty('--spy', L.py.toFixed(4));
  el.style.setProperty('--logo-k', L.logoK.toFixed(4));
  el.style.setProperty('--shift-y', `${L.shiftY.toFixed(1)}px`);
  el.style.setProperty('--box-k', L.boxK.toFixed(4));
  // v1.2.1: portrait keeps the cat's face clear: the dark tint only starts below the face (behind the logo + menu)
  el.classList.toggle('portrait', L.portrait);
  if (L.portrait) el.style.setProperty('--faceb', `${Math.round(artToScreen(vw, vh, L.px, L.py).y(CAT_FACE.y1))}px`);
  el.dataset.splashLayout = JSON.stringify({ px: +L.px.toFixed(3), py: +L.py.toFixed(3), logoK: +L.logoK.toFixed(3), shiftY: +L.shiftY.toFixed(1), boxK: +L.boxK.toFixed(3) });
}

/** The NUMBERZ logo as green LED dots on black (matches refs/logo-ref.png):
 *  the 5x7 wordmark font, each font pixel drawn as a 2x2 block of round LEDs (strokes two dots thick). */
function makeLedLogo(): HTMLCanvasElement {
  const text = 'NUMBERZ', sub = 2, gapCols = 1;
  const cols = (text.length * (5 + gapCols) - gapCols) * sub, rows = 7 * sub;
  const lit = (cx: number, cy: number) => {
    const fx = Math.floor(cx / sub), fy = Math.floor(cy / sub);
    const ch = Math.floor(fx / (5 + gapCols)), gx = fx % (5 + gapCols);
    if (gx >= 5) return false;
    return GLYPHS[text[ch]]?.[fy]?.[gx] === '1';
  };
  const dot = Math.max(6, Math.min(9, Math.floor((window.innerWidth * 0.62) / cols)));
  const pad = 20;
  const c = document.createElement('canvas');
  const dpr = (window.devicePixelRatio || 1) * HUD_RES;
  const W = cols * dot + pad * 2, H = rows * dot + pad * 2;
  c.width = W * dpr; c.height = H * dpr;
  c.style.width = `${W}px`; c.style.height = `${H}px`;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  const r = dot * 0.36;
  // unlit LEDs first, then the lit ones on top
  g.fillStyle = 'rgba(0,255,102,0.07)';
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!lit(x, y)) {
    g.beginPath(); g.arc(pad + x * dot + dot / 2, pad + y * dot + dot / 2, r, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#22ff77';
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (lit(x, y)) {
    g.beginPath(); g.arc(pad + x * dot + dot / 2, pad + y * dot + dot / 2, r, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(220,255,230,0.55)';
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (lit(x, y)) {
    g.beginPath(); g.arc(pad + x * dot + dot / 2 - r * 0.3, pad + y * dot + dot / 2 - r * 0.3, r * 0.35, 0, Math.PI * 2); g.fill();
  }
  return c;
}
