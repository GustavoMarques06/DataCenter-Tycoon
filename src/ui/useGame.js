/**
 * Ponte entre a simulação (estado mutável, fora do React) e os componentes.
 *
 * O motor emite 'changed' a cada lote de ticks e após cada ação do jogador.
 * Aqui isso vira um contador de versão consumido via useSyncExternalStore,
 * limitado a ~10 renderizações por segundo para não sobrecarregar a UI em
 * velocidades altas.
 */
import { useSyncExternalStore } from 'react';
import DCT from '../game';

const MIN_INTERVAL_MS = 100;
const listeners = new Set();
let version = 0;
let timer = null;
let last = 0;

function notify() {
  timer = null;
  last = performance.now();
  version++;
  listeners.forEach((l) => l());
}

DCT.bus.on('changed', () => {
  if (timer) return;
  const wait = Math.max(0, MIN_INTERVAL_MS - (performance.now() - last));
  timer = setTimeout(notify, wait);
});

function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Retorna o estado atual do jogo e o snapshot derivado. */
export function useGame() {
  useSyncExternalStore(subscribe, () => version);
  return { state: DCT.engine.state, snap: DCT.engine.snap, engine: DCT.engine };
}
