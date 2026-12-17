/**
 * Preferências do jogador (ficam no navegador, valem para todos os saves).
 */
import DCT from '../game';

const KEY = 'dct.settings';
const reducedOS = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const DEFAULTS = { sfx: 0.8, ambient: 0.7, weatherFx: true, pauseOnBlur: false, reduceMotion: reducedOS, autosave: 24 };
export const AUTOSAVE_OPTS = [{ v: 6, label: 'A cada 6 h de jogo' }, { v: 24, label: 'Todo dia de jogo' }, { v: 168, label: 'Toda semana de jogo' }, { v: 0, label: 'Desligado' }];

let cur = { ...DEFAULTS };
try { cur = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* ignora */ }
const listeners = new Set();

function applyToGame() {
  DCT.config.WEATHER_EFFECTS = cur.weatherFx;
  DCT.config.AUTOSAVE_EVERY_HOURS = cur.autosave > 0 ? cur.autosave : 1e12;
}
applyToGame();

export function getSettings() { return cur; }
export function setting(k) { return cur[k]; }
export function setSetting(k, v) {
  cur = { ...cur, [k]: v };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* ignora */ }
  applyToGame();
  listeners.forEach((l) => l(cur));
}
export function onSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); }
