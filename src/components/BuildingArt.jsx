/**
 * Ilustrações isométricas (originais) dos quatro níveis da instalação:
 * sala em prédio comercial, data center enterprise, colocation e campus hyperscale.
 * A cena é montada em coordenadas de mundo (x, y, z) e projetada; o viewBox
 * sai dos limites do que foi desenhado.
 */
const C30 = Math.cos(Math.PI / 6);

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('');
}

function scene() {
  const els = [];
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const P = (x, y, z = 0) => {
    const sx = (x - y) * C30, sy = (x + y) * 0.5 - z;
    b.x0 = Math.min(b.x0, sx); b.x1 = Math.max(b.x1, sx); b.y0 = Math.min(b.y0, sy); b.y1 = Math.max(b.y1, sy);
    return [sx, sy];
  };
  const pts = (a) => a.map((p) => p[0].toFixed(3) + ',' + p[1].toFixed(3)).join(' ');
  const add = (el) => els.push(el);
  const k = () => els.length;

  const S = {
    poly(points3, fill, cls) { add(<polygon key={k()} className={cls} points={pts(points3.map((p) => P(...p)))} fill={fill} />); },
    /** Caixa com topo e as duas faces visíveis (y+d à esquerda, x+w à direita). */
    box(x, y, z, w, d, h, color, cls) {
      S.poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, -0.18), cls);
      S.poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], shade(color, -0.38), cls);
      S.poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], shade(color, 0.12), cls);
    },
    /** Retângulo na face frontal-esquerda (plano y = yf), u ao longo de x e v em z. */
    onY(yf, u0, u1, v0, v1, fill, cls) { S.poly([[u0, yf, v0], [u1, yf, v0], [u1, yf, v1], [u0, yf, v1]], fill, cls); },
    /** Retângulo na face frontal-direita (plano x = xf), u ao longo de y. */
    onX(xf, u0, u1, v0, v1, fill, cls) { S.poly([[xf, u0, v0], [xf, u1, v0], [xf, u1, v1], [xf, u0, v1]], fill, cls); },
    /** Grade de janelas numa face; lit(i, j) devolve a cor ou nada (apagada). */
    windows(face, at, x, w, z, h, cols, rows, lit, pad = 0.18) {
      const cw = w / cols, rh = h / rows;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const c = lit(i, j) || '#1b2535';
          const u0 = x + i * cw + cw * pad, u1 = x + (i + 1) * cw - cw * pad;
          const v0 = z + j * rh + rh * pad * 1.3, v1 = z + (j + 1) * rh - rh * pad;
          const cls = c === 'glow' ? 'ba-glow' : undefined;
          (face === 'y' ? S.onY : S.onX)(at, u0, u1, v0, v1, c === 'glow' ? '#7dd3fc' : c, cls);
        }
      }
    },
    /** Elipse horizontal (círculo no plano z). */
    disc(cx, cy, z, r, fill, cls) {
      const [sx, sy] = P(cx, cy, z);
      P(cx + r, cy + r, z); P(cx - r, cy - r, z);
      add(<ellipse key={k()} className={cls} cx={sx} cy={sy} rx={r * Math.SQRT2 * C30} ry={r * Math.SQRT1_2} fill={fill} />);
    },
    cyl(cx, cy, z, r, h, color) {
      const [sx, sy0] = P(cx, cy, z), [, sy1] = P(cx, cy, z + h);
      P(cx + r, cy + r, z); P(cx - r, cy - r, z + h);
      const rx = r * Math.SQRT2 * C30, ry = r * Math.SQRT1_2;
      add(<path key={k()} d={`M${sx - rx},${sy1} L${sx - rx},${sy0} A${rx},${ry} 0 0 0 ${sx + rx},${sy0} L${sx + rx},${sy1} Z`} fill={shade(color, -0.25)} />);
      add(<ellipse key={k()} cx={sx} cy={sy1} rx={rx} ry={ry} fill={shade(color, 0.12)} />);
    },
    line(a, c, stroke, w = 0.05, cls) {
      const p = P(...a), q = P(...c);
      add(<line key={k()} className={cls} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={stroke} strokeWidth={w} strokeLinecap="round" />);
    },
    tree(x, y, s = 1) {
      S.line([x, y, 0], [x, y, 0.5 * s], '#6b4f3a', 0.09);
      const [sx, sy] = P(x, y, 0.85 * s); P(x, y, 1.3 * s);
      add(<circle key={k()} cx={sx} cy={sy} r={0.42 * s} fill="#2f7d4f" />);
      add(<circle key={k()} cx={sx - 0.12 * s} cy={sy - 0.12 * s} r={0.2 * s} fill="#3f9a63" />);
    },
    led(x, y, z, color, cls = 'ba-blink') { const [sx, sy] = P(x, y, z); add(<circle key={k()} className={cls} cx={sx} cy={sy} r={0.07} fill={color} />); },
    text(x, y, z, t, size = 0.45) { const [sx, sy] = P(x, y, z); add(<text key={k()} x={sx} y={sy} fontSize={size} textAnchor="middle" className="ba-txt">{t}</text>); },
    ground(w, d, color = '#1d2a22') { S.poly([[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0]], color); },
    /** Unidade condensadora / chiller com ventilador no topo. */
    fanUnit(x, y, z, w, d, h, color = '#9aa7b8') {
      S.box(x, y, z, w, d, h, color);
      S.disc(x + w / 2, y + d / 2, z + h, Math.min(w, d) * 0.34, '#2a3544');
      S.disc(x + w / 2, y + d / 2, z + h, Math.min(w, d) * 0.12, '#5b6878', 'ba-spin');
    },
    render(className, title) {
      const pad = 0.4;
      const vb = [b.x0 - pad, b.y0 - pad, b.x1 - b.x0 + 2 * pad, b.y1 - b.y0 + 2 * pad].map((v) => v.toFixed(2)).join(' ');
      return (
        <svg className={className} viewBox={vb} role="img" aria-label={title} preserveAspectRatio="xMidYMax meet">
          <title>{title}</title>
          {els}
        </svg>
      );
    },
  };
  return S;
}

/** Nível 1: sala de servidores num prédio comercial (uma janela azul no 3º andar). */
function serverRoom() {
  const S = scene();
  S.ground(11, 11);
  S.poly([[0, 8.6, 0], [11, 8.6, 0], [11, 11, 0], [0, 11, 0]], '#283241');
  for (let x = 0.6; x < 11; x += 1.6) S.poly([[x, 9.75, 0], [x + 0.8, 9.75, 0], [x + 0.8, 9.85, 0], [x, 9.85, 0]], '#94a3b8');
  S.tree(1.5, 2); S.tree(9.2, 1.4, 0.9);
  S.box(3, 3, 0, 4.2, 4.2, 8.4, '#8592a6');
  const warm = (i, j) => ((i * 7 + j * 3) % 5 === 0 ? '#facc15' : (i + j * 2) % 7 === 1 ? '#fde68a' : null);
  S.windows('y', 7.2, 3, 4.2, 0.9, 7.3, 4, 7, (i, j) => (j === 2 && i === 2 ? 'glow' : warm(i, j)));
  S.windows('x', 7.2, 3, 4.2, 0.9, 7.3, 4, 7, (i, j) => (j === 2 && i === 0 ? 'glow' : warm(i + 1, j)));
  S.onY(7.2, 4.6, 5.6, 0, 0.75, '#0f172a');
  S.box(3.6, 3.6, 8.4, 1.4, 1.4, 0.7, '#a3aec0');
  S.line([6.4, 4, 8.4], [6.4, 4, 9.8], '#cbd5e1', 0.05);
  S.led(6.4, 4, 9.8, '#ef4444');
  S.fanUnit(7.6, 5.2, 1.6, 0.9, 0.7, 0.6);
  S.line([7.6, 5.55, 1.6], [7.2, 5.55, 1.6], '#64748b', 0.06);
  S.tree(1.8, 7.6, 1.1); S.tree(8.8, 7.8);
  return S;
}

/** Nível 2: prédio dedicado de um andar com subestação, gerador e condensadoras no teto. */
function enterprise() {
  const S = scene();
  S.ground(13, 12);
  S.poly([[0, 9.8, 0], [13, 9.8, 0], [13, 12, 0], [0, 12, 0]], '#283241');
  S.tree(1, 1.5); S.tree(6.5, 1, 0.9);
  S.box(9.4, 2.2, 0, 2.4, 2.2, 0.15, '#4b5563');
  S.box(9.8, 2.6, 0.15, 1.5, 1.3, 1.2, '#6b7a8f');
  for (let i = 0; i < 3; i++) S.line([10 + i * 0.5, 2.9, 1.35], [10 + i * 0.5, 2.9, 2.1], '#cbd5e1', 0.06);
  S.box(1.5, 2.5, 0, 7.4, 5.4, 3, '#a4afbf');
  S.onY(7.9, 1.5, 8.9, 2.25, 2.45, '#3b82f6');
  S.windows('y', 7.9, 2.2, 6, 0.6, 1.2, 8, 1, (i) => (i % 3 === 1 ? 'glow' : '#9bdcff'), 0.12);
  S.windows('x', 8.9, 3, 4, 0.6, 1.2, 4, 1, (i) => (i === 2 ? 'glow' : '#9bdcff'), 0.12);
  S.onY(7.9, 3.4, 4.4, 0, 0.75, '#0f172a');
  for (let i = 0; i < 3; i++) S.fanUnit(2.3 + i * 2.1, 3.3, 3, 1.4, 1.4, 0.55);
  S.box(9.6, 5.8, 0, 2.6, 1.2, 1.25, '#7c8a3a');
  S.onX(12.2, 6, 6.9, 0.25, 0.95, '#3f4a1f');
  S.line([12, 6.2, 1.25], [12, 6.2, 1.9], '#475569', 0.12);
  S.led(12.2, 6.2, 1.05, '#22c55e');
  S.tree(1, 9, 1.1); S.tree(12.3, 8.9);
  return S;
}

/** Nível 3: colocation Tier III, alimentação A/B, dois geradores, tanque de diesel e guarita. */
function colocation() {
  const S = scene();
  S.ground(15, 14);
  const fz = 0.45, fc = '#94a3b8';
  for (const [a, c] of [[[0.3, 0.3], [14.7, 0.3]], [[14.7, 0.3], [14.7, 13.7]], [[0.3, 0.3], [0.3, 13.7]]]) S.line([...a, fz], [...c, fz], fc, 0.035);
  S.tree(1.2, 1.3); S.tree(5, 1, 0.8);
  S.box(11.6, 1.4, 0, 2.2, 1.2, 1.25, '#3f7d55');
  S.box(11.6, 3, 0, 2.2, 1.2, 1.25, '#3f7d55');
  S.led(13.8, 2, 1, '#22c55e'); S.led(13.8, 3.6, 1, '#22c55e');
  S.cyl(12.7, 5.6, 0, 0.75, 1.3, '#cbd5e1');
  S.box(1.6, 2, 0, 9.2, 6.6, 4.6, '#6f7d92');
  for (let r = 0; r < 3; r++) S.onY(8.6, 1.6, 10.8, 0.7 + r * 1.35, 1.6 + r * 1.35, '#0f2741');
  S.windows('y', 8.6, 1.9, 8.6, 0.7, 4.05, 10, 3, (i, j) => ((i + j) % 4 === 0 ? 'glow' : '#2563eb'), 0.08);
  S.windows('x', 10.8, 2.3, 6, 0.7, 4.05, 7, 3, (i, j) => ((i * 2 + j) % 5 === 0 ? 'glow' : '#2563eb'), 0.08);
  S.onY(8.6, 5, 6.4, 0, 0.6, '#0b1220');
  for (let i = 0; i < 4; i++) S.fanUnit(2.2 + i * 2.15, 2.6, 4.6, 1.5, 1.5, 0.6, '#b4bfcd');
  S.box(2.2, 10, 0, 1.7, 1.4, 1.3, '#64748b');
  S.box(6.4, 10, 0, 1.7, 1.4, 1.3, '#64748b');
  S.text(3.05, 11.4, 1.6, 'A', 0.6); S.text(7.25, 11.4, 1.6, 'B', 0.6);
  S.line([3, 10.7, 1.3], [3, 8.6, 0.9], '#f59e0b', 0.05, 'ba-flow');
  S.line([7.2, 10.7, 1.3], [7.2, 8.6, 0.9], '#38bdf8', 0.05, 'ba-flow');
  S.box(11.4, 10.6, 0, 1.4, 1.4, 1.2, '#94a3b8');
  S.onY(12, 11.6, 12.6, 0.55, 1, '#7dd3fc');
  S.line([11.2, 12.5, 0.9], [9.2, 12.5, 0.9], '#ef4444', 0.08);
  S.tree(14, 9, 1.1); S.tree(1, 13);
  return S;
}

/** Nível 4: campus com três halls, torres de resfriamento e subestação de alta tensão. */
function hyperscale() {
  const S = scene();
  S.ground(20, 18);
  S.tree(1, 1); S.tree(9, 0.8, 0.8);
  for (let i = 0; i < 3; i++) S.cyl(17.2, 1.6 + i * 2.4, 0, 0.95, 2.2, '#9aa7b8');
  for (let i = 0; i < 3; i++) S.disc(17.2, 1.6 + i * 2.4, 2.2, 0.55, '#2a3544');
  for (let h = 0; h < 3; h++) {
    const y = 1.4 + h * 4.4;
    S.box(1.4, y, 0, 13.4, 3.4, 3.2, h === 1 ? '#7a889c' : '#828fa3');
    S.onY(y + 3.4, 1.4, 14.8, 2.4, 2.6, '#22d3ee');
    S.windows('y', y + 3.4, 2, 12.2, 0.4, 1.6, 12, 1, (i) => ((i + h) % 4 === 0 ? 'glow' : '#1e3a5f'), 0.1);
    S.windows('x', 14.8, y + 0.3, 2.8, 0.4, 1.6, 2, 1, () => '#1e3a5f', 0.12);
    for (let i = 0; i < 6; i++) S.fanUnit(2 + i * 2.1, y + 0.8, 3.2, 1.5, 1.6, 0.45, '#aab5c4');
  }
  S.box(16, 9.4, 0, 3, 3.4, 0.15, '#4b5563');
  for (let i = 0; i < 3; i++) S.box(16.4 + i * 0.9, 10, 0.15, 0.6, 2.2, 1.4, '#6b7a8f');
  S.line([17.5, 15.5, 0], [17.5, 15.5, 4.2], '#94a3b8', 0.12);
  S.line([16.7, 15.5, 4], [18.3, 15.5, 4], '#94a3b8', 0.08);
  S.line([16.7, 15.5, 4], [16.7, 12.6, 1.6], '#cbd5e1', 0.03);
  S.line([18.3, 15.5, 4], [18.3, 12.6, 1.6], '#cbd5e1', 0.03);
  S.led(17.5, 15.5, 4.2, '#ef4444');
  S.tree(1, 15.4); S.tree(5, 15.6, 0.9); S.tree(10, 15.4, 1.1); S.tree(14, 16.2);
  return S;
}

const SCENES = { 1: serverRoom, 2: enterprise, 3: colocation, 4: hyperscale };

export default function BuildingArt({ level, className = '', title }) {
  const S = (SCENES[level] || serverRoom)();
  return S.render('building-art ' + className, title || 'Nível ' + level);
}
