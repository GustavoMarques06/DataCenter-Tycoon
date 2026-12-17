/**
 * Guia técnico: enciclopédia de redes, energia, refrigeração, servidores e operação.
 * Abre com G, pelo botão da barra lateral ou pelos "O que é?" espalhados pelas telas.
 */
import { useEffect, useMemo, useState } from 'react';
import DCT from '../game';
import { BookOpen, Search, X, ArrowRight } from 'lucide-react';

export default function Guide({ start, onClose, onGo }) {
  const G = DCT.data.glossary, CATS = DCT.data.glossaryCats;
  const [q, setQ] = useState('');
  const [cur, setCur] = useState(start || G[0].id);
  useEffect(() => { if (start) setCur(start); }, [start]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const list = useMemo(() => {
    const n = norm(q.trim());
    return n ? G.filter((g) => norm(g.term + ' ' + g.short + ' ' + g.text).includes(n)) : G;
  }, [q]);
  const e = G.find((g) => g.id === cur) || list[0] || G[0];
  const related = G.filter((g) => g.cat === e.cat && g.id !== e.id).slice(0, 5);

  return (
    <div className="gd-back" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) onClose(); }}>
      <div className="gd" role="dialog" aria-label="Guia técnico">
        <aside className="gd-side">
          <div className="gd-head"><BookOpen size={18} /><b>Guia técnico</b></div>
          <label className="gd-search"><Search size={14} /><input autoFocus value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="BGP, PUE, RAID…" /></label>
          <nav>
            {CATS.map((c) => {
              const items = list.filter((g) => g.cat === c.id);
              if (!items.length) return null;
              return (
                <div key={c.id} className="gd-cat">
                  <small>{c.label}</small>
                  {items.map((g) => <button key={g.id} className={g.id === e.id ? 'on' : ''} onClick={() => setCur(g.id)}>{g.term}</button>)}
                </div>
              );
            })}
            {!list.length && <p className="muted">Nada encontrado.</p>}
          </nav>
        </aside>
        <article className="gd-main">
          <button className="gd-x" onClick={onClose} title="Fechar (Esc)"><X size={18} /></button>
          <small className="gd-catname">{(CATS.find((c) => c.id === e.cat) || {}).label}</small>
          <h2>{e.term}</h2>
          <p className="gd-short">{e.short}</p>
          <p className="gd-text">{e.text}</p>
          {e.game && (
            <div className="gd-game">
              <span><b>No jogo:</b> {e.game}</span>
              {e.go && <button className="btn primary small" onClick={() => onGo(e.go)}>Abrir <ArrowRight size={13} /></button>}
            </div>
          )}
          {related.length > 0 && (
            <div className="gd-rel">
              <small>Veja também</small>
              <div>{related.map((g) => <button key={g.id} onClick={() => setCur(g.id)}>{g.term}</button>)}</div>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
