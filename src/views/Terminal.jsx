/**
 * Terminal do NOC: sessões ssh/BMC/console simuladas (DCT.term).
 * A sessão e o histórico ficam no módulo, então trocar de tela não perde nada.
 */
import { useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { EQ } from '../ui/helpers';
import { Panel, Badge } from '../components/common';
import { CategoryIcon } from '../ui/icons';
import { SquareTerminal, KeyRound, Cpu } from 'lucide-react';

const MAX_LINES = 1500;
const term = { state: null, session: null, lines: [], queue: [], listeners: new Set() };

function ensureSession() {
  const st = DCT.engine.state;
  if (term.state !== st || !term.session) {
    term.state = st;
    term.session = DCT.term.newSession();
    term.lines = [
      { t: 'Data Center Tycoon — NOC. Conectado a ' + DCT.term.NOC.name + ' (' + DCT.term.NOC.ip + ').', c: 'hl' },
      { t: 'Digite "help" para ver os comandos, "hosts" para listar os equipamentos. Tab completa, ↑/↓ navega no histórico.', c: 'dim' },
      '',
    ];
  }
  return term.session;
}

/** Enfileira comandos para o terminal executar (usado pelos cartões de incidente). */
export function queueTerminal(cmds) {
  term.queue.push(...[].concat(cmds));
  term.listeners.forEach((f) => f());
}

function runLine(line) {
  const session = ensureSession();
  const state = DCT.engine.state;
  const prompt = DCT.term.prompt(state, session);
  const r = DCT.term.exec(state, session, line);
  if (r.clear) term.lines = [];
  else term.lines.push({ t: prompt + line, c: 'cmd' }, ...r.out);
  if (term.lines.length > MAX_LINES) term.lines.splice(0, term.lines.length - MAX_LINES);
  DCT.engine.refresh();
}

const CHEATS = {
  noc: ['hosts', 'help', 'ping 8.8.8.8', 'alerts', 'incidents'],
  linux: ['help', 'ip -br a', 'df -h', 'free -h', 'virsh list --all', 'pcs status', 'ceph -s', 'ceph osd tree', 'journalctl -p err', 'dmesg | tail -n 20', 'storcli64 /c0 show', 'ipmitool sdr', 'ipmitool sel list', 'exit'],
  bmc: { Dell: ['help', 'getsel', 'getsensorinfo', 'getsysinfo', 'storage get pdisks -o', 'serveraction powerstatus', 'console com2', 'exit'], HPE: ['help', 'show /system1/log1', 'show /system1/sensors', 'power', 'vsp', 'exit'], Lenovo: ['help', 'syshealth summary', 'eventlog', 'temps', 'fans', 'power state', 'console 1', 'exit'], Supermicro: ['help', 'sel list', 'sensors', 'power status', 'sol activate', 'exit'] },
  iosxe: ['?', 'show interfaces status', 'show interfaces status err-disabled', 'show ip interface brief', 'show lldp neighbors', 'show logging', 'show environment all', 'show version', 'conf t', 'exit'],
  nxos: ['?', 'show interface brief', 'show interface status err-disabled', 'show lldp neighbors', 'show logging', 'show environment', 'conf t', 'exit'],
  routeros: ['/interface print', '/log print', '/ip neighbor print', '/ip address print', '/ip route print', '/system health print', '/system resource print', 'quit'],
  junos: ['show interfaces terse', 'show chassis alarms', 'show chassis environment', 'show bgp summary', 'show route', 'show log messages', 'configure', 'exit'],
};
const KIND_LABEL = { noc: 'Jump host do NOC', linux: 'Linux (Ubuntu 24.04 + KVM)', bmc: 'BMC', iosxe: 'Cisco IOS XE', nxos: 'Cisco NX-OS', routeros: 'MikroTik RouterOS 7', junos: 'Juniper Junos' };

export default function Terminal() {
  const { state, snap } = useGame();
  const ui = useUI();
  const [, force] = useState(0);
  const [input, setInput] = useState('');
  const [hIdx, setHIdx] = useState(-1);
  const [options, setOptions] = useState(null);
  const outRef = useRef(null);
  const inRef = useRef(null);
  const session = ensureSession();
  const where = DCT.term.where(state, session);
  const prompt = DCT.term.prompt(state, session);
  const rerender = () => force((n) => n + 1);

  // Comandos vindos de outras telas
  useEffect(() => {
    const flush = () => {
      if (!term.queue.length) return;
      const q = term.queue.splice(0);
      for (const c of q) runLine(c);
      rerender();
    };
    term.listeners.add(flush);
    flush();
    return () => term.listeners.delete(flush);
  }, []);

  useEffect(() => { if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight; }, [term.lines.length, options]);
  useEffect(() => { inRef.current && inRef.current.focus(); }, []);

  const submit = (line) => {
    setOptions(null);
    runLine(line);
    setInput('');
    setHIdx(-1);
    rerender();
  };
  const onKey = (e) => {
    const hist = session.history;
    if (e.key === 'Enter') { e.preventDefault(); submit(input); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const r = DCT.term.complete(state, session, input);
      setInput(r.line);
      setOptions(r.options.length ? r.options : null);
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
      e.preventDefault(); term.lines = []; rerender();
    } else if (e.key === 'c' && e.ctrlKey && !window.getSelection().toString()) {
      e.preventDefault();
      term.lines.push({ t: prompt + input + '^C', c: 'cmd' });
      const top = session.stack[session.stack.length - 1];
      top.pending = null;
      setInput(''); rerender();
    }
  };

  const hosts = DCT.term.hosts(state, snap);
  const softIncs = snap.openIncidents.filter((i) => i.status === 'open' && DCT.sim.incidents.KINDS[i.kind].terminal);
  const cheats = where.kind === 'bmc' ? CHEATS.bmc[EQ[where.dev.model].vendor] : CHEATS[where.kind] || [];
  const goto = (cmds) => {
    // volta ao NOC antes de abrir outra sessão
    session.stack.length = 1;
    for (const c of cmds) runLine(c);
    rerender();
    inRef.current && inRef.current.focus();
  };

  return (
    <div className="view-scroll term-view">
      <div className="view-head">
        <h2 className="view-title"><SquareTerminal size={20} /> Terminal</h2>
        <p className="muted">Acesse servidores, BMCs e equipamentos de rede com comandos reais. Tudo o que aparece vem do estado do data center — e o que você muda aqui muda o jogo.</p>
      </div>
      <div className="term-layout">
        <div className="term-shell" onClick={() => !window.getSelection().toString() && inRef.current && inRef.current.focus()}>
          <div className="term-bar">
            <span className="term-dots"><i /><i /><i /></span>
            <span className="term-title">{where.dev ? (where.kind === 'bmc' ? where.dev.name + ' — BMC' : where.dev.name) + (where.console ? ' (console serial)' : '') : DCT.term.NOC.name}</span>
            <Badge tone={where.kind === 'noc' ? 'gray' : where.kind === 'bmc' ? 'purple' : 'blue'}>{KIND_LABEL[where.kind]}</Badge>
          </div>
          <div className="term-out" ref={outRef}>
            {term.lines.map((l, i) => {
              const o = typeof l === 'string' ? { t: l } : l;
              return <div key={i} className={'tl' + (o.c ? ' t-' + o.c : '')}>{o.t || ' '}</div>;
            })}
            {options && <div className="tl t-dim">{options.join('   ')}</div>}
            <div className="term-input-line">
              <span className="term-prompt">{prompt}</span>
              <input ref={inRef} className="term-input" value={input} spellCheck={false} autoComplete="off" autoCapitalize="off"
                onChange={(e) => { setInput(e.target.value); setOptions(null); }} onKeyDown={onKey} aria-label="Linha de comando" />
            </div>
          </div>
          <div className="term-cheats">
            {cheats.map((c) => <button key={c} className="chip mono" onClick={() => { setInput(c); inRef.current && inRef.current.focus(); }}>{c}</button>)}
          </div>
        </div>

        <div className="term-side">
          {softIncs.length > 0 && (
            <Panel title="Resolva pelo terminal" className="term-incs">
              {softIncs.map((i) => {
                const k = DCT.sim.incidents.KINDS[i.kind];
                const dev = DCT.sim.infra.deviceById(state, i.targetId);
                return (
                  <div key={i.id} className="term-inc">
                    <b>{DCT.sim.incidents.title(state, i)}</b>
                    <span className="muted small">{k.terminal}</span>
                    {dev && <button className="btn small" onClick={() => goto(['ssh ' + DCT.term.hostName(dev)])}>ssh {DCT.term.hostName(dev)}</button>}
                  </div>
                );
              })}
            </Panel>
          )}
          <Panel title="Hosts">
            {!hosts.length && <div className="muted small">Nenhum equipamento instalado.</div>}
            <div className="term-hosts">
              {hosts.map((h) => (
                <div key={h.id} className="term-host">
                  <span className={'dot ' + (h.up ? 't-green' : 't-red')} title={h.up ? 'Responde ao ssh' : 'Inalcançável'} />
                  <CategoryIcon category={h.category} size={13} />
                  <span className="term-host-name">{h.name}</span>
                  <span className="muted mono small">{h.ip}</span>
                  <span className="term-host-btns">
                    <button className="btn tiny" title={'ssh ' + h.name} onClick={() => goto(['ssh ' + (h.category === 'server' ? h.name.toLowerCase() : h.name)])}><KeyRound size={12} /> ssh</button>
                    {h.bmc != null && (
                      <button className={'btn tiny' + (h.bmc ? '' : ' off')} title={h.bmc ? 'Acessar ' + h.bmcName : h.bmcName + ' sem cabo/rede de gerência'} onClick={() => goto(['bmc ' + h.name.toLowerCase()])}><Cpu size={12} /> {h.bmcName}</button>
                    )}
                  </span>
                </div>
              ))}
            </div>
            <button className="btn small ghost" style={{ marginTop: 8 }} onClick={() => ui.setView('dcim')}>Ver no DCIM</button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
