/**
 * DCIM › Capacidade: uso de cada recurso do site, tendência das últimas
 * semanas e a data prevista em que cada um esgota.
 */
import DCT from '../../game';
import { U } from '../../ui/helpers';
import { Panel } from '../../components/common';
import { Sparkline } from '../../components/charts';
import { BookOpen, Zap, Snowflake, BatteryCharging, Server, Globe, Network, TrendingUp, CalendarClock } from 'lucide-react';

const ICON = { power: Zap, cool: Snowflake, ups: BatteryCharging, space: Server, bw: Globe, ips: Network };
const TONE = { green: '#22c55e', amber: '#f59e0b', red: '#ef4444', idle: '#64748b' };
const guide = (id) => DCT.bus.emit('guide', id);
const fmtU = (v, unit) => (unit === 'Mbps' ? DCT.sim.dcim.fmtMbps(Math.round(v)) : U.fmtNum(v, unit === 'kW' ? 1 : 0) + ' ' + unit);

function when(f) {
  if (f.tone === 'idle') return 'Sem uso ainda';
  if (f.days === 0) return f.cap ? 'Esgotado' : 'Sem capacidade instalada';
  if (f.days == null) return f.samples < 3 ? 'Coletando tendência (' + f.samples + '/3 dias)' : 'Estável ou caindo';
  if (f.days > 365) return 'Folga de mais de um ano';
  return 'Esgota em ~' + U.fmtNum(f.days, 0) + ' dias';
}

function Card({ f, state }) {
  const Icon = ICON[f.id];
  const pct = Number.isFinite(f.pct) ? f.pct : 1;
  const c = TONE[f.tone];
  return (
    <div className={'cp-card t-' + f.tone} style={{ '--c': c }}>
      <header><Icon size={15} /> {f.label}<button className="eg-learn" onClick={() => guide(f.guide)}><BookOpen size={11} /></button></header>
      <div className="cp-num"><b>{Math.round(pct * 100)}%</b><small className="muted">{fmtU(f.used, f.unit)} de {fmtU(f.cap, f.unit)}</small></div>
      <div className="cp-bar"><i style={{ width: Math.min(100, pct * 100) + '%' }} /><em style={{ left: '80%' }} /></div>
      {f.history.length > 2 && <Sparkline values={f.history} color={c} height={34} />}
      <div className="cp-when"><CalendarClock size={13} /> <b>{when(f)}</b>{f.date && f.days <= 365 ? <span className="muted"> · {U.fmtDate(f.date, false)}</span> : null}</div>
      {f.days != null && f.days > 0 && f.days <= 365 && <small className="muted"><TrendingUp size={11} /> +{fmtU(f.perDay * 30, f.unit)} por mês</small>}
      {(f.tone === 'red' || f.tone === 'amber') && <p className="cp-fix">{f.fix}</p>}
    </div>
  );
}

export default function Capacity({ state, snap }) {
  const F = DCT.sim.capacity.forecast(state, snap);
  const first = F.filter((f) => f.days != null && f.cap > 0).sort((a, b) => a.days - b.days)[0];
  return (
    <div className="cp">
      <Panel title={<span><TrendingUp size={14} /> Planejamento de capacidade</span>} right={<button className="eg-learn" onClick={() => guide('capacidade')}><BookOpen size={12} />Como funciona</button>}>
        <div className={'cp-head' + (first && first.days < 30 ? ' warn' : '')}>
          {first
            ? <span>O primeiro gargalo é <b>{first.label}</b>: {first.days === 0 ? 'já esgotou' : 'esgota em ~' + U.fmtNum(first.days, 0) + ' dias'} no ritmo das últimas semanas. Compras de rack, energia e frio levam dias para chegar: planeje antes de vender.</span>
            : <span>Nenhum recurso com tendência de esgotar. A previsão usa a reta das últimas 4 semanas (uma amostra por dia).</span>}
        </div>
        <div className="cp-grid">{F.map((f) => <Card key={f.id} f={f} state={state} />)}</div>
      </Panel>
    </div>
  );
}
