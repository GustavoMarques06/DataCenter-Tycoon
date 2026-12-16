/**
 * Picos de demanda do calendário (compras de Natal, eleições, Copa do Mundo).
 * A Black Friday já é um evento próprio (DCT.sim.events), com ações e pacote.
 *
 * Durante um pico, os clientes dos segmentos afetados usam mais link (entra
 * na demanda do link via events.traffic: link estourado derruba o cliente) e
 * mais CPU. Para cada hora de pico, cada contrato afetado e no ar é avaliado:
 *   com folga (CPU sobrando no host)  cobra tráfego extra (0,2% da mensalidade por hora)
 *   sem folga                                          fica lento: perde 0,05 h (3 min) de disponibilidade
 * No fim do pico sai o balanço: passou liso dá reputação; engasgou tira.
 * O jogo avisa 3 dias antes.
 */
DCT.sim.peaks = (function () {
  const U = DCT.util;
  const PEAKS = [
    { id: 'natal', label: 'Compras de Natal', m: 12, d0: 15, d1: 23, types: { ecommerce: 1.8, small_biz: 1.3 }, desc: 'Varejo online em alta até a véspera' },
    { id: 'eleicoes', label: 'Eleições', m: 10, d0: 1, d1: 6, br: true, year: (y) => y % 2 === 0, types: { government: 3, corporate: 1.4 }, desc: 'Apuração e portais de notícias no limite' },
    { id: 'copa', label: 'Copa do Mundo', m: 6, d0: 11, d1: 30, year: (y) => (y - 2026) % 4 === 0, types: { corporate: 1.6, startup: 1.6, ecommerce: 1.4, ai_inference: 1.3 }, desc: 'Streaming, apostas e redes sociais em pico' },
  ];
  const EXTRA_FEE = 0.002; // fração da mensalidade por hora de pico atendida com folga
  const SLOW_LOSS = 0.05;  // horas de disponibilidade perdidas por hora de pico sem folga

  const D = () => DCT.config.DAYS_PER_MONTH;
  const brazil = (state) => (DCT.sim.weather ? DCT.sim.weather.city(state).country === 'BR' : true);
  const valid = (state, pk, year) => (!pk.br || brazil(state)) && (!pk.year || pk.year(year));
  /** Hora de início/fim de um pico num ano (índice de mês a partir do início do jogo). */
  function span(pk, year) {
    const mi = (year - DCT.config.START_YEAR) * 12 + (pk.m - 1);
    const h0 = (mi * D() + pk.d0 - 1) * 24, h1 = (mi * D() + pk.d1) * 24;
    return { h0, h1 };
  }

  const api = {
    PEAKS,
    /** Pico em andamento agora (ou null). */
    current(state) {
      const p = U.dateParts(state.time.hour);
      for (const pk of PEAKS) if (p.month === pk.m && p.day >= pk.d0 && p.day <= pk.d1 && valid(state, pk, p.year)) return pk;
      return null;
    },
    /** Próximos picos (até n), com a hora de início e fim. */
    upcoming(state, n = 3) {
      const out = [], h = state.time.hour, y0 = U.dateParts(h).year;
      for (let y = y0; y <= y0 + 4 && out.length < 12; y++) {
        for (const pk of PEAKS) {
          if (!valid(state, pk, y)) continue;
          const s = span(pk, y);
          if (s.h1 > h) out.push({ ...pk, ...s, active: s.h0 <= h });
        }
      }
      return out.sort((a, b) => a.h0 - b.h0).slice(0, n);
    },
    /** Multiplicador de demanda de um contrato agora. */
    multOf(pk, c) { return (pk && pk.types[c.type]) || 1; },
    /**
     * Prontidão do site para um pico: link necessário x contratado e hosts sem
     * CPU sobrando para os clientes afetados.
     */
    readiness(state, pk) {
      const plan = DCT.data.ispPlans[state.isp.plan] || { mbps: 0 };
      const linkNeed = U.sum(state.contracts, (c) => c.req.mbps * api.multOf(pk, c));
      const extra = {};
      let affected = 0;
      for (const c of state.contracts) {
        const m = api.multOf(pk, c);
        if (m <= 1) continue;
        affected++;
        extra[c.serverId] = (extra[c.serverId] || 0) + c.req.vcpu * (m - 1) * 0.5;
      }
      const short = [];
      for (const [sid, add] of Object.entries(extra)) {
        const d = DCT.sim.infra.deviceById(state, sid);
        if (!d) continue;
        const cap = DCT.sim.hw.specs(d).vcpu, used = DCT.sim.customers.serverUsage(state, sid).vcpu;
        if (used + add > cap) short.push(d.name);
      }
      return { affected, linkNeed: Math.round(linkNeed), linkCap: plan.mbps, linkOk: linkNeed <= plan.mbps, short, shortSet: new Set(short) };
    },
    ensure(state) {
      if (!state.peaks) state.peaks = { warned: {}, run: null, history: [] };
      return state.peaks;
    },
    /** Hora do site: avalia os contratos afetados (chamado em cada site). */
    siteHourly(state, snap) {
      const pk = api.current(state);
      if (!pk || !state.contracts.length) return;
      const P = api.ensure(state);
      const key = pk.id + U.dateParts(state.time.hour).year;
      if (!P.run || P.run.key !== key) P.run = { key, id: pk.id, label: pk.label, good: 0, bad: 0, fee: 0, start: state.time.hour };
      const R = api.readiness(state, pk);
      for (const c of state.contracts) {
        const m = api.multOf(pk, c);
        if (m <= 1) continue;
        const info = snap && snap.contracts[c.id];
        if (info && !info.up) continue; // fora do ar já conta como queda
        const srv = DCT.sim.infra.deviceById(state, c.serverId);
        if (!(srv && R.shortSet.has(srv.name))) {
          const fee = c.monthly * EXTRA_FEE * (m - 1);
          DCT.sim.economy.revenue(state, 'Tráfego de pico', fee);
          P.run.good++; P.run.fee += fee;
        } else {
          c.hoursUp = Math.max(0, c.hoursUp - SLOW_LOSS);
          P.run.bad++;
        }
      }
    },
    /** Hora da empresa: avisos antes do pico e balanço no fim. */
    hourly(state) {
      const P = api.ensure(state), h = state.time.hour;
      for (const u of api.upcoming(state, 4)) {
        const k = u.id + u.h0;
        if (!u.active && u.h0 - h <= 72 && !P.warned[k]) {
          P.warned[k] = true;
          const R = api.readiness(state, u);
          const tips = [];
          if (!R.linkOk) tips.push('o link vai precisar de ' + DCT.sim.dcim.fmtMbps(R.linkNeed) + ' (hoje ' + DCT.sim.dcim.fmtMbps(R.linkCap) + ')');
          if (R.short.length) tips.push(R.short.length + ' servidor(es) sem CPU sobrando: ' + R.short.slice(0, 3).join(', '));
          DCT.log(state, R.affected && tips.length ? 'warn' : 'info', u.label + ' em 3 dias: ' + u.desc.toLowerCase() + '.' + (R.affected ? (tips.length ? ' Atenção: ' + tips.join('; ') + '.' : ' Sua estrutura tem folga para os ' + R.affected + ' cliente(s) afetados.') : ''));
        }
      }
      // Fim do pico: balanço
      if (P.run && !api.current(state)) {
        const r = P.run; P.run = null;
        if (r.good + r.bad > 0) {
          const okRate = r.good / (r.good + r.bad);
          const rep = r.bad === 0 ? 2 : okRate < 0.5 ? -2 : 0;
          if (rep) DCT.sim.customers.changeReputation(state, rep);
          P.history.unshift({ id: r.id, label: r.label, at: h, good: r.good, bad: r.bad, fee: Math.round(r.fee), rep });
          P.history.length = Math.min(P.history.length, 12);
          DCT.log(state, r.bad === 0 ? 'success' : okRate < 0.5 ? 'error' : 'warn', r.label + ' encerrada: ' + (r.bad === 0 ? 'passou liso, ' : Math.round((1 - okRate) * 100) + '% das horas com lentidão, ') + U.fmtMoney(r.fee) + ' de tráfego extra' + (rep ? ', reputação ' + (rep > 0 ? '+' : '') + rep : '') + '.');
          if (r.bad === 0 && DCT.sim.achievements) DCT.sim.achievements.count(state, 'peakClean');
          if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'peak', r.label + ': ' + (r.bad === 0 ? 'passou liso' : 'teve lentidão') + ' (' + U.fmtMoney(r.fee) + ' de tráfego extra)');
        }
      }
    },
  };
  return api;
})();
