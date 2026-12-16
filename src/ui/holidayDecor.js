/**
 * Enfeites de feriado desenhados à mão (escritório e vista externa).
 * Todas as funções recebem pontos já projetados na tela.
 */

/** Árvore de Natal com pisca-pisca e estrela. base = pé da árvore; h = altura em px. */
export function xmasTree(ctx, bx, by, h, t, seed = 0) {
  const w = h * 0.36;
  ctx.fillStyle = '#5b3a1e'; ctx.fillRect(bx - w * 0.09, by - h * 0.12, w * 0.18, h * 0.12);
  ctx.fillStyle = '#7f1d1d'; ctx.fillRect(bx - w * 0.22, by - h * 0.08, w * 0.44, h * 0.08);
  const tiers = [[0.12, 0.5, 1], [0.38, 0.72, 0.78], [0.6, 0.92, 0.55]];
  for (const [y0, y1, s] of tiers) {
    ctx.fillStyle = '#166534';
    ctx.beginPath(); ctx.moveTo(bx - w * s, by - h * y0); ctx.lineTo(bx + w * s, by - h * y0); ctx.lineTo(bx, by - h * y1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.beginPath(); ctx.moveTo(bx, by - h * y0); ctx.lineTo(bx + w * s, by - h * y0); ctx.lineTo(bx, by - h * y1); ctx.closePath(); ctx.fill();
  }
  // pisca-pisca
  const cols = ['#facc15', '#ef4444', '#38bdf8', '#f472b6', '#4ade80'];
  for (let i = 0; i < 14; i++) {
    const u = (i * 0.618 + seed) % 1, lvl = 0.15 + (i / 14) * 0.7;
    const half = w * (1 - lvl) * 0.95;
    const x = bx + (u * 2 - 1) * half * 0.8, y = by - h * lvl;
    const on = Math.floor(t / 400 + i) % 3 !== 0;
    ctx.fillStyle = on ? cols[i % cols.length] : 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, h * 0.025), 0, Math.PI * 2); ctx.fill();
  }
  // estrela
  const sx = bx, sy = by - h * 0.95, r = Math.max(2.5, h * 0.06);
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill();
}

/** Varal de bandeirinhas entre a e b (pontos na tela). kind: 'junina' | 'brasil' | 'carnaval'. */
export function bunting(ctx, a, b, t, kind = 'junina', size = 8) {
  const pal = kind === 'brasil' ? ['#16a34a', '#facc15', '#1d4ed8'] : kind === 'carnaval' ? ['#f472b6', '#a855f7', '#facc15', '#22d3ee', '#4ade80'] : ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#ec4899'];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(3, Math.floor(len / (size * 1.6)));
  const sag = Math.min(len * 0.12, size * 3);
  const at = (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + Math.sin(u * Math.PI) * sag];
  ctx.strokeStyle = 'rgba(30,30,30,.7)'; ctx.lineWidth = 1;
  ctx.beginPath(); for (let i = 0; i <= 20; i++) { const p = at(i / 20); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } ctx.stroke();
  for (let i = 0; i < n; i++) {
    const u0 = (i + 0.15) / n, u1 = (i + 0.85) / n, p0 = at(u0), p1 = at(u1), m = at((u0 + u1) / 2);
    const sway = Math.sin(t / 500 + i) * size * 0.12;
    ctx.fillStyle = pal[i % pal.length];
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]);
    if (kind === 'carnaval') { ctx.lineTo(m[0] + sway, m[1] + size * 1.6); } // serpentina
    else { ctx.lineTo(p1[0] + sway, m[1] + size); ctx.lineTo(m[0] + sway, m[1] + size * 0.6); ctx.lineTo(p0[0] + sway, m[1] + size); }
    ctx.closePath(); ctx.fill();
  }
}

/** Fogos de artifício no céu (screen space). */
export function fireworks(ctx, w, h, t, colors) {
  const pal = colors || ['#facc15', '#f472b6', '#38bdf8', '#4ade80', '#f97316', '#ffffff'];
  for (let k = 0; k < 5; k++) {
    const period = 2600 + k * 430, ph = ((t + k * 977) % period) / period;
    const cyc = Math.floor((t + k * 977) / period);
    const sx = ((Math.sin(cyc * 12.9 + k * 3.1) + 1) / 2) * w * 0.8 + w * 0.1;
    const sy = h * (0.12 + ((Math.cos(cyc * 7.3 + k) + 1) / 2) * 0.22);
    const col = pal[(cyc + k) % pal.length];
    if (ph < 0.3) { // subindo
      const u = ph / 0.3, y = h * 0.75 + (sy - h * 0.75) * u;
      ctx.fillStyle = 'rgba(255,240,200,' + (1 - u * 0.3) + ')'; ctx.fillRect(sx - 1, y, 2, 6);
      continue;
    }
    const u = (ph - 0.3) / 0.7, r = 10 + u * 60, a = Math.max(0, 1 - u);
    ctx.fillStyle = col; ctx.globalAlpha = a;
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2;
      ctx.beginPath(); ctx.arc(sx + Math.cos(ang) * r, sy + Math.sin(ang) * r + u * u * 18, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

/** Confete caindo (screen space), determinístico pelo tempo. */
export function confetti(ctx, w, h, t, colors, n = 90) {
  for (let i = 0; i < n; i++) {
    const s = Math.sin(i * 91.7) * 43758.5453, fr = s - Math.floor(s);
    const sp = 40 + fr * 50, x0 = ((i * 0.618) % 1) * w;
    const y = ((t / 1000) * sp + fr * h) % (h + 20) - 10, x = x0 + Math.sin(t / 400 + i) * 12;
    ctx.fillStyle = colors[i % colors.length];
    ctx.save(); ctx.translate(x, y); ctx.rotate(t / 300 + i); ctx.fillRect(-3, -1.5, 6, 3 * Math.abs(Math.cos(t / 200 + i)) + 0.5); ctx.restore();
  }
}
