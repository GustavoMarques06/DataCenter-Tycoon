/**
 * Identidade visual de cada cidade na vista externa: bioma (árvores do lote),
 * serras ao fundo, densidade de prédios e o marco da cidade no horizonte.
 * Tudo desenhado à mão em canvas (silhuetas).
 */
import DCT from '../game';

/** Cenário por cidade (o que não está aqui sai do clima). */
const SCENES = {
  sao_paulo: { landmark: 'estaiada', dense: 3 },
  barueri: { landmark: 'warehouses', dense: 1 },
  campinas: { landmark: 'needle', dense: 1 },
  rio: { landmark: 'cristo', mountains: 2, biome: 'tropical', dense: 2 },
  fortaleza: { landmark: 'lighthouse', biome: 'tropical', dense: 2 },
  porto_alegre: { landmark: 'chimney', dense: 2 },
  curitiba: { landmark: 'needle', biome: 'cold', dense: 2 },
  belo_horizonte: { mountains: 1, landmark: 'towers', dense: 2 },
  brasilia: { landmark: 'congresso', biome: 'savanna', dense: 1 },
  recife: { landmark: 'lighthouse', biome: 'tropical', dense: 2 },
  salvador: { landmark: 'lacerda', biome: 'tropical', dense: 2 },
  florianopolis: { landmark: 'bridge', mountains: 1, dense: 1 },
  buenos_aires: { landmark: 'obelisco', dense: 3 },
  santiago: { mountains: 2, snowcap: true, landmark: 'towers', dense: 2 },
  bogota: { mountains: 2, landmark: 'towers', dense: 2 },
  queretaro: { landmark: 'aqueduct', biome: 'arid', dense: 1 },
  miami: { landmark: 'towers', biome: 'tropical', dense: 2 },
  ashburn: { landmark: 'warehouses', dense: 1 },
  nova_york: { landmark: 'empire', dense: 3 },
  chicago: { landmark: 'willis', dense: 3 },
  dallas: { landmark: 'reunion', biome: 'arid', dense: 2 },
  santa_clara: { landmark: 'warehouses', mountains: 1, dense: 1 },
  toronto: { landmark: 'cn', biome: 'cold', dense: 2 },
  lisboa: { landmark: 'bridge', dense: 2 },
  madri: { landmark: 'towers', biome: 'arid', dense: 2 },
  marselha: { landmark: 'garde', mountains: 1, dense: 1 },
  paris: { landmark: 'eiffel', dense: 2 },
  londres: { landmark: 'bigben', dense: 2 },
  amsterda: { landmark: 'canal', dense: 1 },
  frankfurt: { landmark: 'towers', dense: 3 },
  dublin: { landmark: 'spire', dense: 1 },
  estocolmo: { landmark: 'cityhall', biome: 'cold', dense: 1 },
  mumbai: { landmark: 'gateway', biome: 'tropical', dense: 3 },
  singapura: { landmark: 'marina', biome: 'tropical', dense: 3 },
  hong_kong: { mountains: 2, landmark: 'towers', dense: 3 },
  seul: { mountains: 1, landmark: 'namsan', dense: 3 },
  toquio: { landmark: 'tokyotower', dense: 3 },
  sydney: { landmark: 'opera', dense: 2 },
  luanda: { landmark: 'lighthouse', biome: 'tropical', dense: 1 },
  joanesburgo: { landmark: 'needle', biome: 'savanna', dense: 2 },
  dubai: { landmark: 'burj', biome: 'arid', dense: 2 },
};

export function sceneOf(cityId) {
  const c = DCT.data.cities[cityId] || {};
  const s = SCENES[cityId] || {};
  const biome = s.biome || (c.tempC >= 24 ? 'tropical' : c.tempC <= 9 ? 'cold' : 'temperate');
  return { biome, mountains: s.mountains || 0, snowcap: !!s.snowcap, landmark: s.landmark || null, dense: s.dense || 2 };
}

/** Serras ao fundo (antes dos prédios). */
export function drawMountains(x, W, base, level, col, snow, seed) {
  const hMax = level === 2 ? 150 : 80;
  for (let layer = 0; layer < 2; layer++) {
    x.fillStyle = layer ? col[1] : col[0];
    x.beginPath(); x.moveTo(-10, base);
    let px = -10, k = 0;
    const peaks = [];
    while (px < W + 40) {
      const r = ((seed * 9301 + k * 49297 + layer * 233) % 233280) / 233280;
      const w = 60 + r * 140, h = (layer ? 0.55 : 1) * hMax * (0.45 + r * 0.55);
      x.lineTo(px + w / 2, base - h); peaks.push([px + w / 2, base - h, w]);
      px += w; x.lineTo(px, base - h * 0.25); k++;
    }
    x.lineTo(W + 40, base); x.closePath(); x.fill();
    if (snow && !layer) {
      x.fillStyle = 'rgba(235,240,250,.55)';
      for (const [cx, cy, w] of peaks) { if (base - cy < hMax * 0.7) continue; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx - w * 0.12, cy + 18); x.lineTo(cx + w * 0.12, cy + 18); x.closePath(); x.fill(); }
    }
  }
}

/** Silhueta do marco da cidade com a base em (cx, base); s = escala (px por "metro" do desenho). */
export function drawLandmark(x, kind, cx, base, s, col, lit) {
  x.fillStyle = col; x.strokeStyle = col;
  const R = (x0, y0, w, h) => x.fillRect(cx + x0 * s, base - (y0 + h) * s, w * s, h * s);
  const P = (pts) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(cx + a * s, base - b * s) : x.moveTo(cx + a * s, base - b * s))); x.closePath(); x.fill(); };
  const light = (a, b) => { if (lit) { x.fillStyle = 'rgba(255,80,80,.9)'; x.fillRect(cx + a * s - 1, base - b * s - 1, 2.5, 2.5); x.fillStyle = col; } };
  switch (kind) {
    case 'eiffel': P([[-14, 0], [-5, 40], [-2, 70], [-0.6, 96], [0.6, 96], [2, 70], [5, 40], [14, 0], [8, 0], [0, 14], [-8, 0]]); R(-7, 22, 14, 2); R(-4, 44, 8, 1.6); R(-0.3, 96, 0.6, 6); light(0, 102); break;
    case 'tokyotower': P([[-12, 0], [-4, 36], [-1.5, 66], [-0.5, 92], [0.5, 92], [1.5, 66], [4, 36], [12, 0], [6, 0], [0, 12], [-6, 0]]); R(-6, 34, 12, 4); R(-3, 62, 6, 3); light(0, 92); break;
    case 'bigben': R(-5, 0, 10, 60); P([[-5.5, 60], [0, 78], [5.5, 60]]); if (lit) { x.fillStyle = 'rgba(255,220,150,.85)'; x.beginPath(); x.arc(cx, base - 52 * s, 3 * s, 0, 7); x.fill(); x.fillStyle = col; } R(10, 0, 40, 18); P([[10, 18], [30, 26], [50, 18]]); break;
    case 'burj': P([[-12, 0], [-9, 30], [-6, 60], [-4, 90], [-2, 120], [-0.6, 150], [0.6, 150], [2, 120], [4, 90], [6, 60], [9, 30], [12, 0]]); R(-0.3, 150, 0.6, 14); light(0, 164); break;
    case 'cn': R(-1.2, 0, 2.4, 120); P([[-5, 0], [-1.2, 60], [1.2, 60], [5, 0]]); x.beginPath(); x.ellipse(cx, base - 82 * s, 7 * s, 4 * s, 0, 0, 7); x.fill(); R(-2.5, 92, 5, 3); light(0, 120); break;
    case 'empire': R(-10, 0, 20, 40); R(-7, 40, 14, 24); R(-5, 64, 10, 14); R(-3, 78, 6, 8); R(-1.2, 86, 2.4, 10); R(-0.3, 96, 0.6, 10); light(0, 106); R(-30, 0, 14, 34); R(16, 0, 16, 46); break;
    case 'willis': R(-9, 0, 18, 70); R(-9, 70, 12, 18); R(-4, 88, 8, 10); R(-3, 98, 0.8, 14); R(2.2, 98, 0.8, 14); light(-2.6, 112); light(2.6, 112); R(14, 0, 14, 50); break;
    case 'opera': for (const [o, h] of [[-16, 18], [-6, 24], [6, 20], [14, 14]]) { x.beginPath(); x.moveTo(cx + o * s, base); x.quadraticCurveTo(cx + (o + 2) * s, base - h * s, cx + (o + 10) * s, base - h * 0.9 * s); x.lineTo(cx + (o + 8) * s, base); x.closePath(); x.fill(); } R(-20, 0, 40, 4); break;
    case 'marina': R(-22, 0, 9, 52); R(-4.5, 0, 9, 52); R(13, 0, 9, 52); P([[-26, 52], [26, 52], [24, 57], [-24, 57]]); break;
    case 'cristo': P([[-60, 0], [-30, 30], [-8, 62], [0, 66], [8, 62], [30, 28], [60, 0]]); R(-0.9, 66, 1.8, 12); R(-6, 74, 12, 1.6); light(0, 79); break;
    case 'estaiada': P([[-1.5, 0], [-3, 70], [-1, 70], [1.5, 0]]); P([[1.5, 0], [3, 70], [1, 70], [-1.5, 0]]); x.lineWidth = 0.8; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(cx, base - (30 + i * 4.4) * s); x.lineTo(cx - (12 + i * 5) * s, base - 8 * s); x.moveTo(cx, base - (30 + i * 4.4) * s); x.lineTo(cx + (12 + i * 5) * s, base - 8 * s); x.stroke(); } R(-60, 6, 120, 2.4); light(0, 70); break;
    case 'congresso': R(-6, 0, 4.5, 56); R(1.5, 0, 4.5, 56); R(-34, 0, 68, 6); x.beginPath(); x.arc(cx - 20 * s, base - 6 * s, 9 * s, Math.PI, 0); x.fill(); x.beginPath(); x.moveTo(cx + 11 * s, base - 6 * s); x.quadraticCurveTo(cx + 20 * s, base - 18 * s, cx + 29 * s, base - 6 * s); x.closePath(); x.fill(); break;
    case 'obelisco': P([[-3, 0], [-2, 64], [0, 70], [2, 64], [3, 0]]); light(0, 70); break;
    case 'needle': R(-1.4, 0, 2.8, 92); x.beginPath(); x.arc(cx, base - 70 * s, 5 * s, 0, 7); x.fill(); R(-0.4, 92, 0.8, 12); light(0, 104); break;
    case 'namsan': P([[-70, 0], [-20, 34], [20, 34], [70, 0]]); R(-1.4, 34, 2.8, 50); x.beginPath(); x.arc(cx, base - 72 * s, 4.5 * s, 0, 7); x.fill(); light(0, 86); break;
    case 'reunion': R(-1.5, 0, 3, 46); x.beginPath(); x.arc(cx, base - 52 * s, 8 * s, 0, 7); x.fill(); R(14, 0, 14, 60); R(-32, 0, 12, 40); break;
    case 'spire': P([[-1.2, 0], [0, 120], [1.2, 0]]); light(0, 120); break;
    case 'cityhall': R(-30, 0, 34, 18); R(0, 0, 8, 62); P([[0, 62], [4, 70], [8, 62]]); for (const o of [1, 4, 7]) { x.beginPath(); x.arc(cx + o * s, base - 72 * s, 1.1 * s, 0, 7); x.fill(); } break;
    case 'gateway': R(-16, 0, 32, 30); P([[-16, 30], [-12, 36], [12, 36], [16, 30]]); for (const o of [-14, 14]) { x.beginPath(); x.arc(cx + o * s, base - 38 * s, 2.5 * s, 0, 7); x.fill(); } break;
    case 'aqueduct': for (let i = -5; i < 5; i++) { R(i * 10, 0, 3, 24); } R(-50, 24, 100, 4); break;
    case 'bridge': R(-24, 0, 3, 52); R(21, 0, 3, 52); R(-70, 14, 140, 2.4); x.lineWidth = 1; x.beginPath(); x.moveTo(cx - 70 * s, base - 30 * s); x.quadraticCurveTo(cx - 47 * s, base - 14 * s, cx - 22.5 * s, base - 52 * s); x.quadraticCurveTo(cx, base - 10 * s, cx + 22.5 * s, base - 52 * s); x.quadraticCurveTo(cx + 47 * s, base - 14 * s, cx + 70 * s, base - 30 * s); x.stroke(); light(-22.5, 52); light(22.5, 52); break;
    case 'garde': P([[-60, 0], [-10, 30], [10, 30], [60, 0]]); R(-8, 30, 16, 10); R(-2, 40, 4, 18); P([[-2.5, 58], [0, 66], [2.5, 58]]); break;
    case 'lighthouse': P([[-3, 0], [-2, 36], [2, 36], [3, 0]]); R(-3, 36, 6, 3); P([[-2.5, 39], [0, 44], [2.5, 39]]); if (lit) { x.fillStyle = 'rgba(255,240,180,.35)'; x.beginPath(); x.moveTo(cx, base - 38 * s); x.lineTo(cx + 90 * s, base - 46 * s); x.lineTo(cx + 90 * s, base - 30 * s); x.closePath(); x.fill(); x.fillStyle = col; } break;
    case 'lacerda': R(-4, 0, 8, 46); R(4, 40, 22, 4); R(26, 0, 30, 44); break;
    case 'chimney': P([[-3, 0], [-2, 70], [2, 70], [3, 0]]); R(-22, 0, 18, 22); break;
    case 'canal': for (let i = -4; i < 5; i++) { const h = 20 + ((i * 7 + 21) % 9); R(i * 8 - 3.5, 0, 7, h); P([[i * 8 - 3.5, h], [i * 8, h + 5], [i * 8 + 3.5, h]]); } break;
    case 'warehouses': for (let i = -2; i < 3; i++) { R(i * 34 - 15, 0, 30, 14); for (let j = 0; j < 4; j++) R(i * 34 - 13 + j * 7, 14, 4, 2.5); } break;
    case 'towers': default: R(-14, 0, 9, 74); R(-3, 0, 8, 96); R(7, 0, 10, 62); R(0.6, 96, 0.8, 10); light(1, 106); break;
  }
}

/** Palmeiras de silhueta no horizonte (cidades tropicais). */
export function drawPalmSilhouette(x, px, base, h, col) {
  x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 2;
  x.beginPath(); x.moveTo(px, base); x.quadraticCurveTo(px + 4, base - h * 0.6, px + 2, base - h); x.stroke();
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i - 2.5) * 0.55;
    x.beginPath(); x.moveTo(px + 2, base - h);
    x.quadraticCurveTo(px + 2 + Math.cos(a) * h * 0.35, base - h + Math.sin(a) * h * 0.25 - 4, px + 2 + Math.cos(a) * h * 0.5, base - h + Math.sin(a) * h * 0.1 + 8);
    x.lineWidth = 2.2; x.stroke();
  }
}
