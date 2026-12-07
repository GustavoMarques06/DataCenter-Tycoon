/**
 * Identidade da empresa do jogador: símbolos e cores da logo, sugestões de
 * nome e as cidades brasileiras que já concentram data centers (sede e,
 * depois, novos sites). Coordenadas reais (graus decimais).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.company = {
  /** Símbolos da logo (ícones da interface). */
  logos: ['server', 'cloud', 'database', 'cpu', 'network', 'zap', 'globe', 'shield', 'rocket', 'layers', 'hexagon', 'orbit', 'mountain', 'leaf', 'sun', 'waves'],
  /** Cores da logo: nenhuma se confunde com as dos concorrentes nos gráficos. */
  colors: ['#338ced', '#8b5cf6', '#65a30d', '#dc2626', '#0891b2', '#94a3b8'],
  /** Partes para sugerir nomes (prefixo + sufixo). */
  namePrefix: ['Nuvem', 'Rack', 'Byte', 'Ponte', 'Atlas', 'Farol', 'Polo', 'Cume', 'Ipê', 'Jacarandá', 'Aurora', 'Âncora', 'Vetor', 'Prisma', 'Tupã', 'Serra'],
  nameSuffix: ['Data Center', 'Datacenter', 'Cloud', 'Hosting', 'Infra', 'Digital', 'Colocation', 'Data'],
  founders: ['Ana Ribeiro', 'Bruno Carvalho', 'Camila Duarte', 'Diego Nogueira', 'Fernanda Lopes', 'Gabriel Moura', 'Helena Castro', 'Igor Fontes', 'Júlia Prado', 'Lucas Teixeira', 'Marina Assis', 'Rafael Brandão'],
  slogans: ['Seu servidor, sempre no ar.', 'Infraestrutura que não dorme.', 'Do rack à nuvem, sem parar.', 'Disponibilidade é a nossa natureza.', 'Energia limpa, dados seguros.'],
  NAME_MIN: 2,
  NAME_MAX: 32,
  FOUNDER_MAX: 40,
  SLOGAN_MAX: 70,

  /** Cidades (sede e futuros sites). */
  cities: {
    sao_paulo: { name: 'São Paulo', uf: 'SP', lat: -23.55, lon: -46.63, note: 'Maior mercado de data centers da América Latina; muitos pontos de troca de tráfego.' },
    barueri: { name: 'Barueri', uf: 'SP', lat: -23.51, lon: -46.88, note: 'Polo de data centers em Alphaville, perto da capital paulista.' },
    campinas: { name: 'Campinas', uf: 'SP', lat: -22.91, lon: -47.06, note: 'Corredor de fibra entre São Paulo e o interior, com energia de alta tensão disponível.' },
    rio: { name: 'Rio de Janeiro', uf: 'RJ', lat: -22.91, lon: -43.17, note: 'Chegada de cabos submarinos e segundo maior mercado do país.' },
    fortaleza: { name: 'Fortaleza', uf: 'CE', lat: -3.73, lon: -38.53, note: 'Principal ponto de chegada de cabos submarinos do Brasil, com ligação a América do Norte, Europa e África.' },
    porto_alegre: { name: 'Porto Alegre', uf: 'RS', lat: -30.03, lon: -51.23, note: 'Clima mais frio no inverno e proximidade com Argentina e Uruguai.' },
    curitiba: { name: 'Curitiba', uf: 'PR', lat: -25.43, lon: -49.27, note: 'Clima ameno, que favorece o resfriamento com ar externo.' },
    belo_horizonte: { name: 'Belo Horizonte', uf: 'MG', lat: -19.92, lon: -43.94, note: 'Centro de Minas Gerais, a meio caminho entre o Sudeste e o Nordeste.' },
    brasilia: { name: 'Brasília', uf: 'DF', lat: -15.79, lon: -47.88, note: 'Sede do governo federal: perto dos clientes públicos.' },
    recife: { name: 'Recife', uf: 'PE', lat: -8.05, lon: -34.88, note: 'Polo de tecnologia do Porto Digital, no Nordeste.' },
    salvador: { name: 'Salvador', uf: 'BA', lat: -12.97, lon: -38.5, note: 'Maior cidade do Nordeste, com chegada de cabo submarino.' },
    florianopolis: { name: 'Florianópolis', uf: 'SC', lat: -27.6, lon: -48.55, note: 'Polo de startups de software no Sul.' },
  },
};
