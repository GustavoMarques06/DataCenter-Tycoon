/**
 * Terminal do NOC: sessões ssh/BMC/console simuladas (DCT.term), em abas.
 * As abas, o histórico e a saída ficam no módulo: trocar de tela não perde nada.
 */
import { memo, useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { EQ, deviceStatus } from '../ui/helpers';
import { Panel } from '../components/common';
import EquipmentArt from '../components/EquipmentArt';
import { CategoryIcon } from '../ui/icons';
import {
  SquareTerminal, KeyRound, Cpu, Plus, X, Search, ChevronRight, Palette, Eraser, AArrowUp, AArrowDown,
  Server, TriangleAlert, Monitor, Network, Wrench,
} from 'lucide-react';

const MAX_LINES = 1500;
const MAX_TABS = 8;
const THEMES = [
  { id: 'noc', label: 'NOC' },
  { id: 'phosphor', label: 'Fósforo (CRT)' },
  { id: 'amber', label: 'Âmbar' },
  { id: 'light', label: 'Claro' },
];

const store = { state: null, site: null, bySite: {}, tabs: [], active: 0, seq: 0, queue: [], listeners: new Set(), theme: 'noc', font: 13 };

const welcome = () => [
  { t: 'Data Center Tycoon — NOC. Conectado a ' + DCT.term.NOC.name + ' (' + DCT.term.NOC.ip + ').', c: 'hl' },
  { t: 'Digite "help" para ver os comandos e "hosts" para listar os equipamentos. Tab completa, ↑/↓ navega no histórico, → aceita a sugestão.', c: 'dim' },
  { t: '' },
];

function newTab() {
  const t = { id: ++store.seq, session: DCT.term.newSession(), lines: welcome(), ver: 0, input: '' };
  store.tabs.push(t);
  store.active = t.id;
  return t;
}
/** As abas são de cada site: trocar de site guarda as abas e mostra as do outro. */
function ensure() {
  const st = DCT.engine.state;
  if (store.state !== st) {
    store.state = st;
    store.tabs = [];
    store.bySite = {};
    store.site = st.site;
  }
  if (store.site !== st.site) {
    store.bySite[store.site] = { tabs: store.tabs, active: store.active };
    const saved = store.bySite[st.site];
    store.tabs = saved ? saved.tabs : [];
    store.active = saved ? saved.active : 0;
    store.site = st.site;
  }
  if (!store.tabs.length) newTab();
  return store.tabs.find((t) => t.id === store.active) || store.tabs[0];
}

function runLine(tab, line) {
  const state = DCT.engine.state;
  const prompt = DCT.term.prompt(state, tab.session);
  const r = DCT.term.exec(state, tab.session, line);
  if (r.clear) tab.lines = [];
  else tab.lines.push({ c: 'cmd', p: prompt, t: line }, ...r.out.map((l) => (typeof l === 'string' ? { t: l } : l)));
  if (tab.lines.length > MAX_LINES) tab.lines.splice(0, tab.lines.length - MAX_LINES);
  tab.ver++;
  DCT.engine.refresh();
}

/** Enfileira comandos para o terminal executar (usado pelos cartões de incidente). */
export function queueTerminal(cmds) {
  store.queue.push(...[].concat(cmds));
  store.listeners.forEach((f) => f());
}

/* ---------- apresentação ---------- */

const CHEATS = {
  noc: ['hosts', 'help', 'ping 8.8.8.8', 'alerts', 'incidents'],
  linux: ['help', 'ip -br a', 'df -h', 'free -h', 'virsh list --all', 'pcs status', 'ceph -s', 'ceph osd tree', 'journalctl -p err', 'dmesg | tail -n 20', 'storcli64 /c0 show', 'ipmitool sdr', 'ipmitool sel list', 'nvidia-smi', 'exit'],
  bmc: { Dell: ['help', 'getsel', 'getsensorinfo', 'getsysinfo', 'storage get pdisks -o', 'serveraction powerstatus', 'console com2', 'exit'], HPE: ['help', 'show /system1/log1', 'show /system1/sensors', 'power', 'vsp', 'exit'], Lenovo: ['help', 'syshealth summary', 'eventlog', 'temps', 'fans', 'power state', 'console 1', 'exit'], Supermicro: ['help', 'sel list', 'sensors', 'power status', 'sol activate', 'exit'] },
  iosxe: ['?', 'show interfaces status', 'show interfaces status err-disabled', 'show ip interface brief', 'show lldp neighbors', 'show logging', 'show environment all', 'show version', 'conf t', 'exit'],
  nxos: ['?', 'show interface brief', 'show interface status err-disabled', 'show lldp neighbors', 'show logging', 'show environment', 'conf t', 'exit'],
  windows: ['Get-Help', 'Get-VM', 'Get-PSDrive C', 'Get-Volume', 'Get-PhysicalDisk', 'ipconfig', 'Get-NetAdapter', 'Get-WindowsUpdate', 'Install-WindowsUpdate -AcceptAll', 'Get-Process', 'Get-ScheduledTask', 'systeminfo', 'Restart-Computer -Force', 'exit'],
  routeros: ['/interface print', '/log print', '/ip neighbor print', '/ip address print', '/ip route print', '/system health print', '/system resource print', 'quit'],
  junos: ['show interfaces terse', 'show chassis alarms', 'show chassis environment', 'show bgp summary', 'show route', 'show log messages', 'configure', 'exit'],
};
const KIND_LABEL = { noc: 'Jump host do NOC', linux: 'Linux + KVM', windows: 'Windows Server + Hyper-V', bmc: 'BMC', iosxe: 'Cisco IOS XE', nxos: 'Cisco NX-OS', routeros: 'MikroTik RouterOS 7', junos: 'Juniper Junos' };
const KIND_ICON = { noc: SquareTerminal, linux: Server, windows: Server, bmc: Cpu, iosxe: Network, nxos: Network, routeros: Network, junos: Network };

/** Destaque leve para saídas sem cor própria: IPs, estados bons, ruins e de alerta. */
const HL = /(\b\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?\b)|(\b(?:up|UP|Up|OK|online|Online|running|active|healthy|HEALTH_OK|connected|Optimal|Present|Ok)\b)|(\b(?:down|DOWN|Down|FAILED|Failed|failed|err-disabled|Critical|CRITICAL|crashed|offline|Offline|HEALTH_ERR|Failure|failure|error|ERROR)\b)|(\b(?:degraded|Degraded|DEGRADED|HEALTH_WARN|Warning|WARNING|warning|paused|notconnect|disabled|Rebuild|rebuilding)\b)/g;
const HL_CLS = [null, 'h-ip', 'h-ok', 'h-bad', 'h-warn'];
function highlight(text) {
  if (!text || text.length > 400) return text;
  const out = [];
  let last = 0, m, k = 0;
  HL.lastIndex = 0;
  while ((m = HL.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const g = m.findIndex((x, i) => i > 0 && x != null);
    out.push(<span key={k++} className={HL_CLS[g]}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  if (!out.length) return text;
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Prompt colorido: usuário@host verde, caminho azul (Linux); demais em ciano. */
function Prompt({ p }) {
  const m = p.match(/^(\S+@[^:\s]+):(\S*)([#$] )$/);
  if (m) return <span className="txp"><span className="txp-user">{m[1]}</span>:<span className="txp-path">{m[2]}</span><span className="txp-sym">{m[3]}</span></span>;
  const r = p.match(/^\[(\S+@\S+) (.+)\]([#$] )$/);
  if (r) return <span className="txp">[<span className="txp-user">{r[1]}</span> <span className="txp-path">{r[2]}</span>]<span className="txp-sym">{r[3]}</span></span>;
  const ps = p.match(/^(PS )(.*)(> )$/);
  if (ps) return <span className="txp"><span className="txp-sym">{ps[1]}</span><span className="txp-path">{ps[2]}</span><span className="txp-sym">{ps[3]}</span></span>;
  return <span className="txp txp-other">{p}</span>;
}

const Line = memo(function Line({ l }) {
  if (l.c === 'cmd') return <div className="tl t-cmd"><Prompt p={l.p} />{l.t}</div>;
  // Segmentos coloridos (ls --color, grep --color): [[texto, classe], ...]
  if (l.s) return <div className="tl">{l.s.map((g, i) => (g[1] ? <span key={i} className={'tc-' + g[1]}>{g[0]}</span> : g[0]))}</div>;
  return <div className={'tl' + (l.c ? ' t-' + l.c : '')}>{l.c ? l.t || ' ' : highlight(l.t) || ' '}</div>;
});

// eslint-disable-next-line no-unused-vars
const Output = memo(function Output({ tab, ver }) {
  return tab.lines.map((l, i) => <Line key={i} l={l} />);
});

/* ---------- contexto ---------- */

function crumbs(state, session) {
  return session.stack.map((c) => {
    const dev = c.dev ? DCT.sim.infra.deviceById(state, c.dev) : null;
    if (c.kind === 'noc') return { label: DCT.term.NOC.name, kind: 'noc' };
    if (c.kind === 'bmc') return { label: dev ? dev.name + ' · BMC' : 'BMC', kind: 'bmc' };
    return { label: (dev ? DCT.term.hostName(dev) : '?') + (c.console ? ' · console' : ''), kind: c.kind };
  });
}

function tabTitle(state, tab) {
  const w = DCT.term.where(state, tab.session);
  if (!w.dev) return { label: DCT.term.NOC.name, kind: 'noc' };
  return { label: w.kind === 'bmc' ? w.dev.name + ' BMC' : DCT.term.hostName(w.dev), kind: w.kind };
}

function ContextCard({ state, snap, where, onOpen }) {
  const dev = where.dev;
  if (!dev) {
    const hosts = DCT.term.hosts(state, snap);
    const up = hosts.filter((h) => h.up).length;
    const bmcs = hosts.filter((h) => h.bmc != null);
    return (
      <div className="tx-ctx">
        <div className="tx-ctx-noc"><SquareTerminal size={26} /></div>
        <div className="tx-ctx-body">
          <b>{DCT.term.NOC.name}</b>
          <span className="muted small mono">{DCT.term.NOC.ip} · rede de gerência 10.0.0.0/24</span>
          <div className="tx-ctx-stats">
            <span><i className="dot t-green" />{up}/{hosts.length} hosts respondem</span>
            {bmcs.length > 0 && <span><Cpu size={11} /> {bmcs.filter((h) => h.bmc).length}/{bmcs.length} BMCs</span>}
          </div>
        </div>
      </div>
    );
  }
  const m = EQ[dev.model];
  const st = deviceStatus(state, snap, dev);
  const rack = dev.rackId ? DCT.sim.infra.floorById(state, dev.rackId) : null;
  const ip = DCT.term.primaryIp(state, dev), mg = DCT.term.mgmtIp(state, dev);
  const incs = DCT.sim.incidents.activeOn(state, dev.id).filter((i) => i.status !== 'resolved');
  const os = where.kind === 'bmc' ? (DCT.sim.dcim.interfaces(dev).find((i) => i.mgmt) || {}).name : (EQ[dev.model].category === 'server' ? DCT.sim.hw.osOf(dev.config).name : DCT.term.OS_LABEL[DCT.term.osOf(dev)]);
  return (
    <div className="tx-ctx">
      <div className="tx-ctx-art"><EquipmentArt model={dev.model} config={dev.config} view="front" /></div>
      <div className="tx-ctx-body">
        <b>{dev.name}</b>
        <span className="muted small">{m.name}</span>
        <div className="tx-ctx-stats">
          <span className={'tx-st t-' + st.tone}><i className={'dot t-' + st.tone} />{st.label}</span>
          {os && <span>{where.kind === 'bmc' ? <Cpu size={11} /> : <Monitor size={11} />} {os}</span>}
          {ip && <span className="mono">{ip}</span>}
          {mg && mg !== ip && <span className="mono muted">mgmt {mg}</span>}
          {rack && <span className="muted">{rack.name} · U{dev.u}</span>}
        </div>
        {incs.map((i) => {
          const k = DCT.sim.incidents.KINDS[i.kind];
          return (
            <div key={i.id} className="tx-ctx-inc">
              <TriangleAlert size={12} /> <span>{DCT.sim.incidents.title(state, i)}</span>
              {k.terminal && <small className="muted">{DCT.sim.incidents.terminalHint(state, i)}</small>}
            </div>
          );
        })}
        {m.category === 'server' && where.kind !== 'bmc' && (
          <div className="tx-ctx-btns">
            {DCT.sim.hw.isWindows(dev) && <button className="btn tiny" title={DCT.sim.hw.hasGui(dev) ? 'Área de Trabalho Remota (mstsc)' : 'Server Core: a RDP mostra só o console'} onClick={() => DCT.bus.emit('rdp', dev.id)}><Monitor size={11} /> Área de Trabalho Remota</button>}
            <button className="btn tiny" onClick={() => onOpen(dev.id, 'bmc')}><Cpu size={11} /> Abrir BMC em outra aba</button>
          </div>
        )}
      </div>
    </div>
  );
}

function HostExplorer({ state, snap, openIds, activeDev, onOpen }) {
  const [q, setQ] = useState('');
  const [prob, setProb] = useState(false);
  const hosts = DCT.term.hosts(state, snap);
  const byId = Object.fromEntries(state.devices.map((d) => [d.id, d]));
  const groups = new Map();
  const ql = q.trim().toLowerCase();
  for (const h of hosts) {
    const d = byId[h.id];
    const st = deviceStatus(state, snap, d);
    if (prob && st.tone === 'green') continue;
    if (ql && !(h.name.toLowerCase().includes(ql) || (h.ip || '').includes(ql) || (h.mgmt || '').includes(ql))) continue;
    const rack = DCT.sim.infra.floorById(state, d.rackId);
    const key = rack ? rack.name : '—';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ h, d, st });
  }
  const racks = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  return (
    <Panel title={<><Server size={14} /> Hosts</>} right={<span className="muted small">{hosts.length}</span>} className="tx-hosts-panel">
      <div className="tx-hfilter">
        <label className="tx-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="nome ou IP" /></label>
        <button className={'chip' + (prob ? ' on' : '')} onClick={() => setProb(!prob)}>Com problema</button>
      </div>
      {!hosts.length && <div className="muted small">Nenhum equipamento instalado em rack.</div>}
      <div className="tx-hosts">
        {racks.map(([name, list]) => (
          <div key={name} className="tx-rack">
            <div className="tx-rack-name">{name}</div>
            {list.sort((a, b) => b.d.u - a.d.u).map(({ h, d, st }) => (
              <div key={h.id} className={'tx-host' + (activeDev === h.id ? ' active' : '')} onDoubleClick={() => onOpen(h.id, 'ssh')} title={st.label + ' · duplo clique abre ssh'}>
                <i className={'dot t-' + st.tone} />
                <CategoryIcon category={h.category} size={13} />
                <span className="tx-host-name">{h.name}{openIds.has(h.id) && <i className="tx-open" title="Aberto em uma aba" />}</span>
                <span className="mono small muted tx-host-ip">{h.ip || h.mgmt || ''}</span>
                <span className="tx-host-btns">
                  <button className={'tx-ib' + (h.up ? '' : ' off')} title={'ssh ' + DCT.term.hostName(d) + (h.up ? '' : ' (não responde)')} onClick={() => onOpen(h.id, 'ssh')}><KeyRound size={12} /></button>
                  {h.bmc != null && <button className={'tx-ib' + (h.bmc ? '' : ' off')} title={h.bmc ? 'Acessar ' + h.bmcName : h.bmcName + ' sem cabo/rede de gerência'} onClick={() => onOpen(h.id, 'bmc')}><Cpu size={12} /></button>}
                </span>
              </div>
            ))}
          </div>
        ))}
        {hosts.length > 0 && !racks.length && <div className="muted small">Nada encontrado.</div>}
      </div>
    </Panel>
  );
}

/* ---------- tela ---------- */

export default function Terminal() {
  const { state, snap } = useGame();
  const ui = useUI();
  const [, force] = useState(0);
  const [hIdx, setHIdx] = useState(-1);
  const [options, setOptions] = useState(null);
  const outRef = useRef(null);
  const inRef = useRef(null);
  const tab = ensure();
  const session = tab.session;
  const input = tab.input;
  const where = DCT.term.where(state, session);
  const prompt = DCT.term.prompt(state, session);
  const rerender = () => force((n) => n + 1);
  const setInput = (v) => { tab.input = v; rerender(); };
  const focus = () => inRef.current && inRef.current.focus();

  // Comandos vindos de outras telas: abrem numa aba própria se a atual estiver ocupada.
  useEffect(() => {
    const flush = () => {
      if (!store.queue.length) return;
      const q = store.queue.splice(0);
      let t = ensure();
      if (t.session.stack.length > 1 && store.tabs.length < MAX_TABS) t = newTab();
      for (const c of q) runLine(t, c);
      rerender();
    };
    store.listeners.add(flush);
    flush();
    return () => store.listeners.delete(flush);
  }, []);

  useEffect(() => { if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight; }, [tab.id, tab.ver, options]);
  useEffect(() => { focus(); }, [tab.id]);

  const submit = (line) => {
    setOptions(null);
    runLine(tab, line);
    tab.input = '';
    setHIdx(-1);
    rerender();
  };

  const suggestion = input && !options ? session.history.slice().reverse().find((h) => h.startsWith(input) && h !== input) : null;

  const onKey = (e) => {
    const hist = session.history;
    if (e.key === 'Enter') { e.preventDefault(); submit(input); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const r = DCT.term.complete(state, session, input);
      setInput(r.line);
      setOptions(r.options.length ? r.options : null);
    } else if (e.key === 'ArrowRight' && suggestion && e.target.selectionStart === input.length) {
      e.preventDefault(); setInput(suggestion);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!hist.length) return;
      const i = hIdx < 0 ? hist.length - 1 : Math.max(0, hIdx - 1);
      setHIdx(i); setInput(hist[i]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (hIdx < 0) return;
      const i = hIdx + 1;
      if (i >= hist.length) { setHIdx(-1); setInput(''); } else { setHIdx(i); setInput(hist[i]); }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault(); tab.lines = []; tab.ver++; rerender();
    } else if (e.key === 'c' && e.ctrlKey && !window.getSelection().toString()) {
      e.preventDefault();
      tab.lines.push({ c: 'cmd', p: prompt, t: input + '^C' });
      session.stack[session.stack.length - 1].pending = null;
      tab.ver++; setInput('');
    }
  };

  const pickOption = (o) => {
    const parts = input.split(/\s+/);
    parts[parts.length - 1] = o;
    setInput(parts.join(' ') + ' ');
    setOptions(null);
    focus();
  };

  /** Abre ssh/BMC de um equipamento: reaproveita a aba que já está nele ou a aba do NOC. */
  const openHost = (devId, mode) => {
    const dev = DCT.sim.infra.deviceById(state, devId);
    if (!dev) return;
    const wantBmc = mode === 'bmc';
    const found = store.tabs.find((t) => { const w = DCT.term.where(state, t.session); return w.dev && w.dev.id === devId && (w.kind === 'bmc') === wantBmc; });
    if (found) { store.active = found.id; rerender(); return; }
    let t = tab;
    if (t.session.stack.length > 1) t = store.tabs.length < MAX_TABS ? newTab() : t;
    t.session.stack.length = 1;
    store.active = t.id;
    runLine(t, (wantBmc ? 'bmc ' : 'ssh ') + DCT.term.hostName(dev).toLowerCase());
    rerender();
  };

  const closeTab = (id) => {
    store.tabs = store.tabs.filter((t) => t.id !== id);
    if (!store.tabs.length) newTab();
    else if (store.active === id) store.active = store.tabs[store.tabs.length - 1].id;
    rerender();
  };

  /** Fecha os contextos acima do nível i (como digitar exit até lá). */
  const popTo = (i) => {
    const cr = crumbs(state, session);
    if (i >= session.stack.length - 1) return;
    for (let j = session.stack.length - 1; j > i; j--) tab.lines.push({ t: 'Connection to ' + cr[j].label.replace(/ · .*/, '') + ' closed.', c: 'dim' });
    session.stack.length = i + 1;
    tab.ver++;
    rerender();
    focus();
  };

  const softIncs = snap.openIncidents.filter((i) => i.status === 'open' && DCT.sim.incidents.KINDS[i.kind].terminal);
  const cheats = where.kind === 'bmc' ? CHEATS.bmc[EQ[where.dev.model].vendor] || [] : CHEATS[where.kind] || [];
  const cr = crumbs(state, session);
  const openIds = new Set(store.tabs.map((t) => DCT.term.where(state, t.session).dev).filter(Boolean).map((d) => d.id));
  const setTheme = () => { const i = THEMES.findIndex((t) => t.id === store.theme); store.theme = THEMES[(i + 1) % THEMES.length].id; rerender(); };
  const setFont = (d) => { store.font = Math.max(11, Math.min(17, store.font + d)); rerender(); };

  return (
    <div className="view-scroll tx">
      <h1 className="view-title">Terminal</h1>
      <div className="tx-layout">
        <div className={'tx-shell theme-' + store.theme} style={{ '--tfont': store.font + 'px' }}>
          <div className="tx-tabs">
            {store.tabs.map((t) => {
              const tt = tabTitle(state, t);
              const Ic = KIND_ICON[tt.kind] || SquareTerminal;
              return (
                <div key={t.id} className={'tx-tab k-' + tt.kind + (t.id === tab.id ? ' on' : '')} onClick={() => { store.active = t.id; setOptions(null); rerender(); }}
                  onAuxClick={(e) => { if (e.button === 1) closeTab(t.id); }} title={tt.label}>
                  <Ic size={13} /><span>{tt.label}</span>
                  <button className="tx-tab-x" title="Fechar aba" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}><X size={12} /></button>
                </div>
              );
            })}
            {store.tabs.length < MAX_TABS && <button className="tx-tab-new" title="Nova aba no NOC" onClick={() => { newTab(); rerender(); }}><Plus size={14} /></button>}
            <span className="tx-tools">
              <button title={'Tema: ' + THEMES.find((x) => x.id === store.theme).label} onClick={setTheme}><Palette size={14} /></button>
              <button title="Diminuir fonte" onClick={() => setFont(-1)}><AArrowDown size={15} /></button>
              <button title="Aumentar fonte" onClick={() => setFont(1)}><AArrowUp size={15} /></button>
              <button title="Limpar (Ctrl+L)" onClick={() => { tab.lines = []; tab.ver++; rerender(); focus(); }}><Eraser size={14} /></button>
            </span>
          </div>
          <div className="tx-crumbs">
            {cr.map((c, i) => {
              const Ic = KIND_ICON[c.kind] || SquareTerminal;
              return (
                <span key={i} className="tx-crumb-wrap">
                  {i > 0 && <ChevronRight size={12} className="muted" />}
                  <button className={'tx-crumb k-' + c.kind + (i === cr.length - 1 ? ' cur' : '')} onClick={() => popTo(i)} title={i < cr.length - 1 ? 'Voltar para cá (encerra as sessões abertas depois)' : KIND_LABEL[c.kind]}>
                    <Ic size={12} /> {c.label}
                  </button>
                </span>
              );
            })}
            <span className="tx-kind">{KIND_LABEL[where.kind]}</span>
          </div>
          <div className="tx-out" ref={outRef} onClick={() => !window.getSelection().toString() && focus()}>
            <Output tab={tab} ver={tab.ver} />
            {options && (
              <div className="tx-opts">{options.map((o) => <button key={o} onClick={(e) => { e.stopPropagation(); pickOption(o); }}>{o}</button>)}</div>
            )}
            <div className="tx-input-line">
              <Prompt p={prompt} />
              <div className="tx-edit">
                <span className="tx-mirror" aria-hidden="true"><span className="inv">{input}</span>{suggestion && <span className="ghost">{suggestion.slice(input.length)}</span>}</span>
                <input ref={inRef} className="tx-input" value={input} spellCheck={false} autoComplete="off" autoCapitalize="off"
                  onChange={(e) => { setInput(e.target.value); setOptions(null); setHIdx(-1); }} onKeyDown={onKey} aria-label="Linha de comando" />
              </div>
            </div>
          </div>
          <div className="tx-cheats">
            <span className="tx-cheats-label">Comandos úteis</span>
            {cheats.map((c) => <button key={c} className="tx-cheat" title="Clique para colocar na linha de comando" onClick={() => { setInput(c); setOptions(null); focus(); }}>{c}</button>)}
          </div>
        </div>

        <div className="tx-side">
          <ContextCard state={state} snap={snap} where={where} onOpen={openHost} />
          {softIncs.length > 0 && (
            <Panel title={<><Wrench size={14} /> Resolva pelo terminal</>} right={<span className="muted small">{softIncs.length}</span>} className="tx-incs">
              {softIncs.slice(0, 3).map((i) => {
                const k = DCT.sim.incidents.KINDS[i.kind];
                const dev = DCT.sim.infra.deviceById(state, i.targetId);
                return (
                  <div key={i.id} className="tx-inc">
                    <b>{DCT.sim.incidents.title(state, i)}</b>
                    <span className="muted small">{DCT.sim.incidents.terminalHint(state, i)}</span>
                    {dev && <button className="btn tiny" onClick={() => openHost(dev.id, 'ssh')}><KeyRound size={11} /> ssh {DCT.term.hostName(dev)}</button>}
                  </div>
                );
              })}
              {softIncs.length > 3 && <button className="btn tiny ghost tx-more" onClick={() => ui.setView('incidents')}>+{softIncs.length - 3} na tela de Incidentes</button>}
            </Panel>
          )}
          <HostExplorer state={state} snap={snap} openIds={openIds} activeDev={where.dev && where.dev.id} onOpen={openHost} />
          <button className="btn small ghost" onClick={() => ui.setView('dcim')}>Ver tudo no DCIM</button>
        </div>
      </div>
    </div>
  );
}
