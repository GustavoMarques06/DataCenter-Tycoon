/**
 * Vista externa do prédio: uma maquete isométrica (mesmo motor da sala) com o
 * terreno, a calçada e a rua sobre uma base de terra em corte.
 * Cresce com o nível da instalação:
 *   1  um andar alugado num prédio comercial (com os splits pendurados na fachada)
 *   2  galpão próprio com recepção de vidro, estacionamento e pátio de geradores
 *   3  data center murado, com guarita, doca de carga e prédio administrativo
 *   4  campus hyperscale: dois halls, sede de vidro, subestação e estacionamento grande
 * O que existe na sala aparece por fora: condensadoras no telhado (refrigeração),
 * geradores no pátio, carros da equipe no turno, carro preto da visita guiada.
 * Sol e sombras pela hora do dia, chuva em alguns dias, apagão na rua quando falta energia.
 */
import DCT from '../game';
import { makeView, poly, lerp, hash, shade, rrect, BASE_TH } from './isoRenderer';
import { drawPerson, lookFor } from './people';
import { EQ } from './helpers';
import { xmasTree, bunting, fireworks, confetti } from './holidayDecor';
import { sceneOf, drawMountains, drawLandmark, drawPalmSilhouette } from './cityScene';

const M = 0.36; // altura de 1 metro em "th" (1 tile ≈ 2 m)
const SOIL = 5; // profundidade da base da maquete, em metros

/** Terreno por nível. Coordenadas em tiles; alturas em metros. */
export const LOT = {
  1: { name: 'Andar alugado em prédio comercial', W: 20, H: 15 },
  2: { name: 'Galpão próprio', W: 26, H: 18 },
  3: { name: 'Data center com perímetro de segurança', W: 32, H: 22 },
  4: { name: 'Campus hyperscale', W: 42, H: 28 },
};
/** Porte do prédio do site ativo (a sede acompanha o nível; os outros sites têm o próprio porte). */
export function siteTier(state) { const S = DCT.sim.sites; return Math.max(1, Math.min(4, (S && S.tier ? S.tier(state) : state.level) || 1)); }
export function lotOf(state) { return LOT[siteTier(state)]; }

/** Halls extras da sala: o galpão cresce para a direita (≈ metade da escala da sala). */
function hallExtra(state) {
  const hs = (state.room && state.room.halls) || [];
  return { n: hs.length, w: Math.round(hs.reduce((a, h) => a + h.w + 1, 0) * 0.45), names: hs.map((h) => h.name), ws: hs.map((h) => h.w + 1), base: state.room.baseW || state.room.width };
}
function layout(lvl, ex) {
  const o = baseLayout(lvl);
  if (!ex || !ex.w) return o;
  const hk = o.hall2 ? 'hall2' : o.hall ? 'hall' : null;
  if (!hk) return o;
  const A = o[hk].x1, d = ex.w;
  const sh = (x) => (x >= A - 0.01 ? x + d : x);
  const out = { ...o, W: o.W + d };
  for (const k of ['hall', 'hall2', 'lobby', 'yard', 'sub', 'parking']) {
    const r = o[k]; if (!r) continue;
    if (k === hk) { out[k] = { ...r, x1: r.x1 + d, splits: [] }; continue; }
    out[k] = { ...r, x0: sh(r.x0), x1: r.x0 >= A - 0.01 ? r.x1 + d : r.x1 >= A ? r.x1 + d : r.x1 };
  }
  // divisas dos halls na fachada (fração do comprimento do galpão)
  const Hd = out[hk], len = Hd.x1 - Hd.x0, own = len - d;
  let acc = own;
  ex.ws.forEach((w, i) => { const u = acc / len; out[hk].splits.push({ u, name: ex.names[i] }); acc += (w * 0.45); });
  out.trees = o.trees.map(([x, y]) => [sh(x), y]);
  for (const k of ['entrance', 'gate', 'booth']) if (o[k]) out[k] = [sh(o[k][0]), o[k][1]];
  out.drive = sh(o.drive);
  return out;
}
function baseLayout(lvl) {
  const L = LOT[lvl];
  if (lvl === 1) return {
    ...L,
    tower: { x0: 5, y0: 3, x1: 13, y1: 10, floors: 8, own: 3 },
    yard: { x0: 14.2, y0: 3, x1: 19.4, y1: 10.6 }, parking: null, fence: false,
    trees: [[2, 3], [2, 6.5], [2.4, 10.5], [16.8, 12.6], [11.5, 12.8]],
    entrance: [9, 10.3], drive: 14.6,
  };
  if (lvl === 2) return {
    ...L,
    hall: { x0: 3, y0: 3, x1: 16, y1: 11, h: 9 },
    lobby: { x0: 4, y0: 11, x1: 9, y1: 13, h: 4.2 },
    yard: { x0: 18, y0: 3, x1: 24.6, y1: 10 },
    parking: { x0: 11, y0: 12.4, x1: 24.6, y1: 16.6 },
    fence: false, trees: [[1.4, 2], [1.4, 7], [1.4, 12.5], [17, 1.4], [25.2, 11.6], [2.4, 15.8]],
    entrance: [6.5, 13.3], drive: 12,
  };
  if (lvl === 3) return {
    ...L,
    hall: { x0: 3, y0: 3, x1: 21, y1: 13, h: 11 },
    lobby: { x0: 3, y0: 13, x1: 11, y1: 16, h: 7.5, floors: 2 },
    yard: { x0: 23, y0: 3, x1: 30.6, y1: 12 },
    parking: { x0: 13, y0: 15, x1: 30.6, y1: 20.4 },
    dock: true, fence: true, gate: [11.6, 21.7], booth: [13.4, 21.3],
    trees: [[1.4, 18.5], [1.4, 12], [31.2, 13.6], [8.5, 19.6], [4.5, 19.6]],
    entrance: [7, 16.3], drive: 11.6,
  };
  return {
    ...L,
    hall: { x0: 3, y0: 3, x1: 22, y1: 13, h: 12, name: 'HALL A' },
    hall2: { x0: 24, y0: 3, x1: 39, y1: 13, h: 12, name: 'HALL B' },
    lobby: { x0: 3, y0: 16, x1: 11, y1: 23, h: 26, floors: 7, tower: true },
    yard: { x0: 24, y0: 14.6, x1: 39.4, y1: 17.6 },
    sub: { x0: 30, y0: 19.2, x1: 39.4, y1: 25 },
    parking: { x0: 13, y0: 16, x1: 28, y1: 25.6 },
    dock: true, fence: true, gate: [12.2, 27.7], booth: [13.6, 27.3],
    trees: [[1.4, 14.8], [1.4, 19.5], [1.4, 25], [12, 14.6], [29, 26.4], [40.8, 14.6], [40.8, 19.5], [8.5, 25.8], [4.5, 25.8]],
    entrance: [7, 23.3], drive: 12.2,
  };
}

/* ---------- Primitivas ---------- */
const P3 = (v, x, y, zm) => v.P(x, y, zm * M * v.th);
const quad = (f, u0, u1, w0, w1) => [f(u0, w0), f(u1, w0), f(u1, w1), f(u0, w1)];
const tileQ = (v, x0, y0, x1, y1, z = 0) => [P3(v, x0, y0, z), P3(v, x1, y0, z), P3(v, x1, y1, z), P3(v, x0, y1, z)];
/** Faces paramétricas de uma caixa (sem desenhar). */
function faces(v, x0, y0, x1, y1, z0, h) {
  const a = P3(v, x0, y1, z0), b = P3(v, x1, y1, z0), c = P3(v, x1, y0, z0);
  const a2 = P3(v, x0, y1, z0 + h), b2 = P3(v, x1, y1, z0 + h), c2 = P3(v, x1, y0, z0 + h), d2 = P3(v, x0, y0, z0 + h);
  return {
    a, b, c, a2, b2, c2, d2, sil: [a, b, c, c2, d2, a2], top: [a2, b2, c2, d2],
    F: (u, w) => P3(v, x0 + (x1 - x0) * u, y1, z0 + h * w),
    S: (u, w) => P3(v, x1, y1 - (y1 - y0) * u, z0 + h * w),
  };
}
/** Caixa simples com três cores. */
function prism(ctx, v, x0, y0, x1, y1, z0, h, col) {
  const f = faces(v, x0, y0, x1, y1, z0, h), e = col.edge || 'rgba(0,0,0,.25)';
  if (col.front) poly(ctx, [f.a, f.b, f.b2, f.a2], col.front, e);
  if (col.side) poly(ctx, [f.b, f.c, f.c2, f.b2], col.side, e);
  if (col.top) poly(ctx, f.top, col.top, e);
  return f;
}
/** Desenha em coordenadas locais de uma face (x ao longo da face, y para baixo, em px). */
function onFace(ctx, f, u, w, fn) {
  const A = f(u, w), p0 = f(0, w), p1 = f(1, w);
  const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
  ctx.save(); ctx.transform((p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L, 0, 1, A[0], A[1]);
  fn(L); ctx.restore();
}
function inPoly(p, x, y) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
    if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const line = (ctx, a, b) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
const vgrad = (ctx, top, bot, c0, c1) => { const g = ctx.createLinearGradient(top[0], top[1], bot[0], bot[1]); g.addColorStop(0, c0); g.addColorStop(1, c1); return g; };

/** Sol pela hora: direção da sombra (tiles por metro de altura) e intensidade. */
function sunOf(hour, rain) {
  const h = ((hour % 24) + 24) % 24;
  if (h < 6 || h >= 18.5) return null;
  const u = Math.max(0, Math.min(1, (h - 6) / 12.5));
  const low = Math.abs(u - 0.5) * 2; // 0 ao meio-dia, 1 no nascer/pôr
  return { dx: 0.38 - u * 0.5, dy: 0.12 + low * 0.16, a: rain ? 0.12 : 0.3 + low * 0.06 };
}

/* ---------- Peças ---------- */
let biomeNow = 'temperate';
/** Palmeira (cidades tropicais). */
function palm(ctx, v, x, y, t, k, K) {
  const base = P3(v, x, y, 0), top = P3(v, x, y, 4.6), r = v.th * (0.95 + (k % 3) * 0.1);
  const sway = Math.sin(t / 1100 + k) * r * 0.08;
  ctx.strokeStyle = shade('#8a6a45', K); ctx.lineWidth = Math.max(1.5, v.th * 0.11);
  ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.quadraticCurveTo(base[0] + r * 0.25, (base[1] + top[1]) / 2, top[0] + sway, top[1]); ctx.stroke();
  ctx.lineWidth = Math.max(1.6, v.th * 0.1); ctx.strokeStyle = shade('#2f7a3a', K);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + k;
    const ex = top[0] + sway + Math.cos(a) * r, ey = top[1] + Math.abs(Math.sin(a)) * r * 0.25 + r * 0.35;
    ctx.beginPath(); ctx.moveTo(top[0] + sway, top[1]); ctx.quadraticCurveTo(top[0] + sway + Math.cos(a) * r * 0.5, top[1] - r * 0.3, ex, ey); ctx.stroke();
  }
  ctx.fillStyle = shade('#6b4a2a', K); ctx.beginPath(); ctx.arc(top[0] + sway, top[1] + 2, r * 0.13, 0, 7); ctx.fill();
}
/** Pinheiro (cidades frias). */
function pine(ctx, v, x, y, t, k, K) {
  const base = P3(v, x, y, 0), top = P3(v, x, y, 4.2), r = v.th * (0.5 + (k % 3) * 0.08);
  ctx.strokeStyle = shade('#4a3220', K); ctx.lineWidth = Math.max(1.5, v.th * 0.12); line(ctx, base, P3(v, x, y, 1));
  const sway = Math.sin(t / 1600 + k) * r * 0.04;
  for (let i = 0; i < 3; i++) {
    const yb = base[1] - (base[1] - top[1]) * (0.18 + i * 0.25), w = r * (1.15 - i * 0.28), hh = (base[1] - top[1]) * 0.42;
    ctx.fillStyle = shade(i % 2 ? '#24553a' : '#1f4a33', K);
    ctx.beginPath(); ctx.moveTo(base[0] - w + sway, yb); ctx.lineTo(base[0] + sway * 2, yb - hh); ctx.lineTo(base[0] + w + sway, yb); ctx.closePath(); ctx.fill();
  }
}
/** Árvore de cerrado/savana: copa larga e achatada. */
function acacia(ctx, v, x, y, t, k, K) {
  const base = P3(v, x, y, 0), top = P3(v, x, y, 3), r = v.th * (0.8 + (k % 3) * 0.1);
  ctx.strokeStyle = shade('#5b3d22', K); ctx.lineWidth = Math.max(1.5, v.th * 0.12);
  ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0] - r * 0.2, top[1]); ctx.moveTo(base[0], (base[1] + top[1]) / 2); ctx.lineTo(top[0] + r * 0.3, top[1]); ctx.stroke();
  ctx.fillStyle = shade('#56762f', K); ctx.beginPath(); ctx.ellipse(top[0], top[1] - r * 0.1, r * 1.05, r * 0.32, 0, 0, 7); ctx.fill();
  ctx.fillStyle = shade('#7c9a3e', K); ctx.beginPath(); ctx.ellipse(top[0] - r * 0.2, top[1] - r * 0.2, r * 0.6, r * 0.18, 0, 0, 7); ctx.fill();
}
function tree(ctx, v, x, y, t, k, K) {
  if (biomeNow === 'tropical') return palm(ctx, v, x, y, t, k, K);
  if (biomeNow === 'cold') return pine(ctx, v, x, y, t, k, K);
  if (biomeNow === 'savanna' || biomeNow === 'arid') return acacia(ctx, v, x, y, t, k, K);
  const base = P3(v, x, y, 0), top = P3(v, x, y, 3.4), r = v.th * (0.62 + (k % 3) * 0.1);
  ctx.strokeStyle = shade('#5b3d22', K); ctx.lineWidth = Math.max(1.5, v.th * 0.13);
  line(ctx, base, top); ctx.lineWidth = 1;
  const sway = Math.sin(t / 1400 + k) * r * 0.05, cx = top[0] + sway, cy = top[1] - r * 0.3;
  const blobs = [[-0.55, 0.25, 0.62], [0.55, 0.28, 0.6], [0, -0.1, 0.82], [-0.25, -0.55, 0.55], [0.3, -0.5, 0.5]];
  ctx.fillStyle = shade('#2f6a34', K);
  for (const [bx, by, br] of blobs) { ctx.beginPath(); ctx.arc(cx + bx * r, cy + by * r + r * 0.08, br * r, 0, Math.PI * 2); ctx.fill(); }
  const g = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.7, r * 0.1, cx, cy, r * 1.2);
  g.addColorStop(0, shade('#7cc46a', K)); g.addColorStop(1, 'rgba(60,120,60,0)');
  ctx.fillStyle = g;
  for (const [bx, by, br] of blobs) { ctx.beginPath(); ctx.arc(cx + bx * r, cy + by * r, br * r * 0.92, 0, Math.PI * 2); ctx.fill(); }
}
function bush(ctx, v, x, y, K, k) {
  const c = P3(v, x, y, 0.5), r = v.th * 0.3;
  ctx.fillStyle = shade(k % 3 ? '#3d7a3c' : '#4a8a3a', K);
  ctx.beginPath(); ctx.arc(c[0] - r * 0.5, c[1], r * 0.8, 0, Math.PI * 2); ctx.arc(c[0] + r * 0.5, c[1], r * 0.75, 0, Math.PI * 2); ctx.arc(c[0], c[1] - r * 0.45, r * 0.85, 0, Math.PI * 2); ctx.fill();
  if (k % 4 === 0) { ctx.fillStyle = shade(['#f472b6', '#fbbf24', '#f87171'][k % 3], K); for (let i = 0; i < 4; i++) ctx.fillRect(c[0] - r * 0.6 + i * r * 0.4, c[1] - r * 0.5 + (i % 2) * r * 0.3, 2, 2); }
}
function hedge(ctx, v, x0, y0, x1, y1, K) {
  const f = prism(ctx, v, x0, y0, x1, y1, 0, 1.1, { front: shade('#2f6630', K), side: shade('#285a2a', K), top: shade('#4c8b42', K), edge: 'rgba(0,0,0,.18)' });
  ctx.strokeStyle = shade('#6aa85a', K); line(ctx, f.a2, f.b2);
}
function car(ctx, v, x, y, along, col, lights, K) {
  const Lc = 2.2, Wc = 0.95;
  const [x0, y0, x1, y1] = along === 'x' ? [x - Lc / 2, y - Wc / 2, x + Lc / 2, y + Wc / 2] : [x - Wc / 2, y - Lc / 2, x + Wc / 2, y + Lc / 2];
  poly(ctx, tileQ(v, x0 + 0.05, y0 + 0.05, x1 + 0.15, y1 + 0.15), 'rgba(0,0,0,.28)');
  // rodas
  ctx.fillStyle = '#0b0d10';
  const wheels = along === 'x' ? [[x0 + 0.45, y1], [x1 - 0.45, y1], [x1 - 0.45, y0], [x0 + 0.45, y0]] : [[x1, y0 + 0.45], [x1, y1 - 0.45], [x0, y1 - 0.45], [x0, y0 + 0.45]];
  for (const [wx, wy] of wheels) { const p = P3(v, wx, wy, 0.32); ctx.beginPath(); ctx.ellipse(p[0], p[1], v.th * 0.16, v.th * 0.13, 0, 0, Math.PI * 2); ctx.fill(); }
  const c = shade(col, K);
  prism(ctx, v, x0, y0, x1, y1, 0.3, 0.75, { front: shade(col, 0.82 * K), side: shade(col, 0.64 * K), top: c, edge: 'rgba(0,0,0,.35)' });
  const [c0, c1, c2, c3] = along === 'x' ? [x0 + 0.5, y0 + 0.08, x1 - 0.55, y1 - 0.08] : [x0 + 0.08, y0 + 0.5, x1 - 0.08, y1 - 0.55];
  const cab = prism(ctx, v, c0, c1, c2, c3, 1.05, 0.6, { front: shade('#3b5068', K), side: shade('#2a3a4d', K), top: shade(col, 0.95 * K), edge: 'rgba(0,0,0,.4)' });
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; line(ctx, cab.a2, cab.b2);
  if (lights) {
    const p = along === 'x' ? P3(v, x1, y, 0.75) : P3(v, x, y1, 0.75);
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], v.th * 1.6);
    g.addColorStop(0, 'rgba(255,240,200,.6)'); g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g; ctx.fillRect(p[0] - v.th * 1.6, p[1] - v.th * 1.6, v.th * 3.2, v.th * 3.2);
    const q = along === 'x' ? P3(v, x0, y, 0.75) : P3(v, x, y0, 0.75); ctx.fillStyle = '#ef4444'; ctx.fillRect(q[0] - 1.5, q[1] - 1, 3, 2);
  }
}
function lamp(ctx, v, x, y, on) {
  const b = P3(v, x, y, 0), t = P3(v, x, y, 7.5);
  ctx.strokeStyle = '#3f4652'; ctx.lineWidth = Math.max(1.2, v.th * 0.08);
  ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(t[0], t[1]); ctx.quadraticCurveTo(t[0] + v.th * 0.2, t[1] - v.th * 0.15, t[0] + v.th * 0.45, t[1] + v.th * 0.05); ctx.stroke(); ctx.lineWidth = 1;
  ctx.fillStyle = on ? '#fff3c4' : '#6b7280'; ctx.beginPath(); ctx.ellipse(t[0] + v.th * 0.45, t[1] + v.th * 0.08, v.th * 0.16, v.th * 0.06, 0, 0, Math.PI * 2); ctx.fill();
}
function lampGlow(ctx, v, x, y) {
  const g0 = P3(v, x + 0.3, y + 0.3, 0), r = v.th * 2.6;
  ctx.save(); ctx.translate(g0[0], g0[1]); ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, 'rgba(255,220,140,.38)'); g.addColorStop(1, 'rgba(255,220,140,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  const t = P3(v, x, y, 7.5); const g2 = ctx.createRadialGradient(t[0] + v.th * 0.45, t[1], 0, t[0] + v.th * 0.45, t[1], v.th * 0.9);
  g2.addColorStop(0, 'rgba(255,236,180,.55)'); g2.addColorStop(1, 'rgba(255,236,180,0)'); ctx.fillStyle = g2; ctx.fillRect(t[0] - v.th, t[1] - v.th, v.th * 3, v.th * 2);
}
function condenser(ctx, v, x, y, z, t, on, k, K) {
  prism(ctx, v, x, y, x + 1.2, y + 1.2, z, 1.5, { front: shade('#d5dbe2', K), side: shade('#a3adb9', K), top: shade('#eef2f6', K) });
  const f = faces(v, x, y, x + 1.2, y + 1.2, z, 1.5);
  ctx.strokeStyle = 'rgba(0,0,0,.18)'; for (let w = 0.2; w < 0.9; w += 0.15) line(ctx, f.F(0.08, w), f.F(0.92, w));
  const c = P3(v, x + 0.6, y + 0.6, z + 1.52), r = v.th * 0.36;
  ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.ellipse(c[0], c[1], r, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  const a = on ? t / 90 + k : k;
  ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = Math.max(1, v.th * 0.06);
  for (let i = 0; i < 3; i++) { const q = a + (i * Math.PI * 2) / 3; line(ctx, c, [c[0] + Math.cos(q) * r * 0.9, c[1] + Math.sin(q) * r * 0.45]); }
  ctx.lineWidth = 1;
}
function generator(ctx, v, x, y, t, running, k, parts, K) {
  const f = prism(ctx, v, x, y, x + 2.2, y + 1.1, 0, 2.3, { front: shade('#e3a81d', K), side: shade('#b9820f', K), top: shade('#f2c230', K) });
  ctx.strokeStyle = 'rgba(0,0,0,.25)';
  for (let u = 0.12; u < 0.9; u += 0.1) line(ctx, f.F(u, 0.25), f.F(u, 0.8));
  poly(ctx, quad(f.F, 0, 1, 0, 0.1), shade('#3f3f46', K));
  const p = P3(v, x + 1.8, y + 0.55, 2.3), q = P3(v, x + 1.8, y + 0.55, 3.4);
  ctx.strokeStyle = '#374151'; ctx.lineWidth = Math.max(1.5, v.th * 0.11); line(ctx, p, q); ctx.lineWidth = 1;
  if (running) parts.push(q);
  const s = f.F(0.12, 0.85);
  ctx.fillStyle = running ? (Math.floor(t / 400 + k) % 2 ? '#22c55e' : '#16a34a') : '#475569'; ctx.fillRect(s[0], s[1], 2.5, 2.5);
}
function fenceLine(ctx, v, pts, h, K) {
  ctx.strokeStyle = shade('#cbd5e1', K * 0.9); ctx.lineWidth = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 1.4));
    const A = P3(v, ax, ay, h), B = P3(v, bx, by, h), A0 = P3(v, ax, ay, 0), B0 = P3(v, bx, by, 0);
    poly(ctx, [A0, B0, B, A], 'rgba(148,163,184,.13)');
    ctx.lineWidth = 1.5; line(ctx, A, B); ctx.lineWidth = 1;
    ctx.beginPath(); for (let k = 0; k <= n; k++) { const u = k / n, p = lerp(A0, B0, u), q = lerp(A, B, u); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); } ctx.stroke();
  }
}
function logoBadge(ctx, state, sz, color) {
  rrect(ctx, 0, -sz, sz, sz, Math.max(2, sz * 0.2)); ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '800 ' + sz * 0.58 + 'px Inter, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText((DCT.sim.company.name(state)[0] || 'D').toUpperCase(), sz / 2, -sz / 2 + 1);
}

/**
 * Ordem de desenho: caixas alinhadas aos eixos não se sobrepõem, então uma está
 * atrás da outra quando termina antes dela em x ou em y. Ordenação topológica
 * (empates e ciclos resolvidos pela soma x+y).
 */
function depthOrder(items) {
  const n = items.length, E = 0.01;
  const indeg = new Array(n).fill(0), out = items.map(() => []);
  for (let i = 0; i < n; i++) {
    const a = items[i].bb; if (!a) continue;
    for (let j = i + 1; j < n; j++) {
      const b = items[j].bb; if (!b) continue;
      const ab = a[2] <= b[0] + E || a[3] <= b[1] + E, ba = b[2] <= a[0] + E || b[3] <= a[1] + E;
      if (ab && !ba) { out[i].push(j); indeg[j]++; } else if (ba && !ab) { out[j].push(i); indeg[i]++; }
    }
  }
  const order = [], done = new Array(n).fill(false);
  const ready = []; for (let i = 0; i < n; i++) if (!indeg[i]) ready.push(i);
  while (order.length < n) {
    if (!ready.length) { let k = -1; for (let i = 0; i < n; i++) if (!done[i] && (k < 0 || items[i].d < items[k].d)) k = i; ready.push(k); indeg[k] = 0; }
    let bi = 0; for (let r = 1; r < ready.length; r++) if (items[ready[r]].d < items[ready[bi]].d) bi = r;
    const i = ready.splice(bi, 1)[0];
    if (done[i]) continue;
    done[i] = true; order.push(items[i]);
    for (const j of out[i]) if (!done[j] && --indeg[j] === 0) ready.push(j);
  }
  return order;
}

/* ---------- Gramado (manchas fixas por nível) ---------- */
const patchCache = new Map();
function grassPatches(lvl, X0, Y0, X1, Y1) {
  if (patchCache.has(lvl)) return patchCache.get(lvl);
  const out = [];
  for (let i = 0; i < 160; i++) {
    const h = hash('gp' + lvl + ':' + i);
    out.push([X0 + ((h % 1000) / 1000) * (X1 - X0), Y0 + (((h >>> 10) % 1000) / 1000) * (Y1 - Y0), 0.6 + ((h >>> 20) % 10) / 6, (h >>> 4) % 2]);
  }
  patchCache.set(lvl, out);
  return out;
}

const smoke = [];
let lastT = 0;
const ext = { inv: -1, truck: null }; // caminhão de entrega

/** Guarda-chuva aberto acima da cabeça (screen space). */
function umbrella(ctx, x, y, r, col) {
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + r * 1.1); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.55, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.18, r * 0.35, r * 0.18, 0, Math.PI, 0); ctx.fill();
}

/** Caminhão-baú de entrega (anda no sentido +x; a cabine fica à frente). */
function truck(ctx, v, x, y, color, lights, K, brand) {
  const Wc = 1.15, x0 = x - 2.4, xc = x + 0.15, x1 = x + 1.2, y0 = y - Wc / 2, y1 = y + Wc / 2;
  poly(ctx, tileQ(v, x0 + 0.08, y0 + 0.08, x1 + 0.2, y1 + 0.2), 'rgba(0,0,0,.3)');
  ctx.fillStyle = '#0b0d10';
  for (const wx of [x0 + 0.5, x0 + 1.1, x1 - 0.45]) for (const wy of [y0, y1]) { const p = P3(v, wx, wy, 0.4); ctx.beginPath(); ctx.ellipse(p[0], p[1], v.th * 0.2, v.th * 0.16, 0, 0, Math.PI * 2); ctx.fill(); }
  // chassi
  prism(ctx, v, x0, y0 + 0.05, x1, y1 - 0.05, 0.35, 0.3, { front: shade('#1f2937', K), side: shade('#111827', K), top: shade('#374151', K) });
  // baú
  const f = prism(ctx, v, x0, y0, xc, y1, 0.65, 2.6, { front: shade('#f8fafc', 0.95 * K), side: shade('#e2e8f0', 0.8 * K), top: shade('#ffffff', K), edge: 'rgba(0,0,0,.3)' });
  poly(ctx, quad(f.F, 0, 1, 0.12, 0.26), color);
  onFace(ctx, f.F, 0.06, 0.62, () => { ctx.fillStyle = shade('#0f172a', Math.max(0.6, K)); ctx.font = '800 ' + v.th * 0.42 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(String(brand || '').toUpperCase(), 0, 0); ctx.font = '700 ' + v.th * 0.26 + 'px Inter'; ctx.fillStyle = shade('#475569', Math.max(0.6, K)); ctx.fillText('ENTREGA DE EQUIPAMENTOS', 0, v.th * 0.36); });
  // cabine
  const c = prism(ctx, v, xc + 0.05, y0 + 0.04, x1, y1 - 0.04, 0.65, 1.9, { front: shade(color, 0.85 * K), side: shade(color, 0.68 * K), top: shade(color, K), edge: 'rgba(0,0,0,.35)' });
  poly(ctx, quad(c.S, 0.1, 0.9, 0.5, 0.92), shade('#93c5fd', 0.55 * K + 0.2), 'rgba(0,0,0,.3)');
  poly(ctx, quad(c.F, 0.15, 0.85, 0.5, 0.9), shade('#93c5fd', 0.5 * K + 0.2), 'rgba(0,0,0,.3)');
  if (lights) {
    const p = P3(v, x1, y, 1.0);
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], v.th * 2);
    g.addColorStop(0, 'rgba(255,240,200,.65)'); g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g; ctx.fillRect(p[0] - v.th * 2, p[1] - v.th * 2, v.th * 4, v.th * 4);
  }
}

/** Quadro da vista externa. Retorna { hits: [{ id, poly, tip }], rain, night }. */
let skyCity = null;
/** Céu atrás da maquete: cor pela hora, horizonte, lua, estrelas e a cidade ao longe. */
function drawSky(ctx, W, H, o) {
  const { hr, night, dusk, rain, storm, cloudy, t, cityDark, city } = o;
  const sc = sceneOf(city);
  const morning = hr < 12;
  const top = night ? '#070b16' : dusk ? '#1d1a33' : storm ? '#151a22' : rain ? '#1c232d' : cloudy ? '#202a38' : '#1b2c46';
  const mid = night ? '#101a2e' : dusk ? (morning ? '#4a3550' : '#5a3348') : storm ? '#232a33' : rain ? '#2a333f' : cloudy ? '#34404f' : '#2f4a6b';
  const hor = night ? '#1a2238' : dusk ? (morning ? '#c9825a' : '#d06a45') : storm ? '#2c333c' : rain ? '#3a434e' : cloudy ? '#4a5563' : '#5d7c9c';
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top); g.addColorStop(0.5, mid); g.addColorStop(0.72, hor); g.addColorStop(1, '#0b0d11');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // brilho do horizonte (sol nascendo/se pondo, ou a cidade à noite)
  const hy = H * 0.7;
  const glow = ctx.createRadialGradient(W * (morning ? 0.25 : 0.75), hy, 10, W * (morning ? 0.25 : 0.75), hy, W * 0.55);
  glow.addColorStop(0, dusk ? 'rgba(255,170,90,.28)' : night ? (cityDark ? 'rgba(0,0,0,0)' : 'rgba(255,190,120,.08)') : 'rgba(255,255,255,.05)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  // estrelas (piscam devagar) e lua
  if ((night || dusk) && !rain && !storm) {
    const a0 = night ? 1 : 0.35;
    for (let i = 0; i < 110; i++) {
      const s = hash('st' + i), x = (s % 1000) / 1000 * W, y = ((s >>> 10) % 1000) / 1000 * H * 0.55;
      const tw = 0.55 + 0.45 * Math.sin(t / (700 + (s % 900)) + i);
      const big = s % 13 === 0;
      ctx.fillStyle = 'rgba(255,255,255,' + (a0 * tw * (big ? 0.9 : 0.5)) + ')';
      ctx.fillRect(x, y, big ? 1.8 : 1.1, big ? 1.8 : 1.1);
    }
    if (night && !cloudy) {
      const mx = W * 0.84, my = H * 0.14, r = Math.max(14, W * 0.014);
      const mg = ctx.createRadialGradient(mx, my, r * 0.6, mx, my, r * 5); mg.addColorStop(0, 'rgba(220,230,255,.18)'); mg.addColorStop(1, 'rgba(220,230,255,0)');
      ctx.fillStyle = mg; ctx.fillRect(mx - r * 5, my - r * 5, r * 10, r * 10);
      ctx.fillStyle = '#e8ecf5'; ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(160,170,190,.35)';
      for (const [dx, dy, rr] of [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.16], [-0.05, 0.35, 0.12]]) { ctx.beginPath(); ctx.arc(mx + dx * r, my + dy * r, rr * r, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  // cidade ao longe: silhuetas com janelas acesas à noite (desenhada uma vez e reaproveitada)
  const base = H * 0.74;
  const key = [W, H, night, dusk, cityDark, city].join('|');
  if (!skyCity || skyCity.key !== key) {
    const c = document.createElement('canvas'); const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    const x2 = c.getContext('2d'); x2.setTransform(dpr, 0, 0, dpr, 0, 0);
    const beacons = [];
    const seed = [...String(city)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 99991, 7);
    if (sc.mountains) drawMountains(x2, W, base + 4, sc.mountains, night ? ['#0d1424', '#111a2c'] : dusk ? ['#2a2236', '#30283e'] : ['#2a3a52', '#2f4058'], sc.snowcap, seed);
    const dens = [0.6, 0.6, 1, 1.35][sc.dense] || 1;
    for (let layer = 0; layer < 2; layer++) {
      const col = layer ? (night ? '#0c1220' : dusk ? '#241c2c' : '#1c2533') : (night ? '#111a2c' : dusk ? '#2e2436' : '#253042');
      let x = -20 + layer * 37, k = 0;
      while (x < W + 20) {
        const s = hash('cty' + city + layer + ':' + k++), w = 18 + (s % 46), h = ((layer ? 26 : 14) + ((s >>> 7) % (layer ? 90 : 60))) * dens;
        x2.fillStyle = col; x2.fillRect(x, base - h + layer * 6, w, h + 40);
        if (night && !cityDark && layer) {
          for (let wy = base - h + 12; wy < base; wy += 7) for (let wx = x + 4; wx < x + w - 4; wx += 6) {
            const q = hash('w' + k + ':' + Math.round(wx - x) + ':' + Math.round(wy - base));
            if (q % 5 === 0) { x2.fillStyle = q % 3 ? 'rgba(255,214,140,.55)' : 'rgba(170,200,255,.45)'; x2.fillRect(wx, wy, 2, 2.5); }
          }
        }
        if (layer && s % 7 === 0) beacons.push([x + w / 2 - 1, base - h + layer * 6 - 4, k]);
        x += w + 2 + (s >>> 13) % 10;
      }
    }
    // marco da cidade e palmeiras no horizonte
    const front = night ? '#0c1220' : dusk ? '#241c2c' : '#1c2533';
    if (sc.landmark) drawLandmark(x2, sc.landmark, W * 0.64, base + 6, Math.max(0.9, H / 620), front, night && !cityDark);
    if (sc.biome === 'tropical') for (let i = 0; i < 7; i++) { const px = (hash('palm' + city + i) % 1000) / 1000 * W; drawPalmSilhouette(x2, px, base + 8, 30 + (i % 3) * 8, front); }
    skyCity = { key, c, beacons };
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(skyCity.c, 0, 0); ctx.restore();
  for (const [bx, by, k] of skyCity.beacons) { ctx.fillStyle = Math.floor(t / 700 + k) % 2 ? 'rgba(255,60,60,.9)' : 'rgba(255,60,60,.25)'; ctx.fillRect(bx, by, 2, 2); }
  // névoa sobre a cidade para separar da maquete
  const fog = ctx.createLinearGradient(0, base - 60, 0, H);
  fog.addColorStop(0, 'rgba(11,13,17,0)'); fog.addColorStop(0.35, 'rgba(11,13,17,.55)'); fog.addColorStop(1, '#0b0d11');
  ctx.fillStyle = fog; ctx.fillRect(0, base - 60, W, H - base + 60);
}

export function drawExterior(canvas, state, cam, t) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  if (!cssW || !cssH) return { hits: [] };
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) { canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const lvl = siteTier(state);
  const Lo = layout(lvl, hallExtra(state));
  const v = makeView({ room: { width: Lo.W, height: Lo.H } }, { ...cam, rot: 0 }, cssW, cssH);
  const { th } = v;
  const dt = lastT ? Math.min(0.1, Math.max(0, (t - lastT) / 1000)) : 0; lastT = t;
  const color = DCT.sim.company.color(state);
  const name = DCT.sim.company.name(state);
  const hr = ((state.time.hour % 24) + 24) % 24;
  const day = Math.floor(state.time.hour / 24);
  const Wx = DCT.sim.weather ? DCT.sim.weather.current(state) : { kind: 'sol' };
  const rain = Wx.kind === 'chuva' || Wx.kind === 'tempestade', storm = Wx.kind === 'tempestade';
  const cloudy = Wx.kind === 'nublado', hot = Wx.kind === 'calor', cold = Wx.kind === 'frio';
  const hol = DCT.sim.weather ? DCT.sim.weather.holiday(state) : null;
  const traffic = DCT.sim.weather ? DCT.sim.weather.traffic(state) : 1;
  const inaug = state.inauguration && state.time.hour < state.inauguration.until ? state.inauguration : null;
  const night = hr >= 19 || hr < 6;
  const dusk = (hr >= 17 && hr < 19) || (hr >= 5 && hr < 7);
  const K = night ? 0.42 : storm ? 0.66 : rain ? 0.78 : cloudy ? 0.88 : dusk ? 0.85 : 1; // luz do ambiente
  const T = (hex, f = 1) => shade(hex, f * K);
  const sun = night ? null : sunOf(hr, rain || cloudy);
  const cityDark = !state.power.utilityUp;
  const ownLights = state.power.itPowered !== false;
  const hits = [];
  const isCat = (c) => (f) => EQ[f.model].category === c;
  const gens = state.floor.filter(isCat('generator'));
  const coolers = state.floor.filter(isCat('cooling'));
  const genRun = state.power.mode === 'generator';
  const fire = state.incidents.some((i) => i.kind === 'fire' && i.status !== 'resolved');
  const posts = (state.staff && state.staff.posts) || [];
  const onDuty = posts.filter((p) => DCT.sim.staff.onDuty(state, p)).length;
  const V = state.visits || {};
  const visitSoon = V.pending && V.pending.at - state.time.hour <= 2;
  const visitNow = V.last && state.time.hour - V.last.at <= 1;

  // Base da maquete: terreno, calçada, rua e calçada do outro lado
  const IX0 = -3, IX1 = Lo.W + 3, IY0 = -3, YS = Lo.H, YR = Lo.H + 1.6, YR1 = Lo.H + 5.6, YF = YR1 + 1.4, IY1 = YF + 1.2;

  // Fundo (mesma identidade do mapa) com um tom do céu
  biomeNow = sceneOf(DCT.sim.sites.cityOf(state)).biome;
  drawSky(ctx, cssW, cssH, { hr, night, dusk, rain, storm, cloudy, t, cityDark, city: DCT.sim.sites.cityOf(state) });

  // Sombra da maquete sobre o "chão" do fundo
  { const c = P3(v, (IX0 + IX1) / 2, (IY0 + IY1) / 2, -SOIL); const w = (IX1 - IX0 + IY1 - IY0) * th * 0.62;
    const g = ctx.createRadialGradient(c[0], c[1] + th, 0, c[0], c[1] + th, w); g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(0, c[1] + th); ctx.scale(1, 0.32); ctx.translate(0, -(c[1] + th)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c[0], c[1] + th, w, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }

  // Corte da base: frente (y = IY1) e lateral (x = IX1), com as camadas da rua aparecendo no corte
  {
    const strata = (pts) => {
      poly(ctx, pts, vgrad(ctx, pts[3], pts[0], T('#6b4f36'), T('#3a2a1e')), 'rgba(0,0,0,.35)');
    };
    const front = [P3(v, IX0, IY1, -SOIL), P3(v, IX1, IY1, -SOIL), P3(v, IX1, IY1, 0), P3(v, IX0, IY1, 0)];
    strata(front);
    const side = [P3(v, IX1, IY1, -SOIL), P3(v, IX1, IY0, -SOIL), P3(v, IX1, IY0, 0), P3(v, IX1, IY1, 0)];
    poly(ctx, side, vgrad(ctx, side[3], side[0], T('#5a412c'), T('#2e2118')), 'rgba(0,0,0,.35)');
    // pedrinhas e raízes
    ctx.fillStyle = T('#8b7355');
    for (let i = 0; i < 70; i++) { const h = hash('pd' + i), u = (h % 1000) / 1000, w = ((h >>> 10) % 1000) / 1000;
      const p = i % 2 ? P3(v, IX0 + u * (IX1 - IX0), IY1, -0.8 - w * (SOIL - 1.2)) : P3(v, IX1, IY0 + u * (IY1 - IY0), -0.8 - w * (SOIL - 1.2));
      ctx.fillRect(p[0], p[1], 2, 1.5); }
    // faixa de grama/asfalto no topo do corte
    poly(ctx, [P3(v, IX0, IY1, -0.6), P3(v, IX1, IY1, -0.6), P3(v, IX1, IY1, 0), P3(v, IX0, IY1, 0)], T('#3f7a35'));
    const bands = [[IY0, YS, '#3f7a35'], [YS, YR, '#9c978e'], [YR, YR1, '#26282c'], [YR1, YF, '#9c978e'], [YF, IY1, '#3f7a35']];
    for (const [a, b, c] of bands) poly(ctx, [P3(v, IX1, b, -0.6), P3(v, IX1, a, -0.6), P3(v, IX1, a, 0), P3(v, IX1, b, 0)], T(c, 0.85));
    poly(ctx, [P3(v, IX1, YR1, -1.3), P3(v, IX1, YR, -1.3), P3(v, IX1, YR, -0.6), P3(v, IX1, YR1, -0.6)], T('#6f6a62', 0.8)); // brita da base da rua
  }

  // Topo: gramado
  poly(ctx, tileQ(v, IX0, IY0, IX1, YS), T('#5f9a4c'));
  poly(ctx, tileQ(v, IX0, YF, IX1, IY1), T('#5f9a4c'));
  // listras de corte de grama dentro do terreno
  for (let x = 0; x < Lo.W; x += 2) poly(ctx, tileQ(v, x, 0, Math.min(Lo.W, x + 1), Lo.H), 'rgba(255,255,255,' + (night ? 0.015 : 0.045) + ')');
  for (const [x, y, r, k] of grassPatches(lvl, IX0, IY0, IX1, YS)) {
    const p = P3(v, x, y, 0); ctx.fillStyle = k ? 'rgba(20,60,20,' + (0.06 * K) + ')' : 'rgba(200,230,140,' + (0.045 * K) + ')';
    ctx.beginPath(); ctx.ellipse(p[0], p[1], r * th, r * th * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Calçadas com piso intertravado, meio-fio, rua com faixas
  const sidewalk = (y0, y1) => {
    poly(ctx, tileQ(v, IX0, y0, IX1, y1), T('#cdc7bc'));
    ctx.strokeStyle = 'rgba(0,0,0,' + 0.07 * K + ')';
    for (let x = Math.ceil(IX0); x < IX1; x += 1) line(ctx, P3(v, x, y0, 0), P3(v, x, y1, 0));
    line(ctx, P3(v, IX0, (y0 + y1) / 2, 0), P3(v, IX1, (y0 + y1) / 2, 0));
  };
  sidewalk(YS, YR); sidewalk(YR1, YF);
  poly(ctx, tileQ(v, IX0, YR, IX1, YR1), T('#33363c'));
  poly(ctx, tileQ(v, IX0, YR - 0.12, IX1, YR), T('#e7e2d8')); poly(ctx, tileQ(v, IX0, YR1, IX1, YR1 + 0.12), T('#e7e2d8'));
  if (rain) { poly(ctx, tileQ(v, IX0, YR, IX1, YR1), 'rgba(160,180,210,.12)'); }
  ctx.strokeStyle = T('#facc15'); ctx.lineWidth = Math.max(1, th * 0.07);
  { const ym = (YR + YR1) / 2; for (let x = IX0 + 0.5; x < IX1 - 1; x += 2.2) line(ctx, P3(v, x, ym, 0), P3(v, x + 1.2, ym, 0)); }
  ctx.lineWidth = 1;
  // faixa de pedestres em frente à entrada
  { const ex = Lo.entrance[0]; for (let k = 0; k < 6; k++) { const y = YR + 0.25 + k * 0.62; poly(ctx, tileQ(v, ex - 1, y, ex + 1, y + 0.36), T('#f1f5f9', 0.95)); } }
  // bueiros
  ctx.fillStyle = T('#1c1e22'); for (let x = IX0 + 6; x < IX1; x += 13) { const p = P3(v, x, YR + 0.35, 0); ctx.beginPath(); ctx.ellipse(p[0], p[1], th * 0.3, th * 0.15, 0, 0, Math.PI * 2); ctx.fill(); }

  // Pisos internos: acesso de carros, calçada até a porta, estacionamento, pátios
  const concrete = T('#aaa59c');
  { const ax = Lo.drive, y0 = Lo.parking ? Lo.parking.y1 - 0.3 : Lo.yard ? Lo.yard.y1 : Lo.H - 2; poly(ctx, tileQ(v, ax, Math.min(y0, Lo.H - 0.5), ax + 2.4, YR), concrete); }
  { const [ex, ey] = Lo.entrance; poly(ctx, tileQ(v, ex - 0.8, ey - 0.3, ex + 0.8, YS), T('#d9d3c7'));
    ctx.strokeStyle = 'rgba(0,0,0,' + 0.08 * K + ')'; for (let y = Math.ceil(ey); y < YS; y += 0.8) line(ctx, P3(v, ex - 0.8, y, 0), P3(v, ex + 0.8, y, 0)); }
  if (Lo.parking) {
    const p = Lo.parking;
    poly(ctx, tileQ(v, p.x0 - 0.15, p.y0 - 0.15, p.x1 + 0.15, p.y1 + 0.15), T('#d1ccc2'));
    poly(ctx, tileQ(v, p.x0, p.y0, p.x1, p.y1), T('#4a4d53'));
    ctx.strokeStyle = 'rgba(255,255,255,' + 0.6 * K + ')';
    for (let x = p.x0 + 0.25; x < p.x1 - 0.5; x += 1.4) for (const [ya, yb] of [[p.y0 + 0.15, p.y0 + 2.3], [p.y1 - 2.3, p.y1 - 0.15]]) line(ctx, P3(v, x, ya, 0), P3(v, x, yb, 0));
    // seta de circulação
    ctx.fillStyle = 'rgba(255,255,255,' + 0.5 * K + ')'; { const m = (p.y0 + p.y1) / 2; poly(ctx, [P3(v, p.x0 + 2, m - 0.15, 0), P3(v, p.x0 + 3.2, m - 0.15, 0), P3(v, p.x0 + 3.2, m - 0.4, 0), P3(v, p.x0 + 3.8, m, 0), P3(v, p.x0 + 3.2, m + 0.4, 0), P3(v, p.x0 + 3.2, m + 0.15, 0), P3(v, p.x0 + 2, m + 0.15, 0)], ctx.fillStyle); }
  }
  for (const Y of [Lo.yard, Lo.sub].filter(Boolean)) {
    poly(ctx, tileQ(v, Y.x0, Y.y0, Y.x1, Y.y1), T('#9b968d'), 'rgba(0,0,0,.2)');
    ctx.fillStyle = 'rgba(0,0,0,' + 0.08 * K + ')';
    for (let i = 0; i < 90; i++) { const h = hash('br' + Y.x0 + i), p = P3(v, Y.x0 + ((h % 1000) / 1000) * (Y.x1 - Y.x0), Y.y0 + (((h >>> 10) % 1000) / 1000) * (Y.y1 - Y.y0), 0); ctx.fillRect(p[0], p[1], 2, 1); }
  }

  // Objetos com profundidade
  const items = [], smokeSrc = [], shadows = [], roundShadows = [];
  const push = (d, fn, bb) => items.push({ d, fn, bb });
  const winLit = (k, base) => night && ownLights && (hash('w' + k) % 100) / 100 < base;

  /**
   * Prédio com acabamento: fachada com degradê, rodapé escuro, platibanda e
   * laje do telhado rebaixada. pal: { wall, roof, trim }.
   */
  const bldg = (x0, y0, x1, y1, h, pal) => {
    const f = faces(v, x0, y0, x1, y1, 0, h);
    poly(ctx, [f.a, f.b, f.b2, f.a2], vgrad(ctx, f.a2, f.a, T(pal.wall, 1.06), T(pal.wall, 0.9)), 'rgba(0,0,0,.3)');
    poly(ctx, [f.b, f.c, f.c2, f.b2], vgrad(ctx, f.b2, f.b, T(pal.wall, 0.82), T(pal.wall, 0.68)), 'rgba(0,0,0,.3)');
    const pl = Math.min(0.12, 0.8 / h);
    poly(ctx, quad(f.F, 0, 1, 0, pl), T(pal.wall, 0.55)); poly(ctx, quad(f.S, 0, 1, 0, pl), T(pal.wall, 0.45));
    // telhado com platibanda
    const e = Math.min(0.35, (x1 - x0) * 0.05), dz = 0.9;
    const inner = tileQ(v, x0 + e, y0 + e, x1 - e, y1 - e, h);
    poly(ctx, f.top, T(pal.trim, 0.7));
    ctx.save(); ctx.beginPath(); ctx.moveTo(inner[0][0], inner[0][1]); for (const p of inner.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); ctx.clip();
    const floor = tileQ(v, x0 + e, y0 + e, x1 - e, y1 - e, h - dz);
    poly(ctx, floor, T(pal.roof));
    ctx.strokeStyle = 'rgba(0,0,0,' + 0.1 * K + ')';
    for (let x = x0 + e + 1.2; x < x1 - e; x += 1.2) line(ctx, P3(v, x, y0 + e, h - dz), P3(v, x, y1 - e, h - dz));
    ctx.restore();
    ctx.beginPath(); for (const ring of [f.top, inner]) { ctx.moveTo(ring[0][0], ring[0][1]); for (const p of ring.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); }
    ctx.fillStyle = T(pal.trim); ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,' + 0.25 * K + ')'; ctx.beginPath(); ctx.moveTo(f.a2[0], f.a2[1]); ctx.lineTo(f.b2[0], f.b2[1]); ctx.lineTo(f.c2[0], f.c2[1]); ctx.stroke();
    return { ...f, roofZ: h - dz };
  };
  const shadowOf = (x0, y0, x1, y1, h) => shadows.push([x0, y0, x1, y1, h]);

  // Prédio comercial (nível 1)
  if (Lo.tower) {
    const Tw = Lo.tower, fh = 3.4, H = Tw.floors * fh;
    shadowOf(Tw.x0, Tw.y0, Tw.x1, Tw.y1, H);
    push(Tw.x1 + Tw.y1, () => {
      const b = bldg(Tw.x0, Tw.y0, Tw.x1, Tw.y1, H, { wall: '#d9cfbf', roof: '#6b6f76', trim: '#efe8dc' });
      const nF = 7, nS = 6;
      const win = (fc, u0, u1, w0, w1, col) => {
        poly(ctx, quad(fc, u0 - 0.012, u1 + 0.012, w0 - 0.006, w1 + 0.006), T('#8f8676'));
        poly(ctx, quad(fc, u0, u1, w0, w1), col);
        if (!night) poly(ctx, quad(fc, u0, (u0 + u1) / 2, w0 + (w1 - w0) * 0.5, w1), 'rgba(255,255,255,.18)');
        ctx.strokeStyle = 'rgba(255,255,255,' + 0.5 * K + ')'; line(ctx, fc(u0 - 0.015, w0 - 0.01), fc(u1 + 0.015, w0 - 0.01));
      };
      for (let f = 1; f < Tw.floors; f++) {
        const w0 = (f * fh + 1) / H, w1 = (f * fh + 2.7) / H, own = f === Tw.own;
        const g = (k) => (own ? (night && ownLights ? '#b9dcff' : T('#8fb8e0')) : cityDark && night ? '#121722' : winLit('t' + f + k, 0.4) ? '#ffd889' : T(['#7d9fc4', '#91b2d6', '#6d90b8'][hash('g' + f + k) % 3]));
        for (let k = 0; k < nF; k++) win(b.F, (k + 0.2) / nF, (k + 0.8) / nF, w0, w1, g('f' + k));
        for (let k = 0; k < nS; k++) win(b.S, (k + 0.2) / nS, (k + 0.8) / nS, w0, w1, g('s' + k));
      }
      // térreo: lojas com toldos
      const shops = [['FARMÁCIA', '#16a34a'], ['CAFÉ', '#b45309'], ['BANCO 24H', '#1d4ed8']];
      shops.forEach(([nm, c], i) => {
        const u0 = 0.04 + i * 0.32, u1 = u0 + 0.28;
        poly(ctx, quad(b.F, u0, u1, 0.35 / H, 2.7 / H), night ? (cityDark ? '#111827' : '#f6d38a') : T('#8fb2d2'), 'rgba(0,0,0,.4)');
        const a0 = b.F(u0, 3.1 / H), a1 = b.F(u1, 3.1 / H), d = th * 0.32;
        poly(ctx, [a0, a1, [a1[0] - d, a1[1] + d * 0.5 + th * 0.25], [a0[0] - d, a0[1] + d * 0.5 + th * 0.25]], T(c));
        onFace(ctx, b.F, u0 + 0.02, 3.35 / H, () => { ctx.fillStyle = T('#1f2937'); ctx.font = '800 ' + th * 0.3 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(nm, 0, 0); });
      });
      // andar da empresa: faixa na cor e logo
      const w0 = (Tw.own * fh + 0.25) / H;
      poly(ctx, quad(b.F, 0, 1, w0, w0 + 0.6 / H), color); poly(ctx, quad(b.S, 0, 1, w0, w0 + 0.6 / H), shade(color.length === 7 ? color : '#4c8dff', 0.8));
      onFace(ctx, b.F, 0.04, (Tw.own * fh + 3.3) / H, () => {
        const sz = th * 0.66; if (night) { ctx.shadowColor = color; ctx.shadowBlur = 12; } logoBadge(ctx, state, sz, color); ctx.shadowBlur = 0;
        ctx.fillStyle = night ? '#f8fafc' : '#0f172a'; ctx.font = '800 ' + th * 0.44 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(name, sz + th * 0.2, -sz * 0.25);
      });
      // splits da sala de servidores pendurados na lateral, no andar da empresa
      const nAc = Math.min(6, Math.max(1, coolers.length));
      for (let k = 0; k < nAc; k++) {
        const u = (k + 0.5) / nAc, p = b.S(u, (Tw.own * fh + 0.55) / H), s = th * 0.46;
        ctx.fillStyle = T('#eef0f2'); ctx.fillRect(p[0] - s / 2, p[1] - s * 0.5, s, s * 0.7); ctx.strokeStyle = T('#9ca3af'); ctx.strokeRect(p[0] - s / 2, p[1] - s * 0.5, s, s * 0.7);
        ctx.beginPath(); ctx.arc(p[0], p[1] - s * 0.15, s * 0.22, 0, Math.PI * 2); ctx.stroke();
        if (state.power.coolingPowered) { const a = t / 80 + k; line(ctx, [p[0] + Math.cos(a) * s * 0.2, p[1] - s * 0.15 + Math.sin(a) * s * 0.2], [p[0] - Math.cos(a) * s * 0.2, p[1] - s * 0.15 - Math.sin(a) * s * 0.2]); }
      }
      // portaria e marquise
      { const x = Lo.entrance[0]; prism(ctx, v, x - 1.3, Tw.y1, x + 1.3, Tw.y1 + 0.9, 3, 0.35, { front: T('#e5e7eb'), side: T('#cbd5e1'), top: T('#f8fafc') }); }
      poly(ctx, quad(b.F, 0.47, 0.53, 0, 2.8 / H), night ? '#fde68a' : T('#3a4a5c'), 'rgba(0,0,0,.5)');
      // telhado: casa de máquinas, caixa d'água e antena
      prism(ctx, v, Tw.x0 + 1, Tw.y0 + 1, Tw.x0 + 3.4, Tw.y0 + 3, b.roofZ, 3, { front: T('#d9cfbf', 0.95), side: T('#d9cfbf', 0.78), top: T('#8f897e') });
      prism(ctx, v, Tw.x0 + 1.3, Tw.y0 + 1.2, Tw.x0 + 3, Tw.y0 + 2.7, b.roofZ + 3, 1.8, { front: T('#9ca3af'), side: T('#6b7280'), top: T('#d1d5db') });
      const an = P3(v, Tw.x1 - 1, Tw.y0 + 1, b.roofZ), an2 = P3(v, Tw.x1 - 1, Tw.y0 + 1, H + 6);
      ctx.strokeStyle = '#6b7280'; line(ctx, an, an2);
      ctx.fillStyle = Math.floor(t / 700) % 2 ? '#ef4444' : '#7f1d1d'; ctx.beginPath(); ctx.arc(an2[0], an2[1], 2.2, 0, Math.PI * 2); ctx.fill();
      onFace(ctx, b.F, 0.3, 1, () => { ctx.fillStyle = night && !cityDark ? '#fef3c7' : T('#4b5563'); ctx.font = '800 ' + th * 0.36 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText('EDIFÍCIO PAULISTA OFFICE', 0, -2); });
      hits.push({ id: 'dc', poly: b.sil, tip: ['Edifício comercial', 'A empresa aluga o ' + (Tw.own + 1) + 'º andar: escritório e sala de servidores', 'Clique para entrar na sala'] });
    }, [Tw.x0, Tw.y0, Tw.x1, Tw.y1 + 0.9]);
  }

  // Hall de dados (níveis 2 a 4)
  const drawHall = (Hd, key) => {
    const hm = Hd.h;
    const pal = lvl === 4 ? { wall: '#eceef1', roof: '#8a919b', trim: '#ffffff' } : lvl === 3 ? { wall: '#4a5462', roof: '#353b45', trim: '#6b7584' } : { wall: '#b8bec7', roof: '#646b75', trim: '#dde1e6' };
    const light = lvl === 4;
    shadowOf(Hd.x0, Hd.y0, Hd.x1, Hd.y1, hm);
    push(Hd.x1 + Hd.y1, () => {
      const b = bldg(Hd.x0, Hd.y0, Hd.x1, Hd.y1, hm, pal);
      // painel metálico: nervuras e juntas
      ctx.strokeStyle = light ? 'rgba(0,0,0,' + 0.07 * K + ')' : 'rgba(255,255,255,' + 0.06 * K + ')';
      for (let u = 0.01; u < 1; u += 0.5 / (Hd.x1 - Hd.x0)) line(ctx, b.F(u, 0.1), b.F(u, 0.97));
      for (let u = 0.01; u < 1; u += 0.5 / (Hd.y1 - Hd.y0)) line(ctx, b.S(u, 0.1), b.S(u, 0.97));
      ctx.strokeStyle = 'rgba(0,0,0,' + 0.12 * K + ')'; line(ctx, b.F(0, 0.5), b.F(1, 0.5)); line(ctx, b.S(0, 0.5), b.S(1, 0.5));
      // faixa na cor da empresa
      poly(ctx, quad(b.F, 0, 1, 0.8, 0.86), color); poly(ctx, quad(b.S, 0, 1, 0.8, 0.86), shade(color.length === 7 ? color : '#4c8dff', 0.75));
      // halls novos: junta de dilatação e o nome de cada hall na fachada
      for (const sp of Hd.splits || []) {
        poly(ctx, quad(b.F, sp.u - 0.004, sp.u + 0.004, 0, 1), T(light ? '#9aa1ab' : '#2a3038'));
        onFace(ctx, b.F, sp.u + 0.01, 0.14, () => { ctx.fillStyle = light ? '#334155' : '#e2e8f0'; ctx.font = '800 ' + th * 0.42 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(sp.name.toUpperCase(), 0, 0); });
      }
      // venezianas de tomada de ar na lateral
      for (let k = 0; k < 4; k++) {
        const u0 = 0.52 + k * 0.11; poly(ctx, quad(b.S, u0, u0 + 0.08, 0.3, 0.68), T('#2b3038'), 'rgba(0,0,0,.4)');
        ctx.strokeStyle = T('#5b636e'); for (let w = 0.33; w < 0.67; w += 0.05) line(ctx, b.S(u0, w), b.S(u0 + 0.08, w));
      }
      // fita de LED no topo à noite
      if (night && ownLights) { ctx.strokeStyle = 'rgba(96,165,250,.9)'; ctx.lineWidth = 2; ctx.beginPath(); const a = b.F(0, 0.95), c = b.F(1, 0.95), d = b.S(1, 0.95); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke(); ctx.lineWidth = 1; }
      // logo e nome
      onFace(ctx, b.F, lvl === 4 && key === 'hall' ? 0.45 : 0.05, 0.7, () => {
        const sz = th * (lvl === 2 ? 1.1 : 1.45);
        if (night && ownLights) { ctx.shadowColor = color; ctx.shadowBlur = 14; }
        logoBadge(ctx, state, sz, color);
        ctx.fillStyle = light ? '#0f172a' : '#f8fafc'; if (night && light) ctx.fillStyle = '#e2e8f0';
        ctx.font = '800 ' + sz * 0.6 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(name.toUpperCase(), sz * 1.25, -sz * 0.26); ctx.shadowBlur = 0;
        ctx.font = '700 ' + sz * 0.28 + 'px Inter'; ctx.fillStyle = light ? '#64748b' : '#cbd5e1';
        ctx.fillText((Hd.name ? Hd.name + ' · ' : '') + 'DATA CENTER', sz * 1.27, sz * 0.12);
      });
      // porta de serviço
      poly(ctx, quad(b.F, 0.86, 0.9, 0.1, 0.32), T('#2b3038'), 'rgba(0,0,0,.4)');
      // doca de carga na lateral
      if (Lo.dock) {
        for (let k = 0; k < 3; k++) {
          const u0 = 0.08 + k * 0.13;
          poly(ctx, quad(b.S, u0, u0 + 0.1, 0.1, 0.42), T('#1f2937'), 'rgba(0,0,0,.5)');
          ctx.strokeStyle = 'rgba(255,255,255,' + 0.12 * K + ')'; for (let w = 0.13; w < 0.41; w += 0.035) line(ctx, b.S(u0, w), b.S(u0 + 0.1, w));
          poly(ctx, quad(b.S, u0 - 0.005, u0 + 0.105, 0.42, 0.45), '#facc15');
        }
        onFace(ctx, b.S, 0.08, 0.52, () => { ctx.fillStyle = '#facc15'; ctx.font = '800 ' + th * 0.38 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText('DOCA DE CARGA', 0, 0); });
      }
      // telhado: condensadoras/chillers pela refrigeração da sala
      const n = Math.min(lvl === 4 ? 12 : 10, Math.max(2, coolers.length));
      const cols = Math.ceil(n / 2), share = key === 'hall2' ? Math.floor(n / 2) : n;
      for (let i = 0; i < share; i++) {
        const cx = Hd.x0 + 1.4 + (i % cols) * Math.max(1.7, (Hd.x1 - Hd.x0 - 3) / cols), cy = Hd.y0 + 1.4 + Math.floor(i / cols) * 2.8;
        condenser(ctx, v, cx, cy, b.roofZ, t, state.power.coolingPowered, i, K);
      }
      // dutos no telhado
      prism(ctx, v, Hd.x0 + 1, Hd.y1 - 1.6, Hd.x1 - 1.5, Hd.y1 - 1.1, b.roofZ, 0.7, { front: T('#9aa3ad'), side: T('#7c858f'), top: T('#c2c9d1') });
      if (fire && key === 'hall') {
        const c = P3(v, (Hd.x0 + Hd.x1) / 2, (Hd.y0 + Hd.y1) / 2, hm);
        for (let i = 0; i < 9; i++) {
          const ph = ((t / 2600 + i / 9) % 1), r = th * (0.6 + ph * 2.2);
          ctx.fillStyle = 'rgba(60,60,66,' + (0.45 * (1 - ph)) + ')'; ctx.beginPath(); ctx.arc(c[0] + Math.sin(i * 7 + t / 900) * th * ph * 1.5, c[1] - ph * th * 9, r, 0, Math.PI * 2); ctx.fill();
        }
      }
      hits.push({ id: 'dc', poly: b.sil, tip: [Hd.name ? Hd.name + ' · sala de servidores' : 'Sala de servidores', DCT.sim.infra.racks(state).length + ' rack(s) · ' + coolers.length + ' unidade(s) de refrigeração no telhado', 'Clique para entrar na sala'] });
    }, [Hd.x0, Hd.y0, Hd.x1, Hd.y1]);
  };
  if (Lo.hall) drawHall(Lo.hall, 'hall');
  if (Lo.hall2) drawHall(Lo.hall2, 'hall2');

  // Recepção / prédio administrativo / sede de vidro
  if (Lo.lobby) {
    const Lb = Lo.lobby;
    shadowOf(Lb.x0, Lb.y0, Lb.x1, Lb.y1, Lb.h);
    push(Lb.x1 + Lb.y1, () => {
      const floors = Lb.floors || 1;
      const f = faces(v, Lb.x0, Lb.y0, Lb.x1, Lb.y1, 0, Lb.h);
      const glassF = night ? vgrad(ctx, f.a2, f.a, '#1a2b44', '#0f1a2b') : vgrad(ctx, f.a2, f.a, T('#b9d8f2'), T('#4f7aa6'));
      const glassS = night ? vgrad(ctx, f.b2, f.b, '#152338', '#0c1524') : vgrad(ctx, f.b2, f.b, T('#9cc2e6'), T('#3f6890'));
      poly(ctx, [f.a, f.b, f.b2, f.a2], glassF, 'rgba(15,23,42,.6)');
      poly(ctx, [f.b, f.c, f.c2, f.b2], glassS, 'rgba(15,23,42,.6)');
      // janelas acesas
      if (night && ownLights) for (let fl = 0; fl < floors; fl++) for (const [fc, n, s] of [[f.F, 8, 'F'], [f.S, 6, 'S']]) for (let k = 0; k < n; k++) if (winLit('lb' + s + fl + k, fl === 0 ? 0.95 : 0.5)) {
        const w0 = (fl + 0.08) / floors; poly(ctx, quad(fc, k / n + 0.004, (k + 1) / n - 0.004, w0, w0 + 0.84 / floors), 'rgba(255,214,140,.78)');
      }
      // reflexo diagonal
      if (!night) { const g = ctx.createLinearGradient(f.a2[0], f.a2[1], f.b[0], f.b[1]); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.45, 'rgba(255,255,255,.22)'); g.addColorStop(0.55, 'rgba(255,255,255,0)'); poly(ctx, [f.a, f.b, f.b2, f.a2], g); }
      // caixilhos
      ctx.strokeStyle = night ? 'rgba(148,163,184,.35)' : 'rgba(15,23,42,.35)';
      const nx = Math.round((Lb.x1 - Lb.x0) * 1.1), ny = Math.round((Lb.y1 - Lb.y0) * 1.1);
      for (let k = 0; k <= nx; k++) line(ctx, f.F(k / nx, 0), f.F(k / nx, 1));
      for (let k = 0; k <= ny; k++) line(ctx, f.S(k / ny, 0), f.S(k / ny, 1));
      for (let fl = 1; fl < floors; fl++) { const w = fl / floors; poly(ctx, quad(f.F, 0, 1, w - 0.01, w + 0.01), T('#e2e8f0')); poly(ctx, quad(f.S, 0, 1, w - 0.01, w + 0.01), T('#cbd5e1')); }
      // cobertura
      poly(ctx, f.top, T('#d8dde3'), 'rgba(0,0,0,.25)');
      ctx.strokeStyle = 'rgba(255,255,255,' + 0.35 * K + ')'; ctx.beginPath(); ctx.moveTo(f.a2[0], f.a2[1]); ctx.lineTo(f.b2[0], f.b2[1]); ctx.lineTo(f.c2[0], f.c2[1]); ctx.stroke();
      // porta e marquise
      const du = (Lo.entrance[0] - Lb.x0) / (Lb.x1 - Lb.x0);
      poly(ctx, quad(f.F, du - 0.08, du + 0.08, 0, Math.min(0.9, 2.6 / Lb.h)), night ? '#fde68a' : T('#2f3f52'), 'rgba(0,0,0,.5)');
      { const x = Lo.entrance[0]; prism(ctx, v, x - 1.5, Lb.y1, x + 1.5, Lb.y1 + 1.1, 3, 0.4, { front: T('#f1f5f9'), side: T('#cbd5e1'), top: T('#ffffff') }); }
      if (Lb.tower) {
        onFace(ctx, f.S, 0.08, 0.97, () => { const sz = th * 0.95; if (night) { ctx.shadowColor = color; ctx.shadowBlur = 16; } logoBadge(ctx, state, sz, color); ctx.shadowBlur = 0; ctx.fillStyle = '#f8fafc'; ctx.font = '800 ' + sz * 0.5 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(name.toUpperCase(), sz * 1.2, -sz * 0.3); });
        const hc = P3(v, (Lb.x0 + Lb.x1) / 2, (Lb.y0 + Lb.y1) / 2, Lb.h); ctx.strokeStyle = T('#facc15'); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(hc[0], hc[1], th * 1.7, th * 0.85, 0, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = T('#facc15'); ctx.font = '800 ' + th * 0.85 + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.save(); ctx.translate(hc[0], hc[1]); ctx.scale(1, 0.55); ctx.fillText('H', 0, 0); ctx.restore(); ctx.lineWidth = 1;
      } else {
        onFace(ctx, f.F, 0.05, 1, () => { ctx.fillStyle = night ? '#f8fafc' : '#0f172a'; ctx.font = '800 ' + th * 0.36 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(lvl === 2 ? 'RECEPÇÃO' : 'ADMINISTRAÇÃO · NOC', 0, -3); });
      }
      hits.push({ id: 'office', poly: f.sil, tip: [Lb.tower ? 'Sede da empresa' : lvl === 2 ? 'Recepção e escritório' : 'Prédio administrativo e NOC', onDuty + ' pessoa(s) da equipe no turno agora', 'Clique para ver o escritório'] });
    }, [Lb.x0, Lb.y0, Lb.x1, Lb.y1 + 1.1]);
  }

  // Pátio de geradores com tanque de diesel e grade
  if (Lo.yard) {
    const Y = Lo.yard, n = gens.length;
    const perRow = Math.max(1, Math.floor((Y.x1 - Y.x0 - 0.4) / 2.6));
    const rows = Math.max(1, Math.floor((Y.y1 - Y.y0 - 1.8) / 1.7));
    const slots = [];
    for (let i = 0; i < Math.min(n, perRow * rows); i++) slots.push([Y.x0 + 0.4 + (i % perRow) * 2.6, Y.y0 + 0.4 + Math.floor(i / perRow) * 1.7]);
    slots.forEach(([x, y], i) => { shadowOf(x, y, x + 2.2, y + 1.1, 2.3); push(x + 2.2 + y + 1.1, () => generator(ctx, v, x, y, t, genRun, i, smokeSrc, K), [x, y, x + 2.2, y + 1.1]); });
    {
      const x = Y.x1 - 2.6, y = Y.y1 - 1.5;
      shadowOf(x, y, x + 2.2, y + 1.1, 1.7);
      push(x + y + 3.3, () => {
        const f = prism(ctx, v, x, y, x + 2.2, y + 1.1, 0, 1.7, { front: T('#eef0f2'), side: T('#c7ccd2'), top: T('#f8fafc') });
        poly(ctx, quad(f.F, 0, 1, 0.42, 0.62), '#b91c1c');
        onFace(ctx, f.F, 0.12, 0.47, () => { ctx.fillStyle = '#fff'; ctx.font = '800 ' + th * 0.26 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText('DIESEL', 0, 0); });
      }, [x, y, x + 2.2, y + 1.1]);
    }
    push(Y.x1 + Y.y1 + 0.4, () => fenceLine(ctx, v, [[Y.x0, Y.y1], [Y.x1, Y.y1], [Y.x1, Y.y0]], 2.2, K), [Y.x1 - 0.05, Y.y1 - 0.05, Y.x1 + 0.05, Y.y1 + 0.05]);
    hits.push({ id: 'dc', poly: tileQ(v, Y.x0, Y.y0, Y.x1, Y.y1), tip: ['Pátio de geradores', n ? n + ' gerador(es) a diesel' + (genRun ? ' · RODANDO agora' : ' · em espera') : 'Vazio: compre um gerador na loja', 'Clique para ver a sala'] });
  }
  // Subestação (nível 4)
  if (Lo.sub) {
    const S = Lo.sub;
    for (let k = 0; k < 3; k++) {
      const x = S.x0 + 1 + k * 2.8, y = S.y0 + 1.6;
      shadowOf(x, y, x + 1.7, y + 1.7, 2.8);
      push(x + 1.7 + y + 1.7, () => {
        const f = prism(ctx, v, x, y, x + 1.7, y + 1.7, 0, 2.8, { front: T('#7b8390'), side: T('#5b636e'), top: T('#a3abb6') });
        ctx.strokeStyle = 'rgba(0,0,0,.25)'; for (let u = 0.15; u < 0.9; u += 0.14) line(ctx, f.F(u, 0.15), f.F(u, 0.85));
        for (let i = 0; i < 3; i++) { const a = P3(v, x + 0.35 + i * 0.5, y + 0.5, 2.8), b = P3(v, x + 0.35 + i * 0.5, y + 0.5, 4.6); ctx.strokeStyle = T('#e7e5e4'); ctx.lineWidth = Math.max(2, th * 0.12); line(ctx, a, b); ctx.lineWidth = 1; }
      }, [x, y, x + 1.7, y + 1.7]);
    }
    push(S.x1 + S.y1, () => {
      fenceLine(ctx, v, [[S.x0, S.y1], [S.x1, S.y1], [S.x1, S.y0]], 2.4, K);
      const f = faces(v, S.x0, S.y1, S.x0 + 4.5, S.y1, 0, 2.4);
      onFace(ctx, f.F, 0.06, 0.62, () => { ctx.fillStyle = '#facc15'; ctx.fillRect(0, -th * 0.38, th * 3.1, th * 0.46); ctx.fillStyle = '#111'; ctx.font = '800 ' + th * 0.26 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('⚡ SUBESTAÇÃO 138 kV', th * 0.12, -th * 0.15); });
    }, [S.x1 - 0.05, S.y1 - 0.05, S.x1 + 0.05, S.y1 + 0.05]);
  }

  // Perímetro: grade com portão e guarita (níveis 3 e 4) ou cerca-viva (1 e 2)
  if (Lo.fence) {
    const W = Lo.W - 0.4, H = Lo.H - 0.3, gx = Lo.gate[0];
    push(0.6, () => fenceLine(ctx, v, [[0.4, H], [0.4, 0.4], [W, 0.4]], 2.4, K), [0.3, 0.3, 0.5, H]);
    push(W + 0.4, () => fenceLine(ctx, v, [[W, 0.4], [W, H]], 2.4, K), [W - 0.05, 0.3, W + 0.05, H]);
    push(gx - 0.5 + H, () => fenceLine(ctx, v, [[0.4, H], [gx - 0.2, H]], 2.4, K), [0.4, H - 0.05, gx - 0.2, H + 0.05]);
    push(W + H, () => fenceLine(ctx, v, [[gx + 2.6, H], [W, H]], 2.4, K), [gx + 2.6, H - 0.05, W, H + 0.05]);
    const open = visitSoon || visitNow || Math.floor(t / 9000) % 3 === 0;
    push(gx + H + 0.1, () => {
      const a = P3(v, gx - 0.2, H, 1.1), b = P3(v, open ? gx - 0.1 : gx + 2.6, open ? H - 2.6 : H, 1.1);
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = Math.max(2, th * 0.13); line(ctx, a, b);
      ctx.strokeStyle = '#111827'; ctx.setLineDash([th * 0.25, th * 0.25]); line(ctx, a, b); ctx.setLineDash([]); ctx.lineWidth = 1;
    });
    const [bx, by] = Lo.booth;
    shadowOf(bx, by - 1.3, bx + 1.5, by, 2.9);
    push(bx + by + 1.5, () => {
      const f = prism(ctx, v, bx, by - 1.3, bx + 1.5, by, 0, 2.9, { front: T('#eef0f2'), side: T('#cbd5e1'), top: T('#64748b') });
      poly(ctx, quad(f.F, 0.12, 0.88, 0.45, 0.85), night ? '#fde68a' : T('#8fb5dc'), 'rgba(0,0,0,.4)');
      poly(ctx, quad(f.S, 0.12, 0.88, 0.45, 0.85), night ? '#fcd34d' : T('#7aa3cc'), 'rgba(0,0,0,.4)');
      onFace(ctx, f.F, 0.1, 0.98, () => { ctx.fillStyle = T('#1f2937'); ctx.font = '800 ' + th * 0.22 + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText('PORTARIA', 0, -1); });
    }, [bx, by - 1.3, bx + 1.5, by]);
  } else {
    const H = Lo.H - 0.7, gaps = [[Lo.entrance[0] - 0.9, Lo.entrance[0] + 0.9], [Lo.drive - 0.1, Lo.drive + 2.5]].sort((a, b) => a[0] - b[0]);
    let x = 0.4;
    for (const [g0, g1] of gaps) { if (g0 - x > 0.6) { const a = x, b = g0; push(b + H + 0.6, () => hedge(ctx, v, a, H, b, H + 0.6, K), [a, H, b, H + 0.6]); } x = g1; }
    if (Lo.W - 0.4 - x > 0.6) { const a = x; push(Lo.W + H, () => hedge(ctx, v, a, H, Lo.W - 0.4, H + 0.6, K), [a, H, Lo.W - 0.4, H + 0.6]); }
  }

  // Vegetação: árvores do terreno, moldura de árvores na borda da maquete e arbustos
  const frame = [];
  for (let x = IX0 + 1; x < IX1 - 0.5; x += 3.2) frame.push([x + (hash('fx' + x) % 10) / 12, IY0 + 1]);
  for (let y = IY0 + 4; y < YS - 1; y += 3.4) frame.push([IX0 + 1 + (hash('fy' + y) % 10) / 14, y]);
  for (let y = IY0 + 4; y < YS - 1; y += 3.4) frame.push([IX1 - 1.1 - (hash('fz' + y) % 10) / 14, y]);
  for (let x = IX0 + 2; x < IX1 - 1; x += 5.5) frame.push([x, YF + 0.6]);
  [...Lo.trees, ...frame].forEach(([x, y], k) => { roundShadows.push([x, y]); push(x + y, () => tree(ctx, v, x, y, t, k, K), [x - 0.35, y - 0.35, x + 0.35, y + 0.35]); });
  { const [ex, ey] = Lo.entrance; for (let k = 0; k < 4; k++) { const bx = ex + (k < 2 ? -1.4 - k * 0.8 : 1.4 + (k - 2) * 0.8), by = ey + 0.9; push(bx + by, () => bush(ctx, v, bx, by, K, k), [bx - 0.3, by - 0.3, bx + 0.3, by + 0.3]); } }

  // Postes nas duas calçadas
  const lampsOn = night && !cityDark;
  const lamps = [];
  for (let x = IX0 + 3; x < IX1 - 1; x += 7.5) lamps.push([x, YS + 0.35]);
  for (let x = IX0 + 6.5; x < IX1 - 1; x += 7.5) lamps.push([x, YF - 0.35]);
  lamps.forEach(([x, y]) => push(x + y, () => lamp(ctx, v, x, y, lampsOn), [x - 0.1, y - 0.1, x + 0.1, y + 0.1]));

  // Carros estacionados: equipe no turno + movimento do horário comercial
  const hr8 = hr >= 8 && hr < 18;
  if (Lo.parking) {
    const p = Lo.parking, spots = [];
    for (let x = p.x0 + 0.95; x < p.x1 - 0.5; x += 1.4) { spots.push([x, p.y0 + 1.25]); spots.push([x, p.y1 - 1.25]); }
    const nCars = Math.min(spots.length, onDuty + 1 + (hr8 ? Math.min(6, posts.length) : 0));
    for (let i = 0; i < nCars; i++) {
      const [x, y] = spots[(i * 7) % spots.length];
      const colr = ['#e5e7eb', '#111827', '#9ca3af', '#b91c1c', '#1d4ed8', '#475569', '#f8fafc', '#0f766e'][hash('car' + i) % 8];
      push(x + y + 1.1, () => car(ctx, v, x, y, 'y', colr, false, K), [x - 0.5, y - 1.1, x + 0.5, y + 1.1]);
    }
  }
  // Visita guiada: carro preto na porta e o grupo na entrada
  if (visitSoon || visitNow) {
    const [ex, ey] = Lo.entrance;
    const alongY = !Lo.parking, cx = alongY ? Lo.drive + 1.2 : ex + 2.8, cy = alongY ? Lo.H - 1.8 : Math.min(Lo.H - 1.2, ey + 1.3);
    push(cx + cy + 1.2, () => car(ctx, v, cx, cy, alongY ? 'y' : 'x', '#0b0f17', night, K), alongY ? [cx - 0.5, cy - 1.1, cx + 0.5, cy + 1.1] : [cx - 1.1, cy - 0.5, cx + 1.1, cy + 0.5]);
    const who = V.pending ? V.pending.client : V.last.client;
    for (let k = 0; k < 3; k++) {
      const px = ex - 0.6 + k * 0.6, py = ey + 0.7 + (k % 2) * 0.3;
      push(px + py, () => {
        const b = P3(v, px, py, 0), d = P3(v, px - 0.2, py - 0.4, 0);
        const r = drawPerson(ctx, { x: b[0], y: b[1], H: th * 0.85, dir: [d[0] - b[0], d[1] - b[1]], look: lookFor(who + ':' + (k + 1), k === 2 ? 'visitor' : 'client'), pose: 'stand', t });
        if (k === 1) hits.push({ id: 'visit', poly: [[r.box[0] - 8, r.box[1]], [r.box[2] + 8, r.box[1]], [r.box[2] + 8, r.box[3]], [r.box[0] - 8, r.box[3]]], tip: ['Visita guiada · ' + who, V.pending ? 'Chega às ' + (V.pending.at % 24) + 'h para conhecer a sala' : 'Saiu ' + V.last.verdict + ' (nota ' + V.last.score + ')', 'Veja a visita na sala de servidores'] });
      }, [px - 0.2, py - 0.2, px + 0.2, py + 0.2]);
    }
  }

  const fadeAt = (x) => Math.max(0, Math.min(1, (x - IX0 - 1.2) / 1.5, (IX1 - 1.2 - x) / 1.5));
  // Caminhão de entrega: chega quando o estoque cresce (compra na loja), para na frente e vai embora
  { const inv = state.inventory.length;
    if (ext.inv >= 0 && inv > ext.inv && !ext.truck) ext.truck = { t0: t };
    ext.inv = inv; }
  let truckX = null;
  if (ext.truck) {
    const el = (t - ext.truck.t0) / 1000, IN = 4.5, STOP = 11, OUT = 4.5;
    const x0 = IX0 - 4, xs = Lo.drive + 1.6, x1 = IX1 + 4;
    if (el > IN + STOP + OUT) ext.truck = null;
    else {
      const ease = (u) => 1 - (1 - u) * (1 - u);
      truckX = el < IN ? x0 + (xs - x0) * ease(el / IN) : el < IN + STOP ? xs : xs + (x1 - xs) * Math.pow((el - IN - STOP) / OUT, 2);
      const y = YR + 1.15, a = fadeAt(truckX), stopped = el >= IN && el < IN + STOP;
      push(truckX + y + 1.2, () => { ctx.save(); ctx.globalAlpha = a; truck(ctx, v, truckX, y, color, night, K, name); ctx.restore(); }, [truckX - 2.4, y - 0.6, truckX + 1.2, y + 0.6]);
      if (stopped) {
        // entregador levando caixas até a porta
        const u = ((el - IN) % 5) / 5, [ex, ey] = Lo.entrance;
        const back = u > 0.5, w = back ? (1 - u) * 2 : u * 2;
        const px = xs - 2.6 + (ex - (xs - 2.6)) * w, py = YR - 0.3 + (ey + 1 - (YR - 0.3)) * w;
        push(px + py, () => {
          const b = P3(v, px, py, 0), d = back ? P3(v, px + 0.3, py + 0.4, 0) : P3(v, px - 0.3, py - 0.4, 0);
          drawPerson(ctx, { x: b[0], y: b[1], H: th * 0.85, dir: [d[0] - b[0], d[1] - b[1]], look: lookFor('entregador' + Math.floor(ext.truck ? ext.truck.t0 : 0), 'delivery'), pose: 'walk', phase: t / 120, t, carry: back ? undefined : 'box' });
        }, [px - 0.2, py - 0.2, px + 0.2, py + 0.2]);
        hits.push({ id: 'truck', poly: tileQ(v, xs - 2.4, y - 0.6, xs + 1.2, y + 0.6).map((q) => [q[0], q[1] - th * 1.2]), tip: ['Entrega da loja', 'Equipamento comprado chegando: vai para o estoque da sala'] });
      }
    }
  }

  // Trânsito (tempo real): aparece e some nas bordas da maquete; mais carros no rush, menos de madrugada e em feriado
  const nLane = Math.max(0, Math.min(4, Math.round(traffic * 2.6)));
  [[YR + 1.15, 1, 3.4], [YR1 - 1.15, -1, 2.8]].forEach(([y, dir, sp], li) => {
    const span = IX1 - IX0 + 6;
    for (let i = 0; i < nLane; i++) {
      let x = (((t / 1000) * sp + i * span / 4 + li * 7) % span);
      x = dir > 0 ? IX0 - 3 + x : IX1 + 3 - x;
      const a = fadeAt(x); if (a <= 0) continue;
      if (li === 0 && truckX != null && Math.abs(x - truckX) < 4.5) continue; // não atravessa o caminhão
      const colr = ['#e5e7eb', '#1f2937', '#dc2626', '#2563eb', '#f59e0b', '#64748b'][(i * 3 + li) % 6];
      push(x + y + 1, () => { ctx.save(); ctx.globalAlpha = a; car(ctx, v, x, y, 'x', colr, night || storm, K); ctx.restore(); }, [x - 1.1, y - 0.5, x + 1.1, y + 0.5]);
    }
  });
  // Pedestres nas calçadas (com guarda-chuva quando chove)
  const nPed = Math.round(6 * Math.min(1, traffic) * (rain ? 0.6 : 1));
  for (let i = 0; i < nPed; i++) {
    const dir = i % 2 ? 1 : -1, sp = 0.6 + (i % 3) * 0.12, span = IX1 - IX0 - 2;
    let x = ((t / 1000) * sp + i * 9.7) % span; x = dir > 0 ? IX0 + 1 + x : IX1 - 1 - x;
    const y = i < 4 ? YS + 0.6 + (i % 2) * 0.45 : YR1 + 0.5 + (i % 2) * 0.4;
    const a = fadeAt(x); if (a <= 0) continue;
    push(x + y, () => {
      const b = P3(v, x, y, 0), d = P3(v, x + dir, y, 0);
      ctx.save(); ctx.globalAlpha = a;
      const r = drawPerson(ctx, { x: b[0], y: b[1], H: th * 0.85, dir: [d[0] - b[0], d[1] - b[1]], look: lookFor('ped' + i, ['visitor', 'tech', 'delivery', 'client', 'sys', 'cleaner'][i]), pose: 'walk', phase: (t / 1000) * sp * 7 + i, t });
      if (rain && r && r.box) umbrella(ctx, (r.box[0] + r.box[2]) / 2, r.box[1] - th * 0.08, th * 0.42, ['#1f2937', '#b91c1c', '#1d4ed8', '#facc15', '#0f766e', '#7c3aed'][i]);
      ctx.restore();
    }, [x - 0.2, y - 0.2, x + 0.2, y + 0.2]);
  }

  // Feriados: árvore de Natal no gramado, bandeirinhas na calçada
  if (hol) {
    const [ex, ey] = Lo.entrance;
    if (hol.id === 'natal' || hol.id === 'reveillon') {
      const tx = ex - 3.2, ty = ey + 1.2;
      roundShadows.push([tx, ty]);
      push(tx + ty, () => { const b = P3(v, tx, ty, 0); xmasTree(ctx, b[0], b[1], th * 3.4, t, 0.3); }, [tx - 0.4, ty - 0.4, tx + 0.4, ty + 0.4]);
    }
  }

  // Inauguração: arco de balões, faixa, fita na porta e convidados
  if (inaug) {
    const [ex, ey] = Lo.entrance, ay = ey + 1.4, ax0 = ex - 1.6, ax1 = ex + 1.6;
    const cc = color.length === 7 ? color : '#4c8dff';
    push(ex + ay + 0.6, () => {
      // fita vermelha com laço entre dois postes
      const p0 = P3(v, ax0 + 0.6, ay, 0), p1 = P3(v, ax1 - 0.6, ay, 0), q0 = P3(v, ax0 + 0.6, ay, 1.1), q1 = P3(v, ax1 - 0.6, ay, 1.1);
      ctx.strokeStyle = '#d4d4d8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(q0[0], q0[1]); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(q1[0], q1[1]); ctx.stroke();
      ctx.strokeStyle = '#dc2626'; ctx.lineWidth = Math.max(2, th * 0.12); ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.stroke(); ctx.lineWidth = 1;
      const m = lerp(q0, q1, 0.5); ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.ellipse(m[0] - th * 0.16, m[1], th * 0.16, th * 0.09, 0.4, 0, Math.PI * 2); ctx.ellipse(m[0] + th * 0.16, m[1], th * 0.16, th * 0.09, -0.4, 0, Math.PI * 2); ctx.fill();
      // arco de balões na cor da empresa
      const pal = [cc, '#ffffff', shade(cc, 0.7), '#facc15'];
      for (let k = 0; k <= 22; k++) {
        const u = k / 22, x = ax0 + (ax1 - ax0) * u, z = Math.sin(u * Math.PI) * 4.2 + 0.4;
        const p = P3(v, x, ay, z), r = th * 0.2;
        ctx.fillStyle = pal[k % pal.length]; ctx.beginPath(); ctx.arc(p[0] + Math.sin(t / 700 + k) * 1.2, p[1], r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.arc(p[0] - r * 0.35, p[1] - r * 0.35, r * 0.28, 0, Math.PI * 2); ctx.fill();
      }
      // faixa "INAUGURAÇÃO"
      const bz = 5.3, b0 = P3(v, ax0 + 0.2, ay - 0.1, bz), b1 = P3(v, ax1 - 0.2, ay - 0.1, bz);
      const bh = th * 0.62, mx = (b0[0] + b1[0]) / 2, my = (b0[1] + b1[1]) / 2;
      ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.atan2(b1[1] - b0[1], b1[0] - b0[0]));
      const bw = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
      ctx.fillStyle = '#fefce8'; ctx.fillRect(-bw / 2, -bh / 2, bw, bh); ctx.fillStyle = cc; ctx.fillRect(-bw / 2, -bh / 2, bw, bh * 0.14); ctx.fillRect(-bw / 2, bh * 0.36, bw, bh * 0.14);
      ctx.fillStyle = '#0f172a'; ctx.font = '800 ' + bh * 0.46 + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('INAUGURAÇÃO', 0, 1);
      ctx.restore();
    }, [ax0, ay - 0.2, ax1, ay + 0.2]);
    // convidados em semicírculo em frente à fita
    for (let k = 0; k < 9; k++) {
      const ang = Math.PI * (0.15 + 0.7 * (k / 8)), px = ex + Math.cos(ang) * 2.1, py = ay + 0.4 + Math.sin(ang) * 1.3;
      push(px + py, () => {
        const b = P3(v, px, py, 0), d = P3(v, ex, ay, 0);
        const r = drawPerson(ctx, { x: b[0], y: b[1], H: th * 0.85, dir: [d[0] - b[0], d[1] - b[1]], look: lookFor('inaug' + k, ['client', 'visitor', 'sys', 'tech', 'client', 'net', 'visitor', 'fac', 'client'][k]), pose: 'stand', t });
        if (k === 4 && r && r.box) hits.push({ id: 'inaug', poly: [[r.box[0] - 20, r.box[1]], [r.box[2] + 20, r.box[1]], [r.box[2] + 20, r.box[3]], [r.box[0] - 20, r.box[3]]], tip: ['Inauguração · ' + inaug.what, 'Festa de dois dias com clientes e imprensa', 'Reputação +3'] });
      }, [px - 0.2, py - 0.2, px + 0.2, py + 0.2]);
    }
  }

  // Sombras do sol (no chão, antes dos objetos)
  ctx.save();
  { const isl = tileQ(v, IX0, IY0, IX1, IY1); ctx.beginPath(); ctx.moveTo(isl[0][0], isl[0][1]); for (const p of isl.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); ctx.clip(); }
  if (sun) {
    ctx.fillStyle = 'rgba(12,24,16,' + sun.a + ')';
    for (const [x0, y0, x1, y1, h] of shadows) {
      const ox = sun.dx * h, oy = sun.dy * h * 1.0;
      const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].flatMap(([x, y]) => [P3(v, x, y, 0), P3(v, x + ox, y + oy, 0)]);
      const hl = hull(pts); ctx.beginPath(); ctx.moveTo(hl[0][0], hl[0][1]); for (const p of hl.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); ctx.fill();
    }
  }
  for (const [x, y] of roundShadows) {
    const c = P3(v, x + (sun ? sun.dx * 3.6 : 0), y + (sun ? sun.dy * 3.6 : 0), 0);
    ctx.fillStyle = 'rgba(12,24,16,' + (sun ? sun.a * 0.9 : 0.12 * K) + ')';
    ctx.beginPath(); ctx.ellipse(c[0], c[1], th * 0.95, th * 0.48, 0, 0, Math.PI * 2); ctx.fill();
  }
  // oclusão no pé dos prédios
  for (const [x0, y0, x1, y1, h] of shadows) if (h > 3) poly(ctx, tileQ(v, x0 - 0.2, y0 - 0.2, x1 + 0.25, y1 + 0.25), 'rgba(0,0,0,' + 0.12 * K + ')');
  ctx.restore();

  for (const it of depthOrder(items)) it.fn();

  // Fumaça dos geradores
  if (dt > 0) for (const q of smokeSrc) if (Math.random() < dt * 6) smoke.push({ x: q[0], y: q[1], vx: 4 + Math.random() * 6, vy: -18 - Math.random() * 10, life: 2.4, r: th * 0.2 });
  for (let i = smoke.length - 1; i >= 0; i--) {
    const s = smoke[i]; s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.r += dt * th * 0.5;
    if (s.life <= 0) { smoke.splice(i, 1); continue; }
    ctx.fillStyle = 'rgba(80,80,88,' + (0.35 * s.life / 2.4) + ')'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  if (lampsOn) lamps.forEach(([x, y]) => lampGlow(ctx, v, x, y));
  // Feriados na calçada: varal de bandeirinhas (junina), serpentinas (carnaval), verde e amarelo (7 de setembro)
  if (hol && (hol.id === 'junina' || hol.id === 'carnaval' || hol.id === 'independencia')) {
    const kind = hol.id === 'independencia' ? 'brasil' : hol.id;
    const pts = lamps.filter(([, y]) => y < YR).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < pts.length; i++) bunting(ctx, P3(v, pts[i][0], pts[i][1], 6.6), P3(v, pts[i + 1][0], pts[i + 1][1], 6.6), t, kind, Math.max(4, th * 0.3));
  }
  // Nuvens passando (sombra no chão) em dia nublado/chuvoso
  if ((cloudy || rain) && !night) {
    ctx.save();
    for (let k = 0; k < 4; k++) {
      const cx = (((t / 1000) * 14 + k * cssW * 0.37) % (cssW * 1.6)) - cssW * 0.3, cy = cssH * (0.25 + 0.17 * k);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, th * 9);
      g.addColorStop(0, 'rgba(10,15,25,' + (rain ? 0.16 : 0.12) + ')'); g.addColorStop(1, 'rgba(10,15,25,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, th * 9, th * 4.5, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  // Chuva (mais forte na tempestade)
  if (rain) {
    const n = storm ? 420 : 240, sl = storm ? 6 : 3;
    ctx.strokeStyle = storm ? 'rgba(203,213,225,.4)' : 'rgba(203,213,225,.32)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 0; i < n; i++) { const s = hash('r' + i), x = ((s % 1000) / 1000 * cssW + t * 0.12 * (storm ? 2 : 1)) % cssW, y = (((s >>> 10) % 1000) / 1000 * cssH + t * 0.9) % cssH; ctx.moveTo(x, y); ctx.lineTo(x - sl, y + 11); }
    ctx.stroke();
  }
  // Raios: clarão e um risco no céu de vez em quando
  if (storm) {
    const P = 5200, ph = t % P, cyc = Math.floor(t / P);
    if (ph < 260) {
      ctx.fillStyle = 'rgba(226,232,240,' + (0.32 * (1 - ph / 260)) * (ph % 90 < 45 ? 1 : 0.4) + ')'; ctx.fillRect(0, 0, cssW, cssH);
      const bx = cssW * (0.2 + ((Math.sin(cyc * 9.1) + 1) / 2) * 0.6);
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, 0);
      let x = bx, y = 0; for (let i = 0; i < 7; i++) { x += Math.sin(cyc * 3 + i * 1.7) * 18; y += cssH * 0.05; ctx.lineTo(x, y); }
      ctx.stroke(); ctx.lineWidth = 1;
    }
  }
  // Calor: ar tremendo sobre o asfalto e luz quente; frio: céu azulado
  if (hot && !night) {
    ctx.fillStyle = 'rgba(251,146,60,.07)'; ctx.fillRect(0, 0, cssW, cssH);
    ctx.strokeStyle = 'rgba(255,237,213,.10)'; ctx.lineWidth = 1.2;
    for (let k = 0; k < 6; k++) {
      const a = P3(v, IX0 + 2, YR + 0.6 + k * 0.6, 0.6), b = P3(v, IX1 - 2, YR + 0.6 + k * 0.6, 0.6);
      ctx.beginPath(); for (let i = 0; i <= 30; i++) { const u = i / 30, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u + Math.sin(u * 40 + t / 180 + k) * 1.6; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke();
    }
  }
  if (cold) { ctx.fillStyle = 'rgba(147,197,253,.07)'; ctx.fillRect(0, 0, cssW, cssH); }
  // Fogos (réveillon e noite de inauguração) e confete (carnaval e festa de inauguração de dia)
  if (night && ((hol && hol.id === 'reveillon') || inaug)) fireworks(ctx, cssW, cssH, t, inaug ? [color, '#ffffff', '#facc15', '#f472b6'] : null);
  if (!night && (inaug || (hol && hol.id === 'carnaval'))) { ctx.save(); ctx.globalAlpha = 0.85; confetti(ctx, cssW, cssH, t, inaug ? [color, '#facc15', '#ffffff', '#f472b6'] : ['#f472b6', '#a855f7', '#facc15', '#22d3ee', '#4ade80'], inaug ? 80 : 60); ctx.restore(); }
  // Apagão
  if (cityDark) {
    ctx.font = '700 13px Inter, system-ui'; const tx = 'APAGÃO NA RUA · ' + (genRun ? 'o data center segue nos geradores' : state.power.mode === 'ups' ? 'segurando nos nobreaks' : 'data center sem energia');
    const w = ctx.measureText(tx).width + 36, x = cssW / 2 - w / 2;
    ctx.fillStyle = 'rgba(15,17,21,.92)'; rrect(ctx, x, 14, w, 30, 15); ctx.fill(); ctx.strokeStyle = '#f59e0b'; ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(tx, cssW / 2, 29.5);
  }
  return { hits, rain, night, weather: Wx.kind };
}

/** Câmera que enquadra a maquete inteira. */
export function fitExterior(state, cssW, cssH) {
  const lvl = siteTier(state);
  const ex = hallExtra(state), L = layout(lvl, ex);
  const tall = lvl === 1 ? 33 : lvl === 4 ? 28 : 14;
  const w = L.W + 6, d = L.H + 13; // maquete: bordas + calçadas e rua na frente
  const isoW = (w + d) * BASE_TH, isoH = ((w + d) * BASE_TH) / 2 + (tall + SOIL) * M * BASE_TH;
  const zoom = Math.max(0.3, Math.min(2.4, Math.min((cssW * 0.95) / isoW, (cssH * 0.9) / isoH)));
  const th = BASE_TH * zoom;
  // o centro da maquete fica ~3 tiles à frente do centro do terreno
  return { zoom, px: 3.5 * th, py: -1.2 * th + (tall - SOIL) * M * th * 0.45, rot: 0, key: 'lvl' + lvl + 'h' + ex.n + (DCT.sim.sites ? DCT.sim.sites.active(state) : '') };
}

export function pickExterior(hits, X, Y) {
  for (let i = hits.length - 1; i >= 0; i--) if (inPoly(hits[i].poly, X, Y)) return hits[i];
  return null;
}
