/**
 * Funções auxiliares de apresentação (sem estado próprio).
 */
import DCT from '../game';

export const U = DCT.util;
export const EQ = DCT.data.equipment;
export const CFG = DCT.config;

/** Resumo das portas de um modelo: "16× 1GE RJ45 + 2× 10GE SFP+". */
export function portSummary(modelId) {
  const groups = [];
  for (const i of DCT.sim.dcim.interfaces(modelId)) {
    if (i.mgmt) continue;
    const g = groups.find((x) => x.label === i.label);
    if (g) g.n++; else groups.push({ label: i.label, n: 1 });
  }
  return groups.map((g) => g.n + '× ' + g.label).join(' + ');
}

/** Linha de especificações de um modelo do catálogo. */
const GPU_FORM = { pcie: 'PCIe', sxm: 'SXM (HGX)', oam: 'OAM' };
export function specsOf(modelId) {
  const m = EQ[modelId];
  const btu = (w) => U.fmtNum(w * 3.412) + ' BTU/h';
  switch (m.category) {
    case 'rack': return [m.units + 'U', 'PDU ' + m.maxKW + ' kW'].concat(m.liquid ? ['Porta traseira ' + m.liquid.doorKW + ' kW (água)'] : []);
    case 'cooling': return m.liquid ? ['CDU: ' + m.liquidKW + ' kW no circuito de água', 'Bombas ' + U.fmtNum(m.powerKW, 1) + ' kW'] : ['Resfria ' + m.coolingKW + ' kW', 'Consome ' + U.fmtNum(m.powerKW, 1) + ' kW'];
    case 'ups': return [m.capacityKW + ' kW', 'Bateria ' + m.batteryKWh + ' kWh'];
    case 'panel': return ['+' + m.supplyKW + ' kW de capacidade'];
    case 'generator': return [m.capacityKW + ' kW', 'Diesel ' + U.fmtMoney(m.fuelPerHour) + '/h'];
    case 'server': return [m.units + 'U'].concat(m.gpuSlots ? [m.gpuSlots + ' GPUs ' + m.gpuForms.map((f) => GPU_FORM[f]).join('/')] : [], m.dlc ? ['Refrigeração líquida (DLC)'] : [],
      [m.sockets + '× ' + m.cpuSocket, m.dimmSlots + ' slots ' + m.memType, m.bays + ' baias ' + m.ifaces.join('/'), portSummary(modelId), (m.psuSlots > 2 ? m.psuSlots + ' fontes N+N' : m.psuSlots > 1 ? 'Fontes 1+1' : 'Fonte única')]);
    case 'switch': return [m.units + 'U', portSummary(modelId), m.psus > 1 ? 'Fontes 1+1' : 'Fonte única', m.powerW + ' W'];
    case 'router': return [m.units + 'U', U.fmtNum(m.throughputMbps / 1000, m.throughputMbps < 10000 ? 1 : 0) + ' Gbps roteados', portSummary(modelId), m.psus > 1 ? 'Fontes 1+1' : 'Fonte única', m.powerW + ' W'];
    default: return [];
  }
}

/** Especificações de um servidor configurado (ou de qualquer item). */
export function itemSpecs(item) {
  if (EQ[item.model].category !== 'server') return specsOf(item.model);
  const sp = DCT.sim.hw.specs(item);
  return [sp.units + 'U'].concat(sp.gpus ? [sp.gpus + '× ' + DCT.data.hw.gpus[item.config.gpu].name.replace(/^(NVIDIA|AMD Instinct) /, '')] : [], [
    sp.vcpu + ' vCPU', U.fmtRam(sp.ramGB) + ' RAM', U.fmtStorage(sp.storageGB) + ' úteis',
    DCT.data.hw.raid[item.config.raid].name.split(' (')[0], U.fmtNum(sp.nominalW) + ' W',
  ]);
}

/** Estado de cada baia de disco de um servidor: 'failed' | 'rebuilding'. */
export function diskStates(state, devId) {
  const out = [];
  DCT.sim.incidents.activeOn(state, devId, 'disk_failure').forEach((i, k) => { out[i.slot != null ? i.slot : k] = i.status === 'rebuilding' ? 'rebuilding' : 'failed'; });
  if (DCT.sim.incidents.activeOn(state, devId, 'array_failure').length) return Array(64).fill('failed');
  return out;
}

const DEGRADED_LABEL = {
  disk_failure: 'disco com falha (RAID degradado)',
  psu_failure: 'fonte com falha (sem redundância)',
  fan_failure: 'ventoinha com falha',
};

/** Status legível de um equipamento de rack: { tone, label }. */
export function deviceStatus(state, snap, d) {
  const cat = EQ[d.model].category;
  if (d.status === 'failed') return { tone: 'red', label: 'Falha de hardware' };
  if (d.status === 'repairing') return { tone: 'amber', label: 'Em reparo' };
  if (!state.power.itPowered) return { tone: 'red', label: 'Sem energia' };
  if (d.thermal === 'shutdown') return { tone: 'red', label: 'Desligado (superaquecimento)' };
  if (cat === 'server') {
    const s = snap.servers[d.id];
    if (!s || !s.online) return { tone: 'red', label: s ? s.reason : 'Offline' };
    if (d.status === 'degraded') {
      const incs = DCT.sim.incidents.activeOn(state, d.id);
      const reb = incs.find((i) => i.status === 'rebuilding');
      const first = incs.find((i) => DEGRADED_LABEL[i.kind]);
      return { tone: 'amber', label: 'Online — ' + (reb ? 'rebuild do RAID em andamento' : first ? DEGRADED_LABEL[first.kind] : 'degradado') };
    }
    if (d.thermal === 'throttled') return { tone: 'amber', label: 'Online — throttling térmico' };
    return { tone: 'green', label: 'Online' };
  }
  if (cat === 'switch') {
    const sw = snap.net.switchInfo[d.id];
    if (!sw || !sw.connected) return { tone: 'red', label: sw ? sw.reason : 'Desconectado' };
    return { tone: d.thermal === 'throttled' ? 'amber' : 'green', label: 'Conectado ao roteador' };
  }
  return { tone: d.thermal === 'throttled' ? 'amber' : 'green', label: 'Operando' };
}

/** Pior status entre os equipamentos de um rack (para o LED na planta). */
export function rackTone(state, snap, rackId) {
  const devs = DCT.sim.infra.devicesInRack(state, rackId);
  if (!devs.length) return 'gray';
  let tone = 'green';
  for (const d of devs) {
    const t = deviceStatus(state, snap, d).tone;
    if (t === 'red') return 'red';
    if (t === 'amber') tone = 'amber';
  }
  return tone;
}

export function tempTone(t) {
  if (t >= CFG.THROTTLE_C) return 'red';
  if (t >= 28) return 'amber';
  return 'green';
}

export function pctTone(pct) {
  if (pct >= 90) return 'red';
  if (pct >= 75) return 'amber';
  return 'blue';
}

export const POWER_MODE = {
  utility: { label: 'Concessionária', tone: 'green' },
  ups: { label: 'UPS (bateria)', tone: 'amber' },
  generator: { label: 'Gerador', tone: 'amber' },
  blackout: { label: 'BLACKOUT', tone: 'red' },
};

/**
 * Agrupa o estoque por modelo e configuração:
 * [{ key, model, config, ref (id de um item do grupo), count }].
 */
export function inventoryGroups(state, kind) {
  const groups = new Map();
  for (const i of state.inventory) {
    if (kind && EQ[i.model].kind !== kind) continue;
    const key = DCT.sim.hw.itemKey(i);
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { key, model: i.model, config: i.config, ref: i.id, count: 1, used: !!i.used, grade: i.grade });
  }
  const order = Object.keys(EQ);
  return [...groups.values()].sort((a, b) => order.indexOf(a.model) - order.indexOf(b.model));
}

/** Nome do item com o resumo da configuração (servidores). */
export function itemLabel(item) {
  const m = EQ[item.model];
  return item.config ? m.name + ' · ' + DCT.sim.hw.describe(item.model, item.config).short : m.name;
}
