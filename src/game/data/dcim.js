/**
 * Catálogo DCIM/IPAM (modelo inspirado no NetBox):
 *  - tipos de interface e de cabo
 *  - interfaces de cada modelo de equipamento (nomes reais)
 *  - PDUs dos racks, operadoras e blocos IPv4
 *
 * Endereços públicos usam as faixas reservadas para documentação
 * (RFC 5737: 203.0.113.0/24 e 198.51.100.0/24), como em exemplos reais.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.dcim = (function () {
  /** Tipos de interface (slugs do NetBox). media: copper | sfp | qsfp. */
  const ifaceTypes = {
    '1000base-t':        { label: '1GE RJ45',      media: 'copper', mbps: 1000 },
    '1000base-x-sfp':    { label: '1GE SFP',       media: 'sfp',    mbps: 1000 },
    '10gbase-x-sfpp':    { label: '10GE SFP+',     media: 'sfp',    mbps: 10000 },
    '25gbase-x-sfp28':   { label: '25GE SFP28',    media: 'sfp',    mbps: 25000 },
    '100gbase-x-qsfp28': { label: '100GE QSFP28',  media: 'qsfp',   mbps: 100000 },
  };

  /**
   * Tipos de cabo. maxTiles = distância máxima entre racks (em posições da
   * planta; cada posição ~1,2 m com corredor). Fibra inclui 2 transceivers.
   */
  const cableTypes = {
    cat6: { label: 'Cat6 UTP (patch cord)',            media: ['copper'],      cost: 35,  maxTiles: 60, afr: 0.8 },
    dac:  { label: 'DAC twinax (cobre direto)',        media: ['sfp', 'qsfp'], cost: 380, maxTiles: 3,  afr: 0.5 },
    mmf:  { label: 'Fibra OM4 + 2 transceivers SR',    media: ['sfp', 'qsfp'], cost: 1150, maxTiles: 60, afr: 1.5 },
  };

  const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const ifs = (names, type, extra) => names.map((name) => Object.assign({ name, type }, extra || {}));

  const MGMT = { Dell: 'iDRAC', HPE: 'iLO', Lenovo: 'XCC', Supermicro: 'BMC' };
  /** Servidores: BMC + 2× 1GE onboard + placa OCP. */
  function serverIfaces(vendor, ocp) {
    const list = [{ name: MGMT[vendor] || 'BMC', type: '1000base-t', mgmt: true }];
    list.push(...ifs(['eno1', 'eno2'], '1000base-t'));
    if (ocp) list.push(...ifs(['ens1f0', 'ens1f1'], ocp));
    return list;
  }

  const interfaces = {
    dell_r250:    serverIfaces('Dell', null),
    dell_r660:    serverIfaces('Dell', '25gbase-x-sfp28'),
    dell_r760:    serverIfaces('Dell', '25gbase-x-sfp28'),
    hpe_dl360:    serverIfaces('HPE', '25gbase-x-sfp28'),
    hpe_dl385:    serverIfaces('HPE', '25gbase-x-sfp28'),
    lenovo_sr650: serverIfaces('Lenovo', '25gbase-x-sfp28'),
    smc_as1115:   serverIfaces('Supermicro', '10gbase-x-sfpp'),
    dell_r760xa:  serverIfaces('Dell', '25gbase-x-sfp28'),
    lenovo_sr675: serverIfaces('Lenovo', '25gbase-x-sfp28'),
    dell_xe9680:  serverIfaces('Dell', '25gbase-x-sfp28'),
    dell_xe9680l: serverIfaces('Dell', '25gbase-x-sfp28'),
    smc_821ge:    serverIfaces('Supermicro', '25gbase-x-sfp28'),

    // uplink: portas reservadas para subir ao roteador (o cabeamento automático não liga servidores nelas)
    sw_crs326: [
      ...ifs(range(24, (i) => 'ether' + (i + 1)), '1000base-t'),
      ...ifs(['sfp-sfpplus1', 'sfp-sfpplus2'], '10gbase-x-sfpp', { uplink: true }),
    ],
    sw_c9200l: [
      ...ifs(range(48, (i) => 'Gi1/0/' + (i + 1)), '1000base-t'),
      ...ifs(range(4, (i) => 'Te1/1/' + (i + 1)), '10gbase-x-sfpp', { uplink: true }),
    ],
    sw_n93180: [
      ...ifs(range(48, (i) => 'Eth1/' + (i + 1)), '25gbase-x-sfp28'),
      ...ifs(range(6, (i) => 'Eth1/' + (i + 49)), '100gbase-x-qsfp28', { uplink: true }),
    ],
    rt_ccr2004: [
      ...ifs(range(16, (i) => 'ether' + (i + 1)), '1000base-t'),
      ...ifs(['sfp-sfpplus1', 'sfp-sfpplus2'], '10gbase-x-sfpp'),
    ],
    rt_ccr2116: [
      ...ifs(range(12, (i) => 'ether' + (i + 1)), '1000base-t'),
      ...ifs(range(4, (i) => 'sfp-sfpplus' + (i + 1)), '10gbase-x-sfpp'),
    ],
    rt_asr1001x: [
      ...ifs(range(6, (i) => 'Gi0/0/' + i), '1000base-x-sfp'),
      ...ifs(['Te0/0/0', 'Te0/0/1'], '10gbase-x-sfpp'),
    ],
    rt_mx204: [
      ...ifs(range(4, (i) => 'et-0/0/' + i), '100gbase-x-qsfp28'),
      ...ifs(range(8, (i) => 'xe-0/1/' + i), '10gbase-x-sfpp'),
    ],
  };

  /** Sistema operacional/CLI de cada modelo (terminal simulado). */
  const os = {
    dell_r250: 'linux', dell_r660: 'linux', dell_r760: 'linux', hpe_dl360: 'linux', hpe_dl385: 'linux', lenovo_sr650: 'linux', smc_as1115: 'linux',
    dell_r760xa: 'linux', lenovo_sr675: 'linux', dell_xe9680: 'linux', dell_xe9680l: 'linux', smc_821ge: 'linux',
    sw_crs326: 'routeros', rt_ccr2004: 'routeros', rt_ccr2116: 'routeros',
    sw_c9200l: 'iosxe', rt_asr1001x: 'iosxe', sw_n93180: 'nxos', rt_mx204: 'junos',
  };

  return {
    os,
    ifaceTypes,
    cableTypes,
    interfaces,
    /** Tomadas por PDU (cada rack tem PDU-A e PDU-B, alimentações independentes). */
    pduOutlets: { rack_sx42: 24, rack_vr48: 42, rack_liq48: 36 },
    providers: { primary: 'Fibrax Telecom', redundant: 'ConectaSul Networks' },
    /** Bloco IPv4 incluso no link dedicado e blocos adicionais (aluguel mensal). */
    ispBlock: { base: '203.0.113.0', len: 29 },
    extraBlocks: {
      b29: { len: 29, monthly: 180, label: '/29 (8 endereços)' },
      b28: { len: 28, monthly: 350, label: '/28 (16 endereços)' },
      b27: { len: 27, monthly: 680, label: '/27 (32 endereços)' },
    },
    extraBase: '198.51.100.0',
    /** IPs públicos exigidos por tipo de cliente. */
    publicIps: { small_biz: 1, ecommerce: 2, startup: 4, corporate: 2, hospital: 4, bank: 8, government: 6, ai_vision: 2, ai_inference: 4, ai_training: 4 },
    OOB_REPAIR_FACTOR: 0.75, // reparos 25% mais rápidos com BMC acessível (diagnóstico remoto)
  };
})();
