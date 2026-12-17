/**
 * Mapa de sites: globo terrestre para explorar as cidades e escolher onde
 * fica o próximo data center, com clima, energia, conectividade, latência até
 * a sede e a demanda de cada região.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useAct, useUI } from '../ui/UIContext';
import { U } from '../ui/helpers';
import Globe from '../components/Globe';
import { CompanyLogo } from '../components/CompanyIdentity';
import { sceneOf, drawMountains, drawLandmark, drawPalmSilhouette } from '../ui/cityScene';
import {
  Earth, MapPin, Route, Thermometer, Snowflake, Zap, Landmark, Signal, PlugZap, Search, CircleCheck, CircleAlert, Lock, FlagTriangleRight, X, Users, HardHat, Building2, ArrowRightLeft, Maximize2,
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

/** Ilustração da cidade: céu, serra, prédios e o marco (canvas desenhado à mão). */
function CityArt({ id }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 340, H = 96;
    cv.width = W * dpr; cv.height = H * dpr;
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = CT[id], sc = sceneOf(id);
    const sky = { tropical: ['#1e5f8f', '#f0b46a'], cold: ['#2b3d57', '#9fb4c9'], arid: ['#3b5d86', '#e8b97a'], savanna: ['#355c84', '#e3a866'], temperate: ['#26476e', '#c99a7a'] }[sc.biome];
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, sky[0]); g.addColorStop(1, sky[1]); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,240,200,.85)'; x.beginPath(); x.arc(W * 0.16, H * 0.3, 9, 0, 7); x.fill();
    const base = H - 14;
    const seed = [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 99991, 7);
    if (sc.mountains) drawMountains(x, W, base, sc.mountains === 2 ? 1 : 1, ['rgba(40,60,90,.75)', 'rgba(50,72,104,.85)'], sc.snowcap, seed);
    const col = '#15202e';
    let px = -10, k = 0;
    const dens = [0.5, 0.5, 0.8, 1.1][sc.dense] || 0.8;
    while (px < W + 10) { const r = ((seed * 31 + k * 977) % 1000) / 1000; const w = 10 + r * 22, h = (8 + ((k * 37 + seed) % 30)) * dens; x.fillStyle = k % 2 ? '#1b2838' : col; x.fillRect(px, base - h, w, h); px += w + 2; k++; }
    if (sc.landmark) drawLandmark(x, sc.landmark, W * 0.66, base, 0.55, col, false);
    if (sc.biome === 'tropical') for (let i = 0; i < 4; i++) drawPalmSilhouette(x, W * (0.08 + i * 0.26), base + 2, 22 + (i % 2) * 6, col);
    const sea = (DCT.data.cables || {})[id];
    x.fillStyle = sea ? '#123a5a' : '#1f2a1a'; x.fillRect(0, base, W, H - base);
    if (sea) { x.fillStyle = 'rgba(255,255,255,.18)'; for (let i = 0; i < 14; i++) x.fillRect((i * 53 + seed) % W, base + 4 + (i % 3) * 3, 10, 1); }
  }, [id]);
  return <canvas ref={ref} className="st-art" />;
}

function Bars({ n, max = 5 }) {
  return <span className="st-bars">{Array.from({ length: max }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;
}

/** Ações do card: planejar, construir, acompanhar a obra ou operar o site. */
function CityActions({ state, id }) {
  const act = useAct();
  const ui = useUI();
  const site = S.siteByCity(state, id);
  const build = S.building(state);
  const planned = S.planned(state) === id;
  const L = DCT.data.levels;
  if (site) {
    const nx = L[S.tier(state, site.id)];
    const why = site.id !== 'hq' ? S.expandBlock(state, site.id) : null;
    return (
      <div className="st-go">
        <div className="st-go-row">
          {site.id !== S.active(state)
            ? <button className="btn primary" onClick={() => ui.switchSite(site.id)}><ArrowRightLeft size={14} /> Operar este site</button>
            : <span className="muted small">Você está operando este site.</span>}
          {site.id !== 'hq' && nx && (
            <button className="btn small" disabled={!!why} title={why || ''} onClick={() => act(S.expand(state, site.id))}><Maximize2 size={13} /> Ampliar para {nx.short} · {U.fmtMoney(S.expandCost(state, site.id))}</button>
          )}
        </div>
        <small className="muted">{S.tierLevel(state, site.id).name}{site.id === 'hq' ? ': a sede cresce com o nível da empresa.' : why ? ' · ' + why : ''}</small>
      </div>
    );
  }
  if (build && build.city === id) {
    const p = S.buildProgress(state);
    return (
      <div className="st-go">
        <div className="st-build"><HardHat size={14} /> Obra: {Math.round(p * 100)}%<span>pronta em {U.fmtDate(build.endsAt, false)}</span></div>
        <div className="st-build-bar"><i style={{ width: p * 100 + '%' }} /></div>
      </div>
    );
  }
  const L2 = L[S.START_TIER - 1];
  const why = S.buildBlock(state, id);
  const cost = S.buildCost(state, id);
  return (
    <div className="st-go">
      {S.unlocked(state) && planned
        ? <div className="st-go-row">
            <button className="btn primary" disabled={!!why} title={why || ''} onClick={() => act(S.build(state, id))}><HardHat size={14} /> Construir aqui · {U.fmtMoney(cost)}</button>
            <button className="btn small" onClick={() => act(S.unplan(state))}>Desfazer escolha</button>
          </div>
        : planned
          ? <button className="btn small" onClick={() => act(S.unplan(state))}>Desfazer escolha</button>
          : <button className="btn primary" onClick={() => act(S.plan(state, id))}><FlagTriangleRight size={14} /> Escolher para o 2º data center</button>}
      <small className="muted">
        Obra de {U.fmtMoney(cost)} em {S.BUILD_DAYS} dias: um {L2.name} ({L2.room.w}×{L2.room.h}, {U.fmtNum(L2.supplyKW)} kW) com aluguel de {U.fmtMoney(S.rentAt(state, id))}/mês.
        {!S.unlocked(state) && <> <Lock size={11} /> Libera no nível {S.UNLOCK_LEVEL} ({L[S.UNLOCK_LEVEL - 1].name}); dá para escolher a cidade desde já.</>}
        {S.unlocked(state) && why && planned && <> {why}</>}
      </small>
    </div>
  );
}

/** Conectividade e energia da cidade: operadoras, PTT, cabos submarinos e matriz elétrica. */
function CityNet({ id }) {
  const c = CT[id];
  const N = DCT.sim.network;
  const cars = N.carriersAt(null, id).map((k) => DCT.data.carriers.list[k]);
  const ix = DCT.data.peering.ix[id];
  const cables = (DCT.data.cables || {})[id] || [];
  const mix = (DCT.data.energyMix || {})[c.country];
  return (
    <div className="st-net">
      <div className="st-net-row"><span>Operadoras</span><div className="st-chips">{cars.map((x) => <i key={x.asn} style={{ '--cc': x.color }} title={x.tier + ' · SLA ' + x.sla + '%'}>{x.name} <small>AS{x.asn}</small></i>)}</div></div>
      <div className="st-net-row"><span>PTT</span><b>{ix ? ix.name + ' · ' + U.fmtNum(ix.members) + ' redes' : 'sem ponto de troca local'}</b></div>
      {cables.length > 0 && <div className="st-net-row"><span>Cabos submarinos</span><div className="st-chips sea">{cables.map((x) => <i key={x}>{x}</i>)}</div></div>}
      {mix && <div className="st-net-row"><span>Matriz elétrica</span><div className="st-mix"><b>{mix[0]}</b><div className="st-mix-bar"><i style={{ width: mix[1] * 100 + '%' }} /></div><small>{Math.round(mix[1] * 100)}% renovável</small></div></div>}
    </div>
  );
}

function CityCard({ state, id, onClose }) {
  const c = CT[id];
  const hq = S.hq(state);
  const isHq = id === hq;
  const site = S.siteByCity(state, id);
  const build = S.building(state);
  const planned = S.planned(state) === id;
  const fc = S.freeCooling(id);
  const traits = S.traits(id);
  const strong = Object.entries(c.demand || {}).filter(([, w]) => w >= 1.2).sort((a, b) => b[1] - a[1]);
  const rentPct = Math.round((S.rentFactor(state, id) - 1) * 100);
  const tag = isHq ? <span className="sec-tag ok">Sua sede</span>
    : site ? <span className="sec-tag ok"><Building2 size={11} /> Seu site</span>
      : build && build.city === id ? <span className="sec-tag warn"><HardHat size={11} /> Em obra</span>
        : planned ? <span className="sec-tag warn"><FlagTriangleRight size={11} /> Próximo site</span> : null;
  return (
    <section className={'st-card' + (planned ? ' planned' : '') + (isHq || site ? ' hq' : '')}>
      <header>
        <div>
          <b>{c.name}</b>
          <small>{c.country === 'BR' ? c.uf + ' · Brasil' : c.uf}</small>
        </div>
        {tag}
        <button className="icon-btn st-close" onClick={onClose} title="Fechar"><X size={15} /></button>
      </header>
      <CityArt id={id} />
      <p className="ev-desc">{c.note}</p>
      <div className="st-facts">
        {!isHq && <div><span><Route size={12} /> Distância da sede</span><b>{U.fmtNum(S.distanceKm(hq, id))} km</b></div>}
        {!isHq && <div><span><Signal size={12} /> Latência até a sede</span><b>~{S.latencyMs(hq, id)} ms</b></div>}
        <div><span><Thermometer size={12} /> Temperatura média</span><b>{U.fmtNum(c.tempC, 1)} °C</b></div>
        <div><span><Snowflake size={12} /> Free cooling</span><b className={fc >= 0.5 ? 'c-green' : fc < 0.15 ? 'c-amber' : ''}>{Math.round(fc * 100)}% do ano</b></div>
        <div><span><Zap size={12} /> Energia</span><b className={c.power <= 0.8 ? 'c-green' : c.power >= 1.15 ? 'c-amber' : ''}>R$ {U.fmtNum(S.kwhAt(state, id), 2)}/kWh</b></div>
        <div><span><Landmark size={12} /> Terreno e aluguel</span><b className={rentPct > 20 ? 'c-amber' : rentPct < -10 ? 'c-green' : ''}>{isHq ? 'referência' : rentPct === 0 ? 'igual à sede' : (rentPct > 0 ? '+' : '') + rentPct + '% da sede'}</b></div>
        <div><span><Earth size={12} /> Conectividade</span><Bars n={c.conn} /></div>
        <div><span><PlugZap size={12} /> Rede elétrica</span><Bars n={c.grid} /></div>
      </div>
      <CityNet id={id} />
      {strong.length > 0 && (
        <div className="st-demand"><Users size={12} /> Procura forte: {strong.map(([t]) => <span key={t}>{TYPES[t] ? TYPES[t].label : t}</span>)}</div>
      )}
      {traits.length > 0 && (
        <ul className="st-traits">{traits.map((t) => <li key={t.text} className={t.good ? 'good' : 'bad'}>{t.good ? <CircleCheck size={13} /> : <CircleAlert size={13} />}{t.text}</li>)}</ul>
      )}
      <CityActions state={state} id={id} />
    </section>
  );
}

export default function Sites() {
  const { state } = useGame();
  const C = DCT.sim.company.ensure(state);
  const hq = S.hq(state);
  const planned = S.planned(state);
  const [sel, setSel] = useState(planned || (S.building(state) || {}).city || null);
  const [focus, setFocus] = useState(null);
  const [q, setQ] = useState('');
  const side = useRef(null);
  useEffect(() => { if (sel && side.current) side.current.scrollTo({ top: 0, behavior: 'smooth' }); }, [sel]);
  const hqC = CT[hq];
  const sunKey = Math.floor(state.time.hour);
  const sun = useMemo(() => sunAt(sunKey), [sunKey]);

  const build = S.building(state);
  const own = new Set(S.list(state).map((s) => S.cityOf(state, s.id)));
  const next = build ? build.city : planned;
  const points = Object.entries(CT).map(([id, c]) => ({
    id, lon: c.lon, lat: c.lat,
    kind: own.has(id) ? 'hq' : id === next ? 'planned' : c.country === 'BR' ? 'br' : 'abroad',
    label: id === hq ? C.name + ' · ' + c.name : own.has(id) ? c.name + ' (site)' : c.name,
    color: own.has(id) ? C.color : undefined,
  }));
  const second = S.list(state).find((s) => s.id !== 'hq');
  const target = sel && sel !== hq ? sel : next || (second && second.city);
  const arc = target && target !== hq ? { from: [hqC.lon, hqC.lat], to: [CT[target].lon, CT[target].lat], color: target === next ? '#fbbf24' : own.has(target) ? C.color : '#7dd3fc' } : null;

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
        {S.unlocked(state) && !build && !S.many(state) && <span className="st-lock ok"><HardHat size={12} /> 2º data center liberado: escolha a cidade e construa</span>}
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
              {S.list(state).filter((x) => x.id !== 'hq').map((x) => <small key={x.id}><Building2 size={11} /> Site em {S.label(x.city)} · ~{S.latencyMs(hq, x.city)} ms</small>)}
              {build && <small className="c-amber"><HardHat size={11} /> Obra em {S.label(build.city)}: {Math.round(S.buildProgress(state) * 100)}%</small>}
              {!build && planned && <small className="c-amber"><FlagTriangleRight size={11} /> Próximo site: {S.label(planned)} · ~{S.latencyMs(hq, planned)} ms</small>}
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
