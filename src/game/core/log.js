/**
 * Barramento de eventos simples e registro de eventos do jogo.
 * A simulação só escreve no log; a interface escuta o barramento.
 */
globalThis.DCT = globalThis.DCT || {};

DCT.bus = (function () {
  const handlers = {};
  return {
    /** Registra um ouvinte; retorna a função que o remove. */
    on(evt, fn) {
      (handlers[evt] = handlers[evt] || []).push(fn);
      return () => { handlers[evt] = (handlers[evt] || []).filter((h) => h !== fn); };
    },
    emit(evt, payload) { (handlers[evt] || []).forEach((fn) => fn(payload)); },
  };
})();

/**
 * Registra um evento.
 * @param level 'info' | 'success' | 'warn' | 'error'
 */
DCT.log = function (state, level, msg) {
  const tag = DCT.sim && DCT.sim.sites ? DCT.sim.sites.logTag(state) : '';
  const entry = { h: state.time.hour, level, msg: tag + msg };
  if (tag) entry.site = state.site;
  state.log.unshift(entry);
  if (state.log.length > DCT.config.LOG_MAX) state.log.length = DCT.config.LOG_MAX;
  DCT.bus.emit('log', entry);
};
