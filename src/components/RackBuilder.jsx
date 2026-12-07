/**
 * Elevação interativa do rack: cada equipamento ocupa exatamente as suas U.
 * - arraste um equipamento para outra posição (move dentro do rack);
 * - arraste um item do estoque para a U desejada (instala ali);
 * - ou clique num item do estoque e depois numa U livre destacada.
 * Uma prévia verde/vermelha mostra se cabe (espaço, PDU e energia da sala).
 */
import { useRef, useState } from 'react';
import DCT from '../game';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, deviceStatus, diskStates, inventoryGroups, itemSpecs } from '../ui/helpers';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import { GripVertical, Wand2, MousePointerClick, X } from 'lucide-react';

const ROW = 17;
const VENDOR = {
  Dell: { body: '#1d2229', ear: '#3a414b', accent: '#a7b1bd' },
  HPE: { body: '#2a2f36', ear: '#7d858f', accent: '#01a982' },
  Lenovo: { body: '#18191c', ear: '#2a2d33', accent: '#e2231a' },
  Supermicro: { body: '#22272e', ear: '#353b45', accent: '#8a97a6' },
  Cisco: { body: '#243142', ear: '#33445a', accent: '#049fd9' },
  MikroTik: { body: '#3a4049', ear: '#4b525c', accent: '#d4d8dd' },
  Juniper: { body: '#1d2126', ear: '#2c3138', accent: '#84b135' },
};

/** Painel frontal/traseiro desenhado para caber exatamente em `units` U. */
function Faceplate({ state, d, model, config, face, off }) {
  const m = EQ[model];
  const vd = VENDOR[m.vendor] || VENDOR.Dell;
  const H = 44 * m.units;
  const els = [];
  const cabled = new Set();
  if (d) for (const c of state.cables) { if (c.a.dev === d.id) cabled.add(c.a.iface); if (c.b.dev === d.id) cabled.add(c.b.iface); }
  if (face === 'front' && m.category === 'server') {
    const bays = m.bays, n = config ? config.driveCount : 0;
    const dsk = d ? diskStates(state, d.id) : [];
    const hgx = m.gpuSlots && m.units >= 4, pcieGpu = m.gpuSlots && !hgx;
    const bh = hgx ? 34 : H - 10;
    const gx = pcieGpu ? 26 + 304 * 0.42 : 26;
    const x0 = gx, x1 = 330, w = (x1 - x0) / bays;
    for (let k = 0; k < bays; k++) {
      const x = x0 + k * w;
      els.push(<rect key={'b' + k} x={x + 1} y={5} width={w - 2} height={bh} rx="1.5" fill={k < n ? '#39414c' : '#0b0e12'} />);
      if (k < n && !off) {
        const st = dsk[k];
        els.push(<rect key={'l' + k} x={x + w / 2 - 2} y={5 + bh - 6} width="4" height="3" fill={st === 'failed' ? '#ef4444' : st === 'rebuilding' ? '#f59e0b' : '#4ade80'} className={st ? 'fp-blink' : ''} />);
      }
    }
    if (hgx) {
      // Parede de ventoinhas do HGX abaixo das baias.
      const top = 44, rows = m.units >= 8 ? 3 : m.units >= 6 ? 2 : 1;
      const r = Math.min(20, (H - top - 6) / rows / 2 - 3);
      const cols = Math.floor(304 / (r * 2 + 6));
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        els.push(<circle key={'gf' + i + '-' + j} cx={26 + r + 3 + j * (r * 2 + 6)} cy={top + (H - top - 6) / rows * (i + 0.5)} r={r} fill="#0b0e12" stroke="#3b4250" />);
      }
      if (m.dlc) els.push(<rect key="dlc" x="26" y={top - 4} width="304" height="2" fill="#3aa0ff" />);
    }
    if (pcieGpu) {
      const gpus = config ? config.gpuCount || 0 : 0;
      const per = m.units >= 3 ? Math.ceil(m.gpuSlots / 2) : 2;
      const gw = (gx - 30) / 2, gh = (H - 10) / Math.ceil(m.gpuSlots / 2);
      for (let k = 0; k < m.gpuSlots; k++) {
        const col = k % 2, row = Math.floor(k / 2);
        const on = k < gpus;
        els.push(<rect key={'g' + k} x={26 + col * gw + 1} y={5 + row * gh + 1} width={gw - 2} height={gh - 2} rx="1.5" fill={on ? '#1f2a1f' : '#0b0e12'} stroke={on ? '#4d7c0f' : '#1f2937'} strokeWidth=".8" />);
      }
      void per;
    }
    els.push(<rect key="acc" x="338" y="6" width="3" height={H - 12} fill={vd.accent} />);
    els.push(<rect key="lcd" x="350" y={H / 2 - 7} width="58" height="14" rx="2" fill="#0b1220" />);
    els.push(<circle key="pw" cx="432" cy={H / 2} r="5" fill={off ? '#334155' : '#22c55e'} />);
    els.push(<circle key="id" cx="448" cy={H / 2} r="3" fill={d && d.status === 'degraded' ? '#f59e0b' : '#1e3a8a'} />);
  } else if (face === 'front' || m.category !== 'server') {
    // Switch / roteador: painel de portas (frente) ou fontes e ventoinhas (traseira)
    if (face === 'front') {
      const list = d ? DCT.sim.dcim.interfaces(d) : [];
      const ports = m.ports || 8;
      const rows = ports >= 24 ? 2 : 1, cols = Math.ceil(ports / rows);
      const x0 = 60, x1 = 400, w = (x1 - x0) / cols;
      const ph = rows === 2 ? (H - 12) / 2 : H - 16;
      for (let k = 0; k < ports; k++) {
        const col = k % cols, row = Math.floor(k / cols);
        const x = x0 + col * w, y = (rows === 2 ? 6 + row * (ph + 0) : 8);
        const name = list[list.length - ports + k];
        const lit = !off && name && cabled.has(name.name);
        els.push(<rect key={'p' + k} x={x + 1} y={y + 1} width={w - 2} height={ph - 2} rx="1" fill="#05070a" stroke="#3b4250" strokeWidth=".6" />);
        if (lit) els.push(<rect key={'pl' + k} x={x + 2} y={y + 2} width={Math.max(2, w * 0.25)} height="3" fill="#4ade80" className="fp-act" style={{ animationDelay: ((k * 137) % 900) + 'ms' }} />);
      }
      els.push(<rect key="acc" x="30" y="8" width="4" height={H - 16} fill={vd.accent} />);
      els.push(<circle key="pw" cx="432" cy={H / 2} r="4" fill={off ? '#334155' : '#22c55e'} />);
    } else {
      const psus = m.psus || 1;
      for (let k = 0; k < psus; k++) els.push(<rect key={'ps' + k} x={360 + k * 50} y="6" width="44" height={H - 12} rx="2" fill="#11151b" stroke="#475569" strokeWidth=".8" />);
      for (let k = 0; k < 4; k++) els.push(<circle key={'f' + k} cx={70 + k * 50} cy={H / 2} r={Math.min(16, H / 2 - 6)} fill="#0b0e12" stroke="#3b4250" />);
    }
  } else {
    // Traseira de servidor: NICs + fontes
    const list = d ? DCT.sim.dcim.interfaces(d) : DCT.sim.dcim.interfaces({ model });
    list.forEach((it, k) => {
      const lit = !off && cabled.has(it.name);
      const x = 40 + k * 30;
      els.push(<rect key={'n' + k} x={x} y={H / 2 - 9} width="24" height="18" rx="2" fill="#05070a" stroke={it.mgmt ? '#facc15' : '#3b4250'} />);
      if (lit) els.push(<rect key={'nl' + k} x={x + 3} y={H / 2 - 7} width="5" height="3" fill="#4ade80" className="fp-act" />);
    });
    const psus = config ? config.psuCount : 1;
    const failedSet = new Set(d ? DCT.sim.incidents.activeOn(state, d.id, 'psu_failure').map((i, k) => (i.psu != null ? i.psu : k)) : []);
    const many = m.psuSlots > 2;
    const pw = many ? Math.min(64, 300 / m.psuSlots - 4) : 64, ph = many && m.units >= 4 ? 36 : H - 10;
    const px0 = many ? 458 - m.psuSlots * (pw + 4) : 330, py = many && m.units >= 4 ? H - ph - 5 : 5;
    for (let k = 0; k < m.psuSlots; k++) {
      const present = k < psus, bad = failedSet.has(k);
      const x = px0 + k * (pw + (many ? 4 : 6));
      els.push(<rect key={'ps' + k} x={x} y={py} width={pw} height={ph} rx="2" fill={present ? '#11151b' : '#0a0c10'} stroke={bad ? '#ef4444' : present ? '#475569' : '#1f2937'} />);
      if (present) els.push(<circle key={'pl' + k} cx={x + pw - 8} cy={py + ph / 2} r="3" fill={bad ? '#ef4444' : off ? '#334155' : '#22c55e'} />);
    }
    if (m.dlc) {
      els.push(<rect key="dlcA" x="40" y={H - 22} width="120" height="6" rx="3" fill="#3aa0ff" />);
      els.push(<rect key="dlcB" x="40" y={H - 12} width="120" height="6" rx="3" fill="#e5533d" />);
    }
  }
  return (
    <svg className="fp" viewBox={`0 0 480 ${H}`} preserveAspectRatio="none">
      <rect x="0" y="0" width="480" height={H} fill={off ? '#14181e' : vd.body} />
      <rect x="0" y="0" width="480" height="1.5" fill="rgba(255,255,255,.08)" />
      <rect x="0" y="0" width="18" height={H} fill={vd.ear} />
      <rect x="462" y="0" width="18" height={H} fill={vd.ear} />
      {Array.from({ length: m.units }, (_, k) => <g key={'s' + k}><circle cx="9" cy={22 + k * 44} r="3" fill="#0b0e12" /><circle cx="471" cy={22 + k * 44} r="3" fill="#0b0e12" /></g>)}
      {els}
    </svg>
  );
}

// Arraste em andamento (o dataTransfer não é legível durante o dragover)
let drag = null;

export default function RackBuilder({ state, snap, rack }) {
  const ui = useUI();
  const act = useAct();
  const I = DCT.sim.infra;
  const rm = EQ[rack.model];
  const units = rm.units;
  const ref = useRef(null);
  const [face, setFace] = useState('front');
  const [over, setOver] = useState(null); // { u, units, ok, msg, model, config }
  const [armed, setArmed] = useState(null); // grupo do estoque escolhido para clicar
  const devices = I.devicesInRack(state, rack.id);
  const stock = inventoryGroups(state, 'rack');
  const used = new Array(units + 2).fill(null);
  for (const d of devices) for (let k = 0; k < EQ[d.model].units; k++) used[d.u + k] = d.id;

  const uFromY = (clientY) => {
    const r = ref.current.getBoundingClientRect();
    return Math.floor((r.bottom - clientY) / ROW) + 1;
  };
  const check = (u) => {
    if (!drag) return null;
    const n = drag.units;
    if (drag.kind === 'move') {
      const d = I.deviceById(state, drag.id);
      const fits = I.slotFits(state, rack, u, n, d.id) && u >= 1 && u + n - 1 <= units;
      return { u, units: n, ok: fits, msg: fits ? (u === d.u ? 'Posição atual' : 'Mover para U' + u) : 'Não cabe aqui', model: d.model, config: d.config };
    }
    const v = I.canInstallDevice(state, drag.ref, rack.id, u);
    return { u, units: n, ok: v.ok, msg: v.ok ? 'Instalar na U' + u : v.msg, model: drag.model, config: drag.config };
  };

  const startMove = (e, d) => {
    const n = EQ[d.model].units;
    drag = { kind: 'move', id: d.id, units: n, grab: uFromY(e.clientY) - d.u };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', d.id);
    const img = new Image(); img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; e.dataTransfer.setDragImage(img, 0, 0);
  };
  const startInstall = (e, g) => {
    const n = EQ[g.model].units;
    drag = { kind: 'install', ref: g.ref, model: g.model, config: g.config, units: n, grab: Math.floor((n - 1) / 2) };
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', g.ref);
  };
  const onOver = (e) => {
    if (!drag) return;
    e.preventDefault();
    const u = uFromY(e.clientY) - drag.grab;
    if (!over || over.u !== u) setOver(check(u));
  };
  const finish = () => { drag = null; setOver(null); };

  const doMove = (d, u) => {
    const hosted = state.contracts.filter((c) => c.serverId === d.id).length;
    const run = () => act(I.moveDevice(state, d.id, u), { sound: 'place' });
    if (hosted) {
      ui.confirm({
        title: 'Desligar ' + d.name + ' para mover?',
        text: 'Para reposicionar um servidor no rack é preciso desligá-lo. ' + hosted + ' cliente(s) ficarão ~30 min fora do ar. Dica: migre as VMs antes (Virtualização).',
        confirmLabel: 'Desligar e mover', danger: true, onConfirm: run,
      });
    } else run();
  };
  const onDrop = (e) => {
    e.preventDefault();
    if (!drag) return;
    const u = uFromY(e.clientY) - drag.grab;
    const dr = drag;
    finish();
    if (dr.kind === 'move') {
      const d = I.deviceById(state, dr.id);
      if (d && u !== d.u) doMove(d, u);
    } else {
      const r = act(I.installDevice(state, dr.ref, rack.id, u), { sound: 'place' });
      if (r.ok) setArmed(null);
    }
  };

  // Modo clique: U livres onde o item escolhido cabe
  const armedFits = {};
  if (armed) {
    const n = EQ[armed.model].units;
    for (let u = 1; u + n - 1 <= units; u++) if (I.slotFits(state, rack, u, n)) armedFits[u] = true;
  }
  const clickSlot = (u) => {
    if (!armed) return;
    const r = act(I.installDevice(state, armed.ref, rack.id, u), { sound: 'place' });
    if (r.ok) setArmed(null);
  };

  const off = (d) => !DCT.sim.power.deviceRunning(state, d);
  const range = (u, n) => 'U' + u + (n > 1 ? '–' + (u + n - 1) : '');
  const freeU = units - devices.reduce((s, d) => s + EQ[d.model].units, 0);

  return (
    <div className="rb">
      <div className="elev-head">
        <h4>Elevação do rack <span className="muted small">· {freeU}U livres</span></h4>
        <div className="seg">
          <button className={face === 'front' ? 'on' : ''} onClick={() => setFace('front')}>Frente</button>
          <button className={face === 'rear' ? 'on' : ''} onClick={() => setFace('rear')}>Traseira</button>
        </div>
      </div>
      <p className="rb-help"><GripVertical size={12} /> Arraste um equipamento para mudar de posição, ou arraste do estoque para a U desejada.</p>

      <div className="rb-stock">
        <div className="rb-stock-head">
          <h4>Estoque para racks</h4>
          {armed && <button className="link small" onClick={() => setArmed(null)}><X size={11} /> cancelar</button>}
        </div>
        {armed && <div className="rb-armed"><MousePointerClick size={13} /> Clique numa U destacada para instalar <b>{EQ[armed.model].name}</b>.</div>}
        {stock.length ? (
          <ul className="rb-items" data-tut="rb-stock">
            {stock.map((g) => {
              const m = EQ[g.model];
              const isArmed = armed && armed.key === g.key;
              return (
                <li key={g.key} draggable onDragStart={(e) => startInstall(e, g)} onDragEnd={finish}
                  className={isArmed ? 'armed' : ''} onClick={() => { play('click'); setArmed(isArmed ? null : g); }}
                  title="Arraste até a U desejada, ou clique e depois escolha a U">
                  <span className={'cat-ico cat-' + m.category}><CategoryIcon category={m.category} size={14} /></span>
                  <span className="rb-item-txt">
                    <b>{m.name} <span className="muted">×{g.count}</span></b>
                    <small>{m.units}U · {itemSpecs(g).slice(1, 4).join(' · ')}</small>
                  </span>
                  <button className="btn small" title="Instalar na primeira posição livre" onClick={(e) => { e.stopPropagation(); act(I.installDevice(state, g.ref, rack.id), { sound: 'place' }); }}><Wand2 size={12} /> Auto</button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rb-empty">Nenhum equipamento de rack no estoque. <button className="link" onClick={() => ui.setView('shop')}>Ir à Loja</button></div>
        )}
      </div>
      <div className="rb-frame">
        <div className="rb-nums" style={{ height: units * ROW }}>
          {Array.from({ length: units }, (_, i) => <span key={i} style={{ bottom: i * ROW, height: ROW }} className={used[i + 1] ? 'busy' : ''}>{i + 1}</span>)}
        </div>
        <div className={'rb-rack' + (armed ? ' armed' : '')} ref={ref} style={{ height: units * ROW }}
          onDragOver={onOver} onDrop={onDrop} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}>
          {Array.from({ length: units }, (_, i) => {
            const u = i + 1;
            if (used[u]) return null;
            const can = armedFits[u];
            return (
              <div key={u} className={'rb-slot' + (can ? ' can' : '')} style={{ bottom: i * ROW, height: ROW }}
                onClick={() => clickSlot(u)} title={armed ? (can ? 'Instalar ' + EQ[armed.model].name + ' em ' + range(u, EQ[armed.model].units) : 'Não cabe a partir daqui') : 'U' + u + ' livre'}>
                <span>U{u}</span>
              </div>
            );
          })}
          {devices.map((d) => {
            const m = EQ[d.model];
            const st = deviceStatus(state, snap, d);
            const moving = drag && drag.kind === 'move' && drag.id === d.id && over;
            return (
              <div key={d.id} draggable className={'rb-dev st-' + st.tone + (ui.selection === d.id ? ' sel' : '') + (moving ? ' ghosted' : '')}
                style={{ bottom: (d.u - 1) * ROW, height: m.units * ROW }}
                onDragStart={(e) => startMove(e, d)} onDragEnd={finish}
                onClick={() => { play('click'); ui.select(d.id); }}
                title={d.name + ' · ' + m.name + ' · ' + range(d.u, m.units) + ' · ' + st.label}>
                <Faceplate state={state} d={d} model={d.model} config={d.config} face={face} off={off(d)} />
                <span className="rb-label"><GripVertical size={10} />{d.name}</span>
                <span className={'rb-led t-' + st.tone} />
              </div>
            );
          })}
          {over && (
            <div className={'rb-ghost ' + (over.ok ? 'ok' : 'bad')} style={{ bottom: Math.max(0, over.u - 1) * ROW, height: over.units * ROW }}>
              <Faceplate state={state} d={null} model={over.model} config={over.config} face={face} off />
              <span className="rb-ghost-msg">{over.msg}</span>
            </div>
          )}
        </div>
      </div>

      <div className="muted small rb-foot">{U.fmtNum(I.rackNominalKW(state, rack), 2)} / {rm.maxKW} kW na PDU · {devices.length} equipamento(s)</div>
    </div>
  );
}
