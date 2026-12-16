/**
 * Clima, estações e feriados (state.weather).
 *
 * O tempo do dia é sorteado à meia-noite conforme o mês (calendário do
 * hemisfério sul: verão chuvoso e quente, inverno seco e frio) e pesa na
 * operação:
 *   calor       refrigeração rende menos e gasta mais; a sala esquenta um pouco
 *   frio        refrigeração gasta menos (ar externo ajuda)
 *   tempestade  raios na rede: chance por hora de queda da concessionária
 * Também informa a estação e o feriado do dia para a parte visual.
 */
DCT.sim.weather = (function () {
  const U = DCT.util;

  const KINDS = {
    sol: { label: 'Ensolarado', icon: '☀' },
    nublado: { label: 'Nublado', icon: '☁' },
    chuva: { label: 'Chuva', icon: '🌧' },
    tempestade: { label: 'Tempestade', icon: '⛈' },
    calor: { label: 'Onda de calor', icon: '🔥' },
    frio: { label: 'Frio', icon: '❄' },
  };
  // pesos por mês (1 = janeiro): [sol, nublado, chuva, tempestade, calor, frio]
  const W = {
    1: [3, 2, 3, 2, 2, 0], 2: [3, 2, 3, 2, 2, 0], 3: [3, 3, 3, 1, 1, 0], 4: [4, 3, 2, 0.5, 0.5, 0.5],
    5: [4, 3, 1, 0, 0, 2], 6: [4, 3, 1, 0, 0, 3], 7: [5, 2, 0.5, 0, 0, 3], 8: [5, 2, 0.5, 0, 0.5, 2],
    9: [4, 3, 1.5, 0.5, 1, 0.5], 10: [3, 3, 2.5, 1, 1, 0], 11: [3, 2, 3, 1.5, 1.5, 0], 12: [3, 2, 3, 2, 2, 0],
  };
  // Sorteio próprio (por dia), sem consumir o gerador aleatório da simulação
  const rnd = (k) => { const x = Math.sin(k * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
  const STORM_P = 0.035; // por hora de tempestade (à tarde/noite o dobro)

  const EFFECTS = {
    calor: { mult: { coolingCap: 0.93, coolingPower: 1.1 }, add: { tempOffset: 0.8 } },
    frio: { mult: { coolingCap: 1.03, coolingPower: 0.9 }, add: {} },
  };

  const SEASONS = { 12: 'verao', 1: 'verao', 2: 'verao', 3: 'outono', 4: 'outono', 5: 'outono', 6: 'inverno', 7: 'inverno', 8: 'inverno', 9: 'primavera', 10: 'primavera', 11: 'primavera' };
  const SEASON_LABEL = { verao: 'Verão', outono: 'Outono', inverno: 'Inverno', primavera: 'Primavera' };

  const api = {
    KINDS, SEASON_LABEL,
    ensure(state) {
      if (!state.weather) { state.weather = { kind: 'sol', tempC: 24, day: -1, seed: Math.floor(Math.random() * 997) }; api.roll(state); }
      return state.weather;
    },
    /** Cidade do site ativo (clima, hemisfério e feriados). */
    city(state) {
      const S = DCT.sim.sites, id = S && S.cityOf ? S.cityOf(state) : null;
      return (id && DCT.data.cities[id]) || { tempC: 21, lat: -23, country: 'BR', name: '' };
    },
    /** Mês "climático": no hemisfério norte as estações são invertidas. */
    climateMonth(state, month) { return api.city(state).lat > 0 ? ((month + 5) % 12) + 1 : month; },
    /** Tempo de um dia qualquer (determinístico): usado para hoje e para a previsão. */
    forDay(state, totalDays) {
      const c = api.city(state), w = state.weather || {};
      const month = (Math.floor(totalDays / DCT.config.DAYS_PER_MONTH) % 12) + 1, m = api.climateMonth(state, month);
      const weights = W[m].slice();
      const tropical = Math.abs(c.lat) < 12;
      if (c.tempC >= 25) { weights[4] *= 1.6; weights[5] = 0; }
      else if (c.tempC <= 12) { weights[4] *= 0.2; weights[5] = weights[5] * 2.5 + 1; }
      else if (c.tempC <= 18) { weights[4] *= 0.4; weights[5] = weights[5] * 1.8 + 0.5; }
      if (tropical) weights[5] = 0;
      const names = Object.keys(KINDS);
      const seed = totalDays * 7.13 + (w.seed || 0);
      let r = rnd(seed) * weights.reduce((a, b) => a + b, 0), kind = names[0];
      for (let i = 0; i < names.length; i++) { r -= weights[i]; if (r <= 0 && weights[i] > 0) { kind = names[i]; break; } }
      const amp = Math.max(1, Math.min(10, Math.abs(c.lat) * 0.22));
      const base = c.tempC + amp * Math.cos((2 * Math.PI * (m - 1)) / 12);
      const dT = { calor: 7, frio: -6, chuva: -3, tempestade: -2, nublado: -1, sol: 1 }[kind];
      return { kind, tempC: Math.round(base + dT + (rnd(seed + 0.5) * 4 - 2)) };
    },
    /** Sorteia o tempo do dia atual (force: tipo fixo, para testes). */
    roll(state, force) {
      const w = state.weather || (state.weather = { kind: 'sol', tempC: 24, day: -1 });
      const p = U.dateParts(state.time.hour);
      const d = api.forDay(state, p.totalDays);
      if (force && force !== d.kind) {
        const m = U.dateParts(state.time.hour).month, c = api.city(state);
        const amp = Math.max(1, Math.min(10, Math.abs(c.lat) * 0.22));
        const base = c.tempC + amp * Math.cos((2 * Math.PI * (api.climateMonth(state, m) - 1)) / 12);
        d.kind = force; d.tempC = Math.round(base + { calor: 7, frio: -6, chuva: -3, tempestade: -2, nublado: -1, sol: 1 }[force]);
      }
      w.kind = d.kind; w.day = p.totalDays; w.tempC = d.tempC;
      return w;
    },
    /** Previsão dos próximos n dias: [{ inDays, kind, tempC }]. */
    forecast(state, n = 3) {
      api.ensure(state);
      const today = U.dateParts(state.time.hour).totalDays;
      const out = [];
      for (let k = 1; k <= n; k++) out.push({ inDays: k, ...api.forDay(state, today + k) });
      return out;
    },
    current(state) { return api.ensure(state); },
    label(state) { const w = api.ensure(state); return KINDS[w.kind].label; },
    rainy(state) { const k = api.ensure(state).kind; return k === 'chuva' || k === 'tempestade'; },
    mult(state, key) {
      if (DCT.config.WEATHER_EFFECTS === false) return 1;
      const w = state.weather, e = w && EFFECTS[w.kind];
      return e && e.mult[key] != null ? e.mult[key] : 1;
    },
    add(state, key) {
      if (DCT.config.WEATHER_EFFECTS === false) return 0;
      const w = state.weather, e = w && EFFECTS[w.kind];
      return e && e.add[key] != null ? e.add[key] : 0;
    },
    /** Tempo do dia em palavras, para o painel. */
    effectText(state) {
      const k = api.ensure(state).kind;
      if (k === 'calor') return 'Refrigeração rende 7% menos e gasta 10% mais';
      if (k === 'frio') return 'Refrigeração gasta 10% menos';
      if (k === 'tempestade') return 'Raios podem derrubar a energia da rua';
      return 'Sem efeito na operação';
    },

    /* ---------- Calendário ---------- */
    season(state) { return SEASONS[api.climateMonth(state, U.dateParts(state.time.hour).month)]; },
    /** Feriado/decoração do dia (ou null): { id, label }. */
    holiday(state) {
      const p = U.dateParts(state.time.hour), br = api.city(state).country === 'BR';
      if (p.month === 12 && p.day >= 30) return { id: 'reveillon', label: 'Réveillon' };
      if (p.month === 1 && p.day === 1) return { id: 'reveillon', label: 'Ano-novo' };
      if (p.month === 12 && p.day >= 10) return { id: 'natal', label: 'Natal' };
      if (!br) return null;
      if (p.month === 2 && p.day >= 12 && p.day <= 16) return { id: 'carnaval', label: 'Carnaval' };
      if (p.month === 6 || (p.month === 7 && p.day <= 10)) return { id: 'junina', label: 'Festa Junina' };
      if (p.month === 9 && p.day >= 5 && p.day <= 7) return { id: 'independencia', label: 'Independência' };
      return null;
    },
    /** Feriado de folga (rua vazia, escritório fechado): Natal, Ano-novo, Carnaval, 7 de setembro. */
    dayOff(state) {
      const p = U.dateParts(state.time.hour), br = api.city(state).country === 'BR';
      return (p.month === 12 && p.day === 25) || (p.month === 1 && p.day === 1) || (br && p.month === 2 && p.day >= 14 && p.day <= 15) || (br && p.month === 9 && p.day === 7);
    },
    /** Movimento da rua (0 a 1,4) pela hora, dia da semana e feriado. */
    traffic(state) {
      const hr = ((state.time.hour % 24) + 24) % 24;
      let f = hr < 5 ? 0.15 : hr < 7 ? 0.5 : hr < 10 ? 1.4 : hr < 16 ? 0.9 : hr < 20 ? 1.4 : hr < 23 ? 0.6 : 0.3;
      if (api.dayOff(state)) f *= 0.35;
      else if (api.holiday(state) && api.holiday(state).id === 'carnaval') f *= 0.6;
      return f;
    },

    /** Meia-noite: novo tempo. Toda hora: tempestade pode derrubar a rede. */
    hourly(state, isDay) {
      api.ensure(state);
      const p = U.dateParts(state.time.hour);
      const where = DCT.sim.sites && DCT.sim.sites.many && DCT.sim.sites.many(state) ? ' em ' + api.city(state).name : '';
      if (isDay || state.weather.day !== p.totalDays) {
        const before = state.weather.kind;
        api.roll(state);
        const k = state.weather.kind;
        if (k !== before && (k === 'calor' || k === 'tempestade' || k === 'frio')) {
          DCT.log(state, k === 'tempestade' ? 'warn' : 'info', 'Tempo' + where + ': ' + KINDS[k].label.toLowerCase() + ' hoje (' + state.weather.tempC + ' °C). ' + api.effectText(state) + '.');
        }
      }
      // Ao meio-dia, a previsão de amanhã: dá tempo de se preparar
      if (p.hh === 12) {
        const f = api.forecast(state, 1)[0];
        if ((f.kind === 'tempestade' || f.kind === 'calor') && f.kind !== state.weather.kind) {
          DCT.log(state, 'warn', 'Previsão para amanhã' + where + ': ' + KINDS[f.kind].label.toLowerCase() + ' (' + f.tempC + ' °C). ' + (f.kind === 'tempestade' ? 'Confira geradores, diesel e nobreaks.' : 'A refrigeração vai render menos: confira a folga de capacidade.'));
        }
      }
      if (state.weather.kind === 'tempestade' && state.power.utilityUp && state.time.hour >= DCT.config.INCIDENT_GRACE_HOURS && DCT.config.WEATHER_EFFECTS !== false) {
        const hr = p.hh;
        const pr = STORM_P * (hr >= 14 && hr < 22 ? 2 : 1) * DCT.sim.mods.mult(state, 'outageChance');
        if (U.chance(pr)) {
          const inc = DCT.sim.incidents.utilityOutage(state, U.randInt(1, 4));
          if (inc) {
            inc.cause = 'raio'; DCT.log(state, 'error', 'Um raio atingiu a rede da concessionária' + where + ': a energia da rua caiu.');
            if (DCT.sim.achievements) DCT.sim.achievements.count(state, 'lightning');
          }
        }
      }
    },
  };
  return api;
})();
