/**
 * IPAM visual: cada prefixo vira um mapa de endereços (um quadrado por IP),
 * colorido pela função. Passe o mouse para ver a atribuição; clique para abrir
 * o equipamento. Listas de endereços e VLANs continuam disponíveis.
 */
import { useState } from 'react';
import DCT from '../../game';
import { useUI, useAct } from '../../ui/UIContext';
import { U } from '../../ui/helpers';
import { Panel, Badge, Empty } from '../../components/common';

const S = () => DCT.sim.dcim;
const DC = DCT.data.dcim;
const ROLE_LABEL = { mgmt: 'Gerência', servers: 'Servidores', public: 'Público', tenant: 'Tenant' };
const IP_ROLE = { mgmt: 'Gerência (BMC)', primary: 'Primário', gateway: 'Gateway', vip: 'Público do cliente', host: 'Host' };
const ROLE_ORDER = { public: 0, servers: 1, mgmt: 2, tenant: 3 };

function PrefixMap({ state, p, onHover }) {
  const ui = useUI();
  const act = useAct();
  const h = S().prefixHosts(p);
  const n = h.last - h.first + 1;
  const byN = {};
  for (const ip of state.ipam.ips) if (ip.prefixId === p.id) byN[S().ip2n(ip.address)] = ip;
  const u = S().prefixUsage(state, p);
  const tenant = p.tenant && state.contracts.find((c) => c.id === p.tenant);
  const cols = n > 64 ? 16 : n > 16 ? 8 : Math.max(n, 2);
  const cell = n > 64 ? 13 : 18;
  const pct = u.total ? Math.round((u.used / u.total) * 100) : 0;
  return (
    <div className={'ip-card r-' + p.role}>
      <header>
        <b className="mono">{p.prefix}</b>
        <Badge tone={p.role === 'public' ? 'purple' : p.role === 'tenant' ? 'blue' : 'gray'}>{ROLE_LABEL[p.role]}</Badge>
        {p.vlan != null && <span className="ip-vlan">VLAN {p.vlan}</span>}
        <div className="spacer" />
        <span className={'mono small ' + (pct >= 90 ? 'c-red' : pct >= 75 ? 'c-amber' : 'muted')}>{u.used}/{u.total}</span>
      </header>
      <div className="ip-desc muted small">{tenant ? tenant.client : p.desc}{p.monthly ? ' · ' + U.fmtMoney(p.monthly) + '/mês' : ''}</div>
      <div className="ip-grid" style={{ gridTemplateColumns: `repeat(${cols}, ${cell}px)` }}>
        {Array.from({ length: n }, (_, k) => {
          const addr = h.first + k;
          const ip = byN[addr];
          return (
            <i key={k} className={ip ? 'ip-' + ip.role : 'ip-free'} style={{ width: cell, height: cell }}
              onMouseEnter={(e) => onHover({ ip, addr: S().n2ip(addr), len: S().parsePrefix(p.prefix).len, el: e.currentTarget })}
              onMouseLeave={() => onHover(null)}
              onClick={() => ip && ip.dev && ui.select(ip.dev)} />
          );
        })}
      </div>
      {p.source === 'extra' && <button className="link small" onClick={() => act(S().releaseBlock(state, p.id))}>Devolver bloco</button>}
    </div>
  );
}

export default function IpMap({ state }) {
  const act = useAct();
  const [sub, setSub] = useState('map');
  const [hov, setHov] = useState(null);
  const ipam = state.ipam;
  const devName = (id) => (DCT.sim.infra.deviceById(state, id) || {}).name || '?';
  const tenantName = (id) => (state.contracts.find((c) => c.id === id) || {}).client || '—';
  const prefixes = ipam.prefixes.slice().sort((a, b) => (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || S().ip2n(a.prefix.split('/')[0]) - S().ip2n(b.prefix.split('/')[0]));
  const pubFree = S().publicFree(state), pubTotal = S().publicTotal(state);
  return (
    <>
      <div className="ip-top">
        <div className="seg sub">
          {[['map', 'Mapa de endereços'], ['ips', 'Endereços IP'], ['vlans', 'VLANs']].map(([id, l]) => (
            <button key={id} className={sub === id ? 'on' : ''} onClick={() => setSub(id)}>{l}</button>
          ))}
        </div>
        <span className={'ip-pub' + (pubFree === 0 ? ' empty' : '')}>IPv4 público: <b>{pubFree}</b> livres de {pubTotal}</span>
        <div className="spacer" />
        {Object.entries(DC.extraBlocks).map(([k, b]) => (
          <button key={k} className="btn small" onClick={() => act(S().buyBlock(state, k))}>+ {b.label} · {U.fmtMoney(b.monthly)}/mês</button>
        ))}
      </div>
      {sub === 'map' && (
        <>
          <div className="ip-legend">
            {Object.entries(IP_ROLE).map(([k, l]) => <span key={k}><i className={'ip-' + k} />{l}</span>)}
            <span><i className="ip-free" />Livre</span>
          </div>
          <div className="ip-cards">
            {prefixes.map((p) => <PrefixMap key={p.id} state={state} p={p} onHover={setHov} />)}
          </div>
          {hov && (() => {
            const r = hov.el.getBoundingClientRect();
            return (
              <div className="ip-tip" style={{ left: Math.min(r.right + 8, window.innerWidth - 300), top: r.top - 6 }}>
                <b className="mono">{hov.addr}/{hov.len}</b>
                {hov.ip ? (
                  <>
                    <div>{IP_ROLE[hov.ip.role] || hov.ip.role}{hov.ip.dev ? ' · ' + devName(hov.ip.dev) + (hov.ip.iface ? ' ' + hov.ip.iface : '') : ''}</div>
                    {hov.ip.tenant && <div className="muted">Tenant: {tenantName(hov.ip.tenant)}</div>}
                    {hov.ip.desc && <div className="muted">{hov.ip.desc}</div>}
                  </>
                ) : <div className="muted">Livre</div>}
              </div>
            );
          })()}
        </>
      )}
      {sub === 'ips' && (
        <Panel title={'Endereços IP (' + ipam.ips.length + ')'}>
          <table className="table dcim-table">
            <thead><tr><th>Endereço</th><th>Função</th><th>Atribuído a</th><th>Tenant</th><th>Descrição</th></tr></thead>
            <tbody>
              {ipam.ips.slice().sort((a, b) => S().ip2n(a.address) - S().ip2n(b.address)).map((i) => (
                <tr key={i.id}>
                  <td className="mono"><i className={'ip-dot ip-' + i.role} />{i.address}/{i.len}</td>
                  <td>{IP_ROLE[i.role] || i.role}</td>
                  <td>{i.dev ? devName(i.dev) + (i.iface ? ' · ' + i.iface : '') : <span className="muted">—</span>}</td>
                  <td>{i.tenant ? tenantName(i.tenant) : '—'}</td>
                  <td className="muted">{i.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {sub === 'vlans' && (
        ipam.vlans.length ? (
          <div className="vl-grid">
            {ipam.vlans.slice().sort((a, b) => a.vid - b.vid).map((v) => (
              <div key={v.id} className="vl-card">
                <span className="vl-vid">{v.vid}</span>
                <div><b className="mono">{v.name}</b><small className="muted">{v.tenant ? tenantName(v.tenant) : v.desc}</small>
                  <small className="mono">{ipam.prefixes.filter((p) => p.vlan === v.vid).map((p) => p.prefix).join(', ') || '—'}</small></div>
              </div>
            ))}
          </div>
        ) : <Empty>Nenhuma VLAN.</Empty>
      )}
    </>
  );
}
