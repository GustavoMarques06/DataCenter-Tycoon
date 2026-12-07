/**
 * Modelo de dados do jogo.
 *
 * O estado é um objeto JSON puro (sem classes nem referências circulares),
 * o que permite salvá-lo diretamente no LocalStorage. Valores derivados
 * (consumo, temperatura por rack, status de rede...) NÃO ficam aqui: são
 * recalculados a cada tick por DCT.sim.snapshot().
 *
 * Entidades:
 *  floor[]     { id, name, model, x, y, status, ageHours, charge? }       equipamentos de piso
 *  devices[]   { id, name, model, config?, rackId, u, status, thermal, ageHours } equipamentos de rack
 *  inventory[] { id, model, config? }                                      estoque (comprado, não instalado)
 *  contracts[] { id, client, type, req{vcpu,ramGB,storageGB,mbps}, sla, monthly,
 *                monthsLeft, serverId, hoursUp, hoursTotal, startedAt, lastAvailability }
 *  offers[]    { id, client, type, req, sla, monthly, months, expiresAt }
 *  cables[]    { id, name, a{dev,iface}, b{dev,iface}, type, status }     cabos (DCIM)
 *  ipam        { vlans[], prefixes[], ips[] }                             endereçamento (IPAM)
 *  isp.term / isp.redundantTerm { dev, iface }                            terminação dos circuitos
 *  devices[].feeds ['A'|'B', ...]                                         PDU de cada fonte
 *  incidents[] { id, kind, targetId, status (open|repairing|rebuilding|resolved), openedAt, repairEndsAt, rebuildEndsAt, autoEndsAt, cost, outcome }
 *
 * status de equipamento: 'ok' | 'degraded' | 'failed' | 'repairing'
 * thermal de equipamento de rack: 'ok' | 'throttled' | 'shutdown'
 */
globalThis.DCT = globalThis.DCT || {};

DCT.state = {
  create() {
    const cfg = DCT.config;
    return {
      version: cfg.SAVE_VERSION,
      nextId: 1,
      counters: {},
      time: { hour: 0 },
      money: cfg.START_MONEY,
      reputation: cfg.START_REPUTATION,
      level: 1,     // nível da instalação (DCT.data.levels)
      staff: { posts: [], nextName: 0 },
      room: { width: cfg.ROOM_W, height: cfg.ROOM_H, baseSupplyKW: cfg.BASE_SUPPLY_KW },
      floor: [],
      devices: [],
      inventory: [],
      isp: { plan: 'none', up: true, redundant: false, term: null, redundantTerm: null },
      cables: [],
      ipam: { vlans: [], prefixes: [], ips: [], nextVlan: 100, nextTenantNet: 0 },
      settings: { autoCable: true },
      ifDown: {},
      syslog: {},   // eventos recentes por equipamento (lidos pelo terminal)
      vmOff: {},
      market: { listings: [], nextId: 1 }, // usados (DCT.sim.market)
      rivals: DCT.sim && DCT.sim.rivals ? DCT.sim.rivals.initial() : null, // concorrentes (DCT.sim.rivals)
      research: { done: [], current: null }, // pesquisa e tecnologia (DCT.sim.research)
      events: { list: [], campaigns: [], seq: 0, lastBF: -1 }, // eventos e campanhas (DCT.sim.events)
      security: DCT.sim && DCT.sim.security ? DCT.sim.security.initial() : null, // DDoS, borda e atualizações (DCT.sim.security)
      parts: {},      // peças avulsas para upgrade: 'mem:ddr5_32' → quantidade
      clusters: [],   // clusters de virtualização (DCT.sim.virt)
      migrations: [], // migrações de VM em andamento    // VMs de clientes desligadas pelo operador (virsh destroy/shutdown)
      power: { utilityUp: true, mode: 'utility', outageHours: 0, itPowered: true, coolingPowered: true, itFraction: 1 },
      thermal: { roomTemp: cfg.AMBIENT_C },
      contracts: [],
      offers: [],
      incidents: [],
      finance: {
        month: { revenue: {}, expense: {}, capex: 0, bonus: 0 },
        history: [],
        negativeDays: 0,
        energyKWhMonth: 0,
      },
      samples: { hourly: [], daily: [] },
      objectives: { done: [] },
      expansion: { planned: null, build: null }, // próximo site e obra em andamento (DCT.sim.sites)
      sites: [{ id: 'hq' }], // data centers da empresa; 'hq' é a sede (DCT.sim.sites)
      site: 'hq',            // site em operação: os campos dele ficam no topo do estado
      siteData: {},          // campos dos outros sites
      // identidade da empresa (DCT.sim.company)
      company: { name: 'Minha Data Center', founder: '', slogan: '', city: 'sao_paulo', logo: 'server', color: DCT.data.company.colors[0], founded: 0, renamed: 0 },
      tutorial: { active: false, step: 0, done: false }, // tutorial guiado (DCT.sim.tutorial)
      log: [],
      stats: { contractsCompleted: 0, slaBreaches: 0, incidentsResolved: 0 },
      gameOver: false,
    };
  },

  /** Gera um id único e persistente. */
  newId(state, prefix) {
    return prefix + (state.nextId++);
  },

  /** Gera um nome sequencial legível, ex.: SRV-03. */
  newName(state, prefix) {
    state.counters[prefix] = (state.counters[prefix] || 0) + 1;
    return prefix + '-' + String(state.counters[prefix]).padStart(2, '0');
  },
};
