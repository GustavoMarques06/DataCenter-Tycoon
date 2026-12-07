/**
 * Modelos de clientes e contratos.
 * Os requisitos variam aleatoriamente em torno destes valores base (scale = faixa do sorteio;
 * o padrão é 0,75–1,35).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.clientTypes = {
  small_biz: {
    label: 'Pequena empresa', service: 'Hospedagem de site', difficulty: 'Baixa',
    vcpu: 1, ramGB: 2, storageGB: 20, mbps: 2, sla: 99.0, monthly: 350,
    months: [3, 12], minRep: 0, weight: 5,
  },
  ecommerce: {
    label: 'Loja virtual', service: 'Servidor e banco de dados', difficulty: 'Média',
    vcpu: 4, ramGB: 16, storageGB: 200, mbps: 10, sla: 99.5, monthly: 1800,
    months: [6, 12], minRep: 25, weight: 4,
  },
  startup: {
    label: 'Empresa de tecnologia', service: 'Infraestrutura escalável', difficulty: 'Média',
    vcpu: 8, ramGB: 32, storageGB: 500, mbps: 25, sla: 99.5, monthly: 3500,
    months: [6, 18], minRep: 35, weight: 3,
  },
  corporate: {
    label: 'Empresa corporativa', service: 'ERP dedicado', difficulty: 'Alta',
    vcpu: 12, ramGB: 48, storageGB: 1000, mbps: 15, sla: 99.5, monthly: 4800,
    months: [12, 24], minRep: 45, weight: 2,
  },
  hospital: {
    label: 'Hospital', service: 'Sistemas críticos e backup', difficulty: 'Alta',
    vcpu: 16, ramGB: 96, storageGB: 4000, mbps: 30, sla: 99.9, monthly: 9500,
    months: [12, 24], minRep: 55, weight: 1.5,
  },
  bank: {
    label: 'Banco', service: 'Alta disponibilidade', difficulty: 'Alta',
    vcpu: 32, ramGB: 192, storageGB: 2000, mbps: 60, sla: 99.95, monthly: 22000,
    months: [12, 36], minRep: 70, weight: 1,
  },
  government: {
    label: 'Governo', service: 'Segurança e redundância', difficulty: 'Muito alta',
    vcpu: 24, ramGB: 128, storageGB: 6000, mbps: 40, sla: 99.95, monthly: 16000,
    months: [24, 36], minRep: 75, weight: 0.8,
  },
  // Clientes de IA: pedem GPUs dedicadas (passthrough). gpuMemGB = memória mínima por GPU;
  // nvlink = precisa das 8 GPUs ligadas por NVLink/Infinity Fabric (placa HGX ou OAM).
  ai_vision: {
    label: 'Visão computacional', service: 'Análise de vídeo com GPU', difficulty: 'Média',
    vcpu: 8, ramGB: 64, storageGB: 4000, mbps: 120, gpus: 1, gpuMemGB: 24, sla: 99.5, monthly: 7000,
    months: [6, 18], minRep: 40, weight: 1.6,
  },
  ai_inference: {
    label: 'Startup de IA', service: 'Inferência de LLM', difficulty: 'Alta',
    vcpu: 16, ramGB: 128, storageGB: 2000, mbps: 80, gpus: 2, gpuMemGB: 48, sla: 99.9, monthly: 24000,
    months: [6, 18], minRep: 50, weight: 1.3,
  },
  ai_training: {
    label: 'Laboratório de IA', service: 'Treinamento de modelos (8 GPUs com NVLink)', difficulty: 'Muito alta',
    vcpu: 96, ramGB: 1024, storageGB: 12000, mbps: 200, gpus: 8, gpuMemGB: 80, nvlink: true, sla: 99.5, monthly: 180000, scale: [0.85, 1.05],
    months: [12, 24], minRep: 65, weight: 0.9,
  },
};

DCT.data.clientNames = {
  small_biz: ['Padaria Pão Quente', 'Ótica Visão Clara', 'Pet Shop Amigo Fiel', 'Escritório Contábil Lima', 'Oficina Torque', 'Floricultura Primavera', 'Estúdio Pilates Core', 'Clínica Sorriso'],
  ecommerce: ['ModaJá', 'CasaFácil Store', 'Mundo Geek', 'EletroPonto', 'Vinhos & Cia', 'Bike Express', 'Sabor Gourmet'],
  startup: ['Nuvem Labs', 'DataFlux', 'Kodex', 'Pixelaria', 'AgroSense', 'FinUp', 'MoveLog'],
  corporate: ['Grupo Atlântico', 'Metalúrgica Forte', 'Construtora Horizonte', 'Transportes Rota Sul', 'Indústria Alvorada'],
  hospital: ['Hospital São Lucas', 'Hospital Vida Plena', 'Rede Saúde Integral', 'Hospital Santa Clara'],
  bank: ['Banco Meridiano', 'Banco Cooperar', 'Banco Capital Sul', 'FinBank Digital'],
  ai_vision: ['Olho Vivo Analytics', 'VisãoAgro', 'SafeCam IA', 'Placa Certa', 'Varejo Insight'],
  ai_inference: ['Copaíba IA', 'Mandacaru AI', 'Quati Labs', 'Ipê Assist', 'Jabuti Chat', 'Fala Fácil IA'],
  ai_training: ['NeuroVale', 'Tupã Research', 'Instituto Cerrado de IA', 'Atlântica Models', 'Boitatá Labs'],
  government: ['Secretaria da Fazenda', 'Prefeitura Municipal', 'Tribunal Regional', 'Departamento de Trânsito'],
};
