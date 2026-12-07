/**
 * Objetivos de campanha. Guiam o início do jogo e dão bônus ao serem cumpridos.
 * Cada verificação lê apenas o estado real da simulação.
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.objectives = (function () {
  const infra = () => DCT.sim.infra;

  const evDone = (s, kind, extra) => !!s.events && s.events.list.some((e) => e.kind === kind && e.outcome && e.outcome.level === 'good' && (!extra || extra(e)));
  const LIST = [
    { id: 'rack', text: 'Posicione o primeiro rack na planta', reward: 1000, check: (s) => infra().racks(s).length > 0 },
    { id: 'network', text: 'Instale um roteador e um switch em um rack', reward: 2000, check: (s) => infra().devicesOf(s, 'router').length > 0 && infra().devicesOf(s, 'switch').length > 0 },
    { id: 'isp', text: 'Contrate um link de internet (Loja › Serviços)', reward: 1000, check: (s) => s.isp.plan !== 'none' },
    { id: 'server_online', text: 'Coloque um servidor online', reward: 3000, check: (s, snap) => snap.serversOnline > 0 },
    { id: 'first_contract', text: 'Assine o primeiro contrato', reward: 2000, check: (s) => s.contracts.length > 0 || s.stats.contractsCompleted > 0 },
    { id: 'cooling', text: 'Instale refrigeração (split ou ar de precisão)', reward: 2000, check: (s) => infra().floorOf(s, 'cooling').length > 0 },
    { id: 'oob', text: 'Ligue o BMC de um servidor à rede de gerência (DCIM › Cabos)', reward: 1500, check: (s) => infra().servers(s).some((d) => DCT.sim.dcim.oobReachable(s, d)) },
    { id: 'ups', text: 'Proteja a carga de TI com uma UPS', reward: 3000, check: (s) => infra().floorOf(s, 'ups').length > 0 },
    { id: 'profit_month', text: 'Feche um mês com resultado operacional positivo', reward: 5000, check: (s) => s.finance.history.some((m) => m.profit > 0) },
    { id: 'contracts_5', text: 'Tenha 5 contratos ativos', reward: 5000, check: (s) => s.contracts.length >= 5 },
    { id: 'mrr_20k', text: 'Alcance R$ 20.000 de receita mensal recorrente', reward: 10000, check: (s) => DCT.sim.customers.mrr(s) >= 20000 },
    { id: 'racks_5', text: 'Opere 5 racks', reward: 10000, check: (s) => infra().racks(s).length >= 5 },
    { id: 'rep_70', text: 'Alcance reputação 70', reward: 15000, check: (s) => s.reputation >= 70 },
    { id: 'cluster', text: 'Crie um cluster de virtualização (Virtualização)', reward: 5000, check: (s) => s.clusters.length > 0 },
    { id: 'live_migration', text: 'Faça uma live migration (VM muda de host sem parar)', reward: 5000, check: (s) => (s.stats.liveMigrations || 0) > 0 },
    { id: 'ha', text: 'Ative o HA num cluster com Ceph', reward: 10000, check: (s) => s.clusters.some((c) => c.ha && c.storage === 'ceph') },
    { id: 'staff', text: 'Contrate o primeiro funcionário (Empresa › Equipe)', reward: 3000, check: (s) => s.staff.posts.length > 0 },
    { id: 'rival_win', text: 'Vença uma concorrência contra um rival (Contratos)', reward: 5000, check: (s) => (s.rivals && s.rivals.won) > 0 },
    { id: 'share_5', text: 'Conquiste 5% da receita do mercado regional', reward: 15000, check: (s) => DCT.sim.rivals.shares(s).player >= 0.05 },
    { id: 'top_3', text: 'Fique entre as 3 maiores empresas da região', reward: 60000, check: (s) => DCT.sim.rivals.shares(s).rank <= 3 },
    { id: 'campaign', text: 'Lance uma campanha de marketing (Eventos)', reward: 3000, check: (s) => !!(s.events && s.events.campaigns.length) },
    { id: 'urgent_ok', text: 'Entregue um pedido urgente dentro do prazo', reward: 5000, check: (s) => evDone(s, 'urgent') },
    { id: 'audit_ok', text: 'Seja aprovado sem ressalvas numa auditoria de cliente', reward: 15000, check: (s) => evDone(s, 'audit') },
    { id: 'bf_ok', text: 'Atravesse a Black Friday com todas as lojas virtuais ≥ 99,9% no ar', reward: 30000, check: (s) => evDone(s, 'black_friday', (e) => Object.keys(e.data.track || {}).length > 0) },
    { id: 'tech_first', text: 'Implante a primeira tecnologia (Tecnologia)', reward: 5000, check: (s) => s.research && s.research.done.length > 0 },
    { id: 'pue_15', text: 'Opere com PUE de 1,5 ou menos e ao menos 20 kW de TI', reward: 20000, check: (s, snap) => snap && snap.pue && snap.itKW >= 20 && snap.pue <= 1.5 },
    { id: 'tech_6', text: 'Implante 6 tecnologias', reward: 40000, check: (s) => s.research && s.research.done.length >= 6 },
    { id: 'edge_hardened', text: 'Feche a gerência do roteador de borda para a internet (Segurança)', reward: 3000, check: (s) => { const e = DCT.sim.security.edges(s); return e.length > 0 && e.every((d) => DCT.sim.security.isHardened(s, d)); } },
    { id: 'patch_all', text: 'Aplique um boletim de segurança em todos os hosts', reward: 5000, check: (s) => !!s.security && s.security.advisories.some((a) => { const h = a.hosts.filter((id) => infra().deviceById(s, id)); return h.length > 0 && h.every((id) => a.patched.includes(id)); }) },
    { id: 'ddos_mitigated', text: 'Contenha um ataque DDoS (blackhole, scrubbing ou plano Anti-DDoS)', reward: 8000, check: (s) => !!s.security && s.security.stats.mitigated > 0 },
    { id: 'gpu_first', text: 'Instale um servidor com GPU', reward: 10000, check: (s) => infra().servers(s).some((d) => d.config && d.config.gpuCount > 0) },
    { id: 'ai_client', text: 'Assine um contrato de IA (visão, inferência ou treino)', reward: 20000, check: (s) => s.contracts.some((c) => c.req.gpus > 0) },
    { id: 'liquid', text: 'Resfrie um rack com refrigeração líquida (rack com porta traseira + CDU)', reward: 15000, check: (s) => { const L = DCT.sim.cooling.liquid(s); return L.capturedKW > 0; } },
    { id: 'level_2', text: 'Expanda para um Enterprise Data Center (Empresa)', reward: 25000, check: (s) => s.level >= 2 },
    { id: 'level_3', text: 'Torne-se uma Colocation Facility', reward: 80000, check: (s) => s.level >= 3 },
    { id: 'level_4', text: 'Construa um Hyperscale Data Center', reward: 250000, check: (s) => s.level >= 4 },
  ];

  return {
    LIST,
    check(state, snap) {
      for (const o of LIST) {
        if (state.objectives.done.includes(o.id)) continue;
        if (!o.check(state, snap)) continue;
        state.objectives.done.push(o.id);
        if (o.reward) DCT.sim.economy.revenue(state, 'Bônus de objetivos', o.reward, { bonus: true });
        DCT.log(state, 'success', 'Objetivo concluído: ' + o.text + (o.reward ? ' (+' + DCT.util.fmtMoney(o.reward) + ')' : '') + '.');
      }
    },
  };
})();
