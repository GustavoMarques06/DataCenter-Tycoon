/**
 * Escritório da empresa: a equipe trabalhando, o NOC com os telões ao vivo,
 * a recepção com o logo e a sala de reunião. Arrastar move, roda dá zoom.
 */
import { useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { drawOffice, fitOffice, pickPerson, officeReset, officeTier } from '../ui/officeRenderer';
import { ambientArm } from '../ui/ambient';
import { staffPlace } from '../ui/isoRenderer';
import { play } from '../ui/sound';
import { ZoomIn, ZoomOut, Maximize, Users, Server, Coffee, X, Building } from 'lucide-react';

let cam = null;
const PLACE = {
  coffee: 'Na copa, tomando um café', desk: 'Na mesa', round: 'Fazendo ronda na sala de servidores', job: 'Atendendo chamado na sala de servidores', off: 'Fora do turno',
  'visit-wait': 'Esperando na recepção para a visita guiada', 'visit-done': 'Voltando da visita à sala de servidores',
  'walk-dc': 'Indo para a sala de servidores', 'walk-office': 'Voltando para a mesa', 'walk-off': 'Indo embora: fim do turno',
};
const NEXT_TIER = { 1: 'No nível 2 o escritório vira um andar corporativo, com NOC e sala de reunião.', 2: 'No nível 3 ganha o andar inteiro e NOC 24×7 com três telões.', 3: 'No nível 4 vira a sede própria.' };

export default function Office() {
  const { state, snap } = useGame();
  const ui = useUI();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const live = useRef({});
  const frame = useRef({ hits: [] });
  const drag = useRef(null);
  const [hover, setHover] = useState(null);
  const [badge, setBadge] = useState(null);
  const [, force] = useState(0);
  live.current = { state, snap };

  useEffect(() => {
    const el = wrapRef.current;
    const f = fitOffice(state, el.clientWidth, el.clientHeight);
    if (!cam || cam.key !== f.key) cam = f;
    force((n) => n + 1);
  }, [state.staff.posts.length, state.level]);
  useEffect(() => { officeReset(); ambientArm(); }, []);

  useEffect(() => {
    let raf;
    const loop = (t) => {
      const c = canvasRef.current;
      if (c && cam) frame.current = drawOffice(c, live.current.state, live.current.snap, cam, {}, t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const zoomAt = (mx, my, f) => {
    const c = canvasRef.current;
    const z0 = cam.zoom, z1 = U.clamp(z0 * f, 0.3, 6);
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
  const fit = () => { const el = wrapRef.current; cam = fitOffice(state, el.clientWidth, el.clientHeight); };

  const local = (e) => { const r = canvasRef.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onDown = (e) => { if (e.button !== 0) return; drag.current = { x: e.clientX, y: e.clientY, px: cam.px, py: cam.py, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const onMove = (e) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.moved || Math.hypot(dx, dy) > 5) { d.moved = true; cam.px = d.px + dx; cam.py = d.py + dy; if (hover) setHover(null); return; }
    }
    const [X, Y] = local(e);
    const h = pickPerson(frame.current.hits, X, Y);
    const hk = (o) => (o ? (o.door ? 'door' : o.post.id) : null);
    const key = hk(h);
    if (key !== hk(hover) || (h && hover && (Math.abs(X - hover.x) > 4 || Math.abs(Y - hover.y) > 4))) setHover(h ? { ...h, x: X, y: Y } : null);
  };
  const onUp = () => {
    const d = drag.current; drag.current = null;
    if (d && !d.moved) {
      if (hover) play('click');
      if (hover && hover.door) { ui.setView('floor'); return; }
      if (hover && hover.post.visitor) { ui.setView('contracts'); return; }
      setBadge(hover ? hover.post.id : null);
    }
  };

  const posts = state.staff.posts;
  const where = posts.map((p) => staffPlace(state, p));
  const atDesk = where.filter((w) => w === 'desk').length;
  const inDc = where.filter((w) => w === 'round' || w === 'job').length;
  const roles = DCT.data.staff.roles;
  const lvl = Math.max(1, Math.min(4, state.level || 1)), tier = officeTier(state);

  return (
    <div className="floor-view iso office-view">
      <div className="floor-wrap iso-wrap" ref={wrapRef} onMouseLeave={() => setHover(null)}>
        <canvas ref={canvasRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} style={{ cursor: hover ? 'pointer' : 'grab' }} />
        <div className="iso-hud office-hud">
          <div className="iso-hud-title">Escritório <span className="muted">· {DCT.sim.company.name(state)}</span></div>
          <div className="iso-hud-row" title={NEXT_TIER[lvl] || 'Tamanho máximo do escritório'}><Building size={13} /> {tier.name}</div>
          <div className="iso-hud-row"><Users size={13} /> {posts.length} posto(s) na equipe</div>
          <div className="iso-hud-row"><Coffee size={13} /> {atDesk} no escritório</div>
          <div className="iso-hud-row"><Server size={13} /> {inDc} na sala de servidores</div>
          {!posts.length && <button className="btn small primary office-hire" onClick={() => ui.setView('company')}>Contratar a primeira pessoa</button>}
        </div>
        <div className="iso-cam">
          <button onClick={() => zoomBtn(1.2)} title="Aproximar"><ZoomIn size={16} /></button>
          <button onClick={() => zoomBtn(1 / 1.2)} title="Afastar"><ZoomOut size={16} /></button>
          <button onClick={fit} title="Enquadrar"><Maximize size={16} /></button>
        </div>
        {hover && hover.door && (
          <div className="floor-tip" style={{ left: hover.x + 16, top: hover.y + 16 }}>
            <b>Porta da sala de servidores</b>
            <div>Acesso restrito, com leitor de crachá</div>
            <div className="muted">Clique para entrar na sala</div>
          </div>
        )}
        {hover && !hover.door && (
          <div className="floor-tip" style={{ left: hover.x + 16, top: hover.y + 16 }}>
            <b>{hover.post.visitor ? hover.post.name : hover.post.names && hover.post.names[0]}</b>
            <div>{hover.post.visitor ? 'Visitante' : roles[hover.post.role] ? roles[hover.post.role].label : hover.post.role}</div>
            <div className="muted">{PLACE[hover.place] || ''}</div>
            <div className="muted">{hover.post.visitor ? 'Clique para ver a proposta' : 'Clique para ver o crachá'}</div>
          </div>
        )}
        {badge && <Badge state={state} postId={badge} onClose={() => setBadge(null)} onTeam={() => ui.setView('company')} />}
      </div>
    </div>
  );
}

/** Crachá do funcionário. */
function Badge({ state, postId, onClose, onTeam }) {
  const post = state.staff.posts.find((p) => p.id === postId);
  if (!post) return null;
  const SD = DCT.data.staff, S = DCT.sim.staff;
  const role = SD.roles[post.role], sen = SD.seniority[post.seniority], cov = SD.coverage[post.coverage];
  const place = staffPlace(state, post);
  const inc = S.job(state, post);
  const name = (post.names && post.names[0]) || 'Funcionário';
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('');
  return (
    <div className="badge-card" onPointerDown={(e) => e.stopPropagation()}>
      <div className="badge-strap" />
      <button className="badge-close" onClick={onClose} title="Fechar"><X size={15} /></button>
      <div className={'badge-photo role-' + post.role}>{initials}</div>
      <b className="badge-name">{name}</b>
      <span className="badge-role">{role ? role.label : post.role}</span>
      <dl className="badge-info">
        <dt>Senioridade</dt><dd>{sen ? sen.label || post.seniority : post.seniority}</dd>
        <dt>Escala</dt><dd>{cov ? cov.label || post.coverage : post.coverage}</dd>
        <dt>Agora</dt><dd>{inc ? 'Atendendo: ' + DCT.sim.incidents.title(state, inc) : PLACE[place]}</dd>
        <dt>Chamados</dt><dd>{post.jobs || 0} resolvido(s)</dd>
        <dt>Na empresa desde</dt><dd>{U.fmtDate(post.hiredAt)}</dd>
        <dt>Custo do posto</dt><dd>{U.fmtMoney(S.monthlyCost(post.role, post.seniority, post.coverage))}/mês</dd>
      </dl>
      {post.names && post.names.length > 1 && <p className="badge-shift">Revezam no posto: {post.names.slice(1).join(', ')}</p>}
      <button className="btn small" onClick={onTeam}>Ver a equipe</button>
    </div>
  );
}
