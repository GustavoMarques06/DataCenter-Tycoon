/**
 * Depois do nível 4 (state.endgame): metas de empresa grande.
 *
 *  Certificação Tier IV  auditoria cara; exige 2 geradores, 2 nobreaks, link
 *                        redundante, reputação 80 e 90 dias sem a TI da sede
 *                        cair. Dá reputação e +15% nas propostas de bancos,
 *                        governo e hospitais.
 *  Compra de concorrente paga ~18 meses da receita do rival: ele sai das
 *                        disputas e a carteira dele vira receita de controlada
 *                        (35% de margem, cresce sozinha).
 *  Abertura de capital   exige receita de R$ 1,5 mi/mês, reputação 80 e dois
 *                        sites ou uma controlada. Vende 25% da empresa; depois,
 *                        a cada trimestre o mercado cobra 5% de crescimento da
 *                        receita: bater a meta sobe a ação e a reputação, errar derruba.
 */
DCT.sim.endgame = (function () {
  const U = DCT.util;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const MONTH = () => DCT.config.HOURS_PER_DAY * DCT.config.DAYS_PER_MONTH;
  const DAYH = () => DCT.config.HOURS_PER_DAY;
  const TIER4_COST = 1500000;
  const PREMIUM_TYPES = ['bank', 'government', 'hospital'];
  const IPO_MRR = 1500000, IPO_STAKE = 0.25, IPO_MULT = 8, Q_TARGET = 0.05;
  const MARGIN = 0.35;

  const api = {
    TIER4_COST, IPO_MRR, Q_TARGET,
    ensure(state) {
      if (!state.endgame) state.endgame = { tier4: null, ipo: null };
      return state.endgame;
    },
    unlocked(state) { return (state.level || 1) >= 4; },

    /* ---------- Tier IV ---------- */
    tier4Reqs(state) {
      const hq = DCT.sim.sites.bundle(state, 'hq');
      const cat = (c) => hq.floor.filter((f) => DCT.data.equipment[f.model].category === c).length;
      const A = DCT.sim.achievements ? DCT.sim.achievements.ensure(state) : { lastBlackout: null };
      const days = Math.floor((state.time.hour - (A.lastBlackout != null ? A.lastBlackout : 0)) / DAYH());
      return [
        { text: 'Hyperscale Data Center (nível 4)', ok: state.level >= 4 },
        { text: '2 geradores na sede', ok: cat('generator') >= 2, value: cat('generator') + '/2' },
        { text: '2 nobreaks na sede', ok: cat('ups') >= 2, value: cat('ups') + '/2' },
        { text: 'Link redundante (segunda operadora)', ok: !!(hq.isp && hq.isp.redundant) },
        { text: 'Reputação 80', ok: state.reputation >= 80, value: U.fmtNum(state.reputation) },
        { text: '90 dias sem a TI da sede ficar sem energia', ok: days >= 90, value: Math.min(days, 90) + '/90 dias' },
      ];
    },
    certify(state) {
      const E = api.ensure(state);
      if (E.tier4) return fail('A sede já é Tier IV.');
      const miss = api.tier4Reqs(state).find((r) => !r.ok);
      if (miss) return fail('Requisito pendente: ' + miss.text + '.');
      if (state.money < TIER4_COST) return fail('Saldo insuficiente para a auditoria (' + U.fmtMoney(TIER4_COST) + ').');
      DCT.sim.economy.expense(state, 'Certificações', TIER4_COST, { capex: true });
      E.tier4 = { at: state.time.hour };
      DCT.sim.customers.changeReputation(state, 5);
      DCT.log(state, 'success', 'Certificação Tier IV concedida à sede: tolerante a falhas. Bancos, governo e hospitais pagam 15% a mais nas propostas.');
      if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'build', 'Certificação Tier IV');
      return ok('Tier IV!');
    },
    /** Prêmio nas propostas (chamado ao gerar ofertas). */
    premium(state, type) { return state.endgame && state.endgame.tier4 && PREMIUM_TYPES.includes(type) ? 1.15 : 1; },

    /* ---------- Compra de concorrentes ---------- */
    price(state, id) {
      const s = DCT.sim.rivals.rival(state, id);
      return Math.round((s.mrr * 18 * (0.8 + s.rep / 250)) / 10000) * 10000;
    },
    buyBlock(state, id) {
      if (!api.unlocked(state)) return 'Compras de concorrentes liberam no nível 4.';
      const s = DCT.sim.rivals.rival(state, id);
      if (!s) return 'Empresa não encontrada.';
      if (s.acquired) return 'Já é sua.';
      if (DCT.sim.customers.mrr(state) < s.mrr * 0.8) return 'Os acionistas dela não vendem para uma empresa menor (sua receita precisa ser ao menos 80% da dela).';
      if (state.money < api.price(state, id)) return 'Saldo insuficiente (' + U.fmtMoney(api.price(state, id)) + ').';
      return null;
    },
    buy(state, id) {
      const why = api.buyBlock(state, id);
      if (why) return fail(why);
      const R = DCT.data.rivals[id], s = DCT.sim.rivals.rival(state, id), cost = api.price(state, id);
      DCT.sim.economy.expense(state, 'Aquisições', cost, { capex: true });
      s.acquired = state.time.hour;
      DCT.sim.customers.changeReputation(state, 2);
      DCT.sim.rivals.news(state, id, 'expansion', DCT.sim.company.name(state) + ' compra a ' + R.name + ' por ' + U.fmtMoney(cost) + '.');
      if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'build', 'Compra da ' + R.name);
      return ok(R.name + ' agora é sua.');
    },
    /** Receita líquida mensal das controladas. */
    subsidiaryIncome(state) {
      const L = DCT.sim.rivals.ensure(state);
      return U.sum(Object.values(L.list).filter((s) => s.acquired), (s) => s.mrr * MARGIN);
    },
    subsidiaries(state) {
      const L = DCT.sim.rivals.ensure(state);
      return Object.entries(L.list).filter(([, s]) => s.acquired).map(([id, s]) => ({ id, name: DCT.data.rivals[id].name, mrr: s.mrr, net: Math.round(s.mrr * MARGIN) }));
    },

    /* ---------- IPO ---------- */
    valuation(state) { return Math.round((DCT.sim.customers.mrr(state) + api.subsidiaryIncome(state)) * 12 * IPO_MULT * (0.7 + state.reputation / 160)); },
    ipoReqs(state) {
      const mrr = DCT.sim.customers.mrr(state);
      const two = DCT.sim.sites.list(state).length >= 2 || api.subsidiaries(state).length > 0;
      return [
        { text: 'Hyperscale Data Center (nível 4)', ok: state.level >= 4 },
        { text: 'Receita de ' + U.fmtMoney(IPO_MRR) + '/mês', ok: mrr >= IPO_MRR, value: U.fmtMoney(mrr) },
        { text: 'Reputação 80', ok: state.reputation >= 80, value: U.fmtNum(state.reputation) },
        { text: 'Dois data centers ou uma empresa comprada', ok: two },
      ];
    },
    goPublic(state) {
      const E = api.ensure(state);
      if (E.ipo) return fail('A empresa já é de capital aberto.');
      const miss = api.ipoReqs(state).find((r) => !r.ok);
      if (miss) return fail('Requisito pendente: ' + miss.text + '.');
      const val = api.valuation(state), raise = Math.round(val * IPO_STAKE);
      DCT.sim.economy.revenue(state, 'Abertura de capital', raise, { bonus: true });
      const mrr = DCT.sim.customers.mrr(state);
      E.ipo = { at: state.time.hour, val, price: 20, history: [{ h: state.time.hour, price: 20 }], qBase: mrr, qAt: state.time.hour, beats: 0, misses: 0 };
      DCT.sim.customers.changeReputation(state, 4);
      DCT.log(state, 'success', 'IPO na B3: ' + IPO_STAKE * 100 + '% da empresa vendidos por ' + U.fmtMoney(raise) + ' (avaliação de ' + U.fmtMoney(val) + '). Agora o mercado cobra ' + Q_TARGET * 100 + '% de crescimento por trimestre.');
      if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'build', 'Abertura de capital na B3');
      return ok('Toque do sino na B3!');
    },
    /** Fechamento do mês (na sede): controladas pagam; trimestre da bolsa. */
    monthly(state) {
      const inc = api.subsidiaryIncome(state);
      if (inc > 0) DCT.sim.economy.revenue(state, 'Empresas controladas', inc);
      const E = api.ensure(state), I = E.ipo;
      if (!I || state.time.hour - I.qAt < 3 * MONTH()) return;
      const mrr = DCT.sim.customers.mrr(state);
      const g = I.qBase > 0 ? mrr / I.qBase - 1 : 0;
      const beat = g >= Q_TARGET;
      const move = beat ? Math.min(0.35, 0.04 + (g - Q_TARGET) * 2) : -Math.min(0.4, 0.06 + (Q_TARGET - g) * 3);
      I.price = Math.max(1, Math.round(I.price * (1 + move) * 100) / 100);
      I.history.push({ h: state.time.hour, price: I.price, g });
      if (I.history.length > 40) I.history.shift();
      I.qBase = mrr; I.qAt = state.time.hour;
      if (beat) { I.beats++; DCT.sim.customers.changeReputation(state, 1); }
      else { I.misses++; DCT.sim.customers.changeReputation(state, -2); }
      DCT.log(state, beat ? 'success' : 'error', 'Resultado do trimestre: receita ' + (g >= 0 ? '+' : '') + U.fmtNum(g * 100, 1) + '% (meta ' + Q_TARGET * 100 + '%). Ação ' + (move >= 0 ? 'sobe ' : 'cai ') + U.fmtNum(Math.abs(move) * 100, 0) + '% para R$ ' + U.fmtNum(I.price, 2) + '.');
    },
  };
  return api;
})();
