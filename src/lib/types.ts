export type ThemeId = 'maroon-pink' | 'ink-cream' | 'navy-sky' | 'doom' | 'sentry' | 'album';

export interface ThemePair {
  id: ThemeId;
  label: string;
  bg: string;
  fg: string;
}

export type LayoutVariant = 1 | 2 | 3 | 4 | 5;

export interface WordTiming {
  text: string;
  clean: string;
  startMs: number;
  endMs: number;
  isKeyWord: boolean;
}

export interface ParsedLine {
  index: number;
  startMs: number;
  endMs: number;
  animEndMs: number; // capped at startMs + 6000
  text: string;
  words: WordTiming[];
  layout: LayoutVariant;
  keyWordIndex: number;
  inverted: boolean;
  ornament: 'none' | 'scallop' | 'sparks';
  gapBeforeMs: number;
  dir: 'ltr' | 'rtl';
  isComplexScript: boolean; // connected cursive, Indic, Thai, CJK — disable negative tracking & forced uppercase
  isWideScript: boolean; // CJK / Hangul / Thai — use tighter max font sizing so lines never clip
}

export type LyricStatus =
  | 'idle'
  | 'loading'
  | 'synced'
  | 'unsynced'
  | 'instrumental'
  | 'not_found'
  | 'error';

export interface PlaybackSnapshot {
  empty: boolean;
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  trackId: string;
  title: string;
  artists: string;
  album: string;
  coverUrl: string | null;
  trackUrl: string | null;
  type: 'track' | 'episode' | 'ad' | 'unknown';
  serverTimestampMs?: number;
}

export interface AuthUser {
  id: string;
  displayName: string;
  product: string | null;
  imageUrl: string | null;
}

export interface AuthStatus {
  connected: boolean;
  configured: boolean;
  appOrigin?: string;
  callbackUrl: string;
  reconnectRequired?: boolean;
  user?: AuthUser;
}

export type MouseSensitivity = 'immediate' | 'low' | 'medium';

export interface ScreenSaverSettings {
  idleDurationSec: number; // 0 disables auto idle launch; >= 10 active
  exitOnMouseMove: boolean;
  mouseSensitivity: MouseSensitivity;
  exitOnKeypress: boolean;
  exitOnClick: boolean;
  gracePeriodMs: number;
  onlyWhenPlaying: boolean;
  autoFullscreen: boolean;
  preferredTheme: ThemeId;
  launchAtLogin: boolean;
  multiDisplay: boolean;
}

export const MOUSE_THRESHOLDS: Record<MouseSensitivity, { px: number; label: string; desc: string }> = {
  immediate: { px: 4, label: 'Immediate', desc: 'Any tiny cursor nudge exits' },
  low: { px: 28, label: 'Low', desc: 'Ignores subtle desk vibrations' },
  medium: { px: 72, label: 'Medium', desc: 'Requires deliberate mouse sweep' },
};

export const DEFAULT_SCREENSAVER_SETTINGS: ScreenSaverSettings = {
  idleDurationSec: 300, // 5 minutes
  exitOnMouseMove: true,
  mouseSensitivity: 'low',
  exitOnKeypress: true,
  exitOnClick: true,
  gracePeriodMs: 2000,
  onlyWhenPlaying: true,
  autoFullscreen: true,
  preferredTheme: 'maroon-pink',
  launchAtLogin: true,
  multiDisplay: true,
};
