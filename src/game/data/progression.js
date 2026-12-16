/**
 * Progressão da instalação e quadro de funcionários.
 *
 * Níveis: cada expansão é uma obra (capex) que aumenta a sala, a entrada de
 * energia e o aluguel, e libera clientes e equipamentos de maior porte.
 * Os requisitos usam só o estado real da simulação.
 *
 * Funcionários: o jogador contrata "postos" (uma função coberta em horário
 * comercial ou em plantão 24×7). Custos em R$ por mês, já com encargos CLT
 * (INSS patronal, FGTS, 13º, férias e benefícios ≈ 1,8× o salário).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.levels = [
  {
    id: 1, name: 'Server Room', short: 'Server Room',
    desc: 'Uma sala de servidores em prédio comercial: piso elevado, um quadro elétrico e ar-condicionado.',
    room: { w: 18, h: 11 }, supplyKW: 25, rent: 3000, cost: 0, maxPosts: 3,
    clients: ['small_biz', 'ecommerce', 'startup', 'corporate'],
  },
  {
    id: 2, name: 'Enterprise Data Center', short: 'Enterprise DC',
    desc: 'Sala dedicada com subestação própria, piso elevado maior e infraestrutura para equipamentos de alta densidade.',
    room: { w: 26, h: 15 }, supplyKW: 100, rent: 9000, cost: 150000, maxPosts: 8,
    clients: ['hospital', 'ai_vision', 'ai_inference'],
    unlocks: ['Sala 26×15 e 100 kW de entrada', 'Clientes: hospitais, visão computacional e startups de IA', 'Servidores com GPU PCIe: Dell R760xa e Lenovo SR675 V3', 'Racks de alta densidade, InRow, UPS modular de 40 kW e gerador de 150 kVA', 'Cisco ASR 1001-X, Nexus 93180 e link de 10 Gbps'],
  },
  {
    id: 3, name: 'Colocation Facility', short: 'Colocation',
    desc: 'Prédio de colocation com redundância concorrentemente mantível (padrão Tier III) e operação 24×7.',
    room: { w: 34, h: 20 }, supplyKW: 400, rent: 25000, cost: 600000, maxPosts: 20,
    clients: ['bank', 'government', 'ai_training'],
    unlocks: ['Sala 34×20 e 400 kW de entrada', 'Clientes: bancos, governo e laboratórios de IA', 'Servidores HGX de 8 GPUs (XE9680, XE9680L, SYS-821GE)', 'Refrigeração líquida: rack com porta traseira refrigerada e CDUs', 'Juniper MX204 (roteamento de borda de operadora)'],
  },
  {
    id: 4, name: 'Hyperscale Data Center', short: 'Hyperscale',
    desc: 'Campus de grande escala, com eficiência energética de nível de nuvem pública.',
    room: { w: 44, h: 26 }, supplyKW: 1500, rent: 80000, cost: 3500000, maxPosts: 50,
    clients: [],
    unlocks: ['Sala 44×26 e 1,5 MW de entrada', 'Fim da campanha: você construiu um hyperscaler'],
  },
];

DCT.data.staff = {
  CHARGES: 1.8,          // custo empresa / salário (encargos e benefícios)
  HIRING_MONTHS: 0.5,    // recrutamento e integração (em custo mensal do posto)
  SEVERANCE_MONTHS: 1.3, // aviso prévio, multa do FGTS e verbas rescisórias

  roles: {
    tech: {
      label: 'Técnico de data center', short: 'Técnico DC', salary: 4200,
      desc: 'Remote hands: troca discos, fontes, ventoinhas, memória, GPUs e cabos.',
      handles: ['disk_failure', 'psu_failure', 'fan_failure', 'memory_failure', 'memory_ce', 'gpu_failure', 'cable_failure'],
    },
    net: {
      label: 'Analista de redes', short: 'Redes', salary: 8500,
      desc: 'Recupera portas em err-disable, troca transceivers e cuida de switches e roteadores.',
      handles: ['port_errdisable', 'net_failure', 'cable_failure'],
    },
    sys: {
      label: 'Analista de sistemas Linux', short: 'Sysadmin', salary: 8000,
      desc: 'Religa VMs travadas e libera disco dos hosts (o que você faz no terminal).',
      handles: ['vm_crash', 'disk_full'],
    },
    fac: {
      label: 'Técnico de facilities', short: 'Facilities', salary: 5200,
      desc: 'Elétrica e climatização: rearma PDUs, faz manutenção corretiva de ar-condicionado, CDU, UPS e gerador e cuida do pós-incêndio.',
      handles: ['pdu_trip', 'crac_failure', 'ups_failure', 'gen_failure', 'fire'],
    },
  },

  /** speed: multiplica o tempo de reparo. */
  seniority: {
    jr: { label: 'Júnior', mult: 0.7, speed: 1.35 },
    pl: { label: 'Pleno', mult: 1, speed: 1 },
    sr: { label: 'Sênior', mult: 1.45, speed: 0.7 },
  },

  /** business: 1 pessoa, seg–sex 8h–18h. 24x7: escala 12×36 com 4 pessoas + folguista e adicional noturno. */
  coverage: {
    business: { label: 'Horário comercial', detail: 'seg–sex, 8h–18h', headcount: 1, mult: 1 },
    '24x7': { label: 'Plantão 24×7', detail: 'escala 12×36 (5 pessoas)', headcount: 5, mult: 5.3 },
  },

  names: ['Ana Souza', 'Bruno Lima', 'Carla Mendes', 'Diego Rocha', 'Eduarda Alves', 'Felipe Costa', 'Gabriela Nunes', 'Henrique Dias', 'Isabela Martins', 'João Pereira',
    'Karina Lopes', 'Lucas Ferreira', 'Mariana Ribeiro', 'Nicolas Barbosa', 'Olívia Cardoso', 'Paulo Teixeira', 'Rafaela Gomes', 'Samuel Araújo', 'Tatiane Moreira', 'Vinícius Castro',
    'Yasmin Freitas', 'André Pinto', 'Beatriz Correia', 'Caio Monteiro', 'Débora Vieira', 'Elias Santana', 'Fernanda Ramos', 'Gustavo Melo', 'Helena Cunha', 'Igor Batista'],
};

/** Nível mínimo da instalação para comprar equipamentos e contratar links. */
DCT.data.levelGates = {
  equipment: {
    dell_r760xa: 2, lenovo_sr675: 2, dell_xe9680: 3, dell_xe9680l: 3, smc_821ge: 3, rack_liq48: 3, cdu_100: 3, cdu_600: 3,
    rack_vr48: 2, crac_inrow35: 2, ups_gvs40: 2, gen_150: 2, rt_asr1001x: 2, sw_n93180: 2, rt_mx204: 3 },
  isp: { isp_10g: 2 },
};
