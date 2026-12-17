/**
 * Visitas guiadas de clientes (state.visits).
 *
 * De tempos em tempos um cliente com proposta em aberto pede para conhecer o
 * data center; o jogador também pode convidar um cliente pela tela de
 * contratos. A visita acontece em horário comercial e o cliente avalia a sala
 * naquele momento: chamados abertos, equipamento em falha, sala quente e
 * ninguém para receber pesam contra; redundância, nível da instalação e uma
 * sala bem cuidada pesam a favor.
 *   encantado (≥ 75)    reputação +2, proposta 8% maior e mais 2 dias para aceitar
 *   satisfeito (55-74)  reputação +1, mais 1 dia para aceitar
 *   decepcionado (< 55) reputação −2 e o cliente retira a proposta
 */
DCT.sim.visits = (function () {
  const U = DCT.util;
  const EQ = DCT.data.equipment;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const INVITE_COST = 1500; // café, almoço e brindes
  const GAP_MIN = 72, GAP_MAX = 144; // visitas espontâneas: a cada 3 a 6 dias
  const OPEN_H = 9, CLOSE_H = 17;

  const hod = (h) => ((h % 24) + 24) % 24;
  /** Próxima hora cheia em horário comercial a partir de h. */
  function nextBusinessHour(h) {
    let x = Math.ceil(h);
    for (let i = 0; i < 48; i++, x++) if (hod(x) >= OPEN_H && hod(x) < CLOSE_H) return x;
    return Math.ceil(h);
  }

  /** Visitas boas ajudam a reputação, mas no máximo 3 pontos por mês (senão viram fábrica de reputação). */
  const REP_CAP = 3;
  function repGain(state, V, n) {
    const m = Math.floor(state.time.hour / (DCT.config.HOURS_PER_DAY * DCT.config.DAYS_PER_MONTH));
    if (V.repMonth !== m) { V.repMonth = m; V.repGot = 0; }
    const g = Math.max(0, Math.min(n, REP_CAP - V.repGot));
    if (g) { V.repGot += g; DCT.sim.customers.changeReputation(state, g); }
  }
  const api = {
    INVITE_COST,
    ensure(state) {
      if (!state.visits) state.visits = { nextAt: state.time.hour + GAP_MIN, pending: null, last: null, seq: 0, history: [] };
      return state.visits;
    },

    /** O que o cliente vê na sala agora: nota de 0 a 100 e os motivos. */
    evaluate(state) {
      const notes = [];
      let score = 60;
      const add = (d, txt) => { if (!d) return; score += d; notes.push({ d, txt }); };
      const cat = (f) => EQ[f.model].category;
      const open = state.incidents.filter((i) => i.status !== 'resolved');
      const fires = open.filter((i) => i.kind === 'fire').length;
      if (fires) add(-25, 'Cheiro de queimado e sala recém-evacuada');
      if (open.length - fires) add(-Math.min(30, (open.length - fires) * 8), (open.length - fires) + ' chamado(s) aberto(s) durante a visita');
      const broken = state.floor.filter((f) => f.status === 'failed' || f.status === 'repairing').length;
      if (broken) add(-Math.min(18, broken * 6), broken + ' equipamento(s) parado(s) com giroflex ligado');
      const temp = state.thermal.roomTemp;
      if (temp > 27) add(-10, 'Sala quente (' + temp.toFixed(1) + ' °C)');
      else if (temp <= 24) add(4, 'Sala fria e estável');
      if (state.power.mode !== 'utility') add(-4, 'Visita durante falta de energia');
      const gens = state.floor.filter((f) => cat(f) === 'generator').length;
      if (gens) add(Math.min(10, 6 + gens * 2), 'Pátio com ' + gens + ' gerador(es) a diesel');
      if (state.floor.some((f) => cat(f) === 'ups')) add(5, 'Nobreaks para segurar a carga');
      if (state.isp && state.isp.redundant) add(5, 'Dois links de internet');
      const lvl = Math.max(1, Math.min(4, state.level || 1));
      if (lvl > 1) add((lvl - 1) * 4, 'Instalação ' + DCT.data.levels[lvl - 1].name);
      if (DCT.sim.research.has(state, 'containment')) add(3, 'Corredores confinados');
      const style = state.company && state.company.roomStyle;
      if (style === 'hospital') add(4, 'Sala impecável, toda branca');
      else if (style === 'led') add(5, 'Visual de impacto com LED');
      else if (style === 'industrial') add(2, 'Visual industrial bem cuidado');
      const posts = (state.staff && state.staff.posts) || [];
      const duty = posts.filter((p) => DCT.sim.staff.onDuty(state, p)).length;
      if (duty) add(Math.min(6, 2 + duty), duty + ' pessoa(s) da equipe no turno');
      else add(-4, 'Ninguém da equipe para receber o cliente');
      score = Math.round(U.clamp(score, 0, 100));
      return { score, notes };
    },

    verdict(score) { return score >= 75 ? 'encantado' : score >= 55 ? 'satisfeito' : 'decepcionado'; },

    /** Convida o cliente de uma proposta para conhecer a sala na próxima hora comercial. */
    canInvite(state, offerId) {
      const V = api.ensure(state);
      const o = state.offers.find((x) => x.id === offerId);
      if (!o) return fail('Proposta não encontrada.');
      if (V.pending) return fail('Já existe uma visita marcada (' + V.pending.client + ').');
      if ((o.visited || 0) > 0) return fail(o.client + ' já visitou o data center.');
      if (!state.floor.some((f) => EQ[f.model].category === 'rack')) return fail('Monte pelo menos um rack antes de receber visitas.');
      if (state.money < INVITE_COST) return fail('Sem dinheiro para receber a visita.');
      return ok('');
    },
    invite(state, offerId) {
      const c = api.canInvite(state, offerId);
      if (!c.ok) return c;
      const V = api.ensure(state);
      const o = state.offers.find((x) => x.id === offerId);
      const at = nextBusinessHour(state.time.hour + 1);
      V.pending = { offerId: o.id, client: o.client, at, invited: true };
      DCT.sim.economy.expense(state, 'Visitas de clientes', INVITE_COST);
      const day = Math.floor(at / 24) - Math.floor(state.time.hour / 24);
      DCT.log(state, 'info', 'Visita de ' + o.client + ' marcada para ' + (day ? day === 1 ? 'amanhã' : 'daqui a ' + day + ' dias' : 'hoje') + ' às ' + hod(at) + 'h.');
      return ok('Visita marcada para às ' + hod(at) + 'h.', { at });
    },

    /** Faz a visita agora: avalia a sala e aplica o resultado. */
    run(state, offerId) {
      const V = api.ensure(state);
      const o = offerId ? state.offers.find((x) => x.id === offerId) : null;
      if (!o) return null;
      const { score, notes } = api.evaluate(state);
      const verdict = api.verdict(score);
      const posts = ((state.staff && state.staff.posts) || []).filter((p) => DCT.sim.staff.onDuty(state, p));
      const guide = posts.length ? (posts[0].names && posts[0].names[0]) || 'Equipe' : 'Comercial';
      o.visited = (o.visited || 0) + 1;
      let effect;
      if (verdict === 'encantado') {
        o.monthly = Math.round(o.monthly * 1.08);
        o.expiresAt += 48;
        repGain(state, V, 2);
        effect = 'proposta subiu 8% e ganhou mais 2 dias';
      } else if (verdict === 'satisfeito') {
        o.expiresAt += 24;
        repGain(state, V, 1);
        effect = 'mais 1 dia para fechar';
      } else {
        state.offers = state.offers.filter((x) => x !== o);
        DCT.sim.customers.changeReputation(state, -2);
        effect = 'o cliente retirou a proposta';
      }
      V.seq = (V.seq || 0) + 1;
      const site = DCT.sim.sites && DCT.sim.sites.active ? DCT.sim.sites.active(state) : 'hq';
      const rec = { id: V.seq, at: state.time.hour, client: o.client, offerId: o.id, score, verdict, notes, guide, effect, site };
      V.last = rec;
      if (verdict === 'encantado' && DCT.sim.achievements) { DCT.sim.achievements.count(state, 'enchanted'); DCT.sim.achievements.note(state, 'visit', o.client + ' saiu encantado de uma visita guiada'); }
      V.history = [rec].concat(V.history || []).slice(0, 10);
      const worst = notes.filter((n) => n.d < 0).sort((a, b) => a.d - b.d)[0];
      const best = notes.filter((n) => n.d > 0).sort((a, b) => b.d - a.d)[0];
      const why = verdict === 'decepcionado' ? (worst ? ' · ' + worst.txt : '') : best ? ' · gostou: ' + best.txt.toLowerCase() : '';
      DCT.log(state, verdict === 'decepcionado' ? 'warn' : 'success',
        'Visita guiada: ' + o.client + ' saiu ' + verdict + ' (nota ' + score + ')' + why + ' — ' + effect + '.');
      return rec;
    },

    hourly(state) {
      const V = api.ensure(state);
      const h = state.time.hour;
      if (V.pending) {
        if (h < V.pending.at) return;
        const p = V.pending; V.pending = null;
        if (!state.offers.some((o) => o.id === p.offerId)) { DCT.log(state, 'info', 'Visita de ' + p.client + ' cancelada: a proposta não está mais aberta.'); return; }
        api.run(state, p.offerId);
        V.nextAt = Math.max(V.nextAt, h + GAP_MIN);
        return;
      }
      if (h < V.nextAt || hod(h) < OPEN_H || hod(h) >= CLOSE_H - 1) return;
      const cand = state.offers.filter((o) => !o.visited && o.expiresAt - h > 12);
      const hasRack = state.floor.some((f) => EQ[f.model].category === 'rack');
      if (!cand.length || !hasRack) { V.nextAt = h + 24; return; }
      // Quem pede para visitar é o cliente da proposta mais valiosa
      const o = cand.sort((a, b) => b.monthly - a.monthly)[0];
      V.pending = { offerId: o.id, client: o.client, at: h + 1 };
      DCT.log(state, 'info', o.client + ' pediu para conhecer o data center antes de fechar: visita às ' + hod(h + 1) + 'h.');
      V.nextAt = h + GAP_MIN + Math.floor(U.random() * (GAP_MAX - GAP_MIN));
    },
  };
  return api;
})();
