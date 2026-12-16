/**
 * Refrigeração e modelo térmico.
 *
 * - A sala tem uma temperatura global que tende a um equilíbrio definido pela
 *   relação entre o calor gerado (carga de TI) e a capacidade de refrigeração.
 * - Cada rack tem uma temperatura de entrada (inlet) = sala + ponto quente local.
 *   O ponto quente cresce com a carga do rack e dos vizinhos e diminui com
 *   aparelhos de ar de precisão próximos. Distribuição física importa.
 * - Refrigeração líquida: racks com porta traseira refrigerada tiram até `doorKW`
 *   do ar quente, e servidores com placas frias (direto no chip) mandam ~80% do
 *   calor para a água. Esse calor vai para as CDUs; se a soma passar da capacidade
 *   das CDUs em funcionamento, o excedente volta para o ar da sala.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.cooling = (function () {
  const EQ = DCT.data.equipment;
  const U = DCT.util;
  const cfg = DCT.config;

  const HEAT_RADIUS = 3;
  const COOL_RADIUS = 6;
  const DLC_CAPTURE = 0.8; // fração do calor de um servidor DLC que vai para as placas frias

  const api = {
    DLC_CAPTURE,

    /**
     * Calor de cada rack dividido entre água e ar.
     * { racks: { id: { kw, liquidKW, airKW, want } }, demandKW, capKW, capturedKW, factor }
     */
    liquid(state) {
      const P = DCT.sim.power;
      const per = {};
      for (const d of state.devices) {
        if (!P.deviceRunning(state, d)) continue;
        const kw = DCT.sim.hw.actualW(state, d) / 1000;
        const r = per[d.rackId] || (per[d.rackId] = { kw: 0, dlcKW: 0 });
        r.kw += kw;
        if (EQ[d.model].dlc) r.dlcKW += kw * DLC_CAPTURE;
      }
      const racks = {};
      let demand = 0;
      for (const rack of DCT.sim.infra.racks(state)) {
        const r = per[rack.id] || { kw: 0, dlcKW: 0 };
        const lq = EQ[rack.model].liquid;
        const want = lq ? r.dlcKW + Math.min(lq.doorKW, r.kw - r.dlcKW) : 0;
        racks[rack.id] = { kw: r.kw, want };
        demand += want;
      }
      const cdus = DCT.sim.infra.floorOf(state, 'cooling').filter((c) => EQ[c.model].liquid && P.coolerRunning(state, c));
      const cap = U.sum(cdus, (c) => EQ[c.model].liquidKW);
      const factor = demand > 0 ? Math.min(1, cap / demand) : 1;
      for (const id of Object.keys(racks)) {
        const r = racks[id];
        r.liquidKW = r.want * factor;
        r.airKW = r.kw - r.liquidKW;
      }
      return { racks, demandKW: demand, capKW: cap, capturedKW: demand * factor, factor };
    },

    /** Contexto térmico atual: racks com carga real e aparelhos em funcionamento. */
    context(state) {
      const P = DCT.sim.power;
      const liquid = api.liquid(state);
      const rackKW = {};
      const capX = DCT.sim.mods.mult(state, 'coolingCap'); // contenção de corredor
      for (const [id, r] of Object.entries(liquid.racks)) if (r.kw > 0) rackKW[id] = r.kw;
      // Para o ar da sala e os pontos quentes conta só o calor que a água não levou.
      const racks = DCT.sim.infra.racks(state).map((r) => ({ id: r.id, x: r.x, y: r.y, kw: liquid.racks[r.id] ? liquid.racks[r.id].airKW : 0 }));
      const coolers = DCT.sim.infra.floorOf(state, 'cooling')
        .filter((c) => P.coolerRunning(state, c) && !EQ[c.model].liquid)
        .map((c) => ({ x: c.x, y: c.y, f: (EQ[c.model].coolingKW / 15) * (EQ[c.model].inrow ? 1.6 : 1) * capX }));
      const itKW = U.sum(Object.values(rackKW));
      const heatKW = U.sum(racks, (r) => r.kw) + itKW * P.loss(state);
      const capKW = U.sum(DCT.sim.infra.floorOf(state, 'cooling').filter((c) => P.coolerRunning(state, c)), (c) => EQ[c.model].coolingKW) * capX + DCT.sim.mods.add(state, 'extraCoolingKW');
      // Halls separados por parede: cada um é um ambiente térmico
      const H = DCT.sim.halls, multi = H && H.list(state).length;
      if (multi) { for (const r of racks) r.h = H.hallOf(state, r.x); for (const c of coolers) { c.h = H.hallOf(state, c.x); c.f *= H.coolFactor(state, c.h); } }
      return { racks, coolers, rackKW, heatKW, capKW, liquid, hallOf: multi ? (x) => H.hallOf(state, x) : null };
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
      const hk = ctx.hallOf ? ctx.hallOf(x) : null;
      for (const r of ctx.racks) {
        if (!r.kw) continue;
        if (hk != null && r.h !== hk) continue;
        const d = Math.hypot(r.x - x, r.y - y);
        if (d <= HEAT_RADIUS) heat += (r.kw * 1.3) / (1 + d * d * 0.8);
      }
      let cool = 1;
      for (const c of ctx.coolers) {
        if (hk != null && c.h !== hk) continue;
        const d = Math.hypot(c.x - x, c.y - y);
        cool += c.f * Math.max(0, 1 - d / COOL_RADIUS);
      }
      return heat / cool;
    },

    tileTemp(state, ctx, x, y) { return api.hallTemp(state, ctx, x) + api.hotspotAt(ctx, x, y); },
    /** Temperatura do ar do hall da coluna x (sem halls: a sala inteira). */
    hallTemp(state, ctx, x) {
      const T = state.thermal.hallTemps;
      if (!T || !ctx || !ctx.hallOf) return state.thermal.roomTemp;
      const v = T[ctx.hallOf(x)];
      return v == null ? state.thermal.roomTemp : v;
    },

    /** Temperatura de entrada de cada rack. */
    rackInlets(state, ctx) {
      const out = {};
      for (const r of ctx.racks) out[r.id] = api.tileTemp(state, ctx, r.x, r.y);
      return out;
    },

    /** Avança 1 hora do sistema térmico: sala e estado térmico dos equipamentos. */
    tick(state) {
      const ctx = api.context(state);
      const off = DCT.sim.mods.add(state, 'tempOffset');
      const hs = DCT.sim.halls ? DCT.sim.halls.list(state) : [];
      if (hs.length && ctx.hallOf) {
        // Cada hall tem o seu ar: calor e refrigeração contam só dentro dele
        const n = hs.length + 1, heat = new Array(n).fill(0), cap = new Array(n).fill(0);
        for (const r of ctx.racks) heat[r.h] += r.kw;
        const air = U.sum(ctx.racks, (r) => r.kw), loss = ctx.heatKW - air;
        for (let k = 0; k < n; k++) heat[k] += air > 0 ? loss * (heat[k] / air) : k === 0 ? loss : 0;
        const capX = DCT.sim.mods.mult(state, 'coolingCap'), P = DCT.sim.power;
        for (const c of DCT.sim.infra.floorOf(state, 'cooling')) if (P.coolerRunning(state, c)) { const k = ctx.hallOf(c.x); cap[k] += EQ[c.model].coolingKW * capX * DCT.sim.halls.coolFactor(state, k); }
        cap[0] += DCT.sim.mods.add(state, 'extraCoolingKW');
        const T = state.thermal.hallTemps || (state.thermal.hallTemps = []);
        for (let k = 0; k < n; k++) {
          const prev = T[k] == null ? state.thermal.roomTemp : T[k];
          const eqk = api.equilibrium(heat[k], cap[k]) + off;
          T[k] = Math.round((prev + (eqk - prev) * 0.25) * 100) / 100;
        }
        T.length = n;
        state.thermal.roomTemp = Math.max(...T); // a "sala" é o hall mais quente
      } else {
        const eq = api.equilibrium(ctx.heatKW, ctx.capKW) + off;
        const t = state.thermal.roomTemp;
        state.thermal.roomTemp = Math.round((t + (eq - t) * 0.25) * 100) / 100;
        if (state.thermal.hallTemps) delete state.thermal.hallTemps;
      }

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
