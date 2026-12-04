/**
 * Terminal simulado: comandos de cluster nos hosts KVM.
 *  virsh migrate / domjobinfo   (libvirt)
 *  ceph -s | health [detail] | osd tree | df
 *  pcs status | pcs node standby|unstandby <host>   (Pacemaker/Corosync)
 * Tudo lido de DCT.sim.virt e do snapshot.
 */
(function () {
  const T = DCT.term;
  const U = DCT.util;
  const { pad, lpad, table, hash } = T;
  const V = () => DCT.sim.virt;
  const vms = () => DCT.sim.vms;
  const infra = () => DCT.sim.infra;

  const fsid = (cl) => [8, 4, 4, 4, 12].map((n, i) => T.code('fsid' + cl.id + i, n, '0123456789abcdef')).join('-');
  const gib = (gb) => (gb >= 1024 ? (gb / 1024).toFixed(1) + ' TiB' : gb >= 1 ? gb.toFixed(1) + ' GiB' : Math.round(gb * 1024) + ' MiB');
  const hn = (d) => T.hostName(d);
  /** Monitores do Ceph: os 3 primeiros hosts do cluster. */
  const mons = (state, cl) => V().hostsOf(state, cl).slice(0, 3);

  function hostUpIn(snap, d) { return !!(snap.servers[d.id] && snap.servers[d.id].online); }

  // ---------------- ceph ----------------
  function ceph(env, argv) {
    const { state, dev } = env;
    const snap = env.snap;
    const cl = V().cephOf(state, dev.id);
    if (!cl) return env.err("Error initializing cluster client: ObjectNotFound('RADOS object not found (error calling conf_read_file)')");
    const monsUp = mons(state, cl).filter((d) => hostUpIn(snap, d));
    if (monsUp.length < 2) return env.err('[errno 110] RADOS timed out (error connecting to the cluster)');
    const hl = snap.clusters[cl.id];
    const hosts = V().hostsOf(state, cl);
    const p = V().pool(state, cl);
    const sub = argv.slice(1).filter((a) => !a.startsWith('-')).join(' ');
    const osdList = [];
    let osdId = 0;
    const failedSlots = (d) => new Set(state.incidents.filter((i) => i.kind === 'disk_failure' && i.targetId === d.id && (i.status === 'open' || i.status === 'repairing')).map((i) => i.slot || 0));
    for (const d of hosts) {
      const up = hostUpIn(snap, d);
      const bad = failedSlots(d);
      const gb = DCT.data.hw.drives[d.config.drive].gb;
      const cls = DCT.data.hw.drives[d.config.drive].media === 'HDD' ? 'hdd' : 'ssd';
      for (let i = 0; i < d.config.driveCount; i++) osdList.push({ id: osdId++, host: d, up: up && !bad.has(i), tib: gb / 1024, cls });
    }
    const osdsUp = osdList.filter((o) => o.up).length;
    const objects = Math.round((p.usedGB * 1024) / 4) + 2;
    const pgs = 129;
    const degradedPct = osdsUp < osdList.length ? (100 * (osdList.length - osdsUp)) / osdList.length : 0;
    const healthLines = [];
    if (osdsUp < osdList.length) healthLines.push((osdList.length - osdsUp) + ' osds down');
    const downHosts = hosts.filter((d) => !hostUpIn(snap, d));
    if (downHosts.length) healthLines.push(downHosts.length + ' host (' + downHosts.reduce((n, d) => n + d.config.driveCount, 0) + ' osds) down');
    if (hl.blocked) healthLines.push('Reduced data availability: ' + Math.round(pgs * 0.6) + ' pgs inactive');
    if (degradedPct) healthLines.push('Degraded data redundancy: ' + Math.round(objects * 3 * degradedPct / 100) + '/' + objects * 3 + ' objects degraded (' + degradedPct.toFixed(3) + '%), ' + Math.round(pgs * Math.min(1, degradedPct / 33)) + ' pgs degraded');
    if (p.usedGB > p.limitGB) healthLines.push('1 nearfull osd(s)');
    const monQuorum = monsUp.map(hn).join(',');
    const pgState = hl.blocked ? Math.round(pgs * 0.6) + ' undersized+degraded+peered\n             ' + (pgs - Math.round(pgs * 0.6)) + ' active+undersized+degraded'
      : degradedPct ? Math.round(pgs * Math.min(1, degradedPct / 33)) + ' active+undersized+degraded\n             ' + (pgs - Math.round(pgs * Math.min(1, degradedPct / 33))) + ' active+clean' : pgs + ' active+clean';

    if (!sub || sub === 'status' || argv.includes('-s')) {
      const lines = [
        '  cluster:',
        '    id:     ' + fsid(cl),
        { t: '    health: ' + hl.status, c: hl.level === 2 ? 'err' : hl.level ? 'warn' : 'ok' },
        ...healthLines.map((l) => ({ t: '            ' + l, c: hl.level === 2 ? 'err' : 'warn' })),
        '',
        '  services:',
        '    mon: ' + mons(state, cl).length + ' daemons, quorum ' + monQuorum + (monsUp.length < mons(state, cl).length ? ' (out of quorum: ' + mons(state, cl).filter((d) => !hostUpIn(snap, d)).map(hn).join(',') + ')' : '') + ' (age 3d)',
        '    mgr: ' + hn(monsUp[0]) + '(active, since 3d)' + (monsUp[1] ? ', standbys: ' + hn(monsUp[1]) : ''),
        '    osd: ' + osdList.length + ' osds: ' + osdsUp + ' up, ' + osdList.length + ' in',
        '',
        '  data:',
        '    pools:   2 pools, ' + pgs + ' pgs',
        '    objects: ' + (objects >= 1000 ? (objects / 1000).toFixed(2) + 'k' : objects) + ' objects, ' + gib(p.usedGB),
        '    usage:   ' + gib(p.usedGB * 3) + ' used, ' + gib(p.rawGB - p.usedGB * 3) + ' / ' + gib(p.rawGB) + ' avail',
        '    pgs:     ' + pgState,
        '',
      ];
      if (!hl.blocked) lines.push('  io:', '    client:   ' + (2 + hash(cl.id + state.time.hour) % 40) + ' MiB/s rd, ' + (1 + hash(cl.id + 'w' + state.time.hour) % 20) + ' MiB/s wr, ' + (100 + hash(cl.id + state.time.hour) % 900) + ' op/s rd, ' + (50 + hash(cl.id + 'o' + state.time.hour) % 400) + ' op/s wr', '');
      return env.lines(lines);
    }
    if (sub.startsWith('health')) {
      env.out(hl.status + (healthLines.length ? '; ' + healthLines.join('; ') : ''), hl.level === 2 ? 'err' : hl.level ? 'warn' : 'ok');
      if (sub.includes('detail') || argv.includes('detail')) {
        for (const d of downHosts) env.out('[WRN] OSD_HOST_DOWN: 1 host (' + d.config.driveCount + ' osds) down\n    host ' + hn(d) + ' (root=default) (' + d.config.driveCount + ' osds) is down', 'warn');
        for (const o of osdList.filter((x) => !x.up && hostUpIn(snap, x.host))) env.out('[WRN] OSD_DOWN: 1 osds down\n    osd.' + o.id + ' (root=default,host=' + hn(o.host) + ') is down', 'warn');
        if (hl.blocked) env.out('[WRN] PG_AVAILABILITY: Reduced data availability: ' + Math.round(pgs * 0.6) + ' pgs inactive\n    pg 2.1a is stuck inactive for 12m, current state undersized+degraded+peered, last acting [' + osdsUp + ']', 'err');
      }
      return;
    }
    if (sub === 'osd tree') {
      const rows = [['ID', 'CLASS', 'WEIGHT', 'TYPE NAME', 'STATUS', 'REWEIGHT', 'PRI-AFF']];
      rows.push(['-1', '', (osdList.reduce((n, o) => n + o.tib, 0)).toFixed(5), 'root default', '', '', '']);
      hosts.forEach((d, i) => {
        const mine = osdList.filter((o) => o.host === d);
        rows.push(['-' + (i * 2 + 3), '', mine.reduce((n, o) => n + o.tib, 0).toFixed(5), '    host ' + hn(d), '', '', '']);
        for (const o of mine) rows.push([String(o.id), o.cls, o.tib.toFixed(5), '        osd.' + o.id, o.up ? 'up' : 'down', o.up ? '1.00000' : '1.00000', '1.00000']);
      });
      const out = table(rows[0], rows.slice(1), ['r', null, 'r', null, 'r', 'r', 'r']);
      return out.forEach((l) => env.out(l, /\bdown\b/.test(l) ? 'err' : null));
    }
    if (sub === 'df') {
      const cls = osdList[0] ? osdList[0].cls : 'ssd';
      const pct = (p.usedGB * 3 * 100 / Math.max(1, p.rawGB)).toFixed(2);
      env.out('--- RAW STORAGE ---');
      table(['CLASS', 'SIZE', 'AVAIL', 'USED', 'RAW USED', '%RAW USED'], [[cls, gib(p.rawGB), gib(p.rawGB - p.usedGB * 3), gib(p.usedGB * 3), gib(p.usedGB * 3), pct], ['TOTAL', gib(p.rawGB), gib(p.rawGB - p.usedGB * 3), gib(p.usedGB * 3), gib(p.usedGB * 3), pct]], [null, 'r', 'r', 'r', 'r', 'r']).forEach((l) => env.out(l));
      env.out(' ');
      env.out('--- POOLS ---');
      const maxAvail = Math.max(0, p.limitGB - p.usedGB);
      table(['POOL', 'ID', 'PGS', 'STORED', 'OBJECTS', 'USED', '%USED', 'MAX AVAIL'], [['.mgr', '1', '1', '577 KiB', '2', '1.7 MiB', '0', gib(maxAvail)], ['rbd', '2', '128', gib(p.usedGB), String(objects), gib(p.usedGB * 3), (p.usedGB * 100 / Math.max(1, p.usableGB)).toFixed(2), gib(maxAvail)]], [null, 'r', 'r', 'r', 'r', 'r', 'r', 'r']).forEach((l) => env.out(l));
      return;
    }
    if (sub === 'osd df' || sub === 'osd stat') return env.out(osdList.length + ' osds: ' + osdsUp + ' up (since 2h), ' + osdList.length + ' in (since 2w); epoch: e' + (200 + hash(cl.id) % 800));
    return env.err('no valid command found; 10 closest matches:\nstatus\nhealth\nhealth detail\nosd tree\nosd stat\ndf');
  }

  // ---------------- pcs (Pacemaker) ----------------
  function pcs(env, argv) {
    const { state, dev } = env;
    const snap = env.snap;
    const cl = V().clusterOf(state, dev.id);
    if (!cl) return env.lines(['Error: error running crm_mon, is pacemaker running?', '  crm_mon: Connection to cluster failed: Connection refused'], 'err');
    const hosts = V().hostsOf(state, cl);
    const hl = snap.clusters[cl.id];
    const sub = argv[1];
    if (sub === 'node' && (argv[2] === 'standby' || argv[2] === 'unstandby')) {
      const name = argv[3];
      if (!name) return env.err('Error: Specify a node or use --all');
      const d = hosts.find((x) => hn(x) === name.toLowerCase());
      if (!d) return env.err("Error: Node '" + name + "' does not appear to exist in configuration");
      const on = argv[2] === 'standby';
      if (!!d.maint === on) return;
      V().setMaint(state, d.id, on);
      env.refreshSnap();
      if (on) env.dim('(o Pacemaker vai migrar as VMs de ' + hn(d) + ' a quente; acompanhe com pcs status ou virsh list)');
      return;
    }
    if (sub === 'status' || sub === 'cluster' || !sub || argv[0] === 'crm_mon') {
      const c = env.now();
      const online = hosts.filter((d) => hostUpIn(snap, d) && !d.maint);
      const standby = hosts.filter((d) => hostUpIn(snap, d) && d.maint);
      const offline = hosts.filter((d) => !hostUpIn(snap, d));
      const dc = online[0] || standby[0] || dev;
      const res = cl.ha ? state.contracts.filter((k) => cl.hosts.includes(k.serverId)) : [];
      const lines = [
        'Cluster name: ' + cl.name,
        'Cluster Summary:',
        '  * Stack: corosync (Pacemaker is running)',
        '  * Current DC: ' + hn(dc) + ' (version 2.1.6-6fdc9deea29) - ' + (hl.quorum ? 'partition with quorum' : 'partition WITHOUT quorum'),
        '  * Last updated: ' + T.linuxDate(c).replace(' -03', '') + ' on ' + hn(dev),
        '  * ' + hosts.length + ' nodes configured',
        '  * ' + (res.length + (cl.ha ? hosts.length : 0)) + ' resource instances configured',
        '',
        'Node List:',
      ];
      for (const d of standby) lines.push('  * Node ' + hn(d) + ': standby' + (V().evacuated(state, d.id) ? '' : ' (with active resources)'));
      if (online.length) lines.push('  * Online: [ ' + online.map(hn).join(' ') + ' ]');
      if (offline.length) lines.push({ t: '  * OFFLINE: [ ' + offline.map(hn).join(' ') + ' ]', c: 'err' });
      lines.push('', 'Full List of Resources:');
      if (!cl.ha) lines.push('  * No resources');
      else {
        const rows = hosts.map((d, i) => ['* fence-' + hn(d), '(stonith:fence_ipmilan):', 'Started ' + hn(hosts[(i + 1) % hosts.length])]);
        for (const k of res) {
          const m = V().migrationOf(state, k.id);
          const host = infra().deviceById(state, k.serverId);
          rows.push(['* ' + vms().name(state, k), '(ocf:heartbeat:VirtualDomain):', !hostUpIn(snap, host) ? 'Stopped' : m ? 'Migrating ' + hn(host) + ' -> ' + hn(infra().deviceById(state, m.to)) : 'Started ' + hn(host)]);
        }
        for (const l of table(null, rows, null, 1)) lines.push({ t: '  ' + l, c: /Stopped$/.test(l) ? 'err' : null });
      }
      const fenceFail = hosts.filter((d) => d.haFenceFailed);
      if (fenceFail.length) {
        lines.push('', 'Failed Fencing Actions:');
        for (const d of fenceFail) lines.push({ t: '  * reboot of ' + hn(d) + ' failed: client=pacemaker-controller.2214, origin=' + hn(dc) + ", last-failed='" + T.linuxDate(c).replace(' -03', '') + "'", c: 'err' });
      }
      lines.push('', 'Daemon Status:', '  corosync: active/enabled', '  pacemaker: active/enabled', '  pcsd: active/enabled');
      return env.lines(lines);
    }
    if (sub === 'stonith') {
      if (!cl.ha) return env.out('NO stonith devices configured');
      return hosts.forEach((d, i) => env.out('  * fence-' + hn(d) + '\t(stonith:fence_ipmilan):\t Started ' + hn(hosts[(i + 1) % hosts.length]) + (DCT.sim.dcim.oobReachable(state, d) ? '' : '  (BMC inacessível!)'), DCT.sim.dcim.oobReachable(state, d) ? null : 'warn'));
    }
    return env.err("Error: unknown command '" + argv.slice(1).join(' ') + "'\nUsage: pcs status | pcs node standby|unstandby <node> | pcs stonith");
  }

  // ---------------- virsh migrate / domjobinfo ----------------
  /** virsh migrate [--live] [--copy-storage-all] <domain> qemu+ssh://<host>/system */
  function migrate(env, argv, c) {
    const { state, dev } = env;
    const pos = argv.slice(2).filter((a) => !a.startsWith('-'));
    const uri = pos[1];
    if (!uri) return env.err("error: command 'migrate' requires <desturi> option");
    const mm = /^qemu(\+ssh|\+tcp|\+tls)?:\/\/([^/]+)\/system$/.exec(uri);
    if (!mm) return env.err("error: invalid argument: unable to parse URI '" + uri + "' (use qemu+ssh://<host>/system)");
    const r = T.resolve(state, mm[2]);
    const to = r && r.dev && r.target === 'host' ? r.dev : null;
    if (!to || DCT.data.equipment[to.model].category !== 'server') return env.err('error: failed to connect to the hypervisor\nerror: Cannot recv data: ssh: Could not resolve hostname ' + mm[2] + ': Name or service not known: Connection reset by peer');
    if (to.id === dev.id) return env.err('error: Requested operation is not valid: domain is already present on destination host');
    const snap = env.snap;
    if (!hostUpIn(snap, to)) return env.err('error: failed to connect to the hypervisor\nerror: Cannot recv data: ssh: connect to host ' + hn(to) + ' port 22: No route to host: Connection reset by peer');
    if (!V().sameCluster(state, dev.id, to.id)) {
      env.err('error: failed to connect to the hypervisor\nerror: Cannot recv data: Host key verification failed.: Connection reset by peer');
      return env.dim('(os hosts não estão no mesmo cluster — sem chaves SSH nem configuração em comum. Crie o cluster na tela Virtualização; fora dele, use a migração a frio pela interface)');
    }
    const live = argv.includes('--live');
    const shared = !!V().cephOf(state, dev.id);
    if (live && !shared && !argv.includes('--copy-storage-all') && !argv.includes('--copy-storage-inc')) return env.err('error: Unsafe migration: Migration without shared storage is unsafe');
    if (V().cpuVendor(dev) !== V().cpuVendor(to)) return env.err('error: the CPU is incompatible with host CPU: Host CPU does not provide required features: ' + (V().cpuVendor(to) === 'AMD' ? 'avx512f, avx512bw, amx-tile' : 'svm, sse4a'));
    if (V().migrationOf(state, c.id)) return env.err('error: Requested operation is not valid: domain has active job (migration out)');
    const st = vms().state(state, c);
    if (live && st !== 'running') return env.err('error: Requested operation is not valid: domain is not running');
    const res = V().migrate(state, c.id, to.id, { live, snap });
    if (!res.ok) {
      if (/recursos/.test(res.msg)) return env.err("error: operation failed: job 'migration in' failed: internal error: qemu unexpectedly closed the monitor: Cannot allocate memory");
      if (/manutenção/.test(res.msg)) return env.err('error: operation failed: destination node ' + hn(to) + ' is in standby (pcs node unstandby ' + hn(to) + ')');
      return env.err('error: ' + res.msg);
    }
    env.refreshSnap();
    if (argv.includes('--verbose')) env.out('Migration: [  0 %]');
    env.dim('(job em segundo plano, ~' + V().fmtH(res.hours) + (res.mode === 'cold' ? ', VM parada até terminar' : ', VM segue rodando') + ' — acompanhe com virsh domjobinfo ' + vms().name(state, c) + ')');
  }

  function domjobinfo(env, c) {
    const { state, dev } = env;
    const m = V().migrationOf(state, c.id);
    if (!m || (m.from !== dev.id && m.to !== dev.id)) return env.lines(['Job type:         None', '']);
    const span = m.endsAt - m.startedAt;
    const prog = U.clamp((state.time.hour + (env.session.secs || 0) / 3600 - m.startedAt) / Math.max(1e-6, span), 0, 0.995);
    const ms = Math.round(prog * span * 3600000);
    const total = m.dataGB, done = total * prog;
    const memGB = c.req.ramGB * 1.25;
    return env.lines([
      'Job type:         Unbounded',
      'Operation:        ' + (m.from === dev.id ? 'Outgoing' : 'Incoming') + ' migration',
      'Time elapsed:     ' + pad(String(ms), 12) + ' ms',
      'Data processed:   ' + (done).toFixed(3) + ' GiB',
      'Data remaining:   ' + (total - done).toFixed(3) + ' GiB',
      'Data total:       ' + total.toFixed(3) + ' GiB',
      'Memory processed: ' + Math.min(memGB, done).toFixed(3) + ' GiB',
      'Memory remaining: ' + Math.max(0, memGB - done).toFixed(3) + ' GiB',
      'Memory total:     ' + c.req.ramGB.toFixed(3) + ' GiB',
      'Memory bandwidth: ' + (m.mbps / 8 / 1024).toFixed(3) + ' GiB/s',
      'Dirty rate:       ' + (1200 + hash(c.id) % 9000) + '        pages/s',
      'Iteration:        ' + (1 + Math.floor(prog * 4)),
      'Constant pages:   ' + (100000 + hash(c.id + 'k') % 900000),
      'Normal pages:     ' + Math.round(done * 262144),
      ...(m.mode === 'block' ? ['Disk processed:   ' + Math.max(0, done - memGB).toFixed(3) + ' GiB', 'Disk remaining:   ' + Math.max(0, c.req.storageGB - Math.max(0, done - memGB)).toFixed(3) + ' GiB', 'Disk total:       ' + c.req.storageGB.toFixed(3) + ' GiB'] : []),
      'Expected downtime: 300          ms',
      'Setup time:       ' + (40 + hash(m.id) % 60) + '           ms',
      '',
    ]);
  }

  /** VMs chegando neste host por migração (o libvirt as mostra pausadas no destino). */
  function incoming(state, devId) {
    return state.migrations.filter((m) => m.to === devId && m.mode !== 'cold').map((m) => state.contracts.find((c) => c.id === m.contract)).filter(Boolean);
  }

  T.cluster = { ceph, pcs, migrate, domjobinfo, incoming, lpad };
})();
