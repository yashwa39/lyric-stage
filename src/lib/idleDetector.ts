import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SCREENSAVER_SETTINGS,
  MOUSE_THRESHOLDS,
  type ScreenSaverSettings,
} from './types';

const STORAGE_KEY = 'lyricstage_screensaver_settings_v1';

export function loadScreenSaverSettings(): ScreenSaverSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SCREENSAVER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ScreenSaverSettings>;
    const normalizedTheme =
      parsed.preferredTheme &&
      ['maroon-pink', 'ink-cream', 'navy-sky', 'album'].includes(parsed.preferredTheme)
        ? parsed.preferredTheme
        : DEFAULT_SCREENSAVER_SETTINGS.preferredTheme;
    return {
      ...DEFAULT_SCREENSAVER_SETTINGS,
      ...parsed,
      preferredTheme: normalizedTheme,
      idleDurationSec:
        typeof parsed.idleDurationSec === 'number' && Number.isFinite(parsed.idleDurationSec)
          ? Math.max(0, Math.min(86400, Math.round(parsed.idleDurationSec)))
          : DEFAULT_SCREENSAVER_SETTINGS.idleDurationSec,
      gracePeriodMs:
        typeof parsed.gracePeriodMs === 'number' && Number.isFinite(parsed.gracePeriodMs)
          ? Math.max(0, Math.min(10000, Math.round(parsed.gracePeriodMs)))
          : DEFAULT_SCREENSAVER_SETTINGS.gracePeriodMs,
    };
  } catch {
    return { ...DEFAULT_SCREENSAVER_SETTINGS };
  }
}

export function saveScreenSaverSettings(settings: ScreenSaverSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private mode issues
  }
}

export function formatDurationCompact(totalSec: number): string {
  if (totalSec <= 0) return 'Off';
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}h ${m}m${s > 0 ? ` ${s}s` : ''}`;
  }
  if (m > 0) {
    return `${m}m${s > 0 ? ` ${s}s` : ''}`;
  }
  return `${s}s`;
}

export function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface UseIdleMonitorOptions {
  settings: ScreenSaverSettings;
  isSaverActive: boolean;
  suspended: boolean; // pause countdown when settings modal open or waiting for music
  onIdleTrigger: () => void;
  onExitTrigger: (reason: 'mouse' | 'key' | 'click') => void;
}

export function useIdleMonitor({
  settings,
  isSaverActive,
  suspended,
  onIdleTrigger,
  onExitTrigger,
}: UseIdleMonitorOptions) {
  const lastActivityRef = useRef<number>(Date.now());
  const saverEnteredAtRef = useRef<number>(0);
  const anchorMouseRef = useRef<{ x: number; y: number } | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(settings.idleDurationSec);
  const [testCountdown, setTestCountdown] = useState<number | null>(null);
  const testTimerRef = useRef<number | null>(null);

  const onIdleRef = useRef(onIdleTrigger);
  const onExitRef = useRef(onExitTrigger);
  onIdleRef.current = onIdleTrigger;
  onExitRef.current = onExitTrigger;

  const resetIdle = useCallback(() => {
    lastActivityRef.current = Date.now();
    if (settings.idleDurationSec > 0) {
      setSecondsRemaining(settings.idleDurationSec);
    }
  }, [settings.idleDurationSec]);

  const cancelTestCountdown = useCallback(() => {
    if (testTimerRef.current !== null) {
      window.clearInterval(testTimerRef.current);
      testTimerRef.current = null;
    }
    setTestCountdown(null);
  }, []);

  const startTestCountdown = useCallback(
    (seconds = 5) => {
      cancelTestCountdown();
      setTestCountdown(seconds);
      let left = seconds;
      testTimerRef.current = window.setInterval(() => {
        left -= 1;
        if (left <= 0) {
          cancelTestCountdown();
          onIdleRef.current();
        } else {
          setTestCountdown(left);
        }
      }, 1000);
    },
    [cancelTestCountdown],
  );

  // Track when screen saver becomes active so grace period and mouse anchor reset cleanly
  useEffect(() => {
    if (isSaverActive) {
      saverEnteredAtRef.current = Date.now();
      anchorMouseRef.current = null;
      cancelTestCountdown();
    } else {
      lastActivityRef.current = Date.now();
      setSecondsRemaining(settings.idleDurationSec);
    }
  }, [isSaverActive, settings.idleDurationSec, cancelTestCountdown]);

  // Listen for user activity when NOT in saver mode, or exit triggers when IN saver mode
  useEffect(() => {
    const thresholdPx = MOUSE_THRESHOLDS[settings.mouseSensitivity].px;

    const handleActivity = (event: Event) => {
      if (!isSaverActive) {
        lastActivityRef.current = Date.now();
        return;
      }

      // Respect launch grace period so trailing motion doesn't immediately dismiss
      if (Date.now() - saverEnteredAtRef.current < settings.gracePeriodMs) {
        if (event instanceof MouseEvent) {
          anchorMouseRef.current = { x: event.clientX, y: event.clientY };
        }
        return;
      }

      if (event.type === 'mousemove' && event instanceof MouseEvent) {
        if (!settings.exitOnMouseMove) return;
        if (!anchorMouseRef.current) {
          anchorMouseRef.current = { x: event.clientX, y: event.clientY };
          return;
        }
        const dx = event.clientX - anchorMouseRef.current.x;
        const dy = event.clientY - anchorMouseRef.current.y;
        if (Math.hypot(dx, dy) >= thresholdPx) {
          onExitRef.current('mouse');
        }
      } else if (event.type === 'keydown' && event instanceof KeyboardEvent) {
        // Always let Esc exit even if exitOnKeypress is toggled off
        if (event.key === 'Escape') {
          onExitRef.current('key');
          return;
        }
        // Ignore visualizer hotkeys so users can tweak theme/offset/help/fullscreen
        const lower = event.key.toLowerCase();
        if (['t', 'h', 'f', 's', '[', ']', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(lower)) {
          return;
        }
        if (settings.exitOnKeypress && !event.metaKey && !event.ctrlKey && !event.altKey) {
          onExitRef.current('key');
        }
      } else if ((event.type === 'mousedown' || event.type === 'touchstart') && settings.exitOnClick) {
        // Ignore clicks on explicit controls inside the stage corner/bar
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-stage-control="true"]')) return;
        onExitRef.current('click');
      }
    };

    window.addEventListener('mousemove', handleActivity, { passive: true });
    window.addEventListener('mousedown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity);
    window.addEventListener('wheel', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });

    return () => {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('mousedown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('wheel', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
    };
  }, [isSaverActive, settings]);

  // Countdown tick loop (updates once per second, low CPU)
  useEffect(() => {
    if (isSaverActive || suspended || settings.idleDurationSec <= 0) {
      lastActivityRef.current = Date.now();
      setSecondsRemaining(settings.idleDurationSec);
      return;
    }

    const interval = window.setInterval(() => {
      const elapsedSec = (Date.now() - lastActivityRef.current) / 1000;
      const rem = Math.max(0, settings.idleDurationSec - elapsedSec);
      setSecondsRemaining(rem);
      if (rem <= 0) {
        lastActivityRef.current = Date.now();
        onIdleRef.current();
      }
    }, 500);

    return () => window.clearInterval(interval);
  }, [isSaverActive, suspended, settings.idleDurationSec]);

  useEffect(() => {
    return () => cancelTestCountdown();
  }, [cancelTestCountdown]);

  return {
    secondsRemaining,
    testCountdown,
    startTestCountdown,
    cancelTestCountdown,
    resetIdle,
  };
}
