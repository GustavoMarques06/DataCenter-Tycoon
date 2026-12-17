/**
 * Borda da internet: ASN, BGP, pontos de troca de tráfego (IX/PTT) e latência.
 *
 * Valores de referência (aproximados, para jogo):
 *  - ASN e blocos próprios no Brasil vêm do NIC.br (registro + anuidade).
 *  - IX.br é o projeto de PTTs do NIC.br; a participação não tem mensalidade de porta,
 *    o custo real é o transporte (fibra/cross-connect) até o PIX mais próximo.
 *  - Fora do Brasil, os grandes IXs cobram a porta por mês (DE-CIX, AMS-IX, LINX...).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.peering = {
  /** Redes de destino para o mapa de rotas e o traceroute (ASNs reais). ix: está no PTT. */
  dests: [
    { id: 'google', name: 'Google', asn: 15169, ip: '142.250.79.14', host: 'www.google.com', ix: true },
    { id: 'meta', name: 'Meta', asn: 32934, ip: '157.240.12.35', host: 'www.facebook.com', ix: true },
    { id: 'netflix', name: 'Netflix', asn: 2906, ip: '54.94.140.11', host: 'www.netflix.com', ix: true },
    { id: 'cloudflare', name: 'Cloudflare', asn: 13335, ip: '1.1.1.1', host: 'one.one.one.one', ix: true },
    { id: 'aws', name: 'Amazon AWS', asn: 16509, ip: '52.67.0.10', host: 'sa-east-1.amazonaws.com', ix: true },
    { id: 'microsoft', name: 'Microsoft', asn: 8075, ip: '20.201.28.151', host: 'www.microsoft.com', ix: true },
    { id: 'claro', name: 'Usuários Claro', asn: 28573, ip: '177.32.0.1', host: 'virtua.com.br', ix: true, eyeball: true },
    { id: 'vivo', name: 'Usuários Vivo', asn: 26599, ip: '177.79.0.1', host: 'vivo.com.br', ix: false, eyeball: true },
  ],
  /** Pequenas redes que às vezes anunciam o prefixo alheio (vazamento ou sequestro). */
  hijackers: [61440, 263052, 52863, 270718, 264409, 37963, 9009, 45899],
  asn: { setup: 4200, monthly: 260, first: 263100 }, // ASN de 32 bits da faixa brasileira (262144+)
  /** Porta no IX: transporte até o PIX (Brasil) ou porta do IX (exterior), por mês. */
  ports: {
    1000: { label: '1 Gbps', setup: 6000, monthly: 1600 },
    10000: { label: '10 Gbps', setup: 14000, monthly: 5200 },
    100000: { label: '100 Gbps', setup: 48000, monthly: 21000, minLevel: 4 },
  },
  /** IX que atende cada cidade (cidade → nome e quantos participantes, que pesa na fatia de tráfego). */
  ix: {
    sao_paulo: { name: 'IX.br São Paulo', members: 2400 },
    barueri: { name: 'IX.br São Paulo', members: 2400 },
    campinas: { name: 'IX.br Campinas', members: 160 },
    rio: { name: 'IX.br Rio de Janeiro', members: 450 },
    fortaleza: { name: 'IX.br Fortaleza', members: 380 },
    porto_alegre: { name: 'IX.br Porto Alegre', members: 300 },
    curitiba: { name: 'IX.br Curitiba', members: 260 },
    belo_horizonte: { name: 'IX.br Belo Horizonte', members: 220 },
    brasilia: { name: 'IX.br Brasília', members: 170 },
    recife: { name: 'IX.br Recife', members: 200 },
    salvador: { name: 'IX.br Salvador', members: 190 },
    florianopolis: { name: 'IX.br Florianópolis', members: 150 },
    buenos_aires: { name: 'CABASE Buenos Aires', members: 200 },
    santiago: { name: 'PIT Chile', members: 120 },
    bogota: { name: 'NAP Colombia', members: 90 },
    queretaro: { name: 'IXP México', members: 60 },
    miami: { name: 'Equinix Miami', members: 280 },
    ashburn: { name: 'Equinix Ashburn', members: 450 },
    nova_york: { name: 'NYIIX', members: 300 },
    chicago: { name: 'Equinix Chicago', members: 250 },
    dallas: { name: 'DE-CIX Dallas', members: 200 },
    santa_clara: { name: 'SFMIX / Equinix SV', members: 300 },
    toronto: { name: 'TorIX', members: 250 },
    lisboa: { name: 'GigaPIX Lisboa', members: 90 },
    madri: { name: 'ESpanix / DE-CIX Madrid', members: 250 },
    marselha: { name: 'France-IX Marseille', members: 150 },
    paris: { name: 'France-IX Paris', members: 400 },
    londres: { name: 'LINX London', members: 950 },
    amsterda: { name: 'AMS-IX', members: 880 },
    frankfurt: { name: 'DE-CIX Frankfurt', members: 1100 },
    dublin: { name: 'INEX Dublin', members: 120 },
    estocolmo: { name: 'Netnod Stockholm', members: 150 },
    mumbai: { name: 'DE-CIX Mumbai', members: 500 },
    singapura: { name: 'SGIX / Equinix SG', members: 500 },
    hong_kong: { name: 'HKIX', members: 330 },
    seul: { name: 'KINX', members: 80 },
    toquio: { name: 'JPIX / JPNAP Tokyo', members: 300 },
    sydney: { name: 'IX Australia Sydney', members: 250 },
    luanda: { name: 'ANG-IXP', members: 30 },
    joanesburgo: { name: 'NAPAfrica Johannesburg', members: 550 },
  },
  /**
   * Quanto do tráfego de cada tipo de cliente consegue sair pelo IX (vai para provedores de acesso,
   * CDNs e nuvens presentes no PTT). Sites e lojas falam com o usuário final; IA e ERP, menos.
   */
  share: {
    small_biz: 0.55, ecommerce: 0.6, startup: 0.5, corporate: 0.35, hospital: 0.3, bank: 0.3, government: 0.25,
    ai_vision: 0.3, ai_inference: 0.45, ai_training: 0.15,
  },
  /** Clientes que escolhem o data center também pela latência. */
  latencySensitive: ['ecommerce', 'startup', 'bank', 'ai_inference'],
  /** Tempo de convergência quando o link principal cai. */
  failover: { static: 'até 5 min (rota estática + detecção da operadora)', bgp: '~30 a 90 s (BGP com BFD: < 1 s)' },
};
