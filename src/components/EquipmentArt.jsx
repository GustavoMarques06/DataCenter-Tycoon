/**
 * Ilustrações originais dos equipamentos (SVG, vista 3/4 em projeção oblíqua).
 *
 * Servidores refletem a configuração: baias preenchidas conforme a quantidade
 * de discos, tipo de mídia (HDD/SSD/NVMe), LEDs de falha/rebuild e status.
 * Switches e roteadores mostram o painel de portas do modelo.
 * Sem logotipos ou marcas: cada fabricante tem apenas um estilo de cores.
 *
 * Fotos próprias: coloque imagens em public/images/equipment/ e liste-as em
 * manifest.json ({ "dell_r660": "dell_r660.jpg" }). Se houver foto para o
 * modelo, ela substitui a ilustração.
 */
import { useId, useState, useSyncExternalStore } from 'react';
import DCT from '../game';

const EQ = DCT.data.equipment;
const HW = DCT.data.hw;

/* ---------------- Fotos opcionais do usuário ---------------- */

const PHOTO_DIR = import.meta.env.BASE_URL + 'images/equipment/';
let photos = null;
const photoSubs = new Set();
function loadPhotos() {
  if (photos !== null) return;
  photos = {};
  fetch(PHOTO_DIR + 'manifest.json')
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => {
      const map = {};
      if (j && typeof j === 'object') for (const [k, v] of Object.entries(j)) if (!k.startsWith('_') && typeof v === 'string') map[k] = v;
      photos = map;
      photoSubs.forEach((f) => f());
    })
    .catch(() => {});
}
function usePhoto(model) {
  const map = useSyncExternalStore(
    (cb) => { loadPhotos(); photoSubs.add(cb); return () => photoSubs.delete(cb); },
    () => photos,
  );
  return map && map[model] ? PHOTO_DIR + map[model] : null;
}

/* ---------------- Estilos por fabricante (cores, sem marcas) ---------------- */

const THEME = {
  Dell:       { body: '#24282d', ear: '#b4bbc3', earInk: '#2a2f35', accent: '#3a9ad9', lid: ['#dfe3e8', '#a3acb6'] },
  HPE:        { body: '#2a2e33', ear: '#3b4047', earInk: '#cfd5db', accent: '#01a982', lid: ['#d6dbe0', '#9aa3ad'] },
  Lenovo:     { body: '#1a1c1f', ear: '#2a2d32', earInk: '#d0d4d9', accent: '#7f8a96', lid: ['#cfd4da', '#949da7'] },
  Supermicro: { body: '#30343a', ear: '#c3c8ce', earInk: '#2a2f35', accent: '#8d98a4', lid: ['#d8dde2', '#a0a8b1'] },
  Cisco:      { body: '#2c3136', ear: '#cdd2d8', earInk: '#2a2f35', accent: '#049fd9', lid: ['#cfd4da', '#959ea8'] },
  MikroTik:   { body: '#2a2e33', ear: '#2a2e33', earInk: '#c9ced4', accent: '#9aa3ad', lid: ['#c4cad1', '#8b949e'] },
  Juniper:    { body: '#1e2226', ear: '#383d43', earInk: '#cfd5db', accent: '#84b135', lid: ['#cdd2d8', '#8f98a2'] },
  default:    { body: '#2a2e33', ear: '#3b4047', earInk: '#cfd5db', accent: '#7d8b99', lid: ['#d6dbe0', '#9aa3ad'] },
};
const theme = (vendor) => THEME[vendor] || THEME.default;

const LED = { ok: '#34d27b', warn: '#f5a524', fail: '#f04848', off: '#39424c', info: '#4aa8ff' };

/** Código curto do modelo para o "badge" na orelha frontal. */
function badgeOf(name) {
  const tok = name.split(' ').find((t) => /\d/.test(t)) || name.split(' ').pop();
  return tok.length > 9 ? tok.split('-').slice(0, 2).join('-') : tok;
}

/* ---------------- Geometria oblíqua ---------------- */

const pts = (a) => a.map((p) => p.join(',')).join(' ');

/**
 * Caixa em projeção oblíqua: face frontal (x, y, w, h) e profundidade (dx, dy).
 * topChildren usam coordenadas locais da tampa (x: 0..w, y: 0..100 da frente
 * para o fundo); sideChildren, da lateral (x: 0..100 profundidade, y: 0..h).
 */
function Box({ x, y, w, h, dx, dy, front, top, side, stroke = '#0b0d10', children, topChildren, sideChildren }) {
  return (
    <g>
      <polygon points={pts([[x, y], [x + w, y], [x + w + dx, y + dy], [x + dx, y + dy]])} fill={top} stroke={stroke} strokeWidth="0.8" strokeLinejoin="round" />
      {topChildren && <g transform={`matrix(1,0,${dx / 100},${dy / 100},${x},${y})`}>{topChildren}</g>}
      <polygon points={pts([[x + w, y], [x + w + dx, y + dy], [x + w + dx, y + h + dy], [x + w, y + h]])} fill={side} stroke={stroke} strokeWidth="0.8" strokeLinejoin="round" />
      {sideChildren && <g transform={`matrix(${dx / 100},${dy / 100},0,1,${x + w},${y})`}>{sideChildren}</g>}
      <rect x={x} y={y} width={w} height={h} fill={front} stroke={stroke} strokeWidth="0.8" />
      {children}
    </g>
  );
}

function Defs({ id, t }) {
  return (
    <defs>
      <linearGradient id={id + 'lid'} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={t.lid[0]} /><stop offset="1" stopColor={t.lid[1]} />
      </linearGradient>
      <linearGradient id={id + 'side'} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5b636c" /><stop offset="1" stopColor="#3a4047" />
      </linearGradient>
      <linearGradient id={id + 'front'} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" stopOpacity=".10" /><stop offset=".5" stopColor="#ffffff" stopOpacity="0" /><stop offset="1" stopColor="#000000" stopOpacity=".18" />
      </linearGradient>
      <pattern id={id + 'holes'} width="3.2" height="3.2" patternUnits="userSpaceOnUse">
        <circle cx="1.6" cy="1.6" r=".75" fill="#000" fillOpacity=".55" />
      </pattern>
      <pattern id={id + 'hex'} width="4" height="3.46" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="0.87" r=".85" fill="#000" fillOpacity=".75" />
        <circle cx="3" cy="2.6" r=".85" fill="#000" fillOpacity=".75" />
      </pattern>
      <pattern id={id + 'slots'} width="6" height="2.4" patternUnits="userSpaceOnUse">
        <rect x=".5" y=".6" width="5" height="1" rx=".5" fill="#000" fillOpacity=".6" />
      </pattern>
      <pattern id={id + 'louver'} width="6" height="5" patternUnits="userSpaceOnUse">
        <rect width="6" height="5" fill="#000" fillOpacity=".06" />
        <path d="M0 1 L6 3.6" stroke="#000" strokeOpacity=".45" strokeWidth="1.1" />
      </pattern>
    </defs>
  );
}

/* ---------------- Servidores ---------------- */

/** Layout físico das baias frontais. */
function bayLayout(m, ax, ay, aw, ah) {
  let rows, cols, horiz, wFrac = 1;
  if (m.units === 1) {
    if (m.bays <= 4) { rows = 1; cols = 4; horiz = true; wFrac = 0.8; } // 3,5" na horizontal
    else { rows = 2; cols = Math.ceil(m.bays / 2); horiz = true; } // 2,5" deitados em 2 fileiras
  } else if (m.bays <= 12) { rows = 3; cols = 4; horiz = true; wFrac = 0.86; } // 3,5" em 3 fileiras
  else { rows = 1; cols = m.bays; horiz = false; } // 2,5" em pé
  if (horiz && rows === 2) wFrac = Math.min(1, ((ah / 2) * 4.7 * cols) / aw); // proporção real de um disco 2,5"
  const bw = (aw * wFrac) / cols, bh = ah / rows;
  const x0 = ax + aw - aw * wFrac; // baias à direita; sobra (grade) à esquerda
  const bays = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols && bays.length < m.bays; c++) bays.push({ x: x0 + c * bw, y: ay + r * bh, w: bw - 1.2, h: bh - 1.2, horiz });
  }
  return { bays, grill: wFrac < 1 ? { x: ax, y: ay, w: aw - aw * wFrac - 2, h: ah - 1.2 } : null };
}

function Carrier({ b, drive, state, t, id }) {
  if (!drive) {
    return (
      <g>
        <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#121417" stroke="#07080a" strokeWidth=".5" />
        <rect x={b.x + 1.2} y={b.y + 1.2} width={b.w - 2.4} height={b.h - 2.4} fill={`url(#${id}slots)`} opacity=".7" />
      </g>
    );
  }
  const hdd = drive.media === 'HDD', nvme = drive.iface === 'NVMe';
  const act = state === 'failed' ? LED.off : LED.ok;
  const st = state === 'failed' ? LED.fail : state === 'rebuilding' ? LED.warn : null;
  const mark = st && <rect x={b.x + 0.4} y={b.y + 0.4} width={b.w - 0.8} height={b.h - 0.8} fill={st} fillOpacity=".22" stroke={st} strokeWidth="1.2" />;
  if (b.horiz) {
    const lw = Math.min(10, b.w * 0.2);
    return (
      <g>
        <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#1d2024" stroke="#07080a" strokeWidth=".5" />
        <rect x={b.x + lw} y={b.y + 1} width={b.w - lw * 2} height={b.h - 2} fill={hdd ? `url(#${id}hex)` : '#24282d'} />
        {nvme && <rect x={b.x + lw} y={b.y + 1} width="2" height={b.h - 2} fill="#b07cf0" />}
        <rect x={b.x + b.w - lw + 1.2} y={b.y + 1.5} width={lw - 2.4} height={b.h - 3} rx="1" fill={t.accent} opacity=".6" />
        <circle cx={b.x + lw * 0.45} cy={b.y + b.h * 0.33} r={Math.min(1.1, b.h * 0.14)} fill={act} />
        {st && <circle cx={b.x + lw * 0.45} cy={b.y + b.h * 0.7} r={Math.min(1.1, b.h * 0.14)} fill={st} />}
        {mark}
      </g>
    );
  }
  const lh = Math.min(7, b.h * 0.16);
  return (
    <g>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#1d2024" stroke="#07080a" strokeWidth=".5" />
      <rect x={b.x + 1} y={b.y + lh} width={b.w - 2} height={b.h - lh * 2} fill={hdd ? `url(#${id}hex)` : '#24282d'} />
      {nvme && <rect x={b.x + 1} y={b.y + lh} width={b.w - 2} height="1.6" fill="#b07cf0" />}
      <rect x={b.x + 1.5} y={b.y + b.h - lh + 1} width={b.w - 3} height={lh - 2} rx="1" fill={t.accent} opacity=".6" />
      <circle cx={b.x + b.w * 0.32} cy={b.y + lh * 0.5} r={Math.min(1.1, b.w * 0.12)} fill={act} />
      {st && <circle cx={b.x + b.w * 0.7} cy={b.y + lh * 0.5} r={Math.min(1.1, b.w * 0.12)} fill={st} />}
      {mark}
    </g>
  );
}

/** Frente de servidores com GPU: baias em cima e parede de ventoinhas (HGX) ou gaiolas de GPU nas laterais (PCIe). */
function gpuFrontLayout(m, ax, ay, aw, ah) {
  if (m.units >= 4) {
    const top = 22 * (m.units >= 6 ? 2 : 1);
    const bayL = bayLayout({ units: 1, bays: m.bays }, ax, ay, aw, top - 2);
    const fb = { x: ax, y: ay + top, w: aw, h: ah - top };
    const rows = m.units >= 8 ? 3 : m.units >= 6 ? 2 : 1;
    const r = Math.min(fb.h / rows / 2 - 2, 20);
    const cols = Math.floor(fb.w / (r * 2 + 4));
    const fans = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) fans.push({ cx: fb.x + (fb.w - cols * (r * 2 + 4)) / 2 + r + 2 + j * (r * 2 + 4), cy: fb.y + fb.h / rows * (i + 0.5), r });
    return { bayL, fans, cages: [], fanBox: fb };
  }
  // PCIe: GPUs em gaiolas nas laterais, discos no centro.
  const cw = aw * 0.3;
  const bayL = bayLayout({ units: 1, bays: m.bays }, ax + cw + 3, ay + ah * 0.25, aw - 2 * cw - 6, ah * 0.5);
  const cages = [];
  const per = Math.ceil(m.gpuSlots / 2), rows = m.units >= 3 ? per : 1;
  for (const side of [0, 1]) for (let r = 0; r < rows; r++) cages.push({ x: side ? ax + aw - cw : ax, y: ay + (ah / rows) * r, w: cw, h: ah / rows - 1.5 });
  return { bayL, fans: [], cages, fanBox: { x: ax, y: ay, w: aw, h: ah } };
}

function ServerArt({ m, config, diskStates = [], psuStates = [], status = 'ok', id, view, litPorts }) {
  const t = theme(m.vendor);
  if (view === 'rear') return <ServerRear m={m} config={config} psuStates={psuStates} status={status} id={id} litPorts={litPorts} />;
  const c = config || Object.values(m.presets)[0];
  const drive = HW.drives[c.drive];
  const FW = 320, FH = 26 * m.units, DX = 118, DY = -60, P = 6, EAR = 26;
  const x = P, y = P - DY;
  const W = FW + DX + 2 * P, H = FH - DY + 2 * P;
  const gpuFront = m.gpuSlots ? gpuFrontLayout(m, x + EAR + 3, y + 3, FW - 2 * EAR - 6, FH - 6) : null;
  const { bays, grill } = gpuFront ? gpuFront.bayL : bayLayout(m, x + EAR + 3, y + 3, FW - 2 * EAR - 6, FH - 6);
  const power = status === 'off' ? LED.off : LED.ok;
  const health = status === 'fail' ? LED.fail : status === 'warn' ? LED.warn : status === 'off' ? LED.off : LED.info;
  const badge = badgeOf(m.name);
  return (
    <svg {...svgView(view, W, H, x, y, FW, FH)} className="eq-art" role="img" aria-label={m.name}>
      <Defs id={id} t={t} />
      <Box x={x} y={y} w={FW} h={FH} dx={DX} dy={DY} front={t.body} top={`url(#${id}lid)`} side={`url(#${id}side)`}
        topChildren={<>
          <rect x="6" y="2" width={FW - 12} height="12" fill={`url(#${id}holes)`} />
          <line x1="2" y1="16" x2={FW - 2} y2="16" stroke="#000" strokeOpacity=".25" strokeWidth=".8" />
          <line x1="2" y1="58" x2={FW - 2} y2="58" stroke="#000" strokeOpacity=".18" strokeWidth=".8" />
          <rect x={FW * 0.42} y="22" width="44" height="12" rx="2" fill={t.accent} opacity=".9" stroke="#000" strokeOpacity=".3" strokeWidth=".6" />
          <rect x={FW * 0.62} y="30" width="96" height="22" rx="1.5" fill="#f4f6f8" opacity=".9" />
          {[0, 1, 2, 3].map((i) => <rect key={i} x={FW * 0.62 + 6} y={34 + i * 4.4} width={i ? 70 - i * 12 : 52} height="1.6" fill="#3b4652" opacity=".55" />)}
          <rect x="18" y="70" width={FW * 0.3} height="14" fill={`url(#${id}holes)`} opacity=".8" />
        </>}
        sideChildren={<>
          <line x1="4" y1={FH / 2} x2="96" y2={FH / 2} stroke="#000" strokeOpacity=".35" strokeWidth="1.6" />
          <rect x="70" y={FH * 0.2} width="22" height={FH * 0.6} fill={`url(#${id}holes)`} opacity=".6" />
        </>}>
        <rect x={x} y={y} width={FW} height={FH} fill={`url(#${id}front)`} />
        {grill && <rect x={grill.x} y={grill.y} width={grill.w} height={grill.h} fill={`url(#${id}hex)`} stroke="#000" strokeOpacity=".4" strokeWidth=".5" />}
        {gpuFront && gpuFront.cages.map((g, i) => (
          <g key={'c' + i}>
            <rect x={g.x} y={g.y} width={g.w} height={g.h} fill="#15181b" stroke="#000" strokeOpacity=".5" strokeWidth=".5" />
            <rect x={g.x + 1.5} y={g.y + 1.5} width={g.w - 3} height={g.h - 3} fill={`url(#${id}hex)`} />
            <rect x={g.x + 1.5} y={g.y + g.h - 4} width={g.w - 3} height="2" fill={t.accent} opacity=".8" />
          </g>
        ))}
        {gpuFront && gpuFront.fans.map((f, i) => <FanGrill key={'f' + i} cx={f.cx} cy={f.cy} r={f.r} />)}
        {gpuFront && m.dlc && <rect x={gpuFront.fanBox.x} y={gpuFront.fanBox.y} width={gpuFront.fanBox.w} height="2.4" fill="#3aa0ff" opacity=".85" />}
        {bays.map((b, i) => <Carrier key={i} b={b} t={t} id={id} drive={i < c.driveCount ? drive : null} state={diskStates[i]} />)}
        {/* orelhas */}
        <rect x={x} y={y} width={EAR} height={FH} fill={t.ear} stroke="#0b0d10" strokeWidth=".6" />
        <rect x={x + FW - EAR} y={y} width={EAR} height={FH} fill={t.ear} stroke="#0b0d10" strokeWidth=".6" />
        <text x={x + EAR / 2} y={y + Math.min(10, FH * 0.42)} textAnchor="middle" fontSize={badge.length > 6 ? 4.2 : 5.6} fontWeight="700" fontFamily="Inter, sans-serif" fill={t.earInk}>{badge}</text>
        <circle cx={x + 7} cy={y + FH - 6} r="2" fill={health} />
        <rect x={x + 13} y={y + FH - 8} width="8" height="4" rx="1" fill="#0b0d10" opacity=".7" />
        <circle cx={x + FW - EAR / 2} cy={y + Math.min(8, FH * 0.3)} r="4" fill="#111316" stroke={power} strokeWidth="1.3" />
        <rect x={x + FW - EAR + 6} y={y + FH - 8} width="7" height="3.6" fill="#0b0d10" stroke="#6b7580" strokeWidth=".4" />
        <circle cx={x + FW - 6} cy={y + FH - 6} r="1.4" fill={status === 'off' ? LED.off : LED.ok} />
      </Box>
    </svg>
  );
}

/* ---------------- Switches e roteadores ---------------- */

const PORT_W = { rj45: 1, sfp: 1.12, qsfp: 1.7 };

function NetArt({ m, model, litPorts, status = 'ok', id, view }) {
  const t = theme(m.vendor);
  if (view === 'rear') return <NetRear m={m} status={status} id={id} />;
  const FW = 320, FH = 26 * (m.units || 1), DX = 118, DY = -60, P = 6, EAR = 20;
  const x = P, y = P - DY;
  const W = FW + DX + 2 * P, H = FH - DY + 2 * P;
  // Painel frontal a partir das interfaces reais do modelo (agrupadas por mídia).
  const ifs = DCT.sim.dcim.interfaces(model).filter((i) => !i.mgmt);
  const blocks = [['rj45', 'copper'], ['sfp', 'sfp'], ['qsfp', 'qsfp']]
    .map(([k, media]) => ({ k, names: ifs.filter((i) => i.media === media).map((i) => i.name) }))
    .filter((b) => b.names.length)
    .map((b) => ({ ...b, n: b.names.length, cols: Math.ceil(b.names.length / 2) }));
  const left = x + EAR + 34, avail = FW - 2 * EAR - 40;
  const units = blocks.reduce((s, b) => s + b.cols * PORT_W[b.k] + Math.floor((b.cols - 1) / 6) * 0.35, 0) + (blocks.length - 1) * 0.9;
  const u = Math.min(13, avail / units);
  const ph = (FH - 9) / 2;
  const ports = [];
  let cx = left, idx = 0;
  blocks.forEach((b, bi) => {
    for (let col = 0; col < b.cols; col++) {
      if (col && col % 6 === 0) cx += u * 0.35;
      for (let row = 0; row < 2; row++) {
        if (col * 2 + row >= b.n) continue;
        ports.push({ k: b.k, x: cx, y: y + 4 + row * (ph + 1), w: u * PORT_W[b.k] - 1.4, h: ph, i: idx++, name: b.names[col * 2 + row] });
      }
      cx += u * PORT_W[b.k];
    }
    if (bi < blocks.length - 1) cx += u * 0.9;
  });
  const litSet = litPorts ? new Set(litPorts) : null;
  const lit = (p) => (litSet ? litSet.has(p.name) : (p.i * 7) % 5 < 3) && status !== 'off';
  const sys = status === 'fail' ? LED.fail : status === 'warn' ? LED.warn : status === 'off' ? LED.off : LED.ok;
  return (
    <svg {...svgView(view, W, H, x, y, FW, FH)} className="eq-art" role="img" aria-label={m.name}>
      <Defs id={id} t={t} />
      <Box x={x} y={y} w={FW} h={FH} dx={DX} dy={DY} front={t.body} top={`url(#${id}lid)`} side={`url(#${id}side)`}
        topChildren={<>
          <rect x="4" y="8" width="26" height="80" fill={`url(#${id}holes)`} />
          <rect x={FW - 30} y="8" width="26" height="80" fill={`url(#${id}holes)`} />
          <line x1="2" y1="6" x2={FW - 2} y2="6" stroke="#000" strokeOpacity=".2" strokeWidth=".8" />
          <rect x={FW * 0.45} y="40" width="80" height="18" rx="1.5" fill="#f4f6f8" opacity=".85" />
        </>}
        sideChildren={<rect x="10" y={FH * 0.2} width="80" height={FH * 0.6} fill={`url(#${id}slots)`} opacity=".9" />}>
        <rect x={x} y={y} width={FW} height={FH} fill={`url(#${id}front)`} />
        <rect x={x} y={y} width={EAR} height={FH} fill={t.ear} stroke="#0b0d10" strokeWidth=".6" />
        <rect x={x + FW - EAR} y={y} width={EAR} height={FH} fill={t.ear} stroke="#0b0d10" strokeWidth=".6" />
        <text x={x + EAR + 3} y={y + 9} fontSize="5.2" fontWeight="700" fontFamily="Inter, sans-serif" fill="#cfd5db">{badgeOf(m.name)}</text>
        {[0, 1, 2].map((i) => <circle key={i} cx={x + EAR + 5 + i * 6} cy={y + 15} r="1.3" fill={i === 0 ? sys : i === 1 && status !== 'off' ? LED.ok : LED.off} />)}
        <rect x={x + EAR + 3} y={y + FH - 9} width="9" height="6" fill="#0d0f11" stroke="#4aa8ff" strokeWidth=".6" />
        <rect x={x + EAR + 15} y={y + FH - 9} width="8" height="6" fill="#0d0f11" stroke="#6b7580" strokeWidth=".5" />
        {ports.map((p) => (
          <g key={p.i}>
            <rect x={p.x} y={p.y} width={p.w} height={p.h} rx=".6" fill="#0b0c0e"
              stroke={p.k === 'rj45' ? '#56616c' : '#c0c7ce'} strokeWidth={p.k === 'rj45' ? 0.5 : 0.8} />
            {p.k === 'rj45'
              ? <rect x={p.x + p.w * 0.3} y={p.y + p.h * (p.y > y + FH / 2 - 2 ? 0.62 : 0.1)} width={p.w * 0.4} height={p.h * 0.28} fill="#1d2126" />
              : <rect x={p.x + 1} y={p.y + p.h * 0.4} width={p.w - 2} height={p.h * 0.2} fill="#1d2126" />}
            <circle cx={p.x + p.w - 1.4} cy={p.y + 1.4} r=".8" fill={lit(p) ? LED.ok : LED.off} />
          </g>
        ))}
        <circle cx={x + FW - EAR / 2} cy={y + FH / 2} r="2" fill={sys} />
      </Box>
    </svg>
  );
}

/** viewBox: vista 3/4 completa, ou só a face frontal (elevação de rack). */
function svgView(view, W, H, x, y, FW, FH) {
  return view === 'front'
    ? { viewBox: `${x} ${y} ${FW} ${FH}`, preserveAspectRatio: 'none' }
    : { viewBox: `0 0 ${W} ${H}` };
}

/* ---------------- Vistas traseiras (elevação de rack) ---------------- */

const REAR_W = 320;

function Psu({ x, y, w, h, state, present, id }) {
  if (!present) return <rect x={x} y={y} width={w} height={h} fill="#15181b" stroke="#07080a" strokeWidth=".6" />;
  const led = state === 'failed' ? LED.fail : state === 'off' ? LED.off : LED.ok;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#3a4047" stroke="#07080a" strokeWidth=".6" />
      <rect x={x + 2} y={y + 2} width={w * 0.55} height={h - 4} fill={`url(#${id}hex)`} />
      <rect x={x + w * 0.62} y={y + h * 0.25} width={w * 0.16} height={h * 0.5} rx="1" fill="#111316" stroke="#6b7580" strokeWidth=".5" />
      <rect x={x + w * 0.84} y={y + 2} width={w * 0.1} height={h - 4} rx="1" fill="#e46a2b" opacity=".9" />
      <circle cx={x + w * 0.7} cy={y + 3} r="1.3" fill={led} />
      {state === 'failed' && <rect x={x + 0.5} y={y + 0.5} width={w - 1} height={h - 1} fill={LED.fail} fillOpacity=".25" stroke={LED.fail} strokeWidth="1.4" />}
    </g>
  );
}

function ServerRear({ m, config, psuStates, status, id, litPorts }) {
  const ifs = DCT.sim.dcim.interfaces(Object.keys(EQ).find((k) => EQ[k] === m));
  const lit = (name) => status !== 'off' && (!litPorts || litPorts.includes(name));
  const sfpNames = ifs.filter((i) => i.media === 'sfp').map((i) => i.name);
  const bmcName = (ifs.find((i) => i.mgmt) || {}).name;
  const t = theme(m.vendor);
  const c = config || Object.values(m.presets)[0];
  const FH = 26 * m.units;
  const many = m.psuSlots > 2;
  const pCols = many ? (m.units >= 4 ? m.psuSlots : 2) : 1;
  const pRows = Math.ceil(m.psuSlots / pCols);
  const psuW = many && m.units >= 4 ? 34 : 54, psuH = many ? (m.units >= 4 ? 22 : FH / pRows - 3) : m.units > 1 ? FH / 2 - 3 : FH - 4;
  const psus = [];
  for (let i = 0; i < m.psuSlots; i++) {
    if (many) {
      const col = i % pCols, row = Math.floor(i / pCols);
      psus.push({ x: REAR_W - 4 - (pCols - col) * (psuW + 2) + 2, y: m.units >= 4 ? FH - psuH - 3 : 2 + row * (psuH + 2), slot: i });
      continue;
    }
    psus.push({ x: REAR_W - 4 - psuW, y: 2 + (m.units > 1 ? i * (psuH + 2) : 0), slot: i });
    if (m.units === 1 && i === 0 && m.psuSlots > 1) psus[0].x = 4; // 1U: uma fonte em cada lado
  }
  const pcie = m.units > 1 ? 6 : 3;
  const nicX = m.units === 1 && m.psuSlots > 1 ? 66 : 10;
  return (
    <svg viewBox={`0 0 ${REAR_W} ${FH}`} preserveAspectRatio="none" className="eq-art" role="img" aria-label={m.name + ' (traseira)'}>
      <Defs id={id} t={t} />
      <rect width={REAR_W} height={FH} fill={t.body} stroke="#0b0d10" />
      <rect width={REAR_W} height={FH} fill={`url(#${id}front)`} />
      {Array.from({ length: pcie }, (_, i) => (
        <rect key={i} x={nicX + 70 + i * 16} y="3" width="12" height={FH - 6} fill="#2b3036" stroke="#0b0d10" strokeWidth=".5" />
      ))}
      {Array.from({ length: pcie }, (_, i) => (
        <rect key={'v' + i} x={nicX + 73 + i * 16} y="6" width="6" height={FH - 12} fill={`url(#${id}slots)`} />
      ))}
      {/* placa OCP com 2 portas SFP28 + 2 RJ45 */}
      <rect x={nicX} y={FH - 13} width="56" height="10" fill="#1a1d21" stroke="#5b636c" strokeWidth=".5" />
      {sfpNames.map((n, i) => <rect key={n} x={nicX + 3 + i * 13} y={FH - 11} width="11" height="6" fill="#0b0c0e" stroke="#c0c7ce" strokeWidth=".6" />)}
      {sfpNames.map((n, i) => <circle key={'l' + n} cx={nicX + 12 + i * 13} cy={FH - 4} r=".9" fill={lit(n) ? LED.ok : LED.off} />)}
      {['eno1', 'eno2'].map((n, i) => (
        <g key={n}>
          <rect x={nicX + 30 + i * 12} y={FH - 11.5} width="10" height="7" fill="#0b0c0e" stroke="#56616c" strokeWidth=".5" />
          <circle cx={nicX + 38 + i * 12} cy={FH - 10.5} r=".8" fill={lit(n) ? LED.ok : LED.off} />
        </g>
      ))}
      {/* gerência (BMC) + USB + VGA */}
      <rect x={nicX} y="3" width="11" height="8" fill="#0b0c0e" stroke={t.accent} strokeWidth=".7" />
      <circle cx={nicX + 9.5} cy="4.4" r=".8" fill={bmcName && lit(bmcName) ? LED.ok : LED.off} />
      <rect x={nicX + 14} y="4" width="8" height="4" fill="#0b0c0e" stroke="#6b7580" strokeWidth=".4" />
      <rect x={nicX + 25} y="4" width="8" height="4" fill="#0b0c0e" stroke="#6b7580" strokeWidth=".4" />
      <rect x={nicX + 36} y="3" width="14" height="6" rx="1.5" fill="#1d3a7a" stroke="#0b0d10" strokeWidth=".4" />
      {m.units >= 4 && Array.from({ length: 5 }, (_, i) => <FanGrill key={'rf' + i} cx={REAR_W - 30 - i * 36} cy={(FH - 28) / 2 + 2} r={Math.min(15, (FH - 30) / 2 - 2)} />)}
      {m.dlc && (
        <g>
          <rect x={nicX + 70} y={FH - 30} width="60" height="5" rx="2" fill="#3aa0ff" />
          <rect x={nicX + 70} y={FH - 22} width="60" height="5" rx="2" fill="#e5533d" />
          <circle cx={nicX + 134} cy={FH - 27.5} r="3.2" fill="#1d6fd6" stroke="#0b0d10" strokeWidth=".5" />
          <circle cx={nicX + 134} cy={FH - 19.5} r="3.2" fill="#b8321f" stroke="#0b0d10" strokeWidth=".5" />
        </g>
      )}
      {psus.map((p) => (
        <Psu key={p.slot} x={p.x} y={p.y} w={psuW} h={psuH} id={id} present={p.slot < c.psuCount}
          state={status === 'off' ? 'off' : psuStates[p.slot]} />
      ))}
    </svg>
  );
}

function NetRear({ m, status, id }) {
  const t = theme(m.vendor);
  const FH = 26 * (m.units || 1);
  const dual = (m.psus || 1) > 1;
  return (
    <svg viewBox={`0 0 ${REAR_W} ${FH}`} preserveAspectRatio="none" className="eq-art" role="img" aria-label={m.name + ' (traseira)'}>
      <Defs id={id} t={t} />
      <rect width={REAR_W} height={FH} fill={t.body} stroke="#0b0d10" />
      <rect width={REAR_W} height={FH} fill={`url(#${id}front)`} />
      {(dual ? [0, 1] : [0]).map((i) => <Psu key={i} x={6 + i * 60} y={2} w={54} h={FH - 4} id={id} present state={status === 'off' ? 'off' : undefined} />)}
      {[0, 1, 2, 3].map((i) => (
        <g key={'f' + i}>
          <rect x={150 + i * 38} y="2" width="34" height={FH - 4} fill="#2b3036" stroke="#0b0d10" strokeWidth=".5" />
          <circle cx={167 + i * 38} cy={FH / 2} r={FH / 2 - 4} fill={`url(#${id}hex)`} stroke="#5b636c" strokeWidth=".5" />
        </g>
      ))}
      <rect x={dual ? 128 : 70} y={FH / 2 - 4} width="12" height="8" fill="#0b0c0e" stroke="#4aa8ff" strokeWidth=".6" />
    </svg>
  );
}

/* ---------------- Equipamentos de piso ---------------- */

function Frame({ W, H, id, label, children }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="eq-art" role="img" aria-label={label}>
      <Defs id={id} t={THEME.default} />
      {children}
    </svg>
  );
}

function RackArt({ m, id }) {
  const big = m.units > 42;
  const w = big ? 104 : 96, h = big ? 232 : 210, dx = 60, dy = -32, P = 6;
  const x = P, y = P - dy;
  return (
    <Frame W={w + dx + 2 * P} H={h - dy + 2 * P + 4} id={id} label={m.name}>
      <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#1b1e22" top="#2c3137" side="#22262b"
        topChildren={<>
          <rect x="14" y="22" width={w - 28} height="14" rx="3" fill="#0c0e10" />
          <rect x="14" y="62" width={w - 28} height="14" rx="3" fill="#0c0e10" />
        </>}
        sideChildren={<>
          <line x1="50" y1="6" x2="50" y2={h - 6} stroke="#000" strokeOpacity=".45" />
          <rect x="8" y={h * 0.35} width="6" height="22" rx="2" fill="#3b4148" />
          <rect x="58" y={h * 0.35} width="6" height="22" rx="2" fill="#3b4148" />
        </>}>
        <rect x={x + 5} y={y + 7} width={w - 15} height={h - 18} fill="#2b3036" stroke="#0b0d10" strokeWidth=".8" />
        <rect x={x + 9} y={y + 11} width={w - 23} height={h - 26} fill={`url(#${id}hex)`} />
        <rect x={x + w - 9} y={y + h * 0.42} width="4" height="30" rx="1.5" fill="#aeb6bf" />
        <rect x={x} y={y + h - 8} width={w} height="8" fill="#111316" />
        {big && !m.liquid && <rect x={x + 9} y={y + 11} width={w - 23} height="4" fill="#d9534f" opacity=".7" />}
        {m.liquid && <rect x={x + 9} y={y + 11} width={w - 23} height="4" fill="#3aa0ff" opacity=".8" />}
      </Box>
      {m.liquid && (
        <g>
          <path d={`M${x + w + dx - 14} ${y + h + dy + 10} v${-dy + 16} q0 8 -8 8 h-20`} fill="none" stroke="#3aa0ff" strokeWidth="4" strokeLinecap="round" />
          <path d={`M${x + w + dx - 24} ${y + h + dy + 6} v${-dy + 14} q0 8 -8 8 h-14`} fill="none" stroke="#e5533d" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
      <rect x={x + 6} y={y + h + 1} width="10" height="3" fill="#0b0d10" />
      <rect x={x + w - 16} y={y + h + 1} width="10" height="3" fill="#0b0d10" />
    </Frame>
  );
}

function FanGrill({ cx, cy, r }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#30363d" stroke="#0b0d10" />
      {[0.82, 0.62, 0.42, 0.22].map((k) => <circle key={k} cx={cx} cy={cy} r={r * k} fill="none" stroke="#8a939d" strokeWidth=".8" />)}
      {[0, 45, 90, 135].map((a) => <line key={a} x1={cx - r * Math.cos((a * Math.PI) / 180)} y1={cy - r * Math.sin((a * Math.PI) / 180)}
        x2={cx + r * Math.cos((a * Math.PI) / 180)} y2={cy + r * Math.sin((a * Math.PI) / 180)} stroke="#8a939d" strokeWidth=".8" />)}
      <circle cx={cx} cy={cy} r={r * 0.12} fill="#8a939d" />
    </g>
  );
}

function CoolingArt({ m, id }) {
  if (!m.precision && !m.inrow) {
    // Split: evaporadora de parede + condensadora externa.
    return (
      <Frame W={380} H={170} id={id} label={m.name}>
        <Box x={8} y={22} w={210} h={54} dx={30} dy={-14} front="#eef1f4" top="#ffffff" side="#cdd3da" stroke="#7d8792">
          <rect x={14} y={60} width={198} height={10} rx="3" fill="#a9b2bc" />
          <rect x={18} y={64} width={190} height="2" fill="#6e7883" />
          <rect x={188} y={32} width={20} height={6} rx="1.5" fill="#1d2833" />
          <text x={198} y={37} textAnchor="middle" fontSize="5" fontFamily="JetBrains Mono, monospace" fill="#5ec8ff">22</text>
        </Box>
        <Box x={196} y={74} w={128} h={86} dx={40} dy={-22} front="#dfe3e8" top="#f2f4f6" side="#b9c0c8" stroke="#6f7984"
          sideChildren={<rect x="10" y="8" width="80" height="70" fill={`url(#${id}slots)`} />}>
          <FanGrill cx={196 + 52} cy={74 + 43} r={34} />
          <rect x={196 + 98} y={74 + 8} width={24} height={70} fill={`url(#${id}slots)`} />
        </Box>
      </Frame>
    );
  }
  if (m.liquid) {
    // CDU: gabinete com trocador de placas, bombas redundantes e manifolds (água gelada x circuito técnico).
    const big = m.liquidKW >= 300;
    const w = big ? 120 : 70, h = 200, dx = 60, dy = -32, x = 6, y = 46;
    return (
      <Frame W={w + dx + 12} H={h - dy + 24} id={id} label={m.name}>
        <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#e3e6ea" top="#f2f4f6" side="#b9c0c8" stroke="#6f7984"
          sideChildren={<line x1="50" y1="6" x2="50" y2={h - 6} stroke="#000" strokeOpacity=".2" />}>
          <rect x={x + 8} y={y + 10} width={w - 16} height="20" rx="2" fill="#132231" stroke="#4b5560" strokeWidth=".6" />
          <rect x={x + 12} y={y + 15} width={w * 0.4} height="2.2" fill="#3aa0ff" />
          <rect x={x + 12} y={y + 21} width={w * 0.28} height="2.2" fill="#34d27b" />
          <rect x={x + 8} y={y + 38} width={w - 16} height="70" fill={`url(#${id}louver)`} stroke="#8a939d" strokeWidth=".6" />
          {[0, 1].map((i) => <circle key={i} cx={x + w * (big ? 0.3 + i * 0.4 : 0.32 + i * 0.36)} cy={y + 140} r={big ? 18 : 11} fill="#2c3137" stroke="#0b0d10" strokeWidth=".8" />)}
          {[0, 1].map((i) => <circle key={'p' + i} cx={x + w * (big ? 0.3 + i * 0.4 : 0.32 + i * 0.36)} cy={y + 140} r={big ? 6 : 4} fill="#3aa0ff" />)}
          <rect x={x} y={y + h - 12} width={w} height="12" fill="#2c3137" />
        </Box>
        <path d={`M${x + 14} ${y + 2} v-26`} stroke="#3aa0ff" strokeWidth="6" strokeLinecap="round" />
        <path d={`M${x + 30} ${y + 2} v-30`} stroke="#e5533d" strokeWidth="6" strokeLinecap="round" />
      </Frame>
    );
  }
  if (m.inrow) {
    const w = 64, h = 210, dx = 60, dy = -32, x = 6, y = 38;
    return (
      <Frame W={w + dx + 12} H={h - dy + 16} id={id} label={m.name}>
        <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#1c1f23" top="#2d3238" side="#24282d"
          sideChildren={<line x1="50" y1="6" x2="50" y2={h - 6} stroke="#000" strokeOpacity=".45" />}>
          <rect x={x + 5} y={y + 30} width={w - 10} height={h - 44} fill={`url(#${id}hex)`} />
          <rect x={x + 10} y={y + 8} width={w - 20} height="16" rx="1.5" fill="#0d1a24" stroke="#4b5560" strokeWidth=".6" />
          <rect x={x + 13} y={y + 12} width={w - 32} height="2" fill="#5ec8ff" />
          <rect x={x + 13} y={y + 17} width={w - 40} height="2" fill="#34d27b" />
          <rect x={x} y={y + h - 8} width={w} height="8" fill="#111316" />
        </Box>
      </Frame>
    );
  }
  // CRAC de precisão (gabinete de piso).
  const w = 150, h = 200, dx = 62, dy = -34, x = 6, y = 40;
  return (
    <Frame W={w + dx + 12} H={h - dy + 16} id={id} label={m.name}>
      <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#dde1e6" top="#eef1f4" side="#b4bbc4" stroke="#6f7984"
        topChildren={<rect x="10" y="12" width={w - 20} height="70" fill={`url(#${id}slots)`} opacity=".8" />}
        sideChildren={<line x1="50" y1="6" x2="50" y2={h - 6} stroke="#000" strokeOpacity=".2" />}>
        <rect x={x + 8} y={y + 8} width={w - 16} height="64" fill={`url(#${id}louver)`} stroke="#8a939d" strokeWidth=".6" />
        <line x1={x + w / 2} y1={y + 78} x2={x + w / 2} y2={y + h - 14} stroke="#8a939d" strokeWidth=".8" />
        <rect x={x + 14} y={y + 84} width="40" height="26" rx="2" fill="#132231" stroke="#4b5560" strokeWidth=".6" />
        {[0, 1, 2].map((i) => <rect key={i} x={x + 18} y={y + 89 + i * 6} width={30 - i * 7} height="2.2" fill={i ? '#34d27b' : '#5ec8ff'} />)}
        <rect x={x + w / 2 - 8} y={y + 120} width="3" height="26" rx="1" fill="#6e7883" />
        <rect x={x + w / 2 + 5} y={y + 120} width="3" height="26" rx="1" fill="#6e7883" />
        <rect x={x} y={y + h - 12} width={w} height="12" fill="#2c3137" />
      </Box>
    </Frame>
  );
}

function UpsArt({ m, id }) {
  if (m.capacityKW >= 20) {
    const w = 170, h = 196, dx = 62, dy = -34, x = 6, y = 40;
    return (
      <Frame W={w + dx + 12} H={h - dy + 16} id={id} label={m.name}>
        <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#e4e7eb" top="#f2f4f6" side="#b8bfc7" stroke="#6f7984"
          sideChildren={<rect x="10" y={h * 0.55} width="80" height={h * 0.35} fill={`url(#${id}slots)`} opacity=".8" />}>
          <rect x={x + w * 0.36} y={y + 6} width={w * 0.28} height={h - 12} fill="#1c1f23" />
          <rect x={x + w * 0.39} y={y + 20} width={w * 0.22} height="30" rx="2" fill="#0e1b26" stroke="#4b5560" strokeWidth=".6" />
          <rect x={x + w * 0.42} y={y + 26} width={w * 0.16} height="3" fill="#34d27b" />
          <rect x={x + w * 0.42} y={y + 33} width={w * 0.12} height="3" fill="#5ec8ff" />
          <rect x={x + w * 0.38} y={y + h * 0.55} width={w * 0.24} height={h * 0.38} fill={`url(#${id}hex)`} />
          <line x1={x + w * 0.36} y1={y + 6} x2={x + w * 0.36} y2={y + h - 6} stroke="#8a939d" />
          <rect x={x} y={y + h - 8} width={w} height="8" fill="#2c3137" />
        </Box>
      </Frame>
    );
  }
  const big = m.capacityKW >= 10;
  const w = big ? 78 : 66, h = big ? 150 : 124, dx = 54, dy = -30, x = 6, y = 36;
  return (
    <Frame W={w + dx + 12} H={h - dy + 16} id={id} label={m.name}>
      <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#1c1f23" top="#2d3238" side="#25292e"
        sideChildren={<rect x="10" y={h * 0.6} width="80" height={h * 0.3} fill={`url(#${id}slots)`} opacity=".9" />}>
        <rect x={x + 8} y={y + 12} width={w - 16} height="20" rx="1.5" fill="#103c2c" stroke="#4b5560" strokeWidth=".6" />
        <rect x={x + 11} y={y + 16} width={w - 30} height="2.4" fill="#7ef0b8" />
        <rect x={x + 11} y={y + 22} width={w - 38} height="2.4" fill="#7ef0b8" opacity=".7" />
        {[0, 1, 2, 3].map((i) => <circle key={i} cx={x + 12 + i * ((w - 24) / 3)} cy={y + 40} r="2.2" fill="#3a4047" stroke="#0b0d10" strokeWidth=".4" />)}
        <circle cx={x + w / 2} cy={y + 52} r="4" fill="#111316" stroke={LED.ok} strokeWidth="1.2" />
        <rect x={x + 6} y={y + 64} width={w - 12} height={h - 74} fill={`url(#${id}slots)`} />
      </Box>
    </Frame>
  );
}

function PanelArt({ m, id }) {
  const w = 112, h = 150, dx = 28, dy = -15, x = 6, y = 22;
  return (
    <Frame W={w + dx + 12} H={h - dy + 14} id={id} label={m.name}>
      <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front="#c9ced4" top="#dde1e6" side="#a7afb8" stroke="#5f6974">
        <rect x={x + 6} y={y + 6} width={w - 12} height={h - 12} fill="#d3d8dd" stroke="#8a939d" strokeWidth=".8" />
        <path d={`M${x + w / 2} ${y + 18} l14 24 h-28 z`} fill="#f5c518" stroke="#1b1e22" strokeWidth="1.4" strokeLinejoin="round" />
        <path d={`M${x + w / 2 + 2} ${y + 24} l-6 10 h5 l-3 7 l7 -11 h-5 z`} fill="#1b1e22" />
        <rect x={x + 22} y={y + 56} width={w - 44} height="34" rx="2" fill="#2a3138" opacity=".85" />
        {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={x + 26 + i * ((w - 52) / 6)} y={y + 62} width="5" height="22" rx="1" fill={i === 4 ? '#e2231a' : '#e9ecef'} />)}
        <rect x={x + w - 18} y={y + h / 2 + 10} width="6" height="22" rx="2" fill="#2c3137" />
        <rect x={x + 22} y={y + h - 34} width={w - 50} height="12" rx="1" fill="#f4f6f8" />
      </Box>
    </Frame>
  );
}

function GeneratorArt({ m, id }) {
  const big = m.capacityKW >= 100;
  const w = big ? 280 : 236, h = big ? 120 : 104, dx = 74, dy = -40, x = 6, y = 52;
  const paint = big ? ['#8e9a91', '#a9b4ab', '#76827a'] : ['#cfc9b6', '#e0dbca', '#b0aa98'];
  return (
    <Frame W={w + dx + 12} H={h - dy + 26} id={id} label={m.name}>
      <Box x={x} y={y} w={w} h={h} dx={dx} dy={dy} front={paint[0]} top={paint[1]} side={paint[2]} stroke="#4f5750"
        topChildren={<>
          <rect x={w * 0.68} y="40" width="16" height="22" fill="#2c3137" />
          <rect x="16" y="20" width={w * 0.4} height="50" fill={`url(#${id}louver)`} />
        </>}
        sideChildren={<rect x="12" y="12" width="76" height={h - 36} fill={`url(#${id}louver)`} stroke="#000" strokeOpacity=".3" />}>
        <rect x={x + 8} y={y + 8} width={w * 0.3} height={h - 30} fill={`url(#${id}louver)`} stroke="#000" strokeOpacity=".3" />
        <rect x={x + w * 0.34} y={y + 8} width={w * 0.3} height={h - 30} fill="none" stroke="#000" strokeOpacity=".35" />
        <rect x={x + w * 0.34 + 10} y={y + 18} width="34" height="22" rx="2" fill="#18242e" stroke="#4b5560" strokeWidth=".6" />
        <rect x={x + w * 0.34 + 14} y={y + 23} width="20" height="2.4" fill="#34d27b" />
        <rect x={x + w * 0.34 + 14} y={y + 29} width="14" height="2.4" fill="#f5a524" />
        <rect x={x + w * 0.64 - 10} y={y + h * 0.4} width="4" height="16" rx="1" fill="#2c3137" />
        <rect x={x + w * 0.68} y={y + 8} width={w * 0.28} height={h - 30} fill={`url(#${id}louver)`} stroke="#000" strokeOpacity=".3" />
        <rect x={x - 4} y={y + h - 14} width={w + 8} height="14" fill="#22262b" />
      </Box>
      {/* escapamento */}
      <rect x={x + w * 0.68 + 30} y={y - 34} width="7" height="26" fill="#3a3f45" />
      <ellipse cx={x + w * 0.68 + 33.5} cy={y - 34} rx="3.5" ry="1.6" fill="#111316" />
    </Frame>
  );
}

/* ---------------- Componente público ---------------- */

/**
 * Ilustração de um modelo do catálogo.
 * @param model      id do modelo
 * @param config     configuração de servidor (opcional: usa o 1º preset)
 * @param diskStates array por baia: 'failed' | 'rebuilding'
 * @param status     'ok' | 'warn' | 'fail' | 'off'
 * @param psuStates  array por fonte: 'failed'
 * @param litPorts   nomes das interfaces com cabo (LEDs de link acesos)
 * @param view       'iso' (3/4, padrão) | 'front' | 'rear' (elevação de rack)
 */
export default function EquipmentArt({ model, config, diskStates, psuStates, status, litPorts, className, view = 'iso' }) {
  const photo = usePhoto(model);
  const [broken, setBroken] = useState(null);
  const id = 'a' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const m = EQ[model];
  if (!m) return null;
  const cls = 'eq-art-wrap' + (className ? ' ' + className : '');
  if (photo && view === 'iso' && broken !== photo) {
    return <div className={cls}><img className="eq-photo" src={photo} alt={m.name} onError={() => setBroken(photo)} /></div>;
  }
  let art;
  switch (m.category) {
    case 'server': art = <ServerArt m={m} config={config} diskStates={diskStates} psuStates={psuStates} status={status} id={id} view={view} litPorts={litPorts} />; break;
    case 'switch': case 'router': art = <NetArt m={m} model={model} litPorts={litPorts} status={status} id={id} view={view} />; break;
    case 'rack': art = <RackArt m={m} id={id} />; break;
    case 'cooling': art = <CoolingArt m={m} id={id} />; break;
    case 'ups': art = <UpsArt m={m} id={id} />; break;
    case 'panel': art = <PanelArt m={m} id={id} />; break;
    case 'generator': art = <GeneratorArt m={m} id={id} />; break;
    default: return null;
  }
  return <div className={cls}>{art}</div>;
}
