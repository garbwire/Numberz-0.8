/**
 * Numberz entry point: wires the simulation (World), drawing (render), input, rain, and HUD together.
 *
 * The game loop keeps two jobs apart:
 *   1. the CLOCK: world.step() runs exactly TICK_HZ times per second of game time (fixed steps), and
 *   2. the DRAWING: render() runs on every screen refresh and only shows the current truth.
 */
import './style.css';
import { Camera, MIN_SCALE, cameraAimedAt, visiblePlayAreaCenter } from './game/camera';
import { touchMinScale } from './ui/mobilehud';
import { introCamera, playAreaRect } from './ui/cues122';
import { HOLD_MS } from './game/touch';
import { Input, modeName } from './game/input';
import { Rain } from './game/rain';
import { arrowSeen, fmt, render, type Highlight, type ViewState } from './game/render';
import { GameAudio, type Sfx } from './game/audio';
import type { GameMode, ToolId } from './game/types';
import { loadSurvivalBest, recordSurvivalBest, SURVIVAL_START_POINTS, waveSpec } from './game/survival';
import { loadSettings, saveSettings } from './game/settings';
import { clearSave, lastMigration, lastMode, loadGame, peekSave, saveGame, setLastMode, takeOldSave } from './game/save';
import { CORNER_SHORT, DT, HAS_MODE, ONE_IN, TICK_HZ, TOOL_INFO, TOOL_ORDER, TWO_IN, UPGRADES, World, tierLabel } from './game/world';
import { LAST_STAGE, STAGES, newSeed, type SandboxConfig } from './game/board';
import { Hud } from './ui/hud';
import { DrawOut } from './game/drawout';
import type { Building } from './game/types';
import { colorFor } from './game/numbers';
import { bestKey, recordBest, type BestResult, type LevelScore } from './game/score';

const canvas = document.getElementById('floor') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const rainCanvas = document.getElementById('rain') as HTMLCanvasElement;
const camera = new Camera();
const settings = loadSettings();
const rain = new Rain(rainCanvas);
const audio = new GameAudio();
audio.apply(settings.musicVol, settings.sfxVol, settings.muted);
// Browsers only allow sound after a click or key press: start the audio engine on the first one.
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio, true);
window.addEventListener('keydown', unlockAudio, true);
const sfx = (n: Sfx) => audio.play(n);
/** v0.9: the startup chime when a game (story or sandbox) begins; once per start even if two paths call it. */
let lastStartup = -1e9;
function startupSound() { const now = performance.now(); if (now - lastStartup > 2500) { lastStartup = now; sfx('startup'); } }

// A ?seed=1234 address starts a NEW story game on that board (used by the play-test, handy for sharing a board).
function urlSeed(): number | undefined {
  const q = new URLSearchParams(location.search).get('seed');
  const n = q === null ? NaN : Number(q);
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff ? n : undefined;
}
const forcedSeed = urlSeed();
const hadOldSave = takeOldSave();
// Load the saved game automatically (the mode played last), or start fresh with a new random seed.
const startupSave = forcedSeed === undefined ? loadGame(camera, lastMode()) ?? (lastMode() !== 'story' ? loadGame(camera, 'story') : null) : null;
let world = startupSave ?? new World(forcedSeed);
/** v1.3.3: the fresh story prepared behind the title screen on a first visit. The first STORY click enters it as it is. */
let preparedStory: World | null = startupSave ? null : world;
if (forcedSeed !== undefined) { settings.seenTipL1 = false; settings.seenTipL2 = false; }
let dirty = false;
let paused = false;
/** v1.3.1: pause / resume (ignored while a Survival draft or end screen is up, which must be answered first). */
function togglePause() {
  paused = !paused;
  syncSurvivalCover();
}
/**
 * v1.3.1: Survival Mode hides the board behind an opaque cover while paused, and while Settings is open
 * (Settings does not stop the game elsewhere, but in Survival it would otherwise be a free look at the board).
 * Draft / wave / victory / game-over screens and the title screen already cover the board themselves.
 */
function syncSurvivalCover() {
  const surv = world.mode === 'survival' && !hud.splashOpen;
  const k = hud.overlayName;
  // screens that already hide the board themselves: draft, wave / stage clear, victory, game over, title
  const ownScreen = hud.splashOpen || k === 'draft' || k === 'level' || k === 'survwin' || k === 'survover';
  const show = surv && !ownScreen && (paused || k === 'settings');
  hud.setSurvivalCover(show, paused);
  input.boardHidden = show;
}
let dpr = 1;
let lastDeliveryTick = -9999;
let lastDelivered = world.totalDelivered;
let deniedMsg = '';
let deniedUntil = 0;
let modeMsg = '';
let modeUntil = 0;
let fps = 60;
const wrapToasts = new Map<string, number>();
let lastRawToast = -1e9;
let lastHlKey = '';
let navMoved = false;
/** v0.8: the last results card (for the play-test). */
let lastScore: { score: LevelScore; res: BestResult } | null = null;
let navZoomed = false;

const hud = new Hud(document.getElementById('hud')!, {
  selectTool: (t) => input.selectTool(t),
  toggleDelete: () => input.toggleDelete(),
  togglePause: () => togglePause(),
  clearFloor: () => { input.history.begin(world); world.clearFloor(); input.history.commit(world); onEdit(); hud.toast('BOARD CLEARED · CTRL+Z UNDOES'); },
  resetSave: () => resetGame(),
  nextStage: () => startNextStage(),
  seed: () => world.seed,
  settingsChanged: () => applySettings(),
  mode: () => world.mode,
  playSandbox: (cfg) => playSandbox(cfg),
  backToStory: () => backToStory(),
  edited: () => onEdit(),
  startStory: (fresh) => {
    if (fresh) resetGame();
    else {
      const played = world.mode === 'story' ? world.hasPlayed() : !!peekSave('story')?.played;
      if (played || world === preparedStory) {
        if (world.mode !== 'story') backToStory();
      } else {
        // v1.3.3: an unplayed story is not a save; start a new one without asking
        if (world.mode !== 'story') autosave(true);
        resetGame();
      }
    }
    enterGame();
  },
  continueSandbox: () => continueSandbox(),
  startSurvival: (fresh) => startSurvival(fresh),
  hasSave: (mode) => saveLabel(mode),
  survivalBest: () => loadSurvivalBest(),
  sound: (n) => sfx(n as Sfx),
  toggleGoals: () => toggleGoals(),
  undo: () => input.undo(),
  canUndo: () => input.history.canUndoOn(world),
  goingToMenu: () => { if (dirty || peekSave(world.mode)) autosave(true); },
  rotate: () => input.touchRotate(),
  toggleMode: () => input.toggleModeAction(),
  redo: () => input.redo(),
  canRedo: () => input.history.canRedoOn(world),
  confirmRoute: () => { if (input.confirmRoute()) { onEdit(); modeMsg = 'STREAM BUILT · UNDO TAKES IT BACK'; modeUntil = performance.now() + 2200; } },
  cancelRoute: () => { input.cancelRoute(); sfx('click'); },
  toggleCorners: () => { settings.cornersCollapsed = !settings.cornersCollapsed; saveSettings(settings); sfx('click'); },
}, settings);
hud.setUiScale(settings.uiScale);

const input = new Input(canvas, camera, () => world, {
  onEdit: () => onEdit(),
  onDenied: (msg) => { deniedMsg = msg; deniedUntil = performance.now() + 2800; sfx('error'); },
  togglePause: () => togglePause(),
  toggleHelp: () => hud.toggleHelp(),
  closeOverlays: () => hud.closeOverlay(),
  isModalOpen: () => hud.modalOpen,
  onMode: (msg) => { modeMsg = msg; modeUntil = performance.now() + 2200; sfx('click'); },
  onSound: (n) => sfx(n),
  onUndo: (kind, ok) => { if (ok) { sfx('click'); hud.toast(kind === 'undo' ? 'UNDONE' : 'REDONE'); } else hud.toast(kind === 'undo' ? 'NOTHING TO UNDO' : 'NOTHING TO REDO'); },
  onNav: (k) => {
    if (k === 'move') navMoved = true; else navZoomed = true;
    if (navMoved && navZoomed && hud.navOpen) { hud.hideNavNote(); settings.seenNav = true; saveSettings(settings); }
  },
  toggleMute: () => { settings.muted = !settings.muted; applySettings(); hud.toast(settings.muted ? 'SOUND OFF (K)' : 'SOUND ON (K)'); },
  toggleGoals: () => toggleGoals(),
  escInfo: () => hud.escInfo(),
  closePanel: () => hud.closePanel(),
  openSettings: () => hud.openSettings(),
  openCalc: () => { hud.showCalc(); sfx('notice'); },
  onTouch: () => { hud.enableTouch(); applyZoomLimit(); },
});

/** G / the ▾ button: fold the goals panel to a thin bar (or open it again). Saved with the settings. */
function toggleGoals() {
  settings.goalsCollapsed = !settings.goalsCollapsed;
  saveSettings(settings);
  sfx('click');
}

function applySettings() {
  saveSettings(settings);
  audio.apply(settings.musicVol, settings.sfxVol, settings.muted);
  hud.setUiScale(settings.uiScale);
}

/** "STAGE 2 · L3"-style label for a saved game (title screen), or null. */
function saveLabel(mode: GameMode): string | null {
  if (mode === world.mode) {
    if (!world.hasPlayed()) return null;
    if (world.mode === 'survival') return world.survival?.gameOver ? null : `WAVE ${world.stage}`;
    return world.mode === 'sandbox' ? `${world.hub.size}×${world.hub.size} CPU` : world.allDone ? 'FREE BUILD' : `STAGE ${world.stage} · L${world.reached + 1}`;
  }
  const p = peekSave(mode);
  if (!p || !p.played) return null;
  if (mode === 'survival') return p.gameOver ? null : `WAVE ${p.wave ?? p.stage}`;
  return mode === 'sandbox' ? `${p.hub}×${p.hub} CPU` : p.allDone ? 'FREE BUILD' : `STAGE ${p.stage} · L${p.reached + 1}`;
}

/**
 * The CPU close-up used when a board starts (bigger CPUs zoom out a little).
 * The CPU is placed at the centre of the *visible play area*: the rectangle left of the
 * right-hand panel column (330px × UI scale), above the toolbar and status bar, and below
 * the top button row. That way the CPU is not hidden under the panels at any window size.
 */
function playAreaCenter(): [number, number] {
  return visiblePlayAreaCenter(camera.width, camera.height, settings.uiScale, hud.compact);
}
function closeUpView(): { x: number; y: number; scale: number } {
  const h = world.hub, hc = h.x + h.size / 2, hcY = h.y + h.size / 2;
  const d = Math.min(99, ...[...world.buildings].filter((b) => b.type === 'well' && !world.glitchHidden(b)).map((b) => Math.hypot(b.x + 0.5 - hc, b.y + 0.5 - hcY)));
  const scale = Math.round(Math.min(90, Math.max(world.cpuOff ? 40 : 64, (Math.min(camera.width, camera.height) * 0.42) / d)));
  const [sx, sy] = playAreaCenter();
  return cameraAimedAt(hc, hcY, sx, sy, camera.width, camera.height, scale);
}
/** Fresh board: only the CPU, glitches, and any traces the game drew (the Stage 1 "0" ring). */
function boardIsFresh(): boolean {
  return ![...world.buildings].some((b) => b.type !== 'well' && b.type !== 'hub' && !b.auto);
}
function closeUp() { const v = closeUpView(); camera.x = v.x; camera.y = v.y; camera.scale = v.scale; }

// ---------------------------------------------------------------- glitch draw-out (v0.7)
// New boards (sandbox, story stages 2 and 3, Stage 1 once the CPU is on): the camera pulls back to show every glitch and
// each one draws its own number as a trace before the player's eyes. Any click, key or wheel finishes it at once and
// hands the camera over. Afterwards the camera eases back in to the usual close-up.
let drawout: DrawOut | null = null;
/** v1.2.2: the opening "cinematic" is running (draw-out, its short hold, and the ease back to the close-up). */
let introOn = false;
let introReturn = false;
/** The camera view that shows every stream being drawn (and the CPU), centred in the free play area. */
function introView(): { x: number; y: number; scale: number } {
  const pts: [number, number][] = [];
  for (const b of world.buildings) if (b.type === 'well' && !world.glitchHidden(b)) pts.push([b.x, b.y]);
  if (drawout) for (const st of drawout.strokes) for (const c of st.cells) pts.push(c);
  const h = world.hub; pts.push([h.x, h.y], [h.x + h.size, h.y + h.size]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const area = playAreaRect(camera.width, camera.height, settings.uiScale, hud.compact, hud.touchMode);
  return introCamera(Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1, area, camera.width, camera.height, camera.minScale);
}
function endIntro() {
  introOn = false;
  introReturn = false;
  hud.setCinematicHold(false);
}
let drawHold = 0;
let camAnim: { from: { x: number; y: number; scale: number }; to: { x: number; y: number; scale: number }; t: number; dur: number } | null = null;
function startDrawout(glitches: Building[]) {
  drawout = new DrawOut(world, glitches);
  if (!drawout.strokes.length) { drawout = null; return; }
  drawHold = 0;
  camAnim = null;
  // fit every glitch and its digit on screen, inside the free play area (clear of panels, toolbar, phone bars)
  camAnim = { from: { x: camera.x, y: camera.y, scale: camera.scale }, to: introView(), t: 0, dur: world.cpuOff || world.tick > 30 ? 0.9 : 0.01 };
  introOn = true;
  introReturn = false;
  hud.setCinematicHold(true);
  sfx('tip');
}
/** Finish the draw-out now and leave the camera where it is (the player took over). */
function skipDrawout() {
  if (!drawout && !camAnim && !introOn) return;
  if (drawout?.finish()) onEdit();
  drawout = null;
  camAnim = null;
  if (introOn) endIntro();
}
for (const ev of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(ev, (e) => {
  if (hud.splashOpen || (!drawout && !camAnim && !introOn)) return;
  if (ev === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes((e as KeyboardEvent).key)) return;
  skipDrawout();
}, true);
function updateDrawout(dt: number) {
  if (camAnim) {
    camAnim.t += dt;
    const k = Math.min(1, camAnim.t / camAnim.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    camera.x = camAnim.from.x + (camAnim.to.x - camAnim.from.x) * e;
    camera.y = camAnim.from.y + (camAnim.to.y - camAnim.from.y) * e;
    camera.scale = camAnim.from.scale + (camAnim.to.scale - camAnim.from.scale) * e;
    if (k >= 1) camAnim = null;
  }
  // v1.2.2: the ease back to the close-up is part of the opening; tips wait until it is over
  if (introOn && introReturn && !camAnim) endIntro();
  if (!drawout || hud.splashOpen || hud.modalOpen) return;
  // keep the streams being drawn framed (e.g. after the window is resized mid-opening)
  if (introOn && !camAnim) {
    const v = introView(), k = Math.min(1, dt * 4);
    camera.x += (v.x - camera.x) * k;
    camera.y += (v.y - camera.y) * k;
    camera.scale += (v.scale - camera.scale) * k;
  }
  const before = drawout.laid;
  if (drawout.update(dt)) onEdit();
  if (drawout.laid > before) drawTick(drawout);
  if (drawout.finished) {
    drawHold += dt;
    if (drawHold > 1.6) {
      // the digits are drawn and filling with numbers: ease back in to the usual close-up
      drawout = null;
      camAnim = { from: { x: camera.x, y: camera.y, scale: camera.scale }, to: closeUpView(), t: 0, dur: 1.4 };
      introReturn = true;
    }
  }
}
/** v1.2.2: a soft rising tick as each new piece of the digits is drawn (pitch rises through the opening). */
function drawTick(d: DrawOut) {
  const total = d.strokes.reduce((a, st) => a + st.cells.length, 0) || 1;
  audio.drawTick(Math.min(1, d.laid / total));
}

/** Leaving the title screen into the game: tips, and the first-time "WASD / wheel" note. */
function openPendingDraft(bonusPts = 0, bonusSec = 0) {
  if (world.mode !== 'survival' || !world.survival?.pendingDraft) return;
  paused = true;
  hud.showDraft(world.survival.pendingDraft, bonusPts, bonusSec, (idx) => {
    const picked = world.pickDraft(idx);
    paused = false;
    autosave(true);
    if (picked) hud.toast(`DRAFTED: ${picked.title}`, 'cyan');
    sfx('unlock');
  });
}

function enterGame() {
  preparedStory = null;
  paused = false;
  startupSound();
  if (world.mode === 'survival' && world.survival) {
    if (world.survival.gameOver) {
      paused = true;
      const { best, isNewBest } = recordSurvivalBest(world.survival.wavesCleared, world.survival.goalsCleared, world.survival.endless || world.survival.wavesCleared >= 6);
      hud.showSurvivalOver(world, best, isNewBest, () => startSurvival(true), () => hud.showSplash());
      return;
    }
    if (world.survival.pendingDraft) {
      const spec = waveSpec(world.survival.wave);
      openPendingDraft(spec.pointBonus, spec.timeBonus);
      return;
    }
    if (world.survival.wave6Won) {
      paused = true;
      const { best, isNewBest } = recordSurvivalBest(world.survival.wavesCleared, world.survival.goalsCleared, true);
      hud.showSurvivalComplete(world, best, isNewBest, () => startNextSurvivalWave(true), () => hud.showSplash());
      return;
    }
    if (world.stageComplete) {
      paused = true;
      hud.showSurvivalWaveClear(world, () => startNextSurvivalWave(false));
      return;
    }
  }
  if (world.stageComplete && !world.allDone) { paused = true; hud.showStageComplete(world, () => startNextStage()); return; }
  if (world.tick < 5 && boardIsFresh()) closeUp();
  if (!settings.seenNav) {
    navMoved = navZoomed = false;
    hud.showNavNote(() => { settings.seenNav = true; saveSettings(settings); });
  }
  showFirstTips();
}

function startSurvival(fresh: boolean) {
  if (world.mode !== 'survival' || !fresh) autosave(true);
  if (!fresh) {
    const loaded = world.mode === 'survival' && !world.survival?.gameOver ? world : loadGame(camera, 'survival');
    if (loaded && loaded.mode === 'survival' && !loaded.survival?.gameOver && loaded.hasPlayed()) {
      world = loaded;
      migrationNotice();
      lastDelivered = world.totalDelivered;
      input.tool = null; input.deleteMode = false; input.selected = null;
      setLastMode('survival');
      hud.hideTipBox();
      hud.toast(`SURVIVAL · WAVE ${world.stage} · ${world.survival?.points ?? 0} PTS`, 'cyan');
      enterGame();
      return;
    }
  }
  clearSave('survival');
  const w = new World(newSeed(), 1);
  w.setupSurvival();
  world = w;
  hud.hideTipBox();
  settings.goalsCollapsed = false; saveSettings(settings);
  freshView();
  startDrawout([...world.buildings].filter((b) => b.type === 'well'));
  autosave(true);
  startupSound();
  hud.toast(`SURVIVAL · WAVE 1 · ${SURVIVAL_START_POINTS} PTS · 2:30 CLOCK`, 'cyan');
}

function startNextSurvivalWave(enterEndless: boolean) {
  world.nextSurvivalWave(enterEndless);
  lastDelivered = world.totalDelivered;
  closeUp();
  input.tool = null; input.deleteMode = false; input.selected = null;
  paused = false;
  autosave(true);
  const spec = waveSpec(world.stage);
  hud.toast(`${world.survival?.endless ? 'ENDLESS · ' : ''}WAVE ${world.stage} · ${spec.hub}×${spec.hub} CPU · ${world.survival?.points ?? 0} PTS REFUNDED`, 'cyan');
  startDrawout([...world.buildings].filter((b) => b.type === 'well'));
}

function continueSandbox() {
  autosave(true);
  const w = loadGame(camera, 'sandbox');
  if (!w) { hud.showSandbox(); return; }
  world = w;
  migrationNotice();
  lastDelivered = world.totalDelivered;
  input.tool = null; input.deleteMode = false; input.selected = null;
  setLastMode('sandbox');
  hud.hideTipBox();
  hud.toast(`SANDBOX · ${world.hub.size}×${world.hub.size} CPU · SEED ${world.seed}`, 'cyan');
  enterGame();
}

function onEdit() { dirty = true; }

/** Tell the player once when an old save's removed pieces were turned into plain streams. */
function migrationNotice() {
  const n = lastMigration.mergers + lastMigration.routers + lastMigration.tools;
  if (!n) return;
  hud.toast(`OLD SAVE: ${n} REMOVED PIECE${n > 1 ? 'S' : ''} TURNED INTO STREAMS. CHECK THOSE SPOTS.`, 'wrap');
  lastMigration.mergers = lastMigration.routers = lastMigration.tools = 0;
}

/** Autosave: every few seconds when something changed, and whenever the tab is hidden or closed. */
function autosave(force = false) {
  if (!dirty && !force) return;
  saveGame(world, camera);
  setLastMode(world.mode);
  dirty = false;
}
setInterval(() => autosave(), 4000);
window.addEventListener('beforeunload', () => autosave(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(true); });

function freshView() {
  lastDelivered = world.totalDelivered;
  closeUp();
  input.tool = null; input.deleteMode = false; input.selected = null;
  paused = false;
}

function resetGame() {
  clearSave('story');
  world = new World();
  settings.seenTipL1 = false; settings.seenTipL2 = false; settings.goalsCollapsed = true; saveSettings(settings);
  freshView();
  dirty = true;
  hud.toast(`NEW GAME · SEED ${world.seed} · STAGE 1`);
}

function playSandbox(cfg: SandboxConfig & { seed?: number }) {
  autosave(true); // keep the story save
  const w = new World(cfg.seed ?? newSeed(), 1);
  w.setupSandbox(cfg);
  world = w;
  hud.hideTipBox();
  settings.goalsCollapsed = true; saveSettings(settings); // a new game starts with the goals folded
  freshView();
  startDrawout([...world.buildings].filter((b) => b.type === 'well'));
  autosave(true);
  startupSound();
  hud.toast(`SANDBOX · ${cfg.hub}×${cfg.hub} CPU · ${world.levelCount} GOALS · ${cfg.wells} GLITCHES · SEED ${world.seed}`, 'cyan');
}

function backToStory() {
  autosave(true); // keep the sandbox save
  world = loadGame(camera, 'story') ?? new World();
  migrationNotice();
  if (world.tick === 0 && boardIsFresh()) closeUp();
  lastDelivered = world.totalDelivered;
  input.tool = null; input.deleteMode = false; input.selected = null;
  paused = false;
  setLastMode('story');
  hud.toast(world.allDone ? 'STORY · FREE BUILD' : `STORY · STAGE ${world.stage}`);
}

function startNextStage() {
  const was = world.stage;
  world.nextStage();
  lastDelivered = world.totalDelivered;
  if (world.stage !== was) closeUp(); else { camera.x = 0.5; camera.y = 0.5; }
  input.tool = null; input.deleteMode = false; input.selected = null;
  paused = false;
  autosave(true);
  if (world.allDone) hud.toast(world.mode === 'sandbox' ? 'SANDBOX CLEARED · FREE BUILD' : 'STORY COMPLETE · FREE BUILD');
  else if (world.stage !== was) {
    hud.toast(`STAGE ${world.stage} · ${world.levelCount} LEVELS · GLITCHES FEED ${world.wellOutputs} SIDES`);
    startDrawout([...world.buildings].filter((b) => b.type === 'well'));
  }
}

/**
 * What the first tips point at, while their step is not done yet (pulsing highlight on the toolbar and the board):
 *   S1L1: the Stream button, pin L1 and the glitches.   S1L2: the Add button, pin L2 (and the corners while the tip is open).
 */
function updateHighlights(): Highlight | null {
  let tools: ToolId[] = [];
  let hl: Highlight | null = null;
  if (world.mode === 'story' && world.stage === 1 && !world.allDone && !hud.splashOpen) {
    if (!world.cornersOn) { tools = ['belt']; hl = { pins: [0], corners: false, wells: true }; }
    else if (world.reached >= 1 && !world.liveNow[1] && !(world.reached > 1)) { tools = ['adder']; hl = { pins: [1], corners: hud.tipOpen, wells: false }; }
  }
  tools = tools.filter((t) => input.tool !== t);
  const key = tools.join();
  if (key !== lastHlKey) { lastHlKey = key; hud.setHighlight(tools); }
  return hl;
}

/** First-time tips: Stage 1 Level 1 (how to start), and Stage 1 Level 2 (the corners). */
function showFirstTips() {
  if (world.mode !== 'story' || world.stage !== 1 || world.allDone) return;
  if (world.reached === 0 && !world.cornersOn && !settings.seenTipL1) {
    hud.showTipBox('WELCOME TO NUMBERZ',
      hud.touchMode
        ? '<ul><li>Tap the STREAM tool in the toolbar.</li><li>Tap the end of the 0’s stream, then the CPU, then ✓ to connect the 0 to the CPU and start the game.</li></ul>'
        : '<ul><li>Select the stream tool from the toolbar or hit [1]</li><li>Connect the 0 with the CPU to start the game.</li></ul>',
      () => { settings.seenTipL1 = true; saveSettings(settings); });
  } else if (world.reached >= 1 && !settings.seenTipL2) showTipL2();
}
function showTipL2() {
  if (settings.seenTipL2) return;
  settings.seenTipL1 = true;
  hud.showTipBox('Unlocking Tools',
    '<ul><li>The CPU is now ON and Glitched numbers are streaming onto the board!</li><li>Use your tools to transform the glitches into usable numbers, raw/glitched numbers are NOT accepted by the CPU.</li><li>Supply the green side inputs of the CPU with the requested numbers.</li><li>The cyan corners are optional but recommended as they will unlock new tools for use.</li></ul>',
    () => { settings.seenTipL2 = true; saveSettings(settings); });
}

function resize() {
  dpr = window.devicePixelRatio || 1;
  camera.width = window.innerWidth;
  camera.height = window.innerHeight;
  canvas.width = Math.round(camera.width * dpr);
  canvas.height = Math.round(camera.height * dpr);
  rain.resize(window.innerWidth, window.innerHeight);
  applyZoomLimit();
}
/** v1.2.1: on touch a pinch may zoom out until the whole board fits; mouse and keyboard keep the old limit. */
function applyZoomLimit() {
  camera.minScale = hud?.touchMode ? touchMinScale(camera.width, camera.height) : MIN_SCALE;
}
window.addEventListener('touchstart', () => setTimeout(applyZoomLimit, 0), { passive: true, once: true });
window.addEventListener('resize', resize);
resize();

/** Turn world events into HUD feedback. */
function handleEvents() {
  for (const e of world.events) {
    if (e.kind === 'stage') {
      paused = true;
      autosave(true);
      sfx('payoff'); // v0.9: the build-up from the final stream ends in the big payoff
      if (world.mode === 'survival') hud.showSurvivalWaveClear(world, () => startNextSurvivalWave(false));
      else hud.showStageComplete(world, () => startNextStage());
    } else if (e.kind === 'draft') {
      dirty = true;
      autosave(true);
      sfx('level');
      openPendingDraft(e.bonusPts, e.bonusSec);
    } else if (e.kind === 'survivalComplete') {
      paused = true;
      const s = world.survival!;
      const { best, isNewBest } = recordSurvivalBest(s.wavesCleared, s.goalsCleared, true);
      autosave(true);
      sfx('payoff');
      hud.showSurvivalComplete(world, best, isNewBest, () => startNextSurvivalWave(true), () => hud.showSplash());
    } else if (e.kind === 'survivalOver') {
      paused = true;
      const s = world.survival!;
      const { best, isNewBest } = recordSurvivalBest(s.wavesCleared, s.goalsCleared, s.endless || s.wavesCleared >= 6);
      clearSave('survival');
      sfx('error');
      hud.showSurvivalOver(world, best, isNewBest, () => startSurvival(true), () => hud.showSplash());
    } else if (e.kind === 'live') {
      // v0.9: the stream that makes every pin live (a stage's final connection) starts the build-up through the hold
      if (!world.stageComplete && !world.allDone && world.levelCount > 0 && world.liveNow.every(Boolean)) sfx('buildup');
      else sfx('live');
    } else if (e.kind === 'scored') {
      const res = recordBest(bestKey(world, e.level - 1), e.score);
      lastScore = { score: e.score, res };
      if (settings.goalPopups && world.mode !== 'survival') hud.showResult(e.score, res, `${world.mode === 'sandbox' ? 'SANDBOX' : `STAGE ${world.stage}`} · L${e.level} = ${fmt(world.goals[e.level - 1])}`);
    } else if (e.kind === 'unlock') {
      dirty = true;
      sfx('level');
      hud.toast(`L${e.level} OPEN · WANTS ${fmt(world.goals[e.level - 1])}`);
      if (world.mode === 'story' && world.stage === 1 && e.level === 2) showTipL2();
    } else if (e.kind === 'corners') {
      dirty = true;
      hud.toast(world.mode === 'story' && world.stage === 1 ? 'CPU ONLINE · GLITCHES REVEALED · CORNERS AWAKE · NEW TOOL: ADD' : 'CPU ONLINE · CORNERS AWAKE · NEW TOOL: ADD', 'cyan');
      if (world.mode === 'story' && world.stage === 1) startDrawout([...world.buildings].filter((b) => b.type === 'well' && b.value !== 0));
      sfx(world.mode === 'story' && world.stage === 1 ? 'powerup' : 'unlock'); // v0.9: the CPU powering on for the first time
    } else if (e.kind === 'broken') {
      dirty = true;
      audio.stopRiser(false); // a stream broke during the hold: the build-up fades out
      hud.toast(`L${e.level} BROKEN · RECONNECT ${fmt(world.goals[e.level - 1])}`, 'bad');
    } else if (e.kind === 'upgrade') {
      dirty = true;
      const tr = UPGRADES.tracks[e.track];
      hud.toast(`UNLOCKED: ${e.reward.toUpperCase()} (${tr.name} CORNER)`, 'cyan');
      sfx('unlock');
    } else if (e.kind === 'reject' && e.raw) {
      const now = performance.now();
      if (now - lastRawToast > 6000) {
        lastRawToast = now;
        hud.centerAlert(`<div class="ah">RAW ${fmt(e.v)} REFUSED</div><div>The CPU only takes tool-made numbers. Run it through a tool first.</div>`, 'bad', 4000, true);
        sfx('error');
      }
    } else if (e.kind === 'clamp') {
      const parts = [e.op.a, e.op.b, e.op.c].filter((x): x is number => x !== null).map(fmt);
      const text = `MAX · ${parts.length > 1 ? parts.join(` ${e.sym} `) : `${parts[0]}${e.sym}`} = ${fmt(e.op.raw)} → ${fmt(e.op.r)}`;
      const now = performance.now();
      if (!settings.seenClamp) {
        settings.seenClamp = true; saveSettings(settings);
        const cap = e.cap;
        hud.centerAlert(e.neg
          ? `<div class="ah">−${cap} IS THE LOWEST</div><div>${text.slice(6)}. Lower results stay at −${cap}.</div>`
          : `<div class="ah">${cap} IS THE MAX</div><div>${text.slice(6)}. Bigger results stay at ${cap}.</div>`, 'warn', 5500);
        sfx('notice');
        wrapToasts.set(text, now);
      } else if ((wrapToasts.get(text) ?? -1e9) < now - 10000) { wrapToasts.set(text, now); hud.toast(text, 'wrap'); }
    }
  }
  world.events.length = 0;
}

/** The voice of the status line. */
function statusLine(): [string, string] {
  const now = performance.now();
  if (now < deniedUntil) return [`ACCESS DENIED. ${deniedMsg}`, 'bad'];
  if (now < modeUntil) return [`MODE · ${modeMsg}`, 'ok'];
  if (paused && !hud.modalOpen) return ['PAUSED · SPACE TO RESUME', 'warn'];
  const rj = world.lastReject;
  if (rj && world.tick - rj.tick < TICK_HZ * 2) {
    const hp = world.hubPin(rj.x, rj.y, rj.side);
    if (hp?.kind === 'goal') {
      const st = world.levelState(hp.index);
      if (st === 'locked') return [`PIN L${hp.index + 1} REFUSED ${fmt(rj.v)}: GET EARLIER LEVELS LIVE FIRST`, 'warn'];
      if (rj.v === world.goals[hp.index]) return [`CPU REFUSED RAW ${fmt(rj.v)}: TOOL-MADE NUMBERS ONLY`, 'warn'];
      return [`PIN L${hp.index + 1} REFUSED ${fmt(rj.v)}: IT WANTS ${fmt(world.goals[hp.index])}`, 'warn'];
    }
    if (hp?.kind === 'corner') {
      const tr = UPGRADES.tracks[hp.track];
      const g = world.upgradeGoal(hp.track);
      if (!world.cornersOn) return ['CORNERS ARE OFF UNTIL L1', 'warn'];
      if (!g) return [`${tr.name} CORNER IS DONE`, 'warn'];
      return [`${tr.name} CORNER REFUSED ${fmt(rj.v)}. WANTS TOOL-MADE ${tierLabel(g)}.`, 'warn'];
    }
    return [`CPU REFUSED ${fmt(rj.v)}.`, 'warn'];
  }
  const touch = hud.touchMode;
  if (input.deleteMode) return [touch ? 'DELETE: TAP TO REMOVE · HOLD A STREAM TO REMOVE ALL OF IT' : 'DELETE: CLICK OR DRAG TO REMOVE · ESC STOPS', 'bad'];
  if (input.selected && !input.tool && world.buildings.has(input.selected)) {
    const st = input.selected.type;
    if (st === 'wormin' || st === 'wormout') return ['WORMHOLE · RIGHT-CLICK DELETES BOTH ENDS', 'ok'];
    const id = TOOL_ORDER.find((k) => TOOL_INFO[k].type === st);
    if (id) return [touch ? `${TOOL_INFO[id].label} SELECTED · ROTATE TURNS IT · T SWITCHES` : `${TOOL_INFO[id].label} SELECTED · R ROTATE · RIGHT-CLICK DELETE`, 'ok'];
  }
  if (input.tool) {
    const t = TOOL_INFO[input.tool];
    if (input.tool === 'wormhole') {
      const wp = input.wormPending;
      if (wp) return [input.wormReach.length ? (touch ? 'TAP A LIT SQUARE FOR THE EXIT' : 'CLICK A LIT SQUARE FOR THE EXIT · ESC CANCELS') : 'NO FREE SQUARE AHEAD · ESC CANCELS', 'ok'];
      if (touch) return [`WORMHOLE: TAP ENTRANCE, THEN EXIT (1–4 AHEAD) · ROTATE TURNS · FACING ${['UP', 'RIGHT', 'DOWN', 'LEFT'][input.rot]}`, ''];
      return [`WORMHOLE: CLICK ENTRANCE, THEN EXIT (1–4 AHEAD) · R TURNS · FACING ${['UP', 'RIGHT', 'DOWN', 'LEFT'][input.rot]}`, ''];
    }
    if (input.tool === 'belt') return [touch ? (input.route.active ? (input.route.ready ? 'TAP ✓ TO BUILD · TAP A SQUARE TO BEND IT' : 'TAP WHERE THE STREAM ENDS') : 'STREAM: TAP WHERE IT STARTS') : `STREAM: DRAG TO DRAW · RIGHT-CLICK DELETES · ESC DROPS`, ''];
    const tmode = HAS_MODE.has(TOOL_INFO[input.tool].type) ? ` · T: ${modeName(input.tool, input.placeMode[input.tool] ?? 0)}` : '';
    return [`${t.label}: ${touch ? 'TAP TO PLACE · ROTATE TURNS' : 'CLICK TO PLACE · R ROTATE'}${tmode} · FACING ${['UP', 'RIGHT', 'DOWN', 'LEFT'][input.rot]}`, ''];
  }
  const hv = input.hover ? world.get(input.hover[0], input.hover[1]) : undefined;
  if (hv) {
    if (hv.type === 'hub') {
      const hp = world.hubPin(input.hover![0], input.hover![1], 0) ?? world.hubPin(input.hover![0], input.hover![1], 2);
      if (hp?.kind === 'corner') {
        const g = world.upgradeGoal(hp.track);
        return [g ? `${UPGRADES.tracks[hp.track].name} CORNER: ${world.upCount[hp.track]}/${g.count} TOOL-MADE ${tierLabel(g)} → ${g.reward.toUpperCase()}` : world.cornersOn ? 'CORNER DONE.' : 'CORNERS WAKE AFTER L1.', ''];
      }
      return ['CPU: ONE PIN PER LEVEL (L1, L2…) · CORNERS UNLOCK TOOLS · TOOL-MADE NUMBERS ONLY', ''];
    }
    if (hv.type === 'well' && world.glitchHidden(hv)) return ['GLITCH ?: SHOWS ITS NUMBER AFTER L1', ''];
    if (hv.type === 'well') {
      const conn = ([0, 1, 2, 3] as const).filter((d) => world.wellSideConnected(hv, d)).length;
      return [`GLITCH ${hv.value}: RAW, UNSTABLE STREAM · ${hv.outs.length}/${world.wellOutputs} SIDES${conn > hv.outs.length ? ` · RED X: ONLY ${world.wellOutputs} SIDES THIS STAGE` : ''}`, ''];
    }
    if (hv.type === 'wormin' || hv.type === 'wormout') {
      const linked = hv.type === 'wormin' ? world.wormExitOf(hv) : world.wormEntranceOf(hv);
      return [`WORMHOLE ${hv.type === 'wormin' ? 'ENTRANCE' : 'EXIT'}${linked ? '' : ' (NOT LINKED)'} · Q COPY · RIGHT-CLICK DELETES BOTH`, ''];
    }
    const id = TOOL_ORDER.find((k) => TOOL_INFO[k].type === hv.type);
    if (!id) return ['', ''];
    const f = (n: number | null) => (n === null ? '-' : fmt(n));
    let held = '';
    if (TWO_IN.has(hv.type)) held = ` [A=${f(hv.a)} B=${f(hv.b)}${hv.type === 'adder' ? ` C=${f(hv.c)}` : ''}]`;
    else if (ONE_IN.has(hv.type)) held = ` [IN=${f(hv.a)}]`;
    let modeTxt = '';
    if (HAS_MODE.has(hv.type)) modeTxt = ` · ${modeName(hv.type, world.modeOf(hv))} (T SWITCHES)`;
    if (hv.type === 'repeater') held = ` [IN=${f(hv.a)} OUT=${f(hv.out)}${hv.out !== null ? ` ×${hv.rep}` : ''}]`;
    if (hv.blocked && hv.type === 'exponent') return [`EXPONENT: A NEGATIVE POWER HAS NO WHOLE ANSWER. IT WAITS: FEED THE POWER 0 OR MORE (T SWAPS A AND B).`, 'warn'];
    if (hv.blocked && hv.type === 'factorial') return [`FACTORIAL: ${f(hv.a)}! HAS NO ANSWER. IT WAITS: FEED IT 0 OR MORE.`, 'warn'];
    return [`${TOOL_INFO[id].label}${held}${modeTxt} · R ROTATE · Q COPY · RIGHT-CLICK DELETE`, ''];
  }
  if (world.allDone) return [world.mode === 'sandbox' ? 'SANDBOX CLEARED · FREE BUILD' : 'STORY COMPLETE · FREE BUILD', ''];
  const live = world.liveNow.filter(Boolean).length;
  const cur = world.current;
  if (cur === -1) return [`ALL ${world.levelCount} STREAMS LIVE. HOLDING… ${Math.min(world.holdTicks / TICK_HZ, 99).toFixed(1)}s`, 'ok'];
  if (world.levelState(cur) === 'broken') return [`L${cur + 1} BROKEN · RECONNECT ${fmt(world.goals[cur])} TO PIN L${cur + 1}`, 'bad'];
  if (!world.cornersOn && world.mode === 'story') return ['CPU OFF · RUN THE 0 STREAM INTO THE GLOWING PIN', 'warn'];
  if (world.tick - lastDeliveryTick < TICK_HZ * 1.5) return [`SYSTEM ONLINE. ${live}/${world.levelCount} STREAMS LIVE. NEXT: ${fmt(world.goals[cur])} INTO PIN L${cur + 1}.`, ''];
  return [`SYSTEM ONLINE. AWAITING ${fmt(world.goals[cur])} ON PIN L${cur + 1}.`, ''];
}

/** v1.2: the tap-route stream being planned (touch), for the board preview and the floating ✓ / ✗. */
function routePreview() {
  const c = input.routeCheck;
  if (!c) return null;
  return { cells: c.cells, waypoints: input.route.waypoints(), valid: c.valid, bad: c.bad, ready: input.route.ready };
}
function routeHud() {
  const c = input.routeCheck;
  if (!c || !input.route.ready) return null;
  const [ex, ey] = input.route.end!;
  const [l, t] = camera.worldToScreen(ex, ey), [r, b] = camera.worldToScreen(ex + 1, ey + 1);
  return { ready: true, valid: c.valid, anchor: { left: l, top: t, right: r, bottom: b } };
}

let acc = 0;
let lastT = performance.now();
let hudAcc = 0;
function frame(t: number) {
  const realDt = Math.min(0.25, (t - lastT) / 1000);
  lastT = t;
  fps = fps * 0.95 + (1 / Math.max(realDt, 0.001)) * 0.05;
  input.update(realDt);
  updateDrawout(realDt);
  // ---- the clock: fixed steps
  if (!paused && !hud.modalOpen) {
    acc += realDt;
    let n = 0;
    while (acc >= DT && n < 30) { world.step(); acc -= DT; n++; }
    if (n >= 30) acc = 0; // fell far behind (tab was hidden): don't spiral
  }
  if (world.totalDelivered !== lastDelivered) { if (world.totalDelivered > lastDelivered) lastDeliveryTick = world.tick; lastDelivered = world.totalDelivered; dirty = true; }
  handleEvents();
  syncSurvivalCover();
  const hlBoard = updateHighlights();
  // ---- the drawing
  rain.update(realDt, settings);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const view: ViewState = {
    tool: input.tool, rot: input.rot, deleteMode: input.deleteMode, hover: input.hover,
    previews: settings.previews, time: t / 1000, alpha: paused ? 0 : acc / DT, placeMode: input.placeMode,
    ui: settings.uiScale, selected: input.selected, hl: hlBoard, avoid: hud.tipRect(),
    wormPending: input.wormPending, wormReach: input.wormReach,
    route: routePreview(),
    hold: input.hold ? { tiles: input.hold.tiles, p: (performance.now() - input.hold.start) / HOLD_MS } : null,
  };
  render(ctx, camera, world, view, dpr);
  hudAcc += realDt;
  if (hudAcc > 0.08) {
    hudAcc = 0;
    const [status, cls] = statusLine();
    const where = world.mode === 'survival' ? `WAVE ${world.stage}` : world.mode === 'sandbox' ? 'SANDBOX' : `STAGE ${world.stage}/${LAST_STAGE}${world.allDone ? '✓' : ''}`;
    hud.update(world, {
      tool: input.tool, deleteMode: input.deleteMode, paused, status, statusClass: cls,
      route: routeHud(),
      meta: `${where} · NUMBERS ${world.tokenCount()} · ZOOM ${Math.round((camera.scale / 56) * 100)}% · ${Math.round(fps)} FPS`,
      selected: !!input.selected && world.buildings.has(input.selected),
    });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (world.tick === 0 && boardIsFresh()) closeUp();
// The title screen comes first. The game waits behind it (paused) until Story or Sandbox.
hud.showSplash();
migrationNotice();
if (hadOldSave) hud.toast('YOUR VERY OLD SAVE CAN\'T BE USED. STARTING FRESH.', 'wrap');
if (forcedSeed !== undefined) history.replaceState(null, '', location.pathname); // a reload continues the save
void CORNER_SHORT;

// Read-only handle for the automated play-test script (scripts/playtest.mjs).
(window as unknown as { __numberz: unknown }).__numberz = {
  get world() { return world; },
  camera,
  input,
  hud,
  tileCenter: (x: number, y: number) => camera.worldToScreen(x + 0.5, y + 0.5),
  stages: STAGES,
  nextStage: () => startNextStage(),
  playSandbox: (cfg: SandboxConfig & { seed?: number }) => playSandbox(cfg),
  startSurvival: (fresh = true) => startSurvival(fresh),
  setPaused: (p: boolean) => { paused = p; },
  get paused() { return paused; },
  save: () => autosave(true),
  settings,
  audio,
  applySettings: () => applySettings(),
  showSplash: () => hud.showSplash(),
  playAreaCenter,
  closeUpView,
  get drawout() { return drawout ? { laid: drawout.laid, strokes: drawout.strokes.length, finished: drawout.finished, cells: drawout.strokes.map((st) => ({ v: st.glitch.value, gx: st.glitch.x, gy: st.glitch.y, n: st.cells.length })) } : null; },
  get camAnim() { return !!camAnim; },
  skipDrawout: () => skipDrawout(),
  startDrawout: () => startDrawout([...world.buildings].filter((b) => b.type === 'well')),
  drawOnly: (gs: Building[]) => { drawout = new DrawOut(world, gs); drawHold = 0; camAnim = null; },
  arrowSeen,
  colorFor: (v: number) => colorFor(v),
  get lastScore() { return lastScore; },
  get intro() { return { on: introOn, returning: introReturn, held: hud.cinematicHeld }; },
};
