// Confettis de victoire (canvas, quelques secondes).
export function confetti(duration = 3200) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.append(c);
  const ctx = c.getContext('2d');
  const dpr = Math.min(2, devicePixelRatio || 1);
  const resize = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; };
  resize();
  const colors = ['#f2c14e', '#e2384d', '#3ccf7a', '#6fd3ff', '#ffffff', '#ff7ad9'];
  const parts = Array.from({ length: 160 }, () => ({
    x: Math.random() * c.width,
    y: -Math.random() * c.height * 0.6,
    w: (6 + Math.random() * 6) * dpr,
    h: (9 + Math.random() * 8) * dpr,
    vx: (Math.random() - 0.5) * 2.2 * dpr,
    vy: (2.2 + Math.random() * 3.2) * dpr,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.25,
    col: colors[(Math.random() * colors.length) | 0],
  }));
  const start = performance.now();
  const tick = (now) => {
    const t = now - start;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.globalAlpha = t > duration - 600 ? Math.max(0, (duration - t) / 600) : 1;
    for (const p of parts) {
      p.x += p.vx + Math.sin((t + p.y) / 300) * 0.6;
      p.y += p.vy;
      p.r += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.col;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      ctx.restore();
    }
    if (t < duration) requestAnimationFrame(tick);
    else c.remove();
  };
  requestAnimationFrame(tick);
}
