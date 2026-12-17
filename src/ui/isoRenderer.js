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
import { drawPerson, lookFor } from './people';
import { badgeBeep, fireSiren, gasWhoosh } from './ambient';

export const BASE_TH = 26; // altura do losango do tile com zoom 1
const TONE = { green: '#22c55e', amber: '#f59e0b', red: '#ef4444', gray: '#7b7874', blue: '#3b82f6' };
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
  return { W, H, RW, RH, th, tw, P, PR, depth, unproject, Rinv, rot, cssW, cssH };
}

/** Zoom e pan que enquadram a sala inteira. */
export function fitCamera(state, cssW, cssH, rot = 0) {
  const W = state.room.width, H = state.room.height;
  // sala + pátio de geradores à direita (~8 tiles) + rua na frente (~3,6 tiles)
  const isoW = (W + H + 11) * BASE_TH, isoH = ((W + H + 7) * BASE_TH) / 2 + BASE_TH * 5;
  const zoom = Math.max(0.35, Math.min(2.2, Math.min((cssW * 0.94) / isoW, (cssH * 0.92) / isoH)));
  return { zoom, px: -BASE_TH * zoom * 2.2, py: BASE_TH * zoom * -0.6, rot };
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
  Dell: { body: '#242322', bezel: '#434240', accent: '#b4b2b0' },
  HPE: { body: '#31302f', bezel: '#888684', accent: '#01a982' },
  Lenovo: { body: '#1a1a1a', bezel: '#2a2a29', accent: '#e2231a' },
  Supermicro: { body: '#292827', bezel: '#3c3a38', accent: '#9b9895' },
  Cisco: { body: '#363330', bezel: '#43403c', accent: '#049fd9' },
  MikroTik: { body: '#434240', bezel: '#555452', accent: '#d9d9d8' },
  Juniper: { body: '#222221', bezel: '#31302f', accent: '#84b135' },
};
const CABLE_COLOR = { cat6: '#3b82f6', dac: '#10100f', mmf: '#22d3ee', mgmt: '#facc15', bad: '#ef4444' };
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
  const B = box(ctx, v, f.x, f.y, 0.1, h, { left: '#211f1d', right: '#161513', top: '#383532' });
  const F = B.front;
  const pu = (h * 0.9) / m.units; // pixels por U
  const fine = pu >= 2.2;
  const vOf = (u) => 0.05 + (u / m.units) * 0.9;
  B.devHits = [];

  // Interior / painéis cegos
  poly(ctx, quad(F, 0.07, 0.93, 0.03, 0.97), '#11100f', 'rgba(170,166,162,.12)');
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
    ctx.strokeStyle = 'rgba(170,166,162,.06)';
    for (let k = 1; k < m.units; k++) { const a = F(0.09, vOf(k)), b = F(0.91, vOf(k)); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    // trilhos verticais com furação
    for (const u of [0.09, 0.91]) { const a = F(u, 0.04), b = F(u, 0.96); ctx.strokeStyle = 'rgba(123,120,116,.45)'; ctx.lineWidth = Math.max(1, pu * 0.3); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.lineWidth = 1; }
  }

  const devs = DCT.sim.infra.devicesInRack(state, f.id);
  const selDev = opts.selection && devs.find((d) => d.id === opts.selection);
  const devPos = {};
  const tiny = pu < 1.2, runs = [];
  if (tiny) devs.sort((a, b) => a.u - b.u);
  for (const d of devs) {
    const dm = EQ[d.model];
    const v0 = vOf(d.u - 1), v1 = vOf(d.u - 1 + dm.units) - 0.003;
    devPos[d.id] = { d, v: (v0 + v1) / 2 };
    const bad = d.status === 'failed' || d.status === 'repairing' || d.thermal === 'shutdown';
    const off = !DCT.sim.power.deviceRunning(state, d);
    const shape = quad(F, 0.1, 0.9, v0, v1);
    if (!fine) {
      const base = bad ? '#7f1d1d' : off ? '#2d2b29' : CAT_COLOR[dm.category];
      if (tiny) { // menos de ~1 px por U: junta equipamentos vizinhos da mesma cor numa faixa só
        const last = runs[runs.length - 1];
        if (last && last.base === base && Math.abs(last.v1 - v0) < 0.02) last.v1 = Math.max(last.v1, v1); else runs.push({ base, off, v0, v1 });
        continue;
      }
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
    poly(ctx, shape, off ? '#181716' : vd.body, 'rgba(0,0,0,.7)');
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
        poly(ctx, quad(F, ua, ub, vm(0.12), vm(0.88)), k < n ? '#454442' : '#121110');
        if (k < n && !off) {
          const st = dsk[k];
          const col = st === 'failed' ? '#ef4444' : st === 'rebuilding' ? (Math.floor(t / 250) % 2 ? '#f59e0b' : '#454442') : blink(k, 70) ? '#4ade80' : '#14532d';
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
        poly(ctx, quad(F, ua, ua + w * 0.8, va, vb), '#080807');
        const name = list[k + (list.length - ports > 0 ? list.length - ports : 0)];
        if (!off && name && cabled.has(name.name)) led(ua + w * 0.4, vb - (vb - va) * 0.15, blink(k, 40) ? '#4ade80' : '#166534', Math.max(1, Math.min(pu * 0.22, v.tw * w * 0.5)));
      }
      poly(ctx, quad(F, 0.15, 0.17, vm(0.15), vm(0.85)), vd.accent);
      if (!off) led(0.84, vm(0.5), bad ? '#ef4444' : '#22c55e');
    }
    if (bad) poly(ctx, shape, `rgba(239,68,68,${0.25 + 0.2 * Math.sin(t / 200)})`);
    if (opts.hoverId === d.id && opts.selection !== d.id) poly(ctx, shape, 'rgba(234,233,232,.08)', 'rgba(234,233,232,.8)', 1.2);
    if (opts.selection === d.id) { ctx.save(); ctx.shadowColor = '#4c8dff'; ctx.shadowBlur = 10; poly(ctx, shape, 'rgba(76,141,255,.2)', '#74a7ff', 1.8); ctx.restore(); }
    B.devHits.push({ id: d.id, poly: shape });
  }

  for (const r of runs) poly(ctx, quad(F, 0.11, 0.89, r.v0, r.v1), shade(r.base, r.off ? 1 : 0.75));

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
    poly(ctx, quad(F, 0.04, 0.96, 0.02, 0.98), 'rgba(25,23,21,.5)', 'rgba(170,166,162,.25)');
    if (detail) { const p0 = F(0.9, 0.45), p1 = F(0.9, 0.6); ctx.strokeStyle = '#aaa6a2'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); ctx.lineWidth = 1; }
    // LEDs vistos através da porta perfurada (piscam em qualquer zoom)
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const s1 = Math.max(1.3, v.th * 0.06), far = tiny || v.th < 9; // longe: um LED por servidor, sem halo
    for (const id in devPos) {
      const { d, v: vv } = devPos[id];
      if (!DCT.sim.power.deviceRunning(state, d)) continue;
      const bad = d.status === 'failed' || d.status === 'repairing' || d.thermal === 'shutdown';
      const hacked = hackSet.has(d.id);
      const hs = hash(d.id);
      for (let k = 0; k < (far ? 1 : 2); k++) {
        const on = hacked ? ((Math.floor(t / 47) * 2654435761 + k * 97 + hs) >>> 0) % 3 !== 0 : bad ? Math.floor(t / 350) % 2 === 0 : ((t / (110 + (hs % 160)) + hs * 0.29 + k * 0.43) % 1) < (k ? 0.35 : 0.8);
        if (!on) continue;
        const col = hacked ? (k ? '255,60,200' : '190,90,255') : bad ? '255,70,70' : d.status === 'degraded' ? '251,191,36' : k ? '96,165,250' : '74,222,128';
        const p = F(0.72 + k * 0.09, vv);
        if (!far) { ctx.fillStyle = 'rgba(' + col + ',.22)'; ctx.fillRect(p[0] - s1 * 1.6, p[1] - s1 * 1.6, s1 * 3.2, s1 * 3.2); }
        ctx.fillStyle = 'rgba(' + col + ',.95)'; ctx.fillRect(p[0] - s1 / 2, p[1] - s1 / 2, s1, s1);
        frameLeds.push([p[0], p[1], col, s1]);
      }
    }
    ctx.restore();
    poly(ctx, quad(F, 0.05, 0.95, 0.94, 0.965), DCT.sim.company.color(state));
  } else {
    const cL = B.wc[B.iL], cB = B.wc[B.iB];
    const ex = cB[0] - cL[0], ey = cB[1] - cL[1];
    const mx = (cL[0] + cB[0]) / 2 - (f.x + 0.5), my = (cL[1] + cB[1]) / 2 - (f.y + 0.5), ml = Math.hypot(mx, my) || 1;
    const len = Math.hypot(ex, ey), th0 = a * 1.85;
    const endW = [cL[0] + ex * Math.cos(th0) + (mx / ml) * len * Math.sin(th0), cL[1] + ey * Math.cos(th0) + (my / ml) * len * Math.sin(th0)];
    const door = [v.P(cL[0], cL[1], h * 0.02), v.P(endW[0], endW[1], h * 0.02), v.P(endW[0], endW[1], h * 0.98), v.P(cL[0], cL[1], h * 0.98)];
    poly(ctx, door, 'rgba(47,45,42,.82)', 'rgba(170,166,162,.45)');
    if (detail) {
      ctx.fillStyle = 'rgba(170,166,162,.12)';
      for (let k = 1; k < 10; k++) { const p = lerp(lerp(door[0], door[3], k / 10), lerp(door[1], door[2], k / 10), 0.5); ctx.fillRect(p[0] - 1, p[1], 2, 1); }
    }
  }

  // Superaquecimento: brilho laranja pulsando em volta do rack
  const inlet = snap.rackInlet && snap.rackInlet[f.id];
  if (inlet >= 30) {
    const k = Math.min(1, (inlet - 30) / 12), pul = 0.65 + 0.35 * Math.sin(t / 260 + f.x);
    const c = lerp(B.topC, v.P(f.x + 0.5, f.y + 0.5, 0), 0.45);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(c[0], c[1], 2, c[0], c[1], v.th * (1.6 + k));
    g.addColorStop(0, 'rgba(255,120,30,' + (0.42 * k * pul + 0.08) + ')'); g.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = g; ctx.fillRect(c[0] - v.th * 3, c[1] - v.th * 3, v.th * 6, v.th * 6);
    ctx.restore();
  }
  // LED de status no topo
  const tone = TONE[rackTone(state, snap, f.id)];
  // brilho falso (shadowBlur por rack custa caro em salas grandes)
  ctx.globalAlpha = 0.28; ctx.fillStyle = tone;
  ctx.beginPath(); ctx.ellipse(B.topC[0], B.topC[1], v.th * 0.26, v.th * 0.13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.ellipse(B.topC[0], B.topC[1], v.th * 0.12, v.th * 0.06, 0, 0, Math.PI * 2); ctx.fill();
  return B;
}

function drawCooler(ctx, v, state, f, t, detail) {
  const m = EQ[f.model];
  const failed = f.status === 'failed' || f.status === 'repairing';
  const running = !failed && state.power.coolingPowered;
  let B;
  if (m.liquid) {
    // CDU: gabinete claro com manifolds de água (azul = fria, vermelho = quente) no topo.
    B = box(ctx, v, f.x, f.y, 0.1, v.th * 2.4, { left: '#e7e6e4', right: '#bcbab8', top: '#f6f5f4', rim: 'rgba(255,255,255,.4)' });
    poly(ctx, quad(B.front, 0.16, 0.84, 0.72, 0.88), '#1e1d1b');
    const s = B.front(0.24, 0.8);
    ctx.fillStyle = failed ? '#ef4444' : running ? '#38bdf8' : '#7b7874';
    ctx.fillRect(s[0], s[1] - 1, Math.max(2, v.th * 0.2), 2);
    for (let k = 0; k < 2; k++) {
      const c = B.front(0.32 + k * 0.36, 0.38);
      ctx.fillStyle = '#474441';
      ctx.beginPath(); ctx.ellipse(c[0], c[1], v.th * 0.13, v.th * 0.17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = running ? '#3aa0ff' : '#5b5855';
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
    B = box(ctx, v, f.x, f.y, 0.12, v.th * 2.9, { left: '#282623', right: '#1c1a18', top: '#3b3936' });
    for (let k = 0; k < 3; k++) {
      const c = B.front(0.5, 0.2 + k * 0.28);
      ctx.strokeStyle = '#5b5855'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(c[0], c[1], v.th * 0.22, v.th * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
      if (running && detail) drawBlades(ctx, c[0], c[1], v.th * 0.2, v.th * 0.27, t / 90 + k);
    }
  } else if (m.precision) {
    B = box(ctx, v, f.x, f.y, 0.06, v.th * 2.3, { left: '#dddbd9', right: '#b3b0ad', top: '#f3f2f1', rim: 'rgba(255,255,255,.4)' });
    for (let k = 0; k < 7; k++) { const a = B.front(0.1, 0.08 + k * 0.06), b = B.front(0.9, 0.08 + k * 0.06); ctx.strokeStyle = 'rgba(47,45,42,.45)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    poly(ctx, quad(B.front, 0.18, 0.5, 0.66, 0.8), '#1e1d1b');
    const s = B.front(0.26, 0.73);
    ctx.fillStyle = failed ? '#ef4444' : '#22c55e';
    ctx.fillRect(s[0], s[1] - 1, Math.max(2, v.th * 0.16), 2);
    // Ventilador no topo
    ctx.fillStyle = '#474441';
    ctx.beginPath(); ctx.ellipse(B.topC[0], B.topC[1], v.th * 0.55, v.th * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    if (detail) drawBlades(ctx, B.topC[0], B.topC[1], v.th * 0.5, v.th * 0.25, running ? t / 70 : 0.3);
  } else {
    B = box(ctx, v, f.x, f.y, 0.18, v.th * 1.1, { left: '#eaeae9', right: '#c5c3c1', top: '#fafafa', rim: 'rgba(255,255,255,.5)' });
    for (let k = 0; k < 4; k++) { const a = B.front(0.12, 0.2 + k * 0.12), b = B.front(0.88, 0.2 + k * 0.12); ctx.strokeStyle = 'rgba(47,45,42,.35)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    const s = B.front(0.82, 0.8);
    ctx.fillStyle = failed ? '#ef4444' : running ? '#38bdf8' : '#7b7874';
    ctx.beginPath(); ctx.arc(s[0], s[1], Math.max(1.5, v.th * 0.06), 0, Math.PI * 2); ctx.fill();
  }
  return B;
}
function drawBlades(ctx, cx, cy, rx, ry, a) {
  ctx.strokeStyle = 'rgba(216,214,212,.85)';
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
  const B = box(ctx, v, f.x, f.y, big ? 0.05 : 0.14, v.th * (big ? 2.5 : 1.6), { left: '#333230', right: '#232220', top: '#464442' });
  const onBattery = state.power.mode === 'ups';
  const lcd = f.status !== 'ok' ? '#ef4444' : onBattery ? (Math.floor(t / 350) % 2 ? '#f59e0b' : '#78350f') : '#22c55e';
  ctx.save(); ctx.shadowColor = lcd; ctx.shadowBlur = 6;
  poly(ctx, quad(B.front, 0.15, 0.55, 0.72, 0.84), lcd);
  ctx.restore();
  const frac = Math.max(0, Math.min(1, (f.charge || 0) / m.batteryKWh));
  poly(ctx, quad(B.front, 0.68, 0.82, 0.1, 0.62), '#151514');
  poly(ctx, quad(B.front, 0.68, 0.82, 0.1, 0.1 + 0.52 * frac), frac > 0.3 ? '#eab308' : '#ef4444');
  return B;
}

function drawPanel(ctx, v, state, f) {
  const B = box(ctx, v, f.x, f.y, 0.2, v.th * 2.1, { left: '#acaba9', right: '#898784', top: '#ceccca', rim: 'rgba(255,255,255,.3)' });
  const a = B.front(0.5, 0.75), b = B.front(0.35, 0.55), c = B.front(0.65, 0.55);
  poly(ctx, [a, b, c], '#facc15', '#2d2b29');
  const l = B.front(0.5, 0.25);
  ctx.fillStyle = f.status === 'ok' ? '#22c55e' : '#ef4444';
  ctx.fillRect(l[0] - 1, l[1] - 1, 2.5, 2.5);
  return B;
}

function drawGenerator(ctx, v, state, f, t, detail) {
  const running = state.power.mode === 'generator' && f.status === 'ok' && !(pw.prev === 'utility' && t - pw.since < GEN_CRANK - 400);
  const jit = running ? Math.sin(t / 25) * 0.6 : 0;
  ctx.save(); ctx.translate(jit, 0);
  const B = box(ctx, v, f.x, f.y, 0.04, v.th * 1.35, { left: '#cf9a12', right: '#9c7209', top: '#e6b422', rim: 'rgba(255,255,255,.25)' });
  for (let k = 0; k < 5; k++) { const a = B.side(0.15 + k * 0.15, 0.2), b = B.side(0.15 + k * 0.15, 0.8); ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  // Escapamento
  const ex = [B.topC[0] + v.th * 0.35, B.topC[1] - v.th * 0.05];
  ctx.fillStyle = '#2d2b29';
  ctx.fillRect(ex[0] - 2, ex[1] - v.th * 0.6, 4, v.th * 0.6);
  ctx.restore();
  if (running) {
    const g0 = pw.prev === 'utility' ? GEN_CRANK : 0, el = t - pw.since;
    const start = pw.mode === 'generator' && el > g0 - 400 && el < g0 + 5000;
    for (let k = 0; k < (start ? 8 : 5); k++) {
      const ph = ((t / (start ? 700 : 1400)) + k / (start ? 8 : 5)) % 1;
      ctx.fillStyle = start ? `rgba(40,40,44,${0.6 * (1 - ph)})` : `rgba(170,166,162,${0.35 * (1 - ph)})`;
      ctx.beginPath(); ctx.arc(ex[0] + ph * v.th * 0.6, ex[1] - v.th * 0.6 - ph * v.th * 1.6, v.th * (0.1 + ph * 0.3), 0, Math.PI * 2); ctx.fill();
    }
  }
  return B;
}

/* ---------- Ambientação da sala ----------
   Paredes com placas e segurança, calhas de cabos, objetos soltos, luz de teto
   com sensor de presença e a sequência de queda de energia. Só visual. */
const pw = { mode: 'utility', prev: 'utility', since: 0, L: 1 };
const LIGHT = { utility: 1, generator: 0.8, ups: 0.3, blackout: 0.1 };
const GEN_CRANK = 4200;
let frameLeds = [];
let hackSet = new Set();
let exitGlow = null;
const lampLvl = new Map();
/** Porta de correr com leitor de crachá (liga a sala ao escritório). */
const dcDoor = { o: 0, was: false, lastT: 0, poly: null };
function drawDcDoor(ctx, v, t) {
  const { RH, th } = v;
  const dt = Math.min(0.1, Math.max(0, (t - dcDoor.lastT) / 1000)); dcDoor.lastT = t;
  let near = false;
  if (doorTile) for (const tk of techs.values()) if (Math.hypot(tk.x - doorTile[0] - 0.5, tk.y - doorTile[1] - 0.5) < 1.25) near = true;
  if (near && !dcDoor.was) badgeBeep();
  dcDoor.was = near;
  dcDoor.o += ((near ? 1 : 0) - dcDoor.o) * Math.min(1, dt * 5);
  const o = dcDoor.o, a = RH * 0.5 - 0.7, b = RH * 0.5 + 0.7, hh = th * 2.4;
  const P = (ry, z) => v.PR(0, ry, z);
  const gap = [P(b, 0), P(a, 0), P(a, hh), P(b, hh)];
  poly(ctx, gap, '#141920', 'rgba(255,255,255,.18)');
  if (o > 0.02) {
    // corredor do escritório, iluminado, visto pelo vão
    const g = ctx.createLinearGradient(0, gap[2][1], 0, gap[0][1]);
    g.addColorStop(0, 'rgba(255,226,180,' + 0.18 * o + ')'); g.addColorStop(1, 'rgba(255,214,160,' + 0.55 * o + ')');
    poly(ctx, gap, g);
    poly(ctx, [P(b, 0), P(a, 0), P(a + 0.25, hh * 0.18), P(b - 0.25, hh * 0.18)], 'rgba(255,236,200,' + 0.35 * o + ')');
  }
  // folha de correr: desliza para o fundo, por fora da parede
  const s = 1.4 * o, a1 = a - s, b1 = b - s;
  poly(ctx, [P(b1, 0), P(a1, 0), P(a1, hh), P(b1, hh)], '#2b3440', 'rgba(255,255,255,.25)');
  poly(ctx, [P(a1 + 0.92, hh * 0.52), P(a1 + 0.48, hh * 0.52), P(a1 + 0.48, hh * 0.86), P(a1 + 0.92, hh * 0.86)], 'rgba(140,180,220,.22)', 'rgba(255,255,255,.2)');
  poly(ctx, [P(b1, hh * 0.08), P(a1, hh * 0.08), P(a1, hh * 0.13), P(b1, hh * 0.13)], 'rgba(250,204,21,.55)');
  const hd0 = P(b1 - 0.12, hh * 0.38), hd1 = P(b1 - 0.12, hh * 0.58);
  ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = Math.max(1.5, th * 0.07); ctx.beginPath(); ctx.moveTo(hd0[0], hd0[1]); ctx.lineTo(hd1[0], hd1[1]); ctx.stroke(); ctx.lineWidth = 1;
  dcDoor.poly = gap;
}
function drawDoorSpill(ctx, v) {
  if (dcDoor.o < 0.02) return;
  const { RH } = v, a = RH * 0.5 - 0.7, b = RH * 0.5 + 0.7;
  const p0 = v.PR(0, a), p1 = v.PR(0, b), q1 = v.PR(1.6, b + 0.5), q0 = v.PR(1.6, a - 0.5);
  const g = ctx.createLinearGradient(p0[0], p0[1], (q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2);
  g.addColorStop(0, 'rgba(255,220,160,' + 0.22 * dcDoor.o + ')'); g.addColorStop(1, 'rgba(255,220,160,0)');
  poly(ctx, [p0, p1, q1, q0], g);
}
let propBlocked = new Set();

/** Desenha no plano de uma parede: A = fundo (ao longo de rx), B = esquerda (ao longo de ry, para o fundo). */
function onWall(ctx, v, wall, along, z, fn) {
  const p = wall === 'A' ? v.PR(along, 0, z) : v.PR(0, along, z);
  const q = wall === 'A' ? v.PR(along + 1, 0, z) : v.PR(0, along - 1, z);
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  ctx.save(); ctx.transform((q[0] - p[0]) / L, (q[1] - p[1]) / L, 0, 1, p[0], p[1]);
  fn(L);
  ctx.restore();
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawWallDecor(ctx, v, state, t) {
  const { RW, RH, th } = v;
  const wh = th * 3.6;
  const fs = Math.max(6, th * 0.3);
  // Tubulação de combate a incêndio no alto das paredes
  ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = Math.max(1.5, th * 0.09); ctx.lineCap = 'round';
  ctx.beginPath(); { const a = v.PR(0, RH - 0.3, wh * 0.93), b = v.PR(0, 0, wh * 0.93), c = v.PR(RW - 0.3, 0, wh * 0.93); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); } ctx.stroke();
  ctx.lineCap = 'butt'; ctx.lineWidth = 1;

  // Placa da sala + logo da empresa
  const co = state.company || {};
  const color = DCT.sim.company.color(state);
  const signW = Math.min(4.6, RW * 0.3);
  const s0 = RW * 0.5 - signW - 0.3;
  onWall(ctx, v, 'A', s0, wh * 0.78, (L) => {
    rrect(ctx, 0, 0, signW * L, th * 0.62, 3); ctx.fillStyle = '#141a23'; ctx.fill(); ctx.strokeStyle = '#3d4859'; ctx.stroke();
    ctx.fillStyle = '#d7dee8'; ctx.font = '600 ' + fs + 'px Inter, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(TH.sign || 'SALA DE SERVIDORES', signW * L / 2, th * 0.31);
  });
  onWall(ctx, v, 'A', RW * 0.5 + 0.4, wh * 0.82, (L) => {
    const sz = th * 0.8;
    rrect(ctx, 0, 0, sz, sz, 4); ctx.fillStyle = color; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '700 ' + (sz * 0.55) + 'px Inter, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(((co.name || 'D')[0] || 'D').toUpperCase(), sz / 2, sz / 2 + 1);
    ctx.fillStyle = TH.wallText; ctx.textAlign = 'left'; ctx.font = '650 ' + (fs * 1.3) + 'px Inter, system-ui';
    ctx.fillText(DCT.sim.company.name(state), sz + th * 0.25, sz / 2 + 1);
  });

  // Porta: placa de saída e leitor de crachá
  onWall(ctx, v, 'B', RH * 0.5 + 0.55, th * 2.95, (L) => {
    const w = L * 1.1, h = th * 0.34;
    rrect(ctx, 0, 0, w, h, 2); ctx.fillStyle = '#0f8a4a'; ctx.fill();
    ctx.fillStyle = '#eafff2'; ctx.font = '700 ' + (h * 0.62) + 'px Inter, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('SAÍDA', w / 2, h / 2 + 0.5);
    const m = ctx.getTransform(); exitGlow = [m.e + (w / 2) * m.a, m.f + (w / 2) * m.b + h / 2];
  });
  onWall(ctx, v, 'B', RH * 0.5 + 1.05, th * 1.45, (L) => {
    const w = L * 0.16, h = th * 0.32;
    rrect(ctx, 0, 0, w, h, 2); ctx.fillStyle = '#1c232d'; ctx.fill(); ctx.strokeStyle = '#4b5668'; ctx.stroke();
    ctx.fillStyle = dcDoor.was || dcDoor.o > 0.1 ? '#4ade80' : Math.floor(t / 1200) % 2 ? '#ef4444' : '#7f1d1d'; ctx.fillRect(w * 0.3, h * 0.18, w * 0.4, Math.max(1, h * 0.1));
    if (dcDoor.was) { ctx.fillStyle = 'rgba(74,222,128,.35)'; ctx.fillRect(-w * 0.2, -h * 0.2, w * 1.4, h * 0.7); }
    ctx.fillStyle = '#334155'; ctx.fillRect(w * 0.2, h * 0.45, w * 0.6, h * 0.38);
  });

  // Extintores com placa
  const ext = (wall, along) => onWall(ctx, v, wall, along, th * 1.95, (L) => {
    const w = L * 0.17;
    ctx.fillStyle = '#dc2626'; ctx.fillRect(-w * 0.1, 0, w * 1.2, th * 0.26);
    ctx.fillStyle = '#fff'; ctx.font = '700 ' + (th * 0.16) + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('▲', w * 0.5, th * 0.13);
    const y0 = th * 0.55, h = th * 0.72;
    rrect(ctx, 0, y0, w, h, w * 0.4); ctx.fillStyle = '#e11d48'; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(w * 0.18, y0 + h * 0.15, w * 0.14, h * 0.7);
    ctx.fillStyle = '#111'; ctx.fillRect(w * 0.3, y0 - th * 0.08, w * 0.4, th * 0.1);
    ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1, th * 0.04); ctx.beginPath(); ctx.moveTo(w * 0.7, y0 - th * 0.03); ctx.quadraticCurveTo(w * 1.3, y0 + h * 0.3, w * 0.9, y0 + h * 0.7); ctx.stroke(); ctx.lineWidth = 1;
  });
  ext('A', RW * 0.2); ext('A', RW * 0.8); ext('B', RH * 0.22);

  // Cilindros de gás (FM-200) no canto do fundo + central de alarme
  for (let k = 0; k < 3; k++) {
    const b = v.PR(0.7 + k * 0.42, 0.28, 0), h = th * 1.7, w = Math.max(3, th * 0.3);
    const g = ctx.createLinearGradient(b[0] - w / 2, 0, b[0] + w / 2, 0);
    g.addColorStop(0, '#7f1d1d'); g.addColorStop(0.4, '#ef4444'); g.addColorStop(1, '#991b1b');
    rrect(ctx, b[0] - w / 2, b[1] - h, w, h, w * 0.45); ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = '#9ca3af'; ctx.fillRect(b[0] - w * 0.2, b[1] - h - th * 0.14, w * 0.4, th * 0.16);
    ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = Math.max(1, th * 0.06);
    const top = v.PR(0.7 + k * 0.42, 0.06, wh * 0.93); ctx.beginPath(); ctx.moveTo(b[0], b[1] - h - th * 0.14); ctx.lineTo(top[0], top[1]); ctx.stroke(); ctx.lineWidth = 1;
  }
  onWall(ctx, v, 'A', 2.2, th * 2.1, (L) => {
    const w = L * 0.5, h = th * 0.55;
    rrect(ctx, 0, 0, w, h, 2); ctx.fillStyle = '#b91c1c'; ctx.fill();
    ctx.fillStyle = '#fee2e2'; ctx.font = '700 ' + (h * 0.26) + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('FM-200', w / 2, h * 0.32);
    ctx.fillStyle = Math.floor(t / 1100) % 2 ? '#22c55e' : '#14532d'; ctx.fillRect(w * 0.42, h * 0.6, w * 0.16, h * 0.18);
  });

  // Escada encostada na parede
  { const rx = RW - 3.6, z = th * 2.3, lw = Math.max(1.2, th * 0.06);
    const rail = (dx) => [v.PR(rx + dx, 0.55, 0), v.PR(rx + dx, 0.07, z)];
    const r1 = rail(0), r2 = rail(0.42);
    ctx.strokeStyle = '#c0c7d1'; ctx.lineWidth = lw;
    for (const r of [r1, r2]) { ctx.beginPath(); ctx.moveTo(r[0][0], r[0][1]); ctx.lineTo(r[1][0], r[1][1]); ctx.stroke(); }
    for (let k = 1; k < 7; k++) { const a = lerp(r1[0], r1[1], k / 7), b = lerp(r2[0], r2[1], k / 7); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    ctx.lineWidth = 1; }

  // Câmeras nos cantos
  for (const [rx, ry] of [[0.05, 0.05], [RW - 0.25, 0.05], [0.05, RH - 0.25]]) {
    const p = v.PR(rx, ry, wh * 0.88), s = Math.max(4, th * 0.28);
    ctx.fillStyle = '#d1d5db'; rrect(ctx, p[0] - s * 0.6, p[1] - s * 0.3, s * 1.2, s * 0.6, s * 0.2); ctx.fill();
    ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(p[0] + s * 0.45, p[1], s * 0.22, 0, Math.PI * 2); ctx.fill();
    if (Math.floor(t / 700) % 2 === 0) { ctx.fillStyle = '#ef4444'; ctx.fillRect(p[0] - s * 0.45, p[1] - s * 0.12, Math.max(1.5, s * 0.14), Math.max(1.5, s * 0.14)); }
  }
}

/** Faixas de segurança, tinta fria/quente e brilho do piso (depois dos tiles). */
function drawFloorDecor(ctx, v, state, t) {
  const { th, RW, RH } = v;
  drawDoorSpill(ctx, v);
  drawFloorStyle(ctx, v);
  ctx.save();
  ctx.lineWidth = Math.max(1.5, th * 0.09);
  const dash = Math.max(3, th * 0.22);
  for (const f of state.floor) {
    const cat = EQ[f.model].category;
    if (cat !== 'ups' && cat !== 'panel') continue;
    const e = 0.1, pts = [v.P(f.x - e, f.y - e), v.P(f.x + 1 + e, f.y - e), v.P(f.x + 1 + e, f.y + 1 + e), v.P(f.x - e, f.y + 1 + e)];
    for (const [col, off] of [['#facc15', 0], ['#111', dash]]) {
      ctx.setLineDash([dash, dash]); ctx.lineDashOffset = off; ctx.strokeStyle = col;
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); ctx.stroke();
    }
  }
  ctx.restore();
  // Brilho do piso encerado
  const fl = [v.PR(0, 0), v.PR(RW, 0), v.PR(RW, RH), v.PR(0, RH)];
  const g = ctx.createLinearGradient(fl[3][0], fl[3][1], fl[1][0], fl[1][1]);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.42, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(220,232,255,' + TH.sheen + ')');
  g.addColorStop(0.58, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  poly(ctx, fl, g);
}

/** Luz de teto com sensor de presença: acende onde tem gente, apaga sem energia. */
function drawCeilingLights(ctx, v, state, dt) {
  const { th } = v;
  const W = state.room.width, H = state.room.height;
  const people = [...techs.values()];
  const powered = pw.mode === 'utility' || pw.mode === 'generator';
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let y = 2; y < H; y += 4) {
    for (let x = 2; x < W; x += 5) {
      const k = x + ',' + y;
      const near = people.some((p) => Math.hypot(p.x - x, p.y - y) < 4.2);
      const target = !powered ? 0 : near ? 1 : 0.22;
      const cur = lampLvl.has(k) ? lampLvl.get(k) : target;
      const nx = cur + (target - cur) * Math.min(1, dt * (target > cur ? 5 : 1.2));
      lampLvl.set(k, nx);
      if (nx < 0.02) continue;
      const c = v.P(x, y);
      const rx = th * 4.4, ry = th * 2.2;
      ctx.save(); ctx.translate(c[0], c[1]); ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, 'rgba(190,210,255,' + (0.16 * nx) + ')'); g.addColorStop(1, 'rgba(190,210,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Calhas aramadas sobre os racks, com os cabos descendo em cada rack. */
function trayItems(state, v) {
  const racks = state.floor.filter((f) => EQ[f.model].category === 'rack');
  const rk = new Set(racks.map((f) => f.x + ',' + f.y));
  // A fileira inclui os ar-condicionados de fileira (in-row) encostados nos racks
  const inrow = state.floor.filter((f) => EQ[f.model].category === 'cooling' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => rk.has((f.x + dx) + ',' + (f.y + dy))));
  const row = racks.concat(inrow);
  const at = new Set(row.map((f) => f.x + ',' + f.y));
  return row.map((f) => {
    const alongX = at.has((f.x + 1) + ',' + f.y) || at.has((f.x - 1) + ',' + f.y) || !(at.has(f.x + ',' + (f.y + 1)) || at.has(f.x + ',' + (f.y - 1)));
    return { tray: { f, alongX, drop: rk.has(f.x + ',' + f.y) }, d: v.depth(f.x + 0.5, f.y + 0.5) + 0.002 };
  });
}
function drawTray(ctx, v, it) {
  const { f, alongX, drop } = it;
  const th = v.th, z = th * 3.55, rz = th * (drop ? rackH(f) : 2.9);
  const seg = (o) => (alongX ? [v.P(f.x, f.y + 0.5 + o, z), v.P(f.x + 1, f.y + 0.5 + o, z)] : [v.P(f.x + 0.5 + o, f.y, z), v.P(f.x + 0.5 + o, f.y + 1, z)]);
  const a = seg(-0.22), b = seg(0.22);
  poly(ctx, [a[0], a[1], b[1], b[0]], 'rgba(120,132,150,.18)');
  const far = th < 9; // longe: só o leito e os trilhos
  // trilhos e travessas (um traço só)
  ctx.strokeStyle = '#9aa5b4'; ctx.lineWidth = Math.max(1, th * 0.06);
  ctx.beginPath();
  for (const s of [a, b]) { ctx.moveTo(s[0][0], s[0][1]); ctx.lineTo(s[1][0], s[1][1]); }
  if (!far) for (const u of [0.25, 0.75]) { const p = lerp(a[0], a[1], u), q = lerp(b[0], b[1], u); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  ctx.stroke();
  if (far) { ctx.lineWidth = 1; return; }
  // cabos no leito, e a descida para o rack na mesma cor (um traço por cor)
  const cols = ['rgba(59,130,246,.9)', 'rgba(250,204,21,.85)', 'rgba(34,211,238,.85)'];
  ctx.lineWidth = Math.max(1, th * 0.07);
  cols.forEach((c, i) => {
    const s = seg(-0.1 + i * 0.1); ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1] - 1); ctx.lineTo(s[1][0], s[1][1] - 1);
    if (drop && i !== 1) { const o = i ? 0.06 : -0.06, top = v.P(f.x + 0.5 + o, f.y + 0.5, z), bot = v.P(f.x + 0.5 + o, f.y + 0.5, rz); ctx.moveTo(top[0], top[1]); ctx.lineTo(bot[0], bot[1]); }
    ctx.stroke();
  });
  ctx.lineWidth = 1;
}

/** Contenção de corredor frio: teto de vidro e portas nas pontas. */
function drawContainment(ctx, v, g) {
  const { x, y, ax, aisle } = g, z = v.th * 2.95;
  poly(ctx, [v.P(x, y, z), v.P(x + 1, y, z), v.P(x + 1, y + 1, z), v.P(x, y + 1, z)], 'rgba(150,200,255,.14)', 'rgba(190,220,255,.35)');
  const ends = ax === 'y' ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
  for (const [dx, dy] of ends) {
    if (aisle.has((x + dx) + ',' + (y + dy))) continue;
    const a = ax === 'y' ? [x, y + (dy > 0 ? 1 : 0)] : [x + (dx > 0 ? 1 : 0), y];
    const b = ax === 'y' ? [x + 1, a[1]] : [a[0], y + 1];
    const door = [v.P(a[0], a[1], 0), v.P(b[0], b[1], 0), v.P(b[0], b[1], z), v.P(a[0], a[1], z)];
    poly(ctx, door, 'rgba(150,200,255,.16)', 'rgba(200,225,255,.55)');
    const m0 = lerp(door[0], door[1], 0.5), m1 = lerp(door[3], door[2], 0.5);
    ctx.strokeStyle = 'rgba(200,225,255,.45)'; ctx.beginPath(); ctx.moveTo(m0[0], m0[1]); ctx.lineTo(m1[0], m1[1]); ctx.stroke();
    const hd = lerp(lerp(door[0], door[1], 0.42), lerp(door[3], door[2], 0.42), 0.5);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(hd[0] - 1, hd[1] - v.th * 0.2, 2, v.th * 0.4);
  }
}

/** Objetos soltos: caixas do estoque ao lado da porta e carrinho de manutenção. */
function propItems(state, v) {
  const out = [];
  propBlocked = new Set();
  const occ = new Set(state.floor.filter((f) => !isGen(f)).map((f) => f.x + ',' + f.y));
  for (const hl of hallsOf(state)) for (let y = 0; y < state.room.height; y++) occ.add((hl.x0 - 1) + ',' + y);
  const world = (rx, ry) => { const w = v.Rinv(rx + 0.5, ry + 0.5); return [Math.floor(w[0]), Math.floor(w[1])]; };
  const add = (kind, rx, ry, extra) => {
    if (rx < 0 || ry < 0 || rx >= v.RW || ry >= v.RH) return;
    const [x, y] = world(rx, ry);
    if (occ.has(x + ',' + y)) return;
    propBlocked.add(x + ',' + y);
    out.push({ prop: { kind, x, y, ...extra }, d: v.depth(x + 0.5, y + 0.5) });
  };
  const n = Math.min(8, state.inventory.length);
  const door = Math.floor(v.RH / 2);
  if (n) add('boxes', 0, door + 1, { n: Math.min(4, n) });
  if (n > 4) add('boxes', 0, door + 2, { n: n - 4 });
  add('cart', v.RW - 2, 0);
  return out;
}
function drawProp(ctx, v, p, t) {
  const th = v.th;
  if (p.kind === 'boxes') {
    const spots = [[0.08, 0.08, 0], [0.52, 0.1, 0], [0.12, 0.52, 0], [0.3, 0.3, 1]];
    for (let i = 0; i < p.n; i++) {
      const [ox, oy, lvl] = spots[i];
      const s = 0.4, x = p.x + ox, y = p.y + oy, z0 = lvl * th * 0.55, h = th * 0.55;
      const c = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
      const g = c.map((q) => v.P(q[0], q[1], z0)), tp = c.map((q) => v.P(q[0], q[1], z0 + h));
      poly(ctx, [g[3], g[2], tp[2], tp[3]], '#9a6b3c', 'rgba(0,0,0,.3)');
      poly(ctx, [g[2], g[1], tp[1], tp[2]], '#7d5530', 'rgba(0,0,0,.3)');
      poly(ctx, tp, '#b9834d', 'rgba(0,0,0,.3)');
      const m1 = lerp(tp[0], tp[1], 0.5), m2 = lerp(tp[3], tp[2], 0.5);
      ctx.strokeStyle = 'rgba(230,200,150,.8)'; ctx.lineWidth = Math.max(1, th * 0.05); ctx.beginPath(); ctx.moveTo(m1[0], m1[1]); ctx.lineTo(m2[0], m2[1]); ctx.stroke(); ctx.lineWidth = 1;
    }
    return;
  }
  // carrinho de manutenção com notebook aberto
  const B = box(ctx, v, p.x, p.y, 0.25, th * 0.95, { left: '#4b5563', right: '#374151', top: '#6b7280' });
  for (const u of [0.15, 0.85]) { const a = B.front(u, 0), b = B.side(u, 0); ctx.fillStyle = '#111'; ctx.fillRect(a[0] - 1.5, a[1] - 1, 3, 3); ctx.fillRect(b[0] - 1.5, b[1] - 1, 3, 3); }
  const lap = B.top;
  const base = [lerp(lap[0], lap[2], 0.2), lerp(lap[1], lap[3], 0.35), lerp(lap[2], lap[0], 0.2), lerp(lap[3], lap[1], 0.35)];
  poly(ctx, base, '#1f2937');
  const sc = [base[0], base[1], [base[1][0], base[1][1] - th * 0.4], [base[0][0], base[0][1] - th * 0.4]];
  poly(ctx, sc, '#0b1220', '#374151');
  poly(ctx, [lerp(sc[0], sc[3], 0.15), lerp(sc[1], sc[2], 0.15), lerp(sc[1], sc[2], 0.85), lerp(sc[0], sc[3], 0.85)], 'rgba(56,189,248,' + (0.45 + 0.15 * Math.sin(t / 500)) + ')');
}

/** Iluminação geral e queda de energia: piscadas, escuro, giroflex, LEDs brilhando no escuro. */
function drawPowerLight(ctx, v, state, t, dt) {
  const { cssW, cssH, RW, RH, th } = v;
  const mode = state.devices.length ? state.power.mode : 'utility';
  if (mode !== pw.mode) { pw.prev = pw.mode; pw.mode = mode; pw.since = t; }
  const el = t - pw.since;
  // Da concessionária direto para o gerador: encena a partida (alguns segundos no escuro, só com o no-break)
  const cranking = mode === 'generator' && pw.prev === 'utility' && el < GEN_CRANK;
  const vis = cranking ? 'ups' : mode;
  const target = LIGHT[vis] != null ? LIGHT[vis] : 1;
  let L = (pw.L += (target - pw.L) * Math.min(1, dt * (target < pw.L ? 6 : 1.5)));
  // piscadas quando a energia cai (ou volta)
  if (el < 1600 && pw.prev !== mode) { const r = (Math.floor(t / 70) * 2654435761) >>> 0; if (r % 5 < 2) L = r % 2 ? 1 : 0.05; }
  if (L < 0.985) {
    ctx.fillStyle = 'rgba(2,4,9,' + ((1 - L) * 0.82) + ')'; ctx.fillRect(0, 0, cssW, cssH);
    // LEDs continuam acesos no escuro
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [x, y, col, s] of frameLeds) {
      ctx.fillStyle = 'rgba(' + col + ',' + (0.35 * (1 - L)) + ')'; ctx.fillRect(x - s * 2.2, y - s * 2.2, s * 4.4, s * 4.4);
      ctx.fillStyle = 'rgba(' + col + ',.95)'; ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    if (exitGlow) {
      const g = ctx.createRadialGradient(exitGlow[0], exitGlow[1], 1, exitGlow[0], exitGlow[1], th * 1.6);
      g.addColorStop(0, 'rgba(34,197,94,.55)'); g.addColorStop(1, 'rgba(34,197,94,0)');
      ctx.fillStyle = g; ctx.fillRect(exitGlow[0] - th * 2, exitGlow[1] - th * 2, th * 4, th * 4);
    }
    ctx.restore();
  }
  // Giroflex vermelho enquanto não há energia da concessionária nem gerador
  if (vis === 'ups' || vis === 'blackout') {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [b, ph] of [[v.PR(0, RH * 0.5, th * 3.2), 0], [v.PR(RW * 0.5, 0, th * 3.4), 1.7]]) {
      const ang = t / 260 + ph, len = th * 14;
      const dx = Math.cos(ang), dy = Math.sin(ang) * 0.5;
      const g = ctx.createRadialGradient(b[0], b[1], 2, b[0], b[1], len);
      g.addColorStop(0, 'rgba(255,40,40,.5)'); g.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] + (dx - dy * 0.5) * len, b[1] + (dy + dx * 0.25) * len);
      ctx.lineTo(b[0] + (dx + dy * 0.5) * len, b[1] + (dy - dx * 0.25) * len); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff3b3b'; ctx.beginPath(); ctx.arc(b[0], b[1], Math.max(3, th * 0.2), Math.PI, 0); ctx.fill();
      const gg = ctx.createRadialGradient(b[0], b[1], 1, b[0], b[1], th * 1.4);
      gg.addColorStop(0, 'rgba(255,60,60,.6)'); gg.addColorStop(1, 'rgba(255,60,60,0)'); ctx.fillStyle = gg; ctx.fillRect(b[0] - th * 1.5, b[1] - th * 1.5, th * 3, th * 3);
    }
    ctx.restore();
  }
  // Faixa de aviso no topo
  const msg = mode === 'blackout' ? ['BLACKOUT', 'sem energia: tudo desligado', '#ef4444'] : cranking ? ['QUEDA DE ENERGIA', 'no-break segurando · gerador dando partida…', '#f59e0b'] : mode === 'ups' ? ['NO-BREAK', 'energia caiu: baterias segurando a carga', '#f59e0b'] : mode === 'generator' ? ['GERADOR', 'rodando a diesel', '#eab308'] : null;
  if (msg) {
    ctx.font = '700 13px Inter, system-ui'; const w1 = ctx.measureText(msg[0]).width;
    ctx.font = '500 13px Inter, system-ui'; const w2 = ctx.measureText(msg[1]).width;
    const W2 = w1 + w2 + 44, x = cssW / 2 - W2 / 2, y = 14;
    ctx.fillStyle = 'rgba(15,17,21,.9)'; rrect(ctx, x, y, W2, 30, 15); ctx.fill();
    ctx.strokeStyle = msg[2]; ctx.stroke();
    ctx.fillStyle = msg[2]; ctx.beginPath(); ctx.arc(x + 16, y + 15, Math.floor(t / 400) % 2 ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '700 13px Inter, system-ui'; ctx.fillText(msg[0], x + 28, y + 15.5);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '500 13px Inter, system-ui'; ctx.fillText(msg[1], x + 34 + w1, y + 15.5);
  }
}

/* ---------- Incêndio e FM-200 ----------
   Fogo novo encena a sequência: fumaça e chamas, alarme com contagem e a equipe
   saindo da sala, descarga do gás (névoa branca tomando a sala) e ventilação.
   Depois fica a marca de fuligem no equipamento até o reparo. */
const FIRE_SEEN = new Map();
const F_ALARM = 7000, F_DISCH = 4500, F_CLEAR = 14000;
let fireEvac = false;
let fireWas = { siren: false, gas: new Set() };

function fireList(state, t) {
  const out = [];
  for (const inc of state.incidents) {
    if (inc.kind !== 'fire') continue;
    // resolvido: só termina a sequência que já estava na tela (o jogo pode correr mais que a animação)
    // Fogo que começou com a sala fora da tela (escritório, outra aba...): a sequência toca quando você volta,
    // desde que seja recente (até 12 h de jogo).
    const recent = state.time.hour - inc.openedAt <= 12;
    if (inc.status === 'resolved' && !(FIRE_SEEN.has(inc.id) && t - FIRE_SEEN.get(inc.id) < F_ALARM + F_DISCH + F_CLEAR) && !(recent && !FIRE_SEEN.has(inc.id))) continue;
    if (!FIRE_SEEN.has(inc.id)) FIRE_SEEN.set(inc.id, recent ? t : -1e9);
    out.push({ inc, el: t - FIRE_SEEN.get(inc.id), done: inc.status === 'resolved' });
  }
  if (FIRE_SEEN.size > 40) for (const k of [...FIRE_SEEN.keys()].slice(0, 20)) FIRE_SEEN.delete(k);
  return out;
}

function statusPill(ctx, cssW, t, y, title, text, col) {
  ctx.font = '700 13px Inter, system-ui'; const w1 = ctx.measureText(title).width;
  ctx.font = '500 13px Inter, system-ui'; const w2 = ctx.measureText(text).width;
  const W2 = w1 + w2 + 44, x = cssW / 2 - W2 / 2;
  ctx.fillStyle = 'rgba(15,17,21,.92)'; rrect(ctx, x, y, W2, 30, 15); ctx.fill();
  ctx.strokeStyle = col; ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + 16, y + 15, Math.floor(t / 250) % 2 ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = '700 13px Inter, system-ui'; ctx.fillText(title, x + 28, y + 15.5);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 13px Inter, system-ui'; ctx.fillText(text, x + 34 + w1, y + 15.5);
}

function drawFire(ctx, v, state, t, tops, fires) {
  const { cssW, RW, RH, th } = v;
  let alarm = false, fog = 0, phase = null, count = 0;
  for (const { inc, el, done } of fires) {
    const ent = DCT.sim.infra.entityById(state, inc.targetId);
    const anchor = ent && (ent.rackId || ent.id);
    const B = anchor && tops[anchor];
    const burning = el < F_ALARM + F_DISCH;
    const flame = el < F_ALARM ? Math.min(1, el / 1200) : el < F_ALARM + F_DISCH ? 1 - (el - F_ALARM) / F_DISCH : 0;
    if (el < F_ALARM) { alarm = true; count = Math.max(count, Math.ceil((F_ALARM - el) / 1000)); phase = phase || 'alarm'; }
    else if (el < F_ALARM + F_DISCH) { fog = Math.max(fog, Math.min(1, (el - F_ALARM) / 1800)); phase = 'gas'; if (!fireWas.gas.has(inc.id)) { fireWas.gas.add(inc.id); gasWhoosh(); } }
    else if (el < F_ALARM + F_DISCH + F_CLEAR) { fog = Math.max(fog, 1 - (el - F_ALARM - F_DISCH) / F_CLEAR); if (phase !== 'gas') phase = 'clear'; }
    if (!B || (done && el >= F_ALARM + F_DISCH)) continue;
    const [cx, cy] = B.topC;
    // fuligem no topo do equipamento
    const sg = ctx.createRadialGradient(cx, cy, 1, cx, cy, th * 1.1);
    sg.addColorStop(0, 'rgba(10,8,6,.85)'); sg.addColorStop(1, 'rgba(10,8,6,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.ellipse(cx, cy, th * 1.1, th * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    // fumaça subindo (grossa durante o fogo, fiapos depois)
    const thick = burning ? 1 : 0.25, nP = burning ? 18 : 5;
    for (let k = 0; k < nP; k++) {
      const ph = ((t / (burning ? 2200 : 4200)) + k / nP) % 1;
      const sx = cx + Math.sin(k * 7.3 + ph * 3) * th * (0.3 + ph * 1.4), sy = cy - th * 0.3 - ph * th * 6.5;
      const r = th * (0.3 + ph * 1.6);
      ctx.fillStyle = 'rgba(' + (burning ? '58,56,60' : '90,90,96') + ',' + (0.7 * (1 - ph) * thick) + ')';
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    }
    if (flame > 0.01) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const gl = ctx.createRadialGradient(cx, cy, 1, cx, cy, th * 3.2);
      gl.addColorStop(0, 'rgba(255,140,40,' + 0.5 * flame + ')'); gl.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = gl; ctx.fillRect(cx - th * 3.2, cy - th * 3.2, th * 6.4, th * 6.4);
      ctx.restore();
      for (let k = 0; k < 6; k++) {
        const fx = cx + (k - 2.5) * th * 0.22, fl = Math.sin(t / 70 + k * 2.1) * 0.25 + Math.sin(t / 37 + k) * 0.15;
        const hgt = th * (0.9 + fl + (k % 2) * 0.35) * flame, wdt = th * 0.2;
        for (const [col, s] of [['rgba(239,68,68,.85)', 1], ['rgba(251,146,60,.9)', 0.75], ['rgba(253,224,71,.95)', 0.45]]) {
          ctx.fillStyle = col; ctx.beginPath();
          ctx.moveTo(fx - wdt * s, cy); ctx.quadraticCurveTo(fx - wdt * s * 1.2, cy - hgt * s * 0.5, fx + Math.sin(t / 90 + k) * wdt * 0.5, cy - hgt * s);
          ctx.quadraticCurveTo(fx + wdt * s * 1.2, cy - hgt * s * 0.5, fx + wdt * s, cy); ctx.closePath(); ctx.fill();
        }
      }
    }
  }
  fireSiren(alarm);
  // fumaça acumulando sob o teto enquanto o alarme toca
  const haze = fires.reduce((m, f) => Math.max(m, f.el < F_ALARM ? f.el / F_ALARM : f.el < F_ALARM + F_DISCH ? 1 - (f.el - F_ALARM) / F_DISCH : 0), 0);
  if (haze > 0.01) {
    const wh = th * 3.6;
    poly(ctx, [v.PR(0, RH, wh * 0.45), v.PR(RW, RH, wh * 0.45), v.PR(RW, 0, wh * 0.45), v.PR(RW, 0, wh), v.PR(0, 0, wh), v.PR(0, RH, wh)], 'rgba(70,68,72,' + 0.28 * haze + ')');
  }
  if (alarm) {
    // estrobos vermelhos e brancos
    const on = Math.floor(t / 180) % 4 === 0;
    ctx.fillStyle = on ? 'rgba(255,30,30,.12)' : 'rgba(255,30,30,.03)'; ctx.fillRect(0, 0, cssW, v.cssH);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const p of [v.PR(0, RH * 0.25, th * 2.9), v.PR(0, RH * 0.75, th * 2.9), v.PR(RW * 0.3, 0, th * 2.9), v.PR(RW * 0.7, 0, th * 2.9)]) {
      if (!on) continue;
      const g = ctx.createRadialGradient(p[0], p[1], 1, p[0], p[1], th * 2.4);
      g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.2, 'rgba(255,80,80,.5)'); g.addColorStop(1, 'rgba(255,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(p[0] - th * 2.4, p[1] - th * 2.4, th * 4.8, th * 4.8);
    }
    ctx.restore();
  }
  if (fog > 0.005) {
    // névoa do agente limpo: sai dos bicos no teto e toma a sala inteira
    const wh = th * 3.6;
    const hull = [v.PR(0, RH, 0), v.PR(RW, RH, 0), v.PR(RW, 0, 0), v.PR(RW, 0, wh), v.PR(0, 0, wh), v.PR(0, RH, wh)];
    poly(ctx, hull, 'rgba(226,232,240,' + 0.42 * fog + ')');
    for (let i = 0; i < RW; i += 5) for (let j = 0; j < RH; j += 5) {
      const p = v.PR(i + 2.5 + Math.sin(t / 1900 + i) * 0.6, j + 2.5 + Math.cos(t / 2300 + j) * 0.6, th * (1.2 + Math.sin(t / 1500 + i + j) * 0.5));
      const r = th * 4.2 * (0.6 + 0.4 * fog);
      const g = ctx.createRadialGradient(p[0], p[1], 1, p[0], p[1], r);
      g.addColorStop(0, 'rgba(241,245,249,' + 0.35 * fog + ')'); g.addColorStop(1, 'rgba(241,245,249,0)');
      ctx.fillStyle = g; ctx.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
    }
  }
  const y = state.devices.length && state.power.mode !== 'utility' ? 52 : 14;
  if (phase === 'alarm') statusPill(ctx, cssW, t, y, 'ALARME DE INCÊNDIO', 'evacuem a sala · descarga de FM-200 em ' + count + ' s', '#ef4444');
  else if (phase === 'gas') statusPill(ctx, cssW, t, y, 'FM-200 DISPARADO', 'agente limpo inundando a sala · fogo sendo extinto', '#f8fafc');
  else if (phase === 'clear') statusPill(ctx, cssW, t, y, 'FOGO EXTINTO', 'exaustão ligada · equipe aguarda a sala ventilar', '#22c55e');
  fireEvac = fires.some((f) => f.el < F_ALARM + F_DISCH + F_CLEAR * 0.6);
}

/* ---------- Pátio e caminhão de entrega ----------
   Uma rua com doca na frente da sala. Quando o estoque cresce (compra na loja),
   um caminhão chega, abre a porta de trás e dois carregadores levam as caixas
   para o palete da doca. Depois ele vai embora. */
const truck = { lastInv: -1, run: null };
const T_ARR = 3500, T_OPEN = 700, T_TRIP = 2600, T_CLOSE = 600, T_LEAVE = 3500, T_FADE = 2500;
const TRUCK_LEN = 4.6, TY0 = 1.4, TY1 = 3.0;
const dockX = (v) => Math.max(1, Math.round(v.RW * 0.3));

function drawYard(ctx, v) {
  const { RW, RH, th } = v, z = -th * 0.45, D = dockX(v);
  const Q = (x0, y0, x1, y1) => [v.PR(x0, RH + y0, z), v.PR(x1, RH + y0, z), v.PR(x1, RH + y1, z), v.PR(x0, RH + y1, z)];
  poly(ctx, Q(-14, 0, RW + 14, 0.55), '#4a5262');           // calçada
  poly(ctx, Q(-14, 0.55, RW + 14, 3.6), '#2b3039');          // asfalto
  poly(ctx, Q(-14, 0.53, RW + 14, 0.6), '#64748b');          // meio-fio
  ctx.strokeStyle = 'rgba(250,204,21,.55)'; ctx.lineWidth = Math.max(1, th * 0.06);
  for (const x of [D + 0.2, D + 6.4]) { const a = v.PR(x, RH + 0.6, z), b = v.PR(x, RH + 3.5, z); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(226,232,240,.35)'; ctx.setLineDash([th * 0.8, th * 0.8]);
  { const a = v.PR(-14, RH + 3.25, z), b = v.PR(RW + 14, RH + 3.25, z); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  ctx.setLineDash([]); ctx.lineWidth = 1;
  // letreiro da doca
  const s = v.PR(D + 3.3, RH + 0.75, z);
  ctx.fillStyle = 'rgba(250,204,21,.6)'; ctx.font = '700 ' + Math.max(7, th * 0.32) + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save(); ctx.translate(s[0], s[1]); const d = v.PR(D + 4.3, RH + 0.75, z); ctx.rotate(Math.atan2(d[1] - s[1], d[0] - s[0])); ctx.fillText('DOCA', 0, 0); ctx.restore();
}

function updateTruck(state, t) {
  const n = state.inventory.length;
  if (truck.lastInv >= 0 && n > truck.lastInv && !truck.run) {
    const last = state.inventory[n - 1], m = last && EQ[last.model];
    truck.run = { t0: t, n: Math.min(6, n - truck.lastInv), brand: m ? String(m.vendor || m.name.split(' ')[0]).toUpperCase() : 'ENTREGA' };
  }
  truck.lastInv = n;
}

const easeOut = (u) => 1 - (1 - u) * (1 - u), easeIn = (u) => u * u;

function drawDelivery(ctx, v, state, t) {
  updateTruck(state, t);
  const R = truck.run;
  if (!R) return;
  const { RW, RH, th } = v, z = -th * 0.45, D = dockX(v), PARK = D + 4.4;
  const rounds = Math.ceil(R.n / 2);
  const tOpen = T_ARR, tUnl = tOpen + T_OPEN, tClose = tUnl + rounds * T_TRIP + 300, tLeave = tClose + T_CLOSE, tEnd = tLeave + T_LEAVE, tGone = tEnd + T_FADE;
  const u = t - R.t0;
  if (u > tGone) { truck.run = null; return; }
  let x1 = PARK;
  if (u < T_ARR) x1 = PARK + (1 - easeOut(u / T_ARR)) * (RW + 18);
  else if (u > tLeave) x1 = PARK - easeIn(Math.min(1, (u - tLeave) / T_LEAVE)) * 22;
  const door = u < tOpen ? 0 : u < tUnl ? (u - tOpen) / T_OPEN : u < tClose ? 1 : u < tLeave ? 1 - (u - tClose) / T_CLOSE : 0;
  // caixas que já chegaram ao palete
  let dropped = 0;
  for (let i = 0; i < R.n; i++) if (u > tUnl + Math.floor(i / 2) * T_TRIP + (i % 2) * 300 + 1150) dropped++;
  const fade = u > tEnd ? 1 - (u - tEnd) / T_FADE : 1;
  const pallet = () => {
    if (u < tUnl) return;
    ctx.save(); ctx.globalAlpha = Math.max(0, fade);
    const px = D + 5.3, py = RH + 0.62;
    const P = (x, y, zz) => v.PR(x, y, z + zz);
    poly(ctx, [P(px, py, 0), P(px + 0.9, py, 0), P(px + 0.9, py + 0.6, 0), P(px, py + 0.6, 0)], '#6b4f2a');
    poly(ctx, [P(px, py + 0.6, 0), P(px + 0.9, py + 0.6, 0), P(px + 0.9, py + 0.6, th * 0.15), P(px, py + 0.6, th * 0.15)], '#8a6a3a');
    for (let i = 0; i < dropped; i++) {
      const ox = px + 0.05 + (i % 2) * 0.42, oy = py + 0.08, zz = th * 0.15 + Math.floor(i / 2) * th * 0.42, s = 0.4, h = th * 0.42;
      const g = [P(ox, oy + s, zz), P(ox + s, oy + s, zz), P(ox + s, oy, zz)], tp = [P(ox, oy, zz + h), P(ox + s, oy, zz + h), P(ox + s, oy + s, zz + h), P(ox, oy + s, zz + h)];
      poly(ctx, [g[0], g[1], tp[2], tp[3]], '#9a6b3c', 'rgba(0,0,0,.3)');
      poly(ctx, [g[1], g[2], tp[1], tp[2]], '#7d5530', 'rgba(0,0,0,.3)');
      poly(ctx, tp, '#b9834d', 'rgba(0,0,0,.3)');
    }
    ctx.restore();
  };
  const porters = () => {
    if (u < tUnl || u > tLeave) return;
    const rear = [PARK + 0.45, RH + 2.1], drop = [D + 5.75, RH + 1.35];
    for (let k = 0; k < 2; k++) {
      const uu = u - tUnl - k * 300, myRounds = Math.ceil((R.n - k) / 2);
      let pos = rear, carry = null, walking = false, dir = [0, 1];
      if (uu > 0) {
        const r = Math.floor(uu / T_TRIP), w = uu % T_TRIP;
        if (r < myRounds) {
          if (w < 1150) { const a = w / 1150; pos = [rear[0] + (drop[0] - rear[0]) * a, rear[1] + (drop[1] - rear[1]) * a]; carry = 'box'; walking = true; dir = [drop[0] - rear[0], drop[1] - rear[1]]; }
          else if (w < 1350) { pos = drop; dir = [drop[0] - rear[0], drop[1] - rear[1]]; }
          else if (w < 2500) { const a = (w - 1350) / 1150; pos = [drop[0] + (rear[0] - drop[0]) * a, drop[1] + (rear[1] - drop[1]) * a]; walking = true; dir = [rear[0] - drop[0], rear[1] - drop[1]]; }
          else { pos = rear; carry = r + 1 < myRounds ? 'box' : null; }
        }
      }
      const foot = v.PR(pos[0] + k * 0.25, pos[1] + k * 0.3, z), ahead = v.PR(pos[0] + k * 0.25 + dir[0] * 0.2, pos[1] + k * 0.3 + dir[1] * 0.2, z);
      drawPerson(ctx, { x: foot[0], y: foot[1], H: Math.max(14, th * 2.3), dir: [ahead[0] - foot[0], ahead[1] - foot[1]], look: lookFor('porter' + k, 'delivery'), pose: walking ? 'walk' : 'stand', phase: t / 160 + k, t, carry });
    }
  };
  pallet();
  porters();
  drawTruck(ctx, v, x1, z, door, R.brand, t, u < T_ARR || u > tLeave);
}

function drawTruck(ctx, v, x1, z, door, brand, t, moving) {
  const { RH, th } = v;
  const y0 = RH + TY0, y1 = RH + TY1, x0 = x1 - TRUCK_LEN, xc = x0 + 1.35;
  const P = (x, y, zz) => v.PR(x, y, z + zz);
  const wz = th * 0.28, hC = th * 2.6, hK = th * 1.85;
  const bounce = moving ? Math.sin(t / 60) * th * 0.03 : 0;
  // sombra
  poly(ctx, [P(x0 - 0.1, y0 + 0.1, 0), P(x1 + 0.15, y0 + 0.1, 0), P(x1 + 0.15, y1 + 0.2, 0), P(x0 - 0.1, y1 + 0.2, 0)], 'rgba(0,0,0,.35)');
  const Z = (h) => wz + h + bounce;
  // chassi
  poly(ctx, [P(x0 + 0.1, y1 - 0.15, wz * 0.6), P(x1, y1 - 0.15, wz * 0.6), P(x1, y1 - 0.15, Z(0)), P(x0 + 0.1, y1 - 0.15, Z(0))], '#1f2937');
  // baú
  poly(ctx, [P(xc, y1, Z(0)), P(x1, y1, Z(0)), P(x1, y1, Z(hC)), P(xc, y1, Z(hC))], '#f1f5f9', 'rgba(0,0,0,.25)');
  poly(ctx, [P(x1, y1, Z(0)), P(x1, y0, Z(0)), P(x1, y0, Z(hC)), P(x1, y1, Z(hC))], '#cbd5e1', 'rgba(0,0,0,.25)');
  poly(ctx, [P(xc, y0, Z(hC)), P(x1, y0, Z(hC)), P(x1, y1, Z(hC)), P(xc, y1, Z(hC))], '#e2e8f0', 'rgba(0,0,0,.2)');
  // porta de enrolar traseira: aberta mostra o interior com caixas
  if (door > 0.01) {
    const top = Z(hC * 0.95), bot = Z(hC * 0.95 - hC * 0.9 * door);
    const hole = [P(x1, y1 - 0.1, bot), P(x1, y0 + 0.1, bot), P(x1, y0 + 0.1, top), P(x1, y1 - 0.1, top)];
    poly(ctx, hole, '#111827');
    // caixas empilhadas no fundo do baú, recortadas pela abertura da porta
    ctx.save(); ctx.beginPath(); ctx.moveTo(hole[0][0], hole[0][1]); for (const q of hole.slice(1)) ctx.lineTo(q[0], q[1]); ctx.closePath(); ctx.clip();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const ya = y0 + 0.18 + i * 0.36, yb = ya + 0.3, z0 = Z(0.05 + j * th * 0.42), z1 = z0 + th * 0.38;
      poly(ctx, [P(x1, yb, z0), P(x1, ya, z0), P(x1, ya, z1), P(x1, yb, z1)], (i + j) % 2 ? '#9a6b3c' : '#b07d48', 'rgba(0,0,0,.35)');
    }
    ctx.restore();
  }
  for (let k = 0; k < 5; k++) { const a = P(x1, y1 - 0.08, Z(hC * (0.95 - 0.9 * door) - k * th * 0.1)), b = P(x1, y0 + 0.08, Z(hC * (0.95 - 0.9 * door) - k * th * 0.1)); if (k === 0 || door < 0.95) { ctx.strokeStyle = 'rgba(100,116,139,.5)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); } }
  // marca no baú
  { const p = P(xc + 0.2, y1, Z(hC * 0.72)), q = P(xc + 1.2, y1, Z(hC * 0.72)), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    ctx.save(); ctx.transform((q[0] - p[0]) / L, (q[1] - p[1]) / L, 0, 1, p[0], p[1]);
    ctx.fillStyle = '#1d4ed8'; ctx.font = '800 ' + Math.max(7, th * 0.62) + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(brand, 0, 0);
    ctx.fillStyle = '#475569'; ctx.font = '600 ' + Math.max(5, th * 0.24) + 'px Inter'; ctx.fillText('ENTREGA EXPRESSA · CARGA FRÁGIL', 0, th * 0.55);
    ctx.restore(); }
  // cabine
  poly(ctx, [P(x0, y1, Z(0)), P(xc, y1, Z(0)), P(xc, y1, Z(hK)), P(x0 + 0.35, y1, Z(hK)), P(x0, y1, Z(hK * 0.55))], '#1e40af', 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0 + 0.38, y1, Z(hK * 0.62)), P(xc - 0.12, y1, Z(hK * 0.62)), P(xc - 0.12, y1, Z(hK * 0.94)), P(x0 + 0.45, y1, Z(hK * 0.94))], '#93c5fd', 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0 + 0.35, y0, Z(hK)), P(xc, y0, Z(hK)), P(xc, y1, Z(hK)), P(x0 + 0.35, y1, Z(hK))], '#2563eb');
  poly(ctx, [P(x0, y1, Z(hK * 0.55)), P(x0 + 0.35, y1, Z(hK)), P(x0 + 0.35, y0, Z(hK)), P(x0, y0, Z(hK * 0.55))], '#3b82f6');
  // farol e lanterna
  { const f = P(x0 + 0.02, y1 - 0.2, Z(hK * 0.3)); ctx.fillStyle = '#fde68a'; ctx.fillRect(f[0] - 2, f[1] - 2, 4, 3); }
  { const r = P(x1, y1 - 0.12, Z(th * 0.3)); ctx.fillStyle = '#ef4444'; ctx.fillRect(r[0] - 2, r[1] - 2, 3, 4); }
  // rodas
  for (const wx of [x0 + 0.7, x1 - 1.25, x1 - 0.6]) {
    const c = P(wx, y1, wz); const r = th * 0.3;
    ctx.fillStyle = '#0b0d11'; ctx.beginPath(); ctx.ellipse(c[0], c[1], r * 0.95, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9ca3af'; ctx.beginPath(); ctx.ellipse(c[0], c[1], r * 0.38, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
  }
}

/* ---------- Pátio externo de geradores ----------
   Os grupos geradores ficam fora da sala, num pátio de concreto cercado ao lado
   do prédio, com o tanque de diesel, a subestação da concessionária e o QTA.
   O gerador continua sendo um equipamento do jogo; só o lugar dele mudou. */
const isGen = (f) => EQ[f.model] && EQ[f.model].category === 'generator';
const fuel = { lvl: 0.92, lastT: 0 };

function yardLayout(state, v, extra) {
  const n = state.floor.filter(isGen).length + (extra ? 1 : 0);
  const cols = n > 4 ? 3 : 2, rows = Math.max(1, Math.ceil(n / cols));
  const X0 = v.RW + 0.6, X1 = X0 + 1.3 + cols * 2.3;
  const Y0 = 0.3, Y1 = Math.min(v.RH - 0.3, Math.max(Y0 + 8.4, Y0 + 1 + rows * 2.2 + 4.4));
  const slot = (i) => [Math.floor(X0 + 1 + (i % cols) * 2.3), Math.floor(Y0 + 0.9 + Math.floor(i / cols) * 2.2)];
  const tankY = Y0 + 0.9 + rows * 2.2 + 0.5;
  return { X0, X1, Y0, Y1, cols, rows, slot, tankY };
}
/** Tile do mundo correspondente a um tile da sala girada (fora da sala também). */
const worldTile = (v, rx, ry) => { const w = v.Rinv(rx + 0.5, ry + 0.5); return [Math.floor(w[0]), Math.floor(w[1])]; };

function fence(ctx, v, a, b, h) {
  const p0 = v.PR(a[0], a[1], 0), p1 = v.PR(b[0], b[1], 0), q1 = v.PR(b[0], b[1], h), q0 = v.PR(a[0], a[1], h);
  poly(ctx, [p0, p1, q1, q0], 'rgba(148,163,184,.10)');
  ctx.strokeStyle = 'rgba(148,163,184,.22)'; ctx.lineWidth = 1;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(len * 5));
  for (let k = 0; k <= n; k++) {
    const s = k / n, lo = lerp(p0, p1, s), hi = lerp(q0, q1, s);
    const lo2 = lerp(p0, p1, Math.min(1, s + 1 / n)), hi2 = lerp(q0, q1, Math.min(1, s + 1 / n));
    ctx.beginPath(); ctx.moveTo(lo[0], lo[1]); ctx.lineTo(hi2[0], hi2[1]); ctx.moveTo(hi[0], hi[1]); ctx.lineTo(lo2[0], lo2[1]); ctx.stroke();
  }
  ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = Math.max(1.2, v.th * 0.05);
  ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.stroke();
  for (let k = 0; k <= Math.ceil(len); k++) { const s = Math.min(1, k / len), lo = lerp(p0, p1, s), hi = lerp(q0, q1, s); ctx.beginPath(); ctx.moveTo(lo[0], lo[1]); ctx.lineTo(hi[0], hi[1] - v.th * 0.08); ctx.stroke(); }
  ctx.lineWidth = 1;
}

/** Piso do pátio e cerca do fundo (antes dos objetos). */
function drawYardPad(ctx, v, Y) {
  const { th } = v, s = th * 0.45, fh = th * 1.35;
  const P = (x, y, z = 0) => v.PR(x, y, z);
  poly(ctx, [P(Y.X0, Y.Y1), P(Y.X1, Y.Y1), P(Y.X1, Y.Y1, -s), P(Y.X0, Y.Y1, -s)], '#3a3f47');
  poly(ctx, [P(Y.X1, Y.Y1), P(Y.X1, Y.Y0), P(Y.X1, Y.Y0, -s), P(Y.X1, Y.Y1, -s)], '#2d3139');
  poly(ctx, [P(Y.X0, Y.Y0), P(Y.X1, Y.Y0), P(Y.X1, Y.Y1), P(Y.X0, Y.Y1)], '#5d636c', 'rgba(255,255,255,.08)');
  ctx.strokeStyle = 'rgba(20,24,30,.35)';
  for (let x = Math.ceil(Y.X0); x < Y.X1; x += 2) { const a = P(x, Y.Y0), b = P(x, Y.Y1); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  for (let y = Math.ceil(Y.Y0); y < Y.Y1; y += 2) { const a = P(Y.X0, y), b = P(Y.X1, y); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  // canaleta de cabos até a parede da sala
  poly(ctx, [P(v.RW, Y.Y0 + 0.45), P(Y.X1 - 0.4, Y.Y0 + 0.45), P(Y.X1 - 0.4, Y.Y0 + 0.75), P(v.RW, Y.Y0 + 0.75)], '#2a2e35', 'rgba(250,204,21,.35)');
  fence(ctx, v, [Y.X0, Y.Y0], [Y.X1, Y.Y0], fh);
}

/** Objetos do pátio, entram no algoritmo do pintor junto com a sala. */
function yardItems(state, v, opts, t, night) {
  const ghostGen = opts.buildModel && EQ[opts.buildModel] && EQ[opts.buildModel].category === 'generator';
  const Y = yardLayout(state, v, ghostGen);
  const out = [];
  const gens = state.floor.filter(isGen);
  gens.forEach((g, i) => {
    const [rx, ry] = Y.slot(i), [x, y] = worldTile(v, rx, ry);
    out.push({ f: { ...g, x, y }, d: rx + ry + 1 });
  });
  if (ghostGen) {
    const [rx, ry] = Y.slot(gens.length), [x, y] = worldTile(v, rx, ry);
    out.push({ ghost: true, okPlace: true, f: { id: '__ghost', model: opts.buildModel, x, y, status: 'ok', name: '' }, d: rx + ry + 1 });
  }
  // tanque de diesel (nível cai enquanto o gerador roda e o caminhão-tanque repõe depois)
  const dt = fuel.lastT ? Math.min(0.1, (t - fuel.lastT) / 1000) : 0; fuel.lastT = t;
  const genOn = state.power.mode === 'generator';
  fuel.lvl = Math.max(0.12, Math.min(0.95, fuel.lvl + (genOn ? -0.012 : 0.004) * dt));
  out.push({ yardFn: () => drawTank(ctx0, v, Y.X0 + 0.9, Y.tankY, fuel.lvl, genOn, t), d: Y.X0 + 2.4 + Y.tankY + 0.5 });
  const tx = Y.X1 - 1.9, ty = Y.Y1 - 2.1;
  out.push({ yardFn: () => drawTransformer(ctx0, v, state, tx, ty, t), d: tx + ty + 1.4 });
  out.push({ yardFn: () => drawAts(ctx0, v, state, tx - 1.1, ty + 0.4, t), d: tx - 1.1 + ty + 0.8 });
  // poste de luz
  const lx = Y.X1 - 0.35, ly = Y.Y0 + 0.35;
  out.push({ yardFn: () => drawPole(ctx0, v, lx, ly, night), d: lx + ly });
  // cerca da frente e da lateral, em pedaços para a ordem de desenho
  const fh = v.th * 1.35;
  for (let x = Y.X0; x < Y.X1 - 0.01; x += 1) {
    const x2 = Math.min(Y.X1, x + 1);
    if (x < Y.X0 + 1.6 && x2 > Y.X0 + 0.4) continue; // portão
    out.push({ yardFn: () => fence(ctx0, v, [x, Y.Y1], [x2, Y.Y1], fh), d: x + 0.5 + Y.Y1 + 0.2 });
  }
  for (let y = Y.Y0; y < Y.Y1 - 0.01; y += 1) { const y2 = Math.min(Y.Y1, y + 1); out.push({ yardFn: () => fence(ctx0, v, [Y.X1, y], [Y.X1, y2], fh), d: Y.X1 + y + 0.7 }); }
  out.push({ yardFn: () => yardSign(ctx0, v, Y), d: Y.X0 + 3 + Y.Y1 + 0.3 });
  return { items: out, Y };
}
let ctx0 = null; // contexto do quadro atual (os desenhos do pátio rodam dentro do pintor)

function drawTank(ctx, v, x0, y0, lvl, genOn, t) {
  const th = v.th, L = 3.0, D = 1.0, h = th * 1.15, base = th * 0.25;
  const P = (x, y, z) => v.PR(x, y, z);
  for (const sx of [x0 + 0.4, x0 + L - 0.4]) poly(ctx, [P(sx - 0.15, y0 + D, 0), P(sx + 0.15, y0 + D, 0), P(sx + 0.15, y0 + D, base + 2), P(sx - 0.15, y0 + D, base + 2)], '#475569');
  const fr = [P(x0, y0 + D, base), P(x0 + L, y0 + D, base), P(x0 + L, y0 + D, base + h), P(x0, y0 + D, base + h)];
  const g = ctx.createLinearGradient(0, fr[2][1], 0, fr[1][1]); g.addColorStop(0, '#e5e7eb'); g.addColorStop(0.5, '#cbd5e1'); g.addColorStop(1, '#94a3b8');
  poly(ctx, fr, g, 'rgba(0,0,0,.25)');
  poly(ctx, [P(x0 + L, y0 + D, base), P(x0 + L, y0, base), P(x0 + L, y0, base + h), P(x0 + L, y0 + D, base + h)], '#a3adba', 'rgba(0,0,0,.25)');
  poly(ctx, [P(x0, y0, base + h), P(x0 + L, y0, base + h), P(x0 + L, y0 + D, base + h), P(x0, y0 + D, base + h)], '#f1f5f9', 'rgba(0,0,0,.2)');
  // bocal e respiro
  const m = P(x0 + 0.6, y0 + 0.5, base + h); ctx.fillStyle = '#334155'; ctx.fillRect(m[0] - 2.5, m[1] - th * 0.25, 5, th * 0.25);
  // texto e régua de nível
  const a = P(x0 + 0.25, y0 + D, base + h * 0.75), b = P(x0 + 1.25, y0 + D, base + h * 0.75), Lp = Math.hypot(b[0] - a[0], b[1] - a[1]);
  ctx.save(); ctx.transform((b[0] - a[0]) / Lp, (b[1] - a[1]) / Lp, 0, 1, a[0], a[1]);
  ctx.fillStyle = '#b91c1c'; ctx.font = '800 ' + Math.max(6, th * 0.34) + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('DIESEL', 0, 0);
  ctx.fillStyle = '#475569'; ctx.font = '600 ' + Math.max(4, th * 0.17) + 'px Inter'; ctx.fillText('INFLAMÁVEL', 0, th * 0.3);
  const gw = Lp * 0.8, gx = Lp * 1.9;
  ctx.fillStyle = '#1f2937'; ctx.fillRect(gx, -th * 0.2, gw, th * 0.22);
  ctx.fillStyle = lvl > 0.3 ? '#22c55e' : '#ef4444'; ctx.fillRect(gx + 1, -th * 0.2 + 1, (gw - 2) * lvl, th * 0.22 - 2);
  ctx.fillStyle = '#334155'; ctx.font = '700 ' + Math.max(4, th * 0.17) + 'px Inter'; ctx.fillText(Math.round(lvl * 100) + '%', gx, th * 0.25);
  ctx.restore();
  if (genOn) { // tubulação "pulsando" quando o diesel está correndo
    const p = P(x0 + L, y0 + 0.5, base + h * 0.5), q = P(x0 + L + 0.6, y0 - 0.4, th * 0.4);
    ctx.strokeStyle = Math.floor(t / 300) % 2 ? '#f59e0b' : '#92400e'; ctx.lineWidth = Math.max(1.5, th * 0.07);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.lineWidth = 1;
  }
}

function drawTransformer(ctx, v, state, x0, y0, t) {
  const th = v.th, W = 1.4, D = 1.2, h = th * 1.5;
  const P = (x, y, z) => v.PR(x, y, z);
  poly(ctx, [P(x0 - 0.1, y0 + D + 0.1, 0), P(x0 + W + 0.1, y0 + D + 0.1, 0), P(x0 + W + 0.1, y0 - 0.1, 0), P(x0 - 0.1, y0 - 0.1, 0)], 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0, y0 + D, 0), P(x0 + W, y0 + D, 0), P(x0 + W, y0 + D, h), P(x0, y0 + D, h)], '#3f6b4a', 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0 + W, y0 + D, 0), P(x0 + W, y0, 0), P(x0 + W, y0, h), P(x0 + W, y0 + D, h)], '#2f523a', 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0, y0, h), P(x0 + W, y0, h), P(x0 + W, y0 + D, h), P(x0, y0 + D, h)], '#4f7f5b');
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  for (let k = 1; k < 8; k++) { const a = P(x0 + W, y0 + D * k / 8, h * 0.1), b = P(x0 + W, y0 + D * k / 8, h * 0.9); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  for (let k = 0; k < 3; k++) { const b = P(x0 + 0.3 + k * 0.4, y0 + D * 0.5, h); ctx.fillStyle = '#e2e8f0'; ctx.fillRect(b[0] - 1.5, b[1] - th * 0.45, 3, th * 0.45); ctx.fillStyle = '#94a3b8'; ctx.fillRect(b[0] - 2.5, b[1] - th * 0.47, 5, 2); }
  // placa de perigo
  const s = P(x0 + 0.7, y0 + D, h * 0.62), r = th * 0.24;
  ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.moveTo(s[0], s[1] - r); ctx.lineTo(s[0] + r, s[1] + r * 0.7); ctx.lineTo(s[0] - r, s[1] + r * 0.7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#111'; ctx.font = '800 ' + Math.max(5, r) + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('⚡', s[0], s[1] + r * 0.15);
  const up = state.power.utilityUp !== false;
  const l = P(x0 + 0.15, y0 + D, h * 0.85);
  ctx.save(); ctx.shadowColor = up ? '#22c55e' : '#ef4444'; ctx.shadowBlur = 8;
  ctx.fillStyle = up ? '#22c55e' : Math.floor(t / 300) % 2 ? '#ef4444' : '#7f1d1d'; ctx.fillRect(l[0] - 2, l[1] - 2, 4, 4); ctx.restore();
  const lb = P(x0 + 0.05, y0 + D, h * 0.3), lb2 = P(x0 + 1.05, y0 + D, h * 0.3), Lp = Math.hypot(lb2[0] - lb[0], lb2[1] - lb[1]);
  ctx.save(); ctx.transform((lb2[0] - lb[0]) / Lp, (lb2[1] - lb[1]) / Lp, 0, 1, lb[0], lb[1]);
  ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = '700 ' + Math.max(4, th * 0.16) + 'px Inter'; ctx.textAlign = 'left'; ctx.fillText('SUBESTAÇÃO 13,8 kV', 0, 0);
  ctx.restore();
}

function drawAts(ctx, v, state, x0, y0, t) {
  const th = v.th, W = 0.7, D = 0.5, h = th * 1.6;
  const P = (x, y, z) => v.PR(x, y, z);
  poly(ctx, [P(x0, y0 + D, 0), P(x0 + W, y0 + D, 0), P(x0 + W, y0 + D, h), P(x0, y0 + D, h)], '#9ca3af', 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0 + W, y0 + D, 0), P(x0 + W, y0, 0), P(x0 + W, y0, h), P(x0 + W, y0 + D, h)], '#6b7280', 'rgba(0,0,0,.3)');
  poly(ctx, [P(x0, y0, h), P(x0 + W, y0, h), P(x0 + W, y0 + D, h), P(x0, y0 + D, h)], '#d1d5db');
  const m = state.power.mode, gen = m === 'generator';
  for (const [k, on, col] of [[0, !gen && m !== 'blackout', '#22c55e'], [1, gen, '#f59e0b']]) {
    const p = P(x0 + 0.2 + k * 0.3, y0 + D, h * 0.78);
    ctx.fillStyle = on ? col : '#1f2937'; ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(1.5, th * 0.07), 0, Math.PI * 2); ctx.fill();
  }
  const lb = P(x0 + 0.08, y0 + D, h * 0.5);
  ctx.fillStyle = '#111827'; ctx.font = '800 ' + Math.max(4, th * 0.2) + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('QTA', lb[0], lb[1]);
}

function drawPole(ctx, v, x, y, night) {
  const th = v.th, b = v.PR(x, y, 0), top = v.PR(x, y, th * 4.2);
  ctx.strokeStyle = '#475569'; ctx.lineWidth = Math.max(1.5, th * 0.08); ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(top[0], top[1]); ctx.lineTo(top[0] - th * 0.6, top[1] + th * 0.2); ctx.stroke(); ctx.lineWidth = 1;
  const l = [top[0] - th * 0.6, top[1] + th * 0.25];
  ctx.fillStyle = night ? '#fef3c7' : '#64748b'; ctx.fillRect(l[0] - th * 0.18, l[1] - 2, th * 0.36, 4);
  if (night) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(l[0], l[1] + th * 2.5, 2, l[0], l[1] + th * 2.5, th * 4.5);
    g.addColorStop(0, 'rgba(254,240,190,.22)'); g.addColorStop(1, 'rgba(254,240,190,0)');
    ctx.fillStyle = g; ctx.fillRect(l[0] - th * 5, l[1] - th * 2, th * 10, th * 10);
    ctx.restore();
  }
}

function yardSign(ctx, v, Y) {
  const th = v.th, a = v.PR(Y.X0 + 2.0, Y.Y1, th * 1.15), b = v.PR(Y.X0 + 3.0, Y.Y1, th * 1.15), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  ctx.save(); ctx.transform((b[0] - a[0]) / L, (b[1] - a[1]) / L, 0, 1, a[0], a[1]);
  const w = L * 2.6, h = th * 0.42;
  rrect(ctx, 0, 0, w, h, 2); ctx.fillStyle = '#1e293b'; ctx.fill(); ctx.strokeStyle = '#facc15'; ctx.stroke();
  ctx.fillStyle = '#f8fafc'; ctx.font = '700 ' + h * 0.42 + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('PÁTIO DE GERADORES', w / 2, h * 0.36);
  ctx.fillStyle = '#facc15'; ctx.font = '600 ' + h * 0.26 + 'px Inter'; ctx.fillText('ACESSO RESTRITO · ALTA TENSÃO', w / 2, h * 0.76);
  ctx.restore();
}

/* ---------- Estilo da sala e cara de cada nível ----------
   O jogador escolhe o estilo (piso, paredes e acabamento). O nível acrescenta
   o que muda numa instalação de verdade: a salinha do nível 1 não tem piso
   elevado e tem janela; a colocation tem faixas de circulação; o hyperscale
   tem faixa de luz na cor da empresa. */
const STYLES = {
  classic: { name: 'Padrão', floor: ['#434c59', '#3f4855'], perf: ['#4a5462', '#46505e'], grout: 'rgba(22,27,34,.85)', dots: 'rgba(125,211,252,.28)', wallA: ['#3a4554', '#2a323e'], wallB: ['#323c4a', '#232a35'], slab: ['#2b3441', '#202731'], trim: 'rgba(148,163,184,.45)', wallText: '#e8ebef', sheen: 0.05 },
  hospital: { name: 'Branco hospitalar', floor: ['#dfe4ea', '#d7dce3'], perf: ['#cdd6e0', '#c7d0db'], grout: 'rgba(120,132,148,.45)', dots: 'rgba(71,85,105,.4)', wallA: ['#f1f4f7', '#d3d9e0'], wallB: ['#e6eaee', '#c6cdd6'], slab: ['#a3acb7', '#8a939e'], trim: 'rgba(100,116,139,.6)', wallText: '#1e293b', sheen: 0.12 },
  led: { name: 'Escuro com LED', floor: ['#1b1f27', '#181c23'], perf: ['#1f2530', '#1c212b'], grout: 'rgba(56,189,248,.2)', dots: 'rgba(56,189,248,.55)', wallA: ['#151922', '#0c0f15'], wallB: ['#11151d', '#0a0d12'], slab: ['#151922', '#0f1219'], trim: 'rgba(56,189,248,.45)', wallText: '#e2e8f0', sheen: 0.03, led: '#38bdf8' },
  industrial: { name: 'Industrial', floor: ['#6b6f75', '#686c72'], perf: ['#60646a', '#5d6167'], grout: 'rgba(30,30,32,.22)', dots: 'rgba(15,15,15,.35)', wallA: ['#5e6269', '#464a50'], wallB: ['#55595f', '#3d4146'], slab: ['#3b3e43', '#2e3135'], trim: 'rgba(250,204,21,.55)', wallText: '#f8fafc', sheen: 0.08, blocks: true },
};
export const ROOM_STYLES = Object.entries(STYLES).map(([id, s]) => ({ id, name: s.name, swatch: [s.floor[0], s.wallA[0], s.led || s.trim] }));
const SIGN_BY_LEVEL = { 1: 'SALA DE SERVIDORES', 2: 'DATA CENTER', 3: 'COLOCATION · DATA HALL 1', 4: 'DATA HALL A' };
let TH = { ...STYLES.classic, lvl: 2, raised: true };

function roomTheme(state) {
  const st = STYLES[DCT.sim.company.roomStyleOf(state)] || STYLES.classic;
  const S = DCT.sim.sites, hq = !S || S.isHq(state);
  const lvl = Math.max(1, Math.min(4, (S && S.tier ? S.tier(state) : state.level) || 1));
  const sign = hq ? SIGN_BY_LEVEL[lvl] : 'DATA CENTER ' + S.name(state).toUpperCase();
  return { ...st, lvl, raised: lvl >= 2, walkway: lvl >= 3, band: lvl >= 4 ? DCT.sim.company.color(state) : null, window: lvl === 1, sign };
}

/** Acabamento das paredes conforme o estilo e o nível (antes da decoração). */
function drawWallStyle(ctx, v, state, t) {
  const { RW, RH, th } = v, wh = th * 3.6;
  const A = (x, z) => v.PR(x, 0, z), B = (y, z) => v.PR(0, y, z);
  if (TH.blocks) { // blocos de concreto aparentes e vigas de aço
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1;
    for (let z = th * 0.4, row = 0; z < wh; z += th * 0.4, row++) {
      let a = A(0, z), b = A(RW, z); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      a = B(RH, z); b = B(0, z); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      for (let x = (row % 2) * 0.5; x < RW; x += 1) { const p = A(x, z), q = A(x, z - th * 0.4); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      for (let y = (row % 2) * 0.5; y < RH; y += 1) { const p = B(y, z), q = B(y, z - th * 0.4); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
    }
    for (let x = 4; x < RW - 1; x += 6) poly(ctx, [A(x, 0), A(x + 0.3, 0), A(x + 0.3, wh), A(x, wh)], '#33373d', 'rgba(0,0,0,.3)');
    for (let y = 4; y < RH - 1; y += 6) poly(ctx, [B(y + 0.3, 0), B(y, 0), B(y, wh), B(y + 0.3, wh)], '#2c3035', 'rgba(0,0,0,.3)');
  }
  if (TH.window) { // salinha em prédio comercial: janela com persiana
    const hr = ((state.time.hour % 24) + 24) % 24, day = hr >= 7 && hr < 17, dusk = (hr >= 17 && hr < 19) || (hr >= 5 && hr < 7);
    onWall(ctx, v, 'B', Math.max(2, RH * 0.72), wh * 0.78, (L) => {
      const w = L * 2, h = wh * 0.42;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, day ? '#7db7f5' : dusk ? '#f08a5d' : '#0b1430'); g.addColorStop(1, day ? '#d6ebff' : dusk ? '#ffd29d' : '#1d2a4d');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(226,232,240,.78)';
      for (let k = 0; k < 9; k++) ctx.fillRect(0, k * h / 9, w, h / 18);
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, w, h); ctx.lineWidth = 1;
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(-2, h, w + 4, 3);
    });
  }
  const strip = (col, z, wdt, alpha) => {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const [lw, a] of [[wdt * 5, alpha * 0.18], [wdt * 2.2, alpha * 0.35], [wdt, alpha]]) {
      ctx.strokeStyle = col; ctx.globalAlpha = a; ctx.lineWidth = lw;
      const p = B(RH, z), q = v.PR(0, 0, z), r = A(RW, z);
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.lineTo(r[0], r[1]); ctx.stroke();
    }
    ctx.restore();
  };
  const pulse = 0.85 + 0.15 * Math.sin(t / 900);
  if (TH.led) { strip(TH.led, wh * 0.985, Math.max(1.5, th * 0.06), pulse); strip(TH.led, th * 0.05, Math.max(1.5, th * 0.06), pulse * 0.9); }
  if (TH.band) strip(TH.band, wh * 0.2, Math.max(2, th * 0.1), 0.9);
}

/** Piso: faixa amarela de circulação na colocation e no hyperscale (antes dos equipamentos). */
function drawFloorStyle(ctx, v) {
  const { RW, RH, th } = v;
  if (TH.walkway) {
    const d = 0.55;
    ctx.save(); ctx.strokeStyle = 'rgba(250,204,21,.6)'; ctx.lineWidth = Math.max(1.5, th * 0.07);
    const a = v.PR(d, RH), b = v.PR(d, d), c = v.PR(RW, d);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
    ctx.restore();
  }
  if (TH.led) { // reflexo das fitas de LED no piso
    const p0 = v.PR(0, RH), p1 = v.PR(0, 0), p2 = v.PR(RW, 0);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [a, b, n] of [[p0, p1, [1, 0]], [p1, p2, [0, 1]]]) {
      const e0 = v.PR(n[0] * 1.2, n[1] * 1.2), g = ctx.createLinearGradient(p1[0], p1[1], e0[0], e0[1]);
      g.addColorStop(0, 'rgba(56,189,248,.16)'); g.addColorStop(1, 'rgba(56,189,248,0)');
      const off = (p) => [p[0] + (e0[0] - p1[0]), p[1] + (e0[1] - p1[1])];
      poly(ctx, [a, b, off(b), off(a)], g);
    }
    ctx.restore();
  }
}

/* ---------- Técnicos andando pela sala ----------
   Cada posto da equipe em serviço vira uma pessoa no piso. Livre, faz ronda
   pelos racks; com um incidente (post.job), vai até o equipamento e trabalha
   ali. Anda só por tiles livres (BFS), nunca atravessa equipamento. */
const ROLE_LOOK = {
  tech: { shirt: '#2f6fdb', dark: '#1e4fa8' },
  net: { shirt: '#16a34a', dark: '#0f7a35' },
  sys: { shirt: '#8b5cf6', dark: '#6339c9' },
  fac: { shirt: '#f97316', dark: '#c2560c', helmet: '#facc15' },
};
const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#d5a173'];
const HAIR = ['#2b1d14', '#4a3222', '#0f0f0f', '#7a4b26', '#c9a26b'];
const techs = new Map();
let seed = 12345;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function techGrid(state) {
  const W = state.room.width, H = state.room.height;
  const blocked = new Uint8Array(W * H);
  for (const f of state.floor) if (!isGen(f) && f.x >= 0 && f.y >= 0 && f.x < W && f.y < H) blocked[f.y * W + f.x] = 1;
  for (const k of propBlocked) { const [x, y] = k.split(',').map(Number); if (x >= 0 && y >= 0 && x < W && y < H) blocked[y * W + x] = 1; }
  for (const hl of hallsOf(state)) for (let y = 0; y < H; y++) if (y !== hl.doorY && y !== hl.doorY + 1 && hl.x0 - 1 >= 0) blocked[y * W + hl.x0 - 1] = 1;
  for (const hl of hallsOf(state)) if (hl.lease) for (let y = 1; y < H - 1; y++) if (y % 3 && y !== hl.doorY && y !== hl.doorY + 1) for (let x = hl.x0 + 1; x < hl.x0 + hl.w - 1; x++) blocked[y * W + x] = 1;
  return { W, H, blocked };
}

/** Caminho (lista de tiles, sem o inicial) até o primeiro tile que satisfaz goal. */
function bfs(g, sx, sy, goal) {
  const { W, H, blocked } = g;
  sx = Math.max(0, Math.min(W - 1, sx)); sy = Math.max(0, Math.min(H - 1, sy));
  const start = sy * W + sx;
  if (goal(sx, sy)) return [];
  const prev = new Int32Array(W * H).fill(-2);
  prev[start] = -1;
  const q = [start];
  for (let i = 0; i < q.length; i++) {
    const k = q[i], x = k % W, y = (k - x) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nk = ny * W + nx;
      if (prev[nk] !== -2 || blocked[nk]) continue;
      prev[nk] = k;
      if (goal(nx, ny)) {
        const path = [];
        for (let c = nk; c !== start; c = prev[c]) path.push([c % W, (c - (c % W)) / W]);
        return path.reverse();
      }
      q.push(nk);
    }
  }
  return null;
}

function floorOfTarget(state, id) {
  if (!id) return null;
  const f = state.floor.find((x) => x.id === id);
  if (f) return f;
  const d = state.devices.find((x) => x.id === id);
  return d ? state.floor.find((x) => x.id === d.rackId) || null : null;
}

function planTo(g, tk, f) {
  const adj = (x, y) => Math.abs(x - f.x) + Math.abs(y - f.y) === 1;
  const p = bfs(g, Math.floor(tk.x), Math.floor(tk.y), adj);
  if (!p) return false;
  tk.path = p; tk.face = f;
  return true;
}

function planWander(g, state, tk) {
  const racks = state.floor.filter((f) => EQ[f.model].category === 'rack');
  const pool = racks.length && rnd() < 0.75 ? racks : state.floor;
  if (pool.length && rnd() < 0.85) {
    for (let tries = 0; tries < 4; tries++) if (planTo(g, tk, pool[Math.floor(rnd() * pool.length)])) return;
  }
  const tx = Math.floor(rnd() * g.W), ty = Math.floor(rnd() * g.H);
  const p = bfs(g, Math.floor(tk.x), Math.floor(tk.y), (x, y) => x === tx && y === ty);
  tk.path = p || []; tk.face = null;
}

/**
 * Onde está cada posto agora (o escritório e a sala usam a mesma regra):
 * 'off' fora do turno · 'job' na sala atendendo chamado · 'round' fazendo ronda
 * na sala · 'desk' na mesa do escritório. Redes e sistemas ficam na mesa;
 * suporte e facilities alternam entre ronda e mesa a cada hora de jogo.
 */
export function staffPlace(state, post) {
  const S = DCT.sim.staff;
  if (!S.onDuty(state, post)) return 'off';
  if (S.job(state, post)) return 'job';
  if (post.role === 'net' || post.role === 'sys') return 'desk';
  return (Math.floor(state.time.hour) + (hash(post.id) % 3)) % 3 === 0 ? 'desk' : 'round';
}

const NPC = {
  security: { id: 'npc-security', role: 'security', name: 'Segurança patrimonial', on: () => true },
  cleaner: { id: 'npc-cleaner', role: 'cleaner', name: 'Equipe de limpeza', on: (h) => (h >= 19 && h < 23) || (h >= 5 && h < 7) },
};
let techsInit = false;
let doorTile = null;

function goDoor(g, tk) {
  if (!doorTile) return false;
  const p = bfs(g, Math.floor(tk.x), Math.floor(tk.y), (x, y) => x === doorTile[0] && y === doorTile[1]);
  if (!p) return false;
  tk.path = p; tk.face = null; tk.leaving = true;
  return true;
}

function updateTechs(state, dt) {
  const posts = (state.staff && state.staff.posts) || [];
  const g = techGrid(state);
  const hour = ((Math.floor(state.time.hour) % 24) + 24) % 24;
  const want = [];
  for (const post of posts) {
    const place = staffPlace(state, post);
    if (place === 'job' || place === 'round') want.push({ id: post.id, role: post.role, name: (post.names && post.names[0]) || '', post });
  }
  if (state.devices.length) for (const n of Object.values(NPC)) if (n.on(hour)) want.push({ id: n.id, role: n.role, name: n.name, npc: true });
  if (fireEvac) want.length = 0; // alarme de incêndio: todo mundo sai antes da descarga do gás
  const live = new Set(want.map((w) => w.id));
  const freeAt = (x, y) => x >= 0 && y >= 0 && x < g.W && y < g.H && !g.blocked[y * g.W + x];
  for (const w of want) {
    let tk = techs.get(w.id);
    if (tk && tk.leaving) { tk.leaving = false; tk.path = []; }
    if (!tk) {
      // Na primeira vez a equipe já está espalhada pela sala; depois, quem chega entra pela porta.
      let sx = 0, sy = 0;
      if (techsInit && doorTile && freeAt(doorTile[0], doorTile[1])) { sx = doorTile[0]; sy = doorTile[1]; }
      else for (let tries = 0; tries < 200; tries++) { sx = Math.floor(rnd() * g.W); sy = Math.floor(rnd() * g.H); if (freeAt(sx, sy)) break; }
      tk = { id: w.id, role: w.role, name: w.name, npc: !!w.npc, x: sx + 0.5, y: sy + 0.5, path: [], wait: rnd() * 1.5, face: null, phase: 0, walking: false, jobId: null, working: false,
        look: lookFor(w.id, w.role), speed: (w.role === 'security' ? 0.95 : w.role === 'cleaner' ? 0.7 : 1.2) + (hash(w.id) % 7) * 0.05 };
      techs.set(w.id, tk);
    }
    tk.post = w.post || null;
    const inc = w.post ? DCT.sim.staff.job(state, w.post) : null;
    tk.inc = inc;
    const jobId = inc ? inc.id : null;
    if (jobId !== tk.jobId) {
      tk.jobId = jobId; tk.working = false; tk.wait = 0;
      const f = inc && floorOfTarget(state, inc.targetId);
      if (f) planTo(g, tk, f); else if (!inc) tk.path = [];
    }
  }
  techsInit = true;
  // Quem saiu da sala (voltou ao escritório ou acabou o turno) vai embora pela porta
  for (const [id, tk] of techs) {
    if (live.has(id)) continue;
    if (!tk.leaving && !goDoor(g, tk)) { techs.delete(id); continue; }
    tk.jobId = null; tk.working = false;
  }
  for (const [id, tk] of [...techs]) {
    if (tk.path.length && g.blocked[tk.path[0][1] * g.W + tk.path[0][0]]) {
      const f = tk.face; tk.path = [];
      if (tk.leaving) goDoor(g, tk); else if (f) planTo(g, tk, f);
    }
    if (tk.path.length) {
      const [nx, ny] = tk.path[0];
      const tx = nx + 0.5, ty = ny + 0.5, dx = tx - tk.x, dy = ty - tk.y, dist = Math.hypot(dx, dy);
      const step = tk.speed * (tk.jobId || (tk.leaving && fireEvac) ? 2.6 : 1) * dt;
      tk.walking = dt > 0; tk.working = false;
      if (dist > 0.001) { tk.fx = dx / dist; tk.fy = dy / dist; }
      if (dist <= step) { tk.x = tx; tk.y = ty; tk.path.shift(); } else { tk.x += (dx / dist) * step; tk.y += (dy / dist) * step; }
      tk.phase += dt * tk.speed * (tk.jobId ? 11 : 7);
      if (!tk.path.length) {
        if (tk.leaving) { techs.delete(id); continue; }
        tk.wait = tk.jobId ? 0 : tk.role === 'cleaner' ? 1 + rnd() * 2 : 2 + rnd() * 5;
      }
    } else {
      tk.walking = false;
      if (tk.leaving) { techs.delete(id); continue; }
      if (tk.face) { const dx = tk.face.x + 0.5 - tk.x, dy = tk.face.y + 0.5 - tk.y, l = Math.hypot(dx, dy) || 1; tk.fx = dx / l; tk.fy = dy / l; }
      if (tk.jobId) { tk.working = true; }
      else {
        tk.working = false;
        tk.wait -= dt;
        if (tk.wait <= 0 && dt > 0) planWander(g, state, tk);
      }
    }
  }
  return [...techs.values()];
}

/* ---------- Visita guiada (DCT.sim.visits) ---------- */
// A simulação avalia a sala na hora da visita; aqui a visita é encenada em tempo
// real: o guia entra pela porta de crachá com o grupo, para num rack, na
// refrigeração e no nobreak explicando cada um, e o grupo sai pela mesma porta.
const tour = { seen: null, run: null };
const TOUR_TALK = 5.5; // segundos em cada parada
function tourSay(state, f) {
  const cat = EQ[f.model].category, I = DCT.sim.infra;
  if (cat === 'rack') {
    const n = I.devicesInRack(state, f.id).length;
    return ['Este é o ' + f.name + ': ' + n + ' equipamento(s) no ar', I.racks(state).length + ' rack(s) e ' + state.devices.length + ' equipamentos na sala'];
  }
  if (cat === 'cooling') return ['Refrigeração de precisão', 'a sala está a ' + state.thermal.roomTemp.toFixed(1).replace('.', ',') + ' °C agora'];
  if (cat === 'ups') {
    const gens = state.floor.filter(isGen).length;
    return ['Os nobreaks seguram a carga', gens ? 'até os ' + gens + ' gerador(es) do pátio partirem' : 'se a energia da rua cair'];
  }
  return ['Quadro elétrico da sala', 'cada rack com o próprio circuito'];
}
function startTour(state, g, L) {
  const byCat = (c) => state.floor.filter((f) => EQ[f.model].category === c && !isGen(f));
  const I = DCT.sim.infra;
  if (!doorTile) return;
  // Paradas: um dos racks mais cheios, a refrigeração e o nobreak; sempre o mais perto de onde o grupo está
  const stops = [];
  let at = [doorTile[0], doorTile[1]];
  const near = (l) => l.slice().sort((a, b) => Math.hypot(a.x - at[0], a.y - at[1]) - Math.hypot(b.x - at[0], b.y - at[1]))[0];
  const racks = byCat('rack').sort((a, b) => I.devicesInRack(state, b.id).length - I.devicesInRack(state, a.id).length);
  const groups = [racks.slice(0, 4), byCat('cooling'), byCat('ups')].filter((l) => l.length);
  while (groups.length) {
    let bi = 0, bf = null, bd = 1e9;
    groups.forEach((l, i) => { const f = near(l), d = Math.hypot(f.x - at[0], f.y - at[1]); if (d < bd) { bd = d; bf = f; bi = i; } });
    stops.push(bf); at = [bf.x, bf.y]; groups.splice(bi, 1);
  }
  if (!stops.length) return;
  const x = doorTile[0] + 0.5, y = doorTile[1] + 0.5;
  const mk = (k, role, name) => ({ id: 'tour' + L.id + '-' + k, role, name, npc: true, tour: true, x, y, path: [], face: null, phase: 0, walking: false, fx: 1, fy: 0,
    look: lookFor(k ? L.client + ':' + k : 'guide:' + L.guide, role), speed: 1.7, hidden: k > 0 });
  const members = [mk(0, 'guide', L.guide), mk(1, 'client', L.client), mk(2, 'client', L.client), mk(3, 'visitor', L.client)];
  tour.run = { L, stops, i: -1, phase: 'walk', wait: 0, members, trail: [[x, y, 0]], s: 0, extra: 0, say: null, head: null, t0: 0 };
}
function trailAt(tr, d) {
  if (d <= 0) return [tr[0][0], tr[0][1], 1, 0];
  let lo = 0, hi = tr.length - 1;
  if (d >= tr[hi][2]) { const a = tr[Math.max(0, hi - 1)], b = tr[hi]; return [b[0], b[1], b[0] - a[0], b[1] - a[1]]; }
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tr[m][2] <= d) lo = m; else hi = m; }
  const a = tr[lo], b = tr[hi], u = (d - a[2]) / Math.max(1e-6, b[2] - a[2]);
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, b[0] - a[0], b[1] - a[1]];
}
function updateTour(state, g, dt) {
  const L = state.visits && state.visits.last;
  if (L && L.id !== tour.seen) {
    tour.seen = L.id;
    if (state.time.hour - L.at <= 8 && !tour.run) startTour(state, g, L);
  }
  const r = tour.run;
  if (!r) return [];
  const G = r.members[0];
  const next = () => {
    r.say = null;
    while (++r.i < r.stops.length) {
      if (planTo(g, G, r.stops[r.i])) { r.phase = 'walk'; return; }
    }
    r.phase = 'exit';
    const p = doorTile && bfs(g, Math.floor(G.x), Math.floor(G.y), (x, y) => x === doorTile[0] && y === doorTile[1]);
    G.path = p || []; G.face = null;
  };
  if (r.i < 0) next();
  if (fireEvac && r.phase !== 'exit') { r.i = r.stops.length; next(); }
  // Guia
  if (G.path.length) {
    const [nx, ny] = G.path[0];
    const tx = nx + 0.5, ty = ny + 0.5, dx = tx - G.x, dy = ty - G.y, dist = Math.hypot(dx, dy);
    const step = G.speed * (fireEvac ? 2.4 : 1) * dt;
    G.walking = dt > 0;
    if (dist > 0.001) { G.fx = dx / dist; G.fy = dy / dist; }
    if (dist <= step) { G.x = tx; G.y = ty; G.path.shift(); } else { G.x += (dx / dist) * step; G.y += (dy / dist) * step; }
    G.phase += dt * G.speed * 7;
  } else {
    G.walking = false;
    if (r.phase === 'walk') { r.phase = 'talk'; r.wait = TOUR_TALK; r.say = tourSay(state, r.stops[r.i]); }
    else if (r.phase === 'talk') { r.wait -= dt; if (r.wait <= 0 && dt > 0) next(); }
    else if (r.phase === 'exit') { G.hidden = true; r.extra += G.speed * dt; }
    if (G.face) { const dx = G.face.x + 0.5 - G.x, dy = G.face.y + 0.5 - G.y, l = Math.hypot(dx, dy) || 1; G.fx = dx / l; G.fy = dy / l; }
  }
  const last = r.trail[r.trail.length - 1];
  const md = Math.hypot(G.x - last[0], G.y - last[1]);
  if (md > 0.05) { r.s += md; r.trail.push([G.x, G.y, r.s]); }
  // Grupo: segue o rastro do guia, um atrás do outro, levemente lado a lado
  const lead = r.s + r.extra;
  let all = G.hidden;
  for (let k = 1; k < r.members.length; k++) {
    const m = r.members[k];
    const d = lead - 0.8 * k - 0.15;
    const [px, py, ddx, ddy] = trailAt(r.trail, Math.min(d, r.s));
    const l = Math.hypot(ddx, ddy) || 1, nx = -ddy / l, ny = ddx / l, side = k === 2 ? 0.22 : k === 3 ? -0.22 : 0;
    const ox = m.x, oy = m.y;
    m.x = px + nx * side; m.y = py + ny * side;
    const mv = Math.hypot(m.x - ox, m.y - oy);
    m.walking = mv > 0.002 && dt > 0;
    if (m.walking) { m.fx = (m.x - ox) / mv; m.fy = (m.y - oy) / mv; m.phase += dt * m.speed * 7; }
    else if (r.phase === 'talk' && r.stops[r.i]) { const f = r.stops[r.i], dx = f.x + 0.5 - m.x, dy = f.y + 0.5 - m.y, q = Math.hypot(dx, dy) || 1; m.fx = dx / q; m.fy = dy / q; }
    m.hidden = d <= 0 || (r.phase === 'exit' && d >= r.s);
    if (!m.hidden) all = false;
  }
  if (r.phase === 'exit' && all && r.extra > 0.5) { tour.run = null; return []; }
  return r.members.filter((m) => !m.hidden);
}
function tourMember(id) {
  return tour.run ? tour.run.members.find((m) => m.id === id) : null;
}
/** Balão de fala do guia e faixa de status da visita (desenhados por cima de tudo). */
function drawTourOverlay(ctx, v, t, pillY) {
  const r = tour.run;
  if (!r) return;
  const L = r.L;
  if (r.say && r.head && r.phase === 'talk') {
    const [hx, hy] = r.head;
    const fs = Math.max(10, Math.min(13, v.th * 0.42));
    ctx.font = '600 ' + fs + 'px Inter, system-ui'; const w1 = ctx.measureText(r.say[0]).width;
    ctx.font = '500 ' + (fs - 1) + 'px Inter, system-ui'; const w2 = ctx.measureText(r.say[1]).width;
    const W = Math.max(w1, w2) + 20, H = fs * 2 + 16, x = hx - W / 2, y = hy - H - 14;
    const a = Math.min(1, (TOUR_TALK - r.wait) * 4, r.wait * 4);
    ctx.save(); ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = 'rgba(248,250,252,.96)'; rrect(ctx, x, y, W, H, 8); ctx.fill();
    ctx.beginPath(); ctx.moveTo(hx - 6, y + H - 0.5); ctx.lineTo(hx + 6, y + H - 0.5); ctx.lineTo(hx, y + H + 8); ctx.closePath(); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#0f172a'; ctx.font = '600 ' + fs + 'px Inter, system-ui'; ctx.fillText(r.say[0], x + 10, y + 7);
    ctx.fillStyle = '#475569'; ctx.font = '500 ' + (fs - 1) + 'px Inter, system-ui'; ctx.fillText(r.say[1], x + 10, y + 9 + fs);
    ctx.restore();
  }
  if (r.phase === 'exit') {
    const col = L.verdict === 'encantado' ? '#22c55e' : L.verdict === 'satisfeito' ? '#fbbf24' : '#ef4444';
    statusPill(ctx, v.cssW, t, pillY, 'VISITA ENCERRADA', L.client + ' saiu ' + L.verdict + ' · nota ' + L.score + ' · ' + L.effect, col);
  } else {
    statusPill(ctx, v.cssW, t, pillY, 'VISITA GUIADA', L.client + ' conhecendo a sala · guia: ' + L.guide + ' · parada ' + Math.max(1, r.i + 1) + ' de ' + r.stops.length, '#60a5fa');
  }
}

function drawTech(ctx, v, tk, t, night) {
  const th = v.th;
  const base = v.P(tk.x, tk.y, 0);
  const fx = tk.fx || 0, fy = tk.fy == null ? 1 : tk.fy;
  const f1 = v.P(tk.x + fx * 0.1, tk.y + fy * 0.1, 0);
  const carry = tk.role === 'cleaner' ? 'mop' : tk.role === 'security' && night ? 'light' : null;
  const r = drawPerson(ctx, {
    x: base[0], y: base[1], H: Math.max(16, th * 2.35), dir: [f1[0] - base[0], f1[1] - base[1]], look: tk.look,
    pose: tk.walking ? 'walk' : tk.working ? 'work' : 'stand', phase: tk.phase, t, carry,
  });
  // Trabalhando: balão com chave inglesa
  if (tk.working) {
    const hr = Math.max(2.6, th * 0.2);
    const by = r.top[1] - hr * 2.2 - Math.abs(Math.sin(t / 300)) * hr * 0.4, br = Math.max(5, hr * 1.3), bx = r.top[0];
    ctx.fillStyle = 'rgba(20,24,30,.9)'; ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.lineWidth = 1;
    ctx.save(); ctx.translate(bx, by); ctx.rotate(Math.sin(t / 180) * 0.5);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = Math.max(1.2, br * 0.28); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-br * 0.45, br * 0.45); ctx.lineTo(br * 0.2, -br * 0.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(br * 0.3, -br * 0.3, br * 0.28, Math.PI * 0.15, Math.PI * 1.6); ctx.stroke();
    ctx.restore(); ctx.lineWidth = 1; ctx.lineCap = 'butt';
  }
  return r;
}

/** Texto do hover de uma pessoa na sala. */
export function techInfo(state, id) {
  const tm = tourMember(id);
  if (tm) {
    const L = tour.run.L;
    return tm.role === 'guide' ? { name: tm.name, role: 'Guia da visita', task: 'Mostrando a sala para ' + L.client } : { name: L.client, role: tm.role === 'visitor' ? 'Visitante (crachá amarelo)' : 'Cliente em visita', task: 'Avaliando a sala antes de fechar contrato' };
  }
  const tk = techs.get(id);
  if (!tk) return null;
  let task;
  if (tk.inc) task = (tk.working ? 'Trabalhando: ' : 'Indo atender: ') + DCT.sim.incidents.title(state, tk.inc);
  else if (tk.leaving) task = 'Saindo da sala';
  else if (tk.role === 'security') task = 'Ronda de segurança';
  else if (tk.role === 'cleaner') task = 'Limpeza da sala';
  else task = tk.walking ? 'Ronda pelos racks' : 'Conferindo um rack';
  const roles = DCT.data.staff.roles;
  return { name: tk.name, role: roles[tk.role] ? roles[tk.role].label : tk.role === 'security' ? 'Vigilante' : tk.role === 'cleaner' ? 'Auxiliar de limpeza' : tk.role, task };
}

function drawEntity(ctx, v, state, snap, f, t, detail, opts) {
  const cat = EQ[f.model].category;
  if (cat === 'rack') return drawRack(ctx, v, state, snap, f, t, detail, opts || {});
  if (cat === 'cooling') return drawCooler(ctx, v, state, f, t, detail);
  if (cat === 'ups') return drawUps(ctx, v, state, f, t);
  if (cat === 'panel') return drawPanel(ctx, v, state, f);
  return drawGenerator(ctx, v, state, f, t, detail);
}

/* ---------- Inauguração: confete na primeira vez que a sala é vista ---------- */
const inaug = { seen: null, t0: 0, bits: [] };
const INAUG_MS = 9000;
function drawInaugOverlay(ctx, v, state, t, pillY) {
  const I = state.inauguration;
  if (I && state.time.hour < I.until && inaug.seen !== I.at) {
    inaug.seen = I.at; inaug.t0 = t; inaug.bits = [];
    const col = DCT.sim.company.color(state);
    const pal = [col, '#facc15', '#f472b6', '#38bdf8', '#4ade80', '#ffffff'];
    for (let i = 0; i < 160; i++) inaug.bits.push({ x: Math.random(), d: Math.random() * 2500, sp: 0.09 + Math.random() * 0.12, sw: Math.random() * 6.28, c: pal[i % pal.length], w: 4 + Math.random() * 4 });
    inaug.what = I.what;
  }
  const el = t - inaug.t0;
  if (!inaug.bits.length || el > INAUG_MS) return;
  const { cssW, cssH } = v;
  const fade = Math.min(1, (INAUG_MS - el) / 1500);
  ctx.save(); ctx.globalAlpha = fade;
  for (const b of inaug.bits) {
    const e = el - b.d; if (e < 0) continue;
    const y = -10 + e * b.sp * 0.6, x = b.x * cssW + Math.sin(e / 300 + b.sw) * 18;
    if (y > cssH + 10) continue;
    ctx.save(); ctx.translate(x, y); ctx.rotate(e / 200 + b.sw); ctx.fillStyle = b.c;
    ctx.fillRect(-b.w / 2, -b.w / 4, b.w, b.w / 2 * Math.abs(Math.cos(e / 150 + b.sw)) + 1); ctx.restore();
  }
  statusPill(ctx, cssW, t, pillY, 'INAUGURAÇÃO', inaug.what + ' · bem-vindo ao novo espaço!', '#facc15');
  ctx.restore();
}

/* ---------- Halls: parede de divisa com porta ---------- */
const hallsOf = (state) => (state.room && state.room.halls) || [];
function drawHallWall(ctx, v, w, t) {
  const th = v.th, h = th * 1.5;
  if (w.door) {
    // soleira com faixa zebrada e a porta de correr aberta (só o batente)
    const a = v.P(w.x + 0.3, w.y + 0.02), b = v.P(w.x + 0.7, w.y + 0.02), c = v.P(w.x + 0.7, w.y + 0.98), d = v.P(w.x + 0.3, w.y + 0.98);
    poly(ctx, [a, b, c, d], 'rgba(250,204,21,.28)');
    return;
  }
  const B = box(ctx, v, w.x, w.y, 0, h, { left: '#4a5263', right: '#3b4252', top: '#8a93a6', edge: 'rgba(0,0,0,.35)' }, { ix: 0.36, iy: 0 });
  // batente da porta nas pontas da abertura
  if (w.top || w.bot) {
    const y0 = w.top ? w.y + 0.86 : w.y, y1 = w.top ? w.y + 1 : w.y + 0.14;
    const c = [[w.x + 0.3, y0], [w.x + 0.7, y0], [w.x + 0.7, y1], [w.x + 0.3, y1]].map((p) => v.P(p[0], p[1], h + th * 0.02));
    poly(ctx, c, '#facc15');
  }
  // faixa de visão (vidro) no alto da parede
  const s0 = B.front(0, 0.55), s1 = B.front(1, 0.55), s2 = B.front(1, 0.85), s3 = B.front(0, 0.85);
  poly(ctx, [s0, s1, s2, s3], 'rgba(147,197,253,.22)');
}
/** Rack de cliente em hall alugado: caixa escura com LEDs (não é seu, não dá para clicar). */
function drawLeaseRack(ctx, v, r, t) {
  const B = box(ctx, v, r.x, r.y, 0.1, v.th * 2.3, { left: '#1c2028', right: '#14171d', top: '#2a2f39', edge: 'rgba(0,0,0,.5)' });
  if (v.th < 10) return;
  for (let i = 0; i < 6; i++) {
    const on = (Math.floor(t / 350) + r.k + i * 7) % 5 !== 0;
    const p = B.front(0.25 + (i % 2) * 0.5, 0.2 + Math.floor(i / 2) * 0.25);
    ctx.fillStyle = on ? (i % 3 ? '#22c55e' : '#38bdf8') : '#14532d'; ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2);
  }
}
/** Nome de cada hall no piso, perto da parede do fundo. */
function drawHallFloor(ctx, v, state) {
  const hs = hallsOf(state);
  if (!hs.length) return;
  const base = state.room.baseW != null ? state.room.baseW : hs[0].x0 - 1;
  const T = state.thermal.hallTemps || [];
  const deg = (k) => (T[k] != null ? '  ' + T[k].toFixed(1).replace('.', ',') + ' °C' : '');
  const tags = [{ x: base / 2, n: 'HALL A' + deg(0) }, ...hs.map((hl, i) => ({ x: hl.x0 + hl.w / 2, n: hl.name.toUpperCase() + (hl.kind === 'ia' ? ' · IA' : '') + (hl.lease ? ' · ' + hl.lease.client.toUpperCase() : deg(i + 1)) }))];
  ctx.save();
  for (const tg of tags) {
    const p = v.P(tg.x, 1.2);
    ctx.font = '800 ' + Math.max(10, v.th * 0.7) + 'px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(tg.n, p[0], p[1]);
  }
  ctx.restore();
}

function label(ctx, x, y, text, color) {
  ctx.font = '600 12px Inter, system-ui, sans-serif';
  const w = ctx.measureText(text).width + 10;
  ctx.fillStyle = 'rgba(20,24,30,.86)';
  ctx.beginPath(); ctx.rect(x - w / 2, y - 9, w, 17); ctx.fill();
  ctx.strokeStyle = color || 'rgba(170,166,162,.35)'; ctx.stroke();
  ctx.fillStyle = '#eae9e8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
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
let floorCache = null;
const snapIds = new WeakMap(); let snapSeq = 0;
const snapId = (o) => { if (!o) return 0; let i = snapIds.get(o); if (!i) { i = ++snapSeq; snapIds.set(o, i); } return i; };
export function drawIso(canvas, state, snap, cam, opts, t) {
  return DCT.sim.infra.withRackIndex(state, () => drawIsoFrame(canvas, state, snap, cam, opts, t));
}
function drawIsoFrame(canvas, state, snap, cam, opts, t) {
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  if (!cssW || !cssH) return [];
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  }
  let ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const v = makeView(state, cam, cssW, cssH);
  ctx0 = ctx;
  TH = roomTheme(state);
  const detail = cam.zoom >= 0.55;
  const { W, H, RW, RH, th } = v;
  frameLeds = []; exitGlow = null;
  hackSet = new Set(state.incidents.filter((i) => i.kind === 'host_compromise' && i.status !== 'resolved').map((i) => i.targetId));
  const fires = fireList(state, t);
  fireEvac = fires.some((f) => f.el < F_ALARM + F_DISCH + F_CLEAR * 0.6);
  { const dt0 = v.Rinv(0.5, Math.floor(RH / 2) + 0.5); doorTile = [Math.floor(dt0[0]), Math.floor(dt0[1])]; }
  const hr24 = ((Math.floor(state.time.hour) % 24) + 24) % 24, night = hr24 >= 19 || hr24 < 6;

  // Fundo
  const bg = ctx.createRadialGradient(cssW / 2, cssH * 0.45, 50, cssW / 2, cssH / 2, Math.max(cssW, cssH) * 0.8);
  bg.addColorStop(0, '#1d2430'); bg.addColorStop(1, '#0b0d11');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, cssW, cssH);
  drawYard(ctx, v);

  // Laje (espessura do piso elevado)
  const slab = th * (TH.raised ? 0.45 : 0.2);
  const c0 = v.PR(0, RH), c1 = v.PR(RW, RH), c2 = v.PR(RW, 0);
  poly(ctx, [c0, c1, [c1[0], c1[1] + slab], [c0[0], c0[1] + slab]], TH.slab[0]);
  poly(ctx, [c1, c2, [c2[0], c2[1] + slab], [c1[0], c1[1] + slab]], TH.slab[1]);

  // Paredes do fundo
  const wh = th * 3.6;
  const wA = [v.PR(0, 0), v.PR(RW, 0), v.PR(RW, 0, wh), v.PR(0, 0, wh)];
  const wB = [v.PR(0, RH), v.PR(0, 0), v.PR(0, 0, wh), v.PR(0, RH, wh)];
  const gA = ctx.createLinearGradient(0, wA[2][1], 0, wA[1][1]);
  gA.addColorStop(0, TH.wallA[0]); gA.addColorStop(1, TH.wallA[1]);
  poly(ctx, wA, gA, 'rgba(255,255,255,.08)');
  const gB = ctx.createLinearGradient(0, wB[2][1], 0, wB[0][1]);
  gB.addColorStop(0, TH.wallB[0]); gB.addColorStop(1, TH.wallB[1]);
  poly(ctx, wB, gB, 'rgba(255,255,255,.08)');
  // Eletrocalha na parede e rodapé
  drawWallStyle(ctx, v, state, t);
  ctx.strokeStyle = TH.trim; ctx.lineWidth = Math.max(1.5, th * 0.1);
  ctx.beginPath(); { const a = v.PR(0, RH, wh * 0.82), b = v.PR(0, 0, wh * 0.82), c = v.PR(RW, 0, wh * 0.82); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); } ctx.stroke();
  ctx.lineWidth = 1;
  // Porta na parede da esquerda
  drawDcDoor(ctx, v, t);
  drawWallDecor(ctx, v, state, t);

  // Piso elevado
  const occupied = new Set(state.floor.filter((f) => !isGen(f)).map((f) => f.x + ',' + f.y));
  const perf = new Set();
  for (const f of state.floor) {
    if (EQ[f.model].category !== 'rack') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (f.x + dx) + ',' + (f.y + dy);
      if (!occupied.has(k)) perf.add(k);
    }
  }
  if (!TH.raised) perf.clear(); // nível 1: sem piso elevado, sem placas perfuradas
  const tctx = opts.heatmap ? snap.thermalCtx : null;
  const amb = !opts.heatmap && snap.thermalCtx;
  const wallCols = new Map(hallsOf(state).map((hl) => [hl.x0 - 1, hl]));
  const colHall = new Map(); for (const hl of hallsOf(state)) for (let x = hl.x0; x < hl.x0 + hl.w; x++) colHall.set(x, hl);
  // O piso só muda com a câmera, a planta ou o calor: desenha uma vez numa camada e reaproveita
  const fkey = [cam.rot, cam.zoom, cam.px, cam.py, cssW, cssH, dpr, W, H, TH.floor[0], TH.lvl, [...occupied].join(';'), hallsOf(state).map((hl) => hl.x0 + hl.kind + !!hl.lease).join(), tctx ? 'h' : '', snapId(snap), detail].join('|');
  const fresh = !floorCache || floorCache.key !== fkey || floorCache.c.width !== canvas.width || floorCache.c.height !== canvas.height;
  const real = ctx;
  if (fresh) {
    if (!floorCache || floorCache.c.width !== canvas.width || floorCache.c.height !== canvas.height) {
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; floorCache = { c, key: '' };
    }
    floorCache.key = fkey;
    const fc = floorCache.c.getContext('2d');
    fc.setTransform(1, 0, 0, 1, 0, 0); fc.clearRect(0, 0, canvas.width, canvas.height); fc.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx = fc;
  }
  if (fresh) for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const pts = [v.P(x, y), v.P(x + 1, y), v.P(x + 1, y + 1), v.P(x, y + 1)];
      { const cx = (pts[0][0] + pts[2][0]) / 2, cy = (pts[1][1] + pts[3][1]) / 2; if (cx < -th * 2 || cx > cssW + th * 2 || cy < -th * 2 || cy > cssH + th * 2) continue; }
      const k = x + ',' + y;
      const alt = (x + y) % 2 === 0;
      const hw = wallCols.get(x);
      if (hw) { poly(ctx, pts, y === hw.doorY || y === hw.doorY + 1 ? '#3a3f47' : '#23272e', 'rgba(0,0,0,.4)'); continue; }
      poly(ctx, pts, perf.has(k) ? TH.perf[alt ? 0 : 1] : TH.floor[alt ? 0 : 1], TH.grout);
      { const ch = colHall.get(x); if (ch && ch.kind === 'ia') poly(ctx, pts, 'rgba(34,211,238,.07)'); if (ch && ch.lease) poly(ctx, pts, 'rgba(250,204,21,.04)'); }
      if (tctx) poly(ctx, pts, heatColor(DCT.sim.cooling.tileTemp(state, tctx, x, y), 0.32));
      else if (amb) {
        const hs = DCT.sim.cooling.hotspotAt(amb, x, y);
        if (hs > 1) poly(ctx, pts, 'rgba(248,113,113,' + Math.min(0.2, (hs - 1) * 0.035) + ')');
        else if (perf.has(k)) poly(ctx, pts, 'rgba(96,165,250,.10)');
      }
      if (perf.has(k) && detail) {
        ctx.fillStyle = TH.dots;
        for (let a = 1; a <= 3; a++) for (let b = 1; b <= 3; b++) { const p = v.P(x + a / 4, y + b / 4); ctx.fillRect(p[0] - 0.75, p[1] - 0.5, 1.5, 1); }
      }
    }
  }
  ctx = real;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(floorCache.c, 0, 0); ctx.restore();
  drawFloorDecor(ctx, v, state, t);
  drawHallFloor(ctx, v, state);
  const yard = yardItems(state, v, opts, t, night);
  drawYardPad(ctx, v, yard.Y);
  drawCeilingLights(ctx, v, state, frameDt);
  // Luz de teto: mais clara no centro da sala, cantos mais escuros (efeito maquete)
  {
    const fl = [v.PR(0, 0), v.PR(RW, 0), v.PR(RW, RH), v.PR(0, RH)];
    const cc = v.PR(RW / 2, RH / 2);
    const rad = Math.hypot(fl[0][0] - fl[2][0], fl[0][1] - fl[2][1]) * 0.6;
    const lg = ctx.createRadialGradient(cc[0], cc[1], rad * 0.05, cc[0], cc[1], rad);
    lg.addColorStop(0, 'rgba(210,225,255,.10)'); lg.addColorStop(0.55, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(5,7,10,.38)');
    poly(ctx, fl, lg);
  }
  // Tile sob o cursor
  if (opts.hover && !opts.buildModel) {
    const { x, y } = opts.hover;
    poly(ctx, [v.P(x, y), v.P(x + 1, y), v.P(x + 1, y + 1), v.P(x, y + 1)], 'rgba(170,166,162,.10)', 'rgba(234,233,232,.55)');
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
  const items = state.floor.filter((f) => !isGen(f)).map((f) => ({ f, d: v.depth(f.x + 0.5, f.y + 0.5) }));
  for (const it of yard.items) items.push(it);
  if (opts.buildModel && opts.hover && !occupied.has(opts.hover.x + ',' + opts.hover.y) && EQ[opts.buildModel].category !== 'generator') {
    items.push({ ghost: true, f: { id: '__ghost', model: opts.buildModel, x: opts.hover.x, y: opts.hover.y, status: 'ok', charge: EQ[opts.buildModel].batteryKWh || 0, name: '' }, d: v.depth(opts.hover.x + 0.5, opts.hover.y + 0.5) });
  }
  for (const it of propItems(state, v)) items.push(it);
  if (DCT.sim.research.has(state, 'containment')) {
    const rk = new Set(state.floor.filter((f) => EQ[f.model].category === 'rack' || EQ[f.model].category === 'cooling').map((f) => f.x + ',' + f.y));
    const aisle = new Map();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (occupied.has(x + ',' + y)) continue;
      if (rk.has((x - 1) + ',' + y) && rk.has((x + 1) + ',' + y)) aisle.set(x + ',' + y, 'y');
      else if (rk.has(x + ',' + (y - 1)) && rk.has(x + ',' + (y + 1))) aisle.set(x + ',' + y, 'x');
    }
    for (const [k, ax] of aisle) { const [x, y] = k.split(',').map(Number); items.push({ glass: { x, y, ax, aisle }, d: v.depth(x + 0.5, y + 0.5) + 0.003 }); }
  }
  for (const it of trayItems(state, v)) items.push(it);
  // Halls alugados: racks do cliente em fileiras (corredores a cada 3 posições)
  for (const hl of hallsOf(state)) {
    if (!hl.lease) continue;
    for (let y = 1; y < H - 1; y++) {
      if (y % 3 === 0 || y === hl.doorY || y === hl.doorY + 1) continue;
      for (let x = hl.x0 + 1; x < hl.x0 + hl.w - 1; x++) items.push({ lrack: { x, y, k: x * 31 + y }, d: v.depth(x + 0.5, y + 0.5) });
    }
  }
  for (const hl of hallsOf(state)) for (let y = 0; y < H; y++) items.push({ hwall: { x: hl.x0 - 1, y, door: y === hl.doorY || y === hl.doorY + 1, top: y === hl.doorY - 1, bot: y === hl.doorY + 2 }, d: v.depth(hl.x0 - 0.5, y + 0.5) });
  for (const tk of updateTechs(state, DCT.engine && DCT.engine.paused ? 0 : frameDt)) items.push({ tech: tk, d: v.depth(tk.x, tk.y) });
  for (const tk of updateTour(state, techGrid(state), DCT.engine && DCT.engine.paused ? 0 : frameDt)) items.push({ tech: tk, d: v.depth(tk.x, tk.y) });
  items.sort((a, b) => a.d - b.d);
  const hits = [];
  if (dcDoor.poly) hits.push({ id: 'door', poly: dcDoor.poly });
  const tops = {};
  const offscreen = (x, y) => { const p = v.P(x + 0.5, y + 0.5); return p[0] < -th * 3 || p[0] > cssW + th * 3 || p[1] < -th * 2 || p[1] > cssH + th * 6; };
  for (const it of items) {
    { const o = it.lrack || it.glass || it.hwall || (it.tray && it.tray.f); if (o && o.x != null && offscreen(o.x, o.y)) continue; }
    if (it.tech) { const r = drawTech(ctx, v, it.tech, t, night); if (tour.run && it.tech === tour.run.members[0]) tour.run.head = r.top; hits.push({ id: 'tech:' + it.tech.id, poly: [[r.box[0], r.box[1]], [r.box[2], r.box[1]], [r.box[2], r.box[3]], [r.box[0], r.box[3]]] }); continue; }
    if (it.tray) { drawTray(ctx, v, it.tray); continue; }
    if (it.glass) { drawContainment(ctx, v, it.glass); continue; }
    if (it.prop) { drawProp(ctx, v, it.prop, t); continue; }
    if (it.hwall) { drawHallWall(ctx, v, it.hwall, t); continue; }
    if (it.lrack) { drawLeaseRack(ctx, v, it.lrack, t); continue; }
    if (it.yardFn) { it.yardFn(); continue; }
    const f = it.f;
    const sc = v.P(f.x + 0.5, f.y + 0.5);
    if (sc[0] < -th * 2 || sc[0] > cssW + th * 2 || sc[1] < -th || sc[1] > cssH + th * 5) continue;
    // Sombra
    const sh = [v.P(f.x + 0.05, f.y + 0.05), v.P(f.x + 1.15, f.y + 0.05), v.P(f.x + 1.15, f.y + 1.15), v.P(f.x + 0.05, f.y + 1.15)];
    poly(ctx, sh, 'rgba(8,10,14,.42)');
    if (it.ghost) {
      const okPlace = it.okPlace != null ? it.okPlace : DCT.sim.infra.canPlaceFloor(state, f.model, f.x, f.y).ok;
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
      ctx.fillStyle = '#2d2b29'; ctx.fillRect(B.topC[0] - r * 0.7, by + r * 0.6, r * 1.4, r * 0.8);
      ctx.save(); ctx.shadowColor = '#ef4444'; ctx.shadowBlur = on ? 20 : 4;
      ctx.fillStyle = on ? '#ef4444' : '#991b1b';
      ctx.beginPath(); ctx.arc(B.topC[0], by + r * 0.6, r, Math.PI, 0); ctx.fill();
      ctx.restore();
    }
    if (opts.hoverId === f.id && opts.selection !== f.id) poly(ctx, B.sil, 'rgba(234,233,232,.06)', 'rgba(234,233,232,.6)', 1.5);
    if (opts.selection === f.id) {
      ctx.save(); ctx.shadowColor = '#4c8dff'; ctx.shadowBlur = 12;
      poly(ctx, B.sil, 'rgba(76,141,255,.14)', '#74a7ff', 2);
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

  drawDelivery(ctx, v, state, t);
  drawFire(ctx, v, state, t, tops, fires);
  drawPowerLight(ctx, v, state, t, frameDt);
  { const py = 14 + (state.devices.length && state.power.mode !== 'utility' ? 38 : 0) + (fires.length ? 38 : 0);
    drawTourOverlay(ctx, v, t, py);
    drawInaugOverlay(ctx, v, state, t, py + (tour.run ? 38 : 0)); }

  // Rótulos e marcador de seleção
  for (const f of state.floor) {
    const B = tops[f.id];
    if (!B) continue;
    const sel = opts.selection === f.id, hov = opts.hoverId === f.id;
    if (sel) {
      const bob = Math.sin(t / 220) * 4;
      const y0 = B.topC[1] - 30 + bob;
      poly(ctx, [[B.topC[0] - 6, y0 - 8], [B.topC[0] + 6, y0 - 8], [B.topC[0], y0]], '#74a7ff');
    }
    if (sel || hov || cam.zoom >= 0.95) label(ctx, B.topC[0], B.topC[1] - (sel ? 48 : 16), f.name, sel ? '#74a7ff' : f.status !== 'ok' ? '#ef4444' : null);
  }

  return { hits, view: v };
}

/* Peças reaproveitadas pelo escritório */
export { poly, box, lerp, quad, hash, shade, rrect, onWall, ROLE_LOOK, SKIN, HAIR, drawTech };

/* ---------- Apoio ao modo cinema ---------- */
/** O que está acontecendo agora (para a câmera escolher o que filmar). */
export function cinemaInfo(state, t) {
  const fireIds = [];
  for (const inc of state.incidents) {
    if (inc.kind !== 'fire' || !FIRE_SEEN.has(inc.id) || t - FIRE_SEEN.get(inc.id) >= F_ALARM + F_DISCH + F_CLEAR) continue;
    const e = DCT.sim.infra.entityById(state, inc.targetId);
    if (e) fireIds.push(e.rackId || e.id);
  }
  const tg = tour.run && tour.run.members[0];
  return { techs: [...techs.values()].filter((tk) => !tk.leaving).map((tk) => ({ id: tk.id, x: tk.x, y: tk.y, npc: tk.npc })), truck: !!truck.run, fireIds,
    tour: tg && !tg.hidden ? { id: tg.id, x: tg.x, y: tg.y, client: tour.run.L.client } : null };
}
/** Centro do pátio de geradores e da doca, em coordenadas da sala girada. */
export function outsideSpots(state, v) {
  const Y = yardLayout(state, v, false);
  return { yard: [(Y.X0 + Y.X1) / 2, (Y.Y0 + Y.Y1) / 2], dock: [dockX(v) + 3, v.RH + 2] };
}

/** Tile (mundo) onde um gerador aparece no pátio, para a câmera mirar nele. */
export function genTile(state, v, id) {
  const gens = state.floor.filter(isGen), i = gens.findIndex((g) => g.id === id);
  if (i < 0) return null;
  const Y = yardLayout(state, v, false), [rx, ry] = Y.slot(i);
  return worldTile(v, rx, ry);
}
