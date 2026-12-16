/**
 * Painel direito: detalhes do equipamento selecionado ou resumo da sala.
 */
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { useState } from 'react';
import { U, EQ, CFG, deviceStatus, tempTone, inventoryGroups, itemSpecs, diskStates, POWER_MODE } from '../ui/helpers';
import EquipmentArt from './EquipmentArt';
import RackBuilder from './RackBuilder';
import UpgradeModal from './UpgradeModal';
import { Badge, Stat, Empty } from './common';
import IncidentCard from './IncidentCard';
import { CategoryIcon } from '../ui/icons';
import { ArrowLeft, Building2, Cable, Unplug, Wrench, X } from 'lucide-react';
import { TechDetail } from '../views/Research';
import { WinUiSelect } from '../views/shop/common';

const fmtAutonomy = (h) => (!isFinite(h) ? 'sem carga' : h < 1 ? U.fmtNum(h * 60) + ' min' : U.fmtNum(h, 1) + ' h');

function OpenIncident({ state, id }) {
  const incs = state.incidents.filter((i) => i.targetId === id && i.status !== 'resolved');
  return incs.map((inc) => <IncidentCard key={inc.id} state={state} inc={inc} compact />);
}

/** Status da ilustração a partir do status do equipamento. */
function artStatus(state, snap, d) {
  if (!state.power.itPowered || d.thermal === 'shutdown') return 'off';
  const tone = deviceStatus(state, snap, d).tone;
  return tone === 'red' ? 'fail' : tone === 'amber' ? 'warn' : 'ok';
}

function psuStates(state, devId) {
  const out = [];
  DCT.sim.incidents.activeOn(state, devId, 'psu_failure').forEach((i, k) => { out[i.psu != null ? i.psu : k] = 'failed'; });
  return out;
}

function deviceArtProps(state, snap, d, view) {
  const m = EQ[d.model];
  const p = { model: d.model, config: d.config, status: artStatus(state, snap, d), view };
  if (m.category === 'server') { p.diskStates = diskStates(state, d.id); p.psuStates = psuStates(state, d.id); }
  p.litPorts = DCT.sim.dcim.interfaces(d).filter((i) => {
    const c = DCT.sim.dcim.cableOn(state, d.id, i.name);
    return (c && c.status === 'ok') || DCT.sim.dcim.circuitOn(state, d.id, i.name);
  }).map((i) => i.name);
  return p;
}

function RackDetails({ state, snap, rack }) {
  const ui = useUI();
  const act = useAct();
  const m = EQ[rack.model];
  const I = DCT.sim.infra;
  const inlet = snap.rackInlet[rack.id];
  const nominal = I.rackNominalKW(state, rack);
  const used = I.rackUsedUnits(state, rack);
  const liq = m.liquid && snap.liquid ? snap.liquid.racks[rack.id] : null;

  return (
    <>
      <div className="det-head"><h2><span className="cat-ico cat-rack"><CategoryIcon category="rack" size={18} /></span>{rack.name}</h2><span className="muted">{m.name}</span></div>
      <Stat label="Temperatura de entrada" value={U.fmtNum(inlet, 1) + ' °C'} tone={tempTone(inlet)} />
      <Stat label="Potência (PDU)" value={U.fmtNum(nominal, 2) + ' / ' + m.maxKW + ' kW'} meter={{ value: nominal, max: m.maxKW }} />
      <Stat label="Ocupação" value={used + ' / ' + m.units + 'U'} meter={{ value: used, max: m.units }} />
      {liq && (
        <>
          <Stat label="Calor para a água (porta + DLC)" value={U.fmtNum(liq.liquidKW, 1) + ' / ' + U.fmtNum(liq.want, 1) + ' kW'} meter={{ value: liq.liquidKW, max: Math.max(m.liquid.doorKW, liq.liquidKW, 0.001) }} tone={snap.liquid.factor < 0.999 ? 'amber' : 'green'} />
          <Stat label="Calor para o ar da sala" value={U.fmtNum(liq.airKW, 1) + ' kW'} />
        </>
      )}
      <PduStats state={state} rack={rack} />
      <RackBuilder state={state} snap={snap} rack={rack} />
      <div className="det-actions">
        <button className="btn danger small" onClick={() => { if (act(I.removeFloor(state, rack.id)).ok) ui.select(null); }}>Remover rack</button>
      </div>
    </>
  );
}

/** Sistema operacional do host e reinstalação (só sem clientes e fora de cluster). */
function OsPanel({ state, dev }) {
  const act = useAct();
  const H = DCT.sim.hw;
  const HWD = DCT.data.hw;
  const os = H.osOf(dev.config);
  const [pick, setPick] = useState(null);
  const [ui, setUi] = useState(H.winUi(dev.config));
  const busy = state.contracts.some((c) => c.serverId === dev.id);
  const winVms = state.contracts.filter((c) => c.serverId === dev.id && c.req.os === 'windows').length;
  const sel = pick || H.osId(dev.config);
  const selWin = HWD.os[sel].family === 'windows';
  const target = sel !== H.osId(dev.config) || (selWin && ui !== H.winUi(dev.config)) ? sel : null;
  const cost = target ? H.osLicense({ ...dev.config, os: target }) : 0;
  return (
    <>
      <h4>Sistema operacional</h4>
      <div className="os-cur">
        <span className={'os-tag fam-' + os.family}>{os.name}{os.family === 'windows' ? (H.winUi(dev.config) === 'core' ? ' · Server Core' : ' · Desktop Experience') : ''}</span>
        <small className="muted">{os.hypervisor}{os.family === 'windows' ? ' · VMs Windows: ' + winVms + (isFinite(os.maxWinVms) ? ' / ' + os.maxWinVms : '') : ''}{os.monthly ? ' · ' + U.fmtMoney(os.monthly) + '/mês' : ''}</small>
      </div>
      <details className="os-reinstall">
        <summary>Reinstalar com outro sistema</summary>
        {busy ? <p className="muted small">Migre os clientes deste servidor antes (Virtualização ou Contratos).</p> : (
          <>
            <div className="os-select compact">
              {Object.entries(HWD.os).map(([id, o]) => (
                <button key={id} className={'os-opt fam-' + o.family + (sel === id ? ' on' : '')} title={o.desc} onClick={() => setPick(id)}>
                  <b>{o.short}</b><small>{H.osLicense({ ...dev.config, os: id }) ? U.fmtMoney(H.osLicense({ ...dev.config, os: id })) : o.monthly ? U.fmtMoney(o.monthly) + '/mês' : 'grátis'}</small>
                </button>
              ))}
            </div>
            {selWin && <WinUiSelect value={ui} onChange={setUi} />}
            <button className="btn small primary" disabled={!target} onClick={() => { if (act(H.reinstallOs(state, dev.id, target, ui)).ok) setPick(null); }}>
              {target ? 'Instalar ' + HWD.os[target].short + (cost ? ' · ' + U.fmtMoney(cost) : '') + ' (2 h fora)' : 'Escolha o sistema'}
            </button>
          </>
        )}
      </details>
    </>
  );
}

function DeviceDetails({ state, snap, dev }) {
  const ui = useUI();
  const act = useAct();
  const m = EQ[dev.model];
  const rack = DCT.sim.infra.floorById(state, dev.rackId);
  const st = deviceStatus(state, snap, dev);
  const inlet = snap.rackInlet[dev.rackId];
  const hosted = state.contracts.filter((c) => c.serverId === dev.id);
  const srv = snap.servers[dev.id];
  const sw = snap.net.switchInfo[dev.id];
  const sp = DCT.sim.hw.specs(dev);
  const watts = DCT.sim.hw.actualW(state, dev);
  const [upgrading, setUpgrading] = useState(false);

  return (
    <>
      <button className="link back" onClick={() => ui.select(rack.id)}><ArrowLeft size={13} /> {rack.name}</button>
      <div className="det-head"><h2><span className={'cat-ico cat-' + m.category}><CategoryIcon category={m.category} size={18} /></span>{dev.name}</h2><span className="muted">{m.name} · U{dev.u}{m.units > 1 ? '–' + (dev.u + m.units - 1) : ''}</span></div>
      <EquipmentArt {...deviceArtProps(state, snap, dev, 'iso')} />
      <div className="det-status"><Badge tone={st.tone}>{st.label}</Badge></div>
      <OpenIncident state={state} id={dev.id} />
      {m.category === 'server' && srv && (
        <>
          <Stat label="vCPU alocadas" value={srv.used.vcpu + ' / ' + sp.vcpu} meter={{ value: srv.used.vcpu, max: sp.vcpu }} />
          <Stat label="Memória alocada" value={U.fmtRam(srv.used.ramGB) + ' / ' + U.fmtRam(sp.ramGB)} meter={{ value: srv.used.ramGB, max: sp.ramGB }} />
          <Stat label="Armazenamento" value={U.fmtStorage(srv.used.storageGB) + ' / ' + U.fmtStorage(sp.storageGB)} meter={{ value: srv.used.storageGB, max: sp.storageGB }} />
          <HardwareList state={state} dev={dev} />
          <OsPanel state={state} dev={dev} />
        </>
      )}
      {m.category === 'switch' && sw && (
        <Stat label="Portas em uso" value={sw.portsUsed + ' / ' + sw.ports} meter={{ value: sw.portsUsed, max: sw.ports }} />
      )}
      {m.category === 'router' && (
        <>
          <Stat label="Switches conectados (todos os roteadores)" value={snap.net.routerPortsUsed + ' / ' + snap.net.routerPorts} meter={{ value: snap.net.routerPortsUsed, max: snap.net.routerPorts }} />
          <Stat label="Internet" value={snap.net.internetUp ? 'Conectada' : 'Desconectada'} tone={snap.net.internetUp ? 'green' : 'red'} />
        </>
      )}
      <Interfaces state={state} snap={snap} dev={dev} />
      <PowerPorts state={state} dev={dev} />
      <Stat label="Temperatura de entrada" value={U.fmtNum(inlet, 1) + ' °C'} tone={tempTone(inlet)} />
      <Stat label="Consumo" value={U.fmtNum(watts) + ' W de ' + U.fmtNum(sp.nominalW) + ' W máx. · ' + U.fmtNum(watts * 3.412) + ' BTU/h'} />
      <Stat label="Tempo em operação" value={U.fmtDuration(dev.ageHours)} />
      {m.category === 'server' && (
        <>
          <h4>Serviços hospedados ({hosted.length})</h4>
          {hosted.length ? (
            <ul className="hosted">
              {hosted.map((c) => (
                <li key={c.id}>
                  <span>{c.client}{c.req.os === 'windows' && <span className="os-tag fam-windows" style={{ marginLeft: 6 }}>Windows</span>}</span>
                  <span className="muted">{c.req.vcpu} vCPU · {U.fmtRam(c.req.ramGB)} · {U.fmtStorage(c.req.storageGB)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>Nenhum cliente neste servidor. Aceite contratos na tela Contratos.</Empty>}
        </>
      )}
      <div className="det-actions">
        {m.category === 'server' && <button className="btn small" onClick={() => setUpgrading(true)}><Wrench size={13} /> Upgrade de hardware</button>}
        <button className="btn danger small" onClick={() => { if (act(DCT.sim.infra.uninstallDevice(state, dev.id)).ok) ui.select(rack.id); }}>Remover do rack</button>
      </div>
      {upgrading && <UpgradeModal state={state} target={dev.id} onClose={() => setUpgrading(false)} />}
    </>
  );
}

function PduStats({ state, rack }) {
  const load = DCT.sim.dcim.pduLoad(state, rack);
  return ['A', 'B'].map((f) => (
    load.tripped.includes(f)
      ? <Stat key={f} label={'PDU-' + f} value="Disjuntor desarmado" tone="red" />
      : <Stat key={f} label={'PDU-' + f + ' (' + (f === 'A' ? load.outletsA : load.outletsB) + '/' + load.outlets + ' tomadas)'} value={U.fmtNum(load[f], 2) + ' / ' + load.cap + ' kW'} meter={{ value: load[f], max: load.cap }} />
  ));
}

/** Interfaces do equipamento, como a aba "Interfaces" de um dispositivo no NetBox. */
function Interfaces({ state, snap, dev }) {
  const ui = useUI();
  const act = useAct();
  const D = DCT.sim.dcim;
  const ifs = D.interfaces(dev);
  const ips = state.ipam.ips.filter((i) => i.dev === dev.id);
  const [all, setAll] = useState(false);
  const rows = ifs.map((i) => {
    const cable = D.cableOn(state, dev.id, i.name);
    const circuit = D.circuitOn(state, dev.id, i.name);
    return { i, cable, circuit };
  });
  const shown = all ? rows : rows.filter((r) => r.cable || r.circuit || r.i.mgmt || EQ[dev.model].category === 'server');
  const connect = (iface) => { ui.setCableDraft({ dev: dev.id, iface }); ui.setDcimTab('cables'); ui.setView('dcim'); };
  return (
    <>
      <div className="elev-head">
        <h4>Interfaces ({D.portsUsed(state, dev)}/{ifs.length} em uso)</h4>
        {shown.length < rows.length || all ? <button className="link small" onClick={() => setAll(!all)}>{all ? 'Só conectadas' : 'Ver todas'}</button> : null}
      </div>
      <table className="table if-table">
        <tbody>
          {shown.map(({ i, cable, circuit }) => {
            const peer = cable ? D.peerOf(cable, dev.id, i.name) : null;
            const tone = circuit ? 'blue' : !cable ? 'gray' : cable.status === 'ok' ? 'green' : 'red';
            const ip = ips.find((x) => x.iface === i.name && x.role !== 'vip');
            return (
              <tr key={i.name}>
                <td><span className={'if-dot t-' + tone} /> <span className="mono">{i.name}</span></td>
                <td className="muted small">{i.label}</td>
                <td className="small">
                  {circuit ? <span className="c-blue">WAN · {circuit === 'primary' ? DCT.data.dcim.providers.primary : DCT.data.dcim.providers.redundant}</span>
                    : peer ? <button className="link" onClick={() => ui.select(peer.dev)}>{D.endLabel(state, peer)}</button>
                    : <span className="muted">—</span>}
                  {ip && <div className="mono muted">{ip.address}/{ip.len}</div>}
                </td>
                <td className="right">
                  {cable ? <button className="icon-btn" title={'Desconectar ' + cable.name} onClick={() => act(D.disconnect(state, cable.id), { sound: 'click' })}><Unplug size={13} /></button>
                    : !circuit && <button className="icon-btn" title="Conectar cabo" onClick={() => connect(i.name)}><Cable size={13} /></button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {EQ[dev.model].category === 'server' && snap.servers[dev.id] && snap.servers[dev.id].online && (
        <div className="muted small">Link {D.fmtMbps(snap.servers[dev.id].linkMbps)} · {snap.servers[dev.id].links} caminho(s) físico(s){snap.servers[dev.id].links < 2 ? ' — sem redundância de rede' : ''}{D.oobReachable(state, dev) ? ' · BMC acessível (OOB)' : ''}</div>
      )}
      {ips.some((x) => x.role === 'vip') && <div className="muted small">IPs públicos de clientes: <span className="mono">{ips.filter((x) => x.role === 'vip').map((x) => x.address).join(', ')}</span></div>}
    </>
  );
}

/** Portas de alimentação: cada fonte numa PDU do rack. */
function PowerPorts({ state, dev }) {
  const act = useAct();
  const D = DCT.sim.dcim;
  const feeds = D.feedsOf(dev);
  const failed = D.failedPsus(state, dev);
  const tripped = D.trippedFeeds(state, dev.rackId);
  return (
    <>
      <h4>Alimentação</h4>
      <div className="feed-row">
        {feeds.map((f, i) => (
          <label key={i} className={'feed' + (failed.has(i) || tripped.includes(f) ? ' bad' : '')}>
            PSU{i + 1} →
            <select value={f} onChange={(e) => act(D.setFeed(state, dev.id, i, e.target.value), { sound: 'click' })}>
              <option value="A">PDU-A</option><option value="B">PDU-B</option>
            </select>
          </label>
        ))}
      </div>
      {feeds.length === 1 && <div className="muted small">Fonte única: um disjuntor desarmado na PDU-{feeds[0]} desliga este equipamento.</div>}
      {feeds.length > 1 && new Set(feeds).size === 1 && <div className="warn-line">As duas fontes estão na mesma PDU: não há redundância de alimentação.</div>}
    </>
  );
}

/** Componentes do servidor, como os módulos/itens de inventário de um DCIM. */
function HardwareList({ state, dev }) {
  const c = dev.config;
  const H = DCT.data.hw;
  const I = DCT.sim.incidents;
  const disks = diskStates(state, dev.id);
  const psus = psuStates(state, dev.id);
  const memBad = I.activeOn(state, dev.id, 'memory_failure').length;
  const fanBad = I.activeOn(state, dev.id, 'fan_failure').length;
  const boardBad = I.activeOn(state, dev.id, 'board_failure').length;
  const sp = DCT.sim.hw.specs(dev);
  const row = (key, name, detail, bad, warn) => (
    <tr key={key} className={bad ? 'hw-bad' : warn ? 'hw-warn' : ''}>
      <td>{name}</td><td className="muted">{detail}</td>
      <td className="right">{bad ? <Badge tone="red">{bad}</Badge> : warn ? <Badge tone="amber">{warn}</Badge> : <Badge tone="green">OK</Badge>}</td>
    </tr>
  );
  const rows = [];
  rows.push(row('mb', 'Placa-mãe', EQ[dev.model].name, boardBad && 'Falha', null));
  rows.push(row('cpu', 'CPU', c.cpuCount + '× ' + H.cpus[c.cpu].name + ' · ' + H.cpus[c.cpu].cores + 'C/' + H.cpus[c.cpu].threads + 'T'));
  rows.push(row('mem', 'Memória', c.memCount + '× ' + H.memory[c.mem].name, memBad && 'Erro ECC', null));
  const failedN = disks.filter((x) => x === 'failed').length, rebuildN = disks.filter((x) => x === 'rebuilding').length;
  rows.push(row('disks', 'Discos', c.driveCount + '× ' + H.drives[c.drive].name, failedN && (failedN >= c.driveCount ? 'Array perdido' : failedN + ' com falha'), rebuildN && 'Rebuild'));
  for (let i = 0; i < c.psuCount; i++) rows.push(row('p' + i, 'PSU' + (i + 1), H.psus[c.psu].name, psus[i] && 'Falha', null));
  if (c.gpu && c.gpuCount) {
    const gpuBad = new Map(I.activeOn(state, dev.id, 'gpu_failure').map((i) => [i.gpu, i]));
    const owners = DCT.sim.customers.gpuMap(state, dev);
    for (let i = 0; i < c.gpuCount; i++) {
      const ct = owners[i] && state.contracts.find((x) => x.id === owners[i]);
      rows.push(row('g' + i, 'GPU' + i, H.gpus[c.gpu].name + ' · ' + (ct ? ct.client : 'livre'), gpuBad.has(i) && 'Xid 79', null));
    }
  }
  rows.push(row('fan', 'Ventoinhas', EQ[dev.model].units + 'U · ' + (EQ[dev.model].units * 4 + 2) + ' fans', null, fanBad && 'Falha'));
  return (
    <>
      <h4>Componentes</h4>
      <div className="muted small">{H.raid[c.raid].name} · tolera {sp.raidTolerance} falha(s) · fontes {c.psuCount > 2 ? 'N+N (' + Math.floor(c.psuCount / 2) + '+' + Math.floor(c.psuCount / 2) + ')' : c.psuCount >= 2 ? '1+1 redundantes' : 'sem redundância'}{c.gpu ? ' · ' + (EQ[dev.model].dlc ? 'refrigeração líquida (DLC)' : 'refrigeração a ar') : ''}</div>
      <table className="table hw-table"><tbody>{rows}</tbody></table>
    </>
  );
}

function FloorItemDetails({ state, snap, ent }) {
  const ui = useUI();
  const act = useAct();
  const m = EQ[ent.model];
  const failed = ent.status === 'failed' || ent.status === 'repairing';
  const P = DCT.sim.power;
  return (
    <>
      <div className="det-head"><h2><span className={'cat-ico cat-' + m.category}><CategoryIcon category={m.category} size={18} /></span>{ent.name}</h2><span className="muted">{m.name}</span></div>
      <div className="det-status"><Badge tone={failed ? 'red' : 'green'}>{failed ? (ent.status === 'repairing' ? 'Em reparo' : 'Falha') : 'Operando'}</Badge></div>
      <OpenIncident state={state} id={ent.id} />
      <EquipmentArt model={ent.model} />
      <p className="muted small">{m.desc}</p>
      {m.category === 'cooling' && m.liquid && (
        <>
          <Stat label="Circuito de água (CDUs)" value={U.fmtNum(snap.liquid.capturedKW, 1) + ' / ' + U.fmtNum(snap.liquid.capKW, 0) + ' kW'} meter={{ value: snap.liquid.demandKW, max: Math.max(snap.liquid.capKW, 0.001) }} />
          <Stat label="Capacidade desta CDU" value={m.liquidKW + ' kW térmicos'} />
          <Stat label="Bombas" value={U.fmtNum(m.powerKW, 1) + ' kW · 2 bombas redundantes'} />
          <Stat label="Alimentação" value={state.power.coolingPowered ? 'Ligado' : 'Sem energia'} tone={state.power.coolingPowered ? 'green' : 'red'} />
        </>
      )}
      {m.category === 'cooling' && !m.liquid && (
        <>
          <Stat label="Capacidade" value={m.coolingKW + ' kW térmicos'} />
          <Stat label="Consumo elétrico" value={U.fmtNum(m.powerKW, 1) + ' kW'} />
          <Stat label="Alimentação" value={state.power.coolingPowered ? 'Ligado' : 'Sem energia'} tone={state.power.coolingPowered ? 'green' : 'red'} />
        </>
      )}
      {m.category === 'ups' && (
        <>
          <Stat label="Capacidade" value={m.capacityKW + ' kW'} />
          <Stat label="Carga da bateria" value={U.fmtNum(ent.charge || 0, 1) + ' / ' + m.batteryKWh + ' kWh'} meter={{ value: ent.charge || 0, max: m.batteryKWh, tone: 'green' }} />
          <Stat label="Autonomia (todas as UPS)" value={fmtAutonomy(snap.upsAutonomyHours)} />
        </>
      )}
      {m.category === 'panel' && <Stat label="Capacidade adicional" value={'+' + m.supplyKW + ' kW'} />}
      {m.category === 'generator' && (
        <>
          <Stat label="Capacidade" value={m.capacityKW + ' kW'} />
          <Stat label="Carga atual da sala" value={U.fmtNum(P.itDemandKW(state) + P.coolingDemandKW(state), 1) + ' kW'} />
          <Stat label="Diesel" value={U.fmtMoney(m.fuelPerHour) + '/h em operação'} />
        </>
      )}
      <div className="det-actions">
        <button className="btn danger small" onClick={() => { if (act(DCT.sim.infra.removeFloor(state, ent.id)).ok) ui.select(null); }}>Remover</button>
      </div>
    </>
  );
}

function RoomSummary({ state, snap }) {
  const mode = POWER_MODE[state.power.mode];
  const plan = DCT.data.ispPlans[state.isp.plan];
  return (
    <>
      <div className="det-head"><h2><span className="cat-ico cat-room"><Building2 size={18} /></span>{DCT.sim.sites.many(state) ? 'Sala · ' + DCT.sim.sites.name(state) : 'Sala principal'}</h2><span className="muted">{state.room.width} × {state.room.height} posições</span></div>
      <h4>Energia</h4>
      <Stat label="Carga instalada (nominal)" value={U.fmtNum(snap.nominalKW, 1) + ' / ' + U.fmtNum(snap.supplyKW, 0) + ' kW'} meter={{ value: snap.nominalKW, max: snap.supplyKW }} />
      <Stat label="Consumo atual" value={U.fmtNum(snap.totalKW, 2) + ' kW'} />
      <Stat label="Fonte" value={mode.label} tone={mode.tone} />
      <Stat label="Autonomia UPS" value={snap.upsMaxKWh ? fmtAutonomy(snap.upsAutonomyHours) : 'sem UPS'} tone={snap.upsMaxKWh ? undefined : 'amber'} />
      <h4>Refrigeração</h4>
      <Stat label="Calor gerado / capacidade" value={U.fmtNum(snap.heatKW, 1) + ' / ' + U.fmtNum(snap.coolingCapKW, 0) + ' kW'} meter={{ value: snap.heatKW, max: Math.max(snap.coolingCapKW, 0.001) }} />
      <Stat label="Temperatura da sala" value={U.fmtNum(snap.roomTemp, 1) + ' °C'} tone={tempTone(snap.roomTemp)} />
      <Stat label="Limites" value={'throttling ' + CFG.THROTTLE_C + ' °C · desligamento ' + CFG.SHUTDOWN_C + ' °C'} />
      <h4>Rede</h4>
      <Stat label="Link" value={plan.name + (state.isp.redundant ? ' + redundante' : '')} tone={plan.mbps ? undefined : 'amber'} />
      <Stat label="Uso do link" value={U.fmtNum(snap.demandMbps) + ' / ' + U.fmtNum(snap.net.linkMbps) + ' Mbps'} meter={{ value: snap.demandMbps, max: Math.max(1, snap.net.linkMbps) }} />
      <Stat label="Portas de roteador" value={snap.net.routerPortsUsed + ' / ' + snap.net.routerPorts} />
      <p className="muted small hint">Clique em um equipamento na planta para ver detalhes, instalar servidores em racks ou remover itens.</p>
    </>
  );
}

export default function DetailsPanel() {
  const { state, snap } = useGame();
  const ui = useUI();
  const { selection, view, tech } = ui;
  if (view === 'research') return <aside className="details"><TechDetail state={state} id={tech} /></aside>;
  const I = DCT.sim.infra;
  const floorEnt = selection ? I.floorById(state, selection) : null;
  const dev = selection ? I.deviceById(state, selection) : null;

  let content;
  if (dev) content = <DeviceDetails state={state} snap={snap} dev={dev} />;
  else if (floorEnt && EQ[floorEnt.model].category === 'rack') content = <RackDetails state={state} snap={snap} rack={floorEnt} />;
  else if (floorEnt) content = <FloorItemDetails state={state} snap={snap} ent={floorEnt} />;
  else if (selection === 'room') content = <RoomSummary state={state} snap={snap} />;
  else return null; // nada selecionado: o painel some e o jogo ocupa a tela

  return (
    <aside className="details">
      <button className="details-close icon-btn" onClick={() => ui.select(null)} title="Fechar (Esc)"><X size={16} /></button>
      {content}
    </aside>
  );
}

