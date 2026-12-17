/**
 * Operadoras de trânsito IP reais, por cidade. Números de AS reais; preço,
 * qualidade e SLA são aproximações para o jogo.
 *
 *  price   multiplicador do preço do plano
 *  q       qualidade da rede de 1 a 5 (frequência de rompimentos)
 *  mttr    multiplicador do tempo de reparo
 *  lat     ms a mais na latência (rota/backbone)
 *  sla     disponibilidade prometida em contrato (%)
 *  tier    'Tier 1' (não paga trânsito a ninguém), 'Nacional' ou 'Regional'
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.carriers = {
  list: {
    // ---------------- Brasil ----------------
    embratel: { name: 'Embratel', asn: 4230, tier: 'Nacional', color: '#d6262c', price: 1.12, q: 5, mttr: 0.8, lat: 0, sla: 99.9, domain: 'embratel.net.br', desc: 'Backbone da Claro: maior rede de fibra do país e presença em todo PTT. Cara, mas a mais estável.' },
    vivo: { name: 'Vivo Empresas', asn: 18881, tier: 'Nacional', color: '#7b2cbf', price: 1.0, q: 4, mttr: 0.9, lat: 1, sla: 99.7, domain: 'telesp.net.br', desc: 'Rede da Telefônica Brasil, forte em São Paulo e no Sul/Sudeste.' },
    tim: { name: 'TIM Empresas', asn: 26615, tier: 'Nacional', color: '#1e40af', price: 0.94, q: 4, mttr: 1.0, lat: 2, sla: 99.6, domain: 'timbrasil.net.br', desc: 'Backbone nacional com boa capilaridade; preço competitivo em links dedicados.' },
    vtal: { name: 'V.tal', asn: 7738, tier: 'Nacional', color: '#f59e0b', price: 0.88, q: 3, mttr: 1.2, lat: 2, sla: 99.5, domain: 'vtal.net.br', desc: 'A rede neutra que herdou a fibra da Oi: atacadista, barata e com cobertura enorme.' },
    algar: { name: 'Algar Telecom', asn: 16735, tier: 'Regional', color: '#16a34a', price: 0.9, q: 4, mttr: 0.9, lat: 2, sla: 99.7, domain: 'algartelecom.com.br', desc: 'Operadora de Uberlândia, forte no Triângulo Mineiro, interior paulista e Centro-Oeste.' },
    ligga: { name: 'Ligga Telecom', asn: 14868, tier: 'Regional', color: '#0ea5e9', price: 0.86, q: 4, mttr: 0.9, lat: 1, sla: 99.6, domain: 'ligga.net.br', desc: 'Ex-Copel Telecom: fibra em praticamente todo o Paraná e em Santa Catarina.' },
    brisanet: { name: 'Brisanet', asn: 28126, tier: 'Regional', color: '#e11d48', price: 0.76, q: 3, mttr: 1.3, lat: 3, sla: 99.4, domain: 'brisanet.net.br', desc: 'Gigante regional do Nordeste, com fibra própria pelo interior. Barata; a rota até o Sudeste é mais longa.' },
    // ---------------- Trânsito internacional ----------------
    lumen: { name: 'Lumen', asn: 3356, tier: 'Tier 1', color: '#0f766e', price: 1.05, q: 5, mttr: 0.8, lat: 0, sla: 99.99, domain: 'lumen.tech', desc: 'Ex-Level 3: o AS mais conectado da internet.' },
    cogent: { name: 'Cogent', asn: 174, tier: 'Tier 1', color: '#b91c1c', price: 0.62, q: 3, mttr: 1.1, lat: 2, sla: 99.9, domain: 'atlas.cogentco.com', desc: 'O trânsito mais barato do mercado. Famosa por brigas de peering que deixam rotas de fora.' },
    he: { name: 'Hurricane Electric', asn: 6939, tier: 'Tier 1', color: '#ea580c', price: 0.58, q: 3, mttr: 1.2, lat: 2, sla: 99.9, domain: 'core.he.net', desc: 'A maior rede IPv6 do mundo e presença em quase todo IX. Preço agressivo.' },
    arelion: { name: 'Arelion', asn: 1299, tier: 'Tier 1', color: '#6d28d9', price: 1.0, q: 5, mttr: 0.8, lat: 0, sla: 99.99, domain: 'arelion.net', desc: 'Ex-Telia Carrier: o backbone número 1 em rotas, com base na Suécia.' },
    zayo: { name: 'Zayo', asn: 6461, tier: 'Tier 1', color: '#2563eb', price: 0.95, q: 4, mttr: 0.9, lat: 1, sla: 99.95, domain: 'zayo.com', desc: 'Fibra própria nos EUA e na Europa; muito usada para ondas e dark fiber.' },
    ntt: { name: 'NTT', asn: 2914, tier: 'Tier 1', color: '#1d4ed8', price: 1.08, q: 5, mttr: 0.8, lat: 0, sla: 99.99, domain: 'gin.ntt.net', desc: 'Backbone global japonês, forte na Ásia e nos EUA.' },
    gtt: { name: 'GTT', asn: 3257, tier: 'Tier 1', color: '#0891b2', price: 0.82, q: 4, mttr: 1.0, lat: 1, sla: 99.9, domain: 'gtt.net', desc: 'Ex-Tinet: trânsito europeu com bom preço.' },
    telxius: { name: 'Telxius', asn: 12956, tier: 'Tier 1', color: '#0369a1', price: 0.98, q: 4, mttr: 1.0, lat: 1, sla: 99.95, domain: 'telxius.net', desc: 'Braço de cabos submarinos da Telefónica: Espanha, Portugal e América Latina.' },
    dt: { name: 'Deutsche Telekom', asn: 3320, tier: 'Tier 1', color: '#db2777', price: 1.15, q: 5, mttr: 0.7, lat: 0, sla: 99.99, domain: 'dtag.de', desc: 'A rede da Telekom, dona dos usuários alemães.' },
    orange: { name: 'Orange', asn: 5511, tier: 'Tier 1', color: '#f97316', price: 1.05, q: 5, mttr: 0.8, lat: 0, sla: 99.95, domain: 'opentransit.net', desc: 'Antiga France Télécom, forte na França e na África.' },
    tata: { name: 'Tata Communications', asn: 6453, tier: 'Tier 1', color: '#1e3a8a', price: 0.96, q: 4, mttr: 1.0, lat: 1, sla: 99.95, domain: 'as6453.net', desc: 'Backbone indiano com cabos dando a volta ao mundo.' },
    pccw: { name: 'PCCW Global', asn: 3491, tier: 'Tier 1', color: '#0e7490', price: 1.0, q: 4, mttr: 0.9, lat: 1, sla: 99.95, domain: 'pccwbtn.net', desc: 'A rede de Hong Kong para a Ásia e o Oriente Médio.' },
    singtel: { name: 'Singtel', asn: 7473, tier: 'Nacional', color: '#dc2626', price: 1.1, q: 5, mttr: 0.7, lat: 0, sla: 99.99, domain: 'singtel.net', desc: 'A operadora de Singapura, porta de entrada do Sudeste Asiático.' },
    kddi: { name: 'KDDI', asn: 2516, tier: 'Nacional', color: '#ea580c', price: 1.12, q: 5, mttr: 0.7, lat: 0, sla: 99.99, domain: 'kddi.ne.jp', desc: 'Uma das grandes do Japão, com cabos para os EUA e a Ásia.' },
    telstra: { name: 'Telstra', asn: 4637, tier: 'Nacional', color: '#2563eb', price: 1.15, q: 4, mttr: 0.9, lat: 0, sla: 99.95, domain: 'telstraglobal.net', desc: 'A maior operadora da Austrália.' },
    airtel: { name: 'Bharti Airtel', asn: 9498, tier: 'Nacional', color: '#e11d48', price: 0.8, q: 3, mttr: 1.2, lat: 2, sla: 99.7, domain: 'airtel.in', desc: 'A operadora com mais rotas dentro da Índia.' },
    liquid: { name: 'Liquid', asn: 30844, tier: 'Regional', color: '#7c3aed', price: 1.2, q: 3, mttr: 1.4, lat: 3, sla: 99.5, domain: 'liquidtelecom.net', desc: 'A maior rede de fibra da África, do Cabo ao Cairo.' },
    angola: { name: 'Angola Cables', asn: 37468, tier: 'Regional', color: '#ca8a04', price: 1.0, q: 3, mttr: 1.3, lat: 1, sla: 99.7, domain: 'angolacables.net', desc: 'Dona do SACS e do Monet: a ponte direta entre a África e o Brasil.' },
    etisalat: { name: 'e& (Etisalat)', asn: 8966, tier: 'Nacional', color: '#16a34a', price: 1.1, q: 4, mttr: 0.9, lat: 1, sla: 99.9, domain: 'emix.net.ae', desc: 'A operadora dos Emirados, hub entre Europa, Ásia e África.' },
  },
  /** Operadoras por região (e extras por estado/país). */
  br: ['embratel', 'vivo', 'tim', 'vtal'],
  brUf: { SP: ['algar'], MG: ['algar'], DF: ['algar'], PR: ['ligga'], SC: ['ligga'], CE: ['brisanet'], PE: ['brisanet'], BA: ['brisanet'] },
  country: {
    US: ['lumen', 'cogent', 'he', 'zayo', 'arelion', 'ntt'], CA: ['lumen', 'cogent', 'he', 'zayo'],
    AR: ['telxius', 'cogent', 'arelion'], CL: ['telxius', 'cogent', 'arelion'], CO: ['telxius', 'cogent', 'arelion'], MX: ['telxius', 'lumen', 'cogent'],
    PT: ['telxius', 'arelion', 'cogent', 'gtt'], ES: ['telxius', 'arelion', 'cogent', 'gtt'], FR: ['orange', 'arelion', 'cogent', 'he'], GB: ['arelion', 'gtt', 'cogent', 'he', 'zayo'],
    NL: ['arelion', 'gtt', 'cogent', 'he'], DE: ['dt', 'arelion', 'gtt', 'cogent', 'he'], IE: ['arelion', 'gtt', 'cogent'], SE: ['arelion', 'gtt', 'cogent'],
    IN: ['tata', 'airtel', 'ntt'], SG: ['singtel', 'ntt', 'pccw', 'tata'], HK: ['pccw', 'ntt', 'tata'], KR: ['ntt', 'pccw'], JP: ['kddi', 'ntt'], AU: ['telstra', 'ntt'],
    AO: ['angola', 'liquid'], ZA: ['liquid', 'tata', 'angola'], AE: ['etisalat', 'tata', 'pccw'],
  },
  /** Cobrança: banda fixa ou 95º percentil (commit + excedente). */
  billing: {
    flat: { label: 'Banda fixa', desc: 'Paga o plano inteiro, use ou não.' },
    burst: { label: '95º percentil', commit: 0.3, commitPrice: 0.42, overMult: 1.6, desc: 'Compromisso de 30% do plano a 42% do preço; o que passar do commit no p95 é cobrado por Mbps (60% mais caro).' },
  },
};

/** Cabos submarinos que chegam perto de cada cidade (nomes reais). */
DCT.data.cables = {
  fortaleza: ['EllaLink', 'Monet', 'SACS', 'SAIL', 'GlobeNet', 'Atlantis-2'],
  sao_paulo: ['Seabras-1', 'Monet', 'Firmina', 'Malbec', 'Tannat', 'SAm-1'],
  barueri: ['Seabras-1', 'Monet', 'Firmina'],
  rio: ['GlobeNet', 'SAm-1', 'Atlantis-2'],
  salvador: ['SAm-1'], recife: ['SAm-1', 'GlobeNet'],
  buenos_aires: ['Malbec', 'Tannat', 'SAm-1'], santiago: ['Curie', 'Mistral'],
  miami: ['Monet', 'AMX-1', 'ARCOS', 'GlobeNet', 'SAm-1'], ashburn: ['MAREA', 'Dunant'], nova_york: ['Seabras-1', 'Havfrue', 'TAT-14'],
  lisboa: ['EllaLink', '2Africa', 'Equiano'], marselha: ['2Africa', 'PEACE', 'SEA-ME-WE 5', 'AAE-1'], londres: ['Grace Hopper', 'Amitié'], dublin: ['AEConnect', 'Havfrue'],
  luanda: ['SACS', 'WACS', '2Africa'], joanesburgo: ['WACS', 'Equiano', '2Africa'], dubai: ['AAE-1', 'SEA-ME-WE 5', '2Africa'],
  mumbai: ['AAE-1', 'IMEWE', '2Africa Pearls'], singapura: ['SEA-ME-WE 5', 'APG', 'SJC'], hong_kong: ['APG', 'SJC', 'AAE-1'],
  toquio: ['JUPITER', 'FASTER', 'Unity'], sydney: ['Southern Cross', 'Hawaiki', 'Indigo'], seul: ['APG', 'NCP'],
};
/** Matriz elétrica por país: texto e fração renovável (aprox.). */
DCT.data.energyMix = {
  BR: ['Hidrelétrica 60% · eólica e solar 25%', 0.88], US: ['Gás 40% · nuclear 19% · renováveis 21%', 0.21], CA: ['Hidrelétrica 60% · nuclear 15%', 0.68],
  AR: ['Gás 55% · hidrelétrica 25%', 0.32], CL: ['Solar e eólica 35% · hidrelétrica 25%', 0.6], CO: ['Hidrelétrica 70%', 0.75], MX: ['Gás 60%', 0.24],
  PT: ['Renováveis 60%', 0.6], ES: ['Renováveis 50% · nuclear 20%', 0.5], FR: ['Nuclear 65% · renováveis 25%', 0.25], GB: ['Gás 35% · eólica 30%', 0.45],
  NL: ['Gás 40% · eólica 25%', 0.4], DE: ['Renováveis 50% · carvão 25%', 0.5], IE: ['Eólica 35% · gás 45%', 0.4], SE: ['Hidrelétrica 40% · nuclear 30%', 0.68],
  IN: ['Carvão 70%', 0.2], SG: ['Gás 95%', 0.03], HK: ['Carvão e gás', 0.02], KR: ['Carvão 35% · nuclear 30%', 0.09], JP: ['Gás 33% · carvão 30%', 0.22],
  AU: ['Carvão 50% · renováveis 35%', 0.35], AO: ['Hidrelétrica 70%', 0.7], ZA: ['Carvão 80%', 0.1], AE: ['Gás 80% · nuclear 15%', 0.05],
};
