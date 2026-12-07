/**
 * Energia: carga elétrica, UPS, gerador e quedas da concessionária.
 *
 * Modos de operação (state.power.mode):
 *  utility   - concessionária normal; TI e refrigeração alimentadas; UPS recarrega
 *  ups       - queda de energia; UPS alimenta só a TI (refrigeração desligada) enquanto houver bateria
 *  generator - gerador assume a partir da 2ª hora de queda; refrigeração só se houver capacidade
 *  blackout  - sem energia para a TI
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.power = (function () {
  const EQ = DCT.data.equipment;
  const U = DCT.util;
  const LOSS_FACTOR = 0.05; // perdas de distribuição/UPS sobre a carga de TI

  const deviceCanRun = (d) => !d.adminOff && d.status !== 'failed' && d.status !== 'repairing' && d.thermal !== 'shutdown';

  const api = {
    LOSS_FACTOR,
    /** Perdas de UPS/distribuição sobre a carga de TI (com o efeito das tecnologias). */
    loss(state) { return LOSS_FACTOR * DCT.sim.research.mult(state, 'loss'); },

    /** Dispositivo de rack ligado e consumindo energia neste momento. */
    deviceRunning(state, d) { return state.power.itPowered && deviceCanRun(d) && DCT.sim.dcim.powerFeedOk(state, d); },
    /** Unidade de refrigeração em funcionamento. */
    coolerRunning(state, c) { return state.power.coolingPowered && c.status === 'ok'; },

    itLoadKW(state) {
      return U.sum(state.devices.filter((d) => api.deviceRunning(state, d)), (d) => DCT.sim.hw.actualW(state, d)) / 1000;
    },
    /**
     * Consumo real da refrigeração: 30% fixo (ventiladores) + 70% proporcional
     * à carga térmica, como em unidades CRAC com compressor modulante.
     */
    coolingLoadKW(state) {
      const running = DCT.sim.infra.floorOf(state, 'cooling').filter((c) => api.coolerRunning(state, c));
      if (!running.length) return 0;
      const air = running.filter((c) => !EQ[c.model].liquid), cdus = running.filter((c) => EQ[c.model].liquid);
      const L = cdus.length ? DCT.sim.cooling.liquid(state) : null;
      // CDUs: as bombas gastam pouco; o ar só precisa tirar o que a água não levou.
      const heat = api.itLoadKW(state) * (1 + api.loss(state)) - (L ? L.capturedKW : 0);
      const cap = U.sum(air, (c) => EQ[c.model].coolingKW) * DCT.sim.research.mult(state, 'coolingCap');
      const ratio = cap > 0 ? Math.min(1, Math.max(0, heat) / cap) : 0;
      const lratio = L && L.capKW > 0 ? Math.min(1, L.capturedKW / L.capKW) : 0;
      return (U.sum(air, (c) => EQ[c.model].powerKW) * (0.3 + 0.7 * ratio) + U.sum(cdus, (c) => EQ[c.model].powerKW) * (0.3 + 0.7 * lratio)) * DCT.sim.research.mult(state, 'coolingPower');
    },
    /** Demanda que existiria se tudo estivesse alimentado (usada para decidir o modo). */
    itDemandKW(state) {
      return U.sum(state.devices.filter(deviceCanRun), (d) => DCT.sim.hw.actualW(state, d)) / 1000;
    },
    coolingDemandKW(state) {
      return U.sum(DCT.sim.infra.floorOf(state, 'cooling').filter((c) => c.status === 'ok'), (c) => EQ[c.model].powerKW);
    },

    upsUnits(state) { return DCT.sim.infra.floorOf(state, 'ups').filter((u) => u.status === 'ok'); },
    upsCapacityKW(state) { return U.sum(api.upsUnits(state), (u) => EQ[u.model].capacityKW); },
    upsChargeKWh(state) { return U.sum(api.upsUnits(state), (u) => u.charge || 0); },
    upsMaxKWh(state) { return U.sum(api.upsUnits(state), (u) => EQ[u.model].batteryKWh); },
    generatorCapacityKW(state) {
      return U.sum(DCT.sim.infra.floorOf(state, 'generator').filter((g) => g.status === 'ok'), (g) => EQ[g.model].capacityKW);
    },
    /** Autonomia estimada da UPS em horas para a carga de TI atual. */
    upsAutonomyHours(state) {
      const it = api.itDemandKW(state);
      if (!api.upsUnits(state).length) return 0;
      if (it <= 0) return Infinity;
      if (it > api.upsCapacityKW(state)) return 0;
      return api.upsChargeKWh(state) / it;
    },

    rechargeUps(state) {
      for (const u of api.upsUnits(state)) {
        const max = EQ[u.model].batteryKWh;
        u.charge = Math.min(max, (u.charge || 0) + max * 0.25);
      }
    },

    /** Avança 1 hora do sistema elétrico. */
    tick(state) {
      const p = state.power;
      const prevMode = p.mode;
      const it = api.itDemandKW(state);
      const cool = api.coolingDemandKW(state);

      p.itFraction = 1;
      if (p.utilityUp) {
        p.outageHours = 0;
        p.mode = 'utility';
        p.itPowered = true;
        p.coolingPowered = true;
        api.rechargeUps(state);
      } else {
        p.outageHours++;
        const gen = api.generatorCapacityKW(state);
        const upsList = api.upsUnits(state);
        const charge = api.upsChargeKWh(state);
        // A UPS segura a carga nos ~10 s de partida do gerador (transferência transparente).
        const upsBridges = upsList.length > 0 && api.upsCapacityKW(state) >= it && charge > 0.001;

        if (gen > 0 && gen >= it && (p.outageHours >= 2 || upsBridges)) {
          p.mode = 'generator';
          p.itPowered = true;
          p.coolingPowered = gen >= it * (1 + api.loss(state)) + cool;
          const gens = DCT.sim.infra.floorOf(state, 'generator').filter((g) => g.status === 'ok');
          DCT.sim.economy.expense(state, 'Combustível', U.sum(gens, (g) => EQ[g.model].fuelPerHour));
          api.rechargeUps(state);
        } else if (upsBridges) {
          p.mode = 'ups';
          p.itPowered = true;
          p.coolingPowered = false;
          // Bateria dura minutos: só parte da hora fica alimentada.
          const need = it * (1 + api.loss(state));
          p.itFraction = need > 0 ? Math.min(1, charge / need) : 1;
          for (const u of upsList) {
            const share = charge > 0 ? (u.charge || 0) / charge : 0;
            u.charge = Math.max(0, (u.charge || 0) - need * share);
          }
        } else {
          p.mode = 'blackout';
          p.itPowered = false;
          p.coolingPowered = false;
          p.itFraction = 0;
        }
      }

      if (prevMode !== p.mode) api.logModeChange(state, prevMode, p.mode, it);
    },

    logModeChange(state, prev, mode, it) {
      if (mode === 'utility') {
        DCT.log(state, 'success', 'Energia da concessionária restabelecida.');
      } else if (mode === 'ups') {
        const h = api.upsAutonomyHours(state);
        const auto = !isFinite(h) ? 'indeterminada' : h < 1 ? U.fmtNum(h * 60) + ' min' : U.fmtNum(h, 1) + ' h';
        DCT.log(state, 'warn', 'Sem gerador disponível: UPS assumiu a carga de TI e a refrigeração desligou. Autonomia estimada: ' + auto + '.');
      } else if (mode === 'generator') {
        DCT.log(state, 'info', 'Gerador em operação assumiu a carga.');
      } else if (mode === 'blackout' && it > 0) {
        const reason = prev === 'ups' ? 'Baterias da UPS esgotadas' : (api.upsUnits(state).length ? 'UPS sobrecarregada' : 'Sem UPS');
        DCT.log(state, 'error', 'BLACKOUT: ' + reason + '. Servidores sem energia!');
      }
    },
  };
  return api;
})();
