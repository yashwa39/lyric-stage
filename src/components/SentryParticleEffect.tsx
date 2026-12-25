import React, { useEffect, useRef } from 'react';
import { SENTRY_ART_URL } from '../lib/doomMatcher';

interface SentryParticleEffectProps {
  active: boolean;
  /** Increment to fire a golden heavenly sunburst & lightning surge */
  burstKey?: number;
  /** True during the dramatic Sentry reveal sequence */
  introActive?: boolean;
  reducedMotion?: boolean;
}

interface GoldenParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  kind: 'mote' | 'star' | 'cloud' | 'ray';
  color: string;
  phase: number;
}

interface LightningBolt {
  points: Array<{ x: number; y: number }>;
  life: number;
  maxLife: number;
  width: number;
}

const GOLD_PALETTE = ['#F5C43D', '#FFE074', '#FFF0B3', '#FFFBE6', '#FFFFFF'];

export const SentryParticleEffect: React.FC<SentryParticleEffectProps> = ({
  active,
  burstKey = 0,
  introActive = false,
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spawnBurstRef = useRef<((count: number, bolts?: number) => void) | null>(null);
  const introRef = useRef(introActive);
  introRef.current = introActive;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    window.addEventListener('resize', resize);

    const vw = () => window.innerWidth;
    const vh = () => window.innerHeight;

    const particles: GoldenParticle[] = [];
    const bolts: LightningBolt[] = [];

    const addParticle = (p: GoldenParticle) => {
      if (particles.length > 420) particles.shift();
      particles.push(p);
    };

    const spawnAmbient = () => {
      const w = vw();
      const h = vh();
      const roll = Math.random();
      const kind: GoldenParticle['kind'] =
        roll < 0.2 ? 'cloud' : roll < 0.56 ? 'mote' : 'star';

      addParticle({
        x: Math.random() * w,
        y: kind === 'cloud' ? h * (0.72 + Math.random() * 0.34) : h * (0.28 + Math.random() * 0.78),
        vx: (Math.random() - 0.5) * (kind === 'cloud' ? 0.5 : 0.45),
        vy: -(kind === 'cloud' ? 0.25 + Math.random() * 0.45 : 0.55 + Math.random() * 1.4),
        r:
          kind === 'cloud'
            ? 34 + Math.random() * 58
            : kind === 'star'
              ? 3.2 + Math.random() * 5.8
              : 1.8 + Math.random() * 4.4,
        life: 0,
        maxLife: kind === 'cloud' ? 3.2 + Math.random() * 2.5 : 1.8 + Math.random() * 2.6,
        kind,
        color: GOLD_PALETTE[Math.floor(Math.random() * GOLD_PALETTE.length)],
        phase: Math.random() * Math.PI * 2,
      });
    };

    const createBolt = (fromCenter = true) => {
      const w = vw();
      const h = vh();
      const startX = fromCenter ? w * 0.5 + (Math.random() - 0.5) * w * 0.14 : Math.random() * w;
      const startY = fromCenter ? h * 0.48 + (Math.random() - 0.5) * h * 0.14 : h * 0.12;
      const angle = Math.random() * Math.PI * 2;
      const steps = 6 + Math.floor(Math.random() * 5);
      const stepLen = (Math.min(w, h) * (0.055 + Math.random() * 0.045));

      const pts = [{ x: startX, y: startY }];
      let cx = startX;
      let cy = startY;
      for (let i = 0; i < steps; i++) {
        const jitter = (Math.random() - 0.5) * 0.95;
        cx += Math.cos(angle + jitter) * stepLen;
        cy += Math.sin(angle + jitter) * stepLen;
        pts.push({ x: cx, y: cy });
      }
      bolts.push({
        points: pts,
        life: 0,
        maxLife: 0.24 + Math.random() * 0.18,
        width: 1.6 + Math.random() * 2.2,
      });
    };

    const spawnBurst = (count: number, boltCount = 3) => {
      const cx = vw() * 0.5;
      const cy = vh() * 0.5;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 1.4 + Math.random() * 5.2;
        const kind: GoldenParticle['kind'] = Math.random() < 0.45 ? 'star' : 'mote';
        addParticle({
          x: cx + Math.cos(angle) * (10 + Math.random() * 38),
          y: cy + Math.sin(angle) * (10 + Math.random() * 34),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.35,
          r: kind === 'star' ? 4 + Math.random() * 7 : 2.2 + Math.random() * 5,
          life: 0,
          maxLife: 1.1 + Math.random() * 1.4,
          kind,
          color: GOLD_PALETTE[Math.min(GOLD_PALETTE.length - 1, Math.floor(Math.random() * 5))],
          phase: Math.random() * Math.PI * 2,
        });
      }
      if (!reducedMotion) {
        for (let b = 0; b < boltCount; b++) createBolt(true);
      }
    };

    spawnBurstRef.current = spawnBurst;

    for (let i = 0; i < 85; i++) spawnAmbient();
    spawnBurst(70, 5);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let acc = 0;
    let nextBoltIn = 1.1;

    const drawFourPointStar = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.65);
      ctx.quadraticCurveTo(x + r * 0.22, y - r * 0.22, x + r * 1.65, y);
      ctx.quadraticCurveTo(x + r * 0.22, y + r * 0.22, x, y + r * 1.65);
      ctx.quadraticCurveTo(x - r * 0.22, y + r * 0.22, x - r * 1.65, y);
      ctx.quadraticCurveTo(x - r * 0.22, y - r * 0.22, x, y - r * 1.65);
      ctx.closePath();
      ctx.fill();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;
      const isIntro = introRef.current;

      const w = vw();
      const h = vh();
      ctx.clearRect(0, 0, w, h);

      // Radiant golden sun glow from the heavens + subtle indigo cape accent at top-left
      const coreGlow = ctx.createRadialGradient(
        w * 0.5,
        h * 0.44,
        16,
        w * 0.5,
        h * 0.44,
        Math.max(w, h) * (isIntro ? 0.56 : 0.48),
      );
      coreGlow.addColorStop(0, `rgba(255, 250, 224, ${isIntro ? 0.46 : 0.16})`);
      coreGlow.addColorStop(0.32, `rgba(255, 214, 78, ${isIntro ? 0.28 : 0.12})`);
      coreGlow.addColorStop(0.68, `rgba(196, 134, 24, ${isIntro ? 0.14 : 0.06})`);
      coreGlow.addColorStop(1, 'rgba(12, 9, 3, 0)');
      ctx.fillStyle = coreGlow;
      ctx.fillRect(0, 0, w, h);

      // Rotating radiant god-rays behind center
      ctx.save();
      ctx.translate(w * 0.5, h * 0.46);
      ctx.rotate(elapsed * (reducedMotion ? 0.02 : isIntro ? 0.16 : 0.045));
      const rayCount = 12;
      const rayLen = Math.max(w, h) * 0.65;
      for (let i = 0; i < rayCount; i++) {
        ctx.rotate((Math.PI * 2) / rayCount);
        const grad = ctx.createLinearGradient(0, 0, rayLen, 0);
        grad.addColorStop(0, `rgba(255, 232, 128, ${isIntro ? 0.18 : 0.065})`);
        grad.addColorStop(1, 'rgba(255, 224, 110, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(rayLen, -52);
        ctx.lineTo(rayLen, 52);
        ctx.lineTo(0, 10);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Subtle golden solar halo ring
      const haloR = Math.min(w, h) * (isIntro ? 0.31 : 0.39);
      ctx.save();
      ctx.translate(w * 0.5, h * 0.48);
      ctx.strokeStyle = `rgba(255, 235, 148, ${isIntro ? 0.42 : 0.14})`;
      ctx.lineWidth = isIntro ? 2 : 1;
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Spawn continuous ascending heavenly particles
      const spawnRate = reducedMotion ? 12 : isIntro ? 68 : 28;
      acc += dt * spawnRate;
      while (acc >= 1) {
        acc -= 1;
        spawnAmbient();
      }

      // Draw swirling golden clouds, motes, and twinkling 4-point star flares
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        const drift = reducedMotion ? 0 : Math.sin(elapsed * 1.4 + p.phase) * 0.25;
        p.x += (p.vx + drift) * dt * 60;
        p.y += p.vy * dt * 60;
        p.vx *= 0.992;

        const alpha = t < 0.2 ? t / 0.2 : t > 0.65 ? (1 - t) / 0.35 : 1;

        ctx.save();
        if (p.kind === 'cloud') {
          ctx.globalAlpha = alpha * (isIntro ? 0.16 : 0.08);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * (0.85 + t * 0.45), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'star') {
          const twinkle = 0.6 + 0.4 * Math.sin(elapsed * 7 + p.phase);
          ctx.globalAlpha = alpha * twinkle * (isIntro ? 0.95 : 0.72);
          ctx.fillStyle = p.color;
          drawFourPointStar(p.x, p.y, p.r);
        } else {
          ctx.globalAlpha = alpha * (isIntro ? 0.85 : 0.56);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Occasional crackling white-gold lightning bolts like Image 1
      if (!reducedMotion) {
        nextBoltIn -= dt;
        if (nextBoltIn <= 0) {
          createBolt(true);
          nextBoltIn = isIntro ? 0.35 + Math.random() * 0.35 : 1.4 + Math.random() * 2.2;
        }
      }

      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          bolts.splice(i, 1);
          continue;
        }
        const a = 1 - b.life / b.maxLife;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Golden outer energy halo
        ctx.strokeStyle = `rgba(255, 224, 96, ${a * 0.72})`;
        ctx.lineWidth = b.width * 3.2;
        ctx.beginPath();
        b.points.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        // Pure white-hot lightning core
        ctx.strokeStyle = `rgba(255, 255, 255, ${a * 0.96})`;
        ctx.lineWidth = b.width;
        ctx.stroke();
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      spawnBurstRef.current = null;
    };
  }, [active, reducedMotion]);

  useEffect(() => {
    if (!active || burstKey === 0) return;
    spawnBurstRef.current?.(introActive ? 110 : 38, introActive ? 6 : 2);
  }, [active, burstKey, introActive]);

  if (!active) return null;

  return (
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden z-0"
      aria-hidden="true"
    >
      {/* Image 1: Sentry golden artwork — radiant intro reveal, soft celestial watermark behind lyrics */}
      <img
        src={SENTRY_ART_URL}
        alt=""
        className="w-full h-full object-cover object-top transition-all duration-700 ease-out"
        style={{
          opacity: introActive ? 0.56 : 0.14,
          transform: introActive ? 'scale(1.04)' : 'scale(1)',
          filter: introActive
            ? 'saturate(1.22) contrast(1.1) brightness(0.95)'
            : 'saturate(1.05) contrast(1.05) brightness(0.68)',
          mixBlendMode: 'screen',
        }}
      />

      {/* Warm celestial obsidian vignette for crisp lyric legibility */}
      <div
        className="absolute inset-0"
        style={{
          background: introActive
            ? 'radial-gradient(circle at 50% 45%, rgba(12,9,3,0.16) 0%, rgba(12,9,3,0.68) 76%, rgba(12,9,3,0.92) 100%)'
            : 'radial-gradient(circle at 50% 50%, rgba(12,9,3,0.34) 0%, rgba(12,9,3,0.78) 74%, rgba(12,9,3,0.95) 100%)',
        }}
      />

      {/* Live heavenly particle & golden lightning canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  );
};
