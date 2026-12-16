/**
 * Eventos do mundo (onda de calor, bandeira vermelha, corte de carga, Black
 * Friday, auditorias, pedidos urgentes) e campanhas de marketing.
 *
 *  state.events = {
 *    list: [{ id, kind, status: announced|active|done, announcedAt, startsAt, endsAt, taken: [], data, outcome }],
 *    campaigns: [{ id, kind, seg, startedAt, endsAt }],
 *    seq, lastBF,
 *  }
 *
 * DCT.sim.mods junta os efeitos de tecnologias, eventos e campanhas: é o que
 * energia, refrigeração, ofertas e disputas consultam.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.events = (function () {
  const E = DCT.data.events;
  const CP = DCT.data.campaigns;
  const U = DCT.util;
  const cfg = DCT.config;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const DAY = () => cfg.HOURS_PER_DAY;
  const GRACE_DAYS = 10;
  const PREMIUM = ['corporate', 'hospital', 'bank', 'government'];

  const api = {
    initial() { return { list: [], campaigns: [], seq: 0, lastBF: -1 }; },
    ensure(state) {
      if (!state.events || !Array.isArray(state.events.list)) state.events = api.initial();
      return state.events;
    },
    live(state) { return api.ensure(state).list.filter((e) => e.status !== 'done'); },
    active(state, kind) { return api.ensure(state).list.filter((e) => e.status === 'active' && (!kind || e.kind === kind)); },
    activeCampaigns(state) { const h = state.time.hour; return api.ensure(state).campaigns.filter((c) => c.endsAt > h); },

    /** Efeitos em vigor: dos eventos ativos, das ações tomadas e das campanhas. */
    effects(state) {
      const out = [];
      for (const e of api.active(state)) {
        out.push(E[e.kind].effects);
        if (e.kind === 'red_flag' && e.data.add) out.push({ energyAdd: DCT.sim.research.has(state, 'free_market') ? 0 : e.data.add });
        for (const a of E[e.kind].actions) if (e.taken.includes(a.id) && a.effects) out.push(a.effects);
      }
      for (const c of api.activeCampaigns(state)) out.push(CP[c.kind].effects);
      return out;
    },
    mult(state, key) {
      let x = 1;
      for (const f of api.effects(state)) if (typeof f[key] === 'number') x *= f[key];
      return x;
    },
    add(state, key) {
      let x = 0;
      for (const f of api.effects(state)) if (typeof f[key] === 'number') x += f[key];
      return x;
    },
    flag(state, key) { return api.effects(state).some((f) => f[key]); },
    /** Multiplicador de tráfego de um tipo de cliente (Black Friday). */
    traffic(state, type) {
      let x = 1;
      for (const f of api.effects(state)) if (f.traffic && f.traffic[type]) x *= f.traffic[type];
      const pk = DCT.sim.peaks && DCT.sim.peaks.current(state); // picos do calendário (Natal, eleições, Copa)
      if (pk && pk.types[type]) x *= pk.types[type];
      return x;
    },
    /** Segmento puxado por uma campanha (ou null): usado ao gerar ofertas. */
    pickSegment(state) {
      for (const c of api.activeCampaigns(state)) {
        const d = CP[c.kind];
        if (!d.bias || !U.chance(d.bias)) continue;
        const segs = (c.seg ? [c.seg] : d.segments || []).filter((t) => api.segmentOpen(state, t));
        if (segs.length) return U.pick(segs);
      }
      return null;
    },
    segmentOpen(state, t) {
      const T = DCT.data.clientTypes[t];
      return !!T && T.minRep <= state.reputation && DCT.sim.progression.allowed(state, 'client', t);
    },

    // ---------- Criação ----------
    schedule(state, kind, opts = {}) {
      const L = api.ensure(state), d = E[kind], h = state.time.hour;
      const lead = opts.lead != null ? opts.lead : U.randInt(d.lead[0], d.lead[1]);
      const startsAt = h + lead;
      const ev = {
        id: 'E' + (++L.seq), kind, status: 'announced', announcedAt: h, startsAt,
        endsAt: startsAt + (opts.hours != null ? opts.hours : U.randInt(d.hours[0], d.hours[1])),
        taken: [], data: opts.data || {}, outcome: null,
      };
      if (kind === 'red_flag' && !ev.data.add) ev.data.add = U.chance(0.5) ? 0.079 : 0.045;
      if (kind === 'audit' && !ev.data.contract) {
        const c = api.auditTarget(state);
        if (!c) return null;
        ev.data.contract = c.id;
        ev.data.client = c.client;
      }
      if (kind === 'urgent') {
        const o = api.urgentOffer(state, opts.type);
        if (!o) return null;
        ev.data.offer = o.id;
        ev.data.client = o.client;
        ev.endsAt = o.expiresAt;
      }
      L.list.unshift(ev);
      api.trim(state);
      DCT.log(state, kind === 'urgent' ? 'info' : 'warn', api.headline(state, ev) + (lead > 0 ? ' Começa em ' + U.fmtDuration(lead) + ' (Eventos).' : ' (Contratos).'));
      if (lead <= 0) api.start(state, ev);
      return ev;
    },
    headline(state, ev) {
      const d = E[ev.kind];
      if (ev.kind === 'audit') return 'Auditoria agendada por ' + ev.data.client + '.';
      if (ev.kind === 'urgent') return 'Pedido urgente de ' + ev.data.client + ': precisa estar no ar em 48 h.';
      if (ev.kind === 'red_flag') return 'ANEEL aciona a bandeira vermelha patamar ' + (ev.data.add > 0.05 ? 2 : 1) + ' (+R$ ' + U.fmtNum(ev.data.add, 3) + '/kWh).';
      return d.announce;
    },
    trim(state) {
      const L = api.ensure(state);
      const done = L.list.filter((e) => e.status === 'done');
      if (done.length > 25) { const drop = new Set(done.slice(25).map((e) => e.id)); L.list = L.list.filter((e) => !drop.has(e.id)); }
      L.campaigns = L.campaigns.filter((c) => c.endsAt > state.time.hour - 60 * DAY());
    },
    auditTarget(state) {
      const busy = new Set(api.live(state).filter((e) => e.kind === 'audit').map((e) => e.data.contract));
      const list = state.contracts.filter((c) => E.audit.segments.includes(c.type) && !busy.has(c.id));
      return list.length ? U.pick(list) : null;
    },
    /** Oferta urgente: sem disputa, 30% mais cara, taxa de implantação e 48 h de prazo. */
    urgentOffer(state, type) {
      const C = DCT.sim.customers;
      const t = type || (() => {
        const open = Object.keys(DCT.data.clientTypes).filter((k) => api.segmentOpen(state, k) && !DCT.data.clientTypes[k].gpus);
        return open.length ? U.pick(open) : null;
      })();
      if (!t) return null;
      const o = C.generateOffer(state, t);
      o.monthly = U.round(o.monthly * 1.3, 50);
      o.setupFee = U.round(o.monthly, 50);
      o.urgent = true;
      o.bids = [];
      o.expiresAt = state.time.hour + 48;
      state.offers.push(o);
      return o;
    },

    // ---------- Ciclo de vida ----------
    start(state, ev) {
      ev.status = 'active';
      const d = E[ev.kind];
      if (ev.kind === 'grid_alert') {
        DCT.sim.incidents.utilityOutage(state, ev.endsAt - ev.startsAt, { genSafe: ev.taken.includes('prep') });
        DCT.log(state, 'error', 'Corte de carga: a distribuidora desligou o alimentador da região.');
      } else if (ev.kind === 'audit') {
        api.runAudit(state, ev);
      } else if (ev.kind === 'black_friday') {
        ev.data.track = {};
        DCT.log(state, 'warn', 'Começou a Black Friday: o tráfego das lojas virtuais triplicou.');
      } else if (ev.kind !== 'urgent') {
        DCT.log(state, 'warn', d.name + ' em vigor: ' + d.summary.join('; ') + '.');
      }
    },
    finish(state, ev) {
      ev.status = 'done';
      if (ev.kind === 'black_friday') api.closeBlackFriday(state, ev);
      else if (ev.kind === 'urgent') {
        if (!ev.outcome) { ev.outcome = { level: 'bad', text: 'Prazo perdido: ' + ev.data.client + ' fechou com outra empresa.' }; DCT.log(state, 'warn', ev.outcome.text); }
      } else if (!ev.outcome) {
        ev.outcome = { level: 'ok', text: E[ev.kind].name + ' terminou.' };
        if (ev.kind !== 'audit') DCT.log(state, 'info', E[ev.kind].name + ' terminou.');
      }
    },

    /** Itens que o auditor confere para o contrato auditado. */
    auditChecks(state, ev, snap) {
      const c = state.contracts.find((x) => x.id === ev.data.contract);
      if (!c) return null;
      const I = DCT.sim.infra, D = DCT.sim.dcim;
      const srv = I.deviceById(state, c.serverId);
      snap = snap || DCT.sim.snapshot(state);
      const feeds = srv ? D.feedsOf(srv) : [];
      const inlet = srv ? snap.rackInlet[srv.rackId] : null;
      const h = state.time.hour;
      const stale = state.incidents.filter((i) => i.status !== 'resolved' && !DCT.sim.incidents.KINDS[i.kind].auto && h - i.openedAt > 24);
      const sc = snap.contracts[c.id];
      return [
        { id: 'ab', text: 'Servidor do cliente com fontes nas PDUs A e B', ok: feeds.includes('A') && feeds.includes('B') },
        { id: 'oob', text: 'BMC do servidor na rede de gerência (fora de banda)', ok: !!srv && D.oobReachable(state, srv) },
        { id: 'temp', text: 'Entrada de ar do rack até 27 °C (ASHRAE)', ok: inlet != null && inlet <= 27, value: inlet != null ? U.fmtNum(inlet, 1) + ' °C' : '—' },
        { id: 'power', text: 'UPS e gerador instalados', ok: I.floorOf(state, 'ups').length > 0 && I.floorOf(state, 'generator').length > 0 },
        { id: 'inc', text: 'Nenhum incidente aberto há mais de 24 h', ok: !stale.length, value: stale.length ? stale.length + ' pendente(s)' : null },
        { id: 'sla', text: 'Disponibilidade do mês dentro do SLA', ok: !!sc && sc.monthAvail >= c.sla, value: sc ? U.fmtPct(sc.monthAvail, 2) + ' / ' + U.fmtPct(c.sla, 2) : '—' },
      ];
    },
    runAudit(state, ev) {
      const c = state.contracts.find((x) => x.id === ev.data.contract);
      const checks = api.auditChecks(state, ev);
      if (!c || !checks) { ev.outcome = { level: 'ok', text: 'Auditoria cancelada: o contrato terminou.' }; return; }
      const failed = checks.filter((k) => !k.ok);
      ev.data.result = checks.map((k) => ({ id: k.id, text: k.text, ok: k.ok }));
      const Cu = DCT.sim.customers;
      if (!failed.length) {
        c.audit = 'ok'; Cu.changeReputation(state, 3);
        ev.outcome = { level: 'good', text: 'Aprovado sem ressalvas por ' + c.client + ' (+3 de reputação; o cliente renova com mais facilidade).' };
        DCT.log(state, 'success', 'Auditoria de ' + c.client + ': aprovado sem ressalvas.');
      } else if (failed.length === 1) {
        c.audit = 'partial'; Cu.changeReputation(state, 1);
        ev.outcome = { level: 'ok', text: 'Aprovado com ressalva por ' + c.client + ': ' + failed[0].text.toLowerCase() + '.' };
        DCT.log(state, 'info', 'Auditoria de ' + c.client + ': aprovado com ressalva (' + failed[0].text.toLowerCase() + ').');
      } else {
        c.audit = 'fail'; Cu.changeReputation(state, -4);
        ev.outcome = { level: 'bad', text: 'Reprovado por ' + c.client + ' em ' + failed.length + ' itens (−4 de reputação; renovação em risco).' };
        DCT.log(state, 'error', 'Auditoria de ' + c.client + ': reprovado (' + failed.map((k) => k.text.toLowerCase()).join('; ') + ').');
      }
    },
    closeBlackFriday(state, ev) {
      const rows = Object.entries(ev.data.track || {});
      if (!rows.length) { ev.outcome = { level: 'ok', text: 'Black Friday encerrada.' }; DCT.log(state, 'info', 'Black Friday encerrada.'); return; }
      let paid = 0, failed = 0;
      const pack = ev.taken.includes('pack');
      for (const [cid, t] of rows) {
        const avail = t.hours ? t.up / t.hours : 1;
        t.avail = avail;
        const c = state.contracts.find((x) => x.id === cid);
        if (!pack || !c) continue;
        if (avail >= 0.999) { const v = U.round(c.monthly * 0.4, 50); paid += v; t.paid = v; }
        else failed++;
      }
      if (paid) DCT.sim.economy.revenue(state, 'Pacote Black Friday', paid);
      if (failed) DCT.sim.customers.changeReputation(state, -Math.min(4, failed));
      const worst = Math.min(...rows.map(([, t]) => t.avail));
      ev.outcome = {
        level: worst >= 0.999 ? 'good' : worst >= 0.99 ? 'ok' : 'bad',
        text: 'Pior disponibilidade de uma loja no pico: ' + U.fmtPct(worst * 100, 2) + (pack ? '. Pacote: ' + U.fmtMoney(paid) + ' recebidos' + (failed ? ', ' + failed + ' loja(s) reclamaram' : '') : '') + '.',
      };
      DCT.log(state, worst >= 0.999 ? 'success' : 'warn', 'Black Friday encerrada. ' + ev.outcome.text);
    },

    // ---------- Ações do jogador ----------
    actionCost(state, ev, a) {
      if (a.costFn === 'burst') { const p = DCT.data.ispPlans[state.isp.plan]; return U.round((p ? p.monthly : 0) * 0.5, 50); }
      return a.cost || 0;
    },
    /** A ação faz sentido agora? Retorna o motivo quando não. */
    actionBlock(state, ev, a) {
      if (ev.taken.includes(a.id)) return 'feito';
      if (ev.status === 'done') return 'evento encerrado';
      if (a.needs === 'generator' && !DCT.sim.infra.floorOf(state, 'generator').length) return 'sem gerador instalado';
      if (a.needs === 'ecommerce' && ev.status !== 'announced') return 'só antes de começar';
      if (a.needs === 'ecommerce' && !state.contracts.some((c) => c.type === 'ecommerce')) return 'nenhuma loja virtual entre os clientes';
      if (a.id === 'burst' && state.isp.plan === 'none') return 'sem link contratado';
      if (a.id === 'prep' && ev.status !== 'announced') return 'a queda já começou';
      return null;
    },
    act(state, evId, actionId) {
      const ev = api.ensure(state).list.find((e) => e.id === evId);
      if (!ev) return fail('Evento não encontrado.');
      const a = E[ev.kind].actions.find((x) => x.id === actionId);
      if (!a) return fail('Ação inválida.');
      const block = api.actionBlock(state, ev, a);
      if (block) return fail(a.label + ': ' + block + '.');
      const cost = api.actionCost(state, ev, a);
      if (state.money < cost) return fail('Saldo insuficiente: custa ' + U.fmtMoney(cost) + '.');
      if (cost) DCT.sim.economy.expense(state, 'Eventos', cost);
      ev.taken.push(a.id);
      DCT.log(state, 'info', a.label + (cost ? ' (' + U.fmtMoney(cost) + ')' : '') + ': ' + a.desc + '.');
      return ok(a.label + '.');
    },

    launchCampaign(state, kind, seg) {
      const d = CP[kind];
      if (!d) return fail('Campanha desconhecida.');
      if (api.activeCampaigns(state).some((c) => c.kind === kind)) return fail(d.name + ' já está no ar.');
      if (d.pickSegment && !api.segmentOpen(state, seg)) return fail('Escolha um segmento que já procura você.');
      if (state.money < d.cost) return fail('Saldo insuficiente: custa ' + U.fmtMoney(d.cost) + '.');
      DCT.sim.economy.expense(state, 'Marketing', d.cost);
      const h = state.time.hour, L = api.ensure(state);
      L.campaigns.unshift({ id: 'K' + (++L.seq), kind, seg: d.pickSegment ? seg : null, startedAt: h, endsAt: h + d.days * DAY() });
      if (d.rep) DCT.sim.customers.changeReputation(state, d.rep);
      DCT.log(state, 'success', 'Campanha no ar: ' + d.name + (seg && d.pickSegment ? ' (' + DCT.data.clientTypes[seg].label + ')' : '') + ' por ' + d.days + ' dias.');
      return ok(d.name + ' lançada.');
    },

    /** Oferta urgente assinada: cobra a taxa e fecha o evento. */
    onAccept(state, offer, contract) {
      if (!offer.urgent) return;
      if (offer.setupFee) DCT.sim.economy.revenue(state, 'Implantação expressa', offer.setupFee);
      const ev = api.ensure(state).list.find((e) => e.kind === 'urgent' && e.data.offer === offer.id && e.status !== 'done');
      if (ev) {
        ev.outcome = { level: 'good', text: contract.client + ' no ar dentro do prazo (taxa de ' + U.fmtMoney(offer.setupFee) + ').' };
        ev.endsAt = state.time.hour;
        api.finish(state, ev);
      }
    },

    // ---------- Ciclos ----------
    hourly(state, snap) {
      const h = state.time.hour;
      for (const ev of api.ensure(state).list) {
        if (ev.status === 'announced' && h >= ev.startsAt) api.start(state, ev);
        if (ev.status === 'active' && ev.kind === 'black_friday') {
          for (const c of state.contracts) {
            if (!E.black_friday.effects.traffic[c.type]) continue;
            const t = ev.data.track[c.id] || (ev.data.track[c.id] = { up: 0, hours: 0, client: c.client, type: c.type });
            t.hours++; t.up += snap.contracts[c.id] ? snap.contracts[c.id].up : 0;
          }
        }
        if (ev.status === 'active' && h >= ev.endsAt) api.finish(state, ev);
        if (ev.kind === 'urgent' && ev.status !== 'done' && !state.offers.some((o) => o.id === ev.data.offer) && h >= ev.endsAt) api.finish(state, ev);
      }
    },
    daily(state) {
      const L = api.ensure(state), h = state.time.hour;
      const p = U.dateParts(h);
      // Black Friday: anunciada no dia 1º de novembro.
      const bf = E.black_friday.calendar;
      if (p.month === bf.month && p.day === bf.announceDay && L.lastBF !== p.year) {
        L.lastBF = p.year;
        api.schedule(state, 'black_friday', { lead: (bf.day - bf.announceDay) * DAY() });
      }
      if (p.totalDays < GRACE_DAYS || !state.floor.length) return;
      const live = api.live(state);
      if (live.filter((e) => e.kind !== 'urgent' && e.kind !== 'black_friday').length >= 2) return;
      for (const [kind, d] of Object.entries(E)) {
        if (d.calendar || live.some((e) => e.kind === kind)) continue;
        if (kind === 'audit' && !api.auditTarget(state)) continue;
        if (kind === 'urgent' && (!state.contracts.length || state.offers.length >= cfg.MAX_OFFERS)) continue;
        if (kind === 'red_flag' && L.list.some((e) => e.kind === 'red_flag' && h - e.endsAt < 20 * DAY())) continue;
        if (U.chance(d.perDay * d.months[p.month - 1])) { api.schedule(state, kind); break; }
      }
    },
  };
  return api;
})();

/** Efeitos combinados de tecnologias, eventos e campanhas. */
DCT.sim.mods = {
  mult(state, key) {
    const skip = key === 'coolingPower' && DCT.sim.events.flag(state, 'noFreeCooling') ? ['freecooling'] : null;
    const climate = key === 'coolingPower' ? DCT.sim.sites.coolingMult(state) : 1; // clima da cidade do site
    const sky = DCT.sim.weather ? DCT.sim.weather.mult(state, key) : 1; // tempo do dia
    return DCT.sim.research.mult(state, key, skip) * DCT.sim.events.mult(state, key) * climate * sky;
  },
  add(state, key) { return DCT.sim.research.add(state, key) + DCT.sim.events.add(state, key) + (DCT.sim.weather ? DCT.sim.weather.add(state, key) : 0); },
};
