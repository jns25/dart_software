import { useEffect, useRef } from 'react';

interface ConfettiProps {
  /**
   * `leg` is one short burst, `maximum` (a 180) a bigger one from both corners, `match` keeps
   * raining for a while.
   */
  intensity: 'leg' | 'maximum' | 'match';
  /** Mixed in with the standard colours. */
  color?: string;
}

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  spin: number;
  color: string;
  shape: 'rect' | 'strip';
  life: number;
}

const PALETTE = ['#ffc93c', '#e5383b', '#2fbf71', '#ffffff', '#62a0ff'];

/** Full-screen confetti on a canvas. Draws nothing for people who asked for less motion. */
export function Confetti({ intensity, color }: ConfettiProps) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      el.width = window.innerWidth * ratio;
      el.height = window.innerHeight * ratio;
    };
    resize();
    window.addEventListener('resize', resize);

    const colors = color ? [color, color, ...PALETTE] : PALETTE;
    const pieces: Piece[] = [];
    const burst = (fromLeft: boolean, count: number) => {
      const w = el.width;
      const h = el.height;
      for (let i = 0; i < count; i++) {
        const angle = (fromLeft ? -60 : -120) * (Math.PI / 180) + (Math.random() - 0.5) * 0.9;
        const speed = (0.9 + Math.random() * 0.9) * h * 0.017;
        pieces.push({
          x: fromLeft ? w * 0.02 : w * 0.98,
          y: h * 0.98,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: (6 + Math.random() * 7) * ratio,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.35,
          color: colors[Math.floor(Math.random() * colors.length)] as string,
          shape: Math.random() < 0.3 ? 'strip' : 'rect',
          life: 1,
        });
      }
    };
    const rain = (count: number) => {
      for (let i = 0; i < count; i++) {
        pieces.push({
          x: Math.random() * el.width,
          y: -20 * ratio,
          vx: (Math.random() - 0.5) * 2 * ratio,
          vy: (2 + Math.random() * 3) * ratio,
          size: (6 + Math.random() * 6) * ratio,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.3,
          color: colors[Math.floor(Math.random() * colors.length)] as string,
          shape: Math.random() < 0.3 ? 'strip' : 'rect',
          life: 1,
        });
      }
    };

    const match = intensity === 'match';
    const maximum = intensity === 'maximum';
    const duration = match ? 7000 : maximum ? 4200 : 2600;
    const count = match ? 110 : maximum ? 90 : 45;
    burst(true, count);
    burst(false, count);
    const timers = maximum
      ? [
          setTimeout(() => {
            burst(true, 45);
            burst(false, 45);
          }, 450),
        ]
      : match
        ? [
            setTimeout(() => {
              burst(true, 70);
              burst(false, 70);
            }, 1300),
            setTimeout(() => {
              burst(true, 60);
              burst(false, 60);
            }, 3200),
          ]
        : [];

    const start = performance.now();
    let last = start;
    let frame = 0;
    const draw = (now: number) => {
      const dt = Math.min((now - last) / 16.7, 3);
      last = now;
      const elapsed = now - start;
      if (match && elapsed < duration - 2000 && Math.random() < 0.5 * dt) rain(2);
      ctx.clearRect(0, 0, el.width, el.height);
      for (const p of pieces) {
        p.vy += 0.16 * ratio * dt;
        p.vx *= 0.995;
        p.vy *= 0.992;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        if (elapsed > duration - 1200) p.life = Math.max(0, p.life - 0.02 * dt);
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        // A flip around the long axis makes the pieces flutter.
        const flip = Math.cos(p.rot * 2.3);
        if (p.shape === 'rect')
          ctx.fillRect(-p.size / 2, (-p.size / 3) * flip, p.size, (p.size / 1.5) * flip);
        else ctx.fillRect(-p.size / 6, -p.size, p.size / 3, p.size * 2 * Math.abs(flip));
        ctx.restore();
      }
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i] as Piece;
        if (p.y > el.height + 40 || p.life <= 0) pieces.splice(i, 1);
      }
      if (elapsed < duration || pieces.length > 0) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      window.removeEventListener('resize', resize);
    };
  }, [intensity, color]);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 70,
        pointerEvents: 'none',
      }}
    />
  );
}
