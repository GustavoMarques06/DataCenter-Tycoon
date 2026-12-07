/**
 * Identidade da empresa: logo (símbolo + cor), formulário de nome, fundador,
 * slogan, sede, logo e cor (boas-vindas e Empresa › Perfil) e o modal de edição.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useAct } from '../ui/UIContext';
import { Modal } from './Overlays';
import {
  Server, Cloud, Database, Cpu, Network, Zap, Globe, Shield, Rocket, Layers, Hexagon, Orbit, Mountain, Leaf, Sun, Waves, Dices, MapPin, Lock,
} from 'lucide-react';

const CD = DCT.data.company;
export const LOGO_ICONS = { server: Server, cloud: Cloud, database: Database, cpu: Cpu, network: Network, zap: Zap, globe: Globe, shield: Shield, rocket: Rocket, layers: Layers, hexagon: Hexagon, orbit: Orbit, mountain: Mountain, leaf: Leaf, sun: Sun, waves: Waves };
const COLOR_NAMES = { '#338ced': 'Azul', '#8b5cf6': 'Violeta', '#65a30d': 'Verde', '#dc2626': 'Vermelho', '#0891b2': 'Petróleo', '#94a3b8': 'Grafite' };

/** Logo da empresa: símbolo branco num quadrado arredondado da cor escolhida. */
export function CompanyLogo({ company, size = 28 }) {
  const Ic = LOGO_ICONS[company && company.logo] || Server;
  const color = (company && company.color) || CD.colors[0];
  return (
    <span className="co-logo" style={{ width: size, height: size, borderRadius: size * 0.28, background: `linear-gradient(150deg, color-mix(in srgb, ${color} 80%, #fff), ${color} 55%, color-mix(in srgb, ${color} 70%, #000))` }}>
      <Ic size={Math.round(size * 0.58)} strokeWidth={2.2} />
    </span>
  );
}

/** Campos da identidade. value/onChange: { name, founder, slogan, city, logo, color }. */
export function IdentityForm({ value, onChange, canMoveHQ = true, compact }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target ? e.target.value : e });
  const city = CD.cities[value.city] || CD.cities.sao_paulo;
  const roll = () => { const s = DCT.sim.company.suggest(); onChange({ ...value, name: s.name, ...(value.founder ? {} : { founder: s.founder }), ...(value.slogan ? {} : { slogan: s.slogan }) }); };
  return (
    <div className={'co-id-form' + (compact ? ' compact' : '')}>
      <div className="co-id-preview">
        <CompanyLogo company={value} size={compact ? 46 : 58} />
        <div>
          <b>{value.name || 'Nome da empresa'}</b>
          <small>{value.slogan || 'Sem slogan'}</small>
          <small className="muted"><MapPin size={11} /> {city.name} ({city.uf}){value.founder ? ' · ' + value.founder + ', CEO' : ''}</small>
        </div>
      </div>
      <label className="co-field">
        <span>Nome da empresa</span>
        <div className="co-field-row">
          <input type="text" value={value.name} maxLength={CD.NAME_MAX} onChange={set('name')} placeholder="Ex.: Atlas Data Center" autoFocus />
          <button type="button" className="btn small" onClick={roll} title="Sortear um nome"><Dices size={14} /></button>
        </div>
      </label>
      <div className="co-field-2">
        <label className="co-field"><span>Fundador(a) e CEO</span><input type="text" value={value.founder} maxLength={CD.FOUNDER_MAX} onChange={set('founder')} placeholder="Seu nome" /></label>
        <label className="co-field">
          <span>Cidade-sede {!canMoveHQ && <Lock size={10} />}</span>
          <select value={value.city} onChange={set('city')} disabled={!canMoveHQ} title={canMoveHQ ? '' : 'A sala já está montada aqui; outras cidades virão com o segundo data center.'}>
            {Object.entries(CD.cities).map(([id, c]) => <option key={id} value={id}>{c.name} ({c.uf})</option>)}
          </select>
        </label>
      </div>
      {!compact && <small className="co-city-note muted">{city.note}</small>}
      <label className="co-field"><span>Slogan</span><input type="text" value={value.slogan} maxLength={CD.SLOGAN_MAX} onChange={set('slogan')} placeholder="Uma frase curta" /></label>
      <div className="co-field">
        <span>Símbolo</span>
        <div className="co-logos">
          {CD.logos.map((id) => {
            const Ic = LOGO_ICONS[id];
            return <button type="button" key={id} className={value.logo === id ? 'on' : ''} style={{ '--c': value.color }} onClick={() => onChange({ ...value, logo: id })} title={id}><Ic size={17} /></button>;
          })}
        </div>
      </div>
      <div className="co-field">
        <span>Cor</span>
        <div className="co-colors">
          {CD.colors.map((c) => <button type="button" key={c} className={value.color === c ? 'on' : ''} style={{ background: c }} onClick={() => onChange({ ...value, color: c })} title={COLOR_NAMES[c] || c} aria-label={COLOR_NAMES[c] || c} />)}
        </div>
      </div>
    </div>
  );
}

const pick = (c) => ({ name: c.name, founder: c.founder, slogan: c.slogan, city: c.city, logo: c.logo, color: c.color });

/** Modal de edição do perfil (Empresa › Perfil e barra do topo). */
export function CompanyEditModal({ onClose }) {
  const { state } = useGame();
  const act = useAct();
  const C = DCT.sim.company.ensure(state);
  const [v, setV] = useState(() => pick(C));
  const err = DCT.sim.company.invalid(v);
  const save = () => { const r = DCT.sim.company.update(state, v); act(r); if (r.ok) onClose(); };
  return (
    <Modal title="Perfil da empresa" onClose={onClose} className="co-edit-modal"
      actions={<>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={!!err} title={err || ''} onClick={save}>Salvar</button>
      </>}>
      <IdentityForm value={v} onChange={setV} canMoveHQ={DCT.sim.company.canMoveHQ(state)} />
      {err && <p className="c-amber small" style={{ marginTop: 8 }}>{err}</p>}
    </Modal>
  );
}
