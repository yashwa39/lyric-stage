import { useCallback, useEffect, useState } from 'react';
import { LandingView } from './components/LandingView';
import { LyricStage } from './components/LyricStage';
import { SettingsModal } from './components/SettingsModal';
import {
  loadScreenSaverSettings,
  saveScreenSaverSettings,
  useIdleMonitor,
} from './lib/idleDetector';
import type { AuthStatus, ScreenSaverSettings, ThemeId } from './lib/types';

type ViewState =
  | { screen: 'landing' }
  | { screen: 'stage'; mode: 'demo' | 'spotify'; viaIdle: boolean };

function initialViewFromLocation(): ViewState {
  if (typeof window === 'undefined') return { screen: 'landing' };
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;
  if (params.get('saver') === '1' || path === '/stage') {
    const mode = params.get('demo') === '1' ? 'demo' : 'spotify';
    return { screen: 'stage', mode, viaIdle: params.get('saver') === '1' };
  }
  return { screen: 'landing' };
}

export default function App() {
  const [settings, setSettings] = useState<ScreenSaverSettings>(() => loadScreenSaverSettings());
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [view, setView] = useState<ViewState>(() => initialViewFromLocation());
  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    tab: 'screensaver' | 'macos';
  }>({ open: false, tab: 'screensaver' });
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/me', { credentials: 'include' });
      if (resp.ok) {
        const data = (await resp.json()) as AuthStatus;
        setAuth(data);
        // If user landed directly on /stage without being connected, fall back gracefully to demo or landing
        if (window.location.pathname === '/stage' && !data.connected) {
          setView((prev) => (prev.screen === 'stage' && prev.viaIdle ? { screen: 'stage', mode: 'demo', viaIdle: true } : prev));
        }
      }
    } catch {
      // Non-fatal offline check
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  // Honor theme URL parameter when launched from macOS wrapper
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramTheme = params.get('theme') as ThemeId | null;
    if (paramTheme && ['maroon-pink', 'ink-cream', 'navy-sky', 'album'].includes(paramTheme)) {
      setSettings((prev) => ({ ...prev, preferredTheme: paramTheme }));
    }
  }, []);

  const handleUpdateSettings = useCallback((next: ScreenSaverSettings) => {
    setSettings(next);
    saveScreenSaverSettings(next);
  }, []);

  const handleUpdateTheme = useCallback((theme: ThemeId) => {
    setSettings((prev) => {
      const next = { ...prev, preferredTheme: theme };
      saveScreenSaverSettings(next);
      return next;
    });
  }, []);

  const navigateLanding = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    setView({ screen: 'landing' });
  }, []);

  const enterStage = useCallback((mode: 'demo' | 'spotify', viaIdle = false) => {
    if (window.location.pathname !== '/stage') {
      window.history.replaceState({}, '', '/stage');
    }
    setView({ screen: 'stage', mode, viaIdle });
  }, []);

  // Poll Spotify play state silently on landing if "onlyWhenPlaying" is active
  useEffect(() => {
    if (view.screen !== 'landing' || !auth?.connected || !settings.onlyWhenPlaying) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      try {
        const resp = await fetch('/api/playback', { credentials: 'include' });
        if (resp.ok && active) {
          const data = (await resp.json()) as { isPlaying?: boolean };
          setIsMusicPlaying(Boolean(data.isPlaying));
        }
      } catch {
        // Ignore transient errors
      }
    };
    check();
    const timer = window.setInterval(check, 6000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [view.screen, auth?.connected, settings.onlyWhenPlaying]);

  const handleIdleTrigger = useCallback(() => {
    const targetMode: 'spotify' | 'demo' =
      auth?.connected && !auth.reconnectRequired ? 'spotify' : 'demo';
    enterStage(targetMode, true);
  }, [auth, enterStage]);

  const handleExitFromIdle = useCallback(() => {
    // Notify Electron preload bridge if running inside the Mac wrapper
    const macBridge = (window as unknown as { lyricStageMac?: { exit?: () => void } }).lyricStageMac;
    if (macBridge?.exit) {
      macBridge.exit();
    }
    navigateLanding();
  }, [navigateLanding]);

  const idleSuspended =
    settingsModal.open ||
    (settings.onlyWhenPlaying &&
      Boolean(auth?.connected) &&
      !isMusicPlaying &&
      view.screen === 'landing');

  const { secondsRemaining, testCountdown, startTestCountdown, cancelTestCountdown } =
    useIdleMonitor({
      settings,
      isSaverActive: view.screen === 'stage' && view.viaIdle,
      suspended: idleSuspended,
      onIdleTrigger: handleIdleTrigger,
      onExitTrigger: handleExitFromIdle,
    });

  const callbackUrl =
    auth?.callbackUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '');

  return (
    <div className="w-full h-full">
      {view.screen === 'landing' ? (
        <LandingView
          auth={auth}
          settings={settings}
          secondsRemaining={secondsRemaining}
          testCountdown={testCountdown}
          onEnterDemo={() => enterStage('demo', false)}
          onEnterStage={() => enterStage('spotify', false)}
          onAuthUpdated={fetchAuthStatus}
          onOpenSettings={(tab) => setSettingsModal({ open: true, tab })}
        />
      ) : (
        <LyricStage
          mode={view.mode}
          enteredViaIdle={view.viaIdle}
          auth={auth}
          settings={settings}
          onUpdateTheme={handleUpdateTheme}
          onOpenSettings={(tab) => setSettingsModal({ open: true, tab })}
          onExit={handleExitFromIdle}
          onPlayingStateChange={setIsMusicPlaying}
          onAuthInvalidated={fetchAuthStatus}
        />
      )}

      <SettingsModal
        open={settingsModal.open}
        initialTab={settingsModal.tab}
        settings={settings}
        secondsRemaining={secondsRemaining}
        testCountdown={testCountdown}
        callbackUrl={callbackUrl}
        onUpdateSettings={handleUpdateSettings}
        onStartTestCountdown={() => startTestCountdown(5)}
        onCancelTestCountdown={cancelTestCountdown}
        onClose={() => setSettingsModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
