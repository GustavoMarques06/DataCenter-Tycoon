/**
 * Pessoas desenhadas em Canvas 2D (sala de servidores e escritório).
 * Aparência estável por id (cabelo, pele, altura, óculos, barba...) e roupa
 * pelo papel: suporte de polo, sistemas de moletom, facilities de macacão com
 * colete e capacete, segurança, limpeza, cliente de terno, entregador.
 */
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

export const SKIN = ['#f3d1b5', '#e8b98f', '#d9a074', '#c68642', '#a86b3c', '#8d5524', '#6b3e1f', '#f6dcc6'];
const HAIR = ['#1a120c', '#2b1d14', '#4a3222', '#6b4423', '#8a5a2b', '#c9a26b', '#d9c19a', '#0f0f0f', '#5a5a5a', '#a0522d'];
const STYLES = ['short', 'short', 'side', 'buzz', 'long', 'ponytail', 'bun', 'curly', 'bald', 'long', 'bob'];
const PANTS = ['#2b3f63', '#1f2a44', '#3b4a63', '#2d2d2d', '#5b4a3a', '#3f3f46'];
const SHOES = ['#141414', '#141414', '#f1f5f9', '#6b4423', '#334155'];

const OUTFIT = {
  tech: { shirt: '#2f6fdb', dark: '#1e4fa8', collar: '#18407f', sleeve: 'short' },
  net: { shirt: '#16a34a', dark: '#0f7a35', collar: '#0b5c28', sleeve: 'short' },
  sys: { shirt: '#7c5ce0', dark: '#5b3fc0', sleeve: 'long', hoodie: true },
  fac: { shirt: '#ea6a12', dark: '#b8540c', sleeve: 'long', pants: '#c2560c', helmet: '#facc15', vest: true },
  security: { shirt: '#1f2937', dark: '#111827', sleeve: 'short', pants: '#111827', cap: '#0b0f17', patch: '#facc15' },
  cleaner: { shirt: '#0d9488', dark: '#0f766e', sleeve: 'short', pants: '#115e59', noBadge: true },
  client: { shirt: '#273244', dark: '#1a2230', sleeve: 'long', pants: '#273244', tie: '#b91c1c', inner: '#e5e7eb', badge: '#f59e0b' },
  guide: { shirt: '#e2e8f0', dark: '#cbd5e1', sleeve: 'long', pants: '#1f2a44' },
  visitor: { shirt: '#64748b', dark: '#475569', sleeve: 'long', badge: '#f59e0b' },
  delivery: { shirt: '#8a4b14', dark: '#6b390f', sleeve: 'short', pants: '#6b390f', cap: '#6b390f', noBadge: true },
};

const cache = new Map();
/** Aparência estável da pessoa (mesmo id → mesma pessoa em qualquer tela). */
export function lookFor(id, role) {
  const key = id + '|' + role;
  if (cache.has(key)) return cache.get(key);
  const h = hash(id), r = (n, s) => (h >>> s) % n;
  const o = OUTFIT[role] || OUTFIT.tech;
  let style = STYLES[r(STYLES.length, 6)];
  if (o.helmet || o.cap) style = style === 'long' || style === 'ponytail' ? 'ponytail' : 'short';
  const lk = {
    ...o, role, style,
    skin: SKIN[r(SKIN.length, 0)], hair: HAIR[r(HAIR.length, 3)],
    pants: o.pants || PANTS[r(PANTS.length, 10)], shoes: SHOES[r(SHOES.length, 13)],
    glasses: r(5, 16) === 0, beard: !['long', 'ponytail', 'bun', 'bob'].includes(style) && r(4, 19) === 0,
    build: 0.92 + r(5, 21) * 0.04, height: 0.93 + r(7, 24) * 0.02, seed: h,
  };
  cache.set(key, lk);
  return lk;
}

const norm = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
function limb(ctx, a, b, c, w, col) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
}
function dk(hex, f) {
  const n = parseInt(hex.slice(1), 16), c = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/**
 * Desenha uma pessoa com os pés em (x, y).
 * o: { x, y, H (altura em px), dir (vetor de tela para onde olha), look, pose: 'walk'|'stand'|'work'|'sit', phase, t, seatH, carry }
 * Retorna { top: [x,y] da cabeça, box: [x0,y0,x1,y1] } para balões e hover.
 */
export function drawPerson(ctx, o) {
  const k = o.look, U = o.H * k.height, t = o.t || 0;
  const d = norm(o.dir || [0, 1]);
  const front = d[1] > -0.12;
  const pose = o.pose || 'stand';
  const sit = pose === 'sit', walk = pose === 'walk';
  const sw = walk ? Math.sin(o.phase || 0) : 0;
  const x = o.x, y = o.y;
  const side = Math.abs(d[0]) > 0.75; // de perfil
  const bob = walk ? Math.abs(Math.cos(o.phase || 0)) * U * 0.018 : 0;
  const hipY = (sit ? y - o.seatH : y - U * 0.5) - bob;
  const shY = hipY - U * 0.31;
  const hr = U * 0.07;
  const headY = shY - U * 0.03 - hr;
  const sW = U * 0.125 * k.build * (side ? 0.72 : 1), wW = U * 0.095 * k.build * (side ? 0.75 : 1);
  const legW = Math.max(1.4, U * 0.075), armW = Math.max(1.2, U * 0.058);

  // Sombra
  if (!sit) { ctx.fillStyle = 'rgba(5,7,10,.38)'; ctx.beginPath(); ctx.ellipse(x, y, U * 0.17, U * 0.075, 0, 0, Math.PI * 2); ctx.fill(); }

  // Cabelo comprido atrás do corpo
  if ((k.style === 'long' || k.style === 'bob') && !k.helmet) {
    ctx.fillStyle = k.hair;
    const len = k.style === 'long' ? U * 0.16 : U * 0.07;
    ctx.beginPath(); ctx.ellipse(x, headY + hr * 0.4 + len * 0.3, hr * 1.1, hr * 0.7 + len * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Pernas
  const legs = [];
  for (const s of [-1, 1]) {
    const hx = x + s * U * 0.045 * (side ? 0.4 : 1), hp = [hx, hipY];
    if (sit) {
      const knee = [hx + d[0] * U * 0.2, hipY + d[1] * U * 0.2 + U * 0.01];
      const foot = [knee[0] + d[0] * U * 0.03, y - U * 0.01];
      legs.push([hp, knee, foot]);
    } else {
      const st = sw * s * U * 0.11;
      const foot = [hx + d[0] * st, y + d[1] * st * 0.6];
      const knee = [(hx + foot[0]) / 2 + d[0] * U * 0.025 * Math.abs(sw), (hipY + foot[1]) / 2 + (walk ? -U * 0.01 : 0)];
      legs.push([hp, knee, foot]);
    }
  }
  legs.sort((a, b) => a[2][1] - b[2][1]);
  for (const [hp, kn, ft] of legs) {
    limb(ctx, hp, kn, ft, legW, k.pants);
    ctx.fillStyle = k.shoes; ctx.beginPath(); ctx.ellipse(ft[0] + d[0] * U * 0.02, ft[1], U * 0.045, U * 0.024, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Braços: pontos
  const handFor = (s) => {
    const sh = [x + s * (sW - armW * 0.3), shY + U * 0.025];
    let hand;
    if (pose === 'work') { const m = Math.sin(t / 140 + s) * U * 0.02; hand = [sh[0] + d[0] * U * 0.2 - s * U * 0.03, sh[1] + U * 0.13 + d[1] * U * 0.18 + m]; }
    else if (sit) { const m = Math.sin(t / 85 + s * 2 + (k.seed % 7)) * U * 0.012; hand = [sh[0] + d[0] * U * 0.19 - s * U * 0.04, sh[1] + U * 0.2 + d[1] * U * 0.16 + m]; }
    else if (o.carry) hand = [sh[0] + d[0] * U * 0.12 - s * U * 0.05, sh[1] + U * 0.17];
    else { const swing = -sw * s * U * 0.09; hand = [sh[0] + s * U * 0.015 + d[0] * swing, sh[1] + U * 0.3 + d[1] * swing * 0.5]; }
    const el = [(sh[0] + hand[0]) / 2 + s * U * 0.02, (sh[1] + hand[1]) / 2 + U * 0.01];
    return [sh, el, hand];
  };
  const drawArm = (s) => {
    const [sh, el, hand] = handFor(s);
    const sleeve = k.sleeve === 'long' || k.vest || k.hoodie ? k.dark : k.dark;
    if (k.sleeve === 'short') { limb(ctx, sh, el, el, armW * 1.15, sleeve); limb(ctx, el, el, hand, armW * 0.85, k.skin); }
    else limb(ctx, sh, el, hand, armW, sleeve);
    ctx.fillStyle = k.skin; ctx.beginPath(); ctx.arc(hand[0], hand[1], armW * 0.55, 0, Math.PI * 2); ctx.fill();
    return hand;
  };
  // braço de trás (sob o tronco) quando de perfil ou de costas
  const backS = d[0] >= 0 ? -1 : 1;
  if (side || !front) drawArm(backS);

  // Tronco
  ctx.fillStyle = k.shirt;
  ctx.beginPath();
  ctx.moveTo(x - wW, hipY + U * 0.01); ctx.lineTo(x + wW, hipY + U * 0.01);
  ctx.quadraticCurveTo(x + sW * 1.02, hipY - U * 0.15, x + sW, shY + U * 0.04);
  ctx.quadraticCurveTo(x + sW * 0.95, shY - U * 0.005, x + sW * 0.55, shY - U * 0.01);
  ctx.lineTo(x - sW * 0.55, shY - U * 0.01);
  ctx.quadraticCurveTo(x - sW * 0.95, shY - U * 0.005, x - sW, shY + U * 0.04);
  ctx.quadraticCurveTo(x - sW * 1.02, hipY - U * 0.15, x - wW, hipY + U * 0.01);
  ctx.closePath(); ctx.fill();
  // sombreamento (luz vindo da esquerda)
  ctx.save(); ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,.16)'; ctx.fillRect(x + sW * 0.15, shY - U * 0.05, sW * 2, U * 0.4);
  ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(x - sW, shY - U * 0.05, sW * 0.5, U * 0.4);
  if (k.vest) { // colete refletivo
    ctx.fillStyle = 'rgba(214,255,64,.9)';
    ctx.fillRect(x - sW, shY + U * 0.17, sW * 2, U * 0.028); ctx.fillRect(x - sW, shY + U * 0.23, sW * 2, U * 0.028);
    if (front) { ctx.fillRect(x - sW * 0.55, shY, U * 0.025, U * 0.18); ctx.fillRect(x + sW * 0.55 - U * 0.025, shY, U * 0.025, U * 0.18); }
  }
  if (front && k.inner) { // terno: camisa e gravata
    ctx.fillStyle = k.inner; ctx.beginPath(); ctx.moveTo(x - sW * 0.32, shY - U * 0.01); ctx.lineTo(x + sW * 0.32, shY - U * 0.01); ctx.lineTo(x, shY + U * 0.17); ctx.closePath(); ctx.fill();
    ctx.fillStyle = k.tie; ctx.beginPath(); ctx.moveTo(x - U * 0.012, shY + U * 0.01); ctx.lineTo(x + U * 0.012, shY + U * 0.01); ctx.lineTo(x + U * 0.02, shY + U * 0.15); ctx.lineTo(x, shY + U * 0.18); ctx.lineTo(x - U * 0.02, shY + U * 0.15); ctx.closePath(); ctx.fill();
  }
  if (front && k.collar) { ctx.fillStyle = k.collar; ctx.beginPath(); ctx.moveTo(x - sW * 0.42, shY - U * 0.01); ctx.lineTo(x, shY + U * 0.06); ctx.lineTo(x + sW * 0.42, shY - U * 0.01); ctx.lineTo(x + sW * 0.2, shY + U * 0.035); ctx.lineTo(x, shY + U * 0.085); ctx.lineTo(x - sW * 0.2, shY + U * 0.035); ctx.closePath(); ctx.fill(); }
  if (front && k.hoodie) { ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = Math.max(0.8, U * 0.01); ctx.beginPath(); ctx.moveTo(x - U * 0.02, shY + U * 0.02); ctx.lineTo(x - U * 0.025, shY + U * 0.1); ctx.moveTo(x + U * 0.02, shY + U * 0.02); ctx.lineTo(x + U * 0.025, shY + U * 0.1); ctx.stroke(); ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(x - sW * 0.6, hipY - U * 0.1, sW * 1.2, U * 0.07); }
  if (k.patch) { ctx.fillStyle = k.patch; ctx.fillRect(x - sW * 0.75, shY + U * 0.05, U * 0.035, U * 0.03); }
  if (!k.hoodie) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x - wW, hipY - U * 0.012, wW * 2, U * 0.02); } // cinto
  ctx.restore();
  // capuz do moletom (atrás do pescoço)
  if (k.hoodie) { ctx.fillStyle = k.dark; ctx.beginPath(); ctx.ellipse(x, shY + U * 0.005, sW * 0.6, U * 0.035, 0, 0, Math.PI * 2); ctx.fill(); }
  // crachá no cordão
  if (front && !k.noBadge && !side) {
    ctx.strokeStyle = k.badge || '#2563eb'; ctx.lineWidth = Math.max(0.7, U * 0.008);
    ctx.beginPath(); ctx.moveTo(x - U * 0.04, shY); ctx.lineTo(x, shY + U * 0.12); ctx.lineTo(x + U * 0.04, shY); ctx.stroke();
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(x - U * 0.025, shY + U * 0.12, U * 0.05, U * 0.065);
    ctx.fillStyle = k.badge || '#2563eb'; ctx.fillRect(x - U * 0.025, shY + U * 0.12, U * 0.05, U * 0.015);
  }

  // Pescoço e cabeça
  ctx.fillStyle = dk(k.skin, 0.88); ctx.fillRect(x - U * 0.028, shY - U * 0.035, U * 0.056, U * 0.045);
  const hx = x + (side ? d[0] * hr * 0.15 : 0);
  ctx.fillStyle = k.skin; ctx.beginPath(); ctx.ellipse(hx, headY, hr * 0.9, hr, 0, 0, Math.PI * 2); ctx.fill();
  if (front && !side) { ctx.beginPath(); ctx.arc(hx - hr * 0.92, headY + hr * 0.1, hr * 0.2, 0, Math.PI * 2); ctx.arc(hx + hr * 0.92, headY + hr * 0.1, hr * 0.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(hx + hr * 0.35, headY + hr * 0.1, hr * 0.5, hr * 0.85, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();

  // Rosto
  if (front) {
    const ex = side ? d[0] * hr * 0.45 : 0, sp = side ? hr * 0.18 : hr * 0.36, ey = headY + hr * 0.05;
    const blink = ((t / 97 + (k.seed % 50)) % 70) < 1.2;
    ctx.fillStyle = '#1b1b1b';
    for (const s of side ? [1] : [-1, 1]) {
      const exx = hx + ex + s * sp;
      if (blink) ctx.fillRect(exx - hr * 0.12, ey, hr * 0.24, Math.max(0.6, hr * 0.06));
      else { ctx.beginPath(); ctx.arc(exx, ey, Math.max(0.7, hr * 0.11), 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.strokeStyle = dk(k.hair, 1.1); ctx.lineWidth = Math.max(0.6, hr * 0.08);
    for (const s of side ? [1] : [-1, 1]) { const bx = hx + ex + s * sp; ctx.beginPath(); ctx.moveTo(bx - hr * 0.14, ey - hr * 0.24); ctx.lineTo(bx + hr * 0.14, ey - hr * 0.27); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(120,40,40,.7)'; ctx.lineWidth = Math.max(0.6, hr * 0.07);
    ctx.beginPath(); ctx.moveTo(hx + ex - hr * 0.17, headY + hr * 0.5); ctx.quadraticCurveTo(hx + ex, headY + hr * 0.6, hx + ex + hr * 0.17, headY + hr * 0.5); ctx.stroke();
    if (k.beard) { ctx.fillStyle = k.hair; ctx.beginPath(); ctx.ellipse(hx + ex * 0.5, headY + hr * 0.6, hr * 0.65, hr * 0.38, 0, 0, Math.PI); ctx.fill(); }
    if (k.glasses) {
      ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(0.7, hr * 0.09);
      for (const s of side ? [1] : [-1, 1]) { ctx.beginPath(); ctx.arc(hx + ex + s * sp, ey, hr * 0.2, 0, Math.PI * 2); ctx.stroke(); }
      if (!side) { ctx.beginPath(); ctx.moveTo(hx - sp + hr * 0.2, ey); ctx.lineTo(hx + sp - hr * 0.2, ey); ctx.stroke(); }
    }
  }

  // Cabelo / boné / capacete
  ctx.fillStyle = k.hair;
  if (k.helmet) {
    ctx.fillStyle = k.helmet; ctx.beginPath(); ctx.ellipse(hx, headY - hr * 0.2, hr * 1.08, hr * 0.95, 0, Math.PI, 0); ctx.fill();
    ctx.fillRect(hx - hr * 1.3, headY - hr * 0.25, hr * 2.6, Math.max(1, hr * 0.22));
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(hx - hr * 0.1, headY - hr * 1.05, hr * 0.2, hr * 0.8);
  } else if (k.cap) {
    ctx.fillStyle = k.cap; ctx.beginPath(); ctx.ellipse(hx, headY - hr * 0.25, hr * 1.0, hr * 0.85, 0, Math.PI, 0); ctx.fill();
    ctx.beginPath(); ctx.ellipse(hx + d[0] * hr * 0.7, headY - hr * 0.25 + (front ? hr * 0.08 : -hr * 0.05), hr * 0.85, hr * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    if (k.patch) { ctx.fillStyle = k.patch; ctx.fillRect(hx - hr * 0.15, headY - hr * 0.75, hr * 0.3, hr * 0.2); }
  } else if (!front) {
    if (k.style === 'bald') { ctx.fillStyle = dk(k.skin, 0.95); }
    else if (k.style === 'buzz') ctx.fillStyle = dk(k.skin, 0.6);
    ctx.beginPath(); ctx.ellipse(hx, headY - hr * 0.05, hr * 0.95, hr * 1.02, 0, 0, Math.PI * 2); ctx.fill();
    if (k.style === 'ponytail') { ctx.fillStyle = k.hair; ctx.beginPath(); ctx.ellipse(hx, headY + hr * 1.0, hr * 0.28, hr * 0.6, 0, 0, Math.PI * 2); ctx.fill(); }
    if (k.style === 'bun') { ctx.fillStyle = k.hair; ctx.beginPath(); ctx.arc(hx, headY - hr * 0.6, hr * 0.42, 0, Math.PI * 2); ctx.fill(); }
  } else {
    const st = k.style;
    if (st === 'bald') { ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(hx - hr * 0.3, headY - hr * 0.55, hr * 0.2, 0, Math.PI * 2); ctx.fill(); }
    else if (st === 'buzz') { ctx.fillStyle = dk(k.hair, 1); ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.ellipse(hx, headY - hr * 0.3, hr * 0.92, hr * 0.72, 0, Math.PI * 1.02, -0.02); ctx.fill(); ctx.globalAlpha = 1; }
    else if (st === 'curly') { for (let i = 0; i < 7; i++) { const a = Math.PI * (1.05 + i * 0.15); ctx.beginPath(); ctx.arc(hx + Math.cos(a) * hr * 0.85, headY - hr * 0.15 + Math.sin(a) * hr * 0.85, hr * 0.33, 0, Math.PI * 2); ctx.fill(); } }
    else {
      ctx.beginPath(); ctx.ellipse(hx, headY - hr * 0.28, hr * 1.0, hr * 0.8, 0, Math.PI * 1.0, 0); ctx.fill();
      // franja
      ctx.beginPath();
      if (st === 'side') { ctx.moveTo(hx - hr * 0.95, headY - hr * 0.3); ctx.quadraticCurveTo(hx + hr * 0.2, headY - hr * 0.35, hx + hr * 0.95, headY - hr * 0.05); ctx.lineTo(hx + hr * 0.95, headY - hr * 0.5); ctx.closePath(); }
      else { ctx.ellipse(hx, headY - hr * 0.42, hr * 0.92, hr * 0.32, 0, 0, Math.PI); }
      ctx.fill();
      if (st === 'long' || st === 'bob') { ctx.fillRect(hx - hr * 1.02, headY - hr * 0.35, hr * 0.28, hr * (st === 'long' ? 1.8 : 1.15)); ctx.fillRect(hx + hr * 0.74, headY - hr * 0.35, hr * 0.28, hr * (st === 'long' ? 1.8 : 1.15)); }
      if (st === 'bun') { ctx.beginPath(); ctx.arc(hx, headY - hr * 1.05, hr * 0.38, 0, Math.PI * 2); ctx.fill(); }
      if (st === 'ponytail' && side) { ctx.beginPath(); ctx.ellipse(hx - d[0] * hr * 1.0, headY + hr * 0.2, hr * 0.25, hr * 0.6, -d[0] * 0.4, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  // braço da frente (por cima do tronco)
  const hands = [];
  if (side || !front) hands.push(drawArm(-backS)); else { hands.push(drawArm(-1)); hands.push(drawArm(1)); }
  // algo nas mãos
  if (o.carry === 'box') { const hd = hands[0]; ctx.fillStyle = '#b9834d'; ctx.fillRect(x - U * 0.11, hd[1] - U * 0.12, U * 0.22, U * 0.14); ctx.strokeStyle = 'rgba(230,200,150,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, hd[1] - U * 0.12); ctx.lineTo(x, hd[1] + U * 0.02); ctx.stroke(); }
  if (o.carry === 'mug') { const hd = hands[hands.length - 1]; ctx.fillStyle = '#f8fafc'; ctx.fillRect(hd[0] - U * 0.02, hd[1] - U * 0.05, U * 0.04, U * 0.045); }
  if (o.carry === 'mop') {
    const hd = hands[hands.length - 1];
    ctx.strokeStyle = '#a3a3a3'; ctx.lineWidth = Math.max(1, U * 0.018); ctx.beginPath(); ctx.moveTo(hd[0], hd[1] - U * 0.2); ctx.lineTo(hd[0] + d[0] * U * 0.2, y - U * 0.01); ctx.stroke();
    ctx.fillStyle = '#e5e7eb'; ctx.beginPath(); ctx.ellipse(hd[0] + d[0] * U * 0.2, y - U * 0.01, U * 0.07, U * 0.025, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (o.carry === 'light') { // lanterna do segurança
    const hd = hands[hands.length - 1];
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(hd[0], hd[1], 1, hd[0] + d[0] * U * 0.9, hd[1] + d[1] * U * 0.6 + U * 0.3, U * 0.9);
    g.addColorStop(0, 'rgba(255,244,200,.35)'); g.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(hd[0], hd[1]);
    ctx.lineTo(hd[0] + d[0] * U * 1.2 - d[1] * U * 0.35, hd[1] + d[1] * U * 0.8 + U * 0.45); ctx.lineTo(hd[0] + d[0] * U * 1.2 + d[1] * U * 0.35, hd[1] + d[1] * U * 0.8 + U * 0.45); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; ctx.lineWidth = 1;
  const top = [hx, headY - hr * (k.helmet ? 1.2 : 1.05)];
  return { top, box: [x - sW * 1.4, top[1], x + sW * 1.4, y] };
}
