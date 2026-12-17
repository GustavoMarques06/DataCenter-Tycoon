/**
 * Identidade da empresa do jogador (state.company): nome, logo, cor,
 * fundador, slogan e cidade-sede. Usada na barra do topo, no Mercado, nas
 * notícias do setor e na lista de saves.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.company = (function () {
  const D = () => DCT.data.company;
  const U = DCT.util;
  const ok = (msg) => ({ ok: true, msg });
  const fail = (msg) => ({ ok: false, msg });
  const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

  const api = {
    initial() {
      return { name: 'Minha Data Center', founder: '', slogan: '', city: 'sao_paulo', logo: 'server', color: D().colors[0], founded: 0, renamed: 0 };
    },
    ensure(state) {
      if (!state.company) state.company = api.initial();
      return state.company;
    },
    name(state) { return (state && state.company && state.company.name) || 'Sua empresa'; },
    color(state) { return (state && state.company && state.company.color) || DCT.data.playerColor; },
    /** Estilo da sala do site atual (cada site tem o seu; a sede herda o da empresa). */
    roomStyleOf(state) { return (state.room && state.room.style) || (state.company && state.company.roomStyle) || 'classic'; },
    /** Visual da sala de servidores (só aparência). */
    ROOM_STYLES: { classic: 'Padrão', hospital: 'Branco hospitalar', led: 'Escuro com LED', industrial: 'Industrial' },
    setRoomStyle(state, id) {
      if (!api.ROOM_STYLES[id]) return { ok: false, msg: 'Estilo inválido.' };
      if (!state.company) return { ok: false, msg: 'Funde a empresa primeiro.' };
      if (state.room) state.room.style = id;
      if (!DCT.sim.sites || DCT.sim.sites.isHq(state)) state.company.roomStyle = id;
      DCT.log(state, 'info', 'Novo visual da sala de servidores' + (DCT.sim.sites && !DCT.sim.sites.isHq(state) ? ' em ' + DCT.sim.sites.name(state) : '') + ': ' + api.ROOM_STYLES[id] + '.');
      return { ok: true, msg: 'Visual da sala: ' + api.ROOM_STYLES[id] + '.' };
    },
    city(state) { return D().cities[api.ensure(state).city] || D().cities.sao_paulo; },
    cityLabel(state) { const c = api.city(state); return c.name + ' (' + c.uf + ')'; },

    /** Sugestão aleatória de identidade (tela de boas-vindas e botão de sortear). */
    suggest() {
      const d = D();
      return {
        name: U.pick(d.namePrefix) + ' ' + U.pick(d.nameSuffix),
        founder: U.pick(d.founders),
        slogan: U.pick(d.slogans),
        logo: U.pick(d.logos),
        color: U.pick(d.colors),
      };
    },

    /** Valida os campos; devolve a mensagem do primeiro erro ou null. */
    invalid(fields) {
      const d = D();
      if ('name' in fields) {
        const n = clean(fields.name);
        if (n.length < d.NAME_MIN) return 'O nome precisa ter ao menos ' + d.NAME_MIN + ' letras.';
        if (n.length > d.NAME_MAX) return 'O nome pode ter no máximo ' + d.NAME_MAX + ' caracteres.';
        if (Object.values(DCT.data.rivals).some((r) => r.name.toLowerCase() === n.toLowerCase())) return 'Esse nome já é de um concorrente.';
      }
      if ('founder' in fields && clean(fields.founder).length > d.FOUNDER_MAX) return 'O nome do fundador é longo demais.';
      if ('slogan' in fields && clean(fields.slogan).length > d.SLOGAN_MAX) return 'O slogan pode ter no máximo ' + d.SLOGAN_MAX + ' caracteres.';
      if ('logo' in fields && !d.logos.includes(fields.logo)) return 'Símbolo inválido.';
      if ('color' in fields && !d.colors.includes(fields.color)) return 'Cor inválida.';
      if ('city' in fields && !d.cities[fields.city]) return 'Cidade inválida.';
      return null;
    },

    /**
     * Atualiza a identidade. A cidade-sede só muda antes do primeiro rack
     * (depois a sala já está construída lá).
     */
    update(state, fields) {
      const C = api.ensure(state);
      const f = {};
      for (const k of ['name', 'founder', 'slogan', 'logo', 'color', 'city']) if (fields[k] !== undefined) f[k] = typeof fields[k] === 'string' && k !== 'logo' && k !== 'color' && k !== 'city' ? clean(fields[k]) : fields[k];
      const bad = api.invalid(f);
      if (bad) return fail(bad);
      if (f.city && f.city !== C.city && !api.canMoveHQ(state)) return fail('A sede já está montada em ' + api.cityLabel(state) + '. Para operar em outra cidade, construa um novo site (Mapa de sites).');
      const oldName = C.name;
      if (f.city && state.expansion && state.expansion.planned === f.city) state.expansion.planned = null;
      Object.assign(C, f);
      if (f.name && f.name !== oldName) {
        C.renamed = state.time.hour;
        if (state.time.hour > 0) {
          DCT.log(state, 'info', 'A empresa agora se chama ' + C.name + ' (antes ' + oldName + ').');
          if (DCT.sim.rivals && state.rivals) DCT.sim.rivals.news(state, 'player', 'rebrand', oldName + ' muda de nome e passa a se chamar ' + C.name + (C.slogan ? ': "' + C.slogan + '"' : '') + '.');
        }
      }
      return ok('Perfil da empresa atualizado.');
    },
    /** Fundação (tela de boas-vindas de um jogo novo): grava a identidade e registra no log. */
    found(state, fields) {
      const r = api.update(state, fields);
      if (!r.ok) return r;
      const C = state.company;
      C.founded = state.time.hour;
      DCT.log(state, 'success', C.name + ' foi fundada em ' + api.cityLabel(state) + (C.founder ? ' por ' + C.founder : '') + '.' + (C.slogan ? ' "' + C.slogan + '"' : ''));
      return ok('Bem-vindo, ' + (C.founder ? C.founder.split(' ')[0] : C.name) + '!');
    },
    /** Dá para mudar a sede enquanto a sala está vazia. */
    /** A sede só muda de cidade enquanto a sala está vazia e não há outro site nem obra. */
    canMoveHQ(state) {
      const S = DCT.sim.sites;
      if (S.list(state).length > 1 || S.building(state)) return false;
      const hq = S.bundle(state, 'hq');
      return !(hq && hq.floor.length);
    },
  };
  return api;
})();
