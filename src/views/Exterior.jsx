/**
 * Vista externa do prédio: o terreno, a rua, o pátio de geradores e o
 * estacionamento. Clicar no prédio entra na sala ou no escritório.
 */
import { useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { drawExterior, fitExterior, pickExterior, lotOf, siteTier } from '../ui/buildingRenderer';
import { ambientArm } from '../ui/ambient';
import { play } from '../ui/sound';
import { ZoomIn, ZoomOut, Maximize, MapPin, Fuel, Fan, Users, DoorOpen, CloudRain, PartyPopper, CalendarDays } from 'lucide-react';

let cam = null;
const NEXT = { 1: 'No nível 2 a empresa sai do prédio comercial e ganha um galpão próprio.', 2: 'No nível 3 vira um data center murado, com guarita e doca de carga.', 3: 'No nível 4 vira um campus hyperscale com sede própria e subestação.' };

export default function Exterior() {
  const { state } = useGame();
  const ui = useUI();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const live = useRef(state);
  const frame = useRef({ hits: [] });
  const drag = useRef(null);
  const [hover, setHover] = useState(null);
  const [, force] = useState(0);
  live.current = state;

  useEffect(() => {
    const el = wrapRef.current;
    const f = fitExterior(state, el.clientWidth, el.clientHeight);
    if (!cam || cam.key !== f.key) cam = f;
    force((n) => n + 1);
  }, [state.level, state.site, (state.room.halls || []).length]);
  useEffect(() => { ambientArm(); }, []);

  useEffect(() => {
    let raf;
    const loop = (t) => {
      const c = canvasRef.current;
      if (c && cam) frame.current = drawExterior(c, live.current, cam, t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const zoomAt = (mx, my, f) => {
    const c = canvasRef.current;
    const z0 = cam.zoom, z1 = U.clamp(z0 * f, 0.25, 5);
    const ax = c.clientWidth / 2 + cam.px, ay = c.clientHeight / 2 + cam.py;
    cam.px += (mx - ax) * (1 - z1 / z0); cam.py += (my - ay) * (1 - z1 / z0); cam.zoom = z1;
  };
  useEffect(() => {
    const c = canvasRef.current;
    const onWheel = (e) => { e.preventDefault(); const r = c.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)); };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);
  const zoomBtn = (f) => { const c = canvasRef.current; zoomAt(c.clientWidth / 2, c.clientHeight / 2, f); };
  const fit = () => { const el = wrapRef.current; cam = fitExterior(state, el.clientWidth, el.clientHeight); };

  const local = (e) => { const r = canvasRef.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onDown = (e) => { if (e.button !== 0) return; drag.current = { x: e.clientX, y: e.clientY, px: cam.px, py: cam.py, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const onMove = (e) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.moved || Math.hypot(dx, dy) > 5) { d.moved = true; cam.px = d.px + dx; cam.py = d.py + dy; if (hover) setHover(null); return; }
    }
    const [X, Y] = local(e);
    const h = pickExterior(frame.current.hits, X, Y);
    if ((h && h.id) !== (hover && hover.id) || (h && hover && (Math.abs(X - hover.x) > 4 || Math.abs(Y - hover.y) > 4))) setHover(h ? { ...h, x: X, y: Y } : null);
  };
  const onUp = () => {
    const d = drag.current; drag.current = null;
    if (!d || d.moved || !hover) return;
    play('click');
    ui.setView(hover.id === 'office' ? 'office' : 'floor');
  };

  const lvl = siteTier(state), lot = lotOf(state);
  const gens = state.floor.filter((f) => DCT.data.equipment[f.model].category === 'generator').length;
  const cool = state.floor.filter((f) => DCT.data.equipment[f.model].category === 'cooling').length;
  const posts = (state.staff && state.staff.posts) || [];
  const duty = posts.filter((p) => DCT.sim.staff.onDuty(state, p)).length;
  const V = state.visits || {};
  const hod = (h) => ((h % 24) + 24) % 24;

  return (
    <div className="floor-view iso office-view">
      <div className="floor-wrap iso-wrap" ref={wrapRef} onMouseLeave={() => setHover(null)}>
        <canvas ref={canvasRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} style={{ cursor: hover ? 'pointer' : 'grab' }} />
        <div className="iso-hud office-hud">
          <div className="iso-hud-title">{DCT.sim.company.name(state)} <span className="muted">· vista externa</span></div>
          <div className="iso-hud-row" title={NEXT[lvl] || 'Tamanho máximo'}><MapPin size={13} /> {lot.name} · {DCT.sim.sites.label(DCT.sim.sites.cityOf(state))}</div>
          <div className="iso-hud-row"><Fuel size={13} /> {gens ? gens + ' gerador(es) no pátio' + (state.power.mode === 'generator' ? ' · rodando' : '') : 'Sem geradores'}</div>
          <div className="iso-hud-row"><Fan size={13} /> {cool} unidade(s) de refrigeração</div>
          <div className="iso-hud-row"><Users size={13} /> {duty} da equipe no turno</div>
          {V.pending && <div className="iso-hud-row c-blue"><DoorOpen size={13} /> Visita de {V.pending.client} às {hod(V.pending.at)}h</div>}
          {(() => { const W = DCT.sim.weather, w = W.current(state), hol = W.holiday(state);
            return <>
              <div className={'iso-hud-row' + (w.kind === 'calor' || w.kind === 'tempestade' ? ' c-amber' : '')} title={W.effectText(state)}><CloudRain size={13} /> {W.KINDS[w.kind].label} · {w.tempC}°C · {W.SEASON_LABEL[W.season(state)]}</div>
              {hol && <div className="iso-hud-row c-blue"><PartyPopper size={13} /> {hol.label}</div>}
              <div className="iso-hud-row muted" title="Previsão do tempo"><CalendarDays size={13} /> {W.forecast(state, 2).map((f) => (f.inDays === 1 ? 'Amanhã ' : 'Depois ') + W.KINDS[f.kind].label.toLowerCase() + ' ' + f.tempC + '°').join(' · ')}</div>
            </>; })()}
          {state.inauguration && state.time.hour < state.inauguration.until && <div className="iso-hud-row c-green"><PartyPopper size={13} /> Inauguração: {state.inauguration.what}</div>}
        </div>
        <div className="iso-cam">
          <button onClick={() => zoomBtn(1.2)} title="Aproximar"><ZoomIn size={16} /></button>
          <button onClick={() => zoomBtn(1 / 1.2)} title="Afastar"><ZoomOut size={16} /></button>
          <button onClick={fit} title="Enquadrar"><Maximize size={16} /></button>
        </div>
        {hover && hover.tip && (
          <div className="floor-tip" style={{ left: hover.x + 16, top: hover.y + 16 }}>
            <b>{hover.tip[0]}</b>
            <div>{hover.tip[1]}</div>
            <div className="muted">{hover.tip[2]}</div>
          </div>
        )}
      </div>
    </div>
  );
}
