/**
 * Log de eventos: uma linha com a última notícia importante; clicando, abre o
 * histórico completo (com filtro) por cima da tela, sem roubar espaço do jogo.
 */
import { useEffect, useState } from 'react';
import { ChevronUp, ChevronDown, ScrollText, ArrowRight } from 'lucide-react';
import { useUI } from '../ui/UIContext';
import { useGame } from '../ui/useGame';
import { U } from '../ui/helpers';

const FILTERS = [
  { id: 'all', label: 'Tudo', test: () => true },
  { id: 'important', label: 'Importantes', test: (e) => e.level === 'warn' || e.level === 'error' || e.level === 'success' },
  { id: 'problems', label: 'Problemas', test: (e) => e.level === 'warn' || e.level === 'error' },
];

/** Para onde cada notícia leva (a primeira regra que bater). */
const ROUTES = [
  [/DDoS|ataque|invadido|minerador|botnet|vulnerab|boletim/i, 'security', 'Segurança'],
  [/^INCIDENTE|incidente|reparo|consert|falha|queimou|travou/i, 'incidents', 'Problemas'],
  [/BLACKOUT|gerador|nobreak|energia|concession/i, 'dashboard', 'Painel'],
  [/SLA|contrato|cliente|proposta|renov|fechou com|não esperou/i, 'contracts', 'Contratos'],
  [/aumento|demiss|férias|curso|contrat(ou|ado)|Conquista|Objetivo|Tier IV|IPO|ação|comprada|Inaugura/i, 'company', 'Empresa'],
  [/pico|Black Friday|Natal|Copa|Eleiç/i, 'events', 'Eventos'],
  [/pesquisa|tecnologia/i, 'research', 'Tecnologia'],
  [/obra|site|cidade/i, 'sites', 'Sites'],
  [/pagamento|multa|empréstimo|saldo|FALÊNCIA/i, 'finance', 'Finanças'],
];
const routeOf = (msg) => ROUTES.find(([re]) => re.test(msg));

export default function EventLog() {
  const ui = useUI();
  const { state } = useGame();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('important');

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Na linha fechada: o último problema das últimas 6 h ou, se não houver, o último evento.
  const now = state.time.hour;
  const latest = state.log.find((e) => (e.level === 'error' || e.level === 'warn') && now - e.h <= 6) || state.log[0];
  const f = FILTERS.find((x) => x.id === filter);
  const list = state.log.filter(f.test).slice(0, 120);

  return (
    <footer className={'eventlog' + (open ? ' open' : '')}>
      {open && (
        <div className="eventlog-drawer">
          <div className="eventlog-head">
            <b>Histórico</b>
            <div className="seg">
              {FILTERS.map((x) => <button key={x.id} className={filter === x.id ? 'on' : ''} onClick={() => setFilter(x.id)}>{x.label}</button>)}
            </div>
            <span className="spacer" />
            <button className="icon-btn" onClick={() => setOpen(false)} title="Fechar (Esc)"><ChevronDown size={16} /></button>
          </div>
          <ul>
            {list.map((e, i) => (
              <li key={i + ':' + e.h} className={'lvl-' + e.level}>
                <time>{U.fmtDate(e.h)}</time>
                <span>{e.msg}</span>
                {(() => { const r = routeOf(e.msg); return r ? <button className="el-go" onClick={() => { ui.setView(r[1]); setOpen(false); }} title={'Abrir ' + r[2]}>{r[2]}<ArrowRight size={12} /></button> : null; })()}
              </li>
            ))}
            {!list.length && <li className="muted">Nada por aqui.</li>}
          </ul>
        </div>
      )}
      <button className="eventlog-bar" onClick={() => setOpen(!open)} title={open ? 'Fechar o histórico' : 'Abrir o histórico de eventos'}>
        <ScrollText size={14} className="eventlog-ic" />
        {latest ? (
          <span className={'eventlog-last lvl-' + latest.level}>
            <time>{U.fmtDate(latest.h)}</time>
            <span>{latest.msg}</span>
          </span>
        ) : <span className="muted">Sem eventos.</span>}
        <span className="eventlog-toggle">Histórico {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</span>
      </button>
    </footer>
  );
}
