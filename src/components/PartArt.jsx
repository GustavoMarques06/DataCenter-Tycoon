/**
 * Ilustrações das peças avulsas (SVG em projeção oblíqua, como EquipmentArt):
 * pentes de memória, processadores, discos e fontes. O desenho sai das
 * especificações reais: DDR4 x DDR5 (posição do chanfro, RCD/PMIC), UDIMM x
 * RDIMM x 3DS, soquete LGA1200 / LGA4677 / SP5, SSD 2,5" x U.2 x HDD 3,5",
 * fonte hot-swap x cabeada. Fabricantes aparecem só como texto impresso.
 */
import { useId } from 'react';
import DCT from '../game';

const HW = DCT.data.hw;
const TABLE = { cpu: 'cpus', mem: 'memory', drive: 'drives', psu: 'psus' };

/* ---------------- Geometria ---------------- */
// Profundidade vai para cima e à direita.
let KX = 0.55, KY = -0.42;
const view = (kx, ky) => { KX = kx; KY = ky; };
const P = (u, v, z) => [u + v * KX, -z + v * KY];
const pts = (a) => a.map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ');

/** Caixa: u (largura), v (profundidade), z (altura). front=null para desenhar a frente à parte. */
function prism({ u = 0, v = 0, z = 0, W, D, H, top, front, side, stroke = '#06080b', sw = 0.6 }) {
  const p = (a, b, c) => P(u + a, v + b, z + c);
  return (
    <g strokeLinejoin="round">
      <polygon points={pts([p(0, 0, H), p(W, 0, H), p(W, D, H), p(0, D, H)])} fill={top} stroke={stroke} strokeWidth={sw} />
      <polygon points={pts([p(W, 0, 0), p(W, D, 0), p(W, D, H), p(W, 0, H)])} fill={side} stroke={stroke} strokeWidth={sw} />
      {front && <polygon points={pts([p(0, 0, 0), p(W, 0, 0), p(W, 0, H), p(0, 0, H)])} fill={front} stroke={stroke} strokeWidth={sw} />}
    </g>
  );
}
/** Plano do topo: local (a, b) com b de trás (0) para a frente (D). */
const topM = (u, v, z, D) => { const [X, Y] = P(u, v + D, z); return `matrix(1,0,${-KX},${-KY},${X},${Y})`; };
/** Frente: local (a, b) com b descendo a partir do topo. */
const frontM = (u, v, zTop) => { const [X, Y] = P(u, v, zTop); return `translate(${X},${Y})`; };
/** Lateral direita: local (a ao longo da profundidade, b descendo). */
const sideM = (u, v, zTop) => { const [X, Y] = P(u, v, zTop); return `matrix(${KX},${KY},0,1,${X},${Y})`; };

/** viewBox que envolve as caixas [u, v, z, W, D, H]. */
function fit(boxes, pad = 4) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [u, v, z, W, D, H] of boxes) {
    for (const a of [0, W]) for (const b of [0, D]) for (const c of [0, H]) {
      const [x, y] = P(u + a, v + b, z + c);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return `${(x0 - pad).toFixed(1)} ${(y0 - pad).toFixed(1)} ${(x1 - x0 + 2 * pad).toFixed(1)} ${(y1 - y0 + 2 * pad).toFixed(1)}`;
}

/* ---------------- Memória ---------------- */
function Memory({ p, id }) {
  view(0.55, -0.42);
  const ddr5 = p.type.startsWith('DDR5');
  const rdimm = p.type.includes('RDIMM');
  const tall = p.gb >= 128; // 3DS com dissipador
  const L = 160, H = 37, T = 1.6;
  const notch = L * (ddr5 ? 0.5 : 0.545);
  const fy = H - 5.5; // início dos contatos
  const pins = [];
  for (let a = 4; a < L - 4; a += 1.55) if (Math.abs(a - notch) > 2.2) pins.push(a);
  // contorno da PCB com o chanfro e os entalhes das travas
  const pcb = `M0 0 H${L} V${H} H${notch + 1.6} V${H - 3.5} H${notch - 1.6} V${H} H0 Z`;
  const chipW = rdimm ? 11 : 12.5, chipH = 10.5, cy = 13;
  const chips = [];
  if (rdimm) {
    for (let i = 0; i < 5; i++) chips.push(8 + i * 13.2);
    for (let i = 0; i < 5; i++) chips.push(L - 8 - chipW - i * 13.2);
  } else {
    for (let i = 0; i < 9; i++) chips.push(8 + i * 16.4);
  }
  const label = (p.gb + 'GB ' + (rdimm ? '2Rx4 ' : '2Rx8 ') + (ddr5 ? 'PC5-4800B-R' : 'PC4-3200AA-E')).toUpperCase();
  return (
    <svg viewBox={fit([[0, 0, 0, L, T + (tall ? 2.4 : 0), H]], 5)} className="eq-art part-art" role="img" aria-label={p.name}>
      <defs>
        <linearGradient id={id + 'pcb'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1f6a43" /><stop offset="1" stopColor="#154c31" /></linearGradient>
        <linearGradient id={id + 'au'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6d77a" /><stop offset="1" stopColor="#b88a22" /></linearGradient>
        <linearGradient id={id + 'hs'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d9dee4" /><stop offset=".5" stopColor="#9aa4af" /><stop offset="1" stopColor="#c4cbd3" /></linearGradient>
      </defs>
      {prism({ W: L, D: T, H: H, top: '#2a7a51', side: '#123e28', front: null })}
      <g transform={frontM(0, 0, H)}>
        <path d={pcb} fill={`url(#${id}pcb)`} stroke="#06080b" strokeWidth=".6" />
        {/* entalhes laterais das travas */}
        <circle cx="0" cy={H * 0.45} r="2.2" fill="#0b1017" /><circle cx={L} cy={H * 0.45} r="2.2" fill="#0b1017" />
        {pins.map((a) => <rect key={a} x={a} y={fy} width="1" height="5" fill={`url(#${id}au)`} />)}
        <path d={`M3 ${fy - 1.2} H${L - 3}`} stroke="#0f3a25" strokeWidth=".5" />
        {tall ? (
          <>
            <rect x="5" y="4" width={L - 10} height={fy - 7} rx="1.5" fill={`url(#${id}hs)`} stroke="#4b545e" strokeWidth=".6" />
            <path d={`M10 ${fy - 7} H${L - 10}`} stroke="#ffffff" strokeOpacity=".5" strokeWidth=".6" />
            <rect x={L / 2 - 34} y="9" width="68" height="12" rx="1" fill="#f8fafc" />
            <text x={L / 2} y="14.3" fontSize="3.6" textAnchor="middle" fill="#111" fontFamily="monospace" fontWeight="700">{p.gb}GB 4DRx4 PC5-4800B-R</text>
            <text x={L / 2} y="18.8" fontSize="2.6" textAnchor="middle" fill="#555" fontFamily="monospace">3DS RDIMM · ECC</text>
          </>
        ) : (
          <>
            {chips.map((a, i) => <g key={i}><rect x={a} y={cy} width={chipW} height={chipH} rx=".6" fill="#16181b" stroke="#000" strokeWidth=".4" /><rect x={a + 1} y={cy + 1} width={chipW - 2} height="1.2" fill="#fff" fillOpacity=".07" /></g>)}
            {rdimm && <rect x={L / 2 - 6.5} y={cy + 1} width="13" height="8.5" rx=".6" fill="#202327" stroke="#000" strokeWidth=".4" />}
            {ddr5 && <rect x="6" y="3.5" width="6" height="6" rx=".5" fill="#202327" stroke="#000" strokeWidth=".4" />}
            {ddr5 && <rect x={L - 14} y="4" width="4" height="4" rx=".4" fill="#202327" />}
            <rect x={L * 0.52} y="2.8" width={L * 0.4} height="8" rx=".8" fill="#f8fafc" />
            <text x={L * 0.72} y="6.4" fontSize="2.7" textAnchor="middle" fill="#111" fontFamily="monospace" fontWeight="700">{label}</text>
            <text x={L * 0.72} y="9.6" fontSize="2.1" textAnchor="middle" fill="#666" fontFamily="monospace">{rdimm ? 'ECC REGISTERED' : 'ECC UNBUFFERED'}</text>
            {/* componentes SMD */}
            {Array.from({ length: 22 }, (_, i) => <rect key={i} x={6 + i * 6.8} y={cy + chipH + 2.2} width="1.8" height=".9" fill="#c9a24a" opacity=".85" />)}
          </>
        )}
      </g>
      {tall && prism({ v: T, W: L, D: 2.4, H: H - 7, z: 7, top: '#c4cbd3', side: '#7b858f', front: null, sw: 0.4 })}
    </svg>
  );
}

/* ---------------- Processador ---------------- */
const SOCKET = {
  LGA1200: { W: 70, D: 70, ihs: [9, 9, 52, 52], sub: '#2b5640' },
  LGA4677: { W: 116, D: 85, ihs: [12, 8, 92, 69], sub: '#24503b' },
  SP5:     { W: 108, D: 113, ihs: [10, 12, 88, 89], sub: '#3b4a30' },
};
function Cpu({ p, id }) {
  view(0.5, -0.78);
  const s = SOCKET[p.socket] || SOCKET.LGA4677;
  const amd = p.socket === 'SP5';
  const [iu, iv, iw, idp] = s.ihs;
  const SH = 3, IH = 4.5;
  const f = iw / (amd ? 9.5 : 11); // corpo do texto proporcional ao IHS
  const words = p.name.split(' ');
  const line1 = amd ? 'AMD EPYC™' : 'INTEL® XEON®';
  const line2 = amd ? words[2] : words.slice(2).join(' ').toUpperCase();
  const caps = [];
  for (let i = 0; i < 9; i++) caps.push(i);
  return (
    <svg viewBox={fit([[0, 0, 0, s.W, s.D, SH + IH]], 5)} className="eq-art part-art" role="img" aria-label={p.name}>
      <defs>
        <linearGradient id={id + 'ihs'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#eef1f4" /><stop offset=".45" stopColor="#b7bfc8" /><stop offset="1" stopColor="#dfe4e9" /></linearGradient>
      </defs>
      {prism({ W: s.W, D: s.D, H: SH, top: s.sub, side: '#102a1e', front: '#163b2b' })}
      <g transform={topM(0, 0, SH, s.D)}>
        {/* capacitores e marcador do pino 1 */}
        {caps.map((i) => <rect key={'a' + i} x={iu + 4 + i * (iw - 8) / 9} y={s.D - iv + 2} width="2.4" height="1.3" fill="#c9a24a" />)}
        {caps.map((i) => <rect key={'b' + i} x={iu + 4 + i * (iw - 8) / 9} y={s.D - iv - idp - 3.4} width="2.4" height="1.3" fill="#c9a24a" />)}
        <path d={`M2 ${s.D - 2} l6 0 l-6 -6 z`} fill="#e8c766" />
        {amd && <><rect x="2" y={s.D * 0.3} width="3" height={s.D * 0.4} fill="#d58a2c" /><rect x={s.W - 5} y={s.D * 0.3} width="3" height={s.D * 0.4} fill="#d58a2c" /></>}
      </g>
      {prism({ u: iu, v: iv, z: SH, W: iw, D: idp, H: IH, top: `url(#${id}ihs)`, side: '#7c8792', front: '#98a2ad' })}
      <g transform={topM(iu, iv, SH + IH, idp)} fill="#3b434c" fontFamily="system-ui, sans-serif">
        <text x={iw * 0.08} y={idp * 0.26} fontSize={f * 1.15} fontWeight="800" letterSpacing=".2">{line1}</text>
        <text x={iw * 0.08} y={idp * 0.26 + f * 1.45} fontSize={f * 1.3} fontWeight="700">{line2}</text>
        <text x={iw * 0.08} y={idp * 0.26 + f * 2.65} fontSize={f * 0.62} fontFamily="monospace">{p.cores}-CORE · {p.ghz.toFixed(2)}GHZ · {p.tdp}W</text>
        <text x={iw * 0.08} y={idp * 0.26 + f * 3.45} fontSize={f * 0.55} fontFamily="monospace" opacity=".7">{p.socket} · {amd ? 'DIFFUSED IN TAIWAN' : 'MADE IN MALAYSIA'}</text>
        <rect x={iw * 0.72} y={idp * 0.72} width="12" height="12" fill="none" stroke="#3b434c" strokeWidth=".6" />
        <path d={`M${iw * 0.72 + 2} ${idp * 0.72 + 2} h3v3h-3zM${iw * 0.72 + 7} ${idp * 0.72 + 7} h3v3h-3zM${iw * 0.72 + 7} ${idp * 0.72 + 2} h2v2h-2z`} fill="#3b434c" />
      </g>
    </svg>
  );
}

/* ---------------- Discos ---------------- */
function Drive({ p, id }) {
  view(0.5, -0.72);
  const vendor = p.name.split(' ')[0];
  const hdd = p.media === 'HDD';
  const big = hdd && p.iface === 'SATA'; // 3,5"
  const nvme = p.iface === 'NVMe';
  const W = big ? 118 : 96, D = big ? 82 : 67, H = big ? 20 : nvme || hdd ? 12 : 6;
  const casing = hdd ? `url(#${id}al)` : nvme ? '#7d8791' : '#1f2226';
  const lw = W * (hdd ? 0.56 : 0.8), ld = D * (hdd ? 0.62 : 0.78);
  const cap = p.gb >= 1000 ? (p.gb / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' TB' : p.gb + ' GB';
  return (
    <svg viewBox={fit([[0, 0, 0, W, D, H]], 5)} className="eq-art part-art" role="img" aria-label={p.name}>
      <defs>
        <linearGradient id={id + 'al'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e3e7eb" /><stop offset=".5" stopColor="#a9b2bb" /><stop offset="1" stopColor="#ccd3da" /></linearGradient>
      </defs>
      {prism({ W: W, D: D, H: H, top: casing, side: hdd ? '#6b747e' : nvme ? '#5a636c' : '#141619', front: hdd ? '#8a939c' : nvme ? '#68717a' : '#191b1e' })}
      {/* conector na lateral curta */}
      <g transform={sideM(W, 0, H)}>
        <rect x={D * 0.18} y={H * 0.3} width={D * 0.5} height={Math.min(4, H * 0.45)} fill="#111" />
        <rect x={D * 0.2} y={H * 0.3 + 0.8} width={D * 0.46} height="1" fill="#d4af37" />
      </g>
      <g transform={topM(0, 0, H, D)}>
        {hdd && (
          <>
            <ellipse cx={W * 0.32} cy={D * 0.5} rx={W * 0.25} ry={D * 0.4} fill="none" stroke="#7b8590" strokeWidth=".8" />
            {[[4, 4], [W - 4, 4], [4, D - 4], [W - 4, D - 4], [W * 0.62, D / 2]].map(([a, b], i) => <circle key={i} cx={a} cy={b} r="1.6" fill="#6e7882" stroke="#4b545d" strokeWidth=".4" />)}
          </>
        )}
        {nvme && Array.from({ length: 9 }, (_, i) => <rect key={i} x="4" y={5 + i * (D - 10) / 9} width={W * 0.12} height="1.4" fill="#566069" />)}
        <rect x={hdd ? W * 0.4 : W * 0.15} y={(D - ld) / 2} width={lw} height={ld} rx="1.5" fill={hdd ? '#f5f6f2' : '#f8fafc'} />
        <rect x={hdd ? W * 0.4 : W * 0.15} y={(D - ld) / 2} width={lw} height={ld * 0.24} rx="1.5" fill={hdd ? '#2d9a5b' : vendor === 'Kingston' ? '#c8102e' : vendor === 'Micron' ? '#1f3b73' : '#1428a0'} />
        <g fontFamily="system-ui, sans-serif" fill="#1a1d21">
          <text x={(hdd ? W * 0.4 : W * 0.15) + 3} y={(D - ld) / 2 + ld * 0.17} fontSize="5" fontWeight="800" fill="#fff">{vendor.toUpperCase()}</text>
          <text x={(hdd ? W * 0.4 : W * 0.15) + 3} y={(D - ld) / 2 + ld * 0.43} fontSize="5.4" fontWeight="700">{p.name.replace(vendor + ' ', '').replace(/ \d.*$/, '')}</text>
          <text x={(hdd ? W * 0.4 : W * 0.15) + 3} y={(D - ld) / 2 + ld * 0.65} fontSize="8" fontWeight="800">{cap}</text>
          <text x={(hdd ? W * 0.4 : W * 0.15) + 3} y={(D - ld) / 2 + ld * 0.86} fontSize="3.6" fontFamily="monospace">{p.iface} {hdd ? (p.name.includes('10K') ? '10000 RPM' : '7200 RPM') : nvme ? 'PCIe 4.0 x4' : '6Gb/s'}</text>
        </g>
      </g>
    </svg>
  );
}

/* ---------------- Fonte ---------------- */
function Psu({ p, id }) {
  view(0.55, -0.42);
  const cabled = p.name.includes('cabeada');
  const tier = (p.name.match(/Platinum|Titanium/) || [''])[0];
  if (cabled) {
    const W = 70, D = 62, H = 40;
    return (
      <svg viewBox={fit([[0, 0, 0, W, D, H], [-32, 0, -14, 32, 1, 14]], 5)} className="eq-art part-art" role="img" aria-label={p.name}>
        {prism({ W: W, D: D, H: H, top: '#2b2f34', side: '#1c1f23', front: '#24282c' })}
        <g transform={topM(0, 0, H, D)}>
          <circle cx={W / 2} cy={D / 2} r={D * 0.4} fill="#121417" stroke="#3a3f45" strokeWidth=".8" />
          {[0.12, 0.22, 0.32].map((r) => <circle key={r} cx={W / 2} cy={D / 2} r={D * r} fill="none" stroke="#3a3f45" strokeWidth=".7" />)}
          <path d={`M${W / 2 - D * 0.4} ${D / 2} H${W / 2 + D * 0.4} M${W / 2} ${D / 2 - D * 0.4} V${D / 2 + D * 0.4}`} stroke="#3a3f45" strokeWidth=".7" />
        </g>
        <g transform={frontM(0, 0, H)}>
          <rect x="6" y="6" width="26" height="10" rx="1" fill="#f8fafc" />
          <text x="19" y="12.6" fontSize="5" textAnchor="middle" fontWeight="800" fontFamily="system-ui" fill="#111">{p.w} W</text>
          <circle cx={W - 10} cy={H - 10} r="5" fill="#111" stroke="#444" />
        </g>
        {/* chicote de cabos */}
        <g>
          {[0, 3, 6].map((o) => <path key={o} d={`M${P(0, 3 + o * 0.6, 8 + o)[0]} ${P(0, 3, 8 + o)[1]} C -8 ${-6 - o} -16 ${6 - o} -22 ${10 - o}`} stroke={['#d9d9d9', '#1b1b1b', '#e0b000'][o / 3]} strokeWidth="2.2" fill="none" strokeLinecap="round" />)}
          <rect x="-30" y="4" width="10" height="9" rx="1" fill="#e9e9e9" stroke="#666" strokeWidth=".5" />
        </g>
      </svg>
    );
  }
  // fonte hot-swap: frente estreita, corpo comprido
  const W = 40, D = 128, H = 28;
  return (
    <svg viewBox={fit([[0, 0, 0, W, D, H]], 5)} className="eq-art part-art" role="img" aria-label={p.name}>
      <defs>
        <linearGradient id={id + 'body'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c8ced5" /><stop offset="1" stopColor="#8d96a0" /></linearGradient>
        <pattern id={id + 'hex'} width="3.4" height="3" patternUnits="userSpaceOnUse"><circle cx="1" cy=".8" r=".8" fill="#000" /><circle cx="2.7" cy="2.3" r=".8" fill="#000" /></pattern>
      </defs>
      {prism({ W: W, D: D, H: H, top: `url(#${id}body)`, side: '#7a838d', front: '#2a2e33' })}
      <g transform={frontM(0, 0, H)}>
        <rect x="3" y="3" width={W - 14} height={H - 6} fill={`url(#${id}hex)`} opacity=".85" />
        <circle cx={(W - 11) / 2 + 1.5} cy={H / 2} r={H * 0.32} fill="none" stroke="#4b5158" strokeWidth=".6" />
        <rect x={W - 9} y="3" width="6" height={H - 6} rx="2" fill="#1f8f4e" />
        <circle cx={W - 6} cy={H - 3.2} r="1.2" fill="#34d27b" />
      </g>
      <g transform={sideM(W, 0, H)}>
        <rect x={D * 0.18} y="3.5" width={D * 0.55} height={H - 7} rx="1" fill="#f8fafc" />
        <text x={D * 0.2 + 2} y={H * 0.48} fontSize="6" fontWeight="800" fontFamily="system-ui" fill="#111">{p.w} W</text>
        <text x={D * 0.2 + 2} y={H * 0.74} fontSize="3.4" fontFamily="monospace" fill="#444">AC 200-240V · HOT-PLUG</text>
        {tier && <><rect x={D * 0.58} y="6" width="18" height={H - 12} rx="1" fill={tier === 'Titanium' ? '#3d4248' : '#cfd5dc'} stroke="#777" strokeWidth=".4" />
          <text x={D * 0.58 + 9} y={H / 2 - 1} fontSize="2.8" textAnchor="middle" fontWeight="700" fontFamily="system-ui" fill={tier === 'Titanium' ? '#eee' : '#222'}>80 PLUS</text>
          <text x={D * 0.58 + 9} y={H / 2 + 3} fontSize="2.6" textAnchor="middle" fontFamily="system-ui" fill={tier === 'Titanium' ? '#eee' : '#222'}>{tier.toUpperCase()}</text></>}
        <rect x={D - 10} y={H * 0.3} width="6" height={H * 0.4} fill="#d4af37" opacity=".85" />
      </g>
    </svg>
  );
}

const DRAW = { mem: Memory, cpu: Cpu, drive: Drive, psu: Psu };

/** Ilustração de uma peça: kind = cpu | mem | drive | psu; part = id em DCT.data.hw. */
export default function PartArt({ kind, part, className }) {
  const raw = useId().replace(/:/g, '');
  const p = HW[TABLE[kind]] && HW[TABLE[kind]][part];
  const Fn = DRAW[kind];
  if (!p || !Fn) return null;
  return <div className={'eq-art-wrap part-wrap' + (className ? ' ' + className : '')}><Fn p={p} id={'pa' + raw} /></div>;
}
