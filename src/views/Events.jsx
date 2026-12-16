/**
 * Eventos: linha do tempo dos próximos 30 dias, os eventos anunciados e em
 * andamento (com as decisões de cada um), campanhas de marketing e histórico.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, CFG } from '../ui/helpers';
import { Empty } from '../components/common';
import {
  ThermometerSun, Flag, ZapOff, ShoppingBag, ClipboardCheck, Timer, Megaphone, Presentation, Users, CalendarDays,
  CircleCheck, CircleX, Check, Lock, ArrowRight, Hourglass, History, Rocket, TrendingUp, Cpu, Network,
} from 'lucide-react';

const EV = DCT.data.events;
const CP = DCT.data.campaigns;
const TYPES = DCT.data.clientTypes;
const ICON = { heatwave: ThermometerSun, red_flag: Flag, grid_alert: ZapOff, black_friday: ShoppingBag, audit: ClipboardCheck, urgent: Timer };
const CICON = { ads: Megaphone, sponsor: Presentation, referral: Users };
const DAY = CFG.HOURS_PER_DAY;
const PAST_D = 3, AHEAD_D = 30;

/** Picos de demanda do calendário: quando vêm, quem é afetado e se a estrutura aguenta. */
function PeaksPanel({ state }) {
  const PK = DCT.sim.peaks;
  const list = PK.upcoming(state, 3);
  const hist = (state.peaks && state.peaks.history) || [];
  const h = state.time.hour;
  return (
    <section className="mk-panel">
      <h3><TrendingUp size={14} /> Picos de demanda do calendário</h3>
      <p className="muted small">Clientes afetados usam mais link e mais CPU. Com folga você cobra o tráfego extra; sem folga o cliente fica lento (e o link estourado derruba quem passa por ele).</p>
      <div className="pk-list">
        {list.map((u) => {
          const R = PK.readiness(state, u);
          const ok = R.linkOk && !R.short.length;
          return (
            <div key={u.id + u.h0} className={'pk-card' + (u.active ? ' live' : '') + (R.affected ? (ok ? ' ok' : ' bad') : '')}>
              <div className="pk-head"><b>{u.label}</b><span className="muted small">{u.active ? 'agora · até ' + U.fmtDate(u.h1, false) : 'em ' + U.fmtDuration(u.h0 - h) + ' · ' + U.fmtDate(u.h0, false)}</span></div>
              <div className="small">{u.desc}</div>
              <div className="pk-types">{Object.entries(u.types).map(([t, m]) => <span key={t} className="co-chip">{TYPES[t] ? TYPES[t].label : t} {String(m).replace('.', ',')}×</span>)}</div>
              {R.affected ? (
                <div className="pk-ready">
                  <span className={R.linkOk ? 'c-green' : 'c-red'}><Network size={12} /> Link {DCT.sim.dcim.fmtMbps(R.linkNeed)} de {DCT.sim.dcim.fmtMbps(R.linkCap)}</span>
                  <span className={R.short.length ? 'c-red' : 'c-green'}><Cpu size={12} /> {R.short.length ? R.short.length + ' servidor(es) sem CPU sobrando: ' + R.short.slice(0, 3).join(', ') : 'CPU com folga'}</span>
                  <span className="muted">{R.affected} cliente(s) afetados neste site</span>
                </div>
              ) : <div className="muted small">Nenhum cliente seu é afetado neste site.</div>}
            </div>
          );
        })}
      </div>
      {hist.length > 0 && (
        <ul className="ev-hist">
          {hist.slice(0, 5).map((r) => (
            <li key={r.id + r.at}>
              <span className="ev-ico sm"><TrendingUp size={13} /></span>
              <div><b>{r.label}</b><small className="muted">{U.fmtDate(r.at, false)}</small></div>
              <p className={r.bad === 0 ? 'good' : r.rep < 0 ? 'bad' : 'ok'}>{r.bad === 0 ? 'Passou liso' : Math.round((100 * r.bad) / (r.good + r.bad)) + '% das horas com lentidão'} · {U.fmtMoney(r.fee)} de tráfego extra{r.rep ? ' · reputação ' + (r.rep > 0 ? '+' : '') + r.rep : ''}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Linha do tempo: eventos e campanhas entre 3 dias atrás e 30 dias à frente. */
function Timeline({ state, sel, setSel }) {
  const h = state.time.hour;
  const t0 = (Math.floor(h / DAY) - PAST_D) * DAY, t1 = t0 + (PAST_D + AHEAD_D) * DAY;
  const pct = (t) => (100 * (U.clamp(t, t0, t1) - t0)) / (t1 - t0);
  const L = DCT.sim.events.ensure(state);
  const rows = [
    ...L.list.filter((e) => e.endsAt > t0 && e.startsAt < t1).map((e) => ({
      key: e.id, id: e.id, color: EV[e.kind].color, label: EV[e.kind].name + (e.data.client ? ' · ' + e.data.client : ''),
      a: e.startsAt, b: Math.max(e.endsAt, e.startsAt + 6), ann: e.announcedAt, st: e.status, Ic: ICON[e.kind],
    })),
    ...L.campaigns.filter((c) => c.endsAt > t0).map((c) => ({
      key: c.id, color: CP[c.kind].color, label: CP[c.kind].name + (c.seg ? ' · ' + TYPES[c.seg].label : ''),
      a: c.startedAt, b: c.endsAt, st: c.endsAt > h ? 'campaign' : 'done', Ic: CICON[c.kind],
    })),
  ];
  const days = [];
  for (let d = 0; d <= PAST_D + AHEAD_D; d++) days.push(t0 + d * DAY);
  return (
    <div className="ev-tl">
      <div className="ev-tl-axis">
        {days.map((t, i) => {
          const p = U.dateParts(t);
          const major = (p.day === 1 || i % 5 === 0) && Math.abs(t - h) > 1.6 * DAY;
          return <span key={t} className={major ? 'major' : ''} style={{ left: pct(t) + '%' }}>{major ? String(p.day).padStart(2, '0') + '/' + String(p.month).padStart(2, '0') : ''}</span>;
        })}
      </div>
      <div className="ev-tl-body" style={{ height: Math.max(1, rows.length) * 30 + 10 }}>
        {days.map((t) => <i key={t} className="ev-tl-grid" style={{ left: pct(t) + '%' }} />)}
        <i className="ev-tl-now" style={{ left: pct(h) + '%' }}><b>agora</b></i>
        {rows.map((r, i) => {
          const x0 = pct(r.a), x1 = pct(r.b), w = Math.max(1.6, x1 - x0);
          const narrow = w < 12, flip = x1 > 78;
          return [
            <button key={r.key} className={'ev-bar ' + r.st + (sel && sel === r.id ? ' sel' : '')} disabled={!r.id}
              style={{ top: 6 + i * 30, left: x0 + '%', width: w + '%', '--c': r.color }}
              title={r.label + ' — ' + U.fmtDate(r.a) + ' a ' + U.fmtDate(r.b)} onClick={() => r.id && setSel(r.id)}>
              <r.Ic size={12} />{!narrow && <span>{r.label}</span>}
            </button>,
            narrow && <span key={r.key + 'l'} className={'ev-bar-out ' + r.st} style={flip ? { top: 6 + i * 30, right: 'calc(' + (100 - x0) + '% + 6px)' } : { top: 6 + i * 30, left: 'calc(' + (x0 + w) + '% + 6px)' }}>{r.label}</span>,
          ];
        })}
        {!rows.length && <p className="ev-tl-empty">Nada previsto. Eventos são anunciados com antecedência e aparecem aqui.</p>}
      </div>
    </div>
  );
}

/** Previsão do impacto, específica de cada tipo de evento. */
function Outlook({ state, snap, ev }) {
  const net = snap.net;
  if (ev.kind === 'heatwave') {
    const active = ev.status === 'active';
    const chiller = ev.taken.includes('chiller') ? 30 : 0;
    const cap = active ? snap.coolingCapKW : snap.coolingCapKW * EV.heatwave.effects.coolingCap + chiller;
    const tight = snap.heatKW > cap * 0.9;
    return <Meter label={active ? 'Calor da sala / capacidade agora' : 'Calor da sala / capacidade prevista na onda'} value={snap.heatKW} max={cap} fmt={(v) => U.fmtNum(v, 1) + ' kW'} bad={tight} note={tight ? 'pouca folga: racks podem esquentar' : 'folga suficiente'} />;
  }
  if (ev.kind === 'black_friday') {
    const burst = ev.taken.includes('burst') ? 2 : 1;
    const peak = ev.status === 'active' ? snap.demandMbps : U.sum(state.contracts, (c) => (snap.servers[c.serverId] && snap.servers[c.serverId].online ? c.req.mbps * ((EV.black_friday.effects.traffic[c.type]) || 1) : 0));
    const link = ev.status === 'active' ? net.linkMbps : Math.min(net.planMbps * burst, net.portMbps || Infinity, net.routerMbps || Infinity);
    const track = Object.entries(ev.data.track || {});
    return (
      <>
        <Meter label="Demanda no pico / link" value={peak} max={link || 1} fmt={(v) => U.fmtNum(v) + ' Mbps'} bad={peak > link} note={peak > link ? 'o link vai congestionar' : 'o link aguenta'} />
        {track.length > 0 && (
          <ul className="ev-track">{track.map(([cid, t]) => <li key={cid}><span>{t.client}</span><b className={t.hours && t.up / t.hours < 0.999 ? 'c-red' : 'c-green'}>{U.fmtPct(t.hours ? (100 * t.up) / t.hours : 100, 2)}</b></li>)}</ul>
        )}
      </>
    );
  }
  if (ev.kind === 'grid_alert') {
    const gen = DCT.sim.power.generatorCapacityKW(state);
    return (
      <div className="ev-facts">
        <div><span>Autonomia da UPS</span><b className={snap.upsMaxKWh ? '' : 'c-red'}>{snap.upsMaxKWh ? (snap.upsAutonomyHours < 1 ? Math.round(snap.upsAutonomyHours * 60) + ' min' : U.fmtDuration(snap.upsAutonomyHours)) : 'sem UPS'}</b></div>
        <div><span>Gerador / consumo</span><b className={gen >= snap.totalKW ? '' : 'c-red'}>{gen ? U.fmtNum(gen) + ' / ' + U.fmtNum(snap.totalKW, 1) + ' kW' : 'sem gerador'}</b></div>
        <div><span>Queda prevista</span><b>{U.fmtDuration(ev.endsAt - ev.startsAt)}</b></div>
      </div>
    );
  }
  if (ev.kind === 'red_flag') {
    const free = DCT.sim.research.has(state, 'free_market');
    return (
      <div className="ev-facts">
        <div><span>Patamar</span><b>{ev.data.add > 0.05 ? 2 : 1} · +R$ {U.fmtNum(ev.data.add, 3)}/kWh</b></div>
        <div><span>Custo extra no mês</span><b className={free ? 'c-green' : 'c-amber'}>{free ? 'nenhum (mercado livre)' : U.fmtMoney(snap.totalKW * 24 * 30 * ev.data.add)}</b></div>
      </div>
    );
  }
  if (ev.kind === 'audit') {
    const checks = ev.data.result || DCT.sim.events.auditChecks(state, ev, snap);
    if (!checks) return null;
    return (
      <ul className="ev-checks">
        {checks.map((k) => <li key={k.id} className={k.ok ? 'ok' : 'no'}>{k.ok ? <CircleCheck size={14} /> : <CircleX size={14} />}<span>{k.text}</span>{k.value && <small>{k.value}</small>}</li>)}
      </ul>
    );
  }
  return null;
}

function Meter({ label, value, max, fmt, bad, note }) {
  return (
    <div className={'ev-meter' + (bad ? ' bad' : '')}>
      <div><span>{label}</span><b>{fmt(value)} / {fmt(max)}</b></div>
      <div className="ev-meter-bar"><i style={{ width: Math.min(100, (100 * value) / Math.max(max, 0.001)) + '%' }} /></div>
      <small>{note}</small>
    </div>
  );
}

function EventCard({ state, snap, ev, sel, setSel }) {
  const act = useAct();
  const ui = useUI();
  const E = DCT.sim.events;
  const d = EV[ev.kind], Ic = ICON[ev.kind];
  const h = state.time.hour;
  const offer = ev.kind === 'urgent' ? state.offers.find((o) => o.id === ev.data.offer) : null;
  return (
    <article className={'ev-card ' + ev.status + (sel ? ' sel' : '')} style={{ '--c': d.color }} onClick={() => setSel(ev.id)}>
      <header>
        <span className="ev-ico"><Ic size={18} /></span>
        <div><b>{d.name}</b><small>{E.headline(state, ev)}</small></div>
        <span className={'ev-when ' + ev.status}>
          {ev.status === 'announced' ? <><Hourglass size={11} /> em {U.fmtDuration(ev.startsAt - h)}</> : <>em andamento · {U.fmtDuration(ev.endsAt - h)}</>}
        </span>
      </header>
      <p className="ev-desc">{d.desc}</p>
      <div className="ev-chips">{d.summary.map((s) => <span key={s}>{s}</span>)}</div>
      <Outlook state={state} snap={snap} ev={ev} />
      {ev.outcome && <div className={'ev-outcome ' + ev.outcome.level}>{ev.outcome.text}</div>}
      {offer && (
        <div className="ev-offer">
          <span>{TYPES[offer.type].label} · {U.fmtMoney(offer.monthly)}/mês + {U.fmtMoney(offer.setupFee)} de implantação</span>
          <button className="btn small primary" onClick={(e) => { e.stopPropagation(); ui.setView('contracts'); }}>Ver em Contratos <ArrowRight size={13} /></button>
        </div>
      )}
      {d.actions.length > 0 && (
        <div className="ev-actions">
          {d.actions.map((a) => {
            const block = E.actionBlock(state, ev, a);
            const cost = E.actionCost(state, ev, a);
            const done = ev.taken.includes(a.id);
            return (
              <div key={a.id} className={'ev-action' + (done ? ' done' : '')}>
                <div><b>{a.label}</b><small>{a.desc}</small></div>
                <button className={'btn small' + (done ? '' : ' primary')} disabled={!!block || state.money < cost}
                  onClick={(e) => { e.stopPropagation(); act(E.act(state, ev.id, a.id)); }}>
                  {done ? <><Check size={13} /> Feito</> : block ? <><Lock size={12} /> {block}</> : cost ? U.fmtMoney(cost) : 'Aceitar'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

function CampaignCard({ state, kind }) {
  const act = useAct();
  const E = DCT.sim.events;
  const d = CP[kind], Ic = CICON[kind];
  const run = E.activeCampaigns(state).find((c) => c.kind === kind);
  const open = Object.keys(TYPES).filter((t) => E.segmentOpen(state, t));
  const [seg, setSeg] = useState(open[0] || '');
  const h = state.time.hour;
  return (
    <div className={'ev-camp' + (run ? ' on' : '')} style={{ '--c': d.color }}>
      <header><span className="ev-ico"><Ic size={17} /></span><div><b>{d.name}</b><small>{U.fmtMoney(d.cost)} · {d.days} dias</small></div></header>
      <p className="ev-desc">{d.desc}</p>
      <div className="ev-chips">{d.summary.map((s) => <span key={s}>{s}</span>)}</div>
      {run ? (
        <div className="ev-camp-run">
          <div className="ev-meter-bar"><i style={{ width: (100 * (h - run.startedAt)) / (run.endsAt - run.startedAt) + '%' }} /></div>
          <small>No ar{run.seg ? ' para ' + TYPES[run.seg].label : ''} · termina em {U.fmtDuration(run.endsAt - h)}</small>
        </div>
      ) : (
        <div className="ev-camp-go">
          {d.pickSegment && (
            <select value={seg} onChange={(e) => setSeg(e.target.value)} aria-label="Segmento">
              {open.map((t) => <option key={t} value={t}>{TYPES[t].label}</option>)}
            </select>
          )}
          <button className="btn small primary" disabled={state.money < d.cost} onClick={() => act(E.launchCampaign(state, kind, seg))}><Rocket size={13} /> Lançar</button>
        </div>
      )}
    </div>
  );
}

export default function Events() {
  const { state, snap } = useGame();
  const E = DCT.sim.events;
  const L = E.ensure(state);
  const live = E.live(state);
  const [sel, setSel] = useState(live[0] ? live[0].id : null);
  const h = state.time.hour;
  const next = live.filter((e) => e.status === 'announced').sort((a, b) => a.startsAt - b.startsAt)[0];
  const camps = E.activeCampaigns(state);
  const pending = live.filter((e) => EV[e.kind].actions.some((a) => !E.actionBlock(state, e, a))).length;
  const done = L.list.filter((e) => e.status === 'done').slice(0, 10);
  const ordered = live.slice().sort((a, b) => (a.status === b.status ? a.startsAt - b.startsAt : a.status === 'active' ? -1 : 1));
  return (
    <div className="view-scroll mk ev">
      <h1 className="view-title">Eventos e campanhas</h1>
      <div className="ct-kpis">
        <div className={'ct-kpi' + (live.some((e) => e.status === 'active') ? ' warn' : '')}><span><CalendarDays size={13} /> Em andamento</span><b>{live.filter((e) => e.status === 'active').length}</b><small className="muted">{live.filter((e) => e.status === 'announced').length} anunciado(s)</small></div>
        <div className="ct-kpi"><span><Hourglass size={13} /> Próximo</span>{next ? <><b className="rs-kpi-name">{EV[next.kind].name}</b><small className="muted">em {U.fmtDuration(next.startsAt - h)} · {U.fmtDate(next.startsAt)}</small></> : <><b className="muted">—</b><small className="muted">nada anunciado</small></>}</div>
        <div className={'ct-kpi' + (pending ? ' warn' : '')}><span><ClipboardCheck size={13} /> Decisões em aberto</span><b>{pending}</b><small className="muted">ações que ainda dá para tomar</small></div>
        <div className="ct-kpi"><span><Megaphone size={13} /> Campanhas no ar</span><b>{camps.length}<small> de {Object.keys(CP).length}</small></b><small className="muted">{camps.length ? camps.map((c) => CP[c.kind].name).join(', ') : 'lance uma abaixo'}</small></div>
      </div>

      <section className="mk-panel">
        <h3><CalendarDays size={14} /> Próximos 30 dias</h3>
        <Timeline state={state} sel={sel} setSel={setSel} />
      </section>

      <PeaksPanel state={state} />

      <section>
        {ordered.length ? (
          <div className="ev-cards">{ordered.map((e) => <EventCard key={e.id} state={state} snap={snap} ev={e} sel={sel === e.id} setSel={setSel} />)}</div>
        ) : <Empty>Nenhum evento anunciado. Ondas de calor, bandeira vermelha, cortes de carga, auditorias, pedidos urgentes e a Black Friday chegam com aviso prévio.</Empty>}
      </section>

      <section className="mk-panel">
        <h3><Megaphone size={14} /> Campanhas de marketing</h3>
        <div className="ev-camps">{Object.keys(CP).map((k) => <CampaignCard key={k} state={state} kind={k} />)}</div>
      </section>

      <section className="mk-panel">
        <h3><History size={14} /> Histórico</h3>
        {done.length ? (
          <ul className="ev-hist">
            {done.map((e) => {
              const Ic = ICON[e.kind];
              return (
                <li key={e.id} style={{ '--c': EV[e.kind].color }}>
                  <span className="ev-ico sm"><Ic size={13} /></span>
                  <div><b>{EV[e.kind].name}{e.data.client ? ' · ' + e.data.client : ''}</b><small className="muted">{U.fmtDate(e.startsAt, false)}</small></div>
                  <p className={e.outcome ? e.outcome.level : ''}>{e.outcome ? e.outcome.text : ''}</p>
                </li>
              );
            })}
          </ul>
        ) : <p className="muted small">Os eventos encerrados e o resultado de cada um ficam aqui.</p>}
      </section>
    </div>
  );
}
