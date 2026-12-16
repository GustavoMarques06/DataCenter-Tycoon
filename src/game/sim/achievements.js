/**
 * Conquistas e linha do tempo da empresa (state.achievements).
 *
 * Conquistas são marcos sem prêmio em dinheiro (os objetivos já pagam bônus):
 * servem de histórico e de meta. A linha do tempo guarda os grandes momentos:
 * obras, inaugurações, conquistas, incêndios, picos de demanda e visitas.
 */
DCT.sim.achievements = (function () {
  const U = DCT.util;
  const S = () => DCT.sim.sites;
  const YEAR_H = () => 12 * DCT.config.DAYS_PER_MONTH * DCT.config.HOURS_PER_DAY;
  const allContracts = (state) => S().sum(state, (b) => b.contracts.length);
  const hqHalls = (state) => { const b = S().bundle(state, 'hq'); return (b.room && b.room.halls) || []; };

  const LIST = [
    { id: 'first_client', name: 'Primeiro cliente', desc: 'Assine o primeiro contrato.', icon: 'handshake', check: (s) => allContracts(s) >= 1 },
    { id: 'ten_clients', name: 'Carteira cheia', desc: 'Tenha 10 contratos ativos ao mesmo tempo.', icon: 'users', check: (s) => allContracts(s) >= 10 },
    { id: 'mrr_100k', name: 'Seis dígitos', desc: 'Chegue a R$ 100 mil de receita mensal.', icon: 'coins', check: (s) => DCT.sim.customers.mrr(s) >= 100000 },
    { id: 'mrr_1m', name: 'Milhão por mês', desc: 'Chegue a R$ 1 milhão de receita mensal.', icon: 'gem', check: (s) => DCT.sim.customers.mrr(s) >= 1000000 },
    { id: 'lvl2', name: 'Prédio próprio', desc: 'Expanda para Enterprise Data Center.', icon: 'building', check: (s) => s.level >= 2 },
    { id: 'lvl3', name: 'Perímetro de segurança', desc: 'Expanda para Colocation Facility.', icon: 'shield', check: (s) => s.level >= 3 },
    { id: 'lvl4', name: 'Hyperscaler', desc: 'Expanda para Hyperscale Data Center.', icon: 'rocket', check: (s) => s.level >= 4 },
    { id: 'hall', name: 'Mais um hall', desc: 'Construa um hall extra no prédio.', icon: 'layout', check: (s) => hqHalls(s).length >= 1 },
    { id: 'hall_ia', name: 'Fábrica de IA', desc: 'Construa um hall de IA de alta densidade.', icon: 'cpu', check: (s) => hqHalls(s).some((h) => h.kind === 'ia') },
    { id: 'lease', name: 'Colocation de verdade', desc: 'Alugue um hall inteiro para um cliente.', icon: 'key', check: (s, A) => (A.counters.lease || 0) >= 1 },
    { id: 'two_sites', name: 'Redundância geográfica', desc: 'Opere dois data centers em cidades diferentes.', icon: 'globe', check: (s) => S().list(s).length >= 2 },
    { id: 'enchanted', name: 'Cliente encantado', desc: 'Um cliente sai encantado de uma visita guiada.', icon: 'star', check: (s, A) => (A.counters.enchanted || 0) >= 1 },
    { id: 'peak_clean', name: 'Aguentou o tranco', desc: 'Passe liso por um pico de demanda do calendário.', icon: 'trending', check: (s, A) => (A.counters.peakClean || 0) >= 1 },
    { id: 'storms', name: 'Para-raios', desc: 'Atravesse 5 quedas de energia causadas por raios.', icon: 'zap', check: (s, A) => (A.counters.lightning || 0) >= 5 },
    { id: 'year_up', name: 'Um ano no ar', desc: 'Passe um ano inteiro sem a TI da sede ficar sem energia.', icon: 'shieldcheck', check: (s, A) => s.devices.length > 0 && s.time.hour - (A.lastBlackout != null ? A.lastBlackout : 0) >= YEAR_H() },
    { id: 'rep90', name: 'Referência no mercado', desc: 'Chegue a 90 de reputação.', icon: 'award', check: (s) => s.reputation >= 90 },
    { id: 'inc100', name: 'Calejado', desc: 'Resolva 100 incidentes.', icon: 'wrench', check: (s) => (s.stats.incidentsResolved || 0) >= 100 },
  ];

  const api = {
    LIST,
    ensure(state) {
      if (!state.achievements) state.achievements = { done: {}, counters: {}, timeline: [], lastBlackout: null, seenFires: [] };
      return state.achievements;
    },
    count(state, key, n = 1) { const A = api.ensure(state); A.counters[key] = (A.counters[key] || 0) + n; },
    /** Registra um momento na linha do tempo da empresa. */
    note(state, kind, text) {
      const A = api.ensure(state);
      A.timeline.unshift({ at: state.time.hour, kind, text });
      if (A.timeline.length > 80) A.timeline.length = 80;
    },
    unlocked(state) { return Object.keys(api.ensure(state).done).length; },
    /** Confere as conquistas (toda hora é barato: só regras simples). */
    check(state) {
      const A = api.ensure(state);
      for (const a of LIST) {
        if (A.done[a.id] != null) continue;
        let ok = false;
        try { ok = a.check(state, A); } catch (e) { ok = false; }
        if (!ok) continue;
        A.done[a.id] = state.time.hour;
        DCT.log(state, 'success', 'Conquista desbloqueada: ' + a.name + ' — ' + a.desc.replace(/\.$/, '') + '.');
        api.note(state, 'achievement', 'Conquista: ' + a.name);
      }
    },
    /** Hora da empresa (na sede): energia da TI, incêndios e conquistas. */
    hourly(state) {
      const A = api.ensure(state);
      if (state.devices.length && !state.power.itPowered) A.lastBlackout = state.time.hour;
      for (const inc of state.incidents) {
        if (inc.kind !== 'fire' || A.seenFires.includes(inc.id)) continue;
        A.seenFires.push(inc.id); if (A.seenFires.length > 30) A.seenFires.shift();
        api.note(state, 'fire', 'Incêndio na sala de servidores' + (inc.status === 'resolved' ? '' : ': FM-200 acionado'));
      }
      api.check(state);
    },
  };
  return api;
})();
