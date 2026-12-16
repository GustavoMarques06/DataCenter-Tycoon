/**
 * Área de Trabalho Remota de um Windows Server 2025 (Desktop Experience).
 *
 * Como no Windows de verdade, as ferramentas gráficas são uma casca sobre o
 * PowerShell: cada botão roda o cmdlet correspondente numa sessão oculta
 * (Stop-Process, Unregister-ScheduledTask, Restart-VM, Dism...). Assim o que se
 * faz pela interface e pelo terminal dá exatamente o mesmo resultado no jogo.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import {
  Activity, AppWindow, ArrowLeft, ArrowRight, ArrowUp, Boxes, Building2, CalendarClock, ChevronDown, ChevronRight, CircleCheck, CircleX, CloudDownload,
  Copy, Cpu, Disc, Eye, File, FileText, Fingerprint, Folder, FolderOpen, Gauge, Globe, HardDrive, House, Info, LayoutDashboard, ListChecks, Lock,
  MemoryStick, Minus, Monitor, Network, Pause, Play, Power, RefreshCw, RotateCcw, Save, ScrollText, Search, Server, Settings, ShieldAlert, ShieldCheck,
  Square, SquareTerminal, Trash2, TriangleAlert, UserRound, Users, Volume2, Wifi, WifiOff, X,
} from 'lucide-react';
import { AppSvg, WinLogoSvg } from './winIcons';

const W = () => DCT.term.win;
const P = () => DCT.term.pwsh;
const vms = () => DCT.sim.vms;
const EQ = DCT.data.equipment;

/* ---------- sessões PowerShell ocultas (uma por host) ---------- */
const SESS = {};
const mkSession = (devId) => ({ stack: [{ kind: 'noc' }, { kind: 'windows', dev: devId, via: 'rdp', user: 'administrator' }], history: [], secs: 0, hour: -1, n: 0 });
function session(devId, key = 'gui') {
  const k = devId + ':' + key;
  const s = SESS[k];
  if (!s || s.stack[s.stack.length - 1].kind !== 'windows') SESS[k] = mkSession(devId);
  return SESS[k];
}
function envOf(devId) {
  const st = DCT.engine.state;
  return DCT.term.makeEnv(st, session(devId), DCT.engine.snap || DCT.sim.snapshot(st), []);
}
/** Roda um comando PowerShell "por baixo" da interface. */
function ps(devId, line) {
  const sess = session(devId);
  const r = DCT.term.exec(DCT.engine.state, sess, line);
  DCT.engine.refresh();
  const out = r.out || [];
  const txt = (l) => (typeof l === 'string' ? l : l.t || '');
  const errIdx = out.findIndex((l) => l && l.c === 'err');
  let error = null;
  if (errIdx >= 0) {
    const msg = [];
    for (let i = errIdx; i < out.length; i++) { const t = txt(out[i]); if (/^At line:/.test(t)) break; msg.push(t); }
    error = msg.join('\n').replace(/^[\w-]+ : /, '');
  }
  return {
    ok: !error, error, out,
    notes: out.filter((l) => l && l.c === 'dim').map(txt).filter((t) => /^\(/.test(t)),
    warns: out.filter((l) => l && l.c === 'warn').map((l) => txt(l).replace(/^WARNING: /, '')),
    closed: sess.stack[sess.stack.length - 1].kind !== 'windows',
  };
}
const q1 = (s) => "'" + String(s).replace(/'/g, "''") + "'";

/* ---------- formatação ---------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const kOf = (h, s) => P().kOf(h, s || 0);
const dShort = (k) => P().dShort(k);
const tShort = (k) => P().tShort(k);
const dt = (k) => dShort(k) + ' ' + P().tLong(k);
const fmtGB = (gb) => (gb >= 1024 ? (gb / 1024).toFixed(1) + ' TB' : gb.toFixed(gb < 10 ? 1 : 0) + ' GB');
const fmtKB = (kb) => (kb >= 1024 * 1024 ? (kb / 1048576).toFixed(1) + ' GB' : kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' K');
const hms = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, x = Math.floor(s % 60); return (d ? d + '.' : '') + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
const hostOf = (dev) => DCT.term.hostName(dev).toUpperCase();

/* ---------- apps ---------- */
const APPS = {
  sm: { title: 'Server Manager', icon: LayoutDashboard, bg: '#2b5797', w: 980, h: 600 },
  hv: { title: 'Hyper-V Manager', icon: Boxes, bg: '#4b5c74', w: 1000, h: 600 },
  tm: { title: 'Task Manager', icon: Activity, bg: '#1b7f4f', w: 860, h: 560 },
  ts: { title: 'Task Scheduler', icon: CalendarClock, bg: '#6b4ea0', w: 1000, h: 580 },
  ev: { title: 'Event Viewer', icon: ScrollText, bg: '#a0522d', w: 1000, h: 600 },
  fe: { title: 'File Explorer', icon: Folder, bg: '#d9a520', w: 900, h: 560 },
  sec: { title: 'Windows Security', icon: ShieldCheck, bg: '#0f6cbd', w: 860, h: 560 },
  wu: { title: 'Settings', icon: Settings, bg: '#555c66', w: 860, h: 560 },
  ps: { title: 'Administrator: Windows PowerShell', icon: SquareTerminal, bg: '#012456', w: 820, h: 480 },
  np: { title: 'Notepad', icon: FileText, bg: '#3b7dd8', w: 640, h: 440 },
  vmc: { title: 'Virtual Machine Connection', icon: Monitor, bg: '#4b5c74', w: 760, h: 520 },
};
const PINNED = ['sm', 'fe', 'ps', 'tm', 'hv'];
const START = ['sm', 'hv', 'tm', 'ts', 'ev', 'fe', 'sec', 'wu', 'ps'];

/** Dicas do NOC (só do jogo, em português) para os incidentes deste host. */
const GUI_HINT = {
  host_compromise: 'Gerenciador de Tarefas → Detalhes → xmrig.exe → Finalizar tarefa · Agendador de Tarefas → a tarefa "MicrosoftEdgeUpdate…" na raiz da biblioteca → Excluir · Segurança do Windows: ligue a proteção e tire a exclusão',
  vm_crash: 'Hyper-V Manager → a VM está Off (Conectar mostra a tela azul do convidado) → Start ou Reset',
  disk_full: 'Explorador de Arquivos → Este Computador → C: → Propriedades → Limpeza de Disco → Limpar arquivos do sistema → Limpeza do Windows Update · depois Hyper-V Manager → Resume',
  gpu_failure: 'GPU caída do barramento: veja o Visualizador de Eventos (nvlddmkm, Xid 79); costuma exigir troca da placa',
};

function Icon({ app, size = 16 }) {
  return <AppSvg app={app} size={size + 4} />;
}
function WinLogo({ size = 18 }) {
  return <WinLogoSvg size={size} />;
}

/* ---------- janela ---------- */
function Win({ w, focused, onFocus, onClose, onMin, onMax, onMove, children, title, menu }) {
  const drag = useRef(null);
  const down = (e) => {
    if (e.button !== 0 || w.max) return;
    onFocus();
    drag.current = { x: e.clientX - w.x, y: e.clientY - w.y };
    const mv = (ev) => onMove(Math.max(-w.w + 120, ev.clientX - drag.current.x), Math.max(0, ev.clientY - drag.current.y));
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };
  const style = w.max ? { left: 0, top: 0, right: 0, bottom: 0, zIndex: w.z } : { left: w.x, top: w.y, width: w.w, height: w.h, zIndex: w.z };
  return (
    <div className={'wd-win app-' + w.app + (focused ? ' focus' : '') + (w.max ? ' max' : '')} style={{ ...style, display: w.min ? 'none' : undefined }} onPointerDown={onFocus}>
      <div className="wd-title" onPointerDown={down} onDoubleClick={onMax}>
        <Icon app={w.app} size={12} />
        <span className="wd-title-t">{title || APPS[w.app].title}</span>
        <button className="wd-tb" onClick={(e) => { e.stopPropagation(); onMin(); }} title="Minimize"><Minus size={14} /></button>
        <button className="wd-tb" onClick={(e) => { e.stopPropagation(); onMax(); }} title={w.max ? 'Restore Down' : 'Maximize'}>{w.max ? <Copy size={12} /> : <Square size={12} />}</button>
        <button className="wd-tb close" onClick={(e) => { e.stopPropagation(); onClose(); }} title="Close"><X size={15} /></button>
      </div>
      {menu && <div className="wd-menubar">{menu.map((m) => <span key={m}>{m}</span>)}</div>}
      <div className="wd-body">{children}</div>
    </div>
  );
}

/* ---------- caixa de diálogo ---------- */
function Dialog({ d, onClose }) {
  const I = d.icon === 'error' ? CircleX : d.icon === 'warn' ? TriangleAlert : d.icon === 'question' ? Info : Info;
  return (
    <div className="wd-modal-back">
      <div className="wd-dialog">
        <div className="wd-title"><span className="wd-title-t">{d.title}</span><button className="wd-tb close" onClick={onClose}><X size={15} /></button></div>
        <div className="wd-dialog-body">
          <I size={34} className={'wd-dlg-ico ' + (d.icon || 'info')} />
          <div className="wd-dialog-text">{String(d.text).split('\n').map((t, i) => <p key={i}>{t}</p>)}{d.extra}</div>
        </div>
        <div className="wd-dialog-btns">
          {(d.buttons || [{ label: 'OK', primary: true }]).map((b) => (
            <button key={b.label} className={'wd-btn' + (b.primary ? ' primary' : '')} onClick={() => { onClose(); if (b.onClick) b.onClick(); }}>{b.label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* =====================================================================
   Área de trabalho
   ===================================================================== */
export default function WinDesktop({ devId, onClose }) {
  const { state, snap } = useGame();
  const dev = DCT.sim.infra.deviceById(state, devId);
  const [wins, setWins] = useState([]);
  const [focus, setFocus] = useState(null);
  const [start, setStart] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [phase, setPhase] = useState('logon');
  const [ended, setEnded] = useState(null);
  const zRef = useRef(10);
  const core = dev && !DCT.sim.hw.hasGui(dev);

  const reachable = dev && DCT.term.hostUp(state, snap, dev) && DCT.term.reach(state, snap, { dev, target: 'host', ip: DCT.term.primaryIp(state, dev) }).ok;

  const open = (app, props = {}) => {
    setStart(false);
    setWins((ws) => {
      const ex = props.key ? ws.find((w) => w.key === props.key) : !props.multi && ws.find((w) => w.app === app);
      const z = ++zRef.current;
      if (ex) { setFocus(ex.id); return ws.map((w) => (w.id === ex.id ? { ...w, min: false, z } : w)); }
      const id = app + ':' + z;
      const a = APPS[app];
      const n = ws.length;
      setFocus(id);
      return [...ws, { id, app, key: props.key, props, x: 60 + (n % 6) * 34, y: 30 + (n % 6) * 26, w: props.w || a.w, h: props.h || a.h, z, max: !!props.max }];
    });
  };
  const upd = (id, f) => setWins((ws) => ws.map((w) => (w.id === id ? { ...w, ...f(w) } : w)));
  const close = (id) => setWins((ws) => ws.filter((w) => w.id !== id));
  const toFront = (id) => { if (focus === id) return; const z = ++zRef.current; setFocus(id); upd(id, () => ({ z, min: false })); };

  const notify = (t, kind) => {
    const id = Math.random();
    setToasts((ts) => [...ts.slice(-2), { id, t, kind }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 7000);
  };
  /** Roda um cmdlet e trata erro/aviso/fim de sessão como a interface do Windows. */
  const run = (line, errTitle, okMsg) => {
    const r = ps(devId, line);
    for (const n of r.notes) notify(n.replace(/^\(|\)$/g, ''), 'noc');
    if (r.closed) { setEnded(/Restart|shutdown \/r/i.test(line) ? 'restart' : 'off'); return r; }
    if (!r.ok) setDialog({ title: errTitle || 'Error', icon: 'error', text: r.error });
    else if (r.warns.length) setDialog({ title: errTitle || 'Warning', icon: 'warn', text: r.warns.join('\n') });
    else if (okMsg) notify(okMsg);
    return r;
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setPhase('desk');
      if (core) open('ps', { max: false, w: 760, h: 470, core: true });
      else open('sm', { max: false });
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') setStart(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (!dev) return null;
  const env = envOf(devId);
  const now = env.now();
  const incs = state.incidents.filter((i) => i.status === 'open' && i.targetId === devId && GUI_HINT[i.kind]);
  const pendingKb = reachable ? W().pendingKbs(env).length : 0;
  const mp = reachable ? W().mp(env) : { rtOff: false, excl: [] };
  const secBad = mp.rtOff || !!W().minerAlive(state, dev);
  const inet = snap && snap.net.internetUp;

  const ctx = { devId, dev, state, snap, env, open, run, setDialog, notify, core };
  const disconnected = !reachable || ended;

  return (
    <div className="rdp-back" onPointerDown={(e) => { if (e.target === e.currentTarget) setStart(false); }}>
      <div className="rdp-frame">
        <div className="rdp-bar">
          <Monitor size={14} />
          <span>{hostOf(dev).toLowerCase()} - Remote Desktop Connection</span>
          <span className="rdp-sp" />
          <span className="rdp-meta">{DCT.sim.hw.osOf(dev.config).name} · {core ? 'Server Core' : 'Desktop Experience'} · {DCT.term.primaryIp(state, dev) || '-'}</span>
          <button className="rdp-x" onClick={onClose} title="Desconectar"><X size={16} /></button>
        </div>
        {incs.length > 0 && !core && (
          <div className="rdp-hint">
            <b>NOC</b>
            <span>{DCT.sim.incidents.title(state, incs[0])}: {GUI_HINT[incs[0].kind]}</span>
          </div>
        )}
        <div className={'wd-screen' + (core ? ' core' : '')}>
          {phase === 'logon' && !disconnected && (
            <div className="wd-logon"><div className="wd-spinner" /><span>Welcome</span></div>
          )}
          {phase === 'desk' && !disconnected && (
            <>
              {!core && (
                <div className="wd-icons">
                  <button className="wd-dicon" onDoubleClick={() => open('fe', { path: 'shell:recycle', key: 'fe' })}><AppSvg app="bin" size={38} /><span>Recycle Bin</span></button>
                  <button className="wd-dicon" onDoubleClick={() => open('fe', { key: 'fe' })}><AppSvg app="pc" size={38} /><span>This PC</span></button>
                </div>
              )}
              {!core && (
                <div className="wd-wm">
                  <b>{DCT.sim.hw.osOf(dev.config).name.replace('Windows', 'Windows')}</b>
                  <span>Build 26100.{W().UBR(dev)}</span>
                </div>
              )}
              {wins.map((w) => {
                const App = APP_COMP[w.app];
                const title = w.app === 'np' ? (w.props.name || 'Untitled') + ' - Notepad' : w.app === 'vmc' ? hostOf(dev) + ' on ' + w.props.vm + ' - Virtual Machine Connection' : w.app === 'ps' && w.props.core ? 'Administrator: C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\powershell.exe' : null;
                return (
                  <Win key={w.id} w={w} focused={focus === w.id} title={title} menu={MENUS[w.app]}
                    onFocus={() => toFront(w.id)} onClose={() => close(w.id)} onMin={() => upd(w.id, () => ({ min: true }))} onMax={() => upd(w.id, (x) => ({ max: !x.max }))}
                    onMove={(x, y) => upd(w.id, () => ({ x, y }))}>
                    <App ctx={ctx} win={w} close={() => close(w.id)} />
                  </Win>
                );
              })}
              {core && !wins.length && (
                <button className="wd-core-empty" onClick={() => open('ps', { w: 760, h: 470, core: true })}>(a janela do console foi fechada — no Server Core não há área de trabalho. Clique para abrir o PowerShell de novo)</button>
              )}
              {!core && start && <StartMenu ctx={ctx} onPower={(how) => { setStart(false); setDialog({ title: 'Shut Down Windows', icon: 'question', text: how === 'restart' ? 'Restart this server? All Hyper-V virtual machines on it will stop until it comes back (~1 hour).' : 'Shut down this server? It will stay off until powered on from the BMC.', buttons: [{ label: how === 'restart' ? 'Restart' : 'Shut down', primary: true, onClick: () => run(how === 'restart' ? 'Restart-Computer -Force' : 'Stop-Computer -Force') }, { label: 'Cancel' }] }); }} />}
              {!core && (
                <div className="wd-taskbar">
                  <button className={'wd-start' + (start ? ' on' : '')} onClick={() => setStart((s) => !s)} title="Start"><WinLogo /></button>
                  <div className="wd-search"><Search size={14} /><span>Search</span></div>
                  {[...new Set([...PINNED, ...wins.map((w) => w.app)])].map((a) => {
                    const ws = wins.filter((w) => w.app === a);
                    const act = ws.some((w) => w.id === focus && !w.min);
                    return (
                      <button key={a} className={'wd-tbi' + (ws.length ? ' run' : '') + (act ? ' act' : '')} title={APPS[a].title}
                        onClick={() => { if (!ws.length) open(a); else if (act) upd(ws[ws.length - 1].id, () => ({ min: true })); else toFront(ws[ws.length - 1].id); }}>
                        <Icon app={a} size={20} />
                      </button>
                    );
                  })}
                  <span className="wd-sp" />
                  <div className="wd-tray">
                    {secBad && <button className="wd-trayi bad" title="Windows Security: actions needed" onClick={() => open('sec')}><ShieldAlert size={15} /></button>}
                    {pendingKb > 0 && <button className="wd-trayi" title="Windows Update: updates available" onClick={() => open('wu')}><RefreshCw size={14} /></button>}
                    <span className="wd-trayi" title={inet ? 'dc.local — Internet access' : 'No Internet'}>{inet ? <Wifi size={15} /> : <WifiOff size={15} />}</span>
                    <span className="wd-trayi"><Volume2 size={15} /></span>
                    <div className="wd-clock"><span>{tShort(now)}</span><span>{dShort(now)}</span></div>
                  </div>
                </div>
              )}
              <div className="wd-toasts">
                {toasts.map((t) => (
                  <div key={t.id} className={'wd-toast' + (t.kind === 'noc' ? ' noc' : '')}>
                    {t.kind === 'noc' ? <b>Dica do NOC</b> : <b>{hostOf(dev)}</b>}
                    <span>{t.t}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {dialog && !disconnected && <Dialog d={dialog} onClose={() => setDialog(null)} />}
          {disconnected && (
            <div className="wd-modal-back solid">
              <div className="wd-dialog">
                <div className="wd-title"><span className="wd-title-t">Remote Desktop Connection</span></div>
                <div className="wd-dialog-body">
                  <Info size={34} className="wd-dlg-ico info" />
                  <div className="wd-dialog-text">
                    {ended === 'restart' ? <p>Your Remote Desktop Services session has ended. The remote computer is restarting.</p>
                      : ended === 'off' ? <p>Your Remote Desktop Services session has ended. The remote computer was shut down.</p>
                        : <><p>Remote Desktop can&apos;t connect to the remote computer for one of these reasons:</p><p>1) Remote access to the server is not enabled<br />2) The remote computer is turned off<br />3) The remote computer is not available on the network</p></>}
                    <p className="muted-note">(o servidor está fora do ar ou sem rede. Veja o BMC ou o DCIM)</p>
                  </div>
                </div>
                <div className="wd-dialog-btns"><button className="wd-btn primary" onClick={onClose}>OK</button></div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const MENUS = { hv: ['File', 'Action', 'View', 'Help'], ts: ['File', 'Action', 'View', 'Help'], ev: ['File', 'Action', 'View', 'Help'], np: ['File', 'Edit', 'View'], vmc: ['File', 'Action', 'Media', 'View', 'Help'] };

function StartMenu({ ctx, onPower }) {
  return (
    <div className="wd-startmenu" onPointerDown={(e) => e.stopPropagation()}>
      <div className="wd-sm-search"><Search size={14} /> Type here to search</div>
      <b className="wd-sm-h">Pinned</b>
      <div className="wd-sm-grid">
        {START.map((a) => (
          <button key={a} onClick={() => ctx.open(a)}><Icon app={a} size={28} /><span>{APPS[a].title.replace('Administrator: ', '')}</span></button>
        ))}
      </div>
      <div className="wd-sm-foot">
        <span className="wd-sm-user"><UserRound size={16} /> Administrator</span>
        <span className="wd-sp" />
        <button title="Restart" onClick={() => onPower('restart')}><RotateCcw size={15} /></button>
        <button title="Shut down" onClick={() => onPower('off')}><Power size={15} /></button>
      </div>
    </div>
  );
}

/* =====================================================================
   Tabela genérica (estilo ListView do Windows)
   ===================================================================== */
function LV({ cols, rows, sel, onSel, onOpen, rowCls, empty }) {
  return (
    <div className="wd-lv">
      <table style={{ minWidth: cols.reduce((a, c) => a + (c[2] || 200), 0) }}>
        <thead><tr>{cols.map((c) => <th key={c[0]} style={{ width: c[2], textAlign: c[3] || 'left' }}>{c[0]}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key || i} className={(sel === (r.key || i) ? 'sel ' : '') + (rowCls ? rowCls(r) || '' : '')} onClick={() => onSel && onSel(r.key || i)} onDoubleClick={() => onOpen && onOpen(r)}>
              {cols.map((c) => <td key={c[0]} style={{ textAlign: c[3] || 'left' }}>{c[1](r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && empty && <div className="wd-lv-empty">{empty}</div>}
    </div>
  );
}
function Actions({ title, items }) {
  return (
    <div className="wd-actions">
      <div className="wd-actions-h">Actions</div>
      {title && <div className="wd-actions-g">{title}</div>}
      {items.filter(Boolean).map((it) => (it === '-' ? <hr key={Math.random()} /> : (
        <button key={it.label} disabled={it.disabled} onClick={it.onClick}>{it.icon ? <it.icon size={13} /> : <span className="wd-ai-sp" />}{it.label}</button>
      )))}
    </div>
  );
}
const Lvl = ({ l }) => {
  if (l === 'Critical' || l === 'Error' || l === 'Audit Failure') return <span className="wd-lvl err"><CircleX size={13} />{l === 'Audit Failure' ? '' : l}</span>;
  if (l === 'Warning') return <span className="wd-lvl warn"><TriangleAlert size={13} />Warning</span>;
  if (l === 'Audit Success') return <span className="wd-lvl"><Lock size={12} /></span>;
  return <span className="wd-lvl info"><Info size={13} />Information</span>;
};

/* =====================================================================
   Server Manager
   ===================================================================== */
function ServerManager({ ctx }) {
  const { env, dev, state, open } = ctx;
  const [page, setPage] = useState('dash');
  const [tools, setTools] = useState(false);
  const evs = W().events(env);
  const recent = evs.filter((e) => state.time.hour - e.h < 24 && ['Critical', 'Error', 'Warning'].includes(e.lvl));
  const svcs = W().services(env);
  const stopped = svcs.filter((s) => s.start === 'Automatic' && !s.run);
  const procs = W().procs(env);
  const cpu = cpuTotal(procs);
  const u = DCT.term.linux.diskUsage(state, dev);
  const mp = W().mp(env);
  const pend = W().pendingKbs(env);
  const ip = DCT.term.primaryIp(state, dev);
  const sp = DCT.sim.hw.specs(dev);
  const cpuM = DCT.data.hw.cpus[dev.config.cpu];
  const tile = (name, count, rows) => (
    <div className="sm-tile">
      <div className="sm-tile-h"><b>{name}</b><span>{count}</span></div>
      {rows.map(([k, n, link]) => <button key={k} className={'sm-row' + (n ? ' bad' : '')} onClick={link}>{n ? <span className="sm-badge">{n}</span> : <span className="sm-ok" />}{k}</button>)}
    </div>
  );
  const nav = [['dash', 'Dashboard', LayoutDashboard], ['local', 'Local Server', Server], ['all', 'All Servers', Building2], ['files', 'File and Storage Services', HardDrive], ['hv', 'Hyper-V', Boxes]];
  const evRows = recent.slice(0, 9);
  return (
    <div className="sm">
      <div className="sm-head">
        <span className="sm-crumb">Server Manager <ChevronRight size={14} /> {nav.find((n) => n[0] === page)[1]}</span>
        <span className="wd-sp" />
        <RefreshCw size={14} />
        <span className="sm-flag" title="Notifications">{stopped.length + (mp.rtOff ? 1 : 0) ? <TriangleAlert size={15} /> : null}</span>
        <span className="sm-menu">Manage</span>
        <span className="sm-menu" onClick={() => setTools((t) => !t)}>Tools</span>
        <span className="sm-menu">View</span>
        <span className="sm-menu">Help</span>
        {tools && (
          <div className="sm-tools" onMouseLeave={() => setTools(false)}>
            {[['Computer Management', null], ['Disk Cleanup', () => open('fe', { key: 'fe', cleanup: true })], ['Event Viewer', () => open('ev')], ['Hyper-V Manager', () => open('hv')], ['Services', () => open('tm', { tab: 'svc', key: 'tm' })], ['Task Scheduler', () => open('ts')], ['Windows PowerShell', () => open('ps')], ['Windows Security', () => open('sec')]].map(([n, f]) => (
              <button key={n} disabled={!f} onClick={() => { setTools(false); f && f(); }}>{n}</button>
            ))}
          </div>
        )}
      </div>
      <div className="sm-main">
        <div className="sm-nav">{nav.map(([id, label, I]) => <button key={id} className={page === id ? 'on' : ''} onClick={() => setPage(id)}><I size={15} />{label}</button>)}</div>
        <div className="sm-page">
          {page === 'dash' && (
            <>
              <div className="sm-welcome">
                <h3>WELCOME TO SERVER MANAGER</h3>
                <div className="sm-qs"><span className="sm-qs-n">1</span><a onClick={() => setPage('local')}>Configure this local server</a></div>
                <div className="sm-qs"><span className="sm-qs-n">2</span><a>Add roles and features</a></div>
                <div className="sm-qs"><span className="sm-qs-n">3</span><a>Add other servers to manage</a></div>
              </div>
              <h4 className="sm-sec">ROLES AND SERVER GROUPS <small>Roles: 2 | Server groups: 1 | Servers total: 1</small></h4>
              <div className="sm-tiles">
                {tile('File and Storage Services', 1, [['Manageability', 0], ['Events', u.full ? 1 : 0, () => setPage('files')], ['Services', 0], ['Performance', 0], ['BPA results', 0]])}
                {tile('Hyper-V', 1, [['Manageability', 0], ['Events', evs.filter((e) => /Hyper-V/.test(e.src) && state.time.hour - e.h < 24 && e.lvl !== 'Information').length, () => setPage('hv')], ['Services', svcs.filter((s) => s.flag === 'hv' && !s.run).length], ['Performance', 0], ['BPA results', 0]])}
                {tile('Local Server', 1, [['Manageability', 0], ['Events', recent.length, () => setPage('local')], ['Services', stopped.length, () => open('tm', { tab: 'svc', key: 'tm' })], ['Performance', cpu > 90 ? 1 : 0, () => open('tm', { tab: 'perf', key: 'tm' })], ['BPA results', 0]])}
                {tile('All Servers', 1, [['Manageability', 0], ['Events', recent.length, () => setPage('all')], ['Services', stopped.length], ['Performance', cpu > 90 ? 1 : 0], ['BPA results', 0]])}
              </div>
            </>
          )}
          {page === 'local' && (
            <>
              <h4 className="sm-sec">PROPERTIES <small>For {hostOf(dev)}</small></h4>
              <div className="sm-props">
                <div>
                  {[['Computer name', hostOf(dev)], ['Domain', 'dc.local'], [], ['Microsoft Defender Firewall', 'Domain: On'], ['Remote management', 'Enabled'], ['Remote Desktop', 'Enabled'], ['NIC Teaming', 'Enabled'], ['vEthernet (External)', ip ? ip + ', IPv6 enabled' : 'IPv4 address assigned by DHCP, IPv6 enabled'], [], ['Operating system version', DCT.sim.hw.osOf(dev.config).name.replace('Windows', 'Microsoft Windows')], ['Hardware information', (EQ[dev.model].vendor === 'Dell' ? 'Dell Inc. ' : EQ[dev.model].vendor + ' ') + EQ[dev.model].name]].map(([k, v], i) => (k ? <div key={k} className="sm-p"><span>{k}</span><a>{v}</a></div> : <div key={'s' + i} className="sm-p-sp" />))}
                </div>
                <div>
                  {[['Last installed updates', dt(kOf(W().hotfixes(env).slice(-1)[0].at, 1200))], ['Windows Update', pend.length ? pend.length + ' updates available' : 'Download updates only, using Windows Update', () => open('wu'), pend.length], ['Last checked for updates', 'Today at ' + tShort(kOf(Math.max(0, state.time.hour - 3)))], [], ['Microsoft Defender Antivirus', mp.rtOff ? 'Real-Time Protection: Off' : 'Real-Time Protection: On', () => open('sec'), mp.rtOff], ['Feedback & Diagnostics', 'Settings'], ['IE Enhanced Security Configuration', 'On'], ['Time zone', '(UTC-03:00) Brasilia'], ['Product ID', '00454-60000-00001-AA' + String(DCT.term.hash('pid' + dev.id) % 1000).padStart(3, '0') + ' (activated)'], [], ['Processors', dev.config.cpuCount + ' x ' + cpuM.name], ['Installed memory (RAM)', sp.ramGB + ' GB'], ['Total disk space', Math.round(u.rootGB) + ' GB']].map(([k, v, f, bad], i) => (k ? <div key={k} className="sm-p"><span>{k}</span><a className={bad ? 'bad' : ''} onClick={f}>{v}</a></div> : <div key={'s' + i} className="sm-p-sp" />))}
                </div>
              </div>
              <h4 className="sm-sec">EVENTS <small>All events | {evRows.length} total</small></h4>
              <LV cols={[['Server Name', () => hostOf(dev), 110], ['ID', (e) => e.id, 60], ['Severity', (e) => <Lvl l={e.lvl} />, 110], ['Source', (e) => e.src.replace(/^Microsoft-Windows-/, ''), 200], ['Log', (e) => e.log.replace(/^Microsoft-Windows-/, ''), 150], ['Date and Time', (e) => dt(kOf(e.h, e.s)), 170]]} rows={evRows} onOpen={() => open('ev')} empty="No events found." />
              <h4 className="sm-sec">SERVICES <small>All services | {svcs.length} total</small></h4>
              <LV cols={[['Server Name', () => hostOf(dev), 110], ['Display Name', (s) => s.disp], ['Service Name', (s) => s.name, 150], ['Status', (s) => (s.run ? 'Running' : 'Stopped'), 80], ['Start Type', (s) => s.start, 90]]} rows={[...stopped, ...svcs.filter((s) => !stopped.includes(s))].slice(0, 8)} rowCls={(s) => (stopped.includes(s) ? 'warn' : '')} />
            </>
          )}
          {page === 'all' && (
            <>
              <h4 className="sm-sec">SERVERS <small>All servers | 1 total</small></h4>
              <LV cols={[['Server Name', () => hostOf(dev), 130], ['IPv4 Address', () => ip || '-', 120], ['Manageability', () => 'Online - Performance counters not started', 300], ['Last Update', () => dt(now0(env)), 170], ['Windows Activation', () => '00454-60000-00001-AA (Activated)']]} rows={[{}]} />
              <h4 className="sm-sec">EVENTS</h4>
              <LV cols={[['ID', (e) => e.id, 60], ['Severity', (e) => <Lvl l={e.lvl} />, 110], ['Source', (e) => e.src.replace(/^Microsoft-Windows-/, ''), 220], ['Log', (e) => e.log, 160], ['Date and Time', (e) => dt(kOf(e.h, e.s))]]} rows={evRows} empty="No events found." />
            </>
          )}
          {page === 'files' && (
            <>
              <h4 className="sm-sec">VOLUMES <small>All volumes | 1 total</small></h4>
              <LV cols={[['Volume', () => 'C:', 70], ['Status', () => (u.full ? 'Warning' : 'Fixed'), 80], ['Provisioning', () => 'Fixed', 90], ['Capacity', () => fmtGB(u.rootGB), 90], ['Free Space', () => fmtGB(Math.max(0, u.rootGB - u.used)), 90], ['Percent Used', () => <span className="sm-bar"><i style={{ width: Math.min(100, (u.used / u.rootGB) * 100) + '%' }} className={u.full ? 'bad' : ''} />{Math.round((u.used / u.rootGB) * 100)}%</span>, 160], ['File System', () => 'NTFS']]} rows={[{}]} rowCls={() => (u.full ? 'bad' : '')} />
              {u.full && <p className="sm-warn"><TriangleAlert size={14} /> Volume C: is out of space. Hyper-V paused the virtual machines stored on it. <a onClick={() => open('fe', { key: 'fe', cleanup: true })}>Run Disk Cleanup</a></p>}
              <h4 className="sm-sec">DISKS</h4>
              <LV cols={[['Number', () => 0, 70], ['Virtual Disk', () => '', 100], ['Status', () => 'Online', 80], ['Capacity', () => fmtGB(sp.storageGB), 90], ['Unallocated', () => '0.00 B', 90], ['Partition', () => 'GPT', 70], ['Read Only', () => '', 70], ['Clustered', () => '', 70], ['Subsystem', () => '', 80], ['Bus Type', () => 'RAID', 70], ['Name', () => W().vdHealth ? 'PERC / MegaRAID Virtual Disk' : '']]} rows={[{}]} />
            </>
          )}
          {page === 'hv' && (
            <>
              <h4 className="sm-sec">SERVERS <small>All servers | 1 total</small></h4>
              <LV cols={[['Server Name', () => hostOf(dev), 130], ['IPv4 Address', () => ip || '-', 120], ['Manageability', () => 'Online', 120], ['Virtual machines', () => vms().ofHost(state, dev.id).length]]} rows={[{}]} onOpen={() => open('hv')} />
              <p className="sm-link"><a onClick={() => open('hv')}>Open Hyper-V Manager</a></p>
              <h4 className="sm-sec">EVENTS</h4>
              <LV cols={[['ID', (e) => e.id, 60], ['Severity', (e) => <Lvl l={e.lvl} />, 110], ['Source', (e) => e.src.replace(/^Microsoft-Windows-/, ''), 220], ['Date and Time', (e) => dt(kOf(e.h, e.s))]]} rows={evs.filter((e) => /Hyper-V/.test(e.src)).slice(0, 10)} empty="No events found." />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
const now0 = (env) => env.now();

/* =====================================================================
   Hyper-V Manager
   ===================================================================== */
function HyperV({ ctx }) {
  const { state, dev, env, run, setDialog, open } = ctx;
  const list = vms().ofHost(state, dev.id);
  const [sel, setSel] = useState(list[0] ? list[0].id : null);
  const [tab, setTab] = useState('Summary');
  const [move, setMove] = useState(null);
  const cur = list.find((c) => c.id === sel);
  const stOf = (c) => W().vmState(state, c);
  const name = (c) => vms().name(state, c);
  const s = cur ? stOf(cur) : null;
  const up = (c) => (vms().state(state, c) === 'running' ? Math.max(0, (state.time.hour - (c.startedAt || 0)) * 3600 + (env.session.secs || 0)) : 0);
  const status = (c) => { const st = vms().state(state, c); return st === 'crashed' ? 'The guest operating system reported a crash (bugcheck)' : stOf(c) === 'PausedCritical' ? 'Paused-Critical: insufficient disk space' : ''; };
  const act = (line, label) => run(line, 'Hyper-V Manager', label);
  const others = state.devices.filter((d) => d.id !== dev.id && EQ[d.model].category === 'server' && DCT.sim.hw.isWindows(d) && d.rackId);
  const items = cur ? [
    { label: 'Connect...', icon: Monitor, onClick: () => open('vmc', { vm: name(cur), cid: cur.id, key: 'vmc:' + cur.id, multi: true }) },
    { label: 'Settings...', icon: Settings, onClick: () => setDialog({ title: 'Settings for ' + name(cur), icon: 'info', text: 'Processor: ' + cur.req.vcpu + ' virtual processors\nMemory: ' + cur.req.ramGB * 1024 + ' MB (Dynamic Memory disabled)\nSCSI Controller: ' + name(cur) + '.vhdx (' + cur.req.storageGB + ' GB)\nNetwork Adapter: External\nGeneration 2 · Secure Boot enabled' }) },
    s === 'Off' && { label: 'Start', icon: Play, onClick: () => act('Start-VM -Name ' + q1(name(cur)), name(cur) + ' started') },
    s === 'Running' && { label: 'Turn Off...', icon: Power, onClick: () => setDialog({ title: 'Turn Off Machine', icon: 'warn', text: 'Do you want to turn off "' + name(cur) + '"?\nIf you turn off the virtual machine, you may lose data in it. To shut down the operating system in the virtual machine, click Cancel and select the Shut Down command.', buttons: [{ label: 'Turn Off', primary: true, onClick: () => act('Stop-VM -Name ' + q1(name(cur)) + ' -TurnOff -Force') }, { label: 'Cancel' }] }) },
    s === 'Running' && { label: 'Shut Down...', icon: Square, onClick: () => act('Stop-VM -Name ' + q1(name(cur)) + ' -Force') },
    s === 'Running' && { label: 'Save', icon: Save, onClick: () => act('Save-VM -Name ' + q1(name(cur))) },
    s === 'Running' && { label: 'Pause', icon: Pause, onClick: () => act('Suspend-VM -Name ' + q1(name(cur))) },
    (s === 'Paused' || s === 'PausedCritical') && { label: 'Resume', icon: Play, onClick: () => act('Resume-VM -Name ' + q1(name(cur)), name(cur) + ' resumed') },
    (s === 'Running' || s === 'Off') && { label: 'Reset', icon: RotateCcw, onClick: () => setDialog({ title: 'Reset Machine', icon: 'warn', text: 'Are you sure you want to reset "' + name(cur) + '"?\nIf you reset the virtual machine, you may lose data in it.', buttons: [{ label: 'Reset', primary: true, onClick: () => act('Restart-VM -Name ' + q1(name(cur)) + ' -Force', name(cur) + ' reset') }, { label: 'Cancel' }] }) },
    { label: 'Checkpoint', icon: Disc, onClick: () => act('Checkpoint-VM -Name ' + q1(name(cur))) },
    { label: 'Move...', icon: ArrowRight, onClick: () => setMove(others[0] ? others[0].id : '') },
  ] : [];
  return (
    <div className="mmc">
      <div className="mmc-tree">
        <div className="mmc-node"><Boxes size={14} /> Hyper-V Manager</div>
        <div className="mmc-node sub on"><Server size={14} /> {hostOf(dev)}</div>
      </div>
      <div className="mmc-center">
        <div className="mmc-h">Virtual Machines</div>
        <LV cols={[['Name', (c) => name(c)], ['State', (c) => stOf(c), 110], ['CPU Usage', (c) => (vms().state(state, c) === 'running' ? 2 + (DCT.term.hash(c.id + state.time.hour) % 9) + ' %' : ''), 80], ['Assigned Memory', (c) => (['running', 'paused'].includes(vms().state(state, c)) ? c.req.ramGB * 1024 + ' MB' : ''), 110], ['Uptime', (c) => (up(c) ? hms(up(c)) : ''), 100], ['Status', (c) => status(c), 230], ['Configuration Version', () => '12.0', 130]]}
          rows={list.map((c) => ({ ...c, key: c.id, _c: c }))} sel={sel} onSel={setSel} onOpen={(r) => open('vmc', { vm: name(r._c), cid: r._c.id, key: 'vmc:' + r._c.id, multi: true })}
          rowCls={(r) => (stOf(r._c) !== 'Running' ? 'warn' : '')} empty="No virtual machines were found on this server." />
        <div className="mmc-h">Checkpoints</div>
        <div className="mmc-empty">The selected virtual machine has no checkpoints.</div>
        {cur && (
          <div className="mmc-details">
            <div className="mmc-h">{name(cur)}</div>
            <div className="mmc-dbody">
              {tab === 'Summary' && <div className="kv"><span>Created:</span><b>{dt(kOf(cur.startedAt != null ? Math.min(cur.startedAt, cur.signedAt || cur.startedAt) : 0, 812))}</b><span>Configuration Version:</span><b>12.0</b><span>Generation:</span><b>2</b><span>Notes:</span><b>Cliente: {cur.client}</b><span>Clustered:</span><b>{DCT.sim.virt.clusterOf(state, dev.id) ? 'Yes' : 'No'}</b><span>Heartbeat:</span><b>{vms().state(state, cur) === 'running' ? 'OK (Applications Healthy)' : 'No Contact'}</b></div>}
              {tab === 'Memory' && <div className="kv"><span>Startup Memory:</span><b>{cur.req.ramGB * 1024} MB</b><span>Dynamic Memory:</span><b>Disabled</b><span>Assigned Memory:</span><b>{vms().state(state, cur) === 'running' ? cur.req.ramGB * 1024 + ' MB' : '0 MB'}</b></div>}
              {tab === 'Networking' && <div className="kv"><span>Adapter:</span><b>Network Adapter (External)</b><span>Status:</span><b>{vms().state(state, cur) === 'running' ? 'OK' : ''}</b><span>IP Addresses:</span><b>{(state.ipam.ips.find((i) => i.tenant === cur.id) || {}).address || ''}</b></div>}
            </div>
            <div className="mmc-tabs">{['Summary', 'Memory', 'Networking'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
          </div>
        )}
      </div>
      <Actions title={cur ? name(cur) : hostOf(dev)} items={[{ label: 'New', disabled: true }, { label: 'Import Virtual Machine...', disabled: true }, { label: 'Hyper-V Settings...', disabled: true }, { label: 'Virtual Switch Manager...', onClick: () => setDialog({ title: 'Virtual Switch Manager for ' + hostOf(dev), icon: 'info', text: 'External (External network)\nConnection type: External network — Teamed-Interface\nAllow management operating system to share this network adapter: Yes' }) }, { label: 'Refresh', icon: RefreshCw, onClick: () => DCT.engine.refresh() }, '-', ...items]} />
      {move != null && (
        <div className="wd-modal-back">
          <div className="wd-dialog wide">
            <div className="wd-title"><span className="wd-title-t">Move &quot;{cur && name(cur)}&quot; Wizard</span><button className="wd-tb close" onClick={() => setMove(null)}><X size={15} /></button></div>
            <div className="wd-dialog-body col">
              <p>Specify the name of the destination computer:</p>
              <select value={move} onChange={(e) => setMove(e.target.value)}>
                {others.map((d) => <option key={d.id} value={d.id}>{hostOf(d)}</option>)}
              </select>
              <p className="muted-note">Live migration needs both hosts in the same failover cluster with shared storage (S2D/Ceph).</p>
            </div>
            <div className="wd-dialog-btns">
              <button className="wd-btn primary" disabled={!move} onClick={() => { const d = DCT.sim.infra.deviceById(state, move); setMove(null); act('Move-VM -Name ' + q1(name(cur)) + ' -DestinationHost ' + DCT.term.hostName(d), 'Migration started'); }}>Finish</button>
              <button className="wd-btn" onClick={() => setMove(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Console da VM: o que aparece na "tela" do convidado. */
function VmConnect({ ctx, win }) {
  const { state, dev, run } = ctx;
  const c = vms().ofHost(state, dev.id).find((x) => x.id === win.props.cid);
  if (!c) return <div className="vmc-screen"><p>The virtual machine is not on this server anymore.</p></div>;
  const st = vms().state(state, c);
  const ui = W().vmState(state, c);
  const winGuest = c.req.os === 'windows';
  const name = vms().name(state, c);
  return (
    <div className="vmc">
      <div className="vmc-tools">
        <button title="Start" disabled={st === 'running'} onClick={() => run('Start-VM -Name ' + q1(name), 'Virtual Machine Connection')}><Play size={14} /></button>
        <button title="Turn Off" disabled={st !== 'running'} onClick={() => run('Stop-VM -Name ' + q1(name) + ' -TurnOff -Force', 'Virtual Machine Connection')}><Power size={14} /></button>
        <button title="Reset" disabled={st === 'shut off'} onClick={() => run('Restart-VM -Name ' + q1(name) + ' -Force', 'Virtual Machine Connection')}><RotateCcw size={14} /></button>
        <button title="Pause" disabled={st !== 'running'} onClick={() => run('Suspend-VM -Name ' + q1(name), 'Virtual Machine Connection')}><Pause size={14} /></button>
        <button title="Resume" disabled={st !== 'paused'} onClick={() => run('Resume-VM -Name ' + q1(name), 'Virtual Machine Connection')}><Play size={14} /></button>
      </div>
      {st === 'crashed' ? (winGuest ? (
        <div className="vmc-screen bsod"><div className="bsod-face">:(</div><p>Your device ran into a problem and needs to restart. We&apos;re just collecting some error info, and then we&apos;ll restart for you.</p><p>100% complete</p><small>Stop code: KMODE_EXCEPTION_NOT_HANDLED</small></div>
      ) : (
        <div className="vmc-screen tty"><pre>{'[ 8214.553201] BUG: unable to handle page fault for address: ffffb1c2c0d4e000\n[ 8214.553379] Oops: 0000 [#1] PREEMPT SMP NOPTI\n[ 8214.553912] RIP: 0010:ext4_mb_regular_allocator+0x4c1/0xe90\n[ 8214.555811] Kernel panic - not syncing: Fatal exception\n[ 8214.556102] ---[ end Kernel panic - not syncing: Fatal exception ]---'}</pre></div>
      )) : st === 'shut off' ? (
        <div className="vmc-screen off"><p>The virtual machine &apos;{name}&apos; is turned off.</p><p>To start the virtual machine, select &apos;Start&apos; from the Action menu.</p></div>
      ) : st === 'paused' ? (
        <div className="vmc-screen off"><p>The virtual machine &apos;{name}&apos; is {ui === 'PausedCritical' ? 'paused (Paused-Critical): the disk that stores its files is out of space.' : 'paused.'}</p></div>
      ) : winGuest ? (
        <div className="vmc-screen lock"><div className="lock-time">{tShort(ctx.env.now())}</div><div className="lock-date">{['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][ctx.env.now().dow]}, {MON[ctx.env.now().M - 1]} {ctx.env.now().D}</div><small>Press Ctrl+Alt+Delete to unlock.</small></div>
      ) : (
        <div className="vmc-screen tty"><pre>{'Ubuntu 24.04.1 LTS ' + name + ' tty1\n\n' + name + ' login: _'}</pre></div>
      )}
      <div className="vmc-status">Status: {ui}{st === 'running' ? '' : ''}</div>
    </div>
  );
}

/* =====================================================================
   Gerenciador de Tarefas
   ===================================================================== */
function procCpu(p) {
  if (p.cpuPct != null) return p.cpuPct;
  if (p.pid === 0) return 0;
  return (DCT.term.hash('cpu' + p.pid + DCT.engine.state.time.hour) % 7) / 10;
}
function cpuTotal(procs) { return Math.min(100, Math.round(procs.reduce((a, p) => a + procCpu(p), 0) + 2)); }
const HIST = {};
function TaskManager({ ctx, win }) {
  const { state, dev, env, run, setDialog } = ctx;
  const [tab, setTab] = useState(win.props.tab || 'proc');
  const [sel, setSel] = useState(null);
  const procs = W().procs(env).filter((p) => p.pid !== 0);
  const total = cpuTotal(procs);
  const mem = W().memInfo(env);
  const h = (HIST[dev.id] = HIST[dev.id] || { cpu: [], mem: [], at: -1 });
  if (h.at !== state.time.hour) { h.at = state.time.hour; h.cpu.push(total); h.mem.push((mem.usedMB / mem.totalMB) * 100); if (h.cpu.length > 60) { h.cpu.shift(); h.mem.shift(); } }
  const exe = (p) => (p.path ? p.path.split('\\').pop() : p.name === 'System' || p.name === 'Registry' || p.name === 'Secure System' ? p.name : p.name + '.exe');
  const disp = (p) => (p.desc && p.desc !== p.name ? p.desc : exe(p));
  const apps = procs.filter((p) => ['ServerManager', 'explorer'].includes(p.name) || p.self);
  const bg = procs.filter((p) => !apps.includes(p) && (p.user !== 'NT AUTHORITY\\SYSTEM' || p.miner || p.loader || /vmwp|xmrig|MsMpEng|sshd/.test(p.name)) && p.si !== 0 || p.miner || p.loader || p.vm);
  const sys = procs.filter((p) => !apps.includes(p) && !bg.includes(p));
  const cur = procs.find((p) => p.pid === sel);
  const endTask = () => {
    if (!cur) return;
    const doIt = () => { const r = run('Stop-Process -Id ' + cur.pid + ' -Force', 'Unable to terminate process'); if (r.ok) setSel(null); };
    if (cur.vm) setDialog({ title: 'Task Manager', icon: 'warn', text: 'Do you want to end "' + disp(cur) + '"?\nThis is the worker process of the virtual machine ' + vms().name(state, cur.vm) + '. Ending it turns the VM off immediately.', buttons: [{ label: 'End process', primary: true, onClick: doIt }, { label: 'Cancel' }] });
    else if (['csrss', 'wininit', 'smss', 'lsass', 'services', 'System', 'winlogon'].includes(cur.name)) setDialog({ title: 'Task Manager', icon: 'warn', text: 'Do you want to end the system process "' + disp(cur) + '"?\nEnding this process will shut down the operating system immediately. You will lose all unsaved data. Are you sure you want to continue?', buttons: [{ label: 'Shut down', primary: true, onClick: doIt }, { label: 'Cancel' }] });
    else doIt();
  };
  const row = (p) => ({ ...p, key: p.pid });
  const memMB = (p) => (p.ws / 1024).toFixed(1) + ' MB';
  const svcs = W().services(env);
  const [svcSel, setSvcSel] = useState(null);
  const sCur = svcs.find((s) => s.name === svcSel);
  const nav = [['proc', 'Processes', AppWindow], ['perf', 'Performance', Gauge], ['users', 'Users', Users], ['det', 'Details', ListChecks], ['svc', 'Services', Settings]];
  const spark = (arr, cls) => {
    const pts = arr.map((v, i) => (i * (300 / 59)).toFixed(1) + ',' + (100 - v).toFixed(1)).join(' ');
    return <svg viewBox="0 0 300 100" preserveAspectRatio="none" className={'tm-graph ' + cls}><polyline points={pts} /><polygon points={'0,100 ' + pts + ' ' + ((arr.length - 1) * (300 / 59)).toFixed(1) + ',100'} /></svg>;
  };
  const sp = DCT.sim.hw.specs(dev);
  const cpuM = DCT.data.hw.cpus[dev.config.cpu];
  return (
    <div className="tm">
      <div className="tm-nav">{nav.map(([id, l, I]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} title={l}><I size={17} /><span>{l}</span></button>)}</div>
      <div className="tm-main">
        <div className="tm-head">
          <b>{nav.find((n) => n[0] === tab)[1]}</b>
          <span className="wd-sp" />
          {(tab === 'proc' || tab === 'det') && <button className="wd-btn" disabled={!cur} onClick={endTask}>End task</button>}
          {tab === 'svc' && <><button className="wd-btn" disabled={!sCur || sCur.run} onClick={() => run('Start-Service -Name ' + sCur.name, 'Services')}>Start</button><button className="wd-btn" disabled={!sCur || !sCur.run} onClick={() => run('Stop-Service -Name ' + sCur.name + ' -Force', 'Services')}>Stop</button><button className="wd-btn" disabled={!sCur || !sCur.run} onClick={() => run('Restart-Service -Name ' + sCur.name + ' -Force', 'Services')}>Restart</button></>}
        </div>
        {tab === 'proc' && (
          <div className="wd-lv tm-proc">
            <table>
              <thead><tr><th>Name</th><th style={{ width: 90 }}>Status</th><th style={{ width: 70, textAlign: 'right' }} className={total > 80 ? 'hot' : ''}>{total}%<br /><small>CPU</small></th><th style={{ width: 90, textAlign: 'right' }}>{Math.round((mem.usedMB / mem.totalMB) * 100)}%<br /><small>Memory</small></th></tr></thead>
              <tbody>
                {[['Apps', apps], ['Background processes', bg], ['Windows processes', sys]].map(([g, list]) => [
                  <tr key={g} className="grp"><td colSpan={4}>{g} ({list.length})</td></tr>,
                  ...list.sort((a, b) => procCpu(b) - procCpu(a)).map((p) => (
                    <tr key={p.pid} className={(sel === p.pid ? 'sel ' : '') + (procCpu(p) > 50 ? 'hot' : '')} onClick={() => setSel(p.pid)}>
                      <td><span className="tm-pi">{p.vm ? <Boxes size={12} /> : p.miner ? <File size={12} /> : <AppWindow size={12} />}</span>{disp(p)}{p.vm ? ' — ' + vms().name(state, p.vm) : ''}</td>
                      <td />
                      <td className="num">{procCpu(p).toFixed(1)}%</td>
                      <td className="num">{memMB(p)}</td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        )}
        {tab === 'det' && (
          <LV cols={[['Name', (p) => exe(p)], ['PID', (p) => p.pid, 60, 'right'], ['Status', () => 'Running', 70], ['User name', (p) => p.user.split('\\').pop(), 140], ['CPU', (p) => String(Math.round(procCpu(p))).padStart(2, '0'), 45, 'right'], ['Memory (active...', (p) => (p.pm >= 1024 ? Math.round(p.pm).toLocaleString('en-US') + ' K' : p.pm + ' K'), 110, 'right'], ['Description', (p) => (p.desc || '')]]}
            rows={procs.slice().sort((a, b) => exe(a).localeCompare(exe(b))).map(row)} sel={sel} onSel={setSel} rowCls={(p) => (p.miner ? 'hot' : '')} />
        )}
        {tab === 'perf' && (
          <div className="tm-perf">
            <div className="tm-perf-side">
              <div className="tm-pt on"><b>CPU</b><span>{total}% {cpuM.ghz.toFixed(2)} GHz</span></div>
              <div className="tm-pt"><b>Memory</b><span>{(mem.usedMB / 1024).toFixed(1)}/{(mem.totalMB / 1024).toFixed(0)} GB ({Math.round((mem.usedMB / mem.totalMB) * 100)}%)</span></div>
              <div className="tm-pt"><b>Ethernet</b><span>vEthernet (External)</span></div>
            </div>
            <div className="tm-perf-main">
              <div className="tm-perf-h"><b>CPU</b><span>{cpuM.name}</span></div>
              <small>% Utilization over 60 hours</small>
              {spark(h.cpu, 'cpu')}
              <div className="tm-stats">
                <div><small>Utilization</small><b>{total}%</b></div><div><small>Speed</small><b>{cpuM.ghz.toFixed(2)} GHz</b></div>
                <div><small>Processes</small><b>{procs.length}</b></div><div><small>Threads</small><b>{procs.reduce((a, p) => a + p.threads, 0)}</b></div>
                <div><small>Up time</small><b>{hms(Math.max(0, state.time.hour - (dev.bootAt || 0)) * 3600 + env.session.secs)}</b></div>
                <div><small>Sockets / Logical processors</small><b>{dev.config.cpuCount} / {sp.vcpu}</b></div>
              </div>
              <small>Memory</small>
              {spark(h.mem, 'mem')}
            </div>
          </div>
        )}
        {tab === 'users' && (
          <LV cols={[['User', () => 'Administrator (' + procs.filter((p) => /Administrator/.test(p.user)).length + ')'], ['Status', () => 'Active', 80], ['CPU', () => '0.4%', 60, 'right'], ['Memory', () => '412.6 MB', 90, 'right']]} rows={[{}]} />
        )}
        {tab === 'svc' && (
          <LV cols={[['Name', (s) => s.name, 170], ['PID', (s) => (s.run ? 1000 + (DCT.term.hash(s.name) % 4000) : ''), 60, 'right'], ['Description', (s) => s.disp], ['Status', (s) => (s.run ? 'Running' : 'Stopped'), 80], ['Group', (s) => (/vmms|vmcompute/.test(s.name) ? '' : 'netsvcs'), 90]]}
            rows={svcs.map((s) => ({ ...s, key: s.name }))} sel={svcSel} onSel={setSvcSel} rowCls={(s) => (!s.run && s.start === 'Automatic' ? 'warn' : '')} />
        )}
      </div>
    </div>
  );
}

/* =====================================================================
   Agendador de Tarefas
   ===================================================================== */
function TaskScheduler({ ctx }) {
  const { state, env, run, setDialog } = ctx;
  const all = W().tasks(env);
  const folders = [...new Set(all.map((t) => t.path))].sort();
  const [folder, setFolder] = useState('\\');
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('General');
  const list = all.filter((t) => t.path === folder);
  const cur = list.find((t) => t.name === sel);
  const trig = (t) => (t.evil ? 'At ' + tShort(kOf(t.at, 3120)) + ' on ' + dShort(kOf(t.at)) + ' - After triggered, repeat every 1 minute indefinitely.' : t.name === 'Scheduled Start' ? 'At 8:00 AM every day' : 'Multiple triggers defined');
  const next = (t) => (t.evil ? dt(kOf(state.time.hour, Math.min(3599, env.session.secs + 60))) : t.name === 'ScheduledDefrag' || t.name === 'Scheduled Start' ? dt(kOf(state.time.hour + 5, 0)) : '');
  const last = (t) => (t.evil ? dt(kOf(state.time.hour, Math.max(0, env.session.secs - 60))) : dt(kOf(Math.max(0, state.time.hour - 20), 300)));
  const tree = folders.filter((f) => f !== '\\').map((f) => f.split('\\').filter(Boolean));
  const del = () => setDialog({ title: 'Task Scheduler', icon: 'question', text: 'Are you sure you want to delete this task?', buttons: [{ label: 'Yes', primary: true, onClick: () => { const r = run('Unregister-ScheduledTask -TaskName ' + q1(cur.name) + ' -TaskPath ' + q1(cur.path) + ' -Confirm:$false', 'Task Scheduler'); if (r.ok) setSel(null); } }, { label: 'No' }] });
  return (
    <div className="mmc">
      <div className="mmc-tree">
        <div className="mmc-node"><CalendarClock size={14} /> Task Scheduler (Local)</div>
        <div className={'mmc-node sub' + (folder === '\\' ? ' on' : '')} onClick={() => { setFolder('\\'); setSel(null); }}><FolderOpen size={14} /> Task Scheduler Library</div>
        <div className="mmc-node sub2"><Folder size={14} /> Microsoft</div>
        <div className="mmc-node sub3"><FolderOpen size={14} /> Windows</div>
        {tree.map((parts) => { const f = '\\' + parts.join('\\') + '\\'; return <div key={f} className={'mmc-node sub4' + (folder === f ? ' on' : '')} onClick={() => { setFolder(f); setSel(null); }}><Folder size={14} /> {parts[parts.length - 1]}</div>; })}
      </div>
      <div className="mmc-center">
        <LV cols={[['Name', (t) => t.name, 250], ['Status', (t) => t.state, 70], ['Triggers', trig, 260], ['Next Run Time', next, 150], ['Last Run Time', last, 150], ['Last Run Result', (t) => (t.evil ? 'The task is currently running. (0x41301)' : 'The operation completed successfully. (0x0)'), 260], ['Author', () => 'Microsoft Corporation', 150]]}
          rows={list.map((t) => ({ ...t, key: t.name }))} sel={sel} onSel={setSel} rowCls={(t) => (t.evil ? 'hot' : '')} empty="There are no items to show in this view." />
        {cur && (
          <div className="mmc-details">
            <div className="mmc-tabs top">{['General', 'Triggers', 'Actions', 'History'].map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
            <div className="mmc-dbody">
              {tab === 'General' && <div className="kv"><span>Name:</span><b>{cur.name}</b><span>Location:</span><b>{cur.path}</b><span>Author:</span><b>Microsoft Corporation</b><span>Description:</span><b>{cur.evil ? 'Keeps your Microsoft software up to date. If this task is disabled or stopped, your Microsoft software will not be kept up to date.' : ''}</b><span>Security options:</span><b>When running the task, use the following user account: SYSTEM{cur.evil ? ' · Run with highest privileges · Hidden' : ''}</b></div>}
              {tab === 'Triggers' && <LV cols={[['Trigger', () => (cur.evil ? 'One time' : 'Daily'), 100], ['Details', () => trig(cur)], ['Status', () => 'Enabled', 80]]} rows={[{}]} />}
              {tab === 'Actions' && <LV cols={[['Action', () => (cur.evil ? 'Start a program' : 'Custom Handler'), 130], ['Details', () => (cur.evil ? 'powershell.exe -NoP -NonI -W Hidden -Enc SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAIABOAGUAdAAuAFcAZQBiAEMAbABpAGUAbgB0ACkALgBEAG8AdwBuAGwAbwBhAGQAUwB0AHIAaQBuAGcAKAAnAGgAdAB0AHAAOgAvAC8AMQA5ADgALgA1ADEALgAxADAAMAAuADcANwAvAHMAJwApAA==' : 'COM handler')]]} rows={[{}]} />}
              {tab === 'History' && <div className="mmc-empty">History (disabled)</div>}
            </div>
          </div>
        )}
      </div>
      <Actions title={cur ? 'Selected Item' : 'Task Scheduler Library'} items={[{ label: 'Create Basic Task...', disabled: true }, { label: 'Create Task...', disabled: true }, { label: 'Import Task...', disabled: true }, { label: 'Refresh', icon: RefreshCw, onClick: () => DCT.engine.refresh() }, '-',
        cur && { label: 'Run', icon: Play, onClick: () => run('Start-ScheduledTask -TaskName ' + q1(cur.name), 'Task Scheduler') },
        cur && { label: 'End', icon: Square, onClick: () => run('Stop-ScheduledTask -TaskName ' + q1(cur.name), 'Task Scheduler') },
        cur && { label: 'Disable', icon: Pause, onClick: () => run('Disable-ScheduledTask -TaskName ' + q1(cur.name) + ' -TaskPath ' + q1(cur.path), 'Task Scheduler') },
        cur && { label: 'Properties', icon: Settings, onClick: () => setTab('Actions') },
        cur && { label: 'Delete', icon: X, onClick: del }]} />
    </div>
  );
}

/* =====================================================================
   Visualizador de Eventos
   ===================================================================== */
const EV_TREE = [['Application', 'Windows Logs'], ['Security', 'Windows Logs'], ['Setup', 'Windows Logs'], ['System', 'Windows Logs'], ['Microsoft-Windows-Hyper-V-Worker-Admin', 'Hyper-V-Worker › Admin'], ['Microsoft-Windows-Windows Defender/Operational', 'Windows Defender › Operational'], ['Windows PowerShell', 'Windows PowerShell']];
function EventViewer({ ctx }) {
  const { env, setDialog } = ctx;
  const [log, setLog] = useState('System');
  const [sel, setSel] = useState(0);
  const [lv, setLv] = useState({ Critical: true, Error: true, Warning: true, Information: true });
  const all = W().events(env).filter((e) => e.log === log);
  const list = all.filter((e) => (e.lvl.startsWith('Audit') ? true : lv[e.lvl]));
  const cur = list[sel];
  const sec = log === 'Security';
  const src = (s) => (s === 'Microsoft-Windows-Security-Auditing' ? 'Microsoft Windows security auditing.' : s.replace(/^Microsoft-Windows-/, ''));
  const cat = (e) => ({ 4624: 'Logon', 4625: 'Logon', 4698: 'Other Object Access Events' }[e.id] || 'None');
  return (
    <div className="mmc">
      <div className="mmc-tree">
        <div className="mmc-node"><ScrollText size={14} /> Event Viewer (Local)</div>
        <div className="mmc-node sub"><Folder size={14} /> Custom Views</div>
        <div className="mmc-node sub"><FolderOpen size={14} /> Windows Logs</div>
        {EV_TREE.slice(0, 4).map(([id]) => <div key={id} className={'mmc-node sub2' + (log === id ? ' on' : '')} onClick={() => { setLog(id); setSel(0); }}><ScrollText size={13} /> {id}</div>)}
        <div className="mmc-node sub"><FolderOpen size={14} /> Applications and Services Logs</div>
        {EV_TREE.slice(4).map(([id, label]) => <div key={id} className={'mmc-node sub2' + (log === id ? ' on' : '')} onClick={() => { setLog(id); setSel(0); }} title={id}><ScrollText size={13} style={{ flex: 'none' }} /> {label.replace('Windows Defender', 'Defender')}</div>)}
      </div>
      <div className="mmc-center">
        <div className="mmc-h">{EV_TREE.findIndex((x) => x[0] === log) < 4 ? log : EV_TREE.find((x) => x[0] === log)[1].split(' › ').pop()}<small> Number of events: {all.length}{list.length !== all.length ? ' · Filtered: ' + list.length : ''}</small></div>
        <LV cols={[[sec ? 'Keywords' : 'Level', (e) => (sec ? <span className={'wd-lvl' + (e.lvl === 'Audit Failure' ? ' err' : '')}>{e.lvl === 'Audit Failure' ? <Lock size={12} /> : <Lock size={12} />}{e.lvl}</span> : <Lvl l={e.lvl} />), 120], ['Date and Time', (e) => dt(kOf(e.h, e.s)), 160], ['Source', (e) => src(e.src), 230], ['Event ID', (e) => e.id, 70, 'right'], ['Task Category', cat]]}
          rows={list.map((e, i) => ({ ...e, key: i }))} sel={sel} onSel={setSel} />
        {cur && (
          <div className="mmc-details ev">
            <div className="mmc-h">Event {cur.id}, {src(cur.src)}</div>
            <div className="mmc-tabs top"><button className="on">General</button><button>Details</button></div>
            <div className="mmc-dbody">
              <pre className="ev-msg">{cur.msg.replace(/\r\n/g, '\n')}</pre>
              <div className="kv ev-kv"><span>Log Name:</span><b>{cur.log}</b><span>Source:</span><b>{src(cur.src)}</b><span>Logged:</span><b>{dt(kOf(cur.h, cur.s))}</b><span>Event ID:</span><b>{cur.id}</b><span>Task Category:</span><b>{cat(cur)}</b><span>Level:</span><b>{cur.lvl.startsWith('Audit') ? 'Information' : cur.lvl}</b><span>Keywords:</span><b>{cur.lvl.startsWith('Audit') ? cur.lvl : 'Classic'}</b><span>User:</span><b>{sec ? 'N/A' : 'SYSTEM'}</b><span>Computer:</span><b>{DCT.term.hostName(ctx.dev)}.dc.local</b></div>
            </div>
          </div>
        )}
      </div>
      <Actions title={EV_TREE.findIndex((x) => x[0] === log) < 4 ? log : EV_TREE.find((x) => x[0] === log)[1].split(' › ').pop()} items={[{ label: 'Open Saved Log...', disabled: true }, { label: 'Create Custom View...', disabled: true },
        ...['Critical', 'Error', 'Warning', 'Information'].map((k) => ({ label: (lv[k] ? '☑ ' : '☐ ') + k, onClick: () => setLv((x) => ({ ...x, [k]: !x[k] })) })),
        { label: 'Clear Log...', icon: Trash2, onClick: () => setDialog({ title: 'Event Viewer', icon: 'warn', text: 'Bloqueado pela política do NOC: os logs são evidência de incidentes e precisam ser preservados.' }) },
        { label: 'Refresh', icon: RefreshCw, onClick: () => DCT.engine.refresh() }]} />
    </div>
  );
}

/* =====================================================================
   Explorador de Arquivos (+ Propriedades do C: e Limpeza de Disco)
   ===================================================================== */
const TYPE = { '.log': 'Text Document', '.txt': 'Text Document', '.json': 'JSON Source File', '.exe': 'Application', '.dll': 'Application extension', '.sys': 'System file', '.cab': 'Cabinet File', '.xml': 'XML Document', '.vhdx': 'Hard Disk Image File', '.evtx': 'Event Log', '.etl': 'ETL File', '.dat': 'DAT File', '.ini': 'Configuration settings', '.ps1': 'Windows PowerShell Script' };
function Explorer({ ctx, win }) {
  const { env, state, dev, run, setDialog, open } = ctx;
  const fs = useMemo(() => W().winFs(env), [env]);
  const [path, setPath] = useState(win.props.path === 'shell:recycle' ? 'C:\\$Recycle.Bin' : win.props.path || null);
  const [hist, setHist] = useState([]);
  const [sel, setSel] = useState(null);
  const [showHidden, setShowHidden] = useState(false);
  const [props, setProps] = useState(false);
  const [clean, setClean] = useState(win.props.cleanup ? 'user' : null);
  const [view, setView] = useState(false);
  const u = DCT.term.linux.diskUsage(state, dev);
  const free = Math.max(0, u.rootGB - u.used);
  const go = (p) => { setHist((h) => [...h, path]); setPath(p); setSel(null); };
  const node = path ? fs.stat(path) : null;
  let items = [];
  if (node && node.t !== 'f') {
    items = (fs.list(node.t === 'l' ? fs.stat(node.path) : node) || []).filter((n) => showHidden || !W().hidden(n));
    items = items.map((n) => ({ n, o: W().itemObj(fs, n), dir: W().isDirNode(fs, n) })).sort((a, b) => (a.dir === b.dir ? a.n.name.localeCompare(b.n.name) : a.dir ? -1 : 1));
  }
  const openItem = (it) => {
    if (it.dir) return go(it.n.path);
    const ext = (it.n.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    if (ext === '.exe') return setDialog({ title: it.n.name, icon: 'warn', text: it.n.name === 'xmrig.exe' ? 'Windows protected your PC\nMicrosoft Defender SmartScreen prevented an unrecognized app from starting.' : 'Este programa não é simulado.' });
    const r = fs.read(it.n.path);
    if (r == null || it.n.bin) return setDialog({ title: 'Notepad', icon: 'warn', text: it.n.bin ? it.n.name + ' is a binary file.' : 'Access is denied.' });
    open('np', { name: it.n.name, text: [].concat(r).join('\n'), key: 'np:' + it.n.path, multi: true });
  };
  const curItem = items.find((it) => it.n.path === sel);
  const del = () => {
    if (!curItem) return;
    setDialog({ title: curItem.dir ? 'Delete Folder' : 'Delete File', icon: 'question', text: 'Are you sure you want to permanently delete ' + (curItem.dir ? 'this folder' : 'this file') + '?\n' + curItem.n.name, buttons: [{ label: 'Yes', primary: true, onClick: () => { const r = run('Remove-Item -LiteralPath ' + q1(curItem.n.path) + ' -Force' + (curItem.dir ? ' -Recurse' : '') + ' -Confirm:$false', curItem.dir ? 'Folder Access Denied' : 'File In Use'); if (r.ok) setSel(null); } }, { label: 'No' }] });
  };
  const crumbs = path ? path.replace(/\\$/, '').split('\\') : [];
  const navs = [['Home', House, null], ['Desktop', Monitor, W().HOME + '\\Desktop'], ['Documents', FileText, W().HOME + '\\Documents'], ['Downloads', ArrowDownIcon, W().HOME + '\\Downloads'], ['This PC', Monitor, null], ['Local Disk (C:)', HardDrive, 'C:\\'], ['Network', Network, '#']];
  const pct = (u.used / u.rootGB) * 100;
  return (
    <div className="fe">
      <div className="fe-bar">
        <button disabled={!hist.length} onClick={() => { const h = [...hist]; const p = h.pop(); setHist(h); setPath(p); setSel(null); }}><ArrowLeft size={15} /></button>
        <button disabled><ArrowRight size={15} /></button>
        <button disabled={!path} onClick={() => go(path && path !== 'C:\\' ? fs.dirname(path) : null)}><ArrowUp size={15} /></button>
        <div className="fe-addr"><Monitor size={13} /> <ChevronRight size={12} /> This PC {crumbs.map((c, i) => <span key={i}><ChevronRight size={12} /><a onClick={() => go(i === 0 ? 'C:\\' : crumbs.slice(0, i + 1).join('\\'))}>{i === 0 ? 'Local Disk (C:)' : c}</a></span>)}</div>
        <div className="fe-search"><Search size={13} /> Search {path ? fs.basename(path) || 'Local Disk (C:)' : 'This PC'}</div>
      </div>
      <div className="fe-cmd">
        <button disabled={!curItem} onClick={del}><Trash2 size={14} /> Delete</button>
        <button disabled={!curItem} onClick={() => curItem && openItem(curItem)}><FolderOpen size={14} /> Open</button>
        <span className="fe-sep" />
        <div className="fe-dd">
          <button onClick={() => setView((v) => !v)}><Eye size={14} /> View <ChevronDown size={12} /></button>
          {view && <div className="fe-menu" onMouseLeave={() => setView(false)}><button onClick={() => { setShowHidden((s) => !s); setView(false); }}>{showHidden ? '✓ ' : '   '}Hidden items</button></div>}
        </div>
        {!path && <button onClick={() => setProps(true)}><HardDrive size={14} /> Properties</button>}
      </div>
      <div className="fe-main">
        <div className="fe-nav">{navs.map(([l, I, p]) => <button key={l} className={(p === path || (p === null && !path && l === 'This PC')) ? 'on' : ''} onClick={() => (p === '#' ? setDialog({ title: 'Network', icon: 'info', text: 'Network discovery is turned off. Network computers and devices are not visible.' }) : go(p))}><I size={14} />{l}</button>)}</div>
        <div className="fe-content">
          {!path ? (
            <>
              <h4 className="fe-h">Devices and drives</h4>
              <div className="fe-drives">
                <button className={'fe-drive' + (sel === 'C' ? ' sel' : '')} onClick={() => setSel('C')} onDoubleClick={() => go('C:\\')} onContextMenu={(e) => { e.preventDefault(); setProps(true); }}>
                  <HardDrive size={34} />
                  <div><b>Local Disk (C:)</b><span className="fe-dbar"><i className={pct > 90 ? 'bad' : ''} style={{ width: pct + '%' }} /></span><small>{fmtGB(free)} free of {fmtGB(u.rootGB)}</small></div>
                </button>
                <button className="fe-drive"><Disc size={34} /><div><b>DVD Drive (D:)</b><small /></div></button>
              </div>
              <p className="fe-tip">(clique com o botão direito no C: ou use Properties para abrir a Limpeza de Disco)</p>
            </>
          ) : node && node.denied ? (
            <div className="fe-denied"><Lock size={26} /><p>You don&apos;t currently have permission to access this folder.</p></div>
          ) : (
            <LV cols={[['Name', (it) => <span className={'fe-name' + (W().hidden(it.n) ? ' hid' : '')}>{it.dir ? <Folder size={14} className="fe-fi" /> : <File size={14} className="fe-fi f" />}{it.n.name}</span>], ['Date modified', (it) => { const k = it.o.LastWriteTime.__k; return dShort(k) + ' ' + tShort(k); }, 150], ['Type', (it) => (it.dir ? 'File folder' : TYPE[(it.n.name.match(/\.[^.]+$/) || [''])[0].toLowerCase()] || ((it.n.name.match(/\.([^.]+)$/) || ['', ''])[1].toUpperCase() + ' File')), 150], ['Size', (it) => (it.dir ? '' : Math.max(1, Math.ceil((it.o.Length || 0) / 1024)).toLocaleString('en-US') + ' KB'), 110, 'right']]}
              rows={items.map((it) => ({ ...it, key: it.n.path }))} sel={sel} onSel={setSel} onOpen={openItem} empty="This folder is empty." />
          )}
        </div>
      </div>
      <div className="fe-status">{path ? items.length + ' items' + (curItem ? ' · 1 item selected' : '') : '2 items'}</div>
      {props && (
        <div className="wd-modal-back">
          <div className="wd-dialog prop">
            <div className="wd-title"><span className="wd-title-t">Local Disk (C:) Properties</span><button className="wd-tb close" onClick={() => setProps(false)}><X size={15} /></button></div>
            <div className="mmc-tabs top"><button className="on">General</button><button>Tools</button><button>Hardware</button><button>Sharing</button><button>Security</button><button>Quota</button></div>
            <div className="wd-dialog-body col">
              <div className="kv"><span>Type:</span><b>Local Disk</b><span>File system:</span><b>NTFS</b></div>
              <hr />
              <div className="kv"><span><i className="sw used" /> Used space:</span><b>{Math.round(u.used * 1073741824).toLocaleString('en-US')} bytes · {fmtGB(u.used)}</b><span><i className="sw free" /> Free space:</span><b>{Math.round(free * 1073741824).toLocaleString('en-US')} bytes · {fmtGB(free)}</b><span>Capacity:</span><b>{Math.round(u.rootGB * 1073741824).toLocaleString('en-US')} bytes · {fmtGB(u.rootGB)}</b></div>
              <div className="pie" style={{ background: 'conic-gradient(#2a7de1 0 ' + pct + '%, #c142d8 ' + pct + '% 100%)' }} />
              <div className="pie-row"><span>Drive C:</span><button className="wd-btn" onClick={() => { setProps(false); setClean('user'); }}>Disk Cleanup</button></div>
            </div>
            <div className="wd-dialog-btns"><button className="wd-btn primary" onClick={() => setProps(false)}>OK</button><button className="wd-btn" onClick={() => setProps(false)}>Cancel</button></div>
          </div>
        </div>
      )}
      {clean && <DiskCleanup ctx={ctx} mode={clean} setMode={setClean} />}
    </div>
  );
}
function ArrowDownIcon(p) { return <CloudDownload {...p} />; }
function DiskCleanup({ ctx, mode, setMode }) {
  const { state, dev, run, setDialog } = ctx;
  const u = DCT.term.linux.diskUsage(state, dev);
  const sys = mode === 'sys';
  const rows = [['Downloaded Program Files', 0], ['Temporary Internet Files', 0.002], ['Recycle Bin', 0], ['Temporary files', 0.031], ['Thumbnails', 0.001]];
  if (sys) rows.unshift(['Windows Update Cleanup', u.journal], ['Microsoft Defender Antivirus', 0.004], ['Windows upgrade log files', 0.09], ['Device driver packages', 0]);
  const [chk, setChk] = useState(() => Object.fromEntries(rows.map(([n]) => [n, n !== 'Recycle Bin'])));
  const total = rows.filter(([n]) => chk[n]).reduce((a, [, g]) => a + g, 0);
  const fmt = (g) => (g >= 1 ? g.toFixed(2) + ' GB' : (g * 1024).toFixed(1) + ' MB');
  const go = () => {
    setMode(null);
    setDialog({ title: 'Disk Cleanup', icon: 'question', text: 'Are you sure you want to permanently delete these files?', buttons: [{ label: 'Delete Files', primary: true, onClick: () => {
      if (sys && chk['Windows Update Cleanup'] && u.journal > 0.5) run('Dism /Online /Cleanup-Image /StartComponentCleanup', 'Disk Cleanup', 'Disk Cleanup freed ' + fmt(total));
      else ctx.notify('Disk Cleanup freed ' + fmt(total));
    } }, { label: 'Cancel' }] });
  };
  return (
    <div className="wd-modal-back">
      <div className="wd-dialog wide">
        <div className="wd-title"><span className="wd-title-t">Disk Cleanup for (C:)</span><button className="wd-tb close" onClick={() => setMode(null)}><X size={15} /></button></div>
        <div className="wd-dialog-body col">
          <p>You can use Disk Cleanup to free up to {fmt(rows.reduce((a, [, g]) => a + g, 0))} of disk space on (C:).</p>
          <b>Files to delete:</b>
          <div className="dc-list">{rows.map(([n, g]) => <label key={n}><input type="checkbox" checked={!!chk[n]} onChange={() => setChk((c) => ({ ...c, [n]: !c[n] }))} /><span>{n}</span><small>{fmt(g)}</small></label>)}</div>
          <p>Total amount of disk space you gain: <b>{fmt(total)}</b></p>
          {!sys && <button className="wd-btn" onClick={() => setMode('sys')}><ShieldCheck size={13} /> Clean up system files</button>}
          {!sys && <p className="muted-note">(os arquivos grandes do Windows Update só aparecem em &quot;Clean up system files&quot;)</p>}
        </div>
        <div className="wd-dialog-btns"><button className="wd-btn primary" onClick={go}>OK</button><button className="wd-btn" onClick={() => setMode(null)}>Cancel</button></div>
      </div>
    </div>
  );
}
function Notepad({ win }) {
  return <textarea className="np" readOnly value={win.props.text} spellCheck={false} />;
}

/* =====================================================================
   Segurança do Windows
   ===================================================================== */
function Security({ ctx }) {
  const { state, dev, env, run, setDialog } = ctx;
  const [page, setPage] = useState('home');
  const m = W().mp(env);
  const alive = !!W().minerAlive(state, dev);
  const comp = W().compromise(state, dev);
  const found = m.ws.mp.found;
  const virusBad = m.rtOff || alive;
  const tiles = [['virus', 'Virus & threat protection', ShieldCheck, virusBad ? 'bad' : 'ok', virusBad ? 'Actions needed.' : 'No action needed.'], ['acct', 'Account protection', UserRound, 'ok', 'No action needed.'], ['fw', 'Firewall & network protection', Wifi, 'ok', 'No action needed.'], ['app', 'App & browser control', AppWindow, 'ok', 'No action needed.'], ['dev', 'Device security', Fingerprint, 'ok', 'View status and manage hardware security features'], ['perf', 'Device performance & health', Activity, 'ok', 'No action needed.']];
  const nav = [['home', 'Home', House], ...tiles.map(([id, l, I]) => [id, l, I])];
  const Toggle = ({ on, onClick }) => <button className={'sec-tg' + (on ? ' on' : '')} onClick={onClick}><i />{on ? 'On' : 'Off'}</button>;
  return (
    <div className="sec">
      <div className="sec-nav">{nav.map(([id, l, I]) => <button key={id} className={page === id || (page.startsWith('virus') && id === 'virus') ? 'on' : ''} onClick={() => setPage(id)}><I size={16} />{l}</button>)}</div>
      <div className="sec-main">
        {page === 'home' && (
          <>
            <h2>Security at a glance</h2>
            <p>See what&apos;s happening with the security and health of your device and take any actions needed.</p>
            <div className="sec-tiles">{tiles.map(([id, l, I, st, sub]) => (
              <button key={id} className="sec-tile" onClick={() => setPage(id)}>
                <span className={'sec-ti ' + st}><I size={34} />{st === 'bad' ? <CircleX size={16} className="sec-badge bad" /> : <CircleCheck size={16} className="sec-badge ok" />}</span>
                <b>{l}</b><small>{sub}</small>
              </button>
            ))}</div>
          </>
        )}
        {page === 'virus' && (
          <>
            <h2><ShieldCheck size={22} /> Virus &amp; threat protection</h2>
            <h3>Current threats</h3>
            {alive && found == null ? <p>No current threats.<br /><small>Last scan: {dt(kOf(Math.max(0, state.time.hour - 22), 420))} (quick scan)</small></p>
              : alive ? <div className="sec-alert"><CircleX size={18} /><div><b>Threats found.</b> Start the recommended actions.<br /><small>Trojan:Win64/CoinMiner!rfn — Severe — {W().MINER_DIR}\xmrig.exe</small></div></div>
                : <p>No current threats.<br /><small>Last scan: {dt(kOf(Math.max(0, state.time.hour - 22), 420))} (quick scan)</small></p>}
            <button className="wd-btn primary" onClick={() => { const r = run('Start-MpScan -ScanType QuickScan', 'Windows Security'); if (r.ok && !r.notes.length) ctx.notify('Quick scan finished. No current threats.'); }}>Quick scan</button>
            <p><a onClick={() => setPage('virus-hist')}>Protection history</a></p>
            <h3>Virus &amp; threat protection settings</h3>
            {m.rtOff ? <div className="sec-alert"><CircleX size={18} /><div>Real-time protection is off, leaving your device vulnerable.<br /><button className="wd-btn" onClick={() => run('Set-MpPreference -DisableRealtimeMonitoring $false', 'Windows Security', 'Real-time protection turned on')}>Turn on</button></div></div> : <p>No action needed.</p>}
            <p><a onClick={() => setPage('virus-set')}>Manage settings</a></p>
          </>
        )}
        {page === 'virus-set' && (
          <>
            <h2>Virus &amp; threat protection settings</h2>
            <h3>Real-time protection</h3>
            <p>Locates and stops malware from installing or running on your device.</p>
            <Toggle on={!m.rtOff} onClick={() => run('Set-MpPreference -DisableRealtimeMonitoring ' + (m.rtOff ? '$false' : '$true'), 'Windows Security')} />
            {m.rtOff && <p className="sec-red">Real-time protection is off, leaving your device vulnerable.</p>}
            <h3>Tamper Protection</h3>
            <p>Prevents others from tampering with important security features.</p>
            <Toggle on={false} onClick={() => setDialog({ title: 'Windows Security', icon: 'info', text: 'Tamper Protection is managed by your administrator (Intune).' })} />
            <h3>Exclusions</h3>
            <p>Items that are excluded won&apos;t be scanned.</p>
            {m.excl.length ? m.excl.map((x) => (
              <div key={x} className="sec-excl"><Folder size={16} /><span>{x}<small>Folder</small></span><button className="wd-btn" onClick={() => setDialog({ title: 'Windows Security', icon: 'question', text: 'Remove this exclusion?\n' + x, buttons: [{ label: 'Remove', primary: true, onClick: () => run('Remove-MpPreference -ExclusionPath ' + q1(x), 'Windows Security', 'Exclusion removed') }, { label: 'Cancel' }] })}>Remove</button></div>
            )) : <p><small>No exclusions.</small></p>}
            <p><a onClick={() => setPage('virus')}>‹ Back</a></p>
          </>
        )}
        {page === 'virus-hist' && (
          <>
            <h2>Protection history</h2>
            {!comp ? <p>No recent actions.</p> : (
              <>
                <div className="sec-hist bad"><ShieldAlert size={18} /><div><b>Threat blocked</b><small>{dt(kOf(comp.openedAt - 1, 3100))} · Severe</small><p>Trojan:Win64/CoinMiner!rfn<br />Affected items: file: {W().MINER_DIR}\xmrig.exe<br />Action taken: <b>Failed</b> (the item was excluded afterwards)</p></div></div>
                <div className="sec-hist warn"><TriangleAlert size={18} /><div><b>Protection settings changed</b><small>{dt(kOf(comp.openedAt - 1, 3112))}</small><p>Real-time protection was turned off. An exclusion was added: {W().MINER_DIR}</p></div></div>
                {found != null && <div className="sec-hist ok"><CircleCheck size={18} /><div><b>Threat quarantined</b><small>{dt(kOf(found, 3106))}</small><p>Trojan:Win64/CoinMiner!rfn — {W().MINER_DIR}\xmrig.exe</p></div></div>}
              </>
            )}
            <p><a onClick={() => setPage('virus')}>‹ Back</a></p>
          </>
        )}
        {!page.startsWith('virus') && page !== 'home' && (
          <>
            <h2>{tiles.find((t) => t[0] === page)[1]}</h2>
            <p><CircleCheck size={15} className="ok-ic" /> No action needed.</p>
          </>
        )}
      </div>
    </div>
  );
}

/* =====================================================================
   Configurações › Windows Update
   ===================================================================== */
function Updates({ ctx }) {
  const { state, dev, env, run, snap } = ctx;
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const inet = snap && snap.net.internetUp;
  const pend = W().pendingKbs(env);
  const S = DCT.sim.security;
  const reboot = S.ensure(state).advisories.some((a) => S.hostStatus(state, a, dev.id) === 'reboot');
  const hist = W().hotfixes(env).slice().reverse();
  const check = () => { setBusy(true); setTimeout(() => { setBusy(false); setChecked(true); }, 700); };
  return (
    <div className="set">
      <div className="set-nav">
        <div className="set-user"><UserRound size={28} /><div><b>Administrator</b><small>Local Account</small></div></div>
        {[['Home', House], ['System', Monitor], ['Network & internet', Globe], ['Apps', AppWindow], ['Accounts', UserRound], ['Time & language', Activity], ['Privacy & security', Lock], ['Windows Update', RefreshCw]].map(([l, I]) => <button key={l} className={l === 'Windows Update' ? 'on' : ''}><I size={15} />{l}</button>)}
      </div>
      <div className="set-main">
        <h2>Windows Update</h2>
        <div className="wu-card">
          <RefreshCw size={40} className={'wu-ic' + (busy ? ' spin' : '') + (pend.length || reboot ? ' warn' : '')} />
          <div>
            {busy ? <b>Checking for updates...</b>
              : !inet && checked ? <><b>We couldn&apos;t connect to the update service.</b><small>We&apos;ll try again later, or you can check now. If it still doesn&apos;t work, make sure you&apos;re connected to the internet. (0x8024402c)</small></>
                : reboot ? <><b>Restart required</b><small>Your device will restart outside active hours. The virtual machines on this server will stop while it restarts.</small></>
                  : pend.length ? <><b>Updates available</b><small>Last checked: Today, {tShort(kOf(Math.max(0, state.time.hour - 3)))}</small></>
                    : <><b>You&apos;re up to date</b><small>Last checked: Today, {tShort(kOf(Math.max(0, state.time.hour - (checked ? 0 : 3))))}</small></>}
          </div>
          <span className="wd-sp" />
          {reboot ? <button className="wd-btn primary" onClick={() => run('Restart-Computer -Force')}>Restart now</button>
            : pend.length && inet ? <button className="wd-btn primary" onClick={() => run('Install-WindowsUpdate -AcceptAll -IgnoreReboot', 'Windows Update', 'Updates installed')}>Download &amp; install all</button>
              : <button className="wd-btn primary" disabled={busy} onClick={check}>Check for updates</button>}
        </div>
        {pend.length > 0 && (
          <div className="wu-list">{pend.map((k) => <div key={k.kb} className="wu-item"><CloudDownload size={16} /><span>{k.title} ({k.kb})</span><small>Pending install · {W().kbSize(k.kb)}</small></div>)}</div>
        )}
        <h3>More options</h3>
        <div className="wu-opt"><Pause size={16} /><span>Pause updates</span><small>Pause for 1 week</small></div>
        <div className="wu-opt"><ScrollText size={16} /><span>Update history</span></div>
        <div className="wu-hist">{hist.map((h) => <div key={h.id}><b>{h.desc === 'Security Update' ? 'Security Update for Microsoft server operating system version 24H2 (' + h.id + ')' : '2026-' + String(((h.at / 720) | 0) % 12 + 1).padStart(2, '0') + ' Cumulative Update (' + h.id + ')'}</b><small>Successfully installed on {dShort(kOf(h.at))}</small></div>)}</div>
      </div>
    </div>
  );
}

/* =====================================================================
   PowerShell (console de verdade, numa sessão própria)
   ===================================================================== */
function PsConsole({ ctx, win, close }) {
  const { devId } = ctx;
  const key = 'con:' + win.id;
  const [lines, setLines] = useState(() => {
    const s = session(devId, key);
    void s;
    const base = [{ t: 'Windows PowerShell' }, { t: 'Copyright (C) Microsoft Corporation. All rights reserved.' }, { t: '' }, { t: 'Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows' }, { t: '' }];
    if (win.props.core) {
      const r = DCT.term.exec(DCT.engine.state, s, 'sconfig');
      return [...base, ...r.out.map((l) => (typeof l === 'string' ? { t: l } : l))];
    }
    return base;
  });
  const [input, setInput] = useState('');
  const [hi, setHi] = useState(-1);
  const box = useRef(null);
  const inRef = useRef(null);
  const s = session(devId, key);
  const prompt = DCT.term.prompt(DCT.engine.state, s);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines]);
  const submit = () => {
    const line = input;
    setInput('');
    setHi(-1);
    const r = DCT.term.exec(DCT.engine.state, s, line);
    DCT.engine.refresh();
    if (r.clear) { setLines([]); return; }
    const out = r.out.map((l) => (typeof l === 'string' ? { t: l } : l));
    setLines((ls) => [...ls, { p: prompt, t: line, cmd: true }, ...out].slice(-600));
    if (s.stack[s.stack.length - 1].kind !== 'windows') { delete SESS[devId + ':' + key]; if (!win.props.core) setTimeout(close, 150); }
  };
  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const h = s.history;
      if (!h.length) return;
      const n = e.key === 'ArrowUp' ? (hi < 0 ? h.length - 1 : Math.max(0, hi - 1)) : hi < 0 ? -1 : hi + 1 >= h.length ? -1 : hi + 1;
      setHi(n);
      setInput(n < 0 ? '' : h[n]);
    } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); setLines([]); }
  };
  return (
    <div className="psc" ref={box} onClick={() => inRef.current && inRef.current.focus()}>
      {lines.map((l, i) => (l.cmd ? <div key={i} className="psl"><span>{l.p}</span>{l.t}</div>
        : l.s ? <div key={i} className="psl">{l.s.map((g, j) => <span key={j} className={g[1] ? 'tc-' + g[1] : ''}>{g[0]}</span>)}</div>
          : <div key={i} className={'psl' + (l.c ? ' c-' + l.c : '')}><span>{l.t || ' '}</span></div>))}
      <div className="psl in"><span>{prompt}</span><input ref={inRef} autoFocus value={input} spellCheck={false} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} /></div>
    </div>
  );
}

const APP_COMP = { sm: ServerManager, hv: HyperV, tm: TaskManager, ts: TaskScheduler, ev: EventViewer, fe: Explorer, sec: Security, wu: Updates, ps: PsConsole, np: Notepad, vmc: VmConnect };
// referências usadas só em alguns apps (evita avisos de import não usado)
void Cpu; void MemoryStick; void Network;
