import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { play } from '../ui/sound';
import { LayoutDashboard, LayoutGrid, ShoppingCart, FileText, TriangleAlert, Wallet, Cable, SquareTerminal, Building2, Boxes, Globe, Swords, FlaskConical, CalendarDays, GraduationCap, ShieldAlert, Earth } from 'lucide-react';

export const VIEWS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'floor', label: 'Construção', icon: LayoutGrid },
  { id: 'shop', label: 'Compras (DCNet)', icon: Globe },
  { id: 'dcim', label: 'DCIM / IPAM', icon: Cable },
  { id: 'virt', label: 'Virtualização', icon: Boxes },
  { id: 'terminal', label: 'Terminal', icon: SquareTerminal },
  { id: 'contracts', label: 'Contratos', icon: FileText },
  { id: 'market', label: 'Mercado', icon: Swords },
  { id: 'events', label: 'Eventos', icon: CalendarDays },
  { id: 'incidents', label: 'Incidentes', icon: TriangleAlert },
  { id: 'security', label: 'Segurança', icon: ShieldAlert },
  { id: 'finance', label: 'Financeiro', icon: Wallet },
  { id: 'research', label: 'Tecnologia', icon: FlaskConical },
  { id: 'company', label: 'Empresa', icon: Building2 },
  { id: 'sites', label: 'Mapa de sites', icon: Earth },
];

export default function Sidebar() {
  const { state } = useGame();
  const ui = useUI();
  const pendingIncidents = state.incidents.filter((i) => i.status === 'open' && !DCT.sim.incidents.KINDS[i.kind].auto).length;
  const canUp = DCT.sim.progression.next(state) && DCT.sim.progression.requirements(state).every((r) => r.ok);
  const Rs = DCT.sim.research.ensure(state);
  const researchBadge = Rs.current ? '…' : null;
  const secBad = DCT.sim.security.attacks(state).length + state.incidents.filter((i) => (i.kind === 'host_compromise' || i.kind === 'router_botnet') && i.status !== 'resolved').length;
  const badges = { contracts: state.offers.length || null, incidents: pendingIncidents || null, company: canUp ? '↑' : null, virt: state.migrations.length || null, research: researchBadge, events: DCT.sim.events.live(state).filter((e) => e.kind !== 'urgent').length || null, security: secBad || null };

  return (
    <nav className="sidebar">
      {VIEWS.map((v) => (
        <button key={v.id} data-tut={'nav-' + v.id} className={'nav-btn' + (ui.view === v.id ? ' active' : '')} onClick={() => { play('click'); ui.setView(v.id); }}>
          <v.icon size={17} className="nav-ico" />
          {v.label}
          {badges[v.id] && <span className={'nav-badge' + (v.id === 'incidents' || v.id === 'security' ? ' danger' : '')}>{badges[v.id]}</span>}
        </button>
      ))}
      <div className="sidebar-foot">
        {!(state.tutorial && state.tutorial.active) && (
          <button className="tut-restart" onClick={() => { play('click'); ui.startTutorial(); }} title="Refazer o passo a passo das primeiras horas"><GraduationCap size={14} /> Tutorial</button>
        )}
        <div><kbd>Espaço</kbd> pausar</div>
        <div><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> velocidade</div>
        <div><kbd>Ctrl</kbd><kbd>S</kbd> salvar</div>
        <div><kbd>Esc</kbd> cancelar construção</div>
      </div>
    </nav>
  );
}
