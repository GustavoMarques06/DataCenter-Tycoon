/**
 * Planta isométrica 2.5D em Canvas 2D.
 *
 * Câmera: { zoom, px, py, rot } — rot gira a sala em passos de 90°.
 * drawIso() desenha um quadro (é chamada a cada animation frame) e devolve
 * a lista de silhuetas para o clique acertar o objeto, não só o piso.
 * Tudo é lido do estado/snapshot da simulação; partículas (ar frio e calor)
 * são só visuais e vivem neste módulo.
 */
import DCT from '../game';
import { EQ, rackTone, diskStates } from './helpers';

export const BASE_TH = 26; // altura do losango do tile com zoom 1
const TONE = { green: '#22c55e', amber: '#f59e0b', red: '#ef4444', gray: '#64748b', blue: '#3b82f6' };
const CAT_COLOR = { server: '#2563eb', switch: '#16a34a', router: '#9333ea' };

/* ---------------- Projeção ---------------- */
export function makeView(state, cam, cssW, cssH) {
  const W = state.room.width, H = state.room.height;
  const rot = ((cam.rot % 4) + 4) % 4;
  const RW = rot % 2 ? H : W, RH = rot % 2 ? W : H;
  const th = BASE_TH * cam.zoom, tw = th * 2;
  const R = (x, y) => (rot === 0 ? [x, y] : rot === 1 ? [H - y, x] : rot === 2 ? [W - x, H - y] : [y, W - x]);
  const Rinv = (rx, ry) => (rot === 0 ? [rx, ry] : rot === 1 ? [ry, H - rx] : rot === 2 ? [W - rx, H - ry] : [W - ry, rx]);
  const cx = ((RW - RH) / 2) * (tw / 2), cy = ((RW + RH) / 2) * (th / 2);
  const ox = cssW / 2 + cam.px - cx, oy = cssH / 2 + cam.py - cy + th * 1.5;
  const PR = (rx, ry, z = 0) => [ox + (rx - ry) * (tw / 2), oy + (rx + ry) * (th / 2) - z];
  const P = (x, y, z = 0) => { const r = R(x, y); return PR(r[0], r[1], z); };
  const depth = (x, y) => { const r = R(x, y); return r[0] + r[1]; };
  const unproject = (X, Y) => {
    const sx = (X - ox) / (tw / 2), sy = (Y - oy) / (th / 2);
    return Rinv((sx + sy) / 2, (sy - sx) / 2);
  };
  return { W, H, RW, RH, th, tw, P, PR, depth, unproject, rot, cssW, cssH };
}

/** Zoom e pan que enquadram a sala inteira. */
export function fitCamera(state, cssW, cssH, rot = 0) {
  const W = state.room.width, H = state.room.height;
  const isoW = (W + H) * BASE_TH, isoH = ((W + H) * BASE_TH) / 2 + BASE_TH * 5;
  const zoom = Math.max(0.35, Math.min(2.2, Math.min((cssW * 0.92) / isoW, (cssH * 0.9) / isoH)));
  return { zoom, px: 0, py: BASE_TH * zoom * 0.6, rot };
}

/** Tile sob o cursor (no piso) ou null. */
export function pickTile(state, v, X, Y) {
  const [x, y] = v.unproject(X, Y);
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= state.room.width || ty >= state.room.height) return null;
  return { x: tx, y: ty };
}

/** Objeto sob o cursor: testa as silhuetas da frente para trás. */
export function pickObject(hits, X, Y) {
  for (let i = hits.length - 1; i >= 0; i--) if (inPoly(hits[i].poly, X, Y)) return hits[i].id;
  return null;
}
function inPoly(p, x, y) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
    if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------------- Primitivas ---------------- */
const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
function poly(ctx, pts, fill, stroke, lw) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/**
 * Prisma (caixa) sobre o tile (x, y). Retorna as faces visíveis para
 * desenhar detalhes: face(u, v) mapeia u ∈ [0,1] ao longo da base e v ∈ [0,1] na altura.
 */
function box(ctx, v, x, y, inset, h, col, opts = {}) {
  const ix = opts.ix != null ? opts.ix : inset, iy = opts.iy != null ? opts.iy : inset;
  const c = [[x + ix, y + iy], [x + 1 - ix, y + iy], [x + 1 - ix, y + 1 - iy], [x + ix, y + 1 - iy]];
  const g = c.map((p) => v.P(p[0], p[1], 0));
  const t = c.map((p) => v.P(p[0], p[1], h));
  let b = 0;
  for (let i = 1; i < 4; i++) if (g[i][1] > g[b][1]) b = i;
  const n1 = (b + 3) % 4, n2 = (b + 1) % 4;
  const L = g[n1][0] < g[n2][0] ? n1 : n2, Rr = L === n1 ? n2 : n1, far = (b + 2) % 4;
  const left = [g[L], g[b], t[b], t[L]], right = [g[b], g[Rr], t[Rr], t[b]];
  poly(ctx, left, col.left, col.edge || 'rgba(0,0,0,.35)');
  poly(ctx, right, col.right, col.edge || 'rgba(0,0,0,.35)');
  poly(ctx, t, col.top, col.edge || 'rgba(0,0,0,.35)');
  // Aresta de luz no topo
  ctx.strokeStyle = col.rim || 'rgba(255,255,255,.08)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(t[L][0], t[L][1]); ctx.lineTo(t[b][0], t[b][1]); ctx.lineTo(t[Rr][0], t[Rr][1]); ctx.stroke();
  const face = (A, B) => (u, vv) => { const p = lerp(A, B, u); return [p[0], p[1] - h * vv]; };
  const topC = [(t[0][0] + t[2][0]) / 2, (t[0][1] + t[2][1]) / 2];
  return {
    front: face(g[L], g[b]), side: face(g[b], g[Rr]), top: t, topC, h, wc: c, iL: L, iB: b,
    sil: [g[L], g[b], g[Rr], t[Rr], t[far], t[L]],
  };
}
const quad = (f, u0, u1, v0, v1) => [f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1)];

/* ---------------- Partículas ---------------- */
const parts = [];
let lastT = 0;
function stepParticles(state, snap, t, reduced) {
  const dt = Math.min(0.06, Math.max(0, (t - lastT) / 1000));
  lastT = t;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  if (reduced || parts.length > 420) return;
  const infra = DCT.sim.infra;
  const racks = infra.racks(state);
  if (state.power.coolingPowered) {
    for (const c of infra.floorOf(state, 'cooling')) {
      if (c.status !== 'ok' || EQ[c.model].liquid) continue; // CDU: o calor vai pela água, sem sopro de ar
      const rate = 3 + (EQ[c.model].coolingKW / 35) * 7;
      if (Math.random() < rate * dt) {
        const tgt = racks.length ? racks[Math.floor(Math.random() * racks.length)] : null;
        let dx = tgt ? tgt.x - c.x : Math.random() - 0.5, dy = tgt ? tgt.y - c.y : Math.random() - 0.5;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d; dy /= d;
        const sp = 1.4 + Math.random() * 0.8;
        parts.push({ k: 'cold', x: c.x + 0.5, y: c.y + 0.5, z: 0.15, vx: dx * sp + (Math.random() - 0.5) * 0.4, vy: dy * sp + (Math.random() - 0.5) * 0.4, vz: 0, life: Math.min(3.2, (d / sp) + 0.3), max: 3.2 });
      }
    }
  }
  for (const r of racks) {
    const kw = snap.rackKW[r.id] || 0;
    if (kw <= 0.05) continue;
    if (Math.random() < Math.min(10, kw * 1.3) * dt) {
      const temp = snap.rackInlet[r.id] || 22;
      parts.push({ k: 'hot', temp, x: r.x + 0.25 + Math.random() * 0.5, y: r.y + 0.25 + Math.random() * 0.5, z: rackH(r), vx: 0, vy: 0, vz: 0.9 + Math.random() * 0.6, life: 1.4, max: 1.4 });
    }
  }
}
export const rackH = (f) => (EQ[f.model].units >= 48 ? 3.2 : 2.9);

/* ---------------- Equipamentos ---------------- */
const VENDOR = {
  Dell: { body: '#1d2229', bezel: '#39404a', accent: '#a7b1bd' },
  HPE: { body: '#2a2f36', bezel: '#7d858f', accent: '#01a982' },
  Lenovo: { body: '#18191c', bezel: '#26282d', accent: '#e2231a' },
  Supermicro: { body: '#22272e', bezel: '#323842', accent: '#8a97a6' },
  Cisco: { body: '#243142', bezel: '#2e3d51', accent: '#049fd9' },
  MikroTik: { body: '#3a4049', bezel: '#4b525c', accent: '#d4d8dd' },
  Juniper: { body: '#1d2126', bezel: '#2a2f36', accent: '#84b135' },
};
const CABLE_COLOR = { cat6: '#3b82f6', dac: '#0b0f14', mmf: '#22d3ee', mgmt: '#facc15', bad: '#ef4444' };
const doorOpen = {}; // rackId -> 0..1 (animação da porta)
let frameDt = 0.016;

/** Posição (u) de uma porta na face do equipamento. */
function portU(d, iface) {
  const list = DCT.sim.dcim.interfaces(d);
  const i = Math.max(0, list.findIndex((x) => x.name === iface));
  const n = Math.max(1, list.length);
  return EQ[d.model].category === 'server' ? 0.76 + 0.1 * (i / n) : 0.2 + 0.6 * ((i + 0.5) / n);
}

function drawRack(ctx, v, state, snap, f, t, detail, opts) {
  const m = EQ[f.model];
  const h = v.th * rackH(f);
  const B = box(ctx, v, f.x, f.y, 0.1, h, { left: '#151d29', right: '#0d131c', top: '#263244' });
  const F = B.front;
  const pu = (h * 0.9) / m.units; // pixels por U
  const fine = pu >= 2.2;
  const vOf = (u) => 0.05 + (u / m.units) * 0.9;
  B.devHits = [];

  // Interior / painéis cegos
  poly(ctx, quad(F, 0.07, 0.93, 0.03, 0.97), '#0a0f16', 'rgba(148,163,184,.12)');
  if (m.liquid) {
    // Rack com porta traseira refrigerada: faixa azul no topo e mangueiras saindo por cima.
    poly(ctx, quad(F, 0.07, 0.93, 0.975, 1), '#3aa0ff');
    const tc = B.topC;
    for (const [dx, col] of [[-0.12, '#3aa0ff'], [0.12, '#e5533d']]) {
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, v.th * 0.08); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tc[0] + dx * v.th, tc[1]); ctx.lineTo(tc[0] + dx * v.th, tc[1] - v.th * 0.4); ctx.stroke();
    }
    ctx.lineWidth = 1; ctx.lineCap = 'butt';
  }
  if (fine && detail) {
    ctx.strokeStyle = 'rgba(148,163,184,.06)';
    for (let k = 1; k < m.units; k++) { const a = F(0.09, vOf(k)), b = F(0.91, vOf(k)); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    // trilhos verticais com furação
    for (const u of [0.09, 0.91]) { const a = F(u, 0.04), b = F(u, 0.96); ctx.strokeStyle = 'rgba(100,116,139,.45)'; ctx.lineWidth = Math.max(1, pu * 0.3); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.lineWidth = 1; }
  }

  const devs = DCT.sim.infra.devicesInRack(state, f.id);
  const selDev = opts.selection && devs.find((d) => d.id === opts.selection);
  const devPos = {};
  for (const d of devs) {
    const dm = EQ[d.model];
    const v0 = vOf(d.u - 1), v1 = vOf(d.u - 1 + dm.units) - 0.003;
    devPos[d.id] = { d, v: (v0 + v1) / 2 };
    const bad = d.status === 'failed' || d.status === 'repairing' || d.thermal === 'shutdown';
    const off = !DCT.sim.power.deviceRunning(state, d);
    const shape = quad(F, 0.1, 0.9, v0, v1);
    if (!fine) {
      const base = bad ? '#7f1d1d' : off ? '#1f2937' : CAT_COLOR[dm.category];
      poly(ctx, quad(F, 0.11, 0.89, v0, v1), shade(base, off ? 1 : 0.75));
      if (detail && !off) {
        const hs = hash(d.id);
        for (let k = 0; k < Math.min(3, dm.units + 1); k++) {
          const on = bad ? Math.floor(t / 400) % 2 === 0 : ((t / (90 + (hs % 140)) + hs * 0.37 + k * 0.29) % 1) < 0.55;
          if (!on) continue;
          const p = F(0.78 - k * 0.07, (v0 + v1) / 2);
          ctx.fillStyle = bad ? '#ef4444' : k === 0 ? '#86efac' : '#fde68a';
          ctx.fillRect(p[0] - 1, p[1] - 1, Math.max(1.5, v.th * 0.07), Math.max(1.5, v.th * 0.07));
        }
      }
      continue;
    }
    const vd = VENDOR[dm.vendor] || VENDOR.Dell;
    const hs = hash(d.id);
    const vm = (a) => v0 + (v1 - v0) * a;
    poly(ctx, shape, off ? '#12161c' : vd.body, 'rgba(0,0,0,.7)');
    poly(ctx, quad(F, 0.1, 0.135, v0, v1), vd.bezel);
    poly(ctx, quad(F, 0.865, 0.9, v0, v1), vd.bezel);
    const led = (u, vv, col, sz) => { const p = F(u, vv); const s2 = Math.max(1.2, sz || pu * 0.32); ctx.fillStyle = col; ctx.fillRect(p[0] - s2 / 2, p[1] - s2 / 2, s2, s2); };
    const blink = (k, speed) => ((t / (speed + (hs % 90)) + hs * 0.13 + k * 0.371) % 1) < 0.5;
    if (dm.category === 'server') {
      // Baias de disco
      const bays = dm.bays, n = (d.config && d.config.driveCount) || 0;
      const dsk = diskStates(state, d.id);
      const u0 = 0.15, u1 = 0.7, w = (u1 - u0) / bays;
      for (let k = 0; k < bays; k++) {
        const ua = u0 + k * w, ub = ua + w * 0.86;
        poly(ctx, quad(F, ua, ub, vm(0.12), vm(0.88)), k < n ? '#3a424d' : '#0d1015');
        if (k < n && !off) {
          const st = dsk[k];
          const col = st === 'failed' ? '#ef4444' : st === 'rebuilding' ? (Math.floor(t / 250) % 2 ? '#f59e0b' : '#3a424d') : blink(k, 70) ? '#4ade80' : '#14532d';
          led(ua + w * 0.43, vm(0.25), col, Math.max(1, Math.min(pu * 0.25, v.tw * w * 0.4)));
        }
      }
      // Painel de controle: power, status, faixa da marca
      poly(ctx, quad(F, 0.72, 0.735, vm(0.1), vm(0.9)), vd.accent);
      if (!off) {
        led(0.82, vm(0.5), bad ? '#ef4444' : '#22c55e');
        led(0.85, vm(0.5), d.status === 'degraded' ? (Math.floor(t / 400) % 2 ? '#f59e0b' : '#451a03') : '#1e3a8a');
      }
    } else {
      // Switch / roteador: portas com LED de link
      const ports = dm.ports || 8;
      const rows = ports >= 24 && pu * dm.units >= 7 ? 2 : 1;
      const cols = Math.ceil(ports / rows);
      const cabled = new Set();
      for (const c of state.cables) { if (c.a.dev === d.id) cabled.add(c.a.iface); if (c.b.dev === d.id) cabled.add(c.b.iface); }
      const list = DCT.sim.dcim.interfaces(d);
      const u0 = 0.2, u1 = 0.8, w = (u1 - u0) / cols;
      for (let k = 0; k < cols * rows && k < ports; k++) {
        const col = k % cols, row = Math.floor(k / cols);
        const ua = u0 + col * w, va = rows === 2 ? (row ? vm(0.1) : vm(0.55)) : vm(0.22), vb = rows === 2 ? (row ? vm(0.45) : vm(0.9)) : vm(0.78);
        poly(ctx, quad(F, ua, ua + w * 0.8, va, vb), '#05070a');
        const name = list[k + (list.length - ports > 0 ? list.length - ports : 0)];
        if (!off && name && cabled.has(name.name)) led(ua + w * 0.4, vb - (vb - va) * 0.15, blink(k, 40) ? '#4ade80' : '#166534', Math.max(1, Math.min(pu * 0.22, v.tw * w * 0.5)));
      }
      poly(ctx, quad(F, 0.15, 0.17, vm(0.15), vm(0.85)), vd.accent);
      if (!off) led(0.84, vm(0.5), bad ? '#ef4444' : '#22c55e');
    }
    if (bad) poly(ctx, shape, `rgba(239,68,68,${0.25 + 0.2 * Math.sin(t / 200)})`);
    if (opts.hoverId === d.id && opts.selection !== d.id) poly(ctx, shape, 'rgba(226,232,240,.08)', 'rgba(226,232,240,.8)', 1.2);
    if (opts.selection === d.id) { ctx.save(); ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 8; poly(ctx, shape, 'rgba(34,211,238,.15)', '#22d3ee', 1.6); ctx.restore(); }
    B.devHits.push({ id: d.id, poly: shape });
  }

  // Patch cords pelo organizador vertical da direita
  if (fine && detail) {
    for (const c of state.cables) {
      const A = devPos[c.a.dev], Bp = devPos[c.b.dev];
      if (!A && !Bp) continue;
      const mg = (c.a.iface || '').match(/iDRAC|iLO|XCC|BMC|mgmt/i) || (c.b.iface || '').match(/iDRAC|iLO|XCC|BMC|mgmt/i);
      ctx.strokeStyle = c.status !== 'ok' ? CABLE_COLOR.bad : mg ? CABLE_COLOR.mgmt : CABLE_COLOR[c.type] || '#3b82f6';
      ctx.lineWidth = Math.max(1, pu * (c.type === 'dac' ? 0.32 : 0.22));
      const end = (P, side) => F(portU(P.d, side), P.v);
      ctx.beginPath();
      if (A && Bp) {
        const pa = end(A, c.a.iface), pb = end(Bp, c.b.iface), ca = F(0.96, A.v), cb = F(0.96, Bp.v);
        ctx.moveTo(pa[0], pa[1]); ctx.bezierCurveTo(ca[0], ca[1], cb[0], cb[1], pb[0], pb[1]);
      } else {
        const P = A || Bp, pa = end(P, A ? c.a.iface : c.b.iface), top = F(0.95, 1.0);
        ctx.moveTo(pa[0], pa[1]); ctx.quadraticCurveTo(F(0.96, P.v)[0], F(0.96, P.v)[1], top[0], top[1]);
      }
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  // Porta frontal (malha perfurada) — abre ao selecionar o rack ou um equipamento dele
  const target = opts.selection === f.id || selDev ? 1 : 0;
  const cur = doorOpen[f.id] != null ? doorOpen[f.id] : target;
  const nx = cur + (target - cur) * Math.min(1, frameDt * 7);
  doorOpen[f.id] = Math.abs(nx - target) < 0.005 ? target : nx;
  const a = doorOpen[f.id];
  if (a < 0.02) {
    poly(ctx, quad(F, 0.04, 0.96, 0.02, 0.98), 'rgba(15,21,31,.5)', 'rgba(148,163,184,.25)');
    if (detail) { const p0 = F(0.9, 0.45), p1 = F(0.9, 0.6); ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); ctx.lineWidth = 1; }
  } else {
    const cL = B.wc[B.iL], cB = B.wc[B.iB];
    const ex = cB[0] - cL[0], ey = cB[1] - cL[1];
    const mx = (cL[0] + cB[0]) / 2 - (f.x + 0.5), my = (cL[1] + cB[1]) / 2 - (f.y + 0.5), ml = Math.hypot(mx, my) || 1;
    const len = Math.hypot(ex, ey), th0 = a * 1.85;
    const endW = [cL[0] + ex * Math.cos(th0) + (mx / ml) * len * Math.sin(th0), cL[1] + ey * Math.cos(th0) + (my / ml) * len * Math.sin(th0)];
    const door = [v.P(cL[0], cL[1], h * 0.02), v.P(endW[0], endW[1], h * 0.02), v.P(endW[0], endW[1], h * 0.98), v.P(cL[0], cL[1], h * 0.98)];
    poly(ctx, door, 'rgba(30,41,59,.82)', 'rgba(148,163,184,.45)');
    if (detail) {
      ctx.fillStyle = 'rgba(148,163,184,.12)';
      for (let k = 1; k < 10; k++) { const p = lerp(lerp(door[0], door[3], k / 10), lerp(door[1], door[2], k / 10), 0.5); ctx.fillRect(p[0] - 1, p[1], 2, 1); }
    }
  }

  // LED de status no topo
  const tone = TONE[rackTone(state, snap, f.id)];
  ctx.save();
  ctx.shadowColor = tone; ctx.shadowBlur = 8;
  ctx.fillStyle = tone;
  ctx.beginPath(); ctx.ellipse(B.topC[0], B.topC[1], v.th * 0.12, v.th * 0.06, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  return B;
}

function drawCooler(ctx, v, state, f, t, detail) {
  const m = EQ[f.model];
  const failed = f.status === 'failed' || f.status === 'repairing';
  const running = !failed && state.power.coolingPowered;
  let B;
  if (m.liquid) {
    // CDU: gabinete claro com manifolds de água (azul = fria, vermelho = quente) no topo.
    B = box(ctx, v, f.x, f.y, 0.1, v.th * 2.4, { left: '#dfe5ec', right: '#aeb9c6', top: '#f1f5f9', rim: 'rgba(255,255,255,.4)' });
    poly(ctx, quad(B.front, 0.16, 0.84, 0.72, 0.88), '#0f172a');
    const s = B.front(0.24, 0.8);
    ctx.fillStyle = failed ? '#ef4444' : running ? '#38bdf8' : '#64748b';
    ctx.fillRect(s[0], s[1] - 1, Math.max(2, v.th * 0.2), 2);
    for (let k = 0; k < 2; k++) {
      const c = B.front(0.32 + k * 0.36, 0.38);
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.ellipse(c[0], c[1], v.th * 0.13, v.th * 0.17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = running ? '#3aa0ff' : '#475569';
      ctx.beginPath(); ctx.ellipse(c[0], c[1], v.th * 0.05, v.th * 0.065, 0, 0, Math.PI * 2); ctx.fill();
    }
    const tc = B.topC;
    for (const [dx, col] of [[-0.18, '#3aa0ff'], [0.18, '#e5533d']]) {
      const x0 = tc[0] + dx * v.th * 1.6, y0 = tc[1];
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, v.th * 0.12); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, y0 - v.th * 0.55); ctx.stroke();
    }
    ctx.lineWidth = 1; ctx.lineCap = 'butt';
  } else if (m.inrow) {
    B = box(ctx, v, f.x, f.y, 0.12, v.th * 2.9, { left: '#1b2230', right: '#121822', top: '#2b3546' });
    for (let k = 0; k < 3; k++) {
      const c = B.front(0.5, 0.2 + k * 0.28);
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(c[0], c[1], v.th * 0.22, v.th * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
      if (running && detail) drawBlades(ctx, c[0], c[1], v.th * 0.2, v.th * 0.27, t / 90 + k);
    }
  } else if (m.precision) {
    B = box(ctx, v, f.x, f.y, 0.06, v.th * 2.3, { left: '#d3dae3', right: '#a3aebd', top: '#eef2f6', rim: 'rgba(255,255,255,.4)' });
    for (let k = 0; k < 7; k++) { const a = B.front(0.1, 0.08 + k * 0.06), b = B.front(0.9, 0.08 + k * 0.06); ctx.strokeStyle = 'rgba(30,41,59,.45)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    poly(ctx, quad(B.front, 0.18, 0.5, 0.66, 0.8), '#0f172a');
    const s = B.front(0.26, 0.73);
    ctx.fillStyle = failed ? '#ef4444' : '#22c55e';
    ctx.fillRect(s[0], s[1] - 1, Math.max(2, v.th * 0.16), 2);
    // Ventilador no topo
    ctx.fillStyle = '#334155';
    ctx.beginPath(); ctx.ellipse(B.topC[0], B.topC[1], v.th * 0.55, v.th * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    if (detail) drawBlades(ctx, B.topC[0], B.topC[1], v.th * 0.5, v.th * 0.25, running ? t / 70 : 0.3);
  } else {
    B = box(ctx, v, f.x, f.y, 0.18, v.th * 1.1, { left: '#e5e9ee', right: '#b9c2cd', top: '#f8fafc', rim: 'rgba(255,255,255,.5)' });
    for (let k = 0; k < 4; k++) { const a = B.front(0.12, 0.2 + k * 0.12), b = B.front(0.88, 0.2 + k * 0.12); ctx.strokeStyle = 'rgba(30,41,59,.35)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    const s = B.front(0.82, 0.8);
    ctx.fillStyle = failed ? '#ef4444' : running ? '#38bdf8' : '#64748b';
    ctx.beginPath(); ctx.arc(s[0], s[1], Math.max(1.5, v.th * 0.06), 0, Math.PI * 2); ctx.fill();
  }
  return B;
}
function drawBlades(ctx, cx, cy, rx, ry, a) {
  ctx.strokeStyle = 'rgba(203,213,225,.85)';
  ctx.lineWidth = Math.max(1, rx * 0.12);
  for (let k = 0; k < 3; k++) {
    const ang = a + (k * Math.PI * 2) / 3;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * rx * 0.9, cy + Math.sin(ang) * ry * 0.9); ctx.stroke();
  }
  ctx.lineWidth = 1;
}

function drawUps(ctx, v, state, f, t) {
  const m = EQ[f.model];
  const big = m.batteryKWh >= 8;
  const B = box(ctx, v, f.x, f.y, big ? 0.05 : 0.14, v.th * (big ? 2.5 : 1.6), { left: '#2b3038', right: '#1c2027', top: '#3b424d' });
  const onBattery = state.power.mode === 'ups';
  const lcd = f.status !== 'ok' ? '#ef4444' : onBattery ? (Math.floor(t / 350) % 2 ? '#f59e0b' : '#78350f') : '#22c55e';
  ctx.save(); ctx.shadowColor = lcd; ctx.shadowBlur = 6;
  poly(ctx, quad(B.front, 0.15, 0.55, 0.72, 0.84), lcd);
  ctx.restore();
  const frac = Math.max(0, Math.min(1, (f.charge || 0) / m.batteryKWh));
  poly(ctx, quad(B.front, 0.68, 0.82, 0.1, 0.62), '#111318');
  poly(ctx, quad(B.front, 0.68, 0.82, 0.1, 0.1 + 0.52 * frac), frac > 0.3 ? '#eab308' : '#ef4444');
  return B;
}

function drawPanel(ctx, v, state, f) {
  const B = box(ctx, v, f.x, f.y, 0.2, v.th * 2.1, { left: '#a1a9b4', right: '#7c8591', top: '#c4cbd4', rim: 'rgba(255,255,255,.3)' });
  const a = B.front(0.5, 0.75), b = B.front(0.35, 0.55), c = B.front(0.65, 0.55);
  poly(ctx, [a, b, c], '#facc15', '#1f2937');
  const l = B.front(0.5, 0.25);
  ctx.fillStyle = f.status === 'ok' ? '#22c55e' : '#ef4444';
  ctx.fillRect(l[0] - 1, l[1] - 1, 2.5, 2.5);
  return B;
}

function drawGenerator(ctx, v, state, f, t, detail) {
  const running = state.power.mode === 'generator' && f.status === 'ok';
  const jit = running ? Math.sin(t / 25) * 0.6 : 0;
  ctx.save(); ctx.translate(jit, 0);
  const B = box(ctx, v, f.x, f.y, 0.04, v.th * 1.35, { left: '#cf9a12', right: '#9c7209', top: '#e6b422', rim: 'rgba(255,255,255,.25)' });
  for (let k = 0; k < 5; k++) { const a = B.side(0.15 + k * 0.15, 0.2), b = B.side(0.15 + k * 0.15, 0.8); ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  // Escapamento
  const ex = [B.topC[0] + v.th * 0.35, B.topC[1] - v.th * 0.05];
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(ex[0] - 2, ex[1] - v.th * 0.6, 4, v.th * 0.6);
  ctx.restore();
  if (running && detail) {
    for (let k = 0; k < 5; k++) {
      const ph = ((t / 1400) + k / 5) % 1;
      ctx.fillStyle = `rgba(148,163,184,${0.35 * (1 - ph)})`;
      ctx.beginPath(); ctx.arc(ex[0] + ph * v.th * 0.6, ex[1] - v.th * 0.6 - ph * v.th * 1.6, v.th * (0.1 + ph * 0.3), 0, Math.PI * 2); ctx.fill();
    }
  }
  return B;
}

function drawEntity(ctx, v, state, snap, f, t, detail, opts) {
  const cat = EQ[f.model].category;
  if (cat === 'rack') return drawRack(ctx, v, state, snap, f, t, detail, opts || {});
  if (cat === 'cooling') return drawCooler(ctx, v, state, f, t, detail);
  if (cat === 'ups') return drawUps(ctx, v, state, f, t);
  if (cat === 'panel') return drawPanel(ctx, v, state, f);
  return drawGenerator(ctx, v, state, f, t, detail);
}

function label(ctx, x, y, text, color) {
  ctx.font = '600 11px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 10;
  ctx.fillStyle = 'rgba(15,23,42,.82)';
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - 9, w, 17, 5); ctx.fill();
  ctx.strokeStyle = color || 'rgba(148,163,184,.35)'; ctx.stroke();
  ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function heatColor(temp, a) {
  const hue = Math.max(0, Math.min(210, 210 - (temp - 18) * (210 / 24)));
  return `hsla(${hue}, 85%, 50%, ${a})`;
}

/* ---------------- Quadro ---------------- */
/**
 * opts: { hover:{x,y}|null, hoverId, selection, buildModel, heatmap, reduced }
 * Retorna [{ id, poly }] na ordem de desenho (para pickObject).
 */
export function drawIso(canvas, state, snap, cam, opts, t) {
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  if (!cssW || !cssH) return [];
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const v = makeView(state, cam, cssW, cssH);
  const detail = cam.zoom >= 0.55;
  const { W, H, RW, RH, th } = v;

  // Fundo
  const bg = ctx.createRadialGradient(cssW / 2, cssH * 0.45, 50, cssW / 2, cssH / 2, Math.max(cssW, cssH) * 0.8);
  bg.addColorStop(0, '#111a28'); bg.addColorStop(1, '#070b12');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, cssW, cssH);

  // Laje (espessura do piso elevado)
  const slab = th * 0.45;
  const c0 = v.PR(0, RH), c1 = v.PR(RW, RH), c2 = v.PR(RW, 0);
  poly(ctx, [c0, c1, [c1[0], c1[1] + slab], [c0[0], c0[1] + slab]], '#0b1220');
  poly(ctx, [c1, c2, [c2[0], c2[1] + slab], [c1[0], c1[1] + slab]], '#080e18');

  // Paredes do fundo
  const wh = th * 3.6;
  const wA = [v.PR(0, 0), v.PR(RW, 0), v.PR(RW, 0, wh), v.PR(0, 0, wh)];
  const wB = [v.PR(0, RH), v.PR(0, 0), v.PR(0, 0, wh), v.PR(0, RH, wh)];
  const gA = ctx.createLinearGradient(0, wA[2][1], 0, wA[1][1]);
  gA.addColorStop(0, '#1c2636'); gA.addColorStop(1, '#141c29');
  poly(ctx, wA, gA, 'rgba(148,163,184,.12)');
  const gB = ctx.createLinearGradient(0, wB[2][1], 0, wB[0][1]);
  gB.addColorStop(0, '#17202e'); gB.addColorStop(1, '#101722');
  poly(ctx, wB, gB, 'rgba(148,163,184,.12)');
  // Eletrocalha na parede e rodapé
  ctx.strokeStyle = 'rgba(202,138,4,.55)'; ctx.lineWidth = Math.max(1.5, th * 0.1);
  ctx.beginPath(); { const a = v.PR(0, RH, wh * 0.82), b = v.PR(0, 0, wh * 0.82), c = v.PR(RW, 0, wh * 0.82); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); } ctx.stroke();
  ctx.lineWidth = 1;
  // Porta na parede da esquerda
  { const d0 = v.PR(0, RH * 0.5 - 0.7), d1 = v.PR(0, RH * 0.5 + 0.7); poly(ctx, [d1, d0, [d0[0], d0[1] - th * 2.4], [d1[0], d1[1] - th * 2.4]], '#0b1018', 'rgba(148,163,184,.25)'); }

  // Piso elevado
  const occupied = new Set(state.floor.map((f) => f.x + ',' + f.y));
  const perf = new Set();
  for (const f of state.floor) {
    if (EQ[f.model].category !== 'rack') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (f.x + dx) + ',' + (f.y + dy);
      if (!occupied.has(k)) perf.add(k);
    }
  }
  const tctx = opts.heatmap ? snap.thermalCtx : null;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const pts = [v.P(x, y), v.P(x + 1, y), v.P(x + 1, y + 1), v.P(x, y + 1)];
      const k = x + ',' + y;
      const alt = (x + y) % 2 === 0;
      poly(ctx, pts, perf.has(k) ? (alt ? '#17283c' : '#152437') : alt ? '#1a2333' : '#18202f', 'rgba(7,11,18,.9)');
      if (tctx) poly(ctx, pts, heatColor(DCT.sim.cooling.tileTemp(state, tctx, x, y), 0.32));
      if (perf.has(k) && detail) {
        ctx.fillStyle = 'rgba(125,211,252,.28)';
        for (let a = 1; a <= 3; a++) for (let b = 1; b <= 3; b++) { const p = v.P(x + a / 4, y + b / 4); ctx.fillRect(p[0] - 0.75, p[1] - 0.5, 1.5, 1); }
      }
    }
  }
  // Tile sob o cursor
  if (opts.hover && !opts.buildModel) {
    const { x, y } = opts.hover;
    poly(ctx, [v.P(x, y), v.P(x + 1, y), v.P(x + 1, y + 1), v.P(x, y + 1)], 'rgba(148,163,184,.10)', 'rgba(226,232,240,.55)');
  }

  // Partículas de ar frio (no piso)
  frameDt = Math.min(0.1, Math.max(0, (t - lastT) / 1000));
  stepParticles(state, snap, t, opts.reduced);
  for (const p of parts) {
    if (p.k !== 'cold') continue;
    const s = v.P(p.x, p.y, p.z * th);
    const a = Math.min(1, p.life / 0.6) * 0.75;
    ctx.fillStyle = `rgba(125,211,252,${a})`;
    const ps = Math.min(3, Math.max(1.5, th * 0.08)); ctx.fillRect(s[0] - ps / 2, s[1] - ps / 2, ps, ps);
  }

  // Objetos (algoritmo do pintor)
  const items = state.floor.map((f) => ({ f, d: v.depth(f.x + 0.5, f.y + 0.5) }));
  if (opts.buildModel && opts.hover && !occupied.has(opts.hover.x + ',' + opts.hover.y)) {
    items.push({ ghost: true, f: { id: '__ghost', model: opts.buildModel, x: opts.hover.x, y: opts.hover.y, status: 'ok', charge: EQ[opts.buildModel].batteryKWh || 0, name: '' }, d: v.depth(opts.hover.x + 0.5, opts.hover.y + 0.5) });
  }
  items.sort((a, b) => a.d - b.d);
  const hits = [];
  const tops = {};
  for (const it of items) {
    const f = it.f;
    const sc = v.P(f.x + 0.5, f.y + 0.5);
    if (sc[0] < -th * 2 || sc[0] > cssW + th * 2 || sc[1] < -th || sc[1] > cssH + th * 5) continue;
    // Sombra
    const sh = [v.P(f.x + 0.05, f.y + 0.05), v.P(f.x + 1.15, f.y + 0.05), v.P(f.x + 1.15, f.y + 1.15), v.P(f.x + 0.05, f.y + 1.15)];
    poly(ctx, sh, 'rgba(0,0,0,.28)');
    if (it.ghost) {
      const okPlace = DCT.sim.infra.canPlaceFloor(state, f.model, f.x, f.y).ok;
      ctx.save(); ctx.globalAlpha = 0.55;
      const B = drawEntity(ctx, v, state, snap, f, t, detail, {});
      ctx.globalAlpha = 0.35;
      poly(ctx, B.sil, okPlace ? '#22c55e' : '#ef4444');
      ctx.restore();
      poly(ctx, B.sil, null, okPlace ? '#4ade80' : '#f87171', 1.5);
      continue;
    }
    const B = drawEntity(ctx, v, state, snap, f, t, detail, opts);
    tops[f.id] = B;
    hits.push({ id: f.id, poly: B.sil });
    if (B.devHits) for (const h of B.devHits) hits.push(h);
    const failed = f.status === 'failed' || f.status === 'repairing';
    if (failed) {
      // Giroflex de alerta + anel pulsante no piso
      const on = Math.floor(t / 300) % 2 === 0;
      const ph = (t % 1200) / 1200;
      const fc = v.P(f.x + 0.5, f.y + 0.5);
      ctx.strokeStyle = `rgba(239,68,68,${0.8 * (1 - ph)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(fc[0], fc[1], th * (0.6 + ph * 0.9), th * (0.3 + ph * 0.45), 0, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1;
      const r = Math.max(4, th * 0.2), by = B.topC[1] - r * 1.4;
      ctx.fillStyle = '#1f2937'; ctx.fillRect(B.topC[0] - r * 0.7, by + r * 0.6, r * 1.4, r * 0.8);
      ctx.save(); ctx.shadowColor = '#ef4444'; ctx.shadowBlur = on ? 20 : 4;
      ctx.fillStyle = on ? '#ef4444' : '#991b1b';
      ctx.beginPath(); ctx.arc(B.topC[0], by + r * 0.6, r, Math.PI, 0); ctx.fill();
      ctx.restore();
    }
    if (opts.hoverId === f.id && opts.selection !== f.id) poly(ctx, B.sil, 'rgba(226,232,240,.06)', 'rgba(226,232,240,.6)', 1.5);
    if (opts.selection === f.id) {
      ctx.save(); ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 12;
      poly(ctx, B.sil, 'rgba(34,211,238,.08)', '#22d3ee', 2);
      ctx.restore();
    }
  }

  // Eletrocalhas aéreas entre racks (cabos do DCIM)
  const runs = {};
  for (const c of state.cables || []) {
    const a = DCT.sim.infra.deviceById(state, c.a.dev), b = DCT.sim.infra.deviceById(state, c.b.dev);
    if (!a || !b || a.rackId === b.rackId) continue;
    const key = [a.rackId, b.rackId].sort().join('|') + '|' + (c.status === 'ok' ? c.type : 'bad');
    runs[key] = runs[key] || { ra: a.rackId, rb: b.rackId, type: c.type, bad: c.status !== 'ok', n: 0 };
    runs[key].n++;
  }
  for (const r of Object.values(runs)) {
    const fa = DCT.sim.infra.floorById(state, r.ra), fb = DCT.sim.infra.floorById(state, r.rb);
    if (!fa || !fb) continue;
    const z = th * (Math.max(rackH(fa), rackH(fb)) + 0.35);
    const pts = [v.P(fa.x + 0.5, fa.y + 0.5, z - th * 0.35), v.P(fa.x + 0.5, fa.y + 0.5, z), v.P(fb.x + 0.5, fa.y + 0.5, z), v.P(fb.x + 0.5, fb.y + 0.5, z), v.P(fb.x + 0.5, fb.y + 0.5, z - th * 0.35)];
    ctx.strokeStyle = r.bad ? '#ef4444' : r.type === 'mmf' ? 'rgba(34,211,238,.85)' : 'rgba(250,204,21,.7)';
    ctx.lineWidth = Math.min(4, 1.3 + r.n * 0.35) * Math.max(0.7, cam.zoom);
    ctx.setLineDash(r.type === 'mmf' ? [6, 4] : []);
    if (r.type === 'mmf') ctx.lineDashOffset = -t / 40;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.lineWidth = 1;
  }

  // Calor saindo dos racks
  for (const p of parts) {
    if (p.k !== 'hot') continue;
    const s = v.P(p.x, p.y, p.z * th);
    const a = (p.life / p.max) * 0.55;
    ctx.fillStyle = heatColor(p.temp + 6, a);
    ctx.beginPath(); ctx.arc(s[0], s[1], Math.min(3.5, Math.max(1, th * 0.07)) * (1.6 - p.life / p.max), 0, Math.PI * 2); ctx.fill();
  }

  // Rótulos e marcador de seleção
  for (const f of state.floor) {
    const B = tops[f.id];
    if (!B) continue;
    const sel = opts.selection === f.id, hov = opts.hoverId === f.id;
    if (sel) {
      const bob = Math.sin(t / 220) * 4;
      const y0 = B.topC[1] - 30 + bob;
      poly(ctx, [[B.topC[0] - 6, y0 - 8], [B.topC[0] + 6, y0 - 8], [B.topC[0], y0]], '#22d3ee');
    }
    if (sel || hov || cam.zoom >= 0.95) label(ctx, B.topC[0], B.topC[1] - (sel ? 48 : 16), f.name, sel ? '#22d3ee' : f.status !== 'ok' ? '#ef4444' : null);
  }

  // Estado elétrico
  if (state.power.mode === 'blackout' && state.devices.length) {
    ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(0, 0, cssW, cssH);
    const on = Math.floor(t / 500) % 2 === 0;
    for (const [x, y] of [[0.08, 0.1], [0.92, 0.1]]) {
      const g = ctx.createRadialGradient(cssW * x, cssH * y, 2, cssW * x, cssH * y, 120);
      g.addColorStop(0, on ? 'rgba(239,68,68,.55)' : 'rgba(239,68,68,.15)'); g.addColorStop(1, 'rgba(239,68,68,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, cssW, cssH);
    }
    ctx.fillStyle = '#ef4444'; ctx.font = 'bold 30px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('BLACKOUT', cssW / 2, 60);
  } else if (state.power.mode === 'ups' || state.power.mode === 'generator') {
    const a = 0.25 + 0.2 * Math.sin(t / 300);
    const col = state.power.mode === 'ups' ? `rgba(245,158,11,${a})` : `rgba(234,179,8,${a * 0.6})`;
    ctx.strokeStyle = col; ctx.lineWidth = 10; ctx.strokeRect(5, 5, cssW - 10, cssH - 10); ctx.lineWidth = 1;
  }
  return { hits, view: v };
}
