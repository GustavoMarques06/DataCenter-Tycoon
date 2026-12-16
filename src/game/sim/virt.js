/**
 * Virtualização: clusters KVM (Pacemaker/Corosync), armazenamento Ceph,
 * migração de VMs (live e a frio), modo de manutenção e HA com fencing.
 *
 *  state.clusters[]    { id, name, hosts[devId], storage: 'local'|'ceph', ha }
 *  state.migrations[]  { id, contract, from, to, mode: 'live'|'block'|'cold', startedAt, endsAt, dataGB, mbps }
 *  device.maint        host em standby (pcs node standby): não recebe VMs e é evacuado
 *  contract.blip       { h, f, label } perda parcial da hora (HA, fim de migração a frio)
 *
 * Regras reais modeladas:
 *  - Live migration só entre hosts do mesmo cluster e do mesmo fabricante de CPU;
 *    o modelo de CPU das VMs é o mais antigo do cluster (baseline).
 *  - Sem storage compartilhado, a live migration copia o disco junto (block migration).
 *  - VMs com GPU dedicada (passthrough VFIO) só migram a frio, mesmo dentro do cluster.
 *    Com Ceph, só a RAM trafega.
 *  - Ceph: réplica 3, min_size 2, domínio de falha = host. Precisa de ≥ 3 hosts e
 *    rede de 10 Gbps. Tolera 1 host fora; com 2 fora, os PGs ficam inativos e o I/O para.
 *  - HA exige Ceph (o disco precisa sobreviver ao host), quorum e fencing pelo BMC:
 *    sem conseguir isolar o host com certeza, o cluster não religa as VMs (split-brain).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.virt = (function () {
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const U = DCT.util;
  const ok = (msg, extra) => Object.assign({ ok: true, msg }, extra || {});
  const fail = (msg) => ({ ok: false, msg });
  const infra = () => DCT.sim.infra;

  const CEPH = { size: 3, minSize: 2, nearfull: 0.85, minHosts: 3, minMbps: 10000 };
  const MIG_EFF = 0.8;     // fração do link útil para a migração
  const DIRTY = 1.25;      // páginas reescritas durante a cópia da RAM (pre-copy)
  const HA_BLIP = 0.92;    // ~5 min fora do ar na hora em que o HA religa a VM

  const GEN = {
    LGA1200: { vendor: 'Intel', rank: 1, label: 'Rocket Lake', qemu: 'Skylake-Client-noTSX-IBRS' },
    LGA4677: { vendor: 'Intel', rank: 2, label: 'Sapphire Rapids', qemu: 'SapphireRapids' },
    SP5: { vendor: 'AMD', rank: 1, label: 'EPYC Genoa', qemu: 'EPYC-Genoa' },
  };
  const genOf = (dev) => GEN[HW.cpus[dev.config.cpu].socket];
  const servers = (state) => infra().servers(state);

  const api = {
    CEPH,
    cpuVendor: (dev) => genOf(dev).vendor,
    cpuGen: genOf,

    clusterOf(state, devId) { return state.clusters.find((c) => c.hosts.includes(devId)) || null; },
    cephOf(state, devId) { const c = api.clusterOf(state, devId); return c && c.storage === 'ceph' ? c : null; },
    byId(state, id) { return state.clusters.find((c) => c.id === id) || null; },
    hostsOf(state, cl) { return cl.hosts.map((id) => infra().deviceById(state, id)).filter(Boolean); },

    /** Modelo de CPU exposto às VMs: o da geração mais antiga do cluster. */
    baseline(state, cl) {
      const gens = api.hostsOf(state, cl).map(genOf);
      if (!gens.length) return null;
      return gens.reduce((a, b) => (b.rank < a.rank ? b : a));
    },

    // ---------------- Ceph ----------------
    pool(state, cl) {
      const rawGB = U.sum(api.hostsOf(state, cl), (d) => DCT.sim.hw.specs(d).rawGB);
      const usableGB = rawGB / CEPH.size;
      const usedGB = U.sum(state.contracts.filter((c) => api.storageCluster(state, c) === cl), (c) => c.req.storageGB);
      return { rawGB, usableGB, usedGB, limitGB: usableGB * CEPH.nearfull, osds: U.sum(api.hostsOf(state, cl), (d) => d.config.driveCount) };
    },
    /** Em que pool Ceph está o disco da VM (considera migração a frio entrando no cluster). */
    storageCluster(state, c) {
      const m = api.migrationOf(state, c.id);
      const cl = api.cephOf(state, c.serverId);
      if (cl) return cl;
      return m ? api.cephOf(state, m.to) : null;
    },
    poolFree(state, cl, excludeContractId) {
      const p = api.pool(state, cl);
      const ex = excludeContractId ? state.contracts.find((c) => c.id === excludeContractId) : null;
      const back = ex && api.storageCluster(state, ex) === cl ? ex.req.storageGB : 0;
      return p.limitGB - p.usedGB + back;
    },

    /**
     * Saúde de um cluster, a partir do status dos servidores do snapshot.
     * blocked = I/O do Ceph parado (PGs abaixo de min_size).
     */
    health(state, cl, srvInfo) {
      const hosts = api.hostsOf(state, cl);
      const down = hosts.filter((d) => !(srvInfo[d.id] && srvInfo[d.id].online));
      const up = hosts.length - down.length;
      const quorum = up > hosts.length / 2;
      const msgs = [];
      let level = 0; // 0 ok, 1 warn, 2 err
      const warn = (m) => { msgs.push(m); level = Math.max(level, 1); };
      const err = (m) => { msgs.push(m); level = 2; };
      let blocked = false;
      if (!quorum) err('Cluster sem quorum (' + up + ' de ' + hosts.length + ' nós): o HA não age.');
      if (cl.storage === 'ceph') {
        const p = api.pool(state, cl);
        if (down.length >= CEPH.size - CEPH.minSize + 1 || up < CEPH.minSize) {
          blocked = true;
          err(down.length + ' hosts com OSDs fora: PGs inativos (abaixo de min_size ' + CEPH.minSize + '). I/O das VMs bloqueado.');
        } else if (down.length) {
          warn('Degraded data redundancy: OSDs de ' + down.map((d) => d.name).join(', ') + ' fora; PGs com 2 de 3 réplicas.');
        }
        if (hosts.length < CEPH.minHosts) err('Ceph com ' + hosts.length + ' hosts: réplica 3 exige ao menos 3.');
        if (p.usedGB > p.limitGB) warn('Pool acima de ' + Math.round(CEPH.nearfull * 100) + '% (nearfull).');
        const slow = hosts.filter((d) => srvInfo[d.id] && srvInfo[d.id].online && srvInfo[d.id].linkMbps < CEPH.minMbps);
        if (slow.length) warn('Rede de ' + DCT.sim.dcim.fmtMbps(Math.min(...slow.map((d) => srvInfo[d.id].linkMbps))) + ' em ' + slow.map((d) => d.name).join(', ') + ': o Ceph pede 10 Gbps ou mais.');
        const disks = state.incidents.filter((i) => i.kind === 'disk_failure' && i.status !== 'resolved' && cl.hosts.includes(i.targetId)).length;
        if (disks) warn(disks + ' OSD(s) com disco em falha: recuperação (backfill) em andamento.');
      } else if (down.length) {
        warn('Hosts fora: ' + down.map((d) => d.name).join(', ') + '.');
      }
      if (cl.ha && cl.storage !== 'ceph') warn('HA sem storage compartilhado não religa VMs.');
      return { level, status: ['HEALTH_OK', 'HEALTH_WARN', 'HEALTH_ERR'][level], msgs, blocked, quorum, up, down: down.map((d) => d.id) };
    },

    // ---------------- Clusters ----------------
    create(state, name, hostIds, opts) {
      opts = opts || {};
      name = String(name || '').trim() || 'cluster-' + String(state.clusters.length + 1).padStart(2, '0');
      if (!/^[a-z0-9][a-z0-9-]{1,30}$/i.test(name)) return fail('Nome inválido: use letras, números e hífen.');
      if (state.clusters.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('Já existe um cluster com esse nome.');
      const hosts = (hostIds || []).map((id) => infra().deviceById(state, id)).filter((d) => d && EQ[d.model].category === 'server');
      if (hosts.length < 2) return fail('Um cluster precisa de pelo menos 2 hosts.');
      const busy = hosts.find((d) => api.clusterOf(state, d.id));
      if (busy) return fail(busy.name + ' já está no cluster ' + api.clusterOf(state, busy.id).name + '.');
      const vendors = new Set(hosts.map(api.cpuVendor));
      if (vendors.size > 1) return fail('Não dá para misturar Intel e AMD no mesmo cluster: a live migration entre fabricantes é impossível.');
      const fams = new Set(hosts.map((d) => DCT.sim.hw.osOf(d.config).family));
      if (fams.size > 1) return fail('Não dá para misturar Linux (KVM) e Windows (Hyper-V) no mesmo cluster.');
      const cl = { id: DCT.state.newId(state, 'K'), name, hosts: hosts.map((d) => d.id), storage: 'local', ha: false };
      state.clusters.push(cl);
      if (opts.storage === 'ceph') {
        const r = api.enableCeph(state, cl.id, true);
        if (!r.ok) { state.clusters.pop(); return r; }
      }
      DCT.log(state, 'success', 'Cluster ' + name + ' criado com ' + hosts.map((d) => d.name).join(', ') + ' (CPU das VMs: ' + api.baseline(state, cl).qemu + ').');
      if (cl.storage === 'ceph') api._cephLog(state, cl);
      if (opts.ha) {
        const r = api.setHA(state, cl.id, true);
        if (!r.ok) return ok('Cluster criado, mas o HA não foi ligado: ' + r.msg, { id: cl.id });
      }
      return ok('Cluster ' + name + ' criado.', { id: cl.id });
    },

    addHost(state, clusterId, devId) {
      const cl = api.byId(state, clusterId);
      const d = infra().deviceById(state, devId);
      if (!cl || !d || EQ[d.model].category !== 'server') return fail('Host inválido.');
      if (api.clusterOf(state, devId)) return fail(d.name + ' já está em um cluster.');
      const v = api.cpuVendor(api.hostsOf(state, cl)[0]);
      if (api.cpuVendor(d) !== v) return fail(d.name + ' tem CPU ' + api.cpuVendor(d) + '; o cluster é ' + v + '.');
      const fam = DCT.sim.hw.osOf(api.hostsOf(state, cl)[0].config).family;
      if (DCT.sim.hw.osOf(d.config).family !== fam) return fail(d.name + ' roda ' + DCT.sim.hw.osOf(d.config).short + '; o cluster é ' + (fam === 'windows' ? 'Windows (Hyper-V)' : 'Linux (KVM)') + '.');
      if (cl.storage === 'ceph') {
        const snap = DCT.sim.snapshot(state);
        if ((snap.servers[d.id] || {}).linkMbps < CEPH.minMbps) return fail(d.name + ' não tem link de 10 Gbps ou mais para o Ceph.');
      }
      cl.hosts.push(d.id);
      DCT.log(state, 'info', d.name + ' entrou no cluster ' + cl.name + (cl.storage === 'ceph' ? ' (' + d.config.driveCount + ' OSDs novos; o Ceph rebalanceia os dados)' : '') + '.');
      return ok(d.name + ' adicionado ao cluster.');
    },

    removeHost(state, clusterId, devId) {
      const cl = api.byId(state, clusterId);
      if (!cl || !cl.hosts.includes(devId)) return fail('Host não está no cluster.');
      const d = infra().deviceById(state, devId);
      if (cl.storage === 'ceph') {
        if (state.contracts.some((c) => c.serverId === devId)) return fail('Evacue as VMs de ' + d.name + ' antes (modo de manutenção).');
        if (cl.hosts.length - 1 < CEPH.minHosts) return fail('O Ceph precisa de ao menos 3 hosts. Desative o cluster em vez disso.');
        const p = api.pool(state, cl);
        const after = (p.rawGB - DCT.sim.hw.specs(d).rawGB) / CEPH.size * CEPH.nearfull;
        if (p.usedGB > after) return fail('Sem os OSDs de ' + d.name + ' o pool não comporta os dados atuais.');
      }
      if (state.migrations.some((m) => m.from === devId || m.to === devId)) return fail('Há migrações em andamento envolvendo ' + d.name + '.');
      cl.hosts = cl.hosts.filter((x) => x !== devId);
      delete d.maint;
      DCT.log(state, 'info', d.name + ' saiu do cluster ' + cl.name + '.');
      if (cl.hosts.length < 2) api.remove(state, cl.id, true);
      return ok(d.name + ' removido do cluster.');
    },

    remove(state, clusterId, quiet) {
      const cl = api.byId(state, clusterId);
      if (!cl) return fail('Cluster não encontrado.');
      if (cl.storage === 'ceph' && state.contracts.some((c) => api.storageCluster(state, c) === cl) && !quiet) {
        return fail('O pool Ceph guarda discos de VMs. Migre-as para fora do cluster antes de desmontá-lo.');
      }
      if (state.migrations.some((m) => cl.hosts.includes(m.from) || cl.hosts.includes(m.to))) return fail('Há migrações em andamento no cluster.');
      for (const d of api.hostsOf(state, cl)) delete d.maint;
      state.clusters = state.clusters.filter((c) => c !== cl);
      DCT.log(state, 'warn', 'Cluster ' + cl.name + ' desfeito.');
      return ok('Cluster desfeito.');
    },

    _cephLog(state, cl) {
      const p = api.pool(state, cl);
      DCT.log(state, 'success', 'Ceph ativado em ' + cl.name + ': ' + p.osds + ' OSDs, ' + U.fmtStorage(p.usableGB) + ' úteis (réplica 3). Os discos das VMs foram importados para o pool RBD.');
    },
    enableCeph(state, clusterId, quiet) {
      const cl = api.byId(state, clusterId);
      if (!cl) return fail('Cluster não encontrado.');
      if (cl.storage === 'ceph') return fail('O cluster já usa Ceph.');
      const hosts = api.hostsOf(state, cl);
      if (hosts.some((d) => DCT.sim.hw.osOf(d.config).family !== 'linux')) return fail('O Ceph roda só em hosts Linux. Clusters Windows não têm storage compartilhado aqui.');
      if (hosts.length < CEPH.minHosts) return fail('O Ceph com réplica 3 precisa de ao menos 3 hosts (o cluster tem ' + hosts.length + ').');
      const snap = DCT.sim.snapshot(state);
      const slow = hosts.filter((d) => (snap.servers[d.id] || {}).linkMbps < CEPH.minMbps);
      if (slow.length) return fail('Rede insuficiente para o Ceph em ' + slow.map((d) => d.name).join(', ') + ': ligue as portas de 10/25 Gbps (switch com SFP+/SFP28).');
      cl.storage = 'ceph';
      const p = api.pool(state, cl);
      if (p.usedGB > p.limitGB) { cl.storage = 'local'; return fail('Os discos das VMs (' + U.fmtStorage(p.usedGB) + ') não cabem no pool (' + U.fmtStorage(p.limitGB) + ' úteis com réplica 3).'); }
      if (!quiet) api._cephLog(state, cl);
      return ok('Ceph ativado.');
    },

    setHA(state, clusterId, on) {
      const cl = api.byId(state, clusterId);
      if (!cl) return fail('Cluster não encontrado.');
      if (on && cl.storage !== 'ceph') return fail('O HA precisa de storage compartilhado: ative o Ceph no cluster.');
      if (on) {
        const noFence = api.hostsOf(state, cl).filter((d) => !DCT.sim.dcim.oobReachable(state, d));
        cl.ha = true;
        DCT.log(state, 'success', 'HA ativado em ' + cl.name + ' (fencing via IPMI nos BMCs).');
        if (noFence.length) DCT.log(state, 'warn', 'Sem BMC na rede de gerência em ' + noFence.map((d) => d.name).join(', ') + ': o fencing desses hosts vai falhar.');
        return ok('HA ativado.');
      }
      cl.ha = false;
      DCT.log(state, 'info', 'HA desativado em ' + cl.name + '.');
      return ok('HA desativado.');
    },

    // ---------------- Migração ----------------
    migrationOf(state, contractId) { return state.migrations.find((m) => m.contract === contractId) || null; },
    incoming(state, devId) { return state.migrations.filter((m) => m.to === devId); },
    sameCluster(state, a, b) { const c = api.clusterOf(state, a); return !!c && c.hosts.includes(b); },

    /** Plano de migração (sem iniciar): modo, dados, banda e duração em horas. */
    plan(state, contractId, toId, opts) {
      opts = opts || {};
      const c = state.contracts.find((x) => x.id === contractId);
      if (!c) return fail('Contrato não encontrado.');
      const from = infra().deviceById(state, c.serverId), to = infra().deviceById(state, toId);
      if (!to || EQ[to.model].category !== 'server') return fail('Selecione um servidor.');
      if (to.id === from.id) return fail('A VM já está neste host.');
      if (api.migrationOf(state, c.id)) return fail('A VM já está migrando.');
      if (to.maint) return fail(to.name + ' está em modo de manutenção.');
      if (!DCT.sim.customers.fits(state, to, c.req, c.id)) return fail(to.name + ' não tem recursos livres suficientes.');
      const snap = opts.snap || DCT.sim.snapshot(state);
      const si = snap.servers[from.id], di = snap.servers[to.id];
      if (!di || !di.online) return fail(to.name + ' está fora do ar.');
      const cluster = api.sameCluster(state, from.id, to.id);
      const shared = cluster && !!api.cephOf(state, from.id);
      let mode = 'cold';
      // GPU em passthrough (VFIO): o estado da placa não é copiável, então só migra a frio.
      const gpu = !!(c.req.gpus);
      if (gpu && opts.live === true) return fail('VMs com GPU dedicada (passthrough VFIO) não migram a quente: desligue e migre a frio.');
      if (cluster && opts.live !== false && !gpu) {
        if (api.cpuVendor(from) !== api.cpuVendor(to)) return fail('CPU incompatível entre os hosts.');
        if (!si || !si.online) return fail(from.name + ' está fora do ar: não há o que migrar a quente.');
        if (DCT.sim.vms.state(state, c) !== 'running') return fail('Só VMs em execução migram a quente.');
        mode = shared ? 'live' : 'block';
      }
      if (mode === 'cold' && si && !si.online && !shared) return fail('O disco da VM está em ' + from.name + ', que está fora do ar.');
      const mbps = Math.min(si && si.online ? si.linkMbps : di.linkMbps, di.linkMbps) * MIG_EFF;
      if (!(mbps > 0)) return fail('Sem caminho de rede entre os hosts.');
      const dataGB = mode === 'live' ? c.req.ramGB * DIRTY : mode === 'block' ? c.req.storageGB + c.req.ramGB * DIRTY : (shared ? 0 : c.req.storageGB);
      const hours = Math.max(0.01, (dataGB * 8000) / mbps / 3600);
      return ok('', { c, from, to, mode, dataGB, mbps, hours });
    },

    /** Inicia a migração (live se possível; a frio, com a VM desligada, fora do cluster). */
    migrate(state, contractId, toId, opts) {
      const p = api.plan(state, contractId, toId, opts);
      if (!p.ok) return p;
      const h = state.time.hour;
      const m = { id: DCT.state.newId(state, 'M'), contract: p.c.id, from: p.from.id, to: p.to.id, mode: p.mode, startedAt: h, endsAt: h + p.hours, dataGB: p.dataGB, mbps: p.mbps, by: (opts && opts.by) || null };
      state.migrations.push(m);
      const how = { live: 'Live migration (Ceph: só a RAM)', block: 'Live migration com cópia do disco', cold: 'Migração a frio (VM desligada)' }[p.mode];
      DCT.log(state, p.mode === 'cold' ? 'warn' : 'info', how + ': ' + p.c.client + ' de ' + p.from.name + ' para ' + p.to.name + ' — ' + U.fmtStorage(p.dataGB) + ' a ' + DCT.sim.dcim.fmtMbps(p.mbps) + ', ~' + fmtH(p.hours) + '.');
      return ok(how + ' iniciada (~' + fmtH(p.hours) + ').', { id: m.id, mode: p.mode, hours: p.hours });
    },

    cancelMigration(state, contractId, why) {
      const m = api.migrationOf(state, contractId);
      if (!m) return fail('Nenhuma migração em andamento.');
      state.migrations = state.migrations.filter((x) => x !== m);
      const c = state.contracts.find((x) => x.id === contractId);
      if (why !== false) DCT.log(state, 'warn', 'Migração de ' + (c ? c.client : '?') + ' cancelada' + (why ? ': ' + why : '') + '. A VM segue em ' + infra().deviceById(state, m.from).name + '.');
      return ok('Migração cancelada.');
    },

    progress(state, m) { return U.clamp((state.time.hour - m.startedAt) / Math.max(1e-6, m.endsAt - m.startedAt), 0, 1); },

    // ---------------- Manutenção ----------------
    setMaint(state, devId, on) {
      const d = infra().deviceById(state, devId);
      if (!d) return fail('Host inválido.');
      const cl = api.clusterOf(state, devId);
      if (on && !cl) return fail('O modo de manutenção (evacuação automática) exige que o host esteja em um cluster.');
      if (!!d.maint === !!on) return fail(on ? d.name + ' já está em manutenção.' : d.name + ' não está em manutenção.');
      if (on) d.maint = true; else delete d.maint;
      DCT.log(state, 'info', on ? d.name + ' em modo de manutenção (standby): as VMs serão migradas para outros hosts de ' + cl.name + '.' : d.name + ' saiu do modo de manutenção e volta a receber VMs.');
      return ok(on ? 'Evacuando ' + d.name + '.' : d.name + ' disponível.');
    },
    /** Host em manutenção já sem VMs (nem migrações saindo). */
    evacuated(state, devId) { return !state.contracts.some((c) => c.serverId === devId) && !state.migrations.some((m) => m.from === devId || m.to === devId); },

    /** Melhor destino no cluster para a VM: online, fora de manutenção, com mais RAM livre. */
    pickTarget(state, c, cl, srvInfo, exclude) {
      const cands = api.hostsOf(state, cl).filter((d) => d.id !== c.serverId && d.id !== exclude && !d.maint && srvInfo[d.id] && srvInfo[d.id].online && DCT.sim.customers.fits(state, d, c.req, c.id));
      if (!cands.length) return null;
      const freeRam = (d) => DCT.sim.hw.specs(d).ramGB - DCT.sim.customers.serverUsage(state, d.id).ramGB;
      return cands.sort((a, b) => freeRam(b) - freeRam(a))[0];
    },

    /** Move a VM de host na hora (fim de migração ou restart pelo HA). */
    _place(state, c, toId) {
      c.serverId = toId;
      DCT.sim.dcim.moveTenant(state, c);
      DCT.sim.incidents.forgetContract(state, c.id);
    },

    // ---------------- Tick ----------------
    /** Avança migrações, evacuações e HA. Retorna true se mudou algum posicionamento. */
    tick(state, snap) {
      const h = state.time.hour;
      const S = snap.servers;
      let changed = false;
      // Migrações
      for (const m of state.migrations.slice()) {
        const c = state.contracts.find((x) => x.id === m.contract);
        if (!c) { state.migrations = state.migrations.filter((x) => x !== m); continue; }
        const srcUp = S[m.from] && S[m.from].online, dstUp = S[m.to] && S[m.to].online;
        const shared = !!api.cephOf(state, m.from) && api.sameCluster(state, m.from, m.to);
        if (!dstUp) { api.cancelMigration(state, c.id, infra().deviceById(state, m.to).name + ' caiu durante a migração'); continue; }
        if (!srcUp && m.mode !== 'cold' ) { api.cancelMigration(state, c.id, infra().deviceById(state, m.from).name + ' caiu durante a migração'); continue; }
        if (!srcUp && m.mode === 'cold' && !shared) { api.cancelMigration(state, c.id, 'o host de origem caiu durante a cópia do disco'); continue; }
        if (h >= m.endsAt) {
          state.migrations = state.migrations.filter((x) => x !== m);
          const from = infra().deviceById(state, m.from), to = infra().deviceById(state, m.to);
          if (m.mode === 'cold') {
            // A VM volta no destino; a hora corrente perde só a fração que faltava da cópia.
            const lost = U.clamp(m.endsAt - Math.max(m.startedAt, h - 1), 0, 1);
            c.blip = { h, f: 1 - lost, label: 'Migração a frio concluída' };
          }
          api._place(state, c, m.to);
          state.stats.migrations = (state.stats.migrations || 0) + 1;
          if (m.mode !== 'cold') state.stats.liveMigrations = (state.stats.liveMigrations || 0) + 1;
          DCT.log(state, 'success', 'Migração concluída: ' + c.client + ' agora roda em ' + to.name + (m.mode === 'cold' ? '' : ' (sem parada)') + '.');
          changed = true;
          if (from && from.maint && api.evacuated(state, from.id)) DCT.log(state, 'success', from.name + ' evacuado: pronto para manutenção (pode desligar ou trocar peças sem afetar clientes).');
        }
      }
      // Evacuação de hosts em manutenção
      for (const d of servers(state).filter((x) => x.maint)) {
        const cl = api.clusterOf(state, d.id);
        if (!cl) { delete d.maint; continue; }
        if (!(S[d.id] && S[d.id].online)) continue;
        for (const c of state.contracts.filter((x) => x.serverId === d.id && !api.migrationOf(state, x.id))) {
          const t = api.pickTarget(state, c, cl, S);
          if (!t) {
            if (d.evacBlockedAt == null) DCT.log(state, 'warn', 'Evacuação de ' + d.name + ' parada: nenhum host de ' + cl.name + ' tem recursos para ' + c.client + '.');
            d.evacBlockedAt = h;
            continue;
          }
          if (api.migrate(state, c.id, t.id, { snap }).ok) d.evacBlockedAt = null;
        }
      }
      // HA
      for (const cl of state.clusters) {
        if (!cl.ha || cl.storage !== 'ceph') continue;
        const hl = api.health(state, cl, S);
        for (const d of api.hostsOf(state, cl)) {
          if (S[d.id] && S[d.id].online) { d.haFenceFailed = false; continue; }
          const hosted = state.contracts.filter((c) => c.serverId === d.id && state.vmOff[c.id] !== 'shutoff');
          if (!hosted.length) continue;
          if (!hl.quorum || hl.blocked) continue;
          // STONITH: o cluster só religa as VMs se tiver certeza de que o host está desligado.
          const bmcPower = state.power.itPowered && DCT.sim.dcim.powerFeedOk(state, d);
          if (!(DCT.sim.dcim.oobReachable(state, d) && bmcPower)) {
            if (!d.haFenceFailed) DCT.log(state, 'error', 'HA: fencing de ' + d.name + ' falhou (BMC inacessível via IPMI). As VMs não serão religadas para evitar split-brain.');
            d.haFenceFailed = true;
            continue;
          }
          if (DCT.sim.power.deviceRunning(state, d) && !d.adminOff && !(d.bootUntil > h)) {
            DCT.sim.dcim.serverPower(state, d.id, 'cycle'); // host isolado da rede: o fence reinicia
            DCT.log(state, 'warn', 'HA: ' + d.name + ' isolado — fence_ipmilan reiniciou o host.');
          }
          for (const c of hosted) {
            const m = api.migrationOf(state, c.id);
            if (m) state.migrations = state.migrations.filter((x) => x !== m);
            const t = api.pickTarget(state, c, cl, S, d.id);
            if (!t) { DCT.log(state, 'error', 'HA: sem capacidade em ' + cl.name + ' para religar a VM de ' + c.client + '.'); continue; }
            api._place(state, c, t.id);
            c.blip = { h, f: HA_BLIP, label: 'Religada pelo HA em ' + t.name };
            state.stats.haRestarts = (state.stats.haRestarts || 0) + 1;
            DCT.log(state, 'warn', 'HA: VM de ' + c.client + ' religada em ' + t.name + ' (' + d.name + ' caiu).');
            changed = true;
          }
        }
      }
      return changed;
    },
  };

  function fmtH(h) {
    if (h < 1 / 60) return Math.max(1, Math.round(h * 3600)) + ' s';
    if (h < 1) return Math.round(h * 60) + ' min';
    return U.fmtDuration(Math.ceil(h));
  }
  api.fmtH = fmtH;
  return api;
})();
