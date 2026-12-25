// Multi-scale lighting-invariant visual matcher using Auto-Leveled Sliding-Window
// Normalized Cross-Correlation (NCC) + Perceptual dHash.
//
// - 'doom':   emerald-teal painted aura + inked figure -> "FOR I AM DOOM" + ALL CAPS
// - 'sentry': black-ink pen sketch on paper (flowing hair, right shadow, collar bars)
//             -> "THE SENTRY" + Do I Wanna Know?
//
// Works across varying webcam lighting, exposure, mirroring, hand framing, and direct uploads.

export type VisualTriggerId = 'doom' | 'sentry';

export const DOOM_ART_URL = '/assets/aistudio/WhatsApp_Image_2026-12-25_at_18.17.22_36b04d80.jpeg';
export const DOOM_REFERENCE_URL =
  '/assets/aistudio/WhatsApp_Image_2026-12-25_at_18.17.22__1__15091d7c.jpeg';

export const SENTRY_ART_URL = '/assets/aistudio/WhatsApp_Image_2026-12-25_at_18.35.40_7556e631.jpeg';
export const SENTRY_REFERENCE_URL =
  '/assets/aistudio/WhatsApp_Image_2026-12-25_at_18.35.40__1__9871b3fa.jpeg';

const T_SIZE = 16; // Template resolution (16x16 = 256 samples, fast & expressive)
const F_SIZE = 32; // Candidate frame buffer for sliding-window search
const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };
const DOOM_REF_CROP = { x: 0.0, y: 0.14, w: 0.88, h: 0.64 };
const SENTRY_REF_CROP = { x: 0.17, y: 0.02, w: 0.59, h: 0.96 };

interface TemplateRef {
  lumNorm: Float32Array; // zero-mean, unit-norm 16x16 luminance vector
  lumNormMirrored: Float32Array;
  tealNorm: Float32Array; // zero-mean, unit-norm 16x16 teal mask vector
  tealNormMirrored: Float32Array;
  dHash: Uint8Array; // 64-bit perceptual difference hash
}

export interface DoomMatchResult {
  trigger: VisualTriggerId | null;
  score: number; // 0..100
  matched: boolean;
  tealMatch: number;
  layoutMatch: number;
  edgeMatch: number;
  tealRatio: number;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    switch (max) {
      case rn:
        h = ((gn - bn) / d) % 6;
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

function isDoomTeal(h: number, s: number, v: number): boolean {
  return h >= 126 && h <= 198 && s >= 0.2 && v >= 0.14 && v <= 0.96;
}

// Convert raw array to zero-mean, unit-norm vector for ultra-fast dot-product NCC
function normalizeVec(arr: Float32Array): Float32Array {
  const n = arr.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += arr[i];
  mean /= n;
  const out = new Float32Array(n);
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const v = arr[i] - mean;
    out[i] = v;
    sq += v * v;
  }
  const norm = Math.sqrt(sq);
  if (norm > 1e-6) {
    for (let i = 0; i < n; i++) out[i] /= norm;
  }
  return out;
}

function mirrorGrid(src: Float32Array, size: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      out[y * size + (size - 1 - x)] = src[y * size + x];
    }
  }
  return out;
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function computeDHash(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): Uint8Array {
  const c = document.createElement('canvas');
  c.width = 9;
  c.height = 8;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const bits = new Uint8Array(64);
  if (!ctx) return bits;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);
  const lum = (x: number, y: number) => {
    const i = (y * 9 + x) * 4;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  let k = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits[k++] = lum(x, y) < lum(x + 1, y) ? 1 : 0;
    }
  }
  return bits;
}

function rawHashMatch(a: Uint8Array, b: Uint8Array): number {
  let same = 0;
  for (let i = 0; i < 64; i++) {
    if (a[i] === b[i]) same++;
  }
  return same / 64;
}

function mirrorDHash(bits: Uint8Array): Uint8Array {
  const out = new Uint8Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      out[y * 8 + (7 - x)] = bits[y * 8 + x] ? 0 : 1;
    }
  }
  return out;
}

// Auto-levels contrast stretch [p5..p95] -> [0..1] so dark rooms & bright glare still match!
function autoLevel(arr: Float32Array): { stretched: Float32Array; contrast: number } {
  const sorted = Array.from(arr).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.05)];
  const hi = sorted[Math.floor(sorted.length * 0.95)];
  const range = Math.max(0.01, hi - lo);
  const stretched = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    stretched[i] = Math.max(0, Math.min(1, (arr[i] - lo) / range));
  }
  return { stretched, contrast: hi - lo };
}

function sampleRegion(
  source: HTMLImageElement | HTMLVideoElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  outSize: number,
): { lum: Float32Array; teal: Float32Array; tealRatio: number; contrast: number } {
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const n = outSize * outSize;
  if (!ctx) {
    return { lum: new Float32Array(n), teal: new Float32Array(n), tealRatio: 0, contrast: 0 };
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outSize, outSize);
  const { data } = ctx.getImageData(0, 0, outSize, outSize);
  const rawLum = new Float32Array(n);
  const teal = new Float32Array(n);
  let tealCount = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    rawLum[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const [h, s, v] = rgbToHsv(r, g, b);
    if (isDoomTeal(h, s, v)) {
      teal[i] = 1;
      tealCount++;
    }
  }
  const { stretched, contrast } = autoLevel(rawLum);
  return { lum: stretched, teal, tealRatio: tealCount / n, contrast };
}

function loadTemplate(
  url: string,
  crop: { x: number; y: number; w: number; h: number },
): Promise<TemplateRef> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const sx = Math.floor(img.naturalWidth * crop.x);
      const sy = Math.floor(img.naturalHeight * crop.y);
      const sw = Math.floor(img.naturalWidth * crop.w);
      const sh = Math.floor(img.naturalHeight * crop.h);
      const reg = sampleRegion(img, sx, sy, sw, sh, T_SIZE);
      const lumNorm = normalizeVec(reg.lum);
      const tealNorm = normalizeVec(reg.teal);
      resolve({
        lumNorm,
        lumNormMirrored: normalizeVec(mirrorGrid(reg.lum, T_SIZE)),
        tealNorm,
        tealNormMirrored: normalizeVec(mirrorGrid(reg.teal, T_SIZE)),
        dHash: computeDHash(img, sx, sy, sw, sh),
      });
    };
    img.onerror = () => reject(new Error(`Could not load reference image: ${url}`));
    img.src = url;
  });
}

let refCachePromise: Promise<{
  doomFull: TemplateRef;
  doomCrop: TemplateRef;
  sentryFull: TemplateRef;
  sentryCrop: TemplateRef;
}> | null = null;

function loadAllReferences() {
  if (refCachePromise) return refCachePromise;
  refCachePromise = Promise.all([
    loadTemplate(DOOM_REFERENCE_URL, FULL_CROP),
    loadTemplate(DOOM_REFERENCE_URL, DOOM_REF_CROP),
    loadTemplate(SENTRY_REFERENCE_URL, FULL_CROP),
    loadTemplate(SENTRY_REFERENCE_URL, SENTRY_REF_CROP),
  ])
    .then(([doomFull, doomCrop, sentryFull, sentryCrop]) => ({
      doomFull,
      doomCrop,
      sentryFull,
      sentryCrop,
    }))
    .catch((err) => {
      refCachePromise = null;
      throw err;
    });
  return refCachePromise;
}

// Extract a 16x16 sub-window from a 32x32 frame using nearest-bilinear sampling
function extractPatch16(
  src: Float32Array,
  srcSize: number,
  ox: number,
  oy: number,
  winW: number,
  winH: number,
): Float32Array {
  const out = new Float32Array(T_SIZE * T_SIZE);
  for (let y = 0; y < T_SIZE; y++) {
    const sy = Math.min(srcSize - 1, Math.max(0, Math.round(oy + (y / (T_SIZE - 1)) * (winH - 1))));
    for (let x = 0; x < T_SIZE; x++) {
      const sx = Math.min(srcSize - 1, Math.max(0, Math.round(ox + (x / (T_SIZE - 1)) * (winW - 1))));
      out[y * T_SIZE + x] = src[sy * srcSize + sx];
    }
  }
  return out;
}

function patchTealRatio(teal: Float32Array): number {
  let s = 0;
  for (let i = 0; i < teal.length; i++) s += teal[i];
  return s / teal.length;
}

function patchContrastStd(lum: Float32Array): number {
  let m = 0;
  for (let i = 0; i < lum.length; i++) m += lum[i];
  m /= lum.length;
  let sq = 0;
  for (let i = 0; i < lum.length; i++) {
    const d = lum[i] - m;
    sq += d * d;
  }
  return Math.sqrt(sq / lum.length);
}

// Convert raw NCC (0..1) into a readable 0..100 UI confidence percentage
function nccToPercent(ncc: number, threshold: number): number {
  if (ncc <= 0) return 0;
  if (ncc >= threshold) {
    return Math.round(Math.min(100, 68 + ((ncc - threshold) / (1 - threshold)) * 32));
  }
  return Math.round((ncc / threshold) * 67);
}

export async function matchElementAgainstDoomRef(
  source: HTMLImageElement | HTMLVideoElement,
  isWebcam = false,
): Promise<DoomMatchResult> {
  const refs = await loadAllReferences();
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (w < 8 || h < 8) {
    return { trigger: null, score: 0, matched: false, tealMatch: 0, layoutMatch: 0, edgeMatch: 0, tealRatio: 0 };
  }

  // 1. Check full-frame direct match first (instant for uploaded photos or screen-to-camera)
  const fullReg = sampleRegion(source, 0, 0, w, h, T_SIZE);
  const fullLumNorm = normalizeVec(fullReg.lum);
  const fullTealNorm = normalizeVec(fullReg.teal);
  const fullHash = computeDHash(source, 0, 0, w, h);

  const sentryFullNcc = Math.max(
    dot(fullLumNorm, refs.sentryFull.lumNorm),
    dot(fullLumNorm, refs.sentryFull.lumNormMirrored),
  );
  const sentryFullHash = Math.max(
    rawHashMatch(fullHash, refs.sentryFull.dHash),
    rawHashMatch(fullHash, mirrorDHash(refs.sentryFull.dHash)),
  );
  if (
    fullReg.tealRatio < 0.11 &&
    (sentryFullNcc >= 0.7 || (sentryFullHash >= 0.84 && sentryFullNcc >= 0.54))
  ) {
    return {
      trigger: 'sentry',
      score: Math.round(Math.min(100, Math.max(sentryFullNcc, sentryFullHash) * 102)),
      matched: true,
      tealMatch: 100,
      layoutMatch: Math.round(Math.max(0, sentryFullNcc) * 100),
      edgeMatch: Math.round(sentryFullHash * 100),
      tealRatio: fullReg.tealRatio,
    };
  }

  const doomFullNcc = Math.max(
    dot(fullLumNorm, refs.doomFull.lumNorm),
    dot(fullLumNorm, refs.doomFull.lumNormMirrored),
  );
  const doomFullTealNcc = Math.max(
    dot(fullTealNorm, refs.doomFull.tealNorm),
    dot(fullTealNorm, refs.doomFull.tealNormMirrored),
  );
  const doomFullHash = Math.max(
    rawHashMatch(fullHash, refs.doomFull.dHash),
    rawHashMatch(fullHash, mirrorDHash(refs.doomFull.dHash)),
  );
  if (
    fullReg.tealRatio >= 0.09 &&
    (doomFullHash >= 0.82 || (doomFullNcc >= 0.64 && doomFullTealNcc >= 0.44))
  ) {
    return {
      trigger: 'doom',
      score: Math.round(Math.min(100, Math.max(doomFullNcc, doomFullHash) * 102)),
      matched: true,
      tealMatch: Math.round(Math.max(0, doomFullTealNcc) * 100),
      layoutMatch: Math.round(Math.max(0, doomFullNcc) * 100),
      edgeMatch: Math.round(doomFullHash * 100),
      tealRatio: fullReg.tealRatio,
    };
  }

  // 2. Multi-scale sliding-window search over a 32x32 frame (handles webcam position, distance & tilt!)
  const frame = sampleRegion(source, 0, 0, w, h, F_SIZE);
  // Ignore blank/lens-covered cameras
  if (frame.contrast < 0.22) {
    return { trigger: null, score: 0, matched: false, tealMatch: 0, layoutMatch: 0, edgeMatch: 0, tealRatio: 0 };
  }

  const scales = isWebcam ? [1.0, 0.82, 0.66, 0.52] : [1.0, 0.8, 0.64];
  const sentryThreshold = isWebcam ? 0.58 : 0.52;
  const doomThreshold = isWebcam ? 0.55 : 0.5;

  let bestSentry = 0;
  let bestSentryTeal = 0;
  let bestDoom = 0;
  let bestDoomTeal = 0;
  let bestDoomLum = 0;

  for (const s of scales) {
    const win = Math.round(F_SIZE * s);
    const maxOffset = F_SIZE - win;
    const step = maxOffset === 0 ? 1 : Math.max(2, Math.floor(maxOffset / 3));

    for (let oy = 0; oy <= maxOffset; oy += step) {
      for (let ox = 0; ox <= maxOffset; ox += step) {
        const lumPatch = extractPatch16(frame.lum, F_SIZE, ox, oy, win, win);
        // Require real visual detail inside the window (reject blank walls/shadows)
        if (patchContrastStd(lumPatch) < 0.18) continue;

        const tealPatch = extractPatch16(frame.teal, F_SIZE, ox, oy, win, win);
        const tRatio = patchTealRatio(tealPatch);
        const lumN = normalizeVec(lumPatch);

        // Sentry candidate (monochrome/low-teal inked sketch)
        if (tRatio < 0.1) {
          const sNcc = Math.max(
            dot(lumN, refs.sentryCrop.lumNorm),
            dot(lumN, refs.sentryCrop.lumNormMirrored),
          );
          if (sNcc > bestSentry) {
            bestSentry = sNcc;
            bestSentryTeal = tRatio;
          }
        }

        // Doom candidate (distinct emerald-teal painted aura)
        if (tRatio >= 0.08) {
          const tealN = normalizeVec(tealPatch);
          const dLum = Math.max(
            dot(lumN, refs.doomCrop.lumNorm),
            dot(lumN, refs.doomCrop.lumNormMirrored),
          );
          const dTeal = Math.max(
            dot(tealN, refs.doomCrop.tealNorm),
            dot(tealN, refs.doomCrop.tealNormMirrored),
          );
          const dCombined = dLum * 0.56 + dTeal * 0.44;
          if (dCombined > bestDoom) {
            bestDoom = dCombined;
            bestDoomLum = dLum;
            bestDoomTeal = dTeal;
          }
        }
      }
    }
  }

  const sentryMatched = bestSentry >= sentryThreshold;
  const doomMatched = bestDoom >= doomThreshold && (bestDoomLum >= 0.42 || bestDoomTeal >= 0.44);

  const sentryPct = nccToPercent(bestSentry, sentryThreshold);
  const doomPct = nccToPercent(bestDoom, doomThreshold);

  if (doomMatched && (!sentryMatched || bestDoom >= bestSentry)) {
    return {
      trigger: 'doom',
      score: doomPct,
      matched: true,
      tealMatch: Math.round(Math.max(0, bestDoomTeal) * 100),
      layoutMatch: Math.round(Math.max(0, bestDoomLum) * 100),
      edgeMatch: doomPct,
      tealRatio: fullReg.tealRatio,
    };
  }

  if (sentryMatched) {
    return {
      trigger: 'sentry',
      score: sentryPct,
      matched: true,
      tealMatch: 100,
      layoutMatch: sentryPct,
      edgeMatch: sentryPct,
      tealRatio: bestSentryTeal,
    };
  }

  // Return best near-match signal so the UI bar gives helpful live feedback
  if (doomPct > sentryPct) {
    return {
      trigger: 'doom',
      score: doomPct,
      matched: false,
      tealMatch: Math.round(Math.max(0, bestDoomTeal) * 100),
      layoutMatch: Math.round(Math.max(0, bestDoomLum) * 100),
      edgeMatch: doomPct,
      tealRatio: fullReg.tealRatio,
    };
  }

  return {
    trigger: 'sentry',
    score: sentryPct,
    matched: false,
    tealMatch: 100,
    layoutMatch: sentryPct,
    edgeMatch: sentryPct,
    tealRatio: bestSentryTeal,
  };
}

// Synthesize an ominous comic-book villain brass/sub sting when "FOR I AM DOOM" erupts.
export function playDoomStinger(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.24, now + 0.08);
    master.gain.exponentialRampToValueAtTime(0.12, now + 1.1);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
    master.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(180, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.32);
    filter.frequency.exponentialRampToValueAtTime(260, now + 2.6);
    filter.Q.setValueAtTime(3.2, now);
    filter.connect(master);

    const freqs = [36.71, 55.0, 73.42, 87.31];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(f * (idx === 2 ? 0.996 : 1), now);
      osc.detune.setValueAtTime(idx % 2 === 0 ? -6 : 6, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(idx === 0 ? 0.75 : 0.28, now);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + 2.9);
    });

    window.setTimeout(() => ctx.close().catch(() => {}), 3100);
  } catch {
    // Autoplay audio blocked
  }
}

// Synthesize a radiant, heavenly golden choir/sunburst chord when "THE SENTRY" arrives.
export function playSentryStinger(): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.22, now + 0.28);
    master.gain.exponentialRampToValueAtTime(0.11, now + 1.5);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 3.1);
    master.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(3400, now + 0.6);
    filter.frequency.exponentialRampToValueAtTime(980, now + 3.0);
    filter.Q.setValueAtTime(1.2, now);
    filter.connect(master);

    const freqs = [73.42, 146.83, 220.0, 293.66, 369.99, 440.0, 659.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx < 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime((idx - 3) * 3.5, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.22, now);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now + idx * 0.03);
      osc.stop(now + 3.2);
    });

    window.setTimeout(() => ctx.close().catch(() => {}), 3300);
  } catch {
    // Autoplay audio blocked
  }
}
