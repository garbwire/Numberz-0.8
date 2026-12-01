/**
 * Player settings ("MATRIX SETTINGS"), kept in localStorage separately from the game save,
 * so resetting the save does not reset your display choices.
 *
 *  rain        'off' | 'dim' | 'on'  - falling-digit rain behind the floor (default: dim = very faint)
 *  rainSpeed   0.25 .. 2             - how fast the digits fall
 *  rainDensity 0.1 .. 1              - how many columns are falling
 *  previews    on/off                - "a + b = r" labels over machines
 *  glow        on/off                - neon glow (turn off on slow computers)
 *  uiScale     1 / 1.25 / 1.5        - text and UI size: Small / Normal (default) / Large (v0.5; in 0.4 these were
 *                                      called Normal / Large / X-Large, so a saved value keeps its size)
 *  goalsCollapsed on/off             - stage goals panel folded to a thin bar (v0.5, G; v0.7: folded on every new game)
 *  cornersCollapsed on/off           - corner tool-unlock panel folded (v0.7: its own ▾ button)
 *  musicVol    0..1, sfxVol 0..1, muted - sound (v0.4; M toggles mute)
 *
 * There is deliberately NO color setting: in Numberz, color means size.
 */
export interface Settings {
  rain: 'off' | 'dim' | 'on';
  rainSpeed: number;
  rainDensity: number;
  previews: boolean;
  glow: boolean;
  seenHelp: boolean;
  seenTipL1: boolean; // first-time tip at Stage 1 Level 1
  seenTipL2: boolean; // first-time tip at Stage 1 Level 2 (the corners)
  uiScale: number;
  musicVol: number;
  sfxVol: number;
  muted: boolean;
  seenClamp: boolean; // one-time "99 is the max" notice
  seenNav: boolean;   // the "WASD to move, wheel to zoom" note was dismissed
  goalsCollapsed: boolean; // stage goals panel folded to a thin bar (G)
  cornersCollapsed: boolean; // corner tool-unlock panel folded (its own ▾)
}

export const SETTINGS_KEY = 'numberz.settings.v1';
export const DEFAULT_SETTINGS: Settings = { rain: 'dim', rainSpeed: 0.6, rainDensity: 0.45, previews: true, glow: true, seenHelp: false, seenTipL1: false, seenTipL2: false,
  uiScale: 1.25, musicVol: 0.45, sfxVol: 0.7, muted: false, seenClamp: false, seenNav: false, goalsCollapsed: true, cornersCollapsed: false };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const o = JSON.parse(raw);
    const s = { ...DEFAULT_SETTINGS, ...o } as Settings;
    if (o && typeof o === 'object' && o.uiScale === undefined) s.uiScale = 1; // settings from before 0.4 had the old Normal size = 0.5 SMALL
    if (!['off', 'dim', 'on'].includes(s.rain)) s.rain = DEFAULT_SETTINGS.rain;
    s.rainSpeed = clampNum(s.rainSpeed, 0.25, 2, DEFAULT_SETTINGS.rainSpeed);
    s.rainDensity = clampNum(s.rainDensity, 0.1, 1, DEFAULT_SETTINGS.rainDensity);
    // 0.4 called these Normal / Large / X-Large; 0.5 calls the same sizes Small / Normal / Large, so the value stays
    if (![1, 1.25, 1.5].includes(s.uiScale)) s.uiScale = DEFAULT_SETTINGS.uiScale;
    s.goalsCollapsed = s.goalsCollapsed === true;
    s.cornersCollapsed = s.cornersCollapsed === true;
    s.musicVol = clampNum(s.musicVol, 0, 1, DEFAULT_SETTINGS.musicVol);
    s.sfxVol = clampNum(s.sfxVol, 0, 1, DEFAULT_SETTINGS.sfxVol);
    s.muted = s.muted === true;
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* storage full or blocked: ignore */ }
}
function clampNum(v: unknown, lo: number, hi: number, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
}
