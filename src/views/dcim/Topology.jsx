/**
 * Topologia de rede ao vivo: Internet → circuitos → roteadores → switches →
 * servidores (agrupados sob o switch a que estão ligados). Os enlaces mudam de
 * cor conforme o uso e mostram o tráfego andando; passar o mouse num servidor
 * acende o caminho dele até a Internet.
 */
import { useMemo, useRef, useState } from 'react';
import DCT from '../../game';
import { useUI } from '../../ui/UIContext';
import { U, EQ, deviceStatus } from '../../ui/helpers';
import { Empty } from '../../components/common';
import { Globe, Router, Network, Server } from 'lucide-react';

const TONE = { green: '#22c55e', amber: '#f59e0b', red: '#ef4444', gray: '#64748b', blue: '#3b82f6' };
const COLS = 4, CHIP_W = 118, CHIP_H = 26, GAP = 6;
const X_NET = 12, X_RT = 186, X_SW = 412, X_GRP = 648;
const NODE_W = 178, NODE_H = 50;
const GRP_W = COLS * CHIP_W + (COLS - 1) * GAP + 20;
const W = X_GRP + GRP_W + 16;

/** Cor do enlace pelo uso (status: ok / atenção / saturado). */
function linkColor(e) {
  if (e.failed) return TONE.red;
  if (!e.up) return '#3b4658';
  const r = e.mbps ? e.load / e.mbps : 0;
  if (r >= 0.9) return TONE.red;
  if (r >= 0.6) return TONE.amber;
  if (e.load > 0) return TONE.green;
  return '#5b6b82';
}
const curve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
const arc = (x, y1, y2, bulge) => `M${x} ${y1} C${x - bulge} ${y1} ${x - bulge} ${y2} ${x} ${y2}`;

function useTopology(state, snap, showOob) {
  return useMemo(() => {
    const I = DCT.sim.infra, S = DCT.sim.dcim;
    const byId = {};
    for (const d of state.devices) byId[d.id] = d;
    const cat = (d) => EQ[d.model].category;
    const isMgmt = (end) => { const d = byId[end.dev]; const i = d && S.ifaceOf(d, end.iface); return !!(i && i.mgmt); };
    const rackName = (d) => (I.floorById(state, d.rackId) || {}).name || '';
    const routers = I.devicesOf(state, 'router').slice().sort((a, b) => a.name.localeCompare(b.name));
    const switches = I.devicesOf(state, 'switch').slice().sort((a, b) => rackName(a).localeCompare(rackName(b)) || a.name.localeCompare(b.name));
    const servers = I.servers(state).slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    // Agrupa servidores pelo primeiro switch de dados a que estão ligados.
    const groupOf = {};
    const groups = {};
    for (const s of servers) {
      const cs = S.cablesOf(state, s.id).filter((c) => !isMgmt(c.a) && !isMgmt(c.b));
      const peers = cs.map((c) => S.peerOf(c, s.id).dev).filter((id) => byId[id] && cat(byId[id]) === 'switch');
      const key = peers[0] || 'none';
      groupOf[s.id] = key;
      (groups[key] = groups[key] || []).push(s);
    }

    // Faixas: uma por switch (com o grupo de servidores dele à direita).
    const bands = [];
    let y = 46;
    for (const sw of switches) {
      const n = (groups[sw.id] || []).length;
      const gh = n ? 30 + Math.ceil(n / COLS) * (CHIP_H + GAP) + 4 : 0;
      const h = Math.max(NODE_H + 22, gh + 16);
      bands.push({ key: sw.id, sw, y, h, gh, servers: groups[sw.id] || [] });
      y += h;
    }
    if (groups.none) {
      const n = groups.none.length;
      const gh = 30 + Math.ceil(n / COLS) * (CHIP_H + GAP) + 4;
      bands.push({ key: 'none', sw: null, y, h: gh + 16, gh, servers: groups.none });
      y += gh + 16;
    }
    const H = Math.max(y + 10, 260);
    const pos = {};
    for (const b of bands) if (b.sw) pos[b.sw.id] = { x: X_SW, y: b.y + b.h / 2 };

    // Cabos de dados entre roteadores/switches e agregados switch → grupo.
    const edges = [];
    const grpEdges = {};
    const mgmtEdges = {};
    for (const c of state.cables) {
      const A = byId[c.a.dev], B = byId[c.b.dev];
      if (!A || !B) continue;
      const mgmt = isMgmt(c.a) || isMgmt(c.b);
      const mbps = S.cableMbps(state, c);
      const load = snap.net.cableLoad[c.id] || 0;
      const up = c.status === 'ok' && S.ifaceState(state, A.id, c.a.iface) === 'up' && S.ifaceState(state, B.id, c.b.iface) === 'up';
      const ca = cat(A), cb = cat(B);
      if (ca === 'server' || cb === 'server') {
        const srv = ca === 'server' ? A : B, other = ca === 'server' ? B : A;
        if (cat(other) !== 'switch') continue;
        const bag = mgmt ? mgmtEdges : grpEdges;
        const k = (mgmt ? 'm:' : '') + other.id + '>' + groupOf[srv.id];
        const e = bag[k] || (bag[k] = { id: k, from: other.id, group: groupOf[srv.id], cables: [], mbps: 0, load: 0, up: false, failed: false, mgmt });
        e.cables.push(c.id); e.mbps += mbps; e.load += load; e.up = e.up || up; e.failed = e.failed || c.status !== 'ok';
        continue;
      }
      if (mgmt) continue;
      edges.push({ id: c.id, a: A.id, b: B.id, cables: [c.id], mbps, load, up, failed: c.status !== 'ok', name: c.name, type: c.type });
    }

    // Roteadores: na altura média dos switches ligados a eles, sem se sobrepor.
    const desired = routers.map((r) => {
      const ys = edges.filter((e) => e.a === r.id || e.b === r.id).map((e) => pos[e.a === r.id ? e.b : e.a]).filter(Boolean).map((p) => p.y);
      return { r, y: ys.length ? U.sum(ys, (v) => v) / ys.length : H / 2 };
    }).sort((a, b) => a.y - b.y);
    let last = -Infinity;
    for (const d of desired) { d.y = Math.max(d.y, last + NODE_H + 24, 46 + NODE_H / 2); last = d.y; }
    for (const d of desired) pos[d.r.id] = { x: X_RT, y: d.y };
    const rtY = desired.map((d) => d.y);
    const H2 = Math.max(H, (rtY.length ? Math.max(...rtY) : 0) + NODE_H);

    // Internet: alinhada com os roteadores de terminação.
    const terms = [state.isp.term, state.isp.redundant ? state.isp.redundantTerm : null].filter((t) => t && pos[t.dev]);
    const netY = terms.length ? U.sum(terms, (t) => pos[t.dev].y) / terms.length : H2 / 2;

    return { byId, routers, switches, bands, edges, grpEdges: Object.values(grpEdges), mgmtEdges: showOob ? Object.values(mgmtEdges) : [], pos, H: H2, netY, rackName };
  }, [state, snap, showOob, state.cables.length, state.devices.length]);
}

export default function Topology({ state, snap }) {
  const ui = useUI();
  const [showOob, setShowOob] = useState(false);
  const [hover, setHover] = useState(null); // { kind, id, x, y }
  const wrap = useRef(null);
  const T = useTopology(state, snap, showOob);
  if (!T.routers.length && !T.switches.length && !T.bands.length) {
    return <Empty>Nenhum equipamento de rede instalado. Instale um roteador e um switch num rack para montar a topologia.</Empty>;
  }
  const S = DCT.sim.dcim;
  const net = snap.net;
  const plan = DCT.data.ispPlans[state.isp.plan];

  // Caminho destacado (servidor sob o mouse) e vizinhança (equipamento sob o mouse).
  let lit = null;
  if (hover && hover.kind === 'server') {
    const sn = net.serverNet[hover.id];
    lit = new Set(sn ? sn.path : []);
  }
  const touches = (e) => {
    if (!hover) return null;
    if (lit) return e.cables.some((c) => lit.has(c));
    if (hover.kind === 'node') return e.a === hover.id || e.b === hover.id || e.from === hover.id;
    return null;
  };
  const dimmed = (e) => { const t = touches(e); return t === false; };
  const move = (kind, id, extra) => (ev) => {
    const r = wrap.current.getBoundingClientRect();
    setHover({ kind, id, x: ev.clientX - r.left, y: ev.clientY - r.top, ...extra });
  };

  const node = (d, x, y, Icon) => {
    const st = deviceStatus(state, snap, d);
    const ports = S.interfaces(d).length, used = S.portsUsed(state, d);
    const sel = ui.selection === d.id;
    const isSource = net.sourceId === d.id;
    return (
      <g key={d.id} className={'tp-node' + (sel ? ' sel' : '')} transform={`translate(${x},${y - NODE_H / 2})`}
        onMouseMove={move('node', d.id)} onMouseLeave={() => setHover(null)} onClick={() => ui.select(d.id)}>
        <rect width={NODE_W} height={NODE_H} rx="9" className="tp-box" />
        <rect width="4" height={NODE_H - 16} x="0" y="8" rx="2" fill={TONE[st.tone]} />
        <Icon x="12" y="15" width="20" height="20" color="#9fb0c6" />
        <text x="40" y="21" className="tp-name">{d.name}</text>
        <text x="40" y="37" className="tp-sub">{EQ[d.model].name.replace(/^(Cisco|MikroTik|Juniper) /, '')}</text>
        <text x={NODE_W - 10} y="21" className="tp-ports" textAnchor="end">{used}/{ports}</text>
        {isSource && <text x={NODE_W - 10} y="37" className="tp-edge-tag" textAnchor="end">borda</text>}
        <circle cx={NODE_W} cy={NODE_H / 2} r="3.5" className="tp-port" />
        <circle cx="0" cy={NODE_H / 2} r="3.5" className="tp-port" />
      </g>
    );
  };

  const flow = (e, d, key) => {
    const ratio = e.mbps ? Math.min(1, e.load / e.mbps) : 0;
    const col = linkColor(e);
    const dim = dimmed(e), on = touches(e) === true;
    const w = 1.6 + Math.min(4, Math.log10(1 + e.mbps / 1000) * 2.2);
    return (
      <g key={key} className={'tp-link' + (dim ? ' dim' : '') + (on ? ' on' : '')} onMouseMove={move('edge', key, { e })} onMouseLeave={() => setHover(null)}>
        <path d={d} className="tp-hit" />
        <path d={d} stroke={col} strokeWidth={w} fill="none" strokeDasharray={e.failed ? '5 5' : e.mgmt ? '2 4' : undefined} opacity={e.up || e.failed ? 1 : 0.6} />
        {e.load > 0 && e.up && <path d={d} className="tp-flow" stroke="#fff" strokeWidth={Math.max(1.2, w * 0.45)} fill="none" style={{ animationDuration: (1.6 - ratio * 1.1).toFixed(2) + 's' }} />}
      </g>
    );
  };

  // Enlaces de circuito (Internet → roteador de terminação).
  const circuits = [];
  if (state.isp.plan !== 'none') {
    for (const role of ['primary', 'redundant']) {
      if (role === 'redundant' && !state.isp.redundant) continue;
      const term = role === 'primary' ? state.isp.term : state.isp.redundantTerm;
      if (!term || !T.pos[term.dev]) continue;
      const active = net.activeCircuit === role;
      const down = role === 'primary' && !state.isp.up;
      const e = { id: 'ckt-' + role, cables: [], mbps: net.linkMbps || plan.mbps, load: active ? snap.demandMbps : 0, up: active, failed: down, a: 'net', b: term.dev, ckt: role };
      circuits.push({ e, d: curve(X_NET + 150, T.netY + (role === 'primary' ? -8 : 8), T.pos[term.dev].x, T.pos[term.dev].y) });
    }
  }

  const tip = hover && (() => {
    if (hover.kind === 'node' || hover.kind === 'server') {
      const d = T.byId[hover.id];
      if (!d) return null;
      const st = deviceStatus(state, snap, d);
      const sn = net.serverNet[d.id];
      return (
        <>
          <b>{d.name}</b> <span className="muted">· {EQ[d.model].name}</span>
          <div className={'c-' + st.tone}>{st.label}</div>
          <div className="muted">{T.rackName(d)} · U{d.u} · {S.portsUsed(state, d)}/{S.interfaces(d).length} portas em uso</div>
          {sn && sn.connected && <div className="muted">Caminho até a borda: {sn.path.length} salto(s) · {S.fmtMbps(sn.mbps)}{sn.factor < 1 ? ' · gargalo ' + Math.round(sn.factor * 100) + '%' : ''}</div>}
          <div className="tp-tip-hint">Clique para abrir os detalhes</div>
        </>
      );
    }
    const e = hover.e;
    if (!e) return null;
    if (e.ckt) {
      return (
        <>
          <b>{e.ckt === 'primary' ? DCT.data.dcim.providers.primary : DCT.data.dcim.providers.redundant}</b> <span className="muted">· {plan.name}</span>
          <div>{e.failed ? <span className="c-red">Circuito fora do ar</span> : e.up ? <span className="c-green">Ativo</span> : <span className="muted">Standby (failover)</span>}</div>
          {e.up && <div className="muted">Uso: {U.fmtNum(e.load)} de {S.fmtMbps(e.mbps)} ({Math.round((e.load / e.mbps) * 100)}%)</div>}
        </>
      );
    }
    const n = e.cables.length;
    return (
      <>
        <b>{e.name || n + ' cabo(s)' + (e.mgmt ? ' de gerência (OOB)' : '')}</b>
        {e.type && <span className="muted"> · {DCT.data.dcim.cableTypes[e.type].label}</span>}
        <div>{e.failed ? <span className="c-red">Cabo com defeito</span> : !e.up ? <span className="c-amber">Enlace desativado</span> : <span className="c-green">Enlace ativo</span>}</div>
        <div className="muted">Capacidade {S.fmtMbps(e.mbps)} · tráfego {U.fmtNum(e.load)} Mbps ({e.mbps ? Math.round((e.load / e.mbps) * 100) : 0}%)</div>
      </>
    );
  })();

  const reached = [...T.routers, ...T.switches].filter((d) => net.reached.has(d.id)).length;
  const srvOnline = Object.values(net.serverNet).filter((s) => s.connected).length;

  return (
    <div className="tp">
      <div className="tp-bar">
        <span className={'tp-stat ' + (net.internetUp ? 'ok' : 'bad')}><Globe size={14} /> {net.internetUp ? 'Internet ' + S.fmtMbps(net.linkMbps) : net.internetReason}</span>
        <span className="tp-stat"><Network size={14} /> {reached}/{T.routers.length + T.switches.length} equipamentos de rede alcançados</span>
        <span className="tp-stat"><Server size={14} /> {srvOnline}/{Object.keys(net.serverNet).length} servidores com rota</span>
        <div className="spacer" />
        <span className="tp-legend"><i style={{ background: '#5b6b82' }} />ocioso<i style={{ background: TONE.green }} />&lt; 60%<i style={{ background: TONE.amber }} />60–90%<i style={{ background: TONE.red }} />saturado / defeito</span>
        <label className="toggle small"><input type="checkbox" checked={showOob} onChange={(e) => setShowOob(e.target.checked)} /> Gerência (OOB)</label>
      </div>
      <div className="tp-canvas" ref={wrap}>
        <svg viewBox={`0 0 ${W} ${T.H}`} width="100%" style={{ minWidth: 900 }}>
          <text x={X_NET + 75} y="22" className="tp-col" textAnchor="middle">INTERNET</text>
          <text x={X_RT + NODE_W / 2} y="22" className="tp-col" textAnchor="middle">ROTEADORES</text>
          <text x={X_SW + NODE_W / 2} y="22" className="tp-col" textAnchor="middle">SWITCHES</text>
          <text x={X_GRP + GRP_W / 2} y="22" className="tp-col" textAnchor="middle">SERVIDORES</text>

          {/* faixas alternadas */}
          {T.bands.map((b, i) => i % 2 === 0 && <rect key={'bg' + b.key} x={X_SW - 14} y={b.y} width={W - X_SW + 6} height={b.h} className="tp-band" />)}

          {circuits.map(({ e, d }) => flow(e, d, e.id))}
          {T.edges.map((e) => {
            const pa = T.pos[e.a], pb = T.pos[e.b];
            if (!pa || !pb) return null;
            if (pa.x === pb.x) return flow(e, arc(pa.x, pa.y, pb.y, 50 + Math.abs(pa.y - pb.y) * 0.15), e.id);
            const [l, r] = pa.x < pb.x ? [pa, pb] : [pb, pa];
            return flow(e, curve(l.x + NODE_W, l.y, r.x, r.y), e.id);
          })}
          {[...T.grpEdges, ...T.mgmtEdges].map((e) => {
            const p = T.pos[e.from];
            const band = T.bands.find((b) => b.key === e.group);
            if (!p || !band) return null;
            const gy = band.y + 8 + Math.min(band.gh, 60) / 2 + (e.mgmt ? 8 : 0);
            return flow(e, curve(p.x + NODE_W, p.y + (e.mgmt ? 6 : 0), X_GRP, gy), e.id);
          })}

          {/* Internet */}
          {state.isp.plan !== 'none' && (
            <g className="tp-cloud" transform={`translate(${X_NET},${T.netY - 38})`}>
              <path d="M30 62 C8 62 4 40 22 36 C20 16 46 10 56 24 C64 6 98 8 100 30 C122 28 132 52 116 62 Z" className={net.internetUp ? 'up' : 'down'} />
              <text x="66" y="50" textAnchor="middle" className="tp-name">Internet</text>
              <text x="75" y="82" textAnchor="middle" className="tp-sub">{plan.name}</text>
            </g>
          )}
          {state.isp.plan === 'none' && <text x={X_NET + 10} y={T.H / 2} className="tp-sub">Sem link contratado</text>}

          {T.routers.map((r) => node(r, T.pos[r.id].x, T.pos[r.id].y, Router))}
          {T.bands.map((b) => b.sw && node(b.sw, X_SW, b.y + b.h / 2, Network))}

          {/* grupos de servidores */}
          {T.bands.map((b) => b.servers.length > 0 && (
            <g key={'g' + b.key} transform={`translate(${X_GRP},${b.y + 8})`}>
              <rect width={GRP_W} height={b.gh} rx="10" className={'tp-group' + (b.key === 'none' ? ' orphan' : '')} />
              <text x="10" y="18" className="tp-gtitle">{b.key === 'none' ? 'Sem switch — servidores sem rede' : [...new Set(b.servers.map(T.rackName))].join(', ') + ' · ' + b.servers.length + ' servidor(es)'}</text>
              {b.servers.map((s, i) => {
                const st = deviceStatus(state, snap, s);
                const sn = net.serverNet[s.id];
                const cx = 10 + (i % COLS) * (CHIP_W + GAP), cy = 26 + Math.floor(i / COLS) * (CHIP_H + GAP);
                const sel = ui.selection === s.id;
                const hasClients = state.contracts.some((c) => c.serverId === s.id);
                return (
                  <g key={s.id} transform={`translate(${cx},${cy})`} className={'tp-chip' + (sel ? ' sel' : '') + (sn && !sn.connected ? ' off' : '')}
                    onMouseMove={move('server', s.id)} onMouseLeave={() => setHover(null)} onClick={() => ui.select(s.id)}>
                    <rect width={CHIP_W} height={CHIP_H} rx="6" />
                    <circle cx="11" cy={CHIP_H / 2} r="4" fill={TONE[st.tone]} />
                    <text x="21" y={CHIP_H / 2 + 4} className="tp-chip-t">{s.name}</text>
                    {hasClients && <text x={CHIP_W - 8} y={CHIP_H / 2 + 4} textAnchor="end" className="tp-chip-c">{state.contracts.filter((c) => c.serverId === s.id).length} cli</text>}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        {tip && <div className="tp-tip" style={{ left: Math.min(hover.x + 14, (wrap.current ? wrap.current.clientWidth : 9999) - 290), top: hover.y + 14 }}>{tip}</div>}
      </div>
    </div>
  );
}
