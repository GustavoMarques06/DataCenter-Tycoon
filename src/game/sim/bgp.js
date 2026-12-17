/**
 * Borda da internet: ASN próprio, BGP multihomed, PTT (IX) e latência.
 *
 * Estado:
 *  state.bgp            (empresa)  { asn, prefix4, prefix6, since }
 *  state.isp.ix         (por site) { port, name, since } — participação no IX da cidade
 *  state.isp.traffic    (por site) Mbps de cada hora (últimos 30 dias) → percentil 95
 *
 * Efeitos:
 *  - Sem ASN o link redundante fica em espera (failover por rota estática).
 *    Com ASN e dois circuitos, o BGP anuncia o seu prefixo pelas duas operadoras:
 *    os dois links trabalham juntos (ativo-ativo) e a queda de um é só perda de capacidade.
 *  - No IX, o tráfego para provedores, CDNs e nuvens presentes sai direto, sem pagar trânsito:
 *    alivia o link, baixa a latência e segue no ar mesmo se a operadora cair.
 *  - Latência baixa ajuda a fechar com quem é sensível a ela (lojas, bancos, inferência).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.bgp = (function () {
  const U = DCT.util;
  const D = () => DCT.data.peering;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const HOURS_KEEP = 24 * 30;

  const api = {
    asn(state) { return state.bgp && state.bgp.asn ? state.bgp : null; },
    ix(state) { return state.isp && state.isp.ix ? state.isp.ix : null; },
    cityIx(state) { return D().ix[DCT.sim.sites.cityOf(state)] || null; },
    multihomed(state) { return !!api.asn(state) && !!state.isp.redundant && state.isp.plan !== 'none'; },

    /* ---------- ASN ---------- */
    asnBlock(state) {
      if (api.asn(state)) return 'A empresa já tem o AS' + state.bgp.asn + '.';
      if ((state.level || 1) < 2) return 'Exige uma instalação de nível 2.';
      if (state.money < D().asn.setup) return 'Saldo insuficiente (' + U.fmtMoney(D().asn.setup) + ').';
      return null;
    },
    registerAsn(state) {
      const b = api.asnBlock(state);
      if (b) return fail(b);
      DCT.sim.economy.expense(state, 'Internet', D().asn.setup);
      const n = D().asn.first + (hashName(DCT.sim.company.name(state)) % 900);
      const oct = 100 + (n % 90);
      state.bgp = { asn: n, prefix4: '45.' + oct + '.' + (n % 250) + '.0/22', prefix6: '2804:' + (n % 0xffff).toString(16) + '::/32', since: state.time.hour };
      DCT.log(state, 'success', 'AS' + n + ' registrado no NIC.br, com os blocos ' + state.bgp.prefix4 + ' e ' + state.bgp.prefix6 + '. Agora dá para falar BGP com as operadoras e entrar no PTT.');
      DCT.sim.achievements && DCT.sim.achievements.note && DCT.sim.achievements.note(state, 'net', 'Registrou o AS' + n);
      return ok('AS' + n + ' registrado.');
    },

    /* ---------- IX / PTT ---------- */
    ixBlock(state, port) {
      const cx = api.cityIx(state), P = D().ports[port];
      if (!cx) return 'Não há ponto de troca de tráfego nesta cidade.';
      if (!api.asn(state)) return 'Para entrar no ' + cx.name + ' é preciso ter ASN próprio (BGP).';
      if (state.isp.plan === 'none') return 'Contrate um link de trânsito primeiro.';
      if (!DCT.sim.infra.devicesOf(state, 'router').length) return 'Precisa de um roteador de borda para a sessão BGP com o route server.';
      if (!P) return 'Porta inválida.';
      if (P.minLevel && (state.level || 1) < P.minLevel) return 'Porta de ' + P.label + ' exige nível ' + P.minLevel + '.';
      const cur = api.ix(state);
      if (cur && cur.port === port) return 'Você já está no ' + cx.name + ' com porta de ' + P.label + '.';
      if (state.money < P.setup) return 'Saldo insuficiente (' + U.fmtMoney(P.setup) + ').';
      return null;
    },
    joinIx(state, port = 1000) {
      const b = api.ixBlock(state, port);
      if (b) return fail(b);
      const cx = api.cityIx(state), P = D().ports[port];
      const had = api.ix(state);
      DCT.sim.economy.expense(state, 'Internet', P.setup);
      state.isp.ix = { port, name: cx.name, since: had ? had.since : state.time.hour };
      DCT.log(state, 'success', DCT.sim.sites.logTag(state) + (had ? 'Porta no ' + cx.name + ' trocada para ' + P.label + '.' : 'Conectado ao ' + cx.name + ' (porta de ' + P.label + '): sessões BGP com os route servers e ' + cx.members + ' redes ao alcance sem pagar trânsito.'));
      if (!had) DCT.sim.achievements && DCT.sim.achievements.note && DCT.sim.achievements.note(state, 'net', 'Entrou no ' + cx.name);
      return ok(had ? 'Porta trocada.' : 'Conectado ao ' + cx.name + '.');
    },
    leaveIx(state) {
      const cur = api.ix(state);
      if (!cur) return fail('Você não está em um IX.');
      state.isp.ix = null;
      DCT.log(state, 'info', DCT.sim.sites.logTag(state) + 'Saiu do ' + cur.name + '. Todo o tráfego volta a passar pelo trânsito.');
      return ok('Saiu do ' + cur.name + '.');
    },

    /** Custo mensal da borda neste site (o ASN é cobrado só na sede). */
    monthlyCost(state) {
      const ix = api.ix(state);
      return (ix ? D().ports[ix.port].monthly : 0) + (api.asn(state) && DCT.sim.sites.isHq(state) ? D().asn.monthly : 0);
    },

    /* ---------- Tráfego ---------- */
    /** Quanto da demanda pode sair pelo IX (Mbps), limitado pela porta. */
    offload(state, demandByContract) {
      const ix = api.ix(state);
      if (!ix) return 0;
      const sh = D().share;
      let mbps = 0;
      for (const [type, m] of demandByContract) mbps += m * (sh[type] || 0.3);
      return Math.min(mbps, ix.port);
    },
    shareOf(type) { return D().share[type] || 0.3; },

    /** Percentil 95 do tráfego da borda (o padrão de cobrança de trânsito no mercado). */
    p95(state) {
      const T = (state.isp && state.isp.traffic) || [];
      if (!T.length) return 0;
      const s = T.map((x) => x.t).sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
    },

    /* ---------- Latência ---------- */
    /** RTT até os usuários no Brasil (ms): distância em fibra + saltos de trânsito. */
    latency(state, ixShare) {
      const C = DCT.data.cities[DCT.sim.sites.cityOf(state)] || DCT.data.cities.sao_paulo;
      const sp = DCT.data.cities.sao_paulo;
      const km = geo(C.lat, C.lon, sp.lat, sp.lon);
      const fiber = km * 1.45 / 100; // ~1 ms de ida e volta a cada 100 km de fibra, rota 45% maior que a reta
      const viaTransit = 4 + fiber + 7; // dois ou três saltos pela operadora até o provedor do usuário
      const viaIx = 3 + fiber + 1.5;
      const s = Math.max(0, Math.min(1, ixShare || 0));
      return { ms: Math.round((viaTransit * (1 - s) + viaIx * s) * 10) / 10, transit: Math.round(viaTransit), ix: Math.round(viaIx) };
    },
    /** Multiplicador na chance de fechar: só para quem liga para latência. */
    winMult(state, type) {
      if (!D().latencySensitive.includes(type)) return 1;
      const ix = api.ix(state);
      const L = api.latency(state, ix ? 0.5 : 0).ms;
      return (L < 15 ? 1.06 : L < 40 ? 1.02 : 1) * (ix ? 1.04 : 1) * (api.multihomed(state) ? 1.02 : 1);
    },

    /* ---------- Hora do site ---------- */
    hourly(state, snap) {
      const e = snap.edge;
      if (!e) return;
      const T = state.isp.traffic || (state.isp.traffic = []);
      T.push({ h: state.time.hour, t: Math.round(e.transitMbps), x: Math.round(e.ixMbps) });
      if (T.length > HOURS_KEEP) T.splice(0, T.length - HOURS_KEEP);
      // aviso: trânsito fora mas o IX segurando parte dos clientes
      if (!snap.net.internetUp && e.ixUp && !state.isp.ixWarned) {
        state.isp.ixWarned = true;
        DCT.log(state, 'warn', DCT.sim.sites.logTag(state) + 'Trânsito fora do ar, mas o ' + api.ix(state).name + ' segue entregando o tráfego para as redes do PTT: parte dos clientes continua no ar.');
      }
      if (snap.net.internetUp) state.isp.ixWarned = false;
    },
  };

  function hashName(t) { let h = 7; for (const ch of String(t)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
  function geo(la1, lo1, la2, lo2) {
    const r = (d) => (d * Math.PI) / 180;
    const a = Math.sin(r(la2 - la1) / 2) ** 2 + Math.cos(r(la1)) * Math.cos(r(la2)) * Math.sin(r(lo2 - lo1) / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(a));
  }
  return api;
})();
