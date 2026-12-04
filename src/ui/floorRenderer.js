/**
 * Desenho da planta baixa em Canvas 2D (vista superior).
 * Função pura: recebe o canvas e tudo que precisa desenhar.
 */
import DCT from '../game';
import { EQ, rackTone } from './helpers';
import { canvasIcon } from './icons';

export const PAD = 14;

const TONE = { green: '#22c55e', amber: '#f59e0b', red: '#ef4444', gray: '#64748b', blue: '#3b82f6' };
const CAT_COLOR = { server: '#3b82f6', switch: '#22c55e', router: '#a855f7' };
const FLOOR_STYLE = {
  cooling: { bg: '#0f2a3d', stroke: '#38bdf8', icon: '#7dd3fc' },
  ups: { bg: '#29240f', stroke: '#eab308', icon: '#fde047' },
  panel: { bg: '#1e2430', stroke: '#94a3b8', icon: '#facc15' },
  generator: { bg: '#2b1a10', stroke: '#f97316', icon: '#fdba74' },
};

/** Cor do mapa de calor: azul (frio) -> verde -> amarelo -> vermelho (quente). */
function heatColor(t, alpha) {
  const hue = Math.max(0, Math.min(210, 210 - (t - 18) * (210 / 24)));
  return `hsla(${hue}, 85%, 50%, ${alpha})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawFloor(canvas, state, snap, opts) {
  if (!canvas) return;
  const { tile, hover, selection, buildModel, heatmap } = opts;
  const W = state.room.width, H = state.room.height;
  const cssW = W * tile + PAD * 2, cssH = H * tile + PAD * 2;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // Paredes e piso elevado
  ctx.fillStyle = '#1b2533';
  roundRect(ctx, 2, 2, cssW - 4, cssH - 4, 8);
  ctx.fill();
  ctx.fillStyle = '#0f151e';
  ctx.fillRect(PAD, PAD, W * tile, H * tile);
  ctx.strokeStyle = '#1a2431';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x++) {
    ctx.beginPath(); ctx.moveTo(PAD + x * tile + 0.5, PAD); ctx.lineTo(PAD + x * tile + 0.5, PAD + H * tile); ctx.stroke();
  }
  for (let y = 0; y <= H; y++) {
    ctx.beginPath(); ctx.moveTo(PAD, PAD + y * tile + 0.5); ctx.lineTo(PAD + W * tile, PAD + y * tile + 0.5); ctx.stroke();
  }
  // Porta
  ctx.fillStyle = '#0f151e';
  ctx.fillRect(PAD + Math.floor(W / 2) * tile, PAD + H * tile, tile * 1.5, PAD);

  // Mapa de calor
  if (heatmap) {
    const tctx = snap.thermalCtx;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = DCT.sim.cooling.tileTemp(state, tctx, x, y);
        ctx.fillStyle = heatColor(t, 0.35);
        ctx.fillRect(PAD + x * tile, PAD + y * tile, tile, tile);
      }
    }
  }

  // Equipamentos de piso
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const f of state.floor) {
    const m = EQ[f.model];
    const px = PAD + f.x * tile, py = PAD + f.y * tile;
    const ix = px + 3, iy = py + 3, iw = tile - 6, ih = tile - 6;
    const failed = f.status === 'failed' || f.status === 'repairing';

    if (m.category === 'rack') {
      ctx.fillStyle = '#18212d';
      ctx.strokeStyle = '#3b4c62';
      roundRect(ctx, ix, iy, iw, ih, 3); ctx.fill(); ctx.stroke();
      // Equipamentos instalados: barras proporcionais à posição U
      const units = m.units;
      const innerH = ih - 8;
      for (const d of DCT.sim.infra.devicesInRack(state, f.id)) {
        const dm = EQ[d.model];
        const dy = iy + 4 + innerH - ((d.u - 1 + dm.units) / units) * innerH;
        const dh = Math.max(1.5, (dm.units / units) * innerH - 0.5);
        const bad = d.status === 'failed' || d.status === 'repairing' || d.thermal === 'shutdown';
        ctx.fillStyle = bad ? '#ef4444' : CAT_COLOR[dm.category];
        ctx.fillRect(ix + 4, dy, iw - 14, dh);
      }
      // LED de status
      ctx.fillStyle = TONE[rackTone(state, snap, f.id)];
      ctx.beginPath(); ctx.arc(ix + iw - 5, iy + 5, 2.5, 0, Math.PI * 2); ctx.fill();
    } else {
      // Equipamentos de infraestrutura: caixa + ícone (Lucide)
      const st = FLOOR_STYLE[m.category];
      const active = m.category === 'generator' && state.power.mode === 'generator';
      ctx.fillStyle = st.bg;
      ctx.strokeStyle = failed ? '#ef4444' : active ? '#22c55e' : st.stroke;
      roundRect(ctx, ix, iy, iw, ih, 3); ctx.fill(); ctx.stroke();
      const img = canvasIcon(m.category, failed ? '#ef4444' : st.icon);
      const size = tile * 0.5;
      const cx = px + tile / 2, cy = py + tile / 2 - (tile >= 34 ? 4 : 0);
      if (img) {
        ctx.save();
        ctx.translate(cx, cy);
        // Ventilador gira enquanto o ar de precisão está ligado.
        if (m.category === 'cooling' && !failed && state.power.coolingPowered) ctx.rotate(state.time.hour * 0.7);
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
      if (m.category === 'ups') {
        // Nível da bateria na lateral direita
        const frac = (f.charge || 0) / m.batteryKWh;
        const bh = ih - 10;
        ctx.fillStyle = '#3a3415';
        ctx.fillRect(ix + iw - 6, iy + 5, 3, bh);
        ctx.fillStyle = frac > 0.3 ? '#eab308' : '#ef4444';
        ctx.fillRect(ix + iw - 6, iy + 5 + bh * (1 - frac), 3, bh * frac);
      }
    }

    if (tile >= 34) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = `${Math.max(8, Math.round(tile * 0.2))}px system-ui`;
      ctx.fillText(f.name, px + tile / 2, py + tile - 6);
    }

    if (selection === f.id) {
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(px + 1, py + 1, tile - 2, tile - 2);
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }
  }

  // Cabos entre racks (eletrocalha aérea): fibra tracejada em ciano, cobre em cinza, defeito em vermelho.
  const runs = {};
  for (const c of state.cables || []) {
    const a = DCT.sim.infra.deviceById(state, c.a.dev), b = DCT.sim.infra.deviceById(state, c.b.dev);
    if (!a || !b || a.rackId === b.rackId) continue;
    const key = [a.rackId, b.rackId].sort().join('|') + '|' + (c.status === 'ok' ? c.type : 'bad');
    runs[key] = runs[key] || { ra: a.rackId, rb: b.rackId, type: c.type, bad: c.status !== 'ok', n: 0 };
    runs[key].n++;
  }
  for (const r of Object.values(runs)) {
    const fa = DCT.sim.infra.floorById(state, r.ra), fb = DCT.sim.infra.floorById(state, r.rb);
    if (!fa || !fb) continue;
    const ax = PAD + (fa.x + 0.5) * tile, ay = PAD + fa.y * tile + 5;
    const bx = PAD + (fb.x + 0.5) * tile, by = PAD + fb.y * tile + 5;
    ctx.strokeStyle = r.bad ? '#ef4444' : r.type === 'mmf' ? 'rgba(34,211,238,.8)' : 'rgba(148,163,184,.7)';
    ctx.lineWidth = Math.min(4, 1.2 + r.n * 0.4);
    ctx.setLineDash(r.type === 'mmf' ? [5, 3] : []);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax, ay - 4);
    ctx.lineTo(bx, ay - 4);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
  }

  // Cursor / prévia de construção
  if (hover) {
    const px = PAD + hover.x * tile, py = PAD + hover.y * tile;
    if (buildModel) {
      const v = DCT.sim.infra.canPlaceFloor(state, buildModel, hover.x, hover.y);
      ctx.fillStyle = v.ok ? 'rgba(34,197,94,0.25)' : 'rgba(239,68,68,0.25)';
      ctx.fillRect(px, py, tile, tile);
      ctx.strokeStyle = v.ok ? '#22c55e' : '#ef4444';
      ctx.strokeRect(px + 0.5, py + 0.5, tile - 1, tile - 1);
    } else {
      ctx.strokeStyle = 'rgba(148,163,184,0.6)';
      ctx.strokeRect(px + 0.5, py + 0.5, tile - 1, tile - 1);
    }
  }

  // Sobreposições de estado elétrico
  if (state.power.mode === 'blackout' && state.devices.length) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(PAD, PAD, W * tile, H * tile);
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 28px system-ui';
    ctx.fillText('BLACKOUT', cssW / 2, cssH / 2);
  } else if (state.power.mode === 'ups') {
    ctx.strokeStyle = 'rgba(245,158,11,0.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(PAD - 2, PAD - 2, W * tile + 4, H * tile + 4);
    ctx.lineWidth = 1;
  }
}

/** Converte coordenadas do mouse em tile (ou null fora da sala). */
export function tileFromEvent(e, canvas, state, tile) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - rect.left - PAD) / tile);
  const y = Math.floor((e.clientY - rect.top - PAD) / tile);
  if (x < 0 || y < 0 || x >= state.room.width || y >= state.room.height) return null;
  return { x, y };
}

