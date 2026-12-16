/**
 * Clientes e contratos: propostas recebidas (escolhendo o servidor pelo
 * encaixe dos recursos) e contratos ativos com o orçamento de
 * indisponibilidade do SLA no mês, prazo, migração e cancelamento.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, CFG } from '../ui/helpers';
import { Badge, Empty, Hint } from '../components/common';
import { Sparkline, SERIES } from '../components/charts';
import { Server, Clock, ShieldCheck, AlertTriangle, TrendingUp, Inbox, ArrowRightLeft, X, Check, Globe, Cpu, MemoryStick, HardDrive, CircuitBoard, Timer, DoorOpen } from 'lucide-react';

const TYPES = DCT.data.clientTypes;
const DIFF_TONE = { Baixa: 'green', Média: 'blue', Alta: 'amber', 'Muito alta': 'red' };
/** Cor do avatar por tipo de cliente (decorativa; o tipo também aparece escrito). */
const AVATAR = { small_biz: '#7b7874', ecommerce: '#0ea5e9', startup: '#8b5cf6', corporate: '#2563eb', hospital: '#e11d48', bank: '#059669', government: '#ca8a04', ai_vision: '#0d9488', ai_inference: '#65a30d', ai_training: '#4d7c0f' };
const MONTH_H = CFG.HOURS_PER_DAY * CFG.DAYS_PER_MONTH;

function Avatar({ name, type, size = 38 }) {
  const ini = name.split(/\s+/).filter((w) => w.length > 2 || /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return <span className="ct-avatar" style={{ width: size, height: size, background: AVATAR[type] || '#7b7874', fontSize: size * 0.38 }}>{ini}</span>;
}

/** Barra "quanto o pedido ocupa do que está livre no servidor". */
function Fit({ icon: Ic, need, free, fmt }) {
  const pct = free > 0 ? Math.min(100, (need / free) * 100) : 100;
  return (
    <div className="ct-fit" title={'Pedido ' + fmt(need) + ' de ' + fmt(free) + ' livres'}>
      <Ic size={11} />
      <div><i className={pct > 85 ? 'hot' : ''} style={{ width: pct + '%' }} /></div>
      <span>{fmt(need)}<small> / {fmt(free)}</small></span>
    </div>
  );
}

const RIV = DCT.data.rivals;

/** Disputa: propostas dos rivais, o seu preço e a chance de o cliente escolher você. */
function Bid({ state, offer, price, setPrice }) {
  const R = DCT.sim.rivals;
  const bids = offer.bids || [];
  const min = Math.ceil(offer.monthly * R.LIMITS.min / 50) * 50, max = Math.floor(offer.monthly * R.LIMITS.max / 50) * 50;
  if (!bids.length) {
    return <div className="ct-bid none"><Check size={12} /> Sem concorrência: o cliente fecha com você pelo valor pedido.</div>;
  }
  const chance = R.winChance(state, offer, price);
  const delta = price / offer.monthly - 1;
  const tone = chance >= 0.66 ? 'good' : chance >= 0.4 ? 'mid' : 'low';
  return (
    <div className="ct-bid">
      <div className="ct-rivals">
        {bids.map((b) => (
          <span key={b.rival} className="ct-rival" title={RIV[b.rival].tagline + ' · reputação ' + U.fmtNum(R.rival(state, b.rival).rep)}>
            <i style={{ background: RIV[b.rival].color }}>{RIV[b.rival].letter}</i>{RIV[b.rival].name}<b>{U.fmtMoney(b.monthly)}</b>
          </span>
        ))}
      </div>
      <div className="ct-price">
        <span>Sua proposta</span>
        <input type="range" min={min} max={max} step={50} value={price} onChange={(e) => setPrice(Number(e.target.value))} aria-label="Preço da sua proposta" />
        <b>{U.fmtMoney(price)}</b>
        <small className={delta < -0.005 ? 'c-amber' : delta > 0.005 ? 'c-green' : 'muted'}>{Math.abs(delta) < 0.005 ? 'preço pedido' : (delta > 0 ? '+' : '−') + U.fmtPct(Math.abs(delta) * 100, 0)}</small>
      </div>
      <div className={'ct-chance ' + tone}>
        <div><i style={{ width: chance * 100 + '%' }} /></div>
        <span>Chance de fechar <b>{U.fmtPct(chance * 100, 0)}</b></span>
        <button className="link" onClick={() => setPrice(offer.monthly)}>pedido</button>
        {R.winChance(state, offer, min) >= 0.75
          ? <button className="link" onClick={() => setPrice(R.priceFor(state, offer, 0.75))} title="Maior preço com 75% de chance">75%</button>
          : <button className="link" onClick={() => setPrice(min)} title="Desconto máximo que o cliente aceita discutir">mínimo</button>}
      </div>
    </div>
  );
}

/** Visita guiada: convidar o cliente para conhecer a sala antes de fechar. */
function Visit({ state, offer }) {
  const act = useAct();
  const V = DCT.sim.visits;
  const vs = V.ensure(state);
  const hod = (h) => ((h % 24) + 24) % 24;
  if (vs.pending && vs.pending.offerId === offer.id) {
    return <div className="ct-visit on"><DoorOpen size={13} /> Visita marcada para às {hod(vs.pending.at)}h · arrume a sala até lá</div>;
  }
  const done = (vs.history || []).find((r) => r.offerId === offer.id);
  if (done) {
    return <div className={'ct-visit ' + done.verdict} title={done.notes.map((n) => (n.d > 0 ? '+' : '') + n.d + '  ' + n.txt).join('\n')}><DoorOpen size={13} /> Visitou a sala: saiu {done.verdict} (nota {done.score})</div>;
  }
  const ev = V.evaluate(state);
  const can = V.canInvite(state, offer.id);
  const tip = 'Se a visita fosse agora:\n' + ev.notes.map((n) => (n.d > 0 ? '+' : '') + n.d + '  ' + n.txt).join('\n') +
    '\n\n≥ 75 encantado: proposta +8% e +2 dias · 55–74 satisfeito: +1 dia · abaixo de 55 o cliente desiste';
  const tone = ev.score >= 75 ? 'c-green' : ev.score >= 55 ? 'c-amber' : 'c-red';
  return (
    <div className="ct-visit">
      <span title={tip}><DoorOpen size={13} /> Sala hoje: nota <b className={tone}>{ev.score}</b></span>
      <button className="btn small" disabled={!can.ok} title={can.ok ? 'Custa ' + U.fmtMoney(V.INVITE_COST) + ' (recepção e almoço). A visita acontece na próxima hora comercial.' : can.msg}
        onClick={() => act(V.invite(state, offer.id), { sound: 'success' })}>Convidar para visita</button>
    </div>
  );
}

function OfferCard({ state, snap, offer }) {
  const act = useAct();
  const t = TYPES[offer.type];
  const [price, setPrice] = useState(offer.monthly);
  const contested = (offer.bids || []).length > 0;
  const eligible = DCT.sim.customers.eligibleServers(state, offer.req);
  // melhor encaixe primeiro: o que sobra menos (aproveita melhor o servidor)
  const ranked = eligible.slice().sort((a, b) => snap.servers[a.id].free.vcpu - snap.servers[b.id].free.vcpu);
  const [pick, setPick] = useState('');
  const serverId = ranked.some((s) => s.id === pick) ? pick : (ranked[0] ? ranked[0].id : '');
  const free = serverId ? snap.servers[serverId].free : null;
  const linkFree = snap.net.linkMbps - DCT.util.sum(state.contracts, (c) => c.req.mbps);
  const left = offer.expiresAt - state.time.hour;
  const ipsFree = DCT.sim.dcim.publicFree(state);
  return (
    <div className={'ct-offer' + (offer.urgent ? ' urgent' : '')}>
      {offer.urgent && <div className="ct-urgent"><Timer size={12} /> Pedido urgente: no ar em até {U.fmtDuration(left)} · taxa de implantação expressa de {U.fmtMoney(offer.setupFee)}</div>}
      <header>
        <Avatar name={offer.client} type={offer.type} />
        <div className="ct-who"><b>{offer.client}</b><small>{offer.from ? 'Ex-cliente da ' + RIV[offer.from].name : t.label + ' · ' + t.service}</small></div>
        <Badge tone={DIFF_TONE[t.difficulty]}>{t.difficulty}</Badge>
      </header>
      <div className="ct-deal">
        <div><b className="ct-money">{U.fmtMoney(offer.monthly)}</b><small>/mês{contested ? ' pedido' : ''}</small></div>
        <div className="ct-deal-meta">
          <span><ShieldCheck size={12} /> SLA {U.fmtPct(offer.sla)}</span>
          <span><Clock size={12} /> {offer.months} meses · {U.fmtMoney(price * offer.months)} no total</span>
        </div>
      </div>
      <div className="ct-expire" title={'A proposta expira em ' + U.fmtDuration(left)}>
        <i style={{ width: Math.min(100, (left / (offer.urgent ? 48 : 6 * 24)) * 100) + '%' }} className={left < 24 ? 'urgent' : ''} />
        <span>expira em {U.fmtDuration(left)}</span>
      </div>
      <div className="ct-reqs">
        {offer.req.os === 'windows' && <span className="os-tag fam-windows" title="O cliente quer uma VM Windows: só hosts com Windows Server (Standard cobre 2 VMs; Datacenter, ilimitadas).">Windows</span>}
        {offer.req.gpus > 0 && <span className="ct-gpu-req" title={'GPUs dedicadas (passthrough), cada uma com pelo menos ' + offer.req.gpuMemGB + ' GB de memória' + (offer.req.nvlink ? ', interligadas por NVLink/Infinity Fabric (placa HGX ou OAM)' : '')}><CircuitBoard size={11} /> {offer.req.gpus}× GPU ≥{offer.req.gpuMemGB} GB{offer.req.nvlink ? ' · NVLink' : ''}</span>}
        <span><Globe size={11} /> {offer.req.mbps} Mbps</span>
        <span>{offer.req.ips || 1} IPv4</span>
      </div>
      {free ? (
        <div className="ct-fits">
          <Fit icon={Cpu} need={offer.req.vcpu} free={free.vcpu} fmt={(v) => v + ' vCPU'} />
          <Fit icon={MemoryStick} need={offer.req.ramGB} free={free.ramGB} fmt={U.fmtRam} />
          <Fit icon={HardDrive} need={offer.req.storageGB} free={free.storageGB} fmt={U.fmtStorage} />
          {offer.req.gpus > 0 && <Fit icon={CircuitBoard} need={offer.req.gpus} free={free.gpus} fmt={(v) => v + ' GPU'} />}
        </div>
      ) : (
        <div className="ct-nofit"><AlertTriangle size={13} /> Nenhum servidor {offer.req.os === 'windows' ? 'Windows Server ' : ''}com {offer.req.gpus ? offer.req.gpus + '× GPU de ' + offer.req.gpuMemGB + ' GB' + (offer.req.nvlink ? ' (HGX/OAM)' : '') + ' · ' : ''}{offer.req.vcpu} vCPU · {U.fmtRam(offer.req.ramGB)} · {U.fmtStorage(offer.req.storageGB)} livres.</div>
      )}
      {ranked.length > 0 && (
        <div className="ct-servers">
          {ranked.slice(0, 4).map((s) => (
            <button key={s.id} className={'ct-srv' + (serverId === s.id ? ' on' : '') + (snap.servers[s.id].online ? '' : ' off')} onClick={() => setPick(s.id)} title={snap.servers[s.id].online ? '' : 'Servidor offline'}>
              <Server size={11} /> {s.name}
            </button>
          ))}
          {ranked.length > 4 && (
            <select value={ranked.slice(0, 4).some((s) => s.id === serverId) ? '' : serverId} onChange={(e) => setPick(e.target.value)}>
              <option value="">+{ranked.length - 4}…</option>
              {ranked.slice(4).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
      )}
      <Bid state={state} offer={offer} price={price} setPrice={setPrice} />
      {offer.req.mbps > linkFree && <div className="warn-line">Banda livre no link: {U.fmtNum(Math.max(0, linkFree))} Mbps — aceitar causará congestionamento.</div>}
      {(offer.req.ips || 1) > ipsFree && <div className="warn-line">IPv4 público livre: {ipsFree} — contrate um bloco em DCIM › IPAM.</div>}
      <Visit state={state} offer={offer} />
      <footer>
        <button className="btn small" onClick={() => act(DCT.sim.customers.decline(state, offer.id))}><X size={13} /> Recusar</button>
        <button className="btn small primary" data-tut="accept" disabled={!serverId} onClick={() => { const r = DCT.sim.rivals.propose(state, offer.id, serverId, price); act(r, { sound: r.ok ? 'success' : 'error' }); }}>
          <Check size={13} /> {contested ? 'Enviar proposta' : 'Aceitar'}{serverId ? ' em ' + DCT.sim.infra.deviceById(state, serverId).name : ''}
        </button>
      </footer>
    </div>
  );
}

function ContractCard({ state, snap, c }) {
  const ui = useUI();
  const act = useAct();
  const [migrating, setMigrating] = useState(false);
  const info = snap.contracts[c.id];
  const srv = DCT.sim.infra.deviceById(state, c.serverId);
  const mig = DCT.sim.virt.migrationOf(state, c.id);
  const targets = migrating ? DCT.sim.customers.eligibleServers(state, c.req, c.id).filter((s) => s.id !== c.serverId && snap.servers[s.id].online) : [];
  const [target, setTarget] = useState('');
  const tgt = targets.some((s) => s.id === target) ? target : (targets[0] ? targets[0].id : '');
  const tone = info.level === 'ok' ? 'green' : info.level === 'warn' ? 'amber' : 'red';
  // Orçamento de indisponibilidade do mês: (100 − SLA)% das horas do mês.
  const budget = ((100 - c.sla) / 100) * MONTH_H;
  const down = Math.max(0, c.hoursTotal - c.hoursUp);
  const usedPct = budget > 0 ? (down / budget) * 100 : 0;
  const bTone = usedPct >= 100 ? 'red' : usedPct >= 60 ? 'amber' : 'green';
  const done = c.months - c.monthsLeft;
  return (
    <div className={'ct-card t-' + tone + (ui.selection === c.serverId ? ' sel' : '')}>
      <header>
        <Avatar name={c.client} type={c.type} size={32} />
        <div className="ct-who"><b>{c.client}</b><small>{TYPES[c.type].label}</small></div>
        <Badge tone={tone}>{info.label}</Badge>
      </header>
      <div className="ct-row">
        <b className="ct-money sm">{U.fmtMoney(c.monthly)}<small>/mês</small></b>
        <button className="ct-srv" onClick={() => ui.select(c.serverId)}><Server size={11} /> {srv ? srv.name : '?'}</button>
        <span className="ip-vlan">VLAN {c.vlan ?? '—'}</span>
      </div>
      <div className="ct-budget" title={'Indisponibilidade no mês: ' + U.fmtNum(down, 2) + ' h de ' + U.fmtNum(budget, 2) + ' h permitidas pelo SLA de ' + U.fmtPct(c.sla)}>
        <div className="ct-budget-l"><span>Disponibilidade no mês · SLA {U.fmtPct(c.sla)}</span><b className={'c-' + bTone}>{U.fmtPct(info.monthAvail, 3)}</b></div>
        <div className="ct-budget-bar"><i className={bTone} style={{ width: Math.min(100, usedPct) + '%' }} /></div>
        <small className="muted">{down > 0 ? U.fmtNum(down, 1) + ' h fora de ' + U.fmtNum(budget, 1) + ' h permitidas' : 'Sem indisponibilidade no mês · ' + U.fmtNum(budget, 1) + ' h de margem'}</small>
      </div>
      <div className="ct-term">
        <div className="ct-term-bar">{Array.from({ length: c.months }, (_, i) => <i key={i} className={i < done ? 'on' : ''} />)}</div>
        <small className="muted">{c.monthsLeft} de {c.months} meses restantes{c.breaches ? ' · ' + c.breaches + ' violação(ões) de SLA' : ''}</small>
      </div>
      <div className="ct-reqs">
        <span>{c.req.vcpu} vCPU</span><span>{U.fmtRam(c.req.ramGB)}</span><span>{U.fmtStorage(c.req.storageGB)}</span><span>{c.req.mbps} Mbps</span>
      </div>
      {mig ? (
        <div className="ct-mig"><ArrowRightLeft size={12} /> migrando → {DCT.sim.infra.deviceById(state, mig.to).name}<div><i style={{ width: Math.round(DCT.sim.virt.progress(state, mig) * 100) + '%' }} /></div></div>
      ) : migrating ? (
        <div className="ct-migform">
          {targets.length ? (
            <>
              <select value={tgt} onChange={(e) => setTarget(e.target.value)}>
                {targets.map((s) => <option key={s.id} value={s.id}>{s.name}{DCT.sim.virt.sameCluster(state, c.serverId, s.id) ? ' (live)' : ' (a frio, com parada)'}</option>)}
              </select>
              <button className="btn small primary" onClick={() => { if (act(DCT.sim.customers.migrate(state, c.id, tgt)).ok) setMigrating(false); }}>Migrar</button>
            </>
          ) : <span className="muted small">Nenhum servidor online com recursos livres.</span>}
          <button className="icon-btn" onClick={() => setMigrating(false)}><X size={13} /></button>
        </div>
      ) : (
        <footer>
          <button className="btn small" onClick={() => setMigrating(true)}><ArrowRightLeft size={12} /> Migrar</button>
          <button className="btn small danger ghost" onClick={() => ui.confirm({
            title: 'Cancelar contrato',
            text: 'Cancelar o contrato com ' + c.client + ' gera multa de ' + U.fmtMoney(c.monthly * CFG.CANCEL_PENALTY_MONTHS) + ' e reduz a reputação. Continuar?',
            confirmLabel: 'Cancelar contrato', danger: true,
            onConfirm: () => act(DCT.sim.customers.cancel(state, c.id)),
          })}>Cancelar</button>
        </footer>
      )}
    </div>
  );
}

const SORTS = {
  risk: ['Em risco primeiro', (a, b, s) => (s[a.id].level === 'ok') - (s[b.id].level === 'ok') || s[a.id].monthAvail - s[b.id].monthAvail],
  value: ['Maior mensalidade', (a, b) => b.monthly - a.monthly],
  end: ['Vencendo antes', (a, b) => a.monthsLeft - b.monthsLeft],
  name: ['Nome', (a, b) => a.client.localeCompare(b.client)],
};

export default function Contracts() {
  const { state, snap } = useGame();
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('risk');
  const mrr = DCT.sim.customers.mrr(state);
  const daily = state.samples.daily;
  const risk = state.contracts.filter((c) => snap.contracts[c.id].level !== 'ok');
  const pipeline = U.sum(state.offers, (o) => o.monthly);
  const types = [...new Set(state.contracts.map((c) => c.type))];
  let list = state.contracts.filter((c) => filter === 'all' || (filter === 'risk' ? snap.contracts[c.id].level !== 'ok' : c.type === filter));
  list = list.slice().sort((a, b) => SORTS[sort][1](a, b, snap.contracts));
  const minAvail = state.contracts.length ? Math.min(...state.contracts.map((c) => snap.contracts[c.id].monthAvail)) : 100;
  return (
    <div className="view-scroll ct">
      <h1 className="view-title">Clientes e contratos</h1>
      <div className="ct-kpis">
        <div className="ct-kpi"><span><TrendingUp size={13} /> Receita recorrente</span><b>{U.fmtMoney(mrr)}<small>/mês</small></b>
          <Sparkline values={daily.map((d) => d.mrr || 0)} color={SERIES[0]} height={28} /></div>
        <div className="ct-kpi"><span><Server size={13} /> Clientes ativos</span><b>{state.contracts.length}</b><small className="muted">{state.stats.contractsCompleted} concluídos</small></div>
        <div className={'ct-kpi' + (risk.length ? ' warn' : '')}><span><AlertTriangle size={13} /> Em risco agora</span><b>{risk.length}</b><small className="muted">pior do mês: {U.fmtPct(minAvail, 2)}</small></div>
        <div className="ct-kpi"><span><Inbox size={13} /> Propostas abertas</span><b>{state.offers.length}</b><small className="muted">{U.fmtMoney(pipeline)}/mês em potencial</small></div>
        <div className={'ct-kpi' + (state.stats.slaBreaches ? ' warn' : '')}><span><ShieldCheck size={13} /> Violações de SLA</span><b>{state.stats.slaBreaches}</b><small className="muted">multa + perda de reputação</small></div>
      </div>

      <section className="ct-section">
        <h3>Propostas <span className="muted">({state.offers.length})</span> <Hint>Reputação maior atrai clientes maiores — e alguns só fecham com instalações maiores (hospitais a partir do Enterprise Data Center; bancos e governo a partir da Colocation). Escolha o servidor: as barras mostram quanto do que está livre o cliente vai ocupar.</Hint></h3>
        {state.offers.length ? (
          <div className="ct-offers">{state.offers.map((o) => <OfferCard key={o.id} state={state} snap={snap} offer={o} />)}</div>
        ) : <Empty>Nenhuma proposta no momento. Novas chegam ao longo dos dias.</Empty>}
      </section>

      <section className="ct-section">
        <div className="ct-bar">
          <h3>Contratos ativos <span className="muted">({state.contracts.length})</span> <Hint>A disponibilidade é apurada no fechamento do mês: abaixo do SLA há multa e perda de reputação. O orçamento de indisponibilidade mostra quantas horas fora do ar o SLA ainda tolera neste mês.</Hint></h3>
          <div className="spacer" />
          <button className={'chip' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>Todos</button>
          <button className={'chip' + (filter === 'risk' ? ' on' : '')} onClick={() => setFilter('risk')}>Em risco ({risk.length})</button>
          {types.map((t) => <button key={t} className={'chip' + (filter === t ? ' on' : '')} onClick={() => setFilter(t)}>{TYPES[t].label}</button>)}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
        </div>
        {list.length ? (
          <div className="ct-grid">{list.map((c) => <ContractCard key={c.id} state={state} snap={snap} c={c} />)}</div>
        ) : <Empty>{state.contracts.length ? 'Nenhum contrato com esse filtro.' : 'Nenhum contrato ativo. Aceite uma proposta acima.'}</Empty>}
      </section>
    </div>
  );
}
