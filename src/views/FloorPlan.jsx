/**
 * Tela de construção: sala em perspectiva isométrica (Canvas 2D animado).
 * Arrastar move a câmera, roda do mouse dá zoom, Q/E giram a sala.
 * Clique seleciona o equipamento; no modo construção posiciona o item do estoque.
 */
import { useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, inventoryGroups, POWER_MODE, deviceStatus } from '../ui/helpers';
import { drawIso, fitCamera, pickObject, pickTile, rackH, BASE_TH, techInfo, makeView, cinemaInfo, outsideSpots, ROOM_STYLES, genTile } from '../ui/isoRenderer';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import { ambientEnter, ambientLevel } from '../ui/ambient';
import { Palette, Check, Film, Cctv, MousePointer2, Flame, RotateCcw, RotateCw, ZoomIn, ZoomOut, Maximize, ShoppingCart, Thermometer, Zap, Snowflake, Server, Droplets } from 'lucide-react';

// Câmera sobrevive à troca de tela
let camStore = null;
let camAnim = null; // alvo de transição suave { zoom, px, py }
const reducedMotion = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Modo cinema ----------
   A câmera se dirige sozinha: escolhe um plano (visão geral, um rack, alguém da
   equipe andando, o pátio de geradores), aproxima devagar e corta para o próximo.
   O que está acontecendo tem prioridade: incêndio, caminhão na doca, equipamento em falha. */
const cine = { on: false, shot: null, t0: 0, saved: null, n: 0 };
const rndPick = (a) => a[Math.floor(Math.random() * a.length)];

function nextShot(state, t, cw, ch) {
  const I = DCT.sim.infra;
  const info = cinemaInfo(state, t);
  const prev = cine.shot;
  const rot = !prev || Math.random() < 0.45 ? Math.floor(Math.random() * 4) : prev.rot;
  const v0 = makeView(state, { zoom: 1, px: 0, py: 0, rot }, cw, ch);
  const drift = () => { const a = Math.random() * Math.PI * 2; return [Math.cos(a) * 0.12, Math.sin(a) * 0.12]; };
  const at = (f) => [f.x + 0.5, f.y + 0.5];
  const outside = outsideSpots(state, v0);
  const yardW = v0.Rinv(outside.yard[0], outside.yard[1]);
  const isGen = (f) => EQ[f.model].category === 'generator';
  const base = { rot, drift: drift(), h: 0.8 };
  if (info.fireIds.length) {
    const f = I.floorById(state, info.fireIds[0]);
    if (f) return { ...base, world: isGen(f) ? yardW : at(f), z: 2.4, dur: 16000, title: 'Incêndio · ' + f.name, drift: [0, 0] };
  }
  if (info.tour && (!prev || prev.kind !== 'tour')) return { ...base, kind: 'tour', follow: info.tour.id, world: [info.tour.x, info.tour.y], z: 3, h: 0.9, dur: 14000, title: 'Visita guiada · ' + info.tour.client };
  if (info.truck && (!prev || prev.kind !== 'dock')) return { ...base, kind: 'dock', world: v0.Rinv(outside.dock[0], outside.dock[1]), z: 2.2, dur: 13000, title: 'Entrega chegando na doca', h: 0.3 };
  const failed = state.floor.filter((f) => f.status === 'failed' || f.status === 'repairing');
  if (failed.length && Math.random() < 0.35) { const f = rndPick(failed); return { ...base, world: isGen(f) ? yardW : at(f), z: 3, dur: 9000, title: (f.status === 'repairing' ? 'Em reparo · ' : 'Em falha · ') + f.name }; }
  const racks = state.floor.filter((f) => EQ[f.model].category === 'rack' && I.devicesInRack(state, f.id).length);
  const people = info.techs.filter((tk) => !tk.npc);
  const pool = ['overview', 'overview', 'yard'];
  if (racks.length) pool.push('rack', 'rack', 'rack');
  if (info.techs.length) pool.push('tech', 'tech', 'tech');
  let kind = rndPick(pool);
  if (prev && prev.kind === kind && kind !== 'rack') kind = rndPick(pool);
  if (kind === 'rack') {
    const f = rndPick(racks), kw = DCT.sim.infra.devicesInRack(state, f.id).length;
    return { ...base, kind, world: at(f), z: 3 + Math.random() * 1.5, h: 1.2, dur: 9000, title: f.name + ' · ' + kw + ' equipamento(s)' };
  }
  if (kind === 'tech') {
    const tk = rndPick(people.length ? people : info.techs), ti = techInfo(state, tk.id);
    return { ...base, kind, follow: tk.id, world: [tk.x, tk.y], z: 3.4, h: 0.9, dur: 10000, title: ti ? ti.name + ' · ' + ti.task : 'Equipe na sala' };
  }
  if (kind === 'yard') return { ...base, kind, world: yardW, z: 2.2, h: 0.5, dur: 9000, title: 'Pátio de geradores' };
  return { ...base, kind: 'overview', dur: 10000, title: DCT.data.levels[(state.level || 1) - 1].name };
}

/** Um quadro do diretor: posiciona a câmera conforme o plano atual. */
function directCinema(state, t, cw, ch, onCut) {
  if (!cine.shot || t - cine.t0 > cine.shot.dur) {
    cine.shot = nextShot(state, t, cw, ch); cine.t0 = t; cine.n++;
    onCut({ key: cine.n, title: cine.shot.title, dur: cine.shot.dur });
  }
  const sh = cine.shot, s = (t - cine.t0) / 1000;
  camAnim = null;
  if (sh.kind === 'overview') {
    const f = fitCamera(state, cw, ch, sh.rot), k = 1 + 0.012 * s;
    Object.assign(camStore, { zoom: f.zoom * k, px: f.px * k, py: f.py * k, rot: sh.rot });
    return;
  }
  if (sh.follow) {
    const ci = cinemaInfo(state, t), tk = ci.techs.find((x) => x.id === sh.follow) || (ci.tour && ci.tour.id === sh.follow ? ci.tour : null);
    if (tk) { sh.world = [sh.world[0] + (tk.x - sh.world[0]) * 0.06, sh.world[1] + (tk.y - sh.world[1]) * 0.06]; }
  }
  const zoom = sh.z * (1 + 0.015 * s);
  const wx = sh.world[0] + (sh.follow ? 0 : sh.drift[0] * s), wy = sh.world[1] + (sh.follow ? 0 : sh.drift[1] * s);
  const v1 = makeView(state, { zoom, px: 0, py: 0, rot: sh.rot }, cw, ch);
  const sp = v1.P(wx, wy, BASE_TH * zoom * sh.h);
  Object.assign(camStore, { zoom, px: cw / 2 - sp[0], py: ch / 2 - sp[1], rot: sh.rot });
}

function Tooltip({ state, snap, hover }) {
  if (!hover || (!hover.id && !hover.tile)) return null;
  if (hover.id === 'door') {
    return (
      <div className="floor-tip" style={{ left: hover.px + 16, top: hover.py + 16 }}>
        <b>Porta de acesso</b>
        <div>Leitor de crachá · liga ao escritório</div>
        <div className="muted">Clique para ir ao escritório</div>
      </div>
    );
  }
  if (hover.id && hover.id.startsWith('tech:')) {
    const p = techInfo(state, hover.id.slice(5));
    if (!p) return null;
    return (
      <div className="floor-tip" style={{ left: hover.px + 16, top: hover.py + 16 }}>
        <b>{p.name}</b>
        <div>{p.role}</div>
        <div className="muted">{p.task}</div>
      </div>
    );
  }
  const I = DCT.sim.infra;
  const dev = hover.id ? I.deviceById(state, hover.id) : null;
  if (dev) {
    const m = EQ[dev.model], st = deviceStatus(state, snap, dev);
    const rack = I.floorById(state, dev.rackId);
    return (
      <div className="floor-tip" style={{ left: hover.px + 16, top: hover.py + 16 }}>
        <b>{dev.name}</b>
        <span className="muted">{m.name}</span>
        <span className={'c-' + st.tone}>● {st.label}</span>
        <span className="muted small">{rack ? rack.name : ''} · U{dev.u}{m.units > 1 ? '–' + (dev.u + m.units - 1) : ''}</span>
      </div>
    );
  }
  const ent = hover.id ? I.floorById(state, hover.id) : null;
  const pos = ent ? { x: ent.x, y: ent.y } : hover.tile;
  const temp = DCT.sim.cooling.tileTemp(state, snap.thermalCtx, pos.x, pos.y);
  const lines = [];
  if (ent) {
    const m = EQ[ent.model];
    lines.push(<b key="n">{ent.name}</b>);
    lines.push(<span key="m" className="muted">{m.name}</span>);
    if (m.category === 'rack') {
      const devs = I.devicesInRack(state, ent.id);
      const used = devs.reduce((a, d) => a + EQ[d.model].units, 0);
      lines.push(<span key="r">{devs.length} equip. · {used}/{m.units}U · {U.fmtNum(snap.rackKW[ent.id] || 0, 2)} / {m.maxKW} kW</span>);
      if (snap.rackInlet[ent.id] != null) lines.push(<span key="i">Entrada de ar {U.fmtNum(snap.rackInlet[ent.id], 1)} °C</span>);
    }
    if (m.category === 'cooling') lines.push(<span key="c">{m.coolingKW} kW de refrigeração</span>);
    if (m.category === 'ups') lines.push(<span key="u">Bateria {U.fmtNum(ent.charge || 0, 1)} / {m.batteryKWh} kWh</span>);
    if (ent.status !== 'ok') lines.push(<span key="s" className="c-red">{ent.status === 'repairing' ? 'Em reparo' : 'Com falha'}</span>);
  } else {
    lines.push(<span key="f" className="muted">Piso livre</span>);
  }
  lines.push(<span key="t" className="muted small">({pos.x + 1}, {pos.y + 1}) · {U.fmtNum(temp, 1)} °C</span>);
  return <div className="floor-tip" style={{ left: hover.px + 16, top: hover.py + 16 }}>{lines}</div>;
}

function Hud({ state, snap, onOpen }) {
  const lvl = DCT.sim.sites.tierLevel(state); // porte do prédio do site ativo
  const racks = DCT.sim.infra.racks(state).length;
  const powerPct = snap.supplyKW ? snap.totalKW / snap.supplyKW : 0;
  const coolPct = snap.coolingCapKW ? snap.heatKW / snap.coolingCapKW : (snap.heatKW > 0 ? 1 : 0);
  const mode = POWER_MODE[state.power.mode] || {};
  const tone = (p) => (p > 0.9 ? 'red' : p > 0.75 ? 'amber' : 'green');
  return (
    <button className="iso-hud" onClick={onOpen} title="Detalhes da sala: energia, refrigeração e rede">
      <div className="iso-hud-title">{lvl.name} <span className="muted">· {state.room.width}×{state.room.height}</span></div>
      <div className="iso-hud-row"><Server size={13} /> {racks} rack(s) · {snap.serversOnline}/{snap.serversTotal} servidores</div>
      <div className="iso-hud-row"><Zap size={13} /> {U.fmtNum(snap.totalKW, 1)} / {U.fmtNum(snap.supplyKW, 0)} kW
        <span className={'iso-bar ' + tone(powerPct)}><i style={{ width: Math.min(100, powerPct * 100) + '%' }} /></span></div>
      <div className="iso-hud-row"><Snowflake size={13} /> {U.fmtNum(snap.heatKW, 1)} / {U.fmtNum(snap.coolingCapKW, 0)} kW
        <span className={'iso-bar ' + tone(coolPct)}><i style={{ width: Math.min(100, coolPct * 100) + '%' }} /></span></div>
      {snap.liquid && (snap.liquid.demandKW > 0 || snap.liquid.capKW > 0) && (
        <div className="iso-hud-row" title="Calor levado pela água (portas traseiras e DLC) / capacidade das CDUs"><Droplets size={13} /> {U.fmtNum(snap.liquid.demandKW, 1)} / {U.fmtNum(snap.liquid.capKW, 0)} kW água
          <span className={'iso-bar ' + tone(snap.liquid.capKW ? snap.liquid.demandKW / snap.liquid.capKW : 1)}><i style={{ width: Math.min(100, (snap.liquid.capKW ? snap.liquid.demandKW / snap.liquid.capKW : 1) * 100) + '%' }} /></span></div>
      )}
      {state.thermal.hallTemps && (state.room.halls || []).length
        ? <div className="iso-hud-row" title="Cada hall tem o seu ar: o calor de um não passa para o outro"><Thermometer size={13} /> {state.thermal.hallTemps.map((v, k) => (k ? state.room.halls[k - 1].name.replace('Hall ', '') : 'A') + ' ' + U.fmtNum(v, 1) + '°').join(' · ')} · PUE {U.fmtNum(snap.pue, 2)}</div>
        : <div className="iso-hud-row"><Thermometer size={13} /> Sala {U.fmtNum(snap.roomTemp, 1)} °C · PUE {U.fmtNum(snap.pue, 2)}</div>}
      {state.power.mode !== 'utility' && <div className={'iso-hud-mode ' + (state.power.mode === 'blackout' ? 'red' : 'amber')}>{mode.label || state.power.mode}</div>}
    </button>
  );
}

export default function FloorPlan() {
  const { state, snap } = useGame();
  const ui = useUI();
  const act = useAct();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const live = useRef({});
  const frame = useRef({ hits: [], view: null });
  const drag = useRef(null);
  const [hover, setHover] = useState(null); // { tile, id, px, py }
  const [, force] = useState(0);
  const [cctv, setCctv] = useState(false);
  const [cinema, setCinema] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [cut, setCut] = useState(null);
  const cutRef = useRef(setCut); cutRef.current = setCut;
  const enterCinema = () => {
    if (cine.on) return;
    play('toggle'); ui.select(null); setHover(null);
    cine.on = true; cine.shot = null; cine.saved = { ...camStore };
    document.body.classList.add('cinema-mode'); setCinema(true);
  };
  const exitCinema = () => {
    if (!cine.on) return;
    cine.on = false; cine.shot = null;
    if (cine.saved) camStore = { ...cine.saved };
    document.body.classList.remove('cinema-mode'); setCinema(false); setCut(null); force((n) => n + 1);
  };
  useEffect(() => () => { if (cine.on) { cine.on = false; document.body.classList.remove('cinema-mode'); if (cine.saved) camStore = { ...cine.saved }; } }, []);
  useEffect(() => ambientEnter(), []);
  ambientLevel(snap.supplyKW ? snap.totalKW / snap.supplyKW : 0);

  live.current = { state, snap, opts: { hover: hover && hover.tile, hoverId: hover && hover.id, selection: ui.selection, buildModel: ui.buildModel, heatmap: ui.heatmap, reduced: reducedMotion } };

  // Câmera inicial enquadrando a sala (e de novo quando a sala muda de tamanho)
  useEffect(() => {
    const el = wrapRef.current;
    const key = state.room.width + 'x' + state.room.height;
    if (!camStore || camStore.key !== key) camStore = { ...fitCamera(state, el.clientWidth, el.clientHeight), key };
    force((n) => n + 1);
  }, [state.room.width, state.room.height]);

  // Loop de animação
  useEffect(() => {
    let raf;
    const loop = (t) => {
      const c = canvasRef.current, L = live.current;
      if (c && camStore) {
        if (cine.on) directCinema(L.state, t, c.clientWidth, c.clientHeight, (x) => cutRef.current(x));
        if (camAnim) {
          const k = 0.16;
          for (const p of ['zoom', 'px', 'py']) camStore[p] += (camAnim[p] - camStore[p]) * k;
          if (Math.abs(camAnim.zoom - camStore.zoom) < 0.002 && Math.abs(camAnim.px - camStore.px) < 0.5 && Math.abs(camAnim.py - camStore.py) < 0.5) { Object.assign(camStore, camAnim); camAnim = null; }
        }
        const r = drawIso(c, L.state, L.snap, camStore, L.opts, t);
        if (r && r.hits) frame.current = r;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Zoom com a roda, mantendo o ponto sob o cursor parado
  useEffect(() => {
    const c = canvasRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  const zoomAt = (mx, my, f) => {
    camAnim = null;
    const c = canvasRef.current;
    const z0 = camStore.zoom, z1 = U.clamp(z0 * f, 0.3, 10);
    const ax = c.clientWidth / 2 + camStore.px, ay = c.clientHeight / 2 + camStore.py;
    camStore.px += (mx - ax) * (1 - z1 / z0);
    camStore.py += (my - ay) * (1 - z1 / z0);
    camStore.zoom = z1;
  };
  // Duplo clique: aproxima a câmera do rack (ou do rack do equipamento)
  const focus = (id) => {
    const I = DCT.sim.infra, view = frame.current.view, c = canvasRef.current;
    const dev = I.deviceById(state, id);
    const f = I.floorById(state, dev ? dev.rackId : id);
    if (!f || !view) return;
    const isRack = EQ[f.model].category === 'rack';
    let fx = f.x, fy = f.y;
    if (EQ[f.model].category === 'generator') { const g = genTile(state, view, f.id); if (!g) return; [fx, fy] = g; }
    const z0 = camStore.zoom, z1 = Math.max(z0, isRack ? 7 : 2.6);
    let hz = 0.6;
    if (isRack) {
      // mira no meio dos equipamentos instalados (ou do próprio equipamento)
      const units = EQ[f.model].units;
      const devs = dev ? [dev] : I.devicesInRack(state, f.id);
      const lo = devs.length ? Math.min(...devs.map((d) => d.u - 1)) : 0;
      const hi = devs.length ? Math.max(...devs.map((d) => d.u - 1 + EQ[d.model].units)) : units;
      hz = rackH(f) * (0.05 + (((lo + hi) / 2) / units) * 0.9);
    }
    const sp = view.P(fx + 0.5, fy + 0.5, BASE_TH * z0 * hz);
    const px = camStore.px + (c.clientWidth / 2 - sp[0]), py = camStore.py + (c.clientHeight / 2 - sp[1]);
    camAnim = { zoom: z1, px: px * (z1 / z0), py: py * (z1 / z0) };
  };
  const rotate = (d) => { play('click'); camAnim = null; camStore.rot = (camStore.rot + d + 4) % 4; camStore.px = 0; force((n) => n + 1); };
  const fit = () => { const el = wrapRef.current; camAnim = null; camStore = { ...fitCamera(state, el.clientWidth, el.clientHeight, camStore.rot), key: camStore.key }; };
  const zoomBtn = (f) => { const c = canvasRef.current; zoomAt(c.clientWidth / 2, c.clientHeight / 2, f); };

  // Atalhos: Q/E giram, +/- zoom, F enquadra
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select, .term')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (cine.on) { if (k === 'escape' || k === 'c') { e.preventDefault(); e.stopImmediatePropagation(); exitCinema(); } return; }
      if (k === 'c') enterCinema();
      else if (k === 'q') rotate(-1);
      else if (k === 'e') rotate(1);
      else if (k === '+' || k === '=') zoomBtn(1.2);
      else if (k === '-') zoomBtn(1 / 1.2);
      else if (k === 'f') fit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const local = (e) => { const r = canvasRef.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const probe = (X, Y) => {
    const { hits, view } = frame.current;
    if (!view) return { tile: null, id: null };
    const id = ui.buildModel ? null : pickObject(hits, X, Y);
    return { tile: pickTile(state, view, X, Y), id };
  };

  const onDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    camAnim = null;
    drag.current = { x: e.clientX, y: e.clientY, px: camStore.px, py: camStore.py, moved: false, mid: e.button === 1 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.moved || Math.hypot(dx, dy) > 5) {
        d.moved = true;
        camStore.px = d.px + dx; camStore.py = d.py + dy;
        if (hover) setHover(null);
        return;
      }
    }
    const [X, Y] = local(e);
    const p = probe(X, Y);
    const tk = (h) => (h ? (h.id || '') + ':' + (h.tile ? h.tile.x + ',' + h.tile.y : '') : '');
    const nh = p.tile || p.id ? { ...p, px: X, py: Y } : null;
    if (tk(nh) !== tk(hover) || (nh && hover && (Math.abs(nh.px - hover.px) > 3 || Math.abs(nh.py - hover.py) > 3))) setHover(nh);
  };
  const onUp = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.mid) return;
    const [X, Y] = local(e);
    const p = probe(X, Y);
    if (ui.buildModel) {
      const toYard = EQ[ui.buildModel].category === 'generator';
      if (!p.tile && !toYard) return;
      const tile = p.tile || { x: 0, y: 0 };
      const r = act(DCT.sim.infra.placeFloor(state, ui.buildModel, tile.x, tile.y), { sound: 'place' });
      if (r.ok) {
        if (!DCT.sim.infra.inventoryCount(state, ui.buildModel)) ui.setBuildModel(null);
        if (EQ[DCT.sim.infra.floorById(state, r.id).model].category === 'rack') ui.select(r.id);
      }
      return;
    }
    if (p.id && p.id.startsWith('tech:')) return;
    if (p.id === 'door') { play('click'); ui.setView('office'); return; }
    const id = p.id || (p.tile && (DCT.sim.infra.floorAt(state, p.tile.x, p.tile.y) || {}).id) || null;
    if (id) play('click');
    ui.select(id);
  };

  const floorStock = inventoryGroups(state, 'floor');
  const buildName = ui.buildModel ? EQ[ui.buildModel].name : null;
  const dragging = drag.current && drag.current.moved;

  return (
    <div className="floor-view iso">
      <div className="iso-palette">
        <button className={'iso-tool' + (!ui.buildModel ? ' on' : '')} onClick={() => ui.setBuildModel(null)} title="Selecionar (Esc)">
          <span className="iso-tool-ic"><MousePointer2 size={18} /></span><span className="iso-tool-name">Selecionar</span>
        </button>
        <div className="iso-sep" />
        {floorStock.map(({ model, count }) => (
          <button key={model} data-tut={'tool-' + EQ[model].category} className={'iso-tool cat-' + EQ[model].category + (ui.buildModel === model ? ' on' : '')} onClick={() => { play('click'); ui.setBuildModel(ui.buildModel === model ? null : model); }} title={'Posicionar ' + EQ[model].name}>
            <span className="iso-tool-ic"><CategoryIcon category={EQ[model].category} size={18} /></span>
            <span className="iso-tool-name">{EQ[model].name}</span>
            <span className="iso-tool-count">{count}</span>
          </button>
        ))}
        {!floorStock.length && (
          <button className="iso-tool shop" onClick={() => ui.setView('shop')}>
            <span className="iso-tool-ic"><ShoppingCart size={18} /></span><span className="iso-tool-name">Estoque vazio — ir à Loja</span>
          </button>
        )}
        <div className="spacer" />
        <button className={'iso-tool' + (ui.heatmap ? ' on heat' : '')} onClick={() => { play('toggle'); ui.setHeatmap(!ui.heatmap); }} title="Mapa de calor">
          <span className="iso-tool-ic"><Flame size={18} /></span><span className="iso-tool-name">Calor</span>
        </button>
      </div>

      <div className={'floor-wrap iso-wrap' + (ui.buildModel ? ' building' : '') + (dragging ? ' panning' : '') + (cctv ? ' cctv' : '')} ref={wrapRef} onMouseLeave={() => setHover(null)}>
        <canvas ref={canvasRef}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          onDoubleClick={(e) => { if (ui.buildModel) return; const [X, Y] = local(e); const p = probe(X, Y); if (p.id === 'door' || (p.id && p.id.startsWith('tech:'))) return; const id = p.id || (p.tile && (DCT.sim.infra.floorAt(state, p.tile.x, p.tile.y) || {}).id); if (id) focus(id); }}
          onContextMenu={(e) => { e.preventDefault(); ui.setBuildModel(null); }} />
        <Hud state={state} snap={snap} onOpen={() => { play('click'); ui.select(ui.selection === 'room' ? null : 'room'); }} />
        <div className="iso-cam">
          <button onClick={() => rotate(-1)} title="Girar (Q)"><RotateCcw size={16} /></button>
          <button onClick={() => rotate(1)} title="Girar (E)"><RotateCw size={16} /></button>
          <button onClick={() => zoomBtn(1.2)} title="Aproximar (+)"><ZoomIn size={16} /></button>
          <button onClick={() => zoomBtn(1 / 1.2)} title="Afastar (−)"><ZoomOut size={16} /></button>
          <button onClick={fit} title="Enquadrar (F)"><Maximize size={16} /></button>
          <button className={cctv ? 'on' : ''} onClick={() => { play('toggle'); setCctv(!cctv); }} title="Câmera de segurança"><Cctv size={16} /></button>
          <button onClick={enterCinema} title="Modo cinema (C)"><Film size={16} /></button>
          <button className={styleOpen ? 'on' : ''} onClick={() => { play('click'); setStyleOpen(!styleOpen); }} title="Estilo da sala"><Palette size={16} /></button>
        </div>
        {styleOpen && (
          <div className="iso-style-menu">
            <div className="iso-style-head">Estilo da sala</div>
            {ROOM_STYLES.map((s) => {
              const cur = ((state.company && state.company.roomStyle) || 'classic') === s.id;
              return (
                <button key={s.id} className={'iso-style-opt' + (cur ? ' on' : '')} onClick={() => { act(DCT.sim.company.setRoomStyle(state, s.id), { sound: 'toggle' }); }}>
                  <span className="iso-style-sw">{s.swatch.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                  <span>{s.name}</span>
                  {cur && <Check size={14} />}
                </button>
              );
            })}
            <p className="iso-style-note">O nível da instalação também muda a sala: piso elevado a partir do nível 2, faixas de circulação na colocation e luz na cor da empresa no hyperscale.</p>
          </div>
        )}
        <div className={'iso-hint' + (buildName ? ' build' : '')}>
          {buildName
            ? EQ[ui.buildModel].category === 'generator'
              ? <>Instalando <b>{buildName}</b> no pátio externo — clique em qualquer lugar · botão direito ou <kbd>Esc</kbd> cancela</>
              : <>Posicionando <b>{buildName}</b> — clique num piso livre · botão direito ou <kbd>Esc</kbd> cancela</>
            : <>Clique seleciona · duplo clique aproxima · arraste move · roda = zoom · <kbd>Q</kbd>/<kbd>E</kbd> giram</>}
        </div>
        {cctv && (
          <div className="cctv-overlay">
            <span className="cctv-rec"><i />REC</span>
            <span className="cctv-cam">CAM 01 · SALA DE SERVIDORES</span>
            <span className="cctv-time">{U.fmtDate(state.time.hour)}</span>
          </div>
        )}
        {cinema && (
          <div className="cinema-overlay" onPointerDown={(e) => { e.stopPropagation(); exitCinema(); }}>
            <div className="cine-bar top" /><div className="cine-bar bottom" />
            {cut && <div key={'c' + cut.key} className="cine-cut" />}
            {cut && (
              <div key={'t' + cut.key} className="cine-title" style={{ animationDuration: cut.dur + 'ms' }}>
                <b>{cut.title}</b>
                <span>{DCT.sim.company.name(state)} · {U.fmtDate(state.time.hour)}</span>
              </div>
            )}
            <div className="cine-hint">Modo cinema · <kbd>Esc</kbd> ou clique para sair</div>
          </div>
        )}
        {ui.heatmap && (
          <div className="iso-heat-legend"><span>18 °C</span><i /><span>42 °C</span></div>
        )}
        {!dragging && <Tooltip state={state} snap={snap} hover={hover} />}
      </div>
    </div>
  );
}
