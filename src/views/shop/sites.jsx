/**
 * Sites da DCNet (a "internet" do jogo). Marcas reais aparecem só como
 * texto e cor; não há logotipos. Distribuidora, marketplace, loja de peças
 * e operadora também usam nomes reais, com ícones genéricos.
 */
import { useMemo, useState } from 'react';
import DCT from '../../game';
import { useUI, useAct } from '../../ui/UIContext';
import { U, EQ, CFG, specsOf, itemSpecs, inventoryGroups } from '../../ui/helpers';
import { Empty } from '../../components/common';
import EquipmentArt from '../../components/EquipmentArt';
import { CategoryIcon } from '../../ui/icons';
import { play } from '../../ui/sound';
import { partLabel } from '../../components/UpgradeModal';
import PartArt from '../../components/PartArt';
import { SiteLogo, VendorMark } from './logos';
import { ProductCard, Compare, metrics, unitPrice, SORTS, LockBadge, Stepper } from './common';
import {
  Globe, ShieldCheck, Package, AlertTriangle, Lock, Check, MapPin, Server, Search, Star, Clock, FileSearch,
  Wrench, Cpu, MemoryStick, HardDrive, PlugZap, Flame, BadgeCheck, TrendingDown, Store, Building2, Truck,
} from 'lucide-react';

/* ---------------- Catálogo de sites ---------------- */
export const SITES = {
  inicio: { name: 'DCNet', url: 'dcnet://inicio', color: '#7b7874', letter: '⌂', kind: 'home' },
  dell: { name: 'Dell Technologies', url: 'dcnet://dell/servidores', color: '#0a6ebd', letter: 'D', kind: 'vendor', vendor: 'Dell', group: 'Fabricantes de servidores', tagline: 'Servidores PowerEdge para todo porte de operação', ship: 'Entrega em 1 dia útil' },
  hpe: { name: 'HPE', url: 'dcnet://hpe/proliant', color: '#01a982', letter: 'H', kind: 'vendor', vendor: 'HPE', group: 'Fabricantes de servidores', tagline: 'Servidores ProLiant com iLO', ship: 'Entrega em 1 dia útil' },
  lenovo: { name: 'Lenovo Data Center', url: 'dcnet://lenovo/thinksystem', color: '#e2231a', letter: 'L', kind: 'vendor', vendor: 'Lenovo', group: 'Fabricantes de servidores', tagline: 'ThinkSystem: confiabilidade e XClarity', ship: 'Entrega em 1 dia útil' },
  supermicro: { name: 'Supermicro', url: 'dcnet://supermicro/servidores', color: '#3d7bd9', letter: 'S', kind: 'vendor', vendor: 'Supermicro', group: 'Fabricantes de servidores', tagline: 'Servidores densos com ótimo custo-benefício', ship: 'Entrega em 1 dia útil' },
  cisco: { name: 'Cisco', url: 'dcnet://cisco/switches', color: '#049fd9', letter: 'C', kind: 'vendor', vendor: 'Cisco', group: 'Rede', tagline: 'Catalyst, Nexus e roteadores ASR' },
  mikrotik: { name: 'MikroTik', url: 'dcnet://mikrotik/produtos', color: '#8b8885', letter: 'M', kind: 'vendor', vendor: 'MikroTik', group: 'Rede', tagline: 'RouterOS: switches e roteadores acessíveis' },
  juniper: { name: 'Juniper Networks', url: 'dcnet://juniper/roteamento', color: '#84b135', letter: 'J', kind: 'vendor', vendor: 'Juniper', group: 'Rede', tagline: 'Roteamento de borda MX' },
  inframax: { name: 'Ingram Micro', url: 'dcnet://ingrammicro.com.br/datacenter', color: '#f59e0b', letter: 'I', kind: 'infra', group: 'Infraestrutura', tagline: 'Racks, refrigeração e energia: APC, Vertiv, Schneider, Stemac, Cummins' },
  serverbazar: { name: 'Mercado Livre', url: 'dcnet://mercadolivre.com.br/servidores', color: '#eab308', letter: 'B', kind: 'used', group: 'Mercados', tagline: 'Usados e seminovos de empresas e leilões. Compre por sua conta e risco.' },
  pecacerta: { name: 'KaBuM!', url: 'dcnet://kabum.com.br/hardware', color: '#22d3ee', letter: 'P', kind: 'parts', group: 'Mercados', tagline: 'Processadores, memória, discos e fontes para upgrade' },
  fibranet: { name: 'Embratel', url: 'dcnet://embratel.com.br/empresas', color: '#a855f7', letter: 'F', kind: 'isp', group: 'Serviços', tagline: 'Link dedicado com SLA para data centers' },
  estoque: { name: 'Intranet — Estoque', url: 'dcnet://intranet/estoque', color: '#aaa6a2', letter: 'E', kind: 'stock', group: 'Intranet', tagline: 'O que a empresa já comprou e ainda não instalou' },
};
const FLOOR_CATS = ['rack', 'cooling', 'ups', 'panel', 'generator'];
const CAT_LABEL = { server: 'Servidores', switch: 'Switches', router: 'Roteadores', rack: 'Racks', cooling: 'Refrigeração', ups: 'UPS / Nobreak', panel: 'Quadros elétricos', generator: 'Geradores' };

export function Favicon({ site, size = 16 }) {
  const S = SITES[site];
  const logo = SiteLogo({ site, size });
  if (logo) return <span className="fav logo" style={{ width: size, height: size }}>{logo}</span>;
  return <span className="fav" style={{ background: S.color, width: size, height: size, fontSize: size * 0.62 }}>{S.letter}</span>;
}

/* ---------------- Página inicial ---------------- */
export function Home({ state, go }) {
  const [q, setQ] = useState('');
  const groups = {};
  for (const [id, s] of Object.entries(SITES)) if (s.group) (groups[s.group] = groups[s.group] || []).push(id);
  const ql = q.trim().toLowerCase();
  const results = [];
  if (ql.length >= 2) {
    for (const id of Object.keys(EQ)) {
      const m = EQ[id];
      if (!(m.name + ' ' + m.vendor + ' ' + (CAT_LABEL[m.category] || '')).toLowerCase().includes(ql)) continue;
      const site = Object.keys(SITES).find((k) => SITES[k].vendor === m.vendor) || (FLOOR_CATS.includes(m.category) ? 'inframax' : null);
      if (site) results.push({ site, title: m.name, sub: SITES[site].name + ' · a partir de ' + U.fmtMoney(unitPrice(id, m.presets ? Object.values(m.presets)[0] : null)) });
    }
    for (const l of DCT.sim.market.listings(state)) if ((EQ[l.model].name + ' usado').toLowerCase().includes(ql)) results.push({ site: 'serverbazar', title: EQ[l.model].name + ' — usado (' + U.fmtNum(l.years, 1) + ' anos)', sub: 'ServerBazar · ' + U.fmtMoney(l.price) + ' · ' + l.seller });
    for (const [k, tbl] of Object.entries({ cpu: DCT.data.hw.cpus, mem: DCT.data.hw.memory, drive: DCT.data.hw.drives, psu: DCT.data.hw.psus })) {
      for (const [pid, p] of Object.entries(tbl)) if (p.name.toLowerCase().includes(ql)) results.push({ site: 'pecacerta', title: p.name, sub: 'KaBuM! · ' + U.fmtMoney(p.price) });
    }
    if ('internet link fibra banda'.includes(ql)) results.push({ site: 'fibranet', title: 'Link dedicado para empresas', sub: 'Embratel' });
  }
  return (
    <div className="dn-home">
      <div className="dn-logo">DC<span>Net</span></div>
      <div className="dn-search"><Search size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar servidores, peças, usados…" /></div>
      {ql.length >= 2 ? (
        <div className="dn-results">
          <div className="muted small">{results.length} resultado(s)</div>
          {results.slice(0, 30).map((r, i) => (
            <button key={i} className="dn-result" onClick={() => go(r.site)}>
              <Favicon site={r.site} size={18} /><div><b>{r.title}</b><small>{SITES[r.site].url} — {r.sub}</small></div>
            </button>
          ))}
        </div>
      ) : (
        Object.entries(groups).map(([g, ids]) => (
          <div key={g} className="dn-group">
            <h4>{g}</h4>
            <div className="dn-tiles">
              {ids.map((id) => (
                <button key={id} className="dn-tile" onClick={() => go(id)} style={{ '--c': SITES[id].color }}>
                  <Favicon site={id} size={34} />
                  <b>{SITES[id].name}</b>
                  <small>{SITES[id].tagline}</small>
                </button>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

/* ---------------- Loja (fabricante ou distribuidora) ---------------- */
export function StoreSite({ state, site, onCustomize, cmp, setCmp }) {
  const S = SITES[site];
  const ids = Object.keys(EQ).filter((id) => (S.vendor ? EQ[id].vendor === S.vendor && EQ[id].kind === 'rack' : FLOOR_CATS.includes(EQ[id].category)));
  const cats = [...new Set(ids.map((id) => EQ[id].category))];
  const [cat, setCat] = useState(null);
  const [brand, setBrand] = useState(null);
  const [sort, setSort] = useState('rec');
  const brands = [...new Set(ids.map((id) => EQ[id].vendor))];
  const first = (id) => (EQ[id].presets ? Object.values(EQ[id].presets)[0] : null);
  let list = ids.filter((id) => (!cat || EQ[id].category === cat) && (!brand || EQ[id].vendor === brand));
  if (sort === 'cheap') list = list.slice().sort((a, b) => unitPrice(a, first(a)) - unitPrice(b, first(b)));
  else if (sort === 'exp') list = list.slice().sort((a, b) => unitPrice(b, first(b)) - unitPrice(a, first(a)));
  else if (sort === 'perf') list = list.slice().sort((a, b) => metrics(b, first(b))[0].v - metrics(a, first(a))[0].v);
  const maxes = useMemo(() => {
    const mx = {};
    for (const id of Object.keys(EQ)) {
      if (!ids.some((x) => EQ[x].category === EQ[id].category)) continue;
      const cfgs = EQ[id].presets ? Object.values(EQ[id].presets) : [null];
      for (const c of cfgs) for (const r of metrics(id, c)) mx[r.label] = Math.max(mx[r.label] || 0, r.v);
    }
    return mx;
  }, [site]);
  const hero = ids.slice().sort((a, b) => unitPrice(b, first(b)) - unitPrice(a, first(a)))[0];
  const toggleCompare = (id, config) => {
    play('click');
    setCmp((cur) => {
      if (cur.some((c) => c.id === id)) return cur.filter((c) => c.id !== id);
      const preset = config ? Object.entries(EQ[id].presets).find(([, p]) => p === config)?.[0] : null;
      return [...cur, { key: id + ':' + Date.now(), id, config, preset }].slice(-4);
    });
  };
  return (
    <div className="st" style={{ '--c': S.color }}>
      <header className="st-head">
        <div className="st-brand"><Favicon site={site} size={30} /><span>{S.name}</span></div>
        <nav>
          <button className={!cat ? 'on' : ''} onClick={() => setCat(null)}>Todos</button>
          {cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{CAT_LABEL[c]}</button>)}
        </nav>
      </header>
      {hero && !cat && (
        <div className="st-hero">
          <div className="st-hero-txt">
            <small>{S.tagline}</small>
            <h2>{EQ[hero].name}</h2>
            <p>{EQ[hero].desc || specsOf(hero).join(' · ')}</p>
            <span className="st-hero-price">a partir de <b>{U.fmtMoney(unitPrice(hero, first(hero)))}</b></span>
          </div>
          <div className="st-hero-art"><EquipmentArt model={hero} config={first(hero)} /></div>
        </div>
      )}
      <div className="st-bar">
        {S.ship && <span className="st-ship"><Truck size={13} /> {S.ship}</span>}
        {brands.length > 1 && (
          <div className="sp-vendors">
            <button className={'chip' + (!brand ? ' on' : '')} onClick={() => setBrand(null)}>Todas as marcas</button>
            {brands.map((b) => <button key={b} className={'chip' + (brand === b ? ' on' : '')} onClick={() => setBrand(brand === b ? null : b)}><VendorMark vendor={b} size={11} /> {b}</button>)}
          </div>
        )}
        <div className="spacer" />
        <select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <div className={'sp-grid' + (list.some((id) => EQ[id].category === 'server') ? ' wide' : '')}>
        {list.map((id) => (
          <ProductCard key={id} state={state} id={id} maxes={maxes} comparing={cmp.some((c) => c.id === id)}
            onCompare={toggleCompare} onCustomize={onCustomize} />
        ))}
      </div>
      <Compare list={cmp} onRemove={(k) => setCmp((c) => c.filter((x) => x.key !== k))} onClear={() => setCmp([])} />
    </div>
  );
}

/* ---------------- Mercado Livre: usados ---------------- */
function Stars({ v }) {
  return <span className="sb-stars" title={v + ' de 5'}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={11} className={v >= i - 0.25 ? 'on' : ''} />)} {U.fmtNum(v, 1)}</span>;
}
/** Risco percebido só com o que o comprador vê (estado, idade, vendedor, laudo). */
function perceivedRisk(l) {
  if (l.report) return l.reportBad ? 3 : 0;
  let r = { A: 0.5, B: 1.2, C: 2 }[l.grade] + l.years / 5 + (l.rating < 3.5 ? 1 : l.rating >= 4.5 ? -0.4 : 0);
  return Math.max(0, Math.min(3, Math.round(r)));
}
const RISK = ['Baixo', 'Moderado', 'Alto', 'Muito alto'];

export function UsedSite({ state }) {
  const act = useAct();
  const M = DCT.sim.market;
  const [type, setType] = useState('all');
  const [grade, setGrade] = useState('all');
  const [maxP, setMaxP] = useState('');
  const h = state.time.hour;
  let list = M.listings(state).filter((l) => (type === 'all' || (type === 'server') === (EQ[l.model].category === 'server'))
    && (grade === 'all' || l.grade === grade) && (!maxP || l.price <= Number(maxP)));
  list = list.slice().sort((a, b) => b.postedAt - a.postedAt);
  const ui = useUI();
  const buy = (l) => {
    const doIt = () => act(M.buyUsed(state, l.id), { sound: 'success' });
    if (l.reportBad) ui.confirm({ title: 'Comprar mesmo com defeito?', text: 'O laudo técnico encontrou um problema (' + l.report.replace(/^Laudo: /, '').replace(/\.$/, '') + '). O equipamento deve falhar logo depois de instalado.', confirmLabel: 'Comprar assim mesmo', danger: true, onConfirm: doIt });
    else if (!l.report && perceivedRisk(l) >= 2) ui.confirm({ title: 'Comprar sem laudo?', text: 'Anúncio de risco ' + RISK[perceivedRisk(l)].toLowerCase() + '. Um laudo técnico custa ' + U.fmtMoney(M.INSPECT_COST) + ' e detecta a maioria dos defeitos ocultos.', confirmLabel: 'Comprar sem laudo', onConfirm: doIt });
    else doIt();
  };
  return (
    <div className="sb">
      <header className="sb-head">
        <div className="sb-logo"><Favicon site="serverbazar" size={30} /> Server<span>Bazar</span></div>
        <small>{SITES.serverbazar.tagline}</small>
      </header>
      <div className="sb-layout">
        <aside className="sb-filters">
          <h5>Categoria</h5>
          {[['all', 'Tudo'], ['server', 'Servidores'], ['net', 'Rede']].map(([k, v]) => <label key={k}><input type="radio" checked={type === k} onChange={() => setType(k)} /> {v}</label>)}
          <h5>Estado</h5>
          {[['all', 'Qualquer'], ['A', 'Seminovo (A)'], ['B', 'Usado (B)'], ['C', 'Muito usado (C)']].map(([k, v]) => <label key={k}><input type="radio" checked={grade === k} onChange={() => setGrade(k)} /> {v}</label>)}
          <h5>Preço máximo</h5>
          <input type="number" placeholder="R$" value={maxP} onChange={(e) => setMaxP(e.target.value)} />
          <div className="sb-tip"><AlertTriangle size={13} /> Usados envelhecidos falham mais e podem ter defeito oculto. Um <b>laudo técnico</b> ({U.fmtMoney(M.INSPECT_COST)}) detecta a maioria dos problemas.</div>
        </aside>
        <div className="sb-list">
          <div className="muted small">{list.length} anúncio(s) · novos anúncios todos os dias</div>
          {list.map((l) => {
            const m = EQ[l.model];
            const off = Math.round((1 - l.price / l.fresh) * 100);
            const risk = perceivedRisk(l);
            const locked = !DCT.sim.progression.allowed(state, 'equipment', l.model);
            const days = Math.max(0, Math.ceil((l.expiresAt - h) / 24));
            return (
              <article key={l.id} className="sb-item">
                <div className="sb-art"><EquipmentArt model={l.model} config={l.config} status={l.grade === 'C' ? 'warn' : 'ok'} /><span className={'sb-grade g' + l.grade}>{l.grade}</span></div>
                <div className="sb-info">
                  <b className="sb-title">{m.name} — {U.fmtNum(l.years, 1)} anos de uso</b>
                  <div className="sb-meta">
                    <span className={'sb-cond g' + l.grade}>{M.GRADES[l.grade].label}</span>
                    <span><BadgeCheck size={12} /> {l.seller}</span><Stars v={l.rating} /><span className="muted">{l.sales} vendas</span>
                    <span className="muted"><Clock size={11} /> {days ? 'expira em ' + days + ' dia(s)' : 'expira hoje'}</span>
                  </div>
                  <div className="sb-spec">{l.config ? itemSpecs({ model: l.model, config: l.config }).join(' · ') : specsOf(l.model).join(' · ')}</div>
                  <div className="sb-desc">"{M.GRADES[l.grade].desc}"</div>
                  {l.report && <div className={'sb-report ' + (l.reportBad ? 'bad' : 'ok')}><FileSearch size={13} /> {l.report}</div>}
                </div>
                <div className="sb-buy">
                  <div className="sb-price"><b>{U.fmtMoney(l.price)}</b><small><s>{U.fmtMoney(l.fresh)}</s> <span className="c-green"><TrendingDown size={11} /> {off}%</span></small></div>
                  <div className={'sb-risk r' + risk}><Flame size={12} /> Risco: {RISK[risk]}</div>
                  {!l.report && <button className="btn small" onClick={() => act(M.inspect(state, l.id), { sound: 'click' })}><FileSearch size={13} /> Laudo · {U.fmtMoney(M.INSPECT_COST)}</button>}
                  <button className="btn small primary" disabled={locked || state.money < l.price} onClick={() => buy(l)}>{locked ? <><Lock size={12} /> Nível maior</> : 'Comprar'}</button>
                </div>
              </article>
            );
          })}
          {!list.length && <Empty>Nenhum anúncio com esses filtros. Volte amanhã: aparecem novos todo dia.</Empty>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- KaBuM!: peças avulsas ---------------- */
const PART_TABS = [
  { id: 'mem', label: 'Memória', icon: MemoryStick },
  { id: 'drive', label: 'Discos', icon: HardDrive },
  { id: 'cpu', label: 'Processadores', icon: Cpu },
  { id: 'psu', label: 'Fontes', icon: PlugZap },
];
function partSpecs(kind, p) {
  if (kind === 'cpu') return [p.socket, p.cores + ' núcleos / ' + p.threads + ' threads', p.ghz + ' GHz', 'TDP ' + p.tdp + ' W'];
  if (kind === 'mem') return [p.type, p.gb + ' GB', p.w + ' W'];
  if (kind === 'drive') return [p.iface + ' ' + p.media, U.fmtStorage(p.gb), 'AFR ' + U.fmtNum(p.afr, 1) + '%', p.w + ' W'];
  return [p.w + ' W', 'AFR ' + U.fmtNum(p.afr, 1) + '%'];
}

function PartCard({ state, kind, id, servers }) {
  const act = useAct();
  const M = DCT.sim.market;
  const p = M.partInfo(kind, id);
  const [qty, setQty] = useState(kind === 'mem' || kind === 'drive' ? 2 : 1);
  const fits = Object.keys(EQ).filter((mid) => EQ[mid].category === 'server' && M.compatible(mid, kind).includes(id));
  const have = M.partCount(state, kind, id);
  return (
    <div className="pc-card">
      <div className="pc-stage"><PartArt kind={kind} part={id} /></div>
      <b>{p.name}</b>
      <div className="sp-tags">{partSpecs(kind, p).map((x) => <span key={x}>{x}</span>)}</div>
      <small className="muted">Compatível com: {fits.map((f) => EQ[f].name.replace(/^(Dell PowerEdge|HPE ProLiant|Lenovo ThinkSystem|Supermicro) /, '')).join(', ') || '—'}</small>
      {servers > 0 && <small className="c-green">{servers} servidor(es) seu(s) aceitam esta peça</small>}
      <div className="sp-foot">
        <div className="sp-price"><b>{U.fmtMoney(p.price)}</b>{have > 0 && <small>{have} no estoque</small>}</div>
        <Stepper value={qty} onChange={setQty} max={64} />
        <button className="btn small primary" disabled={state.money < p.price * qty} onClick={() => act(M.buyPart(state, kind, id, qty), { sound: 'click' })}>Comprar</button>
      </div>
    </div>
  );
}

export function PartsSite({ state, onUpgrade }) {
  const act = useAct();
  const M = DCT.sim.market;
  const [tab, setTab] = useState('mem');
  const [forModel, setForModel] = useState('');
  const mine = state.devices.filter((d) => EQ[d.model].category === 'server');
  const tblName = M.PART_KINDS[tab];
  let ids = Object.keys(DCT.data.hw[tblName]);
  if (forModel) ids = ids.filter((id) => M.compatible(forModel, tab).includes(id));
  const stock = Object.entries(state.parts || {}).filter(([, n]) => n > 0);
  return (
    <div className="pcs">
      <header className="pcs-head">
        <div className="pcs-logo"><Favicon site="pecacerta" size={30} /> Peça<span>Certa</span></div>
        <nav>{PART_TABS.map((t) => { const Ic = t.icon; return <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}><Ic size={14} /> {t.label}</button>; })}</nav>
      </header>
      <div className="pcs-bar">
        <label>Mostrar só peças compatíveis com
          <select value={forModel} onChange={(e) => setForModel(e.target.value)}>
            <option value="">qualquer servidor</option>
            {Object.keys(EQ).filter((id) => EQ[id].category === 'server').map((id) => <option key={id} value={id}>{EQ[id].name}</option>)}
          </select>
        </label>
      </div>
      <div className="pcs-layout">
        <div className="pc-grid">
          {ids.map((id) => (
            <PartCard key={id} state={state} kind={tab} id={id} servers={mine.filter((d) => M.compatible(d.model, tab).includes(id)).length} />
          ))}
        </div>
        <aside className="pcs-side">
          <h5><Package size={14} /> Seu estoque de peças</h5>
          {stock.length ? (
            <ul className="pcs-stock">
              {stock.map(([k, n]) => {
                const [kind, id] = k.split(':');
                return (
                  <li key={k}><PartArt kind={kind} part={id} className="mini" /><span>{n}× {partLabel(kind, id)}</span>
                    <button className="link small" onClick={() => act(M.sellPart(state, kind, id, 1))}>vender 1</button></li>
                );
              })}
            </ul>
          ) : <div className="muted small">Nenhuma peça avulsa.</div>}
          <h5><Wrench size={14} /> Fazer upgrade</h5>
          {mine.length ? (
            <ul className="pcs-servers">
              {mine.map((d) => (
                <li key={d.id}>
                  <div><b>{d.name}</b><small>{EQ[d.model].name.replace(/^(Dell |HPE |Lenovo )/, '')} · {itemSpecs(d).slice(1, 3).join(' · ')}</small></div>
                  <button className="btn small" onClick={() => onUpgrade(d.id)}>Upgrade</button>
                </li>
              ))}
            </ul>
          ) : <div className="muted small">Instale servidores para fazer upgrade (também é possível pelo estoque).</div>}
        </aside>
      </div>
    </div>
  );
}

/* ---------------- Embratel: operadora ---------------- */
export function Internet({ state, snap }) {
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
      <div className="sp-plans" data-tut="isp-plans">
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
export function Stock({ state, onUpgrade }) {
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
            <b>{m.name}{g.used && <span className="sb-used-tag">usado · {DCT.sim.market.GRADES[g.grade || 'B'].label}</span>}</b>
            <small className="muted">{g.config ? itemSpecs(g).join(' · ') : specsOf(g.model).join(' · ')}</small>
            <div className="sp-stock-foot">
              {floor
                ? <button className="btn small primary" onClick={() => { play('click'); ui.setBuildModel(g.model); ui.setView('floor'); }}><MapPin size={13} /> Posicionar</button>
                : <button className="btn small primary" onClick={() => { play('click'); ui.setView('floor'); }} title="Selecione um rack na Construção e instale pelo painel lateral"><Server size={13} /> Instalar em rack</button>}
              {g.config && onUpgrade && <button className="btn small" onClick={() => onUpgrade(g.ref)}><Wrench size={13} /> Upgrade</button>}
              <button className="btn small" onClick={() => act(DCT.sim.infra.sell(state, g.ref))}>Vender 1</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

