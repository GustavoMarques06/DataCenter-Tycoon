/**
 * Upgrade de servidor com peças avulsas: escolhe o tipo (CPU, memória,
 * discos, fontes), a peça compatível, adicionar ou trocar tudo, e vê o
 * antes/depois. Peças que faltam podem ser compradas na hora.
 */
import { useState } from 'react';
import DCT from '../game';
import { useAct } from '../ui/UIContext';
import { U, EQ } from '../ui/helpers';
import { Modal } from './Overlays';
import PartArt from './PartArt';
import { Cpu, MemoryStick, HardDrive, PlugZap, AlertTriangle, Power, ArrowRight } from 'lucide-react';

const KINDS = [
  { id: 'mem', label: 'Memória', icon: MemoryStick },
  { id: 'drive', label: 'Discos', icon: HardDrive },
  { id: 'cpu', label: 'Processador', icon: Cpu },
  { id: 'psu', label: 'Fontes', icon: PlugZap },
];
const FIELD = { cpu: ['cpu', 'cpuCount'], mem: ['mem', 'memCount'], drive: ['drive', 'driveCount'], psu: ['psu', 'psuCount'] };

export function partLabel(kind, id) {
  const p = DCT.sim.market.partInfo(kind, id);
  if (!p) return '—';
  if (kind === 'cpu') return p.name + ' · ' + p.cores + 'C/' + p.threads + 'T ' + p.ghz + ' GHz · ' + p.tdp + ' W';
  if (kind === 'mem') return p.name;
  if (kind === 'drive') return p.name + ' · ' + p.iface + ' ' + p.media;
  return p.name;
}

export default function UpgradeModal({ state, target, onClose }) {
  const act = useAct();
  const M = DCT.sim.market;
  const dev = DCT.sim.infra.deviceById(state, target);
  const item = dev ? null : state.inventory.find((x) => x.id === target);
  const obj = dev || item;
  const [kind, setKind] = useState('mem');
  const c = obj ? obj.config : null;
  const [mode, setMode] = useState('add');
  const [part, setPart] = useState(c ? c.mem : null);
  const [count, setCount] = useState(2);
  if (!obj) return null;
  const m = EQ[obj.model];
  const pickKind = (k) => { setKind(k); setPart(c[FIELD[k][0]]); setMode('add'); setCount(k === 'cpu' || k === 'psu' ? 1 : 2); };
  const compat = M.compatible(obj.model, kind);
  const op = { kind, part, count, mode };
  const plan = M.planUpgrade(state, target, op);
  const missing = plan.missing;
  const pInfo = M.partInfo(kind, part);
  const fixedCount = mode === 'replace' && (kind === 'cpu' || kind === 'psu');
  const needN = mode === 'add' ? count : fixedCount ? c[FIELD[kind][1]] : count;
  const have = part ? M.partCount(state, kind, part) : 0;
  const buyCost = missing && pInfo ? pInfo.price * missing.n : 0;
  const before = DCT.sim.hw.specs(obj);
  const after = plan.specs || null;

  const apply = () => {
    if (missing) { const r = M.buyPart(state, kind, part, missing.n); if (!r.ok) { act(r); return; } }
    const r = act(M.upgrade(state, target, op), { sound: 'success' });
    if (r.ok) onClose();
  };

  const row = (label, a, b, fmt, lowerBetter) => {
    const better = lowerBetter ? b < a : b > a;
    const worse = lowerBetter ? b > a : b < a;
    return <tr key={label}><th>{label}</th><td>{fmt(a)}</td><td><ArrowRight size={12} /></td><td className={b == null ? 'muted' : better ? 'c-green' : worse ? 'c-amber' : ''}>{b == null ? '—' : fmt(b)}</td></tr>;
  };

  return (
    <Modal title={'Upgrade — ' + (dev ? dev.name + ' · ' : '') + m.name} onClose={onClose} className="wide"
      actions={<>
        {missing && plan.ok === false && <span className="muted small">Faltam {missing.n}× — compra automática por {U.fmtMoney(buyCost)}</span>}
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!(plan.ok || missing) || (missing && state.money < buyCost)} onClick={apply}>
          {missing ? 'Comprar ' + missing.n + ' e aplicar' : 'Aplicar upgrade'}
        </button>
      </>}>
      <div className="up-kinds">
        {KINDS.map((k) => { const Ic = k.icon; return <button key={k.id} className={'up-kind' + (kind === k.id ? ' on' : '')} onClick={() => pickKind(k.id)}><Ic size={16} />{k.label}</button>; })}
      </div>
      <div className="up-grid">
        <div className="up-form">
          <div className="up-now"><span className="muted">Instalado agora</span><b>{c[FIELD[kind][1]]}× {partLabel(kind, c[FIELD[kind][0]])}</b></div>
          <div className="seg up-mode">
            <button className={mode === 'add' ? 'on' : ''} onClick={() => { setMode('add'); setPart(c[FIELD[kind][0]]); }}>Adicionar mais</button>
            <button className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>Trocar todos</button>
          </div>
          <label className="cfg-field"><span>Peça</span>
            <select value={part || ''} onChange={(e) => setPart(e.target.value)} disabled={mode === 'add'}>
              {compat.map((id) => <option key={id} value={id}>{partLabel(kind, id)} · {U.fmtMoney(M.partInfo(kind, id).price)} · estoque {M.partCount(state, kind, id)}</option>)}
            </select>
            {mode === 'add' && <small className="muted">Para adicionar, o modelo precisa ser igual ao já instalado.</small>}
          </label>
          {!fixedCount && (
            <label className="cfg-field"><span>{mode === 'add' ? 'Quantidade a adicionar' : 'Quantidade total'}</span>
              <input type="number" min="1" max="32" value={count} onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))} />
            </label>
          )}
          <div className="up-stock">Estoque de peças: <b>{have}</b> · necessário: <b>{needN}</b></div>
          {(plan.ok || missing) && plan.downtime && <div className="up-warn"><Power size={14} /> CPU e memória exigem desligar o servidor: os clientes ficam ~30 min fora.</div>}
          {(plan.ok || missing) && !plan.downtime && dev && <div className="up-ok">Hot-swap: sem parar os clientes.</div>}
          {!plan.ok && !missing && <div className="up-err"><AlertTriangle size={14} /> {plan.msg}</div>}
          {mode === 'replace' && Object.keys(plan.back || {}).length > 0 && <div className="muted small">As peças retiradas voltam para o estoque de peças (podem ser vendidas).</div>}
        </div>
        <div className="up-right">
        <div className="up-art"><PartArt kind={kind} part={part} /><span>{pInfo ? pInfo.name : ''}</span></div>
        <table className="up-diff">
          <thead><tr><th /><th>Antes</th><th /><th>Depois</th></tr></thead>
          <tbody>
            {row('vCPU', before.vcpu, after && after.vcpu, (x) => U.fmtNum(x))}
            {row('Memória', before.ramGB, after && after.ramGB, U.fmtRam)}
            {row('Armazenamento útil', before.storageGB, after && after.storageGB, U.fmtStorage)}
            {row('Consumo máximo', before.nominalW, after && after.nominalW, (x) => U.fmtNum(x) + ' W', true)}
          </tbody>
        </table>
        </div>
      </div>
    </Modal>
  );
}
