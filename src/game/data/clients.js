/**
 * Modelos de clientes e contratos.
 * Os requisitos variam aleatoriamente em torno destes valores base.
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
};

DCT.data.clientNames = {
  small_biz: ['Padaria Pão Quente', 'Ótica Visão Clara', 'Pet Shop Amigo Fiel', 'Escritório Contábil Lima', 'Oficina Torque', 'Floricultura Primavera', 'Estúdio Pilates Core', 'Clínica Sorriso'],
  ecommerce: ['ModaJá', 'CasaFácil Store', 'Mundo Geek', 'EletroPonto', 'Vinhos & Cia', 'Bike Express', 'Sabor Gourmet'],
  startup: ['Nuvem Labs', 'DataFlux', 'Kodex', 'Pixelaria', 'AgroSense', 'FinUp', 'MoveLog'],
  corporate: ['Grupo Atlântico', 'Metalúrgica Forte', 'Construtora Horizonte', 'Transportes Rota Sul', 'Indústria Alvorada'],
  hospital: ['Hospital São Lucas', 'Hospital Vida Plena', 'Rede Saúde Integral', 'Hospital Santa Clara'],
  bank: ['Banco Meridiano', 'Banco Cooperar', 'Banco Capital Sul', 'FinBank Digital'],
  government: ['Secretaria da Fazenda', 'Prefeitura Municipal', 'Tribunal Regional', 'Departamento de Trânsito'],
};
