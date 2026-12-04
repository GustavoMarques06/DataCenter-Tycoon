/**
 * Alimentação A/B por rack: as PDUs ficam nas laterais (A à esquerda, B à
 * direita) e cada fonte aparece como um plugue do lado em que está ligada.
 * Clicar no plugue passa a fonte para a outra PDU.
 */
import DCT from '../../game';
import { useUI, useAct } from '../../ui/UIContext';
import { U, EQ } from '../../ui/helpers';
import { Empty } from '../../components/common';
import { CategoryIcon } from '../../ui/icons';
import { Zap, ShieldCheck, AlertTriangle, Plug } from 'lucide-react';

const S = () => DCT.sim.dcim;

function Strip({ feed, load }) {
  const tripped = load.tripped.includes(feed);
  const kw = load[feed];
  const pct = load.cap ? Math.min(100, (kw / load.cap) * 100) : 0;
  const tone = tripped ? 'red' : pct >= 90 ? 'red' : pct >= 75 ? 'amber' : '';
  const used = feed === 'A' ? load.outletsA : load.outletsB;
  return (
    <div className={'pf-strip f' + feed + (tripped ? ' tripped' : '')} title={'PDU-' + feed + ': ' + U.fmtNum(kw, 2) + ' de ' + load.cap + ' kW · tomadas ' + used + '/' + load.outlets}>
      <b>PDU-{feed}</b>
      <div className="pf-meter"><i className={tone} style={{ height: pct + '%' }} /></div>
      <span className="mono">{tripped ? 'OFF' : U.fmtNum(kw, 1)}</span>
      <small>kW</small>
      <div className="pf-outlets">{Array.from({ length: Math.min(load.outlets, 24) }, (_, i) => <i key={i} className={i < used * Math.min(1, 24 / load.outlets) ? 'on' : ''} />)}</div>
    </div>
  );
}

function RackCard({ state, rack }) {
  const ui = useUI();
  const act = useAct();
  const load = S().pduLoad(state, rack);
  const devs = DCT.sim.infra.devicesInRack(state, rack.id).sort((a, b) => b.u - a.u);
  const flip = (d, i, cur) => act(S().setFeed(state, d.id, i, cur === 'A' ? 'B' : 'A'), { sound: 'click' });
  const single = devs.filter((d) => S().feedsOf(d).length === 1).length;
  const same = devs.filter((d) => { const f = S().feedsOf(d); return f.length > 1 && new Set(f).size === 1; }).length;
  const total = load.A + load.B;
  return (
    <div className="pf-rack">
      <header>
        <Zap size={14} /> <b>{rack.name}</b> <span className="muted">{EQ[rack.model].name}</span>
        <div className="spacer" />
        <span className="mono small">{U.fmtNum(total, 2)} kW</span>
        {same ? <span className="pf-flag bad"><AlertTriangle size={12} /> {same} sem A+B</span> : devs.length ? <span className="pf-flag ok"><ShieldCheck size={12} /> A+B ok</span> : null}
        {single > 0 && <span className="pf-flag warn" title="Equipamentos com uma única fonte">{single} fonte única</span>}
      </header>
      <div className="pf-body">
        <Strip feed="A" load={load} />
        <div className="pf-rows">
          {devs.map((d) => {
            const feeds = S().feedsOf(d);
            const failed = S().failedPsus(state, d);
            const plug = (f, i) => (
              <button key={i} className={'pf-plug f' + f + (failed.has(i) ? ' bad' : '') + (load.tripped.includes(f) ? ' dead' : '')} onClick={() => flip(d, i, f)}
                title={'PSU' + (i + 1) + ' na PDU-' + f + (failed.has(i) ? ' (fonte com defeito)' : '') + ' — clique para passar para a PDU-' + (f === 'A' ? 'B' : 'A')}>
                <Plug size={11} />PSU{i + 1}
              </button>
            );
            const redundant = feeds.length > 1 && new Set(feeds).size > 1;
            return (
              <div key={d.id} className={'pf-row' + (ui.selection === d.id ? ' sel' : '') + (!S().powerFeedOk(state, d) ? ' off' : '')}>
                <div className="pf-side a">{feeds.map((f, i) => f === 'A' && plug(f, i))}</div>
                <button className={'pf-dev' + (redundant ? '' : feeds.length === 1 ? ' single' : ' same')} onClick={() => ui.select(d.id)}>
                  <span className="mono muted">U{d.u}</span><CategoryIcon category={EQ[d.model].category} size={12} /><b>{d.name}</b>
                </button>
                <div className="pf-side b">{feeds.map((f, i) => f === 'B' && plug(f, i))}</div>
              </div>
            );
          })}
          {!devs.length && <div className="muted small pf-empty">Rack vazio.</div>}
        </div>
        <Strip feed="B" load={load} />
      </div>
    </div>
  );
}

export default function PowerFeeds({ state }) {
  const racks = DCT.sim.infra.racks(state);
  if (!racks.length) return <Empty>Nenhum rack instalado.</Empty>;
  return (
    <>
      <p className="muted small pf-help">Cada rack tem duas PDUs com alimentações independentes. Servidores com duas fontes devem ter uma em cada PDU: se um disjuntor desarmar, a outra mantém o equipamento ligado. <b>Clique num plugue</b> para trocá-lo de PDU.</p>
      <div className="pf-grid">{racks.map((r) => <RackCard key={r.id} state={state} rack={r} />)}</div>
    </>
  );
}
