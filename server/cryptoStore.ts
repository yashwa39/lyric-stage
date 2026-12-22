import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface EncryptedBlob {
  iv: string;
  tag: string;
  data: string;
}

export interface SpotifyUserProfile {
  id: string;
  displayName: string;
  product?: string;
  imageUrl?: string | null;
}

export interface StoredSession {
  userId: string;
  user: SpotifyUserProfile;
  accessTokenEnc: EncryptedBlob;
  refreshTokenEnc: EncryptedBlob;
  expiresAt: number; // epoch ms when access token expires
  sessionExpiresAt: number; // epoch ms when session expires
  reconnectRequired?: boolean;
}

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_SESSIONS = 2000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const OFFSETS_FILE = path.join(DATA_DIR, 'offsets.json');

const globalStore = globalThis as typeof globalThis & {
  __lyricStageKey?: Buffer;
  __lyricStageSessions?: Map<string, StoredSession>;
  __lyricStageOffsets?: Record<string, Record<string, number>>;
};

function getEncryptionKey(): Buffer {
  if (globalStore.__lyricStageKey) return globalStore.__lyricStageKey;
  const envKey = process.env['TOKEN_ENCRYPTION_KEY']?.trim();
  if (envKey && /^[0-9a-fA-F]{64}$/.test(envKey)) {
    globalStore.__lyricStageKey = Buffer.from(envKey, 'hex');
  } else if (envKey) {
    globalStore.__lyricStageKey = crypto.createHash('sha256').update(envKey, 'utf8').digest();
  } else {
    globalStore.__lyricStageKey = crypto.randomBytes(32);
  }
  return globalStore.__lyricStageKey;
}

export function encryptToken(plaintext: string): EncryptedBlob {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptToken(blob: EncryptedBlob): string {
  const key = getEncryptionKey();
  const iv = Buffer.from(blob.iv, 'base64');
  const tag = Buffer.from(blob.tag, 'base64');
  const data = Buffer.from(blob.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

const sessions = (globalStore.__lyricStageSessions ??= new Map<string, StoredSession>());

export function saveSession(
  sessionId: string,
  user: SpotifyUserProfile,
  accessToken: string,
  refreshToken: string,
  expiresInSec: number,
): StoredSession {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.sessionExpiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
  const entry: StoredSession = {
    userId: user.id,
    user,
    accessTokenEnc: encryptToken(accessToken),
    refreshTokenEnc: encryptToken(refreshToken),
    expiresAt: now + Math.max(60, expiresInSec) * 1000,
    sessionExpiresAt: now + SESSION_TTL_MS,
    reconnectRequired: false,
  };
  sessions.set(sessionId, entry);
  return entry;
}

export function updateSessionTokens(
  sessionId: string,
  accessToken: string,
  expiresInSec: number,
  newRefreshToken?: string,
): StoredSession | null {
  const existing = sessions.get(sessionId);
  if (!existing) return null;
  existing.accessTokenEnc = encryptToken(accessToken);
  if (newRefreshToken) {
    existing.refreshTokenEnc = encryptToken(newRefreshToken);
  }
  existing.expiresAt = Date.now() + Math.max(60, expiresInSec) * 1000;
  existing.reconnectRequired = false;
  return existing;
}

export function getSession(sessionId: string | undefined): StoredSession | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.sessionExpiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

function loadOffsets(): Record<string, Record<string, number>> {
  if (globalStore.__lyricStageOffsets) return globalStore.__lyricStageOffsets;
  try {
    if (fs.existsSync(OFFSETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(OFFSETS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        globalStore.__lyricStageOffsets = parsed as Record<string, Record<string, number>>;
        return globalStore.__lyricStageOffsets;
      }
    }
  } catch {
    // Ignore unreadable cache file and start fresh
  }
  globalStore.__lyricStageOffsets = {};
  return globalStore.__lyricStageOffsets;
}

function persistOffsets(map: Record<string, Record<string, number>>): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${OFFSETS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(map, null, 2), 'utf8');
    fs.renameSync(tmp, OFFSETS_FILE);
  } catch {
    // Non-fatal in read-only containers; in-memory store stays active
  }
}

export function getTrackOffset(userId: string, trackId: string): number {
  const all = loadOffsets();
  const val = all[userId]?.[trackId];
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

export function setTrackOffset(userId: string, trackId: string, offsetMs: number): number {
  const clamped = Math.max(-30000, Math.min(30000, Math.round(offsetMs)));
  const all = loadOffsets();
  if (!all[userId]) all[userId] = {};
  all[userId][trackId] = clamped;
  persistOffsets(all);
  return clamped;
}
