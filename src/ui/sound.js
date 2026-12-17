/**
 * Efeitos sonoros da interface (Kenney Interface Sounds — CC0, ver CREDITS.md).
 *
 * - play(nome): toca um efeito, respeitando o modo mudo.
 * - Cada som tem intervalo mínimo entre repetições, para que velocidades altas
 *   de simulação não gerem uma rajada de sons.
 * - Eventos do sistema (incidentes, blackout, objetivos, SLA) tocam a partir do
 *   log da simulação; ações do jogador tocam a partir de useAct().
 */
import DCT from '../game';
import { setting } from './settings';

const BASE = import.meta.env.BASE_URL + 'sounds/';
const VOLUME = { click: 0.35, toggle: 0.3, success: 0.45, error: 0.45, place: 0.5, incident: 0.5, alert: 0.55, objective: 0.5 };
const MIN_GAP_MS = 250;
const MUTE_KEY = 'dct.muted';

const cache = {};
const lastPlayed = {};
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })();
const listeners = new Set();

export function play(name) {
  if (muted || !VOLUME[name] || !(setting('sfx') > 0)) return;
  const now = performance.now();
  if (now - (lastPlayed[name] || 0) < MIN_GAP_MS) return;
  lastPlayed[name] = now;
  if (!cache[name]) cache[name] = new Audio(BASE + name + '.wav');
  // Clona para permitir sobreposição do mesmo efeito.
  const a = cache[name].cloneNode();
  a.volume = Math.min(1, VOLUME[name] * setting('sfx'));
  a.play().catch(() => { /* navegador bloqueou áudio antes de interação */ });
}

export function isMuted() { return muted; }

export function setMuted(v) {
  muted = !!v;
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* ignora */ }
  listeners.forEach((l) => l(muted));
}

export function onMuteChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Sons disparados por eventos da simulação. */
DCT.bus.on('log', (entry) => {
  const m = entry.msg;
  if (m.startsWith('BLACKOUT') || m.startsWith('FALÊNCIA')) play('alert');
  else if (m.startsWith('INCIDENTE')) play('incident');
  else if (m.startsWith('Objetivo concluído')) play('objective');
  else if (m.startsWith('SLA violado') || m.includes('superaquecimento')) play('alert');
});
