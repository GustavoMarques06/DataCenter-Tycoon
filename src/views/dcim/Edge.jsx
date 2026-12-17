/**
 * DCIM › Internet: ASN, sessões BGP, PTT (IX), latência e tráfego (percentil 95).
 */
import { useState } from 'react';
import DCT from '../../game';
import { useAct, useUI } from '../../ui/UIContext';
import { U } from '../../ui/helpers';
import { Panel, Badge } from '../../components/common';
import { TimeChart } from '../../components/charts';
import Dci from './Dci';
import { Fingerprint, Globe, Route, Timer, ArrowRightLeft, BookOpen, Network } from 'lucide-react';

const B = () => DCT.sim.bgp;
const fmt = (m) => DCT.sim.dcim.fmtMbps(Math.round(m));
const guide = (id) => DCT.bus.emit('guide', id);
const Learn = ({ id, children }) => <button className="eg-learn" onClick={() => guide(id)}><BookOpen size={12} />{children || 'O que é?'}</button>;

function Sessions({ state, snap }) {
  const net = snap.net, asn = B().asn(state), ix = B().ix(state);
  const P = DCT.data.dcim.providers;
  const rows = [];
  if (state.isp.plan !== 'none') {
    const pUp = state.isp.up && !(state.security && state.security.suspended);
    rows.push({ peer: P.primary, kind: asn ? 'eBGP · trânsito' : 'rota estática', up: pUp && net.internetUp, pfx: asn ? '~1.040.000 (tabela completa)' : 'rota padrão 0.0.0.0/0', note: !asn ? 'sem ASN: só rota padrão' : net.activeActive ? 'ativa (dividindo carga)' : net.activeCircuit === 'primary' ? 'ativa' : 'down' });
    if (state.isp.redundant) {
      const rUp = net.activeCircuit === 'redundant' || net.activeActive;
      rows.push({ peer: P.redundant, kind: asn ? 'eBGP · trânsito' : 'rota estática (reserva)', up: rUp, pfx: asn ? '~1.040.000 (tabela completa)' : 'rota padrão', note: !state.isp.redundantTerm ? 'sem terminação' : asn ? (net.activeActive ? 'ativa (dividindo carga)' : rUp ? 'ativa' : 'down') : rUp ? 'em failover' : 'em espera' });
    }
  }
  if (ix) {
    const cx = DCT.data.peering.ix[DCT.sim.sites.cityOf(state)];
    for (const rs of ['RS1', 'RS2']) rows.push({ peer: ix.name + ' ' + rs, kind: 'eBGP · route server', up: snap.edge.ixUp, pfx: U.fmtNum(cx.members * 95) + ' prefixos', note: snap.edge.ixUp ? 'trocando tráfego' : 'roteador fora' });
  }
  if (!rows.length) return <p className="muted">Nenhuma sessão: contrate um link de internet em Loja › Serviços.</p>;
  return (
    <table className="eg-table">
      <thead><tr><th>Vizinho</th><th>Tipo</th><th>Estado</th><th>Prefixos recebidos</th><th /></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.peer}>
            <td><b>{r.peer}</b></td><td className="muted">{r.kind}</td>
            <td>{r.up ? <Badge tone="green">Established</Badge> : <Badge tone="red">Idle</Badge>}</td>
            <td className="mono">{r.pfx}</td><td className="muted">{r.note}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Edge({ state, snap }) {
  const act = useAct();
  const ui = useUI();
  const [port, setPort] = useState(1000);
  const asn = B().asn(state), ix = B().ix(state), cx = B().cityIx(state), e = snap.edge;
  const D = DCT.data.peering;
  const asnBlock = B().asnBlock(state);
  const ixBlock = B().ixBlock(state, port);
  const T = (state.isp.traffic || []).slice(-24 * 7);
  const p95 = B().p95(state);
  const confirm = (title, text, label, fn) => ui.confirm({ title, text, confirmLabel: label, onConfirm: () => act(fn()) });

  return (
    <div className="eg">
      <div className="eg-cards">
        <div className={'eg-card' + (asn ? ' on' : '')}>
          <header><Fingerprint size={16} /> Sistema autônomo <Learn id="asn" /></header>
          {asn ? (
            <>
              <b className="eg-big mono">AS{asn.asn}</b>
              <div className="eg-pfx mono">{asn.prefix4}<br />{asn.prefix6}</div>
              <small className="muted">Registrado no NIC.br · {U.fmtMoney(D.asn.monthly)}/mês</small>
            </>
          ) : (
            <>
              <p className="muted">Sem ASN, você usa os IPs da operadora e só tem rota padrão: o segundo link fica de reserva.</p>
              <button className="btn primary small" disabled={!!asnBlock} title={asnBlock || ''}
                onClick={() => confirm('Registrar ASN', 'Registrar um sistema autônomo no NIC.br com bloco IPv4 /22 e IPv6 /32 próprios por ' + U.fmtMoney(D.asn.setup) + ' + ' + U.fmtMoney(D.asn.monthly) + '/mês. Libera BGP com as operadoras e a entrada no PTT.', 'Registrar', () => B().registerAsn(state))}>
                Registrar ASN · {U.fmtMoney(D.asn.setup)}
              </button>
              {asnBlock && <small className="muted">{asnBlock}</small>}
            </>
          )}
        </div>

        <div className={'eg-card' + (e.multihomed ? ' on' : '')}>
          <header><ArrowRightLeft size={16} /> Multihoming <Learn id="multihoming" /></header>
          <b className="eg-big">{e.multihomed ? (snap.net.activeActive ? 'Ativo-ativo' : 'BGP') : state.isp.redundant ? 'Reserva' : 'Uma operadora'}</b>
          <p className="muted">{e.multihomed
            ? (snap.net.activeActive ? 'Os dois circuitos anunciam o seu prefixo e somam ' + fmt(snap.net.linkMbps) + '. Se um cair, o BGP converge em segundos.' : (!state.isp.redundantTerm ? 'BGP configurado, mas o 2º circuito não está ligado a um roteador (aba Circuitos).' : 'BGP configurado; um dos circuitos está fora agora.'))
            : state.isp.redundant ? 'O segundo link só entra quando o primeiro cai (' + D.failover.static + '). Com ASN os dois trabalham juntos.' : 'Contrate o link redundante em Loja › Serviços para ter uma segunda operadora.'}</p>
        </div>

        <div className={'eg-card' + (ix ? ' on' : '')}>
          <header><Network size={16} /> Ponto de troca (PTT) <Learn id="peering" /></header>
          {!cx ? <p className="muted">Não há IX nesta cidade.</p> : ix ? (
            <>
              <b className="eg-big">{ix.name}</b>
              <p className="muted">Porta de {D.ports[ix.port].label} · {U.fmtNum(cx.members)} redes · {U.fmtMoney(D.ports[ix.port].monthly)}/mês</p>
              <div className="eg-row">
                {Object.keys(D.ports).map(Number).filter((p) => p !== ix.port).map((p) => {
                  const b = B().ixBlock(state, p);
                  return <button key={p} className="btn small" disabled={!!b} title={b || ''} onClick={() => act(B().joinIx(state, p))}>Porta {D.ports[p].label}</button>;
                })}
                <button className="btn small danger" onClick={() => confirm('Sair do ' + ix.name, 'Todo o tráfego volta para o trânsito.', 'Sair', () => B().leaveIx(state))}>Sair</button>
              </div>
            </>
          ) : (
            <>
              <b className="eg-big">{cx.name}</b>
              <p className="muted">{U.fmtNum(cx.members)} redes (provedores, CDNs, nuvens) ao alcance de uma sessão BGP com os route servers.</p>
              <div className="eg-row">
                <select value={port} onChange={(ev) => setPort(Number(ev.target.value))}>
                  {Object.entries(D.ports).map(([p, v]) => <option key={p} value={p}>{v.label} · {U.fmtMoney(v.setup)} + {U.fmtMoney(v.monthly)}/mês</option>)}
                </select>
                <button className="btn primary small" disabled={!!ixBlock} title={ixBlock || ''} onClick={() => act(B().joinIx(state, port))}>Conectar</button>
              </div>
              {ixBlock && <small className="muted">{ixBlock}</small>}
            </>
          )}
        </div>

        <div className="eg-card">
          <header><Timer size={16} /> Latência até o Brasil <Learn id="latencia" /></header>
          <b className="eg-big">{U.fmtNum(e.latency.ms, 1)} ms</b>
          <p className="muted">Pelo trânsito ~{e.latency.transit} ms{cx ? ' · pelo IX ~' + e.latency.ix + ' ms' : ''}. Lojas, bancos e inferência de IA preferem quem responde mais rápido.</p>
        </div>
      </div>

      <div className="eg-grid">
        <Panel title="Tráfego da borda (7 dias)" right={<span className="muted">p95 do trânsito: <b className="mono">{fmt(p95)}</b> · link {fmt(snap.net.linkMbps)} <Learn id="p95">p95?</Learn></span>}>
          <TimeChart height={190} format={(v) => fmt(v)} minZero
            series={[{ label: 'Trânsito', color: '#338ced', values: T.map((x) => x.t) }, { label: 'IX (peering)', color: '#00a888', values: T.map((x) => x.x || 0) }]}
            thresholds={snap.net.linkMbps ? [{ value: snap.net.linkMbps, label: 'capacidade' }] : []}
            xLabel={(i) => T[i] ? U.fmtDate(T[i].h) : ''} />
          <div className="eg-split">
            <div><span className="muted">Agora pelo trânsito</span><b className="mono">{fmt(e.transitMbps)}</b></div>
            <div><span className="muted">Agora pelo IX</span><b className="mono c-green">{fmt(e.ixMbps)}</b></div>
            <div><span className="muted">Economia de trânsito</span><b className="mono">{e.demandMbps ? Math.round((e.ixMbps / e.demandMbps) * 100) : 0}%</b></div>
          </div>
        </Panel>
        <Panel title={<span><Route size={14} /> Sessões BGP</span>} right={<Learn id="bgp" />}>
          <Sessions state={state} snap={snap} />
          <p className="eg-foot muted"><Globe size={12} /> Se a operadora cair, quem está no IX continua alcançando as redes do PTT: parte dos clientes fica no ar.</p>
        </Panel>
      </div>
      <Dci state={state} snap={snap} />
    </div>
  );
}
