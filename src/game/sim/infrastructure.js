/**
 * Infraestrutura física: compra, estoque, posicionamento na planta e
 * instalação de equipamentos nos racks — com validação de espaço,
 * compatibilidade e capacidade elétrica.
 *
 * Todas as ações retornam { ok: boolean, msg: string }.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.infra = (function () {
  const EQ = DCT.data.equipment;
  const U = DCT.util;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });

  const NAME_PREFIX = {
    rack: 'R', cooling: 'AC', ups: 'UPS', panel: 'QD', generator: 'GER',
    server: 'SRV', switch: 'SW', router: 'RT',
  };

  let rackIdx = null; // índice temporário (withRackIndex)
  const api = {
    model(id) { return EQ[id]; },

    // ---------- Consultas ----------
    // Geradores ficam no pátio externo: não ocupam tile da sala.
    floorAt(state, x, y) { return state.floor.find((f) => f.x === x && f.y === y && EQ[f.model].category !== 'generator') || null; },
    floorById(state, id) { return state.floor.find((f) => f.id === id) || null; },
    deviceById(state, id) { return state.devices.find((d) => d.id === id) || null; },
    entityById(state, id) { return api.floorById(state, id) || api.deviceById(state, id) || (state.cables || []).find((c) => c.id === id) || null; },
    floorOf(state, category) { return state.floor.filter((f) => EQ[f.model].category === category); },
    racks(state) { return api.floorOf(state, 'rack'); },
    devicesOf(state, category) { return state.devices.filter((d) => EQ[d.model].category === category); },
    servers(state) { return api.devicesOf(state, 'server'); },
    devicesInRack(state, rackId) {
      if (rackIdx && rackIdx.state === state) { const l = rackIdx.map.get(rackId); return l ? l.slice() : []; }
      return state.devices.filter((d) => d.rackId === rackId);
    },
    /** Roda fn com os equipamentos indexados por rack (só para leitura, ex.: desenhar um quadro). */
    withRackIndex(state, fn) {
      if (rackIdx) return fn();
      const map = new Map();
      for (const d of state.devices) { let l = map.get(d.rackId); if (!l) map.set(d.rackId, (l = [])); l.push(d); }
      rackIdx = { state, map };
      try { return fn(); } finally { rackIdx = null; }
    },
    inventoryCount(state, modelId) { return state.inventory.filter((i) => i.model === modelId).length; },
    /** Item de estoque por id ('I12') ou o primeiro de um modelo. */
    findInventory(state, ref) {
      return state.inventory.find((i) => i.id === ref) || state.inventory.find((i) => i.model === ref) || null;
    },
    hasOpenIncident(state, targetId) {
      return state.incidents.some((i) => i.targetId === targetId && i.status !== 'resolved');
    },

    /** Mapa de ocupação do rack: índice 1..units -> id do dispositivo ou null. */
    rackOccupancy(state, rack) {
      const units = EQ[rack.model].units;
      const occ = new Array(units + 1).fill(null);
      for (const d of api.devicesInRack(state, rack.id)) {
        const m = EQ[d.model];
        for (let u = d.u; u < d.u + m.units; u++) occ[u] = d.id;
      }
      return occ;
    },
    rackUsedUnits(state, rack) {
      return U.sum(api.devicesInRack(state, rack.id), (d) => EQ[d.model].units);
    },
    /** Menor posição U com `units` unidades contíguas livres, ou null. */
    findFreeSlot(state, rack, units) {
      const occ = api.rackOccupancy(state, rack);
      const total = EQ[rack.model].units;
      for (let u = 1; u + units - 1 <= total; u++) {
        let free = true;
        for (let k = u; k < u + units; k++) if (occ[k]) { free = false; break; }
        if (free) return u;
      }
      return null;
    },
    /** As posições U..U+units-1 estão livres no rack? (ignoreId: equipamento sendo movido) */
    slotFits(state, rack, u, units, ignoreId) {
      if (!(u >= 1) || u + units - 1 > EQ[rack.model].units) return false;
      for (const d of api.devicesInRack(state, rack.id)) {
        if (d.id === ignoreId) continue;
        const a = d.u, b = d.u + EQ[d.model].units - 1;
        if (u <= b && u + units - 1 >= a) return false;
      }
      return true;
    },
    /** Potência nominal instalada no rack (para validação). */
    rackNominalKW(state, rack) {
      return U.sum(api.devicesInRack(state, rack.id), (d) => DCT.sim.hw.nominalW(d)) / 1000;
    },
    /** Capacidade elétrica da sala (entrada + quadros de distribuição). */
    supplyKW(state) {
      return state.room.baseSupplyKW + U.sum(api.floorOf(state, 'panel'), (p) => EQ[p.model].supplyKW) - (DCT.sim.halls ? DCT.sim.halls.leasedKW(state) : 0);
    },
    /** Carga nominal total (TI + refrigeração) considerando tudo instalado. */
    nominalLoadKW(state) {
      const it = U.sum(state.devices, (d) => DCT.sim.hw.nominalW(d)) / 1000;
      const cooling = U.sum(api.floorOf(state, 'cooling'), (c) => EQ[c.model].powerKW);
      return it + cooling;
    },
    /** Valor de aquisição de tudo que está instalado (base da manutenção). */
    installedValue(state) {
      // Manutenção incide sobre o hardware; licença de software não tem manutenção.
      return U.sum(state.floor, (f) => EQ[f.model].cost) + U.sum(state.devices, (d) => (d.config ? DCT.sim.hw.hardwarePrice(d.model, d.config) : DCT.sim.hw.price(d)));
    },

    // ---------- Loja e estoque ----------
    /** Compra um equipamento. Servidores exigem uma configuração válida. */
    buy(state, modelId, config) {
      const m = EQ[modelId];
      if (!m) return fail('Equipamento desconhecido.');
      const minLv = DCT.sim.progression.minLevel('equipment', modelId);
      if (minLv > (state.level || 1)) return fail(m.name + ' exige uma instalação de nível ' + minLv + ' (' + DCT.data.levels[minLv - 1].name + ').');
      const tech = DCT.sim.research.lockedBy(state, modelId);
      if (tech) return fail(m.name + ' exige a tecnologia ' + DCT.data.research[tech].name + ' (Tecnologia).');
      const item = { id: null, model: modelId };
      if (m.category === 'server') {
        const errs = DCT.sim.hw.configErrors(modelId, config);
        if (errs.length) return fail(errs[0]);
        item.config = JSON.parse(JSON.stringify(config));
      }
      const price = DCT.sim.hw.price(item);
      if (state.money < price) return fail('Saldo insuficiente para comprar ' + m.name + ' (' + U.fmtMoney(price) + ').');
      DCT.sim.economy.expense(state, 'Equipamentos', price, { capex: true });
      item.id = DCT.state.newId(state, 'I');
      state.inventory.push(item);
      DCT.log(state, 'info', 'Comprado: ' + m.name + (item.config ? ' (' + DCT.sim.hw.describe(modelId, item.config).short + ')' : '') + ' por ' + U.fmtMoney(price) + '.');
      return ok(m.name + ' adicionado ao estoque.', { id: item.id });
    },

    sell(state, ref) {
      const item = api.findInventory(state, ref);
      if (!item) return fail('Item não está no estoque.');
      const m = EQ[item.model];
      const value = Math.round((item.used ? Math.min(item.price || 0, DCT.sim.hw.price(item)) : DCT.sim.hw.price(item)) * DCT.config.SELL_RATE);
      state.inventory.splice(state.inventory.indexOf(item), 1);
      DCT.sim.economy.revenue(state, 'Venda de equipamentos', value);
      DCT.log(state, 'info', 'Vendido: ' + m.name + ' por ' + U.fmtMoney(value) + '.');
      return ok(m.name + ' vendido por ' + U.fmtMoney(value) + '.');
    },

    // ---------- Planta ----------
    /** Valida (sem alterar) se um modelo de piso pode ser colocado em x,y. */
    canPlaceFloor(state, modelId, x, y) {
      const m = EQ[modelId];
      if (!m || m.kind !== 'floor') return fail('Este equipamento não é posicionado no piso.');
      if (x < 0 || y < 0 || x >= state.room.width || y >= state.room.height) return fail('Fora da sala.');
      if (DCT.sim.halls && DCT.sim.halls.wallAt(state, x, y)) return fail(DCT.sim.halls.wallAt(state, x, y) === 'door' ? 'Esta é a passagem entre os halls.' : 'Parede entre os halls.');
      { const hl = DCT.sim.halls && DCT.sim.halls.hallAt(state, x); if (hl && hl.lease) return fail(hl.name + ' está alugado para ' + hl.lease.client + '.'); }
      if (m.category !== 'generator' && api.floorAt(state, x, y)) return fail('Posição ocupada.');
      if (!api.inventoryCount(state, modelId)) return fail('Nenhum ' + m.name + ' no estoque. Compre na Loja.');
      if (m.powerKW) {
        const load = api.nominalLoadKW(state) + m.powerKW;
        const cap = api.supplyKW(state);
        if (load > cap) {
          return fail('Capacidade elétrica insuficiente: ' + U.fmtNum(load, 1) + ' kW de ' + U.fmtNum(cap, 1) + ' kW. Instale um quadro de distribuição.');
        }
      }
      return ok('');
    },

    placeFloor(state, modelId, x, y) {
      const v = api.canPlaceFloor(state, modelId, x, y);
      if (!v.ok) return v;
      const m = EQ[modelId];
      const idx = state.inventory.findIndex((i) => i.model === modelId);
      state.inventory.splice(idx, 1);
      const ent = {
        id: DCT.state.newId(state, 'F'),
        name: DCT.state.newName(state, m.liquid && m.category === 'cooling' ? 'CDU' : NAME_PREFIX[m.category]),
        model: modelId, x, y, status: 'ok', ageHours: 0,
      };
      if (m.category === 'ups') ent.charge = m.batteryKWh;
      state.floor.push(ent);
      DCT.log(state, 'info', m.name + ' ' + ent.name + (m.category === 'generator' ? ' instalado no pátio externo.' : ' instalado na posição (' + (x + 1) + ', ' + (y + 1) + ').'));
      return ok(ent.name + ' instalado.', { id: ent.id });
    },

    removeFloor(state, id) {
      const ent = api.floorById(state, id);
      if (!ent) return fail('Equipamento não encontrado.');
      const m = EQ[ent.model];
      if (m.category === 'rack' && api.devicesInRack(state, id).length) {
        return fail('Esvazie o rack antes de removê-lo.');
      }
      if (api.hasOpenIncident(state, id)) return fail('Há um incidente aberto neste equipamento.');
      if (m.category === 'panel') {
        const capAfter = api.supplyKW(state) - m.supplyKW;
        if (api.nominalLoadKW(state) > capAfter) return fail('A carga instalada excederia a capacidade elétrica sem este quadro.');
      }
      state.floor.splice(state.floor.indexOf(ent), 1);
      state.inventory.push({ id: DCT.state.newId(state, 'I'), model: ent.model });
      DCT.log(state, 'info', ent.name + ' removido e devolvido ao estoque.');
      return ok(ent.name + ' devolvido ao estoque.');
    },

    // ---------- Racks ----------
    /** ref = id do item de estoque ou id do modelo (usa o primeiro do estoque). */
    canInstallDevice(state, ref, rackId, at) {
      const item = api.findInventory(state, ref);
      const m = item ? EQ[item.model] : EQ[ref];
      if (!m || m.kind !== 'rack') return fail('Este equipamento não é instalado em rack.');
      const rack = api.floorById(state, rackId);
      if (!rack || EQ[rack.model].category !== 'rack') return fail('Selecione um rack.');
      if (!item) return fail('Nenhum ' + m.name + ' no estoque. Compre na Loja.');
      if (m.dlc && !EQ[rack.model].liquid) return fail('O ' + m.name + ' é refrigerado a líquido: instale num rack com manifold e porta refrigerada (' + EQ.rack_liq48.name + ').');
      const powerKW = DCT.sim.hw.nominalW(item) / 1000;
      let u;
      if (at != null) {
        u = Math.round(at);
        if (u < 1 || u + m.units - 1 > EQ[rack.model].units) return fail(m.name + ' (' + m.units + 'U) não cabe a partir da U' + u + ' de ' + rack.name + '.');
        if (!api.slotFits(state, rack, u, m.units)) return fail('U' + u + (m.units > 1 ? '–' + (u + m.units - 1) : '') + ' de ' + rack.name + ' já está ocupada.');
      } else {
        u = api.findFreeSlot(state, rack, m.units);
        if (u === null) return fail('Sem ' + m.units + 'U contíguos livres em ' + rack.name + '.');
      }
      const rackKW = api.rackNominalKW(state, rack) + powerKW;
      if (rackKW > EQ[rack.model].maxKW) {
        return fail('PDU do rack excedida: ' + U.fmtNum(rackKW, 2) + ' kW de ' + EQ[rack.model].maxKW + ' kW.');
      }
      const load = api.nominalLoadKW(state) + powerKW;
      const cap = api.supplyKW(state);
      if (load > cap) {
        return fail('Capacidade elétrica da sala insuficiente: ' + U.fmtNum(load, 1) + ' kW de ' + U.fmtNum(cap, 1) + ' kW.');
      }
      return ok('', { u, item });
    },

    installDevice(state, ref, rackId, at) {
      const v = api.canInstallDevice(state, ref, rackId, at);
      if (!v.ok) return v;
      const item = v.item;
      const m = EQ[item.model];
      const rack = api.floorById(state, rackId);
      state.inventory.splice(state.inventory.indexOf(item), 1);
      const dev = {
        id: DCT.state.newId(state, 'D'),
        name: DCT.state.newName(state, NAME_PREFIX[m.category]),
        model: item.model, rackId, u: v.u, status: 'ok', thermal: 'ok', ageHours: 0,
      };
      if (item.config) dev.config = item.config;
      DCT.sim.market.onInstall(state, item, dev);
      state.devices.push(dev);
      DCT.sim.dcim.onInstall(state, dev);
      if (m.category === 'server') DCT.sim.security.onInstall(state, dev.id);
      DCT.log(state, 'info', m.name + ' ' + dev.name + ' instalado em ' + rack.name + ' (U' + dev.u + ').');
      return ok(dev.name + ' instalado em ' + rack.name + '.', { id: dev.id });
    },

    /**
     * Reposiciona um equipamento dentro do mesmo rack (cabos e PDU seguem iguais).
     * Servidor com clientes precisa ser desligado: os serviços ficam fora ~30 min.
     */
    moveDevice(state, id, u) {
      const dev = api.deviceById(state, id);
      if (!dev) return fail('Equipamento não encontrado.');
      const rack = api.floorById(state, dev.rackId);
      const m = EQ[dev.model];
      u = Math.round(u);
      if (u === dev.u) return ok('');
      if (u < 1 || u + m.units - 1 > EQ[rack.model].units) return fail(dev.name + ' (' + m.units + 'U) não cabe a partir da U' + u + '.');
      if (!api.slotFits(state, rack, u, m.units, dev.id)) return fail('U' + u + (m.units > 1 ? '–' + (u + m.units - 1) : '') + ' de ' + rack.name + ' já está ocupada.');
      if ((state.migrations || []).some((x) => x.from === id || x.to === id)) return fail(dev.name + ' tem uma migração de VM em andamento.');
      const from = dev.u;
      dev.u = u;
      const hosted = state.contracts.filter((c) => c.serverId === id);
      for (const c of hosted) c.blip = { h: state.time.hour + 1, f: 0.5, label: 'Servidor desligado para reposicionar no rack' };
      const range = (x) => 'U' + x + (m.units > 1 ? '–' + (x + m.units - 1) : '');
      DCT.log(state, hosted.length ? 'warn' : 'info', dev.name + ' movido de ' + range(from) + ' para ' + range(u) + ' em ' + rack.name
        + (hosted.length ? ' — ' + hosted.length + ' cliente(s) ficaram ~30 min fora do ar durante o desligamento.' : '.'));
      return ok(dev.name + ' movido para ' + range(u) + '.' + (hosted.length ? ' Clientes ficaram ~30 min fora.' : ''));
    },

    uninstallDevice(state, id) {
      const dev = api.deviceById(state, id);
      if (!dev) return fail('Equipamento não encontrado.');
      if (state.contracts.some((c) => c.serverId === id)) {
        return fail('Migre ou encerre os contratos hospedados em ' + dev.name + ' antes de removê-lo.');
      }
      if (api.hasOpenIncident(state, id)) return fail('Há um incidente aberto neste equipamento.');
      DCT.sim.dcim.onUninstall(state, dev);
      state.devices.splice(state.devices.indexOf(dev), 1);
      const back = { id: DCT.state.newId(state, 'I'), model: dev.model };
      if (dev.config) back.config = dev.config;
      DCT.sim.market.onUninstall(dev, back);
      state.inventory.push(back);
      DCT.log(state, 'info', dev.name + ' removido do rack e devolvido ao estoque.');
      return ok(dev.name + ' devolvido ao estoque.');
    },
  };
  return api;
})();
