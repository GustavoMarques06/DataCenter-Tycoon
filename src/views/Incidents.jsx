/**
 * Incidentes: indicadores (abertos, MTTR, custo), linha do tempo por área
 * (hardware, rede, energia, refrigeração, software) colorida pela gravidade,
 * incidentes abertos com as ações e o histórico.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { Panel, Empty } from '../components/common';
import { useWidth, SERIES, STATUS } from '../components/charts';
import IncidentCard from '../components/IncidentCard';
import { AlertOctagon, Wrench, Timer, Wallet, Activity, Cpu, Network, Zap, Snowflake, Code, ShieldAlert } from 'lucide-react';

export const INC_CAT = {
  disk_failure: 'hw', array_failure: 'hw', psu_failure: 'hw', memory_failure: 'hw', memory_ce: 'hw', gpu_failure: 'hw', fan_failure: 'hw', board_failure: 'hw',
  net_failure: 'net', cable_failure: 'net', port_errdisable: 'net', isp_outage: 'net',
  crac_failure: 'cool', ups_failure: 'power', gen_failure: 'power', pdu_trip: 'power', power_outage: 'power', fire: 'power',
  vm_crash: 'sw', disk_full: 'sw',
  ddos: 'sec', router_botnet: 'sec', host_compromise: 'sec',
};
export const CATS = {
  hw: { label: 'Hardware', icon: Cpu }, net: { label: 'Rede', icon: Network }, power: { label: 'Energia', icon: Zap },
  cool: { label: 'Refrigeração', icon: Snowflake }, sw: { label: 'Software', icon: Code }, sec: { label: 'Segurança', icon: ShieldAlert },
};
/** Gravidade pelo efeito: derruba serviço / degrada / só software. */
export function severity(kind) {
  const e = DCT.sim.incidents.KINDS[kind].effect;
  if (e === 'down' || kind === 'power_outage') return 'critical';
  if (e === 'soft') return 'info';
  return 'warning';
}
const SEV_COLOR = { critical: STATUS.critical, warning: STATUS.warning, info: SERIES[0] };
const SEV_LABEL = { critical: 'Derruba serviço', warning: 'Degrada / sem redundância', info: 'Software' };

function Timeline({ state, days }) {
  const ui = useUI();
  const [ref, W] = useWidth();
  const [hov, setHov] = useState(null);
  const now = state.time.hour;
  const t0 = now - days * 24;
  const list = state.incidents.filter((i) => (i.resolvedAt ?? now) >= t0);
  // Uma faixa por área, com sub-faixas para incidentes simultâneos.
  const rows = [];
  const laneOf = {};
  for (const cat of Object.keys(CATS)) {
    const items = list.filter((i) => INC_CAT[i.kind] === cat).sort((a, b) => a.openedAt - b.openedAt);
    const lanes = [];
    for (const it of items) {
      const end = it.resolvedAt ?? now;
      let li = lanes.findIndex((l) => l < it.openedAt - 2);
      if (li < 0) { li = lanes.length; lanes.push(0); }
      lanes[li] = end;
      laneOf[it.id] = li;
    }
    rows.push({ cat, items, lanes: Math.max(1, lanes.length) });
  }
  const LANE = 16, padL = 118, padR = 10, padT = 6;
  const H = padT + U.sum(rows, (r) => r.lanes * LANE + 10) + 22;
  const iw = Math.max(10, W - padL - padR);
  const x = (h) => padL + ((h - t0) / (now - t0)) * iw;
  const ticks = [];
  const stepD = days <= 7 ? 1 : days <= 14 ? 2 : 5;
  for (let d = Math.ceil(t0 / 24); d * 24 <= now; d += stepD) ticks.push(d * 24);
  let y = padT;
  return (
    <div className="tl" ref={ref}>
      {W > 0 && (
        <svg width={W} height={H}>
          {ticks.map((h) => (
            <g key={h}>
              <line x1={x(h)} x2={x(h)} y1={padT} y2={H - 20} className="tc-grid" />
              <text x={x(h)} y={H - 6} className="tc-xlab" textAnchor="middle">{U.fmtDate(h, false).slice(0, 5)}</text>
            </g>
          ))}
          {rows.map((r) => {
            const top = y;
            y += r.lanes * LANE + 10;
            const Ic = CATS[r.cat].icon;
            return (
              <g key={r.cat}>
                <rect x="0" y={top} width={W} height={r.lanes * LANE + 6} className="tl-row" />
                <Ic x="8" y={top + 3} width="13" height="13" color="#918e8a" />
                <text x="27" y={top + 13} className="tl-lab">{CATS[r.cat].label}</text>
                <text x={padL - 8} y={top + 13} className="tl-n" textAnchor="end">{r.items.length || ''}</text>
                {r.items.map((i) => {
                  const x1 = Math.max(padL, x(i.openedAt)), x2 = x(i.resolvedAt ?? now);
                  const open = i.status !== 'resolved';
                  const sev = severity(i.kind);
                  return (
                    <rect key={i.id} x={x1} y={top + 3 + laneOf[i.id] * LANE} width={Math.max(4, x2 - x1)} height={LANE - 4} rx="3"
                      fill={SEV_COLOR[sev]} className={'tl-bar' + (open ? ' open' : '') + (hov && hov.i.id === i.id ? ' hov' : '')}
                      onMouseMove={(e) => { const rr = ref.current.getBoundingClientRect(); setHov({ i, x: e.clientX - rr.left, y: e.clientY - rr.top }); }}
                      onMouseLeave={() => setHov(null)} onClick={() => i.targetId && ui.select(i.targetId)} />
                  );
                })}
              </g>
            );
          })}
          <line x1={x(now)} x2={x(now)} y1={padT} y2={H - 20} className="tl-now" />
        </svg>
      )}
      {hov && (
        <div className="tc-tip" style={{ left: Math.min(hov.x + 12, W - 260), top: hov.y + 12 }}>
          <div className="tc-tip-x">{DCT.sim.incidents.title(state, hov.i)}</div>
          <div className="small">{U.fmtDate(hov.i.openedAt)} · {hov.i.status === 'resolved' ? 'durou ' + U.fmtDuration(hov.i.resolvedAt - hov.i.openedAt) : 'em aberto há ' + U.fmtDuration(now - hov.i.openedAt)}</div>
          <div className="small" style={{ color: SEV_COLOR[severity(hov.i.kind)] }}>{SEV_LABEL[severity(hov.i.kind)]}</div>
          {hov.i.cost > 0 && <div className="small muted">Custo: {U.fmtMoney(hov.i.cost)}</div>}
        </div>
      )}
      <div className="tl-legend">
        {Object.entries(SEV_LABEL).map(([k, l]) => <span key={k}><i style={{ background: SEV_COLOR[k] }} />{l}</span>)}
        <span><i className="tl-open-swatch" />Em aberto</span>
      </div>
    </div>
  );
}

export default function Incidents() {
  const { state } = useGame();
  const ui = useUI();
  const [days, setDays] = useState(14);
  const [hfilter, setHfilter] = useState('all');
  const K = DCT.sim.incidents.KINDS;
  const now = state.time.hour;
  const open = state.incidents.filter((i) => i.status !== 'resolved');
  const waiting = open.filter((i) => i.status === 'open' && !K[i.kind].auto);
  const repairing = open.filter((i) => i.status === 'repairing' || i.status === 'rebuilding');
  const resolved = state.incidents.filter((i) => i.status === 'resolved').sort((a, b) => b.resolvedAt - a.resolvedAt);
  const last30 = state.incidents.filter((i) => i.openedAt >= now - 30 * 24);
  const res30 = resolved.filter((i) => i.resolvedAt >= now - 30 * 24);
  const mttr = res30.length ? U.sum(res30, (i) => i.resolvedAt - i.openedAt) / res30.length : 0;
  const cost30 = U.sum(res30, (i) => i.cost || 0);
  const byKind = {};
  for (const i of last30) byKind[i.kind] = (byKind[i.kind] || 0) + 1;
  const kinds = Object.entries(byKind).sort((a, b) => b[1] - a[1]);
  const maxK = kinds.length ? kinds[0][1] : 1;
  // abertos: aguardando ação primeiro, depois os mais graves
  const sevRank = { critical: 0, warning: 1, info: 2 };
  const openSorted = open.slice().sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || sevRank[severity(a.kind)] - sevRank[severity(b.kind)] || a.openedAt - b.openedAt);
  const hist = resolved.filter((i) => hfilter === 'all' || INC_CAT[i.kind] === hfilter);
  return (
    <div className="view-scroll inc">
      <h1 className="view-title">Incidentes</h1>
      <div className="ct-kpis">
        <div className={'ct-kpi' + (waiting.length ? ' bad' : '')}><span><AlertOctagon size={13} /> Aguardando ação</span><b>{waiting.length}</b><small className="muted">{open.length - waiting.length - repairing.length} externo(s)</small></div>
        <div className="ct-kpi"><span><Wrench size={13} /> Em reparo / rebuild</span><b>{repairing.length}</b><small className="muted">{state.staff.posts.length ? 'equipe atuando' : 'sem equipe contratada'}</small></div>
        <div className="ct-kpi"><span><Activity size={13} /> Últimos 30 dias</span><b>{last30.length}</b><small className="muted">{last30.filter((i) => severity(i.kind) === 'critical').length} derrubaram serviço</small></div>
        <div className="ct-kpi"><span><Timer size={13} /> Tempo médio de reparo</span><b>{res30.length ? U.fmtDuration(mttr) : '—'}</b><small className="muted">MTTR nos últimos 30 dias</small></div>
        <div className="ct-kpi"><span><Wallet size={13} /> Custo em reparos</span><b>{U.fmtMoney(cost30)}</b><small className="muted">últimos 30 dias</small></div>
      </div>

      <Panel title="Linha do tempo" right={
        <div className="seg sub">{[7, 14, 30].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} dias</button>)}</div>}>
        <Timeline state={state} days={days} />
      </Panel>

      <div className="inc-cols">
        <Panel title={'Abertos (' + open.length + ')'}>
          {openSorted.length ? (
            <div className="incident-list">
              {openSorted.map((i) => {
                const C = CATS[INC_CAT[i.kind]] || CATS.hw;
                return (
                  <div key={i.id} className={'inc-wrap sev-' + severity(i.kind)}>
                    <span className="inc-ic"><C.icon size={16} /></span>
                    <IncidentCard state={state} inc={i} />
                  </div>
                );
              })}
            </div>
          ) : <Empty>Nenhum incidente aberto. Falhas aumentam com a temperatura e a idade dos equipamentos.</Empty>}
        </Panel>
        <Panel title="O que mais falha (30 dias)">
          {kinds.length ? (
            <div className="hb">
              {kinds.map(([k, n]) => (
                <div key={k} className="hb-row">
                  <span>{K[k].title}</span>
                  <div><i style={{ width: (n / maxK) * 100 + '%', background: SEV_COLOR[severity(k)] }} /></div>
                  <b>{n}</b>
                </div>
              ))}
            </div>
          ) : <Empty>Nenhum incidente nos últimos 30 dias.</Empty>}
        </Panel>
      </div>

      <Panel title={'Histórico (' + hist.length + ')'} right={
        <div className="row-gap">
          <button className={'chip' + (hfilter === 'all' ? ' on' : '')} onClick={() => setHfilter('all')}>Todos</button>
          {Object.entries(CATS).map(([k, c]) => <button key={k} className={'chip' + (hfilter === k ? ' on' : '')} onClick={() => setHfilter(k)}><c.icon size={12} /> {c.label}</button>)}
        </div>}>
        {hist.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th /><th>Incidente</th><th>Aberto</th><th>Duração</th><th>Desfecho</th><th>Custo</th></tr></thead>
              <tbody>
                {hist.slice(0, 80).map((i) => (
                  <tr key={i.id} className={i.targetId ? 'click' : ''} onClick={() => i.targetId && ui.select(i.targetId)}>
                    <td><span className="sev-dot" style={{ background: SEV_COLOR[severity(i.kind)] }} /></td>
                    <td>{DCT.sim.incidents.title(state, i)}</td>
                    <td className="mono small">{U.fmtDate(i.openedAt)}</td>
                    <td className="mono">{U.fmtDuration(i.resolvedAt - i.openedAt)}</td>
                    <td>{i.outcome === 'array' ? <span className="c-red">Perdido junto com o array</span> : i.kind === 'array_failure' ? <span className="c-red">Array recriado (dados perdidos)</span> : i.kind === 'ddos' ? (i.mitigated && i.mitigated !== 'partial' ? 'Mitigado' : <span className="c-amber">Chegou ao link</span>) : (i.kind === 'router_botnet' || i.kind === 'host_compromise') && !i.cost ? 'Limpo pelo terminal' : K[i.kind].auto ? 'Normalizado' : i.kind === 'disk_failure' ? 'Disco trocado + rebuild' : 'Reparado'}</td>
                    <td className="mono">{i.cost ? U.fmtMoney(i.cost) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nenhum incidente resolvido ainda.</Empty>}
      </Panel>
    </div>
  );
}
