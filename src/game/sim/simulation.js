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

/**
 * Avança a simulação em 1 hora de jogo.
 * Ordem: incidentes -> energia -> térmica -> custos/uptime -> ciclos diários e mensais.
 * @returns o snapshot atualizado
 */
DCT.sim.tick = function (state) {
  if (state.gameOver) return DCT.sim.snapshot(state);
  const cfg = DCT.config;
  const S = DCT.sim;

  state.time.hour += 1;
  const h = state.time.hour;

  for (const d of state.devices) {
    if (S.power.deviceRunning(state, d)) { d.ageHours++; if (d.bootAt == null) d.bootAt = h; }
    else d.bootAt = null; // desligado: o uptime recomeça quando voltar
  }
  for (const f of state.floor) f.ageHours++;

  S.incidents.tick(state, S.snapshot(state));
  S.staff.tick(state);
  S.research.tick(state);
  S.power.tick(state);
  S.cooling.tick(state);

  let snap = S.snapshot(state);
  if (S.virt.tick(state, snap)) snap = S.snapshot(state);
  S.economy.hourly(state, snap);
  S.customers.hourly(state, snap);
  S.events.hourly(state, snap);
  S.security.hourly(state, snap);

  // Amostras horárias para gráficos
  state.samples.hourly.push({ h, temp: state.thermal.roomTemp, itKW: snap.itKW, totalKW: snap.totalKW });
  if (state.samples.hourly.length > cfg.SAMPLE_MAX_HOURS) state.samples.hourly.shift();

  if (h % cfg.HOURS_PER_DAY === 0) {
    S.customers.dailyBilling(state);
    S.economy.daily(state);
    S.rivals.daily(state);
    S.customers.dailyOffers(state);
    S.events.daily(state);
    S.market.daily(state);
    state.samples.daily.push({ d: h / cfg.HOURS_PER_DAY, money: Math.round(state.money), mrr: S.customers.mrr(state) });
    if (state.samples.daily.length > cfg.SAMPLE_MAX_DAYS) state.samples.daily.shift();
  }

  const monthHours = cfg.HOURS_PER_DAY * cfg.DAYS_PER_MONTH;
  if (h % monthHours === 0) {
    S.customers.monthlyReview(state);
    S.rivals.monthly(state);
    S.economy.closeMonth(state, h / monthHours - 1);
  }

  const finalSnap = S.snapshot(state);
  S.objectives.check(state, finalSnap);
  return finalSnap;
};
