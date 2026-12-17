/**
 * Som ambiente da sala de servidores, gerado na hora (Web Audio, sem arquivos):
 * ruído grave dos ventiladores, que sobe com a carga, e um zumbido elétrico leve.
 * Respeita o modo mudo e só toca enquanto a sala está na tela.
 */
import { isMuted, onMuteChange } from './sound';
import { setting, onSettings } from './settings';

let ac = null, master = null, fan = null, hum = null, users = 0, level = 0.5, armed = false;

function build() {
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
  // ruído marrom → passa-baixa: ventilação
  const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
  fan = ac.createGain(); fan.gain.value = 0.5;
  src.connect(lp); lp.connect(fan); fan.connect(master); src.start();
  // zumbido elétrico (60 Hz + harmônica)
  hum = ac.createGain(); hum.gain.value = 0.012; hum.connect(master);
  for (const f of [120, 240]) { const o = ac.createOscillator(); o.frequency.value = f; const g = ac.createGain(); g.gain.value = f === 120 ? 1 : 0.35; o.connect(g); g.connect(hum); o.start(); }
}

function apply() {
  if (!ac) return;
  const on = users > 0 && !isMuted();
  const target = on ? (0.05 + level * 0.07) * setting('ambient') : 0;
  master.gain.setTargetAtTime(target, ac.currentTime, 0.6);
  if (fan) fan.gain.setTargetAtTime(0.35 + level * 0.65, ac.currentTime, 1.2);
  if (on && ac.state === 'suspended') ac.resume().catch(() => {});
}

function arm() {
  if (armed) return;
  armed = true;
  // O navegador só libera áudio depois de um clique ou tecla.
  const go = () => { if (!ac) { try { build(); } catch { return; } } apply(); window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); };
  window.addEventListener('pointerdown', go); window.addEventListener('keydown', go);
  onMuteChange(apply);
  onSettings(apply);
}

/** A sala entrou na tela. Retorna a função de saída. */
export function ambientEnter() { arm(); users++; apply(); return () => { users = Math.max(0, users - 1); apply(); }; }
/** 0..1: quanto a sala está carregada (mais ventilação). */
export function ambientLevel(v) { const n = Math.max(0, Math.min(1, v || 0)); if (Math.abs(n - level) > 0.03) { level = n; apply(); } }

/** Bipe curto do leitor de crachá (dois tons). Só toca depois que o áudio foi liberado. */
let lastBeep = 0;
export function badgeBeep() {
  if (isMuted() || !armed && !ac) return;
  const now = performance.now();
  if (now - lastBeep < 700) return;
  lastBeep = now;
  try {
    if (!ac) build();
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const t0 = ac.currentTime;
    [[1760, 0], [2350, 0.09]].forEach(([f, d]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + d); g.gain.linearRampToValueAtTime(0.035 * setting('sfx'), t0 + d + 0.005); g.gain.linearRampToValueAtTime(0, t0 + d + 0.07);
      o.connect(g); g.connect(ac.destination); o.start(t0 + d); o.stop(t0 + d + 0.08);
    });
  } catch { /* sem áudio */ }
}
/** Liga o áudio no primeiro clique mesmo fora da sala (para os bipes do escritório). */
export function ambientArm() { arm(); }

/** Sirene do alarme de incêndio (dois tons alternados). Chamada a cada quadro com o estado desejado. */
let siren = null;
export function fireSiren(on) {
  on = !!on && !isMuted() && !!ac;
  if (on === !!siren) return;
  if (!on) { try { siren.g.gain.setTargetAtTime(0, ac.currentTime, 0.05); siren.o.stop(ac.currentTime + 0.3); } catch { /* ignora */ } clearInterval(siren.iv); siren = null; return; }
  try {
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
    o.type = 'square'; o.frequency.value = 700; lp.type = 'lowpass'; lp.frequency.value = 2200;
    g.gain.value = 0.022 * setting('sfx'); o.connect(lp); lp.connect(g); g.connect(ac.destination); o.start();
    let hi = false;
    const iv = setInterval(() => { hi = !hi; o.frequency.setValueAtTime(hi ? 960 : 700, ac.currentTime); }, 420);
    siren = { o, g, iv };
  } catch { siren = null; }
}
/** Descarga do gás: chiado forte que vai sumindo. */
export function gasWhoosh() {
  if (isMuted() || !ac) return;
  try {
    const len = ac.sampleRate * 3, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
    const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.6; g.gain.value = 0.12 * setting('sfx');
    src.connect(bp); bp.connect(g); g.connect(ac.destination); src.start();
  } catch { /* sem áudio */ }
}
