/**
 * Eventos do mundo e campanhas de marketing.
 *
 * Evento: anunciado com antecedência (lead), dura um tempo (hours) e muda a
 * operação enquanto está ativo (effects, lidos via DCT.sim.mods). Pode ter
 * ações opcionais (actions) que o jogador decide antes ou durante.
 *  months   peso por mês (jan..dez) para eventos aleatórios
 *  perDay   chance diária base (multiplicada pelo peso do mês)
 *  effects  coolingCap, coolingPower (mult), extraCoolingKW, energyAdd (add),
 *           linkMbps (mult), noFreeCooling (flag), traffic { tipo: x }
 *
 * Campanha: o jogador lança, paga no início e o efeito dura alguns dias.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.events = {
  heatwave: {
    name: 'Onda de calor', color: '#f97316',
    lead: [36, 60], hours: [72, 120], perDay: 1 / 30,
    months: [1, 1, 0.8, 0.4, 0.1, 0, 0, 0.1, 0.4, 0.6, 0.7, 1],
    announce: 'INMET emite alerta de onda de calor: máximas acima de 38 °C nos próximos dias.',
    desc: 'Com o ar externo muito quente, os condensadores a ar perdem rendimento e o compressor trabalha mais. O free cooling não funciona enquanto durar a onda.',
    effects: { coolingCap: 0.85, coolingPower: 1.2, noFreeCooling: true },
    summary: ['−15% de capacidade dos aparelhos de ar', '+20% no consumo da refrigeração', 'free cooling desligado'],
    actions: [
      { id: 'chiller', label: 'Alugar chiller portátil', cost: 18000, desc: '+30 kW de refrigeração na sala até o fim da onda', effects: { extraCoolingKW: 30 } },
    ],
  },
  red_flag: {
    name: 'Bandeira tarifária vermelha', color: '#ef4444',
    lead: [96, 120], hours: [720, 720], perDay: 1 / 20,
    months: [0, 0, 0, 0, 0.2, 0.4, 0.7, 1, 1, 1, 0.6, 0.2],
    announce: 'ANEEL aciona a bandeira vermelha: reservatórios baixos e térmicas ligadas encarecem a energia.',
    desc: 'Na bandeira vermelha a distribuidora cobra um adicional por kWh (patamar 1: R$ 0,045; patamar 2: R$ 0,079). Quem compra energia no mercado livre não paga bandeira.',
    effects: {}, // energyAdd vem do patamar sorteado (ev.data.add)
    summary: ['adicional no preço do kWh da distribuidora', 'não vale para o mercado livre'],
    actions: [],
  },
  grid_alert: {
    name: 'Risco de corte de carga (ONS)', color: '#eab308',
    lead: [20, 36], hours: [2, 6], perDay: 1 / 150,
    months: [1.5, 1.5, 1.2, 1, 0.8, 0.8, 0.8, 1, 1, 1.2, 1.3, 1.5],
    announce: 'ONS alerta para risco de corte de carga na região: a distribuidora pode desligar alimentadores por algumas horas.',
    desc: 'A energia da concessionária vai cair no horário previsto. A sala depende da UPS e do gerador. Gerador parado há meses pode falhar na partida.',
    effects: {},
    summary: ['queda de energia da concessionária por algumas horas'],
    actions: [
      { id: 'prep', label: 'Testar o gerador e completar o diesel', cost: 3500, desc: 'o gerador não falha na partida nesta queda', needs: 'generator' },
    ],
  },
  black_friday: {
    name: 'Black Friday', color: '#a855f7',
    calendar: { month: 11, day: 26, announceDay: 1 }, hours: [96, 96],
    announce: 'Black Friday chegando: as lojas virtuais esperam o maior pico de acessos do ano.',
    desc: 'Durante a Black Friday o tráfego das lojas virtuais triplica, e o de pequenas empresas e startups também sobe. Link congestionado derruba a disponibilidade bem no dia que mais importa para elas.',
    effects: { traffic: { ecommerce: 3, small_biz: 1.5, startup: 1.3 } },
    summary: ['tráfego das lojas virtuais 3×', 'pequenas empresas 1,5× e startups 1,3×'],
    actions: [
      { id: 'burst', label: 'Contratar banda de pico com a operadora', costFn: 'burst', desc: 'o link dobra durante a Black Friday (limitado pela porta do roteador)', effects: { linkMbps: 2 } },
      { id: 'pack', label: 'Vender o "pacote Black Friday" às lojas virtuais', cost: 0, desc: 'cada loja paga +40% da mensalidade se ficar ≥ 99,9% no ar durante o pico; abaixo disso, ela reclama (−1 de reputação)', needs: 'ecommerce' },
    ],
  },
  audit: {
    name: 'Auditoria de cliente', color: '#38bdf8',
    lead: [60, 84], hours: [8, 8], perDay: 1 / 40,
    months: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    segments: ['corporate', 'hospital', 'bank', 'government', 'ai_training'],
    announce: 'Um cliente agendou auditoria no data center.',
    desc: 'O auditor confere a infraestrutura que atende o cliente: redundância de energia, gerência fora de banda, temperatura, UPS e gerador, incidentes pendentes e o SLA. Aprovado, o cliente confia mais (renova mais); reprovado, perde-se reputação.',
    effects: {},
    summary: ['resultado no dia: aprovado, com ressalvas ou reprovado'],
    actions: [],
  },
  urgent: {
    name: 'Pedido urgente', color: '#22c55e',
    lead: [0, 0], hours: [48, 48], perDay: 1 / 14,
    months: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    announce: 'Um cliente precisa de capacidade no ar em 48 horas.',
    desc: 'Lançamento, campanha ou auditoria do lado do cliente: ele paga mais e uma taxa de implantação expressa, mas só se você entregar dentro do prazo. Não há concorrência: ele ligou direto para você.',
    effects: {},
    summary: ['mensalidade 30% acima e taxa de implantação expressa', 'sem disputa com concorrentes'],
    actions: [],
  },
};

DCT.data.campaigns = {
  ads: {
    name: 'Anúncios segmentados', color: '#60a5fa', cost: 6000, days: 15,
    desc: 'Anúncios em buscadores e no LinkedIn para um segmento escolhido: mais pedidos de proposta, a maioria desse segmento.',
    effects: { offerRate: 1.4 }, bias: 0.6, pickSegment: true,
    summary: ['+40% de ofertas novas', '60% das ofertas do segmento escolhido'],
  },
  sponsor: {
    name: 'Patrocínio de evento do setor', color: '#f472b6', cost: 40000, days: 30,
    desc: 'Estande e palestra num congresso de infraestrutura: a marca aparece para diretores de TI de empresas grandes.',
    effects: { offerRate: 1.2 }, bias: 0.4, segments: ['corporate', 'hospital', 'bank', 'government'], rep: 3,
    summary: ['+3 de reputação', '+20% de ofertas', 'mais ofertas de empresas, hospitais, bancos e governo'],
  },
  referral: {
    name: 'Programa de indicação', color: '#34d399', cost: 12000, days: 60,
    desc: 'Desconto para o cliente que indicar outro: quem participa renova mais, e as indicações viram pedidos de proposta.',
    effects: { offerRate: 1.15, renew: 0.06 },
    summary: ['+6% de renovação', '+15% de ofertas'],
  },
};
