/**
 * Globo terrestre interativo (canvas + d3-geo, projeção ortográfica).
 * Arraste para girar (com inércia), roda do mouse para zoom, clique numa
 * cidade para selecionar. Continentes e fronteiras do Natural Earth
 * (world-atlas): 1:110m durante o movimento e 1:50m, carregado sob demanda,
 * com o globo parado. A faixa de noite segue a hora do jogo.
 *
 * points: [{ id, lon, lat, kind: 'hq' | 'planned' | 'br' | 'abroad', label, color }]
 * arc:    { from: [lon, lat], to: [lon, lat], color } (rota entre os sites)
 * focus:  { lon, lat, key } (muda key para voar até o ponto)
 * sun:    { lon, lat } (ponto subsolar)
 */
import { useEffect, useRef } from 'react';
import { geoOrthographic, geoPath, geoGraticule10, geoInterpolate, geoDistance, geoCircle } from 'd3-geo';
import { feature, mesh, merge } from 'topojson-client';
import world110 from 'world-atlas/countries-110m.json';
import { Plus, Minus, House } from 'lucide-react';

const BRAZIL = '076';
function buildGeo(topo) {
  const c = topo.objects.countries;
  return {
    land: merge(topo, c.geometries),
    borders: mesh(topo, c, (a, b) => a !== b),
    brazil: feature(topo, { type: 'GeometryCollection', geometries: c.geometries.filter((g) => g.id === BRAZIL) }),
  };
}
const GEO_LO = buildGeo(world110);
const GRATICULE = geoGraticule10();
const DEG = 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Estrelas fixas do fundo (posições relativas). */
const STARS = Array.from({ length: 140 }, (_, i) => {
  const r = (n) => { const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  return { x: r(1), y: r(2), s: 0.4 + r(3) * 1.1, a: 0.15 + r(4) * 0.55 };
});

export default function Globe({ points, selected, onSelect, arc, focus, home, sun, height = 560 }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const props = useRef({});
  props.current = { points, selected, onSelect, arc, sun };
  const view = useRef({ rot: [home ? -home[0] : 50, home ? -home[1] : 15, 0], zoom: 1, vel: [0, 0], drag: null, anim: null, idleAt: 0, hover: null, hi: null, cache: null, cacheKey: '' });

  // Mapa detalhado sob demanda
  useEffect(() => {
    let alive = true;
    import('world-atlas/countries-50m.json').then((m) => { if (alive) { view.current.hi = buildGeo(m.default || m); view.current.cacheKey = ''; } });
    return () => { alive = false; };
  }, []);

  // Voar até um ponto
  useEffect(() => {
    if (!focus) return;
    const v = view.current;
    const to = [-focus.lon, clamp(-focus.lat, -80, 80)];
    let dl = ((to[0] - v.rot[0] + 540) % 360) - 180;
    v.anim = { from: [v.rot[0], v.rot[1]], d: [dl, to[1] - v.rot[1]], z0: v.zoom, z1: focus.zoom || v.zoom, t0: performance.now(), dur: 1100 };
    v.vel = [0, 0];
  }, [focus && focus.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const cv = canvas.current, el = wrap.current;
    const ctx = cv.getContext('2d');
    const off = document.createElement('canvas');
    const octx = off.getContext('2d');
    const v = view.current;
    const proj = geoOrthographic().clipAngle(90).precision(0.4);
    let W = 0, H = 0, dpr = 1, raf = 0, last = performance.now();

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      W = el.clientWidth; H = el.clientHeight;
      for (const c of [cv, off]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      v.cacheKey = '';
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const radius = () => Math.min(W, H) * 0.42 * v.zoom;
    const setProj = () => proj.translate([W / 2, H / 2]).scale(radius()).rotate(v.rot);
    const center = () => [-v.rot[0], -v.rot[1]];
    const visible = (p) => geoDistance([p.lon, p.lat], center()) < Math.PI / 2 - 0.03;

    /** Camada estática (esfera, terra, fronteiras, noite): refeita só quando a vista muda. */
    function drawBase(moving) {
      const geo = !moving && v.hi ? v.hi : GEO_LO;
      const s = props.current.sun;
      const key = [W, H, v.rot[0].toFixed(2), v.rot[1].toFixed(2), v.zoom.toFixed(3), geo === GEO_LO ? 'lo' : 'hi', s ? s.lon.toFixed(1) + s.lat.toFixed(1) : ''].join('|');
      if (key === v.cacheKey) return;
      v.cacheKey = key;
      const c = octx;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const R = radius(), cx = W / 2, cy = H / 2;
      const path = geoPath(proj, c);
      // halo da atmosfera
      const halo = c.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.22);
      halo.addColorStop(0, 'rgba(56,189,248,.35)');
      halo.addColorStop(0.35, 'rgba(56,189,248,.12)');
      halo.addColorStop(1, 'rgba(56,189,248,0)');
      c.fillStyle = halo;
      c.beginPath(); c.arc(cx, cy, R * 1.22, 0, 2 * Math.PI); c.fill();
      // oceano
      const sea = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
      sea.addColorStop(0, '#13406e');
      sea.addColorStop(0.7, '#0a2547');
      sea.addColorStop(1, '#061630');
      c.fillStyle = sea;
      c.beginPath(); path({ type: 'Sphere' }); c.fill();
      // meridianos e paralelos
      c.strokeStyle = 'rgba(148,197,255,.09)'; c.lineWidth = 0.6;
      c.beginPath(); path(GRATICULE); c.stroke();
      // continentes
      c.fillStyle = '#2b4a43';
      c.beginPath(); path(geo.land); c.fill();
      c.strokeStyle = 'rgba(180,230,210,.22)'; c.lineWidth = 0.7;
      c.beginPath(); path(geo.land); c.stroke();
      // Brasil em destaque
      c.fillStyle = '#356a55';
      c.beginPath(); path(geo.brazil); c.fill();
      // fronteiras
      c.strokeStyle = 'rgba(226,232,240,.18)'; c.lineWidth = 0.5;
      c.beginPath(); path(geo.borders); c.stroke();
      // lado noturno (hora do jogo)
      if (s) {
        const night = geoCircle().center([s.lon + 180, -s.lat]).radius(88).precision(2)();
        c.fillStyle = 'rgba(2,6,23,.42)';
        c.beginPath(); path(night); c.fill();
        const dusk = geoCircle().center([s.lon + 180, -s.lat]).radius(94).precision(2)();
        c.fillStyle = 'rgba(2,6,23,.14)';
        c.beginPath(); path(dusk); c.fill();
      }
      // sombreamento esférico
      const shade = c.createRadialGradient(cx - R * 0.4, cy - R * 0.45, R * 0.05, cx, cy, R * 1.02);
      shade.addColorStop(0, 'rgba(255,255,255,.10)');
      shade.addColorStop(0.55, 'rgba(255,255,255,0)');
      shade.addColorStop(1, 'rgba(0,0,0,.45)');
      c.fillStyle = shade;
      c.beginPath(); path({ type: 'Sphere' }); c.fill();
      c.strokeStyle = 'rgba(125,211,252,.35)'; c.lineWidth = 1;
      c.beginPath(); path({ type: 'Sphere' }); c.stroke();
    }

    function label(text, x, y, color, strong) {
      ctx.font = (strong ? '600 ' : '500 ') + '12px Inter, system-ui, sans-serif';
      const w = ctx.measureText(text).width + 12;
      const lx = clamp(x - w / 2, 4, W - w - 4), ly = y - 28;
      ctx.fillStyle = 'rgba(8,15,30,.82)';
      ctx.strokeStyle = color || 'rgba(148,163,184,.4)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(lx, ly, w, 19, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(text, lx + 6, ly + 13.5);
    }

    function frame(now) {
      const dt = Math.min(64, now - last); last = now;
      // animação de voo, inércia e rotação automática
      if (v.anim) {
        const t = clamp((now - v.anim.t0) / v.anim.dur, 0, 1), e = ease(t);
        v.rot[0] = v.anim.from[0] + v.anim.d[0] * e;
        v.rot[1] = v.anim.from[1] + v.anim.d[1] * e;
        v.zoom = v.anim.z0 + (v.anim.z1 - v.anim.z0) * e;
        if (t >= 1) { v.anim = null; v.idleAt = now; }
      } else if (!v.drag && (Math.abs(v.vel[0]) > 0.01 || Math.abs(v.vel[1]) > 0.01)) {
        v.rot[0] += v.vel[0] * dt / 16; v.rot[1] = clamp(v.rot[1] + v.vel[1] * dt / 16, -85, 85);
        v.vel[0] *= Math.pow(0.93, dt / 16); v.vel[1] *= Math.pow(0.93, dt / 16);
        v.idleAt = now;
      } else if (!v.drag && !props.current.selected && now - v.idleAt > 5000) {
        v.rot[0] += 0.006 * dt;
      }
      setProj();
      const moving = !!v.drag || !!v.anim || Math.abs(v.vel[0]) + Math.abs(v.vel[1]) > 0.05;
      drawBase(moving);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // estrelas
      for (const st of STARS) {
        ctx.fillStyle = 'rgba(226,232,240,' + st.a + ')';
        ctx.fillRect(st.x * W, st.y * H, st.s, st.s);
      }
      ctx.drawImage(off, 0, 0, W, H);

      const P = props.current;
      const path = geoPath(proj, ctx);
      // rota entre os sites
      if (P.arc) {
        const ip = geoInterpolate(P.arc.from, P.arc.to);
        const coords = Array.from({ length: 65 }, (_, i) => ip(i / 64));
        ctx.save();
        ctx.strokeStyle = P.arc.color || '#fbbf24'; ctx.lineWidth = 2.2; ctx.globalAlpha = 0.35;
        ctx.beginPath(); path({ type: 'LineString', coordinates: coords }); ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = 2;
        ctx.setLineDash([3, 9]); ctx.lineDashOffset = -now / 40;
        ctx.beginPath(); path({ type: 'LineString', coordinates: coords }); ctx.stroke();
        ctx.restore();
      }
      // cidades
      const pts = (P.points || []).filter(visible);
      const zoomLabels = v.zoom >= 2.2;
      const order = { br: 0, abroad: 0, planned: 1, hq: 2 };
      pts.sort((a, b) => (order[a.kind] - order[b.kind]) || ((a.id === P.selected) - (b.id === P.selected)));
      const labels = [];
      for (const p of pts) {
        const [x, y] = proj([p.lon, p.lat]);
        const sel = p.id === P.selected, hov = p.id === v.hover;
        if (sel) {
          const k = (now % 1600) / 1600;
          ctx.strokeStyle = 'rgba(251,191,36,' + (1 - k) + ')'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, 6 + k * 16, 0, 2 * Math.PI); ctx.stroke();
        }
        if (p.kind === 'hq') {
          ctx.fillStyle = p.color || '#338ced'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.roundRect(x - 7, y - 7, 14, 14, 4); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.fillRect(x - 3, y - 3, 6, 6);
        } else if (p.kind === 'planned') {
          ctx.fillStyle = '#fbbf24'; ctx.strokeStyle = '#0b1220'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
          ctx.setLineDash([3, 3]); ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, 11, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
        } else {
          const col = p.kind === 'br' ? '#e2e8f0' : '#93c5fd';
          ctx.fillStyle = sel || hov ? '#fbbf24' : col; ctx.strokeStyle = 'rgba(8,15,30,.9)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, sel || hov ? 5.5 : 4, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
        }
        if (p.kind === 'hq' || p.kind === 'planned' || sel || hov || zoomLabels) labels.push({ p, x, y, sel, hov });
      }
      // rótulos (sem sobreposição: os mais importantes primeiro)
      const rank = (l) => (l.sel ? 0 : l.hov ? 1 : l.p.kind === 'hq' ? 2 : l.p.kind === 'planned' ? 3 : 4);
      labels.sort((a, b) => rank(a) - rank(b));
      const placed = [];
      for (const l of labels) {
        if (rank(l) > 1 && placed.some((q) => Math.abs(q.x - l.x) < 80 && Math.abs(q.y - l.y) < 22)) continue;
        placed.push(l);
        label(l.p.label, l.x, l.y, l.p.kind === 'hq' ? l.p.color : l.p.kind === 'planned' || l.sel ? '#fbbf24' : null, l.sel || l.p.kind === 'hq');
      }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    // ---------- interação ----------
    const hit = (mx, my) => {
      setProj();
      let best = null, bd = 14;
      for (const p of props.current.points || []) {
        if (!visible(p)) continue;
        const [x, y] = proj([p.lon, p.lat]);
        const d = Math.hypot(x - mx, y - my);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    };
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const down = (e) => {
      const [x, y] = pos(e);
      v.drag = { x, y, sx: x, sy: y, moved: false, t: performance.now() };
      v.anim = null; v.vel = [0, 0];
      cv.setPointerCapture(e.pointerId);
    };
    const move = (e) => {
      const [x, y] = pos(e);
      if (v.drag) {
        const dx = x - v.drag.x, dy = y - v.drag.y;
        if (Math.hypot(x - v.drag.sx, y - v.drag.sy) > 4) v.drag.moved = true;
        const k = DEG / radius();
        v.rot[0] += dx * k;
        v.rot[1] = clamp(v.rot[1] - dy * k, -85, 85);
        v.vel = [dx * k, -dy * k];
        v.drag.x = x; v.drag.y = y;
        cv.style.cursor = 'grabbing';
        return;
      }
      const p = hit(x, y);
      v.hover = p ? p.id : null;
      cv.style.cursor = p ? 'pointer' : 'grab';
    };
    const up = (e) => {
      if (!v.drag) return;
      const d = v.drag;
      v.drag = null;
      v.idleAt = performance.now();
      cv.style.cursor = 'grab';
      if (!d.moved) {
        v.vel = [0, 0];
        const [x, y] = pos(e);
        const p = hit(x, y);
        if (p && props.current.onSelect) props.current.onSelect(p.id);
      } else if (performance.now() - d.t > 0 && Math.abs(v.vel[0]) + Math.abs(v.vel[1]) < 0.02) v.vel = [0, 0];
    };
    const wheel = (e) => {
      e.preventDefault();
      v.anim = null;
      v.zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0015), 0.85, 6);
      v.idleAt = performance.now();
    };
    const leave = () => { v.hover = null; };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', leave);
    cv.addEventListener('wheel', wheel, { passive: false });
    cv.style.cursor = 'grab';
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up);
      cv.removeEventListener('pointercancel', up);
      cv.removeEventListener('pointerleave', leave);
      cv.removeEventListener('wheel', wheel);
    };
  }, []);

  const zoomBy = (f) => { const v = view.current; v.anim = null; v.zoom = clamp(v.zoom * f, 0.85, 6); v.idleAt = performance.now(); };
  const goHome = () => {
    if (!home) return;
    const v = view.current;
    const to = [-home[0], -home[1]];
    const dl = ((to[0] - v.rot[0] + 540) % 360) - 180;
    v.anim = { from: [v.rot[0], v.rot[1]], d: [dl, to[1] - v.rot[1]], z0: v.zoom, z1: 1.6, t0: performance.now(), dur: 1100 };
  };
  return (
    <div className="globe" ref={wrap} style={{ height }}>
      <canvas ref={canvas} />
      <div className="globe-ctl">
        <button onClick={() => zoomBy(1.35)} title="Aproximar"><Plus size={15} /></button>
        <button onClick={() => zoomBy(1 / 1.35)} title="Afastar"><Minus size={15} /></button>
        {home && <button onClick={goHome} title="Voltar à sede"><House size={15} /></button>}
      </div>
    </div>
  );
}
