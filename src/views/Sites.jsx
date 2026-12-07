/**
 * Mapa de sites: globo terrestre para explorar as cidades e escolher onde
 * fica o próximo data center, com clima, energia, conectividade, latência até
 * a sede e a demanda de cada região.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useAct } from '../ui/UIContext';
import { U } from '../ui/helpers';
import Globe from '../components/Globe';
import { CompanyLogo } from '../components/CompanyIdentity';
import {
  Earth, MapPin, Route, Thermometer, Snowflake, Zap, Landmark, Signal, PlugZap, Search, CircleCheck, CircleAlert, Lock, FlagTriangleRight, X, Users,
} from 'lucide-react';

const CT = DCT.data.cities;
const TYPES = DCT.data.clientTypes;
const S = DCT.sim.sites;

/** Ponto subsolar pela hora do jogo (horário de Brasília, UTC−3). */
function sunAt(hour) {
  const p = U.dateParts(hour);
  const doy = (p.month - 1) * 30.4 + p.day;
  const utc = (p.hh + 3) % 24;
  return { lon: ((12 - utc) * 15 + 540) % 360 - 180, lat: 23.44 * Math.sin((2 * Math.PI * (doy - 80)) / 365) };
}

function Bars({ n, max = 5 }) {
  return <span className="st-bars">{Array.from({ length: max }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;
}

function CityCard({ state, id, onClose }) {
  const act = useAct();
  const c = CT[id];
  const hq = S.hq(state);
  const isHq = id === hq;
  const planned = S.planned(state) === id;
  const fc = S.freeCooling(id);
  const traits = S.traits(id);
  const strong = Object.entries(c.demand || {}).filter(([, w]) => w >= 1.2).sort((a, b) => b[1] - a[1]);
  const rentPct = Math.round((c.rent - 1) * 100);
  return (
    <section className={'st-card' + (planned ? ' planned' : '') + (isHq ? ' hq' : '')}>
      <header>
        <div>
          <b>{c.name}</b>
          <small>{c.country === 'BR' ? c.uf + ' · Brasil' : c.uf}</small>
        </div>
        {isHq ? <span className="sec-tag ok">Sua sede</span> : planned ? <span className="sec-tag warn"><FlagTriangleRight size={11} /> Próximo site</span> : null}
        <button className="icon-btn st-close" onClick={onClose} title="Fechar"><X size={15} /></button>
      </header>
      <p className="ev-desc">{c.note}</p>
      <div className="st-facts">
        {!isHq && <div><span><Route size={12} /> Distância da sede</span><b>{U.fmtNum(S.distanceKm(hq, id))} km</b></div>}
        {!isHq && <div><span><Signal size={12} /> Latência até a sede</span><b>~{S.latencyMs(hq, id)} ms</b></div>}
        <div><span><Thermometer size={12} /> Temperatura média</span><b>{U.fmtNum(c.tempC, 1)} °C</b></div>
        <div><span><Snowflake size={12} /> Free cooling</span><b className={fc >= 0.5 ? 'c-green' : fc < 0.15 ? 'c-amber' : ''}>{Math.round(fc * 100)}% do ano</b></div>
        <div><span><Zap size={12} /> Energia</span><b className={c.power <= 0.8 ? 'c-green' : c.power >= 1.15 ? 'c-amber' : ''}>R$ {U.fmtNum(0.85 * c.power, 2)}/kWh</b></div>
        <div><span><Landmark size={12} /> Terreno e aluguel</span><b className={rentPct > 20 ? 'c-amber' : rentPct < -10 ? 'c-green' : ''}>{rentPct === 0 ? 'na média' : (rentPct > 0 ? '+' : '') + rentPct + '%'}</b></div>
        <div><span><Earth size={12} /> Conectividade</span><Bars n={c.conn} /></div>
        <div><span><PlugZap size={12} /> Rede elétrica</span><Bars n={c.grid} /></div>
      </div>
      {strong.length > 0 && (
        <div className="st-demand"><Users size={12} /> Procura forte: {strong.map(([t]) => <span key={t}>{TYPES[t] ? TYPES[t].label : t}</span>)}</div>
      )}
      {traits.length > 0 && (
        <ul className="st-traits">{traits.map((t) => <li key={t.text} className={t.good ? 'good' : 'bad'}>{t.good ? <CircleCheck size={13} /> : <CircleAlert size={13} />}{t.text}</li>)}</ul>
      )}
      {!isHq && (
        <div className="st-go">
          {planned
            ? <button className="btn small" onClick={() => act(S.unplan(state))}>Desfazer escolha</button>
            : <button className="btn primary" onClick={() => act(S.plan(state, id))}><FlagTriangleRight size={14} /> Escolher para o 2º data center</button>}
          <small className="muted">
            {S.unlocked(state)
              ? 'A obra do segundo site chega na próxima etapa do jogo; a cidade escolhida fica guardada.'
              : <><Lock size={11} /> A obra libera no nível {S.UNLOCK_LEVEL} (Colocation Facility). Dá para escolher a cidade desde já.</>}
          </small>
        </div>
      )}
    </section>
  );
}

export default function Sites() {
  const { state } = useGame();
  const C = DCT.sim.company.ensure(state);
  const hq = S.hq(state);
  const planned = S.planned(state);
  const [sel, setSel] = useState(planned || null);
  const [focus, setFocus] = useState(null);
  const [q, setQ] = useState('');
  const side = useRef(null);
  useEffect(() => { if (sel && side.current) side.current.scrollTo({ top: 0, behavior: 'smooth' }); }, [sel]);
  const hqC = CT[hq];
  const sunKey = Math.floor(state.time.hour);
  const sun = useMemo(() => sunAt(sunKey), [sunKey]);

  const points = Object.entries(CT).map(([id, c]) => ({
    id, lon: c.lon, lat: c.lat,
    kind: id === hq ? 'hq' : id === planned ? 'planned' : c.country === 'BR' ? 'br' : 'abroad',
    label: id === hq ? C.name + ' · ' + c.name : c.name,
    color: id === hq ? C.color : undefined,
  }));
  const target = sel && sel !== hq ? sel : planned;
  const arc = target && target !== hq ? { from: [hqC.lon, hqC.lat], to: [CT[target].lon, CT[target].lat], color: target === planned ? '#fbbf24' : '#7dd3fc' } : null;

  const pickCity = (id, fly) => {
    setSel(id);
    if (fly) setFocus({ lon: CT[id].lon, lat: CT[id].lat, zoom: CT[id].country === 'BR' ? 2.2 : 1.5, key: id + ':' + Date.now() });
  };
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = Object.entries(CT)
    .filter(([, c]) => !q || norm(c.name + ' ' + c.uf).includes(norm(q)))
    .map(([id, c]) => ({ id, c, km: S.distanceKm(hq, id) }))
    .sort((a, b) => a.km - b.km);
  const groups = Object.entries(S.REGIONS).map(([r, title]) => [title, list.filter((x) => S.region(x.id) === r)]);

  return (
    <div className="view-scroll st">
      <div className="st-head">
        <h1 className="view-title">Mapa de sites</h1>
        <span className="muted small">Arraste para girar · roda do mouse para zoom · clique numa cidade</span>
        {!S.unlocked(state) && <span className="st-lock"><Lock size={12} /> 2º data center no nível {S.UNLOCK_LEVEL} · você está no nível {state.level}</span>}
      </div>
      <div className="st-grid">
        <div className="st-globe-wrap">
          <Globe points={points} selected={sel} onSelect={(id) => pickCity(id, false)} arc={arc} focus={focus} home={[hqC.lon, hqC.lat]} sun={sun} height="100%" />
          <div className="st-legend">
            <span><i className="hq" style={{ background: C.color }} /> Sede</span>
            <span><i className="planned" /> Próximo site</span>
            <span><i className="br" /> Brasil</span>
            <span><i className="abroad" /> Exterior</span>
            <span><i className="night" /> Noite agora</span>
          </div>
        </div>
        <aside className="st-side" ref={side}>
          <section className="st-hq">
            <CompanyLogo company={C} size={38} />
            <div>
              <b>{C.name}</b>
              <small><MapPin size={11} /> Sede em {hqC.name} ({hqC.uf})</small>
              {planned && <small className="c-amber"><FlagTriangleRight size={11} /> Próximo site: {S.label(planned)} · ~{S.latencyMs(hq, planned)} ms</small>}
            </div>
          </section>
          {sel && <CityCard state={state} id={sel} onClose={() => setSel(null)} />}
          <section className="st-list">
            <label className="st-search"><Search size={14} /><input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cidade" /></label>
            {groups.map(([title, rows]) => rows.length > 0 && (
              <div key={title}>
                <h4>{title}</h4>
                <ul>
                  {rows.map(({ id, c, km }) => (
                    <li key={id} className={(id === sel ? 'sel ' : '') + (id === hq ? 'hq ' : '') + (id === planned ? 'planned' : '')} onClick={() => pickCity(id, true)}>
                      <span className="st-dot" style={id === hq ? { background: C.color } : undefined} />
                      <span className="st-name">{c.name}<small>{c.uf}</small></span>
                      <span className="st-meta">{id === hq ? 'sede' : U.fmtNum(km) + ' km · ~' + S.latencyMs(hq, id) + ' ms'}</span>
                      <span className="st-temp">{U.fmtNum(c.tempC, 0)} °C</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}
