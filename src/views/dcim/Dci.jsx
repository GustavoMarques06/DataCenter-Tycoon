/**
 * DCIM › Internet › DCI: ondas DWDM entre a sede e as filiais, rotas de fibra,
 * cortes e backhaul.
 */
import { useState } from 'react';
import DCT from '../../game';
import { useAct, useUI } from '../../ui/UIContext';
import { U } from '../../ui/helpers';
import { Panel } from '../../components/common';
import { Cable, BookOpen, Waves, Lock } from 'lucide-react';

const X = () => DCT.sim.dci;
const S = () => DCT.sim.sites;
const guide = (id) => DCT.bus.emit('guide', id);

function Row({ state, id }) {
  const act = useAct();
  const ui = useUI();
  const D = DCT.data.dci;
  const L = X().linkOf(state, id);
  const [kind, setKind] = useState(L ? L.kind : 'wave10');
  const [paths, setPaths] = useState(L ? L.paths : 2);
  const q = X().quote(state, id, kind, paths);
  const names = X().routeNames(state, id);
  const block = X().buyBlock(state, id, kind, paths);
  const h = state.time.hour;
  return (
    <div className={'dci-row' + (L ? (X().up(state, L) ? ' on' : ' down') : '')}>
      <div className="dci-ends">
        <b>Sede ↔ {S().name(state, id)}</b>
        <small className="muted">{U.fmtNum(q.km)} km de rota · ~{q.latencyMs} ms · {q.sea ? 'cabo submarino' : 'terrestre'}</small>
      </div>
      <div className="dci-paths">
        {(L ? names.slice(0, L.paths) : names.slice(0, paths)).map((n, i) => {
          const cut = L && L.cut[i] > h;
          return (
            <span key={n} className={'dci-path' + (!L ? ' off' : cut ? ' cut' : ' up')}>
              <i />{n}{L && (cut ? ' · cortada, volta em ~' + U.fmtDuration(L.cut[i] - h) : ' · ok')}
            </span>
          );
        })}
      </div>
      <div className="dci-buy">
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(D.kinds).map(([k, K]) => <option key={k} value={k} disabled={K.minLevel && state.level < K.minLevel}>{K.label}{K.minLevel && state.level < K.minLevel ? ' (nível ' + K.minLevel + ')' : ''}</option>)}
        </select>
        <select value={paths} onChange={(e) => setPaths(+e.target.value)}>
          <option value={1}>1 rota</option>
          <option value={2}>2 rotas (diversas)</option>
        </select>
        <span className="mono small">{U.fmtMoney(q.monthly)}/mês</span>
        <button className="btn primary small" disabled={!!block} title={block || ''}
          onClick={() => ui.confirm({ title: (L ? 'Alterar' : 'Ativar') + ' DCI até ' + S().name(state, id), text: D.kinds[kind].desc + ' ' + (paths > 1 ? 'Duas rotas fisicamente separadas: ' + names.join(' e ') + '.' : 'Uma rota só (' + names[0] + '): um corte de fibra derruba a interligação.') + ' Ativação ' + U.fmtMoney(q.setup) + ', ' + U.fmtMoney(q.monthly) + '/mês.', confirmLabel: L ? 'Alterar' : 'Ativar', onConfirm: () => act(X().buy(state, id, kind, paths)) })}>
          {L ? 'Alterar' : 'Ativar'}
        </button>
        {L && <button className="btn small danger" onClick={() => ui.confirm({ title: 'Cancelar DCI', text: 'O site perde a interligação e o backhaul pela sede.', confirmLabel: 'Cancelar DCI', danger: true, onConfirm: () => act(X().cancel(state, id)) })}>Cancelar</button>}
      </div>
    </div>
  );
}

export default function Dci({ state, snap }) {
  const others = S().list(state).filter((s) => s.id !== 'hq');
  const via = snap.net.viaDci;
  const cuts = X().ensure(state).stats.cuts;
  return (
    <Panel title={<span><Waves size={14} /> Interligação entre data centers (DCI)</span>} right={<button className="eg-learn" onClick={() => guide('dci')}><BookOpen size={12} />O que é?</button>}>
      {!others.length ? (
        <p className="muted dci-empty"><Lock size={13} /> Abra uma filial no Mapa de sites para interligá-la à sede por fibra (onda DWDM).</p>
      ) : (
        <>
          {via && <div className="dci-via"><Cable size={14} /> A internet local está fora: este site está saindo pela interligação até <b>{S().name(state, via.via)}</b> ({DCT.sim.dcim.fmtMbps(snap.net.linkMbps)}).</div>}
          {others.map((s) => <Row key={s.id} state={state} id={s.id} />)}
          <p className="eg-foot muted">Com DCI, um site cuja internet cair sai pela outra ponta (backhaul), usando a banda que sobra lá. Filial pode até operar sem link próprio. {cuts ? cuts + ' corte(s) de fibra até agora.' : ''}</p>
        </>
      )}
    </Panel>
  );
}
