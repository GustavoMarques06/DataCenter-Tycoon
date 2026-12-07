/**
 * Mercados: usados (marketplace com anúncios que mudam todo dia) e peças
 * avulsas para upgrade de servidores.
 *
 * Usados: cada anúncio tem idade, estado (A/B/C) e vendedor com reputação.
 * Por trás há um desgaste (multiplica a taxa de falha) e, às vezes, um
 * defeito oculto que aparece dias depois da instalação. Um laudo técnico
 * pago revela o defeito na maioria das vezes.
 *
 * Peças: estoque em state.parts ('mem:ddr5_32' → quantidade). O upgrade
 * altera a configuração de um servidor (instalado ou no estoque) respeitando
 * soquete, tipo de memória, baias, RAID, fontes, PDU e o uso dos clientes.
 * CPU e memória exigem desligar o servidor (~30 min fora para os clientes);
 * discos e fontes são hot-swap.
 */
DCT.sim.market = (() => {
  const U = DCT.util;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra);
  const fail = (msg, extra) => Object.assign({ ok: false, msg }, extra);
  const H_YEAR = 24 * 365;

  const SELLERS = [
    'TecnoSucata', 'Ronaldo Servers', 'DataRecicla', 'InfoUsados SP', 'Leilão Corporativo', 'ServerOutlet BR',
    'Gabriel TI', 'RackShop Usados', 'Liquida Datacenter', 'MegaInfo Seminovos', 'Desmonte Bancário', 'Lote de Empresa',
  ];
  const GRADES = {
    A: { label: 'Seminovo (A)', price: 1, wear: 1.2, defect: 0.06, desc: 'Pouco uso, sem marcas. Testado pelo vendedor.' },
    B: { label: 'Usado (B)', price: 0.85, wear: 1.6, defect: 0.16, desc: 'Marcas de uso normais. Funcionando.' },
    C: { label: 'Muito usado (C)', price: 0.68, wear: 2.3, defect: 0.32, desc: 'Vendido no estado, sem testes.' },
  };
  const DEFECTS = {
    disk: { label: 'Disco com setores realocados (SMART pré-falha)', report: 'Laudo: um disco com 312 setores realocados e erros de leitura — vai falhar em breve.' },
    psu: { label: 'Fonte com capacitores estufados', report: 'Laudo: fonte com capacitores estufados e ripple alto — risco de queimar.' },
    memory: { label: 'Módulo de memória com erros', report: 'Laudo: memtest acusou erros num DIMM.' },
    board: { label: 'Placa-mãe instável', report: 'Laudo: travamentos intermitentes no POST; suspeita de placa-mãe.' },
    doa: { label: 'Não liga (DOA)', report: 'Laudo: o equipamento não liga — placa queimada.' },
    net: { label: 'ASIC com falhas intermitentes', report: 'Laudo: perda de pacotes e reboots espontâneos sob carga.' },
  };
  const INSPECT_COST = 450;
  const INSPECT_ACCURACY = 0.85;

  const market = (state) => {
    if (!state.market) state.market = { listings: [], nextId: 1 };
    return state.market;
  };
  /*
   * Gerador próprio (mulberry32 salvo no estado): os anúncios não consomem o
   * aleatório da simulação, então comprar/olhar o mercado não muda o resto do jogo.
   */
  let R = null;
  function withRng(state, fn) {
    const M = market(state);
    if (M.seed == null) M.seed = (0x2545f491 ^ (state.time.hour * 2654435761)) >>> 0;
    const next = () => {
      M.seed = (M.seed + 0x6d2b79f5) >>> 0;
      let t = M.seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const prev = R; R = next;
    try { return fn(); } finally { R = prev; }
  }
  const rnd = () => (R ? R() : U.random());
  const chance = (p) => rnd() < p;
  const randInt = (a, b) => Math.floor(a + rnd() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const parts = (state) => { if (!state.parts) state.parts = {}; return state.parts; };

  /** Configuração de servidor "de segunda mão": preset base com variações válidas. */
  function usedConfig(model) {
    const m = EQ[model];
    const presets = Object.values(m.presets);
    for (let tries = 0; tries < 8; tries++) {
      const c = JSON.parse(JSON.stringify(pick(presets)));
      if (chance(0.5) && c.memCount > c.cpuCount) c.memCount = Math.max(c.cpuCount, Math.floor(c.memCount / 2));
      if (chance(0.3) && m.psuSlots > 1) c.psuCount = 1;
      if (chance(0.3)) {
        const drives = Object.entries(HW.drives).filter(([, x]) => m.ifaces.includes(x.iface)).map(([id]) => id);
        c.drive = pick(drives);
      }
      if (!DCT.sim.hw.configErrors(model, c).length) return c;
    }
    return JSON.parse(JSON.stringify(presets[0]));
  }

  function newListing(state) {
    const M = market(state);
    const pool = Object.keys(EQ).filter((id) => ['server', 'switch', 'router'].includes(EQ[id].category) && !EQ[id].gpuSlots); // GPU usada some do mercado na hora
    // servidores aparecem mais
    const model = chance(0.7) ? pick(pool.filter((id) => EQ[id].category === 'server')) : pick(pool.filter((id) => EQ[id].category !== 'server'));
    const m = EQ[model];
    const config = m.category === 'server' ? usedConfig(model) : null;
    const grade = pick(['A', 'B', 'B', 'C', 'C', 'A']);
    const G = GRADES[grade];
    const years = randInt(10, 70) / 10;
    const rating = Math.round((chance(0.75) ? 3.8 + rnd() * 1.2 : 2.2 + rnd() * 1.5) * 10) / 10;
    let pDef = G.defect * (rating >= 4.5 ? 0.6 : rating < 3.5 ? 1.7 : 1) * (1 + years / 10);
    const defect = chance(Math.min(0.6, pDef))
      ? (m.category === 'server' ? pick(['disk', 'disk', 'psu', 'memory', 'board', 'doa']) : pick(['net', 'net', 'doa']))
      : null;
    const fresh = DCT.sim.hw.price({ model, config });
    const price = Math.round((fresh * Math.max(0.18, 0.62 - years * 0.06) * G.price * (0.9 + rnd() * 0.2)) / 10) * 10;
    const h = state.time.hour;
    return {
      id: 'L' + (M.nextId++), model, config, grade, years, ageHours: Math.round(years * H_YEAR),
      seller: pick(SELLERS), rating, sales: randInt(rating > 4 ? 30 : 0, rating > 4 ? 900 : 60),
      price, fresh, wear: Math.round(G.wear * (0.85 + rnd() * 0.3) * 100) / 100, defect,
      postedAt: h, expiresAt: h + 24 * randInt(3, 8), report: null,
    };
  }

  const api = {
    GRADES, DEFECTS, INSPECT_COST,

    listings(state) {
      const M = market(state);
      if (!M.listings.length && !M.seeded) { M.seeded = true; withRng(state, () => { for (let i = 0; i < 9; i++) M.listings.push(newListing(state)); }); }
      return M.listings;
    },

    /** Uma vez por dia: anúncios expiram e outros aparecem. */
    daily(state) {
      const M = market(state);
      api.listings(state);
      const h = state.time.hour;
      M.listings = M.listings.filter((l) => l.expiresAt > h);
      withRng(state, () => {
        const n = randInt(1, 3);
        for (let i = 0; i < n && M.listings.length < 16; i++) M.listings.push(newListing(state));
      });
    },

    /** Laudo técnico pago: revela o defeito oculto (85% de acerto). */
    inspect(state, id) {
      const l = api.listings(state).find((x) => x.id === id);
      if (!l) return fail('Anúncio não encontrado.');
      if (l.report) return ok(l.report);
      if (state.money < INSPECT_COST) return fail('Saldo insuficiente para o laudo (' + U.fmtMoney(INSPECT_COST) + ').');
      DCT.sim.economy.expense(state, 'Laudos técnicos', INSPECT_COST);
      const found = l.defect && withRng(state, () => chance(INSPECT_ACCURACY));
      l.report = found ? DEFECTS[l.defect].report : 'Laudo: nenhum defeito encontrado nos testes.';
      l.reportBad = !!found;
      return ok(l.report);
    },

    buyUsed(state, id) {
      const M = market(state);
      const l = api.listings(state).find((x) => x.id === id);
      if (!l) return fail('Este anúncio não está mais disponível.');
      const m = EQ[l.model];
      const minLv = DCT.sim.progression.minLevel('equipment', l.model);
      if (minLv > (state.level || 1)) return fail(m.name + ' exige uma instalação de nível ' + minLv + '.');
      if (state.money < l.price) return fail('Saldo insuficiente (' + U.fmtMoney(l.price) + ').');
      DCT.sim.economy.expense(state, 'Equipamentos', l.price, { capex: true });
      const item = {
        id: DCT.state.newId(state, 'I'), model: l.model, used: true, grade: l.grade,
        ageHours: l.ageHours, wear: l.wear, defect: l.defect, price: l.price,
      };
      if (l.config) item.config = JSON.parse(JSON.stringify(l.config));
      state.inventory.push(item);
      M.listings = M.listings.filter((x) => x !== l);
      DCT.log(state, 'info', 'Comprado usado de ' + l.seller + ': ' + m.name + ' (' + GRADES[l.grade].label + ', ' + U.fmtNum(l.years, 1) + ' anos) por ' + U.fmtMoney(l.price) + '.');
      return ok(m.name + ' usado comprado por ' + U.fmtMoney(l.price) + '. Foi para o estoque.', { id: item.id });
    },

    /** Copia idade/desgaste/defeito do item de estoque para o equipamento instalado. */
    onInstall(state, item, dev) {
      if (!item.used && !item.ageHours) return;
      dev.ageHours = item.ageHours || 0;
      if (item.used) dev.used = true;
      if (item.grade) dev.grade = item.grade;
      if (item.wear) dev.wear = item.wear;
      if (item.defect) {
        dev.defect = item.defect;
        dev.defectAt = state.time.hour + (item.defect === 'doa' ? 1 : withRng(state, () => randInt(6, 24 * 12)));
      }
    },
    onUninstall(dev, back) {
      for (const k of ['used', 'grade', 'wear', 'defect', 'ageHours']) if (dev[k] != null) back[k] = dev[k];
    },

    /** Chamado pelo motor de falhas: defeito oculto se manifesta. */
    checkDefect(state, d, I) {
      if (!d.defect || state.time.hour < d.defectAt) return false;
      const kind = d.defect;
      delete d.defect; delete d.defectAt;
      if (EQ[d.model].category !== 'server') { I.open(state, 'net_failure', d.id); return true; }
      if (kind === 'disk') I.diskFails(state, d);
      else if (kind === 'psu') I.open(state, 'psu_failure', d.id);
      else if (kind === 'memory') I.open(state, 'memory_failure', d.id);
      else I.open(state, 'board_failure', d.id);
      return true;
    },

    // ---------- Peças ----------
    PART_KINDS: { cpu: 'cpus', mem: 'memory', drive: 'drives', psu: 'psus' },
    partInfo(kind, id) { return HW[api.PART_KINDS[kind]][id]; },
    partCount(state, kind, id) { return parts(state)[kind + ':' + id] || 0; },

    buyPart(state, kind, id, qty = 1) {
      const p = api.partInfo(kind, id);
      if (!p) return fail('Peça desconhecida.');
      qty = Math.max(1, Math.round(qty));
      const total = p.price * qty;
      if (state.money < total) return fail('Saldo insuficiente para ' + qty + '× ' + p.name + ' (' + U.fmtMoney(total) + ').');
      DCT.sim.economy.expense(state, 'Peças', total, { capex: true });
      const P = parts(state);
      P[kind + ':' + id] = (P[kind + ':' + id] || 0) + qty;
      DCT.log(state, 'info', 'Comprado: ' + qty + '× ' + p.name + ' por ' + U.fmtMoney(total) + '.');
      return ok(qty + '× ' + p.name + ' no estoque de peças.');
    },

    sellPart(state, kind, id, qty = 1) {
      const P = parts(state), k = kind + ':' + id;
      if (!(P[k] >= qty)) return fail('Peça não está no estoque.');
      const p = api.partInfo(kind, id);
      const value = Math.round(p.price * DCT.config.SELL_RATE * qty);
      P[k] -= qty; if (!P[k]) delete P[k];
      DCT.sim.economy.revenue(state, 'Venda de equipamentos', value);
      return ok(qty + '× ' + p.name + ' vendido(s) por ' + U.fmtMoney(value) + '.');
    },

    /** Peças compatíveis com um modelo de servidor. */
    compatible(model, kind) {
      const m = EQ[model];
      const tbl = HW[api.PART_KINDS[kind]];
      return Object.keys(tbl).filter((id) => {
        const p = tbl[id];
        if (kind === 'cpu') return p.socket === m.cpuSocket;
        if (kind === 'mem') return p.type === m.memType;
        if (kind === 'drive') return m.ifaces.includes(p.iface);
        return m.psuOptions.includes(id);
      });
    },

    /**
     * Planeja um upgrade. target: id de equipamento instalado ou de item do estoque.
     * op: { kind: 'cpu'|'mem'|'drive'|'psu', part, count, mode: 'add'|'replace' }
     * Retorna { ok, msg, config, need: {key: n}, back: {key: n}, downtime, specs }.
     */
    planUpgrade(state, target, op) {
      const I = DCT.sim.infra;
      const dev = I.deviceById(state, target);
      const item = dev ? null : state.inventory.find((x) => x.id === target);
      const obj = dev || item;
      if (!obj || EQ[obj.model].category !== 'server') return fail('Escolha um servidor.');
      const m = EQ[obj.model];
      const c = obj.config;
      const n = JSON.parse(JSON.stringify(c));
      const p = api.partInfo(op.kind, op.part);
      if (!p) return fail('Escolha uma peça.');
      if (!api.compatible(obj.model, op.kind).includes(op.part)) return fail(p.name + ' não é compatível com o ' + m.name + '.');
      const count = Math.max(1, Math.round(op.count || 1));
      const need = {}, back = {};
      const key = (k, id) => k + ':' + id;
      let downtime = false;
      const field = { cpu: ['cpu', 'cpuCount'], mem: ['mem', 'memCount'], drive: ['drive', 'driveCount'], psu: ['psu', 'psuCount'] }[op.kind];
      if (op.mode === 'add') {
        if (c[field[0]] !== op.part) {
          const what = { cpu: 'processadores', mem: 'módulos de memória', drive: 'discos', psu: 'fontes' }[op.kind];
          return fail('Para adicionar ' + what + ' use o mesmo modelo já instalado (' + api.partInfo(op.kind, c[field[0]]).name + '), ou troque todos.');
        }
        n[field[1]] += count;
        need[key(op.kind, op.part)] = count;
      } else {
        n[field[0]] = op.part;
        n[field[1]] = op.kind === 'cpu' || op.kind === 'psu' ? c[field[1]] : count;
        need[key(op.kind, op.part)] = n[field[1]];
        back[key(op.kind, c[field[0]])] = c[field[1]];
        if (op.kind === 'drive' && dev && state.contracts.some((k) => k.serverId === dev.id)) {
          return fail('Trocar todos os discos apaga os dados: migre os clientes de ' + dev.name + ' antes.');
        }
      }
      if (op.kind === 'drive' && op.mode === 'add' && HW.raid[c.raid].max) return fail(HW.raid[c.raid].name + ' não pode ser expandido.');
      const errs = DCT.sim.hw.configErrors(obj.model, n);
      if (errs.length) return fail(errs[0]);
      const sp = DCT.sim.hw.specs({ model: obj.model, config: n });
      if (dev) {
        const used = DCT.sim.customers.serverUsage(state, dev.id);
        if (used.vcpu > sp.vcpu || used.ramGB > sp.ramGB || used.storageGB > sp.storageGB) return fail('Os clientes de ' + dev.name + ' não caberiam na nova configuração.');
        const rack = I.floorById(state, dev.rackId);
        const kw = I.rackNominalKW(state, rack) - DCT.sim.hw.nominalW(dev) / 1000 + sp.nominalW / 1000;
        if (kw > EQ[rack.model].maxKW) return fail('PDU do rack excedida: ' + U.fmtNum(kw, 2) + ' kW de ' + EQ[rack.model].maxKW + ' kW.');
        downtime = op.kind === 'cpu' || op.kind === 'mem';
      }
      for (const [k, v] of Object.entries(need)) {
        const have = api.partCountKey(state, k);
        if (have < v) return fail('Faltam peças: ' + v + '× ' + api.partInfo(...k.split(':')).name + ' (tem ' + have + ').', { missing: { key: k, n: v - have }, specs: sp, downtime, back });
      }
      return ok('', { config: n, need, back, downtime, specs: sp, dev, item });
    },
    partCountKey(state, k) { return parts(state)[k] || 0; },

    upgrade(state, target, op) {
      const v = api.planUpgrade(state, target, op);
      if (!v.ok) return v;
      const P = parts(state);
      for (const [k, q] of Object.entries(v.need)) { P[k] -= q; if (!P[k]) delete P[k]; }
      for (const [k, q] of Object.entries(v.back)) P[k] = (P[k] || 0) + q;
      const obj = v.dev || v.item;
      const before = DCT.sim.hw.describe(obj.model, obj.config).short;
      obj.config = v.config;
      const after = DCT.sim.hw.describe(obj.model, obj.config).short;
      let extra = '';
      if (v.dev && v.downtime) {
        const hosted = state.contracts.filter((c) => c.serverId === v.dev.id);
        for (const c of hosted) c.blip = { h: state.time.hour + 1, f: 0.5, label: 'Servidor desligado para upgrade' };
        if (hosted.length) extra = ' ' + hosted.length + ' cliente(s) ficaram ~30 min fora durante o desligamento.';
      }
      const name = v.dev ? v.dev.name : EQ[obj.model].name + ' (estoque)';
      DCT.log(state, v.dev && v.downtime && extra ? 'warn' : 'info', 'Upgrade em ' + name + ': ' + before + ' → ' + after + '.' + extra);
      return ok('Upgrade concluído em ' + name + ': ' + after + '.' + extra);
    },
  };
  return api;
})();
