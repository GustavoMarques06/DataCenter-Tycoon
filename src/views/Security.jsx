/**
 * Segurança: ataques DDoS em andamento (NetFlow e mitigação), blackholes,
 * planos Anti-DDoS da operadora, gerência do roteador de borda, boletins de
 * segurança dos hosts e histórico.
 */
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { Empty } from '../components/common';
import {
  ShieldAlert, ShieldCheck, ShieldOff, Radar, Ban, Sparkles, SquareTerminal, Router, PackageCheck, History, Check,
  RotateCcw, Hourglass, Bug, Trash2, Wrench, TriangleAlert, Filter,
} from 'lucide-react';

const SD = DCT.data.security;
const OS_NAME = { routeros: 'RouterOS 7', iosxe: 'Cisco IOS XE', junos: 'Junos', nxos: 'Cisco NX-OS' };
const PLAN_COLOR = { none: '#7b7874', basic: '#38bdf8', pro: '#a855f7' };

const osOf = (dev) => DCT.data.dcim.os[dev.model];
const wanOf = (state, dev) => {
  const t = [state.isp.term, state.isp.redundantTerm].find((x) => x && x.dev === dev.id);
  return t ? t.iface : '<porta WAN>';
};

/** Comandos de terminal para pôr um IP em blackhole, no sistema do roteador de borda. */
function blackholeCmds(dev, ip) {
  const os = osOf(dev);
  if (os === 'routeros') return ['/ip route add dst-address=' + ip + '/32 blackhole'];
  if (os === 'iosxe') return ['configure terminal', 'ip route ' + ip + ' 255.255.255.255 Null0', 'end'];
  if (os === 'junos') return ['configure', 'set routing-options static route ' + ip + '/32 discard', 'commit'];
  return null;
}
/** Comandos para fechar a gerência do roteador de borda. */
function hardenCmds(state, dev) {
  const os = osOf(dev);
  if (os === 'routeros') return ['/ip service disable telnet,ftp,www,api,api-ssl,winbox', '/ip firewall filter add chain=input in-interface=' + wanOf(state, dev) + ' action=drop'];
  if (os === 'iosxe') return ['configure terminal', 'no ip http server', 'no ip http secure-server', 'end'];
  if (os === 'junos') return ['configure', 'delete system services web-management', 'delete system services telnet', 'commit'];
  return null;
}

function Cmds({ list }) {
  return <code className="sec-cmds">{list.map((c, i) => <span key={i}>{c}</span>)}</code>;
}

function AttackCard({ state, snap, a, edge }) {
  const act = useAct();
  const ui = useUI();
  const SEC = DCT.sim.security;
  const V = SD.vectors[a.vector];
  const m = SEC.mitigation(state, a);
  const h = state.time.hour;
  const linkMbps = snap.net.linkMbps || snap.net.planMbps || 1;
  const residualMbps = m.residualGbps * 1000;
  const bh = SEC.blackhole(state, a.ip);
  const bad = m.residualGbps > 0;
  const cmds = edge ? blackholeCmds(edge, a.ip) : null;
  return (
    <article className={'ev-card sec-atk' + (bad ? ' bad' : '')} style={{ '--c': bad ? '#ef4444' : '#22c55e' }}>
      <header>
        <span className="ev-ico"><Radar size={18} /></span>
        <div><b>{V.name}</b><small>{a.client} · <span className="mono">{a.ip}</span></small></div>
        <span className={'ev-when ' + (bad ? 'active' : 'announced')}>há {U.fmtDuration(Math.max(1, h - a.openedAt))}</span>
      </header>
      <p className="ev-desc">{V.desc}</p>
      <div className="ev-facts">
        <div><span>Protocolo</span><b>{V.proto} {V.sport ? 'src ' + V.sport : 'dst ' + V.dport}</b></div>
        <div><span>Banda do ataque</span><b className="c-red">{U.fmtNum(a.gbps, 1)} Gbps</b></div>
        <div><span>Pacotes</span><b>{U.fmtNum(a.pps / 1e6, 1)} Mpps</b></div>
        <div><span>Seu link</span><b>{U.fmtNum(linkMbps)} Mbps</b></div>
      </div>
      <div className={'ev-meter' + (bad ? ' bad' : '')}>
        <div><span>Ataque que chega ao link</span><b>{U.fmtNum(residualMbps)} / {U.fmtNum(linkMbps)} Mbps</b></div>
        <div className="ev-meter-bar"><i style={{ width: Math.min(100, (100 * residualMbps) / linkMbps) + '%' }} /></div>
        <small>{m.label}{bad && residualMbps > linkMbps ? ' · ' + U.fmtNum(residualMbps / linkMbps, 0) + '× a capacidade do link' : ''}</small>
      </div>
      {(bad || m.kind === 'pending') && (
        <div className="ev-actions">
          <div className={'ev-action' + (bh ? ' done' : '')}>
            <div><b>Blackhole no portal da operadora</b><small>Grátis. Entra em ~1 h e sai sozinho quando o ataque acabar. {a.client} fica fora do ar enquanto isso, mas o resto da sala volta.</small></div>
            <button className={'btn small' + (bh ? '' : ' primary')} disabled={!!bh} onClick={() => act(SEC.addBlackhole(state, a.ip, 'portal'))}>
              {bh ? <><Check size={13} /> Pedido</> : <><Ban size={13} /> Pedir</>}
            </button>
          </div>
          {SD.vectors[a.vector].proto === 'UDP' && (() => {
            const fsb = SEC.flowspecBlock(state, a);
            const done = a.flowspec != null;
            return (
              <div className={'ev-action' + (done ? ' done' : '')}>
                <div><b>FlowSpec (BGP)</b><small>Com ASN próprio, você anuncia às operadoras um filtro só do vetor (UDP origem {V.sport} → {a.ip}). Na hora, grátis, e {a.client} segue no ar.</small></div>
                <button className={'btn small' + (done ? '' : ' primary')} disabled={done || !!fsb} title={fsb || ''} onClick={() => act(SEC.flowspec(state, a.id))}>
                  {done ? <><Check size={13} /> Anunciado</> : <><Filter size={13} /> Anunciar</>}
                </button>
              </div>
            );
          })()}
          <div className={'ev-action' + (a.scrubAt != null ? ' done' : '')}>
            <div><b>Scrubbing avulso</b><small>A operadora desvia o tráfego por BGP para o centro de limpeza em ~1 h. O cliente segue no ar.</small></div>
            <button className={'btn small' + (a.scrubAt != null ? '' : ' primary')} disabled={a.scrubAt != null || state.money < SD.SCRUB_ONCE} onClick={() => act(SEC.scrubOnce(state, a.id))}>
              {a.scrubAt != null ? <><Check size={13} /> Contratado</> : <><Sparkles size={13} /> {U.fmtMoney(SD.SCRUB_ONCE)}</>}
            </button>
          </div>
        </div>
      )}
      {cmds && !bh && (
        <div className="inc-term">
          <span><b>Na hora, pelo terminal de {edge.name}:</b> <Cmds list={cmds} /></span>
          <button className="btn small" onClick={() => ui.openTerminal(['ssh ' + DCT.term.hostName(edge)])}><SquareTerminal size={13} /> Abrir</button>
        </div>
      )}
    </article>
  );
}

function EdgeCard({ state, dev }) {
  const act = useAct();
  const ui = useUI();
  const SEC = DCT.sim.security;
  const os = osOf(dev);
  const hard = SEC.isHardened(state, dev);
  const exposed = os === 'routeros' ? SEC.rosExposed(state, dev) : os === 'iosxe' ? Object.entries(SEC.cisco(state, dev)).filter(([, v]) => v).map(([k]) => (k === 'http' ? 'http (80)' : 'https (443)'))
    : os === 'junos' ? Object.entries(SEC.junos(state, dev)).filter(([, v]) => v).map(([k]) => (k === 'web' ? 'web-management' : 'telnet')) : [];
  const botnet = state.incidents.find((i) => i.kind === 'router_botnet' && i.targetId === dev.id && i.status !== 'resolved');
  const cmds = hardenCmds(state, dev);
  const role = state.isp.term && state.isp.term.dev === dev.id ? 'circuito principal' : 'circuito redundante';
  return (
    <div className={'sec-edge' + (botnet ? ' bad' : hard ? ' ok' : ' warn')}>
      <header>
        <span className="sec-edge-ico">{botnet ? <Bug size={17} /> : hard ? <ShieldCheck size={17} /> : <ShieldOff size={17} />}</span>
        <div><b>{dev.name}</b><small>{DCT.data.equipment[dev.model].name} · {OS_NAME[os] || os} · {role}</small></div>
        <span className={'sec-tag ' + (botnet ? 'bad' : hard ? 'ok' : 'warn')}>{botnet ? 'Invadido' : hard ? 'Gerência fechada' : 'Gerência exposta'}</span>
      </header>
      {botnet ? (
        <p className="ev-desc c-red">Na botnet: dispara ataques e consome o link.{state.security.suspended === botnet.id ? ' A operadora suspendeu o circuito por abuso.' : ' A operadora suspende o circuito ' + U.fmtDuration(Math.max(0, botnet.openedAt + SEC.SUSPEND_AFTER - state.time.hour)) + ' depois da invasão.'} Resolva em Incidentes ou limpe pelo terminal.</p>
      ) : hard ? (
        <p className="ev-desc">Só a rede de gerência alcança os serviços. Telnet, web e API não respondem para a internet.</p>
      ) : (
        <p className="ev-desc">Serviços abertos para a internet: <span className="mono c-amber">{exposed.join(', ') || '—'}</span>. Robôs varrem a internet atrás disso o tempo todo: cedo ou tarde o roteador entra numa botnet.</p>
      )}
      {!hard && cmds && (
        <div className="inc-term">
          <span><b>De graça pelo terminal:</b> <Cmds list={cmds} /></span>
          <button className="btn small" onClick={() => ui.openTerminal(['ssh ' + DCT.term.hostName(dev)])}><SquareTerminal size={13} /> Abrir</button>
        </div>
      )}
      {!hard && !botnet && (
        <div className="sec-edge-go">
          <button className="btn small primary" disabled={state.money < SD.HARDEN_COST} onClick={() => act(SEC.harden(state, dev.id))}><Wrench size={13} /> Técnico remoto · {U.fmtMoney(SD.HARDEN_COST)}</button>
        </div>
      )}
      {botnet && (
        <div className="sec-edge-go">
          <button className="btn small" onClick={() => ui.setView('incidents')}><TriangleAlert size={13} /> Ver em Incidentes</button>
        </div>
      )}
    </div>
  );
}

function AdvisoryCard({ state, adv }) {
  const act = useAct();
  const ui = useUI();
  const SEC = DCT.sim.security;
  const A = SD.advisories[adv.kind];
  const h = state.time.hour;
  const hosts = adv.hosts.map((id) => DCT.sim.infra.deviceById(state, id)).filter(Boolean);
  const st = hosts.map((d) => ({ d, s: SEC.hostStatus(state, adv, d.id), mined: state.incidents.some((i) => i.kind === 'host_compromise' && i.targetId === d.id && i.status !== 'resolved') }));
  const left = st.filter((x) => x.s !== 'patched');
  const exploited = SEC.exploited(state, adv);
  const auto = DCT.sim.research.flag(state, 'autoSoftware');
  const cost = auto ? 0 : SD.PATCH_COST;
  const applyAll = () => {
    let n = 0, last = null;
    for (const x of left) { const r = SEC.patch(state, adv.id, x.d.id, 'support'); last = r; if (r.ok) n++; else break; }
    act(n ? { ok: true, msg: n + ' host(s) atualizado(s).' } : last);
  };
  return (
    <article className={'sec-adv' + (left.length ? (exploited ? ' bad' : ' warn') : ' ok')}>
      <header>
        <span className="sec-edge-ico">{left.length ? <ShieldAlert size={17} /> : <PackageCheck size={17} />}</span>
        <div><b>{adv.id} · {A.name}</b><small>pacote <span className="mono">{A.pkg}</span> · publicado em {U.fmtDate(adv.at, false)}</small></div>
        <span className={'sec-tag ' + (!left.length ? 'ok' : exploited ? 'bad' : 'warn')}>
          {!left.length ? 'Todos corrigidos' : exploited ? 'Exploração ativa' : <><Hourglass size={11} /> exploração em ~{U.fmtDuration(adv.exploitAt - h)}</>}
        </span>
      </header>
      <p className="ev-desc">{A.desc}</p>
      {A.reboot && left.length > 0 && <div className="sec-note"><RotateCcw size={13} /> Exige reiniciar o host: o pacote novo só vale depois do boot. Pelo suporte o host reinicia na hora; ponha-o em manutenção antes (Virtualização) para migrar as VMs sem parada.</div>}
      <div className={'ev-meter' + (left.length && exploited ? ' bad' : '')} style={{ '--c': '#22c55e' }}>
        <div><span>Hosts corrigidos</span><b>{st.length - left.length} / {st.length}</b></div>
        <div className="ev-meter-bar"><i style={{ width: (100 * (st.length - left.length)) / Math.max(1, st.length) + '%' }} /></div>
      </div>
      {left.length > 0 && <ul className="sec-hosts">
        {left.slice().sort((a, b) => b.mined - a.mined).slice(0, 8).map(({ d, s, mined }) => (
          <li key={d.id} className={s}>
            <button className="linkish" onClick={() => ui.select(d.id)}>{d.name}</button>
            <span className={'sec-tag ' + (s === 'patched' ? 'ok' : s === 'reboot' ? 'warn' : exploited ? 'bad' : 'warn')}>
              {s === 'patched' ? 'Corrigido' : s === 'reboot' ? 'Aguardando reboot' : 'Vulnerável'}
            </span>
            {mined && <span className="sec-tag bad"><Bug size={11} /> invadido</span>}
            {s !== 'patched' && (
              <span className="sec-host-act">
                <button className="btn tiny" onClick={() => ui.openTerminal(['ssh ' + DCT.term.hostName(d)])} title={s === 'reboot' ? 'reboot' : 'apt update && apt upgrade'}><SquareTerminal size={11} /> terminal</button>
                <button className="btn tiny" disabled={state.money < cost} onClick={() => act(SEC.patch(state, adv.id, d.id, 'support'))}>{auto ? 'Ansible' : 'Suporte · ' + U.fmtMoney(cost)}</button>
              </span>
            )}
          </li>
        ))}
        {left.length > 8 && <li className="muted small">+ {left.length - 8} host(s) pendente(s)</li>}
      </ul>}
      {left.length > 1 && (
        <div className="sec-edge-go">
          <span className="muted small">{auto ? 'Automação (Ansible): grátis.' : 'Pelo terminal é grátis: apt update → apt upgrade' + (A.reboot ? ' → reboot' : '') + '.'}</span>
          <button className="btn small primary" disabled={state.money < cost * left.length} onClick={applyAll}><PackageCheck size={13} /> Aplicar em {left.length} hosts{cost ? ' · ' + U.fmtMoney(cost * left.length) : ''}</button>
        </div>
      )}
    </article>
  );
}

export default function Security() {
  const { state, snap } = useGame();
  const act = useAct();
  const ui = useUI();
  const SEC = DCT.sim.security;
  const S = SEC.ensure(state);
  const h = state.time.hour;
  const attacks = SEC.attacks(state);
  const edges = SEC.edges(state);
  const exposed = edges.filter((d) => !SEC.isHardened(state, d));
  const pending = SEC.pendingCount(state);
  const plan = SEC.plan(state);
  const passing = U.sum(attacks, (a) => SEC.mitigation(state, a).residualGbps);
  const compromised = state.incidents.filter((i) => (i.kind === 'host_compromise' || i.kind === 'router_botnet') && i.status !== 'resolved');
  const hist = state.incidents.filter((i) => ['ddos', 'router_botnet', 'host_compromise'].includes(i.kind) && i.status === 'resolved').sort((a, b) => b.resolvedAt - a.resolvedAt).slice(0, 15);
  const noLink = state.isp.plan === 'none';
  const edge = edges.find((d) => state.isp.term && d.id === state.isp.term.dev) || edges[0] || null;
  return (
    <div className="view-scroll mk ev sec">
      <h1 className="view-title">Segurança</h1>
      <div className="ct-kpis">
        <div className={'ct-kpi' + (passing > 0 ? ' bad' : attacks.length ? ' warn' : '')}><span><Radar size={13} /> Ataques agora</span><b>{attacks.length}</b><small className={passing > 0 ? 'c-red' : 'muted'}>{attacks.length ? (passing > 0 ? U.fmtNum(passing, 1) + ' Gbps chegando ao link' : 'todos contidos') : 'nenhum em andamento'}</small></div>
        <div className="ct-kpi"><span><ShieldCheck size={13} /> Ataques / mitigados</span><b>{S.stats.attacks}<small> / {S.stats.mitigated}</small></b><small className="muted">desde o início</small></div>
        <div className={'ct-kpi' + (compromised.some((i) => i.kind === 'router_botnet') ? ' bad' : exposed.length ? ' warn' : '')}><span><Router size={13} /> Borda</span><b className="rs-kpi-name">{!edges.length ? '—' : exposed.length ? 'Exposta' : 'Protegida'}</b><small className="muted">{!edges.length ? 'sem roteador de borda' : exposed.length ? exposed.length + ' de ' + edges.length + ' com gerência aberta' : edges.length + ' roteador(es) fechado(s)'}</small></div>
        <div className={'ct-kpi' + (compromised.some((i) => i.kind === 'host_compromise') ? ' bad' : pending ? ' warn' : '')}><span><PackageCheck size={13} /> Patches pendentes</span><b>{pending}</b><small className="muted">{compromised.filter((i) => i.kind === 'host_compromise').length ? compromised.filter((i) => i.kind === 'host_compromise').length + ' host(s) invadido(s)' : S.advisories.length + ' boletim(ns) publicados'}</small></div>
        <div className="ct-kpi"><span><Sparkles size={13} /> Anti-DDoS</span><b className="rs-kpi-name">{plan.name}</b><small className="muted">{plan.monthly ? U.fmtMoney(plan.monthly) + '/mês · até ' + plan.capGbps + ' Gbps' : 'só blackhole e scrubbing avulso'}</small></div>
      </div>

      <section className="mk-panel">
        <h3><Radar size={14} /> Ataques em andamento</h3>
        {attacks.length ? (
          <div className="ev-cards">{attacks.map((a) => <AttackCard key={a.id} state={state} snap={snap} a={a} edge={edge} />)}</div>
        ) : <Empty>Nenhum ataque agora. DDoS chegam sem aviso contra o IP público de um cliente; lojas, bancos e governo são os alvos favoritos. Os primeiros vêm depois de um mês de operação.</Empty>}
      </section>

      {S.blackholes.length > 0 && (
        <section className="mk-panel">
          <h3><Ban size={14} /> Blackholes (RTBH)</h3>
          <ul className="sec-bh">
            {S.blackholes.map((b) => {
              const c = SEC.ipOwner(state, b.ip);
              const live = h >= b.at;
              const atk = b.attack ? state.incidents.find((i) => i.id === b.attack) : null;
              return (
                <li key={b.ip}>
                  <span className="mono">{b.ip}/32</span>
                  <span>{c ? c.client : '—'}</span>
                  <span className="muted small">{b.by === 'portal' ? 'portal da operadora · sai no fim do ataque' : 'roteador de borda · fica até remover'}</span>
                  <span className={'sec-tag ' + (live ? 'bad' : 'warn')}>{live ? 'descartando tráfego' : 'entra em ~1 h'}</span>
                  <span className="muted small">{atk && atk.status === 'resolved' ? 'ataque já acabou' : atk ? 'ataque em andamento' : ''}</span>
                  <button className="btn tiny" onClick={() => act(SEC.removeBlackhole(state, b.ip))}><Trash2 size={11} /> Remover</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="mk-panel">
        <h3><Sparkles size={14} /> Proteção Anti-DDoS da operadora</h3>
        <div className="ev-camps">
          {Object.entries(SD.plans).map(([id, P]) => {
            const on = S.plan === id;
            return (
              <div key={id} className={'ev-camp' + (on ? ' on' : '')} style={{ '--c': PLAN_COLOR[id] }}>
                <header><span className="ev-ico">{id === 'none' ? <ShieldOff size={17} /> : <ShieldCheck size={17} />}</span><div><b>{P.name}</b><small>{P.monthly ? U.fmtMoney(P.monthly) + '/mês' : 'grátis'}</small></div></header>
                <p className="ev-desc">{P.desc}</p>
                <div className="ev-chips">
                  {P.capGbps ? <><span>até {P.capGbps} Gbps</span><span>{P.delay ? 'entra em ~' + P.delay + ' h' : 'desde o 1º minuto'}</span></> : <><span>blackhole grátis</span><span>scrubbing {U.fmtMoney(SD.SCRUB_ONCE)}</span></>}
                </div>
                <div className="ev-camp-go">
                  <button className={'btn small' + (on ? '' : ' primary')} disabled={on || (id !== 'none' && noLink)} onClick={() => act(SEC.setPlan(state, id))}>
                    {on ? <><Check size={13} /> Plano atual</> : id === 'none' ? 'Cancelar proteção' : 'Contratar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mk-panel">
        <h3><Router size={14} /> Borda: gerência dos roteadores</h3>
        {edges.length ? <div className="sec-edges">{edges.map((d) => <EdgeCard key={d.id} state={state} dev={d} />)}</div>
          : <Empty>Nenhum roteador terminando o circuito da operadora. Contrate o link e ligue-o a um roteador (DCIM).</Empty>}
      </section>

      <section className="mk-panel">
        <h3><ShieldAlert size={14} /> Boletins de segurança dos hosts</h3>
        {S.advisories.length ? <div className="sec-advs">{S.advisories.filter((a) => a.hosts.some((id) => DCT.sim.infra.deviceById(state, id))).map((a) => <AdvisoryCard key={a.id} state={state} adv={a} />)}</div>
          : <Empty>Nenhum boletim ainda. A cada um ou dois meses sai uma falha no OpenSSH, no kernel ou no libvirt: atualize os hosts antes que a exploração comece.</Empty>}
      </section>

      <section className="mk-panel">
        <h3><History size={14} /> Histórico</h3>
        {hist.length ? (
          <ul className="ev-hist">
            {hist.map((i) => {
              const Ic = i.kind === 'ddos' ? Radar : i.kind === 'router_botnet' ? Router : Bug;
              const good = i.kind === 'ddos' ? i.mitigated && i.mitigated !== 'partial' : true;
              const text = i.kind === 'ddos'
                ? (i.mitigated === 'rtbh' ? 'Contido com blackhole (o cliente ficou fora durante o ataque)' : i.mitigated === 'scrub' ? 'Limpo no scrubbing avulso' : i.mitigated === 'plan' ? 'Filtrado pelo plano Anti-DDoS' : i.mitigated === 'partial' ? 'Parte passou do limite do plano' : 'Chegou inteiro ao link') + ' · ' + U.fmtDuration(i.resolvedAt - i.openedAt)
                : 'Limpo em ' + U.fmtDuration(i.resolvedAt - i.openedAt) + (i.cost ? ' · ' + U.fmtMoney(i.cost) : ' pelo terminal');
              return (
                <li key={i.id} style={{ '--c': good ? '#22c55e' : '#ef4444' }}>
                  <span className="ev-ico sm"><Ic size={13} /></span>
                  <div><b>{DCT.sim.incidents.title(state, i)}</b><small className="muted">{U.fmtDate(i.openedAt, false)}</small></div>
                  <p className={good ? 'good' : 'bad'}>{text}</p>
                </li>
              );
            })}
          </ul>
        ) : <p className="muted small">Ataques e invasões encerrados ficam aqui, com o desfecho de cada um.</p>}
        {compromised.length > 0 && <button className="btn small" style={{ marginTop: 10 }} onClick={() => ui.setView('incidents')}><TriangleAlert size={13} /> {compromised.length} invasão(ões) em aberto em Incidentes</button>}
      </section>
    </div>
  );
}
