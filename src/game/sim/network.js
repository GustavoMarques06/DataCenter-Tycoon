/**
 * Rede: contratação de link (circuitos) e topologia.
 * A topologia física (cabos, portas, rotas) é calculada em sim/dcim.js.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.network = (function () {
  const U = DCT.util;

  return {
    /** Troca o plano de link de internet. Cobrança mensal proporcional (diária). */
    setPlan(state, planId) {
      const plan = DCT.data.ispPlans[planId];
      if (!plan) return { ok: false, msg: 'Plano inválido.' };
      if (state.isp.plan === planId) return { ok: false, msg: 'Este já é o plano atual.' };
      const minLv = DCT.sim.progression.minLevel('isp', planId);
      if (minLv > (state.level || 1)) return { ok: false, msg: plan.name + ' exige uma instalação de nível ' + minLv + ' (' + DCT.data.levels[minLv - 1].name + ').' };
      const demand = U.sum(state.contracts, (c) => c.req.mbps);
      state.isp.plan = planId;
      DCT.log(state, 'info', planId === 'none' ? 'Link de internet cancelado.' : 'Link de internet alterado para ' + plan.name + ' (' + U.fmtMoney(plan.monthly) + '/mês).');
      if (planId === 'none') { state.isp.redundant = false; state.isp.redundantTerm = null; }
      else {
        DCT.sim.dcim.ensureIspBlock(state);
        if (!state.isp.term) DCT.sim.dcim.autoTerminate(state, 'primary');
        const t = state.isp.term && DCT.sim.infra.deviceById(state, state.isp.term.dev);
        if (t) {
          const port = DCT.sim.dcim.ifaceOf(t, state.isp.term.iface);
          if (port.mbps < plan.mbps) DCT.log(state, 'warn', 'O circuito de ' + DCT.sim.dcim.fmtMbps(plan.mbps) + ' está terminado em ' + t.name + ' ' + port.name + ' (' + port.label + '): a porta limita o link. Termine-o numa porta mais rápida em DCIM › Circuitos.');
        }
      }
      if (plan.mbps < demand) DCT.log(state, 'warn', 'O novo link (' + plan.mbps + ' Mbps) é menor que a demanda contratada (' + demand + ' Mbps).');
      return { ok: true, msg: 'Plano alterado para ' + plan.name + '.' };
    },

    /** Liga/desliga o link redundante (segunda operadora, failover automático). */
    setRedundant(state, on) {
      if (on && state.isp.plan === 'none') return { ok: false, msg: 'Contrate um link principal primeiro.' };
      state.isp.redundant = !!on;
      if (on && !state.isp.redundantTerm) DCT.sim.dcim.autoTerminate(state, 'redundant');
      if (!on) state.isp.redundantTerm = null;
      DCT.log(state, 'info', on ? 'Link redundante contratado (' + DCT.data.dcim.providers.redundant + '): quedas do link principal terão failover automático.' : 'Link redundante cancelado.');
      return { ok: true, msg: on ? 'Link redundante ativado.' : 'Link redundante cancelado.' };
    },

    /** Custo mensal dos circuitos (sem os blocos IPv4 adicionais). */
    monthlyCost(state) {
      const base = DCT.data.ispPlans[state.isp.plan].monthly;
      return base + (state.isp.redundant ? base * DCT.config.REDUNDANT_LINK_RATE : 0) + DCT.sim.bgp.monthlyCost(state) + DCT.sim.dci.monthlyCost(state);
    },

    compute(state) { return DCT.sim.dcim.compute(state); },
  };
})();
