/**
 * Orquestração da simulação: novo jogo e o tick de 1 hora.
 * Não depende do DOM — pode ser executado em testes automatizados (Node).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.newGame = function () {
  const state = DCT.state.create();
  DCT.sim.dcim.initState(state);
  state.offers.push(DCT.sim.customers.generateOffer(state, 'small_biz'));
  state.offers.push(DCT.sim.customers.generateOffer(state, 'small_biz'));
  DCT.log(state, 'info', 'Bem-vindo ao Data Center Tycoon! Você tem ' + DCT.util.fmtMoney(state.money) + ' e uma sala vazia. Siga os objetivos no Dashboard.');
  return state;
};

/** A hora de um site (o site já está no topo do estado). */
function siteHour(state, h, day, month) {
  const cfg = DCT.config;
  const S = DCT.sim;
  for (const d of state.devices) {
    if (S.power.deviceRunning(state, d)) { d.ageHours++; if (d.bootAt == null) d.bootAt = h; }
    else d.bootAt = null; // desligado: o uptime recomeça quando voltar
  }
  for (const f of state.floor) f.ageHours++;

  S.weather.hourly(state, day); // tempo do dia na cidade do site
  S.incidents.tick(state, S.snapshot(state));
  S.staff.tick(state);
  S.crew.hourly(state, day, month);
  S.power.tick(state);
  S.cooling.tick(state);

  let snap = S.snapshot(state);
  if (S.virt.tick(state, snap)) snap = S.snapshot(state);
  S.economy.hourly(state, snap);
  S.customers.hourly(state, snap);
  S.peaks.siteHourly(state, snap);
  S.bgp.hourly(state, snap);
  S.security.hourly(state, snap);

  // Amostras horárias para gráficos
  state.samples.hourly.push({ h, temp: state.thermal.roomTemp, itKW: snap.itKW, totalKW: snap.totalKW });
  if (state.samples.hourly.length > cfg.SAMPLE_MAX_HOURS) state.samples.hourly.shift();

  if (day) {
    S.customers.dailyBilling(state);
    S.economy.dailyCosts(state);
    S.capacity.daily(state, snap);
  }
  if (month) S.customers.monthlyReview(state);
  S.halls.hourly(state, day, month);
  return snap;
}

/**
 * Avança a simulação em 1 hora de jogo.
 * Cada site roda a sua hora (incidentes -> equipe -> energia -> térmica -> custos/uptime ->
 * faturamento e SLA); depois, na sede, o que é da empresa (eventos, concorrentes, ofertas,
 * mercado, insolvência e fechamento do mês).
 * @returns o snapshot atualizado do site ativo
 */
DCT.sim.tick = function (state) {
  if (state.gameOver) return DCT.sim.snapshot(state);
  const cfg = DCT.config;
  const S = DCT.sim;

  state.time.hour += 1;
  const h = state.time.hour;
  const day = h % cfg.HOURS_PER_DAY === 0;
  const month = h % (cfg.HOURS_PER_DAY * cfg.DAYS_PER_MONTH) === 0;

  S.research.tick(state);
  S.sites.tick(state);
  let hqSnap = null;
  for (const id of S.sites.ids(state)) {
    const snap = S.sites.withSite(state, id, () => siteHour(state, h, day, month));
    if (id === 'hq') hqSnap = snap;
  }

  // Visitas de clientes: no site que você está operando (é onde o cliente vai conhecer a sala)
  { const here = S.sites.active(state), hasRacks = S.infra.racks(state).length > 0;
    S.sites.withSite(state, hasRacks ? here : 'hq', () => S.visits.hourly(state)); }

  S.sites.withSite(state, 'hq', () => {
    S.dci.hourly(state);
    S.events.hourly(state, hqSnap);
    S.peaks.hourly(state);
    S.achievements.hourly(state);
    if (day) {
      S.economy.solvency(state);
      S.rivals.daily(state);
      S.customers.dailyOffers(state);
      S.events.daily(state);
      S.market.daily(state);
      const sample = { d: h / cfg.HOURS_PER_DAY, money: Math.round(state.money), mrr: S.customers.mrr(state) };
      for (const id of S.sites.ids(state)) {
        const smp = S.sites.bundle(state, id).samples;
        smp.daily.push(Object.assign({}, sample));
        if (smp.daily.length > cfg.SAMPLE_MAX_DAYS) smp.daily.shift();
      }
    }
    if (month) {
      S.rivals.monthly(state);
      S.endgame.monthly(state);
      S.economy.closeMonth(state, h / (cfg.HOURS_PER_DAY * cfg.DAYS_PER_MONTH) - 1);
    }
    S.objectives.check(state, S.snapshot(state));
  });
  return S.snapshot(state);
};
