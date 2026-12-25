import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  HelpCircle,
  Maximize2,
  Minimize2,
  Music2,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { DEMO_TRACKS } from '../lib/demoTracks';
import { playDoomStinger, playSentryStinger, type VisualTriggerId } from '../lib/doomMatcher';
import { parseLrc, resolveTimeline } from '../lib/lrcParser';
import { extractAlbumTheme, resolveThemePair, THEME_ORDER } from '../lib/themes';
import type {
  AuthStatus,
  LyricStatus,
  ParsedLine,
  PlaybackSnapshot,
  ScreenSaverSettings,
  ThemeId,
  ThemePair,
} from '../lib/types';
import { DoomParticleEffect } from './DoomParticleEffect';
import { SentryParticleEffect } from './SentryParticleEffect';
import { FlatVinylMotif, ScallopEdge, SparkBurst } from './StageOrnaments';

interface LyricStageProps {
  mode: 'demo' | 'spotify';
  enteredViaIdle: boolean;
  auth: AuthStatus | null;
  settings: ScreenSaverSettings;
  visualTrigger?: { id: VisualTriggerId; seq: number };
  onOpenDoomScanner?: () => void;
  onUpdateTheme: (theme: ThemeId) => void;
  onOpenSettings: (tab: 'screensaver' | 'macos') => void;
  onExit: () => void;
  onPlayingStateChange: (isPlaying: boolean) => void;
  onAuthInvalidated: () => void;
}

const DEMO_OFFSET_PREFIX = 'lyricstage_demo_offset_';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

export const LyricStage: React.FC<LyricStageProps> = ({
  mode,
  enteredViaIdle,
  auth,
  settings,
  visualTrigger = { id: 'doom', seq: 0 },
  onOpenDoomScanner,
  onUpdateTheme,
  onOpenSettings,
  onExit,
  onPlayingStateChange,
  onAuthInvalidated,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();

  const [demoIndex, setDemoIndex] = useState(0);
  const [demoPlaying, setDemoPlaying] = useState(true);
  const [playback, setPlayback] = useState<PlaybackSnapshot | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reconnectNeeded, setReconnectNeeded] = useState(false);

  const [lyricStatus, setLyricStatus] = useState<LyricStatus>('loading');
  const [lines, setLines] = useState<ParsedLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [albumTheme, setAlbumTheme] = useState<ThemePair | null>(null);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [coverBroken, setCoverBroken] = useState(false);

  // Special particle effects ('doom' emerald Kirby-krackle | 'sentry' golden heavenly aura)
  // Strictly scan-triggered — never turned on by default when opening the stage normally.
  const [activeEffect, setActiveEffect] = useState<'none' | VisualTriggerId>(() =>
    visualTrigger.seq > 0 ? visualTrigger.id : 'none',
  );
  const [doomIntroVisible, setDoomIntroVisible] = useState(false);
  const [introTrigger, setIntroTrigger] = useState<VisualTriggerId>('doom');
  const [doomBurstKey, setDoomBurstKey] = useState(0);
  const [doomNotice, setDoomNotice] = useState<{ message: string; spotifyUrl: string } | null>(null);
  const handledDoomSeqRef = useRef(0);
  const doomIntroTimerRef = useRef<number | null>(null);
  const doomNoticeTimerRef = useRef<number | null>(null);
  const doomLocalDemoOverrideRef = useRef(false);
  const doomParticles = activeEffect !== 'none';

  // Visual clock state (updated smoothly via RAF)
  const [renderFrame, setRenderFrame] = useState<{
    lineIndex: number;
    activeWordIndex: number;
    activeWordProgress: number;
    inGapCountdown: boolean;
    gapRemainingMs: number;
    finished: boolean;
  }>({
    lineIndex: -1,
    activeWordIndex: -1,
    activeWordProgress: 0,
    inGapCountdown: false,
    gapRemainingMs: 0,
    finished: false,
  });

  // High-precision clock refs (never trigger extra network calls)
  const clockRef = useRef<{
    baseTrackMs: number;
    basePerfMs: number;
    isPlaying: boolean;
    driftCorrectionMs: number;
    durationMs: number;
  }>({
    baseTrackMs: 0,
    basePerfMs: performance.now(),
    isPlaying: true,
    driftCorrectionMs: 0,
    durationMs: 74_000,
  });

  const offsetRef = useRef(0);
  offsetRef.current = offsetMs;
  const linesRef = useRef<ParsedLine[]>([]);
  linesRef.current = lines;
  const lastTrackIdRef = useRef<string>('');
  const lyricReqSeqRef = useRef(0);
  const offsetSaveTimerRef = useRef<number | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const retryBackoffUntilRef = useRef<number>(0);

  // Color inversion rate limiter (<= 2 inversions per second)
  const inversionHistoryRef = useRef<number[]>([]);
  const [effectiveInverted, setEffectiveInverted] = useState(false);
  const wordRefs = useRef<Map<number, HTMLElement>>(new Map());
  const lastAnimatedKeyRef = useRef<string>('');
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const lineContainerRef = useRef<HTMLDivElement | null>(null);

  const theme = useMemo(
    () => resolveThemePair(settings.preferredTheme, albumTheme),
    [settings.preferredTheme, albumTheme],
  );

  // Determine current foreground / background respecting inversion
  const surfaceBg = effectiveInverted ? theme.fg : theme.bg;
  const surfaceFg = effectiveInverted ? theme.bg : theme.fg;

  const activeLine =
    renderFrame.lineIndex >= 0 && renderFrame.lineIndex < lines.length
      ? lines[renderFrame.lineIndex]
      : null;

  // Apply inversion safely (never more than 2 inversions per 1000ms; disabled during Doom mode)
  useEffect(() => {
    const desired = activeLine ? activeLine.inverted : false;
    if (prefersReducedMotion || doomParticles) {
      setEffectiveInverted(false);
      return;
    }
    if (desired === effectiveInverted) return;
    const now = performance.now();
    inversionHistoryRef.current = inversionHistoryRef.current.filter((t) => now - t < 1000);
    if (inversionHistoryRef.current.length < 2) {
      inversionHistoryRef.current.push(now);
      setEffectiveInverted(desired);
    }
  }, [activeLine, effectiveInverted, prefersReducedMotion, doomParticles]);

  // Pulse particles when the active lyric line advances inside a scan-triggered mode
  useEffect(() => {
    if (doomParticles && activeLine) {
      setDoomBurstKey((k) => k + 1);
    }
  }, [doomParticles, activeLine?.index]);

  // Animate active word entry via GSAP (transform + opacity only, 120ms, 0.92 -> 1)
  useEffect(() => {
    if (!activeLine) {
      lastAnimatedKeyRef.current = '';
      return;
    }
    const key = `${activeLine.index}:${renderFrame.activeWordIndex}`;
    if (key === lastAnimatedKeyRef.current) return;
    lastAnimatedKeyRef.current = key;

    const el = wordRefs.current.get(renderFrame.activeWordIndex);
    if (!el) return;

    gsap.killTweensOf(el);
    if (prefersReducedMotion) {
      gsap.fromTo(el, { opacity: 0.5 }, { opacity: 1, duration: 0.16, ease: 'power1.out' });
    } else {
      gsap.fromTo(
        el,
        { scale: 0.92, opacity: 0.5 },
        { scale: 1, opacity: 1, duration: 0.12, ease: 'power2.out', force3D: true },
      );
    }
  }, [activeLine, renderFrame.activeWordIndex, prefersReducedMotion]);

  // Reset word refs when line changes
  useEffect(() => {
    wordRefs.current.clear();
  }, [activeLine?.index]);

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-enter fullscreen when launched by idle timer (browser permitting)
  useEffect(() => {
    if (enteredViaIdle && settings.autoFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {
        // Browsers may block programmatic fullscreen without gesture; continue seamlessly
      });
    }
  }, [enteredViaIdle, settings.autoFullscreen]);

  // Auto-hide controls after 3s
  const showControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (!helpOpen) setControlsVisible(false);
    }, 3000);
  }, [helpOpen]);

  useEffect(() => {
    showControlsTemporarily();
    const onActivity = () => showControlsTemporarily();
    window.addEventListener('mousemove', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    return () => {
      window.removeEventListener('mousemove', onActivity);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('keydown', onActivity);
      if (hideControlsTimerRef.current !== null) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [showControlsTemporarily]);

  // --- Load Demo Track ---
  const loadDemoTrack = useCallback(
    (index: number) => {
      const clampedIdx = ((index % DEMO_TRACKS.length) + DEMO_TRACKS.length) % DEMO_TRACKS.length;
      const demo = DEMO_TRACKS[clampedIdx];
      setDemoIndex(clampedIdx);
      setReconnectNeeded(false);
      setStatusMessage(null);
      setCoverBroken(false);

      const snap: PlaybackSnapshot = {
        ...demo.playback,
        isPlaying: demoPlaying,
        progressMs: 0,
      };
      setPlayback(snap);
      onPlayingStateChange(demoPlaying);

      clockRef.current = {
        baseTrackMs: 0,
        basePerfMs: performance.now(),
        isPlaying: demoPlaying,
        driftCorrectionMs: 0,
        durationMs: demo.playback.durationMs,
      };

      const savedOffset = Number(
        window.localStorage.getItem(`${DEMO_OFFSET_PREFIX}${demo.playback.trackId}`) || '0',
      );
      setOffsetMs(Number.isFinite(savedOffset) ? savedOffset : 0);

      if (demo.lyricStatus === 'synced' && demo.syncedLyrics) {
        const parsed = parseLrc(demo.syncedLyrics, demo.playback.durationMs, demo.playback.trackId);
        setLines(parsed);
        setPlainLyrics(null);
        setLyricStatus('synced');
      } else if (demo.lyricStatus === 'instrumental') {
        setLines([]);
        setPlainLyrics(null);
        setLyricStatus('instrumental');
      } else if (demo.lyricStatus === 'unsynced') {
        setLines([]);
        setPlainLyrics(demo.plainLyrics || '');
        setLyricStatus('unsynced');
      } else {
        setLines([]);
        setPlainLyrics(null);
        setLyricStatus('not_found');
      }
      lastTrackIdRef.current = demo.playback.trackId;
    },
    [demoPlaying, onPlayingStateChange],
  );

  useEffect(() => {
    if (mode === 'demo') {
      loadDemoTrack(demoIndex);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Trigger hero reveal + particle effect + start mapped song directly through Spotify
  useEffect(() => {
    if (!visualTrigger.seq || visualTrigger.seq === handledDoomSeqRef.current) return;
    handledDoomSeqRef.current = visualTrigger.seq;
    const trigger = visualTrigger.id;
    const isSentry = trigger === 'sentry';
    const trackLabel = isSentry ? 'Do I Wanna Know? — Arctic Monkeys' : 'ALL CAPS — MF DOOM';
    const fallbackUrl = isSentry
      ? 'https://open.spotify.com/search/Do%20I%20Wanna%20Know%20Arctic%20Monkeys'
      : 'https://open.spotify.com/search/ALL%20CAPS%20MF%20DOOM';

    setActiveEffect(trigger);
    setIntroTrigger(trigger);
    setDoomIntroVisible(true);
    setDoomBurstKey((k) => k + 1);
    setDoomNotice(null);
    if (isSentry) playSentryStinger();
    else playDoomStinger();

    if (doomIntroTimerRef.current !== null) window.clearTimeout(doomIntroTimerRef.current);
    doomIntroTimerRef.current = window.setTimeout(() => {
      setDoomIntroVisible(false);
      setDoomBurstKey((k) => k + 1);
    }, 3400);

    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch('/api/trigger/play', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ trigger }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          started?: boolean;
          message?: string;
          spotifyUrl?: string;
        };
        if (cancelled) return;
        setDoomNotice({
          message: data.started
            ? `Playing ${trackLabel} on Spotify`
            : data.message || `Open Spotify to play ${trackLabel}.`,
          spotifyUrl: data.spotifyUrl || fallbackUrl,
        });
      } catch {
        if (cancelled) return;
        setDoomNotice({
          message: `Open Spotify to play ${trackLabel}.`,
          spotifyUrl: fallbackUrl,
        });
      }

      if (doomNoticeTimerRef.current !== null) window.clearTimeout(doomNoticeTimerRef.current);
      doomNoticeTimerRef.current = window.setTimeout(() => {
        setDoomNotice(null);
      }, 12000);
    })();

    return () => {
      cancelled = true;
    };
  }, [visualTrigger]);

  useEffect(() => {
    return () => {
      if (doomIntroTimerRef.current !== null) window.clearTimeout(doomIntroTimerRef.current);
      if (doomNoticeTimerRef.current !== null) window.clearTimeout(doomNoticeTimerRef.current);
    };
  }, []);

  // Sync demo play/pause toggle into local clock
  const toggleDemoPlay = useCallback(() => {
    setDemoPlaying((prev) => {
      const next = !prev;
      const now = performance.now();
      const elapsed = clockRef.current.isPlaying ? now - clockRef.current.basePerfMs : 0;
      clockRef.current.baseTrackMs = Math.min(
        clockRef.current.durationMs,
        clockRef.current.baseTrackMs + elapsed,
      );
      clockRef.current.basePerfMs = now;
      clockRef.current.isPlaying = next;
      setPlayback((p) => (p ? { ...p, isPlaying: next } : p));
      onPlayingStateChange(next);
      return next;
    });
  }, [onPlayingStateChange]);

  // --- Fetch Lyrics for Spotify track (with stale response guard) ---
  const fetchLyricsForTrack = useCallback(async (snap: PlaybackSnapshot) => {
    const seq = ++lyricReqSeqRef.current;
    setLyricStatus('loading');
    setLines([]);
    setPlainLyrics(null);

    try {
      const params = new URLSearchParams({
        title: snap.title,
        artist: snap.artists,
        album: snap.album || '',
        duration: String(Math.round(snap.durationMs / 1000)),
      });
      const resp = await fetch(`/api/lyrics?${params.toString()}`, { credentials: 'include' });
      if (seq !== lyricReqSeqRef.current) return; // Discard stale response

      if (!resp.ok) {
        setLyricStatus('not_found');
        return;
      }

      const data = (await resp.json()) as {
        status?: LyricStatus;
        syncedLyrics?: string | null;
        plainLyrics?: string | null;
        instrumental?: boolean;
      };

      if (seq !== lyricReqSeqRef.current) return; // Discard stale response

      if (data.status === 'synced' && data.syncedLyrics) {
        const parsed = parseLrc(data.syncedLyrics, snap.durationMs, snap.trackId);
        if (parsed.length > 0) {
          setLines(parsed);
          setPlainLyrics(data.plainLyrics ?? null);
          setLyricStatus('synced');
        } else {
          setLyricStatus('not_found');
        }
      } else if (data.status === 'instrumental' || data.instrumental) {
        setLyricStatus('instrumental');
      } else if (data.status === 'unsynced' && data.plainLyrics) {
        setPlainLyrics(data.plainLyrics);
        setLyricStatus('unsynced');
      } else {
        setLyricStatus('not_found');
      }
    } catch {
      if (seq === lyricReqSeqRef.current) {
        setLyricStatus('error');
      }
    }
  }, []);

  // --- Fetch persisted offset for Spotify track ---
  const fetchOffsetForTrack = useCallback(async (trackId: string) => {
    try {
      const resp = await fetch(`/api/offsets/${encodeURIComponent(trackId)}`, {
        credentials: 'include',
      });
      if (resp.ok) {
        const data = (await resp.json()) as { offsetMs?: number };
        if (typeof data.offsetMs === 'number' && Number.isFinite(data.offsetMs)) {
          setOffsetMs(data.offsetMs);
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  // --- Extract album theme when cover changes ---
  useEffect(() => {
    setCoverBroken(false);
    if (!playback?.coverUrl) {
      setAlbumTheme(null);
      return;
    }
    let cancelled = false;
    extractAlbumTheme(playback.coverUrl).then((pair) => {
      if (!cancelled) setAlbumTheme(pair);
    });
    return () => {
      cancelled = true;
    };
  }, [playback?.coverUrl]);

  // --- Poll /api/playback every 3s (pause when tab hidden) ---
  useEffect(() => {
    if (mode !== 'spotify') return;

    let cancelled = false;

    const pollPlayback = async () => {
      if (cancelled || document.hidden) return;
      if (Date.now() < retryBackoffUntilRef.current) return;

      const tStart = performance.now();
      try {
        const resp = await fetch('/api/playback', { credentials: 'include' });
        const tEnd = performance.now();
        const rttHalf = (tEnd - tStart) / 2;

        if (cancelled) return;

        if (resp.status === 401) {
          setReconnectNeeded(true);
          setStatusMessage('Reconnect Spotify');
          onPlayingStateChange(false);
          onAuthInvalidated();
          return;
        }

        if (resp.status === 403) {
          const data = (await resp.json().catch(() => ({}))) as { error?: string };
          setStatusMessage(
            data.error ||
              'Spotify denied playback access. Ensure your account is allowlisted or has Premium.',
          );
          onPlayingStateChange(false);
          return;
        }

        if (resp.status === 429) {
          const retrySec = Number(resp.headers.get('Retry-After') || '5');
          retryBackoffUntilRef.current = Date.now() + Math.max(2, retrySec) * 1000;
          setStatusMessage(`Rate limited by Spotify. Retrying in ${retrySec}s.`);
          return;
        }

        if (!resp.ok) {
          setStatusMessage('Unable to reach Spotify playback right now.');
          return;
        }

        const data = (await resp.json()) as PlaybackSnapshot;
        setReconnectNeeded(false);
        setStatusMessage(null);

        if (data.empty) {
          if (!doomLocalDemoOverrideRef.current) {
            setPlayback(null);
            setLines([]);
            setLyricStatus('idle');
            onPlayingStateChange(false);
            lastTrackIdRef.current = '';
          }
          return;
        }

        // Real Spotify playback resumed — yield from local Doom specimen seamlessly
        if (data.isPlaying && doomLocalDemoOverrideRef.current) {
          doomLocalDemoOverrideRef.current = false;
        }

        onPlayingStateChange(data.isPlaying);
        setPlayback(data);

        // Compute RTT/2-corrected playback position
        const targetMs = data.progressMs + (data.isPlaying ? rttHalf : 0);
        const curElapsed = clockRef.current.isPlaying ? tEnd - clockRef.current.basePerfMs : 0;
        const currentEstimatedMs = clockRef.current.baseTrackMs + curElapsed;
        const driftMs = targetMs - currentEstimatedMs;

        const isNewTrack = data.trackId !== lastTrackIdRef.current;

        if (isNewTrack || Math.abs(driftMs) >= 300 || data.isPlaying !== clockRef.current.isPlaying) {
          // Snap cleanly on seek, skip, play/pause change, or drift >= 300ms
          clockRef.current = {
            baseTrackMs: targetMs,
            basePerfMs: tEnd,
            isPlaying: data.isPlaying,
            driftCorrectionMs: 0,
            durationMs: data.durationMs || 180_000,
          };
        } else {
          // Ease smoothly when drift < 300ms
          clockRef.current.driftCorrectionMs = driftMs;
        }

        if (isNewTrack) {
          lastTrackIdRef.current = data.trackId;
          setOffsetMs(0);
          if (data.type === 'track') {
            fetchOffsetForTrack(data.trackId);
            fetchLyricsForTrack(data);
          } else {
            // Ad or podcast
            setLines([]);
            setPlainLyrics(null);
            setLyricStatus('idle');
          }
        }
      } catch {
        if (!cancelled) {
          setStatusMessage('Connection hiccup while polling Spotify.');
        }
      }
    };

    pollPlayback();
    pollTimerRef.current = window.setInterval(pollPlayback, 3000);

    const onVisibility = () => {
      if (!document.hidden) pollPlayback();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [mode, fetchLyricsForTrack, fetchOffsetForTrack, onAuthInvalidated, onPlayingStateChange]);

  // --- High-precision RAF local clock loop ---
  useEffect(() => {
    let rafId = 0;

    const tick = (now: number) => {
      const clk = clockRef.current;
      // Gently apply small drift correction over time
      if (Math.abs(clk.driftCorrectionMs) > 1) {
        const step = clk.driftCorrectionMs * 0.08;
        clk.baseTrackMs += step;
        clk.driftCorrectionMs -= step;
      }

      let currentMs = clk.baseTrackMs;
      if (clk.isPlaying) {
        currentMs += Math.max(0, now - clk.basePerfMs);
      }

      // Loop demo track cleanly when finished
      if (mode === 'demo' && clk.durationMs > 0 && currentMs >= clk.durationMs) {
        clk.baseTrackMs = 0;
        clk.basePerfMs = now;
        currentMs = 0;
      }

      const activeLines = linesRef.current;
      if (activeLines.length > 0) {
        const pos = resolveTimeline(activeLines, currentMs + offsetRef.current);
        const nextLineIdx = pos.activeLine ? pos.activeLine.index : -1;
        setRenderFrame((prev) => {
          if (
            prev.lineIndex === nextLineIdx &&
            prev.activeWordIndex === pos.activeWordIndex &&
            prev.inGapCountdown === pos.inGapCountdown &&
            prev.finished === pos.finished &&
            Math.abs(prev.activeWordProgress - pos.activeWordProgress) < 0.04 &&
            Math.abs(prev.gapRemainingMs - pos.gapRemainingMs) < 250
          ) {
            return prev;
          }
          return {
            lineIndex: nextLineIdx,
            activeWordIndex: pos.activeWordIndex,
            activeWordProgress: pos.activeWordProgress,
            inGapCountdown: pos.inGapCountdown,
            gapRemainingMs: pos.gapRemainingMs,
            finished: pos.finished,
          };
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [mode]);

  // --- Offset adjustment & persistence ---
  const adjustOffset = useCallback(
    (deltaMs: number) => {
      setOffsetMs((prev) => {
        const next = Math.max(-30000, Math.min(30000, prev + deltaMs));
        const trackId = lastTrackIdRef.current;
        if (mode === 'demo' && trackId) {
          window.localStorage.setItem(`${DEMO_OFFSET_PREFIX}${trackId}`, String(next));
        } else if (mode === 'spotify' && trackId) {
          if (offsetSaveTimerRef.current !== null) {
            window.clearTimeout(offsetSaveTimerRef.current);
          }
          offsetSaveTimerRef.current = window.setTimeout(() => {
            fetch(`/api/offsets/${encodeURIComponent(trackId)}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ offsetMs: next }),
            }).catch(() => {
              // Ignore transient network errors on debounce save
            });
          }, 350);
        }
        return next;
      });
      showControlsTemporarily();
    },
    [mode, showControlsTemporarily],
  );

  const cycleTheme = useCallback(() => {
    if (activeEffect !== 'none') {
      setActiveEffect('none');
      setDoomIntroVisible(false);
      setDoomNotice(null);
      showControlsTemporarily();
      return;
    }
    const idx = THEME_ORDER.indexOf(settings.preferredTheme);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    onUpdateTheme(next);
    showControlsTemporarily();
  }, [activeEffect, settings.preferredTheme, onUpdateTheme, showControlsTemporarily]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
    showControlsTemporarily();
  }, [showControlsTemporarily]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === '[') {
        e.preventDefault();
        adjustOffset(-100);
      } else if (e.key === ']') {
        e.preventDefault();
        adjustOffset(100);
      } else if (key === 't') {
        e.preventDefault();
        cycleTheme();
      } else if (key === 'd' && onOpenDoomScanner) {
        e.preventDefault();
        onOpenDoomScanner();
      } else if (key === 'h') {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
        setControlsVisible(true);
      } else if (key === 's') {
        e.preventDefault();
        onOpenSettings('screensaver');
      } else if (key === 'escape') {
        if (helpOpen) {
          setHelpOpen(false);
        } else {
          onExit();
        }
      } else if (mode === 'demo' && key === ' ') {
        e.preventDefault();
        toggleDemoPlay();
      } else if (mode === 'demo' && e.key === 'ArrowRight') {
        e.preventDefault();
        doomLocalDemoOverrideRef.current = false;
        loadDemoTrack(demoIndex + 1);
      } else if (mode === 'demo' && e.key === 'ArrowLeft') {
        e.preventDefault();
        doomLocalDemoOverrideRef.current = false;
        loadDemoTrack(demoIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    toggleFullscreen,
    adjustOffset,
    cycleTheme,
    helpOpen,
    onOpenSettings,
    onOpenDoomScanner,
    onExit,
    mode,
    toggleDemoPlay,
    loadDemoTrack,
    demoIndex,
  ]);

  const registerWordRef = useCallback(
    (idx: number) => (el: HTMLElement | null) => {
      if (el) wordRefs.current.set(idx, el);
      else wordRefs.current.delete(idx);
    },
    [],
  );

  // Word visibility & opacity helper: unsung words hidden, current fades 50% -> 100%
  const wordStyle = (idx: number): React.CSSProperties => {
    if (idx > renderFrame.activeWordIndex) {
      return { opacity: 0, visibility: 'hidden' };
    }
    if (idx === renderFrame.activeWordIndex) {
      const op = 0.5 + 0.5 * renderFrame.activeWordProgress;
      return { opacity: op, visibility: 'visible' };
    }
    return { opacity: 1, visibility: 'visible' };
  };

  // --- Render 5 Deterministic Kinetic Layouts ---
  const renderKineticLine = (line: ParsedLine) => {
    const keyWord = line.words[line.keyWordIndex] || line.words[0];
    const leadWords = line.words.slice(0, line.keyWordIndex);
    const tailWords = line.words.slice(line.keyWordIndex + 1);
    const glyphLen = Math.max(1, Array.from(keyWord.text).length);
    const isComplex = line.isComplexScript;
    const isWide = line.isWideScript;
    const dirAttr = line.dir;
    const upperClass = isComplex ? '' : 'uppercase';
    const trackingStyle: React.CSSProperties = isComplex ? { letterSpacing: '0em' } : {};
    const italicClass = isComplex ? '' : 'italic';
    const wideScale = isWide ? 115 / Math.max(3, glyphLen) : 145 / Math.max(4, glyphLen);
    const wideScaleL3 = isWide ? 105 / Math.max(3, glyphLen) : 130 / Math.max(4, glyphLen);
    const gapClass = isWide ? 'gap-x-[0.14em]' : 'gap-x-[0.28em]';

    switch (line.layout) {
      // Layout 1: One giant focal word
      case 1:
        return (
          <div
            dir={dirAttr}
            className="relative w-full h-full flex items-center justify-center px-[5vw]"
          >
            {line.ornament === 'sparks' && (
              <SparkBurst
                color={surfaceFg}
                className="w-[clamp(48px,8vw,120px)] h-[clamp(48px,8vw,120px)] absolute top-[12vh] right-[8vw] opacity-75"
              />
            )}
            <div className="text-center max-w-[92vw]">
              <span
                ref={registerWordRef(line.keyWordIndex)}
                className={`kinetic-word font-display ${upperClass} font-bold inline-block ${
                  isComplex ? 'leading-[1.15]' : 'leading-[0.86] tracking-[-0.03em]'
                } break-words`}
                style={{
                  fontSize: `clamp(3.2rem, ${Math.max(7, Math.min(isWide ? 17 : 20, wideScale))}vw, ${isWide ? '16rem' : '21rem'})`,
                  ...trackingStyle,
                  ...wordStyle(line.keyWordIndex),
                }}
              >
                {keyWord.text}
              </span>
            </div>
          </div>
        );

      // Layout 2: Centered balanced line
      case 2:
        return (
          <div
            dir={dirAttr}
            className="relative w-full h-full flex items-center justify-center px-[7vw]"
          >
            <p
              className={`font-editorial ${italicClass} text-center ${
                isComplex ? 'leading-[1.3]' : 'leading-[1.05] tracking-[-0.015em]'
              } max-w-[84vw] flex flex-wrap justify-center ${gapClass} gap-y-[0.08em]`}
              style={{
                fontSize: isWide ? 'clamp(2.1rem, 5.2vw, 6.8rem)' : 'clamp(2.4rem, 6.2vw, 8.2rem)',
                ...trackingStyle,
              }}
            >
              {line.words.map((w, i) => (
                <span
                  key={i}
                  ref={registerWordRef(i)}
                  className="kinetic-word inline-block"
                  style={wordStyle(i)}
                >
                  {w.text}
                </span>
              ))}
            </p>
          </div>
        );

      // Layout 3: Small lead-in start corner, huge key word center, small tail end corner
      case 3:
        return (
          <div
            dir={dirAttr}
            className="relative w-full h-full flex flex-col justify-between p-[clamp(2rem,6vw,6rem)]"
          >
            <div className={`${dirAttr === 'rtl' ? 'text-right' : 'text-left'} max-w-[65vw]`}>
              <p
                className={`font-kinetic font-bold ${
                  isComplex ? 'leading-[1.28]' : 'tracking-[-0.02em] leading-[1.1]'
                } flex flex-wrap ${gapClass}`}
                style={{ fontSize: 'clamp(1.25rem, 2.8vw, 3.2rem)', ...trackingStyle }}
              >
                {leadWords.length > 0
                  ? leadWords.map((w, i) => (
                      <span
                        key={i}
                        ref={registerWordRef(i)}
                        className="kinetic-word inline-block"
                        style={wordStyle(i)}
                      >
                        {w.text}
                      </span>
                    ))
                  : null}
              </p>
            </div>

            <div className="text-center my-auto px-2">
              <span
                ref={registerWordRef(line.keyWordIndex)}
                className={`kinetic-word font-display ${upperClass} font-bold inline-block ${
                  isComplex ? 'leading-[1.18]' : 'leading-[0.86] tracking-[-0.03em]'
                }`}
                style={{
                  fontSize: `clamp(3rem, ${Math.max(6.5, Math.min(isWide ? 15 : 18, wideScaleL3))}vw, ${isWide ? '14rem' : '18rem'})`,
                  ...trackingStyle,
                  ...wordStyle(line.keyWordIndex),
                }}
              >
                {keyWord.text}
              </span>
            </div>

            <div
              className={`${dirAttr === 'rtl' ? 'text-left mr-auto' : 'text-right ml-auto'} max-w-[65vw] pb-[3rem]`}
            >
              <p
                className={`font-editorial ${italicClass} ${
                  isComplex ? 'leading-[1.28]' : 'leading-[1.08]'
                } flex flex-wrap justify-end ${gapClass}`}
                style={{ fontSize: 'clamp(1.6rem, 3.8vw, 4.4rem)', ...trackingStyle }}
              >
                {tailWords.map((w, j) => {
                  const idx = line.keyWordIndex + 1 + j;
                  return (
                    <span
                      key={idx}
                      ref={registerWordRef(idx)}
                      className="kinetic-word inline-block"
                      style={wordStyle(idx)}
                    >
                      {w.text}
                    </span>
                  );
                })}
              </p>
            </div>
          </div>
        );

      // Layout 4: Stacked line building from the start edge
      case 4:
        return (
          <div
            dir={dirAttr}
            className="relative w-full h-full flex items-start justify-start p-[clamp(2.5rem,7vw,7rem)]"
          >
            <div
              className={`font-kinetic font-extrabold ${upperClass} ${
                isComplex ? 'leading-[1.22]' : 'leading-[0.94] tracking-[-0.04em]'
              } flex flex-wrap items-baseline ${isWide ? 'gap-x-[0.14em]' : 'gap-x-[0.26em]'} gap-y-[0.06em] max-w-[82vw]`}
              style={{
                fontSize: isWide ? 'clamp(2rem, 5vw, 6.4rem)' : 'clamp(2.2rem, 6vw, 7.6rem)',
                ...trackingStyle,
              }}
            >
              {line.words.map((w, i) => (
                <span
                  key={i}
                  ref={registerWordRef(i)}
                  className={`kinetic-word inline-block ${
                    w.isKeyWord ? 'font-display normal-case font-bold' : ''
                  }`}
                  style={wordStyle(i)}
                >
                  {w.text}
                </span>
              ))}
            </div>
          </div>
        );

      // Layout 5: Centered line with an inverted bottom strip
      case 5:
      default:
        return (
          <div dir={dirAttr} className="relative w-full h-full flex flex-col justify-between">
            <div className="flex-1 flex items-center justify-center px-[7vw]">
              <p
                className={`font-display font-semibold text-center ${
                  isComplex ? 'leading-[1.28]' : 'leading-[1.02] tracking-[-0.025em]'
                } max-w-[86vw] flex flex-wrap justify-center ${gapClass} gap-y-[0.08em]`}
                style={{
                  fontSize: isWide ? 'clamp(2.1rem, 5vw, 6.5rem)' : 'clamp(2.4rem, 6vw, 7.8rem)',
                  ...trackingStyle,
                }}
              >
                {line.words.map((w, i) => (
                  <span
                    key={i}
                    ref={registerWordRef(i)}
                    className="kinetic-word inline-block"
                    style={wordStyle(i)}
                  >
                    {w.text}
                  </span>
                ))}
              </p>
            </div>
            <div dir="ltr" className="w-full leading-none shrink-0">
              {line.ornament === 'scallop' && (
                <ScallopEdge color={surfaceFg} position="bottom" />
              )}
              <div
                className="w-full h-[clamp(38px,11vh,112px)] flex items-center justify-between px-[5vw]"
                style={{ backgroundColor: surfaceFg, color: surfaceBg }}
              >
                <span dir="auto" className="font-editorial italic text-[clamp(1rem,2vw,1.9rem)] truncate pr-6">
                  {playback?.title || ''}
                </span>
                <span dir="auto" className="font-kinetic font-bold tracking-[0.04em] text-[clamp(0.7rem,1vw,0.95rem)] whitespace-nowrap">
                  {playback?.artists || ''}
                </span>
              </div>
            </div>
          </div>
        );
    }
  };

  // --- Stage Body State Router ---
  const renderStageContent = () => {
    if (reconnectNeeded) {
      return (
        <div className="flex flex-col items-center justify-center text-center px-6 space-y-6">
          <h2 className="font-display text-4xl md:text-6xl font-bold tracking-tight">
            Reconnect Spotify
          </h2>
          <p className="font-editorial italic text-xl md:text-2xl opacity-85 max-w-lg">
            Your Spotify session expired or was revoked. Return to connect again.
          </p>
          <button
            type="button"
            data-stage-control="true"
            onClick={onExit}
            className="px-7 py-3 text-sm font-semibold cursor-pointer"
            style={{ backgroundColor: surfaceFg, color: surfaceBg }}
          >
            Back to Connect
          </button>
        </div>
      );
    }

    if (mode === 'spotify' && statusMessage) {
      return (
        <div className="flex flex-col items-center justify-center text-center px-6 space-y-4">
          <p className="font-display text-3xl md:text-5xl font-bold max-w-2xl">
            {statusMessage}
          </p>
          {auth?.user && (
            <p className="text-sm opacity-75">Connected as {auth.user.displayName}</p>
          )}
        </div>
      );
    }

    if (mode === 'spotify' && !playback) {
      return (
        <div className="flex flex-col items-center justify-center text-center px-6 space-y-5">
          <FlatVinylMotif color={surfaceFg} className="w-40 h-40 md:w-56 md:h-56 opacity-75" />
          <h2 className="font-display text-4xl md:text-6xl font-bold tracking-tight">
            Waiting for Spotify
          </h2>
          <p className="font-editorial italic text-xl md:text-2xl opacity-80">
            Start a song on any device and lyrics will take the stage automatically.
          </p>
        </div>
      );
    }

    if (playback?.type === 'ad') {
      return (
        <div className="flex flex-col items-center justify-center text-center px-6 space-y-4">
          <h2 className="font-display text-5xl md:text-7xl font-bold">Pause</h2>
          <p className="font-editorial italic text-2xl opacity-80">
            Spotify advertisement playing — lyrics resume automatically.
          </p>
        </div>
      );
    }

    if (playback?.type === 'episode') {
      return (
        <div className="flex flex-col items-center justify-center text-center px-6 space-y-4 max-w-3xl">
          <h2 dir="auto" className="font-display text-4xl md:text-7xl font-bold leading-tight">
            {playback.title}
          </h2>
          <p dir="auto" className="font-editorial italic text-2xl md:text-3xl opacity-85">
            {playback.artists}
          </p>
          <p className="text-sm opacity-65 pt-2">Podcast episode</p>
        </div>
      );
    }

    if (lyricStatus === 'loading') {
      return (
        <div className="flex flex-col items-center justify-center gap-6">
          <div className="flex items-center gap-4" aria-label="Loading lyrics">
            <span className="w-4 h-4 rounded-full lyric-dot-1" style={{ backgroundColor: surfaceFg }} />
            <span className="w-4 h-4 rounded-full lyric-dot-2" style={{ backgroundColor: surfaceFg }} />
            <span className="w-4 h-4 rounded-full lyric-dot-3" style={{ backgroundColor: surfaceFg }} />
          </div>
          <p className="font-editorial italic text-2xl opacity-80">Finding lyrics…</p>
        </div>
      );
    }

    if (lyricStatus === 'instrumental') {
      return (
        <div className="flex flex-col items-center justify-center text-center px-6 space-y-8">
          <div className="flex items-center gap-5" aria-hidden="true">
            <span className="w-5 h-5 rounded-full lyric-dot-1" style={{ backgroundColor: surfaceFg }} />
            <span className="w-5 h-5 rounded-full lyric-dot-2" style={{ backgroundColor: surfaceFg }} />
            <span className="w-5 h-5 rounded-full lyric-dot-3" style={{ backgroundColor: surfaceFg }} />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-4xl md:text-7xl font-bold tracking-tight">
              Instrumental
            </h2>
            <p dir="auto" className="font-editorial italic text-2xl md:text-3xl opacity-85">
              {playback?.title} — {playback?.artists}
            </p>
          </div>
        </div>
      );
    }

    if (lyricStatus === 'unsynced' && plainLyrics) {
      return (
        <div
          data-stage-control="true"
          className="w-full h-full overflow-y-auto flat-scroll px-[8vw] py-[12vh] flex flex-col items-center"
        >
          <div className="max-w-3xl w-full space-y-6 text-left pb-24">
            <p className="text-xs uppercase tracking-[0.14em] opacity-65">
              Unsynced lyrics · Scroll manually
            </p>
            {plainLyrics.split(/\r?\n/).map((line, i) => (
              <p
                key={i}
                dir="auto"
                className={
                  line.trim()
                    ? 'font-editorial text-[clamp(1.6rem,3.2vw,3rem)] leading-[1.35]'
                    : 'h-4'
                }
              >
                {line}
              </p>
            ))}
          </div>
        </div>
      );
    }

    if (lyricStatus === 'not_found' || lyricStatus === 'error') {
      return (
        <div className="relative w-full h-full flex flex-col items-center justify-center text-center px-6 overflow-hidden">
          <FlatVinylMotif
            color={surfaceFg}
            className="w-[clamp(220px,42vmin,540px)] h-[clamp(220px,42vmin,540px)] absolute opacity-30"
          />
          <div className="relative z-10 space-y-3 max-w-4xl">
            <h2
              dir="auto"
              className="font-display font-bold tracking-[-0.02em] leading-[1.12]"
              style={{ fontSize: 'clamp(2.8rem, 8vw, 8.5rem)' }}
            >
              {playback?.title || 'Track'}
            </h2>
            <p dir="auto" className="font-editorial italic text-[clamp(1.4rem,3vw,3rem)] opacity-90">
              {playback?.artists || ''}
            </p>
            <p className="text-xs opacity-65 pt-4">
              {lyricStatus === 'error' ? 'Unable to load lyrics right now' : 'Synced lyrics not found'}
            </p>
          </div>
        </div>
      );
    }

    if (renderFrame.inGapCountdown) {
      return (
        <div className="flex flex-col items-center justify-center gap-8" aria-label="Instrumental pause">
          <div className="flex items-center gap-6">
            <span className="w-6 h-6 rounded-full lyric-dot-1" style={{ backgroundColor: surfaceFg }} />
            <span className="w-6 h-6 rounded-full lyric-dot-2" style={{ backgroundColor: surfaceFg }} />
            <span className="w-6 h-6 rounded-full lyric-dot-3" style={{ backgroundColor: surfaceFg }} />
          </div>
        </div>
      );
    }

    if (activeLine) {
      return (
        <div ref={lineContainerRef} className="w-full h-full">
          {renderKineticLine(activeLine)}
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center justify-center text-center px-6 space-y-3">
        <SparkBurst color={surfaceFg} className="w-16 h-16 opacity-75" />
        <h2 dir="auto" className="font-display text-4xl md:text-6xl font-bold leading-tight">
          {playback?.title || 'Lyric Stage'}
        </h2>
        <p dir="auto" className="font-editorial italic text-2xl opacity-80">{playback?.artists || ''}</p>
      </div>
    );
  };

  return (
    <div
      ref={stageContainerRef}
      className="stage-surface relative w-full h-full overflow-hidden flex items-center justify-center select-none"
      style={{
        backgroundColor:
          activeEffect === 'sentry'
            ? '#0C0903'
            : activeEffect === 'doom'
              ? '#030B05'
              : surfaceBg,
        color:
          activeEffect === 'sentry'
            ? '#FFE37A'
            : activeEffect === 'doom'
              ? '#6BFF8A'
              : surfaceFg,
        transition: prefersReducedMotion ? 'opacity 180ms ease' : 'background-color 90ms linear, color 90ms linear',
      }}
    >
      {/* Special visual particle layers */}
      <DoomParticleEffect
        active={activeEffect === 'doom'}
        burstKey={doomBurstKey}
        introActive={doomIntroVisible && introTrigger === 'doom'}
        reducedMotion={prefersReducedMotion}
      />
      <SentryParticleEffect
        active={activeEffect === 'sentry'}
        burstKey={doomBurstKey}
        introActive={doomIntroVisible && introTrigger === 'sentry'}
        reducedMotion={prefersReducedMotion}
      />

      {/* Main kinetic typography layer */}
      <div className="relative z-10 w-full h-full flex items-center justify-center">
        {doomIntroVisible ? (
          <div className="flex flex-col items-center justify-center text-center px-6 space-y-4">
            <p
              className="font-kinetic uppercase tracking-[0.28em] text-xs md:text-sm font-bold"
              style={{ color: introTrigger === 'sentry' ? '#FFF6CE' : '#EEFFD0' }}
            >
              {introTrigger === 'sentry' ? 'ARCTIC MONKEYS · DO I WANNA KNOW?' : 'MF DOOM · ALL CAPS'}
            </p>
            <h1
              className="font-display uppercase font-bold tracking-[-0.02em] leading-[0.94]"
              style={{
                fontSize: 'clamp(3.2rem, 11vw, 10rem)',
                color: introTrigger === 'sentry' ? '#FFFBE6' : '#EEFFD0',
                textShadow:
                  introTrigger === 'sentry'
                    ? '0 0 30px rgba(255, 224, 96, 0.85), 0 0 72px rgba(245, 196, 61, 0.55)'
                    : '0 0 28px rgba(42, 240, 96, 0.78), 0 0 64px rgba(0, 168, 57, 0.55)',
              }}
            >
              {introTrigger === 'sentry' ? 'THE SENTRY' : 'FOR I AM DOOM'}
            </h1>
          </div>
        ) : (
          renderStageContent()
        )}
      </div>

      {/* Subtle playback link notice */}
      {doomNotice && (
        <div
          data-stage-control="true"
          className="fixed bottom-5 right-5 z-30 flex items-center gap-3 px-3.5 py-2 text-xs border max-w-sm"
          style={{
            backgroundColor: activeEffect === 'sentry' ? 'rgba(12, 9, 3, 0.9)' : 'rgba(3, 11, 5, 0.88)',
            borderColor: activeEffect === 'sentry' ? '#FFE37A66' : '#6BFF8A66',
            color: activeEffect === 'sentry' ? '#FFF6CE' : '#EEFFD0',
          }}
        >
          <span className="truncate">{doomNotice.message}</span>
          <a
            href={doomNotice.spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 whitespace-nowrap font-semibold shrink-0"
            style={{ color: activeEffect === 'sentry' ? '#FFE37A' : '#6BFF8A' }}
          >
            Play on Spotify
          </a>
        </div>
      )}

      {/* Corner track tag (cover, title, artist, link to Spotify) */}
      {playback && (
        <div
          data-stage-control="true"
          className="controls-chrome fixed bottom-5 left-5 z-30 flex items-center gap-3 max-w-[320px]"
          style={{ opacity: controlsVisible || enteredViaIdle ? (controlsVisible ? 1 : 0.6) : 0 }}
        >
          {playback.coverUrl && !coverBroken ? (
            <img
              src={playback.coverUrl}
              alt={`${playback.album || playback.title} cover art`}
              referrerPolicy="no-referrer"
              onError={() => setCoverBroken(true)}
              className="w-11 h-11 object-cover shrink-0 border"
              style={{ borderColor: `${surfaceFg}45` }}
            />
          ) : (
            <div
              className="w-11 h-11 shrink-0 flex items-center justify-center border"
              style={{ borderColor: `${surfaceFg}45` }}
            >
              <Music2 className="w-5 h-5 opacity-80" />
            </div>
          )}

          <div className="min-w-0 leading-tight">
            <div dir="auto" className="text-xs font-semibold truncate">{playback.title}</div>
            <div dir="auto" className="text-[11px] opacity-80 truncate">{playback.artists}</div>
            {playback.trackUrl ? (
              <a
                href={playback.trackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10px] underline underline-offset-2 opacity-85 hover:opacity-100 mt-0.5"
              >
                Open in Spotify
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            ) : (
              <span className="text-[10px] opacity-65">Demo specimen</span>
            )}
          </div>
        </div>
      )}

      {/* Auto-hiding top-right & bottom-right controls */}
      <div
        data-stage-control="true"
        className="controls-chrome fixed top-5 right-5 z-30 flex flex-wrap items-center justify-end gap-2"
        style={{
          opacity: controlsVisible ? 1 : 0,
          pointerEvents: controlsVisible ? 'auto' : 'none',
        }}
      >
        {mode === 'demo' && (
          <div className="flex items-center border" style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}>
            <button
              type="button"
              onClick={() => loadDemoTrack(demoIndex - 1)}
              aria-label="Previous demo track"
              className="p-2 hover:opacity-70 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleDemoPlay}
              aria-label={demoPlaying ? 'Pause demo' : 'Play demo'}
              className="p-2 hover:opacity-70 cursor-pointer"
            >
              {demoPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => loadDemoTrack(demoIndex + 1)}
              aria-label="Next demo track"
              className="p-2 hover:opacity-70 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        <div
          className="flex items-center border text-xs tabular-nums"
          style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
        >
          <button
            type="button"
            onClick={() => adjustOffset(-100)}
            title="Shift lyrics earlier by 100ms ([)"
            className="px-2.5 py-2 hover:opacity-70 cursor-pointer"
          >
            -100ms
          </button>
          <span className="px-2 opacity-80">{offsetMs >= 0 ? `+${offsetMs}` : offsetMs}ms</span>
          <button
            type="button"
            onClick={() => adjustOffset(100)}
            title="Shift lyrics later by 100ms (])"
            className="px-2.5 py-2 hover:opacity-70 cursor-pointer"
          >
            +100ms
          </button>
        </div>

        {activeEffect !== 'none' && (
          <button
            type="button"
            onClick={() => {
              setActiveEffect('none');
              setDoomIntroVisible(false);
              setDoomNotice(null);
            }}
            aria-label="Exit special mode"
            title="Return to normal stage"
            className="p-2 border cursor-pointer hover:opacity-80"
            style={{
              borderColor: activeEffect === 'sentry' ? '#FFE37A' : '#B6FF5E',
              backgroundColor: activeEffect === 'sentry' ? '#241B05' : '#0A2912',
              color: activeEffect === 'sentry' ? '#FFE37A' : '#B6FF5E',
            }}
          >
            <Sparkles className="w-4 h-4" />
          </button>
        )}

        {onOpenDoomScanner && (
          <button
            type="button"
            onClick={onOpenDoomScanner}
            aria-label="Scan image"
            title="Scan image (D)"
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium border cursor-pointer hover:opacity-80 whitespace-nowrap"
            style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
          >
            <Camera className="w-4 h-4" />
            <span>Scan</span>
          </button>
        )}

        <button
          type="button"
          onClick={cycleTheme}
          title="Switch theme (T)"
          className="px-3 py-2 text-xs font-medium border cursor-pointer hover:opacity-80 whitespace-nowrap"
          style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
        >
          {theme.label}
        </button>

        <button
          type="button"
          onClick={() => onOpenSettings('screensaver')}
          aria-label="Screen saver settings"
          title="Settings (S)"
          className="p-2 border cursor-pointer hover:opacity-80"
          style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setHelpOpen((prev) => !prev)}
          aria-label="Keyboard shortcuts"
          title="Help (H)"
          className="p-2 border cursor-pointer hover:opacity-80"
          style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
          title="Full screen (F)"
          className="p-2 border cursor-pointer hover:opacity-80"
          style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onExit}
          aria-label="Exit stage"
          title="Exit (Esc)"
          className="p-2 border cursor-pointer hover:opacity-80"
          style={{ borderColor: `${surfaceFg}45`, backgroundColor: surfaceBg }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Keyboard shortcut legend overlay */}
      {helpOpen && (
        <div
          data-stage-control="true"
          className="fixed inset-0 z-40 flex items-center justify-center p-6"
          style={{ backgroundColor: `${theme.bg}EA`, color: theme.fg }}
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <div className="w-full max-w-md border p-6 space-y-5" style={{ borderColor: `${theme.fg}50`, backgroundColor: theme.bg }}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">Shortcuts</h3>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close help"
                className="p-1 cursor-pointer hover:opacity-75"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <dl className="space-y-2.5 text-sm">
              {[
                ['F', 'Toggle full screen'],
                ['[  /  ]', 'Shift lyric offset ∓100 ms'],
                ['T', 'Cycle theme (Maroon/Pink, Ink/Cream, Navy/Sky, Album)'],
                ['D', 'Scan an image'],
                ['S', 'Open Screen Saver & macOS settings'],
                ['H', 'Toggle this shortcut guide'],
                ['Esc', 'Exit Lyric Stage'],
                ...(mode === 'demo'
                  ? [
                      ['Space', 'Pause / resume demo'],
                      ['←  /  →', 'Previous / next demo specimen'],
                    ]
                  : []),
              ].map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between gap-4 border-b pb-2" style={{ borderColor: `${theme.fg}20` }}>
                  <dt className="opacity-85">{desc}</dt>
                  <dd className="font-mono text-xs px-2 py-0.5 border whitespace-nowrap" style={{ borderColor: `${theme.fg}45` }}>
                    {key}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};
