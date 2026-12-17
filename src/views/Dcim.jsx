/**
 * DCIM / IPAM, no estilo do NetBox, em formato visual: topologia de rede ao
 * vivo, cabeamento clicando nas portas, alimentação A/B por rack, mapa de
 * endereços IP, circuitos e tenants.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, deviceStatus } from '../ui/helpers';
import { Panel, Badge, Empty } from '../components/common';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import EquipmentArt from '../components/EquipmentArt';
import Topology from './dcim/Topology';
import Cabling from './dcim/Cabling';
import PowerFeeds from './dcim/PowerFeeds';
import IpMap from './dcim/IpMap';
import Edge from './dcim/Edge';
import Electrical from './dcim/Electrical';
import Capacity from './dcim/Capacity';
import { Server, Cable, Globe, Zap, Network, Users, Share2, Search, Route, PlugZap, TrendingUp } from 'lucide-react';

const DC = DCT.data.dcim;
const S = () => DCT.sim.dcim;
const CAT_LABEL = DCT.data.categoryLabels;

const devName = (state, id) => (DCT.sim.infra.deviceById(state, id) || {}).name || '?';
const rackName = (state, d) => (DCT.sim.infra.floorById(state, d.rackId) || {}).name || '—';

/* ---------------- Dispositivos ---------------- */

function Devices({ state, snap }) {
  const ui = useUI();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [prob, setProb] = useState(false);
  const all = state.devices.slice().sort((a, b) => rackName(state, a).localeCompare(rackName(state, b)) || b.u - a.u);
  if (!all.length) return <Empty>Nenhum equipamento instalado. Posicione um rack e instale equipamentos nele.</Empty>;
  const cats = [...new Set(all.map((d) => EQ[d.model].category))];
  const devs = all.filter((d) => (cat === 'all' || EQ[d.model].category === cat)
    && (!q || (d.name + ' ' + EQ[d.model].name + ' ' + rackName(state, d)).toLowerCase().includes(q.toLowerCase()))
    && (!prob || deviceStatus(state, snap, d).tone !== 'green'));
  return (
    <Panel title={'Dispositivos (' + devs.length + ')'} right={
      <div className="row-gap">
        <div className="sp-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, modelo ou rack…" /></div>
        <button className={'chip' + (cat === 'all' ? ' on' : '')} onClick={() => setCat('all')}>Todos</button>
        {cats.map((c) => <button key={c} className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}><CategoryIcon category={c} size={12} /> {CAT_LABEL[c]}</button>)}
        <button className={'chip' + (prob ? ' on' : '')} onClick={() => setProb(!prob)}>Só com problema</button>
      </div>}>
      <div className="table-wrap">
        <table className="table dcim-table dv-table">
          <thead><tr><th /><th>Nome</th><th>Modelo</th><th>Rack / U</th><th>Status</th><th>IP primário</th><th>Portas</th><th>Fontes</th></tr></thead>
          <tbody>
            {devs.map((d) => {
              const st = deviceStatus(state, snap, d);
              const ip = state.ipam.ips.find((i) => i.dev === d.id && i.role === 'primary') || state.ipam.ips.find((i) => i.dev === d.id && i.role === 'mgmt');
              const feeds = S().feedsOf(d);
              const ports = S().interfaces(d).length, used = S().portsUsed(state, d);
              return (
                <tr key={d.id} className={'click' + (ui.selection === d.id ? ' sel' : '')} onClick={() => ui.select(d.id)}>
                  <td className="dv-thumb"><EquipmentArt model={d.model} config={d.config} view="front" /></td>
                  <td><span className="dev-cell"><CategoryIcon category={EQ[d.model].category} size={14} /><b>{d.name}</b></span></td>
                  <td>{EQ[d.model].name}</td>
                  <td>{rackName(state, d)} <span className="mono muted">U{d.u}</span></td>
                  <td><Badge tone={st.tone}>{st.label}</Badge></td>
                  <td className="mono">{ip ? ip.address + '/' + ip.len : '—'}</td>
                  <td><span className="dv-ports"><i style={{ width: (ports ? (used / ports) * 100 : 0) + '%' }} /></span><span className="mono small">{used}/{ports}</span></td>
                  <td className="mono">{feeds.map((f, i) => <span key={i} className={'dv-feed f' + f}>{f}</span>)}{feeds.length > 1 && new Set(feeds).size === 1 && <span className="c-amber" title="Todas as fontes na mesma PDU"> ⚠</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/* ---------------- Circuitos ---------------- */

function CircuitCard({ state, snap, role }) {
  const act = useAct();
  const key = role === 'redundant' ? 'redundantTerm' : 'term';
  const term = state.isp[key];
  const plan = DCT.data.ispPlans[state.isp.plan];
  const routers = DCT.sim.infra.devicesOf(state, 'router');
  const termDev = term && DCT.sim.infra.deviceById(state, term.dev);
  const port = termDev && S().ifaceOf(termDev, term.iface);
  const active = snap.net.activeCircuit === role;
  const down = role === 'primary' ? !state.isp.up : state.isp.up2 === false;
  const cid = DCT.sim.network.providerName(state, role).replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() + (role === 'redundant' ? '/DIA/077104' : '/IP/048213');
  const other = role === 'redundant' ? state.isp.term : state.isp.redundantTerm;
  const sameRouter = term && other && term.dev === other.dev;
  const value = term ? term.dev + '|' + term.iface : '';
  return (
    <div className={'circuit' + (active ? ' active' : '')}>
      <div className="circuit-head">
        <b>{DCT.sim.network.providerName(state, role)}</b> <span className="muted small">AS{DCT.sim.network.carrier(state, role).asn}</span>
        <span className="mono muted">{cid}</span>
        <Badge tone={active || (role === 'redundant' && snap.net.activeActive) ? 'green' : down ? 'red' : term ? 'blue' : 'amber'}>
          {active || (role === 'redundant' && snap.net.activeActive) ? 'Ativo' : down ? 'Fora do ar' : term ? 'Standby' : 'Sem terminação'}
        </Badge>
      </div>
      <div className="circuit-row"><span>Velocidade contratada</span><b className="mono">{S().fmtMbps(plan.mbps)}</b></div>
      <div className="circuit-row"><span>Terminação (Z)</span>
        <select value={value} onChange={(e) => { const [d, i] = e.target.value.split('|'); if (d) act(S().terminate(state, role, d, i)); }}>
          <option value="">Selecione uma porta de roteador…</option>
          {routers.map((r) => S().interfaces(r).filter((i) => !S().ifaceBusy(state, r.id, i.name) || (term && term.dev === r.id && term.iface === i.name)).map((i) => (
            <option key={r.id + i.name} value={r.id + '|' + i.name}>{r.name} {i.name} — {i.label}</option>
          )))}
        </select>
      </div>
      {port && port.mbps < plan.mbps && <div className="warn-line">A porta {term.iface} ({port.label}) limita o circuito a {S().fmtMbps(port.mbps)}.</div>}
      {sameRouter && <div className="warn-line">Os dois circuitos terminam no mesmo roteador: ele é um ponto único de falha.</div>}
      {!routers.length && <div className="warn-line">Instale um roteador para terminar o circuito.</div>}
    </div>
  );
}

function Circuits({ state, snap }) {
  if (state.isp.plan === 'none') return <Empty>Nenhum circuito contratado. Contrate um link em Loja › Serviços.</Empty>;
  return (
    <>
      <div className="circuit-grid">
        <CircuitCard state={state} snap={snap} role="primary" />
        {state.isp.redundant ? <CircuitCard state={state} snap={snap} role="redundant" /> : <Empty>Sem circuito redundante. Contrate em Loja › Serviços.</Empty>}
      </div>
      <Panel title="Resumo do trânsito IP">
        <div className="kv-grid">
          <span>Link efetivo</span><b className="mono">{S().fmtMbps(snap.net.linkMbps)}</b>
          <span>Porta de terminação</span><b className="mono">{snap.net.portMbps ? S().fmtMbps(snap.net.portMbps) : '—'}</b>
          <span>Vazão do roteador de borda</span><b className="mono">{snap.net.routerMbps ? S().fmtMbps(snap.net.routerMbps) : '—'}</b>
          <span>Demanda dos clientes</span><b className="mono">{U.fmtNum(snap.demandMbps)} Mbps</b>
        </div>
        {!snap.net.internetUp && <div className="warn-line">{snap.net.internetReason}</div>}
      </Panel>
    </>
  );
}

/* ---------------- Tenants ---------------- */

function Tenants({ state, snap }) {
  const ui = useUI();
  if (!state.contracts.length) return <Empty>Nenhum tenant. Cada contrato assinado vira um tenant com VLAN, rede privada e IPs públicos próprios.</Empty>;
  return (
    <div className="tn-grid">
      {state.contracts.map((c) => {
        const ips = state.ipam.ips.filter((i) => i.tenant === c.id);
        const net = state.ipam.prefixes.find((p) => p.tenant === c.id);
        const info = snap.contracts[c.id];
        const tone = info.level === 'ok' ? 'green' : info.level === 'warn' ? 'amber' : 'red';
        return (
          <button key={c.id} className={'tn-card t-' + tone + (ui.selection === c.serverId ? ' sel' : '')} onClick={() => ui.select(c.serverId)}>
            <header><b>{c.client}</b><Badge tone={tone}>{info.label}</Badge></header>
            <small className="muted">{DCT.data.clientTypes[c.type].label} · {U.fmtMoney(c.monthly)}/mês</small>
            <div className="tn-net">
              <span className="ip-vlan">VLAN {c.vlan ?? '—'}</span>
              <span className="mono">{net ? net.prefix : '—'}</span>
            </div>
            <div className="tn-ips">{ips.length ? ips.map((i) => <span key={i.id} className="mono">{i.address}</span>) : <span className="muted">sem IP público</span>}</div>
            <div className="tn-srv"><Server size={12} /> {devName(state, c.serverId)} <span className="muted">· {c.req.vcpu} vCPU · {U.fmtRam(c.req.ramGB)} · {c.req.mbps} Mbps</span></div>
          </button>
        );
      })}
    </div>
  );
}

const TABS = [
  { id: 'topology', label: 'Topologia', icon: Share2 },
  { id: 'devices', label: 'Dispositivos', icon: Server },
  { id: 'cables', label: 'Cabos', icon: Cable },
  { id: 'circuits', label: 'Circuitos', icon: Globe },
  { id: 'edge', label: 'Internet (BGP)', icon: Route },
  { id: 'power', label: 'Energia A/B', icon: Zap },
  { id: 'electrical', label: 'Elétrica', icon: PlugZap },
  { id: 'ipam', label: 'IPAM', icon: Network },
  { id: 'tenants', label: 'Tenants', icon: Users },
  { id: 'capacity', label: 'Capacidade', icon: TrendingUp },
];

export default function Dcim() {
  const { state, snap } = useGame();
  const ui = useUI();
  const tab = TABS.some((t) => t.id === ui.dcimTab) ? ui.dcimTab : 'topology';
  const net = snap.net;
  const portsAll = U.sum(state.devices, (d) => S().interfaces(d).length);
  const portsUsed = U.sum(state.devices, (d) => S().portsUsed(state, d));
  const badCables = state.cables.filter((c) => c.status !== 'ok').length;
  const racks = DCT.sim.infra.racks(state);
  const noAB = state.devices.filter((d) => { const f = S().feedsOf(d); return f.length > 1 && new Set(f).size === 1; }).length;
  const tripped = U.sum(racks, (r) => S().trippedFeeds(state, r.id).length);
  const pubFree = S().publicFree(state);
  const tenantsBad = state.contracts.filter((c) => snap.contracts[c.id].level !== 'ok').length;
  const problems = state.devices.filter((d) => deviceStatus(state, snap, d).tone === 'red').length;
  const kpi = {
    topology: { v: net.internetUp ? S().fmtMbps(net.linkMbps) : 'offline', sub: net.internetUp ? 'link ativo' : net.internetReason, tone: net.internetUp ? 'green' : 'red' },
    devices: { v: state.devices.length, sub: problems ? problems + ' com falha' : 'todos ok', tone: problems ? 'red' : 'green' },
    cables: { v: state.cables.length, sub: badCables ? badCables + ' com defeito' : portsUsed + '/' + portsAll + ' portas', tone: badCables ? 'red' : '' },
    circuits: { v: state.isp.plan === 'none' ? 0 : state.isp.redundant ? 2 : 1, sub: net.activeCircuit === 'redundant' ? 'em failover' : state.isp.redundant ? 'com redundância' : 'sem redundância', tone: net.activeCircuit === 'redundant' ? 'amber' : '' },
    power: { v: racks.length + ' racks', sub: tripped ? tripped + ' PDU desarmada' : noAB ? noAB + ' sem A+B' : 'A+B ok', tone: tripped ? 'red' : noAB ? 'amber' : 'green' },
    edge: { v: DCT.sim.bgp.asn(state) ? 'AS' + DCT.sim.bgp.asn(state).asn : 'sem ASN', sub: DCT.sim.bgp.ix(state) ? DCT.sim.bgp.ix(state).name : snap.edge.latency.ms + ' ms até o Brasil', tone: DCT.sim.bgp.ix(state) ? 'green' : '' },
    electrical: (() => { const t = DCT.sim.electrical.tier(state, snap).tier; return { v: t ? 'Tier ' + ['', 'I', 'II', 'III', 'IV'][t] : 'sem Tier', sub: 'unifilar e redundância', tone: t >= 3 ? 'green' : t ? '' : 'amber' }; })(),
    ipam: { v: pubFree, sub: 'IPv4 público livre', tone: pubFree === 0 ? 'red' : pubFree < 3 ? 'amber' : '' },
    tenants: { v: state.contracts.length, sub: tenantsBad ? tenantsBad + ' com problema' : 'todos ok', tone: tenantsBad ? 'amber' : '' },
    capacity: (() => {
      const F = DCT.sim.capacity.forecast(state, snap);
      const hot = F.reduce((m, f) => (Number.isFinite(f.pct) && f.pct > (m ? m.pct : -1) ? f : m), null);
      const soon = F.filter((f) => f.days != null && f.days <= 365 && f.cap > 0).sort((a, b) => a.days - b.days)[0];
      const tone = F.some((f) => f.tone === 'red') ? 'red' : F.some((f) => f.tone === 'amber') ? 'amber' : 'green';
      return { v: hot ? Math.round(hot.pct * 100) + '%' : '—', sub: soon ? soon.label + (soon.days ? ' em ~' + Math.round(soon.days) + ' d' : ' esgotado') : hot ? hot.label + ' (maior uso)' : 'sem dados', tone };
    })(),
  };
  return (
    <div className="view-scroll dcim">
      <div className="dcim-head">
        <h1 className="view-title">DCIM / IPAM</h1>
        <label className="toggle small">
          <input type="checkbox" checked={state.settings.autoCable} onChange={(e) => { play('toggle'); state.settings.autoCable = e.target.checked; DCT.engine.refresh(); }} />
          Cabeamento automático ao instalar
        </label>
      </div>
      <div className="dc-tabs">
        {TABS.map((t) => {
          const k = kpi[t.id];
          return (
            <button key={t.id} className={'dc-tab' + (tab === t.id ? ' on' : '') + (k.tone ? ' k-' + k.tone : '')} onClick={() => { play('click'); ui.setDcimTab(t.id); }}>
              <span className="dc-tab-l"><t.icon size={14} /> {t.label}</span>
              <b>{k.v}</b>
              <small>{k.sub}</small>
            </button>
          );
        })}
      </div>
      {tab === 'topology' && <Topology state={state} snap={snap} />}
      {tab === 'devices' && <Devices state={state} snap={snap} />}
      {tab === 'cables' && <Cabling state={state} snap={snap} />}
      {tab === 'circuits' && <Circuits state={state} snap={snap} />}
      {tab === 'power' && <PowerFeeds state={state} />}
      {tab === 'edge' && <Edge state={state} snap={snap} />}
      {tab === 'electrical' && <Electrical state={state} snap={snap} />}
      {tab === 'ipam' && <IpMap state={state} />}
      {tab === 'tenants' && <Tenants state={state} snap={snap} />}
      {tab === 'capacity' && <Capacity state={state} snap={snap} />}
    </div>
  );
}
