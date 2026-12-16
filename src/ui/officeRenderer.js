/**
 * Escritório da empresa em perspectiva isométrica (mesmo motor da sala).
 * Cresce com o nível da instalação: começa numa sala comercial alugada e vira
 * andar corporativo, andar inteiro com NOC 24×7 e, no fim, a sede própria.
 * Quem vai para a sala de servidores anda até a porta de crachá; quem chega ou
 * sai do turno passa pela recepção.
 */
import DCT from '../game';
import { makeView, poly, box, lerp, hash, shade, rrect, onWall, staffPlace } from './isoRenderer';
import { drawPerson, lookFor } from './people';
import { rackTone } from './helpers';
import { badgeBeep } from './ambient';
import { xmasTree, bunting } from './holidayDecor';

/** Tamanho do escritório por nível da instalação. */
export const OFFICE_TIER = {
  1: { name: 'Sala comercial alugada', noc: 0, right: 0, DW: 6, screens: 0, LW: 7, minH: 11 },
  2: { name: 'Andar corporativo', noc: 1, right: 7, DW: 6, screens: 2, LW: 7, minH: 13 },
  3: { name: 'Andar inteiro com NOC 24×7', noc: 2, right: 7, DW: 8, screens: 3, LW: 7, minH: 15 },
  4: { name: 'Sede própria', noc: 2, right: 9, DW: 8, screens: 4, LW: 9, minH: 15 },
};
export function officeTier(state) { return OFFICE_TIER[Math.max(1, Math.min(4, state.level || 1))]; }

/** Planta do escritório: zonas, mesas e quem senta em cada uma. */
export function officeLayout(state) {
  const T = officeTier(state);
  const LW = T.LW, OX = LW + 1, DW = T.DW;
  const posts = (state.staff && state.staff.posts) || [];
  const nocPosts = posts.filter((p) => p.role === 'net' || p.role === 'sys');
  const openPosts = posts.filter((p) => p.role !== 'net' && p.role !== 'sys');
  const nocRows = T.noc === 2 ? [4, 7] : T.noc === 1 ? [4] : [];
  const nocSeats = [];
  for (const sy of nocRows) for (let x = 1; x <= LW - 2; x++) nocSeats.push({ x, y: sy - 1, seat: { x, y: sy }, face: -1, noc: true, aisle: sy + 1 });
  const overflow = nocPosts.slice(nocSeats.length);
  const openList = openPosts.concat(overflow);
  const blocks = Math.max(1, Math.ceil(Math.max(openList.length, 8) / (DW * 2)));
  const openSeats = [];
  for (let b = 0; b < blocks; b++) {
    const y0 = 1 + b * 5;
    for (let i = 0; i < DW; i++) {
      const x = OX + i;
      openSeats.push({ x, y: y0 + 1, seat: { x, y: y0 }, face: 1, aisle: y0 - 1 });
      openSeats.push({ x, y: y0 + 2, seat: { x, y: y0 + 3 }, face: -1, aisle: y0 + 4 });
    }
  }
  nocPosts.slice(0, nocSeats.length).forEach((p, i) => { nocSeats[i].post = p; });
  openList.forEach((p, i) => { if (openSeats[i]) openSeats[i].post = p; });
  const H = Math.max(T.minH, blocks * 5 + 3);
  const R0 = OX + DW + 1; // início da coluna da direita
  const W = R0 + T.right;
  return {
    T, LW, OX, DW, W, H, R0, hallX: LW, desks: nocSeats.concat(openSeats),
    meeting: T.right ? { x0: R0, y0: 0, x1: W - 1, y1: 6 } : null, copaY: 9,
    nocY: nocRows.length ? nocRows[nocRows.length - 1] + 1 : -1,
  };
}

function zoneOf(L, x, y) {
  if (x < L.LW) { if (y >= L.H - 5) return 'rec'; if (!L.T.noc) return 'copa'; return y <= L.nocY ? 'noc' : 'hall'; }
  if (x === L.LW || x === L.R0 - 1) return 'hall';
  if (x >= L.R0) return y <= 6 ? 'meet' : y >= L.copaY ? 'copa' : 'hall';
  return 'open';
}
const FLOOR = {
  noc: ['#2a3140', '#283040'], open: ['#3a414d', '#373e4a'], hall: ['#4a515c', '#474e59'],
  rec: ['#6b4f3a', '#664b37'], meet: ['#344050', '#323e4d'], copa: ['#8d939b', '#7f858d'],
};
const FLOOR_L1 = { open: ['#4a4640', '#46423c'], hall: ['#55524c', '#514e48'] };
const WALLS = {
  1: [['#58544e', '#45413c'], ['#4f4b46', '#3b3834']],
  2: [['#46505f', '#343d4a'], ['#3e4856', '#2c3440']],
  3: [['#46505f', '#343d4a'], ['#3e4856', '#2c3440']],
  4: [['#3d4a5e', '#2b3546'], ['#364257', '#252e3d']],
};

/** Céu da janela pela hora do jogo. */
function sky(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 7 && h < 17) return ['#6fb1ff', '#cfe6ff', false];
  if (h >= 17 && h < 19) return ['#f08a5d', '#ffd29d', false];
  if (h >= 5 && h < 7) return ['#9fb7e8', '#ffd7b0', false];
  return ['#0a1330', '#1d2a4d', true];
}

const kwHist = [];
const lastInv = { n: -1, at: -99 };
// Gente andando entre a mesa, a porta da sala de servidores e a recepção
const walkers = new Map();
const prevPlace = new Map();
const odoor = { o: 0, was: false, lastT: 0 };

/** Ao abrir o escritório: quem já mudou de lugar enquanto ele estava fechado não refaz o caminho. */
export function officeReset() { walkers.clear(); prevPlace.clear(); odoor.lastT = 0; odoor.o = 0; odoor.was = false; }

const zoneOfPlace = (p) => (p === 'desk' ? 'office' : p === 'off' ? 'off' : 'dc');

function updateWalkers(L, posts, place, dt) {
  const seatOf = new Map();
  for (const dk of L.desks) if (dk.post) seatOf.set(dk.post.id, dk);
  const hx = L.hallX + 0.5;
  // trecho do ponto até o corredor, na ordem de quem sai dele
  const leg = (kind, dk) => {
    if (kind === 'office') return [[dk.seat.x + 0.5, dk.seat.y + 0.5], [dk.seat.x + 0.5, dk.aisle + 0.5], [hx, dk.aisle + 0.5]];
    if (kind === 'dc') return [[hx, -0.2], [hx, 0.7]];
    return [[hx, L.H + 0.6], [hx, L.H - 0.6]];
  };
  const live = new Set();
  for (const post of posts) {
    live.add(post.id);
    const cur = zoneOfPlace(place.get(post.id)), prev = prevPlace.get(post.id);
    prevPlace.set(post.id, cur);
    if (prev == null || prev === cur) continue;
    const dk = seatOf.get(post.id);
    if ((prev === 'office' || cur === 'office') && !dk) continue;
    const back = leg(cur, dk).slice().reverse();
    const w = walkers.get(post.id);
    const start = w ? [w.x, w.y] : leg(prev, dk)[0];
    const pts = (w ? [[hx, w.y]] : leg(prev, dk).slice(1)).concat(back);
    walkers.set(post.id, { post, to: cur, x: start[0], y: start[1], pts, phase: w ? w.phase : 0, speed: 1.9 + (hash(post.id) % 5) * 0.12, fx: 0, fy: 1 });
  }
  for (const id of [...prevPlace.keys()]) if (!live.has(id)) prevPlace.delete(id);
  for (const [id, w] of walkers) {
    if (!live.has(id)) { walkers.delete(id); continue; }
    let step = w.speed * dt;
    while (step > 0 && w.pts.length) {
      const [tx, ty] = w.pts[0], dx = tx - w.x, dy = ty - w.y, dist = Math.hypot(dx, dy);
      if (dist > 0.001) { w.fx = dx / dist; w.fy = dy / dist; }
      if (dist <= step) { w.x = tx; w.y = ty; w.pts.shift(); step -= dist; }
      else { w.x += (dx / dist) * step; w.y += (dy / dist) * step; step = 0; }
    }
    w.phase += dt * w.speed * 6;
    if (!w.pts.length) walkers.delete(id);
  }
}

export function drawOffice(canvas, state, snap, cam, opts, t) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) { canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const L = officeLayout(state), T = L.T, lvl = Math.max(1, Math.min(4, state.level || 1));
  const v = makeView({ room: { width: L.W, height: L.H } }, { ...cam, rot: 0 }, cssW, cssH);
  const { th, W, H } = v;
  const hits = [];
  const color = DCT.sim.company.color(state);
  const [sk1, sk2, night] = sky(state.time.hour);
  const dt = odoor.lastT ? Math.min(0.1, Math.max(0, (t - odoor.lastT) / 1000)) : 0; odoor.lastT = t;
  const paused = DCT.engine && DCT.engine.paused;
  const posts = (state.staff && state.staff.posts) || [];
  const place = new Map();
  for (const p of posts) place.set(p.id, staffPlace(state, p));
  updateWalkers(L, posts, place, paused ? 0 : dt);

  // Fundo
  const bg = ctx.createRadialGradient(cssW / 2, cssH * 0.45, 50, cssW / 2, cssH / 2, Math.max(cssW, cssH) * 0.8);
  bg.addColorStop(0, '#1d2430'); bg.addColorStop(1, '#0b0d11');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, cssW, cssH);

  // Laje
  const slab = th * 0.4;
  const c0 = v.PR(0, H), c1 = v.PR(W, H), c2 = v.PR(W, 0);
  poly(ctx, [c0, c1, [c1[0], c1[1] + slab], [c0[0], c0[1] + slab]], '#2b3441');
  poly(ctx, [c1, c2, [c2[0], c2[1] + slab], [c1[0], c1[1] + slab]], '#202731');

  // Paredes do fundo
  const wh = th * 3.2, [cA, cB] = WALLS[lvl];
  const wA = [v.PR(0, 0), v.PR(W, 0), v.PR(W, 0, wh), v.PR(0, 0, wh)];
  const wB = [v.PR(0, H), v.PR(0, 0), v.PR(0, 0, wh), v.PR(0, H, wh)];
  const gA = ctx.createLinearGradient(0, wA[2][1], 0, wA[1][1]); gA.addColorStop(0, cA[0]); gA.addColorStop(1, cA[1]);
  poly(ctx, wA, gA, 'rgba(255,255,255,.08)');
  const gB = ctx.createLinearGradient(0, wB[2][1], 0, wB[0][1]); gB.addColorStop(0, cB[0]); gB.addColorStop(1, cB[1]);
  poly(ctx, wB, gB, 'rgba(255,255,255,.08)');
  if (lvl === 4) { // faixa na cor da empresa ao longo das paredes
    ctx.strokeStyle = shade(color, 0.9); ctx.lineWidth = Math.max(2, th * 0.12);
    const a = v.PR(0, H, wh * 0.08), b = v.PR(0, 0, wh * 0.08), c = v.PR(W, 0, wh * 0.08);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke(); ctx.lineWidth = 1;
  }

  // Janelas com o céu da hora
  const winRanges = [[L.OX, L.OX + L.DW]];
  if (T.right) winRanges.push([L.R0, W]);
  if (!T.noc) winRanges.push([1, L.LW - 1]);
  for (const [x0, x1] of winRanges) {
    for (let x = x0; x < x1 - 0.5; x += 2) {
      onWall(ctx, v, 'A', x + 0.15, wh * 0.82, (Lp) => {
        const w = Lp * 1.7, h = wh * 0.55;
        const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, sk1); g.addColorStop(1, sk2);
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        // prédios da cidade
        ctx.fillStyle = night ? '#0d1424' : 'rgba(60,80,110,.55)';
        const hs = hash('w' + x);
        for (let k = 0; k < 4; k++) { const bw = w * 0.22, bh = h * (0.25 + ((hs >> (k * 3)) % 5) * 0.1); ctx.fillRect(k * w * 0.26, h - bh, bw, bh); }
        if (night) { ctx.fillStyle = 'rgba(255,214,120,.8)'; for (let k = 0; k < 9; k++) ctx.fillRect(((hs >> k) % 17) / 17 * w, h * (0.55 + ((hs >> (k + 2)) % 5) * 0.08), 1.5, 1.5); }
        ctx.strokeStyle = '#1b222c'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, w, h); ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke(); ctx.lineWidth = 1;
      });
    }
  }

  // Parede de telões do NOC (dados ao vivo)
  const openInc = state.incidents.filter((i) => i.status !== 'resolved').length;
  if (!kwHist.length || t - kwHist[kwHist.length - 1].t > 400) { kwHist.push({ t, v: snap.totalKW || 0 }); if (kwHist.length > 40) kwHist.shift(); }
  const alarm = openInc > 0;
  const blink = Math.floor(t / 500) % 2 === 0;
  const label = (w, h, text) => { ctx.fillStyle = '#8fb3ff'; ctx.font = '600 ' + Math.max(5, h * 0.09) + 'px Inter'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(text, 4, 3); };
  const screens = [
    (w, h) => { // racks
      const racks = state.floor.filter((f) => DCT.data.equipment[f.model].category === 'rack');
      const n = Math.max(1, racks.length), cols = Math.ceil(Math.sqrt(n * (w / h))), rows = Math.ceil(n / cols);
      const cw = (w - 8) / cols, ch = (h - 16) / rows;
      label(w, h, 'RACKS');
      racks.forEach((f, i) => {
        const tone = rackTone(state, snap, f.id);
        ctx.fillStyle = tone === 'red' ? (blink ? '#ef4444' : '#7f1d1d') : tone === 'amber' ? '#f59e0b' : '#22c55e';
        ctx.fillRect(4 + (i % cols) * cw + 1, 13 + Math.floor(i / cols) * ch + 1, cw - 2, ch - 2);
      });
    },
    (w, h) => { // energia
      label(w, h, 'ENERGIA kW');
      const mx = Math.max(1, ...kwHist.map((p) => p.v));
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.5; ctx.beginPath();
      kwHist.forEach((p, i) => { const x = 4 + (i / 39) * (w - 8), y = h - 4 - (p.v / mx) * (h - 22); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = '#e0f2fe'; ctx.font = '700 ' + Math.max(6, h * 0.16) + 'px Inter'; ctx.textAlign = 'right'; ctx.fillText(Math.round(snap.totalKW || 0) + '', w - 4, 3);
    },
    (w, h) => { // status
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (alarm) {
        ctx.fillStyle = blink ? 'rgba(239,68,68,.35)' : 'rgba(239,68,68,.12)'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fecaca'; ctx.font = '800 ' + Math.max(8, h * 0.36) + 'px Inter'; ctx.fillText(String(openInc), w / 2, h * 0.42);
        ctx.font = '600 ' + Math.max(5, h * 0.1) + 'px Inter'; ctx.fillText(openInc > 1 ? 'INCIDENTES' : 'INCIDENTE', w / 2, h * 0.78);
      } else {
        ctx.fillStyle = '#86efac'; ctx.font = '800 ' + Math.max(7, h * 0.22) + 'px Inter'; ctx.fillText('OK', w / 2, h * 0.42);
        ctx.font = '600 ' + Math.max(5, h * 0.1) + 'px Inter'; ctx.fillText('OPERAÇÃO NORMAL', w / 2, h * 0.75);
      }
    },
    (w, h) => { // clima da sala
      label(w, h, 'CLIMA DA SALA');
      const tc = snap.roomTemp || 0, hot = tc >= 27;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = hot ? '#fca5a5' : '#e0f2fe'; ctx.font = '800 ' + Math.max(8, h * 0.3) + 'px Inter';
      ctx.fillText(tc.toFixed(1).replace('.', ',') + ' °C', w / 2, h * 0.5);
      ctx.fillStyle = '#94a3b8'; ctx.font = '600 ' + Math.max(5, h * 0.1) + 'px Inter';
      ctx.fillText('PUE ' + (snap.pue || 0).toFixed(2).replace('.', ','), w / 2, h * 0.8);
    },
  ];
  const nS = T.screens, s0 = (L.LW - (nS * 2.05 - 0.15)) / 2;
  const order = nS === 2 ? [0, 2] : [0, 1, 2, 3];
  for (let i = 0; i < nS; i++) {
    const draw = screens[order[i]];
    onWall(ctx, v, 'A', s0 + i * 2.05, wh * 0.86, (Lp) => {
      const w = Lp * 1.9, h = wh * 0.5;
      ctx.fillStyle = '#05080f'; ctx.fillRect(-2, -2, w + 4, h + 4);
      ctx.fillStyle = '#0b1424'; ctx.fillRect(0, 0, w, h);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); draw(w, h); ctx.restore();
      if (alarm) { ctx.strokeStyle = blink ? '#ef4444' : '#7f1d1d'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, w, h); ctx.lineWidth = 1; }
    });
  }

  // Porta de crachá para a sala de servidores (no fim do corredor)
  let near = false;
  for (const w of walkers.values()) if (Math.abs(w.x - (L.hallX + 0.5)) < 0.6 && w.y < 1.5) near = true;
  if (near && !odoor.was) badgeBeep();
  odoor.was = near;
  odoor.o += ((near ? 1 : 0) - odoor.o) * Math.min(1, dt * 5);
  hits.push({ poly: drawBadgeDoor(ctx, v, L.hallX, odoor, t), door: true });

  // Recepção: logo grande na parede da esquerda
  onWall(ctx, v, 'B', H - 1.2, wh * 0.78, (Lp) => {
    const sz = th * (lvl === 4 ? 1.5 : lvl === 1 ? 0.9 : 1.3);
    rrect(ctx, 0, 0, sz, sz, 6); ctx.fillStyle = color; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 ' + sz * 0.55 + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((DCT.sim.company.name(state)[0] || 'D').toUpperCase(), sz / 2, sz / 2 + 1);
    ctx.fillStyle = '#f1f5f9'; ctx.textAlign = 'left'; ctx.font = '700 ' + th * (lvl === 1 ? 0.38 : 0.5) + 'px Inter';
    ctx.fillText(DCT.sim.company.name(state), sz + th * 0.35, sz * 0.4);
    const sl = state.company && state.company.slogan;
    if (sl && lvl > 1) { ctx.fillStyle = '#94a3b8'; ctx.font = '500 ' + th * 0.26 + 'px Inter'; ctx.fillText(sl, sz + th * 0.35, sz * 0.82); }
  });

  // Piso por zona
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const z = zoneOf(L, x, y), alt = (x + y) % 2 === 0;
      const pal = (lvl === 1 && FLOOR_L1[z]) || FLOOR[z];
      poly(ctx, [v.P(x, y), v.P(x + 1, y), v.P(x + 1, y + 1), v.P(x, y + 1)], pal[alt ? 0 : 1], 'rgba(15,18,24,.55)');
    }
  }
  // Tapete da recepção
  { const y0 = H - 4, pts = [v.P(1.2, y0 + 0.3), v.P(L.LW - 1.2, y0 + 0.3), v.P(L.LW - 1.2, H - 0.4), v.P(1.2, H - 0.4)]; poly(ctx, pts, shade(color.length === 7 ? color : '#4c8dff', 0.55)); }
  // Luz fria que sai da porta aberta
  if (odoor.o > 0.02) {
    const hx = L.hallX, g0 = v.P(hx + 0.1, 0), g1 = v.P(hx + 0.8, 0), q1 = v.P(hx + 0.95, 1.6), q0 = v.P(hx - 0.05, 1.6);
    const g = ctx.createLinearGradient(g0[0], g0[1], q0[0], q0[1]); g.addColorStop(0, 'rgba(96,165,250,' + 0.3 * odoor.o + ')'); g.addColorStop(1, 'rgba(96,165,250,0)');
    poly(ctx, [g0, g1, q1, q0], g);
  }
  // Luz ambiente
  { const fl = [v.PR(0, 0), v.PR(W, 0), v.PR(W, H), v.PR(0, H)], cc = v.PR(W / 2, H / 2);
    const rad = Math.hypot(fl[0][0] - fl[2][0], fl[0][1] - fl[2][1]) * 0.6;
    const lg = ctx.createRadialGradient(cc[0], cc[1], rad * 0.05, cc[0], cc[1], rad);
    lg.addColorStop(0, night ? 'rgba(255,230,190,.07)' : 'rgba(220,235,255,.1)'); lg.addColorStop(0.55, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(5,7,10,.35)');
    poly(ctx, fl, lg); }

  // Objetos (algoritmo do pintor)
  const items = [];
  const add = (x, y, fn, dz = 0) => items.push({ d: v.depth(x + 0.5, y + 0.5) + dz, fn });

  const hr24 = ((Math.floor(state.time.hour) % 24) + 24) % 24;
  const coffeeSpots = T.right
    ? [[L.R0 + 2, L.copaY + 1, -1], [L.R0 + 3, L.copaY + 2, 0], [L.R0 + 4, L.copaY + 3, 1], [L.R0 + 2, L.copaY + 3, 0.5]]
    : [[2, 1, -1], [4, 2, 1], [2, 3, 0.5]];
  let coffeeN = 0;
  for (const dk of L.desks) {
    add(dk.x, dk.y, () => drawDesk(ctx, v, dk, t));
    let who = dk.post && place.get(dk.post.id) === 'desk' && !walkers.has(dk.post.id) ? dk.post : null;
    // pausa para o café (uma hora a cada cinco, alternando entre as pessoas)
    if (who && (hr24 + (hash(who.id) % 5)) % 5 === 0 && coffeeN < coffeeSpots.length) {
      const [cx, cy, ang] = coffeeSpots[coffeeN++], person = who;
      add(cx, cy, () => {
        const foot = v.P(cx + 0.5, cy + 0.5, 0), ahead = v.P(cx + 0.5 + Math.cos(ang * 2) * 0.2, cy + 0.5 + Math.sin(ang * 2) * 0.2, 0);
        const r = drawPerson(ctx, { x: foot[0], y: foot[1], H: Math.max(16, th * 2.35), dir: [ahead[0] - foot[0], ahead[1] - foot[1]], look: lookFor(person.id, person.role), pose: 'stand', t, carry: 'mug' });
        hits.push({ poly: boxPoly(r.box), post: person, place: 'coffee' });
      });
      who = null;
    }
    add(dk.seat.x, dk.seat.y, () => {
      const r = drawSeat(ctx, v, dk, who, t);
      if (r && dk.post) { const w = walkers.get(dk.post.id); hits.push({ poly: r, post: dk.post, place: w ? 'walk-' + w.to : place.get(dk.post.id) }); }
    });
  }
  // Pessoas andando
  for (const w of walkers.values()) {
    items.push({ d: v.depth(w.x, w.y), fn: () => {
      const a = w.y < 0.7 ? (w.y + 0.2) / 0.9 : w.y > H - 0.6 ? (H + 0.6 - w.y) / 1.2 : 1;
      if (a <= 0.02) return;
      const foot = v.P(w.x, w.y, 0), ahead = v.P(w.x + w.fx * 0.3, w.y + w.fy * 0.3, 0);
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a));
      const r = drawPerson(ctx, { x: foot[0], y: foot[1], H: Math.max(16, th * 2.35), dir: [ahead[0] - foot[0], ahead[1] - foot[1]], look: lookFor(w.post.id, w.post.role), pose: 'walk', phase: w.phase, t });
      ctx.restore();
      hits.push({ poly: boxPoly(r.box), post: w.post, place: 'walk-' + w.to });
    } });
  }
  // Recepção: entregador com caixa nas horas seguintes a uma compra
  const inv = state.inventory.length;
  if (lastInv.n >= 0 && inv > lastInv.n) lastInv.at = state.time.hour;
  lastInv.n = inv;
  if (inv > 0 && state.time.hour - lastInv.at < 6) {
    const dx = 3, dy = H - 3;
    add(dx, dy, () => { const foot = v.P(dx + 0.5, dy + 0.5, 0), ahead = v.P(dx + 0.5, dy + 0.2, 0); drawPerson(ctx, { x: foot[0], y: foot[1], H: Math.max(16, th * 2.35), dir: [ahead[0] - foot[0], ahead[1] - foot[1]], look: lookFor('entregador' + Math.floor(lastInv.at), 'delivery'), pose: 'stand', t, carry: 'box' }); });
    for (const [bx, by] of [[5, H - 2], [5, H - 3]]) add(bx, by, () => box(ctx, v, bx, by, 0.2, th * 0.5, { left: '#9a6b3c', right: '#7d5530', top: '#b9834d' }));
  }
  // Recepção: comitiva do cliente esperando a visita guiada (ou voltando dela)
  { const V = state.visits, h = state.time.hour;
    const wait = V && V.pending && V.pending.at - h <= 2 ? V.pending : null;
    const back = !wait && V && V.last && h - V.last.at < 1 ? V.last : null;
    const who = wait || back;
    if (who) {
      const spots = [[1, H - 3, 0.2, -0.3], [2, H - 2, -0.25, -0.3], [1, H - 2, 0.3, -0.1]];
      spots.forEach(([sx, sy, fx, fy], i) => add(sx, sy, () => {
        const foot = v.P(sx + 0.5, sy + 0.5, 0), ahead = v.P(sx + 0.5 + fx, sy + 0.5 + fy, 0);
        const r = drawPerson(ctx, { x: foot[0], y: foot[1], H: Math.max(16, th * 2.35), dir: [ahead[0] - foot[0], ahead[1] - foot[1]], look: lookFor('vis' + who.client + i, i === 0 ? 'client' : 'visitor'), pose: 'stand', t, carry: i === 1 ? 'mug' : undefined });
        hits.push({ poly: boxPoly(r.box), post: { id: 'vis' + i, name: who.client, role: 'client', visitor: true }, place: wait ? 'visit-wait' : 'visit-done' });
      }));
    }
  }
  // Feriado: árvore de Natal na recepção
  const hol = DCT.sim.weather ? DCT.sim.weather.holiday(state) : null;
  if (hol && (hol.id === 'natal' || hol.id === 'reveillon')) add(0, H - 3, () => { const b = v.P(0.5, H - 2.5, 0); xmasTree(ctx, b[0], b[1], th * 3.2, t); });
  // Balcão da recepção e sofás
  const recN = lvl === 1 ? 2 : 3;
  for (let x = 2; x < 2 + recN; x++) add(x, H - 5, () => box(ctx, v, x, H - 5, 0.02, th * 1.05, { left: '#e5e7eb', right: '#c7cbd1', top: '#f8fafc' }));
  add(1, H - 5, () => box(ctx, v, 1, H - 5, 0.02, th * 1.05, { left: shade(color, 0.8), right: shade(color, 0.6), top: '#f8fafc' }));
  const sofas = lvl === 1 ? [2] : lvl === 4 ? [2, 3, 4, 5] : [2, 3];
  for (const x of sofas) add(x, H - 1, () => sofa(ctx, v, x, H - 1, lvl === 4 ? '#1e3a5f' : '#334155'));
  const plants = [[0, H - 1], [L.LW - 1, H - 6], [L.R0 - 1, 0]];
  if (T.right) plants.push([W - 1, 7]);
  if (lvl === 4) plants.push([L.LW - 1, H - 1], [W - 1, H - 1]);
  for (const [x, y] of plants) add(x, y, () => plant(ctx, v, x, y, t));
  // Copa: canto da sala no nível 1; coluna da direita depois
  if (T.right) {
    const cy = L.copaY;
    for (let x = L.R0 + 1; x <= L.R0 + 4; x++) add(x, cy, () => box(ctx, v, x, cy, 0.02, th * 1.0, { left: '#e5e7eb', right: '#cbd5e1', top: '#94a3b8' }));
    add(L.R0 + 1, cy, () => coffee(ctx, v, L.R0 + 1, cy, t), 0.01);
    add(L.R0 + 5, cy, () => box(ctx, v, L.R0 + 5, cy, 0.08, th * 2.1, { left: '#e2e8f0', right: '#cbd5e1', top: '#f8fafc' }));
    add(L.R0 + 3, cy + 3, () => roundTable(ctx, v, L.R0 + 3, cy + 3));
    for (const x of [L.R0 + 1, L.R0 + 2]) add(x, H - 1, () => sofa(ctx, v, x, H - 1, '#7c2d12'));
    if (lvl === 4) add(L.R0 + 7, cy + 2, () => poolTable(ctx, v, L.R0 + 6, cy + 2));
  } else {
    for (let x = 1; x <= 3; x++) add(x, 0, () => box(ctx, v, x, 0, 0.04, th * 1.0, { left: '#d6d3ce', right: '#bdb8b0', top: '#8b8680' }));
    add(1, 0, () => coffee(ctx, v, 1, 0, t), 0.01);
    add(4, 0, () => box(ctx, v, 4, 0, 0.12, th * 1.6, { left: '#e2e8f0', right: '#cbd5e1', top: '#f8fafc' }));
    add(3, 2, () => roundTable(ctx, v, 3, 2));
  }
  // Sala de reunião: mesa, cadeiras, clientes quando há propostas
  const M = L.meeting;
  if (M) {
    const mx0 = M.x0 + 2, mx1 = M.x1 - 2, my0 = 2, my1 = 4;
    for (let x = mx0; x <= mx1; x++) for (let y = my0; y <= my1; y++) add(x, y, () => box(ctx, v, x, y, 0, th * 0.72, { left: '#5b4636', right: '#4a3a2c', top: '#8a6a4f', edge: 'rgba(0,0,0,.08)' }));
    const chairs = [];
    for (let x = mx0; x <= mx1; x++) { chairs.push([x, my0 - 1, 1]); chairs.push([x, my1 + 1, -1]); }
    const clients = Math.min(chairs.length, (state.offers || []).length * 2);
    chairs.forEach(([x, y, f], i) => add(x, y, () => {
      const visitor = i < clients ? { role: 'client', id: 'c' + i } : null;
      drawSeat(ctx, v, { x, y: y + f, seat: { x, y }, face: f }, visitor, t);
    }));
    // Paredes de vidro
    for (let y = M.y0; y <= M.y1; y++) if (y !== 5) add(M.x0, y, () => glass(ctx, v, [M.x0, y], [M.x0, y + 1]), -0.4);
    for (let x = M.x0; x <= M.x1; x++) if (x !== M.x0 + 1) add(x, M.y1 + 1, () => glass(ctx, v, [x, M.y1 + 1], [x + 1, M.y1 + 1]), -0.4);
  }
  // Quadro branco com as metas e armário de troféus na área da equipe
  const by0 = L.desks.filter((d) => !d.noc).reduce((m, d) => Math.max(m, d.seat.y), 0) + 3;
  if (by0 + 1 < H) {
    const wb0 = L.OX + 1, tr0 = L.DW >= 8 ? L.OX + 5 : L.OX + 4;
    for (let x = wb0; x <= wb0 + 2; x++) add(x, by0, () => whiteboard(ctx, v, state, x, by0, x - wb0));
    for (let x = tr0; x <= tr0 + 1; x++) add(x, by0, () => trophies(ctx, v, state, x, by0, x - tr0, t));
    if (L.DW >= 8) add(L.OX + 7, by0, () => plant(ctx, v, L.OX + 7, by0, t));
  }
  items.sort((a, b) => a.d - b.d);
  for (const it of items) it.fn();
  // Feriado: varais de bandeirinhas / serpentinas sob o teto
  if (hol && (hol.id === 'junina' || hol.id === 'carnaval' || hol.id === 'independencia')) {
    const kind = hol.id === 'independencia' ? 'brasil' : hol.id;
    for (const y of [2.5, H / 2, H - 2.5]) bunting(ctx, v.P(0, y, th * 3.1), v.P(W, y, th * 3.1), t, kind, Math.max(5, th * 0.32));
  }

  // Etiquetas das zonas
  const tag = (x, y, text) => {
    const p = v.P(x, y);
    ctx.font = '600 11px Inter, system-ui'; const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = 'rgba(15,18,24,.78)'; rrect(ctx, p[0] - w / 2, p[1] - 10, w, 20, 10); ctx.fill();
    ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, p[0], p[1] + 0.5);
  };
  if (T.noc) tag(L.LW / 2, L.nocY + 0.3, 'NOC');
  else tag(L.LW / 2, H - 5.5, 'Copa');
  tag(L.OX + L.DW / 2, H - 0.6, 'Equipe'); tag(L.LW / 2, H - 0.4, 'Recepção');
  if (M) { tag((M.x0 + M.x1 + 1) / 2, M.y1 + 1.6, 'Reunião'); tag(L.R0 + 3.5, H - 0.4, 'Copa'); }

  return { hits, view: v, layout: L };
}

const boxPoly = (b) => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];

/** Porta de correr de acesso restrito, com leitor de crachá. Retorna o retângulo para o clique. */
function drawBadgeDoor(ctx, v, x, d, t) {
  const th = v.th, hh = th * 2.45, a = x + 0.12, b = x + 0.8;
  onWall(ctx, v, 'A', a, hh, (Lp) => {
    const w = Lp * (b - a), h = hh, o = d.o;
    // o que se vê pelo vão: a sala fria, com racks e LEDs
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0b1220'); g.addColorStop(1, '#111c30');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    if (o > 0.02) {
      for (let k = 0; k < 3; k++) {
        const rx = w * (0.06 + k * 0.32), rw = w * 0.26;
        ctx.fillStyle = '#18202e'; ctx.fillRect(rx, h * 0.16, rw, h * 0.84);
        for (let j = 0; j < 7; j++) { const on = (Math.floor(t / 140) + j * 3 + k * 5) % 7 > 1; ctx.fillStyle = on ? (j % 3 ? '#4ade80' : '#60a5fa') : '#14532d'; ctx.fillRect(rx + rw * 0.2, h * (0.24 + j * 0.1), 1.6, 1.6); }
      }
      ctx.fillStyle = 'rgba(96,165,250,' + 0.12 * o + ')'; ctx.fillRect(0, 0, w, h);
    }
    // folha que entra na parede
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
    ctx.translate(-w * o * 0.96, 0);
    ctx.fillStyle = '#3a4452'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(0, 0, w * 0.5, h);
    ctx.fillStyle = 'rgba(140,180,220,.3)'; ctx.fillRect(w * 0.3, h * 0.14, w * 0.4, h * 0.3);
    for (let k = 0; k < 6; k++) { ctx.fillStyle = k % 2 ? '#111827' : '#facc15'; ctx.fillRect(k * w / 6, h * 0.9, w / 6, h * 0.06); }
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(w * 0.82, h * 0.45, Math.max(1.5, w * 0.04), h * 0.16);
    ctx.restore();
    ctx.strokeStyle = '#161b23'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, w, h); ctx.lineWidth = 1;
    // placa
    const sh = th * 0.3;
    rrect(ctx, -w * 0.05, -sh - th * 0.1, w * 1.1, sh, 3); ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.fillStyle = '#e2e8f0'; ctx.font = '700 ' + sh * 0.5 + 'px Inter'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('DATA CENTER', w / 2, -sh / 2 - th * 0.1 + 0.5);
    // leitor de crachá
    const rx = w + Lp * 0.06, rw = Lp * 0.12, ry = h * 0.42, rh = th * 0.34;
    rrect(ctx, rx, ry, rw, rh, 2); ctx.fillStyle = '#1c232d'; ctx.fill(); ctx.strokeStyle = '#4b5668'; ctx.stroke();
    const ok = d.was || o > 0.1;
    ctx.fillStyle = ok ? '#4ade80' : Math.floor(t / 1200) % 2 ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(rx + rw * 0.25, ry + rh * 0.15, rw * 0.5, Math.max(1.2, rh * 0.1));
    if (ok) { ctx.fillStyle = 'rgba(74,222,128,.3)'; ctx.fillRect(rx - rw * 0.3, ry - rh * 0.2, rw * 1.6, rh * 0.6); }
  });
  const p0 = v.P(a, 0, 0), p1 = v.P(b, 0, 0), p2 = v.P(b, 0, hh);
  const xs = [p0[0], p1[0]], ys = [p0[1], p1[1], p2[1]];
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]];
}

/** Mesa de sinuca (dois pisos de largura) — só na sede. */
function poolTable(ctx, v, x, y) {
  const th = v.th, h = th * 0.68, x0 = x + 0.08, x1 = x + 1.92, y0 = y + 0.14, y1 = y + 0.86;
  poly(ctx, [v.P(x0, y1, 0), v.P(x1, y1, 0), v.P(x1, y1, h), v.P(x0, y1, h)], '#5b3a22', 'rgba(0,0,0,.3)');
  poly(ctx, [v.P(x1, y1, 0), v.P(x1, y0, 0), v.P(x1, y0, h), v.P(x1, y1, h)], '#46301b', 'rgba(0,0,0,.3)');
  poly(ctx, [v.P(x0, y0, h), v.P(x1, y0, h), v.P(x1, y1, h), v.P(x0, y1, h)], '#7c4a26');
  poly(ctx, [v.P(x0 + 0.1, y0 + 0.1, h), v.P(x1 - 0.1, y0 + 0.1, h), v.P(x1 - 0.1, y1 - 0.1, h), v.P(x0 + 0.1, y1 - 0.1, h)], '#15803d');
  for (const [bx, by, c] of [[0.5, 0.4, '#f8fafc'], [1.3, 0.5, '#facc15'], [1.4, 0.35, '#dc2626'], [1.5, 0.6, '#1d4ed8'], [1.2, 0.62, '#111827']]) {
    const p = v.P(x + bx, y + by, h); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(p[0], p[1] - th * 0.04, Math.max(1.2, th * 0.06), 0, Math.PI * 2); ctx.fill();
  }
  const lamp = v.P(x + 1, y + 0.5, th * 2.4); ctx.fillStyle = '#065f46'; ctx.beginPath(); ctx.ellipse(lamp[0], lamp[1], th * 0.6, th * 0.14, 0, 0, Math.PI * 2); ctx.fill();
  const top = v.P(x + 1, y + 0.5, th * 3.1); ctx.strokeStyle = '#334155'; ctx.beginPath(); ctx.moveTo(top[0], top[1]); ctx.lineTo(lamp[0], lamp[1]); ctx.stroke();
}

/* ---------- Mobília ---------- */
function drawDesk(ctx, v, dk, t) {
  const th = v.th, h = th * 0.72;
  box(ctx, v, dk.x, dk.y, 0.05, h, { left: '#6b5a48', right: '#584a3b', top: dk.noc ? '#334155' : '#c8b291', edge: 'rgba(0,0,0,.25)' });
  // monitor: tela voltada para a cadeira
  const yy = dk.face === -1 ? dk.y + 0.38 : dk.y + 0.62;
  const z0 = h + th * 0.05, z1 = h + th * 0.55;
  for (const [a, b] of dk.noc ? [[0.08, 0.48], [0.52, 0.92]] : [[0.22, 0.78]]) {
    const pl = [v.P(dk.x + a, yy, z0), v.P(dk.x + b, yy, z0), v.P(dk.x + b, yy, z1), v.P(dk.x + a, yy, z1)];
    const facingCam = dk.face === -1;
    poly(ctx, pl, facingCam ? '#0b1424' : '#1f2937', '#0a0d12');
    if (facingCam) {
      const inner = [lerp(pl[0], pl[3], 0.1), lerp(pl[1], pl[2], 0.1), lerp(pl[1], pl[2], 0.9), lerp(pl[0], pl[3], 0.9)];
      poly(ctx, inner, dk.noc ? 'rgba(34,197,94,.35)' : 'rgba(56,189,248,' + (0.35 + 0.08 * Math.sin(t / 700 + dk.x)) + ')');
      if (dk.noc) {
        ctx.strokeStyle = 'rgba(134,239,172,.8)'; ctx.lineWidth = 1;
        for (let k = 1; k < 4; k++) { const p0 = lerp(inner[0], inner[3], k / 4), p1 = lerp(inner[1], inner[2], k / 4), m = lerp(p0, p1, 0.3 + 0.5 * ((Math.floor(t / 300) + k) % 3) / 3); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(m[0], m[1]); ctx.stroke(); }
      }
    }
  }
  // caneca e teclado
  const kb = dk.face === -1 ? dk.y + 0.75 : dk.y + 0.25;
  poly(ctx, [v.P(dk.x + 0.3, kb - 0.08, h), v.P(dk.x + 0.7, kb - 0.08, h), v.P(dk.x + 0.7, kb + 0.08, h), v.P(dk.x + 0.3, kb + 0.08, h)], '#111827');
  const mug = v.P(dk.x + 0.85, kb, h);
  ctx.fillStyle = ['#ef4444', '#f8fafc', '#facc15', '#22c55e'][hash(String(dk.x * 31 + dk.y)) % 4];
  ctx.fillRect(mug[0] - th * 0.06, mug[1] - th * 0.18, th * 0.12, th * 0.16);
}

/** Cadeira e, se houver, a pessoa sentada digitando. Retorna a silhueta para o hover. */
function drawSeat(ctx, v, dk, who, t) {
  const th = v.th, sx = dk.seat.x + 0.5, sy = dk.seat.y + 0.5 - dk.face * 0.1;
  const seatZ = th * 0.45;
  // assento
  const s = 0.22, c = [[sx - s, sy - s], [sx + s, sy - s], [sx + s, sy + s], [sx - s, sy + s]].map((p) => v.P(p[0], p[1], seatZ));
  poly(ctx, c, '#1f2937', '#0b0f15');
  const base = v.P(sx, sy, 0), top = v.P(sx, sy, seatZ);
  ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(1.5, th * 0.07); ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]); ctx.stroke(); ctx.lineWidth = 1;
  // encosto (do lado oposto à mesa)
  const by = sy - dk.face * 0.22;
  const back = [v.P(sx - s, by, seatZ), v.P(sx + s, by, seatZ), v.P(sx + s, by, seatZ + th * 0.75), v.P(sx - s, by, seatZ + th * 0.75)];
  const drawBack = () => poly(ctx, back, '#273244', '#0b0f15');
  if (dk.face === 1) drawBack(); // encosto atrás da pessoa (longe da câmera)
  let sil = null;
  if (who) {
    const foot = v.P(sx, sy + dk.face * 0.12, 0), ahead = v.P(sx, sy + dk.face * 0.3, 0);
    const r = drawPerson(ctx, { x: foot[0], y: foot[1], H: Math.max(16, th * 2.35), dir: [ahead[0] - foot[0], ahead[1] - foot[1]], look: lookFor(who.id, who.role), pose: 'sit', seatH: seatZ + th * 0.08, t });
    sil = [[r.box[0], r.box[1]], [r.box[2], r.box[1]], [r.box[2], r.box[3]], [r.box[0], r.box[3]]];
  }
  if (dk.face === -1) drawBack();
  if (!sil) sil = [[top[0] - th * 0.4, top[1] - th * 0.9], [top[0] + th * 0.4, top[1] - th * 0.9], [top[0] + th * 0.4, base[1]], [top[0] - th * 0.4, base[1]]];
  return sil;
}

function sofa(ctx, v, x, y, col) {
  const th = v.th;
  box(ctx, v, x, y, 0.08, th * 0.45, { left: shade(col, 0.9), right: shade(col, 0.7), top: shade(col, 1.15) });
  const back = [v.P(x + 0.08, y + 0.85, th * 0.45), v.P(x + 0.92, y + 0.85, th * 0.45), v.P(x + 0.92, y + 0.85, th * 0.95), v.P(x + 0.08, y + 0.85, th * 0.95)];
  poly(ctx, back, shade(col, 0.8), 'rgba(0,0,0,.3)');
}
function plant(ctx, v, x, y, t) {
  const th = v.th;
  box(ctx, v, x, y, 0.3, th * 0.45, { left: '#9a5b3c', right: '#7c4a31', top: '#3b2a1e' });
  const c = v.P(x + 0.5, y + 0.5, th * 0.45);
  const sway = Math.sin(t / 1300 + x) * th * 0.04;
  for (const [dx, dy, r, col] of [[0, -0.9, 0.42, '#15803d'], [-0.28, -0.55, 0.34, '#16a34a'], [0.3, -0.6, 0.34, '#22c55e'], [0, -1.3, 0.3, '#22c55e']]) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(c[0] + dx * th + sway, c[1] + dy * th, r * th, 0, Math.PI * 2); ctx.fill();
  }
}
function glass(ctx, v, a, b) {
  const th = v.th, h = th * 2.6;
  const pts = [v.P(a[0], a[1], 0), v.P(b[0], b[1], 0), v.P(b[0], b[1], h), v.P(a[0], a[1], h)];
  poly(ctx, pts, 'rgba(160,200,255,.12)', 'rgba(200,225,255,.45)');
  const m1 = lerp(pts[3], pts[2], 0.15), m2 = lerp(pts[0], pts[1], 0.45);
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.moveTo(m1[0], m1[1]); ctx.lineTo(m2[0], m2[1] - h * 0.3); ctx.stroke();
}
function coffee(ctx, v, x, y, t) {
  const th = v.th;
  const b = v.P(x + 0.5, y + 0.5, th * 1.0);
  ctx.fillStyle = '#111827'; rrect(ctx, b[0] - th * 0.25, b[1] - th * 0.6, th * 0.5, th * 0.6, 3); ctx.fill();
  ctx.fillStyle = Math.floor(t / 800) % 2 ? '#22c55e' : '#14532d'; ctx.fillRect(b[0] + th * 0.1, b[1] - th * 0.5, 2, 2);
  for (let k = 0; k < 3; k++) { const ph = ((t / 1600) + k / 3) % 1; ctx.fillStyle = 'rgba(226,232,240,' + (0.35 * (1 - ph)) + ')'; ctx.beginPath(); ctx.arc(b[0] + Math.sin(ph * 6 + k) * 2, b[1] - th * 0.7 - ph * th * 0.8, th * 0.07 * (1 + ph), 0, Math.PI * 2); ctx.fill(); }
}
function roundTable(ctx, v, x, y) {
  const th = v.th, c = v.P(x + 0.5, y + 0.5, th * 0.7), base = v.P(x + 0.5, y + 0.5, 0);
  ctx.strokeStyle = '#334155'; ctx.lineWidth = Math.max(2, th * 0.1); ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(c[0], c[1]); ctx.stroke(); ctx.lineWidth = 1;
  ctx.fillStyle = '#f1f5f9'; ctx.beginPath(); ctx.ellipse(c[0], c[1], th * 0.75, th * 0.38, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#94a3b8'; ctx.stroke();
}

/** Quadro branco em pé com as próximas metas (os objetivos do jogo). */
function whiteboard(ctx, v, state, x, y, part) {
  const th = v.th, z0 = th * 0.7, z1 = th * 2.3, yy = y + 0.5;
  const pl = [v.P(x, yy, z0), v.P(x + 1, yy, z0), v.P(x + 1, yy, z1), v.P(x, yy, z1)];
  poly(ctx, pl, '#f8fafc', '#94a3b8');
  if (part !== 1) { const a = v.P(x + (part === 0 ? 0.08 : 0.92), yy, 0), b = v.P(x + (part === 0 ? 0.08 : 0.92), yy, z0); ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.lineWidth = 1; }
  if (part !== 2) return;
  x -= 2; // texto escrito à mão sobre os três painéis (desenhado com o último, por cima)
  const LIST = DCT.sim.objectives.LIST, done = state.objectives.done;
  const next = LIST.filter((o) => !done.includes(o.id)).slice(0, 3);
  const p0 = v.P(x, yy, z1), p1 = v.P(x + 1, yy, z1), len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  ctx.save(); ctx.transform((p1[0] - p0[0]) / len, (p1[1] - p0[1]) / len, 0, 1, p0[0], p0[1]);
  ctx.beginPath(); ctx.rect(0, 0, len * 3, z1 - z0); ctx.clip();
  ctx.fillStyle = '#1d4ed8'; ctx.font = '700 ' + Math.max(5, th * 0.24) + 'px "Segoe Print", "Comic Sans MS", cursive'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('METAS', th * 0.2, th * 0.12);
  ctx.font = '500 ' + Math.max(4, th * 0.17) + 'px "Segoe Print", "Comic Sans MS", cursive';
  next.forEach((o, i) => { ctx.fillStyle = ['#111827', '#b91c1c', '#15803d'][i]; ctx.fillText('□ ' + (o.text.length > 40 ? o.text.slice(0, 39) + '…' : o.text), th * 0.2, th * (0.5 + i * 0.32)); });
  if (!next.length) { ctx.fillStyle = '#15803d'; ctx.fillText('Tudo concluído!', th * 0.2, th * 0.5); }
  ctx.restore();
}

/** Armário de troféus: um troféu por marco (objetivos concluídos e nível). */
function trophies(ctx, v, state, x, y, part, t) {
  const th = v.th;
  const B = box(ctx, v, x, y, 0.08, th * 1.9, { left: '#3f2e22', right: '#33261c', top: '#5b4332' });
  const n = Math.min(8, state.objectives.done.length + (state.level || 1) - 1);
  const mine = part === 0 ? Math.min(4, n) : Math.max(0, n - 4);
  for (let k = 0; k < 4; k++) {
    for (const sh of [0.3, 0.68]) {
      const idx = k + (sh > 0.5 ? 0 : 2) * 0;
      if (idx >= mine || (sh > 0.5 && k >= 2) || (sh < 0.5 && k >= 2 && mine <= 2)) continue;
      const p = B.front(0.2 + (k % 2) * 0.5, sh + (k >= 2 ? 0 : 0));
      ctx.fillStyle = k % 2 ? '#d1d5db' : '#facc15';
      ctx.beginPath(); ctx.moveTo(p[0] - th * 0.12, p[1] - th * 0.3); ctx.lineTo(p[0] + th * 0.12, p[1] - th * 0.3); ctx.lineTo(p[0] + th * 0.05, p[1] - th * 0.1); ctx.lineTo(p[0] - th * 0.05, p[1] - th * 0.1); ctx.closePath(); ctx.fill();
      ctx.fillRect(p[0] - th * 0.025, p[1] - th * 0.1, th * 0.05, th * 0.08); ctx.fillRect(p[0] - th * 0.09, p[1] - th * 0.03, th * 0.18, th * 0.04);
      if (Math.floor(t / 900 + k) % 5 === 0) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(p[0] - th * 0.06, p[1] - th * 0.26, 1.5, 1.5); }
    }
  }
}

/** Câmera que enquadra o escritório inteiro. */
export function fitOffice(state, cssW, cssH) {
  const L = officeLayout(state);
  const TH = 26;
  const isoW = (L.W + L.H) * TH, isoH = ((L.W + L.H) * TH) / 2 + TH * 5;
  const zoom = Math.max(0.35, Math.min(2.4, Math.min((cssW * 0.92) / isoW, (cssH * 0.9) / isoH)));
  return { zoom, px: 0, py: TH * zoom * 0.6, rot: 0, key: L.W + 'x' + L.H };
}

export function pickPerson(hits, X, Y) {
  for (let i = hits.length - 1; i >= 0; i--) {
    const p = hits[i].poly;
    if (X >= p[0][0] && X <= p[1][0] && Y >= p[0][1] && Y <= p[2][1]) return hits[i];
  }
  return null;
}
