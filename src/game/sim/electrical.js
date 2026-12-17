/**
 * Engenharia elétrica e térmica do site: cadeia de alimentação, redundância e "e se falhar?".
 *
 * Só lê o estado. Usada pelo diagrama unifilar (DCIM › Elétrica).
 *
 * Redundância (convenção do mercado / Uptime Institute):
 *  - N:      exatamente o necessário para a carga (qualquer falha derruba ou sobrecarrega)
 *  - N+1:    sobra uma unidade: perder qualquer uma ainda cobre a carga
 *  - N+2:    sobram duas
 *  - 2N:     o dobro do necessário (dois sistemas completos)
 *  - Abaixo de N: não cobre nem a carga atual
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.electrical = (function () {
  const U = DCT.util;
  const EQ = DCT.data.equipment;
  const I = () => DCT.sim.infra;
  const P = () => DCT.sim.power;

  /** Classifica um conjunto de unidades (capacidades) contra a carga. */
  function redundancy(caps, load) {
    const k = caps.length, total = U.sum(caps);
    if (!k) return { level: load > 0 ? 'none' : 'idle', label: load > 0 ? 'Ausente' : '—', n: 0, k, total, load, spare: 0 };
    if (load <= 0) return { level: 'idle', label: 'Sem carga', n: 0, k, total, load, spare: k };
    if (total < load) return { level: 'short', label: 'Abaixo de N', n: k + 1, k, total, load, spare: -1 };
    const desc = caps.slice().sort((a, b) => b - a);
    let n = 0, acc = 0;
    while (acc < load && n < desc.length) acc += desc[n++];
    // quantas unidades (as maiores) dá para perder e ainda cobrir a carga
    let spare = 0, rest = total;
    for (const c of desc) { if (rest - c >= load) { rest -= c; spare++; } else break; }
    let level, label;
    if (total >= 2 * load && spare >= n) { level = '2n'; label = '2N'; }
    else if (spare >= 2) { level = 'n2'; label = 'N+2'; }
    else if (spare === 1) { level = 'n1'; label = 'N+1'; }
    else { level = 'n'; label = 'N'; }
    return { level, label, n, k, total, load, spare };
  }

  const api = {
    redundancy,

    /** Cadeia completa do site para o diagrama. */
    chain(state, snap) {
      const pw = state.power;
      const it = P().itDemandKW(state), cool = P().coolingDemandKW(state);
      const critical = it + cool + it * P().loss(state);
      const gens = I().floorOf(state, 'generator');
      const ups = I().floorOf(state, 'ups');
      const panels = I().floorOf(state, 'panel');
      const coolers = I().floorOf(state, 'cooling').filter((c) => !EQ[c.model].liquid);
      const cdus = I().floorOf(state, 'cooling').filter((c) => EQ[c.model].liquid);
      const okCap = (list, key) => list.filter((x) => x.status === 'ok').map((x) => EQ[x.model][key]);
      const racks = I().racks(state);
      const D = DCT.sim.dcim;
      // racks e equipamentos sem caminho duplo (A+B)
      let devsAB = 0, devsSingle = 0;
      for (const d of state.devices) {
        const f = D.feedsOf(d);
        if (!f.length) continue;
        if (new Set(f).size > 1) devsAB++; else devsSingle++;
      }
      const tripped = U.sum(racks, (r) => D.trippedFeeds(state, r.id).length);
      const supply = I().supplyKW(state);
      const city = DCT.data.cities[DCT.sim.sites.cityOf(state)] || {};
      return {
        utility: { up: pw.utilityUp !== false, kw: supply, grid: city.grid || 3, mode: pw.mode },
        transformer: { kva: Math.round(supply / 0.8 / 75) * 75 || 75, load: snap ? snap.totalKW : critical },
        panels: panels.map((p) => ({ id: p.id, name: p.name, kw: EQ[p.model].supplyKW })),
        gens: gens.map((g) => ({ id: g.id, name: g.name, kw: EQ[g.model].capacityKW, ok: g.status === 'ok', model: EQ[g.model].name })),
        ups: ups.map((u) => ({ id: u.id, name: u.name, kw: EQ[u.model].capacityKW, ok: u.status === 'ok', charge: u.charge || 0, kwh: EQ[u.model].batteryKWh, model: EQ[u.model].name })),
        coolers: coolers.map((c) => ({ id: c.id, name: c.name, kw: EQ[c.model].coolingKW, ok: c.status === 'ok', model: EQ[c.model].name })),
        cdus: cdus.map((c) => ({ id: c.id, name: c.name, kw: EQ[c.model].liquidKW, ok: c.status === 'ok' })),
        racks: racks.map((r) => ({ id: r.id, name: r.name, kw: snap ? snap.rackKW[r.id] || 0 : 0, tripped: D.trippedFeeds(state, r.id) })),
        load: { it, cool, critical },
        red: {
          gen: redundancy(okCap(gens, 'capacityKW'), critical),
          ups: redundancy(okCap(ups, 'capacityKW'), it),
          cool: redundancy(okCap(coolers, 'coolingKW'), snap ? Math.max(0, snap.heatKW - (snap.thermalCtx && snap.thermalCtx.liquid ? snap.thermalCtx.liquid.capturedKW || 0 : 0)) : it),
        },
        feeds: { ab: devsAB, single: devsSingle, tripped },
        autonomyMin: snap && isFinite(snap.upsAutonomyHours) ? Math.round(snap.upsAutonomyHours * 60) : null,
      };
    },

    /**
     * "E se falhar?": o que acontece se o componente cair agora.
     * kind: 'utility' | 'gen' | 'ups' | 'cool' | 'feedA' | 'feedB'
     */
    whatIf(state, snap, kind, id) {
      const C = api.chain(state, snap);
      const out = { title: '', lines: [], tone: 'green' };
      const bad = (t) => { out.lines.push(t); out.tone = 'red'; };
      const warn = (t) => { out.lines.push(t); if (out.tone !== 'red') out.tone = 'amber'; };
      const good = (t) => out.lines.push(t);
      const genOk = C.gens.filter((g) => g.ok), upsOk = C.ups.filter((u) => u.ok);
      if (kind === 'utility') {
        out.title = 'Queda da concessionária';
        if (!upsOk.length) bad('Sem UPS: toda a TI apaga na hora, até o gerador partir (~10 s) — e volta com boot de vários minutos.');
        else if (U.sum(upsOk, (u) => u.kw) < C.load.it) bad('A UPS não aguenta a carga de TI (' + U.fmtNum(C.load.it, 1) + ' kW): desliga por sobrecarga.');
        else good('UPS segura a TI' + (C.autonomyMin != null ? ' por ~' + C.autonomyMin + ' min' : '') + ' enquanto o gerador parte.');
        const gk = U.sum(genOk, (g) => g.kw);
        if (!genOk.length) bad('Sem gerador: quando a bateria acabar, o site apaga.');
        else if (gk < C.load.critical) warn('Geradores (' + U.fmtNum(gk) + ' kW) menores que a carga crítica (' + U.fmtNum(C.load.critical, 1) + ' kW): parte da refrigeração ou da TI fica sem energia.');
        else good('Geradores assumem ' + U.fmtNum(C.load.critical, 1) + ' de ' + U.fmtNum(gk) + ' kW e o ar-condicionado volta.');
      } else if (kind === 'gen') {
        const g = C.gens.find((x) => x.id === id) || genOk[0];
        out.title = 'Falha do gerador ' + (g ? g.name : '');
        const rest = U.sum(genOk.filter((x) => x !== g), (x) => x.kw);
        if (rest >= C.load.critical) good('Os outros geradores (' + U.fmtNum(rest) + ' kW) ainda cobrem a carga crítica. Redundância funcionando.');
        else if (rest > 0) warn('Sobram ' + U.fmtNum(rest) + ' kW para ' + U.fmtNum(C.load.critical, 1) + ' kW de carga: numa queda da rede, algo fica sem energia.');
        else bad('Sem outro gerador: numa queda da concessionária o site depende só da bateria da UPS.');
        good('Com a rede normal, nada acontece agora: o gerador só trabalha na falta de energia.');
      } else if (kind === 'ups') {
        const u = C.ups.find((x) => x.id === id) || upsOk[0];
        out.title = 'Falha da UPS ' + (u ? u.name : '');
        const rest = U.sum(upsOk.filter((x) => x !== u), (x) => x.kw);
        if (rest >= C.load.it) good('As outras UPS (' + U.fmtNum(rest) + ' kW) seguram a TI (' + U.fmtNum(C.load.it, 1) + ' kW).');
        else if (rest > 0) bad('Sobram ' + U.fmtNum(rest) + ' kW de UPS para ' + U.fmtNum(C.load.it, 1) + ' kW de TI: entra em sobrecarga e transfere para bypass — sem proteção.');
        else warn('Sem outra UPS: a TI segue na rede (bypass), mas qualquer piscada vira queda.');
      } else if (kind === 'cool') {
        const c = C.coolers.find((x) => x.id === id) || C.coolers.find((x) => x.ok);
        out.title = 'Falha do ar ' + (c ? c.name : '');
        const okC = C.coolers.filter((x) => x.ok && x !== c);
        const cap = U.sum(okC, (x) => x.kw), heat = C.red.cool.load;
        const t = DCT.sim.cooling.equilibrium(heat, cap * DCT.sim.mods.mult(state, 'coolingCap'));
        if (cap >= heat) good('O restante (' + U.fmtNum(cap) + ' kW) dá conta do calor (' + U.fmtNum(heat, 1) + ' kW). A sala ficaria em ~' + U.fmtNum(t, 1) + ' °C.');
        else if (t < DCT.config.SHUTDOWN_C) warn('A sala esquentaria para ~' + U.fmtNum(t, 1) + ' °C: servidores reduzem a frequência (throttling).');
        else bad('A sala passaria de ' + DCT.config.SHUTDOWN_C + ' °C: servidores desligam por superaquecimento.');
      } else if (kind === 'feedA' || kind === 'feedB') {
        const f = kind === 'feedA' ? 'A' : 'B';
        out.title = 'Queda do ramal ' + f + ' (todas as PDUs ' + f + ')';
        const D = DCT.sim.dcim;
        let lost = 0, names = [];
        for (const d of state.devices) {
          const fs = D.feedsOf(d);
          if (!fs.length) continue;
          if (fs.every((x) => x === f)) { lost++; if (names.length < 4) names.push(d.name); }
        }
        if (!lost) good('Todos os equipamentos têm fonte no outro ramal: nada cai. É isso que o A+B garante.');
        else bad(lost + ' equipamento(s) só ligados no ramal ' + f + ' cairiam: ' + names.join(', ') + (lost > names.length ? '…' : '') + '.');
      }
      return out;
    },

    /** Tier estimado pela topologia (referência: Uptime Institute I a IV). */
    tier(state, snap) {
      const C = api.chain(state, snap);
      const r = C.red;
      const has = (x) => x.level === 'n1' || x.level === 'n2' || x.level === '2n' || (x.level === 'idle' && x.k > 0);
      const ab = C.feeds.single === 0 && C.feeds.ab > 0;
      const isp2 = !!(state.isp.redundant && state.isp.redundantTerm);
      const why = [];
      let t = 1;
      if (C.gens.length && C.ups.length) {
        t = 1;
        if (has(r.gen) && has(r.ups) && has(r.cool)) t = 2; else why.push('Tier II pede N+1 em geradores, UPS e refrigeração');
        if (t === 2) { if (ab && isp2) t = 3; else why.push('Tier III pede alimentação A+B em todos os equipamentos e dois circuitos de internet'); }
        if (t === 3) { if (r.gen.level === '2n' && r.ups.level === '2n') t = 4; else why.push('Tier IV pede 2N em geradores e UPS (tolerante a falhas)'); }
      } else why.push('Tier I pede ao menos UPS e gerador');
      return { tier: C.gens.length && C.ups.length ? t : 0, why };
    },
  };
  return api;
})();
