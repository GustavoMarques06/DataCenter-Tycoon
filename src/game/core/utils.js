/**
 * Utilitários gerais: formatação, aleatoriedade e calendário.
 */
globalThis.DCT = globalThis.DCT || {};

DCT.util = (function () {
  const cfg = DCT.config;

  const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

  const util = {
    /** Fonte de aleatoriedade; pode ser substituída em testes. */
    random: Math.random,

    rand(min, max) { return min + util.random() * (max - min); },
    randInt(min, max) { return Math.floor(util.rand(min, max + 1)); },
    chance(p) { return util.random() < p; },
    pick(arr) { return arr[Math.floor(util.random() * arr.length)]; },
    pickWeighted(items, weightFn) {
      const total = items.reduce((s, it) => s + weightFn(it), 0);
      let r = util.random() * total;
      for (const it of items) {
        r -= weightFn(it);
        if (r <= 0) return it;
      }
      return items[items.length - 1];
    },

    clamp(v, min, max) { return Math.max(min, Math.min(max, v)); },
    round(v, step) { return Math.round(v / step) * step; },
    sum(arr, fn) { return arr.reduce((s, x) => s + (fn ? fn(x) : x), 0); },

    fmtMoney(v) { return moneyFmt.format(Math.round(v)); },
    fmtNum(v, d = 0) {
      return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
    },
    fmtPct(v, d = 2) { return util.fmtNum(v, d) + '%'; },
    fmtStorage(gb) { return gb >= 1000 ? util.fmtNum(gb / 1000, gb % 1000 ? 1 : 0) + ' TB' : util.fmtNum(gb) + ' GB'; },
    fmtRam(gb) { return gb >= 1024 ? util.fmtNum(gb / 1024, gb % 1024 ? 1 : 0) + ' TB' : util.fmtNum(gb) + ' GB'; },

    /** Escapa texto para inserção segura em HTML. */
    esc(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    /** Converte horas absolutas de jogo em data (meses de 30 dias). */
    dateParts(hour) {
      const hpd = cfg.HOURS_PER_DAY, dpm = cfg.DAYS_PER_MONTH;
      const totalDays = Math.floor(hour / hpd);
      const monthIndex = Math.floor(totalDays / dpm);
      return {
        hh: hour % hpd,
        day: (totalDays % dpm) + 1,
        month: (monthIndex % 12) + 1,
        year: cfg.START_YEAR + Math.floor(monthIndex / 12),
        monthIndex,
        totalDays,
      };
    },
    fmtDate(hour, withHour = true) {
      const p = util.dateParts(hour);
      const d = String(p.day).padStart(2, '0') + '/' + String(p.month).padStart(2, '0') + '/' + p.year;
      return withHour ? d + ' ' + String(p.hh).padStart(2, '0') + ':00' : d;
    },
    monthLabel(monthIndex) {
      const names = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      return names[monthIndex % 12] + '/' + (cfg.START_YEAR + Math.floor(monthIndex / 12));
    },
    fmtDuration(hours) {
      hours = Math.max(0, Math.round(hours));
      const d = Math.floor(hours / 24), h = hours % 24;
      if (d && h) return d + 'd ' + h + 'h';
      if (d) return d + 'd';
      return h + 'h';
    },
  };
  return util;
})();
