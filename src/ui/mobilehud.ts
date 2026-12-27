/**
 * v1.2.1: the phone layout (pure helpers, unit-tested in tests/v121.test.ts).
 *
 *  isCompact      touch + a small screen (a phone either way up): the 6 top buttons fold into one ☰ menu and the
 *                 STAGE / CORNERS panels into one slim goal bar. Tablets and desktops keep the full layout.
 *  goalBarInfo    what the slim goal bar says: "STAGE 1/3 · 0/4 ●○○○ · L1: 0 → TOP PIN".
 *  touchMinScale  how far a pinch may zoom out on touch: far enough to see the whole board.
 *  fullscreen     feature-detect the Fullscreen API (incl. the webkit prefix); iPhone Safari has none for pages,
 *                 so there the ☰ menu's FULL SCREEN shows the "Add to Home Screen" tip instead.
 */
import { FLOOR_HALF, MIN_SCALE } from '../game/camera';
import type { GameMode } from '../game/types';
import { fmtClock } from '../game/survival';

/** Phones: a touch screen whose short side is under this many CSS px. */
export const COMPACT_MAX = 600;
export function isCompact(touch: boolean, vw: number, vh: number): boolean {
  return touch && Math.min(vw, vh) < COMPACT_MAX;
}

/** The bits of World the goal bar reads (kept narrow so tests can pass a plain object). */
export interface GoalWorld {
  mode: GameMode;
  stage: number;
  allDone: boolean;
  goals: number[];
  liveNow: boolean[];
  pins: { side: number }[];
  current: number;
  survival?: { wave: number; points: number; clockSec: number; endless: boolean } | null;
  levelState(i: number): 'live' | 'build' | 'broken' | 'locked';
}
export interface GoalBarInfo { label: string; live: number; n: number; states: ('live' | 'build' | 'broken' | 'locked')[]; target: string; clock?: string; clockWarn?: boolean; pts?: number }

const SIDES = ['TOP', 'RIGHT', 'BOTTOM', 'LEFT'];
const num = (v: number) => (v < 0 ? `−${-v}` : String(v));

export function goalBarInfo(w: GoalWorld, lastStage: number, holdSeconds: number): GoalBarInfo {
  const n = w.goals.length;
  const states = w.goals.map((_, i) => w.levelState(i));
  const live = w.liveNow.filter(Boolean).length;
  const label = w.mode === 'survival' ? `WAVE ${w.survival?.wave ?? w.stage}` : w.mode === 'sandbox' ? 'SANDBOX' : `STAGE ${w.stage}/${lastStage}`;
  let target: string;
  const cur = w.current;
  if (w.allDone) target = w.mode === 'sandbox' ? 'SANDBOX CLEARED' : 'STORY COMPLETE';
  else if (cur === -1) target = `ALL LIVE · HOLD ${holdSeconds}s`;
  else if (states[cur] === 'broken') target = `L${cur + 1} BROKEN · RECONNECT ${num(w.goals[cur])}`;
  else target = `L${cur + 1}: ${num(w.goals[cur])} → ${SIDES[w.pins[cur]?.side ?? 0]} PIN`;
  const info: GoalBarInfo = { label, live, n, states, target };
  if (w.mode === 'survival' && w.survival) {
    info.clock = fmtClock(w.survival.clockSec);
    info.clockWarn = w.survival.clockSec < 20;
    info.pts = w.survival.points;
  }
  return info;
}

/**
 * The smallest zoom (px per tile) a pinch may reach on touch: the whole 2·FLOOR_HALF board fits the screen's short
 * side (minus a small margin). Never larger than the desktop limit, never below 2 px per tile.
 */
export function touchMinScale(vw: number, vh: number): number {
  const fit = (Math.min(vw, vh) - 8) / (2 * FLOOR_HALF);
  return Math.max(2, Math.min(MIN_SCALE, fit));
}

// ---------------------------------------------------------------- fullscreen
/* eslint-disable @typescript-eslint/no-explicit-any */
export type FsSupport = 'standard' | 'webkit' | 'none';
/** Which Fullscreen API this page can use on `el` ('none' on iPhone Safari, where only videos go full screen). */
export function fullscreenSupport(doc: any, el: any): FsSupport {
  if (doc?.fullscreenEnabled && typeof el?.requestFullscreen === 'function') return 'standard';
  if ((doc?.webkitFullscreenEnabled || doc?.webkitFullScreenEnabled) && (typeof el?.webkitRequestFullscreen === 'function' || typeof el?.webkitRequestFullScreen === 'function')) return 'webkit';
  return 'none';
}
export function isFullscreen(doc: any): boolean {
  return !!(doc?.fullscreenElement || doc?.webkitFullscreenElement || doc?.webkitCurrentFullScreenElement);
}
/** Opened from the Home Screen (a standalone web app): already without browser bars. */
export function isStandalone(win: any): boolean {
  return !!(win?.navigator?.standalone || win?.matchMedia?.('(display-mode: standalone)')?.matches || win?.matchMedia?.('(display-mode: fullscreen)')?.matches);
}
/** Toggle full screen. Returns what happened: 'on', 'off', or 'unsupported' (show the Home Screen tip). */
export async function toggleFullscreen(doc: any, el: any): Promise<'on' | 'off' | 'unsupported'> {
  const sup = fullscreenSupport(doc, el);
  if (sup === 'none') return 'unsupported';
  try {
    if (isFullscreen(doc)) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else (doc.webkitExitFullscreen ?? doc.webkitCancelFullScreen)?.call(doc);
      return 'off';
    }
    if (sup === 'standard') await el.requestFullscreen({ navigationUI: 'hide' });
    else (el.webkitRequestFullscreen ?? el.webkitRequestFullScreen).call(el);
    return 'on';
  } catch {
    return 'unsupported';
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
export const HOME_SCREEN_TIP = 'To play without the browser bars: tap <b>Share</b> (the square with the arrow), then <b>Add to Home Screen</b>, and open Numberz from your Home Screen.';
