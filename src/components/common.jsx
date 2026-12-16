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

/** Ajuda discreta: um "?" que mostra a explicação ao passar o mouse, em vez de um parágrafo na tela. */
export function Hint({ children }) {
  return <span className="hint-i" title={children} aria-label={children}>?</span>;
}
