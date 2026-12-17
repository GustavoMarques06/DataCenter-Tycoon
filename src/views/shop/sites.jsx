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
import { ProductCard, ProductRow, Compare, metrics, unitPrice, SORTS, LockBadge, Stepper } from './common';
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
  fibranet: { name: 'Operadoras', url: 'dcnet://operadoras/link-dedicado', color: '#a855f7', letter: 'F', kind: 'isp', group: 'Serviços', tagline: 'Compare as operadoras de trânsito IP da sua cidade' },
  estoque: { name: 'Intranet — Estoque', url: 'dcnet://intranet/estoque', color: '#aaa6a2', letter: 'E', kind: 'stock', group: 'Intranet', tagline: 'O que a empresa já comprou e ainda não instalou' },
};
const FLOOR_CATS = ['rack', 'cooling', 'ups', 'panel', 'generator'];
/** Identidade de cada loja: tema, links do topo, faixa de promoção, tipo de banner, catálogo e rodapé. */
const LOOK = {
  dell: { theme: 'light', util: ['Suporte', 'Drivers e downloads', 'Comunidade', 'Fale com vendas'], promo: 'PowerEdge em até 12× sem juros · Frete grátis para todo o Brasil', hero: 'banner', layout: 'grid', foot: '© 2026 Dell Inc. Todos os direitos reservados.' },
  hpe: { theme: 'dark', util: ['HPE GreenLake', 'Suporte', 'Parceiros', 'Comunidade'], promo: 'Use ProLiant como serviço: pague pelo que consumir com o HPE GreenLake', hero: 'split', layout: 'grid', foot: '© Hewlett Packard Enterprise Development LP' },
  lenovo: { theme: 'light', util: ['Lenovo Pro para empresas', 'Rastrear pedido', 'Suporte'], promo: 'Semana ThinkSystem: até 15% em servidores rack', hero: 'stripe', layout: 'grid', foot: '© Lenovo 2026 · Todos os direitos reservados' },
  supermicro: { theme: 'navy', util: ['Products', 'Solutions', 'Support', 'Where to Buy'], promo: 'Building Block Solutions® · We Keep IT Green®', hero: 'none', layout: 'table', foot: 'Copyright © 2026 Super Micro Computer, Inc. All rights reserved.' },
  cisco: { theme: 'light', util: ['Produtos e serviços', 'Suporte', 'Saiba mais', 'Parceiros'], promo: 'Catalyst e Nexus com licença Smart e garantia limitada vitalícia', hero: 'banner', layout: 'grid', foot: '© 2026 Cisco Systems, Inc.' },
  mikrotik: { theme: 'retro', util: ['Home', 'About', 'Buy', 'Jobs', 'Hardware', 'Software', 'Support', 'Training'], promo: null, hero: 'none', layout: 'table', foot: '© Mikrotīkls SIA · Riga, Latvia' },
  juniper: { theme: 'dark', util: ['Products', 'Solutions', 'Support', 'Juniper Mist AI'], promo: 'Roteamento MX: o padrão das operadoras', hero: 'split', layout: 'grid', foot: '© 2026 Juniper Networks, Inc.' },
  inframax: { theme: 'b2b', util: ['Minha conta', 'Cotações', 'Pedidos', 'Rastreio', 'Financeiro'], promo: 'Distribuidor oficial APC, Vertiv, Schneider, Stemac e Cummins · Faturamento em 28 dias para CNPJ', hero: 'none', layout: 'table', foot: '© Ingram Micro Brasil Ltda. · Atendimento exclusivo a revendas e empresas' },
};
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
    if ('internet link fibra banda'.includes(ql)) results.push({ site: 'fibranet', title: 'Link dedicado para empresas', sub: 'Operadoras da sua cidade' });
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
  const look = LOOK[site] || { theme: 'dark', hero: 'split', layout: 'grid' };
  return (
    <div className={'st st-' + look.theme + ' st-hero-' + look.hero + ' st-site-' + site} style={{ '--c': S.color }}>
      {look.util && <div className="st-util">{look.util.map((u) => <span key={u}>{u}</span>)}<span className="spacer" /><span>Brasil · PT</span></div>}
      <header className="st-head">
        <div className="st-brand"><Favicon site={site} size={30} /><span>{S.name}</span></div>
        <nav>
          <button className={!cat ? 'on' : ''} onClick={() => setCat(null)}>Todos</button>
          {cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{CAT_LABEL[c]}</button>)}
        </nav>
      </header>
      {look.promo && <div className="st-promo">{look.promo}</div>}
      {hero && !cat && look.hero !== 'none' && (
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
      {look.layout === 'table' ? (
        <table className="pr-table">
          <thead><tr><th /><th>Produto</th><th>Configuração</th><th>Preço</th><th /></tr></thead>
          <tbody>{list.map((id) => <ProductRow key={id} state={state} id={id} onCustomize={onCustomize} />)}</tbody>
        </table>
      ) : (
        <div className={'sp-grid' + (list.some((id) => EQ[id].category === 'server') ? ' wide' : '')}>
          {list.map((id) => (
            <ProductCard key={id} state={state} id={id} maxes={maxes} comparing={cmp.some((c) => c.id === id)}
              onCompare={toggleCompare} onCustomize={onCustomize} />
          ))}
        </div>
      )}
      <Compare list={cmp} onRemove={(k) => setCmp((c) => c.filter((x) => x.key !== k))} onClear={() => setCmp([])} />
      {look.foot && <footer className="st-foot">{look.foot}</footer>}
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

/* ---------------- Operadoras: trânsito IP ---------------- */
const fmtSpeed = (m) => (m >= 1000 ? U.fmtNum(m / 1000) + ' Gbps' : m + ' Mbps');
function QBars({ n }) { return <span className="cr-q">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>; }
export function CarrierMark({ c, size = 'md' }) {
  return <span className={'cr-mark ' + size} style={{ '--cc': c.color }}>{c.name}</span>;
}

export function Internet({ state, snap }) {
  const act = useAct();
  const N = DCT.sim.network;
  const CRD = DCT.data.carriers;
  const plans = DCT.data.ispPlans;
  const demand = snap.demandMbps;
  const city = DCT.data.cities[DCT.sim.sites.cityOf(state)];
  const at = N.carriersAt(state);
  const prim = N.carrierId(state, 'primary'), red = N.carrierId(state, 'redundant');
  const [sel, setSel] = useState(prim);
  const C = CRD.list[sel] || CRD.list[prim];
  const logW = (mbps) => (mbps <= 0 ? 0 : Math.max(4, (Math.log10(mbps) / 4) * 100)); // 1 Mbps..10 Gbps
  const bill = N.bill(state);
  const burst = N.billing(state) === 'burst';
  const has = state.isp.plan !== 'none';
  const hire = (id) => {
    if (sel !== prim) { const r = N.setCarrier(state, 'primary', sel); if (!r.ok) return act(r); }
    act(N.setPlan(state, id));
  };
  const mttr = (m) => (m <= 0.8 ? 'rápido' : m <= 1 ? 'normal' : 'lento');
  return (
    <div className="sp-isp cr" style={{ '--c': C.color }}>
      <div className="cr-hero">
        <div>
          <small>Trânsito IP dedicado · {city.name}{city.uf && city.country === 'BR' ? ' (' + city.uf + ')' : ''}</small>
          <h2>{at.length} operadoras atendem este prédio</h2>
          <p className="muted">Compare rede, SLA e preço. Dois circuitos de operadoras diferentes sobrevivem à queda do backbone de uma delas.</p>
        </div>
        <div className="sp-isp-now">
          <div><span>Demanda</span><b>{U.fmtNum(demand)} Mbps</b></div>
          <div><span>Principal</span><b>{has ? CRD.list[prim].name + ' · ' + fmtSpeed(plans[state.isp.plan].mbps) : '—'}</b></div>
          <div><span>Redundante</span><b>{state.isp.redundant ? CRD.list[red].name : '—'}</b></div>
          <div><span>Uso do link</span><b className={snap.congestion > 0.85 ? 'c-red' : snap.congestion > 0.6 ? 'c-amber' : ''}>{U.fmtPct(snap.congestion * 100, 0)}</b></div>
        </div>
      </div>

      <div className="cr-list">
        {at.map((id) => {
          const c = CRD.list[id];
          return (
            <button key={id} className={'cr-card' + (sel === id ? ' sel' : '')} style={{ '--cc': c.color }} onClick={() => { play('click'); setSel(id); }}>
              <CarrierMark c={c} />
              <span className="cr-asn mono">AS{c.asn} · {c.tier}</span>
              <span className="cr-row"><span>Rede</span><QBars n={c.q} /></span>
              <span className="cr-row"><span>SLA</span><b>{c.sla}%</b></span>
              <span className="cr-row"><span>Reparo</span><b>{mttr(c.mttr)}</b></span>
              <span className="cr-row"><span>Preço</span><b className={c.price <= 0.85 ? 'c-green' : c.price >= 1.1 ? 'c-amber' : ''}>{c.price < 1 ? '−' + Math.round((1 - c.price) * 100) + '%' : c.price > 1 ? '+' + Math.round((c.price - 1) * 100) + '%' : 'média'}</b></span>
              <span className="cr-tags">{has && id === prim && <i className="p">Principal</i>}{state.isp.redundant && id === red && <i className="r">Redundante</i>}</span>
            </button>
          );
        })}
      </div>

      <div className="cr-site">
        <header className="cr-site-head"><CarrierMark c={C} size="lg" /><span className="mono">AS{C.asn}</span><span className="muted small">{C.desc}</span></header>
        <div className="sp-plans" data-tut="isp-plans">
          {Object.entries(plans).filter(([id]) => id !== 'none').map(([id, p]) => {
            const current = state.isp.plan === id && sel === prim;
            const locked = !DCT.sim.progression.allowed(state, 'isp', id);
            const fits = p.mbps >= demand;
            const price = Math.round(p.monthly * C.price);
            return (
              <div key={id} className={'sp-plan' + (current ? ' current' : '') + (locked ? ' locked' : '')}>
                {current && <span className="sp-plan-tag">Plano atual</span>}
                <div className="sp-plan-speed">{fmtSpeed(p.mbps)}</div>
                <div className="sp-plan-name">IP dedicado {C.name} <LockBadge state={state} kind="isp" id={id} /></div>
                <div className="sp-plan-meter" title={'Escala logarítmica · marcador = demanda atual (' + U.fmtNum(demand) + ' Mbps)'}>
                  <i style={{ width: logW(p.mbps) + '%' }} />
                  {demand > 0 && <em style={{ left: logW(demand) + '%' }} />}
                </div>
                <div className={'sp-plan-fit ' + (fits ? 'ok' : 'bad')}>{fits ? <><Check size={12} /> Atende a demanda atual</> : <><AlertTriangle size={12} /> Abaixo da demanda atual</>}</div>
                <div className="sp-plan-price"><b>{U.fmtMoney(price)}</b>/mês <small>· {U.fmtMoney(price / p.mbps)} por Mbps</small></div>
                {burst && <small className="muted">No 95º percentil: commit de {fmtSpeed(Math.round(p.mbps * CRD.billing.burst.commit))} por {U.fmtMoney(price * CRD.billing.burst.commitPrice)}/mês</small>}
                <button className={'btn small' + (current ? '' : ' primary')} disabled={current || locked} onClick={() => hire(id)}>{current ? 'Contratado' : locked ? <><Lock size={12} /> Bloqueado</> : sel !== prim && has ? 'Migrar para ' + C.name : 'Contratar'}</button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="cr-two">
        <div className="cr-box">
          <b>Modelo de cobrança</b>
          <div className="cr-bill-opts">
            {Object.entries(CRD.billing).map(([k, B]) => (
              <button key={k} className={'cr-opt' + (N.billing(state) === k ? ' on' : '')} onClick={() => act(N.setBilling(state, k))} disabled={N.billing(state) === k}>
                <b>{B.label}</b><small>{B.desc}</small>
              </button>
            ))}
          </div>
          {has && (
            <div className="cr-bill">
              <div><span>{burst ? 'Commit (' + fmtSpeed(bill.commitMbps) + ')' : 'Mensalidade'}</span><b>{U.fmtMoney(bill.base)}</b></div>
              {burst && <div><span>p95 do trânsito agora</span><b>{fmtSpeed(Math.round(bill.p95))}</b></div>}
              {burst && <div><span>Excedente ({fmtSpeed(Math.round(bill.overMbps))})</span><b className={bill.over ? 'c-amber' : ''}>{U.fmtMoney(bill.over)}</b></div>}
              <div className="tot"><span>Conta do circuito principal</span><b>{U.fmtMoney(bill.total)}/mês</b></div>
            </div>
          )}
        </div>
        <div className={'cr-box sp-redundant' + (state.isp.redundant ? ' on' : '')}>
          <div className="cr-red-head"><ShieldCheck size={22} /><b>Circuito redundante</b></div>
          <small className="muted">Segunda operadora com failover automático (com ASN próprio, os dois links somam via BGP). Custa {Math.round(CFG.REDUNDANT_LINK_RATE * 100)}% do plano na operadora escolhida.</small>
          <label className="cr-red-sel">Operadora
            <select value={red} onChange={(e) => act(N.setCarrier(state, 'redundant', e.target.value))}>
              {at.map((id) => <option key={id} value={id}>{CRD.list[id].name} (AS{CRD.list[id].asn})</option>)}
            </select>
            {has && <span className="mono">{U.fmtMoney(N.planPrice(state, 'redundant') * CFG.REDUNDANT_LINK_RATE)}/mês</span>}
          </label>
          {N.sameCarrier(state) && <div className="warn-line"><AlertTriangle size={13} /> Mesma operadora nos dois circuitos: uma falha no backbone dela derruba os dois.</div>}
          <button className={'btn small' + (state.isp.redundant ? ' danger' : ' primary')} disabled={!has} onClick={() => act(N.setRedundant(state, !state.isp.redundant))}>
            {state.isp.redundant ? 'Cancelar redundância' : 'Contratar redundância'}
          </button>
        </div>
      </div>
      {has && <button className="link small danger-link" onClick={() => act(N.setPlan(state, 'none'))}>Cancelar o link de internet</button>}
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

