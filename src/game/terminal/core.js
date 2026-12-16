/**
 * Terminal simulado: núcleo.
 *
 * Cada sessão é uma pilha de contextos (NOC → ssh em um host → console…).
 * Os módulos de sistema operacional (linux, bmc, netos) registram um "shell"
 * em DCT.term.shells[kind] com:
 *   prompt(env)            → texto do prompt
 *   exec(env, argv, line)  → executa um comando (escreve com env.out/err/…)
 *   complete(env, tokens)  → candidatos para o último token (Tab)
 *   help(env)              → linhas de ajuda
 *
 * Tudo é lido do estado e do snapshot da simulação, e os comandos que mudam
 * algo chamam as ações da simulação (DCT.sim.*). Saída: lista de linhas, cada
 * uma string ou { t, c } (c = classe: err, ok, warn, dim, hl, b).
 */
globalThis.DCT = globalThis.DCT || {};

DCT.term = (function () {
  const EQ = DCT.data.equipment;
  const D = DCT.data.dcim;
  const U = DCT.util;
  const dcim = () => DCT.sim.dcim;
  const infra = () => DCT.sim.infra;
  const shells = {};

  // ---------------- Utilidades determinísticas ----------------
  function hash(str) {
    let h = 2166136261;
    str = String(str);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  const hex2 = (n) => (n & 255).toString(16).padStart(2, '0');
  const OUI = {
    Dell: 'b0:7b:25', HPE: '94:40:c9', Lenovo: '08:94:ef', Supermicro: '3c:ec:ef',
    MikroTik: '48:a9:8a', Cisco: '70:7d:b9', Juniper: '3c:61:04', Mellanox: 'b8:59:9f', Intel: 'b4:96:91', QEMU: '52:54:00',
  };
  function mac(seed, vendor) {
    const h = hash(seed);
    return (OUI[vendor] || '02:00:00') + ':' + hex2(h >> 16) + ':' + hex2(h >> 8) + ':' + hex2(h);
  }
  const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  function code(seed, n, chars) {
    chars = chars || ALNUM;
    let h = hash(seed), s = '';
    for (let i = 0; i < n; i++) { s += chars[h % chars.length]; h = hash(h + ':' + i); }
    return s;
  }
  /** Número de série no formato de cada fabricante. */
  function serial(dev) {
    const v = EQ[dev.model].vendor;
    const s = 'sn:' + dev.id;
    if (v === 'Dell') return code(s, 7);
    if (v === 'HPE') return 'CZ' + code(s, 8, '0123456789ABCDEFGHJKLMNPRSTUVWXYZ');
    if (v === 'Lenovo') return 'J30' + code(s, 5);
    if (v === 'Supermicro') return 'S' + code(s, 9, '0123456789');
    if (v === 'MikroTik') return 'HF' + code(s, 8, '0123456789ABCDEF');
    if (v === 'Cisco') return 'FOC' + code(s, 4, '0123456789') + code(s + 'b', 4);
    if (v === 'Juniper') return 'WJ' + code(s, 4, '0123456789') + code(s + 'b', 4, '0123456789');
    return code(s, 10);
  }
  const pad = (s, n) => { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); };
  const lpad = (s, n) => { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; };
  /** Tabela com colunas alinhadas (larguras automáticas). align: 'l' | 'r' por coluna. */
  function table(header, rows, align, gap) {
    gap = gap == null ? 2 : gap;
    const all = header ? [header].concat(rows) : rows;
    const w = [];
    for (const r of all) r.forEach((c, i) => { w[i] = Math.max(w[i] || 0, String(c).length); });
    const fmt = (r) => r.map((c, i) => (align && align[i] === 'r' ? lpad(c, w[i]) : pad(c, w[i]))).join(' '.repeat(gap)).replace(/\s+$/, '');
    return all.map(fmt);
  }
  /** Tamanho legível estilo coreutils (-h): base 1024, 1 casa abaixo de 10. */
  function human(gb) {
    const units = ['K', 'M', 'G', 'T', 'P'];
    let v = gb * 1024 * 1024, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    if (v === 0) return '0';
    return (v < 10 ? (Math.ceil(v * 10) / 10).toFixed(1) : String(Math.ceil(v))) + units[i];
  }

  // ---------------- Tempo ----------------
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  /** Data/hora de jogo; minutos/segundos vêm do relógio da sessão ou de uma semente. */
  function clock(hour, sec) {
    const p = U.dateParts(hour);
    sec = Math.max(0, Math.min(3599, Math.floor(sec || 0)));
    return { Y: p.year, M: p.month, D: p.day, hh: p.hh, mm: Math.floor(sec / 60), ss: sec % 60, dow: DOW[(p.totalDays + 4) % 7], mon: MON[p.month - 1] };
  }
  const z2 = (n) => String(n).padStart(2, '0');
  const isoTime = (c) => c.Y + '-' + z2(c.M) + '-' + z2(c.D) + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss);
  const sysTime = (c) => c.mon + ' ' + String(c.D).padStart(2, ' ') + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss);
  /** Segundo "dentro da hora" para um evento de log (determinístico). */
  const evSec = (ev, i) => hash(ev.h + ':' + ev.ev + ':' + (ev.iface || '') + ':' + (i || 0)) % 3600;
  function uptimeText(hours) {
    const d = Math.floor(hours / 24), h = hours % 24;
    return { d, h, text: (d ? d + (d === 1 ? ' day, ' : ' days, ') : '') + h + ':' + z2(7) };
  }

  // ---------------- Inventário e endereçamento ----------------
  // Servidores: o shell segue o SO instalado (Windows Server → PowerShell; Linux → bash).
  const osOf = (dev) => (EQ[dev.model].category === 'server' && DCT.sim.hw.isWindows(dev) ? 'windows' : D.os[dev.model]);
  const cat = (dev) => EQ[dev.model].category;
  const hostName = (dev) => (cat(dev) === 'server' ? dev.name.toLowerCase() : dev.name);
  const ipsOf = (state, devId) => state.ipam.ips.filter((i) => i.dev === devId);
  function mgmtIp(state, dev) { const i = ipsOf(state, dev.id).find((x) => x.role === 'mgmt'); return i ? i.address : null; }
  function primaryIp(state, dev) {
    if (cat(dev) !== 'server') return mgmtIp(state, dev);
    const i = ipsOf(state, dev.id).find((x) => x.role === 'primary');
    return i ? i.address : null;
  }
  const NOC = { name: 'noc-jump01', ip: '10.0.0.250' };

  /**
   * Resolve um nome ou IP: { dev, target: 'host' | 'bmc' | 'vip' | 'internet' | 'noc', ip, contract? }.
   * Aceita SRV-01, srv-01, srv-01-idrac / -ilo / -xcc / -bmc e qualquer IP do IPAM.
   */
  function resolve(state, q) {
    if (!q) return null;
    q = String(q).trim().replace(/^[a-z]+@/i, '');
    const lq = q.toLowerCase();
    if (lq === NOC.name || lq === NOC.ip || lq === 'localhost' || lq === '127.0.0.1') return { target: 'noc', ip: NOC.ip };
    for (const d of state.devices) {
      const n = d.name.toLowerCase();
      if (lq === n) return { dev: d, target: 'host', ip: primaryIp(state, d) };
      if (cat(d) === 'server') {
        const bmc = dcim().interfaces(d).find((i) => i.mgmt);
        if (bmc && (lq === n + '-' + bmc.name.toLowerCase() || lq === n + '-bmc' || lq === n + '-mgmt')) return { dev: d, target: 'bmc', ip: mgmtIp(state, d) };
      }
    }
    const ip = state.ipam.ips.find((i) => i.address === q);
    if (ip) {
      const d = ip.dev ? infra().deviceById(state, ip.dev) : null;
      if (ip.role === 'vip') return { dev: d, target: 'vip', ip: q, contract: ip.tenant };
      if (!d) return null;
      if (ip.role === 'mgmt' && cat(d) === 'server') return { dev: d, target: 'bmc', ip: q };
      return { dev: d, target: 'host', ip: q };
    }
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(q)) {
      const priv = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(q);
      return priv ? null : { target: 'internet', ip: q };
    }
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(q)) return { target: 'internet', ip: '142.250.' + (hash(q) % 200) + '.' + (hash(q + 'x') % 250 + 2), name: q };
    return null;
  }

  // ---------------- Alcance ----------------
  function snapOf(state) { return DCT.sim.snapshot(state); }
  /** Plano de dados/gerência in-band: host ligado e alcançável a partir de um roteador. */
  function hostUp(state, snap, dev) {
    return DCT.sim.power.deviceRunning(state, dev) && !(dev.bootUntil > state.time.hour) && snap.net.lan.has(dev.id);
  }
  /** BMC: energia standby nas fontes + porta de gerência num switch alcançável. */
  function bmcUp(state, snap, dev) {
    if (cat(dev) !== 'server' || !state.power.itPowered || !dcim().powerFeedOk(state, dev)) return false;
    if (!dcim().oobReachable(state, dev)) return false;
    const bmc = dcim().interfaces(dev).find((i) => i.mgmt);
    const c = dcim().cableOn(state, dev.id, bmc.name);
    const peer = dcim().peerOf(c, dev.id, bmc.name);
    return snap.net.lan.has(peer.dev);
  }
  /** Saltos do roteador até o equipamento (via árvore da LAN). */
  function lanPath(snap, devId) {
    const hops = [];
    for (let cur = devId; snap.net.parent[cur]; cur = snap.net.parent[cur].from) hops.unshift(snap.net.parent[cur].from);
    return hops;
  }
  /** Um destino responde? Retorna { ok, why, hops: [dev…] }. */
  function reach(state, snap, r) {
    if (!r) return { ok: false, why: 'unknown' };
    if (r.target === 'noc') return { ok: true, hops: [] };
    if (r.target === 'internet') {
      return snap.net.internetUp ? { ok: true, hops: lanPath(snap, snap.net.sourceId).concat(snap.net.sourceId ? [infra().deviceById(state, snap.net.sourceId)].map((d) => d.id) : []), internet: true } : { ok: false, why: snap.net.coreUp ? 'wan' : 'noroute' };
    }
    const dev = r.dev;
    if (!snap.net.coreUp) return { ok: false, why: 'noroute' };
    if (r.target === 'bmc') {
      if (!bmcUp(state, snap, dev)) return { ok: false, why: 'down' };
      const bmc = dcim().interfaces(dev).find((i) => i.mgmt);
      const peer = dcim().peerOf(dcim().cableOn(state, dev.id, bmc.name), dev.id, bmc.name);
      return { ok: true, hops: lanPath(snap, peer.dev).concat([peer.dev]) };
    }
    if (r.target === 'vip') {
      const c = state.contracts.find((x) => x.id === r.contract);
      const st = c ? DCT.sim.vms.state(state, c) : 'shut off';
      if (!dev || !hostUp(state, snap, dev) || st !== 'running') return { ok: false, why: 'down' };
      return { ok: true, hops: lanPath(snap, dev.id) };
    }
    if (!hostUp(state, snap, dev)) return { ok: false, why: 'down' };
    return { ok: true, hops: lanPath(snap, dev.id) };
  }

  /** Estado de uma porta: { st: connected | notconnect | disabled | err-disabled, mbps, peer, cable, circuit }. */
  function portStatus(state, dev, ifName) {
    const ifc = dcim().ifaceOf(dev, ifName);
    const adm = dcim().ifaceState(state, dev.id, ifName);
    const cable = dcim().cableOn(state, dev.id, ifName);
    const circuit = dcim().circuitOn(state, dev.id, ifName);
    const peer = cable ? dcim().peerOf(cable, dev.id, ifName) : null;
    const base = { mbps: ifc ? ifc.mbps : 0, cable, circuit, peer, type: ifc ? ifc.type : '' };
    if (adm === 'admin-down') return Object.assign(base, { st: 'disabled' });
    if (adm === 'err-disabled') return Object.assign(base, { st: 'err-disabled' });
    if (!DCT.sim.power.deviceRunning(state, dev)) return Object.assign(base, { st: 'notconnect' });
    if (circuit) {
      const up = circuit === 'primary' ? state.isp.up && state.isp.plan !== 'none' : !!state.isp.redundant;
      return Object.assign(base, { st: up ? 'connected' : 'notconnect' });
    }
    if (!cable || cable.status !== 'ok') return Object.assign(base, { st: 'notconnect' });
    const pd = infra().deviceById(state, peer.dev);
    const peerIf = dcim().ifaceOf(pd, peer.iface);
    let peerOn = DCT.sim.power.deviceRunning(state, pd);
    if (peerIf && peerIf.mgmt) peerOn = state.power.itPowered && dcim().powerFeedOk(state, pd); // BMC em standby
    if (!peerOn || dcim().ifaceState(state, pd.id, peer.iface) !== 'up') return Object.assign(base, { st: 'notconnect' });
    return Object.assign(base, { st: 'connected', mbps: Math.min(ifc.mbps, peerIf.mbps) });
  }

  // ---------------- Ping / traceroute (estilo iputils) ----------------
  function rtt(state, snap, r, hops, seq) {
    const base = r.target === 'internet' ? 9 + (hash(r.ip) % 18) : 0.18 + hops * 0.09;
    let load = 1;
    if (r.target === 'internet' && snap.congestion > 0.85) load += (snap.congestion - 0.85) * 40;
    const jitter = (hash(state.time.hour + ':' + r.ip + ':' + seq) % 1000) / 1000;
    return base * load * (1 + jitter * 0.25);
  }
  const ms = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(3));
  function ping(env, arg, opts) {
    const { state, snap } = env;
    const count = Math.max(1, Math.min(10, (opts && opts.count) || 4));
    const src = (opts && opts.src) || NOC.ip;
    const r = resolve(state, arg);
    if (!r) { env.err('ping: ' + arg + ': Name or service not known'); return; }
    const ip = r.ip || '0.0.0.0';
    const label = r.target === 'internet' ? (r.name || ip) : arg;
    env.out('PING ' + label + ' (' + ip + ') 56(84) bytes of data.');
    const res = reach(state, snap, r);
    const ttl = r.target === 'internet' ? 116 : 64 - Math.max(0, (res.hops || []).filter((id) => { const d = infra().deviceById(state, id); return d && cat(d) === 'router'; }).length - 1);
    const times = [];
    if (res.ok) {
      for (let i = 1; i <= count; i++) {
        const t = rtt(state, snap, r, (res.hops || []).length, i);
        times.push(t);
        env.out('64 bytes from ' + ip + ': icmp_seq=' + i + ' ttl=' + ttl + ' time=' + ms(t) + ' ms');
      }
    } else if (res.why === 'noroute' || res.why === 'wan') {
      if (res.why === 'noroute') { env.err('ping: connect: Network is unreachable'); return; }
    } else {
      for (let i = 1; i <= Math.min(3, count); i++) env.err('From ' + src + ' icmp_seq=' + i + ' Destination Host Unreachable');
    }
    env.out('');
    env.out('--- ' + label + ' ping statistics ---');
    const recv = times.length;
    env.out(count + ' packets transmitted, ' + recv + ' received' + (recv ? '' : (res.why === 'wan' ? '' : ', +' + Math.min(3, count) + ' errors')) + ', ' + Math.round(100 * (count - recv) / count) + '% packet loss, time ' + ((count - 1) * 1001 + 3) + 'ms', recv ? null : 'err');
    if (recv) {
      const avg = times.reduce((a, b) => a + b, 0) / recv;
      const mdev = Math.sqrt(times.reduce((a, b) => a + (b - avg) * (b - avg), 0) / recv);
      env.out('rtt min/avg/max/mdev = ' + ms(Math.min(...times)) + '/' + ms(avg) + '/' + ms(Math.max(...times)) + '/' + ms(mdev) + ' ms');
    }
  }
  function traceroute(env, arg) {
    const { state, snap } = env;
    const r = resolve(state, arg);
    if (!r) { env.err(arg + ': Name or service not known'); env.err('Cannot handle "host" cmdline arg `' + arg + "' on position 1 (argc 1)"); return; }
    env.out('traceroute to ' + (r.name || arg) + ' (' + r.ip + '), 30 hops max, 60 byte packets');
    const res = reach(state, snap, r);
    let n = 0;
    const line = (name, ip, i) => {
      n++;
      const t = [1, 2, 3].map((k) => ms(0.2 + i * 0.12 + (hash(name + k + state.time.hour) % 100) / 400) + ' ms');
      env.out(lpad(n, 2) + '  ' + name + ' (' + ip + ')  ' + t.join('  '));
    };
    const routers = infra().devicesOf(state, 'router').filter((d) => DCT.sim.power.deviceRunning(state, d));
    const gw = routers[0];
    if (!gw) { env.out(' 1  * * *'); env.err('(sem roteador: sem gateway para a rede de gerência)'); return; }
    line('_gateway', '10.0.0.1', 0);
    if (res.ok && r.target === 'internet') {
      line('192.0.2.1', '192.0.2.1', 1);
      line('core1.fibrax.net.br', '198.18.' + (hash('c1') % 200) + '.1', 3);
      line(r.name || r.ip, r.ip, 6);
      return;
    }
    if (res.ok && r.target !== 'noc') {
      line((r.target === 'bmc' ? hostName(r.dev) + '-bmc' : r.dev ? hostName(r.dev) : r.ip) + '.dct.lan', r.ip, 1);
      return;
    }
    for (let i = n + 1; i <= n + 3; i++) env.out(lpad(i, 2) + '  * * *');
    env.err('(sem resposta a partir do gateway — verifique cabos, portas e energia do destino)');
  }

  // ---------------- Sessão ----------------
  function newSession() {
    return { stack: [{ kind: 'noc' }], history: [], secs: 0, hour: -1, n: 0 };
  }
  const top = (session) => session.stack[session.stack.length - 1];

  function makeEnv(state, session, snap, out) {
    const ctx = top(session);
    const env = {
      state, snap, session, ctx, T: api,
      dev: ctx.dev ? infra().deviceById(state, ctx.dev) : null,
      out: (t, c) => out.push(c ? { t: String(t), c } : String(t)),
      err: (t) => out.push({ t: String(t), c: 'err' }),
      ok: (t) => out.push({ t: String(t), c: 'ok' }),
      warn: (t) => out.push({ t: String(t), c: 'warn' }),
      dim: (t) => out.push({ t: String(t), c: 'dim' }),
      hl: (t) => out.push({ t: String(t), c: 'hl' }),
      lines: (arr, c) => { for (const l of arr) out.push(c ? { t: l, c } : l); },
      push: (c) => { session.stack.push(c); },
      pop: () => { if (session.stack.length > 1) session.stack.pop(); },
      now: () => clock(state.time.hour, session.secs),
      refreshSnap: () => { env.snap = snapOf(state); return env.snap; },
    };
    return env;
  }

  /** Divide a linha em tokens (aspas simples/duplas) e em estágios de pipe. */
  function tokenize(line) {
    const stages = [[]];
    let cur = '', q = null, has = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === q) q = null; else cur += ch; continue; }
      if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
      if (ch === '|') { if (has || cur) stages[stages.length - 1].push(cur); cur = ''; has = false; stages.push([]); continue; }
      if (/\s/.test(ch)) { if (has || cur) stages[stages.length - 1].push(cur); cur = ''; has = false; continue; }
      cur += ch; has = true;
    }
    if (has || cur) stages[stages.length - 1].push(cur);
    return stages;
  }

  /** Filtros de pipe: grep/include/match, exclude/except, begin, head, tail, wc -l/count, sort, uniq. */
  function applyFilter(lines, argv) {
    const cmd = (argv[0] || '').toLowerCase();
    const text = (l) => (typeof l === 'string' ? l : l.t);
    const args = argv.slice(1);
    if (['less', 'more', 'no-more', 'cat'].includes(cmd)) return lines;
    if (['grep', 'egrep', 'include', 'inc', 'i', 'match', 'except', 'exclude', 'ex', 'e', 'begin', 'b', 'section', 's'].includes(cmd)) {
      let inv = ['except', 'exclude', 'ex', 'e'].includes(cmd), ci = false;
      const pats = [];
      for (const a of args) {
        if (/^-[ivE]+$/.test(a)) { if (a.includes('i')) ci = true; if (a.includes('v')) inv = true; } else pats.push(a);
      }
      const pat = pats.join(' ');
      let re;
      try { re = new RegExp(pat, ci ? 'i' : ''); } catch (e) { re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ci ? 'i' : ''); }
      if (cmd === 'begin' || cmd === 'b') { const i = lines.findIndex((l) => re.test(text(l))); return i < 0 ? [] : lines.slice(i); }
      return lines.filter((l) => re.test(text(l)) !== inv);
    }
    const nArg = () => { const m = args.join(' ').match(/-n\s*(\d+)|-(\d+)|^(\d+)$/); return m ? +(m[1] || m[2] || m[3]) : 10; };
    if (cmd === 'head') return lines.slice(0, nArg());
    if (cmd === 'tail' || cmd === 'last') return lines.slice(-nArg());
    if ((cmd === 'wc' && args.includes('-l')) || cmd === 'count') return [cmd === 'count' ? 'Count: ' + lines.length + ' lines' : String(lines.length)];
    if (cmd === 'sort') { const s = lines.slice().sort((a, b) => text(a).localeCompare(text(b))); return args.includes('-r') ? s.reverse() : s; }
    if (cmd === 'uniq') return lines.filter((l, i) => i === 0 || text(l) !== text(lines[i - 1]));
    return [{ t: cmd + ': filtro não suportado no terminal simulado', c: 'err' }];
  }

  /** Verifica se as conexões da pilha continuam de pé (rede/energia podem ter mudado). */
  function checkStack(state, session, snap, out) {
    for (let i = 1; i < session.stack.length; i++) {
      const c = session.stack[i];
      const dev = c.dev ? infra().deviceById(state, c.dev) : null;
      let alive = !!dev;
      if (alive && c.kind === 'bmc') alive = bmcUp(state, snap, dev);
      else if (alive && c.via === 'ssh') alive = hostUp(state, snap, dev);
      if (alive && c.console) alive = bmcUp(state, snap, dev);
      if (!alive) {
        const name = dev ? hostName(dev) : 'host';
        session.stack.length = i;
        out.push({ t: c.console ? 'Console serial encerrado: a sessão com o BMC caiu.' : 'client_loop: send disconnect: Broken pipe', c: 'err' });
        out.push({ t: 'Connection to ' + name + ' closed.', c: 'dim' });
        return false;
      }
    }
    return true;
  }

  // ---------------- API ----------------
  const api = {
    shells, hash, mac, serial, code, pad, lpad, table, human, clock, isoTime, sysTime, evSec, z2, uptimeText,
    osOf, cat, hostName, ipsOf, mgmtIp, primaryIp, NOC, resolve, hostUp, bmcUp, reach, portStatus, lanPath, ping, traceroute,
    MON, DOW,

    newSession,
    makeEnv,

    prompt(state, session) {
      const env = makeEnv(state, session, null, []);
      const sh = shells[top(session).kind];
      return sh ? sh.prompt(env) : '$ ';
    },

    /** Executa uma linha. Retorna { out: linhas, clear: bool }. */
    exec(state, session, line) {
      line = String(line || '');
      const out = [];
      if (session.hour !== state.time.hour) { session.hour = state.time.hour; session.secs = hash('s' + state.time.hour) % 1800; }
      session.secs = Math.min(3599, session.secs + 3 + (hash(line + session.n) % 20));
      session.n++;
      const trimmed = line.trim();
      if (trimmed) { session.history.push(trimmed); if (session.history.length > 200) session.history.shift(); }
      let snap = snapOf(state);
      if (!checkStack(state, session, snap, out)) return { out, clear: false };
      if (!trimmed) return { out, clear: false };
      // Pendências (ex.: confirmação "yes/no", senha) recebem a linha crua.
      const ctx = top(session);
      const env = makeEnv(state, session, snap, out);
      if (ctx.pending) {
        const p = ctx.pending;
        ctx.pending = null;
        p(env, trimmed);
        api._after(state, session, out);
        return { out, clear: false };
      }
      const stages = tokenize(trimmed);
      const argv = stages[0];
      if (!argv.length) return { out, clear: false };
      const cmd = argv[0];
      if (cmd === 'clear' || cmd === 'cls' || cmd.toLowerCase() === 'clear-host') return { out: [], clear: true };
      if (cmd === 'history' && ctx.kind !== 'routeros' && !(shells[ctx.kind] && shells[ctx.kind].ownPipes)) {
        session.history.forEach((h, i) => out.push(lpad(i + 1, 5) + '  ' + h));
        return { out, clear: false };
      }
      const sh = shells[ctx.kind];
      if (!sh) return { out: [{ t: 'shell indisponível: ' + ctx.kind, c: 'err' }], clear: false };
      const buf = [];
      const env2 = makeEnv(state, session, snap, buf);
      try {
        sh.exec(env2, argv, trimmed, stages);
      } catch (e) {
        buf.push({ t: 'erro interno do terminal: ' + e.message, c: 'err' });
      }
      let lines = buf;
      if (!env2.skipPipes && !sh.ownPipes) for (const st of stages.slice(1)) if (st.length) lines = applyFilter(lines, st);
      out.push(...lines);
      api._after(state, session, out);
      return { out, clear: false };
    },

    /** Depois de um comando que mudou o estado, derruba sessões que perderam o caminho. */
    _after(state, session, out) {
      checkStack(state, session, snapOf(state), out);
    },

    /** Completa o último token. Retorna { line, options }. */
    complete(state, session, line) {
      const ctx = top(session);
      const sh = shells[ctx.kind];
      if (!sh || !sh.complete) return { line, options: [] };
      const env = makeEnv(state, session, snapOf(state), []);
      const parts = line.split(/\s+/);
      const last = parts[parts.length - 1];
      const cands = Array.from(new Set(sh.complete(env, parts) || [])).filter((c) => c.toLowerCase().startsWith(last.toLowerCase())).sort();
      if (!cands.length) return { line, options: [] };
      if (cands.length === 1) { parts[parts.length - 1] = cands[0]; return { line: parts.join(' ') + (cands[0].endsWith('/') ? '' : ' '), options: [] }; }
      let pre = cands[0];
      for (const c of cands) while (!c.toLowerCase().startsWith(pre.toLowerCase())) pre = pre.slice(0, -1);
      if (pre.length > last.length) { parts[parts.length - 1] = pre; return { line: parts.join(' '), options: [] }; }
      return { line, options: cands };
    },

    /** Contexto atual (para a interface): { kind, dev, label }. */
    where(state, session) {
      const ctx = top(session);
      const dev = ctx.dev ? infra().deviceById(state, ctx.dev) : null;
      return { kind: ctx.kind, dev, depth: session.stack.length - 1, console: !!ctx.console };
    },

    /** Lista de hosts para a interface: nome, IP, SO e estado de alcance. */
    hosts(state, snapArg) {
      const snap = snapArg || snapOf(state);
      return state.devices.filter((d) => d.rackId).map((d) => ({
        id: d.id, name: d.name, os: osOf(d), osLabel: cat(d) === 'server' ? DCT.sim.hw.osOf(d.config).short : null, category: cat(d), ip: primaryIp(state, d), mgmt: mgmtIp(state, d),
        up: hostUp(state, snap, d), bmc: cat(d) === 'server' ? bmcUp(state, snap, d) : null,
        bmcName: cat(d) === 'server' ? (dcim().interfaces(d).find((i) => i.mgmt) || {}).name : null,
      }));
    },

    /** Abre uma sessão ssh/bmc a partir do contexto atual. */
    connect(env, r, user) {
      const { state, snap } = env;
      const res = reach(state, snap, r);
      if (r.target === 'internet') { env.err('ssh: connect to host ' + r.ip + ' port 22: Connection timed out'); return; }
      if (r.target === 'noc') { env.err('(você já está no ' + NOC.name + ')'); return; }
      if (!res.ok) {
        if (res.why === 'noroute') env.err('ssh: connect to host ' + (r.ip || '?') + ' port 22: Network is unreachable');
        else if (r.dev && r.dev.bootUntil > state.time.hour) env.err('ssh: connect to host ' + r.ip + ' port 22: Connection refused');
        else env.err('ssh: connect to host ' + (r.ip || '?') + ' port 22: No route to host');
        return;
      }
      if (r.target === 'vip') {
        env.out((user || 'root') + '@' + r.ip + ': Permission denied (publickey).', 'err');
        env.dim('(endereço público de um cliente: a VM pertence a ele, você não tem as chaves)');
        return;
      }
      const dev = r.dev;
      if (r.target === 'bmc') {
        env.push({ kind: 'bmc', dev: dev.id, via: 'ssh' });
        const sh = shells.bmc;
        if (sh.banner) sh.banner(makeEnvFrom(env));
        return;
      }
      const kind = osOf(dev);
      env.push({ kind, dev: dev.id, via: 'ssh', mode: 'exec', user: user || (kind === 'linux' ? 'root' : kind === 'windows' ? 'administrator' : 'admin') });
      const sh = shells[kind];
      if (sh.banner) sh.banner(makeEnvFrom(env));
    },
  };
  function makeEnvFrom(env) {
    const ctx = top(env.session);
    return Object.assign({}, env, { ctx, dev: ctx.dev ? infra().deviceById(env.state, ctx.dev) : null });
  }
  api.envFrom = makeEnvFrom;

  // ---------------- Shell do NOC (jump host) ----------------
  const NOC_CMDS = ['help', 'hosts', 'ssh', 'bmc', 'ping', 'traceroute', 'mtr', 'alerts', 'incidents', 'whoami', 'hostname', 'date', 'clear', 'history', 'exit'];
  shells.noc = {
    prompt: () => 'noc@' + NOC.name + ':~$ ',
    help(env) {
      env.hl('Jump host do NOC (rede de gerência 10.0.0.0/24). Comandos:');
      env.lines([
        '  hosts                    lista os equipamentos com IP, sistema e alcance',
        '  ssh <host|ip>            acessa um servidor/switch/roteador (ex.: ssh srv-01)',
        '  bmc <servidor>           acessa o BMC (iDRAC/iLO/XCC) do servidor — funciona com o host fora',
        '  rdp <servidor>           Área de Trabalho Remota de um Windows Server (mstsc /v:srv-01)',
        '  ping <host|ip>           testa alcance (ex.: ping 8.8.8.8)',
        '  traceroute <host|ip>     mostra o caminho',
        '  alerts / incidents       alertas e incidentes abertos',
        '  clear, history, date, whoami',
        '',
        'Dentro de cada equipamento digite "help" (Linux/BMC), "?" (Cisco) ou "/" (RouterOS).',
        'Atalhos: Tab completa, ↑/↓ histórico, Ctrl+L limpa, "exit" volta um nível.',
      ]);
    },
    exec(env, argv) {
      const { state } = env;
      const cmd = argv[0];
      switch (cmd) {
        case 'help': case '?': return shells.noc.help(env);
        case 'whoami': return env.out('noc');
        case 'hostname': return env.out(NOC.name);
        case 'date': return env.out(linuxDate(env.now()));
        case 'exit': case 'logout': return env.dim('(este é o jump host do NOC; não há para onde voltar)');
        case 'hosts': {
          const rows = api.hosts(state).map((h) => [h.name, h.ip || '-', h.mgmt && h.category === 'server' ? h.mgmt + ' (' + h.bmcName + ')' : '-', h.osLabel || OS_LABEL[h.os] || h.os, h.up ? 'up' : 'DOWN', h.bmc == null ? '' : h.bmc ? 'up' : 'DOWN']);
          if (!rows.length) return env.dim('Nenhum equipamento instalado em rack.');
          for (const [i, l] of table(['HOST', 'IP', 'BMC', 'SISTEMA', 'SSH', 'BMC'], rows).entries()) env.out(l, i === 0 ? 'b' : (l.includes('DOWN') ? 'warn' : null));
          return;
        }
        case 'ssh': {
          const args = argv.slice(1).filter((a, i, arr) => !a.startsWith('-') && !(i > 0 && ['-p', '-l', '-i'].includes(arr[i - 1])));
          if (!args.length) return env.err('usage: ssh [-l login_name] [-p port] destination [command]');
          const user = (args[0].match(/^([^@]+)@/) || [])[1];
          const r = resolve(state, args[0]);
          if (!r) return env.err('ssh: Could not resolve hostname ' + args[0].replace(/^[^@]+@/, '') + ': Name or service not known');
          return api.connect(env, r, user);
        }
        case 'rdp': case 'mstsc': case 'xfreerdp': case 'rdesktop': {
          const q = (argv.slice(1).find((a) => !a.startsWith('-') || /^[/-]v:/i.test(a)) || '').replace(/^[/-]v:/i, '');
          if (!q) return env.err('uso: rdp <servidor>   (abre a Área de Trabalho Remota de um Windows Server com interface)');
          const r = resolve(state, q);
          if (!r || !r.dev || cat(r.dev) !== 'server') return env.err('rdp: ' + q + ': não é um servidor conhecido');
          if (!DCT.sim.hw.isWindows(r.dev)) return env.err('rdp: conexão recusada em ' + (r.ip || q) + ':3389 (servidor Linux não tem RDP; use ssh ' + hostName(r.dev) + ')');
          const rc = reach(state, env.snap, r);
          if (!hostUp(state, env.snap, r.dev) || !rc.ok) return env.err('rdp: não foi possível conectar a ' + hostName(r.dev) + ' (' + (r.ip || '-') + ':3389): o computador remoto está desligado ou inacessível pela rede');
          DCT.bus.emit('rdp', r.dev.id);
          return env.dim('(abrindo a Área de Trabalho Remota de ' + hostName(r.dev) + (DCT.sim.hw.hasGui(r.dev) ? ')' : ' — instalado como Server Core: sem área de trabalho, só o console)'));
        }
        case 'bmc': case 'idrac': case 'ilo': case 'xcc': case 'ipmi': {
          if (!argv[1]) return env.err('uso: bmc <servidor>');
          const r = resolve(state, argv[1]);
          if (!r || !r.dev || cat(r.dev) !== 'server') return env.err('bmc: ' + argv[1] + ': não é um servidor conhecido');
          return api.connect(env, { dev: r.dev, target: 'bmc', ip: mgmtIp(state, r.dev) });
        }
        case 'ping': {
          const host = argv.slice(1).find((a, i, arr) => !a.startsWith('-') && !(i > 0 && arr[i - 1] === '-c'));
          if (!host) return env.err('ping: usage error: Destination address required');
          const ci = argv.indexOf('-c');
          return ping(env, host, { count: ci > 0 ? +argv[ci + 1] : 4 });
        }
        case 'traceroute': case 'tracert': case 'mtr': {
          if (!argv[1]) return env.err('Usage: traceroute host');
          return traceroute(env, argv[argv.length - 1]);
        }
        case 'alerts': {
          if (!env.snap.alerts.length) return env.ok('Nenhum alerta ativo.');
          for (const a of env.snap.alerts) env.out('[' + a.level.toUpperCase() + '] ' + a.msg, a.level === 'error' ? 'err' : 'warn');
          return;
        }
        case 'incidents': {
          const open = env.snap.openIncidents;
          if (!open.length) return env.ok('Nenhum incidente aberto.');
          for (const i of open) {
            const k = DCT.sim.incidents.KINDS[i.kind];
            env.out(i.id + '  ' + pad(i.status, 10) + ' ' + DCT.sim.incidents.title(state, i), i.status === 'open' ? 'err' : 'warn');
            if (k.terminal && i.status === 'open') env.dim('      dica: ' + k.terminal);
          }
          return;
        }
        default:
          return env.err(cmd + ': command not found');
      }
    },
    complete(env, parts) {
      if (parts.length <= 1) return NOC_CMDS;
      if (['ssh', 'ping', 'traceroute', 'mtr'].includes(parts[0])) return hostWords(env.state, true);
      if (['bmc', 'idrac', 'ilo', 'xcc'].includes(parts[0])) return infra().servers(env.state).filter((d) => d.rackId).map((d) => d.name.toLowerCase());
      return [];
    },
  };

  const OS_LABEL = { linux: 'Ubuntu 24.04', routeros: 'RouterOS 7', iosxe: 'IOS XE 17', nxos: 'NX-OS 10', junos: 'Junos 23' };
  function hostWords(state, withBmc) {
    const w = [];
    for (const d of state.devices) {
      if (!d.rackId) continue;
      w.push(cat(d) === 'server' ? d.name.toLowerCase() : d.name);
      if (withBmc && cat(d) === 'server') w.push(d.name.toLowerCase() + '-' + (dcim().interfaces(d).find((i) => i.mgmt) || { name: 'bmc' }).name.toLowerCase());
    }
    return w;
  }
  function linuxDate(c) {
    return c.dow + ' ' + c.mon + ' ' + String(c.D).padStart(2, ' ') + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + ' -03 ' + c.Y;
  }
  api.linuxDate = linuxDate;
  api.rtt = rtt;
  api.ms = ms;
  api.hostWords = hostWords;
  api.OS_LABEL = OS_LABEL;

  return api;
})();
