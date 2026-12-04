/**
 * Constantes globais de balanceamento e simulação.
 * Todos os valores são fictícios e servem como ponto de partida.
 */
globalThis.DCT = globalThis.DCT || {};

DCT.config = {
  SAVE_VERSION: 3,
  SAVE_KEY: 'dct.save',
  LEGACY_SAVE_KEYS: ['dct.save.v2'], // saves v2 são convertidos ao carregar

  // Estado inicial
  START_MONEY: 100000,
  START_REPUTATION: 50,

  // Sala (planta baixa em tiles)
  ROOM_W: 18,
  ROOM_H: 11,
  BASE_SUPPLY_KW: 25, // capacidade elétrica de entrada da sala

  // Calendário: 1 tick = 1 hora de jogo; meses de 30 dias
  HOURS_PER_DAY: 24,
  DAYS_PER_MONTH: 30,
  START_YEAR: 2027,

  // Economia
  ENERGY_PRICE_KWH: 0.85,   // R$/kWh
  RENT_MONTHLY: 3000,       // aluguel da sala
  MAINTENANCE_RATE: 0.01,   // % do valor do equipamento instalado, por mês
  SELL_RATE: 0.5,           // revenda de equipamento do estoque
  CANCEL_PENALTY_MONTHS: 1,  // multa por cancelar contrato (em mensalidades)
  REDUNDANT_LINK_RATE: 0.6,  // link redundante custa 60% do plano principal
  INSOLVENCY_DAYS: 30,      // dias seguidos com saldo negativo até a falência

  // Térmica (°C)
  SETPOINT_C: 18,
  AMBIENT_C: 24,
  THROTTLE_C: 35,  // acima disso, servidores reduzem desempenho
  SHUTDOWN_C: 45,  // desligamento térmico
  RECOVER_C: 38,   // religam abaixo disso
  THROTTLE_UPTIME: 0.97, // fração de "disponibilidade útil" com throttling

  // Tempo
  SPEEDS: [1, 4, 16],          // horas de jogo por segundo real
  INCIDENT_GRACE_HOURS: 24 * 7, // sem incidentes aleatórios na primeira semana
  FAILURE_ACCEL: 6,              // acelera as taxas reais de falha (AFR) para ritmo de jogo

  // Contratos
  MAX_OFFERS: 4,

  // Sistema
  AUTOSAVE_EVERY_HOURS: 24,
  LOG_MAX: 200,
  SAMPLE_MAX_HOURS: 168,
  SAMPLE_MAX_DAYS: 90,
};
