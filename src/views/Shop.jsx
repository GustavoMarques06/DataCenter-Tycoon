/**
 * Loja: equipamentos de piso, servidores configuráveis, rede, serviços de link e estoque.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, CFG, specsOf, itemSpecs, inventoryGroups } from '../ui/helpers';
import { Panel, Badge, Empty } from '../components/common';
import { Modal } from '../components/Overlays';
import EquipmentArt from '../components/EquipmentArt';
import { play } from '../ui/sound';
import { Globe, ShieldCheck, Package, SlidersHorizontal, AlertTriangle, Lock } from 'lucide-react';

const LEVELS = DCT.data.levels;
/** Selo de trava por nível da instalação (null se liberado). */
function LockBadge({ state, kind, id }) {
  const lv = DCT.sim.progression.minLevel(kind, id);
  if (lv <= state.level) return null;
  return <span className="lock-badge" title={'Exige ' + LEVELS[lv - 1].name + ' (Empresa)'}><Lock size={11} /> Nível {lv}</span>;
}

const HW = DCT.data.hw;

const SECTIONS = [
  { title: 'Servidores', cats: ['server'] },
  { title: 'Rede', cats: ['router', 'switch'] },
  { title: 'Racks', cats: ['rack'] },
  { title: 'Refrigeração', cats: ['cooling'] },
  { title: 'Energia', cats: ['ups', 'panel', 'generator'] },
];

function ItemCard({ state, id }) {
  const ui = useUI();
  const act = useAct();
  const m = EQ[id];
  const owned = DCT.sim.infra.inventoryCount(state, id);
  const placeable = m.kind === 'floor' && owned > 0;
  const locked = !DCT.sim.progression.allowed(state, 'equipment', id);
  return (
    <div className={'shop-card' + (locked ? ' locked' : '')}>
      <EquipmentArt model={id} />
      <div className="shop-card-head">
        <b className="shop-name">{m.name}</b>
        {owned > 0 && <Badge tone="blue">{owned} no estoque</Badge>}
        <LockBadge state={state} kind="equipment" id={id} />
      </div>
      <div className="specs">{specsOf(id).map((s) => <span key={s}>{s}</span>)}</div>
      <p className="muted small">{m.desc}</p>
      <div className="shop-card-foot">
        <span className="price">{U.fmtMoney(m.cost)}</span>
        <div className="spacer" />
        {placeable && (
          <button className="btn small" onClick={() => { play('click'); ui.setBuildModel(id); ui.setView('floor'); }}>Posicionar</button>
        )}
        <button className="btn small primary" disabled={locked || state.money < m.cost} onClick={() => act(DCT.sim.infra.buy(state, id), { sound: 'click' })}>{locked ? <><Lock size={12} /> Bloqueado</> : 'Comprar'}</button>
      </div>
    </div>
  );
}

function ServerCard({ state, id, onCustomize }) {
  const act = useAct();
  const m = EQ[id];
  const owned = DCT.sim.infra.inventoryCount(state, id);
  const presets = Object.entries(m.presets);
  const [sel, setSel] = useState(presets[0][0]);
  const cfg = m.presets[sel];
  const sp = DCT.sim.hw.specs({ model: id, config: cfg });
  return (
    <div className="shop-card server-card">
      <EquipmentArt model={id} config={cfg} />
      <div className="shop-card-head">
        <b className="shop-name">{m.name}</b>
        {owned > 0 && <Badge tone="blue">{owned} no estoque</Badge>}
      </div>
      <div className="specs">{specsOf(id).map((s) => <span key={s}>{s}</span>)}</div>
      <div className="preset-tabs">
        {presets.map(([name]) => (
          <button key={name} className={'chip' + (name === sel ? ' on' : '')} onClick={() => setSel(name)}>{name}</button>
        ))}
      </div>
      <ConfigSummary model={id} config={cfg} />
      <div className="shop-card-foot">
        <span className="price">{U.fmtMoney(sp.price)}</span>
        <div className="spacer" />
        <button className="btn small" onClick={() => onCustomize(id, cfg)}><SlidersHorizontal size={13} /> Personalizar</button>
        <button className="btn small primary" disabled={state.money < sp.price}
          onClick={() => act(DCT.sim.infra.buy(state, id, cfg), { sound: 'click' })}>Comprar</button>
      </div>
    </div>
  );
}

function ConfigSummary({ model, config }) {
  const d = DCT.sim.hw.describe(model, config);
  return (
    <dl className="cfg-sum">
      <dt>CPU</dt><dd>{d.cpu}</dd>
      <dt>RAM</dt><dd>{d.mem}</dd>
      <dt>Discos</dt><dd>{d.disks}</dd>
      <dt>RAID</dt><dd>{d.raid}</dd>
      <dt>Fontes</dt><dd>{d.psu}</dd>
    </dl>
  );
}

/* ---------------- Configurador de servidor ---------------- */

function Field({ label, children, hint }) {
  return (
    <label className="cfg-field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

function Configurator({ state, model, initial, onClose }) {
  const act = useAct();
  const H = DCT.sim.hw;
  const m = EQ[model];
  const [c, setC] = useState(() => ({ ...initial }));
  const set = (k, v) => setC((p) => ({ ...p, [k]: typeof p[k] === 'number' ? Number(v) : v }));

  const cpus = Object.entries(HW.cpus).filter(([, x]) => x.socket === m.cpuSocket);
  const mems = Object.entries(HW.memory).filter(([, x]) => x.type === m.memType);
  const drives = Object.entries(HW.drives).filter(([, x]) => m.ifaces.includes(x.iface));
  const slots = H.usableDimmSlots(model, c.cpuCount);
  const memCounts = [1, 2, 4, 6, 8, 12, 16, 20, 24, 32].filter((n) => n <= slots && n >= c.cpuCount);
  if (!memCounts.includes(c.memCount)) memCounts.push(c.memCount), memCounts.sort((a, b) => a - b);

  const errs = H.configErrors(model, c);
  const valid = !errs.length;
  const sp = valid ? H.specs({ model, config: c }) : null;
  const nominal = H.configNominalW(model, c);
  const psuW = HW.psus[c.psu] ? HW.psus[c.psu].w : 0;
  const parts = [
    ['Chassi ' + m.name, m.cost],
    [c.cpuCount + '× ' + (HW.cpus[c.cpu]?.name || '—'), (HW.cpus[c.cpu]?.price || 0) * c.cpuCount],
    [c.memCount + '× ' + (HW.memory[c.mem]?.name || '—'), (HW.memory[c.mem]?.price || 0) * c.memCount],
    [c.driveCount + '× ' + (HW.drives[c.drive]?.name || '—'), (HW.drives[c.drive]?.price || 0) * c.driveCount],
    [c.psuCount + '× ' + (HW.psus[c.psu]?.name || '—'), (HW.psus[c.psu]?.price || 0) * c.psuCount],
  ];
  const total = parts.reduce((s, p) => s + p[1], 0);

  const buy = () => { if (act(DCT.sim.infra.buy(state, model, c), { sound: 'click' }).ok) onClose(); };

  return (
    <Modal title={'Configurar ' + m.name} onClose={onClose} className="wide"
      actions={<>
        <span className="cfg-total">Total <b>{U.fmtMoney(total)}</b></span>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!valid || state.money < total} onClick={buy}>Comprar</button>
      </>}>
      <div className="cfg-layout">
        <div className="cfg-preview">
          <EquipmentArt model={model} config={c} />
          <div className="specs">{specsOf(model).map((s) => <span key={s}>{s}</span>)}</div>
          {sp && (
            <div className="cfg-specs">
              <div><b>{sp.vcpu}</b><span>vCPU ({sp.cores} núcleos)</span></div>
              <div><b>{U.fmtRam(sp.ramGB)}</b><span>RAM</span></div>
              <div><b>{U.fmtStorage(sp.storageGB)}</b><span>úteis de {U.fmtStorage(sp.rawGB)}</span></div>
              <div><b>{sp.raidTolerance}</b><span>disco(s) podem falhar</span></div>
            </div>
          )}
          <div className="cfg-power">
            <span>Consumo máximo</span>
            <b className={nominal > psuW ? 'c-red' : ''}>{U.fmtNum(nominal)} W / fonte {psuW} W</b>
            <div className="meter small"><div className={'meter-fill ' + (nominal > psuW ? 'bg-red' : nominal > psuW * 0.8 ? 'bg-amber' : 'bg-green')} style={{ width: Math.min(100, (nominal / Math.max(1, psuW)) * 100) + '%' }} /></div>
            <small className="muted">{U.fmtNum(nominal * 3.412)} BTU/h · ocioso ~{U.fmtNum(nominal * 0.45)} W</small>
          </div>
          <table className="cfg-parts">
            <tbody>{parts.map(([n, v]) => <tr key={n}><td>{n}</td><td className="right">{U.fmtMoney(v)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="cfg-form">
          <Field label="Processador" hint={'Soquete ' + m.cpuSocket}>
            <div className="cfg-row">
              <select value={c.cpu} onChange={(e) => set('cpu', e.target.value)}>
                {cpus.map(([id, x]) => <option key={id} value={id}>{x.name} — {x.cores}C/{x.threads}T {x.ghz} GHz {x.tdp} W · {U.fmtMoney(x.price)}</option>)}
              </select>
              <select value={c.cpuCount} onChange={(e) => set('cpuCount', e.target.value)} disabled={m.sockets === 1}>
                {range(1, m.sockets).map((n) => <option key={n} value={n}>{n}×</option>)}
              </select>
            </div>
          </Field>
          <Field label="Memória" hint={m.memType + ' · ' + slots + ' slots disponíveis com ' + c.cpuCount + ' CPU(s)'}>
            <div className="cfg-row">
              <select value={c.mem} onChange={(e) => set('mem', e.target.value)}>
                {mems.map(([id, x]) => <option key={id} value={id}>{x.name} · {U.fmtMoney(x.price)}</option>)}
              </select>
              <select value={c.memCount} onChange={(e) => set('memCount', e.target.value)}>
                {memCounts.map((n) => <option key={n} value={n}>{n}×</option>)}
              </select>
            </div>
          </Field>
          <Field label="Discos" hint={m.bays + ' baias · interfaces ' + m.ifaces.join(', ')}>
            <div className="cfg-row">
              <select value={c.drive} onChange={(e) => set('drive', e.target.value)}>
                {drives.map(([id, x]) => <option key={id} value={id}>{x.name} — {x.iface} {x.media} · {U.fmtMoney(x.price)}</option>)}
              </select>
              <select value={c.driveCount} onChange={(e) => set('driveCount', e.target.value)}>
                {range(1, m.bays).map((n) => <option key={n} value={n}>{n}×</option>)}
              </select>
            </div>
          </Field>
          <Field label="RAID" hint={HW.raid[c.raid] ? 'Tolera ' + HW.raid[c.raid].tolerance + ' falha(s) de disco' : ''}>
            <select value={c.raid} onChange={(e) => set('raid', e.target.value)}>
              {Object.entries(HW.raid).map(([id, x]) => <option key={id} value={id}>{x.name}</option>)}
            </select>
          </Field>
          <Field label="Fontes de alimentação" hint={m.psuSlots > 1 ? 'Com 2 fontes (1+1) o servidor sobrevive à falha de uma delas' : 'Chassi com fonte única'}>
            <div className="cfg-row">
              <select value={c.psu} onChange={(e) => set('psu', e.target.value)}>
                {m.psuOptions.map((id) => <option key={id} value={id}>{HW.psus[id].name} · {U.fmtMoney(HW.psus[id].price)}</option>)}
              </select>
              <select value={c.psuCount} onChange={(e) => set('psuCount', e.target.value)} disabled={m.psuSlots === 1}>
                {range(1, m.psuSlots).map((n) => <option key={n} value={n}>{n}×</option>)}
              </select>
            </div>
          </Field>
          <div className="cfg-presets">
            <span className="muted small">Presets:</span>
            {Object.entries(m.presets).map(([name, p]) => (
              <button key={name} className="chip" onClick={() => setC({ ...p })}>{name}</button>
            ))}
          </div>
          {errs.length > 0 && (
            <ul className="cfg-errors">
              {errs.map((e) => <li key={e}><AlertTriangle size={13} /> {e}</li>)}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- Serviços e estoque ---------------- */

function Services({ state, snap }) {
  const act = useAct();
  const N = DCT.sim.network;
  const plans = DCT.data.ispPlans;
  return (
    <Panel title={<><Globe size={14} /> Serviços: link de internet</>} right={<span className="muted small">Demanda atual: {U.fmtNum(snap.demandMbps)} Mbps · vazão dos roteadores: {U.fmtNum(snap.net.routerMbps)} Mbps</span>}>
      <div className="plan-grid">
        {Object.entries(plans).map(([id, p]) => {
          const current = state.isp.plan === id;
          const locked = !DCT.sim.progression.allowed(state, 'isp', id);
          return (
            <div key={id} className={'plan' + (current ? ' current' : '') + (locked ? ' locked' : '')}>
              <b>{p.name} <LockBadge state={state} kind="isp" id={id} /></b>
              <span className="price">{p.monthly ? U.fmtMoney(p.monthly) + '/mês' : '—'}</span>
              <button className={'btn small' + (current ? '' : id === 'none' ? ' danger' : ' primary')} disabled={current || locked} onClick={() => act(N.setPlan(state, id))}>
                {current ? 'Plano atual' : id === 'none' ? 'Cancelar link' : 'Contratar'}
              </button>
            </div>
          );
        })}
      </div>
      <div className="redundant">
        <div>
          <b><ShieldCheck size={15} className="c-green inline-ico" /> Link redundante</b> <span className="muted">(segunda operadora, failover automático)</span>
          <div className="muted small">Custa {Math.round(CFG.REDUNDANT_LINK_RATE * 100)}% do plano principal
            {state.isp.plan !== 'none' && ' — ' + U.fmtMoney(plans[state.isp.plan].monthly * CFG.REDUNDANT_LINK_RATE) + '/mês'}.
            Mantém o serviço quando a fibra da operadora principal rompe.</div>
        </div>
        <button className={'btn small' + (state.isp.redundant ? ' danger' : ' primary')} disabled={state.isp.plan === 'none'}
          onClick={() => act(N.setRedundant(state, !state.isp.redundant))}>
          {state.isp.redundant ? 'Cancelar redundância' : 'Contratar redundância'}
        </button>
      </div>
    </Panel>
  );
}

function Inventory({ state }) {
  const act = useAct();
  const groups = inventoryGroups(state);
  return (
    <Panel title={<><Package size={14} /> Estoque</>}>
      {groups.length ? (
        <table className="table">
          <thead><tr><th>Equipamento</th><th>Configuração</th><th>Qtd.</th><th>Revenda</th><th /></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key}>
                <td>{EQ[g.model].name}</td>
                <td className="muted small">{g.config ? itemSpecs(g).join(' · ') : EQ[g.model].kind === 'floor' ? 'Piso' : 'Rack'}</td>
                <td>{g.count}</td>
                <td>{U.fmtMoney(DCT.sim.hw.price(g) * CFG.SELL_RATE)}</td>
                <td className="right"><button className="btn small" onClick={() => act(DCT.sim.infra.sell(state, g.ref))}>Vender 1</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty>Estoque vazio. Equipamentos comprados aparecem aqui até serem instalados.</Empty>}
    </Panel>
  );
}

export default function Shop() {
  const { state, snap } = useGame();
  const [custom, setCustom] = useState(null);
  return (
    <div className="view-scroll">
      <h1 className="view-title">Loja</h1>
      <p className="muted">Equipamentos comprados vão para o estoque. Itens de piso são posicionados em <b>Construção</b>; servidores e equipamentos de rede são instalados selecionando um rack na planta. Servidores são montados peça por peça: escolha um preset ou personalize.</p>
      <Services state={state} snap={snap} />
      {SECTIONS.map((s) => (
        <Panel key={s.title} title={s.title}>
          <div className={'shop-grid' + (s.cats.includes('server') ? ' wide' : '')}>
            {Object.keys(EQ).filter((id) => s.cats.includes(EQ[id].category)).map((id) => (
              EQ[id].category === 'server'
                ? <ServerCard key={id} state={state} id={id} onCustomize={(model, cfg) => { play('click'); setCustom({ model, cfg }); }} />
                : <ItemCard key={id} state={state} id={id} />
            ))}
          </div>
        </Panel>
      ))}
      <Inventory state={state} />
      {custom && <Configurator state={state} model={custom.model} initial={custom.cfg} onClose={() => setCustom(null)} />}
    </div>
  );
}
