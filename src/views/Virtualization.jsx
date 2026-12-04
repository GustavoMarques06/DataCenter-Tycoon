/**
 * Virtualização — quadro interativo estilo vCenter/Proxmox.
 *  - Arraste uma VM para outro host: migra (live no cluster, a frio fora dele).
 *    Durante o arraste, cada host mostra o que vai acontecer (modo, duração ou o motivo do bloqueio).
 *  - Arraste um host avulso para um cluster (ou para "Novo cluster"); arraste um host do cluster
 *    para "Hosts avulsos" para tirá-lo.
 *  - Clique numa VM para ver detalhes e ações.
 * Tudo chama DCT.sim.virt; nada aqui guarda estado de jogo.
 */
import { useMemo, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { Badge, Empty, Meter } from '../components/common';
import { play } from '../ui/sound';
import {
  Boxes, Database, ShieldCheck, ArrowRightLeft, Plus, Wrench, SquareTerminal, X, Server, GripVertical,
  Activity, RotateCcw, Cpu, MemoryStick, HardDrive, Network, Zap,
} from 'lucide-react';

const V = DCT.sim.virt;
const TYPES = DCT.data.clientTypes;
const HEALTH_TONE = ['green', 'amber', 'red'];
const MODE_LABEL = { live: 'Live (Ceph)', block: 'Live + disco', cold: 'A frio' };
const TYPE_COLOR = { small_biz: '#38bdf8', ecommerce: '#a78bfa', startup: '#34d399', corporate: '#fbbf24', hospital: '#f472b6', bank: '#f87171', government: '#94a3b8' };
const VIRT_LOG = /migra|HA:|manutenção|Ceph|[Cc]luster|evacua|fencing|standby/;

function cpuLabel(d) { const g = V.cpuGen(d); return g.vendor + ' ' + g.label; }

function Switch({ on, onChange, disabled, title, children }) {
  return (
    <button type="button" className={'vz-switch' + (on ? ' on' : '')} disabled={disabled} title={title} onClick={() => { play('toggle'); onChange(!on); }}>
      <span className="vz-knob" /> {children}
    </button>
  );
}

/* ---------------- VM ---------------- */
function VmChip({ state, snap, c, board }) {
  const info = snap.contracts[c.id];
  const m = V.migrationOf(state, c.id);
  const st = DCT.sim.vms.state(state, c);
  const bad = info.level === 'error' || st !== 'running';
  const cls = 'vz-vm' + (board.selected === c.id ? ' sel' : '') + (m ? ' moving' + (m.mode === 'cold' ? ' cold' : '') : '') + (bad ? ' bad' : info.level === 'warn' ? ' warn' : '');
  return (
    <div className={cls} draggable={!m} style={{ '--vm': TYPE_COLOR[c.type] || '#64748b' }}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.effectAllowed = 'move'; board.startDrag({ kind: 'vm', id: c.id }); }}
      onDragEnd={board.endDrag}
      onClick={() => board.select(c.id)}
      title={c.client + ' — ' + info.label}>
      <span className="vz-vm-dot" />
      <span className="vz-vm-name">{c.client}</span>
      <span className="vz-vm-res">{c.req.vcpu}c · {U.fmtRam(c.req.ramGB)}</span>
      {m && <span className="vz-vm-mig"><ArrowRightLeft size={10} /> {DCT.sim.infra.deviceById(state, m.to).name}</span>}
      {m && <span className="vz-vm-bar" style={{ width: Math.max(6, V.progress(state, m) * 100) + '%' }} />}
    </div>
  );
}

/** Fantasma da VM chegando por migração. */
function GhostChip({ state, m }) {
  const c = state.contracts.find((x) => x.id === m.contract);
  if (!c) return null;
  return (
    <div className="vz-vm ghost" style={{ '--vm': TYPE_COLOR[c.type] || '#64748b' }}>
      <span className="vz-vm-dot" />
      <span className="vz-vm-name">{c.client}</span>
      <span className="vz-vm-res">chegando · {Math.round(V.progress(state, m) * 100)}%</span>
    </div>
  );
}

/* ---------------- Host ---------------- */
function ResBar({ icon: Icon, label, used, total, fmt }) {
  const pct = total > 0 ? used / total : 0;
  return (
    <div className="vz-res" title={label + ': ' + fmt(used) + ' de ' + fmt(total)}>
      <Icon size={11} />
      <div className="vz-res-track"><div className={'vz-res-fill' + (pct > 0.9 ? ' hot' : pct > 0.75 ? ' warm' : '')} style={{ width: Math.min(100, pct * 100) + '%' }} /></div>
      <span className="mono">{Math.round(pct * 100)}%</span>
    </div>
  );
}

function HostCard({ state, snap, d, cl, board }) {
  const act = useAct();
  const ui = useUI();
  const si = snap.servers[d.id];
  const sp = DCT.sim.hw.specs(d);
  const vms = state.contracts.filter((c) => c.serverId === d.id);
  const incoming = state.migrations.filter((m) => m.to === d.id);
  const verdict = board.drag && board.drag.kind === 'vm' ? board.verdicts[d.id] : null;
  const ceph = cl && cl.storage === 'ceph';
  const led = !si.online ? 'red' : d.maint ? 'blue' : DCT.sim.incidents.activeOn(state, d.id).length ? 'amber' : 'green';
  const onDrop = (e) => {
    e.preventDefault();
    const drag = board.drag;
    board.endDrag();
    if (!drag || drag.kind !== 'vm' || !verdict) return;
    if (!verdict.ok) { play('error'); ui.toast(verdict.msg, 'error'); return; }
    const c = state.contracts.find((x) => x.id === drag.id);
    if (verdict.mode === 'cold') {
      ui.confirm({
        title: 'Migração a frio', danger: true, confirmLabel: 'Desligar e migrar',
        text: d.name + ' não está no mesmo cluster que a VM de ' + c.client + '. A VM fica desligada por ~' + V.fmtH(verdict.hours) + ' enquanto o disco (' + U.fmtStorage(verdict.dataGB) + ') é copiado — isso conta contra o SLA.',
        onConfirm: () => act(V.migrate(state, c.id, d.id)),
      });
    } else act(V.migrate(state, c.id, d.id), { sound: 'success' });
  };
  return (
    <div className={'vz-host led-' + led + (verdict ? (verdict.ok ? (verdict.mode === 'cold' ? ' drop-cold' : ' drop-ok') : ' drop-no') : '') + (board.over === d.id ? ' over' : '')}
      onDragOver={(e) => { if (board.drag && board.drag.kind === 'vm') { e.preventDefault(); board.setOver(d.id); } }}
      onDragLeave={() => board.over === d.id && board.setOver(null)}
      onDrop={onDrop}>
      <div className="vz-host-head"
        draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', d.id); board.startDrag({ kind: 'host', id: d.id, from: cl ? cl.id : null }); }} onDragEnd={board.endDrag}
        title="Arraste o host para outro cluster ou para Hosts avulsos">
        <GripVertical size={13} className="vz-grip" />
        <span className={'vz-led ' + led} />
        <b>{d.name}</b>
        <span className="vz-host-sub">{cpuLabel(d)}</span>
        <span className={'vz-link mono' + (ceph && si.linkMbps < V.CEPH.minMbps ? ' bad' : '')}><Network size={10} /> {DCT.sim.dcim.fmtMbps(si.linkMbps || 0)}</span>
      </div>
      {!si.online && <div className="vz-host-down">{si.reason}{d.haFenceFailed ? ' · fencing falhou' : ''}</div>}
      {d.maint && si.online && <div className="vz-host-maint"><Wrench size={11} /> {V.evacuated(state, d.id) ? 'Em manutenção — vazio, pode desligar' : 'Evacuando VMs…'}</div>}
      <div className="vz-host-res">
        <ResBar icon={Cpu} label="vCPU" used={si.used.vcpu} total={sp.vcpu} fmt={(v) => v + ' vCPU'} />
        <ResBar icon={MemoryStick} label="RAM" used={si.used.ramGB} total={sp.ramGB} fmt={U.fmtRam} />
        {!ceph && <ResBar icon={HardDrive} label="Disco local" used={si.used.storageGB} total={sp.storageGB} fmt={U.fmtStorage} />}
      </div>
      <div className="vz-vms">
        {vms.map((c) => <VmChip key={c.id} state={state} snap={snap} c={c} board={board} />)}
        {incoming.map((m) => <GhostChip key={m.id} state={state} m={m} />)}
        {!vms.length && !incoming.length && <div className="vz-empty">sem VMs</div>}
      </div>
      {verdict && (
        <div className={'vz-verdict ' + (verdict.ok ? (verdict.mode === 'cold' ? 'cold' : 'ok') : 'no')}>
          {verdict.ok ? <><ArrowRightLeft size={12} /> {MODE_LABEL[verdict.mode]} · ~{V.fmtH(verdict.hours)}{verdict.mode === 'cold' ? ' de parada' : ' sem parada'}</> : verdict.msg}
        </div>
      )}
      <div className="vz-host-foot">
        {cl && <Switch on={!!d.maint} onChange={(on) => act(V.setMaint(state, d.id, on))} title="pcs node standby: migra as VMs a quente para os outros hosts">Manutenção</Switch>}
        <div className="spacer" />
        <button className="icon-btn sm" title={'ssh ' + DCT.term.hostName(d)} onClick={() => ui.openTerminal(['ssh ' + DCT.term.hostName(d), cl ? 'pcs status' : 'virsh list --all'])}><SquareTerminal size={14} /></button>
        <button className="icon-btn sm" title="Ver na planta" onClick={() => { ui.select(d.id); ui.setView('floor'); }}><Server size={14} /></button>
      </div>
    </div>
  );
}

/* ---------------- Ceph ---------------- */
function CephStrip({ state, snap, cl }) {
  const p = V.pool(state, cl);
  const hosts = V.hostsOf(state, cl);
  const pct = p.usedGB / Math.max(1, p.usableGB);
  return (
    <div className="vz-ceph">
      <div className="vz-ceph-pool">
        <span className="small"><Database size={13} className="inline-ico" /> Pool <b className="mono">rbd</b> · réplica {V.CEPH.size} · {U.fmtStorage(p.usedGB)} de {U.fmtStorage(p.usableGB)}</span>
        <div className="vz-pool-track">
          <div className={'vz-pool-fill' + (pct > V.CEPH.nearfull ? ' hot' : '')} style={{ width: Math.min(100, pct * 100) + '%' }} />
          <div className="vz-pool-mark" style={{ left: V.CEPH.nearfull * 100 + '%' }} title="nearfull (85%)" />
        </div>
      </div>
      <div className="vz-osds">
        {hosts.map((d) => {
          const up = snap.servers[d.id] && snap.servers[d.id].online;
          const bad = new Set(state.incidents.filter((i) => i.kind === 'disk_failure' && i.targetId === d.id && i.status !== 'resolved').map((i) => i.slot || 0));
          return (
            <div key={d.id} className="vz-osd-host" title={d.name}>
              <span className="mono small muted">{DCT.term.hostName(d)}</span>
              <div className="vz-osd-row">
                {Array.from({ length: d.config.driveCount }, (_, i) => <span key={i} className={'vz-osd ' + (!up || (bad.has(i) && !state.incidents.some((x) => x.kind === 'disk_failure' && x.targetId === d.id && x.slot === i && x.status === 'rebuilding')) ? 'down' : bad.has(i) ? 'backfill' : 'up')} />)}
              </div>
            </div>
          );
        })}
        <span className="vz-osd-legend small muted"><span className="vz-osd up" /> up <span className="vz-osd backfill" /> backfill <span className="vz-osd down" /> down</span>
      </div>
    </div>
  );
}

/* ---------------- Cluster ---------------- */
function ClusterLane({ state, snap, cl, board }) {
  const act = useAct();
  const ui = useUI();
  const hl = snap.clusters[cl.id];
  const hosts = V.hostsOf(state, cl);
  const hostDrop = board.drag && board.drag.kind === 'host' && board.drag.from !== cl.id;
  return (
    <section className={'vz-lane' + (hostDrop ? ' host-drop' : '') + (board.over === cl.id ? ' over' : '')}
      onDragOver={(e) => { if (hostDrop) { e.preventDefault(); board.setOver(cl.id); } }}
      onDrop={(e) => {
        e.preventDefault();
        const drag = board.drag; board.endDrag();
        if (!drag || drag.kind !== 'host' || drag.from === cl.id) return;
        if (drag.from) { const r = V.removeHost(state, drag.from, drag.id); if (!r.ok) return act(r); }
        act(V.addHost(state, cl.id, drag.id));
      }}>
      <header className="vz-lane-head">
        <span className={'vz-health ' + HEALTH_TONE[hl.level]}><span className="vz-pulse" />{hl.status}</span>
        <h3><Boxes size={16} /> {cl.name}</h3>
        <span className="muted small">{hosts.length} hosts · quorum {hl.quorum ? hl.up + '/' + hosts.length : 'PERDIDO'} · CPU <span className="mono">{V.baseline(state, cl).qemu}</span></span>
        <div className="spacer" />
        {cl.storage === 'ceph'
          ? <Badge tone="blue"><Database size={11} className="inline-ico" /> Ceph RBD</Badge>
          : <button className="btn tiny" onClick={() => act(V.enableCeph(state, cl.id))} title="Exige 3 hosts e rede de 10 Gbps"><Database size={12} /> Ativar Ceph</button>}
        <Switch on={cl.ha} disabled={cl.storage !== 'ceph' && !cl.ha} onChange={(on) => act(V.setHA(state, cl.id, on))} title={cl.storage !== 'ceph' ? 'HA exige Ceph' : 'Religa as VMs quando um host cai (fencing via BMC)'}><ShieldCheck size={12} /> HA</Switch>
        <button className="icon-btn sm" title="Desfazer cluster" onClick={() => ui.confirm({ title: 'Desfazer ' + cl.name, text: 'Os hosts voltam a ser independentes: sem live migration nem HA.', confirmLabel: 'Desfazer', danger: true, onConfirm: () => act(V.remove(state, cl.id)) })}><X size={14} /></button>
      </header>
      {hl.msgs.length > 0 && <div className={'vz-banner ' + HEALTH_TONE[hl.level]}>{hl.msgs.map((m) => <div key={m}>{m}</div>)}</div>}
      {cl.storage === 'ceph' && <CephStrip state={state} snap={snap} cl={cl} />}
      <div className="vz-hosts">
        {hosts.map((d) => <HostCard key={d.id} state={state} snap={snap} d={d} cl={cl} board={board} />)}
        {hostDrop && <div className="vz-host add"><Plus size={18} /> Solte para adicionar a {cl.name}</div>}
      </div>
    </section>
  );
}

/* ---------------- Hosts avulsos + novo cluster ---------------- */
function Standalone({ state, snap, board }) {
  const act = useAct();
  const free = DCT.sim.infra.servers(state).filter((d) => !V.clusterOf(state, d.id));
  const [draft, setDraft] = useState([]);
  const [name, setName] = useState('');
  const [ceph, setCeph] = useState(true);
  const [ha, setHa] = useState(true);
  const picked = draft.filter((id) => free.some((d) => d.id === id));
  const fromCluster = board.drag && board.drag.kind === 'host' && board.drag.from;
  const create = () => {
    const r = act(V.create(state, name || 'cluster-' + String(state.clusters.length + 1).padStart(2, '0'), picked, { storage: ceph ? 'ceph' : 'local', ha: ceph && ha }), { sound: 'success' });
    if (r.ok) { setDraft([]); setName(''); }
  };
  return (
    <div className="vz-bottom">
      <section className={'vz-lane loose' + (fromCluster ? ' host-drop' : '') + (board.over === 'loose' ? ' over' : '')}
        onDragOver={(e) => { if (fromCluster) { e.preventDefault(); board.setOver('loose'); } }}
        onDrop={(e) => { e.preventDefault(); const drag = board.drag; board.endDrag(); if (drag && drag.kind === 'host' && drag.from) act(V.removeHost(state, drag.from, drag.id)); }}>
        <header className="vz-lane-head">
          <h3><Server size={16} /> Hosts avulsos</h3>
          <span className="muted small">sem live migration nem HA — arraste para um cluster</span>
        </header>
        <div className="vz-hosts">
          {free.map((d) => <HostCard key={d.id} state={state} snap={snap} d={d} cl={null} board={board} />)}
          {!free.length && <div className="vz-empty">Todos os hosts estão em clusters.</div>}
        </div>
      </section>
      <section className={'vz-new' + (board.drag && board.drag.kind === 'host' && !board.drag.from ? ' host-drop' : '') + (board.over === 'new' ? ' over' : '')}
        onDragOver={(e) => { if (board.drag && board.drag.kind === 'host' && !board.drag.from) { e.preventDefault(); board.setOver('new'); } }}
        onDrop={(e) => { e.preventDefault(); const drag = board.drag; board.endDrag(); if (drag && drag.kind === 'host' && !drag.from && !draft.includes(drag.id)) { play('click'); setDraft([...picked, drag.id]); } }}>
        <h3><Plus size={16} /> Novo cluster</h3>
        <div className="vz-draft">
          {picked.length ? picked.map((id) => {
            const d = DCT.sim.infra.deviceById(state, id);
            return <span key={id} className="vz-draft-host">{d.name} <span className="muted">{V.cpuVendor(d)}</span><button onClick={() => setDraft(picked.filter((x) => x !== id))}><X size={11} /></button></span>;
          }) : <span className="muted small">Arraste hosts avulsos para cá (ou clique abaixo).</span>}
        </div>
        {free.filter((d) => !picked.includes(d.id)).length > 0 && (
          <div className="vz-quickadd">{free.filter((d) => !picked.includes(d.id)).map((d) => <button key={d.id} className="chip" onClick={() => setDraft([...picked, d.id])}>+ {d.name}</button>)}</div>
        )}
        <input className="input" placeholder="nome (ex.: prod-01)" value={name} onChange={(e) => setName(e.target.value)} />
        <Switch on={ceph} onChange={setCeph} title="Réplica 3 · ≥ 3 hosts · rede ≥ 10 Gbps"><Database size={12} /> Storage Ceph</Switch>
        <Switch on={ceph && ha} disabled={!ceph} onChange={setHa} title="Religa as VMs quando um host cai"><ShieldCheck size={12} /> HA</Switch>
        <button className="btn primary" disabled={picked.length < 2} onClick={create}><Boxes size={14} /> Criar com {picked.length} host(s)</button>
      </section>
    </div>
  );
}

/* ---------------- Detalhes da VM ---------------- */
function VmDrawer({ state, snap, id, onClose }) {
  const act = useAct();
  const ui = useUI();
  const c = state.contracts.find((x) => x.id === id);
  if (!c) return null;
  const info = snap.contracts[c.id];
  const host = DCT.sim.infra.deviceById(state, c.serverId);
  const cl = V.clusterOf(state, c.serverId);
  const m = V.migrationOf(state, c.id);
  const st = DCT.sim.vms.state(state, c);
  const name = DCT.sim.vms.name(state, c);
  const targets = DCT.sim.infra.servers(state).filter((d) => d.id !== c.serverId)
    .map((d) => ({ d, p: V.plan(state, c.id, d.id, { snap }) }))
    .sort((a, b) => Number(b.p.ok) - Number(a.p.ok) || (a.p.hours || 99) - (b.p.hours || 99));
  return (
    <aside className="vz-drawer">
      <header>
        <span className="vz-vm-dot big" style={{ '--vm': TYPE_COLOR[c.type] }} />
        <div><b>{c.client}</b><div className="mono small muted">{name}</div></div>
        <div className="spacer" />
        <button className="icon-btn sm" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="vz-dl">
        <span>Tipo</span><b>{TYPES[c.type].label}</b>
        <span>Host</span><b>{host ? host.name : '?'} {cl && <span className="muted">· {cl.name}</span>}</b>
        <span>Recursos</span><b>{c.req.vcpu} vCPU · {U.fmtRam(c.req.ramGB)} · {U.fmtStorage(c.req.storageGB)}</b>
        <span>Disco</span><b>{V.storageCluster(state, c) ? 'Ceph RBD (rbd/' + name + ')' : 'qcow2 local em ' + (host ? host.name : '?')}</b>
        <span>libvirt</span><b><Badge tone={st === 'running' ? 'green' : st === 'crashed' ? 'red' : 'amber'}>{st}</Badge></b>
        <span>Serviço</span><b><Badge tone={info.level === 'ok' ? 'green' : info.level === 'warn' ? 'amber' : 'red'}>{info.label}</Badge></b>
        <span>SLA</span><b>{U.fmtPct(c.sla)} · mês: <span className={info.monthAvail < c.sla ? 'c-red' : 'c-green'}>{U.fmtPct(info.monthAvail, 3)}</span></b>
      </div>
      {m ? (
        <div className="vz-drawer-mig">
          <div className="small"><Activity size={12} className="inline-ico" /> {MODE_LABEL[m.mode]} → <b>{DCT.sim.infra.deviceById(state, m.to).name}</b> · {U.fmtStorage(m.dataGB)} a {DCT.sim.dcim.fmtMbps(m.mbps)}</div>
          <Meter value={V.progress(state, m)} max={1} tone={m.mode === 'cold' ? 'amber' : 'blue'} small />
          <button className="btn small ghost" onClick={() => act(V.cancelMigration(state, c.id))}>Cancelar migração</button>
        </div>
      ) : (
        <div className="vz-targets">
          <h4><ArrowRightLeft size={13} /> Migrar para</h4>
          {targets.map(({ d, p }) => (
            <button key={d.id} className={'vz-target' + (p.ok ? (p.mode === 'cold' ? ' cold' : ' ok') : ' no')} disabled={!p.ok}
              title={p.ok ? '' : p.msg}
              onClick={() => (p.mode === 'cold'
                ? ui.confirm({ title: 'Migração a frio', danger: true, confirmLabel: 'Desligar e migrar', text: 'A VM fica desligada por ~' + V.fmtH(p.hours) + ' (conta contra o SLA).', onConfirm: () => act(V.migrate(state, c.id, d.id)) })
                : act(V.migrate(state, c.id, d.id)))}>
              <b>{d.name}</b>
              <span>{p.ok ? MODE_LABEL[p.mode] + ' · ~' + V.fmtH(p.hours) : p.msg}</span>
            </button>
          ))}
        </div>
      )}
      <div className="vz-drawer-actions">
        <button className="btn small" onClick={() => ui.openTerminal(['ssh ' + DCT.term.hostName(host), 'virsh dominfo ' + name])}><SquareTerminal size={13} /> virsh dominfo</button>
        {st === 'crashed' && <button className="btn small primary" onClick={() => act(DCT.sim.vms.reset(state, c).ok ? { ok: true, msg: 'VM reiniciada (virsh reset).' } : { ok: false, msg: 'Não foi possível reiniciar.' })}><RotateCcw size={13} /> virsh reset</button>}
      </div>
    </aside>
  );
}

/* ---------------- Página ---------------- */
export default function Virtualization() {
  const { state, snap } = useGame();
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [selected, setSelected] = useState(null);
  const verdicts = useMemo(() => {
    if (!drag || drag.kind !== 'vm') return {};
    const out = {};
    for (const d of DCT.sim.infra.servers(state)) {
      const c = state.contracts.find((x) => x.id === drag.id);
      out[d.id] = c && c.serverId === d.id ? { ok: false, msg: 'A VM já está aqui' } : V.plan(state, drag.id, d.id, { snap });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);
  const board = {
    drag, over, setOver, verdicts, selected,
    startDrag: (x) => { setDrag(x); play('click'); },
    endDrag: () => { setDrag(null); setOver(null); },
    select: (id) => setSelected((s) => (s === id ? null : id)),
  };
  const events = state.log.filter((l) => VIRT_LOG.test(l.msg)).slice(0, 6);
  const inCluster = state.contracts.filter((c) => V.clusterOf(state, c.serverId)).length;
  const haVms = state.contracts.filter((c) => { const cl = V.clusterOf(state, c.serverId); return cl && cl.ha; }).length;
  const servers = DCT.sim.infra.servers(state);

  return (
    <div className={'view-scroll vz' + (drag ? ' dragging' : '')}>
      <div className="vz-top">
        <div>
          <h1 className="view-title">Virtualização</h1>
          <p className="muted small">Arraste uma VM para outro host para migrá-la — o host mostra antes se vai ser <b className="c-green">live</b>, <b className="c-amber">a frio</b> ou impossível. Arraste hosts entre clusters. Clique numa VM para detalhes.</p>
        </div>
        <div className="vz-kpis">
          <div><span>{state.contracts.length}</span>VMs</div>
          <div><span>{inCluster}</span>em cluster</div>
          <div><span className={haVms ? 'c-green' : ''}>{haVms}</span>com HA</div>
          <div><span className={state.migrations.length ? 'c-blue' : ''}>{state.migrations.length}</span>migrando</div>
          <div><span>{state.stats.liveMigrations || 0}</span>live migrations</div>
          <div><span className={state.stats.haRestarts ? 'c-amber' : ''}>{state.stats.haRestarts || 0}</span>restarts HA</div>
        </div>
      </div>
      <div className={'vz-layout' + (selected ? ' with-drawer' : '')}>
        <div className="vz-board">
          {!servers.length && <Empty>Nenhum servidor instalado. Compre servidores na Loja e instale num rack.</Empty>}
          {state.clusters.map((cl) => <ClusterLane key={cl.id} state={state} snap={snap} cl={cl} board={board} />)}
          {servers.length > 0 && <Standalone state={state} snap={snap} board={board} />}
          {events.length > 0 && (
            <section className="vz-events">
              <h4><Zap size={13} /> Atividade</h4>
              {events.map((l, i) => <div key={i} className={'vz-ev lvl-' + l.level}><span className="mono muted">{U.fmtDate(l.h ?? l.hour ?? 0).slice(-5)}</span> {l.msg}</div>)}
            </section>
          )}
        </div>
        {selected && <VmDrawer state={state} snap={snap} id={selected} onClose={() => setSelected(null)} />}
      </div>
    </div>
  );
}
