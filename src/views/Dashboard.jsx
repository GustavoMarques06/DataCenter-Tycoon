/**
 * Dashboard em estilo NOC: status geral, cartões com tendência, medidores
 * de energia/refrigeração/temperatura, mapa de racks, alertas e gráficos
 * interativos. Tudo clicável leva à tela correspondente.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U, EQ, CFG, POWER_MODE, rackTone, deviceStatus } from '../ui/helpers';
import { Empty } from '../components/common';
import { TimeChart, Sparkline, Gauge, SERIES, moneyShort } from '../components/charts';
import { play } from '../ui/sound';
import {
  ShieldCheck, ShieldAlert, ShieldX, Wallet, Repeat, TrendingUp, Activity, Zap, Snowflake, Thermometer,
  OctagonAlert, TriangleAlert, CircleCheck, ChevronRight, Trophy, Building2, Server, Gauge as GaugeIcon,
} from 'lucide-react';

const TONE_ICON = { good: CircleCheck, warning: TriangleAlert, critical: OctagonAlert };
const TONE_LABEL = { good: 'Normal', warning: 'Atenção', critical: 'Crítico' };
const toneOf = (f, warn = 0.75, crit = 0.9) => (f >= crit ? 'critical' : f >= warn ? 'warning' : 'good');

function StatusChip({ tone, children }) {
  const Ic = TONE_ICON[tone];
  return <span className={'nc-chip ' + tone}><Ic size={13} />{children || TONE_LABEL[tone]}</span>;
}

/** Cartão com número principal e sparkline (o valor muda ao passar o mouse). */
function TrendTile({ icon: Icon, label, values, fmt, sub, color, onClick, tone, xLabel }) {
  const [hi, setHi] = useState(null);
  const cur = values.length ? values[values.length - 1] : null;
  const shown = hi != null ? values[hi] : cur;
  const first = values.length ? values[0] : null;
  const delta = cur != null && first != null && values.length > 1 ? cur - first : null;
  return (
    <button className="nc-tile" onClick={onClick}>
      <div className="nc-tile-head"><Icon size={15} /><span>{label}</span><ChevronRight size={14} className="nc-go" /></div>
      <div className={'nc-tile-val' + (tone ? ' c-' + tone : '')}>{shown != null ? fmt(shown) : '—'}</div>
      <div className="nc-tile-sub">
        {hi != null ? xLabel(hi) : delta != null
          ? <><span className={delta >= 0 ? 'c-green' : 'c-red'}>{delta >= 0 ? '▲' : '▼'} {fmt(Math.abs(delta))}</span> {sub}</>
          : sub}
      </div>
      <Sparkline values={values} color={color} onHover={setHi} />
    </button>
  );
}

function HealthHero({ state, snap, onIncidents }) {
  const errors = snap.alerts.filter((a) => a.level === 'error').length;
  const warns = snap.alerts.length - errors;
  const tone = state.power.mode === 'blackout' || errors ? 'critical' : warns ? 'warning' : 'good';
  const Icon = tone === 'critical' ? ShieldX : tone === 'warning' ? ShieldAlert : ShieldCheck;
  const title = { good: 'Operação normal', warning: 'Operação com alertas', critical: 'Operação crítica' }[tone];
  const open = snap.openIncidents.length;
  return (
    <div className={'nc-hero ' + tone}>
      <div className="nc-hero-ic"><Icon size={34} /></div>
      <div className="nc-hero-txt">
        <div className="nc-hero-title">{title}</div>
        <div className="nc-hero-sub">
          {errors > 0 && <StatusChip tone="critical">{errors} crítico(s)</StatusChip>}
          {warns > 0 && <StatusChip tone="warning">{warns} aviso(s)</StatusChip>}
          {!snap.alerts.length && <StatusChip tone="good">Sem alertas</StatusChip>}
          <span className="muted">· energia: {POWER_MODE[state.power.mode].label}</span>
        </div>
      </div>
      <div className="nc-hero-stats">
        <div><b className={snap.availability < 99.5 ? 'c-red' : snap.availability < 99.9 ? 'c-amber' : 'c-green'}>{U.fmtPct(snap.availability, 2)}</b><span>disponibilidade no mês</span></div>
        <div><b>{snap.serversOnline}/{snap.serversTotal}</b><span>servidores online</span></div>
        <button className="nc-hero-btn" onClick={onIncidents}><b className={open ? 'c-red' : ''}>{open}</b><span>incidente(s) aberto(s) <ChevronRight size={12} /></span></button>
      </div>
    </div>
  );
}

function GaugeCard({ icon: Icon, title, value, max, center, sub, warn, crit, values, color, onClick, extra }) {
  const f = max > 0 ? value / max : 0;
  const tone = toneOf(f, warn, crit);
  return (
    <button className="nc-gauge" onClick={onClick}>
      <div className="nc-tile-head"><Icon size={15} /><span>{title}</span><StatusChip tone={tone} /></div>
      <Gauge value={value} max={max} warn={warn} crit={crit} center={center} sub={sub} size={168} />
      {extra && <div className="nc-gauge-extra">{extra}</div>}
      {values && <Sparkline values={values} color={color} height={30} />}
    </button>
  );
}

/** Mapa de racks: cada rack com seus equipamentos coloridos pelo status. */
function RackMap({ state, snap, ui }) {
  const racks = DCT.sim.infra.racks(state).slice().sort((a, b) => a.name.localeCompare(b.name, 'pt', { numeric: true }));
  if (!racks.length) return <Empty>Nenhum rack instalado. <button className="link" onClick={() => ui.setView('floor')}>Abrir Construção</button></Empty>;
  return (
    <div className="nc-racks">
      {racks.map((r) => {
        const m = EQ[r.model];
        const devs = DCT.sim.infra.devicesInRack(state, r.id);
        const kw = snap.rackKW[r.id] || 0;
        const tone = rackTone(state, snap, r.id);
        const inlet = snap.rackInlet[r.id];
        return (
          <button key={r.id} className={'nc-rack t-' + tone} onClick={() => { play('click'); ui.select(r.id); ui.setView('floor'); }}
            title={r.name + ' · ' + devs.length + ' equipamento(s) · ' + U.fmtNum(kw, 2) + ' kW' + (inlet != null ? ' · entrada ' + U.fmtNum(inlet, 1) + ' °C' : '')}>
            <div className="nc-rack-name"><span className={'dot t-' + tone} />{r.name}</div>
            <div className="nc-rack-heat" style={{ background: inlet == null ? '#3a3f47' : inlet < 25 ? '#38bdf8' : inlet < 30 ? '#4ade80' : inlet < 35 ? '#f59e0b' : '#ef4444' }} />
            <div className="nc-rack-col">
              {devs.map((d) => {
                const st = deviceStatus(state, snap, d);
                return <i key={d.id} className={'t-' + st.tone + ' c-' + EQ[d.model].category} style={{ bottom: ((d.u - 1) / m.units) * 100 + '%', height: (EQ[d.model].units / m.units) * 100 + '%', '--d': (d.id.length * 37 + d.u * 113) % 1700 + 'ms' }} />;
              })}
            </div>
            <div className="nc-rack-kw"><span style={{ width: Math.min(100, (kw / m.maxKW) * 100) + '%' }} /></div>
            <div className="nc-rack-foot">{U.fmtNum(kw, 1)} kW{inlet != null ? ' · ' + U.fmtNum(inlet, 0) + '°' : ''}</div>
          </button>
        );
      })}
    </div>
  );
}

function Alerts({ snap, ui }) {
  if (!snap.alerts.length) return <div className="nc-allclear"><CircleCheck size={28} /><div><b>Tudo em ordem</b><span>Nenhum alerta ativo.</span></div></div>;
  return (
    <ul className="nc-alerts">
      {snap.alerts.map((a, i) => {
        const tone = a.level === 'error' ? 'critical' : 'warning';
        const Ic = TONE_ICON[tone];
        return (
          <li key={i} className={tone}>
            <Ic size={15} />
            <span className="nc-alert-lvl">{a.level === 'error' ? 'Crítico' : 'Aviso'}</span>
            <span className="nc-alert-msg">{a.msg}</span>
          </li>
        );
      })}
      {snap.openIncidents.length > 0 && <li className="nc-alert-more"><button className="link" onClick={() => ui.setView('incidents')}>Ver incidentes →</button></li>}
    </ul>
  );
}

function Goals({ state, snap, ui }) {
  const P = DCT.sim.progression;
  const nx = P.next(state);
  const reqs = nx ? P.requirements(state, snap) : [];
  const okN = reqs.filter((r) => r.ok).length;
  const list = DCT.sim.objectives.LIST;
  const done = state.objectives.done;
  const pending = list.filter((o) => !done.includes(o.id)).slice(0, 4);
  return (
    <div className="nc-goals">
      {nx && (
        <button className="nc-level" onClick={() => ui.setView('company')}>
          <div className="nc-tile-head"><Building2 size={15} /><span>Próximo nível: {nx.name}</span><ChevronRight size={14} className="nc-go" /></div>
          <div className="nc-level-bar"><i style={{ width: (reqs.length ? (okN / reqs.length) * 100 : 0) + '%' }} /></div>
          <div className="nc-level-reqs">
            {reqs.map((r) => <span key={r.text} className={r.ok ? 'ok' : ''}>{r.ok ? '✓' : '○'} {r.text}</span>)}
          </div>
        </button>
      )}
      <div className="nc-obj-head"><Trophy size={14} /> Objetivos <b>{done.length}/{list.length}</b>
        <div className="nc-obj-bar"><i style={{ width: (done.length / list.length) * 100 + '%' }} /></div>
      </div>
      <ul className="nc-objs">
        {pending.map((o) => <li key={o.id}><span className="nc-obj-dot" /><span>{o.text}</span><b>+{U.fmtMoney(o.reward)}</b></li>)}
        {!pending.length && <li className="muted">Todos os objetivos concluídos!</li>}
      </ul>
    </div>
  );
}

export default function Dashboard() {
  const { state, snap } = useGame();
  const ui = useUI();
  const est = DCT.sim.economy.estimateMonthly(state, snap);
  const hourly = state.samples.hourly;
  const daily = state.samples.daily;
  const last24 = hourly.slice(-24);
  const go = (v) => () => { play('click'); ui.setView(v); };
  const dLabel = (arr) => (i) => U.fmtDate(arr[i].d * CFG.HOURS_PER_DAY, false);
  const hLabel = (arr) => (i) => U.fmtDate(arr[i].h);
  const hTick = (arr) => (i) => { const p = U.dateParts(arr[i].h); return String(p.day).padStart(2, '0') + '/' + String(p.month).padStart(2, '0') + ' ' + p.hh + 'h'; };
  const coolCap = snap.coolingCapKW || 0;

  return (
    <div className="view-scroll nc">
      <HealthHero state={state} snap={snap} onIncidents={go('incidents')} />

      <div className="nc-tiles">
        <TrendTile icon={Wallet} label="Saldo" values={daily.map((s) => s.money)} fmt={U.fmtMoney} sub="no período" color={SERIES[0]}
          tone={state.money < 0 ? 'red' : undefined} onClick={go('finance')} xLabel={dLabel(daily)} />
        <TrendTile icon={Repeat} label="Receita recorrente (MRR)" values={daily.map((s) => s.mrr)} fmt={U.fmtMoney} sub={state.contracts.length + ' contrato(s)'} color={SERIES[2]}
          onClick={go('contracts')} xLabel={dLabel(daily)} />
        <button className="nc-tile" onClick={go('finance')}>
          <div className="nc-tile-head"><TrendingUp size={15} /><span>Resultado do mês</span><ChevronRight size={14} className="nc-go" /></div>
          <div className={'nc-tile-val c-' + (est.profit >= 0 ? 'green' : 'red')}>{U.fmtMoney(est.profit)}</div>
          <div className="nc-tile-sub">estimativa · receita {U.fmtMoney(est.revenue)}</div>
          <div className="nc-split">
            <span style={{ flex: Math.max(1, est.energy) }} className="e" title={'Energia ' + U.fmtMoney(est.energy)} />
            <span style={{ flex: Math.max(1, est.expenses - est.energy) }} className="o" title={'Outras despesas ' + U.fmtMoney(est.expenses - est.energy)} />
          </div>
          <div className="nc-split-leg"><span><i className="e" />Energia {U.fmtMoney(est.energy)}</span><span><i className="o" />Outras {U.fmtMoney(est.expenses - est.energy)}</span></div>
        </button>
        <button className="nc-tile" onClick={go('company')}>
          <div className="nc-tile-head"><Activity size={15} /><span>Reputação</span><ChevronRight size={14} className="nc-go" /></div>
          <div className="nc-tile-val">{U.fmtNum(state.reputation)}<small> / 100</small></div>
          <div className="nc-tile-sub">{DCT.data.levels[state.level - 1].name}</div>
          <div className="nc-rep"><i style={{ width: state.reputation + '%' }} /></div>
        </button>
      </div>

      <div className="nc-gauges">
        <GaugeCard icon={Zap} title="Energia" value={snap.totalKW} max={snap.supplyKW}
          center={U.fmtNum(snap.totalKW, 1) + ' kW'} sub={'de ' + U.fmtNum(snap.supplyKW) + ' kW contratados'}
          extra={<>TI {U.fmtNum(snap.itKW, 1)} kW · PUE <b>{snap.pue ? U.fmtNum(snap.pue, 2) : '—'}</b></>}
          values={last24.map((s) => s.totalKW)} color={SERIES[0]} onClick={go('floor')} />
        <GaugeCard icon={Snowflake} title="Refrigeração" value={snap.heatKW} max={coolCap || 1}
          center={coolCap ? U.fmtPct((snap.heatKW / coolCap) * 100, 0) : '—'} sub={U.fmtNum(snap.heatKW, 1) + ' de ' + U.fmtNum(coolCap, 0) + ' kW de calor'}
          extra={snap.liquid && (snap.liquid.demandKW > 0 || snap.liquid.capKW > 0)
            ? <>Água <b className={snap.liquid.factor < 0.999 ? 'c-red' : ''}>{U.fmtNum(snap.liquid.capturedKW, 1)} / {U.fmtNum(snap.liquid.capKW, 0)} kW</b> nas CDUs</>
            : <>{DCT.sim.infra.floorOf(state, 'cooling').length} unidade(s) de refrigeração</>} onClick={go('floor')} />
        <GaugeCard icon={Thermometer} title="Temperatura" value={Math.max(0, snap.roomTemp - 15)} max={CFG.SHUTDOWN_C - 15}
          warn={(27 - 15) / (CFG.SHUTDOWN_C - 15)} crit={(CFG.THROTTLE_C - 15) / (CFG.SHUTDOWN_C - 15)}
          center={U.fmtNum(snap.roomTemp, 1) + ' °C'} sub={'limite ' + CFG.THROTTLE_C + ' °C'}
          values={last24.map((s) => s.temp)} color={SERIES[1]} onClick={go('floor')} />
        <GaugeCard icon={GaugeIcon} title="Bateria (UPS)" value={snap.upsMaxKWh - snap.upsChargeKWh} max={snap.upsMaxKWh || 1} warn={0.5} crit={0.8}
          center={snap.upsMaxKWh ? U.fmtPct((snap.upsChargeKWh / snap.upsMaxKWh) * 100, 0) : 'sem UPS'}
          sub={snap.upsMaxKWh ? 'autonomia ' + (!isFinite(snap.upsAutonomyHours) ? 'indeterminada' : snap.upsAutonomyHours < 1 ? U.fmtNum(snap.upsAutonomyHours * 60) + ' min' : U.fmtNum(snap.upsAutonomyHours, 1) + ' h') : 'compre um nobreak na Loja'}
          extra={<>Gerador: {snap.generatorKW ? U.fmtNum(snap.generatorKW) + ' kW' : 'não instalado'}</>} onClick={go('floor')} />
      </div>

      <div className="nc-row">
        <section className="panel nc-map">
          <header className="panel-head"><h3><Server size={13} /> Mapa de racks</h3><span className="muted small">clique para abrir na Construção</span></header>
          <div className="panel-body"><RackMap state={state} snap={snap} ui={ui} /></div>
        </section>
        <section className="panel nc-alert-panel">
          <header className="panel-head"><h3>Alertas ativos</h3>{snap.alerts.length > 0 && <span className="nc-count">{snap.alerts.length}</span>}</header>
          <div className="panel-body"><Alerts snap={snap} ui={ui} /></div>
        </section>
      </div>

      <div className="nc-row">
        <section className="panel">
          <header className="panel-head"><h3>Consumo elétrico — últimos 7 dias</h3></header>
          <div className="panel-body">
            <TimeChart minZero series={[
              { label: 'Total (kW)', color: SERIES[0], values: hourly.map((s) => s.totalKW) },
              { label: 'TI (kW)', color: SERIES[1], values: hourly.map((s) => s.itKW) },
            ]} format={(v) => U.fmtNum(v, 1) + ' kW'} xLabel={hLabel(hourly)} xTick={hTick(hourly)}
              thresholds={snap.supplyKW && Math.max(0, ...hourly.map((s) => s.totalKW)) > snap.supplyKW * 0.6 ? [{ value: snap.supplyKW, label: 'capacidade ' + U.fmtNum(snap.supplyKW) + ' kW' }] : []} />
          </div>
        </section>
        <section className="panel">
          <header className="panel-head"><h3>Temperatura da sala — últimos 7 dias</h3></header>
          <div className="panel-body">
            <TimeChart series={[{ label: 'Temperatura', color: SERIES[0], values: hourly.map((s) => s.temp) }]}
              format={(v) => U.fmtNum(v, 1) + ' °C'} xLabel={hLabel(hourly)} xTick={hTick(hourly)}
              thresholds={[{ value: CFG.THROTTLE_C, label: 'throttling ' + CFG.THROTTLE_C + ' °C' }]} />
          </div>
        </section>
      </div>

      <div className="nc-row">
        <section className="panel">
          <header className="panel-head"><h3>Saldo — últimos 90 dias</h3></header>
          <div className="panel-body">
            <TimeChart series={[{ label: 'Saldo', color: SERIES[0], values: daily.map((s) => s.money) }]}
              format={(v) => U.fmtMoney(v)} axisFormat={moneyShort} xLabel={dLabel(daily)} />
          </div>
        </section>
        <section className="panel">
          <header className="panel-head"><h3>Progresso</h3></header>
          <div className="panel-body"><Goals state={state} snap={snap} ui={ui} /></div>
        </section>
      </div>
    </div>
  );
}
