/**
 * Planejamento de capacidade: uma amostra por dia de cada recurso do site
 * (energia, refrigeração, UPS, espaço em rack, banda e IPv4) e a previsão de
 * quando cada um acaba, por regressão linear das últimas semanas.
 *
 *  state.samples.cap (por site) [{ d, u: { power, cool, ups, space, bw, ips }, c: {...} }]
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.capacity = (function () {
  const U = DCT.util;
  const KEEP = 120, WINDOW = 30;

  const DIMS = [
    { id: 'power', label: 'Energia contratada', unit: 'kW', fix: 'Instale um quadro de distribuição (Loja › Energia) ou suba o porte do prédio.', guide: 'unifilar' },
    { id: 'cool', label: 'Refrigeração', unit: 'kW', fix: 'Mais ar de precisão (CRAC/InRow) ou refrigeração líquida nos racks densos.', guide: 'crac' },
    { id: 'ups', label: 'UPS (nobreak)', unit: 'kW', fix: 'Mais módulos de UPS: acima de 100% a bateria não segura a carga de TI.', guide: 'ups' },
    { id: 'space', label: 'Espaço em rack', unit: 'U', fix: 'Compre racks (a sala tem piso livre?) ou expanda o hall.', guide: 'corredor' },
    { id: 'bw', label: 'Banda de internet', unit: 'Mbps', fix: 'Plano maior, link redundante com BGP ativo-ativo ou porta no PTT para tirar tráfego do trânsito.', guide: 'p95' },
    { id: 'ips', label: 'IPv4 público', unit: 'IPs', fix: 'Compre blocos no IPAM; com ASN próprio você anuncia o seu /22.', guide: 'ipam' },
  ];

  const api = {
    DIMS,
    /** Uso e capacidade agora. */
    now(state, snap) {
      const I = DCT.sim.infra, N = DCT.sim.dcim;
      const racks = I.racks(state);
      const pubT = N.publicTotal(state), pubF = N.publicFree(state);
      return {
        power: { u: snap.nominalKW, c: snap.supplyKW },
        cool: { u: snap.heatKW, c: snap.coolingCapKW },
        ups: { u: snap.itKW, c: snap.upsCapacityKW },
        space: { u: U.sum(racks, (r) => I.rackUsedUnits(state, r)), c: U.sum(racks, (r) => DCT.data.equipment[r.model].units) },
        bw: { u: snap.demandMbps, c: snap.net.linkMbps },
        ips: { u: pubT - pubF, c: pubT },
      };
    },
    series(state) {
      if (!state.samples.cap) state.samples.cap = [];
      return state.samples.cap;
    },
    /** Uma vez por dia, em cada site. */
    daily(state, snap) {
      const cur = api.now(state, snap), s = api.series(state);
      const u = {}, c = {};
      for (const d of DIMS) { u[d.id] = Math.round(cur[d.id].u * 10) / 10; c[d.id] = Math.round(cur[d.id].c * 10) / 10; }
      s.push({ d: Math.floor(state.time.hour / DCT.config.HOURS_PER_DAY), u, c });
      if (s.length > KEEP) s.shift();
    },
    /** Inclinação (por dia) da reta pelos pontos. */
    slope(pts) {
      const n = pts.length;
      if (n < 3) return null;
      const mx = U.sum(pts, (p) => p[0]) / n, my = U.sum(pts, (p) => p[1]) / n;
      let num = 0, den = 0;
      for (const [x, y] of pts) { num += (x - mx) * (y - my); den += (x - mx) ** 2; }
      return den ? num / den : 0;
    },
    /** Previsão por recurso: { id, label, used, cap, pct, perDay, days, date, tone, fix }. */
    forecast(state, snap) {
      const cur = api.now(state, snap), s = api.series(state).slice(-WINDOW);
      const today = state.time.hour / DCT.config.HOURS_PER_DAY;
      return DIMS.map((d) => {
        const used = cur[d.id].u, cap = cur[d.id].c;
        const pts = s.map((x) => [x.d, x.u[d.id]]).concat([[today, used]]);
        const perDay = api.slope(pts);
        const pct = cap > 0 ? used / cap : used > 0 ? Infinity : 0;
        let days = null;
        if (cap > 0 && used >= cap) days = 0;
        else if (cap > 0 && perDay > 1e-6) days = (cap - used) / perDay;
        const tone = !cap && !used ? 'idle' : pct >= 1 || days === 0 ? 'red' : pct >= 0.85 || (days != null && days < 30) ? 'amber' : 'green';
        return Object.assign({}, d, { used, cap, pct, perDay, days, date: days != null && days > 0 ? Math.round(state.time.hour + days * DCT.config.HOURS_PER_DAY) : null, tone, history: s.map((x) => x.u[d.id]).concat([used]), capHistory: s.map((x) => x.c[d.id]).concat([cap]), samples: s.length });
      });
    },
  };
  return api;
})();
