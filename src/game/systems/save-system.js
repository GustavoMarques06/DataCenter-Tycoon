/**
 * Salvamento e carregamento no LocalStorage.
 * O estado é JSON puro; ao carregar, campos ausentes (saves antigos) são
 * completados com os valores padrão de um estado novo.
 *
 * Slots: 'auto' (chave SAVE_KEY, gravado todo dia de jogo e ao fechar a aba)
 * e os manuais 1..SAVE_SLOTS. Um save também pode ser exportado para um
 * arquivo .json e importado de volta (parse valida e converte).
 */
globalThis.DCT = globalThis.DCT || {};

DCT.save = (function () {
  const KEY = () => DCT.config.SAVE_KEY;
  const SLOTS = 3;
  const slotKey = (id) => (id === 'auto' ? KEY() : KEY() + '.slot' + id);

  /** Mescla recursivamente valores padrão em objetos ausentes. */
  function fillDefaults(target, defaults) {
    for (const k of Object.keys(defaults)) {
      if (!(k in target)) target[k] = defaults[k];
      else if (defaults[k] && typeof defaults[k] === 'object' && !Array.isArray(defaults[k]) && target[k] && typeof target[k] === 'object') {
        fillDefaults(target[k], defaults[k]);
      }
    }
    return target;
  }

  function readRaw(id) {
    const raw = localStorage.getItem(slotKey(id));
    if (raw || id !== 'auto') return raw;
    for (const k of DCT.config.LEGACY_SAVE_KEYS || []) {
      const old = localStorage.getItem(k);
      if (old) return old;
    }
    return null;
  }

  /** Resumo exibido na lista de saves (sem converter o estado). */
  function metaOf(data) {
    // Contratos de todos os sites (o ativo no topo, os outros em siteData).
    const all = (data.contracts || []).concat(...Object.values(data.siteData || {}).map((b) => b.contracts || []));
    const mrr = all.reduce((s, c) => s + (c.monthly || 0), 0);
    const lv = DCT.data.levels && DCT.data.levels[(data.level || 1) - 1];
    return {
      hour: data.time ? data.time.hour : 0,
      level: data.level || 1,
      levelName: lv ? lv.short || lv.name : '',
      money: data.money || 0,
      mrr,
      contracts: all.length,
      sites: (data.sites || []).length || 1,
      racks: (data.floor || []).filter((f) => DCT.data.equipment[f.model] && DCT.data.equipment[f.model].category === 'rack').length,
      savedAt: data.savedAt || null,
      gameOver: !!data.gameOver,
      company: data.company ? { name: data.company.name, logo: data.company.logo, color: data.company.color } : null,
    };
  }

  const api = {
    SLOTS,
    fillDefaults,

    /** Valida e converte o texto de um save; não mexe no LocalStorage. */
    parse(raw) {
      let data;
      try { data = JSON.parse(raw); } catch (e) { return { ok: false, msg: 'Arquivo de save inválido (não é JSON).' }; }
      if (!data || typeof data !== 'object' || !data.time) return { ok: false, msg: 'Arquivo de save inválido.' };
      if (data.version > DCT.config.SAVE_VERSION) return { ok: false, msg: 'Save de uma versão mais nova do jogo.' };
      if (data.version < 2) return { ok: false, msg: 'Save de uma versão anterior incompatível.' };
      try {
        const legacy = data.version < 3;
        const state = fillDefaults(data, DCT.state.create());
        if (legacy) DCT.sim.dcim.migrateV2(state);
        state.version = DCT.config.SAVE_VERSION;
        return { ok: true, msg: 'Jogo carregado.', state };
      } catch (e) {
        return { ok: false, msg: 'Falha ao carregar: ' + e.message };
      }
    },

    hasSave() {
      try { return !!readRaw('auto'); } catch (e) { return false; }
    },

    save(state, id = 'auto') {
      try {
        state.savedAt = Date.now();
        localStorage.setItem(slotKey(id), JSON.stringify(state));
        return { ok: true, msg: id === 'auto' ? 'Jogo salvo.' : 'Jogo salvo no slot ' + id + '.' };
      } catch (e) {
        return { ok: false, msg: 'Não foi possível salvar: ' + e.message };
      }
    },

    load(id = 'auto') {
      try {
        const raw = readRaw(id);
        if (!raw) return { ok: false, msg: id === 'auto' ? 'Nenhum jogo salvo encontrado.' : 'O slot ' + id + ' está vazio.' };
        const r = api.parse(raw);
        if (r.ok && id !== 'auto') r.msg = 'Slot ' + id + ' carregado.';
        return r;
      } catch (e) {
        return { ok: false, msg: 'Falha ao carregar: ' + e.message };
      }
    },

    remove(id) {
      if (id === 'auto') return { ok: false, msg: 'O save automático não pode ser apagado.' };
      try { localStorage.removeItem(slotKey(id)); } catch (e) { /* ignora */ }
      return { ok: true, msg: 'Slot ' + id + ' apagado.' };
    },

    /** Lista: [{ id, label, empty, meta }] com o automático primeiro. */
    slots() {
      const ids = ['auto'].concat(Array.from({ length: SLOTS }, (_, i) => String(i + 1)));
      return ids.map((id) => {
        let meta = null, broken = false;
        try {
          const raw = readRaw(id);
          if (raw) meta = metaOf(JSON.parse(raw));
        } catch (e) { broken = true; }
        return { id, label: id === 'auto' ? 'Automático' : 'Slot ' + id, empty: !meta, broken, meta };
      });
    },

    /** Texto JSON para baixar como arquivo. */
    exportText(state) {
      state.savedAt = state.savedAt || Date.now();
      return JSON.stringify(state);
    },
    /** Nome do arquivo exportado: data-center-tycoon_nv4_2027-01-08.json */
    fileName(state) {
      const d = DCT.util.dateParts(state.time.hour);
      const z = (n) => String(n).padStart(2, '0');
      return 'data-center-tycoon_nv' + (state.level || 1) + '_' + d.year + '-' + z(d.month) + '-' + z(d.day) + '.json';
    },
    metaOf,

    clear() {
      try { localStorage.removeItem(KEY()); } catch (e) { /* ignora */ }
    },
  };
  return api;
})();
