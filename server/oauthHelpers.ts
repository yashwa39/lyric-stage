import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;

interface PendingStateEntry {
  nonceHash: string;
  mode: 'popup' | 'redirect';
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __lyricStagePendingStates?: Map<string, PendingStateEntry>;
};

const pendingStates = (globalStore.__lyricStagePendingStates ??= new Map<string, PendingStateEntry>());

export const STATE_COOKIE_NAME = 'lyricstage_oauth_nonce';
export const SESSION_COOKIE_NAME = 'lyricstage_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(mode: 'popup' | 'redirect' = 'popup'): {
  state: string;
  nonce: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    mode,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; mode: 'popup' | 'redirect' } {
  if (!incomingState || !cookieNonce) return { valid: false, mode: 'popup' };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, mode: 'popup' };
  pendingStates.delete(incomingState); // single-use
  if (entry.expiresAt <= Date.now()) return { valid: false, mode: entry.mode };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const valid =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return { valid, mode: entry.mode };
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const heading = success ? 'Spotify connected' : 'Connection failed';
  const sub = success
    ? 'Returning to Lyric Stage.'
    : errorMessage || 'Close this window and try connecting again.';
  const safeSub = sub
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Lyric Stage — ${heading}</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #1F0004;
        color: #AA8C96;
        font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
        text-align: center;
        padding: 24px;
      }
      h1 { font-size: 28px; margin: 0 0 8px; font-weight: 600; letter-spacing: -0.02em; }
      p { font-size: 14px; margin: 0; opacity: 0.85; }
    </style>
  </head>
  <body>
    <main>
      <h1>${heading}</h1>
      <p>${safeSub}</p>
    </main>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else if (msg.type === 'OAUTH_AUTH_SUCCESS') {
          window.location.href = '/stage';
        }
      })();
    </script>
  </body>
</html>`;
}
