/**
 * DCIM/IPAM: interfaces, cabos, circuitos da operadora, alimentação A/B e
 * endereçamento IP, no modelo do NetBox.
 *
 * Topologia: a conectividade sai do roteador onde o circuito da operadora
 * está terminado e segue pelos cabos (roteador ↔ switches ↔ servidores).
 * Um servidor está online se existir caminho físico, com cabos íntegros e
 * equipamentos ligados, até esse roteador. A capacidade de cada cabo
 * (velocidade negociada) limita o tráfego que passa por ele.
 *
 * Alimentação: cada rack tem PDU-A e PDU-B. Cada fonte (PSU) de um
 * equipamento é ligada a uma delas; o equipamento fica ligado enquanto
 * houver pelo menos uma fonte íntegra numa PDU energizada.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.dcim = (function () {
  const D = DCT.data.dcim;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const infra = () => DCT.sim.infra;
  const cat = (d) => EQ[d.model].category;

  // ---------------- IPv4 ----------------
  const ip2n = (s) => s.split('.').reduce((a, o) => a * 256 + Number(o), 0);
  const n2ip = (n) => [Math.floor(n / 16777216) % 256, Math.floor(n / 65536) % 256, Math.floor(n / 256) % 256, n % 256].join('.');
  function parsePrefix(p) {
    const [a, l] = p.split('/');
    const len = Number(l);
    return { net: ip2n(a), len, size: Math.pow(2, 32 - len) };
  }

  // ---------------- Interfaces ----------------
  const ifCache = {};
  function interfaces(modelOrDev) {
    const model = typeof modelOrDev === 'string' ? modelOrDev : modelOrDev.model;
    if (!ifCache[model]) ifCache[model] = (D.interfaces[model] || []).map((i) => Object.assign({}, D.ifaceTypes[i.type], i));
    return ifCache[model];
  }
  const ifaceOf = (dev, name) => interfaces(dev).find((i) => i.name === name) || null;

  const api = {
    ip2n, n2ip, parsePrefix, interfaces, ifaceOf,

    // ---------------- Estado inicial ----------------
    initState(state) {
      state.cables = state.cables || [];
      state.settings = Object.assign({ autoCable: true }, state.settings || {});
      state.isp.term = state.isp.term || null;
      state.isp.redundantTerm = state.isp.redundantTerm || null;
      const ipam = state.ipam;
      if (!ipam.prefixes.length) {
        ipam.vlans.push({ id: DCT.state.newId(state, 'V'), vid: 10, name: 'OOB-MGMT', tenant: null, desc: 'Gerência fora de banda (BMC, switches, roteadores)' });
        ipam.vlans.push({ id: DCT.state.newId(state, 'V'), vid: 20, name: 'SERVIDORES', tenant: null, desc: 'Endereços primários dos servidores' });
        ipam.prefixes.push({ id: DCT.state.newId(state, 'P'), prefix: '10.0.0.0/24', vlan: 10, role: 'mgmt', tenant: null, monthly: 0, desc: 'Gerência (OOB)' });
        ipam.prefixes.push({ id: DCT.state.newId(state, 'P'), prefix: '10.0.1.0/24', vlan: 20, role: 'servers', tenant: null, monthly: 0, desc: 'Servidores' });
        for (const p of ipam.prefixes) api.allocIp(state, p.id, { role: 'gateway', iface: 'vlan' + p.vlan, desc: 'Gateway da VLAN ' + p.vlan + ' (roteador)' });
      }
      state.ifDown = state.ifDown || {};
      state.syslog = state.syslog || {};
      state.vmOff = state.vmOff || {};
    },

    // ---------------- Syslog por equipamento (lido pelo terminal) ----------------
    /** Registra um evento: { h, ev, iface?, peer?, info? }. Mantém os 40 mais recentes. */
    syslog(state, devId, ev, data) {
      if (!devId || !infra().deviceById(state, devId)) return;
      const list = state.syslog[devId] || (state.syslog[devId] = []);
      list.push(Object.assign({ h: state.time.hour, ev }, data || {}));
      if (list.length > 40) list.splice(0, list.length - 40);
    },
    /** Eventos de incidentes viram linhas de log nos equipamentos envolvidos. */
    onIncident(state, inc, phase) {
      const opening = phase === 'open';
      if (inc.kind === 'cable_failure') {
        const c = state.cables.find((x) => x.id === inc.targetId);
        if (!c) return;
        for (const [me, other] of [[c.a, c.b], [c.b, c.a]]) {
          api.syslog(state, me.dev, opening ? 'link-down' : 'link-up', { iface: me.iface, peer: other.dev, fiber: c.type === 'mmf' });
        }
      } else if (inc.kind === 'port_errdisable') {
        const reasons = { routeros: 'loop-protect', iosxe: 'bpduguard', nxos: 'BPDUGuard' };
        const dev = infra().deviceById(state, inc.targetId);
        if (opening) {
          inc.cause = inc.cause || reasons[DCT.data.dcim.os[dev.model]] || 'link-flap';
          api.syslog(state, inc.targetId, 'errdisable', { iface: inc.iface, info: inc.cause });
          const c = api.cableOn(state, inc.targetId, inc.iface);
          if (c) { const pe = api.peerOf(c, inc.targetId, inc.iface); api.syslog(state, pe.dev, 'link-down', { iface: pe.iface, peer: inc.targetId }); }
        }
      } else if (inc.kind === 'pdu_trip') {
        for (const d of infra().devicesInRack(state, inc.targetId)) {
          (d.feeds || api.feedsOf(d)).forEach((f, idx) => { if (f === inc.feed) api.syslog(state, d.id, (opening ? 'hw:' : 'ok:') + 'psu_input', { info: String(idx) }); });
        }
      } else if (['disk_failure', 'array_failure', 'psu_failure', 'memory_failure', 'memory_ce', 'gpu_failure', 'fan_failure', 'board_failure', 'net_failure', 'vm_crash', 'disk_full'].includes(inc.kind)) {
        if (inc.kind === 'disk_failure' && opening && inc.slot == null) {
          // Baia do disco: a primeira ainda íntegra (mesma usada pela arte e pelo storcli).
          const dev = infra().deviceById(state, inc.targetId);
          const used = new Set(state.incidents.filter((i) => i !== inc && i.kind === 'disk_failure' && i.targetId === inc.targetId && i.status !== 'resolved').map((i) => i.slot));
          let s = 0;
          while (used.has(s) && s < dev.config.driveCount - 1) s++;
          inc.slot = s;
        }
        api.syslog(state, inc.targetId, (opening ? 'hw:' : 'ok:') + inc.kind, { info: inc.psu != null ? String(inc.psu) : inc.dimm || inc.contract || '', slot: inc.slot });
      }
    },

    // ---------------- Energia administrativa (BMC / reboot) ----------------
    /** action: 'off' | 'on' | 'cycle'. Retorna {ok,msg}. */
    serverPower(state, devId, action) {
      const dev = infra().deviceById(state, devId);
      if (!dev) return fail('Equipamento inexistente.');
      const h = state.time.hour;
      if (action === 'off') {
        if (dev.adminOff) return fail('Servidor já está desligado.');
        dev.adminOff = true;
        api.syslog(state, devId, 'power-off');
        DCT.log(state, 'warn', dev.name + ' desligado pelo operador via BMC.');
      } else {
        if (action === 'on' && !dev.adminOff) return fail('Servidor já está ligado.');
        dev.adminOff = false;
        dev.bootAt = h;
        dev.bootUntil = h + 1; // POST + boot do SO + autostart das VMs
        delete dev.osInstall;
        DCT.sim.security.onBoot(state, devId); // kernel atualizado passa a valer
        api.syslog(state, devId, action === 'on' ? 'power-on' : 'reboot');
        // VMs com autostart sobem de novo: travamentos e VMs desligadas são limpos.
        for (const c of state.contracts.filter((x) => x.serverId === devId)) {
          delete state.vmOff[c.id];
          const inc = state.incidents.find((i) => i.kind === 'vm_crash' && i.contract === c.id && i.status !== 'resolved');
          if (inc) DCT.sim.incidents.resolve(state, inc, 'VM de ' + c.client + ' voltou após o reboot de ' + dev.name + '.');
        }
        DCT.log(state, 'info', dev.name + (action === 'on' ? ' ligado' : ' reiniciado') + ' pelo operador (volta em ~1h).');
      }
      return ok('');
    },

    // ---------------- Consultas de portas ----------------
    cableOn(state, devId, ifName) {
      return state.cables.find((c) => (c.a.dev === devId && c.a.iface === ifName) || (c.b.dev === devId && c.b.iface === ifName)) || null;
    },
    cablesOf(state, devId) { return state.cables.filter((c) => c.a.dev === devId || c.b.dev === devId); },
    /** 'primary' | 'redundant' | null — porta usada como terminação de circuito. */
    circuitOn(state, devId, ifName) {
      const t = state.isp.term, r = state.isp.redundantTerm;
      if (t && t.dev === devId && t.iface === ifName) return 'primary';
      if (r && r.dev === devId && r.iface === ifName) return 'redundant';
      return null;
    },
    /** Estado operacional da porta: 'up' | 'admin-down' | 'err-disabled'. */
    ifaceState(state, devId, ifName) {
      if ((state.ifDown[devId] || []).includes(ifName)) return 'admin-down';
      if (state.incidents.some((i) => i.kind === 'port_errdisable' && i.targetId === devId && i.iface === ifName && i.status !== 'resolved')) return 'err-disabled';
      return 'up';
    },
    /** shutdown / no shutdown. Derrubar e subir uma porta em err-disable a recupera. */
    setAdmin(state, devId, ifName, up) {
      const dev = infra().deviceById(state, devId);
      if (!dev || !ifaceOf(dev, ifName)) return fail('Interface inexistente.');
      const list = state.ifDown[devId] || (state.ifDown[devId] = []);
      const err = state.incidents.find((i) => i.kind === 'port_errdisable' && i.targetId === devId && i.iface === ifName && i.status !== 'resolved');
      if (!up) {
        if (!list.includes(ifName)) list.push(ifName);
        if (err) err.bounced = true;
        api.syslog(state, devId, 'admin-down', { iface: ifName });
        const c = api.cableOn(state, devId, ifName);
        if (c) { const pe = api.peerOf(c, devId, ifName); api.syslog(state, pe.dev, 'link-down', { iface: pe.iface, peer: devId }); }
        return ok(dev.name + ' ' + ifName + ' desativada (shutdown).');
      }
      if (list.includes(ifName) || (err && err.bounced)) {
        api.syslog(state, devId, 'admin-up', { iface: ifName });
        const c = api.cableOn(state, devId, ifName);
        if (c && c.status === 'ok') { const pe = api.peerOf(c, devId, ifName); api.syslog(state, pe.dev, 'link-up', { iface: pe.iface, peer: devId }); }
      }
      state.ifDown[devId] = list.filter((n) => n !== ifName);
      if (!state.ifDown[devId].length) delete state.ifDown[devId];
      if (err && err.bounced) DCT.sim.incidents.resolve(state, err, 'Porta ' + ifName + ' de ' + dev.name + ' recuperada do err-disable (shutdown/no shutdown).');
      return ok(dev.name + ' ' + ifName + ' ativada.');
    },
    ifaceBusy(state, devId, ifName) { return !!(api.cableOn(state, devId, ifName) || api.circuitOn(state, devId, ifName)); },
    freeIfaces(state, dev, filter) {
      return interfaces(dev).filter((i) => !api.ifaceBusy(state, dev.id, i.name) && (!filter || filter(i)));
    },
    portsUsed(state, dev) {
      // uma passada pelos cabos (antes era uma busca por porta, caro com muitos cabos)
      const busy = new Set();
      for (const c of state.cables) { if (c.a.dev === dev.id) busy.add(c.a.iface); if (c.b.dev === dev.id) busy.add(c.b.iface); }
      for (const t of [state.isp.term, state.isp.redundantTerm]) if (t && t.dev === dev.id) busy.add(t.iface);
      return interfaces(dev).filter((i) => busy.has(i.name)).length;
    },
    peerOf(cable, devId, ifName) {
      return cable.a.dev === devId && (!ifName || cable.a.iface === ifName) ? cable.b : cable.a;
    },
    cableMbps(state, c) {
      const A = infra().deviceById(state, c.a.dev), B = infra().deviceById(state, c.b.dev);
      if (!A || !B) return 0;
      return Math.min(ifaceOf(A, c.a.iface).mbps, ifaceOf(B, c.b.iface).mbps);
    },
    endLabel(state, end) {
      const d = infra().deviceById(state, end.dev);
      return (d ? d.name : '?') + ' ' + end.iface;
    },
    cableLabel(state, c) { return api.endLabel(state, c.a) + ' ↔ ' + api.endLabel(state, c.b); },

    /** Distância entre os racks de dois equipamentos (posições da planta). */
    rackDistance(state, a, b) {
      if (a.rackId === b.rackId) return 0;
      const ra = infra().floorById(state, a.rackId), rb = infra().floorById(state, b.rackId);
      if (!ra || !rb) return Infinity;
      return Math.abs(ra.x - rb.x) + Math.abs(ra.y - rb.y);
    },

    // ---------------- Cabos ----------------
    /** Tipos de cabo válidos entre duas portas (o primeiro é o sugerido). */
    cableTypesFor(state, a, ia, b, ib) {
      if (ia.media !== ib.media) return [];
      const dist = api.rackDistance(state, a, b);
      return Object.keys(D.cableTypes).filter((t) => D.cableTypes[t].media.includes(ia.media) && dist <= D.cableTypes[t].maxTiles);
    },

    canConnect(state, aId, aIf, bId, bIf, type) {
      const I = infra();
      const a = I.deviceById(state, aId), b = I.deviceById(state, bId);
      if (!a || !b) return fail('Selecione os dois equipamentos.');
      if (a.id === b.id) return fail('Escolha equipamentos diferentes.');
      const ia = ifaceOf(a, aIf), ib = ifaceOf(b, bIf);
      if (!ia || !ib) return fail('Interface inexistente.');
      if (api.ifaceBusy(state, a.id, aIf)) return fail(a.name + ' ' + aIf + ' já está em uso.');
      if (api.ifaceBusy(state, b.id, bIf)) return fail(b.name + ' ' + bIf + ' já está em uso.');
      const ca = cat(a), cb = cat(b);
      if (ca === 'server' && cb === 'server') return fail('Servidores se conectam a switches, não entre si.');
      if ((ca === 'server' && cb === 'router') || (ca === 'router' && cb === 'server')) return fail('Ligue o servidor a um switch; o roteador fica na borda da rede.');
      if ((ia.mgmt && cb !== 'switch') || (ib.mgmt && ca !== 'switch')) return fail('A porta de gerência (BMC) deve ser ligada a um switch.');
      if (ia.media !== ib.media) {
        const lbl = { copper: 'RJ45 (cobre)', sfp: 'SFP/SFP+/SFP28', qsfp: 'QSFP28' };
        return fail('Portas incompatíveis: ' + lbl[ia.media] + ' não se conecta a ' + lbl[ib.media] + '.');
      }
      const types = api.cableTypesFor(state, a, ia, b, ib);
      const t = type || types[0];
      if (!t || !types.includes(t)) {
        if (type === 'dac' && D.cableTypes.dac.media.includes(ia.media)) return fail('Cabo DAC alcança no máximo ~5 m (racks vizinhos). Use fibra.');
        return fail('Nenhum cabo compatível para essa distância.');
      }
      const cost = D.cableTypes[t].cost;
      if (state.money < cost) return fail('Saldo insuficiente para o cabo (' + U.fmtMoney(cost) + ').');
      return ok('', { type: t, cost, mbps: Math.min(ia.mbps, ib.mbps) });
    },

    connect(state, aId, aIf, bId, bIf, type, opts) {
      const v = api.canConnect(state, aId, aIf, bId, bIf, type);
      if (!v.ok) return v;
      if (!(opts && opts.free)) DCT.sim.economy.expense(state, 'Cabeamento', v.cost, { capex: true });
      state.counters.CAB = (state.counters.CAB || 0) + 1;
      const c = {
        id: DCT.state.newId(state, 'K'), name: 'CAB-' + String(state.counters.CAB).padStart(4, '0'),
        a: { dev: aId, iface: aIf }, b: { dev: bId, iface: bIf }, type: v.type, status: 'ok', ageHours: 0,
      };
      state.cables.push(c);
      if (!(opts && opts.quiet)) {
        DCT.log(state, 'info', 'Cabo ' + c.name + ' (' + D.cableTypes[c.type].label + ', ' + fmtMbps(v.mbps) + '): ' + api.cableLabel(state, c) + '.');
      }
      return ok('Cabo ' + c.name + ' conectado (' + fmtMbps(v.mbps) + ').', { id: c.id });
    },

    disconnect(state, cableId, opts) {
      const c = state.cables.find((x) => x.id === cableId);
      if (!c) return fail('Cabo não encontrado.');
      if (c.status === 'repairing') return fail('O cabo está em manutenção.');
      for (const inc of DCT.sim.incidents.activeOn(state, c.id)) DCT.sim.incidents.resolve(state, inc, false);
      const label = api.cableLabel(state, c);
      state.cables.splice(state.cables.indexOf(c), 1);
      if (!(opts && opts.quiet)) DCT.log(state, 'info', 'Cabo ' + c.name + ' removido (' + label + ').');
      return ok('Cabo ' + c.name + ' removido.');
    },

    // ---------------- Cabeamento automático ----------------
    /** Melhor par de portas livres compatíveis (maior velocidade negociada). */
    bestPair(state, a, b, filterA, filterB) {
      let best = null;
      for (const ia of api.freeIfaces(state, a, filterA)) {
        for (const ib of api.freeIfaces(state, b, filterB)) {
          if (ia.media !== ib.media || !api.cableTypesFor(state, a, ia, b, ib).length) continue;
          const mbps = Math.min(ia.mbps, ib.mbps);
          // empate: prefere não gastar portas mais rápidas que o necessário
          const score = mbps * 10 - (ia.mbps + ib.mbps) / 1e6;
          if (!best || score > best.score) best = { ia, ib, mbps, score };
        }
      }
      return best;
    },

    /** Liga um servidor a um switch do próprio rack (portas de acesso). */
    autoConnectServer(state, srv, opts) {
      const I = infra();
      const hasData = api.cablesOf(state, srv.id).some((c) => !ifaceOf(srv, c.a.dev === srv.id ? c.a.iface : c.b.iface).mgmt);
      if (hasData) return null;
      const switches = I.devicesInRack(state, srv.rackId).filter((d) => cat(d) === 'switch');
      let best = null;
      for (const sw of switches) {
        const p = api.bestPair(state, srv, sw, (i) => !i.mgmt, (i) => !i.uplink);
        if (p && (!best || p.score > best.p.score)) best = { sw, p };
      }
      if (!best) return null;
      return api.connect(state, srv.id, best.p.ia.name, best.sw.id, best.p.ib.name, null, opts);
    },

    /** Liga o BMC de um servidor a uma porta RJ45 livre de um switch do rack. */
    autoConnectMgmt(state, srv, opts) {
      const bmc = interfaces(srv).find((i) => i.mgmt);
      if (!bmc || api.ifaceBusy(state, srv.id, bmc.name)) return null;
      for (const sw of infra().devicesInRack(state, srv.rackId).filter((d) => cat(d) === 'switch')) {
        const port = api.freeIfaces(state, sw, (i) => i.media === 'copper' && !i.uplink)[0];
        if (port) return api.connect(state, srv.id, bmc.name, sw.id, port.name, 'cat6', opts);
      }
      return null;
    },

    /** Uplink de um switch até um roteador (mesmo rack primeiro, depois o mais próximo). */
    autoConnectSwitch(state, sw, opts) {
      const I = infra();
      const hasUplink = api.cablesOf(state, sw.id).some((c) => {
        const peer = I.deviceById(state, api.peerOf(c, sw.id).dev);
        return peer && cat(peer) === 'router';
      });
      if (hasUplink) return null;
      const routers = I.devicesOf(state, 'router').sort((x, y) => api.rackDistance(state, sw, x) - api.rackDistance(state, sw, y));
      for (const rt of routers) {
        const p = api.bestPair(state, sw, rt, (i) => i.uplink, null) || api.bestPair(state, sw, rt, null, null);
        if (p) return api.connect(state, sw.id, p.ia.name, rt.id, p.ib.name, null, opts);
      }
      return null;
    },

    /** Conecta o que estiver desconectado ao redor de um equipamento recém-instalado. */
    autoConnect(state, dev, opts) {
      const I = infra();
      const c = cat(dev);
      if (c === 'router') {
        if (!state.isp.term) api.autoTerminate(state, 'primary');
        if (state.isp.redundant && !state.isp.redundantTerm) api.autoTerminate(state, 'redundant');
        for (const sw of I.devicesOf(state, 'switch')) api.autoConnectSwitch(state, sw, opts);
      } else if (c === 'switch') {
        api.autoConnectSwitch(state, dev, opts);
        for (const srv of I.devicesInRack(state, dev.rackId).filter((d) => cat(d) === 'server')) api.autoConnectServer(state, srv, opts);
      } else if (c === 'server') {
        api.autoConnectServer(state, dev, opts);
      }
    },

    // ---------------- Circuitos da operadora ----------------
    /** Termina um circuito (primary | redundant) numa porta de roteador. */
    terminate(state, role, devId, ifName) {
      const dev = infra().deviceById(state, devId);
      if (!dev || cat(dev) !== 'router') return fail('Circuitos terminam em um roteador.');
      const i = ifaceOf(dev, ifName);
      if (!i) return fail('Interface inexistente.');
      const key = role === 'redundant' ? 'redundantTerm' : 'term';
      const cur = state.isp[key];
      if (!(cur && cur.dev === devId && cur.iface === ifName) && api.ifaceBusy(state, devId, ifName)) return fail(dev.name + ' ' + ifName + ' já está em uso.');
      state.isp[key] = { dev: devId, iface: ifName };
      if (role !== 'redundant') api.moveGatewayIp(state);
      DCT.log(state, 'info', 'Circuito ' + (role === 'redundant' ? 'redundante' : 'principal') + ' terminado em ' + dev.name + ' ' + ifName + ' (' + i.label + ').');
      return ok('Circuito terminado em ' + dev.name + ' ' + ifName + '.');
    },

    autoTerminate(state, role) {
      const routers = infra().devicesOf(state, 'router');
      if (!routers.length) return null;
      const plan = DCT.data.ispPlans[state.isp.plan];
      const need = Math.max(1000, plan.mbps);
      const other = role === 'redundant' ? state.isp.term : state.isp.redundantTerm;
      // Redundância de verdade: outro roteador, se houver.
      const ordered = routers.slice().sort((a, b) => (other && a.id === other.dev ? 1 : 0) - (other && b.id === other.dev ? 1 : 0));
      for (const rt of ordered) {
        const ports = api.freeIfaces(state, rt).sort((x, y) => {
          const fx = x.mbps >= need ? 0 : 1, fy = y.mbps >= need ? 0 : 1;
          if (fx !== fy) return fx - fy;
          if (fx === 0 && x.mbps !== y.mbps) return x.mbps - y.mbps; // menor porta suficiente
          if (fx === 1 && x.mbps !== y.mbps) return y.mbps - x.mbps; // senão, a mais rápida
          return (x.media === 'copper' ? 0 : 1) - (y.media === 'copper' ? 0 : 1);
        });
        if (ports.length) return api.terminate(state, role, rt.id, ports[0].name);
      }
      return null;
    },

    // ---------------- Alimentação (PDU A/B) ----------------
    psuCount(dev) { return dev.config ? dev.config.psuCount : (EQ[dev.model].psus || 1); },
    feedsOf(dev) {
      const n = api.psuCount(dev);
      const f = Array.isArray(dev.feeds) ? dev.feeds.slice(0, n) : [];
      for (let i = f.length; i < n; i++) f.push(i % 2 ? 'B' : 'A');
      return f;
    },
    trippedFeeds(state, rackId) {
      return state.incidents.filter((i) => i.kind === 'pdu_trip' && i.targetId === rackId && i.status !== 'resolved').map((i) => i.feed);
    },
    failedPsus(state, dev) {
      return new Set(state.incidents.filter((i) => i.kind === 'psu_failure' && i.targetId === dev.id && i.status !== 'resolved').map((i) => i.psu));
    },
    /** Há ao menos uma fonte íntegra numa PDU energizada? */
    powerFeedOk(state, dev) {
      const tripped = api.trippedFeeds(state, dev.rackId);
      if (!tripped.length) return true;
      const failed = api.failedPsus(state, dev);
      const live = api.feedsOf(dev).filter((f, i) => !failed.has(i) && !tripped.includes(f)).length;
      // N+N: as fontes que sobraram energizadas precisam aguentar o consumo máximo.
      if (dev.config && dev.config.psuCount > 2) return live * HW.psus[dev.config.psu].w >= DCT.sim.hw.configNominalW(dev.model, dev.config);
      return live > 0;
    },
    outletsUsed(state, rackId, feed) {
      return U.sum(infra().devicesInRack(state, rackId), (d) => api.feedsOf(d).filter((f) => f === feed).length);
    },
    setFeed(state, devId, psuIdx, feed) {
      const dev = infra().deviceById(state, devId);
      if (!dev) return fail('Equipamento não encontrado.');
      if (feed !== 'A' && feed !== 'B') return fail('PDU inválida.');
      const feeds = api.feedsOf(dev);
      if (psuIdx < 0 || psuIdx >= feeds.length) return fail('Fonte inexistente.');
      if (feeds[psuIdx] === feed) return fail('A fonte já está nessa PDU.');
      const rack = infra().floorById(state, dev.rackId);
      if (api.outletsUsed(state, rack.id, feed) >= D.pduOutlets[rack.model]) return fail('PDU-' + feed + ' sem tomadas livres.');
      feeds[psuIdx] = feed;
      dev.feeds = feeds;
      DCT.log(state, 'info', dev.name + ' PSU' + (psuIdx + 1) + ' ligada na PDU-' + feed + ' de ' + rack.name + '.');
      return ok(dev.name + ' PSU' + (psuIdx + 1) + ' → PDU-' + feed + '.');
    },
    /** Carga atual por PDU (kW). A carga de cada equipamento divide-se entre suas fontes ativas. */
    pduLoad(state, rack) {
      const out = { A: 0, B: 0, cap: EQ[rack.model].maxKW, outlets: D.pduOutlets[rack.model] };
      const tripped = api.trippedFeeds(state, rack.id);
      for (const d of infra().devicesInRack(state, rack.id)) {
        if (!DCT.sim.power.deviceRunning(state, d)) continue;
        const failed = api.failedPsus(state, d);
        const active = api.feedsOf(d).filter((f, i) => !failed.has(i) && !tripped.includes(f));
        const kw = DCT.sim.hw.actualW(state, d) / 1000;
        for (const f of active) out[f] += kw / active.length;
      }
      out.outletsA = api.outletsUsed(state, rack.id, 'A');
      out.outletsB = api.outletsUsed(state, rack.id, 'B');
      out.tripped = tripped;
      return out;
    },

    // ---------------- Topologia ----------------
    compute(state) {
      const I = infra();
      const P = DCT.sim.power;
      const plan = DCT.data.ispPlans[state.isp.plan];
      const byId = {};
      for (const d of state.devices) byId[d.id] = d;
      const running = {};
      for (const d of state.devices) running[d.id] = P.deviceRunning(state, d);

      // Grafo de dados (cabos íntegros entre equipamentos ligados; a gerência OOB não transporta dados).
      const adj = {};
      for (const c of state.cables) {
        const A = byId[c.a.dev], B = byId[c.b.dev];
        if (!A || !B || c.status !== 'ok' || !running[A.id] || !running[B.id]) continue;
        if (ifaceOf(A, c.a.iface).mgmt || ifaceOf(B, c.b.iface).mgmt) continue;
        if (api.ifaceState(state, A.id, c.a.iface) !== 'up' || api.ifaceState(state, B.id, c.b.iface) !== 'up') continue;
        const mbps = Math.min(ifaceOf(A, c.a.iface).mbps, ifaceOf(B, c.b.iface).mbps);
        (adj[A.id] = adj[A.id] || []).push({ to: B.id, cable: c.id, mbps });
        (adj[B.id] = adj[B.id] || []).push({ to: A.id, cable: c.id, mbps });
      }

      // Circuito ativo: principal ou, em falha, o redundante.
      const t = state.isp.term, r = state.isp.redundantTerm;
      const routers = I.devicesOf(state, 'router');
      const coreUp = routers.some((x) => running[x.id]);
      let active = null, internetReason = '';
      const usable = (term) => term && byId[term.dev] && running[term.dev] && api.ifaceState(state, term.dev, term.iface) === 'up';
      const suspended = !!(state.security && state.security.suspended); // operadora cortou por abuso (botnet)
      if (!plan.mbps) internetReason = 'Sem link de internet';
      else if (state.isp.up && !suspended && usable(t)) active = { term: t, role: 'primary' };
      else if (state.isp.redundant && state.isp.up2 !== false && usable(r)) active = { term: r, role: 'redundant' };
      else if (!routers.length) internetReason = 'Sem roteador funcionando';
      else if (!t) internetReason = 'Circuito da operadora não terminado em um roteador';
      else if (!state.isp.up) internetReason = 'Link de internet fora do ar';
      else if (suspended) internetReason = 'Circuito suspenso pela operadora (abuso)';
      else internetReason = 'Roteador de borda inoperante';
      // Sem internet local: sai pela outra ponta do DCI (backhaul até outro site)
      let viaDci = null;
      if (!active && coreUp && !(state.security && state.security.suspended) && DCT.sim.dci) {
        viaDci = DCT.sim.dci.backhaul(state);
        if (viaDci) { active = { term: { dev: routers.find((x) => running[x.id]).id, iface: null }, role: 'dci' }; internetReason = ''; }
      }

      const source = active ? byId[active.term.dev] : null;
      const portMbps = viaDci ? viaDci.mbps : active ? ifaceOf(source, active.term.iface).mbps : 0;
      const routerMbps = source ? EQ[source.model].throughputMbps : 0;
      let linkMbps = viaDci ? Math.min(viaDci.mbps, routerMbps) : active ? Math.min(plan.mbps * DCT.sim.mods.mult(state, 'linkMbps'), portMbps, routerMbps) : 0;
      // BGP multihomed (ASN próprio + dois circuitos): o prefixo sai pelas duas operadoras e os links somam
      let activeActive = false;
      if (active && active.role === 'primary' && DCT.sim.bgp.multihomed(state) && state.isp.up2 !== false && usable(r)) {
        const src2 = byId[r.dev], port2 = ifaceOf(src2, r.iface).mbps;
        const rtCap = src2.id === source.id ? routerMbps : routerMbps + EQ[src2.model].throughputMbps;
        linkMbps = Math.min(plan.mbps * 2 * DCT.sim.mods.mult(state, 'linkMbps'), portMbps + port2, rtCap);
        activeActive = true;
      }

      // Busca em largura a partir do roteador de borda (servidores são folhas).
      const parent = {};
      const reached = new Set();
      if (source) {
        reached.add(source.id);
        const queue = [source.id];
        while (queue.length) {
          const id = queue.shift();
          for (const e of adj[id] || []) {
            if (reached.has(e.to)) continue;
            reached.add(e.to);
            parent[e.to] = { from: id, cable: e.cable, mbps: e.mbps };
            if (cat(byId[e.to]) !== 'server') queue.push(e.to);
          }
        }
      }
      // Alcance interno (rede local a partir de qualquer roteador ligado), usado pelo terminal.
      const lan = new Set();
      const lanParent = {};
      const lq = [];
      for (const rt of routers) if (running[rt.id]) { lan.add(rt.id); lq.push(rt.id); }
      while (lq.length) {
        const id = lq.shift();
        for (const e of adj[id] || []) {
          if (lan.has(e.to)) continue;
          lan.add(e.to);
          lanParent[e.to] = { from: id, cable: e.cable, mbps: e.mbps };
          if (cat(byId[e.to]) !== 'server') lq.push(e.to);
        }
      }
      const pathOf = (id) => {
        const p = [];
        for (let cur = id; parent[cur]; cur = parent[cur].from) p.push(parent[cur]);
        return p;
      };

      // Carga por cabo: demanda dos contratos dos servidores alcançados.
      const demand = {};
      for (const c of state.contracts) demand[c.serverId] = (demand[c.serverId] || 0) + c.req.mbps;
      const cableLoad = {};
      for (const id of reached) {
        if (cat(byId[id]) !== 'server' || !demand[id]) continue;
        for (const hop of pathOf(id)) cableLoad[hop.cable] = (cableLoad[hop.cable] || 0) + demand[id];
      }

      const dataCables = (dev) => api.cablesOf(state, dev.id).filter((c) => {
        const end = c.a.dev === dev.id ? c.a : c.b;
        return !ifaceOf(dev, end.iface).mgmt;
      });
      /** Motivo local de desconexão (cabos e vizinhos), antes de olhar a internet. */
      const localReason = (dev, peerWord) => {
        const cs = dataCables(dev);
        if (!cs.length) return cat(dev) === 'server' ? 'Sem cabo de rede' : 'Sem uplink (conecte a um roteador)';
        if (cs.every((c) => c.status !== 'ok')) return 'Cabo de rede com defeito';
        const portDown = (c) => api.ifaceState(state, c.a.dev, c.a.iface) !== 'up' || api.ifaceState(state, c.b.dev, c.b.iface) !== 'up';
        if (cs.every((c) => c.status !== 'ok' || portDown(c))) {
          const c = cs.find(portDown);
          const st = api.ifaceState(state, c.a.dev, c.a.iface) !== 'up' ? api.ifaceState(state, c.a.dev, c.a.iface) : api.ifaceState(state, c.b.dev, c.b.iface);
          return st === 'err-disabled' ? 'Porta do switch em err-disable' : 'Porta desativada (shutdown)';
        }
        if (cs.every((c) => !running[api.peerOf(c, dev.id).dev])) return peerWord + ' inoperante';
        return '';
      };

      const serverNet = {};
      for (const s of I.servers(state)) {
        if (reached.has(s.id)) {
          const path = pathOf(s.id);
          let factor = 1;
          for (const hop of path) {
            const load = cableLoad[hop.cable] || 0;
            if (load > hop.mbps) factor = Math.min(factor, hop.mbps / load);
          }
          serverNet[s.id] = { connected: true, reason: '', mbps: path.length ? path[0].mbps : 0, path: path.map((h) => h.cable), factor, links: dataCables(s).filter((c) => c.status === 'ok').length };
        } else {
          const reason = localReason(s, 'Switch') || internetReason || 'Sem rota até o roteador de borda';
          serverNet[s.id] = { connected: false, reason, mbps: 0, path: [], factor: 0, links: dataCables(s).filter((c) => c.status === 'ok').length };
        }
      }

      const switchInfo = {};
      for (const sw of I.devicesOf(state, 'switch')) {
        const ports = interfaces(sw).length;
        const used = api.portsUsed(state, sw);
        const connected = reached.has(sw.id);
        let reason = '';
        if (!connected) {
          if (!running[sw.id]) reason = 'Switch inoperante';
          else reason = localReason(sw, 'Roteador') || internetReason || 'Sem rota até o roteador de borda';
        }
        switchInfo[sw.id] = { connected, reason, ports, portsUsed: used, uplinkMbps: parent[sw.id] ? parent[sw.id].mbps : 0, uplinkLoad: parent[sw.id] ? (cableLoad[parent[sw.id].cable] || 0) : 0 };
      }

      let routerPorts = 0, routerPortsUsed = 0;
      for (const rt of routers) { routerPorts += interfaces(rt).length; routerPortsUsed += api.portsUsed(state, rt); }

      return {
        coreUp, internetUp: !!active && linkMbps > 0, internetReason, activeCircuit: active ? active.role : null, activeActive, viaDci,
        sourceId: source ? source.id : null, linkMbps, planMbps: plan.mbps, portMbps, routerMbps,
        serverNet, switchInfo, cableLoad, reached, lan, parent: lanParent, routerPorts, routerPortsUsed,
      };
    },

    // ---------------- IPAM ----------------
    prefixHosts(p) {
      const { net, size, len } = parsePrefix(p.prefix);
      return len >= 31 ? { first: net, last: net + size - 1 } : { first: net + 1, last: net + size - 2 };
    },
    prefixUsage(state, p) {
      const h = api.prefixHosts(p);
      return { used: state.ipam.ips.filter((i) => i.prefixId === p.id).length, total: h.last - h.first + 1 };
    },
    allocIp(state, prefixId, fields) {
      const p = state.ipam.prefixes.find((x) => x.id === prefixId);
      if (!p) return null;
      const used = new Set(state.ipam.ips.filter((i) => i.prefixId === p.id).map((i) => ip2n(i.address)));
      const h = api.prefixHosts(p);
      for (let n = h.first; n <= h.last; n++) {
        if (used.has(n)) continue;
        const ip = Object.assign({ id: DCT.state.newId(state, 'A'), address: n2ip(n), len: parsePrefix(p.prefix).len, prefixId: p.id, dev: null, iface: null, tenant: null, role: 'host', desc: '' }, fields);
        state.ipam.ips.push(ip);
        return ip;
      }
      return null;
    },
    prefixByRole(state, role) { return state.ipam.prefixes.find((p) => p.role === role) || null; },
    publicPrefixes(state) { return state.ipam.prefixes.filter((p) => p.role === 'public'); },
    publicFree(state) { return U.sum(api.publicPrefixes(state), (p) => { const u = api.prefixUsage(state, p); return u.total - u.used; }); },
    publicTotal(state) { return U.sum(api.publicPrefixes(state), (p) => api.prefixUsage(state, p).total); },

    /** Bloco IPv4 incluso no link dedicado (criado ao contratar o primeiro plano). */
    ensureIspBlock(state) {
      if (state.ipam.prefixes.some((p) => p.role === 'public' && p.source === 'isp')) return;
      const b = D.ispBlock;
      state.ipam.prefixes.push({ id: DCT.state.newId(state, 'P'), prefix: b.base + '/' + b.len, vlan: null, role: 'public', source: 'isp', tenant: null, monthly: 0, desc: 'Bloco IPv4 incluso no link (' + DCT.sim.network.providerName(state, 'primary') + ')' });
      api.moveGatewayIp(state);
      DCT.log(state, 'info', 'Bloco IPv4 ' + b.base + '/' + b.len + ' alocado pela operadora.');
    },
    /** O 1º endereço do bloco da operadora é o gateway, na porta WAN do roteador. */
    moveGatewayIp(state) {
      const p = state.ipam.prefixes.find((x) => x.role === 'public' && x.source === 'isp');
      if (!p) return;
      let gw = state.ipam.ips.find((i) => i.prefixId === p.id && i.role === 'gateway');
      if (!gw) gw = api.allocIp(state, p.id, { role: 'gateway', desc: 'Gateway (WAN)' });
      if (gw) { gw.dev = state.isp.term ? state.isp.term.dev : null; gw.iface = state.isp.term ? state.isp.term.iface : null; }
    },
    buyBlock(state, kind) {
      const b = D.extraBlocks[kind];
      if (!b) return fail('Bloco inválido.');
      if (state.isp.plan === 'none') return fail('Contrate um link de internet antes de pedir blocos IPv4.');
      const size = Math.pow(2, 32 - b.len);
      const base = ip2n(D.extraBase);
      const taken = state.ipam.prefixes.filter((p) => p.source === 'extra').map((p) => parsePrefix(p.prefix));
      let off = null;
      for (let o = 0; o + size <= 256; o += size) {
        if (!taken.some((t) => t.net < base + o + size && base + o < t.net + t.size)) { off = o; break; }
      }
      if (off === null) return fail('A operadora não tem mais blocos IPv4 disponíveis.');
      const prefix = n2ip(base + off) + '/' + b.len;
      state.ipam.prefixes.push({ id: DCT.state.newId(state, 'P'), prefix, vlan: null, role: 'public', source: 'extra', tenant: null, monthly: b.monthly, desc: 'Bloco IPv4 adicional' });
      DCT.log(state, 'info', 'Bloco IPv4 adicional ' + prefix + ' contratado (' + U.fmtMoney(b.monthly) + '/mês).');
      return ok('Bloco ' + prefix + ' contratado.');
    },
    releaseBlock(state, prefixId) {
      const p = state.ipam.prefixes.find((x) => x.id === prefixId);
      if (!p || p.source !== 'extra') return fail('Só blocos adicionais podem ser devolvidos.');
      if (state.ipam.ips.some((i) => i.prefixId === p.id)) return fail('O bloco tem endereços em uso.');
      state.ipam.prefixes.splice(state.ipam.prefixes.indexOf(p), 1);
      DCT.log(state, 'info', 'Bloco IPv4 ' + p.prefix + ' devolvido à operadora.');
      return ok('Bloco ' + p.prefix + ' devolvido.');
    },
    monthlyIpCost(state) { return U.sum(state.ipam.prefixes, (p) => p.monthly || 0); },

    /** Tenant de um contrato: VLAN própria, prefixo privado e IPs públicos no servidor. */
    canAssignTenant(state, req) {
      const need = req.ips || 1;
      const free = api.publicFree(state);
      if (!api.publicPrefixes(state).length) return fail('Sem bloco IPv4 público: contrate um link de internet.');
      if (free < need) return fail('IPv4 público insuficiente: o contrato exige ' + need + ' endereço(s) e há ' + free + ' livre(s). Contrate um bloco adicional em DCIM › IPAM.');
      return ok('');
    },
    assignTenant(state, contract) {
      const v = api.canAssignTenant(state, contract.req);
      if (!v.ok) return v;
      const ipam = state.ipam;
      const vid = ipam.nextVlan++;
      const slug = contract.client.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 18);
      ipam.vlans.push({ id: DCT.state.newId(state, 'V'), vid, name: slug, tenant: contract.id, desc: contract.client });
      const n = ipam.nextTenantNet++;
      ipam.prefixes.push({ id: DCT.state.newId(state, 'P'), prefix: '172.16.' + (n % 256) + '.0/24', vlan: vid, role: 'tenant', tenant: contract.id, monthly: 0, desc: 'Rede privada de ' + contract.client });
      const srv = infra().deviceById(state, contract.serverId);
      const iface = srv ? (interfaces(srv).find((i) => !i.mgmt) || {}).name : null;
      let need = contract.req.ips || 1;
      for (const p of api.publicPrefixes(state)) {
        while (need > 0 && api.allocIp(state, p.id, { dev: contract.serverId, iface, tenant: contract.id, role: 'vip', desc: contract.client })) need--;
      }
      contract.vlan = vid;
      return ok('');
    },
    releaseTenant(state, contractId) {
      const ipam = state.ipam;
      ipam.ips = ipam.ips.filter((i) => i.tenant !== contractId);
      ipam.prefixes = ipam.prefixes.filter((p) => p.tenant !== contractId);
      ipam.vlans = ipam.vlans.filter((v) => v.tenant !== contractId);
    },
    moveTenant(state, contract) {
      const srv = infra().deviceById(state, contract.serverId);
      const iface = srv ? (interfaces(srv).find((i) => !i.mgmt) || {}).name : null;
      for (const ip of state.ipam.ips) if (ip.tenant === contract.id && ip.role === 'vip') { ip.dev = contract.serverId; ip.iface = iface; }
    },

    // ---------------- Ciclo de vida dos equipamentos ----------------
    onInstall(state, dev) {
      dev.feeds = api.feedsOf(dev);
      const c = cat(dev);
      const mgmt = api.prefixByRole(state, 'mgmt');
      const bmc = interfaces(dev).find((i) => i.mgmt);
      if (mgmt) api.allocIp(state, mgmt.id, { dev: dev.id, iface: bmc ? bmc.name : 'mgmt0', role: 'mgmt', desc: dev.name + ' gerência' });
      if (c === 'server') {
        const p = api.prefixByRole(state, 'servers');
        const data = interfaces(dev).find((i) => !i.mgmt);
        if (p) api.allocIp(state, p.id, { dev: dev.id, iface: data ? data.name : null, role: 'primary', desc: dev.name });
      }
      if (c === 'router') for (const ip of state.ipam.ips) if (ip.role === 'gateway' && !ip.dev && ip.iface && ip.iface.startsWith('vlan')) ip.dev = dev.id;
      dev.bootAt = state.time.hour;
      if (state.settings.autoCable) api.autoConnect(state, dev);
    },
    onUninstall(state, dev) {
      const cl = DCT.sim.virt.clusterOf(state, dev.id);
      if (cl) {
        cl.hosts = cl.hosts.filter((x) => x !== dev.id);
        if (cl.hosts.length < 2) state.clusters = state.clusters.filter((c) => c !== cl);
        DCT.log(state, 'warn', dev.name + ' removido do cluster ' + cl.name + ' (desinstalado).');
      }
      delete dev.maint;
      for (const c of api.cablesOf(state, dev.id)) api.disconnect(state, c.id, { quiet: true });
      delete state.ifDown[dev.id];
      delete state.syslog[dev.id];
      for (const key of ['term', 'redundantTerm']) {
        if (state.isp[key] && state.isp[key].dev === dev.id) {
          state.isp[key] = null;
          DCT.log(state, 'warn', 'Circuito ' + (key === 'term' ? 'principal' : 'redundante') + ' ficou sem terminação: ' + dev.name + ' foi removido.');
        }
      }
      state.ipam.ips = state.ipam.ips.filter((i) => !(i.dev === dev.id && i.role !== 'vip' && i.role !== 'gateway'));
      for (const i of state.ipam.ips) if (i.dev === dev.id && i.role === 'gateway') { i.dev = null; i.iface = null; }
    },

    /** O BMC do equipamento está acessível pela rede de gerência? */
    oobReachable(state, dev) {
      const bmc = interfaces(dev).find((i) => i.mgmt);
      if (!bmc) return false;
      const c = api.cableOn(state, dev.id, bmc.name);
      if (!c || c.status !== 'ok') return false;
      const pe = api.peerOf(c, dev.id, bmc.name);
      const peer = infra().deviceById(state, pe.dev);
      return !!peer && DCT.sim.power.deviceRunning(state, peer) && api.ifaceState(state, peer.id, pe.iface) === 'up';
    },

    /** Converte um save v2 (sem DCIM): cabeia tudo, endereça e cria os tenants. */
    migrateV2(state) {
      state.ipam = { vlans: [], prefixes: [], ips: [], nextVlan: 100, nextTenantNet: 0 };
      state.cables = [];
      state.isp.term = null;
      state.isp.redundantTerm = null;
      api.initState(state);
      const order = ['router', 'switch', 'server'];
      const devs = state.devices.slice().sort((a, b) => order.indexOf(cat(a)) - order.indexOf(cat(b)));
      for (const d of devs) {
        d.feeds = api.feedsOf(d);
        const auto = state.settings.autoCable;
        state.settings.autoCable = false;
        api.onInstall(state, d);
        state.settings.autoCable = auto;
      }
      for (const d of devs) api.autoConnect(state, d, { free: true, quiet: true });
      if (state.isp.plan !== 'none') api.ensureIspBlock(state);
      for (const o of state.offers) o.req.ips = o.req.ips || D.publicIps[o.type] || 1;
      for (const c of state.contracts) {
        c.req.ips = c.req.ips || D.publicIps[c.type] || 1;
        while (api.publicFree(state) < c.req.ips && api.buyBlock(state, 'b28').ok) { /* blocos extras para acomodar os contratos */ }
        api.assignTenant(state, c);
      }
      DCT.log(state, 'info', 'Save convertido para o modelo DCIM/IPAM: equipamentos cabeados e endereçados automaticamente.');
    },
  };

  function fmtMbps(m) { return m >= 1000 ? U.fmtNum(m / 1000) + ' Gbps' : m + ' Mbps'; }
  api.fmtMbps = fmtMbps;
  return api;
})();
