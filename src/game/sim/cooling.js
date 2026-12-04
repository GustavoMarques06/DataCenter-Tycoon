/**
 * Refrigeração e modelo térmico.
 *
 * - A sala tem uma temperatura global que tende a um equilíbrio definido pela
 *   relação entre o calor gerado (carga de TI) e a capacidade de refrigeração.
 * - Cada rack tem uma temperatura de entrada (inlet) = sala + ponto quente local.
 *   O ponto quente cresce com a carga do rack e dos vizinhos e diminui com
 *   aparelhos de ar de precisão próximos. Distribuição física importa.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.cooling = (function () {
  const EQ = DCT.data.equipment;
  const U = DCT.util;
  const cfg = DCT.config;

  const HEAT_RADIUS = 3;
  const COOL_RADIUS = 6;

  const api = {
    /** Contexto térmico atual: racks com carga real e aparelhos em funcionamento. */
    context(state) {
      const P = DCT.sim.power;
      const rackKW = {};
      for (const d of state.devices) {
        if (P.deviceRunning(state, d)) rackKW[d.rackId] = (rackKW[d.rackId] || 0) + DCT.sim.hw.actualW(state, d) / 1000;
      }
      const racks = DCT.sim.infra.racks(state).map((r) => ({ id: r.id, x: r.x, y: r.y, kw: rackKW[r.id] || 0 }));
      const coolers = DCT.sim.infra.floorOf(state, 'cooling')
        .filter((c) => P.coolerRunning(state, c))
        .map((c) => ({ x: c.x, y: c.y, f: (EQ[c.model].coolingKW / 15) * (EQ[c.model].inrow ? 1.6 : 1) }));
      const heatKW = U.sum(racks, (r) => r.kw) * (1 + P.LOSS_FACTOR);
      const capKW = U.sum(DCT.sim.infra.floorOf(state, 'cooling').filter((c) => P.coolerRunning(state, c)), (c) => EQ[c.model].coolingKW);
      return { racks, coolers, rackKW, heatKW, capKW };
    },

    /** Temperatura de equilíbrio da sala para um dado calor e capacidade. */
    equilibrium(heatKW, capKW) {
      if (capKW <= 0) return cfg.AMBIENT_C + heatKW * 3;
      if (heatKW <= capKW) return cfg.SETPOINT_C + 10 * (heatKW / capKW);
      return cfg.SETPOINT_C + 10 + (heatKW - capKW) * 3;
    },

    /** Acréscimo de temperatura local no tile (x, y). */
    hotspotAt(ctx, x, y) {
      let heat = 0;
      for (const r of ctx.racks) {
        if (!r.kw) continue;
        const d = Math.hypot(r.x - x, r.y - y);
        if (d <= HEAT_RADIUS) heat += (r.kw * 1.3) / (1 + d * d * 0.8);
      }
      let cool = 1;
      for (const c of ctx.coolers) {
        const d = Math.hypot(c.x - x, c.y - y);
        cool += c.f * Math.max(0, 1 - d / COOL_RADIUS);
      }
      return heat / cool;
    },

    tileTemp(state, ctx, x, y) { return state.thermal.roomTemp + api.hotspotAt(ctx, x, y); },

    /** Temperatura de entrada de cada rack. */
    rackInlets(state, ctx) {
      const out = {};
      for (const r of ctx.racks) out[r.id] = api.tileTemp(state, ctx, r.x, r.y);
      return out;
    },

    /** Avança 1 hora do sistema térmico: sala e estado térmico dos equipamentos. */
    tick(state) {
      const ctx = api.context(state);
      const eq = api.equilibrium(ctx.heatKW, ctx.capKW);
      const t = state.thermal.roomTemp;
      state.thermal.roomTemp = Math.round((t + (eq - t) * 0.25) * 100) / 100;

      const inlets = api.rackInlets(state, ctx);
      for (const d of state.devices) {
        if (inlets[d.rackId] === undefined) continue;
        // Ventoinha com falha: o servidor esquenta internamente.
        const inlet = inlets[d.rackId] + (DCT.sim.incidents.activeOn(state, d.id, 'fan_failure').length ? 8 : 0);
        const prev = d.thermal;
        if (inlet >= cfg.SHUTDOWN_C) d.thermal = 'shutdown';
        else if (prev === 'shutdown' && inlet > cfg.RECOVER_C) d.thermal = 'shutdown';
        else if (inlet >= cfg.THROTTLE_C) d.thermal = 'throttled';
        else if (prev === 'throttled' && inlet > cfg.THROTTLE_C - 1) d.thermal = 'throttled';
        else d.thermal = 'ok';

        if (prev !== d.thermal) {
          const temp = U.fmtNum(inlet, 1) + ' °C';
          if (d.thermal === 'shutdown') DCT.log(state, 'error', d.name + ' desligou por superaquecimento (' + temp + ').');
          else if (d.thermal === 'throttled' && prev === 'ok') DCT.log(state, 'warn', d.name + ' reduziu desempenho por temperatura elevada (' + temp + ').');
          else if (prev === 'shutdown') DCT.log(state, 'success', d.name + ' religou após normalizar a temperatura.');
        }
      }
    },
  };
  return api;
})();
