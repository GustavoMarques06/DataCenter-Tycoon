/**
 * Incidentes operacionais com falhas realistas por componente.
 *
 * Cada componente tem uma taxa anual de falha (AFR) real; o jogo a acelera por
 * FAILURE_ACCEL para que os eventos ocorram em ritmo jogável. A probabilidade
 * cresce com a temperatura de entrada e a idade do equipamento.
 *
 * O efeito de uma falha depende da redundância configurada:
 *  - disco: o RAID absorve até `tolerance` discos; acima disso o array é perdido
 *  - fonte: com 2 fontes (1+1) o servidor segue no ar, sem redundância
 *  - memória (ECC não corrigível) e placa-mãe derrubam o servidor
 *  - ventoinha: servidor segue no ar, mas esquenta
 *  - GPU (Xid 79): só o cliente daquela GPU cai; a troca desliga o servidor inteiro
 *  - fontes N+N (4 ou 6 fontes): o servidor cai quando as que sobram não aguentam a carga
 *
 * Fluxo: open -> (ação) repairing -> [rebuilding, só discos] -> resolved.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.incidents = (function () {
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;
  const cfg = DCT.config;
  const ok = (msg) => ({ ok: true, msg });
  const fail = (msg) => ({ ok: false, msg });
  const HOURS_PER_YEAR = 8760;
  const FAN_AFR = 1.5;     // % ao ano por ventoinha (1 conjunto por U)
  const BOARD_AFR = 0.6;   // % ao ano
  const HW_KINDS = new Set(['disk_failure', 'array_failure', 'psu_failure', 'memory_failure', 'memory_ce', 'gpu_failure', 'fan_failure', 'board_failure', 'cable_failure']);
  const LABOR = 350;       // mão de obra terceirizada de troca de peça, R$
  const PDU_AFR = 0.8;     // % ao ano por disjuntor de PDU
  const FM200_RECHARGE = 18000; // recarga dos cilindros de agente limpo, R$
  const FIRE_FROM_UPS = 0.04;   // fração das falhas de UPS que viram fuga térmica nas baterias
  const FIRE_HOT_P = 1 / (24 * 40); // por hora, fonte de servidor com entrada de ar >= 40 °C

  const cfgOf = (state, inc) => {
    const d = DCT.sim.infra.deviceById(state, inc.targetId);
    return d && d.config ? d.config : null;
  };

  const KINDS = {
    disk_failure: {
      title: 'Falha de disco', impact: 'Array RAID degradado: sem tolerância a nova falha até o rebuild terminar', multi: true,
      effect: 'degraded',
      actions: [{ id: 'replace', label: 'Substituir disco (hot-swap)', hours: 2, cost: (s, i) => HW.drives[cfgOf(s, i).drive].price + LABOR }],
    },
    array_failure: {
      title: 'Perda do array RAID', impact: 'Falhas além da tolerância do RAID: dados perdidos e servidor fora do ar',
      effect: 'down',
      actions: [{ id: 'rebuild', label: 'Trocar discos, recriar array e reinstalar', hours: 24, cost: (s, i) => HW.drives[cfgOf(s, i).drive].price * 2 + 2500 }],
    },
    psu_failure: {
      title: 'Falha na fonte de alimentação', impact: 'Com fontes redundantes (1+1 ou N+N) o servidor segue no ar; com fonte única, ele cai', multi: true,
      effect: 'dynamic',
      actions: [{ id: 'replace', label: 'Substituir fonte', hours: 1, cost: (s, i) => HW.psus[cfgOf(s, i).psu].price + LABOR }],
    },
    memory_failure: {
      title: 'Erro de memória não corrigível (ECC)', impact: 'Kernel panic: servidor reiniciou e não volta com o módulo defeituoso',
      effect: 'down',
      actions: [{ id: 'replace', label: 'Substituir módulo DIMM', hours: 2, cost: (s, i) => HW.memory[cfgOf(s, i).mem].price + LABOR }],
    },
    gpu_failure: {
      title: 'GPU caiu do barramento (Xid 79)', impact: 'O cliente que usa essa GPU fica fora do ar; os demais seguem. A troca desliga o servidor inteiro', multi: true,
      effect: 'dynamic',
      terminal: 'ssh no host → nvidia-smi → nvidia-smi -r -i <gpu> (o reset às vezes resolve; senão, troca)',
      actions: [
        { id: 'swap', label: 'Troca expressa do módulo (advance replacement)', hours: 8, cost: (s, i) => U.round(HW.gpus[cfgOf(s, i).gpu].price * 0.12, 50) + LABOR },
        { id: 'rma', label: 'Garantia do fabricante (RMA)', hours: 96, cost: () => LABOR },
      ],
    },
    memory_ce: {
      title: 'Alerta preditivo: erros ECC corrigíveis em DIMM', impact: 'Servidor no ar, mas o módulo tende a evoluir para erro não corrigível (kernel panic). A troca exige desligar o host: evacue as VMs antes',
      effect: 'dynamic',
      actions: [{ id: 'replace', label: 'Trocar DIMM (desliga o servidor)', hours: 2, cost: (s, i) => HW.memory[cfgOf(s, i).mem].price + LABOR }],
    },
    fan_failure: {
      title: 'Falha de ventoinha', impact: 'Servidor no ar, mas com fluxo de ar reduzido (+8 °C internos)',
      effect: 'degraded',
      actions: [{ id: 'replace', label: 'Substituir ventoinha (hot-swap)', hours: 1, cost: () => 450 + LABOR }],
    },
    board_failure: {
      title: 'Falha na placa-mãe', impact: 'Servidor fora do ar até a troca da placa',
      effect: 'down',
      actions: [
        { id: 'rma', label: 'Garantia do fabricante (RMA)', hours: 72, cost: () => 0 },
        { id: 'onsite', label: 'Atendimento on-site 4h (contrato de suporte)', hours: 6, cost: (s, i) => U.round(EQ[DCT.sim.infra.deviceById(s, i.targetId).model].cost * 0.15, 50) },
      ],
    },
    net_failure: {
      title: 'Falha de hardware em equipamento de rede', impact: 'Equipamentos dependentes perdem conectividade',
      effect: 'down',
      actions: [
        { id: 'repair', label: 'Reparo técnico', hours: 6, cost: (s, i) => U.round(DCT.sim.hw.price(DCT.sim.infra.entityById(s, i.targetId)) * 0.2, 50) },
        { id: 'swap', label: 'Substituição imediata', hours: 1, cost: (s, i) => U.round(DCT.sim.hw.price(DCT.sim.infra.entityById(s, i.targetId)) * 0.5, 50) },
      ],
    },
    crac_failure: {
      title: 'Falha no compressor do ar-condicionado', impact: 'Capacidade de refrigeração reduzida',
      effect: 'down',
      actions: [
        { id: 'repair', label: 'Manutenção corretiva', hours: 10, cost: (s, i) => U.round(EQ[DCT.sim.infra.entityById(s, i.targetId).model].cost * 0.12, 50) },
        { id: 'urgent', label: 'Atendimento emergencial', hours: 3, cost: (s, i) => U.round(EQ[DCT.sim.infra.entityById(s, i.targetId).model].cost * 0.3, 50) },
      ],
    },
    ups_failure: {
      title: 'UPS em bypass (falha de módulo/baterias)', impact: 'Carga segue alimentada pela rede, mas sem proteção contra quedas',
      effect: 'down',
      actions: [{ id: 'repair', label: 'Trocar baterias e módulo de potência', hours: 4, cost: (s, i) => U.round(EQ[DCT.sim.infra.entityById(s, i.targetId).model].cost * 0.25, 50) }],
    },
    gen_failure: {
      title: 'Gerador não partiu', impact: 'Sem gerador durante a queda de energia',
      effect: 'down',
      actions: [{ id: 'repair', label: 'Reparo do motor de partida e baterias', hours: 6, cost: (s, i) => U.round(EQ[DCT.sim.infra.entityById(s, i.targetId).model].cost * 0.06, 50) }],
    },
    cable_failure: {
      title: 'Cabo com defeito', impact: 'Link físico fora do ar: o que depende dele sem caminho redundante perde a rede', effect: 'down',
      actions: [{ id: 'replace', label: 'Trocar cabo/transceiver', hours: 1, cost: (s, i) => DCT.data.dcim.cableTypes[DCT.sim.infra.entityById(s, i.targetId).type].cost + 150 }],
    },
    fire: {
      title: 'Princípio de incêndio', impact: 'O FM-200 disparou e apagou o fogo em segundos; o equipamento atingido está fora do ar e os cilindros precisam ser recarregados',
      effect: 'down',
      actions: [{ id: 'recharge', label: 'Trocar o equipamento queimado e recarregar o FM-200', hours: 10, cost: (s, i) => U.round(DCT.sim.hw.price(DCT.sim.infra.entityById(s, i.targetId)) * 0.4, 50) + FM200_RECHARGE }],
    },
    pdu_trip: {
      title: 'Disjuntor da PDU desarmou', impact: 'Equipamentos sem fonte ligada na outra PDU desligam', effect: 'pdu', multi: true,
      actions: [{ id: 'reset', label: 'Rearmar disjuntor e verificar cargas', hours: 1, cost: () => 250 }],
    },
    // ---- Software: resolvidos de graça pelo terminal, ou pagando suporte ----
    vm_crash: {
      title: 'VM do cliente travou (kernel panic no guest)', impact: 'O serviço desse cliente está fora do ar; o host segue normal', effect: 'soft', multi: true,
      terminal: 'ssh no host → virsh list --all → virsh reset <vm> (ou destroy + start)',
      terminalWin: 'ssh no host → Get-VM → Restart-VM <vm> -Force (ou Start-VM)',
      actions: [{ id: 'support', label: 'Suporte remoto N1', hours: 2, cost: () => 300 }],
    },
    disk_full: {
      title: 'Disco do host cheio (/var 100%)', impact: 'O QEMU pausou as VMs por falta de espaço (ENOSPC)', effect: 'soft',
      terminal: 'ssh no host → df -h → journalctl --vacuum-size=500M → virsh resume <vm>',
      terminalWin: 'ssh no host → Get-PSDrive C → Dism /Online /Cleanup-Image /StartComponentCleanup → Resume-VM <vm>',
      actions: [{ id: 'support', label: 'Suporte remoto N2', hours: 3, cost: () => 600 }],
    },
    port_errdisable: {
      title: 'Porta em err-disable', impact: 'O switch desativou a porta; o equipamento ligado nela perde o link', effect: 'soft', multi: true,
      terminal: 'ssh no switch → shutdown / no shutdown na interface (RouterOS: /interface disable + enable)',
      actions: [{ id: 'remote', label: 'Técnico de rede remoto', hours: 2, cost: () => 400 }],
    },
    // ---- Segurança (DCT.sim.security) ----
    ddos: {
      title: 'Ataque DDoS', impact: 'O tráfego do ataque disputa o link com todos os clientes (Segurança)', auto: true, multi: true,
    },
    router_botnet: {
      title: 'Roteador de borda invadido (botnet)', impact: 'O roteador dispara ataques e consome o link; em 12 h a operadora suspende o circuito por abuso', effect: 'dynamic',
      terminal: 'RouterOS: /system scheduler print → remove · /user print → remove o usuário estranho · /ip service disable telnet,ftp,www,api,api-ssl,winbox (ou regra de input drop na WAN)',
      actions: [{ id: 'netinstall', label: 'Reinstalar (netinstall), restaurar a configuração e fechar a gerência', hours: 2, cost: () => 900 }],
    },
    host_compromise: {
      title: 'Host invadido: minerador de criptomoeda', impact: 'O minerador rouba CPU e as VMs do host ficam lentas', effect: 'dynamic',
      terminal: 'ssh no host → top (processo kdevtmpfsi) → kill -9 <pid> → crontab -l → crontab -r → apt upgrade',
      terminalWin: 'ssh no host → Get-Process (xmrig) → Stop-Process -Name xmrig -Force → Get-ScheduledTask → Unregister-ScheduledTask <tarefa> → Install-WindowsUpdate -AcceptAll',
      actions: [{ id: 'reinstall', label: 'Reinstalar o host com imagem limpa e atualizada', hours: 6, cost: () => 1200 }],
    },
    isp_outage: {
      title: 'Rompimento de fibra da operadora', impact: 'Link principal fora do ar', auto: true,
      rate: 1 / (24 * 75), duration: [1, 8],
    },
    power_outage: {
      title: 'Queda de energia da concessionária', impact: 'Operação depende de UPS e gerador', auto: true,
      rate: 1 / (24 * 90), duration: [1, 4],
    },
  };

  const tempFactor = (t) => (t === undefined || t <= 27 ? 1 : 1 + (t - 27) * 0.35);
  const ageFactor = (h) => 1 + h / (24 * 720);
  const hourlyP = (afrPct, n) => (afrPct / 100) * n * cfg.FAILURE_ACCEL / HOURS_PER_YEAR;
  const active = (i) => i.status !== 'resolved';

  const api = {
    KINDS,
    LABOR,

    /** Passo a passo pelo terminal, no dialeto do SO do host (Windows/PowerShell ou Linux). */
    terminalHint(state, inc) {
      const k = KINDS[inc.kind];
      if (!k || !k.terminal) return null;
      const dev = inc.targetId ? DCT.sim.infra.deviceById(state, inc.targetId) : null;
      if (!dev || !dev.config || !dev.config.cpu) return k.terminal;
      const os = DCT.sim.hw.osOf(dev.config);
      if (os.family === 'windows') return k.terminalWin || k.terminal;
      if (os.distro === 'rhel') return k.terminal.replace('apt upgrade', 'dnf upgrade');
      return k.terminal;
    },

    title(state, inc) {
      const ent = inc.targetId ? DCT.sim.infra.entityById(state, inc.targetId) : null;
      const k = KINDS[inc.kind];
      let t = k.title;
      if (inc.kind === 'crac_failure' && ent && !EQ[ent.model].precision) t = 'Falha no split (compressor/placa)';
      if (inc.kind === 'cable_failure' && ent) {
        return (ent.type === 'mmf' ? 'Transceiver óptico com falha' : 'Cabo com defeito') + ' — ' + ent.name + ' (' + DCT.sim.dcim.cableLabel(state, ent) + ')';
      }
      if (inc.kind === 'pdu_trip') t = 'Disjuntor da PDU-' + inc.feed + ' desarmou';
      if (inc.kind === 'isp_outage' && inc.carrier) t = 'Rompimento de fibra da ' + inc.carrier + ' (circuito ' + (inc.circuit === 'redundant' ? 'redundante' : 'principal') + ')';
      if (inc.kind === 'memory_ce') t = 'Alerta preditivo: erros ECC corrigíveis no DIMM ' + (inc.dimm || 'A1');
      if (inc.kind === 'disk_failure' && inc.osd) t = 'Falha de disco (OSD do Ceph)';
      if (inc.kind === 'vm_crash') {
        const c = state.contracts.find((x) => x.id === inc.contract);
        t = 'VM de ' + (c ? c.client : 'cliente') + ' travou';
      }
      if (inc.kind === 'port_errdisable') t = 'Porta ' + inc.iface + ' em err-disable';
      if (inc.kind === 'ddos') return 'Ataque DDoS (' + DCT.data.security.vectors[inc.vector].name + ', ' + U.fmtNum(inc.gbps, 1) + ' Gbps) contra ' + inc.client + ' (' + inc.ip + ')';
      if (inc.kind === 'psu_failure' && inc.psu != null) t += ' PSU' + (inc.psu + 1);
      if (inc.kind === 'gpu_failure' && inc.gpu != null) t = 'GPU ' + inc.gpu + ' caiu do barramento (Xid 79)';
      if (inc.kind === 'crac_failure' && ent && EQ[ent.model].liquid) t = 'Falha na bomba da CDU';
      if (inc.kind === 'fire') t = inc.cause === 'battery' ? 'Incêndio nas baterias (fuga térmica)' : 'Incêndio na fonte do servidor';
      return t + (ent ? ' — ' + ent.name : '');
    },

    actionCost(state, inc, action) { return action.cost(state, inc); },

    activeOn(state, targetId, kind) {
      return state.incidents.filter((i) => active(i) && i.targetId === targetId && (!kind || i.kind === kind));
    },

    /** Efeito atual de um incidente: 'down' ou 'degraded'. */
    effectOf(state, inc) {
      const k = KINDS[inc.kind];
      if (k.effect !== 'dynamic') return k.effect;
      // Invasão: o equipamento segue no ar; só cai durante a reinstalação.
      if (inc.kind === 'router_botnet' || inc.kind === 'host_compromise') return inc.status === 'repairing' ? 'down' : 'soft';
      // DIMM com erros corrigíveis: só derruba durante a troca (host desligado).
      if (inc.kind === 'memory_ce' || inc.kind === 'gpu_failure') return inc.status === 'repairing' ? 'down' : 'degraded';
      // Fonte: com 1 ou 2, cai só se todas falharem; em N+N, quando as que sobram não aguentam a carga.
      const c = cfgOf(state, inc);
      const failed = api.activeOn(state, inc.targetId, 'psu_failure').length;
      if (!c) return 'down';
      if (c.psuCount > 2) {
        const dev = DCT.sim.infra.deviceById(state, inc.targetId);
        return (c.psuCount - failed) * HW.psus[c.psu].w >= DCT.sim.hw.configNominalW(dev.model, c) ? 'degraded' : 'down';
      }
      return failed >= c.psuCount ? 'down' : 'degraded';
    },

    /** Recalcula o status de um equipamento a partir dos incidentes ativos. */
    refreshEntity(state, id) {
      const ent = DCT.sim.infra.entityById(state, id);
      if (!ent) return;
      const incs = api.activeOn(state, id).filter((i) => { const e = api.effectOf(state, i); return e !== 'pdu' && e !== 'soft'; });
      const down = incs.filter((i) => api.effectOf(state, i) === 'down');
      if (down.length) ent.status = down.every((i) => i.status === 'repairing') ? 'repairing' : 'failed';
      else if (incs.length) ent.status = 'degraded';
      else ent.status = 'ok';
    },

    open(state, kind, targetId, extra) {
      const k = KINDS[kind];
      if (targetId && !k.multi && api.activeOn(state, targetId, kind).length) return null;
      extra = Object.assign({}, extra || {});
      if (kind === 'psu_failure' && extra.psu == null) {
        // Qual fonte falhou: uma das que ainda funcionam.
        const dev = DCT.sim.infra.deviceById(state, targetId);
        const failed = DCT.sim.dcim.failedPsus(state, dev);
        const working = DCT.sim.dcim.feedsOf(dev).map((f, i) => i).filter((i) => !failed.has(i));
        if (!working.length) return null;
        extra.psu = U.pick(working);
      }
      if (kind === 'gpu_failure' && extra.gpu == null) {
        const dev = DCT.sim.infra.deviceById(state, targetId);
        const failed = new Set(api.activeOn(state, targetId, 'gpu_failure').map((i) => i.gpu));
        const working = Array.from({ length: dev.config.gpuCount || 0 }, (_, i) => i).filter((i) => !failed.has(i));
        if (!working.length) return null;
        extra.gpu = U.pick(working);
        extra.slot = extra.gpu;
      }
      if (kind === 'pdu_trip' && api.activeOn(state, targetId, kind).some((i) => i.feed === extra.feed)) return null;
      const inc = Object.assign({
        id: DCT.state.newId(state, 'X'), kind, targetId: targetId || null,
        status: 'open', openedAt: state.time.hour, repairEndsAt: null, autoEndsAt: null,
      }, extra || {});
      state.incidents.unshift(inc);
      if (targetId) api.refreshEntity(state, targetId);
      DCT.sim.dcim.onIncident(state, inc, 'open');
      const impact = inc.osd ? 'OSD fora: o Ceph recria as réplicas nos outros hosts; os clientes não são afetados' : inc.kind === 'isp_outage' && inc.circuit === 'redundant' ? 'Link redundante fora do ar: sem failover até o reparo' : k.impact;
      DCT.log(state, k.auto ? 'warn' : 'error', 'INCIDENTE: ' + api.title(state, inc) + '. ' + impact + '.');
      return inc;
    },

    resolve(state, inc, msg) {
      inc.status = 'resolved';
      inc.resolvedAt = state.time.hour;
      const ent = inc.targetId ? DCT.sim.infra.entityById(state, inc.targetId) : null;
      if (ent && !api.activeOn(state, ent.id).length) ent.ageHours = Math.floor(ent.ageHours / 2);
      if (inc.kind === 'isp_outage') {
        if (inc.circuit === 'redundant') state.isp.up2 = true; else state.isp.up = true;
        // Crédito de SLA: a operadora devolve parte da mensalidade pelas horas fora (10× o pró-rata, até 30%)
        const N = DCT.sim.network, role = inc.circuit === 'redundant' ? 'redundant' : 'primary';
        if (state.isp.plan !== 'none') {
          const monthly = N.planPrice(state, role) * (role === 'redundant' ? DCT.config.REDUNDANT_LINK_RATE : 1);
          const credit = Math.round(Math.min(monthly * 0.3, (monthly / 720) * 10 * Math.max(1, state.time.hour - inc.openedAt)));
          if (credit > 0) { DCT.sim.economy.revenue(state, 'Créditos de SLA', credit); DCT.log(state, 'info', N.providerName(state, role) + ' creditou ' + U.fmtMoney(credit) + ' pela quebra de SLA (' + N.carrier(state, role).sla + '% contratado).'); }
        }
      }
      if (inc.kind === 'power_outage') state.power.utilityUp = true;
      if (inc.autoMaint) { const d = DCT.sim.infra.deviceById(state, inc.targetId); if (d && d.maint) { delete d.maint; DCT.log(state, 'info', d.name + ' saiu do modo de manutenção após o reparo.'); } }
      if (inc.targetId) api.refreshEntity(state, inc.targetId);
      DCT.sim.dcim.onIncident(state, inc, 'resolve');
      state.stats.incidentsResolved++;
      if (msg !== false) DCT.log(state, 'success', msg || ('Resolvido: ' + api.title(state, inc) + '.'));
      // Mantém apenas os 30 incidentes resolvidos mais recentes.
      const resolved = state.incidents.filter((i) => i.status === 'resolved');
      if (resolved.length > 30) {
        const drop = new Set(resolved.slice(30).map((i) => i.id));
        state.incidents = state.incidents.filter((i) => !drop.has(i.id));
      }
    },

    startRepair(state, incidentId, actionId, opts) {
      opts = opts || {};
      const inc = state.incidents.find((i) => i.id === incidentId);
      if (!inc || inc.status !== 'open') return fail('Incidente não está aguardando ação.');
      const k = KINDS[inc.kind];
      const action = (k.actions || []).find((a) => a.id === actionId);
      if (!action) return fail('Ação inválida.');
      const cost = opts.cost != null ? opts.cost : action.cost(state, inc);
      if (state.money < cost) return fail('Saldo insuficiente para ' + action.label.toLowerCase() + ' (' + U.fmtMoney(cost) + ').');
      DCT.sim.economy.expense(state, 'Reparos', cost);
      inc.status = 'repairing';
      inc.action = actionId;
      inc.cost = cost;
      // Com o BMC na rede de gerência, o diagnóstico remoto encurta o reparo.
      const dev = inc.targetId ? DCT.sim.infra.deviceById(state, inc.targetId) : null;
      const oob = dev && EQ[dev.model].category === 'server' && DCT.sim.dcim.oobReachable(state, dev);
      const base = opts.hours != null ? opts.hours : action.hours;
      const spares = HW_KINDS.has(inc.kind) && !/rma/.test(action.id) ? DCT.sim.mods.mult(state, 'repairHw') : 1; // peças em estoque
      const hours = Math.max(1, Math.round((oob ? Math.max(1, Math.round(base * DCT.data.dcim.OOB_REPAIR_FACTOR)) : base) * spares));
      inc.staff = opts.by || null;
      inc.staffName = opts.byName || null;
      inc.oob = !!oob;
      inc.repairStartedAt = state.time.hour;
      inc.repairEndsAt = state.time.hour + hours;
      if (inc.targetId) api.refreshEntity(state, inc.targetId);
      DCT.log(state, 'info', (opts.byName ? opts.byName + ' (equipe): ' : '') + action.label + ' iniciado: ' + api.title(state, inc) + ' (' + U.fmtMoney(cost) + ', ' + U.fmtDuration(hours) + (oob ? ', diagnóstico remoto via ' + DCT.sim.dcim.interfaces(dev).find((i) => i.mgmt).name : '') + ').');
      return ok(action.label + ' iniciado.');
    },

    // ---- Correções pelo terminal ----
    /** virsh start/reset: a VM volta. */
    vmRecover(state, contractId) {
      const inc = state.incidents.find((i) => i.kind === 'vm_crash' && i.contract === contractId && i.status !== 'resolved');
      if (inc) api.resolve(state, inc, 'VM de ' + ((state.contracts.find((c) => c.id === contractId) || {}).client || 'cliente') + ' reiniciada pelo terminal.');
      return !!inc;
    },
    /** journalctl --vacuum: libera espaço no host. */
    freeDisk(state, devId) {
      const inc = api.activeOn(state, devId, 'disk_full')[0];
      if (!inc || inc.freed) return false;
      inc.freed = true;
      DCT.log(state, 'info', 'Espaço liberado em ' + DCT.sim.infra.deviceById(state, devId).name + '. As VMs continuam pausadas até serem retomadas (virsh resume).');
      if (!inc.paused.length) api.resolve(state, inc);
      return true;
    },
    /** virsh resume: só funciona depois de liberar espaço. */
    vmResume(state, devId, contractId) {
      const inc = api.activeOn(state, devId, 'disk_full')[0];
      if (!inc || !inc.paused.includes(contractId)) return 'running';
      if (!inc.freed) return 'enospc';
      inc.paused = inc.paused.filter((x) => x !== contractId);
      if (!inc.paused.length) api.resolve(state, inc, 'Disco do host liberado e VMs retomadas em ' + DCT.sim.infra.deviceById(state, devId).name + '.');
      return 'resumed';
    },
    /** Fogo num equipamento: o FM-200 apaga, o equipamento fica fora e a reputação sofre. */
    fire(state, targetId, cause) {
      if (api.activeOn(state, targetId, 'fire').length) return null;
      const inc = api.open(state, 'fire', targetId, { cause });
      if (!inc) return null;
      DCT.sim.customers.changeReputation(state, -3);
      DCT.log(state, 'warn', 'Detecção precoce de fumaça (VESDA) → alarme → descarga do FM-200 em 30 s. Fogo extinto; a sala está sendo ventilada.');
      return inc;
    },

    /** Queda da concessionária por algumas horas; genSafe: gerador testado, não falha na partida. */
    utilityOutage(state, hours, opts) {
      if (!state.power.utilityUp) return null;
      state.power.utilityUp = false;
      const inc = api.open(state, 'power_outage', null, { autoEndsAt: state.time.hour + hours });
      // Geradores podem falhar na partida (bateria de partida, combustível velho...).
      if (!(opts && opts.genSafe)) {
        for (const g of DCT.sim.infra.floorOf(state, 'generator')) {
          if (g.status === 'ok' && U.chance((EQ[g.model].afr * 2) / 100)) api.open(state, 'gen_failure', g.id);
        }
      }
      return inc;
    },
    /** Contrato removido/migrado: encerra os efeitos sobre ele. */
    forgetContract(state, contractId) {
      delete state.vmOff[contractId];
      for (const inc of state.incidents) {
        if (inc.status === 'resolved') continue;
        if (inc.kind === 'vm_crash' && inc.contract === contractId) api.resolve(state, inc, false);
        if (inc.kind === 'disk_full' && inc.paused.includes(contractId)) {
          inc.paused = inc.paused.filter((x) => x !== contractId);
          if (!inc.paused.length && inc.freed) api.resolve(state, inc, false);
        }
      }
    },

    /** Disco falhou: degrada o array ou, se exceder a tolerância, perde o array. */
    diskFails(state, dev) {
      // Ceph: cada disco é um OSD e as réplicas estão em outros hosts — não há array a perder.
      if (DCT.sim.virt.cephOf(state, dev.id)) { api.open(state, 'disk_failure', dev.id, { osd: true }); return; }
      const tol = HW.raid[dev.config.raid].tolerance;
      const degraded = api.activeOn(state, dev.id, 'disk_failure').length;
      if (api.activeOn(state, dev.id, 'array_failure').length) return;
      if (degraded + 1 > tol) {
        // Array perdido: os incidentes de disco são absorvidos pela perda do array.
        for (const i of api.activeOn(state, dev.id, 'disk_failure')) { i.outcome = 'array'; api.resolve(state, i, false); }
        api.open(state, 'array_failure', dev.id);
        api.dataLoss(state, dev);
      } else {
        api.open(state, 'disk_failure', dev.id);
      }
    },

    /** Consequências de perda de dados: reputação e clientes que cancelam. */
    dataLoss(state, dev) {
      DCT.sim.customers.changeReputation(state, -8);
      for (const c of state.contracts.filter((x) => x.serverId === dev.id)) {
        if (U.chance(0.4)) {
          DCT.sim.customers.removeContract(state, c);
          DCT.log(state, 'error', c.client + ' cancelou o contrato após perder dados em ' + dev.name + '.');
        }
      }
    },

    /** Avança 1 hora: conclui reparos/rebuilds, encerra eventos externos e sorteia falhas. */
    tick(state, snap) {
      const h = state.time.hour;
      const infra = DCT.sim.infra;
      for (const inc of state.incidents.slice()) {
        if (inc.status === 'resolved') continue;
        if (inc.status === 'repairing' && h >= inc.repairEndsAt) {
          if (inc.kind === 'disk_failure') {
            // Disco trocado: o array reconstrói os dados no disco novo.
            const dev = infra.deviceById(state, inc.targetId);
            inc.status = 'rebuilding';
            inc.rebuildStartedAt = h;
            inc.rebuildEndsAt = h + DCT.sim.hw.rebuildHours(dev.config);
            DCT.log(state, 'info', 'Disco substituído em ' + dev.name + '. ' + (inc.osd ? 'OSD recriado; o Ceph faz o backfill' : 'Rebuild do RAID em andamento') + ' (' + U.fmtDuration(inc.rebuildEndsAt - h) + ').');
          } else {
            if (inc.kind === 'router_botnet' || inc.kind === 'host_compromise') DCT.sim.security.onRepaired(state, inc);
            api.resolve(state, inc, 'Reparo concluído: ' + api.title(state, inc) + '.');
          }
        } else if (inc.status === 'rebuilding' && h >= inc.rebuildEndsAt) {
          api.resolve(state, inc, 'Rebuild do RAID concluído: ' + api.title(state, inc).replace('Falha de disco', 'array íntegro') + '.');
        } else if (KINDS[inc.kind].auto && h >= inc.autoEndsAt) {
          api.resolve(state, inc, inc.kind === 'ddos' ? 'O ataque contra ' + inc.client + ' (' + inc.ip + ') parou.' : 'Normalizado: ' + KINDS[inc.kind].title.toLowerCase() + '.');
        }
      }

      // Automação: runbooks resolvem VM travada e disco cheio após 1 h.
      if (DCT.sim.research.flag(state, 'autoSoftware')) {
        for (const inc of state.incidents.slice()) {
          if (inc.status !== 'open' || h - inc.openedAt < 1) continue;
          if (inc.kind === 'vm_crash') {
            const c = state.contracts.find((x) => x.id === inc.contract);
            api.resolve(state, inc, 'Automação (Ansible): VM de ' + (c ? c.client : 'cliente') + ' reiniciada sozinha.');
          } else if (inc.kind === 'disk_full') {
            inc.freed = true;
            inc.paused = [];
            api.resolve(state, inc, 'Automação (Ansible): journal limpo e VMs retomadas em ' + DCT.sim.infra.deviceById(state, inc.targetId).name + '.');
          }
        }
      }

      if (h < cfg.INCIDENT_GRACE_HOURS) return;
      const P = DCT.sim.power;
      const hwX = DCT.sim.mods.mult(state, 'hwFailure');

      for (const d of state.devices) {
        if (d.status === 'failed' || d.status === 'repairing' || !P.deviceRunning(state, d)) continue;
        const m = EQ[d.model];
        if (d.defect && DCT.sim.market.checkDefect(state, d, api)) continue;
        const f = tempFactor(snap.rackInlet[d.rackId]) * ageFactor(d.ageHours) * (d.wear || 1) * hwX;
        if (m.category === 'server' && snap.rackInlet[d.rackId] >= 40 && U.chance(FIRE_HOT_P)) { api.fire(state, d.id, 'psu'); continue; }
        if (m.category !== 'server') {
          if (U.chance(hourlyP(m.afr, 1) * f)) api.open(state, 'net_failure', d.id);
          continue;
        }
        const c = d.config;
        const drv = HW.drives[c.drive];
        const degraded = api.activeOn(state, d.id, 'disk_failure').length;
        const workingDisks = c.driveCount - api.activeOn(state, d.id, 'disk_failure').filter((i) => i.status !== 'rebuilding').length;
        // Discos sob estresse de rebuild falham mais.
        if (U.chance(hourlyP(drv.afr, workingDisks) * f * (degraded ? 3 : 1))) { api.diskFails(state, d); continue; }
        const workingPsus = c.psuCount - api.activeOn(state, d.id, 'psu_failure').length;
        if (workingPsus > 0 && U.chance(hourlyP(HW.psus[c.psu].afr, workingPsus) * f)) { api.open(state, 'psu_failure', d.id); continue; }
        // Memória: a maioria das falhas é precedida por erros corrigíveis (alerta preditivo).
        const ce = api.activeOn(state, d.id, 'memory_ce')[0];
        if (ce && ce.status === 'open' && U.chance(1 / (24 * 6))) {
          ce.outcome = 'ue'; api.resolve(state, ce, false);
          api.open(state, 'memory_failure', d.id);
          continue;
        }
        if (U.chance(hourlyP(HW.memory[c.mem].afr, c.memCount) * f)) {
          if (!ce && U.chance(0.6)) api.open(state, 'memory_ce', d.id, { dimm: 'ABCD'[U.randInt(0, 3)] + U.randInt(1, Math.max(1, Math.floor(c.memCount / 2))) });
          else api.open(state, 'memory_failure', d.id);
          continue;
        }
        if (c.gpu && m.gpuSlots) {
          const workingGpus = c.gpuCount - api.activeOn(state, d.id, 'gpu_failure').length;
          if (workingGpus > 0 && U.chance(hourlyP(HW.gpus[c.gpu].afr, workingGpus) * f)) { api.open(state, 'gpu_failure', d.id); continue; }
        }
        if (U.chance(hourlyP(FAN_AFR, m.units) * f)) { api.open(state, 'fan_failure', d.id); continue; }
        if (U.chance(hourlyP(BOARD_AFR, 1) * f)) api.open(state, 'board_failure', d.id);
      }
      // Cabos e transceivers
      for (const c of state.cables) {
        if (c.status !== 'ok') continue;
        const A = infra.deviceById(state, c.a.dev), B = infra.deviceById(state, c.b.dev);
        if (!A || !B || !P.deviceRunning(state, A) || !P.deviceRunning(state, B)) continue;
        if (U.chance(hourlyP(DCT.data.dcim.cableTypes[c.type].afr, 1))) api.open(state, 'cable_failure', c.id);
      }
      // Disjuntores das PDUs: mais sensíveis com carga alta.
      for (const r of infra.racks(state)) {
        if (!infra.devicesInRack(state, r.id).length) continue;
        const load = DCT.sim.dcim.pduLoad(state, r);
        for (const feed of ['A', 'B']) {
          const f = load[feed] > load.cap * 0.8 ? 4 : 1;
          if (load[feed] > 0 && U.chance(hourlyP(PDU_AFR, 1) * f)) api.open(state, 'pdu_trip', r.id, { feed });
        }
      }
      for (const c of infra.floorOf(state, 'cooling')) {
        if (c.status === 'ok' && P.coolerRunning(state, c) && U.chance(hourlyP(EQ[c.model].afr, 1) * ageFactor(c.ageHours))) {
          api.open(state, 'crac_failure', c.id);
        }
      }
      for (const u of infra.floorOf(state, 'ups')) {
        if (u.status === 'ok' && U.chance(hourlyP(EQ[u.model].afr, 1) * ageFactor(u.ageHours))) {
          if (U.chance(FIRE_FROM_UPS)) api.fire(state, u.id, 'battery'); else api.open(state, 'ups_failure', u.id);
        }
      }
      // Software e configuração
      for (const c of state.contracts) {
        const srv = infra.deviceById(state, c.serverId);
        if (!srv || !P.deviceRunning(state, srv)) continue;
        if (!state.incidents.some((i) => i.kind === 'vm_crash' && i.contract === c.id && i.status !== 'resolved') && U.chance((1 / (24 * 1100)) * DCT.sim.hw.osOf(srv.config).softRate)) {
          api.open(state, 'vm_crash', srv.id, { contract: c.id });
        }
      }
      for (const srv of infra.servers(state)) {
        const hosted = state.contracts.filter((c) => c.serverId === srv.id);
        // Com Ceph os discos das VMs são RBD: encher o /var do host não pausa as VMs.
        if (!hosted.length || !P.deviceRunning(state, srv) || api.activeOn(state, srv.id, 'disk_full').length || DCT.sim.virt.cephOf(state, srv.id)) continue;
        if (U.chance((1 / (24 * 420)) * DCT.sim.hw.osOf(srv.config).softRate)) api.open(state, 'disk_full', srv.id, { paused: hosted.map((c) => c.id), freed: false });
      }
      for (const sw of infra.devicesOf(state, 'switch')) {
        if (!P.deviceRunning(state, sw)) continue;
        const D = DCT.sim.dcim;
        const ports = D.interfaces(sw).filter((i) => D.cableOn(state, sw.id, i.name) && D.ifaceState(state, sw.id, i.name) === 'up');
        if (ports.length && U.chance(1 / (24 * 300))) api.open(state, 'port_errdisable', sw.id, { iface: U.pick(ports).name });
      }

      const N = DCT.sim.network;
      const ispDur = (role) => Math.max(1, Math.round(U.randInt(...KINDS.isp_outage.duration) * N.carrier(state, role).mttr));
      if (state.isp.plan !== 'none' && state.isp.up && U.chance(KINDS.isp_outage.rate * N.outageMult(state, 'primary'))) {
        state.isp.up = false;
        api.open(state, 'isp_outage', null, { circuit: 'primary', carrier: N.providerName(state, 'primary'), autoEndsAt: h + ispDur('primary') });
        if (N.sameCarrier(state) && state.isp.up2 !== false && U.chance(0.6)) {
          state.isp.up2 = false;
          api.open(state, 'isp_outage', null, { circuit: 'redundant', carrier: N.providerName(state, 'redundant'), common: true, autoEndsAt: h + ispDur('redundant') });
          DCT.log(state, 'error', 'A falha foi no backbone da ' + N.providerName(state, 'primary') + ': como os dois circuitos são dela, o redundante caiu junto.');
        } else if (state.isp.redundant && state.isp.up2 !== false) DCT.log(state, 'info', 'Failover automático: o tráfego seguiu pelo link redundante (' + N.providerName(state, 'redundant') + ').');
      }
      if (state.isp.plan !== 'none' && state.isp.redundant && state.isp.up2 !== false && U.chance(KINDS.isp_outage.rate * N.outageMult(state, 'redundant'))) {
        state.isp.up2 = false;
        api.open(state, 'isp_outage', null, { circuit: 'redundant', carrier: N.providerName(state, 'redundant'), autoEndsAt: h + ispDur('redundant') });
      }
      if (state.power.utilityUp && state.floor.length && U.chance(KINDS.power_outage.rate)) {
        api.utilityOutage(state, U.randInt(...KINDS.power_outage.duration));
      }
    },
  };
  return api;
})();
