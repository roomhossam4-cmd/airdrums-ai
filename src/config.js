// Palette, tunables and defaults, ported from airdrums/config.py.

export const APP_NAME = "AirDrums AI";
export const APP_VERSION = "2.0.0";

export const BG_TOP = [9, 11, 20];
export const BG_BOTTOM = [3, 4, 9];
export const NEON_CYAN = [0, 235, 255];
export const NEON_PINK = [255, 42, 148];
export const NEON_PURPLE = [168, 85, 255];
export const NEON_GREEN = [57, 255, 156];
export const NEON_ORANGE = [255, 150, 40];
export const NEON_YELLOW = [255, 224, 60];
export const NEON_BLUE = [60, 140, 255];
export const TEXT = [232, 240, 255];
export const TEXT_DIM = [140, 156, 184];
export const WHITE = [255, 255, 255];

// ---- hit detection defaults ---------------------------------------------
export const DEFAULT_COOLDOWN = 0.11;
export const REARM_SPEED = 0.35;
export const V_MAX = 5.0;
export const MIN_INTENSITY = 0.12;
export const ACTIVATION_MARGIN = 0.018;
export const MIN_VEL_SLOW = 2.2;
export const MIN_VEL_FAST = 0.55;

export const DEFAULT_SETTINGS = {
  volume: 0.8,
  sensitivity: 0.5,
  showLandmarks: true,
  mirrored: true,
  yTop: 0.05,
  yBottom: 0.95,
  cooldown: DEFAULT_COOLDOWN,
  bpm: 90,
};

export const STORAGE_KEY = "airdrums.settings.v2";

export function minVelocity(sensitivity) {
  const s = Math.min(1, Math.max(0, Number(sensitivity)));
  return MIN_VEL_SLOW - (MIN_VEL_SLOW - MIN_VEL_FAST) * s;
}

export function clampSettings(s) {
  s.volume = Math.min(1, Math.max(0, Number(s.volume)));
  s.sensitivity = Math.min(1, Math.max(0, Number(s.sensitivity)));
  s.cooldown = Math.min(0.4, Math.max(0.03, Number(s.cooldown)));
  s.yTop = Math.min(0.6, Math.max(0, Number(s.yTop)));
  s.yBottom = Math.max(s.yTop + 0.1, Math.min(1.4, Number(s.yBottom)));
  s.bpm = Math.min(200, Math.max(40, Math.round(Number(s.bpm))));
  s.showLandmarks = !!s.showLandmarks;
  s.mirrored = !!s.mirrored;
  return s;
}

export function loadSettings() {
  const out = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (saved && saved[key] !== undefined) out[key] = saved[key];
      }
    }
  } catch (err) {
    // storage can be blocked (private mode, sandbox); defaults still work
  }
  return clampSettings(out);
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    /* ignore */
  }
}
