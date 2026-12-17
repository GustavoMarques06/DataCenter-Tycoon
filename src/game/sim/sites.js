/**
 * Sites: geografia das cidades (distância, latência, free cooling), o
 * planejamento e a obra de novos data centers e a troca do site em operação.
 *
 * Vários sites no mesmo estado: os campos de cada site (sala, equipamentos,
 * rede, contratos, incidentes, equipe...) ficam no topo do estado só para o
 * site ATIVO; os demais esperam em state.siteData[id]. Assim todo o resto da
 * simulação continua lendo state.devices, state.contracts etc. A cada tick,
 * simulation.js troca cada site para o topo (withSite) e roda a hora dele.
 *
 *  state.sites[]   { id, city, tier, openedAt }   'hq' é a sede (cidade e nível vêm da empresa)
 *  state.site      id do site ativo
 *  state.siteData  { id: { room, floor, devices, ... } } sites fora do topo
 *  state.expansion { planned, build: { city, startedAt, endsAt, cost } | null }
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.sites = (function () {
  const C = () => DCT.data.cities;
  const LV = () => DCT.data.levels;
  const U = () => DCT.util;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const R_EARTH = 6371;
  const DAY = 24;
  /** Nível da empresa em que o segundo data center libera. */
  const UNLOCK_LEVEL = 3;
  /** Quantos sites a empresa pode ter (sede incluída). */
  const MAX_SITES = 2;
  /** Duração da obra de um site novo, em dias. */
  const BUILD_DAYS = 30;
  /** Custo base da obra (prédio do porte de um Enterprise DC numa cidade de terreno médio). */
  const BUILD_BASE = 300000;
  /** Porte com que um site novo abre (DCT.data.levels). */
  const START_TIER = 2;
  /** Campos do estado que pertencem a cada site. */
  const LOCAL = ['room', 'floor', 'devices', 'inventory', 'isp', 'cables', 'ipam', 'ifDown', 'syslog', 'vmOff', 'clusters', 'migrations',
    'power', 'thermal', 'contracts', 'incidents', 'security', 'samples', 'staff', 'weather'];
  const rad = (d) => (d * Math.PI) / 180;

  const api = {
    UNLOCK_LEVEL, MAX_SITES, BUILD_DAYS, START_TIER, LOCAL,
    /** Regiões do mundo, na ordem em que a lista aparece. */
    REGIONS: { br: 'Brasil', am: 'Américas', eu: 'Europa', as: 'Ásia e Oceania', af: 'África e Oriente Médio' },
    city(id) { return C()[id] || null; },
    label(id) { const c = C()[id]; return c ? c.name + (c.country === 'BR' ? ' (' + c.uf + ')' : ', ' + c.uf) : '—'; },
    region(id) { const c = C()[id]; return !c ? null : c.country === 'BR' ? 'br' : c.region || 'am'; },
    hq(state) { return DCT.sim.company.ensure(state).city; },
    ensure(state) {
      if (!state.expansion) state.expansion = { planned: null, build: null };
      if (!('build' in state.expansion)) state.expansion.build = null;
      if (!Array.isArray(state.sites) || !state.sites.length) state.sites = [{ id: 'hq' }];
      if (!state.site) state.site = 'hq';
      if (!state.siteData) state.siteData = {};
      return state.expansion;
    },
    planned(state) { return api.ensure(state).planned; },
    building(state) { return api.ensure(state).build; },
    unlocked(state) { return (state.level || 1) >= UNLOCK_LEVEL; },

    // ---------------- Geografia ----------------
    /** Distância pela superfície (haversine), em km. */
    distanceKm(a, b) {
      const A = C()[a], B = C()[b];
      if (!A || !B) return 0;
      const dLat = rad(B.lat - A.lat), dLon = rad(B.lon - A.lon);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(A.lat)) * Math.cos(rad(B.lat)) * Math.sin(dLon / 2) ** 2;
      return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
    },
    /**
     * Latência estimada de ida e volta (ms): a luz na fibra anda ~200 km/ms e a
     * rota real é ~1,5× a distância em linha reta; +2 ms de equipamentos.
     */
    latencyMs(a, b) {
      if (a === b) return 0;
      return Math.round((2 * api.distanceKm(a, b) * 1.5) / 200 + 2);
    },
    /** Fração do ano com ar externo frio o bastante para o free cooling. */
    freeCooling(id) {
      const c = C()[id];
      return c ? Math.max(0, Math.min(0.95, (24 - c.tempC) / 14)) : 0;
    },
    /** Resumo para a interface: o que a cidade tem de bom e de ruim. */
    traits(id) {
      const c = C()[id];
      if (!c) return [];
      const out = [];
      const fc = api.freeCooling(id);
      if (fc >= 0.5) out.push({ good: true, text: 'Free cooling em ' + Math.round(fc * 100) + '% do ano' });
      else if (fc < 0.15) out.push({ good: false, text: 'Quase sem free cooling' });
      if (c.power <= 0.8) out.push({ good: true, text: 'Energia barata' });
      else if (c.power >= 1.15) out.push({ good: false, text: 'Energia cara' });
      if (c.conn >= 5) out.push({ good: true, text: 'Hub de conectividade' });
      if (c.grid <= 2) out.push({ good: false, text: 'Rede elétrica instável' });
      if (c.rent >= 1.5) out.push({ good: false, text: 'Terreno caro' });
      else if (c.rent <= 0.85) out.push({ good: true, text: 'Terreno barato' });
      for (const r of c.risks || []) if (!out.some((o) => o.text === r)) out.push({ good: false, text: r });
      return out;
    },
    /** Custos da cidade em relação aos da sede (a sede é a referência do jogo). */
    powerFactor(state, cityId) { const c = C()[cityId], h = C()[api.hq(state)]; return c && h ? c.power / h.power : 1; },
    rentFactor(state, cityId) { const c = C()[cityId], h = C()[api.hq(state)]; return c && h ? c.rent / h.rent : 1; },
    /** Energia da refrigeração em relação à sede: cidade mais fria, mais horas de free cooling. */
    coolingFactor(state, cityId) {
      const d = api.freeCooling(cityId) - api.freeCooling(api.hq(state));
      return Math.max(0.4, Math.min(1.6, 1 - 0.6 * d));
    },
    /** Preço do kWh na cidade (tarifa da sede × fator da cidade). */
    kwhAt(state, cityId) { return DCT.config.ENERGY_PRICE_KWH * api.powerFactor(state, cityId); },

    // ---------------- Sites da empresa ----------------
    list(state) { api.ensure(state); return state.sites; },
    ids(state) { return api.list(state).map((s) => s.id); },
    many(state) { return api.list(state).length > 1; },
    active(state) { api.ensure(state); return state.site; },
    isHq(state) { return api.active(state) === 'hq'; },
    meta(state, id) { return api.list(state).find((s) => s.id === (id || api.active(state))) || null; },
    cityOf(state, id) {
      id = id || api.active(state);
      if (id === 'hq') return api.hq(state);
      const m = api.meta(state, id);
      return m ? m.city : null;
    },
    /** Porte do prédio (índice em DCT.data.levels): a sede acompanha o nível da empresa. */
    tier(state, id) {
      id = id || api.active(state);
      if (id === 'hq') return state.level || 1;
      const m = api.meta(state, id);
      return m ? m.tier : 1;
    },
    tierLevel(state, id) { const L = LV(); return L[Math.min(L.length, Math.max(1, api.tier(state, id))) - 1]; },
    name(state, id) { const c = C()[api.cityOf(state, id)]; return c ? c.name : '—'; },
    siteByCity(state, cityId) { return api.list(state).find((s) => api.cityOf(state, s.id) === cityId) || null; },
    /** Campos do site (o próprio estado, se for o ativo). */
    bundle(state, id) { return id === api.active(state) ? state : state.siteData[id]; },
    /** Soma fn(bundle, meta) em todos os sites, sem trocar o site ativo. */
    sum(state, fn) {
      let t = 0;
      for (const s of api.list(state)) { const b = api.bundle(state, s.id); if (b) t += fn(b, s) || 0; }
      return t;
    },
    /** Lista para a interface: { id, name, city, hq, active, tier, openIncidents, contracts }. */
    overview(state) {
      return api.list(state).map((s) => {
        const b = api.bundle(state, s.id) || {};
        return {
          id: s.id, name: api.name(state, s.id), city: api.cityOf(state, s.id), hq: s.id === 'hq', active: s.id === api.active(state), tier: api.tier(state, s.id),
          openIncidents: (b.incidents || []).filter((i) => i.status !== 'resolved').length,
          contracts: (b.contracts || []).length,
        };
      });
    },
    /** Prefixo das mensagens do log quando há mais de um site. */
    logTag(state) {
      if (!state.sites || state.sites.length < 2 || !state.site || state.site === 'hq') return '';
      return '[' + api.name(state, state.site) + '] ';
    },

    /** Campos novos de um site vazio do porte indicado. */
    freshLocal(state, tier) {
      const base = DCT.state.create();
      const L = LV()[tier - 1];
      const b = {};
      for (const k of LOCAL) b[k] = base[k];
      b.room = { width: L.room.w, height: L.room.h, baseSupplyKW: L.supplyKW };
      b.staff = { posts: [], nextName: 12 };
      b.samples = { hourly: [], daily: (state.samples.daily || []).slice() };
      b.security.nextAdvisory = state.time.hour + DCT.util.randInt(20, 50) * DAY;
      return b;
    },

    /** Coloca o site no topo do estado (o anterior vai para siteData). */
    swapTo(state, id) {
      const cur = api.active(state);
      if (id === cur) return;
      const next = state.siteData[id];
      if (!next) throw new Error('Site inexistente: ' + id);
      const out = {};
      for (const k of LOCAL) out[k] = state[k];
      state.siteData[cur] = out;
      const def = LOCAL.some((k) => !(k in next)) ? DCT.state.create() : null;
      for (const k of LOCAL) state[k] = k in next ? next[k] : def[k];
      delete state.siteData[id];
      state.site = id;
    },
    /** Executa fn com o site id no topo e depois volta ao site que estava ativo. */
    withSite(state, id, fn) {
      const prev = api.active(state);
      if (id === prev) return fn();
      api.swapTo(state, id);
      try { return fn(); } finally { api.swapTo(state, prev); }
    },
    /** Ação do jogador: passa a operar outro site. */
    switchTo(state, id) {
      if (!api.meta(state, id)) return fail('Site inexistente.');
      if (id === api.active(state)) return fail('Você já está em ' + api.name(state, id) + '.');
      api.swapTo(state, id);
      return ok('Operando ' + api.name(state, id) + (id === 'hq' ? ' (sede)' : '') + '.');
    },

    // ---------------- Custos do site ativo ----------------
    rent(state) { return api.tierLevel(state).rent * (api.isHq(state) ? 1 : api.rentFactor(state, api.cityOf(state))) + (DCT.sim.halls ? DCT.sim.halls.rent(state) : 0); },
    powerMult(state) { return api.isHq(state) ? 1 : api.powerFactor(state, api.cityOf(state)); },
    coolingMult(state) { return api.isHq(state) ? 1 : api.coolingFactor(state, api.cityOf(state)); },

    // ---------------- Planejamento e obra ----------------
    /** Marca a cidade do próximo site (de graça; a obra começa a partir do nível 3). */
    plan(state, id) {
      const c = C()[id];
      if (!c) return fail('Cidade inválida.');
      if (id === api.hq(state)) return fail(c.name + ' já é a sua sede: escolha outra cidade para ter redundância geográfica.');
      if (api.siteByCity(state, id)) return fail('Você já tem um data center em ' + c.name + '.');
      const E = api.ensure(state);
      if (E.build) return fail('Já há uma obra em andamento em ' + C()[E.build.city].name + '.');
      if (E.planned === id) return fail(c.name + ' já é a cidade escolhida.');
      E.planned = id;
      DCT.log(state, 'info', 'Próximo data center planejado em ' + api.label(id) + ': ' + Math.round(api.distanceKm(api.hq(state), id)).toLocaleString('pt-BR') + ' km da sede, ~' + api.latencyMs(api.hq(state), id) + ' ms de latência.');
      return ok('Próximo site marcado em ' + c.name + '.');
    },
    unplan(state) {
      const E = api.ensure(state);
      if (E.build) return fail('A obra já começou.');
      if (!E.planned) return fail('Nenhuma cidade escolhida.');
      E.planned = null;
      return ok('Escolha desfeita.');
    },
    /** Obra de um site novo: terreno, prédio, subestação e piso elevado (fora do Brasil, +40%). */
    buildCost(state, cityId) {
      const c = C()[cityId];
      if (!c) return 0;
      return Math.round((BUILD_BASE * api.rentFactor(state, cityId) * (c.country === 'BR' ? 1 : 1.4)) / 5000) * 5000;
    },
    /** Aluguel e taxas mensais de um site novo na cidade. */
    rentAt(state, cityId) { return LV()[START_TIER - 1].rent * api.rentFactor(state, cityId); },
    /** O que impede a obra agora (null se nada). */
    buildBlock(state, cityId) {
      const E = api.ensure(state);
      if (!api.unlocked(state)) return 'A obra de um novo data center libera no nível ' + UNLOCK_LEVEL + ' (' + LV()[UNLOCK_LEVEL - 1].name + ').';
      if (E.build) return 'Já há uma obra em andamento em ' + C()[E.build.city].name + '.';
      if (api.list(state).length >= MAX_SITES) return 'Por enquanto a empresa opera no máximo ' + MAX_SITES + ' data centers.';
      if (!C()[cityId]) return 'Cidade inválida.';
      if (cityId === api.hq(state) || api.siteByCity(state, cityId)) return 'Você já tem um data center em ' + C()[cityId].name + '.';
      const cost = api.buildCost(state, cityId);
      if (state.money < cost) return 'Saldo insuficiente para a obra (' + U().fmtMoney(cost) + ').';
      return null;
    },
    build(state, cityId) {
      cityId = cityId || api.planned(state);
      const why = api.buildBlock(state, cityId);
      if (why) return fail(why);
      const E = api.ensure(state);
      const cost = api.buildCost(state, cityId);
      DCT.sim.economy.expense(state, 'Obras e expansão', cost, { capex: true });
      const h = state.time.hour;
      E.build = { city: cityId, startedAt: h, endsAt: h + BUILD_DAYS * DAY, cost };
      E.planned = cityId;
      DCT.log(state, 'success', 'Obra do novo data center em ' + api.label(cityId) + ' começou: ' + U().fmtMoney(cost) + ', pronta em ' + BUILD_DAYS + ' dias.');
      const co = DCT.sim.company.ensure(state);
      if (state.rivals) DCT.sim.rivals.news(state, 'player', 'expansion', co.name + ' começa a construir um data center em ' + api.label(cityId) + '.');
      return ok('Obra iniciada em ' + C()[cityId].name + '.');
    },
    /** Fração da obra concluída (0..1). */
    buildProgress(state) {
      const b = api.building(state);
      if (!b) return 0;
      return Math.max(0, Math.min(1, (state.time.hour - b.startedAt) / (b.endsAt - b.startedAt)));
    },
    /** Inaugura o site: sala vazia, sem link nem equipe. */
    open(state) {
      const E = api.ensure(state);
      const b = E.build;
      if (!b) return null;
      const id = DCT.state.newId(state, 'S');
      state.sites.push({ id, city: b.city, tier: START_TIER, openedAt: state.time.hour });
      state.siteData[id] = api.freshLocal(state, START_TIER);
      api.withSite(state, id, () => DCT.sim.dcim.initState(state));
      // cada filial nasce com a cara da região (e diferente da sede)
      { const c = C()[b.city] || {}; const hqStyle = (state.company && state.company.roomStyle) || 'classic';
        const order = c.tempC >= 24 ? ['hospital', 'led', 'industrial', 'classic'] : c.tempC <= 9 ? ['industrial', 'led', 'hospital', 'classic'] : c.country === 'BR' ? ['led', 'industrial', 'hospital', 'classic'] : ['industrial', 'hospital', 'led', 'classic'];
        state.siteData[id].room.style = order.find((x) => x !== hqStyle); }
      E.build = null;
      if (E.planned === b.city) E.planned = null;
      const L = LV()[START_TIER - 1];
      if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'build', 'Novo data center em ' + api.label(b.city));
      DCT.log(state, 'success', 'Novo data center inaugurado em ' + api.label(b.city) + ': sala ' + L.room.w + '×' + L.room.h + ' e ' + U().fmtNum(L.supplyKW) + ' kW de entrada. Troque de site no topo da tela para equipá-lo.');
      const co = DCT.sim.company.ensure(state);
      if (state.rivals) DCT.sim.rivals.news(state, 'player', 'expansion', co.name + ' inaugura data center em ' + api.label(b.city) + '.');
      return id;
    },
    /** Ampliação de um site que não é a sede (até o nível da empresa). */
    expandCost(state, id) {
      const t = api.tier(state, id);
      const nx = LV()[t];
      return nx ? Math.round((nx.cost * 0.8 * api.rentFactor(state, api.cityOf(state, id))) / 5000) * 5000 : 0;
    },
    expandBlock(state, id) {
      id = id || api.active(state);
      if (id === 'hq') return 'A sede cresce com o nível da empresa (Empresa).';
      const t = api.tier(state, id);
      const nx = LV()[t];
      if (!nx) return 'O site já está no porte máximo.';
      if (nx.id > (state.level || 1)) return 'O site cresce até o nível da empresa (nível ' + state.level + ').';
      const cost = api.expandCost(state, id);
      if (state.money < cost) return 'Saldo insuficiente para a obra (' + U().fmtMoney(cost) + ').';
      return null;
    },
    expand(state, id) {
      id = id || api.active(state);
      const why = api.expandBlock(state, id);
      if (why) return fail(why);
      const cost = api.expandCost(state, id);
      const m = api.meta(state, id);
      const nx = LV()[m.tier];
      DCT.sim.economy.expense(state, 'Obras e expansão', cost, { capex: true });
      m.tier = nx.id;
      api.withSite(state, id, () => {
        DCT.sim.halls.resizeBase(state, nx.room.w, nx.room.h);
        state.room.baseSupplyKW = Math.max(state.room.baseSupplyKW, nx.supplyKW);
        DCT.log(state, 'success', 'Site ampliado para ' + nx.name + ': sala ' + nx.room.w + '×' + nx.room.h + ' e ' + U().fmtNum(nx.supplyKW) + ' kW de entrada.');
      });
      return ok(api.name(state, id) + ' agora é um ' + nx.short + '.');
    },

    /** A cada hora: a obra termina no prazo. */
    tick(state) {
      const b = api.building(state);
      if (b && state.time.hour >= b.endsAt) api.open(state);
    },
  };
  return api;
})();
