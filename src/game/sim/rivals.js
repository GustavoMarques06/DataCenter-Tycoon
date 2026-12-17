/**
 * Concorrência: empresas rivais disputam as propostas, levam clientes na
 * renovação ou depois de violações de SLA e têm seus próprios eventos
 * (apagão, guerra de preços, expansão), publicados como notícias do setor.
 *
 *  state.rivals = {
 *    list: { id: { rep, mrr, clients, outageUntil, promo, promoUntil, wonFromYou } },
 *    news: [{ h, rival, kind, text }], won, lost, poached, history: [{ m, player, <rival>: mrr }]
 *  }
 *  offer.bids = [{ rival, monthly }]  propostas dos concorrentes (o cliente compara com a sua)
 *
 * A decisão do cliente é um modelo de escolha: cada proposta vale
 *   reputação (e^((rep−50)/18)) × preço (e^(−4,5 × (preço/referência − 1))) × histórico de SLA
 * (a sua proposta tem peso 1,4: foi você quem o cliente procurou)
 * e a chance de cada empresa é o seu valor dividido pela soma de todos.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.rivals = (function () {
  const R = DCT.data.rivals;
  const U = DCT.util;
  const cfg = DCT.config;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg, extra) => Object.assign({ ok: false, msg }, extra || {});
  const DAY = () => cfg.HOURS_PER_DAY;
  const MONTH = () => cfg.HOURS_PER_DAY * cfg.DAYS_PER_MONTH;
  const NEWS_MAX = 30;
  const SNIPE_PER_DAY = 0.12;  // chance diária de o cliente fechar com um rival antes de você responder
  const EVENT_PER_DAY = 0.05;  // chance diária de um evento no mercado
  const YOU_BONUS = 1.4;       // o cliente pediu proposta a você: leva vantagem no empate

  const repScore = (rep) => Math.exp((rep - 50) / 18);
  const priceScore = (ratio) => Math.exp(-4.5 * (ratio - 1));

  const api = {
    LIMITS: { min: 0.6, max: 1.15 },

    initial() {
      const list = {};
      for (const [id, r] of Object.entries(R)) list[id] = { rep: r.rep, mrr: r.mrr, clients: r.clients, outageUntil: 0, promo: 0, promoUntil: 0, wonFromYou: 0 };
      return { list, news: [], won: 0, lost: 0, poached: 0, history: [] };
    },
    /** Garante a estrutura (saves antigos e rivais novos no catálogo). */
    ensure(state) {
      if (!state.rivals || !state.rivals.list) state.rivals = api.initial();
      const init = api.initial();
      for (const id of Object.keys(R)) if (!state.rivals.list[id]) state.rivals.list[id] = init.list[id];
      return state.rivals;
    },
    rival(state, id) { return api.ensure(state).list[id]; },
    inOutage(state, id) { return api.rival(state, id).outageUntil > state.time.hour; },
    /** Preço relativo atual (com promoção, se houver). */
    priceOf(state, id) {
      const s = api.rival(state, id);
      return R[id].price * (1 - (s.promoUntil > state.time.hour ? s.promo : 0));
    },

    /** Rivais que entram na concorrência por um tipo de cliente. */
    bidders(state, type) {
      return Object.keys(R).filter((id) => R[id].segments.includes(type) && !api.inOutage(state, id) && !api.rival(state, id).acquired);
    },
    /** Propostas dos rivais para uma oferta nova. */
    makeBids(state, offer, opts) {
      const skip = (opts && opts.skip) || null;
      const bids = [];
      // Até o primeiro contrato, ninguém disputa (a empresa nova ainda está se apresentando).
      if (!state.contracts.length && !state.stats.contractsCompleted) return bids;
      for (const id of api.bidders(state, offer.type)) {
        if (id === skip || !U.chance(R[id].bid)) continue;
        bids.push({ rival: id, monthly: Math.max(100, U.round(offer.monthly * api.priceOf(state, id) * U.rand(0.95, 1.04), 50)) });
      }
      return bids;
    },

    /** Valor de cada proposta para o cliente: { you, rivals: [{ rival, monthly, score }] }. */
    scores(state, offer, monthly) {
      const ref = offer.monthly;
      const you = YOU_BONUS * DCT.sim.research.bidBonus(state, offer.type) * DCT.sim.bgp.winMult(state, offer.type) * repScore(state.reputation) * priceScore(monthly / ref);
      const rivals = (offer.bids || []).map((b) => ({ ...b, score: repScore(api.rival(state, b.rival).rep) * priceScore(b.monthly / ref) * R[b.rival].quality }));
      return { you, rivals };
    },
    /** Chance de o cliente fechar com você pelo preço informado. */
    winChance(state, offer, monthly) {
      if (!offer.bids || !offer.bids.length) return 1;
      const s = api.scores(state, offer, monthly == null ? offer.monthly : monthly);
      return U.clamp(s.you / (s.you + U.sum(s.rivals, (r) => r.score)), 0.02, 0.98);
    },
    /** Preço que dá a chance pedida (busca binária no intervalo permitido). */
    priceFor(state, offer, target) {
      let lo = offer.monthly * api.LIMITS.min, hi = offer.monthly * api.LIMITS.max;
      const floor50 = (v) => Math.max(Math.ceil(offer.monthly * api.LIMITS.min / 50) * 50, Math.floor(v / 50) * 50);
      if (api.winChance(state, offer, hi) >= target) return floor50(hi);
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (api.winChance(state, offer, mid) >= target) lo = mid; else hi = mid;
      }
      return floor50(lo);
    },

    /** Rival que leva o cliente quando você perde (sorteio pelo valor da proposta). */
    pickWinner(state, offer) {
      const s = api.scores(state, offer, offer.monthly);
      return s.rivals.length ? U.pickWeighted(s.rivals, (r) => r.score) : null;
    },
    /** Rival leva um cliente: soma a receita e registra. */
    gain(state, id, monthly, fromYou) {
      const s = api.rival(state, id);
      s.mrr += monthly;
      s.clients++;
      if (fromYou) s.wonFromYou++;
    },

    /**
     * Envia a sua proposta pelo preço escolhido. O cliente decide na hora:
     * se fechar com você, o contrato é assinado no servidor escolhido.
     */
    propose(state, offerId, serverId, monthly) {
      const C = DCT.sim.customers;
      const o = state.offers.find((x) => x.id === offerId);
      if (!o) return fail('Oferta não encontrada ou expirada.');
      monthly = U.round(Number(monthly) || o.monthly, 50);
      if (monthly < o.monthly * api.LIMITS.min || monthly > o.monthly * api.LIMITS.max + 1) return fail('Preço fora da faixa que o cliente aceita discutir.');
      const v = C.canAccept(state, o, serverId);
      if (!v.ok) return v;
      const rivals = (o.bids || []).length;
      const chance = api.winChance(state, o, monthly);
      const list = api.ensure(state);
      if (!rivals || U.chance(chance)) {
        const ref = o.monthly;
        o.monthly = monthly;
        const r = C.accept(state, offerId, serverId);
        if (r.ok && rivals) {
          list.won++;
          DCT.log(state, 'success', o.client + ' escolheu você contra ' + o.bids.map((b) => R[b.rival].name).join(' e ') + (monthly < ref ? ' (desconto de ' + U.fmtPct((1 - monthly / ref) * 100, 0) + ')' : '') + '.');
        }
        return r.ok ? ok(r.msg + (rivals ? ' Você venceu a concorrência.' : ''), { id: r.id, won: true }) : r;
      }
      const w = api.pickWinner(state, o);
      state.offers.splice(state.offers.indexOf(o), 1);
      list.lost++;
      api.gain(state, w.rival, w.monthly, true);
      const msg = o.client + ' fechou com ' + R[w.rival].name + ' por ' + U.fmtMoney(w.monthly) + '/mês (sua proposta: ' + U.fmtMoney(monthly) + ').';
      DCT.log(state, 'warn', 'Concorrência perdida: ' + msg);
      return fail('Perdeu: ' + msg, { lost: true });
    },

    /** Chance de renovar no fim do prazo. */
    renewChance(state, c) {
      let p = c.breaches === 0 ? 0.85 : 0.3;
      const cheaper = api.bidders(state, c.type).some((id) => api.priceOf(state, id) < 0.95);
      if (cheaper) p -= 0.1;
      p += (state.reputation - 60) / 400 + DCT.sim.mods.add(state, 'renew');
      if (c.audit === 'ok') p += 0.1;
      else if (c.audit === 'fail') p -= 0.2;
      return U.clamp(p, 0.05, 0.95);
    },
    /** Rival que recebe um cliente que saiu (ou null, se ninguém atende o segmento). */
    takerFor(state, type) {
      const ids = api.bidders(state, type);
      return ids.length ? U.pickWeighted(ids, (id) => repScore(api.rival(state, id).rep) / api.priceOf(state, id)) : null;
    },
    /** Depois de uma violação de SLA, o cliente pode rescindir e ir para um rival. Retorna o rival ou null. */
    poachAfterBreach(state, c, diff) {
      const id = api.takerFor(state, c.type);
      if (!id || !U.chance(diff > 1.5 ? 0.25 : diff > 0.5 ? 0.1 : 0.04)) return null;
      api.ensure(state).poached++;
      api.gain(state, id, c.monthly, true);
      return id;
    },

    // ---------- Notícias e ciclo ----------
    news(state, rival, kind, text) {
      const L = api.ensure(state);
      L.news.unshift({ h: state.time.hour, rival, kind, text });
      if (L.news.length > NEWS_MAX) L.news.length = NEWS_MAX;
      DCT.log(state, 'info', 'Mercado: ' + text);
    },
    /** Evento aleatório no mercado. */
    event(state, kind, id) {
      const L = api.ensure(state);
      const h = state.time.hour;
      const ids = Object.keys(R).filter((x) => !L.list[x].acquired); // empresas compradas saem do noticiário
      if (!id && !ids.length) return null;
      id = id || U.pick(ids);
      const r = R[id], s = L.list[id];
      kind = kind || U.pickWeighted(['outage', 'promo', 'expansion', 'award'], (k) => ({ outage: 3, promo: 3, expansion: 2, award: 2 }[k]));
      if (kind === 'outage') {
        const hours = U.randInt(36, 96);
        s.outageUntil = h + hours;
        s.rep = U.clamp(s.rep - U.randInt(5, 10), 5, 100);
        api.news(state, id, 'outage', r.name + ' sofreu um apagão de ' + U.fmtDuration(hours) + ': clientes insatisfeitos procuram outro fornecedor.');
        // Um cliente do rival vem pedir proposta, sem a concorrência dele.
        if (state.offers.length < cfg.MAX_OFFERS + 1) {
          const types = r.segments.filter((t) => DCT.sim.progression.allowed(state, 'client', t) && DCT.data.clientTypes[t].minRep <= state.reputation);
          const type = types.length ? U.pick(types) : null;
          if (type) {
            const o = DCT.sim.customers.generateOffer(state, type, { skipRival: id });
            o.from = id;
            state.offers.push(o);
            DCT.log(state, 'info', 'Nova oferta: ' + o.client + ', cliente da ' + r.name + ', quer migrar — ' + U.fmtMoney(o.monthly) + '/mês.');
          }
        }
      } else if (kind === 'promo') {
        s.promo = U.pick([0.08, 0.1, 0.12]);
        s.promoUntil = h + U.randInt(20, 40) * DAY();
        api.news(state, id, 'promo', r.name + ' lançou uma promoção: preços ' + U.fmtPct(s.promo * 100, 0) + ' menores por ' + Math.round((s.promoUntil - h) / DAY()) + ' dias.');
      } else if (kind === 'expansion') {
        s.mrr = Math.round(s.mrr * 1.08);
        api.news(state, id, 'expansion', r.name + ' inaugurou uma nova sala e vai disputar mais clientes.');
      } else {
        s.rep = U.clamp(s.rep + U.randInt(3, 6), 5, 100);
        api.news(state, id, 'award', r.name + ' ganhou um prêmio do setor e sua reputação subiu.');
      }
      return kind;
    },

    daily(state) {
      const L = api.ensure(state);
      const h = state.time.hour;
      // Clientes que fecham com um rival antes de você responder.
      for (const o of state.offers.slice()) {
        if (!o.bids || !o.bids.length || !U.chance(SNIPE_PER_DAY)) continue;
        const w = api.pickWinner(state, o);
        state.offers.splice(state.offers.indexOf(o), 1);
        api.gain(state, w.rival, w.monthly, false);
        DCT.log(state, 'warn', o.client + ' não esperou: fechou com ' + R[w.rival].name + ' por ' + U.fmtMoney(w.monthly) + '/mês.');
      }
      // Reputação volta aos poucos ao normal da empresa; promoções acabam.
      for (const [id, s] of Object.entries(L.list)) {
        s.rep += (R[id].rep - s.rep) * 0.02;
        if (s.promoUntil && s.promoUntil <= h) { s.promo = 0; s.promoUntil = 0; }
      }
      if (U.chance(EVENT_PER_DAY)) api.event(state);
    },
    monthly(state) {
      const L = api.ensure(state);
      const m = Math.round(state.time.hour / MONTH());
      for (const [id, s] of Object.entries(L.list)) s.mrr = Math.round(s.mrr * (1 + R[id].growth + U.rand(-0.01, 0.01)));
      const row = { m, player: DCT.sim.customers.mrr(state) };
      for (const [id, s] of Object.entries(L.list)) row[id] = s.mrr;
      L.history.push(row);
      if (L.history.length > 24) L.history.shift();
    },

    /** Fatia de cada empresa na receita do mercado regional. */
    shares(state) {
      const L = api.ensure(state);
      // empresas compradas entram na sua fatia
      const player = DCT.sim.customers.mrr(state) + U.sum(Object.values(L.list).filter((s) => s.acquired), (s) => s.mrr);
      const rows = [{ id: 'player', name: DCT.sim.company.name(state), mrr: player, color: DCT.sim.company.color(state) }]
        .concat(Object.entries(L.list).filter(([, s]) => !s.acquired).map(([id, s]) => ({ id, name: R[id].name, mrr: s.mrr, color: R[id].color })));
      const total = U.sum(rows, (r) => r.mrr) || 1;
      for (const r of rows) r.share = r.mrr / total;
      return { rows, total, player: player / total, rank: rows.slice().sort((a, b) => b.mrr - a.mrr).findIndex((r) => r.id === 'player') + 1 };
    },
  };
  return api;
})();
