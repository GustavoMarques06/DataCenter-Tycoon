/**
 * Vida da equipe: moral, cansaço, férias, treinamento e pedidos de aumento.
 * Campos novos em cada posto (state.staff.posts[i]):
 *   morale 0–100   satisfação; abaixo de 30 a pessoa pode pedir demissão
 *   fatigue 0–100  cansaço; sobe atendendo chamados, desce fora do turno
 *   pay            multiplicador do salário (aumentos concedidos)
 *   vacation       { from, to } férias do horário comercial (o 24×7 tem folguista)
 *   training       { to, from, until } curso para subir de senioridade
 *   ask            { pct, at } pedido de aumento em aberto
 *   quitAt         hora em que sai (aviso prévio de quem pediu demissão)
 * Efeito: cansaço e moral mudam a velocidade dos reparos; férias e curso tiram
 * a pessoa do turno. Sorteios por hash (não gastam o aleatório da simulação).
 */
DCT.sim.crew = (function () {
  const U = DCT.util;
  const SD = DCT.data.staff;
  const DAY = () => DCT.config.HOURS_PER_DAY;
  const MONTH = () => DCT.config.HOURS_PER_DAY * DCT.config.DAYS_PER_MONTH;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const hashF = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const clamp = (v) => Math.max(0, Math.min(100, v));
  const TRAIN = { jr: { to: 'pl', cost: 6000, days: 5 }, pl: { to: 'sr', cost: 15000, days: 10 } };
  const VAC_DAYS = 10, VAC_EVERY = 12; // 10 dias a cada 12 meses de casa

  const api = {
    TRAIN,
    ensure(post) {
      if (post.morale == null) post.morale = 75;
      if (post.fatigue == null) post.fatigue = 10;
      if (post.pay == null) post.pay = 1;
      return post;
    },
    away(state, post) {
      const h = state.time.hour;
      if (post.training && h >= post.training.from && h < post.training.until) return 'training';
      if (post.coverage !== '24x7' && post.vacation && h >= post.vacation.from && h < post.vacation.to) return 'vacation';
      return null;
    },
    /** Fator sobre as horas de reparo (1 = normal). */
    speed(post) {
      api.ensure(post);
      const f = post.fatigue > 70 ? 1.3 : post.fatigue > 45 ? 1.1 : 1;
      const m = post.morale >= 80 ? 0.9 : post.morale < 40 ? 1.2 : 1;
      return f * m;
    },
    cost(post) { return DCT.sim.staff.postCost(post); },
    mood(post) { api.ensure(post); return post.morale >= 75 ? 'Motivado' : post.morale >= 50 ? 'Tranquilo' : post.morale >= 30 ? 'Insatisfeito' : 'Pensando em sair'; },

    /* ---------- Ações do jogador ---------- */
    trainBlock(state, post) {
      const T = TRAIN[post.seniority];
      if (!T) return 'Já é sênior.';
      if (post.training && state.time.hour < post.training.until) return 'Já está em curso.';
      if (api.away(state, post) === 'vacation') return 'Está de férias.';
      if (state.money < T.cost) return 'Saldo insuficiente (' + U.fmtMoney(T.cost) + ').';
      return null;
    },
    train(state, postId) {
      const post = state.staff.posts.find((p) => p.id === postId);
      if (!post) return fail('Posto não encontrado.');
      const why = api.trainBlock(state, post);
      if (why) return fail(why);
      const T = TRAIN[post.seniority];
      DCT.sim.economy.expense(state, 'Treinamento', T.cost);
      post.training = { to: T.to, from: state.time.hour, until: state.time.hour + T.days * DAY() };
      api.ensure(post).morale = clamp(post.morale + 8);
      DCT.log(state, 'info', post.names[0] + ' começou o curso para ' + SD.seniority[T.to].label.toLowerCase() + ' (' + T.days + ' dias fora do turno' + (post.coverage === '24x7' ? ', a escala cobre' : '') + ').');
      return ok('Curso iniciado.');
    },
    answerRaise(state, postId, yes) {
      const post = state.staff.posts.find((p) => p.id === postId);
      if (!post || !post.ask) return fail('Sem pedido de aumento.');
      const pct = post.ask.pct;
      post.ask = null; post.lastRaise = state.time.hour;
      if (yes) {
        post.pay = Math.round((post.pay || 1) * (1 + pct) * 1000) / 1000;
        post.morale = clamp(post.morale + 15);
        DCT.log(state, 'success', 'Aumento de ' + Math.round(pct * 100) + '% para ' + post.names[0] + ': agora custa ' + U.fmtMoney(api.cost(post)) + '/mês.');
        return ok('Aumento concedido.');
      }
      post.morale = clamp(post.morale - 25);
      DCT.log(state, 'warn', post.names[0] + ' teve o aumento negado' + (post.morale < 30 ? ' e está pensando em sair.' : '.'));
      return ok('Aumento negado.');
    },
    postponeVacation(state, postId) {
      const post = state.staff.posts.find((p) => p.id === postId);
      if (!post || !post.vacation) return fail('Sem férias marcadas.');
      if (state.time.hour >= post.vacation.from) return fail('As férias já começaram.');
      post.vacation = { from: post.vacation.from + MONTH(), to: post.vacation.to + MONTH() };
      post.morale = clamp(post.morale - 10);
      DCT.log(state, 'info', 'Férias de ' + post.names[0] + ' adiadas para ' + U.fmtDate(post.vacation.from, false) + '.');
      return ok('Férias adiadas.');
    },

    /* ---------- Hora do site ---------- */
    hourly(state, isDay, isMonth) {
      const h = state.time.hour, St = DCT.sim.staff;
      for (const post of state.staff.posts.slice()) {
        api.ensure(post);
        const away = api.away(state, post);
        const busy = !!St.job(state, post), on = St.onDuty(state, post);
        // cansaço: o 24×7 reveza 5 pessoas, cansa menos
        const k = post.coverage === '24x7' ? 0.5 : 1;
        if (away) post.fatigue = clamp(post.fatigue - 1.5);
        else if (busy) post.fatigue = clamp(post.fatigue + 2.2 * k + (U.dateParts(h).hh < 6 ? 1 : 0));
        else if (on) post.fatigue = clamp(post.fatigue + (k < 1 ? -0.8 : 0.05)); // no 24×7 quem não está num chamado descansa no revezamento
        else post.fatigue = clamp(post.fatigue - 1.2);
        if (post.fatigue > 80 && h % 24 === 12) post.morale = clamp(post.morale - 1);
        // fim do curso
        if (post.training && h >= post.training.until) {
          const to = post.training.to; post.training = null;
          post.seniority = to;
          post.morale = clamp(post.morale + 7);
          DCT.log(state, 'success', post.names[0] + ' concluiu o curso: agora é ' + SD.seniority[to].label.toLowerCase() + ' (repara mais rápido e custa ' + U.fmtMoney(api.cost(post)) + '/mês).');
        }
        // férias: marcadas 7 dias antes a cada 12 meses de casa (só horário comercial)
        if (post.coverage !== '24x7') {
          const months = Math.floor((h - post.hiredAt) / MONTH());
          const due = months > 0 && months % VAC_EVERY === 0 && (!post.lastVacation || h - post.lastVacation > 6 * MONTH());
          if (due && !post.vacation) {
            post.vacation = { from: h + 7 * DAY(), to: h + (7 + VAC_DAYS) * DAY() };
            post.lastVacation = h;
            DCT.log(state, 'info', post.names[0] + ' sai de férias em 7 dias (' + VAC_DAYS + ' dias). Sem outra pessoa da função, os chamados dela esperam.');
          }
          if (post.vacation && h === post.vacation.from) DCT.log(state, 'info', post.names[0] + ' saiu de férias.');
          if (post.vacation && h >= post.vacation.to) { post.vacation = null; post.fatigue = 0; post.morale = clamp(post.morale + 10); DCT.log(state, 'info', post.names[0] + ' voltou de férias, descansado(a).'); }
        }
        // aviso prévio de quem pediu demissão
        if (post.quitAt && h >= post.quitAt) {
          state.staff.posts = state.staff.posts.filter((p) => p !== post);
          DCT.log(state, 'error', post.names[0] + ' (' + SD.roles[post.role].label + ') deixou a empresa. Contrate alguém para a vaga.');
          continue;
        }
        if (isMonth) {
          const mi = Math.round(h / MONTH());
          // pedido de aumento: a cada 6 meses de casa (ou do último aumento)
          const since = h - (post.lastRaise || post.hiredAt);
          if (!post.ask && since >= 6 * MONTH() && hashF(post.id + ':ask:' + mi) < 0.5) {
            post.ask = { pct: 0.06 + Math.round(hashF(post.id + ':pct:' + mi) * 6) / 100, at: h };
            DCT.log(state, 'warn', post.names[0] + ' (' + SD.roles[post.role].short + ') pediu ' + Math.round(post.ask.pct * 100) + '% de aumento. Responda na tela da Empresa.');
          } else if (post.ask && h - post.ask.at >= MONTH()) {
            post.ask = null; post.morale = clamp(post.morale - 15);
            DCT.log(state, 'warn', post.names[0] + ' ficou sem resposta sobre o aumento.');
          }
          // moral muito baixa: pede demissão (30 dias de aviso)
          if (!post.quitAt && post.morale < 30 && hashF(post.id + ':quit:' + mi) < 0.4) {
            post.quitAt = h + MONTH();
            DCT.log(state, 'error', post.names[0] + ' (' + SD.roles[post.role].short + ') pediu demissão: sai em 30 dias. Um aumento pode fazer mudar de ideia.');
          }
          post.morale = clamp(post.morale + (post.morale < 70 ? 2 : 0)); // o tempo ajuda um pouco
        }
        // quem pediu demissão fica se recebeu aumento
        if (post.quitAt && post.morale >= 50) { post.quitAt = null; DCT.log(state, 'success', post.names[0] + ' decidiu ficar.'); }
      }
    },
  };
  return api;
})();
