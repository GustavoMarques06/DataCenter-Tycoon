/**
 * Concorrentes (empresas reais; números do jogo, não dados reais) que disputam os mesmos clientes da região.
 *
 *  price    preço relativo ao valor de referência do cliente (0,84 = 16% mais barato)
 *  rep      reputação inicial (0–100); o valor oscila e volta a ela aos poucos
 *  quality  peso do histórico de SLA na decisão do cliente
 *  segments tipos de cliente em que a empresa entra na concorrência
 *  bid      chance de participar de cada concorrência do segmento
 *  mrr      receita mensal recorrente estimada no início do jogo
 *  growth   crescimento orgânico ao mês
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.rivals = {
  nimbo: {
    name: 'Locaweb', letter: 'L', color: '#e76624',
    tagline: 'Hospedagem barata para pequenas empresas',
    style: 'Preço baixo, suporte por e-mail e um único link de internet.',
    price: 0.84, rep: 48, quality: 0.85, bid: 0.6, mrr: 70000, clients: 140, growth: 0.02, minLevel: 1,
    segments: ['small_biz', 'ecommerce', 'startup'],
  },
  vertice: {
    name: 'Magalu Cloud', letter: 'M', color: '#00a888',
    tagline: 'Nuvem privada para empresas em crescimento',
    style: 'Preço de mercado, boa reputação e equipe 24×7.',
    price: 0.97, rep: 62, quality: 1, bid: 0.5, mrr: 180000, clients: 85, growth: 0.015, minLevel: 1,
    segments: ['ecommerce', 'startup', 'corporate', 'hospital', 'ai_vision'],
  },
  atalaia: {
    name: 'Ascenty', letter: 'A', color: '#d28e05',
    tagline: 'Colocation Tier III para bancos e governo',
    style: 'Caro, certificado e muito confiável.',
    price: 1.18, rep: 78, quality: 1.12, bid: 0.65, mrr: 420000, clients: 40, growth: 0.01, minLevel: 1,
    segments: ['corporate', 'hospital', 'bank', 'government'],
  },
  orbita: {
    name: 'CoreWeave', letter: 'C', color: '#e24d8b',
    tagline: 'GPUs sob demanda para IA',
    style: 'Especialista em IA: H100 e H200 em refrigeração líquida.',
    price: 1.06, rep: 66, quality: 1, bid: 0.7, mrr: 260000, clients: 22, growth: 0.04, minLevel: 1,
    segments: ['ai_vision', 'ai_inference', 'ai_training'],
  },
};

/** Cor da sua empresa nos gráficos do mercado (slot 1 da paleta categórica). */
DCT.data.playerColor = '#338ced';
