import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  decryptToken,
  deleteSession,
  getSession,
  getTrackOffset,
  saveSession,
  setTrackOffset,
  updateSessionTokens,
  type SpotifyUserProfile,
} from './server/cryptoStore.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  getExpectedOrigin,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
} from './server/oauthHelpers.ts';

dotenv.config();

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const SPOTIFY_SCOPE =
  'user-read-currently-playing user-read-playback-state user-modify-playback-state';
const LRCLIB_BASE = 'https://lrclib.net/api';
const REQUEST_TIMEOUT_MS = 8000;
const LYRICS_CACHE_TTL_MS = 30 * 60 * 1000;
const LYRICS_CACHE_MAX = 250;

const globalCache = globalThis as typeof globalThis & {
  __lyricStageLyricsCache?: Map<string, { value: unknown; expiresAt: number }>;
  __lyricStageRefreshLocks?: Map<string, Promise<string | null>>;
};

const lyricsCache = (globalCache.__lyricStageLyricsCache ??= new Map());
const refreshLocks = (globalCache.__lyricStageRefreshLocks ??= new Map());

function getSpotifyCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env['SPOTIFY_CLIENT_ID']?.trim();
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function getLrclibUserAgent(): string {
  return (
    process.env['LRCLIB_USER_AGENT']?.trim() ||
    'LyricStage/1.0 (Kinetic Typography Lyric Visualizer)'
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());

const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

// --- Spotify OAuth helpers ---

function buildSpotifyAuthorizeUrl(state: string, callbackPath = '/auth/callback'): string | null {
  const creds = getSpotifyCredentials();
  if (!creds) return null;
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: creds.clientId,
    scope: SPOTIFY_SCOPE,
    redirect_uri: getRedirectUri(callbackPath),
    state,
    show_dialog: 'false',
  });
  return `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`;
}

async function refreshSessionToken(sessionId: string): Promise<{
  accessToken?: string;
  reconnectRequired?: boolean;
  error?: string;
}> {
  const existingLock = refreshLocks.get(sessionId);
  if (existingLock) {
    const token = await existingLock;
    return token ? { accessToken: token } : { reconnectRequired: true };
  }

  const promise = (async (): Promise<string | null> => {
    const session = getSession(sessionId);
    const creds = getSpotifyCredentials();
    if (!session || !creds) return null;

    let refreshToken: string;
    try {
      refreshToken = decryptToken(session.refreshTokenEnc);
    } catch {
      deleteSession(sessionId);
      return null;
    }

    const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`, 'utf8').toString('base64');
    try {
      const resp = await fetchWithTimeout(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        refresh_token?: string;
        error?: string;
      };
      if (!resp.ok || !data.access_token) {
        if (data.error === 'invalid_grant' || resp.status === 400) {
          deleteSession(sessionId);
        }
        return null;
      }
      updateSessionTokens(
        sessionId,
        data.access_token,
        data.expires_in ?? 3600,
        data.refresh_token,
      );
      return data.access_token;
    } catch {
      return null;
    }
  })();

  refreshLocks.set(sessionId, promise);
  try {
    const token = await promise;
    if (!token) {
      return {
        reconnectRequired: !getSession(sessionId),
        error: 'Unable to refresh Spotify session',
      };
    }
    return { accessToken: token };
  } finally {
    refreshLocks.delete(sessionId);
  }
}

async function getValidAccessToken(sessionId: string): Promise<{
  accessToken?: string;
  reconnectRequired?: boolean;
}> {
  const session = getSession(sessionId);
  if (!session) return { reconnectRequired: true };
  // Refresh 60 seconds before expiry
  if (Date.now() < session.expiresAt - 60_000) {
    try {
      return { accessToken: decryptToken(session.accessTokenEnc) };
    } catch {
      deleteSession(sessionId);
      return { reconnectRequired: true };
    }
  }
  const refreshed = await refreshSessionToken(sessionId);
  return {
    accessToken: refreshed.accessToken,
    reconnectRequired: refreshed.reconnectRequired,
  };
}

// --- Auth Routes ---

// Popup-safe authorize URL endpoint (for AI Studio preview iframe)
app.get('/api/auth/url', (_req: Request, res: Response) => {
  const creds = getSpotifyCredentials();
  if (!creds) {
    res.status(503).json({
      error:
        'Spotify credentials are not configured yet. Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Settings > Secrets.',
      configured: false,
      callbackUrl: getRedirectUri('/auth/callback'),
    });
    return;
  }

  const { state, nonce } = createOAuthState('popup');
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTS,
    maxAge: 10 * 60 * 1000,
  });

  const url = buildSpotifyAuthorizeUrl(state, '/auth/callback');
  res.json({ url, callbackUrl: getRedirectUri('/auth/callback') });
});

// Direct redirect login route (used when running standalone on macOS / top-level browser)
app.get('/api/auth/login', (_req: Request, res: Response) => {
  const creds = getSpotifyCredentials();
  if (!creds) {
    res
      .status(503)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not set yet. Add them in AI Studio under Settings > Secrets, then click Publish.',
        ),
      );
    return;
  }
  const { state, nonce } = createOAuthState('redirect');
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTS,
    maxAge: 10 * 60 * 1000,
  });
  const url = buildSpotifyAuthorizeUrl(state, '/auth/callback');
  if (!url) {
    res.status(503).type('html').send(renderOAuthCallbackHtml(false, 'Spotify credentials unavailable.'));
    return;
  }
  res.redirect(302, url);
});

// Callback handler supporting both /auth/callback and /api/auth/callback with or without trailing slash
app.get(
  ['/auth/callback', '/auth/callback/', '/api/auth/callback', '/api/auth/callback/'],
  async (req: Request, res: Response) => {
    const errorParam = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const cookieNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTS);

    const { valid, mode } = consumeOAuthState(state, cookieNonce);
    if (errorParam || !code || !valid) {
      const msg = errorParam === 'access_denied'
        ? 'Spotify authorization was declined.'
        : errorParam || 'Invalid or expired authorization state.';
      res.status(400).type('html').send(renderOAuthCallbackHtml(false, msg));
      return;
    }

    const creds = getSpotifyCredentials();
    if (!creds) {
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Spotify credentials are missing on the server.'));
      return;
    }

    const callbackPath = req.path.startsWith('/api/auth/callback')
      ? '/api/auth/callback'
      : '/auth/callback';

    try {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`, 'utf8').toString('base64');
      const tokenResp = await fetchWithTimeout(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: getRedirectUri(callbackPath),
        }),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token || !tokenData.refresh_token) {
        const msg = tokenData.error_description || tokenData.error || 'Token exchange failed.';
        res.status(400).type('html').send(renderOAuthCallbackHtml(false, msg));
        return;
      }

      // Fetch user profile to key per-user lyric offsets
      const meResp = await fetchWithTimeout(`${SPOTIFY_API_BASE}/me`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });

      let profile: SpotifyUserProfile = {
        id: 'spotify-user',
        displayName: 'Spotify Listener',
      };
      if (meResp.ok) {
        const meData = (await meResp.json().catch(() => ({}))) as {
          id?: string;
          display_name?: string;
          product?: string;
          images?: Array<{ url?: string }>;
        };
        profile = {
          id: meData.id || 'spotify-user',
          displayName: meData.display_name || meData.id || 'Spotify Listener',
          product: meData.product,
          imageUrl: meData.images?.[0]?.url ?? null,
        };
      }

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveSession(
        sessionId,
        profile,
        tokenData.access_token,
        tokenData.refresh_token,
        tokenData.expires_in ?? 3600,
      );

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTS,
        maxAge: 14 * 24 * 60 * 60 * 1000,
      });

      if (mode === 'redirect') {
        res.redirect(302, '/stage');
        return;
      }
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch {
      // Avoid 502/503/504 in AI Studio proxy
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Unable to reach Spotify to complete sign-in.'));
    }
  },
);

app.get(['/api/auth/me', '/api/auth/status'], (req: Request, res: Response) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  const configured = Boolean(getSpotifyCredentials());
  const callbackUrl = getRedirectUri('/auth/callback');
  const appOrigin = getExpectedOrigin();

  if (!session) {
    res.json({
      connected: false,
      configured,
      appOrigin,
      callbackUrl,
      reconnectRequired: Boolean(sid),
    });
    return;
  }

  res.json({
    connected: true,
    configured,
    appOrigin,
    callbackUrl,
    reconnectRequired: Boolean(session.reconnectRequired),
    user: {
      id: session.user.id,
      displayName: session.user.displayName,
      product: session.user.product ?? null,
      imageUrl: session.user.imageUrl ?? null,
    },
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTS);
  res.json({ ok: true });
});

// --- Spotify Playback Proxy ---

interface NormalizedPlayback {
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
  serverTimestampMs: number;
}

app.get('/api/playback', async (req: Request, res: Response) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!sid || !getSession(sid)) {
    res.status(401).json({ error: 'Not connected to Spotify', reconnectRequired: true });
    return;
  }

  const tokenResult = await getValidAccessToken(sid);
  if (!tokenResult.accessToken) {
    res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTS);
    res.status(401).json({
      error: 'Session expired. Reconnect Spotify.',
      reconnectRequired: true,
    });
    return;
  }

  const callCurrentlyPlaying = async (token: string) =>
    fetchWithTimeout(`${SPOTIFY_API_BASE}/me/player/currently-playing?additional_types=track,episode`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

  try {
    let spResp = await callCurrentlyPlaying(tokenResult.accessToken);

    // Retry once on 401 after refreshing token
    if (spResp.status === 401) {
      const refreshed = await refreshSessionToken(sid);
      if (!refreshed.accessToken) {
        if (refreshed.reconnectRequired) {
          res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTS);
        }
        res.status(401).json({
          error: 'Reconnect Spotify',
          reconnectRequired: true,
        });
        return;
      }
      spResp = await callCurrentlyPlaying(refreshed.accessToken);
    }

    if (spResp.status === 204) {
      res.status(200).json({ empty: true, isPlaying: false, serverTimestampMs: Date.now() });
      return;
    }

    if (spResp.status === 403) {
      res.status(403).json({
        error:
          'Spotify denied playback access. Make sure your account is allowlisted on the app or the app owner has Spotify Premium.',
        code: 'SPOTIFY_FORBIDDEN',
      });
      return;
    }

    if (spResp.status === 429) {
      const retryAfterSec = Number(spResp.headers.get('retry-after') || '5');
      res.setHeader('Retry-After', String(Number.isFinite(retryAfterSec) ? retryAfterSec : 5));
      res.status(429).json({
        error: 'Rate limited by Spotify. Waiting to retry.',
        retryAfterSec: Number.isFinite(retryAfterSec) ? retryAfterSec : 5,
      });
      return;
    }

    if (!spResp.ok) {
      res.status(500).json({
        error: `Spotify returned status ${spResp.status}.`,
      });
      return;
    }

    const body = (await spResp.json().catch(() => null)) as {
      is_playing?: boolean;
      progress_ms?: number;
      currently_playing_type?: string;
      item?: {
        id?: string;
        name?: string;
        duration_ms?: number;
        artists?: Array<{ name?: string }>;
        album?: {
          name?: string;
          images?: Array<{ url?: string; width?: number }>;
        };
        show?: {
          name?: string;
          images?: Array<{ url?: string }>;
        };
        images?: Array<{ url?: string }>;
        external_urls?: { spotify?: string };
      } | null;
    } | null;

    if (!body || !body.item) {
      const playingType = body?.currently_playing_type;
      if (playingType === 'ad') {
        res.json({
          empty: false,
          isPlaying: Boolean(body?.is_playing),
          progressMs: body?.progress_ms ?? 0,
          durationMs: 0,
          trackId: 'ad',
          title: 'Advertisement',
          artists: 'Spotify',
          album: '',
          coverUrl: null,
          trackUrl: null,
          type: 'ad',
          serverTimestampMs: Date.now(),
        } satisfies NormalizedPlayback & { empty: boolean });
        return;
      }
      res.json({ empty: true, isPlaying: false, serverTimestampMs: Date.now() });
      return;
    }

    const item = body.item;
    const rawType = body.currently_playing_type;
    const normalizedType: NormalizedPlayback['type'] =
      rawType === 'track'
        ? 'track'
        : rawType === 'episode'
          ? 'episode'
          : rawType === 'ad'
            ? 'ad'
            : 'unknown';

    const coverUrl =
      item.album?.images?.[0]?.url ||
      item.images?.[0]?.url ||
      item.show?.images?.[0]?.url ||
      null;

    const payload: NormalizedPlayback & { empty: boolean } = {
      empty: false,
      isPlaying: Boolean(body.is_playing),
      progressMs: Math.max(0, body.progress_ms ?? 0),
      durationMs: Math.max(0, item.duration_ms ?? 0),
      trackId: item.id || `${normalizedType}:${item.name || 'unknown'}`,
      title: item.name || 'Unknown Track',
      artists:
        item.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
        item.show?.name ||
        'Unknown Artist',
      album: item.album?.name || item.show?.name || '',
      coverUrl,
      trackUrl: item.external_urls?.spotify || null,
      type: normalizedType,
      serverTimestampMs: Date.now(),
    };

    res.json(payload);
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(isAbort ? 408 : 500).json({
      error: isAbort ? 'Spotify request timed out.' : 'Unable to reach Spotify playback API.',
    });
  }
});

// Trigger mapped song directly on the user's Spotify device ('doom' -> ALL CAPS, 'sentry' -> Do I Wanna Know?)
type VisualTriggerId = 'doom' | 'sentry';

const TRIGGER_TRACKS: Record<
  VisualTriggerId,
  {
    queries: string[];
    titleMatch: string;
    artistMatches: string[];
    fallbackTitle: string;
    fallbackArtist: string;
    fallbackAlbum: string;
    fallbackSearchUrl: string;
  }
> = {
  doom: {
    queries: [
      'track:"ALL CAPS" artist:"Madvillain"',
      'track:"ALL CAPS" artist:"MF DOOM"',
      'ALL CAPS MF DOOM',
    ],
    titleMatch: 'all caps',
    artistMatches: ['madvillain', 'mf doom', 'doom'],
    fallbackTitle: 'ALL CAPS',
    fallbackArtist: 'MF DOOM',
    fallbackAlbum: 'Madvillainy',
    fallbackSearchUrl: 'https://open.spotify.com/search/ALL%20CAPS%20MF%20DOOM',
  },
  sentry: {
    queries: [
      'track:"Do I Wanna Know?" artist:"Arctic Monkeys"',
      'track:"Do I Wanna Know" artist:"Arctic Monkeys"',
      'Do I Wanna Know Arctic Monkeys',
    ],
    titleMatch: 'do i wanna know',
    artistMatches: ['arctic monkeys'],
    fallbackTitle: 'Do I Wanna Know?',
    fallbackArtist: 'Arctic Monkeys',
    fallbackAlbum: 'AM',
    fallbackSearchUrl: 'https://open.spotify.com/search/Do%20I%20Wanna%20Know%20Arctic%20Monkeys',
  },
};

async function handleTriggerPlay(trigger: VisualTriggerId, req: Request, res: Response) {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const spec = TRIGGER_TRACKS[trigger];
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!sid || !getSession(sid)) {
    res.json({
      started: false,
      reason: 'not_connected',
      message: `Connect Spotify to play ${spec.fallbackTitle} automatically.`,
      spotifyUrl: spec.fallbackSearchUrl,
    });
    return;
  }

  const tokenResult = await getValidAccessToken(sid);
  if (!tokenResult.accessToken) {
    res.json({
      started: false,
      reason: 'reconnect_required',
      message: `Reconnect Spotify to play ${spec.fallbackTitle} automatically.`,
      spotifyUrl: spec.fallbackSearchUrl,
    });
    return;
  }

  const findTrack = async (token: string) => {
    for (const q of spec.queries) {
      const searchUrl = `${SPOTIFY_API_BASE}/search?${new URLSearchParams({
        q,
        type: 'track',
        limit: '6',
      }).toString()}`;
      const r = await fetchWithTimeout(searchUrl, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      if (!r.ok) continue;
      const json = (await r.json().catch(() => null)) as {
        tracks?: {
          items?: Array<{
            id?: string;
            name?: string;
            uri?: string;
            duration_ms?: number;
            artists?: Array<{ name?: string }>;
            album?: { name?: string; images?: Array<{ url?: string }> };
            external_urls?: { spotify?: string };
          }>;
        };
      } | null;
      const items = json?.tracks?.items ?? [];
      const exact = items.find((item) => {
        const name = (item.name || '').toLowerCase();
        const artists = (item.artists || []).map((a) => (a.name || '').toLowerCase()).join(' ');
        return (
          name.includes(spec.titleMatch) &&
          spec.artistMatches.some((match) => artists.includes(match))
        );
      });
      const chosen = exact || items.find((i) => (i.name || '').toLowerCase().includes(spec.titleMatch));
      if (chosen?.uri) return chosen;
    }
    return null;
  };

  try {
    const track = await findTrack(tokenResult.accessToken);
    if (!track?.uri) {
      res.json({
        started: false,
        reason: 'not_found',
        message: `Could not locate ${spec.fallbackTitle} on Spotify right now.`,
        spotifyUrl: spec.fallbackSearchUrl,
      });
      return;
    }

    const trackUrl = track.external_urls?.spotify || spec.fallbackSearchUrl;
    const playOnDevice = (deviceId?: string) => {
      const url = deviceId
        ? `${SPOTIFY_API_BASE}/me/player/play?device_id=${encodeURIComponent(deviceId)}`
        : `${SPOTIFY_API_BASE}/me/player/play`;
      return fetchWithTimeout(url, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokenResult.accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ uris: [track.uri] }),
      });
    };

    let playResp = await playOnDevice();

    // If no active device is focused, look up available Spotify devices and start on the first one
    if (playResp.status === 404) {
      const devicesResp = await fetchWithTimeout(`${SPOTIFY_API_BASE}/me/player/devices`, {
        headers: { Authorization: `Bearer ${tokenResult.accessToken}`, Accept: 'application/json' },
      });
      if (devicesResp.ok) {
        const devicesData = (await devicesResp.json().catch(() => null)) as {
          devices?: Array<{ id?: string; is_restricted?: boolean; is_active?: boolean }>;
        } | null;
        const target =
          devicesData?.devices?.find((d) => d.id && !d.is_restricted && d.is_active) ||
          devicesData?.devices?.find((d) => d.id && !d.is_restricted);
        if (target?.id) {
          playResp = await playOnDevice(target.id);
        }
      }
    }

    if (playResp.status === 204 || playResp.status === 200) {
      res.json({
        started: true,
        track: {
          id: track.id || trigger,
          title: track.name || spec.fallbackTitle,
          artists: track.artists?.map((a) => a.name).filter(Boolean).join(', ') || spec.fallbackArtist,
          album: track.album?.name || spec.fallbackAlbum,
          coverUrl: track.album?.images?.[0]?.url || null,
          spotifyUrl: trackUrl,
        },
      });
      return;
    }

    if (playResp.status === 404) {
      res.json({
        started: false,
        reason: 'no_device',
        message: `Open Spotify on your phone or computer to play ${spec.fallbackTitle}.`,
        spotifyUrl: trackUrl,
      });
      return;
    }

    if (playResp.status === 403) {
      res.json({
        started: false,
        reason: 'scope_or_premium',
        message: `Reconnect Spotify to allow playback control, or press Play in Spotify.`,
        spotifyUrl: trackUrl,
      });
      return;
    }

    res.json({
      started: false,
      reason: 'playback_failed',
      message: `Spotify returned status ${playResp.status}.`,
      spotifyUrl: trackUrl,
    });
  } catch {
    res.json({
      started: false,
      reason: 'network_error',
      message: 'Unable to reach Spotify right now.',
      spotifyUrl: spec.fallbackSearchUrl,
    });
  }
}

app.post('/api/trigger/play', (req: Request, res: Response) => {
  const raw = typeof req.body?.trigger === 'string' ? req.body.trigger.toLowerCase() : '';
  const trigger: VisualTriggerId = raw === 'sentry' ? 'sentry' : 'doom';
  void handleTriggerPlay(trigger, req, res);
});

app.post('/api/doom/play', (req: Request, res: Response) => {
  void handleTriggerPlay('doom', req, res);
});

// --- LRCLIB Lyrics Proxy (in-memory cache only) ---

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function getCachedLyrics(key: string): unknown | undefined {
  const entry = lyricsCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    lyricsCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCachedLyrics(key: string, value: unknown): void {
  const now = Date.now();
  for (const [k, v] of lyricsCache.entries()) {
    if (v.expiresAt <= now) lyricsCache.delete(k);
  }
  while (lyricsCache.size >= LYRICS_CACHE_MAX) {
    const oldest = lyricsCache.keys().next().value;
    if (!oldest) break;
    lyricsCache.delete(oldest);
  }
  lyricsCache.set(key, { value, expiresAt: now + LYRICS_CACHE_TTL_MS });
}

app.get('/api/lyrics', async (req: Request, res: Response) => {
  const title =
    typeof req.query['title'] === 'string' ? req.query['title'].normalize('NFC').trim() : '';
  const artist =
    typeof req.query['artist'] === 'string' ? req.query['artist'].normalize('NFC').trim() : '';
  const album =
    typeof req.query['album'] === 'string' ? req.query['album'].normalize('NFC').trim() : '';
  const durationRaw = Number(req.query['duration']);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0;

  if (!title || !artist) {
    res.status(400).json({ error: 'title and artist query parameters are required.' });
    return;
  }

  const primaryArtist = artist.split(/[,;&]| feat\.? | ft\.? /i)[0]?.trim() || artist;
  const cacheKey = `${title.toLocaleLowerCase()}|${artist.toLocaleLowerCase()}|${album.toLocaleLowerCase()}|${Math.round(durationSec)}`;
  const cached = getCachedLyrics(cacheKey);
  if (cached !== undefined) {
    res.json(cached);
    return;
  }

  const headers = {
    'User-Agent': getLrclibUserAgent(),
    Accept: 'application/json',
  };

  const pickBestFromList = (list: LrclibRecord[]): LrclibRecord | null => {
    if (!Array.isArray(list) || list.length === 0) return null;
    const syncedCandidates = list.filter(
      (r) => typeof r.syncedLyrics === 'string' && r.syncedLyrics.trim().length > 0,
    );
    if (syncedCandidates.length > 0) {
      if (durationSec > 0) {
        const within3s = syncedCandidates
          .map((r) => ({
            record: r,
            diff: typeof r.duration === 'number' ? Math.abs(r.duration - durationSec) : Infinity,
          }))
          .filter((x) => x.diff <= 3)
          .sort((a, b) => a.diff - b.diff);
        if (within3s.length > 0) return within3s[0].record;
      } else {
        return syncedCandidates[0];
      }
    }
    return (
      list.find((r) => r.instrumental) ||
      list.find((r) => typeof r.plainLyrics === 'string' && r.plainLyrics.trim().length > 0) ||
      null
    );
  };

  try {
    const getParams = new URLSearchParams({
      track_name: title,
      artist_name: artist,
    });
    if (album) getParams.set('album_name', album);
    if (durationSec > 0) getParams.set('duration', String(Math.round(durationSec)));

    const getResp = await fetchWithTimeout(`${LRCLIB_BASE}/get?${getParams.toString()}`, {
      headers,
    });

    let chosen: LrclibRecord | null = null;

    if (getResp.ok) {
      const record = (await getResp.json().catch(() => null)) as LrclibRecord | null;
      if (record && (record.syncedLyrics || record.plainLyrics || record.instrumental)) {
        chosen = record;
      }
    }

    // Fallback 1: /api/search with track_name + primary artist
    if (!chosen || (!chosen.syncedLyrics && !chosen.instrumental)) {
      const searchParams = new URLSearchParams({
        track_name: title,
        artist_name: primaryArtist,
      });
      const searchResp = await fetchWithTimeout(
        `${LRCLIB_BASE}/search?${searchParams.toString()}`,
        { headers },
      );
      if (searchResp.ok) {
        const list = (await searchResp.json().catch(() => [])) as LrclibRecord[];
        chosen = pickBestFromList(list) || chosen;
      }
    }

    // Fallback 2: free-text Unicode query (helps Romanized/multi-script titles in Japanese, Korean, Hindi, Arabic, etc.)
    if (!chosen || (!chosen.syncedLyrics && !chosen.instrumental)) {
      const cleanTitle = title.replace(/\s*[\(\[][^\)\]]*[\)\]]\s*/g, ' ').trim() || title;
      const qParams = new URLSearchParams({
        q: `${cleanTitle} ${primaryArtist}`,
      });
      const qResp = await fetchWithTimeout(`${LRCLIB_BASE}/search?${qParams.toString()}`, {
        headers,
      });
      if (qResp.ok) {
        const list = (await qResp.json().catch(() => [])) as LrclibRecord[];
        const picked = pickBestFromList(list);
        if (picked && (picked.syncedLyrics || !chosen)) {
          chosen = picked;
        }
      }
    }

    const result = !chosen
      ? { status: 'not_found', syncedLyrics: null, plainLyrics: null, instrumental: false }
      : chosen.instrumental
        ? { status: 'instrumental', syncedLyrics: null, plainLyrics: null, instrumental: true }
        : chosen.syncedLyrics && chosen.syncedLyrics.trim().length > 0
          ? {
              status: 'synced',
              syncedLyrics: chosen.syncedLyrics,
              plainLyrics: chosen.plainLyrics ?? null,
              instrumental: false,
            }
          : chosen.plainLyrics && chosen.plainLyrics.trim().length > 0
            ? {
                status: 'unsynced',
                syncedLyrics: null,
                plainLyrics: chosen.plainLyrics,
                instrumental: false,
              }
            : { status: 'not_found', syncedLyrics: null, plainLyrics: null, instrumental: false };

    setCachedLyrics(cacheKey, result);
    res.json(result);
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    res.status(isAbort ? 408 : 500).json({
      error: isAbort ? 'Lyrics lookup timed out.' : 'Unable to reach LRCLIB.',
    });
  }
});

// --- Per-user Track Timing Offsets ---

app.get('/api/offsets/:trackId', (req: Request, res: Response) => {
  const trackId = String(req.params['trackId'] || '').trim();
  if (!trackId) {
    res.status(400).json({ error: 'Invalid trackId' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  res.json({ trackId, offsetMs: getTrackOffset(session.userId, trackId) });
});

app.put('/api/offsets/:trackId', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const trackId = String(req.params['trackId'] || '').trim();
  const offsetMs = Number(req.body?.offsetMs);
  if (!trackId || !Number.isFinite(offsetMs)) {
    res.status(400).json({ error: 'Valid trackId and numeric offsetMs are required.' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const saved = setTrackOffset(session.userId, trackId, offsetMs);
  res.json({ trackId, offsetMs: saved });
});

// --- Vite dev middleware / production static serving ---

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Lyric Stage server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
