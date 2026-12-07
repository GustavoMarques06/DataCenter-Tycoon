/**
 * Catálogo de equipamentos com modelos reais.
 *  - kind 'floor': ocupa uma posição da planta (racks, refrigeração, energia)
 *  - kind 'rack' : instalado em rack, ocupa unidades (U)
 *
 * Servidores são chassis configuráveis (ver data/hardware.js e sim/hardware.js):
 * soquete, tipo de memória, slots, baias, interfaces de disco e fontes aceitas.
 * Preços em R$ são aproximações de mercado para balanceamento.
 * afr = taxa anual de falha (%).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.equipment = {
  // ================= Piso: racks =================
  rack_sx42: {
    name: 'APC NetShelter SX 42U', vendor: 'APC', kind: 'floor', category: 'rack', cost: 8500,
    units: 42, maxKW: 7,
    desc: 'Rack 42U (AR3100) com PDU métrica 32 A monofásica (7 kW). Precisa de um switch top-of-rack para conectar os servidores.',
  },
  rack_vr48: {
    name: 'Vertiv VR 48U alta densidade', vendor: 'Vertiv', kind: 'floor', category: 'rack', cost: 16000,
    units: 48, maxKW: 15,
    desc: 'Rack 48U com PDU trifásica de 15 kW, para servidores de alta densidade.',
  },

  rack_liq48: {
    name: 'Vertiv VR 48U + porta traseira Liebert DCD', vendor: 'Vertiv', kind: 'floor', category: 'rack', cost: 95000,
    units: 48, maxKW: 60, liquid: { doorKW: 35 },
    desc: 'Rack para IA com PDUs trifásicas de 60 kW, porta traseira com trocador de calor a água (retira até 35 kW do ar quente) e manifold para servidores com refrigeração direto no chip. Só funciona com uma CDU na sala.',
  },

  // ================= Piso: refrigeração =================
  ac_split36: {
    name: 'Split inverter 36.000 BTU/h', vendor: 'Genérico', kind: 'floor', category: 'cooling', cost: 9000,
    coolingKW: 10.5, powerKW: 3.3, afr: 12, precision: false,
    desc: 'Ar-condicionado de conforto, comum em salas pequenas. Barato, mas falha com frequência e não foi feito para operar 24/7.',
  },
  crac_pdx25: {
    name: 'Vertiv Liebert PDX 25 kW', vendor: 'Vertiv', kind: 'floor', category: 'cooling', cost: 115000,
    coolingKW: 25, powerKW: 6.5, afr: 3, precision: true,
    desc: 'Ar de precisão (CRAC) de expansão direta com compressor digital scroll. Projetado para operação contínua.',
  },
  crac_inrow35: {
    name: 'Schneider InRow RD 35 kW', vendor: 'Schneider Electric', kind: 'floor', category: 'cooling', cost: 165000,
    coolingKW: 35, powerKW: 8.5, afr: 3, precision: true, inrow: true,
    desc: 'Refrigeração in-row: fica entre os racks e captura o calor na origem. Muito eficaz para racks vizinhos.',
  },

  // CDU: bombeia o líquido dos racks refrigerados a água e troca o calor com o circuito do prédio.
  cdu_100: {
    name: 'Vertiv CoolChip CDU 100', vendor: 'Vertiv', kind: 'floor', category: 'cooling', cost: 260000,
    coolingKW: 0, liquidKW: 100, powerKW: 2.5, afr: 2.5, precision: true, liquid: true,
    desc: 'Unidade de distribuição de líquido (CDU) de 100 kW: alimenta portas traseiras refrigeradas e servidores com refrigeração direto no chip. Não resfria o ar da sala.',
  },
  cdu_600: {
    name: 'Vertiv CoolChip CDU 600', vendor: 'Vertiv', kind: 'floor', category: 'cooling', cost: 1150000,
    coolingKW: 0, liquidKW: 600, powerKW: 10, afr: 2.5, precision: true, liquid: true,
    desc: 'CDU de 600 kW para fileiras inteiras de racks de IA. Bombas redundantes internas; ainda assim, sem ela os racks líquidos aquecem em minutos.',
  },

  // ================= Piso: energia =================
  ups_srt6: {
    name: 'APC Smart-UPS SRT 6 kVA', vendor: 'APC', kind: 'floor', category: 'ups', cost: 21000,
    capacityKW: 6, batteryKWh: 0.9, afr: 2,
    desc: 'UPS online de dupla conversão (SRT6KXLI). Autonomia de minutos: serve para segurar a carga até o gerador partir.',
  },
  ups_srt10: {
    name: 'APC Smart-UPS SRT 10 kVA', vendor: 'APC', kind: 'floor', category: 'ups', cost: 33000,
    capacityKW: 10, batteryKWh: 1.5, afr: 2,
    desc: 'UPS online de dupla conversão (SRT10KXLI).',
  },
  ups_gvs40: {
    name: 'APC Galaxy VS 40 kW', vendor: 'APC', kind: 'floor', category: 'ups', cost: 190000,
    capacityKW: 40, batteryKWh: 8, afr: 1.5,
    desc: 'UPS trifásica modular para salas maiores, com gabinete de baterias.',
  },
  panel_qdc125: {
    name: 'Quadro de distribuição 125 A trifásico', vendor: 'Genérico', kind: 'floor', category: 'panel', cost: 22000,
    supplyKW: 60,
    desc: 'Novo circuito trifásico de 125 A: amplia a capacidade elétrica da sala em 60 kW.',
  },
  gen_55: {
    name: 'Grupo gerador diesel 55 kVA', vendor: 'Stemac', kind: 'floor', category: 'generator', cost: 85000,
    capacityKW: 44, fuelPerHour: 75, afr: 4,
    desc: 'Partida automática (QTA) em ~10 s. Com UPS, a transferência é transparente; sem UPS, os servidores caem até o gerador assumir.',
  },
  gen_150: {
    name: 'Cummins C150D5 150 kVA', vendor: 'Cummins', kind: 'floor', category: 'generator', cost: 230000,
    capacityKW: 120, fuelPerHour: 190, afr: 3,
    desc: 'Grupo gerador diesel de 150 kVA com transferência automática.',
  },

  // ================= Rack: servidores (chassis configuráveis) =================
  dell_r250: {
    name: 'Dell PowerEdge R250', vendor: 'Dell', kind: 'rack', category: 'server', cost: 7000,
    units: 1, sockets: 1, cpuSocket: 'LGA1200', memType: 'DDR4-UDIMM', dimmSlots: 4, bays: 4,
    ifaces: ['SATA'], psuSlots: 1, psuOptions: ['psu_450'], baseW: 45,
    desc: 'Servidor 1U de entrada, 1 soquete Xeon E-2300, até 4 discos SATA. Fonte única (sem redundância).',
    presets: {
      'Entrada':     { cpu: 'xeon_e2314', cpuCount: 1, mem: 'ddr4_16', memCount: 2, drive: 'ssd_480', driveCount: 2, raid: 'raid1', psu: 'psu_450', psuCount: 1 },
      'Equilibrado': { cpu: 'xeon_e2378', cpuCount: 1, mem: 'ddr4_32', memCount: 2, drive: 'ssd_960', driveCount: 2, raid: 'raid1', psu: 'psu_450', psuCount: 1 },
      'Máximo':      { cpu: 'xeon_e2388g', cpuCount: 1, mem: 'ddr4_32', memCount: 4, drive: 'ssd_1920', driveCount: 4, raid: 'raid10', psu: 'psu_450', psuCount: 1 },
    },
  },
  dell_r660: {
    name: 'Dell PowerEdge R660', vendor: 'Dell', kind: 'rack', category: 'server', cost: 25000,
    units: 1, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 10,
    ifaces: ['SATA', 'SAS', 'NVMe'], psuSlots: 2, psuOptions: ['psu_800', 'psu_1100', 'psu_1400'], baseW: 95,
    desc: 'Servidor 1U de 2 soquetes Xeon Scalable 4ª geração, 32 slots DDR5 e 10 baias de 2,5".',
    presets: {
      'Equilibrado':     { cpu: 'xeon_s4410y', cpuCount: 2, mem: 'ddr5_32', memCount: 8, drive: 'ssd_960', driveCount: 4, raid: 'raid10', psu: 'psu_800', psuCount: 2 },
      'Alto desempenho': { cpu: 'xeon_g6430', cpuCount: 2, mem: 'ddr5_64', memCount: 16, drive: 'nvme_3840', driveCount: 6, raid: 'raid10', psu: 'psu_1400', psuCount: 2 },
    },
  },
  dell_r760: {
    name: 'Dell PowerEdge R760', vendor: 'Dell', kind: 'rack', category: 'server', cost: 30000,
    units: 2, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 24,
    ifaces: ['SATA', 'SAS', 'NVMe'], psuSlots: 2, psuOptions: ['psu_1100', 'psu_1400', 'psu_1800'], baseW: 115,
    desc: 'Servidor 2U de 2 soquetes com 24 baias de 2,5": ideal para armazenamento ou NVMe em massa.',
    presets: {
      'Armazenamento':   { cpu: 'xeon_s4416', cpuCount: 2, mem: 'ddr5_32', memCount: 8, drive: 'hdd_2400', driveCount: 16, raid: 'raid6', psu: 'psu_1100', psuCount: 2 },
      'Alto desempenho': { cpu: 'xeon_g6448y', cpuCount: 2, mem: 'ddr5_64', memCount: 16, drive: 'nvme_3840', driveCount: 12, raid: 'raid10', psu: 'psu_1400', psuCount: 2 },
    },
  },
  hpe_dl360: {
    name: 'HPE ProLiant DL360 Gen11', vendor: 'HPE', kind: 'rack', category: 'server', cost: 24000,
    units: 1, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 10,
    ifaces: ['SATA', 'SAS', 'NVMe'], psuSlots: 2, psuOptions: ['psu_800', 'psu_1100', 'psu_1400'], baseW: 95,
    desc: 'Servidor 1U de 2 soquetes, referência em densidade de computação.',
    presets: {
      'Equilibrado': { cpu: 'xeon_s4410y', cpuCount: 2, mem: 'ddr5_32', memCount: 8, drive: 'ssd_1920', driveCount: 4, raid: 'raid10', psu: 'psu_800', psuCount: 2 },
      'Computação':  { cpu: 'xeon_g6430', cpuCount: 2, mem: 'ddr5_64', memCount: 16, drive: 'nvme_3840', driveCount: 4, raid: 'raid10', psu: 'psu_1400', psuCount: 2 },
    },
  },
  hpe_dl385: {
    name: 'HPE ProLiant DL385 Gen11', vendor: 'HPE', kind: 'rack', category: 'server', cost: 28000,
    units: 2, sockets: 2, cpuSocket: 'SP5', memType: 'DDR5-RDIMM', dimmSlots: 24, bays: 24,
    ifaces: ['SATA', 'SAS', 'NVMe'], psuSlots: 2, psuOptions: ['psu_1100', 'psu_1400', 'psu_1800'], baseW: 120,
    desc: 'Servidor 2U de 2 soquetes AMD EPYC 9004: até 192 núcleos por servidor.',
    presets: {
      'Equilibrado':      { cpu: 'epyc_9354', cpuCount: 2, mem: 'ddr5_32', memCount: 12, drive: 'nvme_3840', driveCount: 6, raid: 'raid10', psu: 'psu_1400', psuCount: 2 },
      'Densidade máxima': { cpu: 'epyc_9654', cpuCount: 2, mem: 'ddr5_128', memCount: 24, drive: 'nvme_7680', driveCount: 8, raid: 'raid10', psu: 'psu_1800', psuCount: 2 },
    },
  },
  lenovo_sr650: {
    name: 'Lenovo ThinkSystem SR650 V3', vendor: 'Lenovo', kind: 'rack', category: 'server', cost: 27000,
    units: 2, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 24,
    ifaces: ['SATA', 'SAS', 'NVMe'], psuSlots: 2, psuOptions: ['psu_1100', 'psu_1400', 'psu_1800'], baseW: 115,
    desc: 'Servidor 2U de 2 soquetes, muito usado para virtualização.',
    presets: {
      'Equilibrado':    { cpu: 'xeon_s4416', cpuCount: 2, mem: 'ddr5_32', memCount: 16, drive: 'ssd_1920', driveCount: 8, raid: 'raid6', psu: 'psu_1100', psuCount: 2 },
      'Virtualização':  { cpu: 'xeon_p8480', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_7680', driveCount: 8, raid: 'raid10', psu: 'psu_1800', psuCount: 2 },
    },
  },
  smc_as1115: {
    name: 'Supermicro AS-1115CS-TNR', vendor: 'Supermicro', kind: 'rack', category: 'server', cost: 16000,
    units: 1, sockets: 1, cpuSocket: 'SP5', memType: 'DDR5-RDIMM', dimmSlots: 12, bays: 10,
    ifaces: ['SATA', 'NVMe'], psuSlots: 2, psuOptions: ['psu_800', 'psu_1100'], baseW: 80,
    desc: 'Servidor 1U de 1 soquete AMD EPYC: ótimo custo por núcleo.',
    presets: {
      'Econômico': { cpu: 'epyc_9124', cpuCount: 1, mem: 'ddr5_32', memCount: 6, drive: 'nvme_3840', driveCount: 2, raid: 'raid1', psu: 'psu_800', psuCount: 2 },
      'Denso':     { cpu: 'epyc_9554', cpuCount: 1, mem: 'ddr5_64', memCount: 12, drive: 'nvme_7680', driveCount: 4, raid: 'raid10', psu: 'psu_1100', psuCount: 2 },
    },
  },

  // ================= Rack: servidores com GPU =================
  dell_r760xa: {
    name: 'Dell PowerEdge R760xa', vendor: 'Dell', kind: 'rack', category: 'server', cost: 45000,
    units: 2, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 8,
    ifaces: ['SATA', 'SAS', 'NVMe'], psuSlots: 2, psuOptions: ['psu_2400', 'psu_2800'], baseW: 180,
    gpuSlots: 4, gpuForms: ['pcie'],
    desc: 'Servidor 2U de 2 soquetes com até 4 GPUs PCIe de largura dupla na frente do chassi. Bom para inferência e visão computacional.',
    presets: {
      'Inferência (L40S)': { cpu: 'xeon_s4416', cpuCount: 2, mem: 'ddr5_32', memCount: 16, drive: 'nvme_3840', driveCount: 2, raid: 'raid1', psu: 'psu_2400', psuCount: 2, gpu: 'l40s', gpuCount: 4 },
      'Visão (L4)':        { cpu: 'xeon_s4410y', cpuCount: 2, mem: 'ddr5_32', memCount: 8, drive: 'nvme_7680', driveCount: 4, raid: 'raid10', psu: 'psu_2400', psuCount: 2, gpu: 'l4', gpuCount: 4 },
      'H100 PCIe':         { cpu: 'xeon_g6430', cpuCount: 2, mem: 'ddr5_64', memCount: 16, drive: 'nvme_3840', driveCount: 4, raid: 'raid10', psu: 'psu_2400', psuCount: 2, gpu: 'h100p', gpuCount: 4 },
    },
  },
  lenovo_sr675: {
    name: 'Lenovo ThinkSystem SR675 V3', vendor: 'Lenovo', kind: 'rack', category: 'server', cost: 60000,
    units: 3, sockets: 2, cpuSocket: 'SP5', memType: 'DDR5-RDIMM', dimmSlots: 24, bays: 8,
    ifaces: ['SATA', 'NVMe'], psuSlots: 4, psuOptions: ['psu_2400', 'psu_2800'], baseW: 260,
    gpuSlots: 8, gpuForms: ['pcie'],
    desc: 'Servidor 3U de 2 soquetes AMD EPYC com até 8 GPUs PCIe de largura dupla e 4 fontes (N+N).',
    presets: {
      'Inferência (8× L40S)': { cpu: 'epyc_9354', cpuCount: 2, mem: 'ddr5_64', memCount: 12, drive: 'nvme_3840', driveCount: 4, raid: 'raid10', psu: 'psu_2400', psuCount: 4, gpu: 'l40s', gpuCount: 8 },
      '8× H100 PCIe':         { cpu: 'epyc_9554', cpuCount: 2, mem: 'ddr5_64', memCount: 24, drive: 'nvme_7680', driveCount: 4, raid: 'raid10', psu: 'psu_2400', psuCount: 4, gpu: 'h100p', gpuCount: 8 },
    },
  },
  dell_xe9680: {
    name: 'Dell PowerEdge XE9680', vendor: 'Dell', kind: 'rack', category: 'server', cost: 220000,
    units: 6, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 8,
    ifaces: ['NVMe'], psuSlots: 6, psuOptions: ['psu_2800'], baseW: 1200,
    gpuSlots: 8, gpuForms: ['sxm', 'oam'],
    desc: 'Servidor 6U para treinamento: placa HGX com 8 GPUs SXM ligadas por NVLink (ou 8 AMD MI300X), 6 fontes de 2800 W (3+3) e uma parede de ventoinhas. Perto de 8 kW por servidor.',
    presets: {
      'HGX H100': { cpu: 'xeon_g6448y', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_3840', driveCount: 8, raid: 'raid10', psu: 'psu_2800', psuCount: 6, gpu: 'h100', gpuCount: 8 },
      'HGX H200': { cpu: 'xeon_p8480', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_7680', driveCount: 8, raid: 'raid10', psu: 'psu_2800', psuCount: 6, gpu: 'h200', gpuCount: 8 },
      'MI300X':   { cpu: 'xeon_p8480', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_7680', driveCount: 8, raid: 'raid10', psu: 'psu_2800', psuCount: 6, gpu: 'mi300x', gpuCount: 8 },
    },
  },
  dell_xe9680l: {
    name: 'Dell PowerEdge XE9680L', vendor: 'Dell', kind: 'rack', category: 'server', cost: 260000,
    units: 4, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 8,
    ifaces: ['NVMe'], psuSlots: 6, psuOptions: ['psu_2800'], baseW: 700,
    gpuSlots: 8, gpuForms: ['sxm'], dlc: true,
    desc: 'Versão de 4U com refrigeração líquida direto no chip: placas frias nas GPUs e CPUs levam ~80% do calor para a água. Exige rack com manifold e CDU.',
    presets: {
      'HGX H100 (líquido)': { cpu: 'xeon_g6448y', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_3840', driveCount: 8, raid: 'raid10', psu: 'psu_2800', psuCount: 6, gpu: 'h100', gpuCount: 8 },
      'HGX H200 (líquido)': { cpu: 'xeon_p8480', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_7680', driveCount: 8, raid: 'raid10', psu: 'psu_2800', psuCount: 6, gpu: 'h200', gpuCount: 8 },
    },
  },
  smc_821ge: {
    name: 'Supermicro SYS-821GE-TNHR', vendor: 'Supermicro', kind: 'rack', category: 'server', cost: 180000,
    units: 8, sockets: 2, cpuSocket: 'LGA4677', memType: 'DDR5-RDIMM', dimmSlots: 32, bays: 8,
    ifaces: ['NVMe'], psuSlots: 6, psuOptions: ['psu_3000'], baseW: 1300,
    gpuSlots: 8, gpuForms: ['sxm'],
    desc: 'Servidor 8U refrigerado a ar com placa HGX de 8 GPUs SXM. Mais barato que o XE9680, mas ocupa 8U.',
    presets: {
      'HGX H100': { cpu: 'xeon_g6448y', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_3840', driveCount: 8, raid: 'raid10', psu: 'psu_3000', psuCount: 6, gpu: 'h100', gpuCount: 8 },
      'HGX H200': { cpu: 'xeon_p8480', cpuCount: 2, mem: 'ddr5_64', memCount: 32, drive: 'nvme_7680', driveCount: 8, raid: 'raid10', psu: 'psu_3000', psuCount: 6, gpu: 'h200', gpuCount: 8 },
    },
  },

  // ================= Rack: rede =================
  sw_crs326: {
    name: 'MikroTik CRS326-24G-2S+', vendor: 'MikroTik', kind: 'rack', category: 'switch', cost: 1900,
    units: 1, psus: 1, ports: 24, speed: '1 GbE', powerW: 25, afr: 2,
    desc: 'Switch gerenciável 24× 1 GbE + 2× SFP+ 10 GbE de uplink. Barato e popular em provedores brasileiros.',
  },
  sw_c9200l: {
    name: 'Cisco Catalyst 9200L-48T-4X', vendor: 'Cisco', kind: 'rack', category: 'switch', cost: 19000,
    units: 1, psus: 1, ports: 48, speed: '1 GbE', powerW: 80, afr: 1,
    desc: 'Switch de acesso 48× 1 GbE com 4 uplinks 10 GbE.',
  },
  sw_n93180: {
    name: 'Cisco Nexus 93180YC-FX', vendor: 'Cisco', kind: 'rack', category: 'switch', cost: 98000,
    units: 1, psus: 2, ports: 48, speed: '25 GbE', powerW: 260, afr: 0.8,
    desc: 'Switch de datacenter 48× 25 GbE + 6× 100 GbE.',
  },
  rt_ccr2004: {
    name: 'MikroTik CCR2004-16G-2S+', vendor: 'MikroTik', kind: 'rack', category: 'router', cost: 5200,
    units: 1, psus: 2, ports: 8, throughputMbps: 3000, powerW: 45, afr: 2,
    desc: 'Roteador de borda com RouterOS. Roteia ~3 Gbps com firewall e NAT ativos. Aceita até 8 switches.',
  },
  rt_ccr2116: {
    name: 'MikroTik CCR2116-12G-4S+', vendor: 'MikroTik', kind: 'rack', category: 'router', cost: 13000,
    units: 1, psus: 2, ports: 12, throughputMbps: 15000, powerW: 90, afr: 1.5,
    desc: 'Roteador de 16 núcleos ARM, ~15 Gbps de roteamento. Aceita até 12 switches.',
  },
  rt_asr1001x: {
    name: 'Cisco ASR 1001-X', vendor: 'Cisco', kind: 'rack', category: 'router', cost: 85000,
    units: 1, psus: 2, ports: 6, throughputMbps: 20000, powerW: 400, afr: 0.8,
    desc: 'Roteador de borda corporativo/operadora, 20 Gbps. Aceita até 6 switches.',
  },
  rt_mx204: {
    name: 'Juniper MX204', vendor: 'Juniper', kind: 'rack', category: 'router', cost: 380000,
    units: 1, psus: 2, ports: 16, throughputMbps: 400000, powerW: 400, afr: 0.6,
    desc: 'Roteador universal de 400 Gbps com 4× 100 GbE e 8× 10 GbE. Aceita até 16 switches.',
  },
};

/** Planos de link de internet (serviço mensal, não ocupa espaço). */
DCT.data.ispPlans = {
  none:     { name: 'Sem link',      mbps: 0,     monthly: 0 },
  isp_100:  { name: 'Link dedicado 100 Mbps', mbps: 100,   monthly: 900 },
  isp_500:  { name: 'Link dedicado 500 Mbps', mbps: 500,   monthly: 3200 },
  isp_1g:   { name: 'Link dedicado 1 Gbps',   mbps: 1000,  monthly: 5500 },
  isp_10g:  { name: 'Link dedicado 10 Gbps',  mbps: 10000, monthly: 28000 },
};

DCT.data.categoryLabels = {
  rack: 'Rack', cooling: 'Refrigeração', ups: 'UPS', panel: 'Elétrica', generator: 'Gerador',
  server: 'Servidor', switch: 'Switch', router: 'Roteador',
};
