import type { ThemeId, ThemePair } from './types';

export const STATIC_THEMES: Record<Exclude<ThemeId, 'album'>, ThemePair> = {
  'maroon-pink': {
    id: 'maroon-pink',
    label: 'Maroon / Pink',
    bg: '#1F0004',
    fg: '#AA8C96',
  },
  'ink-cream': {
    id: 'ink-cream',
    label: 'Ink / Cream',
    bg: '#0E0E10',
    fg: '#F2ECE1',
  },
  'navy-sky': {
    id: 'navy-sky',
    label: 'Navy / Sky',
    bg: '#0A1628',
    fg: '#96C0E6',
  },
  doom: {
    id: 'doom',
    label: 'Doom',
    bg: '#030B05',
    fg: '#6BFF8A',
  },
  sentry: {
    id: 'sentry',
    label: 'Sentry',
    bg: '#0C0903',
    fg: '#FFE37A',
  },
};

export const THEME_ORDER: ThemeId[] = ['maroon-pink', 'ink-cream', 'navy-sky', 'album'];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [rs, gs, bs] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexToRgb(hexA));
  const lb = relativeLuminance(hexToRgb(hexB));
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3) * 255, hue2rgb(p, q, h) * 255, hue2rgb(p, q, h - 1 / 3) * 255];
}

function enforceContrastPair(rawBg: [number, number, number], rawFg: [number, number, number]): ThemePair {
  let [hBg, sBg, lBg] = rgbToHsl(rawBg[0], rawBg[1], rawBg[2]);
  let [hFg, sFg, lFg] = rgbToHsl(rawFg[0], rawFg[1], rawFg[2]);

  // Keep aesthetic deep flat ground with muted pastel/warm ink
  lBg = Math.min(0.14, Math.max(0.05, lBg));
  sBg = Math.min(0.68, Math.max(0.28, sBg));
  lFg = Math.max(0.66, Math.min(0.92, lFg));
  sFg = Math.min(0.45, Math.max(0.14, sFg));

  let bgHex = rgbToHex(...hslToRgb(hBg, sBg, lBg));
  let fgHex = rgbToHex(...hslToRgb(hFg, sFg, lFg));

  for (let i = 0; i < 12 && contrastRatio(bgHex, fgHex) < 4.5; i++) {
    lBg = Math.max(0.03, lBg - 0.015);
    lFg = Math.min(0.96, lFg + 0.025);
    bgHex = rgbToHex(...hslToRgb(hBg, sBg, lBg));
    fgHex = rgbToHex(...hslToRgb(hFg, sFg, lFg));
  }

  if (contrastRatio(bgHex, fgHex) < 4.5) {
    return { ...STATIC_THEMES['maroon-pink'], id: 'album', label: 'Album' };
  }

  return {
    id: 'album',
    label: 'Album',
    bg: bgHex,
    fg: fgHex,
  };
}

export async function extractAlbumTheme(coverUrl: string | null): Promise<ThemePair> {
  if (!coverUrl) {
    return { ...STATIC_THEMES['maroon-pink'], id: 'album', label: 'Album' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ ...STATIC_THEMES['maroon-pink'], id: 'album', label: 'Album' });
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let darkSum: [number, number, number] = [0, 0, 0];
        let darkCount = 0;
        let brightSum: [number, number, number] = [0, 0, 0];
        let brightCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          if (lum < 110) {
            darkSum = [darkSum[0] + r, darkSum[1] + g, darkSum[2] + b];
            darkCount++;
          } else {
            brightSum = [brightSum[0] + r, brightSum[1] + g, brightSum[2] + b];
            brightCount++;
          }
        }

        const avgDark: [number, number, number] =
          darkCount > 0 ? [darkSum[0] / darkCount, darkSum[1] / darkCount, darkSum[2] / darkCount] : [31, 0, 4];
        const avgBright: [number, number, number] =
          brightCount > 0
            ? [brightSum[0] / brightCount, brightSum[1] / brightCount, brightSum[2] / brightCount]
            : [195, 175, 182];

        resolve(enforceContrastPair(avgDark, avgBright));
      } catch {
        resolve({ ...STATIC_THEMES['maroon-pink'], id: 'album', label: 'Album' });
      }
    };
    img.onerror = () => resolve({ ...STATIC_THEMES['maroon-pink'], id: 'album', label: 'Album' });
    img.src = coverUrl;
  });
}

export function resolveThemePair(themeId: ThemeId, albumTheme: ThemePair | null): ThemePair {
  if (themeId === 'album' && albumTheme) return albumTheme;
  if (themeId === 'album') return { ...STATIC_THEMES['maroon-pink'], id: 'album', label: 'Album' };
  return STATIC_THEMES[themeId];
}
