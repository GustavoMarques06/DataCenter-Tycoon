/**
 * Terminal simulado: controladoras BMC (Dell iDRAC9, HPE iLO 6, Lenovo XCC2,
 * Supermicro). Funcionam com energia standby: mesmo com o servidor desligado
 * ou travado, o BMC responde (desde que a porta de gerência esteja cabeada).
 *
 * Também exporta DCT.term.bmcData (SEL, sensores, chassi), usado pelo
 * "ipmitool" do Linux.
 */
(function () {
  const T = DCT.term;
  const EQ = DCT.data.equipment;
  const U = DCT.util;
  const dcim = () => DCT.sim.dcim;
  const { pad, lpad, table, hash, z2 } = T;

  const FW = { Dell: 'iDRAC9 7.00.00.172', HPE: 'iLO 6 v1.59', Lenovo: 'XCC2 3.10 (UASV36G)', Supermicro: 'BMC 1.03.15' };
  const vendorOf = (dev) => EQ[dev.model].vendor;
  const fanCount = (dev) => (EQ[dev.model].units === 1 ? 8 : 6);
  const fanFailedIdx = (inc) => (inc ? hash(inc.id) % 4 : -1);

  // ---------------- SEL (log de eventos do sistema) ----------------
  function selEntries(env) {
    const { state, dev } = env;
    const v = vendorOf(dev);
    const list = [];
    const add = (h, s, sev, msg, sensor, ev, dir) => list.push({ h, s, sev, msg, sensor, ev, dir: dir || 'Asserted' });
    (state.syslog[dev.id] || []).forEach((e, i) => {
      if (dev.selClearedAt != null && e.h < dev.selClearedAt) return;
      const s = T.evSec(e, i);
      const n = e.info != null && e.info !== '' && !isNaN(+e.info) ? +e.info + 1 : 1;
      const slot = e.slot || 0;
      const dimm = ['A1', 'A2', 'B1', 'B3', 'A5', 'B6'][hash(e.h) % 6];
      const fan = (hash(dev.id + e.h) % fanCount(dev)) + 1;
      switch (e.ev) {
        case 'hw:disk_failure':
          if (v === 'Dell') add(e.h, s, 'Critical', 'PDR1016: Drive ' + slot + ' is removed from disk drive bay 1.'), add(e.h, s + 1, 'Critical', 'PDR1001: Fault detected on drive ' + slot + ' in disk drive bay 1.');
          else if (v === 'HPE') add(e.h, s, 'Critical', 'Drive Array - Physical Drive Failure: Port 1I Box 1 Bay ' + (slot + 1));
          add(e.h, s, 'Critical', 'Drive Fault', 'Drive Slot / Bay #0x' + z2(slot), 'Drive Fault');
          break;
        case 'ok:disk_failure':
          if (v === 'Dell') add(e.h, s, 'Ok', 'PDR1017: Drive ' + slot + ' is installed in disk drive bay 1.');
          else if (v === 'HPE') add(e.h, s, 'Informational', 'Drive Array - Physical Drive Status Change: Port 1I Box 1 Bay ' + (slot + 1) + ' (Rebuild Complete)');
          add(e.h, s, 'Ok', 'Rebuild complete', 'Drive Slot / Bay #0x' + z2(slot), 'Rebuild/Remap finished', 'Deasserted');
          break;
        case 'hw:psu_failure':
          if (v === 'Dell') add(e.h, s, 'Critical', 'PSU0001: Power supply ' + n + ' failed.');
          else if (v === 'HPE') add(e.h, s, 'Critical', 'Power Supply Failure (Power Supply ' + n + ')');
          add(e.h, s, 'Critical', 'Failure detected', 'Power Supply #0x' + z2(n + 0x60 - 1), 'Failure detected');
          add(e.h, s + 1, 'Warning', 'Redundancy lost', 'Power Supply #0x' + z2(0x77), 'Redundancy Lost');
          break;
        case 'ok:psu_failure':
          if (v === 'Dell') add(e.h, s, 'Ok', 'PSU0800: Power supply ' + n + ' is present and functioning.');
          add(e.h, s, 'Ok', 'Redundancy regained', 'Power Supply #0x' + z2(0x77), 'Fully Redundant', 'Deasserted');
          break;
        case 'hw:psu_input':
          if (v === 'Dell') add(e.h, s, 'Critical', 'PSU0003: The power input for power supply ' + n + ' is lost.');
          else if (v === 'HPE') add(e.h, s, 'Critical', 'Power Supply Input Lost (Power Supply ' + n + ')');
          add(e.h, s, 'Critical', 'Power Supply AC lost', 'Power Supply #0x' + z2(n + 0x60 - 1), 'Power Supply AC lost');
          break;
        case 'ok:psu_input':
          if (v === 'Dell') add(e.h, s, 'Ok', 'PSU0034: The input power for power supply ' + n + ' has been restored.');
          add(e.h, s, 'Ok', 'Power Supply AC restored', 'Power Supply #0x' + z2(n + 0x60 - 1), 'Power Supply AC lost', 'Deasserted');
          break;
        case 'hw:memory_failure':
          if (v === 'Dell') add(e.h, s, 'Critical', 'MEM0001: Multi-bit memory errors detected on a memory device at location(s) DIMM ' + dimm + '.');
          else if (v === 'HPE') add(e.h, s, 'Critical', 'Uncorrectable Memory Error (Processor 1, DIMM ' + (hash(e.h) % 16 + 1) + ')');
          add(e.h, s, 'Critical', 'Uncorrectable ECC', 'Memory #0x' + z2(0x30 + (hash(e.h) % 6)), 'Uncorrectable ECC');
          add(e.h, s + 2, 'Critical', 'OS Critical Stop', 'OS Critical Stop #0x46', 'Run-time critical stop');
          break;
        case 'hw:memory_ce': {
          const d = e.info || dimm;
          if (v === 'Dell') add(e.h, s, 'Warning', 'MEM0701: Correctable memory error rate exceeded for DIMM_' + d + '.');
          else if (v === 'HPE') add(e.h, s, 'Caution', 'Corrected Memory Error threshold exceeded (Processor 1, Memory Module ' + d.replace(/\D/g, '') + ')');
          add(e.h, s, 'Warning', 'Correctable ECC logging limit reached', 'Memory #0x' + z2(0x30 + (hash(d) % 6)), 'Correctable ECC logging limit reached');
          break;
        }
        case 'hw:fan_failure':
          if (v === 'Dell') add(e.h, s, 'Critical', 'FAN0001: Fan ' + fan + ' RPM is less than the lower critical threshold.');
          else if (v === 'HPE') add(e.h, s, 'Critical', 'System Fan Failure (Fan ' + fan + ', Location System)');
          add(e.h, s, 'Critical', 'Lower Critical going low', 'Fan #0x' + z2(0x30 + fan), 'Lower Critical going low');
          break;
        case 'ok:fan_failure':
          if (v === 'Dell') add(e.h, s, 'Ok', 'FAN0000: Fan ' + fan + ' RPM is within normal range.');
          add(e.h, s, 'Ok', 'Fan ok', 'Fan #0x' + z2(0x30 + fan), 'Lower Critical going low', 'Deasserted');
          break;
        case 'hw:board_failure':
          if (v === 'Dell') add(e.h, s, 'Critical', 'PWR2264: The system board is not functioning. (CPU 1 VCCIN fault)');
          else if (v === 'HPE') add(e.h, s, 'Critical', 'System Board Power Fault (Processor 1 Core VR)');
          add(e.h, s, 'Critical', 'Processor IERR', 'Processor #0x60', 'IERR');
          break;
        case 'power-off':
          if (v === 'Dell') add(e.h, s, 'Ok', 'SYS1001: System is turning off.');
          else if (v === 'HPE') add(e.h, s, 'Informational', 'Server power removed.');
          add(e.h, s, 'Ok', 'Power Off', 'System ACPI Power State #0x07', 'S5/G2: soft-off');
          break;
        case 'power-on':
          if (v === 'Dell') add(e.h, s, 'Ok', 'SYS1000: System is turning on.');
          else if (v === 'HPE') add(e.h, s, 'Informational', 'Server power restored.');
          add(e.h, s, 'Ok', 'Power On', 'System ACPI Power State #0x07', 'S0/G0: working');
          break;
        case 'reboot':
          if (v === 'Dell') add(e.h, s, 'Ok', 'SYS1003: System CPU Resetting.');
          else if (v === 'HPE') add(e.h, s, 'Informational', 'Server reset.');
          add(e.h, s, 'Ok', 'System Restart', 'System Restart #0x03', 'System Restart');
          break;
        default: break;
      }
    });
    // Para Dell/HPE ficam as mensagens próprias; para os demais, o formato IPMI.
    const native = v === 'Dell' || v === 'HPE';
    return list.filter((x) => (native ? !x.sensor : !!x.sensor));
  }
  function selList(env) {
    const raw = selEntries(Object.assign({}, env, { state: env.state }));
    // ipmitool: sempre no formato IPMI
    const ipmi = [];
    const v = vendorOf(env.dev);
    const all = (v === 'Dell' || v === 'HPE') ? selEntriesIpmi(env) : raw;
    all.forEach((x, i) => {
      const c = T.clock(x.h, x.s);
      const l = lpad((i + 1).toString(16), 4) + ' | ' + z2(c.M) + '/' + z2(c.D) + '/' + c.Y + ' | ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss) + ' | ' + x.sensor + ' | ' + x.ev + ' | ' + x.dir;
      ipmi.push(x.sev === 'Critical' && x.dir === 'Asserted' ? { t: l, c: 'err' } : l);
    });
    return ipmi.length ? ipmi : ['SEL has no entries'];
  }
  function selEntriesIpmi(env) {
    // Mesmo log, forçando o formato IPMI (o BMC Dell/HPE também expõe o SEL via IPMI).
    const fake = Object.assign({}, env, { dev: Object.assign({}, env.dev, { model: 'smc_as1115', id: env.dev.id }) });
    return selEntries(fake);
  }

  // ---------------- Sensores ----------------
  function readings(env) {
    const { state, dev } = env;
    const running = DCT.sim.power.deviceRunning(state, dev);
    const t = running ? T.linux.cpuTemp(env) : { inlet: (env.snap.rackInlet[dev.rackId] || 22), cpu: (env.snap.rackInlet[dev.rackId] || 22) + 3, exhaust: (env.snap.rackInlet[dev.rackId] || 22) + 1 };
    const fanInc = DCT.sim.incidents.activeOn(state, dev.id, 'fan_failure')[0];
    const bad = fanFailedIdx(fanInc);
    const base = running ? Math.round(6200 + Math.max(0, t.inlet - 22) * 450) : 0;
    const fans = Array.from({ length: fanCount(dev) }, (_, i) => (i === bad ? 0 : running ? base + (hash(dev.id + i) % 400) : 0));
    const failed = dcim().failedPsus(state, dev);
    const tripped = dcim().trippedFeeds(state, dev.rackId);
    const feeds = dev.feeds || dcim().feedsOf(dev);
    const psus = feeds.map((f, i) => (failed.has(i) ? 'fail' : tripped.includes(f) ? 'ac-lost' : 'ok'));
    const watts = running ? Math.round(DCT.sim.hw.actualW(state, dev)) : 12;
    return { t, fans, psus, watts, running };
  }
  function sdr(env) {
    const r = readings(env);
    const rows = [];
    rows.push(['Inlet Temp', Math.round(r.t.inlet) + ' degrees C', r.t.inlet >= 35 ? 'cr' : r.t.inlet >= 30 ? 'nc' : 'ok']);
    rows.push(['Exhaust Temp', Math.round(r.t.exhaust) + ' degrees C', 'ok']);
    const cpus = env.dev.config.cpuCount;
    for (let i = 0; i < cpus; i++) rows.push(['CPU' + (i + 1) + ' Temp', Math.round(r.t.cpu + i * 1.5) + ' degrees C', r.t.cpu >= 90 ? 'cr' : 'ok']);
    r.fans.forEach((rpm, i) => rows.push(['Fan' + (i + 1) + (vendorOf(env.dev) === 'Dell' ? 'A' : ''), rpm ? rpm + ' RPM' : (r.running ? '0 RPM' : 'no reading'), rpm || !r.running ? 'ok' : 'cr']));
    r.psus.forEach((st, i) => rows.push(['PS' + (i + 1) + ' Status', st === 'ok' ? '0x01' : '0x0b', st === 'ok' ? 'ok' : 'cr', st === 'ok' ? 'Presence detected' : st === 'fail' ? 'Presence detected, Failure detected' : 'Presence detected, Power Supply AC lost']));
    rows.push(['PS Redundancy', r.psus.length < 2 ? 'Not Specified' : '0x00', r.psus.filter((x) => x === 'ok').length >= 2 ? 'ok' : r.psus.length < 2 ? 'ns' : 'cr', r.psus.length < 2 ? '' : r.psus.filter((x) => x === 'ok').length >= 2 ? 'Fully Redundant' : 'Redundancy Lost']);
    rows.push(['Pwr Consumption', r.watts + ' Watts', 'ok']);
    rows.push(['Current 1', (r.watts / 220 / Math.max(1, r.psus.filter((x) => x === 'ok').length)).toFixed(2) + ' Amps', 'ok']);
    rows.push(['Voltage 1', (r.psus[0] === 'ok' ? 220 : 0) + ' Volts', r.psus[0] === 'ok' ? 'ok' : 'cr']);
    return rows.map((x) => {
      const l = pad(x[0], 17) + '| ' + pad(x[1], 18) + '| ' + x[2] + (x[3] ? '  ' + x[3] : '');
      return x[2] === 'cr' ? { t: l, c: 'err' } : x[2] === 'nc' ? { t: l, c: 'warn' } : l;
    });
  }
  function powerState(env) {
    const { state, dev } = env;
    if (dev.adminOff || !state.power.itPowered || !dcim().powerFeedOk(state, dev) || dev.thermal === 'shutdown') return 'off';
    return 'on';
  }
  function chassis(env) {
    const on = powerState(env) === 'on';
    const r = readings(env);
    return ['System Power         : ' + (on ? 'on' : 'off'), 'Power Overload       : false', 'Power Interlock      : inactive', 'Main Power Fault     : ' + (r.psus.every((x) => x !== 'ok') ? 'true' : 'false'), 'Power Control Fault  : false', 'Power Restore Policy : always-on', 'Last Power Event     : ' + (env.dev.adminOff ? 'command' : ''), 'Chassis Intrusion    : inactive', 'Front-Panel Lockout  : inactive', 'Drive Fault          : ' + (DCT.sim.incidents.activeOn(env.state, env.dev.id, 'disk_failure').length ? 'true' : 'false'), 'Cooling/Fan Fault    : ' + (r.fans.some((f) => f === 0) && r.running ? 'true' : 'false')];
  }
  function lanPrint(env) {
    const ip = T.mgmtIp(env.state, env.dev) || '0.0.0.0';
    return ['Set in Progress         : Set Complete', 'IP Address Source       : Static Address', 'IP Address              : ' + ip, 'Subnet Mask             : 255.255.255.0', 'MAC Address             : ' + T.mac(env.dev.id + 'bmc', vendorOf(env.dev)), 'Default Gateway IP      : 10.0.0.1', '802.1q VLAN ID          : Disabled', 'Cipher Suite Priv Max   : Xaaaaaaaaaaaaaa'];
  }
  function mcInfo(env) {
    return ['Device ID                 : 32', 'Device Revision           : 1', 'Firmware Revision         : ' + FW[vendorOf(env.dev)].replace(/^[^\d]*/, ''), 'IPMI Version              : 2.0', 'Manufacturer Name         : ' + vendorOf(env.dev)];
  }

  T.bmcData = { selEntries, selList, sdr, chassis, lanPrint, mcInfo, readings, powerState };

  // ---------------- Shell do BMC ----------------
  const PROMPT = { Dell: 'racadm>>', HPE: '</>hpiLO->', Lenovo: 'system>', Supermicro: '->' };

  function bmcName(dev) {
    const v = vendorOf(dev);
    const sn = T.serial(dev);
    if (v === 'Dell') return 'idrac-' + sn;
    if (v === 'HPE') return 'ILO' + sn;
    if (v === 'Lenovo') return 'XCC-' + EQ[dev.model].name.split(' ').pop() + '-' + sn;
    return 'BMC-' + T.mac(dev.id + 'bmc', 'Supermicro').replace(/:/g, '').slice(-6).toUpperCase();
  }
  T.bmcName = bmcName;

  function help(env) {
    const v = vendorOf(env.dev);
    const ex = {
      Dell: ['getsel                         log de eventos (SEL)', 'clrsel                         limpa o SEL', 'getsensorinfo                  sensores (temperatura, ventoinhas, fontes)', 'getsysinfo                     informações do sistema', 'storage get pdisks -o           discos físicos', 'serveraction powerstatus|powerup|powerdown|powercycle|hardreset|graceshutdown', 'console com2                   console serial (SOL) do servidor'],
      HPE: ['show /system1/log1             log de eventos (IML)', 'show /system1/sensors          sensores', 'show /system1                  informações do sistema', 'power | power on | power off | power reset', 'vsp                            console serial virtual (VSP)'],
      Lenovo: ['syshealth summary              saúde do sistema e eventos ativos', 'eventlog                       log de eventos', 'temps | fans | volts           sensores', 'power state | power on | power off | power cycle', 'console 1                      console serial (SOL)'],
      Supermicro: ['sel list                       log de eventos', 'sensors                        sensores', 'power status|on|off|cycle|reset', 'sol activate                   console serial (SOL)'],
    }[v];
    env.hl(FW[v] + ' — ' + EQ[env.dev.model].name + ' (' + T.serial(env.dev) + ')');
    env.lines(ex.map((l) => '  ' + l));
    env.dim('Também aceitos em qualquer BMC: getsel, sensors, power status|on|off|cycle, console. "exit" volta ao NOC.');
  }

  function doPower(env, action) {
    const { state, dev } = env;
    const v = vendorOf(dev);
    const st = powerState(env);
    if (action === 'status') {
      if (v === 'Dell') return env.out('Server power status: ' + st.toUpperCase());
      if (v === 'HPE') return env.out('power: server power is currently: ' + (st === 'on' ? 'On' : 'Off'));
      return env.out('Server power ' + (st === 'on' ? 'on' : 'off'));
    }
    if (!state.power.itPowered || !dcim().powerFeedOk(state, dev)) return env.err('ERROR: Unable to perform the requested action: no AC input on the power supplies.');
    if (action === 'on' && st === 'on' && !dev.adminOff) return env.err(v === 'Dell' ? 'ERROR: Server is already powered ON.' : 'Server is already on.');
    if (action === 'off' && dev.adminOff) return env.err(v === 'Dell' ? 'ERROR: Server is already powered OFF.' : 'Server is already off.');
    if (action === 'cycle' && dev.adminOff) return env.err(v === 'Dell' ? 'ERROR: Unable to perform the requested action. The server is powered off.' : 'Server is off.');
    if (dev.status === 'failed' && action !== 'off') {
      // Liga, mas não conclui o POST (falha de hardware continua lá)
      DCT.sim.dcim.serverPower(state, dev.id, action === 'on' ? 'on' : 'cycle');
      env.out(v === 'Dell' ? 'Server power operation initiated successfully' : 'ok');
      return env.warn('(o servidor tem falha de hardware ativa: ele não vai concluir o POST até o reparo)');
    }
    const r = DCT.sim.dcim.serverPower(state, dev.id, action);
    if (!r.ok) return env.err(r.msg);
    if (v === 'Dell') return env.out('Server power operation initiated successfully');
    if (v === 'HPE') return env.out(action === 'off' ? 'Server powering off .......' : action === 'on' ? 'Server powering on .......' : 'Server resetting .......');
    return env.out('ok');
  }

  /** Console serial (SOL): mostra o estado real do servidor. */
  function openConsole(env) {
    const { state, dev } = env;
    const v = vendorOf(dev);
    const host = T.hostName(dev);
    env.out(v === 'Dell' ? 'Connected to Serial Device 2. To end type: ^\\' : v === 'HPE' ? 'Virtual Serial Port Active: COM2' : '[SOL Session operational.  Use ~? for help]');
    if (v === 'HPE') env.out('Starting virtual serial port.\nPress \'ESC (\' to return to the CLI Session.');
    const incs = DCT.sim.incidents.activeOn(state, dev.id);
    const has = (k) => incs.some((i) => i.kind === k);
    if (powerState(env) === 'off') {
      env.dim('(sem saída: o servidor está desligado' + (dev.adminOff ? ' — ligue com "power on"' + (v === 'Dell' ? ' / "serveraction powerup"' : '') : '') + ')');
      return;
    }
    if (has('memory_failure')) {
      return env.lines(['[ 4211.090311] mce: [Hardware Error]: CPU 0: Machine Check Exception: 5 Bank 13: be00000000800090', '[ 4211.090315] mce: [Hardware Error]: RIP !INEXACT! 10:<ffffffffb8a1f5d0> {native_safe_halt+0x10/0x20}', '[ 4211.090322] mce: [Hardware Error]: TSC 0 ADDR 1f2c4a6c0 MISC 200000c000001086', '[ 4211.090330] Kernel panic - not syncing: Fatal machine check', '[ 4211.091001] ---[ end Kernel panic - not syncing: Fatal machine check ]---', '', '(o servidor não volta enquanto o DIMM defeituoso estiver instalado: abra o incidente e substitua o módulo)'], 'err');
    }
    if (has('board_failure') || dev.status === 'failed' && !has('array_failure')) {
      return env.lines(['', '(sem saída serial: o servidor não conclui o POST — falha de placa-mãe/processador)'], 'err');
    }
    if (has('array_failure')) {
      return env.lines(['Begin: Running /scripts/local-block ... done.', 'Gave up waiting for root file system device.  Common problems:', ' - Boot args (cat /proc/cmdline)', ' - Missing modules (cat /proc/modules; ls /dev)', 'ALERT!  /dev/mapper/ubuntu--vg-ubuntu--lv does not exist.  Dropping to a shell!', '', 'BusyBox v1.36.1 (Ubuntu 1:1.36.1-6ubuntu3) built-in shell (ash)', '', '(initramfs) ', '(o array RAID foi perdido: troque os discos e reinstale pelo incidente)'], 'err');
    }
    if (dev.status === 'repairing') return env.dim('(servidor em manutenção pelo técnico)');
    if (dev.bootUntil > state.time.hour) {
      return env.lines([v === 'Dell' ? 'Lifecycle Controller: Collecting System Inventory...' : 'Initializing PCIe devices...', 'Booting from RAID Controller: ' + T.linux.CONTROLLER[dev.model], '', 'Loading Linux ' + T.linux.KERNEL + ' ...', '(o servidor está iniciando; tente de novo em instantes de jogo)'], 'dim');
    }
    if (DCT.sim.hw.isWindows(dev)) {
      // Windows Server: o console serial é o SAC (Special Administration Console) + cmd/PowerShell
      env.lines(['', 'Computer is booting, SAC started and initialized.', '', 'Use the "ch -?" command for information about using channels.', 'Use the "?" command for general help.', '', 'SAC>cmd', 'The Command Prompt session was successfully launched.', 'SAC>ch -si 1', '(sessão PowerShell aberta pelo console serial)', '']);
      env.push({ kind: 'windows', dev: dev.id, console: true, via: 'console', user: 'administrator' });
      return;
    }
    env.out('');
    env.out(T.linux.distroOf(dev) + ' ' + host + ' ttyS1');
    env.out('');
    env.out(host + ' login: root');
    env.out('Password: ');
    env.out('Last login: ' + T.linuxDate(T.clock(Math.max(0, state.time.hour - 30), 900)).replace(' -03', '') + ' on ttyS1');
    env.push({ kind: 'linux', dev: dev.id, console: true, via: 'console', user: 'root' });
  }

  T.shells.bmc = {
    prompt(env) { return PROMPT[vendorOf(env.dev)] + ' '; },
    banner(env) {
      const { dev } = env;
      const v = vendorOf(dev);
      const ip = T.mgmtIp(env.state, dev);
      if (v === 'Dell') env.lines(['', 'Connecting to ' + ip + ' (' + bmcName(dev) + ')...', FW.Dell + ' — ' + EQ[dev.model].name + ' — Service Tag ' + T.serial(dev), '']);
      else if (v === 'HPE') env.lines(['User:Administrator logged-in to ' + bmcName(dev) + '.(' + ip + ')', 'iLO 6 Standard 1.59 at  Apr 16 2024', 'Server Name: ' + T.hostName(dev), 'Server Power: ' + (powerState(env) === 'on' ? 'On' : 'Off'), '']);
      else if (v === 'Lenovo') env.lines(['Lenovo XClarity Controller 2 — ' + EQ[dev.model].name, 'Type "help" for a list of commands.', '']);
      else env.lines(['Supermicro ' + FW.Supermicro + ' — SMASH-CLP', 'Type "help" for a list of commands.', '']);
      env.dim('(BMC: funciona com o servidor desligado. Digite "help".)');
    },
    help,
    exec(env, argv) {
      const { state, dev } = env;
      let a = argv.slice();
      if (a[0] === 'racadm') a = a.slice(1);
      const cmd = (a[0] || '').toLowerCase();
      const rest = a.slice(1).join(' ').toLowerCase();
      const v = vendorOf(dev);
      const line = a.join(' ').toLowerCase();
      if (['help', '?', 'h'].includes(cmd)) return help(env);
      if (['exit', 'quit', 'logout'].includes(cmd)) { env.pop(); return env.dim('Connection to ' + T.mgmtIp(state, dev) + ' closed.'); }
      // Log de eventos
      if (cmd === 'getsel' || cmd === 'eventlog' || /^show \/(system1|map1)\/log1/.test(line) || /^sel( list| elist)?$/.test(line) || line === 'syshealth activeevents') {
        if (!(v === 'Dell' || v === 'HPE') || /^sel/.test(line)) return env.lines(selList(env));
        const list = selEntries(env);
        if (!list.length) return env.out(v === 'Dell' ? 'No SEL records.' : 'status=0\nstatus_tag=COMMAND COMPLETED\n(nenhum registro)');
        list.forEach((x, i) => {
          const c = T.clock(x.h, x.s);
          const date = z2(c.M) + '/' + z2(c.D) + '/' + c.Y + ' ' + z2(c.hh) + ':' + z2(c.mm) + ':' + z2(c.ss);
          const cls = x.sev === 'Critical' ? 'err' : x.sev === 'Warning' ? 'warn' : null;
          if (v === 'Dell') {
            env.lines(['Record:      ' + (i + 1), 'Date/Time:   ' + date, 'Source:      system'], null);
            env.out('Severity:    ' + x.sev, cls);
            env.out('Description: ' + x.msg, cls);
            env.out('-'.repeat(79));
          } else {
            env.out('/system1/log1/record' + (i + 1));
            env.lines(['  Targets', '  Properties', '    number=' + (i + 1)]);
            env.out('    severity=' + (x.sev === 'Ok' ? 'Informational' : x.sev), cls);
            env.out('    date=' + date.slice(0, 10), null);
            env.out('    time=' + date.slice(11));
            env.out('    description=' + x.msg, cls);
          }
        });
        return;
      }
      if (cmd === 'clrsel' || line === 'sel clear' || line === 'delete /system1/log1' || line === 'clearlog') {
        dev.selClearedAt = state.time.hour + 1;
        return env.out(v === 'Dell' ? 'The SEL was cleared successfully.' : 'Clearing SEL. Please allow a few seconds to clear.');
      }
      // Sensores
      if (['getsensorinfo', 'sensors', 'sdr', 'temps', 'fans', 'volts', 'sensor'].includes(cmd) || /^show \/system1\/sensor/.test(line) || line === 'sdr list') {
        let rows = sdr(env);
        if (cmd === 'temps') rows = rows.filter((r) => /Temp/.test(typeof r === 'string' ? r : r.t));
        if (cmd === 'fans') rows = rows.filter((r) => /^Fan/.test(typeof r === 'string' ? r : r.t));
        if (cmd === 'volts') rows = rows.filter((r) => /Voltage|Current/.test(typeof r === 'string' ? r : r.t));
        return env.lines(rows);
      }
      if (line === 'syshealth summary' || line === 'syshealth') {
        const incs = DCT.sim.incidents.activeOn(state, dev.id).filter((i) => DCT.sim.incidents.KINDS[i.kind].effect !== 'soft');
        env.out('Power     ' + (powerState(env) === 'on' ? 'On' : 'Off'));
        env.out('State     ' + (powerState(env) === 'off' ? 'System power off/State unknown' : dev.status === 'failed' ? 'System stopped' : 'Booted OS / OS running'));
        env.out('Restarts  ' + (2 + hash(dev.id) % 7));
        if (!incs.length) return env.ok('Active Events: none (system is healthy)');
        env.err('Active Events:');
        for (const i of incs) env.err('  Critical  ' + DCT.sim.incidents.title(state, i));
        return;
      }
      if (cmd === 'getsysinfo' || line === 'show /system1' || line === 'info' || line === 'vpd sys') {
        const sp = DCT.sim.hw.specs(dev);
        return env.lines(['System Information:', 'System Model           = ' + EQ[dev.model].name, 'System Revision        = I', 'System BIOS Version    = ' + (v === 'Dell' ? '1.8.2' : v === 'HPE' ? 'U54 v2.16' : '2.31'), 'Service Tag            = ' + T.serial(dev), 'Host Name              = ' + T.hostName(dev), 'OS Name                = ' + T.linux.DISTRO, 'Power Status           = ' + powerState(env).toUpperCase(), 'CPU                    = ' + dev.config.cpuCount + 'x ' + DCT.data.hw.cpus[dev.config.cpu].name, 'Memory                 = ' + U.fmtRam(sp.ramGB), '', 'BMC Information:', 'Firmware Version       = ' + FW[v], 'Current IP Address     = ' + T.mgmtIp(state, dev), 'MAC Address            = ' + T.mac(dev.id + 'bmc', v), 'DNS RAC Name           = ' + bmcName(dev)]);
      }
      if ((cmd === 'storage' && /get pdisks/.test(rest)) || line === 'show /system1/storage') {
        const ds = T.linux.diskSlots(state, dev);
        const ctl = T.linux.CONTROLLER[dev.model];
        return ds.slots.forEach((st, i) => {
          const s = st === 'Onln' ? 'Ok' : st === 'Rbld' ? 'Warning' : 'Critical';
          const ss = st === 'Onln' ? 'Online' : st === 'Rbld' ? 'Rebuilding' : 'Failed';
          env.out('Disk.Bay.' + i + ':Enclosure.Internal.0-1:RAID.SL.3-1', s !== 'Ok' ? (s === 'Critical' ? 'err' : 'warn') : null);
          env.out('   Status                           = ' + s + '   State = ' + ss + '   (' + ctl + ')', s !== 'Ok' ? (s === 'Critical' ? 'err' : 'warn') : null);
        });
      }
      // Energia
      if (cmd === 'serveraction') {
        const m = { powerstatus: 'status', powerup: 'on', powerdown: 'off', graceshutdown: 'off', powercycle: 'cycle', hardreset: 'cycle' }[(a[1] || '').toLowerCase()];
        if (!m) return env.err('ERROR: Invalid action. Valid: powerstatus, powerup, powerdown, graceshutdown, powercycle, hardreset');
        return doPower(env, m);
      }
      if (cmd === 'power' || line.startsWith('chassis power')) {
        const w = (line.startsWith('chassis power') ? a[2] : a[1] || 'status').toLowerCase();
        const m = { status: 'status', state: 'status', on: 'on', up: 'on', off: 'off', down: 'off', cycle: 'cycle', reset: 'cycle', warm: 'cycle' }[w];
        if (!m) return env.err('Invalid power command: ' + w);
        return doPower(env, m);
      }
      // Console serial
      if (cmd === 'console' || cmd === 'vsp' || line === 'sol activate' || line === 'start /system1/oemhp_vsp1') return openConsole(env);
      return env.err(v === 'Dell' ? 'ERROR: Invalid subcommand specified. Use "help".' : v === 'HPE' ? 'status=2\nstatus_tag=COMMAND PROCESSING FAILED\nerror_tag=COMMAND NOT RECOGNIZED' : 'Unknown command: ' + cmd);
    },
    complete(env, parts) {
      const v = vendorOf(env.dev);
      if (parts.length <= 1) {
        const common = ['help', 'exit', 'getsel', 'sensors', 'power', 'console'];
        if (v === 'Dell') return common.concat(['clrsel', 'getsensorinfo', 'getsysinfo', 'serveraction', 'storage', 'racadm']);
        if (v === 'HPE') return common.concat(['show', 'vsp']);
        if (v === 'Lenovo') return common.concat(['syshealth', 'eventlog', 'temps', 'fans', 'volts']);
        return common.concat(['sel', 'sol']);
      }
      if (parts[0] === 'serveraction') return ['powerstatus', 'powerup', 'powerdown', 'powercycle', 'hardreset', 'graceshutdown'];
      if (parts[0] === 'power') return ['status', 'on', 'off', 'cycle', 'reset'];
      if (parts[0] === 'console') return ['com2', '1'];
      if (parts[0] === 'show') return ['/system1/log1', '/system1/sensors', '/system1'];
      return [];
    },
  };
})();
