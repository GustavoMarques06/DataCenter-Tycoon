/**
 * Pesquisa e tecnologia: projetos de engenharia e de negócio que a empresa
 * implanta (uma por vez). Cada um custa dinheiro e dias de implantação.
 *
 *  branch   ramo da árvore (coluna de cor na tela)
 *  tier     coluna na árvore (0 = base)
 *  row      linha dentro do ramo (padrão 0)
 *  needs    tecnologias exigidas antes
 *  level    nível mínimo da instalação
 *  effects  multiplicadores (mult), somas (add), flags e liberações:
 *    coolingCap     capacidade dos aparelhos de ar          (mult)
 *    coolingPower   consumo elétrico da refrigeração        (mult)
 *    tempOffset     °C somados à temperatura de equilíbrio  (add)
 *    loss           perdas de UPS e distribuição            (mult)
 *    energyPrice    preço do kWh                            (mult)
 *    repairHw       duração dos reparos de hardware         (mult)
 *    hwFailure      taxa de falha de componentes            (mult)
 *    autoSoftware   VM travada e disco cheio resolvidos sozinhos (flag)
 *    offerRate      chance de chegar oferta nova            (mult)
 *    offerDays      dias a mais até a oferta expirar        (add)
 *    bid            peso da sua proposta nos segmentos      ({ segs, x })
 *    renew          chance de renovação                     (add)
 *    rep            reputação ganha ao concluir             (uma vez)
 *    unlock         equipamentos que passam a ser vendidos
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.researchBranches = {
  cooling: { name: 'Refrigeração', color: '#38bdf8' },
  power: { name: 'Energia', color: '#facc15' },
  ops: { name: 'Operação', color: '#4ade80' },
  sales: { name: 'Comercial', color: '#c084fc' },
};

DCT.data.research = {
  // ---------------- Refrigeração ----------------
  containment: {
    name: 'Contenção de corredor frio', branch: 'cooling', tier: 0, needs: [], level: 1, cost: 35000, days: 7,
    desc: 'Portas nas pontas e teto sobre o corredor frio: o ar gelado vai direto para a frente dos racks, sem se misturar com o ar quente da exaustão.',
    effects: { coolingCap: 1.15 },
    summary: ['+15% de capacidade dos aparelhos de ar', 'menos pontos quentes'],
  },
  setpoint: {
    name: 'Setpoint de 27 °C (ASHRAE A1)', branch: 'cooling', tier: 1, needs: ['containment'], level: 1, cost: 15000, days: 5,
    desc: 'Com o corredor contido, dá para insuflar ar mais quente, dentro da faixa recomendada pela ASHRAE para servidores (18–27 °C). O compressor trabalha menos.',
    effects: { coolingPower: 0.88, tempOffset: 1.5 },
    summary: ['−12% no consumo da refrigeração', 'sala 1,5 °C mais quente'],
  },
  freecooling: {
    name: 'Free cooling (economizador)', branch: 'cooling', tier: 2, needs: ['setpoint'], level: 2, cost: 180000, days: 20,
    desc: 'Trocador de calor com o ar externo: nas horas frias o compressor desliga e os ventiladores fazem o trabalho sozinhos.',
    effects: { coolingPower: 0.7 },
    summary: ['−30% no consumo da refrigeração'],
  },
  liquid: {
    name: 'Refrigeração líquida', branch: 'cooling', tier: 1, row: 1, needs: ['containment'], level: 3, cost: 250000, days: 25,
    desc: 'Projeto hidráulico da sala: tubulação de água gelada, CDUs e manifolds nos racks. Necessário para racks com porta traseira refrigerada e servidores direct-to-chip.',
    effects: { unlock: ['rack_liq48', 'cdu_100', 'cdu_600', 'dell_xe9680l'] },
    summary: ['libera o rack com porta traseira refrigerada, as CDUs e o XE9680L'],
  },

  // ---------------- Energia ----------------
  eco_ups: {
    name: 'UPS em modo ECO', branch: 'power', tier: 0, needs: [], level: 1, cost: 20000, days: 5,
    desc: 'Com a rede estável, a UPS deixa a carga passar pelo bypass e só entra a inversora quando a energia cai. A eficiência sobe de ~94% para ~98%.',
    effects: { loss: 0.6 },
    summary: ['−40% nas perdas de UPS e distribuição'],
  },
  free_market: {
    name: 'Mercado livre de energia', branch: 'power', tier: 1, needs: ['eco_ups'], level: 2, cost: 60000, days: 15,
    desc: 'Migração para o Ambiente de Contratação Livre (ACL): a energia é comprada direto de um gerador ou comercializadora, em contrato de longo prazo.',
    effects: { energyPrice: 0.82 },
    summary: ['−18% no preço do kWh'],
  },
  solar: {
    name: 'Usina solar (autoprodução)', branch: 'power', tier: 2, needs: ['free_market'], level: 3, cost: 900000, days: 40,
    desc: 'Usina fotovoltaica remota em regime de autoprodução: parte da energia passa a sair da sua própria geração.',
    effects: { energyPrice: 0.85, rep: 4 },
    summary: ['−15% no preço do kWh', '+4 de reputação'],
  },

  // ---------------- Operação ----------------
  spares: {
    name: 'Estoque de peças sobressalentes', branch: 'ops', tier: 0, needs: [], level: 1, cost: 25000, days: 4,
    desc: 'Discos, fontes, DIMMs e ventoinhas de reserva no próprio data center: a troca não espera entrega do fornecedor.',
    effects: { repairHw: 0.6 },
    summary: ['reparos de hardware 40% mais rápidos'],
  },
  monitoring: {
    name: 'Monitoramento preditivo', branch: 'ops', tier: 1, needs: ['spares'], level: 1, cost: 40000, days: 8,
    desc: 'Prometheus coletando SMART dos discos, sensores do BMC via IPMI e erros ECC: peças com sinais de desgaste são trocadas antes de falhar.',
    effects: { hwFailure: 0.8 },
    summary: ['−20% de falhas de hardware'],
  },
  automation: {
    name: 'Automação (Ansible + runbooks)', branch: 'ops', tier: 0, row: 1, needs: [], level: 1, cost: 50000, days: 10,
    desc: 'Playbooks que reagem aos alertas: limpam o journal quando o disco enche e reiniciam VMs travadas, sem esperar alguém abrir o terminal. Também aplicam as atualizações de segurança em todos os hosts.',
    effects: { autoSoftware: true },
    summary: ['VM travada e disco cheio se resolvem sozinhos em até 1 h', 'Boletins de segurança aplicados de graça (Segurança)'],
  },

  // ---------------- Comercial ----------------
  crm: {
    name: 'Equipe comercial e CRM', branch: 'sales', tier: 0, needs: [], level: 1, cost: 30000, days: 7,
    desc: 'Pré-vendas, funil no CRM e presença em eventos do setor: mais empresas pedem proposta, e com mais prazo para responder.',
    effects: { offerRate: 1.3, offerDays: 2 },
    summary: ['+30% de ofertas novas', '+2 dias para responder'],
  },
  iso27001: {
    name: 'Certificação ISO 27001', branch: 'sales', tier: 1, needs: ['crm'], level: 2, cost: 120000, days: 30,
    desc: 'Sistema de gestão de segurança da informação auditado: requisito em muitas concorrências de empresas grandes e hospitais.',
    effects: { bid: { segs: ['corporate', 'hospital', 'bank', 'government'], x: 1.25 }, rep: 5 },
    summary: ['+25% de peso nas disputas por empresas, hospitais, bancos e governo', '+5 de reputação'],
  },
  tier3: {
    name: 'Certificação Uptime Tier III', branch: 'sales', tier: 2, needs: ['iso27001'], level: 3, cost: 400000, days: 45,
    desc: 'Certificação do Uptime Institute: infraestrutura concorrentemente mantível, auditada no projeto e na instalação construída.',
    effects: { bid: { segs: ['corporate', 'hospital', 'bank', 'government', 'ai_training'], x: 1.3 }, renew: 0.08, rep: 8 },
    summary: ['+30% de peso nas disputas premium', '+8% de renovação', '+8 de reputação'],
  },
};
