/**
 * Componentes visuais reutilizáveis.
 */
import { U } from '../ui/helpers';

export function Badge({ tone = 'gray', children }) {
  return <span className={'badge t-' + tone}>{children}</span>;
}

export function Dot({ tone = 'gray' }) {
  return <span className={'dot t-' + tone} />;
}

/** Barra de progresso. Se `tone` não for informado, a cor segue a ocupação. */
export function Meter({ value, max, tone, small }) {
  const pct = max > 0 ? U.clamp((value / max) * 100, 0, 100) : 0;
  const t = tone || (pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'blue');
  return (
    <div className={'meter' + (small ? ' small' : '')}>
      <div className={'meter-fill bg-' + t} style={{ width: pct + '%' }} />
    </div>
  );
}

/** Linha "rótulo  valor" com medidor opcional. */
export function Stat({ label, value, meter, tone }) {
  return (
    <div className="stat">
      <div className="stat-row">
        <span className="muted">{label}</span>
        <span className={'stat-value' + (tone ? ' c-' + tone : '')}>{value}</span>
      </div>
      {meter && <Meter {...meter} small />}
    </div>
  );
}

export function Kpi({ label, value, sub, tone }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className={'kpi-value' + (tone ? ' c-' + tone : '')}>{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export function Panel({ title, right, children, className = '' }) {
  return (
    <section className={'panel ' + className}>
      {(title || right) && (
        <header className="panel-head">
          <h3>{title}</h3>
          {right && <div className="panel-right">{right}</div>}
        </header>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

const CHART_W = 600;

/** Gráfico de linhas em SVG. series: [{ label, color, values: number[] }] */
export function LineChart({ series, height = 150, format = (v) => U.fmtNum(v) }) {
  const all = series.flatMap((s) => s.values);
  if (all.length < 2) return <Empty>Dados insuficientes — avance o tempo.</Empty>;
  let min = Math.min(...all), max = Math.max(...all);
  if (min === max) { min -= 1; max += 1; }
  const padT = 10, padB = 10, h = height;
  const n = Math.max(...series.map((s) => s.values.length));
  const x = (i) => (i / Math.max(1, n - 1)) * CHART_W;
  const y = (v) => padT + (1 - (v - min) / (max - min)) * (h - padT - padB);
  const grid = [0, 0.5, 1].map((f) => min + (max - min) * f);
  return (
    <div className="chart">
      <div className="chart-axis">
        <span>{format(max)}</span><span>{format((max + min) / 2)}</span><span>{format(min)}</span>
      </div>
      <svg viewBox={`0 0 ${CHART_W} ${h}`} preserveAspectRatio="none" style={{ height }}>
        {grid.map((g, i) => <line key={i} x1="0" x2={CHART_W} y1={y(g)} y2={y(g)} className="grid-line" />)}
        {min < 0 && max > 0 && <line x1="0" x2={CHART_W} y1={y(0)} y2={y(0)} className="zero-line" />}
        {series.map((s) => (
          <polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2" vectorEffect="non-scaling-stroke"
            points={s.values.map((v, i) => x(i) + ',' + y(v)).join(' ')} />
        ))}
      </svg>
      <div className="chart-legend">
        {series.map((s) => (
          <span key={s.label}><i style={{ background: s.color }} />{s.label}: <b>{format(s.values[s.values.length - 1])}</b></span>
        ))}
      </div>
    </div>
  );
}

/** Gráfico de barras com valores positivos (verde) e negativos (vermelho). */
export function BarChart({ values, labels, height = 150, format = (v) => U.fmtNum(v) }) {
  if (!values.length) return <Empty>Nenhum mês fechado ainda.</Empty>;
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  const range = max - min || 1;
  const zero = (max / range) * height;
  return (
    <div className="bars" style={{ height: height + 24 }}>
      {values.map((v, i) => {
        const hgt = (Math.abs(v) / range) * height;
        return (
          <div key={i} className="bar-col" title={labels[i] + ': ' + format(v)}>
            <div className="bar-area" style={{ height }}>
              <div className={'bar ' + (v >= 0 ? 'bg-green' : 'bg-red')}
                style={{ height: Math.max(1, hgt), top: v >= 0 ? zero - hgt : zero }} />
            </div>
            <div className="bar-label">{labels[i]}</div>
          </div>
        );
      })}
    </div>
  );
}
