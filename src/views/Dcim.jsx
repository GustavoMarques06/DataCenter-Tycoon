/**
 * DCIM / IPAM, no estilo do NetBox: dispositivos, cabos, circuitos,
 * alimentação (PDU A/B), prefixos/IPs/VLANs e tenants.
 */
import { useEffect, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, deviceStatus } from '../ui/helpers';
import { Panel, Badge, Empty, Meter } from '../components/common';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import { Server, Cable, Globe, Zap, Network, Users, Wand2, PlugZap, Trash2 } from 'lucide-react';

const DC = DCT.data.dcim;
const S = () => DCT.sim.dcim;
const CAT_LABEL = DCT.data.categoryLabels;
const ROLE_LABEL = { mgmt: 'Gerência', servers: 'Servidores', public: 'Público', tenant: 'Tenant' };
const IP_ROLE = { mgmt: 'Gerência', primary: 'Primário', gateway: 'Gateway', vip: 'Público do cliente', host: 'Host' };

const TABS = [
  { id: 'devices', label: 'Dispositivos', icon: Server },
  { id: 'cables', label: 'Cabos', icon: Cable },
  { id: 'circuits', label: 'Circuitos', icon: Globe },
  { id: 'power', label: 'Energia', icon: Zap },
  { id: 'ipam', label: 'IPAM', icon: Network },
  { id: 'tenants', label: 'Tenants', icon: Users },
];

const devName = (state, id) => (DCT.sim.infra.deviceById(state, id) || {}).name || '?';
const rackName = (state, d) => (DCT.sim.infra.floorById(state, d.rackId) || {}).name || '—';

/* ---------------- Dispositivos ---------------- */

function Devices({ state, snap }) {
  const ui = useUI();
  const devs = state.devices.slice().sort((a, b) => rackName(state, a).localeCompare(rackName(state, b)) || b.u - a.u);
  if (!devs.length) return <Empty>Nenhum equipamento instalado. Posicione um rack e instale equipamentos nele.</Empty>;
  return (
    <div className="table-wrap">
      <table className="table dcim-table">
        <thead><tr><th>Nome</th><th>Função</th><th>Modelo</th><th>Rack</th><th>U</th><th>Status</th><th>IP primário</th><th>Interfaces</th><th>Fontes</th></tr></thead>
        <tbody>
          {devs.map((d) => {
            const st = deviceStatus(state, snap, d);
            const ip = state.ipam.ips.find((i) => i.dev === d.id && i.role === 'primary') || state.ipam.ips.find((i) => i.dev === d.id && i.role === 'mgmt');
            const feeds = S().feedsOf(d);
            return (
              <tr key={d.id} className={'click' + (ui.selection === d.id ? ' sel' : '')} onClick={() => ui.select(d.id)}>
                <td><span className="dev-cell"><CategoryIcon category={EQ[d.model].category} size={14} /><b>{d.name}</b></span></td>
                <td className="muted">{CAT_LABEL[EQ[d.model].category]}</td>
                <td>{EQ[d.model].name}</td>
                <td>{rackName(state, d)}</td>
                <td className="mono">{d.u}</td>
                <td><Badge tone={st.tone}>{st.label}</Badge></td>
                <td className="mono">{ip ? ip.address + '/' + ip.len : '—'}</td>
                <td className="mono">{S().portsUsed(state, d)}/{S().interfaces(d).length}</td>
                <td className="mono">{feeds.join('+')}{feeds.length > 1 && new Set(feeds).size === 1 && <span className="c-amber" title="Todas as fontes na mesma PDU"> ⚠</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- Cabos ---------------- */

function ifaceOption(i) { return i.name + ' — ' + i.label + (i.mgmt ? ' (gerência)' : i.uplink ? ' (uplink)' : ''); }

function NewCable({ state }) {
  const ui = useUI();
  const act = useAct();
  const draft = ui.cableDraft;
  const [a, setA] = useState(draft?.dev || '');
  const [ai, setAi] = useState(draft?.iface || '');
  const [b, setB] = useState('');
  const [bi, setBi] = useState('');
  const [type, setType] = useState('');
  useEffect(() => {
    if (draft) { setA(draft.dev); setAi(draft.iface); setB(''); setBi(''); setType(''); ui.setCableDraft(null); }
  }, [draft]);

  const I = DCT.sim.infra;
  const devA = I.deviceById(state, a), devB = I.deviceById(state, b);
  const ifA = devA ? S().freeIfaces(state, devA) : [];
  const iA = devA && ai ? S().ifaceOf(devA, ai) : null;
  const candidatesB = state.devices.filter((d) => d.id !== a && devA && (() => {
    const ca = EQ[devA.model].category, cb = EQ[d.model].category;
    if (ca === 'server' || (iA && iA.mgmt)) return cb === 'switch';
    if (cb === 'server') return ca === 'switch';
    return true;
  })());
  const ifB = devB ? S().freeIfaces(state, devB, (i) => !iA || i.media === iA.media) : [];
  const iB = devB && bi ? S().ifaceOf(devB, bi) : null;
  const types = devA && devB && iA && iB ? S().cableTypesFor(state, devA, iA, devB, iB) : [];
  const t = type && types.includes(type) ? type : types[0];
  const check = devA && devB && ai && bi ? S().canConnect(state, a, ai, b, bi, t) : null;

  const connect = () => {
    const r = act(S().connect(state, a, ai, b, bi, t), { sound: 'place' });
    if (r.ok) { setAi(''); setBi(''); }
  };

  return (
    <div className="new-cable">
      <div className="nc-side">
        <label>Lado A</label>
        <select value={a} onChange={(e) => { setA(e.target.value); setAi(''); setB(''); setBi(''); }}>
          <option value="">Equipamento…</option>
          {state.devices.map((d) => <option key={d.id} value={d.id}>{d.name} · {EQ[d.model].name}</option>)}
        </select>
        <select value={ai} onChange={(e) => { setAi(e.target.value); setBi(''); }} disabled={!devA}>
          <option value="">Interface livre…</option>
          {ifA.map((i) => <option key={i.name} value={i.name}>{ifaceOption(i)}</option>)}
        </select>
      </div>
      <div className="nc-mid"><Cable size={18} /></div>
      <div className="nc-side">
        <label>Lado B</label>
        <select value={b} onChange={(e) => { setB(e.target.value); setBi(''); }} disabled={!iA}>
          <option value="">Equipamento…</option>
          {candidatesB.map((d) => <option key={d.id} value={d.id}>{d.name} · {EQ[d.model].name} ({rackName(state, d)})</option>)}
        </select>
        <select value={bi} onChange={(e) => setBi(e.target.value)} disabled={!devB}>
          <option value="">{devB && !ifB.length ? 'Sem portas compatíveis livres' : 'Interface livre…'}</option>
          {ifB.map((i) => <option key={i.name} value={i.name}>{ifaceOption(i)}</option>)}
        </select>
      </div>
      <div className="nc-side">
        <label>Cabo</label>
        <select value={t || ''} onChange={(e) => setType(e.target.value)} disabled={!types.length}>
          {!types.length && <option value="">—</option>}
          {types.map((x) => <option key={x} value={x}>{DC.cableTypes[x].label} · {U.fmtMoney(DC.cableTypes[x].cost)}</option>)}
        </select>
        <button className="btn primary" disabled={!check || !check.ok} onClick={connect}>Conectar</button>
      </div>
      {check && <div className={'nc-msg ' + (check.ok ? 'c-green' : 'c-red')}>{check.ok ? 'Link de ' + S().fmtMbps(check.mbps) + ' · ' + U.fmtMoney(check.cost) : check.msg}</div>}
    </div>
  );
}

function Cables({ state, snap }) {
  const act = useAct();
  const I = DCT.sim.infra;
  const autoAll = () => {
    let n = 0;
    const order = ['router', 'switch', 'server'];
    const before = state.cables.length;
    for (const d of state.devices.slice().sort((x, y) => order.indexOf(EQ[x.model].category) - order.indexOf(EQ[y.model].category))) S().autoConnect(state, d);
    n = state.cables.length - before;
    act({ ok: n > 0, msg: n ? n + ' cabo(s) conectado(s).' : 'Nada para cabear automaticamente (portas ou switches indisponíveis).' }, { sound: 'place' });
  };
  const autoMgmt = () => {
    let n = 0;
    for (const s of I.servers(state)) if (S().autoConnectMgmt(state, s)) n++;
    act({ ok: n > 0, msg: n ? n + ' BMC(s) ligado(s) à rede de gerência.' : 'Nenhum BMC livre com porta RJ45 disponível no switch do rack.' }, { sound: 'place' });
  };
  const cables = state.cables.slice().sort((x, y) => x.name.localeCompare(y.name));
  return (
    <>
      <Panel title={<><PlugZap size={14} /> Novo cabo</>} right={
        <div className="row-gap">
          <button className="btn small" onClick={autoAll}><Wand2 size={13} /> Cabear desconectados</button>
          <button className="btn small" onClick={autoMgmt}><Wand2 size={13} /> Ligar BMCs (gerência OOB)</button>
        </div>}>
        <NewCable state={state} />
        <p className="muted small">RJ45 usa Cat6; SFP/QSFP usam DAC (até ~5 m, racks vizinhos) ou fibra com transceivers. A velocidade do link é a menor das duas portas. Com o BMC na rede de gerência, os reparos do servidor ficam 25% mais rápidos (diagnóstico remoto).</p>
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
                      <td className="mono">{c.name}</td>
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
  const cid = role === 'redundant' ? 'CSN/DIA/077104' : 'FBX/IP/048213';
  const other = role === 'redundant' ? state.isp.term : state.isp.redundantTerm;
  const sameRouter = term && other && term.dev === other.dev;
  const value = term ? term.dev + '|' + term.iface : '';
  return (
    <div className={'circuit' + (active ? ' active' : '')}>
      <div className="circuit-head">
        <b>{role === 'redundant' ? DC.providers.redundant : DC.providers.primary}</b>
        <span className="mono muted">{cid}</span>
        <Badge tone={active ? 'green' : role === 'primary' && !state.isp.up ? 'red' : term ? 'blue' : 'amber'}>
          {active ? 'Ativo' : role === 'primary' && !state.isp.up ? 'Fora do ar' : term ? 'Standby' : 'Sem terminação'}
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

/* ---------------- Energia ---------------- */

function PduBar({ feed, load }) {
  const tripped = load.tripped.includes(feed);
  const kw = load[feed];
  return (
    <div className={'pdu' + (tripped ? ' tripped' : '')}>
      <div className="pdu-head"><b>PDU-{feed}</b>{tripped ? <Badge tone="red">Disjuntor desarmado</Badge> : <span className="mono small">{U.fmtNum(kw, 2)} / {load.cap} kW</span>}</div>
      <Meter value={kw} max={load.cap} small />
      <span className="muted small">Tomadas {feed === 'A' ? load.outletsA : load.outletsB}/{load.outlets}</span>
    </div>
  );
}

function Power({ state }) {
  const act = useAct();
  const racks = DCT.sim.infra.racks(state);
  if (!racks.length) return <Empty>Nenhum rack instalado.</Empty>;
  return racks.map((r) => {
    const load = S().pduLoad(state, r);
    const devs = DCT.sim.infra.devicesInRack(state, r.id).sort((a, b) => b.u - a.u);
    return (
      <Panel key={r.id} title={<><Zap size={14} /> {r.name} — {EQ[r.model].name}</>}>
        <div className="pdu-grid"><PduBar feed="A" load={load} /><PduBar feed="B" load={load} /></div>
        {devs.length ? (
          <table className="table dcim-table">
            <thead><tr><th>Equipamento</th><th>U</th><th>Fontes → PDU</th><th>Redundância</th></tr></thead>
            <tbody>
              {devs.map((d) => {
                const feeds = S().feedsOf(d);
                const failed = S().failedPsus(state, d);
                const redundant = feeds.length > 1 && new Set(feeds).size > 1;
                return (
                  <tr key={d.id}>
                    <td>{d.name} <span className="muted small">{EQ[d.model].name}</span></td>
                    <td className="mono">{d.u}</td>
                    <td>
                      <div className="feed-row">
                        {feeds.map((f, i) => (
                          <label key={i} className={'feed' + (failed.has(i) ? ' bad' : '')}>
                            PSU{i + 1}
                            <select value={f} onChange={(e) => act(S().setFeed(state, d.id, i, e.target.value), { sound: 'click' })}>
                              <option value="A">A</option><option value="B">B</option>
                            </select>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td>{feeds.length === 1 ? <Badge tone="amber">Fonte única</Badge> : redundant ? <Badge tone="green">A+B</Badge> : <Badge tone="red">Mesma PDU</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>Rack vazio.</Empty>}
      </Panel>
    );
  });
}

/* ---------------- IPAM ---------------- */

function Ipam({ state }) {
  const act = useAct();
  const [sub, setSub] = useState('prefixes');
  const ipam = state.ipam;
  const tenantName = (id) => (state.contracts.find((c) => c.id === id) || {}).client || '—';
  return (
    <>
      <div className="seg sub">
        {[['prefixes', 'Prefixos'], ['ips', 'Endereços IP'], ['vlans', 'VLANs']].map(([id, l]) => (
          <button key={id} className={sub === id ? 'on' : ''} onClick={() => setSub(id)}>{l}</button>
        ))}
      </div>
      {sub === 'prefixes' && (
        <Panel title="Prefixos" right={
          <div className="row-gap">
            <span className="muted small">IPv4 público livre: <b>{S().publicFree(state)}</b></span>
            {Object.entries(DC.extraBlocks).map(([k, b]) => (
              <button key={k} className="btn small" onClick={() => act(S().buyBlock(state, k))}>+ {b.label} · {U.fmtMoney(b.monthly)}/mês</button>
            ))}
          </div>}>
          <table className="table dcim-table">
            <thead><tr><th>Prefixo</th><th>VLAN</th><th>Função</th><th>Tenant</th><th>Utilização</th><th>Descrição</th><th /></tr></thead>
            <tbody>
              {ipam.prefixes.map((p) => {
                const u = S().prefixUsage(state, p);
                return (
                  <tr key={p.id}>
                    <td className="mono"><b>{p.prefix}</b></td>
                    <td className="mono">{p.vlan ?? '—'}</td>
                    <td><Badge tone={p.role === 'public' ? 'purple' : p.role === 'tenant' ? 'blue' : 'gray'}>{ROLE_LABEL[p.role]}</Badge></td>
                    <td>{p.tenant ? tenantName(p.tenant) : '—'}</td>
                    <td className="usage-cell"><Meter value={u.used} max={u.total} small /><span className="mono small">{u.used}/{u.total}</span></td>
                    <td className="muted">{p.desc}{p.monthly ? ' · ' + U.fmtMoney(p.monthly) + '/mês' : ''}</td>
                    <td className="right">{p.source === 'extra' && <button className="btn small" onClick={() => act(S().releaseBlock(state, p.id))}>Devolver</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
      {sub === 'ips' && (
        <Panel title={'Endereços IP (' + ipam.ips.length + ')'}>
          <table className="table dcim-table">
            <thead><tr><th>Endereço</th><th>Função</th><th>Atribuído a</th><th>Tenant</th><th>Descrição</th></tr></thead>
            <tbody>
              {ipam.ips.slice().sort((a, b) => S().ip2n(a.address) - S().ip2n(b.address)).map((i) => (
                <tr key={i.id}>
                  <td className="mono">{i.address}/{i.len}</td>
                  <td>{IP_ROLE[i.role] || i.role}</td>
                  <td>{i.dev ? devName(state, i.dev) + (i.iface ? ' · ' + i.iface : '') : <span className="muted">—</span>}</td>
                  <td>{i.tenant ? tenantName(i.tenant) : '—'}</td>
                  <td className="muted">{i.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {sub === 'vlans' && (
        <Panel title={'VLANs (' + ipam.vlans.length + ')'}>
          <table className="table dcim-table">
            <thead><tr><th>VID</th><th>Nome</th><th>Tenant</th><th>Prefixos</th><th>Descrição</th></tr></thead>
            <tbody>
              {ipam.vlans.slice().sort((a, b) => a.vid - b.vid).map((v) => (
                <tr key={v.id}>
                  <td className="mono"><b>{v.vid}</b></td>
                  <td className="mono">{v.name}</td>
                  <td>{v.tenant ? tenantName(v.tenant) : '—'}</td>
                  <td className="mono">{ipam.prefixes.filter((p) => p.vlan === v.vid).map((p) => p.prefix).join(', ') || '—'}</td>
                  <td className="muted">{v.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

/* ---------------- Tenants ---------------- */

function Tenants({ state, snap }) {
  const ui = useUI();
  if (!state.contracts.length) return <Empty>Nenhum tenant. Cada contrato assinado vira um tenant com VLAN, rede privada e IPs públicos próprios.</Empty>;
  return (
    <table className="table dcim-table">
      <thead><tr><th>Tenant</th><th>Grupo</th><th>VLAN</th><th>Rede privada</th><th>IPs públicos</th><th>Servidor</th><th>Status</th></tr></thead>
      <tbody>
        {state.contracts.map((c) => {
          const ips = state.ipam.ips.filter((i) => i.tenant === c.id);
          const net = state.ipam.prefixes.find((p) => p.tenant === c.id);
          const info = snap.contracts[c.id];
          return (
            <tr key={c.id} className="click" onClick={() => ui.select(c.serverId)}>
              <td><b>{c.client}</b></td>
              <td className="muted">{DCT.data.clientTypes[c.type].label}</td>
              <td className="mono">{c.vlan ?? '—'}</td>
              <td className="mono">{net ? net.prefix : '—'}</td>
              <td className="mono small">{ips.map((i) => i.address).join(', ') || '—'}</td>
              <td>{devName(state, c.serverId)}</td>
              <td><Badge tone={info.level === 'ok' ? 'green' : info.level === 'warn' ? 'amber' : 'red'}>{info.label}</Badge></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function Dcim() {
  const { state, snap } = useGame();
  const ui = useUI();
  const tab = ui.dcimTab;
  const counts = {
    devices: state.devices.length, cables: state.cables.length,
    circuits: state.isp.plan === 'none' ? 0 : state.isp.redundant ? 2 : 1,
    power: DCT.sim.infra.racks(state).length, ipam: state.ipam.prefixes.length, tenants: state.contracts.length,
  };
  return (
    <div className="view-scroll">
      <div className="dcim-head">
        <h1 className="view-title">DCIM / IPAM</h1>
        <label className="toggle small">
          <input type="checkbox" checked={state.settings.autoCable} onChange={(e) => { play('toggle'); state.settings.autoCable = e.target.checked; DCT.engine.refresh(); }} />
          Cabeamento automático ao instalar
        </label>
      </div>
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={'tab' + (tab === t.id ? ' on' : '')} onClick={() => { play('click'); ui.setDcimTab(t.id); }}>
            <t.icon size={14} /> {t.label} <span className="tab-count">{counts[t.id]}</span>
          </button>
        ))}
      </div>
      {tab === 'devices' && <Panel title="Dispositivos"><Devices state={state} snap={snap} /></Panel>}
      {tab === 'cables' && <Cables state={state} snap={snap} />}
      {tab === 'circuits' && <Circuits state={state} snap={snap} />}
      {tab === 'power' && <Power state={state} />}
      {tab === 'ipam' && <Ipam state={state} />}
      {tab === 'tenants' && <Panel title="Tenants"><Tenants state={state} snap={snap} /></Panel>}
    </div>
  );
}
