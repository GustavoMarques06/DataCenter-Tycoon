/**
 * Clientes e contratos: ofertas, alocação em servidores, faturamento,
 * apuração de SLA mensal, multas, reputação e renovações.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.customers = (function () {
  const EQ = DCT.data.equipment;
  const TYPES = DCT.data.clientTypes;
  const U = DCT.util;
  const cfg = DCT.config;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  function strHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  const api = {
    /** Receita recorrente mensal da empresa (todos os sites). */
    mrr(state) { return DCT.sim.sites.sum(state, (b) => U.sum(b.contracts, (c) => c.monthly)); },
    /** Receita recorrente do site ativo. */
    siteMrr(state) { return U.sum(state.contracts, (c) => c.monthly); },

    /** Recursos consumidos em um servidor pelos contratos hospedados. */
    serverUsage(state, serverId, excludeContractId) {
      const K = DCT.sim.cache, memo = K && K.on && excludeContractId == null;
      if (memo) { const hit = K.usage.get(serverId); if (hit && hit.st === state) return { ...hit.u }; }
      const used = api.serverUsageCalc(state, serverId, excludeContractId);
      if (memo) K.usage.set(serverId, { st: state, u: { ...used } });
      return used;
    },
    serverUsageCalc(state, serverId, excludeContractId) {
      const used = { vcpu: 0, ramGB: 0, storageGB: 0, gpus: 0 };
      for (const c of state.contracts) {
        if (c.serverId !== serverId || c.id === excludeContractId) continue;
        used.vcpu += c.req.vcpu;
        used.ramGB += c.req.ramGB;
        used.storageGB += c.req.storageGB;
        used.gpus += c.req.gpus || 0;
      }
      // Migrações chegando: o destino já reserva CPU e RAM (e o disco, sem Ceph).
      const ceph = DCT.sim.virt.cephOf(state, serverId);
      for (const m of state.migrations) {
        if (m.to !== serverId || m.contract === excludeContractId) continue;
        const c = state.contracts.find((x) => x.id === m.contract);
        if (!c) continue;
        used.vcpu += c.req.vcpu;
        used.ramGB += c.req.ramGB;
        used.gpus += c.req.gpus || 0;
        if (!ceph) used.storageGB += c.req.storageGB;
      }
      return used;
    },

    /** O servidor tem o tipo de GPU que o pedido exige (memória e, se for o caso, NVLink)? */
    gpuKindOk(server, req) {
      if (!req.gpus) return true;
      const s = DCT.sim.hw.specs(server);
      if (!s.gpus || s.gpuMemGB < (req.gpuMemGB || 0)) return false;
      return !req.nvlink || s.gpuForm === 'sxm' || s.gpuForm === 'oam';
    },

    /**
     * GPUs do servidor por cliente (passthrough VFIO): índice da GPU → id do contrato.
     * Os contratos pegam as GPUs na ordem em que foram assinados.
     */
    gpuMap(state, server) {
      const n = DCT.sim.hw.specs(server).gpus || 0;
      const map = Array(n).fill(null);
      let i = 0;
      for (const c of state.contracts) {
        if (c.serverId !== server.id || !c.req.gpus) continue;
        for (let k = 0; k < c.req.gpus && i < n; k++) map[i++] = c.id;
      }
      return map;
    },

    /** Motivo pelo qual o SO do host não serve para o pedido (ou null se serve). */
    osProblem(state, server, req, excludeContractId) {
      if (req.os !== 'windows') return null;
      const os = DCT.sim.hw.osOf(server.config);
      if (os.family !== 'windows') return server.name + ' roda ' + os.short + ': o cliente pede uma VM Windows (instale Windows Server no host).';
      const n = state.contracts.filter((c) => c.serverId === server.id && c.id !== excludeContractId && c.req.os === 'windows').length;
      if (n + 1 > os.maxWinVms) return 'A licença ' + os.short + ' de ' + server.name + ' cobre só ' + os.maxWinVms + ' VMs Windows (use a Datacenter).';
      return null;
    },

    fits(state, server, req, excludeContractId) {
      const s = DCT.sim.hw.specs(server);
      if (server.maint) return false; // host em manutenção não recebe VMs
      if (api.osProblem(state, server, req, excludeContractId)) return false;
      const u = api.serverUsage(state, server.id, excludeContractId);
      if (u.vcpu + req.vcpu > s.vcpu || u.ramGB + req.ramGB > s.ramGB) return false;
      if (req.gpus && (!api.gpuKindOk(server, req) || u.gpus + req.gpus > s.gpus)) return false;
      // Com Ceph, o disco da VM vai para o pool do cluster, não para o host.
      const ceph = DCT.sim.virt.cephOf(state, server.id);
      if (ceph) return DCT.sim.virt.poolFree(state, ceph, excludeContractId) >= req.storageGB;
      return u.storageGB + req.storageGB <= s.storageGB;
    },

    eligibleServers(state, req, excludeContractId) {
      return DCT.sim.infra.servers(state).filter((s) => api.fits(state, s, req, excludeContractId));
    },

    // ---------- Ofertas ----------
    generateOffer(state, forcedType, opts) {
      let typeId = forcedType;
      if (!typeId) {
        const avail = Object.keys(TYPES).filter((k) => TYPES[k].minRep <= state.reputation && DCT.sim.progression.allowed(state, 'client', k));
        typeId = U.pickWeighted(avail, (k) => TYPES[k].weight);
      }
      const t = TYPES[typeId];
      const s = t.scale ? U.rand(t.scale[0], t.scale[1]) : U.rand(0.75, 1.35);
      const used = new Set(state.contracts.concat(state.offers).map((c) => c.client));
      const names = DCT.data.clientNames[typeId].filter((n) => !used.has(n));
      const client = names.length ? U.pick(names) : U.pick(DCT.data.clientNames[typeId]) + ' ' + U.randInt(2, 9);
      const offer = {
        id: DCT.state.newId(state, 'O'),
        client,
        type: typeId,
        req: {
          vcpu: Math.max(1, Math.round(t.vcpu * s)),
          ramGB: Math.max(1, Math.round(t.ramGB * s)),
          storageGB: Math.max(10, U.round(t.storageGB * s, 10)),
          mbps: Math.max(1, Math.round(t.mbps * s)),
          ips: DCT.data.dcim.publicIps[typeId] || 1,
          ...(t.gpus ? { gpus: t.gpus, gpuMemGB: t.gpuMemGB, nvlink: !!t.nvlink } : {}),
        },
        sla: t.sla,
        monthly: Math.max(100, U.round(t.monthly * s * U.rand(0.9, 1.15), 50)),
        months: U.randInt(t.months[0], t.months[1]),
        expiresAt: state.time.hour + (U.randInt(3, 6) + DCT.sim.mods.add(state, 'offerDays')) * cfg.HOURS_PER_DAY,
      };
      if (DCT.sim.endgame) offer.monthly = U.round(offer.monthly * DCT.sim.endgame.premium(state, typeId), 50); // sede Tier IV
      // Parte dos clientes pede VM Windows (sorteio determinístico, sem gastar o gerador aleatório).
      if (t.windows && (strHash(offer.id + ':' + client) % 1000) / 1000 < t.windows) {
        offer.req.os = 'windows';
        offer.monthly = U.round(offer.monthly * 1.12, 50);
      }
      // Concorrentes do segmento mandam propostas para o mesmo cliente.
      offer.bids = DCT.sim.rivals.makeBids(state, offer, { skip: opts && opts.skipRival });
      return offer;
    },

    /** Executado 1x por dia: expira ofertas antigas e gera novas. */
    dailyOffers(state) {
      const h = state.time.hour;
      const expired = state.offers.filter((o) => o.expiresAt <= h);
      state.offers = state.offers.filter((o) => o.expiresAt > h);
      if (expired.length) DCT.log(state, 'info', expired.length + ' oferta(s) de contrato expiraram.');
      // Um rival em apagão empurra clientes para o mercado.
      const outage = Object.keys(DCT.data.rivals).some((id) => DCT.sim.rivals.inOutage(state, id));
      const p = (0.35 + state.reputation / 250 + (outage ? 0.2 : 0)) * DCT.sim.mods.mult(state, 'offerRate');
      if (state.offers.length < cfg.MAX_OFFERS && U.chance(p)) {
        const o = api.generateOffer(state, DCT.sim.events.pickSegment(state));
        state.offers.push(o);
        DCT.log(state, 'info', 'Nova oferta: ' + o.client + ' (' + TYPES[o.type].label + ') — ' + U.fmtMoney(o.monthly) + '/mês.');
      }
    },

    /** O servidor escolhido pode receber o cliente? */
    canAccept(state, o, serverId) {
      const srv = DCT.sim.infra.deviceById(state, serverId);
      if (!srv || EQ[srv.model].category !== 'server') return fail('Selecione um servidor.');
      if (srv.maint) return fail(srv.name + ' está em modo de manutenção.');
      const osp = api.osProblem(state, srv, o.req);
      if (osp) return fail(osp);
      if (!api.fits(state, srv, o.req)) return fail(srv.name + ' não tem recursos livres suficientes.');
      const ipOk = DCT.sim.dcim.canAssignTenant(state, o.req);
      if (!ipOk.ok) return ipOk;
      return ok('');
    },

    /** Assina o contrato pelo valor da oferta (o cliente já escolheu você). */
    accept(state, offerId, serverId) {
      const o = state.offers.find((x) => x.id === offerId);
      if (!o) return fail('Oferta não encontrada ou expirada.');
      const v = api.canAccept(state, o, serverId);
      if (!v.ok) return v;
      const srv = DCT.sim.infra.deviceById(state, serverId);
      state.offers.splice(state.offers.indexOf(o), 1);
      const c = {
        id: DCT.state.newId(state, 'C'),
        client: o.client, type: o.type, req: o.req, sla: o.sla, monthly: o.monthly,
        months: o.months, monthsLeft: o.months, serverId,
        hoursUp: 0, hoursTotal: 0, startedAt: state.time.hour, lastAvailability: null, breaches: 0,
      };
      state.contracts.push(c);
      DCT.sim.dcim.assignTenant(state, c);
      DCT.sim.events.onAccept(state, o, c);
      DCT.log(state, 'success', 'Contrato assinado com ' + c.client + ' (' + U.fmtMoney(c.monthly) + '/mês, SLA ' + U.fmtPct(c.sla) + ') hospedado em ' + srv.name + '.');
      return ok('Contrato com ' + c.client + ' assinado.', { id: c.id });
    },

    decline(state, offerId) {
      const idx = state.offers.findIndex((x) => x.id === offerId);
      if (idx < 0) return fail('Oferta não encontrada.');
      const o = state.offers.splice(idx, 1)[0];
      return ok('Oferta de ' + o.client + ' recusada.');
    },

    /** Migra a VM: a quente dentro de um cluster, a frio (com parada) fora dele. */
    migrate(state, contractId, serverId, opts) {
      return DCT.sim.virt.migrate(state, contractId, serverId, opts);
    },

    cancel(state, contractId) {
      const c = state.contracts.find((x) => x.id === contractId);
      if (!c) return fail('Contrato não encontrado.');
      const penalty = c.monthly * cfg.CANCEL_PENALTY_MONTHS;
      DCT.sim.economy.expense(state, 'Multas contratuais', penalty);
      api.removeContract(state, c);
      api.changeReputation(state, -3);
      DCT.log(state, 'warn', 'Contrato com ' + c.client + ' cancelado. Multa de ' + U.fmtMoney(penalty) + ' e perda de reputação.');
      return ok('Contrato cancelado.');
    },

    /** Remove o contrato e libera VLAN, prefixo e IPs do tenant. */
    removeContract(state, c) {
      const i = state.contracts.indexOf(c);
      if (i >= 0) state.contracts.splice(i, 1);
      state.migrations = state.migrations.filter((m) => m.contract !== c.id);
      DCT.sim.dcim.releaseTenant(state, c.id);
      DCT.sim.incidents.forgetContract(state, c.id);
    },

    changeReputation(state, delta) {
      state.reputation = U.clamp(Math.round((state.reputation + delta) * 10) / 10, 0, 100);
    },

    // ---------- Ciclos ----------
    /** Contabiliza a disponibilidade da hora para cada contrato. */
    hourly(state, snap) {
      for (const c of state.contracts) {
        const info = snap.contracts[c.id];
        c.hoursTotal += 1;
        c.hoursUp += info ? info.up : 0;
      }
    },

    dailyBilling(state) {
      for (const c of state.contracts) DCT.sim.economy.revenue(state, 'Contratos', c.monthly / cfg.DAYS_PER_MONTH);
    },

    /** Fechamento mensal: SLA, multas, reputação, término e renovação. */
    /** Crédito de SLA (fração da mensalidade) pelo quanto a disponibilidade ficou abaixo do contratado. */
    slaCredit(diff) { return diff < 0.5 ? 0.1 : diff < 1.5 ? 0.25 : diff < 5 ? 0.5 : 1; },

    monthlyReview(state) {
      // Reputação do mês: média ponderada pela receita, para que uma única queda
      // não multiplique a perda pelo número de clientes.
      // (somada em todos os sites: cada site pesa pela sua parte da receita)
      const total = DCT.sim.sites.sum(state, (b) => U.sum(b.contracts, (c) => (c.hoursTotal > 0 ? c.monthly : 0)));
      let repDelta = 0;
      for (const c of state.contracts.slice()) {
        if (c.hoursTotal > 0) {
          const avail = (100 * c.hoursUp) / c.hoursTotal;
          const w = total ? c.monthly / total : 0;
          c.lastAvailability = avail;
          if (avail + 1e-9 < c.sla) {
            const diff = c.sla - avail;
            const penalty = c.monthly * api.slaCredit(diff);
            DCT.sim.economy.expense(state, 'Multas de SLA', penalty);
            repDelta -= w * (diff > 1 ? 12 : 6);
            c.breaches++;
            state.stats.slaBreaches++;
            DCT.log(state, 'error', 'SLA violado com ' + c.client + ': ' + U.fmtPct(avail, 3) + ' de ' + U.fmtPct(c.sla) + '. Multa de ' + U.fmtMoney(penalty) + '.');
            const to = DCT.sim.rivals.poachAfterBreach(state, c, diff);
            if (to) {
              api.removeContract(state, c);
              DCT.log(state, 'error', c.client + ' rescindiu o contrato por descumprimento do SLA e migrou para a ' + DCT.data.rivals[to].name + '.');
              continue;
            }
          } else {
            repDelta += w * (c.sla >= 99.9 ? 4 : 3);
          }
        }
        c.hoursUp = 0;
        c.hoursTotal = 0;
        c.monthsLeft--;
        if (c.monthsLeft <= 0) {
          if (U.chance(DCT.sim.rivals.renewChance(state, c))) {
            c.monthsLeft = c.months;
            api.changeReputation(state, 1);
            DCT.log(state, 'success', c.client + ' renovou o contrato por mais ' + c.months + ' meses.');
          } else {
            api.removeContract(state, c);
            state.stats.contractsCompleted++;
            const to = DCT.sim.rivals.takerFor(state, c.type);
            if (to) DCT.sim.rivals.gain(state, to, c.monthly, true);
            DCT.log(state, 'info', 'Contrato com ' + c.client + ' encerrado' + (c.breaches ? ' (o cliente não renovou após violações de SLA)' : '') + (to ? ': migrou para a ' + DCT.data.rivals[to].name : '') + '.');
          }
          c.breaches = 0;
        }
      }
      if (repDelta) api.changeReputation(state, repDelta);
    },
  };
  return api;
})();
