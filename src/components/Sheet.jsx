/**
 * Painel que abre por cima do mapa com as telas de um grupo (abas no topo).
 * O data center continua visível ao fundo; fechar volta para ele.
 */
import { X } from 'lucide-react';
import { useUI } from '../ui/UIContext';
import { play } from '../ui/sound';
import { groupOf, lastView, useBadges } from './Sidebar';

export default function Sheet({ children }) {
  const ui = useUI();
  const g = groupOf(ui.view);
  const badges = useBadges();
  if (!g) return null;
  lastView[g.id] = ui.view;
  return (
    <section className="sheet" key={g.id}>
      <header className="sheet-head">
        <span className="sheet-group"><g.icon size={16} />{g.label}</span>
        <nav className="sheet-tabs">
          {g.views.map((v) => (
            <button key={v.id} data-tut={'nav-' + v.id} title={v.title || v.label} className={ui.view === v.id ? 'on' : ''}
              onClick={() => { if (ui.view !== v.id) { play('click'); ui.setView(v.id); } }}>
              <v.icon size={15} />{v.label}
              {badges[v.id] && <i className={'sheet-badge' + (g.danger ? ' danger' : '')}>{badges[v.id]}</i>}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <button className="sheet-close" title="Voltar ao data center (Esc)" onClick={() => { play('click'); ui.setView('floor'); }}><X size={18} /></button>
      </header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}
