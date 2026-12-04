import DCT from '../game';
import { useGame } from '../ui/useGame';
import { U } from '../ui/helpers';
import { Panel, Empty } from '../components/common';
import IncidentCard from '../components/IncidentCard';

export default function Incidents() {
  const { state } = useGame();
  const open = state.incidents.filter((i) => i.status !== 'resolved');
  const resolved = state.incidents.filter((i) => i.status === 'resolved');
  const K = DCT.sim.incidents.KINDS;

  return (
    <div className="view-scroll">
      <h1 className="view-title">Incidentes</h1>
      <p className="muted">Falhas aumentam com a temperatura e a idade dos equipamentos. Escolha a ação corretiva conforme o custo e o tempo de restauração; serviços parados contam contra o SLA a cada hora.</p>
      <Panel title={'Abertos (' + open.length + ')'}>
        {open.length ? (
          <div className="incident-list">{open.map((i) => <IncidentCard key={i.id} state={state} inc={i} />)}</div>
        ) : <Empty>Nenhum incidente aberto.</Empty>}
      </Panel>
      <Panel title="Histórico recente">
        {resolved.length ? (
          <table className="table">
            <thead><tr><th>Incidente</th><th>Aberto</th><th>Duração</th><th>Desfecho</th><th>Custo</th></tr></thead>
            <tbody>
              {resolved.map((i) => (
                <tr key={i.id}>
                  <td>{DCT.sim.incidents.title(state, i)}</td>
                  <td>{U.fmtDate(i.openedAt)}</td>
                  <td>{U.fmtDuration(i.resolvedAt - i.openedAt)}</td>
                  <td>{i.outcome === 'array' ? <span className="c-red">Perdido junto com o array</span> : i.kind === 'array_failure' ? <span className="c-red">Array recriado (dados perdidos)</span> : K[i.kind].auto ? 'Normalizado' : i.kind === 'disk_failure' ? 'Disco trocado + rebuild' : 'Reparado'}</td>
                  <td>{i.cost ? U.fmtMoney(i.cost) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>Nenhum incidente resolvido ainda.</Empty>}
      </Panel>
    </div>
  );
}
