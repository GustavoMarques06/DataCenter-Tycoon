/**
 * Financeiro: indicadores, cascata do resultado projetado, composição do mês
 * corrente, receita x despesa por mês, saldo diário e histórico.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { U, CFG } from '../ui/helpers';
import { Panel, Empty } from '../components/common';
import { TimeChart, BarChart, Waterfall, Sparkline, SERIES, STATUS, moneyShort } from '../components/charts';
import { Wallet, TrendingUp, TrendingDown, Percent, Zap, CalendarClock, AlertTriangle } from 'lucide-react';

const TYPES = DCT.data.clientTypes;

/** Barras horizontais com participação no total. */
function Shares({ items, color, total }) {
  const max = items.length ? items[0][1] : 1;
  return (
    <div className="hb">
      {items.map(([k, v]) => (
        <div key={k} className="hb-row">
          <span title={k}>{k}</span>
          <div><i style={{ width: (v / max) * 100 + '%', background: color }} /></div>
          <b>{U.fmtMoney(v)}<small> {total ? Math.round((v / total) * 100) + '%' : ''}</small></b>
        </div>
      ))}
      {!items.length && <div className="muted small">—</div>}
    </div>
  );
}

export default function Finance() {
  const { state, snap } = useGame();
  const [showTable, setShowTable] = useState(false);
  const E = DCT.sim.economy;
  const month = state.finance.month;
  const totals = E.monthTotals(state);
  const est = E.estimateMonthly(state, snap);
  const history = state.finance.history;
  const p = U.dateParts(state.time.hour);
  const daily = state.samples.daily;
  const margin = est.revenue > 0 ? (est.profit / est.revenue) * 100 : 0;
  const runway = est.profit < 0 && state.money > 0 ? state.money / -est.profit : null;
  const rev = Object.entries(month.revenue).sort((a, b) => b[1] - a[1]);
  const exp = Object.entries(month.expense).sort((a, b) => b[1] - a[1]);
  const byType = {};
  for (const c of state.contracts) byType[TYPES[c.type].label] = (byType[TYPES[c.type].label] || 0) + c.monthly;
  const mrrTypes = Object.entries(byType).sort((a, b) => b[1] - a[1]);
  const pue = snap.itKW > 0 ? snap.totalKW / snap.itKW : null;
  const level = DCT.sim.progression.level(state);
  const SI = DCT.sim.sites;
  const many = SI.many(state);
  const nSites = SI.list(state).length;
  const steps = [
    { label: 'Receita', value: est.revenue, total: true, note: many ? SI.sum(state, (b) => b.contracts.length) + ' contrato(s) em ' + nSites + ' sites' : state.contracts.length + ' contrato(s) ativos' },
    { label: 'Energia', value: -est.energy, note: many ? 'Consumo dos ' + nSites + ' sites, cada um com a tarifa da sua cidade' : U.fmtNum(snap.totalKW, 1) + ' kW × ' + (CFG.HOURS_PER_DAY * CFG.DAYS_PER_MONTH) + ' h × R$ ' + U.fmtNum(DCT.sim.economy.kwhPrice(state), 3) + '/kWh' },
    { label: 'Aluguel', value: -est.rent, note: many ? SI.list(state).map((x) => SI.name(state, x.id)).join(' + ') : level.name },
    ...(est.payroll > 0 ? [{ label: 'Equipe', value: -est.payroll, note: (many ? SI.sum(state, (b) => DCT.sim.staff.headcount(b)) : DCT.sim.staff.headcount(state)) + ' pessoa(s)' }] : []),
    { label: 'Link e IPs', value: -est.internet, note: 'Operadora, redundância e blocos IPv4' },
    { label: 'Manutenção', value: -est.maintenance, note: CFG.MAINTENANCE_RATE * 100 + '% do valor instalado por mês' },
    ...(est.licenses > 0 ? [{ label: 'Licenças', value: -est.licenses, note: 'Assinaturas de sistema operacional (RHEL)' }] : []),
    { label: 'Resultado', value: est.profit, total: true, note: 'Margem ' + U.fmtNum(margin, 1) + '%' },
  ];
  return (
    <div className="view-scroll fin">
      <h1 className="view-title">Financeiro</h1>
      <div className="ct-kpis">
        <div className={'ct-kpi' + (state.money < 0 ? ' bad' : '')}><span><Wallet size={13} /> Saldo</span><b>{U.fmtMoney(state.money)}</b>
          <Sparkline values={daily.map((d) => d.money)} color={SERIES[0]} height={28} /></div>
        <div className="ct-kpi"><span>{totals.profit >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />} {U.monthLabel(p.monthIndex)} até o dia {p.day}</span>
          <b className={totals.profit >= 0 ? 'c-green' : 'c-red'}>{U.fmtMoney(totals.profit)}</b><small className="muted">resultado · investido {U.fmtMoney(totals.capex)}</small></div>
        <div className={'ct-kpi' + (est.profit < 0 ? ' bad' : '')}><span><CalendarClock size={13} /> Resultado projetado</span>
          <b className={est.profit >= 0 ? 'c-green' : 'c-red'}>{U.fmtMoney(est.profit)}<small>/mês</small></b><small className="muted">no ritmo atual</small></div>
        <div className="ct-kpi"><span><Percent size={13} /> Margem operacional</span><b className={margin >= 0 ? '' : 'c-red'}>{U.fmtNum(margin, 1)}%</b><small className="muted">receita {U.fmtMoney(est.revenue)}/mês</small></div>
        <div className="ct-kpi"><span><Zap size={13} /> Energia</span><b>{U.fmtMoney(est.energy)}<small>/mês</small></b><small className="muted">{U.fmtNum(state.finance.energyKWhMonth)} kWh no mês{pue ? ' · PUE ' + U.fmtNum(pue, 2) : ''}</small></div>
      </div>
      {state.finance.negativeDays > 0 && <div className="warn-line"><AlertTriangle size={13} /> Saldo negativo há {state.finance.negativeDays} dia(s). Falência em {CFG.INSOLVENCY_DAYS - state.finance.negativeDays} dia(s).</div>}
      {runway != null && <div className="warn-line"><AlertTriangle size={13} /> Prejuízo projetado: o saldo atual cobre cerca de {U.fmtNum(runway, 1)} mês(es) neste ritmo.</div>}

      <div className="fin-top">
        <Panel title="De onde vem e para onde vai (projeção mensal)">
          <Waterfall steps={steps} height={240} format={(v) => moneyShort(v)} axisFormat={moneyShort} />
        </Panel>
        <Panel title={'Mês corrente — ' + U.monthLabel(p.monthIndex)}>
          <h4 className="fin-h">Receitas <b className="c-green">{U.fmtMoney(totals.revenue)}</b></h4>
          <Shares items={rev} color={SERIES[0]} total={totals.revenue} />
          <h4 className="fin-h">Despesas operacionais <b className="c-red">{U.fmtMoney(totals.expense)}</b></h4>
          <Shares items={exp} color={SERIES[1]} total={totals.expense} />
          <div className="fin-foot">
            <span>Investimentos (equipamentos e obras) <b>{U.fmtMoney(totals.capex)}</b></span>
            <span>Bônus de objetivos <b className="c-green">{U.fmtMoney(totals.bonus)}</b></span>
          </div>
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="Receita x despesas por mês">
          <BarChart height={200} format={(v) => U.fmtMoney(v)} axisFormat={moneyShort}
            series={[{ label: 'Receita', color: SERIES[0] }, { label: 'Despesas', color: SERIES[1] }]}
            groups={history.map((h) => ({ label: U.monthLabel(h.monthIndex).slice(0, 3), full: U.monthLabel(h.monthIndex), values: [h.revenue, h.expense] }))}
            empty="O primeiro fechamento acontece no fim do mês 1." />
        </Panel>
        <Panel title="Resultado operacional por mês">
          <BarChart height={200} format={(v) => U.fmtMoney(v)} axisFormat={moneyShort}
            series={[{ label: 'Resultado', color: (v) => (v >= 0 ? STATUS.good : STATUS.critical) }]}
            groups={history.map((h) => ({ label: U.monthLabel(h.monthIndex).slice(0, 3), full: U.monthLabel(h.monthIndex), values: [h.profit] }))}
            empty="O primeiro fechamento acontece no fim do mês 1." />
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="Saldo diário">
          <TimeChart height={190} format={(v) => U.fmtMoney(v)} axisFormat={moneyShort}
            series={[{ label: 'Saldo', color: SERIES[0], values: daily.map((d) => d.money) }]}
            xLabel={(i) => 'Dia ' + Math.round(daily[i].d)} xTick={(i) => 'dia ' + Math.round(daily[i].d)} minZero />
        </Panel>
        <Panel title="Receita recorrente por tipo de cliente">
          {mrrTypes.length ? <Shares items={mrrTypes} color={SERIES[2]} total={U.sum(mrrTypes, (e) => e[1])} /> : <Empty>Nenhum contrato ativo.</Empty>}
        </Panel>
      </div>

      <Panel title="Histórico mensal" right={history.length > 0 && <button className="btn small" onClick={() => setShowTable(!showTable)}>{showTable ? 'Ocultar tabela' : 'Mostrar tabela'}</button>}>
        {!history.length ? <Empty>O primeiro fechamento acontece no fim do mês 1.</Empty> : showTable ? (
          <table className="table">
            <thead><tr><th>Mês</th><th>Receita</th><th>Despesas</th><th>Resultado</th><th>Investimentos</th><th>Energia</th><th>Saldo final</th></tr></thead>
            <tbody>
              {history.slice().reverse().map((h) => (
                <tr key={h.monthIndex}>
                  <td>{U.monthLabel(h.monthIndex)}</td>
                  <td className="mono">{U.fmtMoney(h.revenue)}</td>
                  <td className="mono">{U.fmtMoney(h.expense)}</td>
                  <td className={'mono ' + (h.profit >= 0 ? 'c-green' : 'c-red')}>{U.fmtMoney(h.profit)}</td>
                  <td className="mono">{U.fmtMoney(h.capex)}</td>
                  <td className="mono">{U.fmtNum(h.energyKWh)} kWh</td>
                  <td className="mono">{U.fmtMoney(h.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="muted small">{history.length} mês(es) fechados. Melhor mês: {U.monthLabel(history.slice().sort((a, b) => b.profit - a.profit)[0].monthIndex)} ({U.fmtMoney(Math.max(...history.map((h) => h.profit)))}).</div>}
      </Panel>
    </div>
  );
}
