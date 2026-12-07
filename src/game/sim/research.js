/**
 * Pesquisa e tecnologia: um projeto por vez, pago no início e concluído após
 * os dias de implantação. Os efeitos são lidos pelos outros módulos via
 * mult/add/flag (ver DCT.data.research).
 *
 *  state.research = { done: [id], current: { id, startedAt, endsAt } | null }
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.research = (function () {
  const T = DCT.data.research;
  const U = DCT.util;
  const cfg = DCT.config;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });

  const api = {
    initial() { return { done: [], current: null }; },
    ensure(state) {
      if (!state.research || !Array.isArray(state.research.done)) state.research = api.initial();
      return state.research;
    },
    has(state, id) { return api.ensure(state).done.includes(id); },
    /** Produto dos multiplicadores das tecnologias concluídas. */
    mult(state, key, skip) {
      let x = 1;
      for (const id of api.ensure(state).done) { if (skip && skip.includes(id)) continue; const v = T[id] && T[id].effects[key]; if (typeof v === 'number') x *= v; }
      return x;
    },
    add(state, key) {
      let x = 0;
      for (const id of api.ensure(state).done) { const v = T[id] && T[id].effects[key]; if (typeof v === 'number') x += v; }
      return x;
    },
    flag(state, key) { return api.ensure(state).done.some((id) => T[id] && T[id].effects[key]); },
    /** Peso extra da sua proposta para um tipo de cliente. */
    bidBonus(state, type) {
      let x = 1;
      for (const id of api.ensure(state).done) { const b = T[id] && T[id].effects.bid; if (b && b.segs.includes(type)) x *= b.x; }
      return x;
    },
    /** Tecnologia que libera um equipamento (ou null, se ele não depende de pesquisa). */
    unlockerOf(modelId) {
      for (const [id, t] of Object.entries(T)) if ((t.effects.unlock || []).includes(modelId)) return id;
      return null;
    },
    /** Equipamento ainda bloqueado por pesquisa: retorna a tecnologia que falta. */
    lockedBy(state, modelId) {
      const id = api.unlockerOf(modelId);
      return id && !api.has(state, id) ? id : null;
    },

    /** Situação de uma tecnologia: done | active | available | locked, com o motivo. */
    status(state, id) {
      const R = api.ensure(state), t = T[id];
      if (R.done.includes(id)) return { state: 'done' };
      if (R.current && R.current.id === id) return { state: 'active', progress: U.clamp((state.time.hour - R.current.startedAt) / Math.max(1, R.current.endsAt - R.current.startedAt), 0, 1), left: R.current.endsAt - state.time.hour };
      const missing = t.needs.filter((n) => !R.done.includes(n));
      if (missing.length) return { state: 'locked', reason: 'Requer ' + missing.map((n) => T[n].name).join(' e ') };
      if ((state.level || 1) < t.level) return { state: 'locked', reason: 'Requer nível ' + t.level + ' (' + DCT.data.levels[t.level - 1].name + ')' };
      return { state: 'available' };
    },

    start(state, id) {
      const t = T[id];
      if (!t) return fail('Tecnologia desconhecida.');
      const R = api.ensure(state);
      if (R.current) return fail('Já há um projeto em andamento: ' + T[R.current.id].name + '.');
      const st = api.status(state, id);
      if (st.state === 'done') return fail(t.name + ' já foi implantada.');
      if (st.state === 'locked') return fail(st.reason + '.');
      if (state.money < t.cost) return fail('Saldo insuficiente: o projeto custa ' + U.fmtMoney(t.cost) + '.');
      DCT.sim.economy.expense(state, 'Projetos', t.cost, { capex: true });
      const h = state.time.hour;
      R.current = { id, startedAt: h, endsAt: h + t.days * cfg.HOURS_PER_DAY };
      DCT.log(state, 'info', 'Projeto iniciado: ' + t.name + ' (' + U.fmtMoney(t.cost) + ', ' + t.days + ' dias).');
      return ok('Projeto ' + t.name + ' iniciado.');
    },
    /** Cancela o projeto em andamento, devolvendo metade do valor. */
    cancel(state) {
      const R = api.ensure(state);
      if (!R.current) return fail('Nenhum projeto em andamento.');
      const t = T[R.current.id];
      const back = Math.round(t.cost / 2);
      state.money += back;
      state.finance.month.capex -= back;
      R.current = null;
      DCT.log(state, 'warn', 'Projeto cancelado: ' + t.name + ' (metade do valor recuperada, ' + U.fmtMoney(back) + ').');
      return ok('Projeto cancelado.');
    },
    complete(state, id) {
      const R = api.ensure(state), t = T[id];
      if (!R.done.includes(id)) R.done.push(id);
      if (R.current && R.current.id === id) R.current = null;
      if (t.effects.rep) DCT.sim.customers.changeReputation(state, t.effects.rep);
      DCT.log(state, 'success', 'Tecnologia implantada: ' + t.name + ' — ' + t.summary.join('; ') + '.');
    },
    tick(state) {
      const R = api.ensure(state);
      if (R.current && state.time.hour >= R.current.endsAt) api.complete(state, R.current.id);
    },
  };
  return api;
})();
