/**
 * Sites: geografia das cidades (distância, latência, free cooling) e o
 * planejamento do próximo data center (state.expansion). A obra e a operação
 * de um segundo site usam estes dados.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.sites = (function () {
  const C = () => DCT.data.cities;
  const ok = (msg) => ({ ok: true, msg });
  const fail = (msg) => ({ ok: false, msg });
  const R_EARTH = 6371;
  /** Nível em que o segundo data center libera. */
  const UNLOCK_LEVEL = 3;
  const rad = (d) => (d * Math.PI) / 180;

  /** Regiões do mundo, na ordem em que a lista aparece. */
  const REGIONS = { br: 'Brasil', am: 'Américas', eu: 'Europa', as: 'Ásia e Oceania', af: 'África e Oriente Médio' };

  const api = {
    UNLOCK_LEVEL,
    REGIONS,
    region(id) { const c = C()[id]; return !c ? null : c.country === 'BR' ? 'br' : c.region || 'am'; },
    city(id) { return C()[id] || null; },
    label(id) { const c = C()[id]; return c ? c.name + (c.country === 'BR' ? ' (' + c.uf + ')' : ', ' + c.uf) : '—'; },
    hq(state) { return DCT.sim.company.ensure(state).city; },
    ensure(state) {
      if (!state.expansion) state.expansion = { planned: null };
      return state.expansion;
    },
    planned(state) { return api.ensure(state).planned; },
    unlocked(state) { return (state.level || 1) >= UNLOCK_LEVEL; },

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

    /** Marca a cidade do próximo site (de graça; a obra começa a partir do nível 3). */
    plan(state, id) {
      const c = C()[id];
      if (!c) return fail('Cidade inválida.');
      if (id === api.hq(state)) return fail(c.name + ' já é a sua sede: escolha outra cidade para ter redundância geográfica.');
      const E = api.ensure(state);
      if (E.planned === id) return fail(c.name + ' já é a cidade escolhida.');
      E.planned = id;
      DCT.log(state, 'info', 'Próximo data center planejado em ' + api.label(id) + ': ' + Math.round(api.distanceKm(api.hq(state), id)).toLocaleString('pt-BR') + ' km da sede, ~' + api.latencyMs(api.hq(state), id) + ' ms de latência.');
      return ok('Próximo site marcado em ' + c.name + '.');
    },
    unplan(state) {
      const E = api.ensure(state);
      if (!E.planned) return fail('Nenhuma cidade escolhida.');
      E.planned = null;
      return ok('Escolha desfeita.');
    },
  };
  return api;
})();
