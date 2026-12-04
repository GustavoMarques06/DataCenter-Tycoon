/**
 * Gráficos interativos em SVG (crosshair + tooltip), sparkline e medidor.
 * Cores de série seguem a paleta categórica validada (modo escuro);
 * textos usam sempre as cores de texto, nunca a cor da série.
 */
import { useEffect, useRef, useState } from 'react';
import { U } from '../ui/helpers';

export const SERIES = ['#338ced', '#e76624', '#00a888'];
/** Dinheiro abreviado para eixos: R$ 1,2 mi / R$ 350 mil. */
export const moneyShort = (v, step = Math.abs(v)) => {
  const a = Math.abs(v), sg = v < 0 ? '−' : '';
  if (a >= 1e6 && step >= 1e4) return sg + 'R$ ' + U.fmtNum(a / 1e6, step >= 1e6 ? 0 : step >= 1e5 ? 1 : 2) + ' mi';
  if (a >= 1e3 && step >= 100) return sg + 'R$ ' + U.fmtNum(a / 1e3, step >= 1e3 ? 0 : 1) + ' mil';
  return sg + 'R$ ' + U.fmtNum(a);
};
export const STATUS = { good: '#22c55e', warning: '#f59e0b', critical: '#ef4444' };

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTicks(min, max, n = 4) {
  const span = max - min || 1;
  const raw = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step * 0.001; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * Série temporal com eixo único.
 * series: [{ label, color, values }]; xLabel(i) → texto do ponto; thresholds: [{ value, label }]
 */
export function TimeChart({ series, height = 170, format = (v) => U.fmtNum(v), axisFormat, xLabel = (i) => String(i), xTick, thresholds = [], minZero = false, empty = 'Dados insuficientes — avance o tempo.' }) {
  const [ref, W] = useWidth();
  const [hi, setHi] = useState(null);
  const n = Math.max(0, ...series.map((s) => s.values.length));
  if (n < 2) return <div ref={ref} className="tc-empty">{empty}</div>;
  const all = series.flatMap((s) => s.values).concat(thresholds.map((t) => t.value));
  let min = Math.min(...all), max = Math.max(...all);
  if (minZero) min = Math.min(0, min);
  if (min === max) { min -= 1; max += 1; }
  const ticks = niceTicks(min, max);
  min = ticks[0]; max = ticks[ticks.length - 1];
  const multi = series.length > 1;
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const yl = (t) => (axisFormat || format)(t, step);
  const padL = Math.max(...ticks.map((t) => String(yl(t)).length)) * 6.6 + 14, padR = multi ? 92 : 14, padT = 10, padB = 22;
  const iw = Math.max(10, W - padL - padR), ih = height - padT - padB;
  const x = (i) => padL + (i / (n - 1)) * iw;
  const y = (v) => padT + (1 - (v - min) / (max - min)) * ih;
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / iw) * (n - 1));
    setHi(i < 0 || i > n - 1 ? null : i);
  };
  // Rótulos diretos no fim das linhas, afastados para não colidirem
  const ends = series.map((s, k) => ({ k, y: y(s.values[s.values.length - 1]) })).sort((a, b) => a.y - b.y);
  for (let j = 1; j < ends.length; j++) if (ends[j].y - ends[j - 1].y < 14) ends[j].y = ends[j - 1].y + 14;
  const endY = {}; ends.forEach((e) => { endY[e.k] = e.y; });
  const xt = [0, Math.floor((n - 1) / 2), n - 1];

  return (
    <div className="tc" ref={ref}>
      {multi && (
        <div className="tc-legend">
          {series.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}</span>)}
        </div>
      )}
      {W > 0 && (
        <svg width={W} height={height} onMouseMove={onMove} onMouseLeave={() => setHi(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + iw} y1={y(t)} y2={y(t)} className="tc-grid" />
              <text x={padL - 8} y={y(t)} className="tc-ylab" dominantBaseline="middle" textAnchor="end">{yl(t)}</text>
            </g>
          ))}
          {xt.map((i) => <text key={i} x={x(i)} y={height - 5} className="tc-xlab" textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{(xTick || xLabel)(i)}</text>)}
          {thresholds.map((t) => (
            <g key={t.label}>
              <line x1={padL} x2={padL + iw} y1={y(t.value)} y2={y(t.value)} className="tc-thr" />
              <text x={padL + iw - 4} y={y(t.value) - 5 < padT + 8 ? y(t.value) + 13 : y(t.value) - 5} className="tc-thr-lab" textAnchor="end">{t.label}</text>
            </g>
          ))}
          {!multi && series[0] && (
            <path d={'M' + x(0) + ',' + y(min) + series[0].values.map((v, i) => 'L' + x(i) + ',' + y(v)).join('') + 'L' + x(series[0].values.length - 1) + ',' + y(min) + 'Z'} fill={series[0].color} opacity=".1" />
          )}
          {series.map((s) => (
            <polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
              points={s.values.map((v, i) => x(i) + ',' + y(v)).join(' ')} />
          ))}
          {multi && series.map((s, k) => (
            <text key={s.label} x={padL + iw + 8} y={endY[k]} className="tc-end" dominantBaseline="middle">{s.label.split(' (')[0]}</text>
          ))}
          {hi != null && (
            <g>
              <line x1={x(hi)} x2={x(hi)} y1={padT} y2={padT + ih} className="tc-cross" />
              {series.map((s) => s.values[hi] != null && (
                <circle key={s.label} cx={x(hi)} cy={y(s.values[hi])} r="4.5" fill={s.color} stroke="var(--panel)" strokeWidth="2" />
              ))}
            </g>
          )}
          <rect x={padL} y={padT} width={iw} height={ih} fill="transparent" />
        </svg>
      )}
      {hi != null && W > 0 && (
        <div className="tc-tip" style={{ left: Math.min(x(hi) + 12, W - 170), top: 18 }}>
          <div className="tc-tip-x">{xLabel(hi)}</div>
          {series.map((s) => (
            <div key={s.label} className="tc-tip-row"><i style={{ background: s.color }} /><span>{s.label}</span><b>{s.values[hi] != null ? format(s.values[hi]) : '—'}</b></div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sparkline: linha mínima; onHover(i|null) deixa o cartão mostrar o valor sob o cursor. */
export function Sparkline({ values, color = SERIES[0], height = 36, onHover }) {
  const [ref, W] = useWidth();
  const [hi, setHi] = useState(null);
  const n = values.length;
  if (n < 2) return <div ref={ref} style={{ height }} className="spark-empty" />;
  let min = Math.min(...values), max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const x = (i) => 2 + (i / (n - 1)) * (W - 8);
  const y = (v) => 3 + (1 - (v - min) / (max - min)) * (height - 6);
  const set = (i) => { setHi(i); if (onHover) onHover(i); };
  return (
    <div ref={ref} className="spark">
      {W > 0 && (
        <svg width={W} height={height}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); set(U.clamp(Math.round(((e.clientX - r.left - 2) / (W - 8)) * (n - 1)), 0, n - 1)); }}
          onMouseLeave={() => set(null)}>
          <path d={'M' + x(0) + ',' + height + values.map((v, i) => 'L' + x(i) + ',' + y(v)).join('') + 'L' + x(n - 1) + ',' + height + 'Z'} fill={color} opacity=".12" />
          <polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={values.map((v, i) => x(i) + ',' + y(v)).join(' ')} />
          {hi != null
            ? <><line x1={x(hi)} x2={x(hi)} y1="0" y2={height} className="tc-cross" /><circle cx={x(hi)} cy={y(values[hi])} r="4" fill={color} stroke="var(--panel)" strokeWidth="2" /></>
            : <circle cx={x(n - 1)} cy={y(values[n - 1])} r="3.5" fill={color} stroke="var(--panel)" strokeWidth="2" />}
        </svg>
      )}
    </div>
  );
}

/** Medidor semicircular: value/max, com zonas de status em warn/crit (frações). */
export function Gauge({ value, max, warn = 0.75, crit = 0.9, size = 150, center, sub }) {
  const frac = max > 0 ? U.clamp(value / max, 0, 1) : 0;
  const tone = frac >= crit ? 'critical' : frac >= warn ? 'warning' : 'good';
  const r = size / 2 - 10, cx = size / 2, cy = size / 2 + 4;
  const pt = (f) => { const a = Math.PI * (1 - f); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
  const arc = (f0, f1) => { const [x0, y0] = pt(f0), [x1, y1] = pt(f1); return `M${x0},${y0} A${r},${r} 0 ${f1 - f0 > 0.5 ? 1 : 0} 1 ${x1},${y1}`; };
  return (
    <div className="gauge" style={{ width: size }}>
      <svg width={size} height={size / 2 + 14}>
        <path d={arc(0, 1)} className="gauge-track" />
        <path d={arc(warn, crit)} className="gauge-zone warn" />
        <path d={arc(crit, 1)} className="gauge-zone crit" />
        {frac > 0.002 && <path d={arc(0, Math.max(0.004, frac))} stroke={STATUS[tone]} className="gauge-val" />}
      </svg>
      <div className="gauge-center">
        <div className="gauge-num">{center}</div>
        {sub && <div className="gauge-sub">{sub}</div>}
      </div>
    </div>
  );
}
