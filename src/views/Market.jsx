/**
 * Mercado: fatia de cada empresa na receita da região, ranking, histórico,
 * os concorrentes (preço, reputação, foco, situação) e as notícias do setor.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U, CFG } from '../ui/helpers';
import { Empty } from '../components/common';
import { TimeChart } from '../components/charts';
import { PieChart, Trophy, Swords, UserMinus, Zap, Tag, Building2, Award, Newspaper, TrendingUp, TrendingDown, PenLine } from 'lucide-react';

const RIV = DCT.data.rivals;
const TYPES = DCT.data.clientTypes;
const NEWS_ICON = { outage: Zap, promo: Tag, expansion: Building2, award: Award, rebrand: PenLine };
const MONTH_H = CFG.HOURS_PER_DAY * CFG.DAYS_PER_MONTH;

/** Barra 100% empilhada com a fatia de cada empresa (rótulo direto quando cabe). */
function ShareBar({ rows, hover, setHover }) {
  return (
    <div className="mk-share" onMouseLeave={() => setHover(null)}>
      <div className="mk-share-bar" role="img" aria-label={'Fatia de mercado: ' + rows.map((r) => r.name + ' ' + U.fmtPct(r.share * 100, 1)).join(', ')}>
        {rows.map((r) => (
          <div key={r.id} className={'mk-seg' + (hover && hover !== r.id ? ' dim' : '') + (r.id === 'player' ? ' you' : '')}
            style={{ flexGrow: Math.max(r.share, 0.004), background: r.color }} onMouseEnter={() => setHover(r.id)}>
            {r.share >= 0.09 && <span>{U.fmtPct(r.share * 100, 0)}</span>}
          </div>
        ))}
      </div>
      <div className="mk-legend">
        {rows.map((r) => (
          <button key={r.id} className={'mk-leg' + (hover === r.id ? ' on' : '')} onMouseEnter={() => setHover(r.id)}>
            <i style={{ background: r.color }} />{r.name}<b>{U.fmtPct(r.share * 100, 1)}</b><small>{U.fmtMoney(r.mrr)}/mês</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function RivalCard({ state, id, hover, setHover }) {
  const R = DCT.sim.rivals;
  const r = RIV[id], s = R.rival(state, id);
  const h = state.time.hour;
  const price = R.priceOf(state, id);
  const out = s.outageUntil > h, promo = s.promoUntil > h;
  const repDelta = s.rep - r.rep;
  return (
    <div className={'mk-rival' + (hover === id ? ' on' : '') + (out ? ' out' : '')} onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(null)}>
      <header>
        <span className="mk-logo" style={{ background: r.color }}>{r.letter}</span>
        <div><b>{r.name}</b><small>{r.tagline}</small></div>
        {out ? <span className="mk-status bad"><Zap size={11} /> Apagão · {U.fmtDuration(s.outageUntil - h)}</span>
          : promo ? <span className="mk-status promo"><Tag size={11} /> Promoção −{U.fmtPct(s.promo * 100, 0)}</span>
            : <span className="mk-status ok">Operando</span>}
      </header>
      <p className="muted small">{r.style}</p>
      <div className="mk-stats">
        <div>
          <span>Reputação</span>
          <div className="mk-rep"><i style={{ width: s.rep + '%', background: r.color }} /><em style={{ left: state.reputation + '%' }} title={'Você: ' + U.fmtNum(state.reputation)} /></div>
          <b>{U.fmtNum(s.rep)} {Math.abs(repDelta) >= 1 && <small className={repDelta > 0 ? 'c-green' : 'c-red'}>{repDelta > 0 ? '+' : '−'}{U.fmtNum(Math.abs(repDelta))}</small>}</b>
        </div>
        <div><span>Preço x referência</span><b className={price < 0.97 ? 'c-amber' : ''}>{price < 1 ? '−' : '+'}{U.fmtPct(Math.abs(price - 1) * 100, 0)}</b></div>
        <div><span>Receita estimada</span><b>{U.fmtMoney(s.mrr)}<small>/mês</small></b></div>
        <div><span>Clientes</span><b>{s.clients}</b></div>
        <div><span>Levou de você</span><b className={s.wonFromYou ? 'c-red' : ''}>{s.wonFromYou}</b></div>
      </div>
      <div className="mk-segs">{r.segments.map((t) => <span key={t}>{TYPES[t].label}</span>)}</div>
    </div>
  );
}

export default function Market() {
  const { state } = useGame();
  const ui = useUI();
  const [hover, setHover] = useState(null);
  const R = DCT.sim.rivals;
  const L = R.ensure(state);
  const sh = R.shares(state);
  const rows = sh.rows;
  const rated = L.won + L.lost;
  const lostClients = U.sum(Object.values(L.list), (s) => s.wonFromYou);
  const hist = L.history;
  const shareSeries = hist.map((row) => {
    const tot = row.player + U.sum(Object.keys(RIV), (id) => row[id] || 0);
    return tot ? (100 * row.player) / tot : 0;
  });
  const first = hist.length ? hist[0].m : 0;
  const trend = shareSeries.length > 1 ? shareSeries[shareSeries.length - 1] - shareSeries[shareSeries.length - 2] : 0;
  return (
    <div className="view-scroll mk">
      <h1 className="view-title">Mercado</h1>
      <div className="ct-kpis">
        <div className="ct-kpi"><span><PieChart size={13} /> Sua fatia do mercado</span><b>{U.fmtPct(sh.player * 100, 1)}</b>
          <small className="muted">{trend ? <>{trend > 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />} {trend > 0 ? '+' : ''}{U.fmtNum(trend, 1)} p.p. no mês</> : 'receita da região: ' + U.fmtMoney(sh.total) + '/mês'}</small></div>
        <div className="ct-kpi"><span><Trophy size={13} /> Posição</span><b>{sh.rank}º<small> de {rows.length}</small></b><small className="muted">por receita recorrente</small></div>
        <div className="ct-kpi"><span><Swords size={13} /> Concorrências</span><b>{L.won}<small> ganhas · {L.lost} perdidas</small></b><small className="muted">{rated ? 'taxa de vitória ' + U.fmtPct((100 * L.won) / rated, 0) : 'envie propostas em Contratos'}</small></div>
        <div className={'ct-kpi' + (lostClients ? ' warn' : '')}><span><UserMinus size={13} /> Clientes que foram para rivais</span><b>{lostClients}</b><small className="muted">{L.poached} após violação de SLA</small></div>
        <div className="ct-kpi"><span><Building2 size={13} /> Concorrentes</span><b>{Object.keys(RIV).length}</b><small className="muted">{Object.keys(RIV).filter((id) => R.inOutage(state, id)).length} em apagão agora</small></div>
      </div>

      <section className="mk-panel">
        <h3>Fatia da receita do mercado regional</h3>
        <ShareBar rows={rows} hover={hover} setHover={setHover} />
      </section>

      <div className="mk-grid">
        <section className="mk-panel">
          <h3>Concorrentes</h3>
          <div className="mk-rivals">{Object.keys(RIV).map((id) => <RivalCard key={id} state={state} id={id} hover={hover} setHover={setHover} />)}</div>
        </section>
        <div className="mk-side">
          <section className="mk-panel">
            <h3>Sua fatia por mês</h3>
            <TimeChart series={[{ label: 'Sua fatia', color: DCT.sim.company.color(state), values: shareSeries }]} height={150}
              format={(v) => U.fmtPct(v, 1)} axisFormat={(v) => U.fmtNum(v, 0) + '%'} minZero xLabel={(i) => 'mês ' + (first + i)}
              empty="O histórico começa no fechamento do primeiro mês." />
          </section>
          <section className="mk-panel">
            <h3><Newspaper size={14} /> Notícias do setor</h3>
            {L.news.length ? (
              <ul className="mk-news">
                {L.news.map((n, i) => {
                  const Ic = NEWS_ICON[n.kind] || Newspaper;
                  return (
                    <li key={i} className={n.kind}>
                      <span className="mk-news-ico" style={{ color: RIV[n.rival] ? RIV[n.rival].color : n.rival === 'player' ? DCT.sim.company.color(state) : undefined }}><Ic size={13} /></span>
                      <div><p>{n.text}</p><small className="muted">{U.fmtDuration(state.time.hour - n.h)} atrás · mês {Math.floor(n.h / MONTH_H) + 1}</small></div>
                    </li>
                  );
                })}
              </ul>
            ) : <Empty>Nada por enquanto. Apagões, promoções e expansões dos concorrentes aparecem aqui.</Empty>}
          </section>
          <p className="muted small">Cada proposta é disputada em <button className="link" onClick={() => ui.setView('contracts')}>Contratos</button>: o cliente pesa reputação, preço e histórico de SLA. Clientes também podem sair na renovação ou depois de uma violação de SLA.</p>
        </div>
      </div>
    </div>
  );
}
