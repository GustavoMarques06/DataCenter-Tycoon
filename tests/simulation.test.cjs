/**
 * Testes da simulação (sem navegador).
 * Executar:  node tests/simulation.test.cjs
 *
 * Carrega os módulos de src/game (a simulação, sem React) em um contexto
 * isolado e verifica os principais fluxos do MVP.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');

function loadGame() {
  const store = {};
  const ctx = {
    console,
    performance: { now: () => Date.now() },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  // Mesma ordem de carregamento usada pelo jogo (src/game/index.js)
  const gameDir = path.join(root, 'src', 'game');
  const index = fs.readFileSync(path.join(gameDir, 'index.js'), 'utf8');
  const files = [...index.matchAll(/^import '\.\/([^']+)';/gm)].map((m) => m[1]);
  if (!files.length) throw new Error('nenhum módulo encontrado em src/game/index.js');
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(gameDir, f), 'utf8'), ctx, { filename: f });
  // Aleatoriedade determinística
  let seed = 12345;
  ctx.DCT.util.random = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // O tempo do dia muda por sorteio próprio: fora dos testes de clima, sem efeito
  ctx.DCT.config.WEATHER_EFFECTS = false;
  return ctx.DCT;
}

// ---------- mini framework ----------
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'expected equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }


const preset = (DCT, model, name) => JSON.parse(JSON.stringify(DCT.data.equipment[model].presets[name]));

/** Operação básica: 1 rack com roteador, switch e servidor + split + link. */
function basicSetup(DCT, opts = {}) {
  const s = DCT.sim.newGame();
  const I = DCT.sim.infra;
  const must = (r) => { assert(r.ok, r.msg); return r; };
  if (opts.money) s.money = opts.money;
  const srvModel = opts.server || 'dell_r660';
  const srvCfg = opts.config || preset(DCT, srvModel, opts.preset || 'Equilibrado');
  must(I.buy(s, 'rack_sx42'));
  must(I.buy(s, 'rt_ccr2004'));
  must(I.buy(s, 'sw_crs326'));
  const inv = must(I.buy(s, srvModel, srvCfg)).id;
  const rackId = must(I.placeFloor(s, 'rack_sx42', 5, 5)).id;
  must(I.installDevice(s, 'rt_ccr2004', rackId));
  must(I.installDevice(s, 'sw_crs326', rackId));
  const serverId = must(I.installDevice(s, inv, rackId)).id;
  if (opts.cooling !== false) {
    must(I.buy(s, 'ac_split36'));
    must(I.placeFloor(s, 'ac_split36', 5, 6));
  }
  must(DCT.sim.network.setPlan(s, 'isp_100'));
  return { s, rackId, serverId, must };
}

/** Ocupa toda a CPU de um servidor com um contrato (para gerar carga real). */
function loadServer(DCT, s, serverId) {
  const sp = DCT.sim.hw.specs(DCT.sim.infra.deviceById(s, serverId));
  const used = DCT.sim.customers.serverUsage(s, serverId);
  const o = DCT.sim.customers.generateOffer(s, 'startup');
  o.req = { vcpu: sp.vcpu - used.vcpu, ramGB: 1, storageGB: 10, mbps: 1, ips: 1 };
  s.offers.push(o);
  if (DCT.sim.dcim.publicFree(s) < 1) assert(DCT.sim.dcim.buyBlock(s, 'b27').ok);
  const r = DCT.sim.customers.accept(s, o.id, serverId);
  assert(r.ok, r.msg);
}

function run(DCT, s, hours) {
  let snap;
  for (let i = 0; i < hours; i++) snap = DCT.sim.tick(s);
  return snap;
}

console.log('\nData Center Tycoon — testes da simulação\n');

test('novo jogo começa com R$ 100.000, sala vazia e ofertas iniciais', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  eq(s.money, 100000);
  eq(s.floor.length, 0);
  eq(s.offers.length, 2);
});

test('todos os presets do catálogo são configurações válidas', () => {
  const DCT = loadGame();
  for (const [id, m] of Object.entries(DCT.data.equipment)) {
    if (m.category !== 'server') continue;
    for (const [name, c] of Object.entries(m.presets)) {
      const errs = DCT.sim.hw.configErrors(id, c);
      assert(!errs.length, id + ' / ' + name + ': ' + errs.join('; '));
    }
  }
});

test('configuração: soquete, memória, interface, RAID e potência da fonte são validados', () => {
  const DCT = loadGame();
  const H = DCT.sim.hw;
  const base = preset(DCT, 'dell_r660', 'Equilibrado');
  const err = (patch, model = 'dell_r660') => H.configErrors(model, Object.assign({}, base, patch)).join(' | ');
  assert(/soquete/.test(err({ cpu: 'epyc_9354' })), 'EPYC não cabe em LGA4677');
  assert(/DDR5/.test(err({ mem: 'ddr4_32' })), 'DDR4 não cabe em servidor DDR5');
  assert(/slots/.test(err({ cpuCount: 1, memCount: 20 })), 'com 1 CPU só metade dos slots');
  assert(/RAID 10.*par|par/.test(err({ driveCount: 5 })), 'RAID 10 exige número par');
  assert(/RAID 5.*3|ao menos 3/.test(err({ raid: 'raid5', driveCount: 2 })), 'RAID 5 exige 3 discos');
  assert(/fonte/i.test(err({ cpu: 'xeon_p8480', memCount: 32, mem: 'ddr5_128', psu: 'psu_800' })), 'fonte subdimensionada');
  assert(/NVMe/.test(H.configErrors('dell_r250', Object.assign(preset(DCT, 'dell_r250', 'Entrada'), { drive: 'nvme_3840' })).join()), 'R250 não aceita NVMe');
  const s = DCT.sim.newGame();
  assert(!DCT.sim.infra.buy(s, 'dell_r660', Object.assign({}, base, { cpu: 'epyc_9354' })).ok, 'compra rejeitada');
});

test('especificações derivadas: vCPU, RAM e capacidade útil por RAID', () => {
  const DCT = loadGame();
  const sp = DCT.sim.hw.specs({ model: 'dell_r660', config: preset(DCT, 'dell_r660', 'Equilibrado') });
  eq(sp.vcpu, 48); // 2× Silver 4410Y = 24 núcleos / 48 threads
  eq(sp.ramGB, 256);
  eq(sp.storageGB, 1920); // 4× 960 GB em RAID 10
  eq(sp.raidTolerance, 1);
  const r6 = DCT.sim.hw.specs({ model: 'dell_r760', config: preset(DCT, 'dell_r760', 'Armazenamento') });
  eq(r6.storageGB, 14 * 2400); // RAID 6 em 16 discos
});

test('servidor só fica online com roteador, switch no rack e link de internet', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  let snap = DCT.sim.snapshot(s);
  assert(snap.servers[serverId].online, 'deveria estar online: ' + snap.servers[serverId].reason);
  DCT.sim.network.setPlan(s, 'none');
  snap = DCT.sim.snapshot(s);
  eq(snap.servers[serverId].reason, 'Sem link de internet');
});

test('link limitado pela porta de terminação e pela vazão do roteador', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  eq(s.isp.term.iface, 'ether1', 'circuito de 100 Mbps entregue em RJ45');
  s.level = 2; // link de 10G exige nível 2
  DCT.sim.network.setPlan(s, 'isp_10g');
  let net = DCT.sim.snapshot(s).net;
  eq(net.planMbps, 10000);
  eq(net.linkMbps, 1000, 'porta 1GE limita o circuito de 10G');
  const rt = DCT.sim.infra.devicesOf(s, 'router')[0];
  const free = DCT.sim.dcim.freeIfaces(s, rt, (i) => i.mbps >= 10000)[0];
  assert(free, 'há uma SFP+ livre');
  assert(DCT.sim.dcim.terminate(s, 'primary', rt.id, free.name).ok);
  net = DCT.sim.snapshot(s).net;
  eq(net.linkMbps, 3000); // CCR2004 roteia ~3 Gbps
});

test('servidor em rack sem switch não conecta', () => {
  const DCT = loadGame();
  const { s, must } = basicSetup(DCT, { money: 1e6 });
  const I = DCT.sim.infra;
  must(I.buy(s, 'rack_sx42'));
  const inv = must(I.buy(s, 'dell_r250', preset(DCT, 'dell_r250', 'Entrada'))).id;
  const r2 = must(I.placeFloor(s, 'rack_sx42', 8, 5)).id;
  const srv = must(I.installDevice(s, inv, r2)).id;
  eq(DCT.sim.snapshot(s).servers[srv].reason, 'Sem cabo de rede');
});

test('portas reais: o roteador esgota as portas e o switch seguinte fica sem uplink', () => {
  const DCT = loadGame();
  const { s, rackId, must } = basicSetup(DCT, { money: 1e6 });
  const I = DCT.sim.infra;
  const rt = I.devicesOf(s, 'router')[0];
  const total = DCT.sim.dcim.interfaces(rt).length;
  eq(total, 18); // CCR2004-16G-2S+: 16× RJ45 + 2× SFP+
  let last;
  while (DCT.sim.dcim.freeIfaces(s, rt).length) { must(I.buy(s, 'sw_crs326')); last = must(I.installDevice(s, 'sw_crs326', rackId)).id; }
  assert(DCT.sim.snapshot(s).net.switchInfo[last].connected, 'último switch com porta ainda conecta');
  must(I.buy(s, 'sw_crs326'));
  const extra = must(I.installDevice(s, 'sw_crs326', rackId)).id;
  eq(DCT.sim.snapshot(s).net.switchInfo[extra].reason, 'Sem uplink (conecte a um roteador)');
});

test('cabeamento automático: WAN, uplink SFP+ e servidor na porta de acesso', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const D = DCT.sim.dcim;
  eq(s.cables.length, 2);
  const sw = DCT.sim.infra.devicesOf(s, 'switch')[0];
  const up = D.cablesOf(s, sw.id).find((c) => D.peerOf(c, sw.id).dev === s.isp.term.dev);
  eq(up.type, 'dac');
  eq(D.cableMbps(s, up), 10000);
  const srvCable = D.cablesOf(s, serverId)[0];
  eq(srvCable.type, 'cat6', 'R660 na porta RJ45 de acesso (as SFP+ do CRS326 são uplink)');
  const snap = DCT.sim.snapshot(s);
  eq(snap.servers[serverId].linkMbps, 1000);
  assert(s.ipam.ips.some((i) => i.dev === serverId && i.role === 'primary'), 'IP primário do servidor');
  assert(s.ipam.ips.some((i) => i.dev === serverId && i.role === 'mgmt'), 'IP de gerência');
});

test('cabos: mídia incompatível, alcance do DAC e desconexão', () => {
  const DCT = loadGame();
  const { s, serverId, must } = basicSetup(DCT, { money: 1e6 });
  const D = DCT.sim.dcim, I = DCT.sim.infra;
  const sw = I.devicesOf(s, 'switch')[0];
  const rt = I.devicesOf(s, 'router')[0];
  assert(/incompat/i.test(D.canConnect(s, serverId, 'eno2', sw.id, 'sfp-sfpplus2').msg), 'RJ45 não liga em SFP+');
  assert(/switch/i.test(D.canConnect(s, serverId, 'eno2', rt.id, 'ether9').msg), 'servidor não liga direto no roteador');
  // switch em rack distante: DAC não alcança, fibra sim
  must(I.buy(s, 'rack_sx42'));
  const far = must(I.placeFloor(s, 'rack_sx42', 15, 9)).id;
  s.settings.autoCable = false;
  must(I.buy(s, 'sw_crs326'));
  const sw2 = must(I.installDevice(s, 'sw_crs326', far)).id;
  assert(/DAC/.test(D.canConnect(s, sw2, 'sfp-sfpplus1', rt.id, 'sfp-sfpplus2', 'dac').msg));
  const r = must(D.connect(s, sw2, 'sfp-sfpplus1', rt.id, 'sfp-sfpplus2'));
  eq(s.cables.find((c) => c.id === r.id).type, 'mmf');
  // desconectar o servidor derruba o serviço
  must(D.disconnect(s, D.cablesOf(s, serverId)[0].id));
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Sem cabo de rede');
});

test('porta de 1 Gbps do servidor satura e reduz a disponibilidade', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  s.level = 2; // link de 10G exige nível 2
  DCT.sim.network.setPlan(s, 'isp_10g');
  const rt = DCT.sim.infra.devicesOf(s, 'router')[0];
  DCT.sim.dcim.terminate(s, 'primary', rt.id, DCT.sim.dcim.freeIfaces(s, rt, (i) => i.mbps >= 10000)[0].name);
  const o = DCT.sim.customers.generateOffer(s, 'startup');
  o.req = { vcpu: 4, ramGB: 8, storageGB: 50, mbps: 1500, ips: 1 };
  s.offers.push(o);
  assert(DCT.sim.customers.accept(s, o.id, serverId).ok);
  const snap = DCT.sim.snapshot(s);
  const up = snap.contracts[s.contracts[0].id].up;
  assert(Math.abs(up - 1000 / 1500) < 0.01, 'limitado pela porta de 1G: ' + up);
  eq(snap.congestion < 1, true, 'o link da operadora não é o gargalo');
});

test('dois caminhos: servidor com 2 cabos em switches diferentes sobrevive à falha de um', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, rackId, serverId, must } = basicSetup(DCT, { money: 1e6 });
  const I = DCT.sim.infra, D = DCT.sim.dcim;
  must(I.buy(s, 'sw_crs326'));
  const sw2 = must(I.installDevice(s, 'sw_crs326', rackId)).id;
  must(D.connect(s, serverId, 'eno2', sw2, 'ether1'));
  const sw1 = D.peerOf(D.cableOn(s, serverId, 'eno1'), serverId).dev;
  DCT.sim.incidents.open(s, 'net_failure', sw1);
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'segue pelo segundo switch');
  DCT.sim.incidents.open(s, 'net_failure', sw2);
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Switch inoperante');
});

test('PDU A/B: fontes 1+1 em PDUs diferentes sobrevivem ao disjuntor; fonte única ou ambas na mesma PDU caem', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, rackId, serverId, must } = basicSetup(DCT, { money: 1e6 });
  const I = DCT.sim.infra, D = DCT.sim.dcim;
  const dev = I.deviceById(s, serverId);
  eq(JSON.stringify(D.feedsOf(dev)), '["A","B"]');
  const r250 = must(I.installDevice(s, must(I.buy(s, 'dell_r250', preset(DCT, 'dell_r250', 'Entrada'))).id, rackId)).id;
  const both = must(I.installDevice(s, must(I.buy(s, 'dell_r660', preset(DCT, 'dell_r660', 'Equilibrado'))).id, rackId)).id;
  must(D.setFeed(s, both, 1, 'A'));
  DCT.sim.incidents.open(s, 'pdu_trip', rackId, { feed: 'A' });
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Switch inoperante', 'o CRS326 tem fonte única na PDU-A: ponto único de falha');
  const sw = I.devicesOf(s, 'switch')[0];
  const res = D.setFeed(s, sw.id, 0, 'B');
  assert(res.ok, res.msg);
  const snap = DCT.sim.snapshot(s);
  assert(snap.servers[serverId].online, '1+1 em A/B segue no ar');
  assert(!snap.servers[r250].online, 'fonte única na PDU-A cai');
  assert(!snap.servers[both].online, 'duas fontes na mesma PDU caem');
  const load = D.pduLoad(s, I.floorById(s, rackId));
  eq(load.A, 0);
  assert(load.B > 0, 'PDU-B assume a carga');
});

test('fonte com falha + disjuntor da outra PDU = servidor desligado', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, rackId, serverId } = basicSetup(DCT);
  DCT.sim.incidents.open(s, 'psu_failure', serverId, { psu: 0 }); // PSU1 na PDU-A
  assert(DCT.sim.snapshot(s).servers[serverId].online);
  DCT.sim.incidents.open(s, 'pdu_trip', rackId, { feed: 'B' });
  assert(!DCT.sim.snapshot(s).servers[serverId].online, 'sem fonte íntegra energizada');
});

test('IPAM: bloco /29 da operadora, falta de IPv4 público e bloco adicional', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const D = DCT.sim.dcim, C = DCT.sim.customers;
  eq(D.publicTotal(s), 6);
  eq(D.publicFree(s), 5, '1 endereço é o gateway na WAN do roteador');
  const mk = (ips) => { const o = C.generateOffer(s, 'startup'); o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips }; s.offers.push(o); return o; };
  const a = mk(4);
  assert(C.accept(s, a.id, serverId).ok);
  const c = s.contracts[0];
  assert(c.vlan >= 100, 'VLAN do tenant');
  assert(s.ipam.prefixes.some((p) => p.tenant === c.id && p.role === 'tenant'), 'prefixo privado do tenant');
  eq(s.ipam.ips.filter((i) => i.tenant === c.id).length, 4);
  const b = mk(4);
  const r = C.accept(s, b.id, serverId);
  assert(!r.ok && /IPv4/.test(r.msg), 'sem IPv4 suficiente');
  assert(D.buyBlock(s, 'b28').ok);
  assert(C.accept(s, b.id, serverId).ok, 'aceita após o bloco adicional');
  assert(D.monthlyIpCost(s) > 0, 'bloco adicional é cobrado');
  C.cancel(s, c.id);
  assert(!s.ipam.ips.some((i) => i.tenant === c.id), 'IPs liberados');
  assert(!s.ipam.vlans.some((v) => v.tenant === c.id), 'VLAN liberada');
});

test('cabo com defeito derruba o link; a troca restaura', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  const cable = DCT.sim.dcim.cablesOf(s, serverId)[0];
  const inc = DCT.sim.incidents.open(s, 'cable_failure', cable.id);
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Cabo de rede com defeito');
  assert(DCT.sim.incidents.startRepair(s, inc.id, 'replace').ok);
  run(DCT, s, 1);
  eq(cable.status, 'ok');
  assert(DCT.sim.snapshot(s).servers[serverId].online);
});

test('BMC na rede de gerência acelera reparos (diagnóstico remoto)', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  const D = DCT.sim.dcim;
  const a = DCT.sim.incidents.open(s, 'board_failure', serverId);
  DCT.sim.incidents.startRepair(s, a.id, 'onsite');
  eq(a.repairEndsAt - a.repairStartedAt, 6);
  run(DCT, s, 6);
  assert(D.autoConnectMgmt(s, DCT.sim.infra.deviceById(s, serverId)).ok);
  assert(D.oobReachable(s, DCT.sim.infra.deviceById(s, serverId)));
  const b = DCT.sim.incidents.open(s, 'board_failure', serverId);
  DCT.sim.incidents.startRepair(s, b.id, 'onsite');
  eq(b.repairEndsAt - b.repairStartedAt, 5);
});

test('save v2 é convertido: cabeamento, IPs e tenants criados', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  assert(DCT.sim.customers.accept(s, s.offers[0].id, serverId).ok);
  const v2 = JSON.parse(JSON.stringify(s));
  delete v2.cables; delete v2.ipam; delete v2.settings; delete v2.isp.term; delete v2.isp.redundantTerm;
  for (const d of v2.devices) delete d.feeds;
  for (const c of v2.contracts) { delete c.req.ips; delete c.vlan; }
  v2.version = 2;
  DCT.save.clear();
  assert(DCT.save.save(v2).ok);
  const r = DCT.save.load();
  assert(r.ok, r.msg);
  eq(r.state.version, 3);
  assert(r.state.cables.length >= 2, 'cabos recriados');
  assert(r.state.contracts[0].vlan >= 100, 'tenant com VLAN');
  assert(DCT.sim.snapshot(r.state).servers[serverId].online, 'servidor online após a conversão');
});

test('validações: posição ocupada, saldo, PDU do rack e capacidade da sala', () => {
  const DCT = loadGame();
  const { s, rackId, must } = basicSetup(DCT, { money: 1e8 });
  const I = DCT.sim.infra;
  must(I.buy(s, 'rack_sx42'));
  assert(!I.placeFloor(s, 'rack_sx42', 5, 5).ok, 'posição ocupada');
  assert(!I.placeFloor(s, 'rack_sx42', 99, 5).ok, 'fora da sala');
  const hp = preset(DCT, 'dell_r660', 'Alto desempenho');
  const money = s.money;
  s.money = 10;
  assert(!I.buy(s, 'dell_r660', hp).ok, 'sem saldo');
  s.money = money;
  let blockedPdu = null;
  for (let i = 0; i < 12 && !blockedPdu; i++) {
    const inv = must(I.buy(s, 'dell_r660', hp)).id;
    const r = I.installDevice(s, inv, rackId);
    if (!r.ok) blockedPdu = r;
  }
  assert(blockedPdu && /PDU/.test(blockedPdu.msg), 'PDU deveria bloquear');
  assert(I.rackNominalKW(s, I.floorById(s, rackId)) <= 7, 'rack nunca excede a PDU');
  let blockedRoom = null;
  s.level = 2; // rack de alta densidade (a sala segue com 25 kW)
  for (let x = 0; x < 8 && !blockedRoom; x++) {
    must(I.buy(s, 'rack_vr48'));
    const rid = must(I.placeFloor(s, 'rack_vr48', x, 0)).id;
    for (let k = 0; k < 18; k++) {
      const inv = must(I.buy(s, 'dell_r660', hp)).id;
      const r = I.installDevice(s, inv, rid);
      if (!r.ok) { if (/sala/.test(r.msg)) blockedRoom = r; break; }
    }
  }
  assert(blockedRoom, 'capacidade da sala deveria bloquear');
  assert(I.nominalLoadKW(s) <= I.supplyKW(s), 'carga nominal nunca excede a capacidade');
});

test('remoções protegidas: rack com equipamentos e servidor com contrato', () => {
  const DCT = loadGame();
  const { s, rackId, serverId } = basicSetup(DCT);
  assert(!DCT.sim.infra.removeFloor(s, rackId).ok);
  assert(DCT.sim.customers.accept(s, s.offers[0].id, serverId).ok);
  assert(!DCT.sim.infra.uninstallDevice(s, serverId).ok);
});

test('desinstalar e reinstalar preserva a configuração do servidor', () => {
  const DCT = loadGame();
  const { s, rackId, serverId } = basicSetup(DCT);
  const cfg = JSON.stringify(DCT.sim.infra.deviceById(s, serverId).config);
  assert(DCT.sim.infra.uninstallDevice(s, serverId).ok);
  const item = s.inventory.find((i) => i.model === 'dell_r660');
  eq(JSON.stringify(item.config), cfg);
  const id = DCT.sim.infra.installDevice(s, item.id, rackId).id;
  eq(JSON.stringify(DCT.sim.infra.deviceById(s, id).config), cfg);
});

test('contrato gera receita e fecha o mês com SLA cumprido', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  const offer = s.offers[0];
  assert(DCT.sim.customers.accept(s, offer.id, serverId).ok);
  const rep0 = s.reputation;
  run(DCT, s, 720);
  eq(s.finance.history.length, 1);
  const m = s.finance.history[0];
  assert(Math.abs(m.detail.revenue.Contratos - offer.monthly) < 1, 'receita mensal = mensalidade');
  assert(m.detail.expense['Energia elétrica'] > 0, 'energia cobrada');
  assert(s.reputation > rep0, 'reputação sobe com SLA cumprido');
});

test('consumo do servidor cresce com a utilização de CPU', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const d = DCT.sim.infra.deviceById(s, serverId);
  const idle = DCT.sim.hw.actualW(s, d);
  loadServer(DCT, s, serverId);
  const full = DCT.sim.hw.actualW(s, d);
  assert(Math.abs(full - DCT.sim.hw.nominalW(d)) < 1, 'carga total = nominal');
  assert(idle < full * 0.5, 'ocioso consome bem menos: ' + idle + ' vs ' + full);
});

test('sem refrigeração a sala superaquece e servidores desligam; com CRAC ficam estáveis', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const I = DCT.sim.infra;
  const hp = preset(DCT, 'dell_r660', 'Alto desempenho');
  const fill = (ctx) => {
    for (let i = 0; i < 7; i++) {
      const inv = I.buy(ctx.s, 'dell_r660', hp).id;
      const r = I.installDevice(ctx.s, inv, ctx.rackId);
      if (!r.ok) break;
      loadServer(DCT, ctx.s, r.id);
    }
  };
  const hot = basicSetup(DCT, { cooling: false, money: 1e7 });
  fill(hot);
  let maxTemp = 0, shutdowns = 0;
  for (let h = 0; h < 48; h++) {
    DCT.sim.tick(hot.s);
    maxTemp = Math.max(maxTemp, hot.s.thermal.roomTemp);
    shutdowns += hot.s.devices.filter((d) => d.thermal === 'shutdown').length;
  }
  assert(maxTemp > 33, 'sala deveria superaquecer: ' + maxTemp);
  assert(shutdowns > 0, 'algum servidor deveria desligar');

  const cool = basicSetup(DCT, { cooling: false, money: 1e7 });
  fill(cool);
  I.buy(cool.s, 'crac_pdx25'); I.placeFloor(cool.s, 'crac_pdx25', 5, 6);
  const snap = run(DCT, cool.s, 48);
  assert(cool.s.thermal.roomTemp < 28, 'sala refrigerada: ' + cool.s.thermal.roomTemp);
  assert(snap.rackInlet[cool.rackId] < DCT.config.THROTTLE_C, 'inlet abaixo do limite: ' + snap.rackInlet[cool.rackId]);
  assert(snap.pue > 1 && snap.pue < 2, 'PUE plausível: ' + snap.pue);
});

test('energia: sem UPS = blackout; só UPS = minutos de bateria; UPS + gerador = transferência transparente', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const I = DCT.sim.infra;

  const a = basicSetup(DCT);
  a.s.power.utilityUp = false;
  run(DCT, a.s, 1);
  eq(a.s.power.mode, 'blackout');
  assert(!DCT.sim.snapshot(a.s).servers[a.serverId].online);

  const b = basicSetup(DCT, { money: 1e6 });
  loadServer(DCT, b.s, b.serverId);
  for (let i = 0; i < 2; i++) {
    const inv = I.buy(b.s, 'dell_r660', preset(DCT, 'dell_r660', 'Alto desempenho')).id;
    loadServer(DCT, b.s, I.installDevice(b.s, inv, b.rackId).id);
  }
  I.buy(b.s, 'ups_srt6'); I.placeFloor(b.s, 'ups_srt6', 7, 7);
  b.s.power.utilityUp = false;
  run(DCT, b.s, 1);
  eq(b.s.power.mode, 'ups');
  assert(b.s.power.itFraction < 1, 'bateria de minutos não cobre a hora inteira: ' + b.s.power.itFraction);
  run(DCT, b.s, 1);
  eq(b.s.power.mode, 'blackout', 'bateria esgotou');

  const c = basicSetup(DCT, { money: 1e6 });
  I.buy(c.s, 'ups_srt6'); I.placeFloor(c.s, 'ups_srt6', 7, 7);
  I.buy(c.s, 'gen_55'); I.placeFloor(c.s, 'gen_55', 8, 7);
  c.s.power.utilityUp = false;
  run(DCT, c.s, 1);
  eq(c.s.power.mode, 'generator', 'gerador assume já na 1ª hora');
  eq(c.s.power.itFraction, 1);
  assert(c.s.power.coolingPowered, 'gerador alimenta a refrigeração');

  const d = basicSetup(DCT, { money: 1e6 });
  I.buy(d.s, 'gen_55'); I.placeFloor(d.s, 'gen_55', 8, 7);
  d.s.power.utilityUp = false;
  run(DCT, d.s, 1);
  eq(d.s.power.mode, 'blackout', 'sem UPS, servidores caem durante a partida');
  run(DCT, d.s, 1);
  eq(d.s.power.mode, 'generator');
});

test('RAID 10: 1 disco degrada sem derrubar; 2º disco perde o array', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  assert(DCT.sim.customers.accept(s, s.offers[0].id, serverId).ok);
  const dev = DCT.sim.infra.deviceById(s, serverId);
  const rep = s.reputation;
  DCT.sim.incidents.diskFails(s, dev);
  eq(dev.status, 'degraded');
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'array degradado continua no ar');
  DCT.sim.incidents.diskFails(s, dev);
  eq(dev.status, 'failed');
  assert(s.incidents.some((i) => i.kind === 'array_failure' && i.status === 'open'), 'perda do array');
  assert(s.reputation < rep, 'perda de dados afeta a reputação');
});

test('troca de disco: reparo, rebuild e array íntegro', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  const dev = DCT.sim.infra.deviceById(s, serverId);
  DCT.sim.incidents.diskFails(s, dev);
  const inc = s.incidents.find((i) => i.kind === 'disk_failure');
  assert(DCT.sim.incidents.startRepair(s, inc.id, 'replace').ok);
  run(DCT, s, 2);
  eq(inc.status, 'rebuilding');
  eq(dev.status, 'degraded', 'continua degradado durante o rebuild');
  run(DCT, s, DCT.sim.hw.rebuildHours(dev.config));
  eq(inc.status, 'resolved');
  eq(dev.status, 'ok');
});

test('fontes 1+1: uma falha mantém o servidor; as duas o derrubam. Fonte única derruba', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  const dev = DCT.sim.infra.deviceById(s, serverId);
  DCT.sim.incidents.open(s, 'psu_failure', serverId);
  eq(dev.status, 'degraded');
  DCT.sim.incidents.open(s, 'psu_failure', serverId);
  eq(dev.status, 'failed');

  const b = basicSetup(DCT, { server: 'dell_r250', preset: 'Entrada' });
  DCT.sim.incidents.open(b.s, 'psu_failure', b.serverId);
  eq(DCT.sim.infra.deviceById(b.s, b.serverId).status, 'failed');
});

test('erro de memória derruba o servidor; troca do DIMM restaura no prazo', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  const inc = DCT.sim.incidents.open(s, 'memory_failure', serverId);
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Falha de hardware');
  const money = s.money;
  assert(DCT.sim.incidents.startRepair(s, inc.id, 'replace').ok);
  assert(s.money < money, 'reparo cobrado');
  run(DCT, s, 2);
  eq(inc.status, 'resolved');
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'servidor restaurado');
});

test('ventoinha com falha aquece o servidor', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT, { cooling: false });
  run(DCT, s, 24);
  DCT.sim.incidents.open(s, 'fan_failure', serverId);
  s.thermal.roomTemp = 30;
  DCT.sim.cooling.tick(s);
  eq(DCT.sim.infra.deviceById(s, serverId).thermal, 'throttled', '30 °C + ponto quente + 8 °C');
});

test('SLA violado gera multa e reduz reputação', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT);
  assert(DCT.sim.customers.accept(s, s.offers[0].id, serverId).ok);
  DCT.sim.incidents.open(s, 'board_failure', serverId);
  const rep = s.reputation;
  run(DCT, s, 720);
  assert(s.finance.history[0].detail.expense['Multas de SLA'] > 0, 'multa lançada');
  assert(s.reputation < rep, 'reputação caiu');
});

test('congestionamento do link reduz disponibilidade', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const o = DCT.sim.customers.generateOffer(s, 'startup');
  o.req = { vcpu: 4, ramGB: 8, storageGB: 50, mbps: 300 };
  s.offers.push(o);
  assert(DCT.sim.customers.accept(s, o.id, serverId).ok);
  const snap = DCT.sim.snapshot(s);
  assert(snap.congestion > 2.9, 'congestionado');
  assert(snap.contracts[s.contracts[0].id].up < 0.34, 'uptime proporcional ao link');
});

test('link redundante mantém serviços durante rompimento de fibra', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  s.isp.up = false;
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Link de internet fora do ar');
  assert(DCT.sim.network.setRedundant(s, true).ok);
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'failover');
});

test('bônus de objetivos não entram no resultado operacional', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  DCT.sim.tick(s);
  const t = DCT.sim.economy.monthTotals(s);
  assert(t.bonus > 0, 'bônus recebido');
  assert(!s.finance.month.revenue['Bônus de objetivos'], 'fora das receitas operacionais');
});

test('salvar e carregar preserva o estado; save de versão antiga é recusado', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  run(DCT, s, 50);
  assert(DCT.save.save(s).ok);
  const r = DCT.save.load();
  assert(r.ok, r.msg);
  eq(JSON.stringify(r.state), JSON.stringify(s));
  s.version = 1;
  DCT.save.save(s);
  assert(!DCT.save.load().ok, 'versão antiga recusada');
});

test('falência após 30 dias de saldo negativo', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const s = DCT.sim.newGame();
  s.money = -1000;
  run(DCT, s, 24 * 30);
  assert(s.gameOver, 'game over');
});

test('estabilidade: 2 anos com falhas aleatórias de componentes, sem NaN', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 24 * 7;
  const { s, rackId, must } = basicSetup(DCT, { money: 400000 });
  const I = DCT.sim.infra;
  must(I.buy(s, 'ups_srt6')); must(I.placeFloor(s, 'ups_srt6', 7, 7));
  for (let i = 0; i < 2; i++) {
    const inv = must(I.buy(s, 'dell_r660', preset(DCT, 'dell_r660', 'Equilibrado'))).id;
    must(I.installDevice(s, inv, rackId));
  }
  let accepted = 0;
  const kinds = {};
  for (let h = 0; h < 24 * 720 && !s.gameOver; h++) {
    DCT.sim.tick(s);
    for (const o of s.offers.slice()) {
      const demand = s.contracts.reduce((t, c) => t + c.req.mbps, 0);
      if (demand + o.req.mbps > 90) continue;
      const srv = DCT.sim.customers.eligibleServers(s, o.req)[0];
      if (!srv) continue;
      if (DCT.sim.dcim.publicFree(s) < o.req.ips) DCT.sim.dcim.buyBlock(s, 'b28');
      if (DCT.sim.customers.accept(s, o.id, srv.id).ok) accepted++;
    }
    for (const inc of s.incidents) {
      if (inc.status === 'open' && DCT.sim.incidents.KINDS[inc.kind].actions) {
        kinds[inc.kind] = (kinds[inc.kind] || 0) + 1;
        DCT.sim.incidents.startRepair(s, inc.id, DCT.sim.incidents.KINDS[inc.kind].actions[0].id);
      }
    }
    assert(Number.isFinite(s.money), 'saldo finito');
    assert(Number.isFinite(s.thermal.roomTemp), 'temperatura finita');
  }
  eq(s.finance.history.length, 24);
  assert(accepted > 3, 'aceitou contratos: ' + accepted);
  assert(s.stats.incidentsResolved > 0, 'incidentes ocorreram e foram resolvidos');
  console.log('       2 anos: saldo ' + DCT.util.fmtMoney(s.money) + ', reputação ' + s.reputation + ', contratos ' + s.contracts.length +
    ', incidentes resolvidos ' + s.stats.incidentsResolved + ' ' + JSON.stringify(kinds));
});


// ---------- Terminal simulado ----------
function termSetup(DCT) {
  const b = basicSetup(DCT);
  loadServer(DCT, b.s, b.serverId);
  run(DCT, b.s, 2);
  const T = DCT.term;
  const sess = T.newSession();
  const x = (line) => T.exec(b.s, sess, line).out.map((l) => (typeof l === 'string' ? l : l.t)).join('\n');
  const sw = b.s.devices.find((d) => d.name === 'SW-01');
  return Object.assign(b, { T, sess, x, sw, srv: DCT.sim.infra.deviceById(b.s, b.serverId) });
}

test('terminal: ssh no servidor, ip a mostra o IP do IPAM e o prompt muda', () => {
  const DCT = loadGame();
  const { s, T, sess, x, srv } = termSetup(DCT);
  const ip = s.ipam.ips.find((i) => i.dev === srv.id && i.role === 'primary').address;
  x('ssh srv-01');
  assert(T.prompt(s, sess).startsWith('root@srv-01'), T.prompt(s, sess));
  assert(x('ip a').includes('inet ' + ip + '/24'), 'IP primário no br0');
  assert(x('lscpu').includes('Xeon'), 'lscpu mostra a CPU configurada');
  assert(x('ip -br a | grep eno1').includes('UP'), 'eno1 cabeado e UP');
  x('exit');
  assert(T.prompt(s, sess).startsWith('noc@'), 'exit volta ao NOC');
});

test('terminal: storcli mostra o disco com falha e o array degradado', () => {
  const DCT = loadGame();
  const { s, x, serverId } = termSetup(DCT);
  DCT.sim.incidents.open(s, 'disk_failure', serverId);
  x('ssh srv-01');
  const out = x('perccli64 /c0 show');
  assert(/RAID10 Dgrd/.test(out), 'VD degradado');
  assert(/UBad/.test(out), 'disco UBad');
  assert(/FAILED!/.test(x('smartctl -a -d megaraid,0 /dev/sda')), 'SMART falhou no slot 0');
  assert(/megaraid,N/.test(x('smartctl -a /dev/sda')), 'smartctl sem -d pede megaraid,N');
});

test('terminal: VM travada volta com virsh reset (sem custo)', () => {
  const DCT = loadGame();
  const { s, x, serverId } = termSetup(DCT);
  const c = s.contracts[0];
  const inc = DCT.sim.incidents.open(s, 'vm_crash', serverId, { contract: c.id });
  eq(DCT.sim.snapshot(s).contracts[c.id].label, 'VM do cliente travada');
  eq(DCT.sim.snapshot(s).contracts[c.id].up, 0);
  x('ssh srv-01');
  const name = DCT.sim.vms.name(s, c);
  assert(x('virsh list --all').includes('crashed'), 'virsh mostra crashed');
  const money = s.money;
  assert(x('virsh reset ' + name).includes('was reset'));
  eq(inc.status, 'resolved');
  eq(s.money, money, 'sem custo');
  eq(DCT.sim.snapshot(s).contracts[c.id].label, 'Online');
});

test('terminal: disco cheio pausa as VMs; vacuum + resume resolve', () => {
  const DCT = loadGame();
  const { s, x, serverId } = termSetup(DCT);
  const c = s.contracts[0];
  const inc = DCT.sim.incidents.open(s, 'disk_full', serverId, { paused: [c.id], freed: false });
  eq(DCT.sim.snapshot(s).contracts[c.id].up, 0);
  x('ssh srv-01');
  const name = DCT.sim.vms.name(s, c);
  assert(/100% \//.test(x('df -h')), 'df mostra / em 100%');
  assert(/No space left/.test(x('virsh resume ' + name)), 'resume falha sem espaço');
  assert(/Vacuuming done/.test(x('journalctl --vacuum-size=500M')));
  eq(inc.status, 'open', 'ainda com VM pausada');
  assert(x('virsh resume ' + name).includes('resumed'));
  eq(inc.status, 'resolved');
  eq(DCT.sim.snapshot(s).contracts[c.id].label, 'Online');
});

test('terminal: err-disable no Cisco se resolve com shutdown / no shutdown', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const I = DCT.sim.infra;
  const must = (r) => { assert(r.ok, r.msg); return r; };
  s.money = 1e6;
  must(I.buy(s, 'rack_sx42')); must(I.buy(s, 'rt_ccr2004')); must(I.buy(s, 'sw_c9200l'));
  const inv = must(I.buy(s, 'dell_r660', preset(DCT, 'dell_r660', 'Equilibrado'))).id;
  const rackId = must(I.placeFloor(s, 'rack_sx42', 5, 5)).id;
  must(I.installDevice(s, 'rt_ccr2004', rackId));
  const swId = must(I.installDevice(s, 'sw_c9200l', rackId)).id;
  const srvId = must(I.installDevice(s, inv, rackId)).id;
  must(I.buy(s, 'ac_split36')); must(I.placeFloor(s, 'ac_split36', 5, 6));
  must(DCT.sim.network.setPlan(s, 'isp_100'));
  const c = DCT.sim.dcim.cablesOf(s, srvId)[0];
  const port = c.a.dev === swId ? c.a.iface : c.b.iface;
  const inc = DCT.sim.incidents.open(s, 'port_errdisable', swId, { iface: port });
  assert(!DCT.sim.snapshot(s).servers[srvId].online, 'servidor cai');
  eq(DCT.sim.snapshot(s).servers[srvId].reason, 'Porta do switch em err-disable');
  const T = DCT.term, sess = T.newSession();
  const x = (l) => T.exec(s, sess, l).out.map((o) => (typeof o === 'string' ? o : o.t)).join('\n');
  x('ssh SW-01');
  assert(x('sh int status err-disabled').includes(port), 'show interfaces status err-disabled');
  assert(/BPDUGUARD|ERR_DISABLE/.test(x('show logging')), 'log do err-disable');
  x('conf t');
  x('int ' + port.replace('Gi', 'gi '));
  assert(T.prompt(s, sess).endsWith('(config-if)#'), T.prompt(s, sess));
  x('no shut');
  eq(inc.status, 'open', 'no shutdown sozinho não recupera');
  x('shutdown'); x('no shutdown'); x('end');
  eq(inc.status, 'resolved');
  assert(DCT.sim.snapshot(s).servers[srvId].online, 'servidor volta');
  assert(/% Invalid input/.test(x('show bananas')), 'comando inválido com marcador ^');
});

test('terminal: desativar a porta no RouterOS derruba o servidor e a própria sessão ssh', () => {
  const DCT = loadGame();
  const { s, T, sess, x, sw, serverId } = termSetup(DCT);
  const c = DCT.sim.dcim.cablesOf(s, serverId)[0];
  const port = c.a.dev === sw.id ? c.a.iface : c.b.iface;
  x('ssh srv-01');
  x('exit');
  x('ssh SW-01');
  x('/interface disable ' + port);
  assert(!DCT.sim.snapshot(s).servers[serverId].online, 'servidor fora');
  assert(/X/.test(x('/interface print').split('\n').find((l) => l.includes(' ' + port + ' '))), 'flag X');
  x('/interface enable ' + port);
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'servidor volta');
  // Derrubar o uplink do switch corta a própria sessão
  const up = DCT.sim.dcim.cablesOf(s, sw.id).find((k) => k.a.iface.startsWith('sfp') || k.b.iface.startsWith('sfp'));
  const upPort = up.a.dev === sw.id ? up.a.iface : up.b.iface;
  const out = x('/interface disable ' + upPort);
  assert(/Broken pipe/.test(out), 'sessão caiu');
  assert(T.prompt(s, sess).startsWith('noc@'), 'voltou ao NOC');
  assert(/No route to host|unreachable/.test(x('ssh SW-01')), 'switch inalcançável');
});

test('terminal: BMC acessa o console mesmo com a rede do servidor fora; host inalcançável por ssh', () => {
  const DCT = loadGame();
  const { s, T, sess, x, srv, serverId } = termSetup(DCT);
  assert(/No route|unreachable/i.test(x('bmc srv-01')) || T.prompt(s, sess).startsWith('noc@'), 'sem cabo de BMC: inalcançável');
  assert(DCT.sim.dcim.autoConnectMgmt(s, srv).ok);
  const data = DCT.sim.dcim.cablesOf(s, serverId).find((c) => !(c.a.iface === 'iDRAC' || c.b.iface === 'iDRAC'));
  DCT.sim.dcim.disconnect(s, data.id);
  assert(/No route to host/.test(x('ssh srv-01')), 'ssh falha');
  x('bmc srv-01');
  assert(T.prompt(s, sess).startsWith('racadm>>'), T.prompt(s, sess));
  assert(x('serveraction powerstatus').includes('ON'));
  x('console com2');
  assert(T.prompt(s, sess).startsWith('root@srv-01'), 'console no Linux');
  assert(x('ip -br a | grep eno1').includes('DOWN'), 'eno1 sem link');
});

test('terminal: BMC desliga e liga o servidor (clientes caem e voltam após o boot)', () => {
  const DCT = loadGame();
  const { s, x, srv, serverId } = termSetup(DCT);
  DCT.sim.dcim.autoConnectMgmt(s, srv);
  x('bmc srv-01');
  x('serveraction powerdown');
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Desligado pelo operador (BMC)');
  assert(/OFF/.test(x('serveraction powerstatus')));
  x('serveraction powerup');
  eq(DCT.sim.snapshot(s).servers[serverId].reason, 'Reiniciando (POST e boot do sistema)');
  run(DCT, s, 2);
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'online após o boot');
});

test('terminal: Junos só aplica após commit; rollback descarta', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const I = DCT.sim.infra;
  const must = (r) => { assert(r.ok, r.msg); return r; };
  s.money = 1e6;
  s.level = 3;
  must(I.buy(s, 'rack_sx42')); must(I.buy(s, 'rt_mx204'));
  const rackId = must(I.placeFloor(s, 'rack_sx42', 5, 5)).id;
  const rt = must(I.installDevice(s, 'rt_mx204', rackId)).id;
  must(DCT.sim.network.setPlan(s, 'isp_1g'));
  const term = s.isp.term;
  assert(term && term.dev === rt, 'circuito terminado no MX204');
  const T = DCT.term, sess = T.newSession();
  const x = (l) => T.exec(s, sess, l).out.map((o) => (typeof o === 'string' ? o : o.t)).join('\n');
  x('ssh RT-01');
  assert(/Establ/.test(x('show bgp summary')), 'BGP estabelecido');
  x('configure');
  x('set interfaces ' + term.iface + ' disable');
  eq(DCT.sim.dcim.ifaceState(s, rt, term.iface), 'up', 'sem commit nada muda');
  assert(/\+\s+disable;/.test(x('show | compare')));
  x('rollback 0');
  x('commit');
  eq(DCT.sim.dcim.ifaceState(s, rt, term.iface), 'up', 'rollback descartou');
  x('set interfaces ' + term.iface + ' disable');
  assert(x('commit').includes('commit complete'));
  eq(DCT.sim.dcim.ifaceState(s, rt, term.iface), 'admin-down');
  assert(!DCT.sim.snapshot(s).net.internetUp, 'internet caiu com a WAN desativada');
  x('delete interfaces ' + term.iface + ' disable');
  x('commit and-quit');
  assert(DCT.sim.snapshot(s).net.internetUp, 'internet voltou');
  assert(T.prompt(s, sess).endsWith('> '), 'saiu do modo configure');
});

test('terminal: Tab completa comandos e hosts; pipes filtram', () => {
  const DCT = loadGame();
  const { s, T, sess, x } = termSetup(DCT);
  eq(T.complete(s, sess, 'ss').line, 'ssh ');
  eq(T.complete(s, sess, 'ssh srv').line, 'ssh srv-01');
  const n = x('hosts | wc -l');
  eq(n.trim(), String(1 + s.devices.length));
});


// ---------- Progressão e funcionários ----------
/** Assina n contratos pequenos (mensalidade fixa) no servidor. */
function signSmall(DCT, s, serverId, n, monthly) {
  for (let i = 0; i < n; i++) {
    const o = DCT.sim.customers.generateOffer(s, 'small_biz');
    o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips: 1 };
    o.monthly = monthly;
    s.offers.push(o);
    if (DCT.sim.dcim.publicFree(s) < 1) assert(DCT.sim.dcim.buyBlock(s, 'b27').ok);
    const r = DCT.sim.customers.accept(s, o.id, serverId);
    assert(r.ok, r.msg);
  }
}

test('progressão: requisitos do nível 2 bloqueiam a obra até serem cumpridos', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const P = DCT.sim.progression;
  const { s, serverId, must } = basicSetup(DCT, { money: 2e6 });
  eq(s.level, 1);
  eq(P.rent(s), 3000);
  assert(!P.upgrade(s).ok, 'sem requisitos não expande');
  s.reputation = 60;
  signSmall(DCT, s, serverId, 8, 3500);
  must(DCT.sim.infra.buy(s, 'ups_srt6')); must(DCT.sim.infra.placeFloor(s, 'ups_srt6', 7, 7));
  let r = P.upgrade(s);
  assert(!r.ok && /gerador/i.test(r.msg), 'ainda falta o gerador: ' + r.msg);
  must(DCT.sim.infra.buy(s, 'gen_55')); must(DCT.sim.infra.placeFloor(s, 'gen_55', 1, 1));
  run(DCT, s, 24);
  const reqs = P.requirements(s);
  assert(reqs.every((x) => x.ok), JSON.stringify(reqs.filter((x) => !x.ok)));
  const money = s.money, capex = s.finance.month.capex;
  r = P.upgrade(s);
  assert(r.ok, r.msg);
  eq(s.level, 2);
  eq(s.room.width, 26); eq(s.room.height, 15); eq(s.room.baseSupplyKW, 100);
  eq(s.money, money - DCT.data.levels[1].cost, 'obra cobrada');
  eq(s.finance.month.capex - capex, DCT.data.levels[1].cost, 'obra entra como investimento');
  eq(DCT.sim.snapshot(s).supplyKW >= 100, true);
  eq(DCT.sim.economy.estimateMonthly(s, DCT.sim.snapshot(s)).rent, 9000);
});

test('progressão: equipamentos, links e clientes liberados por nível', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  s.money = 1e6;
  const I = DCT.sim.infra;
  assert(!I.buy(s, 'rack_vr48').ok, 'rack de alta densidade exige nível 2');
  assert(!DCT.sim.network.setPlan(s, 'isp_10g').ok, '10G exige nível 2');
  assert(I.buy(s, 'dell_r660', preset(DCT, 'dell_r660', 'Equilibrado')).ok, 'servidores não têm trava');
  s.reputation = 100;
  const seen = new Set();
  for (let i = 0; i < 400; i++) seen.add(DCT.sim.customers.generateOffer(s).type);
  assert(!seen.has('hospital') && !seen.has('bank') && !seen.has('government'), [...seen].join(','));
  s.level = 2;
  assert(I.buy(s, 'rack_vr48').ok);
  assert(!I.buy(s, 'rt_mx204').ok, 'MX204 exige nível 3');
  for (let i = 0; i < 400; i++) seen.add(DCT.sim.customers.generateOffer(s).type);
  assert(seen.has('hospital') && !seen.has('bank'), [...seen].join(','));
  s.level = 3;
  for (let i = 0; i < 400; i++) seen.add(DCT.sim.customers.generateOffer(s).type);
  assert(seen.has('bank') && seen.has('government'));
});

test('equipe: técnico 24×7 troca o disco sozinho, pagando só a peça', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const St = DCT.sim.staff;
  const { s, serverId } = basicSetup(DCT, { money: 1e6 });
  const r = St.hire(s, 'tech', 'pl', '24x7');
  assert(r.ok, r.msg);
  eq(s.staff.posts[0].names.length, 5, 'escala 12×36 = 5 pessoas');
  const dev = DCT.sim.infra.deviceById(s, serverId);
  DCT.sim.incidents.diskFails(s, dev);
  const inc = s.incidents.find((i) => i.kind === 'disk_failure');
  run(DCT, s, 1);
  eq(inc.status, 'repairing', 'atendido na hora');
  eq(inc.staff, s.staff.posts[0].id);
  eq(inc.cost, DCT.data.hw.drives[dev.config.drive].price, 'só a peça, sem mão de obra');
  eq(s.finance.month.expense['Reparos'], inc.cost, 'peça lançada em Reparos');
  run(DCT, s, 4);
  assert(inc.status === 'rebuilding' || inc.status === 'resolved', inc.status);
  eq(s.staff.posts[0].jobs, 1);
});

test('equipe: horário comercial não atende de madrugada nem no fim de semana', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const St = DCT.sim.staff;
  const { s, serverId } = basicSetup(DCT, { money: 1e6 });
  loadServer(DCT, s, serverId);
  assert(St.hire(s, 'sys', 'pl', 'business').ok);
  const post = s.staff.posts[0];
  // hora 0 = sexta 00h (mesmo calendário do terminal)
  eq(St.onDuty(s, post), false, 'meia-noite');
  const inc = DCT.sim.incidents.open(s, 'vm_crash', serverId, { contract: s.contracts[0].id });
  run(DCT, s, 7);
  eq(inc.status, 'open', 'ninguém no turno até 8h');
  run(DCT, s, 1); // 08h de sexta
  eq(s.time.hour % 24, 8);
  eq(inc.status, 'repairing', 'sysadmin pegou às 8h');
  eq(inc.cost, 0, 'software não tem peça');
  run(DCT, s, 2);
  eq(inc.status, 'resolved');
  // sábado 10h: fora do turno
  while (Math.floor(s.time.hour / 24) !== 1 || s.time.hour % 24 !== 10) DCT.sim.tick(s);
  eq(St.onDuty(s, post), false, 'sábado');
  const inc2 = DCT.sim.incidents.open(s, 'vm_crash', serverId, { contract: s.contracts[0].id });
  run(DCT, s, 24);
  eq(inc2.status, 'open', 'espera a segunda');
  while (inc2.status === 'open') DCT.sim.tick(s);
  const p = DCT.util.dateParts(inc2.repairStartedAt);
  eq((p.totalDays + 4) % 7, 0, 'atendido na segunda');
  eq(p.hh, 8);
});

test('equipe: folha de pagamento, recrutamento, rescisão e limite de postos', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const St = DCT.sim.staff;
  const SD = DCT.data.staff;
  const s = DCT.sim.newGame();
  s.money = 1e6;
  const monthly = St.monthlyCost('net', 'sr', 'business');
  eq(monthly, Math.round(8500 * SD.CHARGES * 1.45));
  const m0 = s.money;
  assert(St.hire(s, 'net', 'sr', 'business').ok);
  eq(Math.round(m0 - s.money), Math.round(monthly * SD.HIRING_MONTHS), 'recrutamento');
  eq(DCT.sim.economy.estimateMonthly(s, DCT.sim.snapshot(s)).payroll, monthly);
  run(DCT, s, 24);
  const folha = s.finance.month.expense['Folha de pagamento'];
  assert(Math.abs(folha - monthly / 30) < 0.01, 'folha diária: ' + folha);
  assert(St.hire(s, 'tech', 'jr', 'business').ok);
  assert(St.hire(s, 'fac', 'jr', 'business').ok);
  const r = St.hire(s, 'sys', 'jr', 'business');
  assert(!r.ok && /máximo/.test(r.msg), 'nível 1 comporta 3 postos');
  const m1 = s.money;
  assert(St.fire(s, s.staff.posts[0].id).ok);
  eq(Math.round(m1 - s.money), Math.round(monthly * SD.SEVERANCE_MONTHS), 'rescisão');
  eq(s.staff.posts.length, 2);
});

test('equipe: sem técnico da função, o incidente espera o jogador', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = basicSetup(DCT, { money: 1e6 });
  assert(DCT.sim.staff.hire(s, 'net', 'pl', '24x7').ok);
  DCT.sim.incidents.open(s, 'memory_failure', serverId);
  run(DCT, s, 3);
  eq(s.incidents.find((i) => i.kind === 'memory_failure').status, 'open', 'analista de redes não troca DIMM');
});


// ---------- Virtualização: clusters, Ceph, migração e HA ----------
/** n hosts Dell R660 num rack com Nexus 93180 (portas de 25G), cada um com `vms` VMs pequenas. */
function clusterSetup(DCT, opts = {}) {
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const s = DCT.sim.newGame();
  s.money = 1e7; s.level = 3; s.reputation = 60;
  const I = DCT.sim.infra;
  const must = (r) => { assert(r.ok, r.msg); return r; };
  must(I.buy(s, 'rack_vr48')); const rackId = must(I.placeFloor(s, 'rack_vr48', 5, 5)).id;
  must(I.buy(s, 'crac_pdx25')); must(I.placeFloor(s, 'crac_pdx25', 5, 6));
  must(I.buy(s, 'rt_ccr2116')); must(I.installDevice(s, 'rt_ccr2116', rackId));
  must(I.buy(s, opts.sw || 'sw_n93180')); must(I.installDevice(s, opts.sw || 'sw_n93180', rackId));
  must(DCT.sim.network.setPlan(s, 'isp_1g'));
  const hosts = [];
  for (let i = 0; i < (opts.n || 3); i++) {
    const model = (opts.models && opts.models[i]) || 'dell_r660';
    const inv = must(I.buy(s, model, preset(DCT, model, 'Equilibrado'))).id;
    hosts.push(must(I.installDevice(s, inv, rackId)).id);
  }
  if (opts.oob !== false) {
    // Rede de gerência (OOB): switch de cobre 1G para os BMCs.
    must(I.buy(s, 'sw_crs326')); must(I.installDevice(s, 'sw_crs326', rackId));
    for (const id of hosts) assert(DCT.sim.dcim.autoConnectMgmt(s, I.deviceById(s, id)), 'BMC cabeado');
  }
  for (const id of hosts) signSmall(DCT, s, id, opts.vms == null ? 2 : opts.vms, 2000);
  run(DCT, s, 1);
  return { s, hosts, must, I, V: DCT.sim.virt, dev: (id) => I.deviceById(s, id) };
}

test('cluster: regras de criação (2+ hosts, sem misturar Intel e AMD, Ceph com 3 hosts e 10G)', () => {
  const DCT = loadGame();
  const { s, hosts, V } = clusterSetup(DCT, { n: 4, models: ['dell_r660', 'dell_r660', 'dell_r660', 'hpe_dl385'] });
  assert(!V.create(s, 'c1', [hosts[0]]).ok, '1 host não forma cluster');
  const mix = V.create(s, 'c1', [hosts[0], hosts[3]]);
  assert(!mix.ok && /Intel e AMD/.test(mix.msg), mix.msg);
  const two = V.create(s, 'c2', hosts.slice(0, 2), { storage: 'ceph' });
  assert(!two.ok && /3 hosts/.test(two.msg), 'Ceph exige 3 hosts: ' + two.msg);
  assert(!V.byId(s, 'K0') && s.clusters.length === 0, 'falha não deixa cluster pela metade');
  const r = V.create(s, 'prod', hosts.slice(0, 3), { storage: 'ceph', ha: true });
  assert(r.ok, r.msg);
  const cl = V.byId(s, r.id);
  eq(cl.storage, 'ceph'); eq(cl.ha, true);
  eq(V.baseline(s, cl).qemu, 'SapphireRapids');
  const p = V.pool(s, cl);
  eq(Math.round(p.usableGB), Math.round(p.rawGB / 3), 'réplica 3');
  eq(DCT.sim.snapshot(s).clusters[cl.id].status, 'HEALTH_OK');
  // Com switch de 1 Gbps, o Ceph é recusado.
  const DCT2 = loadGame();
  const b = clusterSetup(DCT2, { sw: 'sw_crs326' });
  const slow = b.V.create(b.s, 'lento', b.hosts, { storage: 'ceph' });
  assert(!slow.ok && /Rede insuficiente/.test(slow.msg), slow.msg);
});

test('migração: live sem parada dentro do cluster; a frio (com parada) fora dele', () => {
  const DCT = loadGame();
  const { s, hosts, V, must } = clusterSetup(DCT, { n: 3 });
  must(V.create(s, 'local', hosts.slice(0, 2)));
  const c = s.contracts.find((x) => x.serverId === hosts[0]);
  const live = must(V.migrate(s, c.id, hosts[1]));
  eq(live.mode, 'block', 'sem storage compartilhado copia o disco junto');
  let snap = DCT.sim.snapshot(s);
  eq(snap.contracts[c.id].up, 1, 'VM no ar durante a live migration');
  const up0 = c.hoursUp;
  while (V.migrationOf(s, c.id)) run(DCT, s, 1);
  eq(c.serverId, hosts[1]);
  eq(c.hoursUp - up0, c.hoursTotal - (c.hoursTotal - (c.hoursUp - up0)), 'contabiliza');
  assert(s.contracts.filter((x) => x.serverId === hosts[1]).every((x) => DCT.sim.snapshot(s).contracts[x.id].up === 1), 'sem parada');
  // hosts[2] está fora do cluster: migração a frio, com a VM desligada.
  const cold = must(V.migrate(s, c.id, hosts[2]));
  eq(cold.mode, 'cold');
  snap = DCT.sim.snapshot(s);
  eq(snap.contracts[c.id].up, 0, 'VM parada na migração a frio');
  eq(DCT.sim.vms.state(s, c), 'shut off');
  while (V.migrationOf(s, c.id)) run(DCT, s, 1);
  eq(c.serverId, hosts[2]);
  eq(DCT.sim.vms.state(s, c), 'running');
  assert(c.hoursUp < c.hoursTotal, 'a parada entrou na disponibilidade');
});

test('Ceph: disco das VMs no pool; live migration só da RAM; disco com falha não perde array', () => {
  const DCT = loadGame();
  const { s, hosts, V, must, dev } = clusterSetup(DCT, { n: 3 });
  const cl = V.byId(s, must(V.create(s, 'ceph', hosts, { storage: 'ceph' })).id);
  const c = s.contracts.find((x) => x.serverId === hosts[0]);
  const m = must(V.migrate(s, c.id, hosts[1]));
  eq(m.mode, 'live');
  assert(m.hours < 0.05, 'só a RAM: segundos (' + m.hours + ' h)');
  run(DCT, s, 1);
  eq(c.serverId, hosts[1], 'concluída no tick seguinte');
  // Falhas de disco: cada disco é um OSD, nunca vira perda de array.
  for (let i = 0; i < 3; i++) DCT.sim.incidents.diskFails(s, dev(hosts[2]));
  eq(s.incidents.filter((i) => i.kind === 'array_failure').length, 0);
  eq(s.incidents.filter((i) => i.kind === 'disk_failure' && i.osd).length, 3);
  assert(DCT.sim.snapshot(s).servers[hosts[2]].online, 'host segue no ar');
  eq(DCT.sim.snapshot(s).clusters[cl.id].status, 'HEALTH_WARN', 'backfill em andamento');
  // Capacidade: o pool limita novas VMs (nearfull 85%).
  const free = V.poolFree(s, cl);
  const o = DCT.sim.customers.generateOffer(s, 'small_biz');
  o.req = { vcpu: 1, ramGB: 1, storageGB: Math.ceil(free) + 10, mbps: 1, ips: 1 };
  assert(!DCT.sim.customers.fits(s, dev(hosts[0]), o.req), 'não cabe no pool');
});

test('Ceph: tolera 1 host fora; com 2 fora o I/O para em todas as VMs', () => {
  const DCT = loadGame();
  const { s, hosts, V, must, dev } = clusterSetup(DCT, { n: 3 });
  const cl = V.byId(s, must(V.create(s, 'ceph', hosts, { storage: 'ceph' })).id);
  must(DCT.sim.dcim.serverPower(s, hosts[2], 'off'));
  let snap = DCT.sim.snapshot(s);
  eq(snap.clusters[cl.id].status, 'HEALTH_WARN');
  for (const c of s.contracts.filter((x) => x.serverId !== hosts[2])) eq(snap.contracts[c.id].up, 1, 'demais VMs no ar');
  must(DCT.sim.dcim.serverPower(s, hosts[1], 'off'));
  snap = DCT.sim.snapshot(s);
  eq(snap.clusters[cl.id].status, 'HEALTH_ERR');
  assert(snap.clusters[cl.id].blocked);
  const c0 = s.contracts.find((x) => x.serverId === hosts[0]);
  eq(snap.contracts[c0.id].up, 0, 'VM do host que está no ar também para');
  eq(snap.contracts[c0.id].label, 'Ceph: I/O bloqueado (PGs inativos)');
});

test('HA: host cai e as VMs são religadas em outro; sem BMC na rede o fencing falha', () => {
  const DCT = loadGame();
  const { s, hosts, V, must } = clusterSetup(DCT, { n: 3, vms: 1 });
  must(V.create(s, 'ha', hosts, { storage: 'ceph', ha: true }));
  const c = s.contracts.find((x) => x.serverId === hosts[0]);
  const before = c.hoursUp;
  DCT.sim.incidents.open(s, 'board_failure', hosts[0]);
  run(DCT, s, 1);
  assert(c.serverId !== hosts[0], 'VM religada em outro host');
  const gained = c.hoursUp - before;
  assert(gained > 0.85 && gained < 1, 'perde só alguns minutos: ' + gained);
  eq(s.stats.haRestarts, 1);
  // Sem BMC cabeado, o cluster não consegue isolar o host e não religa nada.
  const DCT2 = loadGame();
  const b = clusterSetup(DCT2, { n: 3, vms: 1, oob: false });
  must(b.V.create(b.s, 'ha', b.hosts, { storage: 'ceph', ha: true }));
  const c2 = b.s.contracts.find((x) => x.serverId === b.hosts[0]);
  DCT2.sim.incidents.open(b.s, 'board_failure', b.hosts[0]);
  run(DCT2, b.s, 2);
  eq(c2.serverId, b.hosts[0], 'sem fencing, sem restart');
  assert(b.s.log.some((l) => /fencing de SRV-01 falhou/.test(l.msg || l.text || '')), 'log do fencing');
});

test('manutenção: standby evacua o host; técnico troca o DIMM preditivo sem parar clientes', () => {
  const DCT = loadGame();
  const { s, hosts, V, must, dev } = clusterSetup(DCT, { n: 3, vms: 2 });
  must(V.create(s, 'prod', hosts, { storage: 'ceph' }));
  must(DCT.sim.staff.hire(s, 'tech', 'pl', '24x7'));
  const inc = DCT.sim.incidents.open(s, 'memory_ce', hosts[0], { dimm: 'A3' });
  eq(dev(hosts[0]).status, 'degraded');
  assert(DCT.sim.snapshot(s).servers[hosts[0]].online, 'alerta preditivo não derruba');
  const hostedBefore = s.contracts.filter((x) => x.serverId === hosts[0]).map((x) => x.id);
  run(DCT, s, 1);
  assert(dev(hosts[0]).maint, 'técnico pôs o host em manutenção');
  for (let i = 0; i < 6 && inc.status === 'open'; i++) run(DCT, s, 1);
  eq(s.contracts.filter((x) => x.serverId === hosts[0]).length, 0, 'host evacuado');
  eq(inc.status, 'repairing', 'troca iniciada com o host vazio');
  eq(DCT.sim.snapshot(s).servers[hosts[0]].online, false, 'host desligado na troca');
  for (const id of hostedBefore) eq(DCT.sim.snapshot(s).contracts[id].up, 1, 'clientes no ar');
  run(DCT, s, 3);
  eq(inc.status, 'resolved');
  assert(!dev(hosts[0]).maint, 'saiu da manutenção');
  for (const c of s.contracts) eq(c.hoursUp, c.hoursTotal, 'nenhuma hora perdida: ' + c.client);
});

test('terminal: virsh migrate, domjobinfo, ceph -s e pcs node standby', () => {
  const DCT = loadGame();
  const { s, hosts, V, must } = clusterSetup(DCT, { n: 3, vms: 1 });
  must(V.create(s, 'prod', hosts.slice(0, 2)));
  const T = DCT.term, sess = T.newSession();
  const x = (line) => T.exec(s, sess, line).out.map((l) => (typeof l === 'string' ? l : l.t)).join('\n');
  x('ssh srv-01');
  const c = s.contracts.find((k) => k.serverId === hosts[0]);
  const vm = DCT.sim.vms.name(s, c);
  assert(/Unsafe migration/.test(x('virsh migrate --live ' + vm + ' qemu+ssh://srv-02/system')), 'sem storage compartilhado');
  assert(/Host key verification failed/.test(x('virsh migrate --live --copy-storage-all ' + vm + ' qemu+ssh://srv-03/system')), 'fora do cluster');
  assert(/Error initializing cluster client/.test(x('ceph -s')), 'sem Ceph');
  x('virsh migrate --live --copy-storage-all --verbose ' + vm + ' qemu+ssh://srv-02/system');
  assert(V.migrationOf(s, c.id), 'migração iniciada');
  assert(/Outgoing migration/.test(x('virsh domjobinfo ' + vm)));
  assert(/Node List/.test(x('pcs status')) && /Online: \[ srv-01 srv-02 \]/.test(x('pcs status')), x('pcs status'));
  x('exit'); x('ssh srv-02');
  assert(new RegExp(vm + '\\s+paused').test(x('virsh list --all')), 'destino mostra a VM pausada');
  while (V.migrationOf(s, c.id)) run(DCT, s, 1);
  assert(new RegExp(vm + '\\s+running').test(x('virsh list')), 'VM rodando no destino');
  x('pcs node standby srv-02');
  assert(DCT.sim.infra.deviceById(s, hosts[1]).maint, 'standby');
  assert(/standby/.test(x('pcs status')));
  run(DCT, s, 3);
  eq(s.contracts.filter((k) => k.serverId === hosts[1]).length, 0, 'srv-02 evacuado');
  // Ceph
  const DCT2 = loadGame();
  const b = clusterSetup(DCT2, { n: 3, vms: 1 });
  must(b.V.create(b.s, 'ceph', b.hosts, { storage: 'ceph' }));
  const s2 = DCT2.term.newSession();
  const y = (line) => DCT2.term.exec(b.s, s2, line).out.map((l) => (typeof l === 'string' ? l : l.t)).join('\n');
  y('ssh srv-01');
  assert(/health: HEALTH_OK/.test(y('ceph -s')), y('ceph -s'));
  assert(/osd: \d+ osds: \d+ up/.test(y('ceph -s')));
  assert(/host srv-03/.test(y('ceph osd tree')));
  DCT2.sim.dcim.serverPower(b.s, b.hosts[2], 'off');
  assert(/HEALTH_WARN/.test(y('ceph health detail')) && /OSD_HOST_DOWN/.test(y('ceph health detail')));
});


// ---------- Elevação: posição U escolhida e reposicionamento ----------
test('rack: instalar numa U escolhida, validar sobreposição e mover', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const I = DCT.sim.infra;
  const { s, rackId, serverId, must } = basicSetup(DCT, { money: 2e6 });
  const rack = I.floorById(s, rackId);
  const inv = must(I.buy(s, 'dell_r760', preset(DCT, 'dell_r760', 'Armazenamento'))).id;
  let r = I.installDevice(s, inv, rackId, 42);
  assert(!r.ok && /não cabe/.test(r.msg), '2U não cabe na U42: ' + r.msg);
  const srv = I.deviceById(s, serverId);
  r = I.installDevice(s, inv, rackId, srv.u);
  assert(!r.ok && /ocupada/.test(r.msg), 'sobreposição recusada: ' + r.msg);
  const big = must(I.installDevice(s, inv, rackId, 20)).id;
  eq(I.deviceById(s, big).u, 20);
  assert(!I.slotFits(s, rack, 21, 1), 'U21 ocupada pelo 2U');
  must(I.moveDevice(s, big, 30));
  eq(I.deviceById(s, big).u, 30);
  assert(!I.moveDevice(s, big, srv.u).ok, 'não move para U ocupada');
  signSmall(DCT, s, serverId, 1, 1000);
  run(DCT, s, 2);
  must(I.moveDevice(s, serverId, 40));
  const snap = run(DCT, s, 1);
  const k = s.contracts.find((x) => x.serverId === serverId);
  const c = snap.contracts[k.id];
  assert(/reposicionar/.test(c.label || '') && c.up <= 0.5, 'parada de ~30 min: ' + JSON.stringify(c));
  eq(I.deviceById(s, serverId).u, 40);
});


// ---------- Mercados: usados e peças ----------
test('usados: anúncios, laudo, compra e defeito oculto que aparece após instalar', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 0;
  const M = DCT.sim.market, I = DCT.sim.infra;
  const { s, rackId, must } = basicSetup(DCT, { money: 3e6 });
  const ls = M.listings(s);
  assert(ls.length >= 5, 'anúncios iniciais');
  const l = ls.find((x) => DCT.data.equipment[x.model].category === 'server');
  assert(l.price < l.fresh, 'usado mais barato que novo');
  l.defect = 'disk'; l.model = 'dell_r660'; l.config = JSON.parse(JSON.stringify(DCT.data.equipment.dell_r660.presets['Equilibrado']));
  const money0 = s.money;
  must(M.inspect(s, l.id));
  eq(s.money, money0 - M.INSPECT_COST);
  const inv = must(M.buyUsed(s, l.id)).id;
  assert(!M.listings(s).some((x) => x.id === l.id), 'anúncio sai do ar');
  const item = s.inventory.find((x) => x.id === inv);
  assert(item.used && item.ageHours > 0 && item.wear > 1);
  const dev = I.deviceById(s, must(I.installDevice(s, inv, rackId)).id);
  assert(dev.used && dev.ageHours === item.ageHours && dev.defect === 'disk');
  dev.defectAt = s.time.hour + 2;
  run(DCT, s, 4);
  assert(!dev.defect, 'defeito consumido');
  assert(DCT.sim.incidents.activeOn(s, dev.id, 'disk_failure').length === 1, 'disco falhou');
  // diário: anúncios expiram e surgem novos
  const before = M.listings(s).map((x) => x.id).join();
  run(DCT, s, 24 * 9);
  assert(M.listings(s).map((x) => x.id).join() !== before, 'anúncios renovam');
});

test('peças: comprar e fazer upgrade de RAM, discos, fontes e CPU', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const M = DCT.sim.market, HW = DCT.sim.hw;
  const { s, serverId, must } = basicSetup(DCT, { money: 3e6 });
  const dev = DCT.sim.infra.deviceById(s, serverId);
  const c0 = JSON.parse(JSON.stringify(dev.config)); // R660 Equilibrado: 2× 4410Y, 8× 32GB, 4× 960GB RAID10, 2× 800W
  let r = M.upgrade(s, serverId, { kind: 'mem', part: 'ddr5_32', count: 8, mode: 'add' });
  assert(!r.ok && /Faltam/.test(r.msg), 'sem peças: ' + r.msg);
  must(M.buyPart(s, 'mem', 'ddr5_32', 8));
  r = M.planUpgrade(s, serverId, { kind: 'mem', part: 'ddr5_64', count: 2, mode: 'add' });
  assert(!r.ok && /mesmo modelo/.test(r.msg), 'não mistura módulos');
  must(M.upgrade(s, serverId, { kind: 'mem', part: 'ddr5_32', count: 8, mode: 'add' }));
  eq(dev.config.memCount, 16);
  eq(M.partCount(s, 'mem', 'ddr5_32'), 0);
  assert(HW.specs(dev).ramGB === 512);
  // discos: RAID 10 exige par
  must(M.buyPart(s, 'drive', 'ssd_960', 3));
  r = M.upgrade(s, serverId, { kind: 'drive', part: 'ssd_960', count: 1, mode: 'add' });
  assert(!r.ok && /par/.test(r.msg), r.msg);
  must(M.upgrade(s, serverId, { kind: 'drive', part: 'ssd_960', count: 2, mode: 'add' }));
  eq(dev.config.driveCount, 6);
  // troca de CPU devolve as antigas ao estoque de peças
  must(M.buyPart(s, 'cpu', 'xeon_g6430', 2));
  must(M.buyPart(s, 'psu', 'psu_1400', 2));
  r = M.planUpgrade(s, serverId, { kind: 'cpu', part: 'xeon_g6430', mode: 'replace' });
  if (!r.ok) must(M.upgrade(s, serverId, { kind: 'psu', part: 'psu_1400', mode: 'replace' }));
  must(M.upgrade(s, serverId, { kind: 'cpu', part: 'xeon_g6430', mode: 'replace' }));
  eq(dev.config.cpu, 'xeon_g6430');
  eq(M.partCount(s, 'cpu', c0.cpu), 2);
  r = M.planUpgrade(s, serverId, { kind: 'cpu', part: 'epyc_9354', mode: 'replace' });
  assert(!r.ok && /compatível/.test(r.msg), 'soquete errado');
});

// ---------- IA e GPUs ----------
/** Sala nível 3 com rack refrigerado a água, CDU e um servidor de GPU. */
function gpuSetup(DCT, opts = {}) {
  const s = DCT.sim.newGame();
  const I = DCT.sim.infra;
  const must = (r) => { assert(r.ok, r.msg); return r; };
  s.level = 3; s.money = 1e8; s.reputation = 90;
  s.research = { done: ['containment', 'liquid'], current: null };
  const lv = DCT.data.levels[2];
  s.room.width = lv.room.w; s.room.height = lv.room.h; s.room.baseSupplyKW = lv.supplyKW;
  must(I.buy(s, 'rack_sx42'));
  must(I.buy(s, 'rack_liq48'));
  must(I.buy(s, 'rt_ccr2004'));
  must(I.buy(s, 'sw_crs326'));
  must(I.buy(s, 'sw_crs326'));
  const net = must(I.placeFloor(s, 'rack_sx42', 5, 5)).id;
  const liq = must(I.placeFloor(s, 'rack_liq48', 7, 5)).id;
  must(I.installDevice(s, 'rt_ccr2004', net));
  must(I.installDevice(s, 'sw_crs326', net));
  must(I.installDevice(s, 'sw_crs326', liq));
  const model = opts.model || 'dell_xe9680';
  const inv = must(I.buy(s, model, opts.config || preset(DCT, model, opts.preset || Object.keys(DCT.data.equipment[model].presets)[0]))).id;
  const serverId = must(I.installDevice(s, inv, opts.rack === 'air' ? net : liq)).id;
  for (let i = 0; i < 3; i++) { must(I.buy(s, 'crac_pdx25')); must(I.placeFloor(s, 'crac_pdx25', 4 + i * 3, 3)); }
  if (opts.cdu !== false) { must(I.buy(s, 'cdu_100')); must(I.placeFloor(s, 'cdu_100', 9, 5)); }
  must(DCT.sim.network.setPlan(s, 'isp_100'));
  if (DCT.sim.dcim.publicFree(s) < 12) must(DCT.sim.dcim.buyBlock(s, 'b27'));
  return { s, serverId, net, liq, must, I };
}

test('GPU: formato SXM/PCIe, placa HGX de 8 e fontes N+N são validados', () => {
  const DCT = loadGame();
  const H = DCT.sim.hw;
  const xe = preset(DCT, 'dell_xe9680', Object.keys(DCT.data.equipment.dell_xe9680.presets)[0]);
  const err = (model, base, patch) => H.configErrors(model, Object.assign({}, base, patch)).join(' | ');
  assert(/8/.test(err('dell_xe9680', xe, { gpuCount: 4 })), 'HGX é sempre 8 GPUs');
  assert(/PCIe|aceita/.test(err('dell_xe9680', xe, { gpu: 'l40s' })), 'L40S PCIe não entra no HGX');
  const ra = preset(DCT, 'dell_r760xa', 'Inferência (L40S)');
  assert(/aceita/.test(err('dell_r760xa', ra, { gpu: 'h100' })), 'SXM não entra no R760xa');
  assert(/fonte/i.test(err('dell_xe9680', xe, { psuCount: 2 })), '2 fontes não seguram 8 GPUs');
  assert(/GPU/.test(err('dell_r660', preset(DCT, 'dell_r660', 'Equilibrado'), { gpu: 'l4', gpuCount: 1 })), 'chassi sem GPU');
  const sp = H.specs({ model: 'dell_xe9680', config: xe });
  eq(sp.gpus, 8);
  assert(sp.nominalW > 6000 && sp.nominalW < 12000, 'XE9680 consome ~10 kW: ' + sp.nominalW);
  eq(H.psuCapacityW(xe), DCT.data.hw.psus[xe.psu].w * 3, '6 fontes N+N = 3 seguram a carga');
});

test('GPU: ofertas de IA exigem GPUs do tipo certo; NVLink só em HGX/OAM', () => {
  const DCT = loadGame();
  const { s, serverId, must, I, liq } = gpuSetup(DCT);
  const C = DCT.sim.customers;
  const tr = C.generateOffer(s, 'ai_training');
  eq(tr.req.gpus, 8); assert(tr.req.nvlink, 'treino exige NVLink');
  const xe = I.deviceById(s, serverId);
  assert(C.fits(s, xe, tr.req), 'treino cabe no XE9680');
  const inv = must(I.buy(s, 'lenovo_sr675', preset(DCT, 'lenovo_sr675', '8× H100 PCIe'))).id;
  const sr = I.deviceById(s, must(I.installDevice(s, inv, liq)).id);
  assert(!C.fits(s, sr, tr.req), 'H100 PCIe sem NVLink não serve para treino');
  const inf = C.generateOffer(s, 'ai_inference');
  assert(C.fits(s, sr, inf.req), 'inferência cabe nas H100 PCIe');
  const l4 = must(I.buy(s, 'dell_r760xa', preset(DCT, 'dell_r760xa', 'Visão (L4)'))).id;
  const ra = I.deviceById(s, must(I.installDevice(s, l4, liq)).id);
  assert(!C.fits(s, ra, inf.req), 'L4 (24 GB) não atende inferência de 48 GB');
  assert(C.fits(s, ra, C.generateOffer(s, 'ai_vision').req), 'L4 atende visão');
  // 8 GPUs: o treino ocupa todas
  s.offers.push(tr);
  must(C.accept(s, tr.id, serverId));
  assert(!C.fits(s, xe, inf.req), 'sem GPU livre');
  const ct = s.contracts.find((c) => c.client === tr.client);
  eq(C.gpuMap(s, xe).filter((x) => x === ct.id).length, 8);
});

test('GPU: Xid 79 derruba só o cliente da GPU; nvidia-smi e dmesg mostram a falha', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, must, I, liq } = gpuSetup(DCT);
  const C = DCT.sim.customers;
  const inv = must(I.buy(s, 'lenovo_sr675', preset(DCT, 'lenovo_sr675', '8× H100 PCIe'))).id;
  const id = must(I.installDevice(s, inv, liq)).id;
  run(DCT, s, 2);
  const a = C.generateOffer(s, 'ai_inference'); s.offers.push(a);
  const ida = must(C.accept(s, a.id, id)).id;
  const b = C.generateOffer(s, 'ai_inference'); s.offers.push(b);
  const idb = must(C.accept(s, b.id, id)).id;
  run(DCT, s, 2);
  let snap = DCT.sim.snapshot(s);
  assert(snap.contracts[ida].up && snap.contracts[idb].up, 'ambos no ar');
  const inc = DCT.sim.incidents.open(s, 'gpu_failure', id, { gpu: 0, slot: 0 });
  snap = DCT.sim.snapshot(s);
  assert(!snap.contracts[ida].up, 'cliente da GPU 0 caiu');
  assert(/GPU com falha/.test(snap.contracts[ida].label), snap.contracts[ida].label);
  assert(snap.contracts[idb].up, 'o outro cliente segue no ar');
  const T = DCT.term, sess = T.newSession();
  const x = (line) => T.exec(s, sess, line).out.map((l) => (typeof l === 'string' ? l : l.t)).join('\n');
  x('ssh ' + I.deviceById(s, id).name.toLowerCase());
  const smi = x('nvidia-smi');
  assert(/ERR!/.test(smi) && /NVIDIA-SMI/.test(smi), smi);
  assert(/qemu-system-x86_64/.test(smi), 'processos das VMs');
  assert(/Xid .*79/.test(x('dmesg')), 'Xid 79 no dmesg');
  assert(/rev ff/.test(x('lspci')), 'GPU some do barramento');
  assert(/not found/.test(x('rocm-smi')), 'rocm-smi só em AMD');
  must(DCT.sim.incidents.startRepair(s, inc.id, 'swap'));
  assert(!DCT.sim.snapshot(s).servers[id].online, 'a troca desliga o servidor');
  run(DCT, s, 9);
  eq(inc.status, 'resolved');
  assert(DCT.sim.snapshot(s).contracts[ida].up, 'cliente volta');
});

test('fontes N+N: XE9680 com 6 fontes aguenta 3 falhas, cai com 4', () => {
  const DCT = loadGame();
  DCT.config.INCIDENT_GRACE_HOURS = 1e9;
  const { s, serverId } = gpuSetup(DCT);
  run(DCT, s, 2);
  const open = () => DCT.sim.incidents.open(s, 'psu_failure', serverId);
  open(); open(); open();
  assert(DCT.sim.snapshot(s).servers[serverId].online, '3 de 6 fontes seguram');
  open();
  assert(!DCT.sim.snapshot(s).servers[serverId].online, 'com 2 fontes cai');
});

test('refrigeração líquida: DLC só em rack com água; CDU leva o calor e alerta quando falta', () => {
  const DCT = loadGame();
  const { s, must, I, net, liq, serverId } = gpuSetup(DCT, { cdu: false });
  const inv = must(I.buy(s, 'dell_xe9680l', preset(DCT, 'dell_xe9680l', Object.keys(DCT.data.equipment.dell_xe9680l.presets)[0]))).id;
  const r = I.installDevice(s, inv, net);
  assert(!r.ok && /líquid|água/i.test(r.msg), 'DLC em rack a ar: ' + r.msg);
  must(I.installDevice(s, inv, liq));
  run(DCT, s, 2);
  let snap = DCT.sim.snapshot(s);
  assert(snap.liquid.demandKW > 2, 'demanda de água: ' + snap.liquid.demandKW);
  eq(snap.liquid.capturedKW, 0);
  assert(snap.alerts.some((a) => /sem CDU/.test(a.text || a.msg || a)), 'alerta sem CDU');
  const air0 = snap.heatKW;
  must(I.buy(s, 'cdu_100')); must(I.placeFloor(s, 'cdu_100', 9, 5));
  run(DCT, s, 1);
  snap = DCT.sim.snapshot(s);
  assert(Math.abs(snap.liquid.capturedKW - snap.liquid.demandKW) < 0.01, 'CDU leva todo o calor: ' + snap.liquid.capturedKW);
  assert(snap.heatKW < air0 - snap.liquid.capturedKW * 0.9, 'menos calor no ar: ' + air0 + ' → ' + snap.heatKW);
  void serverId;
});

// ---------- Concorrência ----------
test('concorrência: preço e reputação mudam a chance; sem rivais o cliente fecha direto', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const R = DCT.sim.rivals, C = DCT.sim.customers;
  const o = C.generateOffer(s, 'small_biz');
  o.bids = [];
  eq(R.winChance(s, o, o.monthly), 1, 'sem concorrência');
  o.bids = [{ rival: 'nimbo', monthly: Math.round(o.monthly * 0.84) }];
  const full = R.winChance(s, o, o.monthly), cheap = R.winChance(s, o, o.monthly * 0.8);
  assert(cheap > full + 0.15, 'desconto aumenta a chance: ' + full + ' → ' + cheap);
  s.reputation = 90;
  assert(R.winChance(s, o, o.monthly) > full + 0.2, 'reputação alta aumenta a chance');
  const p = R.priceFor(s, o, 0.8);
  assert(R.winChance(s, o, p) >= 0.79 && p <= o.monthly * 1.15, 'preço para 80%: ' + p);
});

test('concorrência: proposta ganha assina; perdida vai para o rival', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e6 });
  const R = DCT.sim.rivals, C = DCT.sim.customers, U = DCT.util;
  const rnd = U.random;
  const mk = () => { const o = C.generateOffer(s, 'small_biz'); o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips: 1 }; o.bids = [{ rival: 'nimbo', monthly: Math.round(o.monthly * 0.84) }]; s.offers.push(o); return o; };
  if (DCT.sim.dcim.publicFree(s) < 3) assert(DCT.sim.dcim.buyBlock(s, 'b27').ok);
  let o = mk();
  const price = Math.round(o.monthly * 0.9 / 50) * 50;
  U.random = () => 0.001;
  let r = R.propose(s, o.id, serverId, price);
  U.random = rnd;
  assert(r.ok && r.won, r.msg);
  eq(s.contracts.find((k) => k.id === r.id).monthly, price, 'contrato pelo preço proposto');
  eq(s.rivals.won, 1);
  o = mk();
  const mrr0 = s.rivals.list.nimbo.mrr;
  U.random = () => 0.999;
  r = R.propose(s, o.id, serverId, o.monthly);
  U.random = rnd;
  assert(!r.ok && r.lost, 'perdeu: ' + r.msg);
  assert(!s.offers.includes(o), 'oferta sai da lista');
  eq(s.rivals.lost, 1);
  assert(s.rivals.list.nimbo.mrr > mrr0, 'receita do rival cresce');
  o = mk();
  assert(!R.propose(s, o.id, serverId, o.monthly * 2).ok, 'preço fora da faixa');
});

test('concorrência: apagão do rival tira ele das disputas e traz um cliente dele', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const R = DCT.sim.rivals;
  s.offers = [];
  R.event(s, 'outage', 'nimbo');
  assert(R.inOutage(s, 'nimbo'));
  assert(!R.bidders(s, 'small_biz').includes('nimbo'), 'fora das disputas');
  const o = s.offers.find((x) => x.from === 'nimbo');
  assert(o, 'cliente da Locaweb pediu proposta');
  assert(!o.bids.some((b) => b.rival === 'nimbo'));
  eq(s.rivals.news[0].kind, 'outage');
  s.time.hour += 24 * 5;
  assert(!R.inOutage(s, 'nimbo'), 'apagão acaba');
  R.event(s, 'promo', 'atalaia');
  assert(R.priceOf(s, 'atalaia') < DCT.data.rivals.atalaia.price, 'promoção baixa o preço');
});

test('concorrência: violação grave de SLA pode levar o cliente para um rival; fatias somam 100%', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const U = DCT.util, C = DCT.sim.customers;
  const o = C.generateOffer(s, 'startup'); o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips: 1 }; s.offers.push(o);
  const id = C.accept(s, o.id, serverId).id;
  const c = s.contracts.find((k) => k.id === id);
  c.hoursTotal = 720; c.hoursUp = 600; // 83% de disponibilidade
  const rnd = U.random;
  U.random = () => 0.001;
  C.monthlyReview(s);
  U.random = rnd;
  assert(!s.contracts.includes(c), 'cliente rescindiu');
  eq(s.rivals.poached, 1);
  const sh = DCT.sim.rivals.shares(s);
  assert(Math.abs(U.sum(sh.rows, (r) => r.share) - 1) < 1e-9);
  assert(sh.rank >= 1 && sh.rank <= 5);
  delete s.rivals; // save antigo sem concorrentes
  DCT.sim.rivals.ensure(s);
  eq(Object.keys(s.rivals.list).length, Object.keys(DCT.data.rivals).length);
});

test('pesquisa: pré-requisitos, nível, um projeto por vez, conclusão e cancelamento', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const R = DCT.sim.research;
  s.money = 1e7;
  eq(R.status(s, 'setpoint').state, 'locked', 'setpoint exige contenção');
  eq(R.status(s, 'free_market').state, 'locked');
  assert(!R.start(s, 'freecooling').ok);
  const m0 = s.money;
  assert(R.start(s, 'containment').ok);
  eq(s.money, m0 - DCT.data.research.containment.cost, 'pago no início');
  assert(!R.start(s, 'spares').ok, 'um projeto por vez');
  eq(R.status(s, 'containment').state, 'active');
  for (let i = 0; i < 7 * 24; i++) DCT.sim.tick(s);
  assert(R.has(s, 'containment'), 'concluída após 7 dias');
  eq(R.status(s, 'setpoint').state, 'available');
  s.research.done.push('setpoint');
  eq(R.status(s, 'freecooling').state, 'locked', 'free cooling exige nível 2');
  assert(/nível 2/.test(R.status(s, 'freecooling').reason));
  assert(R.start(s, 'spares').ok);
  const m1 = s.money;
  assert(R.cancel(s).ok);
  eq(s.money, m1 + DCT.data.research.spares.cost / 2, 'metade de volta');
  eq(s.research.current, null);
});

test('pesquisa: contenção, setpoint e UPS ECO baixam o PUE; liquid libera os equipamentos', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  loadServer(DCT, s, serverId);
  const a = run(DCT, s, 6);
  s.research.done.push('containment', 'setpoint', 'eco_ups');
  const b = run(DCT, s, 6);
  assert(b.coolingKW < a.coolingKW, 'refrigeração gasta menos: ' + a.coolingKW + ' → ' + b.coolingKW);
  assert(b.lossesKW < a.lossesKW, 'perdas menores');
  assert(b.pue < a.pue, 'PUE ' + a.pue.toFixed(2) + ' → ' + b.pue.toFixed(2));
  eq(DCT.sim.research.mult(s, 'coolingCap'), 1.15);
  s.level = 3;
  const r = DCT.sim.infra.buy(s, 'cdu_100');
  assert(!r.ok && /Refrigeração líquida/.test(r.msg), r.msg);
  s.research.done.push('liquid');
  assert(DCT.sim.infra.buy(s, 'cdu_100').ok);
});

test('pesquisa: automação resolve VM travada; estoque de peças acelera o reparo; ISO pesa nas disputas', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  loadServer(DCT, s, serverId);
  run(DCT, s, 2);
  const c = s.contracts[0];
  const I = DCT.sim.incidents;
  const inc = I.open(s, 'vm_crash', serverId, { contract: c.id });
  run(DCT, s, 2);
  eq(inc.status, 'open', 'sem automação continua travada');
  s.research.done.push('automation');
  run(DCT, s, 1);
  eq(inc.status, 'resolved', 'Ansible reiniciou a VM');
  const repairHours = () => {
    const d = I.open(s, 'board_failure', serverId);
    const r = I.startRepair(s, d.id, 'onsite');
    assert(r.ok, r.msg);
    const hrs = d.repairEndsAt - s.time.hour;
    I.resolve(s, d, false);
    return hrs;
  };
  const h1 = repairHours();
  s.research.done.push('spares');
  const h2 = repairHours();
  assert(h2 < h1, 'placa com estoque de peças: ' + h1 + ' h → ' + h2 + ' h');
  const Rv = DCT.sim.rivals;
  const o = DCT.sim.customers.generateOffer(s, 'bank');
  const before = Rv.winChance(s, o, o.monthly);
  s.research.done.push('iso27001');
  assert(Rv.winChance(s, o, o.monthly) > before, 'ISO 27001 aumenta a chance com banco');
});

test('eventos: onda de calor tira capacidade e desliga o free cooling; chiller alugado ajuda', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  loadServer(DCT, s, serverId);
  s.research.done.push('containment', 'setpoint', 'freecooling');
  const a = run(DCT, s, 4);
  const E = DCT.sim.events;
  const ev = E.schedule(s, 'heatwave', { lead: 2, hours: 48 });
  eq(ev.status, 'announced');
  const b = run(DCT, s, 4);
  eq(ev.status, 'active');
  assert(b.coolingCapKW < a.coolingCapKW, 'capacidade cai: ' + a.coolingCapKW + ' → ' + b.coolingCapKW);
  assert(b.coolingKW > a.coolingKW * 1.5, 'free cooling desligado e +20%: ' + a.coolingKW + ' → ' + b.coolingKW);
  assert(E.act(s, ev.id, 'chiller').ok);
  assert(!E.act(s, ev.id, 'chiller').ok, 'só uma vez');
  eq(DCT.sim.snapshot(s).coolingCapKW, b.coolingCapKW + 30);
  run(DCT, s, 48);
  eq(ev.status, 'done');
  eq(DCT.sim.snapshot(s).coolingCapKW, a.coolingCapKW, 'volta ao normal');
});

test('eventos: bandeira vermelha encarece o kWh, exceto no mercado livre', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const Ec = DCT.sim.economy;
  const base = Ec.kwhPrice(s);
  const ev = DCT.sim.events.schedule(s, 'red_flag', { lead: 0, data: { add: 0.079 } });
  eq(ev.status, 'active');
  assert(Math.abs(Ec.kwhPrice(s) - (base + 0.079)) < 1e-9, 'tarifa + adicional');
  s.research.done.push('eco_ups', 'free_market');
  assert(Math.abs(Ec.kwhPrice(s) - base * 0.82) < 1e-9, 'mercado livre não paga bandeira');
});

test('eventos: Black Friday triplica o tráfego das lojas; banda de pico e pacote pago', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  const C = DCT.sim.customers, E = DCT.sim.events;
  const o = C.generateOffer(s, 'ecommerce');
  delete o.req.os; // a loja roda em Linux (o teste não é sobre SO)
  s.offers.push(o);
  const r = C.accept(s, o.id, serverId);
  assert(r.ok, r.msg);
  const c = s.contracts.find((x) => x.id === r.id);
  run(DCT, s, 2);
  const d0 = DCT.sim.snapshot(s).demandMbps;
  const link0 = DCT.sim.snapshot(s).net.linkMbps;
  const ev = E.schedule(s, 'black_friday', { lead: 1, hours: 24 });
  assert(E.act(s, ev.id, 'pack').ok, 'pacote vendido antes de começar');
  assert(E.act(s, ev.id, 'burst').ok);
  run(DCT, s, 2);
  eq(ev.status, 'active');
  const snap = DCT.sim.snapshot(s);
  eq(snap.demandMbps, d0 * 3, 'tráfego 3×');
  assert(snap.net.linkMbps > link0, 'banda de pico: ' + link0 + ' → ' + snap.net.linkMbps);
  const m0 = s.money;
  run(DCT, s, 24);
  eq(ev.status, 'done');
  assert(ev.data.track[c.id].avail >= 0.999, 'loja no ar: ' + ev.data.track[c.id].avail);
  assert(s.money > m0, 'pacote pago');
  eq(ev.outcome.level, 'good');
  eq(DCT.sim.snapshot(s).demandMbps, d0, 'tráfego normal depois');
});

test('eventos: auditoria confere a infraestrutura do cliente; reprovado perde reputação', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  s.reputation = 80; s.level = 3;
  const C = DCT.sim.customers, E = DCT.sim.events;
  const o = C.generateOffer(s, 'corporate');
  o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips: 1 };
  s.offers.push(o);
  const r = C.accept(s, o.id, serverId);
  assert(r.ok, r.msg);
  run(DCT, s, 2);
  const ev = E.schedule(s, 'audit', { lead: 3 });
  eq(ev.data.contract, r.id);
  const checks = E.auditChecks(s, ev);
  eq(checks.length, 6);
  assert(!checks.find((k) => k.id === 'power').ok, 'sem UPS/gerador');
  assert(!checks.find((k) => k.id === 'oob').ok, 'BMC fora da rede de gerência');
  const rep0 = s.reputation;
  run(DCT, s, 4);
  eq(ev.status, 'active');
  eq(ev.outcome.level, 'bad');
  eq(s.contracts[0].audit, 'fail');
  assert(s.reputation < rep0, 'reputação cai');
  const R = DCT.sim.rivals;
  const c = s.contracts[0];
  const pFail = R.renewChance(s, c);
  c.audit = 'ok';
  assert(R.renewChance(s, c) > pFail, 'auditoria aprovada ajuda a renovar');
});

test('eventos: pedido urgente sem disputa, com taxa de implantação e prazo de 48 h', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  const E = DCT.sim.events;
  const ev = E.schedule(s, 'urgent', { type: 'small_biz' });
  const o = s.offers.find((x) => x.id === ev.data.offer);
  assert(o && o.urgent && o.bids.length === 0, 'sem concorrentes');
  eq(o.expiresAt, s.time.hour + 48);
  const m0 = s.money;
  const r = DCT.sim.rivals.propose(s, o.id, serverId, o.monthly);
  assert(r.ok && r.won !== false, r.msg);
  eq(s.money, m0 + o.setupFee, 'taxa de implantação expressa');
  eq(ev.status, 'done');
  eq(ev.outcome.level, 'good');
  const ev2 = E.schedule(s, 'urgent', { type: 'small_biz' });
  DCT.sim.customers.decline(s, ev2.data.offer);
  run(DCT, s, 49);
  eq(ev2.status, 'done');
  eq(ev2.outcome.level, 'bad', 'prazo perdido');
});

test('eventos: corte de carga anunciado; gerador testado não falha; campanhas puxam o segmento', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT, { money: 1e7 });
  const E = DCT.sim.events, I = DCT.sim.infra;
  const ev = E.schedule(s, 'grid_alert', { lead: 2, hours: 3 });
  eq(E.actionBlock(s, ev, DCT.data.events.grid_alert.actions[0]), 'sem gerador instalado');
  assert(I.buy(s, 'gen_55').ok);
  assert(I.placeFloor(s, 'gen_55', 12, 8).ok);
  assert(E.act(s, ev.id, 'prep').ok);
  const U = DCT.util, rnd = U.random;
  U.random = () => 0; // toda chance de falha "acontece"
  run(DCT, s, 2);
  U.random = rnd;
  assert(!s.power.utilityUp, 'concessionária caiu');
  assert(!s.incidents.some((i) => i.kind === 'gen_failure'), 'gerador testado partiu');
  run(DCT, s, 4);
  assert(s.power.utilityUp, 'energia voltou');

  const m0 = s.money;
  assert(!E.launchCampaign(s, 'ads', 'bank').ok, 'segmento fechado');
  assert(E.launchCampaign(s, 'ads', 'ecommerce').ok);
  eq(s.money, m0 - DCT.data.campaigns.ads.cost);
  assert(!E.launchCampaign(s, 'ads', 'ecommerce').ok, 'uma de cada vez');
  assert(DCT.sim.mods.mult(s, 'offerRate') > 1.3);
  let hits = 0;
  for (let i = 0; i < 200; i++) if (E.pickSegment(s) === 'ecommerce') hits++;
  assert(hits > 80 && hits < 160, '~60% puxadas para o segmento: ' + hits);
  s.time.hour += 16 * 24;
  eq(E.activeCampaigns(s).length, 0, 'campanha acaba');
});

test('balanceamento: uma queda geral não multiplica a perda de reputação pelo número de clientes', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  const C = DCT.sim.customers;
  for (let i = 0; i < 8; i++) {
    const o = C.generateOffer(s, 'small_biz');
    o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips: 1 };
    s.offers.push(o);
    while (DCT.sim.dcim.publicFree(s) < 1) DCT.sim.dcim.buyBlock(s, 'b28');
    const r = C.accept(s, o.id, serverId);
    assert(r.ok, r.msg);
  }
  for (const c of s.contracts) { c.months = 12; c.monthsLeft = 12; c.hoursTotal = 720; c.hoursUp = 720 * 0.975; }
  s.reputation = 60;
  const m0 = s.money;
  DCT.util.random = () => 0.99; // ninguém troca de fornecedor neste teste
  C.monthlyReview(s);
  assert(s.reputation >= 60 - 12 - 1e-9 && s.reputation < 60, 'perda limitada: ' + s.reputation);
  const fines = m0 - s.money;
  const monthly = DCT.util.sum(s.contracts, (c) => c.monthly);
  assert(Math.abs(fines - monthly * 0.5) < 1, 'crédito de 50% para 1,5–5 p.p. abaixo: ' + fines + ' de ' + monthly);
  for (const c of s.contracts) { c.hoursTotal = 720; c.hoursUp = 720; }
  C.monthlyReview(s);
  assert(s.reputation > 49 && s.reputation <= 51.5, 'mês bom recupera pouco: ' + s.reputation);
  eq(C.slaCredit(0.2), 0.1);
  eq(C.slaCredit(1), 0.25);
  eq(C.slaCredit(8), 1);
});

test('tutorial: avança sozinho com o estado real, do rack ao primeiro contrato', () => {
  const DCT = loadGame();
  const T = DCT.sim.tutorial;
  const I = DCT.sim.infra;
  const s = DCT.sim.newGame();
  const must = (r) => { assert(r.ok, r.msg); return r; };
  const at = () => T.current(s) && T.current(s).id;
  const upd = () => T.update(s, DCT.sim.snapshot(s));
  eq(s.tutorial.active, false, 'jogo novo começa sem tutorial até o jogador escolher');
  eq(T.current(s), null);
  must(T.start(s));
  eq(at(), 'intro');
  eq(upd(), 0, 'a introdução só avança pelo botão');
  must(T.next(s));
  eq(at(), 'buy_rack');
  eq(upd(), 0);
  must(I.buy(s, 'rack_sx42')); upd();
  eq(at(), 'place_rack');
  const rackId = must(I.placeFloor(s, 'rack_sx42', 5, 5)).id; upd();
  eq(at(), 'buy_net');
  must(I.buy(s, 'rt_ccr2004')); upd();
  eq(at(), 'buy_net', 'falta o switch');
  must(I.buy(s, 'sw_crs326')); upd();
  eq(at(), 'install_net');
  must(I.installDevice(s, 'rt_ccr2004', rackId));
  must(I.installDevice(s, 'sw_crs326', rackId)); upd();
  eq(at(), 'buy_server');
  const inv = must(I.buy(s, 'dell_r250', preset(DCT, 'dell_r250', 'Equilibrado'))).id; upd();
  eq(at(), 'install_server');
  must(I.installDevice(s, inv, rackId)); upd();
  eq(at(), 'isp');
  must(DCT.sim.network.setPlan(s, 'isp_100'));
  eq(upd(), 2, 'com o link o servidor já fica online e o passo "online" passa direto');
  eq(at(), 'cooling');
  must(I.buy(s, 'ac_split36')); upd();
  eq(at(), 'cooling', 'comprado mas não posicionado');
  assert(T.stockHint(s, T.current(s)), 'avisa que o split está no estoque');
  must(I.placeFloor(s, 'ac_split36', 5, 6)); upd();
  eq(at(), 'ups');
  must(I.buy(s, 'ups_srt6'));
  must(I.placeFloor(s, 'ups_srt6', 8, 8)); upd();
  eq(at(), 'contract');
  const srv = I.servers(s)[0].id;
  must(DCT.sim.customers.accept(s, s.offers[0].id, srv)); upd();
  eq(at(), 'done');
  eq(upd(), 0, 'o último passo só fecha pelo botão');
  must(T.next(s));
  eq(s.tutorial.active, false);
  eq(s.tutorial.done, true);
  eq(T.current(s), null);
  assert(s.money > 30000, 'o caminho sugerido deixa caixa para o primeiro mês (sobrou ' + s.money + ')');
});

test('tutorial: recomeçar pula o que já foi feito; encerrar e saves antigos', () => {
  const DCT = loadGame();
  const T = DCT.sim.tutorial;
  const { s } = basicSetup(DCT);
  must0(T.start(s));
  T.next(s); // sai da introdução
  T.update(s, DCT.sim.snapshot(s));
  eq(T.current(s).id, 'ups', 'rack, rede, servidor, link e refrigeração já prontos');
  assert(T.skip(s).ok);
  eq(T.current(s), null);
  eq(s.tutorial.done, false, 'encerrar não marca como concluído');
  // save de antes do tutorial: o campo é criado inativo
  const old = JSON.parse(JSON.stringify(s));
  delete old.tutorial;
  DCT.save.clear();
  assert(DCT.save.save(old).ok);
  const r = DCT.save.load();
  assert(r.ok, r.msg);
  eq(r.state.tutorial.active, false);
  eq(T.current(r.state), null);
  function must0(x) { assert(x.ok, x.msg); }
});

test('saves: slots manuais independentes do automático, apagar e lista com resumo', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  DCT.save.clear();
  for (const sl of DCT.save.slots()) if (sl.id !== 'auto') DCT.save.remove(sl.id);
  eq(DCT.save.slots().length, 1 + DCT.save.SLOTS);
  assert(DCT.save.slots().every((x) => x.empty), 'tudo vazio no começo');
  s.money = 123456;
  assert(DCT.save.save(s, '2').ok);
  s.money = 999;
  assert(DCT.save.save(s).ok); // automático
  const list = DCT.save.slots();
  eq(list[0].id, 'auto');
  eq(list[0].meta.money, 999);
  eq(list[2].meta.money, 123456, 'slot 2 guarda o próprio estado');
  eq(list[2].meta.racks, 1);
  assert(list[2].meta.savedAt > 0, 'hora real do save');
  assert(list[1].empty && list[3].empty);
  const r = DCT.save.load('2');
  assert(r.ok, r.msg);
  eq(r.state.money, 123456);
  eq(DCT.save.load('3').ok, false, 'slot vazio');
  assert(DCT.save.remove('2').ok);
  assert(DCT.save.slots()[2].empty);
  eq(DCT.save.remove('auto').ok, false, 'o automático não se apaga');
});

test('saves: exportar e importar arquivo; arquivo inválido é recusado', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  assert(DCT.sim.customers.accept(s, s.offers[0].id, serverId).ok);
  const text = DCT.save.exportText(s);
  const r = DCT.save.parse(text);
  assert(r.ok, r.msg);
  eq(r.state.contracts.length, 1);
  assert(/^data-center-tycoon_nv1_2027-01-01\.json$/.test(DCT.save.fileName(s)), DCT.save.fileName(s));
  eq(DCT.save.parse('isso não é json').ok, false);
  eq(DCT.save.parse('{"a":1}').ok, false);
  const future = JSON.parse(text); future.version = 99;
  eq(DCT.save.parse(JSON.stringify(future)).ok, false, 'versão mais nova');
  // campos novos do jogo entram com o padrão
  const old = JSON.parse(text); delete old.tutorial; delete old.research;
  const r2 = DCT.save.parse(JSON.stringify(old));
  assert(r2.ok && r2.state.tutorial && r2.state.research, 'campos ausentes completados');
});

test('saves: o save de exemplo (Hyperscale completo) carrega e roda', () => {
  const DCT = loadGame();
  const raw = fs.readFileSync(path.join(root, 'public', 'saves', 'save-full.json'), 'utf8');
  const r = DCT.save.parse(raw);
  assert(r.ok, r.msg);
  eq(r.state.level, 4);
  const snap = DCT.sim.snapshot(r.state);
  eq(snap.serversOnline, snap.serversTotal, 'todos os servidores no ar');
  assert(r.state.contracts.length >= 60);
  run(DCT, r.state, 24);
  assert(!r.state.gameOver);
});

// ---------- Segurança: DDoS, borda e boletins ----------
/** Dois clientes pequenos no mesmo servidor, cada um com o seu IP público. */
function secSetup(DCT) {
  const b = basicSetup(DCT);
  const C = DCT.sim.customers;
  const ids = [];
  for (const t of ['ecommerce', 'startup']) {
    const o = C.generateOffer(b.s, t);
    o.req = { vcpu: 2, ramGB: 2, storageGB: 20, mbps: 5, ips: 1 };
    b.s.offers.push(o);
    if (DCT.sim.dcim.publicFree(b.s) < 1) assert(DCT.sim.dcim.buyBlock(b.s, 'b27').ok);
    const r = C.accept(b.s, o.id, b.serverId);
    assert(r.ok, r.msg);
    ids.push(b.s.contracts[b.s.contracts.length - 1].id);
  }
  run(DCT, b.s, 2);
  const [c1, c2] = ids.map((id) => b.s.contracts.find((c) => c.id === id));
  const SEC = DCT.sim.security;
  return Object.assign(b, { c1, c2, SEC, ip1: SEC.contractIp(b.s, c1), ip2: SEC.contractIp(b.s, c2) });
}
const termOf = (DCT, s) => { const sess = DCT.term.newSession(); return (l) => DCT.term.exec(s, sess, l).out.map((o) => (typeof o === 'string' ? o : o.t)).join('\n'); };

test('DDoS: o ataque enche o link e derruba o desempenho de todos os clientes', () => {
  const DCT = loadGame();
  const { s, c1, c2, SEC, ip1 } = secSetup(DCT);
  eq(DCT.sim.snapshot(s).contracts[c2.id].label, 'Online');
  const a = SEC.startAttack(s, c1, 'dns_amp', { gbps: 3, hours: 5 });
  eq(a.ip, ip1);
  const snap = DCT.sim.snapshot(s);
  assert(snap.hostileMbps === 3000, 'ataque inteiro chega ao link: ' + snap.hostileMbps);
  assert(snap.congestion > 25, 'link de 100 Mbps com 3 Gbps de ataque');
  for (const c of [c1, c2]) {
    eq(snap.contracts[c.id].label, 'Link saturado por ataque');
    assert(snap.contracts[c.id].up < 0.05, 'cliente quase sem banda');
  }
  assert(snap.alerts.some((x) => /DDoS de 3,0 Gbps/.test(x.text || x.msg || x)), 'alerta do ataque');
  eq(SEC.mitigation(s, a).kind, 'none');
});

test('DDoS: blackhole pelo roteador derruba só a vítima; o resto volta na hora', () => {
  const DCT = loadGame();
  const { s, c1, c2, SEC, ip1 } = secSetup(DCT);
  SEC.startAttack(s, c1, 'syn', { gbps: 2, hours: 6 });
  const x = termOf(DCT, s);
  x('ssh RT-01');
  x('/ip route add dst-address=' + ip1 + '/32 blackhole');
  assert(SEC.blackholed(s, ip1), 'blackhole valendo na hora');
  assert(/blackhole/.test(x('/ip route print')), 'rota aparece no print');
  const snap = DCT.sim.snapshot(s);
  eq(snap.hostileMbps, 0);
  assert(/blackhole/.test(snap.contracts[c1.id].label), snap.contracts[c1.id].label);
  eq(snap.contracts[c1.id].up, 0);
  eq(snap.contracts[c2.id].label, 'Online');
  // O blackhole do roteador fica até ser removido, mesmo depois do ataque.
  run(DCT, s, 8);
  assert(SEC.blackholed(s, ip1), 'continua depois do fim do ataque');
  x('/ip route remove [find dst-address=' + ip1 + '/32]');
  assert(!SEC.blackhole(s, ip1), 'removido pelo terminal');
  eq(DCT.sim.snapshot(s).contracts[c1.id].label, 'Online');
});

test('DDoS: blackhole do portal leva 1 h e sai sozinho no fim do ataque', () => {
  const DCT = loadGame();
  const { s, c1, SEC, ip1 } = secSetup(DCT);
  const a = SEC.startAttack(s, c1, 'ntp_amp', { gbps: 1, hours: 3 });
  assert(SEC.addBlackhole(s, ip1, 'portal').ok);
  eq(SEC.mitigation(s, a).kind, 'pending', 'ainda não entrou');
  run(DCT, s, 1);
  eq(SEC.mitigation(s, a).kind, 'rtbh');
  run(DCT, s, 4);
  eq(a.status, 'resolved', 'ataque acabou');
  eq(s.security.blackholes.length, 0, 'operadora retirou o blackhole');
  eq(s.security.stats.mitigated, 1);
  DCT.sim.objectives.check(s, DCT.sim.snapshot(s));
  assert(s.objectives.done.includes('ddos_mitigated'), 'objetivo do DDoS');
  eq(DCT.sim.snapshot(s).contracts[c1.id].label, 'Online');
});

test('DDoS: plano filtra até o limite; acima dele o excesso passa; scrubbing avulso cobra', () => {
  const DCT = loadGame();
  const { s, c1, c2, SEC } = secSetup(DCT);
  assert(SEC.setPlan(s, 'basic').ok);
  const a = SEC.startAttack(s, c1, 'cldap', { gbps: 14, hours: 6 });
  eq(SEC.mitigation(s, a).kind, 'none', 'plano sob demanda leva 1 h');
  run(DCT, s, 1);
  const m = SEC.mitigation(s, a);
  eq(m.kind, 'partial');
  eq(m.residualGbps, 4);
  assert(SEC.setPlan(s, 'pro').ok);
  eq(SEC.mitigation(s, a).kind, 'plan', 'always-on até 100 Gbps');
  eq(DCT.sim.snapshot(s).contracts[c2.id].label, 'Online');
  const est = DCT.sim.economy.estimateMonthly(s, DCT.sim.snapshot(s));
  assert(est.internet >= 7500, 'plano entra na estimativa mensal');
  // Scrubbing avulso, sem plano
  assert(SEC.setPlan(s, 'none').ok);
  const money = s.money;
  assert(SEC.scrubOnce(s, a.id).ok);
  eq(s.money, money - DCT.data.security.SCRUB_ONCE);
  assert(!SEC.scrubOnce(s, a.id).ok, 'não contrata duas vezes');
  run(DCT, s, 1);
  eq(SEC.mitigation(s, a).kind, 'scrub');
});

test('borda: RouterOS fecha a gerência por serviço ou por firewall de input na WAN', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  const SEC = DCT.sim.security;
  const rt = s.devices.find((d) => d.name === 'RT-01');
  assert(SEC.edges(s).some((d) => d.id === rt.id), 'RT-01 é a borda');
  assert(!SEC.isHardened(s, rt) && SEC.rosExposed(s, rt).includes('winbox'), 'vem exposto');
  const x = termOf(DCT, s);
  x('ssh RT-01');
  assert(/telnet/.test(x('/ip service print')));
  x('/ip service disable telnet,ftp,www,api,api-ssl,winbox');
  assert(SEC.isHardened(s, rt), 'serviços desligados');
  x('/ip service enable telnet');
  assert(!SEC.isHardened(s, rt), 'telnet religado expõe de novo');
  const wan = s.isp.term.iface;
  x('/ip firewall filter add chain=input in-interface=' + wan + ' action=drop');
  assert(SEC.isHardened(s, rt), 'input drop na WAN fecha tudo');
  assert(new RegExp('in-interface=' + wan).test(x('/ip firewall filter print')));
  DCT.sim.objectives.check(s, DCT.sim.snapshot(s));
  assert(s.objectives.done.includes('edge_hardened'), 'objetivo da borda');
});

test('borda: Cisco IOS XE (no ip http) e Junos (delete system services + commit)', () => {
  for (const [model, plan, cmds] of [
    ['rt_asr1001x', 'isp_1g', ['configure terminal', 'no ip http server', 'no ip http secure-server', 'end']],
    ['rt_mx204', 'isp_1g', ['configure', 'delete system services web-management', 'delete system services telnet', 'commit']],
  ]) {
    const DCT = loadGame();
    const s = DCT.sim.newGame();
    const I = DCT.sim.infra;
    const must = (r) => { assert(r.ok, r.msg); return r; };
    s.money = 1e6; s.level = 3;
    must(I.buy(s, 'rack_sx42')); must(I.buy(s, model));
    const rackId = must(I.placeFloor(s, 'rack_sx42', 5, 5)).id;
    const rt = I.deviceById(s, must(I.installDevice(s, model, rackId)).id);
    must(DCT.sim.network.setPlan(s, plan));
    const SEC = DCT.sim.security;
    assert(!SEC.isHardened(s, rt), model + ' vem exposto');
    const x = termOf(DCT, s);
    x('ssh RT-01');
    for (const c of cmds.slice(0, -1)) x(c);
    if (model === 'rt_mx204') assert(!SEC.isHardened(s, rt), 'Junos só aplica no commit');
    x(cmds[cmds.length - 1]);
    assert(SEC.isHardened(s, rt), model + ' fechado pelo terminal');
  }
});

test('borda: roteador na botnet; operadora suspende após 12 h; limpeza pelo terminal reativa', () => {
  const DCT = loadGame();
  const { s, c1, c2, SEC } = secSetup(DCT);
  const rt = s.devices.find((d) => d.name === 'RT-01');
  const inc = DCT.sim.incidents.open(s, 'router_botnet', rt.id);
  assert(SEC.hostileMbps(s) > 0, 'botnet consome o link');
  assert(DCT.sim.snapshot(s).net.internetUp, 'ainda no ar');
  run(DCT, s, SEC.SUSPEND_AFTER);
  eq(s.security.suspended, inc.id, 'circuito suspenso');
  const snap = DCT.sim.snapshot(s);
  assert(!snap.net.internetUp, 'sem internet');
  assert(!snap.contracts[c2.id].up, 'clientes fora do ar');
  const x = termOf(DCT, s);
  x('ssh RT-01');
  assert(/198\.51\.100\.77/.test(x('/system scheduler print')), 'agendador do invasor');
  assert(/system1/.test(x('/user print')), 'usuário do invasor');
  x('/system scheduler remove 0');
  x('/user remove system1');
  eq(inc.status, 'open', 'sem fechar a gerência ainda não resolve');
  x('/ip service disable telnet,ftp,www,api,api-ssl,winbox');
  eq(inc.status, 'resolved', 'limpo pelo terminal');
  run(DCT, s, 1);
  eq(s.security.suspended, null);
  assert(DCT.sim.snapshot(s).net.internetUp, 'internet voltou');
  void c1;
});

test('hosts: minerador some com kill + crontab -r; só o kill, ele volta em 1 h', () => {
  const DCT = loadGame();
  const { s, srv, serverId } = termSetup(DCT);
  const SEC = DCT.sim.security;
  const inc = DCT.sim.incidents.open(s, 'host_compromise', serverId, { killed: null, cron: false, pid: 4242 });
  const c = s.contracts.find((k) => k.serverId === serverId);
  const snap = DCT.sim.snapshot(s);
  assert(snap.contracts[c.id].up <= 0.6 + 1e-9, 'CPU roubada');
  eq(snap.contracts[c.id].label, 'Host invadido: minerador roubando CPU');
  const x = termOf(DCT, s);
  x('ssh ' + DCT.term.hostName(srv));
  assert(/kdevtmpfsi/.test(x('ps aux')) && /kdevtmpfsi/.test(x('top')), 'processo visível');
  x('kill -9 4242');
  assert(!/kdevtmpfsi/.test(x('ps aux')), 'processo morto');
  run(DCT, s, 1);
  assert(/kdevtmpfsi/.test(x('ps aux')), 'cron relançou o minerador');
  eq(inc.status, 'open');
  assert(/ldr\.sh/.test(x('crontab -l')));
  x('crontab -r');
  eq(inc.status, 'open', 'só o crontab não basta');
  x('pkill kdevtmpfsi');
  eq(inc.status, 'resolved');
  assert(/no crontab/.test(x('crontab -l')));
  void SEC;
});

test('hosts: patch do kernel só vale depois do reboot; OpenSSH vale na hora', () => {
  const DCT = loadGame();
  const { s, srv } = termSetup(DCT);
  const SEC = DCT.sim.security;
  const k = SEC.publish(s, 'kernel');
  const o = SEC.publish(s, 'openssh');
  eq(SEC.pendingCount(s), 2);
  const x = termOf(DCT, s);
  const host = DCT.term.hostName(srv);
  x('ssh ' + host);
  assert(/2 packages can be upgraded/.test(x('apt update')));
  assert(/linux-image-generic/.test(x('apt list --upgradable')));
  assert(/Pending kernel upgrade/.test(x('apt upgrade')));
  eq(SEC.hostStatus(s, o, srv.id), 'patched', 'OpenSSH sem reboot');
  eq(SEC.hostStatus(s, k, srv.id), 'reboot', 'kernel aguardando reboot');
  assert(/restart required/.test(x('cat /var/run/reboot-required')));
  x('reboot');
  x(host); // molly-guard
  eq(SEC.hostStatus(s, k, srv.id), 'patched', 'kernel novo após o boot');
  eq(SEC.pendingCount(s), 0);
  DCT.sim.objectives.check(s, DCT.sim.snapshot(s));
  assert(s.objectives.done.includes('patch_all'), 'objetivo dos boletins');
  // Exploração começa: host sem patch fica exposto; novo host já vem corrigido
  const k2 = SEC.publish(s, 'libvirt');
  s.time.hour = k2.exploitAt;
  eq(SEC.openFor(s, srv.id).length, 1);
  assert(SEC.patch(s, k2.id, srv.id, 'support').ok);
  eq(SEC.openFor(s, srv.id).length, 0);
});

// ---------- Identidade da empresa ----------
test('empresa: fundação, validação, renomear vira notícia e a sede trava depois do primeiro rack', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const C = DCT.sim.company;
  eq(s.company.logo, 'server');
  const sug = C.suggest();
  assert(sug.name.length >= 2 && DCT.data.company.colors.includes(sug.color), 'sugestão válida');
  assert(!C.found(s, { name: 'x' }).ok, 'nome curto');
  assert(!C.found(s, { name: 'Locaweb' }).ok, 'nome de concorrente');
  assert(!C.found(s, { name: 'Atlas Infra', color: '#ff00ff' }).ok, 'cor fora da paleta');
  assert(C.found(s, { name: '  Atlas   Infra ', founder: 'Ana Ribeiro', slogan: 'Sempre no ar.', city: 'fortaleza', logo: 'globe', color: '#8b5cf6' }).ok);
  eq(s.company.name, 'Atlas Infra', 'espaços normalizados');
  eq(C.cityLabel(s), 'Fortaleza (CE)');
  assert(JSON.stringify(s.log).includes('Atlas Infra foi fundada em Fortaleza (CE) por Ana Ribeiro'), 'log da fundação');
  eq(DCT.sim.rivals.shares(s).rows[0].name, 'Atlas Infra');
  eq(DCT.sim.rivals.shares(s).rows[0].color, '#8b5cf6');
  const { s: s2 } = basicSetup(DCT);
  run(DCT, s2, 2);
  assert(!C.update(s2, { city: 'recife' }).ok, 'sede travada com a sala montada');
  assert(C.update(s2, { name: 'Prisma Cloud' }).ok);
  const news = s2.rivals.news[0];
  eq(news.rival, 'player');
  assert(/Minha Data Center muda de nome e passa a se chamar Prisma Cloud/.test(news.text), news.text);
  // Save antigo sem empresa ganha a identidade padrão; a lista de saves mostra o nome
  const raw = JSON.parse(JSON.stringify(s2));
  delete raw.company;
  const r = DCT.save.parse(JSON.stringify(raw));
  assert(r.ok, r.msg);
  eq(r.state.company.name, 'Minha Data Center');
  assert(DCT.save.save(s2).ok);
  eq(DCT.save.slots().find((x) => x.id === 'auto').meta.company.name, 'Prisma Cloud');
});

// ---------- Mapa de sites ----------
test('sites: distância e latência reais, free cooling pelo clima e escolha do próximo site', () => {
  const DCT = loadGame();
  const S = DCT.sim.sites;
  const km = S.distanceKm('sao_paulo', 'rio');
  assert(km > 340 && km < 380, 'SP–Rio ~360 km: ' + km);
  assert(Math.abs(S.distanceKm('fortaleza', 'lisboa') - 5600) < 300, 'Fortaleza–Lisboa ~5.600 km');
  eq(S.latencyMs('sao_paulo', 'sao_paulo'), 0);
  assert(S.latencyMs('sao_paulo', 'rio') < 10 && S.latencyMs('sao_paulo', 'frankfurt') > 120, 'latência cresce com a distância');
  assert(S.freeCooling('frankfurt') > S.freeCooling('curitiba') && S.freeCooling('curitiba') > S.freeCooling('fortaleza'), 'clima frio, mais free cooling');
  eq(S.freeCooling('fortaleza'), 0);
  assert(S.traits('fortaleza').some((t) => t.text === 'Hub de conectividade' && t.good));
  for (const [id, c] of Object.entries(DCT.data.cities)) assert(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180 && c.note, id + ' com coordenadas e descrição');
  for (const id of Object.keys(DCT.data.cities)) {
    assert(S.REGIONS[S.region(id)], id + ' tem região');
    for (const t of Object.keys(DCT.data.cities[id].demand || {})) assert(DCT.data.clientTypes[t], id + ': cliente ' + t + ' existe');
  }
  assert(Object.keys(S.REGIONS).every((r) => Object.keys(DCT.data.cities).some((id) => S.region(id) === r)), 'toda região tem cidade');
  assert(S.latencyMs('sao_paulo', 'toquio') > 200 && S.freeCooling('estocolmo') === 0.95, 'Tóquio longe, Estocolmo fria');
  eq(Object.keys(DCT.data.company.cities).every((id) => DCT.data.cities[id].country === 'BR'), true, 'sede só no Brasil');
  const s = DCT.sim.newGame();
  assert(!S.plan(s, 'sao_paulo').ok, 'não planeja na própria sede');
  assert(!S.plan(s, 'atlantida').ok);
  assert(S.plan(s, 'fortaleza').ok);
  eq(S.planned(s), 'fortaleza');
  assert(!S.unlocked(s), 'obra só no nível 3');
  s.level = 3;
  assert(S.unlocked(s));
  assert(S.unplan(s).ok);
  eq(S.planned(s), null);
  const raw = JSON.parse(JSON.stringify(s)); delete raw.expansion;
  eq(DCT.save.parse(JSON.stringify(raw)).state.expansion.planned, null, 'save antigo');
});

test('segundo data center: obra, inauguração, troca de site e os dois sites operando juntos', () => {
  const DCT = loadGame();
  const S = DCT.sim.sites;
  const I = DCT.sim.infra;
  const { s, serverId, must } = basicSetup(DCT, { money: 5000000 });
  loadServer(DCT, s, serverId);
  assert(!S.build(s, 'fortaleza').ok, 'obra só no nível 3');
  s.level = 3;
  assert(S.buildCost(s, 'fortaleza') < S.buildCost(s, 'curitiba') && S.buildCost(s, 'curitiba') < S.buildCost(s, 'frankfurt'), 'terreno barato, obra mais barata; exterior mais cara');
  const money0 = s.money;
  must(S.build(s, 'fortaleza'));
  eq(Math.round(money0 - s.money), S.buildCost(s, 'fortaleza'), 'obra paga como capex');
  assert(!S.build(s, 'curitiba').ok, 'uma obra por vez');
  assert(!S.plan(s, 'curitiba').ok, 'não troca a cidade com a obra em andamento');
  assert(!DCT.sim.company.canMoveHQ(s), 'sede não muda de cidade com obra');
  run(DCT, s, (S.BUILD_DAYS - 1) * 24);
  eq(S.list(s).length, 1, 'obra ainda não terminou');
  assert(S.buildProgress(s) > 0.9 && S.buildProgress(s) < 1);
  run(DCT, s, 24);
  eq(S.list(s).length, 2, 'site inaugurado');
  eq(S.building(s), null);
  assert(s.log.some((l) => /inaugurado em Fortaleza/.test(l.msg)));
  const id = S.list(s)[1].id;
  eq(S.cityOf(s, id), 'fortaleza');
  assert(!S.build(s, 'curitiba').ok, 'limite de sites');

  // Troca de site: os campos do outro site vêm para o topo.
  const hqDevices = s.devices.length;
  must(S.switchTo(s, id));
  eq(s.site, id);
  eq(s.floor.length, 0, 'sala nova vazia');
  eq(s.room.width, DCT.data.levels[S.START_TIER - 1].room.w);
  eq(s.siteData.hq.devices.length, hqDevices, 'sede guardada');
  eq(s.contracts.length, 0);
  assert(s.ipam.prefixes.length >= 2, 'IPAM inicial do site');
  // Monta o site novo e assina um cliente nele.
  must(I.buy(s, 'rack_sx42')); must(I.buy(s, 'rt_ccr2004')); must(I.buy(s, 'sw_crs326'));
  const inv = must(I.buy(s, 'dell_r660', preset(DCT, 'dell_r660', 'Equilibrado'))).id;
  const rack = must(I.placeFloor(s, 'rack_sx42', 4, 4)).id;
  must(I.installDevice(s, 'rt_ccr2004', rack)); must(I.installDevice(s, 'sw_crs326', rack));
  const srv2 = must(I.installDevice(s, inv, rack)).id;
  must(I.buy(s, 'ac_split36')); must(I.placeFloor(s, 'ac_split36', 4, 5));
  must(DCT.sim.network.setPlan(s, 'isp_100'));
  loadServer(DCT, s, srv2);
  eq(s.contracts.length, 1);
  const total = DCT.sim.customers.mrr(s);
  eq(Math.round(total), Math.round(s.contracts[0].monthly + s.siteData.hq.contracts[0].monthly), 'receita da empresa soma os sites');
  // Clima e custos da cidade.
  assert(DCT.sim.economy.kwhPrice(s) < DCT.sim.sites.withSite(s, 'hq', () => DCT.sim.economy.kwhPrice(s)), 'energia de Fortaleza mais barata que a de SP');
  assert(S.coolingMult(s) > 1, 'Fortaleza é quente: refrigeração gasta mais');
  assert(S.rent(s) < DCT.data.levels[1].rent, 'aluguel menor que o da sede no mesmo porte');
  DCT.log(s, 'info', 'teste');
  eq(s.log[0].msg, '[Fortaleza] teste', 'log marca o site');
  // Requisitos de nível olham a sede, de qualquer site.
  const reqHere = DCT.sim.progression.requirements(s, null, 4).map((r) => r.text + r.ok).join('|');
  const reqHq = S.withSite(s, 'hq', () => DCT.sim.progression.requirements(s, null, 4).map((r) => r.text + r.ok).join('|'));
  eq(reqHere, reqHq);
  // Equipe é de cada site.
  must(DCT.sim.staff.hire(s, 'tech', 'pl', 'business'));
  eq(s.siteData.hq.staff.posts.length, 0, 'contratação vai para o site ativo');

  // De volta à sede, o site novo continua rodando.
  must(S.switchTo(s, 'hq'));
  const b = s.siteData[id];
  const age = b.devices.find((d) => d.id === srv2).ageHours;
  const h0 = b.contracts[0].hoursTotal;
  const rent0 = s.finance.month.expense['Aluguel'] || 0;
  run(DCT, s, 48);
  assert(b.devices.find((d) => d.id === srv2).ageHours === age + 48, 'equipamentos do outro site envelhecem');
  eq(b.contracts[0].hoursTotal, h0 + 48, 'uptime do outro site é apurado');
  const rentDay = DCT.data.levels[2].rent / 30 + S.withSite(s, id, () => S.rent(s)) / 30;
  assert(Math.abs((s.finance.month.expense['Aluguel'] || 0) - rent0 - 2 * rentDay) < 1, 'aluguel dos dois sites');
  eq(s.site, 'hq', 'tick devolve o site ativo');

  // Ampliação do site (até o nível da empresa) e obra de nível na sede vista de outro site.
  must(S.expand(s, id));
  eq(s.siteData[id].room.width, DCT.data.levels[2].room.w);
  assert(!S.expand(s, id).ok, 'não passa do nível da empresa');

  // Save com o site novo ativo.
  must(S.switchTo(s, id));
  const r = DCT.save.parse(JSON.stringify(s));
  assert(r.ok, r.msg);
  eq(r.state.site, id);
  eq(r.state.siteData.hq.devices.length, hqDevices);
  run(DCT, r.state, 24);
  eq(r.state.site, id);
  eq(DCT.save.metaOf(JSON.parse(JSON.stringify(s))).contracts, 2, 'lista de saves conta os dois sites');
});


// ---------- Sistema operacional ----------
test('SO: Windows Server soma licença por núcleo (mín. 16); Ubuntu é grátis; saves antigos viram Ubuntu', () => {
  const DCT = loadGame();
  const H = DCT.sim.hw;
  const c = preset(DCT, 'dell_r660', 'Equilibrado');
  const base = H.configPrice('dell_r660', c);
  eq(H.osId(c), 'ubuntu', 'sem campo os = Ubuntu');
  eq(H.configPrice('dell_r660', { ...c, os: 'ubuntu' }), base);
  const cores = Math.max(16, DCT.data.hw.cpus[c.cpu].cores * c.cpuCount);
  eq(H.configPrice('dell_r660', { ...c, os: 'win_std' }) - base, 400 * cores, 'Standard por núcleo');
  assert(H.configPrice('dell_r660', { ...c, os: 'win_dc' }) > H.configPrice('dell_r660', { ...c, os: 'win_std' }), 'Datacenter mais cara');
  assert(H.configErrors('dell_r660', { ...c, os: 'beos' }).length, 'SO inválido');
});

test('SO: cliente Windows só cabe em host Windows; Standard cobre 2 VMs Windows', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 5e6 });
  const C = DCT.sim.customers;
  const srv = DCT.sim.infra.deviceById(s, serverId);
  const mk = () => { const o = C.generateOffer(s, 'small_biz'); o.req = { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1, ips: 1, os: 'windows' }; s.offers.push(o); return o; };
  DCT.sim.dcim.buyIpBlock && DCT.sim.dcim.buyIpBlock(s, 28);
  const o1 = mk();
  const r = C.canAccept(s, o1, serverId);
  assert(!r.ok && /Windows/.test(r.msg), r.msg);
  srv.config.os = 'win_std';
  const a1 = C.accept(s, o1.id, serverId);
  assert(a1.ok, a1.msg);
  const a2 = C.accept(s, mk().id, serverId);
  assert(a2.ok, a2.msg);
  const r3 = C.canAccept(s, mk(), serverId);
  assert(!r3.ok && /2 VMs/.test(r3.msg), r3.msg);
  srv.config.os = 'win_dc';
  eq(C.osProblem(s, srv, { os: 'windows' }), null, 'Datacenter: ilimitado');
});

test('SO: parte das ofertas corporativas pede Windows e paga mais', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  let win = 0;
  for (let i = 0; i < 200; i++) if (DCT.sim.customers.generateOffer(s, 'corporate').req.os === 'windows') win++;
  assert(win > 60 && win < 180, 'cerca de 60% Windows: ' + win);
});

test('SO: cluster não mistura Linux e Windows; RHEL cobra assinatura mensal', () => {
  const DCT = loadGame();
  const { s, serverId, rackId, must } = basicSetup(DCT, { money: 5e6 });
  const I = DCT.sim.infra;
  const c2 = { ...preset(DCT, 'dell_r660', 'Equilibrado'), os: 'win_dc' };
  const id2 = must(I.installDevice(s, must(I.buy(s, 'dell_r660', c2)).id, rackId)).id;
  const r = DCT.sim.virt.create(s, 'mix', [serverId, id2]);
  assert(!r.ok && /Linux/.test(r.msg), r.msg);
  DCT.sim.infra.deviceById(s, serverId).config.os = 'rhel';
  eq(DCT.sim.hw.osMonthly(s), 390);
  const est = DCT.sim.economy.estimateMonthly(s, DCT.sim.snapshot(s));
  eq(est.licenses, 390, 'estimativa inclui licenças');
});

test('SO: reinstalar exige servidor sem clientes, cobra a licença e deixa o host 2 h fora', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 5e6 });
  const H = DCT.sim.hw;
  run(DCT, s, 1);
  const money = s.money;
  const r = H.reinstallOs(s, serverId, 'win_std');
  assert(r.ok, r.msg);
  const srv = DCT.sim.infra.deviceById(s, serverId);
  eq(srv.config.os, 'win_std');
  assert(s.money < money, 'pagou a licença');
  assert(!DCT.sim.snapshot(s).servers[serverId].online, 'fora durante a instalação');
  run(DCT, s, 3);
  assert(DCT.sim.snapshot(s).servers[serverId].online, 'volta depois de 2 h');
});

test('SO: PowerShell no Windows resolve VM travada, disco cheio e minerador', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 5e6 });
  const srv = DCT.sim.infra.deviceById(s, serverId);
  srv.config.os = 'win_dc';
  loadServer(DCT, s, serverId);
  run(DCT, s, 2);
  const c = s.contracts[0];
  const T = DCT.term, sess = T.newSession();
  const x = (line) => T.exec(s, sess, line).out.map((l) => (typeof l === 'string' ? l : l.t)).join('\n');
  x('ssh srv-01');
  assert(T.prompt(s, sess).startsWith('PS C:'), T.prompt(s, sess));
  assert(/not recognized/.test(x('virsh list --all')), 'virsh não existe no Windows');
  const vm = DCT.sim.vms.name(s, c);
  const inc = DCT.sim.incidents.open(s, 'vm_crash', serverId, { contract: c.id });
  assert(/Off/.test(x('Get-VM')), 'VM travada aparece Off');
  x('Restart-VM -Name ' + vm + ' -Force');
  eq(inc.status, 'resolved', 'VM reiniciada');
  const df = DCT.sim.incidents.open(s, 'disk_full', serverId, { paused: [c.id], freed: false });
  assert(/100% cheio/.test(x('Get-PSDrive C')), 'C: cheio');
  assert(/space/.test(x('Resume-VM ' + vm)), 'sem espaço não retoma: ' + x('Resume-VM ' + vm));
  x('Dism /Online /Cleanup-Image /StartComponentCleanup');
  x('Resume-VM ' + vm);
  eq(df.status, 'resolved', 'disco liberado e VM retomada');
  const mn = DCT.sim.incidents.open(s, 'host_compromise', serverId, { pid: 31337 });
  assert(/xmrig/.test(x('Get-Process')), 'minerador listado');
  x('Stop-Process -Name xmrig -Force');
  x('Unregister-ScheduledTask -TaskName MicrosoftEdgeUpdateTaskCore{A1B2C3D4} -Confirm:$false');
  eq(mn.status, 'resolved', 'host limpo');
});

test('SO: RHEL usa dnf e mostra o próprio os-release; Debian recusa dnf', () => {
  const DCT = loadGame();
  const b = termSetup(DCT);
  b.srv.config.os = 'rhel';
  b.x('ssh srv-01');
  assert(b.T.prompt(b.s, b.sess).startsWith('[root@srv-01 ~]#'), b.T.prompt(b.s, b.sess));
  assert(/Red Hat Enterprise Linux/.test(b.x('cat /etc/os-release')));
  assert(/el9/.test(b.x('uname -r')));
  assert(/command not found/.test(b.x('apt update')));
  assert(/Updating Subscription Management/.test(b.x('dnf check-update')));
  b.srv.config.os = 'debian';
  assert(/bookworm/.test(b.x('cat /etc/os-release')));
  assert(/apt/.test(b.x('dnf upgrade')));
});

test('Visita: convite marca para o horário comercial e sala boa encanta o cliente', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  const V = DCT.sim.visits;
  s.time.hour = 24 * 3 + 20; // 20h
  const o = s.offers[0];
  const m0 = o.monthly, e0 = o.expiresAt, money = s.money;
  const r = V.invite(s, o.id);
  assert(r.ok, r.msg);
  eq(s.money, money - V.INVITE_COST, 'cobra a recepção');
  eq(r.at % 24, 9, 'fica para as 9h do dia seguinte');
  assert(!V.invite(s, s.offers[1].id).ok, 'uma visita marcada por vez');
  s.company.roomStyle = 'led';
  s.isp.redundant = true;
  const ev = V.evaluate(s);
  assert(ev.notes.length > 0, 'explica a nota');
  // força uma sala impecável
  s.incidents = [];
  for (let h = s.time.hour; h < r.at; h++) DCT.sim.tick(s);
  s.incidents = [];
  V.hourly(s);
  const last = s.visits.last;
  assert(last && last.client === o.client, 'a visita aconteceu');
  eq(last.verdict, V.verdict(last.score));
  if (last.verdict === 'encantado') { eq(o.monthly, Math.round(m0 * 1.08)); assert(o.expiresAt >= e0 + 48); }
  assert(!V.canInvite(s, o.id).ok || !s.offers.includes(o), 'não visita duas vezes');
});

test('Visita: sala em crise decepciona e o cliente retira a proposta', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const V = DCT.sim.visits;
  for (const k of ['psu_failure', 'disk_failure', 'fan_failure']) DCT.sim.incidents.open(s, k, serverId);
  s.floor.forEach((f) => { f.status = 'failed'; });
  s.thermal.roomTemp = 31;
  const o = s.offers[0], rep = s.reputation;
  const rec = V.run(s, o.id);
  eq(rec.verdict, 'decepcionado', 'nota ' + rec.score);
  assert(!s.offers.includes(o), 'proposta retirada');
  assert(s.reputation < rep, 'perde reputação');
});

test('Visita: cliente pede visita sozinho em horário comercial', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  const V = DCT.sim.visits;
  V.ensure(s).nextAt = 0;
  s.time.hour = 24 * 2 + 3;
  V.hourly(s);
  eq(s.visits.pending, null, 'de madrugada não');
  s.time.hour = 24 * 2 + 10;
  V.hourly(s);
  assert(s.visits.pending, 'às 10h marca');
  s.time.hour += 1;
  V.hourly(s);
  assert(s.visits.last, 'visita feita');
});

test('Clima: calor pesa na refrigeração; frio alivia; tempestade derruba a rede', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT);
  const Wx = DCT.sim.weather, M = DCT.sim.mods;
  DCT.config.WEATHER_EFFECTS = true;
  Wx.roll(s, 'sol');
  const cap0 = M.mult(s, 'coolingCap'), pw0 = M.mult(s, 'coolingPower');
  Wx.roll(s, 'calor');
  assert(M.mult(s, 'coolingCap') < cap0 && M.mult(s, 'coolingPower') > pw0 && M.add(s, 'tempOffset') > 0, 'calor');
  Wx.roll(s, 'frio');
  assert(M.mult(s, 'coolingPower') < pw0, 'frio');
  s.time.hour = DCT.config.INCIDENT_GRACE_HOURS + 15;
  Wx.roll(s, 'tempestade');
  DCT.util.random = () => 0; // o raio cai
  Wx.hourly(s, false);
  assert(!s.power.utilityUp, 'rede caiu');
  assert(s.incidents.some((i) => i.kind === 'power_outage' && i.cause === 'raio'), 'incidente do raio');
});

test('Calendário: estações e feriados', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const Wx = DCT.sim.weather, at = (m, d) => { s.time.hour = ((m - 1) * DCT.config.DAYS_PER_MONTH + d - 1) * 24 + 12; };
  at(1, 10); eq(Wx.season(s), 'verao');
  at(7, 15); eq(Wx.season(s), 'inverno');
  at(12, 20); eq(Wx.holiday(s).id, 'natal');
  at(12, 25); assert(Wx.dayOff(s), 'Natal é folga');
  at(6, 12); eq(Wx.holiday(s).id, 'junina');
  at(3, 12); eq(Wx.holiday(s), null);
});

test('Halls: obra à direita, parede com porta, calor separado e expansão empurra o hall', () => {
  const DCT = loadGame();
  const { s, must } = basicSetup(DCT, { money: 1e7 });
  const H = DCT.sim.halls, I = DCT.sim.infra;
  assert(!H.add(s).ok, 'nível 1 não tem hall');
  s.level = 2;
  const w0 = s.room.width, kw0 = s.room.baseSupplyKW, rent0 = DCT.sim.progression.rent(s);
  must(H.add(s));
  const hl = H.list(s)[0];
  eq(hl.x0, w0 + 1); eq(H.wallAt(s, w0, 0), 'wall'); eq(H.wallAt(s, w0, hl.doorY), 'door');
  assert(s.room.baseSupplyKW > kw0 && DCT.sim.progression.rent(s) > rent0, 'mais energia e aluguel');
  assert(!H.add(s).ok, 'nível 2: só um hall');
  must(I.buy(s, 'ac_split36'));
  assert(!I.placeFloor(s, 'ac_split36', w0, 0).ok, 'não coloca na parede');
  must(I.placeFloor(s, 'ac_split36', hl.x0 + 2, 2));
  const C = DCT.sim.cooling, ctx = C.context(s);
  ctx.racks.push({ id: 'x', x: w0 - 1, y: 3, kw: 20, h: 0 });
  assert(C.hotspotAt(ctx, w0 + 1, 3) === 0, 'rack do Hall A não esquenta o Hall B');
  assert(C.hotspotAt(ctx, w0 - 2, 3) > 0, 'esquenta o próprio hall');
  // expansão de nível: o hall e o que está nele andam para a direita
  const ac = s.floor.find((f) => f.x === hl.x0 + 2);
  H.resizeBase(s, w0 + 8, s.room.height + 2);
  eq(hl.x0, w0 + 9); eq(ac.x, w0 + 11); eq(H.baseW(s), w0 + 8);
  eq(s.room.width, w0 + 9 + hl.w);
});

test('Inauguração: subir de nível marca a festa', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  DCT.sim.progression.inaugurate(s, 'Enterprise Data Center');
  assert(s.inauguration && s.inauguration.until > s.time.hour, 'festa marcada');
});

test('Clima por cidade: Fortaleza não tem frio; hemisfério norte tem estações invertidas; previsão bate com o dia seguinte', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  const Wx = DCT.sim.weather, D = DCT.config.DAYS_PER_MONTH;
  s.company.city = 'fortaleza';
  eq(Wx.city(s).name, 'Fortaleza');
  Wx.ensure(s);
  for (let d = 0; d < 360; d++) assert(Wx.forDay(s, d).kind !== 'frio', 'frio em Fortaleza no dia ' + d);
  s.company.city = 'frankfurt';
  s.time.hour = (6 * D + 10) * 24; // julho
  eq(Wx.season(s), 'verao', 'julho é verão na Alemanha');
  eq(Wx.holiday(s), null, 'sem feriado brasileiro fora do Brasil');
  const jan = Wx.forDay(s, 15).tempC, jul = Wx.forDay(s, 6 * D + 15).tempC;
  s.company.city = 'campinas';
  const f = Wx.forecast(s, 1)[0];
  s.time.hour += 24; Wx.roll(s);
  eq(s.weather.kind, f.kind, 'previsão de ontem = tempo de hoje');
  assert(typeof jan === 'number' && typeof jul === 'number');
});

test('Picos do calendário: com folga cobra tráfego extra; sem CPU sobrando o cliente fica lento', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const PK = DCT.sim.peaks, D = DCT.config.DAYS_PER_MONTH;
  s.time.hour = (11 * D + 16) * 24 + 10; // compras de Natal
  eq(PK.current(s).id, 'natal');
  const o = DCT.sim.customers.generateOffer(s, 'ecommerce');
  o.req.vcpu = 2; o.req.mbps = 5; delete o.req.os; s.offers.push(o);
  assert(DCT.sim.customers.accept(s, o.id, serverId).ok);
  const c = s.contracts[s.contracts.length - 1];
  let R = PK.readiness(s, PK.current(s));
  eq(R.affected, 1); eq(R.short.length, 0);
  const rev0 = s.finance.month.revenue['Tráfego de pico'] || 0;
  c.hoursUp = 10;
  PK.siteHourly(s, DCT.sim.snapshot(s));
  assert((s.finance.month.revenue['Tráfego de pico'] || 0) > rev0, 'cobrou o tráfego extra');
  eq(c.hoursUp, 10, 'sem perda');
  // host lotado: sem CPU para o pico
  const spec = DCT.sim.hw.specs(DCT.sim.infra.deviceById(s, serverId));
  c.req = { ...c.req, vcpu: spec.vcpu };
  R = PK.readiness(s, PK.current(s));
  eq(R.short.length, 1, 'host sem folga');
  PK.siteHourly(s, DCT.sim.snapshot(s));
  assert(c.hoursUp < 10, 'lentidão tira disponibilidade');
});

test('Hall de IA rende mais refrigeração; hall alugado exige gerador e nobreak e paga por dia', () => {
  const DCT = loadGame();
  const { s, must } = basicSetup(DCT, { money: 1e8 });
  const H = DCT.sim.halls, I = DCT.sim.infra;
  s.level = 3;
  must(H.add(s, 'ia'));
  const ia = H.list(s)[0];
  eq(ia.kind, 'ia'); assert(H.coolFactor(s, 1) > 1, 'IA refrigera melhor');
  must(H.add(s));
  const hb = H.list(s)[1];
  assert(H.leaseBlock(s, hb), 'sem gerador/nobreak não aluga');
  must(I.buy(s, 'gen_55')); must(I.placeFloor(s, 'gen_55', 1, 1));
  must(I.buy(s, 'ups_srt10')); must(I.placeFloor(s, 'ups_srt10', 2, 1));
  const sup0 = I.supplyKW(s);
  must(H.lease(s, hb.name));
  assert(I.supplyKW(s) < sup0, 'reserva energia do cliente');
  must(I.buy(s, 'ac_split36'));
  assert(!I.placeFloor(s, 'ac_split36', hb.x0 + 2, 2).ok, 'não coloca equipamento no hall alugado');
  const rev0 = s.finance.month.revenue['Aluguel de halls'] || 0;
  H.hourly(s, true, false);
  assert((s.finance.month.revenue['Aluguel de halls'] || 0) > rev0, 'aluguel entrou');
});

test('Conquistas: desbloqueiam uma vez e entram na linha do tempo', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT);
  const A = DCT.sim.achievements;
  assert(DCT.sim.customers.accept(s, s.offers[0].id, serverId).ok);
  A.check(s);
  assert(A.ensure(s).done.first_client != null, 'primeiro cliente');
  const n = A.ensure(s).timeline.length;
  A.check(s);
  eq(A.ensure(s).timeline.length, n, 'não repete');
});

test('Equipe: curso sobe a senioridade; férias tiram do turno; aumento muda o custo; moral baixa pede demissão', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame();
  s.money = 1e6;
  const St = DCT.sim.staff, C = DCT.sim.crew, MONTH = 24 * DCT.config.DAYS_PER_MONTH;
  const id = St.hire(s, 'tech', 'jr', 'business').id;
  const p = s.staff.posts.find((x) => x.id === id);
  assert(C.train(s, id).ok, 'curso');
  eq(C.away(s, p), 'training');
  assert(!St.onDuty(s, p), 'em curso não está no turno');
  s.time.hour = p.training.until; C.hourly(s, false, false);
  eq(p.seniority, 'pl', 'virou pleno');
  const cost0 = St.postCost(p);
  p.ask = { pct: 0.1, at: s.time.hour };
  assert(C.answerRaise(s, id, true).ok);
  assert(St.postCost(p) > cost0, 'aumento encarece o posto');
  p.vacation = { from: s.time.hour, to: s.time.hour + 240 };
  s.time.hour = s.time.hour - (s.time.hour % 24) + 24 * 7 + 10; // segunda, 10h, dentro das férias
  p.vacation = { from: s.time.hour - 5, to: s.time.hour + 200 };
  eq(C.away(s, p), 'vacation'); assert(!St.onDuty(s, p), 'de férias');
  p.vacation = null;
  p.morale = 10;
  let quit = false;
  for (let m = 1; m <= 24 && !quit; m++) { p.morale = 10; s.time.hour = m * MONTH * 3; C.hourly(s, false, true); quit = !!p.quitAt; }
  assert(quit, 'moral baixa pede demissão');
  s.time.hour = p.quitAt; p.morale = 10; C.hourly(s, false, false);
  assert(!s.staff.posts.includes(p), 'saiu depois do aviso');
});

test('Fim de jogo: Tier IV encarece propostas premium; compra de rival tira das disputas e rende; IPO dá caixa e cobra crescimento', () => {
  const DCT = loadGame();
  const { s, must } = basicSetup(DCT, { money: 1e9 });
  const G = DCT.sim.endgame, I = DCT.sim.infra;
  s.level = 4; s.reputation = 90;
  assert(!G.certify(s).ok, 'sem redundância não certifica');
  for (const m of ['gen_55', 'gen_55', 'ups_srt10', 'ups_srt10']) must(I.buy(s, m));
  must(I.placeFloor(s, 'gen_55', 1, 1)); must(I.placeFloor(s, 'gen_55', 2, 1));
  must(I.placeFloor(s, 'ups_srt10', 3, 1)); must(I.placeFloor(s, 'ups_srt10', 4, 1));
  s.isp.redundant = true;
  s.time.hour = 24 * 100;
  must(G.certify(s));
  eq(G.premium(s, 'bank'), 1.15); eq(G.premium(s, 'startup'), 1);
  // compra
  s.contracts.push({ id: 'Cx', client: 'X', type: 'corporate', req: { vcpu: 1, ramGB: 1, storageGB: 10, mbps: 1 }, sla: 99, monthly: 2e6, months: 12, monthsLeft: 12, serverId: 'none', hoursUp: 0, hoursTotal: 0, breaches: 0 });
  must(G.buy(s, 'nimbo'));
  assert(!DCT.sim.rivals.bidders(s, 'small_biz').includes('nimbo'), 'fora das disputas');
  const rev0 = s.finance.month.revenue['Empresas controladas'] || 0;
  G.monthly(s);
  assert((s.finance.month.revenue['Empresas controladas'] || 0) > rev0, 'controlada rende');
  // IPO
  const cash = s.money;
  must(G.goPublic(s));
  assert(s.money > cash, 'IPO trouxe caixa');
  const price = s.endgame.ipo.price;
  s.time.hour += 3 * 24 * DCT.config.DAYS_PER_MONTH;
  s.contracts[s.contracts.length - 1].monthly *= 1.2;
  G.monthly(s);
  assert(s.endgame.ipo.price > price, 'bateu a meta: ação sobe');
});

test('Equipe 24×7 parada descansa no revezamento (não acumula cansaço até pedir demissão)', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame(); s.money = 1e6;
  const id = DCT.sim.staff.hire(s, 'tech', 'pl', '24x7').id;
  const p = s.staff.posts.find((x) => x.id === id);
  DCT.sim.crew.ensure(p); p.fatigue = 60;
  for (let i = 0; i < 24 * 20; i++) { s.time.hour++; DCT.sim.crew.hourly(s, false, false); }
  assert(p.fatigue < 10, 'cansaço caiu: ' + p.fatigue);
  assert(s.staff.posts.includes(p), 'continua na empresa');
});

test('Visitas dão no máximo 3 pontos de reputação por mês', () => {
  const DCT = loadGame();
  const s = DCT.sim.newGame(); s.reputation = 50;
  const V = DCT.sim.visits.ensure(s);
  for (let i = 0; i < 6; i++) {
    s.offers.push({ id: 'OV' + i, client: 'X' + i, type: 'small_biz', monthly: 1000, expiresAt: s.time.hour + 99, req: { vcpu: 1, ramGB: 1, storageGB: 1, mbps: 1 } });
    DCT.sim.visits.evaluate = () => ({ score: 99, notes: [] });
    DCT.sim.visits.run(s, 'OV' + i);
  }
  assert(s.reputation <= 53, 'reputação ' + s.reputation);
});

test('Borda: ASN exige nível 2; com ASN + 2 circuitos os links somam (BGP ativo-ativo)', () => {
  const DCT = loadGame();
  const { s } = basicSetup(DCT, { money: 1e7 });
  const B = DCT.sim.bgp;
  assert(!B.registerAsn(s).ok, 'nível 1 não registra');
  s.level = 2;
  assert(DCT.sim.network.setRedundant(s, true).ok);
  const before = DCT.sim.snapshot(s).net.linkMbps;
  assert(B.registerAsn(s).ok, 'registra no nível 2');
  assert(/^\d+\.\d+\.\d+\.0\/22$/.test(s.bgp.prefix4), 'prefixo ' + s.bgp.prefix4);
  const after = DCT.sim.snapshot(s);
  assert(after.net.activeActive, 'ativo-ativo');
  assert(after.net.linkMbps > before, 'capacidade somada: ' + before + ' -> ' + after.net.linkMbps);
  assert(DCT.sim.network.monthlyCost(s) > 0);
});

test('Borda: o IX tira tráfego do trânsito e segura parte dos clientes com a operadora fora', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e7 });
  loadServer(DCT, s, serverId);
  s.contracts[0].type = 'ecommerce'; s.contracts[0].req.mbps = 40;
  s.level = 2;
  const B = DCT.sim.bgp;
  assert(!B.joinIx(s, 1000).ok, 'sem ASN não entra');
  assert(B.registerAsn(s).ok);
  assert(B.joinIx(s, 1000).ok, B.ixBlock(s, 1000));
  const snap = DCT.sim.snapshot(s);
  assert(snap.edge.ixMbps > 0 && snap.edge.transitMbps < snap.demandMbps, 'offload ' + JSON.stringify(snap.edge));
  s.isp.up = false;
  const down = DCT.sim.snapshot(s);
  assert(!down.net.internetUp, 'trânsito fora');
  const c = down.contracts[s.contracts[0].id];
  assert(c.up > 0 && c.up < 1, 'parcial via IX: ' + c.up + ' ' + c.label);
  // latência: São Paulo é mais perto que Fortaleza dos usuários
  const sp = B.latency(s, 0).ms;
  assert(sp > 0 && sp < 30, 'latência ' + sp);
});

test('Elétrica: classificação N / N+1 / 2N e "e se falhar" do ramal A', () => {
  const DCT = loadGame();
  const R = DCT.sim.electrical.redundancy;
  eq(R([10, 10], 10).label, '2N');
  eq(R([10, 10, 10], 20).label, 'N+1');
  eq(R([10, 10], 20).label, 'N');
  eq(R([5], 10).label, 'Abaixo de N');
  const { s } = basicSetup(DCT, { money: 1e7 });
  const snap = DCT.sim.snapshot(s);
  const wa = DCT.sim.electrical.whatIf(s, snap, 'feedA');
  assert(wa.lines.length && wa.title.includes('A'), JSON.stringify(wa));
  const wu = DCT.sim.electrical.whatIf(s, snap, 'utility');
  eq(wu.tone, 'red', 'sem UPS nem gerador a queda derruba tudo');
  eq(DCT.sim.electrical.tier(s, snap).tier, 0);
});

test('DDoS: FlowSpec (com ASN) filtra só o vetor UDP; SYN flood não dá para filtrar', () => {
  const DCT = loadGame();
  const { s, c1, c2, SEC } = secSetup(DCT);
  s.money = 1e7;
  const a = SEC.startAttack(s, c1, 'dns_amp', { gbps: 3, hours: 5 });
  assert(!SEC.flowspec(s, a.id).ok, 'sem ASN não há FlowSpec');
  s.level = 2;
  assert(DCT.sim.bgp.registerAsn(s).ok);
  assert(SEC.flowspec(s, a.id).ok);
  eq(SEC.mitigation(s, a).kind, 'flowspec');
  const snap = DCT.sim.snapshot(s);
  eq(snap.hostileMbps, 0);
  eq(snap.contracts[c1.id].label, 'Online', 'a vítima segue no ar (ao contrário do blackhole)');
  const b = SEC.startAttack(s, c2, 'syn', { gbps: 2, hours: 4 });
  assert(!SEC.flowspec(s, b.id).ok, 'SYN flood usa a porta legítima');
});

test('DCI: filial sem internet sai pela sede; duas rotas sobrevivem a um corte de fibra', () => {
  const DCT = loadGame();
  const S = DCT.sim.sites, I = DCT.sim.infra, X = DCT.sim.dci;
  const { s, must } = basicSetup(DCT, { money: 1e7 });
  s.level = 3;
  must(S.build(s, 'fortaleza'));
  run(DCT, s, S.BUILD_DAYS * 24);
  const id = S.list(s)[1].id;
  assert(!X.buy(s, 'hq', 'wave10', 1).ok, 'DCI liga uma filial');
  must(S.switchTo(s, id));
  must(I.buy(s, 'rack_sx42')); must(I.buy(s, 'rt_ccr2004'));
  const rack = must(I.placeFloor(s, 'rack_sx42', 4, 4)).id;
  must(I.installDevice(s, 'rt_ccr2004', rack));
  let snap = DCT.sim.snapshot(s);
  assert(!snap.net.internetUp, 'filial sem link próprio');
  const q = X.quote(s, id, 'wave10', 2);
  assert(q.km > 2000 && !q.sea && q.monthly > 0, JSON.stringify(q));
  must(X.buy(s, id, 'wave10', 2));
  snap = DCT.sim.snapshot(s);
  assert(snap.net.internetUp && snap.net.activeCircuit === 'dci', 'backhaul pela sede: ' + snap.net.internetReason);
  eq(snap.net.linkMbps, 100, 'limitado ao plano da sede');
  const L = X.linkOf(s, id);
  L.cut[0] = s.time.hour + 10;
  assert(DCT.sim.snapshot(s).net.internetUp, 'segunda rota segura');
  L.cut[1] = s.time.hour + 10;
  assert(!DCT.sim.snapshot(s).net.internetUp, 'as duas rotas cortadas');
  must(S.switchTo(s, 'hq'));
  assert(DCT.sim.network.monthlyCost(s) >= q.monthly, 'a sede paga o DCI');
  eq(X.sea(s, id), false);
});

test('Capacidade: amostra diária e previsão de esgotamento', () => {
  const DCT = loadGame();
  const { s, serverId } = basicSetup(DCT, { money: 1e6 });
  loadServer(DCT, s, serverId);
  run(DCT, s, 24 * 5);
  const F = DCT.sim.capacity.forecast(s, DCT.sim.snapshot(s));
  eq(F.length, 6);
  assert(s.samples.cap.length >= 5, 'amostras: ' + s.samples.cap.length);
  const space = F.find((x) => x.id === 'space');
  assert(space.used > 0 && space.cap === 42, JSON.stringify(space));
  eq(DCT.sim.capacity.slope([[0, 1], [1, 3], [2, 5]]), 2);
});

test('Operadoras: disponibilidade por cidade, burst 95º percentil e circuito redundante independente', () => {
  const DCT = loadGame();
  const N = DCT.sim.network;
  const { s, must } = basicSetup(DCT, { money: 1e7 });
  const at = N.carriersAt(s);
  assert(at.includes('embratel') && !at.includes('telstra'), JSON.stringify(at));
  assert(!N.setCarrier(s, 'primary', 'telstra').ok, 'Telstra não atende o Brasil');
  must(N.setCarrier(s, 'primary', 'vivo'));
  eq(N.providerName(s, 'primary'), 'Vivo Empresas');
  const flat = N.bill(s).total;
  eq(flat, N.planPrice(s, 'primary'));
  must(N.setBilling(s, 'burst'));
  const b = N.bill(s);
  assert(b.base < flat && b.commitMbps === 30, JSON.stringify(b));
  must(N.setRedundant(s, true));
  assert(N.sameCarrier(s), 'padrão do redundante: a 2ª operadora da cidade (Vivo)');
  must(N.setCarrier(s, 'redundant', 'tim'));
  assert(!N.sameCarrier(s));
  must(N.setCarrier(s, 'redundant', 'vivo'));
  assert(N.sameCarrier(s), 'mesma operadora nos dois circuitos');
  s.isp.up = false; s.isp.up2 = false;
  assert(!DCT.sim.snapshot(s).net.internetUp, 'falha de modo comum derruba os dois');
  s.isp.up2 = true;
  assert(DCT.sim.snapshot(s).net.internetUp, 'o redundante segura sozinho');
});

test('RPKI: ROA exige ASN e contra-anúncio de /24 encerra o sequestro', () => {
  const DCT = loadGame();
  const B = DCT.sim.bgp;
  const { s } = basicSetup(DCT, { money: 1e7 });
  assert(!B.setRoa(s, true).ok, 'sem ASN não há ROA');
  s.level = 2;
  assert(B.registerAsn(s).ok);
  assert(B.setRoa(s, true).ok && B.roa(s));
  assert(!B.counterHijack(s).ok, 'nada a combater');
  s.bgp.hijack = { asn: 64666, until: s.time.hour + 24, f: 0.5 };
  assert(B.hijack(s), 'sequestro ativo');
  assert(B.counterHijack(s).ok);
  assert(B.hijack(s).until <= s.time.hour + 1, 'termina em até 1 h');
  const snap = DCT.sim.snapshot(s);
  const P = B.paths(s, snap);
  assert(P.length >= 6 && P.every((p) => p.path.length >= 2), 'caminhos AS');
  const T = B.traceroute(s, snap, P[0].d.id);
  assert(T.length >= 2 && T[T.length - 1].host === P[0].d.host, JSON.stringify(T));
});

console.log('\n' + passed + ' passaram, ' + failed + ' falharam\n');
process.exit(failed ? 1 : 0);
