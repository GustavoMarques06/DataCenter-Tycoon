/**
 * Identidade da empresa do jogador: símbolos e cores da logo, sugestões de
 * nome e as cidades possíveis para a sede (as brasileiras de data/cities.js).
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

  /** Cidades possíveis para a sede: as brasileiras de DCT.data.cities. */
  cities: Object.fromEntries(Object.entries(DCT.data.cities).filter(([, c]) => c.country === 'BR')),
};
