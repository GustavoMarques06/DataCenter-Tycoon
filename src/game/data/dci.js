/**
 * Interligação entre data centers (DCI): ondas DWDM alugadas entre a sede e
 * cada filial. Rotas de fibra reais: terrestres no continente e cabos
 * submarinos entre continentes (EllaLink, Seabras-1, Monet, SACS, SAIL...).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.dci = {
  kinds: {
    wave10: { label: 'Onda 10G', mbps: 10000, setup: 18000, monthlyBase: 1500, perKm: 1.6, desc: 'Um comprimento de onda de 10 Gbps num sistema DWDM da operadora. É a interligação mais comum entre dois data centers.' },
    wave100: { label: 'Onda 100G', mbps: 100000, setup: 52000, monthlyBase: 4200, perKm: 4.2, minLevel: 3, desc: 'Onda coerente de 100 Gbps: replicação de storage e backhaul de grandes clientes.' },
  },
  /** A rota alternativa é fisicamente diferente (outra estrada ou outro cabo): mais longa e um pouco mais cara. */
  secondPath: { km: 1.3, price: 0.9 },
  /** Fator entre a linha reta e o traçado real da fibra. */
  routeFactor: 1.5,
  /** Cortes de fibra: ~1 por mês a cada N km de rota; submarino corta bem menos, mas demora a consertar. */
  cutKm: { land: 3500, sea: 40000 },
  repairH: { land: [6, 30], sea: [5 * 24, 20 * 24] },
  /** Nomes das rotas (terrestre) e dos cabos submarinos por região de destino a partir do Brasil. */
  routes: {
    land: ['Rota A (rodovia)', 'Rota B (linha de transmissão, OPGW)'],
    eu: ['EllaLink (Fortaleza–Sines)', 'Via EUA (Seabras-1 + transatlântico)'],
    am: ['Seabras-1 (Praia Grande–Nova York)', 'Monet (Praia Grande–Boca Raton)'],
    af: ['SACS (Fortaleza–Luanda)', 'SAIL (Fortaleza–Kribi)'],
    as: ['Via EUA + Pacífico', 'Via Europa + 2Africa'],
  },
  causes: {
    land: ['retroescavadeira numa obra', 'queimada na beira da estrada', 'roubo de cabo', 'poste derrubado por caminhão', 'escavação de saneamento'],
    sea: ['âncora de navio', 'rede de pesca de arrasto', 'deslizamento submarino'],
  },
};
