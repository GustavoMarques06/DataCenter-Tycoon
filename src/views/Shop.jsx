/**
 * Loja: vitrine por categoria com filtros, barras comparativas, comparação
 * lado a lado, carrinho (compra em lote), configurador de servidor,
 * planos de internet e estoque.
 */
import { useMemo, useState, useSyncExternalStore } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, CFG, specsOf, itemSpecs, inventoryGroups } from '../ui/helpers';
import { Empty } from '../components/common';
import { Modal } from '../components/Overlays';
import EquipmentArt from '../components/EquipmentArt';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import {
  Globe, ShieldCheck, Package, SlidersHorizontal, AlertTriangle, Lock, ShoppingCart, Plus, Minus, X, Search,
  Scale, Trash2, Check, MapPin, Server, Network, Snowflake, Zap, Archive, ArrowRight,
} from 'lucide-react';

const LEVELS = DCT.data.levels;
const HW = DCT.data.hw;

/* ---------------- Carrinho (persiste entre telas) ---------------- */
let cart = [];
const cartSubs = new Set();
const cartEmit = () => { cart = cart.slice(); cartSubs.forEach((f) => f()); };
const cartKey = (model, config) => model + (config ? ':' + JSON.stringify(config) : '');
const Cart = {
  add(model, config, qty = 1) {
    const key = cartKey(model, config);
    const line = cart.find((l) => l.key === key);
    if (line) line.qty += qty; else cart.push({ key, model, config: config ? JSON.parse(JSON.stringify(config)) : null, qty });
    cartEmit();
  },
  set(key, qty) { cart = cart.map((l) => (l.key === key ? { ...l, qty: Math.max(1, qty) } : l)); cartEmit(); },
  remove(key) { cart = cart.filter((l) => l.key !== key); cartEmit(); },
  clear() { cart = []; cartEmit(); },
  replace(lines) { cart = lines.filter((l) => l.qty > 0); cartEmit(); },
};
function useCart() {
  return useSyncExternalStore((cb) => { cartSubs.add(cb); return () => cartSubs.delete(cb); }, () => cart);
}
const unitPrice = (model, config) => DCT.sim.hw.price({ model, config });

/* ---------------- Métricas comparáveis ---------------- */
const gbps = (s) => { const m = /([\d.,]+)\s*GbE/.exec(s || ''); return m ? parseFloat(m[1].replace(',', '.')) : 0; };
const reliab = (afr) => (afr != null ? { label: 'Falhas por ano (AFR)', v: afr, fmt: (x) => U.fmtNum(x, 1) + '%', better: 'low' } : null);

/** [{ label, v, fmt, better: 'high'|'low' }] — a primeira métrica é a principal. */
function metrics(id, config) {
  const m = EQ[id];
  const price = unitPrice(id, config);
  const P = { label: 'Preço', v: price, fmt: U.fmtMoney, better: 'low', price: true };
  let rows;
  switch (m.category) {
    case 'server': {
      const sp = DCT.sim.hw.specs({ model: id, config });
      rows = [
        { label: 'vCPU', v: sp.vcpu, fmt: (x) => U.fmtNum(x), better: 'high' },
        { label: 'Memória', v: sp.ramGB, fmt: U.fmtRam, better: 'high' },
        { label: 'Armazenamento útil', v: sp.storageGB, fmt: U.fmtStorage, better: 'high' },
        { label: 'Consumo máximo', v: sp.nominalW, fmt: (x) => U.fmtNum(x) + ' W', better: 'low' },
        { label: 'Discos que podem falhar', v: sp.raidTolerance, fmt: (x) => String(x), better: 'high' },
        { label: 'Altura', v: m.units, fmt: (x) => x + 'U', better: 'low' },
        { label: 'Preço por vCPU', v: price / Math.max(1, sp.vcpu), fmt: U.fmtMoney, better: 'low' },
      ];
      break;
    }
    case 'switch':
      rows = [
        { label: 'Portas', v: m.ports, fmt: (x) => String(x), better: 'high' },
        { label: 'Velocidade por porta', v: gbps(m.speed), fmt: (x) => U.fmtNum(x) + ' Gbps', better: 'high' },
        { label: 'Consumo', v: m.powerW, fmt: (x) => x + ' W', better: 'low' },
        { label: 'Fontes', v: m.psus, fmt: (x) => (x > 1 ? '1+1' : 'única'), better: 'high' },
        reliab(m.afr),
      ];
      break;
    case 'router':
      rows = [
        { label: 'Vazão roteada', v: m.throughputMbps / 1000, fmt: (x) => U.fmtNum(x, x < 10 ? 1 : 0) + ' Gbps', better: 'high' },
        { label: 'Portas', v: m.ports, fmt: (x) => String(x), better: 'high' },
        { label: 'Consumo', v: m.powerW, fmt: (x) => x + ' W', better: 'low' },
        { label: 'Fontes', v: m.psus, fmt: (x) => (x > 1 ? '1+1' : 'única'), better: 'high' },
        reliab(m.afr),
      ];
      break;
    case 'rack':
      rows = [
        { label: 'Capacidade da PDU', v: m.maxKW, fmt: (x) => x + ' kW', better: 'high' },
        { label: 'Altura útil', v: m.units, fmt: (x) => x + 'U', better: 'high' },
      ];
      break;
    case 'cooling':
      rows = [
        { label: 'Capacidade', v: m.coolingKW, fmt: (x) => U.fmtNum(x, 1) + ' kW', better: 'high' },
        { label: 'Eficiência (kW frio / kW)', v: m.coolingKW / m.powerKW, fmt: (x) => U.fmtNum(x, 1) + '×', better: 'high' },
        { label: 'Consumo', v: m.powerKW, fmt: (x) => U.fmtNum(x, 1) + ' kW', better: 'low' },
        reliab(m.afr),
      ];
      break;
    case 'ups':
      rows = [
        { label: 'Potência', v: m.capacityKW, fmt: (x) => x + ' kW', better: 'high' },
        { label: 'Bateria', v: m.batteryKWh, fmt: (x) => U.fmtNum(x, 1) + ' kWh', better: 'high' },
        { label: 'Autonomia a plena carga', v: (m.batteryKWh / m.capacityKW) * 60, fmt: (x) => U.fmtNum(x, 0) + ' min', better: 'high' },
        reliab(m.afr),
      ];
      break;
    case 'generator':
      rows = [
        { label: 'Potência', v: m.capacityKW, fmt: (x) => x + ' kW', better: 'high' },
        { label: 'Diesel por hora', v: m.fuelPerHour, fmt: U.fmtMoney, better: 'low' },
        reliab(m.afr),
      ];
      break;
    case 'panel':
      rows = [{ label: 'Capacidade extra', v: m.supplyKW, fmt: (x) => '+' + x + ' kW', better: 'high' }];
      break;
    default: rows = [];
  }
  return rows.filter(Boolean).concat([P]);
}

const TABS = [
  { id: 'server', label: 'Servidores', icon: Server, cats: ['server'] },
  { id: 'net', label: 'Rede', icon: Network, cats: ['switch', 'router'] },
  { id: 'rack', label: 'Racks', icon: Archive, cats: ['rack'] },
  { id: 'cooling', label: 'Refrigeração', icon: Snowflake, cats: ['cooling'] },
  { id: 'power', label: 'Energia', icon: Zap, cats: ['ups', 'panel', 'generator'] },
  { id: 'isp', label: 'Internet', icon: Globe },
  { id: 'stock', label: 'Estoque', icon: Package },
];
const SORTS = { rec: 'Recomendado', cheap: 'Menor preço', exp: 'Maior preço', perf: 'Mais capacidade' };

function LockBadge({ state, kind, id }) {
  const lv = DCT.sim.progression.minLevel(kind, id);
  if (lv <= state.level) return null;
  return <span className="lock-badge" title={'Exige ' + LEVELS[lv - 1].name + ' (Empresa)'}><Lock size={11} /> Nível {lv}</span>;
}

function Stepper({ value, onChange, min = 1, max = 99 }) {
  return (
    <div className="sp-step">
      <button onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}><Minus size={12} /></button>
      <span>{value}</span>
      <button onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}><Plus size={12} /></button>
    </div>
  );
}

/* ---------------- Cartão de produto ---------------- */
function ProductCard({ state, id, maxes, comparing, onCompare, onCustomize }) {
  const act = useAct();
  const m = EQ[id];
  const isServer = m.category === 'server';
  const presets = isServer ? Object.entries(m.presets) : [];
  const [preset, setPreset] = useState(presets.length ? presets[0][0] : null);
  const [qty, setQty] = useState(1);
  const config = isServer ? m.presets[preset] : null;
  const price = unitPrice(id, config);
  const owned = DCT.sim.infra.inventoryCount(state, id);
  const locked = !DCT.sim.progression.allowed(state, 'equipment', id);
  const rows = metrics(id, config).filter((r) => !r.price);
  const shown = rows.slice(0, isServer ? 4 : 3);
  const total = price * qty;

  const buyNow = () => {
    let n = 0, last = null;
    for (let i = 0; i < qty; i++) { last = DCT.sim.infra.buy(state, id, config); if (!last.ok) break; n++; }
    if (n === qty) act({ ok: true, msg: (qty > 1 ? qty + '× ' : '') + m.name + ' comprado(s) por ' + U.fmtMoney(total) + '.' }, { sound: 'click' });
    else act(n ? { ok: false, msg: 'Comprados ' + n + ' de ' + qty + '. ' + last.msg } : last);
  };

  return (
    <div className={'sp-card' + (locked ? ' locked' : '') + (comparing ? ' comparing' : '')}>
      <div className="sp-stage">
        <span className="sp-vendor">{m.vendor}</span>
        <label className={'sp-cmp' + (comparing ? ' on' : '')} title="Comparar">
          <input type="checkbox" checked={comparing} onChange={() => onCompare(id, config)} /><Scale size={12} /> Comparar
        </label>
        <EquipmentArt model={id} config={config} />
        {owned > 0 && <span className="sp-owned">{owned} no estoque</span>}
        {locked && <div className="sp-lock"><Lock size={18} /><LockBadge state={state} kind="equipment" id={id} /><small>Evolua a instalação na Empresa</small></div>}
      </div>
      <div className="sp-body">
        <b className="sp-name">{m.name}</b>
        <div className="sp-tags">{specsOf(id).slice(0, isServer ? 3 : 4).map((s) => <span key={s}>{s}</span>)}</div>
        {isServer && (
          <div className="sp-presets">
            {presets.map(([name]) => <button key={name} className={'chip' + (name === preset ? ' on' : '')} onClick={() => setPreset(name)}>{name}</button>)}
          </div>
        )}
        <div className="sp-bars">
          {shown.map((r) => (
            <div key={r.label} className="sp-bar" title={r.label + ': ' + r.fmt(r.v) + (r.better === 'low' ? ' (menor é melhor)' : '')}>
              <span>{r.label}</span>
              <div><i className={r.better === 'low' ? 'low' : ''} style={{ width: Math.max(3, (r.v / (maxes[r.label] || r.v || 1)) * 100) + '%' }} /></div>
              <b>{r.fmt(r.v)}</b>
            </div>
          ))}
        </div>
        {!isServer && <p className="sp-desc">{m.desc}</p>}
        {isServer && <button className="link sp-custom" onClick={() => onCustomize(id, config)}><SlidersHorizontal size={12} /> Personalizar peças</button>}
      </div>
      <div className="sp-foot">
        <div className="sp-price">
          <b>{U.fmtMoney(price)}</b>
          {qty > 1 && <small>{qty}× = {U.fmtMoney(total)}</small>}
        </div>
        <Stepper value={qty} onChange={setQty} />
        <button className="btn small icon" title="Adicionar ao carrinho" disabled={locked} onClick={() => { play('click'); Cart.add(id, config, qty); setQty(1); }}><ShoppingCart size={14} /></button>
        <button className="btn small primary" disabled={locked || state.money < price} onClick={buyNow}>{locked ? <><Lock size={12} /> Bloqueado</> : 'Comprar'}</button>
      </div>
    </div>
  );
}

/* ---------------- Comparação lado a lado ---------------- */
function Compare({ list, onRemove, onClear }) {
  if (!list.length) return null;
  const all = list.map((c) => ({ ...c, rows: metrics(c.id, c.config) }));
  const labels = [...new Set(all.flatMap((c) => c.rows.map((r) => r.label)))];
  return (
    <div className="sp-compare">
      <div className="sp-compare-head"><Scale size={15} /> Comparando {list.length} item(ns) <span className="muted small">· até 4</span><div className="spacer" /><button className="btn small" onClick={onClear}>Limpar</button></div>
      <div className="sp-compare-scroll">
        <table>
          <thead>
            <tr><th />{all.map((c) => (
              <th key={c.key}>
                <div className="sp-cmp-art"><EquipmentArt model={c.id} config={c.config} /></div>
                <div className="sp-cmp-name">{EQ[c.id].name}{c.preset && <small> · {c.preset}</small>}</div>
                <button className="sp-cmp-x" onClick={() => onRemove(c.key)} title="Remover"><X size={12} /></button>
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {labels.map((lab) => {
              const cells = all.map((c) => c.rows.find((r) => r.label === lab));
              const vals = cells.filter(Boolean).map((r) => r.v);
              const best = cells.find(Boolean) && vals.length > 1 && new Set(vals).size > 1
                ? (cells.find(Boolean).better === 'low' ? Math.min(...vals) : Math.max(...vals)) : null;
              return (
                <tr key={lab}>
                  <th>{lab}</th>
                  {cells.map((r, i) => <td key={i} className={r && best != null && r.v === best ? 'best' : ''}>{r ? <>{r.v === best && <Check size={12} />} {r.fmt(r.v)}</> : '—'}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Carrinho ---------------- */
function CartPanel({ state, onClose }) {
  const lines = useCart();
  const act = useAct();
  const total = lines.reduce((s, l) => s + unitPrice(l.model, l.config) * l.qty, 0);
  const lockedLine = lines.find((l) => !DCT.sim.progression.allowed(state, 'equipment', l.model));
  const checkout = () => {
    let bought = 0, spent = 0;
    for (const l of lines) {
      for (let i = 0; i < l.qty; i++) {
        const r = DCT.sim.infra.buy(state, l.model, l.config);
        if (!r.ok) {
          // mantém no carrinho só o que não foi comprado
          const k = lines.indexOf(l);
          Cart.replace([{ ...l, qty: l.qty - i }, ...lines.slice(k + 1)]);
          act({ ok: false, msg: (bought ? 'Comprados ' + bought + ' item(ns) (' + U.fmtMoney(spent) + '). ' : '') + r.msg });
          return;
        }
        bought++; spent += unitPrice(l.model, l.config);
      }
    }
    Cart.clear();
    act({ ok: true, msg: 'Compra concluída: ' + bought + ' item(ns) por ' + U.fmtMoney(spent) + '. Tudo foi para o estoque.' }, { sound: 'success' });
  };
  return (
    <aside className="sp-cart">
      <div className="sp-cart-head"><ShoppingCart size={16} /> Carrinho <span className="muted">({lines.reduce((s, l) => s + l.qty, 0)})</span><div className="spacer" /><button className="sp-x" onClick={onClose}><X size={15} /></button></div>
      {!lines.length ? <div className="sp-cart-empty"><ShoppingCart size={30} /><span>Seu carrinho está vazio.</span><small>Use o botão <ShoppingCart size={11} /> nos produtos para montar um pedido em lote.</small></div> : (
        <>
          <ul className="sp-cart-lines">
            {lines.map((l) => {
              const m = EQ[l.model];
              const p = unitPrice(l.model, l.config);
              return (
                <li key={l.key}>
                  <span className="sp-cart-ic"><CategoryIcon category={m.category} size={16} /></span>
                  <div className="sp-cart-info">
                    <b>{m.name}</b>
                    {l.config && <small>{itemSpecs({ model: l.model, config: l.config }).slice(1, 4).join(' · ')}</small>}
                    <div className="sp-cart-row"><Stepper value={l.qty} onChange={(q) => Cart.set(l.key, q)} /><span>{U.fmtMoney(p * l.qty)}</span></div>
                  </div>
                  <button className="sp-x" onClick={() => Cart.remove(l.key)} title="Remover"><Trash2 size={13} /></button>
                </li>
              );
            })}
          </ul>
          <div className="sp-cart-sum">
            <div><span>Total</span><b>{U.fmtMoney(total)}</b></div>
            <div><span>Saldo depois</span><b className={state.money - total < 0 ? 'c-red' : 'c-green'}>{U.fmtMoney(state.money - total)}</b></div>
            {lockedLine && <div className="c-amber small"><Lock size={11} /> {EQ[lockedLine.model].name} exige nível maior.</div>}
            <button className="btn primary sp-checkout" disabled={state.money < total || !!lockedLine} onClick={checkout}>Finalizar compra <ArrowRight size={14} /></button>
            <button className="link small" onClick={() => Cart.clear()}>Esvaziar carrinho</button>
          </div>
        </>
      )}
    </aside>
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
  const [qty, setQty] = useState(1);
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

  const buy = () => {
    for (let i = 0; i < qty; i++) { const r = DCT.sim.infra.buy(state, model, c); if (!r.ok) { act(r); return; } }
    act({ ok: true, msg: qty + '× ' + m.name + ' montado(s) por ' + U.fmtMoney(total * qty) + '.' }, { sound: 'click' });
    onClose();
  };

  return (
    <Modal title={'Configurar ' + m.name} onClose={onClose} className="wide"
      actions={<>
        <span className="cfg-total">Total <b>{U.fmtMoney(total * qty)}</b>{qty > 1 && <small className="muted"> ({qty}× {U.fmtMoney(total)})</small>}</span>
        <Stepper value={qty} onChange={setQty} />
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn" disabled={!valid} onClick={() => { play('click'); Cart.add(model, c, qty); onClose(); }}><ShoppingCart size={14} /> Adicionar ao carrinho</button>
        <button className="btn primary" disabled={!valid || state.money < total * qty} onClick={buy}>Comprar</button>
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

/* ---------------- Internet ---------------- */
function Internet({ state, snap }) {
  const act = useAct();
  const N = DCT.sim.network;
  const plans = DCT.data.ispPlans;
  const demand = snap.demandMbps;
  const logW = (mbps) => (mbps <= 0 ? 0 : Math.max(4, (Math.log10(mbps) / 4) * 100)); // 1 Mbps..10 Gbps
  return (
    <div className="sp-isp">
      <div className="sp-isp-now">
        <div><span>Demanda dos clientes</span><b>{U.fmtNum(demand)} Mbps</b></div>
        <div><span>Plano atual</span><b>{plans[state.isp.plan].name}</b></div>
        <div><span>Vazão dos roteadores</span><b>{U.fmtNum(snap.net.routerMbps)} Mbps</b></div>
        <div><span>Uso do link</span><b className={snap.congestion > 0.85 ? 'c-red' : snap.congestion > 0.6 ? 'c-amber' : ''}>{U.fmtPct(snap.congestion * 100, 0)}</b></div>
      </div>
      <div className="sp-plans">
        {Object.entries(plans).filter(([id]) => id !== 'none').map(([id, p]) => {
          const current = state.isp.plan === id;
          const locked = !DCT.sim.progression.allowed(state, 'isp', id);
          const fits = p.mbps >= demand;
          return (
            <div key={id} className={'sp-plan' + (current ? ' current' : '') + (locked ? ' locked' : '')}>
              {current && <span className="sp-plan-tag">Plano atual</span>}
              <div className="sp-plan-speed">{p.mbps >= 1000 ? U.fmtNum(p.mbps / 1000) + ' Gbps' : p.mbps + ' Mbps'}</div>
              <div className="sp-plan-name">{p.name} <LockBadge state={state} kind="isp" id={id} /></div>
              <div className="sp-plan-meter" title={'Escala logarítmica · marcador = demanda atual (' + U.fmtNum(demand) + ' Mbps)'}>
                <i style={{ width: logW(p.mbps) + '%' }} />
                {demand > 0 && <em style={{ left: logW(demand) + '%' }} />}
              </div>
              <div className={'sp-plan-fit ' + (fits ? 'ok' : 'bad')}>{fits ? <><Check size={12} /> Atende a demanda atual</> : <><AlertTriangle size={12} /> Abaixo da demanda atual</>}</div>
              <div className="sp-plan-price"><b>{U.fmtMoney(p.monthly)}</b>/mês <small>· {U.fmtMoney(p.monthly / p.mbps)} por Mbps</small></div>
              <button className={'btn small' + (current ? '' : ' primary')} disabled={current || locked} onClick={() => act(N.setPlan(state, id))}>{current ? 'Contratado' : locked ? <><Lock size={12} /> Bloqueado</> : 'Contratar'}</button>
            </div>
          );
        })}
      </div>
      <div className={'sp-redundant' + (state.isp.redundant ? ' on' : '')}>
        <ShieldCheck size={26} />
        <div>
          <b>Link redundante</b> <span className="muted">— segunda operadora com failover automático</span>
          <div className="muted small">Custa {Math.round(CFG.REDUNDANT_LINK_RATE * 100)}% do plano principal
            {state.isp.plan !== 'none' && ' (' + U.fmtMoney(plans[state.isp.plan].monthly * CFG.REDUNDANT_LINK_RATE) + '/mês)'}. Mantém o serviço quando a fibra da operadora principal rompe.</div>
        </div>
        <button className={'btn small' + (state.isp.redundant ? ' danger' : ' primary')} disabled={state.isp.plan === 'none'} onClick={() => act(N.setRedundant(state, !state.isp.redundant))}>
          {state.isp.redundant ? 'Cancelar redundância' : 'Contratar redundância'}
        </button>
      </div>
      {state.isp.plan !== 'none' && <button className="link small danger-link" onClick={() => act(N.setPlan(state, 'none'))}>Cancelar o link de internet</button>}
    </div>
  );
}

/* ---------------- Estoque ---------------- */
function Stock({ state }) {
  const act = useAct();
  const ui = useUI();
  const groups = inventoryGroups(state);
  if (!groups.length) return <Empty>Estoque vazio. Equipamentos comprados aparecem aqui até serem instalados.</Empty>;
  return (
    <div className="sp-stock">
      {groups.map((g) => {
        const m = EQ[g.model];
        const floor = m.kind === 'floor';
        return (
          <div key={g.key} className="sp-stock-card">
            <div className="sp-stock-art"><EquipmentArt model={g.model} config={g.config} /><span className="sp-stock-n">×{g.count}</span></div>
            <b>{m.name}</b>
            <small className="muted">{g.config ? itemSpecs(g).join(' · ') : specsOf(g.model).join(' · ')}</small>
            <div className="sp-stock-foot">
              {floor
                ? <button className="btn small primary" onClick={() => { play('click'); ui.setBuildModel(g.model); ui.setView('floor'); }}><MapPin size={13} /> Posicionar</button>
                : <button className="btn small primary" onClick={() => { play('click'); ui.setView('floor'); }} title="Selecione um rack na Construção e instale pelo painel lateral"><Server size={13} /> Instalar em rack</button>}
              <button className="btn small" onClick={() => act(DCT.sim.infra.sell(state, g.ref))} title={'Revenda por ' + U.fmtMoney(DCT.sim.hw.price(g) * CFG.SELL_RATE)}>Vender 1 · {U.fmtMoney(DCT.sim.hw.price(g) * CFG.SELL_RATE)}</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- Tela ---------------- */
let lastTab = 'server';

export default function Shop() {
  const { state, snap } = useGame();
  const lines = useCart();
  const [tab, setTabRaw] = useState(lastTab);
  const setTab = (t) => { lastTab = t; play('click'); setTabRaw(t); };
  const [q, setQ] = useState('');
  const [vendor, setVendor] = useState(null);
  const [sort, setSort] = useState('rec');
  const [onlyMine, setOnlyMine] = useState(false);
  const [custom, setCustom] = useState(null);
  const [cmp, setCmp] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const T = TABS.find((t) => t.id === tab);
  const stockN = inventoryGroups(state).reduce((s, g) => s + g.count, 0);
  const cartN = lines.reduce((s, l) => s + l.qty, 0);

  const ids = useMemo(() => (T.cats ? Object.keys(EQ).filter((id) => T.cats.includes(EQ[id].category)) : []), [tab]);
  const vendors = [...new Set(ids.map((id) => EQ[id].vendor))];
  const firstCfg = (id) => (EQ[id].presets ? Object.values(EQ[id].presets)[0] : null);
  // Máximos da categoria, para as barras comparativas
  const maxes = useMemo(() => {
    const mx = {};
    for (const id of ids) {
      const cfgs = EQ[id].presets ? Object.values(EQ[id].presets) : [null];
      for (const c of cfgs) for (const r of metrics(id, c)) mx[r.label] = Math.max(mx[r.label] || 0, r.v);
    }
    return mx;
  }, [tab]);
  let list = ids.filter((id) => (!vendor || EQ[id].vendor === vendor)
    && (!q || (EQ[id].name + ' ' + EQ[id].vendor + ' ' + (EQ[id].desc || '')).toLowerCase().includes(q.toLowerCase()))
    && (!onlyMine || DCT.sim.progression.allowed(state, 'equipment', id)));
  const priceOf = (id) => unitPrice(id, firstCfg(id));
  if (sort === 'cheap') list = list.slice().sort((a, b) => priceOf(a) - priceOf(b));
  else if (sort === 'exp') list = list.slice().sort((a, b) => priceOf(b) - priceOf(a));
  else if (sort === 'perf') list = list.slice().sort((a, b) => metrics(b, firstCfg(b))[0].v - metrics(a, firstCfg(a))[0].v);

  const toggleCompare = (id, config) => {
    play('click');
    setCmp((cur) => {
      if (cur.some((c) => c.id === id)) return cur.filter((c) => c.id !== id);
      const preset = config ? Object.entries(EQ[id].presets).find(([, p]) => p === config)?.[0] : null;
      return [...cur, { key: id + ':' + Date.now(), id, config, preset }].slice(-4);
    });
  };

  return (
    <div className={'sp' + (cartOpen ? ' cart-open' : '')}>
      <div className="sp-main view-scroll">
        <div className="sp-top">
          <h1 className="view-title">Loja</h1>
          <span className="sp-balance">Saldo <b className={state.money < 0 ? 'c-red' : ''}>{U.fmtMoney(state.money)}</b></span>
          <div className="spacer" />
          <button className={'sp-cart-btn' + (cartN ? ' has' : '')} onClick={() => { play('click'); setCartOpen(!cartOpen); }}>
            <ShoppingCart size={17} /> Carrinho {cartN > 0 && <span>{cartN}</span>}
          </button>
        </div>
        <nav className="sp-tabs">
          {TABS.map((t) => {
            const Ic = t.icon;
            const n = t.id === 'stock' ? stockN : t.cats ? Object.keys(EQ).filter((id) => t.cats.includes(EQ[id].category)).length : null;
            return (
              <button key={t.id} className={'sp-tab' + (tab === t.id ? ' on' : '')} onClick={() => setTab(t.id)}>
                <Ic size={16} /> {t.label} {n != null && <span className={'sp-tab-n' + (t.id === 'stock' && n ? ' hot' : '')}>{n}</span>}
              </button>
            );
          })}
        </nav>

        {T.cats && (
          <>
            <div className="sp-filters">
              <div className="sp-search"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar modelo, marca…" /></div>
              <div className="sp-vendors">
                <button className={'chip' + (!vendor ? ' on' : '')} onClick={() => setVendor(null)}>Todas as marcas</button>
                {vendors.map((v) => <button key={v} className={'chip' + (vendor === v ? ' on' : '')} onClick={() => setVendor(vendor === v ? null : v)}>{v}</button>)}
              </div>
              <div className="spacer" />
              <label className="toggle small"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Só liberados</label>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </div>
            {tab === 'server' && <p className="sp-note">Servidores são montados peça por peça: escolha um preset ou <b>personalize</b>. Depois de comprar, instale-os num rack pela <b>Construção</b>.</p>}
            <div className={'sp-grid' + (tab === 'server' ? ' wide' : '')}>
              {list.map((id) => (
                <ProductCard key={id} state={state} id={id} maxes={maxes} comparing={cmp.some((c) => c.id === id)}
                  onCompare={toggleCompare} onCustomize={(model, cfg) => { play('click'); setCustom({ model, cfg }); }} />
              ))}
              {!list.length && <Empty>Nenhum produto com esses filtros.</Empty>}
            </div>
            <Compare list={cmp} onRemove={(k) => setCmp((c) => c.filter((x) => x.key !== k))} onClear={() => setCmp([])} />
          </>
        )}
        {tab === 'isp' && <Internet state={state} snap={snap} />}
        {tab === 'stock' && <Stock state={state} />}
      </div>
      {cartOpen && <CartPanel state={state} onClose={() => setCartOpen(false)} />}
      {custom && <Configurator state={state} model={custom.model} initial={custom.cfg} onClose={() => setCustom(null)} />}
    </div>
  );
}
