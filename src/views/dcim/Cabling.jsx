/**
 * Cabeamento clicando nas portas: escolhe o equipamento A, clica numa porta
 * do painel frontal, escolhe o equipamento B (só os compatíveis), clica na
 * porta e no tipo de cabo. Portas ocupadas mostram o cabo e podem ser
 * desconectadas.
 */
import { useEffect, useState } from 'react';
import DCT from '../../game';
import { useUI, useAct } from '../../ui/UIContext';
import { U, EQ } from '../../ui/helpers';
import { Panel, Badge, Empty, Meter } from '../../components/common';
import { CategoryIcon } from '../../ui/icons';
import { Wand2, Trash2, Cable, ArrowRight, X, Search } from 'lucide-react';

const S = () => DCT.sim.dcim;
const DC = DCT.data.dcim;

/** Painel frontal com as portas do equipamento. */
export function PortPanel({ state, snap, dev, picked, onPick, allow, compact }) {
  const ifs = S().interfaces(dev);
  const groups = [];
  for (const i of ifs) {
    const key = i.mgmt ? 'mgmt' : i.media;
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, ports: [] }; groups.push(g); }
    g.ports.push(i);
  }
  return (
    <div className={'pp' + (compact ? ' compact' : '')}>
      {groups.map((g, gi) => (
        <div key={gi} className={'pp-group ' + g.key + (g.ports.length > 4 ? ' two' : '')}>
          {g.ports.map((i) => {
            const cable = S().cableOn(state, dev.id, i.name);
            const circuit = S().circuitOn(state, dev.id, i.name);
            const st = S().ifaceState(state, dev.id, i.name);
            const load = cable ? snap.net.cableLoad[cable.id] || 0 : 0;
            const ok = allow ? allow(i) : true;
            const cls = ['pp-port', g.key, cable ? (cable.status !== 'ok' ? 'bad' : st !== 'up' ? 'down' : 'used') : circuit ? 'ckt' : 'free', picked === i.name ? 'picked' : '', !ok ? 'no' : '', load > 0 ? 'traffic' : ''].join(' ');
            const title = i.name + ' — ' + i.label + (i.mgmt ? ' (gerência)' : '') + (cable ? '\nCabo ' + cable.name + ' → ' + S().endLabel(state, S().peerOf(cable, dev.id)) : circuit ? '\nCircuito da operadora' : '\nLivre');
            return (
              <button key={i.name} className={cls} title={title} disabled={!ok && !cable} onClick={() => onPick && onPick(i, cable)}>
                <span className="pp-jack"><i /></span>
                <small>{i.name.replace(/^(GigabitEthernet|TenGigabitEthernet|Ethernet|ether|sfp-sfpplus|qsfp28-|xe-0\/0\/|et-0\/0\/|ge-0\/0\/)/, '')}</small>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function DevPicker({ state, devs, value, onPick, label }) {
  const [q, setQ] = useState('');
  const I = DCT.sim.infra;
  const list = devs.filter((d) => !q || (d.name + ' ' + EQ[d.model].name).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="cb-picker">
      <div className="cb-picker-head"><span>{label}</span><div className="cb-search"><Search size={12} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar…" /></div></div>
      <div className="cb-list">
        {list.map((d) => {
          const ports = S().interfaces(d).length, used = S().portsUsed(state, d);
          return (
            <button key={d.id} className={'cb-dev' + (value === d.id ? ' on' : '')} onClick={() => onPick(d.id)}>
              <CategoryIcon category={EQ[d.model].category} size={14} />
              <span><b>{d.name}</b><small>{(I.floorById(state, d.rackId) || {}).name} · {EQ[d.model].name}</small></span>
              <em className={used >= ports ? 'full' : ''}>{used}/{ports}</em>
            </button>
          );
        })}
        {!list.length && <div className="muted small" style={{ padding: 10 }}>Nenhum equipamento.</div>}
      </div>
    </div>
  );
}

export default function Cabling({ state, snap }) {
  const ui = useUI();
  const act = useAct();
  const I = DCT.sim.infra;
  const [a, setA] = useState('');
  const [ai, setAi] = useState('');
  const [b, setB] = useState('');
  const [bi, setBi] = useState('');
  const [type, setType] = useState('');
  const [peek, setPeek] = useState(null); // cabo clicado numa porta ocupada
  const draft = ui.cableDraft;
  useEffect(() => {
    if (draft) { setA(draft.dev); setAi(draft.iface); setB(''); setBi(''); setType(''); ui.setCableDraft(null); }
  }, [draft]);

  const devA = I.deviceById(state, a), devB = I.deviceById(state, b);
  const iA = devA && ai ? S().ifaceOf(devA, ai) : null;
  const candidatesB = devA ? state.devices.filter((d) => d.id !== a && (() => {
    const ca = EQ[devA.model].category, cb = EQ[d.model].category;
    if (ca === 'server' || (iA && iA.mgmt)) return cb === 'switch';
    if (cb === 'server') return ca === 'switch';
    return true;
  })()) : [];
  const iB = devB && bi ? S().ifaceOf(devB, bi) : null;
  const types = devA && devB && iA && iB ? S().cableTypesFor(state, devA, iA, devB, iB) : [];
  const t = type && types.includes(type) ? type : types[0];
  const check = devA && devB && ai && bi ? S().canConnect(state, a, ai, b, bi, t) : null;
  const dist = devA && devB ? S().rackDistance(state, devA, devB) : null;

  const pickA = (i, cable) => { if (cable) { setPeek(cable); return; } setPeek(null); setAi(i.name); setBi(''); };
  const pickB = (i, cable) => { if (cable) { setPeek(cable); return; } setPeek(null); setBi(i.name); };
  const connect = () => {
    const r = act(S().connect(state, a, ai, b, bi, t), { sound: 'place' });
    if (r.ok) { setAi(''); setBi(''); }
  };
  const autoAll = () => {
    const order = ['router', 'switch', 'server'];
    const before = state.cables.length;
    for (const d of state.devices.slice().sort((x, y) => order.indexOf(EQ[x.model].category) - order.indexOf(EQ[y.model].category))) S().autoConnect(state, d);
    const n = state.cables.length - before;
    act({ ok: n > 0, msg: n ? n + ' cabo(s) conectado(s).' : 'Nada para cabear automaticamente (portas ou switches indisponíveis).' }, { sound: 'place' });
  };
  const autoMgmt = () => {
    let n = 0;
    for (const s of I.servers(state)) if (S().autoConnectMgmt(state, s)) n++;
    act({ ok: n > 0, msg: n ? n + ' BMC(s) ligado(s) à rede de gerência.' : 'Nenhum BMC livre com porta RJ45 disponível no switch do rack.' }, { sound: 'place' });
  };
  const cables = state.cables.slice().sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
  const allowB = (i) => !iA || i.media === iA.media && !(iA.mgmt && EQ[devB.model].category === 'server');

  if (!state.devices.length) return <Empty>Nenhum equipamento instalado.</Empty>;
  return (
    <>
      <Panel title={<><Cable size={14} /> Passar um cabo</>} right={
        <div className="row-gap">
          <button className="btn small" onClick={autoAll}><Wand2 size={13} /> Cabear desconectados</button>
          <button className="btn small" onClick={autoMgmt}><Wand2 size={13} /> Ligar BMCs (gerência OOB)</button>
        </div>}>
        <div className="cb-grid">
          <DevPicker state={state} devs={state.devices} value={a} label="Equipamento A" onPick={(id) => { setA(id); setAi(''); setB(''); setBi(''); setPeek(null); }} />
          <div className="cb-work">
            <div className="cb-end">
              <div className="cb-end-head"><b>A</b> {devA ? <>{devA.name} <span className="muted">· {EQ[devA.model].name}</span></> : <span className="muted">Escolha o equipamento A na lista</span>}</div>
              {devA && <PortPanel state={state} snap={snap} dev={devA} picked={ai} onPick={pickA} />}
              {devA && <div className="cb-hint">{iA ? <>Porta <b>{iA.name}</b> · {iA.label}{iA.mgmt ? ' (gerência)' : ''}</> : '2 · Clique numa porta livre'}</div>}
            </div>
            <div className="cb-arrow"><ArrowRight size={18} /></div>
            <div className="cb-end">
              <div className="cb-end-head"><b>B</b>
                {iA ? (
                  <select value={b} onChange={(e) => { setB(e.target.value); setBi(''); setPeek(null); }}>
                    <option value="">3 · Equipamento B…</option>
                    {candidatesB.map((d) => <option key={d.id} value={d.id}>{d.name} · {EQ[d.model].name} ({(I.floorById(state, d.rackId) || {}).name})</option>)}
                  </select>
                ) : <span className="muted">Escolha antes a porta de A</span>}
              </div>
              {devB && <PortPanel state={state} snap={snap} dev={devB} picked={bi} onPick={pickB} allow={allowB} />}
              {devB && <div className="cb-hint">{iB ? <>Porta <b>{iB.name}</b> · {iB.label}</> : '4 · Clique numa porta livre compatível'}{dist != null && <> · distância entre racks: {dist} posição(ões)</>}</div>}
            </div>
          </div>
        </div>
        {peek && (
          <div className="cb-peek">
            <Cable size={15} /> <b>{peek.name}</b> {S().endLabel(state, peek.a)} ↔ {S().endLabel(state, peek.b)} <span className="muted">· {DC.cableTypes[peek.type].label} · {S().fmtMbps(S().cableMbps(state, peek))}</span>
            <div className="spacer" />
            <button className="btn small danger" onClick={() => { act(S().disconnect(state, peek.id), { sound: 'click' }); setPeek(null); }}><Trash2 size={13} /> Desconectar</button>
            <button className="icon-btn" onClick={() => setPeek(null)}><X size={14} /></button>
          </div>
        )}
        {iA && iB && (
          <div className="cb-types">
            {types.map((x) => {
              const ct = DC.cableTypes[x];
              return (
                <button key={x} className={'cb-type ' + x + (t === x ? ' on' : '')} onClick={() => setType(x)}>
                  <i /> <b>{ct.label}</b><small>{U.fmtMoney(ct.cost)} · até {ct.maxTiles} posições</small>
                </button>
              );
            })}
            {!types.length && <span className="c-red small">Nenhum cabo serve para essas portas.</span>}
            <div className="spacer" />
            {check && <span className={'small ' + (check.ok ? 'c-green' : 'c-red')}>{check.ok ? 'Link de ' + S().fmtMbps(check.mbps) + ' · ' + U.fmtMoney(check.cost) : check.msg}</span>}
            <button className="btn primary" disabled={!check || !check.ok} onClick={connect}>Conectar</button>
          </div>
        )}
        <div className="cb-legend">
          <span><i className="free" /> livre</span><span><i className="used" /> em uso</span><span><i className="traffic" /> com tráfego</span>
          <span><i className="down" /> desativada</span><span><i className="bad" /> cabo com defeito</span><span><i className="ckt" /> circuito</span>
          <span className="muted">RJ45 usa Cat6; SFP/QSFP usam DAC (racks vizinhos) ou fibra. BMC na rede de gerência deixa os reparos 25% mais rápidos.</span>
        </div>
      </Panel>
      <Panel title={'Cabos (' + cables.length + ')'}>
        {cables.length ? (
          <div className="table-wrap">
            <table className="table dcim-table">
              <thead><tr><th>Cabo</th><th>Lado A</th><th>Lado B</th><th>Tipo</th><th>Velocidade</th><th>Uso</th><th>Status</th><th /></tr></thead>
              <tbody>
                {cables.map((c) => {
                  const mbps = S().cableMbps(state, c);
                  const load = snap.net.cableLoad[c.id] || 0;
                  return (
                    <tr key={c.id}>
                      <td className="mono"><span className={'cb-swatch ' + c.type} />{c.name}</td>
                      <td>{S().endLabel(state, c.a)}</td>
                      <td>{S().endLabel(state, c.b)}</td>
                      <td className="muted">{DC.cableTypes[c.type].label}</td>
                      <td className="mono">{S().fmtMbps(mbps)}</td>
                      <td className="usage-cell">{load ? <><Meter value={load} max={mbps} small /><span className="mono small">{U.fmtNum(load)} Mbps</span></> : <span className="muted">—</span>}</td>
                      <td><Badge tone={c.status === 'ok' ? 'green' : c.status === 'repairing' ? 'amber' : 'red'}>{c.status === 'ok' ? 'Conectado' : c.status === 'repairing' ? 'Em reparo' : 'Defeito'}</Badge></td>
                      <td className="right"><button className="icon-btn" title="Remover cabo" onClick={() => act(S().disconnect(state, c.id), { sound: 'click' })}><Trash2 size={14} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nenhum cabo. Com o cabeamento automático ligado, os equipamentos são conectados ao serem instalados.</Empty>}
      </Panel>
    </>
  );
}
