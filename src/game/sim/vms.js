/**
 * VMs dos clientes (KVM/libvirt): cada contrato roda como uma VM no host.
 * Estado derivado de incidentes (vm_crash, disk_full) e de ações do operador
 * (state.vmOff[contrato] = 'shutoff' | 'paused').
 *
 * Usado pelo terminal (virsh). Cada ação retorna { ok, msg } com a mensagem
 * de erro do libvirt quando a operação não é válida.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.vms = (function () {
  const ok = (msg) => ({ ok: true, msg });
  const fail = (msg) => ({ ok: false, msg });
  const live = (i) => i.status !== 'resolved';
  const crashOf = (state, c) => state.incidents.find((i) => live(i) && i.kind === 'vm_crash' && i.contract === c.id) || null;
  const diskFullOf = (state, devId) => state.incidents.find((i) => live(i) && i.kind === 'disk_full' && i.targetId === devId) || null;

  const api = {
    /** Nome do domínio no libvirt: tnt-<vlan>-<cliente>. */
    name(state, c) {
      const v = state.ipam.vlans.find((x) => x.tenant === c.id);
      return 'tnt-' + (c.vlan || (v && v.vid) || 0) + '-' + (v ? v.name : c.id).toLowerCase();
    },
    ofHost(state, devId) { return state.contracts.filter((c) => c.serverId === devId); },
    /** 'running' | 'paused' | 'crashed' | 'shut off' */
    state(state, c) {
      const crash = crashOf(state, c);
      const mig = DCT.sim.virt && DCT.sim.virt.migrationOf(state, c.id);
      if (state.vmOff[c.id] === 'shutoff' || (crash && crash.destroyed) || (mig && mig.mode === 'cold')) return 'shut off';
      if (crash) return 'crashed';
      const df = diskFullOf(state, c.serverId);
      if (state.vmOff[c.id] === 'paused' || (df && df.paused.includes(c.id))) return 'paused';
      return 'running';
    },
    /** Motivo da pausa: 'ioerror' (disco cheio) | 'user'. */
    pauseReason(state, c) {
      const df = diskFullOf(state, c.serverId);
      return df && df.paused.includes(c.id) ? 'ioerror' : 'user';
    },
    find(state, devId, q) {
      const list = api.ofHost(state, devId);
      q = String(q || '').toLowerCase();
      return list.find((c) => api.name(state, c) === q) || list.find((c, i) => String(i + 1) === q) || null;
    },
    start(state, c) {
      const n = api.name(state, c);
      if (api.state(state, c) !== 'shut off') return fail("error: Failed to start domain '" + n + "'\nerror: Requested operation is not valid: domain is already running");
      if (DCT.sim.virt.migrationOf(state, c.id)) return fail("error: Failed to start domain '" + n + "'\nerror: Requested operation is not valid: domain has active job (migration out)");
      const df = diskFullOf(state, c.serverId);
      if (df && !df.freed) return fail("error: Failed to start domain '" + n + "'\nerror: internal error: process exited while connecting to monitor: Could not open '/var/lib/libvirt/images/" + n + ".qcow2': No space left on device");
      delete state.vmOff[c.id];
      const crash = crashOf(state, c);
      if (crash) DCT.sim.incidents.vmRecover(state, c.id);
      else DCT.log(state, 'info', 'VM de ' + c.client + ' ligada pelo terminal.');
      return ok("Domain '" + n + "' started");
    },
    reset(state, c) {
      const n = api.name(state, c);
      const st = api.state(state, c);
      if (st === 'shut off') return fail("error: Failed to reset domain '" + n + "'\nerror: Requested operation is not valid: domain is not running");
      if (st === 'crashed') DCT.sim.incidents.vmRecover(state, c.id);
      return ok("Domain '" + n + "' was reset");
    },
    destroy(state, c) {
      const n = api.name(state, c);
      const st = api.state(state, c);
      if (st === 'shut off') return fail("error: Failed to destroy domain '" + n + "'\nerror: Requested operation is not valid: domain is not running");
      const crash = crashOf(state, c);
      if (crash) { crash.destroyed = true; return ok("Domain '" + n + "' destroyed"); }
      state.vmOff[c.id] = 'shutoff';
      api._unpause(state, c);
      DCT.log(state, 'warn', 'VM de ' + c.client + ' desligada à força pelo terminal (virsh destroy).');
      return ok("Domain '" + n + "' destroyed");
    },
    shutdown(state, c) {
      const n = api.name(state, c);
      const st = api.state(state, c);
      if (st === 'shut off') return fail("error: Failed to shutdown domain '" + n + "'\nerror: Requested operation is not valid: domain is not running");
      if (st === 'running') {
        state.vmOff[c.id] = 'shutoff';
        DCT.log(state, 'warn', 'VM de ' + c.client + ' desligada pelo terminal (virsh shutdown).');
      }
      // VM travada ou pausada ignora o ACPI shutdown (como no libvirt real).
      return ok("Domain '" + n + "' is being shutdown");
    },
    suspend(state, c) {
      const n = api.name(state, c);
      const st = api.state(state, c);
      if (st !== 'running' && st !== 'crashed') return fail("error: Failed to suspend domain '" + n + "'\nerror: Requested operation is not valid: domain is not running");
      if (st === 'running') state.vmOff[c.id] = 'paused';
      return ok("Domain '" + n + "' suspended");
    },
    resume(state, c) {
      const n = api.name(state, c);
      if (api.state(state, c) !== 'paused') return fail("error: Failed to resume domain '" + n + "'\nerror: Requested operation is not valid: domain is not paused");
      if (state.vmOff[c.id] === 'paused') { delete state.vmOff[c.id]; return ok("Domain '" + n + "' resumed"); }
      const r = DCT.sim.incidents.vmResume(state, c.serverId, c.id);
      if (r === 'enospc') return fail("error: Failed to resume domain '" + n + "'\nerror: internal error: unable to execute QEMU command 'cont': No space left on device");
      return ok("Domain '" + n + "' resumed");
    },
    _unpause(state, c) {
      const df = diskFullOf(state, c.serverId);
      if (!df || !df.paused.includes(c.id)) return;
      df.paused = df.paused.filter((x) => x !== c.id);
      if (!df.paused.length && df.freed) DCT.sim.incidents.resolve(state, df);
    },
  };
  return api;
})();
