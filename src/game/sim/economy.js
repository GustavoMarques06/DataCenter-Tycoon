/**
 * Economia: caixa, livro-razão mensal por categoria, despesas recorrentes,
 * fechamento de mês e insolvência.
 *
 * Investimentos (compra de equipamentos) são registrados à parte (capex),
 * para que o resultado operacional do mês reflita a operação.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.economy = (function () {
  const cfg = DCT.config;
  const U = DCT.util;

  const api = {
    /** Preço do kWh: tarifa + bandeira, com os descontos de tecnologia. */
    kwhPrice(state) { return (cfg.ENERGY_PRICE_KWH + DCT.sim.mods.add(state, 'energyAdd')) * DCT.sim.mods.mult(state, 'energyPrice') * DCT.sim.sites.powerMult(state); },
    revenue(state, category, amount, opts) {
      if (!(amount > 0)) return;
      state.money += amount;
      if (opts && opts.bonus) {
        state.finance.month.bonus = (state.finance.month.bonus || 0) + amount;
        return;
      }
      const m = state.finance.month.revenue;
      m[category] = (m[category] || 0) + amount;
    },

    expense(state, category, amount, opts) {
      if (!(amount > 0)) return;
      state.money -= amount;
      if (opts && opts.capex) {
        state.finance.month.capex += amount;
      } else {
        const m = state.finance.month.expense;
        m[category] = (m[category] || 0) + amount;
      }
    },

    monthTotals(state) {
      const m = state.finance.month;
      const revenue = U.sum(Object.values(m.revenue));
      const expense = U.sum(Object.values(m.expense));
      return { revenue, expense, capex: m.capex, bonus: m.bonus || 0, profit: revenue - expense };
    },

    /** Custo de energia da hora (somente quando alimentado pela concessionária). */
    hourly(state, snap) {
      if (state.power.mode !== 'utility') return;
      const kwh = snap.totalKW;
      state.finance.energyKWhMonth += kwh;
      api.expense(state, 'Energia elétrica', kwh * api.kwhPrice(state));
    },

    /** Despesas fixas e insolvência (um site só; com vários, o tick chama as partes). */
    daily(state) {
      api.dailyCosts(state);
      api.solvency(state);
    },

    /** Despesas fixas do site ativo, lançadas diariamente (1/30 do valor mensal). */
    dailyCosts(state) {
      const days = cfg.DAYS_PER_MONTH;
      api.expense(state, 'Aluguel', DCT.sim.progression.rent(state) / days);
      const payroll = DCT.sim.staff.payroll(state);
      if (payroll) api.expense(state, 'Folha de pagamento', payroll / days);
      api.expense(state, 'Internet', DCT.sim.network.monthlyCost(state) / days);
      const ddos = DCT.sim.security.monthlyCost(state);
      if (ddos) api.expense(state, 'Proteção Anti-DDoS', ddos / days);
      const ipCost = DCT.sim.dcim.monthlyIpCost(state);
      if (ipCost) api.expense(state, 'Blocos IPv4', ipCost / days);
      api.expense(state, 'Manutenção', (DCT.sim.infra.installedValue(state) * cfg.MAINTENANCE_RATE) / days);
      const subs = DCT.sim.hw.osMonthly(state);
      if (subs) api.expense(state, 'Licenças de software', subs / days);
    },

    /** Insolvência: dias seguidos com saldo negativo levam à falência. */
    solvency(state) {
      const f = state.finance;
      if (state.money < 0) {
        f.negativeDays++;
        const left = cfg.INSOLVENCY_DAYS - f.negativeDays;
        if (f.negativeDays === 1 || left === 10 || left === 3) {
          DCT.log(state, 'error', 'Saldo negativo! Regularize o caixa em ' + left + ' dia(s) ou a empresa irá à falência.');
        }
        if (left <= 0) {
          state.gameOver = true;
          DCT.log(state, 'error', 'FALÊNCIA: a empresa ficou ' + cfg.INSOLVENCY_DAYS + ' dias com saldo negativo.');
        }
      } else {
        f.negativeDays = 0;
      }
    },

    /** Estimativa de receitas e despesas mensais do site ativo. */
    estimateSite(state, snap) {
      const hours = cfg.HOURS_PER_DAY * cfg.DAYS_PER_MONTH;
      const revenue = DCT.sim.customers.siteMrr(state);
      const energy = snap.totalKW * hours * api.kwhPrice(state);
      const rent = DCT.sim.progression.rent(state);
      const payroll = DCT.sim.staff.payroll(state);
      const internet = DCT.sim.network.monthlyCost(state) + DCT.sim.dcim.monthlyIpCost(state) + DCT.sim.security.monthlyCost(state);
      const maintenance = DCT.sim.infra.installedValue(state) * cfg.MAINTENANCE_RATE;
      const licenses = DCT.sim.hw.osMonthly(state);
      const expenses = energy + rent + internet + maintenance + payroll + licenses;
      return { revenue, energy, rent, internet, maintenance, payroll, licenses, expenses, profit: revenue - expenses };
    },

    /** Estimativa de receitas e despesas mensais da empresa (todos os sites). */
    estimateMonthly(state, snap) {
      const S = DCT.sim.sites;
      const t = api.estimateSite(state, snap);
      for (const id of S.ids(state)) {
        if (id === S.active(state)) continue;
        const o = S.withSite(state, id, () => api.estimateSite(state, DCT.sim.snapshot(state)));
        for (const k of Object.keys(t)) t[k] += o[k];
      }
      return t;
    },

    /** Fecha o mês: registra no histórico e zera o livro-razão. */
    closeMonth(state, monthIndex) {
      const t = api.monthTotals(state);
      state.finance.history.push({
        monthIndex,
        revenue: Math.round(t.revenue),
        expense: Math.round(t.expense),
        capex: Math.round(t.capex),
        bonus: Math.round(t.bonus),
        profit: Math.round(t.profit),
        balance: Math.round(state.money),
        energyKWh: Math.round(state.finance.energyKWhMonth),
        detail: JSON.parse(JSON.stringify(state.finance.month)),
      });
      if (state.finance.history.length > 36) state.finance.history.shift();
      state.finance.month = { revenue: {}, expense: {}, capex: 0, bonus: 0 };
      state.finance.energyKWhMonth = 0;
      const lvl = t.profit >= 0 ? 'success' : 'warn';
      DCT.log(state, lvl, 'Fechamento de ' + U.monthLabel(monthIndex) + ': receita ' + U.fmtMoney(t.revenue) + ', despesas ' + U.fmtMoney(t.expense) + ', resultado operacional ' + U.fmtMoney(t.profit) + '.');
    },
  };
  return api;
})();
