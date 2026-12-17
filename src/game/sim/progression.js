/**
 * Progressão (níveis da instalação) e funcionários.
 *
 *  state.level                 nível atual (1..4)
 *  state.staff.posts[]         { id, role, seniority, coverage, names[], hiredAt, job, jobs }
 *
 * Um posto atende sozinho, durante o turno, os incidentes da sua função:
 * começa o reparo pagando só as peças (a mão de obra já está na folha).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.progression = (function () {
  const LV = DCT.data.levels;
  const GATES = DCT.data.levelGates;
  const U = DCT.util;
  const infra = () => DCT.sim.infra;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });

  const level = (state) => LV[Math.min(LV.length, Math.max(1, state.level || 1)) - 1];

  /** Refrigeração N+1: perdendo a maior unidade, o resto ainda dá conta do calor. */
  function coolingN1(state, snap) {
    const P = DCT.sim.power;
    const units = infra().floorOf(state, 'cooling').filter((c) => P.coolerRunning(state, c));
    if (units.length < 2) return false;
    const caps = units.map((c) => DCT.data.equipment[c.model].coolingKW);
    return U.sum(caps) - Math.max(...caps) >= snap.heatKW;
  }

  /** Todo equipamento de rack com fontes nas duas PDUs (A e B). */
  function dualFed(state) {
    const devs = state.devices.filter((d) => d.rackId);
    if (!devs.length) return false;
    return devs.every((d) => { const f = DCT.sim.dcim.feedsOf(d); return f.includes('A') && f.includes('B'); });
  }

  const api = {
    level,
    next(state) { return LV[(state.level || 1)] || null; },
    /** Aluguel do site ativo (porte do prédio e cidade). */
    rent(state) { return DCT.sim.sites.rent(state); },

    /** Nível mínimo de um equipamento / plano de link / tipo de cliente. */
    minLevel(kind, id) {
      if (kind === 'client') { const l = LV.find((x) => x.clients.includes(id)); return l ? l.id : 1; }
      return (GATES[kind] && GATES[kind][id]) || 1;
    },
    allowed(state, kind, id) {
      if (kind === 'equipment' && DCT.sim.research && DCT.sim.research.lockedBy(state, id)) return false;
      return api.minLevel(kind, id) <= (state.level || 1);
    },

    /**
     * Requisitos de um nível (padrão: o próximo): [{ text, ok, value, progress }].
     * progress vai de 0 a 1 (quanto falta para cumprir).
     */
    requirements(state, snap, levelId) {
      const nx = levelId ? LV[levelId - 1] : api.next(state);
      if (!nx || nx.id <= 1) return [];
      // A infraestrutura conta na sede; contratos e receita, na empresa toda.
      const S = DCT.sim.sites;
      if (!S.isHq(state)) return S.withSite(state, 'hq', () => api.requirements(state, null, levelId));
      snap = snap || DCT.sim.snapshot(state);
      const mrr = DCT.sim.customers.mrr(state);
      const n = S.sum(state, (b) => b.contracts.length);
      const R = [];
      const clamp = (x) => Math.max(0, Math.min(1, x));
      const req = (text, okv, value, p) => R.push({ text, ok: !!okv, value, progress: okv ? 1 : clamp(p == null ? 0 : p) });
      const rep = (t) => req('Reputação ≥ ' + t, state.reputation >= t, U.fmtNum(state.reputation), state.reputation / t);
      const cts = (t) => req(t + ' contratos ativos', n >= t, n + '/' + t, n / t);
      const rec = (t) => req('Receita recorrente ≥ ' + U.fmtMoney(t), mrr >= t, U.fmtMoney(mrr), mrr / t);
      if (nx.id === 2) {
        rep(55); cts(8); rec(25000);
        const ups = infra().floorOf(state, 'ups').length > 0, gen = infra().floorOf(state, 'generator').length > 0;
        req('UPS e gerador instalados', ups && gen, null, (ups ? 0.5 : 0) + (gen ? 0.5 : 0));
        req('Disponibilidade dos contratos ≥ 99,5%', n > 0 && snap.availability >= 99.5, n ? snap.availability.toFixed(2) + '%' : '—', n ? (snap.availability - 95) / 4.5 : 0);
      } else if (nx.id === 3) {
        rep(70); cts(20); rec(120000);
        const devs = state.devices.filter((d) => d.rackId);
        const dual = devs.filter((d) => { const f = DCT.sim.dcim.feedsOf(d); return f.includes('A') && f.includes('B'); }).length;
        req('Todo equipamento de rack ligado nas PDUs A e B', dualFed(state), devs.length ? dual + '/' + devs.length : '—', devs.length ? dual / devs.length : 0);
        req('Link de internet redundante', state.isp.plan !== 'none' && state.isp.redundant, null, state.isp.plan !== 'none' ? 0.5 : 0);
        req('Refrigeração N+1 (perder uma unidade não esquenta a sala)', coolingN1(state, snap));
        req('Equipe em plantão 24×7', state.staff.posts.some((p) => p.coverage === '24x7'));
      } else if (nx.id === 4) {
        const srv = infra().servers(state).length;
        rep(85); cts(50); rec(500000);
        req('60 servidores instalados', srv >= 60, srv + '/60', srv / 60);
        const gpus = U.sum(infra().servers(state), (d) => (d.config && d.config.gpuCount) || 0);
        req('32 GPUs instaladas (clientes de IA)', gpus >= 32, gpus + '/32', gpus / 32);
        req('PUE ≤ 1,6', snap.pue != null && snap.pue <= 1.6, snap.pue != null ? snap.pue.toFixed(2) : '—', snap.pue != null ? (3 - snap.pue) / 1.4 : 0);
        const haVms = state.contracts.filter((c) => { const cl = DCT.sim.virt.clusterOf(state, c.serverId); return cl && cl.ha && cl.storage === 'ceph'; }).length;
        req('80% das VMs em clusters com HA', n > 0 && haVms >= n * 0.8, n ? Math.round((100 * haVms) / n) + '%' : '—', n ? haVms / (n * 0.8) : 0);
      }
      return R;
    },

    canUpgrade(state, snap) {
      const nx = api.next(state);
      if (!nx) return false;
      return api.requirements(state, snap).every((r) => r.ok) && state.money >= nx.cost;
    },

    /** Festa de inauguração (vista externa e sala): dura 2 dias de jogo. */
    inaugurate(state, what) {
      state.inauguration = { level: state.level, what, at: state.time.hour, until: state.time.hour + 48 };
      if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'build', 'Inauguração: ' + what);
    },

    /** Obra de expansão: sala maior, mais energia de entrada, aluguel novo. */
    upgrade(state) {
      const nx = api.next(state);
      if (!nx) return fail('Você já está no nível máximo.');
      const missing = api.requirements(state).filter((r) => !r.ok);
      if (missing.length) return fail('Requisito pendente: ' + missing[0].text + '.');
      if (state.money < nx.cost) return fail('Saldo insuficiente para a obra (' + U.fmtMoney(nx.cost) + ').');
      DCT.sim.economy.expense(state, 'Obras e expansão', nx.cost, { capex: true });
      state.level = nx.id;
      // A obra é na sede, mesmo que você esteja operando outro site.
      DCT.sim.sites.withSite(state, 'hq', () => {
        DCT.sim.halls.resizeBase(state, nx.room.w, nx.room.h);
        state.room.baseSupplyKW = Math.max(state.room.baseSupplyKW, nx.supplyKW + DCT.util.sum(DCT.sim.halls.list(state), (h) => h.supplyKW || 0));
      });
      api.inaugurate(state, nx.name);
      DCT.sim.customers.changeReputation(state, 3);
      DCT.log(state, 'success', 'Expansão concluída: agora você opera um ' + nx.name + ' (' + nx.room.w + '×' + nx.room.h + ', ' + U.fmtNum(nx.supplyKW) + ' kW de entrada, aluguel de ' + U.fmtMoney(nx.rent) + '/mês).');
      const C = DCT.sim.company.ensure(state);
      if (state.rivals) DCT.sim.rivals.news(state, 'player', 'expansion', C.name + ' inaugura um ' + nx.name + ' em ' + DCT.sim.company.cityLabel(state) + (C.founder ? '. "' + (C.slogan || 'Estamos só começando.') + '", diz ' + C.founder + ', fundador(a) e CEO' : '') + '.');
      return ok('Bem-vindo ao nível ' + nx.id + ': ' + nx.name + '!');
    },
  };
  return api;
})();

DCT.sim.staff = (function () {
  const SD = DCT.data.staff;
  const U = DCT.util;
  const cfg = DCT.config;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const INC = () => DCT.sim.incidents;

  /** Peças: o custo da ação sem a mão de obra terceirizada. */
  const PARTS = {
    disk_failure: (c) => c - INC().LABOR,
    psu_failure: (c) => c - INC().LABOR,
    memory_failure: (c) => c - INC().LABOR,
    memory_ce: (c) => c - INC().LABOR,
    gpu_failure: (c) => c - INC().LABOR,
    fan_failure: (c) => c - INC().LABOR,
    cable_failure: (c) => c - 150,
    net_failure: (c) => c * 0.5,
    crac_failure: (c) => c * 0.5,
    ups_failure: (c) => c * 0.8,
    fire: (c) => c * 0.85,
    gen_failure: (c) => c * 0.5,
    pdu_trip: () => 0,
    vm_crash: () => 0,
    disk_full: () => 0,
    port_errdisable: () => 0,
  };
  // Prioridade: o que derruba serviço primeiro.
  const PRIORITY = { down: 0, pdu: 0, soft: 1, dynamic: 1, degraded: 2 };

  const api = {
    PARTS,
    monthlyCost(roleId, sen, cov) {
      return Math.round(SD.roles[roleId].salary * SD.CHARGES * SD.seniority[sen].mult * SD.coverage[cov].mult);
    },
    hireCost(roleId, sen, cov) { return Math.round(api.monthlyCost(roleId, sen, cov) * SD.HIRING_MONTHS); },
    /** Custo do posto com os aumentos concedidos. */
    postCost(post) { return Math.round(api.monthlyCost(post.role, post.seniority, post.coverage) * (post.pay || 1)); },
    severance(post) { return Math.round(api.postCost(post) * SD.SEVERANCE_MONTHS); },
    payroll(state) { return U.sum(state.staff.posts, (p) => api.postCost(p)); },
    headcount(state) { return U.sum(state.staff.posts, (p) => SD.coverage[p.coverage].headcount); },
    label(post) { return post.names[0] + (post.names.length > 1 ? ' +' + (post.names.length - 1) : ''); },

    /** Semana começa na segunda (mesma convenção do relógio do terminal). */
    onDuty(state, post) {
      if (DCT.sim.crew && DCT.sim.crew.away(state, post)) return false; // férias ou curso
      if (post.coverage === '24x7') return true;
      const p = U.dateParts(state.time.hour);
      return (p.totalDays + 4) % 7 < 5 && p.hh >= 8 && p.hh < 18;
    },
    job(state, post) {
      if (!post.job) return null;
      const inc = state.incidents.find((i) => i.id === post.job);
      return inc && inc.status === 'repairing' && inc.staff === post.id ? inc : null;
    },
    status(state, post) {
      if (api.job(state, post)) return 'busy';
      return api.onDuty(state, post) ? 'idle' : 'off';
    },

    hire(state, roleId, sen, cov) {
      if (!SD.roles[roleId] || !SD.seniority[sen] || !SD.coverage[cov]) return fail('Cargo inválido.');
      const lv = DCT.sim.sites.tierLevel(state);
      if (state.staff.posts.length >= lv.maxPosts) return fail('O ' + lv.short + ' comporta no máximo ' + lv.maxPosts + ' postos. Expanda a instalação para contratar mais.');
      const fee = api.hireCost(roleId, sen, cov);
      if (state.money < fee) return fail('Saldo insuficiente para recrutamento (' + U.fmtMoney(fee) + ').');
      DCT.sim.economy.expense(state, 'Recrutamento', fee);
      const n = SD.coverage[cov].headcount;
      const names = [];
      for (let i = 0; i < n; i++) names.push(SD.names[(state.staff.nextName++) % SD.names.length]);
      const post = { id: DCT.state.newId(state, 'P'), role: roleId, seniority: sen, coverage: cov, names, hiredAt: state.time.hour, job: null, jobs: 0 };
      state.staff.posts.push(post);
      const r = SD.roles[roleId];
      DCT.log(state, 'success', 'Contratado: ' + r.label + ' ' + SD.seniority[sen].label.toLowerCase() + ' (' + SD.coverage[cov].label.toLowerCase() + ') — ' + names.join(', ') + '. Custo de ' + U.fmtMoney(api.monthlyCost(roleId, sen, cov)) + '/mês.');
      return ok(r.label + ' contratado.', { id: post.id });
    },

    fire(state, postId) {
      const post = state.staff.posts.find((p) => p.id === postId);
      if (!post) return fail('Posto não encontrado.');
      const cost = api.severance(post);
      DCT.sim.economy.expense(state, 'Rescisões', cost);
      state.staff.posts = state.staff.posts.filter((p) => p !== post);
      // Reparo em andamento segue (a peça já foi comprada); só perde o responsável.
      const inc = api.job(state, post);
      if (inc) inc.staffName = api.label(post);
      DCT.log(state, 'warn', 'Desligado: ' + SD.roles[post.role].label + ' (' + post.names.join(', ') + '). Rescisão de ' + U.fmtMoney(cost) + '.');
      return ok('Posto encerrado.');
    },

    /** Postos livres e de plantão pegam os incidentes abertos da sua função. */
    tick(state) {
      const posts = state.staff.posts;
      if (!posts.length) return;
      const KINDS = INC().KINDS;
      const open = state.incidents
        .filter((i) => i.status === 'open' && PARTS[i.kind])
        .sort((a, b) => (PRIORITY[KINDS[a.kind].effect] ?? 3) - (PRIORITY[KINDS[b.kind].effect] ?? 3) || a.openedAt - b.openedAt);
      for (const inc of open) {
        const free = posts.filter((p) => SD.roles[p.role].handles.includes(inc.kind) && !api.job(state, p) && api.onDuty(state, p));
        if (!free.length) continue;
        // O mais rápido primeiro.
        free.sort((a, b) => SD.seniority[a.seniority].speed - SD.seniority[b.seniority].speed);
        const post = free[0];
        const k = KINDS[inc.kind];
        // Troca planejada de DIMM: só com o host vazio. No cluster, a equipe põe o host
        // em manutenção (as VMs migram a quente); fora dele, a parada é decisão sua.
        if (inc.kind === 'memory_ce' && !DCT.sim.virt.evacuated(state, inc.targetId)) {
          const dev = DCT.sim.infra.deviceById(state, inc.targetId);
          if (DCT.sim.virt.clusterOf(state, dev.id) && !dev.maint) {
            DCT.sim.virt.setMaint(state, dev.id, true);
            inc.autoMaint = true;
            DCT.log(state, 'info', SD.roles[post.role].short + ': ' + dev.name + ' em manutenção para a troca do DIMM ' + inc.dimm + '.');
          }
          continue;
        }
        const action = k.actions[0];
        const cost = Math.max(0, U.round(PARTS[inc.kind](action.cost(state, inc)), 10));
        const hours = k.effect === 'soft' ? 1 : Math.max(1, Math.round(action.hours * SD.seniority[post.seniority].speed * (DCT.sim.crew ? DCT.sim.crew.speed(post) : 1)));
        if (state.money < cost) {
          if (!inc.staffBlocked) DCT.log(state, 'warn', SD.roles[post.role].short + ': sem caixa para comprar as peças de "' + INC().title(state, inc) + '" (' + U.fmtMoney(cost) + ').');
          inc.staffBlocked = true;
          continue;
        }
        const r = INC().startRepair(state, inc.id, action.id, { cost, hours, by: post.id, byName: api.label(post) });
        if (!r.ok) continue;
        post.job = inc.id;
        post.jobs++;
      }
    },
  };
  return api;
})();
