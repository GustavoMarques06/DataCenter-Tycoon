/**
 * Halls: salas extras no mesmo prédio (state.room.halls).
 *
 * A sala principal ocupa as colunas 0..baseW-1. Cada hall novo é construído à
 * direita, separado por uma parede (uma coluna inteira) com uma porta de duas
 * posições no meio. Cada hall é um ambiente térmico próprio: o calor de um
 * rack não esquenta o hall vizinho e o ar-condicionado só refrigera o hall
 * onde está. A obra traz mais área, mais energia de entrada e mais aluguel.
 *   nível 2: até 1 hall · nível 3: até 2 · nível 4: até 3
 *
 * Tipos de hall:
 *   padrão  área, energia e refrigeração normais
 *   IA      obra 60% mais cara, 2,5× a energia de entrada e piso de alta
 *           densidade: a refrigeração rende 20% mais dentro dele
 * Hall dedicado (nível 3+): um banco, órgão público ou laboratório de IA aluga o
 * hall inteiro e traz os próprios racks. Exige o hall vazio, gerador e nobreak
 * no site. Paga por kW reservado; se a energia de TI cair, há multa por hora.
 */
DCT.sim.halls = (function () {
  const U = DCT.util;
  const LV = () => DCT.data.levels;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const NAMES = ['B', 'C', 'D', 'E'];
  const COST = { 2: 90000, 3: 320000, 4: 1400000 };
  const KINDS = { padrao: { label: 'Padrão', cost: 1, supply: 1, rent: 1, cool: 1 }, ia: { label: 'IA (alta densidade)', cost: 1.6, supply: 2.5, rent: 1.3, cool: 1.2 } };
  const LEASE_PER_KW = 450; // R$ por kW reservado por mês
  const LEASE_TYPES = ['bank', 'government', 'ai_training'];
  const hashS = (x) => { let h = 2166136261; for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

  const api = {
    KINDS,
    list(state) { return (state.room && state.room.halls) || []; },
    baseW(state) { return state.room.baseW != null ? state.room.baseW : state.room.width; },
    max(state) { return Math.max(0, (state.level || 1) - 1); },
    /** Parede/porta entre halls no tile (x, y): 'wall', 'door' ou null. */
    wallAt(state, x, y) {
      for (const h of api.list(state)) {
        if (x === h.x0 - 1) return y === h.doorY || y === h.doorY + 1 ? 'door' : 'wall';
      }
      return null;
    },
    /** Índice do hall da coluna x (0 = sala principal; parede conta como o hall da direita). */
    hallOf(state, x) {
      const hs = api.list(state);
      let k = 0;
      for (let i = 0; i < hs.length; i++) if (x >= hs[i].x0 - 1) k = i + 1;
      return k;
    },
    /** Nome do hall da coluna x. */
    nameAt(state, x) { const k = api.hallOf(state, x); return k ? api.list(state)[k - 1].name : 'Hall A'; },
    spec(state, kind = 'padrao') {
      const L = LV()[Math.max(0, (state.level || 1) - 1)], K = KINDS[kind] || KINDS.padrao;
      return { kind, w: Math.max(8, Math.round(L.room.w * 0.5)), cost: Math.round((COST[state.level] || 0) * K.cost), rent: Math.round(L.rent * 0.4 * K.rent), supplyKW: Math.round(L.supplyKW * 0.4 * K.supply) };
    },
    /** Hall (objeto) da coluna x, ou null na sala principal. */
    hallAt(state, x) { const k = api.hallOf(state, x); return k ? api.list(state)[k - 1] : null; },
    /** Fator da refrigeração dentro do hall k (0 = sala principal). */
    coolFactor(state, k) { const h = k ? api.list(state)[k - 1] : null; return h ? (KINDS[h.kind] || KINDS.padrao).cool : 1; },
    /** kW reservados para clientes que alugaram halls inteiros. */
    leasedKW(state) { return U.sum(api.list(state), (h) => (h.lease ? h.lease.kW : 0)); },

    /* ---------- Hall dedicado (aluguel do hall inteiro) ---------- */
    /** Proposta de aluguel para um hall (determinística por hall e nível). */
    leaseOffer(state, h) {
      const type = LEASE_TYPES[hashS(h.name + state.level) % LEASE_TYPES.length];
      const names = DCT.data.clientNames[type] || ['Cliente'];
      const client = names[hashS(h.name + 'c' + state.level) % names.length];
      const kW = Math.round(h.supplyKW * 0.7);
      return { type, client, kW, monthly: Math.round(kW * LEASE_PER_KW * (type === 'bank' ? 1.1 : 1) / 100) * 100, months: 12 };
    },
    leaseBlock(state, h) {
      if (DCT.sim.sites && DCT.sim.sites.active(state) !== 'hq') return 'Só na sede.';
      if ((state.level || 1) < 3) return 'Clientes que alugam um hall inteiro exigem perímetro de segurança (nível 3).';
      if (h.lease) return 'Hall já alugado.';
      if (state.floor.some((f) => f.x >= h.x0 && f.x < h.x0 + h.w)) return 'O hall precisa estar vazio: o cliente traz os próprios racks.';
      if (!DCT.sim.infra.floorOf(state, 'generator').length) return 'O cliente exige gerador no site.';
      if (!DCT.sim.infra.floorOf(state, 'ups').length) return 'O cliente exige nobreak no site.';
      return null;
    },
    lease(state, name) {
      const h = api.list(state).find((x) => x.name === name);
      if (!h) return fail('Hall não encontrado.');
      const why = api.leaseBlock(state, h);
      if (why) return fail(why);
      const o = api.leaseOffer(state, h);
      h.lease = { ...o, since: state.time.hour, monthsLeft: o.months, downH: 0 };
      DCT.log(state, 'success', name + ' alugado para ' + o.client + ': ' + U.fmtNum(o.kW) + ' kW reservados, ' + U.fmtMoney(o.monthly) + '/mês por ' + o.months + ' meses.');
      if (DCT.sim.achievements) { DCT.sim.achievements.count(state, 'lease'); DCT.sim.achievements.note(state, 'lease', name + ' alugado para ' + o.client); }
      return ok(name + ' alugado para ' + o.client + '.');
    },
    endLease(state, name) {
      const h = api.list(state).find((x) => x.name === name);
      if (!h || !h.lease) return fail('Este hall não está alugado.');
      const fine = h.lease.monthly * Math.min(3, h.lease.monthsLeft);
      DCT.sim.economy.expense(state, 'Multas de SLA', fine);
      DCT.sim.customers.changeReputation(state, -3);
      DCT.log(state, 'warn', 'Contrato do ' + name + ' encerrado antes do prazo: multa de ' + U.fmtMoney(fine) + ' paga a ' + h.lease.client + '.');
      h.lease = null;
      return ok(name + ' liberado.');
    },
    /** Hora do site: cobrança, energia do cliente e fim do contrato. */
    hourly(state, day, month) {
      for (const h of api.list(state)) {
        const L = h.lease;
        if (!L) continue;
        if (!state.power.itPowered) {
          L.downH++;
          const fine = L.monthly * 0.05;
          DCT.sim.economy.expense(state, 'Multas de SLA', fine);
          if (L.downH === 1 || L.downH % 6 === 0) DCT.log(state, 'error', h.name + ' (' + L.client + ') sem energia: multa de ' + U.fmtMoney(fine) + ' por hora.');
        }
        if (day) DCT.sim.economy.revenue(state, 'Aluguel de halls', L.monthly / DCT.config.DAYS_PER_MONTH);
        if (month && --L.monthsLeft <= 0) {
          const good = L.downH < 2;
          if (good) DCT.sim.customers.changeReputation(state, 2);
          DCT.log(state, good ? 'success' : 'info', 'Contrato do ' + h.name + ' com ' + L.client + ' terminou' + (good ? ' sem quedas: reputação +2.' : '.') + ' O hall está livre de novo.');
          h.lease = null;
        }
      }
    },
    rent(state) { return U.sum(api.list(state), (h) => h.rent || 0); },
    block(state, kind = 'padrao') {
      if (DCT.sim.sites && DCT.sim.sites.active(state) !== 'hq') return 'Halls novos só na sede.';
      if ((state.level || 1) < 2) return 'Novos halls liberam no nível 2.';
      if (api.list(state).length >= api.max(state)) return 'Limite de halls do nível atual (' + api.max(state) + '). Expanda a instalação para construir mais.';
      const s = api.spec(state, kind);
      if (state.money < s.cost) return 'Saldo insuficiente para a obra (' + U.fmtMoney(s.cost) + ').';
      return null;
    },
    /** Obra de um novo hall à direita do último. */
    add(state, kind = 'padrao') {
      const why = api.block(state, kind);
      if (why) return fail(why);
      const s = api.spec(state, kind);
      const R = state.room;
      if (R.baseW == null) R.baseW = R.width;
      if (!R.halls) R.halls = [];
      const x0 = R.width + 1;
      const name = 'Hall ' + NAMES[R.halls.length];
      R.halls.push({ x0, w: s.w, name, kind, doorY: Math.floor(R.height / 2) - 1, rent: s.rent, supplyKW: s.supplyKW, at: state.time.hour });
      R.width = x0 + s.w;
      R.baseSupplyKW += s.supplyKW;
      DCT.sim.economy.expense(state, 'Obras e expansão', s.cost, { capex: true });
      DCT.log(state, 'success', name + (kind === 'ia' ? ' (IA)' : '') + ' pronto: mais ' + s.w + '×' + R.height + ' posições, ' + U.fmtNum(s.supplyKW) + ' kW de entrada e ' + U.fmtMoney(s.rent) + '/mês de aluguel.');
      if (DCT.sim.progression.inaugurate) DCT.sim.progression.inaugurate(state, name);
      return ok(name + ' inaugurado!');
    },
    /**
     * A sala principal cresceu (expansão de nível): empurra os halls e tudo o
     * que estiver neles para a direita.
     */
    resizeBase(state, w, h) {
      const R = state.room;
      const hs = api.list(state);
      if (!hs.length) { R.width = Math.max(R.width, w); R.height = Math.max(R.height, h); return; }
      const old = api.baseW(state);
      const nw = Math.max(old, w), d = nw - old;
      if (d > 0) {
        for (const f of state.floor) if (f.x >= old) f.x += d;
        for (const hl of hs) hl.x0 += d;
      }
      R.baseW = nw;
      R.width += d;
      R.height = Math.max(R.height, h);
    },
  };
  return api;
})();
