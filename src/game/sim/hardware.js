/**
 * Hardware de servidor: validação de configuração, especificações derivadas,
 * preço e consumo elétrico.
 *
 * Um "item" é qualquer coisa com { model, config? }: item de estoque ou
 * dispositivo instalado. Equipamentos que não são servidores não têm config.
 *
 * config = { cpu, cpuCount, mem, memCount, drive, driveCount, raid, psu, psuCount }
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.hw = (function () {
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;

  const IDLE_FRACTION = 0.45; // servidor ocioso consome ~45% do nominal
  const FAN_W_PER_U = 20;

  const api = {
    isServer(modelId) { return EQ[modelId] && EQ[modelId].category === 'server'; },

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
        + (drv ? drv.w * c.driveCount : 0);
    },

    /** Lista de erros de uma configuração (vazia se válida). */
    configErrors(modelId, c) {
      const m = EQ[modelId];
      const errs = [];
      if (!m || m.category !== 'server') return ['Modelo de servidor inválido.'];
      if (!c) return ['Configuração ausente.'];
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
      if (psu && cpu && mem && drv) {
        const w = api.configNominalW(modelId, c);
        if (w > psu.w) errs.push('Consumo de ' + Math.round(w) + ' W excede a fonte de ' + psu.w + ' W (cada fonte precisa suportar a carga sozinha).');
      }
      return errs;
    },

    /** Especificações derivadas de um item (servidor configurado ou equipamento simples). */
    specs(item) {
      const m = EQ[item.model];
      if (m.category !== 'server') {
        return { units: m.units || 0, nominalW: m.powerW || 0, price: m.cost };
      }
      const c = item.config;
      const cpu = HW.cpus[c.cpu], mem = HW.memory[c.mem], drv = HW.drives[c.drive], raid = HW.raid[c.raid], psu = HW.psus[c.psu];
      return {
        units: m.units,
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
        price: api.configPrice(item.model, c),
      };
    },

    configPrice(modelId, c) {
      return EQ[modelId].cost
        + HW.cpus[c.cpu].price * c.cpuCount
        + HW.memory[c.mem].price * c.memCount
        + HW.drives[c.drive].price * c.driveCount
        + HW.psus[c.psu].price * c.psuCount;
    },

    price(item) { return api.specs(item).price; },
    nominalW(item) { return api.specs(item).nominalW; },

    /** Consumo real: servidores variam com a utilização de CPU. */
    actualW(state, d) {
      const s = api.specs(d);
      if (EQ[d.model].category !== 'server') return s.nominalW;
      const used = DCT.sim.customers.serverUsage(state, d.id).vcpu;
      const util = s.vcpu ? Math.min(1, used / s.vcpu) : 0;
      return s.nominalW * (IDLE_FRACTION + (1 - IDLE_FRACTION) * util);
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
        psu: c.psuCount + '× ' + psu.name + (c.psuCount >= 2 ? ' (redundante 1+1)' : ' (sem redundância)'),
        short: s.vcpu + ' vCPU · ' + U.fmtRam(s.ramGB) + ' · ' + U.fmtStorage(s.storageGB) + ' ' + HW.raid[c.raid].name.split(' (')[0],
      };
    },

    /** Chave estável para agrupar itens idênticos no estoque. */
    itemKey(item) { return item.model + (item.config ? '|' + JSON.stringify(item.config) : '') + (item.used ? '|usado:' + item.id : ''); },
  };
  return api;
})();
