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
import { Fingerprint, Globe, Route, Timer, ArrowRightLeft, BookOpen, Network, ShieldCheck, ShieldAlert, Waypoints, SquareTerminal } from 'lucide-react';

const B = () => DCT.sim.bgp;
const fmt = (m) => DCT.sim.dcim.fmtMbps(Math.round(m));
const guide = (id) => DCT.bus.emit('guide', id);
const Learn = ({ id, children }) => <button className="eg-learn" onClick={() => guide(id)}><BookOpen size={12} />{children || 'O que é?'}</button>;

function Sessions({ state, snap }) {
  const net = snap.net, asn = B().asn(state), ix = B().ix(state);
  const N = DCT.sim.network;
  const P = { primary: N.providerName(state, 'primary') + ' · AS' + N.carrier(state, 'primary').asn, redundant: N.providerName(state, 'redundant') + ' · AS' + N.carrier(state, 'redundant').asn };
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

/** Mapa de AS-path: você → operadoras / PTT → redes de destino. */
function RouteMap({ state, snap, sel, onSel }) {
  const paths = B().paths(state, snap);
  const asn = B().asn(state), ix = B().ix(state), N = DCT.sim.network, has = state.isp.plan !== 'none';
  const W = 900, H = 40 + paths.length * 44;
  const meY = H / 2, midX = 360, dX = 640;
  const mids = [];
  if (has) mids.push({ id: 'p', label: N.providerName(state, 'primary'), sub: 'AS' + N.carrier(state, 'primary').asn + ' · trânsito', color: N.carrier(state, 'primary').color, up: snap.net.internetUp && snap.net.activeCircuit === 'primary' || snap.net.activeActive });
  if (has && state.isp.redundant) mids.push({ id: 'r', label: N.providerName(state, 'redundant'), sub: 'AS' + N.carrier(state, 'redundant').asn + ' · trânsito', color: N.carrier(state, 'redundant').color, up: snap.net.activeCircuit === 'redundant' || snap.net.activeActive });
  if (ix) mids.push({ id: 'ix', label: ix.name, sub: 'route servers', color: '#00a888', up: snap.edge.ixUp });
  const midY = (i) => (mids.length === 1 ? meY : 50 + i * ((H - 100) / Math.max(1, mids.length - 1)));
  const midOf = (p) => (p.via === 'ix' ? mids.findIndex((m) => m.id === 'ix') : mids.findIndex((m) => m.id === (snap.net.activeCircuit === 'redundant' ? 'r' : 'p')));
  const curve = (x1, y1, x2, y2) => 'M' + x1 + ' ' + y1 + ' C' + (x1 + x2) / 2 + ' ' + y1 + ' ' + (x1 + x2) / 2 + ' ' + y2 + ' ' + x2 + ' ' + y2;
  return (
    <svg viewBox={'0 0 ' + W + ' ' + H} className="rm-svg">
      {mids.map((m, i) => <path key={m.id} d={curve(150, meY, midX - 70, midY(i))} className={'rm-l' + (m.up ? ' up' : '')} style={{ stroke: m.color }} />)}
      {paths.map((p, k) => {
        const mi = midOf(p), y = 30 + k * 44;
        if (mi < 0) return null;
        return <path key={p.d.id} d={curve(midX + 70, midY(mi), dX, y)} className={'rm-l thin' + (p.up ? ' up' : '') + (sel === p.d.id ? ' sel' : '')} style={{ stroke: mids[mi].color }} />;
      })}
      <g className="rm-me" transform={'translate(20 ' + (meY - 26) + ')'}>
        <rect width="130" height="52" rx="10" />
        <text x="12" y="22" className="t">{asn ? 'AS' + asn.asn : 'Sem ASN'}</text>
        <text x="12" y="40" className="s">{asn ? asn.prefix4 : 'IPs da operadora'}</text>
      </g>
      {mids.map((m, i) => (
        <g key={m.id} className={'rm-mid' + (m.up ? '' : ' down')} transform={'translate(' + (midX - 70) + ' ' + (midY(i) - 22) + ')'}>
          <rect width="140" height="44" rx="8" style={{ stroke: m.color }} />
          <rect width="6" height="44" rx="3" style={{ fill: m.color }} />
          <text x="14" y="19" className="t">{m.label}</text>
          <text x="14" y="34" className="s">{m.sub}</text>
        </g>
      ))}
      {paths.map((p, k) => (
        <g key={p.d.id} className={'rm-dst' + (p.up ? '' : ' down') + (sel === p.d.id ? ' sel' : '')} transform={'translate(' + dX + ' ' + (30 + k * 44 - 17) + ')'} onClick={() => onSel(p.d.id)}>
          <rect width="250" height="34" rx="7" />
          <text x="10" y="15" className="t">{p.d.name} <tspan className="s">AS{p.d.asn}</tspan></text>
          <text x="10" y="28" className="s">{p.path.map((x) => x.asn).join(' ') }{p.up ? ' · ' + U.fmtNum(p.ms, 1) + ' ms' : ' · sem rota'}</text>
          <text x="240" y="21" textAnchor="end" className={'v ' + p.via}>{p.via === 'ix' ? 'PTT' : 'trânsito'}</text>
        </g>
      ))}
    </svg>
  );
}

function Trace({ state, snap, dest }) {
  const hops = B().traceroute(state, snap, dest);
  const d = DCT.data.peering.dests.find((x) => x.id === dest);
  const j = (ms, k) => (ms == null ? '*' : U.fmtNum(Math.max(0.2, ms + ((k * 37 + ms * 13) % 7) / 20), 3).replace(',', '.') + ' ms');
  return (
    <pre className="tr-out">
      <span className="tr-cmd">$ traceroute -A {d.host}</span>{'\n'}
      traceroute to {d.host} ({d.ip}), 30 hops max, 60 byte packets{'\n'}
      {hops.map((h, i) => (
        <span key={i} className={h.lost ? 'tr-lost' : ''}>{String(i + 1).padStart(2)}  {h.lost ? '* * *' : h.host + ' (' + h.ip + ')' + (h.asn ? ' [AS' + h.asn + ']' : '') + '  ' + j(h.ms, 1) + '  ' + j(h.ms, 2) + '  ' + j(h.ms, 3)}{h.note ? '   ← ' + h.note : ''}{'\n'}</span>
      ))}
    </pre>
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
  const [dest, setDest] = useState('google');
  const hj = B().hijack(state);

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

        <div className={'eg-card' + (hj ? ' bad' : B().roa(state) ? ' on' : '')}>
          <header>{hj ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />} RPKI e sequestro <Learn id="rpki" /></header>
          {hj ? (
            <>
              <b className="eg-big c-red">Hijack em curso</b>
              <p className="muted">{hj.by} anuncia o seu {hj.prefix}. Anuncie os /24 mais específicos para retomar o tráfego.</p>
              <div className="eg-row"><button className="btn primary small" disabled={hj.countered} onClick={() => act(B().counterHijack(state))}>{hj.countered ? 'Anunciado' : 'Anunciar /24'}</button></div>
            </>
          ) : (
            <>
              <b className="eg-big">{!asn ? '—' : B().roa(state) ? 'ROA válido' : 'Sem ROA'}</b>
              <p className="muted">{!asn ? 'Com ASN próprio, alguém pode anunciar o seu bloco por engano ou de propósito.' : B().roa(state) ? 'Operadoras que validam rotas descartam anúncios falsos do seu bloco.' : 'Qualquer AS pode anunciar o seu bloco e roubar tráfego. O ROA é grátis no NIC.br.'}</p>
              {asn && <div className="eg-row"><button className={'btn small' + (B().roa(state) ? '' : ' primary')} onClick={() => act(B().setRoa(state, !B().roa(state)))}>{B().roa(state) ? 'Remover ROA' : 'Criar ROA'}</button></div>}
            </>
          )}
        </div>
      </div>

      <div className="eg-grid rm-grid">
        <Panel title={<span><Waypoints size={14} /> Mapa de rotas (AS-path)</span>} right={<span className="muted small">Clique num destino para o traceroute</span>}>
          <RouteMap state={state} snap={snap} sel={dest} onSel={setDest} />
        </Panel>
        <Panel title={<span><SquareTerminal size={14} /> Looking glass</span>} right={<select className="tr-sel" value={dest} onChange={(ev) => setDest(ev.target.value)}>{D.dests.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}>
          <Trace state={state} snap={snap} dest={dest} />
        </Panel>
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
