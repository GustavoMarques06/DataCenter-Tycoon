/**
 * Rede: contratação de link (circuitos) e topologia.
 * A topologia física (cabos, portas, rotas) é calculada em sim/dcim.js.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.network = (function () {
  const U = DCT.util;

  const CR = () => DCT.data.carriers;
  const api = {
    // ---------------- Operadoras ----------------
    /** Operadoras que atendem a cidade do site. */
    carriersAt(state, cityId) {
      const c = DCT.data.cities[cityId || DCT.sim.sites.cityOf(state)] || {};
      if (c.country === 'BR') return CR().br.concat(CR().brUf[c.uf] || []);
      return CR().country[c.country] || ['arelion', 'cogent'];
    },
    carrierId(state, role) {
      const at = api.carriersAt(state);
      const cur = role === 'redundant' ? state.isp.carrier2 : state.isp.carrier;
      if (cur && CR().list[cur]) return cur;
      return role === 'redundant' ? at[1] || at[0] : at[0];
    },
    carrier(state, role) { return CR().list[api.carrierId(state, role)]; },
    providerName(state, role) { return api.carrier(state, role).name; },
    sameCarrier(state) { return !!state.isp.redundant && api.carrierId(state, 'primary') === api.carrierId(state, 'redundant'); },
    setCarrier(state, role, id) {
      const C = CR().list[id];
      if (!C) return { ok: false, msg: 'Operadora inválida.' };
      if (!api.carriersAt(state).includes(id)) return { ok: false, msg: C.name + ' não atende esta cidade.' };
      if (api.carrierId(state, role) === id) return { ok: false, msg: C.name + ' já é a operadora deste circuito.' };
      if (role === 'redundant') state.isp.carrier2 = id; else state.isp.carrier = id;
      DCT.log(state, 'info', 'Circuito ' + (role === 'redundant' ? 'redundante' : 'principal') + ' migrado para ' + C.name + ' (AS' + C.asn + ').' + (api.sameCarrier(state) ? ' Atenção: os dois circuitos agora são da mesma operadora; uma falha no backbone dela derruba os dois.' : ''));
      return { ok: true, msg: 'Operadora: ' + C.name + '.' };
    },
    billing(state) { return state.isp.billing === 'burst' ? 'burst' : 'flat'; },
    setBilling(state, mode) {
      if (!CR().billing[mode]) return { ok: false, msg: 'Modelo inválido.' };
      if (api.billing(state) === mode) return { ok: false, msg: 'Este já é o modelo atual.' };
      state.isp.billing = mode;
      DCT.log(state, 'info', 'Cobrança do link: ' + CR().billing[mode].label + '.');
      return { ok: true, msg: 'Cobrança: ' + CR().billing[mode].label + '.' };
    },
    /** Preço do plano na operadora (cheio, banda fixa). */
    planPrice(state, role, planId) {
      const plan = DCT.data.ispPlans[planId || state.isp.plan];
      return Math.round(plan.monthly * api.carrier(state, role).price);
    },
    /** Detalhe da conta do circuito principal: { base, commitMbps, p95, overMbps, over, total }. */
    bill(state) {
      const plan = DCT.data.ispPlans[state.isp.plan];
      const full = api.planPrice(state, 'primary');
      if (api.billing(state) !== 'burst' || !plan.mbps) return { base: full, commitMbps: plan.mbps, p95: 0, overMbps: 0, over: 0, total: full };
      const B = CR().billing.burst;
      const commitMbps = Math.round(plan.mbps * B.commit);
      const p95 = DCT.sim.bgp ? DCT.sim.bgp.p95(state) : 0;
      const overMbps = Math.max(0, p95 - commitMbps);
      const over = Math.round(overMbps * (full / plan.mbps) * B.overMult);
      const base = Math.round(full * B.commitPrice);
      return { base, commitMbps, p95, overMbps, over, total: base + over };
    },
    /** Probabilidade por hora de rompimento e multiplicador do reparo da operadora. */
    outageMult(state, role) { const C = api.carrier(state, role); return [0, 2.2, 1.7, 1.25, 0.85, 0.55][C.q] || 1; },

    /** Troca o plano de link de internet. Cobrança mensal proporcional (diária). */
    setPlan(state, planId) {
      const plan = DCT.data.ispPlans[planId];
      if (!plan) return { ok: false, msg: 'Plano inválido.' };
      if (state.isp.plan === planId) return { ok: false, msg: 'Este já é o plano atual.' };
      const minLv = DCT.sim.progression.minLevel('isp', planId);
      if (minLv > (state.level || 1)) return { ok: false, msg: plan.name + ' exige uma instalação de nível ' + minLv + ' (' + DCT.data.levels[minLv - 1].name + ').' };
      const demand = U.sum(state.contracts, (c) => c.req.mbps);
      state.isp.plan = planId;
      DCT.log(state, 'info', planId === 'none' ? 'Link de internet cancelado.' : 'Link de internet alterado para ' + plan.name + ' na ' + api.providerName(state, 'primary') + ' (' + U.fmtMoney(api.planPrice(state, 'primary')) + '/mês).');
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
      if (on) state.isp.up2 = true;
      DCT.log(state, 'info', on ? 'Link redundante contratado (' + api.providerName(state, 'redundant') + '): quedas do link principal terão failover automático.' + (api.sameCarrier(state) ? ' Os dois circuitos são da mesma operadora: escolha outra em Loja › Internet.' : '') : 'Link redundante cancelado.');
      return { ok: true, msg: on ? 'Link redundante ativado.' : 'Link redundante cancelado.' };
    },

    /** Custo mensal dos circuitos (sem os blocos IPv4 adicionais). */
    monthlyCost(state) {
      if (state.isp.plan === 'none') return DCT.sim.bgp.monthlyCost(state) + DCT.sim.dci.monthlyCost(state);
      return api.bill(state).total + (state.isp.redundant ? api.planPrice(state, 'redundant') * DCT.config.REDUNDANT_LINK_RATE : 0) + DCT.sim.bgp.monthlyCost(state) + DCT.sim.dci.monthlyCost(state);
    },

    compute(state) { return DCT.sim.dcim.compute(state); },
  };
  return api;
})();
