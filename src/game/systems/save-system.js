/**
 * Salvamento e carregamento no LocalStorage.
 * O estado é JSON puro; ao carregar, campos ausentes (saves antigos) são
 * completados com os valores padrão de um estado novo.
 */
globalThis.DCT = globalThis.DCT || {};

DCT.save = (function () {
  const KEY = () => DCT.config.SAVE_KEY;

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

  function readRaw() {
    const raw = localStorage.getItem(KEY());
    if (raw) return raw;
    for (const k of DCT.config.LEGACY_SAVE_KEYS || []) {
      const old = localStorage.getItem(k);
      if (old) return old;
    }
    return null;
  }

  return {
    hasSave() {
      try { return !!readRaw(); } catch (e) { return false; }
    },

    save(state) {
      try {
        localStorage.setItem(KEY(), JSON.stringify(state));
        return { ok: true, msg: 'Jogo salvo.' };
      } catch (e) {
        return { ok: false, msg: 'Não foi possível salvar: ' + e.message };
      }
    },

    load() {
      try {
        const raw = readRaw();
        if (!raw) return { ok: false, msg: 'Nenhum jogo salvo encontrado.' };
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object' || !data.time) return { ok: false, msg: 'Arquivo de save inválido.' };
        if (data.version > DCT.config.SAVE_VERSION) return { ok: false, msg: 'Save de uma versão mais nova do jogo.' };
        if (data.version < 2) return { ok: false, msg: 'Save de uma versão anterior incompatível.' };
        const legacy = data.version < 3;
        const state = fillDefaults(data, DCT.state.create());
        if (legacy) DCT.sim.dcim.migrateV2(state);
        state.version = DCT.config.SAVE_VERSION;
        return { ok: true, msg: 'Jogo carregado.', state };
      } catch (e) {
        return { ok: false, msg: 'Falha ao carregar: ' + e.message };
      }
    },

    clear() {
      try { localStorage.removeItem(KEY()); } catch (e) { /* ignora */ }
    },
  };
})();
