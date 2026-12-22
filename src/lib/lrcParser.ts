import type { LayoutVariant, ParsedLine, WordTiming } from './types';

const STOPWORDS = new Set([
  // English
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when',
  'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into',
  'through', 'during', 'before', 'after', 'above', 'below', 'to', 'from',
  'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
  'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should', 'can',
  'could', 'may', 'might', 'must', 'i', 'me', 'my', 'we', 'us', 'our',
  'you', 'your', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'they',
  'them', 'their', 'this', 'that', 'these', 'those', 'of', 'so', 'no', 'not',
  'as', 'just', 'like', 'all', 'oh', 'la', 'na', 'yeah', 'ooh', 'ah',
  // Common Spanish / French / Portuguese / German short function words
  'el', 'la', 'los', 'las', 'un', 'una', 'de', 'del', 'en', 'y', 'que',
  'le', 'les', 'des', 'du', 'et', 'ou', 'je', 'tu', 'il', 'elle', 'nous',
  'o', 'os', 'um', 'uma', 'do', 'da', 'em', 'der', 'die', 'das', 'und', 'ich',
]);

const MAX_ANIMATED_SPAN_MS = 6000;
const TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const META_RE = /^\[(ti|ar|al|by|offset|re|ve|length):/i;

// Unicode script detectors
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const NO_SPACE_SCRIPT_RE =
  /[\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u1780-\u17FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const COMPLEX_SCRIPT_RE =
  /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u109F\u1780-\u17FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uFB1D-\uFEFC]/;
const WIDE_SCRIPT_RE =
  /[\u3000-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\u0E00-\u0E7F]/;

// Keep Unicode letters, numbers, combining marks (Indic matras, Arabic diacritics, accents), and apostrophes
const EDGE_PUNCT_RE = /^[^\p{L}\p{N}\p{M}'’]+|[^\p{L}\p{N}\p{M}'’]+$/gu;
const HAS_WORD_CONTENT_RE = /[\p{L}\p{N}]/u;

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function cleanWord(raw: string): string {
  return raw.replace(EDGE_PUNCT_RE, '').toLocaleLowerCase();
}

function countGraphemes(text: string): number {
  if (!text) return 0;
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (loc?: string, opts?: { granularity: 'grapheme' }) => { segment: (s: string) => Iterable<unknown> } }).Segmenter;
    if (Seg) {
      let count = 0;
      for (const _ of new Seg(undefined, { granularity: 'grapheme' }).segment(text)) {
        count++;
      }
      return count;
    }
  } catch {
    // Fallback below
  }
  return Array.from(text).length;
}

function detectLocaleForSegmentation(text: string): string {
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(text)) return 'zh';
  if (/[\u0E00-\u0E7F]/.test(text)) return 'th';
  if (/[\u0E80-\u0EFF]/.test(text)) return 'lo';
  if (/[\u1780-\u17FF]/.test(text)) return 'km';
  if (/[\u1000-\u109F]/.test(text)) return 'my';
  return 'und';
}

/**
 * Splits a lyric line into natural words across ALL languages.
 * Uses whitespace for spaced scripts (Latin, Cyrillic, Arabic, Devanagari, Korean, etc.)
 * and Intl.Segmenter word boundaries for unspaced scripts (Chinese, Japanese, Thai, Lao, Khmer, Myanmar).
 */
function tokenizeLine(rawText: string): string[] {
  const normalized = rawText.normalize('NFC').trim();
  if (!normalized) return [];

  // For scripts written without spaces (e.g. Japanese, Chinese, Thai)
  if (NO_SPACE_SCRIPT_RE.test(normalized) && !/\s/.test(normalized)) {
    try {
      const Seg = (
        Intl as unknown as {
          Segmenter?: new (
            loc?: string,
            opts?: { granularity: 'word' },
          ) => {
            segment: (s: string) => Iterable<{ segment: string; isWordLike?: boolean }>;
          };
        }
      ).Segmenter;
      if (Seg) {
        const segmenter = new Seg(detectLocaleForSegmentation(normalized), {
          granularity: 'word',
        });
        const tokens: string[] = [];
        let pendingPunct = '';
        for (const part of segmenter.segment(normalized)) {
          const chunk = part.segment.trim();
          if (!chunk) continue;
          if (!HAS_WORD_CONTENT_RE.test(chunk)) {
            if (tokens.length > 0) {
              tokens[tokens.length - 1] += chunk;
            } else {
              pendingPunct += chunk;
            }
          } else {
            tokens.push(pendingPunct + chunk);
            pendingPunct = '';
          }
        }
        if (pendingPunct && tokens.length > 0) {
          tokens[tokens.length - 1] += pendingPunct;
        }
        if (tokens.length > 0) return tokens;
      }
    } catch {
      // Fallback below
    }
    // Fallback chunking if Intl.Segmenter is unavailable
    const chars = Array.from(normalized);
    const chunks: string[] = [];
    for (let i = 0; i < chars.length; i += 2) {
      chunks.push(chars.slice(i, i + 2).join(''));
    }
    return chunks;
  }

  // Whitespace-separated lines (still run Segmenter on individual long unspaced CJK/Thai tokens in mixed-language lines)
  const rough = normalized.split(/\s+/).filter(Boolean);
  if (!NO_SPACE_SCRIPT_RE.test(normalized)) return rough;
  return rough.flatMap((token) =>
    NO_SPACE_SCRIPT_RE.test(token) && countGraphemes(token) > 4 ? tokenizeLine(token) : [token],
  );
}

function findKeyWordIndex(words: string[]): number {
  if (words.length === 0) return 0;
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < words.length; i++) {
    const cleaned = cleanWord(words[i]);
    if (!cleaned) continue;
    const isStop = STOPWORDS.has(cleaned);
    const len = countGraphemes(cleaned);
    const score = (isStop ? 0 : 100) + len + i * 0.01;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function pickLayout(
  text: string,
  words: string[],
  index: number,
  seed: number,
  prevLayout: LayoutVariant | null,
  isWideScript: boolean,
): LayoutVariant {
  let candidate: LayoutVariant;

  const glyphLen = countGraphemes(text);
  if (words.length === 1 || (words.length <= 2 && glyphLen <= (isWideScript ? 6 : 12))) {
    candidate = 1;
  } else {
    const h = hashString(`${seed}:${index}:${text}`);
    const pool: LayoutVariant[] =
      words.length >= 6
        ? [2, 3, 4, 5, 4, 3]
        : words.length >= 4
          ? [1, 2, 3, 4, 5]
          : [1, 2, 3, 5];
    candidate = pool[h % pool.length];
  }

  // Never repeat the same layout twice in a row
  if (prevLayout !== null && candidate === prevLayout) {
    const fallbackOrder: LayoutVariant[] = [2, 3, 5, 4, 1];
    candidate =
      fallbackOrder.find((l) => l !== prevLayout) ?? (((candidate % 5) + 1) as LayoutVariant);
  }

  return candidate;
}

function pickOrnament(
  index: number,
  layout: LayoutVariant,
  gapBeforeMs: number,
): 'none' | 'scallop' | 'sparks' {
  if (gapBeforeMs >= 4000) return 'sparks';
  if (layout === 1 && index % 3 === 1) return 'sparks';
  if (layout === 5 && index % 2 === 0) return 'scallop';
  if (index > 0 && index % 6 === 0) return 'scallop';
  return 'none';
}

export function parseLrc(
  lrcText: string,
  trackDurationMs = 180_000,
  seedKey = 'track',
): ParsedLine[] {
  if (!lrcText || !lrcText.trim()) return [];

  let offsetMs = 0;
  const rawEntries: Array<{ startMs: number; text: string }> = [];

  for (const rawLine of lrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (META_RE.test(trimmed)) {
      const offsetMatch = trimmed.match(/^\[offset:([+-]?\d+)\]/i);
      if (offsetMatch) {
        offsetMs = Number(offsetMatch[1]) || 0;
      }
      continue;
    }

    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    TIMESTAMP_RE.lastIndex = 0;
    while ((match = TIMESTAMP_RE.exec(trimmed)) !== null) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const fracStr = match[3] || '0';
      const fracMs =
        fracStr.length === 1
          ? Number(fracStr) * 100
          : fracStr.length === 2
            ? Number(fracStr) * 10
            : Number(fracStr.slice(0, 3));
      const ms = min * 60_000 + sec * 1000 + fracMs - offsetMs;
      timestamps.push(Math.max(0, ms));
    }

    if (timestamps.length === 0) continue;

    const lyricText = trimmed.replace(TIMESTAMP_RE, '').trim();
    for (const startMs of timestamps) {
      rawEntries.push({ startMs, text: lyricText });
    }
  }

  if (rawEntries.length === 0) return [];

  rawEntries.sort((a, b) => a.startMs - b.startMs);

  const seed = hashString(seedKey);
  const parsed: ParsedLine[] = [];
  let prevLayout: LayoutVariant | null = null;
  let prevEndMs = 0;

  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i];
    const nextEntry = rawEntries[i + 1];
    const rawText = entry.text.normalize('NFC').trim();

    if (!rawText) {
      prevEndMs = entry.startMs;
      continue;
    }

    const endMs = nextEntry
      ? Math.max(entry.startMs + 800, nextEntry.startMs)
      : Math.max(
          entry.startMs + 4000,
          trackDurationMs > entry.startMs ? trackDurationMs : entry.startMs + 5000,
        );

    const animSpan = Math.min(MAX_ANIMATED_SPAN_MS, Math.max(600, endMs - entry.startMs));
    const animEndMs = entry.startMs + animSpan;

    const tokenStrings = tokenizeLine(rawText);
    if (tokenStrings.length === 0) continue;

    const dir: 'ltr' | 'rtl' = RTL_RE.test(rawText) ? 'rtl' : 'ltr';
    const isComplexScript = COMPLEX_SCRIPT_RE.test(rawText);
    const isWideScript = WIDE_SCRIPT_RE.test(rawText);
    const keyWordIndex = findKeyWordIndex(tokenStrings);

    // Grapheme-weighted duration split (fair across Latin, CJK, Devanagari, Arabic, Hangul, etc.)
    const weights = tokenStrings.map((w) => {
      const cleaned = cleanWord(w);
      const base = Math.max(1, countGraphemes(cleaned || w));
      const wideBoost = WIDE_SCRIPT_RE.test(w) ? 1.35 : 1;
      return base * wideBoost + 0.8;
    });
    const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
    let cursorMs = entry.startMs;
    const words: WordTiming[] = tokenStrings.map((token, idx) => {
      const share = (weights[idx] / totalWeight) * (animSpan * 0.92);
      const wStart = cursorMs;
      const wEnd = wStart + share;
      cursorMs = wEnd;
      return {
        text: token,
        clean: cleanWord(token),
        startMs: wStart,
        endMs: wEnd,
        isKeyWord: idx === keyWordIndex,
      };
    });

    const gapBeforeMs =
      parsed.length === 0 ? entry.startMs : Math.max(0, entry.startMs - prevEndMs);
    const layout = pickLayout(rawText, tokenStrings, parsed.length, seed, prevLayout, isWideScript);
    const inverted = parsed.length % 2 === 1;
    const ornament = pickOrnament(parsed.length, layout, gapBeforeMs);

    parsed.push({
      index: parsed.length,
      startMs: entry.startMs,
      endMs,
      animEndMs,
      text: rawText,
      words,
      layout,
      keyWordIndex,
      inverted,
      ornament,
      gapBeforeMs,
      dir,
      isComplexScript,
      isWideScript,
    });

    prevLayout = layout;
    prevEndMs = Math.min(endMs, animEndMs);
  }

  return parsed;
}

export interface TimelinePosition {
  activeLine: ParsedLine | null;
  activeWordIndex: number;
  activeWordProgress: number; // 0..1 within active word
  inGapCountdown: boolean;
  gapRemainingMs: number;
  nextLine: ParsedLine | null;
  finished: boolean;
}

export function resolveTimeline(lines: ParsedLine[], timeMs: number): TimelinePosition {
  if (lines.length === 0) {
    return {
      activeLine: null,
      activeWordIndex: -1,
      activeWordProgress: 0,
      inGapCountdown: false,
      gapRemainingMs: 0,
      nextLine: null,
      finished: false,
    };
  }

  const first = lines[0];
  if (timeMs < first.startMs) {
    const rem = first.startMs - timeMs;
    return {
      activeLine: null,
      activeWordIndex: -1,
      activeWordProgress: 0,
      inGapCountdown: first.startMs >= 5000 || rem > 500,
      gapRemainingMs: rem,
      nextLine: first,
      finished: false,
    };
  }

  let lo = 0;
  let hi = lines.length - 1;
  let idx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startMs <= timeMs) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const line = lines[idx];
  const nextLine = lines[idx + 1] ?? null;

  if (nextLine) {
    const gapTotal = nextLine.startMs - line.animEndMs;
    if (gapTotal > 5000 && timeMs >= line.animEndMs + 1200 && timeMs < nextLine.startMs) {
      return {
        activeLine: null,
        activeWordIndex: -1,
        activeWordProgress: 0,
        inGapCountdown: true,
        gapRemainingMs: nextLine.startMs - timeMs,
        nextLine,
        finished: false,
      };
    }
  }

  let wordIdx = 0;
  let wordProgress = 1;
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i];
    if (timeMs >= w.startMs) {
      wordIdx = i;
      const span = Math.max(80, w.endMs - w.startMs);
      wordProgress = Math.min(1, Math.max(0, (timeMs - w.startMs) / span));
    } else {
      break;
    }
  }

  const finished = !nextLine && timeMs > line.endMs + 2500;

  return {
    activeLine: line,
    activeWordIndex: wordIdx,
    activeWordProgress: wordProgress,
    inGapCountdown: false,
    gapRemainingMs: 0,
    nextLine,
    finished,
  };
}
