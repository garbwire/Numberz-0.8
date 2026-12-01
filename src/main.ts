/**
 * Numberz entry point: wires the simulation (World), drawing (render), input, rain, and HUD together.
 *
 * The game loop keeps two jobs apart:
 *   1. the CLOCK: world.step() runs exactly TICK_HZ times per second of game time (fixed steps), and
 *   2. the DRAWING: render() runs on every screen refresh and only shows the current truth.
 */
import './style.css';
import { Camera } from './game/camera';
import { Input, modeName } from './game/input';
import { Rain } from './game/rain';
import { arrowSeen, fmt, render, type Highlight, type ViewState } from './game/render';
import { GameAudio, type Sfx } from './game/audio';
import type { ToolId } from './game/types';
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
let world = (forcedSeed === undefined ? loadGame(camera, lastMode()) ?? (lastMode() === 'sandbox' ? loadGame(camera, 'story') : null) : null) ?? new World(forcedSeed);
if (forcedSeed !== undefined) { settings.seenTipL1 = false; settings.seenTipL2 = false; }
let dirty = false;
let paused = false;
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
  togglePause: () => { paused = !paused; },
  clearFloor: () => { input.history.begin(world); world.clearFloor(); input.history.commit(world); onEdit(); hud.toast('FLOOR CLEARED. GLITCHES AND CPU KEPT. (CTRL+Z BRINGS IT BACK)'); },
  resetSave: () => resetGame(),
  nextStage: () => startNextStage(),
  seed: () => world.seed,
  settingsChanged: () => applySettings(),
  mode: () => world.mode,
  playSandbox: (cfg) => playSandbox(cfg),
  backToStory: () => backToStory(),
  edited: () => onEdit(),
  startStory: (fresh) => { if (fresh) resetGame(); else if (world.mode !== 'story') backToStory(); enterGame(); },
  continueSandbox: () => continueSandbox(),
  hasSave: (mode) => saveLabel(mode),
  sound: (n) => sfx(n as Sfx),
  toggleGoals: () => toggleGoals(),
  undo: () => input.undo(),
  canUndo: () => input.history.canUndoOn(world),
  toggleCorners: () => { settings.cornersCollapsed = !settings.cornersCollapsed; saveSettings(settings); sfx('click'); },
}, settings);
hud.setUiScale(settings.uiScale);

const input = new Input(canvas, camera, () => world, {
  onEdit: () => onEdit(),
  onDenied: (msg) => { deniedMsg = msg; deniedUntil = performance.now() + 2800; sfx('error'); },
  togglePause: () => { paused = !paused; },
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
  toggleMute: () => { settings.muted = !settings.muted; applySettings(); hud.toast(settings.muted ? 'SOUND MUTED (K)' : 'SOUND ON (K)'); },
  toggleGoals: () => toggleGoals(),
  escInfo: () => hud.escInfo(),
  closePanel: () => hud.closePanel(),
  openSettings: () => hud.openSettings(),
  openCalc: () => { hud.showCalc(); sfx('notice'); },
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
function saveLabel(mode: 'story' | 'sandbox'): string | null {
  if (mode === world.mode) return world.mode === 'sandbox' ? `${world.hub.size}×${world.hub.size} CPU` : world.allDone ? 'FREE BUILD' : `STAGE ${world.stage} · L${world.reached + 1}`;
  const p = peekSave(mode);
  if (!p) return null;
  return mode === 'sandbox' ? `${p.hub}×${p.hub} CPU` : p.allDone ? 'FREE BUILD' : `STAGE ${p.stage} · L${p.reached + 1}`;
}

/** The CPU close-up used when a board starts (bigger CPUs zoom out a little). */
function closeUpView(): { x: number; y: number; scale: number } {
  // close on the CPU, but zoomed out enough that the nearest glitch shows too where possible
  const h = world.hub, hc = h.x + h.size / 2, hcY = h.y + h.size / 2;
  const d = Math.min(99, ...[...world.buildings].filter((b) => b.type === 'well' && !world.glitchHidden(b)).map((b) => Math.hypot(b.x + 0.5 - hc, b.y + 0.5 - hcY)));
  const scale = Math.round(Math.min(90, Math.max(world.cpuOff ? 40 : 64, (Math.min(camera.width, camera.height) * 0.42) / d)));
  return { x: hc, y: hcY - (camera.height * 0.17) / scale, scale }; // CPU well below the middle: room for the centered tip above it
}
function closeUp() { const v = closeUpView(); camera.x = v.x; camera.y = v.y; camera.scale = v.scale; }

// ---------------------------------------------------------------- glitch draw-out (v0.7)
// New boards (sandbox, story stages 2 and 3, Stage 1 once the CPU is on): the camera pulls back to show every glitch and
// each one draws its own number as a trace before the player's eyes. Any click, key or wheel finishes it at once and
// hands the camera over. Afterwards the camera eases back in to the usual close-up.
let drawout: DrawOut | null = null;
let drawHold = 0;
let camAnim: { from: { x: number; y: number; scale: number }; to: { x: number; y: number; scale: number }; t: number; dur: number } | null = null;
function startDrawout(glitches: Building[]) {
  drawout = new DrawOut(world, glitches);
  if (!drawout.strokes.length) { drawout = null; return; }
  drawHold = 0;
  camAnim = null;
  // fit every glitch and its digit on screen (above the toolbar, left of the goals panel)
  const pts: [number, number][] = [];
  for (const b of world.buildings) if (b.type === 'well') pts.push([b.x, b.y]);
  for (const st of drawout.strokes) for (const c of st.cells) pts.push(c);
  const h = world.hub; pts.push([h.x, h.y], [h.x + h.size, h.y + h.size]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
  const availW = camera.width - 40, availH = camera.height - 150;
  const scale = Math.max(8, Math.min(40, availW / (x1 - x0 + 2), availH / (y1 - y0 + 2)));
  const target = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 40 / scale, scale };
  camAnim = { from: { x: camera.x, y: camera.y, scale: camera.scale }, to: target, t: 0, dur: world.cpuOff || world.tick > 30 ? 0.9 : 0.01 };
  sfx('tip');
}
/** Finish the draw-out now and leave the camera where it is (the player took over). */
function skipDrawout() {
  if (!drawout && !camAnim) return;
  if (drawout?.finish()) onEdit();
  drawout = null;
  camAnim = null;
}
for (const ev of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(ev, (e) => {
  if (hud.splashOpen || (!drawout && !camAnim)) return;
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
  if (!drawout || hud.splashOpen || hud.modalOpen) return;
  if (drawout.update(dt)) onEdit();
  if (drawout.finished) {
    drawHold += dt;
    if (drawHold > 1.6) {
      // the digits are drawn and filling with numbers: ease back in to the usual close-up
      drawout = null;
      camAnim = { from: { x: camera.x, y: camera.y, scale: camera.scale }, to: closeUpView(), t: 0, dur: 1.4 };
    }
  }
}

/** Leaving the title screen into the game: tips, and the first-time "WASD / wheel" note. */
function enterGame() {
  paused = false;
  startupSound();
  if (world.stageComplete && !world.allDone) { paused = true; hud.showStageComplete(world, () => startNextStage()); return; }
  if (world.tick < 5 && ![...world.buildings].some((b) => b.type !== 'well' && b.type !== 'hub')) closeUp();
  if (!settings.seenNav) {
    navMoved = navZoomed = false;
    hud.showNavNote(() => { settings.seenNav = true; saveSettings(settings); });
  }
  showFirstTips();
}

function continueSandbox() {
  autosave(true);
  const w = loadGame(camera, 'sandbox');
  if (!w) { hud.showSandbox(); return; }
  world = w;
  migrationNotice();
  lastDelivered = world.totalDelivered;
  input.tool = null; input.deleteMode = false; input.selected = null;
  paused = false;
  setLastMode('sandbox');
  hud.hideTipBox();
  startupSound();
  hud.toast(`SANDBOX · ${world.hub.size}×${world.hub.size} CPU · SEED ${world.seed}`, 'cyan');
}

function onEdit() { dirty = true; }

/** v0.9: tell the player once when a 0.8 save's Mergers / Routers were turned into plain traces. */
function migrationNotice() {
  const n = lastMigration.mergers + lastMigration.routers;
  if (!n) return;
  hud.toast(`SAVE FROM 0.8: ${n} MERGER/ROUTER SQUARE${n > 1 ? 'S' : ''} BECAME PLAIN TRACE${n > 1 ? 'S' : ''} (THE WORMHOLE REPLACES THEM).`, 'wrap');
  lastMigration.mergers = lastMigration.routers = 0;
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
  if (world.tick === 0 && world.buildings.size === [...world.buildings].filter((b) => b.type === 'well' || b.type === 'hub').length) closeUp();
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
  if (world.allDone) hud.toast(world.mode === 'sandbox' ? 'SANDBOX CLEARED. FREE BUILD.' : 'STORY COMPLETE. FREE BUILD · GLITCHES HAVE ALL 4 OUTPUTS.');
  else if (world.stage !== was) {
    hud.toast(`STAGE ${world.stage} · ${STAGES[world.stage - 1].hub}×${STAGES[world.stage - 1].hub} CPU · ${world.levelCount} STREAMS · GLITCHES FEED ${world.wellOutputs} SIDES`);
    startDrawout([...world.buildings].filter((b) => b.type === 'well'));
  }
}

/**
 * What the first tips point at, while their step is not done yet (pulsing glow on the toolbar and the board):
 *   S1L1: the Trace button, pin L1 and the wells.   S1L2: the Adder button, pin L2 (and the corners while the tip is open).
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
      '<b>Glitches</b> leak raw, unstable number streams. The CPU only accepts a stream once a <b>tool</b> has transformed it. The one exception: the <b>0</b> above the CPU, which switches it on.<br><br>1. Press <kbd>1</kbd> for the <b>Trace</b> tool.<br>2. Drag from the <b>end of the 0 stream</b> down to the <b>glowing pin</b>.<br><br>The <b>?</b> glitches reveal their numbers once the CPU is on.',
      () => { settings.seenTipL1 = true; saveSettings(settings); });
  } else if (world.reached >= 1 && !settings.seenTipL2) showTipL2();
}
function showTipL2() {
  if (settings.seenTipL2) return;
  settings.seenTipL1 = true;
  hud.showTipBox('TIP · THE CORNERS',
    'The CPU is on and the glitches drew their numbers. Make <b>1 + 2</b> with <b>Add</b> (<kbd>2</kbd>): continue the 1 and 2 streams into two of its pins (or <kbd>Shift</kbd> + right-click a stream away and draw your own), arrow toward pin <b>L2</b>.<br><br>The cyan <b>corners</b> unlock tools: feed one its number (tool-made) 5 times. Any <b>even</b> number at the top-left gives Multiply.',
    () => { settings.seenTipL2 = true; saveSettings(settings); });
}

function resize() {
  dpr = window.devicePixelRatio || 1;
  camera.width = window.innerWidth;
  camera.height = window.innerHeight;
  canvas.width = Math.round(camera.width * dpr);
  canvas.height = Math.round(camera.height * dpr);
  rain.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

/** Turn world events into HUD feedback. */
function handleEvents() {
  for (const e of world.events) {
    if (e.kind === 'stage') {
      paused = true;
      autosave(true);
      sfx('payoff'); // v0.9: the build-up from the final stream ends in the big payoff
      hud.showStageComplete(world, () => startNextStage());
    } else if (e.kind === 'live') {
      // v0.9: the stream that makes every pin live (a stage's final connection) starts the build-up through the hold
      if (!world.stageComplete && !world.allDone && world.levelCount > 0 && world.liveNow.every(Boolean)) sfx('buildup');
      else sfx('live');
    } else if (e.kind === 'scored') {
      const res = recordBest(bestKey(world, e.level - 1), e.score);
      lastScore = { score: e.score, res };
      hud.showResult(e.score, res, `${world.mode === 'sandbox' ? 'SANDBOX' : `STAGE ${world.stage}`} · L${e.level} = ${fmt(world.goals[e.level - 1])}`);
    } else if (e.kind === 'unlock') {
      dirty = true;
      sfx('level');
      hud.toast(`L${e.level} UNLOCKED · CPU WANTS ${fmt(world.goals[e.level - 1])}`);
      if (world.mode === 'story' && world.stage === 1 && e.level === 2) showTipL2();
    } else if (e.kind === 'corners') {
      dirty = true;
      hud.toast(world.mode === 'story' && world.stage === 1 ? 'CPU ONLINE · GLITCHES REVEALED · CORNERS AWAKE · NEW TOOL: ADD' : 'CPU ONLINE · CORNERS AWAKE · NEW TOOL: ADD', 'cyan');
      if (world.mode === 'story' && world.stage === 1) startDrawout([...world.buildings].filter((b) => b.type === 'well' && b.value !== 0));
      sfx(world.mode === 'story' && world.stage === 1 ? 'powerup' : 'unlock'); // v0.9: the CPU powering on for the first time
    } else if (e.kind === 'broken') {
      dirty = true;
      audio.stopRiser(false); // a stream broke during the hold: the build-up fades out
      hud.toast(`STREAM L${e.level} BROKEN · RECONNECT ${fmt(world.goals[e.level - 1])} TO CONTINUE`, 'bad');
    } else if (e.kind === 'upgrade') {
      dirty = true;
      const tr = UPGRADES.tracks[e.track];
      hud.toast(`${tr.name} CORNER · TIER ${e.tier} · UNLOCKED: ${e.reward.toUpperCase()}`, 'cyan');
      sfx('unlock');
    } else if (e.kind === 'reject' && e.raw) {
      const now = performance.now();
      if (now - lastRawToast > 6000) {
        lastRawToast = now;
        hud.centerAlert(`<div class="ah">RAW ${fmt(e.v)} REFUSED</div><div>The CPU only takes numbers <b>made by a tool</b>.<br>Run it through a tool on the toolbar first.</div>`, 'bad', 4000, true);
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
          ? `<div class="ah">−${cap} IS THE LOWEST, NUMBERS STOP THERE</div><div>${text.slice(6)}. Below −${cap}, a result just stays at −${cap}.</div>`
          : `<div class="ah">${cap} IS THE MAX, NUMBERS STOP THERE</div><div>${text.slice(6)}. Anything bigger than ${cap} just stays at ${cap}.</div>`, 'warn', 5500);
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
  if (paused && !hud.modalOpen) return ['SYSTEM PAUSED. PRESS SPACE TO RESUME.', 'warn'];
  const rj = world.lastReject;
  if (rj && world.tick - rj.tick < TICK_HZ * 2) {
    const hp = world.hubPin(rj.x, rj.y, rj.side);
    if (hp?.kind === 'goal') {
      const st = world.levelState(hp.index);
      if (st === 'locked') return [`CPU REFUSED ${fmt(rj.v)}. PIN L${hp.index + 1} IS LOCKED UNTIL EARLIER STREAMS ARE LIVE.`, 'warn'];
      if (rj.v === world.goals[hp.index]) return [`CPU REFUSED RAW ${fmt(rj.v)}. IT ONLY TAKES NUMBERS MADE BY A TOOL.`, 'warn'];
      return [`CPU REFUSED ${fmt(rj.v)}. PIN L${hp.index + 1} EXPECTS ${fmt(world.goals[hp.index])}. USE A ROUTER TO SEND SPARES ELSEWHERE.`, 'warn'];
    }
    if (hp?.kind === 'corner') {
      const tr = UPGRADES.tracks[hp.track];
      const g = world.upgradeGoal(hp.track);
      if (!world.cornersOn) return ['CORNERS ARE OFF UNTIL THE CPU IS SWITCHED ON (LEVEL 1).', 'warn'];
      if (!g) return [`${tr.name} CORNER IS DONE. EVERYTHING THERE IS UNLOCKED.`, 'warn'];
      return [`${tr.name} CORNER REFUSED ${fmt(rj.v)}. WANTS TOOL-MADE ${tierLabel(g)}.`, 'warn'];
    }
    return [`CPU REFUSED ${fmt(rj.v)}.`, 'warn'];
  }
  if (input.deleteMode) return ['DELETE ARMED. CLICK OR DRAG TO REMOVE. ESC TO DISARM.', 'bad'];
  if (input.selected && !input.tool && world.buildings.has(input.selected)) {
    const st = input.selected.type;
    if (st === 'wormin' || st === 'wormout') return ['SELECTED: WORMHOLE · RIGHT-CLICK DELETES BOTH ENDS · ESC DESELECT', 'ok'];
    const id = TOOL_ORDER.find((k) => TOOL_INFO[k].type === st);
    if (id) return [`SELECTED: ${TOOL_INFO[id].label} · R ROTATE · RIGHT-CLICK DELETE · ESC DESELECT`, 'ok'];
  }
  if (input.tool) {
    const t = TOOL_INFO[input.tool];
    if (input.tool === 'wormhole') {
      const wp = input.wormPending;
      if (wp) return [input.wormReach.length ? 'WORMHOLE: CLICK A LIT SQUARE (1–4 AHEAD) FOR THE EXIT · ESC OR RIGHT-CLICK CANCELS' : 'WORMHOLE: NO FREE SQUARE AHEAD FOR THE EXIT · ESC CANCELS', 'ok'];
      return [`WORMHOLE ARMED. CLICK THE ENTRANCE, THEN THE EXIT 1–4 SQUARES AHEAD · R TURNS IT · FACING ${['UP', 'RIGHT', 'DOWN', 'LEFT'][input.rot]}`, ''];
    }
    if (input.tool === 'belt') return [`TRACE ARMED. DRAG TO DRAW · R ROTATE · RIGHT-CLICK DELETE · ESC DROP`, ''];
    const tmode = HAS_MODE.has(TOOL_INFO[input.tool].type) ? ` · T: ${modeName(input.tool, input.placeMode[input.tool] ?? 0)}` : '';
    return [`${t.label} ARMED. CLICK TO PLACE · R ROTATE${tmode} · FACING ${['UP', 'RIGHT', 'DOWN', 'LEFT'][input.rot]}`, ''];
  }
  const hv = input.hover ? world.get(input.hover[0], input.hover[1]) : undefined;
  if (hv) {
    if (hv.type === 'hub') {
      const hp = world.hubPin(input.hover![0], input.hover![1], 0) ?? world.hubPin(input.hover![0], input.hover![1], 2);
      if (hp?.kind === 'corner') {
        const g = world.upgradeGoal(hp.track);
        return [g ? `${UPGRADES.tracks[hp.track].name} CORNER: ${world.upCount[hp.track]}/${g.count} × TOOL-MADE ${tierLabel(g)} → ${g.reward.toUpperCase()}` : world.cornersOn ? 'CORNER DONE.' : 'CORNERS WAKE WHEN THE CPU IS SWITCHED ON.', ''];
      }
      return ['CPU: GOAL PINS ON EACH EDGE (ONE PER LEVEL, LABELED L#). CYAN CORNERS UNLOCK TOOLS. TOOL-MADE NUMBERS ONLY.', ''];
    }
    if (hv.type === 'well' && world.glitchHidden(hv)) return ['GLITCH ?: HIDDEN UNTIL THE CPU IS ON.', ''];
    if (hv.type === 'well') {
      const conn = ([0, 1, 2, 3] as const).filter((d) => world.wellSideConnected(hv, d)).length;
      return [`GLITCH ${hv.value}: RAW, UNSTABLE STREAM · ${hv.outs.length}/${world.wellOutputs} SIDES${conn > hv.outs.length ? ` · RED X = THIS STAGE ALLOWS ${world.wellOutputs}` : ''}`, ''];
    }
    if (hv.type === 'wormin' || hv.type === 'wormout') {
      const linked = hv.type === 'wormin' ? world.wormExitOf(hv) : world.wormEntranceOf(hv);
      return [`WORMHOLE ${hv.type === 'wormin' ? 'ENTRANCE' : 'EXIT'}${linked ? '' : ' (NOT LINKED)'} · CARRIES NUMBERS ${hv.type === 'wormin' ? 'TO ITS EXIT' : 'FROM ITS ENTRANCE'} · Q COPY · RIGHT-CLICK DELETES BOTH ENDS`, ''];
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
    if (hv.blocked) return [`DIVIDER: ${f(hv.a)} ÷ 0 CAN'T BE DONE, SO IT WAITS. FEED B SOMETHING OTHER THAN 0.`, 'warn'];
    return [`${TOOL_INFO[id].label}${held}${modeTxt} · R ROTATE · Q COPY · RIGHT-CLICK DELETE`, ''];
  }
  if (world.allDone) return [world.mode === 'sandbox' ? 'SANDBOX CLEARED. FLOOR OPEN.' : 'SYSTEM ONLINE. STORY COMPLETE. FLOOR OPEN.', ''];
  const live = world.liveNow.filter(Boolean).length;
  const cur = world.current;
  if (cur === -1) return [`ALL ${world.levelCount} STREAMS LIVE. HOLDING… ${Math.min(world.holdTicks / TICK_HZ, 99).toFixed(1)}s`, 'ok'];
  if (world.levelState(cur) === 'broken') return [`STREAM L${cur + 1} BROKEN. RECONNECT ${fmt(world.goals[cur])} TO PIN L${cur + 1}.`, 'bad'];
  if (!world.cornersOn && world.mode === 'story') return ['CPU OFFLINE. CONTINUE THE 0 STREAM (ABOVE THE CPU) INTO THE GLOWING PIN.', 'warn'];
  if (world.tick - lastDeliveryTick < TICK_HZ * 1.5) return [`SYSTEM ONLINE. ${live}/${world.levelCount} STREAMS LIVE. NEXT: ${fmt(world.goals[cur])} INTO PIN L${cur + 1}.`, ''];
  return [`SYSTEM ONLINE. AWAITING ${fmt(world.goals[cur])} ON PIN L${cur + 1}.`, ''];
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
  const hlBoard = updateHighlights();
  // ---- the drawing
  rain.update(realDt, settings);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const view: ViewState = {
    tool: input.tool, rot: input.rot, deleteMode: input.deleteMode, hover: input.hover,
    previews: settings.previews, glow: settings.glow, time: t / 1000, alpha: paused ? 0 : acc / DT, placeMode: input.placeMode,
    ui: settings.uiScale, selected: input.selected, hl: hlBoard, avoid: hud.tipRect(),
    wormPending: input.wormPending, wormReach: input.wormReach,
  };
  render(ctx, camera, world, view, dpr);
  hudAcc += realDt;
  if (hudAcc > 0.08) {
    hudAcc = 0;
    const [status, cls] = statusLine();
    const where = world.mode === 'sandbox' ? 'SANDBOX' : `STAGE ${world.stage}/${LAST_STAGE}${world.allDone ? '✓' : ''}`;
    hud.update(world, {
      tool: input.tool, deleteMode: input.deleteMode, paused, status, statusClass: cls,
      meta: `${where} · SEED ${world.seed} · TOKENS ${world.tokenCount()} · ZOOM ${Math.round((camera.scale / 56) * 100)}% · ${Math.round(fps)} FPS`,
    });
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (world.tick === 0 && ![...world.buildings].some((b) => b.type !== 'well' && b.type !== 'hub')) closeUp();
// The title screen comes first. The game waits behind it (paused) until STORY MODE or SANDBOX CHALLENGE.
hud.showSplash();
migrationNotice();
if (hadOldSave) hud.toast('NEW BUILD: YOUR SAVE FROM BUILD 0.1/0.2 CAN\'T CARRY OVER TO THE NEW STAGES, SO THIS IS A FRESH GAME.', 'wrap');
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
  setPaused: (p: boolean) => { paused = p; },
  save: () => autosave(true),
  settings,
  audio,
  applySettings: () => applySettings(),
  showSplash: () => hud.showSplash(),
  get drawout() { return drawout ? { laid: drawout.laid, strokes: drawout.strokes.length, finished: drawout.finished, cells: drawout.strokes.map((st) => ({ v: st.glitch.value, gx: st.glitch.x, gy: st.glitch.y, n: st.cells.length })) } : null; },
  get camAnim() { return !!camAnim; },
  skipDrawout: () => skipDrawout(),
  startDrawout: () => startDrawout([...world.buildings].filter((b) => b.type === 'well')),
  drawOnly: (gs: Building[]) => { drawout = new DrawOut(world, gs); drawHold = 0; camAnim = null; },
  arrowSeen,
  colorFor: (v: number) => colorFor(v),
  get lastScore() { return lastScore; },
};
