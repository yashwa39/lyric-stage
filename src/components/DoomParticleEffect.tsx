import React, { useEffect, useRef } from 'react';
import { DOOM_ART_URL } from '../lib/doomMatcher';

interface DoomParticleEffectProps {
  active: boolean;
  /** Increment to fire a radial magic shockwave surge (e.g. on new lyric line or intro hit) */
  burstKey?: number;
  /** True during the dramatic "FOR I AM DOOM" reveal sequence */
  introActive?: boolean;
  reducedMotion?: boolean;
}

interface DoomParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  kind: 'orb' | 'spark' | 'krackle' | 'puff';
  color: string;
  phase: number;
}

const EMERALD_PALETTE = ['#066B22', '#00A839', '#12E655', '#52FF70', '#B6FF5E', '#EEFFD0'];

export const DoomParticleEffect: React.FC<DoomParticleEffectProps> = ({
  active,
  burstKey = 0,
  introActive = false,
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spawnBurstRef = useRef<((count: number, power?: number) => void) | null>(null);
  const introRef = useRef(introActive);
  introRef.current = introActive;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth * Math.min(window.devicePixelRatio || 1, 2));
    let height = (canvas.height = window.innerHeight * Math.min(window.devicePixelRatio || 1, 2));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.width = window.innerWidth * ratio;
      height = canvas.height = window.innerHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    window.addEventListener('resize', resize);

    const vw = () => window.innerWidth;
    const vh = () => window.innerHeight;

    const particles: DoomParticle[] = [];

    const addParticle = (p: DoomParticle) => {
      if (particles.length > 520) particles.shift();
      particles.push(p);
    };

    const spawnAmbient = () => {
      const w = vw();
      const h = vh();
      // Twin gauntlet emitters from lower left/right + rising outer aura like Image 1
      const fromGauntlet = Math.random() < 0.62;
      const emitterX = fromGauntlet
        ? Math.random() < 0.5
          ? w * (0.28 + Math.random() * 0.14)
          : w * (0.58 + Math.random() * 0.14)
        : Math.random() * w;
      const emitterY = fromGauntlet ? h * (0.58 + Math.random() * 0.28) : h * (0.72 + Math.random() * 0.3);

      const roll = Math.random();
      const kind: DoomParticle['kind'] =
        roll < 0.28 ? 'krackle' : roll < 0.55 ? 'puff' : roll < 0.84 ? 'orb' : 'spark';

      const color =
        kind === 'krackle'
          ? '#020E05'
          : kind === 'spark'
            ? EMERALD_PALETTE[4 + Math.floor(Math.random() * 2)]
            : EMERALD_PALETTE[Math.floor(Math.random() * EMERALD_PALETTE.length)];

      addParticle({
        x: emitterX,
        y: emitterY,
        vx: (Math.random() - 0.5) * (kind === 'spark' ? 1.8 : 0.9),
        vy: -(0.7 + Math.random() * (kind === 'spark' ? 2.4 : 1.35)),
        r:
          kind === 'puff'
            ? 14 + Math.random() * 24
            : kind === 'krackle'
              ? 4 + Math.random() * 9
              : kind === 'orb'
                ? 5 + Math.random() * 14
                : 1.8 + Math.random() * 3.8,
        life: 0,
        maxLife: 1.1 + Math.random() * 1.9,
        kind,
        color,
        phase: Math.random() * Math.PI * 2,
      });
    };

    const spawnBurst = (count: number, power = 1) => {
      const cx = vw() * 0.5;
      const cy = vh() * 0.52;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = (1.8 + Math.random() * 6.4) * power;
        const roll = Math.random();
        const kind: DoomParticle['kind'] =
          roll < 0.24 ? 'krackle' : roll < 0.5 ? 'puff' : roll < 0.78 ? 'orb' : 'spark';
        addParticle({
          x: cx + Math.cos(angle) * (12 + Math.random() * 55),
          y: cy + Math.sin(angle) * (12 + Math.random() * 42),
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.5,
          r:
            kind === 'puff'
              ? 18 + Math.random() * 30
              : kind === 'krackle'
                ? 5 + Math.random() * 11
                : kind === 'orb'
                  ? 6 + Math.random() * 15
                  : 2.2 + Math.random() * 4.5,
          life: 0,
          maxLife: 0.9 + Math.random() * 1.5,
          kind,
          color:
            kind === 'krackle'
              ? '#020B04'
              : EMERALD_PALETTE[Math.min(EMERALD_PALETTE.length - 1, Math.floor(Math.random() * 6))],
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    spawnBurstRef.current = spawnBurst;

    // Seed initial field immediately so frame 1 looks rich
    for (let i = 0; i < 110; i++) {
      spawnAmbient();
    }
    spawnBurst(90, 1.3);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let acc = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;
      const isIntro = introRef.current;

      const w = vw();
      const h = vh();
      ctx.clearRect(0, 0, w, h);

      // Subtle emerald gauntlet glow clouds near the bottom (inspired by Image 1)
      const glowStrength = isIntro ? 0.55 : 0.24;
      const leftGlow = ctx.createRadialGradient(w * 0.34, h * 0.82, 20, w * 0.34, h * 0.82, Math.max(w, h) * 0.44);
      leftGlow.addColorStop(0, `rgba(182, 255, 94, ${glowStrength})`);
      leftGlow.addColorStop(0.32, `rgba(22, 230, 85, ${glowStrength * 0.65})`);
      leftGlow.addColorStop(1, 'rgba(3, 11, 5, 0)');
      ctx.fillStyle = leftGlow;
      ctx.fillRect(0, 0, w, h);

      const rightGlow = ctx.createRadialGradient(w * 0.68, h * 0.78, 20, w * 0.68, h * 0.78, Math.max(w, h) * 0.42);
      rightGlow.addColorStop(0, `rgba(238, 255, 208, ${glowStrength * 0.85})`);
      rightGlow.addColorStop(0.36, `rgba(0, 212, 71, ${glowStrength * 0.55})`);
      rightGlow.addColorStop(1, 'rgba(3, 11, 5, 0)');
      ctx.fillStyle = rightGlow;
      ctx.fillRect(0, 0, w, h);

      // Rotating arcane geometric ring behind center
      const ringRadius = Math.min(w, h) * (isIntro ? 0.34 : 0.42);
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(elapsed * (reducedMotion ? 0.04 : isIntro ? 0.42 : 0.1));
      ctx.strokeStyle = `rgba(107, 255, 138, ${isIntro ? 0.4 : 0.14})`;
      ctx.lineWidth = isIntro ? 2 : 1;
      ctx.beginPath();
      ctx.arc(0, 0, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Hexagonal sorcery sigil inside the ring
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const px = Math.cos(a) * ringRadius * 0.92;
        const py = Math.sin(a) * ringRadius * 0.92;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      // Counter-rotating inner sigil ticks
      ctx.rotate(-elapsed * (reducedMotion ? 0.05 : isIntro ? 0.65 : 0.16));
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * ringRadius * 0.78, Math.sin(a) * ringRadius * 0.78);
        ctx.lineTo(Math.cos(a) * ringRadius * 0.88, Math.sin(a) * ringRadius * 0.88);
        ctx.stroke();
      }
      ctx.restore();

      // Spawn continuous ambient Kirby-krackle magic
      const spawnRate = reducedMotion ? 16 : isIntro ? 95 : 42;
      acc += dt * spawnRate;
      while (acc >= 1) {
        acc -= 1;
        spawnAmbient();
      }

      // First pass: soft additive green/lime puffs & glowing orbs
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const t = p.life / p.maxLife;
        const swirl = reducedMotion ? 0 : Math.sin(elapsed * 2.4 + p.phase) * 0.45;
        p.x += (p.vx + swirl) * dt * 60;
        p.y += p.vy * dt * 60;
        p.vx *= 0.985;
        p.vy *= 0.992;

        if (p.kind === 'krackle') continue;

        const alpha =
          t < 0.16 ? t / 0.16 : t > 0.65 ? (1 - t) / 0.35 : 1;
        const scale = p.kind === 'puff' ? 0.7 + t * 0.8 : 1 - t * 0.45;

        ctx.save();
        if (p.kind === 'puff') {
          ctx.globalAlpha = alpha * (isIntro ? 0.42 : 0.24);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * scale, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'orb') {
          ctx.globalAlpha = alpha * (isIntro ? 0.85 : 0.56);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * scale, 0, Math.PI * 2);
          ctx.fill();
          // Bright crisp white-lime inner highlight
          ctx.globalAlpha = alpha * (isIntro ? 0.55 : 0.28);
          ctx.fillStyle = '#F6FFD8';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * scale * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Electric spark streak
          ctx.globalAlpha = alpha * (isIntro ? 0.95 : 0.72);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Second pass: iconic comic-book black Kirby-krackle dots punching through the green blast!
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.kind !== 'krackle') continue;
        const t = p.life / p.maxLife;
        const alpha = t < 0.2 ? t / 0.2 : (1 - t) * 0.9;
        const rad = p.r * (0.85 + Math.sin(t * Math.PI) * 0.4);
        ctx.save();
        ctx.globalAlpha = alpha * (isIntro ? 0.88 : 0.68);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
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

  // Trigger shockwave burst when lyric line or intro changes
  useEffect(() => {
    if (!active || burstKey === 0) return;
    spawnBurstRef.current?.(introActive ? 140 : 48, introActive ? 1.75 : 1.1);
  }, [active, burstKey, introActive]);

  if (!active) return null;

  return (
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden z-0"
      aria-hidden="true"
    >
      {/* Image 1: Doctor Doom emerald energy artwork — dramatic reveal on intro, atmospheric behind lyrics */}
      <img
        src={DOOM_ART_URL}
        alt=""
        className="w-full h-full object-cover object-top transition-all duration-700 ease-out"
        style={{
          opacity: introActive ? 0.62 : 0.16,
          transform: introActive ? 'scale(1.04)' : 'scale(1)',
          filter: introActive
            ? 'saturate(1.35) contrast(1.18) brightness(0.9)'
            : 'saturate(1.15) contrast(1.1) brightness(0.62)',
          mixBlendMode: 'screen',
        }}
      />

      {/* Deep Latverian edge vignette to keep typography crisp and readable */}
      <div
        className="absolute inset-0"
        style={{
          background: introActive
            ? 'radial-gradient(circle at 50% 48%, rgba(3,11,5,0.12) 0%, rgba(3,11,5,0.72) 78%, rgba(3,11,5,0.94) 100%)'
            : 'radial-gradient(circle at 50% 50%, rgba(3,11,5,0.34) 0%, rgba(3,11,5,0.76) 72%, rgba(3,11,5,0.95) 100%)',
        }}
      />

      {/* Live Kirby-krackle magic particle canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
    </div>
  );
};
