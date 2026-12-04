/**
 * Dashboard: indicadores principais, alertas ativos, objetivos e gráficos.
 * Todos os números vêm do estado/snapshot da simulação.
 */
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { U, tempTone, POWER_MODE } from '../ui/helpers';
import { Kpi, Panel, LineChart, Empty, Dot } from '../components/common';

export default function Dashboard() {
  const { state, snap } = useGame();
  const est = DCT.sim.economy.estimateMonthly(state, snap);
  const racks = DCT.sim.infra.racks(state).length;
  const done = state.objectives.done;
  const objectives = DCT.sim.objectives.LIST;
  const hourly = state.samples.hourly;
  const daily = state.samples.daily;
  const mode = POWER_MODE[state.power.mode];

  return (
    <div className="view-scroll">
      <h1 className="view-title">Dashboard</h1>
      <div className="kpi-grid">
        <Kpi label="Saldo" value={U.fmtMoney(state.money)} tone={state.money < 0 ? 'red' : undefined} />
        <Kpi label="Receita mensal" value={U.fmtMoney(est.revenue)} sub={state.contracts.length + ' contrato(s) ativo(s)'} />
        <Kpi label="Despesas mensais (estimadas)" value={U.fmtMoney(est.expenses)} sub={'Energia ' + U.fmtMoney(est.energy)} />
        <Kpi label="Lucro mensal (estimado)" value={U.fmtMoney(est.profit)} tone={est.profit >= 0 ? 'green' : 'red'} />
        <Kpi label="Racks" value={racks} />
        <Kpi label="Servidores online" value={snap.serversOnline + ' / ' + snap.serversTotal} tone={snap.serversOnline < snap.serversTotal ? 'amber' : undefined} />
        <Kpi label="Consumo elétrico" value={U.fmtNum(snap.totalKW, 1) + ' kW'} sub={'TI ' + U.fmtNum(snap.itKW, 1) + ' kW · capacidade ' + U.fmtNum(snap.supplyKW) + ' kW · ' + mode.label} />
        <Kpi label="Temperatura da sala" value={U.fmtNum(snap.roomTemp, 1) + ' °C'} tone={tempTone(snap.roomTemp)} />
        <Kpi label="PUE" value={snap.pue ? U.fmtNum(snap.pue, 2) : '—'} sub="Energia total ÷ energia de TI" />
        <Kpi label="Disponibilidade (mês)" value={U.fmtPct(snap.availability, 2)} tone={snap.availability < 99.5 ? 'red' : snap.availability < 99.9 ? 'amber' : 'green'} />
        <Kpi label="Alertas ativos" value={snap.alerts.length} tone={snap.alerts.length ? 'red' : 'green'} />
        <Kpi label="Reputação" value={U.fmtNum(state.reputation) + ' / 100'} />
      </div>

      <div className="grid-2">
        <Panel title="Alertas ativos">
          {snap.alerts.length ? (
            <ul className="alert-list">
              {snap.alerts.map((a, i) => <li key={i} className={'lvl-' + a.level}><Dot tone={a.level === 'error' ? 'red' : 'amber'} />{a.msg}</li>)}
            </ul>
          ) : <Empty>Nenhum alerta. Operação estável.</Empty>}
        </Panel>
        <Panel title={'Objetivos (' + done.length + '/' + objectives.length + ')'}>
          <ul className="objectives">
            {objectives.map((o) => (
              <li key={o.id} className={done.includes(o.id) ? 'done' : ''}>
                <span className="check">{done.includes(o.id) ? '✓' : ''}</span>
                <span className="obj-text">{o.text}</span>
                <span className="muted">+{U.fmtMoney(o.reward)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid-2">
        <Panel title="Temperatura e carga — últimas 168 h">
          <LineChart height={140} format={(v) => U.fmtNum(v, 1)} series={[
            { label: 'Temperatura (°C)', color: '#f59e0b', values: hourly.map((s) => s.temp) },
            { label: 'Consumo total (kW)', color: '#3b82f6', values: hourly.map((s) => s.totalKW) },
          ]} />
        </Panel>
        <Panel title="Saldo — últimos 90 dias">
          <LineChart height={140} format={(v) => U.fmtMoney(v)} series={[
            { label: 'Saldo', color: '#22c55e', values: daily.map((s) => s.money) },
          ]} />
        </Panel>
      </div>
    </div>
  );
}
