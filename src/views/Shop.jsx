/**
 * Compras pela DCNet: um navegador dentro do jogo com abas, endereço,
 * voltar/avançar e favoritos. Cada site é uma loja diferente: fabricantes
 * (Dell, HPE, Lenovo, Supermicro, Cisco, MikroTik, Juniper), distribuidora
 * de infraestrutura, marketplace de usados, loja de peças, operadora e a
 * intranet com o estoque. O carrinho vale para todos os sites.
 */
import { useState, useSyncExternalStore } from 'react';
import { useGame } from '../ui/useGame';
import { U } from '../ui/helpers';
import { play } from '../ui/sound';
import { ArrowLeft, ArrowRight, RotateCw, Home as HomeIcon, Plus, X, ShoppingCart, Lock as LockIcon, Star } from 'lucide-react';
import { CartPanel, Configurator, useCart } from './shop/common';
import { SITES, Favicon, Home, StoreSite, UsedSite, PartsSite, Internet, Stock } from './shop/sites';
import UpgradeModal from '../components/UpgradeModal';

/* ---------------- Estado do navegador (persiste entre telas) ---------------- */
let nav = { tabs: [{ id: 1, hist: ['inicio'], i: 0 }], active: 1, next: 2 };
const subs = new Set();
const emit = () => { nav = { ...nav }; subs.forEach((f) => f()); };
const tabOf = () => nav.tabs.find((t) => t.id === nav.active);
const Nav = {
  go(site) { const t = tabOf(); t.hist = t.hist.slice(0, t.i + 1).concat(site); t.i = t.hist.length - 1; emit(); },
  back() { const t = tabOf(); if (t.i > 0) { t.i--; emit(); } },
  fwd() { const t = tabOf(); if (t.i < t.hist.length - 1) { t.i++; emit(); } },
  open(site = 'inicio') { const id = nav.next++; nav.tabs = nav.tabs.concat({ id, hist: [site], i: 0 }); nav.active = id; emit(); },
  close(id) {
    if (nav.tabs.length === 1) { nav.tabs = [{ id: nav.next++, hist: ['inicio'], i: 0 }]; nav.active = nav.tabs[0].id; emit(); return; }
    const k = nav.tabs.findIndex((t) => t.id === id);
    nav.tabs = nav.tabs.filter((t) => t.id !== id);
    if (nav.active === id) nav.active = nav.tabs[Math.max(0, k - 1)].id;
    emit();
  },
  activate(id) { nav.active = id; emit(); },
};
/** Abre um site da DCNet na aba atual (usado pelo tutorial). */
export const openShopSite = (site) => Nav.go(site);
const useNav = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => nav);
const BOOKMARKS = ['dell', 'hpe', 'lenovo', 'supermicro', 'cisco', 'mikrotik', 'inframax', 'serverbazar', 'pecacerta', 'fibranet', 'estoque'];

/** Resolve o que foi digitado na barra de endereço. */
function resolve(text) {
  const q = text.trim().toLowerCase().replace(/^dcnet:\/\//, '');
  if (!q) return 'inicio';
  return Object.keys(SITES).find((k) => k === q.split(/[./]/)[0] || SITES[k].url.replace('dcnet://', '').startsWith(q) || SITES[k].name.toLowerCase().includes(q)) || null;
}

export default function Shop() {
  const { state, snap } = useGame();
  const N = useNav();
  const lines = useCart();
  const tab = N.tabs.find((t) => t.id === N.active);
  const site = tab.hist[tab.i];
  const S = SITES[site];
  const [addr, setAddr] = useState(null); // texto em edição
  const [cartOpen, setCartOpen] = useState(false);
  const [custom, setCustom] = useState(null);
  const [upgrade, setUpgrade] = useState(null);
  const [cmp, setCmp] = useState([]);
  const [loading, setLoading] = useState(0);
  const cartN = lines.reduce((s, l) => s + l.qty, 0);
  const go = (s) => { play('click'); setCmp([]); Nav.go(s); setLoading((n) => n + 1); };
  const submit = (e) => {
    e.preventDefault();
    const r = resolve(addr || '');
    setAddr(null);
    if (r) go(r); else go('inicio');
  };

  let page;
  if (S.kind === 'home') page = <Home state={state} go={go} />;
  else if (S.kind === 'vendor' || S.kind === 'infra') page = <StoreSite key={site} state={state} site={site} cmp={cmp} setCmp={setCmp} onCustomize={(model, cfg) => { play('click'); setCustom({ model, cfg }); }} />;
  else if (S.kind === 'used') page = <UsedSite state={state} />;
  else if (S.kind === 'parts') page = <PartsSite state={state} onUpgrade={setUpgrade} />;
  else if (S.kind === 'isp') page = <div className="isp-site"><header className="isp-head"><Favicon site="fibranet" size={26} /> <b>FibraNet</b> Telecom <span className="muted small">· {S.tagline}</span></header><Internet state={state} snap={snap} /></div>;
  else page = <div className="intra"><header className="intra-head">Intranet · <b>Estoque da empresa</b></header><Stock state={state} onUpgrade={setUpgrade} /></div>;

  return (
    <div className={'sp br' + (cartOpen ? ' cart-open' : '')}>
      <div className="br-main">
        <div className="br-tabs">
          {N.tabs.map((t) => {
            const ts = t.hist[t.i];
            return (
              <div key={t.id} className={'br-tab' + (t.id === N.active ? ' on' : '')} onClick={() => Nav.activate(t.id)} onAuxClick={(e) => { if (e.button === 1) Nav.close(t.id); }}>
                <Favicon site={ts} size={14} /><span>{SITES[ts].name}</span>
                <button onClick={(e) => { e.stopPropagation(); Nav.close(t.id); }}><X size={12} /></button>
              </div>
            );
          })}
          <button className="br-new" onClick={() => { play('click'); Nav.open(); }} title="Nova aba"><Plus size={14} /></button>
          <div className="spacer" />
          <span className="br-balance">Saldo <b className={state.money < 0 ? 'c-red' : ''}>{U.fmtMoney(state.money)}</b></span>
        </div>
        <div className="br-bar">
          <button onClick={() => Nav.back()} disabled={tab.i === 0} title="Voltar"><ArrowLeft size={16} /></button>
          <button onClick={() => Nav.fwd()} disabled={tab.i >= tab.hist.length - 1} title="Avançar"><ArrowRight size={16} /></button>
          <button onClick={() => setLoading((n) => n + 1)} title="Recarregar"><RotateCw size={15} /></button>
          <button onClick={() => go('inicio')} title="Início"><HomeIcon size={15} /></button>
          <form className="br-addr" onSubmit={submit}>
            <LockIcon size={12} />
            <input value={addr != null ? addr : S.url} onFocus={(e) => { setAddr(S.url); setTimeout(() => e.target.select(), 0); }}
              onChange={(e) => setAddr(e.target.value)} onBlur={() => setAddr(null)} spellCheck={false} />
            <Star size={13} className={BOOKMARKS.includes(site) ? 'fav-on' : ''} />
          </form>
          <button className={'sp-cart-btn' + (cartN ? ' has' : '')} onClick={() => { play('click'); setCartOpen(!cartOpen); }}>
            <ShoppingCart size={16} /> {cartN > 0 && <span>{cartN}</span>}
          </button>
        </div>
        <div className="br-marks">
          {BOOKMARKS.map((b) => <button key={b} data-tut={'site-' + b} onClick={() => go(b)} className={site === b ? 'on' : ''}><Favicon site={b} size={13} />{SITES[b].name.replace(' Distribuidora', '').replace(' Data Center', '').replace(' Technologies', '').replace(' Networks', '').replace('Intranet — ', '')}</button>)}
        </div>
        <div className="br-page view-scroll" key={site + ':' + loading}>
          <div className="br-progress" />
          {page}
        </div>
      </div>
      {cartOpen && <CartPanel state={state} onClose={() => setCartOpen(false)} />}
      {custom && <Configurator state={state} model={custom.model} initial={custom.cfg} onClose={() => setCustom(null)} />}
      {upgrade && <UpgradeModal state={state} target={upgrade} onClose={() => setUpgrade(null)} />}
    </div>
  );
}
