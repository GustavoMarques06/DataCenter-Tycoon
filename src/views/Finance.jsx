/**
 * Financeiro: livro-razão do mês corrente, estimativa mensal, histórico e gráficos.
 */
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { U, CFG } from '../ui/helpers';
import { Panel, LineChart, BarChart, Empty } from '../components/common';

function Ledger({ title, items, tone }) {
  const entries = Object.entries(items).sort((a, b) => b[1] - a[1]);
  const total = U.sum(entries, (e) => e[1]);
  return (
    <div className="ledger">
      <h4>{title}</h4>
      {entries.length ? entries.map(([k, v]) => (
        <div key={k} className="ledger-row"><span>{k}</span><span>{U.fmtMoney(v)}</span></div>
      )) : <div className="muted small">—</div>}
      <div className={'ledger-row total c-' + tone}><span>Total</span><span>{U.fmtMoney(total)}</span></div>
    </div>
  );
}

export default function Finance() {
  const { state, snap } = useGame();
  const E = DCT.sim.economy;
  const month = state.finance.month;
  const totals = E.monthTotals(state);
  const est = E.estimateMonthly(state, snap);
  const history = state.finance.history;
  const p = U.dateParts(state.time.hour);

  return (
    <div className="view-scroll">
      <h1 className="view-title">Financeiro</h1>
      <div className="grid-2">
        <Panel title={'Mês corrente — ' + U.monthLabel(p.monthIndex) + ' (dia ' + p.day + ')'}>
          <div className="grid-2 tight">
            <Ledger title="Receitas" items={month.revenue} tone="green" />
            <Ledger title="Despesas operacionais" items={month.expense} tone="red" />
          </div>
          <div className="ledger-summary">
            <div><span className="muted">Resultado operacional</span><b className={totals.profit >= 0 ? 'c-green' : 'c-red'}>{U.fmtMoney(totals.profit)}</b></div>
            <div><span className="muted">Investimentos (equipamentos e obras)</span><b>{U.fmtMoney(totals.capex)}</b></div>
            <div><span className="muted">Bônus de objetivos</span><b className="c-green">{U.fmtMoney(totals.bonus)}</b></div>
            <div><span className="muted">Energia consumida</span><b>{U.fmtNum(state.finance.energyKWhMonth)} kWh</b></div>
          </div>
        </Panel>
        <Panel title="Projeção mensal (ritmo atual)">
          <div className="ledger">
            <div className="ledger-row"><span>Contratos</span><span className="c-green">{U.fmtMoney(est.revenue)}</span></div>
            <div className="ledger-row"><span>Energia ({U.fmtNum(snap.totalKW, 1)} kW × R$ {U.fmtNum(CFG.ENERGY_PRICE_KWH, 2)}/kWh)</span><span>{U.fmtMoney(est.energy)}</span></div>
            <div className="ledger-row"><span>Aluguel ({DCT.sim.progression.level(state).short})</span><span>{U.fmtMoney(est.rent)}</span></div>
            {est.payroll > 0 && <div className="ledger-row"><span>Folha de pagamento ({DCT.sim.staff.headcount(state)} pessoas)</span><span>{U.fmtMoney(est.payroll)}</span></div>}
            <div className="ledger-row"><span>Internet</span><span>{U.fmtMoney(est.internet)}</span></div>
            <div className="ledger-row"><span>Manutenção ({CFG.MAINTENANCE_RATE * 100}% do valor instalado)</span><span>{U.fmtMoney(est.maintenance)}</span></div>
            <div className={'ledger-row total ' + (est.profit >= 0 ? 'c-green' : 'c-red')}><span>Resultado estimado</span><span>{U.fmtMoney(est.profit)}</span></div>
          </div>
          {state.finance.negativeDays > 0 && (
            <div className="warn-line">Saldo negativo há {state.finance.negativeDays} dia(s). Falência em {CFG.INSOLVENCY_DAYS - state.finance.negativeDays} dia(s).</div>
          )}
        </Panel>
      </div>
      <div className="grid-2">
        <Panel title="Saldo diário">
          <LineChart height={140} format={(v) => U.fmtMoney(v)} series={[{ label: 'Saldo', color: '#22c55e', values: state.samples.daily.map((d) => d.money) }]} />
        </Panel>
        <Panel title="Resultado operacional por mês">
          <BarChart height={140} format={(v) => U.fmtMoney(v)} values={history.map((h) => h.profit)} labels={history.map((h) => U.monthLabel(h.monthIndex).slice(0, 3))} />
        </Panel>
      </div>
      <Panel title="Histórico mensal">
        {history.length ? (
          <table className="table">
            <thead><tr><th>Mês</th><th>Receita</th><th>Despesas</th><th>Resultado</th><th>Investimentos</th><th>Energia</th><th>Saldo final</th></tr></thead>
            <tbody>
              {history.slice().reverse().map((h) => (
                <tr key={h.monthIndex}>
                  <td>{U.monthLabel(h.monthIndex)}</td>
                  <td>{U.fmtMoney(h.revenue)}</td>
                  <td>{U.fmtMoney(h.expense)}</td>
                  <td className={h.profit >= 0 ? 'c-green' : 'c-red'}>{U.fmtMoney(h.profit)}</td>
                  <td>{U.fmtMoney(h.capex)}</td>
                  <td>{U.fmtNum(h.energyKWh)} kWh</td>
                  <td>{U.fmtMoney(h.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>O primeiro fechamento acontece no fim do mês 1.</Empty>}
      </Panel>
    </div>
  );
}
