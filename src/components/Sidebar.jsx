import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { play } from '../ui/sound';
import {
  LayoutDashboard, Map as MapIcon, FileText, TriangleAlert, Wallet, Cable, SquareTerminal, Building2, Boxes, ShoppingCart, Swords, FlaskConical,
  CalendarDays, GraduationCap, BookOpen, ShieldAlert, Earth, Gauge, Briefcase, Rocket, Building, Warehouse,
} from 'lucide-react';

/**
 * Navegação: o mapa do data center é a tela de fundo; o resto fica em 4 grupos
 * que abrem um painel por cima dele, com abas para as telas do grupo.
 */
export const NAV_GROUPS = [
  {
    id: 'ops', label: 'Operar', icon: Gauge, views: [
      { id: 'dashboard', label: 'Visão geral', icon: LayoutDashboard },
      { id: 'dcim', label: 'DCIM', icon: Cable, title: 'DCIM / IPAM' },
      { id: 'virt', label: 'Virtualização', icon: Boxes },
      { id: 'terminal', label: 'Terminal', icon: SquareTerminal },
    ],
  },
  {
    id: 'alerts', label: 'Problemas', icon: TriangleAlert, danger: true, views: [
      { id: 'incidents', label: 'Incidentes', icon: TriangleAlert },
      { id: 'security', label: 'Segurança', icon: ShieldAlert },
    ],
  },
  {
    id: 'biz', label: 'Negócio', icon: Briefcase, views: [
      { id: 'contracts', label: 'Contratos', icon: FileText },
      { id: 'market', label: 'Mercado', icon: Swords },
      { id: 'events', label: 'Eventos', icon: CalendarDays },
      { id: 'finance', label: 'Financeiro', icon: Wallet },
    ],
  },
  {
    id: 'grow', label: 'Crescer', icon: Rocket, views: [
      { id: 'shop', label: 'Compras', icon: ShoppingCart, title: 'Compras (DCNet)' },
      { id: 'research', label: 'Tecnologia', icon: FlaskConical },
      { id: 'company', label: 'Empresa', icon: Building2 },
      { id: 'sites', label: 'Mapa-múndi', icon: Earth, title: 'Sites pelo mundo' },
    ],
  },
];
export const VIEWS = [{ id: 'floor', label: 'Data center', icon: MapIcon }, ...NAV_GROUPS.flatMap((g) => g.views)];
export const groupOf = (view) => NAV_GROUPS.find((g) => g.views.some((v) => v.id === view)) || null;

/** Última tela aberta de cada grupo: voltar ao grupo reabre onde você estava. */
export const lastView = {};

/** Contadores por tela (o que pede atenção). */
export function useBadges() {
  const { state } = useGame();
  const pendingIncidents = state.incidents.filter((i) => i.status === 'open' && !DCT.sim.incidents.KINDS[i.kind].auto).length;
  const canUp = DCT.sim.progression.next(state) && DCT.sim.progression.requirements(state).every((r) => r.ok);
  const Rs = DCT.sim.research.ensure(state);
  const secBad = DCT.sim.security.attacks(state).length + state.incidents.filter((i) => (i.kind === 'host_compromise' || i.kind === 'router_botnet') && i.status !== 'resolved').length;
  return {
    contracts: state.offers.length || null, incidents: pendingIncidents || null, company: canUp ? '↑' : null,
    virt: state.migrations.length || null, research: Rs.current ? '…' : null,
    events: DCT.sim.events.live(state).filter((e) => e.kind !== 'urgent').length || null, security: secBad || null,
  };
}

function groupBadge(g, badges) {
  let n = 0, mark = null;
  for (const v of g.views) { const b = badges[v.id]; if (typeof b === 'number') n += b; else if (b) mark = mark || b; }
  return n || mark;
}

export default function Sidebar() {
  const { state } = useGame();
  const ui = useUI();
  const badges = useBadges();
  const cur = groupOf(ui.view);

  return (
    <nav className="sidebar rail">
      <button data-tut="nav-floor" title="Data center (o mapa)" className={'rail-btn' + (ui.view === 'floor' ? ' active' : '')}
        onClick={() => { play('click'); ui.setView('floor'); }}>
        <span className="rail-ic"><MapIcon size={20} strokeWidth={1.8} /></span>
        <span className="rail-label">Data center</span>
      </button>
      <button title="Escritório da empresa" className={'rail-btn' + (ui.view === 'office' ? ' active' : '')}
        onClick={() => { play('click'); ui.setView('office'); }}>
        <span className="rail-ic"><Building size={20} strokeWidth={1.8} /></span>
        <span className="rail-label">Escritório</span>
      </button>
      <button title="Vista externa do prédio" className={'rail-btn' + (ui.view === 'exterior' ? ' active' : '')}
        onClick={() => { play('click'); ui.setView('exterior'); }}>
        <span className="rail-ic"><Warehouse size={20} strokeWidth={1.8} /></span>
        <span className="rail-label">Prédio</span>
      </button>
      <div className="rail-sep" />
      {NAV_GROUPS.map((g) => {
        const b = groupBadge(g, badges);
        return (
          <button key={g.id} data-tut={g.views.map((v) => 'nav-' + v.id).join(' ')} title={g.label + ': ' + g.views.map((v) => v.label).join(', ')}
            className={'rail-btn' + (cur === g ? ' active' : '')}
            onClick={() => { play('click'); ui.setView(cur === g ? 'floor' : lastView[g.id] || g.views[0].id); }}>
            <span className="rail-ic">
              <g.icon size={20} strokeWidth={1.8} />
              {b && <i className={'rail-badge' + (g.danger ? ' danger' : '')}>{b}</i>}
            </span>
            <span className="rail-label">{g.label}</span>
          </button>
        );
      })}
      <span className="spacer" />
      <button className="rail-btn rail-tut" onClick={() => { play('click'); DCT.bus.emit('guide'); }} title="Guia técnico: redes, energia, refrigeração e operação (G)">
        <span className="rail-ic"><BookOpen size={18} strokeWidth={1.8} /></span>
        <span className="rail-label">Guia</span>
      </button>
      {!(state.tutorial && state.tutorial.active) && (
        <button className="rail-btn rail-tut tut-restart" onClick={() => { play('click'); ui.startTutorial(); }}
          title="Refazer o passo a passo das primeiras horas · atalhos: Espaço pausa, 1/2/3 velocidade, Ctrl+S salva, Esc fecha">
          <span className="rail-ic"><GraduationCap size={18} strokeWidth={1.8} /></span>
          <span className="rail-label">Tutorial</span>
        </button>
      )}
    </nav>
  );
}
