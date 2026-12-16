/**
 * Componentes de servidor com modelos e especificações reais.
 * Preços em R$ são aproximações de mercado (com impostos de importação) e
 * servem ao balanceamento — não são cotações.
 * AFR = taxa anual de falha (%), base para a probabilidade de falha.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.hw = {
  cpus: {
    // Intel Xeon E-2300 (LGA1200) — servidores de entrada
    xeon_e2314:  { name: 'Intel Xeon E-2314',          socket: 'LGA1200', cores: 4,  threads: 4,   ghz: 2.8,  tdp: 65,  price: 1800 },
    xeon_e2378:  { name: 'Intel Xeon E-2378',          socket: 'LGA1200', cores: 8,  threads: 16,  ghz: 2.6,  tdp: 65,  price: 3600 },
    xeon_e2388g: { name: 'Intel Xeon E-2388G',         socket: 'LGA1200', cores: 8,  threads: 16,  ghz: 3.2,  tdp: 95,  price: 4300 },
    // Intel Xeon Scalable 4ª geração (LGA4677)
    xeon_s4410y: { name: 'Intel Xeon Silver 4410Y',    socket: 'LGA4677', cores: 12, threads: 24,  ghz: 2.0,  tdp: 150, price: 5500 },
    xeon_s4416:  { name: 'Intel Xeon Silver 4416+',    socket: 'LGA4677', cores: 20, threads: 40,  ghz: 2.0,  tdp: 165, price: 9500 },
    xeon_g6430:  { name: 'Intel Xeon Gold 6430',       socket: 'LGA4677', cores: 32, threads: 64,  ghz: 2.1,  tdp: 270, price: 14500 },
    xeon_g6448y: { name: 'Intel Xeon Gold 6448Y',      socket: 'LGA4677', cores: 32, threads: 64,  ghz: 2.1,  tdp: 225, price: 22000 },
    xeon_p8480:  { name: 'Intel Xeon Platinum 8480+',  socket: 'LGA4677', cores: 56, threads: 112, ghz: 2.0,  tdp: 350, price: 62000 },
    // AMD EPYC 9004 "Genoa" (SP5)
    epyc_9124:   { name: 'AMD EPYC 9124',              socket: 'SP5',     cores: 16, threads: 32,  ghz: 3.0,  tdp: 200, price: 7000 },
    epyc_9354:   { name: 'AMD EPYC 9354',              socket: 'SP5',     cores: 32, threads: 64,  ghz: 3.25, tdp: 280, price: 18000 },
    epyc_9554:   { name: 'AMD EPYC 9554',              socket: 'SP5',     cores: 64, threads: 128, ghz: 3.1,  tdp: 360, price: 42000 },
    epyc_9654:   { name: 'AMD EPYC 9654',              socket: 'SP5',     cores: 96, threads: 192, ghz: 2.4,  tdp: 360, price: 66000 },
  },

  memory: {
    ddr4_16:  { name: '16 GB DDR4-3200 ECC UDIMM',  type: 'DDR4-UDIMM', gb: 16,  w: 3, afr: 0.2, price: 650 },
    ddr4_32:  { name: '32 GB DDR4-3200 ECC UDIMM',  type: 'DDR4-UDIMM', gb: 32,  w: 4, afr: 0.2, price: 1200 },
    ddr5_16:  { name: '16 GB DDR5-4800 RDIMM',      type: 'DDR5-RDIMM', gb: 16,  w: 4, afr: 0.2, price: 750 },
    ddr5_32:  { name: '32 GB DDR5-4800 RDIMM',      type: 'DDR5-RDIMM', gb: 32,  w: 5, afr: 0.2, price: 1350 },
    ddr5_64:  { name: '64 GB DDR5-4800 RDIMM',      type: 'DDR5-RDIMM', gb: 64,  w: 6, afr: 0.25, price: 2700 },
    ddr5_128: { name: '128 GB DDR5-4800 RDIMM 3DS', type: 'DDR5-RDIMM', gb: 128, w: 8, afr: 0.3, price: 7200 },
  },

  drives: {
    ssd_480:    { name: 'Kingston DC600M 480 GB',        iface: 'SATA', media: 'SSD', gb: 480,  w: 3,  afr: 0.5, price: 480,  rebuildHPerTB: 1.2 },
    ssd_960:    { name: 'Samsung PM893 960 GB',          iface: 'SATA', media: 'SSD', gb: 960,  w: 3,  afr: 0.5, price: 780,  rebuildHPerTB: 1.2 },
    ssd_1920:   { name: 'Samsung PM893 1,92 TB',         iface: 'SATA', media: 'SSD', gb: 1920, w: 3,  afr: 0.5, price: 1450, rebuildHPerTB: 1.2 },
    nvme_3840:  { name: 'Samsung PM9A3 3,84 TB (U.2)',   iface: 'NVMe', media: 'SSD', gb: 3840, w: 12, afr: 0.4, price: 3300, rebuildHPerTB: 0.6 },
    nvme_7680:  { name: 'Micron 7450 PRO 7,68 TB (U.3)', iface: 'NVMe', media: 'SSD', gb: 7680, w: 14, afr: 0.4, price: 6600, rebuildHPerTB: 0.6 },
    hdd_2000:   { name: 'Seagate Exos 7E2000 2 TB',      iface: 'SATA', media: 'HDD', gb: 2000, w: 7,  afr: 1.6, price: 950,  rebuildHPerTB: 3.5 },
    hdd_2400:   { name: 'Seagate Exos 10E2400 2,4 TB 10K', iface: 'SAS', media: 'HDD', gb: 2400, w: 8, afr: 1.4, price: 1750, rebuildHPerTB: 3 },
  },

  psus: {
    psu_450:  { name: 'Fonte 450 W (cabeada)',     w: 450,  afr: 1.2, price: 600 },
    psu_800:  { name: 'Fonte 800 W Platinum',      w: 800,  afr: 0.9, price: 1250 },
    psu_1100: { name: 'Fonte 1100 W Titanium',     w: 1100, afr: 0.9, price: 1800 },
    psu_1400: { name: 'Fonte 1400 W Platinum',     w: 1400, afr: 0.9, price: 2200 },
    psu_1800: { name: 'Fonte 1800 W Titanium',     w: 1800, afr: 0.9, price: 3100 },
    psu_2400: { name: 'Fonte 2400 W Platinum',     w: 2400, afr: 1.0, price: 4200 },
    psu_2800: { name: 'Fonte 2800 W Titanium',     w: 2800, afr: 1.0, price: 5600 },
    psu_3000: { name: 'Fonte 3000 W Titanium',     w: 3000, afr: 1.0, price: 6200 },
  },

  /**
   * Aceleradores (tflops = FP16 denso, sem esparsidade). form: 'pcie' (placa de largura dupla), 'sxm' (NVIDIA HGX de 8 GPUs
   * com NVLink/NVSwitch) ou 'oam' (AMD Instinct, plataforma de 8 GPUs com Infinity Fabric).
   * afr: GPUs de treino falham bem mais que CPUs (Xid 79, HBM, NVLink); a base é a taxa
   * observada em clusters grandes.
   */
  gpus: {
    l4:     { name: 'NVIDIA L4',               form: 'pcie', memGB: 24,  mem: 'GDDR6', tdp: 72,  tflops: 121,  afr: 1.5, price: 24000 },
    l40s:   { name: 'NVIDIA L40S',             form: 'pcie', memGB: 48,  mem: 'GDDR6', tdp: 350, tflops: 362,  afr: 2,   price: 68000 },
    h100p:  { name: 'NVIDIA H100 PCIe 80 GB',  form: 'pcie', memGB: 80,  mem: 'HBM2e', tdp: 350, tflops: 756,  afr: 3,   price: 190000 },
    h100:   { name: 'NVIDIA H100 SXM5 80 GB',  form: 'sxm',  memGB: 80,  mem: 'HBM3',  tdp: 700, tflops: 989,  afr: 4,   price: 210000 },
    h200:   { name: 'NVIDIA H200 SXM5 141 GB', form: 'sxm',  memGB: 141, mem: 'HBM3e', tdp: 700, tflops: 989,  afr: 4,   price: 265000 },
    mi300x: { name: 'AMD Instinct MI300X',     form: 'oam',  memGB: 192, mem: 'HBM3',  tdp: 750, tflops: 1307, afr: 4,   price: 200000 },
  },

  /**
   * Níveis de RAID. usable(n, gb) = capacidade útil; tolerance = discos que
   * podem falhar sem perda de dados (garantido).
   */
  /**
   * Sistemas operacionais do host (escolhidos na compra; dá para reinstalar depois).
   * licensePerCore: licença perpétua por núcleo físico (mínimo de 16 núcleos por servidor, como no
   *   licenciamento real do Windows Server). monthly: assinatura por servidor. maxWinVms: VMs Windows
   *   cobertas pela licença (Standard = 2; Datacenter = ilimitadas). softRate: frequência relativa de
   *   falhas de software (VM travada, disco cheio). Preços em R$ aproximados.
   */
  os: {
    ubuntu:  { name: 'Ubuntu Server 24.04 LTS', short: 'Ubuntu 24.04', tiny: 'Ubuntu', family: 'linux', distro: 'ubuntu', hypervisor: 'KVM / libvirt', licensePerCore: 0, monthly: 0, softRate: 1,
               desc: 'Grátis. KVM/libvirt, Ceph e Pacemaker. O padrão dos provedores.' },
    debian:  { name: 'Debian 12 (bookworm)', short: 'Debian 12', tiny: 'Debian', family: 'linux', distro: 'debian', hypervisor: 'KVM / libvirt', licensePerCore: 0, monthly: 0, softRate: 0.9,
               desc: 'Grátis e conservador: pacotes antigos e muito estáveis (−10% de falhas de software).' },
    rhel:    { name: 'Red Hat Enterprise Linux 9.4', short: 'RHEL 9', tiny: 'RHEL', family: 'linux', distro: 'rhel', hypervisor: 'KVM / libvirt', licensePerCore: 0, monthly: 390, softRate: 0.6,
               desc: 'Assinatura com suporte da Red Hat: −40% de falhas de software. Atualiza com dnf.' },
    win_std: { name: 'Windows Server 2025 Standard', short: 'Win 2025 Std', tiny: 'WS Std', family: 'windows', hypervisor: 'Hyper-V', licensePerCore: 400, monthly: 0, softRate: 1.15, maxWinVms: 2,
               desc: 'Licença por núcleo (mín. 16). Hospeda até 2 VMs Windows de clientes. Hyper-V, sem Ceph.' },
    win_dc:  { name: 'Windows Server 2025 Datacenter', short: 'Win 2025 DC', tiny: 'WS DC', family: 'windows', hypervisor: 'Hyper-V', licensePerCore: 2300, monthly: 0, softRate: 1.15, maxWinVms: Infinity,
               desc: 'Licença por núcleo (mín. 16). VMs Windows ilimitadas. Hyper-V, sem Ceph.' },
  },
  /** Núcleos mínimos licenciados por servidor (Windows Server). */
  OS_MIN_CORES: 16,

  raid: {
    none:   { name: 'Sem RAID (discos independentes)', min: 1, tolerance: 0, usable: (n, gb) => n * gb },
    raid0:  { name: 'RAID 0 (striping)',               min: 2, tolerance: 0, usable: (n, gb) => n * gb },
    raid1:  { name: 'RAID 1 (espelhamento)',           min: 2, max: 2, tolerance: 1, usable: (n, gb) => gb },
    raid5:  { name: 'RAID 5 (paridade simples)',       min: 3, tolerance: 1, usable: (n, gb) => (n - 1) * gb },
    raid6:  { name: 'RAID 6 (paridade dupla)',         min: 4, tolerance: 2, usable: (n, gb) => (n - 2) * gb },
    raid10: { name: 'RAID 10 (espelho + striping)',    min: 4, even: true, tolerance: 1, usable: (n, gb) => (n / 2) * gb },
  },
};
