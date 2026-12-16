import DCT from '../game';
import { useAct, useUI } from '../ui/UIContext';
import { SquareTerminal, ShieldAlert, Monitor } from 'lucide-react';
import { U } from '../ui/helpers';
import { Badge, Meter } from './common';

const SEC_KINDS = ['ddos', 'router_botnet', 'host_compromise'];

/** Cartão de incidente com as ações corretivas disponíveis. */
export default function IncidentCard({ state, inc, compact }) {
  const act = useAct();
  const ui = useUI();
  const I = DCT.sim.incidents;
  const k = I.KINDS[inc.kind];
  const h = state.time.hour;

  let statusEl;
  if (inc.status === 'rebuilding') {
    const total = inc.rebuildEndsAt - inc.rebuildStartedAt;
    statusEl = (
      <div className="inc-progress">
        <span>Rebuild do RAID — {Math.round(((total - (inc.rebuildEndsAt - h)) / Math.max(1, total)) * 100)}% · conclui em {U.fmtDuration(inc.rebuildEndsAt - h)}. Sem tolerância a nova falha até terminar.</span>
        <Meter value={total - (inc.rebuildEndsAt - h)} max={total} tone="blue" small />
      </div>
    );
  } else if (inc.status === 'repairing') {
    const total = inc.repairEndsAt - (inc.repairStartedAt ?? inc.repairEndsAt - 1);
    statusEl = (
      <div className="inc-progress">
        <span>{inc.staffName ? 'Em reparo por ' + inc.staffName + ' (equipe)' : 'Em reparo'} — conclui em {U.fmtDuration(inc.repairEndsAt - h)}</span>
        <Meter value={total - (inc.repairEndsAt - h)} max={total} tone="amber" small />
      </div>
    );
  } else if (inc.kind === 'ddos') {
    const m = DCT.sim.security.mitigation(state, inc);
    statusEl = <div className={m.residualGbps > 0 ? 'c-red small' : 'c-green small'}>{m.label}.</div>;
  } else if (k.auto) {
    statusEl = <div className="muted">Aguardando fornecedor — previsão de normalização em {U.fmtDuration(inc.autoEndsAt - h)}.</div>;
  } else {
    statusEl = (
      <div className="inc-actions">
        {k.actions.map((a) => {
          const cost = I.actionCost(state, inc, a);
          return (
            <button key={a.id} className="btn small" disabled={state.money < cost}
              onClick={() => act(I.startRepair(state, inc.id, a.id))}>
              {a.label} · {U.fmtMoney(cost)} · {a.hours} h
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={'incident' + (compact ? ' compact' : '')}>
      <div className="incident-head">
        <b>{I.title(state, inc)}</b>
        <Badge tone={inc.status === 'rebuilding' ? 'blue' : inc.status === 'repairing' ? 'amber' : inc.kind === 'ddos' ? 'red' : k.auto ? 'amber' : 'red'}>
          {inc.status === 'rebuilding' ? 'Rebuild' : inc.status === 'repairing' ? 'Em reparo' : inc.kind === 'ddos' ? 'Ataque' : k.auto ? 'Externo' : 'Aguardando ação'}
        </Badge>
      </div>
      {!compact && <div className="muted small">Aberto em {U.fmtDate(inc.openedAt)} · há {U.fmtDuration(h - inc.openedAt)} · {k.impact}.</div>}
      {compact && inc.status === 'open' && <div className="muted small">{k.impact}.</div>}
      {statusEl}
      {inc.status === 'open' && inc.kind === 'memory_ce' && <MaintHint state={state} inc={inc} act={act} />}
      {inc.status === 'open' && <StaffHint state={state} inc={inc} />}
      {inc.status === 'open' && <TerminalHint state={state} inc={inc} k={k} ui={ui} />}
      {SEC_KINDS.includes(inc.kind) && inc.status !== 'resolved' && ui && (
        <div className="inc-sec"><button className="btn tiny" onClick={() => ui.setView('security')}><ShieldAlert size={11} /> Ver em Segurança</button></div>
      )}
    </div>
  );
}

/** Troca planejada de DIMM: o host desliga — evacue as VMs antes. */
function MaintHint({ state, inc, act }) {
  const V = DCT.sim.virt;
  const dev = DCT.sim.infra.deviceById(state, inc.targetId);
  if (!dev) return null;
  const vms = state.contracts.filter((c) => c.serverId === dev.id).length;
  if (!vms) return <div className="inc-staff c-green small">{dev.name} está sem VMs: a troca não afeta clientes.</div>;
  if (!V.clusterOf(state, dev.id)) return <div className="inc-staff c-amber small">A troca desliga {dev.name} por ~2 h e derruba {vms} VM(s). Fora de um cluster, só dá para migrá-las a frio (com parada).</div>;
  return (
    <div className="inc-staff small">
      <span className="c-amber">A troca desliga {dev.name} e {vms} VM(s) estão nele. </span>
      {dev.maint ? <span className="muted">Evacuando (modo de manutenção)…</span>
        : <button className="btn tiny" onClick={() => act(V.setMaint(state, dev.id, true))}>Pôr em manutenção (live migration)</button>}
    </div>
  );
}

/** Equipe que cuida do incidente mas está fora do turno (ou sem caixa para as peças). */
function StaffHint({ state, inc }) {
  const St = DCT.sim.staff;
  const posts = state.staff.posts.filter((p) => DCT.data.staff.roles[p.role].handles.includes(inc.kind));
  if (!posts.length) return null;
  if (inc.staffBlocked) return <div className="inc-staff muted small">Equipe aguardando caixa para comprar as peças.</div>;
  if (posts.some((p) => St.onDuty(state, p))) return <div className="inc-staff muted small">A equipe vai assumir este incidente na próxima hora.</div>;
  return <div className="inc-staff muted small">{DCT.data.staff.roles[posts[0].role].short} fora do turno: atende no próximo dia útil às 8h — ou resolva agora.</div>;
}

/** Atalho para investigar/resolver o incidente pelo terminal. */
function TerminalHint({ state, inc, k, ui }) {
  const dev = inc.targetId ? DCT.sim.infra.deviceById(state, inc.targetId) : null;
  if (!dev || !ui) return null;
  const host = DCT.term.hostName(dev);
  if (k.terminal) {
    return (
      <div className="inc-term">
        <span><b>De graça pelo terminal:</b> {terminalHint(dev, inc, k)}</span>
        <button className="btn small" onClick={() => ui.openTerminal(['ssh ' + host])}><SquareTerminal size={13} /> Abrir terminal</button>
        {DCT.sim.hw.hasGui(dev) && ui.openRdp && <button className="btn small ghost" onClick={() => ui.openRdp(dev.id)}><Monitor size={13} /> Área de Trabalho Remota</button>}
      </div>
    );
  }
  const isServer = DCT.data.equipment[dev.model].category === 'server';
  if (!isServer || inc.kind === 'host_compromise') return null;
  const vendor = DCT.data.equipment[dev.model].vendor;
  const sel = vendor === 'HPE' ? 'show /system1/log1' : vendor === 'Lenovo' ? 'syshealth summary' : vendor === 'Dell' ? 'getsel' : 'sel list';
  return (
    <div className="inc-term">
      <span className="muted">Diagnóstico: veja o log de eventos no BMC.</span>
      <button className="btn small ghost" onClick={() => ui.openTerminal(['bmc ' + host, sel])}><SquareTerminal size={13} /> BMC</button>
    </div>
  );
}

function terminalHint(dev, inc, k) {
  if (inc.kind !== 'port_errdisable') return DCT.sim.incidents.terminalHint(DCT.engine.state, inc) || k.terminal;
  const os = DCT.data.dcim.os[dev.model];
  if (os === 'routeros') return 'ssh ' + dev.name + ' → /interface disable ' + inc.iface + ' → /interface enable ' + inc.iface;
  return 'ssh ' + dev.name + ' → conf t → interface ' + inc.iface + ' → shutdown → no shutdown → end';
}
