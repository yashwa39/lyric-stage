import React, { useEffect, useRef, useState } from 'react';
import { Camera, Monitor, SlidersHorizontal } from 'lucide-react';
import { formatDurationCompact } from '../lib/idleDetector';
import { STATIC_THEMES } from '../lib/themes';
import type { AuthStatus, ScreenSaverSettings } from '../lib/types';
import { ScallopEdge, SparkBurst } from './StageOrnaments';

interface LandingViewProps {
  auth: AuthStatus | null;
  settings: ScreenSaverSettings;
  secondsRemaining: number;
  testCountdown: number | null;
  onEnterDemo: () => void;
  onEnterStage: () => void;
  onAuthUpdated: () => void;
  onOpenSettings: (tab: 'screensaver' | 'macos') => void;
  onOpenDoomScanner: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  auth,
  settings,
  secondsRemaining,
  testCountdown,
  onEnterDemo,
  onEnterStage,
  onAuthUpdated,
  onOpenSettings,
  onOpenDoomScanner,
}) => {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const theme =
    settings.preferredTheme === 'album'
      ? STATIC_THEMES['maroon-pink']
      : STATIC_THEMES[settings.preferredTheme];

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        onAuthUpdated();
        onEnterStage();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(event.data.error || 'Spotify authorization failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onAuthUpdated, onEnterStage]);

  const handleConnectSpotify = async () => {
    setError(null);
    setConnecting(true);
    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
        callbackUrl?: string;
      };

      if (!resp.ok || !data.url) {
        setConnecting(false);
        setError(
          data.error ||
            'Spotify credentials are not configured yet. Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets.',
        );
        return;
      }

      const popup = window.open(data.url, 'spotify_oauth_popup', 'width=560,height=720');
      if (!popup) {
        setConnecting(false);
        setError('Please allow popups for this site to connect Spotify.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        try {
          const statusRes = await fetch('/api/auth/me', { credentials: 'include' });
          if (statusRes.ok) {
            const status = (await statusRes.json()) as AuthStatus;
            if (status.connected) {
              onAuthUpdated();
              onEnterStage();
            }
          }
        } catch {
          // Ignore transient status check errors on manual close
        }
      }, 500);
    } catch {
      setConnecting(false);
      setError('Unable to start Spotify sign-in.');
    }
  };

  return (
    <main
      className="relative w-full h-full flex flex-col justify-between overflow-hidden select-none"
      style={{ backgroundColor: theme.bg, color: theme.fg }}
    >
      {/* Top quiet header — minimal three-zone editorial line */}
      <header className="relative z-10 flex items-center justify-between gap-8 px-6 md:px-12 pt-6 md:pt-8">
        <span className="font-display text-lg md:text-xl font-semibold tracking-tight whitespace-nowrap shrink-0">
          Lyric Stage
        </span>

        <div className="flex items-center gap-6 text-sm">
          <button
            type="button"
            onClick={onOpenDoomScanner}
            className="flex items-center gap-2 hover:opacity-70 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            <Camera className="w-4 h-4" />
            <span>Scan</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenSettings('screensaver')}
            className="flex items-center gap-2 hover:opacity-70 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Screen Saver</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenSettings('macos')}
            className="flex items-center gap-2 hover:opacity-70 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            <Monitor className="w-4 h-4" />
            <span>Mac &amp; Windows</span>
          </button>
        </div>
      </header>

      {/* Center focal anchor */}
      <section className="relative z-10 flex flex-col items-center justify-center px-6 text-center flex-1">
        <SparkBurst
          color={theme.fg}
          className="w-12 h-12 md:w-16 md:h-16 mb-8 opacity-80"
        />

        <h1
          className="font-display uppercase font-bold tracking-[-0.03em] leading-[0.9]"
          style={{ fontSize: 'clamp(3.6rem, 11vw, 10.5rem)' }}
        >
          Lyric Stage
        </h1>

        <p className="font-editorial italic text-xl md:text-3xl mt-4 md:mt-6 max-w-2xl opacity-90">
          Full-screen kinetic typography for what is playing on Spotify — and a native screen saver when your Mac goes quiet.
        </p>

        {/* Primary actions */}
        <div className="flex flex-wrap items-center justify-center gap-4 mt-10 md:mt-12">
          {auth?.connected && !auth.reconnectRequired ? (
            <button
              type="button"
              onClick={onEnterStage}
              className="px-8 py-3.5 text-sm font-semibold tracking-tight cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              style={{ backgroundColor: theme.fg, color: theme.bg }}
            >
              Open Stage
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConnectSpotify}
              disabled={connecting}
              className="px-8 py-3.5 text-sm font-semibold tracking-tight cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0"
              style={{ backgroundColor: theme.fg, color: theme.bg }}
            >
              {connecting
                ? 'Connecting…'
                : auth?.reconnectRequired
                  ? 'Reconnect Spotify'
                  : 'Connect Spotify'}
            </button>
          )}

          <button
            type="button"
            onClick={onEnterDemo}
            className="px-8 py-3.5 text-sm font-semibold tracking-tight border cursor-pointer transition-opacity hover:opacity-80 whitespace-nowrap shrink-0"
            style={{ borderColor: theme.fg, color: theme.fg }}
          >
            Try demo
          </button>
        </div>

        {/* Clean inline feedback */}
        {error && (
          <div className="mt-6 max-w-xl text-sm leading-relaxed border px-4 py-3" style={{ borderColor: `${theme.fg}55` }} role="alert">
            <p>{error}</p>
            {auth?.callbackUrl && (
              <p className="mt-2 text-xs opacity-75 font-mono break-all">
                Redirect URI: {auth.callbackUrl}
              </p>
            )}
          </div>
        )}

        {/* Quiet unboxed status line */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs opacity-75 tabular-nums">
          <span>
            {testCountdown !== null
              ? `Preview launching in ${testCountdown}s`
              : settings.idleDurationSec > 0
                ? `Idle trigger · ${formatDurationCompact(settings.idleDurationSec)} (${Math.max(0, Math.ceil(secondsRemaining))}s left)`
                : 'Idle trigger · Off'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {settings.exitOnMouseMove ? 'Mouse & key exit' : settings.exitOnKeypress ? 'Key exit' : 'Esc to exit'}
          </span>
          {auth?.connected && auth.user && (
            <>
              <span aria-hidden="true">·</span>
              <span>Signed in as {auth.user.displayName}</span>
            </>
          )}
        </div>
      </section>

      {/* Bottom flat scalloped band */}
      <div className="relative z-0 w-full leading-none">
        <ScallopEdge color={theme.fg} position="bottom" />
        <div
          className="flex flex-wrap items-center justify-between gap-4 px-6 md:px-12 py-3 text-xs font-medium"
          style={{ backgroundColor: theme.fg, color: theme.bg }}
        >
          <span>F full screen · T theme · [ ] offset · S settings · H help</span>
          <button
            type="button"
            onClick={() => onOpenSettings('macos')}
            className="underline underline-offset-4 cursor-pointer hover:opacity-80 whitespace-nowrap shrink-0"
          >
            Download Mac &amp; Windows App Kit
          </button>
        </div>
      </div>
    </main>
  );
};
