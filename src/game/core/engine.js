/**
 * Loop de tempo real: converte tempo real em ticks de simulação conforme a
 * velocidade escolhida, executa autosave e avisa a interface para redesenhar.
 */
globalThis.DCT = globalThis.DCT || {};

DCT.engine = (function () {
  const cfg = DCT.config;
  const MAX_TICKS_PER_FRAME = 40;

  const engine = {
    state: null,
    snap: null,
    speedIndex: 0,
    paused: false,
    holdCount: 0, // pausas temporárias (ex.: modal aberto)
    _acc: 0,
    _last: 0,
    _timer: null,

    setState(state) {
      engine.state = state;
      engine._acc = 0;
      engine.refresh();
    },

    /** Recalcula o snapshot após uma ação do jogador e redesenha. */
    refresh() {
      engine.snap = DCT.sim.snapshot(engine.state);
      DCT.bus.emit('changed');
    },

    start() {
      engine._last = performance.now();
      if (!engine._timer) engine._timer = setInterval(engine._loop, 50);
    },

    get running() { return !engine.paused && engine.holdCount === 0 && !engine.state.gameOver; },
    get speed() { return cfg.SPEEDS[engine.speedIndex]; },

    setSpeed(i) {
      engine.speedIndex = Math.max(0, Math.min(cfg.SPEEDS.length - 1, i));
      engine.paused = false;
      DCT.bus.emit('changed');
    },
    togglePause() {
      engine.paused = !engine.paused;
      DCT.bus.emit('changed');
    },
    hold() { engine.holdCount++; },
    release() { engine.holdCount = Math.max(0, engine.holdCount - 1); engine._last = performance.now(); },

    _loop() {
      const now = performance.now();
      const dt = (now - engine._last) / 1000;
      engine._last = now;
      if (!engine.state || !engine.running) return;

      engine._acc += dt * engine.speed;
      let n = Math.min(Math.floor(engine._acc), MAX_TICKS_PER_FRAME);
      engine._acc -= Math.floor(engine._acc);
      if (n <= 0) return;

      while (n-- > 0) {
        engine.snap = DCT.sim.tick(engine.state);
        if (engine.state.time.hour % cfg.AUTOSAVE_EVERY_HOURS === 0) DCT.save.save(engine.state);
        if (engine.state.gameOver) {
          DCT.bus.emit('gameover');
          break;
        }
      }
      DCT.bus.emit('changed');
    },
  };
  return engine;
})();
