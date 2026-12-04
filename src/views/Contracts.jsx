/**
 * Clientes e contratos: ofertas recebidas (com escolha do servidor) e
 * contratos ativos (disponibilidade do mês, migração e cancelamento).
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, CFG } from '../ui/helpers';
import { Panel, Badge, Empty } from '../components/common';

const TYPES = DCT.data.clientTypes;
const DIFF_TONE = { Baixa: 'green', Média: 'blue', Alta: 'amber', 'Muito alta': 'red' };

function serverLabel(state, snap, s) {
  const info = snap.servers[s.id];
  const f = info.free;
  return s.name + ' — livre ' + f.vcpu + ' vCPU · ' + U.fmtRam(f.ramGB) + ' · ' + U.fmtStorage(f.storageGB) + (info.online ? '' : ' (offline)');
}

/** Seletor de servidor elegível; mantém a escolha enquanto continuar válida. */
function useServerChoice(eligible) {
  const [choice, setChoice] = useState('');
  const value = eligible.some((s) => s.id === choice) ? choice : (eligible[0] ? eligible[0].id : '');
  return [value, setChoice];
}

function Req({ req }) {
  return (
    <div className="req">
      <span>{req.vcpu} vCPU</span><span>{U.fmtRam(req.ramGB)} RAM</span>
      <span>{U.fmtStorage(req.storageGB)}</span><span>{req.mbps} Mbps</span><span>{req.ips || 1} IPv4 público{(req.ips || 1) > 1 ? 's' : ''}</span>
    </div>
  );
}

function OfferCard({ state, snap, offer }) {
  const act = useAct();
  const t = TYPES[offer.type];
  const eligible = DCT.sim.customers.eligibleServers(state, offer.req);
  const [serverId, setServerId] = useServerChoice(eligible);
  const linkFree = snap.net.linkMbps - DCT.util.sum(state.contracts, (c) => c.req.mbps);

  return (
    <div className="offer">
      <div className="offer-head">
        <div><b>{offer.client}</b><div className="muted small">{t.label} · {t.service}</div></div>
        <Badge tone={DIFF_TONE[t.difficulty]}>{t.difficulty}</Badge>
      </div>
      <Req req={offer.req} />
      <div className="offer-terms">
        <div><span className="muted">Mensalidade</span><b className="c-green">{U.fmtMoney(offer.monthly)}</b></div>
        <div><span className="muted">SLA</span><b>{U.fmtPct(offer.sla)}</b></div>
        <div><span className="muted">Duração</span><b>{offer.months} meses</b></div>
        <div><span className="muted">Expira em</span><b>{U.fmtDuration(offer.expiresAt - state.time.hour)}</b></div>
      </div>
      {offer.req.mbps > linkFree && <div className="warn-line">Banda livre no link: {U.fmtNum(Math.max(0, linkFree))} Mbps — aceitar causará congestionamento.</div>}
      {(offer.req.ips || 1) > DCT.sim.dcim.publicFree(state) && <div className="warn-line">IPv4 público livre: {DCT.sim.dcim.publicFree(state)} — contrate um bloco adicional em DCIM › IPAM.</div>}
      <div className="offer-actions">
        {eligible.length ? (
          <select value={serverId} onChange={(e) => setServerId(e.target.value)}>
            {eligible.map((s) => <option key={s.id} value={s.id}>{serverLabel(state, snap, s)}</option>)}
          </select>
        ) : <span className="muted small">Nenhum servidor com recursos livres suficientes.</span>}
        <button className="btn small primary" disabled={!serverId} onClick={() => act(DCT.sim.customers.accept(state, offer.id, serverId))}>Aceitar</button>
        <button className="btn small" onClick={() => act(DCT.sim.customers.decline(state, offer.id))}>Recusar</button>
      </div>
    </div>
  );
}

function ContractRow({ state, snap, c }) {
  const ui = useUI();
  const act = useAct();
  const info = snap.contracts[c.id];
  const srv = DCT.sim.infra.deviceById(state, c.serverId);
  const targets = DCT.sim.customers.eligibleServers(state, c.req, c.id).filter((s) => s.id !== c.serverId && snap.servers[s.id].online);
  const mig = DCT.sim.virt.migrationOf(state, c.id);
  const [target, setTarget] = useServerChoice(targets);
  const availTone = info.monthAvail < c.sla ? 'red' : info.monthAvail < 100 ? 'amber' : 'green';

  return (
    <tr>
      <td><b>{c.client}</b><div className="muted small">{TYPES[c.type].label}</div></td>
      <td><button className="link" onClick={() => { ui.select(c.serverId); ui.setView('floor'); }}>{srv ? srv.name : '?'}</button></td>
      <td className="small">{c.req.vcpu} vCPU · {U.fmtRam(c.req.ramGB)} · {U.fmtStorage(c.req.storageGB)} · {c.req.mbps} Mbps · VLAN {c.vlan ?? '—'}</td>
      <td>{U.fmtPct(c.sla)}</td>
      <td className={'c-' + availTone}>{U.fmtPct(info.monthAvail, 3)}</td>
      <td><Badge tone={info.level === 'ok' ? 'green' : info.level === 'warn' ? 'amber' : 'red'}>{info.label}</Badge></td>
      <td>{c.monthsLeft}</td>
      <td>{U.fmtMoney(c.monthly)}</td>
      <td className="row-actions">
        {mig ? <span className="muted small">migrando → {DCT.sim.infra.deviceById(state, mig.to).name} ({Math.round(DCT.sim.virt.progress(state, mig) * 100)}%)</span> : targets.length > 0 && (
          <>
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {targets.map((s) => <option key={s.id} value={s.id}>{s.name}{DCT.sim.virt.sameCluster(state, c.serverId, s.id) ? ' (live)' : ' (a frio, com parada)'}</option>)}
            </select>
            <button className="btn small" onClick={() => act(DCT.sim.customers.migrate(state, c.id, target))}>Migrar</button>
          </>
        )}
        <button className="btn small danger" onClick={() => ui.confirm({
          title: 'Cancelar contrato',
          text: 'Cancelar o contrato com ' + c.client + ' gera multa de ' + U.fmtMoney(c.monthly * CFG.CANCEL_PENALTY_MONTHS) + ' e reduz a reputação. Continuar?',
          confirmLabel: 'Cancelar contrato', danger: true,
          onConfirm: () => act(DCT.sim.customers.cancel(state, c.id)),
        })}>Cancelar</button>
      </td>
    </tr>
  );
}

export default function Contracts() {
  const { state, snap } = useGame();
  return (
    <div className="view-scroll">
      <h1 className="view-title">Clientes e contratos</h1>
      <p className="muted">Novas ofertas chegam com o tempo; reputação maior atrai clientes maiores — e alguns só fecham com instalações maiores: hospitais a partir do Enterprise Data Center, bancos e governo a partir da Colocation (veja Empresa). A disponibilidade é apurada no fechamento de cada mês: abaixo do SLA há multa e perda de reputação.</p>
      <Panel title={'Ofertas (' + state.offers.length + ')'}>
        {state.offers.length ? (
          <div className="offer-grid">
            {state.offers.map((o) => <OfferCard key={o.id} state={state} snap={snap} offer={o} />)}
          </div>
        ) : <Empty>Nenhuma oferta no momento. Novas propostas chegam ao longo dos dias.</Empty>}
      </Panel>
      <Panel title={'Contratos ativos (' + state.contracts.length + ')'} right={<span className="muted small">Receita recorrente: <b>{U.fmtMoney(DCT.sim.customers.mrr(state))}/mês</b></span>}>
        {state.contracts.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Cliente</th><th>Servidor</th><th>Recursos</th><th>SLA</th><th>Disp. no mês</th><th>Status</th><th>Meses</th><th>Mensal</th><th /></tr></thead>
              <tbody>{state.contracts.map((c) => <ContractRow key={c.id} state={state} snap={snap} c={c} />)}</tbody>
            </table>
          </div>
        ) : <Empty>Nenhum contrato ativo.</Empty>}
      </Panel>
      <div className="muted small">Contratos concluídos: {state.stats.contractsCompleted} · violações de SLA: {state.stats.slaBreaches}</div>
    </div>
  );
}

