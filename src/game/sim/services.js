/**
 * Snapshot: consolida todos os valores derivados do estado em um único objeto.
 * A interface e os indicadores leem SOMENTE daqui (e do estado), nunca de
 * números fixos — todo indicador reflete a simulação real.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

/**
 * Cache de leitura: o snapshot só lê o estado, então dentro dele a especificação e o
 * uso de cada servidor (e os equipamentos de cada rack) são calculados uma vez só.
 */
DCT.sim.cache = { on: false, specs: new Map(), usage: new Map() };
DCT.sim.snapshot = function (state) {
  const K = DCT.sim.cache;
  if (K.on) return snapshotOf(state);
  K.on = true; K.specs.clear(); K.usage.clear();
  try { return DCT.sim.infra.withRackIndex(state, () => snapshotOf(state)); } finally { K.on = false; K.specs.clear(); K.usage.clear(); }
};
function snapshotOf(state) {
  const EQ = DCT.data.equipment;
  const U = DCT.util;
  const cfg = DCT.config;
  const infra = DCT.sim.infra;
  const P = DCT.sim.power;
  const C = DCT.sim.cooling;

  // ---------- Energia ----------
  const itKW = P.itLoadKW(state);
  const coolingKW = P.coolingLoadKW(state);
  const lossesKW = itKW * P.loss(state);
  const totalKW = itKW + coolingKW + lossesKW;
  const supplyKW = infra.supplyKW(state);
  const nominalKW = infra.nominalLoadKW(state);
  const pue = itKW > 0 ? totalKW / itKW : null;

  // ---------- Térmica ----------
  const tctx = C.context(state);
  const rackInlet = C.rackInlets(state, tctx);

  // ---------- Rede ----------
  const net = DCT.sim.network.compute(state);

  // ---------- Servidores ----------
  const servers = {};
  let serversOnline = 0;
  for (const s of infra.servers(state)) {
    const m = DCT.sim.hw.specs(s);
    const used = DCT.sim.customers.serverUsage(state, s.id);
    const sn = net.serverNet[s.id] || { connected: false, reason: 'Fora de rack' };
    let reason = '';
    if (s.adminOff) reason = 'Desligado pelo operador (BMC)';
    else if (s.status === 'failed') reason = 'Falha de hardware';
    else if (s.status === 'repairing') reason = 'Em reparo';
    else if (!state.power.itPowered) reason = 'Sem energia';
    else if (s.thermal === 'shutdown') reason = 'Desligado por superaquecimento';
    else if (!DCT.sim.dcim.powerFeedOk(state, s)) reason = 'Sem energia nas fontes (PDU desarmada)';
    else if (s.bootUntil > state.time.hour) reason = s.osInstall ? 'Instalando o sistema operacional' : 'Reiniciando (POST e boot do sistema)';
    else if (!sn.connected) reason = sn.reason;
    const online = !reason;
    if (online) serversOnline++;
    const ceph = DCT.sim.virt.cephOf(state, s.id);
    servers[s.id] = {
      online, reason, used, netFactor: online ? sn.factor : 0, linkMbps: sn.mbps, links: sn.links,
      free: { vcpu: m.vcpu - used.vcpu, ramGB: m.ramGB - used.ramGB, storageGB: ceph ? DCT.sim.virt.poolFree(state, ceph) : m.storageGB - used.storageGB, gpus: (m.gpus || 0) - used.gpus },
      inlet: rackInlet[s.rackId], maint: !!s.maint, cluster: (DCT.sim.virt.clusterOf(state, s.id) || {}).id || null,
    };
  }

  // ---------- Clusters de virtualização ----------
  const clusters = {};
  for (const cl of state.clusters) clusters[cl.id] = DCT.sim.virt.health(state, cl, servers);

  // ---------- Contratos ----------
  const contracts = {};
  let demandMbps = 0;
  for (const c of state.contracts) {
    if (servers[c.serverId] && servers[c.serverId].online) demandMbps += c.req.mbps * DCT.sim.events.traffic(state, c.type);
  }
  // Ataques DDoS não mitigados e roteador em botnet ocupam o mesmo link.
  const hostileMbps = net.internetUp ? DCT.sim.security.hostileMbps(state) : 0;
  // Borda: parte do tráfego sai pelo IX (sem passar no trânsito); o resto disputa o link
  const byType = new Map();
  for (const c of state.contracts) if (servers[c.serverId] && servers[c.serverId].online) byType.set(c.type, (byType.get(c.type) || 0) + c.req.mbps * DCT.sim.events.traffic(state, c.type));
  const ixUp = !!DCT.sim.bgp.ix(state) && net.coreUp;
  const ixMbps = ixUp && net.internetUp ? DCT.sim.bgp.offload(state, byType) : 0;
  const transitMbps = Math.max(0, demandMbps - ixMbps);
  const congestion = net.internetUp && net.linkMbps > 0 ? (transitMbps + hostileMbps) / net.linkMbps : 0;
  const ixShareNow = demandMbps > 0 ? ixMbps / demandMbps : (ixUp ? 0.4 : 0);
  const edge = { ixUp, ixMbps, transitMbps, demandMbps, latency: DCT.sim.bgp.latency(state, ixShareNow), multihomed: DCT.sim.bgp.multihomed(state), activeActive: !!net.activeActive };
  const mined = DCT.sim.security.compromisedHosts(state);
  const bwFactor = congestion > 1 ? 1 / congestion : 1;
  const vmCrashed = new Set(), vmPaused = new Set(), gpuDown = new Set();
  for (const i of state.incidents) {
    if (i.status === 'resolved') continue;
    if (i.kind === 'vm_crash') vmCrashed.add(i.contract);
    if (i.kind === 'disk_full') for (const id of i.paused) vmPaused.add(id);
    if (i.kind === 'gpu_failure') {
      const srv = infra.deviceById(state, i.targetId);
      const cid = srv && DCT.sim.customers.gpuMap(state, srv)[i.gpu];
      if (cid) gpuDown.add(cid);
    }
  }
  const h = state.time.hour;
  const hj = DCT.sim.bgp.hijack(state);
  for (const c of state.contracts) {
    const srv = infra.deviceById(state, c.serverId);
    const si = servers[c.serverId];
    const mig = DCT.sim.virt.migrationOf(state, c.id);
    const pool = DCT.sim.virt.storageCluster(state, c);
    let up = 0, label = 'Fora do ar', level = 'error';
    const ip = state.security && state.security.blackholes.length ? DCT.sim.security.contractIp(state, c) : null;
    if (ip && DCT.sim.security.blackholed(state, ip)) {
      label = 'IP em blackhole (RTBH): tráfego descartado na operadora';
    } else if (mig && mig.mode === 'cold') {
      label = 'Migração a frio (VM desligada)';
    } else if (pool && clusters[pool.id] && clusters[pool.id].blocked) {
      label = 'Ceph: I/O bloqueado (PGs inativos)';
    } else if (si && si.online && gpuDown.has(c.id)) {
      label = 'GPU com falha (Xid 79)';
    } else if (si && si.online && (vmCrashed.has(c.id) || vmPaused.has(c.id) || state.vmOff[c.id])) {
      label = vmCrashed.has(c.id) ? 'VM do cliente travada' : vmPaused.has(c.id) ? 'VM pausada (disco do host cheio)' : state.vmOff[c.id] === 'paused' ? 'VM pausada pelo operador' : 'VM desligada pelo operador';
    } else if (si && si.online) {
      up = bwFactor * si.netFactor * state.power.itFraction;
      if (srv.thermal === 'throttled') up *= cfg.THROTTLE_UPTIME;
      if (mined.has(srv.id)) up *= 0.6;
      if (hj) up *= hj.f;
      if (c.blip && c.blip.h === h) up *= c.blip.f;
      if (c.blip && c.blip.h === h) { label = c.blip.label; level = 'warn'; }
      else if (hj && up < 0.999) { label = 'Prefixo sequestrado por ' + hj.by + ' (BGP hijack)'; level = 'warn'; }
      else if (mig && up >= 0.999) { label = 'Migrando a quente → ' + infra.deviceById(state, mig.to).name; level = 'ok'; }
      else if (up >= 0.999) { label = 'Online'; level = 'ok'; }
      else { label = congestion > 1 ? (hostileMbps > 0 ? 'Link saturado por ataque' : 'Rede congestionada') : mined.has(srv.id) ? 'Host invadido: minerador roubando CPU' : si.netFactor < 1 ? 'Uplink/porta saturados' : state.power.itFraction < 1 ? 'Bateria da UPS esgotando' : 'Desempenho reduzido'; level = 'warn'; }
    } else if (si && ixUp && !net.internetUp && si.reason === net.internetReason) {
      // trânsito fora, mas o IX entrega o tráfego que vai para as redes do PTT
      up = DCT.sim.bgp.shareOf(c.type);
      label = 'Só via ' + DCT.sim.bgp.ix(state).name + ' (trânsito fora)'; level = 'warn';
    } else if (si) {
      label = si.reason;
    }
    const monthAvail = c.hoursTotal > 0 ? (100 * c.hoursUp) / c.hoursTotal : 100;
    contracts[c.id] = { up, label, level, monthAvail };
  }
  const hoursUp = U.sum(state.contracts, (c) => c.hoursUp);
  const hoursTotal = U.sum(state.contracts, (c) => c.hoursTotal);
  const availability = hoursTotal > 0 ? (100 * hoursUp) / hoursTotal : 100;

  const openIncidents = state.incidents.filter((i) => i.status !== 'resolved');

  // ---------- Alertas ativos (derivados) ----------
  const alerts = [];
  const add = (level, msg) => alerts.push({ level, msg });
  if (state.power.mode === 'blackout' && infra.servers(state).length) add('error', 'Blackout: TI sem energia.');
  else if (state.power.mode === 'ups') add('warn', 'Operando na UPS: ' + U.fmtNum(P.upsChargeKWh(state), 1) + ' kWh restantes.');
  else if (state.power.mode === 'generator') add('warn', 'Operando no gerador.');
  if (nominalKW > supplyKW * 0.9) add('warn', 'Carga elétrica acima de 90% da capacidade.');
  if (state.thermal.roomTemp >= cfg.THROTTLE_C) add('error', 'Temperatura da sala crítica: ' + U.fmtNum(state.thermal.roomTemp, 1) + ' °C.');
  else if (state.thermal.roomTemp >= 28) add('warn', 'Temperatura da sala elevada: ' + U.fmtNum(state.thermal.roomTemp, 1) + ' °C.');
  const hotRacks = infra.racks(state).filter((r) => rackInlet[r.id] >= cfg.THROTTLE_C);
  if (hotRacks.length) add('warn', 'Racks com ponto quente: ' + hotRacks.map((r) => r.name).join(', ') + '.');
  const L = tctx.liquid;
  if (L.demandKW > 0 && L.capKW <= 0) add('error', 'Racks refrigerados a água sem CDU funcionando: todo o calor está indo para o ar.');
  else if (L.factor < 0.999) add('warn', 'CDUs sobrecarregadas: ' + U.fmtNum(L.demandKW - L.capturedKW, 1) + ' kW do circuito de água voltaram para o ar.');
  const offline = infra.servers(state).filter((s) => !servers[s.id].online);
  if (offline.length) add('error', offline.length + ' servidor(es) fora do ar.');
  const saturated = Object.keys(net.cableLoad).filter((id) => {
    const c = state.cables.find((x) => x.id === id);
    return c && net.cableLoad[id] > DCT.sim.dcim.cableMbps(state, c) * 0.9;
  });
  if (saturated.length) add('warn', saturated.length + ' cabo(s) com mais de 90% de uso (veja DCIM › Cabos).');
  if (net.internetUp && net.portMbps < net.planMbps) add('warn', 'A porta de terminação do circuito (' + DCT.sim.dcim.fmtMbps(net.portMbps) + ') limita o link de ' + DCT.sim.dcim.fmtMbps(net.planMbps) + '.');
  if (net.activeCircuit === 'redundant') add('warn', 'Operando pelo circuito redundante (failover).');
  if (net.viaDci) add('warn', 'Internet local fora: saindo pelo DCI até ' + DCT.sim.sites.name(state, net.viaDci.via) + ' (' + DCT.sim.dcim.fmtMbps(net.linkMbps) + ').');
  for (const r of infra.racks(state)) {
    const t = DCT.sim.dcim.trippedFeeds(state, r.id);
    if (t.length) add('error', r.name + ': PDU-' + t.join('/') + ' desarmada.');
  }
  for (const a of DCT.sim.security.attacks(state)) {
    const m = DCT.sim.security.mitigation(state, a);
    add(m.residualGbps > 0 ? 'error' : 'warn', 'DDoS de ' + U.fmtNum(a.gbps, 1) + ' Gbps contra ' + a.ip + ' (' + a.client + '): ' + m.label.toLowerCase() + ' (Segurança).');
  }
  if (state.security && state.security.suspended) add('error', 'Circuito suspenso pela operadora: o roteador de borda está numa botnet (Segurança).');
  if (congestion > 1) add('warn', 'Link de internet congestionado (' + U.fmtNum(congestion * 100) + '% de uso).');
  else if (congestion > 0.85) add('warn', 'Link de internet com ' + U.fmtNum(congestion * 100) + '% de uso.');
  for (const cl of state.clusters) {
    const hl = clusters[cl.id];
    if (hl.level) add(hl.level === 2 ? 'error' : 'warn', 'Cluster ' + cl.name + ': ' + hl.msgs[0]);
  }
  for (const ev of DCT.sim.events.live(state)) {
    const d = DCT.data.events[ev.kind];
    if (ev.kind === 'urgent') continue;
    if (ev.status === 'active') add('warn', 'Evento em andamento: ' + d.name + ' (termina em ' + U.fmtDuration(ev.endsAt - h) + ').');
    else if (ev.startsAt - h <= 24) add('warn', 'Em menos de 24 h: ' + d.name + (ev.kind === 'audit' ? ' de ' + ev.data.client : '') + ' (Eventos).');
  }
  if (state.money < 0) add('error', 'Saldo negativo há ' + state.finance.negativeDays + ' dia(s).');
  for (const i of openIncidents) if (i.status === 'open' && !DCT.sim.incidents.KINDS[i.kind].auto) add('error', 'Incidente aguardando ação: ' + DCT.sim.incidents.title(state, i) + '.');

  return {
    itKW, coolingKW, lossesKW, totalKW, supplyKW, nominalKW, pue,
    roomTemp: state.thermal.roomTemp,
    heatKW: tctx.heatKW, coolingCapKW: tctx.capKW, rackKW: tctx.rackKW, rackInlet, thermalCtx: tctx,
    liquid: tctx.liquid,
    net, servers, serversOnline, serversTotal: infra.servers(state).length,
    contracts, demandMbps, hostileMbps, congestion, availability, clusters, edge,
    openIncidents, alerts,
    upsChargeKWh: P.upsChargeKWh(state), upsMaxKWh: P.upsMaxKWh(state), upsCapacityKW: P.upsCapacityKW(state),
    upsAutonomyHours: P.upsAutonomyHours(state), generatorKW: P.generatorCapacityKW(state),
  };
};
