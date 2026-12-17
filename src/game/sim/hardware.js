/**
 * Hardware de servidor: validação de configuração, especificações derivadas,
 * preço e consumo elétrico.
 *
 * Um "item" é qualquer coisa com { model, config? }: item de estoque ou
 * dispositivo instalado. Equipamentos que não são servidores não têm config.
 *
 * config = { cpu, cpuCount, mem, memCount, drive, driveCount, raid, psu, psuCount, gpu?, gpuCount? }
 *
 * Fontes: com 1 ou 2 fontes, cada uma precisa aguentar a carga sozinha (1+1). Chassis com
 * 4 ou 6 fontes trabalham em N+N: metade delas tem que dar conta do consumo máximo.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.hw = (function () {
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;

  const IDLE_FRACTION = 0.45; // servidor ocioso consome ~45% do nominal
  const GPU_IDLE = 0.12;      // GPU sem carga consome ~12% do TDP
  const FAN_W_PER_U = 20;

  const FORM_LABEL = { pcie: 'PCIe', sxm: 'SXM (HGX)', oam: 'OAM' };

  const api = {
    FORM_LABEL,
    isServer(modelId) { return EQ[modelId] && EQ[modelId].category === 'server'; },
    hasGpu(modelId) { return !!(EQ[modelId] && EQ[modelId].gpuSlots); },
    /** Quantas GPUs a placa exige: HGX/OAM vem sempre com 8; PCIe vai de 1 até os slots. */
    fixedGpuCount(modelId) { const m = EQ[modelId]; return m.gpuForms && !m.gpuForms.includes('pcie') ? m.gpuSlots : null; },
    /** Capacidade garantida com redundância: 1+1 (até 2 fontes) ou N+N (4 ou mais). */
    psuCapacityW(c) {
      const psu = HW.psus[c.psu];
      if (!psu) return 0;
      return psu.w * Math.max(1, Math.floor(c.psuCount / 2));
    },
    gpuW(c) { const g = c && c.gpu && HW.gpus[c.gpu]; return g ? g.tdp * (c.gpuCount || 0) : 0; },

    /** Slots de memória utilizáveis: cada CPU controla metade dos slots. */
    usableDimmSlots(modelId, cpuCount) {
      const m = EQ[modelId];
      return (m.dimmSlots / m.sockets) * cpuCount;
    },

    /** Consumo nominal (pior caso) de uma configuração de servidor, em W. */
    configNominalW(modelId, c) {
      const m = EQ[modelId];
      const cpu = HW.cpus[c.cpu], mem = HW.memory[c.mem], drv = HW.drives[c.drive];
      return m.baseW + FAN_W_PER_U * m.units
        + (cpu ? cpu.tdp * c.cpuCount : 0)
        + (mem ? mem.w * c.memCount : 0)
        + (drv ? drv.w * c.driveCount : 0)
        + api.gpuW(c);
    },

    /** Lista de erros de uma configuração (vazia se válida). */
    configErrors(modelId, c) {
      const m = EQ[modelId];
      const errs = [];
      if (!m || m.category !== 'server') return ['Modelo de servidor inválido.'];
      if (!c) return ['Configuração ausente.'];
      if (c.os && !HW.os[c.os]) errs.push('Sistema operacional inválido.');
      const cpu = HW.cpus[c.cpu], mem = HW.memory[c.mem], drv = HW.drives[c.drive], raid = HW.raid[c.raid], psu = HW.psus[c.psu];
      if (!cpu) errs.push('Selecione um processador.');
      else if (cpu.socket !== m.cpuSocket) errs.push(cpu.name + ' usa soquete ' + cpu.socket + '; o ' + m.name + ' usa ' + m.cpuSocket + '.');
      if (!(c.cpuCount >= 1 && c.cpuCount <= m.sockets)) errs.push('Quantidade de processadores deve ser entre 1 e ' + m.sockets + '.');
      if (!mem) errs.push('Selecione a memória.');
      else if (mem.type !== m.memType) errs.push('O ' + m.name + ' aceita apenas memória ' + m.memType + '.');
      const slots = api.usableDimmSlots(modelId, c.cpuCount || 1);
      if (c.memCount < (c.cpuCount || 1)) errs.push('Instale ao menos 1 módulo de memória por processador.');
      if (c.memCount > slots) errs.push('Com ' + c.cpuCount + ' processador(es), apenas ' + slots + ' slots de memória estão disponíveis.');
      if (!drv) errs.push('Selecione os discos.');
      else if (!m.ifaces.includes(drv.iface)) errs.push('O ' + m.name + ' não suporta discos ' + drv.iface + '.');
      if (!(c.driveCount >= 1 && c.driveCount <= m.bays)) errs.push('Quantidade de discos deve ser entre 1 e ' + m.bays + ' (baias).');
      if (!raid) errs.push('Selecione o nível de RAID.');
      else {
        if (c.driveCount < raid.min) errs.push(raid.name + ' exige ao menos ' + raid.min + ' discos.');
        if (raid.max && c.driveCount > raid.max) errs.push(raid.name + ' usa exatamente ' + raid.max + ' discos.');
        if (raid.even && c.driveCount % 2) errs.push(raid.name + ' exige número par de discos.');
      }
      if (!psu || !m.psuOptions.includes(c.psu)) errs.push('Fonte incompatível com o ' + m.name + '.');
      if (!(c.psuCount >= 1 && c.psuCount <= m.psuSlots)) errs.push('Quantidade de fontes deve ser entre 1 e ' + m.psuSlots + '.');
      if (m.gpuSlots) {
        const gpu = HW.gpus[c.gpu];
        const fixed = api.fixedGpuCount(modelId);
        if (!gpu) errs.push('Selecione as GPUs.');
        else if (!m.gpuForms.includes(gpu.form)) errs.push('O ' + m.name + ' aceita GPUs ' + m.gpuForms.map((f) => FORM_LABEL[f]).join(' ou ') + '; a ' + gpu.name + ' é ' + FORM_LABEL[gpu.form] + '.');
        if (fixed && c.gpuCount !== fixed) errs.push('A placa ' + (gpu && gpu.form === 'oam' ? 'OAM' : 'HGX') + ' vem sempre com ' + fixed + ' GPUs.');
        if (!fixed && !(c.gpuCount >= 1 && c.gpuCount <= m.gpuSlots)) errs.push('Quantidade de GPUs deve ser entre 1 e ' + m.gpuSlots + '.');
      } else if (c.gpu || c.gpuCount) errs.push('O ' + m.name + ' não tem slots para GPU.');
      if (psu && cpu && mem && drv) {
        const w = api.configNominalW(modelId, c);
        const cap = api.psuCapacityW(c);
        if (w > cap) {
          errs.push(c.psuCount > 2
            ? 'Consumo de ' + Math.round(w) + ' W excede ' + cap + ' W: em N+N, ' + Math.floor(c.psuCount / 2) + ' fonte(s) de ' + psu.w + ' W precisam aguentar a carga.'
            : 'Consumo de ' + Math.round(w) + ' W excede a fonte de ' + psu.w + ' W (cada fonte precisa suportar a carga sozinha).');
        }
      }
      return errs;
    },

    /** Especificações derivadas de um item (servidor configurado ou equipamento simples). */
    specs(item) {
      const K = DCT.sim.cache;
      if (K && K.on) { let v = K.specs.get(item); if (!v) { v = api.specsCalc(item); K.specs.set(item, v); } return { ...v }; }
      return api.specsCalc(item);
    },
    specsCalc(item) {
      const m = EQ[item.model];
      if (m.category !== 'server') {
        return { units: m.units || 0, nominalW: m.powerW || 0, price: m.cost };
      }
      const c = item.config;
      const cpu = HW.cpus[c.cpu], mem = HW.memory[c.mem], drv = HW.drives[c.drive], raid = HW.raid[c.raid], psu = HW.psus[c.psu];
      const gpu = m.gpuSlots && HW.gpus[c.gpu];
      return {
        units: m.units,
        gpus: gpu ? c.gpuCount : 0,
        gpuMemGB: gpu ? gpu.memGB : 0,
        gpuModel: gpu ? c.gpu : null,
        gpuForm: gpu ? gpu.form : null,
        cores: cpu.cores * c.cpuCount,
        vcpu: cpu.threads * c.cpuCount,
        ghz: cpu.ghz,
        ramGB: mem.gb * c.memCount,
        rawGB: drv.gb * c.driveCount,
        storageGB: raid.usable(c.driveCount, drv.gb),
        raidTolerance: raid.tolerance,
        nominalW: api.configNominalW(item.model, c),
        psuW: psu.w,
        psuRedundant: c.psuCount >= 2,
        psuCapW: api.psuCapacityW(c),
        price: api.configPrice(item.model, c),
        os: api.osId(c),
      };
    },

    /** Sistema operacional da configuração (saves antigos: Ubuntu). */
    osId(c) { return c && c.os && HW.os[c.os] ? c.os : 'ubuntu'; },
    osOf(c) { return HW.os[api.osId(c)]; },
    isWindows(dev) { return !!(dev && dev.config && api.osOf(dev.config).family === 'windows'); },
    /** Windows: 'desktop' (Desktop Experience, com interface) ou 'core' (Server Core, só PowerShell). */
    winUi(c) { return c && c.winUi === 'core' ? 'core' : 'desktop'; },
    hasGui(dev) { return api.isWindows(dev) && api.winUi(dev.config) === 'desktop'; },
    /** Licença perpétua do SO: por núcleo físico, com o mínimo de 16 núcleos por servidor. */
    osLicense(c) {
      const os = api.osOf(c);
      if (!os.licensePerCore) return 0;
      return os.licensePerCore * Math.max(HW.OS_MIN_CORES, HW.cpus[c.cpu].cores * c.cpuCount);
    },
    /**
     * Reinstala o SO de um servidor sem clientes: paga a licença nova (a antiga não é
     * reaproveitada) e o servidor fica 2 h fora instalando. Fora de cluster: o hypervisor muda.
     */
    reinstallOs(state, devId, osId, ui) {
      const d = DCT.sim.infra.deviceById(state, devId);
      if (!d || EQ[d.model].category !== 'server') return { ok: false, msg: 'Servidor inválido.' };
      if (!HW.os[osId]) return { ok: false, msg: 'Sistema operacional inválido.' };
      const win = HW.os[osId].family === 'windows';
      const newUi = win ? (ui === 'core' ? 'core' : 'desktop') : undefined;
      if (api.osId(d.config) === osId && (!win || api.winUi(d.config) === newUi)) return { ok: false, msg: d.name + ' já roda ' + HW.os[osId].short + '.' };
      if (state.contracts.some((c) => c.serverId === devId)) return { ok: false, msg: 'Migre os clientes de ' + d.name + ' antes de reinstalar o sistema.' };
      if (DCT.sim.virt.clusterOf(state, devId)) return { ok: false, msg: 'Tire ' + d.name + ' do cluster antes de reinstalar o sistema.' };
      const cost = api.osLicense(Object.assign({}, d.config, { os: osId }));
      if (state.money < cost) return { ok: false, msg: 'Saldo insuficiente para a licença (' + U.fmtMoney(cost) + ').' };
      if (cost) DCT.sim.economy.expense(state, 'Equipamentos', cost, { capex: true });
      d.config = Object.assign({}, d.config, { os: osId });
      if (win) d.config.winUi = newUi; else delete d.config.winUi;
      d.bootAt = state.time.hour;
      d.bootUntil = state.time.hour + 2;
      d.osInstall = true;
      DCT.log(state, 'info', d.name + ': instalando ' + HW.os[osId].name + (win ? (newUi === 'core' ? ' (Server Core)' : ' (Desktop Experience)') : '') + (cost ? ' (licença ' + U.fmtMoney(cost) + ')' : '') + '. Volta em 2 h.');
      return { ok: true, msg: 'Instalando ' + HW.os[osId].short + ' em ' + d.name + '.' };
    },

    /** Assinaturas mensais de SO dos servidores instalados (ex.: RHEL). */
    osMonthly(state) {
      let t = 0;
      for (const d of state.devices) if (d.config && EQ[d.model].category === 'server') t += api.osOf(d.config).monthly || 0;
      return t;
    },

    configPrice(modelId, c) {
      return api.hardwarePrice(modelId, c) + api.osLicense(c);
    },
    hardwarePrice(modelId, c) {
      return EQ[modelId].cost
        + HW.cpus[c.cpu].price * c.cpuCount
        + HW.memory[c.mem].price * c.memCount
        + HW.drives[c.drive].price * c.driveCount
        + HW.psus[c.psu].price * c.psuCount
        + (EQ[modelId].gpuSlots && HW.gpus[c.gpu] ? HW.gpus[c.gpu].price * c.gpuCount : 0);
    },

    price(item) { return api.specs(item).price; },
    nominalW(item) { return api.specs(item).nominalW; },

    /** Consumo real: servidores variam com a utilização de CPU. */
    actualW(state, d) {
      const s = api.specs(d);
      if (EQ[d.model].category !== 'server') return s.nominalW;
      const usage = DCT.sim.customers.serverUsage(state, d.id);
      const util = s.vcpu ? Math.min(1, usage.vcpu / s.vcpu) : 0;
      // GPUs alocadas a clientes rodam perto do TDP; as livres ficam quase ociosas.
      const gW = api.gpuW(d.config);
      const gpuDraw = s.gpus ? gW * (GPU_IDLE + (1 - GPU_IDLE) * Math.min(1, usage.gpus / s.gpus)) : 0;
      return (s.nominalW - gW) * (IDLE_FRACTION + (1 - IDLE_FRACTION) * util) + gpuDraw;
    },

    /** Horas de rebuild do RAID após troca de um disco. */
    rebuildHours(config) {
      const d = HW.drives[config.drive];
      return Math.max(1, Math.round((d.gb / 1000) * d.rebuildHPerTB));
    },

    /** Resumo legível de uma configuração (linhas). */
    describe(modelId, c) {
      const cpu = HW.cpus[c.cpu], mem = HW.memory[c.mem], drv = HW.drives[c.drive], raid = HW.raid[c.raid], psu = HW.psus[c.psu];
      const s = api.specs({ model: modelId, config: c });
      return {
        cpu: c.cpuCount + '× ' + cpu.name + ' (' + cpu.cores + 'C/' + cpu.threads + 'T, ' + cpu.ghz + ' GHz, ' + cpu.tdp + ' W)',
        mem: c.memCount + '× ' + mem.name + ' = ' + U.fmtRam(s.ramGB),
        disks: c.driveCount + '× ' + drv.name + ' (' + drv.iface + ' ' + drv.media + ')',
        raid: raid.name + ' — útil ' + U.fmtStorage(s.storageGB) + ' de ' + U.fmtStorage(s.rawGB),
        psu: c.psuCount + '× ' + psu.name + (c.psuCount > 2 ? ' (N+N: ' + Math.floor(c.psuCount / 2) + ' fontes seguram a carga)' : c.psuCount >= 2 ? ' (redundante 1+1)' : ' (sem redundância)'),
        os: api.osOf(c).name + (api.osLicense(c) ? ' (licença ' + U.fmtMoney(api.osLicense(c)) + ')' : api.osOf(c).monthly ? ' (' + U.fmtMoney(api.osOf(c).monthly) + '/mês)' : ' (grátis)'),
        gpu: s.gpus ? c.gpuCount + '× ' + HW.gpus[c.gpu].name + ' (' + HW.gpus[c.gpu].memGB + ' GB ' + HW.gpus[c.gpu].mem + ', ' + HW.gpus[c.gpu].tdp + ' W)' : null,
        short: (s.gpus ? s.gpus + '× ' + HW.gpus[c.gpu].name.replace(/^(NVIDIA|AMD Instinct) /, '') + ' · ' : '') + s.vcpu + ' vCPU · ' + U.fmtRam(s.ramGB) + ' · ' + U.fmtStorage(s.storageGB) + ' ' + HW.raid[c.raid].name.split(' (')[0] + ' · ' + api.osOf(c).short,
      };
    },

    /** Chave estável para agrupar itens idênticos no estoque. */
    itemKey(item) { return item.model + (item.config ? '|' + JSON.stringify(item.config) : '') + (item.used ? '|usado:' + item.id : ''); },
  };
  return api;
})();
