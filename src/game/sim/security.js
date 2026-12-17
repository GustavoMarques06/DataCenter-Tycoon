/**
 * Segurança: ataques DDoS, gerência exposta do roteador de borda e
 * atualizações de segurança dos hosts.
 *
 * DDoS: incidente 'ddos' contra o IP público de um cliente. O tráfego do
 * ataque entra no link junto com o dos clientes (snapshot: demandMbps), então
 * um ataque de poucos Gbps derruba todo mundo num link de 100 Mbps. Defesas:
 *  - blackhole (RTBH): a operadora descarta tudo que vai para o IP atacado;
 *    o resto da sala volta, mas aquele cliente fica fora até tirar o blackhole.
 *    Pelo portal da operadora (1 h, sai sozinho no fim do ataque) ou pelo
 *    terminal do roteador de borda (na hora, fica até ser removido).
 *  - scrubbing avulso: a operadora limpa o tráfego e o cliente segue no ar.
 *  - plano Anti-DDoS: limpeza automática até o limite do plano.
 *
 * Borda: o roteador que termina o circuito vem com os serviços de gerência
 * (telnet, ftp, www, api, winbox) abertos para a internet. Sem fechar,
 * botnets o invadem (incidente 'router_botnet'): ele passa a disparar ataques,
 * consome o link e, depois de 12 h, a operadora suspende o circuito por abuso.
 *
 * Hosts: boletins de segurança chegam de tempos em tempos. Depois que a falha
 * passa a ser explorada, host sem a correção pode ser invadido (incidente
 * 'host_compromise': minerador de criptomoeda roubando CPU das VMs).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.security = (function () {
  const D = () => DCT.data.security;
  const U = DCT.util;
  const ok = (msg) => ({ ok: true, msg });
  const fail = (msg) => ({ ok: false, msg });
  const infra = () => DCT.sim.infra;
  const inc = () => DCT.sim.incidents;
  const DAY = 24;
  const GRACE_DDOS = 30 * DAY;
  const GRACE_BOTNET = 20 * DAY;
  const SUSPEND_AFTER = 12;
  const LEAK_AFTER = 48;
  /** Chance diária de DDoS = ATTACK_RATE × √W (W = soma dos pesos dos clientes como alvo): ~1 a cada 5 meses com 5 clientes, ~1 a cada 2 meses com 35. */
  const ATTACK_RATE = 0.003;
  /** Serviços de gerência do RouterOS e se vêm ligados de fábrica. */
  const ROS_SERVICES = [
    { name: 'telnet', port: 23, on: true, risky: true },
    { name: 'ftp', port: 21, on: true, risky: true },
    { name: 'www', port: 80, on: true, risky: true },
    { name: 'ssh', port: 22, on: true, risky: false },
    { name: 'www-ssl', port: 443, on: false, risky: true },
    { name: 'api', port: 8728, on: true, risky: true },
    { name: 'winbox', port: 8291, on: true, risky: true },
    { name: 'api-ssl', port: 8729, on: true, risky: true },
  ];

  const api = {
    ROS_SERVICES,
    SUSPEND_AFTER,
    initial() {
      return { plan: 'none', blackholes: [], hardened: {}, ros: {}, cisco: {}, advisories: [], seq: 0, suspended: null, nextAdvisory: 45 * DAY, stats: { attacks: 0, mitigated: 0, compromises: 0 } };
    },
    ensure(state) {
      if (!state.security) state.security = api.initial();
      return state.security;
    },

    // ---------------- Consultas ----------------
    /** Roteadores que terminam circuitos da operadora (a borda exposta à internet). */
    edges(state) {
      const ids = [state.isp.term, state.isp.redundantTerm].filter(Boolean).map((t) => t.dev);
      return [...new Set(ids)].map((id) => infra().deviceById(state, id)).filter(Boolean);
    },
    contractIp(state, c) {
      const ip = state.ipam.ips.find((i) => i.tenant === c.id && i.role === 'vip');
      return ip ? ip.address : null;
    },
    ipOwner(state, ip) {
      const a = state.ipam.ips.find((i) => i.address === ip && i.tenant);
      return a ? state.contracts.find((c) => c.id === a.tenant) || null : null;
    },
    attacks(state) { return state.incidents.filter((i) => i.kind === 'ddos' && i.status !== 'resolved'); },
    blackhole(state, ip) { return api.ensure(state).blackholes.find((b) => b.ip === ip) || null; },
    /** Blackhole valendo (o do portal leva 1 h para entrar). */
    blackholed(state, ip) { const b = api.blackhole(state, ip); return !!b && state.time.hour >= b.at; },
    plan(state) { return D().plans[api.ensure(state).plan]; },
    monthlyCost(state) { return api.plan(state).monthly; },

    /** Como está o ataque agora: { kind, residualGbps, label }. */
    mitigation(state, a) {
      const h = state.time.hour;
      if (api.blackholed(state, a.ip)) return { kind: 'rtbh', residualGbps: 0, label: 'Descartado na operadora (blackhole)' };
      if (a.flowspec != null) { const V = D().vectors[a.vector]; return { kind: 'flowspec', residualGbps: 0, label: 'Filtrado por FlowSpec na operadora (UDP origem ' + V.sport + ' → ' + a.ip + '/32)' }; }
      if (a.scrubAt != null && h >= a.scrubAt) return { kind: 'scrub', residualGbps: 0, label: 'Limpo no centro de scrubbing (avulso)' };
      const P = api.plan(state);
      if (P.capGbps && h >= a.openedAt + P.delay) {
        const r = Math.max(0, a.gbps - P.capGbps);
        return r ? { kind: 'partial', residualGbps: r, label: 'Acima do limite do plano: ' + U.fmtNum(r, 1) + ' Gbps passam' } : { kind: 'plan', residualGbps: 0, label: 'Filtrado pelo plano ' + P.name };
      }
      if (a.scrubAt != null) return { kind: 'pending', residualGbps: a.gbps, label: 'Desvio para o scrubbing em andamento' };
      const b = api.blackhole(state, a.ip);
      if (b) return { kind: 'pending', residualGbps: a.gbps, label: 'Blackhole solicitado à operadora' };
      return { kind: 'none', residualGbps: a.gbps, label: 'Sem mitigação: o ataque chega inteiro ao link' };
    },
    /** Tráfego hostil que entra no link (Mbps): ataques não mitigados + roteador em botnet. */
    hostileMbps(state) {
      let mbps = 0;
      for (const a of api.attacks(state)) mbps += api.mitigation(state, a).residualGbps * 1000;
      const plan = DCT.data.ispPlans[state.isp.plan];
      if (state.incidents.some((i) => i.kind === 'router_botnet' && i.status === 'open')) mbps += (plan.mbps || 0) * 0.6;
      return mbps;
    },
    /** Hosts com minerador (para o snapshot: CPU roubada das VMs). */
    compromisedHosts(state) {
      return new Set(state.incidents.filter((i) => i.kind === 'host_compromise' && i.status === 'open').map((i) => i.targetId));
    },

    // ---------------- DDoS ----------------
    startAttack(state, contract, vectorId, opts) {
      opts = opts || {};
      const V = D().vectors[vectorId];
      const ip = api.contractIp(state, contract);
      if (!V || !ip) return null;
      const scale = D().levelScale[(state.level || 1) - 1] || 1;
      const gbps = opts.gbps != null ? opts.gbps : Math.round(U.rand(V.gbps[0], V.gbps[1]) * scale * 10) / 10;
      const hours = opts.hours != null ? opts.hours : U.randInt(V.hours[0], V.hours[1]);
      const S = api.ensure(state);
      S.stats.attacks++;
      const pps = Math.round((gbps * 1e9) / 8 / (V.proto === 'TCP' ? 60 : 1100));
      const a = inc().open(state, 'ddos', null, { contract: contract.id, client: contract.client, ip, vector: vectorId, gbps, pps, autoEndsAt: state.time.hour + hours, scrubAt: null });
      return a;
    },
    /** Pede blackhole do IP. by: 'portal' (operadora, 1 h; sai no fim do ataque) ou 'router' (terminal, na hora). */
    addBlackhole(state, ip, by) {
      const S = api.ensure(state);
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip || '')) return fail('Endereço inválido.');
      if (!api.ipOwner(state, ip) && !api.attacks(state).some((a) => a.ip === ip)) return fail('O IP ' + ip + ' não é de um cliente seu.');
      if (api.blackhole(state, ip)) return fail(ip + ' já está em blackhole.');
      const a = api.attacks(state).find((x) => x.ip === ip);
      S.blackholes.push({ ip, by, at: state.time.hour + (by === 'portal' ? 1 : 0), attack: a ? a.id : null, since: state.time.hour });
      const c = api.ipOwner(state, ip);
      DCT.log(state, 'warn', 'Blackhole de ' + ip + '/32' + (c ? ' (' + c.client + ')' : '') + (by === 'portal' ? ' pedido no portal da operadora (entra em ~1 h).' : ' anunciado pelo roteador de borda (community 65535:666).') + ' Todo o tráfego para esse IP é descartado, inclusive o legítimo.');
      return ok(by === 'portal' ? 'Blackhole solicitado à operadora.' : 'Blackhole anunciado.');
    },
    removeBlackhole(state, ip) {
      const S = api.ensure(state);
      const b = api.blackhole(state, ip);
      if (!b) return fail(ip + ' não está em blackhole.');
      S.blackholes = S.blackholes.filter((x) => x !== b);
      const c = api.ipOwner(state, ip);
      DCT.log(state, 'info', 'Blackhole de ' + ip + ' removido' + (c ? ': ' + c.client + ' volta a receber tráfego' : '') + '.');
      return ok('Blackhole removido.');
    },
    /** FlowSpec (RFC 8955): com ASN próprio, você anuncia por BGP um filtro do vetor e a operadora descarta só o ataque. */
    flowspecBlock(state, a) {
      if (!a) return 'Ataque não encontrado.';
      if (a.flowspec != null) return 'A regra FlowSpec já foi anunciada.';
      if (!DCT.sim.bgp.asn(state)) return 'FlowSpec precisa de ASN próprio e sessão BGP com a operadora (DCIM › Internet).';
      if (!state.isp.term) return 'O circuito não está terminado num roteador.';
      const V = D().vectors[a.vector];
      if (V.proto !== 'UDP' || !V.sport) return V.name + ' chega na mesma porta do tráfego legítimo (' + V.proto + ' ' + (V.dport || '') + '): um filtro derrubaria o cliente junto. Use scrubbing.';
      return '';
    },
    flowspec(state, attackId) {
      const a = state.incidents.find((i) => i.id === attackId && i.kind === 'ddos' && i.status !== 'resolved');
      const b = api.flowspecBlock(state, a);
      if (b) return fail(b);
      const V = D().vectors[a.vector];
      a.flowspec = state.time.hour;
      DCT.log(state, 'info', 'FlowSpec anunciado às operadoras: descartar UDP com porta de origem ' + V.sport + ' para ' + a.ip + '/32. O tráfego legítimo de ' + a.client + ' segue normal.');
      return ok('Regra FlowSpec anunciada.');
    },
    scrubOnce(state, attackId) {
      const a = state.incidents.find((i) => i.id === attackId && i.kind === 'ddos' && i.status !== 'resolved');
      if (!a) return fail('Ataque não encontrado.');
      if (a.scrubAt != null) return fail('O scrubbing já foi contratado para este ataque.');
      const cost = D().SCRUB_ONCE;
      if (state.money < cost) return fail('Saldo insuficiente para o scrubbing (' + U.fmtMoney(cost) + ').');
      DCT.sim.economy.expense(state, 'Segurança', cost);
      a.scrubAt = state.time.hour + D().SCRUB_DELAY;
      DCT.log(state, 'info', 'Scrubbing avulso contratado (' + U.fmtMoney(cost) + '): a operadora desvia o tráfego de ' + a.ip + ' por BGP para o centro de limpeza (~1 h).');
      return ok('Scrubbing contratado.');
    },
    setPlan(state, planId) {
      const S = api.ensure(state);
      const P = D().plans[planId];
      if (!P) return fail('Plano inválido.');
      if (S.plan === planId) return fail('Este já é o plano atual.');
      if (planId !== 'none' && state.isp.plan === 'none') return fail('Contrate um link de internet primeiro.');
      S.plan = planId;
      DCT.log(state, 'info', planId === 'none' ? 'Proteção Anti-DDoS cancelada.' : 'Proteção Anti-DDoS contratada: ' + P.name + ' (' + U.fmtMoney(P.monthly) + '/mês, até ' + P.capGbps + ' Gbps).');
      return ok(planId === 'none' ? 'Proteção cancelada.' : 'Plano ' + P.name + ' contratado.');
    },

    // ---------------- Borda ----------------
    isHardened(state, dev) { return !!(dev && api.ensure(state).hardened[dev.id]); },
    /** Estado dos serviços e do firewall de um RouterOS. */
    ros(state, dev) {
      const S = api.ensure(state);
      if (!S.ros[dev.id]) S.ros[dev.id] = { disabled: ROS_SERVICES.filter((s) => !s.on).map((s) => s.name), restricted: {}, fwDropWan: false, sched: false, user: false };
      return S.ros[dev.id];
    },
    rosExposed(state, dev) {
      const r = api.ros(state, dev);
      if (r.fwDropWan) return [];
      return ROS_SERVICES.filter((s) => s.risky && !r.disabled.includes(s.name) && !r.restricted[s.name]).map((s) => s.name);
    },
    junos(state, dev) {
      const S = api.ensure(state);
      if (!S.junos) S.junos = {};
      if (!S.junos[dev.id]) S.junos[dev.id] = { telnet: true, web: true };
      return S.junos[dev.id];
    },
    cisco(state, dev) {
      const S = api.ensure(state);
      if (!S.cisco[dev.id]) S.cisco[dev.id] = { http: true, https: true };
      return S.cisco[dev.id];
    },
    /** Reavalia a borda depois de uma mudança pelo terminal. */
    recheck(state, dev) {
      const S = api.ensure(state);
      const os = DCT.data.dcim.os[dev.model];
      let hard = S.hardened[dev.id];
      if (os === 'routeros') hard = api.rosExposed(state, dev).length === 0;
      else if (os === 'iosxe') { const c = api.cisco(state, dev); hard = !c.http && !c.https; }
      else if (os === 'junos') { const j = api.junos(state, dev); hard = !j.telnet && !j.web; }
      if (hard && !S.hardened[dev.id]) {
        S.hardened[dev.id] = true;
        DCT.log(state, 'success', dev.name + ': gerência fechada para a internet.');
      } else if (!hard && S.hardened[dev.id]) {
        delete S.hardened[dev.id];
        DCT.log(state, 'warn', dev.name + ': serviços de gerência expostos de novo para a internet.');
      }
      api.tryCleanRouter(state, dev);
    },
    /** Técnico remoto fecha a gerência (desliga serviços e cria regra de input na WAN). */
    harden(state, devId) {
      const dev = infra().deviceById(state, devId);
      if (!dev) return fail('Equipamento inexistente.');
      const S = api.ensure(state);
      if (S.hardened[dev.id]) return fail(dev.name + ' já está com a gerência fechada.');
      const cost = D().HARDEN_COST;
      if (state.money < cost) return fail('Saldo insuficiente (' + U.fmtMoney(cost) + ').');
      DCT.sim.economy.expense(state, 'Segurança', cost);
      S.hardened[dev.id] = true;
      const r = S.ros[dev.id];
      if (r) { r.fwDropWan = true; }
      if (S.cisco[dev.id]) Object.assign(S.cisco[dev.id], { http: false, https: false });
      if (S.junos && S.junos[dev.id]) Object.assign(S.junos[dev.id], { telnet: false, web: false });
      DCT.log(state, 'success', 'Técnico remoto fechou a gerência de ' + dev.name + ' para a internet (' + U.fmtMoney(cost) + ').');
      api.tryCleanRouter(state, dev);
      return ok('Gerência de ' + dev.name + ' fechada.');
    },
    /** Pelo terminal: agendador e usuário do invasor removidos + gerência fechada → limpo. */
    tryCleanRouter(state, dev) {
      const i = state.incidents.find((x) => x.kind === 'router_botnet' && x.targetId === dev.id && x.status === 'open');
      if (!i) return false;
      const r = api.ros(state, dev);
      if (!(r.sched && r.user && api.isHardened(state, dev))) return false;
      inc().resolve(state, i, dev.name + ' limpo pelo terminal: agendador e usuário do invasor removidos e gerência fechada.');
      return true;
    },

    // ---------------- Hosts ----------------
    advisory(state, id) { return api.ensure(state).advisories.find((a) => a.id === id) || null; },
    publish(state, kind) {
      const S = api.ensure(state);
      const A = D().advisories[kind];
      const hosts = infra().servers(state).map((d) => d.id);
      if (!A || !hosts.length) return null;
      const h = state.time.hour;
      const adv = { id: 'SEC-' + (++S.seq), kind, at: h, exploitAt: h + U.randInt(4, 10) * DAY, hosts, patched: [], pending: [] };
      S.advisories.unshift(adv);
      if (S.advisories.length > 12) S.advisories.length = 12;
      DCT.log(state, 'warn', 'Boletim de segurança ' + adv.id + ': ' + A.name + ' (' + A.pkg + '). ' + hosts.length + ' host(s) afetado(s); a exploração costuma começar em poucos dias (Segurança).');
      return adv;
    },
    hostStatus(state, adv, devId) {
      if (!adv.hosts.includes(devId) || adv.patched.includes(devId)) return 'patched';
      return adv.pending.includes(devId) ? 'reboot' : 'vulnerable';
    },
    exploited(state, adv) { return state.time.hour >= adv.exploitAt; },
    /** Boletins com exploração ativa em que o host ainda não está corrigido. */
    openFor(state, devId) {
      return api.ensure(state).advisories.filter((a) => api.exploited(state, a) && api.hostStatus(state, a, devId) !== 'patched');
    },
    pendingCount(state) {
      let n = 0;
      for (const a of api.ensure(state).advisories) for (const id of a.hosts) if (infra().deviceById(state, id) && api.hostStatus(state, a, id) !== 'patched') n++;
      return n;
    },
    /** Instala o pacote. via 'terminal' (apt): o kernel fica pendente até o reboot. via 'support'/'auto': reinicia na hora se precisar. */
    patch(state, advId, devId, via) {
      const adv = api.advisory(state, advId);
      const dev = infra().deviceById(state, devId);
      if (!adv || !dev) return fail('Boletim ou host inexistente.');
      const st = api.hostStatus(state, adv, devId);
      if (st === 'patched') return fail(dev.name + ' já está corrigido.');
      const A = D().advisories[adv.kind];
      if (via !== 'terminal') {
        const auto = DCT.sim.research.flag(state, 'autoSoftware');
        const cost = auto ? 0 : D().PATCH_COST;
        if (state.money < cost) return fail('Saldo insuficiente (' + U.fmtMoney(cost) + ').');
        if (cost) DCT.sim.economy.expense(state, 'Segurança', cost);
        if (A.reboot) {
          adv.pending = adv.pending.filter((x) => x !== devId);
          adv.patched.push(devId);
          if (!dev.adminOff) DCT.sim.dcim.serverPower(state, devId, 'cycle');
          DCT.log(state, 'info', A.pkg + ' atualizado em ' + dev.name + (auto ? ' (Ansible)' : ' pelo suporte (' + U.fmtMoney(cost) + ')') + '; o host reiniciou para carregar o kernel novo.');
        } else {
          adv.patched.push(devId);
          DCT.log(state, 'info', A.pkg + ' atualizado em ' + dev.name + (auto ? ' (Ansible)' : ' pelo suporte (' + U.fmtMoney(cost) + ')') + ', sem parar as VMs.');
        }
        return ok(dev.name + ' atualizado.');
      }
      if (A.reboot) { if (!adv.pending.includes(devId)) adv.pending.push(devId); }
      else adv.patched.push(devId);
      return ok('');
    },
    /** apt upgrade: instala tudo o que está pendente no host. Retorna os pacotes. */
    aptUpgrade(state, devId, only) {
      const out = [];
      for (const adv of api.ensure(state).advisories) {
        if (api.hostStatus(state, adv, devId) !== 'vulnerable') continue;
        const A = D().advisories[adv.kind];
        if (only && only !== A.pkg) continue;
        api.patch(state, adv.id, devId, 'terminal');
        out.push({ pkg: A.pkg, reboot: A.reboot, adv });
      }
      return out;
    },
    /** O host ligou de novo: kernel pendente passa a valer. */
    onBoot(state, devId) {
      for (const adv of api.ensure(state).advisories) {
        if (!adv.pending.includes(devId)) continue;
        adv.pending = adv.pending.filter((x) => x !== devId);
        adv.patched.push(devId);
      }
    },
    /** Novo host instalado já vem com as atualizações publicadas. */
    onInstall(state, devId) {
      for (const adv of api.ensure(state).advisories) if (!adv.hosts.includes(devId)) { adv.hosts.push(devId); adv.patched.push(devId); }
    },
    /** Terminal: kill no processo do minerador. Volta em 1 h se o cron não for limpo. */
    killMiner(state, devId) {
      const i = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === devId && x.status === 'open');
      if (!i) return false;
      i.killed = state.time.hour;
      api.tryCleanHost(state, i);
      return true;
    },
    removeCron(state, devId) {
      const i = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === devId && x.status === 'open');
      if (!i) return false;
      i.cron = true;
      api.tryCleanHost(state, i);
      return true;
    },
    tryCleanHost(state, i) {
      if (i.killed == null || !i.cron) return false;
      const dev = infra().deviceById(state, i.targetId);
      inc().resolve(state, i, 'Minerador removido de ' + dev.name + ' pelo terminal. ' + (api.openFor(state, dev.id).length ? 'Atualize o host, senão ele volta a ser invadido.' : ''));
      return true;
    },
    /** Reparo concluído (reinstalação): host atualizado ou roteador com a gerência fechada. */
    onRepaired(state, i) {
      const S = api.ensure(state);
      if (i.kind === 'host_compromise') {
        for (const adv of S.advisories) if (adv.hosts.includes(i.targetId) && !adv.patched.includes(i.targetId)) { adv.pending = adv.pending.filter((x) => x !== i.targetId); adv.patched.push(i.targetId); }
      }
      if (i.kind === 'router_botnet') {
        S.hardened[i.targetId] = true;
        const dev = infra().deviceById(state, i.targetId);
        if (dev && S.ros[dev.id]) Object.assign(S.ros[dev.id], { fwDropWan: true, sched: false, user: false });
        if (dev && S.cisco[dev.id]) Object.assign(S.cisco[dev.id], { http: false, https: false });
      }
      if (S.suspended === i.id) {
        S.suspended = null;
        DCT.log(state, 'success', 'A operadora reativou o circuito após a limpeza do roteador.');
      }
    },

    // ---------------- Ciclo ----------------
    hourly(state, snap) {
      const S = api.ensure(state);
      const h = state.time.hour;
      // Blackholes do portal saem quando o ataque acaba.
      for (const b of S.blackholes.slice()) {
        if (b.by !== 'portal' || !b.attack) continue;
        const a = state.incidents.find((x) => x.id === b.attack);
        if (!a || a.status === 'resolved') {
          S.blackholes = S.blackholes.filter((x) => x !== b);
          DCT.log(state, 'info', 'O ataque contra ' + b.ip + ' acabou e a operadora retirou o blackhole.');
        }
      }
      // Ataques que terminam: contam como mitigados se nada passou.
      for (const a of state.incidents) {
        if (a.kind !== 'ddos' || a.status === 'resolved') continue;
        const m = api.mitigation(state, a);
        if (m.kind !== 'none' && m.kind !== 'pending' && !a.mitigated) { a.mitigated = m.kind; if (m.kind !== 'partial') S.stats.mitigated++; }
      }
      // Roteador em botnet: a operadora suspende o circuito por abuso.
      for (const i of state.incidents) {
        if (i.kind === 'router_botnet' && i.status === 'open' && !S.suspended && h - i.openedAt >= SUSPEND_AFTER) {
          S.suspended = i.id;
          DCT.log(state, 'error', 'A operadora suspendeu o circuito por abuso: o roteador está disparando ataques. O link volta depois da limpeza.');
        }
        if (i.kind === 'host_compromise' && i.status === 'open') {
          if (i.killed != null && !i.cron && h - i.killed >= 1) {
            i.killed = null;
            DCT.log(state, 'warn', 'O minerador voltou em ' + (infra().deviceById(state, i.targetId) || {}).name + ': uma entrada no crontab o relança a cada minuto.');
          }
          if (!i.leak && h - i.openedAt >= LEAK_AFTER) {
            i.leak = true;
            DCT.sim.customers.changeReputation(state, -3);
            DCT.log(state, 'error', 'A invasão de ' + (infra().deviceById(state, i.targetId) || {}).name + ' chegou aos clientes: −3 de reputação.');
          }
        }
      }
      if (S.suspended && !state.incidents.some((i) => i.id === S.suspended && i.status !== 'resolved')) S.suspended = null;
      if (state.tutorial && state.tutorial.active) return;

      // Boletins de segurança
      if (h >= S.nextAdvisory && infra().servers(state).length) {
        const kinds = Object.keys(D().advisories);
        api.publish(state, U.pickWeighted(kinds, (k) => D().advisories[k].weight));
        S.nextAdvisory = h + U.randInt(40, 70) * DAY;
      }
      // DDoS contra clientes
      if (h >= GRACE_DDOS && state.isp.plan !== 'none' && api.attacks(state).length < 2) {
        const W = U.sum(state.contracts, (c) => D().targetWeight[c.type] || 1);
        if (W > 0 && U.chance((ATTACK_RATE / DAY) * Math.sqrt(W))) {
          const pick = U.pick(state.contracts.flatMap((c) => Array(Math.max(1, Math.round((D().targetWeight[c.type] || 1) * 5))).fill(c)));
          const vecs = Object.keys(D().vectors).filter((v) => (D().vectors[v].minLevel || 1) <= (state.level || 1));
          api.startAttack(state, pick, U.pickWeighted(vecs, (k) => D().vectors[k].weight));
        }
      }
      // Gerência exposta → botnet
      if (h >= GRACE_BOTNET) {
        for (const dev of api.edges(state)) {
          if (api.isHardened(state, dev) || dev.status !== 'ok') continue;
          if (state.incidents.some((i) => i.kind === 'router_botnet' && i.targetId === dev.id && i.status !== 'resolved')) continue;
          if (U.chance(1 / (150 * DAY))) {
            const r = api.ros(state, dev);
            r.sched = false; r.user = false;
            S.stats.compromises++;
            inc().open(state, 'router_botnet', dev.id);
          }
        }
      }
      // Hosts sem correção com exploração ativa
      const edgeSafe = api.edges(state).every((d) => api.isHardened(state, d));
      for (const srv of infra().servers(state)) {
        if (srv.status !== 'ok' || !api.openFor(state, srv.id).length) continue;
        if (state.incidents.some((i) => i.kind === 'host_compromise' && i.targetId === srv.id && i.status !== 'resolved')) continue;
        if (U.chance((1 / (40 * DAY)) * (edgeSafe ? 0.3 : 1))) {
          S.stats.compromises++;
          DCT.sim.customers.changeReputation(state, -1);
          inc().open(state, 'host_compromise', srv.id, { killed: null, cron: false, pid: 3000 + U.randInt(0, 6000) });
        }
      }
      void snap;
    },
  };
  return api;
})();
