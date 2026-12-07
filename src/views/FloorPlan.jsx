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
import { drawIso, fitCamera, pickObject, pickTile, rackH, BASE_TH } from '../ui/isoRenderer';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import { MousePointer2, Flame, RotateCcw, RotateCw, ZoomIn, ZoomOut, Maximize, ShoppingCart, Thermometer, Zap, Snowflake, Server, Droplets } from 'lucide-react';

// Câmera sobrevive à troca de tela
let camStore = null;
let camAnim = null; // alvo de transição suave { zoom, px, py }
const reducedMotion = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Tooltip({ state, snap, hover }) {
  if (!hover || (!hover.id && !hover.tile)) return null;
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

function Hud({ state, snap }) {
  const lvl = DCT.sim.sites.tierLevel(state); // porte do prédio do site ativo
  const racks = DCT.sim.infra.racks(state).length;
  const powerPct = snap.supplyKW ? snap.totalKW / snap.supplyKW : 0;
  const coolPct = snap.coolingCapKW ? snap.heatKW / snap.coolingCapKW : (snap.heatKW > 0 ? 1 : 0);
  const mode = POWER_MODE[state.power.mode] || {};
  const tone = (p) => (p > 0.9 ? 'red' : p > 0.75 ? 'amber' : 'green');
  return (
    <div className="iso-hud">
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
      <div className="iso-hud-row"><Thermometer size={13} /> Sala {U.fmtNum(snap.roomTemp, 1)} °C · PUE {U.fmtNum(snap.pue, 2)}</div>
      {state.power.mode !== 'utility' && <div className={'iso-hud-mode ' + (state.power.mode === 'blackout' ? 'red' : 'amber')}>{mode.label || state.power.mode}</div>}
    </div>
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
    const sp = view.P(f.x + 0.5, f.y + 0.5, BASE_TH * z0 * hz);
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
      if (k === 'q') rotate(-1);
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
      if (!p.tile) return;
      const r = act(DCT.sim.infra.placeFloor(state, ui.buildModel, p.tile.x, p.tile.y), { sound: 'place' });
      if (r.ok) {
        if (!DCT.sim.infra.inventoryCount(state, ui.buildModel)) ui.setBuildModel(null);
        if (EQ[DCT.sim.infra.floorById(state, r.id).model].category === 'rack') ui.select(r.id);
      }
      return;
    }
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

      <div className={'floor-wrap iso-wrap' + (ui.buildModel ? ' building' : '') + (dragging ? ' panning' : '')} ref={wrapRef} onMouseLeave={() => setHover(null)}>
        <canvas ref={canvasRef}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          onDoubleClick={(e) => { if (ui.buildModel) return; const [X, Y] = local(e); const p = probe(X, Y); const id = p.id || (p.tile && (DCT.sim.infra.floorAt(state, p.tile.x, p.tile.y) || {}).id); if (id) focus(id); }}
          onContextMenu={(e) => { e.preventDefault(); ui.setBuildModel(null); }} />
        <Hud state={state} snap={snap} />
        <div className="iso-cam">
          <button onClick={() => rotate(-1)} title="Girar (Q)"><RotateCcw size={16} /></button>
          <button onClick={() => rotate(1)} title="Girar (E)"><RotateCw size={16} /></button>
          <button onClick={() => zoomBtn(1.2)} title="Aproximar (+)"><ZoomIn size={16} /></button>
          <button onClick={() => zoomBtn(1 / 1.2)} title="Afastar (−)"><ZoomOut size={16} /></button>
          <button onClick={fit} title="Enquadrar (F)"><Maximize size={16} /></button>
        </div>
        <div className={'iso-hint' + (buildName ? ' build' : '')}>
          {buildName
            ? <>Posicionando <b>{buildName}</b> — clique num piso livre · botão direito ou <kbd>Esc</kbd> cancela</>
            : <>Clique seleciona · duplo clique aproxima · arraste move · roda = zoom · <kbd>Q</kbd>/<kbd>E</kbd> giram</>}
        </div>
        {ui.heatmap && (
          <div className="iso-heat-legend"><span>18 °C</span><i /><span>42 °C</span></div>
        )}
        {!dragging && <Tooltip state={state} snap={snap} hover={hover} />}
      </div>
    </div>
  );
}
