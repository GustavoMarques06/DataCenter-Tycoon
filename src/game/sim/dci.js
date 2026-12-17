/**
 * DCI (Data Center Interconnect): ondas DWDM entre a sede e as filiais.
 *
 *  state.dci (empresa) { links: [{ id, a: 'hq', b: siteId, kind, paths, cut: [h, h], since }], stats: { cuts } }
 *
 * Efeito no jogo: backhaul. Se a internet de um site cai (ou ele nem tem link
 * próprio), o tráfego sai pela outra ponta do DCI, limitado à banda da onda.
 * Cortes de fibra acontecem por quilômetro de rota; com duas rotas
 * fisicamente diferentes, um corte não derruba a interligação.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.dci = (function () {
  const U = DCT.util;
  const D = () => DCT.data.dci;
  const S = () => DCT.sim.sites;
  const ok = (msg) => ({ ok: true, msg });
  const fail = (msg) => ({ ok: false, msg });

  const api = {
    ensure(state) {
      if (!state.dci) state.dci = { links: [], stats: { cuts: 0 } };
      return state.dci;
    },
    links(state) { return api.ensure(state).links; },
    linkOf(state, siteId) { return api.links(state).find((l) => l.b === siteId) || null; },
    /** Ligações que tocam o site. */
    linksAt(state, id) { return api.links(state).filter((l) => l.a === id || l.b === id); },
    other(l, id) { return l.a === id ? l.b : l.a; },
    /** Submarino se cruza oceano: Brasil × outro continente (ou Américas a mais de 4.000 km). */
    sea(state, siteId) {
      const a = S().cityOf(state, 'hq'), b = S().cityOf(state, siteId);
      const ra = S().region(a), rb = S().region(b);
      if (ra === rb) return false;
      if ((ra === 'br' && rb === 'am') || (ra === 'am' && rb === 'br')) return S().distanceKm(a, b) > 4000;
      return true;
    },
    km(state, siteId) { return Math.round(S().distanceKm(S().cityOf(state, 'hq'), S().cityOf(state, siteId)) * D().routeFactor); },
    routeNames(state, siteId) {
      if (!api.sea(state, siteId)) return D().routes.land;
      const r = S().region(S().cityOf(state, siteId));
      return D().routes[r === 'br' ? 'land' : r] || D().routes.am;
    },
    quote(state, siteId, kind, paths) {
      const K = D().kinds[kind];
      const km = api.km(state, siteId), sea = api.sea(state, siteId);
      const perKm = K.perKm * (sea ? 0.6 : 1); // capacidade submarina é mais barata por km
      const one = K.monthlyBase + perKm * km;
      const two = paths > 1 ? (K.monthlyBase + perKm * km * D().secondPath.km) * D().secondPath.price : 0;
      return { setup: K.setup * paths, monthly: Math.round(one + two), km, sea, latencyMs: S().latencyMs(S().cityOf(state, 'hq'), S().cityOf(state, siteId)) };
    },
    /** Rotas de pé (não cortadas). */
    pathsUp(state, l) { const h = state.time.hour; let n = 0; for (let i = 0; i < l.paths; i++) if (!(l.cut[i] > h)) n++; return n; },
    up(state, l) { return api.pathsUp(state, l) > 0; },

    buyBlock(state, siteId, kind, paths) {
      const K = D().kinds[kind];
      if (!K) return 'Tipo inválido.';
      if (siteId === 'hq' || !S().list(state).some((s) => s.id === siteId)) return 'Escolha uma filial em operação.';
      if (K.minLevel && (state.level || 1) < K.minLevel) return K.label + ' libera no nível ' + K.minLevel + '.';
      const cur = api.linkOf(state, siteId);
      if (cur && cur.kind === kind && cur.paths === paths) return 'Esta já é a interligação atual.';
      const q = api.quote(state, siteId, kind, paths);
      const setup = cur ? Math.max(0, q.setup - D().kinds[cur.kind].setup * cur.paths) : q.setup;
      if (state.money < setup) return 'Saldo insuficiente: a ativação custa ' + U.fmtMoney(setup) + '.';
      return '';
    },
    buy(state, siteId, kind, paths) {
      const b = api.buyBlock(state, siteId, kind, paths);
      if (b) return fail(b);
      const cur = api.linkOf(state, siteId), q = api.quote(state, siteId, kind, paths), K = D().kinds[kind];
      const setup = cur ? Math.max(0, q.setup - D().kinds[cur.kind].setup * cur.paths) : q.setup;
      if (setup) DCT.sim.economy.expense(state, 'Internet', setup);
      const names = api.routeNames(state, siteId);
      if (cur) Object.assign(cur, { kind, paths, cut: [cur.cut[0] || 0, paths > 1 ? cur.cut[1] || 0 : 0] });
      else api.links(state).push({ id: 'dci-' + siteId, a: 'hq', b: siteId, kind, paths, cut: [0, 0], since: state.time.hour });
      DCT.log(state, 'success', 'DCI ' + K.label + ' sede ↔ ' + S().name(state, siteId) + ' ativo (' + U.fmtNum(q.km) + ' km, ~' + q.latencyMs + ' ms, ' + U.fmtMoney(q.monthly) + '/mês)' + (paths > 1 ? ' por duas rotas: ' + names.join(' e ') : ' por ' + names[0]) + '.');
      if (DCT.sim.achievements) DCT.sim.achievements.note(state, 'net', 'DCI até ' + S().name(state, siteId));
      return ok('Interligação ativada.');
    },
    cancel(state, siteId) {
      const D0 = api.ensure(state);
      const l = api.linkOf(state, siteId);
      if (!l) return fail('Não há interligação com este site.');
      D0.links = D0.links.filter((x) => x !== l);
      DCT.log(state, 'info', 'DCI com ' + S().name(state, siteId) + ' cancelado.');
      return ok('Interligação cancelada.');
    },
    monthlyCost(state) {
      if (!S().isHq(state)) return 0;
      return U.sum(api.links(state), (l) => api.quote(state, l.b, l.kind, l.paths).monthly);
    },

    /** Banda livre na internet de outro site (lê o pacote salvo do site, sem recalcular). */
    remoteInternet(state, id) {
      const b = S().bundle(state, id);
      if (!b || !b.isp || b.isp.plan === 'none' || !b.isp.term) return 0;
      if (!b.isp.up && !(b.isp.redundant && b.isp.redundantTerm && b.isp.up2 !== false)) return 0;
      if (b.security && b.security.suspended) return 0;
      const mbps = (DCT.data.ispPlans[b.isp.plan] || {}).mbps || 0;
      return Math.max(0, mbps - U.sum(b.contracts || [], (c) => (c.req && c.req.mbps) || 0)); // só a banda que sobra lá
    },
    /** Saída pela outra ponta do DCI quando a internet local falta: { via, mbps, kind } ou null. */
    backhaul(state) {
      const here = S().active(state);
      let best = null;
      for (const l of api.linksAt(state, here)) {
        if (!api.up(state, l)) continue;
        const o = api.other(l, here), m = Math.min(D().kinds[l.kind].mbps, api.remoteInternet(state, o));
        if (m > 0 && (!best || m > best.mbps)) best = { via: o, mbps: m, kind: l.kind };
      }
      return best;
    },

    /** Uma vez por hora (empresa): cortes e reparos de fibra. */
    hourly(state) {
      const h = state.time.hour, Dd = api.ensure(state);
      if (state.tutorial && state.tutorial.active) return;
      for (const l of Dd.links) {
        const sea = api.sea(state, l.b), names = api.routeNames(state, l.b), km = api.km(state, l.b);
        for (let i = 0; i < l.paths; i++) {
          if (l.cut[i] && h >= l.cut[i]) {
            l.cut[i] = 0;
            DCT.log(state, 'success', 'Fibra reparada: ' + names[i] + ' (DCI ' + S().name(state, l.b) + ') voltou.');
            continue;
          }
          if (l.cut[i]) continue;
          const kmi = km * (i ? D().secondPath.km : 1);
          if (U.chance(kmi / D().cutKm[sea ? 'sea' : 'land'] / 720)) {
            const R = D().repairH[sea ? 'sea' : 'land'];
            l.cut[i] = h + U.randInt(R[0], R[1]);
            Dd.stats.cuts++;
            const left = api.pathsUp(state, l);
            const cause = U.pick(D().causes[sea ? 'sea' : 'land']);
            DCT.log(state, left ? 'warn' : 'error', 'Corte de fibra (' + cause + ') na ' + names[i] + ': DCI ' + S().name(state, l.b) + (left ? ' segue pela outra rota.' : ' fora do ar. Reparo em ~' + U.fmtDuration(l.cut[i] - h) + '.'));
          }
        }
      }
    },
  };
  return api;
})();
